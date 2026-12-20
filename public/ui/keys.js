// Keyboard shortcuts and Ctrl+wheel zoom.

import { goTo, step, zoomBy, setZoom, rotate } from "../viewer/pages.js";
import { state } from "../state.js";
import { togglePanel, closePanel, isPanelOpen } from "./panel.js";
import { toggleFocus, setFocus, isFocus } from "./focus.js";
import { toggleOutline, toggleNotes, setOutline, isOutlineOpen } from "./outline.js";
import { toggleBookmark, restoreNote } from "./notes.js";
import { closeNote, showNote } from "./marks.js";
import { hideSelectionBar } from "./selection.js";
import { backToLibrary } from "./library.js";
import { toast, announce } from "./toast.js";

// B: bookmark the current page, or remove its bookmark (with Undo). A bookmark that carries a
// note is not removed by one key press: its note opens instead (it has "Remove bookmark").
// Adding needs no toast over the text: the ribbon on the page shows it (screen readers hear it).
async function bookmark() {
  const r = await toggleBookmark();
  if (!r?.note) return;
  if (r.kept) showNote(r.note.id, { focus: true });
  else if (r.added) announce(`Page ${r.note.page} bookmarked`);
  else toast(`Bookmark on page ${r.note.page} removed`, { action: "Undo", onAction: () => restoreNote(r.note) });
}

export function initKeys({ pick }) {
  window.addEventListener("keydown", (e) => {
    const isEl = e.target instanceof Element;
    // Only text boxes swallow shortcuts; sliders, checkboxes and color pickers don't.
    const typing = isEl && e.target.matches("input:not([type=range], [type=checkbox], [type=radio], [type=color], [type=button]), select, textarea, [contenteditable]");
    const slider = isEl && e.target.matches("input[type=range]"); // arrow keys move the slider, not the page
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "o") { e.preventDefault(); pick(); return; }
    if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); zoomBy(1.15); return; }
    if (mod && e.key === "-") { e.preventDefault(); zoomBy(1 / 1.15); return; }
    if (mod && e.key === "0") { e.preventDefault(); setZoom(null); return; }
    // Esc never types anything, so it works from inside the panel's inputs too.
    if (e.key === "Escape") {
      // The small popups first: they sit over everything else.
      if (closeNote({ restoreFocus: true }) || hideSelectionBar()) return;
      if (isPanelOpen()) closePanel();
      else if (isOutlineOpen()) setOutline(false);
      else if (isFocus()) setFocus(false);
      return;
    }
    if (typing || mod || e.altKey) return;
    if (e.key === "ArrowRight") { if (!slider) { e.preventDefault(); step(1); } }
    else if (e.key === "ArrowLeft") { if (!slider) { e.preventDefault(); step(-1); } }
    else if (e.key === "Home") { if (!slider && state.doc) { e.preventDefault(); goTo(1); } }
    else if (e.key === "End") { if (!slider && state.doc) { e.preventDefault(); goTo(state.doc.numPages); } }
    else if (e.key.toLowerCase() === "c") togglePanel();
    else if (e.key.toLowerCase() === "f") toggleFocus();
    else if (e.key.toLowerCase() === "r") rotate(e.shiftKey ? -90 : 90);
    else if (e.key.toLowerCase() === "t") toggleOutline();
    else if (e.key.toLowerCase() === "n") toggleNotes();
    else if (e.key.toLowerCase() === "b") { if (state.doc) bookmark(); }
    else if (e.key.toLowerCase() === "l") { if (state.doc) { e.preventDefault(); backToLibrary(); } }
  });

  window.addEventListener("wheel", (e) => {
    if (e.ctrlKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1); }
  }, { passive: false });
}
