// Legends in the journal's way: panel letters recognised only where a panel's description starts,
// in order from a/A or bold already (not "A total of", "a priori", "B cells", "A. thaliana"); restyled
// for Nature, Cell, Science, PNAS, OUP; Nature ↔ Cell and back to the same document; as you type with
// Backspace putting back what was typed; the title (first sentence) marked for the filter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { legendParts, legendTitleEnd, planLegends, fixLegends, legendsPlugin, undoLegend, describeLegends, panelExample, legendEnd, setLegendStyle } from "../src/legends.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";

const N = schema.nodes, M = schema.marks;
const t = (text, ...marks) => schema.text(text, marks.map((m) => M[m].create()));
const cap = (...parts) => N.figcaption.create(null, parts.map((p) => (typeof p === "string" ? t(p) : t(p[0], ...p.slice(1)))));
const fig = (c, id = "fig-a") => N.figure.create({ id, asset: "a.png", width: 80, height: 40 }, c);
const doc = (...blocks) => N.doc.create(null, blocks.length ? blocks : [N.paragraph.create()]);

const NATURE = { sep: " |", title: { bold: true, line: false }, panels: { open: "", close: ",", bold: "letter", italic: false, case: "lower" }, scale: 0.8 };
const CELL = { sep: ".", title: { bold: true, line: true }, panels: { open: "(", close: ")", bold: "all", italic: false, case: "upper" }, scale: 0.9 };
const SCIENCE = { sep: ".", title: { bold: true, line: false }, panels: { open: "(", close: ")", bold: "letter", italic: false, case: "upper" }, scale: 0.9 };
const PNAS = { sep: ".", title: { bold: false, line: false }, panels: { open: "(", close: ")", bold: null, italic: true, case: "upper" }, scale: 0.75 };
const OUP = { sep: ".", title: { bold: false, line: false }, panels: { open: "", close: ")", bold: null, italic: false, case: "lower" }, scale: 0.8 };
const SPRINGER = { sep: "", title: { bold: false, line: false }, panels: { open: "", close: "", bold: "letter", italic: false, case: "upper" }, scale: 0.8 };

// A legend's runs: [text, "strong+em"]
const runs = (node) => { const out = []; node.forEach((n) => out.push([n.text, n.marks.map((m) => m.type.name).sort().join("+")])); return out; };
const tokens = (c) => { const p = legendParts(c); return p.tokens.map((x) => p.s.slice(x.start, x.end)); };
const restyle = (d, spec) => { const s = EditorState.create({ doc: d }); const tr = fixLegends(s, spec); return tr ? s.apply(tr).doc : d; };

test("panel letters: found where a panel's description starts, in order from a/A", () => {
  assert.deepEqual(tokens(cap("Growth of trees. ", ["a", "strong"], ", Height. ", ["b", "strong"], ", Width.")), ["a,", "b,"]);
  assert.deepEqual(tokens(cap("Growth of trees. (A) Height over time. (B) Width; (C) depth.")), ["(A)", "(B)", "(C)"]);
  assert.deepEqual(tokens(cap("(A–C) Trees in spring. (D and E) Leaves.")), ["(A–C)", "(D and E)"]);
  assert.deepEqual(tokens(cap("Overview. a, b, Map of sites. c, Counts.")), ["a, b,", "c,"]);
  assert.deepEqual(tokens(cap("Design. a) Workflow. b) Time course.")), ["a)", "b)"]);
  assert.deepEqual(tokens(cap("Sites. ", ["A", "strong"], " Map of the sites. ", ["B", "strong"], " Counts.")), ["A", "B"], "a bare letter, bold");
  assert.deepEqual(tokens(cap("Sites. ", ["a", "strong"], ", Map of the sites.")), ["a,"], "one letter, bold already");
});

test("not panel letters: “A total of”, “a priori”, “B cells”, “A. thaliana”, out of order, mid-sentence", () => {
  assert.deepEqual(tokens(cap("A total of 50 mice were used. B cells were sorted.")), []);
  assert.deepEqual(tokens(cap("Seedlings. a priori we expected growth.")), []);
  assert.deepEqual(tokens(cap("Leaves of A. thaliana. B. napus is shown too.")), []);
  assert.deepEqual(tokens(cap("Growth. (B) Height. (C) Width.")), [], "not from a/A");
  assert.deepEqual(tokens(cap("Growth as in (A) and (B) of the last figure.")), [], "not where a description starts");
  assert.deepEqual(tokens(cap("Growth. (A) Height.")), [], "a lone letter that isn't bold: perhaps a sentence");
  // (nothing to restyle in any of them)
  for (const c of [cap("A total of 50 mice were used. B cells were sorted."), cap("Seedlings. a priori we expected growth.")]) {
    assert.equal(planLegends(doc(fig(c)), NATURE).length, 0);
  }
});

test("the title: the legend's first sentence, not ended by an abbreviation or an initial", () => {
  const title = (c) => c.textContent.slice(0, legendTitleEnd(c));
  assert.equal(title(cap("Growth of trees. ", ["a", "strong"], ", Height.")), "Growth of trees.");
  assert.equal(title(cap("Growth of trees. a, Height. b, Width.")), "Growth of trees.");
  assert.equal(title(cap("Leaves of A. thaliana and P. vera, e.g. in spring. (A) Height. (B) Width.")), "Leaves of A. thaliana and P. vera, e.g. in spring.");
  assert.equal(title(cap("(A) Height. (B) Width.")), "", "starts with a panel: no title");
  assert.equal(title(cap("Only a title.")), "Only a title.");
});

test("restyled in each journal's way: Nature, Cell, Science, PNAS, OUP, Springer", () => {
  const d = doc(fig(cap("Growth of trees. (A) Height. (B–D) Width. (E and F) Depth.")));
  assert.deepEqual(runs(restyle(d, NATURE).firstChild.firstChild), [["Growth of trees. ", ""], ["a", "strong"], [", Height. ", ""], ["b", "strong"], ["–", ""], ["d", "strong"],
    [", Width. ", ""], ["e", "strong"], [",", ""], ["f", "strong"], [", Depth.", ""]]);
  assert.equal(restyle(d, CELL).firstChild.firstChild.textContent, "Growth of trees. (A) Height. (B–D) Width. (E and F) Depth.");
  assert.deepEqual(runs(restyle(d, CELL).firstChild.firstChild)[1], ["(A)", "strong"]);
  assert.deepEqual(runs(restyle(d, SCIENCE).firstChild.firstChild).slice(0, 3), [["Growth of trees. (", ""], ["A", "strong"], [") Height. (", ""]]);
  assert.deepEqual(runs(restyle(d, PNAS).firstChild.firstChild).slice(1, 3), [["A", "em"], [") Height. (", ""]]);
  assert.equal(restyle(d, OUP).firstChild.firstChild.textContent, "Growth of trees. a) Height. b–d) Width. e and f) Depth.");
  assert.equal(restyle(d, SPRINGER).firstChild.firstChild.textContent, "Growth of trees. A Height. B–D Width. E and F Depth.");
  assert.equal(panelExample(NATURE), "a,");
  assert.equal(panelExample(CELL), "(A)");
  assert.equal(describeLegends(planLegends(d, NATURE)), "3 panel letters in 1 legend");
});

test("Nature → Cell → Nature: the same document again; already in the journal's way: nothing to do", () => {
  const nature = doc(fig(cap("Growth of trees. ", ["a", "strong"], ", Height of ", ["Helianthus", "em"], ". ", ["b", "strong"], "–", ["c", "strong"], ", Width; ", ["d", "strong"], ", depth.")),
    N.paragraph.create(null, [t("A total of 5 trees. B cells too.")]));
  assert.equal(planLegends(nature, NATURE).length, 0);
  const cell = restyle(nature, CELL);
  assert.equal(cell.firstChild.firstChild.textContent, "Growth of trees. (A) Height of Helianthus. (B–C) Width; (D) depth.");
  assert.equal(cell.child(1).textContent, "A total of 5 trees. B cells too.", "paragraphs outside legends untouched");
  assert.ok(cell.firstChild.firstChild.textContent.includes("Helianthus") && runs(cell.firstChild.firstChild).some(([x, m]) => x === "Helianthus" && m === "em"), "other marks kept");
  const back = restyle(cell, NATURE);
  assert.ok(back.eq(nature), "back to Nature's exactly");
});

test("as you type: the legend restyled once a second letter shows it has panels; Backspace puts back what was typed", async () => {
  let state = EditorState.create({ schema, doc: doc(fig(cap("x"))), plugins: [history(), legendsPlugin({ on: () => true, spec: () => NATURE })] });
  state = state.apply(state.tr.delete(2, 3));
  const view = { get state() { return state; }, dispatch(tr) { state = state.apply(tr); } };
  const plugin = state.plugins.find((pl) => pl.props.handleTextInput);
  const type = async (text) => {
    for (const ch of text) {
      const { from, to } = state.selection;
      if (!plugin.props.handleTextInput(view, from, to, ch)) view.dispatch(state.tr.insertText(ch, from, to));
      await Promise.resolve();
    }
  };
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2)));
  await type("Growth of trees. (A) Height. (B)");
  const legend = () => state.doc.firstChild.firstChild;
  assert.equal(legend().textContent, "Growth of trees. a, Height. b,");
  assert.ok(runs(legend()).some(([x, m]) => x === "b" && m === "strong"));
  assert.ok(undoLegend(state, view.dispatch.bind(view)), "Backspace straight after");
  assert.equal(legend().textContent, "Growth of trees. (A) Height. (B)", "as typed");
  assert.equal(undoLegend(state, view.dispatch.bind(view)), false, "only once");
});

test("as you type for Cell: the text after a bold (A) isn't bold", async () => {
  let state = EditorState.create({ schema, doc: doc(fig(cap("x"))), plugins: [history(), legendsPlugin({ on: () => true, spec: () => CELL })] });
  state = state.apply(state.tr.delete(2, 3));
  const view = { get state() { return state; }, dispatch(tr) { state = state.apply(tr); } };
  const plugin = state.plugins.find((pl) => pl.props.handleTextInput);
  const type = async (text) => {
    for (const ch of text) {
      const { from, to } = state.selection;
      if (!plugin.props.handleTextInput(view, from, to, ch)) view.dispatch(state.tr.insertText(ch, from, to).setStoredMarks(state.storedMarks));
      await Promise.resolve();
    }
  };
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 2)));
  await type("Growth. (a) Height. (b) Width.");
  assert.deepEqual(runs(state.doc.firstChild.firstChild), [["Growth. ", ""], ["(A)", "strong"], [" Height. ", ""], ["(B)", "strong"], [" Width.", ""]]);
});

test("the title marked for the filter (Span.prose-legend-title), and read back as one run of text", () => {
  const d = doc(fig(cap("Growth of ", ["trees", "em"], ". ", ["a", "strong"], ", Height.")));
  assert.equal(JSON.stringify(docToPandoc(d)).includes("prose-legend-title"), false, "not in a saved document");
  const pd = docToPandoc(d, {}, { legendTitles: true });
  const figure = pd.blocks.find((b) => b.t === "Figure");
  const inl = figure.c[1][1][0].c;
  assert.equal(inl[0].t, "Span");
  assert.deepEqual(inl[0].c[0][1], ["prose-legend-title"]);
  assert.equal(JSON.stringify(inl[0].c[1]).includes("Height"), false, "the title only");
  const again = pandocToDoc(pd).doc || pandocToDoc(pd);
  let legendBack = null;
  again.descendants((n) => { if (n.type === N.figcaption) legendBack = n; return !legendBack; });
  assert.ok(legendBack.eq(d.firstChild.firstChild), "the same legend back");
});

test("the label's end follows the journal: “Fig. 1 | ”, “Figure 1. ”, “Fig. 1 ”", () => {
  assert.equal(legendEnd(NATURE), " | ");
  assert.equal(legendEnd(CELL), ". ");
  assert.equal(legendEnd(SPRINGER), " ");
  setLegendStyle(NATURE);
  assert.equal(legendEnd(), " | ");
  setLegendStyle(null);
  assert.equal(legendEnd(), ". ");
});

test("a title typed without its full stop ends where the first bold panel letter starts", () => {
  // (a real legend's shape: "The history and impact of … **a**, Timeline … (BLC). **b**, …")
  const c = cap("The history of the disease ", ["a", "strong"], ", Timeline of the disease (BLC). ", ["b", "strong"], ", In the field.");
  assert.deepEqual(tokens(c), ["a,", "b,"]);
  const p = legendParts(c);
  assert.equal(p.s.slice(0, legendTitleEnd(c)), "The history of the disease");
  // (a bold title is not cut at its own letters; a plain "a" in the title is not a panel letter)
  const bt = cap(["Growth of a tree", "strong"], ". ", ["a", "strong"], ", Height. ", ["b", "strong"], ", Width.");
  assert.equal(legendParts(bt).s.slice(0, legendTitleEnd(bt)), "Growth of a tree.");
  const plain = cap("Growth of a tree over a year. ", ["a", "strong"], ", Height.");
  assert.equal(legendParts(plain).s.slice(0, legendTitleEnd(plain)), "Growth of a tree over a year.");
});

// 2026-11-16 (template audit): each panel's description on a line of its own (Cell, Molecular Plant,
// The Plant Journal), and a table's caption measured apart from the figure legends
const PLANT_JOURNAL = { sep: ".", title: { bold: false, line: true }, panels: { open: "(", close: ")", bold: null, italic: false, case: "lower", newline: true }, scale: 0.8,
  table: { sep: "", title: { bold: false, line: false } } };

test("each panel on a line of its own: a break before each panel letter after the title, on screen", async () => {
  const { panelStarts, legendsKey } = await import("../src/legends.js");
  const c = cap("Growth of trees. (a) Height over time. (b) Width, as in (a). (c) Depth.");
  const s = c.textContent;
  assert.deepEqual(panelStarts(c).map((at) => s.slice(at, at + 3)), ["(a)", "(b)", "(c)"], "not the (a) inside a sentence");
  const d = doc(fig(c));
  const state = EditorState.create({ doc: d, plugins: [legendsPlugin({ spec: () => PLANT_JOURNAL })] });
  const breaks = legendsKey.getState(state).decos.find().filter((x) => x.spec.key && x.spec.key.startsWith("lpb-"));
  // (the first panel follows the title's own break)
  assert.equal(breaks.length, 2);
  const none = EditorState.create({ doc: d, plugins: [legendsPlugin({ spec: () => ({ ...PLANT_JOURNAL, panels: { ...PLANT_JOURNAL.panels, newline: false } }) })] });
  assert.equal(legendsKey.getState(none).decos.find().filter((x) => x.spec.key && x.spec.key.startsWith("lpb-")).length, 0);
});

test("panel starts marked for the filter (Span.prose-panel) in an export only, read back as the same legend", () => {
  const d = doc(fig(cap("Growth of trees. ", ["(A)", "strong"], " Height. ", ["(B)", "strong"], " Width.")));
  assert.equal(JSON.stringify(docToPandoc(d)).includes("prose-panel"), false, "not in a saved document");
  const pd = docToPandoc(d, {}, { legendTitles: true });
  const json = JSON.stringify(pd.blocks.find((b) => b.t === "Figure").c[1][1]);   // (the caption)
  assert.equal((json.match(/"prose-panel"/g) || []).length, 2);
  assert.ok(json.indexOf('"prose-panel"') < json.indexOf('"(A)"') && json.lastIndexOf('"prose-panel"') < json.indexOf('"(B)"'));
  const again = pandocToDoc(pd).doc || pandocToDoc(pd);
  let back = null;
  again.descendants((n) => { if (n.type === N.figcaption) back = n; return !back; });
  assert.ok(back.eq(d.firstChild.firstChild), "the same legend back");
});

test("a table's label ends as the journal prints its tables: “Table 1 ”, its title run in", async () => {
  const { tableEnd, tableSpec } = await import("../src/legends.js");
  assert.equal(tableEnd(PLANT_JOURNAL), " ");
  assert.equal(tableSpec(PLANT_JOURNAL).title.line, false);
  assert.equal(tableEnd(CELL), ". ", "unmeasured: as the figure legends");
  assert.equal(tableSpec(CELL).title.line, true);
});
