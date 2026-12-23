// Accepting and rejecting tracked changes (settle.js): every change rejected, the text is what it was
// before any of them; every change accepted, it's the text with each made; one settled leaves the
// others as they are. For any mix of authors, formatting and blocks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { splitBlock } from "prosemirror-commands";
import { suggestChanges, enableSuggestChanges } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "../src/schema.js";
import { acceptAll, rejectAll, acceptChange, rejectChange } from "../src/settle.js";
import { acceptAllBy, rejectAllBy, acceptAt, listSuggestions, authorPlugin } from "../src/track.js";
import { record } from "../src/trackrecord.js";
import { combineOne } from "../src/combine.js";
import { combineShared } from "../src/sharedmerge.js";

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

// (typed with Track Changes on: each edit recorded as the editor does it, and named by its own plugin)
function typing(d) {
  let who = "", ids = null;
  let s = EditorState.create({ doc: d, schema, plugins: [suggestChanges(), authorPlugin(() => who)] });
  enableSuggestChanges(s, (tr) => { s = s.apply(tr); });
  return { get state() { return s; }, get mapping() { return ids; }, edit(author, f) { who = author; f(s, (tr) => { const r = record(tr, s, who); ids = r.mapping; s = s.apply(r); }); } };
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

test("a break's marker left alone in a paragraph (someone else took the break out at the same moment) goes with its change", () => {
  const d = doc(p("eac", t("\u200b", del("Ben", 1)), "h ", t("tree", del("Ann", 2)), "."));
  for (const how of [rejectAll, rejectChange(1)]) assert.equal(text(after(d, how)), "each tree.");
  assert.equal(text(after(d, acceptAll)), "each .");
  // (a character of no width that was in the text, deleted with the words around it, comes back with them)
  assert.equal(text(after(doc(p("a", t("b\u200bc", del("Ben", 1)), "d")), rejectAll)), "ab\u200bcd");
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

// (made-up numbers that don't repeat, as random's soon do)
const numbers = (a) => (n) => { a = (a + 0x6D2B79F5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * n); };

test("a deletion across a paragraph break beside another change: accepted, the paragraphs are one; rejected, two", () => {
  const cut = (from, to) => (s, go) => go(s.tr.delete(from, to));
  const put = (from, words, to = from) => (s, go) => go(s.tr.insertText(words, from, to));
  const [abc, def] = [p("abc def"), p("ghi jkl")];
  const cases = [
    // (deleted across it, then a part of the same words again: one change, in two pieces to the library)
    ["again, up to the break", [["Ana", cut(3, 10)], ["Ana", cut(3, 8)]], "abghi jkl"],
    ["again, from the break on", [["Ana", cut(6, 12)], ["Ana", cut(10, 12)]], "abc di jkl"],
    ["again, more of the first paragraph", [["Ana", cut(6, 10)], ["Ana", cut(3, 10)]], "abghi jkl"],
    // (and by someone else: the break stays the first one's)
    ["by someone else, then more after it", [["Ben", cut(6, 12)], ["Ana", cut(10, 14)]], "abc djkl"],
    ["by someone else, then across it", [["Ben", cut(8, 12)], ["Ana", cut(6, 10)]], "abc di jkl"],
    ["by someone else, a part of theirs", [["Ben", cut(6, 14)], ["Ana", cut(6, 10)]], "abc djkl"],
    // (words of someone else's deleted before, on one side)
    ["someone else's before it", [["Ben", cut(10, 14)], ["Ana", cut(8, 10)]], "abc defjkl"],
    ["typed over, across it", [["Ana", put(6, "X", 12)]], "abc dXi jkl"],
    ["typed at the join", [["Ana", cut(8, 10)], ["Ana", put(8, "X")]], "abc defXghi jkl"],
  ];
  for (const [what, edits, want] of cases) {
    const ed = typing(doc(abc, def));
    for (const [who, f] of edits) ed.edit(who, f);
    assert.equal(text(after(ed.state.doc, acceptAll)), want, `${what}: ${ed.state.doc}`);
    assert.equal(text(after(ed.state.doc, rejectAll)), "abc def|ghi jkl", `${what}: ${ed.state.doc}`);
  }
});

test("10,000 documents typed in with Track Changes on, by two people, also across paragraphs and with Return: accepted as each edit made it, rejected as it was, no id two people's", () => {
  const LOOKS = [[], [], [BOLD], [ITALIC]], live = (c) => !c.marks.some((m) => m.type === M.deletion);
  // Where the cursor can go: its paragraph, and how many characters that read now come before it
  const places = (d) => {
    const out = [];
    let n = 0, block = 0;
    d.forEach((b, off) => {
      out.push({ pos: off + 1, block, n });
      b.forEach((c, o) => { if (live(c)) for (let i = 0; i < c.text.length; i++) if (c.text[i] !== "\u200b") out.push({ pos: off + 2 + o + i, block, n: ++n }); });
      block++;
    });
    return out;
  };
  const breaks = (d) => { const out = []; d.forEach((b, off) => out.push(off + b.nodeSize)); return out.slice(0, -1); };
  let across = 0;
  for (let k = 0; k < 10000; k++) {
    const rnd = numbers(300009 + k);
    const base = doc(...Array.from({ length: 2 + rnd(3) }, () => p(t(["abc def", "gh i", "k", " lm ", "nop qr st"][rnd(5)], ...LOOKS[rnd(4)]))));
    const ed = typing(base);
    // The text it should be: its characters, and after how many of them each break comes (dead: deleted)
    const chars = [...text(base).replaceAll("|", "")];
    let ends = [], n = 0;
    base.forEach((b) => ends.push({ at: (n += b.textContent.length), dead: false }));
    ends.pop();
    for (let e = 1 + rnd(5); e > 0; e--) {
      const pp = places(ed.state.doc), a = rnd(pp.length), what = rnd(4), x = pp[a], y = pp[Math.min(pp.length - 1, a + (what % 3 ? 1 + rnd(6) : 0))], who = ["Ana", "Ben"][rnd(2)];
      if (what === 3) {   // Return
        const olds = breaks(ed.state.doc);
        ed.edit(who, (s, go) => splitBlock(s.apply(cursor(s, x.pos)), go));
        const at = olds.map((q) => ed.mapping.map(q, -1));
        ends = breaks(ed.state.doc).map((q) => ends[at.indexOf(q)] || { at: x.n, dead: false, put: who });
        continue;
      }
      const words = what === 1 ? null : t(["x", " y", "z ", " "][rnd(4)], ...LOOKS[rnd(4)]), more = (words ? words.text.length : 0) - (y.n - x.n);
      if (x.block !== y.block) across++;
      chars.splice(x.n, y.n - x.n, ...(words ? words.text : ""));
      ends.forEach((v, i) => { if (i >= y.block) v.at += more; else if (i >= x.block) { v.dead = true; v.gone = v.put === who; v.at = x.n; } });
      ends = ends.filter((v) => !v.gone);   // (a break you put in and deleted was never there; someone else's stays, crossed out)
      ed.edit(who, (s, go) => go(words ? s.tr.replaceWith(x.pos, y.pos, words) : s.tr.delete(x.pos, y.pos)));
    }
    const cuts = [0, ...ends.filter((v) => !v.dead).map((v) => v.at), chars.length], d = ed.state.doc, say = `${k}: ${base} -> ${d}`;
    assert.equal(text(after(d, acceptAll)), cuts.slice(1).map((c, i) => chars.slice(cuts[i], c).join("")).join("|"), say);
    assert.equal(text(after(d, rejectAll)), text(base), say);
    const whose = new Map();
    d.descendants((c) => { for (const m of c.marks) if (m.attrs.author) { assert.equal(whose.get(m.attrs.id) || m.attrs.author, m.attrs.author, say); whose.set(m.attrs.id, m.attrs.author); } });
  }
  assert.ok(across > 5000, String(across));
});

test("4,000 documents a co-author writes on in, beside changes of theirs still waiting, combined again: rejected as they were, accepted as theirs, nothing twice", () => {
  // (another order of made-up numbers: random's repeats too soon for these)
  let a = 11;
  const rnd = (n) => { a = (a + 0x6D2B79F5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * n); };
  const LOOKS = [[], [], [], [], [BOLD], [ITALIC]], WORDS = ["a", "b", "c", "the", "the", "of"];
  let made = 0, near = 0;
  const line = (ws) => doc(p("Trees and leaves of the orchard stand here.", ...ws.flatMap((w) => [t(" "), t(w.w, ...w.look)]), "."));
  // A person's edits: words of their own put in (each only once), or in place of one that's there; words
  // that were there before them taken out
  const edit = (from, who) => {
    const ws = from.slice();
    for (let e = 1 + rnd(2); e > 0; e--) {
      const at = rnd(ws.length + 1), what = rnd(3), word = () => ({ w: `${who}${++made}`, look: LOOKS[rnd(6)], by: who });
      if (what === 0 || at === ws.length) ws.splice(at, 0, ...Array.from({ length: 1 + rnd(2) }, word));
      else if (what === 1) ws.splice(at, 1, word());
      else if (!ws[at].by) ws.splice(at, 1);
    }
    return ws;
  };
  const plain = (d) => { const tr = EditorState.create({ doc: d, schema }).tr; tr.removeMark(0, d.content.size, M.comment); return tr.doc; };   // (without the notes' marks)
  for (let k = 0; k < 4000; k++) {
    made = 0;
    const words = Array.from({ length: 1 + rnd(6) }, () => ({ w: WORDS[rnd(6)], look: LOOKS[rnd(6)] }));
    const sent = line(words), first = edit(words, "ana"), second = line(edit(first, "ana"));
    const once = combineOne(sent, sent, line(first), { author: "Ana", me: "Malcolm" });
    let mine = once.doc, next = once.next;
    const others = k % 4;   // (1: Ben's copy combined too, 2: words of yours put in, not tracked, 3: both)
    if (others & 1) { const r = combineOne(sent, mine, line(edit(words, "ben")), { author: "Ben", me: "Malcolm", firstId: next }); mine = r.doc; next = r.next; }
    if (others & 2) {
      const spaces = [];
      mine.descendants((n, pos) => { if (n.isText) for (let i = 0; i < n.text.length; i++) if (n.text[i] === " ") spaces.push(pos + i); return true; });
      mine = EditorState.create({ doc: mine, schema }).tr.insert(spaces[rnd(spaces.length)], t(" mine")).doc;
    }
    // (their second copy against what was first sent, and against the document with their first changes waiting in it)
    for (const from of [sent, once.doc]) {
      const got = combineOne(from, mine, second, { author: "Ana", me: "Malcolm", firstId: next });
      got.doc.check();
      const say = `${k} ${from === sent ? "sent" : "waiting"}: ${mine} + ${second} = ${got.doc}`;
      assert.ok(plain(after(got.doc, rejectAll)).eq(plain(after(mine, rejectAll))), say);
      if (others) continue;
      near++;
      assert.equal(got.clashes.length, 0, say);
      assert.ok(plain(after(got.doc, acceptAll)).eq(second), say);
      assert.ok(listSuggestions(got.doc).every((s) => s.author === "Ana"), say);
    }
  }
  assert.equal(near, 2000);
});

// Made-up documents for a co-author's second copy, combined where changes still wait: words that are
// someone's own are each made once, so one that's there twice is a fault
function shapes(seed) {
  let a = seed, made = 0;
  const rnd = (n) => { a = (a + 0x6D2B79F5) | 0; let x = Math.imul(a ^ (a >>> 15), 1 | a); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return Math.floor((((x ^ (x >>> 14)) >>> 0) / 4294967296) * n); };
  const LOOKS = [[], [], [], [], [BOLD], [ITALIC]], WORDS = ["a", "b", "c", "the", "the", "of"];
  const word = (by) => ({ w: by + [...String(++made)].map((c) => "ABCDEFGHIJ"[c]).join(""), look: LOOKS[rnd(6)], by });
  const some = (n = 1 + rnd(6)) => Array.from({ length: n }, () => ({ w: WORDS[rnd(6)], look: LOOKS[rnd(6)] }));
  // (may: the words an edit can take out)
  const edit = (from, by, may = (w) => !w.by, n = 1 + rnd(2)) => {
    const ws = from.slice();
    for (let e = n; e > 0; e--) {
      const at = rnd(ws.length + 1), what = rnd(3);
      if (what === 0 || at === ws.length) ws.splice(at, 0, ...Array.from({ length: 1 + rnd(2) }, () => word(by)));
      else if (what === 1 && ws[at].by === by) ws.splice(at, 1, word(by));
      else if (may(ws[at])) ws.splice(at, 1, ...(what === 1 ? [word(by)] : []));
    }
    return ws;
  };
  const line = (ws, lead = "Trees and leaves of the orchard stand here.") => p(lead, ...ws.flatMap((w) => [t(" "), t(w.w, ...w.look)]), ".");
  // (words of yours put in, not tracked)
  const typed = (d) => {
    const at = [];
    d.descendants((n, pos) => { if (n.isText && !n.marks.some((m) => m.type === M.deletion)) for (let i = 0; i < n.text.length; i++) if (n.text[i] === " ") at.push(pos + i); return true; });
    return EditorState.create({ doc: d, schema }).tr.insert(at[rnd(at.length)], t(` ${word("mine").w}`)).doc;
  };
  return { rnd, word, some, edit, line, typed, fresh: () => { made = 0; } };
}
const plain = (d) => { const tr = EditorState.create({ doc: d, schema }).tr; tr.removeMark(0, d.content.size, M.comment); return tr.doc; };   // (without the notes' marks)
const own = (s) => s.match(/(?:ana|ben|mine)[A-J]+/g) || [];
// (how many times each of the words everyone uses is there: "the", "of", "a"…)
const common = (s) => (s.match(/(?:ana|ben|mine)[A-J]+|the|of|[abc](?![a-z])/g) || []).filter((w) => !own(w).length).reduce((m, w) => m.set(w, (m.get(w) || 0) + 1), new Map());
// What holds for every one of them: each change rejected, it's yours with its changes rejected; accepted,
// all of theirs is there (or in a note), and nothing of anyone's twice or gone unsaid
function holdsFor(got, mine, theirs, say) {
  got.doc.check();
  assert.ok(plain(after(got.doc, rejectAll)).eq(plain(after(mine, rejectAll))), `reject ${say}`);
  const now = own(text(after(got.doc, acceptAll))), said = got.notes.map((n) => n.text).join(" ");
  assert.equal(new Set(now).size, now.length, `twice ${say}`);
  for (const w of own(text(theirs))) assert.ok(now.includes(w) || said.includes(w), `${w} lost ${say}`);
  for (const w of own(text(after(mine, acceptAll)))) if (!w.startsWith("ana")) assert.ok(own(text(got.doc)).includes(w) || said.includes(w), `${w} gone ${say}`);
}
// (and none of the words everyone uses there more often than yours has it, or the version sent, and what theirs adds)
function noneTwice(got, file, mine, theirs, say) {
  const [now, was, yours, them] = [after(got.doc, acceptAll), after(file, acceptAll), after(mine, acceptAll), theirs].map((d) => common(text(d)));
  for (const [w, n] of now) {
    const sent = was.get(w) || 0;
    assert.ok(n <= Math.max(yours.get(w) || 0, sent) + Math.max(0, (them.get(w) || 0) - sent), `${w} ${n} times ${say}`);
  }
}
const UNNAMED = { author: "Changed outside prose", said: "someone else", me: "Malcolm" };

test("a word that's there twice, struck out and put in again, or beside words put in where others were struck out: lined up once", () => {
  const I = (w, ...look) => t(w, ins("Ben", 1), ...look), D = (w, ...look) => t(w, del("Ben", 1), ...look);
  const cases = [
    // ("the" struck out and "the" put in for it: theirs keeps the ones that are there)
    [["Trees b ", D("the"), I("the", ITALIC), " ", D("the", ITALIC), I("the", BOLD), D(" "), D("the", BOLD), "."], [], ["Trees b ", t("the", ITALIC), "."]],
    // (two words of Ben's run together where the space between them was struck out)
    [["Trees stand here. ", D("a"), I("benB", BOLD), D(" of"), t("benC", ins("Ben", 2)), t("a", ins("Ben", 3)), "."], [], ["Trees stand here. ", t("benB", BOLD), " anaD benCa."]],
    [["Trees stand here. of", D(" the"), I("benB"), D(" a"), t("benC", ins("Ben", 2)), "."], [], ["Trees stand here. anaD of benBbenC."]],
    // (four words put in before a word waiting, a word of yours typed after it)
    [["Trees stand.", D(" "), I("benB", ITALIC), I(" benC "), D("a"), I(" benD "), I("benE", ITALIC), "."], [" mineH", 5], ["Trees stand. anaF anaG ", t("benB", ITALIC), " benD ", t("benE", ITALIC), "."]],
  ];
  for (const [file, [typedIn, at], theirs] of cases) {
    const sent = doc(p(...file)), mine = typedIn ? doc(p(...file.slice(0, at), typedIn, ...file.slice(at))) : sent, copy = doc(p(...theirs));
    const got = combineShared(sent, mine, copy, { author: "Ana", me: "Malcolm", firstId: 9 }), say = `${mine} + ${copy} = ${got.doc}`;
    holdsFor(got, mine, copy, say);
    noneTwice(got, sent, mine, copy, say);
  }
});

test("12,000 documents with someone else's words waiting, that a co-author takes out or changes: theirs wait still, struck out, and Reject All is right", () => {
  const { rnd, edit, some, line, typed, fresh } = shapes(11);
  let noted = 0, out = 0;
  for (let k = 0; k < 12000; k++) {
    fresh();
    const ws = some(), sent = doc(line(ws)), first = edit(ws, "ana");
    let r = combineOne(sent, sent, doc(line(edit(ws, "ben"))), { author: "Ben", me: "Malcolm" });
    if (k % 2) r = combineOne(sent, r.doc, doc(line(first)), { author: "Ana", me: "Malcolm", firstId: r.next });
    const file = r.doc, seen = [];
    after(file, acceptAll).firstChild.forEach((c) => { for (const w of c.text.match(/[a-zA-Z]+/g) || []) seen.push({ w, look: c.marks, by: (/^(ana|ben)[A-J]/.exec(w) || [])[1] }); });
    const theirs = doc(line(edit(seen.slice(8), "ana", () => true, 1 + rnd(3)))), yours = k % 4 > 1, mine = yours ? typed(file) : file;
    const got = combineShared(file, mine, theirs, { author: "Ana", me: "Malcolm", firstId: r.next });
    const say = `${k}: ${mine} + ${theirs} = ${got.doc}`;
    holdsFor(got, mine, theirs, say);
    noneTwice(got, file, mine, theirs, say);
    const taken = own(text(after(file, acceptAll))).filter((w) => w.startsWith("ben") && !own(text(theirs)).includes(w));
    // (struck out under Ana's name, and waiting again once that's rejected)
    if (taken.length) {
      out++;
      const without = after(got.doc, rejectAllBy("Ana"));
      for (const w of taken) assert.ok(own(text(without)).includes(w) && !own(text(after(got.doc, acceptAll))).includes(w), `${w} ${say}`);
    }
    if (got.notes.length) noted++;
    else if (!yours) assert.deepEqual(text(after(got.doc, acceptAll)).match(/\w+/g), text(theirs).match(/\w+/g), say);
  }
  assert.ok(out > 1800 && noted < 5400, `${out} taken out, ${noted} noted`);
});

test("2,000 documents changed twice by someone with no name: accepted as theirs, nothing twice, no note under a name that isn't one", () => {
  const { edit, some, line, typed, fresh } = shapes(12);
  for (let k = 0; k < 2000; k++) {
    fresh();
    const ws = some(), sent = doc(line(ws)), first = edit(ws, "ana"), theirs = doc(line(edit(first, "ana")));
    const once = combineShared(sent, sent, doc(line(first)), { ...UNNAMED, firstId: 1 }), yours = k % 2 === 1, mine = yours ? typed(once.doc) : once.doc;
    for (const from of [sent, once.doc]) {
      const got = combineShared(from, mine, theirs, { ...UNNAMED, firstId: once.next }), say = `${k}: ${mine} + ${theirs} = ${got.doc}`;
      holdsFor(got, mine, theirs, say);
      assert.ok(!got.notes.some((n) => n.text.includes(UNNAMED.author)), say);
      assert.ok(listSuggestions(got.doc).every((s) => s.author === UNNAMED.author), say);
      if (yours) continue;
      assert.equal(got.notes.length, 0, say);
      assert.ok(after(got.doc, acceptAll).eq(theirs), say);
    }
  }
});

test("2,000 documents with whole paragraphs of a co-author's waiting: sent again, written on, with more, moved or taken out, each there once", () => {
  const LEADS = ["Roots drink water at night.", "Bark keeps the stem dry.", "Fruit ripens late in summer.", "Pollen drifts over the field."];
  const NEW = ["Birds nest in old elms.", "Soil holds the winter rain.", "Insects visit every flower."];
  const { rnd, word, edit, some, line, typed, fresh } = shapes(13);
  const all = (bs) => doc(...bs.map((b) => line(b.ws, b.lead)));
  for (let k = 0; k < 2000; k++) {
    fresh();
    let more = 0;
    const add = (bs) => { const o = bs.slice(); o.splice(rnd(o.length + 1), 0, { lead: NEW[more++], ws: [word("ana"), ...some(1 + rnd(3))], by: "ana" }); return o; };
    const touch = (bs, by = "ana") => bs.map((b) => (rnd(3) ? b : { ...b, ws: edit(b.ws, by) }));
    const blocks = Array.from({ length: 2 + rnd(3) }, (_, i) => ({ lead: LEADS[i], ws: some() }));
    let first = add(blocks); if (rnd(2)) first = add(first); if (rnd(2)) first = touch(first);
    const what = ["again", "written on", "more", "moved", "out"][k % 5];
    let second = first.slice();
    if (what === "written on") second = touch(first);
    if (what === "more") second = add(touch(first));
    if (what === "moved") { const [x] = second.splice(second.findIndex((b) => b.by), 1); second.splice(rnd(second.length + 1), 0, x); }
    if (what === "out") second.splice(rnd(second.length), 1);
    const sent = all(blocks), theirs = all(second), once = combineOne(sent, sent, all(first), { author: "Ana", me: "Malcolm" });
    let mine = once.doc, next = once.next;
    const others = (k >> 3) % 4;   // (1: Ben's copy combined too, 3: words of yours put in, not tracked)
    if (others === 1) { const r = combineOne(sent, mine, all(touch(blocks, "ben")), { author: "Ben", me: "Malcolm", firstId: next }); mine = r.doc; next = r.next; }
    if (others === 3) mine = typed(mine);
    for (const from of [sent, once.doc]) {
      const o = { author: "Ana", me: "Malcolm", firstId: next }, got = from === sent ? combineOne(from, mine, theirs, o) : combineShared(from, mine, theirs, o);
      const say = `${k} ${what}, ${from === sent ? "sent" : "waiting"}: ${mine} + ${theirs} = ${got.doc}`;
      holdsFor(got, mine, theirs, say);
      // (one of their own they've taken out waits still where the version compared with never had it)
      if (others % 2 || (what === "out" && from === sent)) continue;
      assert.equal(got.notes.length, 0, say);
      assert.ok(after(got.doc, acceptAll).eq(theirs), say);
    }
  }
});
