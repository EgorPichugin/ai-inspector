<script setup>
import ArtifactHost from "./ArtifactHost.vue";
import MessageText from "./MessageText.vue";
import { ui } from "../workspace/state.js";
</script>
<template>
  <div id="messages" class="messages" aria-live="polite">
    <div v-if="!ui.messages.length" class="welcome">
      <div class="hero-icon">✳</div>
      <p>
        {{
          ui.hasChat
            ? "Attach files or send a message."
            : "Select New chat to start a conversation."
        }}
      </p>
    </div>
    <template
      v-for="item in ui.messages"
      :key="item.run.request_id || item.run.run_id"
    >
      <article
        class="message user"
        :aria-label="item.run.continuation ? 'Automatic review' : 'You'"
      >
        <div v-if="item.run.continuation" class="message-author">
          AUTOMATIC REVIEW
        </div>
        <MessageText
          :text="
            item.run.continuation
              ? 'Results from the saved capture inspection.'
              : item.run.text
          "
        />
        <small v-if="item.run.document_selection" class="selected-chip">{{
          item.run.document_selection.label
        }}</small>
      </article>
      <article
        v-if="item.reply || item.artifacts"
        :id="'reply-' + item.run.run_id"
        class="message assistant"
        aria-label="AI Inspector"
      >
        <MessageText
          v-if="item.reply"
          :text="item.draft ? ui.draft : item.reply"
        />
        <ArtifactHost v-if="item.artifacts" :element="item.artifacts" />
      </article>
      <div v-else-if="item.thinking" class="chat-thinking" role="status">
        Thinking...
      </div>
    </template>
    <ArtifactHost
      v-for="(element, index) in ui.results"
      :key="index"
      :element="element"
    />
  </div>
</template>
