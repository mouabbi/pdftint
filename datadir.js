// Where pdftint keeps its few files on this computer: session.json (how MCP finds the running
// app) and library.json (a mirror of the browser's library, so MCP can read it while the app is
// closed). Shared by server.js and mcp.js. Zero dependencies.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const SESSION = "session.json";
export const LIBRARY = "library.json";

// PDFTINT_DATA wins (tests, portable installs); otherwise the usual per-user config folder.
export function dataDir(env = process.env, platform = process.platform, home = os.homedir()) {
  if (env.PDFTINT_DATA) return path.resolve(env.PDFTINT_DATA);
  if (platform === "win32") return path.join(env.APPDATA || path.join(home, "AppData", "Roaming"), "pdftint");
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "pdftint");
  return path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "pdftint");
}

// Create the folder (only this user may read it) and return its path.
export function ensureDataDir() {
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

// Read a small JSON file from the data folder. Returns null when it is missing, too big or broken:
// callers treat all three as "nothing there".
export function readDataJson(name, maxBytes = 4 * 1024 * 1024) {
  const file = path.join(dataDir(), name);
  try {
    if (fs.statSync(file).size > maxBytes) return null;
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

// Write a file so readers never see half of it: write a temp file next to it, then rename.
export function writeDataFileSync(name, text) {
  const dir = ensureDataDir();
  const tmp = path.join(dir, `${name}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, path.join(dir, name));
}
