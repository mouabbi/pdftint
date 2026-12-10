<p align="center">
  <img src="docs/logo.svg" alt="pdftint logo" width="112">
</p>

<h1 align="center">pdftint</h1>

<p align="center">
  <b>Read any PDF in colors that are easy on your eyes.</b><br>
  Dark mode, sepia or your own theme for any PDF, with links, highlights and diagrams remapped to match.
</p>

<p align="center">
  <a href="https://mouabbi.github.io/pdftint/"><img alt="Try the online demo" src="https://img.shields.io/badge/Try_the_online_demo-5b4636?style=for-the-badge&logoColor=f4ecd8"></a>
  &nbsp;
  <a href="https://github.com/mouabbi/pdftint/releases/latest"><img alt="Download the desktop app" src="https://img.shields.io/badge/Download-2b2a33?style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://github.com/mouabbi/pdftint/actions/workflows/ci.yml"><img alt="Tests" src="https://github.com/mouabbi/pdftint/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/mouabbi/pdftint/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/mouabbi/pdftint?color=5b4636"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/mouabbi/pdftint?color=5b4636"></a>
</p>

<p align="center">
  <a href="#-features">Features</a> ·
  <a href="#-get-pdftint">Get pdftint</a> ·
  <a href="#-user-manual">User manual</a> ·
  <a href="#-questions">Questions</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

<p align="center">
  <img src="docs/screenshots/hero.png" alt="pdftint showing a book chapter in the Night theme, with the colors panel open: the heading, highlight, link and chart colors are remapped to fit the dark page" width="900">
</p>

Most PDFs are made for paper: black text on a bright white page. On a screen, that white page
shines straight into your eyes, especially at night. **pdftint redraws every page in the colors
you choose.** Rather than just inverting the page, it finds the colors the document uses and gives
each one a matching color that stays readable on your theme.

## ✨ Features

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>🎨 12 reading themes</h3>
      From <i>Sepia</i> and <i>Soft paper</i> for the day to <i>Night</i>, <i>Nord</i> and
      <i>Solarized</i> for the evening. Or pick any page and text color you like.
    </td>
    <td width="33%" valign="top">
      <h3>🔗 Smart color remapping</h3>
      Headings, links, highlights and charts keep their meaning on light and dark themes.
      You can change any of them.
    </td>
    <td width="33%" valign="top">
      <h3>🌙 Eye comfort</h3>
      Lower the brightness and add warmth, a night-light tint that cuts blue light.
      Changes show instantly.
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <h3>📖 Focus mode</h3>
      Hide everything but the page. A thin bar shows how far you've read.
    </td>
    <td width="33%" valign="top">
      <h3>🔖 Remembers your place</h3>
      Open a book again and you're back on the page where you stopped, in your theme.
    </td>
    <td width="33%" valign="top">
      <h3>🔒 Private by design</h3>
      Your PDF never leaves your computer. No upload, no account, no tracking.
    </td>
  </tr>
</table>

### Why not just invert the colors?

Many readers have a "dark mode" that simply inverts the page. That works for black text, but it
turns every other color into its opposite: blue links become orange, a yellow highlight becomes
dark blue. pdftint does more:

| | Plain color inversion | pdftint |
|---|:---:|:---:|
| Dark page with light text | ✅ | ✅ |
| Links and headings keep their hue (blue stays blue) | ❌ | ✅ |
| Choose your own page and text colors | ❌ | ✅ |
| Change any color the book uses | ❌ | ✅ |
| Warm, dimmed view for the evening | ❌ | ✅ |
| Remembers your theme, and your page in each book | ❌ | ✅ |

<p align="center">
  <img src="docs/screenshots/eye-comfort.png" alt="pdftint in the Sepia theme with the eye comfort sliders set to 88% brightness and 55% warmth" width="900">
</p>

## 🚀 Get pdftint

### Online demo

**👉 https://mouabbi.github.io/pdftint/**

Nothing to install. Open the link, click **Open PDF** (or drag a PDF onto the page) and pick a
theme. The [user manual](#-user-manual) below explains every control. Your PDF is opened on your
own computer and is never uploaded.

### Desktop app

The desktop app runs on your computer and can open PDFs straight from your files.

1. Install [Node.js](https://nodejs.org) (the LTS version, 20 or newer) if you don't have it.
2. Download **`pdftint-<version>.zip`** (not the `-web` one) from the
   [latest release](https://github.com/mouabbi/pdftint/releases/latest), unzip it anywhere, and
   open the `pdftint-<version>` folder inside.
3. Start it:
   - **Windows**: double-click **`pdftint.vbs`**. To open a book directly, drag the PDF file onto
     `pdftint.vbs`. If nothing happens, check that Node.js is installed, then double-click
     `pdftint.cmd` instead: it shows a console window with the error.
   - **macOS and Linux**: open Terminal, type `cd ` (with a space), drag the `pdftint-<version>`
     folder into the Terminal window and press Enter. Then run `node server.js --app`, or
     `node server.js "path/to/book.pdf" --app` to open a book directly. Leave Terminal open while
     you read.

On Windows, pdftint opens in its own window, like any other program. On macOS and Linux it opens
in a new browser tab. When you close that window or tab, pdftint stops by itself a few seconds later.

### From source

```sh
git clone https://github.com/mouabbi/pdftint.git
cd pdftint
npm install
npm start                        # start the app, then open a PDF
node server.js book.pdf --app    # or open a book directly
```

## 📘 User manual

<p align="center">
  <img src="docs/screenshots/start.png" alt="The pdftint start screen with an Open PDF button and the keyboard shortcuts" width="900">
</p>

| Control | What it does |
|---|---|
| **Open PDF** | Choose a PDF from your computer. |
| **Pages** | **‹** and **›** go back and forward one page. The box shows the current page: type a number and press Enter to jump there. |
| **Zoom** | **−** and **+** zoom out and in. **Fit** (it shows the zoom percentage once you zoom) fits the page to the window width, up to a comfortable reading size. |
| **Focus mode** | Hides the toolbar so only the page is left. |
| **Colors** | Opens and closes the colors panel. |
| **Eye comfort** | Brightness and warmth sliders. They change the view instantly. |
| **Theme** | Click a theme to apply it right away. |
| **Page and text** | Choose your own page color and text color. |
| **Colors found in this book** | Every color pdftint found in the document, and the color it becomes. |
| **Reset / Apply theme** | Apply theme makes your changes to page, text and book colors take effect. Reset goes back to the suggested book colors (click Apply theme after it). |

### Open a PDF

Use any of these:

- Click **Open PDF** (or press `Ctrl` `O`) and choose a file.
- Drag a PDF file from your folders and drop it anywhere on the pdftint window.
- **Desktop app only:** drop the PDF onto `pdftint.vbs`, or give its path in the terminal command.

pdftint shows the book straight away, in the *Sepia* theme the first time (or on the page where
you stopped, if you've read it before), and opens the **Colors** panel. Meanwhile it looks
through the book to find the colors it uses, which takes a second or two, and then lists them in
the panel.

### Pick a theme

In the **Colors** panel, in the **Theme** section, click a theme card. The
pages change immediately.

- **For daytime**: *Sepia*, *Soft paper*, *Mint*, *Sky* or *Rose*. A light page without the cold
  white glare.
- **For evening and night**: *Dusk*, *Night*, *Nord*, *Solarized*, *Forest* or *Amber*. Light text
  on a dark page.
- **Original** shows the PDF exactly as it was made.

### Fine-tune the colors (optional)

- **Page and text**: click the round swatch next to *Page* or *Text* to pick any color. The
  small square on the left shows the color the PDF used.
- **Colors found in this book**: each row is a color used in the document (for example *blue*
  for links, *light yellow* for highlights). The percentage shows how much of the book uses it. The
  round swatch on the right is the color it becomes: pdftint suggests one that fits your theme,
  and you can click it to choose your own. **↺** goes back to the suggestion.
- **Two colors only**: draws everything in shades between your text color and page color, for the
  calmest possible page. Highlights and colored charts lose their color, so use it for books
  where color doesn't matter, such as scanned books.

Then click **Apply theme** to see the result. If you close the panel without clicking Apply
theme, these changes are dropped. To go back to pdftint's suggested colors, click **Reset** and
then **Apply theme**. Reset also turns off *Two colors only*. To undo your own page or text
color, click a theme card.

### Rest your eyes

At the top of the panel, **Eye comfort** works on top of any theme and changes the view
instantly. You don't need to click Apply.

- **Brightness** (50–100%) dims the pages.
- **Warmth** (0–100%) adds a warm, night-light tint that reduces blue light.
- **Reset** (shown once you change something) goes back to normal.

> **A good evening setup:** the *Night* or *Dusk* theme, warmth around 50%, brightness around 85%.

### Read

- **Turn pages**: scroll, use the `←` `→` keys, or the **‹** **›** buttons.
- **Jump to a page**: type the number in the page box and press Enter.
- **Zoom**: **+** / **−**, `Ctrl` + mouse wheel, or `Ctrl` `+` / `Ctrl` `−`. Click **Fit** (or
  the zoom percentage), or press `Ctrl` `0`, to fit the page to the window width again.
- **Focus mode**: press `F` or click the focus button. The toolbar slides away. Move the mouse to
  the top edge of the window to bring it back for a moment. Press `F` or `Esc` to leave focus mode.
- The thin bar under the toolbar shows how far you are in the book.

### Pick up where you left off

pdftint remembers your theme, your colors, your eye comfort settings, your zoom, and the page you
were on in each book (matched by file name). Next time you open the same PDF, it goes back to
that page. All of this is saved on this computer only, never online. The online demo and the
desktop app each keep their own memory, and nothing follows you to another computer.

### Keyboard shortcuts

| Key | Action |
|---|---|
| `Ctrl` `O` | Open a PDF |
| `←` `→` | Previous / next page |
| `Ctrl` `+` / `Ctrl` `−` | Zoom in / out (also `Ctrl` + mouse wheel) |
| `Ctrl` `0` | Fit to window width |
| `C` | Open / close the colors panel |
| `F` | Focus mode |
| `Esc` | Close the colors panel, or leave focus mode |

On a Mac, use `Cmd` instead of `Ctrl` for the keys above. To zoom with the mouse, hold `Ctrl`
(not `Cmd`) while you scroll, or pinch on the trackpad.

## ❓ Questions

<details>
<summary><b>Is my PDF uploaded anywhere?</b></summary>

No. In both the online demo and the desktop app, the PDF is opened and drawn on your own
computer. It is never sent over the internet.
</details>

<details>
<summary><b>Does pdftint change my PDF file?</b></summary>

No. It only changes how the pages look on screen. The file stays exactly as it was.
</details>

<details>
<summary><b>Why do some colors look different from what I expected?</b></summary>

pdftint suggests a color for each color it finds, to keep it readable on your theme. If you
prefer another one, change it under *Colors found in this book* and click **Apply theme**.
</details>

<details>
<summary><b>Which browsers work?</b></summary>

pdftint is tested in Microsoft Edge, which uses the same engine as Google Chrome. It should work
in any up-to-date browser.
</details>

<details>
<summary><b>Is it free?</b></summary>

Yes. pdftint is free and open source under the MIT license.
</details>

## ⚙️ How it works

- Pages are drawn with [pdf.js](https://mozilla.github.io/pdf.js/), only the ones near the screen.
- Each drawn page is recolored pixel by pixel. Grays map from black → your text color and
  white → your page color. Colored pixels are sorted into 24 color groups (12 hues × light/dark),
  and each group is moved to its target color. Dark themes flip lightness but keep the hue.
- To find a book's colors, pdftint draws up to 16 sample pages in small size and counts them.
- The desktop app is a tiny local server (`server.js`, no dependencies) that only answers your own
  computer (`127.0.0.1`). The online demo is the same app as static files.

## 🤝 Contributing

Ideas, bug reports and pull requests are welcome. Adding a theme is a one-line change.
See [CONTRIBUTING.md](CONTRIBUTING.md).

If pdftint makes reading easier on your eyes, a ⭐ on GitHub helps other people find it.

## 📄 License

[MIT](LICENSE). pdf.js is © Mozilla, [Apache-2.0](https://github.com/mozilla/pdf.js/blob/master/LICENSE).
