// pdftint: read any PDF in the colors you like.
//
// This file starts the app and wires the parts together:
//   core/    color math, palette, recolor loop, color detection (pure, tested in test/)
//   viewer/  pdf.js setup, page rendering, sampling pages for colors
//   ui/      colors panel, eye comfort, toolbar, contents, focus mode, reading progress, opening files, keyboard

import { $, state, openBook } from "./state.js";
import { pdfjsLib, PDF_OPTS } from "./viewer/pdf.js";
import { clearPages, showDocument } from "./viewer/pages.js";
import { detectColors } from "./viewer/detect.js";
import { applyTheme } from "./ui/theme.js";
import { initPanel, showPanel, drawPanel, syncDraft } from "./ui/panel.js";
import { initComfort } from "./ui/comfort.js";
import { initToolbar } from "./ui/toolbar.js";
import { initFocus, setFocus } from "./ui/focus.js";
import { initOutline, loadOutline, clearOutline } from "./ui/outline.js";
import { initProgress } from "./ui/progress.js";
import { initFiles } from "./ui/files.js";
import { initKeys } from "./ui/keys.js";

const themes = await fetch("themes.json")
  .then((r) => r.json())
  .catch(() => [{ id: "original", name: "Original", page: "#ffffff", text: "#000000" }]);

let currentTask = null; // the pdf.js loading task of the open (or opening) book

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

// src: pdf.js source options ({ data } or { url }); name: the file name to show.
async function loadDoc(src, name) {
  $("#openError").textContent = "";
  $("#title").textContent = "Opening " + name + "…";
  // Close the previous book (or a book still loading). In pdf.js the loading task owns the
  // document: PDFDocumentProxy itself has no destroy().
  state.doc = null;
  currentTask?.destroy().catch(() => {});
  clearPages();
  clearOutline();
  openBook(""); // no book: forget the last book's custom colors and rotation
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
    return;
  }
  if (task !== currentTask) return; // another book was opened meanwhile
  opened = true;
  document.body.classList.add("has-doc");
  state.doc = doc;
  openBook(name + "|" + doc.numPages); // this book's reading position, custom colors and rotation
  applyTheme(); // drop the last book's color groups from the palette until this book's are found
  syncDraft();
  const title = name.replace(/\.pdf$/i, "");
  document.title = title + " · pdftint";
  $("#title").textContent = title;
  $("#title").title = name;
  $("#pageCount").textContent = "/ " + doc.numPages;
  $("#pageNum").max = doc.numPages;

  await showDocument(doc);
  loadOutline(doc);

  // Find the book's colors, then show the panel so the reader can pick a theme.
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

initPanel(themes);
initOutline();
initComfort();
initToolbar();
initFocus();
initProgress();
const pick = initFiles(loadDoc);
initKeys({ pick });
applyTheme();

// Local app only: the server can hand over a book from the command line, and stops when
// the window closes. In the web version there is no server and these requests just fail.
fetch("book-info")
  .then((r) => (r.ok ? r.json() : null))
  .then((info) => {
    if (info?.app) new EventSource("alive");
    if (info?.name) loadDoc({ url: "book" }, info.name);
  })
  .catch(() => {});
