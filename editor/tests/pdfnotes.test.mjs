// An annotated PDF's notes placed in the document: found by their words and context (ligatures,
// line-end hyphens and a citation written differently in the PDF don't throw it), made as comments
// (with replies and pictures), deletions, insertions (spaced right) and replacements, the
// annotator's; one that can't be placed said so.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { applyNotes, docText, normalize, locate } from "../src/pdfnotes.js";

const N = schema.nodes, M = schema.marks;
const t = (s, marks) => schema.text(s, marks);
const doc = N.doc.create(null, [N.title.create(null, t("Leaf area")),
  N.paragraph.create(null, [t("Irrigated trees lose apical dominance in the nursery "), N.citation.create({ keys: ["smith2020"] }), t(", and their shoots branch again.")]),
  N.paragraph.create(null, t("Affected trees grow very tall shoots in their first year.")),
  N.paragraph.create(null, t("Roots spread wide in sandy soil, as in healthy trees. Affected trees grow slowly."))]);

const at = (d, text) => { let p = null; d.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(text)) p = pos + n.text.indexOf(text); return p === null; }); return p; };

test("found by their words and context: a ligature, a word broken over two lines, a citation that reads [1] in the PDF", () => {
  const dt = docText(doc), norm = normalize(dt.text);
  const hit = locate(dt, norm, { marked: "apical domi-\r\nnance", before: "Irrigated trees lose ", after: " in the nursery [1], and their sho" });
  assert.equal(doc.textBetween(hit.from, hit.to), "apical dominance");
  // ("Affected trees grow" twice: the context says which)
  const second = locate(dt, norm, { marked: "Affected trees grow", before: "healthy trees. ", after: " slowly." });
  assert.equal(doc.textBetween(second.from, second.to + 7), "Affected trees grow slowly");
  assert.equal(locate(dt, norm, { marked: "ﬁrst year", before: "tall shoots in their ", after: "." }) !== null, true, "the ligature");
  assert.equal(locate(dt, norm, { marked: "not in the document", before: "x", after: "y" }), null);
});

test("made as the annotator's: comments with replies and pictures, a deletion, an insertion spaced right, a replacement", () => {
  const state = EditorState.create({ schema, doc });
  const notes = [
    { id: "a", kind: "comment", author: "Nora", date: "2026-11-15T09:30:00-08:00", text: "Say which hormone.", marked: "apical dominance", before: "Irrigated trees lose ", after: " in the nursery" },
    { id: "b", kind: "comment", author: "Ann", text: "Auxin, surely.", reply_to: "a" },
    { id: "c", kind: "delete", author: "Nora", marked: "very", before: "Affected trees grow ", after: " tall shoots" },
    { id: "d", kind: "insert", author: "Nora", text: "deeply", before: "Roots", after: " spread wide" },
    { id: "e", kind: "replace", author: "Nora", marked: "sandy", replaces_with: "loamy", before: "spread wide in ", after: " soil, as" },
    { id: "f", kind: "handwriting", author: "Nora", words: "cite Smith here", image: "hand.png", marked: "healthy", before: "soil, as in ", after: " trees." },
    { id: "g", kind: "comment", author: "Nora", text: "Lost.", marked: "nowhere to be found", before: "", after: "" },
  ];
  const res = applyNotes(state, notes, { firstId: 5 });
  const after = state.apply(res.tr).doc;
  const tracked = [];
  after.descendants((n) => { for (const m of n.marks) if (m.type === M.insertion || m.type === M.deletion) tracked.push(`${m.type.name}:${m.attrs.author}:${n.text}`); return true; });
  assert.deepEqual(tracked.sort(), ["deletion:Nora:sandy", "deletion:Nora:very", "insertion:Nora: deeply", "insertion:Nora:loamy"].sort());
  assert.match(after.child(3).textContent, /^Roots deeply spread wide in sandyloamy soil/);
  const threads = Object.values(res.threads);
  const hormone = threads.find((th) => th.thread[0].text === "Say which hormone.");
  assert.deepEqual(hormone.thread.map((m) => `${m.author}: ${m.text}`), ["Nora: Say which hormone.", "Ann: Auxin, surely."]);
  assert.equal(hormone.thread[0].date, "2026-11-15T09:30:00-08:00");
  const hand = threads.find((th) => th.thread[0].handwriting);
  assert.equal(hand.thread[0].text, "cite Smith here");
  assert.equal(hand.thread[0].image, "hand.png");
  assert.deepEqual(res.counts, { comment: 1, delete: 1, insert: 1, replace: 1, handwriting: 1, drawing: 0, reply: 1 });
  assert.deepEqual(res.unplaced.map((n) => n.id), ["g"]);
  let commented = "";
  after.descendants((n) => { if (n.isText && n.marks.some((m) => m.type === M.comment)) commented += `[${n.text}]`; return true; });
  assert.ok(commented.includes("[apical dominance]") && commented.includes("[healthy]"));
});
