# Contributing to pdftint

Thanks for helping! pdftint is small on purpose: plain JavaScript, no framework, no build step.
You can read the whole code in an afternoon.

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```sh
git clone https://github.com/mouabbi/pdftint.git
cd pdftint
npm install
npm start                                   # opens the app (own window on Windows, a tab elsewhere)
node server.js test/fixtures/sample.pdf     # opens a sample PDF in your browser
npm test                                    # runs all tests
```

Edit files in `public/` and reload the page: there is nothing to compile.

## Where things are

```
server.js            tiny local server (no dependencies): serves the app and pdf.js
public/
  index.html, style.css
  app.js             starts the app and wires the parts together
  state.js           shared state, saved settings
  themes.json        the theme presets
  core/              pure color logic, no DOM: tested in test/core.test.js
    color.js           hex / hsl / brightness helpers
    palette.js         settings -> lookup tables for the recolor loop
    recolor.js         the per-pixel recolor loop
    detect.js          finding a book's colors from sample pages
  viewer/            pdf.js setup, page rendering, color sampling
  ui/                colors panel, toolbar, opening files, keyboard
test/                Node's built-in test runner (node --test)
scripts/build.js     builds the release files into dist/
```

## Easy first contribution: a theme

Add an entry to [`public/themes.json`](public/themes.json):

```json
{ "id": "my-theme", "name": "My theme", "page": "#1e1e2e", "text": "#cdd6f4" }
```

`npm test` checks that the id is unique, the colors are valid, and the text is readable on the page.
Please add a screenshot to your pull request.

## Pull requests

- Keep each pull request to one change, and say how you checked it.
- `npm test` must pass (it also runs on GitHub for every pull request).
- For changes to `public/core/`, add or update a test in `test/core.test.js`.
- Keep the app working from a subfolder (the online demo runs at `/pdftint/`): use relative paths only.
- No new runtime dependencies without discussing it in an issue first.

## Releasing (maintainers)

1. Update the version in `package.json` and add a section to `CHANGELOG.md`.
2. Commit, then tag and push: `git tag v0.2.0 && git push origin main v0.2.0`.
3. The **Release** workflow tests, builds and publishes the release with its downloads.
   The **Web version** workflow deploys `main` to GitHub Pages (the online demo).
