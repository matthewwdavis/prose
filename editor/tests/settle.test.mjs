// Accepting and rejecting tracked changes (settle.js): every change rejected, the text is what it was
// before any of them; every change accepted, it's the text with each made; one settled leaves the
// others as they are. For any mix of authors, formatting and blocks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { splitBlock } from "prosemirror-commands";
import { suggestChanges, enableSuggestChanges, transformToSuggestionTransaction } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "../src/schema.js";
import { acceptAll, rejectAll, acceptChange, rejectChange } from "../src/settle.js";
import { acceptAllBy, rejectAllBy, acceptAt, listSuggestions } from "../src/track.js";

const N = schema.nodes, M = schema.marks;
const t = (s, ...marks) => schema.text(s, marks);
const inl = (c) => c.map((x) => (typeof x === "string" ? t(x) : x));
const p = (...c) => N.paragraph.create(null, inl(c));
const doc = (...blocks) => N.doc.create(null, blocks);
const ins = (author, id) => M.insertion.create({ id, author }), del = (author, id) => M.deletion.create({ id, author });
const BOLD = M.strong.create(), ITALIC = M.em.create(), SUP = M.superscript.create(), SUB = M.subscript.create();
const after = (d, command) => { const st = EditorState.create({ doc: d, schema }); let out = d; command(st, (tr) => { out = st.apply(tr).doc; }); out.check(); return out; };
// (each paragraph's text, one after another)
const text = (d) => { const out = []; d.descendants((n) => { if (n.isTextblock) out.push(n.textContent); return !n.isTextblock; }); return out.join("|"); };

// What the document is with its changes settled, read straight from the marks: what goes left out, the
// other marks taken off
const read = (accept, which = () => true) => {
  const goes = accept ? M.deletion : M.insertion, stays = accept ? M.insertion : M.deletion;
  const walk = (n) => {
    if (n.isText) return n;
    const kids = [];
    n.forEach((c) => {
      if (c.marks.some((m) => m.type === goes && which(m))) return;
      kids.push(walk(c).mark(c.marks.filter((m) => !(m.type === stays && which(m)))));
    });
    return n.type.create(n.attrs, kids, n.marks);
  };
  return walk;
};

test("Reject All: words of two people side by side, the second's with formatting that starts with a space", () => {
  for (const look of [BOLD, ITALIC, SUP, SUB]) {
    const d = doc(p("a ", t("x ", ins("Ana", 1)), t("y", ins("Ben", 2)), t(" z", ins("Ben", 2), look), "."));
    assert.equal(text(after(d, rejectAll)), "a .");
    assert.equal(text(after(d, acceptAll)), "a x y z.");
    assert.equal(text(after(d, rejectChange(1))), "a y z.");
    assert.equal(text(after(d, rejectChange(2))), "a x .");
    // (the same words deleted: the same fault in Accept All)
    const gone = doc(p("a ", t("x ", del("Ana", 1)), t("y", del("Ben", 2)), t(" z", del("Ben", 2), look), "."));
    assert.equal(text(after(gone, acceptAll)), "a .");
    assert.equal(text(after(gone, rejectAll)), "a x y z.");
  }
});

test("one change rejected or accepted leaves the next one, by someone else, right beside it", () => {
  const d = doc(p("a", t("x", ins("Ana", 1)), t("y", ins("Ben", 2)), t("z", ins("Cy", 3)), "."));
  assert.equal(text(after(d, rejectChange(1))), "ayz.");
  assert.equal(text(after(d, rejectChange(2))), "axz.");
  assert.equal(text(after(d, rejectAllBy("Ana"))), "ayz.");
  const gone = doc(p("a", t("x", del("Ana", 1)), t("y", del("Ben", 2)), "."));
  assert.equal(text(after(gone, acceptChange(1))), "ay.");
  assert.equal(text(after(gone, acceptAllBy("Ben"))), "ax.");
});

test("at a paragraph's start and end, in a list, a figure's legend and a table's cell", () => {
  const run = [t("x ", ins("Ana", 1)), t("y", ins("Ben", 2)), t(" z", ins("Ben", 2), BOLD), t(" w", ins("Cy", 3), ITALIC)];
  for (const line of [[...run, "tail"], ["head ", ...run], ["head ", ...run, " tail"], run]) {
    const was = line.filter((x) => typeof x === "string").join("");
    const wraps = [
      (c) => p(...c),
      (c) => N.bullet_list.create(null, [N.list_item.create(null, p(...c)), N.list_item.create(null, p("last"))]),
      (c) => N.figure.create({ id: "fig-1", asset: "a.png" }, N.figcaption.create(null, inl(c))),
      (c) => N.table_figure.create({ id: "tbl-1" }, [N.table_caption.create(null, t("T")), N.table.create(null, N.table_row.create(null, [N.table_cell.create(null, p(...c)), N.table_cell.create(null, p("n"))]))]),
    ];
    for (const wrap of wraps) {
      const d = doc(p("Before."), wrap(line), p("After."));
      assert.ok(after(d, rejectAll).eq(doc(p("Before."), wrap(was ? inl(line.filter((x) => typeof x === "string")) : []), p("After."))), text(after(d, rejectAll)));
      assert.ok(after(d, acceptAll).eq(read(true)(d)), text(after(d, acceptAll)));
    }
  }
});

test("spaces either side of a change stay as they were", () => {
  assert.equal(text(after(doc(p("a ", t("x", ins("Ana", 1)), " b")), rejectAll)), "a  b");
  assert.equal(text(after(doc(p("a ", t("x", del("Ana", 1)), " b")), acceptAll)), "a  b");
});

// (typed with Track Changes on: each edit recorded by the library, as the editor does it, under a name)
function typing(d) {
  let s = EditorState.create({ doc: d, schema, plugins: [suggestChanges()] });
  enableSuggestChanges(s, (tr) => { s = s.apply(tr); });
  const named = (author) => {
    const tr = s.tr;
    s.doc.descendants((n, pos) => {
      for (const m of n.marks) if ([M.insertion, M.deletion].includes(m.type) && !m.attrs.author) {
        const mark = m.type.create({ ...m.attrs, author });
        if (n.isInline) tr.removeMark(pos, pos + n.nodeSize, m).addMark(pos, pos + n.nodeSize, mark); else tr.removeNodeMark(pos, m).addNodeMark(pos, mark);
      }
      return true;
    });
    s = s.apply(tr);
  };
  return { get state() { return s; }, edit(author, f) { f(s, (tr) => { s = s.apply(transformToSuggestionTransaction(tr, s)); }); named(author); } };
}
const cursor = (s, at) => s.tr.setSelection(TextSelection.create(s.doc, at));

test("paragraphs split, joined and pasted with Track Changes on: rejected as they were, accepted with nothing left behind", () => {
  // Return after typing, and typing on
  let ed = typing(doc(p("abc"), p("next")));
  ed.edit("Ana", (s, go) => go(s.tr.insertText("X", 4)));
  ed.edit("Ana", (s, go) => go(cursor(s, 5)));
  ed.edit("Ana", (s, go) => splitBlock(s, go));
  ed.edit("Ana", (s, go) => go(s.tr.insertText("Y")));
  assert.equal(text(after(ed.state.doc, rejectAll)), "abc|next");
  assert.equal(text(after(ed.state.doc, acceptAll)), "abcX|Y|next");   // (no character of no width)
  assert.ok(!after(ed.state.doc, acceptAll).textContent.includes("\u200b"));
  // Three paragraphs pasted in the middle of one
  ed = typing(doc(p("abcd")));
  ed.edit("Ben", (s, go) => go(s.tr.replace(3, 3, doc(p("x"), p("Y"), p("z")).slice(1, 8))));
  assert.equal(text(after(ed.state.doc, rejectAll)), "abcd");
  assert.equal(text(after(ed.state.doc, acceptAll)), "abx|Y|zcd");
  // Deleted across an empty paragraph, and from one paragraph's end to the next's start
  ed = typing(doc(p("abc"), p(), p("ghi")));
  ed.edit("Ben", (s, go) => go(s.tr.delete(3, 9)));
  assert.equal(text(after(ed.state.doc, rejectAll)), "abc||ghi");
  assert.equal(text(after(ed.state.doc, acceptAll)), "abhi");
  ed = typing(doc(p("abc"), p("def")));
  ed.edit("Ben", (s, go) => go(s.tr.delete(4, 6)));
  assert.equal(text(after(ed.state.doc, rejectAll)), "abc|def");
  assert.equal(text(after(ed.state.doc, acceptAll)), "abcdef");
});

test("a paragraph made a heading is put back with Reject All, and left alone when another change is rejected", () => {
  const ed = typing(doc(p("abc"), p("next")));
  ed.edit("Ana", (s, go) => go(s.tr.setNodeMarkup(0, N.heading, { level: 2 })));
  ed.edit("Ben", (s, go) => go(s.tr.insertText("Q", 7)));
  const d = ed.state.doc;
  const q = listSuggestions(d).find((s) => s.text === "Q");
  const one = after(d, rejectChange(q.id));
  assert.equal(one.firstChild.type.name, "heading");
  assert.equal(text(one), "abc|next");
  assert.ok(after(d, rejectAll).eq(doc(p("abc"), p("next"))));
  const all = after(d, acceptAll);
  assert.equal(all.firstChild.attrs.level, 2);
  assert.equal(all.firstChild.marks.length, 0);
  // (Accept at the cursor: the change there)
  const st = EditorState.create({ doc: d, schema, selection: TextSelection.create(d, 7) });
  acceptAt(st, (tr) => assert.equal(listSuggestions(tr.doc).length, 0));
});

const random = (seed) => (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };

test("3,000 made-up documents: any mix of authors, formatting and blocks, settled all at once, one by one and person by person", () => {
  const rnd = random(5);
  const LOOKS = [[], [], [], [BOLD], [ITALIC], [SUP], [SUB], [BOLD, ITALIC]];
  const WHO = ["Ana", "Ben", "Cy"], BITS = ["a", " b", "c ", " ", "  ", " d ", "e f", ", g", "\u03b1", "h."];
  let id = 0;
  const run = () => {   // (one person's change, of one to three stretches of different looks, words struck and new)
    const who = WHO[rnd(3)], n = ++id;
    return Array.from({ length: 1 + rnd(3) }, () => {
      const mark = (rnd(3) ? ins : del)(who, n), look = LOOKS[rnd(LOOKS.length)];
      return rnd(8) ? t(BITS[rnd(BITS.length)], mark, ...look) : N.citation.create({ keys: [`k${rnd(9)}`] }, null, [mark]);
    });
  };
  const line = () => Array.from({ length: rnd(6) }, () => (rnd(3) ? run() : [t(BITS[rnd(BITS.length)], ...LOOKS[rnd(LOOKS.length)])])).flat();
  const para = () => N.paragraph.create(null, line());
  const block = () => [
    para, para, para,
    () => N.heading.create({ level: 1 + rnd(3) }, line()),
    () => N.bullet_list.create(null, [N.list_item.create(null, p("First.")), ...Array.from({ length: 1 + rnd(2) }, () => whole(N.list_item.create(null, para())))]),
    () => N.figure.create({ id: `fig-${++id}`, asset: "a.png" }, N.figcaption.create(null, line())),
    () => N.table_figure.create({ id: `tbl-${++id}` }, [N.table_caption.create(null, line()), N.table.create(null, N.table_row.create(null, [0, 1].map(() => N.table_cell.create(null, para()))))]),
    () => N.math_display.create({ tex: "x" }),
  ][rnd(8)]();
  const whole = (n) => (rnd(5) ? n : n.mark([(rnd(2) ? ins : del)(WHO[rnd(3)], ++id)]));
  let settled = 0;
  for (let k = 0; k < 3000; k++) {
    const d = doc(p("Start."), ...Array.from({ length: 1 + rnd(3) }, () => whole(block())), p("End."));
    d.check();
    const say = () => `${k}: ${JSON.stringify(d.toJSON())}`;
    for (const accept of [true, false]) {
      assert.ok(after(d, accept ? acceptAll : rejectAll).eq(read(accept)(d)), say());
      let one = d;
      for (const s of listSuggestions(d)) {
        assert.ok(after(d, (accept ? acceptChange : rejectChange)(s.id)).eq(read(accept, (m) => m.attrs.id === s.id)(d)), `${s.id} ${say()}`);
        if (listSuggestions(one).some((x) => x.id === s.id)) one = after(one, (accept ? acceptChange : rejectChange)(s.id));
        settled++;
      }
      assert.ok(one.eq(read(accept)(d)), say());
      for (const who of WHO) assert.ok(after(d, (accept ? acceptAllBy : rejectAllBy)(who)).eq(read(accept, (m) => m.attrs.author === who)(d)), `${who} ${say()}`);
    }
  }
  assert.ok(settled > 15000, String(settled));
});

test("2,000 documents typed in with Track Changes on: words typed, replaced and deleted by two people, also across paragraphs", () => {
  const rnd = random(3), LOOKS = [[], [], [BOLD], [ITALIC]];
  // Where the cursor can go, by the text as it reads now
  const places = (d) => {
    const out = [];
    d.forEach((b, off) => {
      out.push(off + 1);
      b.forEach((c, o) => { if (!c.marks.some((m) => m.type === M.deletion)) for (let i = 0; i < c.text.length; i++) if (c.text[i] !== "\u200b") out.push(off + 2 + o + i); });
    });
    return out;
  };
  for (let k = 0; k < 2000; k++) {
    const across = k % 2 === 1;   // (across paragraphs too: then what's accepted isn't compared, as the places don't line up)
    const base = doc(...Array.from({ length: 2 + rnd(3) }, () => p(t(["abc def", "gh i", "k", " lm ", "nop qr st"][rnd(5)], ...LOOKS[rnd(4)]))));
    const ed = typing(base);
    let plain = base;
    for (let e = 1 + rnd(5); e > 0; e--) {
      const pp = across ? places(ed.state.doc) : places(plain), tp = places(ed.state.doc);
      const a = rnd(pp.length), what = rnd(3), b = Math.min(pp.length - 1, a + (what === 0 ? 0 : 1 + rnd(6)));
      if (!across && !plain.resolve(pp[a]).sameParent(plain.resolve(pp[b]))) continue;
      const words = what === 1 ? null : t(["x", " y", "z ", " "][rnd(4)], ...LOOKS[rnd(4)]);
      const change = (tr, x, y) => (words ? tr.replaceWith(x, y, words) : tr.delete(x, y));
      if (!across) plain = change(EditorState.create({ doc: plain, schema }).tr, pp[a], pp[b]).doc;
      ed.edit(["Ana", "Ben"][rnd(2)], (s, go) => go(change(s.tr, tp[a], tp[b])));
    }
    const say = `${k}: ${ed.state.doc}`;
    assert.equal(text(after(ed.state.doc, rejectAll)), text(base), say);
    if (!across) assert.equal(text(after(ed.state.doc, acceptAll)), text(plain), say);
  }
});
