<script setup>
import ProjectSidebar from "./components/ProjectSidebar.vue";
import WorkspaceHeader from "./components/WorkspaceHeader.vue";
import BimWorkspace from "./components/BimWorkspace.vue";
import ChatPanel from "./components/ChatPanel.vue";
import ProjectDialogs from "./components/ProjectDialogs.vue";
import MediaDialogs from "./components/MediaDialogs.vue";
import EvidenceDialogs from "./components/EvidenceDialogs.vue";
import WorkDialogs from "./components/WorkDialogs.vue";
</script>
<template>
  <div class="shell">
    <ProjectSidebar />
    <main>
      <WorkspaceHeader />
      <div id="notice" class="notice" role="status" hidden></div>
      <section id="empty-projects" hidden>
        <h2>Create your first project</h2>
        <button class="quiet" id="empty-create">New project</button>
      </section>
      <section id="login" class="login">
        <p>Opening Inspector…</p>
        <button id="demo-retry" class="quiet" type="button">Retry</button>
      </section>
      <div id="workspace" class="workspace" hidden>
        <BimWorkspace />
        <div
          id="resize-dialogue"
          class="panel-resizer"
          role="separator"
          tabindex="0"
          aria-label="Dialogue panel width"
          aria-orientation="vertical"
        ></div>
        <ChatPanel />
      </div>
    </main>
  </div>
  <ProjectDialogs />
  <MediaDialogs />
  <EvidenceDialogs />
  <WorkDialogs />
</template>
