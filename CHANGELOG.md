# Changelog

All notable changes to pdftint are listed here. Versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

### Added
- **Recent books**: the welcome screen shows a "Continue reading" card for the last book, then
  your recent books as cards (a small picture of the page you were on, title, page X of N,
  progress and when you last opened it). Click one to pick up exactly where you left off: page,
  scroll position, zoom, colors and rotation. Remove a book from the list with its × or `Delete`
  (with Undo); the file itself is never touched. Arrow keys move between cards.
- **Reopen without picking the file again** in Edge and Chrome: pdftint remembers the file and
  may ask once for permission to read it. Other browsers ask you to pick the file again.
- **Color markers**: select text on a page and a small bar offers 4 colors, "Note" and "Copy".
  Markers follow zoom, rotation and the theme, and never change the PDF.
- **Notes**: click a marker to write a note on it (saved as you type), change its color or
  delete it (with Undo).
- **Bookmarks**: `B` bookmarks the page you are on (a ribbon on the page), or removes it.
- **Notes tab** in the Contents drawer (`N`): every bookmark, marker and note of the book in page
  order, with search. Click one to jump to it.
- **Export as Markdown**: the book's markers and notes as a `.md` file, made on your device.
- **AI assistant through MCP** (desktop app): `mcp.js` is a small MCP server, so Claude Desktop,
  Claude Code or another MCP client on your computer can list your books and notes, read the page
  you are on or your selection, add notes, turn pages, open books and change the theme. Setup in
  [USAGE.md](docs/USAGE.md#ai-assistant-mcp).
- **Scanned pages**: a page without any text gets a quiet "Scanned page: no selectable text" hint.
  An AI assistant connected over MCP can read the page image and save its text for later
  questions.
- **Desktop app**: the AI assistant can open a PDF from a path on your computer, and recent books
  opened that way reopen through the app.
- A short message at the bottom of the window for things like "Removed · Undo".
- `npm run e2e:mcp`: a browser test of every MCP tool, run by CI.
- **Contents**: a drawer with the book's outline (chapters and sections) when the PDF has one.
  Click an entry to jump to it. Toolbar button or `T`.
- **Rotate** button and `R` / `Shift+R` shortcuts, for books scanned sideways. Remembered per book.
- **Text selection**: pdf.js's invisible text layer over every rendered page, so text can be
  selected and copied, and found with the browser's search (on the pages loaded around the one
  being read). The selection is colored to match the theme.
- **Contrast warning** in the Colors panel: custom page and text colors below WCAG AA (4.5:1) show
  "Low contrast (2.8:1) — may be hard to read". The warning never blocks the change.
- **Unsaved-changes cue**: "Apply theme" gets a dot, and "Unsaved color changes" shows, while
  page/text colors, book colors or two-color mode were changed but not yet applied.
- `--app` opens its own window on **macOS and Linux** too (Chrome, Edge, Brave or Chromium), and
  falls back to the default browser if none is installed or the one found fails to start.
- CLI: `--help` and `--version`. An invalid `--port` value is rejected.
- `Home` / `End` jump to the first / last page.
- Browser smoke test (`npm run e2e`, Playwright, dev dependency only), run by CI as its own job.
- `npm run check`: syntax-checks every JS file, validates the JSON files and checks the required
  repository docs. Runs in CI, before Pages deploys and before releases.

### Changed
- Your library (recent books, reading positions, thumbnails, notes) is kept in the browser's
  IndexedDB instead of `localStorage`. Reading positions saved by older versions are moved over
  the first time each book is opened.
- Books are recognized by the PDF's own fingerprint, not its file name and page count, so a
  renamed file keeps its history.
- **Zoom is remembered per book.** The last zoom you chose is the default for new books.
- The Contents button shows for every book, since the Notes tab is always useful. A book without
  an outline opens the drawer on Notes.
- At most 50 recent books are kept: the oldest ones without notes are forgotten first, with their
  thumbnails and saved page text.
- **Custom colors for a book's colors are saved per book** (with its reading position), so
  customizing one PDF no longer changes the others. Custom colors saved by 0.1.0 (which applied to
  every book) are not carried over.
- Page recoloring runs in a Web Worker, so scrolling stays smooth on high-DPI screens. Browsers
  without module workers recolor on the main thread as before.
- CI also runs on macOS, and runs `npm run check` and `npm run build`. Workflows get read-only
  permissions, and superseded CI runs are cancelled.
- The sample PDF (`test/fixtures/sample.pdf`) now has an outline.

### Fixed
- Corrupted saved settings no longer break the app: every stored value is validated.
- Colored anti-aliased edges no longer overshoot when recolored.
- Opening a book while another was still loading or rendering no longer mixes the two. Errors
  from a book that was closed are no longer reported.
- Dragging text or links over the window no longer shows the "drop the PDF" overlay; dropping
  something that is not a PDF says so.
- Very narrow windows and tiny pages no longer produce zero-size canvases; rendered pages free
  their memory when scrolled away.
- Keyboard shortcuts no longer fail when an event comes from outside an element.

### Security
- The local server sends `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`,
  answers only `GET` and `HEAD` outside `/api/` (405 otherwise), and closes file streams on
  errors and on disconnect.
- The desktop server's new `/api/` (for the MCP bridge) needs a random token made at each start,
  accepts `POST`/`PUT` only there, checks every body (JSON only, size caps) and still answers
  only on `127.0.0.1`. Opening by path accepts only absolute paths to existing `.pdf` files that
  start with `%PDF-`, and refuses network paths on Windows. See [SAFETY.md](docs/SAFETY.md).
- The desktop app keeps two small files in a per-user folder that only you can read
  (`session.json`, `library.json`); see [SAFETY.md](docs/SAFETY.md#what-is-stored-where).

## [0.1.0] - 2026-12-10

First public release.

### Reading comfort
- 12 themes made for long reading: Original, Sepia, Soft paper, Mint, Sky, Rose, Dusk, Night,
  Nord, Solarized, Forest and Amber, or any page and text color you pick.
- Smart color remapping: pdftint finds the colors used in the book (links, highlights, diagrams)
  and suggests matching colors for your theme. You can change each one.
- Two-color mode: every color becomes text color.
- Eye comfort sliders: brightness and warmth (a night-light tint that cuts blue light), applied
  instantly.
- Focus mode (`F`): hides the toolbar for distraction-free reading.
- Reading progress bar, and pdftint remembers your place in every book.

### Use it anywhere
- Online demo at https://mouabbi.github.io/pdftint/: nothing to install, and the PDF never
  leaves your device.
- Desktop app: a tiny local Node.js server. On Windows it opens in its own Edge/Chrome window
  (`pdftint.vbs`); elsewhere `node server.js --app` opens a browser tab.

[Unreleased]: https://github.com/mouabbi/pdftint/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/mouabbi/pdftint/releases/tag/v0.1.0
