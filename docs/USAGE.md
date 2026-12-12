# Usage

<p align="center">
  <img src="screenshots/start.png" alt="pdftint start screen with Open PDF button and keyboard shortcuts" width="840">
</p>

## Opening a PDF

- Click **Open PDF** (or press `Ctrl+O` / `Cmd+O`).
- Drag and drop any `.pdf` file onto the window.
- **Desktop app**: drop a PDF onto `pdftint.vbs` (Windows) or pass a path on the command line:
  ```sh
  node server.js "path/to/book.pdf" --app
  ```

## Controls

| Control | What it does |
|---|---|
| **Open PDF** | Pick a PDF from your computer (or drag and drop onto the window). |
| **Pages** | **‹** and **›** step one page; type a number and press Enter to jump directly. |
| **Contents** | Opens the document outline drawer when the PDF includes chapters (`T`). |
| **Zoom** | **−** / **+** zoom out and in; **Fit** resets to window width. |
| **Rotate** | Turns pages 90° clockwise (`R`), or counter-clockwise (`Shift+R`). Saved per book. |
| **Select text** | Drag across a page to select and copy text; browser find (`Ctrl+F`) searches loaded nearby pages. |
| **Focus mode** | Hides the toolbar (`F`). Move the pointer to the top edge (or tap top on touch) to reveal it. |
| **Colors** | Opens or closes the Colors panel (`C`). |
| **Eye comfort** | Live **Brightness** (50–100%) and **Warmth** (0–100%) sliders; changes apply instantly. |
| **Theme** | Click any preset card to apply it immediately. |
| **Page and text** | Pick custom page and text colors. Shows a contrast warning if WCAG AA (< 4.5:1) is not met. |
| **Colors found in this book** | Detected hues with suggested targets; click any swatch to customize for this book, or enable **Two colors only** for monochrome. |
| **Reset / Apply theme** | **Apply theme** commits pending edits (dot + "Unsaved color changes" appear while edits wait); **Reset** restores suggested colors. |

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Ctrl` `O` | Open a PDF |
| `←` `→` | Previous / next page |
| `Home` / `End` | First / last page |
| `Ctrl` `+` / `Ctrl` `−` | Zoom in / out (or `Ctrl` + mouse wheel) |
| `Ctrl` `0` | Fit to window width |
| `C` | Open / close Colors panel |
| `F` | Toggle Focus mode |
| `R` / `Shift` `R` | Rotate pages clockwise / counter-clockwise |
| `T` | Open / close Contents |
| `Esc` | Close Colors panel or Contents, or exit Focus mode |

On macOS, use `Cmd` instead of `Ctrl` for keyboard shortcuts, and `Ctrl` + scroll (or trackpad pinch) to zoom.

## Reading tips & memory

- **Evening preset**: try *Night* or *Dusk*, brightness around `85%`, warmth around `50%`.
- **Per-book memory**: pdftint remembers your theme, eye comfort, and zoom globally, and stores your page position, custom book accents, and rotation per PDF (matched by filename and page count) in browser `localStorage`.

## FAQ

<details>
<summary><b>Is my PDF uploaded anywhere?</b></summary>

No. In both the web app and desktop app, PDFs are opened and rendered locally on your machine.
</details>

<details>
<summary><b>Does pdftint modify my PDF file?</b></summary>

No. Recoloring happens only on screen while reading; the original PDF file is untouched.
</details>

<details>
<summary><b>Why do some colors look different from what I expected?</b></summary>

pdftint picks a readable target for each detected hue on your chosen theme. You can override any hue under *Colors found in this book* and click **Apply theme**.
</details>

<details>
<summary><b>Which browsers work?</b></summary>

Any modern browser with ES modules and HTML5 Canvas (Edge, Chrome, Firefox, Safari).
</details>
