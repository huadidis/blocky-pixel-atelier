# BLOCKY — Pixel Model Studio

Draw front, back, left, and right pixel views. The editor intersects their silhouettes to build a voxel volume and colors each exposed side from its matching drawing.

## Run locally

Serve this folder with any static web server, then open its URL. For example:

```bash
python -m http.server 8000
```

The 3D preview uses Three.js from jsDelivr, so an internet connection is required.

## Controls

- Choose a direction tab, then use the pencil, eraser, and color picker on its pixel canvas.
- Matching painted cells across all four views become solid voxels.
- Right-drag in the 3D preview to orbit; use the buttons or scroll to zoom.
- Undo or redo with the buttons or Ctrl+Z / Ctrl+Y.
- Save or import four-view project JSON; export the selected view as PNG.
- Set the model resolution to 16³, 24³, or 32³.

Projects are saved in the browser's local storage.
