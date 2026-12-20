// State shared by the app's modules, plus small DOM and storage helpers.

import { sanitizeSettings } from "./core/palette.js";
import { updateRecord } from "./store/books.js";

export const $ = (s) => document.querySelector(s);

export function load(k, fallback) {
  try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; }
}
export function save(k, v) {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
}

// pdftint used to be called pagetint: carry over settings and reading positions saved under the old name.
try {
  for (const k of Object.keys(localStorage).filter((k) => k.startsWith("pagetint."))) {
    const nk = "pdftint." + k.slice("pagetint.".length);
    if (localStorage.getItem(nk) == null) localStorage.setItem(nk, localStorage.getItem(k));
    localStorage.removeItem(k);
  }
} catch {}

export const DEFAULTS = {
  theme: "sepia", bg: "#f4ecd8", fg: "#5b4636", mono: false, accents: {}, zoom: null,
  brightness: 100, warmth: 0, // eye comfort, in percent (ui/comfort.js)
};

export const state = {
  // Accents (custom colors for the book's color groups) belong to the open book, not to all
  // books: they are loaded by setBook() and saved in the book's own record.
  settings: { ...sanitizeSettings(load("pdftint.settings", {}), DEFAULTS), accents: {} },
  palette: null, // built from settings by applyTheme()
  detected: { paper: null, text: null, clusters: [] }, // filled by detectColors()
  detecting: false,
  doc: null, // the open pdf.js document
  bookId: "", // the open book's library id (core/library.js bookId), or ""
  book: null, // the open book's library record, read once when it opens (store/books.js)
  rotation: 0, // extra clockwise turn of every page, in degrees (0, 90, 180, 270)
  // settings.zoom is the open book's zoom; this one is the zoom for books opened the first
  // time (the last zoom the reader chose).
  defaultZoom: null,
};
state.defaultZoom = state.settings.zoom;

// The global settings, without the open book's accents and zoom.
export function saveSettings() {
  const { accents, zoom, ...global } = state.settings;
  save("pdftint.settings", { ...global, zoom: state.defaultZoom });
  if (state.book) saveBook({ accents });
}

// Remember something about the open book (position, zoom, custom colors, rotation). The
// record in memory changes now; the write to storage waits for a quiet moment. Only fields
// that really changed are written, on top of the stored record (store/books.js updateRecord):
// a window that only sits there never overwrites what another window saved since.
let bookTimer = 0, dirty = {};
const same = (a, b) =>
  a === b ||
  (typeof a === "number" && typeof b === "number" && Math.abs(a - b) < 1e-4) ||
  (a !== null && b !== null && typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

export function saveBook(patch) {
  if (!state.book) return;
  let changed = false;
  for (const [k, v] of Object.entries(patch)) {
    if (same(state.book[k], v)) continue;
    const value = v !== null && typeof v === "object" ? structuredClone(v) : v;
    state.book[k] = value;
    dirty[k] = value;
    changed = true;
  }
  if (!changed) return;
  clearTimeout(bookTimer);
  bookTimer = setTimeout(flushBook, 300);
}

// Write the open book's pending changes now (the page is closing, or another book opens).
export function flushBook() {
  clearTimeout(bookTimer);
  bookTimer = 0;
  const patch = dirty;
  dirty = {};
  if (!state.book || !Object.keys(patch).length) return Promise.resolve(true);
  return updateRecord(state.book.id, patch);
}

// record: the library record of the book being opened, or null when no book is open.
// Loads the book's own zoom, colors and rotation into the state.
export function setBook(record) {
  if (state.book && state.book !== record) flushBook();
  state.book = record || null;
  state.bookId = record?.id || "";
  state.settings.accents = { ...(record?.accents || {}) };
  state.settings.zoom = record ? record.zoom : state.defaultZoom;
  state.rotation = record?.rotation || 0;
}
