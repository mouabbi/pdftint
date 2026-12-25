// Starts the real server and checks what it serves.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, tempDir, removeDir, startServer, request, auth, fakePage } from "./helpers.js";

const BOOK = fileURLToPath(new URL("fixtures/sample.pdf", import.meta.url));
// Each run gets its own data folder, so tests never touch the real session.json or library.json.
const DATA = tempDir("pdftint-server-");
let server, base, token;

before(async () => {
  const s = startServer([BOOK, "--no-open", "--port=4390"], DATA);
  server = s.child;
  base = await s.started;
  token = (await (await fetch(base + "book-info")).json()).token;
});

after(() => {
  server?.kill();
  removeDir(DATA);
});

test("serves the app", async () => {
  const r = await fetch(base);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /text\/html/);
  assert.match(await r.text(), /<title>pdftint<\/title>/);
  for (const f of ["app.js", "style.css", "themes.json", "core/recolor.js", "ui/panel.js"]) {
    assert.equal((await fetch(base + f)).status, 200, f);
  }
});

test("serves pdf.js from node_modules", async () => {
  const r = await fetch(base + "pdfjs/build/pdf.mjs");
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /javascript/);
  await r.arrayBuffer();
});

test("tells the page which book was given on the command line", async () => {
  const { token: secret, ...info } = await (await fetch(base + "book-info")).json();
  assert.deepEqual(info, { pdftint: true, name: "sample.pdf", app: false, v: 0, path: BOOK });
  assert.match(secret, /^[\w-]{43}$/, "a 32-byte base64url token");
});

test("serves the book, including byte ranges", async () => {
  const size = fs.statSync(BOOK).size;
  const full = await fetch(base + "book");
  assert.equal(full.status, 200);
  assert.equal((await full.arrayBuffer()).byteLength, size);

  const part = await fetch(base + "book", { headers: { Range: "bytes=0-7" } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), `bytes 0-7/${size}`);
  assert.equal(await part.text(), "%PDF-1.4");

  const bad = await fetch(base + "book", { headers: { Range: `bytes=${size + 10}-` } });
  assert.equal(bad.status, 416);
  await bad.arrayBuffer();
});

test("refuses files outside the app folder", async () => {
  for (const p of ["..%2Fserver.js", "..%2Fpackage.json", "pdfjs/..%2F..%2F..%2Fserver.js"]) {
    const r = await fetch(base + p);
    assert.ok(r.status === 403 || r.status === 404, `${p} gave ${r.status}`);
    await r.arrayBuffer();
  }
});

test("rejects null bytes without crashing", async () => {
  for (const p of ["a%00b", "pdfjs/x%00.js"]) {
    const r = await fetch(base + p);
    assert.equal(r.status, 400, p);
    await r.arrayBuffer();
  }
  assert.equal((await fetch(base)).status, 200, "server still running");
});

// Raw request, because fetch() won't let us set the Host header.
function get(pathname, headers) {
  const { port } = new URL(base);
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: pathname, headers }, (r) => {
      r.resume();
      r.on("end", () => resolve(r.statusCode));
    }).on("error", reject);
  });
}

test("refuses other hosts and origins (DNS rebinding)", async () => {
  const { host } = new URL(base);
  assert.equal(await get("/book", { Host: "evil.example:" + new URL(base).port }), 403);
  assert.equal(await get("/book-info", { Host: "evil.example" }), 403);
  assert.equal(await get("/book-info", { Host: host, Origin: "http://evil.example" }), 403);
  assert.equal(await get("/book-info", { Host: host }), 200);
  assert.equal(await get("/book-info", { Host: host, Origin: "http://" + host }), 200);
});

test("skips a port taken by another app instead of opening it", async () => {
  // Another app on the port, answering 200 to everything (like `vite preview`).
  const other = http.createServer((req, res) => res.end("<html>other app</html>"));
  await new Promise((r) => other.listen(4395, "127.0.0.1", r));
  const data = tempDir("pdftint-port-");
  const child = spawn(process.execPath, ["server.js", "--no-open", "--port=4395"], { cwd: ROOT, env: { ...process.env, PDFTINT_DATA: data } });
  try {
    const out = await new Promise((resolve, reject) => {
      let text = "";
      child.stdout.on("data", (b) => {
        text += b;
        if (text.includes("Close this window")) setTimeout(() => resolve(text), 300);
      });
      child.on("exit", (code) => reject(new Error(`exited (${code}): ${text}`)));
      setTimeout(() => reject(new Error("did not start: " + text)), 10000);
    });
    assert.match(out, /running at http:\/\/127\.0\.0\.1:4396\//);
    assert.doesNotMatch(out, /:4395\//, "must not announce the other app's port");
  } finally {
    child.kill();
    other.close();
    removeDir(data);
  }
});

test("supports --help, --version, and rejects invalid --port values", () => {
  const help = execFileSync(process.execPath, ["server.js", "--help"], { cwd: ROOT, encoding: "utf8" });
  assert.match(help, /Usage: node server\.js/);

  const ver = execFileSync(process.execPath, ["server.js", "--version"], { cwd: ROOT, encoding: "utf8" });
  assert.match(ver, /^pdftint \d+\.\d+\.\d+/);

  for (const badPort of ["--port=abc", "--port=0", "--port=70000"]) {
    assert.throws(
      () => execFileSync(process.execPath, ["server.js", badPort], { cwd: ROOT, stdio: "pipe" }),
      (err) => err.status === 1 && /Invalid port/.test(String(err.stderr)),
      `expected ${badPort} to fail`
    );
  }
});

test("enforces GET/HEAD methods, handles HEAD /book, and sets security headers", async () => {
  const { port } = new URL(base);
  const postRes = await fetch(base + "book-info", { method: "POST" });
  assert.equal(postRes.status, 405);
  assert.equal(postRes.headers.get("allow"), "GET, HEAD");
  assert.equal(postRes.headers.get("x-content-type-options"), "nosniff");

  const headRes = await fetch(base + "book", { method: "HEAD" });
  assert.equal(headRes.status, 200);
  assert.equal(Number(headRes.headers.get("content-length")), fs.statSync(BOOK).size);
  assert.equal((await headRes.arrayBuffer()).byteLength, 0);
  assert.equal(headRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(headRes.headers.get("referrer-policy"), "no-referrer");
  assert.ok(port);
});

test("no other site can frame the app or read its files", async () => {
  for (const p of ["", "book", "book-info", "app.js"]) {
    const r = await fetch(base + p, { method: "HEAD" });
    assert.equal(r.headers.get("x-frame-options"), "DENY", p);
    assert.equal(r.headers.get("content-security-policy"), "frame-ancestors 'none'", p);
    assert.equal(r.headers.get("cross-origin-resource-policy"), "same-origin", p);
  }
  const { host } = new URL(base);
  const from = (site, mode, dest) => ({ Host: host, "Sec-Fetch-Site": site, "Sec-Fetch-Mode": mode, "Sec-Fetch-Dest": dest });
  assert.equal(await get("/", from("cross-site", "navigate", "iframe")), 403, "a frame on another site");
  assert.equal(await get("/", from("same-site", "navigate", "iframe")), 403, "a frame on another port");
  assert.equal(await get("/book-info", from("cross-site", "cors", "empty")), 403);
  assert.equal(await get("/book", from("cross-site", "navigate", "document")), 403, "only the app itself, not the book");
  assert.equal(await get("/", from("cross-site", "navigate", "document")), 200, "a link to the app still works");
  assert.equal(await get("/book-info", from("same-origin", "cors", "empty")), 200);
  assert.equal(await get("/", from("none", "navigate", "document")), 200, "typed address");
});

test("book-info proves the server knows the session token, without sending it", async () => {
  const { proof } = await (await fetch(base + "book-info?proof=abcdef0123456789")).json();
  const { sessionProof } = await import("../datadir.js");
  assert.equal(proof, sessionProof(token, "abcdef0123456789"));
  assert.equal((await (await fetch(base + "book-info?proof=bad!")).json()).proof, undefined);
});

// ---- /api/* (docs/DESIGN-v0.3.md §5) ------------------------------------------------------------

test("writes session.json with the port, token and pid", async () => {
  const session = JSON.parse(fs.readFileSync(path.join(DATA, "session.json"), "utf8"));
  assert.equal(session.port, Number(new URL(base).port));
  assert.equal(session.token, token);
  assert.equal(session.pid, server.pid);
  assert.match(session.version, /^\d+\.\d+\.\d+/);
  // Windows has no Unix permission bits to check.
  if (process.platform !== "win32") assert.equal(fs.statSync(path.join(DATA, "session.json")).mode & 0o777, 0o600);
});

test("api requires the right token", async () => {
  const body = JSON.stringify({ tool: "get_current" });
  const json = { "Content-Type": "application/json" };
  const none = await request(base, "POST", "/api/call", { headers: json, body });
  assert.equal(none.status, 401);
  assert.equal(none.headers["www-authenticate"], "Bearer");
  assert.equal((await request(base, "POST", "/api/call", { headers: auth("wrong"), body })).status, 401);
  assert.equal((await request(base, "POST", "/api/call", { headers: auth(token + "x"), body })).status, 401);
  // Only the SSE stream may carry the token in its URL.
  assert.equal((await request(base, "POST", `/api/call?t=${token}`, { headers: json, body })).status, 401);
  assert.equal((await request(base, "GET", "/api/bridge?t=wrong")).status, 401);
  assert.equal((await request(base, "GET", "/api/bridge")).status, 401);
});

test("api refuses other origins and hosts even with the token", async () => {
  const body = JSON.stringify({ tool: "get_current" });
  assert.equal((await request(base, "POST", "/api/call", { headers: auth(token, { Origin: "http://evil.example" }), body })).status, 403);
  assert.equal((await request(base, "POST", "/api/call", { headers: auth(token, { Host: "evil.example" }), body })).status, 403);
  // Our own origin is fine (that is what the page sends).
  const own = await request(base, "POST", "/api/call", { headers: auth(token, { Origin: base.slice(0, -1) }), body });
  assert.equal(own.status, 503);
});

test("api accepts only each endpoint's method; the rest of the server stays read-only", async () => {
  const get = await request(base, "GET", "/api/call", { headers: auth(token) });
  assert.equal(get.status, 405);
  assert.equal(get.headers.allow, "POST");
  const put = await request(base, "PUT", "/api/open", { headers: auth(token), body: "{}" });
  assert.equal(put.status, 405);
  assert.equal((await request(base, "POST", "/api/mirror", { headers: auth(token), body: "{}" })).status, 405);
  assert.equal((await request(base, "POST", "/api/bridge", { headers: auth(token), body: "{}" })).status, 405);
  assert.equal((await request(base, "POST", "/api/nothing", { headers: auth(token), body: "{}" })).status, 404);
  for (const method of ["POST", "PUT", "DELETE"]) {
    const r = await request(base, method, "/book", { headers: auth(token), body: "{}" });
    assert.equal(r.status, 405, `${method} /book`);
    assert.equal(r.headers.allow, "GET, HEAD");
  }
});

test("api bodies must be JSON, small and well formed", async () => {
  const plain = await request(base, "POST", "/api/open", { headers: auth(token, { "Content-Type": "text/plain" }), body: "{}" });
  assert.equal(plain.status, 415);
  const missing = await request(base, "POST", "/api/open", { headers: { Authorization: `Bearer ${token}` }, body: "{}" });
  assert.equal(missing.status, 415);
  const charset = await request(base, "POST", "/api/open", { headers: auth(token, { "Content-Type": "application/json; charset=utf-8" }), body: "{}" });
  assert.equal(charset.status, 400, "charset parameter is fine; the empty object is not a valid open request");
  const big = JSON.stringify({ path: "x".repeat(300 * 1024) });
  assert.equal((await request(base, "POST", "/api/open", { headers: auth(token), body: big })).status, 413);
  assert.equal((await request(base, "POST", "/api/open", { headers: auth(token), body: "{not json" })).status, 400);
  assert.equal((await request(base, "POST", "/api/call", { headers: auth(token), body: JSON.stringify({ tool: "Bad Name!" }) })).status, 400);
  assert.equal((await request(base, "POST", "/api/call", { headers: auth(token), body: JSON.stringify({ tool: "x", args: [] }) })).status, 400);
  assert.equal((await fetch(base)).status, 200, "server still running");
});

test("mirror writes library.json atomically and validates its shape", async () => {
  const lib = (n) => ({ books: [{ id: "abc", name: `Book ${n}.pdf`, pages: 10, page: n }], notes: [{ id: "n1", book: "abc", kind: "bookmark", page: n, note: "" }] });
  const put = (body) => request(base, "PUT", "/api/mirror", { headers: auth(token), body: JSON.stringify(body) });
  assert.equal((await put(lib(1))).status, 204);
  let saved = JSON.parse(fs.readFileSync(path.join(DATA, "library.json"), "utf8"));
  assert.equal(saved.books[0].page, 1);
  assert.equal(saved.version, 1);

  // Many at once: every request is answered and the newest one is what stays on disk.
  const results = await Promise.all([2, 3, 4, 5, 6].map((n) => put(lib(n))));
  assert.deepEqual(results.map((r) => r.status), [204, 204, 204, 204, 204]);
  saved = JSON.parse(fs.readFileSync(path.join(DATA, "library.json"), "utf8"));
  assert.equal(saved.books[0].page, 6);
  assert.deepEqual(fs.readdirSync(DATA).filter((f) => f.endsWith(".tmp")), [], "no temp files left behind");

  for (const bad of [{}, { books: {}, notes: [] }, { books: [{ name: "no id" }], notes: [] }, { books: [], notes: [{ id: "x" }] }, []]) {
    assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
  }
  const big = { books: [{ id: "a", pad: "x".repeat(5 * 1024 * 1024) }], notes: [] };
  assert.equal((await put(big)).status, 413);
  assert.equal(JSON.parse(fs.readFileSync(path.join(DATA, "library.json"), "utf8")).books[0].page, 6, "bad requests leave the file alone");

  // Only known fields, checked and capped, reach the file.
  assert.equal((await put({
    books: [{ id: "abc", name: 7, pages: 10, page: 2, progress: 5, extra: "x", path: "/p.pdf" }],
    notes: [{ id: "n1", book: "abc", kind: "marker", page: 1, color: 9, text: "t".repeat(3000), note: "n", rects: [[1, 2, 3, 4]], evil: true }],
  })).status, 204);
  saved = JSON.parse(fs.readFileSync(path.join(DATA, "library.json"), "utf8"));
  assert.deepEqual(saved.books, [{ id: "abc", pages: 10, page: 2, progress: 1, path: "/p.pdf" }]);
  assert.deepEqual(Object.keys(saved.notes[0]).sort(), ["book", "id", "kind", "note", "page", "text"]);
  assert.equal(saved.notes[0].text.length, 2000);
  assert.equal((await put({ books: [], notes: [{ id: "n", book: "b", kind: "comment" }] })).status, 400, "unknown kind");

  // One half replaces only that half.
  assert.equal((await put({ books: [{ id: "abc", name: "Moved.pdf", page: 9 }] })).status, 204);
  saved = JSON.parse(fs.readFileSync(path.join(DATA, "library.json"), "utf8"));
  assert.deepEqual([saved.books[0].page, saved.notes.length], [9, 1]);
  assert.equal((await put({ notes: [] })).status, 204);
  saved = JSON.parse(fs.readFileSync(path.join(DATA, "library.json"), "utf8"));
  assert.deepEqual([saved.books[0].page, saved.notes.length], [9, 0]);
});

test("call answers 503 when no window is open", async () => {
  const r = await request(base, "POST", "/api/call", { headers: auth(token), body: JSON.stringify({ tool: "get_current", args: {} }) });
  assert.equal(r.status, 503);
  assert.equal(r.json.ok, false);
  assert.match(r.json.error, /No pdftint window/);
});

test("call round trip: the newest page answers, errors pass through, a closed page fails fast", async () => {
  const older = fakePage(base, token, () => ({ ok: true, result: "older" }));
  await older.ready;
  const page = fakePage(base, token, (c) => (c.tool === "boom" ? { ok: false, error: "It broke" } : c.tool === "hang" ? null : { ok: true, result: { tool: c.tool, args: c.args } }));
  await page.ready;
  try {
    const call = (tool, args) => request(base, "POST", "/api/call", { headers: auth(token), body: JSON.stringify({ tool, args }) });
    const ok = await call("go_to_page", { page: 3 });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.json, { ok: true, result: { tool: "go_to_page", args: { page: 3 } } });
    const got = (p) => p.events.filter((e) => e.event === "call");
    assert.equal(got(page).length, 1);
    assert.match(got(page)[0].data.id, /^[0-9a-f-]{36}$/);
    assert.equal(got(older).length, 0, "only the most recent page gets calls");

    assert.deepEqual((await call("boom", {})).json, { ok: false, error: "It broke" });

    // A reply to an unknown call is refused.
    const stray = await request(base, "POST", "/api/bridge/reply", { headers: auth(token), body: JSON.stringify({ id: "nope", ok: true }) });
    assert.equal(stray.status, 404);
    const malformed = await request(base, "POST", "/api/bridge/reply", { headers: auth(token), body: JSON.stringify({ id: 1 }) });
    assert.equal(malformed.status, 400);

    // The page closes while a call waits: the caller hears at once, not after 30 s.
    const waiting = call("hang", {});
    await page.next("call");
    while (page.events.filter((e) => e.event === "call").length < 3) await new Promise((r) => setTimeout(r, 20));
    page.close();
    const closed = await waiting;
    assert.equal(closed.status, 503);
    assert.match(closed.json.error, /closed/);

    // Then the older page takes over.
    assert.deepEqual((await call("get_current", {})).json, { ok: true, result: "older" });
  } finally {
    page.close();
    older.close();
  }
});

test("open validates the path, then makes the file the current book and tells the page", async () => {
  const open = (p) => request(base, "POST", "/api/open", { headers: auth(token), body: JSON.stringify({ path: p }) });
  const fake = path.join(DATA, "fake.pdf");
  fs.writeFileSync(fake, "not a pdf at all");
  const folder = path.join(DATA, "folder.pdf");
  fs.mkdirSync(folder, { recursive: true });
  const text = path.join(DATA, "notes.txt");
  fs.copyFileSync(BOOK, text);

  for (const [p, status, why] of [
    ["test/fixtures/sample.pdf", 400, "relative path"],
    [text, 400, "not a .pdf name"],
    [fake, 400, "does not start with %PDF-"],
    [folder, 400, "a folder"],
    [path.join(DATA, "missing.pdf"), 404, "missing"],
    ["", 400, "empty"],
    [42, 400, "not a string"],
  ]) {
    const r = await open(p);
    assert.equal(r.status, status, why);
    assert.equal(r.json.ok, false, why);
  }
  if (process.platform === "win32") assert.equal((await open("\\\\server\\share\\book.pdf")).status, 400, "network path");

  const copy = path.join(DATA, "Copy of sample.pdf");
  fs.copyFileSync(BOOK, copy);
  const page = fakePage(base, token);
  await page.ready;
  try {
    const r = await open(copy);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true, name: "Copy of sample.pdf", v: 1, path: copy, shown: true });
    assert.deepEqual((await page.next("open")).data, { name: "Copy of sample.pdf", v: 1, path: copy });

    const info = await (await fetch(base + "book-info")).json();
    assert.equal(info.name, "Copy of sample.pdf");
    assert.equal(info.v, 1);
    const fresh = await fetch(base + "book?v=1");
    assert.equal(fresh.status, 200);
    assert.equal((await fresh.arrayBuffer()).byteLength, fs.statSync(copy).size);
    // Another window may still be reading the first book: its version keeps its own file.
    const older = await fetch(base + "book?v=0", { headers: { Range: "bytes=0-7" } });
    assert.equal(older.status, 206);
    assert.equal(await older.text(), "%PDF-1.4");
    for (const v of ["7", "1.0", "x"]) {
      const gone = await fetch(base + "book?v=" + v);
      assert.equal(gone.status, 410, "unknown version " + v);
      await gone.arrayBuffer();
    }

    // The file checked at open is the one served: once its path names another file (here a
    // new file renamed over it, as a swapped link would), or it stops being a PDF, it is gone.
    const swap = path.join(DATA, "swap.pdf");
    fs.copyFileSync(BOOK, swap);
    const v = (await open(swap)).json.v;
    assert.equal((await fetch(base + "book?v=" + v, { method: "HEAD" })).status, 200);
    const other = path.join(DATA, "other.tmp");
    fs.writeFileSync(other, "%PDF-1.4 but another file");
    fs.renameSync(other, swap);
    const swapped = await fetch(base + "book?v=" + v);
    assert.equal(swapped.status, 410);
    assert.doesNotMatch(await swapped.text(), /another file/);

    const inPlace = path.join(DATA, "in-place.pdf");
    fs.copyFileSync(BOOK, inPlace);
    const w = (await open(inPlace)).json.v;
    fs.writeFileSync(inPlace, "secret, not a PDF"); // same file, new contents
    const changed = await fetch(base + "book?v=" + w);
    assert.equal(changed.status, 410);
    assert.doesNotMatch(await changed.text(), /secret/);
  } finally {
    page.close();
  }
});

test("app mode still stops when its window closes, and removes its session.json", async () => {
  const data = tempDir("pdftint-app-");
  const s = startServer(["--app", "--no-open", "--port=4461"], data);
  try {
    const appBase = await s.started;
    assert.ok(fs.existsSync(path.join(data, "session.json")));
    const exited = new Promise((resolve) => s.child.on("exit", resolve));
    // Like the page's EventSource("alive"): connect, then go away.
    await new Promise((resolve) => {
      const req = http.get(appBase + "alive", (res) => res.once("data", () => {
        req.destroy();
        resolve();
      }));
    });
    assert.equal(await exited, 0);
    assert.equal(fs.existsSync(path.join(data, "session.json")), false);
  } finally {
    s.child.kill();
    removeDir(data);
  }
});

// ---- two pdftint servers on one data folder (docs/DESIGN-v0.3.md §5, "Session") ---------------

const session = (data) => {
  try { return JSON.parse(fs.readFileSync(path.join(data, "session.json"), "utf8")); } catch { return null; }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test("a second server leaves a live owner's session and library alone, and takes over once it is gone", async () => {
  const data = tempDir("pdftint-two-");
  const a = startServer(["--no-open", "--port=4401"], data);
  let b, c;
  try {
    await a.started;
    assert.equal(session(data).pid, a.child.pid);

    // B: an app window on another port, same data folder.
    b = startServer(["--app", "--no-open", "--port=4405"], data);
    const bBase = await b.started;
    await sleep(500);
    assert.equal(session(data).pid, a.child.pid, "B must not take a live session");
    const bToken = (await (await fetch(bBase + "book-info")).json()).token;
    const bLib = { books: [{ id: "b-only", name: "B.pdf" }], notes: [] };
    const half = await request(bBase, "PUT", "/api/mirror", { headers: auth(bToken), body: JSON.stringify({ books: [] }) });
    assert.equal(half.status, 409, "a half before the whole library");
    assert.equal((await request(bBase, "PUT", "/api/mirror", { headers: auth(bToken), body: JSON.stringify(bLib) })).status, 204);
    await sleep(200);
    assert.equal(fs.existsSync(path.join(data, "library.json")), false, "only the session owner writes library.json");

    // B's window closes: B exits, and A's session stays.
    const bExit = new Promise((resolve) => b.child.on("exit", resolve));
    await new Promise((resolve) => {
      const req = http.get(bBase + "alive", (res) => res.once("data", () => { req.destroy(); resolve(); }));
    });
    assert.equal(await bExit, 0);
    assert.equal(session(data)?.pid, a.child.pid, "B's exit must not delete A's session");

    // C waits while A lives; once A is gone, C takes the session and writes its library.
    c = startServer(["--no-open", "--port=4406"], data);
    const cBase = await c.started;
    const cToken = (await (await fetch(cBase + "book-info")).json()).token;
    const cLib = { books: [{ id: "c-book", name: "C.pdf" }], notes: [] };
    assert.equal((await request(cBase, "PUT", "/api/mirror", { headers: auth(cToken), body: JSON.stringify(cLib) })).status, 204);
    assert.equal(session(data).pid, a.child.pid);
    const aExit = new Promise((resolve) => a.child.on("exit", resolve));
    a.child.kill();
    await aExit;
    // Generous: on Windows a refused connection to the dead port takes ~2 s per check.
    for (let i = 0; i < 60 && session(data)?.pid !== c.child.pid; i++) {
      await sleep(300);
      await (await fetch(cBase + "book-info")).arrayBuffer(); // a page asking: C checks the session again
    }
    assert.equal(session(data)?.pid, c.child.pid);
    assert.equal(session(data).token, cToken);
    for (let i = 0; i < 20 && !fs.existsSync(path.join(data, "library.json")); i++) await sleep(100);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data, "library.json"), "utf8")).books.map((x) => x.id), ["c-book"]);
  } finally {
    a.child.kill();
    b?.child.kill();
    c?.child.kill();
    await sleep(200);
    removeDir(data);
  }
});

test("on another port: says where the library is, and never replaces it with an empty one", async () => {
  const data = tempDir("pdftint-port-");
  const file = path.join(data, "library.json");
  const read = () => JSON.parse(fs.readFileSync(file, "utf8"));
  const put = (b, token, body) => request(b, "PUT", "/api/mirror", { headers: auth(token), body: JSON.stringify(body) });
  const run = async (port, fn) => {
    const s = startServer(["--no-open", `--port=${port}`], data);
    try {
      const b = await s.started;
      for (let i = 0; i < 40 && session(data)?.pid !== s.child.pid; i++) await sleep(50);
      const info = await (await fetch(b + "book-info")).json();
      return await fn(b, info);
    } finally {
      const gone = new Promise((resolve) => s.child.on("exit", resolve));
      s.child.kill();
      await gone;
    }
  };
  try {
    // A file from before v0.4 names no port: the default one is assumed.
    fs.writeFileSync(file, JSON.stringify({ version: 1, books: [{ id: "a", name: "A.pdf" }, { id: "b", name: "B.pdf" }], notes: [] }));
    await run(4411, async (b, info) => {
      assert.deepEqual(info.library, { port: 4173, books: 2 });
      assert.equal((await put(b, info.token, { books: [], notes: [] })).status, 204);
      assert.equal((await put(b, info.token, { books: [] })).status, 204);
      assert.equal(read().books.length, 2, "an empty library leaves the real one alone");
      assert.equal((await put(b, info.token, { books: [{ id: "c", name: "C.pdf" }] })).status, 204);
      assert.deepEqual([read().books.map((x) => x.id), read().port], [["c"], 4411]);
      // From now on it is this address's file: emptying the library empties it.
      assert.equal((await put(b, info.token, { books: [] })).status, 204);
      assert.deepEqual(read().books, []);
      await put(b, info.token, { books: [{ id: "c", name: "C.pdf" }] });
    });
    await run(4411, async (b, info) => assert.equal(info.library, undefined, "same port: nothing to say"));
    await run(4412, async (b, info) => assert.deepEqual(info.library, { port: 4411, books: 1 }));
  } finally {
    removeDir(data);
  }
});

test("several windows: each is told how many, and which one gets the calls", async () => {
  const told = (p) => p.events.filter((e) => e.event === "windows").map((e) => e.data);
  const first = fakePage(base, token);
  await first.ready;
  await sleep(50);
  assert.deepEqual(told(first), [], "one window: nothing to say");
  const second = fakePage(base, token);
  await second.ready;
  await second.next("windows");
  await first.next("windows");
  assert.deepEqual(told(first).at(-1), { count: 2, newest: false });
  assert.deepEqual(told(second).at(-1), { count: 2, newest: true });
  second.close();
  for (let i = 0; i < 40 && told(first).at(-1).count !== 1; i++) await sleep(50);
  assert.deepEqual(told(first).at(-1), { count: 1, newest: true });
  first.close();
  await sleep(50);
});

test("launching with a book while pdftint runs opens it in the running app", async () => {
  const data = tempDir("pdftint-handover-");
  const a = startServer(["--no-open", "--port=4411"], data);
  let page;
  try {
    const aBase = await a.started;
    const aToken = (await (await fetch(aBase + "book-info")).json()).token;
    page = fakePage(aBase, aToken);
    await page.ready;
    const second = spawn(process.execPath, ["server.js", BOOK, "--no-open", "--port=4411"], { cwd: ROOT, env: { ...process.env, PDFTINT_DATA: data } });
    let out = "";
    second.stdout.on("data", (x) => (out += x));
    const code = await new Promise((resolve) => second.on("exit", resolve));
    assert.equal(code, 0, out);
    assert.match(out, /already running at http:\/\/127\.0\.0\.1:4411\//);
    assert.deepEqual((await page.next("open")).data, { name: "sample.pdf", v: 1, path: BOOK });
    const info = await (await fetch(aBase + "book-info")).json();
    assert.equal(info.name, "sample.pdf");
    assert.equal(session(data).pid, a.child.pid);
  } finally {
    page?.close();
    a.child.kill();
    await sleep(200);
    removeDir(data);
  }
});
