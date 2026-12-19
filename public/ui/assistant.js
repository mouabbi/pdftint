// The AI assistant's side of this window (desktop app only, docs/DESIGN-v0.3.md §5 and §6).
// An AI client talks to mcp.js, which asks the server, which hands each live tool call to
// this page through bridge.js. Here are the handlers for those calls, the library mirror
// (so MCP can list books and notes while the app is closed) and opening books by path.
//
// In the web version initAssistant() is never called: no server, no bridge, nothing runs.
//
// Every handler checks its arguments again (core/assistant.js) and throws an Error whose
// message the AI reads. Shapes: see the tool list at the top of mcp.js.

import { $, state, saveSettings } from "../state.js";
import * as db from "../store/db.js";
import { openPdf, currentBook, listBooks, getBook } from "../book.js";
import { currentPage, goTo } from "../viewer/pages.js";
import { applyTheme } from "./theme.js";
import { isPanelOpen, openPanel } from "./panel.js";
import { addNote } from "./notes.js";
import { showNote } from "./marks.js";
import { currentSelection } from "./selection.js";
import { reopen, setPathOpener } from "./library.js";
import { toast } from "./toast.js";
import { registerTool, pushMirror, flushMirror, openPath, onOpen } from "../bridge.js";
import { bookTitle } from "../core/library.js";
import { joinText, onlyKeys, intArg, strArg, pageTextArg, mirrorSnapshot, hashText } from "../core/assistant.js";

const IMAGE_MAX_PX = 6e6; // a very tall page is drawn smaller rather than eating memory
const IMAGE_PNG_PX = 5e5; // small images as PNG (sharp text), bigger ones as JPEG
const IMAGE_MAX_B64 = 7 * 1024 * 1024; // the server takes 8 MiB per reply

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
  return { id: b.id, title: bookTitle(b.name), page: currentPage(), pages: state.doc.numPages, theme: state.settings.theme };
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

// ---- the library mirror

let mirrorTimer = 0, mirrorSeq = 0, flushWanted = false;
let lastMirror = "";
let booksCache = null, notesCache = null; // re-read only after a change of their own

// Several changes in a row (scrolling saves the position every time it stops) send one copy.
function mirrorSoon() {
  clearTimeout(mirrorTimer);
  mirrorTimer = setTimeout(mirrorNow, 300);
}

async function mirrorNow(flush = false) {
  clearTimeout(mirrorTimer);
  flushWanted ||= flush;
  const my = ++mirrorSeq;
  booksCache ??= listBooks();
  // Markers' rects are not mirrored: don't keep them in memory either.
  notesCache ??= db.all("notes").then((list) => list.map(({ rects, ...n }) => n));
  const [books, notes] = await Promise.all([booksCache, notesCache]);
  if (my !== mirrorSeq) return; // a newer change is being read: that one is sent
  const snap = mirrorSnapshot(books, notes);
  // The same as last time (e.g. a scroll within one page): nothing to write.
  const hash = hashText(JSON.stringify(snap));
  if (hash !== lastMirror) {
    lastMirror = hash;
    pushMirror(snap);
  }
  if (flushWanted) {
    flushWanted = false;
    flushMirror();
  }
}

// themeList: the built-in themes (themes.json).
export function initAssistant({ themes: themeList }) {
  themes = themeList;

  onOpen(loadVersion);
  // Recent books opened by path reopen through the server (the welcome screen, open_book).
  setPathOpener(async (book) => !!(await openByPath(book.path)));

  registerTool("get_current", getCurrent);
  registerTool("get_page_text", pageText);
  registerTool("get_page_image", pageImage);
  registerTool("save_page_text", savePageText);
  registerTool("get_selection", getSelection);
  registerTool("open_book", openBook);
  registerTool("go_to_page", goToPage);
  registerTool("add_note", addNoteTool);
  registerTool("set_theme", setTheme);

  window.addEventListener("pdftint:library", () => { booksCache = null; mirrorSoon(); });
  window.addEventListener("pdftint:notes", () => { notesCache = null; mirrorSoon(); });
  // Going to the background: send the latest copy now (the bridge's own flush may run before
  // this one has read the library). Read afresh: the position and notes were just written,
  // and IndexedDB runs this read after those writes.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") return;
    booksCache = notesCache = null;
    mirrorNow(true);
  });
  mirrorNow();
}
