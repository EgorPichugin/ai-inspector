import { ui, actions } from "./state.js";
export function setupProjects(
  context,
  {
    $,
    api,
    post,
    uid,
    notify,
    setBusy,
    enterProject,
    mayLeaveProject,
    openDocument,
    loadWorkspace,
    chatDrafts,
    chatPendingKey,
    read,
    write,
  },
) {
  function renderBuildings() {
    ui.projects = context.projects.map((building) => ({
      ...building,
      chats: building.chats.map((item) => ({ ...item })),
    }));
    ui.projectId = context.buildingId;
    ui.chatId = context.chatId;
    const active = context.projects.find(
      (building) => building.chat_id === context.buildingId,
    );
    if (active) $("building-name").textContent = active.name;
  }
  actions.openProject = (id) => {
    if (id !== context.buildingId && mayLeaveProject()) enterProject(id);
  };
  actions.openChat = (id) => {
    if (id !== context.chatId && !context.busy)
      enterProject(context.buildingId, id);
  };
  actions.chatOptions = (id, label, trigger) => {
    const building = context.projects.find(
      (p) => p.chat_id === context.buildingId,
    );
    openChatOptions(
      building,
      building.chats.find((item) => item.chat_id === id),
      label,
      trigger,
    );
  };
  actions.removeProject = async (id) => {
    const building = context.projects.find((p) => p.chat_id === id);
    const active = id === context.buildingId;
    if (
      context.busy ||
      !confirm(
        "Delete “" +
          building.name +
          "” and remove access to all its chats and documents?",
      )
    )
      return;
    setBusy(true);
    try {
      await post("/v1/chats/" + building.chat_id + "/delete-project", {});
      if (active) {
        const url = new URL(location.href);
        url.searchParams.delete("project");
        url.searchParams.delete("chat");
        location.replace(url);
      } else {
        context.projects.splice(context.projects.indexOf(building), 1);
        renderBuildings();
      }
    } catch (error) {
      notify(error.message);
    } finally {
      setBusy(false);
    }
  };
  actions.newChat = async () => {
    const building = context.projects.find(
      (p) => p.chat_id === context.buildingId,
    );
    if (context.busy || context.uploadCount) return;
    setBusy(true);
    try {
      const created = await post("/v1/chats", {
        schema_version: "0.1",
        request_id: uid(),
        room_id: "unspecified",
        building_id: context.buildingId,
      });
      building.chats.splice(1, 0, created);
      await enterProject(context.buildingId, created.chat_id);
    } catch (error) {
      notify(error.message);
      setBusy(false);
    }
  };
  const chatMenu = $("chat-options");
  function openChatOptions(building, item, label, trigger) {
    const box = trigger.getBoundingClientRect();
    chatMenu.style.left =
      Math.max(6, Math.min(box.left, innerWidth - 165)) + "px";
    chatMenu.style.top =
      Math.max(6, Math.min(box.bottom + 3, innerHeight - 105)) + "px";
    chatMenu.showModal();
    $("rename-chat").onclick = () => {
      chatMenu.close();
      const form = $("chat-name-form"),
        input = $("chat-name");
      input.value = label;
      $("rename-dialog").showModal();
      input.select();
      form.onsubmit = async (event) => {
        event.preventDefault();
        const name = input.value.trim();
        if (!name || context.busy) return;
        setBusy(true);
        try {
          const result = await post("/v1/chats/" + item.chat_id + "/rename", {
            name,
          });
          item.display_name = result.name;
          renderBuildings();
        } catch (error) {
          notify(error.message);
        } finally {
          $("rename-dialog").close();
          setBusy(false);
        }
      };
    };
    $("delete-chat").onclick = async () => {
      chatMenu.close();
      if (
        context.busy ||
        context.uploadCount ||
        !confirm("Delete “" + label + "” and its message history?")
      )
        return;
      setBusy(true);
      try {
        await post("/v1/chats/" + item.chat_id + "/delete", {});
        item.deleted = true;
        if (item.chat_id === context.chatId) {
          await enterProject(
            building.chat_id,
            building.chats.find((c) => !c.deleted)?.chat_id || null,
          );
          if (context.chatId === item.chat_id) {
            location.reload();
            return;
          }
        }
        chatDrafts.delete(item.chat_id);
        write(sessionStorage, chatPendingKey(item.chat_id), null);
        renderBuildings();
      } catch (error) {
        notify(error.message);
      } finally {
        setBusy(false);
      }
    };
  }
  chatMenu.onclick = (event) => {
    if (event.target === chatMenu) chatMenu.close();
  };
  let creation = null;
  let attaching = false;
  function openProjectForm(attach) {
    if (context.busy) return;
    creation = null;
    attaching = attach;
    $("project-form").reset();
    for (const input of $("project-form").querySelectorAll("input"))
      input.disabled = false;
    $("building-import-status").textContent = "";
    $("create-title").textContent = attach ? "Attach files" : "New project";
    $("project-title").readOnly = attach;
    $("project-title").value = attach ? $("building-name").textContent : "";
    $("attached-list").hidden = !attach;
    $("attached-list").open = false;
    $("project-form").querySelector(".send").textContent = attach
      ? "Attach"
      : "Create project";
    $("create-building").showModal();
  }
  $("new-building").onclick = () => openProjectForm(false);
  $("empty-create").onclick = () => openProjectForm(false);
  $("create-building").oncancel = (event) => {
    if (context.busy) event.preventDefault();
  };
  $("projects-open").onclick = () => openProjectForm(true);
  function setSidebar(open) {
    document.body.classList.toggle("nav-collapsed", !open);
    $("nav-open").setAttribute("aria-expanded", String(open));
  }
  setSidebar(
    innerWidth > 760 && read(localStorage, "building-nav-collapsed") !== "yes",
  );
  $("nav-open").onclick = () => {
    write(localStorage, "building-nav-collapsed", "no");
    setSidebar(true);
  };
  $("nav-close").onclick = () => {
    write(localStorage, "building-nav-collapsed", "yes");
    setSidebar(false);
  };
  $("project-form").onsubmit = async (event) => {
    event.preventDefault();
    const name = $("project-title").value.trim();
    if (!name || context.busy || (!attaching && !mayLeaveProject())) return;
    const form = event.target,
      status = $("building-import-status"),
      submit = form.querySelector(".send");
    if (!creation) {
      const model = $("building-ifc").files[0],
        drawings = [...$("building-drawings").files];
      if (model && !/\.ifc$/i.test(model.name)) {
        status.textContent = "Choose an .ifc model.";
        return;
      }
      const files = [...(model ? [model] : []), ...drawings];
      if (attaching && !files.length) {
        status.textContent = "Choose an IFC model or a drawings folder.";
        return;
      }
      const limit = context.maxFileSize;
      const invalid = files.find((file) => file.size > limit || !file.size);
      if (invalid) {
        status.textContent =
          invalid.name +
          " must be non-empty and at most " +
          Math.round(limit / 1048576) +
          " MiB.";
        return;
      }
      creation = {
        request: uid(),
        id: attaching ? context.buildingId : null,
        files: files.map((file) => ({ file, id: uid() })),
        index: 0,
      };
    }
    setBusy(true);
    $("attached-list").inert = true;
    for (const control of form.querySelectorAll("input,button"))
      control.disabled = true;
    try {
      if (!creation.id) {
        const project = await post("/v1/chats", {
          schema_version: "0.1",
          request_id: creation.request,
          room_id: "unspecified",
          workspace_name: name,
        });
        creation.id = project.chat_id;
      }
      while (creation.index < creation.files.length) {
        const { id, file } = creation.files[creation.index],
          body = new FormData();
        status.textContent =
          "Uploading " +
          (creation.index + 1) +
          " of " +
          creation.files.length +
          " · " +
          file.name;
        body.append("file_id", id);
        body.append("file", file);
        if (file.webkitRelativePath)
          body.append("relative_path", file.webkitRelativePath);
        await api("/v1/chats/" + creation.id + "/project/files", {
          method: "POST",
          body,
        });
        creation.index++;
      }
      if (attaching) {
        await loadWorkspace();
        const modelId = $("building-ifc").files.length
          ? creation.files[0].id
          : null;
        const model = context.files.find((file) => file.file_id === modelId);
        $("create-building").close();
        if (model) await openDocument(model, true);
      } else enterProject(creation.id);
    } catch (error) {
      status.textContent =
        error.message +
        (creation.id ? " · Uploaded files are saved. Retry to continue." : "");
      submit.textContent = "Retry";
      if (
        creation.id &&
        !context.projects.some((item) => item.chat_id === creation.id)
      ) {
        context.projects.unshift({
          chat_id: creation.id,
          name,
          chats: [{ chat_id: creation.id }],
        });
        renderBuildings();
      }
    } finally {
      setBusy(false);
      $("attached-list").inert = false;
      submit.disabled = false;
      form.querySelector("[data-close]").disabled = false;
    }
  };
  return renderBuildings;
}
