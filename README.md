# BLOCKY — UV Pixel Studio

Paint a cube's six-face UV atlas on the 2D canvas and see the texture update on the live 3D model.

## Run locally

Serve this folder with any static web server, then open its URL. For example:

```bash
python -m http.server 8000
```

The preview loads Three.js from jsDelivr, so an internet connection is required.

## Controls

- Pencil: click or drag across any UV face on the 2D canvas
- Eraser: remove pixels
- Color picker: select a color already on the canvas
- Right-drag in the 3D view to orbit; scroll to zoom
- Undo and redo with the buttons or Ctrl+Z / Ctrl+Y
- Save or import model JSON; export transparent pixel art as PNG
- Change each cube face to 16×16, 24×24, or 32×32 pixels

Projects are saved in the browser's local storage.

The UV atlas uses a cross layout: top above front, left and right beside front, back to the right, and bottom below.

## GitHub Pages

The project is a static site. Select the `main` branch and `/ (root)` in the repository's Pages settings.
