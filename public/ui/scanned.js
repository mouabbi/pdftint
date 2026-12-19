// A quiet hint on scanned pages (docs/DESIGN-v0.3.md §4 and §7): a page with no text at all is
// most likely a scan, so its words cannot be selected, marked or copied. The hint shows once
// per book, on the first such page drawn, until the reader dismisses it. In the desktop app it
// also says that an AI assistant connected to pdftint can read the page from its image.

import { state } from "../state.js";
import { hasBridge } from "../bridge.js";

const X_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';

let hint = { book: "", page: 0 }; // the open book's hinted page (0: none yet)
const dismissed = new Set(); // books whose hint was closed, for this session
let chip = null;

function makeChip() {
  const box = document.createElement("div");
  box.className = "scan-hint";
  box.setAttribute("role", "note");
  const text = document.createElement("span");
  text.className = "scan-text";
  text.textContent = "Scanned page: no selectable text.";
  if (hasBridge()) {
    const more = document.createElement("span");
    more.className = "scan-more";
    more.textContent = " An AI assistant connected to pdftint can read it.";
    text.append(more);
  }
  const close = document.createElement("button");
  close.type = "button";
  close.className = "icon";
  close.title = "Dismiss (Esc)";
  close.setAttribute("aria-label", "Dismiss the scanned page hint");
  close.innerHTML = X_ICON;
  close.onclick = dismiss;
  box.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.stopPropagation(); dismiss(); }
  });
  box.append(text, close);
  return box;
}

function dismiss() {
  if (!chip) return;
  if (chip.contains(document.activeElement)) document.querySelector("#viewer").focus({ preventScroll: true });
  dismissed.add(hint.book);
  chip.remove();
}

// After each text layer: the first empty page of the book gets the hint, and gets it back each
// time it is drawn again (drawing replaces the page's contents).
document.addEventListener("pdftint:pagetext", (e) => {
  const { num, div, empty } = e.detail;
  const book = state.bookId;
  if (!book || dismissed.has(book)) return;
  if (hint.book !== book) hint = { book, page: 0 };
  if (hint.page ? hint.page !== num : !empty) return;
  hint.page = num;
  chip ??= makeChip();
  div.append(chip);
});

// Another book: its own hint, if it has scanned pages.
window.addEventListener("pdftint:bookclose", () => {
  chip?.remove();
  chip = null;
  hint = { book: "", page: 0 };
});
