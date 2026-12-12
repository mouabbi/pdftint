// Checks public/themes.json, so a contributed theme can't break the app.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { luma, hex, contrastRatio } from "../public/core/color.js";

const themes = JSON.parse(fs.readFileSync(new URL("../public/themes.json", import.meta.url), "utf8"));

test("themes.json is a non-empty list that starts with Original", () => {
  assert.ok(Array.isArray(themes) && themes.length > 0);
  assert.equal(themes[0].id, "original");
});

test("every theme has a unique id, a name and two valid colors", () => {
  const ids = new Set();
  for (const t of themes) {
    assert.match(t.id, /^[a-z0-9-]+$/, `id "${t.id}": lowercase letters, digits and dashes`);
    assert.ok(t.id !== "custom", `"custom" is reserved`);
    assert.ok(!ids.has(t.id), `duplicate id "${t.id}"`);
    ids.add(t.id);
    assert.ok(typeof t.name === "string" && t.name.length > 0 && t.name.length <= 20, `name of "${t.id}"`);
    assert.match(t.page, /^#[0-9a-f]{6}$/, `page color of "${t.id}" must look like #a1b2c3`);
    assert.match(t.text, /^#[0-9a-f]{6}$/, `text color of "${t.id}" must look like #a1b2c3`);
  }
});

test("every theme's text is readable on its page", () => {
  for (const t of themes) {
    const diff = Math.abs(luma(hex(t.page)) - luma(hex(t.text)));
    assert.ok(diff >= 100, `"${t.id}": text and page are too close in brightness (${Math.round(diff)} < 100)`);
    const ratio = contrastRatio(hex(t.page), hex(t.text));
    assert.ok(ratio >= 4.5, `"${t.id}": WCAG contrast ratio must be at least 4.5:1 (got ${ratio.toFixed(2)})`);
  }
});
