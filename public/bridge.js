// Page side of the desktop server's /api (docs/DESIGN-v0.3.md §5). It lets the AI assistant
// (mcp.js → server.js → here) call tools in this window, mirrors the library to disk so MCP can
// read it while the app is closed, and opens books by path.
// In the web version there is no server and no token: every function here is a quiet no-op.
//
// API:
//   initBridge(info)            info = the /book-info JSON. Connects only when it has a token.
//                               Returns true when connected to a desktop server.
//   hasBridge()                 true after a successful initBridge().
//   registerTool(name, fn)      fn(args) → result (may be async). Thrown errors reach the AI as
//                               { ok: false, error: message }. See mcp.js for each tool's shape.
//   pushMirror(snapshot)        { books, notes }: saved to library.json, debounced (1 s).
//   flushMirror()               send a pending mirror now (also done when the page is hidden).
//   openPath(path)              ask the server to open a local PDF → { name, v, path }.
//                               Rejects with an Error whose message can be shown to the user.
//   onOpen(fn)                  fn({ name, v, path }) when the server makes a new book current
//                               (from openPath here or from the AI). Load it from `book?v=<v>`.
//                               Returns a function that unsubscribes.

const MIRROR_DELAY = 1000;
const MAX_BACKOFF = 30000;
const KEEPALIVE_MAX = 60000; // browsers cap keepalive bodies at 64 KiB

let token = null;
let source = null;
let backoff = 1000;
let lastV = 0;
const tools = new Map();
const openers = new Set();
let mirrorTimer = 0;
let mirrorPending = null;

export function initBridge(info) {
  if (token || !info?.token || typeof EventSource === "undefined") return Boolean(token);
  token = info.token;
  lastV = Number(info.v) || 0;
  connect();
  // Save the latest library before the window goes away or into the background.
  addEventListener("pagehide", () => sendMirror(true));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") sendMirror(true);
  });
  return true;
}

export const hasBridge = () => token !== null;

export function registerTool(name, fn) {
  tools.set(name, fn);
}

export function onOpen(fn) {
  openers.add(fn);
  return () => openers.delete(fn);
}

export function pushMirror(snapshot) {
  if (!token) return;
  mirrorPending = snapshot;
  clearTimeout(mirrorTimer);
  mirrorTimer = setTimeout(flushMirror, MIRROR_DELAY);
}

export function flushMirror() {
  sendMirror(false);
}

// keepalive lets a save finish while the page unloads, but only for small bodies (in bytes);
// a bigger one is still tried as a normal request.
function sendMirror(leaving) {
  clearTimeout(mirrorTimer);
  if (!token || !mirrorPending) return;
  const snapshot = mirrorPending;
  const body = JSON.stringify(snapshot);
  mirrorPending = null;
  const keepalive = leaving && new Blob([body]).size < KEEPALIVE_MAX;
  post("api/mirror", body, "PUT", keepalive).catch(() => {
    // Keep it for the next save, unless a newer snapshot has arrived since.
    if (!mirrorPending) mirrorPending = snapshot;
  });
}

export async function openPath(path) {
  if (!token) throw new Error("Opening by path needs the pdftint desktop app.");
  const info = await post("api/open", JSON.stringify({ path }));
  announce(info);
  return info;
}

// The server sends "open" to the most recent window, and openPath() learns the same thing from
// its answer: whichever comes first wins, so each book loads once.
function announce(info) {
  if (!info || !(info.v > lastV)) return;
  lastV = info.v;
  for (const fn of openers) {
    try {
      fn({ name: info.name, v: info.v, path: info.path });
    } catch (e) {
      console.error(e);
    }
  }
}

async function post(url, body, method = "POST", keepalive = false) {
  const r = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body,
    keepalive,
  });
  if (r.status === 204) return null;
  const out = await r.json().catch(() => null);
  if (!r.ok) throw new Error(out?.error || `Request failed (${r.status})`);
  return out;
}

function connect() {
  source = new EventSource(`api/bridge?t=${encodeURIComponent(token)}`);
  source.onopen = () => {
    backoff = 1000;
  };
  source.addEventListener("call", (e) => runCall(e.data));
  source.addEventListener("open", (e) => {
    try {
      announce(JSON.parse(e.data));
    } catch {
      // A malformed event: ignore it.
    }
  });
  // EventSource gives up for good on some errors (a restarted server answers 401 to the old
  // token), so reconnect ourselves, slower each time, with a fresh token from book-info.
  source.onerror = () => {
    source.close();
    setTimeout(reconnect, backoff);
    backoff = Math.min(backoff * 2, MAX_BACKOFF);
  };
}

async function reconnect() {
  try {
    const info = await (await fetch("book-info", { cache: "no-store" })).json();
    // A new token means a restarted server, which counts book versions from 0 again.
    if (info?.token && info.token !== token) {
      token = info.token;
      lastV = Number(info.v) || 0;
    }
  } catch {
    // Server still down: try again with the token we have.
  }
  connect();
}

async function runCall(data) {
  let call;
  try {
    call = JSON.parse(data);
  } catch {
    return;
  }
  const fn = tools.get(call.tool);
  let reply;
  try {
    if (!fn) throw new Error(`This window does not support ${call.tool} yet.`);
    reply = { id: call.id, ok: true, result: (await fn(call.args || {})) ?? null };
  } catch (e) {
    reply = { id: call.id, ok: false, error: String(e?.message || e).slice(0, 2000) };
  }
  try {
    await post("api/bridge/reply", JSON.stringify(reply));
  } catch (e) {
    // Most likely the result was too large: tell the AI instead of leaving it waiting.
    if (reply.ok) post("api/bridge/reply", JSON.stringify({ id: call.id, ok: false, error: e.message })).catch(() => {});
  }
}
