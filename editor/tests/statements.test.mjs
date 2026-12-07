// Statements entered once (statements.js): worded from the document's information, in each
// journal's form, and written under its headings, where it has them
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { initials, listOf, contributionText, fundingText, competingText, planStatements, writeStatements, hasStatements } from "../src/statements.js";

const N = schema.nodes;
const h = (text, level = 1) => N.heading.create({ level }, schema.text(text));
const p = (text) => N.paragraph.create(null, schema.text(text));
const outline = (doc) => { const out = []; doc.forEach((n) => out.push(n.type === N.heading ? `#${n.textContent}` : n.type === N.credit_block ? "[CRediT block]" : n.textContent)); return out; };

const META = {
  authors: [{ given: "Ana María", family: "López-Ruiz" }, { given: "Matthew", family: "Davis" }, { given: "Li", family: "Wei" }],
  statements: {
    contributions: { mode: "credit", roles: { 0: ["conceptualization", "writing_original"], 1: ["conceptualization", "writing_original"], 2: ["software"] }, text: "" },
    funding: { grants: [{ funder: "the National Science Foundation", number: "IOS-1", recipient: "A.M.L.-R." },
      { funder: "the National Science Foundation", number: "IOS-2", recipient: "M.D." }, { funder: "the USDA", number: "", recipient: "" }], text: "" },
    competing: { none: true, text: "" },
    data: "Reads are at the SRA under PRJNA1.\n\nTables are in Dryad.",
    ai: "No generative AI was used.",
  },
};

test("initials and lists", () => {
  assert.equal(initials(META.authors[0]), "A.M.L.-R.");
  assert.equal(initials({ given: "li", family: "wei" }), "L.W.");
  assert.equal(listOf(["a"]), "a");
  assert.equal(listOf(["a", "b"]), "a and b");
  assert.equal(listOf(["a", "b", "c"]), "a, b and c");
  assert.equal(listOf(["a", "b", "c"], true), "a, b, and c");
});

test("contributions: as sentences, as a CRediT list, or as typed", () => {
  assert.deepEqual(contributionText(META), ["A.M.L.-R. and M.D. conceived the study and wrote the first draft. L.W. wrote the software."]);
  assert.deepEqual(contributionText(META, "credit_list"),
    ["Conceptualization: A.M.L.-R., M.D.; Software: L.W.; Writing – original draft: A.M.L.-R., M.D."]);
  const typed = { ...META, statements: { contributions: { mode: "text", roles: META.statements.contributions.roles, text: "Everyone did everything." } } };
  assert.deepEqual(contributionText(typed, "credit_list"), ["Everyone did everything."]);
  const all = { authors: META.authors, statements: { contributions: { mode: "credit", roles: { 0: ["supervision"], 1: ["supervision"], 2: ["supervision"] } } } };
  assert.deepEqual(contributionText(all), ["All authors supervised the work."]);
  assert.deepEqual(contributionText({ authors: META.authors, statements: { contributions: { mode: "credit", roles: {} } } }), []);
});

test("funding and competing interests", () => {
  assert.deepEqual(fundingText(META), ["This work was supported by the National Science Foundation (IOS-1 to A.M.L.-R.; IOS-2 to M.D.) and the USDA."]);
  assert.deepEqual(fundingText({ statements: { funding: { grants: [], text: "No funding." } } }), ["No funding."]);
  assert.deepEqual(competingText(META), ["The authors declare no competing interests."]);
  assert.deepEqual(competingText({ statements: { competing: { none: true, text: "M.D. holds a patent" } } }), ["M.D. holds a patent."]);
  assert.deepEqual(competingText({}), []);
  assert.equal(hasStatements(META), true);
  assert.equal(hasStatements({ authors: META.authors }), false);
});

const SPEC = {
  front: [], body: [["introduction", "Introduction"], ["results", "Results"]],
  back: [["references", "References"], ["data_availability", "Data and code availability", { required: true }], ["acknowledgements", "Acknowledgements"],
    ["author_contributions", "Author contributions"], ["competing_interests", "Declaration of interests"]],
  omit: ["funding"],
};
const DOC = () => N.doc.create(null, [N.title.create(null, schema.text("T")), h("Introduction"), p("i"), h("Results"), p("r"),
  h("References"), h("Conflict of interest"), p("None so far, typed by hand."), p("A second paragraph.")]);

test("written under the journal's headings: replaced where there, added in its order, left out where it has none", () => {
  const state = EditorState.create({ doc: DOC(), schema });
  const plan = planStatements(state.doc, META, SPEC, { contributions: "credit_list" });
  assert.deepEqual(plan.map((s) => [s.key, s.how, s.name]), [
    ["contributions", "add", "Author contributions"], ["funding", "left out", "Funding"], ["competing", "replace", "Declaration of interests"],
    ["data", "add", "Data and code availability"], ["ai", "left out", "Declaration of generative AI use"]]);
  const tr = writeStatements(state, META, SPEC, { contributions: "credit_list" });
  assert.deepEqual(outline(tr.doc), ["T", "#Introduction", "i", "#Results", "r", "#References",
    "#Data and code availability", "Reads are at the SRA under PRJNA1.", "Tables are in Dryad.",
    // (CRediT roles ticked: the CRediT block, which prints them in the journal's wording, since 6 Dec 2026)
    "#Author contributions", "[CRediT block]",
    "#Conflict of interest", "The authors declare no competing interests."]);
  // Done again: nothing to change
  const after = state.apply(tr);
  assert.equal(writeStatements(after, META, SPEC, { contributions: "credit_list" }), null);
  assert.ok(planStatements(after.doc, META, SPEC, { contributions: "credit_list" }).every((s) => s.how === "same" || s.how === "left out"));
  // Another journal's form: the block stays (it words itself for each journal)
  assert.equal(writeStatements(after, META, SPEC, {}), null);
  // The contributions typed as words: written as text, the old way
  const typed = { ...META, statements: { ...META.statements, contributions: { mode: "text", text: "A.M.L.-R. did it all." } } };
  const t2 = writeStatements(state, typed, SPEC, {});
  assert.ok(outline(t2.doc).includes("A.M.L.-R. did it all."));
});

test("with no journal structure, the statements go before the references and above a supplement", () => {
  const doc = N.doc.create(null, [N.title.create(null, schema.text("T")), h("Introduction"), p("i"), h("References"),
    N.supplement.create(null, [p("s")])]);
  const tr = writeStatements(EditorState.create({ doc, schema }), { statements: { data: "At Dryad." } }, null);
  assert.deepEqual(outline(tr.doc).slice(0, 5), ["T", "#Introduction", "i", "#Data availability", "At Dryad."]);
  assert.equal(tr.doc.lastChild.type, N.supplement);
});

test("an AI declaration goes where the journal has it: its own section, the methods' end, or with the acknowledgements", () => {
  const meta = { statements: { ai: "ChatGPT was used to edit the text.", acknowledgements: "We thank the field crew." } };
  const doc = () => N.doc.create(null, [N.title.create(null, schema.text("T")), h("Introduction"), p("i"), h("Methods"), p("m"), h("References")]);
  const spec = { front: [], body: [["introduction", "Introduction"], ["methods", "Methods"]], back: [["references", "References"], ["acknowledgements", "Acknowledgements"]] };
  // In the methods
  let state = EditorState.create({ doc: doc(), schema });
  let tr = writeStatements(state, meta, spec, { ai: "methods" });
  assert.deepEqual(outline(tr.doc), ["T", "#Introduction", "i", "#Methods", "m", "ChatGPT was used to edit the text.", "#References", "#Acknowledgements", "We thank the field crew."]);
  assert.equal(writeStatements(state.apply(tr), meta, spec, { ai: "methods" }), null);
  // With the acknowledgements
  tr = writeStatements(state, meta, spec, { ai: "acknowledgements" });
  assert.deepEqual(outline(tr.doc).slice(-3), ["#Acknowledgements", "We thank the field crew.", "ChatGPT was used to edit the text."]);
  assert.equal(writeStatements(state.apply(tr), meta, spec, { ai: "acknowledgements" }), null);
  // A section of its own, where the journal has one
  const own = { ...spec, back: [...spec.back, ["ai_declaration", "Declaration of generative AI and AI-assisted technologies in the writing process"]] };
  tr = writeStatements(state, meta, own, { ai: "methods" });
  assert.ok(outline(tr.doc).includes("#Declaration of generative AI and AI-assisted technologies in the writing process"));
  // Nowhere said: it stays with the document's information
  assert.deepEqual(planStatements(state.doc, meta, spec, {}).find((s) => s.key === "ai").how, "left out");
});
