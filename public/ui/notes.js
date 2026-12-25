// The open book's notes: markers (colored text), bookmarks and the reader's notes on them
// (docs/DESIGN-v0.3.md §3). They are read once when a book opens, kept in memory, and written
// to the IndexedDB "notes" store as they change (note text: 500 ms after typing stops).
// Drawing them is ui/marks.js, the Notes tab ui/notelist.js, the selection bar ui/selection.js.
//
// API (also for the desktop bridge / MCP tools):
//   listNotes({ query? })                 the open book's notes in page order (copies)
//   getNote(id)                           one note (a copy), or null
//   addNote({ page, note, quote?, color? }) a marker on `quote` if it is found on the page,
//                                         else a bookmark with the note. Resolves with the record.
//   addMarker({ page, quote, note?, color? }) a marker on `quote`, or null if it is not there
//   addBookmark({ page, note? })          the page's bookmark (one per page; a new note is added
//                                         to an existing bookmark's note)
//   toggleBookmark(page?)                 add or remove the bookmark of a page (default: the
//                                         current one). Resolves { added, note }; a bookmark
//                                         with a note is kept: { added: false, kept: true, note }.
//   createNote(fields)                    a note from { kind, page, color, rects, text, note }
//   updateNote(id, patch, { delay? })     change note / color; delay > 0 debounces the write
//   changeNote(id, patch)                 the same, now; resolves with the stored record, or null
//   notesReady()                          resolves once the open book's notes are loaded
//   addQuote({ page, quote, note?, color? }) a marker on the quote; on a scanned page whose saved
//                                         text has it, a bookmark that holds the quote; else null
//   removeNote(id) / restoreNote(record)  delete (resolves with the record, for Undo) / put back
//   flushNotes()                          write pending changes now
//
// Event, on window: "pdftint:notes", detail { book, change: "load" | "add" | "update" |
// "remove", id?, page? }, after every change is stored (and when a book's notes are loaded or
// dropped). Push the mirror from it.

import * as db from "../store/db.js";
import { state } from "../state.js";
import { sanitizeNote, sortNotes, filterNotes, cleanQuote, COLORS, MAX_NOTE } from "../core/notes.js";
import { findQuote } from "../core/geometry.js";
import { findAll } from "../core/search.js";
import { joinText } from "../core/assistant.js";
import { currentPage } from "../viewer/pages.js";

let book = ""; // the id of the book whose notes are in memory
let notes = new Map(); // id -> record
const pending = new Map(); // id -> timer of a debounced write

const emit = (detail) => window.dispatchEvent(new CustomEvent("pdftint:notes", { detail: { book, ...detail } }));
const copy = (n) => (n ? structuredClone(n) : null);

const uuid = () => crypto.randomUUID?.() ??
  [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function load(id) {
  book = id;
  notes = new Map();
  const list = await db.byIndex("notes", "book", id);
  if (book !== id) return; // another book opened meanwhile
  for (const raw of list) {
    const n = sanitizeNote(raw);
    if (n && !notes.has(n.id)) notes.set(n.id, n);
  }
  emit({ change: "load" });
}

let loading = Promise.resolve();
export const notesReady = () => loading;
window.addEventListener("pdftint:bookopen", (e) => { if (e.detail?.book?.id) loading = load(e.detail.book.id); });
window.addEventListener("pdftint:bookclose", () => {
  flushNotes();
  book = "";
  notes = new Map();
  emit({ change: "load" });
});
// Closing or hiding the window: typed notes are written now, not after the pause.
window.addEventListener("pagehide", () => flushNotes());
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushNotes(); });

// ---- reading

export const listNotes = ({ query } = {}) => sortNotes(filterNotes([...notes.values()], query)).map(copy);
export const getNote = (id) => copy(notes.get(id));
export const noteCount = () => notes.size;
// The notes of one page, for drawing: the records themselves (do not change them).
export const notesOnPage = (page) => [...notes.values()].filter((n) => n.page === page);

// ---- writing

async function write(n) {
  const ok = await db.put("notes", n);
  emit({ change: "update", id: n.id, page: n.page });
  return ok;
}

const validPage = (page) => Number.isInteger(page) && page >= 1 && (!state.doc || page <= state.doc.numPages);

// A new note in the open book. fields: { kind, page, color?, rects?, text?, note? }.
// Resolves with a copy of the stored record, or null if there is no book or it is invalid.
export async function createNote(fields) {
  if (!book || !validPage(fields?.page)) return null;
  const now = Date.now();
  const n = sanitizeNote({ ...fields, id: uuid(), book, created: now, updated: now });
  if (!n) return null;
  notes.set(n.id, n);
  await db.put("notes", n);
  emit({ change: "add", id: n.id, page: n.page });
  return copy(n);
}

// patch: { note?, color? }. delay: ms to wait for more changes before writing (typing).
export function updateNote(id, patch, { delay = 0 } = {}) {
  const old = notes.get(id);
  if (!old) return false;
  const n = sanitizeNote({ ...old, ...pick(patch), updated: Date.now() });
  if (!n) return false;
  notes.set(id, n);
  clearTimeout(pending.get(id));
  if (delay > 0) pending.set(id, setTimeout(() => { pending.delete(id); if (notes.get(id) === n) write(n); }, delay));
  else { pending.delete(id); write(n); }
  return true;
}

// For the AI's update_note: the change is stored when this resolves (null: it could not be).
export async function changeNote(id, patch) {
  const old = notes.get(id);
  const n = old && sanitizeNote({ ...old, ...pick(patch), updated: Date.now() });
  if (!n) return null;
  clearTimeout(pending.get(id));
  pending.delete(id);
  notes.set(id, n);
  if (await write(n)) return copy(n);
  if (notes.get(id) === n) notes.set(id, old);
  return null;
}

const pick = (p) => {
  const out = {};
  if (typeof p?.note === "string") out.note = p.note;
  if (Number.isInteger(p?.color)) out.color = p.color;
  return out;
};

export function flushNotes() {
  for (const [id, timer] of pending) {
    clearTimeout(timer);
    const n = notes.get(id);
    if (n) write(n);
  }
  pending.clear();
}

// Delete a note. Resolves with the deleted record (for Undo), or null.
export async function removeNote(id) {
  const n = notes.get(id);
  if (!n) return null;
  clearTimeout(pending.get(id));
  pending.delete(id);
  notes.delete(id);
  await db.del("notes", id);
  emit({ change: "remove", id, page: n.page });
  return copy(n);
}

// Put a deleted note back (Undo). It is stored even if another book was opened since.
export async function restoreNote(rec) {
  const n = sanitizeNote(rec);
  if (!n) return false;
  if (n.book === book) notes.set(n.id, n);
  await db.put("notes", n);
  window.dispatchEvent(new CustomEvent("pdftint:notes", { detail: { book: n.book, change: "add", id: n.id, page: n.page } }));
  return true;
}

// ---- bookmarks

const bookmarkOf = (page) => [...notes.values()].find((n) => n.kind === "bookmark" && n.page === page);

// The bookmark of a page, made if needed. A note given for a page already bookmarked is added
// under the existing note, so nothing the reader wrote is lost.
export async function addBookmark({ page, note = "" } = {}) {
  if (!book || !validPage(page)) return null;
  const text = typeof note === "string" ? note.trim().slice(0, MAX_NOTE) : "";
  const old = bookmarkOf(page);
  if (!old) return createNote({ kind: "bookmark", page, note: text });
  if (text) updateNote(old.id, { note: old.note.trim() ? old.note.trimEnd() + "\n\n" + text : text });
  return getNote(old.id);
}

// B: bookmark the page, or take its bookmark away. Resolves { added, note } (note: the
// bookmark made, or the one removed, for Undo), or null without a book. A bookmark with a
// written note (the reader's or the AI's) is not taken away by one key: { kept: true, note }.
export async function toggleBookmark(page = currentPage()) {
  if (!book || !validPage(page)) return null;
  const old = bookmarkOf(page);
  if (old?.note.trim()) return { added: false, kept: true, note: copy(old) };
  if (old) return { added: false, note: await removeNote(old.id) };
  return { added: true, note: await createNote({ kind: "bookmark", page }) };
}

// ---- markers from text (the AI assistant's add_note, or any caller without a selection)

// A marker on `quote` (found in the page's text, ignoring case, spaces and ligatures), or null
// if the page has no such text.
export async function addMarker({ page, quote, note = "", color = 0 } = {}) {
  const doc = state.doc;
  const text = cleanQuote(quote);
  if (!book || !doc || !validPage(page) || !text) return null;
  const content = await doc.getPage(page).then((p) => p.getTextContent(), () => null);
  if (doc !== state.doc || !content) return null;
  const found = findQuote(content.items, text, { measure: measurer(content.styles) });
  if (!found) return null;
  const c = Number.isInteger(color) ? Math.min(COLORS - 1, Math.max(0, color)) : 0;
  // The page's own words are kept, not the caller's spelling of them.
  return createNote({ kind: "marker", page, rects: found.rects, text: found.text || text, color: c, note: typeof note === "string" ? note : "" });
}

// Text widths in the item's font family, so a marker starts and ends on the right letters.
let measureCtx = null;
function measurer(styles) {
  measureCtx ??= document.createElement("canvas").getContext("2d");
  if (!measureCtx) return undefined;
  return (item, str) => {
    measureCtx.font = `100px ${styles?.[item.fontName]?.fontFamily || "sans-serif"}`;
    return measureCtx.measureText(str).width;
  };
}

// The text an AI read from a scanned page (save_page_text), or "" when the page has its own
// text or none was saved.
export async function scanText(page) {
  const doc = state.doc, id = state.bookId;
  if (!doc || !validPage(page)) return "";
  const saved = await db.get("pagetext", [id, page]);
  if (typeof saved?.text !== "string" || !saved.text) return "";
  const content = await doc.getPage(page).then((p) => p.getTextContent(), () => null);
  return doc === state.doc && content && !joinText(content.items) ? saved.text : "";
}

// A quote on its page. A scan has no text to color, only what was read from its image: there
// the page's bookmark keeps the quote, above the note.
export async function addQuote({ page, quote, note = "", color } = {}) {
  const m = await addMarker({ page, quote, note, color });
  if (m) return m;
  const opened = book;
  const text = await scanText(page);
  const [hit] = findAll(text, cleanQuote(quote), 1);
  if (!hit || opened !== book) return null;
  const words = `“${cleanQuote(text.slice(hit.start, hit.end))}”`;
  return addBookmark({ page, note: note.trim() ? `${words}\n${note.trim()}` : words });
}

// The MCP add_note tool: the quote when it is on the page, else a bookmark with the note.
export async function addNote({ page, note = "", quote, color } = {}) {
  if (quote) {
    const m = await addQuote({ page, quote, note, color });
    if (m) return m;
  }
  return addBookmark({ page, note });
}
