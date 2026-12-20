// A quiet hint on scanned pages (docs/DESIGN-v0.3.md §4 and §7): pages with no text at all are
// most likely a scan, so their words cannot be selected, marked or copied. One page without
// text is not enough (a cover, a full-page figure or a blank page has none either): the hint
// shows on an empty page next to another empty page, or in a one-page document, and not when an
// AI saved text for that page. It shows once per book, on the first such page drawn, until the
// reader dismisses it, which is remembered for that book. In the desktop app it also says that
// an AI assistant connected to pdftint can read the page from its image.

import { state } from "../state.js";
import { hasBridge } from "../bridge.js";
import * as db from "../store/db.js";
import { looksScanned } from "../core/assistant.js";

const X_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
const OFF_KEY = "pdftint.scanHintOff"; // ids of books whose hint was closed (the newest 200)

let hint = { book: "", page: 0 }; // the open book's hinted page (0: none yet)
let seen = new Map(); // page → true when its text layer came in empty, false when it had text
let chip = null;

function closedFor() {
  try {
    const list = JSON.parse(localStorage.getItem(OFF_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function rememberClosed(book) {
  try {
    const list = closedFor().filter((id) => id !== book);
    list.push(book);
    localStorage.setItem(OFF_KEY, JSON.stringify(list.slice(-200)));
  } catch {}
}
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
  rememberClosed(hint.book);
  hint.page = -1; // closed: not again for this book
  chip.remove();
}

function show(div) {
  chip ??= makeChip();
  div.append(chip);
}

// After each text layer. The hinted page gets the hint back each time it is drawn again
// (drawing replaces the page's contents).
document.addEventListener("pdftint:pagetext", async (e) => {
  const { num, div, empty } = e.detail;
  const book = state.bookId;
  if (!book) return;
  if (hint.book !== book) {
    hint = { book, page: closedFor().includes(book) ? -1 : 0 };
    seen = new Map();
  }
  seen.set(num, empty);
  if (hint.page) {
    if (hint.page === num) show(div);
    return;
  }
  if (!looksScanned(seen, num, state.doc?.numPages)) return;
  const saved = await db.get("pagetext", [book, num]);
  if (state.bookId !== book || hint.page || saved?.text) return;
  hint.page = num;
  show(div);
});

// Another book: its own hint, if it has scanned pages.
window.addEventListener("pdftint:bookclose", () => {
  chip?.remove();
  chip = null;
  hint = { book: "", page: 0 };
  seen = new Map();
});
