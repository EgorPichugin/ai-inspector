# MuJoCo window inspection with Unitree Go2

On Windows, run `Start-3D-scan.cmd`. It requires Python and FFmpeg on PATH.
On first use it can install a local Python environment for MuJoCo 4.0.1.
The launcher opens the recorded MP4 and saves the captures under `.local/`.

Run `python run-go2.py PATH_TO_NEW_OUTPUT_FOLDER` to choose the output path.
Add `--live` to open the MuJoCo viewer and watch the scan as it runs.
Press Enter to simulate an Inspector request to inspect the window. The Go2
stands up from its charging dock in the corner, crosses an open doorway into
the adjacent room and takes one wide RGB-D capture of the wall and two
oblique captures of the window frame. Press Enter again to
start a new run. The launcher records the same request and route as an MP4
with the overview and on-board camera side by side.

The route and gait are scripted. The request is simulated locally. The construction scene follows the four-room ground floor of the furnished IFC.
Three interior openings are unobstructed, and the B01 frame has two tinted panes. Each stop saves an RGB JPEG, a metric float32
depth array and its PNG preview from the same simulation state.

Run `python run-go2.py go2-window-scan.mjz --export-viewer` and drop the archive
into [MuJoCo Live](https://live.mujoco.org/) to orbit the four-room cutaway. The
browser archive shows the Go2 parked on the charging dock. Use the live
viewer or MP4 to watch the mission.

### Interactive browser replay

From this directory, build the browser viewer and export one HTML file:

```powershell
npm --prefix web ci
npm --prefix web run build
python run-go2.py go2-window-scan.html --export-web
```

Open the exported HTML file directly in Chrome or Edge. Use **Запустить съёмку**
to run the route and drag to orbit while Go2 is moving. The browser interpolates
the Go2 poses exported from MuJoCo and reveals the captured photos and depth
previews at the corresponding stops. The file works offline and does not
connect to AI Inspector or run physics in the browser.
The browser opens at eye level in the window room, with the doorway and
window in one view. Drag to look around from that fixed position.
Choose **Вид сверху** to orbit the model and **Вид из комнаты** to return.
In the overhead view, use **Потолок и правая стена** to toggle the translucent
ceiling and right wall.

The Go2 archive supplies the robot model, upstream source and license. The
original TurtleBot room replay remains available via `python scan-room.py`.

### Reconstruct the Go2 scan in Geometry Engine

With the MuJoCo dependencies active, export a new local session:

```powershell
python run-go2.py C:/path/to/new-go2-session --export-capture
```

The session contains the three RGB images, packed depth in metres and a
calibrated camera pose for each shot. The manifest identifies the data as
simulated and records the rotation into the Y-up capture frame.

From the `geometry-engine` directory, with its reconstruction environment
active:

```powershell
python -m scripts.run_reconstruction --session C:/path/to/new-go2-session --no-preview
```

The engine writes the point cloud and mesh to the session's `reconstruction/`
directory.

### Go2 in the existing Inspector chat

Enable the simulator on an Inspector deployment dedicated to this demo:

```powershell
$env:INSPECTOR_DEVICE_ID = "go2-sim"
$env:INSPECTOR_DEVICE_KIND = "mujoco_go2"
```

Use a dedicated scoped device token and the existing Supabase capture storage,
Geometry Engine and Geometry review configuration. This profile serves B01 and
uses the regular capture assignment and review workflow; the default profile
keeps iPhone capture. In the simulator environment install `httpx` and
`websockets`, and start the device with the same scoped token available as
`INSPECTOR_DEVICE_TOKEN`:

```powershell
python go2-device.py --inspector-url https://YOUR-INSPECTOR-ORIGIN
```

In the existing authenticated chat create a B01 conversation, select exactly
one IFC and request “Проверь положение окна с новой съёмкой Go2”. Go2
receives an assignment, takes fresh RGB-D frames in the simulator, then submits
the calibrated capture through the regular upload and completion endpoints.
The backend owns validation, dispatch to Geometry Engine and posting reviewed
findings. The saved capture and its geometry results identify simulated input.

The test IFC revisions can be generated with
`python build-b01-project.py PATH_TO_DEMO_FOLDER` using IfcOpenShell. Choose
one IFC per chat so each review remains bound to its selected revision.

### Local B01 capture and live camera

For a local capture-only demo, start Inspector with `INSPECTOR_DEVICE_KIND=mujoco_go2`
and `INSPECTOR_DEVICE_ID=go2-sim`. From the simulator directory, run this command
in the Python environment containing MuJoCo, NumPy, Pillow and GLFW:

```powershell
python go2-live.py --data-dir "$env:INSPECTOR_DATA_DIR"
```

Use the same absolute Inspector data directory for both processes. This worker
uses a local SQLite mission queue and the existing Go2 scene. It can run
independently of the Supabase assignment worker above.

In the BIM tab, highlight or select the demo window W-B01-01 and send
“Inspect this window”. In **Inspections**, **Watch live** opens the onboard
RGB camera during capture. Click the image to close it while the mission
continues. Completion means the worker has saved the RGB, depth and camera
metadata under `go2-captures/<mission-id>/capture` in the data directory.


For a separate side view during recording, leave the worker running and run
`python go2-live.py --observe --data-dir "$env:INSPECTOR_DATA_DIR"` in a second
terminal. It follows the same mission and displays **Construction site simulation**.
