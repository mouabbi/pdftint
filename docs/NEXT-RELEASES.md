# Next releases

Ideas for the next two versions. Notes only: nothing here is built yet.

The rule: keep pdftint simple. Every tool stays hidden until you need it: no new panels open by
default, and no more than one new toolbar button per release. Each piece keeps the invariants in
[AGENTS.md](../AGENTS.md).

Version 0.2.0 (everything under `[Unreleased]` in the changelog) ships first.

## v0.3: Your reading, remembered and marked

### Recent books, back where you left off

- The welcome screen shows recent books as cards. Each card is a small image of **the page you
  were on when you left**, plus title, page, progress (%) and last opened date.
- Click a card: the book opens exactly as you left it (page and scroll position, zoom, colors,
  rotation). Opening other books in between changes nothing.
- Close the app and start it again: a "Continue reading" card brings back the last book, on the
  same page, in one click.
- Remove a book from the list (never from disk).

Notes for building it:
- Reopening needs the file itself. In Chromium (the desktop app uses Edge or Chrome) keep the
  file handle in IndexedDB; the browser may ask for permission once, after a click. Other
  browsers: clicking asks to pick the file again.
- Reading position, colors and rotation are already saved per book. Zoom is global today:
  save it per book too.
- Store page images and handles in IndexedDB, not localStorage (size limit).
- Identify books by the pdf.js fingerprint (`doc.fingerprints[0]`) instead of "file name and
  page count", so renaming a file keeps its history. Migrate existing keys.
- Saved data belongs to the address: if port 4173 is busy and the app starts on 4174, the list
  looks empty. Handle it, at least with a hint.

### Color markers and notes

- Select a word or phrase: a small popup offers 4 colors. Pick one to mark it.
- Click a marker: its note appears. No note yet: "Add note".
- Bookmark a page with a color badge (`B`).
- One "Notes" tab in the Contents drawer lists bookmarks, markers and notes; click to jump.
- Markers are stored as page plus rectangles in PDF coordinates (math in `core/`, unit tested),
  so they survive zoom and rotation. Their colors follow the theme, so they read well in Night
  mode too. The PDF itself is never modified.
- Export a book's markers and notes as Markdown.

## v0.4: AI assistant and MCP

### MCP server

A small MCP server so an AI assistant (for example Claude Desktop or Claude Code) can work with
everything in pdftint. Possible tools:

- `list_books`: recent books, progress, status.
- `open_book`, `go_to_page`.
- `get_page_text`, `get_selection`: what you are reading right now.
- `list_notes`, `add_note`, `add_marker`: read and write markers and notes.
- `set_theme`.

To decide before building it:
- **Where the data lives.** Today it lives in the browser (localStorage, IndexedDB), where an MCP
  server cannot read it. Either the desktop app keeps the library and notes in a local file
  through the server, or the MCP server talks to the open app window. Both touch `server.js`
  security (`GET`/`HEAD` only today), so read [SAFETY.md](SAFETY.md) first.
- **Dependencies.** The server has zero runtime dependencies. Keep MCP in its own file
  (`mcp.js`, stdio), and decide whether it may use the MCP SDK.
- Desktop app only: the web version has no server.

### AI assistant in the app

- Ask about the page or the selected text: explain, summarize, translate, define a word.
- Save an answer as a note on the marker.
- Simplest first step: no AI inside pdftint; the assistant connects through MCP. A built-in chat
  (with your own API key) can come later, if it is still needed.

## Later, maybe

- A library shelf with covers, To read, Reading and Done status, and search.
- Backup and restore of all pdftint data in one file.
- Reading time, tags, search across all notes.
