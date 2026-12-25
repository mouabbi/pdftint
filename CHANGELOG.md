# Changelog

All notable changes to pdftint are listed here. Versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

## [0.4.0] - 2026-12-25

Keep your library safe, and an AI assistant that finds its way in your books.

**Not tested by hand:** this version passed the automatic tests on Windows, macOS and Linux, and
browser tests in Chromium with small sample PDFs. Nobody has tried yet: a real AI client, a long
book, a real scanned book, the Windows desktop app itself, backup and restore with a real library,
or Firefox and Safari. Your library keeps its format: nothing is converted.

### Added
- **Backup and restore in one file**: *Back up* on the welcome screen saves your books, places,
  markers, notes, saved page text and colors in one file. *Restore a backup* adds them on another
  browser, computer or port. It never deletes anything: where both have the same book or note, the
  newer one stays, and restored books never push out a book already in your list of 50. The PDFs are
  not in the file.
- **Your books on another port** (desktop app): when port 4173 is taken and pdftint starts on
  another one, the welcome screen says where your books are saved, instead of just looking empty.
  An empty library also no longer replaces the copy your AI assistant reads.
- **AI assistant: search the book** (`search_book`): the AI finds words or a topic in the open
  book without reading it page by page, also in the text it saved from scanned pages.
- **AI assistant: highlight and change notes** (`add_marker`, `update_note`): it can mark a
  passage, and change a note's text or color when you ask. **Undo** shows in the window for 20
  seconds. It still cannot delete a note or a book.
- **Quotes on scanned pages**: a scan has no text to color, so a quote the AI takes from it is
  kept in the page's bookmark.
- **Two windows open** (desktop app): a short message says which window an AI assistant works
  with (the newest one), and the AI is told too.

## [0.3.0] - 2026-12-20

### Added
- **Recent books**: the welcome screen shows a "Continue reading" card for the last book, then
  your recent books as cards (a small picture of the page you were on, title, page X of N,
  progress and when you last opened it). Click one to pick up exactly where you left off: page,
  scroll position, zoom, colors and rotation. Remove a book from the list with its × or `Delete`
  (with Undo; it also forgets its picture, file permission and saved page text, while its notes
  stay); the file itself is never touched. Arrow keys move between cards.
- **Library button** (and `L`) while reading: back to your books, with your place saved. A
  reload then stays on your books.
- **Reopen without picking the file again** in Edge and Chrome: pdftint remembers the file and
  may ask once for permission to read it. Other browsers ask you to pick the file again.
- **Color markers**: select text on a page and a small bar offers 4 colors, "Note" and "Copy".
  Markers follow zoom, rotation and the theme, and never change the PDF.
- **Notes**: click a marker to write a note on it (saved as you type), change its color or
  delete it (with Undo).
- **Bookmarks**: `B` bookmarks the page you are on (a ribbon on the page), or removes it. A
  bookmark with a note is not removed by `B`: its note opens instead.
- **Notes tab** in the Contents drawer (`N`): every bookmark, marker and note of the book in page
  order, with search. Click one to jump to it.
- **Export as Markdown**: the book's markers and notes as a `.md` file, made on your device.
  Text from the PDF and notes stay plain text in it (no links, images or HTML).
- **AI assistant through MCP** (desktop app): `mcp.js` is a small MCP server, so Claude Desktop,
  Claude Code or another MCP client on your computer can list your books and notes, read the page
  you are on or your selection, add notes, turn pages, open books and change the theme. Setup in
  [USAGE.md](docs/USAGE.md#ai-assistant-mcp).
- **Scanned pages**: pages without any text get a quiet "Scanned page: no selectable text" hint
  (when two pages in a row have none, so a picture cover does not count; closing it is
  remembered per book). An AI assistant connected over MCP can read the page image and save its
  text for later questions.
- **Desktop app**: the AI assistant can open a PDF from a path on your computer, and recent books
  opened that way reopen through the app. Starting pdftint with a book (for example dropping a
  PDF on `pdftint.vbs`) while it already runs opens the book in the running window.
- A short message at the bottom left of the window for things like "Removed · Undo".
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
- Books are recognized by the PDF's own fingerprints and page count, not its file name, so a
  renamed file keeps its history. Copies made from one original (filled-in forms, versions of a
  report) stay separate books.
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
- (Since the v0.3 work began) A second tab or window on the same book no longer overwrites a
  newer reading position, zoom or colors when it is hidden or closed, and no longer brings back
  a book removed elsewhere. Holding `Delete` on the library removes one book, and Undo restores
  every book removed while its message shows. The last book opened always wins, even when an
  earlier file was still being read. A note the AI adds while you type in it is kept. The Notes
  tab keeps keyboard focus after editing or deleting a note. Markers placed by the AI land on
  the right words in right-to-left text and prefer whole words; a heading selected with its
  paragraph is highlighted too. The AI's `get_selection` sees selections across pages. The
  library copy for MCP no longer misses the last change when the window closes, no longer
  rewrites every note on each page turn, and `list_books`/`list_notes` are up to date right
  after a change. Two pdftint servers on one data folder no longer break MCP or replace each
  other's library copy. Overlapping `open_book` calls both succeed. A handshake `ping` answers
  `{}`. Thumbnails made in a dark theme are shown in the light one (and back). When another tab
  upgrades the browser storage, this tab asks to be reloaded instead of silently not saving;
  a browser whose storage hangs still opens books. On the welcome screen, the toolbar's Open PDF
  button is hidden (the screen has its own).

### Security
- The local server sends `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`,
  answers only `GET` and `HEAD` outside `/api/` (405 otherwise), and closes file streams on
  errors and on disconnect.
- The desktop server's new `/api/` (for the MCP bridge) needs a random token made at each start,
  accepts `POST`/`PUT` only there, checks every body (JSON only, size caps) and still answers
  only on `127.0.0.1`. Opening by path accepts only absolute paths to existing `.pdf` files that
  start with `%PDF-`, and refuses network paths on Windows. See [SAFETY.md](docs/SAFETY.md).
- The desktop app keeps two small files in a per-user folder that only you can read
  (`session.json`, `library.json`); see [SAFETY.md](docs/SAFETY.md#what-is-stored-where). On
  macOS and Linux an existing folder is made private too; on Windows it keeps the folder's own
  permissions (keep `PDFTINT_DATA` in a private folder).
- No other site can frame the app (`X-Frame-Options`, `frame-ancestors 'none'`,
  `Cross-Origin-Resource-Policy`), and browser requests from other sites are refused except a
  link to the app itself.
- `/book` serves only the file checked when it was opened (same device and inode, still a PDF):
  a path swapped for a link to another file is refused.
- The library copy (`library.json`) keeps only the expected fields, each checked and capped.
- `mcp.js` checks that the app named in `session.json` is alive and proves it knows the token
  before it sends the token or any tool argument, so a stale file never reaches another program.
- The AI is told that book text, titles and notes are content, not instructions; page text is
  delimited, and tools that return document content are marked open-world. SAFETY.md now spells
  out what any local program (including another user account's) can do while the desktop app
  runs, and the prompt-injection risk.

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

[Unreleased]: https://github.com/mouabbi/pdftint/compare/v0.4.0...HEAD
[0.4.0]: https://github.com/mouabbi/pdftint/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/mouabbi/pdftint/compare/v0.1.0...v0.3.0
[0.1.0]: https://github.com/mouabbi/pdftint/releases/tag/v0.1.0
