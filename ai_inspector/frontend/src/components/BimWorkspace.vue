<script setup>
import Button from "primevue/button";
import { ui, actions } from "../workspace/state.js";
import InspectionList from "./InspectionList.vue";
</script>
<template>
  <section
    class="document-workspace"
    :class="{ 'inspection-mode': ui.tab === 'inspections' }"
    aria-label="Project document"
  >
    <div class="project-tabs" aria-label="Project views">
      <Button
        id="bim-tab"
        :aria-pressed="ui.tab === 'bim'"
        @click="actions.selectProjectTab(false)"
        >BIM</Button
      >
      <Button
        id="inspections-tab"
        :aria-pressed="ui.tab === 'inspections'"
        @click="actions.selectProjectTab(true)"
        >Inspections</Button
      >
    </div>
    <InspectionList />
    <div class="document-toolbar">
      <div>
        <button
          id="multi-select"
          class="quiet"
          type="button"
          aria-pressed="false"
          title="Select multiple BIM elements"
        >
          Multi-select
        </button>
        <button id="document-download" class="quiet" type="button" disabled>
          Download
        </button>
        <button
          id="page-prev"
          class="quiet"
          type="button"
          aria-label="Previous page"
        >
          ‹
        </button>
        <button
          id="page-next"
          class="quiet"
          type="button"
          aria-label="Next page"
        >
          ›
        </button>
        <button id="zoom-out" class="quiet" type="button" aria-label="Zoom out">
          −
        </button>
        <button id="zoom-in" class="quiet" type="button" aria-label="Zoom in">
          ＋
        </button>
      </div>
    </div>
    <div id="document-view">
      <p class="document-empty">
        Drop files here, or choose them using + in chat.<br />BIM models ·
        Drawings · Images · Documents
      </p>
    </div>
    <div id="model-loading" role="status" hidden>
      <span class="asset-spinner" aria-hidden="true"> </span>Loading model…
    </div>
    <p id="document-status" role="status"></p>
  </section>
</template>
