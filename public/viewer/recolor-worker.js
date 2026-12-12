// Module worker: recolors page pixels off the main thread, so scrolling stays smooth while
// big pages are recolored. The pixel buffer is transferred both ways, never copied.
// Message in: { id, buf: ArrayBuffer (RGBA), P: palette }. Out: { id, buf } or { id, buf, error }.

import { recolorPixels } from "../core/recolor.js";

self.onmessage = ({ data: { id, buf, P } }) => {
  try {
    recolorPixels(new Uint8ClampedArray(buf), P);
    self.postMessage({ id, buf }, [buf]);
  } catch (e) {
    self.postMessage({ id, buf, error: String(e?.message || e) }, [buf]);
  }
};

// Tells the page this worker loaded: until then the page recolors on its own thread.
self.postMessage({ ready: true });
