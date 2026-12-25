# Next releases

Ideas for the next versions, and what is already built.

The rule: keep pdftint simple. Every tool stays hidden until you need it: no new panels open by
default, and no more than one new toolbar button per release. Each piece keeps the invariants in
[AGENTS.md](../AGENTS.md).

Everything planned for 0.3 and 0.4 is built, with backup and restore in one file (0.4.0). What is left
is under [Later, maybe](#later-maybe).

## v0.3: Your reading, remembered and marked (built)

The plans for v0.3 and v0.4 were built together; the contract they follow is
[DESIGN-v0.3.md](DESIGN-v0.3.md).

### Recent books, back where you left off

Built:
- The welcome screen shows "Continue reading" and recent books as cards: a small image of the
  page you were on, title, page, progress and last opened date.
- A click reopens the book exactly as you left it (page and scroll, zoom, colors, rotation).
  Chromium keeps the file handle; other browsers ask to pick the file again.
- Remove a book from the list (never from disk), with Undo.
- Books are identified by the pdf.js fingerprint; positions saved by older versions move over.
- Zoom is saved per book. Images and handles live in IndexedDB.

Built since:
- A way back to the welcome screen while a book is open: the **Library** button and `L` (0.3.0).
- **Saved data belongs to the address**: when the app starts on another port, the welcome screen
  says where the books are saved, and an empty library no longer replaces `library.json` (0.4.0).

### Color markers and notes

Built: the selection bar with 4 colors, notes on markers, bookmarks (`B`), the Notes tab (`N`)
with search, Markdown export. Markers are stored in PDF space and survive zoom and rotation;
their colors follow the theme.

## AI assistant and MCP (built in v0.3 and v0.4)

### MCP server

Built: `mcp.js`, a zero-dependency MCP server over stdio. Offline tools read a copy of the library
the app keeps in `library.json`; live tools go through the desktop server's token-protected
`/api/` to the open window. Tools: `list_books`, `list_notes`, `get_current`, `get_page_text`,
`search_book`, `get_page_image`, `save_page_text`, `get_selection`, `open_book`, `go_to_page`,
`add_note`, `add_marker`, `update_note`, `set_theme`. Setup is in [USAGE.md](USAGE.md#ai-assistant-mcp), the trust model in
[SAFETY.md](SAFETY.md#ai-assistants-mcp).

What it is for (examples of what to ask an MCP client):
- **Explain the selection**: "Explain the passage I selected" (`get_selection`), then "save that
  as a note on it" (`add_note` with the quote).
- **Flashcards from notes**: `list_notes` for a book, then the AI writes question and answer
  cards, or adds them to a flashcard app it is also connected to.
- **Update a reading list**: `list_books` gives titles, progress and last opened dates to update a
  Markdown file, a Notion page or a spreadsheet.
- **Plan reading time in another app**: pages left from `list_books`, plus a calendar or task
  app connected to the same AI client: "plan 30 minutes a day until I finish".
- **Jump to a topic**: `search_book` finds where the book discusses something, then `go_to_page`.
- **Read scanned pages**: `get_page_image`, then `save_page_text`, so later questions use the text.

Built since (0.4.0):
- `search_book`, `add_marker` and `update_note`. The AI can change a note, but not delete one: that
  stays with the reader.
- Saved OCR text is searched, and quotes from it are kept in the page's bookmark (a scan has no text
  position to color).
- With two windows open, each one says which window the AI works with (the newest).

### AI assistant in the app

Not built, on purpose: no AI inside pdftint (it would need an API key, network calls and a
dependency). The assistant connects through MCP. A built-in chat (with your own API key) can come
later, if it is still needed.

## Later, maybe

- A library shelf with covers, To read, Reading and Done status, and search.
- Reading time, tags, search across all notes.
- An opt-in local OCR engine for scanned pages.
