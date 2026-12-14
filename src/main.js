import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const DEFAULT_PALETTE = ["#f2a65a", "#e36b68", "#d986b6", "#be9ae0", "#8ca8f4", "#78c9cf", "#8fcf91", "#d1da78", "#f2d588", "#efe9d8", "#78808e", "#4c515e", "#8c5848", "#bd755e", "#6f8f64", "#d14e63"];
const STORAGE_KEY = "blocky-pixel-model-v1";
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
const pixelsGroup = new THREE.Group();
modelGroup.add(pixelsGroup);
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
let gridHelper = null;

function makeStarterModel() {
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
    if (colors[symbol]) pixels.push({ x, y, color: colors[symbol] });
  }));
  return { name: "little garden", size: 16, palette: [...DEFAULT_PALETTE], selectedColor: "#e36b68", pixels };
}

function normalizeModel(data) {
  const size = [16, 24, 32].includes(Number(data.size)) ? Number(data.size) : 16;
  const seen = new Set();
  const pixels = Array.isArray(data.pixels) ? data.pixels.filter(pixel => {
    if (!Number.isInteger(pixel.x) || !Number.isInteger(pixel.y) || pixel.x < 0 || pixel.y < 0 || pixel.x >= size || pixel.y >= size) return false;
    if (!/^#[0-9a-fA-F]{6}$/.test(pixel.color || "")) return false;
    const key = `${pixel.x},${pixel.y}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, size * size).map(pixel => ({ x: pixel.x, y: pixel.y, color: pixel.color.toLowerCase() })) : [];
  const palette = Array.isArray(data.palette) ? data.palette.filter(color => /^#[0-9a-fA-F]{6}$/.test(color)).slice(0, 32) : [];
  const selectedColor = /^#[0-9a-fA-F]{6}$/.test(data.selectedColor || "") ? data.selectedColor.toLowerCase() : DEFAULT_PALETTE[0];
  if (!palette.some(color => color.toLowerCase() === selectedColor)) palette.push(selectedColor);
  return { name: String(data.name || "untitled model").slice(0, 40), size, palette: palette.length ? palette : [...DEFAULT_PALETTE], selectedColor, pixels };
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
  document.querySelector("#canvasDimensions").textContent = `${currentModel.size} × ${currentModel.size} PX`;
  document.querySelector("#voxelCount").textContent = `${String(currentModel.pixels.length).padStart(3, "0")} CUBES`;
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
  if (pixelCanvas.width !== size || pixelCanvas.height !== size) {
    pixelCanvas.width = size;
    pixelCanvas.height = size;
  }
  pixelContext.clearRect(0, 0, size, size);
  for (const pixel of currentModel.pixels) {
    pixelContext.fillStyle = pixel.color;
    pixelContext.fillRect(pixel.x, pixel.y, 1, 1);
  }
  document.querySelector("#pixelGridOverlay").style.setProperty("--grid-size", size);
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

function renderModel() {
  for (const material of new Set(pixelsGroup.children.map(mesh => mesh.material))) material.dispose();
  pixelsGroup.clear();
  const materials = new Map();
  const offset = (currentModel.size - 1) / 2;
  for (const pixel of currentModel.pixels) {
    if (!materials.has(pixel.color)) {
      materials.set(pixel.color, new THREE.MeshStandardMaterial({ color: pixel.color, roughness: 0.82, metalness: 0, flatShading: true }));
    }
    const cube = new THREE.Mesh(unitGeometry, materials.get(pixel.color));
    cube.position.set(pixel.x - offset, currentModel.size - 1 - pixel.y - offset, 0);
    pixelsGroup.add(cube);
  }
  rebuildGrid();
  syncUI();
}

function renderAll() {
  drawPixelCanvas();
  renderModel();
}

function applyModel(next) {
  currentModel = normalizeModel(next);
  renderAll();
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
  const x = Math.floor((event.clientX - rect.left) / rect.width * currentModel.size);
  const y = Math.floor((event.clientY - rect.top) / rect.height * currentModel.size);
  return { x: Math.max(0, Math.min(currentModel.size - 1, x)), y: Math.max(0, Math.min(currentModel.size - 1, y)) };
}

function editCell(cell) {
  const index = currentModel.pixels.findIndex(pixel => pixel.x === cell.x && pixel.y === cell.y);
  if (activeTool === "pick") {
    if (index >= 0) {
      currentModel.selectedColor = currentModel.pixels[index].color;
      syncUI();
      persistModel();
    }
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
    renderModel();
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
  currentModel.size = Number(event.target.value);
  currentModel.pixels = currentModel.pixels.filter(pixel => pixel.x < currentModel.size && pixel.y < currentModel.size);
  renderAll();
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
  downloadBlob(new Blob([JSON.stringify(currentModel, null, 2)], { type: "application/json" }), `${fileName(currentModel.name)}.json`);
  showToast("Model saved as JSON");
});
document.querySelector("#importButton").addEventListener("click", () => document.querySelector("#fileInput").click());
document.querySelector("#fileInput").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed.pixels)) throw new Error("Missing pixel data");
    remember();
    applyModel(parsed);
    focusModel();
    showToast("Pixel model imported");
  } catch {
    showToast("Could not read that model file");
  } finally {
    event.target.value = "";
  }
});
document.querySelector("#exportButton").addEventListener("click", () => {
  const scale = 32;
  const image = document.createElement("canvas");
  image.width = currentModel.size * scale;
  image.height = currentModel.size * scale;
  const context = image.getContext("2d");
  for (const pixel of currentModel.pixels) {
    context.fillStyle = pixel.color;
    context.fillRect(pixel.x * scale, pixel.y * scale, scale, scale);
  }
  image.toBlob(blob => {
    if (!blob) return showToast("PNG export failed");
    downloadBlob(blob, `${fileName(currentModel.name)}.png`);
    showToast("Pixel art exported as PNG");
  }, "image/png");
});

document.querySelector("#newProjectButton").addEventListener("click", () => {
  remember();
  currentModel = { name: "untitled model", size: 16, palette: [...DEFAULT_PALETTE], selectedColor: DEFAULT_PALETTE[0], pixels: [] };
  renderAll();
  focusModel();
  persistModel();
  showToast("Blank pixel canvas ready");
});

function fileName(name) {
  return name.trim().toLowerCase().replace(/[^a-z0-9-_]+/g, "-").replace(/^-|-$/g, "") || "pixel-model";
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
new ResizeObserver(() => {
  resizeRenderer();
}).observe(viewport);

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
