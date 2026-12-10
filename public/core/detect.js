// Finds a book's colors from sample pages: page color, text color, and the color groups used.

import { luma } from "./color.js";
import { colorKey } from "./palette.js";

// Which pages to sample: up to 16, spread through the book, skipping the cover of long books.
export function samplePages(n) {
  const start = n > 20 ? 3 : 1;
  const count = Math.min(16, n - start + 1);
  const picks = new Set();
  for (let i = 0; i < count; i++) picks.add(Math.round(start + (i * (n - start)) / Math.max(1, count - 1)));
  return [...picks];
}

// Feed it RGBA pixel data with add(), then read the result().
export function createColorCounter() {
  const nCount = new Uint32Array(4096), nSum = new Float64Array(4096 * 3); // grays, 16 levels per channel
  const cCount = new Float64Array(24), cSum = new Float64Array(24 * 3); // the 24 color groups
  let total = 0;

  function add(d) {
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
      if (c >= 32) {
        const k = colorKey(r, g, b, mx, mn, c);
        cCount[k]++; cSum[k * 3] += r; cSum[k * 3 + 1] += g; cSum[k * 3 + 2] += b;
      } else {
        const q = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
        nCount[q]++; nSum[q * 3] += r; nSum[q * 3 + 1] += g; nSum[q * 3 + 2] += b;
      }
    }
    total += d.length / 4;
  }

  function result() {
    const avgN = (q) => [nSum[q * 3] / nCount[q], nSum[q * 3 + 1] / nCount[q], nSum[q * 3 + 2] / nCount[q]].map(Math.round);
    let paperQ = 0, textQ = -1;
    for (let q = 0; q < 4096; q++) {
      if (nCount[q] > nCount[paperQ]) paperQ = q;
      if (nCount[q] && luma(avgN(q)) < 100 && (textQ < 0 || nCount[q] > nCount[textQ])) textQ = q;
    }
    const clusters = [];
    for (let k = 0; k < 24; k++) {
      // Ignore specks. Thin colored text (a link) is mostly antialiased edge pixels that land in
      // the light group of its hue, so judge a group together with its light/dark twin (k ^ 1).
      const pair = (cCount[k] + cCount[k ^ 1]) / total;
      if (!total || pair < 0.0008 || cCount[k] / total < 0.00025) continue;
      clusters.push({
        key: k,
        light: (k & 1) === 1,
        share: cCount[k] / total,
        avg: [cSum[k * 3] / cCount[k], cSum[k * 3 + 1] / cCount[k], cSum[k * 3 + 2] / cCount[k]].map(Math.round),
      });
    }
    clusters.sort((a, b) => b.share - a.share);
    return {
      paper: nCount[paperQ] ? avgN(paperQ) : [255, 255, 255],
      text: textQ >= 0 ? avgN(textQ) : [0, 0, 0],
      clusters: clusters.slice(0, 10),
    };
  }

  return { add, result };
}
