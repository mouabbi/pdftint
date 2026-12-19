// Opening PDFs: the "Open PDF" buttons and drag & drop. The file is read in the browser
// and never uploaded anywhere.
//
// Where the browser can (Chromium), files come with a FileSystemFileHandle, kept in the
// library so the welcome screen can reopen the book later without asking for the file again.

import { $, state } from "../state.js";

const isPdf = (f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf";
const PICKER = {
  id: "pdftint", // the browser remembers the folder last picked from
  types: [{ description: "PDF documents", accept: { "application/pdf": [".pdf"] } }],
};

// openFile(file, handle?) opens a File. Returns pick(), which shows the file chooser.
export function initFiles(openFile) {
  const input = $("#file");

  async function pick() {
    if (typeof window.showOpenFilePicker !== "function") { input.click(); return; }
    let handle;
    try {
      [handle] = await window.showOpenFilePicker(PICKER);
    } catch (e) {
      if (e?.name === "AbortError") return; // closed without choosing
      input.click(); // not allowed here (e.g. in a frame): the classic chooser
      return;
    }
    let file;
    try { file = await handle.getFile(); }
    catch (e) {
      if (!state.doc) $("#openError").textContent = "Could not read " + handle.name + ": " + e.message;
      return;
    }
    await openFile(file, handle);
  }

  $("#open").onclick = $("#openWelcome").onclick = () => pick();
  input.onchange = () => {
    if (input.files[0]) openFile(input.files[0]);
    input.value = "";
  };

  let dragDepth = 0;
  const hasFiles = (e) => e.dataTransfer?.types?.includes("Files");
  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth++;
    document.body.classList.add("dragging");
  });
  window.addEventListener("dragleave", () => {
    if (dragDepth <= 0) return;
    if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("dragging"); }
  });
  window.addEventListener("dragover", (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0; document.body.classList.remove("dragging");
    const dt = e.dataTransfer;
    // The handle has to be asked for now, inside the event: the drop's data is gone after it.
    const item = [...(dt?.items || [])].find((i) => i.kind === "file" && isPdf(i.getAsFile() || { name: "" }));
    const handle = item?.getAsFileSystemHandle?.().catch(() => null);
    const f = item?.getAsFile() || [...(dt?.files || [])].find(isPdf);
    if (f) Promise.resolve(handle).then((h) => openFile(f, h?.kind === "file" ? h : undefined));
    else if (dt?.files?.length && !state.doc) $("#openError").textContent = "Please drop a PDF file.";
  });

  return pick;
}
