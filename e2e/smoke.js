// Browser smoke test: starts the local server with the sample book, opens it in headless
// Chromium, switches to the Night theme and checks that the page is drawn and recolored, that
// its text can be selected, that selected text can be marked (and the marker is listed in the
// Notes tab and still there after a reload), and that nothing was logged as an error.
//
// Usage: npm run e2e
//   Needs Playwright's Chromium once: npx playwright install chromium
//   Or use an installed browser instead: PDFTINT_E2E_CHANNEL=chrome (or msedge) npm run e2e
//
// Not part of `npm test` (it needs a browser): CI runs it as its own job.

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const BOOK = fileURLToPath(new URL("../test/fixtures/sample.pdf", import.meta.url));
const TIMEOUT = 20000;

// A throwaway data folder: the server's session.json and the library mirror go there, not
// into the user's real pdftint folder.
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), "pdftint-e2e-"));

function startServer() {
  const server = spawn(process.execPath, ["server.js", BOOK, "--no-open", "--port=4480"], { cwd: ROOT, env: { ...process.env, PDFTINT_DATA: DATA } });
  const base = new Promise((resolve, reject) => {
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
  return { server, base };
}

// The color of one pixel of the first page's canvas, as [r, g, b], or null before it is drawn.
const cornerPixel = () => {
  const c = document.querySelector(".page canvas");
  if (!c || !c.width) return null;
  return [...c.getContext("2d").getImageData(3, 3, 1, 1).data.slice(0, 3)];
};

const step = (msg) => console.log("✓ " + msg);

// The browser first: if it cannot start, no server is left running behind.
const browser = await chromium.launch({ channel: process.env.PDFTINT_E2E_CHANNEL || undefined });
const { server, base } = startServer();
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(TIMEOUT);
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  page.on("pageerror", (e) => errors.push("page error: " + e.message));

  await page.goto(await base);
  step("app loaded");

  // The server hands over the book given on the command line: it opens by itself.
  await page.waitForFunction(() => document.body.classList.contains("has-doc"));
  await page.locator(".page canvas").first().waitFor();
  step("first page rendered");

  // Once the book's colors are found, the Colors panel opens with the theme cards.
  await page.locator("#panel:not([hidden])").waitFor();
  await page.locator(".theme-card", { hasText: "Night" }).click();
  // Night's page is #141414; the PDF's page is white.
  await page.waitForFunction(`(${cornerPixel})()?.reduce((a, b) => a + b) < 120`);
  step("Night theme recolored the page: " + JSON.stringify(await page.evaluate(cornerPixel)));

  const words = await page.locator(".page .textLayer span").allTextContents();
  if (!words.join(" ").includes("pdftint sample")) throw new Error("text layer is missing the page's text: " + JSON.stringify(words.slice(0, 5)));
  step("text layer holds the page's text");

  // A custom text color too close to the page color gets a contrast warning, and Apply shows it is due.
  await page.evaluate(() => {
    const fg = document.querySelector("#fgPick");
    fg.value = "#202020";
    fg.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const warning = await page.locator("#contrastWarn").textContent();
  const unsaved = await page.locator("#unsaved").textContent();
  if (!/^Low contrast/.test(warning)) throw new Error("no contrast warning: " + JSON.stringify(warning));
  if (!unsaved || !(await page.locator("#apply.dirty").count())) throw new Error("no unsaved-changes cue");
  step("contrast warning and unsaved-changes cue shown");

  // Select words on page 1 and mark them from the selection bar. The Colors panel stays open:
  // closing it would refit the pages under the mouse.
  const line = page.locator(".page").first().locator(".textLayer span", { hasText: "black body text" }).first();
  const box = await line.boundingBox();
  await page.mouse.move(box.x + 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.locator("#selbar:not([hidden])").waitFor();
  await page.locator('#selbar .dot[data-color="0"]').click();
  const mark = page.locator(".page").first().locator(".marks .mark").first();
  await mark.waitFor();
  const mb = await mark.boundingBox();
  if (Math.abs(mb.x - box.x) > 4 || Math.abs(mb.y + mb.height / 2 - (box.y + box.height / 2)) > 4) {
    throw new Error("the marker is not on the selected words: " + JSON.stringify({ mb, box }));
  }
  step("selected text marked on page 1");

  await page.keyboard.press("n");
  const listed = page.locator("#notesList .note-item", { hasText: "Page 1: black" });
  await listed.waitFor();
  step("marker listed in the Notes tab");

  await page.reload();
  await page.waitForFunction(() => document.body.classList.contains("has-doc"));
  await page.locator(".page").first().locator(".marks .mark").first().waitFor();
  step("marker still there after a reload");

  await page.waitForTimeout(300); // let any late work (detection, text layers) report errors
  if (errors.length) throw new Error("errors in the page:\n" + errors.join("\n"));
  step("no console errors");
  console.log("e2e smoke test passed");
} finally {
  await browser.close();
  server.kill();
  await new Promise((r) => setTimeout(r, 300)); // Windows may hold the files a moment longer
  fs.rmSync(DATA, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
