<script setup>
import ChatComposer from "./ChatComposer.vue";
import ChatMessages from "./ChatMessages.vue";
</script>
<template>
  <section class="conversation">
    <div class="conversation-top">
      <div>
        <span class="eyebrow">AI INSPECTOR / CONVERSATION</span>
        <h2>Chat</h2>
      </div>
      <span class="model-label">✳ Muse Spark 1.3</span>
    </div>
    <div class="workspace-panels">
      <button id="activity-open" class="activity-compact" type="button">
        <span class="activity-orb" aria-hidden="true"> </span>
        <span>
          <strong id="activity-current">AI Inspector is ready</strong>
          <small>See full work process ↗</small>
        </span>
      </button>
      <div
        id="activity-graph"
        class="call-graph"
        aria-label="Actual tool calls"
        hidden
      ></div>
      <div
        id="activity-feed"
        class="action-feed"
        aria-label="Recent actions"
        hidden
      ></div>
      <details class="workspace-panel" hidden>
        <summary>Work progress</summary>
        <div class="panel-body">
          <section id="work-progress">
            <div class="plan-toolbar">
              <button id="add-plan-item" class="quiet" type="button">
                ＋ Add
              </button>
            </div>
            <div id="plan-summary"></div>
            <div class="plan-actions">
              <button id="import-plan" class="quiet" type="button">
                Import selected CSV / JSON
              </button>
              <button id="plan-template" class="quiet" type="button">
                CSV template
              </button>
            </div>
            <div id="plan-items"></div>
          </section>
        </div>
      </details>
    </div>
    <div
      id="resize-activity"
      class="row-resizer"
      role="separator"
      tabindex="0"
      aria-label="Activity panel height"
      aria-orientation="horizontal"
    ></div>
    <ChatMessages />
    <ChatComposer />
  </section>
</template>
