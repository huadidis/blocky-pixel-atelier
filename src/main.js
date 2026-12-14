import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const DEFAULT_PALETTE = ["#f2a65a", "#e36b68", "#d986b6", "#be9ae0", "#8ca8f4", "#78c9cf", "#8fcf91", "#d1da78", "#f2d588", "#efe9d8", "#78808e", "#4c515e", "#8c5848", "#bd755e", "#6f8f64", "#d14e63"];
const STORAGE_KEY = "blocky-model-v1";
const MAX_HISTORY = 40;

const viewport = document.querySelector("#viewport");
const sizeSelect = document.querySelector("#gridSizeSelect");
const modelNameInput = document.querySelector("#modelNameInput");
const scene = new THREE.Scene();
scene.background = new THREE.Color("#1b1d22");

const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
renderer.domElement.className = "model-canvas";
renderer.domElement.addEventListener("contextmenu", event => event.preventDefault());
viewport.prepend(renderer.domElement);

let camera = new THREE.OrthographicCamera(-9, 9, 9, -9, 0.1, 500);
camera.position.set(22, 21, 25);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enableRotate = true;
controls.enablePan = true;
controls.minZoom = 24;
controls.maxZoom = 115;
controls.zoomSpeed = 0.7;
controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
controls.mouseButtons.MIDDLE = THREE.MOUSE.DOLLY;
controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
controls.target.set(0, 5, 0);

scene.add(new THREE.HemisphereLight(0xdfe7ff, 0x554946, 2.25));
const keyLight = new THREE.DirectionalLight(0xffedd6, 2.15);
keyLight.position.set(-9, 20, 14);
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0xa9bcff, 0.7);
fillLight.position.set(12, 10, -13);
scene.add(fillLight);

const world = new THREE.Group();
scene.add(world);
const voxelsGroup = new THREE.Group();
world.add(voxelsGroup);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshBasicMaterial({ color: "#22242a", transparent: true, opacity: 0.65 }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.05;
world.add(floor);
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const unitGeometry = new THREE.BoxGeometry(1, 1, 1);

let activeTool = "draw";
let selectedColor = DEFAULT_PALETTE[0];
let gridVisible = true;
let perspective = false;
let toastTimer;
let currentModel = makeStarterModel();
let undoStack = [];
let redoStack = [];

function makeStarterModel() {
  const voxels = [];
  const add = (x, y, z, color, layerId) => voxels.push({ x, y, z, color, layerId });
  for (let y = 0; y < 3; y += 1) {
    for (let x = 5; x <= 9; x += 1) {
      for (let z = 6; z <= 10; z += 1) {
        if (x === 5 || x === 9 || z === 6 || z === 10 || y === 0) add(x, y, z, y === 0 ? "#a7654f" : "#bd755e", "layer-pot");
      }
    }
  }
  for (let x = 6; x <= 8; x += 1) for (let z = 7; z <= 9; z += 1) add(x, 3, z, "#59453b", "layer-pot");
  for (let y = 4; y <= 10; y += 1) add(7, y, 8, y > 8 ? "#71aa6c" : "#78bd77", "layer-plant");
  for (const [x, y] of [[6, 6], [6, 7], [8, 5], [8, 6]]) add(x, y, 8, "#85ca7e", "layer-plant");
  for (const [x, y] of [[5, 7], [5, 8], [6, 8], [9, 6], [9, 7], [8, 7]]) add(x, y, 8, "#6ba36a", "layer-plant");
  for (const [x, z] of [[6, 8], [7, 7], [7, 9], [8, 8]]) add(x, 11, z, "#ef9b9b", "layer-flower");
  add(7, 11, 8, "#f2d588", "layer-flower");
  return {
    name: "little garden",
    size: 16,
    palette: [...DEFAULT_PALETTE],
    selectedColor: DEFAULT_PALETTE[0],
    activeLayer: "layer-plant",
    layers: [
      { id: "layer-flower", name: "01  ·  Flower", visible: true },
      { id: "layer-plant", name: "02  ·  Stems", visible: true },
      { id: "layer-pot", name: "03  ·  Pot & soil", visible: true },
    ],
    voxels,
  };
}

function normalizeModel(data) {
  const size = [16, 24, 32].includes(Number(data.size)) ? Number(data.size) : 16;
  const layers = Array.isArray(data.layers) && data.layers.length
    ? data.layers.slice(0, 20).map((layer, index) => ({
        id: String(layer.id || `layer-${index + 1}`),
        name: String(layer.name || `Layer ${index + 1}`).slice(0, 32),
        visible: layer.visible !== false,
      }))
    : [{ id: "layer-1", name: "01  ·  Layer 1", visible: true }];
  const layerIds = new Set(layers.map(layer => layer.id));
  const voxels = Array.isArray(data.voxels) ? data.voxels.filter(voxel =>
    Number.isInteger(voxel.x) && Number.isInteger(voxel.y) && Number.isInteger(voxel.z) &&
    voxel.x >= 0 && voxel.y >= 0 && voxel.z >= 0 && voxel.x < size && voxel.y < size && voxel.z < size &&
    /^#[0-9a-fA-F]{6}$/.test(voxel.color || "") && layerIds.has(voxel.layerId),
  ).slice(0, 10000).map(voxel => ({ x: voxel.x, y: voxel.y, z: voxel.z, color: voxel.color, layerId: voxel.layerId })) : [];
  const palette = Array.isArray(data.palette) ? data.palette.filter(color => /^#[0-9a-fA-F]{6}$/.test(color)).slice(0, 32) : [];
  return {
    name: String(data.name || "untitled model").slice(0, 40),
    size,
    palette: palette.length ? palette : [...DEFAULT_PALETTE],
    selectedColor: /^#[0-9a-fA-F]{6}$/.test(data.selectedColor || "") ? data.selectedColor : DEFAULT_PALETTE[0],
    activeLayer: layerIds.has(data.activeLayer) ? data.activeLayer : layers[0].id,
    layers,
    voxels,
  };
}

function cloneModel(model) {
  return JSON.parse(JSON.stringify(model));
}

function remember() {
  undoStack.push(cloneModel(currentModel));
  if (undoStack.length > MAX_HISTORY) undoStack.shift();
  redoStack = [];
  syncHistoryButtons();
}

function syncHistoryButtons() {
  document.querySelector("#undoButton").disabled = undoStack.length === 0;
  document.querySelector("#redoButton").disabled = redoStack.length === 0;
}

function applyModel(next) {
  currentModel = normalizeModel(next);
  renderModel();
  syncUI();
  persistModel();
}

function setGrid() {
  if (world.userData.grid) {
    world.remove(world.userData.grid);
    world.userData.grid.geometry.dispose();
    world.userData.grid.material.dispose();
  }
  const grid = new THREE.GridHelper(currentModel.size, currentModel.size, "#62646b", "#41434a");
  grid.position.y = 0.005;
  grid.material.opacity = 0.54;
  grid.material.transparent = true;
  grid.visible = gridVisible;
  world.add(grid);
  world.userData.grid = grid;
  floor.scale.setScalar(currentModel.size / 16);
}

function renderModel() {
  for (const material of new Set(voxelsGroup.children.map(mesh => mesh.material))) material.dispose();
  voxelsGroup.clear();
  const layerVisibility = new Map(currentModel.layers.map(layer => [layer.id, layer.visible]));
  const materials = new Map();
  const offset = (currentModel.size - 1) / 2;
  for (const voxel of currentModel.voxels) {
    if (layerVisibility.get(voxel.layerId) === false) continue;
    if (!materials.has(voxel.color)) {
      materials.set(voxel.color, new THREE.MeshStandardMaterial({ color: voxel.color, roughness: 0.83, metalness: 0, flatShading: true }));
    }
    const mesh = new THREE.Mesh(unitGeometry, materials.get(voxel.color));
    mesh.position.set(voxel.x - offset, voxel.y + 0.5, voxel.z - offset);
    mesh.userData.voxel = voxel;
    voxelsGroup.add(mesh);
  }
  setGrid();
  syncUI();
}

function syncUI() {
  document.querySelector("#projectName").textContent = currentModel.name;
  if (document.activeElement !== modelNameInput) modelNameInput.value = currentModel.name;
  if (document.activeElement !== sizeSelect) sizeSelect.value = String(currentModel.size);
  selectedColor = currentModel.selectedColor;
  document.querySelector("#activeColorSwatch").style.background = selectedColor;
  document.querySelector("#activeColorHex").textContent = selectedColor.toUpperCase();
  document.querySelector("#voxelCount").textContent = `${String(currentModel.voxels.length).padStart(3, "0")} VOXELS`;
  document.querySelector("#modelSize").textContent = `${currentModel.size} × ${currentModel.size} × ${currentModel.size}`;
  document.querySelector("#layerCount").textContent = String(currentModel.layers.length).padStart(2, "0");
  document.querySelector("#swatchGrid").innerHTML = currentModel.palette.map(color =>
    `<button class="swatch${color.toLowerCase() === selectedColor.toLowerCase() ? " is-active" : ""}" data-color="${color}" title="${color}" aria-label="Select color ${color}" style="background:${color}"></button>`,
  ).join("");
  document.querySelector("#layerList").innerHTML = currentModel.layers.map(layer =>
    `<div class="layer-row${layer.id === currentModel.activeLayer ? " is-selected" : ""}" data-layer="${layer.id}"><button class="layer-eye${layer.visible ? "" : " is-hidden"}" data-layer-action="visibility" title="Toggle visibility" aria-label="Toggle ${escapeHTML(layer.name)} visibility">${layer.visible ? "◉" : "○"}</button><span class="layer-name"><span class="layer-mini-icon">▦</span>${escapeHTML(layer.name)}</span><button class="layer-delete" data-layer-action="delete" title="Delete layer" aria-label="Delete ${escapeHTML(layer.name)}">×</button></div>`,
  ).join("");
  renderer.domElement.style.cursor = activeTool === "erase" ? "not-allowed" : activeTool === "pick" ? "copy" : "crosshair";
  syncHistoryButtons();
}

function escapeHTML(text) {
  return text.replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

function persistModel() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentModel));
    document.querySelector(".saved-label").textContent = "SAVED LOCALLY";
  } catch {
    document.querySelector(".saved-label").textContent = "SAVE FAILED";
  }
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 1800);
}

function setTool(tool) {
  activeTool = tool;
  document.querySelectorAll("[data-tool]").forEach(button => button.classList.toggle("is-active", button.dataset.tool === tool));
}

function resizeRenderer() {
  const { width, height } = viewport.getBoundingClientRect();
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  const aspect = width / height;
  if (camera instanceof THREE.PerspectiveCamera) {
    camera.aspect = aspect;
  } else {
    const frustum = 8.4;
    camera.left = -frustum * aspect;
    camera.right = frustum * aspect;
    camera.top = frustum;
    camera.bottom = -frustum;
  }
  camera.updateProjectionMatrix();
}

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}

function focusModel() {
  const offset = (currentModel.size - 1) / 2;
  const bounds = new THREE.Box3();
  bounds.setFromObject(voxelsGroup);
  if (bounds.isEmpty()) {
    controls.target.set(0, currentModel.size * 0.35, 0);
  } else {
    bounds.getCenter(controls.target);
  }
  const targetY = currentModel.voxels.length ? controls.target.y : Math.max(1, currentModel.size * 0.35);
  controls.target.set(0, targetY, 0);
  const distance = Math.max(20, currentModel.size * 2.2);
  camera.position.set(distance * 0.87, distance * 0.82, distance);
  camera.lookAt(controls.target);
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  controls.update();
  document.querySelector("#zoomLevel").textContent = "100%";
}

function setCameraView(view) {
  const target = controls.target.clone();
  const distance = camera.position.distanceTo(target);
  const positions = {
    front: new THREE.Vector3(0, 0.15, 1),
    top: new THREE.Vector3(0, 1, 0.01),
    iso: new THREE.Vector3(0.72, 0.68, 0.82),
  };
  camera.position.copy(target).addScaledVector(positions[view], distance);
  camera.up.set(0, 1, 0);
  if (view === "top") camera.up.set(0, 0, -1);
  camera.lookAt(target);
  controls.update();
}

function hitAt(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  const modelHit = raycaster.intersectObjects(voxelsGroup.children, false)[0];
  const floorHit = raycaster.intersectObject(floor, false)[0];
  return { modelHit, floorHit };
}

let pointerDown = null;
renderer.domElement.addEventListener("pointerdown", event => {
  if (event.button !== 0) return;
  pointerDown = { x: event.clientX, y: event.clientY };
});

renderer.domElement.addEventListener("pointerup", event => {
  if (!pointerDown || event.button !== 0) return;
  const moved = Math.hypot(event.clientX - pointerDown.x, event.clientY - pointerDown.y);
  pointerDown = null;
  if (moved > 4) return;
  const { modelHit, floorHit } = hitAt(event);

  if (activeTool === "pick") {
    if (modelHit) {
      currentModel.selectedColor = modelHit.object.userData.voxel.color;
      currentModel.activeLayer = modelHit.object.userData.voxel.layerId;
      syncUI();
    }
    return;
  }

  if (activeTool === "erase") {
    if (!modelHit) return;
    remember();
    const hitVoxel = modelHit.object.userData.voxel;
    currentModel.voxels = currentModel.voxels.filter(voxel => voxel !== hitVoxel);
    renderModel();
    persistModel();
    return;
  }

  let cell;
  if (modelHit) {
    const normal = modelHit.face.normal.clone().transformDirection(modelHit.object.matrixWorld);
    const point = modelHit.object.position.clone().add(normal.multiplyScalar(0.501));
    const offset = (currentModel.size - 1) / 2;
    cell = { x: Math.round(point.x + offset), y: Math.floor(point.y), z: Math.round(point.z + offset) };
  } else if (floorHit) {
    const offset = (currentModel.size - 1) / 2;
    cell = { x: Math.round(floorHit.point.x + offset), y: 0, z: Math.round(floorHit.point.z + offset) };
  }
  if (!cell || cell.x < 0 || cell.y < 0 || cell.z < 0 || cell.x >= currentModel.size || cell.y >= currentModel.size || cell.z >= currentModel.size) return;
  if (currentModel.voxels.some(voxel => voxel.x === cell.x && voxel.y === cell.y && voxel.z === cell.z)) return;
  remember();
  currentModel.voxels.push({ ...cell, color: selectedColor, layerId: currentModel.activeLayer });
  renderModel();
  persistModel();
});

document.querySelectorAll("[data-tool]").forEach(button => button.addEventListener("click", () => setTool(button.dataset.tool)));
document.querySelectorAll("[data-camera]").forEach(button => button.addEventListener("click", () => setCameraView(button.dataset.camera)));

document.querySelector("#swatchGrid").addEventListener("click", event => {
  const swatch = event.target.closest("[data-color]");
  if (!swatch) return;
  currentModel.selectedColor = swatch.dataset.color;
  syncUI();
  persistModel();
});

document.querySelector("#modelNameInput").addEventListener("input", event => {
  currentModel.name = event.target.value.trim().slice(0, 40) || "untitled model";
  document.querySelector("#projectName").textContent = currentModel.name;
  persistModel();
});

document.querySelector("#gridSizeSelect").addEventListener("change", event => {
  remember();
  currentModel.size = Number(event.target.value);
  currentModel.voxels = currentModel.voxels.filter(voxel => voxel.x < currentModel.size && voxel.y < currentModel.size && voxel.z < currentModel.size);
  renderModel();
  focusModel();
  persistModel();
});

document.querySelector("#addColorButton").addEventListener("click", () => document.querySelector("#colorInput").click());
document.querySelector("#colorPickerButton").addEventListener("click", () => document.querySelector("#colorInput").click());
document.querySelector("#activeColorSwatch").addEventListener("click", () => document.querySelector("#colorInput").click());
document.querySelector("#colorInput").addEventListener("input", event => {
  const color = event.target.value.toLowerCase();
  if (!currentModel.palette.includes(color)) currentModel.palette.push(color);
  if (currentModel.palette.length > 32) currentModel.palette.shift();
  currentModel.selectedColor = color;
  syncUI();
  persistModel();
});

document.querySelector("#addLayerButton").addEventListener("click", () => {
  if (currentModel.layers.length >= 20) return showToast("Layer limit reached (20)");
  remember();
  const number = currentModel.layers.length + 1;
  const id = `layer-${crypto.randomUUID()}`;
  currentModel.layers.unshift({ id, name: `${String(number).padStart(2, "0")}  ·  Layer ${number}`, visible: true });
  currentModel.activeLayer = id;
  renderModel();
  persistModel();
  showToast("New layer added");
});

document.querySelector("#layerList").addEventListener("click", event => {
  const row = event.target.closest("[data-layer]");
  if (!row) return;
  const action = event.target.closest("[data-layer-action]")?.dataset.layerAction;
  const layer = currentModel.layers.find(item => item.id === row.dataset.layer);
  if (!layer) return;
  if (action === "visibility") {
    remember();
    layer.visible = !layer.visible;
  } else if (action === "delete") {
    if (currentModel.layers.length <= 1) return showToast("A model needs one layer");
    remember();
    currentModel.voxels = currentModel.voxels.filter(voxel => voxel.layerId !== layer.id);
    currentModel.layers = currentModel.layers.filter(item => item.id !== layer.id);
    if (currentModel.activeLayer === layer.id) currentModel.activeLayer = currentModel.layers[0].id;
  } else {
    currentModel.activeLayer = layer.id;
  }
  renderModel();
  persistModel();
});

document.querySelector("#undoButton").addEventListener("click", () => {
  const previous = undoStack.pop();
  if (!previous) return;
  redoStack.push(cloneModel(currentModel));
  applyModel(previous);
});
document.querySelector("#redoButton").addEventListener("click", () => {
  const next = redoStack.pop();
  if (!next) return;
  undoStack.push(cloneModel(currentModel));
  applyModel(next);
});

document.querySelector("#gridButton").addEventListener("click", event => {
  gridVisible = !gridVisible;
  world.userData.grid.visible = gridVisible;
  event.currentTarget.style.color = gridVisible ? "#d7fa72" : "";
});
document.querySelector("#focusButton").addEventListener("click", focusModel);
document.querySelector("#zoomInButton").addEventListener("click", () => { camera.zoom = Math.min(camera.zoom * 1.14, controls.maxZoom); camera.updateProjectionMatrix(); updateZoomReadout(); });
document.querySelector("#zoomOutButton").addEventListener("click", () => { camera.zoom = Math.max(camera.zoom / 1.14, controls.minZoom); camera.updateProjectionMatrix(); updateZoomReadout(); });
document.querySelector("#perspectiveButton").addEventListener("click", event => {
  perspective = !perspective;
  event.currentTarget.innerHTML = `${perspective ? "PERSPECTIVE" : "ORTHO"} <span>⌄</span>`;
  if (perspective) {
    const nextCamera = new THREE.PerspectiveCamera(34, camera.aspect, 0.1, 500);
    nextCamera.position.copy(camera.position);
    nextCamera.quaternion.copy(camera.quaternion);
    camera = nextCamera;
  } else {
    const nextCamera = new THREE.OrthographicCamera(-9, 9, 9, -9, 0.1, 500);
    nextCamera.position.copy(camera.position);
    nextCamera.quaternion.copy(camera.quaternion);
    camera = nextCamera;
  }
  controls.object = camera;
  resizeRenderer();
  controls.update();
  showToast(perspective ? "Perspective view" : "Orthographic view");
});

function updateZoomReadout() {
  document.querySelector("#zoomLevel").textContent = `${Math.round(camera.zoom * 100)}%`;
}
controls.addEventListener("change", updateZoomReadout);

document.querySelector("#saveButton").addEventListener("click", () => {
  const file = new Blob([JSON.stringify(currentModel, null, 2)], { type: "application/json" });
  downloadBlob(file, `${fileName(currentModel.name)}.json`);
  showToast("Model saved as JSON");
});
document.querySelector("#importButton").addEventListener("click", () => document.querySelector("#fileInput").click());
document.querySelector("#fileInput").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.voxels)) throw new Error("This file does not contain voxel data");
    remember();
    applyModel(parsed);
    focusModel();
    showToast("Model imported successfully");
  } catch {
    showToast("Could not read that model file");
  } finally {
    event.target.value = "";
  }
});
document.querySelector("#exportButton").addEventListener("click", () => {
  renderer.render(scene, controls.object);
  renderer.domElement.toBlob(blob => {
    if (!blob) return showToast("PNG export failed");
    downloadBlob(blob, `${fileName(currentModel.name)}.png`);
    showToast("PNG exported");
  }, "image/png");
});

document.querySelector("#newProjectButton").addEventListener("click", () => {
  remember();
  currentModel = {
    name: "untitled model",
    size: 16,
    palette: [...DEFAULT_PALETTE],
    selectedColor: DEFAULT_PALETTE[0],
    activeLayer: "layer-1",
    layers: [{ id: "layer-1", name: "01  ·  Layer 1", visible: true }],
    voxels: [],
  };
  renderModel();
  focusModel();
  persistModel();
  showToast("Fresh canvas ready");
});

function fileName(name) {
  return (name.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, "-").replace(/^-|-$/g, "") || "voxel-model");
}

function downloadBlob(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

window.addEventListener("keydown", event => {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
  const key = event.key.toLowerCase();
  if ((event.ctrlKey || event.metaKey) && key === "z") {
    event.preventDefault();
    (event.shiftKey ? document.querySelector("#redoButton") : document.querySelector("#undoButton")).click();
  } else if ((event.ctrlKey || event.metaKey) && key === "y") {
    event.preventDefault();
    document.querySelector("#redoButton").click();
  } else if (key === "b") setTool("draw");
  else if (key === "e") setTool("erase");
  else if (key === "i") setTool("pick");
  else if (key === "f") focusModel();
  else if (key === "escape") setTool("draw");
});

window.addEventListener("resize", resizeRenderer);
new ResizeObserver(resizeRenderer).observe(viewport);

try {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored) currentModel = normalizeModel(JSON.parse(stored));
} catch {
  currentModel = makeStarterModel();
}

if (currentModel.voxels.length === 0) {
  controls.target.set(0, 5, 0);
} else {
  const offset = (currentModel.size - 1) / 2;
  const minY = Math.min(...currentModel.voxels.map(voxel => voxel.y));
  const maxY = Math.max(...currentModel.voxels.map(voxel => voxel.y));
  controls.target.set(0, (minY + maxY + 1) / 2, 0);
}
setGrid();
renderModel();
resizeRenderer();
animate();
document.querySelector("#viewportHint").classList.add("is-hidden");
