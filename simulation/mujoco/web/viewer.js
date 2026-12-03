import {
  AmbientLight, BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DirectionalLight,
  Group, Mesh, MeshStandardMaterial, PerspectiveCamera, Quaternion, Scene, Vector3,
  WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const byId = (id) => document.getElementById(id);

function unpack(base64, ArrayType) {
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (byte) => byte.charCodeAt(0));
  return new ArrayType(bytes.buffer);
}

function setQuaternion(quaternion, values, offset = 0) {
  quaternion.set(values[offset + 1], values[offset + 2], values[offset + 3], values[offset]);
}

function start(data) {
  const canvas = byId("stage");
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new Scene();
  scene.background = new Color("#b7c3c6");
  const camera = new PerspectiveCamera(39, 1, .05, 90);
  camera.up.set(0, 0, 1);
  camera.position.set(5.1, -12.0, 11.3);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(3.25, 2.28, .65);
  controls.minDistance = 1;
  controls.maxDistance = 25;
  controls.maxPolarAngle = Math.PI * .485;
  controls.enableDamping = true;
  controls.update();
  controls.saveState();
  const viewMode = byId("view-mode");
  const observer = new PerspectiveCamera(data.observer.fovy, 1, .05, 90);
  observer.position.fromArray(data.observer.position);
  observer.up.set(0, 0, 1);
  const [fx, fy, fz] = data.observer.forward;
  const startYaw = Math.atan2(fy, fx);
  const startPitch = Math.atan2(fz, Math.hypot(fx, fy));
  let yaw = startYaw;
  let pitch = startPitch;
  let inside = true;
  let pointer = null;
  function lookAround() {
    observer.lookAt(
      observer.position.x + Math.cos(pitch) * Math.cos(yaw),
      observer.position.y + Math.cos(pitch) * Math.sin(yaw),
      observer.position.z + Math.sin(pitch),
    );
  }
  lookAround();
  canvas.addEventListener("pointerdown", (event) => {
    if (!inside || event.button !== 0 || pointer !== null) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (pointer?.id !== event.pointerId) return;
    const sensitivity = .004;
    yaw += (event.clientX - pointer.x) * sensitivity;
    pitch = Math.max(-1.45, Math.min(1.45, pitch + (event.clientY - pointer.y) * sensitivity));
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    lookAround();
  });
  canvas.addEventListener("lostpointercapture", () => { pointer = null; });
  byId("reset").addEventListener("click", () => {
    if (inside) {
      yaw = startYaw;
      pitch = startPitch;
      lookAround();
      return;
    }
    controls.enableDamping = false;
    controls.update();
    controls.reset();
    controls.enableDamping = true;
  });

  const fill = new AmbientLight("#f1f3ff", 1.4);
  const sun = new DirectionalLight("#fff2dd", 2.1);
  sun.position.set(1.5, -6, 12);
  scene.add(fill, sun);

  const robot = new Map(data.bodyIds.map((id) => [id, new Group()]));
  scene.add(...robot.values());
  const enclosure = new Group();
  const interior = new Group();
  scene.add(enclosure, interior);
  const shellButton = byId("shell");
  let showShell = true;
  shellButton.addEventListener("click", () => {
    showShell = !showShell;
    enclosure.visible = showShell;
    shellButton.setAttribute("aria-pressed", String(showShell));
  });
  const meshes = new Map();
  for (const [id, mesh] of Object.entries(data.meshes)) {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(unpack(mesh.positions, Float32Array), 3));
    geometry.setIndex(new BufferAttribute(unpack(mesh.faces, Uint32Array), 1));
    geometry.computeVertexNormals();
    meshes.set(Number(id), geometry);
  }
  for (const { name, shell, interiorOnly, shape, body, position, quaternion, color, opacity = 1 } of data.objects) {
    const [kind, a, b, c] = shape;
    let geometry;
    if (kind === "mesh") geometry = meshes.get(a);
    else if (kind === "box") geometry = new BoxGeometry(a, b, c);
    else if (kind === "cylinder") geometry = new CylinderGeometry(a, a, b, 24).rotateX(Math.PI / 2);
    const tint = name === "slab" ? new Color("#a6a8a4") : new Color().setRGB(...color, "srgb");
    const material = new MeshStandardMaterial({ color: tint, roughness: .83, opacity, transparent: opacity < 1 });
    const object = new Mesh(geometry, material);
    object.position.fromArray(position);
    setQuaternion(object.quaternion, quaternion);
    if (shell) {
      object.userData.cutawayOpacity = name === "ceiling" ? .20 : .32;
      enclosure.add(object);
    } else {
      (interiorOnly ? interior : robot.get(body) ?? scene).add(object);
    }
  }

  function updateView() {
    controls.enabled = !inside;
    interior.visible = inside;
    enclosure.visible = inside || showShell;
    shellButton.hidden = inside;
    for (const surface of enclosure.children) {
      surface.material.transparent = !inside;
      surface.material.opacity = inside ? 1 : surface.userData.cutawayOpacity;
      surface.material.depthWrite = inside;
    }
    viewMode.textContent = inside ? "Вид сверху" : "Вид из комнаты";
    byId("camera-help").textContent = inside
      ? "Перетаскивай мышью, чтобы осмотреться"
      : "Перетаскивай для вращения, крути колёсико для приближения";
  }
  viewMode.addEventListener("click", () => {
    inside = !inside;
    updateView();
  });
  updateView();
  const motion = unpack(data.transforms, Float32Array);
  const nextPosition = new Vector3();
  const nextQuaternion = new Quaternion();
  const stride = 7 * robot.size;
  function poseAt(frame) {
    let offset = Math.floor(frame) * stride;
    let nextOffset = Math.min(data.lastFrame, Math.ceil(frame)) * stride;
    const amount = frame % 1;
    for (const body of robot.values()) {
      body.position.fromArray(motion, offset).lerp(nextPosition.fromArray(motion, nextOffset), amount);
      setQuaternion(body.quaternion, motion, offset + 3);
      setQuaternion(nextQuaternion, motion, nextOffset + 3);
      body.quaternion.slerp(nextQuaternion, amount);
      offset += 7;
      nextOffset += 7;
    }
  }

  const run = byId("run");
  const pause = byId("pause");
  const status = byId("status");
  const progress = byId("progress");
  const snapshot = byId("snapshot");
  const counter = byId("counter");
  const empty = byId("empty");
  const translations = {
    "Docked": "Go2 на станции, ждёт запрос",
    "Demo request received": "Запрос на съёмку окна получен",
    "Passing through the open doorway": "Go2 проходит через проём",
    "Heading to the window": "Go2 идёт к окну",
    "Scanning the window": "Go2 снимает окно",
    "Window scan complete": "Съёмка завершена",
  };

  let frame = 0;
  let playing = false;
  let count = 0;
  let selected = -1;
  let channel = "photo";
  let lastTick = performance.now();
  const viewpoints = ["Вся стена", "Слева", "Справа"];
  const captureButtons = data.captures.map((entry, index) => {
    const button = document.createElement("button");
    button.textContent = viewpoints[index];
    button.setAttribute("aria-label", "Кадр " + (index + 1));
    button.addEventListener("click", () => {
      selected = index;
      showCapture();
    });
    byId("captures").append(button);
    return button;
  });

  function showCapture() {
    captureButtons.forEach((button, index) => {
      button.disabled = index >= count;
      button.setAttribute("aria-pressed", String(index === selected));
    });
    byId("photo").setAttribute("aria-pressed", String(channel === "photo"));
    byId("depth").setAttribute("aria-pressed", String(channel === "depth"));
    snapshot.hidden = selected < 0;
    empty.hidden = selected >= 0;
    if (selected >= 0) {
      snapshot.src = data.captures[selected][channel];
      snapshot.alt = (channel === "photo" ? "Фото окна" : "Карта глубины") + ", кадр " + (selected + 1);
    }
    counter.textContent = count + " / " + data.captures.length + " кадров";
  }

  for (const id of ["photo", "depth"]) {
    byId(id).addEventListener("click", () => {
      channel = id;
      showCapture();
    });
  }
  run.addEventListener("click", () => {
    frame = 0;
    count = 0;
    selected = -1;
    lastTick = performance.now();
    playing = true;
    run.textContent = "Запустить заново";
    pause.disabled = false;
    pause.textContent = "Пауза";
    showCapture();
  });
  pause.addEventListener("click", () => {
    playing = !playing;
    lastTick = performance.now();
    pause.textContent = playing ? "Пауза" : "Продолжить";
  });
  function setStatus(text) {
    if (status.textContent !== text) status.textContent = text;
  }

  function resize() {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.fov = camera.aspect < 1 ? 48 : 39;
    camera.updateProjectionMatrix();
    observer.aspect = camera.aspect;
    const wideFov = 2 * Math.atan(Math.tan(47 * Math.PI / 180) / observer.aspect) * 180 / Math.PI;
    observer.fov = Math.min(112, Math.max(data.observer.fovy, wideFov));
    observer.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);
  resize();
  showCapture();
  run.disabled = false;
  viewMode.disabled = false;
  renderer.setAnimationLoop((time) => {
    if (playing) {
      frame = Math.min(data.lastFrame, frame + Math.max(0, time - lastTick) * data.fps / 1000);
      if (frame >= data.lastFrame) {
        playing = false;
        pause.disabled = true;
      }
    }
    lastTick = time;
    const captured = data.captures.filter((capture) => capture.frame <= frame).length;
    if (count !== captured) {
      count = captured;
      selected = captured - 1;
      showCapture();
    }
    let stage = data.stages[0][1];
    for (const [start, label] of data.stages) {
      if (frame < start) break;
      stage = label;
    }
    setStatus(translations[stage] ?? stage);
    progress.value = frame / data.lastFrame;
    poseAt(frame);
    if (!inside) controls.update();
    renderer.render(scene, inside ? observer : camera);
  });
}

try {
  start(JSON.parse(byId("simulation").textContent));
} catch (error) {
  byId("status").textContent = "Сцена не запустилась";
  byId("err").textContent = "Для 3D-сцены нужен браузер с WebGL 2. Попробуй открыть файл в Chrome или Edge.";
  byId("err").hidden = false;
  console.error(error);
}
