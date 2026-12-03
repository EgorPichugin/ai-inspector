<script setup>
import { nextTick, ref } from "vue";
import ScanEvidence from "./ScanEvidence.vue";
import PositionPhoto from "./PositionPhoto.vue";
import Button from "primevue/button";
defineProps({ job: Object, projectId: String });
const dialog = ref(null);
const visible = ref(false);
async function openReport() {
  visible.value = true;
  await nextTick();
  dialog.value.showModal();
}
const cm = n => (100 * Math.abs(n)).toFixed(1);
</script>
<template>
  <Button class="quiet" @click="openReport">View report</Button>
  <dialog ref="dialog" class="window-report" aria-label="Window inspection report" @close="visible=false" @click.self="dialog.close()">
    <article v-if="visible">
      <header><div><small>B01 · First floor</small><h2>Window W-B01-01</h2></div>
        <Button class="quiet" aria-label="Close report" autofocus @click="dialog.close()">×</Button></header>
      <h3>{{ job.report.outcome === 'clear' ? 'No discrepancies found' : 'Window position discrepancy' }}</h3>
      <p>The measured centre is {{ cm(job.report.delta_m) }} cm {{ job.report.delta_m < 0 ? 'left' : 'right' }} of its design position along the wall.</p>
      <PositionPhoto v-if="job.report.overlay" :report="job.report"
        :src="'/v1/chats/'+projectId+'/project/go2/'+job.id+'/frames/'+job.report.views[0]+'/photo'" />
      <ScanEvidence v-if="job.report.scan_sha256" :key="job.report.scan_sha256" :report="job.report"
        :src="'/v1/chats/'+projectId+'/project/go2/'+job.id+'/scan'" />
      <dl><dt>Check</dt><dd>Horizontal opening position</dd>
        <dt>Demo tolerance</dt><dd>±{{ cm(job.report.tolerance_m) }} cm</dd>
        <dt>Evidence</dt><dd>{{ job.report.views.length }} depth views · simulated Go2</dd>
        <dt>IFC revision</dt><dd><code :title="job.report.model_sha256">{{ job.report.model_sha256.slice(0,12) }}</code></dd></dl>
    </article>
  </dialog>
</template>
