// Clicking a page in Typeset Pages (pagejump.js): the place on the pages (render.py page_spot) found
// in the text as it is now, through the changes made since the pages were typeset; a figure selected
// whole; scrolled near the top, clear of the Find bar; a figure moved to another page is on that page
// (pages.js pageAt); and each table tells the pages where it is, as a figure does (pandoc.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { docToPandoc } from "../src/pandoc.js";
import { pagesPlugin, pagesKey, pageAt, startPos } from "../src/pages.js";
import { pageMap, addChange, placeNow, spotTarget, targetAt, nearTopDelta, jumpFlashPlugin, jumpKey } from "../src/pagejump.js";

const N = schema.nodes;
const p = (text) => N.paragraph.create(null, schema.text(text));
const fig = (id) => N.figure.create({ id, asset: "x.pdf", width: 80, height: 60 }, [N.figcaption.create(null, schema.text("Legend."))]);
const cell = (t) => N.table_cell.create(null, [p(t)]);
const table = (id) => N.table_figure.create({ id }, [N.table_caption.create(null, schema.text("Caption.")),
  N.table.create(null, [N.table_row.create(null, [cell("a"), cell("b")])])]);
const DOC = () => N.doc.create(null, [N.title.create(null, schema.text("T")), p("Alpha beta gamma delta."), fig("fig-a"), p("Second paragraph here."), table("tbl-a")]);

// The pages' render of a document: each block's characters' positions, as pandoc.js sends them
function rendered(doc) {
  const { blocks } = docToPandoc(doc, {}, { markers: true });
  return { blocks, positions: new Map(blocks.map((b) => [b.id, b.positions])) };
}
const blockOf = (blocks, text) => blocks.find((b) => b.text.startsWith(text));

test("a line on the pages is found in the text, through the typing done since", () => {
  const doc = DOC();
  const { blocks, positions } = rendered(doc);
  const second = blockOf(blocks, "Second");
  const map = pageMap(1, positions);
  // (the spot: "paragraph here", in the second paragraph)
  const spot = { id: second.id, offset: 7, end: 21, kind: "text" };
  let t = spotTarget(doc, map, spot);
  assert.equal(doc.textBetween(t.from, t.to), "paragraph here");
  assert.equal(t.whole, false);
  // Words typed before it since the pages were typeset: the same words found
  let state = EditorState.create({ doc });
  const tr = state.tr.insertText("New words. ", blockOf(blocks, "Alpha").id + 1);
  addChange(map, tr.mapping);
  state = state.apply(tr);
  t = spotTarget(state.doc, map, spot);
  assert.equal(state.doc.textBetween(t.from, t.to), "paragraph here");
});

test("a figure or table on the pages is selected whole; a page's top before a block goes into it", () => {
  const doc = DOC();
  const { blocks, positions } = rendered(doc);
  const map = pageMap(1, positions);
  const figAt = blocks.find((b) => doc.nodeAt(b.id)?.type === N.figure).id;
  const t = spotTarget(doc, map, { id: figAt, offset: 0, kind: "float" });
  assert.deepEqual(t, { from: figAt, to: figAt + doc.nodeAt(figAt).nodeSize, whole: true });
  const tblAt = blocks.find((b) => doc.nodeAt(b.id)?.type === N.table_figure).id;
  assert.equal(spotTarget(doc, map, { id: tblAt, offset: 0, kind: "float" }).whole, true);
  // (a paragraph's start: its first character)
  const second = blockOf(blocks, "Second").id;
  assert.deepEqual(targetAt(doc, second), { from: second + 1, to: second + 1, whole: false });
  assert.equal(spotTarget(doc, map, null), null);
  assert.equal(placeNow(map, null), null);
});

test("scrolled so it sits near the top of the window, below the Find bar when that's open", () => {
  const view = { top: 100, bottom: 900 };
  assert.equal(nearTopDelta(700, view), 560);
  assert.equal(nearTopDelta(700, view, { top: 100, bottom: 160 }), 500);
  assert.equal(nearTopDelta(50, view), -90);
  assert.equal(nearTopDelta(700, view, { top: 0, bottom: 0 }), 560);   // (a bar above the window: as without one)
});

test("a figure moved to another page is on that page; its page's top can be it", () => {
  const doc = DOC();
  let state = EditorState.create({ doc, plugins: [pagesPlugin(() => {})] });
  let figAt = null;
  doc.forEach((n, pos) => { if (n.type === N.figure) figAt = pos; });
  const second = figAt + doc.nodeAt(figAt).nodeSize;
  state = state.apply(state.tr.setMeta(pagesKey, { starts: [{ page: 1, pos: 0 }, { page: 2, pos: second + 3, float: figAt }], floats: [{ page: 2, pos: figAt }] }));
  assert.equal(pageAt(state, figAt + 2), 2, "in the figure's legend: the page it prints on");
  assert.equal(pageAt(state, figAt - 2), 1);
  assert.equal(pageAt(state, second + 1), 1, "the text after it, until its page starts");
  assert.equal(pageAt(state, second + 5), 2);
  // (they move with the text)
  state = state.apply(state.tr.insertText("More. ", 4));   // (in the first paragraph)
  const st = pagesKey.getState(state);
  assert.equal(st.starts[1].float, figAt + 6);
  assert.equal(st.floats[0].pos, figAt + 6);
  assert.equal(pageAt(state, figAt + 8), 2);
});

test("what was jumped to is lit up, and goes out", () => {
  const doc = DOC();
  let state = EditorState.create({ doc, plugins: [jumpFlashPlugin()] });
  state = state.apply(state.tr.setMeta(jumpKey, { from: 4, to: 9, whole: false }));
  assert.equal(jumpKey.getState(state).find().length, 1);
  state = state.apply(state.tr.setMeta(jumpKey, { clear: true }));
  assert.equal(jumpKey.getState(state).find().length, 0);
});

test("for the pages, each table carries its place in the document, as figures do", () => {
  const doc = DOC();
  const out = docToPandoc(doc, {}, { markers: true });
  const div = out.pandoc.blocks.find((b) => b.t === "Div" && b.c[0][0] === "tbl-a");
  const pos = Number(Object.fromEntries(div.c[0][2])["float-pos"]);
  assert.equal(doc.nodeAt(pos).type, N.table_figure);
  const plain = docToPandoc(doc, {}).blocks.find((b) => b.t === "Div" && b.c[0][0] === "tbl-a");
  assert.equal(Object.fromEntries(plain.c[0][2])["float-pos"], undefined, "only for the pages");
});

// Where a render says a page or its second column starts, in the text (pages.js startPos)
test("a second column on the first page starts where it was printed, not at the document's top", () => {
  const positions = new Map([[40, Array.from({ length: 30 }, (_, i) => 41 + i)]]);
  const at = (s) => startPos(s, positions, []);
  assert.equal(at({ page: 1, id: null, offset: 0 }), 0, "the first page itself: the top");
  assert.equal(at({ page: 1, id: 40, offset: 12 }), 53, "a line inside a paragraph");
  assert.equal(at({ page: 1, id: 90, offset: 0 }), 90, "a block's start");
  assert.equal(at({ page: 3, id: 40, offset: 99 }), 70, "past the text's end: its end");
  assert.equal(at({ page: 2, id: null, offset: 0 }), null, "not known: no mark");
});
