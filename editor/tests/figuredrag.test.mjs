// A figure dragged on the typeset pages (figuredrag.js): the places on a page it can go, the one
// under the pointer, and the pages it can go on
import { test } from "node:test";
import assert from "node:assert/strict";
import { schema } from "../src/schema.js";
import { EditorState, NodeSelection, TextSelection } from "prosemirror-state";
import { history, undo } from "prosemirror-history";
import { suggestChanges, suggestChangesKey, transformToSuggestionTransaction } from "@handlewithcare/prosemirror-suggest-changes";
import { spotsOn, spotAt, inBox, pagesFor, placeUnder, gapAt } from "../src/figuredrag.js";
import { gapsOf, hereWhy, hereTr, placeOf } from "../src/figureplace.js";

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

// Here: the places between two blocks

const find = (doc, id) => { let q = null; doc.descendants((n, x) => { if (n.type === N.figure && n.attrs.id === id && !n.marks.length) q = x; return q === null; }); return q; };
const kinds = (doc) => { const out = []; doc.forEach((n) => out.push(n.type === N.figure ? n.attrs.id : n.type === N.paragraph ? n.textContent : n.type.name)); return out; };
const paper = () => N.doc.create(null, [N.title.create(null, t("T")), N.abstract.create(null, p("a")), h("Results"), p("one"),
  N.bullet_list.create(null, [N.list_item.create(null, p("item one")), N.list_item.create(null, p("item two"))]), fig("fig-a"), p("two"),
  N.supplement.create(null, [p("s"), fig("sfig-b"), p("s2")])]);
const state = (doc) => EditorState.create({ doc, plugins: [history(), suggestChanges()] });

test("the pointer by the place between two paragraphs means it: near it inside an outline, further off outside them; in the page's margins, always that end of the page", () => {
  const spots = spotsOn(SIZE, M, null, { height: 200 }), gaps = [{ pos: 1, y: 100, x0: 40, x1: 560 }, { pos: 2, y: 400, x0: 40, x1: 560 }];
  const opts = { body: [50, 740] };
  assert.equal(placeUnder(spots, gaps, 300, 108, opts).pos, 1);
  assert.equal(placeUnder(spots, gaps, 300, 112, opts).where, "top");
  assert.equal(placeUnder(spots, gaps, 300, 435, opts).pos, 2, "outside the outlines");
  assert.equal(placeUnder(spots, gaps, 300, 445, opts).where, "bottom");
  assert.equal(placeUnder(spots, [{ pos: 1, y: 52, x0: 40, x1: 560 }], 300, 48, opts).where, "top", "in the margin");
  assert.equal(placeUnder(spots, gaps, 300, 118, { ...opts, px: 2 }).pos, 1, "the same distance on screen with the page small");
  assert.equal(placeUnder(spots, gaps, 300, 435, { ...opts, allowed: () => false }).where, "bottom", "one it can't have is no wider than it must be");
  assert.equal(placeUnder([], gaps, 300, 401, opts).pos, 2, "a page it can't go to the ends of");
  assert.equal(placeUnder(spots, [{ pos: 1, y: 400, x0: 310, x1: 560 }], 100, 401, opts).where, "bottom", "the other column's");
});

test("the places between two blocks: not above the abstract, nor inside a list; a mark in a list's first item is the list's own", () => {
  const doc = paper(), gaps = gapsOf(doc), at = [];
  doc.forEach((n, x) => at.push(x));
  assert.deepEqual(gaps.slice(0, 6), at.slice(2), "each block after the abstract, to the supplement");
  assert.equal(gaps.length, 6 + 4, "and the supplement's own");
  const set = new Set(gaps), list = at[4];
  assert.equal(gapAt(doc, list, set), list);
  assert.equal(gapAt(doc, list + 2, set), list);
  assert.equal(gapAt(doc, list + 2 + doc.nodeAt(list).child(0).nodeSize, set), null, "its second item's");
  assert.equal(gapAt(doc, at[0], set), null);
});

test("why it can't be Here: the other part of the document, above two columns, wider than a column", () => {
  const doc = paper(), a = find(doc, "fig-a"), b = find(doc, "sfig-b"), gaps = gapsOf(doc);
  assert.equal(hereWhy(doc, a, gaps[1], {}), "");
  assert.match(hereWhy(doc, a, gaps[7], {}), /in the main text/);
  assert.match(hereWhy(doc, b, gaps[1], {}), /in the supplement/);
  assert.equal(hereWhy(doc, b, gaps[9], {}), "");
  const two = { look: { columns: { count: 2, width_mm: 88, from: "introduction", to: "discussion" } }, structure: { front: [["abstract"]], body: [["introduction"], ["discussion"]], back: [["funding"]] } };
  const wide = (w) => N.figure.create({ id: "fig-a", asset: "a1.png", width: w, height: 40 }, N.figcaption.create(null, t("Legend.")));
  const make = (w) => N.doc.create(null, [N.title.create(null, t("T")), h("Abstract"), p("a"), h("Introduction"), p("one"), wide(w), p("two"), h("Funding"), p("three")]);
  for (const [w, body] of [[80, /^$/], [170, /wider than a column/]]) {
    const d = make(w), at = [];
    d.forEach((n, x) => at.push(x));
    assert.match(hereWhy(d, at[5], at[4], two), body, `between two paragraphs of the columns, ${w} mm`);
    assert.match(hereWhy(d, at[5], at[2], two), /Above the two columns/);
    assert.match(hereWhy(d, at[5], at[7], two), body, "before the heading that ends them, still in them");
    assert.equal(hereWhy(d, at[5], at[8], two), "", "after them, one column again");
  }
});

test("dropped between two paragraphs, a figure is typed there and kept Here, in one Undo; what was selected stays so", () => {
  const doc = paper(), pos = find(doc, "fig-a"), gaps = gapsOf(doc);
  let st = state(doc);
  st = st.apply(st.tr.setSelection(NodeSelection.create(doc, pos)));
  const up = st.apply(hereTr(st, pos, gaps[1]));
  assert.deepEqual(kinds(up.doc), ["title", "abstract", "heading", "fig-a", "one", "bullet_list", "two", "supplement"]);
  assert.equal(placeOf(up.selection.node.attrs).where, "here");
  let back = null;
  undo(up, (tr) => { back = up.apply(tr); });
  assert.ok(back.doc.eq(doc));
  const down = st.apply(hereTr(st, pos, gaps[5]));
  assert.deepEqual(kinds(down.doc).slice(-3), ["two", "fig-a", "supplement"]);
  // (where it's typed: only its position)
  for (const to of [pos, pos + doc.nodeAt(pos).nodeSize]) assert.deepEqual(kinds(st.apply(hereTr(st, pos, to)).doc), kinds(doc));
  // (the cursor in its legend goes with it; in the text, it stays in its words)
  const inLegend = st.apply(st.tr.setSelection(TextSelection.create(doc, pos + 5)));
  const m = inLegend.apply(hereTr(inLegend, pos, gaps[1]));
  assert.equal(m.selection.head - find(m.doc, "fig-a"), 5);
  const inText = st.apply(st.tr.setSelection(TextSelection.create(doc, gaps[4] + 2)));
  const k = inText.apply(hereTr(inText, pos, gaps[1]));
  assert.equal(k.selection.$head.parent.textContent, "two");
  assert.equal(k.selection.$head.parentOffset, 1);
  // (a position it had goes)
  const placed = state(doc), t2 = placed.tr.setNodeMarkup(pos, null, { ...doc.nodeAt(pos).attrs, place: "top", placePage: 3, placeCol: "left" });
  const q = placed.apply(t2), r = q.apply(hereTr(q, pos, gaps[1])), a = r.doc.nodeAt(find(r.doc, "fig-a")).attrs;
  assert.deepEqual([a.pin, a.place, a.placePage, a.placeCol], [true, "", null, ""]);
});

test("with Track Changes on, a figure dropped between two paragraphs is a tracked move: the one it was deleted, the one it is inserted, kept Here", () => {
  const doc = paper(), pos = find(doc, "fig-a"), gaps = gapsOf(doc);
  let st = state(doc);
  st = st.apply(st.tr.setMeta(suggestChangesKey, { suggestChangesEnabled: true }));
  st = st.apply(st.tr.setSelection(NodeSelection.create(doc, pos)));
  for (const to of [gaps[1], gaps[5]]) {
    const now = st.apply(transformToSuggestionTransaction(hereTr(st, pos, to), st));
    const seen = [];
    now.doc.forEach((n) => { if (n.type === N.figure) seen.push([n.marks.map((m) => m.type.name).join(), n.attrs.pin]); });
    assert.deepEqual(seen.sort(), [["deletion", false], ["insertion", true]]);
  }
});
