# Changelog

All notable changes to pdftint are listed here. Versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

### Added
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
  answers only `GET` and `HEAD` (405 otherwise), and closes file streams on errors and on
  disconnect.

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
