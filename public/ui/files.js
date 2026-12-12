// Opening PDFs: the "Open PDF" buttons and drag & drop. The file is read in the browser
// and never uploaded anywhere.

import { $, state } from "../state.js";

// open(src, name) is called with pdf.js source options, e.g. { data: Uint8Array }.
// Returns pick(), which shows the file chooser.
export function initFiles(open) {
  const input = $("#file");
  const openFile = async (f) => {
    try {
      await open({ data: new Uint8Array(await f.arrayBuffer()) }, f.name);
    } catch (e) {
      if (!state.doc) $("#openError").textContent = "Could not read " + f.name + ": " + e.message;
      else console.error(e);
    }
  };
  const pick = () => input.click();

  $("#open").onclick = $("#openWelcome").onclick = pick;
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
    const files = [...(e.dataTransfer?.files || [])];
    const f = files.find((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    if (f) openFile(f);
    else if (files.length && !state.doc) $("#openError").textContent = "Please drop a PDF file.";
  });

  return pick;
}
