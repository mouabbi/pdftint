// Focus mode: hides the toolbar for distraction-free reading. The toolbar slides back while
// the mouse is at the top edge (or keyboard focus moves into it); F or Esc leaves focus mode.

import { $, state } from "../state.js";

const bar = $("#bar");
const btn = $("#focusBtn");
const EDGE = 8; // px from the top of the window that bring the toolbar back

const reveal = (on) => document.body.classList.toggle("reveal", on);

export const isFocus = () => document.body.classList.contains("focus");

export function setFocus(on) {
  if (on && !state.doc) return; // nothing to read yet
  document.body.classList.toggle("focus", on);
  reveal(false);
  btn.setAttribute("aria-pressed", on);
  // A focused toolbar button would hold the toolbar open (see style.css): give focus to the pages.
  if (on && bar.contains(document.activeElement)) $("#viewer").focus();
}

export const toggleFocus = () => setFocus(!isFocus());

export function initFocus() {
  btn.onclick = toggleFocus;
  window.addEventListener("pointermove", (e) => {
    if (!isFocus() || e.pointerType === "touch") return;
    if (e.clientY <= EDGE) reveal(true);
    else if (e.clientY > bar.offsetHeight + 24) {
      reveal(false);
      // A clicked page box would keep the toolbar pinned open (style.css): leave it.
      if (document.activeElement === $("#pageNum")) $("#viewer").focus({ preventScroll: true });
    }
  });
  // Touch has no hover: a tap near the top shows the toolbar, a tap elsewhere hides it.
  window.addEventListener("pointerdown", (e) => {
    if (isFocus() && e.pointerType === "touch") reveal(e.clientY <= 40 || bar.contains(e.target));
  });
}
