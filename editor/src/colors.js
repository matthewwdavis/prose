// Text highlight and font colour (Home ▸ Font, the mini toolbar): Word's own choices, so they go to
// Word as its highlights and colours. A highlight is one of Word's 15 named highlight colours; a font
// colour is any colour, Word's ten standard ones offered first. (Pasted text brings none in: paste.js.
// On the dark page they show in shades that read there: darkink.js.)

export const HIGHLIGHTS = [
  ["yellow", "Yellow", "FFFF00"], ["green", "Bright Green", "00FF00"], ["cyan", "Turquoise", "00FFFF"],
  ["magenta", "Pink", "FF00FF"], ["blue", "Blue", "0000FF"], ["red", "Red", "FF0000"],
  ["darkBlue", "Dark Blue", "000080"], ["darkCyan", "Teal", "008080"], ["darkGreen", "Green", "008000"],
  ["darkMagenta", "Violet", "800080"], ["darkRed", "Dark Red", "800000"], ["darkYellow", "Dark Yellow", "808000"],
  ["darkGray", "Gray 50%", "808080"], ["lightGray", "Gray 25%", "C0C0C0"], ["black", "Black", "000000"],
];
export const HIGHLIGHT_HEX = Object.fromEntries(HIGHLIGHTS.map(([k, , hex]) => [k, hex]));

export const FONT_COLORS = [
  ["C00000", "Dark Red"], ["FF0000", "Red"], ["FFC000", "Orange"], ["FFFF00", "Yellow"], ["92D050", "Light Green"],
  ["00B050", "Green"], ["00B0F0", "Light Blue"], ["0070C0", "Blue"], ["002060", "Dark Blue"], ["7030A0", "Purple"],
];

const NAMED = { black: "000000", white: "FFFFFF", red: "FF0000", green: "008000", lime: "00FF00", blue: "0000FF", yellow: "FFFF00",
  cyan: "00FFFF", aqua: "00FFFF", magenta: "FF00FF", fuchsia: "FF00FF", gray: "808080", grey: "808080", silver: "C0C0C0",
  maroon: "800000", olive: "808000", navy: "000080", purple: "800080", teal: "008080", orange: "FFA500" };

// A CSS colour as RRGGBB (upper case), or null: #rgb, #rrggbb, rgb(), a name
export function hexOf(css) {
  if (!css) return null;
  const v = String(css).trim().toLowerCase();
  let m = /^#?([0-9a-f]{6})$/.exec(v);
  if (m) return m[1].toUpperCase();
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (m) return (m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase();
  m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec(v);
  if (m) {
    if (m[4] !== undefined && parseFloat(m[4]) === 0) return null;   // (transparent)
    return [m[1], m[2], m[3]].map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("").toUpperCase();
  }
  return NAMED[v] || null;
}

// A palette below an element: the highlights ("highlight") or font colours ("color"), and "No
// Color" / "Automatic" (null); pick(value) is called with the choice. Closes on a choice, Escape or a
// click elsewhere. Keeps the editor's selection (no focus taken)
export function openPalette(anchor, kind, pick) {
  closePalette();
  const pop = document.createElement("div");
  pop.className = `color-palette ${kind}`;
  pop.setAttribute("role", "menu");
  const none = kind === "highlight" ? "No Color" : "Automatic";
  const swatches = kind === "highlight"
    ? HIGHLIGHTS.map(([k, label, hex]) => `<button class="swatch" data-value="${k}" title="${label}" aria-label="${label}" style="background:#${hex}"></button>`)
    : FONT_COLORS.map(([hex, label]) => `<button class="swatch" data-value="${hex}" title="${label}" aria-label="${label}" style="background:#${hex}"></button>`);
  pop.innerHTML = `<button class="palette-none" data-value="">${none}</button><div class="swatches">${swatches.join("")}</div>`
    + (kind === "color" ? '<label class="palette-more">More Colors… <input type="color" value="#C00000"></label>' : "");
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.left = `${Math.max(4, Math.min(r.left, window.innerWidth - pop.offsetWidth - 4))}px`;
  pop.style.top = `${r.bottom + 4 + pop.offsetHeight > window.innerHeight ? r.top - pop.offsetHeight - 4 : r.bottom + 4}px`;
  pop.addEventListener("mousedown", (e) => { if (e.target.tagName !== "INPUT") e.preventDefault(); });
  pop.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-value]");
    if (!b) return;
    closePalette();
    pick(b.dataset.value || null);
  });
  const more = pop.querySelector("input[type=color]");
  if (more) more.addEventListener("change", () => { closePalette(); pick(hexOf(more.value)); });
  const away = (e) => { if (!pop.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) closePalette(); };
  const esc = (e) => { if (e.key === "Escape") closePalette(); };
  setTimeout(() => { document.addEventListener("mousedown", away, true); document.addEventListener("keydown", esc, true); }, 0);
  openPalette.current = { pop, away, esc };
  return pop;
}

export function closePalette() {
  const c = openPalette.current;
  if (!c) return;
  c.pop.remove();
  document.removeEventListener("mousedown", c.away, true);
  document.removeEventListener("keydown", c.esc, true);
  openPalette.current = null;
}
