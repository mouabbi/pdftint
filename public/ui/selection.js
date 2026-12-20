// The bar that appears after selecting text on a page: four color dots (mark the text),
// "Note" (mark it and write a note) and "Copy". It goes away when the selection changes or
// the pages scroll; Esc closes it. Arrow keys move between its buttons.
//
// The selection is read when the bar shows: its text, and its rects turned into PDF space
// (core/geometry.js), so a marker made from it fits the words at any zoom or rotation.

import { $ } from "../state.js";
import { viewport, rectToPdf, mergeLineRects } from "../core/geometry.js";
import { cleanQuote } from "../core/notes.js";
import { pageView } from "../viewer/pages.js";
import { createNote } from "./notes.js";
import { openNote } from "./marks.js";
import { toast } from "./toast.js";

const viewer = $("#viewer");
const bar = $("#selbar");
const buttons = [...bar.querySelectorAll("button")];

let current = null; // { page, rects, text } of the selection the bar is for
let lastColor = 0;
let pointerDown = false, checkTimer = 0;

// The text layer and page a node is in, or null.
const layerOf = (node) => (node?.nodeType === 1 ? node : node?.parentElement)?.closest(".page > .textLayer") || null;

// The live selection, if it lies within one page's text: { page, text, range, layer }.
function liveSelection() {
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  const layer = layerOf(range.startContainer);
  if (!layer || layer !== layerOf(range.endContainer)) return null;
  const text = cleanQuote(sel.toString());
  if (!text) return null;
  return { page: +layer.parentElement.dataset.i + 1, text, range, layer };
}

// The selected text and its page (for the AI assistant's get_selection), or null. Unlike the
// selection bar (markers belong to one page), this takes a selection across pages too:
// { page: where it starts, endPage: where it ends, text }.
export function currentSelection() {
  const s = liveSelection();
  if (s) return { page: s.page, text: s.text };
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  const start = layerOf(range.startContainer), end = layerOf(range.endContainer);
  if (!start || !end) return null;
  const text = cleanQuote(sel.toString());
  if (!text) return null;
  const page = +start.parentElement.dataset.i + 1, endPage = +end.parentElement.dataset.i + 1;
  return page === endPage ? { page, text } : { page, endPage, text };
}

// The selection's rects on screen, one per text node: the whole range would also give boxes
// for elements it spans, some as big as the page.
function clientRects(range, layer) {
  const out = [];
  const walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  const part = document.createRange();
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    part.selectNodeContents(node);
    if (node === range.startContainer) part.setStart(node, range.startOffset);
    if (node === range.endContainer) part.setEnd(node, range.endOffset);
    for (const r of part.getClientRects()) out.push([r.left, r.top, r.right, r.bottom]);
  }
  return out;
}

// The live selection as marker data { page, text, rects (PDF space) }, or null.
function readSelection() {
  const s = liveSelection();
  const info = s && pageView(s.page);
  if (!info) return null;
  const vp = viewport(info.view, info.rotation, 1);
  const box = info.div.getBoundingClientRect();
  if (!box.width || !box.height) return null;
  const sx = vp.width / box.width, sy = vp.height / box.height;
  const onPage = clientRects(s.range, s.layer).map(([l, t, r, b]) => [(l - box.left) * sx, (t - box.top) * sy, (r - box.left) * sx, (b - box.top) * sy]);
  // Text running down the screen (a turned page) is merged into columns, not rows.
  const tall = onPage.filter(([l, t, r, b]) => b - t > (r - l) * 1.2).length;
  const lines = mergeLineRects(onPage, { vertical: tall > onPage.length / 2 });
  if (!lines.length) return null;
  return { page: s.page, text: s.text, rects: lines.map((r) => rectToPdf(vp, r)), screen: s.range.getBoundingClientRect() };
}

function show() {
  const sel = readSelection();
  if (!sel) return hide();
  current = sel;
  bar.hidden = false;
  // Above the selection, or below it when there is no room; inside the window.
  const r = sel.screen, w = bar.offsetWidth, h = bar.offsetHeight, gap = 8;
  const top = viewer.getBoundingClientRect().top;
  const y = r.top - gap - h >= top + 4 ? r.top - gap - h : Math.min(r.bottom + gap, innerHeight - h - 8);
  const x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
  bar.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

// Hide the bar. Returns true if it was showing.
export function hideSelectionBar() {
  return hide();
}
function hide() {
  if (bar.hidden) return false;
  if (bar.contains(document.activeElement)) viewer.focus({ preventScroll: true });
  bar.hidden = true;
  current = null;
  return true;
}

// Check a little after the selection settles (the end of a drag, or Shift+arrows).
function check(delay = 0) {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(() => { if (!pointerDown) show(); }, delay);
}

document.addEventListener("pointerdown", (e) => {
  if (bar.contains(e.target)) return;
  pointerDown = true;
  hide();
}, true);
document.addEventListener("pointerup", () => {
  if (!pointerDown) return;
  pointerDown = false;
  check(10);
}, true);
document.addEventListener("pointercancel", () => { pointerDown = false; }, true);
document.addEventListener("selectionchange", () => {
  if (pointerDown) return;
  if (!bar.hidden && !bar.contains(document.activeElement)) {
    const s = liveSelection();
    if (!s || s.text !== current?.text) hide();
  }
  // A selection made with the keyboard: show the bar once it stops changing.
  if (bar.hidden && !getSelection()?.isCollapsed) check(400);
});
viewer.addEventListener("scroll", () => { if (!bar.hidden) hide(); }, { passive: true });

// Clicking the bar keeps the selection (and focus where it is).
bar.addEventListener("pointerdown", (e) => e.preventDefault());

async function mark(color, withNote) {
  const sel = current;
  if (!sel) return;
  lastColor = color;
  hide();
  getSelection()?.removeAllRanges();
  const n = await createNote({ kind: "marker", page: sel.page, rects: sel.rects, text: sel.text, color });
  if (!n) { toast("Could not save the marker"); return; }
  if (withNote) openNote(n.id, { focus: true });
}

bar.querySelectorAll(".dot").forEach((d) => { d.onclick = () => mark(+d.dataset.color, false); });
$("#selNote").onclick = () => mark(lastColor, true);
$("#selCopy").onclick = async () => {
  const text = current?.text;
  if (!text) return;
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; }
  catch { ok = document.execCommand?.("copy") ?? false; } // older browsers, or no permission
  hide();
  toast(ok ? "Copied" : "Could not copy: press Ctrl+C");
};

// Arrow keys move between the buttons; Esc closes and goes back to the pages.
bar.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.stopPropagation(); hide(); return; }
  const i = buttons.indexOf(document.activeElement);
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: buttons.length - 1 }[e.key];
  if (next == null) return;
  e.preventDefault();
  e.stopPropagation();
  buttons[(next + buttons.length) % buttons.length].focus();
});
