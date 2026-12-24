// Two of prose's own editors writing together (livesession.js), one thing at a time: what each part of the editor
// that keeps something of its own, or changes the document by itself, does when a change comes from someone else;
// what ⌘Z takes back; the references; what waits. (All of it at random, and through the relay: fulllive.test.mjs.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { Fragment, Slice } from "prosemirror-model";
import { NodeSelection, TextSelection } from "prosemirror-state";
import { TableMap, addColumnAfter, addRowAfter, deleteRow } from "prosemirror-tables";
import { moveItem } from "../src/movefigure.js";
import { joinForward, splitBlock } from "prosemirror-commands";
import { redoDepth, undoDepth } from "prosemirror-history";
import { schema, N } from "./fullapp.mjs";
import { pair, at, differences, fullDoc, REFERENCES, p, t } from "./fulllive.mjs";
import { capitalsKey } from "../src/capitals.js";
import { figrefsKey } from "../src/figrefs.js";
import { searchKey, setSearch, replaceAll } from "../src/search.js";
import { anchorsKey, commentSpans, detachedOf } from "../src/anchors.js";
import { grammarKey } from "../src/grammarcore.js";
import { pagesKey } from "../src/pages.js";
import { refsChange } from "../src/refsstep.js";
import { acceptAt, rejectAt } from "../src/track.js";
import { KINDS_THAT_WAIT, COMMANDS_THAT_WAIT, commandReads, commandWaits, inSession, movesObject } from "../src/insession.js";
import { stepReceived, stepToSend } from "../src/livesteps.js";
import { SharedStep } from "../src/sharedmerge.js";
import { orderSections } from "../src/structure.js";
import { MARKER, rejectAll } from "../src/settle.js";
import { settled } from "./together.mjs";
import { saysTracked } from "../src/selftest-tracked.js";

const text = (app) => { const out = []; app.state.doc.descendants((n) => { if (n.isTextblock) out.push(n.textContent); return !n.isTextblock; }); return out.join("|"); };
const line = (app, words) => text(app).split("|").find((x) => x.includes(words)) || null;
const mod = process.platform === "darwin" ? { metaKey: true } : { ctrlKey: true };
const doc = (...c) => N.doc.create(null, [N.title.create(null, t("Leaves")), ...c.map((x) => (typeof x === "string" ? p(x) : x))]);
const on = (id) => schema.marks.comment.create({ id });

test("someone who joins has the same document: comments, detached ones, references, settings, and the numbers", () => pair({}, async ({ ann, ben, together }) => {
  ann.comments.add && ann.select(at(ann, "deeper").from, at(ann, "deeper").to);
  await together();
  assert.deepEqual(differences([ann, ben]), []);
  assert.equal(ben.name, "Birch");
  assert.deepEqual(ben.settings.terms, ann.settings.terms);
  assert.equal(ben.path, null);
  assert.equal(ben.dirty, false, "nothing to save yet");
  assert.equal(ben.said.length, 0, "and nothing put right in it that would be a change");
}));

// 1. What a plugin has in mind goes with the text when someone else's change comes in
test("Backspace straight after prose made something of your typing still takes that back, though someone wrote above", async () => {
  // (typed, what prose made of it, what Backspace leaves)
  for (const [typed, made, back] of [[". then ", ". Then ", ". then "], [" see Fig. 1 ", "\ufffc", "Fig. 1"], [" P<0.05 ", "P < 0.05", "P<0.05"]])
    await pair({ doc: doc("Above it.", N.figure.create({ id: "fig-a", asset: "a.pdf", panels: "a,b" }, N.figcaption.create(null, t("Leaves."))), "The leaves grow wide") }, async ({ ann, ben, together }) => {
      const read = (a) => { let s = ""; a.state.doc.lastChild.forEach((n) => { s += n.isText ? n.text : "\ufffc"; }); return s; };
      ann.select(ann.state.doc.content.size - 1);
      await ann.type(typed);
      assert.ok(read(ann).replaceAll("\u00a0", " ").includes(made), `${typed}: ${read(ann)}`);
      ben.select(at(ben, "Above").from);
      await ben.type("Well ");
      await together();
      ann.press("Backspace");
      await together();
      assert.ok(read(ann).replaceAll("\u00a0", " ").includes(back), `${typed}: ${read(ann)}`);
      assert.ok(line(ann, "Well Above it."));
    });
});

test("a figure's name being typed is still made a reference when someone writes elsewhere between two of its letters", () => pair({}, async ({ ann, ben, together }) => {
  ann.select(at(ann, "twice.").to);
  const refs = (a) => { let n = 0; a.state.doc.descendants((x) => { if (x.type === N.xref) n++; }); return n; }, had = refs(ann);
  await ann.type(" See Fig. 2");
  ben.select(at(ben, "Results").from);
  await ben.type("Many ");
  await together();
  assert.equal(figrefsKey.getState(ann.state).typed, ann.state.selection.from);
  await ann.type(" ");
  await together();
  assert.equal(refs(ann), had + 1);
  assert.equal(refs(ben), had + 1);
}));

test("typing on after a comment moved onto your words keeps it on them, though someone wrote above", () => pair({}, async ({ ann, ben, together }) => {
  const d = at(ann, "deeper");
  ann.select(d.from, d.to);
  await ann.type("far");
  ben.select(at(ben, "Results").from);
  await ben.type("Many ");
  await together();
  await ann.type("ther");
  await together();
  assert.equal(commentSpans(ben.state.doc).get("c4").liveText, "farther");
}));

test("⌘B pressed with nothing typed yet isn't forgotten when someone's change comes in, nor the cursor moved by it", () => pair({}, async ({ ann, ben, together }) => {
  ann.select(at(ann, "twice.").from);
  ann.run("bold");
  ben.select(at(ben, "twice.").from);
  await ben.type("nearly ");
  await together();
  await ann.type("all ");
  await together();
  assert.match(text(ann), /each tree all nearly twice/);
  let bold = "";
  ann.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type.name === "strong")) bold += n.text; });
  assert.equal(bold, "all ");
}));

test("found words, spelling and page marks move with someone else's change", () => pair({}, async ({ ann, ben, together }) => {
  setSearch(ann.view, "colour", {});
  ann.spelling("dry", "arid");
  const words = (list) => list.map((m) => ann.state.doc.textBetween(m.from, m.to));
  const n = searchKey.getState(ann.state).matches.length;
  assert.ok(n >= 2);
  ben.select(at(ben, "Results").from);
  await ben.type("The colour of ");
  await together();
  assert.deepEqual(words(searchKey.getState(ann.state).matches), Array(n + 1).fill("colour"));
  assert.ok(words(grammarKey.getState(ann.state).issues).every((w) => w === "dry"));
  assert.ok(pagesKey.getState(ann.state));
}));

test("a figure that's deleted after a question isn't, with a comment lost, when a reply came meanwhile", () => pair({}, async ({ ann, ben, together, clock }) => {
  const { NodeSelection } = await import("prosemirror-state");
  let pos = null;
  ann.state.doc.descendants((n, at) => { if (n.attrs.id === "fig-a") pos = at; });
  ann.view.dispatch(ann.state.tr.setSelection(NodeSelection.create(ann.state.doc, pos)));
  ann.view.dispatch(ann.state.tr.deleteSelection());   // (held back, and asked)
  ann.comments.post("c1", "Which year?");
  clock.tick(100);
  assert.equal(ann.asked, 1);
  assert.equal(ann.comments.threads.c1.thread.length, 3);
  assert.match(ann.said.join(), /changed meanwhile/);
  await together();
  assert.equal(ben.comments.threads.c1.thread.length, 3);
}));

test("someone's change waits while a question is open here, and while a letter is being composed", () => pair({}, async ({ ann, ben, together, sessions, clock }) => {
  for (const [on, off] of [[() => { ann.confirmingDelete = true; }, () => { ann.confirmingDelete = false; }], [() => { ann.view.composing = true; }, () => { ann.view.composing = false; }]]) {
    on();
    const was = ann.state.doc;
    ben.select(at(ben, "twice.").from);
    await ben.type("not ");
    clock.tick(50);
    await null; await null; await null;
    sessions[0].live.hear();
    clock.tick(200);
    assert.equal(ann.state.doc, was);
    off();
    await together();
    assert.notEqual(ann.state.doc, was);
  }
}));

test("a comment resolved goes to the others at once, not with the next thing typed", () => pair({}, async ({ ann, ben, together }) => {
  ann.comments.resolve("c1", true);
  await together();
  assert.equal(ben.comments.threads.c1.resolved, true);
}));

test("a comment on `code` leaves a sound document", () => pair({ doc: doc(p("Run ", schema.text("make", [schema.marks.code.create()]), " twice.")), comments: {} }, async ({ ann, ben, together }) => {
  ben.select(at(ben, "make").from, at(ben, "make").to);
  assert.ok(ben.comments.add());
  ben.comments.post(ben.comments.active, "Which?");
  await together();
  ann.state.doc.check();
  assert.equal([...commentSpans(ann.state.doc).values()][0].liveText, "make");
}));

// 2. What prose does by itself is done once
test("what's made of your typing is made by you, and reaches the others as it is", () => pair({}, async ({ ann, ben, together }) => {
  ann.select(at(ann, "twice.").to);
  await ann.type(' It was 10mm "wide". then P<0.05 in Fig. 2 and \\cop and specific leaf area ');
  await together();
  assert.equal(ben.said.length, 0);
  assert.equal(ann.state.doc.textContent.match(/“wide”/g).length, 1);
  assert.equal(ann.state.doc.textContent.match(/Then/g).length, 1);
  assert.equal(undoDepth(ben.state), 0);
}));

test("two people's figures moved, tables changed and notes added at once: ids, numbers and cells put right once", () => pair({}, async ({ ann, ben, together }) => {
  const { addRowAfter, addColumnAfter, TableMap } = await import("prosemirror-tables");
  const { insertTableNote } = await import("../src/tablenotes.js");
  ann.select(at(ann, "Root").from);
  addRowAfter(ann.state, ann.view.dispatch);
  ben.select(at(ben, "Root").from);
  addColumnAfter(ben.state, ben.view.dispatch);
  for (const a of [ann, ben]) { a.select(at(a, "Means.").from); insertTableNote(a.state, a.view.dispatch); }
  await together();
  const ids = [];
  ann.state.doc.descendants((n) => { if (n.type === N.table) { assert.equal(TableMap.get(n).problems, null, String(n)); } if (n.attrs.id) ids.push(n.attrs.id); });
  assert.equal(new Set(ids).size, ids.length, ids.join());
}));

// (tables: the first cell of the first; whether each has all its cells and is one at all)
const firstCell = (a) => { let got = null; a.state.doc.descendants((n, pos) => { if (n.type === N.table_cell && got === null) got = pos; return got === null; }); return got + 2; };
const soundTables = (a) => { a.state.doc.check(); a.state.doc.descendants((n) => { if (n.type === N.table) assert.equal(TableMap.get(n).problems, null, `${a.author()}: ${n}`); return !n.isTextblock; }); };
const select = (a, type, id) => { let got = null; a.state.doc.descendants((n, pos) => { if (n.type === type && n.attrs.id === id) got = pos; return true; }); a.view.dispatch(a.state.tr.setSelection(NodeSelection.create(a.state.doc, got))); return got; };

test("words typed in a table's row as someone deletes it are kept: as a paragraph after the table", async () => {
  for (const starter of [true, false]) await pair({}, async ({ ann, ben, sessions, together }) => {
    const [me, other] = starter ? [ann, ben] : [ben, ann];
    me.select(firstCell(me));
    deleteRow(me.state, me.view.dispatch);
    sessions[starter ? 0 : 1].push();   // (hers is first, so his typing meets a row that's gone)
    other.select(firstCell(other) + 4);
    await other.type("broad");
    await together();
    for (const a of [ann, ben]) { assert.equal(text(a).split("broad").length, 2, text(a)); soundTables(a); }
  });
});
test("a stretch from a paragraph into a table's legend typed over, while someone else writes in it: both people's words are there, and one Undo each takes them back", async () => {
  // (whoever is first; words typed over it, and only taken out)
  for (const first of [0, 1]) for (const typed of ["w", ""]) for (const place of ["crown", "sizes"]) await pair({}, async ({ ann, ben, sessions, together }) => {
    const was = text(ann), tables = ann.state.doc.toString().split("table_figure").length;
    ann.select(at(ann, place).from + 2);
    await ann.type("xyz");
    ben.select(at(ben, "deeper").from, at(ben, "sizes").to);
    if (typed) await ben.type(typed); else ben.view.dispatch(ben.state.tr.deleteSelection());
    assert.notEqual(text(ben), was);
    sessions[first].push();
    await together();
    for (const a of [ann, ben]) {
      a.state.doc.check();
      assert.equal(text(a).split("xyz").length, 2, `${first} ${typed} ${place}: ${text(a)}`);
      assert.match(text(a), new RegExp(`Roots reach ${typed}`));
      assert.doesNotMatch(text(a), /deeper/);
      assert.equal(a.state.doc.toString().split("table_figure").length, tables);
    }
    ben.run("undo");
    await together();
    assert.equal(text(ann).replace("xyz", ""), was);
    assert.match(text(ann), /xyz/);
  });
});
test("a stretch from a table into a figure's legend taken out, with your own new words in it, while someone else writes in the table: theirs stay, yours are gone", () => pair({}, async ({ ann, ben, sessions, together }) => {
  ann.select(at(ann, "9").to);
  await ann.type("xyz");
  // (and she takes out what's between his new words and the end of what he'll take out)
  const { from } = at(ann, "Roots.");
  ann.view.dispatch(ann.state.tr.delete(from, from + 3));
  sessions[0].push();
  ben.select(at(ben, "Roots.").from);
  await ben.type("Abcd ");
  ben.select(firstCell(ben) + 2, at(ben, "Roots.").from + 3);
  ben.view.dispatch(ben.state.tr.deleteSelection());
  assert.doesNotMatch(text(ben), /Abcd/);
  await together();
  for (const a of [ann, ben]) {
    a.state.doc.check();
    assert.equal(text(a).split("xyz").length, 2, text(a));
    assert.doesNotMatch(text(a), /Abcd/);
  }
}));
test("a row back with the starter's Undo, in a table someone else changed: no row a cell short, with nothing more done", () => pair({}, async ({ ann, ben, sessions, together }) => {
  const from = firstCell(ben);
  ben.view.dispatch(ben.state.tr.insertText("broad", from, from + 4));
  sessions[1].push();
  ann.select(firstCell(ann));
  deleteRow(ann.state, ann.view.dispatch);
  await together();
  ann.run("undo");
  soundTables(ann);
  await together();
  for (const a of [ann, ben]) { soundTables(a); assert.match(text(a), /broad/); }
}));
test("a figure or a table isn't moved while two write together, whichever way, and what the other writes in it stays", async () => {
  for (const track of [false, true]) await pair({ track }, async ({ ann, ben, together }) => {
    const was = text(ann), items = [];
    for (const a of [ann, ben]) {
      select(a, N.table_figure, "tbl-a");
      for (const dir of [1, -1]) { a.said.length = 0; moveItem(dir)(a.state, a.view.dispatch); assert.match(a.said.join(), /^Waits until you finish writing together: moving a figure/); }
      const at = select(a, N.figure, "fig-a"), node = a.state.doc.nodeAt(at);
      a.view.dispatch(a.state.tr.delete(at, at + node.nodeSize).insert(1 + a.state.doc.child(0).content.size + 1, node));   // (as a drag does)
      items.push(text(a));
    }
    assert.deepEqual(items, [was, was]);
    // (words taken out from a paragraph into the legend after it, from a legend into the text, or from the text into
    // a table in the supplement, move nothing)
    const { state } = ann, [para, legend] = [at(ann, "The "), at(ann, "Leaves by year")], after = at(ann, "Copper"), roots = at(ann, "Roots reach"), last = at(ann, "Leaf sizes", 2);
    let some = 0;
    for (const [from, to] of [[para.from, legend.from], [legend.from, after.from], [roots.from, last.from]]) for (let i = 0; i < 8; i++) for (let k = 0; k < 6; k++) {
      const tr = state.tr.setSelection(TextSelection.create(state.doc, from + i, to + k)).deleteSelection();
      if (tr.docChanged && !tr.doc.eq(state.doc)) some++;
      assert.equal(movesObject(tr), false, `${from + i} to ${to + k}`);
    }
    assert.ok(some > 20, String(some));
    await together();
  });
});
test("a row put into a table that's still a cell short from the other's change waits a moment, and then goes in", () => pair({}, async ({ ann, ben, sessions, together, clock }) => {
  for (const [a, add] of [[ann, addColumnAfter], [ben, addRowAfter]]) { a.select(firstCell(a)); add(a.state, a.view.dispatch); }
  sessions[0].push();
  sessions[1].live.hear();   // (hers is in here, and the starter's putting right isn't yet)
  let short = 0;
  ben.state.doc.descendants((n) => { if (n.type === N.table && TableMap.get(n).problems) short++; return true; });
  assert.equal(short, 1);
  let row = null;   // (his own new row: the short one)
  ben.state.doc.descendants((n, pos) => { if (n.type === N.table && row === null) row = pos + 1 + n.child(0).nodeSize; return row === null; });
  ben.select(row + 3);
  addRowAfter(ben.state, ben.view.dispatch);
  ben.state.doc.check();
  assert.match(ben.said.join(), /try again in a moment/);
  await together();
  for (const a of [ann, ben]) soundTables(a);
  const rows = ann.state.doc.toString().split("table_row").length;
  ben.select(firstCell(ben));
  addRowAfter(ben.state, ben.view.dispatch);
  await together();
  for (const a of [ann, ben]) { soundTables(a); assert.ok(a.state.doc.toString().split("table_row").length > rows); }
}));
test("a term nobody has defined, pasted by someone who joined: defined once, by the starter's prose, and both have it", () => pair({}, async ({ ann, ben, together }) => {
  ben.select(at(ben, "twice.").from);
  ben.paste([p("A ", N.term.create({ name: "ecoli", runs: [{ text: "E. coli", marks: ["em"] }] }), " plate.")]);
  await together();
  for (const a of [ann, ben]) assert.equal(a.settings.terms.filter((x) => x.name === "ecoli").length, 1);
}));

test("figure mentions are linked by whoever moved the figures, once", () => pair({ doc: doc("It is in Fig. 1.", N.figure.create({ id: "fig-a", asset: "a.pdf" }, N.figcaption.create(null, t("Leaves."))), "End.") }, async ({ ann, ben, together }) => {
  const { NodeSelection } = await import("prosemirror-state");
  const count = (a) => { let n = 0; a.state.doc.descendants((x) => { if (x.type === N.xref) n++; }); return n; };
  const had = count(ann);
  let pos = null;
  ben.state.doc.descendants((n, i) => { if (n.type === N.figure) pos = i; });
  const copy = N.figure.create({ id: "fig-b", asset: "a.pdf" }, N.figcaption.create(null, t("Roots.")));
  ann.select(at(ann, "End.").from);
  await ann.type("See Fig. 2 here. ");
  await together();
  ben.view.dispatch(ben.state.tr.insert(pos + ben.state.doc.nodeAt(pos).nodeSize, copy));
  await together();
  assert.equal(count(ann), had + 1);
  assert.equal(ann.movedFigures || false, false);
}));

test("the same words replaced by two people at the same moment, by Replace All or a spelling exchange: once", async () => {
  await pair({}, async ({ ann, ben, together }) => {
    for (const a of [ann, ben]) { setSearch(a.view, "colour", {}); replaceAll(a.view, "hue"); }
    await together();
    assert.match(text(ann), /The hue of each leaf was read by eye, and the hue chart kept dry\./);
  });
  // (typed by hand at the same moment, both are there: nobody's words are dropped)
  await pair({}, async ({ ann, ben, together }) => {
    for (const [a, w] of [[ann, "hue"], [ben, "tint"]]) { const c = at(a, "colour"); a.select(c.from, c.to); await a.type(w); }
    await together();
    assert.match(text(ann), /The (huetint|tinthue) of each leaf/);
  });
});

test("back after a long time, where two comments are on the same words, put there one after the other: the text as everyone has it stays so", () => pair({}, async ({ ann, ben, sessions, together }) => {
  const { from, to } = at(ann, "deeper"), words = (a) => a.state.doc.resolve(at(a, "deeper").from + 1).nodeAfter.marks.map((m) => m.attrs.id).filter((id) => id?.[1] === "-");
  for (const id of ["c-late", "c-early"]) ann.rawDispatch(ann.state.tr.addMark(from, to, on(id)));
  await together();
  assert.deepEqual(words(ben), ["c-late", "c-early"]);
  sessions[1].back = true;   // (away for long: what's written goes in combined)
  ben.select(at(ben, "Results").from);
  await ben.type("Many ");
  await together();
  assert.equal(sessions[1].back, false);
  assert.deepEqual([words(ann), words(ben)], [["c-late", "c-early"], ["c-late", "c-early"]]);
  assert.deepEqual(differences([ann, ben]), []);
}));

test("the starter's settings and Document Info reach the others; theirs can't change", () => pair({}, async ({ ann, ben, together }) => {
  ann.settings.raggedRight = true;
  ann.meta.running = "Leaves";
  ann.rawDispatch(ann.state.tr.setMeta("addToHistory", false));
  ann.select(at(ann, "twice.").from);
  await ann.type("nearly ");
  await together();
  assert.equal(ben.settings.raggedRight, true);
  assert.equal(ben.meta.running, "Leaves");
  assert.equal(ben.dispatchSettings({ styles: { normal: { size: 9 } } }), false);
  assert.equal(ann.dispatchSettings({ styles: { normal: { size: 9 } } }), true);
  await together();
  assert.deepEqual(ben.settings.styles, { normal: { size: 9 } });
}));

test("two people typing at one place at the same moment, their letters crossing on the way: two words, not one of both", async () => {
  for (const track of [false, true]) await pair({ track }, async ({ ann, ben, together, sessions, clock, flush }) => {
    for (const a of [ann, ben]) a.select(at(a, "twice.").from);
    const [x, y] = ["Tall ", "Old "].map((w) => [...w]);
    for (let i = 0; i < 5; i++) {
      if (x[i]) ann.letter(x[i]);
      await flush();
      if (y[i]) ben.letter(y[i]);
      await flush();
      clock.tick(20);
      await flush();
      sessions[i % 2].live.hear(1);
      await flush();
      if (i % 3 === 1) sessions[(i + 1) % 2].live.hear(2);
      await flush();
    }
    await together();
    assert.match(text(ann), /each tree (Tall Old|Old Tall) twice/);
  });
});

// 3. ⌘Z takes back your own only
const undoing = (name, run, options = {}) => test(`⌘Z ${name}`, () => pair({ doc: doc("Leaves grow wide in wet summers.", "Roots reach deep."), comments: {}, settings: {}, track: true, ...options }, run));
const undo = (a) => a.press("z", mod), redo = (a) => a.press("z", { ...mod, shiftKey: true });
const type = async (a, before, words) => { a.select(at(a, before).from); await a.type(words); };

undoing("of words someone has accepted since takes them out; ⇧⌘Z brings them back, accepted", async ({ ann, ben, together }) => {
  await type(ann, "wide", "very ");
  await together();
  ben.select(at(ben, "very").from + 1);
  acceptAt(ben.state, ben.view.dispatch);
  await together();
  while (undoDepth(ann.state)) undo(ann);
  await together();
  assert.equal(line(ben, "Leaves grow"), "Leaves grow wide in wet summers.");
  for (let i = 0; i < 9 && redoDepth(ann.state); i++) redo(ann);
  await together();
  assert.match(saysTracked(ann.state.doc), /Leaves grow very wide in/);
});
undoing("of words someone has rejected since goes on to your change before it", async ({ ann, ben, together, clock }) => {
  await type(ann, "deep", "far ");
  clock.tick(2000);
  ann.view.dispatch((await import("prosemirror-history")).closeHistory(ann.state.tr));
  await type(ann, "wide", "very ");
  await together();
  ben.select(at(ben, "very").from + 1);
  rejectAt(ben.state, ben.view.dispatch);
  await together();
  assert.equal(line(ann, "Leaves grow"), "Leaves grow wide in wet summers.");
  assert.match(text(ann), /reach far deep/);
  for (let i = 0; i < 9 && /fa?r? ?deep/.test(text(ann)); i++) { const was = text(ann); undo(ann); assert.notEqual(text(ann), was, "a key that does nothing"); }
  assert.match(text(ann), /reach deep/);
});
undoing("of words someone has crossed out since takes them out, and the crossing out with them", async ({ ann, ben, together }) => {
  await type(ann, "wide", "very ");
  await together();
  const v = at(ben, "very ");
  ben.select(v.from, v.to);
  ben.press("Backspace");
  await together();
  assert.match(saysTracked(ann.state.doc), /\[very \]\(\+Ann-Ben\)/);
  while (undoDepth(ann.state)) undo(ann);
  await together();
  assert.equal(saysTracked(ben.state.doc), "Leaves / Leaves grow wide in wet summers. / Roots reach deep.");
});
undoing("of a deletion someone has accepted, or rejected, since: nothing to take back, and nothing changed", async ({ ann, ben, together }) => {
  for (const [settle, left] of [[acceptAt, "Leaves grow in wet"], [rejectAt, "Roots reach deep."]]) {
    const w = at(ann, settle === acceptAt ? "wide " : "deep");
    ann.select(w.from, w.to);
    ann.press("Backspace");
    await together();
    ben.select(at(ben, settle === acceptAt ? "wide" : "deep").from + 1);
    settle(ben.state, ben.view.dispatch);
    await together();
    assert.ok(text(ann).includes(left), text(ann));
    const was = ann.state.doc;
    undo(ann);
    assert.ok(ann.state.doc.eq(was));
    assert.ok(undoDepth(ann.state) === 0);
  }
});
undoing("leaves what someone typed inside your words, with its name on it", async ({ ann, ben, together }) => {
  await type(ann, "wide", "very very ");
  await together();
  ben.select(at(ben, "very very").from + 5);
  await ben.type("quite ");
  await together();
  while (undoDepth(ann.state)) undo(ann);
  await together();
  assert.match(saysTracked(ann.state.doc), /Leaves grow \[quite \]\(\+Ben\)wide/);
});
undoing("after a time without the connection takes back your own only, those changes too", async ({ ann, ben, together, sessions, clock }) => {
  await type(ann, "wide", "very ");
  await together();
  sessions[0].live.away = true;
  await type(ann, "deep", "far ");
  for (let i = 0; i < 40; i++) await type(ben, i % 2 ? "summers" : "Roots", "ha ");
  clock.tick(3000);
  sessions[0].live.away = false;
  await together();
  while (undoDepth(ann.state)) undo(ann);
  await together();
  assert.equal(text(ann).match(/ha /gi).length, 40);
  assert.doesNotMatch(text(ann), /very|far/);
});
undoing("still knows your changes after a thousand of someone else's", async ({ ann, ben, together }) => {
  await type(ann, "wide", "very ");
  await together();
  for (let i = 0; i < 1100; i++) ben.view.dispatch(ben.state.tr.insertText("o", at(ben, "Roots").from));
  await together();
  await type(ann, "deep", "far ");
  await together();
  while (undoDepth(ann.state)) undo(ann);
  await together();
  assert.equal(text(ann), `Leaves|Leaves grow wide in wet summers.|${"o".repeat(1100)}Roots reach deep.`);
});
undoing("of a change made before anyone joined leaves what they've written in it since", async ({ ann, ben, together }) => {
  ben.select(at(ben, "very very").from + 5);
  await ben.type("quite ");
  await together();
  while (undoDepth(ann.state)) undo(ann);
  await together();
  assert.equal(line(ann, "Leaves grow"), "Leaves grow quite wide in wet summers.");
}, { track: false, before: async (ann) => { ann.run("trackToggle"); await type(ann, "wide", "very very "); } });

// 4. The references
const change = (a, key, to) => { const ref = a.references.find((r) => r.id === key), tr = refsChange(a.state, a.references, { [key]: to && { ...ref, ...to } }); if (tr) a.rawDispatch(tr); };
const ref = (a, key) => a.references.find((r) => r.id === key);
test("what a check of the PDF found, held on one reference by two people at once: the same in both copies, neither a change of their own to undo, and both once the second is joined again", () => pair({}, async ({ ann, ben, together }) => {
  // (as archivelink.js applyHeld and app.js joinHeld put one on: outside Undo, joined from their own library)
  const holds = (a, ...found) => { const r = ref(a, "elm2011"); a.rawDispatch(refsChange(a.state, a.references, { elm2011: { ...r, _archive_evidence_held: { holds: found } } }).setMeta("addToHistory", false)); };
  const held = (a) => (ref(a, "elm2011")._archive_evidence_held?.holds || []);
  const depth = [undoDepth(ann.state), undoDepth(ben.state)];
  holds(ann, "volume");
  holds(ben, "pages");
  await together();
  assert.deepEqual(held(ann), held(ben));
  assert.equal(held(ann).length, 1);
  // (before the next check, or an export's: ben's library holds the pages still)
  holds(ben, ...held(ben), ...["volume", "pages"].filter((x) => !held(ben).includes(x)));
  await together();
  for (const a of [ann, ben]) assert.deepEqual([...held(a)].sort(), ["pages", "volume"]);
  assert.deepEqual([undoDepth(ann.state), undoDepth(ben.state)], depth);
}));
test("the same paper twice isn't made one while two write together: nothing asked, nothing changed", () => pair({}, async ({ ann, ben }) => {
  for (const a of [ann, ben]) {
    const was = a.references, text0 = text(a);
    a.said.length = 0;
    await a.mergeDuplicateReferences(["elm2011", "alder2019"]);
    assert.equal(a.said.length, 1);
    assert.equal(a.references, was);
    assert.equal(text(a), text0);
  }
}));
test("references changed by two people at once: both changes; the same field, the first; ⌘Z only your own", () => pair({}, async ({ ann, ben, together }) => {
  change(ann, "elm2011", { title: "On elms" });
  change(ben, "elm2011", { volume: "4" });
  await together();
  for (const a of [ann, ben]) assert.deepEqual([ref(a, "elm2011").title, ref(a, "elm2011").volume], ["On elms", "4"]);
  ann.run("undo");
  await together();
  for (const a of [ann, ben]) assert.deepEqual([ref(a, "elm2011").title, ref(a, "elm2011").volume], ["On elm2011", "4"]);
  change(ann, "alder2019", { title: "A" });
  change(ben, "alder2019", { title: "B" });
  await together();
  assert.equal(ref(ann, "alder2019").title, ref(ben, "alder2019").title);
}));
test("one reference added by two people: once; one changed while someone else takes it out: it stays, changed", () => pair({}, async ({ ann, ben, together }) => {
  for (const a of [ann, ben]) a.addReferenceRecords([{ id: "oak2001", title: "Oaks", DOI: "10.1/oak" }]);
  await together();
  for (const a of [ann, ben]) assert.equal(a.references.filter((r) => r.id === "oak2001").length, 1);
  ann.run("undo");
  await together();
  assert.ok(ref(ben, "oak2001"), "someone may be citing it");
  change(ann, "birch2020", null);
  change(ben, "birch2020", { volume: "9" });
  await together();
  for (const a of [ann, ben]) assert.equal(ref(a, "birch2020").volume, "9");
}));
// (how a reference prints is worked out from its record, never written into it: refprep.py. So a registry's own
// markup, and a name's true/false and numbers, go to the others as they are)
test("a reference as a registry gives it, tags in its title and a name's switches: the same record for both, whoever changes what", () => pair({}, async ({ ann, ben, together }) => {
  const id = ann.references[0].id, as = (app) => app.references.find((r) => r.id === id);
  const kept = { title: "Leaf curl in <jats:italic>Betula</jats:italic> &amp; <mml:math alttext=\"x\"><mml:mi>x</mml:mi></mml:math>",
    author: [{ family: "Alder", given: "J.", suffix: "Jr.", "comma-suffix": true, "static-ordering": false }, { family: "Quill", given: "R.", "parse-names": 1 }] };
  ann.view.dispatch(refsChange(ann.state, ann.references, { [id]: { ...as(ann), ...kept } }));
  await together();
  assert.deepEqual(as(ben), as(ann));
  assert.deepEqual({ title: as(ben).title, author: as(ben).author }, kept);
  // (at once: a name put right by one, the title by the other)
  const author = [{ ...kept.author[0], "comma-suffix": false }, kept.author[1]], title = "Leaf curl in <i>Betula</i>";
  ann.view.dispatch(refsChange(ann.state, ann.references, { [id]: { ...as(ann), author } }));
  ben.view.dispatch(refsChange(ben.state, ben.references, { [id]: { ...as(ben), title } }));
  await together();
  for (const app of [ann, ben]) assert.deepEqual({ title: as(app).title, author: as(app).author }, { title, author });
  ann.run("undo");
  await together();
  for (const app of [ann, ben]) assert.deepEqual({ title: as(app).title, author: as(app).author }, { title, author: kept.author });
}));
test("a change to the references is the same after it's been sent, and taken back", () => {
  const tr = refsChange({ tr: { step(s) { return s; } } }, REFERENCES, { elm2011: { ...REFERENCES[2], volume: "4" }, birch2020: null, oak: { id: "oak", title: "Oaks" } });
  const back = stepReceived(JSON.parse(JSON.stringify(stepToSend(tr))));
  assert.deepEqual(back.toJSON(), tr.toJSON());
  assert.deepEqual(back.invert().invert().toJSON(), tr.toJSON());
  assert.equal(back.map(null), back);
});

test("a break put in among someone else's waiting words, then typed over and deleted: gone, and nothing of it left when they take theirs back", () => pair({ doc: doc(p("We measured each tree twice.")), comments: {}, settings: {}, track: true }, async ({ ann, ben, together }) => {
  ann.select(at(ann, "We measur").to);
  await ann.type("wide.");
  await together();
  ben.select(at(ben, "We measurw").to);
  splitBlock(ben.state, (tr) => ben.view.dispatch(tr));
  const words = at(ben, "measurw"), end = ben.state.doc.resolve(words.to).end();
  ben.view.dispatch(ben.state.tr.setSelection(TextSelection.create(ben.state.doc, words.from, end)));
  ben.view.dispatch(ben.state.tr.replaceSelectionWith(schema.text("counted"), true));
  ben.view.dispatch(ben.state.tr.setSelection(TextSelection.create(ben.state.doc, ben.state.doc.resolve(at(ben, "counted").to).end())));
  joinForward(ben.state, (tr) => ben.view.dispatch(tr));
  await together();
  assert.equal(ann.state.doc.childCount, 2, "the title, and one paragraph again");
  ann.run("undo");
  await together();
  assert.equal(text({ state: { doc: settled(ann.state.doc, rejectAll) } }), "Leaves|We measured each tree twice.");
}));

test("a stretch that ends within a table's note, pasted in a paragraph that's new itself: a sound document, for both", () => pair({ doc: doc("One."), comments: {}, settings: {}, track: true }, async ({ ann, ben, together }) => {
  const note = N.table_note.create({ id: "n1" }, t("Means"));
  const table = N.table_figure.create({ id: "tbl-1" }, [N.table_caption.create(null, t("Sizes.")), N.table.create(null, [N.table_row.create(null, [N.table_cell.create(null, p("4"))])]), N.table_notes.create(null, [note])]);
  const { state, view } = ann, end = state.doc.content.size;
  view.dispatch(state.tr.insert(end, p("New one.")));
  assert.ok(ann.state.doc.lastChild.marks.length, "a paragraph that's new itself");
  view.dispatch(ann.state.tr.replaceRange(end + 4, end + 4, new Slice(Fragment.from([p("Before "), table]), 1, 3)));
  await together();
  for (const a of [ann, ben]) a.state.doc.check();
  assert.match(text(ann), /Means/);
}));

test("crossed-out words alone, pasted: nothing's put in, and the cursor and the rest of that change stay where they belong", () => pair({ doc: doc("Leaves fell early.", "Roots grew."), comments: {}, settings: {}, track: true }, async ({ ann }) => {
  const gone = schema.text("late ", [schema.marks.deletion.create({ id: 7, author: "Ann", date: "2027-01-15T08:00:00.000Z" })]), { from } = at(ann, "early");
  const roots = at(ann, "Roots grew").from - 1, { tr } = ann.state;
  tr.insert(from, gone);
  tr.setNodeMarkup(tr.mapping.map(roots), null, { align: "center" });
  tr.insertText("deep ", tr.mapping.map(at(ann, "grew").from));
  tr.setSelection(TextSelection.create(tr.doc, from + 5));
  ann.view.dispatch(tr);
  assert.equal(text(ann), "Leaves|Leaves fell early.|Roots deep grew.");
  assert.equal(ann.state.doc.lastChild.attrs.align, "center");
  assert.equal(ann.state.selection.from, from);
  assert.deepEqual(ann.said.filter((x) => /not tracked/.test(x)), []);
}));

test("your own new empty paragraph deleted, with the marks beside it that show as nothing: tracked, and the cursor in the one before", () => pair({ comments: {}, settings: {}, track: true,
  doc: doc("One.", ...[2, 1].map((n) => p(schema.text(MARKER.repeat(n), [schema.marks.insertion.create({ id: 7, author: "Ann", date: "2027-01-15T08:00:00.000Z" })])))) }, async ({ ann }) => {
  const size = ann.state.doc.content.size, { tr } = ann.state;
  ann.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, size - 4, size - 1)));
  ann.view.dispatch(ann.state.tr.deleteSelection());
  assert.deepEqual(ann.said.filter((x) => /not tracked/.test(x)), []);
  assert.equal(ann.state.doc.childCount, 3, "the title, One. and the empty one before");
  assert.equal(ann.state.selection.$from.parent, ann.state.doc.lastChild);
  ann.state.doc.check();
}));

// 5. What replaces much of the document says no more than what's different
test("what a save brings from the file goes in while others write: a paragraph and a word, their typing kept, one ⌘Z", () => pair({ comments: {} }, async ({ ann, ben, together }) => {
  const before = ann.state.doc, w = at(ann, "twice.");
  let next = ann.state.tr.insertText("three times.", w.from, w.to).doc;
  let after = null;
  next.descendants((n, pos) => { if (n.type === N.paragraph && n.textContent.includes("three times")) after = pos + n.nodeSize; return !n.isTextblock; });
  next = ann.state.apply(ann.state.tr.insertText("three times.", w.from, w.to)).tr.insert(after, p("From the file.")).doc;
  ben.select(at(ben, "each tree").to);
  await ben.type(" and shoot");
  ann.applyCombined({ doc: next, comments: [], resolved: [], authors: [] }, "Dana", { step: new SharedStep("m1") });
  await together();
  assert.match(text(ann), /We measured each tree and shoot three times\.\|From the file\./);
  ann.run("undo");
  await together();
  assert.match(text(ann), /We measured each tree and shoot twice\./);
  assert.doesNotMatch(text(ann), /From the file/);
  assert.ok(before);
}));
// (what's typed in a section at the very moment it's moved stays where the section was)
test("the starter's journal puts the sections in its order while someone writes in one of them: nothing lost, nothing twice", () => pair({}, async ({ ann, ben, together }) => {
  const tr = orderSections(ann.state, { front: [], body: [["methods", "Methods"], ["results", "Results"]], back: [] });
  assert.ok(tr, "an order to change");
  ben.select(at(ben, "each tree").to);
  await ben.type(" and shoot");
  ann.view.dispatch(tr);
  await together();
  const now = text(ann);
  for (const words of ["and shoot", "We measured", "Supplementary Methods", "read by eye"]) assert.equal(now.split(words).length, 2, words);
  assert.ok(now.indexOf("We measured") < now.indexOf("oldest leaves"));
}));

// 6. What waits
test("what would replace the document, or doesn't reach the other person yet, waits and says why; the starter keeps the journal", () => pair({}, async ({ ann, ben }) => {
  for (const name of COMMANDS_THAT_WAIT) assert.ok(commandWaits(ben, name) || commandReads(ben, name), name);
  for (const name of ["restoreBackup", "combine", "compare", "insertPicture", "addByDoi", "supplementOwnFile"]) assert.ok(commandWaits(ann, name), name);
  for (const name of ["journal", "docInfo", "version:manage"]) { assert.equal(commandWaits(ann, name), null, name); assert.equal(commandReads(ann, name), null, name); assert.ok(commandWaits(ben, name) || commandReads(ben, name), name); }
  // (yours, whoever started: which version you look at, whose changes show, your details, your own spelling exchanges)
  for (const name of ["version:show:Paper", "reviewers", "yourDetails", "keepPhrases", "spellingExchanges"]) assert.equal(commandWaits(ben, name) || commandReads(ben, name), null, name);
  for (const name of ["bold", "undo", "acceptAll", "leaveOut", "insertTable", "version:only:Paper", "save", "exportPdf", "newComment", "replace"]) for (const a of [ann, ben]) assert.equal(commandWaits(a, name), null, name);
  const was = ben.state.doc;
  ben.run("combine");
  assert.match(ben.said.at(-1), /^Waits until you finish writing together: combining/);
  ben.applyCombined({ doc: fullDoc(), comments: [] }, "X");
  assert.equal(await ben.reopenFromDisk("/x.prose"), false);
  assert.deepEqual(ben.addReferences([{ key: "new", csl: { id: "new", title: "New" } }]), []);
  assert.deepEqual(ben.addReferences([{ key: "elm2011", csl: REFERENCES[2] }]), ["elm2011"]);
  assert.equal(await ben.insertPicture("/x.png"), null);
  // (every way in, not the menu's command alone: the checks' button, an export's question, the References pane)
  for (const a of [ann, ben]) {
    for (const go of [() => a.checkReferences(true), () => a.checkFix({ key: "checkReferences" }), () => a.run("checkReferences")]) {
      const n = a.said.length;
      await go();
      assert.match(a.said.slice(n).join(), /^Waits until you finish writing together: checking the references/);
    }
    await a.checkFix({ key: "relabelFigures" });
    assert.match(a.said.at(-1), /^Waits until you finish writing together: a new picture/);
  }
  assert.equal(ben.state.doc, was);
  assert.ok(KINDS_THAT_WAIT.length > 5);
}));
test("over, the document is an ordinary one again: nothing waits, ⌘Z has your changes, and nothing is sent", () => pair({ alike: false }, async ({ ann, ben, together, log }) => {
  await type(ann, "twice", "very nearly ");
  await together();
  ann.live.end("left");
  assert.equal(inSession(ann), null);
  assert.equal(commandWaits(ann, "combine"), null);
  assert.ok(!ann.state.plugins.some((x) => x.key === "collab$"));
  const n = log.list.length;
  while (undoDepth(ann.state)) undo(ann);
  assert.match(text(ann), /each tree twice/);
  await together();
  assert.equal(log.list.length, n);
  assert.match(text(ben), /very nearly/);
}));
test("another document opened in the window leaves the session, and doesn't go to the others", () => pair({ alike: false }, async ({ ann, ben, together }) => {
  const was = ben.state.doc;
  ann.load({ docId: "y", path: null, name: "Other", doc: doc("Something else."), meta: {}, settings: { journal: "nature" }, references: [], review: null, imported: {} });
  assert.equal(ann.live, null);
  await together();
  assert.equal(ben.state.doc, was);
}));
test("a step this prose doesn't know ends the session, with the document as it was", () => pair({ alike: false }, async ({ ann, ben, sessions, log }) => {
  const was = ben.state.doc, error = console.error;
  console.error = () => {};
  try {
    log.list.push({ from: "m0", steps: JSON.stringify([{ stepType: "fromTheFuture" }]), clientID: "m0" });
    log.version++;
    sessions[1].live.hear();
  } finally { console.error = error; }
  assert.equal(sessions[1].over, true);
  assert.equal(sessions[1].why, "differs");
  assert.equal(ben.state.doc, was);
  assert.ok(ann);
}));
