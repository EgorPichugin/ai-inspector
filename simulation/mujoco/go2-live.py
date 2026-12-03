"""Run the local Go2 camera and save RGB-D frames for Inspector capture missions."""
import argparse
from pathlib import Path
import sqlite3
import runpy
import sys
import time
import traceback

import numpy as np
from PIL import Image
from capture_export import export_capture

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / 'ai_inspector' / 'src' / 'ai_inspector'))
from go2_capture import Go2Queue


def observe(scene, model, legs, poses):
    import mujoco.viewer

    mj = scene['mujoco']
    data = mj.MjData(model)
    scene['set_pose'](model, data, 0, legs)
    with mujoco.viewer.launch_passive(model, data, show_left_ui=False, show_right_ui=False) as viewer:
        with viewer.lock():
            viewer.cam.type = mj.mjtCamera.mjCAMERA_FIXED
            viewer.cam.fixedcamid = model.camera('go2_overview').id
            viewer.opt.geomgroup[3:5] = (0, 1)
        while viewer.is_running():
            row = poses.execute('SELECT status, seconds, positions FROM current_pose WHERE id=1').fetchone()
            if row:
                status, seconds, positions = row
                with viewer.lock():
                    data.qpos[:] = np.frombuffer(positions, dtype='<f8')
                    data.time = seconds
                    mj.mj_forward(model,data)
            viewer.set_texts([
                (mj.mjtFontScale.mjFONTSCALE_150, mj.mjtGridPos.mjGRID_TOPLEFT,
                 'Construction site simulation', ''),
                (mj.mjtFontScale.mjFONTSCALE_100, mj.mjtGridPos.mjGRID_BOTTOMLEFT,
                 'MuJoCo | Unitree Go2', row[0] if row else 'Waiting for Inspector'),
            ])
            viewer.sync()
            time.sleep(.04)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data-dir', type=Path, required=True)
    parser.add_argument('--observe', action='store_true', help='Open a read-only side view of the active chat mission')
    args = parser.parse_args()
    queue = Go2Queue(args.data_dir)
    scene = runpy.run_path(str(HERE/'run-go2.py'))
    model = scene['build_scene'](HERE/'unitree-go2.zip')
    legs = scene['get_leg_joints'](model)
    poses = sqlite3.connect(queue.root/'observer.sqlite3', isolation_level=None)
    poses.execute('PRAGMA journal_mode=WAL')
    poses.execute('CREATE TABLE IF NOT EXISTS current_pose (id INTEGER PRIMARY KEY, status TEXT, seconds REAL, positions BLOB)')
    if args.observe:
        observe(scene, model, legs, poses)
        return
    def save_pose(data, status):
        poses.execute('INSERT OR REPLACE INTO current_pose VALUES (1,?,?,?)',
                      (status, data.time, data.qpos.astype('<f8').tobytes()))
    idle = scene['mujoco'].MjData(model)
    scene['set_pose'](model,idle,0,legs)
    save_pose(idle,'Waiting for Inspector')
    # Verify that the camera can render before claiming a job.
    with scene['mujoco'].Renderer(model,height=120,width=160) as preview:
        preview.update_scene(scene['mujoco'].MjData(model),camera='window_rgbd')
        preview.render()
    print('Go2 ready', flush=True)
    while True:
        job = queue.claim()
        if not job:
            time.sleep(.5)
            continue
        try:
            folder = queue.root/job
            folder.mkdir(exist_ok=True)
            started = time.monotonic()
            last_photo = max(scene['CAPTURES'])
            def publish(tick, rgb):
                time.sleep(max(0, started+tick/scene['FPS']-time.monotonic()))
                image = Image.fromarray(rgb)
                image.thumbnail((480,360))
                tmp = folder/'frame.tmp'
                image.save(tmp, format='JPEG', quality=78)
                try:
                    tmp.replace(folder/'live.jpg')
                except PermissionError:
                    # On Windows a simultaneous camera read can briefly lock the last JPEG.
                    pass
                if tick % scene['FPS'] == 0:
                    with queue.connection() as db:
                        queue.update(db,job,'returning' if tick > last_photo else 'capturing',
                                     len(scene['CAPTURES']) if tick > last_photo else 0)
            def position(data,tick):
                scene['set_pose'](model,data,tick,legs)
                save_pose(data,'Returning to station' if tick > last_photo else 'Capturing B01')
            export_capture(model, folder/'capture', position,
                           scene['CAPTURES'], live=publish)
            with queue.connection() as db:
                queue.update(db,job,'returning',len(scene['CAPTURES']))
            mj=scene['mujoco']
            data=mj.MjData(model)
            options=mj.MjvOption()
            options.geomgroup[3:6] = (0, 1, 1)
            end=scene['LAST_FRAME']
            with mj.Renderer(model,height=360,width=480) as renderer:
                for tick in [*range((last_photo//2+1)*2,end,2),end]:
                    position(data,tick)
                    renderer.update_scene(data,camera='window_rgbd',scene_option=options)
                    publish(tick,renderer.render())
            with queue.connection() as db:
                queue.update(db,job,'complete',len(scene['CAPTURES']))
            poses.execute("UPDATE current_pose SET status='Docked | Capture complete' WHERE id=1")
        except Exception:
            traceback.print_exc()
            poses.execute("UPDATE current_pose SET status='Capture failed' WHERE id=1")
            with queue.connection() as db:
                queue.update(db,job,'failed')


if __name__ == '__main__':
    main()
