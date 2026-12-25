// The welcome screen's library: "Continue reading" for the last book, then the other recent
// books as cards (thumbnail, title, page X of N, progress, when it was last opened).
// It is drawn only while the welcome screen shows; while a book is open it holds nothing
// (no thumbnails in memory).
//
// Keyboard: Tab reaches the "Continue" card, then the grid as one stop; arrow keys, Home and
// End move between cards; Enter opens; Delete removes (with Undo). While a book is open, the
// Library button (or L) closes it and comes back here.

import { $, state } from "../state.js";
import { closeBook } from "../book.js";
import { listBooks, getBook, getThumb, getHandle, removeBook, restoreBook } from "../store/books.js";
import { bookTitle, pageLabel, openedLabel, elsewhereText } from "../core/library.js";
import { toast } from "./toast.js";

let openFile = null, pick = null;
let pathOpener = null;
let urls = []; // thumbnail object URLs in use, revoked when the cards go
let gen = 0; // render generation: an older render still loading draws nothing
let renderTimer = 0;
let focusId = null; // the card to focus after the next render (after a removal or an undo)
const FIRST = Symbol("first card"); // focusId: the first card, whichever it is

// Desktop app only (hook for the server, docs/DESIGN-v0.3.md §4 and §5): fn(book) is called
// to reopen a book that has a `path` and no usable file handle. It resolves true if it
// handled it (the server opens the file and the page loads it), false to fall back to
// "Pick <name> again". Without a server, leave it unset.
export function setPathOpener(fn) {
  pathOpener = typeof fn === "function" ? fn : null;
}

// Desktop app only: the library saved for another port, { port, books } (server.js bookInfo).
// The browser keeps one library per address, so on another port this one starts empty.
let elsewhere = null;
export function setElsewhere(lib) {
  elsewhere = Number.isInteger(lib?.port) && lib.books > 0 ? lib : null;
  renderSoon();
}

const visible = () => !document.body.classList.contains("has-doc");
const status = (msg) => { $("#openError").textContent = msg; };

// Reopen a book of the library, where the reader left it.
//   1. its file handle (Chromium): ask for permission if needed (the click is the gesture);
//   2. else its path, through the desktop server (setPathOpener);
//   3. else the file picker, with "Pick <name> again".
// interactive: false for calls without a click (the MCP bridge): no prompt, no picker.
// Resolves true if the book opened (or the picker was shown).
export async function reopen(id, { interactive = true } = {}) {
  const book = await getBook(id);
  if (!book) return false;
  status("");
  const handle = await getHandle(id);
  if (handle) {
    try {
      let perm = (await handle.queryPermission?.({ mode: "read" })) ?? "granted";
      if (perm === "prompt" && interactive) perm = await handle.requestPermission({ mode: "read" });
      if (perm === "granted") return !!(await openFile(await handle.getFile(), handle));
    } catch (e) {
      // Moved, deleted or renamed since: try the next way.
      if (e?.name !== "NotFoundError" && e?.name !== "NotAllowedError") console.warn("pdftint: cannot reopen", book.name, e);
    }
  }
  if (book.path && pathOpener) {
    try { if (await pathOpener(book)) return true; }
    catch (e) { console.warn("pdftint: the server could not open", book.path, e); }
  }
  if (!interactive) return false;
  status(`Pick “${book.name}” again to continue reading.`);
  pick();
  return true;
}

// ---- drawing

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

const X_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';

// One book: a button that opens it, and a separate remove button (buttons cannot nest).
function card(b, thumb, now, main) {
  const title = bookTitle(b.name);
  const pct = Math.round(b.progress * 100);
  const when = openedLabel(b.opened, now, document.documentElement.lang || "en"); // dates in the page's language, like the rest
  const li = el(main ? "div" : "li", main ? "book main" : "book");
  li.dataset.id = b.id;

  const open = el("button", "book-open");
  open.type = "button";
  open.title = b.name;
  open.setAttribute("aria-label", `${title}, ${pageLabel(b).toLowerCase()}, ${pct}% read${when ? ", opened " + when.toLowerCase() : ""}`);
  open.setAttribute("aria-describedby", "libraryHint");
  open.setAttribute("aria-keyshortcuts", "Delete");

  const pic = el("span", "book-thumb");
  pic.setAttribute("aria-hidden", "true");
  if (thumb) {
    const url = URL.createObjectURL(thumb.blob);
    urls.push(url);
    const img = el("img");
    img.alt = "";
    img.decoding = "async";
    img.src = url;
    // The theme it was made in: the stylesheet turns it around when the theme now differs.
    if (typeof thumb.dark === "boolean") img.dataset.dark = thumb.dark ? "1" : "0";
    pic.append(img);
  } else pic.append(el("span", "book-letter", title.trim().charAt(0).toUpperCase() || "?"));

  const info = el("span", "book-info");
  info.setAttribute("aria-hidden", "true"); // the button's label says it all
  if (main) info.append(el("span", "book-kicker", "Continue reading"));
  info.append(el("span", "book-title", title));
  const meta = el("span", "book-meta", pageLabel(b));
  if (main) meta.append(el("span", "book-pct", ` · ${pct}%`));
  info.append(meta);
  const bar = el("span", "book-bar");
  const fill = el("span");
  fill.style.transform = `scaleX(${b.progress})`;
  bar.append(fill);
  info.append(bar);
  if (when) info.append(el("span", "book-when", when));
  if (main) info.append(el("span", "book-go", "Continue →"));
  open.append(pic, info);
  open.onclick = () => reopen(b.id);

  const rm = el("button", "book-remove icon");
  rm.type = "button";
  rm.tabIndex = -1; // keyboard: Delete on the card
  rm.title = "Remove from recent books (Delete)";
  rm.setAttribute("aria-label", `Remove ${title} from recent books`);
  rm.innerHTML = X_ICON;
  rm.onclick = () => remove(b.id, title);

  li.append(open, rm);
  return li;
}

function revoke() {
  for (const u of urls) URL.revokeObjectURL(u);
  urls = [];
}

// Empty the library's cards and free their thumbnails.
function clear() {
  gen++;
  revoke();
  $("#continue").replaceChildren();
  $("#recent").replaceChildren();
}

async function render() {
  const my = ++gen;
  const books = await listBooks();
  if (my !== gen || !visible()) return;
  const thumbs = await Promise.all(books.map((b) => getThumb(b.id)));
  if (my !== gen || !visible()) return;

  const had = document.activeElement?.closest?.(".book")?.dataset.id;
  revoke();
  const now = Date.now();
  const [first, ...rest] = books;
  $("#continue").replaceChildren(...(first ? [card(first, thumbs[0], now, true)] : []));
  const list = $("#recent");
  list.replaceChildren(...rest.map((b, i) => card(b, thumbs[i + 1], now, false)));
  // One tab stop for the whole grid (roving tabindex): the first card.
  list.querySelectorAll(".book-open").forEach((b, i) => { b.tabIndex = i ? -1 : 0; });

  $(".welcome").classList.toggle("has-books", books.length > 0);
  $("#library").hidden = !books.length;
  const lost = $("#elsewhere");
  lost.hidden = !elsewhere || books.length > 0;
  if (!lost.hidden) lost.textContent = elsewhereText(elsewhere, location.port);
  $("#recentHead").hidden = list.hidden = !rest.length;

  const want = focusId || had;
  focusId = null;
  if (want === FIRST) {
    const target = document.querySelector(".book .book-open");
    if (target) focusCard(target);
  } else if (want) {
    const target = document.querySelector(`.book[data-id="${CSS.escape(want)}"] .book-open`);
    if (target) focusCard(target);
    else if (had) $("#openWelcome").focus();
  }
}

// Close the open book and come back to the library, with the keyboard on its first card.
export function backToLibrary() {
  if (!state.doc && !document.body.classList.contains("has-doc")) return;
  const fromBar = document.activeElement?.closest?.("#bar");
  closeBook();
  focusId = FIRST;
  // The Library button is gone with the book: keep the focus on the welcome screen meanwhile.
  if (fromBar || document.activeElement === document.body) $("#openWelcome").focus({ preventScroll: true });
}

// Draw soon: several changes in a row (remove = 3 stores) draw once.
function renderSoon() {
  if (!visible()) return;
  clearTimeout(renderTimer);
  renderTimer = setTimeout(render, 30);
}

// ---- keyboard and removal

function focusCard(btn) {
  const list = $("#recent");
  if (list.contains(btn)) list.querySelectorAll(".book-open").forEach((b) => { b.tabIndex = b === btn ? 0 : -1; });
  btn.focus();
}

// Grid navigation: arrows move by one card, up and down by one row.
function gridKeys(e) {
  const btn = e.target.closest?.(".book-open");
  if (!btn) return;
  if (e.key === "Delete" || e.key === "Backspace") {
    e.preventDefault();
    if (e.repeat) return; // a held key removes one book, not the whole list
    const li = btn.closest(".book");
    remove(li.dataset.id, bookTitle(btn.title));
    return;
  }
  const list = $("#recent");
  if (!list.contains(btn)) return;
  const cards = [...list.querySelectorAll(".book-open")];
  const i = cards.indexOf(btn);
  const top = cards[0].offsetTop;
  let cols = cards.findIndex((c) => c.offsetTop !== top);
  if (cols < 1) cols = cards.length;
  const to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + cols, ArrowUp: i - cols, Home: 0, End: cards.length - 1 }[e.key];
  if (to == null) return;
  e.preventDefault(); // and the page keys (keys.js) have nothing to turn here
  if (cards[to]) focusCard(cards[to]);
}

// Books removed while the last Undo toast is up: Undo puts all of them back.
const UNDO_MS = 6000;
let undo = { items: [], until: 0 };
const removing = new Set(); // ids being removed now: a second press on the same card does nothing

async function remove(id, title) {
  if (removing.has(id)) return;
  removing.add(id);
  // Keyboard focus moves on to the next card (or the one before) once this one is gone.
  const all = [...document.querySelectorAll(".book")];
  const at = all.findIndex((li) => li.dataset.id === id);
  const next = all[at + 1] || all[at - 1];
  if (document.activeElement?.closest?.(".book")) focusId = next?.dataset.id || null;
  let saved;
  try {
    saved = await removeBook(id);
  } finally {
    removing.delete(id);
  }
  if (!document.querySelector(".book")) $("#openWelcome").focus();
  if (!saved) return; // already gone (removed in another tab): nothing to undo
  if (Date.now() > undo.until) undo = { items: [], until: 0 };
  undo.items.push({ id, saved, title });
  undo.until = Date.now() + UNDO_MS;
  const batch = undo;
  const n = batch.items.length;
  toast(n === 1 ? `Removed “${title}” from recent books` : `Removed ${n} books from recent books`, {
    action: "Undo",
    ms: UNDO_MS,
    onAction: () => {
      if (undo === batch) undo = { items: [], until: 0 };
      focusId = batch.items[0].id;
      for (const item of batch.items) restoreBook(item.saved);
    },
  });
}

// open: openFile(file, handle) from book.js; pickFile: shows the file chooser (ui/files.js).
export function initLibrary({ open, pickFile }) {
  openFile = open;
  pick = pickFile;
  $("#library").addEventListener("keydown", gridKeys);
  $("#libraryBtn").addEventListener("click", backToLibrary);
  window.addEventListener("pdftint:library", renderSoon);
  // Draw when the welcome screen appears, let go of everything when a book opens.
  let wasVisible = null;
  const sync = () => {
    const v = visible();
    if (v === wasVisible) return;
    wasVisible = v;
    if (v) render(); else clear();
  };
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  sync();
}
