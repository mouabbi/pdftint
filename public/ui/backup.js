// "Back up" and "Restore" on the welcome screen: one file with everything pdftint remembers
// (what is in it, and how it is merged: core/backup.js). Made and read on this device.

import { $, state, load, save, DEFAULTS } from "../state.js";
import * as db from "../store/db.js";
import { listBooks } from "../store/books.js";
import { sanitizeSettings } from "../core/palette.js";
import { makeBackup, readBackup, planRestore, restoredText, backupName, MAX_FILE } from "../core/backup.js";
import { applyTheme } from "./theme.js";
import { showComfort } from "./comfort.js";
import { toast } from "./toast.js";

const status = (msg) => { $("#openError").textContent = msg; };

async function stored() {
  const [books, notes, pagetext] = await Promise.all([db.all("books"), db.all("notes"), db.all("pagetext")]);
  return { books, notes, pagetext };
}

async function backUp() {
  status("");
  const data = await stored();
  const d = new Date();
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const text = makeBackup({ ...data, settings: load("pdftint.settings", null) }, d.getTime());
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = backupName(date);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Colors come back only where none were chosen yet: a restore never changes the reader's theme.
function restoreSettings(raw) {
  if (!raw || load("pdftint.settings", null)) return;
  const settings = { ...sanitizeSettings(raw, DEFAULTS), accents: {} };
  const { accents, ...global } = settings;
  save("pdftint.settings", global);
  state.settings = settings;
  state.defaultZoom = settings.zoom;
  applyTheme();
  showComfort();
}

async function restore(file) {
  status("");
  if (file.size > MAX_FILE) return status("This file is too big to be a pdftint backup.");
  let backup;
  try {
    backup = readBackup(await file.text());
  } catch (e) {
    return status(e.message);
  }
  const plan = planRestore(backup, await stored());
  // Notes first: a book is safe from being forgotten once its notes are there.
  const ok = (await db.putMany("notes", plan.notes)) && (await db.putMany("books", plan.books)) && (await db.putMany("pagetext", plan.pagetext));
  if (ok) restoreSettings(backup.settings);
  window.dispatchEvent(new CustomEvent("pdftint:library"));
  window.dispatchEvent(new CustomEvent("pdftint:notes", { detail: { book: "", change: "add" } }));
  if (!ok) return status("The browser could not save everything (is its storage full?). Nothing was deleted: you can try again.");
  toast(restoredText(plan), { ms: 8000 });
}

export function initBackup() {
  const input = $("#backupFile");
  $("#backUp").onclick = backUp;
  $("#restore").onclick = () => input.click();
  input.onchange = () => {
    if (input.files[0]) restore(input.files[0]);
    input.value = "";
  };
  // Nothing to back up on a first visit: only Restore shows.
  const sync = async () => { $("#backUp").hidden = !(await listBooks()).length && !(await db.all("notes")).length; };
  window.addEventListener("pdftint:library", sync);
  window.addEventListener("pdftint:notes", (e) => { if (e.detail?.change !== "load") sync(); });
  sync();
}
