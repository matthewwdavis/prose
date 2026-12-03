// Comments and Find's matches in different colours (Matthew, 18 Nov 2026: both were pale yellow,
// "hard to determine what is highlighted as a comment and what is highlighted using the search
// function"): comments yellow, matches green and outlined, either one changeable (View ▸ Comment
// Colour, View ▸ Search Colour). markcolours.js; the colours in the window: selftest.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MARK_COLOURS, COMMENT_DEFAULT, FIND_DEFAULT, markKey, markVars, markCSS } from "../src/markcolours.js";

// (CRLF read as LF: git may check it out so on Windows)
const css = readFileSync(new URL("../../prose/ui/css/app.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");

// WCAG's relative luminance and contrast, for #rrggbb
const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16), c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const hue = (hex) => {
  const n = parseInt(hex.slice(1), 16), [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (!d) return 0;
  const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};

test("comments are yellow and Find's matches green unless chosen otherwise; an unknown choice is the default", () => {
  assert.equal(COMMENT_DEFAULT, "yellow");
  assert.equal(FIND_DEFAULT, "green");
  assert.equal(markKey("nonsense", FIND_DEFAULT), "green");
  assert.equal(markKey(undefined, COMMENT_DEFAULT), "yellow");
  assert.equal(markKey("toString", COMMENT_DEFAULT), "yellow");
  assert.equal(markKey("purple", COMMENT_DEFAULT), "purple");
  // (the two defaults far apart in hue: no longer two pale yellows)
  const d = Math.abs(hue(MARK_COLOURS.yellow.light.fill) - hue(MARK_COLOURS.green.light.fill));
  assert.ok(Math.min(d, 360 - d) > 60, `hues ${d}° apart`);
});

test("every colour has a fill, a stronger shade and a line, for a light page and a dark one; black text reads easily on the light ones", () => {
  for (const [key, c] of Object.entries(MARK_COLOURS)) {
    assert.ok(c.name, key);
    for (const mode of ["light", "dark"]) for (const part of ["fill", "strong", "line"]) assert.ok(c[mode][part], `${key} ${mode} ${part}`);
    for (const part of ["fill", "strong"]) assert.ok(contrast(c.light[part], "#1d1d22") >= 7, `${key} ${part}: ${contrast(c.light[part], "#1d1d22").toFixed(1)}`);
    // (the stronger shade is stronger: the comment you're in, the match Find is on)
    assert.ok(lum(c.light.strong) < lum(c.light.fill), `${key}: strong darker than fill`);
  }
  // (the default match's outline stands out from a white page)
  assert.ok(contrast(MARK_COLOURS.green.light.line, "#ffffff") >= 3);
});

test("the variables for a choice, light and dark; the style sheet sets them on a light theme, a dark one and the white page (every theme but prose's Dark with its dark page)", () => {
  assert.deepEqual(markVars("purple", "orange", false), { "--comment": "#ece3ff", "--comment-active": "#c8adff", "--comment-line": "#8657e8",
    "--find": "#ffe7cf", "--find-current": "#ffbc77", "--find-line": "#e8842a" });
  assert.equal(markVars(undefined, undefined, true)["--find"], MARK_COLOURS.green.dark.fill);
  const sheet = markCSS("pink", "teal");
  assert.match(sheet, /^:root \{ --comment: #ffe1ec;/);
  assert.match(sheet, /:root\[data-theme="dark"\] \{ --comment: rgba\(244, 114, 182, \.26\);/);
  assert.match(sheet, /:root\[data-page="white"\] \.ProseMirror \{ --comment: #ffe1ec;[^}]*--find: #d2f4f0;/);
});

test("app.css's own colours (before the choice is put on) are the defaults: the page doesn't change colour when prose starts", () => {
  const block = (sel) => { const i = css.indexOf(`${sel} {\n`); assert.ok(i >= 0, sel); return css.slice(i, css.indexOf("\n}", i)); };
  const has = (b, vars) => { for (const [k, v] of Object.entries(vars)) assert.ok(b.includes(`${k}: ${v};`), `${k}: ${v}`); };
  has(block(":root"), markVars(COMMENT_DEFAULT, FIND_DEFAULT, false));
  // (a dark theme's, Dark's among them, come with its colours: prose/themes.py, tests/test_themes.py)
  has(block(':root[data-page="white"] .ProseMirror'), markVars(COMMENT_DEFAULT, FIND_DEFAULT, false));
  // (each match outlined in its colour; the one Find is on more strongly)
  assert.match(css, /\.ProseMirror \.find-match \{[^}]*box-shadow: inset 0 0 0 1px var\(--find-line\)/);
  assert.match(css, /\.ProseMirror \.find-match\.find-current \{[^}]*background: var\(--find-current\)/);
});
