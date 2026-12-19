# Safety & Privacy Model

pdftint is designed to read documents privately on your own machine with minimal attack surface.

## Local-only guarantees

- **No uploads or telemetry**: PDFs are parsed and rendered in the browser by `pdf.js`. There are no accounts, analytics, or external API calls. pdftint itself never talks to an AI service: an AI assistant only sees what you connect it to (see [AI assistants (MCP)](#ai-assistants-mcp)).
- **Read-only on your files**: Original PDF files are never modified. Markers, bookmarks and notes are stored in the browser, not in the PDF.
- **No server runtime dependencies**: `server.js`, `mcp.js`, `datadir.js` and `find-browser.js` use only Node.js built-in modules (`node:http`, `node:crypto`, `node:fs`, `node:fs/promises`, `node:os`, `node:path`, `node:url`, `node:child_process`).
- **The web app has no server**: on GitHub Pages there is no `/api/`, and the page does not even ask for it (it only looks for the desktop server on `127.0.0.1` or `localhost`).

## Desktop server (`server.js`) protections

When running locally with Node.js:

1. **Loopback binding only**: The HTTP server binds exclusively to `127.0.0.1` (never `0.0.0.0`), so other machines on your network cannot connect.
2. **DNS-rebinding defense (`fromUs()`)**: Every request must carry a `Host` matching `127.0.0.1:<port>` or `localhost:<port>`, and any `Origin` header must match `http://127.0.0.1:<port>` or `http://localhost:<port>`. External websites cannot fetch `/book`, `/book-info` or `/api/`.
3. **Path containment (`inside()`)**: File paths under `public/` and `node_modules/pdfjs-dist/` are normalized and verified to remain inside their base directory; `..` traversal and null bytes (`\0`) are rejected (`403`/`400`).
4. **Strict HTTP methods & headers**: Outside `/api/`, only `GET` and `HEAD` are accepted (`405 Method Not Allowed` otherwise). Responses set `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.
5. **Safe subprocess launch**: Chromium `--app` launches and macOS/Linux fallback openers (`open`, `xdg-open`) use `child_process.spawn` with argument arrays rather than shell string interpolation.
6. **Stream cleanup**: File read streams destroy themselves on client disconnect and handle read errors cleanly.

## The desktop API (`/api/`)

The desktop app has a small API so an AI assistant can work with the open window (through `mcp.js`), and so the window can keep a copy of your library on disk. Every rule above still applies, plus:

- **Session token**: each start makes a new random token (`crypto.randomBytes(32)`). Every `/api/` request needs `Authorization: Bearer <token>`, compared in constant time. Only the event stream (`GET /api/bridge`) may carry it as `?t=`, because the browser's `EventSource` cannot send headers. A wrong or missing token gets `401`.
- **Where the token lives**: in `session.json` in the data folder (readable only by you), and in the answer to `GET /book-info`, which the page reads when it starts. Websites cannot read it (`fromUs()` and the browser's CORS rules), but **any program running on this computer can ask `127.0.0.1` for `/book-info` and get it**, just as it can already read the open book from `/book`. On a computer shared with people you do not trust, do not leave the desktop app running.
- **Methods**: `POST` and `PUT` are accepted only under `/api/`, and each endpoint takes exactly one method (`405` with `Allow` otherwise).
- **Bodies**: `Content-Type: application/json` only (`415`), size-capped (`413`: 256 KiB for calls and open requests, 4 MiB for the library copy, 8 MiB for a window's answer, which can carry a page image) and parsed before use (`400`).
- **Calls to the window**: at most 16 waiting at once (`503`), each answered within 30 s (`504`). They go to the most recently opened pdftint window, which checks every argument again before acting.
- **Opening a file by path** (`POST /api/open`, or the AI's `open_book`): the path must be absolute and name an existing regular file ending in `.pdf` whose first bytes are `%PDF-`. Windows network paths (`\\host\share`) are refused, so opening a file never makes Windows contact another computer. The file is only read, and served at `/book?v=<n>`.

| Endpoint | Used by | What it does |
|---|---|---|
| `GET /api/bridge` | the page | Event stream: tool calls for the window, and "open this book". |
| `POST /api/bridge/reply` | the page | The window's answer to a call. |
| `PUT /api/mirror` | the page | Writes the library copy, `library.json`. |
| `POST /api/open` | the page | Opens a PDF by its path. |
| `POST /api/call` | `mcp.js` | Runs one tool in the open window. |

## AI assistants (MCP)

`mcp.js` is an MCP server that an AI client (Claude Desktop, Claude Code, ...) starts on your computer and talks to over stdin and stdout. It opens no port.

- **Trust model: any MCP client you set up with `mcp.js` can read your books and notes.** It can list your recent books and all your notes (even while pdftint is closed, from `library.json`). While pdftint is open it can read the text and images of the book on screen, see your selection, add notes and bookmarks, save text for scanned pages, turn pages, change the theme and open PDFs by path. Only add it to AI clients you trust with what you read.
- It cannot delete notes or books, change your files, or reach anything but the pdftint server on `127.0.0.1`.
- What the AI client does with the text it reads (for example sending it to its AI service) is up to that client and its settings, not pdftint.
- Notes the AI adds and text it saves show a short message in the window ("Note added on page 4 by your AI assistant").

### Using it from another device

The server only listens on `127.0.0.1`, and `mcp.js` only speaks over stdin and stdout, so nothing is reachable from the network. To use pdftint's MCP tools from another device, run the AI client on this computer through a remote connection you control, for example SSH or [Tailscale](https://tailscale.com) to this machine. **Never** make the server listen on `0.0.0.0` or forward its port: the token would then be the only thing between your library and the network.

## What is stored where

| What | Where | Removed by |
|---|---|---|
| Settings (theme, eye comfort, default zoom) | Browser `localStorage`, key `pdftint.settings` | Clearing site data |
| Recent books: title, page, scroll position, zoom, colors, rotation, progress, and the file's path when the desktop app opened it | Browser IndexedDB `pdftint`, store `books` | Removing the book from the list, or clearing site data |
| Thumbnails: a small picture of the page you were on (about 4 KB each) | IndexedDB, store `thumbs` | Same as above |
| Permission to reopen a file (Edge, Chrome) | IndexedDB, store `handles` | Same as above |
| Markers, bookmarks and notes | IndexedDB, store `notes` | Deleting them in pdftint, or clearing site data. Removing a book from the list keeps its notes. |
| Text an AI assistant read from scanned pages | IndexedDB, store `pagetext` | Clearing site data, or when the book drops off the list of 50 |
| Session: port, token, process id, version | Desktop app only: `session.json` in the data folder | Deleted when the server exits normally (a killed server leaves it; the next start replaces it) |
| A copy of the library and notes for MCP (no thumbnails, file permissions or scanned-page text) | Desktop app only: `library.json` in the data folder | Deleting the file |

At most 50 recent books are kept; past that, the least recently opened books without notes are forgotten. Before v0.3, reading positions were kept in `localStorage` (`pdftint.pos.*`, `pdftint.book.*`); they move to IndexedDB the first time each book is opened.

**Data folder** (desktop app): `%APPDATA%\pdftint` on Windows, `~/Library/Application Support/pdftint` on macOS, `$XDG_CONFIG_HOME/pdftint` or `~/.config/pdftint` elsewhere, or the folder named by the `PDFTINT_DATA` environment variable. It is created readable only by you (mode `0700`, files `0600`), and files are written to a temporary file first, then renamed, so readers never see half a file.

Browser data belongs to the address: `http://127.0.0.1:4173` and `http://127.0.0.1:4174` have separate libraries.

## Uninstall and delete your data

- **Web app**: clear site data for `https://mouabbi.github.io` in your browser settings.
- **Desktop app**: clear site data for `http://127.0.0.1` in the browser it opens in, delete the data folder above, then delete the unzipped `pdftint-<version>` folder. Nothing else is written to system directories or the registry.
- **MCP**: remove the `pdftint` entry from your AI client's MCP settings (see [USAGE.md](USAGE.md#ai-assistant-mcp)).

## Reporting vulnerabilities

If you find a security issue, please report it privately rather than opening a public issue. See [SECURITY.md](../SECURITY.md).
