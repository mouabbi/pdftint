# AGENTS.md — Repository Guide

This file is the source of truth for contributors and coding agents working in `pdftint`.

## Commands

```sh
npm start          # Launch local desktop app (node server.js --app)
npm run check      # Static JS syntax, JSON, LF line endings, docs, and Markdown links
npm test           # Run Node test suite (node --test)
npm run build      # Build dist/web and dist/pdftint-<version>
npm run e2e        # Run Playwright browser smoke test (PDFTINT_E2E_CHANNEL=msedge|chrome optional)
npm run e2e:mcp    # Run every MCP tool end to end in a browser (same channel option)
node mcp.js        # The MCP server (stdio), started by an AI client, not by hand
```

## Project map

- `server.js`, `find-browser.js`: Local zero-dependency HTTP server (`127.0.0.1`), its token-protected `/api/` for the MCP bridge, and the cross-platform browser launcher.
- `mcp.js`: Zero-dependency MCP server over stdio. Offline tools read `library.json`; live tools go through `POST /api/call` to the open window.
- `datadir.js`: The per-user data folder (`PDFTINT_DATA`, else the OS config folder): `session.json`, `library.json`, atomic writes.
- `public/core/`: Pure logic and validation: color math (`color.js`, `palette.js`, `recolor.js`, `detect.js`), library records (`library.js`), page geometry (`geometry.js`), notes and Markdown export (`notes.js`), finding words in a page (`search.js`), the backup file (`backup.js`), AI tool arguments and the mirror snapshot (`assistant.js`). Zero DOM access.
- `public/store/`: IndexedDB (`db.js`, with an in-memory fallback) and the library of recent books, thumbnails and file handles (`books.js`).
- `public/book.js`: Opening and closing books (the API the welcome screen and the bridge use).
- `public/bridge.js`: Page side of the desktop `/api/`: tool calls, library mirror, open by path. A no-op on the web.
- `public/viewer/`: `pdf.js` integration, lazy page stack, Web Worker recoloring, text layer, rotation, color sampling, thumbnails.
- `public/ui/`: Toolbar, Colors panel, drawer (Contents and Notes tabs), eye comfort sliders, focus mode, file opening, keyboard shortcuts, welcome screen library, markers and notes, selection bar, toasts, scanned-page hint, AI tool handlers (`assistant.js`).
- `public/themes.json`: Built-in themes.
- `scripts/`: `build.js`, `check.js`, `make-sample-pdf.js`.
- `test/`: Unit and integration tests using `node:test` and `node:assert/strict`.
- `e2e/smoke.js`, `e2e/mcp.js`: Headless Chromium E2E tests (reader; every MCP tool). Both use a throwaway `PDFTINT_DATA`.

## Core invariants (do not break)

1. **No framework, no bundler**: Keep `public/` plain ES modules that run directly in the browser without a build/compile step.
2. **Relative paths only**: The web build runs under a GitHub Pages subfolder (`/pdftint/`). Never introduce root-relative `/...` paths in `public/index.html` or `public/**/*.js` (verified by `test/build.test.js`).
3. **Pure `public/core/`**: Never reference `window`, `document`, or DOM APIs inside `public/core/`.
4. **Zero-dependency localhost server**: Never add npm runtime dependencies to `server.js`, `mcp.js` or `datadir.js`. Keep `127.0.0.1` binding, `fromUs()` DNS-rebinding checks and `inside()` path containment intact. Outside `/api/` only `GET`/`HEAD` are allowed. `POST`/`PUT` are allowed only on `/api/*`, and every `/api/*` request (any method) needs the session token (`Authorization: Bearer`, or `?t=` on `GET /api/bridge` only). Each endpoint takes exactly one method, and request bodies must be JSON under a size cap. `mcp.js` writes only protocol messages to stdout (see `docs/SAFETY.md`).
5. **Theme readability**: Every theme in `public/themes.json` must have a unique `[a-z0-9-]+` id (not `"custom"`), valid 6-digit `#rrggbb` colors, brightness difference `>= 100`, and WCAG 2.1 contrast ratio `>= 4.5:1` (verified by `test/themes.test.js`).

## Conventions

- Follow `.editorconfig`: UTF-8, LF line endings (CRLF only for `.cmd` and `.vbs`), 2-space indentation, trailing newline.
- Add or update tests in `test/` for any behavioral change in `public/core/`, `server.js`, `mcp.js`, `datadir.js`, `find-browser.js`, or `scripts/build.js`.
- Record user-facing changes under `## [Unreleased]` in `CHANGELOG.md`.
- Always run `npm run check && npm test && npm run build` before finishing, and `npm run e2e && npm run e2e:mcp` after changing anything in the browser.
- Keep the browser light: no extra page renders, debounced writes, release canvases and object URLs when they go off screen.
