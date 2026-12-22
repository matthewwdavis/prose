// A figure dragged on the typeset pages (figuredrag.js): the places on a page it can go, the one
// under the pointer, and the pages it can go on
import { test } from "node:test";
import assert from "node:assert/strict";
import { schema } from "../src/schema.js";
import { spotsOn, spotAt, inBox, pagesFor } from "../src/figuredrag.js";

const N = schema.nodes;
const t = (s) => schema.text(s);
const p = (...c) => N.paragraph.create(null, c.map((x) => (typeof x === "string" ? t(x) : x)));
const h = (s) => N.heading.create({ level: 1 }, t(s));
const fig = (id) => N.figure.create({ id, asset: "a1.png", width: 80, height: 40 }, N.figcaption.create(null, t("Legend.")));
const SIZE = [600, 800], M = [50, 60, 40, 40];

test("one column: the top and the bottom of the page, the nearer half's", () => {
  const s = spotsOn(SIZE, M, null, { height: 200 });
  assert.deepEqual(s.map((x) => [x.where, x.col, x.rect]), [["top", "", [40, 50, 560, 250]], ["bottom", "", [40, 540, 560, 740]]]);
  assert.equal(spotAt(s, 300, 10).where, "top");
  assert.equal(spotAt(s, 300, 401).where, "bottom");
  assert.equal(spotAt(s, 700, 401), null);
});

test("two columns: four places for a figure no wider than one, two for a wider one; none overlap", () => {
  const s = spotsOn(SIZE, M, 300, { columns: true, height: 2000 });
  assert.deepEqual(s.map((x) => `${x.where} ${x.col}`), ["top left", "bottom left", "top right", "bottom right"]);
  assert.equal(spotAt(s, 450, 700).col, "right");
  assert.ok(s[0].rect[3] < s[1].rect[1], "a figure as tall as the page: its two places still apart");
  assert.deepEqual(spotsOn(SIZE, M, 300, { columns: false }).map((x) => `${x.where}|${x.col}`), ["top|", "bottom|"]);
});

test("a page whose top has a title offers its bottom, wherever the pointer is on it", () => {
  const s = spotsOn(SIZE, M, null, { blocked: "top" });
  assert.deepEqual(s.map((x) => x.where), ["bottom"]);
  assert.equal(spotAt(s, 100, 5).where, "bottom");
});

test("a point on the figure itself: its column's, or across both when it's wide", () => {
  const b = { x: 40, top: 100, bottom: 200, wide: false };
  assert.deepEqual([inBox(b, 100, 150, 300), inBox(b, 400, 150, 300), inBox({ ...b, wide: true }, 400, 150, 300), inBox(b, 400, 150, null), inBox(b, 100, 250, 300)], [true, false, true, true, false]);
});

test("the pages it can go on: from its first mention to the end of its part", () => {
  const xref = N.xref.create({ target: "fig-a" }), sref = N.xref.create({ target: "sfig-b" });
  const doc = N.doc.create(null, [N.title.create(null, t("T")), h("Results"), p("one"), p("two ", xref), fig("fig-a"), p("three ", sref),
    N.supplement.create(null, [p("s"), fig("sfig-b"), p("s2")])]);
  // (a page each block, the supplement's from page 7)
  const starts = [];
  doc.forEach((n, pos) => starts.push(pos));
  const supp = starts[starts.length - 1];
  const pageOf = (pos) => (pos > supp ? (pos > supp + 8 ? 8 : 7) : starts.filter((s) => s <= pos).length);
  const at = (id) => { let q = null; doc.descendants((n, x) => { if (n.type === N.figure && n.attrs.id === id) q = x; return q === null; }); return q; };
  const main = pagesFor(doc, at("fig-a"), {}, pageOf);
  assert.deepEqual([main.from, main.to, main.why, [...main.tops]], [4, 6, "The text first mentions it on page 4", [1]]);
  const s = pagesFor(doc, at("sfig-b"), {}, pageOf);
  assert.deepEqual([s.from, s.to, [...s.tops]], [7, 8, [7]]);
  assert.match(s.why, /supplement/);
  const thesis = pagesFor(doc, at("fig-a"), { thesis: true }, pageOf);
  assert.ok(thesis.tops.has(2), "a chapter's first page");
});
