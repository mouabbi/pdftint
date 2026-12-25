// Eye comfort: Brightness and Warmth sliders, a night light for the pages. Both become one
// tint color that style.css multiplies over the pages and desk, so dragging a slider changes
// the view instantly without rendering any page again. Saved right away, apart from the
// theme's draft and Apply.

import { $, state, saveSettings, DEFAULTS } from "../state.js";

const KEYS = ["brightness", "warmth"];

// Warmth cuts blue the most and green a little, like a lower color temperature.
function tint({ brightness, warmth }) {
  const b = brightness / 100, w = warmth / 100;
  return [1, 1 - 0.2 * w, 1 - 0.55 * w].map((f) => Math.round(255 * b * f));
}

function apply() {
  const s = state.settings;
  const root = document.documentElement;
  root.style.setProperty("--tint", `rgb(${tint(s).join(" ")})`);
  // Without a tint the overlay is skipped entirely, so it costs nothing.
  root.classList.toggle("tinted", s.brightness < 100 || s.warmth > 0);
}

function show() {
  for (const k of KEYS) {
    $("#" + k).value = state.settings[k];
    $(`#${k}Val`).textContent = state.settings[k] + "%";
  }
  $("#resetComfort").hidden = KEYS.every((k) => state.settings[k] === DEFAULTS[k]);
}

export function initComfort() {
  for (const k of KEYS) {
    const input = $("#" + k);
    input.oninput = () => { state.settings[k] = +input.value; apply(); show(); };
    input.onchange = saveSettings; // once the slider is let go, not on every step
  }
  $("#resetComfort").onclick = () => {
    for (const k of KEYS) state.settings[k] = DEFAULTS[k];
    saveSettings(); apply(); show();
  };
  showComfort();
}

// The sliders and the tint, from the settings.
export function showComfort() {
  apply();
  show();
}
