# AI Inspector

AI Inspector helps engineers review construction work using site evidence, drawings and building models. It combines a Vue workspace, an IFC/PDF viewer, Python inspection services and a scripted Unitree Go2 simulation.

The current version is independently reworked and developed by Egor Pichugin, with substantial changes to the backend workflows, web workspace and Go2 inspection integration.

**[Open the hosted demo](https://inspector.campuscompile.eu/demo)** · [Run locally](#start-on-windows) · [Publication checks](docs/publication-validation.md)

The hosted demo presents the earlier deployed walkthrough. This repository contains later development, including the Vue workspace and Go2 integration; run it locally to explore the current version.

## What is included

| Directory | Purpose |
| --- | --- |
| `ai_inspector/` | FastAPI backend, persistent chats, inspection workflow and bundled browser workspace |
| `ai_inspector/frontend/` | Vue / PrimeVue workspace source |
| `ai_inspector/viewer/` | IFC and PDF viewer source and build |
| `simulation/mujoco/` | Go2 scene, local capture worker, RGB-D export and browser replay |
| `geometry-engine/` | Reconstruction and scan-to-BIM comparison |
| `drawing_photo_service/` | Drawing and photo inspection service |
| `localization_service/` | Capture localization and coverage |
| `progress4d_service/` | Construction progress processing |
| `ios/` | iPhone capture client; building it requires macOS and Xcode |
| `demo/`, `resources/` | Prepared walkthrough and bundled demonstration assets |

## Start on Windows

Use Python 3.12 and PowerShell. Node.js 24 is needed to rebuild the browser packages; the backend also includes a prebuilt workspace.

From the repository root:

```powershell
py -3.12 -m venv ai_inspector/.venv
.\ai_inspector\.venv\Scripts\python.exe -m pip install -r ai_inspector/requirements.lock
.\ai_inspector\.venv\Scripts\python.exe -m pip install --no-deps -e ./ai_inspector
Copy-Item ai_inspector/.env.example ai_inspector/.env
```

Edit `ai_inspector/.env`: replace both placeholder tokens with distinct random values, set `INSPECTOR_BROWSER_ORIGIN=http://127.0.0.1:8000`, and configure the model and optional services you need. Preserve an existing `.env` when updating a checkout. Generate a token with `python -c "import secrets; print(secrets.token_urlsafe(32))"`.

```powershell
Set-Location ai_inspector
.\.venv\Scripts\python.exe -m uvicorn ai_inspector.main:app --app-dir src --host 127.0.0.1 --port 8000
```

Open <http://127.0.0.1:8000/ui/demo.html>. API documentation is at <http://127.0.0.1:8000/docs>. Fresh clones contain no credentials or saved conversations. AI responses, remote capture and Geometry integration need their configured services; launching the API alone does not configure them.

### Rebuild or develop the workspace

From the repository root:

```powershell
npm --prefix ai_inspector/viewer ci
npm --prefix ai_inspector/viewer run build
npm --prefix ai_inspector/frontend ci
npm --prefix ai_inspector/frontend run build
```

The builds update the backend's bundled viewer and workspace. For Vue development, keep the backend running and use a second terminal:

```powershell
$env:INSPECTOR_BACKEND = "http://127.0.0.1:8000"
npm --prefix ai_inspector/frontend run dev
```

Open the address printed by Vite. Its default API target is port 8771; the variable above selects the port used in this guide. See [frontend documentation](ai_inspector/frontend/README.md).

## Go2 simulation

For the standalone recorded demonstration, install FFmpeg on PATH, then run:

```powershell
.\simulation\mujoco\Start-3D-scan.cmd
```

The launcher prepares its own MuJoCo environment and saves generated media under the ignored `simulation/mujoco/.local/` directory. The robot's route and gait are scripted; this is simulated evidence, not a physical robot integration.

For capture through the Inspector chat, follow the [Go2 setup](simulation/mujoco/README.md#local-b01-capture-and-live-camera). Enable `INSPECTOR_DEVICE_KIND=mujoco_go2` and `INSPECTOR_DEVICE_ID=go2-sim`, and use the same absolute `INSPECTOR_DATA_DIR` for the backend and worker. The Geometry comparison runtime is configured separately with `INSPECTOR_GO2_GEOMETRY_PYTHON`; it is not installed with the backend.

Generate the B01 IFC examples instead of copying local project data:

```powershell
python simulation/mujoco/build-b01-project.py .local/b01-demo
```

This command needs a separate environment with IfcOpenShell, NumPy and Pillow. See the simulator and Geometry component guides for the full setup.

## Prepared walkthrough without an API key

```powershell
python demo/run.py --mode prepared
python demo/run.py --verify-output demo-output
```

The walkthrough downloads and verifies its prepared dataset. It uses recorded results, not fresh AI inference. See [demo/README.md](demo/README.md).

## Checks

With backend dependencies installed, from the repository root:

```powershell
.\ai_inspector\.venv\Scripts\python.exe -B -m unittest discover -s ai_inspector/tests -v
node --test ai_inspector/tests/web/demo-comparison.test.cjs ai_inspector/cloudflare/frontend/index.test.mjs
```

The [offline CI](.github/workflows/offline-checks.yml) also runs Localization and selected Geometry tests. Model calls, native reconstruction and actual device capture require separate integration checks. See [publication validation](docs/publication-validation.md) for what was checked on this snapshot.

## Repository and data policy

Keep API keys in the ignored `.env` or service environment. Installed dependencies, local databases, conversations, captures, generated reports and temporary outputs are excluded. Bundled demonstration resources are retained to preserve the existing examples. The working research and media folders from the local `AI Inspector` directory are not application source and are not included.

The production deployment workflow is manual and additionally gated by the repository variable `INSPECTOR_DEPLOY_ENABLED=true`. Publishing code does not configure hosting or its secrets. Review the [deployment guide](ai_inspector/docs/cloudflare-deployment.md) before enabling it.

Third-party notices and bundled dependency licenses are preserved, including those inside the Go2 archive. This snapshot adds no new license grant for the team application code.

## Project background

This version builds on the original [AI Construction Inspector project](https://github.com/TykhinBiriukov/ai-construction-inspector). Original project contributors: Tykhin Biriukov, Egor Pichugin and Oleg Kulikov. The current independently reworked version is maintained here by Egor Pichugin.

See the [original overview](UPSTREAM.md), [snapshot provenance](docs/repository-snapshot.md) and component documentation for the earlier project history and retained attribution.
