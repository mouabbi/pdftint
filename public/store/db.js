// A small promise wrapper over IndexedDB: the library, thumbnails, file handles, notes and
// OCR text live here (docs/DESIGN-v0.3.md §2). When IndexedDB cannot be used (some private
// windows), the same calls work on plain in-memory maps: the app still works, it just
// forgets when the tab closes. Every call settles: failures are logged and give
// undefined / [] / false, so storage trouble never breaks reading.
//
// Only a first open that fails (or hangs, OPEN_TIMEOUT) means "no IndexedDB here" and switches
// to memory for good. A later failure is not latched: the next call tries again. When another
// tab upgrades the database to a newer version, this tab's code is out of date: it fires
// "pdftint:storagestale" on window so the reader can be asked to reload.

const NAME = "pdftint", VERSION = 1;
const OPEN_TIMEOUT = 5000; // generous: a slow disk is fine, only a hang falls back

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

let worked = false; // IndexedDB opened at least once in this tab

function stale() {
  if (typeof dispatchEvent === "function" && typeof CustomEvent === "function") dispatchEvent(new CustomEvent("pdftint:storagestale"));
}

function openDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(useMemory("no IndexedDB"));
  return new Promise((resolve) => {
    let settled = false;
    const finish = (db, why) => {
      if (settled) {
        db?.close(); // opened after we stopped waiting: the tab already went on without it
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (db) {
        worked = true;
        return resolve(db);
      }
      if (!worked) return resolve(useMemory(why));
      console.warn("pdftint: browser storage is unavailable for now:", why);
      dbp = null; // try again on the next call
      resolve(null);
    };
    const timer = setTimeout(() => finish(null, "IndexedDB did not open in time"), OPEN_TIMEOUT);
    let req;
    try { req = indexedDB.open(NAME, VERSION); } catch (e) { finish(null, e); return; }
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
      // Another tab upgrading to a newer version: step aside instead of blocking it, and say
      // this tab must be reloaded (its code knows only the old version).
      db.onversionchange = () => { db.close(); dbp = null; stale(); };
      db.onclose = () => { dbp = null; };
      finish(db);
    };
    req.onerror = () => {
      if (req.error?.name === "VersionError") stale();
      finish(null, req.error);
    };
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
// Without a database it resolves undefined in the memory fallback, and rejects otherwise.
async function run(store, mode, fn) {
  const d = await db();
  if (!d) {
    if (memory) return undefined;
    throw new Error("browser storage is unavailable");
  }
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

// Add or replace several records of one store in one transaction: all of them, or none.
export async function putMany(store, values) {
  if (!values.length) return true;
  if (!memory) {
    const ok = await run(store, "readwrite", (s) => { for (const v of values) s.put(v); }).then(() => true, safe("write", false));
    if (!memory) return ok;
  }
  for (const v of values) memory[store].set(keyOf(store, v), copy(v));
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

// Change one record in one transaction (get, then put), so no other write can come between.
// fn(old) returns the new record, or undefined to leave it as it is (e.g. it is gone).
// Resolves true if a record was written.
export async function update(store, key, fn) {
  if (!memory) {
    const d = await db();
    if (d) {
      return new Promise((resolve) => {
        let wrote = false;
        try {
          const tx = d.transaction(store, "readwrite");
          const os = tx.objectStore(store);
          const req = os.get(key);
          req.onsuccess = () => {
            const next = fn(req.result);
            if (next !== undefined) {
              os.put(next);
              wrote = true;
            }
          };
          tx.oncomplete = () => resolve(wrote);
          tx.onerror = tx.onabort = () => resolve(safe("write", false)(tx.error));
        } catch (e) {
          resolve(safe("write", false)(e));
        }
      });
    }
    if (!memory) return false;
  }
  const next = fn(copy(memory[store].get(memKey(key))));
  if (next === undefined) return false;
  memory[store].set(keyOf(store, next), copy(next));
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
  if (!d && !memory) return [];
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

// Every record whose array key starts with `first`, e.g. byPrefix("pagetext", book).
export async function byPrefix(store, first) {
  if (!memory) {
    const range = IDBKeyRange.bound([first], [first, []]);
    const list = await run(store, "readonly", (s) => s.getAll(range)).catch(safe("read", []));
    if (!memory) return list || [];
  }
  const out = [];
  for (const [k, v] of memory[store]) {
    try { if (JSON.parse(k)[0] === first) out.push(copy(v)); } catch {}
  }
  return out;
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
