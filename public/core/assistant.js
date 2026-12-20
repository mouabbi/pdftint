// Pure helpers for the AI assistant's live tools (ui/assistant.js, docs/DESIGN-v0.3.md §6):
// turning a page's text items into plain text, checking tool arguments, and the library
// snapshot mirrored to the desktop app's data folder. No DOM, no storage: tested in
// test/assistant.test.js.

export const MAX_PAGE_TEXT = 200 * 1024; // bytes of OCR text saved for one page
export const MIRROR_MAX_BYTES = 4 * 1024 * 1024 - 64 * 1024; // the server takes 4 MiB: stay under it
export const MIRROR_MAX_BOOKS = 1000;
export const MIRROR_MAX_NOTES = 100000;

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const bytes = (s) => new TextEncoder().encode(s).length;

// pdf.js getTextContent() items → the page's text: items in order, a line break where pdf.js
// saw one (hasEOL), trailing spaces trimmed, at most one blank line in a row.
export function joinText(items) {
  let out = "";
  for (const it of Array.isArray(items) ? items : []) {
    if (typeof it?.str !== "string") continue; // marked-content markers carry no text
    out += it.str;
    if (it.hasEOL) out += "\n";
  }
  return out
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0]+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---- tool arguments: the AI's input is checked again here, whatever mcp.js already did.
// Each throws an Error whose message goes back to the AI.

export function onlyKeys(args, keys) {
  if (!isObject(args)) throw new Error("Arguments must be an object.");
  for (const k of Object.keys(args)) if (!keys.includes(k)) throw new Error(`Unknown argument "${k}".`);
  return args;
}

// An integer argument from min to max. Without fallback it is required.
export function intArg(args, key, { min = 1, max = Infinity, fallback } = {}) {
  const v = args[key];
  if (v === undefined) {
    if (fallback === undefined) throw new Error(`"${key}" is required.`);
    return fallback;
  }
  if (!Number.isInteger(v)) throw new Error(`"${key}" must be an integer.`);
  if (v < min || v > max) throw new Error(`"${key}" must be from ${min} to ${max}.`);
  return v;
}

export function strArg(args, key, { max = Infinity, required = false, empty = true } = {}) {
  const v = args[key];
  if (v === undefined) {
    if (required) throw new Error(`"${key}" is required.`);
    return undefined;
  }
  if (typeof v !== "string") throw new Error(`"${key}" must be a string.`);
  if (!empty && !v.trim()) throw new Error(`"${key}" must not be empty.`);
  if (v.length > max) throw new Error(`"${key}" must be at most ${max} characters.`);
  return v;
}

// OCR text an AI read from a scanned page: non-empty, at most MAX_PAGE_TEXT bytes.
export function pageTextArg(args) {
  const text = strArg(args, "text", { required: true, empty: false });
  if (bytes(text) > MAX_PAGE_TEXT) throw new Error(`"text" must be at most ${MAX_PAGE_TEXT / 1024} KB.`);
  return text;
}

// ---- the library mirror (PUT api/mirror): what mcp.js needs to answer list_books and
// list_notes while the app is closed. No thumbnails, file handles, OCR text or marker rects.

const bookEntry = (b) => {
  const e = { id: b.id, name: b.name, pages: b.pages, page: b.page, progress: Math.round((b.progress || 0) * 100) / 100, opened: b.opened };
  if (b.path) e.path = b.path;
  return e;
};

const noteEntry = (n) => ({
  id: n.id, book: n.book, kind: n.kind, page: n.page, color: n.color,
  text: typeof n.text === "string" ? n.text : "", note: typeof n.note === "string" ? n.note : "",
  created: n.created, updated: n.updated,
});

const validBook = (b) => isObject(b) && typeof b.id === "string" && b.id.length > 0;
const validNote = (n) => isObject(n) && typeof n.id === "string" && n.id.length > 0 && typeof n.book === "string" && n.book.length > 0;

// The two halves of the mirror, sent apart (a page turn changes only the books).
// books: library records (most recent first). At most 50 are kept, so they always fit.
export const mirrorBooks = (books) => (Array.isArray(books) ? books : []).filter(validBook).slice(0, MIRROR_MAX_BOOKS).map(bookEntry);

// notes: stored note records of every book. Over the size cap (room: bytes left for them), the
// notes edited longest ago are left out.
export function mirrorNotes(notes, room = MIRROR_MAX_BYTES) {
  let out = (Array.isArray(notes) ? notes : []).filter(validNote).map(noteEntry);
  if (out.length > MIRROR_MAX_NOTES || bytes(JSON.stringify(out)) > room) {
    out.sort((a, b) => (b.updated || 0) - (a.updated || 0));
    let size = 2;
    const kept = [];
    for (const n of out) {
      size += bytes(JSON.stringify(n)) + 1;
      if (size > room || kept.length >= MIRROR_MAX_NOTES) break;
      kept.push(n);
    }
    out = kept;
  }
  return out;
}

// Both halves at once, the books first (they always fit).
export function mirrorSnapshot(books, notes, maxBytes = MIRROR_MAX_BYTES) {
  const outBooks = mirrorBooks(books);
  const room = maxBytes - bytes(JSON.stringify({ books: outBooks, notes: [] }));
  return { books: outBooks, notes: mirrorNotes(notes, room) };
}

// Whether an empty page looks scanned (ui/scanned.js): one page without text is not enough, since
// a cover, a full-page figure or a blank page has none either. empty: page → true when its text
// layer came in empty, false when it had text (pages not drawn yet are missing).
export function looksScanned(empty, page, pages) {
  if (empty.get(page) !== true) return false;
  return pages === 1 || empty.get(page - 1) === true || empty.get(page + 1) === true;
}

// A short fingerprint of a string (FNV-1a), to skip sending a mirror identical to the last one
// without keeping the whole last one in memory.
export function hashText(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16) + ":" + s.length;
}
