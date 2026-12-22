// Text colours on the dark page (prose's Dark, the page not kept white): each made to read on what's
// behind it, on screen only. A font colour is chosen for paper: Word's Dark Red is 2.4:1 on the dark
// page and less on a comment's dark yellow, and black, or Dark's pale blue link, is lost on some of the
// 15 highlights (21 Dec 2026: "the color of text needs to show through highlighting … in dark mode").
// So there each colour keeps its hue and gets lighter or darker, only as far as it has to, for each
// background it can be on: the page, a comment, a Find match, each highlight. The document keeps the
// colour as chosen: the light page, print, PDF, Word and the clipboard have it as it is. (Browser-free:
// the tests import it.)

import { HIGHLIGHTS } from "./colors.js";
import { MARK_COLOURS, markKey, COMMENT_DEFAULT, FIND_DEFAULT } from "./markcolours.js";

// Dark's page, ink, links and tracked changes (prose/themes.py OWN["dark"]), and the paper's
export const DARK = { page: "#1e1e21", ink: "#e6e6ea", link: "#8fb3ff", ins: "#6aa5ff", del: "#ff6b5e" };
const PAPER = { link: "#1a4fa8", ins: "#1f6fd1", del: "#c8352c" };
export const READS = 4.5;   // (WCAG's contrast for text)

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexed = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

// A see-through colour ("rgba(r, g, b, a)") as it looks over another
export function over(colour, back) {
  const m = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(colour);
  if (!m) return colour;
  const a = Number(m[4]);
  return hexed(rgb(back).map((v, i) => v * (1 - a) + Number(m[i + 1]) * a));
}

// A colour's hue and saturation kept, its lightness (0-1) another
function atLightness(hex, l) {
  const [r, g, b] = rgb(hex).map((v) => v / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, was = (max + min) / 2;
  const s = d ? d / (1 - Math.abs(2 * was - 1)) : 0;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const k = (n) => (n + h * 2) % 12, a = s * Math.min(l, 1 - l);
  return hexed([0, 8, 4].map((n) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))));
}
const lightness = (hex) => { const c = rgb(hex); return (Math.max(...c) + Math.min(...c)) / 510; };

// A colour as it is if it reads on a background, else its nearest shade, lighter or darker, that does
export function readableOn(hex, back, least = READS) {
  if (contrast(hex, back) >= least) return hex;
  const from = lightness(hex);
  for (let step = 1; step <= 100; step++) {
    for (const l of [from + step / 100, from - step / 100]) {
      if (l < -0.01 || l > 1.01) continue;
      const c = atLightness(hex, Math.max(0, Math.min(1, l)));
      if (contrast(c, back) >= least) return c;
    }
  }
  return contrast("#ffffff", back) > contrast("#000000", back) ? "#ffffff" : "#000000";
}

// The ink on a highlight: the paper's, or black or white where that doesn't read
export const inkOn = (back) => ["#1d1d22", "#000000", "#ffffff"].find((c) => contrast(c, back) >= READS);

// The style sheet: comment and find are the colours chosen for them (markcolours.js), colours the font
// colours in use (RRGGBB)
export function darkInkCSS(comment, find, colours = []) {
  const c = MARK_COLOURS[markKey(comment, COMMENT_DEFAULT)].dark, f = MARK_COLOURS[markKey(find, FIND_DEFAULT)].dark;
  // (comments and matches as they look on the page, not see-through: the same over a highlight or
  // another comment, so what's behind the words is known)
  const at = { comment: over(c.fill, DARK.page), active: over(c.strong, DARK.page), find: over(f.fill, DARK.page), current: over(f.strong, DARK.page) };
  const root = ':root[data-theme="dark"]:not([data-page="white"])';
  const out = [`${root} .ProseMirror { --comment: ${at.comment}; --comment-active: ${at.active}; --find: ${at.find}; --find-current: ${at.current}; }`];
  const vars = (from, back) => ["link", "ins", "del"].map((k) => `--${k}: ${readableOn(from[k], back)};`).join(" ");
  out.push(`${root} .ProseMirror span.comment { ${vars(DARK, at.comment)} }`);
  for (const [el, k] of [["a", "link"], ["ins", "ins"], ["del", "del"]]) out.push(`${root} .ProseMirror ${el} span.comment { color: var(--${k}); }`);
  for (const [name, , hex] of HIGHLIGHTS) {
    const back = `#${hex.toLowerCase()}`, ink = inkOn(back), dark = luminance(ink) < 0.5;
    out.push(`${root} .ProseMirror mark.hl[data-hl="${name}"] { color: ${ink}; --ink: ${ink}; ${vars(dark ? PAPER : DARK, back)}${dark ? " --ink-faint: rgba(60, 60, 66, .5); --accent-soft: #e3ebfb;" : ""} }`);
  }
  out.push(`${root} .ProseMirror mark.hl .find-match { color: ${DARK.ink}; }`);
  // Font colours: the innermost background counts, and the later rule wins (:where: no weight of its
  // own, so Leave Out's grey stays over it; !important, as the colour is the element's own style)
  for (const x of new Set(colours)) {
    if (!/^[0-9A-F]{6}$/i.test(x)) continue;
    const own = `#${x.toLowerCase()}`, fc = `.fc[data-fc="${x}"]`;
    const rule = (sel, now) => { out.push(`:where(${root} .ProseMirror ${sel}) { color: ${now} !important; }`); };
    rule(fc, readableOn(own, DARK.page));
    // (the comment you're in is a stronger shade: 3:1 there, so the colour isn't washed out for the rest)
    rule(`span.comment ${fc}`, readableOn(readableOn(own, at.comment), at.active, 3));
    for (const [name, , hex] of HIGHLIGHTS) rule(`mark.hl[data-hl="${name}"] ${fc}`, readableOn(own, `#${hex.toLowerCase()}`));
    rule(`${fc} .find-match`, readableOn(own, at.find));
    rule(`${fc} .find-match.find-current`, readableOn(own, at.current));
  }
  return out.join("\n");
}

// The font colours shown so far (schema.js notes each as it's drawn, in any of the window's editors),
// and what to call when there's a new one (app.js: the style sheet written again)
const seen = new Set();
let onNew = null;
export function noteColour(hex) {
  if (seen.has(hex)) return;
  seen.add(hex);
  if (onNew) onNew();
}
export const coloursSeen = () => [...seen];
export const watchColours = (f) => { onNew = f; };
