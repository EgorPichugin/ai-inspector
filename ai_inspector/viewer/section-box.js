import * as THREE from 'three';

// Axes are expressed in the same Y-up world coordinates as the rendered IFC.
const faces = [
  ['x', 'min', 'left'],  ['x', 'max', 'right'],
  ['y', 'min', 'lower'], ['y', 'max', 'upper'],
  ['z', 'min', 'back'],  ['z', 'max', 'front'],
];

function makeButton(text, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.setAttribute('aria-label', label);
  return button;
}

export function createSectionToolbar(host, onToggle, onReset, onClearHighlights) {
  const toolbar = document.createElement('div');
  toolbar.dataset.sectionToolbar = '';
  const toggle = makeButton('Section Box', 'Section Box');
  toggle.title = 'Enable section box or toggle its handles';
  toggle.setAttribute('aria-pressed', 'false');
  const reset = makeButton('Reset', 'Reset section box');
  reset.title = 'Remove section box and show the whole building';
  const clear = makeButton('Clear highlights', 'Clear highlights');
  clear.className = 'clear-highlights';
  clear.hidden = true;
  clear.onclick = onClearHighlights;
  toolbar.append(toggle, reset, clear);
  host.append(toolbar);
  toggle.onclick = onToggle;
  reset.onclick = onReset;
  return {
    showClearHighlights(visible) { clear.hidden = !visible; },
    pressed(value) { toggle.setAttribute('aria-pressed', String(value)); },
    dispose() { toolbar.remove(); },
  };
}

export function createSectionBox(viewer, initialBounds, onBoundsChange) {
  const {host, model, scene, camera, controls, renderer} = viewer;
  const box = initialBounds.clone();
  const limits = new THREE.Box3().setFromObject(model).union(initialBounds);
  const previousFit = viewer.fitBox;
  const previousPlanes = viewer.clipPlanes;
  const previousClipping = renderer.localClippingEnabled;
  const initialSize = initialBounds.getSize(new THREE.Vector3());
  const grips = document.createElement('div');
  grips.dataset.sectionGrips = '';
  host.append(grips);

  const frame = new THREE.Box3Helper(box, 0x316c84);
  frame.material.transparent = true;
  frame.material.opacity = 0.74;
  frame.material.depthTest = false;
  frame.material.depthWrite = false;
  frame.renderOrder = 10;
  scene.add(frame);

  const handles = faces.map(([axis, side, name]) => {
    const sign = side === 'min' ? -1 : 1;
    const outward = new THREE.Vector3();
    outward[axis] = sign;
    const button = makeButton('', 'Move ' + name + ' face');
    button.dataset.sectionFace = side + axis.toUpperCase();
    button.title = 'Drag ' + name + ' face · Arrow keys adjust by 5 cm · Shift adjusts by 25 cm';
    button.append(document.createElement('span'));
    grips.append(button);
    return {axis, side, sign, outward, button, plane: new THREE.Plane(outward.clone().negate()),
      point: new THREE.Vector3(), screen: new THREE.Vector3(), angle: 0};
  });
  const planes = handles.map(handle => handle.plane);
  const materials = new Map();
  model.traverse(object => {
    if (!object.isMesh) return;
    for (const material of [].concat(object.material)) {
      if (materials.has(material)) continue;
      materials.set(material, material.clippingPlanes);
      material.clippingPlanes = planes;
      material.needsUpdate = true;
    }
  });
  renderer.localClippingEnabled = true;
  viewer.clipPlanes = planes;
  viewer.fitBox = box;

  function sync() {
    const center = box.getCenter(new THREE.Vector3());
    for (const handle of handles) {
      const {axis, side, sign, button} = handle;
      const value = box[side][axis];
      handle.plane.constant = value * sign;
      handle.point.copy(center);
      handle.point[axis] = value;
      button.dataset.coordinate = value.toFixed(4);
    }
  }

  function setCoordinate(handle, value) {
    if (!Number.isFinite(value)) return;
    const {axis, side} = handle;
    const gap = Math.min(.05, initialSize[axis] / 2);
    const low = side === 'min' ? limits.min[axis] : box.min[axis] + gap;
    const high = side === 'min' ? box.max[axis] - gap : limits.max[axis];
    const next = THREE.MathUtils.clamp(value, low, high);
    if (next === box[side][axis]) return;
    box[side][axis] = next;
    sync();
    onBoundsChange?.(box);
  }

  const arrowEnd = new THREE.Vector3();
  function update() {
    if (!frame.visible) return;
    const width = renderer.domElement.clientWidth, height = renderer.domElement.clientHeight;
    if (!width || !height) return;
    for (const h of handles) {
      const p = h.screen.copy(h.point).project(camera);
      arrowEnd.copy(h.point).addScaledVector(h.outward, .1).project(camera);
      const dx = (arrowEnd.x - p.x) * width, dy = (p.y - arrowEnd.y) * height;
      h.angle = Math.hypot(dx, dy) > 0.1 ? Math.atan2(dy, dx) : h.sign * Math.PI / 2;
      p.set((p.x + 1) * width / 2, (1 - p.y) * height / 2, p.z);
    }
    // Opposing face centers coincide in axis-aligned views; keep both handles reachable.
    for (let i = 0; i < handles.length; i += 2) {
      const a = handles[i].screen, b = handles[i + 1].screen;
      if (Math.hypot(a.x - b.x, a.y - b.y) < 28) { a.x -= 15; b.x += 15; }
    }
    for (const {button, screen, angle} of handles) {
      button.hidden = screen.z < -1 || screen.z > 1 || screen.x < 0 || screen.x > width || screen.y < 0 || screen.y > height;
      if (!button.hidden) {
        button.style.left = screen.x.toFixed(1) + 'px';
        button.style.top = screen.y.toFixed(1) + 'px';
        button.firstChild.style.transform = 'rotate(' + angle.toFixed(3) + 'rad)';
      }
    }
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const rayOffset = new THREE.Vector3();
  let drag = null;
  function axisDistance(event, origin, axis) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set((event.clientX - rect.left) * 2 / rect.width - 1, 1 - (event.clientY - rect.top) * 2 / rect.height);
    raycaster.setFromCamera(pointer, camera);
    const {direction} = raycaster.ray;
    const cosine = direction.dot(axis), divisor = 1 - cosine * cosine;
    if (divisor < .025) return null;
    rayOffset.subVectors(raycaster.ray.origin, origin);
    return (rayOffset.dot(axis) - cosine * rayOffset.dot(direction)) / divisor;
  }
  function finish(cancelled) {
    if (!drag) return;
    const {handle, id, orbit, start} = drag;
    drag = null;
    if (cancelled) setCoordinate(handle, start);
    controls.enabled = orbit;
    if (handle.button.hasPointerCapture(id)) handle.button.releasePointerCapture(id);
  }
  for (const handle of handles) {
    const {button, outward, axis, side, sign} = handle;
    button.onpointerdown = event => {
      if (drag || event.button !== 0) return;
      event.preventDefault();
      button.focus({preventScroll:true});
      button.setPointerCapture(event.pointerId);
      const anchor = handle.point.clone();
      drag = {id:event.pointerId, handle, anchor, orbit:controls.enabled,
        start:box[side][axis], distance:axisDistance(event, anchor, outward),
        screenY:event.clientY, metresPerPixel:2 * camera.position.distanceTo(anchor)
          * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / renderer.domElement.clientHeight};
      controls.enabled = false;
    };
    button.onpointermove = event => {
      if (!drag || drag.id !== event.pointerId || drag.handle !== handle) return;
      const distance = axisDistance(event, drag.anchor, outward);
      const delta = drag.distance === null || distance === null
        ? (drag.screenY - event.clientY) * drag.metresPerPixel : distance - drag.distance;
      setCoordinate(handle, drag.start + sign * delta);
    };
    button.onpointerup = event => { if (drag?.id === event.pointerId) finish(false); };
    button.onpointercancel = button.onlostpointercapture = event => { if (drag?.id === event.pointerId) finish(true); };
    button.onkeydown = event => {
      if (event.key === 'Escape' && drag) { finish(true); event.preventDefault(); return; }
      const direction = {ArrowUp:1, ArrowRight:1, ArrowDown:-1, ArrowLeft:-1}[event.key];
      if (!direction || drag) return;
      event.preventDefault();
      setCoordinate(handle, box[side][axis] + direction * sign * (event.shiftKey ? .25 : .05));
    };
  }
  sync();
  update();
  return {
    update,
    toggleHandles() {
      finish(false);
      frame.visible = !frame.visible;
      grips.hidden = !frame.visible;
      update();
      return frame.visible;
    },
    dispose() {
      finish(false);
      for (const [material, original] of materials) {
        if (material.clippingPlanes !== planes) continue;
        material.clippingPlanes = original;
        material.needsUpdate = true;
      }
      if (viewer.fitBox === box) viewer.fitBox = previousFit;
      if (viewer.clipPlanes === planes) viewer.clipPlanes = previousPlanes;
      renderer.localClippingEnabled = previousClipping;
      grips.remove();
      scene.remove(frame);
      frame.dispose();
    }
  };
}
