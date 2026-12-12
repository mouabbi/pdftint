// Renders sample pages small and counts their colors (the counting itself is in core/detect.js).

import { createColorCounter, samplePages } from "../core/detect.js";

// stillCurrent(): false once another book was opened, to stop early.
export async function detectColors(doc, stillCurrent) {
  const counter = createColorCounter();
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true }); // alpha on: no LCD text fringes (see pages.js)
  for (const num of samplePages(doc.numPages)) {
    if (!stillCurrent()) return null;
    const page = await doc.getPage(num);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: 400 / vp1.width });
    canvas.width = Math.max(1, Math.floor(vp.width));
    canvas.height = Math.max(1, Math.floor(vp.height));
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    counter.add(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
    page.cleanup();
  }
  return counter.result();
}
