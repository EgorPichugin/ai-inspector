<script setup>
import ProjectList from "./ProjectList.vue";
</script>
<template>
  <aside id="building-sidebar" aria-label="Projects">
    <div class="nav-brand">
      <div class="sidebar-logo" role="img" aria-label="Inspector · IA — Inspector Agent">
        <svg class="sidebar-logo-symbol" viewBox="-2 -2 204 219" aria-hidden="true">
          <use href="/ui/inspector-logo.svg#bim-symbol" />
        </svg>
        <div class="sidebar-logo-type" aria-hidden="true">
          <svg viewBox="362 95 817 181">
            <use href="/ui/inspector-logo.svg#wordmark" />
          </svg>
          <span>IA — Inspector Agent</span>
        </div>
      </div>
      <button
        id="nav-close"
        aria-label="Collapse sidebar"
        title="Collapse sidebar"
      >
        ‹
      </button>
    </div>
    <nav id="building-nav" aria-label="Buildings and chats">
      <div class="nav-heading">
        <h2>Projects</h2>
        <button id="new-building" title="New project" aria-label="New project">
          ＋
        </button>
      </div>
      <ProjectList />
    </nav>
  </aside>
</template>
