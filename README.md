<p align="center">
  <img src="docs/logo.svg" alt="pdftint logo" width="112">
</p>

<h1 align="center">pdftint</h1>

<p align="center">
  <b>Read any PDF in colors that are easy on your eyes.</b><br>
  Dark mode, sepia, or your own theme for any PDF — with links, highlights, and charts remapped to match.
</p>

<p align="center">
  <a href="https://mouabbi.github.io/pdftint/"><img alt="Try the online demo" src="https://img.shields.io/badge/Try_the_online_demo-5b4636?style=for-the-badge&logoColor=f4ecd8"></a>
  &nbsp;
  <a href="https://github.com/mouabbi/pdftint/releases/latest"><img alt="Download the desktop app" src="https://img.shields.io/badge/Download-2b2a33?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://github.com/mouabbi/pdftint/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/mouabbi/pdftint/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/mouabbi/pdftint/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/mouabbi/pdftint?color=5b4636"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/mouabbi/pdftint?color=5b4636"></a>
</p>

<p align="center">
  <a href="#-features">Features</a> ·
  <a href="#-get-pdftint">Get pdftint</a> ·
  <a href="#-user-manual">User manual</a> ·
  <a href="#-questions">Questions</a> ·
  <a href="#-contributing">Contributing</a>
</p>

<p align="center">
  <img src="docs/screenshots/hero.png" alt="pdftint showing a book chapter in the Night theme, with the colors panel open: the heading, highlight, link and chart colors are remapped to fit the dark page" width="900">
</p>

Most PDFs are made for paper: black text on a bright white page. On a screen, that white glare tires your eyes, especially at night. **pdftint redraws every page in the colors you choose.** Instead of crudely inverting the page, it detects the colors used in the document and remaps each one to stay readable on your theme.

### Web App or Desktop App? Both.

pdftint ships in two ways from the exact same zero-framework codebase:

| Version | What it is | Best for |
|---|---|---|
| **Web App** ([online demo](https://mouabbi.github.io/pdftint/)) | Static files running 100% inside your browser | Reading immediately with zero install |
| **Desktop App** (`server.js` + Node.js) | Tiny local server (`127.0.0.1`) opening in its own app window (Edge, Chrome, Brave or Chromium) on Windows, macOS and Linux | Opening PDFs straight from your file explorer or terminal |

In **both** versions, your PDF never leaves your computer.

## ✨ Features

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>🎨 12 reading themes</h3>
      From <i>Sepia</i> and <i>Soft paper</i> for daytime to <i>Night</i>, <i>Nord</i>, and
      <i>Solarized</i> for evening. Or pick any page and text color you like.
    </td>
    <td width="33%" valign="top">
      <h3>🔗 Smart color remapping</h3>
      Headings, links, highlights, and charts keep their meaning on light and dark themes —
      and you can customize any of them.
    </td>
    <td width="33%" valign="top">
      <h3>🌙 Eye comfort</h3>
      Lower brightness and add warmth (a night-light tint that cuts blue light).
      Changes apply instantly without re-rendering pages.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <h3>📖 Focus mode</h3>
      Hide the toolbar for distraction-free reading. A thin bar shows your reading progress.
    </td>
    <td width="33%" valign="top">
      <h3>🔖 Remembers your place</h3>
      Re-open a book and jump right back to the page where you stopped, in your theme.
    </td>
    <td width="33%" valign="top">
      <h3>🔒 Private by design</h3>
      Your PDF stays on your device. No uploads, no accounts, no tracking.
    </td>
  </tr>
</table>

### Why not just invert colors?

Simple dark-mode extensions invert the whole page: black text turns white, but blue links turn orange and yellow highlights turn dark blue. pdftint preserves meaning:

| | Plain color inversion | pdftint |
|---|:---:|:---:|
| Dark page with light text | ✅ | ✅ |
| Links and headings keep their hue (blue stays blue) | ❌ | ✅ |
| Choose any page and text color | ❌ | ✅ |
| Remap or mute individual document colors | ❌ | ✅ |
| Instant brightness & warmth tinting | ❌ | ✅ |
| Remembers your theme and page per book | ❌ | ✅ |

<p align="center">
  <img src="docs/screenshots/eye-comfort.png" alt="pdftint in the Sepia theme with the eye comfort sliders set to 88% brightness and 55% warmth" width="900">
</p>

## 🚀 Get pdftint

### 1. Web App (Online Demo)

Open **https://mouabbi.github.io/pdftint/** — nothing to install. Click **Open PDF** or drop a PDF onto the page.

### 2. Desktop App

1. Install [Node.js](https://nodejs.org) (LTS, 20 or newer).
2. Download **`pdftint-<version>.zip`** (not `-web.zip`) from the [latest release](https://github.com/mouabbi/pdftint/releases/latest) and unzip it.
3. Launch it:
   - **Windows**: double-click **`pdftint.vbs`** (or drag a PDF onto it). If nothing opens, run **`pdftint.cmd`** to see any error in a console window.
   - **macOS & Linux**: open Terminal in the unzipped folder and run:
     ```sh
     node server.js --app
     node server.js "path/to/book.pdf" --app   # open a PDF directly
     ```

With `--app`, pdftint opens in its own app window when Edge, Chrome, Brave or Chromium is installed (on Windows, macOS and Linux), and in your default browser otherwise. Closing the window stops the local server automatically.

### 3. Run from Source

```sh
git clone https://github.com/mouabbi/pdftint.git
cd pdftint
npm install
npm start                         # launch the desktop app
node server.js book.pdf --app     # or open a PDF directly
```

Useful CLI flags: `--port=N` (choose starting port), `--no-open` (start server only), `--version`, `--help`.

## 📘 User manual

<p align="center">
  <img src="docs/screenshots/start.png" alt="The pdftint start screen with an Open PDF button and the keyboard shortcuts" width="900">
</p>

### Controls

| Control | What it does |
|---|---|
| **Open PDF** | Pick a PDF from your computer (or drag & drop a file anywhere on the window). |
| **Pages** | **‹** and **›** step one page; type a number and press Enter to jump directly. |
| **Contents** | Shows the book's chapters (when the PDF has an outline); click one to jump to it. |
| **Zoom** | **−** / **+** zoom out and in; **Fit** resets to window width. |
| **Rotate** | Turns every page a quarter turn clockwise (Shift-click to turn back), for books scanned sideways. Remembered per book. |
| **Select text** | Drag over the page to select text and copy it; your browser's search (`Ctrl` `F`) finds text on the pages around the one you read. |
| **Focus mode** | Hides the toolbar for distraction-free reading. Move the pointer to the top edge to reveal it. |
| **Colors** | Opens or closes the Colors panel. |
| **Eye comfort** | Instant **Brightness** (50–100%) and **Warmth** (0–100%) sliders; no need to click Apply. |
| **Theme** | Click any preset card to apply it immediately. |
| **Page and text** | Pick custom page and text colors, then click **Apply theme**. A warning shows when the text would be hard to read (contrast below 4.5:1). |
| **Colors found in this book** | Lists detected hues with suggested targets; click any swatch to customize (saved for this book only), or check **Two colors only** for pure monochrome (great for scans). |
| **Reset / Apply theme** | **Apply theme** commits custom page/text/accent edits (a dot and "Unsaved color changes" show while some are waiting); **Reset** restores suggested book colors. |

### Keyboard shortcuts

| Key | Action |
|---|---|
| `Ctrl` `O` | Open a PDF |
| `←` `→` | Previous / next page |
| `Home` / `End` | First / last page |
| `Ctrl` `+` / `Ctrl` `−` | Zoom in / out (or `Ctrl` + mouse wheel) |
| `Ctrl` `0` | Fit to window width |
| `C` | Open / close Colors panel |
| `F` | Toggle Focus mode |
| `R` / `Shift` `R` | Rotate pages clockwise / back |
| `T` | Open / close Contents |
| `Esc` | Close Colors panel or Contents, or exit Focus mode |

On macOS, use `Cmd` instead of `Ctrl` for keyboard shortcuts, and `Ctrl` + scroll (or trackpad pinch) to zoom.

## ❓ Questions

<details>
<summary><b>Is my PDF uploaded anywhere?</b></summary>

No. In both the web app and the desktop app, PDFs are opened and rendered locally on your computer.
</details>

<details>
<summary><b>Does pdftint modify my PDF file?</b></summary>

No. It only recolors the pages on screen; your original file is never changed.
</details>

<details>
<summary><b>Why do some colors look different from what I expected?</b></summary>

pdftint automatically suggests a readable color for each detected hue on your chosen theme. You can override any of them under *Colors found in this book* and click **Apply theme**.
</details>

<details>
<summary><b>Which browsers are supported?</b></summary>

Any modern up-to-date browser (Edge, Chrome, Firefox, Safari).
</details>

<details>
<summary><b>Is it free?</b></summary>

Yes — free and open source under the [MIT license](LICENSE).
</details>

## ⚙️ How it works

1. **Lazy rendering**: Pages are rendered on demand near the viewport using [pdf.js](https://mozilla.github.io/pdf.js/), with an invisible text layer on top for selecting and copying.
2. **Per-pixel recoloring**: Grays interpolate from black → your text color and white → your page color. Colored pixels are sorted into 24 groups (12 hues × light/dark) and shifted smoothly to their target colors. This runs in a Web Worker, so scrolling stays smooth.
3. **Color sampling**: Up to 16 pages are sampled at low resolution to detect paper, text, and dominant accent colors.
4. **Local-only architecture**: The desktop app (`server.js`) binds exclusively to `127.0.0.1` with DNS-rebinding protection and zero third-party server dependencies; the web app is the exact same static bundle.

## 🤝 Contributing

Contributions are warmly welcome! Adding a new reading theme takes a single line of JSON.

- [Contributing guide](CONTRIBUTING.md) — setup, tests, and pull request checklist
- [Code of Conduct](CODE_OF_CONDUCT.md) — community expectations
- [Security policy](SECURITY.md) — private vulnerability reporting
- [Changelog](CHANGELOG.md) — release history

If pdftint makes reading easier on your eyes, a ⭐ on GitHub helps others discover it.

## 📄 License

[MIT](LICENSE). Uses [pdf.js](https://mozilla.github.io/pdf.js/) by Mozilla ([Apache-2.0](https://github.com/mozilla/pdf.js/blob/master/LICENSE)).
