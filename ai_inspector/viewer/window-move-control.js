import * as THREE from 'three';
import {getWindowMove, exportWindowMove} from './ifc-window-edit.js';
import {appendIfcMesh, disposeIfcMeshes} from './ifc-meshes.js';

function button(label) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  return element;
}

// The loaded file is immutable. Only the preview meshes are replaced while editing.
export function windowMoveControl(viewer, api, modelId, source, getView) {
  const {host, scene, model, camera, renderer, controls} = viewer;
  const canvas = renderer.domElement;
  const panel = document.createElement('div');
  panel.className = 'window-move-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Window position');
  const launch = button('Move window');
  const grip = button('↔');
  grip.className = 'window-move-grip';
  grip.setAttribute('aria-label', 'Drag window along wall');
  grip.title = 'Drag along the wall';
  grip.hidden = true;
  const caption = document.createElement('strong');
  const label = document.createElement('label');
  label.textContent = 'Offset (m)';
  const input = document.createElement('input');
  input.type = 'number';
  input.step = 'any';
  input.setAttribute('aria-label', 'Offset (m)');
  label.append(input);
  const save = button('Save as revision');
  const cancel = button('Cancel');
  const note = document.createElement('small');
  note.setAttribute('role', 'status');
  host.append(panel, grip);

  const listeners = new AbortController();
  const ray = new THREE.Raycaster();
  const screenPoint = new THREE.Vector3();
  const coordination = new THREE.Matrix4().fromArray(api.GetCoordinationMatrix(modelId));
  let candidate = null, move = null, originals = [], draft = null;
  let visibleParts = new Set();
  let drag = null, timer = 0, busy = false;

  function removeDraft() {
    if (!draft) return;
    scene.remove(draft.group);
    disposeIfcMeshes(draft.group);
    for (const original of originals) original.mesh.visible = original.visible;
    draft = null;
  }

  function releaseDrag() {
    if (!drag) return;
    const {target, pointerId, orbitEnabled} = drag;
    drag = null;
    if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
    controls.enabled = orbitEnabled;
    grip.classList.remove('dragging');
  }

  function choose(selected) {
    candidate = selected;
    panel.hidden = selected == null;
    panel.replaceChildren(launch);
  }

  function close() {
    clearTimeout(timer);
    releaseDrag();
    removeDraft();
    move = null;
    originals = [];
    visibleParts.clear();
    grip.hidden = true;
    busy = false;
    input.disabled = cancel.disabled = false;
    save.textContent = 'Save as revision';
    choose(candidate);
  }

  function offsetValue() {
    const value = input.valueAsNumber;
    return Number.isFinite(value) && value >= move.min - 1e-8 && value <= move.max + 1e-8 ? value : null;
  }

  function rangeText() {
    return 'Travel ' + input.min + ' to ' + input.max + ' m along this wall.';
  }

  function refresh() {
    clearTimeout(timer);
    timer = 0;
    if (!move) return;
    const offset = offsetValue();
    save.disabled = offset == null || Math.abs(offset) < 1e-8 || busy;
    input.setAttribute('aria-invalid', String(offset == null));
    note.textContent = rangeText();
    if (offset == null) {
      note.textContent = 'Enter an offset from ' + input.min + ' to ' + input.max + ' m.';
      return;
    }
    if (draft?.offset === offset) return;
    if (Math.abs(offset) < 1e-8) { removeDraft(); return; }
    const group = new THREE.Group();
    let previewId = -1;
    try {
      const bytes = exportWindowMove(api, modelId, source, move, offset);
      previewId = api.OpenModel(bytes, {COORDINATE_TO_ORIGIN: false});
      if (previewId < 0) throw Error('Cannot open the edited IFC.');
      const budget = {vertices: 0};
      for (const id of visibleParts) {
        const flat = api.GetFlatMesh(previewId, id);
        try { appendIfcMesh(api, previewId, flat, group, budget); }
        finally { flat.delete?.(); }
      }
      const renderedIds = new Set(group.children.map(mesh => mesh.userData.expressID));
      if (![...visibleParts].every(id => renderedIds.has(id))) {
        throw Error('Cannot preview the edited wall and window.');
      }
      group.applyMatrix4(coordination);
      for (const mesh of group.children) {
        mesh.material.clippingPlanes = viewer.clipPlanes;
        if (mesh.userData.expressID === move.windowId) mesh.material.emissive.set('#436e48');
      }
      removeDraft();
      for (const original of originals) original.mesh.visible = false;
      scene.add(group);
      group.updateMatrixWorld(true);
      draft = {offset, bytes, group};
    } catch (error) {
      disposeIfcMeshes(group);
      save.disabled = true;
      note.textContent = error.message;
    } finally {
      if (previewId >= 0) api.CloseModel(previewId);
    }
  }

  function queueRefresh() {
    clearTimeout(timer);
    save.disabled = true;
    timer = setTimeout(refresh, 75);
  }

  function positionGrip() {
    if (!move) return;
    const offset = offsetValue() ?? draft?.offset ?? 0;
    screenPoint.copy(move.center).addScaledVector(move.direction, offset);
    if (viewer.clipPlanes?.some(plane => plane.distanceToPoint(screenPoint) < 0)) { grip.hidden = true; return; }
    screenPoint.project(camera);
    grip.hidden = Math.abs(screenPoint.z) > 1 || Math.abs(screenPoint.x) > 1 || Math.abs(screenPoint.y) > 1;
    grip.style.left = ((screenPoint.x + 1) * 50) + '%';
    grip.style.top = ((1 - screenPoint.y) * 50) + '%';
  }

  function setRay(event) {
    const bounds = canvas.getBoundingClientRect();
    ray.setFromCamera(new THREE.Vector2(
      (event.clientX - bounds.left) / bounds.width * 2 - 1,
      1 - (event.clientY - bounds.top) / bounds.height * 2,
    ), camera);
  }

  function beginDrag(event) {
    if (candidate == null || busy || drag || event.button !== 0 || !event.isPrimary) return;
    setRay(event);
    if (event.currentTarget === canvas) {
      const meshes = [...model.children, ...(draft?.group.children ?? [])].filter(mesh => mesh.visible);
      const hit = ray.intersectObjects(meshes, false).find(hit =>
        !viewer.clipPlanes || viewer.clipPlanes.every(plane => plane.distanceToPoint(hit.point) >= 0));
      if (hit?.object.userData.expressID !== candidate) return;
    }
    if (!move) launch.click();
    if (!move) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const offset = offsetValue() ?? draft?.offset ?? 0;
    const center = move.center.clone().addScaledVector(move.direction, offset);
    const normal = camera.position.clone().sub(center).normalize();
    normal.addScaledVector(move.direction, -normal.dot(move.direction));
    if (normal.lengthSq() < 1e-5) {
      note.textContent = 'Orbit to face the wall, or enter an offset in metres.';
      return;
    }
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal.normalize(), center);
    const anchor = ray.ray.intersectPlane(plane, new THREE.Vector3());
    if (!anchor) return;
    const target = event.currentTarget;
    drag = {target, plane, anchor, offset, pointerId: event.pointerId, orbitEnabled: controls.enabled};
    controls.enabled = false;
    target.setPointerCapture(event.pointerId);
    grip.classList.add('dragging');
  }

  function dragMove(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    event.stopImmediatePropagation();
    setRay(event);
    const point = ray.ray.intersectPlane(drag.plane, new THREE.Vector3());
    if (!point) return;
    const next = drag.offset + point.sub(drag.anchor).dot(move.direction);
    input.value = String(THREE.MathUtils.clamp(Math.round(next * 1000) / 1000, +input.min, +input.max));
    // Refresh the actual host cut during a continuous drag, coalescing pointer samples.
    if (!timer) timer = setTimeout(() => { timer = 0; refresh(); }, 75);
    positionGrip();
  }

  function finishDrag(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    event.stopImmediatePropagation();
    releaseDrag();
    refresh();
    timer = 0;
  }

  for (const target of [grip, canvas]) {
    const options = {capture: true, signal: listeners.signal};
    target.addEventListener('pointerdown', beginDrag, options);
    target.addEventListener('pointermove', dragMove, options);
    target.addEventListener('pointerup', finishDrag, options);
    target.addEventListener('pointercancel', finishDrag, options);
    target.addEventListener('lostpointercapture', finishDrag, options);
  }
  document.addEventListener('keydown', event => {
    if (move && !busy && event.key === 'Escape') { event.preventDefault(); close(); }
  }, {signal: listeners.signal});
  launch.onclick = () => {
    if (candidate == null) return;
    try {
      move = getWindowMove(api, modelId, candidate);
    } catch (error) {
      note.textContent = error.message;
      panel.replaceChildren(launch, note);
      return;
    }
    const affected = new Set([move.wallId, ...move.products]);
    originals = model.children.filter(mesh => affected.has(mesh.userData.expressID))
      .map(mesh => ({mesh, visible: mesh.visible}));
    visibleParts = new Set(originals.filter(part => part.visible).map(part => part.mesh.userData.expressID));
    caption.textContent = move.name;
    input.min = String(Math.ceil((move.min - 1e-8) * 1000) / 1000);
    input.max = String(Math.floor((move.max + 1e-8) * 1000) / 1000);
    input.value = '0';
    save.disabled = true;
    input.removeAttribute('aria-invalid');
    note.textContent = rangeText();
    panel.replaceChildren(caption, label, save, cancel, note);
    positionGrip();
  };
  input.oninput = queueRefresh;
  input.onchange = refresh;
  input.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); refresh(); } };
  cancel.onclick = close;
  save.onclick = async () => {
    if (busy) return;
    refresh();
    if (save.disabled || !draft || draft.offset !== offsetValue()) return;
    busy = true;
    save.disabled = cancel.disabled = input.disabled = true;
    save.textContent = 'Saving…';
    try {
      await viewer.saveIfcRevision({sourceFile: viewer.file, bytes: draft.bytes, view: getView()});
    } catch (error) {
      if (!panel.isConnected) return;
      busy = false;
      save.disabled = cancel.disabled = input.disabled = false;
      save.textContent = 'Save as revision';
      note.textContent = error.message;
    }
  };
  choose(null);
  return {
    get active() { return !!move; },
    get preview() { return draft?.group; },
    select(windowId) { if (!move) choose(windowId); },
    reset() { close(); choose(null); },

    positionGrip,
    dispose() { close(); listeners.abort(); panel.remove(); grip.remove(); },
  };
}
