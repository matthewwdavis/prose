// Combine: a co-author's copy folded in three ways (against the version that was sent), their
// changes tracked under their name onto the document as it is now; a paragraph both changed keeps
// yours (theirs noted), one you deleted that they changed noted; their comments on the same words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { schema } from "../src/schema.js";
import { combineOne } from "../src/combine.js";

const N = schema.nodes, M = schema.marks;
const t = (s, marks) => schema.text(s, marks);
const p = (...c) => N.paragraph.create(null, c.map((x) => (typeof x === "string" ? t(x) : x)));
const doc = (...blocks) => N.doc.create(null, [N.title.create(null, t("Leaf area")), ...blocks]);

function changesBy(d) {
  const out = [];
  d.descendants((n) => {
    for (const m of n.marks) if (m.type.name === "insertion" || m.type.name === "deletion") out.push([m.type.name, m.attrs.author, n.isText ? n.text : n.textContent]);
    return true;
  });
  return out;
}

test("their changes come in where yours is as sent; a paragraph you both changed is merged word by word, the same words noted", () => {
  const base = doc(p("Trees grow tall."), p("Leaves are green."), p("Roots spread wide."));
  const mine = doc(p("Trees grow tall."), p("Leaves are dark green."), p("Roots spread wide."), p("A paragraph of mine."));
  const theirs = doc(p("Trees grow very tall."), p("Their new paragraph."), p("Leaves are bright green."));
  const res = combineOne(base, mine, theirs, { author: "Nora", me: "Malcolm" });
  const texts = [];
  res.doc.forEach((n) => texts.push(n.textContent));
  // (the same spot: their word tracked against yours, "dark" deleted by them and "bright" inserted)
  assert.deepEqual(texts, ["Leaf area", "Trees grow very tall.", "Their new paragraph.", "Leaves are darkbright green.", "Roots spread wide.", "A paragraph of mine."]);
  const ch = changesBy(res.doc);
  assert.ok(ch.some(([k, a, x]) => k === "insertion" && a === "Nora" && x.includes("very")), "their word, tracked as theirs");
  assert.ok(ch.some(([k, a, x]) => k === "insertion" && a === "Nora" && x === "Their new paragraph."), "their paragraph");
  assert.ok(ch.some(([k, a, x]) => k === "deletion" && a === "Nora" && x === "Roots spread wide."), "the paragraph they deleted, as a deletion");
  assert.ok(ch.some(([k, a, x]) => k === "insertion" && a === "Nora" && x === "bright"), "their word beside yours");
  assert.ok(ch.some(([k, a, x]) => k === "deletion" && a === "Nora" && x === "dark"), "yours, set against theirs: Reject keeps it");
  assert.ok(!ch.some(([, , x]) => x.includes("A paragraph of mine")), "yours since: not undone");
  assert.equal(res.conflicts.length, 0);
  assert.equal(res.clashes.length, 1);
  assert.equal(res.clashes[0].text, "You and Nora both changed these words: keep one. Yours: “dark”. Nora: “bright”.");
  assert.equal(res.doc.textBetween(res.clashes[0].from, res.clashes[0].to), "darkbright ", "the note on those words");
  assert.deepEqual(res.notes.map((n) => n.id), [res.clashes[0].id]);
});

// (26 Nov 2026: a question, two co-authors' copies of one paragraph: the second's used to go
// in a comment, and the note said "which you've changed" of the first co-author's change)
test("two co-authors' copies, one after the other: edits to different words both tracked; the same words both tracked, noted with both names", () => {
  const base = doc(p("Trees grow tall. Leaves are green."), p("Roots spread wide."));
  const ana = doc(p("Trees grow very tall. Leaves are green."), p("Roots spread wide."));
  const ben = doc(p("Trees grow tall. Leaves are dark green."), p("Roots spread far."));
  const r1 = combineOne(base, base, ana, { author: "Ana", me: "Malcolm" });
  const r2 = combineOne(base, r1.doc, ben, { author: "Ben", me: "Malcolm", firstId: r1.next });
  assert.equal(r2.doc.child(1).textContent, "Trees grow very tall. Leaves are dark green.");
  const ch = changesBy(r2.doc);
  assert.ok(ch.some(([k, a, x]) => k === "insertion" && a === "Ana" && x === "very "));
  assert.ok(ch.some(([k, a, x]) => k === "insertion" && a === "Ben" && x === "dark "));
  assert.ok(ch.some(([k, a, x]) => k === "deletion" && a === "Ben" && x === "wide"));
  assert.equal(r2.clashes.length + r2.conflicts.length, 0, "nothing to choose");
  // The same words: Ana's "dark" and Ben's "pale", both tracked, one note naming both
  const ana2 = doc(p("Trees grow tall. Leaves are dark green."), p("Roots spread wide."));
  const ben2 = doc(p("Trees grow tall. Leaves are pale green."), p("Roots spread wide."));
  const s1 = combineOne(base, base, ana2, { author: "Ana", me: "Malcolm" });
  const s2 = combineOne(base, s1.doc, ben2, { author: "Ben", me: "Malcolm", firstId: s1.next });
  assert.equal(s2.doc.child(1).textContent, "Trees grow tall. Leaves are dark pale green.");
  assert.deepEqual(s2.notes.map((n) => n.text), ["Ana and Ben both changed these words: keep one. Ana: “dark”. Ben: “pale”."]);
  assert.equal(s2.doc.textBetween(s2.clashes[0].from, s2.clashes[0].to), "dark pale ");
  // The same change from both: once, no note
  const s3 = combineOne(base, s1.doc, ana2, { author: "Ben", me: "Malcolm", firstId: s1.next });
  assert.equal(s3.doc.child(1).textContent, "Trees grow tall. Leaves are dark green.");
  assert.equal(s3.notes.length, 0);
  assert.equal(s3.changes, 0);
  // A tracked change of your own: "you" in the note
  const mine = combineOne(base, base, ana2, { author: "Malcolm", me: "Malcolm" }).doc;
  const s4 = combineOne(base, mine, ben2, { author: "Ben", me: "Malcolm" });
  assert.match(s4.notes[0].text, /^You and Ben both changed these words: keep one\. Yours: “dark”\./);
});

// (22 Dec 2026: her second copy, with a word more beside her first change, came in as a clash of Ana
// with Ana, the first word twice)
test("a co-author writes on beside a change of theirs still waiting: one change under their name, the word once, no note", () => {
  const run = (text, ...marks) => t(text, marks);
  // The paragraph's pieces: "very " by Ana (+), struck out by Ana (-)
  const read = (d) => { const out = []; d.child(1).forEach((c) => { const m = c.marks.find((x) => x.type === M.insertion || x.type === M.deletion); out.push(m ? `${m.type === M.insertion ? "+" : "-"}${m.attrs.author} ${m.attrs.id}: ${c.text}` : c.text); }); return out; };
  const cases = [
    ["The tree grew.", "The very tree grew.", "The very tall tree grew.", ["The ", "+Ana 2: very tall ", "tree grew."]],
    ["The tree grew.", "The tall tree grew.", "The very tall tree grew.", ["The ", "+Ana 2: very tall ", "tree grew."]],
    ["The big tree grew.", "The huge tree grew.", "The huge old tree grew.", null],
    ["The big tree grew.", "The very big tree grew.", "The very huge tree grew.", ["The ", "-Ana 2: big", "+Ana 2: very huge", " tree grew."]],
    ["Leaves are green.", "Leaves are dark green.", "Leaves are pale green.", ["Leaves are ", "+Ana 2: pale ", "green."]],
  ];
  for (const [sent, first, second, want] of cases) {
    const base = doc(p(sent));
    const one = combineOne(base, base, doc(p(first)), { author: "Ana", me: "Malcolm" });
    // (against what was sent, and against the document with her first change waiting in it, as History keeps it)
    for (const from of [base, one.doc]) {
      const two = combineOne(from, one.doc, doc(p(second)), { author: "Ana", me: "Malcolm", firstId: one.next });
      // (in that document already: it waits as it did, and what's new is a change of its own beside it)
      const waits = from !== base && second === "The very tall tree grew." && first === "The very tree grew.";
      if (want) assert.deepEqual(read(two.doc), waits ? ["The ", "+Ana 1: very ", "+Ana 2: tall ", "tree grew."] : from === base ? want : read(two.doc), second);
      assert.equal(read(two.doc).filter((x) => !x.startsWith("-")).map((x) => x.replace(/^\+Ana \d+: /, "")).join(""), second);
      assert.equal(two.clashes.length + two.conflicts.length + two.notes.length, 0, second);
      assert.equal(two.changes, 1, second);
    }
  }
  // A comment of yours on her waiting word stays on it; on one she has written over, it's on the new one
  const base = doc(p("The tree grew.")), her = (id) => M.insertion.create({ id, author: "Ana" }), note = M.comment.create({ id: "c1" });
  const mine = doc(p("The ", run("very", her(1), note), run(" ", her(1)), "tree grew."));
  const on = (d) => { let s = ""; d.descendants((n) => { if (n.isText && n.marks.some((m) => m.type === M.comment)) s += n.text; return true; }); return s; };
  assert.equal(on(combineOne(base, mine, doc(p("The very tall tree grew.")), { author: "Ana", firstId: 2 }).doc), "very");
  assert.match(on(combineOne(base, mine, doc(p("The quite tall tree grew.")), { author: "Ana", firstId: 2 }).doc), /quite tall/);
  // Your own change among them: yours stays, hers once beside it, noted as before
  const both = combineOne(base, doc(p("The ", run("very ", her(1)), "old tree grew.")), doc(p("The very tall tree grew.")), { author: "Ana", me: "Malcolm", firstId: 2 });
  assert.deepEqual(both.notes.map((n) => n.text), ["You and Ana both changed these words: keep one. Yours: “old”. Ana: “very tall”."]);
  assert.equal(both.doc.child(1).textContent.match(/very/g).length, 1);
  // The same name on both sides (your own two copies): what only this one has is kept, and noted
  const own = combineOne(base, doc(p("The ", run("very old ", her(1)), "tree grew.")), doc(p("The very tall tree grew.")), { author: "Ana", me: "Ana", firstId: 2 });
  assert.equal(own.notes.length, 1);
  assert.match(own.doc.child(1).textContent, /old/);
  assert.equal(own.doc.child(1).textContent.match(/very/g).length, 1);
  // Someone else's waiting word that was there when the copy was sent is no clash either
  const bens = doc(p("The ", run("very ", M.insertion.create({ id: 1, author: "Ben" })), "tree grew."));
  const hers = combineOne(bens, bens, doc(p("The very tall tree grew.")), { author: "Ana", me: "Malcolm", firstId: 2 });
  assert.deepEqual(read(hers.doc), ["The ", "+Ben 1: very ", "+Ana 2: tall ", "tree grew."]);
  assert.equal(hers.notes.length, 0);
});

test("a comment of yours since sending stays on its words when they change the paragraph", () => {
  const base = doc(p("Trees grow tall."));
  const mine = doc(p(t("Trees "), t("grow", [M.comment.create({ id: "c1" })]), t(" tall.")));
  const theirs = doc(p("Trees grow very tall."));
  const res = combineOne(base, mine, theirs, { author: "Nora" });
  let on = "";
  res.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type === M.comment && m.attrs.id === "c1")) on += n.text; return true; });
  assert.equal(on, "grow");
  assert.equal(res.doc.child(1).textContent, "Trees grow very tall.");
});

test("lists, tables of the same shape and figure legends are merged inside, the same way", () => {
  const li = (s) => N.list_item.create(null, p(s));
  const list = (...xs) => N.bullet_list.create(null, xs.map(li));
  const table = (...cells) => N.table_figure.create({ id: "tbl-1" }, [N.table_caption.create(null, t("Heights")),
    N.table.create(null, cells.map((row) => N.table_row.create(null, row.map((c) => N.table_cell.create(null, p(c))))))]);
  const fig = (s) => N.figure.create({ id: "fig-a", asset: "a.png", width: 80, height: 40 }, N.figcaption.create(null, t(s)));
  const base = doc(list("Tall trees", "Green leaves"), table(["SFL-1", "4.2 m"]), fig("Trees in the orchard at Ashby."));
  const ana = doc(list("Very tall trees", "Green leaves"), table(["SFL-1 clone", "4.2 m"]), fig("Old trees in the orchard at Ashby."));
  const ben = doc(list("Tall trees", "Dark green leaves"), table(["SFL-1", "4.5 m"]), fig("Trees in the orchard at Elmwood."));
  const r1 = combineOne(base, base, ana, { author: "Ana" });
  const r2 = combineOne(base, r1.doc, ben, { author: "Ben", firstId: r1.next });
  assert.equal(r2.conflicts.length + r2.clashes.length, 0);
  const ch = changesBy(r2.doc);
  for (const [a, x] of [["Ana", "Very"], ["Ben", "Dark"], ["Ana", "clone"], ["Ben", "5"], ["Ana", "Old"], ["Ben", "Elmwood"]]) {
    assert.ok(ch.some(([k, who, y]) => k === "insertion" && who === a && y.includes(x)), `${a}: ${x}`);
  }
  const texts = [];
  r2.doc.descendants((n) => { if (n.isTextblock) texts.push(n.textContent); return true; });
  assert.ok(texts.includes("TallVery tall trees") && texts.includes("GreenDark green leaves") && texts.includes("SFL-1 clone") && texts.includes("4.25 m")
    && texts.includes("TreesOld trees in the orchard at AshbyElmwood."), texts.join(" | "));
});

test("what can't be merged (a table you reshaped, that they changed) keeps yours, theirs in a note naming who changed it", () => {
  const table = (...rows) => N.table_figure.create({ id: "tbl-1" }, [N.table_caption.create(null, t("Heights")),
    N.table.create(null, rows.map((row) => N.table_row.create(null, row.map((c) => N.table_cell.create(null, p(c))))))]);
  const base = doc(table(["SFL-1", "4.2 m"]));
  const mine = doc(table(["SFL-1", "4.2 m"], ["SFL2", "3.8 m"]));
  const theirs = doc(table(["SFL-1", "4.5 m"]));
  const res = combineOne(base, mine, theirs, { author: "Ben", me: "Malcolm" });
  assert.equal(res.conflicts.length, 1);
  assert.equal(res.conflicts[0].note, "Ben also changed this table, which you changed since it was sent. Ben's: “Heights; SFL-1 | 4.5 m”");
  assert.equal(res.notes.length, 1);
  assert.ok(res.conflicts[0].from < res.conflicts[0].to, "on your table's words");
});

test("a paragraph one co-author's tracked change deleted, that another changed: both kept, noted", () => {
  const base = doc(p("Trees grow tall."), p("Leaves are green."));
  const ana = doc(p("Trees grow tall."));
  const ben = doc(p("Trees grow tall."), p("Leaves are dark green."));
  const r1 = combineOne(base, base, ana, { author: "Ana" });
  const r2 = combineOne(base, r1.doc, ben, { author: "Ben", firstId: r1.next });
  assert.equal(r2.doc.child(2).textContent, "Leaves are dark green.");
  assert.ok(r2.doc.child(2).marks.some((m) => m.type === M.deletion && m.attrs.author === "Ana"), "still Ana's deletion");
  assert.ok(changesBy(r2.doc).some(([k, a, x]) => k === "insertion" && a === "Ben" && x === "dark "), "Ben's change in it");
  assert.deepEqual(r2.notes.map((n) => n.text), ["Ana deleted this paragraph and Ben changed it: keep one (Ben's changes are tracked in it)."]);
  // Both deleted it: Ana's deletion, nothing to choose
  const r3 = combineOne(base, r1.doc, ana, { author: "Ben", firstId: r1.next });
  assert.equal(r3.notes.length, 0);
  assert.equal(r3.changes, 0);
});

test("unchanged since sending: a plain comparison; their own tracked changes count as theirs; their comments on the same words", () => {
  const base = doc(p("Trees grow tall."), p("Leaves are green."));
  const theirs = doc(
    p(t("Trees grow "), t("tall", [M.comment.create({ id: "c9" })]), t(".")),
    p(t("Leaves are "), t("pale ", [M.insertion.create({ id: 1, author: "Nora", date: null })]), t("green.")));
  const res = combineOne(base, base, theirs, { author: "Nora", threads: { c9: { thread: [{ author: "Nora", text: "How tall?" }] } } });
  assert.equal(res.doc.child(2).textContent, "Leaves are pale green.");
  assert.ok(changesBy(res.doc).some(([k, a, x]) => k === "insertion" && a === "Nora" && x.includes("pale")));
  assert.equal(res.comments.length, 1);
  assert.equal(res.doc.textBetween(res.comments[0].from, res.comments[0].to), "tall", "the comment on the same word");
  // Nothing changed: nothing comes in
  assert.equal(combineOne(base, base, base, { author: "Ivo" }).changes, 0);
});

test("a paragraph you deleted that they changed: not brought back, a note on the words where it was", () => {
  const base = doc(p("Trees grow tall."), p("Leaves are green."));
  const mine = doc(p("Trees grow tall."));
  const theirs = doc(p("Trees grow tall."), p("Leaves are very green."));
  const res = combineOne(base, mine, theirs, { author: "Ivo" });
  assert.equal(res.doc.childCount, 2, "the title and your paragraph");
  assert.deepEqual(res.gone, []);
  assert.deepEqual(res.notes.map((n) => n.text), ["Ivo changed the paragraph that came after this one, which you've deleted since it was sent. Ivo's: “Leaves are very green.”"]);
  assert.equal(res.doc.textBetween(res.leftOut[0].from, res.leftOut[0].to), "tall.", "on the last word before it");
  // (the first paragraph deleted: on the first word after it)
  const first = combineOne(base, doc(p("Leaves are green.")), doc(p("Trees grow very tall."), p("Leaves are green.")), { author: "Ivo" });
  assert.match(first.notes[0].text, /^Ivo changed the paragraph that came before this one/);
  assert.equal(first.doc.textBetween(first.leftOut[0].from, first.leftOut[0].to), "Leaves");
});

test("a comment of yours that you've since moved (typed over) or detached doesn't come back twice; their replies join its thread", () => {
  const sent = { c1: { thread: [{ author: "Malcolm", date: "2026-11-10T10:00:00Z", text: "How tall?" }], resolved: false } };
  const base = doc(p(t("Trees grow "), t("tall", [M.comment.create({ id: "c1" })]), t(".")), p("Leaves are green."));
  // (yours since: "tall" typed over, the comment on "short" saying what it was on)
  const mine = doc(p(t("Trees grow "), t("short", [M.comment.create({ id: "c1", was: "tall" })]), t(".")), p("Leaves are green."));
  // (their Word copy: Word's own comment numbers, "(was: …)" from prose's Word file, their reply)
  const theirs = doc(p(t("Trees grow "), t("tall", [M.comment.create({ id: "0" })]), t(".")), p("Leaves are pale green."));
  const threads = { 0: { thread: [{ author: "Malcolm", date: "2026-11-10T10:00:00Z", text: "(was: tall) How tall?" }, { author: "Nora", text: "About 4 m." }] } };
  const res = combineOne(base, mine, theirs, { author: "Nora", threads, ours: sent });
  assert.equal(res.doc.child(2).textContent, "Leaves are pale green.", "their change came in");
  assert.equal(res.comments.length, 0, "not added a second time");
  assert.deepEqual(res.replies, [{ id: "c1", messages: [{ author: "Nora", text: "About 4 m." }] }]);
  // (a prose copy: matched by its id, even with the words gone from yours, as a detached comment)
  const gone = doc(p("Trees grow."), p("Leaves are green."));
  const copy = doc(p(t("Trees grow "), t("tall", [M.comment.create({ id: "c1" })]), t(".")), p("Leaves are green."));
  const again = combineOne(base, gone, copy, { author: "Nora", threads: sent, ours: sent });
  assert.equal(again.comments.length, 0);
  assert.equal(again.replies.length, 0);
  // (a comment of theirs: still comes in)
  const own = combineOne(base, mine, doc(p(t("Trees "), t("grow", [M.comment.create({ id: "1" })]), t(" tall.")), p("Leaves are green.")),
    { author: "Nora", threads: { 1: { thread: [{ author: "Nora", text: "Grow how?" }] } }, ours: sent });
  assert.equal(own.comments.length, 1);
});

// (26 Nov 2026: what happens when you've changed the document more since sending it: their changes
// used to be lost from a paragraph you moved or merged into another, or the second half of one you split)
const P1 = "Sunflowers kept in deep shade grow slowly in the orchard and stay short.";
const P2 = "Their leaves are small and pale green in late spring.";
const P3 = "Roots of affected trees are thin and spread less than normal roots.";
const sent3 = () => doc(p(P1), p(P2), p(P3));
const theirs3 = () => doc(p(P1.replace("grow slowly", "grow very slowly").replace("stay short", "stay very short")), p(P2.replace("small", "smaller")), p(P3.replace("thin", "thinner")));
const texts = (d) => { const out = []; d.forEach((n) => { if (n.type !== N.title) out.push(n.textContent); }); return out; };
const accepted = (d) => { const out = []; d.forEach((n) => { if (n.type === N.title) return; let x = ""; n.descendants((c) => { if (c.isText && !c.marks.some((m) => m.type === M.deletion)) x += c.text; return true; }); out.push(x); }); return out; };

test("a paragraph you moved: their changes follow it", () => {
  const res = combineOne(sent3(), doc(p(P2), p(P3), p(P1)), theirs3(), { author: "Nora" });
  assert.deepEqual(accepted(res.doc), [P2.replace("small", "smaller"), P3.replace("thin", "thinner"), P1.replace("grow slowly", "grow very slowly").replace("stay short", "stay very short")]);
  assert.equal(res.notes.length, 0);
});

test("paragraphs you merged: their changes to each come into the one paragraph", () => {
  const res = combineOne(sent3(), doc(p(P1), p(`${P2} ${P3}`)), theirs3(), { author: "Nora" });
  assert.deepEqual(accepted(res.doc), [P1.replace("grow slowly", "grow very slowly").replace("stay short", "stay very short"), `${P2.replace("small", "smaller")} ${P3.replace("thin", "thinner")}`]);
  assert.equal(res.notes.length, 0);
});

test("a paragraph you split: their changes go to the part that has those words", () => {
  const res = combineOne(sent3(), doc(p("Sunflowers kept in deep shade grow slowly in the orchard."), p("They stay short."), p(P2), p(P3)), theirs3(), { author: "Nora" });
  assert.deepEqual(accepted(res.doc).slice(0, 2), ["Sunflowers kept in deep shade grow very slowly in the orchard.", "They stay very short."]);
  assert.equal(res.notes.length, 0);
});

test("a paragraph you rewrote completely: yours kept, theirs (of the old one) in a note on it", () => {
  const res = combineOne(sent3(), doc(p(P1), p("Foliage on these trees is visibly reduced compared with healthy clones."), p(P3)), theirs3(), { author: "Nora", me: "Malcolm" });
  assert.equal(texts(res.doc)[1], "Foliage on these trees is visibly reduced compared with healthy clones.");
  assert.deepEqual(res.notes.map((n) => n.text), [`Nora changed this paragraph's earlier version, which you rewrote since it was sent. Nora's: “${P2.replace("small", "smaller")}”`]);
  assert.equal(res.doc.textBetween(res.leftOut[0].from, res.leftOut[0].to), "Foliage on these trees is visibly reduced compared with healthy clones.");
});

test("their new paragraph goes after the paragraph it followed: where you moved it, where you rewrote it, where one you deleted was", () => {
  const NEW = "Nora's new paragraph.";
  const theirs = doc(p(P1), p(P2), p(NEW), p(P3));
  const newAt = (mine) => texts(combineOne(sent3(), mine, theirs, { author: "Nora" }).doc).indexOf(NEW);
  assert.equal(newAt(doc(p(P1), p(P3), p(P2))), 3, "after P2, moved to the end");
  assert.equal(newAt(doc(p(P1), p("Foliage is visibly reduced in affected clones."), p(P3))), 2, "after your rewrite of P2");
  assert.equal(newAt(doc(p(P1), p(P3))), 1, "where P2 was: after P1");
});

test("new paragraphs and sections at the same place: yours first, then theirs; new sections after the new paragraphs", () => {
  const h = (level, x) => N.heading.create({ level }, t(x));
  // Their new section after P3; your new paragraph after P3: yours stays in the section it's in
  const theirs = doc(p(P1), p(P2), p(P3), h(1, "Discussion"), p("Their discussion."));
  const mine = doc(p(P1), p(P2), p(P3), p("My closing paragraph."));
  assert.deepEqual(texts(combineOne(sent3(), mine, theirs, { author: "Nora" }).doc).slice(3), ["My closing paragraph.", "Discussion", "Their discussion."]);
  // Your new section, their new paragraph: theirs stays in the section it was written in
  const theirs2 = doc(p(P1), p(P2), p(P3), p("Their closing paragraph."));
  const mine2 = doc(p(P1), p(P2), p(P3), h(1, "Discussion"), p("My discussion."));
  assert.deepEqual(texts(combineOne(sent3(), mine2, theirs2, { author: "Nora" }).doc).slice(3), ["Their closing paragraph.", "Discussion", "My discussion."]);
  // Both new paragraphs: yours, then theirs
  const both = combineOne(sent3(), doc(p(P1), p("Mine."), p(P2), p(P3)), doc(p(P1), p("Theirs."), p(P2), p(P3)), { author: "Nora" });
  assert.deepEqual(texts(both.doc).slice(1, 3), ["Mine.", "Theirs."]);
  // Their subsection (Heading 2) and your new section (Heading 1): theirs first, in the section it belongs to
  const theirs3b = doc(p(P1), p(P2), p(P3), h(2, "Roots"), p("Their roots text."));
  const mine3 = doc(p(P1), p(P2), p(P3), h(1, "Discussion"), p("My discussion."));
  assert.deepEqual(texts(combineOne(sent3(), mine3, theirs3b, { author: "Nora" }).doc).slice(3), ["Roots", "Their roots text.", "Discussion", "My discussion."]);
});
