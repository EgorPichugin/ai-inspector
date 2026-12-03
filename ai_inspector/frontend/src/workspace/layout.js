export function setupLayout({ $, read, write, viewer }) {
  const root = document.documentElement;
  const layoutKey = "inspector-document-layout";
  let layout = { dialogue: 360, scale: 1, composer: 80, activity: 160 };
  try {
    Object.assign(layout, JSON.parse(read(localStorage, layoutKey) || "{}"));
  } catch {}
  function applyLayout() {
    layout.dialogue = Math.max(
      280,
      Math.min(innerWidth * 0.5, Number(layout.dialogue) || 360),
    );
    layout.scale = Math.max(0.85, Math.min(1.3, Number(layout.scale) || 1));
    root.style.setProperty("--dialogue-width", layout.dialogue + "px");
    root.style.setProperty("--ui-scale", layout.scale);
    layout.composer = Math.max(
      44,
      Math.min(innerHeight * 0.36, Number(layout.composer) || 80),
    );
    layout.activity = Math.max(
      52,
      Math.min(innerHeight * 0.32, Number(layout.activity) || 160),
    );
    root.style.setProperty("--composer-height", layout.composer + "px");
    root.style.setProperty("--activity-height", layout.activity + "px");
    for (const [id, key] of [
      ["resize-composer", "composer"],
      ["resize-activity", "activity"],
    ])
      $(id).setAttribute("aria-valuenow", String(Math.round(layout[key])));
    $("ui-scale").value = String(layout.scale);
    write(localStorage, layoutKey, JSON.stringify(layout));
  }
  for (const [id, key, direction] of [["resize-dialogue", "dialogue", -1]]) {
    const handle = $(id);
    let drag = null;
    handle.onpointerdown = (e) => {
      if (e.button !== 0) return;
      drag = { x: e.clientX, width: layout[key] };
      handle.setPointerCapture(e.pointerId);
    };
    handle.onpointermove = (e) => {
      if (!drag) return;
      layout[key] = drag.width + (e.clientX - drag.x) * direction;
      applyLayout();
    };
    handle.onpointerup = handle.onpointercancel = () => {
      drag = null;
    };
    handle.onkeydown = (e) => {
      if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      e.preventDefault();
      layout[key] += (e.key === "ArrowRight" ? 20 : -20) * direction;
      applyLayout();
    };
  }
  for (const [id, key, direction] of [
    ["resize-composer", "composer", -1],
    ["resize-activity", "activity", 1],
  ]) {
    const handle = $(id);
    let drag = null;
    handle.onpointerdown = (e) => {
      if (e.button !== 0) return;
      drag = { y: e.clientY, height: layout[key] };
      handle.setPointerCapture(e.pointerId);
      root.classList.add("resizing-panels");
      e.preventDefault();
    };
    handle.onpointermove = (e) => {
      if (!drag) return;
      layout[key] = drag.height + (e.clientY - drag.y) * direction;
      applyLayout();
    };
    handle.onpointerup = handle.onpointercancel = () => {
      drag = null;
      root.classList.remove("resizing-panels");
    };
    handle.onkeydown = (e) => {
      if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      layout[key] += (e.key === "ArrowDown" ? 16 : -16) * direction;
      applyLayout();
    };
  }
  addEventListener("resize", applyLayout);
  $("ui-scale").onchange = () => {
    layout.scale = Number($("ui-scale").value);
    applyLayout();
  };
  $("reset-layout").onclick = () => {
    layout = { dialogue: 360, scale: 1, composer: 80, activity: 160 };
    applyLayout();
    viewer.zoom(1);
  };
  applyLayout();
}
