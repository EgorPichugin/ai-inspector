<script setup>
import Button from "primevue/button";
import { ui, actions } from "../workspace/state.js";

function chatLabel(project, chat, index) {
  return (
    chat.display_name ||
    "Chat " + (index === 0 ? 1 : project.chats.length - index + 1)
  );
}
</script>

<template>
  <div id="building-list">
    <section
      v-for="project in ui.projects"
      :key="project.chat_id"
      class="building-group"
      :class="{ 'active-building': project.chat_id === ui.projectId }"
    >
      <div class="building-row">
        <Button
          class="building-folder"
          :title="project.name"
          :aria-expanded="project.chat_id === ui.projectId"
          @click="actions.openProject(project.chat_id)"
          >{{ project.name }}</Button
        >
        <Button
          class="delete-building"
          title="Delete project"
          :aria-label="'Delete ' + project.name"
          @click="actions.removeProject(project.chat_id)"
          >×</Button
        >
      </div>
      <template v-if="project.chat_id === ui.projectId">
        <Button class="create-chat" @click="actions.newChat()"
          >＋ New chat</Button
        >
        <template v-for="(chat, index) in project.chats" :key="chat.chat_id">
          <div v-if="!chat.deleted" class="chat-row">
            <Button
              class="building-chat"
              :title="chatLabel(project, chat, index)"
              :aria-current="chat.chat_id === ui.chatId ? 'page' : undefined"
              @click="actions.openChat(chat.chat_id)"
              >{{ chatLabel(project, chat, index) }}</Button
            >
            <Button
              class="chat-more"
              aria-haspopup="dialog"
              :aria-label="'Options for ' + chatLabel(project, chat, index)"
              @click="
                actions.chatOptions(
                  chat.chat_id,
                  chatLabel(project, chat, index),
                  $event.currentTarget,
                )
              "
              >⋯</Button
            >
          </div>
        </template>
      </template>
    </section>
  </div>
</template>
