// The hot loop: runs on every rendered page. Plain integer math, no allocations.

import { colorKey } from "./palette.js";

// d: RGBA pixel data (ImageData.data, a Uint8ClampedArray), changed in place.
// P: a palette from buildPalette(). Returns false when the palette changes nothing.
export function recolorPixels(d, P) {
  if (P.off) return false;
  const { lr, lg, lb, mr, mg, mb, dr, dg, db, dark, mono } = P;
  for (let i = 0, n = d.length; i < n; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const y = (r * 54 + g * 183 + b * 19) >> 8;
    let R = lr[y], G = lg[y], B = lb[y];
    if (!mono) {
      const mx = r > g ? (r > b ? r : b) : g > b ? g : b;
      const mn = r < g ? (r < b ? r : b) : g < b ? g : b;
      const c = mx - mn;
      if (c > 16) {
        let cr, cg, cb;
        if (dark) { const s = 255 - mx - mn; cr = r + s; cg = g + s; cb = b + s; }
        else { cr = (r * mr) >> 8; cg = (g * mg) >> 8; cb = (b * mb) >> 8; }
        const k = colorKey(r, g, b, mx, mn, c);
        cr += dr[k]; cg += dg[k]; cb += db[k];
        // Clamp shifted color before blending so anti-aliased edges do not overshoot.
        cr = cr < 0 ? 0 : cr > 255 ? 255 : cr;
        cg = cg < 0 ? 0 : cg > 255 ? 255 : cg;
        cb = cb < 0 ? 0 : cb > 255 ? 255 : cb;
        const wgt = c >= 48 ? 256 : (c - 16) << 3; // fade in, so anti-aliased edges stay smooth
        R += ((cr - R) * wgt) >> 8; G += ((cg - G) * wgt) >> 8; B += ((cb - B) * wgt) >> 8;
      }
    }
    d[i] = R; d[i + 1] = G; d[i + 2] = B;
  }
  return true;
}
