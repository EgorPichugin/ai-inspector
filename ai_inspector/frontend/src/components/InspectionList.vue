<script setup>
import { ref } from "vue";
import InspectionReport from "./InspectionReport.vue";
import CaptureGallery from "./CaptureGallery.vue";
import Button from "primevue/button";
import DataTable from "primevue/datatable";
import Column from "primevue/column";
import { ui, actions } from "../workspace/state.js";

const expanded = ref({});
function togglePhotos(id) {
  expanded.value = expanded.value[id] ? {} : { [id]: true };
}

const resultLabels = { clear: "No discrepancies found", discrepancy: "Discrepancy found", inconclusive: "Needs review" };
function rowClass(job) {
  return { clear: "inspection-clear", discrepancy: "inspection-discrepancy" }[job.report?.outcome];
}
const status = {
  queued: "Looking for a robot",
  capturing: "Capturing",
  returning: "Returning to station",
  complete: "Capture complete",
  failed: "Capture failed",
};
</script>
<template>
  <div id="building-inspections" :hidden="ui.tab !== 'inspections'">
    <p v-if="ui.inspectionMessage" role="status">{{ ui.inspectionMessage }}</p>
    <template v-else>
      <DataTable
        v-if="ui.captures.length"
        :value="ui.captures"
        data-key="id"
        :expanded-rows="expanded"
        :row-class="rowClass"
        table-class="capture-table"
      >
        <Column header="Inspection object"
          ><template #body>Window W-B01-01</template></Column
        >
        <Column header="Location"><template #body>Room B01</template></Column>
        <Column header="Status"
          ><template #body="{ data }">{{
            resultLabels[data.report?.outcome] || status[data.status] || data.status
          }}</template></Column
        >
        <Column header="Capture"
          ><template #body="{ data }">
            <div class="capture-media-actions"><Button
              v-if="['capturing', 'returning'].includes(data.status)"
              class="quiet"
              @click="actions.watchCamera(data.id)"
              >Watch live</Button
            >
            <Button v-if="data.photo_views?.length" class="quiet" :aria-expanded="!!expanded[data.id]"
              @click="togglePhotos(data.id)">View photos</Button>
            <span v-if="!data.photo_views?.length && !['capturing','returning'].includes(data.status)">—</span>
            </div>
          </template></Column
        >
        <Column header="Result"><template #body="{ data }">
          <InspectionReport v-if="['clear','discrepancy'].includes(data.report?.outcome)" :job="data" :project-id="ui.projectId" />
          <span v-else-if="data.report?.outcome === 'inconclusive'">{{ data.report.reason }}</span>
          <span v-else>{{ data.status === 'complete' ? 'Awaiting comparison' : '—' }}</span>
        </template></Column>
        <Column header="Actions"
          ><template #body="{ data }">
            <Button class="quiet" @click="actions.removeInspection(data.id)"
              >Remove</Button
            >
          </template></Column
        >
        <template #expansion="{ data }">
          <CaptureGallery :project-id="ui.projectId" :job="data" />
        </template>
      </DataTable>
      <article
        v-for="item in ui.inspections"
        :key="item.session_id"
        class="inspection-entry"
      >
        <h3>{{ item.task || "Robot inspection" }}</h3>
        <p>
          {{
            [
              item.room_id,
              item.device_id,
              item.created_at && new Date(item.created_at).toLocaleString(),
            ]
              .filter(Boolean)
              .join(" · ")
          }}
        </p>
        <p>{{ item.capture_state }} · {{ item.processing_state }}</p>
        <Button
          v-if="item.has_result && item.chat_id"
          class="quiet"
          @click="actions.openResult(item)"
          >Open inspection result</Button
        >
        <Button class="quiet" @click="actions.removeInspection(item.session_id)"
          >Remove</Button
        >
      </article>
      <p v-if="!ui.captures.length && !ui.inspections.length" class="muted">
        No robot inspections for this building yet.
      </p>
    </template>
  </div>
</template>
