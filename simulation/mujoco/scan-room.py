"""Drive TurtleBot 4 around the Meta Hack room and export a browser replay."""

from collections import Counter
from argparse import ArgumentParser
from math import atan2, cos, hypot, sin
from pathlib import Path
import json

import mujoco
import numpy as np


PROJECT = Path(__file__).resolve().parent
ROUTE = [
    (3.40, 1.95), (3.40, 2.78), (6.11, 2.78), (6.11, .44),
    (6.36, .44), (6.11, 2.78), (3.40, 2.78), (3.32, .56),
    (2.72, .54), (2.76, 1.63), (1.13, 1.64), (.90, 1.95),
]
WHEEL_RADIUS = .03575
HALF_TRACK = .1165


def drive_to_waypoint(data, x, y, heading, motors, target):
    if target == len(ROUTE):
        data.ctrl[motors] = 0
        return target
    goal_x, goal_y = ROUTE[target]
    dx, dy = goal_x - x, goal_y - y
    distance = hypot(dx, dy)
    if distance < .07:
        data.ctrl[motors] = 0
        return target + 1
    error = atan2(sin(atan2(dy, dx) - heading), cos(atan2(dy, dx) - heading))
    speed = min(.26, 1.3 * distance) * max(0, cos(error)) ** 4
    turn = max(-1.7, min(1.7, 3.0 * error))
    data.ctrl[motors] = np.clip(
        (np.array([speed - turn * HALF_TRACK, speed + turn * HALF_TRACK])
         / WHEEL_RADIUS), -11, 11,
    )
    return target


def load_room():
    return mujoco.MjSpec.from_file(str(PROJECT / "inspector-turtlebot4.mjz")).compile()


def scan_room():
    model = load_room()
    data = mujoco.MjData(model)
    base = model.body("base_link").id
    lidar = [model.sensor(f"lidar_{i:03}").id for i in range(120)]
    distances = model.sensor_adr[lidar]
    beams = model.sensor_objid[lidar]
    obstacles = {
        i for i in range(model.ngeom)
        if model.geom(i).name.startswith("room_") and model.geom_contype[i]
        and model.geom(i).name != "room_floor"
    }
    left = model.actuator("left_wheel_motor").id
    right = model.actuator("right_wheel_motor").id
    frames = []
    contacts = Counter()
    target = 0
    stopped_at = None
    sample_steps = round(.1 / model.opt.timestep)
    mujoco.mj_forward(model, data)

    for step in range(round(200 / model.opt.timestep)):
        x, y = data.xpos[base, :2]
        front = data.xmat[base].reshape(3, 3)[:, 0]
        heading = atan2(front[1], front[0])
        target = drive_to_waypoint(data, x, y, heading, [left, right], target)
        if target == len(ROUTE) and stopped_at is None:
            stopped_at = data.time

        if step % sample_steps == 0:
            # Project each real MuJoCo distance into the simulation's XY frame.
            mujoco.mj_forward(model, data)
            ranges = data.sensordata[distances]
            directions = data.site_xmat[beams].reshape(-1, 3, 3)[:, :2, 2]
            lidar_xy = data.site_xpos[beams[0], :2]
            hits = lidar_xy + directions[(ranges > 0) & (ranges <= 12)] * ranges[
                (ranges > 0) & (ranges <= 12), None
            ]
            frames.append([
                round(float(data.time), 2), round(float(x), 3), round(float(y), 3),
                round(heading, 4), *lidar_xy.round(3).tolist(),
                np.rint(hits * 100).astype(int).reshape(-1).tolist(),
            ])

        mujoco.mj_step(model, data)
        for contact in data.contact[:data.ncon]:
            for geom in contact.geom:
                if geom in obstacles:
                    contacts[model.geom(geom).name] += 1
        if stopped_at is not None and data.time - stopped_at >= .5:
            break

    if target != len(ROUTE) or contacts or any(w.number for w in data.warning):
        raise RuntimeError(
            f"Route {target}/{len(ROUTE)}, pose {data.qpos[:3]}, "
            f"contacts {dict(contacts)}, MuJoCo warnings {sum(w.number for w in data.warning)}"
        )
    if np.linalg.norm(data.qvel[:6]) > .025:
        raise RuntimeError("The robot was still moving at the end of the scan.")
    return frames


def watch_scan(port, open_browser):
    from unittest.mock import patch

    from mujoco.studio import app, launch_web, messages, plugin, viewer_protocol, web_viewer
    from mujoco.studio import sim, sim_history, step_control
    from mujoco.studio.web import web_server

    spec = mujoco.MjSpec.from_file(str(PROJECT / "inspector-turtlebot4.mjz"))
    for sensor in list(spec.sensors):
        if not sensor.name.startswith("lidar_"):
            spec.delete(sensor)
    model = spec.compile()
    data = mujoco.MjData(model)
    base = model.body("base_link").id
    motors = [model.actuator(name).id for name in ("left_wheel_motor", "right_wheel_motor")]

    class RoomRoute(plugin.SimPlugin):
        def __init__(self):
            self.waypoint = 0
            self.last_time = -1

        @messages.handler
        def drive(self, event: messages.PreStepEvent):
            if event.model is not model:
                return
            if self.last_time < 0:
                self.handle.dispatch(messages.RequestPauseEvent(sim.PauseState.NORMAL_PAUSED))
            if event.data.time < self.last_time:
                self.waypoint = 0
            self.last_time = event.data.time
            x, y = event.data.xpos[base, :2]
            axes = event.data.xmat[base]
            previous = self.waypoint
            self.waypoint = drive_to_waypoint(
                event.data, x, y, atan2(axes[3], axes[0]), motors, self.waypoint
            )
            if self.waypoint == len(ROUTE) and previous != self.waypoint:
                print(f"Scan complete at {event.data.time:.1f} s.", flush=True)

    bind = web_server.bind_public_socket

    def bind_local(_host, requested_port):
        return bind("127.0.0.1", requested_port)

    def print_local_url(_host, bound_port):
        print(f"TurtleBot 4: http://localhost:{bound_port}/  (Ctrl+C to exit)", flush=True)

    config = viewer_protocol.ViewerConfig(
        title="TurtleBot 4 - Room scan", http_port=port, open_browser=open_browser,
    )
    with patch.object(web_server, "bind_public_socket", bind_local), patch.object(
        web_viewer, "_print_url_banner", print_local_url
    ):
        launch_web.run(
            config, model=model, data=data,
            plugins=[app.App(), step_control.StepControl(), sim_history.SimHistory(), RoomRoute()],
        )


PAGE = """<!doctype html>
<html lang="ru">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Сканирование комнаты · TurtleBot 4</title>
<style>
  :root { color-scheme: dark; font-family: "Segoe UI", sans-serif; background: #10161b; color: #edf2f3; }
  body { margin: 0 auto; padding: 34px 20px; max-width: 1000px; }
  h1 { margin: 0; font-size: clamp(1.5rem, 4vw, 2.2rem); letter-spacing: -.035em; }
  p { color: #aebfc6; margin: 8px 0 20px; }
  canvas { background: #141e25; border: 1px solid #32444d; width: 100%; height: auto; display: block; border-radius: 8px; }
  .controls, .legend { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin: 15px 0; }
  button { min-height: 42px; color: #102021; background: #7be2cd; border: 0; border-radius: 5px; font: inherit; font-weight: 650; padding: 8px 16px; cursor: pointer; }
  button + button { background: #273940; color: #edf2f3; }
  input { flex: 1; min-width: 120px; accent-color: #7be2cd; }
  output { color: #c1ced3; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .legend { color: #aebfc6; font-size: .9rem; }
  .legend span::before { content: ""; display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 7px; background: var(--swatch); }
</style>
<main>
  <h1>Сканирование комнаты</h1>
  <p>TurtleBot 4 · Запись автоматического объезда в MuJoCo</p>
  <canvas id="map" width="1000" height="500" aria-label="Карта замеров лидара и маршрут TurtleBot 4"></canvas>
  <div class="controls">
    <button id="play">Запустить</button>
    <button id="reset">С начала</button>
    <input id="position" type="range" min="0" value="0" aria-label="Время записи">
    <output id="time"></output>
  </div>
  <div class="legend">
    <span style="--swatch:#7be2cd">Измеренные поверхности</span>
    <span style="--swatch:#d1bd86">Маршрут робота</span>
    <span style="--swatch:#5a96ad">Текущие лучи</span>
  </div>
</main>
<script id="recording" type="application/json">__RECORDING__</script>
<script>
  const frames = JSON.parse(document.getElementById("recording").textContent);
  const canvas = document.getElementById("map");
  const ctx = canvas.getContext("2d");
  const play = document.getElementById("play");
  const reset = document.getElementById("reset");
  const position = document.getElementById("position");
  const time = document.getElementById("time");
  const last = frames.length - 1;
  position.max = last;
  let current = 0, start = null, animation = 0;
  const px = x => 55 + 118 * x;
  const py = y => 447 - 118 * y;
  const firstHits = new Map();
  frames.forEach((frame, index) => {
    const hits = frame[6];
    for (let i = 0; i < hits.length; i += 2) {
      const x = Math.round(hits[i] / 3) * .03;
      const y = Math.round(hits[i + 1] / 3) * .03;
      const key = x + "," + y;
      if (!firstHits.has(key)) firstHits.set(key, [index, x, y]);
    }
  });

  function draw(index) {
    current = index;
    position.value = index;
    const [seconds, x, y, yaw, lx, ly, hits] = frames[index];
    time.value = seconds.toFixed(1) + " / " + frames[last][0].toFixed(1) + " с";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#253740";
    ctx.fillStyle = "#aebfc6";
    ctx.font = "14px Segoe UI";
    for (let i = 0; i <= 7; i++) {
      ctx.beginPath(); ctx.moveTo(px(i), py(0)); ctx.lineTo(px(i), py(3.5)); ctx.stroke();
      ctx.fillText(i + " м", px(i) - 7, py(0) + 22);
    }
    for (let i = 0; i <= 3; i++) {
      ctx.beginPath(); ctx.moveTo(px(0), py(i)); ctx.lineTo(px(7.35), py(i)); ctx.stroke();
    }

    ctx.strokeStyle = "#5a96ad38";
    ctx.beginPath();
    for (let i = 0; i < hits.length; i += 2) {
      ctx.moveTo(px(lx), py(ly)); ctx.lineTo(px(hits[i] / 100), py(hits[i + 1] / 100));
    }
    ctx.stroke();
    ctx.fillStyle = "#7be2cd";
    for (const [observed, hx, hy] of firstHits.values()) {
      if (observed > index) break;
      ctx.fillRect(px(hx) - 1.5, py(hy) - 1.5, 3, 3);
    }
    ctx.strokeStyle = "#d1bd86";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px(frames[0][1]), py(frames[0][2]));
    for (let i = 1; i <= index; i++) ctx.lineTo(px(frames[i][1]), py(frames[i][2]));
    ctx.stroke();
    ctx.lineWidth = 1;

    ctx.save();
    ctx.translate(px(x), py(y)); ctx.rotate(-yaw);
    ctx.fillStyle = "#e6f3f1";
    ctx.beginPath(); ctx.arc(0, 0, .17 * 118, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#193036";
    ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-5, -7); ctx.lineTo(-5, 7);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function pause() {
    cancelAnimationFrame(animation);
    animation = 0;
    start = null;
    play.textContent = current === last ? "Повторить" : "Запустить";
  }

  function tick(now) {
    if (start === null) start = now - current * 25;
    draw(Math.min(last, Math.floor((now - start) / 25)));
    if (current === last) pause();
    else animation = requestAnimationFrame(tick);
  }

  play.addEventListener("click", () => {
    if (animation) return pause();
    if (current === last) draw(0);
    play.textContent = "Пауза";
    animation = requestAnimationFrame(tick);
  });
  reset.addEventListener("click", () => { draw(0); pause(); });
  position.addEventListener("input", () => { draw(Number(position.value)); pause(); });
  draw(0);
</script>
</html>
"""


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--web", action="store_true", help="Watch the live run in MuJoCo Studio")
    parser.add_argument("--port", type=int, default=0, help="Local port for the browser viewer")
    parser.add_argument("--no-browser", action="store_true", help="Print the viewer URL only")
    args = parser.parse_args()
    if args.web:
        watch_scan(args.port, not args.no_browser)
        return
    recording = scan_room()
    output = PROJECT / "room-scan.html"
    output.write_text(PAGE.replace("__RECORDING__", json.dumps(recording, separators=(",", ":"))),
                      encoding="utf-8")
    print(f"{len(recording)} scans, {recording[-1][0]} s, {output}")


if __name__ == "__main__":
    main()
