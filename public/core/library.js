// The library of recently read books: what pdftint remembers about each one, and the rules
// for merging, ordering and forgetting them. Pure functions (no DOM, no storage): the browser
// side lives in store/books.js and ui/library.js. Tested in test/library.test.js.

import { sanitizeAccents } from "./palette.js";

export const MAX_BOOKS = 50; // more than this and the oldest books without notes are forgotten

const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);
const num = (v, min, max, fallback) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const str = (v, max) => (typeof v === "string" && v.length > 0 && v.length <= max ? v : "");

// The id pdftint used before v0.3, and still uses when a PDF has no fingerprint.
export const legacyId = (name, pages) => name + "|" + pages;

const hex = (f) => typeof f === "string" && /^[0-9a-f]{8,128}$/i.test(f);

// A book's id, from pdf.js's fingerprints: the same file keeps it when renamed or moved.
// The first fingerprint (the PDF's permanent /ID, or a hash of its first 1 KB) is shared by
// every copy made from one original: filled copies of a form, v1 and v2 of a report. So the
// second one (the /ID of this revision, when it differs) and the page count are part of the
// id too: two such files are two books with their own place and notes. A file saved again
// with changes is a new revision, so it starts as a new book.
export function bookId(fingerprints, name, pages) {
  const [first, second] = Array.isArray(fingerprints) ? fingerprints : [];
  if (!hex(first)) return legacyId(name, pages);
  const rev = hex(second) && second.toLowerCase() !== first.toLowerCase() ? "-" + second.toLowerCase() : "";
  return `${first.toLowerCase()}${rev}-p${Number.isInteger(pages) && pages >= 0 ? pages : 0}`;
}

// A zoom is null (fit to width) or a scale between 0.25 and 8.
export function sanitizeZoom(v, fallback = null) {
  if (v === null) return null;
  return typeof v === "number" && Number.isFinite(v) ? Math.min(8, Math.max(0.25, v)) : fallback;
}

// One book's record, as stored in the "books" store. Anything broken falls back to "nothing
// known yet"; a record without a usable id is dropped (null).
export function sanitizeRecord(raw, defaultZoom = null) {
  const src = isObject(raw) ? raw : {};
  const id = str(src.id, 2048);
  if (!id) return null;
  const pages = Math.round(num(src.pages, 0, 1e6, 0));
  const rec = {
    id,
    name: (typeof src.name === "string" && src.name.slice(0, 1024)) || "Untitled.pdf",
    pages,
    page: Math.round(num(src.page, 1, Math.max(1, pages), 1)),
    frac: num(src.frac, -1, 1, 0),
    zoom: "zoom" in src ? sanitizeZoom(src.zoom, defaultZoom) : defaultZoom,
    rotation: [0, 90, 180, 270].includes(src.rotation) ? src.rotation : 0,
    accents: sanitizeAccents(src.accents),
    opened: Math.round(num(src.opened, 0, 8.64e15, 0)),
    progress: num(src.progress, 0, 1, 0),
  };
  const path = str(src.path, 4096);
  if (path) rec.path = path; // only the desktop server sets it
  return rec;
}

const parse = (s) => {
  if (typeof s !== "string") return null;
  try { const v = JSON.parse(s); return isObject(v) ? v : null; } catch { return null; }
};

// The record for a book being opened now.
//   info:    { id, name, pages, path? } from the opened document
//   stored:  the record already in the library, if any
//   legacy:  { pos, book }: the raw localStorage strings of pdftint.pos.<id> and
//            pdftint.book.<id> from before v0.3 (or null). Used only for a book the library
//            does not know yet, so an older copy never overwrites newer reading.
//   now:     the time, in ms; defaultZoom: the zoom for books opened the first time
export function openRecord(info, stored, legacy, now, defaultZoom = null) {
  const base = sanitizeRecord(stored, defaultZoom);
  let rec = base;
  if (!rec) {
    const pos = parse(legacy?.pos), book = parse(legacy?.book);
    rec = sanitizeRecord({ id: info.id, ...pos, accents: book?.accents, rotation: book?.rotation, pages: info.pages }, defaultZoom);
  }
  if (!rec) return null;
  const path = str(info.path, 4096) || rec.path;
  const out = sanitizeRecord({ ...rec, id: info.id, name: info.name, pages: info.pages, opened: now, path }, defaultZoom);
  // A new book that was never read has no progress yet; a known one keeps its last value.
  if (!base && out.progress === 0 && out.pages > 0) out.progress = progressOf(out.page, out.frac, out.pages);
  return out;
}

// How far through the book, 0..1: the part of the scrollable length already scrolled. This
// is what the reading progress bar shows, so the welcome screen agrees with it.
export function progressFrom(scrolled, scrollable) {
  if (!(scrollable > 0)) return scrolled > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, scrolled / scrollable));
}

// An estimate from the page alone, for records migrated from before v0.3.
export function progressOf(page, frac, pages) {
  if (!(pages > 0)) return 0;
  return Math.min(1, Math.max(0, (page - 1 + Math.min(1, Math.max(0, frac))) / pages));
}

// Most recently opened first; books opened at the same time keep a stable order.
export const byRecent = (books) =>
  [...books].sort((a, b) => b.opened - a.opened || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

// Which books to forget when there are more than max: the least recently opened ones that
// have no notes. Books with notes are always kept, even if that leaves more than max.
// noted: a Set (or array) of the ids of books that have notes.
export function toEvict(books, noted, max = MAX_BOOKS) {
  if (books.length <= max) return [];
  const keep = noted instanceof Set ? noted : new Set(noted || []);
  return byRecent(books).slice(max).filter((b) => !keep.has(b.id)).map((b) => b.id);
}

// The title shown for a book: its file name without ".pdf".
export const bookTitle = (name) => String(name || "").replace(/\.pdf$/i, "") || "Untitled";

// "Page 12 of 300"
export const pageLabel = (b) => (b.pages > 0 ? `Page ${b.page} of ${b.pages}` : `Page ${b.page}`);

// When a book was last opened, in calm everyday words. now: ms; locale: for older dates.
export function openedLabel(opened, now, locale) {
  if (!(opened > 0)) return "";
  const diff = now - opened;
  if (diff < 60e3) return "Just now";
  if (diff < 3600e3) return Math.floor(diff / 60e3) + " min ago";
  const day = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const days = Math.round((day(now) - day(opened)) / 86400e3); // round: days around a DST change are 23 or 25 h
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return days + " days ago";
  const d = new Date(opened);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return d.toLocaleDateString(locale, sameYear ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" });
}

// The welcome screen's message when the reader's books are saved for another port (desktop app).
export const elsewhereText = ({ port, books }, here) =>
  `Your ${books === 1 ? "book is" : `${books} books are`} not lost: ${books === 1 ? "it is" : "they are"} saved for port ${port}, and pdftint now runs on port ${here}. ` +
  `Another program was probably using port ${port}. Close it, close pdftint, then start pdftint again.`;
