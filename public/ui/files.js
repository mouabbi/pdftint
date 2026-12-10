// Opening PDFs: the "Open PDF" buttons and drag & drop. The file is read in the browser
// and never uploaded anywhere.

import { $ } from "../state.js";

// open(src, name) is called with pdf.js source options, e.g. { data: Uint8Array }.
// Returns pick(), which shows the file chooser.
export function initFiles(open) {
  const input = $("#file");
  const openFile = async (f) => open({ data: new Uint8Array(await f.arrayBuffer()) }, f.name);
  const pick = () => input.click();

  $("#open").onclick = $("#openWelcome").onclick = pick;
  input.onchange = () => {
    if (input.files[0]) openFile(input.files[0]);
    input.value = "";
  };

  let dragDepth = 0;
  window.addEventListener("dragenter", (e) => { e.preventDefault(); dragDepth++; document.body.classList.add("dragging"); });
  window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("dragging"); } });
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0; document.body.classList.remove("dragging");
    const f = [...e.dataTransfer.files].find((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    if (f) openFile(f);
  });

  return pick;
}
