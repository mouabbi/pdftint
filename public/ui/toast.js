// A small message at the bottom of the window ("Removed from recent books · Undo"), gone
// after a few seconds. One at a time: a new message replaces the last one. The box is a
// polite live region, so screen readers announce it without moving focus.

const box = document.querySelector("#toast");
const text = box.querySelector(".toast-text");
const btn = box.querySelector(".toast-action");
let timer = 0, onAction = null, ms = 0;

// Say something to screen readers only, when the page already shows it (a bookmark ribbon).
export function announce(message) {
  const live = document.querySelector("#announce");
  if (!live) return;
  live.textContent = "";
  setTimeout(() => { live.textContent = message; }, 50); // a change, even for the same words
}

export function hideToast() {
  clearTimeout(timer);
  timer = 0;
  onAction = null;
  box.classList.remove("show");
  // Keep focus in the page if it was on the vanishing button.
  if (box.contains(document.activeElement)) document.querySelector("#viewer").focus({ preventScroll: true });
}

// toast("Saved") or toast("Removed …", { action: "Undo", onAction: () => …, ms: 6000 }).
export function toast(message, opts = {}) {
  clearTimeout(timer);
  text.textContent = message;
  btn.textContent = opts.action || "";
  btn.hidden = !opts.action;
  onAction = opts.onAction || null;
  ms = opts.ms ?? (opts.action ? 6000 : 3500);
  box.classList.add("show");
  timer = setTimeout(hideToast, ms);
}

btn.onclick = () => {
  const fn = onAction;
  hideToast();
  fn?.();
};
// Hovering or focusing the toast keeps it up; it leaves a moment after.
const hold = () => clearTimeout(timer);
const release = () => { if (box.classList.contains("show")) timer = setTimeout(hideToast, Math.min(ms, 3000)); };
box.addEventListener("pointerenter", hold);
box.addEventListener("pointerleave", release);
box.addEventListener("focusin", hold);
box.addEventListener("focusout", release);
box.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.stopPropagation(); hideToast(); }
});
// A message about the book that was open does not outlive it.
window.addEventListener("pdftint:bookclose", () => { if (!onAction) hideToast(); });
