// State shared by the app's modules, plus small DOM and storage helpers.

import { sanitizeSettings, sanitizeBook } from "./core/palette.js";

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
  // books: they are loaded by openBook() and saved in the book's own record.
  settings: { ...sanitizeSettings(load("pdftint.settings", {}), DEFAULTS), accents: {} },
  palette: null, // built from settings by applyTheme()
  detected: { paper: null, text: null, clusters: [] }, // filled by detectColors()
  detecting: false,
  doc: null, // the open pdf.js document
  docKey: "", // storage key for the reading position
  bookKey: "", // storage key for the book's colors and rotation
  rotation: 0, // extra clockwise turn of every page, in degrees (0, 90, 180, 270)
};

// The global settings, without the open book's accents.
export function saveSettings() {
  const { accents, ...global } = state.settings;
  save("pdftint.settings", global);
  if (state.bookKey) saveBook({ accents });
}

// Remember something about the open book (custom colors, rotation).
export function saveBook(patch) {
  if (!state.bookKey) return;
  save(state.bookKey, { ...sanitizeBook(load(state.bookKey, {})), ...patch });
}

// id: identifies the book (file name and page count), or "" when no book is open.
// Loads the book's own colors and rotation into the state.
export function openBook(id) {
  state.docKey = id ? "pdftint.pos." + id : "";
  state.bookKey = id ? "pdftint.book." + id : "";
  const book = sanitizeBook(id ? load(state.bookKey, {}) : {});
  state.settings.accents = book.accents;
  state.rotation = book.rotation;
}
