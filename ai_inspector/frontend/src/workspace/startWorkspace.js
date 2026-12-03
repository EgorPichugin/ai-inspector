import { createMessageArtifacts } from "./messageArtifacts.js";
import { setupBimViewer } from "./bimViewer.js";
import { setupWorkPlan } from "./workPlan.js";
import { setupFileDrop } from "./fileDrop.js";
import { createActivity } from "./activity.js";
import { setupProjects } from "./projects.js";
import { createSavedResults } from "./savedResults.js";
import { createEvidenceViews } from "./evidence.js";
import { setupLayout } from "./layout.js";
import { createApi } from "../services/api.js";
import { createDrawingCards } from "./drawings.js";
import { setupInspections } from "./inspections.js";
import { ui } from "./state.js";
export function startWorkspace() {
  const $ = (id) => document.getElementById(id);
  const deviceName = (id) => (id === "iphone-1" ? "Bob device" : id);
  const pointerKey = "inspector-demo-chat",
    pendingKey = "inspector-demo-pending";
  const read = (store, key) => {
    try {
      return store.getItem(key);
    } catch {
      return null;
    }
  };
  const write = (store, key, value) => {
    try {
      if (value == null) store.removeItem(key);
      else store.setItem(key, value);
    } catch {}
  };
  const operatorToken = window.InspectorOperatorSession.get();
  let token = operatorToken,
    epoch = 0,
    overview,
    chat = null,
    pending = null,
    create = null;
  let scopedSessions = [],
    scopedInspections = [];
  let geometryViewer = null;
  const presentedProgress = new Set();
  const presentedIfc = new Set();
  let projects = null,
    buildingId = null,
    initialView = true;
  const chatDrafts = new Map();
  let workState = null,
    workspaceBusy = false,
    uploadQueue = [];
  let workspaceVersion = 0;
  const chosenFiles = new Set();
  let selectionScope = null;
  const fileSelectionKey = () =>
    overview?.project_id && chat?.chat_id
      ? `inspector-files:${overview.project_id}:${chat.chat_id}`
      : null;
  function restoreFileSelection() {
    const key = fileSelectionKey();
    if (!key || selectionScope === key) return;
    chosenFiles.clear();
    selectionScope = key;
    try {
      const ids = JSON.parse(read(sessionStorage, key) || "[]");
      if (Array.isArray(ids))
        for (const id of ids.slice(0, 8))
          if (typeof id === "string") chosenFiles.add(id);
    } catch {}
  }
  function saveFileSelection() {
    const key = fileSelectionKey();
    if (key && key === selectionScope)
      write(sessionStorage, key, JSON.stringify([...chosenFiles]));
  }
  let sending = false,
    refreshing = false,
    historySignature = "";
  let conversationScrollPending = false;
  function scrollConversationToEnd() {
    conversationScrollPending = true;
    requestAnimationFrame(() => {
      const messages = $("messages");
      // Working states hide the history; wait until it has a visible layout.
      if (!conversationScrollPending || !messages.clientHeight) return;
      messages.scrollTop = messages.scrollHeight;
      conversationScrollPending = false;
    });
  }
  new ResizeObserver(() => {
    if (conversationScrollPending) scrollConversationToEnd();
  }).observe($("messages"));
  const uid = () => crypto.randomUUID();
  const timestamp = (value) =>
    value ? new Date(value).toLocaleString() : "Not reported";
  const node = (tag, className, text) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = String(text);
    return el;
  };
  function notify(text = "") {
    $("notice").textContent = text;
    $("notice").hidden = !text;
  }
  const chatPendingKey = (id) =>
    `inspector-pending:${overview?.project_id}:${id}`;
  function remember() {
    if (chat?.chat_id)
      write(
        sessionStorage,
        chatPendingKey(chat.chat_id),
        pending ? JSON.stringify(pending) : null,
      );
    write(
      localStorage,
      pointerKey,
      chat?.chat_id
        ? JSON.stringify({
            chat_id: chat.chat_id,
            project_id: overview?.project_id,
          })
        : null,
    );
    write(
      sessionStorage,
      pendingKey,
      pending || create
        ? JSON.stringify({
            pending,
            create,
            chat_id: chat?.chat_id,
            project_id: overview?.project_id,
            auth_mode: window.InspectorOperatorSession.mode(),
          })
        : null,
    );
  }
  let preview = null;
  const api = createApi(() => token, lock);
  const voice = window.InspectorVoice({
    api,
    button: $("voice-input"),
    input: $("message"),
    notify,
  });
  $("chat-form").addEventListener("submit", () => voice.cancel(), true);
  function lock() {
    voice.cancel();
    $("voice-input").hidden = true;
    closeProgress4d();
    geometryViewer?.clear();
    if (window.InspectorOperatorSession.get() === token)
      window.InspectorOperatorSession.set("").catch((error) =>
        notify(error.message),
      );
    epoch++;
    token = "";
    chat = null;
    pending = null;
    create = null;
    overview = null;
    scopedSessions = [];
    scopedInspections = [];
    projects = null;
    workState = null;
    workspaceBusy = false;
    chosenFiles.clear();
    selectionScope = null;
    uploadQueue = [];
    for (const dialog of document.querySelectorAll("dialog")) dialog.close();
    $("workspace").hidden = true;
    $("login").hidden = false;
    $("connection").hidden = true;
    ui.messages = [];
    ui.results = [];
    ui.hasChat = false;
    ui.projects = [];
    $("activity").replaceChildren();
    activity.reset();
    historySignature = "";
    conversationScrollPending = false;
    resetDocument();
  }
  function unlock() {
    voice.refresh();
    $("login").hidden = true;
    $("workspace").hidden = !buildingId;
    $("empty-projects").hidden = !!buildingId;
  }
  function controls() {
    $("building-nav").inert = !projects || sending || workspaceBusy;
    $("projects-open").disabled = !buildingId || sending || workspaceBusy;
    $("document-view").inert = sending || !!pending;
    $("clear-document-context").disabled = sending || !!pending;
    $("attach-file").disabled = !token || sending || workspaceBusy || !!pending;
    $("add-plan-item").disabled = !token || workspaceBusy;
    $("import-plan").disabled = !chat || workspaceBusy;
    $("room").readOnly = !!chat || !!create || sending;
    if (chat?.room_id) $("room").value = chat.room_id;
    $("message").disabled = !chat || sending || !!pending || workspaceBusy;
    $("send").hidden = !!pending && !sending;
    $("send").disabled =
      !chat || sending || workspaceBusy || !!uploadQueue.length;
    $("resume").hidden =
      !pending || sending || !!chat?.runs?.at(-1)?.auto_resume;
    $("resume").disabled = sending;
    $("run-status").textContent =
      pending && !sending && !chat?.runs?.at(-1)?.auto_resume
        ? "Select Resume to continue your request."
        : "";
    const review = chat?.geometry_reviews?.find((r) =>
      ["waiting_configuration", "failed"].includes(r.status),
    );
    if (review && !sending && !pending)
      $("run-status").textContent =
        review.status === "failed"
          ? "Inspection needs attention."
          : "Inspection is waiting for service configuration.";
    updateActivityStatus();
    renderGeometryProgress();
    for (const button of $("suggestions").querySelectorAll("button"))
      button.disabled = sending || !!pending;
  }
  function renderGeometryProgress() {
    let panel = $("geometry-progress");
    if (!panel) {
      panel = node("div", "action-card");
      panel.id = "geometry-progress";
      $("activity-open").after(panel);
    }
    const run = chat?.runs?.at(-1),
      review = chat?.geometry_reviews
        ?.filter((r) => r.status !== "cancelled")
        .at(-1);
    const importing =
      run?.active_tool === "session_import" &&
      !["completed", "failed"].includes(run.status);
    panel.hidden = !review && !importing;
    panel.replaceChildren();
    if (panel.hidden) return;
    const stale =
      importing &&
      run.status === "running" &&
      Date.now() - Date.parse(run.updated_at) > 90000;
    const paused =
      stale || run?.status === "retryable" || review?.status === "failed";
    const labels = {
      waiting_geometry: "Reading saved inspection result",
      preparing_evidence: "Preparing evidence",
      reviewing: "Checking findings",
      summarizing: "Preparing the report",
      completed: "Inspection completed",
      waiting_configuration: "Waiting for service configuration",
      retrying: "Retrying the saved inspection",
      failed: "Inspection paused",
    };
    const label = paused
      ? review?.status === "failed"
        ? "Inspection paused — see error details"
        : "Processing interrupted — resume the saved request"
      : importing
        ? "Connecting saved inspection result"
        : labels[review?.status] || "Preparing evidence";
    panel.append(node("p", "", label));
    if (review && !importing) {
      $("activity-current").textContent = label;
      $("process-state").textContent = label;
    }
    if (!paused && review?.status !== "completed") {
      const progress = node("progress");
      progress.setAttribute("aria-label", label);
      if (review?.status === "reviewing" && review.batches > 0) {
        progress.max = review.batches;
        progress.value = review.reviewed;
        panel.append(
          node(
            "p",
            "",
            `${review.reviewed} of ${review.batches} groups checked`,
          ),
        );
      }
      panel.append(progress);
    }
    const saved =
      importing ||
      scopedSessions.find((s) => s.session_id === chat?.session_id)
        ?.geometry_job?.processing_mode === "saved_result";
    panel.append(
      node(
        "small",
        "",
        paused
          ? "The last state is preserved."
          : saved
            ? "Using existing results. Reconstruction and segmentation are not repeated."
            : "The inspection continues automatically.",
      ),
    );
    const updated = review?.updated_at || run?.updated_at;
    if (updated)
      panel.append(
        node(
          "small",
          "",
          `Last update: ${new Date(updated).toLocaleTimeString()}`,
        ),
      );
  }
  const { bar, comparisonResults, renderComparison, renderArtifact } =
    createEvidenceViews({
      $,
      node,
      api,
      deviceName,
      currentEpoch: () => epoch,
    });
  const activity = createActivity(
    {
      get runs() {
        return chat?.runs;
      },
      get sending() {
        return sending;
      },
      get documentId() {
        return documentState.openId;
      },
      get files() {
        return workState?.files;
      },
      get viewer() {
        return viewer;
      },
    },
    {
      $,
      node,
      notify,
      openDocument: (...args) => openDocument(...args),
      timestamp,
      deviceName,
    },
  );
  const { updateActivityStatus, renderActivity } = activity;
  function renderConversation() {
    const runs = chat?.runs || [];
    const visibleRuns =
      sending &&
      pending &&
      !runs.some((run) => run.request_id === pending.request_id)
        ? [...runs, pending]
        : runs;
    const signature = JSON.stringify([
      visibleRuns,
      chat?.geometry_reviews,
      scopedSessions.map((s) => [
        s.session_id,
        s.capture_state,
        s.device_acknowledged_at,
        s.geometry_result?.job_id,
        s.processing_state,
      ]),
    ]);
    $("suggestions").hidden = false;
    if (historySignature !== signature) {
      const follow =
        !historySignature ||
        $("messages").scrollHeight -
          $("messages").scrollTop -
          $("messages").clientHeight <
          100;
      historySignature = signature;
      ui.draft = preview?.text || "";
      ui.hasChat = Boolean(chat);
      ui.messages = visibleRuns.map((run) => {
        const draft =
          preview && preview.id === run.request_id && !run.reply && !run.error;
        const reply =
          run.display_reply ||
          run.reply ||
          run.error?.message ||
          (draft && preview.text) ||
          "";
        const artifacts = renderMessageArtifacts(
          run,
          runs,
          chat.chat_id,
          scopedSessions,
        );
        return {
          run,
          reply,
          draft,
          artifacts,
          thinking:
            run === visibleRuns.at(-1) &&
            ((run === pending && sending) ||
              ["pending", "running"].includes(run.status) ||
              run.auto_resume),
        };
      });
      ui.results = scopedSessions
        .filter(
          (s) =>
            s.geometry_result &&
            !runs.some((r) => r.continuation && r.session_id === s.session_id),
        )
        .map((s) => geometryResultCard(s.session_id));

      if (follow) scrollConversationToEnd();
    }
    renderActivity(runs);
    const last = runs.at(-1);
    if (last && !["completed", "failed"].includes(last.status)) {
      if (!pending || pending.request_id !== last.request_id) {
        // Preserve an existing frozen payload, including its image, on refresh.
        pending = {
          schema_version: "0.1",
          request_id: last.request_id,
          text: last.text,
          file_ids: last.file_ids || [],
        };
        if (last.document_selection && !last.auto_resume) {
          notify(
            "This request is still running. Resume from the browser tab that sent its document selection.",
          );
          pending = null;
        }
        remember();
      }
    } else if (last && pending?.request_id === last.request_id) {
      pending = null;
      remember();
      if (!sending) $("message").value = "";
    }
    controls();
  }
  async function refresh() {
    if (!token || refreshing) return;
    const current = epoch;
    refreshing = true;
    try {
      const data = await api("/v1/operator/overview");
      if (current !== epoch) return;
      overview = data;
      if (!projects) {
        const catalog = await api("/v1/chats?projects=true");
        if (current !== epoch) return;
        const saved = JSON.parse(read(localStorage, pointerKey) || "null");
        const legacyKey = "inspector-original-project:" + overview.project_id;
        const roots = catalog.projects.filter((item) => !item.building_id);
        const old = roots.filter((item) => !item.name);
        const originalId = read(localStorage, legacyKey);
        const original = originalId
          ? old.find((item) => item.chat_id === originalId)
          : old.find((item) => item.chat_id === saved?.chat_id) || old[0];
        const choices = roots.filter((item) => item.name);
        if (original) {
          write(localStorage, legacyKey, original.chat_id);
          choices.push({ ...original, name: overview.project_id });
        }
        const requested = new URL(location.href).searchParams.get("project");
        for (const project of choices) {
          project.chats = [
            project,
            ...catalog.projects.filter(
              (item) => item.building_id === project.chat_id,
            ),
          ];
        }
        const params = new URL(location.href).searchParams;
        const active =
          choices.find((item) => item.chat_id === requested) ||
          choices.find((item) =>
            item.chats.some((c) => c.chat_id === saved?.chat_id),
          ) ||
          choices[0];
        if (active) {
          buildingId = active.chat_id;
          const currentChat =
            active.chats.find(
              (item) => !item.deleted && item.chat_id === params.get("chat"),
            ) ||
            active.chats.find(
              (item) => !item.deleted && item.chat_id === saved?.chat_id,
            ) ||
            active.chats.find((item) => !item.deleted);
          chat = currentChat ? { chat_id: currentChat.chat_id } : null;
          pending = chat
            ? JSON.parse(
                read(sessionStorage, chatPendingKey(chat.chat_id)) || "null",
              )
            : null;
        }
        projects = choices;
        remember();
        renderBuildings();
      }
      if (chat?.chat_id) {
        const id = chat.chat_id;
        const result = await api(`/v1/chats/${encodeURIComponent(id)}`);
        if (current !== epoch) return;
        if (chat?.chat_id === id) {
          chat = result;
          if (initialView) markHistoryPresented(result);
        }
      }
      const scopeChat = chat?.chat_id;
      const ids = [
        ...new Set(
          [
            chat?.session_id,
            ...(chat?.runs || []).map((run) => run.session_id),
          ].filter(Boolean),
        ),
      ];
      const linkedSessions = await Promise.all(
        ids.map(
          (id) =>
            data.sessions.find((session) => session.session_id === id) ||
            api(`/v1/sessions/${encodeURIComponent(id)}`),
        ),
      );
      const inspectionIds = [
        ...new Set(linkedSessions.map((session) => session.inspection_id)),
      ];
      const linkedInspections = await Promise.all(
        inspectionIds.map(
          (id) =>
            data.inspections.find(
              (inspection) => inspection.inspection_id === id,
            ) || api(`/v1/inspections/${encodeURIComponent(id)}`),
        ),
      );
      if (current !== epoch || scopeChat !== chat?.chat_id) return;
      const workspaceRead = workspaceVersion;
      const workspaceData = buildingId
        ? await api(`${workspacePath()}/workspace`)
        : null;
      if (current !== epoch || scopeChat !== chat?.chat_id) return;
      if (workspaceRead === workspaceVersion) workState = workspaceData;
      scopedSessions = linkedSessions;
      scopedInspections = linkedInspections;
      geometryViewer?.sync(
        chat?.chat_id,
        JSON.stringify([
          chat?.geometry_reviews,
          linkedSessions.map((s) => [
            s.session_id,
            s.processing_state,
            s.geometry_result?.job_id,
          ]),
        ]),
      );
      if (current !== epoch) return;
      $("connection").hidden = true;
      activity.sync(Date.now());
      renderFiles();
      renderProgress();
      renderConversation();
      unlock();
      if (initialView && workState) {
        initialView = false;
        const models = workState.files.filter(
          (f) => !f.deleted && /\.ifc$/i.test(f.name),
        );
        const model = models.sort((a, b) =>
          b.created_at.localeCompare(a.created_at),
        )[0];
        if (model && !documentState.openId) await openDocument(model, true);
      }
    } catch (error) {
      if (current === epoch) {
        activity.sync(0);
        updateActivityStatus();
        $("connection").textContent = "Connection lost";
        $("connection").hidden = false;
        notify(
          `Could not refresh: ${error.message}. Displayed data may be stale.`,
        );
      }
    } finally {
      refreshing = false;
    }
  }
  async function send() {
    if (
      !chat ||
      sending ||
      workspaceBusy ||
      !token ||
      !overview ||
      chat?.runs?.at(-1)?.auto_resume
    )
      return;
    if (uploadQueue.length) {
      notify("Finish or retry the pending upload before sending the task.");
      return;
    }
    if (
      !pending &&
      (!$("chat-form").reportValidity() || !$("message").value.trim())
    )
      return;
    const current = epoch;
    sending = true;
    notify();
    if (!pending)
      pending = {
        schema_version: "0.1",
        request_id: uid(),
        text: $("message").value.trim(),
        file_ids: [...chosenFiles],
        ...(documentState.selection
          ? { document_selection: documentState.selection }
          : {}),
      };
    remember();
    $("message").value = "";
    renderConversation();
    try {
      const id = pending.request_id;
      const onDelta = (piece) => {
        if (current !== epoch || pending?.request_id !== id) return;
        if (piece === null) {
          preview = null;
          historySignature = "";
          renderConversation();
          return;
        }
        if (!preview) preview = { id, text: "" };
        preview.text += piece;
        const follow =
          $("messages").scrollHeight -
            $("messages").scrollTop -
            $("messages").clientHeight <
          100;
        if (ui.messages.at(-1)?.draft) ui.draft = preview.text;
        else {
          historySignature = "";
          renderConversation();
        }
        if (follow) scrollConversationToEnd();
      };
      const result = await api(`/v1/chats/${chat.chat_id}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/x-ndjson",
        },
        body: JSON.stringify(pending),
        onDelta,
      });
      preview = null;
      historySignature = "";
      if (current !== epoch) return;
      if (["completed", "failed"].includes(result.status)) {
        pending = null;
        $("message").value = "";
        remember();
      }
      if (result.error && !result.auto_resume) notify(result.error.message);
      const runs = (chat.runs || []).filter((r) => r.run_id !== result.run_id);
      chat = { ...chat, runs: [...runs, result] };
      renderConversation();
      if (
        result.tool_results?.some(
          (t) => t.name === "go2_window_capture" && t.result?.id,
        )
      )
        selectProjectTab(true);
    } catch (error) {
      if (current !== epoch) return;
      if (error.status === 422) {
        $("message").value = pending?.text || "";
        pending = null;
        if (!chat) create = null;
        remember();
        notify(`Please correct the request: ${error.message}`);
      } else
        notify(
          `Response not confirmed: ${error.message}. Resume the saved request safely.`,
        );
    } finally {
      preview = null;
      historySignature = "";
      sending = false;
      if (current === epoch) {
        renderConversation();
        await refresh();
      }
    }
  }
  const post = (path, body) =>
    api(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const workspacePath = () =>
    chat ? `/v1/chats/${chat.chat_id}` : `/v1/chats/${buildingId}/project`;
  async function loadWorkspace() {
    if (!buildingId) return;
    const current = epoch,
      id = chat?.chat_id,
      version = ++workspaceVersion;
    const result = await api(`${workspacePath()}/workspace`);
    if (
      current !== epoch ||
      chat?.chat_id !== id ||
      version !== workspaceVersion
    )
      return;
    workState = result;
    renderFiles();
    renderProgress();
  }
  function renderFiles() {
    if (!chat) {
      chosenFiles.clear();
      selectionScope = null;
    }
    if (workState) restoreFileSelection();
    const files = workState?.files || [];
    for (const id of chosenFiles)
      if (!files.some((f) => f.file_id === id && !f.deleted))
        chosenFiles.delete(id);
    if (workState) saveFileSelection();
    if (
      documentState.selection &&
      !files.some(
        (f) => f.file_id === documentState.selection.file_id && !f.deleted,
      )
    ) {
      documentState.selection = null;
      $("document-context").hidden = true;
    }
    $("selected-files").replaceChildren();
    const documents = $("project-documents");
    documents.replaceChildren();
    for (const file of files.filter(
      (f) => !f.deleted && f.origin !== "inspector",
    )) {
      const row = node("div", "project-file");
      const check = node("input");
      check.type = "checkbox";
      check.checked = chosenFiles.has(file.file_id);
      check.setAttribute("aria-label", "Include " + file.name + " in message");
      check.onchange = () => {
        if (check.checked && chosenFiles.size >= 8) {
          check.checked = false;
          notify("Select up to 8 files per message.");
          return;
        }
        if (check.checked) chosenFiles.add(file.file_id);
        else {
          chosenFiles.delete(file.file_id);
          if (documentState.selection?.file_id === file.file_id)
            viewer.clearSelection();
        }
        renderFiles();
      };
      const button = node("button", "quiet", file.relative_path || file.name);
      button.onclick = () => {
        $("create-building").close();
        openDocument(file);
      };
      row.append(check, button);
      documents.append(row);
    }
    if (!documents.childElementCount)
      documents.textContent = "No documents yet.";
    for (const id of chosenFiles) {
      const file = files.find((f) => f.file_id === id);
      if (!file || documentState.selection?.file_id === id) continue;
      const chip = node("span", "selected-chip");
      chip.append(node("span", "", file.name));
      const remove = node("button", "", "×");
      remove.type = "button";
      remove.setAttribute("aria-label", `Remove ${file.name} from message`);
      remove.disabled = sending || !!pending;
      remove.onclick = () => {
        chosenFiles.delete(id);
        renderFiles();
      };
      chip.append(remove);
      $("selected-files").append(chip);
    }
  }
  async function downloadFile(file) {
    const blob = await api(
      `${workspacePath()}/files/${encodeURIComponent(file.file_id)}/download`,
      { blob: true },
    );
    downloadBlob(blob, file.name);
  }
  function downloadBlob(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = node("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function setAttachmentIcon(retry = false) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"),
      path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    path.setAttribute(
      "d",
      retry
        ? "M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"
        : "M12 5v14M5 12h14",
    );
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.8");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    const button = $("attach-file");
    button.replaceChildren(svg);
    button.title = retry ? "Retry upload" : "Attach files";
    button.setAttribute("aria-label", button.title);
  }
  function canUploadFiles() {
    return (
      !!token &&
      !!overview &&
      !workspaceBusy &&
      !sending &&
      !pending &&
      !chat?.runs?.at(-1)?.auto_resume
    );
  }
  function queueFiles(files) {
    if (!canUploadFiles()) {
      notify("Wait for the current request to finish before adding files.");
      $("file-input").value = "";
      return false;
    }
    if (uploadQueue.length) {
      notify("Retry the pending upload before adding other files.");
      $("file-input").value = "";
      return false;
    }
    if (!files.length) return false;
    const limit = overview?.max_bim_bytes || 8 * 1024 * 1024;
    if (files.some((file) => file.size > limit)) {
      notify(
        `Each file must be no larger than ${(limit / 1024 / 1024).toLocaleString(undefined, { maximumFractionDigits: 2 })} MiB.`,
      );
      $("file-input").value = "";
      return false;
    }
    uploadQueue = files.map((file) => ({ file, id: uid() }));
    uploadFiles();
    return true;
  }
  async function uploadFiles(forExample = false) {
    const allowed = forExample
      ? !!token &&
        !!overview &&
        !workspaceBusy &&
        !sending &&
        !pending &&
        !chat?.runs?.at(-1)?.auto_resume
      : canUploadFiles();
    if (!allowed || !uploadQueue.length) return false;
    const current = epoch,
      queue = uploadQueue;
    workspaceBusy = true;
    controls();
    notify();
    try {
      const owner = chat?.chat_id,
        active = () =>
          current === epoch && uploadQueue === queue && chat?.chat_id === owner;
      while (queue.length) {
        if (!active()) return;
        const entry = queue[0],
          form = new FormData();
        form.append("file_id", entry.id);
        form.append("file", entry.file);
        await api(`${workspacePath()}/files`, { method: "POST", body: form });
        if (!active()) return;
        await loadWorkspace();
        if (!active()) return;
        const uploaded = workState?.files?.find((f) => f.file_id === entry.id);
        if (!uploaded)
          throw Error("The uploaded file is not visible in the workspace yet.");
        queue.shift();
        if (chosenFiles.size < 8) chosenFiles.add(entry.id);
        renderFiles();
        if (!forExample && /\.(ifc|pdf|png|jpe?g|webp)$/i.test(uploaded.name))
          await openDocument(uploaded);
      }
      if (!active()) return;
      $("file-input").value = "";
      notify();
      return true;
    } catch (error) {
      if (current === epoch) {
        if (
          error.status >= 400 &&
          error.status < 500 &&
          ![408, 429].includes(error.status)
        ) {
          uploadQueue = [];
          $("file-input").value = "";
          notify(`Upload rejected: ${error.message}. Choose a file again.`);
        } else
          notify(
            `Upload was not confirmed: ${error.message}. Use Retry upload to reuse the same upload ID.`,
          );
      }
    } finally {
      if (current === epoch) {
        workspaceBusy = false;
        controls();
        setAttachmentIcon(!!uploadQueue.length);
      }
    }
  }
  $("attach-file").addEventListener("click", () => {
    if (!canUploadFiles()) return;
    if (uploadQueue.length) uploadFiles();
    else $("file-input").click();
  });
  $("file-input").addEventListener("change", () => {
    queueFiles([...$("file-input").files]);
  });
  setupFileDrop({
    $,
    node,
    canDrop: () => canUploadFiles() && !uploadQueue.length,
    queueFiles,
    notify,
  });
  for (const button of document.querySelectorAll("[data-close]"))
    button.addEventListener("click", () => $(button.dataset.close).close());
  const documentState = { selection: null, openId: null, generation: 0 };
  const { viewer, openDocument, resetDocument, showIfcView, setModelLoading } =
    setupBimViewer(
      documentState,
      {
        get busy() {
          return sending || Boolean(pending);
        },
        get chatId() {
          return chat?.chat_id;
        },
        get files() {
          return workState?.files;
        },
      },
      {
        $,
        node,
        chosenFiles,
        notify,
        renderFiles,
        clearSavedResults: () => clearSavedResults(),
        openResult: (sessionId) =>
          geometryViewer.open(chat.chat_id, { sessionId }),
        workspacePath,
        api,
        projectId: () => buildingId,
        refreshProject: loadWorkspace,
        editingBusy: () => workspaceBusy || sending || Boolean(pending),
        selectProjectTab: (value) => selectProjectTab(value),
      },
    );
  // Render a sheet using a separate viewer so inspecting it preserves the BIM camera and selection.
  const drawingCard = createDrawingCards({
    $,
    node,
    api,
    files: () => workState?.files || [],
  });
  const { loadInspections, selectProjectTab } = setupInspections({
    $,
    api,
    notify,
    projectId: () => buildingId,
    openResult: (item) =>
      geometryViewer.open(item.chat_id, {
        sessionId: item.session_id,
        scope: "findings",
      }),
  });
  const { showSavedDemo, clearSavedResults } = createSavedResults({
    $,
    node,
    api,
    notify,
    resetDocument,
    currentGeneration: () => documentState.generation,
    chatId: () => chat.chat_id,
  });
  function comparisonResultCard(result, chatId) {
    const card = node("section", "geometry-result-card");
    card.append(node("h4", "", "Drawing and photo comparison"));
    const open = node("button", "quiet", "View findings and evidence");
    open.type = "button";
    open.onclick = () => {
      if (chat?.chat_id !== chatId) return;
      resetDocument();
      $("document-name").textContent = "Drawing and photo findings";
      $("document-view").replaceChildren(renderComparison(result, chatId));
    };
    card.append(open);
    return card;
  }
  async function showProgressInline() {
    clearSavedResults();
    if (!chat?.chat_id) return;
    setModelLoading(false);
    const chatId = chat.chat_id,
      generation = ++documentState.generation;
    viewer.clear();
    documentState.openId = null;
    documentState.selection = null;
    $("document-context").hidden = true;
    document
      .querySelector(".document-workspace")
      .classList.add("showing-progress");
    $("document-name").textContent = "Construction progress · 4D";
    $("document-download").disabled = true;
    $("document-status").textContent = "Loading progress…";
    try {
      const result = await api(`/v1/chats/${chatId}/progress4d`);
      if (generation !== documentState.generation || chat?.chat_id !== chatId)
        return;
      const url = new URL(result.viewer_path, location.origin);
      if (
        url.origin !== location.origin ||
        url.pathname !== "/ui/progress4d/viewer.html"
      )
        throw new Error("Invalid viewer address");
      const frame = node("iframe", "progress4d-inline");
      frame.title = "Construction progress and weekly models";
      frame.referrerPolicy = "no-referrer";
      frame.src = url.href;
      $("document-view").replaceChildren(frame);
      $("document-status").textContent = "";
    } catch (error) {
      if (generation === documentState.generation)
        $("document-status").textContent = error.message;
    }
  }
  let progress4dGeneration = 0;
  function closeProgress4d() {
    progress4dGeneration++;
    $("progress4d-dialog").close();
    $("progress4d-frame").removeAttribute("src");
  }
  $("progress4d-close").onclick = closeProgress4d;
  $("progress4d-dialog").addEventListener("cancel", (event) => {
    event.preventDefault();
    closeProgress4d();
  });
  async function openProgress4d() {
    if (!chat?.chat_id) return;
    const generation = ++progress4dGeneration;
    $("progress4d-dialog").showModal();
    $("progress4d-status").textContent = "Loading 4D result…";
    try {
      const result = await api(`/v1/chats/${chat.chat_id}/progress4d`);
      if (generation !== progress4dGeneration) return;
      const url = new URL(result.viewer_path, location.origin);
      if (
        url.origin !== location.origin ||
        url.pathname !== "/ui/progress4d/viewer.html"
      )
        throw new Error("Invalid 4D viewer address");
      $("progress4d-frame").src = url.href;
      $("progress4d-status").textContent = "";
    } catch (error) {
      if (generation === progress4dGeneration)
        $("progress4d-status").textContent = error.message;
    }
  }
  geometryViewer = new InspectionViewer($("geometry-dialog"), api);
  function geometryResultCard(sessionId) {
    const card = node("section", "geometry-result-card");
    card.append(
      node("h4", "", "Captured geometry and inspection results"),
      node(
        "p",
        "",
        "Explore the model, review decisions and the captured evidence.",
      ),
    );
    const actions = node("div", "geometry-result-actions"),
      chatId = chat.chat_id;
    for (const [scope, label] of [
      ["model", "Open model"],
      ["findings", "View findings and evidence"],
    ]) {
      const button = node("button", "quiet", label);
      button.type = "button";
      button.onclick = () => geometryViewer.open(chatId, { sessionId, scope });
      actions.append(button);
    }
    card.append(actions);
    return card;
  }
  $("clear-document-context").onclick = () => {
    if (documentState.selection)
      chosenFiles.delete(documentState.selection.file_id);
    viewer.clearSelection();
    renderFiles();
  };
  $("multi-select").onclick = () => {
    viewer.multiSelect = !viewer.multiSelect;
    $("multi-select").setAttribute("aria-pressed", String(viewer.multiSelect));
  };
  $("document-download").onclick = () => {
    const file = workState?.files?.find(
      (f) => f.file_id === documentState.openId,
    );
    if (file) downloadFile(file).catch((e) => notify(e.message));
  };
  $("zoom-in").onclick = () => viewer.zoom(1.2);
  $("zoom-out").onclick = () => viewer.zoom(1 / 1.2);
  $("page-prev").onclick = () =>
    viewer.next(-1).catch((e) => notify(e.message));
  $("page-next").onclick = () => viewer.next(1).catch((e) => notify(e.message));
  setupLayout({ $, read, write, viewer });
  $("activity-open").onclick = () => $("activity-dialog").showModal();
  const renderProgress = setupWorkPlan(
    {
      get workspace() {
        return workState;
      },
      get busy() {
        return workspaceBusy;
      },
      get chatId() {
        return chat?.chat_id;
      },
    },
    {
      $,
      node,
      bar,
      uid,
      api,
      post,
      notify,
      timestamp,
      chosenFiles,
      workspacePath,
      loadWorkspace,
      downloadBlob,
      setBusy(value) {
        workspaceBusy = value;
        controls();
      },
    },
  );
  function enterProject(id, conversation = id) {
    const url = new URL(location.href);
    url.searchParams.set("project", id);
    if (conversation) url.searchParams.set("chat", conversation);
    else url.searchParams.delete("chat");
    if (id === buildingId) return switchChat(conversation, url);
    location.assign(url);
  }
  function markHistoryPresented(conversation) {
    for (const run of conversation.runs || []) {
      if (run.status === "completed") {
        presentedIfc.add(run.run_id);
        presentedProgress.add(run.run_id);
      }
    }
  }
  async function switchChat(id, url) {
    if (id === chat?.chat_id || sending) return;
    if (uploadQueue.length) {
      notify("Finish the pending file upload before switching chats.");
      workspaceBusy = false;
      controls();
      return;
    }
    const current = ++epoch;
    workspaceBusy = true;
    controls();
    try {
      const [next, state] = id
        ? await Promise.all([
            api("/v1/chats/" + id),
            api("/v1/chats/" + id + "/workspace"),
          ])
        : [null, await api("/v1/chats/" + buildingId + "/project/workspace")];
      if (current !== epoch) return;
      if (chat) chatDrafts.set(chat.chat_id, $("message").value);
      voice.cancel();
      remember();
      notify();
      chat = next;
      workState = state;
      workspaceVersion++;
      preview = null;
      create = null;
      pending = JSON.parse(read(sessionStorage, chatPendingKey(id)) || "null");
      scopedSessions = [];
      scopedInspections = [];
      historySignature = "";
      activity.reset();
      $("message").value = chatDrafts.get(id) || "";
      if (next) markHistoryPresented(next);
      history.replaceState(null, "", url);
      remember();
      renderBuildings();
      renderFiles();
      renderProgress();
      renderConversation();
    } catch (error) {
      if (current === epoch) notify(error.message);
    } finally {
      if (current === epoch) {
        workspaceBusy = false;
        controls();
      }
    }
  }
  function mayLeaveProject() {
    return (
      !$("message").value.trim() ||
      confirm("Discard the unsent message and switch chats?")
    );
  }
  const renderBuildings = setupProjects(
    {
      get projects() {
        return projects;
      },
      get chatId() {
        return chat?.chat_id;
      },
      get buildingId() {
        return buildingId;
      },
      get busy() {
        return workspaceBusy;
      },
      get files() {
        return workState?.files;
      },
      get uploadCount() {
        return uploadQueue.length;
      },
      get maxFileSize() {
        return overview.max_bim_bytes;
      },
    },
    {
      $,
      api,
      post,
      uid,
      notify,
      setBusy(value) {
        workspaceBusy = value;
        controls();
      },
      enterProject,
      mayLeaveProject,
      openDocument,
      loadWorkspace,
      chatDrafts,
      chatPendingKey,
      read,
      write,
    },
  );
  $("demo-retry").onclick = () => location.reload();
  $("chat-form").addEventListener("submit", (event) => {
    event.preventDefault();
    send();
  });
  $("resume").addEventListener("click", send);
  for (const button of $("suggestions").querySelectorAll("button"))
    button.addEventListener("click", () => {
      $("message").value = button.dataset.prompt;
      $("message").focus();
    });
  $("message").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229)
      return;
    if (event.metaKey || event.ctrlKey) {
      event.preventDefault();
      const input = $("message");
      input.setRangeText("\n", input.selectionStart, input.selectionEnd, "end");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    } else if (!event.shiftKey && !event.altKey) {
      event.preventDefault();
      send();
    }
  });
  setInterval(() => {
    if (token && !document.hidden) {
      refresh();
      if (ui.tab === "inspections") loadInspections();
    }
  }, 5000);
  setInterval(() => {
    if (token) updateActivityStatus();
  }, 1000);
  const renderMessageArtifacts = createMessageArtifacts({
    node,
    comparisonResults,
    renderArtifact,
    comparisonResultCard,
    drawingCard,
    showIfcView,
    presentedIfc,
    presentedProgress,
    showSavedDemo,
    showProgressInline,
    openProgress4d,
    geometryResultCard,
    currentChatId: () => chat?.chat_id,
  });
  async function openWorkspace() {
    await window.InspectorOperatorSession.ready;
    token = window.InspectorOperatorSession.get();
    if (!token) {
      $("login").hidden = false;
      $("workspace").hidden = true;
      return;
    }
    await refresh();
  }
  window.InspectorOperatorSession.subscribe(() => location.reload());
  openWorkspace();
}
