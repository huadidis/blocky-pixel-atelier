# BLOCKY — Pixel Atelier

A tiny, browser based voxel model editor with an isometric pixel atelier interface.

## Open locally

Open `index.html` from a local static server. For example:

```bash
python -m http.server 8000
```

Then visit `http://localhost:8000`. Three.js is loaded from jsDelivr.

## Starter features

- Draw, erase, and pick voxel colors in a 3D scene
- Orbit, pan, zoom, switch camera views, and toggle the grid
- Add layers, select the active layer, and toggle layer visibility
- Undo and redo edits
- Import and export model JSON; export a PNG preview
- Keep a local browser save with `localStorage`
- Resize the model grid to 16, 24, or 32 units

## Deploy with GitHub Pages

This is a static site, so it does not need a build step. In the repository settings, open **Pages**, choose **Deploy from a branch**, select `main` and `/ (root)`, then save. GitHub will publish the editor at `https://<owner>.github.io/<repository>/`.
