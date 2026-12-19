// A small promise wrapper over IndexedDB: the library, thumbnails, file handles, notes and
// OCR text live here (docs/DESIGN-v0.3.md §2). When IndexedDB cannot be used (some private
// windows), the same calls work on plain in-memory maps: the app still works, it just
// forgets when the tab closes. Every call settles: failures are logged and give
// undefined / [] / false, so storage trouble never breaks reading.

const NAME = "pdftint", VERSION = 1;

// The schema of version 1. Changing it needs a new VERSION and an upgrade step.
const STORES = {
  books: { keyPath: "id" },
  thumbs: { keyPath: "id" },
  handles: { keyPath: "id" },
  notes: { keyPath: "id", indexes: { book: "book" } },
  pagetext: { keyPath: ["book", "page"] },
};

let memory = null; // the in-memory fallback: { [store]: Map }, set when IndexedDB fails

function useMemory(why) {
  if (!memory) {
    if (why) console.warn("pdftint: browser storage unavailable, nothing will be remembered:", why);
    memory = Object.fromEntries(Object.keys(STORES).map((s) => [s, new Map()]));
  }
  return null;
}

function openDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(useMemory("no IndexedDB"));
  return new Promise((resolve) => {
    let req;
    try { req = indexedDB.open(NAME, VERSION); } catch (e) { resolve(useMemory(e)); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const [name, { keyPath, indexes }] of Object.entries(STORES)) {
        if (db.objectStoreNames.contains(name)) continue;
        const store = db.createObjectStore(name, { keyPath });
        for (const [index, path] of Object.entries(indexes || {})) store.createIndex(index, path);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      // Another tab upgrading to a newer version: step aside instead of blocking it.
      db.onversionchange = () => { db.close(); dbp = null; };
      db.onclose = () => { dbp = null; };
      resolve(db);
    };
    req.onerror = () => resolve(useMemory(req.error));
    req.onblocked = () => console.warn("pdftint: storage is busy in another tab");
  });
}

let dbp = null;
const db = () => (dbp ??= openDb());
db(); // open early, so the first book's record is read from a warm connection

// True when data survives a reload (IndexedDB works), false in the in-memory fallback.
export async function durable() {
  return !!(await db());
}

// ---- the in-memory fallback

const keyOf = (store, value) => {
  const kp = STORES[store].keyPath;
  return Array.isArray(kp) ? JSON.stringify(kp.map((k) => value[k])) : value[kp];
};
const memKey = (key) => (Array.isArray(key) ? JSON.stringify(key) : key);
// Copies, like IndexedDB, so callers cannot change stored values by accident.
const copy = (v) => { try { return structuredClone(v); } catch { return v; } };

// ---- requests

const done = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

// Run fn(objectStore) in one transaction; resolves with fn's request result once committed.
async function run(store, mode, fn) {
  const d = await db();
  if (!d) return undefined;
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, mode);
    let result;
    const req = fn(tx.objectStore(store));
    if (req) done(req).then((r) => { result = r; }, () => {});
    // Writes: commit now rather than when the task ends, so a write made as the page closes
    // (pagehide) has the best chance to land.
    if (mode === "readwrite") tx.commit?.();
    tx.oncomplete = () => resolve(result);
    tx.onerror = tx.onabort = () => reject(tx.error || new Error("transaction aborted"));
  });
}

const safe = (what, fallback) => (e) => { console.warn(`pdftint: storage ${what} failed:`, e); return fallback; };

// The record with this key, or undefined.
export function get(store, key) {
  if (memory) return Promise.resolve(copy(memory[store].get(memKey(key))));
  return run(store, "readonly", (s) => s.get(key)).catch(safe("read", undefined))
    .then((v) => (memory ? copy(memory[store].get(memKey(key))) : v));
}

// Add or replace a record (its key is inside it). Resolves true once it is stored.
export async function put(store, value) {
  if (!memory) {
    const ok = await run(store, "readwrite", (s) => s.put(value)).then(() => true, safe("write", false));
    if (!memory) return ok;
  }
  memory[store].set(keyOf(store, value), copy(value));
  return true;
}

// Delete the record with this key. Resolves true once it is gone.
export async function del(store, key) {
  if (!memory) {
    const ok = await run(store, "readwrite", (s) => s.delete(key)).then(() => true, safe("delete", false));
    if (!memory) return ok;
  }
  memory[store].delete(memKey(key));
  return true;
}

// Every record of a store.
export async function all(store) {
  if (!memory) {
    const list = await run(store, "readonly", (s) => s.getAll()).catch(safe("read", []));
    if (!memory) return list || [];
  }
  return [...memory[store].values()].map(copy);
}

// The records whose index matches value, e.g. byIndex("notes", "book", id).
export async function byIndex(store, index, value) {
  if (!memory) {
    const list = await run(store, "readonly", (s) => s.index(index).getAll(value)).catch(safe("read", []));
    if (!memory) return list || [];
  }
  const path = STORES[store].indexes?.[index];
  return [...memory[store].values()].filter((v) => v[path] === value).map(copy);
}

// The distinct values of an index, e.g. the ids of every book that has notes. Walks the
// index with a key cursor, so no record is read.
export async function indexKeys(store, index) {
  const d = memory ? null : await db();
  if (d) {
    const keys = await new Promise((resolve, reject) => {
      const out = [];
      const req = d.transaction(store).objectStore(store).index(index).openKeyCursor(null, "nextunique");
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return resolve(out);
        out.push(c.key);
        c.continue();
      };
      req.onerror = () => reject(req.error);
    }).catch(safe("read", []));
    if (!memory) return keys;
  }
  const path = STORES[store].indexes?.[index];
  return [...new Set([...memory[store].values()].map((v) => v[path]))];
}

// Delete every record whose array key starts with `first`, e.g. delPrefix("pagetext", book)
// for all of a book's pages. One key range, so no record is read.
export async function delPrefix(store, first) {
  if (!memory) {
    // In key order an array sorts after every number or string, so [first, []] ends the range.
    const range = IDBKeyRange.bound([first], [first, []]);
    const ok = await run(store, "readwrite", (s) => s.delete(range)).then(() => true, safe("delete", false));
    if (!memory) return ok;
  }
  for (const k of memory[store].keys()) {
    try { if (JSON.parse(k)[0] === first) memory[store].delete(k); } catch {}
  }
  return true;
}

// Delete several records of one store in one transaction.
export async function delMany(store, keys) {
  if (!keys.length) return true;
  if (!memory) {
    const ok = await run(store, "readwrite", (s) => { for (const k of keys) s.delete(k); })
      .then(() => true, safe("delete", false));
    if (!memory) return ok;
  }
  for (const k of keys) memory[store].delete(memKey(k));
  return true;
}
