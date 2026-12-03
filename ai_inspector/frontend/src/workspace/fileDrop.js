export function setupFileDrop({ $, node, canDrop, queueFiles, notify }) {
  const dropTarget = $("document-view"),
    dropStatus = node("p", "sr-only");
  dropStatus.id = "document-drop-status";
  dropStatus.setAttribute("role", "status");
  dropStatus.setAttribute("aria-live", "polite");
  dropTarget.after(dropStatus);
  dropTarget.dataset.dropTarget = "files";
  let fileDragDepth = 0;
  const hasDraggedFiles = (event) =>
    Array.from(event.dataTransfer?.types || []).includes("Files");
  const clearFileDrag = () => {
    fileDragDepth = 0;
    dropTarget.classList.remove("file-drag-over");
    dropStatus.textContent = "";
  };
  dropTarget.addEventListener("dragenter", (event) => {
    if (!hasDraggedFiles(event)) return;
    event.preventDefault();
    fileDragDepth++;
    if (canDrop()) {
      dropTarget.style.setProperty(
        "--file-drop-scroll",
        dropTarget.scrollTop + "px",
      );
      dropTarget.classList.add("file-drag-over");
      dropStatus.textContent = "Drop files to add them to this project.";
    }
  });
  dropTarget.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!event.dataTransfer) return;
    dropTarget.style.setProperty(
      "--file-drop-scroll",
      dropTarget.scrollTop + "px",
    );
    event.dataTransfer.dropEffect =
      hasDraggedFiles(event) && canDrop() ? "copy" : "none";
  });
  dropTarget.addEventListener("dragleave", (event) => {
    if (hasDraggedFiles(event) && --fileDragDepth <= 0) clearFileDrag();
  });
  dropTarget.addEventListener("drop", (event) => {
    event.preventDefault();
    clearFileDrag();
    if (!hasDraggedFiles(event)) return;
    const items = Array.from(event.dataTransfer.items || []);
    if (
      items.some(
        (item) =>
          item.kind === "file" && item.webkitGetAsEntry?.()?.isDirectory,
      )
    ) {
      notify("Drop individual files rather than folders.");
      return;
    }
    queueFiles(Array.from(event.dataTransfer.files || []));
  });
  // Prevent the browser navigating away when a file misses the document pane.
  window.addEventListener("dragover", (event) => {
    if (hasDraggedFiles(event)) {
      event.preventDefault();
      if (!dropTarget.contains(event.target)) clearFileDrag();
    }
  });
  window.addEventListener("drop", (event) => {
    if (hasDraggedFiles(event)) event.preventDefault();
    clearFileDrag();
  });
  window.addEventListener("dragend", clearFileDrag);
  window.addEventListener("blur", clearFileDrag);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") clearFileDrag();
  });
}
