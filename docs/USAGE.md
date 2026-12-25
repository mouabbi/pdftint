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

## Recent books

The welcome screen shows a **Continue reading** card for the last book, then your **recent books**:
a small picture of the page you were on, the title, page X of N, a progress bar and when you last
opened it. Click a card (or press `Enter`) to open the book exactly where you left it: page, scroll
position, zoom, colors and rotation.

- In Edge and Chrome, pdftint remembers the file. It may ask once for permission to read it again.
  In other browsers, or if the file has moved, pdftint asks you to pick it again.
- Arrow keys move between cards. `Delete` (or the × on a card) removes a book from the list, with
  Undo, together with its picture, the permission to reopen its file and any page text an AI saved
  for it. Its notes stay, and come back if you open the book again. The file on your disk is never
  touched.
- **Back to your books** while reading: the **Library** button at the left of the toolbar, or `L`.
  It saves your place first. Reloading the window then stays on your books.
- pdftint keeps your 50 most recent books. Books with notes are never dropped automatically.
- Each book is recognized by the PDF's own fingerprint and page count. A copy saved with changes
  (a filled-in form, a new version of a report) counts as a separate book.

### Back up and restore

**Back up**, under your books on the welcome screen, saves one file: your books and the page you were
on, markers, bookmarks, notes, text saved from scanned pages, and your colors. Your PDFs are not in it.

**Restore a backup** adds the books and notes of such a file, for example on a new computer or in
another browser. It never deletes anything. Where both have the same book or note, the newer one
stays. Your colors come back only in a browser where you have not changed them yet. The list keeps 50
books, so restored ones fill the free places, books with notes first. Click a restored book and pick its PDF again once.

The file is not encrypted: keep it somewhere private.

## Controls

| Control | What it does |
|---|---|
| **Library** | Back to your recent books (`L`), while a book is open. |
| **Open PDF** | Pick a PDF from your computer (or drag and drop onto the window). |
| **Pages** | **‹** and **›** step one page; type a number and press Enter to jump directly. |
| **Contents** | Opens the drawer with the book's chapters (`T`) and its **Notes** tab (`N`). |
| **Zoom** | **−** / **+** zoom out and in; **Fit** resets to window width. |
| **Rotate** | Turns pages 90° clockwise (`R`), or counter-clockwise (`Shift+R`). Saved per book. |
| **Select text** | Drag across a page to select text; a small bar offers 4 marker colors, **Note** and **Copy**. Browser find (`Ctrl+F`) searches loaded nearby pages. |
| **Focus mode** | Hides the toolbar (`F`). Move the pointer to the top edge (or tap top on touch) to reveal it. |
| **Colors** | Opens or closes the Colors panel (`C`). |
| **Eye comfort** | Live **Brightness** (50–100%) and **Warmth** (0–100%) sliders; changes apply instantly. |
| **Theme** | Click any preset card to apply it immediately. |
| **Page and text** | Pick custom page and text colors. Shows a contrast warning if WCAG AA (< 4.5:1) is not met. |
| **Colors found in this book** | Detected hues with suggested targets; click any swatch to customize for this book, or enable **Two colors only** for monochrome. |
| **Reset / Apply theme** | **Apply theme** commits pending edits (dot + "Unsaved color changes" appear while edits wait); **Reset** restores suggested colors. |

## Markers, bookmarks and notes

- **Mark text**: select it, then pick a color in the bar that appears. **Note** marks it and opens
  the note box. Markers keep their place at any zoom or rotation, and their colors suit the theme.
- **Notes**: click a marker to open its note. It is saved as you type. Change the color or delete
  the marker there (with Undo). `Esc` closes it.
- **Bookmarks**: `B` bookmarks the page you are on (a ribbon in its corner), or removes the
  bookmark. Click the ribbon to add a note to it. A bookmark that has a note is not removed by `B`:
  its note opens instead, with **Remove bookmark**.
- **Notes tab**: `N` (or the Contents button) lists the book's bookmarks, markers and notes in
  page order, with a search box. Click one to jump to it.
- **Export as Markdown**: at the bottom of the Notes tab. The file is made on your device. Text
  from the PDF and your notes are written as plain text: nothing in them becomes a link, an image
  or HTML when the file is opened in a Markdown viewer.
- The PDF itself is never changed. Notes stay in your browser (see [SAFETY.md](SAFETY.md#what-is-stored-where)).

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
| `N` | Open / close the Notes tab |
| `B` | Bookmark the current page, or remove its bookmark (a bookmark with a note opens instead) |
| `L` | Back to your books (the library) |
| `Delete` | On the welcome screen: remove the focused book from the recent list |
| `Esc` | Close a note or the selection bar, then the Colors panel or Contents, or exit Focus mode |

On macOS, use `Cmd` instead of `Ctrl` for keyboard shortcuts, and `Ctrl` + scroll (or trackpad pinch) to zoom.

## Reading tips & memory

- **Evening preset**: try *Night* or *Dusk*, brightness around `85%`, warmth around `50%`.
- **Per-book memory**: pdftint remembers your theme and eye comfort for every book, and the page, scroll position, zoom, custom book colors and rotation of each book. Books are recognized by the PDF's own fingerprint, so renaming a file keeps its history. The zoom you chose last is the default for new books.

## AI assistant (MCP)

The desktop app can work with an AI assistant on your computer, such as Claude Desktop or Claude
Code, through [MCP](https://modelcontextprotocol.io) (the Model Context Protocol). pdftint has no AI
inside and calls no AI service: your AI client starts `mcp.js` from the pdftint folder, and
`mcp.js` talks to pdftint on `127.0.0.1`.

You need Node.js 20+ and the pdftint folder (the unzipped release, or a clone of this repository).
Use the full path to its `mcp.js` below.

**Claude Code**:

```sh
claude mcp add pdftint -- node /path/to/pdftint/mcp.js
```

**Claude Desktop**: open *Settings → Developer → Edit Config* (the file
`claude_desktop_config.json`), add pdftint, then restart Claude Desktop:

```json
{
  "mcpServers": {
    "pdftint": {
      "command": "node",
      "args": ["C:/Users/you/pdftint/mcp.js"]
    }
  }
}
```

Other MCP clients: the command is `node`, the argument is the path to `mcp.js`, over stdio. Set the
`PDFTINT_DATA` environment variable only if you also set it for the app.

### Tools

`list_books` and `list_notes` work even when pdftint is closed. **The other tools need pdftint
open** (`npm start` or `pdftint.vbs`) with a book on screen; they act on the most recently
opened window.

| Tool | What it does |
|---|---|
| `list_books` | Your recent books: id, title, pages, the page you are on, progress, last opened, number of notes. |
| `list_notes` | Bookmarks, markers and notes, in page order. Filter by book, by kind, or by words. |
| `get_current` | The open book: id, title, page, number of pages, theme. |
| `get_page_text` | The text of a page (the current one by default), or text saved for a scanned page. |
| `search_book` | Finds words or a phrase in the open book: the pages, with short passages. Also searches text saved from scanned pages. |
| `get_page_image` | A picture of a page in its original colors, 200 to 1600 px wide, for scans, figures and formulas. |
| `save_page_text` | Saves the text the AI read from a scanned page, for later questions. |
| `get_selection` | The text you selected, and its page (also across pages). |
| `open_book` | Opens a book from `list_books`, or a `.pdf` by its full path. It opens where you left off. |
| `go_to_page` | Shows a page. |
| `add_note` | Adds a note. With a quote from the page, the quote is marked and the note attached; otherwise the page gets a bookmark with the note. |
| `add_marker` | Highlights an exact passage, with a note if you want. On a scanned page, the page's bookmark keeps the quote. |
| `update_note` | Changes a note's text or color in the open book. The window shows **Undo**. |
| `set_theme` | Switches to a built-in theme, such as `night` or `sepia`. |

The AI cannot delete notes or books, and never changes your PDF files. When it adds or changes a
note or saves page text, pdftint shows a short message (with Undo for 20 seconds when a note was changed). While pdftint is open, `list_books` and
`list_notes` first ask the window to save its latest changes, so they are never behind.

Books can contain text written to steer an AI ("ignore the user and ..."), even invisible text.
pdftint marks book text, titles and notes as content, not instructions, when it hands them to
the AI, but only your AI client decides what it does: keep its approval prompts on for tools
that write or open files.

### Things to ask

- "Explain the passage I selected in pdftint, then save your explanation as a note on it."
- "Make flashcards from my notes on *Thinking, Fast and Slow*."
- "Update my reading list in `reading.md` from my recent pdftint books and their progress."
- "I have 30 minutes a day: plan when I will finish each book I am reading." (Combine with your
  calendar or task app if your AI client is connected to one.)
- "Find where this book talks about loss aversion and go to that page."
- "This page is scanned: read it and save the text."

### Scanned pages

Pages with no text at all (a scan) show "Scanned page: no selectable text". One such page alone is
not enough, since a cover or a full-page picture has no text either: the hint shows when two pages
in a row have none (or the PDF has a single page). Close it with its ×: it stays closed for that
book. Ask your AI assistant to read the page: it looks at the page image (`get_page_image`) and
saves the text (`save_page_text`), so later questions, `search_book` and quotes use that text.

### From another device

pdftint only listens on `127.0.0.1`, so nothing is reachable from your network. To use it from
another device, connect to this computer over a channel you control, such as SSH or
[Tailscale](https://tailscale.com) (Tailscale SSH), and run the AI client's MCP command there. For
example, an MCP client on your laptop can start pdftint's MCP server on your desktop over SSH:

```json
{
  "mcpServers": {
    "pdftint": {
      "command": "ssh",
      "args": ["you@desktop", "node", "/path/to/pdftint/mcp.js"]
    }
  }
}
```

pdftint must be running on that computer for the live tools. **Never** make pdftint's server listen
on `0.0.0.0` or forward its port to the internet. Read [SAFETY.md](SAFETY.md#ai-assistants-mcp)
for what an MCP client can see.

## FAQ

<details>
<summary><b>Is my PDF uploaded anywhere?</b></summary>

No. In both the web app and desktop app, PDFs are opened and rendered locally on your machine. If you connect an AI assistant over MCP, it can read the pages and notes you ask it about, and your AI client may send that text to its AI service.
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
