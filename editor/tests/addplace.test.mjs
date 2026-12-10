// Figures being added (addplace.js): their place held while they're read in, mapped through typing
// elsewhere; every figure of one add placed in one transaction (one ⌘Z), in order, the last one's
// legend prompt selected; nothing placed, nothing changed (9 Dec 2026: progress for adding figures)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { undo, history } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { addAnchorPlugin, holdPlace, heldPlace, letGo, placeFiguresTr, figuresByIds, addedText } from "../src/addplace.js";
import { FIGURE_PLACEHOLDER } from "../src/commands.js";

const N = schema.nodes;
const p = (text) => N.paragraph.create(null, text ? schema.text(text) : null);

// A stand-in for the editor's view: dispatch applies to its state
function viewOf(doc) {
  const view = { state: EditorState.create({ schema, doc, plugins: [history(), addAnchorPlugin()] }) };
  view.dispatch = (tr) => { view.state = view.state.apply(tr); };
  return view;
}
const info = (asset, extra = {}) => ({ asset, width: 80, height: 40, crop_top: 1, crop_bottom: 2, original: `/f/${asset}`, ...extra });
const figures = (doc) => { const out = []; doc.descendants((n) => { if (n.type === N.figure) out.push(n.attrs); return !n.isTextblock; }); return out; };
const texts = (doc) => { const out = []; doc.descendants((n) => { if (n.type === N.paragraph) out.push(n.textContent); return n.type !== N.figure; }); return out; };

test("the place held while the files are read: typing before it moves it on, the figure lands after its paragraph", () => {
  const view = viewOf(N.doc.create(null, [N.title.create(null, schema.text("T")), p("One."), p("Two.")]));
  const two = view.state.doc.content.size - 3;   // (inside "Two.")
  const id = holdPlace(view, two);
  // (typing in the first paragraph meanwhile)
  view.dispatch(view.state.tr.insertText("More words. ", 4));
  const at = heldPlace(view.state, id);
  assert.equal(at, two + "More words. ".length);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 4)));   // (the cursor elsewhere now)
  const res = placeFiguresTr(view.state, at, [info("a.pdf")]);
  view.dispatch(res.tr);
  assert.deepEqual(texts(view.state.doc), ["More words. One.", "Two."]);
  const top = []; view.state.doc.forEach((n) => top.push(n.type.name));
  assert.deepEqual(top, ["title", "paragraph", "paragraph", "figure"]);   // (after "Two.", where the add began)
  // (its legend prompt selected, as a single Insert ▸ Figure leaves it)
  const sel = view.state.selection;
  assert.equal(view.state.doc.textBetween(sel.from, sel.to), FIGURE_PLACEHOLDER);
  letGo(view, id);
  assert.equal(heldPlace(view.state, id), null);
});

test("several files and pages in one transaction, in order: one undo takes them all out", () => {
  const view = viewOf(N.doc.create(null, [N.title.create(null, schema.text("T")), p("One."), p("")]));
  const before = view.state.doc;
  const empty = view.state.doc.content.size - 1;
  const res = placeFiguresTr(view.state, empty, [info("a.pdf", { page: 1 }), info("m.pdf", { page: 2, pageId: "pg_two", sourceSig: "abc" }), info("c.png")]);
  assert.equal(res.ids.length, 3);
  view.dispatch(res.tr);
  const figs = figures(view.state.doc);
  assert.deepEqual(figs.map((f) => [f.asset, f.page, f.pageId]), [["a.pdf", 1, ""], ["m.pdf", 2, "pg_two"], ["c.png", 1, ""]]);
  assert.deepEqual(figs.map((f) => f.id), res.ids);
  assert.equal(figs[1].sourceSig, "abc");
  assert.equal(figs[0].cropTop, 1);
  assert.deepEqual(texts(view.state.doc), ["One."]);   // (the empty paragraph taken by the first figure)
  assert.equal(figuresByIds(view.state.doc, res.ids).length, 3);
  undo(view.state, view.dispatch);
  assert.ok(view.state.doc.eq(before));
});

test("nothing to place: no transaction; what the status bar says when it's done", () => {
  const view = viewOf(N.doc.create(null, [N.title.create(null, schema.text("T")), p("One.")]));
  assert.equal(placeFiguresTr(view.state, 3, []), null);
  assert.equal(addedText(["main_figures.mff"]), "Added main_figures.mff");
  assert.equal(addedText(["a.png", "a.png"]), "Added a.png");
  assert.equal(addedText(["a.png", "b.pdf", "c.mff"]), "Added 3 figure files");
});

test("the place held through a deletion around it, then placed at the nearest place", () => {
  const view = viewOf(N.doc.create(null, [N.title.create(null, schema.text("T")), p("One."), p("Two."), p("Three.")]));
  const inTwo = 10;
  const id = holdPlace(view, inTwo);
  // (the paragraph it was in deleted meanwhile)
  const $a = view.state.doc.resolve(inTwo);
  view.dispatch(view.state.tr.delete($a.before(), $a.after()));
  const res = placeFiguresTr(view.state, heldPlace(view.state, id), [info("a.pdf")]);
  view.dispatch(res.tr);
  assert.equal(figures(view.state.doc).length, 1);
  assert.deepEqual(texts(view.state.doc), ["One.", "Three."]);
});
