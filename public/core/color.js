// Color conversions. Pure functions: no DOM, so they run in the browser and in Node tests.
// Colors are [r, g, b] arrays with 0–255 channels.

export const isHex = (v) => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

export const hex = (h) => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

export const toHex = (c) =>
  "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");

export const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

// WCAG 2.1 relative luminance and contrast ratio (1–21) between two [r, g, b] colors.
function relLuminance([r, g, b]) {
  const lin = (v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a, b) {
  const l1 = relLuminance(a), l2 = relLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// WCAG AA for body text. Every built-in theme meets it (test/themes.test.js).
export const MIN_CONTRAST = 4.5;

// A short warning when text on page colors (two "#rrggbb") is hard to read, else "".
// The ratio is rounded down, so a ratio just under the limit never reads as "4.5:1".
export function contrastWarning(bg, fg) {
  const r = contrastRatio(hex(bg), hex(fg));
  return r < MIN_CONTRAST ? `Low contrast (${(Math.floor(r * 10) / 10).toFixed(1)}:1) — may be hard to read` : "";
}

// Returns [hue 0–360, saturation 0–1, lightness 0–1].
export function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

export function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255].map(Math.round);
}
