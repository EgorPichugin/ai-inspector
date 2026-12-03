export function createDrawingCards({ $, node, api, files }) {
  const drawingPreviews = new Map();
  function copySheet(source) {
    const canvas = node("canvas");
    canvas.width = source.width;
    canvas.height = source.height;
    canvas.getContext("2d").drawImage(source, 0, 0);
    return canvas;
  }
  async function drawingPreview(view) {
    const base = "/v1/chats/" + encodeURIComponent(view.chat_id) + "/files/";
    const available = files();
    const file = available.find(
      (f) => f.file_id === view.file_id && !f.deleted,
    );
    if (!file) throw Error("Drawing source unavailable.");
    const host = node("div", "drawing-render-host");
    document.body.append(host);
    let status = "";
    const renderer = new ProjectDocuments.Viewer(
      host,
      () => {},
      (value) => {
        status = value;
      },
    );
    const load = async (f) =>
      renderer.open(
        f,
        await api(base + encodeURIComponent(f.file_id) + "/download", {
          blob: true,
        }),
      );
    try {
      await load(file);
      if (!view.drawing) {
        const names = renderer.ifcFloorDrawings?.(view.storey) || [];
        const sheet = available.find(
          (f) => !f.deleted && names.includes(f.name),
        );
        if (sheet) await load(sheet);
        else if (renderer.presentIfc) renderer.presentIfc(view);
        else throw Error("Floor plan unavailable.");
      }
      if (!renderer.source)
        throw Error(status || "Drawing preview unavailable.");
      return copySheet(renderer.source);
    } finally {
      renderer.clear();
      renderer.resize.disconnect();
      host.remove();
    }
  }
  function drawingCard(view) {
    const label = view.drawing || "Floor " + view.storey + " plan";
    const button = node("button", "chat-drawing");
    button.type = "button";
    const caption = node("span", "", label);
    button.append(caption);
    const key = JSON.stringify([view.chat_id, view.file_id, view.storey]);
    async function show() {
      button.disabled = true;
      try {
        if (!drawingPreviews.has(key)) {
          if (drawingPreviews.size >= 10)
            drawingPreviews.delete(drawingPreviews.keys().next().value);
          drawingPreviews.set(key, drawingPreview(view));
        }
        const sheet = await drawingPreviews.get(key);
        button.replaceChildren(copySheet(sheet), caption);
        button.onclick = () => {
          const large = copySheet(sheet);
          large.id = "drawing-large";
          $("dismiss-drawing").replaceChildren(large);
          $("drawing-full").showModal();
        };
      } catch (error) {
        drawingPreviews.delete(key);
        caption.textContent = label + " · " + error.message + " · Retry";
        button.onclick = show;
      } finally {
        button.disabled = false;
      }
    }
    show();
    return button;
  }
  $("dismiss-drawing").onclick = () => $("drawing-full").close();
  $("drawing-full").onclose = () => $("dismiss-drawing").replaceChildren();
  return drawingCard;
}
