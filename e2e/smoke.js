// Browser smoke test: starts the local server with the sample book, opens it in headless
// Chromium, switches to the Night theme and checks that the page is drawn and recolored, that
// its text can be selected, that selected text can be marked (and the marker is listed in the
// Notes tab and still there after a reload), that bookmarks keep their notes, that a second tab
// never overwrites newer reading, that the Library button (and L) leads back to the books, that
// removing a book removes its thumbnail, file permission and saved page text (with Undo), and
// that nothing was logged as an error.
//
// Usage: npm run e2e
//   Needs Playwright's Chromium once: npx playwright install chromium
//   Or use an installed browser instead: PDFTINT_E2E_CHANNEL=chrome (or msedge) npm run e2e
//
// Not part of `npm test` (it needs a browser): CI runs it as its own job.

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BOOK = fileURLToPath(new URL("../test/fixtures/sample.pdf", import.meta.url));
const TIMEOUT = 20000;

// A throwaway data folder: the server's session.json and the library mirror go there, not
// into the user's real pdftint folder.
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "pdftint-e2e-"));

function startServer() {
  const server = spawn(process.execPath, ["server.js", BOOK, "--no-open", "--port=4480"], { cwd: ROOT, env: { ...process.env, PDFTINT_DATA: DATA } });
  const base = new Promise((resolve, reject) => {
    let out = "";
    server.stdout.on("data", (b) => {
      out += b;
      const m = /running at (http:\/\/\S+)/.exec(out);
      if (m) resolve(m[1]);
    });
    server.stderr.on("data", (b) => (out += b));
    server.on("exit", (code) => reject(new Error(`server exited (${code}): ${out}`)));
    setTimeout(() => reject(new Error("server did not start: " + out)), 10000);
  });
  return { server, base };
}

// The color of one pixel of the first page's canvas, as [r, g, b], or null before it is drawn.
const cornerPixel = () => {
  const c = document.querySelector(".page canvas");
  if (!c || !c.width) return null;
  return [...c.getContext("2d").getImageData(3, 3, 1, 1).data.slice(0, 3)];
};

const step = (msg) => console.log("✓ " + msg);
const check = (ok, msg, got) => { if (!ok) throw new Error(msg + (got === undefined ? "" : ": " + JSON.stringify(got))); };

// A one-page PDF with a gray box and no text, for a second book in the library.
function writePlainPdf(file) {
  const draw = "0.6 g 72 300 468 300 re f";
  const objects = [
    null,
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>",
    `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets = [];
  for (let i = 1; i < objects.length; i++) {
    offsets[i] = out.length;
    out += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objects.length; i++) out += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  fs.writeFileSync(file, out, "latin1");
}

// In the page: how many records each store holds for one book id.
const storeCounts = async (id) => {
  const db = await import("./store/db.js");
  const n = async (store, test) => (await db.all(store)).filter(test).length;
  return {
    books: await n("books", (r) => r.id === id),
    thumbs: await n("thumbs", (r) => r.id === id),
    handles: await n("handles", (r) => r.id === id),
    pagetext: await n("pagetext", (r) => r.book === id),
    notes: await n("notes", (r) => r.book === id),
  };
};
const hasDoc = () => document.body.classList.contains("has-doc");

// The browser first: if it cannot start, no server is left running behind.
// Full Chromium (new headless), like the browser the app runs in; not the headless shell.
const browser = await chromium.launch({ channel: process.env.PDFTINT_E2E_CHANNEL || "chromium" });
const { server, base } = startServer();
const errors = [];
try {
  // One context, so a second tab shares the first one's storage (as tabs of one browser do).
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(TIMEOUT);
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  page.on("pageerror", (e) => errors.push("page error: " + e.message));

  await page.goto(await base);
  step("app loaded");

  // The server hands over the book given on the command line: it opens by itself.
  await page.waitForFunction(() => document.body.classList.contains("has-doc"));
  await page.locator(".page canvas").first().waitFor();
  step("first page rendered");

  // Once the book's colors are found, the Colors panel opens with the theme cards.
  await page.locator("#panel:not([hidden])").waitFor();
  await page.locator(".theme-card", { hasText: "Night" }).click();
  // Night's page is #141414; the PDF's page is white.
  await page.waitForFunction(`(${cornerPixel})()?.reduce((a, b) => a + b) < 120`);
  step("Night theme recolored the page: " + JSON.stringify(await page.evaluate(cornerPixel)));

  const words = await page.locator(".page .textLayer span").allTextContents();
  if (!words.join(" ").includes("pdftint sample")) throw new Error("text layer is missing the page's text: " + JSON.stringify(words.slice(0, 5)));
  step("text layer holds the page's text");

  // A custom text color too close to the page color gets a contrast warning, and Apply shows it is due.
  await page.evaluate(() => {
    const fg = document.querySelector("#fgPick");
    fg.value = "#202020";
    fg.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const warning = await page.locator("#contrastWarn").textContent();
  const unsaved = await page.locator("#unsaved").textContent();
  if (!/^Low contrast/.test(warning)) throw new Error("no contrast warning: " + JSON.stringify(warning));
  if (!unsaved || !(await page.locator("#apply.dirty").count())) throw new Error("no unsaved-changes cue");
  step("contrast warning and unsaved-changes cue shown");

  // Select words on page 1 and mark them from the selection bar. The Colors panel stays open:
  // closing it would refit the pages under the mouse.
  const line = page.locator(".page").first().locator(".textLayer span", { hasText: "black body text" }).first();
  const box = await line.boundingBox();
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.locator("#selbar:not([hidden])").waitFor();
  await page.locator('#selbar .dot[data-color="0"]').click();
  const mark = page.locator(".page").first().locator(".marks .mark").first();
  await mark.waitFor();
  const mb = await mark.boundingBox();
  if (Math.abs(mb.x - box.x) > 4 || Math.abs(mb.y + mb.height / 2 - (box.y + box.height / 2)) > 4) {
    throw new Error("the marker is not on the selected words: " + JSON.stringify({ mb, box }));
  }
  step("selected text marked on page 1");

  await page.keyboard.press("n");
  const listed = page.locator("#notesList .note-item", { hasText: "Page 1: black" });
  await listed.waitFor();
  step("marker listed in the Notes tab");

  await page.reload();
  await page.waitForFunction(() => document.body.classList.contains("has-doc"));
  await page.locator(".page").first().locator(".marks .mark").first().waitFor();
  step("marker still there after a reload");

  // ---- a bookmark with a note: the AI adds to it while the reader types, then B is pressed
  await page.evaluate(() => document.querySelector("#viewer").focus());
  await page.keyboard.press("b");
  const ribbon = page.locator(".page").first().locator(".bookmark");
  await ribbon.click();
  await page.locator("#notePop:not([hidden])").waitFor();
  await page.keyboard.type("my words");
  await page.evaluate(() => import("./ui/notes.js").then((m) => m.addNote({ page: 1, note: "AI summary" })));
  await page.waitForFunction(() => document.querySelector("#noteText").value.includes("AI summary"));
  await page.keyboard.type("!");
  await page.keyboard.press("Escape");
  const bmNote = await page.evaluate(() => import("./ui/notes.js").then((m) => m.listNotes().find((n) => n.kind === "bookmark")?.note));
  check(/my words/.test(bmNote) && /AI summary/.test(bmNote) && bmNote.includes("!"), "the AI's addition survives the reader's next keystroke", bmNote);
  await page.evaluate(() => document.querySelector("#viewer").focus());
  await page.keyboard.press("b");
  await page.locator("#notePop:not([hidden])").waitFor();
  check((await ribbon.count()) === 1, "B on a bookmark with a note keeps it (its note opens)");
  await page.keyboard.press("Escape");
  step("bookmark notes: an AI addition is kept while typing, and B does not delete a noted bookmark");

  // ---- a second tab on the same book: an untouched tab going away never overwrites it
  const bookId = await page.evaluate(() => import("./book.js").then((m) => m.currentBook().id));
  const tabB = await context.newPage();
  tabB.on("pageerror", (e) => errors.push("tab B: " + e.message));
  await tabB.goto(await base);
  await tabB.waitForFunction(hasDoc);
  await tabB.locator(".page canvas").first().waitFor();
  await tabB.evaluate(() => import("./viewer/pages.js").then((m) => m.goTo(3)));
  const storedPage = (p) => p.evaluate((id) => import("./store/books.js").then((m) => m.getBook(id)).then((b) => b.page), bookId);
  for (let i = 0; i < 30 && (await storedPage(tabB)) !== 3; i++) await tabB.waitForTimeout(100);
  check((await storedPage(tabB)) === 3, "tab B saved page 3");
  await page.goto("about:blank"); // tab A, still on page 1 and untouched, goes away
  check((await storedPage(tabB)) === 3, "the untouched tab must not overwrite the newer position", await storedPage(tabB));
  await tabB.close();
  step("a stale second tab leaves the newer reading position alone");

  // ---- a second book, then the Library button and L
  await page.goto(await base);
  await page.waitForFunction(hasDoc);
  const plain = path.join(DATA, "Plain page.pdf");
  writePlainPdf(plain);
  await page.locator("#file").setInputFiles(plain);
  await page.waitForFunction(() => document.querySelector("#title").textContent === "Plain page");
  await page.locator(".page canvas").first().waitFor();
  check(await page.locator("#libraryBtn").isVisible(), "the Library button shows while a book is open");
  await page.locator("#libraryBtn").click();
  await page.waitForFunction(() => !document.body.classList.contains("has-doc"));
  await page.waitForFunction(() => document.activeElement?.matches("#continue .book-open"));
  check(await page.locator("#libraryBtn").isHidden(), "no Library button on the library");
  check((await page.locator(".book").count()) === 2, "both books in the library");
  step("Library button: back to the books, keyboard on the Continue card");

  await page.reload();
  await page.locator("#continue .book-open").waitFor();
  await page.waitForTimeout(800);
  check(!(await page.evaluate(hasDoc)), "a reload after Library stays on the library");
  await page.locator(".book", { hasText: "sample" }).locator(".book-open").click();
  await page.waitForFunction(hasDoc);
  await page.locator(".page canvas").first().waitFor();
  await page.evaluate(() => document.querySelector("#viewer").focus());
  await page.keyboard.press("l");
  await page.waitForFunction(() => !document.body.classList.contains("has-doc"));
  step("a reload stays on the library; a card reopens its book; L goes back");

  // ---- removing a book removes its thumbnail, file permission and saved page text, not its notes
  await page.evaluate(async (id) => {
    const db = await import("./store/db.js");
    await db.put("pagetext", { book: id, page: 2, text: "text read from a scan", source: "ocr" });
    await db.put("handles", { id, handle: "stand-in" });
    await db.put("thumbs", { id, blob: new Blob(["x"]), dark: true });
  }, bookId);
  check((await page.evaluate(storeCounts, bookId)).pagetext === 1, "seeded");
  const card = page.locator(`.book[data-id="${bookId}"] .book-open`);
  await card.focus();
  // A held key repeats: only one book goes.
  await page.keyboard.down("Delete");
  await page.keyboard.down("Delete");
  await page.keyboard.down("Delete");
  await page.keyboard.up("Delete");
  await page.waitForFunction((id) => !document.querySelector(`.book[data-id="${id}"]`), bookId);
  await page.waitForTimeout(200);
  check((await page.locator(".book").count()) === 1, "a held Delete removes one book", await page.locator(".book").count());
  const gone = await page.evaluate(storeCounts, bookId);
  check(gone.books === 0 && gone.thumbs === 0 && gone.handles === 0 && gone.pagetext === 0 && gone.notes >= 2, "removed with its thumbnail, handle and page text; notes kept", gone);
  await page.locator("#toast .toast-action", { hasText: "Undo" }).click();
  await page.locator(`.book[data-id="${bookId}"]`).waitFor();
  const back = await page.evaluate(storeCounts, bookId);
  check(back.books === 1 && back.thumbs === 1 && back.handles === 1 && back.pagetext === 1, "Undo brings all of it back", back);
  step("removing a book removes its thumbnail, file permission and saved text (notes stay); Undo restores them");

  // ---- storage trouble: a hung IndexedDB never blocks reading; another tab upgrading it is said
  const hung = await context.newPage();
  hung.on("pageerror", (e) => errors.push("hung tab: " + e.message));
  await hung.addInitScript(() => { indexedDB.open = () => ({}); }); // a request that never settles
  await hung.goto(await base);
  await hung.waitForFunction(hasDoc, null, { timeout: 15000 });
  await hung.close();
  step("a browser storage that never opens still lets the book open");

  await page.waitForTimeout(6500); // the Undo message from above is gone
  const upgrader = await context.newPage();
  await upgrader.goto(await base);
  await upgrader.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open("pdftint", 2);
    req.onsuccess = () => { req.result.close(); resolve(); };
    req.onerror = () => resolve();
  }));
  await upgrader.close();
  await page.locator("#toast.show", { hasText: "Reload this tab" }).waitFor();
  const saved = await page.evaluate(() => import("./store/db.js").then((db) => db.put("books", { id: "after-upgrade" })));
  check(saved === false, "after another tab upgraded the storage, a write reports failure instead of pretending", saved);
  step("another tab upgrading the storage: this tab asks to be reloaded, and does not pretend to save");

  await page.waitForTimeout(300); // let any late work (detection, text layers) report errors
  if (errors.length) throw new Error("errors in the page:\n" + errors.join("\n"));
  step("no console errors");
  console.log("e2e smoke test passed");
} finally {
  await browser.close();
  server.kill();
  await new Promise((r) => setTimeout(r, 300)); // Windows may hold the files a moment longer
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
