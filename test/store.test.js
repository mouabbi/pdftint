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
