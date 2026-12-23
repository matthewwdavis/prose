// A co-author's words waiting for Accept or Reject, deleted by someone else: they stay, crossed out under the name
// of who deleted them (trackrecord.js), and what each Accept and Reject then does (settle.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { splitBlock, joinBackward, toggleMark } from "prosemirror-commands";
import { history, undo } from "prosemirror-history";
import { suggestChanges, enableSuggestChanges, disableSuggestChanges } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "../src/schema.js";
import { recordChanges, record, KEEP_WAITING_WHEN_OFF } from "../src/trackrecord.js";
import { acceptAll, rejectAll } from "../src/settle.js";
import { acceptAllBy, rejectAllBy, acceptAt, rejectAt, listSuggestions, reviewers, authorPlugin } from "../src/track.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { accepted } from "../src/submission.js";
import { differences } from "../src/sidebyside.js";

const N = schema.nodes, M = schema.marks;
const p = (...c) => N.paragraph.create(null, c.map((x) => (typeof x === "string" ? schema.text(x) : x)));
const doc = (...blocks) => N.doc.create(null, blocks);

// One document, whoever's turn it is: as("Ben", on).type(...)
function desk(start = doc(p("The leaves fell."))) {
  let state = EditorState.create({ doc: start, plugins: [history(), suggestChanges(), authorPlugin(() => who)] }), who = "";
  const raw = (tr) => { state = state.apply(tr); state.doc.check(); };
  const send = recordChanges(raw, () => who, (e) => { throw e; });
  const d = {
    get doc() { return state.doc; },
    get state() { return state; },
    as(name, on = true) { who = name; (on ? enableSuggestChanges : disableSuggestChanges)(state, raw); return d; },
    dispatch(tr) { send.call({ get state() { return state; } }, tr); return d; },
    run(command) { command(state, (tr) => d.dispatch(tr)); return d; },
    // (words: where they are, whatever's struck out in them)
    at(words) { let got = null; state.doc.descendants((n, pos) => { if (n.isTextblock && !got) { const s = n.textBetween(0, n.content.size, "", "#"), i = s.indexOf(words); if (i >= 0) got = [pos + 1 + i, pos + 1 + i + words.length]; } return !got; }); assert.ok(got, `${words} in ${state.doc}`); return got; },
    select(a, b = a) { state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, a, b))); return d; },
    pick(words) { return d.select(...d.at(words)); },
    delete(words) { d.pick(words); return d.dispatch(state.tr.deleteSelection()); },
    type(text, at = null) { if (at !== null) d.select(at); return d.dispatch(state.tr.insertText(text)); },
  };
  return d;
}

// What a document says: [words](+Ann) put in, (-Ben) crossed out; "/" between paragraphs
function says(d) {
  const out = [];
  d.descendants((n) => {
    if (!n.isTextblock) { return true; }
    let s = "";
    n.forEach((c) => {
      const w = (c.isText ? c.text : "#").replaceAll("\u200b", "°"), on = [["insertion", "+"], ["deletion", "-"]].flatMap(([k, sign]) => c.marks.filter((m) => m.type.name === k).map((m) => sign + m.attrs.author)).join("");
      s += on ? `[${w}](${on})` : w;
    });
    const on = [["insertion", "+"], ["deletion", "-"]].flatMap(([k, sign]) => n.marks.filter((m) => m.type.name === k).map((m) => sign + m.attrs.author)).join("");
    out.push(on ? `{${s}}(${on})` : s);
    return false;
  });
  return out.join(" / ");
}
const after = (d, command) => { const st = EditorState.create({ doc: d }); let out = d; command(st, (tr) => { out = st.apply(tr).doc; }); out.check(); return out; };

const ann = () => desk().as("Ann").type("brown ", 5);
const BLOCK = () => desk(doc(p("One."), p("Two.").mark([M.insertion.create({ id: 5, author: "Ann", date: "2026-12-01" })]), p("Three.")));
// What's there; then Ben's deletion accepted, or rejected; then, instead, Ann's words accepted, or rejected; Accept
// All; Reject All
const CASES = {
  "all of hers": [() => ann().as("Ben").delete("brown "), "The [brown ](+Ann-Ben)leaves fell.",
    "The leaves fell.", "The [brown ](+Ann)leaves fell.", "The [brown ](-Ben)leaves fell.", "The leaves fell.", "The leaves fell.", "The leaves fell."],
  "a part of hers": [() => ann().as("Ben").delete("row"), "The [b](+Ann)[row](+Ann-Ben)[n ](+Ann)leaves fell.",
    "The [bn ](+Ann)leaves fell.", "The [brown ](+Ann)leaves fell.", "The b[row](-Ben)n leaves fell.", "The leaves fell.", "The bn leaves fell.", "The leaves fell."],
  "hers and the text around": [() => ann().as("Ben").delete("e brown le"), "Th[e ](-Ben)[brown ](+Ann-Ben)[le](-Ben)aves fell.",
    "Thaves fell.", "The [brown ](+Ann)leaves fell.", "Th[e brown le](-Ben)aves fell.", "Th[e le](-Ben)aves fell.", "Thaves fell.", "The leaves fell."],
  "hers and some of his own": [() => ann().as("Ben").type("very ", 5).delete("very br"), "The [br](+Ann-Ben)[own ](+Ann)leaves fell.",
    "The [own ](+Ann)leaves fell.", "The [brown ](+Ann)leaves fell.", "The [br](-Ben)own leaves fell.", "The leaves fell.", "The own leaves fell.", "The leaves fell."],
  "typed over": [() => ann().as("Ben").pick("brown").type("red"), "The [brown](+Ann-Ben)[red](+Ben)[ ](+Ann)leaves fell.",
    "The red[ ](+Ann)leaves fell.", "The [brown ](+Ann)leaves fell.", "The [brown](-Ben)[red](+Ben) leaves fell.", "The [red](+Ben)leaves fell.", "The red leaves fell.", "The leaves fell."],
  "made bold": [() => ann().as("Ben").pick("brown").run(toggleMark(M.strong)), "The [brown](+Ann-Ben)[brown](+Ben)[ ](+Ann)leaves fell.",
    "The brown[ ](+Ann)leaves fell.", "The [brown ](+Ann)leaves fell.", "The [brown](-Ben)[brown](+Ben) leaves fell.", "The [brown](+Ben)leaves fell.", "The brown leaves fell.", "The leaves fell."],
  "a paragraph break of hers": [() => desk().as("Ann").select(5).run(splitBlock).as("Ben").select(8).run(joinBackward), "The [°](+Ann-Ben) / [°](+Ann-Ben)leaves fell.",
    "The leaves fell.", "The [°](+Ann) / [°](+Ann)leaves fell.", "The [°](-Ben) / [°](-Ben)leaves fell.", "The leaves fell.", "The leaves fell.", "The leaves fell."],
  "across a break of hers": [() => { const d = desk().as("Ann").type("One. ", 5).run(splitBlock).type("Two.").run(splitBlock).as("Ben"); d.select(6, d.at("leaves")[0]); return d.dispatch(d.state.tr.deleteSelection()); },
    "The [O](+Ann)[ne. °](+Ann-Ben) / [°Two.°](+Ann-Ben) / [°](+Ann-Ben)leaves fell.",
    "The [O](+Ann)leaves fell.", "The [One. °](+Ann) / [°Two.°](+Ann) / [°](+Ann)leaves fell.", "The O[ne. °](-Ben) / [°Two.°](-Ben) / [°](-Ben)leaves fell.", "The leaves fell.", "The Oleaves fell.", "The leaves fell."],
  "a whole paragraph of hers": [() => { const d = BLOCK().as("Ben"); return d.dispatch(d.state.tr.delete(6, 12)); }, "One. / {Two.}(+Ann-Ben) / Three.",
    "One. / Three.", "One. / {Two.}(+Ann) / Three.", "One. / {Two.}(-Ben) / Three.", "One. / Three.", "One. / Three.", "One. / Three."],
};
const BEN = [acceptAllBy("Ben"), rejectAllBy("Ben")], ANN = [acceptAllBy("Ann"), rejectAllBy("Ann")], ALL = [acceptAll, rejectAll];

test("someone else's words waiting, deleted: crossed out under the deleter's name, and what each Accept and Reject does", () => {
  for (const [name, [make, there, ...then]] of Object.entries(CASES)) {
    const d = make().doc;
    assert.equal(says(d), there, name);
    [...BEN, ...ANN, ...ALL].forEach((command, i) => assert.equal(says(after(d, command)), then[i], `${name}, ${i}`));
    // (whichever of the two is settled first, it comes to the same)
    for (const b of BEN) for (const a of ANN) assert.equal(says(after(after(d, a), b)), says(after(after(d, b), a)), name);
  }
});

test("one change at a time, with the cursor on crossed out words of hers: the deletion first, then her words", () => {
  const d = ann().as("Ben").delete("brown ");
  assert.deepEqual(listSuggestions(d.doc).map((s) => [s.kind, s.author, s.text]), [["insertion", "Ann", "brown "], ["deletion", "Ben", "brown "]]);
  assert.deepEqual(reviewers(d.doc), [{ name: "Ann", insertions: 1, deletions: 0 }, { name: "Ben", insertions: 0, deletions: 1 }]);
  d.select(7);
  const steps = [];
  for (const command of [rejectAt, acceptAt]) { command(d.state, (tr) => d.dispatch(tr)); steps.push(says(d.doc)); d.select(7); }
  assert.deepEqual(steps, ["The [brown ](+Ann)leaves fell.", "The brown leaves fell."]);
});

test("your own words waiting are simply removed, with Track Changes on or off; ⌘Z brings back what was there", () => {
  for (const on of [true, false]) {
    const d = ann().as("Ann", on).delete("brown ");
    assert.equal(says(d.doc), "The leaves fell.");
  }
  // (also once someone else has crossed them out, a part of them too)
  for (const on of [true, false]) {
    assert.equal(says(ann().as("Ben").delete("brown ").as("Ann", on).delete("brown ").doc), "The leaves fell.");
    assert.equal(says(ann().as("Ben").delete("brown ").as("Ann", on).delete("row").doc), "The [bn ](+Ann-Ben)leaves fell.");
  }
  const d = ann().as("Ben").delete("brown ");
  undo(d.state, (tr) => d.dispatch(tr));
  assert.equal(says(d.doc).replaceAll("[brown ](+Ann)", ""), "The leaves fell.");
});

test("Track Changes off: the same for someone else's words waiting; everything else deleted is gone (KEEP_WAITING_WHEN_OFF)", () => {
  assert.equal(KEEP_WAITING_WHEN_OFF, true);
  const off = (run) => says(run(ann().as("Ben", false)).doc);
  assert.equal(off((d) => d.delete("brown ")), "The [brown ](+Ann-Ben)leaves fell.");
  assert.equal(off((d) => d.delete("e brown le")), "Th[brown ](+Ann-Ben)aves fell.");
  assert.equal(off((d) => d.pick("brown").type("red")), "The [brown](+Ann-Ben)red[ ](+Ann)leaves fell.");
  assert.equal(off((d) => d.delete("leaves ")), "The [brown ](+Ann)fell.");
  assert.equal(off((d) => d.type("old ", 5)), "The old [brown ](+Ann)leaves fell.");
  assert.equal(off((d) => d.type("xy", 8)), "The [bro](+Ann)xy[wn ](+Ann)leaves fell.", "typed among them, it's yours");
  assert.equal(off((d) => d.dispatch(d.state.tr.insertText("xy", 8).setMeta("paste", true))), "The [broxywn ](+Ann)leaves fell.", "pasted, as it came");
  assert.equal(off((d) => d.pick("brown").run(toggleMark(M.strong))), "The [brown](+Ann)[ ](+Ann)leaves fell.", "a look is no loss");
  // (a paragraph of hers, waiting whole)
  const d = BLOCK().as("Ben", false);
  assert.equal(says(d.dispatch(d.state.tr.delete(6, 12)).doc), "One. / {Two.}(+Ann-Ben) / Three.");
});

test("saved and opened: both changes, on words, a paragraph and a list's item, whose they are, when, and their numbers", () => {
  const both = [M.insertion.create({ id: 7e12 + 1, author: "Ann", date: "2026-12-01T10:00:00Z" }), M.deletion.create({ id: 7e12 + 2, author: "Ben", date: "2026-12-02T10:00:00Z" })];
  const item = (s, marks) => N.list_item.create(null, p(s), marks);
  const d = doc(p("The ", schema.text("brown ", both), schema.text("old", [both[0]]), " leaves."), p("Two.").mark(both), N.bullet_list.create(null, [item("One"), item("Two", both)]));
  const open = pandocToDoc(JSON.parse(JSON.stringify(docToPandoc(d)))).doc;
  assert.deepEqual(open.content.toJSON().slice(-3), d.content.toJSON());
  // (the words: the deletion outside, which an older prose reads as her words still waiting; a block the other way round)
  const kinds = [];
  const walk = (x, on) => { if (Array.isArray(x)) x.forEach((y) => walk(y, on)); else if (x && typeof x === "object") { const k = x.t === "Span" || x.t === "Div" ? x.c[0][1].filter((c) => c === "insertion" || c === "deletion") : []; if (k.length && on.length) kinds.push(`${x.t} ${[...on, ...k].join(" > ")}`); walk(x.c, [...on, ...k]); } };
  walk(docToPandoc(d).blocks, []);
  assert.deepEqual(kinds, ["Span deletion > insertion", "Div insertion > deletion", "Div insertion > deletion"]);
});

test("a table of your own, not accepted yet, that a co-author has written in: crossed out whole, her words in it", () => {
  const mine = N.table_figure.create({ id: "tbl-a" }, [N.table_caption.create(null, schema.text("Sizes.")), N.table.create(null, N.table_row.create(null, N.table_cell.create(null, p("Leaf ", schema.text("oak", [M.insertion.create({ id: 5, author: "Ann", date: "2026-12-01" })])))))])
    .mark([M.insertion.create({ id: 6, author: "Ben", date: "2026-12-01" })]);
  for (const on of [true, false]) {
    const d = desk(doc(p("One."), mine, p("Two."))).as("Ben", on);
    d.dispatch(d.state.tr.delete(6, 6 + mine.nodeSize));
    assert.ok(says(d.doc).includes("oak"), `${on}: ${says(d.doc)}`);
    assert.equal(after(d.doc, acceptAll).childCount, 2);
    assert.ok(says(after(d.doc, rejectAllBy("Ben"))).startsWith("One."));
    assert.equal(says(after(d.doc, rejectAll)), "One. / Two.");
  }
});

test("Delete pressed again and again takes the next letter each time, over a paragraph's end too; Backspace the one before", () => {
  const d = desk(doc(p("One."), p("Two."))).as("Ben");
  const press = (from, to) => d.dispatch(d.state.tr.delete(d.state.selection.from + from, d.state.selection.from + to));
  d.select(3);
  press(0, 1); press(0, 1);
  assert.equal(says(d.doc), "On[e.](-Ben) / Two.");
  press(0, 2);   // (the paragraph's end)
  press(0, 1);
  assert.equal(says(after(d.doc, acceptAll)), "Onwo.");
  assert.equal(says(after(d.doc, rejectAll)), "One. / Two.");
  d.type("x");
  assert.equal(says(after(d.doc, acceptAll)), "Onxwo.");
  const b = desk(doc(p("One."))).as("Ben").select(4);
  for (let i = 0; i < 2; i++) b.dispatch(b.state.tr.delete(b.state.selection.from - 1, b.state.selection.from));
  assert.equal(says(b.doc), "O[ne](-Ben).");
});

test("a title deleted whole: its words are crossed out, as saved, not the title itself", () => {
  const d = desk(N.doc.create(null, [N.title.create(null, schema.text("Leaves")), p("One."), p("Two.")])).as("Ben");
  d.dispatch(d.state.tr.delete(0, 14));
  assert.ok(!d.doc.firstChild.marks.length, says(d.doc));
  assert.ok(pandocToDoc(docToPandoc(d.doc)).doc.eq(d.doc), says(d.doc));
  assert.equal(says(after(d.doc, rejectAll)), "Leaves / One. / Two.");
});

test("where a document is read as one version: crossed out words of hers are in neither", () => {
  const d = CASES["hers and the text around"][0]().doc;
  assert.equal(accepted(d).textContent, "Thaves fell.");
  const only = ann().as("Ben").delete("brown ").doc;
  assert.deepEqual(differences(only).stops, [], "Side by Side: nothing removed, nothing added");
  assert.equal(differences(d).stops.length, 1);
});

test("random documents typed in by three people: nobody but its writer, or an Accept, ever takes a word waiting away", () => {
  let x = 7;
  const rnd = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
  for (let k = 0; k < 1500; k++) {
    const d = desk(), who = ["Ann", "Ben", "Cy"];
    for (let i = 0; i < 8; i++) {
      const me = who[rnd(3)], had = new Map(), now = new Map(), count = (to) => d.doc.descendants((n) => { for (const m of n.marks) if (n.isText && m.type === M.insertion) to.set(m.attrs.author, (to.get(m.attrs.author) || 0) + n.text.replaceAll("\u200b", "").length); });
      d.as(me, rnd(4) > 0);
      count(had);
      const a = 1 + rnd(d.doc.content.size - 1), b = 1 + rnd(d.doc.content.size - 1), $a = d.doc.resolve(a), $b = d.doc.resolve(b);
      if (!$a.parent.isTextblock || !$b.parent.isTextblock) continue;
      const how = rnd(4);
      if (how === 0) d.type("xyz", a); else if (how === 1) { d.select(a); d.run(splitBlock); } else { d.select(Math.min(a, b), Math.max(a, b)); if (how === 2) d.dispatch(d.state.tr.deleteSelection()); else d.type("uv"); }
      count(now);
      for (const [name, n] of had) if (name !== me) assert.ok((now.get(name) || 0) >= n, `${k}: ${me} took ${name}'s: ${says(d.doc)}`);
    }
  }
});

test("a change that can't be recorded is made as asked for, not tracked: never an error, nor a broken document", () => {
  const warn = console.warn, d = desk().as("Ben");
  console.warn = () => {};
  try {
    let state = d.state;
    const told = [], send = recordChanges((tr) => { state = state.apply(tr); }, () => { throw new Error("no name today"); }, (e) => told.push(e.message));
    send.call({ get state() { return state; } }, state.tr.addMark(1, 4, M.strong.create()));
    assert.deepEqual(told, ["no name today"]);
    state.doc.check();
    assert.ok(state.doc.rangeHasMark(1, 4, M.strong) && !listSuggestions(state.doc).length);
  } finally { console.warn = warn; }
});

test("bold with Track Changes on beside a paragraph crossed out at the document's end, and one with a change of kind", () => {
  // (the library's own recorder threw on these: "reading 'nodeSize'", "can't construct text nodes", "No node at position")
  const gone = M.deletion.create({ id: 1, author: "Ann", date: "2026-12-01" }), kind = M.modification.create({ id: 2, author: "Ann", date: "2026-12-01", type: "nodeType", previousValue: "heading", newValue: "paragraph" });
  for (const [d, from, to] of [
    [doc(p("ab"), p("cd").mark([gone])), 1, 3],
    [doc(p("cd").mark([gone])), 1, 3],
    [doc(p("ab"), p("cd").mark([gone]), p("ef").mark([kind])), 2, 11],
    [doc(p("ab", schema.text("c", [gone])), p(schema.text("ab", [gone])).mark([M.insertion.create({ id: 3, author: "Cy", date: "2026-12-01" })])), 1, 2],
  ]) {
    const state = EditorState.create({ doc: d, plugins: [suggestChanges()] }), out = record(state.tr.addMark(from, to, M.strong.create()), state, "Ben").doc;
    out.check();
    assert.equal(says(after(out, rejectAll)), says(after(d, rejectAll)), says(out));
    assert.equal(says(after(out, acceptAll)), says(after(d, acceptAll)), says(out));
  }
});

test("a linked table brought up to its file: a co-author's waiting words in a cell stay, crossed out under the file's name; the file's own waiting value goes", async () => {
  const { updatedTable } = await import("../src/datalinks.js");
  const words = (author) => schema.text("9", [M.insertion.create({ id: 7e12, author, date: "2026-12-01" })]);
  const table = (cell) => N.table_figure.create({ id: "tbl-a" }, [N.table_caption.create(null, schema.text("Sizes.")), N.table.create(null, N.table_row.create(null, N.table_cell.create(null, p(cell))))]);
  const made = (author) => { const got = updatedTable(table(words(author)), [["12"]], { track: true, author: "R", firstId: 7e12 + 1 }); return says(doc(got.node)).split(" / ").pop(); };
  assert.equal(made("Ann"), "[9](+Ann-R)[12](+R)");
  assert.equal(made("R"), "[12](+R)");
});
