// Switching templates: the authors typed under the title (found, read into Document Info, typed in
// from it) and the abstract (a section, or the box)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { typedAuthors, parseAuthors, authorParagraphs, splitName, matchAuthor, abstractSection, abstractBox, abstractIntoBox, abstractIntoSection } from "../src/switching.js";

const N = schema.nodes, M = schema.marks;
const b = M.strong.create(), sup = M.superscript.create();
const t = (text, marks = []) => schema.text(text, marks);
const p = (...nodes) => N.paragraph.create(null, nodes);
const h = (text, level = 1) => N.heading.create({ level }, t(text));

// As bioRxiv (house style)'s starter has it
const BIORXIV = () => N.doc.create(null, [
  N.title.create(null, t("Leaf area syndrome in sunflower")),
  p(t("Ann Lee", [b]), t("1,2", [b, sup]), t(", Bo van der Berg", [b]), t("2*", [b, sup]), t(" and Cy Diaz Jr.", [b]), t("1", [b, sup])),
  p(t("1", [sup]), t("Department of Botany, Example University, Ashby CA 90000")),
  p(t("2", [sup]), t("Field Station, Ashby CA")),
  p(t("*Correspondence to: bo@example.edu")),
  p(t("ORCIDs:")),
  h("Abstract"),
  p(t("Leaf area stunts sunflower seedlots.")),
  p(t("We follow it to the genome.")),
  h("Introduction"),
  p(t("Text.")),
]);

test("the authors typed under the title: found, and nothing else", () => {
  const doc = BIORXIV();
  const typed = typedAuthors(doc);
  assert.equal(typed.paragraphs.length, 5);
  assert.equal(doc.textBetween(typed.from, typed.to, "|"), "Ann Lee1,2, Bo van der Berg2* and Cy Diaz Jr.1|1Department of Botany, Example University, Ashby CA 90000|2Field Station, Ashby CA|*Correspondence to: bo@example.edu|ORCIDs:");
  // A document that starts with its text has none
  const plain = N.doc.create(null, [N.title.create(null, t("T")), p(t("Leaf area syndrome stunts trees. It spreads.")), h("Intro")]);
  assert.equal(typedAuthors(plain), null);
});

test("read into Document Info: names, affiliation numbers, the corresponding author, the affiliations", () => {
  const { authors, affiliations } = parseAuthors(typedAuthors(BIORXIV()));
  assert.deepEqual(authors, [
    { given: "Ann", family: "Lee", affiliation: "1,2", corresponding: false },
    { given: "Bo", family: "van der Berg", affiliation: "2", corresponding: true, email: "bo@example.edu" },
    { given: "Cy", family: "Diaz Jr.", affiliation: "1", corresponding: false },
  ]);
  assert.deepEqual(affiliations, [
    { id: "1", name: "Department of Botany, Example University, Ashby CA 90000" },
    { id: "2", name: "Field Station, Ashby CA" },
  ]);
  assert.deepEqual(splitName("Malcolm W. Dawes"), { given: "Malcolm W.", family: "Dawes" });
});

// As real drafts have them: an ORCID list after the affiliations, one name per line, in its
// own order and spelling ("Ben K. Orton" for Benjamin K. Orton), an author with none yet
const WITH_ORCIDS = () => N.doc.create(null, [
  N.title.create(null, t("Leaf area syndrome in sunflower")),
  p(t("Ann Lee", [b]), t("1*", [b, sup]), t(", Stefan Lee", [b]), t("1", [b, sup]), t(", Yuna Dorn", [b]), t("2", [b, sup]),
    t(", Benjamin K. Orton", [b]), t("1*", [b, sup]), t(", & Dana Park", [b]), t("1*", [b, sup])),
  p(t("1", [sup]), t("Department of Botany, Example University, Ashby CA 90000")),
  p(t("2", [sup]), t("Department of Genetics, Example State University, Elmwood GA 30000")),
  p(t("*Correspondence to: alee@example.edu, bkorton@example.edu, & dpark@example.edu")),
  p(t("ORCIDs:")),
  p(t("Dana Park: 0000-0002-1825-0097")),
  p(t("Stefan Lee: https://orcid.org/0000-0002-5114-1247")),
  p(t("Ann Lee: 0000-0003-3214-299x")),
  p(t("Yuna Dorn:")),
  p(t("Ben K. Orton: 0000-0003-1825-0094")),
  p(t("Bo Chen: 0000-0001-0000-0001")),
  h("Abstract"),
  p(t("Leaf area stunts sunflower seedlots.")),
]);

test("an ORCID list after the affiliations: part of the typed lines, each iD to its author, emails to the corresponding authors", () => {
  const typed = typedAuthors(WITH_ORCIDS());
  assert.equal(typed.paragraphs.length, 11);   // (all the way to the abstract's heading)
  const r = parseAuthors(typed);
  assert.deepEqual(r.authors.map((a) => [a.family, a.orcid || "", a.email || ""]), [
    ["Lee", "0000-0003-3214-299X", "alee@example.edu"],
    ["Lee", "0000-0002-5114-1247", ""],
    ["Dorn", "", ""],
    ["Orton", "0000-0003-1825-0094", "bkorton@example.edu"],
    ["Park", "0000-0002-1825-0097", "dpark@example.edu"],
  ]);
  assert.equal(r.affiliations.length, 2);
  assert.deepEqual([r.orcids, r.emails, r.unmatched], [4, 3, ["Bo Chen"]]);
  // On one line, with the address
  const one = N.doc.create(null, [N.title.create(null, t("T")), p(t("Ann Lee", [b]), t("1", [b, sup]), t(", Bo Chen", [b]), t("1", [b, sup])),
    p(t("1", [sup]), t("Example University")), p(t("ORCID iDs: Ann Lee (https://orcid.org/0000-0003-3214-2997); Bo Chen 0000-0001-0000-0001")), h("Abstract")]);
  assert.deepEqual(parseAuthors(typedAuthors(one)).authors.map((a) => a.orcid), ["0000-0003-3214-2997", "0000-0001-0000-0001"]);
});

test("an ORCID list's names: the same name, else the family name and a given name starting the other", () => {
  const authors = [{ given: "Clara", family: "Lee" }, { given: "Stefan", family: "Lee" }, { given: "Benjamin K.", family: "Orton" }, { given: "Malcolm W.", family: "Dawes" }];
  assert.equal(matchAuthor("Stefan Lee", authors), authors[1]);
  assert.equal(matchAuthor("Ben K. Orton", authors), authors[2]);
  assert.equal(matchAuthor("M. Dawes", authors), authors[3]);
  assert.equal(matchAuthor("Lee", authors), null);              // (two Lees)
  assert.equal(matchAuthor("Sam Orton", authors), null);
});

test("typed in from Document Info, as bioRxiv has them, and found again", () => {
  const meta = { authors: [{ given: "Ann", family: "Lee", affiliation: "1", corresponding: true }, { given: "Bo", family: "Chen", affiliation: "1,2" }],
    affiliations: [{ id: "1", name: "Example University" }, { id: "2", name: "Field Station" }] };
  const paras = authorParagraphs(meta);
  assert.deepEqual(paras.map((x) => x.textContent), ["Ann Lee1*, Bo Chen1,2", "1Example University", "2Field Station"]);
  const doc = N.doc.create(null, [N.title.create(null, t("T")), ...paras, h("Abstract"), p(t("x"))]);
  assert.deepEqual(parseAuthors(typedAuthors(doc)).authors.map((a) => [a.family, a.affiliation, a.corresponding]), [["Lee", "1", true], ["Chen", "1,2", false]]);
});

test("the abstract: the section into the box, and the box back into a section after the author lines", () => {
  const state = EditorState.create({ schema, doc: BIORXIV() });
  assert.equal(abstractSection(state.doc).paragraphs.length, 2);
  const boxed = state.apply(abstractIntoBox(state));
  assert.equal(boxed.doc.child(1).type, N.abstract);
  assert.equal(boxed.doc.child(1).textContent, "Leaf area stunts sunflower seedlots.We follow it to the genome.");
  assert.equal(abstractSection(boxed.doc), null);
  assert.ok(!boxed.doc.textContent.includes("Abstract"));
  const back = boxed.apply(abstractIntoSection(boxed));
  assert.equal(abstractBox(back.doc), null);
  const names = []; back.doc.forEach((n) => names.push(n.type === N.heading ? `#${n.textContent}` : n.type.name));
  assert.deepEqual(names, ["title", "paragraph", "paragraph", "paragraph", "paragraph", "paragraph", "#Abstract", "paragraph", "paragraph", "#Introduction", "paragraph"]);
});
