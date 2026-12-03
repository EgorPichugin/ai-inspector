<script setup>
import { computed, ref } from "vue";

const props = defineProps({ report: Object, src: String });
const original = ref(false);
const overlay = computed(() => props.report.overlay);
const design = computed(() => overlay.value.centres.design);
const actual = computed(() => overlay.value.centres.measured);
const bottom = computed(() => Math.min(overlay.value.height - 32,
  Math.max(actual.value[1]+55, ...(overlay.value.design_outline || []).map(p => p[1])) + 46));
const separate = computed(() => Math.abs(design.value[0]-actual.value[0]) > 22);
const distance = computed(() => (100*Math.abs(props.report.delta_m)).toFixed(1) + " cm");
const points = corners => corners.map(p => p.join(",")).join(" ");
const labelX = x => Math.max(57, Math.min(overlay.value.width - 57, x));
const designY = computed(() => Math.max(26, Math.min(design.value[1]-30, ...(overlay.value.design_outline || []).map(p => p[1]))-16));
</script>
<template>
  <figure class="position-photo">
    <div class="report-photo">
      <img :src="src" alt="Go2 photograph of the inspected window and surrounding wall">
      <svg v-if="!original" :viewBox="'0 0 '+overlay.width+' '+overlay.height" aria-hidden="true">
        <polygon v-if="overlay.design_outline" :points="points(overlay.design_outline)"
          fill="#56c9ff" fill-opacity=".09" stroke="#65cfff" stroke-width="3" stroke-dasharray="8 5"/>
        <polyline v-for="(edge,i) in overlay.measured_edges || []" :key="i"
          :points="points(edge)" fill="none" stroke="#ffad49" stroke-width="5"/>
        <g v-for="(p,key) in overlay.centres" :key="key" :stroke="key==='design'?'#65cfff':'#ffad49'">
          <path :d="'M '+p[0]+' '+p[1]+' V '+bottom" stroke-width="1.5" stroke-dasharray="3 4" fill="none"/>
          <circle :cx="p[0]" :cy="p[1]" r="4" fill="#182327" stroke-width="2"/>
        </g>
        <g v-if="separate">
          <path :d="'M '+design[0]+' '+bottom+' H '+actual[0]" stroke="#152128" stroke-width="6"/>
          <path :d="'M '+design[0]+' '+bottom+' H '+actual[0]" stroke="white" stroke-width="2"/>
          <path :d="'M '+(actual[0]+Math.sign(design[0]-actual[0])*9)+' '+(bottom-5)+' L '+actual[0]+' '+bottom+' L '+(actual[0]+Math.sign(design[0]-actual[0])*9)+' '+(bottom+5)" fill="white"/>
        </g>
        <g :transform="'translate('+labelX(design[0])+','+designY+')'">
          <rect x="-50" y="-16" width="100" height="24" rx="5" fill="#16394b"/>
          <text text-anchor="middle" fill="white" font-size="15">IFC design</text>
        </g>
        <g :transform="'translate('+labelX(actual[0])+','+(actual[1]-8)+')'">
          <rect x="-41" y="-20" width="82" height="24" rx="5" fill="#603707"/>
          <text text-anchor="middle" y="-3" fill="white" font-size="15">Installed</text>
        </g>
        <g :transform="'translate('+labelX((design[0]+actual[0])/2)+','+(bottom+17)+')'">
          <rect x="-48" y="-12" width="96" height="24" rx="5" fill="#182327"/>
          <text text-anchor="middle" y="5" fill="white" font-size="16" font-weight="600">{{ distance }}</text>
        </g>
      </svg>
    </div>
    <figcaption>
      <span>{{ original ? 'Original Go2 photograph' : overlay.design_outline ? 'Dashed outline: IFC opening. Orange edges: depth measurements.' : 'Design and installed centre positions.' }}</span>
      <button type="button" class="quiet" @click="original=!original">{{ original ? 'Show comparison' : 'Show original' }}</button>
    </figcaption>
  </figure>
</template>
