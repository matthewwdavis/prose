// Cross-references whose figure is gone: the placeholder figures of a Word file deleted and the real
// figures put in as new ones (a real draft, 15 Nov 2026). Each reference keeps the number its
// figure had; Check groups the lost ones and Point Them… points them again; deleting a referenced
// figure is asked first
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, NodeSelection } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { computeNumbers, rememberNumbers, resetXrefMemory, standingTarget, xrefLabel, referencedNumbers, xrefMemory } from "../src/numbering.js";
import { lostReferences, repointChoices, repoint, referencedItemsRemoved, figureGuardPlugin, guardKey, ALLOW } from "../src/lostrefs.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { checkDocument } from "../src/check.js";

const N = schema.nodes;
const t = (text) => schema.text(text);
const p = (...nodes) => N.paragraph.create(null, nodes.map((n) => (typeof n === "string" ? t(n) : n)));
const fig = (id, legend = "A legend.") => N.figure.create({ id, asset: "a.pdf", width: 89, height: 50 }, N.figcaption.create(null, t(legend)));
const ref = (target, form = "label") => N.xref.create({ target, form });
const targets = (doc) => { const out = []; doc.descendants((n) => { if (n.type === N.xref) out.push(n.attrs.target); return true; }); return out; };

// As imported: the text refers to the Word file's two placeholder figures
const IMPORTED = () => N.doc.create(null, [
  p("Leaf area spreads (", ref("fig-place1"), "a,b). Lines differ (", ref("fig-place1"), "f–h)."),
  p("Layers fix mutations (", ref("fig-place2"), "a), as before (", ref("fig-place1"), "c)."),
  fig("fig-place1", "Figure full-width page (7 in wide)."), fig("fig-place2", "Figure full width page."),
]);
// Then the placeholders deleted and the real figures put in as new ones
const REPLACED = () => N.doc.create(null, [
  ...IMPORTED().content.content.slice(0, 2),
  fig("fig-real1", "Sunflower Leaf Area Syndrome."), fig("fig-real2", "Leaf-specific responses."), fig("fig-real3", "Seasonal variation."),
]);

test("a reference whose figure is gone stands for the figure that has the number it had", () => {
  resetXrefMemory({});
  rememberNumbers(computeNumbers(IMPORTED()));
  assert.equal(xrefMemory.numbers.get("fig-place2"), "fig:2");
  const doc = REPLACED(), nums = computeNumbers(doc);
  rememberNumbers(nums);   // (after the change: the placeholders' numbers kept)
  assert.equal(standingTarget("fig-place1", nums), "fig-real1");
  assert.equal(standingTarget("fig-place2", nums), "fig-real2");
  assert.equal(standingTarget("fig-real3", nums), "fig-real3");
  assert.equal(xrefLabel("fig-place2", nums), "Fig. 2");
  // Kept with the document, and back when it's opened again
  const pd = docToPandoc(doc, {});
  assert.deepEqual(Object.keys(pd.meta["prose-xref-numbers"].c).sort(), ["fig-place1", "fig-place2"]);
  resetXrefMemory({});
  assert.equal(xrefLabel("fig-place2", nums), "Fig. ??");
  const back = pandocToDoc(pd);
  resetXrefMemory(back.meta["prose-xref-numbers"]);
  assert.equal(xrefLabel("fig-place2", computeNumbers(back.doc)), "Fig. 2");
  assert.deepEqual(referencedNumbers(back.doc), { "fig-place1": "fig:1", "fig-place2": "fig:2" });
  // No figure with that number now: ??
  resetXrefMemory({ "fig-place2": "fig:7" });
  assert.equal(standingTarget("fig-place2", nums), null);
  assert.equal(xrefLabel("fig-place2", nums), "Fig. ??");
});

test("Check: each lost figure's references together, with Point Them…", () => {
  const doc = REPLACED(), nums = computeNumbers(doc);
  const JOURNAL = { name: "Nature", label: "Fig.", look: {}, figure_refs: { main: ["Fig.", "Figs."] } };
  const run = () => checkDocument({ doc, journal: JOURNAL, meta: {}, references: [], nums }).filter((i) => /cross-reference/.test(i.text));
  // Never seen (a draft from before prose kept the numbers): ??
  resetXrefMemory({});
  let out = run();
  assert.deepEqual(out.map((i) => [i.severity, i.text]), [
    ["error", "3 cross-references to something no longer in the document (they show ??)."],
    ["error", "A cross-reference to something no longer in the document (it shows ??)."],
  ]);
  assert.ok(out.every((i) => i.fix && i.fix.key === "repointRefs"));
  // Seen: they show the number they had
  resetXrefMemory({ "fig-place1": "fig:1", "fig-place2": "fig:2" });
  out = run();
  assert.equal(out[0].severity, "warning");
  assert.equal(out[0].text, "3 cross-references to a figure that’s gone: they show Fig. 1, the number it had.");
});

test("Point Them…: each group starts on the figure it stands for, else the next one nothing refers to; one change", () => {
  resetXrefMemory({});
  const state = EditorState.create({ schema, doc: REPLACED() });
  const nums = computeNumbers(state.doc);
  const groups = repointChoices(state.doc, nums, lostReferences(state.doc, nums));
  assert.deepEqual(groups.map((g) => [g.target, g.count, g.pick]), [["fig-place1", 3, "fig-real1"], ["fig-place2", 1, "fig-real2"]]);
  assert.match(groups[0].context, /Leaf area spreads \(\?\?$/);
  assert.deepEqual(groups[0].options.map((o) => o.label), ["Fig. 1", "Fig. 2", "Fig. 3"]);
  assert.equal(groups[0].options[0].legend, "Sunflower Leaf Area Syndrome.");
  const tr = repoint(state, { "fig-place1": "fig-real1", "fig-place2": "fig-real2" });
  const after = state.apply(tr).doc;
  assert.deepEqual(targets(after), ["fig-real1", "fig-real1", "fig-real2", "fig-real1"]);
  assert.equal(lostReferences(after, computeNumbers(after)).length, 0);
  assert.equal(repoint(state, {}), null);
});

test("deleting a referenced figure is held back to ask; Undo, the app's own changes and ALLOW go through", () => {
  const asked = [];
  const state = EditorState.create({ schema, doc: IMPORTED(), plugins: [figureGuardPlugin({ confirm: (tr, gone) => asked.push(gone) })] });
  let pos = null;
  state.doc.forEach((n, off) => { if (n.attrs.id === "fig-place2" && pos === null) pos = off; });
  const del = () => state.tr.setSelection(NodeSelection.create(state.doc, pos)).deleteSelection();
  assert.deepEqual(referencedItemsRemoved(del()), [{ id: "fig-place2", kind: "fig", pos, count: 1 }]);
  // (held back: the state doesn't change)
  assert.equal(state.applyTransaction(del()).state.doc, state.doc);
  assert.equal(state.apply(del().setMeta(guardKey, ALLOW)).doc.childCount, state.doc.childCount - 1);
  assert.equal(state.apply(del().setMeta("addToHistory", false)).doc.childCount, state.doc.childCount - 1);
  // Typing, and a figure nothing refers to, aren't asked about
  assert.deepEqual(referencedItemsRemoved(state.tr.insertText("x", 2)), []);
  const lone = EditorState.create({ schema, doc: N.doc.create(null, [p("Text."), fig("fig-lone")]) });
  assert.deepEqual(referencedItemsRemoved(lone.tr.delete(lone.doc.child(0).nodeSize, lone.doc.content.size)), []);
  // The Supplementary Information moved to a file of its own: its figures are there, linked (not asked)
  const supp = EditorState.create({ schema, doc: N.doc.create(null, [p("As shown (", ref("sfig-own1"), ")."), N.supplement.create(null, [fig("sfig-own1")])]) });
  let at = null; supp.doc.forEach((n, off) => { if (n.type === N.supplement) at = { n, off }; });
  const own = supp.tr.replaceWith(at.off, at.off + at.n.nodeSize, N.supplement_link.create({ file: "x.prose", items: [{ id: "sfig-own1", kind: "sfig", number: 1 }] }));
  assert.deepEqual(referencedItemsRemoved(own), []);
  assert.equal(referencedItemsRemoved(supp.tr.delete(at.off, at.off + at.n.nodeSize)).length, 1);
  return new Promise((resolve) => setTimeout(() => { assert.equal(asked.length, 1); assert.equal(asked[0][0].id, "fig-place2"); resolve(); }, 10));
});
