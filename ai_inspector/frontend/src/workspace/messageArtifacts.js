export function createMessageArtifacts({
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
  currentChatId,
}) {
  return function renderMessageArtifacts(run, runs, chatId, scopedSessions) {
    const grid = node("div", "artifact-grid"),
      comparisons = comparisonResults(run);
    for (const item of run.artifacts || []) {
      const source = String(item.source || "");
      if (
        comparisons.length &&
        item.type === "table" &&
        (/drawing_photo_(compare|result)/.test(source) ||
          comparisons.some((r) => source.includes(r.task_id)))
      )
        continue;
      const artifact = renderArtifact(item);
      if (artifact) grid.append(artifact);
    }
    for (const result of comparisons)
      grid.append(comparisonResultCard(result, chatId));
    for (const tool of run.tool_results || []) {
      const ifcView = tool.result?.viewer;
      if (
        tool.name === "ifc_view" &&
        ifcView?.kind === "ifc_view" &&
        ifcView.chat_id === chatId
      ) {
        if (ifcView.mode === "floor_plan" || ifcView.drawing) {
          grid.append(drawingCard(ifcView));
          continue;
        }
        const card = node("section", "geometry-result-card");
        const floor = ifcView.mode === "storey_3d";
        const windows = ifcView.mode === "highlight_windows";
        const title = windows
          ? "Window highlights · Demo"
          : floor
            ? `Floor ${ifcView.storey} · 3D`
            : `Помещение ${ifcView.room_id} · 3D`;
        const button = node(
          "button",
          "quiet",
          windows
            ? "Show windows"
            : floor
              ? "Open floor in 3D"
              : "Открыть помещение",
        );
        button.onclick = () => showIfcView(ifcView);
        card.append(node("h4", "", title), button);
        grid.append(card);
        if (
          run === runs.at(-1) &&
          run.status === "completed" &&
          !presentedIfc.has(run.run_id)
        ) {
          presentedIfc.add(run.run_id);
          setTimeout(() => showIfcView(ifcView), 0);
        }
      }
      if (tool.name === "session_create" && tool.result?.session?.session_id) {
        const saved = tool.result.session,
          session =
            scopedSessions.find(
              (item) => item.session_id === saved.session_id,
            ) || saved;
        const card = node("section", "assignment-card");
        card.append(
          node("strong", "", "Phone assignment"),
          node("code", "", session.session_id),
        );
        card.append(
          node(
            "small",
            "",
            session.device_acknowledged_at
              ? "Acknowledged by the phone."
              : `Waiting for the phone to acknowledge this exact task · ${session.capture_state}.`,
          ),
        );
        grid.append(card);
      }
      if (
        tool.result?.viewer?.kind === "saved_demo" &&
        tool.result.viewer.chat_id === chatId
      ) {
        const result = tool.result,
          card = node("section", "geometry-result-card");
        card.append(node("h4", "", result.title));
        const button = node("button", "quiet", "Open saved result");
        button.onclick = () => showSavedDemo(result);
        card.append(button);
        grid.append(card);
        if (
          run === runs.at(-1) &&
          run.status === "completed" &&
          !presentedProgress.has(run.run_id)
        ) {
          presentedProgress.add(run.run_id);
          const target = chatId;
          setTimeout(() => {
            if (currentChatId() === target) showSavedDemo(result);
          }, 0);
        }
      }

      if (
        tool.name === "progress4d_result" &&
        tool.result?.viewer?.kind === "progress4d" &&
        tool.result.viewer.chat_id === chatId
      ) {
        const card = node("section", "geometry-result-card");
        card.append(
          node("h4", "", "Construction progress · 4D"),
          node(
            "p",
            "",
            `${tool.result.survey_count} surveys · weekly models and stage progress`,
          ),
        );
        const button = node(
          "button",
          "quiet",
          "Open progress and weekly models",
        );
        button.onclick = showProgressInline;
        card.append(button);
        const expand = node("button", "quiet", "Full screen");
        expand.onclick = openProgress4d;
        card.append(expand);
        grid.append(card);
        if (
          run === runs.at(-1) &&
          run.status === "completed" &&
          !presentedProgress.has(run.run_id)
        ) {
          presentedProgress.add(run.run_id);
          const targetChat = chatId;
          setTimeout(() => {
            if (currentChatId() === targetChat) showProgressInline();
          }, 0);
        }
      }
    }
    if (
      run.continuation &&
      run.session_id &&
      scopedSessions.some(
        (s) => s.session_id === run.session_id && s.geometry_result,
      )
    )
      grid.append(geometryResultCard(run.session_id));
    return grid.childNodes.length ? grid : null;
  };
}
