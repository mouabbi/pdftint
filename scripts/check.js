// Static sanity checks: JS syntax across all source/test/script files,
// JSON validity, required repository docs, LF line endings, and Markdown links/images.
// Usage: npm run check

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKIP_DIRS = new Set([".git", "node_modules", "dist"]);
const LF_EXTS = new Set([".js", ".json", ".md", ".yml", ".yaml", ".css", ".html"]);

function walk(dir, pred, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, pred, out);
    else if (entry.isFile() && pred(entry.name, full)) out.push(full);
  }
  return out;
}

const jsFiles = [
  path.join(ROOT, "server.js"),
  path.join(ROOT, "find-browser.js"),
  path.join(ROOT, "datadir.js"),
  path.join(ROOT, "mcp.js"),
  ...walk(path.join(ROOT, "public"), (n) => n.endsWith(".js")),
  ...walk(path.join(ROOT, "scripts"), (n) => n.endsWith(".js")),
  ...walk(path.join(ROOT, "test"), (n) => n.endsWith(".js")),
  ...walk(path.join(ROOT, "e2e"), (n) => n.endsWith(".js")),
];

let failed = false;

for (const file of jsFiles) {
  try {
    execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
  } catch (e) {
    failed = true;
    console.error(`Syntax check failed: ${path.relative(ROOT, file)}`);
    if (e.stderr) console.error(String(e.stderr));
  }
}

const jsonFiles = ["package.json", "public/themes.json"];
for (const rel of jsonFiles) {
  try {
    JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));
  } catch (e) {
    failed = true;
    console.error(`Invalid JSON in ${rel}: ${e.message}`);
  }
}

const requiredDocs = [
  "README.md",
  "LICENSE",
  "CONTRIBUTING.md",
  "CODE_OF_CONDUCT.md",
  "SECURITY.md",
  "CHANGELOG.md",
  "AGENTS.md",
  "CLAUDE.md",
  "docs/USAGE.md",
  "docs/SAFETY.md",
  "docs/ARCHITECTURE.md",
];
for (const rel of requiredDocs) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p) || fs.statSync(p).size === 0) {
    failed = true;
    console.error(`Missing or empty required file: ${rel}`);
  }
}

const lfFiles = walk(ROOT, (n) => LF_EXTS.has(path.extname(n).toLowerCase()));
for (const file of lfFiles) {
  const buf = fs.readFileSync(file);
  if (buf.includes("\r\n")) {
    failed = true;
    console.error(`CRLF line ending found (expected LF): ${path.relative(ROOT, file)}`);
  }
}

const mdFiles = [
  ...fs.readdirSync(ROOT).filter((n) => n.endsWith(".md")).map((n) => path.join(ROOT, n)),
  ...walk(path.join(ROOT, "docs"), (n) => n.endsWith(".md")),
];
const external = /^(?:https?:|mailto:|data:|#)/i;
let linkCount = 0;

for (const mdFile of mdFiles) {
  const raw = fs.readFileSync(mdFile, "utf8").replace(/```[\s\S]*?```/g, "");
  const targets = [];
  for (const m of raw.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) targets.push(m[1]);
  for (const m of raw.matchAll(/\b(?:src|href)=["']([^"']+)["']/g)) targets.push(m[1]);

  for (const target of targets) {
    if (external.test(target)) continue;
    const clean = target.split(/[?#]/)[0];
    if (!clean) continue;
    linkCount++;
    const resolved = path.resolve(path.dirname(mdFile), clean);
    if (!fs.existsSync(resolved)) {
      failed = true;
      console.error(`Broken link in ${path.relative(ROOT, mdFile)}: ${target}`);
    }
  }
}

if (failed) process.exit(1);

console.log(
  `check OK: ${jsFiles.length} JS files, ${jsonFiles.length} JSON files, ${requiredDocs.length} docs, ${lfFiles.length} LF files, ${linkCount} relative links.`
);
