// Where a figure goes on the page (figureplace.js): Automatic, Top, Bottom, Here, a column of two and
// a page by its number, kept with the figure; what can't be chosen, and why
import { test } from "node:test";
import assert from "node:assert/strict";
import { schema } from "../src/schema.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { placeOf, withPlace, placeText, noteText, placeLimits, placeMenuItems, partAt } from "../src/figureplace.js";

const N = schema.nodes;
const t = (s) => schema.text(s);
const p = (s) => N.paragraph.create(null, t(s));
const h = (s) => N.heading.create({ level: 1 }, t(s));
const fig = (id, attrs = {}) => N.figure.create({ id, asset: "a1.png", width: 80, height: 40, ...attrs }, N.figcaption.create(null, t(`Legend of ${id}.`)));
const NATURE = { look: {}, structure: null };
const TWO = { look: { columns: { count: 2, width_mm: 85.725, gap_mm: 6.35, from: "introduction", to: "author_contributions" } },
  structure: { front: [["abstract", "Abstract"]], body: [["introduction", "Introduction"], ["results", "Results"]], back: [["author_contributions", "Author contributions"], ["references", "References"]] } };
const at = (doc, id) => { let pos = null; doc.descendants((n, q) => { if (n.type === N.figure && n.attrs.id === id) pos = q; return pos === null; }); return pos; };
const attrs = (a = {}) => fig("fig-a", a).attrs;

test("a figure starts Automatic, and each choice is kept as its own attribute", () => {
  assert.deepEqual(placeOf(attrs()), { where: "auto", col: "", page: null });
  const top = withPlace(attrs(), { where: "top" });
  assert.deepEqual([top.pin, top.place, top.placeCol, top.placePage], [false, "top", "", null]);
  const here = withPlace(withPlace(top, { page: 4 }), { where: "here" });
  assert.deepEqual([here.pin, here.place, here.placePage], [true, "", null], "Here has no page of its own");
  const page = withPlace(attrs(), { page: 4, col: "right" });
  assert.deepEqual(placeOf(page), { where: "top", col: "right", page: 4 }, "a page chosen for an automatic figure: its top");
  assert.deepEqual(placeOf(withPlace(page, { where: "bottom" })), { where: "bottom", col: "right", page: 4 });
  assert.deepEqual(placeOf(withPlace(page, { page: null })), { where: "top", col: "right", page: null });
});

test("Automatic is one step away from any place, and clears all of it", () => {
  for (const change of [{ where: "top" }, { where: "bottom", page: 3, col: "left" }, { where: "here" }, { where: "here", col: "right" }]) {
    assert.deepEqual({ ...withPlace(withPlace(attrs(), change), { where: "auto" }) }, { ...attrs() });
  }
});

test("a place is said in words", () => {
  const say = (c) => placeText(placeOf(withPlace(attrs(), c)));
  assert.deepEqual([say({}), say({ where: "top" }), say({ where: "bottom", col: "left" }), say({ where: "top", col: "right", page: 4 }), say({ where: "here" }), say({ where: "here", col: "left" })],
    ["Automatic", "Top of the page", "Bottom of the page, left column", "Page 4, top right", "Here", "Here, left column"]);
});

test("the note says why it isn't on the page asked for", () => {
  const rec = (why, page, over = {}) => ({ page: 5, where: "top", asked: { page: 2 }, note: { why, page }, ...over });
  assert.equal(noteText(rec("reference", 5)), "Not on page 2: the text first mentions it on page 5, so it's at the top of page 5");
  assert.match(noteText(rec("pages", 5, { asked: { page: 9 } })), /^Not on page 9: its part of the document ends on page 5/);
  assert.match(noteText(rec("title", 1, { page: 1, where: "bottom" })), /at the bottom of page 1$/);
  assert.equal(noteText({ page: 2, where: "top", asked: {}, note: null }), "");
  assert.equal(noteText(undefined), "");
});

test("saved and opened again, a place is the same; one with none leaves no trace in the file", () => {
  const doc = N.doc.create(null, [h("Results"), fig("fig-a", { place: "bottom", placeCol: "right", placePage: 4 }), fig("fig-b", { pin: true, placeCol: "left" }), fig("fig-c")]);
  const json = docToPandoc(doc, {});
  const back = pandocToDoc(json).doc;
  const of = (id) => { const a = back.nodeAt(at(back, id)).attrs; return [a.place, a.placeCol, a.placePage, a.pin]; };
  assert.deepEqual([of("fig-a"), of("fig-b"), of("fig-c")], [["bottom", "right", 4, false], ["", "left", null, true], ["", "", null, false]]);
  const plain = JSON.stringify(docToPandoc(N.doc.create(null, [h("Results"), fig("fig-c")]), {}));
  assert.doesNotMatch(plain, /"place/);
});

test("a supplement exported by itself counts its figures' pages from its own first page", () => {
  const doc = N.doc.create(null, [h("Results"), N.supplement.create(null, [p("s"), fig("sfig-a", { place: "top", placePage: 9 })])]);
  const kv = (shift) => JSON.stringify(docToPandoc(doc, {}, { part: "supplement", pageShift: shift })).match(/\["place-page","(\d+)"\]/)?.[1];
  assert.deepEqual([kv(0), kv(7), kv(9)], ["9", "2", undefined]);
});

test("copied and pasted, a figure keeps its place (as its page's HTML)", () => {
  const spec = N.figure.spec.toDOM(fig("fig-a", { place: "top", placePage: 3, placeCol: "left" }))[1];
  assert.deepEqual([spec["data-place"], spec["data-place-page"], spec["data-place-col"]], ["top", 3, "left"]);
  assert.ok(!Object.keys(N.figure.spec.toDOM(fig("fig-a"))[1]).some((k) => k.startsWith("data-place")));
});

const TWOCOL = () => N.doc.create(null, [N.title.create(null, t("T")), N.abstract.create(null, [p("a")]), fig("fig-front"), h("Introduction"), p("i"), fig("fig-half"),
  fig("fig-wide", { width: 170 }), h("Results"), fig("fig-res"), N.landscape.create(null, [fig("fig-land")]), h("References"), fig("fig-end"), N.supplement.create(null, [p("s"), fig("sfig-a")])]);

test("columns are offered on two-column pages, to a figure no wider than one", () => {
  const doc = TWOCOL(), L = (id, j = TWO) => placeLimits(doc, at(doc, id), j);
  assert.deepEqual([L("fig-half").columns, L("fig-res").columns, L("fig-wide").columns, L("fig-end").columns, L("sfig-a").columns], [true, true, false, false, false]);
  assert.match(L("fig-wide").noHere, /wider than a column/);
  assert.match(L("fig-front").off, /Above the two columns/);
  assert.match(L("fig-land").off, /landscape/);
  assert.equal(L("fig-half", NATURE).columns, false);
  assert.match(L("fig-half", NATURE).noColumns, /one column/);
  assert.equal(L("fig-wide", NATURE).noHere, "");
  assert.deepEqual([partAt(doc, at(doc, "fig-front"), TWO), partAt(doc, at(doc, "fig-half"), TWO), partAt(doc, at(doc, "fig-end"), TWO)], ["front", "body", "end"]);
});

test("the menu: what's chosen is ticked, what can't be is grey with the reason under it", () => {
  const doc = TWOCOL(), sets = [];
  const items = (id, j = TWO, over = {}) => placeMenuItems({ ...doc.nodeAt(at(doc, id)).attrs, ...over }, placeLimits(doc, at(doc, id), j), (c) => sets.push(c), () => sets.push("ask"));
  const labels = (list) => list.map((i) => (i === "-" ? "-" : `${i.checked ? "✓" : ""}${i.disabled ? "×" : ""}${i.label}`));
  assert.deepEqual(labels(items("fig-half")), ["✓Automatic", "Top of Page", "Bottom of Page", "Here", "-", "Either Column", "Left Column", "Right Column", "-", "On a Page…"]);
  assert.deepEqual(labels(items("fig-half", TWO, { place: "top", placeCol: "right", placePage: 4 })),
    ["Automatic", "✓Top of Page", "Bottom of Page", "Here", "-", "Either Column", "Left Column", "✓Right Column", "-", "✓Page 4…", "On Any Page"]);
  assert.deepEqual(labels(items("fig-wide")).slice(3), ["×Here", "-", "On a Page…", "-", "×It's wider than a column, so it goes at the top or bottom of a page, across both"]);
  assert.ok(items("fig-land").filter((i) => i !== "-").every((i) => i.disabled));
  items("fig-half")[7].run();
  items("fig-half")[9].run();
  assert.deepEqual(sets, [{ col: "right" }, "ask"]);
});
