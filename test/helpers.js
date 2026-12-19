// Shared by server.test.js and mcp.test.js: start server.js in a throwaway data folder, make raw
// HTTP requests (fetch won't let us set Host or Origin), and play the page's side of the bridge.
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url));

export const tempDir = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

// Windows can hold a file for a moment after its process ends: retry instead of failing.
export const removeDir = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

// Start the server; resolves once it prints its address.
export function startServer(args, data) {
  const child = spawn(process.execPath, ["server.js", ...args], { cwd: ROOT, env: { ...process.env, PDFTINT_DATA: data } });
  const started = new Promise((resolve, reject) => {
    let out = "";
    child.stdout.on("data", (b) => {
      out += b;
      const m = /running at (http:\/\/\S+)/.exec(out);
      if (m) resolve(m[1]);
    });
    child.stderr.on("data", (b) => (out += b));
    child.on("exit", (code) => reject(new Error(`server exited (${code}): ${out}`)));
    setTimeout(() => reject(new Error("server did not start: " + out)), 10000);
  });
  return { child, started };
}

// One request with full control over headers and body. Resolves { status, headers, text, json }.
export function request(base, method, pathname, { headers = {}, body } = {}) {
  const { hostname, port } = new URL(base);
  return new Promise((resolve, reject) => {
    const req = http.request({ host: hostname, port, method, path: pathname, headers, agent: false }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (c) => (text += c));
      res.on("end", () => {
        let json = null;
        try {
          json = JSON.parse(text);
        } catch {
          // Not JSON: callers look at text.
        }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on("error", reject);
    req.end(body);
  });
}

export const auth = (token, extra = {}) => ({ Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...extra });

// A stand-in for public/bridge.js: holds the SSE stream, records events, and answers calls with
// onCall(call) → { ok, result?, error? }.
export function fakePage(base, token, onCall) {
  const events = [];
  const waiters = [];
  let req;
  const ready = new Promise((resolve, reject) => {
    req = http.get(`${base}api/bridge?t=${encodeURIComponent(token)}`, (res) => {
      if (res.statusCode !== 200) return reject(new Error(`bridge answered ${res.statusCode}`));
      let buf = "";
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        resolve(); // the first chunk (": hi") means the server has registered us
        buf += chunk;
        let end;
        while ((end = buf.indexOf("\n\n")) !== -1) {
          const block = buf.slice(0, end);
          buf = buf.slice(end + 2);
          const name = /^event: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (name) handle({ event: name, data: JSON.parse(data) });
        }
      });
      res.on("error", () => {});
    });
    req.on("error", () => {});
  });
  function handle(ev) {
    events.push(ev);
    for (const w of waiters.splice(0)) w();
    if (ev.event === "call" && onCall) {
      Promise.resolve(onCall(ev.data)).then((reply) => {
        if (reply) request(base, "POST", "/api/bridge/reply", { headers: auth(token), body: JSON.stringify({ id: ev.data.id, ...reply }) });
      });
    }
  }
  // Resolves with the first recorded event named `name` (waits for it if needed).
  async function next(name) {
    for (;;) {
      const ev = events.find((e) => e.event === name);
      if (ev) return ev;
      await new Promise((r) => waiters.push(r));
    }
  }
  return { events, ready, next, close: () => req.destroy() };
}
