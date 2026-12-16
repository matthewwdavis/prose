// The author block under the title, made from Document Info (authorblock.js): affiliations numbered by
// first appearance, the lines as pandoc and the editor have them, the ORCID list kept out of every
// export unless a Word copy asks for the co-authors' table, typed lines read in once (order as typed),
// a co-author's filled-in table taken back into Document Info, and Document Info's lists reordered.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { schema } from "../src/schema.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { numbering, blockLines, blockPandoc, blockStyle, printedMeta, orcidLines, mergeTyped, typedToMigrate, migrationNote,
  takeCoauthorRows, takenNote, moved, findBlock, blockPlace, authorsInText, infoOf, blockHTML, blockMisplaced, moveBlockUp, keptAll, authorBlockPlugin } from "../src/authorblock.js";
import { typedAuthors, authorParagraphs, abstractIntoSection } from "../src/switching.js";
import { EditorState, AllSelection, TextSelection, Selection } from "prosemirror-state";
import { combineOne } from "../src/combine.js";
import { blinded } from "../src/submission.js";
import { formFields } from "../src/formfields.js";

const N = schema.nodes, M = schema.marks;
const t = (s, marks) => schema.text(s, marks);
const sup = (s) => t(s, [M.superscript.create()]);
const BIORXIV = { name: "bioRxiv (house style)", look: { "authors-in-text": true, "author-block": { last: ", & ", correspondence: "*Correspondence to: ", correspondenceLast: ", & " } } };
const line = (l) => l.runs.map((r) => (r.sup ? `^${r.text}^` : r.text)).join("");
const json = (x) => JSON.stringify(x);

const META = {
  authors: [
    { given: "Ana", family: "Lopez", affiliation: "1", corresponding: true, email: "ana@example.edu", orcid: "0000-0002-1825-0097" },
    { given: "Li", family: "Wei", affiliation: "3,1" },
    { given: "Sam", family: "Kerr", affiliation: "2", corresponding: "true", email: "sam@example.edu" },
  ],
  affiliations: [{ id: "1", name: "Department of Roots" }, { id: "2", name: "Department of Shoots" }, { id: "3", name: "Department of Leaves" }, { id: "4", name: "Nobody's Institute" }],
};

test("affiliations are numbered by first appearance, an author's own in order; one no author has isn't printed", () => {
  const nb = numbering(META);
  assert.deepEqual(nb.authors.map((a) => a.sup), [[1], [1, 2], [3]], "Leaves first appears with Li Wei: 2; Shoots 3");
  assert.deepEqual(nb.affiliations.map((f) => [f.n, f.name]), [[1, "Department of Roots"], [2, "Department of Leaves"], [3, "Department of Shoots"]]);
  assert.deepEqual(nb.unused, [3], "Nobody's Institute: not printed");
  assert.deepEqual(nb.emails, ["ana@example.edu", "sam@example.edu"]);
  // (no author with an affiliation: all printed, without numbers)
  const none = numbering({ authors: [{ given: "Ana", family: "Lopez" }], affiliations: [{ id: "1", name: "A" }, { id: "2", name: "B" }] });
  assert.deepEqual(none.affiliations.map((f) => [f.n, f.name]), [[null, "A"], [null, "B"]]);
  // (the order changes, and the numbers follow it)
  const swapped = { ...META, authors: [META.authors[2], META.authors[0], META.authors[1]] };
  assert.deepEqual(numbering(swapped).affiliations.map((f) => [f.n, f.name]), [[1, "Department of Shoots"], [2, "Department of Roots"], [3, "Department of Leaves"]]);
  // (Document Info renumbered as printed: the title page's lines, the Submission Form)
  const p = printedMeta(META);
  assert.deepEqual(p.authors.map((a) => a.affiliation), ["1", "1,2", "3"]);
  assert.deepEqual(p.affiliations.map((f) => `${f.id} ${f.name}`), ["1 Department of Roots", "2 Department of Leaves", "3 Department of Shoots"]);
  assert.match(authorParagraphs(META)[0].textContent, /Li Wei1,2, Sam Kerr3\*/);
  const form = formFields({ doc: N.doc.create(null, [N.paragraph.create()]), meta: META });
  assert.equal(form.find((g) => g.group === "Authors").fields.find((f) => f.label === "Affiliations").text, "1. Department of Roots\n2. Department of Leaves\n3. Department of Shoots");
});

test("the block's lines in the template's punctuation: names, affiliations, the correspondence line", () => {
  const lines = blockLines(META, blockStyle(BIORXIV));
  assert.deepEqual(lines.map((l) => l.role), ["author", "affiliation", "affiliation", "affiliation", "correspondence"]);
  assert.equal(line(lines[0]), "Ana Lopez^1*^, Li Wei^1,2^, & Sam Kerr^3*^");
  assert.equal(line(lines[2]), "^2^Department of Leaves");
  assert.equal(line(lines[4]), "*Correspondence to: ana@example.edu, & sam@example.edu");
  // (another template: plain commas, Word's correspondence line)
  const plain = blockLines(META, blockStyle({ look: {} }));
  assert.equal(line(plain[0]), "Ana Lopez^1*^, Li Wei^1,2^, Sam Kerr^3*^");
  assert.equal(line(plain[4]), "*Corresponding authors. E-mail: ana@example.edu, sam@example.edu");
  assert.equal(blockLines({ authors: [] }).length, 0);
  // (the author line in bold, where the template has it so: bioRxiv's)
  const bold = blockStyle({ look: { "author-block": { bold: true } } });
  assert.ok(blockLines(META, bold)[0].runs.every((r) => r.bold) && !blockLines(META, bold)[1].runs.some((r) => r.bold));
  assert.equal(blockPandoc(META, bold).c[1][0].c[0].t, "Strong");
  assert.match(blockHTML({ meta: META, style: bold }), /<b><span data-author="0">Ana Lopez<\/span><\/b><b><sup data-author="0">1\*<\/sup><\/b>/);
  assert.ok(authorsInText(BIORXIV) && !authorsInText({ look: {} }) && !authorsInText({ ...BIORXIV, thesis: true }));
});

const titled = (...rest) => N.doc.create(null, [N.title.create(null, t("Roots in shade")), ...rest,
  N.heading.create({ level: 1 }, t("Introduction")), N.paragraph.create(null, t("Roots grew."))]);

test("in the pages and exports: the block's lines in a Div.prose-authors; the ORCID list never, unless asked for", () => {
  const doc = titled(N.author_block.create());
  const style = blockStyle(BIORXIV);
  const pd = docToPandoc(doc, META, { authorStyle: style });
  assert.equal(pd.blocks[0].t, "Div");
  assert.deepEqual(pd.blocks[0].c[0], ["", ["prose-authors"], [["live", "true"], ["roles", "author affiliation affiliation affiliation correspondence"]]]);
  assert.match(json(pd.blocks[0]), /"Lopez"/);
  assert.match(json(pd.blocks[0]), /mailto:ana@example.edu/);
  // (the text has no ORCID iD: the pages, PDF, LaTeX and Word print none; the metadata keeps Document
  // Info whole, which no template prints ORCIDs from: test_author_block.py)
  assert.doesNotMatch(json(pd.blocks), /0000-0002-1825-0097|ORCID/, "no ORCID iD in the pages, PDF, LaTeX or Word by default");
  assert.doesNotMatch(json(pd), /prose-coauthor-details/);
  // (a journal that prints the authors itself: left out)
  assert.doesNotMatch(json(docToPandoc(doc, META, { authorBlockOut: true }).blocks), /Lopez/);
  assert.doesNotMatch(json(docToPandoc(doc, META, { part: "supplement" }).blocks), /Lopez/);
  // (asked for: the co-authors' table after the block, every author, blank where Document Info has none)
  const asked = docToPandoc(doc, META, { authorStyle: style, coauthorDetails: true });
  assert.equal(asked.blocks[1].t, "Div");
  assert.deepEqual(asked.blocks[1].c[0][1], ["prose-coauthor-details"]);
  const rows = JSON.parse(asked.blocks[1].c[0][2].find(([k]) => k === "rows")[1]);
  assert.deepEqual(rows, [{ name: "Ana Lopez", orcid: "0000-0002-1825-0097", email: "ana@example.edu" }, { name: "Li Wei", orcid: "", email: "" }, { name: "Sam Kerr", orcid: "", email: "sam@example.edu" }]);
  // (a journal that prints Document Info's authors: the table first, prose.lua puts it after them)
  const nature = docToPandoc(titled(), META, { coauthorDetails: true });
  assert.deepEqual(nature.blocks[0].c[0][1], ["prose-coauthor-details"]);
  // (saved and opened again: the block, made from Document Info again)
  const back = pandocToDoc(docToPandoc(doc, META));
  assert.equal(back.doc.child(1).type, N.author_block);
  assert.ok(findBlock(back.doc));
  assert.equal(pandocToDoc(asked).doc.textContent.includes("For co-authors"), false);
  // (the blinded manuscript has no block)
  assert.equal(findBlock(blinded(doc).doc), null);
});

test("in the editor: the lines, a click target for each author and affiliation, and the ORCID list for you", () => {
  const html = blockHTML({ meta: META, style: blockStyle(BIORXIV) });
  assert.match(html, /<span data-author="1">Li Wei<\/span><sup data-author="1">1,2<\/sup>/);
  assert.match(html, /<sup data-aff="2">2<\/sup><span data-aff="2">Department of Leaves<\/span>/);
  assert.match(html, /ORCIDs \(not printed\)/);
  assert.match(html, /Ana Lopez: <b>0000-0002-1825-0097<\/b>/);
  assert.match(html, /Li Wei: <span class="ab-blank">—<\/span>/);
  assert.deepEqual(orcidLines(META).map((o) => o.orcid), ["0000-0002-1825-0097", "", ""]);
  assert.match(blockHTML({ meta: {}, style: blockStyle(BIORXIV) }), /made from Document Info: click to add them/);
});

// A typed block like a real draft's: the author line reordered by hand (so its numbers are out of
// first-appearance order), the ORCID list in another order, a short name in it, two blanks
const TYPED_META = {
  authors: [
    { given: "Ana", family: "Lopez", affiliation: "1", corresponding: true, email: "ana@example.edu", orcid: "0000-0001-0000-0001" },
    { given: "Bo", family: "Chen", affiliation: "2", corresponding: false, orcid: "0000-0001-0000-0002" },
    { given: "Cy", family: "Diaz", affiliation: "3", corresponding: false, orcid: "0000-0001-0000-0003" },
    { given: "Benjamin K.", family: "Orton", affiliation: "1", corresponding: true, email: "bko@example.edu", orcid: "0000-0001-0000-0004" },
    { given: "Dee", family: "Evans", affiliation: "1", corresponding: false },
  ],
  affiliations: [{ id: 1, name: "Department of Plant Sciences, Example University" }, { id: 2, name: "Department of Plant Biology, Example University" },
    { id: 3, name: "Department of Plant Pathology, Example University" }],
  "short-title": "Roots in shade",
};
const typedDoc = () => N.doc.create(null, [
  N.title.create(null, t("Roots in shade")),
  N.paragraph.create(null, [t("Ana Lopez"), sup("1*"), t(", Cy Diaz"), sup("3"), t(", Bo Chen"), sup("2"), t(", Benjamin K. Orton"), sup("1*"), t(", & Dee Evans"), sup("1")]),
  N.paragraph.create(null, [sup("1"), t("Department of Plant Sciences, Example University")]),
  N.paragraph.create(null, [sup("2"), t("Department of Plant Biology, Example University")]),
  N.paragraph.create(null, [sup("3"), t("Department of Plant Pathology, Example University")]),
  N.paragraph.create(null, [t("*Correspondence to: "), t("ana@example.edu", [M.link.create({ href: "mailto:ana@example.edu" })]), t(", & "), t("bko@example.edu", [M.link.create({ href: "mailto:bko@example.edu" })])]),
  N.paragraph.create(null, t("ORCIDs:")),
  N.paragraph.create(null, [t("Cy Diaz: "), t("0000-0001-0000-0003", [M.strong.create()])]),
  N.paragraph.create(null, [t("Ana Lopez: "), t("0000-0001-0000-0001", [M.strong.create()])]),
  N.paragraph.create(null, t("Dee Evans:")),
  N.paragraph.create(null, [t("Ben K. Orton: "), t("0000-0001-0000-0004", [M.strong.create()])]),
  N.heading.create({ level: 1 }, t("Abstract")), N.paragraph.create(null, t("Roots grew.")),
]);

test("typed lines read in once: the order as typed, affiliations renumbered by first appearance, e-mails and ORCID iDs merged", () => {
  const doc = typedDoc();
  const typed = typedToMigrate(doc);
  assert.ok(typed);
  const res = mergeTyped(typed, TYPED_META);
  const meta = { ...TYPED_META, ...res.info };
  assert.deepEqual(meta.authors.map((a) => a.family), ["Lopez", "Diaz", "Chen", "Orton", "Evans"], "the typed order");
  const lines = blockLines(meta, blockStyle(BIORXIV));
  assert.equal(line(lines[0]), "Ana Lopez^1*^, Cy Diaz^2^, Bo Chen^3^, Benjamin K. Orton^1*^, & Dee Evans^1^");
  assert.deepEqual(lines.filter((l) => l.role === "affiliation").map(line), ["^1^Department of Plant Sciences, Example University",
    "^2^Department of Plant Pathology, Example University", "^3^Department of Plant Biology, Example University"]);
  assert.equal(line(lines.at(-1)), "*Correspondence to: ana@example.edu, & bko@example.edu", "the correspondence line kept");
  // (ORCID iDs: typed, "Ben K." found as Benjamin K.; Bo Chen's from Document Info, the typed list lacking it)
  assert.deepEqual(meta.authors.map((a) => a.orcid || ""), ["0000-0001-0000-0001", "0000-0001-0000-0003", "0000-0001-0000-0002", "0000-0001-0000-0004", ""]);
  assert.equal(meta["short-title"], "Roots in shade", "the rest of Document Info kept");
  assert.equal(res.authors, 5);
  assert.equal(res.affiliations, 3);
  assert.equal(migrationNote(res), "The author lines are now made from Document Info: 5 authors, 3 affiliations. Undo puts the typed lines back.");
  assert.ok(res.differences.some((d) => /order/.test(d)), "the order change said");
  // (a difference: the typed ORCID wins, and it's said)
  const other = mergeTyped(typed, { ...TYPED_META, authors: TYPED_META.authors.map((a) => (a.family === "Diaz" ? { ...a, orcid: "0000-0009-9999-9999" } : a)) });
  assert.equal(other.info.authors.find((a) => a.family === "Diaz").orcid, "0000-0001-0000-0003");
  assert.ok(other.differences.some((d) => /Cy Diaz: ORCID typed 0000-0001-0000-0003, Document Info had 0000-0009-9999-9999/.test(d)));
  // (an author in Document Info but not typed: left out, and said)
  const extra = mergeTyped(typed, { ...TYPED_META, authors: [...TYPED_META.authors, { given: "Gone", family: "Away" }] });
  assert.deepEqual(extra.dropped, ["Gone Away"]);
  // (an affiliation only Document Info has, which no one has now: left out, and said)
  const aff = mergeTyped(typed, { ...TYPED_META, affiliations: [...TYPED_META.affiliations, { id: 4, name: "Old Institute" }] });
  assert.equal(aff.affiliations, 3);
  assert.ok(aff.differences.some((d) => /left out: “Old Institute”/.test(d)));
  // (where the block goes: after the title; with the block there, nothing to read in)
  assert.equal(blockPlace(doc), doc.firstChild.nodeSize);
  assert.equal(typedToMigrate(titled(N.author_block.create())), null);
});

// The authors print straight after the title, before the abstract (22 Nov 2026: his bioRxiv draft had
// the block under its "Abstract" section, the box made a section before the block went in)
test("the block under the abstract moves back under the title; a box made a section goes after the block", () => {
  const h = (text) => N.heading.create({ level: 1 }, t(text));
  const p = (text) => N.paragraph.create(null, t(text));
  const names = (doc) => { const out = []; doc.forEach((n) => out.push(n.type === N.heading ? `#${n.textContent}` : n.type.name)); return out; };
  const wrong = N.doc.create(null, [N.title.create(null, t("Roots")), h("Abstract"), p("Roots grew."), p("And more."), N.author_block.create(), h("Introduction"), p("Text.")]);
  assert.ok(blockMisplaced(wrong));
  const state = EditorState.create({ doc: wrong });
  const fixed = state.apply(moveBlockUp(state.tr)).doc;
  assert.deepEqual(names(fixed), ["title", "author_block", "#Abstract", "paragraph", "paragraph", "#Introduction", "paragraph"]);
  assert.equal(blockMisplaced(fixed), null);
  assert.equal(moveBlockUp(EditorState.create({ doc: fixed }).tr), null);
  // (the abstract box, the block after it as blockPlace puts it: the box made a section goes after the block)
  const boxed = N.doc.create(null, [N.title.create(null, t("Roots")), N.abstract.create(null, [p("Roots grew.")]), N.author_block.create(), h("Introduction"), p("Text.")]);
  assert.equal(blockMisplaced(boxed), null);
  const bs = EditorState.create({ doc: boxed });
  const section = bs.apply(abstractIntoSection(bs)).doc;
  assert.deepEqual(names(section), ["title", "author_block", "#Abstract", "paragraph", "#Introduction", "paragraph"]);
  assert.equal(blockMisplaced(section), null);
});

// A real manuscript (a copy: never the file itself), when PROSE_TEST_DRAFT names a .prose/.pwf file
// on this computer. It keeps changing, so what's checked is the rule, not today's order: the typed
// order kept, the affiliations numbered by first appearance in it, the correspondence line, the
// ORCID iDs merged
const DRAFT = process.env.PROSE_TEST_DRAFT || "";
test("a real draft's typed block, read in from a copy: the typed order, affiliations by first appearance", { skip: !(DRAFT && fs.existsSync(DRAFT)) && "no draft named in PROSE_TEST_DRAFT" }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "prose-ab-"));
  const copy = path.join(dir, "draft_copy.prose");
  fs.copyFileSync(DRAFT, copy);
  const pd = JSON.parse(execFileSync("unzip", ["-p", copy, "document.json"], { maxBuffer: 64 << 20 }).toString("utf8"));
  fs.rmSync(dir, { recursive: true });
  const { doc, meta } = pandocToDoc(pd);
  const typed = typedToMigrate(doc);
  if (!typed) return;   // (he has made the block already)
  const res = mergeTyped(typed, meta);
  const after = { ...meta, ...res.info };
  // (the order as typed: the names in the typed line, in turn)
  const typedLine = typed.paragraphs[0].textContent;
  const at = after.authors.map((a) => typedLine.indexOf(`${a.given} ${a.family}`));
  assert.ok(at.every((k, i) => k >= 0 && (!i || k > at[i - 1])), "Document Info in the typed order");
  // (numbers by first appearance: each new one is the next)
  const nb = numbering(after);
  let seen = 0;
  for (const a of nb.authors) for (const n of a.sup) { assert.ok(n <= seen + 1); seen = Math.max(seen, n); }
  assert.ok(nb.affiliations.length >= 1);
  assert.deepEqual(nb.affiliations.map((f) => f.n), nb.affiliations.map((f, i) => i + 1));
  const lines = blockLines(after, blockStyle(BIORXIV));
  assert.match(line(lines[0]), /^\S.*\^[0-9,*]+\^$/);
  assert.match(line(lines.at(-1)), /^\*Correspondence to: \S+@\S+/);
  // (every ORCID iD typed is in Document Info)
  assert.ok(orcidLines(after).filter((o) => o.orcid).length >= 1);
  assert.ok(res.authors >= 1);
});

test("a co-author's filled-in table: blanks filled in Document Info, differences kept as yours and said", () => {
  const rows = [{ name: "Li Wei", orcid: "https://orcid.org/0000-0003-1111-2222", email: "li@example.edu" }, { name: "Sam Kerr", orcid: "0000-0003-3333-4444", email: "other@example.edu" },
    { name: "Ana Lopez", orcid: "0000-0002-1825-0098", email: "" }, { name: "Nobody Here", orcid: "0000-0003-5555-6666", email: "" }];
  const res = takeCoauthorRows(rows, META);
  const a = (fam) => res.info.authors.find((x) => x.family === fam);
  assert.equal(a("Wei").orcid, "0000-0003-1111-2222");
  assert.equal(a("Wei").email, "li@example.edu");
  assert.equal(a("Kerr").orcid, "0000-0003-3333-4444");
  assert.equal(a("Kerr").email, "sam@example.edu", "yours kept");
  assert.equal(a("Lopez").orcid, "0000-0002-1825-0097", "yours kept");
  assert.equal(res.orcids, 2);
  assert.equal(res.emails, 1);
  assert.deepEqual(res.unmatched, ["Nobody Here"]);
  assert.match(takenNote(res, "Kevin Morimoto’s copy"), /^2 ORCIDs and 1 e-mail added from Kevin Morimoto’s copy; 2 details differ from yours, yours kept/);
  assert.equal(takeCoauthorRows([{ name: "Li Wei", orcid: "", email: "" }], META).info, null, "nothing new");
  assert.equal(takenNote(takeCoauthorRows([{ name: "Li Wei", orcid: "0000-0003-1111-2222" }], META), "the co-author table"), "1 ORCID added from the co-author table");
  assert.deepEqual(Object.keys(infoOf(META)), ["authors", "affiliations"]);
});

test("Document Info's lists reordered: an item moved up, down, to the ends", () => {
  const xs = ["a", "b", "c", "d"];
  assert.deepEqual(moved(xs, 2, 1), ["a", "c", "b", "d"]);
  assert.deepEqual(moved(xs, 0, 3), ["b", "c", "d", "a"]);
  assert.deepEqual(moved(xs, 3, 0), ["d", "a", "b", "c"]);
  assert.deepEqual(moved(xs, 1, 99), ["a", "c", "d", "b"]);
  assert.deepEqual(moved(xs, 1, -5), ["b", "a", "c", "d"]);
  assert.deepEqual(xs, ["a", "b", "c", "d"], "the list itself unchanged");
  // (the numbers follow the move: Sam Kerr first, Shoots becomes 1)
  const meta = { ...META, authors: moved(META.authors, 2, 0) };
  assert.equal(line(blockLines(meta, blockStyle(BIORXIV))[0]), "Sam Kerr^1*^, Ana Lopez^2*^, & Li Wei^2,3^");
});

test("Combine: with the block in yours, author lines typed in theirs aren't compared as text", () => {
  const mine = titled(N.author_block.create());
  const base = titled(N.author_block.create());
  const theirs = titled(N.paragraph.create(null, [t("Ana Lopez"), sup("1*"), t(", Li Wei"), sup("1,2")]), N.paragraph.create(null, [sup("1"), t("Department of Roots")]));
  const res = combineOne(base, mine, theirs, { author: "Li Wei" });
  assert.equal(res.changes, 0);
  assert.equal(res.doc.child(1).type, N.author_block, "your block kept under the title");
  assert.ok(!res.doc.textContent.includes("Department of Roots"));
  assert.equal(typedAuthors(res.doc), null);
});

test("Select All stays whole when WebKit moves its ends into the first and last text (an author block on the page): an equation ending the document is still in it", () => {
  const N = schema.nodes, t = (x) => schema.text(x);
  const doc = N.doc.create(null, [N.title.create(null, t("Roots")), N.author_block.create(), N.paragraph.create(null, t("Text.")), N.math_display.create({ tex: "a" })]);
  let state = EditorState.create({ doc, plugins: [authorBlockPlugin(() => {})] });
  state = state.apply(state.tr.setSelection(new AllSelection(state.doc)));
  // (the read-back: from the title's text to the paragraph's end)
  const first = Selection.findFrom(state.doc.resolve(0), 1, true).from, last = Selection.findFrom(state.doc.resolve(state.doc.content.size), -1, true).to;
  const read = state.tr.setSelection(TextSelection.create(state.doc, first, last));
  assert.equal(keptAll(state.selection, read), true);
  const after = state.applyTransaction(read).state;
  assert.ok(after.selection instanceof AllSelection);
  // (any other selection is the person's own)
  assert.equal(keptAll(state.selection, state.tr.setSelection(TextSelection.create(state.doc, first, last - 1))), false);
  const typed = state.tr.insertText("x", first);
  assert.equal(keptAll(state.selection, typed), false);
});
