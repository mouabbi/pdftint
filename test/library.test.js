// Tests for the pure library rules in public/core/library.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_BOOKS, legacyId, bookId, sanitizeZoom, sanitizeRecord, openRecord, progressFrom, progressOf,
  byRecent, toEvict, bookTitle, pageLabel, openedLabel, elsewhereText,
} from "../public/core/library.js";

const FP = "4f1c2a9be0d3c7a8f6e5d4c3b2a19087";

test("bookId: the pdf.js fingerprints and page count, else the old name|pages key", () => {
  assert.equal(bookId([FP, null], "a.pdf", 3), FP + "-p3");
  assert.equal(bookId([FP.toUpperCase()], "a.pdf", 3), FP + "-p3", "lowercased");
  assert.equal(bookId([FP, FP], "a.pdf", 3), FP + "-p3", "an unchanged revision adds nothing");
  // Two documents made from one original share /ID[0]: they must not share an id.
  const alice = bookId([FP, "aaaa0000aaaa0000"], "form-alice.pdf", 3);
  const bob = bookId([FP, "bbbb0000bbbb0000"], "form-bob.pdf", 9);
  assert.equal(alice, FP + "-aaaa0000aaaa0000-p3");
  assert.notEqual(alice, bob);
  assert.notEqual(bookId([FP, "aaaa0000aaaa0000"], "x.pdf", 3), bookId([FP, "bbbb0000bbbb0000"], "y.pdf", 3), "same page count, other revision");
  assert.notEqual(bookId([FP, null], "x.pdf", 3), bookId([FP, null], "y.pdf", 4), "no revision id: the page count tells them apart");
  assert.equal(bookId([FP, "junk!"], "a.pdf", 3), FP + "-p3");
  assert.equal(bookId([], "a.pdf", 3), "a.pdf|3");
  assert.equal(bookId(null, "a.pdf", 3), "a.pdf|3");
  assert.equal(bookId(["not hex!"], "a.pdf", 3), "a.pdf|3");
  assert.equal(legacyId("My book.pdf", 120), "My book.pdf|120");
});

test("sanitizeZoom: null is fit-width, numbers are clamped, junk falls back", () => {
  assert.equal(sanitizeZoom(null, 2), null);
  assert.equal(sanitizeZoom(100), 8);
  assert.equal(sanitizeZoom(0.01), 0.25);
  assert.equal(sanitizeZoom(1.5), 1.5);
  assert.equal(sanitizeZoom("2", 1), 1);
  assert.equal(sanitizeZoom(NaN, null), null);
});

test("sanitizeRecord: keeps good fields, repairs broken ones, drops records without an id", () => {
  assert.equal(sanitizeRecord(null), null);
  assert.equal(sanitizeRecord({ name: "x.pdf" }), null);
  assert.equal(sanitizeRecord({ id: "" }), null);
  const r = sanitizeRecord({
    id: FP, name: "Book.pdf", pages: 10, page: 4, frac: 0.25, zoom: 1.5, rotation: 90,
    accents: { 3: "#112233", 99: "#000000", 4: "red" }, opened: 1000, progress: 0.4, path: "C:\\b\\Book.pdf", extra: 1,
  });
  assert.deepEqual(r, {
    id: FP, name: "Book.pdf", pages: 10, page: 4, frac: 0.25, zoom: 1.5, rotation: 90,
    accents: { 3: "#112233" }, opened: 1000, progress: 0.4, path: "C:\\b\\Book.pdf",
  });
  const bad = sanitizeRecord({ id: FP, pages: 5, page: 99, frac: 7, zoom: "big", rotation: 45, accents: [], opened: -5, progress: 3, path: 7 }, 1.25);
  assert.equal(bad.page, 5, "page clamped to the book");
  assert.equal(bad.frac, 1);
  assert.equal(bad.zoom, 1.25, "broken zoom: the default");
  assert.equal(bad.rotation, 0);
  assert.deepEqual(bad.accents, {});
  assert.equal(bad.opened, 0);
  assert.equal(bad.progress, 1);
  assert.equal("path" in bad, false, "no path unless it is a string");
  assert.equal(bad.name, "Untitled.pdf");
  assert.equal(sanitizeRecord({ id: FP }, 2).zoom, 2, "missing zoom: the default for new books");
  assert.equal(sanitizeRecord({ id: FP, zoom: null }, 2).zoom, null, "fit-width is kept");
});

test("openRecord: a new book starts fresh, with the default zoom, opened now", () => {
  const r = openRecord({ id: FP, name: "New.pdf", pages: 12 }, undefined, null, 5000, 1.5);
  assert.deepEqual(r, {
    id: FP, name: "New.pdf", pages: 12, page: 1, frac: 0, zoom: 1.5, rotation: 0, accents: {}, opened: 5000, progress: 0,
  });
});

test("openRecord: a known book keeps its place, zoom, colors and rotation; name and time update", () => {
  const stored = { id: FP, name: "Old name.pdf", pages: 12, page: 7, frac: 0.5, zoom: null, rotation: 180, accents: { 2: "#abcdef" }, opened: 10, progress: 0.55 };
  const legacy = { pos: JSON.stringify({ page: 2, frac: 0 }), book: JSON.stringify({ rotation: 90 }) };
  const r = openRecord({ id: FP, name: "New name.pdf", pages: 12 }, stored, legacy, 9000, 2);
  assert.equal(r.name, "New name.pdf");
  assert.equal(r.opened, 9000);
  assert.equal(r.page, 7, "the library wins over older localStorage data");
  assert.equal(r.rotation, 180);
  assert.equal(r.zoom, null, "the book's own zoom, not the default");
  assert.deepEqual(r.accents, { 2: "#abcdef" });
  assert.equal(r.progress, 0.55);
});

test("openRecord: migrates the position, colors and rotation saved before v0.3", () => {
  const legacy = {
    pos: JSON.stringify({ page: 31, frac: 0.2 }),
    book: JSON.stringify({ accents: { 5: "#336699", bad: "#000000" }, rotation: 270 }),
  };
  const r = openRecord({ id: FP, name: "Old.pdf", pages: 40 }, undefined, legacy, 100, null);
  assert.equal(r.page, 31);
  assert.equal(r.frac, 0.2);
  assert.equal(r.rotation, 270);
  assert.deepEqual(r.accents, { 5: "#336699" });
  assert.ok(Math.abs(r.progress - 30.2 / 40) < 1e-9, "progress estimated from the page");
  assert.equal(r.id, FP, "stored under the new id");
});

test("openRecord: broken legacy data and paths", () => {
  const r = openRecord({ id: FP, name: "B.pdf", pages: 3 }, undefined, { pos: "{nope", book: "[1,2]" }, 1, null);
  assert.equal(r.page, 1);
  assert.equal(r.rotation, 0);
  const withPath = openRecord({ id: FP, name: "B.pdf", pages: 3, path: "/home/me/B.pdf" }, undefined, null, 1, null);
  assert.equal(withPath.path, "/home/me/B.pdf");
  const kept = openRecord({ id: FP, name: "B.pdf", pages: 3 }, withPath, null, 2, null);
  assert.equal(kept.path, "/home/me/B.pdf", "a path learned earlier is kept");
  const fewer = openRecord({ id: FP, name: "B.pdf", pages: 2 }, { ...withPath, page: 3 }, null, 3, null);
  assert.equal(fewer.page, 2, "a page past the end goes to the last page");
});

test("progressFrom and progressOf", () => {
  assert.equal(progressFrom(0, 1000), 0);
  assert.equal(progressFrom(500, 1000), 0.5);
  assert.equal(progressFrom(1500, 1000), 1);
  assert.equal(progressFrom(-10, 1000), 0);
  assert.equal(progressFrom(0, 0), 0, "nothing to scroll and nothing scrolled");
  assert.equal(progressFrom(5, 0), 1);
  assert.equal(progressOf(1, 0, 10), 0);
  assert.equal(progressOf(6, 0, 10), 0.5);
  assert.equal(progressOf(10, 1, 10), 1);
  assert.equal(progressOf(3, -0.4, 10), 0.2, "a gap above the page counts as its top");
  assert.equal(progressOf(1, 0, 0), 0);
});

test("byRecent: most recently opened first, stable for ties", () => {
  const books = [{ id: "b", opened: 1 }, { id: "a", opened: 1 }, { id: "c", opened: 5 }];
  assert.deepEqual(byRecent(books).map((b) => b.id), ["c", "a", "b"]);
  assert.deepEqual(books.map((b) => b.id), ["b", "a", "c"], "the input is not changed");
});

test("toEvict: over the limit, the oldest books without notes go", () => {
  const books = Array.from({ length: 6 }, (_, i) => ({ id: "b" + i, opened: i })); // b5 newest
  assert.deepEqual(toEvict(books, new Set(), 6), []);
  assert.deepEqual(toEvict(books, new Set(), 4).sort(), ["b0", "b1"]);
  assert.deepEqual(toEvict(books, new Set(["b0"]), 4), ["b1"], "books with notes are kept");
  assert.deepEqual(toEvict(books, ["b0", "b1"], 4), [], "even past the limit");
  const many = Array.from({ length: MAX_BOOKS + 3 }, (_, i) => ({ id: "x" + i, opened: i }));
  assert.deepEqual(toEvict(many, new Set()).sort(), ["x0", "x1", "x2"]);
});

test("labels: title, page, last opened", () => {
  assert.equal(bookTitle("Moby Dick.PDF"), "Moby Dick");
  assert.equal(bookTitle(""), "Untitled");
  assert.equal(pageLabel({ page: 3, pages: 20 }), "Page 3 of 20");
  assert.equal(pageLabel({ page: 3, pages: 0 }), "Page 3");

  const now = new Date(2026, 5, 15, 12, 0).getTime();
  assert.equal(openedLabel(0, now), "");
  assert.equal(openedLabel(now - 20e3, now), "Just now");
  assert.equal(openedLabel(now - 5 * 60e3, now), "5 min ago");
  assert.equal(openedLabel(new Date(2026, 5, 15, 8, 0).getTime(), now), "Today");
  assert.equal(openedLabel(new Date(2026, 5, 14, 23, 0).getTime(), now), "Yesterday");
  assert.equal(openedLabel(new Date(2026, 5, 11, 9, 0).getTime(), now), "4 days ago");
  assert.match(openedLabel(new Date(2026, 0, 3).getTime(), now, "en-US"), /^Jan 3$/);
  assert.match(openedLabel(new Date(2024, 0, 3).getTime(), now, "en-US"), /^Jan 3, 2024$/);
});

test("elsewhereText: books saved for another port", () => {
  assert.match(elsewhereText({ port: 4173, books: 12 }, "4174"), /^Your 12 books are not lost: they are saved for port 4173, and pdftint now runs on port 4174\./);
  assert.match(elsewhereText({ port: 4173, books: 1 }, "4174"), /^Your book is not lost: it is saved/);
});
