# Safety & Privacy Model

pdftint is designed to read documents privately on your own machine with minimal attack surface.

## Local-only guarantees

- **No uploads or telemetry**: PDFs are parsed and rendered in the browser by `pdf.js`. There are no accounts, analytics, or external API calls.
- **Read-only on your files**: Original PDF files are never modified.
- **No server runtime dependencies**: `server.js` and `find-browser.js` use only Node.js built-in modules (`node:http`, `node:fs`, `node:path`, `node:child_process`).

## Desktop server (`server.js`) protections

When running locally with Node.js:

1. **Loopback binding only**: The HTTP server binds exclusively to `127.0.0.1` (never `0.0.0.0`), so other machines on your network cannot connect.
2. **DNS-rebinding defense (`fromUs()`)**: Every request must carry a `Host` matching `127.0.0.1:<port>` or `localhost:<port>`, and any `Origin` header must match `http://127.0.0.1:<port>` or `http://localhost:<port>`. External websites cannot fetch `/book` or `/book-info`.
3. **Path containment (`inside()`)**: File paths under `public/` and `node_modules/pdfjs-dist/` are normalized and verified to remain inside their base directory; `..` traversal and null bytes (`\0`) are rejected (`403`/`400`).
4. **Strict HTTP methods & headers**: Only `GET` and `HEAD` are accepted (`405 Method Not Allowed` otherwise). Responses set `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`.
5. **Safe subprocess launch**: Chromium `--app` launches and macOS/Linux fallback openers (`open`, `xdg-open`) use `child_process.spawn` with argument arrays rather than shell string interpolation.
6. **Stream cleanup**: File read streams destroy themselves on client disconnect and handle read errors cleanly.

## Browser storage & uninstall

- **Stored data**: pdftint stores preferences and per-book state in browser `localStorage` under keys starting with `pdftint.` (`pdftint.settings`, `pdftint.pos.<book>`, `pdftint.book.<book>`).
- **Clearing data**: Clear site data for `https://mouabbi.github.io/pdftint/` (web app) or `http://127.0.0.1` (desktop app) in your browser settings.
- **Uninstalling desktop app**: Delete the unzipped `pdftint-<version>` folder. Nothing is written to system directories or the registry.

## Reporting vulnerabilities

If you find a security issue, please report it privately rather than opening a public issue. See [SECURITY.md](../SECURITY.md).
