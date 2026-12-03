"""Package MuJoCo motion and camera captures into a standalone HTML viewer."""

from base64 import b64encode
from io import BytesIO
import json
from pathlib import Path
from zipfile import ZipFile

import mujoco
import numpy as np
from PIL import Image


WEB = Path(__file__).resolve().parent / "web"


def _encode(array, dtype):
    return b64encode(np.asarray(array, dtype=dtype).tobytes()).decode("ascii")


def _image(pixels, format):
    output = BytesIO()
    Image.fromarray(pixels).save(output, format=format)
    return f"data:image/{format.lower()};base64," + b64encode(output.getvalue()).decode("ascii")


def _geometry(model):
    meshes = {}
    objects = []
    for geom in range(model.ngeom):
        name = model.geom(geom).name
        shell = name in {"ceiling", "east_wall"}
        if model.geom_group[geom] == 3:
            continue
        size = model.geom_size[geom]
        kind = model.geom_type[geom]
        if kind == mujoco.mjtGeom.mjGEOM_MESH:
            mesh = int(model.geom_dataid[geom])
            if mesh not in meshes:
                vertex, num_vertices = model.mesh_vertadr[mesh], model.mesh_vertnum[mesh]
                face, num_faces = model.mesh_faceadr[mesh], model.mesh_facenum[mesh]
                meshes[mesh] = {
                    "positions": _encode(model.mesh_vert[vertex:vertex + num_vertices], "<f4"),
                    "faces": _encode(model.mesh_face[face:face + num_faces], "<u4"),
                }
            shape = ["mesh", mesh]
        elif kind == mujoco.mjtGeom.mjGEOM_BOX:
            shape = ["box", *(2 * size).tolist()]
        elif kind == mujoco.mjtGeom.mjGEOM_CYLINDER:
            shape = ["cylinder", float(size[0]), float(2 * size[1])]
        else:
            raise ValueError(f"Unsupported web geometry: {model.geom(geom).name}")
        material = int(model.geom_matid[geom])
        rgba = model.mat_rgba[material] if material >= 0 else model.geom_rgba[geom]
        objects.append({
            "name": name,
            "shell": shell,
            "interiorOnly": bool(model.geom_group[geom] == 4) and not shell,
            "shape": shape,
            "body": int(model.geom_bodyid[geom]),
            "position": model.geom_pos[geom].tolist(),
            "quaternion": model.geom_quat[geom].tolist(),
            "color": rgba[:3].tolist(),
            "opacity": float(rgba[3]),
        })
    return objects, meshes


def export_web(model, go2_archive, destination, pose_at, status_at, fps, last_frame,
               captures, depth_preview):
    bundle = WEB / "viewer.bundle.js"
    if not bundle.is_file():
        raise FileNotFoundError("Build the web viewer with npm ci and npm run build in simulation/mujoco/web.")
    objects, meshes = _geometry(model)
    body_ids = sorted({obj["body"] for obj in objects} - {0})
    data = mujoco.MjData(model)
    transforms = np.empty((last_frame + 1, len(body_ids), 7), dtype=np.float32)
    camera_options = mujoco.MjvOption()
    camera_options.geomgroup[3] = 0
    camera_options.geomgroup[4:6] = 1
    width = model.vis.global_.offwidth
    height = model.vis.global_.offheight
    images, stages = [], []
    with mujoco.Renderer(model, height=height, width=width) as renderer:
        for frame in range(last_frame + 1):
            pose_at(data, frame)
            transforms[frame, :, :3] = data.xpos[body_ids]
            transforms[frame, :, 3:] = data.xquat[body_ids]
            if frame in captures:
                renderer.update_scene(data, camera="window_rgbd", scene_option=camera_options)
                photo = _image(renderer.render(), "jpeg")
                renderer.enable_depth_rendering()
                depth = _image(depth_preview(renderer.render()), "png")
                renderer.disable_depth_rendering()
                images.append({"frame": frame, "photo": photo, "depth": depth})
            stage = status_at(frame, data.qpos[0], len(images)).split(" | ", 1)[0]
            if not stages or stages[-1][1] != stage:
                stages.append((frame, stage))

    with ZipFile(go2_archive) as upstream:
        notices = "\n".join(upstream.read(name).decode("utf-8") for name in ("LICENSE", "SOURCE.txt"))
    notices += "\nThree.js\n" + (WEB / "node_modules/three/LICENSE").read_text(encoding="utf-8")
    observer = model.camera("go2_observer").id
    payload = json.dumps({
        "objects": objects, "meshes": meshes, "bodyIds": body_ids,
        "transforms": _encode(transforms, "<f4"), "lastFrame": last_frame, "fps": fps,
        "stages": stages, "captures": images,
        "observer": {
            "position": data.cam_xpos[observer].tolist(),
            "forward": (-data.cam_xmat[observer].reshape(3, 3)[:, 2]).tolist(),
            "fovy": float(model.cam_fovy[observer]),
        },
    }, separators=(",", ":"))
    template = (WEB / "viewer.html").read_text(encoding="utf-8")
    html = template.replace("<!-- DATA -->", payload)
    html = html.replace("/* BUNDLE */", bundle.read_text(encoding="utf-8").replace("</script", "<\\/script"))
    html = html.replace("<!-- LICENSES -->", "<!--\n" + notices.replace("--", "—") + "\n-->")
    with destination.open("x", encoding="utf-8") as stream:
        stream.write(html)
    print(f"Exported interactive browser viewer: {destination}", flush=True)
