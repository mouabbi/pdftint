// Recolors rendered pages in a Web Worker (recolor-worker.js) when the browser can run
// module workers, and on the main thread otherwise. Both run the same recolorPixels().

import { recolorPixels } from "../core/recolor.js";

let worker = null, ready = false, nextId = 0;
const jobs = new Map(); // id -> resolve

// Stop using the worker: any job it still holds is reported as lost, to be done again.
function giveUp(why) {
  if (why) console.warn("pdftint: recoloring on the main thread:", why);
  ready = false;
  worker?.terminate();
  worker = null;
  for (const resolve of jobs.values()) resolve(null);
  jobs.clear();
}

try {
  worker = new Worker(new URL("./recolor-worker.js", import.meta.url), { type: "module" });
  worker.onmessage = ({ data }) => {
    if (data.ready) { ready = true; return; }
    const resolve = jobs.get(data.id);
    jobs.delete(data.id);
    if (data.error) { resolve?.(null); giveUp(data.error); }
    else resolve?.(data.buf);
  };
  // A browser without module workers fails to load it: pages are recolored here instead.
  worker.onerror = (e) => { e.preventDefault(); giveUp(e.message || "the worker did not load"); };
  worker.onmessageerror = () => giveUp("a message could not be read");
} catch {
  worker = null; // no Worker at all, or module workers refused outright
}

// img: an ImageData. P: a palette from buildPalette().
// Resolves to the recolored ImageData, or null when the job was lost and the page must be
// rendered again. Never touch `img` after calling this: its pixels may have moved to the worker.
export async function recolorImage(img, P) {
  if (!ready) { recolorPixels(img.data, P); return img; }
  const { width, height } = img;
  const buf = img.data.buffer;
  const out = await new Promise((resolve) => {
    const id = ++nextId;
    jobs.set(id, resolve);
    try { worker.postMessage({ id, buf, P }, [buf]); }
    catch (e) { giveUp(e.message); } // resolves this job with null too
  });
  return out ? new ImageData(new Uint8ClampedArray(out), width, height) : null;
}
