# Architecture

pdftint is intentionally small: plain ES modules with no frontend framework, no bundler, and zero third-party server dependencies.

## Repository layout

```
server.js            Zero-dependency local HTTP server (127.0.0.1) + --app launcher
find-browser.js      Cross-platform Chromium discovery (Windows, macOS, Linux)
public/
  index.html         App shell, toolbar, outline drawer, and Colors panel
  style.css          Themeable styles via --bg / --fg / --tint CSS variables
  app.js             Entry point wiring viewer, outline, panel, files, and keys
  state.js           Global settings and per-book persistence (localStorage)
  themes.json        Built-in theme presets (validated against WCAG 4.5:1)
  core/              Pure color math (no DOM; unit tested in test/core.test.js)
    color.js         Hex, HSL, luma, WCAG 2.1 contrast ratio, contrast warnings
    palette.js       LUT builder, color suggestions, settings/book sanitization
    recolor.js       Hot per-pixel recolor loop (clamped anti-aliased blending)
    detect.js        Sample-page pixel clustering (24 hue × light/dark groups)
  viewer/            pdf.js setup, lazy page stack, Web Worker recolor, sampling
    pdf.js           Relative pdf.js loader + cMap/font/wasm/icc URLs
    pages.js         IntersectionObserver viewport stack, TextLayer, rotation
    recolor.js       Web Worker wrapper with main-thread fallback
    recolor-worker.js Module worker transferring RGBA ArrayBuffers
    detect.js        Low-resolution off-screen sampling for detect.js
  ui/                Colors panel, outline drawer, comfort sliders, toolbar, focus, files, keys
scripts/
  build.js           Builds static dist/web/ and standalone dist/pdftint-<ver>/
  check.js           Static JS syntax, JSON, LF, docs, and relative link checks
  make-sample-pdf.js Generates test/fixtures/sample.pdf
e2e/
  smoke.js           Playwright headless Chromium smoke test
test/                Node built-in test runner suite (node --test)
```

## Rendering & recoloring pipeline

1. **Sample & cluster (`viewer/detect.js` → `core/detect.js`)**: Up to 16 pages are rendered small and sampled into gray levels plus 24 colored clusters (12 hues × light/dark).
2. **Palette LUT (`core/palette.js`)**: Gray levels map linearly from `fg` (text) to `bg` (page). Each detected cluster gets a suggested or user-chosen target color and per-channel offset (`dr`, `dg`, `db`).
3. **Lazy render (`viewer/pages.js`)**: An `IntersectionObserver` renders only pages near the viewport (up to 2 concurrently), releases canvas memory on unload, and attaches `pdfjsLib.TextLayer` for text selection.
4. **Worker recolor (`viewer/recolor.js` → `recolor-worker.js`)**: RGBA buffers transfer zero-copy to a module Web Worker running `recolorPixels()`, keeping scrolling smooth. Browsers without module workers fall back to the main thread transparently.
5. **Eye comfort (`ui/comfort.js`)**: Brightness and warmth sliders update `--tint` via CSS `mix-blend-mode: multiply`, avoiding page re-renders.

## Dual distribution (`scripts/build.js`)

- **`dist/web/`**: Static files (`public/` + `pdfjs/`) suitable for GitHub Pages subfolders (`/pdftint/`). All paths are strictly relative.
- **`dist/pdftint-<ver>/`**: Self-contained local app (`server.js`, `find-browser.js`, `public/`, `node_modules/pdfjs-dist/`, launchers) requiring only Node.js 20+.
