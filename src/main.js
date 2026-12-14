import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const DEFAULT_PALETTE = ["#f2a65a", "#e36b68", "#d986b6", "#be9ae0", "#8ca8f4", "#78c9cf", "#8fcf91", "#d1da78", "#f2d588", "#efe9d8", "#78808e", "#4c515e", "#8c5848", "#bd755e", "#6f8f64", "#d14e63"];
const BASE_FACE_COLORS = { right: "#4c515e", left: "#41464f", top: "#626960", bottom: "#343841", front: "#353b45", back: "#454a55" };
const FACE_TILES = [
  { name: "right", column: 2, row: 1 },
  { name: "left", column: 0, row: 1 },
  { name: "top", column: 1, row: 0 },
  { name: "bottom", column: 1, row: 2 },
  { name: "front", column: 1, row: 1 },
  { name: "back", column: 3, row: 1 },
];
const STORAGE_KEY = "blocky-uv-model-v1";
const MAX_HISTORY = 40;

const viewport = document.querySelector("#viewport");
const pixelCanvas = document.querySelector("#pixelCanvas");
const pixelContext = pixelCanvas.getContext("2d");
const sizeSelect = document.querySelector("#gridSizeSelect");
const modelNameInput = document.querySelector("#modelNameInput");

const scene = new THREE.Scene();
scene.background = new THREE.Color("#202229");
const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.domElement.className = "model-canvas";
renderer.domElement.addEventListener("contextmenu", event => event.preventDefault());
viewport.prepend(renderer.domElement);

let camera = new THREE.OrthographicCamera(-12, 12, 12, -12, 0.1, 500);
camera.position.set(25, 20, 28);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.enablePan = false;
controls.minZoom = 0.5;
controls.maxZoom = 3;
controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
controls.mouseButtons.MIDDLE = THREE.MOUSE.DOLLY;
controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
controls.target.set(0, 0, 0);

scene.add(new THREE.HemisphereLight(0xe5eaff, 0x554f54, 1.8));
const keyLight = new THREE.DirectionalLight(0xffedd6, 2.1);
keyLight.position.set(-9, 18, 16);
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight(0xa9bcff, 0.8);
fillLight.position.set(12, 8, -13);
scene.add(fillLight);

const modelGroup = new THREE.Group();
scene.add(modelGroup);
let modelMesh = null;
let uvTexture = null;
let gridHelper = null;
const unitGeometry = new THREE.BoxGeometry(1, 1, 1);

let activeTool = "draw";
let currentModel = makeStarterModel();
let undoStack = [];
let redoStack = [];
let painting = false;
let strokeChanged = false;
let previousCell = null;
let toastTimer;
let gridVisible = true;

function makeStarterModel() {
  const size = 16;
  const rows = [
    "................",
    "......PPP.......",
    ".....PPPPP......",
    "....PPYYYPP.....",
    "....PPYYYPP.....",
    ".....PPPPP......",
    "......PPP.......",
    ".......G........",
    ".......G........",
    "...GG.GG........",
    "....GGGG........",
    "......G.........",
    "......G.........",
    ".....BBBBB......",
    ".....BBBBB......",
    ".....BBBBB......",
  ];
  const colors = { P: "#e36b68", Y: "#f2d588", G: "#8fcf91", B: "#bd755e" };
  const pixels = [];
  rows.forEach((row, y) => [...row].forEach((symbol, x) => {
    if (colors[symbol]) pixels.push({ x: size + x, y: size + y, color: colors[symbol] });
  }));
  return { name: "little garden", size, palette: [...DEFAULT_PALETTE], selectedColor: "#e36b68", pixels };
}

function normalizeModel(data) {
  const size = [16, 24, 32].includes(Number(data.size)) ? Number(data.size) : 16;
  const width = size * 4;
  const height = size * 3;
  const seen = new Set();
  const pixels = Array.isArray(data.pixels) ? data.pixels.filter(pixel => {
    if (!Number.isInteger(pixel.x) || !Number.isInteger(pixel.y) || pixel.x < 0 || pixel.y < 0 || pixel.x >= width || pixel.y >= height) return false;
    if (!/^#[0-9a-fA-F]{6}$/.test(pixel.color || "") || !faceForCell(pixel.x, pixel.y, size)) return false;
    const key = `${pixel.x},${pixel.y}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, size * size * 6).map(pixel => ({ x: pixel.x, y: pixel.y, color: pixel.color.toLowerCase() })) : [];
  const palette = Array.isArray(data.palette) ? data.palette.filter(color => /^#[0-9a-fA-F]{6}$/.test(color)).slice(0, 32) : [];
  const selectedColor = /^#[0-9a-fA-F]{6}$/.test(data.selectedColor || "") ? data.selectedColor.toLowerCase() : DEFAULT_PALETTE[0];
  if (!palette.some(color => color.toLowerCase() === selectedColor)) palette.push(selectedColor);
  return { name: String(data.name || "untitled model").slice(0, 40), size, palette: palette.length ? palette : [...DEFAULT_PALETTE], selectedColor, pixels };
}

function faceForCell(x, y, size) {
  const column = Math.floor(x / size);
  const row = Math.floor(y / size);
  return FACE_TILES.find(face => face.column === column && face.row === row) || null;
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

function syncUI() {
  document.querySelector("#projectName").textContent = currentModel.name;
  if (document.activeElement !== modelNameInput) modelNameInput.value = currentModel.name;
  if (document.activeElement !== sizeSelect) sizeSelect.value = String(currentModel.size);
  document.querySelector("#canvasDimensions").textContent = `${currentModel.size * 4} × ${currentModel.size * 3} UV PX`;
  document.querySelector("#voxelCount").textContent = `${String(currentModel.pixels.length).padStart(3, "0")} PX`;
  document.querySelector("#usedColors").textContent = `${String(new Set(currentModel.pixels.map(pixel => pixel.color)).size).padStart(2, "0")} COLORS`;
  document.querySelector("#activeColorSwatch").style.background = currentModel.selectedColor;
  document.querySelector("#activeColorHex").textContent = currentModel.selectedColor.toUpperCase();
  document.querySelector("#swatchGrid").innerHTML = currentModel.palette.map(color =>
    `<button class="swatch${color.toLowerCase() === currentModel.selectedColor.toLowerCase() ? " is-active" : ""}" data-color="${color}" title="${color}" aria-label="Select color ${color}" style="background:${color}"></button>`,
  ).join("");
  document.querySelectorAll("[data-tool]").forEach(button => button.classList.toggle("is-active", button.dataset.tool === activeTool));
  syncHistoryButtons();
}

function persistModel() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(currentModel));
    document.querySelector(".saved-label").textContent = "SAVED LOCALLY";
  } catch {
    document.querySelector(".saved-label").textContent = "SAVE FAILED";
  }
}

function drawPixelCanvas() {
  const size = currentModel.size;
  const width = size * 4;
  const height = size * 3;
  if (pixelCanvas.width !== width || pixelCanvas.height !== height) {
    pixelCanvas.width = width;
    pixelCanvas.height = height;
  }
  pixelContext.clearRect(0, 0, width, height);
  for (const face of FACE_TILES) {
    pixelContext.fillStyle = BASE_FACE_COLORS[face.name];
    pixelContext.fillRect(face.column * size, face.row * size, size, size);
  }
  for (const pixel of currentModel.pixels) {
    pixelContext.fillStyle = pixel.color;
    pixelContext.fillRect(pixel.x, pixel.y, 1, 1);
  }
  const grid = document.querySelector("#pixelGridOverlay");
  grid.style.setProperty("--grid-cols", width);
  grid.style.setProperty("--grid-rows", height);
  const islandOverlay = document.querySelector("#uvIslandsOverlay");
  islandOverlay.innerHTML = FACE_TILES.map(face =>
    `<div class="uv-face uv-face-${face.name}" style="left:${face.column * 25}%;top:${face.row * 100 / 3}%;width:25%;height:${100 / 3}%"><span>${face.name.toUpperCase()}</span></div>`,
  ).join("");
}

function rebuildGrid() {
  if (gridHelper) {
    modelGroup.remove(gridHelper);
    gridHelper.geometry.dispose();
    gridHelper.material.dispose();
  }
  const size = currentModel.size + 4;
  gridHelper = new THREE.GridHelper(size, size, "#666b77", "#424650");
  gridHelper.position.y = -(currentModel.size / 2) - 0.51;
  gridHelper.material.opacity = 0.34;
  gridHelper.material.transparent = true;
  gridHelper.visible = gridVisible;
  modelGroup.add(gridHelper);
}

function makeUVGeometry(size) {
  const geometry = new THREE.BoxGeometry(size, size, size);
  const uv = geometry.attributes.uv;
  FACE_TILES.forEach((face, faceIndex) => {
    for (let vertex = faceIndex * 4; vertex < faceIndex * 4 + 4; vertex += 1) {
      const sourceU = uv.getX(vertex);
      const sourceV = uv.getY(vertex);
      const u = (face.column + sourceU) / 4;
      const v = 1 - (face.row + 1 - sourceV) / 3;
      uv.setXY(vertex, u, v);
    }
  });
  uv.needsUpdate = true;
  return geometry;
}

function renderModel() {
  if (modelMesh) {
    modelGroup.remove(modelMesh);
    modelMesh.geometry.dispose();
    modelMesh.material.dispose();
    modelMesh = null;
  }
  if (uvTexture) {
    uvTexture.dispose();
    uvTexture = null;
  }
  drawPixelCanvas();
  uvTexture = new THREE.CanvasTexture(pixelCanvas);
  uvTexture.colorSpace = THREE.SRGBColorSpace;
  uvTexture.magFilter = THREE.NearestFilter;
  uvTexture.minFilter = THREE.NearestFilter;
  uvTexture.generateMipmaps = false;
  uvTexture.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({ map: uvTexture, roughness: 0.88, metalness: 0, flatShading: true });
  modelMesh = new THREE.Mesh(makeUVGeometry(currentModel.size), material);
  modelGroup.add(modelMesh);
  rebuildGrid();
  syncUI();
}

function renderAll() {
  renderModel();
}

function applyModel(next) {
  currentModel = normalizeModel(next);
  renderModel();
  resizeRenderer();
  persistModel();
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("is-visible"), 1800);
}

function resizeRenderer() {
  const { width, height } = viewport.getBoundingClientRect();
  if (!width || !height) return;
  renderer.setSize(width, height, false);
  const aspect = width / height;
  const frustum = currentModel.size * 0.88;
  camera.left = -frustum * aspect;
  camera.right = frustum * aspect;
  camera.top = frustum;
  camera.bottom = -frustum;
  camera.updateProjectionMatrix();
}

function focusModel() {
  const distance = currentModel.size * 2.35;
  camera.position.set(distance * 0.85, distance * 0.72, distance);
  camera.up.set(0, 1, 0);
  controls.target.set(0, 0, 0);
  camera.zoom = 1;
  camera.lookAt(controls.target);
  controls.update();
  updateZoomReadout();
}

function updateZoomReadout() {
  document.querySelector("#zoomLevel").textContent = `${Math.round(camera.zoom * 100)}%`;
}

function animate() {
  requestAnimationFrame(animate);
  controls.update();
  renderer.render(scene, camera);
}

function cellAt(event) {
  const rect = pixelCanvas.getBoundingClientRect();
  const x = Math.floor((event.clientX - rect.left) / rect.width * pixelCanvas.width);
  const y = Math.floor((event.clientY - rect.top) / rect.height * pixelCanvas.height);
  return { x: Math.max(0, Math.min(pixelCanvas.width - 1, x)), y: Math.max(0, Math.min(pixelCanvas.height - 1, y)) };
}

function editCell(cell) {
  if (!faceForCell(cell.x, cell.y, currentModel.size)) return false;
  const index = currentModel.pixels.findIndex(pixel => pixel.x === cell.x && pixel.y === cell.y);
  if (activeTool === "pick") {
    const face = faceForCell(cell.x, cell.y, currentModel.size);
    if (!face) return false;
    currentModel.selectedColor = index >= 0 ? currentModel.pixels[index].color : BASE_FACE_COLORS[face.name];
    if (!currentModel.palette.some(color => color.toLowerCase() === currentModel.selectedColor)) currentModel.palette.push(currentModel.selectedColor);
    syncUI();
    persistModel();
    return false;
  }
  if (activeTool === "erase") {
    if (index < 0) return false;
    if (!strokeChanged) {
      remember();
      strokeChanged = true;
    }
    currentModel.pixels.splice(index, 1);
    return true;
  }
  if (index >= 0 && currentModel.pixels[index].color === currentModel.selectedColor) return false;
  if (!strokeChanged) {
    remember();
    strokeChanged = true;
  }
  if (index >= 0) currentModel.pixels[index].color = currentModel.selectedColor;
  else currentModel.pixels.push({ ...cell, color: currentModel.selectedColor });
  return true;
}

function editSegment(from, to) {
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  let changed = false;
  for (let step = 0; step <= steps; step += 1) {
    const amount = steps === 0 ? 0 : step / steps;
    const cell = { x: Math.round(from.x + (to.x - from.x) * amount), y: Math.round(from.y + (to.y - from.y) * amount) };
    changed = editCell(cell) || changed;
  }
  if (changed) {
    drawPixelCanvas();
    if (uvTexture) uvTexture.needsUpdate = true;
    syncUI();
    persistModel();
  }
}

pixelCanvas.addEventListener("pointerdown", event => {
  if (event.button !== 0) return;
  const cell = cellAt(event);
  if (activeTool === "pick") {
    editCell(cell);
    return;
  }
  painting = true;
  strokeChanged = false;
  previousCell = cell;
  pixelCanvas.setPointerCapture(event.pointerId);
  editSegment(cell, cell);
});

pixelCanvas.addEventListener("pointermove", event => {
  if (!painting || !previousCell) return;
  const cell = cellAt(event);
  editSegment(previousCell, cell);
  previousCell = cell;
});

function endStroke() {
  painting = false;
  previousCell = null;
  strokeChanged = false;
}
pixelCanvas.addEventListener("pointerup", endStroke);
pixelCanvas.addEventListener("pointercancel", endStroke);
pixelCanvas.addEventListener("lostpointercapture", endStroke);

function setTool(tool) {
  activeTool = tool;
  pixelCanvas.style.cursor = tool === "erase" ? "cell" : tool === "pick" ? "copy" : "crosshair";
  syncUI();
}

document.querySelectorAll("[data-tool]").forEach(button => button.addEventListener("click", () => setTool(button.dataset.tool)));
document.querySelector("#swatchGrid").addEventListener("click", event => {
  const swatch = event.target.closest("[data-color]");
  if (!swatch) return;
  currentModel.selectedColor = swatch.dataset.color;
  syncUI();
  persistModel();
});

modelNameInput.addEventListener("input", event => {
  currentModel.name = event.target.value.trim().slice(0, 40) || "untitled model";
  document.querySelector("#projectName").textContent = currentModel.name;
  persistModel();
});

sizeSelect.addEventListener("change", event => {
  remember();
  const oldSize = currentModel.size;
  currentModel.size = Number(event.target.value);
  currentModel.pixels = currentModel.pixels.filter(pixel => {
    const face = faceForCell(pixel.x, pixel.y, oldSize);
    if (!face) return false;
    const localX = pixel.x - face.column * oldSize;
    const localY = pixel.y - face.row * oldSize;
    return localX < currentModel.size && localY < currentModel.size;
  }).map(pixel => {
    const oldFace = faceForCell(pixel.x, pixel.y, oldSize);
    const localX = pixel.x - oldFace.column * oldSize;
    const localY = pixel.y - oldFace.row * oldSize;
    return { ...pixel, x: oldFace.column * currentModel.size + localX, y: oldFace.row * currentModel.size + localY };
  });
  renderModel();
  resizeRenderer();
  focusModel();
  persistModel();
});

document.querySelector("#addColorButton").addEventListener("click", () => document.querySelector("#colorInput").click());
document.querySelector("#colorPickerButton").addEventListener("click", () => document.querySelector("#colorInput").click());
document.querySelector("#activeColorSwatch").addEventListener("click", () => document.querySelector("#colorInput").click());
document.querySelector("#colorInput").addEventListener("input", event => {
  const color = event.target.value.toLowerCase();
  if (!currentModel.palette.some(item => item.toLowerCase() === color)) currentModel.palette.push(color);
  if (currentModel.palette.length > 32) currentModel.palette.shift();
  currentModel.selectedColor = color;
  syncUI();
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
  document.querySelector("#pixelGridOverlay").classList.toggle("is-hidden", !gridVisible);
  if (gridHelper) gridHelper.visible = gridVisible;
  event.currentTarget.classList.toggle("is-on", gridVisible);
});
document.querySelector("#focusButton").addEventListener("click", focusModel);
document.querySelector("#cameraButton").addEventListener("click", focusModel);
document.querySelector("#zoomInButton").addEventListener("click", () => {
  camera.zoom = Math.min(camera.zoom * 1.18, controls.maxZoom);
  camera.updateProjectionMatrix();
  updateZoomReadout();
});
document.querySelector("#zoomOutButton").addEventListener("click", () => {
  camera.zoom = Math.max(camera.zoom / 1.18, controls.minZoom);
  camera.updateProjectionMatrix();
  updateZoomReadout();
});
controls.addEventListener("change", updateZoomReadout);

document.querySelector("#saveButton").addEventListener("click", () => {
  downloadBlob(new Blob([JSON.stringify({ ...currentModel, uvLayout: "cube-cross-v1" }, null, 2)], { type: "application/json" }), `${fileName(currentModel.name)}.json`);
  showToast("UV model saved as JSON");
});
document.querySelector("#importButton").addEventListener("click", () => document.querySelector("#fileInput").click());
document.querySelector("#fileInput").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.pixels)) throw new Error("Missing UV pixels");
    remember();
    applyModel(parsed);
    focusModel();
    showToast("UV texture imported");
  } catch {
    showToast("Could not read that UV model");
  } finally {
    event.target.value = "";
  }
});
document.querySelector("#exportButton").addEventListener("click", () => {
  drawPixelCanvas();
  pixelCanvas.toBlob(blob => {
    if (!blob) return showToast("PNG export failed");
    downloadBlob(blob, `${fileName(currentModel.name)}-uv.png`);
    showToast("UV atlas exported as PNG");
  }, "image/png");
});

document.querySelector("#newProjectButton").addEventListener("click", () => {
  remember();
  currentModel = { name: "untitled model", size: 16, palette: [...DEFAULT_PALETTE], selectedColor: DEFAULT_PALETTE[0], pixels: [] };
  renderModel();
  focusModel();
  persistModel();
  showToast("Blank UV texture ready");
});

function fileName(name) {
  return name.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, "-").replace(/^-|-$/g, "") || "uv-model";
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
    document.querySelector(event.shiftKey ? "#redoButton" : "#undoButton").click();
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

camera.position.set(currentModel.size * 1.8, currentModel.size * 1.55, currentModel.size * 2.1);
camera.lookAt(controls.target);
renderAll();
resizeRenderer();
updateZoomReadout();
animate();
