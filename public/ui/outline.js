// Contents: the book's outline (chapters and sections) in a drawer beside the pages. The
// toolbar button only shows for books that have an outline. T or the button toggles it.

import { $, state } from "../state.js";
import { goToDest } from "../viewer/pages.js";
import { isFocus } from "./focus.js";

const drawer = $("#outline");
const list = $("#outlineList");
const btn = $("#outlineBtn");
const narrow = window.matchMedia("(max-width: 760px)"); // the drawer covers the pages there

export const isOutlineOpen = () => !drawer.hidden;

export function setOutline(open) {
  if (open && btn.hidden) return; // this book has no outline
  // Keyboard users would otherwise lose their place when focus vanishes with the drawer.
  if (!open && drawer.contains(document.activeElement)) (isFocus() || !btn.offsetParent ? $("#viewer") : btn).focus();
  drawer.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
  if (open) (list.querySelector("button") || $("#closeOutline")).focus({ preventScroll: true });
}

export const toggleOutline = () => setOutline(drawer.hidden);

// items: from pdf.js getOutline(): [{ title, dest, url, items: [...] }]. Titles come from the
// PDF: always inserted as text, never as HTML.
function build(items) {
  const ul = document.createElement("ul");
  for (const item of items) {
    const li = document.createElement("li");
    const title = (item.title || "").trim() || "Untitled";
    let el;
    if (item.dest) {
      el = document.createElement("button");
      el.onclick = () => {
        goToDest(item.dest).catch((e) => console.error(e));
        if (narrow.matches) setOutline(false);
      };
    } else el = document.createElement("span"); // a link to a website, or a plain heading
    el.textContent = title;
    li.append(el);
    if (item.items?.length) li.append(build(item.items));
    ul.append(li);
  }
  return ul;
}

// No book, or a new one is opening: empty and hide the drawer and its button.
export function clearOutline() {
  setOutline(false);
  btn.hidden = true;
  list.replaceChildren();
}

export async function loadOutline(doc) {
  const items = await doc.getOutline().catch(() => null);
  if (state.doc !== doc) return; // another book was opened meanwhile
  if (!items?.length) return clearOutline();
  list.replaceChildren(...build(items).children);
  btn.hidden = false;
}

export function initOutline() {
  btn.onclick = toggleOutline;
  $("#closeOutline").onclick = () => setOutline(false);
}
