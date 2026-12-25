// Backup and restore of everything pdftint remembers, in one JSON file: recent books, markers,
// bookmarks and notes, text saved from scanned pages, and the color settings. Not in it: the
// PDFs, the small page pictures (made again when a book opens) and the browser's permission to
// reopen files (it cannot leave the browser). Pure functions, tested in test/backup.test.js.
//
// Restoring only adds: nothing on this device is deleted, and where both have the same book or
// note, the newer one stays. The file may come from anywhere, so every record goes through the
// same cleaning as stored ones, and anything unknown is dropped.

import { sanitizeRecord, byRecent, MAX_BOOKS } from "./library.js";
import { sanitizeNote } from "./notes.js";

export const FORMAT = 1;
export const MAX_FILE = 200 * 1024 * 1024; // bytes; a big library with many notes is a few MB
const MAX_SCAN = 200 * 1024; // characters of saved text for one page
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function cleanScan(raw) {
  if (!isObject(raw) || typeof raw.text !== "string" || !raw.text.trim()) return null;
  if (typeof raw.book !== "string" || !raw.book || raw.book.length > 2048) return null;
  if (!Number.isInteger(raw.page) || raw.page < 1 || raw.page > 1e6) return null;
  return { book: raw.book, page: raw.page, text: raw.text.slice(0, MAX_SCAN), source: "ocr" };
}

const clean = (list, fn) => (Array.isArray(list) ? list : []).map((r) => fn(r)).filter(Boolean);
const scanKey = (t) => JSON.stringify([t.book, t.page]);

// data: { books, notes, pagetext, settings }, as stored. now: ms.
export function makeBackup({ books, notes, pagetext, settings }, now) {
  return JSON.stringify({
    app: "pdftint",
    format: FORMAT,
    saved: new Date(now).toISOString(),
    settings: isObject(settings) ? settings : null,
    books: byRecent(clean(books, sanitizeRecord)),
    notes: clean(notes, sanitizeNote),
    pagetext: clean(pagetext, cleanScan),
  });
}

// The file's text → { books, notes, pagetext, settings }, cleaned. Throws an Error whose
// message can be shown to the reader.
export function readBackup(text) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  if (!isObject(raw) || raw.app !== "pdftint" || !Number.isInteger(raw.format)) throw new Error("This file is not a pdftint backup.");
  if (raw.format > FORMAT) throw new Error("This backup was made by a newer pdftint. Update pdftint, then try again.");
  return {
    books: clean(raw.books, sanitizeRecord),
    notes: clean(raw.notes, sanitizeNote),
    pagetext: clean(raw.pagetext, cleanScan),
    settings: isObject(raw.settings) ? raw.settings : null,
  };
}

// The newest of the records with one key (a file could hold the same one twice).
function newest(list, key, time) {
  const out = new Map();
  for (const r of list) {
    const old = out.get(key(r));
    if (!old || time(r) > time(old)) out.set(key(r), r);
  }
  return out;
}

// What to write to bring a backup back, given what is here: { books, notes, pagetext, left }.
// Only `max` books are remembered, except that books with notes are never forgotten
// (core/library.js toEvict). So restored books take the free places, those with notes first,
// then the most recent. Past `max`, a book with notes is added only when every book here has
// notes too: otherwise it would push one of them out later. left: how many did not fit.
export function planRestore(backup, here, max = MAX_BOOKS) {
  const ours = new Map(here.books.map((b) => [b.id, b]));
  const ourNotes = new Map(here.notes.map((n) => [n.id, n]));
  const ourScans = new Set(here.pagetext.map(scanKey));

  const notes = [...newest(backup.notes, (n) => n.id, (n) => n.updated).values()]
    .filter((n) => !ourNotes.has(n.id) || n.updated > (ourNotes.get(n.id).updated || 0));
  const noted = new Set([...here.notes, ...notes].map((n) => n.book));
  const allNoted = here.books.every((b) => noted.has(b.id));

  const books = [];
  let room = Math.max(0, max - ours.size), left = 0;
  const recent = byRecent(newest(backup.books, (x) => x.id, (x) => x.opened).values());
  for (const b of [...recent.filter((x) => noted.has(x.id)), ...recent.filter((x) => !noted.has(x.id))]) {
    const old = ours.get(b.id);
    if (old) {
      // The place read last wins; a path known here is kept.
      if (b.opened > (old.opened || 0)) books.push(old.path ? { ...b, path: old.path } : b);
    } else if (room > 0 || (allNoted && noted.has(b.id))) {
      books.push(b);
      room--;
    } else left++;
  }

  const kept = new Set([...ours.keys(), ...books.map((b) => b.id)]);
  const pagetext = [...newest(backup.pagetext, scanKey, () => 0).values()].filter((t) => kept.has(t.book) && !ourScans.has(scanKey(t)));
  return { books, notes, pagetext, left };
}

const count = (n, one, many) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

// What the reader is told after a restore.
export function restoredText({ books, notes, pagetext, left }) {
  const parts = [];
  if (books.length) parts.push(count(books.length, "book", "books"));
  if (notes.length) parts.push(count(notes.length, "note or marker", "notes and markers"));
  if (pagetext.length) parts.push(`the text of ${count(pagetext.length, "scanned page", "scanned pages")}`);
  const done = parts.length ? `Restored ${parts.length > 1 ? parts.slice(0, -1).join(", ") + " and " + parts.at(-1) : parts[0]}.` : "Everything in this backup is already here.";
  return left ? `${done} ${count(left, "book", "books")} did not fit in the list.` : done;
}

export const backupName = (date) => `pdftint-backup-${date}.json`;
