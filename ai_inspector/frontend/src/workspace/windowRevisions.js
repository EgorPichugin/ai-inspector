// Save immutable project-level versions. Retrying a failed upload reuses the file ID.
export function windowRevisionSaver({ api, projectId, files, refresh, activate, busy }) {
  let pending;
  return async ({ sourceFile, bytes, view }) => {
    if (busy()) throw Error("Wait for the current operation to finish.");
    const project = projectId();
    if (!project || !files()?.some(f => f.file_id === sourceFile.file_id && !f.deleted))
      throw Error("The source model is no longer in this project.");
    if (!pending || pending.bytes !== bytes || pending.project !== project) {
      const stem = sourceFile.name.replace(/(?:-rev\d+)?\.ifc$/i, "");
      const names = new Set(files().map(f => f.name.toLowerCase()));
      let version = 1;
      while (names.has((stem + "-rev" + version + ".ifc").toLowerCase())) version++;
      pending = { project, bytes, id: crypto.randomUUID(), name: stem + "-rev" + version + ".ifc" };
    }
    const entry = pending;
    const data = new FormData();
    data.append("file_id", entry.id);
    data.append("file", new Blob([bytes], { type: "application/octet-stream" }), entry.name);
    await api("/v1/chats/" + project + "/project/files", { method: "POST", body: data });
    await refresh();
    if (project === projectId()) await activate(entry.id, sourceFile, view);
    pending = null;
  };
}

