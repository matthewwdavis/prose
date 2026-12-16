// Home ▸ Styles drawn as the journal or layout prints each style (stylegallery.js): its font and size
// (in proportion), bold and italic, the heading colour, numbering, a dissertation's chapters, case.
import { test } from "node:test";
import assert from "node:assert/strict";
import { galleryLooks, drawChip } from "../src/stylegallery.js";

const TNR = (size) => ({ font: "Times New Roman", size });
const NATURE = { normal: TNR(12), title: TNR(17), h1: TNR(14), h2: TNR(12), h3: TNR(12), quote: TNR(12) };
const ARIAL = (size) => ({ font: "Arial", size });
const BIORXIV = { normal: ARIAL(11), title: ARIAL(20), h1: ARIAL(14), h2: ARIAL(14), h3: ARIAL(11), quote: ARIAL(11) };

test("a journal's headings: its font, sizes in proportion, bold, Heading 3 italic, no numbers", () => {
  const g = galleryLooks({ styles: NATURE });
  assert.match(g.h1.font, /^"Times New Roman"/);
  assert.equal(g.normal.px, 13, "Normal's 12 pt at 13 px");
  assert.ok(g.h1.px > g.h2.px && g.title.px > g.h1.px, "Title > Heading 1 > Heading 2");
  assert.deepEqual([g.h1.bold, g.h2.bold, g.h3.bold, g.normal.bold, g.title.bold], [true, true, true, false, true]);
  assert.deepEqual([g.h3.italic, g.quote.italic, g.h1.italic], [true, true, false]);
  assert.equal(g.h1.prefix, "", "not numbered");
  assert.equal(g.h1.color, null);
});

test("the in-house bioRxiv: Arial, the blue Heading 1 (lighter on a dark ribbon), an upright Heading 3, a plain title", () => {
  const look = { "h1-color": "#1c4587", "h3-italic": false, "title-bold": false };
  const g = galleryLooks({ styles: BIORXIV, look, dark: () => "rgb(1, 2, 3)" });
  assert.match(g.h1.font, /^"Arial".*sans-serif$/);
  assert.equal(g.h1.color, "#1c4587");
  assert.equal(g.h1.colorDark, "rgb(1, 2, 3)");
  assert.equal(g.h3.italic, false);
  assert.equal(g.title.bold, false);
  assert.equal(g.title.px, 19, "a 20 pt title kept to what fits a chip");
  assert.equal(g.h2.px, g.h1.px, "its Heading 2 as large as its Heading 1, as it prints");
});

test("numbered headings: 1, 1.1, 1.1.1; a dissertation's level 1 is “Chapter 1” on a line above; a template's capitals", () => {
  const g = galleryLooks({ styles: NATURE, numbered: true });
  assert.deepEqual([g.h1.prefix, g.h2.prefix, g.h3.prefix, g.normal.prefix], ["1", "1.1", "1.1.1", ""]);
  const t = galleryLooks({ styles: NATURE, numbered: true, thesis: true });
  assert.deepEqual([t.h1.prefix, t.h1.prefixLine, t.h2.prefix], ["Chapter 1", true, "1.1"]);
  const c = galleryLooks({ styles: NATURE, look: { "h1-case": "upper", "h2-case": "small-caps" } });
  assert.deepEqual([c.h1.upper, c.h2.smallCaps, c.h3.upper], [true, true, false]);
});

test("a chip drawn in its look, and only again when the look changes", () => {
  const made = [];
  const node = (tag) => ({ tag, className: "", textContent: "", children: [], appendChild(c) { this.children.push(c); return c; } });
  const doc = { createElement: (t) => node(t), createTextNode: (t) => ({ text: t }) };
  const props = {};
  const el = { ownerDocument: doc, style: { setProperty: (k, v) => { props[k] = v; } }, classes: new Set(), children: [],
    classList: { toggle(c, on) { if (on) el.classes.add(c); else el.classes.delete(c); } },
    appendChild(c) { this.children.push(c); made.push(c); return c; }, set textContent(v) { this.children = []; } };
  const look = galleryLooks({ styles: BIORXIV, look: { "h1-color": "#1c4587" }, numbered: true, dark: () => "#abc" }).h1;
  assert.equal(drawChip(el, "Heading 1", look), true);
  assert.equal(el.style.fontWeight, "bold");
  assert.match(el.style.fontFamily, /Arial/);
  assert.ok(el.classes.has("inked"));
  assert.deepEqual([props["--chip-ink"], props["--chip-ink-dark"]], ["#1c4587", "#abc"]);
  assert.equal(el.children[0].textContent, "1", "its number first");
  assert.equal(el.children.at(-1).text, "Heading 1");
  assert.equal(drawChip(el, "Heading 1", { ...look }), false, "the same look: left as it is");
  assert.equal(drawChip(el, "Heading 1", { ...look, prefix: "" }), true, "numbering off: drawn again");
  assert.equal(el.children.length, 1);
});
