// The library on this device: book records, their thumbnails and file handles, in IndexedDB
// (store/db.js). The rules (merging, ordering, what to forget) are pure, in core/library.js.
//
// Every change to the list fires a "pdftint:library" event on window, so the welcome screen
// (and the desktop mirror) can follow it without polling.

import * as db from "./db.js";
import { openRecord, sanitizeRecord, byRecent, toEvict, legacyId, MAX_BOOKS } from "../core/library.js";

const changed = () => window.dispatchEvent(new CustomEvent("pdftint:library"));

// Before v0.3 a book's reading position, colors and rotation were kept in localStorage.
const legacyKeys = (id) => ["pdftint.pos." + id, "pdftint.book." + id];
function readLegacy(id) {
  try {
    const [pos, book] = legacyKeys(id).map((k) => localStorage.getItem(k));
    return pos == null && book == null ? null : { pos, book };
  } catch { return null; }
}

// The record of a book being opened: the stored one, or a new one (carrying over what an
// older version remembered). Marks it opened now and stores it.
// info: { id, name, pages, path? }; defaultZoom: the zoom for a book opened the first time.
export async function openBookRecord(info, defaultZoom) {
  const old = legacyId(info.name, info.pages);
  const stored = await db.get("books", info.id);
  const legacy = readLegacy(old);
  const rec = openRecord(info, stored, legacy, Date.now(), defaultZoom);
  if (!rec) return null;
  const ok = await db.put("books", rec);
  // The old keys go only once the record is safely on disk (not in the in-memory fallback).
  if (legacy && ok && (await db.durable())) {
    try { for (const k of legacyKeys(old)) localStorage.removeItem(k); } catch {}
  }
  changed();
  if (!stored) evict(); // a new book may push the oldest one out
  return rec;
}

// Write the fields of a book's record that changed in this window (patch), on top of the
// stored record, in one transaction: what another tab or window saved meanwhile is kept, and
// a book removed from the list (or forgotten) meanwhile is not brought back. Resolves true if
// it was written.
export async function updateRecord(id, patch) {
  const ok = await db.update("books", id, (old) => (old ? sanitizeRecord({ ...old, ...patch, id }) ?? undefined : undefined));
  if (ok) changed();
  return ok;
}

// Every book, most recently opened first.
export async function listBooks() {
  return byRecent((await db.all("books")).map((b) => sanitizeRecord(b)).filter(Boolean));
}

export const getBook = async (id) => sanitizeRecord(await db.get("books", id));

// The ids of books that have notes (they are never forgotten automatically).
export const notedBooks = async () => new Set(await db.indexKeys("notes", "book"));

// Over MAX_BOOKS: forget the least recently opened books without notes, with their
// thumbnails, handles and saved OCR text.
export async function evict() {
  const books = await db.all("books");
  if (books.length <= MAX_BOOKS) return;
  const ids = toEvict(books, await notedBooks());
  if (!ids.length) return;
  await Promise.all([
    ...["books", "thumbs", "handles"].map((s) => db.delMany(s, ids)),
    ...ids.map((id) => db.delPrefix("pagetext", id)),
  ]);
  changed();
}

// Take a book off the recent list (never off the disk), with its thumbnail, file handle and
// saved OCR text. Its notes stay: they are only deleted by the reader, and come back if the
// book is opened again.
// Returns what restoreBook() needs to undo it, or null if the book was not on the list.
export async function removeBook(id) {
  const [book, thumb, handle, pagetext] = await Promise.all([
    db.get("books", id), db.get("thumbs", id), db.get("handles", id), db.byPrefix("pagetext", id),
  ]);
  if (!book) return null;
  await Promise.all([...["books", "thumbs", "handles"].map((s) => db.del(s, id)), db.delPrefix("pagetext", id)]);
  changed();
  return { book, thumb, handle, pagetext };
}

export async function restoreBook({ book, thumb, handle, pagetext = [] } = {}) {
  if (!book) return;
  await Promise.all([
    db.put("books", book), thumb && db.put("thumbs", thumb), handle && db.put("handles", handle),
    ...pagetext.map((t) => db.put("pagetext", t)),
  ]);
  changed();
}

// ---- thumbnails and file handles

// { blob, dark }: dark tells whether it was made on a dark theme (the welcome screen turns it
// around to match the theme in use), or null.
export async function getThumb(id) {
  const t = await db.get("thumbs", id);
  return t?.blob ? { blob: t.blob, dark: typeof t.dark === "boolean" ? t.dark : undefined } : null;
}
export async function saveThumb(id, blob, { dark } = {}) {
  // Only for a book still on the list: a thumbnail made while it was removed is dropped.
  if (!(await db.get("books", id))) return;
  await db.put("thumbs", { id, blob, dark: !!dark });
  changed();
}

export const getHandle = async (id) => (await db.get("handles", id))?.handle || null;
export const saveHandle = (id, handle) => db.put("handles", { id, handle });
