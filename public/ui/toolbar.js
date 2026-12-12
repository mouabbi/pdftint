// Page, zoom and rotate buttons in the top bar.

import { $ } from "../state.js";
import { goTo, step, zoomBy, setZoom, rotate } from "../viewer/pages.js";
import { isFocus } from "./focus.js";

export function initToolbar() {
  $("#prev").onclick = () => step(-1);
  $("#next").onclick = () => step(1);
  $("#pageNum").onchange = (e) => {
    const v = e.target.value.trim();
    goTo(v === "" ? NaN : Number(v));
    // In focus mode a focused input would keep the toolbar open: hand focus back to the pages.
    if (isFocus()) $("#viewer").focus({ preventScroll: true });
  };
  $("#zoomIn").onclick = () => zoomBy(1.15);
  $("#zoomOut").onclick = () => zoomBy(1 / 1.15);
  $("#zoomLabel").onclick = () => setZoom(null);
  $("#rotateBtn").onclick = (e) => rotate(e.shiftKey ? -90 : 90);
}
