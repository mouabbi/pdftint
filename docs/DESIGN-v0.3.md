# Design: v0.3 library, notes and MCP

The contract every part of v0.3 builds on, kept up to date with what was built (notes marked
**Built:** say where the build differs from the first plan). Read it with [AGENTS.md](../AGENTS.md) and
[SAFETY.md](SAFETY.md). Every rule in AGENTS.md still holds: no framework, no bundler, relative
paths only, pure `public/core/`, a zero-dependency server, WCAG-checked themes.

Goals: fast, light on RAM and disk, private by default, nothing new on screen until it is needed
(at most one new toolbar button).

## 1. Book identity

- A book's id is pdf.js `doc.fingerprints[0]` (a hex string). If it is missing, the id is
  `name|pages` (the old key).
- Migration: on opening a book, if `localStorage` still has `pdftint.pos.<name|pages>` or
  `pdftint.book.<name|pages>`, copy the position, accents and rotation into the new library
  record, then delete the old keys. Pure parsing and merging lives in `public/core/library.js`.

## 2. Browser storage (source of truth)

The browser is the single source of truth for the library and notes, in the web app and the
desktop app alike. `public/store/db.js` is a small promise wrapper over IndexedDB, with an
in-memory fallback when IndexedDB is unavailable (private mode): the app still works, it just
forgets.

Database `pdftint`, version 1, object stores:

| Store | Key | Record |
|---|---|---|
| `books` | `id` | `{ id, name, pages, page, frac, zoom, rotation, accents, opened, progress, path? }` |
| `thumbs` | `id` | `{ id, blob }`: a WebP (JPEG fallback) of the page the reader was on, ≤ 160 px wide, aim ≤ 12 KB (measured: about 4 KB) |
| `handles` | `id` | `{ id, handle }`: a `FileSystemFileHandle` (Chromium only) |
| `notes` | `id` (`crypto.randomUUID()`), index `book` | see §3 |
| `pagetext` | `[book, page]` | `{ book, page, text, source: "ocr" }`: text an AI read from a scanned page |

- `zoom`: `null` (fit width) or a scale, now per book. The global `settings.zoom` becomes the
  default for books opened the first time.
- `opened`: ms timestamp. `progress`: 0..1. `path`: an absolute path, only when the desktop
  server opened the book (CLI argument or MCP); never set by the web app.
- At most 50 books. Over that, drop the least recently opened books that have no notes (and
  their thumbs, handles and `pagetext`). Books with notes are kept. Notes are only deleted by the
  reader. Removing a book from the list (with Undo) keeps its notes and `pagetext`.
- Writes are debounced (reading position: 400 ms, as today; other record changes: 300 ms; note
  text: 500 ms), and flushed when the page is hidden or closed. Thumbnails are made from the canvas
  already rendered for the current page (no extra render), at most once per 30 s and when the
  book is closed or the page is hidden.
- Settings stay in `localStorage` (`pdftint.settings`).

## 3. Notes and markers

```
{ id, book, kind: "marker" | "bookmark", page, color: 0..3,
  rects: [[x1, y1, x2, y2], ...],   // markers: PDF user space of the unrotated page
  text,                             // markers: the selected text, ≤ 2000 chars
  note,                             // ≤ 10000 chars, may be ""
  created, updated }
```

- Rect math (viewport ↔ PDF space for rotations 0/90/180/270, merging a selection's client rects
  into one rect per line) lives in `public/core/geometry.js`, unit tested. So markers survive
  zoom and rotation.
- Marker colors come from the theme: 4 CSS variables (`--mark-0..3`) mixed from the theme's
  colors, drawn with a blend mode that keeps text readable on light and dark themes.
- The PDF is never modified.
- Markdown export (pure, `public/core/notes.js`): book title, then notes in page order, with
  page numbers, quoted text and notes.

## 4. UI

- **Welcome screen**: a "Continue reading" card for the last book, then a grid of recent books.
  Each card: thumbnail, title, "page X of N", progress bar, last opened date, remove button
  (removes it from the list, never from disk, with an Undo toast). Click a card to reopen:
  1. a stored handle: `queryPermission` / `requestPermission` (the click is the user gesture),
     then `getFile()`;
  2. else a `path` and the desktop server: ask the server to open it (§5);
  3. else: the file picker, with "Pick <name> again" shown.
  The book opens where it was left: page, scroll, zoom, colors and rotation.
- **Selection popup**: after selecting text on one page, a small floating bar: 4 color dots,
  "Note", "Copy". Keyboard accessible, Esc closes it.
- **Markers**: a `.marks` layer per page under the text layer. Click a marker for a popover:
  note (autosaved), color, delete.
- **Bookmarks**: `B` toggles a bookmark on the current page, shown as a small badge on the page.
- **Notes tab**: the Contents drawer gets two tabs, "Contents" and "Notes". Notes lists
  bookmarks, markers and notes in page order, click to jump, plus "Export as Markdown".
  **Built:** the Contents button now shows for every book (Notes must stay reachable); a book
  without an outline opens the drawer on Notes. `N` toggles the Notes tab.
- **Scanned pages**: a page whose text content is empty gets a quiet "Scanned page: no
  selectable text" hint (once per book, dismissible). If OCR text was saved for it (§6,
  `save_page_text`), that text is used for search, notes and the AI. **Built:** only `get_page_text`
  uses it so far; search and markers on scanned pages are left for later.
- A small toast element for short messages (saved, removed with Undo, errors).
- **Not built yet:** a way back to the welcome screen while a book is open (`closeBook()` in
  `public/book.js` exists; nothing in the UI calls it).

## 5. Desktop server API (`server.js`)

The web app (GitHub Pages) has no server and none of this; every call fails quietly there.
**Built:** the page asks for `book-info` only when it runs on `127.0.0.1` or `localhost`, so the
web app makes no desktop requests at all.

**Data folder**: `PDFTINT_DATA` if set, else `%APPDATA%\pdftint` (Windows),
`~/Library/Application Support/pdftint` (macOS), `$XDG_CONFIG_HOME/pdftint` or
`~/.config/pdftint` (others). Created with mode `0o700`.

**Session**: on listen, the server makes a random token (`crypto.randomBytes(32)`, base64url)
and writes `session.json` `{ port, token, pid, version }` (mode `0o600`) in the data folder. It
deletes the file on exit if it still names this process. `GET /book-info` also returns the token
(same-origin only: `fromUs()` and the browser's CORS rules keep other sites from reading it; any
local process can still read it, as it can read `/book`). **Built:** `/book-info` returns
`{ pdftint, name, app, token, v, path }`; the page loads the book from `book?v=<v>`.

**Rules for every `/api/*` request**, on top of the existing `fromUs()` check:

- `Authorization: Bearer <token>`, compared with `crypto.timingSafeEqual`. The SSE endpoint gets
  it as `?t=` (EventSource cannot set headers).
- `POST` and `PUT` are allowed only on `/api/*`; everything else stays `GET`/`HEAD` only.
- If an `Origin` header is present it must be ours (as today). The MCP process sends none.
- Bodies need `Content-Type: application/json`, are capped (256 KiB; 4 MiB for the mirror) and
  must parse, else `400` / `413` / `415`. **Built:** the window's reply
  (`POST /api/bridge/reply`) is capped at 8 MiB, because a `get_page_image` answer carries a
  whole page image. Checks run in this order: `fromUs()` (403), token (401), unknown endpoint
  (404), wrong method (405 with `Allow`), then the body.

**Endpoints**:

| Method and path | From | What |
|---|---|---|
| `GET /api/bridge?t=` | page | SSE stream. The server sends `event: call` with `{ id, tool, args }`. The most recently connected page gets calls. |
| `POST /api/bridge/reply` | page | `{ id, ok, result? , error? }` |
| `PUT /api/mirror` | page | `{ books, notes }` (no thumbs, no handles, no OCR text). Written atomically (temp file + rename) to `library.json` in the data folder, so MCP can read it while the app is closed. |
| `POST /api/open` | page | `{ path }` |
| `POST /api/call` | MCP | `{ tool, args }`: run a live tool in the open window (30 s timeout, then `504`). `503` if no window is open or more than 16 calls are waiting. |

**Opening by path** (`POST /api/open`, or the `open_book` tool with a path): the path must be
absolute, an existing regular file, end in `.pdf`, and start with `%PDF-`. The server makes it the
current book, served at `GET /book` (the page loads `book?v=<n>` to bust the cache), and tells
the page to load it. The book's `path` is kept in its library record. **Built:** Windows network
paths (`\\host\share`) are refused, so opening never makes Windows contact another host. The
last 4 versions stay servable at `book?v=<n>`; an unknown version gets `410`. The `open` event
goes to the most recently connected page.

## 6. MCP (`mcp.js`)

A zero-dependency MCP server over stdio (newline-delimited JSON-RPC 2.0), in its own file.
`server.js` does not import it. It follows the current MCP specification: initialize with
version negotiation, `tools/list`, `tools/call`, `ping`. It never writes to stdout except
protocol messages; logs go to stderr. **Built:** it speaks both generations: the initialize
handshake (2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05), which most clients use, and the
stateless 2026-07-28 revision (`server/discover`, the protocol version in each request's
`_meta`). Both share `datadir.js` with `server.js`.

- **Offline reads** come from `library.json` in the data folder, so they work while the app is
  closed.
- **Live tools** go through `POST /api/call` to the running app, found through `session.json`.
  If no app is running, live tools return a clear error saying to start pdftint (`npm start`).

| Tool | Mode | What |
|---|---|---|
| `list_books` | offline | Recent books: id, title, pages, page, progress, last opened, number of notes |
| `list_notes` | offline | `{ book?, query?, kind?, limit? }`: bookmarks, markers and notes, filtered (`book`: an id or part of the title) |
| `get_current` | live | The open book: id, title, page, pages, theme |
| `get_page_text` | live | `{ page? }`: the page's text, or saved OCR text; `{ scanned: true }` when the page has none |
| `get_page_image` | live | `{ page?, width? }` (200 to 1600 px, default 1200): the page in its original colors, as MCP image content (PNG when small, else JPEG), so the AI can read scanned pages itself |
| `save_page_text` | live | `{ page, text }` (≤ 50000 characters, so a call fits the 256 KiB cap): save OCR text for a scanned page |
| `get_selection` | live | The selected text and its page |
| `open_book` | live | `{ id }` or `{ path }` |
| `go_to_page` | live | `{ page }` |
| `add_note` | live | `{ page, note, quote?, color? }`: a marker on `quote` if it is found on the page, else a bookmark with the note |
| `set_theme` | live | `{ theme }`: a built-in theme id |

Read tools carry `readOnlyHint: true`. Every input is validated. Text results are capped
(100 KB). Setup for Claude Desktop and Claude Code is in [USAGE.md](USAGE.md).

**"From anywhere"** means any MCP client on this computer. The server stays bound to
`127.0.0.1`. To reach it from another device, use a tunnel you control (SSH, Tailscale) rather
than opening a port.

## 7. OCR

No OCR engine is bundled: it would cost several megabytes of disk and a lot of RAM. pdftint
detects pages without text and reports them. An AI client connected over MCP can read the page
image (`get_page_image`), then save the text (`save_page_text`) so search, notes and later
questions can use it (built so far: later questions, through `get_page_text`). A local OCR engine can be added later as an opt-in.

## 8. Not in v0.3

- A built-in AI chat inside pdftint (it would need an API key, network calls and a dependency).
  The assistant connects through MCP instead.
- Syncing between devices.
