// The page stack: lays out every page, renders only the ones near the screen,
// recolors them, and keeps track of zoom and the current page.

import { $, state, load, save, saveSettings } from "../state.js";
import { recolorPixels } from "../core/recolor.js";

const viewer = $("#viewer");
const stack = $("#pages");
const MAX_PARALLEL = 2;

let pages = []; // { num, div, w, h, ver, busy, task }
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

function unload(p) {
  p.task?.cancel();
  if (p.div.firstChild) p.div.replaceChildren();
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
    const p = best;
    renderPage(p)
      .catch((e) => { console.error(e); p.ver = renderVer; })
      .finally(() => { running--; p.busy = false; schedule(); });
  }
}

async function renderPage(p) {
  const ver = renderVer, doc = state.doc;
  const page = await doc.getPage(p.num);
  const v1 = page.getViewport({ scale: 1 });
  if (Math.abs(v1.width - p.w) > 0.5 || Math.abs(v1.height - p.h) > 0.5) { p.w = v1.width; p.h = v1.height; sizePage(p); }

  let out = scale * Math.min(window.devicePixelRatio || 1, 2);
  const px = v1.width * v1.height * out * out;
  if (px > 16e6) out *= Math.sqrt(16e6 / px); // keep huge zooms from eating memory
  const vp = page.getViewport({ scale: out });

  // Render off-screen, recolor, then swap in: no white flash.
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
  // Keep alpha on: on an opaque canvas Chromium draws text with LCD subpixel antialiasing,
  // whose colored fringes would be recolored (and detected) as if the book used those colors.
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  p.task = page.render({ canvas, canvasContext: ctx, viewport: vp });
  try { await p.task.promise; }
  catch (e) { if (e?.name === "RenderingCancelledException") return; throw e; }
  finally { p.task = null; }

  if (ver !== renderVer || doc !== state.doc || !near.has(p)) return; // outdated: the scheduler redoes it
  if (!state.palette.off) {
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    recolorPixels(img.data, state.palette);
    ctx.putImageData(img, 0, 0);
  }
  p.div.replaceChildren(canvas);
  p.ver = ver;
}

function sizePage(p) {
  p.div.style.width = Math.floor(p.w * scale) + "px";
  p.div.style.height = Math.floor(p.h * scale) + "px";
}

const fitScale = () => Math.min(viewer.clientWidth - 48, 1000) / baseW;

function showZoom() {
  $("#zoomLabel").textContent = state.settings.zoom == null ? "Fit" : Math.round((scale * 72 / 96) * 100) + "%";
}

// Redraw every page (after a theme or zoom change).
export function redraw() {
  renderVer++;
  schedule();
}

export function clearPages() {
  io.disconnect(); near.clear(); pages = []; stack.replaceChildren();
}

// Lay out a freshly opened document and go back to where the reader left it.
export async function showDocument(doc) {
  const v1 = (await doc.getPage(1)).getViewport({ scale: 1 });
  baseW = v1.width; baseH = v1.height;
  scale = state.settings.zoom ?? fitScale();
  showZoom();

  const frag = document.createDocumentFragment();
  for (let i = 0; i < doc.numPages; i++) {
    const div = document.createElement("div");
    div.className = "page";
    div.dataset.i = i;
    const p = { num: i + 1, div, w: baseW, h: baseH, ver: -1, busy: false, task: null };
    sizePage(p);
    pages.push(p);
    frag.append(div);
  }
  stack.append(frag);
  pages.forEach((p) => io.observe(p.div));

  const pos = load(state.docKey, null);
  if (pos && pages[pos.page - 1]) {
    const p = pages[pos.page - 1];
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
  state.settings.zoom = z;
  saveSettings();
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

let scrollRaf = 0, saveTimer = 0;
viewer.addEventListener("scroll", () => {
  if (!scrollRaf) scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; updateCurrent(); });
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const p = pages[curPage - 1];
    if (p) save(state.docKey, { page: curPage, frac: (viewer.scrollTop - p.div.offsetTop) / p.div.offsetHeight });
  }, 400);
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
