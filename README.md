# BLOCKY — Pixel Model Studio

Draw front, back, left, and right pixel views. The first view makes a depth extrusion immediately; drawing other views intersects and refines that volume. Exposed sides use colors from their matching drawing.

## Run locally

Serve this folder with any static web server, then open its URL. For example:

```bash
python -m http.server 8000
```

The 3D preview uses Three.js from jsDelivr, so an internet connection is required.

## Controls

- Choose a direction tab, then use the pencil, eraser, and color picker on its pixel canvas.
- The first painted view extrudes through the model depth; other painted views trim it to their silhouettes.
- Right-drag in the 3D preview to orbit; use the buttons or scroll to zoom.
- Undo or redo with the buttons or Ctrl+Z / Ctrl+Y.
- Save or import four-view project JSON; export the selected view as PNG.
- Set the model resolution to 16³, 24³, or 32³.

Projects are saved in the browser's local storage.
