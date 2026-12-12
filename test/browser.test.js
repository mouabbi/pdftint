// Tests for find-browser.js: which browser --app opens on each platform.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findBrowser } from "../find-browser.js";

// A pretend file system holding only `files`.
const only = (...files) => (f) => files.includes(f);

test("Windows: Edge first, then Chrome, Brave, Chromium, in any install folder", () => {
  const env = { "ProgramFiles(x86)": "C:\\Program Files (x86)", ProgramFiles: "C:\\Program Files", LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" };
  const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
  const chrome = "C:\\Users\\me\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe";
  const brave = "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe";
  assert.equal(findBrowser({ platform: "win32", env, exists: only(chrome, edge) }), edge);
  assert.equal(findBrowser({ platform: "win32", env, exists: only(chrome, brave) }), chrome);
  assert.equal(findBrowser({ platform: "win32", env, exists: only(brave) }), brave);
  assert.equal(findBrowser({ platform: "win32", env, exists: only() }), null);
  assert.equal(findBrowser({ platform: "win32", env: {}, exists: () => true }), null, "no install folders known");
});

test("macOS: apps in /Applications or ~/Applications", () => {
  const env = { HOME: "/Users/me" };
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const edge = "/Users/me/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge";
  assert.equal(findBrowser({ platform: "darwin", env, exists: only(edge, chrome) }), chrome);
  assert.equal(findBrowser({ platform: "darwin", env, exists: only(edge) }), edge);
  assert.equal(findBrowser({ platform: "darwin", env, exists: only() }), null);
});

test("Linux: Chrome, Chromium, Edge or Brave found on the PATH", () => {
  const env = { PATH: "/usr/local/bin:/usr/bin:/snap/bin" };
  assert.equal(findBrowser({ platform: "linux", env, exists: only("/snap/bin/chromium", "/usr/bin/google-chrome") }), "/usr/bin/google-chrome");
  assert.equal(findBrowser({ platform: "linux", env, exists: only("/snap/bin/chromium") }), "/snap/bin/chromium");
  assert.equal(findBrowser({ platform: "linux", env, exists: only("/usr/bin/microsoft-edge") }), "/usr/bin/microsoft-edge");
  assert.equal(findBrowser({ platform: "freebsd", env, exists: only("/usr/local/bin/chromium") }), "/usr/local/bin/chromium");
  assert.equal(findBrowser({ platform: "linux", env: {}, exists: () => true }), null, "no PATH");
});

test("finds nothing rather than failing on this machine's real file system", () => {
  const found = findBrowser();
  assert.ok(found === null || typeof found === "string");
});
