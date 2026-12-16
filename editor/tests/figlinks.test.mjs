// Figure references link themselves (fix plan W5, item 9): on open, when figures come or go, after
// a paste's pictures arrive, on Enter or a click away after a typed reference; references to deleted
// Word placeholders pointed at the figure they plainly were. The fixture copies the structure of
// a real draft (Nature, 5 figures; 7 references to two deleted placeholders, no numbers
// remembered; plain "Fig. 3/4/5d" made text at import; Extended Data mentions the document doesn't
// hold; "Fig. c, g" written without its number), not its text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { history, undo } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { computeNumbers, resetXrefMemory, rememberNumbers, xrefMemory } from "../src/numbering.js";
import { contextFor, linkPass } from "../src/figrefs.js";
import { tidyReferences, inferLost, lostReferences, repointChoices, scoreItems, legendPanels, unlinkRefs, describeTidy } from "../src/lostrefs.js";
import { followRenamed } from "../src/supplement.js";

const N = schema.nodes;
const NATURE = { label: "Fig.", look: {}, figure_refs: { main: ["Fig.", "Figs."], panels: { case: "lower", style: null },
  supp: { one: ["Supplementary Fig. ", ""], many: ["Supplementary Figs. ", ""], s: false } } };
const t = (x) => schema.text(x);
const p = (...parts) => N.paragraph.create(null, parts.map((x) => (typeof x === "string" ? t(x) : x)));
const ref = (target, form = "label") => N.xref.create({ target, form });
const fig = (id, legend) => N.figure.create({ id, asset: "a.pdf", width: 89, height: 50 }, N.figcaption.create(null, t(legend)));
const docOf = (...blocks) => N.doc.create(null, [N.title.create(null, t("Leaf area")), ...blocks]);
// A block read back: text, and each cross-reference as [target form]
const read = (node) => { let s = ""; node.forEach((c) => { s += c.isText ? c.text : c.type === N.xref ? `[${c.attrs.target} ${c.attrs.form}]` : "?"; }); return s; };
const paras = (doc) => { const out = []; doc.forEach((n) => { if (n.type === N.paragraph) out.push(read(n)); }); return out; };

// The draft, in small: fig-ph1 and fig-ph2 are the deleted placeholders (Fig. 1's and Fig. 2's)
const DRAFT = () => docOf(
  p("Leaves were curled (", ref("fig-one"), "a,b), shoots died (", ref("fig-one"), "b)."),
  p("Aphids were blamed (", ref("fig-ph1"), "a), but the seed lot is shared (", ref("fig-one"), "c,d)."),
  fig("fig-one", "Leaf curl in birch. a, Map. b, Losses. c, Plots. d, Seedlings. e, Sites. f, Type I. g, Bark. h, Buds."),
  p("All sites are alike (", ref("fig-ph1"), "e). Two types (", ref("fig-ph1"), "f–h, Extended Data Fig. 1b) differ (", ref("fig-one"), "f–h)."),
  p("Leaves curl early (", ref("fig-two"), "a), as buds show (", ref("fig-two"), "b–f)."),
  p("Five plants lost their buds (", ref("fig-ph2"), "g), sharing no symptoms (", ref("fig-ph2"), "h, Supplementary Data 2)."),
  p("Symptoms mixed (", ref("fig-two"), "i,j)."),
  fig("fig-two", "Leaf curl over time. a, Leaves. b, Leaf. c, Counts. d, Proportions. e, Tree. f, Colour. g, Bud loss. h, Shared. i, Early. j, Late."),
  p("Counts find them (Fig. 3a), as leaf area shows (Fig. 3c, Extended Data Fig. 3a)."),
  fig("fig-three", "Leaves. a, Counts. b, Leaf area. c, Size. d, Plot 3. e, Plot 1. f, Summary."),
  p("Leaves were scored (Fig. 4a,b). They were paired (Fig. 4c–j), then assigned (Fig. c, g), and marked (Fig. 4e,i)."),
  fig("fig-four", "Plots. a, Counts. b, Markers. c, Pairs. d, Top. e, Base. f, All. g, Pairs. h, Top. i, Base. j, All."),
  p("Buds open early (Fig. 5d, Supplementary Data 9), as another paper's Fig. 2 of Smith et al. showed."),
  fig("fig-five", "Season. a, PCA. b, Tree. c, Spread. d, Buds. e, Shape. f, Over time."),
);

test("a draft, no numbers remembered: the placeholders' references point at Fig. 1 and Fig. 2; plain Fig. 3/4/5 and Fig. c, g linked; nothing else touched", () => {
  resetXrefMemory({});
  const state = EditorState.create({ schema, doc: DRAFT() });
  const ctx = contextFor(state.doc, NATURE);
  // (the legends' panels read; the placeholders scored: their own figure well ahead)
  assert.ok("abcdefgh".split("").every((l) => legendPanels(state.doc.child(3)).has(l)));
  const nums0 = computeNumbers(state.doc);
  const groups = lostReferences(state.doc, nums0);
  assert.deepEqual(groups.map((g) => [g.target, g.count]), [["fig-ph1", 3], ["fig-ph2", 2]]);
  const s1 = scoreItems(state.doc, nums0, groups[0]), s2 = scoreItems(state.doc, nums0, groups[1]);
  assert.equal(s1[0].id, "fig-one");
  assert.equal(s2[0].id, "fig-two");
  assert.ok(s1[0].score - s1[1].score > 0.5 && s2[0].score - s2[1].score > 0.5);
  // (Point Them… starts on the same figures; the old way would have offered Fig. 3 and Fig. 4,
  // the next ones nothing referred to)
  assert.deepEqual(repointChoices(state.doc, nums0, groups).map((g) => g.pick), ["fig-one", "fig-two"]);

  const res = tidyReferences(state, ctx);
  const doc = state.apply(res.tr).doc;
  const nums = computeNumbers(doc);
  assert.equal(lostReferences(doc, nums).length, 0);   // (no ??)
  assert.deepEqual(res.settled.map((s) => [s.target, s.to, s.count, s.remembered]), [["fig-ph1", "fig-one", 3, false], ["fig-ph2", "fig-two", 2, false]]);
  assert.equal(res.linked, 6);
  assert.equal(res.bare, 1);
  assert.equal(describeTidy(res, nums), "7 figure mentions linked to their figures; 5 references to deleted figures pointed at Fig. 1 and Fig. 2");
  const out = paras(doc);
  assert.equal(out[1], "Aphids were blamed ([fig-one label]a), but the seed lot is shared ([fig-one label]c,d).");
  assert.equal(out[2], "All sites are alike ([fig-one label]e). Two types ([fig-one label]f–h, Extended Data Fig. 1b) differ ([fig-one label]f–h).");
  assert.equal(out[4], "Five plants lost their buds ([fig-two label]g), sharing no symptoms ([fig-two label]h, Supplementary Data 2).");
  assert.equal(out[6], "Counts find them ([fig-three label]a), as leaf area shows ([fig-three label]c, Extended Data Fig. 3a).");
  assert.equal(out[7], "Leaves were scored ([fig-four label]a,b). They were paired ([fig-four label]c–j), then assigned ([fig-four label]c,g), and marked ([fig-four label]e,i).");
  // (another paper's figure, and Supplementary Data, left as they were)
  assert.equal(out[8], "Buds open early ([fig-five label]d, Supplementary Data 9), as another paper's Fig. 2 of Smith et al. showed.");
  // Opened again: nothing more to do
  assert.equal(tidyReferences(EditorState.create({ schema, doc }), contextFor(doc, NATURE)), null);
});

test("a remembered number is made the reference's target for good; a group with no clear fit stays ?? for Point Them…", () => {
  // Remembered: the placeholder was Fig. 2 when last seen
  resetXrefMemory({ "fig-gone": "fig:2" });
  let state = EditorState.create({ schema, doc: docOf(p("See (", ref("fig-gone"), ")."), fig("fig-a", "A."), fig("fig-b", "B.")) });
  let inf = inferLost(state.doc, computeNumbers(state.doc));
  assert.deepEqual(inf.choices, { "fig-gone": "fig-b" });
  assert.equal(inf.settled[0].remembered, true);
  // Nothing remembered, nothing to go by (no other references, legends without panels): left alone
  resetXrefMemory({});
  state = EditorState.create({ schema, doc: docOf(p("See (", ref("fig-gone"), ")."), fig("fig-a", "A."), fig("fig-b", "B.")) });
  inf = inferLost(state.doc, computeNumbers(state.doc));
  assert.deepEqual(inf.choices, {});
  const groups = repointChoices(state.doc, computeNumbers(state.doc), lostReferences(state.doc, computeNumbers(state.doc)));
  assert.equal(groups[0].pick, "fig-a");   // (the best guess, a tie: the first)
  // Between Fig. 1's and Fig. 3's references, with Fig. 2 cited nowhere: Fig. 2
  state = EditorState.create({ schema, doc: docOf(p("A (", ref("fig-a"), "). B (", ref("fig-gone"), "). C (", ref("fig-c"), ")."),
    fig("fig-a", "A."), fig("fig-b", "B."), fig("fig-c", "C.")) });
  inf = inferLost(state.doc, computeNumbers(state.doc));
  assert.deepEqual(inf.choices, { "fig-gone": "fig-b" });
  // A panel letter its legend doesn't have counts against a figure
  state = EditorState.create({ schema, doc: docOf(p("A (", ref("fig-a"), "a). B (", ref("fig-gone"), "f). C (", ref("fig-a"), "b)."),
    fig("fig-a", "A. a, One. b, Two."), fig("fig-b", "B. a, One. b, Two. c, x. d, y. e, z. f, w.")) });
  const g = lostReferences(state.doc, computeNumbers(state.doc))[0];
  const sc = scoreItems(state.doc, computeNumbers(state.doc), g);
  assert.ok(sc.find((x) => x.id === "fig-a").score < 1.5);
});

test("the link pass: plain Fig. 3 linked once Figure 3 is placed, one undo step; a figure that isn't there, another paper's, and the forms are left", () => {
  resetXrefMemory({});
  const base = [p("Trees (Figure 1) and depth (Fig. 3a), not Figure 9, nor Fig. 2 of Smith et al., nor Supplementary Fig. 4."), fig("fig-a", "A."), fig("fig-b", "B.")];
  let state = EditorState.create({ schema, doc: docOf(...base), plugins: [history()] });
  // Figures 1 and 2 placed: "Figure 1" linked; the rest not in Nature's form, but the link pass leaves the form alone
  let res = linkPass(state, contextFor(state.doc, NATURE));
  assert.equal(res.linked, 1);
  state = state.apply(res.tr);
  assert.equal(paras(state.doc)[0], "Trees ([fig-a label]) and depth (Fig. 3a), not Figure 9, nor Fig. 2 of Smith et al., nor Supplementary Fig. 4.");
  // Insert ▸ Figure: Figure 3, and its mention linked
  state = state.apply(state.tr.insert(state.doc.content.size, fig("fig-c", "C.")));
  res = linkPass(state, contextFor(state.doc, NATURE));
  assert.equal(res.linked, 1);
  const linked = state.apply(res.tr);
  assert.equal(paras(linked.doc)[0], "Trees ([fig-a label]) and depth ([fig-c label]a), not Figure 9, nor Fig. 2 of Smith et al., nor Supplementary Fig. 4.");
  assert.equal(linkPass(linked, contextFor(linked.doc, NATURE)), null);
  // One undo step takes it back
  let back = null;
  undo(linked, (tr) => { back = linked.apply(tr); });
  assert.equal(paras(back.doc)[0], paras(state.doc)[0]);
  // Several figures, the first not placed: the placed one linked, the rest as it was
  const two = EditorState.create({ schema, doc: docOf(p("As (Figs. 9 and 2) show."), fig("fig-a", "A."), fig("fig-b", "B.")) });
  assert.equal(paras(two.apply(linkPass(two, contextFor(two.doc, NATURE)).tr).doc)[0], "As (Figs. 9 and [fig-b number]) show.");
});

test("a pasted picture's placeholder renamed when its picture arrives: its references follow; one that couldn't be had leaves text", () => {
  resetXrefMemory({});
  const doc = docOf(p("See (", ref("paste-abc"), ") and (", ref("paste-def"), ")."), fig("paste-abc", "One."), fig("paste-def", "Two."));
  const state = EditorState.create({ schema, doc });
  const nums = computeNumbers(doc);
  const tr = state.tr;
  followRenamed(tr, new Map([["paste-abc", "fig-real1"]]));
  unlinkRefs(tr, ["paste-def"], nums);
  assert.equal(read(tr.doc.child(1)), "See ([fig-real1 label]) and (Fig. 2).");
});

test("numbers remembered after the open pass: the settled targets are the figures' own", () => {
  resetXrefMemory({});
  const state = EditorState.create({ schema, doc: DRAFT() });
  const doc = state.apply(tidyReferences(state, contextFor(state.doc, NATURE)).tr).doc;
  rememberNumbers(computeNumbers(doc));
  assert.equal(xrefMemory.numbers.get("fig-one"), "fig:1");
  assert.equal(xrefMemory.numbers.has("fig-ph1"), false);
});
