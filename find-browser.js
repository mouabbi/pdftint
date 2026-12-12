// Finds a Chromium-based browser (Edge, Chrome, Brave, Chromium) that can open pdftint in its
// own app window (--app=URL) on Windows, macOS and Linux. Returns its path, or null when there
// is none: server.js then opens the default browser instead.
//
// Everything it looks at can be passed in, so the tests can play any platform.

import fs from "node:fs";
import path from "node:path";

const WINDOWS = [
  "Microsoft\\Edge\\Application\\msedge.exe", // comes with Windows: tried first
  "Google\\Chrome\\Application\\chrome.exe",
  "BraveSoftware\\Brave-Browser\\Application\\brave.exe",
  "Chromium\\Application\\chrome.exe",
];

const MACOS = [
  "Google Chrome.app/Contents/MacOS/Google Chrome",
  "Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "Brave Browser.app/Contents/MacOS/Brave Browser",
  "Chromium.app/Contents/MacOS/Chromium",
];

// Looked up on the PATH.
const LINUX = [
  "google-chrome", "google-chrome-stable", "chromium", "chromium-browser",
  "microsoft-edge", "microsoft-edge-stable", "brave-browser",
];

const isFile = (f) => {
  try { return fs.statSync(f).isFile(); } catch { return false; }
};

export function findBrowser({ platform = process.platform, env = process.env, exists = isFile } = {}) {
  const first = (candidates) => candidates.find((f) => exists(f)) ?? null;

  if (platform === "win32") {
    const bases = [env["ProgramFiles(x86)"], env.ProgramFiles, env.LOCALAPPDATA].filter(Boolean);
    return first(WINDOWS.flatMap((rel) => bases.map((base) => path.win32.join(base, rel))));
  }
  if (platform === "darwin") {
    const bases = ["/Applications", env.HOME && path.posix.join(env.HOME, "Applications")].filter(Boolean);
    return first(MACOS.flatMap((rel) => bases.map((base) => path.posix.join(base, rel))));
  }
  const dirs = (env.PATH || "").split(":").filter(Boolean);
  return first(LINUX.flatMap((name) => dirs.map((dir) => path.posix.join(dir, name))));
}
