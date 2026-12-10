// The Supplementary Information: ids that say where each item is (and cross-references following
// them as items move in and out), numbering on its own (Nature's Extended Data, Genome Biology's data
// files after Additional file 1), each journal's names, the pandoc round trip and the exported parts,
// the main text's list of it, the cover's contents, spreadsheets for long tables, the checks and the
// typed references that link to it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, NodeSelection } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { computeNumbers, xrefLabel, labelStyle, numberingStyle, numberTable } from "../src/numbering.js";
import {
  fixIds, supplementOf, insertSupplement, moveToSupplement, moveToMain, insertDataFile, suppForms, supplementItems,
  supplementIssues, orderSupplement, withListing, supplementForExport, dataFiles, citeLists, itemFiles, itemIndex,
} from "../src/supplement.js";
import { contextFor, convert } from "../src/figrefs.js";

const N = schema.nodes;
const t = (s) => schema.text(s);
const fig = (id, cap) => N.figure.create({ id, asset: "a.png", width: 80, height: 40 }, N.figcaption.create(null, t(cap)));
const p = (...c) => N.paragraph.create(null, c);
const x = (target, form = "label") => N.xref.create({ target, form });
const cell = (type, s) => type.create(null, N.paragraph.create(null, s ? t(s) : null));
const COLS = [[{ t: "AlignDefault" }, { t: "ColWidthDefault" }], [{ t: "AlignDefault" }, { t: "ColWidthDefault" }]];   // (pandoc's, as a table read back has)
const table = (id, cap, rows = 2) => N.table_figure.create({ id, colspecs: COLS }, [N.table_caption.create(null, t(cap)),
  N.table.create(null, Array.from({ length: rows }, (_, r) => N.table_row.create(null, [cell(r ? N.table_cell : N.table_header, `r${r}a`), cell(r ? N.table_cell : N.table_header, `r${r}b`)])))]);

// The journal's names, as the app sets them (prose/journals.py SUPPLEMENT)
const SUPP = {
  nature: { title: "Supplementary Information", refs: "continue", fig: { one: ["Supplementary Fig. ", ""], many: ["Supplementary Figs. ", ""], s: false, legend: ["Supplementary Figure ", ""] },
    extended: { one: ["Extended Data Fig. ", ""], many: ["Extended Data Figs. ", ""], s: false, legend: ["Extended Data Fig. ", ""] }, si_extended: true },
  plos: { title: "Supporting information", list: "legends", list_heading: "Supporting information", files: "each", file_names: { fig: "S{n}_Fig", tbl: "S{n}_Table", note: "S{n}_Text", data: "S{n}_Data" },
    fig: { one: ["", " Fig"], many: ["", " Figs"], s: true, legend: ["", " Fig"] }, tbl: { one: ["", " Table"], many: ["", " Tables"], s: true, legend: ["", " Table"] },
    data: { one: ["", " Data"], many: ["", " Data"], s: true, legend: ["", " Data"] }, note: { one: ["", " Text"], many: ["", " Texts"], s: true, legend: ["", " Text"] } },
  science: { title: "Supplementary Materials", refs: "main", contents: "includes", fig: { one: ["fig. ", ""], many: ["figs. ", ""], s: true, legend: ["Fig. ", ""] },
    tbl: { one: ["table ", ""], many: ["tables ", ""], s: true, legend: ["Table ", ""] }, note: null },
  gb: { title: "Additional file 1", list: "files", list_heading: "Additional files", data_after_file: true, note: null,
    fig: { one: ["Additional file 1: Fig. ", ""], many: ["Additional file 1: Figs. ", ""], s: true, legend: ["Figure ", ""] },
    tbl: { one: ["Additional file 1: Table ", ""], many: ["Additional file 1: Tables ", ""], s: true, legend: ["Table ", ""] },
    data: { one: ["Additional file ", ""], many: ["Additional files ", ""], s: false, legend: ["Additional file ", ""] } },
  plantcell: { title: "Supplementary Data", list: "titles", list_where: "methods", list_heading: "Supplementary Data", large_tables: "xlsx", large_rows: 3,
    fig: { one: ["Supplementary Figure ", ""], many: ["Supplementary Figures ", ""], s: false, legend: ["Supplementary Figure ", ""] }, note: null },
};
function useJournal(key) {
  const spec = SUPP[key] || {};
  labelStyle.supp = suppForms({ supplement: spec });
  numberingStyle.extended = !!labelStyle.supp.extended;
  numberingStyle.siExtended = !!labelStyle.supp.si_extended;
  numberingStyle.suppRefs = spec.refs || "own";
  numberingStyle.dataAfterFile = !!spec.data_after_file;
  return spec;
}

function sample() {
  return N.doc.create(null, [
    N.title.create(null, t("Leaf area")),
    N.heading.create({ level: 1 }, t("Results")),
    p(t("Main "), x("fig-main01"), t(", then "), x("sfig-bbbbbb"), t(" and "), x("sfig-aaaaaa"), t(".")),
    fig("fig-main01", "Main figure."),
    N.heading.create({ level: 1 }, t("Methods")),
    p(t("We sequenced.")),
    N.heading.create({ level: 1 }, t("References")),
    N.supplement.create(null, [
      N.heading.create({ level: 1 }, t("Population structure")),
      p(t("Admixture.")),
      fig("sfig-aaaaaa", "First supplementary. More words."),
      fig("sfig-bbbbbb", "Second supplementary."),
      table("stbl-cccccc", "All samples. Their depths.", 5),
      N.data_file.create({ id: "sdata-dddddd", asset: "x.xlsx", name: "variants.xlsx", bytes: 1200 }, N.figcaption.create(null, t("All variants. Called with GATK."))),
    ]),
  ]);
}

test("ids say where an item is: into the supplement and out again, its cross-references following", () => {
  useJournal("nature");
  numberingStyle.extended = numberingStyle.siExtended = false;
  let state = EditorState.create({ doc: sample() });
  const mainFig = () => { let at = null; state.doc.descendants((n, pos) => { if (n.type === N.figure && at === null) at = pos; return true; }); return at; };
  assert.ok(moveToSupplement(mainFig())(state, (tr) => { state = state.apply(tr); }));
  const nums = computeNumbers(state.doc);
  assert.equal(nums.fig.size, 0, "no main figures left");
  assert.equal(nums.sfig.get("sfig-main01"), 3, "the moved figure is the supplement's third (after the last of its kind there)");
  const targets = []; state.doc.descendants((n) => { if (n.type === N.xref) targets.push(n.attrs.target); return true; });
  assert.ok(targets.includes("sfig-main01"), "its cross-reference followed it");
  assert.equal(xrefLabel("sfig-main01", nums), "Supplementary Fig. 3");
  // ...and back: after the paragraph that first refers to it
  const back = state.selection instanceof NodeSelection ? state.selection.from : null;
  assert.ok(back !== null, "it's selected there");
  assert.ok(moveToMain(back)(state, (tr) => { state = state.apply(tr); }));
  const n2 = computeNumbers(state.doc);
  assert.equal(n2.fig.get("fig-main01"), 1, "a main figure again, its id back");
  assert.equal(state.doc.child(3).type, N.figure, "right after the paragraph that refers to it");
});

test("numbered on its own; Nature's figures are Extended Data; Genome Biology's data files follow Additional file 1", () => {
  useJournal("nature");
  numberingStyle.extended = numberingStyle.siExtended = false;
  let nums = computeNumbers(sample());
  assert.deepEqual([...nums.sfig.values()], [1, 2]);
  assert.equal(nums.stbl.get("stbl-cccccc"), 1);
  assert.equal(nums.sdata.get("sdata-dddddd"), 1);
  numberingStyle.extended = numberingStyle.siExtended = true;
  nums = computeNumbers(sample());
  assert.equal(nums.sfig.size, 0);
  assert.deepEqual([...nums.efig.values()], [1, 2], "in Nature, Extended Data figures");
  assert.equal(xrefLabel("sfig-bbbbbb", nums), "Extended Data Fig. 2");
  useJournal("gb");
  nums = computeNumbers(sample());
  assert.equal(nums.sdata.get("sdata-dddddd"), 2, "Additional file 2: the supplement's own file is Additional file 1");
  assert.equal(xrefLabel("sfig-aaaaaa", nums), "Additional file 1: Fig. S1");
});

test("each journal's names: PLOS's S3 Fig, Science's fig. S3, notes by their headings where a journal doesn't number them", () => {
  useJournal("plos");
  const nums = computeNumbers(sample());
  assert.equal(xrefLabel("sfig-bbbbbb", nums), "S2 Fig");
  assert.equal(xrefLabel("stbl-cccccc", nums), "S1 Table");
  assert.equal(xrefLabel("sdata-dddddd", nums), "S1 Data");
  assert.equal(xrefLabel("sfig-aaaaaa", nums, "plural"), "S1", "the first of several: its words follow the last");
  useJournal("science");
  assert.equal(xrefLabel("sfig-bbbbbb", computeNumbers(sample())), "fig. S2");
  const items = supplementItems(sample(), computeNumbers(sample())).map((i) => i.label);
  assert.deepEqual(items, ["Fig. S1", "Fig. S2", "Table S1", "Supplementary Data 1"]);
});

test("pandoc: the supplement, its own file's link and data files go round; parts export alone with every number", () => {
  useJournal("nature");
  numberingStyle.extended = numberingStyle.siExtended = false;
  const doc = sample();
  const nums = computeNumbers(doc);
  const pd = docToPandoc(doc, {}, { numbers: numberTable(nums), supp: labelStyle.supp });
  assert.ok(pandocToDoc(pd).doc.eq(doc), "the supplement round trip");
  const main = docToPandoc(doc, {}, { numbers: numberTable(nums), part: "main", cites: citeLists(doc) });
  assert.ok(!JSON.stringify(main.blocks).includes("supplement"), "the main part leaves it out");
  assert.equal(main.meta["prose-numbers"].c["sfig-aaaaaa"].c[0].c, "sfig:1", "but numbers what it refers to there");
  const si = docToPandoc(doc, {}, { part: "supplement" });
  assert.equal(si.blocks.length, 1);
  assert.deepEqual(si.blocks[0].c[0][1], ["supplement"]);
  // A link to the supplement's own file
  const linked = N.doc.create(null, [p(t("Text "), x("sfig-zzzzzz"), t(".")), N.supplement_link.create({ file: "S.prose", docId: "abc", items: [{ id: "sfig-zzzzzz", kind: "sfig", number: 4 }] })]);
  assert.ok(pandocToDoc(docToPandoc(linked, {})).doc.eq(linked));
  assert.equal(xrefLabel("sfig-zzzzzz", computeNumbers(linked)), "Supplementary Fig. 4", "numbered from its own file's index");
});

test("the main text lists it as the journal asks: PLOS's legends, Genome Biology's files, The Plant Cell's titles in Methods", () => {
  let spec = useJournal("plos");
  let doc = sample(), nums = computeNumbers(doc);
  let listed = withListing(doc, nums, spec, "Supporting information");
  const s = supplementOf(listed);
  const before = listed.slice(0, s.pos).content;
  const texts = []; before.forEach((n) => texts.push(n.textContent));
  const at = texts.indexOf("Supporting information");
  assert.ok(at > 0, "a section of its own at the end of the main text");
  assert.equal(texts[at + 1], "S1 Text. Population structure");
  assert.equal(texts[at + 2], "S1 Fig. First supplementary. More words.");
  assert.equal(texts[at + 4], "S1 Table. All samples. Their depths.");
  spec = useJournal("gb");
  nums = computeNumbers(doc);
  listed = withListing(doc, nums, spec, "Additional files");
  const gb = []; listed.forEach((n) => gb.push(n.textContent));
  assert.ok(gb.includes("Additional file 1: Figs. S1–S2, Table S1 and supplementary text. (PDF)"), gb.join(" | "));
  assert.ok(gb.includes("Additional file 2: All variants. (XLSX)"));
  spec = useJournal("plantcell");
  nums = computeNumbers(doc);
  listed = withListing(doc, nums, spec, "Supplementary Data");
  const pc = []; listed.forEach((n) => pc.push(n.textContent));
  const m = pc.indexOf("Methods");
  assert.equal(pc[m + 2], "Supplementary Data", "a subsection at the end of Methods");
  assert.equal(pc[m + 3], "Supplementary Figure 1. First supplementary.", "titles only: each legend's first sentence");
});

test("as exported: Science's cover contents, long tables as spreadsheets, PLOS's files one by one", () => {
  let spec = useJournal("science");
  const doc = sample();
  let nums = computeNumbers(doc);
  let exp = supplementForExport(doc, nums, spec, { range: " to " });
  const first = []; supplementOf(exp.doc).node.forEach((n) => first.push(n.textContent));
  assert.deepEqual(first.slice(0, 4), ["This PDF file includes:", "Supplementary Text", "Figs. S1 to S2", "Table S1"]);
  spec = useJournal("plantcell");
  nums = computeNumbers(doc);
  exp = supplementForExport(doc, nums, spec, { submission: true });
  assert.equal(exp.large.length, 1, "a table over the journal's length");
  assert.deepEqual(exp.large[0].rows[0], ["r0a", "r0b"]);
  assert.match(supplementOf(exp.doc).node.textContent, /a spreadsheet of its own: Supplementary Table 1\.xlsx/);
  spec = useJournal("plos");
  nums = computeNumbers(doc);
  const files = itemFiles(doc, nums, spec);
  assert.deepEqual(files.figures.map((f) => f.name), ["S1_Fig", "S2_Fig"]);
  assert.deepEqual(files.tables.map((f) => f.name), ["S1_Table"]);
  assert.equal(files.notes[0].name, "S1_Text");
  assert.deepEqual(dataFiles(doc, nums, spec).map((d) => d.file), ["S1_Data"]);
});

test("checks: items the main text doesn't refer to, and order put right; typed references link to placed figures", () => {
  useJournal("nature");
  numberingStyle.extended = numberingStyle.siExtended = false;
  let state = EditorState.create({ doc: sample() });
  const issues = supplementIssues(state.doc);
  assert.deepEqual(issues.unreferenced.map((i) => i.id), ["stbl-cccccc", "sdata-dddddd"]);
  assert.deepEqual(issues.outOfOrder.sfig, ["sfig-bbbbbb", "sfig-aaaaaa"], "the text refers to the second first");
  assert.ok(orderSupplement("sfig")(state, (tr) => { state = state.apply(tr); }));
  assert.deepEqual(supplementIssues(state.doc).outOfOrder, {}, "in order now");
  assert.equal(computeNumbers(state.doc).sfig.get("sfig-bbbbbb"), 1);
  // Typed: "Supplementary Fig. 2" becomes a live reference to the supplement's second figure
  const doc = N.doc.create(null, [p(t("As in Supplementary Fig. 2.")), N.supplement.create(null, [fig("sfig-aaaaaa", "A."), fig("sfig-bbbbbb", "B.")])]);
  const st = EditorState.create({ doc });
  const res = convert(st, contextFor(doc, { label: "Fig.", figure_refs: { main: ["Fig.", "Figs."], supp: { one: ["Supplementary Fig. ", ""], many: ["Supplementary Figs. ", ""], s: false } } }), 0, doc.content.size);
  assert.ok(res && res.linked, "linked");
  const out = st.apply(res.tr).doc;
  const xr = []; out.descendants((n) => { if (n.type === N.xref) xr.push(n.attrs.target); return true; });
  assert.deepEqual(xr, ["sfig-bbbbbb"]);
});

test("Insert ▸ Supplementary Information and Data File: made at the end, the cursor in it; ids given", () => {
  useJournal("nature");
  let state = EditorState.create({ doc: N.doc.create(null, [p(t("Main."))]) });
  assert.ok(insertSupplement(state, (tr) => { state = state.apply(tr); }));
  assert.equal(state.doc.lastChild.type, N.supplement);
  assert.ok(state.selection.from > supplementOf(state.doc).pos, "the cursor in it");
  assert.ok(insertDataFile({ asset: "f.csv", name: "f.csv", bytes: 10 })(state, (tr) => { state = state.apply(tr); }));
  const fixed = fixIds(state);
  if (fixed) state = state.apply(fixed);
  const ids = []; state.doc.descendants((n) => { if (n.type === N.data_file) ids.push(n.attrs.id); return true; });
  assert.match(ids[0], /^sdata-/);
  assert.deepEqual(itemIndex(state.doc).map((i) => i.kind), ["sdata"]);
});

test("line references: a passage's anchor (across paragraphs) and the response's reference go round pandoc", () => {
  const lr = schema.marks.lineref.create({ id: "lr-abc" });
  const doc = N.doc.create(null, [N.paragraph.create(null, [t("Before "), schema.text("the passage", [lr])]), N.paragraph.create(null, [schema.text("goes on", [lr]), t(" after.")]),
    N.paragraph.create(null, [t("See "), N.linecite.create({ anchor: "lr-abc", lines: "lines 12–14" }), t(".")])]);
  const pd = docToPandoc(doc, {});
  const s = JSON.stringify(pd.blocks);
  assert.equal((s.match(/lineref-start/g) || []).length, 1, "one start");
  assert.equal((s.match(/lineref-end/g) || []).length, 1, "one end, after the second paragraph's part");
  assert.ok(pandocToDoc(pd).doc.eq(doc));
});
