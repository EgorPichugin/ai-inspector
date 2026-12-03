import { windowRevisionSaver } from "./windowRevisions.js";
export function setupBimViewer(
  documentState,
  context,
  {
    $,
    node,
    chosenFiles,
    notify,
    renderFiles,
    clearSavedResults,
    openResult,
    workspacePath,
    api,
    selectProjectTab, projectId, refreshProject, editingBusy,
  },
) {
  function setModelLoading(active) {
    $("model-loading").hidden = !active;
    $("document-view").setAttribute("aria-busy", String(active));
  }

  const viewer = new ProjectDocuments.Viewer(
    $("document-view"),
    (context) => {
      if (
        context &&
        !chosenFiles.has(context.file_id) &&
        chosenFiles.size >= 8
      ) {
        notify("Select up to 8 files per message. Uncheck a file first.");
        return;
      }
      documentState.selection = context;
      $("document-context").hidden = !context;
      if (context) {
        chosenFiles.add(context.file_id);
        $("document-context").querySelector("span").textContent = context.label;
        renderFiles();
      }
    },
    (text) => {
      $("document-status").textContent = /^(Rotate:|Drag on the drawing)/.test(
        text,
      )
        ? ""
        : text.replace(" · drag to select an area", "");
    },
  );
  viewer.saveIfcRevision = windowRevisionSaver({
    api, projectId, refresh: refreshProject, files: () => context.files, busy: editingBusy,
    async activate(id, source, view) {
      if (documentState.openId !== source.file_id) return;
      const file = context.files.find(f => f.file_id === id);
      if (!file) throw Error("The revision was uploaded but is not visible yet. Retry to reopen it.");
      const camera = viewer.camera.position.clone(), target = viewer.controls.target.clone();
      chosenFiles.delete(source.file_id);
      chosenFiles.add(id);
      renderFiles();
      await openDocument(file, true);
      if (viewer.file?.file_id === id && viewer.presentIfc) {
        if (view) viewer.presentIfc(view);
        viewer.camera.position.copy(camera); viewer.controls.target.copy(target); viewer.controls.update();
      }
    }
  });
  function resetDocument() {
    setModelLoading(false);
    clearSavedResults();
    document
      .querySelector(".document-workspace")
      .classList.remove("showing-progress");
    documentState.generation++;
    viewer.clear();
    documentState.openId = null;
    documentState.selection = null;
    $("document-context").hidden = true;
    $("document-name").textContent = "Project documents";
    $("document-download").disabled = true;
    $("document-status").textContent = "";
    $("document-view").replaceChildren(
      node(
        "p",
        "document-empty",
        "Drop files here, or choose them using + in chat.",
      ),
    );
  }
  async function openDocument(file, inspect = false) {
    if (file.deleted || (!inspect && context.busy)) return;
    clearSavedResults();
    if (
      file.origin === "geometry" &&
      file.name === "geometry-review-report.json"
    ) {
      await openResult(file.session_id);
      return;
    }
    document
      .querySelector(".document-workspace")
      .classList.remove("showing-progress");
    const generation = ++documentState.generation;
    viewer.clear();
    documentState.openId = file.file_id;
    $("document-name").textContent = file.name;
    $("document-download").disabled = false;
    const isModel = /\.ifc$/i.test(file.name);
    setModelLoading(isModel);
    $("document-status").textContent = isModel ? "" : "Loading…";
    try {
      const blob = await api(
        `${workspacePath()}/files/${encodeURIComponent(file.file_id)}/download`,
        { blob: true },
      );
      if (isModel)
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        );
      if (generation !== documentState.generation) return;
      await viewer.open(file, blob);
    } catch (error) {
      if (generation === documentState.generation) {
        $("document-status").textContent = error.message;
        notify(error.message);
      }
    } finally {
      if (generation === documentState.generation) setModelLoading(false);
    }
  }
  async function showIfcView(request) {
    if (context.chatId !== request.chat_id) return;
    selectProjectTab(false);
    const file = context.files?.find(
      (f) =>
        f.file_id === request.file_id && !f.deleted && /\.ifc$/i.test(f.name),
    );
    if (!file) {
      notify("IFC для этого вида больше не доступен в чате.");
      return;
    }
    const modelOpen =
      viewer.file?.file_id === file.file_id &&
      viewer.presentIfc &&
      documentState.openId === file.file_id;
    const expected = documentState.generation + (modelOpen ? 0 : 1);
    if (!modelOpen) await openDocument(file, true);
    if (
      expected !== documentState.generation ||
      context.chatId !== request.chat_id ||
      viewer.file?.file_id !== file.file_id
    )
      return;
    try {
      viewer.presentIfc?.(request);
    } catch (error) {
      $("document-status").textContent = error.message;
    }
  }
  return { viewer, openDocument, resetDocument, showIfcView, setModelLoading };
}
