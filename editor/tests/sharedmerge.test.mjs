// A co-author's version combined by itself (sharedmerge.js): what Combine's words don't cover (looks,
// figures' files, comments), changes still waiting for you, the last net, and going in place gently.
import test from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history, undo, redo, closeHistory } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { combineShared, missing, becomes, lineUp, relabel, SharedStep } from "../src/sharedmerge.js";
import { clean } from "../src/submission.js";

const N = schema.nodes, M = schema.marks;
const t = (s, ...m) => schema.text(s, m);
const p = (...c) => N.paragraph.create(null, c.map((x) => (typeof x === "string" ? t(x) : x)));
const doc = (...b) => N.doc.create(null, [N.title.create(null, t("Leaves")), ...b]);
const h = (level, s) => N.heading.create({ level, id: "h1" }, t(s));
const fig = (a = {}, cap = "A leaf. Its veins.") => N.figure.create({ id: "f1", asset: "x.png", ...a }, cap ? N.figcaption.create(null, t(cap)) : N.figcaption.create());
const ins = (s, author, id) => t(s, M.insertion.create({ id, author })), del = (s, author, id) => t(s, M.deletion.create({ id, author }));
const by = (d, name) => { const out = []; d.descendants((n) => { for (const m of n.marks) if (m.type === M[name]) out.push(`${m.attrs.author}:${n.textContent}`); return true; }); return out; };
const first = (d, type) => { let got = null; d.descendants((n) => { if (!got && n.type === N[type]) got = n; return !got; }); return got; };
// (accepted here by its own few lines, not the editor's: a check on it too)
const accept = (n) => { const kids = []; n.forEach((c) => { if (!c.marks.some((m) => m.type === M.deletion)) kids.push(accept(c)); }); return n.isText || n.isLeaf ? n.mark([]) : n.type.create(n.attrs, kids); };
const go = (b, m, th, o = {}) => combineShared(b, m, th, { author: "Dana", firstId: 100, ...o });
const strong = M.strong.create(), A = p("Leaves grow in spring.");

test("words: hers tracked under her name, yours as they are", () => {
  const r = go(doc(A), doc(p("Green leaves grow in spring.")), doc(p("Leaves grow in warm spring.")));
  assert.deepEqual(by(r.doc, "insertion"), ["Dana:warm "]);
  assert.equal(clean(r.doc).textContent, "LeavesGreen leaves grow in warm spring.");
  assert.deepEqual(r.dropped, []);
});

test("formatting, a heading's level, a figure's file: hers in tracked, none passed over", () => {
  const bold = go(doc(A), doc(p("Green leaves grow in spring.")), doc(p("Leaves ", t("grow", strong), " in spring.")));
  let got = "";
  bold.doc.descendants((n) => { if (n.isText && strong.isInSet(n.marks)) got += n.text; return true; });
  assert.deepEqual([got, by(bold.doc, "insertion")], ["grow", ["Dana:grow"]]);
  const level = go(doc(h(1, "Results"), A), doc(h(1, "Results"), A), doc(h(2, "Results"), A));
  assert.equal(first(clean(level.doc), "heading").attrs.level, 2);
  const file = go(doc(fig(), A), doc(fig(), A), doc(fig({ asset: "y.png" }, "A leaf. Its fine veins."), A));
  assert.equal(first(clean(file.doc), "figure").attrs.asset, "y.png");
  assert.match(clean(file.doc).textContent, /Its fine veins/);
  assert.deepEqual([bold.dropped, level.dropped, file.dropped], [[], [], []]);
  // (a new file from each of you: both there)
  const both = go(doc(fig(), A), doc(fig({ asset: "z.png" }), A), doc(fig({ asset: "y.png" }), A)), files = [];
  both.doc.descendants((n) => { if (n.type === N.figure) files.push(n.attrs.asset); return true; });
  assert.deepEqual([files.sort(), both.dropped], [["y.png", "z.png"], []]);
});

test("the Supplementary Information, combined like the text", () => {
  const s = (x) => N.supplement.create(null, [p(x)]);
  const r = go(doc(A, s("Extra words here.")), doc(p("Green leaves grow in spring."), s("Extra words here.")), doc(A, s("Extra new words here.")));
  assert.deepEqual([by(r.doc, "insertion"), r.dropped], [["Dana:new "], []]);
  assert.match(r.doc.textContent, /Green/);
});

test("a new figure and its file come in", () => {
  const more = N.figure.create({ id: "f2", asset: "new.png" }, N.figcaption.create(null, t("A root. Its hairs.")));
  const r = go(doc(A), doc(A), doc(A, more));
  assert.equal(first(r.doc, "figure").attrs.asset, "new.png");
  assert.deepEqual(r.dropped, []);
});

test("changes still waiting for you stay waiting, however often it goes back and forth", () => {
  const waiting = doc(p("Leaves grow ", ins("fast ", "Dana", 3), "in ", del("late ", "Dana", 4), "spring."));
  // (both have them, tracked, as the file did)
  const r = go(waiting, waiting, waiting);
  assert.ok(r.doc.eq(waiting));
  assert.equal(r.changes, 0);
  // (Dana's own document has them as plain words)
  const plain = go(waiting, waiting, doc(p("Leaves grow fast in spring.")));
  assert.ok(plain.doc.eq(waiting));
  // (and she's written on)
  const more = go(waiting, waiting, doc(p("Leaves grow fast in spring. They fall in autumn.")));
  assert.deepEqual(by(more.doc, "insertion").sort(), ["Dana: They fall in autumn.", "Dana:fast "]);
  assert.equal(more.changes, 1);
});

test("a word waiting for you that its writer then changes, or takes back", () => {
  const waiting = doc(p("Leaves grow ", ins("fast ", "Dana", 3), "in spring."));
  const more = go(waiting, waiting, doc(p("Leaves grow very fast in spring.")));
  assert.deepEqual(by(more.doc, "insertion"), ["Dana:very ", "Dana:fast "]);
  assert.equal(more.clashes.length, 0);
  const back = go(waiting, waiting, doc(p("Leaves grow in spring.")));
  assert.equal(back.doc.textContent, "LeavesLeaves grow in spring.", "nothing left to decide");
  const ben = go(doc(p("Leaves grow ", ins("fast ", "Ben", 3), "in spring.")), doc(p("Leaves grow ", ins("fast ", "Ben", 3), "in spring.")), doc(p("Leaves grow in spring.")));
  // (someone else's, still waiting: it waits still, struck out under her name)
  assert.ok(!accept(ben.doc).textContent.includes("fast"));
  assert.deepEqual([by(ben.doc, "insertion"), by(ben.doc, "deletion"), ben.notes.length, ben.changes], [["Ben:fast "], ["Dana:fast "], 0, 1]);
  // (such words are in neither version: they stay where they are while the rest is merged)
  const on = go(ben.doc, ben.doc, doc(p("Leaves grow tall in late spring.")), { firstId: 300 });
  assert.deepEqual([by(on.doc, "insertion"), by(on.doc, "deletion"), on.notes.length], [["Ben:fast ", "Dana:tall ", "Dana:late "], ["Dana:fast "], 0]);
  assert.equal(accept(on.doc).textContent, "LeavesLeaves grow tall in late spring.");
  assert.ok(go(ben.doc, ben.doc, accept(ben.doc)).doc.eq(ben.doc));
});

test("her own words she then changes, before you've saved: only the last of them is left to decide", () => {
  const first = go(doc(A), doc(A), doc(p("Leaves grow in birch.")));
  const next = go(doc(p("Leaves grow in birch.")), first.doc, doc(p("Leaves grow in cork.")), { firstId: 200 });
  assert.deepEqual([by(next.doc, "deletion"), by(next.doc, "insertion")], [["Dana:spring"], ["Dana:cork"]]);
  assert.equal(next.clashes.length, 0);
});

test("someone else's word waiting that she makes bold waits bold; one she writes on beside waits as it is", () => {
  const w = doc(p("Leaves grow ", ins("fast", "Ben", 3), t(" ", M.insertion.create({ id: 3, author: "Ben" })), "in spring."));
  const bold = go(w, w, doc(p("Leaves grow ", t("fast", strong), " in spring.")));
  assert.deepEqual([by(bold.doc, "insertion").join(""), by(bold.doc, "deletion"), bold.notes.length], ["Ben:fastBen: ", [], 0]);
  assert.ok(accept(bold.doc).textContent === "LeavesLeaves grow fast in spring.");
  const beside = go(w, w, doc(p("Leaves grow very fast in spring.")));
  assert.deepEqual([by(beside.doc, "insertion")[0], by(beside.doc, "deletion"), beside.notes.length], ["Dana:very ", [], 0]);
});

test("a letter of someone's put in a word, waiting: the word stays whole when she writes beside it", () => {
  const w = doc(p("The leaf", ins("s", "Ben", 3), " fell."));
  const r = go(w, w, doc(p("The old leafs fell.")));
  assert.deepEqual([by(r.doc, "insertion"), by(r.doc, "deletion"), r.notes.length], [["Dana:old ", "Ben:s"], [], 0]);
});

test("CO2 is one word: two people's CO3 and CO4 aren't mixed", () => {
  const r = go(doc(p("Store CO2 here.")), doc(p("Store CO3 here.")), doc(p("Store CO4 here.")));
  assert.deepEqual([by(r.doc, "deletion"), by(r.doc, "insertion"), r.notes.length], [["Dana:CO3"], ["Dana:CO4"], 1]);
});

test("a paragraph, heading or table of hers still waiting that she then changes: the one waiting changes, no second one", () => {
  const wait = (n, who = "Dana", id = 3) => n.mark([M.insertion.create({ id, author: who })]);
  const cell = (s) => N.table_cell.create(null, p(s)), row = (...c) => N.table_row.create(null, c.map(cell));
  const table = (...rows) => N.table_figure.create({ id: "t1" }, [N.table_caption.create(null, t("Sizes.")), N.table.create(null, rows)]);
  const cases = [
    [p("Roots drink at night."), p("Roots drink at dawn, slowly.")],
    [h(1, "Growth"), h(2, "Growth")],
    [table(row("Leaf", "4")), table(row("Leaf", "4"), row("Root", "9"))],
  ];
  for (const [was, now] of cases) for (const from of [doc(A), doc(A, wait(was))]) {
    const r = go(from, doc(A, wait(was)), doc(A, now));
    assert.equal(r.doc.childCount, 3, `${now}: ${r.doc}`);
    assert.deepEqual([r.notes.length, r.dropped], [0, []], `${now}`);
    assert.equal(r.doc.child(2).attrs.level, now.attrs.level);
    assert.equal(accept(r.doc).child(2).textContent, now.textContent);
  }
  // (taken back; and someone else's, that she took out)
  assert.equal(go(doc(A, wait(cases[0][0])), doc(A, wait(cases[0][0])), doc(A)).doc.childCount, 2);
  const ben = doc(A, wait(cases[0][0], "Ben")), kept = go(ben, ben, doc(A));
  assert.deepEqual([by(kept.doc, "deletion"), by(kept.doc, "insertion"), kept.notes.length], [["Dana:Roots drink at night."], ["Ben:Roots drink at night."], 0]);
  assert.ok(go(kept.doc, kept.doc, doc(A)).doc.eq(kept.doc));
});

test("a paragraph she deletes with only her own words waiting in it: deleted whole, not noted as yours", () => {
  const w = doc(A, p("Roots drink ", ins("slowly ", "Dana", 3), "at night."));
  for (const from of [doc(A, p("Roots drink at night.")), w]) {
    const r = go(from, w, doc(A));
    assert.deepEqual([by(r.doc, "deletion"), by(r.doc, "insertion"), r.notes.length], [["Dana:Roots drink at night."], [], 0]);
  }
});

test("the same words changed by you both keep their note, whichever of you deleted what", () => {
  for (const [mine, hers] of [["Leaves grow in birch.", "Leaves grow in cork."], ["Leaves in spring.", "Leaves shrink in spring."], ["Leaves grow fast in spring.", "Leaves grow slowly in spring."]]) {
    const r = go(doc(A), doc(p(mine)), doc(p(hers)));
    assert.deepEqual([r.clashes.length, r.notes.length], [1, 1], mine);
    assert.match(r.notes[0].text, /You and Dana both changed/);
  }
});

test("someone with no name: tracked under words that aren't one, a sentence says 'someone else'; then given a name", () => {
  const UNKNOWN = "Changed outside prose", o = { author: UNKNOWN, said: "someone else" };
  const r = go(doc(A, fig()), doc(p("Leaves grow in birch."), fig()), doc(p("Leaves grow in cork."), p("Roots too."), fig({ asset: "y.png" })), o);
  assert.ok(by(r.doc, "insertion").length >= 3 && by(r.doc, "insertion").every((x) => x.startsWith(`${UNKNOWN}:`)), by(r.doc, "insertion").join("|"));
  assert.match(r.notes.map((n) => n.text).join(), /someone else/);
  assert.ok(!r.notes.some((n) => n.text.includes(UNKNOWN)));
  // (waiting ones of theirs, combined again: nothing twice, no clash with themselves)
  const next = go(doc(p("Leaves grow in birch.")), go(doc(A), doc(A), doc(p("Leaves grow in birch.")), o).doc, doc(p("Leaves grow in cork.")), { ...o, firstId: 200 });
  assert.deepEqual([by(next.doc, "deletion"), by(next.doc, "insertion"), next.clashes.length], [[`${UNKNOWN}:spring`], [`${UNKNOWN}:cork`], 0]);
  const tr = EditorState.create({ doc: r.doc }).tr, n = by(r.doc, "insertion").length + by(r.doc, "deletion").length;
  assert.equal(relabel(tr, UNKNOWN, "Ana", (m) => m.attrs.id >= 100), n);
  assert.equal(by(tr.doc, "insertion").length + by(tr.doc, "deletion").length, n);
  assert.ok([...by(tr.doc, "insertion"), ...by(tr.doc, "deletion")].every((x) => x.startsWith("Ana:")));
  assert.ok(clean(tr.doc).eq(clean(r.doc)));
  assert.equal(relabel(EditorState.create({ doc: r.doc }).tr, UNKNOWN, "Ana", (m) => m.attrs.id < 100), 0, "only those it's told to");
});

test("changes you accepted don't come back as hers", () => {
  const waiting = doc(p("Leaves grow ", ins("fast ", "Dana", 3), "in spring."));
  const r = go(waiting, doc(p("Leaves grow fast in spring.")), waiting);
  assert.equal(r.changes, 0);
  assert.deepEqual(by(r.doc, "insertion"), []);
});

test("changes you rejected don't come back either", () => {
  const waiting = doc(p("Leaves grow ", ins("fast ", "Dana", 3), "in spring."));
  const r = go(waiting, doc(p("Leaves grow in spring.")), waiting);
  assert.equal(r.doc.textContent, "LeavesLeaves grow in spring.");
});

test("three rounds between two people end with the same words on both sides", () => {
  let file = doc(p("Leaves grow in spring."), p("Roots grow in autumn."));
  let mine = file, hers = file, mineBase = file, hersBase = file;
  const edit = (d, from, to) => { let at = -1; d.descendants((n, pos) => { if (n.isText && at < 0 && n.text.includes(from)) at = pos + n.text.indexOf(from); return true; }); assert.ok(at > 0, from); return EditorState.create({ doc: d }).tr.insertText(to, at, at + from.length).doc; };
  for (const [a, b, c, d] of [["spring", "early spring", "autumn", "late autumn"], ["Leaves", "Green leaves", "Roots", "White roots"], ["grow", "always grow", "late", "very late"]]) {
    hers = edit(hers, a, b);
    if (!hersBase.eq(file)) hers = go(hersBase, hers, file, { author: "Robin", firstId: 900 }).doc;
    file = hersBase = hers;
    mine = edit(mine, c, d);
    mine = go(mineBase, mine, file).doc;
    file = mineBase = mine;
  }
  hers = go(hersBase, hers, file, { author: "Robin", firstId: 900 }).doc;
  assert.equal(clean(hers).textContent, clean(mine).textContent);
  assert.match(clean(mine).textContent, /very late autumn/);
  assert.match(clean(mine).textContent, /early spring/);
});

test("comments: hers come in, one you deleted doesn't come back, one she resolved is resolved", () => {
  const c = (id) => doc(p("Leaves ", t("grow", M.comment.create({ id })), " in spring."));
  const th = (text, resolved = false) => ({ thread: [{ author: "Robin", date: "2026-01-01", text }], resolved });
  const back = go(c("c1"), doc(A), c("c1"), { threads: { base: { c1: th("hm") }, ours: {}, theirs: { c1: th("hm") } } });
  assert.equal(back.comments.length, 0);
  const fresh = go(doc(A), doc(A), c("c2"), { threads: { base: {}, ours: {}, theirs: { c2: th("new") } } });
  assert.equal(fresh.comments.length, 1);
  const done = go(c("c1"), c("c1"), c("c1"), { threads: { base: { c1: th("hm") }, ours: { c1: th("hm") }, theirs: { c1: th("hm", true) } } });
  assert.deepEqual(done.resolved, { c1: true });
});

test("the last net: what's new in hers and isn't in the result is named", () => {
  const cite = (k) => p("As seen ", N.citation.create({ keys: [k] }), ".");
  assert.deepEqual(missing(doc(A), doc(A), doc(A, p("Bark peels.")), doc(A)).sort(), ["Bark", "peels"]);
  assert.deepEqual(missing(doc(A), doc(A), doc(A, p("Bark peels.")), doc(A), ["Dana’s: “Bark peels.”"]), []);
  assert.ok(missing(doc(A), doc(A), doc(A, cite("lee2020")), doc(A, p("As seen."))).includes("cite:lee2020"));
  const s = (x) => N.supplement.create(null, [p(x)]);
  const cut = missing(doc(A, s("Extra words here.")), doc(A, s("Extra words here.")), doc(A, s("Extra words.")), doc(A, s("Extra words here.")));
  assert.deepEqual(cut, ["supplement"], "words she took out there, which Combine left");
});

test("in place: only what differs is touched, the cursor and one undo", () => {
  const paras = Array.from({ length: 60 }, (_, i) => p(`Paragraph number ${i} about leaves.`));
  const before = doc(...paras);
  let state = EditorState.create({ doc: before, plugins: [history()] });
  let at = 0;
  before.descendants((n, pos) => { if (n.isText && n.text.includes("number 30")) at = pos + 12; return true; });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at)));
  const after = go(before, before, doc(...paras.map((x, i) => (i === 5 ? p("Paragraph number 5 about green leaves.") : i === 30 ? p("Paragraph number 30 about dry leaves.") : i === 50 ? p("Bark.") : x)), p("New at the end."))).doc;
  const tr = becomes(closeHistory(state.tr), after);
  tr.step(new SharedStep("m1"));
  assert.ok(tr.doc.eq(after));
  assert.ok(tr.steps.length >= 4 && !tr.steps.some((s) => s.from === 0 && s.to === before.content.size));
  state = state.apply(tr);
  assert.equal(state.selection.$head.parent.textContent.slice(0, 19), "Paragraph number 30");
  assert.equal(state.selection.$head.parentOffset, 12);
  const seen = [];
  const watch = (x) => { state = state.apply(x); for (const s of x.steps) if (s instanceof SharedStep) seen.push(s.on); };
  undo(state, watch);
  assert.ok(state.doc.eq(before));
  redo(state, watch);
  assert.ok(state.doc.eq(after));
  assert.deepEqual(seen, [false, true]);
});

test("in place: any two documents, some very unlike", () => {
  const list = N.bullet_list.create(null, [N.list_item.create(null, p("One.")), N.list_item.create(null, p("Two."))]);
  const docs = [doc(A), doc(p()), doc(list, A), doc(A, list, fig()), doc(fig(), h(2, "Results"), A, A), doc(h(1, "Results"), A, N.supplement.create(null, [p("Extra."), fig({ id: "f9" })])),
    doc(N.blockquote.create(null, [A, list])), doc(p(t("Leaves grow in spring.", strong))), doc(p("aaa"), p("aaa"), p("aa"))];
  for (const x of docs) for (const y of docs) assert.ok(becomes(EditorState.create({ doc: x }).tr, y).doc.eq(y));
});

test("lists lined up", () => {
  assert.deepEqual(lineUp(["a", "b", "c"], ["a", "x", "c"]), [[0, 0], [2, 2]]);
  assert.deepEqual(lineUp([], ["a"]), []);
});

test("200 pairs of versions made at random: every new word of both is there, hers accepted reads as hers, yours never tracked", () => {
  let seed = 20261222;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const words = "leaf root bark stem trunk grows falls slowly early late the a in under over soil light rain".split(" ");
  const sentence = () => Array.from({ length: 4 + rnd(9) }, () => words[rnd(words.length)]);
  for (let k = 0; k < 200; k++) {
    let fresh = 0;
    const base = Array.from({ length: 3 + rnd(5) }, sentence);
    const edit = (who) => {
      const out = base.map((x) => [...x]), made = [];
      const word = () => { const w = `${who}${k}n${fresh++}`; made.push(w); return w; };
      for (let e = 0; e < 1 + rnd(5); e++) {
        const i = rnd(out.length), x = out[i], j = rnd(x.length + 1);
        const what = rnd(6);
        if (what <= 1) x.splice(j, 0, word()); else if (what === 2) x.splice(j, 1, word()); else if (what === 3 && x.length > 3) x.splice(j, 1);
        else if (what === 4) out.splice(i, 0, [word(), ...sentence()]); else if (out.length > 2) out.splice(i, 1);
      }
      const left = new Set(out.flat());
      return { doc: doc(...out.map((x) => p(x.join(" ")))), made: made.filter((w) => left.has(w)) };
    };
    const b = doc(...base.map((x) => p(x.join(" ")))), mine = edit("m"), hers = edit("h");
    const r = go(b, mine.doc, hers.doc);
    const side = (type) => { let out = ""; r.doc.descendants((n) => { if (n.marks.some((m) => m.type === type)) return false; if (n.isText) out += n.text; else if (n.isBlock) out += "\n"; return true; }); return out; };
    const yours = side(M.insertion), after = side(M.deletion);   // (a word changed by letters reads whole on each side: yours with hers rejected, hers accepted)
    const said = r.notes.map((n) => n.text).join(" ") + r.gone.join(" ");
    for (const w of mine.made) assert.ok(yours.includes(w), `${k}: yours, ${w}`);
    for (const w of hers.made) assert.ok(after.includes(w) || said.includes(w), `${k}: hers, ${w}`);
    assert.deepEqual(r.dropped, [], `${k}`);
    r.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type === M.insertion)) for (const w of mine.made) assert.ok(!n.text.split(" ").includes(w) || hers.made.includes(w), `${k}: ${w} isn't hers`); return true; });
    assert.ok(becomes(EditorState.create({ doc: mine.doc }).tr, r.doc).doc.eq(r.doc));
    // (nobody but her wrote: accepted, the document is hers)
    const alone = go(b, b, hers.doc).doc;
    assert.equal(accept(alone).textContent, hers.doc.textContent, `${k}`);
    // (saved so, her changes waiting in it; she writes on and saves again: hers again, nothing twice)
    const on = doc(...hers.doc.content.content.slice(1), p(`h${k}again ends it`));
    const next = go(alone, alone, on);
    assert.equal(accept(next.doc).textContent, on.textContent, `${k}, the second time`);
    assert.deepEqual([next.changes, next.dropped.length], [1, 0], `${k}, one change more`);
  }
});

test("a deletion across a paragraph's end that waits in all three: words typed on either side of it come in there, once", () => {
  // (taken as made, the two are one paragraph: "…early" and "often grows" ran together, and hers came as "earlyoften")
  const words = "leaf root bark stem trunk grows falls slowly early late river under over soil light rain thick brown winter spring".split(" ");
  for (let k = 0; k < 400; k++) {
    const left = [...words], take = (n) => left.splice(0, n), [first, gone, more, next] = [take(1 + (k % 6)), take(k % 4), take(1 + (k % 3)), take(1 + (k % 5))], at = k % (next.length + 1);
    const cut = (...typed) => { const x = [...next]; x.splice(at, 0, ...typed); return [p(first.join(" "), del(` ${gone.join(" ")}`, "Robin", 7)), p(del(`${more.join(" ")} `, "Robin", 7), x.join(" "))]; };
    // (the authors, made from Document Info, may stand between the two, in the window alone: 1 made-up session in 40,000)
    const yours = cut();
    if (k % 2) yours.splice(1, 0, N.author_block.create());
    const r = go(doc(...cut(), A), doc(...yours, p("Green leaves grow in spring.")), doc(...cut("often"), A));
    assert.deepEqual([by(r.doc, "insertion").map((x) => x.replaceAll(" ", "")), r.notes, r.dropped], [["Dana:often"], [], []], `${k}: ${r.doc}`);
    assert.equal(accept(r.doc).content.size, accept(doc(...(k % 2 ? [N.author_block.create()] : []), ...cut("often"), p("Green leaves grow in spring."))).content.size, `${k}: ${r.doc}`);
  }
  // (and across an empty paragraph, where both have typed since: 1 made-up session in 40,000)
  const over = (...typed) => [p("Leaves grow", del(" fast", "Robin", 7)), p(...typed), p(del("Bark ", "Robin", 7), "is thick.")];
  const two = go(doc(...over(), A), doc(...over("Stems bend."), A), doc(...over("Roots drink."), A));
  assert.deepEqual([by(two.doc, "insertion"), two.dropped, clean(two.doc).textContent.split("Leaves grow").length - 1], [["Dana:Roots drink."], [], 2]);   // (once here, once in the last one)
  // (and where hers deleted it again, with more in it: under another id. Or has typed over one side of it, so it waits on the other alone)
  const twoOf = (id, more, first, ...rest) => [p(...first), p(del(`Bark ${more}`, "Robin", id), ...rest)];
  const again = go(doc(...twoOf(7, "", ["Leaves grow", del(" fast", "Robin", 7)], "is thick."), A), doc(...twoOf(7, "", ["Leaves grow", del(" fast", "Robin", 7)], "is thick."), A),
    doc(...twoOf(9, "", ["Leaves", del(" grow fast", "Robin", 9)], "Roots drink. ", "is thick."), A));
  assert.deepEqual([by(again.doc, "insertion"), again.dropped, again.doc.textContent.split("is thick").length - 1], [["Dana:Roots drink. "], [], 1]);
  const half = (...first) => doc(p(...first), p(del("Bark now ", "Robin", 7), "bark holds water"), A), typed = go(half("In all years one", del(" two three", "Robin", 7)), half("In all years one", del(" two three", "Robin", 7)), half("In all years four five"));
  assert.deepEqual([typed.dropped, typed.doc.textContent.split("bark holds water").length - 1, clean(typed.doc).textContent.includes("four five")], [[], 1, true]);
  // (hers has taken it as made: one paragraph there, and nothing twice)
  const cut = doc(p("Leaves grow fast", del(" in the shade.", "Robin", 7)), p(del("Bark ", "Robin", 7), "is thick and brown."), A);
  const r = go(cut, doc(...cut.content.content.slice(1, 3), p("Green leaves grow in spring.")), doc(p("Leaves grow fastis often thick and brown."), A));
  assert.equal(clean(r.doc).textContent.split("brown").length, 2);
});
