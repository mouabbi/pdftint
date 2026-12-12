# AGENTS.md — Repository Guide

This file is the source of truth for contributors and coding agents working in `pdftint`.

## Commands

```sh
npm start          # Launch local desktop app (node server.js --app)
npm run check      # Static JS syntax, JSON, LF line endings, docs, and Markdown links
npm test           # Run Node test suite (node --test)
npm run build      # Build dist/web and dist/pdftint-<version>
npm run e2e        # Run Playwright browser smoke test (PDFTINT_E2E_CHANNEL=msedge|chrome optional)
```

## Project map

- `server.js`, `find-browser.js`: Local zero-dependency HTTP server (`127.0.0.1`) and cross-platform browser launcher.
- `public/core/`: Pure color math and validation (`color.js`, `palette.js`, `recolor.js`, `detect.js`). Zero DOM access.
- `public/viewer/`: `pdf.js` integration, lazy page stack, Web Worker recoloring, text layer, rotation, color sampling.
- `public/ui/`: Toolbar, Colors panel, outline drawer, eye comfort sliders, focus mode, file opening, keyboard shortcuts.
- `public/themes.json`: Built-in themes.
- `scripts/`: `build.js`, `check.js`, `make-sample-pdf.js`.
- `test/`: Unit and integration tests using `node:test` and `node:assert/strict`.
- `e2e/smoke.js`: Headless Chromium E2E test.

## Core invariants (do not break)

1. **No framework, no bundler**: Keep `public/` plain ES modules that run directly in the browser without a build/compile step.
2. **Relative paths only**: The web build runs under a GitHub Pages subfolder (`/pdftint/`). Never introduce root-relative `/...` paths in `public/index.html` or `public/**/*.js` (verified by `test/build.test.js`).
3. **Pure `public/core/`**: Never reference `window`, `document`, or DOM APIs inside `public/core/`.
4. **Zero-dependency localhost server**: Never add npm runtime dependencies to `server.js`. Keep `127.0.0.1` binding, `fromUs()` DNS-rebinding checks, `inside()` path containment, and `GET`/`HEAD`-only enforcement intact (see `docs/SAFETY.md`).
5. **Theme readability**: Every theme in `public/themes.json` must have a unique `[a-z0-9-]+` id (not `"custom"`), valid 6-digit `#rrggbb` colors, brightness difference `>= 100`, and WCAG 2.1 contrast ratio `>= 4.5:1` (verified by `test/themes.test.js`).

## Conventions

- Follow `.editorconfig`: UTF-8, LF line endings (CRLF only for `.cmd` and `.vbs`), 2-space indentation, trailing newline.
- Add or update tests in `test/` for any behavioral change in `public/core/`, `server.js`, `find-browser.js`, or `scripts/build.js`.
- Record user-facing changes under `## [Unreleased]` in `CHANGELOG.md`.
- Always run `npm run check && npm test && npm run build` before finishing.
