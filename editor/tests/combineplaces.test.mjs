// Combine and where text appears: a co-author's leaving out or putting back of a passage, and a
// passage put in some Layout versions only, its words the same, come in as tracked changes like any
// other; where both changed it, both are kept and noted (combineplaces.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { applySuggestions, revertSuggestions } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "../src/schema.js";
import { combineOne } from "../src/combine.js";
import { placeOf, placesOf, everywhere, didTo } from "../src/combineplaces.js";
import { versionsFor, describeVersions } from "../src/combinerest.js";

const N = schema.nodes, M = schema.marks;
const LO = M.leftout.create(), V = (...names) => M.version.create({ names });
const t = (s, ...marks) => schema.text(s, marks);
const p = (...c) => N.paragraph.create(null, c.map((x) => (typeof x === "string" ? t(x) : x)));
const doc = (...blocks) => N.doc.create(null, [N.title.create(null, t("Leaf area")), ...blocks]);
const eq = (...marks) => N.math_display.create({ tex: "a = b", id: "eq-1" }, null, marks);
const after = (d, command) => { const st = EditorState.create({ doc: d, schema }); let out = d; command(st, (tr) => { out = st.apply(tr).doc; }); return out; };
const accepted = (d) => after(d, applySuggestions), rejected = (d) => after(d, revertSuggestions);
// Every change rejected, read straight from the marks (the library's Reject All can leave words of a
// second change that starts with a space right after another's)
const before = (n) => {
  if (n.isText) return n;
  const kids = [];
  n.forEach((c) => { if (!c.marks.some((m) => m.type === M.insertion)) kids.push(before(c)); });
  return n.type.create(n.attrs, kids.map((c) => c.mark(c.marks.filter((m) => m.type !== M.deletion))), n.marks);
};
// What a document reads as: each block's words with where they appear ("%…%" left out, "[Paper:…]")
const reads = (d) => {
  const show = (n) => {
    let out = "";
    n.forEach((c) => {
      const key = placeOf(c.marks);
      const x = c.isText ? c.text : c.isInline ? "@" : show(c) || c.type.name;
      if (!key) { out += x; return; }
      const [o, names] = JSON.parse(key);
      out += `${o ? "%" : ""}${names ? `[${names}:` : ""}${x}${names ? "]" : ""}${o ? "%" : ""}`;
    });
    return out.replaceAll("%%", "").replace(/\]\[[^:\]]*:/g, "");
  };
  const list = [];
  d.forEach((n) => { if (n.type === N.title) return; const k = placeOf(n.marks); const x = show(n) || n.type.name; list.push(k ? `${JSON.parse(k)[0] ? "%" : ""}${JSON.parse(k)[1] ? `[${JSON.parse(k)[1]}]` : ""}${x}` : x); });
  return list;
};
const by = { author: "Nora", me: "Malcolm" };

test("a sentence they left out: one tracked change under their name; accepted it's left out, rejected as it was", () => {
  const base = doc(p("Trees grow tall. Leaves are green."), p("Roots spread."));
  const theirs = doc(p("Trees grow tall. ", t("Leaves are green.", LO)), p("Roots spread."));
  const res = combineOne(base, base, theirs, by);
  assert.equal(res.changes, 1);
  assert.equal(res.clashes.length + res.conflicts.length + res.leftOut.length, 0);
  assert.deepEqual(reads(accepted(res.doc)), ["Trees grow tall. %Leaves are green.%", "Roots spread."]);
  assert.deepEqual(reads(rejected(res.doc)), ["Trees grow tall. Leaves are green.", "Roots spread."]);
  let who = new Set();
  res.doc.descendants((n) => { for (const m of n.marks) if (m.type === M.insertion || m.type === M.deletion) who.add(`${m.attrs.author}/${m.attrs.id}`); });
  assert.deepEqual([...who], ["Nora/1"]);
});

test("a passage they put back, and a whole paragraph they left out", () => {
  const base = doc(p("Trees grow ", t("very ", LO), "tall."), p("Roots spread."));
  const theirs = doc(p("Trees grow very tall."), p(t("Roots spread.", LO)));
  const res = combineOne(base, base, theirs, by);
  assert.equal(res.changes, 2);
  assert.deepEqual(reads(accepted(res.doc)), ["Trees grow very tall.", "%Roots spread.%"]);
  assert.deepEqual(reads(rejected(res.doc)), reads(base));
});

test("text they put in one Layout version only", () => {
  const base = doc(p("Trees grow tall. Leaves are green."));
  const theirs = doc(p("Trees grow tall. ", t("Leaves are green.", V("Thesis"))));
  const res = combineOne(base, base, theirs, by);
  assert.equal(res.changes, 1);
  assert.deepEqual(reads(accepted(res.doc)), ["Trees grow tall. [Thesis:Leaves are green.]"]);
  assert.deepEqual(reads(rejected(res.doc)), reads(base));
});

test("words they changed within one version, yours changed elsewhere: only that comes in, in its version", () => {
  const base = doc(p("Trees grow tall. ", t("Leaves are green.", V("Thesis"))));
  const mine = doc(p("Trees grow very tall. ", t("Leaves are green.", V("Thesis"))));
  const theirs = doc(p("Trees grow tall. ", t("Leaves are pale green.", V("Thesis"))));
  const res = combineOne(base, mine, theirs, by);
  assert.equal(res.changes, 1);
  assert.deepEqual(reads(accepted(res.doc)), ["Trees grow very tall. [Thesis:Leaves are pale green.]"]);
  assert.deepEqual(reads(rejected(res.doc)), reads(mine));
});

test("both did the same: nothing to choose; only you did: yours stays", () => {
  const base = doc(p("Trees grow tall."), eq());
  const out = doc(p(t("Trees grow tall.", LO)), eq(LO));
  for (const theirs of [out, base]) {
    const res = combineOne(base, out, theirs, by);
    assert.equal(res.changes, 0);
    assert.equal(res.notes.length, 0);
    assert.deepEqual(reads(res.doc), reads(out));
  }
});

test("both changed where the same words appear, differently: both there, side by side, noted", () => {
  const base = doc(p("Trees grow tall. Leaves are green."));
  const mine = doc(p("Trees grow tall. ", t("Leaves are green.", V("Paper"))));
  const theirs = doc(p("Trees grow tall. ", t("Leaves are green.", V("Thesis"))));
  const res = combineOne(base, mine, theirs, by);
  assert.deepEqual(res.clashes.map((c) => c.text), ["You and Nora both changed where these words appear: keep one. Yours: only in Paper. Nora: only in Thesis."]);
  assert.ok(res.clashes[0].id && res.clashes[0].to > res.clashes[0].from, "a note on the words");
  assert.deepEqual(reads(accepted(res.doc)), reads(theirs));
  assert.deepEqual(reads(rejected(res.doc)), reads(mine));
});

test("they left out a passage you've since changed: your new words go with it, nothing lost", () => {
  const base = doc(p("Trees grow tall. Leaves are green."));
  const mine = doc(p("Trees grow tall. Leaves are dark green."));
  const theirs = doc(p("Trees grow tall. ", t("Leaves are green.", LO)));
  const res = combineOne(base, mine, theirs, by);
  assert.deepEqual(reads(accepted(res.doc)), ["Trees grow tall. %Leaves are dark green.%"]);
  assert.deepEqual(reads(rejected(res.doc)), reads(mine));
});

test("you left out a passage they've since changed: their new words are left out with it, not printed alone", () => {
  const base = doc(p("Trees grow tall. Leaves are green."));
  const mine = doc(p("Trees grow tall. ", t("Leaves are green.", LO)));
  const theirs = doc(p("Trees grow tall. Leaves are dark green."));
  const res = combineOne(base, mine, theirs, by);
  assert.deepEqual(reads(accepted(res.doc)), ["Trees grow tall. %Leaves are dark green.%"]);
  assert.deepEqual(reads(rejected(res.doc)), reads(mine));
});

test("a whole equation left out, put back, put in a version; both changed it", () => {
  const base = doc(p("Trees."), eq(), p("Roots."));
  const theirs = doc(p("Trees."), eq(LO), p("Roots."));
  const one = combineOne(base, base, theirs, by);
  assert.equal(one.changes, 1);
  assert.deepEqual(reads(accepted(one.doc)), reads(theirs));
  assert.deepEqual(reads(rejected(one.doc)), reads(base));
  const back = combineOne(theirs, theirs, base, by);
  assert.deepEqual(reads(accepted(back.doc)), reads(base));
  const both = combineOne(base, doc(p("Trees."), eq(V("Paper")), p("Roots.")), theirs, by);
  assert.equal(both.clashes.length, 1);
  assert.match(both.clashes[0].text, /^You and Nora both changed this paragraph|^You and Nora both changed this equation/);
  assert.deepEqual(reads(accepted(both.doc)), reads(theirs));
  assert.deepEqual(reads(rejected(both.doc)), ["Trees.", "[Paper]math_display", "Roots."]);
});

test("a second co-author's copy after the first's: the equation the first left out isn't taken for a new one", () => {
  const base = doc(p("Trees."), eq(), p("Roots."));
  const ana = doc(p("Trees."), eq(LO), p("Roots."));
  const r1 = combineOne(base, base, ana, { author: "Ana", me: "Malcolm" });
  const again = combineOne(base, r1.doc, ana, { author: "Ben", me: "Malcolm", firstId: r1.next });
  assert.equal(again.changes, 0, "Ben did the same");
  assert.equal(again.notes.length, 0);
  assert.ok(again.doc.eq(r1.doc));
  const ben = doc(p("Trees."), eq(V("Thesis")), p("Roots."));
  const r2 = combineOne(base, r1.doc, ben, { author: "Ben", me: "Malcolm", firstId: r1.next });
  assert.match([...r2.clashes].map((c) => c.text).join(), /^Ana and Ben both changed this/);
});

test("a paragraph you deleted or rewrote that they only left out: a note says so", () => {
  const base = doc(p("Trees grow tall."), p("Leaves are green in spring."));
  const theirs = doc(p("Trees grow tall."), p(t("Leaves are green in spring.", LO)));
  const gone = combineOne(base, doc(p("Trees grow tall.")), theirs, by);
  assert.match(gone.notes[0].text, /^Nora left out the paragraph that came after this one, which you've deleted/);
  const rewrote = combineOne(base, doc(p("Trees grow tall."), p("Foliage is visibly reduced.")), theirs, by);
  assert.match(rewrote.notes[0].text, /^Nora left out this paragraph's earlier version, which you rewrote/);
});

test("in a table's cell, and a figure's legend, the same way", () => {
  const cell = (...c) => N.table_cell.create(null, p(...c));
  const table = (...c) => N.table_figure.create({ id: "tab-1" }, [N.table_caption.create(null, t("Heights.")), N.table.create(null, N.table_row.create(null, [cell("Trees"), cell(...c)]))]);
  const fig = (...c) => N.figure.create({ id: "fig-a", asset: "a.png", width: 80, height: 40 }, N.figcaption.create(null, c));
  const base = doc(table("4 m, about"), fig(t("Leaves. Scale bar, 1 mm.")));
  const theirs = doc(table("4 m", t(", about", LO)), fig(t("Leaves. "), t("Scale bar, 1 mm.", V("Thesis"))));
  const res = combineOne(base, base, theirs, by);
  assert.equal(res.changes, 2);
  assert.equal(res.notes.length, 0);
  assert.deepEqual(reads(accepted(res.doc)), reads(theirs));
  assert.deepEqual(reads(rejected(res.doc)), reads(base));
});

test("words a first co-author added, inside a passage the second left out: with it, and a note says so", () => {
  const base = doc(p("Trees grow tall. Leaves are green."));
  const r1 = combineOne(base, base, doc(p("Trees grow tall. Leaves are dark green.")), { author: "Ana", me: "Malcolm" });
  const r2 = combineOne(base, r1.doc, doc(p("Trees grow tall. ", t("Leaves are green.", LO))), { author: "Ben", me: "Malcolm", firstId: r1.next });
  assert.deepEqual(reads(accepted(r2.doc)), ["Trees grow tall. %Leaves are dark green.%"]);
  assert.equal(r2.clashes.length, 1);
  assert.match(r2.clashes[0].text, /^Ben left out the text around these words, which Ana added since it was sent/);
  assert.deepEqual(reads(rejected(r2.doc)), reads(base));
});

test("in a list the same way; their comment on words they left out is on the words that stay", () => {
  const li = (...c) => N.list_item.create(null, p(...c));
  const base = doc(N.bullet_list.create(null, [li("One thing."), li("Another thing.")]));
  const theirs = doc(N.bullet_list.create(null, [li("One thing."), li(t("Another", LO, M.comment.create({ id: "n1" })), t(" thing.", LO))]));
  const res = combineOne(base, base, theirs, { ...by, threads: { n1: { thread: [{ author: "Nora", text: "Needed?" }] } } });
  assert.equal(res.changes, 1);
  assert.equal(res.comments.length, 1);
  const on = [];
  res.doc.nodesBetween(res.comments[0].from, res.comments[0].to, (n) => { if (n.isText) on.push(n); });
  assert.ok(on.length && on.every((n) => n.marks.some((m) => m.type === M.insertion)));
  assert.ok(accepted(res.doc).eq(everywhereBut(theirs)));
});
const everywhereBut = (d) => { const st = EditorState.create({ doc: d, schema }); return st.apply(st.tr.removeMark(0, d.content.size, M.comment)).doc; };

test("a Word copy, which carries none of this, against the document as sent: what you left out or put in a version since stays yours", () => {
  const sent = doc(p("Trees grow tall. ", t("Leaves are green.", V("Paper"))), p("Roots spread."));
  const theirs = doc(p("Trees grow very tall. Leaves are green."), p("Roots spread."));
  const res = combineOne(everywhere(sent), sent, theirs, by);
  assert.equal(res.changes, 1);
  assert.equal(res.notes.length, 0);
  assert.deepEqual(reads(accepted(res.doc)), ["Trees grow very tall. [Paper:Leaves are green.]", "Roots spread."]);
  assert.equal(placesOf(everywhere(sent)), "");
});

test("Layout versions the text names that the document doesn't have are added to its own, with their journal", () => {
  const ours = { list: [{ name: "Paper", journal: "nature" }], shown: "Paper", all: null };
  assert.equal(versionsFor(["Paper"], ours, null), null);
  assert.deepEqual(versionsFor(["Paper", "Thesis"], ours, { list: [{ name: "Thesis", journal: "ucd" }] }), {
    versions: { ...ours, list: [ours.list[0], { name: "Thesis", journal: "ucd" }] }, added: ["Thesis"] });
  assert.deepEqual(versionsFor(["Talk"], null, null).versions, { list: [{ name: "Talk", journal: null }], shown: null, all: null });
  assert.match(describeVersions(["Thesis"]), /“Thesis”/);
  assert.equal(describeVersions([]), "");
  const b = p("Leaves."), o = p(t("Leaves.", V("Thesis")));
  assert.equal(didTo(b, o, true), "put only in Thesis");
  assert.equal(didTo(o, b, true), "put in every version");
});

// Many small documents, made at random (the same each run): nothing is lost and nothing is silent
test("any mix of edits, leaving out and versions: theirs alone, accepted reads as theirs and rejected as sent; with yours, rejected reads as yours, and yours alone is untouched", () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const WORDS = "trees leaves roots bark grow tall green wide spring orchard soil shade water light root stem bud".split(" ");
  const LOOKS = [[], [], [], [LO], [V("Paper")], [V("Thesis")]];
  const start = () => Array.from({ length: 6 + rnd(6) }, () => ({ w: WORDS[rnd(WORDS.length)], m: rnd(4) ? [] : LOOKS[rnd(LOOKS.length)] }));
  const edit = (ws) => {
    const out = ws.map((x) => ({ ...x }));
    for (let k = 1 + rnd(3); k > 0; k--) {
      const at = rnd(out.length);
      if (rnd(5) < 3) { const m = LOOKS[rnd(LOOKS.length)], end = Math.min(out.length, at + 1 + rnd(4)); for (let x = at; x < end; x++) out[x].m = m; }
      else if (rnd(2) && out.length > 4) out.splice(at, 1);
      else out.splice(at, 0, { w: `new${rnd(99)}`, m: out[at].m });
    }
    return out;
  };
  const make = (ws) => doc(p(...ws.map((x, k) => t(k < ws.length - 1 ? `${x.w} ` : `${x.w}`, ...x.m))), p("The end."));
  for (let k = 0; k < 1500; k++) {
    const b = start(), base = make(b), mine = make(edit(b)), theirs = make(edit(b));
    const label = JSON.stringify({ k, base: reads(base), mine: reads(mine), theirs: reads(theirs) });
    const alone = combineOne(base, base, theirs, by);
    assert.deepEqual(reads(accepted(alone.doc)), reads(theirs), label);
    assert.deepEqual(reads(rejected(alone.doc)), reads(base), label);
    assert.equal(alone.clashes.length, 0, label);
    const yours = combineOne(base, mine, base, by);
    assert.deepEqual(reads(yours.doc), reads(mine), label);
    assert.equal(yours.changes, 0, label);
    const both = combineOne(base, mine, theirs, by);
    assert.deepEqual(reads(rejected(both.doc)), reads(mine), label);
    // (two co-authors' copies, one after the other: both rejected, as it was sent)
    const second = combineOne(base, alone.doc, mine, { author: "Ben", me: "Malcolm", firstId: alone.next });
    assert.deepEqual(reads(before(second.doc)), reads(base), label);
  }
  // With yours: every word all three have ends up where theirs put it, if they moved it, else where
  // yours has it; and where both moved it, differently, there's a note
  const where = (d) => {
    const out = new Map();
    d.descendants((n) => { if (n.isText) for (const w of n.text.split(" ")) if (/^w[a-m]$/.test(w)) out.set(w, placeOf(n.marks)); return true; });
    return out;
  };
  for (let k = 0; k < 1500; k++) {
    const b = Array.from({ length: 6 + rnd(6) }, (_, i) => ({ w: `w${"abcdefghijklm"[i]}`, m: rnd(4) ? [] : LOOKS[rnd(LOOKS.length)] }));
    const base = make(b), mine = make(edit(b)), theirs = make(edit(b));
    const res = combineOne(base, mine, theirs, by);
    if (res.conflicts.length || res.leftOut.length) continue;   // (rewritten: yours, theirs in a note)
    const [x, y, z, got] = [base, mine, theirs, accepted(res.doc)].map(where);
    const label = JSON.stringify({ k, base: reads(base), mine: reads(mine), theirs: reads(theirs), got: reads(accepted(res.doc)) });
    for (const [w, was] of x) {
      if (!y.has(w) || !z.has(w)) continue;
      assert.equal(got.get(w), z.get(w) === was ? y.get(w) : z.get(w), `${w} ${label}`);
      if (z.get(w) !== was && y.get(w) !== was && y.get(w) !== z.get(w)) assert.ok(res.clashes.length, `${w} ${label}`);
    }
  }
});

test("any mix of whole blocks (paragraphs, equations, figures, lists) edited, left out, put in versions, added and deleted", () => {
  let seed = 11;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const LOOKS = [[], [], [LO], [V("Paper")], [V("Thesis")]];
  const WORDS = "trees leaves roots bark grow tall green wide spring orchard soil shade water light".split(" ");
  let made = 0;
  const words = () => Array.from({ length: 4 + rnd(5) }, () => WORDS[rnd(WORDS.length)]).join(" ");
  const fresh = () => ({ kind: ["p", "p", "p", "eq", "fig", "list"][rnd(6)], id: ++made, w: words(), m: rnd(3) ? [] : LOOKS[rnd(LOOKS.length)] });
  const block = (x) => x.kind === "eq" ? N.math_display.create({ tex: `x_{${x.id}} = 1`, id: `eq-${x.id}` }, null, x.m)
    : x.kind === "fig" ? N.figure.create({ id: `fig-${x.id}`, asset: `${x.id}.png`, width: 80, height: 40 }, N.figcaption.create(null, t(`Legend ${x.id} ${x.w}.`)), x.m)
      : x.kind === "list" ? N.bullet_list.create(null, [N.list_item.create(null, p(t(`Item ${x.id} ${x.w}.`, ...x.m))), N.list_item.create(null, p(`Last item ${x.id}.`))])
        : p(t(`Paragraph ${x.id} ${x.w}.`, ...x.m));
  const make = (xs) => doc(...xs.map(block), p("The end."));
  const edit = (xs) => {
    const out = xs.map((x) => ({ ...x }));
    for (let k = 1 + rnd(3); k > 0; k--) {
      const at = rnd(out.length), what = rnd(6);
      if (what < 3) out[at].m = LOOKS[rnd(LOOKS.length)];
      else if (what === 3) out[at].w += ` ${WORDS[rnd(WORDS.length)]}`;
      else if (what === 4 && out.length > 2) out.splice(at, 1);
      else out.splice(at, 0, fresh());
    }
    return out;
  };
  for (let k = 0; k < 1500; k++) {
    const b = Array.from({ length: 3 + rnd(4) }, fresh);
    const base = make(b), mine = make(edit(b)), theirs = make(edit(b));
    const label = JSON.stringify({ k, base: reads(base), mine: reads(mine), theirs: reads(theirs) });
    const alone = combineOne(base, base, theirs, by);
    assert.deepEqual(reads(accepted(alone.doc)), reads(theirs), label);
    assert.deepEqual(reads(rejected(alone.doc)), reads(base), label);
    const yours = combineOne(base, mine, base, by);
    assert.deepEqual(reads(yours.doc), reads(mine), label);
    const both = combineOne(base, mine, theirs, by);
    assert.deepEqual(reads(rejected(both.doc)), reads(mine), label);
    // (two co-authors' copies, one after the other: both rejected, as it was sent)
    const second = combineOne(base, alone.doc, mine, { author: "Ben", me: "Malcolm", firstId: alone.next });
    assert.deepEqual(reads(before(second.doc)), reads(base), label);
  }
});
