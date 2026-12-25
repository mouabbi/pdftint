// End-to-end test of the AI path: an MCP client (this script) → mcp.js (stdio) → server.js →
// the pdftint page in a real browser (bridge.js, ui/assistant.js) and back.
//
// It starts the local server with the sample book and a throwaway data folder, opens the page
// in headless Chromium, then starts mcp.js on the same data folder and calls every tool: the
// live ones in the open window and the offline ones on the mirrored library. Last, it checks
// that the plain web version (no server) runs without errors and never calls the desktop API.
//
// Usage: npm run e2e:mcp
//   Needs Playwright's Chromium once: npx playwright install chromium
//   Or use an installed browser instead: PDFTINT_E2E_CHANNEL=chrome (or msedge) npm run e2e:mcp

import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BOOK = path.join(ROOT, "test", "fixtures", "sample.pdf");
const PORT = 4490, WEB_PORT = 4491;
const TIMEOUT = 20000;

const step = (msg) => console.log("✓ " + msg);
const check = (ok, msg, got) => { if (!ok) throw new Error(msg + (got === undefined ? "" : ": " + JSON.stringify(got))); };

// A 2-page PDF with no text at all, like a scanned book: only gray boxes.
function writeScannedPdf(file) {
  const draw = "0.55 g 72 120 468 560 re f\n0.35 g 100 600 300 40 re f";
  const objects = [
    null,
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>",
    `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`,
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>",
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

function startServer(data, args = [BOOK], port = PORT) {
  const server = spawn(process.execPath, ["server.js", ...args, "--no-open", `--port=${port}`], { cwd: ROOT, env: { ...process.env, PDFTINT_DATA: data } });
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

// A minimal MCP client over stdio: one JSON-RPC message per line.
function startMcp(data) {
  const child = spawn(process.execPath, ["mcp.js"], { cwd: ROOT, env: { ...process.env, PDFTINT_DATA: data } });
  const waiting = new Map();
  let buf = "", nextId = 1, stderr = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buf += chunk;
    for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line); // anything but JSON-RPC on stdout fails the test
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    }
  });
  child.stderr.on("data", (b) => (stderr += b));
  const send = (msg) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...msg }) + "\n");
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => reject(new Error(`${method}: no answer. mcp stderr: ${stderr}`)), 40000);
    waiting.set(id, (m) => {
      clearTimeout(timer);
      if (m.error) reject(new Error(`${method}: ${m.error.message}`));
      else resolve(m.result);
    });
    send({ id, method, params });
  });
  // A tool call; a tool error fails the test.
  const call = async (name, args = {}) => {
    const r = await request("tools/call", { name, arguments: args });
    if (r.isError) throw new Error(`${name} failed: ${r.content?.[0]?.text}`);
    return r;
  };
  const textOf = (r) => r.content.find((c) => c.type === "text")?.text ?? "";
  const jsonOf = (r) => JSON.parse(textOf(r));
  return { child, request, notify: (method, params) => send({ method, params }), call, textOf, jsonOf, close: () => child.stdin.end() };
}

// The plain web version: public/ with pdf.js beside it, as dist/web has them. No /book-info,
// no /api: a static host like GitHub Pages.
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".wasm": "application/wasm", ".svg": "image/svg+xml" };
function startStatic() {
  const pub = path.join(ROOT, "public"), pdfjs = path.join(ROOT, "node_modules", "pdfjs-dist");
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const [base, rel] = url.startsWith("/pdfjs/") ? [pdfjs, url.slice(7)] : [pub, url === "/" ? "index.html" : url.slice(1)];
    const file = path.resolve(base, rel);
    if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(WEB_PORT, "127.0.0.1", () => resolve(server)));
}

// The color of a pixel of a base64 image, decoded in the page.
async function imagePixel(page, mimeType, data, x, y) {
  return page.evaluate(async ({ src, x, y }) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0);
    return { size: [c.width, c.height], rgb: [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)] };
  }, { src: `data:${mimeType};base64,${data}`, x, y });
}

async function until(fn, what, ms = 10000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("timed out waiting for " + what);
    await new Promise((r) => setTimeout(r, 200));
  }
}

// Screenshots for a person to look at, only when PDFTINT_E2E_SHOTS names a folder (CI keeps them).
const SHOTS = process.env.PDFTINT_E2E_SHOTS;
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, name + ".png") });
}

const data = fs.mkdtempSync(path.join(os.tmpdir(), "pdftint-e2e-mcp-"));
const scanned = path.join(data, "Scanned book.pdf");
writeScannedPdf(scanned);

// The browser first: if it cannot start, no server is left running behind.
const browser = await chromium.launch({
  // Full Chromium (new headless), not the default headless shell: the shell does not run a
  // closing page's pagehide save, which the last step checks.
  channel: process.env.PDFTINT_E2E_CHANNEL || "chromium",
  // The web check below needs a host name that is not 127.0.0.1 (the app asks the desktop
  // server only there).
  args: ["--host-resolver-rules=MAP pdftint.test 127.0.0.1"],
});
const { server, base } = startServer(data);
let mcp = null, web = null, moved = null;
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(TIMEOUT);
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  page.on("pageerror", (e) => errors.push("page error: " + e.message));

  await page.goto(await base);
  await page.waitForFunction(() => document.body.classList.contains("has-doc"));
  await page.locator(".page canvas").first().waitFor();
  step("app loaded the sample book");

  // The page mirrors the library to the data folder once it is connected.
  await until(() => fs.existsSync(path.join(data, "library.json")), "library.json");
  step("library mirrored to the data folder");

  mcp = startMcp(data);
  const init = await mcp.request("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "pdftint-e2e", version: "1" } });
  check(init.serverInfo?.name === "pdftint", "initialize", init);
  mcp.notify("notifications/initialized");
  const { tools } = await mcp.request("tools/list", {});
  const names = tools.map((t) => t.name).sort();
  const want = ["add_marker", "add_note", "get_current", "get_page_image", "get_page_text", "get_selection", "go_to_page", "list_books", "list_notes", "open_book", "save_page_text", "search_book", "set_theme", "update_note"];
  check(JSON.stringify(names) === JSON.stringify(want), "tools/list", names);
  step("mcp.js lists " + names.length + " tools");

  const cur = mcp.jsonOf(await mcp.call("get_current"));
  check(cur.title === "sample" && cur.pages === 3 && cur.page === 1 && /^[0-9a-f]+(-[0-9a-f]+)?-p3$/.test(cur.id), "get_current", cur);
  step("get_current: " + JSON.stringify(cur));

  const text1 = mcp.textOf(await mcp.call("get_page_text", { page: 1 }));
  check(text1.includes("Page 1: black body text on a white page.") && text1.includes("pdftint sample\n"), "get_page_text", text1);
  step("get_page_text reads page 1, line by line");

  const added = mcp.jsonOf(await mcp.call("add_note", { page: 1, note: "Marked by the e2e test", quote: "black body text", color: 2 }));
  check(added.kind === "marker" && added.page === 1, "add_note", added);
  await page.locator(".page").first().locator(".marks .mark.c2").waitFor();
  step("add_note marked the quote on page 1");

  // list_notes asks the window to save first: the new note is there at once.
  const notes = JSON.parse(mcp.textOf(await mcp.call("list_notes", { query: "e2e test" })));
  check(notes.notes[0]?.text === "black body text" && notes.notes[0]?.title === "sample.pdf", "list_notes", notes);
  const books = mcp.jsonOf(await mcp.call("list_books"));
  check(books.books[0]?.id === cur.id && books.books[0]?.notes === 1, "list_books", books);
  step("list_notes and list_books read the mirrored library, right after a change");

  // Search: every page has "page", in any case; one page at a time with limit and next.
  const hits = mcp.jsonOf(await mcp.call("search_book", { query: "PAGE" }));
  check(hits.pages.length === 3 && hits.next === undefined && hits.searched.to === 3 && /Page 1: black body text/.test(hits.pages[0].passages.join()), "search_book", hits);
  const one = mcp.jsonOf(await mcp.call("search_book", { query: "page", limit: 1 }));
  check(one.pages.length === 1 && one.next === 2, "search_book stops at its limit and says where to go on", one);
  const none = mcp.jsonOf(await mcp.call("search_book", { query: "zebra crossing" }));
  check(none.pages.length === 0 && none.searched.to === 3, "search_book without a match", none);
  step("search_book finds words, page by page");

  // A marker of its own, then its note changed by the AI and put back by the reader.
  const mark = mcp.jsonOf(await mcp.call("add_marker", { page: 1, quote: "white page", note: "First words", color: 1 }));
  check(mark.kind === "marker", "add_marker", mark);
  await page.locator(".page").first().locator(".marks .mark.c1").waitFor();
  const miss = await mcp.request("tools/call", { name: "add_marker", arguments: { page: 1, quote: "not in this book" } });
  check(miss.isError && /not on page 1/.test(mcp.textOf(miss)), "add_marker without a match is refused", miss);
  const changed = mcp.jsonOf(await mcp.call("update_note", { id: mark.id, note: "Second words", color: 3 }));
  check(changed.previous.note === "First words" && changed.previous.color === 1, "update_note gives the old text back", changed);
  await page.locator(".page").first().locator(".marks .mark.c3").waitFor();
  const noteOf = async (id) => mcp.jsonOf(await mcp.call("list_notes")).notes.find((n) => n.id === id)?.note;
  check((await noteOf(mark.id)) === "Second words", "update_note is saved");
  await shot(page, "note-changed");
  await page.locator("#toast .toast-action", { hasText: "Undo" }).click();
  await page.locator(".page").first().locator(".marks .mark.c1").waitFor();
  check((await noteOf(mark.id)) === "First words", "Undo puts the note back");
  // Undo after a newer change, with the book closed: the newer words stay.
  await mcp.call("update_note", { id: mark.id, note: "Third words" });
  await page.evaluate(async (id) => {
    const db = await import("./store/db.js");
    document.querySelector("#libraryBtn").click();
    await db.update("notes", id, (n) => n && { ...n, note: "Newer words", updated: n.updated + 1 });
  }, mark.id);
  await page.waitForFunction(() => !document.body.classList.contains("has-doc"));
  await page.locator("#toast .toast-action", { hasText: "Undo" }).click();
  await page.locator("#toast.show", { hasText: "changed or deleted since" }).waitFor();
  const stored = await page.evaluate(async (id) => (await (await import("./store/db.js")).get("notes", id)).note, mark.id);
  check(stored === "Newer words", "Undo keeps a newer change", stored);
  await mcp.call("open_book", { path: BOOK });
  await page.locator(".page").first().locator(".marks .mark.c1").waitFor();
  await mcp.call("update_note", { id: mark.id, note: "First words" });
  const lost = await mcp.request("tools/call", { name: "update_note", arguments: { id: "nope", note: "x" } });
  check(lost.isError && /No such note/.test(mcp.textOf(lost)), "update_note on an unknown id", lost);
  step("add_marker and update_note, with Undo in the window");

  const went = mcp.jsonOf(await mcp.call("go_to_page", { page: 2 }));
  check(went.page === 2 && went.pages === 3, "go_to_page", went);
  const cur2 = mcp.jsonOf(await mcp.call("get_current"));
  check(cur2.page === 2, "get_current after go_to_page", cur2);
  step("go_to_page 2: the window shows page 2");

  // Select words on page 1 for get_selection.
  await mcp.call("go_to_page", { page: 1 });
  await page.evaluate(() => {
    const span = [...document.querySelectorAll(".page .textLayer span")].find((s) => s.textContent.includes("black body text"));
    const r = document.createRange();
    r.selectNodeContents(span);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  });
  const sel = mcp.jsonOf(await mcp.call("get_selection"));
  check(sel.page === 1 && sel.text.includes("black body text"), "get_selection", sel);
  await page.evaluate(() => getSelection().removeAllRanges());
  step("get_selection: " + JSON.stringify(sel));

  // The Colors panel is open (it opens after color detection): its cards must follow.
  await page.locator("#panel:not([hidden])").waitFor();
  const themed = mcp.jsonOf(await mcp.call("set_theme", { theme: "night" }));
  check(themed.theme === "night", "set_theme", themed);
  await page.locator(".theme-card.on", { hasText: "Night" }).waitFor();
  const bg = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--bg").trim());
  check(bg === "#141414", "Night's page color", bg);
  step("set_theme night: the window and the Colors panel follow");

  // The image is in the book's own colors, not Night's: its corner is white.
  const img = await mcp.call("get_page_image", { page: 1, width: 400 });
  const image = img.content.find((c) => c.type === "image");
  check(image && image.mimeType === "image/png" && image.data.length > 1000, "get_page_image", img.content.map((c) => c.type));
  const px = await imagePixel(page, image.mimeType, image.data, 3, 3);
  check(px.size[0] === 400 && px.rgb.every((v) => v > 245), "page image in original colors", px);
  const big = await mcp.call("get_page_image", { page: 2 });
  check(big.content[0].mimeType === "image/jpeg", "a large page image is a JPEG", big.content[0].mimeType);
  step(`get_page_image: ${px.size.join("×")} PNG in original colors, 1200 px as JPEG`);

  // A book opened by path: a scan, with no text.
  const opened = mcp.jsonOf(await mcp.call("open_book", { path: scanned }));
  check(opened.title === "Scanned book" && opened.pages === 2, "open_book by path", opened);
  check((await page.locator("#title").textContent()) === "Scanned book", "the window shows the scanned book");
  const scan = mcp.textOf(await mcp.call("get_page_text", { page: 1 }));
  check(JSON.parse(scan).scanned === true, "get_page_text on a scanned page", scan);
  await page.locator(".page .scan-hint").waitFor();
  check((await page.locator(".scan-hint").count()) === 1, "the scanned-page hint shows once per book");
  step("open_book by path; a scanned page reports scanned: true and shows the hint");

  await mcp.call("save_page_text", { page: 1, text: "Text the AI read from the scan." });
  const ocr = mcp.textOf(await mcp.call("get_page_text", { page: 1 }));
  check(ocr.includes("text saved from a scanned page") && ocr.includes("Text the AI read from the scan."), "get_page_text after save_page_text", ocr);
  step("save_page_text: the saved text is returned for the scanned page");

  // The saved text is searched, and a quote from it is kept in the page's bookmark.
  const inScan = mcp.jsonOf(await mcp.call("search_book", { query: "the scan" }));
  check(inScan.pages.length === 1 && inScan.pages[0].source === "ocr" && inScan.withoutText === 1, "search_book in saved text", inScan);
  const kept = mcp.jsonOf(await mcp.call("add_marker", { page: 1, quote: "the AI read", note: "From a scan" }));
  check(kept.kind === "bookmark" && /scan/.test(kept.hint), "a quote on a scanned page", kept);
  check((await noteOf(kept.id)) === "“the AI read”\nFrom a scan", "the bookmark holds the quote", await noteOf(kept.id));
  const unread = await mcp.request("tools/call", { name: "add_marker", arguments: { page: 2, quote: "anything" } });
  check(unread.isError && /get_page_image/.test(mcp.textOf(unread)), "a scan nobody read yet", unread);
  step("saved scan text: search_book finds it, add_marker keeps a quote from it");

  await page.locator(".scan-hint button").click();
  check((await page.locator(".scan-hint").count()) === 0, "the hint can be dismissed");

  // Back to the sample by its id: it has a path (the command line opened it), so the server
  // opens it again.
  const back = mcp.jsonOf(await mcp.call("open_book", { id: cur.id }));
  check(back.id === cur.id && back.title === "sample", "open_book by id", back);
  await page.locator(".page").first().locator(".marks .mark.c2").waitFor();
  step("open_book by id reopened the sample, with its marker");

  const after = mcp.jsonOf(await mcp.call("list_books"));
  check(after.books.length === 2 && after.books.some((b) => b.title === "Scanned book.pdf"), "list_books", after);
  step("list_books has both books");

  // Two open_book calls at once: each finishes before the next starts, both succeed, and the
  // one asked for last is the book that stays.
  const [first, second] = await Promise.all([mcp.call("open_book", { path: scanned }), mcp.call("open_book", { id: cur.id })]);
  check(mcp.jsonOf(first).title === "Scanned book" && mcp.jsonOf(second).title === "sample", "overlapping open_book", [mcp.textOf(first), mcp.textOf(second)]);
  check(mcp.jsonOf(await mcp.call("get_current")).title === "sample", "the last open_book wins");
  step("overlapping open_book calls both succeed, in order");

  // The scanned book again: its hint was closed, and stays closed.
  await mcp.call("open_book", { path: scanned });
  await page.locator(".page canvas").first().waitFor();
  await page.waitForTimeout(1500);
  check((await page.locator(".scan-hint").count()) === 0, "a closed scanned-page hint stays closed for that book");
  await mcp.call("open_book", { id: cur.id });
  await page.waitForFunction(() => document.querySelector("#title").textContent === "sample");
  step("a closed scanned-page hint stays closed when the book is opened again");

  const bad = await mcp.request("tools/call", { name: "go_to_page", arguments: { page: 99 } });
  check(bad.isError && /at most|from 1 to/.test(mcp.textOf(bad)), "go_to_page past the end is refused", bad);
  step("bad arguments come back as tool errors");

  // A second window on the same app: both say so, and the newest gets the calls.
  const two = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  two.setDefaultTimeout(TIMEOUT);
  two.on("pageerror", (e) => errors.push("second window: " + e.message));
  await two.goto(await base);
  await two.locator("#toast.show", { hasText: "open in 2 windows" }).waitFor();
  check(/this one \(the newest\)/.test(await two.locator("#toast").textContent()), "the newest window says it is the one");
  await page.locator("#toast.show", { hasText: "not this one" }).waitFor();
  check(/2 pdftint windows/.test(mcp.jsonOf(await mcp.call("get_current")).windows), "get_current tells about the windows");
  await shot(two, "two-windows");
  await two.close();
  // A call may still reach the window that is closing (an error, as it should be): ask again.
  await until(async () => {
    const r = await mcp.request("tools/call", { name: "get_current", arguments: {} });
    return !r.isError && mcp.jsonOf(r).windows === undefined;
  }, "one window again");
  step("two windows: both say which one the AI works with");

  await page.waitForTimeout(300); // let late work report errors
  if (errors.length) throw new Error("errors in the page:\n" + errors.join("\n"));
  step("no console errors in the desktop page");

  // The last change before the window closes reaches library.json: a page turn is normally
  // copied at most every 15 s, so only the flush on close can make it this fast.
  await mcp.call("list_books"); // the window just sent its books: the next copy would wait
  await mcp.call("go_to_page", { page: 3 });
  await page.waitForTimeout(700); // the position is saved 400 ms after scrolling stops
  await page.close({ runBeforeUnload: true });
  const mirrored = () => JSON.parse(fs.readFileSync(path.join(data, "library.json"), "utf8")).books.find((b) => b.id === cur.id)?.page;
  await until(() => mirrored() === 3, "page 3 in library.json after the window closed", 3000);
  step("closing the window copies its last page turn to library.json");

  // ---- the app on another port: the browser keeps a library per address, so this one is empty.
  // It says where the books are, and leaves the copy MCP reads alone.
  const gone = new Promise((resolve) => server.on("exit", resolve));
  server.kill();
  await gone;
  const saved = fs.readFileSync(path.join(data, "library.json"), "utf8");
  moved = startServer(data, [], PORT + 5);
  const other = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  other.setDefaultTimeout(TIMEOUT);
  await other.goto(await moved.base);
  await other.locator("#elsewhere", { hasText: `saved for port ${PORT}` }).waitFor();
  await shot(other, "other-port");
  await other.waitForTimeout(800);
  check(fs.readFileSync(path.join(data, "library.json"), "utf8") === saved, "the empty library replaced the real copy");
  await other.locator("#file").setInputFiles(BOOK);
  await other.locator(".page canvas").first().waitFor();
  check(!(await other.locator("#elsewhere").isVisible()), "the message leaves with the welcome screen");
  await other.close();
  step("another port: the welcome screen says where the books are saved");

  // ---- the plain web version: no server, so no bridge and no request for it.
  web = await startStatic();
  const webPage = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  webPage.setDefaultTimeout(TIMEOUT);
  const asked = [];
  webPage.on("request", (r) => { if (/^\/(book-info|book|alive)$|^\/api\//.test(new URL(r.url()).pathname)) asked.push(r.url()); });
  webPage.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errors.push("web console: " + m.text()); });
  webPage.on("pageerror", (e) => errors.push("web page error: " + e.message));
  await webPage.goto(`http://pdftint.test:${WEB_PORT}/`);
  await webPage.locator("#file").setInputFiles(BOOK);
  await webPage.locator(".page canvas").first().waitFor();

  // Backup in one browser, restore in another (a new context has its own empty storage).
  const pick = { id: "e2e-book", name: "From a backup.pdf", pages: 9, page: 4, opened: Date.now() - 1000, progress: 0.4 };
  await webPage.evaluate(async (book) => {
    const db = await import("./store/db.js");
    await db.put("books", book);
    await db.put("notes", { id: "e2e-note", book: book.id, kind: "bookmark", page: 4, color: 0, rects: [], text: "", note: "Kept", created: 1, updated: 1 });
    localStorage.setItem("pdftint.settings", JSON.stringify({ theme: "night", bg: "#141414", fg: "#d6d6d6", warmth: 30 }));
  }, pick);
  await webPage.locator("#libraryBtn").click();
  await webPage.locator(".book", { hasText: "From a backup" }).waitFor();
  await shot(webPage, "backup");
  const [download] = await Promise.all([webPage.waitForEvent("download"), webPage.locator("#backUp").click()]);
  check(/^pdftint-backup-\d{4}-\d\d-\d\d\.json$/.test(download.suggestedFilename()), "the backup's name", download.suggestedFilename());
  const backup = path.join(data, "backup.json");
  await download.saveAs(backup);

  const fresh = await (await browser.newContext({ viewport: { width: 1100, height: 800 } })).newPage();
  fresh.setDefaultTimeout(TIMEOUT);
  fresh.on("pageerror", (e) => errors.push("restore page error: " + e.message));
  await fresh.goto(`http://pdftint.test:${WEB_PORT}/`);
  await fresh.locator("#restore").waitFor();
  check(!(await fresh.locator("#backUp").isVisible()), "nothing to back up on a first visit");
  await fresh.locator("#backupFile").setInputFiles(BOOK);
  await fresh.locator("#openError", { hasText: "not a pdftint backup" }).waitFor();
  await fresh.locator("#backupFile").setInputFiles(backup);
  await fresh.locator("#toast.show", { hasText: "Restored 2 books and 1 note" }).waitFor();
  check((await fresh.locator(".book").count()) === 2, "both books are on the welcome screen");
  const got = await fresh.evaluate(async () => ({
    note: (await (await import("./store/db.js")).get("notes", "e2e-note"))?.note,
    bg: getComputedStyle(document.documentElement).getPropertyValue("--bg").trim(),
    warmth: document.querySelector("#warmth").value,
  }));
  check(got.note === "Kept" && got.bg === "#141414" && got.warmth === "30", "notes and colors came back", got);
  await shot(fresh, "restored");
  await fresh.locator("#backupFile").setInputFiles(backup);
  await fresh.locator("#toast.show", { hasText: "already here" }).waitFor();
  await fresh.context().close();
  step("backup in one browser, restore in another; a second restore changes nothing");

  await webPage.waitForTimeout(800);
  check(asked.length === 0, "the web version asked for the desktop server", asked);
  if (errors.length) throw new Error("errors in the web version:\n" + errors.join("\n"));
  step("web version: opens a book, no desktop requests, no console errors or warnings");

  console.log("e2e MCP test passed");
} finally {
  mcp?.close();
  await browser.close();
  server.kill();
  moved?.server.kill();
  web?.close();
  // Windows may hold the files for a moment after the processes end.
  await new Promise((r) => setTimeout(r, 300));
  fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
