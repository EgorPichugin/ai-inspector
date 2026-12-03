import { ui, actions } from "./state.js";
import { createLiveCamera } from "./liveCamera.js";
export function setupInspections({ $, api, notify, projectId, openResult }) {
  const watchCamera = createLiveCamera({ $, api, projectId });
  let inspectionLoad = 0;
  async function loadInspections() {
    const ticket = ++inspectionLoad;
    try {
      const result = await api(
        "/v1/chats/" + projectId() + "/project/inspections",
      );
      if (ticket === inspectionLoad && ui.tab === "inspections") {
        ui.inspections = result.inspections || [];
        ui.captures = result.captures || [];
        ui.inspectionMessage = "";
      }
    } catch (error) {
      if (ticket === inspectionLoad) ui.inspectionMessage = error.message;
    }
  }
  actions.watchCamera = watchCamera;
  actions.openResult = openResult;
  actions.removeInspection = async (id) => {
    if (!confirm("Remove this inspection from the project list?")) return;
    const project = projectId();
    try {
      await api(
        "/v1/chats/" + project + "/project/inspections/" + id + "/remove",
        { method: "POST" },
      );
      if (project === projectId()) await loadInspections();
    } catch (error) {
      notify(error.message);
    }
  };
  function selectProjectTab(inspections) {
    ui.tab = inspections ? "inspections" : "bim";
    if (inspections) {
      ui.inspectionMessage = "Loading inspectionsâ€¦";
      loadInspections();
    }
  }
  actions.selectProjectTab = selectProjectTab;
  return { loadInspections, selectProjectTab };
}
