// Opening and closing books: the one place that does it, for the Open button, drag & drop,
// the welcome screen, the desktop server and the MCP bridge.
//
// Events, on window:
//   "pdftint:bookopen"   detail { book }  a book is on screen (book: a copy of its library record)
//   "pdftint:bookclose"  detail { id }    the open book was closed (another one opens, or none)
//   "pdftint:library"    (store/books.js) the list of books changed
//   "pdftint:pagerender" (on document, viewer/pages.js) detail { num, div, view, rotation }:
//                        a page was drawn
//   "pdftint:pagetext"   (on document, viewer/pages.js) detail { num, div, empty }: its text
//                        layer is in (empty: no text, e.g. a scanned page)

import { $, state, setBook, flushBook } from "./state.js";
import { pdfjsLib, PDF_OPTS } from "./viewer/pdf.js";
import { clearPages, showDocument, savePosition } from "./viewer/pages.js";
import { captureThumb, resetThumbs } from "./viewer/thumbs.js";
import { detectColors } from "./viewer/detect.js";
import { applyTheme } from "./ui/theme.js";
import { showPanel, drawPanel, syncDraft } from "./ui/panel.js";
import { setFocus } from "./ui/focus.js";
import { loadOutline, clearOutline } from "./ui/outline.js";
import { openBookRecord, saveHandle } from "./store/books.js";
import { hideToast } from "./ui/toast.js";
import { bookId, bookTitle } from "./core/library.js";

export { listBooks, getBook } from "./store/books.js";

let currentTask = null; // the pdf.js loading task of the open (or opening) book
let openSeq = 0; // every open or close counts: a file still being read when another was asked for is dropped

// The desktop app reopens the book the server names at each start (app.js). After the reader
// went back to the library, a reload of this tab stays there.
const LIBRARY_KEY = "pdftint.inLibrary";
const remember = (inLibrary) => {
  try {
    if (inLibrary) sessionStorage.setItem(LIBRARY_KEY, "1");
    else sessionStorage.removeItem(LIBRARY_KEY);
  } catch {}
};
export const wentToLibrary = () => {
  try { return sessionStorage.getItem(LIBRARY_KEY) === "1"; } catch { return false; }
};

// Each book gets its own pdf.js worker, stopped with it. Sharing one worker opens the next
// book about 250 ms sooner, but measured with a 300-page book it kept ~25 MB more while
// reading (a closed book's garbage waits for the worker's GC): RAM wins.

const emit = (type, detail) => window.dispatchEvent(new CustomEvent(type, { detail }));

// A copy of the open book's library record ({ id, name, pages, page, frac, zoom, rotation,
// accents, opened, progress, path? }), or null.
export const currentBook = () => (state.book ? structuredClone(state.book) : null);

// Leave the open book: remember where the reader is, a last thumbnail (drawn now, before the
// pages are cleared), and write its record.
function leaveBook() {
  if (state.bookId) {
    const id = state.bookId;
    savePosition();
    captureThumb();
    flushBook();
    setBook(null);
    emit("pdftint:bookclose", { id });
  } else setBook(null); // no book: forget the last book's custom colors and rotation
  resetThumbs();
}

// Back to the welcome screen, e.g. after a file could not be opened.
function showNoDocument(message) {
  document.body.classList.remove("has-doc");
  setFocus(false);
  document.title = "pdftint";
  $("#pageCount").textContent = "/ 0";
  $("#pageNum").value = 1;
  $("#title").textContent = "";
  $("#title").title = "";
  $("#openError").textContent = message;
  drawPanel(); // no book: the panel stops listing the last book's colors
}

// Close the open book and show the welcome screen with the recent books.
export function closeBook() {
  openSeq++;
  remember(true);
  hideToast(); // an Undo for this book's notes has nothing to act on on the welcome screen
  leaveBook(); // while its pages are still there
  state.doc = null;
  currentTask?.destroy().catch(() => {});
  currentTask = null;
  clearPages();
  clearOutline();
  state.detected = { paper: null, text: null, clusters: [] };
  applyTheme();
  syncDraft();
  showNoDocument("");
}

// Open a PDF.
//   src:  pdf.js source options: { data: Uint8Array } or { url }
//   name: the file name to show
//   opts: { handle?: FileSystemFileHandle to reopen it later, path?: its absolute path, only
//         when the desktop server opened it }
// Resolves with a copy of the book's library record once it is on screen, or null if it could
// not be opened or another book was opened meanwhile.
export async function openPdf(src, name, opts = {}) {
  openSeq++;
  remember(false);
  $("#openError").textContent = "";
  $("#title").textContent = "Opening " + name + "…";
  // Close the previous book (or a book still loading). In pdf.js the loading task owns the
  // document: PDFDocumentProxy itself has no destroy().
  leaveBook();
  state.doc = null;
  currentTask?.destroy().catch(() => {});
  clearPages();
  clearOutline();
  state.detected = { paper: null, text: null, clusters: [] };
  syncDraft();

  const task = (currentTask = pdfjsLib.getDocument({ ...PDF_OPTS, ...src }));
  let opened = false;
  task.onProgress = ({ loaded, total }) => {
    if (total && !opened && task === currentTask) $("#title").textContent = `Opening ${name}… ${Math.round((loaded / total) * 100)}%`;
  };
  let doc;
  try { doc = await task.promise; }
  catch (e) {
    if (task === currentTask) showNoDocument("Could not open " + name + ": " + e.message);
    return null;
  }
  if (task !== currentTask) return null; // another book was opened meanwhile

  // The book's library record: where the reader was, its zoom, colors and rotation.
  const id = bookId(doc.fingerprints, name, doc.numPages);
  const record = await openBookRecord({ id, name, pages: doc.numPages, path: opts.path }, state.defaultZoom);
  if (task !== currentTask) return null;
  if (opts.handle && record) saveHandle(record.id, opts.handle);

  opened = true;
  document.body.classList.add("has-doc");
  state.doc = doc;
  setBook(record);
  applyTheme(); // drop the last book's color groups from the palette until this book's are found
  syncDraft();
  const title = bookTitle(name);
  document.title = title + " · pdftint";
  $("#title").textContent = title;
  $("#title").title = name;
  $("#pageCount").textContent = "/ " + doc.numPages;
  $("#pageNum").max = doc.numPages;

  await showDocument(doc);
  if (state.doc !== doc) return null;
  loadOutline(doc);
  const book = currentBook();
  emit("pdftint:bookopen", { book });

  // Find the book's colors, then show the panel so the reader can pick a theme.
  detect(doc);
  return book;
}

async function detect(doc) {
  state.detecting = true;
  showPanel();
  const found = await detectColors(doc, () => state.doc === doc).catch((e) => {
    if (state.doc === doc) console.error(e); // otherwise: cancelled because another book was opened
    return null;
  });
  if (state.doc !== doc) return;
  state.detecting = false;
  if (found) state.detected = found;
  applyTheme(); // detected colors change the palette
  drawPanel();
}

// Open a File (from the picker, drag & drop or a stored handle). The file is read in the
// browser and never uploaded anywhere.
export async function openFile(file, handle) {
  const my = ++openSeq;
  if (!state.doc) $("#title").textContent = "Opening " + file.name + "…";
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    if (my !== openSeq) return null; // another book was asked for while this file was read
    return await openPdf({ data }, file.name, { handle });
  } catch (e) {
    if (!state.doc) $("#openError").textContent = "Could not read " + file.name + ": " + e.message;
    else console.error(e);
    return null;
  }
}

// The page is being hidden or closed: save the position and a thumbnail while we still can.
export function persistNow() {
  if (!state.book) return;
  savePosition();
  captureThumb();
  flushBook();
}
