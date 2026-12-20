// Builds what a release ships, into dist/:
//   dist/web/             the web version: static files, no server (deployed to GitHub Pages)
//   dist/pdftint-<ver>/   the local app, ready to run with Node: no `npm install` needed
// Usage: npm run build

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");
const PDFJS = path.join(ROOT, "node_modules", "pdfjs-dist");
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

if (!fs.existsSync(PDFJS)) {
  console.error("pdfjs-dist is missing: run `npm install` first.");
  process.exit(1);
}

const copy = (from, to, filter) => fs.cpSync(from, to, { recursive: true, filter });

// Only the parts of pdf.js the app loads (see public/viewer/pdf.js), without source maps.
function copyPdfjs(to) {
  fs.mkdirSync(path.join(to, "build"), { recursive: true });
  for (const f of ["pdf.mjs", "pdf.worker.mjs"]) fs.copyFileSync(path.join(PDFJS, "build", f), path.join(to, "build", f));
  for (const dir of ["cmaps", "standard_fonts", "wasm", "iccs"]) copy(path.join(PDFJS, dir), path.join(to, dir));
  fs.copyFileSync(path.join(PDFJS, "LICENSE"), path.join(to, "LICENSE"));
}

fs.rmSync(DIST, { recursive: true, force: true });

// Web version: the app folder with pdf.js next to it.
const web = path.join(DIST, "web");
copy(path.join(ROOT, "public"), web);
copyPdfjs(path.join(web, "pdfjs"));

// Local app: same layout as the repository, so server.js finds pdf.js in node_modules/.
const app = path.join(DIST, `pdftint-${version}`);
copy(path.join(ROOT, "public"), path.join(app, "public"));
for (const f of ["server.js", "find-browser.js", "datadir.js", "mcp.js", "package.json", "pdftint.cmd", "pdftint.vbs", "README.md", "LICENSE"]) {
  fs.copyFileSync(path.join(ROOT, f), path.join(app, f));
}
const pdfjsOut = path.join(app, "node_modules", "pdfjs-dist");
copyPdfjs(pdfjsOut);
fs.copyFileSync(path.join(PDFJS, "package.json"), path.join(pdfjsOut, "package.json"));

console.log(`Built dist/web and dist/pdftint-${version}`);
