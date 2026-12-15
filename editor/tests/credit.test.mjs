// The author block's Copy menu and the CRediT block (authorblock.js authorCopy; credit.js,
// creditblock.js): the names as one line, with their numbers, the whole block; the CRediT statement in
// each wording, initials told apart; the ticks following the authors (moves, renames, removals and
// their undo, an older document's ticks by place); the block in the pages and exports, read back,
// and put only where nothing is typed; and which journals have each block.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EditorState } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { authorCopy, blockStyle, authorBlockShown, authorsInText } from "../src/authorblock.js";
import { CREDIT, withAuthorIds, rolesOf, rolesById, withRoles, toggled, followAuthors, initials, distinctInitials, creditSentence,
  creditParagraphs, creditCopy, creditPandoc, wordingOf, journalWording, creditByDefault, typedRoles } from "../src/credit.js";
import { creditPlan, insertCreditTr, findCredit, creditHTML, typedCredit } from "../src/creditblock.js";
import { addSections } from "../src/structure.js";
import { statementText, planStatements } from "../src/statements.js";
import { checkDocument } from "../src/check.js";
import { combineOne } from "../src/combine.js";
import { compareDocs } from "../src/compare.js";
import { blinded } from "../src/submission.js";

const N = schema.nodes;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const h = (text, level = 1) => N.heading.create({ level }, schema.text(text));
const p = (text) => N.paragraph.create(null, text ? schema.text(text) : null);

let n = 0;
const ids = () => `id${n++}`;
const AUTHORS = withAuthorIds([
  { given: "Malcolm W.", family: "Dawes", affiliation: "1,2", corresponding: true, email: "mwd@example.edu" },
  { given: "Ana María", family: "López-Ruiz", affiliation: "2" },
  { given: "Carl", family: "Lee", affiliation: "1" },
], ids);
const AFFS = [{ id: "1", name: "Department of Botany, Example University" }, { id: "2", name: "Genome Center, Example University" }];
const META = { authors: AUTHORS, affiliations: AFFS };
const ticks = (meta, byId) => ({ ...meta, statements: { contributions: withRoles(meta, byId) } });
const ROLES = { [AUTHORS[0].id]: ["conceptualization", "formal_analysis", "writing_original"], [AUTHORS[1].id]: ["supervision", "conceptualization"], [AUTHORS[2].id]: [] };

test("Copy: the names on one line, with their numbers, and the whole block; HTML and plain text", () => {
  const style = blockStyle(null);
  const names = authorCopy(META, style, "names");
  assert.equal(names.text, "Malcolm W. Dawes, Ana María López-Ruiz and Carl Lee");
  assert.equal(names.html, "<p>Malcolm W. Dawes, Ana María López-Ruiz and Carl Lee</p>");
  const marked = authorCopy(META, style, "marked");
  assert.equal(marked.text, "Malcolm W. Dawes¹,²*, Ana María López-Ruiz² and Carl Lee¹");
  assert.equal(marked.html, "<p>Malcolm W. Dawes<sup>1,2*</sup>, Ana María López-Ruiz<sup>2</sup> and Carl Lee<sup>1</sup></p>");
  const full = authorCopy(META, style, "full");
  assert.equal(full.text, ["Malcolm W. Dawes¹,²*, Ana María López-Ruiz², Carl Lee¹", "¹Department of Botany, Example University", "²Genome Center, Example University",
    "*Corresponding author. E-mail: mwd@example.edu"].join("\n"));
  assert.match(full.html, /^<p>Malcolm W\. Dawes<sup>1,2\*<\/sup>, /);
  assert.match(full.html, /<p><sup>2<\/sup>Genome Center, Example University<\/p>/);
  assert.match(full.html, /<a href="mailto:mwd@example\.edu">mwd@example\.edu<\/a>/);
  // (bioRxiv's own punctuation before the last name, and its bold author line, kept)
  const bio = { look: { "authors-in-text": true, "author-block": { last: ", & ", bold: true } } };
  assert.equal(authorCopy(META, blockStyle(bio), "names").text, "Malcolm W. Dawes, Ana María López-Ruiz, & Carl Lee");
  assert.match(authorCopy(META, blockStyle(bio), "full").html, /^<p><b>Malcolm W\. Dawes<\/b><b><sup>1,2\*<\/sup><\/b>/);
  // (one author; none)
  assert.equal(authorCopy({ authors: [AUTHORS[2]], affiliations: AFFS }, style, "names").text, "Carl Lee");
  assert.deepEqual(authorCopy({}, style, "full"), { text: "", html: "" });
  // (special characters escaped in the HTML only)
  const amp = authorCopy({ authors: [{ given: "A&B", family: "<C>" }] }, style, "names");
  assert.equal(amp.text, "A&B <C>");
  assert.equal(amp.html, "<p>A&amp;B &lt;C&gt;</p>");
});

test("CRediT: the statement by author or by role, with initials or full names", () => {
  const meta = ticks(META, ROLES);
  assert.equal(creditSentence(meta, { by: "author", names: "initials" }),
    "M.W.D.: Conceptualization, Formal analysis, Writing – original draft. A.M.L.-R.: Conceptualization, Supervision.");
  assert.equal(creditSentence(meta, { by: "role", names: "initials" }),
    "Conceptualization: M.W.D., A.M.L.-R.; Formal analysis: M.W.D.; Supervision: A.M.L.-R.; Writing – original draft: M.W.D.");
  assert.equal(creditSentence(meta, { by: "author", names: "full" }),
    "Malcolm W. Dawes: Conceptualization, Formal analysis, Writing – original draft. Ana María López-Ruiz: Conceptualization, Supervision.");
  assert.equal(creditSentence(meta, { by: "role", names: "full" }),
    "Conceptualization: Malcolm W. Dawes, Ana María López-Ruiz; Formal analysis: Malcolm W. Dawes; Supervision: Ana María López-Ruiz; Writing – original draft: Malcolm W. Dawes.");
  // (nothing ticked: nothing printed)
  assert.equal(creditSentence(META), "");
  assert.deepEqual(creditParagraphs(META), []);
  // (words typed in Layout ▸ Statements to add after the roles)
  const more = { ...meta, statements: { contributions: { ...meta.statements.contributions, text: "All authors approved the final version." } } };
  assert.deepEqual(creditParagraphs(more), ["M.W.D.: Conceptualization, Formal analysis, Writing – original draft. A.M.L.-R.: Conceptualization, Supervision.",
    "All authors approved the final version."]);
  // (Copy: rich and plain)
  const c = creditCopy(meta, { by: "role", names: "initials" });
  assert.equal(c.text, creditSentence(meta, { by: "role", names: "initials" }));
  assert.equal(c.html, `<p>${c.text.replace(/&/g, "&amp;")}</p>`);
  assert.equal(CREDIT.length, 14);
});

test("CRediT wording: the block's switch, else the journal's rule, else by author with initials", () => {
  assert.deepEqual(journalWording({}), { by: "author", names: "initials" });
  assert.deepEqual(journalWording({ contributions: "credit_list" }), { by: "role", names: "initials" });
  assert.deepEqual(journalWording({ credit: { system: "credit", by: "role", names: "initials" } }), { by: "role", names: "initials" });
  assert.deepEqual(journalWording({ credit: { system: "none", by: "author", names: null } }), { by: "author", names: "initials" });
  const own = { statements: { contributions: { wording: { names: "full" } } } };
  assert.deepEqual(wordingOf(own, { credit: { by: "role" } }), { by: "role", names: "full" });
  assert.deepEqual(wordingOf({ statements: { contributions: { wording: { by: "author" } } } }, { credit: { by: "role" } }), { by: "author", names: "initials" });
});

test("initials two authors share are told apart: more of the family name, then of the given name, then full names", () => {
  assert.deepEqual(distinctInitials([{ given: "Malcolm", family: "Dawes" }, { given: "Mary", family: "Dodd" }, { given: "Li", family: "Wei" }]), ["M.Da.", "M.Do.", "L.W."]);
  assert.deepEqual(distinctInitials([{ given: "Malcolm", family: "Dawes" }, { given: "Mark", family: "Dawes" }]), ["Mal.D.", "Mar.D."]);
  assert.deepEqual(distinctInitials([{ given: "Jane", family: "Smith" }, { given: "Jane", family: "Smith" }]), ["Jane Smith (1)", "Jane Smith (2)"]);
  assert.equal(initials({ given: "Ana María", family: "López-Ruiz" }), "A.M.L.-R.");
  const twins = withAuthorIds([{ given: "Malcolm", family: "Dawes" }, { given: "Mary", family: "Dodd" }], ids);
  const meta = ticks({ authors: twins }, { [twins[0].id]: ["software"], [twins[1].id]: ["software"] });
  assert.equal(creditSentence(meta, { by: "role", names: "initials" }), "Software: M.Da., M.Do.");
});

test("the ticks follow the authors: moved, renamed, removed and put back, added", () => {
  const meta = ticks(META, ROLES);
  // Moved: Carl first, Dawes last
  const moved = { ...meta, authors: [AUTHORS[2], AUTHORS[1], AUTHORS[0]] };
  const m1 = { ...moved, statements: { contributions: followAuthors(moved, meta.authors) } };
  assert.deepEqual(rolesOf(m1), [[], ["conceptualization", "supervision"], ["conceptualization", "formal_analysis", "writing_original"]]);
  assert.deepEqual(m1.statements.contributions.roles, { 1: ["conceptualization", "supervision"], 2: ["conceptualization", "formal_analysis", "writing_original"] });
  // Renamed (the id kept, as Document Info keeps it)
  const renamed = { ...meta, authors: [{ ...AUTHORS[0], given: "Mal" }, AUTHORS[1], AUTHORS[2]] };
  const m2 = { ...renamed, statements: { contributions: followAuthors(renamed, meta.authors) } };
  assert.equal(creditSentence(m2, { by: "author", names: "full" }).split(".")[0], "Mal Dawes: Conceptualization, Formal analysis, Writing – original draft");
  // Removed, then put back (an undo): their ticks come back
  const removed = { ...meta, authors: [AUTHORS[1], AUTHORS[2]] };
  const m3 = { ...removed, statements: { contributions: followAuthors(removed, meta.authors) } };
  assert.deepEqual(rolesOf(m3), [["conceptualization", "supervision"], []]);
  assert.ok(m3.statements.contributions.byId[AUTHORS[0].id], "kept by id for an undo");
  const back = { ...m3, authors: AUTHORS };
  assert.deepEqual(rolesOf({ ...back, statements: { contributions: followAuthors(back, removed.authors) } })[0], ["conceptualization", "formal_analysis", "writing_original"]);
  // Added: a new author with no ticks, the others' kept
  const added = withAuthorIds([...AUTHORS, { given: "Dana", family: "Ng" }], ids);
  const m4 = { ...meta, authors: added, statements: { contributions: followAuthors({ ...meta, authors: added }, AUTHORS) } };
  assert.deepEqual(rolesOf(m4).map((r) => r.length), [3, 2, 0, 0]);
  // A tick, then untick
  const t1 = toggled(m4, added[3].id, "software", true);
  assert.deepEqual(rolesOf({ ...m4, statements: { contributions: t1 } })[3], ["software"]);
  const t2 = toggled({ ...m4, statements: { contributions: t1 } }, added[3].id, "software", false);
  assert.deepEqual(rolesOf({ ...m4, statements: { contributions: t2 } })[3], []);
});

test("an older document: ticks kept by place, authors without ids, read and kept", () => {
  const old = { authors: [{ given: "Ana", family: "López" }, { given: "Li", family: "Wei" }],
    statements: { contributions: { mode: "credit", roles: { 0: ["conceptualization"], 1: ["software", "conceptualization"] }, text: "" } } };
  // (as read before ids: by place)
  assert.deepEqual(rolesOf(old), [["conceptualization"], ["conceptualization", "software"]]);
  // (given ids on opening, as app.load does: the ticks follow by place, then by id)
  const withIds = { ...old, authors: withAuthorIds(old.authors, ids) };
  const c = followAuthors(withIds, []);
  const opened = { ...withIds, statements: { contributions: c } };
  assert.deepEqual(rolesOf(opened), [["conceptualization"], ["conceptualization", "software"]]);
  assert.deepEqual(Object.keys(c.byId).sort(), withIds.authors.map((a) => a.id).sort());
  assert.deepEqual(c.roles, { 0: ["conceptualization"], 1: ["conceptualization", "software"] }, "still by place, for older versions");
  // (an older version that changed the roles by place: read against the list it was made for)
  const edited = { ...opened, statements: { contributions: { mode: "credit", roles: { 1: ["validation"] }, text: "" } } };
  assert.deepEqual(rolesOf({ ...edited, statements: { contributions: followAuthors(edited, opened.authors) } }), [[], ["validation"]]);
  // (ids kept; repeated ids made new)
  const same = withAuthorIds([{ id: "x", given: "A" }, { id: "x", given: "B" }], ids);
  assert.equal(same[0].id, "x");
  assert.notEqual(same[1].id, "x");
  assert.equal(withAuthorIds(same), same, "nothing to change: the same array");
});

test("the block in the pages, the exports and the saved file: the statement as text; read back as the block", () => {
  const meta = ticks(META, ROLES);
  const doc = N.doc.create(null, [N.title.create(null, schema.text("T")), N.author_block.create(), h("Introduction"), p("Text."),
    h("Author contributions"), N.credit_block.create(), h("References")]);
  const pd = docToPandoc(doc, meta, { creditForms: { credit: { system: "credit", by: "role", names: "initials" } } });
  const div = pd.blocks.find((b) => b.t === "Div" && b.c[0][1].includes("prose-credit"));
  assert.ok(div, "a Div.prose-credit");
  assert.deepEqual(div.c[0][2], [["live", "true"], ["wording", "role-initials"]]);
  const words = (b) => b.c.map((x) => (x.t === "Space" ? " " : x.c)).join("");
  assert.equal(words(div.c[1][0]), "Conceptualization: M.W.D., A.M.L.-R.; Formal analysis: M.W.D.; Supervision: A.M.L.-R.; Writing – original draft: M.W.D.");
  // (the block's own switch wins over the journal's)
  const own = { ...meta, statements: { contributions: { ...meta.statements.contributions, wording: { by: "author", names: "full" } } } };
  const pd2 = docToPandoc(doc, own, { creditForms: { credit: { by: "role" } } });
  assert.match(JSON.stringify(pd2), /"Malcolm"/);
  // Saved and opened again: the block, not its text
  const back = pandocToDoc(JSON.parse(JSON.stringify(pd)));
  assert.equal(findCredit(back.doc).length, 1);
  assert.ok(!back.doc.textContent.includes("Conceptualization"));
  // With nothing ticked: an empty Div (nothing printed)
  assert.deepEqual(creditPandoc(META).c[1], []);
  // A version of prose from before the block reads the Div as ordinary paragraphs: no live attribute, no block
  const plain = JSON.parse(JSON.stringify(pd));
  plain.blocks.find((b) => b.t === "Div" && b.c[0][1].includes("prose-credit")).c[0][2] = [];
  const asText = pandocToDoc(plain);
  assert.equal(findCredit(asText.doc).length, 0);
  assert.ok(asText.doc.textContent.includes("Conceptualization: M.W.D."));
  // A live block whose document came without its ticks (information lost or edited by hand): the
  // statement as last written kept as text, not dropped (review 2026-12-07)
  const lost = JSON.parse(JSON.stringify(pd));
  delete lost.meta.statements;
  const kept = pandocToDoc(lost);
  assert.equal(findCredit(kept.doc).length, 0);
  assert.ok(kept.doc.textContent.includes("Conceptualization: M.W.D., A.M.L.-R."));
  // (a Word copy's block, from="word": the block whatever the information, for Combine to compare)
  const word = JSON.parse(JSON.stringify(lost));
  word.blocks.find((b) => b.t === "Div" && b.c[0][1].includes("prose-credit")).c[0][2] = [["live", "true"], ["from", "word"]];
  assert.equal(findCredit(pandocToDoc(word).doc).length, 1);
  // (nothing ticked and nothing written: the block)
  const empty = JSON.parse(JSON.stringify(docToPandoc(doc, META)));
  assert.equal(findCredit(pandocToDoc(empty).doc).length, 1);
});

test("an older document opened: the block goes only into an empty section; typed contributions are kept", () => {
  const ph = new Set(["Who did what (for example CRediT roles, by initials)."]);
  const make = (...under) => N.doc.create(null, [N.title.create(null, schema.text("T")), h("Results"), p("r"), h("Author contributions"), ...under, h("References")]);
  // (nothing under it, or only prose's placeholder, or bioRxiv's starter lines left unfilled: the block)
  for (const under of [[], [p("Who did what (for example CRediT roles, by initials).")], [p("Conceptualization: (authors' initials, e.g. M.W.D.)"), p("Methodology:"), p("Writing - Original Draft:")]]) {
    const st = EditorState.create({ schema, doc: make(...under) });
    assert.equal(creditPlan(st.doc, ph).how, "insert");
    const tr = insertCreditTr(st, ph);
    const out = st.apply(tr).doc;
    assert.equal(findCredit(out).length, 1);
    assert.ok(!out.textContent.includes("Who did what"));
  }
  // (typed: left as it is; Check offers the block beside it)
  const typed = EditorState.create({ schema, doc: make(p("M.D. did the work. A.B. wrote it.")) });
  assert.equal(creditPlan(typed.doc, ph).how, "typed");
  assert.equal(insertCreditTr(typed, ph), null);
  // (bioRxiv's starter lines filled in with initials in brackets: typed, kept; review 2026-12-07)
  const bracketed = EditorState.create({ schema, doc: make(p("Conceptualization: (M.W.D., A.B.)"), p("Methodology:")) });
  assert.equal(creditPlan(bracketed.doc, ph).how, "typed");
  assert.equal(insertCreditTr(bracketed, ph), null);
  // (a block already: nothing; no section: nothing)
  assert.equal(creditPlan(make(N.credit_block.create()), ph).how, "has");
  assert.equal(creditPlan(N.doc.create(null, [N.title.create(), p("x")]), ph).how, "none");
  // An old document's whole round trip: saved form -> opened -> the block in -> saved -> opened, the typed words intact
  const oldDoc = make(p("M.D. did the work."));
  const meta = { authors: [{ given: "M", family: "D" }], statements: { contributions: { mode: "text", text: "M.D. did the work." } } };
  const saved = JSON.parse(JSON.stringify(docToPandoc(oldDoc, meta)));
  const opened = pandocToDoc(saved);
  const st2 = EditorState.create({ schema, doc: opened.doc });
  assert.equal(insertCreditTr(st2, ph), null);
  const again = pandocToDoc(JSON.parse(JSON.stringify(docToPandoc(st2.doc, opened.meta))));
  assert.ok(again.doc.textContent.includes("M.D. did the work."));
  assert.equal(again.meta.statements.contributions.text, "M.D. did the work.");
});

test("roles typed one a line become ticks, only when every line and name reads cleanly", () => {
  const meta = { authors: AUTHORS };
  const got = typedRoles(["Conceptualization: M.W.D., A.M.L.-R.", "Formal Analysis: M.W.D.", "Writing - Review & Editing: C.L.", "Methodology:"], AUTHORS);
  const m = { ...meta, statements: { contributions: withRoles(meta, got.byId) } };
  assert.deepEqual(rolesOf(m), [["conceptualization", "formal_analysis"], ["conceptualization"], ["writing_review"]]);
  assert.equal(typedRoles(["Conceptualization: X.Y."], AUTHORS), null, "a name that isn't an author's");
  assert.equal(typedRoles(["M.D. did everything."], AUTHORS), null, "not a role line");
  assert.equal(typedRoles(["Conceptualization:", "Methodology: (initials)"], AUTHORS), null, "nothing filled in");
  const doc = N.doc.create(null, [N.title.create(), h("Author contributions"), p("Conceptualization: M.W.D."), p("Software: C.L.")]);
  assert.ok(typedCredit(doc, meta));
});

test("a journal's required sections added: the Author contributions with the CRediT block where it has it by default", () => {
  const spec = { back: [["author_contributions", "Author contributions", { required: true, hint: "Who did what." }]] };
  const st = EditorState.create({ schema, doc: N.doc.create(null, [N.title.create(), h("Results"), p("r")]) });
  assert.equal(findCredit(st.apply(addSections(st, spec, { credit: true })).doc).length, 1);
  const plain = st.apply(addSections(st, spec)).doc;
  assert.equal(findCredit(plain).length, 0);
  assert.ok(plain.textContent.includes("Who did what."));
});

test("the editor's grid: the authors across, the 14 roles down, the ticks, the statement as printed", () => {
  const meta = ticks(META, ROLES);
  const info = { meta, forms: {}, journal: "Nature", wording: { by: "author", names: "initials" }, journalWording: { by: "author", names: "initials" }, system: "none" };
  const html = creditHTML(info);
  assert.equal((html.match(/type="checkbox"/g) || []).length, 14 * 3);
  assert.equal((html.match(/checked/g) || []).length, 5);
  assert.match(html, /<th class="cr-author" data-author="0" title="Malcolm W\. Dawes/);
  assert.match(html, /M\.W\.D\.: Conceptualization, Formal analysis/);
  assert.match(html, /data-tip-name="Copy"/);
  assert.match(creditHTML({ ...info, meta: {} }), /Add the authors in Document Info/);
  assert.match(creditHTML({ ...info, meta: META }), /Nothing ticked yet/);
  assert.match(creditHTML({ ...info, system: "other", journal: "PNAS" }), /PNAS asks for its own contribution categories/);
});

test("the statements entered once: the CRediT block counts as the contributions written; the submission form gets its words", () => {
  const meta = ticks(META, ROLES);
  const forms = { credit: { system: "credit", by: "role", names: "initials" } };
  assert.deepEqual(statementText(meta, "contributions", forms), [creditSentence(meta, { by: "role", names: "initials" })]);
  const doc = N.doc.create(null, [N.title.create(), h("Author contributions"), N.credit_block.create()]);
  const spec = { back: [["author_contributions", "Author contributions", {}]] };
  assert.equal(planStatements(doc, meta, spec, forms).find((s) => s.key === "contributions").how, "same");
});

test("Check: roles ticked for everyone; the block offered beside typed contributions", () => {
  const journal = { name: "Nature", structure: null, statements: { credit: { system: "none" } } };
  const doc = N.doc.create(null, [N.title.create(null, schema.text("T")), h("Author contributions"), N.credit_block.create()]);
  const texts = (c) => checkDocument(c).map((i) => i.text);
  assert.ok(texts({ doc, journal, meta: META }).some((t) => /No CRediT roles are ticked/.test(t)));
  assert.ok(texts({ doc, journal, meta: ticks(META, ROLES) }).some((t) => /No CRediT role ticked for Carl Lee/.test(t)));
  const typed = N.doc.create(null, [N.title.create(null, schema.text("T")), h("Author contributions"), p("M.D. did the work.")]);
  const issue = checkDocument({ doc: typed, journal, meta: META }).find((i) => /A CRediT block beside them/.test(i.text));
  assert.equal(issue.fix.key, "insertCredit");
  // (PNAS's own system: not offered)
  const pnas = { ...journal, name: "PNAS", statements: { credit: { system: "other" } } };
  assert.ok(!texts({ doc: typed, journal: pnas, meta: META }).some((t) => /CRediT/.test(t)));
});

test("Combine, Compare and the blinded copy keep the block, and don't crash", () => {
  const make = (extra) => N.doc.create(null, [N.title.create(null, schema.text("T")), N.author_block.create(), h("Results"), p(extra),
    h("Author contributions"), N.credit_block.create()]);
  const res = combineOne(make("base text"), make("base text"), make("base text, changed"), { author: "Li Wei" });
  assert.equal(findCredit(res.doc).length, 1);
  // (theirs from Word, the block's text unchanged: read back as the block, so not a change)
  const cmp = compareDocs(make("one"), make("two"), { author: "A" });
  assert.equal(findCredit(cmp.doc).length, 1);
  const b = blinded(make("x"));
  assert.equal(findCredit(b.doc).length, 0, "the contributions name the authors: out of a blinded copy");
});

test("which journals have each block: the author block in every journal but a thesis or letter; CRediT where it uses it, where it has no system, and bioRxiv", () => {
  const data = JSON.parse(fs.readFileSync(path.join(HERE, "..", "..", "prose", "data", "contributions.json"), "utf8"));
  const expected = { credit: ["biorxiv_monroe", "cell", "molecular_plant", "plant_cell", "plos_genetics", "science"],
    none: ["general", "g3", "genetics", "genome_biology", "genome_research", "heredity", "horticulture_research", "mbe", "nature", "new_phytologist", "plant_journal"],
    other: ["pnas"] };
  for (const [sys, keys] of Object.entries(expected)) for (const k of keys) {
    assert.equal(data[k].system, sys, k);
    assert.equal(creditByDefault({ key: k, statements: { credit: data[k] } }), sys !== "other", k);
    if (k !== "general") assert.ok(data[k].url && data[k].read, `${k}: its source`);
    assert.ok(authorBlockShown({ key: k }), k);
  }
  assert.equal(creditByDefault({ thesis: true, statements: {} }), false);
  assert.equal(creditByDefault({ letter: true, statements: {} }), false);
  assert.equal(authorBlockShown({ thesis: true }), false);
  assert.equal(authorBlockShown({ letter: true }), false);
  // (printed in the text only where the template says so: bioRxiv's)
  assert.equal(authorsInText({ look: { "authors-in-text": true } }), true);
  assert.equal(authorsInText({ look: {} }), false);
});
