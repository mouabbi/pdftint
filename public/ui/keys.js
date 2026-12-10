// Keyboard shortcuts and Ctrl+wheel zoom.

import { step, zoomBy, setZoom } from "../viewer/pages.js";
import { togglePanel, closePanel, isPanelOpen } from "./panel.js";
import { toggleFocus, setFocus, isFocus } from "./focus.js";

export function initKeys({ pick }) {
  window.addEventListener("keydown", (e) => {
    // Only text boxes swallow shortcuts; sliders, checkboxes and color pickers don't.
    const typing = e.target.matches("input:not([type=range], [type=checkbox], [type=radio], [type=color], [type=button]), select, textarea, [contenteditable]");
    const slider = e.target.matches("input[type=range]"); // arrow keys move the slider, not the page
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === "o") { e.preventDefault(); pick(); return; }
    if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); zoomBy(1.15); return; }
    if (mod && e.key === "-") { e.preventDefault(); zoomBy(1 / 1.15); return; }
    if (mod && e.key === "0") { e.preventDefault(); setZoom(null); return; }
    // Esc never types anything, so it works from inside the panel's inputs too.
    if (e.key === "Escape") {
      if (isPanelOpen()) closePanel();
      else if (isFocus()) setFocus(false);
      return;
    }
    if (typing || mod || e.altKey) return;
    if (e.key === "ArrowRight") { if (!slider) { e.preventDefault(); step(1); } }
    else if (e.key === "ArrowLeft") { if (!slider) { e.preventDefault(); step(-1); } }
    else if (e.key.toLowerCase() === "c") togglePanel();
    else if (e.key.toLowerCase() === "f") toggleFocus();
  });

  window.addEventListener("wheel", (e) => {
    if (e.ctrlKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1); }
  }, { passive: false });
}
