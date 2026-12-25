# Architecture

pdftint is intentionally small: plain ES modules with no frontend framework, no bundler, and zero third-party server dependencies.

## Repository layout

```
server.js            Zero-dependency local HTTP server (127.0.0.1) + --app launcher + desktop /api
mcp.js               Zero-dependency MCP server (stdio) for AI assistants; talks to server.js
datadir.js           The per-user data folder (session.json, library.json), shared by both
find-browser.js      Cross-platform Chromium discovery (Windows, macOS, Linux)
public/
  index.html         App shell, toolbar, drawer, Colors panel, selection bar, note popover
  style.css          Themeable styles via --bg / --fg / --tint CSS variables (and --mark-0..3)
  app.js             Entry point wiring viewer, outline, panel, files, library, keys, bridge
  book.js            Opening and closing books: the one place that does it
  bridge.js          Page side of the desktop /api: tool calls, library mirror, open by path
  state.js           Global settings (localStorage) and the open book's record
  themes.json        Built-in theme presets (validated against WCAG 4.5:1)
  core/              Pure logic, no DOM (unit tested in test/)
    color.js         Hex, HSL, luma, WCAG 2.1 contrast ratio, contrast warnings
    palette.js       LUT builder, color suggestions, settings/book sanitization
    recolor.js       Hot per-pixel recolor loop (clamped anti-aliased blending)
    detect.js        Sample-page pixel clustering (24 hue × light/dark groups)
    library.js       Book ids, library records, migration from localStorage, ordering, eviction
    geometry.js      pdf.js viewport math: screen ↔ PDF space at any rotation, selection rects
    notes.js         Note records, sorting, search, Markdown export
    assistant.js     Argument checks for the AI tools, page text joining, the mirror snapshot
  store/             IndexedDB (with an in-memory fallback)
    db.js            Promise wrapper: books, thumbs, handles, notes, pagetext
    books.js         The library: records, thumbnails, file handles, eviction
  viewer/            pdf.js setup, lazy page stack, Web Worker recolor, sampling
    pdf.js           Relative pdf.js loader + cMap/font/wasm/icc URLs
    pages.js         IntersectionObserver viewport stack, TextLayer, rotation, reading position
    thumbs.js        Thumbnails from the canvas already drawn (no extra render)
    recolor.js       Web Worker wrapper with main-thread fallback
    recolor-worker.js Module worker transferring RGBA ArrayBuffers
    detect.js        Low-resolution off-screen sampling for detect.js
  ui/                Colors panel, eye comfort, toolbar, focus, files, keys, and:
    library.js       Welcome screen: Continue reading and recent books
    outline.js       The drawer: Contents and Notes tabs
    notes.js         The open book's notes (the API the AI tools use too)
    marks.js         Markers and bookmarks on the pages, and the note popover
    selection.js     The bar shown after selecting text
    notelist.js      The Notes tab list and Markdown export
    scanned.js       The hint on pages without text
    assistant.js     Handlers for the AI's live tools (desktop app only)
    toast.js         Short messages with an optional action (Undo)
scripts/
  build.js           Builds static dist/web/ and standalone dist/pdftint-<ver>/
  check.js           Static JS syntax, JSON, LF, docs, and relative link checks
  make-sample-pdf.js Generates test/fixtures/sample.pdf
e2e/
  smoke.js           Playwright headless Chromium smoke test (render, Night, select, mark)
  mcp.js             Every MCP tool end to end, and the web build making no desktop requests
test/                Node built-in test runner suite (node --test)
```

## Rendering & recoloring pipeline

1. **Sample & cluster (`viewer/detect.js` → `core/detect.js`)**: Up to 16 pages are rendered small and sampled into gray levels plus 24 colored clusters (12 hues × light/dark).
2. **Palette LUT (`core/palette.js`)**: Gray levels map linearly from `fg` (text) to `bg` (page). Each detected cluster gets a suggested or user-chosen target color and per-channel offset (`dr`, `dg`, `db`).
3. **Lazy render (`viewer/pages.js`)**: An `IntersectionObserver` renders only pages near the viewport (up to 2 concurrently), releases canvas memory on unload, and attaches `pdfjsLib.TextLayer` for text selection. With a 300-page book, 3 or 4 canvases are alive at any time.
4. **Worker recolor (`viewer/recolor.js` → `recolor-worker.js`)**: RGBA buffers transfer zero-copy to a module Web Worker running `recolorPixels()`, keeping scrolling smooth. Browsers without module workers fall back to the main thread transparently.
5. **Eye comfort (`ui/comfort.js`)**: Brightness and warmth sliders update `--tint` via CSS `mix-blend-mode: multiply`, avoiding page re-renders.

Every drawn page fires `pdftint:pagerender` (`{ num, div, view, rotation }`) on `document`, then `pdftint:pagetext` (`{ num, div, empty }`) once its text layer is in. Markers, bookmarks, thumbnails and the scanned-page hint hang off these events instead of rendering anything themselves.

## Library and notes

The browser is the single source of truth, in the web app and the desktop app alike.

- **Book identity**: pdf.js's `doc.fingerprints[0]`, plus `fingerprints[1]` when it differs and the page count (`<fp0>[-<fp1>]-p<pages>`), or `name|pages` when a PDF has none.
- **Storage (`store/db.js`)**: IndexedDB database `pdftint`, stores `books`, `thumbs`, `handles`, `notes` (index `book`) and `pagetext` (key `[book, page]`). When IndexedDB is unavailable the same calls run on in-memory maps.
- **Writes are lazy**: the reading position is stored 400 ms after scrolling stops, other book changes 300 ms after the change, a note 500 ms after typing stops, and everything at once when the window is hidden or closed. The book record is read once when the book opens.
- **Thumbnails** are made from the canvas already drawn for the current page (WebP, 160 px wide, about 4 KB), at most every 30 s and when the book closes.
- **Markers** are stored as rectangles in PDF space (`core/geometry.js`), so they survive zoom and rotation, and are drawn as a `.marks` layer between the canvas and the text layer.
- **Backup** (`core/backup.js`, `ui/backup.js`): one JSON file (`{ app, format, saved, settings, books, notes, pagetext }`). A restore only adds or takes the newer record, and new books fill only the free places of the list. A change to the stored records needs a look at `format`.
- Window events: `pdftint:bookopen`, `pdftint:bookclose`, `pdftint:library` and `pdftint:notes`.

## Desktop app and AI assistant

```
AI client ──stdio──▶ mcp.js ──HTTP + token──▶ server.js ──SSE──▶ page (bridge.js → ui/assistant.js)
                       │                           ▲                         │
                       └── reads library.json ◀────┴──── PUT /api/mirror ◀───┘
```

- `server.js` writes `session.json` (port, token, pid) when it starts, unless another live pdftint
  owns it; then it takes it over only once that one is gone. `mcp.js` reads it to find the app,
  and first checks that the process is alive and that the server proves it knows the token
  (`GET /book-info?proof=<nonce>` answers an HMAC), so a stale file never sends anything to
  another program. Launching with a book while pdftint runs hands the book to the running app.
- Live tools (`get_current`, `get_page_text`, `search_book`, `get_page_image`, `save_page_text`, `get_selection`, `open_book`, `go_to_page`, `add_note`, `add_marker`, `update_note`, `set_theme`) go `POST /api/call` → the newest window's event stream → its handler in `ui/assistant.js` → `POST /api/bridge/reply`.
- Offline tools (`list_books`, `list_notes`) read `library.json`, written only by the server that
  owns the session. The window sends it in two halves: the books at most every 15 s (a page turn
  changes only them), the notes 300 ms after they change; when the window is hidden or closed it
  sends what changed at once, from memory, with `keepalive` when it fits. While the app runs, the
  list tools first ask the window to send its latest copy (`sync_library`, not listed as a tool).
  It holds no thumbnails, file handles or OCR text.
- Opening by path: `POST /api/open` makes the file the server's current book (`/book?v=<n>`) and tells the window to load it.
- No OCR engine is bundled. An AI client reads a scanned page's image (`get_page_image`) and saves the text (`save_page_text`) into the `pagetext` store.
- Details and limits: [SAFETY.md](SAFETY.md) and [DESIGN-v0.3.md](DESIGN-v0.3.md).

## Dual distribution (`scripts/build.js`)

- **`dist/web/`**: Static files (`public/` + `pdfjs/`) suitable for GitHub Pages subfolders (`/pdftint/`). All paths are strictly relative.
- **`dist/pdftint-<ver>/`**: Self-contained local app (`server.js`, `mcp.js`, `datadir.js`, `find-browser.js`, `public/`, `node_modules/pdfjs-dist/`, launchers) requiring only Node.js 20+.
