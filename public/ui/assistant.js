// The AI assistant's side of this window (desktop app only, docs/DESIGN-v0.3.md §5 and §6).
// An AI client talks to mcp.js, which asks the server, which hands each live tool call to
// this page through bridge.js. Here are the handlers for those calls, the library mirror
// (so MCP can list books and notes while the app is closed) and opening books by path.
//
// In the web version initAssistant() is never called: no server, no bridge, nothing runs.
//
// Every handler checks its arguments again (core/assistant.js) and throws an Error whose
// message the AI reads. Shapes: see the tool list at the top of mcp.js.

import { $, state, saveSettings, flushBook } from "../state.js";
import * as db from "../store/db.js";
import { openPdf, currentBook, listBooks, getBook } from "../book.js";
import { currentPage, goTo } from "../viewer/pages.js";
import { applyTheme } from "./theme.js";
import { isPanelOpen, openPanel } from "./panel.js";
import { addNote, addQuote, changeNote, getNote, notesReady, scanText, listNotes } from "./notes.js";
import { showNote } from "./marks.js";
import { currentSelection } from "./selection.js";
import { reopen, setPathOpener } from "./library.js";
import { toast } from "./toast.js";
import { registerTool, sendMirror, mirrorIdle, openPath, onOpen, onWindows, windowCount } from "../bridge.js";
import { bookTitle } from "../core/library.js";
import { findAll, around, searchable } from "../core/search.js";
import { joinText, onlyKeys, intArg, strArg, pageTextArg, mirrorBooks, mirrorNotes, hashText, MIRROR_MAX_BYTES } from "../core/assistant.js";

const IMAGE_MAX_PX = 6e6; // a very tall page is drawn smaller rather than eating memory
const IMAGE_PNG_PX = 5e5; // small images as PNG (sharp text), bigger ones as JPEG
const IMAGE_MAX_B64 = 7 * 1024 * 1024; // the server takes 8 MiB per reply

const SEARCH_MS = 15000; // search_book stops here and says where to go on (a call has 30 s)
const SNIPPETS = 3; // passages shown per page

let themes = [];

// ---- helpers

function needDoc() {
  if (!state.doc || !state.book) throw new Error("No book is open in pdftint. Open one with open_book (list_books gives the ids).");
  return state.doc;
}

const pageOf = (args, doc, fallback) => intArg(args, "page", { min: 1, max: doc.numPages, fallback });

// ---- opening books

// The load started for each book version the server announced (bridge onOpen), so whoever
// asked for it (open_book, a click on a recent book) can wait until it is on screen.
const loads = new Map(); // v → Promise<record | null>

function loadVersion({ name, v, path }) {
  const p = openPdf({ url: "book?v=" + encodeURIComponent(v) }, name, { path });
  loads.set(v, p);
  if (loads.size > 4) loads.delete(loads.keys().next().value);
}

// Ask the server to open a local PDF and wait until it is on screen.
async function openByPath(path) {
  const info = await openPath(path);
  const book = await (loads.get(info.v) ?? null);
  if (!book) throw new Error($("#openError").textContent || `pdftint could not open ${info.name}.`);
  return book;
}

// One open_book at a time: a second one waits until the first is on screen, so each reports
// truthfully and the last one asked for is the book that stays.
let openQueue = Promise.resolve();
function openBookQueued(args) {
  const run = openQueue.then(() => openBook(args));
  openQueue = run.catch(() => {});
  return run;
}

async function openBook(args) {
  onlyKeys(args, ["id", "path"]);
  const id = strArg(args, "id", { max: 2048, empty: false });
  const path = strArg(args, "path", { max: 4096, empty: false });
  if ((id === undefined) === (path === undefined)) throw new Error("Give either \"id\" or \"path\".");
  const open = currentBook();
  let book;
  if (path !== undefined) {
    book = open?.path === path ? open : await openByPath(path);
  } else if (open?.id === id) {
    book = open;
  } else {
    const rec = await getBook(id);
    if (!rec) throw new Error(`No book with id ${id} in the library. list_books gives the ids.`);
    // No click here, so no permission prompt: a stored file handle works only if the browser
    // still allows it, else the path through the server, else the reader has to help.
    if (!(await reopen(id, { interactive: false })) || !(book = currentBook())) {
      throw new Error(`pdftint cannot open "${bookTitle(rec.name)}" by itself: the browser needs the user's permission to read that file, or it has moved. Ask the user to open it once in pdftint (Open PDF, or click it under Recent books).`);
    }
  }
  return { id: book.id, title: bookTitle(book.name), pages: book.pages };
}

// ---- reading

async function pageText(args) {
  onlyKeys(args, ["page"]);
  const doc = needDoc();
  const page = pageOf(args, doc, currentPage() || 1);
  const book = state.bookId;
  const content = await (await doc.getPage(page)).getTextContent();
  const text = joinText(content.items);
  if (text) return { page, text, source: "text" };
  // A scanned page: text an AI read from its image earlier, if any.
  const saved = await db.get("pagetext", [book, page]);
  if (typeof saved?.text === "string" && saved.text) return { page, text: saved.text, source: "ocr" };
  return { page, scanned: true, hint: "This page is a scanned image. Read it with get_page_image, then save the text with save_page_text." };
}

// Pages with the words, in order, with a few passages of each. Text saved from scanned pages is
// searched too. It stops after `limit` pages or SEARCH_MS and gives the page to go on from.
async function searchBook(args) {
  onlyKeys(args, ["query", "from", "limit"]);
  const doc = needDoc();
  const query = strArg(args, "query", { required: true, max: 200 });
  if (!searchable(query)) throw new Error('"query" needs letters or numbers.');
  const from = intArg(args, "from", { min: 1, max: doc.numPages, fallback: 1 });
  const limit = intArg(args, "limit", { min: 1, max: 50, fallback: 20 });
  const saved = new Map((await db.byPrefix("pagetext", state.bookId)).map((t) => [t.page, t.text]));
  const end = performance.now() + SEARCH_MS;
  const pages = [];
  let page = from, scanned = 0;
  while (page <= doc.numPages && pages.length < limit && (page === from || performance.now() < end)) {
    const content = await doc.getPage(page).then((p) => p.getTextContent()).catch((e) => {
      if (doc === state.doc) console.warn(`pdftint: cannot read page ${page}:`, e);
      return null;
    });
    if (doc !== state.doc) throw new Error("The book was closed during the search.");
    let text = joinText(content?.items);
    const ocr = !text && typeof saved.get(page) === "string" && saved.get(page) !== "";
    if (ocr) text = saved.get(page);
    if (!text) scanned++;
    const hits = findAll(text, query);
    if (hits.length) {
      const entry = { page, matches: hits.length, passages: hits.slice(0, SNIPPETS).map((h) => around(text, h)) };
      if (ocr) entry.source = "ocr";
      pages.push(entry);
    }
    page++;
  }
  const out = { pages, searched: { from, to: page - 1 }, bookPages: doc.numPages };
  if (page <= doc.numPages) out.next = page;
  if (scanned) out.withoutText = scanned; // scans nobody read yet, covers, blank pages
  return out;
}

// One image at a time: each holds a full-size canvas while it is drawn.
let imageQueue = Promise.resolve();
function pageImage(args) {
  const run = imageQueue.then(() => drawPageImage(args));
  imageQueue = run.catch(() => {});
  return run;
}

// The page in its original colors (no recoloring), as the reader has it turned.
async function drawPageImage(args) {
  onlyKeys(args, ["page", "width"]);
  const doc = needDoc();
  const page = pageOf(args, doc, currentPage() || 1);
  const width = intArg(args, "width", { min: 200, max: 1600, fallback: 1200 });
  const pdfPage = await doc.getPage(page);
  const rotation = (pdfPage.rotate + state.rotation) % 360;
  const v1 = pdfPage.getViewport({ scale: 1, rotation });
  let scale = width / v1.width;
  if (v1.width * v1.height * scale * scale > IMAGE_MAX_PX) scale = Math.sqrt(IMAGE_MAX_PX / (v1.width * v1.height));
  const vp = pdfPage.getViewport({ scale, rotation });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.floor(vp.width));
  canvas.height = Math.max(1, Math.floor(vp.height));
  try {
    // "print": drawn without waiting for animation frames, which a hidden window never gets.
    await pdfPage.render({ canvas, canvasContext: canvas.getContext("2d"), viewport: vp, intent: "print" }).promise;
    if (doc !== state.doc) throw new Error("The book was closed while its page was being drawn.");
    const small = canvas.width * canvas.height <= IMAGE_PNG_PX;
    let data = await encode(canvas, small ? "image/png" : "image/jpeg", 0.85);
    if (data.b64.length > IMAGE_MAX_B64) data = await encode(canvas, "image/jpeg", 0.6);
    if (data.b64.length > IMAGE_MAX_B64) throw new Error("The page image is too large: ask for a smaller width.");
    return { page, mimeType: data.type, data: data.b64, width: canvas.width, height: canvas.height };
  } finally {
    canvas.width = canvas.height = 0; // let go of the pixels now
  }
}

// canvas → { type, b64 }, off the main thread as far as the browser allows.
async function encode(canvas, type, quality) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
  if (!blob) throw new Error("Could not make an image of the page.");
  const url = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  return { type: blob.type || type, b64: url.slice(url.indexOf(",") + 1) };
}

async function savePageText(args) {
  onlyKeys(args, ["page", "text"]);
  const doc = needDoc();
  const page = pageOf(args, doc);
  const text = pageTextArg(args);
  const ok = await db.put("pagetext", { book: state.bookId, page, text, source: "ocr" });
  if (!ok) throw new Error("pdftint could not save the text.");
  toast(`Text of page ${page} saved by your AI assistant`);
  return { page, saved: true };
}

function getCurrent(args) {
  onlyKeys(args, []);
  needDoc();
  const b = state.book;
  const out = { id: b.id, title: bookTitle(b.name), page: currentPage(), pages: state.doc.numPages, theme: state.settings.theme };
  const n = windowCount();
  if (n > 1) out.windows = `${n} pdftint windows are open. This is the newest one, the only one these tools work with. If the user means a book in another window, open it with open_book.`;
  return out;
}

function getSelection(args) {
  onlyKeys(args, []);
  return currentSelection() ?? { text: "" };
}

// ---- changing things

function goToPage(args) {
  onlyKeys(args, ["page"]);
  const doc = needDoc();
  const page = pageOf(args, doc);
  goTo(page);
  return { page, pages: doc.numPages };
}

async function addNoteTool(args) {
  onlyKeys(args, ["page", "note", "quote", "color"]);
  const doc = needDoc();
  const page = pageOf(args, doc);
  const note = strArg(args, "note", { max: 10000 }) ?? "";
  const quote = strArg(args, "quote", { max: 2000 });
  const color = intArg(args, "color", { min: 0, max: 3, fallback: 0 });
  const rec = await addNote({ page, note, quote: quote?.trim() ? quote : undefined, color });
  if (!rec) throw new Error("pdftint could not add the note.");
  const what = rec.kind === "marker" ? "Passage marked" : "Note added";
  toast(`${what} on page ${page} by your AI assistant`, { action: "Show", onAction: () => showNote(rec.id, { focus: false }) });
  return { id: rec.id, kind: rec.kind, page: rec.page };
}

async function addMarkerTool(args) {
  onlyKeys(args, ["page", "quote", "note", "color"]);
  const doc = needDoc();
  const page = pageOf(args, doc);
  const quote = strArg(args, "quote", { required: true, max: 2000, empty: false });
  const note = strArg(args, "note", { max: 10000 }) ?? "";
  const color = intArg(args, "color", { min: 0, max: 3, fallback: 0 });
  await notesReady();
  const rec = await addQuote({ page, quote, note, color });
  if (!rec) {
    const content = await doc.getPage(page).then((p) => p.getTextContent());
    if (!joinText(content.items) && !(await scanText(page))) {
      throw new Error(`Page ${page} is a scanned image with no saved text. Read it with get_page_image, save the text with save_page_text, then try again.`);
    }
    throw new Error(`This quote is not on page ${page}. Copy it exactly from get_page_text (search_book finds the page), and keep it inside one page.`);
  }
  const marked = rec.kind === "marker";
  toast(`${marked ? "Passage marked" : "Quote kept"} on page ${page} by your AI assistant`, { action: "Show", onAction: () => showNote(rec.id, { focus: false }) });
  const out = { id: rec.id, kind: rec.kind, page: rec.page };
  if (!marked) out.hint = "This page is a scan, so nothing can be highlighted: the page's bookmark now holds the quote.";
  return out;
}

// Changes a note's text or color, never deletes one. What it replaced goes back to the AI and
// behind Undo, so nothing the reader wrote is lost.
async function updateNoteTool(args) {
  onlyKeys(args, ["id", "note", "color"]);
  needDoc();
  const id = strArg(args, "id", { required: true, max: 100, empty: false });
  const note = strArg(args, "note", { max: 10000, empty: false });
  const color = intArg(args, "color", { min: 0, max: 3, fallback: -1 });
  if (note === undefined && color < 0) throw new Error('Give "note", "color" or both.');
  await notesReady();
  const old = getNote(id);
  if (!old) throw new Error("No such note in the open book. list_notes gives the ids and their books: open the note's book first with open_book.");
  if (color >= 0 && old.kind === "bookmark") throw new Error("A bookmark has no color.");
  const patch = {};
  if (note !== undefined) patch.note = note;
  if (color >= 0) patch.color = color;
  const rec = await changeNote(id, patch);
  if (!rec) throw new Error("pdftint could not save the note.");
  toast(`Note changed on page ${rec.page} by your AI assistant`, { action: "Undo", ms: 20000, onAction: () => undoChange(old, rec) });
  return { id, kind: rec.kind, page: rec.page, previous: { note: old.note, ...(old.kind === "marker" && { color: old.color }) } };
}

// Undo, unless the note was changed again or deleted since (then the newer words stay).
async function undoChange(old, changed) {
  let ok;
  if (state.bookId === old.book) {
    await notesReady();
    ok = getNote(old.id)?.updated === changed.updated && (await changeNote(old.id, { note: old.note, color: old.color }));
  } else { // its book was closed since: the stored note is compared
    ok = await db.update("notes", old.id, (now) =>
      now?.updated === changed.updated ? { ...now, note: old.note, color: old.color, updated: Date.now() } : undefined);
    if (ok) window.dispatchEvent(new CustomEvent("pdftint:notes", { detail: { book: old.book, change: "update", id: old.id, page: old.page } }));
  }
  if (!ok) toast("The note was changed or deleted since: it stays as it is.");
}

function setTheme(args) {
  onlyKeys(args, ["theme"]);
  const id = strArg(args, "theme", { required: true, max: 64 });
  const t = themes.find((x) => x.id === id);
  if (!t) throw new Error(`Unknown theme "${id}". Built-in themes: ${themes.map((x) => x.id).join(", ")}.`);
  state.settings = { ...state.settings, theme: t.id, bg: t.page, fg: t.text };
  saveSettings();
  applyTheme();
  // The open Colors panel edits a copy of the settings: start it again from the new theme,
  // or its cards would show the old one (and Apply would bring it back).
  if (isPanelOpen()) openPanel();
  return { theme: t.id };
}

// ---- the library mirror (library.json, so MCP can list books and notes while the app is closed)
//
// Two halves, sent apart: the books at most every 15 s (a page turn changes only them), the notes
// 300 ms after they change. What was read is kept, so when the window is hidden or closed the
// latest copy is made at once, from memory, and sent with keepalive when it fits: the open book's
// position and notes are taken live (they may not be in IndexedDB yet). Each half is sent only
// when it differs from what the server has.

const BOOKS_EVERY = 15000;
const SOON = 300;

let books = null; // the library records, as last read
let allNotes = null; // every book's notes as last read, without rects
let whole = true; // the server needs both halves: first send, or it answered 409 (restarted)
const sent = { books: "", notes: "" }; // hashes of the halves the server has
const reads = { books: 0, notes: 0 }; // read generations: an older read never wins
let booksTimer = 0, notesTimer = 0, booksAt = 0;

const withoutRects = ({ rects, ...n }) => n;

async function readBooks() {
  const my = ++reads.books;
  const list = await listBooks();
  if (my === reads.books) books = list;
}

async function readNotes() {
  const my = ++reads.notes;
  const list = (await db.all("notes")).map(withoutRects);
  if (my === reads.notes) allNotes = list;
}

// The open book as it is now in this window (the stored record may be a moment behind).
function booksHalf() {
  if (!books) return null;
  const open = currentBook();
  return mirrorBooks(open ? books.map((b) => (b.id === open.id ? open : b)) : books);
}

function notesHalf() {
  if (!allNotes) return null;
  const open = state.bookId;
  const others = open ? allNotes.filter((n) => n.book !== open) : allNotes;
  // The halves may travel in one request (the first copy, after a restart): leave the books room.
  const room = MIRROR_MAX_BYTES - new TextEncoder().encode(JSON.stringify(booksHalf() ?? [])).length;
  return mirrorNotes(open ? others.concat(listNotes().map(withoutRects)) : others, room);
}

// Send the halves that changed. leaving: the window is being hidden or closed.
// Resolves true once the server has what this window has (when nothing changed: once the
// requests already on their way went through), false if it could not be sent.
function flush(leaving = false, kinds = ["books", "notes"]) {
  const parts = [];
  const hashes = {};
  const same = {}; // halves the server has or is being sent already
  for (const kind of whole ? ["books", "notes"] : kinds) {
    const half = kind === "books" ? booksHalf() : notesHalf();
    if (!half) {
      if (whole) return Promise.resolve(false); // not read yet: the first copy must be complete
      continue;
    }
    const json = JSON.stringify(half); // once: the hash and the body share it
    const hash = hashText(json);
    if (!whole && hash === sent[kind]) {
      same[kind] = hash;
      continue;
    }
    parts.push(`"${kind}":${json}`);
    hashes[kind] = hash;
  }
  // Nothing new: wait for the requests on their way, then check they went through.
  const arrived = () => Object.entries(same).every(([kind, hash]) => sent[kind] === hash);
  if (!parts.length) return leaving ? Promise.resolve(true) : mirrorIdle().then(arrived);
  const wasWhole = whole;
  whole = false;
  Object.assign(sent, hashes);
  if (hashes.books) booksAt = Date.now();
  return sendMirror(`{${parts.join(",")}}`, leaving).then(() => true, (e) => {
    for (const kind of Object.keys(hashes)) if (sent[kind] === hashes[kind]) sent[kind] = "";
    if (wasWhole || e?.status === 409) whole = true;
    if (e?.status === 409 && !leaving) setTimeout(() => flush(), SOON);
    return false;
  });
}

function booksSoon() {
  clearTimeout(booksTimer);
  booksTimer = setTimeout(() => readBooks().then(() => flush(false, ["books"])), Math.max(SOON, booksAt + BOOKS_EVERY - Date.now()));
}

function notesSoon() {
  clearTimeout(notesTimer);
  notesTimer = setTimeout(() => readNotes().then(() => flush(false, ["notes"])), SOON);
}

// The window is going to the background or away: send what changed now, from memory.
function leaving() {
  clearTimeout(booksTimer);
  clearTimeout(notesTimer);
  flush(true);
}

// MCP's list_books and list_notes ask for this first, so they never read an older copy.
async function syncLibrary(args) {
  onlyKeys(args, []);
  await flushBook();
  clearTimeout(booksTimer);
  clearTimeout(notesTimer);
  await Promise.all([readBooks(), readNotes()]);
  // A restarted server answers 409 to half a copy: the second try sends the whole library.
  if (!(await flush()) && !(await flush())) throw new Error("pdftint could not save its library copy.");
  return { synced: true };
}

// ---- several windows open: say which one the AI works with
//
// Said once each time a second window appears (not for every new one), after a short wait: a
// reload or a lost connection can look like two windows for a moment.
const WINDOWS_WAIT = 1500;
let windowsTimer = 0, windowsTold = false;

function windowsChanged({ count, newest }) {
  clearTimeout(windowsTimer);
  if (count < 2) {
    windowsTold = false;
    return;
  }
  if (windowsTold) return;
  windowsTimer = setTimeout(() => {
    windowsTold = true;
    toast(`pdftint is open in ${count} windows. If you use an AI assistant, it works with ${newest ? "this one (the newest)" : "the newest one, not this one"}.`, { ms: 10000 });
  }, WINDOWS_WAIT);
}

// themeList: the built-in themes (themes.json).
export function initAssistant({ themes: themeList }) {
  themes = themeList;

  onOpen(loadVersion);
  onWindows(windowsChanged);
  // Recent books opened by path reopen through the server (the welcome screen, open_book).
  setPathOpener(async (book) => !!(await openByPath(book.path)));

  registerTool("get_current", getCurrent);
  registerTool("get_page_text", pageText);
  registerTool("get_page_image", pageImage);
  registerTool("save_page_text", savePageText);
  registerTool("search_book", searchBook);
  registerTool("get_selection", getSelection);
  registerTool("open_book", openBookQueued);
  registerTool("go_to_page", goToPage);
  registerTool("add_note", addNoteTool);
  registerTool("add_marker", addMarkerTool);
  registerTool("update_note", updateNoteTool);
  registerTool("set_theme", setTheme);
  registerTool("sync_library", syncLibrary);

  window.addEventListener("pdftint:library", booksSoon);
  window.addEventListener("pdftint:notes", notesSoon);
  // app.js saves the position first (its listener was added before this one).
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") leaving(); });
  window.addEventListener("pagehide", leaving);
  Promise.all([readBooks(), readNotes()]).then(() => flush());
}
