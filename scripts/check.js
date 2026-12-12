// Static sanity checks: JS syntax across all source/test/script files,
// JSON validity, and required open-source repository files.
// Usage: npm run check

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function collectJs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectJs(full));
    else if (entry.isFile() && entry.name.endsWith(".js")) out.push(full);
  }
  return out;
}

const jsFiles = [
  path.join(ROOT, "server.js"),
  path.join(ROOT, "find-browser.js"),
  ...collectJs(path.join(ROOT, "public")),
  ...collectJs(path.join(ROOT, "scripts")),
  ...collectJs(path.join(ROOT, "test")),
  ...collectJs(path.join(ROOT, "e2e")),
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
];
for (const rel of requiredDocs) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p) || fs.statSync(p).size === 0) {
    failed = true;
    console.error(`Missing or empty required file: ${rel}`);
  }
}

if (failed) process.exit(1);

console.log(`check OK: ${jsFiles.length} JS files, ${jsonFiles.length} JSON files, ${requiredDocs.length} repository docs.`);
