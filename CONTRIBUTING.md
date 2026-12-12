# Contributing to pdftint

Thanks for helping! **pdftint** is intentionally small and simple: plain ES modules, no framework, no bundler, and zero runtime dependencies on the server. You can read the whole codebase in an afternoon.

## Quick start

You need [Node.js](https://nodejs.org) 20 or newer.

```sh
git clone https://github.com/mouabbi/pdftint.git
cd pdftint
npm install
npm start                                   # opens the desktop app
node server.js test/fixtures/sample.pdf     # opens the sample PDF in your browser
```

Edit files in `public/` and reload the page — there is nothing to compile during development.

Before opening a pull request, run the verification checks:

```sh
npm run check     # syntax-checks all JS files, validates JSON, checks required repo docs
npm test          # runs the full Node test suite (node --test)
npm run build     # builds dist/web and dist/pdftint-<version>
```

There is also a browser smoke test, which CI runs as its own job. It opens the sample book
in headless Chromium, switches to the Night theme and checks that the page renders, gets
recolored and has selectable text, with no console errors:

```sh
npx playwright install chromium   # once
npm run e2e                       # or: PDFTINT_E2E_CHANNEL=chrome npm run e2e (uses your installed Chrome)
```

## Project layout

```
server.js            tiny local server (zero dependencies): serves the app and pdf.js
find-browser.js      finds Edge / Chrome / Brave / Chromium for --app windows (Windows, macOS, Linux)
public/
  index.html         app shell and Colors panel markup
  style.css          themeable CSS using --bg / --fg / --tint variables
  app.js             entry point wiring viewer, panel, files, and keyboard
  state.js           shared state + sanitized localStorage persistence (global settings, per-book colors)
  themes.json        built-in theme presets
  core/              pure color math (no DOM; unit tested in test/core.test.js)
    color.js         hex / HSL / luma / WCAG contrast helpers
    palette.js       settings -> lookup tables and settings sanitization
    recolor.js       per-pixel recoloring loop
    detect.js        color clustering across sample pages
  viewer/            pdf.js integration, lazy page stack, text layer, rotation, color sampling
    recolor.js       runs the recolor loop in a Web Worker (recolor-worker.js), or inline as a fallback
  ui/                Colors panel, eye comfort sliders, toolbar, contents, focus mode, files, keys
scripts/
  build.js           builds dist/web and dist/pdftint-<version>
  check.js           static syntax, JSON, and repository hygiene checks
  make-sample-pdf.js regenerates test/fixtures/sample.pdf
test/                Node built-in test runner tests (core, themes, browser, server, build)
e2e/smoke.js         headless browser smoke test (Playwright, dev only: npm run e2e)
```

## Easy first contribution: add a theme

Add an entry to [`public/themes.json`](public/themes.json):

```json
{ "id": "my-theme", "name": "My theme", "page": "#1e1e2e", "text": "#cdd6f4" }
```

`npm test` automatically verifies that:
- `id` is unique and uses lowercase letters, digits, and dashes (not `"custom"`),
- `page` and `text` are valid `#rrggbb` hex colors,
- text is readable on the page (brightness difference ≥ 100 **and** WCAG 2.1 contrast ≥ 4.5:1).

Please attach a screenshot of your theme in action to your pull request.

## Pull request workflow

1. Fork the repository and create a topic branch from `main`.
2. Keep each pull request focused on a single change.
3. Add or update tests in `test/` when changing behavior (especially in `public/core/` or `server.js`).
4. Keep paths relative so the static web build works from a subfolder (e.g. `/pdftint/` on GitHub Pages).
5. Avoid adding runtime dependencies without discussing it in an issue first. (Playwright is a
   dev dependency for the smoke test only: it is never shipped.)
6. Verify `npm run check && npm test && npm run build` all pass locally (CI runs these on Linux, Windows, and macOS).

## Community & security

- Please follow our [Code of Conduct](CODE_OF_CONDUCT.md).
- Report security issues privately as described in [SECURITY.md](SECURITY.md).

## Releasing (maintainers)

1. Bump `"version"` in `package.json` and add a matching section in `CHANGELOG.md`.
2. Commit and push with a matching tag:
   ```sh
   git tag v0.2.0 && git push origin main v0.2.0
   ```
3. The **Release** workflow runs checks and tests, builds both archives, and publishes the GitHub Release; the **Web version** workflow deploys `main` to GitHub Pages.
