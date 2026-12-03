<script setup>
import { computed } from "vue";
const props = defineProps({ text: { type: String, default: "" } });
const parts = computed(() =>
  props.text.replace(/\n{3,}/g, "\n\n").split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g),
);
</script>
<template>
  <div class="message-text">
    <template v-for="(part, index) in parts" :key="index"
      ><code v-if="part.startsWith('`') && part.endsWith('`')">{{
        part.slice(1, -1)
      }}</code
      ><strong v-else-if="part.startsWith('**') && part.endsWith('**')">{{
        part.slice(2, -2)
      }}</strong
      ><template v-else>{{ part }}</template></template
    >
  </div>
</template>
