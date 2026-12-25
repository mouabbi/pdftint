// Tests for public/core/backup.js: the backup file, and what a restore writes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeBackup, readBackup, planRestore, restoredText, FORMAT } from "../public/core/backup.js";
import { sanitizeRecord, toEvict } from "../public/core/library.js";

const book = (id, opened, more = {}) => sanitizeRecord({ id, name: id + ".pdf", pages: 10, page: 3, opened, ...more });
const note = (id, b, updated, text = "n") => ({ id, book: b, kind: "bookmark", page: 1, color: 0, rects: [], text: "", note: text, created: 1, updated });
const scan = (b, page, text) => ({ book: b, page, text, source: "ocr" });
const NOTHING = { books: [], notes: [], pagetext: [] };

test("a backup read back gives the same library", () => {
  const marker = { ...note("m", "a", 5), kind: "marker", rects: [[1, 2, 3, 4]], text: "quoted" };
  const data = { books: [book("a", 2, { zoom: 1.5, rotation: 90, path: "/a.pdf" }), book("b", 9)], notes: [note("n", "a", 3), marker], pagetext: [scan("a", 2, "read")] };
  const back = readBackup(makeBackup({ ...data, settings: { theme: "night" } }, Date.UTC(2026, 11, 25)));
  assert.deepEqual(back.books, [data.books[1], data.books[0]], "most recent first");
  assert.deepEqual(back.notes, data.notes);
  assert.deepEqual(back.pagetext, data.pagetext);
  assert.deepEqual(back.settings, { theme: "night" });
  const plan = planRestore(back, NOTHING);
  assert.deepEqual([plan.books.length, plan.notes.length, plan.pagetext.length, plan.left], [2, 2, 1, 0]);
  const again = planRestore(back, data);
  assert.deepEqual([again.books, again.notes, again.pagetext, again.left], [[], [], [], 0], "a second time changes nothing");
});

test("other files and newer formats are refused, broken records are dropped", () => {
  for (const bad of ["", "{", "[]", "null", '{"app":"lifeos","format":1}', '{"app":"pdftint"}']) assert.throws(() => readBackup(bad), /not a pdftint backup/, bad);
  assert.throws(() => readBackup(JSON.stringify({ app: "pdftint", format: FORMAT + 1 })), /newer pdftint/);
  const back = readBackup(JSON.stringify({
    app: "pdftint", format: 1, settings: [1], evil: true,
    books: [null, { name: "no id" }, { id: "ok", page: "x", evil: 1 }],
    notes: "none",
    pagetext: [scan("a", 0, "x"), scan("a", 1, " "), { book: "a", page: 1, text: 5 }, scan("a", 1, "y".repeat(300 * 1024))],
  }));
  assert.deepEqual(back.books.map((b) => [b.id, b.page, "evil" in b]), [["ok", 1, false]]);
  assert.deepEqual([back.notes, back.settings], [[], null]);
  assert.deepEqual(back.pagetext.map((t) => t.text.length), [200 * 1024]);
});

test("where both have it, the newer one stays; nothing is ever deleted", () => {
  const here = { books: [book("a", 100, { path: "/here.pdf" }), book("c", 1)], notes: [note("n1", "a", 50, "mine"), note("n2", "a", 5, "old")], pagetext: [scan("a", 1, "mine")] };
  const file = { books: [book("a", 50, { page: 9 }), book("c", 7, { page: 8 })], notes: [note("n1", "a", 40, "older"), note("n2", "a", 6, "newer"), note("n3", "x", 1)], pagetext: [scan("a", 1, "theirs"), scan("a", 2, "more"), scan("unknown", 1, "no book")], settings: null };
  const plan = planRestore(file, here);
  assert.deepEqual(plan.books.map((b) => [b.id, b.page]), [["c", 8]], "the place read last wins");
  assert.deepEqual(plan.notes.map((n) => [n.id, n.note]), [["n2", "newer"], ["n3", "n"]]);
  assert.deepEqual(plan.pagetext, [scan("a", 2, "more")]);
  assert.equal(planRestore({ ...file, books: [book("a", 500)] }, here).books[0].path, "/here.pdf", "the file's place here is kept");
});

test("restored books take the free places only: no book here is pushed out, now or later", () => {
  const here = { books: [book("h1", 1), book("h2", 2)], notes: [], pagetext: [] };
  const file = { books: [book("f1", 10), book("f2", 20), book("n1", 5), book("n2", 4)], notes: [note("n", "n1", 1), note("m", "n2", 1)], pagetext: [scan("f1", 1, "t"), scan("n1", 1, "t")], settings: null };
  const plan = planRestore(file, here, 3);
  assert.deepEqual(plan.books.map((b) => b.id), ["n1"], "one place: a book with notes comes first");
  assert.deepEqual([plan.left, plan.notes.length], [3, 2], "notes come back even when their book does not fit");
  assert.deepEqual(plan.pagetext.map((t) => t.book), ["n1"], "no text for a book that is not in the list");
  assert.equal(restoredText(plan), "Restored 1 book, 2 notes and markers and the text of 1 scanned page. 3 books did not fit in the list.");
  // The rule that forgets books must find nothing to forget, whatever is free and has notes.
  for (let max = 1; max <= 8; max++) {
    for (const ours of [[], ["h1"], ["h1", "h2"]]) {
      const h = { ...here, notes: ours.map((id) => note("o" + id, id, 1)) };
      const p = planRestore(file, h, max);
      const noted = [...h.notes, ...p.notes].map((n) => n.book);
      const before = toEvict(h.books, noted, max);
      assert.deepEqual(toEvict([...h.books, ...p.books], noted, max), before, `max ${max}, ${ours.length} with notes`);
    }
  }
});

test("a big library with notes comes back whole in an empty browser", () => {
  const books = Array.from({ length: 9 }, (_, i) => book("b" + i, i + 1));
  const plan = planRestore({ books, notes: books.slice(0, 7).map((b) => note("n" + b.id, b.id, 1)), pagetext: [], settings: null }, NOTHING, 5);
  assert.deepEqual([plan.books.length, plan.left], [7, 2], "every book with notes, even past the limit");
});

test("the same record twice in a file: the newest is used", () => {
  const plan = planRestore({ books: [book("a", 1), book("a", 9)], notes: [note("n", "a", 9, "new"), note("n", "a", 1, "old")], pagetext: [], settings: null }, NOTHING);
  assert.deepEqual(plan.books.map((b) => b.opened), [9]);
  assert.deepEqual(plan.notes.map((n) => n.note), ["new"]);
  assert.equal(restoredText({ books: [], notes: [], pagetext: [], left: 0 }), "Everything in this backup is already here.");
});
