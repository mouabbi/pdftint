// Notes, markers and bookmarks (docs/DESIGN-v0.3.md §3): cleaning records, ordering them as
// they appear in the book, searching, and the Markdown export. Pure functions (no DOM, no
// storage): the browser side lives in ui/notes.js. Tested in test/notes.test.js.
//
// A record: { id, book, kind: "marker" | "bookmark", page, color: 0..3,
//             rects: [[x1, y1, x2, y2], ...] (markers, PDF space), text (markers), note,
//             created, updated }

export const COLORS = 4; // --mark-0 .. --mark-3 in style.css
export const MAX_TEXT = 2000; // a marker's quoted text
export const MAX_NOTE = 10000; // the reader's note
const MAX_RECTS = 400; // a marker over a page or two of lines at most

const isObject = (v) => v && typeof v === "object" && !Array.isArray(v);
const int = (v, min, max, fallback) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

// A selection's text as one line: PDF text layers break lines and pad with spaces.
export const cleanQuote = (s) => str(s, MAX_TEXT * 4).replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);

function cleanRects(rects) {
  if (!Array.isArray(rects)) return [];
  const out = [];
  for (const r of rects.slice(0, MAX_RECTS)) {
    if (!Array.isArray(r) || r.length !== 4 || !r.every((v) => typeof v === "number" && Number.isFinite(v))) continue;
    const [x1, y1, x2, y2] = r;
    out.push([Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]);
  }
  return out;
}

// One note as stored in the "notes" store, or null when it cannot be used (no id, no book,
// no page, or a marker with nothing to mark).
export function sanitizeNote(raw) {
  if (!isObject(raw)) return null;
  const id = typeof raw.id === "string" && raw.id.length <= 100 ? raw.id : "";
  const book = typeof raw.book === "string" && raw.book.length <= 2048 ? raw.book : "";
  const page = raw.page >= 1 ? int(raw.page, 1, 1e6, 0) : 0;
  const kind = raw.kind === "marker" || raw.kind === "bookmark" ? raw.kind : "";
  if (!id || !book || !page || !kind) return null;
  const rects = kind === "marker" ? cleanRects(raw.rects) : [];
  if (kind === "marker" && !rects.length) return null;
  const created = int(raw.created, 0, 8.64e15, 0);
  return {
    id, book, kind, page,
    color: int(raw.color, 0, COLORS - 1, 0),
    rects,
    text: kind === "marker" ? cleanQuote(raw.text) : "",
    note: str(raw.note, MAX_NOTE),
    created,
    updated: int(raw.updated, 0, 8.64e15, created),
  };
}

// Where a note sits on its page, for ordering: bookmarks first, then markers from the top of
// the page down (PDF y grows upward), then left to right.
const top = (n) => (n.kind === "bookmark" || !n.rects.length ? Infinity : Math.max(...n.rects.map((r) => r[3])));
const left = (n) => (n.rects.length ? Math.min(...n.rects.map((r) => r[0])) : 0);

// A sorted copy: page order, then position on the page, then oldest first.
export function sortNotes(list) {
  return [...list].sort((a, b) => a.page - b.page || top(b) - top(a) || left(a) - left(b) || a.created - b.created);
}

// The notes matching every word of the query (in the quoted text or the note, any case).
// "bookmark" also finds bookmarks; an empty query keeps everything.
export function filterNotes(list, query) {
  const words = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...list];
  return list.filter((n) => {
    const hay = `${n.text} ${n.note} ${n.kind === "bookmark" ? "bookmark" : ""} p${n.page}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

// A short one-line version of a long text, cut at a word where possible.
export function snippet(s, max = 140) {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd() + "…";
}

// ---- Markdown export

// Quoted text comes from the PDF and notes may come from an AI, so nothing in them may become
// Markdown or HTML when the export is opened in a viewer: no images or links (a remote image
// would be fetched), no raw HTML, no code fences, headings, lists, tables or rules. Every
// character with a meaning in Markdown is escaped; whole-line constructs are escaped at the
// start of each line (and leading spaces, which would make code, are dropped).
const escapeInline = (s) => s.replace(/[\\`*_[\]<>|!~&]/g, "\\$&");
const escapeLine = (s) => escapeInline(s.trim()).replace(/^([#+=-])/, "\\$1").replace(/^(\d+)([.)])/, "$1\\$2");
const quoteBlock = (s) => s.split(/\r?\n/).map((l) => "> " + escapeLine(l)).join("\n");
// A note's own line breaks stay line breaks (a backslash at the end of a line), blank lines
// stay paragraphs.
const paragraph = (s) => {
  const lines = s.split(/\r?\n/).map(escapeLine);
  return lines.map((l, i) => (l && lines[i + 1] ? l + "\\" : l)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
};

// The book's notes as Markdown: its title, then each page that has notes, with its bookmarks,
// quoted text and notes. date: shown under the title (e.g. "2026-12-19"), optional.
export function notesMarkdown(title, notes, { date = "" } = {}) {
  const list = sortNotes(notes);
  const head = `# ${escapeInline(String(title || "Untitled").replace(/\s+/g, " ").trim())}`;
  const count = list.length === 1 ? "1 note" : `${list.length} notes`;
  const out = [head, "", `${count} from pdftint${date ? ` · ${date}` : ""}`];
  let page = 0;
  for (const n of list) {
    if (n.page !== page) {
      page = n.page;
      out.push("", `## Page ${page}`);
    }
    out.push("");
    if (n.kind === "bookmark") out.push(n.note.trim() ? "**Bookmark:** " + paragraph(n.note) : "**Bookmark**");
    else {
      out.push(quoteBlock(n.text || "…"));
      if (n.note.trim()) out.push("", paragraph(n.note));
    }
  }
  return out.join("\n") + "\n";
}

// A file name for the export: the book's title without characters file systems refuse.
export function exportName(title) {
  const base = String(title || "").replace(/[\u0000-\u001f<>:"/\\|?*]+/g, " ").replace(/\s+/g, " ").trim().replace(/^\.+/, "").slice(0, 120).trim();
  return (base || "pdftint") + " - notes.md";
}
