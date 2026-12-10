// State shared by the app's modules, plus small DOM and storage helpers.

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
  settings: { ...DEFAULTS, ...load("pdftint.settings", {}) },
  palette: null, // built from settings by applyTheme()
  detected: { paper: null, text: null, clusters: [] }, // filled by detectColors()
  detecting: false,
  doc: null, // the open pdf.js document
  docKey: "", // storage key for the reading position
};

export const saveSettings = () => save("pdftint.settings", state.settings);
