// Writes test/fixtures/sample.pdf: a small 3-page PDF with black text, a red heading,
// a blue link-like line, a light yellow highlight box and an outline (one entry per page).
// Used by the tests and for trying the app.
// Usage: node scripts/make-sample-pdf.js

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function page(n) {
  return [
    "1 1 0.6 rg 60 560 300 40 re f", // light yellow highlight box
    "0.8 0 0 rg BT /F1 28 Tf 72 700 Td (pdftint sample) Tj ET", // red heading
    `0 0 0 rg BT /F1 14 Tf 72 660 Td (Page ${n}: black body text on a white page.) Tj ET`,
    "0 0 0 rg BT /F1 14 Tf 72 640 Td (Open the Colors panel to pick a theme.) Tj ET",
    "0 0.3 0.9 rg BT /F1 14 Tf 72 610 Td (A blue line, like a link.) Tj ET",
    "0 0 0 rg BT /F1 14 Tf 72 575 Td (Text inside a highlight box.) Tj ET",
  ].join("\n");
}

const pages = [1, 2, 3];
const objects = [];
const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(" ");
const outline = 4 + pages.length * 2; // the outline's root, then one entry per page
objects[1] = `<< /Type /Catalog /Pages 2 0 R /Outlines ${outline} 0 R >>`;
objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
pages.forEach((n, i) => {
  const content = page(n);
  objects[4 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`;
  objects[5 + i * 2] = `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`;
});
objects[outline] = `<< /Type /Outlines /First ${outline + 1} 0 R /Last ${outline + pages.length} 0 R /Count ${pages.length} >>`;
pages.forEach((n, i) => {
  const item = outline + 1 + i;
  const links = (i > 0 ? ` /Prev ${item - 1} 0 R` : "") + (i < pages.length - 1 ? ` /Next ${item + 1} 0 R` : "");
  // The last entry points at the blue line rather than the top of its page.
  const top = i === pages.length - 1 ? 630 : 792;
  objects[item] = `<< /Title (Page ${n}) /Parent ${outline} 0 R${links} /Dest [${4 + i * 2} 0 R /XYZ 0 ${top} null] >>`;
});

let out = "%PDF-1.4\n";
const offsets = [];
for (let i = 1; i < objects.length; i++) {
  offsets[i] = Buffer.byteLength(out);
  out += `${i} 0 obj\n${objects[i]}\nendobj\n`;
}
const xref = Buffer.byteLength(out);
out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
for (let i = 1; i < objects.length; i++) out += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

const file = path.join(ROOT, "test", "fixtures", "sample.pdf");
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, out, "latin1");
console.log("Wrote", path.relative(ROOT, file));
