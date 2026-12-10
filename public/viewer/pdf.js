// Loads pdf.js. Paths are relative to this file, so the app works from any folder:
// the local server (/pdfjs/...) and the web version (https://user.github.io/pdftint/pdfjs/...).
import * as pdfjsLib from "../pdfjs/build/pdf.mjs";

const at = (p) => new URL(p, import.meta.url).href;

pdfjsLib.GlobalWorkerOptions.workerSrc = at("../pdfjs/build/pdf.worker.mjs");

export const PDF_OPTS = {
  cMapUrl: at("../pdfjs/cmaps/"),
  standardFontDataUrl: at("../pdfjs/standard_fonts/"),
  wasmUrl: at("../pdfjs/wasm/"),
  iccUrl: at("../pdfjs/iccs/"),
};

export { pdfjsLib };
