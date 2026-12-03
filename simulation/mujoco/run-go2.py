"""Run a scripted Unitree Go2 window inspection in MuJoCo."""

import argparse
from math import acos, atan2, ceil, cos, hypot, pi, sin
from pathlib import Path
import shutil
import subprocess
from threading import Event
from time import monotonic, sleep
from xml.etree import ElementTree as ET
from zipfile import ZIP_DEFLATED, ZipFile

import mujoco
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from window_scene import DOCK, DOORWAY_Y, PARTITION_X, WINDOW_WALL_Y, WINDOW_X, build_room


HERE = Path(__file__).resolve().parent
WIDTH, HEIGHT = 640, 480
FPS = 20
FOV = 64
BODY_HEIGHT = 0.32
REQUEST_FRAME = 30
WALK_START = 54
LEGS = {"FL": 0.0, "RR": 0.0, "FR": 0.5, "RL": 0.5}


def plan_route():
    """Walk through the doorway and stop for a wide shot and two oblique views."""
    segments, captures = [], {}
    pose = (*DOCK, 0)
    frame = WALK_START

    def move_to(target, seconds):
        nonlocal pose, frame
        end = frame + ceil(seconds * FPS)
        segments.append((frame, end, pose, target))
        pose, frame = target, end

    def face(yaw):
        x, y, current = pose
        turn = (yaw - current + pi) % (2 * pi) - pi
        if abs(turn) > 1e-6:
            move_to((x, y, current + turn), abs(turn) / 2.5)

    def walk_to(x, y):
        dx, dy = x - pose[0], y - pose[1]
        face(atan2(dy, dx))
        move_to((x, y, pose[2]), hypot(dx, dy) / .46)

    walk_to(1.60, DOCK[1])
    walk_to(1.60, DOORWAY_Y)
    walk_to(3.55, DOORWAY_Y)
    for index, (x, y, aim_x) in enumerate((
        (4.70, 1.65, 4.74),
        (3.55, 2.44, WINDOW_X),
        (5.54, 2.44, WINDOW_X),
    ), start=1):
        walk_to(x, y)
        face(atan2(WINDOW_WALL_Y - y, aim_x - x))
        captures[frame + 5] = f"{index:02}"
        frame += 30
    walk_to(3.55, DOORWAY_Y)
    walk_to(1.60, DOORWAY_Y)
    walk_to(1.60, DOCK[1])
    walk_to(*DOCK)
    face(0.)
    return segments, captures, frame + (WALK_START - REQUEST_FRAME)


SEGMENTS, CAPTURES, LAST_FRAME = plan_route()


def vector(values):
    return " ".join(f"{value:.8g}" for value in values)


def read_model(path, model_file):
    with ZipFile(path) as archive:
        root = ET.fromstring(archive.read(model_file))
        assets = {name: archive.read(name) for name in archive.namelist()
                  if Path(name).suffix in {".obj", ".png", ".stl"}}
    return root, assets


def scene_definition(go2_archive):
    room, room_assets = build_room()
    go2, go2_assets = read_model(go2_archive, "go2.xml")
    world = room.find("worldbody")

    for mesh in go2.findall("asset/mesh"):
        mesh.set("file", "assets/" + mesh.get("file"))
    room.find("asset").extend(go2.find("asset"))
    room.find("default").extend(go2.find("default"))
    robot = go2.find("worldbody/body[@name='base']")
    world.append(robot)

    pitch = np.deg2rad(17)
    ET.SubElement(robot, "camera", name="window_rgbd", pos=".26 0 .13",
                  xyaxes=vector((0, -1, 0, -sin(pitch), 0, cos(pitch))),
                  fovy=str(FOV))
    for name, position, target, fovy in (
        ("go2_overview", (7.26, 1.30, 1.65), (3.59, 2.67, .99), 82),
        ("go2_observer", (6.08, .85, 1.62), (3.00, 3.24, 1.15), 61),
    ):
        forward = np.subtract(target, position)
        forward /= np.linalg.norm(forward)
        right = np.cross(forward, [0, 0, 1])
        right /= np.linalg.norm(right)
        up = np.cross(right, forward)
        ET.SubElement(world, "camera", name=name, pos=vector(position),
                      xyaxes=vector(np.r_[right, up]), fovy=str(fovy))
    settings = room.find("visual/global")
    settings.set("offwidth", str(WIDTH))
    settings.set("offheight", str(HEIGHT))
    return room, room_assets | go2_assets


def build_scene(go2_archive):
    room, assets = scene_definition(go2_archive)
    return mujoco.MjModel.from_xml_string(ET.tostring(room, encoding="unicode"), assets)


def progress(frame, start, end):
    return float(np.clip((frame - start) / (end - start), 0, 1))


def gait_weight(frame, start, end):
    return float(np.clip(min(frame - start, end - frame) / 5, 0, 1))


def set_pose(model, data, frame, leg_joints):
    x, y = DOCK
    yaw = travel = gait = pivot = 0
    for start, end, origin, target in SEGMENTS:
        if frame < start:
            break
        fraction = progress(frame, start, end)
        dx, dy, turn = (finish - begin for begin, finish in zip(origin, target))
        x, y, yaw = (begin + delta * fraction for begin, delta in zip(origin, (dx, dy, turn)))
        distance = hypot(dx, dy)
        travel += (distance + abs(turn) * .25) * fraction
        if frame < end:
            if distance:
                gait = gait_weight(frame, start, end)
            else:
                pivot = gait_weight(frame, start, end)
            break
    height = .20 + (BODY_HEIGHT - .20) * progress(frame, REQUEST_FRAME, WALK_START)
    pad_height = .042 * (1 - progress(frame, WALK_START + 11, WALK_START + 34))
    settle = progress(frame, LAST_FRAME - (WALK_START - REQUEST_FRAME), LAST_FRAME)
    height += (.20 - BODY_HEIGHT) * settle
    pad_height += .042 * settle
    data.qpos[:7] = (x, y, height + pad_height + .007 * gait * sin(4 * pi * travel / .28),
                     cos(yaw / 2), 0, 0, sin(yaw / 2))
    # Planar inverse kinematics for the two .213 m links in each Go2 leg.
    # During stance the foot moves backwards at the prescribed body speed.
    cycle = .28
    for leg, offset in LEGS.items():
        phase = (travel / cycle + offset) % 1
        if phase < .6:
            foot_x, lift = gait * cycle * (.3 - phase), 0
        else:
            swing = (phase - .6) / .4
            foot_x = gait * cycle * (-.3 + .6 * swing)
            lift = (.066 * gait + .048 * pivot) * sin(pi * swing)
        down = height - .024 - lift
        knee = -acos(np.clip((foot_x*foot_x + down*down) / (2 * .213**2) - 1, -1, 1))
        thigh = atan2(-foot_x, down) - knee / 2
        data.qpos[leg_joints[leg]] = (0, thigh, knee)
    data.time = frame / FPS
    mujoco.mj_forward(model, data)


def save_capture(output, name, rgb, depth):
    Image.fromarray(rgb).save(output / f"window-{name}.jpg", quality=95)
    np.save(output / f"window-{name}-depth.npy", depth.astype("<f4"))
    Image.fromarray(depth_preview(depth)).save(output / f"window-{name}-depth.png")
    return float(depth[HEIGHT // 2, WIDTH // 2])


def depth_preview(depth):
    return np.clip((4.0 - depth) * (255 / 4.0), 0, 255).astype(np.uint8)


def get_leg_joints(model):
    return {
        leg: [int(model.joint(f"{leg}_{part}_joint").qposadr[0])
              for part in ("hip", "thigh", "calf")]
        for leg in LEGS
    }


def mission_status(frame, x, captured):
    if frame < REQUEST_FRAME:
        return "Docked | Waiting for a request"
    if frame < WALK_START:
        return "Demo request received | Inspect the window"
    if frame < min(CAPTURES) and abs(x - PARTITION_X) < .48:
        return "Passing through the open doorway"
    if frame < min(CAPTURES):
        return "Heading to the window"
    if captured < len(CAPTURES):
        return f"Scanning the window | {captured}/{len(CAPTURES)} captures saved"
    if frame < LAST_FRAME:
        return "Returning to station"
    return "Docked | Capture complete"


def export_viewer(go2_archive, destination):
    room, assets = scene_definition(go2_archive)
    model = mujoco.MjModel.from_xml_string(ET.tostring(room, encoding="unicode"), assets)
    data = mujoco.MjData(model)
    set_pose(model, data, 0, get_leg_joints(model))
    robot = room.find("worldbody/body[@name='base']")
    for node in robot.iter("body"):
        body = model.body(node.get("name")).id
        parent = model.body_parentid[body]
        parent_rotation = data.xmat[parent].reshape(3, 3)
        position = parent_rotation.T @ (data.xpos[body] - data.xpos[parent])
        rotation = parent_rotation.T @ data.xmat[body].reshape(3, 3)
        quaternion = np.empty(4)
        mujoco.mju_mat2Quat(quaternion, rotation.ravel())
        node.set("pos", vector(position))
        node.set("quat", vector(quaternion))
        for joint in [*node.findall("joint"), *node.findall("freejoint")]:
            node.remove(joint)
        for geom in node.findall("geom"):
            if geom.get("class") in {"collision", "foot"}:
                node.remove(geom)

    # Match the overview cutaway so the dock, passage and window are visible.
    world = room.find("worldbody")
    for geom in world.findall("geom"):
        if geom.get("group") == "4":
            world.remove(geom)

    with ZipFile(destination, "x", compression=ZIP_DEFLATED) as archive:
        archive.writestr("model.xml", ET.tostring(room, encoding="utf-8"))
        for filename, contents in assets.items():
            archive.writestr(filename, contents)
        with ZipFile(go2_archive) as upstream:
            for name in ("LICENSE", "SOURCE.txt"):
                archive.writestr("licenses/go2-" + name, upstream.read(name))
    model = mujoco.MjSpec.from_file(str(destination)).compile()
    print(f"Exported and verified {model.nbody} bodies in {destination}", flush=True)


def watch(model, output):
    import glfw
    import mujoco.viewer as viewer_api

    data = mujoco.MjData(model)
    legs = get_leg_joints(model)
    camera_options = mujoco.MjvOption()
    camera_options.geomgroup[3] = 0
    camera_options.geomgroup[4:6] = 1
    replay = Event()

    def key_callback(key):
        if key == glfw.KEY_ENTER:
            replay.set()

    set_pose(model, data, 0, legs)
    output.mkdir(parents=True, exist_ok=False)
    with mujoco.Renderer(model, height=HEIGHT, width=WIDTH) as renderer:
        with viewer_api.launch_passive(model, data, key_callback=key_callback,
                                       show_left_ui=False, show_right_ui=False) as viewer:
            with viewer.lock():
                viewer.cam.type = mujoco.mjtCamera.mjCAMERA_FIXED
                viewer.cam.fixedcamid = model.camera("go2_overview").id
                viewer.opt.geomgroup[3:5] = (0, 1)
            print("Go2 is docked. Press Enter to send the demo request: Inspect the window.",
                  flush=True)
            frame = 0
            next_frame = None
            captured = 0
            run = 0
            while viewer.is_running():
                if replay.is_set():
                    replay.clear()
                    frame, captured, next_frame = REQUEST_FRAME, 0, monotonic()
                    viewer.clear_images()
                    run += 1
                if next_frame is not None and monotonic() >= next_frame and frame <= LAST_FRAME:
                    with viewer.lock():
                        set_pose(model, data, frame, legs)
                    if frame in CAPTURES:
                        renderer.update_scene(data, camera="window_rgbd", scene_option=camera_options)
                        rgb = renderer.render()
                        renderer.enable_depth_rendering()
                        depth = renderer.render()
                        renderer.disable_depth_rendering()
                        name = f"{run:02d}-{CAPTURES[frame]}"
                        center = save_capture(output, name, rgb, depth)
                        print(f"RGB-D capture {name}: center depth {center:.2f} m", flush=True)
                        captured += 1
                        # Larger or flipped overlays are handled by the viewer itself.
                        thumbnail = np.asarray(Image.fromarray(rgb).resize((256, 192))).copy()
                        left = max(0, viewer.viewport.width - 268)
                        viewer.set_images((mujoco.MjrRect(left, 12, 256, 192), thumbnail))
                    frame += 1
                    next_frame += 1 / FPS
                status = mission_status(frame, data.qpos[0], captured)
                viewer.set_texts((mujoco.mjtFontScale.mjFONTSCALE_150,
                                  mujoco.mjtGridPos.mjGRID_TOPRIGHT,
                                  "Unitree Go2\nEnter: inspect window", status))
                viewer.sync()
                sleep(.01 if next_frame is not None and frame <= LAST_FRAME else .05)


def record(model, output):
    data = mujoco.MjData(model)
    leg_joints = get_leg_joints(model)
    overview_options = mujoco.MjvOption()
    overview_options.geomgroup[3:5] = (0, 1)
    camera_options = mujoco.MjvOption()
    camera_options.geomgroup[3] = 0
    camera_options.geomgroup[4:6] = 1
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg is None:
        raise RuntimeError("FFmpeg is required to write the preview MP4.")
    output.mkdir(parents=True, exist_ok=False)
    command = [ffmpeg, "-loglevel", "error", "-f", "rawvideo", "-pixel_format", "rgb24",
               "-video_size", f"{WIDTH * 2}x{HEIGHT + 80}", "-framerate", str(FPS),
               "-i", "-", "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p",
               "-movflags", "+faststart", str(output / "go2-window-scan.mp4")]
    font = ImageFont.load_default(size=22)
    camera_id = model.camera("window_rgbd").id
    last_capture = -100
    captured = 0
    with mujoco.Renderer(model, height=HEIGHT, width=WIDTH) as renderer:
        with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
            with encoder.stdin as stream:
                for frame in range(LAST_FRAME + 1):
                    set_pose(model, data, frame, leg_joints)
                    renderer.update_scene(data, camera="go2_overview", scene_option=overview_options)
                    overview = renderer.render()
                    renderer.update_scene(data, camera=camera_id, scene_option=camera_options)
                    rgb = renderer.render()
                    if frame in CAPTURES:
                        renderer.enable_depth_rendering()
                        depth = renderer.render()
                        renderer.disable_depth_rendering()
                        center = save_capture(output, CAPTURES[frame], rgb, depth)
                        last_capture = frame
                        captured += 1
                        print(f"RGB-D capture {CAPTURES[frame]}: center depth {center:.2f} m", flush=True)
                    panel = Image.new("RGB", (WIDTH * 2, HEIGHT + 80), "#17212c")
                    panel.paste(Image.fromarray(overview), (0, 42))
                    panel.paste(Image.fromarray(rgb), (WIDTH, 42))
                    draw = ImageDraw.Draw(panel)
                    draw.text((14, 10), "Unitree Go2 | MuJoCo simulation", font=font)
                    draw.text((WIDTH + 14, 10), "RGB-D camera", font=font)
                    status = mission_status(frame, data.qpos[0], captured)
                    draw.text((14, HEIGHT + 47), status, font=font)
                    if frame - last_capture <= 15:
                        draw.rectangle((WIDTH + 1, 43, WIDTH * 2 - 2, HEIGHT + 40),
                                       outline="#7be2cd", width=3)
                        draw.text((WIDTH + 14, HEIGHT + 47), "RGB + metric depth saved",
                                  font=font, fill="#7be2cd")
                    stream.write(panel.tobytes())
            if encoder.wait() != 0:
                raise RuntimeError("FFmpeg failed to produce the preview.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New folder for the video and captures")
    parser.add_argument("--go2", type=Path, default=HERE / "unitree-go2.zip")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--live", action="store_true", help="Open the interactive MuJoCo viewer")
    mode.add_argument("--export-viewer", action="store_true", help="Write a static .mjz for MuJoCo Live")
    mode.add_argument("--export-web", action="store_true", help="Write an interactive offline HTML replay")
    mode.add_argument("--export-capture", action="store_true", help="Write a raw RGB-D session for Geometry Engine")
    args = parser.parse_args()
    if args.export_viewer:
        export_viewer(args.go2, args.output.resolve())
        return
    model = build_scene(args.go2)
    output = args.output.resolve()
    if args.export_web:
        from web_export import export_web

        legs = get_leg_joints(model)
        export_web(model, args.go2, output, lambda data, frame: set_pose(model, data, frame, legs),
                   mission_status, FPS, LAST_FRAME, CAPTURES, depth_preview)
    elif args.export_capture:
        from capture_export import export_capture

        legs = get_leg_joints(model)
        export_capture(model, output, lambda data, frame: set_pose(model, data, frame, legs), CAPTURES)
    elif args.live:
        watch(model, output)
    else:
        record(model, output)


if __name__ == "__main__":
    main()
