// Tests for the pure helpers of the AI assistant's tools in public/core/assistant.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  looksScanned,
  joinText, onlyKeys, intArg, strArg, pageTextArg, mirrorSnapshot, hashText, MAX_PAGE_TEXT,
} from "../public/core/assistant.js";

test("joinText: items in order, line breaks where pdf.js saw them, tidy whitespace", () => {
  const items = [
    { str: "Chapter 1", hasEOL: true },
    { str: "", hasEOL: true },
    { str: "", hasEOL: true },
    { str: "", hasEOL: true },
    { str: "It was a ", hasEOL: false },
    { type: "beginMarkedContent" },
    { str: "dark night.   ", hasEOL: true },
    { str: "The end", hasEOL: false },
  ];
  assert.equal(joinText(items), "Chapter 1\n\nIt was a dark night.\nThe end");
  assert.equal(joinText([]), "");
  assert.equal(joinText([{ str: "  ", hasEOL: true }, { str: "\u00a0" }]), "", "whitespace only: a scanned page");
  assert.equal(joinText(null), "");
});

test("onlyKeys: unknown arguments are refused", () => {
  assert.deepEqual(onlyKeys({ page: 1 }, ["page"]), { page: 1 });
  assert.throws(() => onlyKeys({ page: 1, x: 2 }, ["page"]), /Unknown argument "x"/);
  assert.throws(() => onlyKeys(null, []), /must be an object/);
  assert.throws(() => onlyKeys([], []), /must be an object/);
});

test("intArg: integers in range, a fallback when missing, else required", () => {
  assert.equal(intArg({ page: 3 }, "page", { max: 5 }), 3);
  assert.equal(intArg({}, "page", { max: 5, fallback: 2 }), 2);
  assert.throws(() => intArg({}, "page", { max: 5 }), /"page" is required/);
  assert.throws(() => intArg({ page: 6 }, "page", { max: 5 }), /from 1 to 5/);
  assert.throws(() => intArg({ page: 0 }, "page", { max: 5 }), /from 1 to 5/);
  assert.throws(() => intArg({ page: 1.5 }, "page"), /integer/);
  assert.throws(() => intArg({ page: "2" }, "page"), /integer/);
  assert.equal(intArg({ color: 0 }, "color", { min: 0, max: 3, fallback: 0 }), 0);
});

test("strArg and pageTextArg: strings with limits", () => {
  assert.equal(strArg({ a: "x" }, "a", { max: 3 }), "x");
  assert.equal(strArg({}, "a"), undefined);
  assert.throws(() => strArg({}, "a", { required: true }), /required/);
  assert.throws(() => strArg({ a: 1 }, "a"), /string/);
  assert.throws(() => strArg({ a: "abcd" }, "a", { max: 3 }), /at most 3/);
  assert.throws(() => strArg({ a: "  " }, "a", { empty: false }), /not be empty/);
  assert.equal(pageTextArg({ text: "Hello" }), "Hello");
  assert.throws(() => pageTextArg({}), /required/);
  assert.throws(() => pageTextArg({ text: " " }), /not be empty/);
  // The cap counts bytes: 3 bytes per character here.
  assert.throws(() => pageTextArg({ text: "€".repeat(MAX_PAGE_TEXT / 3 + 1) }), /at most 200 KB/);
});

test("mirrorSnapshot: only what MCP needs, broken records dropped", () => {
  const books = [
    { id: "a", name: "A.pdf", pages: 10, page: 3, frac: 0.2, zoom: 1.5, rotation: 90, accents: { 1: "#ff0000" }, opened: 5, progress: 0.23456, path: "C:/b/A.pdf" },
    { id: "b", name: "B.pdf", pages: 2, page: 1, frac: 0, zoom: null, rotation: 0, accents: {}, opened: 4, progress: 0 },
    { name: "no id" },
  ];
  const notes = [
    { id: "n1", book: "a", kind: "marker", page: 3, color: 1, rects: [[1, 2, 3, 4]], text: "quote", note: "mine", created: 1, updated: 2 },
    { id: "n2", kind: "bookmark", page: 1 }, // no book
    null,
  ];
  const snap = mirrorSnapshot(books, notes);
  assert.deepEqual(snap.books, [
    { id: "a", name: "A.pdf", pages: 10, page: 3, progress: 0.23, opened: 5, path: "C:/b/A.pdf" },
    { id: "b", name: "B.pdf", pages: 2, page: 1, progress: 0, opened: 4 },
  ]);
  assert.deepEqual(snap.notes, [{ id: "n1", book: "a", kind: "marker", page: 3, color: 1, text: "quote", note: "mine", created: 1, updated: 2 }]);
  assert.deepEqual(mirrorSnapshot(null, undefined), { books: [], notes: [] });
});

test("mirrorSnapshot: over the size cap, the most recently edited notes are kept", () => {
  const notes = Array.from({ length: 50 }, (_, i) => ({ id: "n" + i, book: "a", kind: "bookmark", page: 1, color: 0, text: "", note: "x".repeat(100), created: i, updated: i }));
  const snap = mirrorSnapshot([{ id: "a", name: "A.pdf", pages: 1, page: 1, opened: 1, progress: 0 }], notes, 2000);
  assert.ok(snap.notes.length > 0 && snap.notes.length < 50);
  assert.equal(snap.notes[0].id, "n49");
  assert.ok(new TextEncoder().encode(JSON.stringify(snap)).length <= 2000);
});

test("hashText: same text, same hash; any change, another one", () => {
  assert.equal(hashText("abc"), hashText("abc"));
  assert.notEqual(hashText("abc"), hashText("abd"));
  assert.notEqual(hashText(""), hashText("a"));
});

test("looksScanned: an empty page next to another empty page, or a one-page PDF", () => {
  const seen = new Map([[1, true], [2, false], [3, true], [4, true], [6, true]]);
  assert.equal(looksScanned(seen, 1, 10), false, "a cover without text");
  assert.equal(looksScanned(seen, 2, 10), false, "a page with text");
  assert.equal(looksScanned(seen, 3, 10), true);
  assert.equal(looksScanned(seen, 4, 10), true);
  assert.equal(looksScanned(seen, 6, 10), false, "a lone figure page (5 not drawn yet)");
  assert.equal(looksScanned(new Map([[1, true]]), 1, 1), true, "a one-page scan");
  assert.equal(looksScanned(new Map(), 1, 1), false);
});
