// Tests for public/core/search.js: finding words in a page's text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findAll, around, searchable } from "../public/core/search.js";

const found = (text, query) => findAll(text, query).map(({ start, end }) => text.slice(start, end));

test("findAll ignores case, accents, line breaks, hyphens, ligatures and quote marks", () => {
  assert.deepEqual(found("Loss aversion. LOSS\nAVERSION again.", "loss aversion"), ["Loss aversion", "LOSS\nAVERSION"]);
  assert.deepEqual(found("Son Résumé, son re\u0301sume\u0301.", "resume"), ["Résumé", "re\u0301sume"]);
  assert.deepEqual(found("pay atten-\ntion now", "attention"), ["atten-\ntion"]);
  assert.deepEqual(found("a well-known, well known fact", "well known"), ["well-known", "well known"]);
  assert.deepEqual(found("the ef\ufb01cient of\ufb01ce", "efficient"), ["ef\ufb01cient"]);
  assert.deepEqual(found("don\u2019t panic", "don't"), ["don\u2019t"]);
  assert.deepEqual(found("soft\u00adware", "software"), ["soft\u00adware"]);
});

test("a match starts at a word, and spaces in the query are word breaks", () => {
  assert.deepEqual(found("start of the art, artful", "art"), ["art", "art"]);
  assert.deepEqual(found("aversion", "avers"), ["avers"]);
  assert.deepEqual(found("the therapist", "the rapist"), []);
  assert.deepEqual(found("(quoted) x=3", "quoted"), ["quoted"]);
  assert.deepEqual(found("我喜欢读书", "读书"), ["读书"], "scripts without spaces match anywhere");
  assert.deepEqual(found("هذا كتاب جميل", "كتاب"), ["كتاب"]);
});

test("nothing to look for, a limit, odd input", () => {
  assert.equal(searchable(" -- "), false);
  assert.equal(searchable("é"), true);
  assert.deepEqual(findAll("a - b", "-"), []);
  assert.deepEqual(findAll(undefined, "a"), []);
  assert.equal(findAll("la la la la", "la", 2).length, 2);
  assert.deepEqual(found("a.b*c (x", "b*c"), ["b*c"], "no pattern characters");
  const t0 = Date.now();
  findAll("a".repeat(200000), "a".repeat(200) + "b");
  assert.ok(Date.now() - t0 < 2000, "a crafted page stays fast");
});

test("around: one line, cut at words, with the match in it", () => {
  const text = "word ".repeat(100) + "the\nneedle here " + "tail ".repeat(100);
  const s = around(text, findAll(text, "needle")[0], 60);
  assert.match(s, /^…(word )+the needle here (tail ?)+…$/);
  assert.ok(s.length <= 64, s);
  assert.equal(around("a needle", { start: 2, end: 8 }), "a needle");
  assert.ok(around("x".repeat(5000), { start: 0, end: 5000 }, 160).length <= 162);
});
