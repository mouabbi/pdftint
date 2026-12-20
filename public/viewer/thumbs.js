// Thumbnails for the welcome screen: a small picture of the page the reader was on, made from
// the canvas already drawn for it (no extra render), in the colors the reader saw.
// At most one every 30 s while reading, plus one when the book closes or the page is hidden.

import { state } from "../state.js";
import { currentCanvas } from "./pages.js";
import { saveThumb } from "../store/books.js";

const WIDTH = 160; // px; the welcome cards show them at about this size
const EVERY = 30e3;
const FIRST = 1500; // the first one soon after opening, once the page has settled

// lastCanvas is a WeakRef: holding a replaced canvas would keep its full-size pixels in memory.
let lastAt = 0, lastCanvas = null, timer = 0;

// Encode a small canvas: WebP where the browser can, else JPEG (toBlob gives PNG for
// types it cannot write, so the type is checked).
const encode = (c, type) => new Promise((resolve) => c.toBlob(resolve, type, 0.7));
async function toSmallBlob(c) {
  const webp = await encode(c, "image/webp");
  if (webp?.type === "image/webp") return webp;
  return encode(c, "image/jpeg");
}

// Make a thumbnail of the current page now, if it changed since the last one. The
// downscale is synchronous, so it works even right before the pages are cleared;
// encoding and storing finish later. Returns a promise that settles when stored.
export function captureThumb() {
  clearTimeout(timer);
  timer = 0;
  const src = currentCanvas(), id = state.bookId;
  if (!src || !id || lastCanvas?.deref() === src) return Promise.resolve();
  lastCanvas = new WeakRef(src); // a new render (page, zoom, theme) is a new canvas
  const dark = !!state.palette?.dark; // the welcome screen turns it around on a theme of the other kind
  lastAt = Date.now();
  const w = Math.min(WIDTH, src.width);
  const h = Math.max(1, Math.round((src.height * w) / src.width));
  const small = document.createElement("canvas");
  small.width = w; small.height = h;
  const ctx = small.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(src, 0, 0, w, h);
  return toSmallBlob(small)
    .then((blob) => blob && saveThumb(id, blob, { dark }))
    .catch((e) => console.warn("pdftint: no thumbnail", e))
    .finally(() => { small.width = small.height = 0; });
}

// Ask for a thumbnail at the next allowed moment. Cheap to call often: one timer at most.
function later() {
  if (timer || !state.bookId) return;
  const wait = lastAt ? Math.max(FIRST, lastAt + EVERY - Date.now()) : FIRST;
  timer = setTimeout(captureThumb, wait);
}

// A new book: its first thumbnail comes soon after it is drawn.
export function resetThumbs() {
  clearTimeout(timer);
  timer = 0; lastAt = 0; lastCanvas = null;
}

export function initThumbs() {
  document.addEventListener("pdftint:pagerender", later);
  document.querySelector("#viewer").addEventListener("scroll", later, { passive: true });
}
