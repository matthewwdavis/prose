// Text colours on the dark page (darkink.js): every font colour, and text with none, reads on the page,
// on a comment, on a Find match and on each of the 15 highlights; only as far from the colour chosen as
// it has to be; and only on the dark page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { darkInkCSS, readableOn, inkOn, contrast, over, DARK, READS } from "../src/darkink.js";
import { HIGHLIGHTS, FONT_COLORS } from "../src/colors.js";
import { MARK_COLOURS } from "../src/markcolours.js";
import { schema } from "../src/schema.js";
import { coloursSeen } from "../src/darkink.js";

const CHOSEN = [...FONT_COLORS.map(([hex]) => hex), "000000", "FFFFFF", "808080", "123456"];
const colourOf = (css, sel) => { const line = css.split("\n").find((l) => l.includes(sel)); assert.ok(line, sel); return /[ {]color: (#[0-9a-f]{6})/.exec(line)[1]; };

test("Dark's colours here are prose/themes.py's", () => {
  const py = readFileSync(new URL("../../prose/themes.py", import.meta.url), "utf8");
  const dark = py.slice(py.indexOf('"dark": {'));
  for (const [k, v] of Object.entries(DARK)) assert.equal(new RegExp(`"${k}": "([^"]+)"`).exec(dark)[1], v, k);
});

test("every font colour reads on the dark page, on every comment and search colour, and on every highlight", () => {
  for (const key of Object.keys(MARK_COLOURS)) {
    const css = darkInkCSS(key, key, CHOSEN), d = MARK_COLOURS[key].dark;
    const fill = over(d.fill, DARK.page), strong = over(d.strong, DARK.page);
    for (const x of CHOSEN) {
      const fc = `.fc[data-fc="${x}"]`;
      const reads = (sel, back, least = READS) => { const c = contrast(colourOf(css, sel), back); assert.ok(c >= least, `${x} ${sel}: ${c.toFixed(2)}`); };
      reads(`.ProseMirror ${fc})`, DARK.page);
      reads(`span.comment ${fc})`, fill);
      reads(`span.comment ${fc})`, strong, 3);   // (the comment you're in, a stronger shade)
      reads(`${fc} .find-match)`, fill);
      reads(`${fc} .find-match.find-current)`, strong);
      for (const [name, , hex] of HIGHLIGHTS) reads(`mark.hl[data-hl="${name}"] ${fc})`, `#${hex}`);
    }
    for (const [name, , hex] of HIGHLIGHTS) {
      const line = css.split("\n").find((l) => l.includes(`mark.hl[data-hl="${name}"] {`));
      for (const c of line.match(/(?:color|--ink|--link|--ins|--del): #[0-9a-f]{6}/g)) assert.ok(contrast(c.slice(-7), `#${hex}`) >= READS, `${name} ${c}`);
    }
  }
});

test("a colour keeps its hue, and is left as chosen where it reads", () => {
  assert.equal(readableOn("#c00000", "#ffff00"), "#c00000");
  assert.equal(readableOn("#ffff00", DARK.page), "#ffff00");
  const red = readableOn("#c00000", DARK.page), n = [1, 3, 5].map((i) => parseInt(red.slice(i, i + 2), 16));
  assert.ok(n[0] > 200 && n[0] - n[1] > 100 && Math.abs(n[1] - n[2]) < 3, red);
  assert.equal(inkOn("#ffff00"), "#1d1d22");
  assert.equal(inkOn("#000080"), "#ffffff");
});

test("only the dark page: every rule is Dark's, and the document's own HTML keeps the colour chosen", () => {
  for (const line of darkInkCSS("yellow", "green", ["C00000"]).split("\n")) assert.match(line, /^(?::where\()?:root\[data-theme="dark"\]:not\(\[data-page="white"\]\) \.ProseMirror/);
  const mark = schema.marks.color.create({ color: "7030A0" });
  assert.equal(schema.marks.color.spec.toDOM(mark)[1].style, "color: #7030A0");
  assert.ok(coloursSeen().includes("7030A0"), "noted as it's drawn");
});
