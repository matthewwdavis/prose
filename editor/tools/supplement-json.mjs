// For tests: a document with a Supplementary Information (pandoc JSON) -> one part of it as the app
// exports it, numbered and named in a journal's way. stdin: {pandoc, supplement (the journal's
// prose/journals.py SUPPLEMENT spec), part ("main", "supplement" or null: the pages), submission,
// tableNotes (the journal's table-note markers, journals.py TABLE_NOTES)}
import { pandocToDoc, docToPandoc } from "../src/pandoc.js";
import { computeNumbers, numberTable, labelStyle, numberingStyle } from "../src/numbering.js";
import { suppForms, citeLists, withListing, supplementForExport, withoutExtended, itemFiles, dataFiles, extendedParts } from "../src/supplement.js";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const { pandoc, supplement: spec = {}, part = null, submission = false, tableNotes = null } = JSON.parse(input);
labelStyle.supp = suppForms({ supplement: spec });
numberingStyle.extended = !!labelStyle.supp.extended;
numberingStyle.extendedTables = !!labelStyle.supp.extended_tbl;
numberingStyle.siExtended = !!labelStyle.supp.si_extended;
numberingStyle.suppRefs = spec.refs || "own";
numberingStyle.dataAfterFile = !!spec.data_after_file;
const { doc, meta } = pandocToDoc(pandoc);
const nums = computeNumbers(doc);
const opts = { numbers: numberTable(nums), supp: labelStyle.supp, cites: citeLists(doc), part, ...(tableNotes ? { tableNotes } : {}) };
let d = doc, large = [];
if (part === "main" && spec.list) d = withListing(doc, nums, spec, spec.list_heading);
if (part === "supplement") {
  const exp = supplementForExport(submission ? withoutExtended(doc, nums) : doc, nums, spec, { submission });
  d = exp.doc;
  large = exp.large;
}
const files = itemFiles(doc, nums, spec);
const ed = extendedParts(doc, nums);
process.stdout.write(JSON.stringify({
  pandoc: docToPandoc(d, meta, opts),
  items: { figures: files.figures, tables: files.tables, notes: files.notes.map((n) => ({ label: n.label, name: n.name })) },
  notes: files.notes.map((n) => docToPandoc(n.doc, meta, { ...opts, part: "supplement" })),
  data: dataFiles(doc, nums, spec), large,
  extended: ed ? { legends: docToPandoc(ed.legends, {}, {}), figures: docToPandoc(ed.figures, {}, {}) } : null,
}));
