# Contributing to pdftint

Thanks for contributing! `pdftint` is intentionally small: plain ES modules, no framework, no bundler, and zero runtime dependencies on the server.

## Setup & commands

Requires [Node.js 20+](https://nodejs.org).

```sh
git clone https://github.com/mouabbi/pdftint.git
cd pdftint
npm install
npm start          # Launch local app (or: node server.js test/fixtures/sample.pdf)
npm run check      # Static JS syntax, JSON, LF line endings, and Markdown link checks
npm test           # Run Node test suite (node --test)
npm run build      # Build dist/web and dist/pdftint-<version>
npm run e2e        # Run Playwright browser smoke test (optional local browser check)
```

## Easy first contribution: add a theme

Add one entry to [`public/themes.json`](public/themes.json):

```json
{ "id": "my-theme", "name": "My theme", "page": "#1e1e2e", "text": "#cdd6f4" }
```

`npm test` verifies unique `[a-z0-9-]+` ids, valid `#rrggbb` colors, brightness difference >= 100, and WCAG 2.1 contrast >= 4.5:1. Attach a screenshot to your PR.

## Critical rules

- Read [AGENTS.md](AGENTS.md) before making larger changes.
- Keep `public/` relative-path only (no leading `/`) so the static web build works from `/pdftint/`.
- Keep `public/core/` pure and DOM-free, and keep `server.js` localhost-only with zero runtime dependencies.
- Update [CHANGELOG.md](CHANGELOG.md) under `## [Unreleased]` for user-facing changes.

## Pull request checklist

- [ ] Focused on one clear change with tests added/updated in `test/` if behavior changed.
- [ ] `npm run check && npm test && npm run build` pass locally.
- [ ] Screenshot attached if the UI or themes changed.
- [ ] Follows our [Code of Conduct](CODE_OF_CONDUCT.md) and [SECURITY.md](SECURITY.md) guidelines.
