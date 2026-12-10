// Applies the current settings: rebuilds the palette, colors the app around the pages, redraws.

import { state } from "../state.js";
import { toHex } from "../core/color.js";
import { buildPalette } from "../core/palette.js";
import { redraw } from "../viewer/pages.js";

export function applyTheme() {
  const { settings } = state;
  state.palette = buildPalette(settings, state.detected.clusters);
  const { bg, dark } = state.palette;
  const shade = (c, f) => toHex(c.map((v) => v * f));
  const root = document.documentElement.style;
  root.setProperty("--bg", settings.bg);
  root.setProperty("--fg", settings.fg);
  root.setProperty("--desk", dark ? shade(bg, 0.7) : shade(bg, 0.86));
  root.setProperty("--chrome", dark ? shade(bg, 0.85) : shade(bg, 0.93));
  document.documentElement.classList.toggle("dark", dark);
  redraw();
}
