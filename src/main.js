import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const DIRECTIONS = ["front", "back", "left", "right"];
const DEFAULT_PALETTE = ["#f2a65a", "#e36b68", "#d986b6", "#be9ae0", "#8ca8f4", "#78c9cf", "#8fcf91", "#d1da78", "#f2d588", "#efe9d8", "#78808e", "#4c515e", "#8c5848", "#bd755e", "#6f8f64", "#d14e63"];
const STORAGE_KEY = "blocky-four-view-model-v2";
const LEGACY_STORAGE_KEY = "blocky-four-view-model-v1";
const MAX_HISTORY = 40;
const FACE_DEFS = [
  { direction: "front", delta: [0, 0, 1], normal: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  { direction: "back", delta: [0, 0, -1], normal: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
  { direction: "left", delta: [-1, 0, 0], normal: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { direction: "right", delta: [1, 0, 0], normal: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  { direction: "top", delta: [0, -1, 0], normal: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { direction: "bottom", delta: [0, 1, 0], normal: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
];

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
camera.position.set(30, 24, 36);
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
let gridHelper = null;
let gridSize = 0;
let currentView = "front";
let currentModel = makeBlankModel();
let activeTool = "draw";
let undoStack = [];
let redoStack = [];
let painting = false;
let strokeChanged = false;
let previousCell = null;
let toastTimer;
let gridVisible = true;

function emptyViews(size) {
  return Object.fromEntries(DIRECTIONS.map(direction => [direction, Array(size * size).fill(null)]));
}

function makeExampleModel() {
  const size = 16;
  const voxels = new Map();
  const addBox = (x0, x1, y0, y1, z0, z1, color) => {
    for (let y = y0; y <= y1; y += 1) for (let z = z0; z <= z1; z += 1) for (let x = x0; x <= x1; x += 1) {
      voxels.set(`${x},${y},${z}`, color);
    }
  };

  addBox(5, 10, 12, 15, 5, 10, "#bd755e");
  addBox(6, 9, 12, 12, 6, 9, "#8c5848");
  addBox(7, 8, 6, 12, 7, 8, "#8fcf91");
  addBox(4, 6, 8, 9, 7, 8, "#8fcf91");
  addBox(9, 11, 7, 8, 7, 8, "#8fcf91");

  const flowerRows = [
    ".......PP.......",
    "......PPPP......",
    ".....PPYYPP.....",
    ".....PPYYPP.....",
    "......PPPP......",
    ".......PP.......",
  ];
  const flowerColors = { P: "#e36b68", Y: "#f2d588" };
  flowerRows.forEach((row, rowIndex) => [...row].forEach((symbol, x) => {
    if (flowerColors[symbol]) {
      const y = rowIndex + 2;
      for (let z = 7; z <= 8; z += 1) voxels.set(`${x},${y},${z}`, flowerColors[symbol]);
    }
  }));

  const views = emptyViews(size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      for (let z = size - 1; z >= 0; z -= 1) {
        const color = voxels.get(`${x},${y},${z}`);
        if (color) {
          views.front[y * size + x] = color;
          break;
        }
      }
      for (let z = 0; z < size; z += 1) {
        const color = voxels.get(`${x},${y},${z}`);
        if (color) {
          views.back[y * size + size - 1 - x] = color;
          break;
        }
      }
    }
  }
  for (let y = 0; y < size; y += 1) {
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const color = voxels.get(`${x},${y},${z}`);
        if (color) {
          views.left[y * size + z] = color;
          break;
        }
      }
      for (let x = size - 1; x >= 0; x -= 1) {
        const color = voxels.get(`${x},${y},${z}`);
        if (color) {
          views.right[y * size + size - 1 - z] = color;
          break;
        }
      }
    }
  }
  return { name: "little garden", size, palette: [...DEFAULT_PALETTE], selectedColor: "#e36b68", views, activeViews: Object.fromEntries(DIRECTIONS.map(direction => [direction, true])) };
}

function makeBlankModel() {
  const size = 16;
  return { name: "untitled model", size, palette: [...DEFAULT_PALETTE], selectedColor: DEFAULT_PALETTE[0], views: emptyViews(size), activeViews: Object.fromEntries(DIRECTIONS.map(direction => [direction, false])) };
}

function normalizeModel(data) {
  const size = [16, 24, 32].includes(Number(data.size)) ? Number(data.size) : 16;
  const views = emptyViews(size);
  if (data.views && typeof data.views === "object") {
    for (const direction of DIRECTIONS) {
      const source = data.views[direction];
      if (!Array.isArray(source)) continue;
      views[direction] = views[direction].map((_, index) => /^#[0-9a-fA-F]{6}$/.test(source[index] || "") ? source[index].toLowerCase() : null);
    }
  }
  const activeViews = Object.fromEntries(DIRECTIONS.map(direction => [
    direction,
    data.activeViews?.[direction] === true || views[direction].some(Boolean),
  ]));
  const palette = Array.isArray(data.palette) ? data.palette.filter(color => /^#[0-9a-fA-F]{6}$/.test(color)).slice(0, 32) : [];
  const selectedColor = /^#[0-9a-fA-F]{6}$/.test(data.selectedColor || "") ? data.selectedColor.toLowerCase() : DEFAULT_PALETTE[0];
  if (!palette.some(color => color.toLowerCase() === selectedColor)) palette.push(selectedColor);
  return { name: String(data.name || "untitled model").slice(0, 40), size, palette: palette.length ? palette : [...DEFAULT_PALETTE], selectedColor, views, activeViews };
}

function loadLegacyModel() {
  const legacyData = localStorage.getItem(LEGACY_STORAGE_KEY);
  if (!legacyData) return makeBlankModel();
  const saved = normalizeModel(JSON.parse(legacyData));
  const example = makeExampleModel();
  if (saved.size !== example.size) return saved;

  const changedViews = DIRECTIONS.filter(direction =>
    saved.views[direction].some((color, index) => color !== example.views[direction][index]),
  );
  if (changedViews.length === DIRECTIONS.length) return saved;

  const views = emptyViews(saved.size);
  const activeViews = Object.fromEntries(DIRECTIONS.map(direction => [direction, false]));
  for (const direction of changedViews) {
    views[direction] = saved.views[direction];
    activeViews[direction] = true;
  }
  currentView = changedViews[0] || "front";
  return {
    ...saved,
    name: saved.name === "little garden" ? "untitled model" : saved.name,
    views,
    activeViews,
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

function syncUI() {
  document.querySelector("#projectName").textContent = currentModel.name;
  if (document.activeElement !== modelNameInput) modelNameInput.value = currentModel.name;
  if (document.activeElement !== sizeSelect) sizeSelect.value = String(currentModel.size);
  document.querySelector("#canvasViewTitle").textContent = `${currentView[0].toUpperCase()}${currentView.slice(1)} view`;
  document.querySelector("#canvasDimensions").textContent = `${currentModel.size} × ${currentModel.size} PX`;
  const currentViewPixels = currentModel.views[currentView].filter(Boolean).length;
  document.querySelector("#viewFillCount").textContent = `${String(currentViewPixels).padStart(3, "0")} / ${currentModel.size * currentModel.size} PX`;
  document.querySelector("#voxelCount").textContent = `${String(buildVoxelMap(currentModel).size).padStart(3, "0")} VOXELS`;
  document.querySelector("#swatchGrid").innerHTML = currentModel.palette.map(color =>
    `<button class="swatch${color.toLowerCase() === currentModel.selectedColor.toLowerCase() ? " is-active" : ""}" data-color="${color}" title="${color}" aria-label="Select color ${color}" style="background:${color}"></button>`,
  ).join("");
  document.querySelectorAll("[data-view]").forEach(button => {
    const active = button.dataset.view === currentView;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
    button.dataset.filled = String(currentModel.activeViews[button.dataset.view]);
  });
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
  currentModel.views[currentView].forEach((color, index) => {
    if (!color) return;
    pixelContext.fillStyle = color;
    pixelContext.fillRect(index % size, Math.floor(index / size), 1, 1);
  });
  document.querySelector("#pixelGridOverlay").style.setProperty("--grid-size", size);
}

function buildVoxelMap(model) {
  const size = model.size;
  const voxelMap = new Map();
  const { front, back, left, right } = model.views;
  const frontActive = model.activeViews.front;
  const backActive = model.activeViews.back;
  const leftActive = model.activeViews.left;
  const rightActive = model.activeViews.right;
  if (!frontActive && !backActive && !leftActive && !rightActive) return voxelMap;

  for (let y = 0; y < size; y += 1) {
    for (let z = 0; z < size; z += 1) {
      for (let x = 0; x < size; x += 1) {
        const frontColor = front[y * size + x];
        const backColor = back[y * size + size - 1 - x];
        const leftColor = left[y * size + z];
        const rightColor = right[y * size + size - 1 - z];
        const matchesFrontBack = (!frontActive || frontColor) && (!backActive || backColor);
        const matchesLeftRight = (!leftActive || leftColor) && (!rightActive || rightColor);
        if (!matchesFrontBack || !matchesLeftRight) continue;
        const fallbackColor = frontColor || backColor || leftColor || rightColor || model.selectedColor;
        voxelMap.set(`${x},${y},${z}`, {
          x, y, z,
          frontColor: frontColor || backColor || leftColor || rightColor || fallbackColor,
          backColor: backColor || frontColor || rightColor || leftColor || fallbackColor,
          leftColor: leftColor || rightColor || frontColor || backColor || fallbackColor,
          rightColor: rightColor || leftColor || backColor || frontColor || fallbackColor,
        });
      }
    }
  }
  return voxelMap;
}

function colorForFace(voxel, direction) {
  if (direction === "front") return voxel.frontColor;
  if (direction === "back") return voxel.backColor;
  if (direction === "left") return voxel.leftColor;
  if (direction === "right") return voxel.rightColor;
  const colors = [voxel.frontColor, voxel.backColor, voxel.leftColor, voxel.rightColor].map(color => new THREE.Color(color));
  const average = colors.reduce((total, color) => total.add(color), new THREE.Color(0, 0, 0)).multiplyScalar(0.25);
  const shade = direction === "top" ? 1.12 : 0.63;
  average.r = Math.min(1, average.r * shade);
  average.g = Math.min(1, average.g * shade);
  average.b = Math.min(1, average.b * shade);
  return average;
}

function createSurfaceGeometry(voxelMap, size) {
  const positions = [];
  const normals = [];
  const colors = [];
  const offset = (size - 1) / 2;
  const triangleOrder = [0, 1, 2, 0, 2, 3];

  for (const voxel of voxelMap.values()) {
    const center = [voxel.x - offset, offset - voxel.y, voxel.z - offset];
    for (const face of FACE_DEFS) {
      const [dx, dy, dz] = face.delta;
      if (voxelMap.has(`${voxel.x + dx},${voxel.y + dy},${voxel.z + dz}`)) continue;
      const color = colorForFace(voxel, face.direction);
      const colorValues = color instanceof THREE.Color ? [color.r, color.g, color.b] : new THREE.Color(color).toArray();
      const corners = [
        [-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5],
      ].map(([uAmount, vAmount]) => center.map((coordinate, axis) =>
        coordinate + face.u[axis] * uAmount + face.v[axis] * vAmount,
      ));
      for (const vertexIndex of triangleOrder) {
        positions.push(...corners[vertexIndex]);
        normals.push(...face.normal);
        colors.push(...colorValues);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

function rebuildGrid() {
  const size = currentModel.size;
  if (gridHelper && gridSize === size) {
    gridHelper.visible = gridVisible;
    return;
  }
  if (gridHelper) {
    modelGroup.remove(gridHelper);
    gridHelper.geometry.dispose();
    gridHelper.material.dispose();
  }
  gridHelper = new THREE.GridHelper(size + 4, size + 4, "#666b77", "#424650");
  gridHelper.position.y = -(size / 2) - 0.51;
  gridHelper.material.opacity = 0.34;
  gridHelper.material.transparent = true;
  gridHelper.visible = gridVisible;
  gridSize = size;
  modelGroup.add(gridHelper);
}

function renderModel() {
  if (modelMesh) {
    modelGroup.remove(modelMesh);
    modelMesh.geometry.dispose();
    modelMesh.material.dispose();
    modelMesh = null;
  }
  const voxelMap = buildVoxelMap(currentModel);
  if (voxelMap.size) {
    const geometry = createSurfaceGeometry(voxelMap, currentModel.size);
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, flatShading: true, side: THREE.DoubleSide });
    modelMesh = new THREE.Mesh(geometry, material);
    modelGroup.add(modelMesh);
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
  const frustum = currentModel.size * 0.86;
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
  return {
    x: Math.max(0, Math.min(currentModel.size - 1, Math.floor((event.clientX - rect.left) / rect.width * currentModel.size))),
    y: Math.max(0, Math.min(currentModel.size - 1, Math.floor((event.clientY - rect.top) / rect.height * currentModel.size))),
  };
}

function editCell(cell) {
  const index = cell.y * currentModel.size + cell.x;
  const pixels = currentModel.views[currentView];
  if (activeTool === "pick") {
    if (pixels[index]) {
      currentModel.selectedColor = pixels[index];
      syncUI();
      persistModel();
    }
    return false;
  }
  const nextColor = activeTool === "erase" ? null : currentModel.selectedColor;
  if (pixels[index] === nextColor && (activeTool === "erase" || currentModel.activeViews[currentView])) return false;
  if (!strokeChanged) {
    remember();
    strokeChanged = true;
  }
  if (activeTool !== "erase") currentModel.activeViews[currentView] = true;
  pixels[index] = nextColor;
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
document.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => {
  currentView = button.dataset.view;
  drawPixelCanvas();
  syncUI();
}));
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
  const nextSize = Number(event.target.value);
  const views = emptyViews(nextSize);
  for (const direction of DIRECTIONS) {
    for (let y = 0; y < Math.min(oldSize, nextSize); y += 1) {
      for (let x = 0; x < Math.min(oldSize, nextSize); x += 1) {
        views[direction][y * nextSize + x] = currentModel.views[direction][y * oldSize + x];
      }
    }
  }
  currentModel.size = nextSize;
  currentModel.views = views;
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
  const project = { ...currentModel, projectFormat: "four-view-voxel-v1" };
  downloadBlob(new Blob([JSON.stringify(project, null, 2)], { type: "application/json" }), `${fileName(currentModel.name)}.json`);
  showToast("Four-view model saved as JSON");
});
document.querySelector("#importButton").addEventListener("click", () => document.querySelector("#fileInput").click());
document.querySelector("#fileInput").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    if (!parsed.views || !DIRECTIONS.every(direction => Array.isArray(parsed.views[direction]))) throw new Error("Missing views");
    remember();
    applyModel(parsed);
    focusModel();
    showToast("Four-view model imported");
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
  currentModel.views[currentView].forEach((color, index) => {
    if (!color) return;
    context.fillStyle = color;
    context.fillRect((index % currentModel.size) * scale, Math.floor(index / currentModel.size) * scale, scale, scale);
  });
  image.toBlob(blob => {
    if (!blob) return showToast("PNG export failed");
    downloadBlob(blob, `${fileName(currentModel.name)}-${currentView}.png`);
    showToast(`${currentView[0].toUpperCase()}${currentView.slice(1)} view exported as PNG`);
  }, "image/png");
});
document.querySelector("#newProjectButton").addEventListener("click", () => {
  remember();
  currentModel = makeBlankModel();
  currentView = "front";
  renderAll();
  focusModel();
  persistModel();
  showToast("Blank four-view model ready");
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
new ResizeObserver(resizeRenderer).observe(viewport);
try {
  const stored = localStorage.getItem(STORAGE_KEY);
  currentModel = stored ? normalizeModel(JSON.parse(stored)) : loadLegacyModel();
} catch {
  currentModel = makeBlankModel();
}

camera.position.set(currentModel.size * 1.8, currentModel.size * 1.5, currentModel.size * 2.1);
camera.lookAt(controls.target);
drawPixelCanvas();
renderModel();
resizeRenderer();
updateZoomReadout();
persistModel();
animate();
