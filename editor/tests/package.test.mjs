// The Submission Package's choices (package.js): preset to the journal's rules, what the journal asks
// for in words, what's changed from its rules, what a document keeps, and the plan for prose/exporting.py
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  journalOptions, withKept, applies, changedKeys, keptAfter, keptFor, withKeptChoices, asksText, changedLines, askSentences,
  variantFlags, inventoryFor, planOf, fileRows, shortened, patternName, namesLike,
} from "../src/package.js";

// (journals as prose/journals.py gives them: the rules over DEFAULT_SUBMISSION)
const DEFAULT_REVISION = { formats: ["docx"], accepts: ["docx", "pdf", "latex"], figures: "separate", figure_format: "pdf", dpi: 600, naming: "Fig{n}", tables: "text", review_copy: true, marked_up: true };
const DEFAULT_FIRST = { formats: ["pdf"], accepts: ["pdf", "docx"], figures: "embedded", tables: "text", review_copy: true };
const journal = (name, first = {}, revision = {}, more = {}, supplement = {}) => ({
  key: name.toLowerCase().replace(/\W+/g, "_"), name, latex: "/templates/x",
  submission: { first: { ...DEFAULT_FIRST, ...first }, revision: { ...DEFAULT_REVISION, ...revision }, anonymised: "no", ...more },
  supplement: { title: "Supplementary Information", files: "one", file_names: null, formats: ["pdf"], legends_file: false, guide: false, large_tables: null, large_rows: 40, ...supplement },
});
const NATURE = journal("Nature", { accepts: ["pdf", "docx"] }, { accepts: ["docx", "latex"], max_mb: 50, also: ["the Reporting Summary"] }, { anonymised: "optional" }, { guide: true });
const GENOME_BIOLOGY = journal("Genome Biology", { formats: ["docx"], accepts: ["docx", "latex", "pdf"], figures: "separate", figure_format: "pdf", dpi: 600, naming: "Fig{n}", max_mb: 10 },
  { accepts: ["docx", "latex"], marked_up: false, max_mb: 10 }, {}, { title: "Additional file 1" });
const MBE = journal("Molecular Biology and Evolution", { accepts: ["pdf"] }, { formats: ["docx", "pdf"], accepts: ["docx", "pdf"], figure_format: "tif", dpi: 600, pdf_embedded: true }, { from: "unconfirmed" });
const PLOS = journal("PLOS Genetics", { accepts: ["pdf", "docx"] }, { figure_format: "tif", max_mb: 10 }, {},
  { title: "Supporting information", files: "each", file_names: { fig: "S{n}_Fig", tbl: "S{n}_Table", note: "S{n}_Text", data: "S{n}_Data" } });
const HEREDITY = journal("Heredity", { formats: ["docx"], figures: "separate" }, {}, { anonymised: "required" });
const CTX = { latex: true, supp: true, suppFigures: 3, suppTables: 2, data: 1, hasChanges: true, surname: "Dawes", suppTitle: "Supplementary Information" };

test("every choice starts at the journal's rules for the stage", () => {
  const n1 = journalOptions(NATURE, "first", CTX);
  assert.deepEqual(n1.formats, ["pdf"]);
  assert.equal(n1.figures, "embedded");
  assert.equal(n1.review_copy, true);
  assert.equal(n1.blinded, false, "Nature's double-anonymised review is optional: off");
  assert.equal(n1.marked_docx, false, "no marked-up copy at first submission");
  assert.equal(n1.guide, true);
  const n2 = journalOptions(NATURE, "revision", CTX);
  assert.equal(n2.figures, "separate");
  assert.equal(n2.marked_docx && n2.marked_pdf, true);
  assert.equal(journalOptions(GENOME_BIOLOGY, "revision", CTX).marked_docx, false, "Genome Biology wants no marked-up copy");
  const mbe = journalOptions(MBE, "revision", CTX);
  assert.deepEqual([mbe.formats, mbe.figure_format, mbe.pdf_embedded], [["docx", "pdf"], "tif", true]);
  assert.equal(journalOptions(HEREDITY, "first", CTX).blinded, true, "required");
  const plos = journalOptions(PLOS, "first", CTX);
  assert.deepEqual([plos.supp_files, plos.supp_naming, plos.supp_figures], ["each", "S{n}_Fig", "in"]);
  const nat = journalOptions(NATURE, "first", CTX);
  assert.deepEqual([nat.supp_files, nat.supp_naming, nat.supp_figures], ["one", "Fig S{n}", "in"], "no rule: in the Supplementary Information file only, named Fig S1…");
  // (LaTeX only with a template)
  assert.deepEqual(journalOptions(journal("X", { formats: ["latex", "pdf"] }), "first", { latex: false }).formats, ["pdf"]);
});

test("a choice matters only where it can: no supplement, no figure files, no tracked changes", () => {
  const o = journalOptions(NATURE, "first", CTX);
  assert.equal(applies("naming", o, "first", CTX), false, "figures in the manuscript: no names");
  assert.equal(applies("naming", { ...o, figures: "both" }, "first", CTX), true);
  assert.equal(applies("supp_figures", o, "first", CTX), true);
  assert.equal(applies("supp_figures", o, "first", { ...CTX, supp: false }), false);
  assert.equal(applies("supp_figures", { ...o, supp_files: "each" }, "first", CTX), false, "each item a file already");
  assert.equal(applies("supp_naming", o, "first", CTX), false);
  assert.equal(applies("supp_naming", { ...o, supp_figures: "too" }, "first", CTX), true);
  assert.equal(applies("figure_format", { ...o, supp_figures: "legends" }, "first", CTX), true, "supplementary figure files have a format");
  assert.equal(applies("marked_pdf", o, "revision", { ...CTX, hasChanges: false }), false);
  assert.equal(applies("pdf_embedded", { ...o, figures: "separate", formats: ["docx"] }, "first", CTX), false);
});

test("what's changed from the journal's rules, and the Read me's lines for it", () => {
  const d = journalOptions(NATURE, "first", CTX);
  const o = { ...d, formats: ["pdf"], figures: "separate", naming: "Fig{n}", supp_figures: "legends", review_copy: false };
  assert.deepEqual(changedKeys(d, o, "first", CTX), ["review_copy", "figures", "supp_figures"]);
  assert.deepEqual(changedKeys(d, { ...d, formats: ["pdf"] }, "first", CTX), [], "the same formats");
  assert.deepEqual(changedKeys(d, { ...d, naming: "X{n}" }, "first", CTX), [], "a name pattern that isn't used isn't a change");
  const lines = changedLines(d, o, NATURE, "first", CTX);
  assert.deepEqual(lines, [
    "Lines numbered, double-spaced: no (Nature asks: yes)",
    "Figures: as files of their own, their legends after the references (Nature asks: in the manuscript)",
    "Supplementary figures: as files of their own (only their legends in the Supplementary Information file) (Nature doesn’t say)",
  ]);
  assert.equal(asksText("formats", d, NATURE, "first", CTX), "Nature asks: PDF (takes Word too)");
  assert.equal(asksText("supp_figures", journalOptions(PLOS, "first", CTX), PLOS, "first", CTX), "PLOS Genetics asks: in the Supplementary Information file only");
  assert.equal(asksText("blinded", d, NATURE, "first", CTX), "Nature: your choice (double-anonymised review is optional)");
  assert.equal(asksText("naming", d, NATURE, "first", CTX), "Nature asks: Fig1, Fig2…");
});

test("the choices a document keeps: only what differs, by journal and stage; what no longer fits ignored", () => {
  const d = journalOptions(NATURE, "first", CTX);
  const o = { ...d, figures: "both", naming: "{surname}_Fig{n}" };
  const kept = keptAfter({}, d, o, "first", CTX);
  assert.deepEqual(kept, { figures: "both", naming: "{surname}_Fig{n}" });
  let all = withKeptChoices(null, "nature", { first: kept }, "first");
  assert.deepEqual(all, { nature: { first: kept } });
  all = withKeptChoices(all, "nature", { revision: { tables: "end" } }, "revision");
  assert.deepEqual(all, { nature: { first: kept, revision: { tables: "end" }, stage: "revision" } }, "the other stage kept as it was");
  assert.deepEqual(keptFor(all, "nature", "first"), kept);
  assert.deepEqual(keptFor(all, "cell", "first"), {}, "another journal starts from its own rules");
  // (back to the rules: nothing kept, even what doesn't matter now)
  assert.deepEqual(keptAfter(kept, d, d, "first", CTX), { naming: "{surname}_Fig{n}" }, "figures in the manuscript: their names kept for later");
  assert.equal(withKeptChoices(all, "nature", { first: keptAfter({}, d, d, "first", CTX), revision: {} }, "first"), null);
  // (a choice that doesn't matter now stays kept)
  assert.deepEqual(keptAfter({ supp_naming: "S{n}" }, d, d, "first", { ...CTX, supp: false }), { supp_naming: "S{n}" });
  // Read back: kept choices over the rules; LaTeX without a template, a wrong kind of value, an unknown key: ignored
  const back = withKept(d, { figures: "both", formats: ["latex"], dpi: "high", nonsense: 1, supp_figures: "legends" }, { latex: false });
  assert.deepEqual([back.figures, back.formats, back.dpi, back.supp_figures, "nonsense" in back], ["both", ["pdf"], 600, "legends", false]);
  assert.deepEqual(withKept(d, { formats: ["latex", "docx"] }, { latex: true }).formats, ["latex", "docx"]);
});

test("what the journal asks for, in a few sentences", () => {
  const n = askSentences(NATURE, "first", CTX);
  assert.deepEqual(n.sentences.slice(0, 2), ["The manuscript as a PDF, lines numbered and double-spaced (it takes a Word file too).", "Figures in the manuscript."]);
  assert.ok(n.sentences.includes("Double-anonymised review if you choose it: a blinded manuscript and a title page of its own."));
  assert.ok(n.sentences.includes("The Supplementary Information as one PDF file, a guide listing the supplementary files."));
  assert.equal(n.unconfirmed, false);
  const gb = askSentences(GENOME_BIOLOGY, "first", { ...CTX, supp: false }).sentences;
  assert.equal(gb[1], "Figures as files of their own (vector PDFs, under 10 MB each, named Fig1, Fig2…), their legends after the references.");
  const nr = askSentences(NATURE, "revision", CTX).sentences;
  assert.ok(nr.includes("A copy with this revision’s changes shown."));
  assert.ok(nr.includes("Also the Reporting Summary, which prose doesn’t make."));
  const m = askSentences(MBE, "revision", { ...CTX, supp: false });
  assert.equal(m.sentences[0], "The manuscript as a Word file and a PDF, lines numbered and double-spaced.");
  assert.equal(m.sentences[1], "Figures as files of their own (TIFF, 600 dpi, named Fig1, Fig2…), their legends after the references; the PDF keeps them in.");
  assert.equal(m.unconfirmed, true);
  assert.ok(askSentences(PLOS, "first", CTX).sentences.includes("Each supplementary item as a file of its own (S1_Fig, S1_Table…)."));
  assert.ok(askSentences(journal("G", { naming: "{surname}_Fig{n}", figures: "both" }), "first", CTX).sentences[1].includes("named Dawes_Fig1, Dawes_Fig2…"));
});

test("the versions the package needs, and the inventory its list is made from", () => {
  const o = journalOptions(NATURE, "revision", CTX);
  assert.deepEqual(variantFlags(o, "revision", CTX), { marked: true, marked_pdf: true, blinded: false, supplement: true, extended: false, legends: false, cover_letter: false, notes: false });
  assert.equal(variantFlags(o, "revision", { ...CTX, hasChanges: false }).marked, false, "no changes, no marked-up copy");
  assert.equal(variantFlags(o, "first", CTX).marked, false);
  const inv = inventoryFor({ figures: ["assets/a.pdf"], extended: ["assets/e.png"], supp_figures: {}, supplement: true }, { ...o, blinded: true, extended: false }, "revision", { ...CTX, extended: 1 });
  assert.deepEqual([inv.blinded, inv.title_page, inv.extended, inv.marked], [true, true, [], true]);
});

test("the plan: the journal's rules with the choices; supplementary figures as files for any journal", () => {
  const info = { figures: [{ id: "sfig-a", label: "Supplementary Fig. 1", number: 1 }, { id: "sfig-b", label: "Supplementary Fig. 2", number: 2 }],
    tables: [{ label: "Supplementary Table 1", name: "Supplementary Table 1", rows: [["a"]] }], large: [], data: [{ asset: "x.csv", label: "Supplementary Data 1" }],
    items: { figures: [], tables: [], notes: [] } };
  const d = journalOptions(NATURE, "first", CTX);
  const p0 = planOf(d, NATURE, "first", info, { surname: "Dawes", suppTitle: "Supplementary Information" });
  assert.deepEqual([p0.figures, p0.supplement_figures, p0.supplement_figure_files, p0.table_files, p0.data_files.length, p0.supplement_files], ["embedded", "in", [], [], 1, "one"]);
  const p = planOf({ ...d, supp_figures: "legends", supp_naming: "Figure S{n}", supp_tables: "each", data_files: false }, NATURE, "first", info);
  assert.deepEqual(p.supplement_figure_files.map((f) => f.name), ["Figure S1", "Figure S2"]);
  assert.equal(p.supplement_figures, "legends");
  assert.equal(p.table_files.length, 1);
  assert.deepEqual(p.data_files, []);
  // (each item a file of its own: the journal's own way, its items in the plan)
  const pe = planOf(journalOptions(PLOS, "first", CTX), PLOS, "first", info);
  assert.deepEqual([pe.supplement_files, pe.supplement_items, pe.supplement_figures, pe.supplement_figure_files], ["each", info.items, "in", []]);
});

test("the list of files: changed where it differs from what the rules make; long runs shortened; what's left out", () => {
  const rules = [{ name: "Manuscript.pdf", what: "the manuscript, its figures in it", group: null }, { name: "Read me.txt", what: "r", group: null }];
  const now = [{ name: "Manuscript.pdf", what: "the manuscript, its figures as files", group: null }, { name: "Manuscript.docx", what: "w", group: null },
    ...[1, 2, 3, 4, 5].map((n) => ({ name: `Fig${n}.pdf`, what: `figure ${n}`, group: "figure" })), { name: "Read me.txt", what: "r", group: null }];
  const { rows, missing } = fileRows(now, rules);
  assert.deepEqual(rows.map((r) => [r.name, r.changed, r.count]), [["Manuscript.pdf", true, undefined], ["Manuscript.docx", true, undefined], ["Fig1.pdf … Fig5.pdf", true, 5], ["Read me.txt", false, undefined]]);
  assert.deepEqual(missing, []);
  assert.deepEqual(fileRows(rules.slice(1), rules).missing.map((r) => r.name), ["Manuscript.pdf"]);
  assert.equal(shortened([{ name: "a", group: "g" }, { name: "b", group: "g" }, { name: "c", group: "g" }]).length, 3, "three stay as they are");
});

test("file names from a pattern, as prose/exporting.py makes them", () => {
  assert.equal(patternName("Fig{n}", 3), "Fig3");
  assert.equal(patternName("{surname}_Fig{n}", 1, "van Lee"), "vanLee_Fig1");
  assert.equal(patternName("{surname}_Fig{n}", 1, ""), "Author_Fig1");
  assert.equal(patternName("Figure", 2), "Figure2", "a pattern without {n} numbered at its end");
  assert.equal(patternName("A/B {n}", 1), "A-B 1");
  assert.equal(namesLike("S{n}_Fig"), "S1_Fig, S2_Fig…");
});
