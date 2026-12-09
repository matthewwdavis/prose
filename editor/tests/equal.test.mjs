// Authors who contributed equally (Document Info's "Contributed equally", authorblock.js EQUAL): each
// group of two or more marked in the journal's way (its "equal" policy, prose/data/equal_contribution.json)
// with its note; a group of one not marked (Check says so); the field kept through saving, Combine,
// Document Info's undo, the typed author lines read in, Word's typed lines and LaTeX's author commands
// (prose/latexin.py equal_authors), the title page, the Submission Form and Check for Submission.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { history, undo, redo } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { numbering, blockLines, blockStyle, authorCopy, marksOf, equalPolicy, EQUAL, mergeTyped, typedToMigrate, infoJSON } from "../src/authorblock.js";
import { typedAuthors, parseAuthors, authorParagraphs } from "../src/switching.js";
import { authorsHTML } from "../src/docinfo.js";
import { commitInfo, syncInfo } from "../src/authorapp.js";
import { combineRest } from "../src/combinerest.js";
import { formFields } from "../src/formfields.js";
import { checkDocument, equalChecks } from "../src/check.js";
import { titlePage } from "../src/submission.js";

const N = schema.nodes, M = schema.marks;
const t = (s, marks) => schema.text(s, marks);
const sup = (s) => t(s, [M.superscript.create()]);
const line = (l) => l.runs.map((r) => (r.sup ? `^${r.text}^` : r.text)).join("");

// (two co-first authors, a third, two co-senior authors; Bo Chen corresponding)
const META = {
  authors: [
    { given: "Ana", family: "Lopez", affiliation: "1", equal: "1" },
    { given: "Bo", family: "Chen", affiliation: "2", equal: "1", corresponding: true, email: "bo@x.example" },
    { given: "Cy", family: "Diaz", affiliation: "1" },
    { given: "Dee", family: "Eng", affiliation: "2", equal: "2" },
    { given: "Eva", family: "Fox", affiliation: "1", equal: "2" },
  ],
  affiliations: [{ id: "1", name: "Department of Roots" }, { id: "2", name: "Institute of Shoots" }],
};
// (journals' policies as prose/journals.py public() gives them)
const CELL = { name: "Cell", equal: { marks: "numbers", text: "These authors contributed equally", place: "after", limit: null, status: "stated" } };
const PLOS = { name: "PLOS Genetics", equal: { marks: ["☯", "‡"], text: ["These authors contributed equally to this work.", "These authors also contributed equally to this work."], place: "before", limit: null, status: "stated" } };
const PNAS = { name: "PNAS", equal: { marks: ["†", "‡", "§", "¶"], text: "{initials} contributed equally to this work.", place: "before", limit: null, status: "stated" } };
const GB = { name: "Genome Biology", equal: { marks: ["†", "‡", "§", "¶"], text: "{names} contributed equally to this work.", place: "after", limit: null, status: "print" } };
const NATURE = { key: "nature", name: "Nature", equal: { marks: ["†", "‡", "§", "¶"], text: "These authors contributed equally to this work.", place: "after",
  limit: { groups: 1, note: "Nature Portfolio journals mark one set of co-authors who contributed equally, and one set who jointly supervised the work" }, status: "stated" } };

test("each group of two or more gets the journal's mark after the affiliation numbers and the corresponding author's *, in the order the groups first appear", () => {
  const nb = numbering(META);
  assert.deepEqual(nb.authors.map(marksOf), ["1†", "2*†", "1", "2‡", "1‡"]);
  assert.deepEqual(nb.notes.map((n) => [n.mark, n.text, n.members]), [["†", "These authors contributed equally to this work.", [0, 1]], ["‡", "These authors contributed equally to this work.", [3, 4]]]);
  assert.deepEqual(nb.lone, []);
  // (the groups' names don't set the order: "2" first in the list is marked †)
  const swapped = { ...META, authors: META.authors.map((a) => (a.equal ? { ...a, equal: a.equal === "1" ? "2" : "1" } : a)) };
  assert.deepEqual(numbering(swapped).authors.map(marksOf), ["1†", "2*†", "1", "2‡", "1‡"]);
  // (past the journal's last mark, doubled)
  const many = { authors: Array.from({ length: 10 }, (_, i) => ({ given: "A", family: `N${i}`, equal: String(Math.floor(i / 2) + 1) })) };
  assert.deepEqual(numbering(many).notes.map((n) => n.mark), ["†", "‡", "§", "¶", "††"]);
});

test("a group of one isn't marked, and is named for Check; an author without the field prints as before", () => {
  const lone = { ...META, authors: META.authors.map((a, i) => (i === 4 ? { ...a, equal: undefined } : a)) };
  const nb = numbering(lone);
  assert.deepEqual(nb.lone, ["Dee Eng"]);
  assert.equal(nb.authors[3].equal, "");
  assert.equal(nb.notes.length, 1);
  // (nobody marked: the block's lines exactly as they were without the field)
  const plain = { ...META, authors: META.authors.map(({ equal, ...a }) => a) };
  const one = { ...plain, authors: plain.authors.map((a, i) => (i === 2 ? { ...a, equal: "3" } : a)) };
  assert.deepEqual(blockLines(one), blockLines(plain));
});

test("the block's lines: the notes after the correspondence line, or before it where the journal has them there; numbered on from the affiliations (Cell Press)", () => {
  const lines = blockLines(META);
  assert.equal(line(lines[0]), "Ana Lopez^1†^, Bo Chen^2*†^, Cy Diaz^1^, Dee Eng^2‡^, Eva Fox^1‡^");
  assert.deepEqual(lines.slice(3).map((l) => [l.role, line(l)]), [["correspondence", "*Corresponding author. E-mail: bo@x.example"],
    ["equal", "^†^These authors contributed equally to this work."], ["equal", "^‡^These authors contributed equally to this work."]]);
  // (a click on a note opens Document Info at its group's first author's field)
  assert.deepEqual(lines.at(-1).runs.map((r) => [r.author, r.field]), [[3, "equal"], [3, "equal"]]);
  const cell = blockLines(META, blockStyle(CELL));
  assert.equal(line(cell[0]), "Ana Lopez^1,3^, Bo Chen^2,3*^, Cy Diaz^1^, Dee Eng^2,4^, Eva Fox^1,4^");
  assert.deepEqual(cell.slice(3).map(line), ["^3^These authors contributed equally", "^4^These authors contributed equally", "*Corresponding author. E-mail: bo@x.example"]);
  const plos = blockLines(META, blockStyle(PLOS));
  assert.deepEqual(plos.slice(3).map(line), ["^☯^These authors contributed equally to this work.", "^‡^These authors also contributed equally to this work.",
    "*Corresponding author. E-mail: bo@x.example"]);
});

test("the note in the journal's words: the group's names, or their initials told apart", () => {
  assert.deepEqual(numbering(META, equalPolicy(GB)).notes.map((n) => n.text), ["Ana Lopez and Bo Chen contributed equally to this work.", "Dee Eng and Eva Fox contributed equally to this work."]);
  const same = { authors: [{ given: "Ana", family: "Lopez", equal: "1" }, { given: "Al", family: "Lee", equal: "1" }, { given: "Bo", family: "Chen", equal: "1" }] };
  assert.deepEqual(numbering(same, equalPolicy(PNAS)).notes.map((n) => n.text), ["A.Lo., A.Le. and B.C. contributed equally to this work."]);
});

test("Copy ▾: the marks with the names, and the notes in the whole block", () => {
  assert.equal(authorCopy(META, blockStyle({}), "marked").text, "Ana Lopez¹†, Bo Chen²*†, Cy Diaz¹, Dee Eng²‡ and Eva Fox¹‡");
  const full = authorCopy(META, blockStyle({}), "full");
  assert.match(full.text, /\n†These authors contributed equally to this work\.\n‡These authors contributed equally to this work\.$/);
  assert.match(full.html, /<p><sup>†<\/sup>These authors contributed equally to this work\.<\/p>/);
});

test("Document Info: “Contributed equally” for each author, its group chosen (a group from elsewhere kept as a choice); unset, nothing stored", () => {
  const html = authorsHTML({ authors: [{ given: "Ana", family: "Lopez", equal: "2" }, { given: "Bo", family: "Chen" }, { given: "Cy", family: "Diaz", equal: "7" }] });
  const cards = html.split('class="author-card"').slice(1);
  assert.equal(cards.length, 3);
  assert.match(cards[0], /Contributed equally<\/span> <select class="equal"><option value="">No<\/option><option value="1">Group 1<\/option><option value="2" selected>Group 2<\/option>/);
  assert.doesNotMatch(cards[1], /selected/);
  assert.match(cards[2], /<option value="7" selected>Group 7<\/option>/);
  // (saved as a string on the author, only when chosen: an older prose keeps it with the rest of the author)
  const pd = docToPandoc(N.doc.create(null, [N.title.create(null, t("Roots")), N.paragraph.create(null, t("Text."))]), META, {});
  const authors = pd.meta.authors.c.map((a) => a.c);
  assert.deepEqual(authors.map((a) => (a.equal ? a.equal.c.map((x) => x.c).join("") : null)), ["1", "1", null, "2", "2"]);
  const back = pandocToDoc(JSON.parse(JSON.stringify(pd)));
  assert.deepEqual(back.meta.authors.map((a) => a.equal), ["1", "1", undefined, "2", "2"]);
});

test("Document Info's change is one step of the history: ⌘Z takes the groups back, ⇧⌘Z puts them back", () => {
  const before = { ...META, authors: META.authors.map(({ equal, ...a }) => a) };
  const doc = N.doc.create({ info: infoJSON(before) }, [N.title.create(null, t("Roots")), N.paragraph.create(null, t("Text."))]);
  const app = { meta: JSON.parse(JSON.stringify(before)), infoSeen: infoJSON(before), scheduleRender() {} };
  app.view = { state: EditorState.create({ doc, plugins: [history()] }), dispatch(tr) { this.state = this.state.apply(tr); syncInfo(app, this.state); } };
  commitInfo(app, { ...app.meta, authors: META.authors });
  assert.deepEqual(app.meta.authors.map((a) => a.equal), ["1", "1", undefined, "2", "2"]);
  undo(app.view.state, (tr) => app.view.dispatch(tr));
  assert.deepEqual(app.meta.authors.map((a) => a.equal), [undefined, undefined, undefined, undefined, undefined], "one undo takes the whole change back");
  redo(app.view.state, (tr) => app.view.dispatch(tr));
  assert.deepEqual(app.meta.authors.map((a) => a.equal), ["1", "1", undefined, "2", "2"]);
});

test("Combine: the groups changed in one copy are taken; in both, kept as this draft has them", () => {
  const plain = { ...META, authors: META.authors.map(({ equal, ...a }) => a) };
  const rest = combineRest({ base: { meta: plain, settings: {} }, ours: { meta: plain, settings: {} }, theirs: { meta: META, settings: {} } });
  assert.deepEqual(rest.meta.authors.map((a) => a.equal), ["1", "1", undefined, "2", "2"]);
  const mine = { ...META, authors: META.authors.map((a) => (a.equal === "2" ? { ...a, equal: undefined } : a)) };
  const both = combineRest({ base: { meta: plain, settings: {} }, ours: { meta: mine, settings: {} }, theirs: { meta: META, settings: {} } });
  assert.deepEqual(both.clashes.meta, ["authors"]);
});

// The typed author lines (a Word file, or a document before the block): marks and the note read as groups
const typedDoc = (...paras) => N.doc.create(null, [N.title.create(null, t("Roots in shade")), ...paras.map((p) => N.paragraph.create(null, p)),
  N.heading.create({ level: 1 }, t("Introduction"))]);

test("typed lines: a symbol and its note, the note naming them, initials, or a number among the affiliations' become the groups", () => {
  const groups = (doc) => parseAuthors(typedAuthors(doc)).authors.map((a) => a.equal || "");
  // (a dagger and its note, raised or typed)
  const dag = typedDoc([t("Ana Lopez"), sup("1†"), t(", Bo Chen"), sup("2*†"), t(", Cy Diaz"), sup("1"), t(", Dee Eng"), sup("2‡"), t(" and Eva Fox"), sup("1‡")],
    [sup("1"), t("Department of Roots, Example University")], [sup("2"), t("Institute of Shoots, Example University")],
    [t("*Corresponding author: bo@x.example")], [sup("†"), t("These authors contributed equally to this work.")], [t("‡These authors contributed equally.")]);
  assert.deepEqual(groups(dag), ["1", "1", "", "2", "2"]);
  const read = parseAuthors(typedAuthors(dag));
  assert.deepEqual(read.authors.map((a) => a.affiliation), ["1", "2", "1", "2", "1"]);
  assert.equal(read.affiliations.length, 2, "the notes aren't affiliations");
  // (Nature's typeset way: a number among the affiliations', the names in the note)
  const nat = typedDoc([t("Ana Lopez"), sup("1,3"), t(", Bo Chen"), sup("2,3"), t(" and Cy Diaz"), sup("1")],
    [sup("1"), t("Department of Roots, Example University")], [sup("2"), t("Institute of Shoots, Example University")],
    [sup("3"), t("These authors contributed equally: Ana Lopez, Bo Chen.")]);
  const natRead = parseAuthors(typedAuthors(nat));
  assert.deepEqual(natRead.authors.map((a) => [a.equal || "", a.affiliation]), [["1", "1"], ["1", "2"], ["", "1"]], "the number isn't an affiliation");
  // (PNAS's: initials, no mark)
  const pnas = typedDoc([t("Ana Lopez"), sup("1"), t(", Bo Chen"), sup("1"), t(" and Cy Diaz"), sup("1")], [sup("1"), t("Department of Roots, Example University")],
    [t("A.L. and B.C. contributed equally to this work.")]);
  assert.deepEqual(groups(pnas), ["1", "1", ""]);
  // (one mark on the names and a note without it: that mark's)
  const bare = typedDoc([t("Ana Lopez"), sup("1#"), t(", Bo Chen"), sup("1#"), t(" and Cy Diaz"), sup("1")], [sup("1"), t("Department of Roots, Example University")],
    [t("These authors contributed equally to this work.")]);
  assert.deepEqual(groups(bare), ["1", "1", ""]);
});

test("typed lines read into Document Info keep the groups they mark; without marks, Document Info's stay", () => {
  const doc = typedDoc([t("Ana Lopez"), sup("1†"), t(", Bo Chen"), sup("1†"), t(" and Cy Diaz"), sup("1")], [sup("1"), t("Department of Roots, Example University")],
    [sup("†"), t("These authors contributed equally to this work.")]);
  const typed = typedToMigrate(doc);
  const res = mergeTyped(typed, { authors: [{ given: "Ana", family: "Lopez" }, { given: "Bo", family: "Chen" }, { given: "Cy", family: "Diaz", equal: "1" }] });
  assert.deepEqual(res.info.authors.map((a) => a.equal), ["1", "1", undefined]);
  const plain = typedToMigrate(typedDoc([t("Ana Lopez"), sup("1"), t(" and Bo Chen"), sup("1")], [sup("1"), t("Department of Roots, Example University")]));
  const kept = mergeTyped(plain, { authors: [{ given: "Ana", family: "Lopez", equal: "1" }, { given: "Bo", family: "Chen", equal: "1" }] });
  assert.deepEqual(kept.info.authors.map((a) => a.equal), ["1", "1"]);
});

test("LaTeX's author commands, read by prose/latexin.py: each group's authors in Document Info's “Contributed equally”", () => {
  const pd = { "pandoc-api-version": [1, 23, 1], blocks: [], meta: {
    author: { t: "MetaList", c: ["Ana López", "Bo Chen", "Cy Diaz"].map((n) => ({ t: "MetaInlines", c: [{ t: "Str", c: n.split(" ")[0] }, { t: "Space" }, { t: "Str", c: n.split(" ")[1] }] })) },
    "prose-equal": { t: "MetaList", c: [{ t: "MetaList", c: [{ t: "MetaString", c: "Ana Lopez" }, { t: "MetaString", c: "Bo Chen" }] }, { t: "MetaList", c: [{ t: "MetaString", c: "Nobody Here" }, { t: "MetaString", c: "Cy Diaz" }] }] } } };
  const { meta } = pandocToDoc(pd);
  assert.deepEqual(meta.authors.map((a) => a.equal), ["1", "1", undefined], "a group whose names aren't all found isn't made");
  assert.equal(meta["prose-equal"], undefined);
});

test("the title page and the typed lines from Document Info carry the marks and notes", () => {
  const paras = authorParagraphs(META);
  assert.equal(paras[0].textContent, "Ana Lopez1†, Bo Chen2*†, Cy Diaz1, Dee Eng2‡, Eva Fox1‡");
  assert.deepEqual(paras.slice(3).map((p) => p.textContent), ["†These authors contributed equally to this work.", "‡These authors contributed equally to this work."]);
  const cell = authorParagraphs(META, equalPolicy(CELL));
  assert.equal(cell[0].textContent, "Ana Lopez1,3, Bo Chen2,3*, Cy Diaz1, Dee Eng2,4, Eva Fox1,4");
  assert.equal(cell.at(-1).textContent, "4These authors contributed equally");
  const doc = N.doc.create(null, [N.title.create(null, t("Roots")), N.paragraph.create(null, t("Text."))]);
  const page = titlePage(doc, META, [], equalPolicy(CELL));
  assert.match(page.textContent, /Ana Lopez1,3.*3These authors contributed equally4These authors contributed equally/);
});

test("the Submission Form: the groups, and each author's co-contributors", () => {
  const groups = formFields({ doc: N.doc.create(null, [N.title.create(null, t("Roots"))]), meta: META, equal: equalPolicy({}) });
  const field = (label) => groups.flatMap((g) => g.fields).filter((f) => f.label === label).map((f) => f.text);
  assert.deepEqual(field("Contributed equally"), ["Ana Lopez, Bo Chen (†: These authors contributed equally to this work.)\nDee Eng, Eva Fox (‡: These authors contributed equally to this work.)"]);
  // (an author with none: no field, as an empty one isn't shown)
  assert.deepEqual(field("Contributed equally with"), ["Bo Chen", "Ana Lopez", "Eva Fox", "Dee Eng"]);
});

test("Check for Submission: a group of one, the journal's limit, and a journal whose rule couldn't be confirmed", () => {
  const issues = (journal, meta) => { const out = []; equalChecks(journal, meta, journal.name, (severity, text) => out.push({ severity, text })); return out; };
  assert.deepEqual(issues(NATURE, { ...META, authors: META.authors.map(({ equal, ...a }) => a) }), [], "no one marked: nothing said");
  const lone = issues({}, { ...META, authors: META.authors.map((a, i) => (i === 4 ? { ...a, equal: undefined } : a)) });
  assert.deepEqual(lone.map((x) => x.severity), ["warning"]);
  assert.match(lone[0].text, /Dee Eng is the only author in their “Contributed equally” group, so no mark is printed/);
  const nat = issues(NATURE, META);
  assert.deepEqual(nat.map((x) => x.severity), ["warning"]);
  assert.match(nat[0].text, /^Nature allows one group of authors who contributed equally \(Nature Portfolio journals mark one set .*\); Document Info has 2\.$/);
  const first = { name: "Firsts", equal: { ...EQUAL, limit: { positions: ["first"], authors: 2 }, status: "stated" } };
  const pos = issues(first, META);
  assert.equal(pos.length, 1);
  assert.match(pos[0].text, /Firsts marks equal contribution only for the first authors; those marked ‡ aren’t\./);
  const mine = issues({ name: "My Journal", key: "my-journal", equal: { ...EQUAL, status: "general" } }, META);
  assert.deepEqual(mine.map((x) => x.severity), ["note"]);
  assert.match(mine[0].text, /My Journal’s own way of marking authors who contributed equally couldn’t be confirmed: the marks and note follow the General template’s \(†, ‡\)\./);
  // (and in the whole check, with Document Info's fix)
  const all = checkDocument({ doc: N.doc.create(null, [N.title.create(null, t("Roots")), N.paragraph.create(null, t("Text."))]), journal: { ...NATURE, look: {} }, meta: META, references: [] });
  const said = all.find((x) => /allows one group/.test(x.text));
  assert.ok(said && said.fix && said.fix.key === "docInfo", JSON.stringify(all.map((x) => x.text)));
});
