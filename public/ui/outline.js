// The drawer beside the pages, with two tabs: Contents (the book's outline: chapters and
// sections) and Notes (bookmarks, markers and notes: drawn by ui/notelist.js). T or the
// toolbar button toggles it; N opens it on Notes.
//
// Event, on window: "pdftint:drawertab", detail { tab: "contents" | "notes" }, when the
// drawer opens or its tab changes.

import { $, state } from "../state.js";
import { goToDest } from "../viewer/pages.js";
import { isFocus } from "./focus.js";

const drawer = $("#outline");
const list = $("#outlineList");
const btn = $("#outlineBtn");
const tabs = { contents: $("#tabContents"), notes: $("#tabNotes") };
const panes = { contents: $("#contentsPane"), notes: $("#notesPane") };
const narrow = window.matchMedia("(max-width: 760px)"); // the drawer covers the pages there

let tab = "contents";

export const isOutlineOpen = () => !drawer.hidden;
export const drawerTab = () => tab;
export const isNotesOpen = () => !drawer.hidden && tab === "notes";
// On narrow screens the drawer covers the pages: close it after jumping somewhere.
export const closeIfNarrow = () => { if (narrow.matches) setOutline(false); };

// Show a tab: "contents" or "notes". focus: move keyboard focus to it.
export function showTab(name, { focus = false } = {}) {
  if (!tabs[name]) return;
  tab = name;
  for (const [k, t] of Object.entries(tabs)) {
    const on = k === name;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    panes[k].hidden = !on;
  }
  if (focus) tabs[name].focus({ preventScroll: true });
  if (!drawer.hidden) window.dispatchEvent(new CustomEvent("pdftint:drawertab", { detail: { tab } }));
}

// open: show or hide the drawer. name: the tab to show (default: the last one).
export function setOutline(open, name) {
  if (open && !state.doc) return; // nothing to show yet
  // Keyboard users would otherwise lose their place when focus vanishes with the drawer.
  if (!open && drawer.contains(document.activeElement)) (isFocus() || !btn.offsetParent ? $("#viewer") : btn).focus();
  const wasOpen = !drawer.hidden;
  drawer.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
  if (!open) return;
  showTab(name || tab);
  if (wasOpen && !name) return;
  // The first entry of the tab (so shortcut keys keep working), else the tab itself.
  const target = (tab === "contents" ? list : $("#notesList")).querySelector("button") || tabs[tab];
  target.focus({ preventScroll: true });
}

export const toggleOutline = () => setOutline(drawer.hidden);

// N: open the Notes tab, or close the drawer if it already shows it.
export const toggleNotes = () => (isNotesOpen() ? setOutline(false) : setOutline(true, "notes"));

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
        closeIfNarrow();
      };
    } else el = document.createElement("span"); // a link to a website, or a plain heading
    el.textContent = title;
    li.append(el);
    if (item.items?.length) li.append(build(item.items));
    ul.append(li);
  }
  return ul;
}

const setHasOutline = (on) => { $("#noOutline").hidden = on; };

// No book, or a new one is opening: empty and close the drawer.
export function clearOutline() {
  setOutline(false);
  list.replaceChildren();
  setHasOutline(false);
  showTab("contents");
}

export async function loadOutline(doc) {
  const items = await doc.getOutline().catch(() => null);
  if (state.doc !== doc) return; // another book was opened meanwhile
  if (!items?.length) {
    list.replaceChildren();
    setHasOutline(false);
    if (drawer.hidden) showTab("notes"); // nothing to list under Contents: open on Notes
    return;
  }
  list.replaceChildren(...build(items).children);
  setHasOutline(true);
}

export function initOutline() {
  btn.onclick = toggleOutline;
  $("#closeOutline").onclick = () => setOutline(false);
  for (const [name, t] of Object.entries(tabs)) t.onclick = () => showTab(name);
  // The tablist is one Tab stop: arrow keys, Home and End move between the tabs.
  $("#outline .tabs").addEventListener("keydown", (e) => {
    const names = Object.keys(tabs);
    const i = names.indexOf(tab);
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: names.length - 1 }[e.key];
    if (next == null) return;
    e.preventDefault();
    e.stopPropagation(); // not a page turn
    showTab(names[(next + names.length) % names.length], { focus: true });
  });
}
