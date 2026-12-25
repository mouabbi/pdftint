// pdftint: read any PDF in the colors you like.
//
// This file starts the app and wires the parts together:
//   core/    color math, palette, recolor loop, color detection, library rules, page geometry,
//            notes (pure, tested in test/)
//   store/   IndexedDB: the library of recent books, thumbnails, file handles, notes
//   viewer/  pdf.js setup, page rendering, thumbnails, sampling pages for colors
//   ui/      colors panel, eye comfort, toolbar, contents, focus mode, reading progress, opening
//            files, the welcome screen's library, toasts, keyboard, notes: markers, bookmarks, the
//            selection bar and the Notes tab (ui/notes.js holds the notes API), the scanned
//            page hint, the AI assistant's tools (ui/assistant.js, desktop app only)
//   book.js  opening and closing books: the API other parts (the desktop bridge) build on
//   bridge.js the desktop server's /api: live MCP tool calls, the library mirror, open by path

import { openPdf, openFile, persistNow, wentToLibrary } from "./book.js";
import { toast } from "./ui/toast.js";
import { applyTheme } from "./ui/theme.js";
import { initPanel } from "./ui/panel.js";
import { initComfort } from "./ui/comfort.js";
import { initToolbar } from "./ui/toolbar.js";
import { initFocus } from "./ui/focus.js";
import { initOutline } from "./ui/outline.js";
import { initProgress } from "./ui/progress.js";
import { initFiles } from "./ui/files.js";
import { initLibrary, setElsewhere } from "./ui/library.js";
import { initBackup } from "./ui/backup.js";
import { initKeys } from "./ui/keys.js";
import { initThumbs } from "./viewer/thumbs.js";
import { initBridge } from "./bridge.js";
import { initAssistant } from "./ui/assistant.js";
import "./ui/notelist.js"; // the Notes tab; markers, bookmarks and the selection bar come with ui/keys.js
import "./ui/scanned.js"; // the hint on pages without text

// For other modules: import these from the modules named below, not from app.js: app.js
// imports the other modules and waits at the top level, so importing it back makes a cycle.
export { openPdf, openFile, closeBook, currentBook, listBooks, getBook } from "./book.js";
export { reopen, setPathOpener } from "./ui/library.js";
export { listNotes, addNote, addMarker, addBookmark, toggleBookmark } from "./ui/notes.js";
export { currentSelection } from "./ui/selection.js";

const themes = await fetch("themes.json")
  .then((r) => r.json())
  .catch(() => [{ id: "original", name: "Original", page: "#ffffff", text: "#000000" }]);

initPanel(themes);
initOutline();
initComfort();
initToolbar();
initFocus();
initProgress();
initThumbs();
const pick = initFiles(openFile);
initKeys({ pick });
initLibrary({ open: openFile, pickFile: pick });
initBackup();
applyTheme();

// Hiding or closing the page: save the reading position and a fresh thumbnail now, not after
// the usual pause (the tab may be gone by then).
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") persistNow(); });
window.addEventListener("pagehide", persistNow);

// Another tab moved the browser storage to a newer pdftint: this tab can no longer save.
let staleShown = false;
window.addEventListener("pdftint:storagestale", () => {
  if (staleShown) return;
  staleShown = true;
  toast("pdftint was updated in another tab. Reload this tab to keep saving your place and notes.", {
    action: "Reload",
    onAction: () => location.reload(),
    ms: 10 * 60e3,
  });
});

// Local app only: the server can hand over a book from the command line, lets an AI assistant
// work with this window (MCP, through bridge.js), and stops when the window closes. It only
// listens on 127.0.0.1, so the web version doesn't even ask (no 404 in its console).
if (location.hostname === "127.0.0.1" || location.hostname === "localhost") {
  fetch("book-info", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      if (info?.app) new EventSource("alive");
      if (initBridge(info)) initAssistant({ themes });
      if (info?.library) setElsewhere(info.library);
      // After "Library" (L) a reload stays on the library instead of reopening the book.
      if (info?.name && !wentToLibrary()) {
        const url = info.v ? "book?v=" + encodeURIComponent(info.v) : "book"; // v: a new book busts the cache
        openPdf({ url }, info.name, { path: typeof info.path === "string" ? info.path : undefined });
      }
    })
    .catch(() => {});
}
