// Turns the reader's settings (theme colors + custom choices) into a palette:
// lookup tables that the recolor loop uses on every pixel.

import { hex, luma, rgbToHsl, hslToRgb } from "./color.js";

export const HUE_NAMES = ["Red", "Orange", "Yellow", "Lime", "Green", "Teal", "Cyan", "Blue", "Indigo", "Purple", "Magenta", "Pink"];

// A colored pixel belongs to one of 24 groups: 12 hues x (dark | light).
// The same function is used to detect colors and to recolor, so they always agree.
// mx, mn, c = max channel, min channel, max − min (c must be > 0).
export function colorKey(r, g, b, mx, mn, c) {
  const h = mx === r ? (g - b) / c : mx === g ? 2 + (b - r) / c : 4 + (r - g) / c;
  return ((((h + 6.25) % 6) * 2) | 0) * 2 + (mx + mn > 320 ? 1 : 0);
}

// How a colored pixel looks on the new theme before any custom change:
// dark themes flip its lightness but keep its hue; light themes tint it with the page color.
export function adapt([r, g, b], P) {
  if (P.dark) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), s = 255 - mx - mn; return [r + s, g + s, b + s]; }
  return [(r * P.mr) >> 8, (g * P.mg) >> 8, (b * P.mb) >> 8];
}

// A "nice" color for a detected color on this theme: same hue, softened to fit.
export function suggest(cl, P) {
  if (P.original) return cl.avg;
  const [h, s, l] = rgbToHsl(cl.avg);
  const bgL = rgbToHsl(P.bg)[2];
  if (P.dark) return cl.light ? hslToRgb(h, 0.3, Math.min(bgL + 0.08, 0.3)) : hslToRgb(h, Math.min(0.65, s + 0.1), 0.72);
  return cl.light ? hslToRgb(h, 0.38, Math.max(bgL - 0.07, 0.62)) : hslToRgb(h, Math.min(s, 0.55), Math.min(l, 0.4));
}

// s: { theme, bg, fg, mono, accents: { [groupKey]: "#rrggbb" } }
// clusters: the color groups found in the book (see core/detect.js).
export function buildPalette(s, clusters = []) {
  const bg = hex(s.bg), fg = hex(s.fg);
  const P = {
    bg, fg,
    dark: luma(bg) < luma(fg),
    original: s.theme === "original",
    mono: s.mono,
    lr: new Uint8Array(256), lg: new Uint8Array(256), lb: new Uint8Array(256),
    mr: bg[0] + 1, mg: bg[1] + 1, mb: bg[2] + 1,
    dr: new Int16Array(24), dg: new Int16Array(24), db: new Int16Array(24),
    targets: {},
  };
  // Gray levels: black -> text color, white -> page color, everything between blends.
  for (let i = 0; i < 256; i++) {
    P.lr[i] = Math.round(fg[0] + ((bg[0] - fg[0]) * i) / 255);
    P.lg[i] = Math.round(fg[1] + ((bg[1] - fg[1]) * i) / 255);
    P.lb[i] = Math.round(fg[2] + ((bg[2] - fg[2]) * i) / 255);
  }
  // Each detected color group is shifted so its average lands on the target color.
  for (const cl of clusters) {
    const t = s.accents[cl.key] ? hex(s.accents[cl.key]) : suggest(cl, P);
    const a = adapt(cl.avg, P);
    P.targets[cl.key] = t;
    P.dr[cl.key] = t[0] - a[0]; P.dg[cl.key] = t[1] - a[1]; P.db[cl.key] = t[2] - a[2];
  }
  // Nothing to change: the recolor loop can skip the page entirely.
  P.off = P.original && !s.mono && !Object.keys(s.accents).length;
  return P;
}
