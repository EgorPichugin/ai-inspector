# Inspector workspace

Start the existing Inspector API on port 8771. From this directory run:

```powershell
npm ci
npm run dev
```

Open the local address printed by Vite. The workspace uses the API's browser session through a same-origin proxy. To target another local API, set `$env:INSPECTOR_BACKEND` before starting Vite and configure the API's browser origin to match that backend.

Run `npm run build` to update the Python application's bundled workspace at `/ui/demo.html`. Deploy the updated HTML and JavaScript together. Serving that build requires no Node process.

- `src/App.vue` lays out the project sidebar, persistent BIM workspace and conversation.
- `src/components/` contains the project list, chat messages, composer, inspection table and dialogs. PrimeVue runs in unstyled mode to reuse Inspector's existing styles.
- `src/services/api.js` handles authenticated requests, binary downloads and streamed chat responses.
- `src/workspace/` connects project and conversation state to the API, the document viewer, live camera and inspection evidence. `startWorkspace.js` manages session recovery and coordinates the existing document, upload and work-plan flows.
- The IFC/PDF renderer lives in the sibling `viewer/` package. Changing selection, section boxes or mesh rendering belongs there.
