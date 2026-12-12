# Security Policy

## Scope

`pdftint` opens PDFs locally in your browser (`dist/web`) or via a loopback-only Node.js server (`server.js` bound to `127.0.0.1`). See [docs/SAFETY.md](docs/SAFETY.md) for the full threat model and protections.

## Supported versions

Security fixes are applied to `main` and the latest tagged release.

## Reporting a vulnerability

If you find a security issue (such as a DNS-rebinding bypass, path traversal, or way for a PDF/web page to read local files), **do not open a public issue**.

Report it privately via GitHub:
https://github.com/mouabbi/pdftint/security/advisories/new

Please include steps to reproduce, affected version/commit, and impact. You will receive an initial response as soon as possible.
