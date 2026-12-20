// Where pdftint keeps its few files on this computer: session.json (how MCP finds the running
// app) and library.json (a mirror of the browser's library, so MCP can read it while the app is
// closed). Shared by server.js and mcp.js. Zero dependencies.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

export const SESSION = "session.json";
export const LIBRARY = "library.json";

// PDFTINT_DATA wins (tests, portable installs); otherwise the usual per-user config folder.
export function dataDir(env = process.env, platform = process.platform, home = os.homedir()) {
  if (env.PDFTINT_DATA) return path.resolve(env.PDFTINT_DATA);
  if (platform === "win32") return path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "pdftint");
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "pdftint");
  return path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "pdftint");
}

// Create the folder (only this user may read it) and return its path. The mode applies only to
// a new folder, so an existing one that others can read is narrowed too (POSIX; on Windows the
// folder keeps the permissions it inherits, see docs/SAFETY.md).
let checkedMode = "";
export function ensureDataDir() {
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== "win32" && checkedMode !== dir) {
    checkedMode = dir;
    try {
      if (fs.statSync(dir).mode & 0o077) fs.chmodSync(dir, 0o700);
    } catch (e) {
      // Not ours to change (another owner): say so on stderr (mcp.js owns stdout).
      console.error(`pdftint: could not make ${dir} private:`, e.message);
    }
  }
  return dir;
}

// Read a small JSON file from the data folder. Returns null when it is missing, too big or broken:
// callers treat all three as "nothing there".
export function readDataJson(name, maxBytes = 4 * 1024 * 1024) {
  const file = path.join(dataDir(), name);
  try {
    if (fs.statSync(file).size > maxBytes) return null;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

// Write a file so readers never see half of it: write a temp file next to it, then rename.
export function writeDataFileSync(name, text) {
  const dir = ensureDataDir();
  const tmp = path.join(dir, `${name}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, path.join(dir, name));
}

// ---- the running app's session (session.json: { port, token, pid, version })

// The proof that a server knows the session token, without sending the token: HMAC(token, nonce).
export const sessionProof = (token, nonce) => crypto.createHmac("sha256", String(token)).update(String(nonce)).digest("hex");

// Is the process alive? (EPERM: alive, but another user's.)
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

// Does the session's server still run and answer on its port? It must prove that it knows the
// token (GET /book-info?proof=<nonce> → HMAC), so a stale session.json never makes anyone send
// the token or tool arguments to another program that took the port. Resolves true or false.
export function sessionLive(s, timeout = 2000) {
  if (!s || typeof s !== "object" || !Number.isInteger(s.port) || typeof s.token !== "string" || !pidAlive(s.pid)) {
    return Promise.resolve(false);
  }
  const nonce = crypto.randomBytes(16).toString("hex");
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
    const req = http.get({ host: "127.0.0.1", port: s.port, path: `/book-info?proof=${nonce}`, agent: false, timeout }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (c) => { if (body.length < 8192) body += c; });
      res.on("end", () => {
        try {
          const info = JSON.parse(body);
          finish(res.statusCode === 200 && info?.pdftint === true && info.proof === sessionProof(s.token, nonce));
        } catch {
          finish(false);
        }
      });
      res.on("error", () => finish(false));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => finish(false));
    req.on("close", () => finish(false));
  });
}
