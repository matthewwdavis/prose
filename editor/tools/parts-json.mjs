// For tests: a document (pandoc JSON) as the app shows and exports it for one journal, its figures and
// tables numbered in their parts (numbering.js PARTS: under a supplementary heading, set so, or in the
// Supplementary Information). stdin: {pandoc, journal (prose/journals.py public()'s entry), convert
// (put its typed figure references in the journal's form, as a switch does)}. stdout: {labels (each
// figure's and table's label as its legend shows it), xrefs (each cross-reference's text, in order),
// text (each paragraph, its cross-references in [brackets]), numbers, pandoc (as an export gets it)}
import { EditorState } from "prosemirror-state";
import { pandocToDoc, docToPandoc } from "../src/pandoc.js";
import { computeNumbers, numberTable, labelStyle, numberingStyle, xrefLabel, itemLabel } from "../src/numbering.js";
import { suppForms, citeLists, fixIds } from "../src/supplement.js";
import { contextFor, linkPass, convert } from "../src/figrefs.js";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { pandoc, journal: j, convert: putInForm = false } = JSON.parse(input);
// (as app.js applyJournalStyle sets them)
labelStyle.fig = j.label;
labelStyle.bar = j.bar;
[labelStyle.ref, labelStyle.refs] = (j.figure_refs || {}).main || [null, null];
labelStyle.start = (j.figure_refs || {}).start || null;
labelStyle.outside = (j.figure_refs || {}).outside || null;
labelStyle.supp = suppForms(j);
numberingStyle.extended = !!labelStyle.supp.extended;
numberingStyle.extendedTables = !!labelStyle.supp.extended_tbl;
numberingStyle.siExtended = !!labelStyle.supp.si_extended;
numberingStyle.suppRefs = (j.supplement && j.supplement.refs) || "own";
numberingStyle.dataAfterFile = !!(j.supplement && j.supplement.data_after_file);
numberingStyle.byChapter = !!j.thesis;
const { doc: start, meta } = pandocToDoc(pandoc);
let state = EditorState.create({ doc: start });
const fixed = fixIds(state);
if (fixed) state = state.apply(fixed);
const link = linkPass(state, contextFor(state.doc, j));
if (link) state = state.apply(link.tr);
if (putInForm) {
  const c = convert(state, contextFor(state.doc, j));
  if (c) state = state.apply(c.tr);
}
const doc = state.doc;
const nums = computeNumbers(doc);
const labels = {}, xrefs = [], text = [];
doc.descendants((n) => {
  if ((n.type.name === "figure" || n.type.name === "table_figure") && n.attrs.id) labels[n.attrs.id] = itemLabel(n.attrs.id, nums);
  if (n.type.name === "xref") xrefs.push({ target: n.attrs.target, text: xrefLabel(n.attrs.target, nums, n.attrs.form || "label") });
  if (n.type.name === "paragraph") {
    let t = "";
    n.forEach((c) => { t += c.isText ? c.text : c.type.name === "xref" ? `[${xrefLabel(c.attrs.target, nums, c.attrs.form || "label")}]` : ""; });
    text.push(t);
  }
  return true;
});
const opts = { numbers: numberTable(nums), supp: labelStyle.supp, cites: citeLists(doc), legendTitles: true, leaveOut: true };
process.stdout.write(JSON.stringify({ labels, xrefs, text, numbers: opts.numbers, pandoc: docToPandoc(doc, meta, opts) }));
