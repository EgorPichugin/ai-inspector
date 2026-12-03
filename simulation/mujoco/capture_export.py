"""Export Go2 observations in Geometry Engine's raw RGB-D capture format."""

import json
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import mujoco
import numpy as np
from PIL import Image


# Move the scene from MuJoCo's Z-up world to the reader's Y-up world.
# The optical axes of the MuJoCo camera already match the raw camera convention.
CAPTURE_FROM_MUJOCO = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]])


def _write_json(path, document):
    path.write_text(json.dumps(document, indent=2) + "\n", encoding="utf-8")


def export_capture(model, destination, pose_at, captures, *, live=None):
    if destination.exists():
        raise FileExistsError(f"Output already exists: {destination}")
    destination.parent.mkdir(parents=True, exist_ok=True)
    camera = model.camera("window_rgbd").id
    width, height = model.vis.global_.offwidth, model.vis.global_.offheight
    focal = height / (2 * np.tan(np.deg2rad(model.cam_fovy[camera]) / 2))
    intrinsics = [[focal, 0, (width - 1) / 2], [0, focal, (height - 1) / 2], [0, 0, 1]]
    dimensions = {"width": width, "height": height}
    far = model.stat.extent * model.vis.map.zfar
    options = mujoco.MjvOption()
    options.geomgroup[3:6] = (0, 1, 1)
    data = mujoco.MjData(model)
    session_id = str(uuid4())

    with TemporaryDirectory(prefix=".go2-capture-", dir=destination.parent) as temporary:
        staging = Path(temporary) / "session"
        original = staging / "original"
        with mujoco.Renderer(model, height=height, width=width) as renderer:
            ticks = sorted(set(range(0,max(captures)+1,2)) | set(captures)) if live else captures
            for tick in ticks:
                pose_at(data, tick)
                renderer.update_scene(data, camera=camera, scene_option=options)
                rgb = renderer.render()
                if live:
                    live(tick, rgb)
                if tick not in captures:
                    continue
                view = captures[tick]
                frame_id = f"window-{view}"
                folder = original / "frames" / frame_id
                folder.mkdir(parents=True)
                Image.fromarray(rgb).save(folder / "rgb.jpg", quality=95)
                renderer.enable_depth_rendering()
                depth = renderer.render()
                renderer.disable_depth_rendering()
                valid = np.isfinite(depth) & (depth > 0) & (depth < far * .999)
                np.where(valid, depth, 0).astype("<f4").tofile(folder / "depth.bin")

                pose = np.eye(4)
                pose[:3, :3] = CAPTURE_FROM_MUJOCO @ data.cam_xmat[camera].reshape(3, 3)
                pose[:3, 3] = CAPTURE_FROM_MUJOCO @ data.cam_xpos[camera]
                _write_json(folder / "metadata.json", {
                    "schema_version": "1.0", "frame_id": frame_id,
                    "timestamp_s": data.time, "tracking_state": "unknown",
                    "rgb": {"path": "rgb.jpg", **dimensions},
                    "depth": {"path": "depth.bin", **dimensions,
                              "dtype": "float32", "byte_order": "little", "unit": "meter"},
                    "intrinsics": {"K": intrinsics, **dimensions},
                    "pose": {"T_world_from_camera": pose.tolist()},
                })
        _write_json(original / "capture.json", {
            "schema_version": "1.0", "session_id": session_id,
            "coordinate_system": "arkit", "length_unit": "meter", "matrix_storage": "rows",
            "world_alignment": "gravity", "frames_directory": "frames",
            "frame_count": len(captures),
            "source": {
                "type": "simulation", "simulator": "MuJoCo", "robot": "Unitree Go2",
                "pose_source": "simulator_camera_pose", "depth_source": "rendered_optical_depth",
                "R_capture_world_from_mujoco_world": CAPTURE_FROM_MUJOCO.tolist(),
            },
        })
        if destination.exists():
            raise FileExistsError(f"Output already exists: {destination}")
        staging.rename(destination)
    print(f"Exported {len(captures)} calibrated RGB-D frames: {destination}", flush=True)
