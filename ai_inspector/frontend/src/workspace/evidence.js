export function createEvidenceViews({
  $,
  node,
  api,
  deviceName,
  currentEpoch,
}) {
  function bar(label, value, max, unit) {
    const box = node("div");
    const heading = node("div", "bar-label");
    heading.append(
      node("span", "", label),
      node("span", "", `${value}${unit ? " " + unit : ""}`),
    );
    const track = node("div", "bar-track");
    const fill = node("div", "bar-fill");
    fill.style.width = `${Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0))}%`;
    track.append(fill);
    box.append(heading, track);
    return box;
  }
  let evidenceVersion = 0,
    evidenceUrl = null,
    evidenceDetail = null,
    evidenceFull = false;
  function clearEvidence() {
    evidenceVersion++;
    if (evidenceUrl) URL.revokeObjectURL(evidenceUrl);
    if (evidenceDetail) URL.revokeObjectURL(evidenceDetail);
    evidenceUrl = null;
    evidenceDetail = null;
    $("evidence-image").removeAttribute("src");
    $("evidence-image").hidden = true;
    $("evidence-toggle").hidden = true;
    $("evidence-retry").hidden = true;
  }
  function showEvidenceImage() {
    $("evidence-image").src = evidenceFull ? evidenceUrl : evidenceDetail;
    $("evidence-image").hidden = false;
    $("evidence-toggle").hidden = false;
    $("evidence-toggle").textContent = evidenceFull
      ? "Show detail"
      : "Show full image";
  }
  async function openEvidence(chatId, result, findingIndex, kind, refIndex) {
    clearEvidence();
    const version = evidenceVersion,
      current = currentEpoch();
    const finding = result.report.findings[findingIndex],
      claim = kind === "photo" ? finding.photo_claim : finding.design_claim;
    const region = claim.evidence[refIndex],
      asset = (result.assets || []).find((a) => a.asset_id === region.asset_id);
    $("evidence-title").textContent =
      `${kind === "photo" ? "Photo" : "Drawing"}${asset?.page ? " · page " + asset.page : ""} — ${finding.criterion}`;
    $("evidence-claim").textContent = claim.text;
    $("evidence-status").textContent = "Loading evidence…";
    if (!$("evidence-dialog").open) $("evidence-dialog").showModal();
    $("evidence-retry").onclick = () =>
      openEvidence(chatId, result, findingIndex, kind, refIndex);
    try {
      const blob = await api(
        `/v1/chats/${encodeURIComponent(chatId)}/comparisons/${encodeURIComponent(result.task_id)}/evidence/${findingIndex}/${kind}/${refIndex}`,
        { blob: true },
      );
      if (version !== evidenceVersion || current !== currentEpoch()) return;
      evidenceUrl = URL.createObjectURL(blob);
      const image = new Image();
      image.src = evidenceUrl;
      await image.decode();
      if (version !== evidenceVersion || current !== currentEpoch()) return;
      const [x, y, w, h] = region.bbox,
        padX = Math.max(0.04, w * 0.2),
        padY = Math.max(0.04, h * 0.2);
      const left = Math.max(0, x - padX),
        top = Math.max(0, y - padY),
        right = Math.min(1, x + w + padX),
        bottom = Math.min(1, y + h + padY);
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(
        1,
        Math.ceil((right - left) * image.naturalWidth),
      );
      canvas.height = Math.max(
        1,
        Math.ceil((bottom - top) * image.naturalHeight),
      );
      canvas
        .getContext("2d")
        .drawImage(
          image,
          left * image.naturalWidth,
          top * image.naturalHeight,
          (right - left) * image.naturalWidth,
          (bottom - top) * image.naturalHeight,
          0,
          0,
          canvas.width,
          canvas.height,
        );
      const detail = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (version !== evidenceVersion || current !== currentEpoch()) return;
      if (!detail) throw new Error("Could not display the evidence region.");
      evidenceDetail = URL.createObjectURL(detail);
      evidenceFull = false;
      showEvidenceImage();
      $("evidence-status").textContent =
        "Highlighted area cited by the analysis. Open the full image to see its context.";
    } catch (error) {
      if (version === evidenceVersion && current === currentEpoch()) {
        $("evidence-status").textContent =
          error.message || "Could not load evidence.";
        $("evidence-retry").hidden = false;
      }
    }
  }
  function comparisonResults(run) {
    const results = new Map();
    for (const tool of run.tool_results || []) {
      const r = tool.result;
      if (
        ["drawing_photo_compare", "drawing_photo_result"].includes(tool.name) &&
        r?.task_id &&
        r.report?.findings?.length
      )
        results.set(r.task_id, r);
    }
    return [...results.values()];
  }
  function renderComparison(result, chatId) {
    const box = node("section", "artifact artifact-wide comparison-evidence");
    box.append(node("h4", "", "Drawing and photo comparison"));
    const table = node("table"),
      head = node("thead"),
      heading = node("tr");
    for (const name of ["Detail", "Result", "Evidence"])
      heading.append(node("th", "", name));
    head.append(heading);
    table.append(head);
    const body = node("tbody");
    result.report.findings.forEach((finding, index) => {
      const requirement = result.checklist?.checklist?.items?.find(
        (item) => item.criterion === finding.criterion,
      );
      const categories = {
        geometry: "Geometry",
        material: "Material",
        product: "Product",
        measurement: "Measurement",
        installation: "Installation",
        performance: "Performance",
      };
      const label = categories[requirement?.category]
        ? `${categories[requirement.category]} · ${finding.criterion}`
        : finding.criterion;
      const row = node("tr");
      row.append(
        node("td", "", label),
        node(
          "td",
          "",
          { match: "Match", mismatch: "Mismatch", inconclusive: "Unclear" }[
            finding.verdict
          ] || "Unclear",
        ),
      );
      const links = node("td");
      for (const [kind, key, label] of [
        ["photo", "photo_claim", "Photo"],
        ["drawing", "design_claim", "Drawing"],
      ]) {
        const refs = finding[key]?.evidence || [];
        refs.forEach((region, i) => {
          if (
            !Array.isArray(region.bbox) ||
            region.bbox.length !== 4 ||
            !region.bbox.every(Number.isFinite)
          )
            return;
          const link = node(
            "button",
            "quiet evidence-link",
            label + (refs.length > 1 ? " " + (i + 1) : ""),
          );
          link.type = "button";
          link.setAttribute(
            "aria-label",
            `View ${label.toLowerCase()} evidence ${i + 1}: ${finding.criterion}`,
          );
          link.onclick = () => openEvidence(chatId, result, index, kind, i);
          links.append(link);
        });
      }
      if (!links.childNodes.length)
        links.append(node("span", "", "Unavailable"));
      row.append(links);
      body.append(row);
    });
    table.append(body);
    box.append(table);
    return box;
  }
  function renderArtifact(item) {
    if (!["metric", "bar_chart", "table"].includes(item.type)) return null;
    if (
      item.type === "table" &&
      String(item.source).includes("device_status")
    ) {
      const online = (item.rows || []).find(
        (r) => String(r[0]).toLowerCase() === "online",
      );
      if (
        online &&
        ["true", "false"].includes(String(online[1]).toLowerCase())
      ) {
        const card = node("section", "artifact");
        const name = (item.rows || []).find(
          (r) => String(r[0]).toLowerCase() === "device_id",
        );
        card.append(
          node("h4", "", deviceName(name?.[1]) || "Capture device"),
          node(
            "div",
            "device-status-result",
            String(online[1]).toLowerCase() === "true" ? "Online" : "Offline",
          ),
        );
        return card;
      }
    }
    const box = node(
      "section",
      `artifact${item.type === "table" ? " artifact-wide" : ""}`,
    );
    box.append(node("h4", "", item.title));
    if (item.type === "metric")
      box.append(
        node(
          "div",
          "metric-value",
          `${item.value}${item.unit ? " " + item.unit : ""}`,
        ),
      );
    if (item.type === "bar_chart") {
      const values = (item.values || []).slice(0, 20);
      const max = Math.max(0, ...values);
      values.forEach((value, i) =>
        box.append(bar(item.labels?.[i] || "", value, max, item.unit)),
      );
    }
    if (item.type === "table") {
      const table = node("table"),
        head = node("thead"),
        row = node("tr");
      for (const column of item.columns || [])
        row.append(node("th", "", column));
      head.append(row);
      table.append(head);
      const body = node("tbody");
      for (const values of item.rows || []) {
        const tr = node("tr");
        for (const value of values) tr.append(node("td", "", value ?? "—"));
        body.append(tr);
      }
      table.append(body);
      box.append(table);
    }
    box.append(
      node(
        "div",
        "source",
        `AI summary · Source: ${item.source}. Verify against original evidence.`,
      ),
    );
    return box;
  }
  $("evidence-dialog").addEventListener("close", clearEvidence);
  $("evidence-toggle").addEventListener("click", () => {
    evidenceFull = !evidenceFull;
    showEvidenceImage();
  });
  return { bar, comparisonResults, renderComparison, renderArtifact };
}
