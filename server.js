#!/usr/bin/env node
// pdftint: tiny local server. Zero dependencies besides pdfjs-dist (served to the browser).
// Usage: node server.js ["path/to/book.pdf"] [--app] [--no-open] [--port=4173]
//   --app      open in its own window (Edge/Chrome/Brave/Chromium app mode) and stop when that window closes
//   --no-open  only start the server, don't open a window
//   --port=N   first port to try (default 4173; the next free one is used if it is taken)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { exec, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { findBrowser } from "./find-browser.js";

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
const firstPort = portArg ? Number(portArg.slice(7)) : 4173;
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

const SEC_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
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

function sendStat(req, res, file, err, st) {
  if (err || !st.isFile()) {
    res.writeHead(404, SEC_HEADERS);
    return res.end("Not found");
  }
  const type = TYPES[path.extname(file).toLowerCase()] || "application/octet-stream";
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
  const streamFile = (opts) => {
    const stream = fs.createReadStream(file, opts);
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
    if (start > end) {
      res.writeHead(416, { ...SEC_HEADERS, "Content-Range": `bytes */${st.size}` });
      return res.end();
    }
    res.writeHead(206, {
      ...SEC_HEADERS,
      "Content-Type": type,
      "Content-Range": `bytes ${start}-${end}/${st.size}`,
      "Content-Length": end - start + 1,
      "Accept-Ranges": "bytes",
    });
    if (req.method === "HEAD") return res.end();
    return streamFile({ start, end });
  }
  res.writeHead(200, {
    ...SEC_HEADERS,
    "Content-Type": type,
    "Content-Length": st.size,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
  });
  if (req.method === "HEAD") return res.end();
  streamFile();
}

// Resolve a URL path under a base folder; refuse anything that escapes it.
function inside(base, rel) {
  const p = path.join(base, rel);
  return p.startsWith(base + path.sep) ? p : null;
}

// Only answer requests addressed to this server itself. This blocks DNS rebinding: a web page
// whose domain is made to point at 127.0.0.1 could otherwise read the open book.
function fromUs(req) {
  const { port } = server.address();
  const ours = [`127.0.0.1:${port}`, `localhost:${port}`];
  const origin = req.headers.origin;
  return ours.includes(req.headers.host) && (!origin || ours.some((h) => origin === `http://${h}`));
}

const server = http.createServer((req, res) => {
  if (!fromUs(req)) {
    res.writeHead(403, SEC_HEADERS);
    return res.end("Forbidden");
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { ...SEC_HEADERS, Allow: "GET, HEAD" });
    return res.end("Method Not Allowed");
  }
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://x").pathname);
  } catch {
    res.writeHead(400, SEC_HEADERS);
    return res.end();
  }
  if (pathname.includes("\0")) {
    res.writeHead(400, SEC_HEADERS);
    return res.end();
  }
  if (pathname === "/book-info") {
    res.writeHead(200, { ...SEC_HEADERS, "Content-Type": "application/json" });
    return res.end(req.method === "HEAD" ? undefined : JSON.stringify({ pdftint: true, name: book ? path.basename(book) : null, app: appMode }));
  }
  if (pathname === "/alive") return alive(req, res);
  if (pathname === "/book") return book ? send(req, res, book) : (res.writeHead(404, SEC_HEADERS), res.end());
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

// Try ports from `port` up until one is free.
function listen(port) {
  server.once("error", (e) => {
    if (e.code !== "EADDRINUSE" || port >= firstPort + 30) throw e;
    probe(port, (ours) => {
      if (ours && !book) {
        // Already running: just open another window on it (same address keeps your settings).
        if (!noOpen) openUi(`http://127.0.0.1:${port}/`);
        setTimeout(() => process.exit(0), 1500);
      } else listen(port + 1);
    });
  });
  server.listen(port, "127.0.0.1");
}

// Registered once (not per listen() attempt), so failed attempts leave nothing behind.
server.on("listening", () => {
  server.removeAllListeners("error");
  const url = `http://127.0.0.1:${server.address().port}/`;
  console.log(`pdftint running at ${url}`);
  if (book) console.log(`Book: ${book}`);
  console.log("Close this window (or Ctrl+C) to stop.");
  if (!noOpen) openUi(url);
});

listen(firstPort);
