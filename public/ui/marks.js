// Markers and bookmarks on the pages, and the small popover to edit one.
//
// Each drawn page gets a .marks layer between its canvas and its text layer: the colored
// rects sit under the invisible text, so it stays selectable. They are placed in percent of
// the page, from PDF space at scale 1 (core/geometry.js), so they follow a zoom at once and are
// drawn again with the page (its re-render on zoom, rotation or theme replaces them). An
// unloaded page drops them with its canvas: nothing is kept for pages off screen.
// The text layer covers the marks, so clicks find them by position (markAt).
// A bookmarked page gets a ribbon in its top right corner, above the text layer.

import { $, state } from "../state.js";
import { viewport, rectToViewport } from "../core/geometry.js";
import { pageView, goTo, goToRect } from "../viewer/pages.js";
import { notesOnPage, getNote, updateNote, removeNote, restoreNote, flushNotes } from "./notes.js";
import { toast } from "./toast.js";

const viewer = $("#viewer");
const stack = $("#pages");
const pop = $("#notePop");
const text = $("#noteText");
const dots = [...pop.querySelectorAll(".dot")];
const NAMES = ["yellow", "green", "blue", "pink"];

let openId = null; // the note shown in the popover
let returnTo = null; // where focus goes when the popover closes
let typed = null; // the note text this popover last saved (to tell other changes from ours)

const pct = (v, total) => (v / total * 100).toFixed(4) + "%";

// Draw page num's markers and bookmark (info: { div, view, rotation } of the drawn page).
function draw(num, info = pageView(num)) {
  if (!info) return;
  const { div } = info;
  div.querySelector(":scope > .marks")?.remove();
  div.querySelector(":scope > .bookmark")?.remove();
  div.classList.remove("on-mark");
  const list = notesOnPage(num);
  if (!list.length) return;

  const vp = viewport(info.view, info.rotation, 1);
  const layer = document.createElement("div");
  layer.className = "marks";
  for (const n of list) {
    if (n.kind === "bookmark") {
      const b = document.createElement("button");
      b.className = "bookmark";
      b.dataset.id = n.id;
      b.title = n.note ? "Bookmark: " + n.note.slice(0, 120) : "Bookmark";
      b.setAttribute("aria-label", `Bookmark on page ${num}${n.note ? ", with a note" : ""}`);
      b.append(document.createElement("span"));
      b.onclick = () => openNote(n.id, { focus: true, from: b });
      div.append(b); // above the text layer: it sits in the margin
      continue;
    }
    n.rects.forEach((r, i) => {
      const [x1, y1, x2, y2] = rectToViewport(vp, r);
      const m = document.createElement("div");
      m.className = `mark c${n.color}` + (n.note && i === n.rects.length - 1 ? " noted" : "");
      m.dataset.id = n.id;
      m.style.cssText = `left:${pct(x1, vp.width)};top:${pct(y1, vp.height)};width:${pct(x2 - x1, vp.width)};height:${pct(y2 - y1, vp.height)}`;
      layer.append(m);
    });
  }
  if (layer.firstChild) div.insertBefore(layer, div.querySelector(":scope > .textLayer"));
  if (openId) place();
}

// Every page on screen, e.g. once a book's notes are loaded.
function drawAll() {
  for (const div of stack.children) draw(+div.dataset.i + 1);
}

document.addEventListener("pdftint:pagerender", (e) => draw(e.detail.num, e.detail));
window.addEventListener("pdftint:notes", (e) => {
  const { book, change, id, page } = e.detail || {};
  if (change === "load") { closeNote(); drawAll(); return; }
  if (book !== state.bookId) return; // an Undo for a book closed since
  if (page) draw(page);
  if (change === "remove" && id === openId) closeNote();
  else if (id === openId) syncPop();
});

// The marker of a page at a point on screen, or null.
function markAt(div, x, y) {
  for (const m of div.querySelectorAll(":scope > .marks > .mark")) {
    const r = m.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return m.dataset.id;
  }
  return null;
}

// A plain click (no text selected) on a marker opens its note.
stack.addEventListener("click", (e) => {
  if (e.button !== 0 || !(e.target instanceof Element) || e.target.closest(".bookmark")) return;
  if (!getSelection()?.isCollapsed) return;
  const div = e.target.closest(".page");
  const id = div && markAt(div, e.clientX, e.clientY);
  if (id) openNote(id, { from: null });
});

// The pointer over a marker shows it can be clicked (one check per frame at most).
let hoverRaf = 0;
stack.addEventListener("pointermove", (e) => {
  if (hoverRaf || e.pointerType === "touch" || e.buttons) return;
  hoverRaf = requestAnimationFrame(() => {
    hoverRaf = 0;
    const div = e.target instanceof Element ? e.target.closest(".page") : null;
    if (div?.querySelector(":scope > .marks")) div.classList.toggle("on-mark", !!markAt(div, e.clientX, e.clientY));
  });
}, { passive: true });

// ---- the popover

const anchors = (id) => stack.querySelectorAll(`[data-id="${CSS.escape(id)}"]`);

// Next to the note's marker (below it, or above when there is no room), inside the window.
function place() {
  const els = anchors(openId);
  if (!els.length) return closeNote();
  let top = Infinity, bottom = -Infinity, left = Infinity, right = -Infinity;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    top = Math.min(top, r.top); bottom = Math.max(bottom, r.bottom);
    left = Math.min(left, r.left); right = Math.max(right, r.right);
  }
  const v = viewer.getBoundingClientRect();
  if (bottom < v.top || top > v.bottom) return closeNote(); // scrolled out of sight
  const w = pop.offsetWidth, h = pop.offsetHeight, gap = 8;
  const y = bottom + gap + h <= innerHeight - 8 ? bottom + gap : Math.max(8, top - gap - h);
  const x = Math.min(Math.max(8, (left + right) / 2 - w / 2), innerWidth - w - 8);
  pop.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

// Show the popover's fields for the open note.
function syncPop() {
  const n = getNote(openId);
  if (!n) return closeNote();
  const marker = n.kind === "marker";
  $("#notePopTitle").textContent = (marker ? "Marker" : "Bookmark") + " · page " + n.page;
  pop.querySelector(".dots").hidden = !marker;
  dots.forEach((d, i) => {
    d.setAttribute("aria-checked", String(i === n.color));
    d.tabIndex = i === n.color ? 0 : -1;
  });
  // While the reader types, the box is left alone, unless the note was changed from elsewhere
  // (the AI added to it): then it shows the new text, caret kept, so the next keystroke
  // saves both instead of overwriting the addition.
  if (document.activeElement !== text) text.value = n.note;
  else if (n.note !== typed && n.note !== text.value) {
    const { selectionStart: a, selectionEnd: b } = text;
    text.value = n.note;
    text.setSelectionRange(Math.min(a, n.note.length), Math.min(b, n.note.length));
  }
  typed = null;
  $("#noteDelete").textContent = marker ? "Delete marker" : "Remove bookmark";
}

// Open a note's popover. focus: put the cursor in the note (keyboard and list use); from:
// the element to give focus back to when it closes.
export function openNote(id, { focus = false, from = null } = {}) {
  if (!getNote(id)) return;
  if (openId && openId !== id) flushNotes();
  openId = id;
  returnTo = from;
  typed = null;
  pop.hidden = false;
  syncPop();
  place();
  if (focus) text.focus({ preventScroll: true });
}

// Close the popover (saving the note now). Returns true if it was open.
export function closeNote({ restoreFocus = false } = {}) {
  if (!openId) return false;
  flushNotes();
  openId = null;
  pop.hidden = true;
  const back = returnTo;
  returnTo = null;
  if (restoreFocus || pop.contains(document.activeElement)) {
    // A Notes list item is drawn again on every change: find the new one for the same note.
    const again = !back?.isConnected && back?.dataset?.id && document.querySelector(`#notesList .note-item[data-id="${CSS.escape(back.dataset.id)}"]`);
    (back?.isConnected ? back : again || viewer).focus({ preventScroll: true });
  }
  return true;
}

// Scroll to a note and open it, once its page is drawn. focus: as in openNote.
export async function showNote(id, { focus = false, from = null } = {}) {
  const n = getNote(id);
  if (!n) return;
  if (n.kind === "marker") await goToRect(n.page, n.rects[0]);
  else goTo(n.page);
  if (!anchors(id).length) await pageDrawn(n.page);
  if (getNote(id) && anchors(id).length) openNote(id, { focus, from });
}

// Resolves when page num is drawn (or after 3 s, if it never is).
const pageDrawn = (num) => new Promise((resolve) => {
  const done = (e) => {
    if (e && e.detail.num !== num) return;
    document.removeEventListener("pdftint:pagerender", done);
    clearTimeout(timer);
    resolve();
  };
  const timer = setTimeout(done, 3000);
  document.addEventListener("pdftint:pagerender", done);
});

text.addEventListener("input", () => {
  if (!openId) return;
  typed = text.value;
  updateNote(openId, { note: text.value }, { delay: 500 });
});

function setColor(i) {
  if (!openId) return;
  updateNote(openId, { color: i });
  dots[i].focus({ preventScroll: true });
}
dots.forEach((d, i) => { d.onclick = () => setColor(i); });

// Colors are a radio group: one Tab stop, arrow keys pick.
pop.querySelector(".dots").addEventListener("keydown", (e) => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  e.stopPropagation();
  const cur = getNote(openId)?.color ?? 0;
  setColor((cur + step + NAMES.length) % NAMES.length);
});

$("#noteDelete").onclick = async () => {
  const id = openId;
  closeNote({ restoreFocus: true });
  const gone = await removeNote(id);
  if (!gone) return;
  toast(gone.kind === "marker" ? "Marker deleted" : "Bookmark removed", { action: "Undo", onAction: () => restoreNote(gone) });
};

pop.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.stopPropagation(); closeNote({ restoreFocus: true }); return; }
  if (!e.ctrlKey && !e.metaKey) e.stopPropagation(); // typing a note is not a shortcut (Ctrl ones still work)
});
// Clicking elsewhere closes it (a click on another marker then opens that one).
document.addEventListener("pointerdown", (e) => {
  if (openId && !pop.contains(e.target)) closeNote();
}, true);
pop.addEventListener("focusout", (e) => {
  if (openId && e.relatedTarget && !pop.contains(e.relatedTarget)) closeNote();
});

// It follows its marker while the pages scroll; the window resizing moves it too.
let placeRaf = 0;
const follow = () => {
  if (openId && !placeRaf) placeRaf = requestAnimationFrame(() => { placeRaf = 0; if (openId) place(); });
};
viewer.addEventListener("scroll", follow, { passive: true });
window.addEventListener("resize", follow);

export const isNoteOpen = () => !!openId;
