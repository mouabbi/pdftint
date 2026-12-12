// Tests for the pure color logic in public/core/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hex, isHex, toHex, luma, contrastRatio, contrastWarning, MIN_CONTRAST, rgbToHsl, hslToRgb } from "../public/core/color.js";
import { colorKey, buildPalette, sanitizeSettings, sanitizeAccents, sanitizeBook, colorsDiffer, HUE_NAMES } from "../public/core/palette.js";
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

test("isHex and contrastRatio validate hex colors and WCAG contrast", () => {
  assert.equal(isHex("#f4ecd8"), true);
  assert.equal(isHex("#ABCDEF"), true);
  assert.equal(isHex("#fff"), false);
  assert.equal(isHex("f4ecd8"), false);
  assert.equal(isHex(null), false);

  assert.equal(Math.round(contrastRatio([0, 0, 0], [255, 255, 255])), 21);
  assert.equal(contrastRatio([120, 80, 40], [120, 80, 40]), 1);
  assert.equal(contrastRatio([10, 20, 30], [240, 230, 210]), contrastRatio([240, 230, 210], [10, 20, 30]));
});

test("sanitizeSettings validates fields and discards corrupted entries", () => {
  const defaults = {
    theme: "sepia", bg: "#f4ecd8", fg: "#5b4636", mono: false,
    accents: {}, zoom: null, brightness: 100, warmth: 0,
  };
  assert.deepEqual(sanitizeSettings(null, defaults), defaults);
  assert.deepEqual(sanitizeSettings([], defaults), defaults);

  const cleaned = sanitizeSettings({
    theme: "",
    bg: "bad",
    fg: "#112233",
    mono: "yes",
    accents: { 0: "#aa0000", 23: "#00aa00", 24: "#111111", foo: "#222222", 5: "not-hex" },
    zoom: 99,
    brightness: 10,
    warmth: 150.4,
  }, defaults);
  assert.deepEqual(cleaned, {
    theme: "sepia",
    bg: "#f4ecd8",
    fg: "#112233",
    mono: false,
    accents: { 0: "#aa0000", 23: "#00aa00" },
    zoom: 8,
    brightness: 50,
    warmth: 100,
  });

  const keptZoom = sanitizeSettings({ zoom: 1.5, brightness: 85.4, warmth: 40 }, defaults);
  assert.equal(keptZoom.zoom, 1.5);
  assert.equal(keptZoom.brightness, 85);
  assert.equal(keptZoom.warmth, 40);
});

test("recolorPixels clamps shifted accent channels before anti-aliased edge blending", () => {
  // Choose an edge pixel whose chroma c = 32 (wgt = 128, half-blend with gray R,G,B)
  // and a huge positive/negative delta so cr/cg/cb would overshoot [0, 255] if unclamped.
  const redEdge = [160, 128, 128]; // mx - mn = 32 -> wgt = 128
  const cluster = { key: key([200, 20, 20]), light: false, share: 0.1, avg: [200, 20, 20] };
  const P = buildPalette({ ...ORIGINAL, theme: "custom", accents: { [cluster.key]: "#ffffff" } }, [cluster]);
  // Force an extreme delta on red to test clamping before blending.
  P.dr[cluster.key] = 200;
  P.dg[cluster.key] = -250;
  const d = pixels([redEdge]);
  recolorPixels(d, P);
  const y = (redEdge[0] * 54 + redEdge[1] * 183 + redEdge[2] * 19) >> 8;
  const baseR = P.lr[y], baseG = P.lg[y];
  const expectedR = baseR + (((255 - baseR) * 128) >> 8);
  const expectedG = baseG + (((0 - baseG) * 128) >> 8);
  assert.equal(d[0], expectedR);
  assert.equal(d[1], expectedG);
});

test("contrastWarning flags page/text colors below WCAG AA, and only those", () => {
  assert.equal(MIN_CONTRAST, 4.5);
  assert.equal(contrastWarning("#ffffff", "#000000"), "");
  assert.equal(contrastWarning("#f4ecd8", "#5b4636"), "", "the default sepia theme passes");
  const w = contrastWarning("#ffffff", "#aaaaaa");
  assert.match(w, /^Low contrast \(2\.[0-9]:1\) — may be hard to read$/);
  // #767676 on white is 4.54:1 (passes); #777777 is 4.48:1 and must not be shown as "4.5:1".
  assert.equal(contrastWarning("#ffffff", "#767676"), "");
  assert.equal(contrastWarning("#ffffff", "#777777"), "Low contrast (4.4:1) — may be hard to read");
  assert.equal(contrastWarning("#000000", "#000000"), "Low contrast (1.0:1) — may be hard to read");
});

test("sanitizeAccents and sanitizeBook keep only valid per-book data", () => {
  assert.deepEqual(sanitizeAccents({ 0: "#aa0000", 23: "#00aa00", 24: "#111111", x: "#222222", 3: "red" }), { 0: "#aa0000", 23: "#00aa00" });
  assert.deepEqual(sanitizeAccents(["#aa0000"]), {});
  assert.deepEqual(sanitizeBook(null), { accents: {}, rotation: 0 });
  assert.deepEqual(sanitizeBook({ accents: { 5: "#123456" }, rotation: 270 }), { accents: { 5: "#123456" }, rotation: 270 });
  assert.equal(sanitizeBook({ rotation: 45 }).rotation, 0);
  assert.equal(sanitizeBook({ rotation: "90" }).rotation, 0);
});

test("colorsDiffer spots any pending edit of the colors panel", () => {
  const base = { ...SEPIA, accents: { 3: "#112233" }, zoom: 1, brightness: 80 };
  assert.equal(colorsDiffer(base, structuredClone(base)), false);
  assert.equal(colorsDiffer(base, { ...base, zoom: 2, brightness: 100 }), false, "zoom and eye comfort are not drafts");
  assert.equal(colorsDiffer(base, { ...base, bg: "#ffffff" }), true);
  assert.equal(colorsDiffer(base, { ...base, fg: "#000000" }), true);
  assert.equal(colorsDiffer(base, { ...base, theme: "custom" }), true);
  assert.equal(colorsDiffer(base, { ...base, mono: true }), true);
  assert.equal(colorsDiffer(base, { ...base, accents: {} }), true);
  assert.equal(colorsDiffer(base, { ...base, accents: { 3: "#112244" } }), true);
  assert.equal(colorsDiffer(base, { ...base, accents: { 4: "#112233" } }), true);
});
