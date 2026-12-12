// The colors panel: pick a theme, change page/text colors and each color found in the book.
// Picking a theme card applies it right away. Finer changes (page/text colors, the book's
// colors, two-color mode) are made on a draft and take effect on "Apply theme".
// The eye comfort sliders at the top are live too: see comfort.js.
// Custom colors for the book's color groups are saved with that book only (state.js).

import { $, state, saveSettings } from "../state.js";
import { toHex, contrastWarning } from "../core/color.js";
import { buildPalette, colorsDiffer, HUE_NAMES } from "../core/palette.js";
import { applyTheme } from "./theme.js";
import { isFocus } from "./focus.js";

const panel = $("#panel");
let themes = [];
let draft = null; // settings being edited; copied to state.settings on Apply

const colorsBtn = $("#colorsBtn");

export function openPanel() {
  draft = structuredClone(state.settings);
  panel.hidden = false;
  colorsBtn.setAttribute("aria-expanded", "true");
  drawPanel();
}
export function closePanel() {
  // Keyboard users would otherwise lose their place when focus vanishes with the panel.
  // In focus mode the toolbar is hidden, so go back to the pages instead.
  if (panel.contains(document.activeElement)) (isFocus() ? $("#viewer") : colorsBtn).focus();
  panel.hidden = true;
  colorsBtn.setAttribute("aria-expanded", "false");
  draft = null;
}
export const togglePanel = () => (panel.hidden ? openPanel() : closePanel());
export const isPanelOpen = () => !panel.hidden;
// Open the panel, or refresh it if it is already open.
export const showPanel = () => (panel.hidden ? openPanel() : drawPanel());

// Another book was opened: its own custom colors replace the last book's in the draft.
export function syncDraft() {
  if (!draft) return;
  draft.accents = structuredClone(state.settings.accents);
  drawPanel();
}

// Live feedback while editing: low contrast between page and text, and edits not applied yet.
function showStatus() {
  if (!draft) return;
  $("#contrastWarn").textContent = contrastWarning(draft.bg, draft.fg);
  const dirty = colorsDiffer(draft, state.settings);
  $("#apply").classList.toggle("dirty", dirty);
  $("#unsaved").textContent = dirty ? "Unsaved color changes" : "";
}

function themeCard(name, bg, fg, on) {
  const b = document.createElement("button");
  b.className = "theme-card" + (on ? " on" : "");
  b.setAttribute("aria-pressed", on);
  b.style.background = bg; b.style.color = fg;
  const label = document.createElement("span");
  label.textContent = name; // theme names come from themes.json: never insert them as HTML
  b.append(Object.assign(document.createElement("b"), { textContent: "Aa" }), label);
  return b;
}

// Copy the draft to the settings and recolor the book.
function commit() {
  // Zoom and eye comfort change outside the draft: keep their current values.
  const { zoom, brightness, warmth } = state.settings;
  state.settings = { ...draft, zoom, brightness, warmth };
  saveSettings();
  applyTheme();
  draft = structuredClone(state.settings);
  drawPanel();
}

// A theme card applies right away, but only the theme: other pending edits stay in the draft.
function pickTheme(t) {
  const pick = { theme: t.id, bg: t.page, fg: t.text };
  Object.assign(draft, pick);
  state.settings = { ...state.settings, ...pick };
  saveSettings();
  applyTheme();
  drawPanel();
}

export function drawPanel() {
  if (!draft) return;
  const { detected } = state;
  const P = buildPalette(draft, detected.clusters);

  // Redrawing replaces the buttons: remember what had keyboard focus to put it back after.
  const themesBox = $("#themes"), box = $("#accents");
  const active = document.activeElement;
  const themeFocused = themesBox.contains(active) ? [...themesBox.children].indexOf(active) : -1;
  const rowFocused = box.contains(active) ? [...box.children].findIndex((r) => r.contains(active)) : -1;

  themesBox.replaceChildren(...themes.map((t) => {
    const b = themeCard(t.name, t.page, t.text, draft.theme === t.id);
    b.onclick = () => pickTheme(t);
    return b;
  }));
  if (draft.theme === "custom") themesBox.append(themeCard("Custom", draft.bg, draft.fg, true));
  if (themeFocused >= 0) themesBox.children[themeFocused]?.focus();

  $("#detPaper").style.background = detected.paper ? toHex(detected.paper) : "#fff";
  $("#detText").style.background = detected.text ? toHex(detected.text) : "#000";
  $("#bgPick").value = draft.bg;
  $("#fgPick").value = draft.fg;
  $("#mono").checked = draft.mono;
  showStatus();

  if (!state.doc) { box.innerHTML = `<p class="none">Open a PDF to see its colors.</p>`; return; }
  if (!detected.clusters.length) {
    box.innerHTML = `<p class="none">${state.detecting ? "Looking at the pages…" : "No colors found: this book is black and white."}</p>`;
    return;
  }
  box.replaceChildren(...detected.clusters.map((cl) => {
    const row = document.createElement("div");
    row.className = "map-row";
    const custom = !!draft.accents[cl.key];
    const target = toHex(P.targets[cl.key]);
    const pct = cl.share * 100;
    const name = (cl.light ? "Light " : "") + HUE_NAMES[cl.key >> 1].toLowerCase();
    row.innerHTML = `
      <span class="chip" style="background:${toHex(cl.avg)}"></span>
      <span class="lbl">${name}</span>
      <span class="share">${pct < 0.1 ? "<0.1" : pct.toFixed(1)}%</span>
      <span class="arrow">→</span>
      <label class="swatch${custom ? " custom" : ""}" title="${custom ? "Your color" : "Suggested color: click to change"}"><input type="color" value="${target}"></label>
      <button class="undo" title="Back to suggested color" ${custom ? "" : "hidden"}>↺</button>`;
    // Each picker needs its own name for screen readers, not just the shared tooltip.
    row.querySelector("input").setAttribute("aria-label", `New color for ${name}`);
    row.querySelector(".undo").setAttribute("aria-label", `Back to suggested color for ${name}`);
    row.querySelector("input").oninput = (e) => {
      draft.accents[cl.key] = e.target.value;
      row.querySelector(".swatch").classList.add("custom");
      row.querySelector(".undo").hidden = false;
      showStatus();
    };
    row.querySelector(".undo").onclick = () => { delete draft.accents[cl.key]; drawPanel(); };
    return row;
  }));
  // After undo the undo button is hidden again: focus that row's color picker instead.
  if (rowFocused >= 0) box.children[rowFocused]?.querySelector("input").focus();
}

export function initPanel(themeList) {
  themes = themeList;
  $("#bgPick").oninput = (e) => { if (!draft) return; draft.bg = e.target.value; draft.theme = "custom"; showStatus(); };
  $("#fgPick").oninput = (e) => { if (!draft) return; draft.fg = e.target.value; draft.theme = "custom"; showStatus(); };
  $("#bgPick").onchange = $("#fgPick").onchange = () => drawPanel();
  $("#mono").onchange = (e) => { if (!draft) return; draft.mono = e.target.checked; showStatus(); };
  $("#resetColors").onclick = () => { if (!draft) return; draft.accents = {}; draft.mono = false; drawPanel(); };
  $("#apply").onclick = () => { if (draft) commit(); };
  $("#closePanel").onclick = closePanel;
  colorsBtn.onclick = togglePanel;
}
