<p align="center">
  <img src="docs/logo.svg" alt="pdftint logo" width="96">
</p>

<h1 align="center">pdftint</h1>

<p align="center">
  Read any PDF in colors that are easy on your eyes — in the browser or as a local desktop app.
</p>

<p align="center">
  <a href="https://github.com/mouabbi"><img alt="Created by @mouabbi" src="https://img.shields.io/badge/created_by-@mouabbi-5b4636"></a>
  <a href="https://github.com/mouabbi/pdftint/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/mouabbi/pdftint/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/mouabbi/pdftint/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/mouabbi/pdftint?color=5b4636"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/mouabbi/pdftint?color=5b4636"></a>
  <img alt="Platform: Web | Windows | macOS | Linux" src="https://img.shields.io/badge/platform-Web%20%7C%20Windows%20%7C%20macOS%20%7C%20Linux-2b2a33">
</p>

<p align="center">
  <a href="https://mouabbi.github.io/pdftint/">Try online</a> ·
  <a href="#install">Download</a> ·
  <a href="docs/USAGE.md">Usage</a> ·
  <a href="#safety">Safety</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <img src="docs/screenshots/hero.png" alt="pdftint showing a book chapter in Night mode with remapped headings, links, highlights, and charts" width="900">
</p>

## Why

Paper-white PDFs cause eye strain at night, while naive color inversion ruins links, highlights, and diagrams.

- **Smart color remapping**: Maps black/white to your text/page colors while preserving hues for links, highlights, and charts (recolored in a Web Worker).
- **12 WCAG-checked themes + custom colors**: Sepia, Soft paper, Dusk, Night, Nord, Solarized, and more, with per-book accent overrides and live contrast warnings.
- **Instant eye comfort**: GPU-blended Brightness and Warmth sliders adjust the page immediately without re-rendering.
- **Full reading tools**: Selectable text, chapter outline drawer, page rotation, focus mode, and per-book memory of page, zoom, colors and rotation.
- **Recent books**: A "Continue reading" card and your recent books with a picture of the page you left; one click reopens a book where you were.
- **Markers, bookmarks and notes**: Mark text in 4 theme-aware colors, add notes, bookmark pages (`B`), find them all in the Notes tab (`N`), export as Markdown. The PDF is never changed.
- **AI assistant through MCP** (desktop app): Connect Claude Desktop, Claude Code or another MCP client to ask about the page or your selection, save answers as notes, or read scanned pages. Nothing runs unless you set it up.
- **Private by design**: Your PDFs stay on your machine — no uploads, no accounts, no telemetry.

## Install

| Option | How to run | Notes |
|---|---|---|
| **Web app** | Open [mouabbi.github.io/pdftint](https://mouabbi.github.io/pdftint/) | Zero install; runs 100% locally in your browser. |
| **Desktop app** | Install [Node.js 20+](https://nodejs.org), download `pdftint-<version>.zip` from [Releases](https://github.com/mouabbi/pdftint/releases/latest), unzip, then run `pdftint.vbs` (Windows) or `node server.js --app` (macOS/Linux) | Verify downloads with `SHA256SUMS.txt` on the release page. Unsigned scripts may prompt a SmartScreen warning on Windows; inspect `pdftint.vbs` or use `node server.js --app`. |
| **From source** | `git clone https://github.com/mouabbi/pdftint.git && cd pdftint && npm install && npm start` | Opens in its own Chromium app window when available, or your default browser. |

## Desktop & CLI

<p align="center">
  <img src="docs/screenshots/eye-comfort.png" alt="pdftint in Sepia theme with Brightness at 88% and Warmth at 55%" width="900">
</p>

```sh
npm start                              # Launch the local desktop app
node server.js "path/to/book.pdf" --app  # Open a PDF straight into an app window
node server.js --port=8080 --no-open   # Start the local server on a specific port
node server.js --help                  # Show all CLI flags and version info
```

See [docs/USAGE.md](docs/USAGE.md) for the full controls guide, keyboard shortcuts (`C`, `F`, `R`, `T`, `N`, `B`, `L`, `Home`/`End`), connecting an AI assistant over MCP, and FAQ.

## Safety

- **No network uploads**: Files stay inside your browser or local loopback server; original PDFs are never modified.
- **Loopback only**: `server.js` binds exclusively to `127.0.0.1` with zero third-party runtime dependencies.
- **Hardened requests**: Rejects foreign `Host`/`Origin` headers (DNS-rebinding defense), blocks `..` traversal and null bytes, and allows `GET`/`HEAD` only, except the desktop `/api/` for the AI assistant, which needs a fresh random token at each start.
- **You choose the AI**: Any MCP client you connect can read your books and notes; nothing is shared until you add pdftint to one.
- **Details**: Read [docs/SAFETY.md](docs/SAFETY.md) and report vulnerabilities privately via [SECURITY.md](SECURITY.md).

## Uninstall

Delete the unzipped `pdftint-<version>` folder (nothing is installed globally). To clear saved themes, recent books and notes, clear site data for `mouabbi.github.io` or `127.0.0.1` in your browser. The desktop app also keeps two small files in a per-user `pdftint` folder; see [docs/SAFETY.md](docs/SAFETY.md#uninstall-and-delete-your-data).

## Contributing & License

See [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and [CHANGELOG.md](CHANGELOG.md).

[MIT License](LICENSE) · Uses [pdf.js](https://mozilla.github.io/pdf.js/) ([Apache-2.0](https://github.com/mozilla/pdf.js/blob/master/LICENSE)).
