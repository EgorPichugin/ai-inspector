"""Run the MuJoCo Go2 as AI Inspector's B01 capture device."""

import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
from threading import Event, Thread
from urllib.parse import quote, urlsplit, urlunsplit
from uuid import UUID, uuid5
from zipfile import ZIP_DEFLATED, ZipFile

import httpx
from websockets.exceptions import WebSocketException
from websockets.sync.client import connect

from capture_export import export_capture


HERE = Path(__file__).resolve().parent
CONTEXT = ("session_id", "inspection_id", "project_id", "room_id", "model_version",
           "capture_origin", "input_mode")


def descriptor(name, content):
    return {"name": name, "byte_length": len(content), "sha256": sha256(content).hexdigest()}


def capture_archive(session, raw, target):
    session_uuid = UUID(session["session_id"])
    segment = str(uuid5(session_uuid, "mujoco-segment"))
    created = datetime.now(timezone.utc).isoformat()
    original = raw / "original"
    provenance = json.loads((original / "capture.json").read_text(encoding="utf-8"))["source"]
    observations = []
    with ZipFile(target, "x", compression=ZIP_DEFLATED) as archive:
        for folder in sorted((original / "frames").iterdir()):
            metadata = json.loads((folder / "metadata.json").read_text(encoding="utf-8"))
            identity = str(uuid5(session_uuid, metadata["frame_id"]))
            rgb = (folder / "rgb.jpg").read_bytes()
            depth = (folder / "depth.bin").read_bytes()
            dimensions = [metadata["rgb"]["width"], metadata["rgb"]["height"]]
            frame = {
                "schema_version": "0.2", "session_id": str(session_uuid),
                "frame_id": identity, "observation_id": identity, "segment_id": segment,
                "capture_origin": "synthetic", "instruction_id": None,
                "timestamp_s": metadata["timestamp_s"], "tracking_state": "synthetic",
                "rgb": descriptor("rgb.jpg", rgb), "rgb_size": dimensions,
                "depth": descriptor("depth.f32", depth), "depth_size": dimensions, "confidence": None,
                "depth_source": "simulated_rgbd", "depth_unit": "m",
                "K_rgb": metadata["intrinsics"]["K"], "T_world_camera": metadata["pose"]["T_world_from_camera"],
                "image_orientation": "native_buffer_unrotated_no_exif_rotation",
                "depth_to_rgb_mapping": "Unrotated aligned buffers; same pixel grid and simulated optical axes.",
                "source_to_stored_image": [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
            }
            files = []
            for name, content in (("frame.json", json.dumps(frame).encode()), ("rgb.jpg", rgb), ("depth.f32", depth)):
                member = f"observations/{identity}/{name}"
                archive.writestr(member, content)
                files.append(descriptor(name, content) | {"object_key": session["storage"]["key_prefix"] + member})
            observations.append({"observation_id": identity, "segment_id": segment, "files": files})
        manifest = {k: session[k] for k in CONTEXT} | {
            "schema_version": "0.1", "format": "capture_manifest_supabase_v1",
            "capture_closed_at": created, "observation_count": len(observations),
            "observations": observations, "excluded_observations": [], "source": provenance,
            "segments": [{"segment_id": segment, "created_at": created, "units": "m",
                          "coordinate_convention": "arkit_world_camera_v1", "matrix_layout": "rows_column_vectors"}],
        }
        archive.writestr("capture-manifest.json", json.dumps(manifest).encode())


def capture_session(api, signed_upload, session, directory, render):
    identity = UUID(session["session_id"])
    prefix = f"/v1/sessions/{identity}"
    def operation(step):
        return {"schema_version": "0.1", "operation_id": str(uuid5(identity, step))}

    api("POST", prefix + "/acknowledgements", operation("go2-ack"))
    api("POST", prefix + "/capture-start", operation("go2-start") | {
        "device": {"name": "Unitree Go2 (MuJoCo)", "os_version": "Simulation", "app_version": "1"},
    })
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / f"{identity}.zip"
    if not target.is_file():
        with TemporaryDirectory(prefix=".go2-", dir=directory) as temporary:
            work = Path(temporary)
            render(work / "raw")
            capture_archive(session, work / "raw", work / "capture.zip")
            (work / "capture.zip").rename(target)
    content = target.read_bytes()
    info = descriptor("capture.zip", content)
    completion = str(uuid5(identity, "go2-capture-completion"))
    body = {
        "schema_version": "0.1", "request_id": str(uuid5(identity, "go2-archive-upload")),
        "kind": "capture_archive", "completion_id": completion,
        "objects": [info | {"observation_id": None, "media_type": "application/zip"}],
    }
    plan = api("POST", prefix + "/upload-plans", body)
    item, = plan["items"]
    if any(item[key] != info[key] for key in info) or item["method"] != "PUT":
        raise ValueError("Inspector returned a different file identity or upload method")
    if item["status"] == "upload_required":
        signed_upload(item, content)
    elif item["status"] != "already_uploaded":
        raise ValueError("Inspector did not grant an archive upload")
    return api("POST", prefix + "/complete", {
        "schema_version": "0.1", "completion_id": completion,
        "capture_ref": {
            "format": "supabase_capture_zip_v1", "storage_id": session["storage"]["storage_id"],
            "archive_key": item["object_key"], "archive_byte_length": info["byte_length"],
            "archive_sha256": info["sha256"],
        },
    })


def presence(origin, device, token, stop):
    target = urlsplit(origin)
    url = urlunsplit(("wss" if target.scheme == "https" else "ws", target.netloc,
                      f"/v1/devices/{device}/events/ws", "", ""))
    while not stop.is_set():
        try:
            with connect(url, additional_headers={"Authorization": f"Bearer {token}"}, open_timeout=10) as socket:
                while not stop.is_set():
                    try:
                        message = json.loads(socket.recv(timeout=3))
                    except TimeoutError:
                        continue
                    if message.get("type") == "ping":
                        socket.send('{"type":"pong"}')
                    elif message.get("type") == "stream.error":
                        break
        except (OSError, WebSocketException, ValueError):
            pass
        stop.wait(3)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--inspector-url", required=True, help="HTTPS origin of the existing Inspector backend")
    parser.add_argument("--device-id", default="go2-sim")
    parser.add_argument("--state-dir", type=Path, default=HERE / ".local" / "robot-captures")
    args = parser.parse_args()
    target = urlsplit(args.inspector_url)
    if (not target.hostname or target.username or target.password or target.path not in ("", "/")
            or target.query or target.fragment or (target.scheme != "https"
            and (target.scheme != "http" or target.hostname not in ("localhost", "127.0.0.1", "::1")))):
        parser.error("Use the Inspector HTTPS origin, or HTTP on loopback for development")
    token = os.environ.get("INSPECTOR_DEVICE_TOKEN")
    if not token:
        parser.error("Set INSPECTOR_DEVICE_TOKEN to the scoped Go2 device token")
    device = quote(args.device_id, safe="")
    demo = runpy.run_path(str(HERE / "run-go2.py"))
    model = demo["build_scene"](HERE / "unitree-go2.zip")
    legs = demo["get_leg_joints"](model)

    def render(destination):
        export_capture(model, destination, lambda data, tick: demo["set_pose"](model, data, tick, legs),
                       demo["CAPTURES"])

    stop = Event()
    failed = set()
    submitted = set()
    with httpx.Client(base_url=args.inspector_url, headers={"Authorization": f"Bearer {token}"},
                      follow_redirects=False, timeout=30) as inspector, httpx.Client(timeout=60) as storage:
        def api(method, path, body=None, params=None):
            response = inspector.request(method, path, json=body, params=params)
            response.raise_for_status()
            return response.json()

        def upload(item, content):
            url = urlsplit(item["upload_url"])
            if url.scheme != "https" and not (url.scheme == "http" and url.hostname in ("localhost", "127.0.0.1", "::1")):
                raise ValueError("Signed upload must use HTTPS or loopback")
            response = storage.put(item["upload_url"], content=content, headers=item["headers"])
            # A duplicate/expired signed URL may follow a successful PUT whose response was lost.
            # Replay the same upload plan on the next poll to verify the exact archived bytes.
            if response.status_code in (400, 401, 403, 409):
                raise httpx.TransportError(f"Signed upload needs verification (HTTP {response.status_code})")
            response.raise_for_status()

        capabilities = api("GET", "/v1/capabilities")
        if capabilities.get("capture_device_kind") != "mujoco_go2":
            raise SystemExit("This Inspector is not configured for the Go2 simulator.")
        Thread(target=presence, args=(args.inspector_url, device, token, stop), daemon=True).start()
        print("Go2 is listening for B01 capture assignments.", flush=True)
        try:
            while not stop.is_set():
                cursor = None
                while True:
                    try:
                        page = api("GET", f"/v1/devices/{device}/capture-assignments",
                                   params={"after": cursor} if cursor else None)
                    except httpx.TransportError:
                        print("Inspector connection interrupted; waiting to reconnect.", flush=True)
                        break
                    except httpx.HTTPStatusError as error:
                        if error.response.status_code not in (429, 500, 502, 503, 504):
                            raise SystemExit(f"Inspector assignment request failed (HTTP {error.response.status_code}).") from None
                        print("Inspector is temporarily unavailable; waiting to retry.", flush=True)
                        break
                    for session in page["assignments"]:
                        identity = session["session_id"]
                        if (identity in submitted or identity in failed or session["room_id"].upper() != "B01"
                                or session["capture_origin"] != "synthetic"
                                or session["input_mode"] != "synthetic_fixture"
                                or session["capture_state"] not in ("assigned", "capturing")
                                or session["storage"].get("provider") != "supabase"):
                            continue
                        try:
                            capture_session(api, upload, session, args.state_dir, render)
                            submitted.add(identity)
                            print(f"{identity}: RGB-D archive submitted for validation.", flush=True)
                        except httpx.HTTPStatusError as error:
                            status = error.response.status_code
                            print(f"{identity}: Inspector or storage returned HTTP {status}.", flush=True)
                            if status < 500 and status != 429:
                                failed.add(identity)
                        except (httpx.TransportError, OSError) as error:
                            print(f"{identity}: temporary {type(error).__name__}; retrying the same capture.", flush=True)
                    cursor = page["next_cursor"]
                    if not cursor:
                        break
                stop.wait(3)
        except KeyboardInterrupt:
            pass
        finally:
            stop.set()


if __name__ == "__main__":
    main()
