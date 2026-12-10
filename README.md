# pdftint

**Read any PDF in the colors you like.** Dark mode, sepia or your own theme for any PDF, with
every color in the book (links, highlights, diagrams) remapped so it still makes sense.
Easier on the eyes for long reading sessions.

**[Try it in your browser →](https://mouabbi.github.io/pdftint/)** Nothing to install, and your
PDF never leaves your computer.

![pdftint showing a PDF in the Night theme, with the colors panel open](docs/screenshots/night-theme.png)

## Features

- **Themes for your eyes**: sepia, soft paper, night, nord, solarized and more, or pick any page
  and text color yourself.
- **Smart color remapping**: pdftint finds the colors used in the book (page, text, links,
  highlight boxes, diagrams) and suggests matching colors for your theme. Change any of them.
- **Two-color mode**: turn every color into text color for the calmest page.
- **Eye comfort sliders**: lower the brightness or add warmth (a night-light tint that cuts
  blue light) and see it change instantly.
- **Focus mode**: hide the toolbar and keep only the page. A thin bar shows how far you are.
- **Remembers your place** in every book, and your theme.
- **Private**: everything happens on your computer. No upload, no account, no tracking.

## Use it

### In the browser

Open **https://mouabbi.github.io/pdftint/**, then open a PDF or drop one on the page.

### As a desktop app

Requires [Node.js](https://nodejs.org) 20 or newer.

Download `pdftint-<version>.zip` from the [latest release](https://github.com/mouabbi/pdftint/releases/latest),
unzip it, then:

- **Windows**: double-click `pdftint.vbs` (or `pdftint.cmd` to see a console). Drop a PDF on it
  to open that PDF.
- **Any OS**: `node server.js --app` or `node server.js book.pdf --app`

On Windows it opens in its own Edge/Chrome window; on macOS and Linux it opens a tab in your
default browser. Either way pdftint stops when you close it.

### From source

```sh
git clone https://github.com/mouabbi/pdftint.git
cd pdftint
npm install
npm start                      # opens the app; choose a PDF with "Open PDF" or drag one in
node server.js book.pdf --app  # open a book directly
```

## Keyboard

| Key | Action |
|---|---|
| `Ctrl` `O` | Open a PDF |
| `←` `→` | Previous / next page |
| `Ctrl` `+` / `Ctrl` `−` / `Ctrl` `0` | Zoom in / out / fit to width (also `Ctrl` + mouse wheel) |
| `C` | Colors panel |
| `F` | Focus mode |
| `Esc` | Close the panel / leave focus mode |

## How it works

- Pages are drawn with [pdf.js](https://mozilla.github.io/pdf.js/), only the ones near the screen.
- Each drawn page is recolored pixel by pixel:
  - gray levels map from black → text color and white → page color;
  - colored pixels are grouped into 24 color groups (12 hues × light/dark). Each group goes to
    a color you choose, or to a suggested color that fits the theme
    (dark themes flip lightness and keep the hue).
- Color detection draws up to 16 sample pages small and counts their colors.
- The desktop app is a small local server (`server.js`, no dependencies) that only listens on
  `127.0.0.1`. The web version is the same app as static files.

## Contributing

Ideas, bug reports and pull requests are welcome. Adding a theme is a one-line change.
See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). pdf.js is © Mozilla, [Apache-2.0](https://github.com/mozilla/pdf.js/blob/master/LICENSE).
