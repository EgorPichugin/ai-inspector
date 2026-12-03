export function createSavedResults({
  $,
  node,
  api,
  notify,
  resetDocument,
  currentGeneration,
  chatId,
}) {
  let savedDemoCleanup = () => {};
  async function openSavedDemo(result) {
    const prefix = `/v1/chats/${encodeURIComponent(chatId())}/saved-demo-assets/`;
    if (
      result.viewer?.chat_id !== chatId() ||
      [result.drawing, result.photo, result.model]
        .filter(Boolean)
        .some(
          (path) =>
            !path.startsWith(prefix) ||
            !/^[-a-z0-9]+$/.test(path.slice(prefix.length)),
        )
    )
      return;
    resetDocument();
    const generation = currentGeneration();
    document
      .querySelector(".document-workspace")
      .classList.add("showing-progress");
    $("document-name").textContent = result.title;
    const host = node("div", "saved-demo-output"),
      images = node("div", "saved-demo-images");
    host.append(node("p", "muted", result.summary), images);
    $("document-view").replaceChildren(host);
    const urls = [];
    let model = null;
    savedDemoCleanup = () => {
      for (const url of urls) URL.revokeObjectURL(url);
      model?.clear?.();
    };
    try {
      await Promise.all(
        [
          ["drawing", "Drawing"],
          ["photo", "Photo"],
        ]
          .filter(([key]) => result[key])
          .map(async ([key, label]) => {
            const figure = node("figure"),
              slot = node("div", "demo-image-slot"),
              img = node("img"),
              status = node("div", "asset-loading");
            img.alt = label;
            img.hidden = true;
            status.setAttribute("role", "status");
            status.setAttribute("aria-live", "polite");
            slot.append(img, status);
            figure.append(node("figcaption", "", label), slot);
            images.append(figure);
            async function load() {
              slot.classList.add("is-loading");
              slot.setAttribute("aria-busy", "true");
              img.hidden = true;
              status.className = "asset-loading";
              status.replaceChildren(
                node("span", "asset-spinner"),
                node("span", "", `Loading ${label.toLowerCase()}…`),
              );
              try {
                const blob = await api(result[key], { blob: true });
                if (generation !== currentGeneration()) return;
                const url = URL.createObjectURL(blob);
                urls.push(url);
                img.src = url;
                await img.decode();
                if (generation !== currentGeneration()) return;
                img.hidden = false;
                status.hidden = true;
                slot.classList.remove("is-loading");
                slot.setAttribute("aria-busy", "false");
              } catch (error) {
                if (generation !== currentGeneration()) return;
                slot.classList.remove("is-loading");
                slot.setAttribute("aria-busy", "false");
                status.hidden = false;
                status.className = "asset-load-error";
                const retry = node("button", "quiet", "Retry");
                retry.type = "button";
                retry.onclick = () => {
                  status.hidden = false;
                  load();
                };
                status.replaceChildren(
                  node("span", "", `Could not load ${label.toLowerCase()}.`),
                  retry,
                );
              }
            }
            await load();
          }),
      );
      if (generation !== currentGeneration()) return;

      if (result.model) {
        const section = node("section", "saved-demo-model"),
          tools = node("div", "saved-demo-tools"),
          canvas = node("div", "saved-model-canvas"),
          caption = node("p", "muted");
        tools.append(node("strong", "", "Project model"));
        section.append(tools, canvas, caption);
        images.prepend(section);
        model = new ProjectDocuments.GeometryModel(
          canvas,
          () => {},
          (text) => (caption.textContent = text),
        );
        const fit = node("button", "quiet", "Fit model");
        fit.onclick = () => model.zoom(1);
        tools.append(fit);
        const blob = await api(result.model, { blob: true });
        if (generation !== currentGeneration()) return;
        await model.openArtifact("ifc", blob);
      }
      if (result.report?.findings) {
        const table = node("table"),
          head = node("tr");
        for (const title of ["Detail", "Result", "Observation"])
          head.append(node("th", "", title));
        table.append(head);
        for (const finding of result.report.findings) {
          const row = node("tr");
          for (const text of [
            finding.criterion,
            { match: "Match", mismatch: "Mismatch", inconclusive: "Unclear" }[
              finding.verdict
            ] || "Unclear",
            finding.justification ||
              finding.reasoning ||
              finding.explanation ||
              finding.photo_claim?.text ||
              "",
          ])
            row.append(
              node(
                "td",
                "",
                typeof text === "string" ? text : JSON.stringify(text),
              ),
            );
          table.append(row);
        }
        host.append(table);
      }
    } catch (error) {
      if (generation === currentGeneration())
        $("document-status").textContent = error.message;
    }
    return generation;
  }

  async function showSavedDemo(result) {
    if (result.geometry_evidence) {
      resetDocument();
      const generation = currentGeneration();
      document
        .querySelector(".document-workspace")
        .classList.add("showing-progress");
      $("document-name").textContent = result.title;
      const data = result.geometry_evidence,
        host = node("div", "saved-demo-output geometry-demo");
      $("document-view").replaceChildren(host);
      const base = `/v1/chats/${encodeURIComponent(chatId())}/saved-demo-assets/`,
        safe = (path) =>
          typeof path === "string" &&
          path.startsWith(base) &&
          /^geometry-([a-f0-9]+|comparison)$/.test(path.slice(base.length));
      let comparison = null,
        epoch = 0;
      const urls = [];
      savedDemoCleanup = () => {
        epoch++;
        urls.forEach((url) => URL.revokeObjectURL(url));
        comparison?.destroy();
      };
      const modelHost = node("section", "comparison-viewer"),
        loading = node("p", "muted", "Loading comparison models…");
      modelHost.append(loading);
      host.append(modelHost);
      const objects = data.objects.filter(
        (obj) => obj.match_status === "matched" && obj.ifc_guid,
      );
      try {
        if (!safe(result.comparison))
          throw Error(
            "Reopen the comparison use case to load its updated models.",
          );
        const modelData = await api(result.comparison);
        if (generation !== currentGeneration()) return;
        comparison = DemoComparison.create(
          modelHost,
          modelData,
          objects.map((o) => o.id),
        );
      } catch (e) {
        loading.textContent = "Model comparison unavailable: " + e.message;
      }
      const selector = node("div", "geometry-object-tabs");
      selector.setAttribute("aria-label", "Matched objects");
      const measurements = node("div", "geometry-measurements"),
        focus = node("button", "quiet", "Show in 3D"),
        frames = node("div", "demo-actions"),
        gallery = node("div", "geometry-evidence"),
        note = node(
          "p",
          "muted",
          "Recorded measurements require review: boundaries and absolute accuracy are not verified. Three-model display uses the supplied HTML; measurements and photos use the saved Geometry report.",
        );
      host.append(selector, measurements, focus, note, frames, gallery);
      const labelFor = (obj) => {
        const name =
          obj.type === "door"
            ? "Door"
            : obj.type === "window"
              ? "Window"
              : "Element";
        const same = objects.filter((o) => o.type === obj.type);
        return same.length === 1 ? name : name + " " + (same.indexOf(obj) + 1);
      };
      async function showFrame(photo, button) {
        const ticket = ++epoch;
        frames
          .querySelectorAll("button")
          .forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
        gallery.replaceChildren();
        urls.splice(0).forEach((url) => URL.revokeObjectURL(url));
        const main = node("figure", "evidence-primary"),
          large = node("img"),
          largeWrap = node("div", "evidence-media"),
          caption = node("figcaption"),
          thumbs = node("div", "evidence-thumbnails");
        largeWrap.append(large);
        main.append(largeWrap, caption);
        gallery.append(main, thumbs);
        for (const [key, label] of [
          ["overlay_url", "Evidence overlay"],
          ["rgb_url", "Original photo"],
          ["mask_url", "Segmentation mask"],
        ]) {
          if (!safe(photo[key])) continue;
          try {
            const blob = await api(photo[key], { blob: true });
            if (ticket !== epoch || generation !== currentGeneration()) return;
            const url = URL.createObjectURL(blob);
            urls.push(url);
            // This saved phone capture uses native sensor buffers; its overlays are already upright.
            const nativeFrameIds = new Set([
              "cf50f812-1032-4653-8ec6-098b95c2a165",
              "a1c3bb67-b7e5-493b-9ad7-b1a53d1ac2e9",
              "b19c8eb3-01b1-4e61-bd16-2d4a60d10351",
              "36e302db-ce73-40bc-b517-85820f84534b",
              "cf1369b6-f64f-4790-92d5-b3a58c5f6d15",
              "31827066-f301-40d4-83fd-a7b5fd20ec45",
              "ae3e92a3-2bd8-4f0e-83d8-cdfe4afec24e",
              "19e23887-1ab5-4bd5-8385-a307a5faa5f8",
            ]);
            const rotated =
              key !== "overlay_url" && nativeFrameIds.has(photo.frame_id);
            const orient = (wrap, image) => {
              const w = image.naturalWidth,
                h = image.naturalHeight;
              if (!w || !h) return;
              const ratio = rotated ? h / w : w / h;
              wrap.classList.toggle("sensor-rotated", rotated);
              wrap.style.aspectRatio = String(ratio);
              wrap.style.setProperty("--image-ratio", String(w / h));
              wrap.style.setProperty("--upright-ratio", String(ratio));
            };
            const thumb = node("button", "evidence-thumbnail"),
              img = node("img"),
              wrap = node("div", "evidence-media");
            thumb.type = "button";
            img.onload = () => orient(wrap, img);
            img.src = url;
            img.alt = label;
            wrap.append(img);
            thumb.append(wrap, node("span", "", label));
            thumb.setAttribute("aria-pressed", "false");
            const select = () => {
              large.onload = () => orient(largeWrap, large);
              large.src = url;
              large.alt = label;
              if (large.complete) orient(largeWrap, large);
              caption.textContent = label;
              thumbs
                .querySelectorAll("button")
                .forEach((b) =>
                  b.setAttribute("aria-pressed", String(b === thumb)),
                );
            };
            thumb.onclick = select;
            thumbs.append(thumb);
            if (!large.getAttribute("src")) select();
          } catch (e) {
            thumbs.append(node("p", "", "Could not load " + label));
          }
        }
      }
      function selectObject(obj, button) {
        selector
          .querySelectorAll("button")
          .forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
        measurements.replaceChildren();
        frames.replaceChildren();
        const name = labelFor(obj),
          cm = (value) =>
            Number.isFinite(value)
              ? (value > 0 ? "+" : "") + (value * 100).toFixed(1) + " cm"
              : "Not measured";
        measurements.append(node("strong", "", name + " · Review needed"));
        const table = node("table"),
          head = node("tr");
        for (const text of ["Measurement", "Design", "Observed", "Difference"])
          head.append(node("th", "", text));
        table.append(head);
        for (const [key, label] of [
          ["width", "Width"],
          ["height", "Height"],
        ]) {
          const m = obj.dimensions?.[key] || {},
            row = node("tr");
          for (const text of [
            label,
            Number.isFinite(m.ifc) ? (m.ifc * 100).toFixed(1) + " cm" : "—",
            Number.isFinite(m.scan) ? (m.scan * 100).toFixed(1) + " cm" : "—",
            cm(m.difference),
          ])
            row.append(node("td", "", text));
          table.append(row);
        }
        measurements.append(table);
        const offsets = node("div", "geometry-offsets");
        for (const [key, label] of [
          ["along_wall", "Along wall"],
          ["vertical", "Vertical"],
          ["normal_to_wall", "From wall plane"],
        ])
          offsets.append(
            node("span", "", label + ": " + cm(obj.displacement?.[key])),
          );
        measurements.append(
          offsets,
          node(
            "p",
            "muted",
            "Signed differences are scan minus design in the report axes. They do not establish a confirmed installation defect.",
          ),
        );
        focus.onclick = () => {
          if (comparison?.selectPair(obj.id, obj.ifc_guid)) {
            host.scrollTop = 0;
            $("document-view").scrollTop = 0;
          } else
            notify(
              "This object has no matching pair in the supplied 3D display.",
            );
        };
        comparison?.selectPair(obj.id, obj.ifc_guid, { focusView: false });
        obj.photos.forEach((photo, i) => {
          const b = node("button", "quiet", "View " + (i + 1));
          b.type = "button";
          b.onclick = () => showFrame(photo, b);
          frames.append(b);
        });
        if (obj.photos.length) showFrame(obj.photos[0], frames.firstChild);
        else
          gallery.replaceChildren(node("p", "", "No photo evidence supplied."));
      }
      objects.forEach((obj) => {
        const b = node("button", "quiet", labelFor(obj));
        b.type = "button";
        b.onclick = () => selectObject(obj, b);
        selector.append(b);
      });
      if (objects.length) selectObject(objects[0], selector.firstChild);
      else host.append(node("p", "", "No matched objects in this result."));
      return;
    }
    const loadedGeneration = await openSavedDemo(result);
    if (loadedGeneration !== currentGeneration()) return;
    if (
      !result.variants?.length ||
      $("document-name").textContent !== result.title
    )
      return;
    const host = $("document-view").querySelector(".saved-demo-output");
    if (!host) return;
    const choices = node("div", "demo-actions");
    choices.setAttribute("aria-label", "Comparison photo");
    for (const variant of result.variants) {
      const button = node("button", "quiet", variant.label);
      button.type = "button";
      button.setAttribute(
        "aria-pressed",
        String(result.photo === variant.photo),
      );
      button.onclick = () =>
        showSavedDemo({
          ...result,
          photo: variant.photo,
          report: variant.report,
        });
      choices.append(button);
    }
    host.prepend(choices);
    const selected = result.variants.find((v) => v.photo === result.photo);
    const figures = [...host.querySelectorAll(".saved-demo-images figure")];
    for (const figure of figures) {
      const img = figure.querySelector("img"),
        wrap = node("div", "demo-evidence-image");
      img.before(wrap);
      wrap.append(img);
      figure.querySelector("figcaption").textContent =
        img.alt === "Photo" ? selected?.label || "Photo" : "Window Drawing.png";
    }
    const note = node(
      "p",
      "demo-evidence-note",
      "Select a detail to locate its reference regions. Marks are manually prepared for the demo, not agent-generated evidence.",
    );
    const table = host.querySelector("table");
    if (!table) return;
    table.before(note);
    const rows = [...table.querySelectorAll("tr")].slice(1);
    rows.forEach((row, i) => {
      const finding = result.report.findings[i],
        button = node("button", "demo-detail-button", finding.criterion);
      button.type = "button";
      button.setAttribute("aria-pressed", "false");
      row.cells[0].replaceChildren(button);
      row.cells[1].textContent =
        {
          match: "Visual match",
          mismatch: "Visual difference",
          inconclusive: "Insufficient evidence",
        }[finding.verdict] || "Insufficient evidence";
      const select = () => {
        for (const r of rows) {
          r.classList.remove("evidence-selected");
          r.querySelector("button").setAttribute("aria-pressed", "false");
        }
        row.classList.add("evidence-selected");
        button.setAttribute("aria-pressed", "true");
        for (const old of host.querySelectorAll(".demo-evidence-box"))
          old.remove();
        for (const figure of figures) {
          const img = figure.querySelector("img"),
            key = img.alt === "Photo" ? "photo" : "drawing",
            wrap = figure.querySelector(".demo-evidence-image");
          for (const [x, y, w, h] of finding.evidence?.[key] || []) {
            const box = node("span", "demo-evidence-box");
            box.setAttribute(
              "aria-label",
              finding.criterion + " — manually marked region",
            );
            Object.assign(box.style, {
              left: x * 100 + "%",
              top: y * 100 + "%",
              width: w * 100 + "%",
              height: h * 100 + "%",
            });
            wrap.append(box);
          }
        }
        const missing = ["drawing", "photo"].filter(
          (key) => !finding.evidence?.[key]?.length,
        );
        note.textContent =
          finding.criterion +
          " · Manually marked demo references." +
          (missing.length
            ? " No visible evidence region in " +
              missing.join(" or ") +
              ". Hidden construction and measurements cannot be verified from these images."
            : " Compare the highlighted areas; these are visual observations, not compliance verdicts.");
        host
          .querySelector(".saved-demo-images")
          .scrollIntoView({ block: "nearest" });
      };
      button.onclick = select;
      row.onclick = (e) => {
        if (!e.target.closest("button")) select();
      };
    });
  }

  return {
    showSavedDemo,
    clearSavedResults() {
      savedDemoCleanup();
      savedDemoCleanup = () => {};
    },
  };
}
