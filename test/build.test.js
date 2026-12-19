// Runs the release build and checks that both versions contain what they need.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

test("npm run build makes the web version and the local app", () => {
  execFileSync(process.execPath, ["scripts/build.js"], { cwd: ROOT, stdio: "pipe" });
  const has = (p) => assert.ok(fs.existsSync(path.join(ROOT, "dist", p)), `dist/${p} is missing`);

  for (const f of ["index.html", "app.js", "themes.json", "core/recolor.js", "viewer/recolor-worker.js", "ui/outline.js", "bridge.js", "pdfjs/build/pdf.mjs", "pdfjs/build/pdf.worker.mjs", "pdfjs/cmaps", "pdfjs/standard_fonts", "pdfjs/LICENSE"]) {
    has("web/" + f);
  }
  const app = `pdftint-${version}/`;
  for (const f of ["server.js", "find-browser.js", "datadir.js", "mcp.js", "package.json", "LICENSE", "pdftint.vbs", "public/app.js", "node_modules/pdfjs-dist/build/pdf.mjs"]) {
    has(app + f);
  }
});

test("app paths are relative, so the web version works from a subfolder", () => {
  const html = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
  assert.doesNotMatch(html, /(src|href)="\/(?!\/)/, "index.html must not use absolute /paths");
  const js = fs.readdirSync(path.join(ROOT, "public"), { recursive: true }).filter((f) => f.endsWith(".js"));
  for (const f of js) {
    const src = fs.readFileSync(path.join(ROOT, "public", f), "utf8");
    assert.doesNotMatch(src, /(from |import\(|fetch\(|EventSource\(|new URL\()["']\//, `${f} must not load absolute /paths`);
  }
});

test("built local app starts and serves the app and pdf.js", async () => {
  const appDir = path.join(ROOT, "dist", `pdftint-${version}`);
  if (!fs.existsSync(appDir)) execFileSync(process.execPath, ["scripts/build.js"], { cwd: ROOT, stdio: "pipe" });

  // A temp data folder, so the test never touches the real session.json.
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "pdftint-build-"));
  const child = spawn(process.execPath, ["server.js", "--no-open", "--port=4410"], { cwd: appDir, env: { ...process.env, PDFTINT_DATA: data } });
  try {
    const base = await new Promise((resolve, reject) => {
      let out = "";
      child.stdout.on("data", (b) => {
        out += b;
        const m = /running at (http:\/\/\S+)/.exec(out);
        if (m) resolve(m[1]);
      });
      child.stderr.on("data", (b) => (out += b));
      child.on("exit", (code) => reject(new Error(`built server exited (${code}): ${out}`)));
      setTimeout(() => reject(new Error("built server did not start: " + out)), 10000);
    });
    assert.equal((await fetch(base)).status, 200);
    assert.equal((await fetch(base + "pdfjs/build/pdf.mjs")).status, 200);
  } finally {
    child.kill();
    fs.rmSync(data, { recursive: true, force: true });
  }
});

test("built local app includes a working MCP server", () => {
  const appDir = path.join(ROOT, "dist", `pdftint-${version}`);
  if (!fs.existsSync(appDir)) execFileSync(process.execPath, ["scripts/build.js"], { cwd: ROOT, stdio: "pipe" });
  const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } } };
  const out = execFileSync(process.execPath, ["mcp.js"], { cwd: appDir, input: JSON.stringify(init) + "\n", encoding: "utf8", env: { ...process.env, PDFTINT_DATA: os.tmpdir() } });
  const reply = JSON.parse(out.trim());
  assert.equal(reply.result.serverInfo.name, "pdftint");
  assert.equal(reply.result.serverInfo.version, version);
});
