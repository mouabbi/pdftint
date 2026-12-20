// datadir.js: where the data folder is, keeping it private, and telling a live session from a
// stale one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { dataDir, pidAlive, sessionLive, sessionProof } from "../datadir.js";
import { ROOT, tempDir, removeDir } from "./helpers.js";

test("dataDir: PDFTINT_DATA, else the usual per-user folder", () => {
  assert.equal(dataDir({ PDFTINT_DATA: "x" }, "linux", "/home/a"), path.resolve("x"));
  assert.equal(dataDir({ APPDATA: "C:\\Users\\a\\AppData\\Roaming" }, "win32", "C:\\Users\\a"), path.join("C:\\Users\\a\\AppData\\Roaming", "pdftint"));
  assert.equal(dataDir({}, "darwin", "/Users/a"), path.join("/Users/a", "Library", "Application Support", "pdftint"));
  assert.equal(dataDir({}, "linux", "/home/a"), path.join("/home/a", ".config", "pdftint"));
});

// Windows has no mode bits: there the folder keeps the permissions it inherits (docs/SAFETY.md).
test("an existing data folder that others can read is made private", { skip: process.platform === "win32" }, () => {
  const parent = tempDir("pdftint-mode-");
  const dir = path.join(parent, "data");
  fs.mkdirSync(dir, { mode: 0o755 });
  fs.chmodSync(dir, 0o755);
  try {
    execFileSync(process.execPath, ["-e", 'import("./datadir.js").then((m) => m.writeDataFileSync("x.json", "{}"))'], { cwd: ROOT, env: { ...process.env, PDFTINT_DATA: dir } });
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
    assert.equal(fs.statSync(path.join(dir, "x.json")).mode & 0o777, 0o600);
  } finally {
    removeDir(parent);
  }
});

test("sessionLive: only a live process that proves it knows the token", async () => {
  assert.equal(pidAlive(process.pid), true);
  assert.equal(pidAlive(2 ** 22 + 12345), false);
  assert.equal(await sessionLive(null), false);
  assert.equal(await sessionLive({ port: 1, token: "t", pid: 2 ** 22 + 12345 }), false, "dead process");

  let answer = (nonce) => ({ pdftint: true, proof: sessionProof("right", nonce) });
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.headers.authorization);
    const nonce = new URL(req.url, "http://x").searchParams.get("proof");
    res.end(JSON.stringify(answer(nonce)));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    assert.equal(await sessionLive({ port, token: "right", pid: process.pid }), true);
    assert.equal(await sessionLive({ port, token: "wrong", pid: process.pid }), false);
    answer = () => ({ pdftint: true });
    assert.equal(await sessionLive({ port, token: "right", pid: process.pid }), false, "no proof");
    assert.deepEqual(seen, [undefined, undefined, undefined], "the token itself is never sent");
  } finally {
    server.close();
  }
});
