// Tests for the pure color logic in public/core/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hex, toHex, luma, rgbToHsl, hslToRgb } from "../public/core/color.js";
import { colorKey, buildPalette, HUE_NAMES } from "../public/core/palette.js";
import { recolorPixels } from "../public/core/recolor.js";
import { createColorCounter, samplePages } from "../public/core/detect.js";

const SEPIA = { theme: "sepia", bg: "#f4ecd8", fg: "#5b4636", mono: false, accents: {} };
const NIGHT = { theme: "night", bg: "#141414", fg: "#cfcfcf", mono: false, accents: {} };
const ORIGINAL = { theme: "original", bg: "#ffffff", fg: "#000000", mono: false, accents: {} };

const key = ([r, g, b]) => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return colorKey(r, g, b, mx, mn, mx - mn);
};
// Pixel data: one RGBA pixel per color, repeated `times` times.
const pixels = (colors, times = 1) => {
  const d = new Uint8ClampedArray(colors.length * times * 4);
  let i = 0;
  for (let t = 0; t < times; t++) for (const [r, g, b] of colors) { d[i++] = r; d[i++] = g; d[i++] = b; d[i++] = 255; }
  return d;
};
const close = (a, b, tol = 2) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

test("hex and toHex round-trip", () => {
  assert.deepEqual(hex("#f4ecd8"), [244, 236, 216]);
  assert.equal(toHex([244, 236, 216]), "#f4ecd8");
  assert.equal(toHex([300, -5, 127.6]), "#ff0080", "clamps and rounds");
});

test("luma: white is bright, black is dark, green brighter than blue", () => {
  assert.equal(Math.round(luma([255, 255, 255])), 255);
  assert.equal(luma([0, 0, 0]), 0);
  assert.ok(luma([0, 255, 0]) > luma([0, 0, 255]));
});

test("rgbToHsl and hslToRgb round-trip", () => {
  for (const c of [[255, 0, 0], [0, 128, 255], [91, 70, 54], [200, 200, 200], [12, 200, 90]]) {
    assert.ok(close(hslToRgb(...rgbToHsl(c)), c), `round-trip ${c}`);
  }
  assert.deepEqual(rgbToHsl([255, 0, 0]), [0, 1, 0.5]);
});

test("colorKey: 24 groups, hue in the high bits, light/dark in the low bit", () => {
  assert.equal(HUE_NAMES[key([200, 0, 0]) >> 1], "Red");
  assert.equal(HUE_NAMES[key([0, 160, 0]) >> 1], "Green");
  assert.equal(HUE_NAMES[key([0, 60, 230]) >> 1], "Blue");
  assert.equal(key([200, 0, 0]) & 1, 0, "dark red is a dark color");
  assert.equal(key([255, 200, 200]) & 1, 1, "pink-ish light red is a light color");
  for (let h = 0; h < 360; h += 7) {
    const k = key(hslToRgb(h, 0.8, 0.5));
    assert.ok(k >= 0 && k < 24, `key in range for hue ${h}`);
  }
});

test("buildPalette: black maps to text color, white to page color", () => {
  const P = buildPalette(SEPIA);
  assert.deepEqual([P.lr[0], P.lg[0], P.lb[0]], hex(SEPIA.fg));
  assert.deepEqual([P.lr[255], P.lg[255], P.lb[255]], hex(SEPIA.bg));
  assert.equal(P.dark, false);
  assert.equal(buildPalette(NIGHT).dark, true);
});

test("buildPalette: original theme with no changes turns recoloring off", () => {
  assert.equal(buildPalette(ORIGINAL).off, true);
  assert.equal(buildPalette({ ...ORIGINAL, mono: true }).off, false);
  assert.equal(buildPalette(SEPIA).off, false);
});

test("recolorPixels: gray levels go to the theme's page and text colors", () => {
  const d = pixels([[255, 255, 255], [0, 0, 0]]);
  assert.equal(recolorPixels(d, buildPalette(NIGHT)), true);
  assert.deepEqual([...d.slice(0, 3)], hex(NIGHT.bg), "white page becomes the night page color");
  assert.deepEqual([...d.slice(4, 7)], hex(NIGHT.fg), "black text becomes the night text color");
  assert.equal(d[3], 255, "alpha is untouched");
});

test("recolorPixels: does nothing when the palette is off", () => {
  const d = pixels([[10, 120, 30]]);
  assert.equal(recolorPixels(d, buildPalette(ORIGINAL)), false);
  assert.deepEqual([...d.slice(0, 3)], [10, 120, 30]);
});

test("recolorPixels: a detected color lands on the chosen color", () => {
  const red = [200, 20, 20];
  const cluster = { key: key(red), light: false, share: 0.1, avg: red };
  const P = buildPalette({ ...NIGHT, accents: { [cluster.key]: "#00ff00" } }, [cluster]);
  const d = pixels([red]);
  recolorPixels(d, P);
  assert.ok(close([...d.slice(0, 3)], [0, 255, 0], 3), `got ${[...d.slice(0, 3)]}`);
});

test("recolorPixels: mono turns colors into text color shades", () => {
  const d = pixels([[0, 0, 255]]);
  const P = buildPalette({ ...SEPIA, mono: true });
  recolorPixels(d, P);
  const y = (0 * 54 + 0 * 183 + 255 * 19) >> 8;
  assert.deepEqual([...d.slice(0, 3)], [P.lr[y], P.lg[y], P.lb[y]]);
});

test("samplePages: at most 16 pages, in range, skips the cover of long books", () => {
  assert.deepEqual(samplePages(1), [1]);
  assert.deepEqual(samplePages(3), [1, 2, 3]);
  const long = samplePages(500);
  assert.equal(long.length, 16);
  assert.equal(long[0], 3);
  assert.equal(long.at(-1), 500);
  assert.ok(long.every((n) => n >= 1 && n <= 500));
});

test("color counter finds page color, text color and color groups", () => {
  const counter = createColorCounter();
  // Mostly cream paper, some dark text, a few red and blue pixels, one speck of green.
  counter.add(pixels([[250, 245, 230]], 800));
  counter.add(pixels([[20, 20, 20]], 150));
  counter.add(pixels([[210, 30, 30]], 40));
  counter.add(pixels([[20, 110, 230]], 10));
  counter.add(pixels([[0, 200, 0]], 0));
  const { paper, text, clusters } = counter.result();
  assert.deepEqual(paper, [250, 245, 230]);
  assert.deepEqual(text, [20, 20, 20]);
  assert.deepEqual(clusters.map((c) => HUE_NAMES[c.key >> 1]), ["Red", "Blue"], "sorted by share");
  assert.deepEqual(clusters[0].avg, [210, 30, 30]);
  assert.ok(Math.abs(clusters[0].share - 0.04) < 1e-9);
});

test("color counter keeps thin colored text: a small dark group next to its light twin", () => {
  const counter = createColorCounter();
  counter.add(pixels([[255, 255, 255]], 10000));
  counter.add(pixels([[20, 90, 230]], 4)); // dark blue core: 0.04%, a speck on its own
  counter.add(pixels([[130, 180, 250]], 12)); // light blue antialiased edges: 0.12%
  const names = counter.result().clusters.map((c) => (c.light ? "Light " : "") + HUE_NAMES[c.key >> 1]);
  assert.deepEqual(names.sort(), ["Blue", "Light Blue"]);
});

test("color counter ignores specks and handles an empty input", () => {
  const counter = createColorCounter();
  counter.add(pixels([[255, 255, 255]], 10000));
  counter.add(pixels([[0, 200, 0]], 2)); // 0.02%: below the 0.08% threshold
  assert.deepEqual(counter.result().clusters, []);
  assert.deepEqual(createColorCounter().result(), { paper: [255, 255, 255], text: [0, 0, 0], clusters: [] });
});
