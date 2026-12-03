<script setup>
import { computed, ref } from "vue";
import Button from "primevue/button";

const props = defineProps({
  projectId: { type: String, required: true },
  job: { type: Object, required: true },
});
const names = { "window-01": "Full wall", "window-02": "Left angle", "window-03": "Right angle" };
const dialog = ref(null);
const isOpen = ref(false);
const selected = ref(0);
const mode = ref("photo");
const failed = ref(false);
const views = computed(() => props.job.photo_views || []);
const current = computed(() => views.value[selected.value]);
const label = (id) => names[id] || id;
function source(id, kind) {
  return "/v1/chats/" + encodeURIComponent(props.projectId) + "/project/go2/" +
    encodeURIComponent(props.job.id) + "/frames/" + encodeURIComponent(id) + "/" + kind;
}
function open(index) {
  selected.value = index;
  mode.value = "photo";
  failed.value = false;
  isOpen.value = true;
  dialog.value.showModal();
}
function step(offset) {
  selected.value = (selected.value + offset + views.value.length) % views.value.length;
  failed.value = false;
}
function switchMode(value) {
  mode.value = value;
  failed.value = false;
}
</script>
<template>
  <div class="capture-angles">
    <button v-for="(view,index) in views" :key="view" type="button" class="capture-angle" @click="open(index)">
      <img :src="source(view,'photo')" alt="" loading="lazy">
      <span>{{ label(view) }}</span>
    </button>
  </div>
  <dialog ref="dialog" class="capture-lightbox" aria-label="Capture photos" @close="isOpen=false"
    @keydown.left.prevent="step(-1)" @keydown.right.prevent="step(1)" @click.self="dialog.close()">
    <template v-if="current">
      <header>
        <div><strong>{{ label(current) }}</strong> · {{ selected + 1 }} / {{ views.length }}</div>
        <div class="capture-modes" role="group" aria-label="Image type">
          <Button v-for="kind in ['photo','depth']" :key="kind" :aria-pressed="mode === kind"
            @click="switchMode(kind)">{{ kind === 'photo' ? 'Photo' : 'Depth' }}</Button>
        </div>
        <Button aria-label="Close photos" autofocus @click="dialog.close()">×</Button>
      </header>
      <div class="capture-stage" @click.self="dialog.close()">
        <Button v-if="views.length > 1" class="capture-prev" aria-label="Previous angle" @click="step(-1)">‹</Button>
        <img v-if="isOpen && !failed" :key="current + mode" :src="source(current,mode)"
          :alt="label(current) + (mode === 'depth' ? ' depth map' : ' photo')" @error="failed=true" @click="dialog.close()">
        <p v-if="failed" role="status">This image is unavailable. <Button @click="failed=false">Retry</Button></p>
        <Button v-if="views.length > 1" class="capture-next" aria-label="Next angle" @click="step(1)">›</Button>
      </div>
    </template>
  </dialog>
</template>
