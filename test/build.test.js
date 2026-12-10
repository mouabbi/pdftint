// Runs the release build and checks that both versions contain what they need.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

test("npm run build makes the web version and the local app", () => {
  execFileSync(process.execPath, ["scripts/build.js"], { cwd: ROOT, stdio: "pipe" });
  const has = (p) => assert.ok(fs.existsSync(path.join(ROOT, "dist", p)), `dist/${p} is missing`);

  for (const f of ["index.html", "app.js", "themes.json", "core/recolor.js", "pdfjs/build/pdf.mjs", "pdfjs/build/pdf.worker.mjs", "pdfjs/cmaps", "pdfjs/standard_fonts", "pdfjs/LICENSE"]) {
    has("web/" + f);
  }
  const app = `pdftint-${version}/`;
  for (const f of ["server.js", "package.json", "LICENSE", "pdftint.vbs", "public/app.js", "node_modules/pdfjs-dist/build/pdf.mjs"]) {
    has(app + f);
  }
});

test("app paths are relative, so the web version works from a subfolder", () => {
  const html = fs.readFileSync(path.join(ROOT, "public/index.html"), "utf8");
  assert.doesNotMatch(html, /(src|href)="\/(?!\/)/, "index.html must not use absolute /paths");
  const js = fs.readdirSync(path.join(ROOT, "public"), { recursive: true }).filter((f) => f.endsWith(".js"));
  for (const f of js) {
    const src = fs.readFileSync(path.join(ROOT, "public", f), "utf8");
    assert.doesNotMatch(src, /(from |import\(|fetch\(|EventSource\()["']\//, `${f} must not load absolute /paths`);
  }
});
