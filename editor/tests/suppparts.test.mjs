// Supplementary figures and tables placed in the document (Matthew's request, 2026-12-09): a
// figure's or table's part is its own setting (Numbered As), else the supplementary heading it's
// under, else the Supplementary Information it's in, else the main text; each part numbered on its
// own and named as the journal names it (numbering.js PARTS, supplement.js partChoices / setPart /
// legendParts). The per-journal matrix through the exports is tests/test_supp_naming.py.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EditorState } from "prosemirror-state";
import { history, undo } from "prosemirror-history";
import { suggestChanges, suggestChangesKey, transformToSuggestionTransaction } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "../src/schema.js";
import { computeNumbers, labelStyle, numberingStyle, itemLabel, xrefLabel, headingPart, numberTable } from "../src/numbering.js";
import { suppForms, partChoices, setPart, legendParts, legendPart, moveToMain } from "../src/supplement.js";
import { contextFor, convert } from "../src/figrefs.js";
import { checkDocument } from "../src/check.js";

const N = schema.nodes;
const t = (s) => schema.text(s);
// The shipped journals' own files (what the app reads through prose/journals.py)
const FILE = (key) => JSON.parse(readFileSync(new URL(`../../prose/_labapp/builtin_journals/${key}.json`, import.meta.url), "utf8"));
const journal = (key) => {
  const f = FILE(key);
  const label = (f.captions && f.captions.label) || "Figure";
  // (prose/journals.py supplement_spec: Nature's names for what a journal leaves out; Nature's Extended Data its own)
  const nat = FILE("nature").supplement;
  const s = { ...Object.fromEntries(Object.entries(nat).filter(([k]) => !["extended", "extended_tbl", "refs", "guide"].includes(k))), ...(f.supplement || {}) };
  if (key !== "nature") { delete s.extended; delete s.extended_tbl; delete s.si_extended; }
  // (Extended Data where the journal's file names it: Nature, bioRxiv, General)
  for (const k of ["extended", "extended_tbl"]) if (f.supplement && f.supplement[k]) s[k] = f.supplement[k];
  return { name: f.name, label, bar: !!(f.captions && f.captions.bar), figure_refs: { main: [label, `${label}s`], ...(f.figure_refs || {}) }, supplement: s };
};
const use = (j) => {
  labelStyle.fig = j.label;
  labelStyle.bar = j.bar;
  [labelStyle.ref, labelStyle.refs] = j.figure_refs.main;
  labelStyle.supp = suppForms(j);
  numberingStyle.extended = !!labelStyle.supp.extended;
  numberingStyle.extendedTables = !!labelStyle.supp.extended_tbl;
  numberingStyle.siExtended = !!labelStyle.supp.si_extended;
  numberingStyle.byChapter = false;
};
const NATURE = journal("nature"), SCIENCE = journal("science"), PLOS = journal("plos_genetics"), CELL = journal("cell"), BIORXIV = journal("biorxiv_monroe");

const fig = (id, legend = "A figure.", part = null) => N.figure.create({ id, asset: "a.pdf", width: 89, height: 50, part }, N.figcaption.create(null, t(legend)));
const table = (id, caption = "A table.", part = null) => N.table_figure.create({ id, part }, [N.table_caption.create(null, t(caption)),
  N.table.create(null, [N.table_row.create(null, [N.table_cell.create(null, N.paragraph.create(null, t("1")))])])]);
const h = (text, level = 1) => N.heading.create({ level }, t(text));
const p = (...parts) => N.paragraph.create(null, parts.map((x) => (typeof x === "string" ? t(x) : x)));
const ref = (target, form = "label") => N.xref.create({ target, form });
const docOf = (...blocks) => N.doc.create(null, [N.title.create(null, t("T")), ...blocks]);
const labelsOf = (doc) => { const nums = computeNumbers(doc), out = {}; doc.descendants((n) => { if (n.attrs && n.attrs.id && (n.type === N.figure || n.type === N.table_figure)) out[n.attrs.id] = itemLabel(n.attrs.id, nums); return true; }); return out; };
const posOf = (doc, id) => { let at = null; doc.descendants((n, pos) => { if (at === null && n.attrs && n.attrs.id === id) at = pos; return at === null; }); return at; };

// Results (main figure, table), Supplementary Figures (figure, table), Discussion (main figure), Extended Data (figure)
const SAMPLE = () => docOf(h("Results"), p("See ", ref("fig-a"), ", ", ref("fig-b"), " and ", ref("fig-d"), "."), fig("fig-a"), table("tbl-a"),
  h("Supplementary Figures"), fig("fig-b"), table("tbl-b"), h("Discussion"), fig("fig-c"), h("Extended Data"), fig("fig-d"), table("tbl-d"));

test("a heading names its section's part: what's under Supplementary Figures numbered on its own, Extended Data its own (Nature), the main text's going on", () => {
  use(NATURE);
  assert.deepEqual(labelsOf(SAMPLE()), { "fig-a": "Fig. 1", "tbl-a": "Table 1", "fig-b": "Supplementary Figure 1", "tbl-b": "Supplementary Table 1",
    "fig-c": "Fig. 2", "fig-d": "Extended Data Fig. 1", "tbl-d": "Extended Data Table 1" });
  // (one kind of supplementary items: Extended Data numbered with them)
  use(SCIENCE);
  assert.deepEqual(labelsOf(SAMPLE()), { "fig-a": "Fig. 1", "tbl-a": "Table 1", "fig-b": "Fig. S1", "tbl-b": "Table S1", "fig-c": "Fig. 2", "fig-d": "Fig. S2", "tbl-d": "Table S2" });
  use(PLOS);
  assert.deepEqual(labelsOf(SAMPLE()), { "fig-a": "Fig 1", "tbl-a": "Table 1", "fig-b": "S1 Fig", "tbl-b": "S1 Table", "fig-c": "Fig 2", "fig-d": "S2 Fig", "tbl-d": "S2 Table" });
  // (the references follow, in the journal's form)
  const nums = computeNumbers(SAMPLE());
  assert.deepEqual(["fig-a", "fig-b", "fig-d"].map((id) => xrefLabel(id, nums)), ["Fig 1", "S1 Fig", "S2 Fig"]);
  use(CELL);
  assert.deepEqual(["fig-a", "fig-b", "fig-d"].map((id) => xrefLabel(id, computeNumbers(SAMPLE()))), ["Figure 1", "Figure S1", "Figure S2"]);
});

test("the heading's names: numbering and stops aside; Supplementary Information, Supporting Information, SI Appendix, Extended Data; a main section none", () => {
  const want = { "Supplementary Information": "si", "Supporting information": "si", "Supplemental Material": "si", "SI Appendix": "si", "S1. Supplementary Figures": "supp",
    "Supplementary Tables:": "supp", "Supplemental Methods": "supp", "Extended Data": "extended", "Extended Data Figures": "extended", "2 Extended data": "extended",
    "Results": null, "Supplementation of nitrogen": null, "Methods": null, "Data availability": null };
  for (const [text, part] of Object.entries(want)) assert.equal(headingPart(text), part, text);
});

test("a figure's own part wins over its heading; Automatic follows the heading again; one ⌘Z puts it back", () => {
  use(NATURE);
  let state = EditorState.create({ doc: SAMPLE(), plugins: [history()] });
  const run = (cmd) => cmd(state, (tr) => { state = state.apply(tr); });
  // (the main figure after the supplementary ones set Extended Data: Extended Data Fig. 1, the one under the heading 2)
  assert.ok(run(setPart(posOf(state.doc, "fig-c"), "extended")));
  assert.deepEqual([labelsOf(state.doc)["fig-c"], labelsOf(state.doc)["fig-d"]], ["Extended Data Fig. 1", "Extended Data Fig. 2"]);
  // (one under Supplementary Figures set Main Text: Fig. 2; the main figure after it Fig. 3)
  assert.ok(run(setPart(posOf(state.doc, "fig-b"), "main")));
  assert.equal(labelsOf(state.doc)["fig-b"], "Fig. 2");
  const choices = partChoices(state.doc, posOf(state.doc, "fig-b"));
  assert.deepEqual(choices.map((c) => [c.value, c.label, c.checked]), [["", "Automatic: Supplementary Figure 1", false], ["main", "Main Text: Fig. 2", true],
    ["supp", "Supplementary: Supplementary Figure 1", false], ["extended", "Extended Data: Extended Data Fig. 1", false]]);
  // (each choice's label as it would be numbered there: before the figure set Extended Data, Extended Data Fig. 1)
  // (Automatic: as its heading says)
  assert.ok(run(setPart(posOf(state.doc, "fig-b"), "")));
  assert.equal(labelsOf(state.doc)["fig-b"], "Supplementary Figure 1");
  assert.equal(run(setPart(posOf(state.doc, "fig-b"), "")), false, "nothing to change");
  undo(state, (tr) => { state = state.apply(tr); });
  assert.equal(labelsOf(state.doc)["fig-b"], "Fig. 2", "one step back");
  // (a journal without Extended Data: no such choice; one set so is numbered with its supplementary figures)
  use(SCIENCE);
  const sci = partChoices(state.doc, posOf(state.doc, "fig-c"));
  assert.deepEqual(sci.map((c) => c.value), ["", "main", "supp"]);
  assert.equal(sci.find((c) => c.checked).value, "supp");
  assert.equal(labelsOf(state.doc)["fig-c"], "Fig. S1");
  // (tables: Extended Data where the journal has Extended Data tables)
  use(NATURE);
  assert.deepEqual(partChoices(state.doc, posOf(state.doc, "tbl-a")).map((c) => c.value), ["", "main", "supp", "extended"]);
});

test("a dissertation numbers by chapter as before: no choosing, its parts its chapters", () => {
  use(NATURE);
  numberingStyle.byChapter = true;
  try {
    const doc = SAMPLE();
    assert.equal(partChoices(doc, posOf(doc, "fig-b")), null);
    const l = labelsOf(doc);
    assert.equal(l["fig-b"], "Fig. 2.1");
  } finally { numberingStyle.byChapter = false; }
});

test("the Supplementary Information keeps its meaning: Nature's figures there Extended Data unless set Supplementary; Main Text isn't a choice there; moved out, a main figure", () => {
  use(NATURE);
  const doc = docOf(h("Results"), p("See ", ref("sfig-x"), "."), fig("fig-a"), N.supplement.create(null, [fig("sfig-x"), fig("sfig-y", "Y.", "supp"), table("stbl-z"), fig("sfig-w", "W.", "main")]));
  assert.deepEqual(labelsOf(doc), { "fig-a": "Fig. 1", "sfig-x": "Extended Data Fig. 1", "sfig-y": "Supplementary Figure 1", "stbl-z": "Supplementary Table 1", "sfig-w": "Extended Data Fig. 2" });
  assert.deepEqual(partChoices(doc, posOf(doc, "sfig-x")).map((c) => c.value), ["", "supp", "extended"]);
  let state = EditorState.create({ doc });
  moveToMain(posOf(state.doc, "sfig-y"))(state, (tr) => { state = state.apply(tr); });
  const moved = []; state.doc.descendants((n) => { if (n.type === N.figure && n.attrs.id.startsWith("fig-")) moved.push(n.attrs); return true; });
  assert.ok(moved.some((a) => a.part === null && a.id !== "fig-a"), "into the main text: its own setting gone");
  assert.deepEqual(Object.values(labelsOf(state.doc)).filter((l) => /^Fig\. /.test(l)).sort(), ["Fig. 1", "Fig. 2"]);
});

test("a document with no supplementary items numbers as before: the same numbers, every figure and table the main text's", () => {
  use(NATURE);
  const doc = docOf(h("Results"), p("See ", ref("fig-a"), "."), fig("fig-a"), table("tbl-a"), h("Discussion"), fig("fig-c"), h("Methods"), table("tbl-c"));
  assert.deepEqual(numberTable(computeNumbers(doc)), { "fig-a": "fig:1", "tbl-a": "tbl:1", "fig-c": "fig:2", "tbl-c": "tbl:2" });
});

test("a part changed under Track Changes is a tracked change (accepted or rejected as one)", () => {
  use(NATURE);
  let state = EditorState.create({ doc: SAMPLE(), plugins: [suggestChanges()] });
  state = state.apply(state.tr.setMeta(suggestChangesKey, { enabled: true }));
  setPart(posOf(state.doc, "fig-a"), "supp")(state, (tr) => { state = state.apply(transformToSuggestionTransaction(tr, state)); });
  const node = state.doc.nodeAt(posOf(state.doc, "fig-a"));
  assert.equal(node.attrs.part, "supp");
  assert.ok(node.marks.some((m) => m.type.name === "modification"), "marked as a change");
});

test("a Word file's legends: Figure S1, Extended Data Fig. 1, Supplementary Table 2 make theirs so; Figure 1 under a supplementary heading stays supplementary", () => {
  for (const [text, part] of [["Figure S1. Leaves.", "supp"], ["Fig. S12 | Roots", "supp"], ["Supplementary Figure 3. a", "supp"], ["Supplemental Fig. 2", "supp"],
    ["Extended Data Fig. 1 | Bark", "extended"], ["Extended Data Table 2", "extended"], ["S1 Fig. Shoots", "supp"], ["S2 Table. Sites", "supp"], ["Table S2. x", "supp"],
    ["SI Appendix, Fig. S1", "supp"], ["Additional file 1: Figure S1", "supp"], ["Figure 1. Leaves", "main"], ["Leaves on trees", null]]) assert.equal(legendPart(text), part, text);
  use(NATURE);
  const doc = docOf(h("Results"), fig("fig-a", "Figure 1. Main."), fig("fig-s", "Figure S1. Supp."), fig("fig-e", "Extended Data Fig. 1 | Bark."), table("tbl-s", "Supplementary Table 2. Sites."),
    h("Supplementary Figures"), fig("fig-u", "Figure 1. Typed as a main one."));
  const state = EditorState.create({ doc });
  const tr = legendParts(state);
  const parts = {}; tr.doc.descendants((n) => { if (n.attrs && n.attrs.id) parts[n.attrs.id] = n.attrs.part; return true; });
  assert.deepEqual(parts, { "fig-a": null, "fig-s": "supp", "fig-e": "extended", "tbl-s": "supp", "fig-u": null });
  assert.deepEqual(labelsOf(tr.doc), { "fig-a": "Fig. 1", "fig-s": "Supplementary Figure 1", "fig-e": "Extended Data Fig. 1", "tbl-s": "Supplementary Table 1", "fig-u": "Supplementary Figure 2" });
  assert.equal(legendParts(EditorState.create({ doc: tr.doc })), null, "once");
});

test("typed references link to the kind they name, and switching journals rewrites them both ways", () => {
  use(NATURE);
  const doc = docOf(h("Results"), p("Trees die (Fig. 1). Leaves fall (Supplementary Fig. 1). Bark peels (Extended Data Fig. 1)."), fig("fig-a"),
    h("Supplementary Figures"), fig("fig-b"), h("Extended Data"), fig("fig-d"));
  const shown = (d) => { const nums = computeNumbers(d); let s = ""; d.child(2).forEach((c) => { s += c.isText ? c.text : `[${xrefLabel(c.attrs.target, nums, c.attrs.form)}]`; }); return s; };
  const to = (d, j) => { use(j); const res = convert(EditorState.create({ doc: d }), contextFor(d, j)); return res ? res.tr.doc : d; };
  let d = to(doc, NATURE);
  assert.equal(shown(d), "Trees die ([Fig. 1]). Leaves fall ([Supplementary Fig. 1]). Bark peels ([Extended Data Fig. 1]).");
  d = to(d, SCIENCE);
  assert.equal(shown(d), "Trees die ([Fig. 1]). Leaves fall ([fig. S1]). Bark peels ([fig. S2]).");
  d = to(d, PLOS);
  assert.equal(shown(d), "Trees die ([Fig 1]). Leaves fall ([S1 Fig]). Bark peels ([S2 Fig]).");
  d = to(d, NATURE);
  assert.equal(shown(d), "Trees die ([Fig. 1]). Leaves fall ([Supplementary Fig. 1]). Bark peels ([Extended Data Fig. 1]).");
});

test("a bioRxiv draft's Extended data figures heading inside Supplemental materials: Extended Data Fig. 1–7, the nearest heading winning; a left-out Supplemental tables heading still names its tables; the Supplementary Information's figures stay supplementary there", () => {
  use(BIORXIV);
  const leftOut = (text) => N.heading.create({ level: 2 }, schema.text(text, [schema.marks.leftout.create()]));
  const mains = [1, 2, 3, 4, 5].map((i) => fig(`fig-m${i}`));
  const eds = [1, 2, 3, 4, 5, 6, 7].map((i) => fig(`fig-e${i}`));
  const doc = docOf(h("Main text"), p("See ", ref("fig-e7"), "."), ...mains, h("Supplemental materials"), leftOut("Supplemental materials and methods"),
    h("Extended data figures", 2), ...eds, leftOut("Supplemental tables"), table("tbl-s1"), h("References"));
  const l = labelsOf(doc);
  assert.deepEqual(eds.map((f) => l[f.attrs.id]), [1, 2, 3, 4, 5, 6, 7].map((i) => `Extended Data Fig. ${i}`));
  assert.equal(l["fig-m5"], "Figure 5");
  assert.equal(l["tbl-s1"], "Supplementary Table 1");
  assert.equal(xrefLabel("fig-e7", computeNumbers(doc)), "Extended Data Fig. 7");
  // (the Supplementary Information block: supplementary figures, not Nature's Extended Data)
  const si = docOf(h("Results"), fig("fig-a"), N.supplement.create(null, [fig("sfig-x")]));
  assert.equal(labelsOf(si)["sfig-x"], "Supplementary Figure 1");
  // (Science: no Extended Data; numbered with its supplementary figures, and Check says so)
  use(SCIENCE);
  assert.equal(labelsOf(doc)["fig-e1"], "Fig. S1");
  const out = checkDocument({ doc, journal: SCIENCE, meta: {}, references: [], placeholders: new Set(), limits: null });
  const note = out.find((i) => /has no Extended Data/.test(i.text));
  assert.ok(note && note.severity === "note" && /7 items/.test(note.text) && /Fig\. S1, Fig\. S2/.test(note.text), note && note.text);
  use(BIORXIV);
  assert.ok(!checkDocument({ doc, journal: BIORXIV, meta: {}, references: [], placeholders: new Set(), limits: null }).some((i) => /has no Extended Data/.test(i.text)));
});
