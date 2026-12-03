<script setup>
import { onMounted, onBeforeUnmount, ref } from "vue";
const props = defineProps({ src: String, report: Object });
const canvas = ref(null), status = ref("Loading depth scan…");
const abort = new AbortController();
let data, observer, drag, frame = 0;
let yaw = -.20, tilt = .09;
const limit = (v, max) => Math.max(-max, Math.min(max,v));

function redraw() {
  if (!frame) frame = requestAnimationFrame(() => { frame = 0; draw(); });
}
function draw() {
  const el = canvas.value;
  if (!data || !el) return;
  const width = el.clientWidth, height = el.clientHeight;
  if (!width || !height) return;
  const pixelRatio = Math.min(devicePixelRatio, 2);
  el.width = Math.round(width*pixelRatio); el.height = Math.round(height*pixelRatio);
  const ctx = el.getContext("2d");
  ctx.scale(pixelRatio,pixelRatio);
  const scale = Math.min(width/4250,height/2980);
  const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
  function project([x,y,z]) {
    x -= 4700; y -= 4550; z -= 1370;
    const depth = x*sy + y*cy;
    return [width/2 + scale*(x*cy-y*sy), height/2 - scale*(z*ct-depth*st),depth*ct+z*st];
  }
  const dots = data.points_mm.map(p => [...project(p),p[3]]).sort((a,b)=>b[2]-a[2]);
  const radius = Math.max(1.6,scale*19);
  for (const [x,y,,grey] of dots) {
    const tone = Math.round(56+grey*.75);
    ctx.fillStyle = 'rgb('+tone+','+(tone+5)+','+(tone+4)+')';
    ctx.fillRect(x-radius/2,y-radius/2,radius,radius);
  }
  ctx.beginPath();
  data.design_mm.map(project).forEach(([x,y],i)=>i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
  ctx.closePath(); ctx.strokeStyle="#60ceff"; ctx.lineWidth=2; ctx.setLineDash([7,4]); ctx.stroke();
  ctx.fillStyle="#ffac48";
  for (const hit of data.edge_hits_mm) {
    const [x,y] = project(hit);
    ctx.beginPath(); ctx.arc(x,y,3,0,Math.PI*2); ctx.fill();
  }
}
function begin(e) {
  if (!data || e.button!==0) return;
  drag = { x:e.clientX, y:e.clientY, yaw, tilt, id:e.pointerId };
  e.currentTarget.setPointerCapture(e.pointerId);
}
function move(e) {
  if (!drag || e.pointerId!==drag.id) return;
  yaw=limit(drag.yaw+(e.clientX-drag.x)*.009,1.15);
  tilt=limit(drag.tilt+(e.clientY-drag.y)*.007,.65); redraw();
}
function rotate(e) {
  const step = {ArrowLeft:[-.10,0], ArrowRight:[.10,0], ArrowUp:[0,-.08], ArrowDown:[0,.08]}[e.key];
  if (!step) return;
  e.preventDefault(); yaw=limit(yaw+step[0],1.15); tilt=limit(tilt+step[1],.65); redraw();
}
onMounted(async () => {
  observer = new ResizeObserver(redraw); observer.observe(canvas.value);
  try {
    const res = await fetch(props.src,{signal:abort.signal});
    if (!res.ok) throw Error();
    data = await res.json();
    status.value=""; redraw();
  } catch { if (!abort.signal.aborted) status.value="Saved scan unavailable."; }
});
onBeforeUnmount(()=>{ abort.abort(); observer?.disconnect(); cancelAnimationFrame(frame); });
</script>
<template>
  <section class="scan-evidence">
    <h3>3D scan evidence</h3>
    <p>{{ report.views.length }} Go2 depth views aligned to the IFC wall. Drag or use the arrow keys to rotate.</p>
    <div class="scan-surface">
      <canvas ref="canvas" tabindex="0" aria-label="Rotatable scan of the window wall" @pointerdown="begin" @pointermove="move"
        @lostpointercapture="drag=null" @keydown="rotate"></canvas>
      <span v-if="status" role="status">{{ status }}</span>
    </div>
    <p class="scan-key"><span>● Depth returns</span><span>🟠 Edge samples</span><span>┄ IFC opening</span></p>
    <p>The orange samples locate the left and right edges. Their estimated centre is <strong>{{ report.observed_m.toFixed(3) }} m</strong> along the wall. The IFC centre is <strong>{{ report.design_m.toFixed(3) }} m</strong>.</p>
  </section>
</template>
