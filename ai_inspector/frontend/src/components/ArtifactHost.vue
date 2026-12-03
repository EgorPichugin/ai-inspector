<script setup>
import { ref, watchEffect } from "vue";
const props = defineProps({ element: { type: Object, required: true } });
const host = ref(null);
watchEffect(() => host.value?.replaceChildren(props.element), {
  flush: "post",
});
</script>
<template><div ref="host" class="artifact-host"></div></template>
