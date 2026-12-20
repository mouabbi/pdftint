// The page stack: lays out every page, renders only the ones near the screen,
// recolors them (in a worker: see recolor.js), lays the selectable text over them, and keeps
// track of zoom, rotation, the current page and the reading position (saved in the book's
// library record through state.saveBook).
//
// Every page drawn fires a "pdftint:pagerender" event on document, detail { num, div, view,
// rotation }, for layers drawn over pages (markers: ui/marks.js) and for thumbnails
// (viewer/thumbs.js). view is the page's view box in PDF space, rotation its own /Rotate plus
// the reader's turn: with core/geometry.js they place things in PDF space on the page.
// Once a page's text layer is in, "pdftint:pagetext" { num, div, empty } follows (empty: a
// page with no text, like a scan).

import { $, state, saveSettings, saveBook, flushBook } from "../state.js";
import { pdfjsLib } from "./pdf.js";
import { recolorImage } from "./recolor.js";
import { progressFrom } from "../core/library.js";

const viewer = $("#viewer");
const stack = $("#pages");
const MAX_PARALLEL = 2;

let pages = []; // { num, div, w, h, ver, busy, task, text, view, rotation, scale, turn }
let baseW = 612, baseH = 792, scale = 1;
let renderVer = 0, running = 0, curPage = 1;
const near = new Set();

const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const p = pages[+e.target.dataset.i];
    if (!p) continue;
    if (e.isIntersecting) near.add(p);
    else { near.delete(p); unload(p); }
  }
  schedule();
}, { root: viewer, rootMargin: "150% 0px" });

// A page's own /Rotate plus the reader's turn (R).
const rotationOf = (page) => (page.rotate + state.rotation) % 360;

function unload(p) {
  p.task?.cancel();
  p.text?.cancel();
  p.text = null;
  const c = p.div.firstChild;
  if (c instanceof HTMLCanvasElement) { c.width = 0; c.height = 0; }
  if (c) p.div.replaceChildren();
  p.ver = -1;
}

// Render the nearby pages that are out of date, closest to the current page first.
function schedule() {
  while (running < MAX_PARALLEL) {
    let best = null, bd = Infinity;
    for (const p of near) {
      if (p.busy || p.ver === renderVer) continue;
      const dist = Math.abs(p.num - curPage);
      if (dist < bd) { bd = dist; best = p; }
    }
    if (!best) return;
    running++; best.busy = true;
    const p = best, doc = state.doc;
    renderPage(p)
      .catch((e) => {
        if (state.doc === doc) console.error(e);
        p.ver = renderVer;
      })
      .finally(() => { running--; p.busy = false; schedule(); });
  }
}

async function renderPage(p) {
  const ver = renderVer, doc = state.doc, cssScale = scale;
  const page = await doc.getPage(p.num);
  const rotation = rotationOf(page);
  const v1 = page.getViewport({ scale: 1, rotation });
  if (Math.abs(v1.width - p.w) > 0.5 || Math.abs(v1.height - p.h) > 0.5) { p.w = v1.width; p.h = v1.height; sizePage(p); }

  let out = cssScale * Math.min(window.devicePixelRatio || 1, 2);
  const px = v1.width * v1.height * out * out;
  if (px > 16e6) out *= Math.sqrt(16e6 / px); // keep huge zooms from eating memory
  const vp = page.getViewport({ scale: out, rotation });

  // Render off-screen, recolor, then swap in: no white flash.
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(vp.width));
  canvas.height = Math.max(1, Math.floor(vp.height));
  // Keep alpha on: on an opaque canvas Chromium draws text with LCD subpixel antialiasing,
  // whose colored fringes would be recolored (and detected) as if the book used those colors.
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  p.task = page.render({ canvas, canvasContext: ctx, viewport: vp });
  try { await p.task.promise; }
  catch (e) { if (e?.name === "RenderingCancelledException") return; throw e; }
  finally { p.task = null; page.cleanup(); }

  const outdated = () => ver !== renderVer || doc !== state.doc || !near.has(p);
  if (outdated()) return; // the scheduler redoes it
  if (!state.palette.off) {
    const img = await recolorImage(ctx.getImageData(0, 0, canvas.width, canvas.height), state.palette);
    if (!img) return; // the worker lost it: not marked done, so the scheduler renders it again
    if (outdated()) return;
    ctx.putImageData(img, 0, 0);
  }
  p.text?.cancel();
  p.div.replaceChildren(canvas, textLayer(p, page, cssScale, rotation));
  p.ver = ver;
  p.view = page.view;
  p.rotation = rotation;
  p.scale = cssScale; p.turn = state.rotation; // what the text layer was laid out for
  document.dispatchEvent(new CustomEvent("pdftint:pagerender", { detail: { num: p.num, div: p.div, view: p.view, rotation } }));
}

// Invisible, selectable text over the canvas, at the page's size on screen. It fills in after
// the picture is shown; a page without text (a scan) just gets an empty layer.
function textLayer(p, page, cssScale, rotation) {
  const div = document.createElement("div");
  div.className = "textLayer";
  div.style.setProperty("--total-scale-factor", String(cssScale));
  try {
    const text = new pdfjsLib.TextLayer({
      textContentSource: page.streamTextContent(),
      container: div,
      viewport: page.getViewport({ scale: cssScale, rotation }),
    });
    p.text = text;
    text.render()
      .then(() => {
        // "pdftint:pagetext" { num, div, empty }: empty means no text at all, as on a scanned
        // page (ui/scanned.js). Counted from the text already fetched for the layer.
        if (p.text !== text) return;
        const empty = !text.textContentItemsStr.some((s) => s.trim());
        document.dispatchEvent(new CustomEvent("pdftint:pagetext", { detail: { num: p.num, div: p.div, empty } }));
      })
      .catch((e) => { if (e?.name !== "AbortException") console.warn("pdftint: no text layer for page", p.num, e); })
      .finally(() => { if (p.text === text) p.text = null; });
  } catch (e) {
    console.warn("pdftint: no text layer for page", p.num, e);
  }
  return div;
}

function sizePage(p) {
  p.div.style.width = Math.floor(p.w * scale) + "px";
  p.div.style.height = Math.floor(p.h * scale) + "px";
}

const fitScale = () => Math.max(120, Math.min(viewer.clientWidth - 48, 1000)) / baseW;

function showZoom() {
  $("#zoomLabel").textContent = state.settings.zoom == null ? "Fit" : Math.round((scale * 72 / 96) * 100) + "%";
}

// Redraw every page (after a theme or zoom change).
export function redraw() {
  renderVer++;
  schedule();
}

export function clearPages() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  renderVer++;
  for (const p of pages) { p.task?.cancel(); p.text?.cancel(); }
  curPage = 1;
  io.disconnect(); near.clear(); pages = []; stack.replaceChildren();
}

// Lay out a freshly opened document and go back to where the reader left it.
export async function showDocument(doc) {
  const first = await doc.getPage(1);
  const v1 = first.getViewport({ scale: 1, rotation: rotationOf(first) });
  baseW = v1.width; baseH = v1.height;
  scale = state.settings.zoom ?? fitScale();
  showZoom();

  const frag = document.createDocumentFragment();
  for (let i = 0; i < doc.numPages; i++) {
    const div = document.createElement("div");
    div.className = "page";
    div.dataset.i = i;
    const p = { num: i + 1, div, w: baseW, h: baseH, ver: -1, busy: false, task: null, text: null };
    sizePage(p);
    pages.push(p);
    frag.append(div);
  }
  stack.append(frag);
  pages.forEach((p) => io.observe(p.div));

  const pos = state.book; // the record read when the book opened: no storage read here
  if (pos && (pos.page > 1 || pos.frac)) {
    const p = pages[Math.min(pages.length, pos.page) - 1];
    viewer.scrollTop = p.div.offsetTop + pos.frac * p.div.offsetHeight;
  } else viewer.scrollTop = 0;
  updateCurrent();
  viewer.focus();
}

// z: a scale, or null to fit the page width.
export function setZoom(z) {
  if (!state.doc) return;
  const p = pages[curPage - 1];
  const frac = p ? (viewer.scrollTop - p.div.offsetTop) / p.div.offsetHeight : 0;
  if (z !== state.settings.zoom) {
    // Zoom is remembered per book; the last one chosen is also the zoom new books open with.
    state.settings.zoom = state.defaultZoom = z;
    saveSettings();
    saveBook({ zoom: z });
  }
  scale = z ?? fitScale();
  pages.forEach(sizePage);
  if (p) viewer.scrollTop = p.div.offsetTop + frac * p.div.offsetHeight;
  showZoom();
  redraw();
}

export const zoomBy = (f) => state.doc && setZoom(Math.min(8, Math.max(0.25, scale * f)));

// n: a page number. Anything that isn't one (NaN, 0, an empty box) just shows the current page again.
export function goTo(n) {
  if (!pages.length) return;
  n = Math.round(n);
  if (Number.isFinite(n) && n >= 1) {
    n = Math.min(pages.length, n);
    viewer.scrollTop = pages[n - 1].div.offsetTop - 12;
  } else n = curPage;
  $("#pageNum").value = n;
}

export const step = (delta) => goTo(curPage + delta);

// Turn every page by delta degrees (a multiple of 90; positive is clockwise), e.g. for a book
// scanned sideways. Remembered per book.
export function rotate(delta = 90) {
  if (!state.doc || !pages.length) return;
  const p = pages[curPage - 1];
  const frac = p ? (viewer.scrollTop - p.div.offsetTop) / p.div.offsetHeight : 0;
  state.rotation = (((state.rotation + delta) % 360) + 360) % 360;
  saveBook({ rotation: state.rotation });
  if (delta % 180) {
    [baseW, baseH] = [baseH, baseW];
    for (const q of pages) [q.w, q.h] = [q.h, q.w];
  }
  scale = state.settings.zoom ?? fitScale();
  pages.forEach(sizePage);
  if (p) viewer.scrollTop = p.div.offsetTop + frac * p.div.offsetHeight;
  showZoom();
  redraw();
}

// Scroll to a destination from the outline: a named destination or an explicit one
// ([pageRef, { name: "XYZ" | "FitH" | ... }, ...args]).
export async function goToDest(dest) {
  const doc = state.doc;
  if (!doc || !dest) return;
  const explicit = typeof dest === "string" ? await doc.getDestination(dest) : dest;
  if (!Array.isArray(explicit) || doc !== state.doc) return;
  const [ref, mode] = explicit;
  const index = Number.isInteger(ref) ? ref : ref && typeof ref === "object" ? await doc.getPageIndex(ref) : -1;
  const p = pages[index];
  if (doc !== state.doc || !p) return;
  // Where on the page, when the destination says: XYZ left top zoom, FitH top, FitBH top.
  const name = mode?.name;
  const left = name === "XYZ" ? explicit[2] : null;
  const top = name === "XYZ" ? explicit[3] : name === "FitH" || name === "FitBH" ? explicit[2] : null;
  let y = 0;
  if (top != null || left != null) {
    const page = await doc.getPage(index + 1);
    if (doc !== state.doc) return;
    const vp = page.getViewport({ scale, rotation: rotationOf(page) });
    // A missing coordinate means "keep the page's own edge": its top, or its left side.
    const [x0, , , y1] = page.view;
    y = Math.min(Math.max(0, vp.convertToViewportPoint(left ?? x0, top ?? y1)[1]), p.div.offsetHeight);
  }
  viewer.scrollTop = p.div.offsetTop + y - 12;
  $("#pageNum").value = index + 1;
}

// Scroll so a rect of page n (PDF space, e.g. a marker) shows a little below the top.
export async function goToRect(n, rect) {
  const doc = state.doc, p = pages[n - 1];
  if (!doc || !p) return;
  const page = await doc.getPage(n);
  if (doc !== state.doc) return;
  const vp = page.getViewport({ scale, rotation: rotationOf(page) });
  const [, y1] = vp.convertToViewportPoint(rect[0], rect[1]);
  const [, y2] = vp.convertToViewportPoint(rect[2], rect[3]);
  const y = Math.min(Math.max(0, Math.min(y1, y2)), p.div.offsetHeight);
  viewer.scrollTop = p.div.offsetTop + y - Math.min(160, viewer.clientHeight / 4);
  $("#pageNum").value = n;
}

// A drawn page: { div, view, rotation } (see "pdftint:pagerender"), or null while it is not.
// Also null between a zoom or turn and the page's new drawing: the box already has its new size
// but the text layer still has the old one, so a selection measured on it would land elsewhere.
export function pageView(n) {
  const p = pages[n - 1];
  const fresh = p && p.ver >= 0 && p.view && p.scale === scale && p.turn === state.rotation;
  return fresh ? { div: p.div, view: p.view, rotation: p.rotation } : null;
}

// ---- current page and reading position

function updateCurrent() {
  if (!pages.length) return;
  const y = viewer.scrollTop + viewer.clientHeight / 3;
  let lo = 0, hi = pages.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pages[mid].div.offsetTop <= y) lo = mid; else hi = mid - 1;
  }
  if (curPage !== lo + 1) { curPage = lo + 1; schedule(); }
  if (document.activeElement !== $("#pageNum")) $("#pageNum").value = curPage;
}

// The page shown (the one a third of the way down the viewer). Worked out now: the scroll's
// animation frame may not have run yet, or at all in a hidden window (the AI's go_to_page).
export function currentPage() {
  updateCurrent();
  return pages.length ? curPage : 0;
}

// The current page's canvas, if it is drawn: thumbnails are made from it (no extra render).
export function currentCanvas() {
  const p = pages[curPage - 1];
  const c = p?.div.firstChild;
  return p && p.ver >= 0 && c instanceof HTMLCanvasElement && c.width > 0 ? c : null;
}

// Remember where the reader is, now (normally this waits until scrolling stops).
export function savePosition() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (!pages.length || !state.book) return;
  updateCurrent(); // the scroll's animation frame may not have run yet
  const p = pages[curPage - 1];
  const frac = (viewer.scrollTop - p.div.offsetTop) / p.div.offsetHeight;
  saveBook({ page: curPage, frac, progress: progressFrom(viewer.scrollTop, viewer.scrollHeight - viewer.clientHeight) });
}

let scrollRaf = 0, saveTimer = 0;
viewer.addEventListener("scroll", () => {
  if (!scrollRaf) scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; updateCurrent(); });
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { savePosition(); flushBook(); }, 400); // stored 400 ms after scrolling stops
}, { passive: true });

// Fit-to-width follows the viewer's width, which also changes when the colors panel opens beside it.
let resizeTimer = 0, viewerW = 0;
new ResizeObserver(() => {
  if (viewer.clientWidth === viewerW) return; // height changes (focus mode) need no refit
  viewerW = viewer.clientWidth;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (state.settings.zoom == null && Math.abs(fitScale() - scale) * baseW >= 1) setZoom(null);
  }, 150);
}).observe(viewer);
