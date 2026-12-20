// Page geometry for markers: converting between a page on screen (the viewport) and the PDF's
// own coordinates, so a marker drawn once stays on its words at any zoom or rotation.
// Pure functions on plain numbers (no DOM, no pdf.js): tested in test/notes.test.js.
//
// Conventions follow pdf.js's PageViewport:
//   view:     the page's view box [x1, y1, x2, y2] in PDF user space (pdf.js page.view)
//   rotation: the page's own /Rotate plus the reader's turn, a multiple of 90 (clockwise)
//   viewport: CSS px of the drawn page, origin at its top left, y down
//   PDF space: the unrotated page, origin at the bottom left, y up
// A rect is [x1, y1, x2, y2] with x1 <= x2 and y1 <= y2.

const round = (v) => Math.round(v * 100) / 100; // 0.01 pt: plenty, and keeps stored notes small

// The viewport of a page: { transform: [a, b, c, d, e, f], width, height }, exactly as
// pdf.js's PageViewport computes it.
export function viewport(view, rotation = 0, scale = 1) {
  const [x1, y1, x2, y2] = view;
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
  const rot = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  const [a, b, c, d] = { 0: [1, 0, 0, -1], 90: [0, 1, 1, 0], 180: [-1, 0, 0, 1], 270: [0, -1, -1, 0] }[rot];
  let ox, oy, width, height;
  if (a === 0) {
    ox = Math.abs(cy - y1) * scale; oy = Math.abs(cx - x1) * scale;
    width = (y2 - y1) * scale; height = (x2 - x1) * scale;
  } else {
    ox = Math.abs(cx - x1) * scale; oy = Math.abs(cy - y1) * scale;
    width = (x2 - x1) * scale; height = (y2 - y1) * scale;
  }
  const transform = [a * scale, b * scale, c * scale, d * scale, ox - a * scale * cx - c * scale * cy, oy - b * scale * cx - d * scale * cy];
  return { transform, width, height };
}

// PDF point -> viewport point.
export function toViewport(vp, x, y) {
  const [a, b, c, d, e, f] = vp.transform;
  return [a * x + c * y + e, b * x + d * y + f];
}

// Viewport point -> PDF point (the inverse transform).
export function toPdf(vp, x, y) {
  const [a, b, c, d, e, f] = vp.transform;
  const det = a * d - b * c;
  return [(d * (x - e) - c * (y - f)) / det, (a * (y - f) - b * (x - e)) / det];
}

// The smallest rect holding both points.
const box = ([x1, y1], [x2, y2]) => [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];

// Rotations are multiples of 90, so a rect stays a rect both ways.
export const rectToViewport = (vp, r) => box(toViewport(vp, r[0], r[1]), toViewport(vp, r[2], r[3]));
export const rectToPdf = (vp, r) => box(toPdf(vp, r[0], r[1]), toPdf(vp, r[2], r[3])).map(round);

const finite = (r) => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite);

// A selection's rects (one per text span, often overlapping or with gaps between words)
// merged into one rect per line. vertical: the text runs top to bottom on screen (a page
// turned 90 degrees). A box that spans several lines of the selection (a whole block selected
// as one rect) is dropped, as are empty ones; a line in a bigger font (a heading) is kept.
export function mergeLineRects(rects, { vertical = false } = {}) {
  // Work as if the text were horizontal: swap x and y for vertical text, and back at the end.
  const flip = (r) => (vertical ? [r[1], r[0], r[3], r[2]] : r);
  let list = (Array.isArray(rects) ? rects : []).filter(finite).map((r) => flip(box([r[0], r[1]], [r[2], r[3]])))
    .filter((r) => r[2] - r[0] > 0.01 && r[3] - r[1] > 0.01);
  if (!list.length) return [];
  const heights = list.map((r) => r[3] - r[1]).sort((a, b) => a - b);
  const median = heights[heights.length >> 1];
  const tall = (r) => r[3] - r[1] > median * 3;
  const mid = (r) => (r[1] + r[3]) / 2;
  // Tall and holding the middle of two or more other lines: a block, not a line.
  list = list.filter((r) => !tall(r) || list.filter((o) => o !== r && !tall(o) && mid(o) > r[1] && mid(o) < r[3]).length < 2);

  // Rows first: rects overlapping vertically by at least half the smaller height.
  list.sort((p, q) => p[1] + p[3] - q[1] - q[3]);
  const rows = [];
  for (const r of list) {
    const row = rows.find((w) => Math.min(w.y2, r[3]) - Math.max(w.y1, r[1]) >= Math.min(w.y2 - w.y1, r[3] - r[1]) * 0.5);
    if (row) { row.items.push(r); row.y1 = Math.min(row.y1, r[1]); row.y2 = Math.max(row.y2, r[3]); }
    else rows.push({ y1: r[1], y2: r[3], items: [r] });
  }
  // Then, left to right along each row, join rects whose gap is at most about a line's height
  // (word spaces): a wider gap is another column.
  const lines = [];
  for (const row of rows) {
    row.items.sort((p, q) => p[0] - q[0]);
    let cur = null;
    for (const r of row.items) {
      if (cur && r[0] - cur[2] <= Math.max(cur[3] - cur[1], r[3] - r[1])) {
        cur[1] = Math.min(cur[1], r[1]); cur[2] = Math.max(cur[2], r[2]); cur[3] = Math.max(cur[3], r[3]);
      } else lines.push((cur = [...r]));
    }
  }
  lines.sort((p, q) => p[1] - q[1] || p[0] - q[0]);
  return lines.map(flip);
}

// ---- finding a quote in a page's text (pdf.js getTextContent items)

// Text compared without case, spaces, or typographic variants (ligatures, curly quotes),
// since a PDF's text rarely matches what an AI or a reader types character for character.
const fold = (ch) => ch.normalize("NFKC").toLowerCase()
  .replace(/[\u2018\u2019\u201a\u2032]/g, "'").replace(/[\u201c\u201d\u201e\u2033]/g, '"')
  .replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[\u00ad\s]/g, "");

const wordChar = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

// Where a quote is on a page: { rects: one per line in PDF space, text: the page's own words
// for it }, or null if it is not there. A match that starts and ends on word boundaries, with
// a word break wherever the quote has a space, wins over an earlier one inside other words
// ("the rapist" is not found in "therapist" when both are on the page).
// items: pdf.js text content items { str, transform: [a, b, c, d, e, f], width, height, hasEOL }.
// Positions inside an item are estimated: by measure(item, text) -> width in any unit, when
// given (the browser measures with the item's font family), else by character count.
export function findQuote(items, quote, { measure } = {}) {
  // The quote folded, and where it had spaces (as positions in the folded text).
  let want = "";
  const spaces = [];
  let gap = false;
  for (const ch of String(quote ?? "")) {
    const f = fold(ch);
    if (!f) {
      if (/\s/.test(ch)) gap = true;
      continue;
    }
    if (gap && want) spaces.push(want.length);
    want += f;
    gap = false;
  }
  if (!want || !Array.isArray(items)) return null;
  // The page's folded text, and for each folded character the item and character it came from,
  // and whether a word may start there (after a space, a line end, or at a new item).
  let text = "";
  const from = [];
  const starts = [];
  items.forEach((it, i) => {
    if (typeof it?.str !== "string") return;
    gap = true;
    [...it.str].forEach((ch, j) => {
      const f = fold(ch);
      if (!f) {
        if (/\s/.test(ch)) gap = true;
        return;
      }
      for (let k = 0; k < f.length; k++) {
        from.push([i, j]);
        starts.push(gap && k === 0);
      }
      text += f;
      gap = false;
    });
    if (it.hasEOL) gap = true;
  });
  const boundary = (k) => k <= 0 || k >= text.length || starts[k] || !wordChar(text[k - 1]) || !wordChar(text[k]);
  let at = -1, loose = -1;
  for (let i = text.indexOf(want); i >= 0; i = text.indexOf(want, i + 1)) {
    if (loose < 0) loose = i;
    if (boundary(i) && boundary(i + want.length) && spaces.every((k) => boundary(i + k))) {
      at = i;
      break;
    }
  }
  if (at < 0) at = loose;
  if (at < 0) return null;
  const [i0, j0] = from[at], [i1, j1] = from[at + want.length - 1];

  const rects = [];
  let vertical = 0, found = "";
  for (let i = i0; i <= i1; i++) {
    const it = items[i];
    const chars = [...(it?.str ?? "")];
    const s = i === i0 ? j0 : 0, e = i === i1 ? j1 + 1 : chars.length;
    found += chars.slice(s, e).join("") + (it?.hasEOL && i < i1 ? " " : "");
    if (!chars.length || !Array.isArray(it.transform) || !it.transform.every(Number.isFinite)) continue;
    let fs = s / chars.length, fe = e / chars.length;
    if (measure && (s > 0 || e < chars.length)) {
      const full = measure(it, it.str);
      if (full > 0) { fs = measure(it, chars.slice(0, s).join("")) / full; fe = measure(it, chars.slice(0, e).join("")) / full; }
    }
    // Right-to-left text: pdf.js gives its characters in reading order, but the item's origin
    // is its left end, where the last character is drawn.
    if (it.dir === "rtl") [fs, fe] = [1 - fe, 1 - fs];
    rects.push(itemRect(it, fs, fe));
    if (Math.abs(it.transform[1]) > Math.abs(it.transform[0])) vertical++;
    else vertical--;
  }
  // Text running up or down the page (a page whose own /Rotate turns it upright) is merged
  // into columns rather than rows.
  const merged = mergeLineRects(rects.filter(Boolean), { vertical: vertical > 0 });
  // Reading order: PDF y grows upward, so the first line has the highest y.
  if (vertical <= 0) merged.sort((p, q) => q[3] - p[3] || p[0] - q[0]);
  return merged.length ? { rects: merged.map((r) => r.map(round)), text: found.replace(/\s+/g, " ").trim() } : null;
}

// The box of an item's text from fraction s to e of its width, ascent 0.8 and descent 0.2 of
// the font height (a usual font), along the item's own direction.
function itemRect(it, s, e) {
  const [a, b, c, d, x, y] = it.transform;
  const len = Math.hypot(a, b) || 1;
  const ux = a / len, uy = b / len; // along the baseline
  const h = Math.hypot(c, d) || it.height || 0;
  const vx = -uy, vy = ux; // up from the baseline
  const w = Number.isFinite(it.width) && it.width > 0 ? it.width : 0;
  if (!w || !h) return null;
  const pt = (t, up) => [x + ux * w * t + vx * h * up, y + uy * w * t + vy * h * up];
  const corners = [pt(s, -0.2), pt(e, -0.2), pt(e, 0.8), pt(s, 0.8)];
  const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
