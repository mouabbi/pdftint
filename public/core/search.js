// Finding words in a page's text, for the AI's search_book and for quotes on scanned pages
// (text saved by save_page_text). Pure functions, tested in test/search.test.js.
//
// Case, accents, ligatures, line breaks, hyphens and the kind of quote mark do not matter:
// "resume" finds "Résumé", "attention" finds "atten-\ntion". A match starts at the start of a
// word and may end inside one: "avers" finds "aversion", "art" does not find "start".

const DASH = "\\-\\u2010-\\u2015\\u2212";
const GAP = new RegExp(`[\\s${DASH}]`, "u");
const DROP = new RegExp(`[\\p{M}\\u00ad\\s${DASH}]`, "gu");
const WORD = /[\p{L}\p{N}]/u;
// Scripts written without spaces: a match may start anywhere.
const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

const foldChar = (ch) => ch.normalize("NFKD").toLowerCase()
  .replace(/[\u2018\u2019\u201a\u2032]/g, "'").replace(/[\u201c\u201d\u201e\u2033]/g, '"')
  .replace(DROP, "");

// text: the folded text; at[k]: where folded character k starts in the original; end[k]: where
// that original character ends; starts[k]: whether a word may start there.
function fold(s) {
  let text = "", gap = true, last = "", i = 0;
  const at = [], end = [], starts = [];
  for (const ch of s) {
    const f = foldChar(ch);
    if (f) {
      const start = gap || !WORD.test(last) || !WORD.test(f) || NO_SPACES.test(ch);
      for (let k = 0; k < f.length; k++) {
        at.push(i);
        end.push(i + ch.length);
        starts.push(k === 0 && start);
      }
      text += f;
      last = f[f.length - 1];
      gap = false;
    } else if (GAP.test(ch)) gap = true;
    i += ch.length;
  }
  return { text, at, end, starts };
}

// Whether a query has something to look for (letters or digits).
export const searchable = (query) => typeof query === "string" && WORD.test(foldChar(query));

// Every place `query` is in `text`: [{ start, end }], positions in the original text.
export function findAll(text, query, max = Infinity) {
  if (typeof text !== "string" || !searchable(query)) return [];
  const want = fold(query);
  const page = fold(text);
  // Where the query has a space or hyphen, the text needs the start of a word too, so "the
  // rapist" does not find "therapist".
  const breaks = want.starts.flatMap((s, k) => (s && k > 0 ? [k] : []));
  const out = [];
  let from = 0;
  while (out.length < max) {
    const i = page.text.indexOf(want.text, from);
    if (i < 0) break;
    if (page.starts[i] && breaks.every((k) => page.starts[i + k])) {
      out.push({ start: page.at[i], end: page.end[i + want.text.length - 1] });
      from = i + want.text.length;
    } else from = i + 1;
  }
  return out;
}

// The words around a match, on one line, at most about `max` characters.
export function around(text, { start, end }, max = 160) {
  const line = (s) => s.replace(/\s+/g, " ");
  const found = line(text.slice(start, end)).slice(0, max);
  const side = Math.max(0, Math.floor((max - found.length) / 2));
  // A little more than needed, then cut at a word.
  let before = line(text.slice(Math.max(0, start - side * 2), start));
  let after = line(text.slice(end, end + side * 2));
  if (before.length > side) before = "…" + before.slice(-side).replace(/^\S*\s/, "");
  else if (start - side * 2 > 0) before = "…" + before;
  if (after.length > side) after = after.slice(0, side).replace(/\s\S*$/, "") + "…";
  else if (end + side * 2 < text.length) after += "…";
  return (before + found + after).trim();
}
