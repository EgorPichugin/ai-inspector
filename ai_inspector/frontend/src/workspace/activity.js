export function createActivity(
  context,
  { $, node, notify, openDocument, timestamp, deviceName },
) {
  const comparisonPhaseLabels = {
    drawing_checklist: "Reading the drawing",
    checklist_reuse: "Using saved checklist",
    photo_inspection: "Checking the photo",
    review: "Reviewing the findings",
  };
  const toolLabels = {
    saved_demo_result: "Opening saved comparison",
    progress4d_result: "Reading construction progress",
    session_import: "Connecting saved inspection result",
    device_status: "Checking capture device",
    session_get: "Reading capture task",
    session_create: "Creating capture task",
    drawing_photo_compare: "Comparing drawing and photo",
    drawing_photo_result: "Reading comparison results",
    delegate_inspection: "Reviewing inspection evidence",
  };
  let activitySync = 0,
    activitySignature = "",
    activityExpanded = new Map();
  function isLiveEvent(run, event) {
    return (
      event?.status === "running" &&
      event.origin === "live" &&
      run.status === "running" &&
      Date.now() - activitySync < 12000 &&
      Date.now() - Date.parse(run.updated_at) < 90000 &&
      !document.hidden
    );
  }
  function updateActivityStatus() {
    const last = context.runs?.at(-1),
      event = last?.activity_events?.at(-1),
      live = isLiveEvent(last || {}, event),
      active = live || !!last?.auto_resume;
    let text = last ? "Response ready" : "AI Inspector is ready";
    if (last?.status === "retryable")
      text = last.auto_resume ? "Analyzing your files" : "Action needed";
    else if (last?.status === "failed") text = "Request failed";
    else if (event?.status === "running")
      text = live
        ? event.kind === "tool"
          ? toolLabels[event.name] || "Working on your request"
          : "Preparing response"
        : "Waiting for server update";
    else if (context.sending) text = "Sending request";
    else if (last && !["completed", "failed"].includes(last.status))
      text = "Waiting for server";
    const phase = Object.entries(last?.comparison_progress?.phases || {}).find(
      ([name, status]) => comparisonPhaseLabels[name] && status === "running",
    );
    if (last?.auto_resume && phase) text = comparisonPhaseLabels[phase[0]];
    $("activity-current").textContent = text;
    $("process-state").textContent = text;
    $("activity-open").classList.toggle("working", active);
    document
      .querySelector(".conversation")
      .classList.toggle("inspector-working", context.sending || active);
    $("activity-graph").classList.toggle("live", active);
    $("activity-feed").classList.toggle("live", active);
    const contextual =
      live && last?.document_selection?.file_id === context.documentId;
    context.viewer.setActivity(last?.document_selection, !!contextual);
  }

  function toolSummary(tool) {
    const r = tool.result || {};
    if (r.error)
      return r.error.message || "This action could not be completed.";
    if (tool.name === "session_import")
      return r.new_geometry_computation === false
        ? "Saved result connected. Evidence review continues automatically."
        : "Saved capture connected.";
    if (tool.name === "device_status")
      return `${deviceName(r.device_id) || "Capture device"} · ${r.online === true ? "Online" : r.online === false ? "Offline" : "Status unavailable"}`;
    const session = r.session === undefined ? r : r.session;
    if (!session) return "No capture task in this dialogue.";
    if (tool.name === "session_create" || tool.name === "session_get")
      return session.capture_state
        ? `Capture task · ${String(session.capture_state).replaceAll("_", " ")}`
        : "Task information received.";
    return "Completed";
  }
  function actionEvents(run) {
    const raw = run.activity_events?.length
      ? run.activity_events
      : (run.tool_results || []).map((tool, i) => ({
          event_id: `legacy-${run.run_id}-${i}`,
          kind: "tool",
          name: tool.name,
          operation_id: tool.operation_id,
          status: tool.result?.error ? "failed" : "completed",
          origin: "unrecorded",
        }));
    const events = [],
      positions = new Map();
    for (const event of raw) {
      // Planning corrections and network retries are diagnostics, not user-facing steps.
      if (String(event.operation_id || "").startsWith("validation-")) continue;
      if (
        event.kind === "tool" &&
        event.operation_id &&
        positions.has(event.operation_id)
      ) {
        events[positions.get(event.operation_id)] = { ...event };
        continue;
      }
      if (event.kind === "model" && events.at(-1)?.kind === "model") {
        events[events.length - 1] = { ...event };
        continue;
      }
      if (event.kind === "tool" && event.operation_id)
        positions.set(event.operation_id, events.length);
      events.push({ ...event });
    }
    return events;
  }
  async function openActionContext(run, fileId) {
    const file = context.files?.find((f) => f.file_id === fileId && !f.deleted);
    if (!file) {
      notify("This file is no longer available in the dialogue.");
      return;
    }
    $("activity-dialog").close();
    await openDocument(file, true);
    if (run.document_selection?.file_id === fileId)
      await context.viewer.focusSelection(run.document_selection);
  }
  function actionCard(run, event, inline = false) {
    const tool = (run.tool_results || []).find((t) =>
      t.event_id
        ? t.event_id === event.event_id
        : t.operation_id === event.operation_id,
    );
    const details = node("details", `action-card action-${event.status}`);
    const key = (inline ? "inline:" : "history:") + event.event_id;
    details.open =
      activityExpanded.get(key) ??
      ["running", "waiting", "failed"].includes(event.status);
    details.addEventListener("click", (e) => {
      if (e.target.closest("summary")) activityExpanded.set(key, !details.open);
    });
    const summary = node("summary"),
      icon = node(
        "span",
        "action-icon",
        event.status === "completed"
          ? "✓"
          : event.status === "failed"
            ? "!"
            : event.status === "waiting"
              ? "Ⅱ"
              : "◌",
      );
    const label = node(
      "span",
      "action-label",
      event.kind === "model"
        ? "Preparing response"
        : toolLabels[event.name] || "Working on your request",
    );
    const badge = node(
      "span",
      "action-state",
      event.status === "waiting" && run.auto_resume
        ? "Working"
        : {
            completed: "Done",
            running: "Running",
            waiting: "Waiting",
            failed: "Failed",
            interrupted: "Interrupted",
          }[event.status] || event.status,
    );
    summary.append(icon, label, badge);
    details.append(summary);
    const body = node("div", "action-body");
    const comparison = [
      "drawing_photo_compare",
      "drawing_photo_result",
    ].includes(event.name);
    const result =
      event.status === "failed"
        ? "This step could not be completed. See the response for what to do next."
        : ["running", "waiting"].includes(event.status)
          ? event.name === "session_import"
            ? "Connecting the saved result; no reconstruction or segmentation."
            : comparison
              ? "The drawing/photo comparison is in progress."
              : "This step is in progress."
          : event.kind === "model"
            ? "Step completed."
            : comparison
              ? tool?.result?.error
                ? "The comparison could not be completed. See the response for details."
                : "Comparison results received."
              : "Step completed.";
    body.append(node("p", "", result));
    if (
      comparison &&
      run.comparison_progress?.operation_id === event.operation_id
    ) {
      for (const [phase, status] of Object.entries(
        run.comparison_progress?.phases || {},
      )) {
        if (comparisonPhaseLabels[phase])
          body.append(
            node(
              "p",
              "",
              `${status === "completed" ? "✓" : "◌"} ${comparisonPhaseLabels[phase]}`,
            ),
          );
      }
    }
    const synthetic =
      event.origin === "synthetic" ||
      tool?.result?.analysis_origin === "synthetic" ||
      tool?.result?.geometry_mode === "mock";
    if (synthetic)
      body.append(node("strong", "action-synthetic", "Synthetic result"));
    if (event.status === "waiting" && run.status === "retryable")
      body.append(
        node(
          "p",
          "action-retry",
          run.auto_resume
            ? "Continuing automatically. You can leave this page open or return later."
            : "Select Resume to continue.",
        ),
      );
    const links = node("div", "action-links");
    const selection = run.document_selection;
    if (selection) {
      const link = node(
        "button",
        "quiet",
        selection.kind === "ifc"
          ? "Open selected BIM elements"
          : "Open selected document area",
      );
      link.onclick = () =>
        openActionContext(run, selection.file_id).catch((e) =>
          notify(e.message),
        );
      links.append(link);
    } else
      for (const id of (run.file_ids || []).slice(0, 3)) {
        const file = context.files?.find((f) => f.file_id === id && !f.deleted);
        if (file) {
          const link = node("button", "quiet", file.name);
          link.onclick = () =>
            openActionContext(run, id).catch((e) => notify(e.message));
          links.append(link);
        }
      }
    if (event.kind === "model" && event.status === "completed" && run.reply) {
      const link = node("button", "quiet", "View response");
      link.onclick = () => {
        $("activity-dialog").close();
        document
          .getElementById("reply-" + run.run_id)
          ?.scrollIntoView({ block: "nearest" });
      };
      links.append(link);
    }
    body.append(links);
    details.append(body);
    return details;
  }
  function renderActivity(runs) {
    const signature = JSON.stringify(
      runs.map((r) => [
        r.run_id,
        r.status,
        r.activity_events,
        r.tool_results,
        r.comparison_progress,
      ]),
    );
    if (activitySignature === signature) return;
    activitySignature = signature;
    $("activity").replaceChildren();
    $("activity-feed").replaceChildren();
    $("activity-graph").replaceChildren();
    const last = runs.at(-1),
      events = last ? actionEvents(last) : [];
    $("activity-feed").hidden = !events.length;
    $("activity-graph").hidden = !events.length;
    if (!runs.length) {
      $("activity").append(
        node(
          "p",
          "process-empty",
          "Actions will appear here when you send a request.",
        ),
      );
      return;
    }
    if (events.length) {
      const agent = node("span", "graph-agent", "AI Inspector");
      $("activity-graph").append(agent);
      const tools = [
        ...new Set(events.filter((e) => e.kind === "tool").map((e) => e.name)),
      ];
      const branches = node("div", "graph-branches");
      for (const name of tools) {
        const event = events.filter((e) => e.name === name).at(-1);
        const branch = node(
          "div",
          `graph-branch${event.status === "running" ? " graph-active" : ""}`,
        );
        branch.append(
          node("i", "graph-link"),
          node("span", "graph-tool", toolLabels[name] || "Inspection task"),
        );
        branches.append(branch);
      }
      if (!tools.length)
        branches.append(
          node("span", "graph-no-tools", "Preparing your response"),
        );
      $("activity-graph").append(branches);
      for (const event of events.slice(-4))
        $("activity-feed").append(actionCard(last, event, true));
    }
    for (const run of [...runs].reverse()) {
      const group = node("section", "process-run");
      group.append(
        node("h3", "", run.text.slice(0, 140)),
        node("small", "process-date", timestamp(run.created_at)),
      );
      const history = actionEvents(run);
      for (const event of history) group.append(actionCard(run, event));
      if (!history.length)
        group.append(
          node(
            "p",
            "process-empty",
            run.status === "completed"
              ? "Response delivered."
              : run.status === "failed"
                ? "This request could not be completed. See the response for details."
                : "Preparing your request.",
          ),
        );
      $("activity").append(group);
    }
  }
  return {
    renderActivity,
    updateActivityStatus,
    sync(time) {
      activitySync = time;
    },
    reset() {
      activitySignature = "";
      activitySync = 0;
      activityExpanded.clear();
    },
  };
}
