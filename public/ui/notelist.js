// The Notes tab of the drawer: the open book's bookmarks, markers and notes in page order, a
// search box, and "Export as Markdown". It is drawn only while the tab shows; otherwise only
// the count on the tab is kept up to date.

import { $, state } from "../state.js";
import { notesMarkdown, exportName, snippet } from "../core/notes.js";
import { bookTitle } from "../core/library.js";
import { listNotes, noteCount } from "./notes.js";
import { showNote } from "./marks.js";
import { isNotesOpen, closeIfNarrow } from "./outline.js";

const list = $("#notesList");
const search = $("#notesSearch");
const empty = $("#notesEmpty");
const noMatch = $("#notesNoMatch");
const exportBtn = $("#exportNotes");
const count = $("#notesCount");

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// One entry: a button that jumps to the note and opens it.
function item(n) {
  const li = el("li");
  const b = el("button", "note-item");
  b.dataset.id = n.id;
  const icon = el("span", n.kind === "bookmark" ? "note-icon bm" : `note-icon c${n.color}`);
  icon.setAttribute("aria-hidden", "true");
  const body = el("span", "note-body");
  if (n.kind === "bookmark") body.append(el("span", "note-kind", "Bookmark"));
  else body.append(el("span", "note-quote", snippet(n.text, 160)));
  if (n.note.trim()) body.append(el("span", "note-text", snippet(n.note, 200)));
  b.append(icon, body);
  // Keyboard (detail 0): the cursor goes into the note, to read or edit it.
  b.onclick = (e) => {
    closeIfNarrow();
    showNote(n.id, { focus: e.detail === 0, from: b });
  };
  li.append(b);
  return li;
}

function render() {
  const all = noteCount();
  count.textContent = all ? String(all) : "";
  exportBtn.disabled = !all;
  if (!isNotesOpen()) return;
  const query = search.value.trim();
  const notes = listNotes({ query });
  // The keyboard stays where it was: on the same note, or where a deleted one was.
  const had = list.contains(document.activeElement) ? document.activeElement.closest(".note-item") : null;
  const hadAt = had ? [...list.querySelectorAll(".note-item")].indexOf(had) : -1;
  const frag = document.createDocumentFragment();
  let page = 0, group = null;
  for (const n of notes) {
    if (n.page !== page) {
      page = n.page;
      const li = el("li", "note-page");
      li.append(el("h3", null, "Page " + page), (group = el("ul")));
      frag.append(li);
    }
    group.append(item(n));
  }
  list.replaceChildren(frag);
  if (had) {
    const items = [...list.querySelectorAll(".note-item")];
    const same = items.find((b) => b.dataset.id === had.dataset.id);
    (same || items[Math.min(hadAt, items.length - 1)] || (all ? search : $("#closeOutline"))).focus({ preventScroll: true });
  }
  empty.hidden = all > 0;
  noMatch.hidden = !all || notes.length > 0;
  search.parentElement.hidden = !all;
}

// Notes change often while typing: redraw at most every 150 ms.
let timer = 0;
const later = () => { clearTimeout(timer); timer = setTimeout(render, 150); };

window.addEventListener("pdftint:notes", later);
window.addEventListener("pdftint:drawertab", (e) => { if (e.detail?.tab === "notes") render(); });
search.addEventListener("input", later);
search.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && search.value) { e.stopPropagation(); search.value = ""; render(); }
});

// A Markdown file of the notes, made here and downloaded: nothing leaves the device.
exportBtn.onclick = () => {
  const notes = listNotes();
  if (!notes.length || !state.book) return;
  const title = bookTitle(state.book.name);
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const url = URL.createObjectURL(new Blob([notesMarkdown(title, notes, { date })], { type: "text/markdown;charset=utf-8" }));
  const a = el("a");
  a.href = url;
  a.download = exportName(title);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
