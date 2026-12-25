// public/store/db.js without IndexedDB (as in Node): the in-memory fallback must behave like
// the real stores, including key-range deletes on array keys.

import { test } from "node:test";
import assert from "node:assert/strict";

const warn = console.warn;
console.warn = () => {}; // "browser storage unavailable": expected here
const db = await import("../public/store/db.js");
console.warn = warn;

test("db fallback: delPrefix drops every page of one book only", async () => {
  for (const [book, page] of [["a", 1], ["a", 2], ["ab", 1], ["b", 7]]) {
    assert.equal(await db.put("pagetext", { book, page, text: `${book}${page}`, source: "ocr" }), true);
  }
  assert.equal((await db.get("pagetext", ["a", 2])).text, "a2");
  assert.equal(await db.delPrefix("pagetext", "a"), true);
  const left = (await db.all("pagetext")).map((r) => r.book + r.page).sort();
  assert.deepEqual(left, ["ab1", "b7"]);
  assert.equal(await db.durable(), false);
});

test("db fallback: update changes a record in place, or leaves a missing one alone", async () => {
  await db.put("books", { id: "u1", page: 1, zoom: 2 });
  assert.equal(await db.update("books", "u1", (old) => old && { ...old, page: 5 }), true);
  assert.deepEqual(await db.get("books", "u1"), { id: "u1", page: 5, zoom: 2 });
  assert.equal(await db.update("books", "gone", (old) => old && { ...old, page: 5 }), false);
  assert.equal(await db.get("books", "gone"), undefined, "not brought back");
});

test("db fallback: byPrefix reads every page of one book", async () => {
  for (const [book, page] of [["p", 1], ["p", 2], ["pq", 1]]) await db.put("pagetext", { book, page, text: "t", source: "ocr" });
  assert.deepEqual((await db.byPrefix("pagetext", "p")).map((r) => r.page).sort(), [1, 2]);
});

test("books: removing or evicting a book drops its thumbnail, handle and page text, never its notes", async () => {
  globalThis.window ??= new EventTarget();
  globalThis.CustomEvent ??= class extends Event {};
  const books = await import("../public/store/books.js");
  const { MAX_BOOKS } = await import("../public/core/library.js");
  const seed = async (id, opened) => {
    await db.put("books", { id, name: id + ".pdf", pages: 3, page: 1, opened });
    await db.put("thumbs", { id, blob: "x" });
    await db.put("handles", { id, handle: "h" });
    await db.put("pagetext", { book: id, page: 2, text: "t", source: "ocr" });
  };
  const count = async (id) => ({
    books: (await db.all("books")).filter((r) => r.id === id).length,
    thumbs: (await db.all("thumbs")).filter((r) => r.id === id).length,
    handles: (await db.all("handles")).filter((r) => r.id === id).length,
    pagetext: (await db.all("pagetext")).filter((r) => r.book === id).length,
    notes: (await db.all("notes")).filter((r) => r.book === id).length,
  });
  const none = { books: 0, thumbs: 0, handles: 0, pagetext: 0 };

  await seed("rm", 1);
  await db.put("notes", { id: "n-rm", book: "rm", kind: "bookmark", page: 1, created: 1, updated: 1 });
  const undo = await books.removeBook("rm");
  assert.deepEqual(await count("rm"), { ...none, notes: 1 });
  assert.equal(await books.removeBook("rm"), null, "already gone");
  await books.restoreBook(undo);
  assert.deepEqual(await count("rm"), { books: 1, thumbs: 1, handles: 1, pagetext: 1, notes: 1 });

  // Over the limit (the oldest ones past MAX_BOOKS): a book without notes goes, with everything.
  await seed("old", 2);
  for (let i = 0; i < MAX_BOOKS; i++) await db.put("books", { id: "b" + i, name: "b" + i, pages: 1, page: 1, opened: 1000 + i });
  await books.evict();
  assert.deepEqual(await count("old"), { ...none, notes: 0 });
  assert.equal((await count("rm")).books, 1, "a book with notes is kept");
});

test("db fallback: putMany adds and replaces", async () => {
  await db.put("notes", { id: "p1", book: "b", note: "old" });
  assert.equal(await db.putMany("notes", [{ id: "p1", book: "b", note: "new" }, { id: "p2", book: "b", note: "two" }]), true);
  assert.deepEqual((await db.byIndex("notes", "book", "b")).filter((n) => /^p/.test(n.id)).map((n) => n.note).sort(), ["new", "two"]);
  assert.equal(await db.putMany("notes", []), true);
});
