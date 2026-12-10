// Reading progress: a thin theme-colored bar under the toolbar showing how far down the
// book the reader has scrolled.

import { $ } from "../state.js";

export function initProgress() {
  const viewer = $("#viewer");
  const bar = $("#progress");
  const fill = bar.firstElementChild;

  const update = () => {
    const max = viewer.scrollHeight - viewer.clientHeight;
    const f = max > 0 ? Math.min(1, viewer.scrollTop / max) : 1;
    fill.style.transform = `scaleX(${f})`;
    bar.setAttribute("aria-valuenow", Math.round(f * 100));
  };
  let raf = 0;
  const queue = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); };

  viewer.addEventListener("scroll", queue, { passive: true });
  new ResizeObserver(queue).observe($("#pages")); // zoom and newly opened books change the length
}
