#!/usr/bin/env node
// pdftint: tiny local server. Zero dependencies besides pdfjs-dist (served to the browser).
// Usage: node server.js ["path/to/book.pdf"] [--app] [--no-open] [--port=4173]
//   --app      open in its own window (Edge/Chrome/Brave/Chromium app mode) and stop when that window closes
//   --no-open  only start the server, don't open a window
//   --port=N   first port to try (default 4173; the next free one is used if it is taken)
// It also offers a small token-protected /api/* for the page and for mcp.js (docs/DESIGN-v0.3.md §5).
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { exec, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findBrowser } from "./find-browser.js";
import { ensureDataDir, writeDataFileSync, readDataJson, sessionLive, sessionProof, SESSION, LIBRARY } from "./datadir.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, "public");
const PDFJS = path.join(ROOT, "node_modules", "pdfjs-dist");
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(`pdftint ${version} — Read any PDF in the colors you like.

Usage: node server.js ["path/to/book.pdf"] [--app] [--no-open] [--port=4173]
  --app          Open in its own window (Edge/Chrome/Brave/Chromium app mode) and stop on close
  --no-open      Only start the server, do not open a window
  --port=N       First port to try (1–65535, default 4173)
  -v, --version  Print version and exit
  -h, --help     Show this help and exit`);
  process.exit(0);
}
if (args.includes("--version") || args.includes("-v")) {
  console.log(`pdftint ${version}`);
  process.exit(0);
}

const noOpen = args.includes("--no-open");
const appMode = args.includes("--app");
const portArg = args.find((a) => a.startsWith("--port="));
const DEFAULT_PORT = 4173;
const firstPort = portArg ? Number(portArg.slice(7)) : DEFAULT_PORT;
if (!Number.isInteger(firstPort) || firstPort < 1 || firstPort > 65535) {
  console.error("Invalid port (expected integer 1–65535):", portArg?.slice(7));
  process.exit(1);
}
const bookArg = args.find((a) => !a.startsWith("--"));
const book = bookArg ? path.resolve(bookArg) : null;
if (book && !fs.existsSync(book)) {
  console.error("File not found:", book);
  process.exit(1);
}

// The book served at /book. It changes when the page or MCP opens another file by path; `v` lets
// the page load `book?v=<n>` so it never mixes bytes of two files. `dev` and `ino` pin the file
// that was checked: a path later replaced by another file (or a link to one) is not served.
const identity = (st) => ({ dev: st.dev, ino: st.ino });
let current = null;
if (book) {
  try {
    current = { file: book, v: 0, ...identity(fs.statSync(book, { bigint: true })) };
  } catch (e) {
    console.error("Cannot read", book, e.message);
    process.exit(1);
  }
}
// The last few versions stay readable, so another window still reading an older book keeps working.
const recent = new Map(current ? [[0, current]] : []);

// Secret shared with the page (through /book-info) and with mcp.js (through session.json).
const TOKEN = crypto.randomBytes(32).toString("base64url");
const TOKEN_HASH = sha256(TOKEN);

// No other site may frame the app (a hidden copy would take over the AI bridge and the library
// copy), and its files are for this origin only.
const SEC_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
};

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".pdf": "application/pdf",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
};

function send(req, res, file) {
  try {
    fs.stat(file, (err, st) => sendStat(req, res, file, err, st));
  } catch {
    // fs.stat throws (instead of calling back) on paths it can't even look up.
    res.writeHead(400);
    res.end();
  }
}

// fd: an already open file (the book, checked by sendBook); it is closed here in every case.
function sendStat(req, res, file, err, st, fd = null) {
  const finish = (status, headers, body) => {
    if (fd !== null) fs.close(fd, () => {});
    res.writeHead(status, headers);
    return res.end(body);
  };
  if (err || !st.isFile()) return finish(404, SEC_HEADERS, "Not found");
  const type = TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  const streamFile = (opts) => {
    const stream = fs.createReadStream(file, fd === null ? opts : { ...opts, fd, autoClose: true });
    stream.on("error", () => {
      if (!res.headersSent) res.writeHead(500, SEC_HEADERS);
      res.end();
    });
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  };
  if (m && (m[1] !== "" || m[2] !== "")) {
    // Range request: lets pdf.js open big books without reading the whole file first.
    let start, end;
    if (m[1] === "") {
      start = Math.max(0, st.size - Number(m[2]));
      end = st.size - 1;
    } else {
      start = Number(m[1]);
      end = m[2] === "" ? st.size - 1 : Math.min(Number(m[2]), st.size - 1);
    }
    if (start > end) return finish(416, { ...SEC_HEADERS, "Content-Range": `bytes */${st.size}` });
    const headers = {
      ...SEC_HEADERS,
      "Content-Type": type,
      "Content-Range": `bytes ${start}-${end}/${st.size}`,
      "Content-Length": end - start + 1,
      "Accept-Ranges": "bytes",
    };
    if (req.method === "HEAD") return finish(206, headers);
    res.writeHead(206, headers);
    return streamFile({ start, end });
  }
  const headers = {
    ...SEC_HEADERS,
    "Content-Type": type,
    "Content-Length": st.size,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
  };
  if (req.method === "HEAD") return finish(200, headers);
  res.writeHead(200, headers);
  streamFile();
}

// Resolve a URL path under a base folder; refuse anything that escapes it.
function inside(base, rel) {
  const p = path.join(base, rel);
  return p.startsWith(base + path.sep) ? p : null;
}

// Only answer requests addressed to this server itself. This blocks DNS rebinding: a web page
// whose domain is made to point at 127.0.0.1 could otherwise read the open book.
// Browsers also say where a request comes from (Sec-Fetch-Site): from another site, only a
// top-level visit of the app itself is allowed (a link to it), never a frame, a script's
// request, the book, its info or the API. Programs that send no such header are not browsers.
const PAGE_PATHS = new Set(["/", "/index.html"]);
function fromUs(req) {
  const { port } = server.address();
  const ours = [`127.0.0.1:${port}`, `localhost:${port}`];
  const origin = req.headers.origin;
  if (!ours.includes(req.headers.host) || (origin && !ours.some((h) => origin === `http://${h}`))) return false;
  const site = req.headers["sec-fetch-site"];
  if (site === "cross-site" || site === "same-site") {
    const visit = req.headers["sec-fetch-mode"] === "navigate" && req.headers["sec-fetch-dest"] === "document";
    return visit && PAGE_PATHS.has(String(req.url).split("?")[0]);
  }
  return true;
}

const server = http.createServer((req, res) => {
  if (!fromUs(req)) {
    res.writeHead(403, SEC_HEADERS);
    return res.end("Forbidden");
  }
  let url, pathname;
  try {
    url = new URL(req.url, "http://x");
    pathname = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400, SEC_HEADERS);
    return res.end();
  }
  if (pathname.includes("\0")) {
    res.writeHead(400, SEC_HEADERS);
    return res.end();
  }
  // POST and PUT exist only under /api/, behind the token. Everything else is read-only.
  if (pathname.startsWith("/api/")) return api(req, res, pathname, url);
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { ...SEC_HEADERS, Allow: "GET, HEAD" });
    return res.end("Method Not Allowed");
  }
  if (pathname === "/book-info") {
    checkSessionSoon();
    res.writeHead(200, { ...SEC_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store" });
    return res.end(req.method === "HEAD" ? undefined : JSON.stringify(bookInfo(url.searchParams.get("proof"))));
  }
  if (pathname === "/alive") return alive(req, res);
  if (pathname === "/book") return serveBook(req, res, url);
  let file = null;
  if (pathname === "/") file = path.join(PUBLIC, "index.html");
  else if (pathname.startsWith("/pdfjs/")) file = inside(PDFJS, pathname.slice(7));
  else file = inside(PUBLIC, pathname);
  if (!file) {
    res.writeHead(403, SEC_HEADERS);
    return res.end();
  }
  send(req, res, file);
});

// The page reads this on start. Websites cannot read it (fromUs() and the browser's CORS
// rules), but any program on this computer can: see docs/SAFETY.md.
// proof: a nonce from mcp.js or another pdftint, answered with HMAC(token, nonce), so they can
// tell this server from another program on a port named in an old session.json.
function bookInfo(nonce) {
  const info = {
    pdftint: true,
    name: current ? path.basename(current.file) : null,
    app: appMode,
    token: TOKEN,
    v: current ? current.v : 0,
    path: current ? current.file : null,
  };
  // The browser keeps one library per address: tell the page when the saved one is elsewhere.
  if (elsewhere) info.library = elsewhere;
  if (typeof nonce === "string" && /^[\w-]{8,128}$/.test(nonce)) info.proof = sessionProof(TOKEN, nonce);
  return info;
}

function serveBook(req, res, url) {
  if (!current) {
    res.writeHead(404, SEC_HEADERS);
    return res.end();
  }
  // A ?v= names one file: never hand a page the bytes of another one. Unknown versions are gone.
  const v = url.searchParams.get("v");
  const entry = v === null ? current : recent.get(Number(v));
  if (!entry || (v !== null && String(Number(v)) !== v)) {
    res.writeHead(410, SEC_HEADERS);
    return res.end();
  }
  sendBook(req, res, entry);
}

// The book as it was checked when it was opened: the same file (device and inode, so a path
// swapped for a link to another file is refused), still starting with %PDF-. Read from the
// descriptor that was checked, so nothing can be swapped in between.
function sendBook(req, res, entry) {
  const gone = (fd) => {
    if (fd !== undefined) fs.close(fd, () => {});
    res.writeHead(410, SEC_HEADERS);
    res.end("The book's file has changed or moved: open it again.");
  };
  fs.open(entry.file, "r", (err, fd) => {
    if (err) return gone();
    fs.fstat(fd, { bigint: true }, (err2, st) => {
      if (err2 || !st.isFile() || st.dev !== entry.dev || st.ino !== entry.ino) return gone(fd);
      const head = Buffer.alloc(5);
      fs.read(fd, head, 0, 5, 0, (err3, n) => {
        if (err3 || n < 5 || head.toString("latin1") !== "%PDF-") return gone(fd);
        sendStat(req, res, entry.file, null, { isFile: () => true, size: Number(st.size) }, fd);
      });
    });
  });
}

// ---------------------------------------------------------------------------------------------
// /api/*: the page's bridge and mcp.js. Every request needs the token; bodies are small JSON.

const KiB = 1024;
const MiB = 1024 * KiB;
const CALL_TIMEOUT = 30000;
const MAX_CALLS = 16;
const DRAIN_MAX = 64 * MiB; // stop listening to a client that keeps sending past this

// One entry per endpoint: the only method it takes and its body cap. The reply cap is larger
// than the design's 256 KiB because a get_page_image answer carries a whole page image.
const ROUTES = new Map([
  ["/api/bridge", { method: "GET", run: bridge }],
  ["/api/bridge/reply", { method: "POST", limit: 8 * MiB, run: bridgeReply }],
  ["/api/mirror", { method: "PUT", limit: 4 * MiB, run: mirror }],
  ["/api/open", { method: "POST", limit: 256 * KiB, run: openPath }],
  ["/api/call", { method: "POST", limit: 256 * KiB, run: call }],
]);

function api(req, res, pathname, url) {
  const route = ROUTES.get(pathname);
  // EventSource cannot set headers, so only the SSE stream may carry the token in its URL.
  const fromUrl = pathname === "/api/bridge" ? url.searchParams.get("t") : null;
  if (!authorized(req, fromUrl)) return answer(req, res, 401, { ok: false, error: "Missing or wrong token." }, { "WWW-Authenticate": "Bearer" });
  if (!route) return answer(req, res, 404, { ok: false, error: "No such endpoint." });
  if (req.method !== route.method) return answer(req, res, 405, { ok: false, error: "Method not allowed." }, { Allow: route.method });
  if (route.method === "GET") return route.run(req, res);
  if (!/^application\/json\s*(;|$)/i.test(req.headers["content-type"] || "")) {
    return answer(req, res, 415, { ok: false, error: "Send JSON (Content-Type: application/json)." });
  }
  readBody(req, route.limit, (status, body) => {
    if (status === 413) return json(res, 413, { ok: false, error: "Request body too large." });
    if (status === 400) return json(res, 400, { ok: false, error: "Request body is not valid JSON." });
    route.run(req, res, body);
  });
}

function sha256(text) {
  return crypto.createHash("sha256").update(String(text)).digest();
}

// Hashing first gives timingSafeEqual two buffers of the same length, whatever was sent.
function authorized(req, fromUrl) {
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || "");
  const given = m ? m[1] : fromUrl;
  return Boolean(given) && crypto.timingSafeEqual(sha256(given), TOKEN_HASH);
}

function json(res, status, body, headers = {}) {
  if (res.headersSent) return res.end();
  res.writeHead(status, { ...SEC_HEADERS, "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(body));
}

// Answer early, but only once the client has finished sending: replying mid-upload makes many
// clients see a reset connection instead of the status.
function answer(req, res, status, body, headers) {
  if (req.complete) return json(res, status, body, headers);
  drain(req, () => json(res, status, body, headers));
}

function drain(req, done) {
  let size = 0;
  req.removeAllListeners("data");
  req.on("data", (c) => {
    size += c.length;
    if (size > DRAIN_MAX) req.destroy();
  });
  req.once("end", done);
  req.on("error", () => {});
  req.resume();
}

// Collect a JSON body up to `limit` bytes. Calls back (0, value), (413) or (400).
function readBody(req, limit, done) {
  if (Number(req.headers["content-length"]) > limit) return drain(req, () => done(413));
  const chunks = [];
  let size = 0;
  req.on("data", (c) => {
    size += c.length;
    if (size > limit) return drain(req, () => done(413));
    chunks.push(c);
  });
  req.on("end", () => {
    if (size > limit) return;
    try {
      done(0, JSON.parse(Buffer.concat(chunks).toString("utf8")));
    } catch {
      done(400);
    }
  });
  req.on("error", () => {});
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Bridge: each open page holds an SSE stream. The most recently connected one gets calls.
const pages = [];
const calls = new Map(); // id → { page, done(status, body) }

function bridge(req, res) {
  res.writeHead(200, { ...SEC_HEADERS, "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
  res.write(": hi\n\n");
  const ping = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) res.write(": ping\n\n");
  }, 30000);
  pages.push(res);
  if (pages.length > 1) tellWindows();
  req.on("close", () => {
    clearInterval(ping);
    const i = pages.indexOf(res);
    if (i >= 0) pages.splice(i, 1);
    tellWindows();
    // Don't make MCP wait 30 s for a window that is gone.
    for (const c of calls.values()) if (c.page === res) c.done(503, { ok: false, error: "The pdftint window was closed." });
  });
}

function sendEvent(res, name, data) {
  res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
}

// Calls go to the newest window only: with several open, each is told how many there are and
// whether it is the one the AI assistant works with.
function tellWindows() {
  for (const page of pages) sendEvent(page, "windows", { count: pages.length, newest: page === pages.at(-1) });
}

// POST /api/call {tool, args}: from mcp.js. Hand it to the page and wait for its reply.
function call(req, res, body) {
  if (!isObject(body) || typeof body.tool !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(body.tool) || (body.args !== undefined && !isObject(body.args))) {
    return json(res, 400, { ok: false, error: "Expected { tool, args }." });
  }
  const page = pages.at(-1);
  if (!page) return json(res, 503, { ok: false, error: "No pdftint window is open." });
  if (calls.size >= MAX_CALLS) return json(res, 503, { ok: false, error: "pdftint is busy: too many calls at once." });
  const id = crypto.randomUUID();
  const timer = setTimeout(() => done(504, { ok: false, error: "The pdftint window did not answer within 30 seconds." }), CALL_TIMEOUT);
  function done(status, out) {
    if (!calls.delete(id)) return;
    clearTimeout(timer);
    json(res, status, out);
  }
  calls.set(id, { page, done });
  // The caller gave up (closed its connection): forget the call.
  res.on("close", () => {
    calls.delete(id);
    clearTimeout(timer);
  });
  sendEvent(page, "call", { id, tool: body.tool, args: body.args ?? {} });
}

// POST /api/bridge/reply {id, ok, result?, error?}: from the page.
function bridgeReply(req, res, body) {
  if (!isObject(body) || typeof body.id !== "string" || typeof body.ok !== "boolean") {
    return json(res, 400, { ok: false, error: "Expected { id, ok, result?, error? }." });
  }
  const c = calls.get(body.id);
  if (!c) return json(res, 404, { ok: false, error: "No such call (it may have timed out)." });
  c.done(200, body.ok ? { ok: true, result: body.result ?? null } : { ok: false, error: String(body.error ?? "Failed.").slice(0, 2000) });
  res.writeHead(204, SEC_HEADERS);
  res.end();
}

// PUT /api/mirror {books?, notes?}: a copy of the browser library, so MCP can read it offline.
// The page sends the two halves apart (a page turn changes only the books), so a half replaces
// that half of the copy kept here; the first request must carry both (else 409).
// Writes are serialized; when several arrive during one write, only the newest is written.
let mirrorQueued = null;
let mirrorWriting = false;

// Only the fields mcp.js reads are kept, each checked and capped: whatever else a request
// carries never reaches library.json.
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : undefined);
const int = (v, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : undefined);
const time = (v) => (Number.isFinite(v) && v >= 0 ? v : undefined);
const filled = (v, max) => typeof v === "string" && v.length > 0 && v.length <= max;

function mirrorBook(b) {
  return {
    id: b.id, name: str(b.name, 1024), pages: int(b.pages, 0, 1e6), page: int(b.page, 1, 1e6),
    progress: Number.isFinite(b.progress) ? Math.min(1, Math.max(0, b.progress)) : undefined,
    opened: time(b.opened), path: str(b.path, 4096),
  };
}

function mirrorNote(n) {
  return {
    id: n.id, book: n.book, kind: n.kind, page: int(n.page, 1, 1e6), color: int(n.color, 0, 3),
    text: str(n.text, 2000), note: str(n.note, 10000), created: time(n.created), updated: time(n.updated),
  };
}

let mirrorState = null; // { books, notes }: the library copy as last received

function mirror(req, res, body) {
  const books = isObject(body) ? body.books : undefined;
  const notes = isObject(body) ? body.notes : undefined;
  const ok = isObject(body) && (books !== undefined || notes !== undefined) &&
    (books === undefined || (Array.isArray(books) && books.length <= 1000 && books.every((b) => isObject(b) && filled(b.id, 2048)))) &&
    (notes === undefined || (Array.isArray(notes) && notes.length <= 100000 &&
      notes.every((n) => isObject(n) && filled(n.id, 100) && filled(n.book, 2048) && (n.kind === "marker" || n.kind === "bookmark"))));
  if (!ok) return json(res, 400, { ok: false, error: "Expected { books: [{ id, … }], notes: [{ id, book, kind, … }] } (or one of them)." });
  if (!mirrorState && (books === undefined || notes === undefined)) {
    return json(res, 409, { ok: false, error: "Send the whole library first." });
  }
  mirrorState = {
    books: books ? books.map(mirrorBook) : mirrorState.books,
    notes: notes ? notes.map(mirrorNote) : mirrorState.notes,
  };
  const text = JSON.stringify({ version: 1, saved: Date.now(), port: server.address().port, ...mirrorState });
  const reply = (err) => {
    if (err) return json(res, 500, { ok: false, error: "Could not save the library mirror." });
    res.writeHead(204, SEC_HEADERS);
    res.end();
  };
  // An empty library on this address never replaces the reader's real one, saved from another
  // address: MCP keeps reading that one, and the next start can still say where it is.
  if (mirrorState.books.length || mirrorState.notes.length) keepOther = false;
  if (keepOther) return reply(null);
  // Another pdftint owns the session (MCP talks to it): its window's library is the one on disk.
  // This one's is kept, and written if this server takes the session over later.
  if (!ownSession) {
    mirrorBacklog = text;
    return reply(null);
  }
  queueMirror(text, reply);
}

// { port, books } when library.json was last written from another port and holds books, else
// null. Read once, when this server starts listening. Before v0.4 the file did not name its
// port: it was nearly always the default one.
let elsewhere = null;
let keepOther = false; // library.json is another address's, and this one has had nothing to save yet
function findLibrary() {
  const lib = readDataJson(LIBRARY, 5 * MiB);
  const port = int(lib?.port, 1, 65535) ?? DEFAULT_PORT;
  const books = Array.isArray(lib?.books) ? lib.books.length : 0;
  elsewhere = books && port !== server.address().port ? { port, books } : null;
  keepOther = elsewhere !== null;
}

let mirrorBacklog = null;
function queueMirror(text, reply) {
  if (mirrorQueued) {
    mirrorQueued.text = text;
    mirrorQueued.replies.push(reply);
  } else {
    mirrorQueued = { text, replies: reply ? [reply] : [] };
  }
  if (!mirrorWriting) writeMirrors();
}

async function writeMirrors() {
  mirrorWriting = true;
  while (mirrorQueued) {
    const { text, replies } = mirrorQueued;
    mirrorQueued = null;
    let err = null;
    try {
      await writeAtomic(LIBRARY, text);
    } catch (e) {
      err = e;
      console.error("Could not write library.json:", e.message);
    }
    for (const reply of replies) reply(err);
  }
  mirrorWriting = false;
}

// Temp file + rename, so mcp.js never reads half a file. Windows can refuse the rename for a
// moment while another process reads the old file, so try again briefly.
async function writeAtomic(name, text) {
  const dir = ensureDataDir();
  const tmp = path.join(dir, `${name}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`);
  await fsp.writeFile(tmp, text, { mode: 0o600 });
  for (let attempt = 0; ; attempt++) {
    try {
      return await fsp.rename(tmp, path.join(dir, name));
    } catch (e) {
      if (attempt < 4 && ["EPERM", "EBUSY", "EACCES"].includes(e.code)) {
        await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
        continue;
      }
      await fsp.rm(tmp, { force: true });
      throw e;
    }
  }
}

// POST /api/open {path}: make a local PDF the current book and tell the page to load it.
let bookSeq = current ? current.v : 0;

async function openPath(req, res, body) {
  const bad = (error) => json(res, 400, { ok: false, error });
  const p = isObject(body) ? body.path : null;
  if (typeof p !== "string" || !p || p.length > 4096 || p.includes("\0")) return bad("Expected { path }.");
  if (!path.isAbsolute(p)) return bad("The path must be absolute.");
  // A network path (\\host\share) would make Windows contact that host and send credentials.
  if (process.platform === "win32" && /^[\\/]{2}/.test(p)) return bad("Network paths are not allowed.");
  if (path.extname(p).toLowerCase() !== ".pdf") return bad("Only .pdf files can be opened.");
  const file = path.resolve(p);
  let fh, pinned;
  try {
    // stat before open: opening a FIFO or device for reading could block forever.
    if (!(await fsp.stat(file)).isFile()) return bad("Not a regular file.");
    fh = await fsp.open(file, "r");
    // What was opened is what is checked and later served (sendBook): this very file.
    const st = await fh.stat({ bigint: true });
    if (!st.isFile()) return bad("Not a regular file.");
    pinned = identity(st);
    const head = Buffer.alloc(5);
    const { bytesRead } = await fh.read(head, 0, 5, 0);
    if (bytesRead < 5 || head.toString("latin1") !== "%PDF-") return bad("This file is not a PDF.");
  } catch {
    return json(res, 404, { ok: false, error: "File not found or not readable." });
  } finally {
    await fh?.close().catch(() => {});
  }
  current = { file, v: ++bookSeq, ...pinned };
  recent.set(current.v, current);
  if (recent.size > 4) recent.delete(recent.keys().next().value);
  const info = { name: path.basename(file), v: current.v, path: file };
  const page = pages.at(-1);
  if (page) sendEvent(page, "open", info);
  // shown: a window got it. A second launch handing its book over opens a window otherwise.
  json(res, 200, { ok: true, ...info, shown: Boolean(page) });
}

// App mode: the page holds this connection open; when every window is gone, stop the server.
const clients = new Set();
let everConnected = false;
function alive(req, res) {
  res.writeHead(200, { ...SEC_HEADERS, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
  res.write(": hi\n\n");
  const ping = setInterval(() => {
    if (!res.writableEnded && !res.destroyed) res.write(": ping\n\n");
  }, 30000);
  clients.add(res);
  everConnected = true;
  req.on("close", () => {
    clearInterval(ping);
    clients.delete(res);
    setTimeout(() => { if (appMode && everConnected && clients.size === 0) process.exit(0); }, 5000);
  });
}

// Start a program without waiting for it. A program that cannot start (not installed, no
// desktop) must not crash the server: onError gets the chance to try something else.
function launch(cmd, argv, onError) {
  const child = spawn(cmd, argv, { detached: true, stdio: "ignore" });
  child.on("error", onError);
  child.unref();
}

// --app: an app window from a Chromium browser on Windows, macOS or Linux (find-browser.js).
// Otherwise, or if that browser fails to start: a tab in the default browser.
function openUi(url) {
  const browser = appMode && findBrowser();
  if (browser) {
    launch(browser, [`--app=${url}`, "--window-size=1280,900"], () => openInDefaultBrowser(url));
    return;
  }
  openInDefaultBrowser(url);
}

function openInDefaultBrowser(url) {
  if (process.platform === "win32") {
    exec(`start "" "${url}"`);
    return;
  }
  const opener = process.platform === "darwin" ? "open" : "xdg-open";
  launch(opener, [url], () => console.log(`Could not open a browser: open ${url} yourself.`));
}

// session.json tells mcp.js where this app listens and which token to send. Without it pdftint
// still works; only MCP can't reach it.
// One pdftint owns it at a time: a second one (another port, same data folder) leaves a live
// owner's session alone, so MCP keeps working with the first window, and takes the session
// over only once the owner is gone (checked now and then, and when a page asks for book-info).
// Only the owner writes library.json: each port has its own browser library.
let sessionFile = null;
let ownSession = false;
let sessionCheck = null; // the check running now
let sessionCheckedAt = 0;
const SESSION_RECHECK = 15000;

function checkSession() {
  sessionCheck ??= claimSession().finally(() => {
    sessionCheck = null;
    sessionCheckedAt = Date.now();
  });
  return sessionCheck;
}

function checkSessionSoon() {
  if (!server.listening || Date.now() - sessionCheckedAt < 1000) return;
  checkSession();
}

async function claimSession() {
  const s = readDataJson(SESSION, 4096);
  if (s?.pid === process.pid && s.token === TOKEN) {
    ownSession = true;
    return;
  }
  // Someone else's: keep it while that pdftint still answers on its port.
  if (s && (await sessionLive(s))) {
    ownSession = false;
    return;
  }
  try {
    writeDataFileSync(SESSION, JSON.stringify({ port: server.address().port, token: TOKEN, pid: process.pid, version }));
    sessionFile = path.join(ensureDataDir(), SESSION);
    ownSession = true;
  } catch (e) {
    console.error("Could not write session.json (MCP will not find this app):", e.message);
    return;
  }
  if (mirrorBacklog) {
    const text = mirrorBacklog;
    mirrorBacklog = null;
    queueMirror(text, null);
  }
}

// Remove it on the way out, only if it still names this process.
process.on("exit", () => {
  if (!sessionFile) return;
  try {
    if (JSON.parse(fs.readFileSync(sessionFile, "utf8")).pid === process.pid) fs.unlinkSync(sessionFile);
  } catch {
    // Already gone or unreadable: nothing to clean up.
  }
});
// Ctrl+C, kill, or closing the console window: exit normally so the handler above runs.
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => process.exit(0));

// Is another pdftint answering on this port? Calls back exactly once with true or false.
// Only pdftint counts: other apps (e.g. `vite preview`) also like port 4173.
function probe(port, done) {
  let answered = false;
  const finish = (ours) => { if (!answered) { answered = true; done(ours); } };
  const req = http.get(`http://127.0.0.1:${port}/book-info`, (r) => {
    let body = "";
    r.setEncoding("utf8");
    r.on("data", (c) => { if (body.length < 4096) body += c; });
    r.on("end", () => {
      try { finish(r.statusCode === 200 && JSON.parse(body).pdftint === true); } catch { finish(false); }
    });
    r.on("close", () => finish(false)); // cut off before the end
  });
  req.setTimeout(2000, () => req.destroy());
  req.on("error", () => finish(false));
  req.on("close", () => finish(false));
}

// pdftint already runs on this port and owns the session in our data folder: give it the book
// (it opens in the window already there, with the same library). Resolves true if it took it.
async function handOver(port, file) {
  const s = readDataJson(SESSION, 4096);
  if (s?.port !== port || !(await sessionLive(s))) return false;
  const body = JSON.stringify({ path: file });
  const out = await new Promise((resolve) => {
    const req = http.request(
      { host: "127.0.0.1", port, path: "/api/open", method: "POST", agent: false, timeout: 5000,
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body), Authorization: `Bearer ${s.token}` } },
      (r) => {
        let text = "";
        r.setEncoding("utf8");
        r.on("data", (c) => { if (text.length < 65536) text += c; });
        r.on("end", () => { try { resolve(r.statusCode === 200 ? JSON.parse(text) : null); } catch { resolve(null); } });
      }
    );
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
    req.end(body);
  });
  if (!out?.ok) return false;
  console.log(`pdftint is already running at http://127.0.0.1:${port}/: it opened ${path.basename(file)}.`);
  if (!out.shown && !noOpen) openUi(`http://127.0.0.1:${port}/`);
  return true;
}

// Try ports from `port` up until one is free.
function listen(port) {
  server.once("error", (e) => {
    if (e.code !== "EADDRINUSE" || port >= firstPort + 30) throw e;
    probe(port, async (ours) => {
      if (ours && !book) {
        // Already running: just open another window on it (same address keeps your settings).
        if (!noOpen) openUi(`http://127.0.0.1:${port}/`);
        setTimeout(() => process.exit(0), 1500);
      } else if (ours && (await handOver(port, book))) {
        setTimeout(() => process.exit(0), 1500);
      } else listen(port + 1);
    });
  });
  server.listen(port, "127.0.0.1");
}

// Registered once (not per listen() attempt), so failed attempts leave nothing behind.
server.on("listening", () => {
  server.removeAllListeners("error");
  findLibrary();
  checkSession();
  setInterval(checkSession, SESSION_RECHECK).unref();
  const url = `http://127.0.0.1:${server.address().port}/`;
  console.log(`pdftint running at ${url}`);
  if (book) console.log(`Book: ${book}`);
  console.log("Close this window (or Ctrl+C) to stop.");
  if (!noOpen) openUi(url);
});

listen(firstPort);
