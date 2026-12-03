<template>
  <dialog id="chat-options" aria-label="Chat options">
    <button id="rename-chat" autofocus>Rename</button>
    <button id="delete-chat">Delete</button>
  </dialog>
  <dialog id="rename-dialog" aria-labelledby="rename-title">
    <form id="chat-name-form">
      <h2 id="rename-title">Rename chat</h2>
      <label
        >Chat name<input id="chat-name" required maxlength="100" autofocus />
      </label>
      <div class="dialog-actions">
        <button type="button" class="quiet" data-close="rename-dialog">
          Cancel
        </button>
        <button class="send">Save</button>
      </div>
    </form>
  </dialog>
  <dialog id="create-building" aria-labelledby="create-title">
    <form id="project-form">
      <h2 id="create-title">New project</h2>
      <label
        >Building name<input
          id="project-title"
          required
          maxlength="100"
          autofocus
        />
      </label>
      <label
        >IFC model <input type="file" id="building-ifc" accept=".ifc" />
      </label>
      <label
        >Drawings folder
        <input type="file" id="building-drawings" webkitdirectory multiple />
      </label>
      <p id="building-import-status" role="status"></p>
      <div class="dialog-actions">
        <button class="quiet" type="button" data-close="create-building">
          Cancel
        </button>
        <button class="send">Create project</button>
      </div>
    </form>
    <details id="attached-list" hidden>
      <summary>Attached files</summary>
      <div id="project-documents"></div>
    </details>
  </dialog>
</template>
