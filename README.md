# BLOCKY — Pixel Model Studio

Draw pixel art on the 2D canvas and see every painted pixel become a cube in the live 3D preview.

## Run locally

Serve this folder with any static web server, then open its URL. For example:

```bash
python -m http.server 8000
```

The preview loads Three.js from jsDelivr, so an internet connection is required.

## Controls

- Pencil: click or drag across the 2D canvas
- Eraser: remove pixels
- Color picker: select a color already on the canvas
- Right-drag in the 3D view to orbit; scroll to zoom
- Undo and redo with the buttons or Ctrl+Z / Ctrl+Y
- Save or import model JSON; export transparent pixel art as PNG
- Change the canvas size to 16×16, 24×24, or 32×32

Projects are saved in the browser's local storage.

## GitHub Pages

The project is a static site. Select the `main` branch and `/ (root)` in the repository's Pages settings.
