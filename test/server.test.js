// Starts the real server and checks what it serves.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BOOK = fileURLToPath(new URL("fixtures/sample.pdf", import.meta.url));
let server, base;

before(async () => {
  server = spawn(process.execPath, ["server.js", BOOK, "--no-open", "--port=4390"], { cwd: ROOT });
  base = await new Promise((resolve, reject) => {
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
});

after(() => server?.kill());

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
  const info = await (await fetch(base + "book-info")).json();
  assert.deepEqual(info, { pdftint: true, name: "sample.pdf", app: false });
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
  const child = spawn(process.execPath, ["server.js", "--no-open", "--port=4395"], { cwd: ROOT });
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
