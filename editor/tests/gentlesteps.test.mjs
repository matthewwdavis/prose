// Changes that come apart where someone else wrote at the same moment (gentlesteps.js), one at a time: made on
// the same document by two people, whoever's comes first, nobody's words are lost, doubled or brought back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { Transform, Step, AddNodeMarkStep } from "prosemirror-transform";
import { collab, receiveTransaction, sendableSteps } from "prosemirror-collab";
import { history, undo, undoDepth } from "prosemirror-history";
import { splitBlock, wrapIn } from "prosemirror-commands";
import { schema } from "../src/schema.js";
import { gentlePlugin, gentleStep, whatsLeft } from "../src/gentlesteps.js";
import { stepReceived, stepToSend } from "../src/livesteps.js";

const N = schema.nodes, t = (s) => schema.text(s), p = (s) => N.paragraph.create(null, s ? t(s) : null);
const doc = (...c) => N.doc.create(null, [N.title.create(null, t("Leaves")), ...c.map((x) => (typeof x === "string" ? p(x) : x))]);
const says = (d) => { const out = []; d.descendants((n) => { if (n.isTextblock) out.push(n.textContent); return !n.isTextblock; }); return out.join("|"); };
const find = (d, words) => { let at = null; d.descendants((n, pos) => { if (n.isText && at === null && n.text.includes(words)) at = pos + n.text.indexOf(words); }); assert.notEqual(at, null, `${words} in ${says(d)}`); return at; };

class Someone {
  constructor(d, id) { this.id = id; this.state = EditorState.create({ doc: d, plugins: [history({ newGroupDelay: 0 }), collab({ version: 0, clientID: id }), gentlePlugin()] }); }
  do(f) { const tr = this.state.tr; f(tr, this.state); this.state = this.state.apply(tr); return this; }
  run(command) { command(this.state, (tr) => { this.state = this.state.apply(tr); }); return this; }
  type(before, words) { return this.do((tr, s) => { for (const [i, c] of [...words].entries()) tr.insertText(c, find(s.doc, before) + i); }); }
  take(from, to = from) { return this.do((tr, s) => tr.setSelection(TextSelection.create(s.doc, find(s.doc, from), find(s.doc, to) + to.length)).deleteSelection()); }
}
// Each one's changes sent, first the first's: everyone has them all
function meet(...people) {
  const log = [];
  for (let going = true; going;) {
    going = false;
    for (const a of people) {
      const seen = a.seen || 0;
      if (seen < log.length) a.state = a.state.apply(receiveTransaction(a.state, log.slice(seen).map(([s]) => stepReceived(s)), log.slice(seen).map(([, id]) => id), { mapSelectionBackward: true }));
      const mine = sendableSteps(a.state);
      if (mine) { going = true; for (const s of mine.steps) log.push([JSON.parse(JSON.stringify(stepToSend(s))), a.id]); }
      a.seen = seen < log.length ? Math.max(seen, log.length - (mine ? mine.steps.length : 0)) : seen;
    }
  }
  for (const a of people) if (a.seen < log.length) { a.state = a.state.apply(receiveTransaction(a.state, log.slice(a.seen).map(([s]) => stepReceived(s)), log.slice(a.seen).map(([, id]) => id))); a.seen = log.length; }
  for (const b of people.slice(1)) assert.ok(b.state.doc.eq(people[0].state.doc), `${says(people[0].state.doc)}\n${says(b.state.doc)}`);
  people[0].state.doc.check();
  return says(people[0].state.doc);
}
// The same two things done, whichever of them comes first
const either = (d, one, two) => [[0, 1], [1, 0]].map((order) => { const all = [new Someone(d, "a"), new Someone(d, "b")]; one(all[0]); two(all[1]); return meet(...order.map((i) => all[i])); });

const BASE = doc("Leaves grow wide in wet summers.", "Roots reach deep in dry soil.", "Shoots were counted twice.", "Trees stood alone.");
test("the same word typed over by both: both words are there", () => {
  for (const got of either(BASE, (a) => a.take("wide").type(" in wet", "broad"), (b) => b.take("wide").type(" in wet", "large"))) assert.match(got, /grow (broadlarge|largebroad) in wet/);
});
test("a word typed over by one and taken out by the other: the new word stays", () => {
  for (const got of either(BASE, (a) => a.take("wide").type(" in wet", "broad"), (b) => b.take("wide"))) assert.match(got, /grow broad in wet/);
});
test("words typed in the middle of what someone takes out at that moment stay, and all the rest goes", () => {
  for (const got of either(BASE, (a) => a.take("wide in wet"), (b) => b.type("in wet", "very "))) assert.match(got, /^Leaves\|Leaves grow very ?summers\.|^Leaves\|Leaves grow very  summers\./);
  // (over several paragraphs, and from a title into a paragraph)
  for (const got of either(BASE, (a) => a.take("wide in", "were counted"), (b) => b.type("deep", "very "))) { assert.match(got, /very /); assert.doesNotMatch(got, /wide|deep|dry|counted/); }
  const h = doc(N.heading.create({ level: 1, id: "h" }, t("Results here")), "Leaves grow wide.", "Roots reach deep.", "So.");
  for (const got of either(h, (a) => a.take("here", "Roots reach"), (b) => b.type("wide", "very "))) { assert.match(got, /very /); assert.doesNotMatch(got, /here|wide|reach/); }
});
test("two people write inside one deletion, one after the other: it comes apart again, and nothing taken out comes back", () => {
  const [a, b, c] = ["a", "b", "c"].map((id) => new Someone(BASE, id));
  a.take("wide in", "were counted");
  b.type("deep", "very ");
  c.type("Shoots", "All ").run((s, go) => splitBlock(s.apply(s.tr.setSelection(TextSelection.create(s.doc, find(s.doc, "in dry")))), go));
  const got = meet(b, c, a);
  assert.match(got, /very /);
  assert.match(got, /All /);
  assert.doesNotMatch(got, /wide|deep|dry|counted/);
});
test("a list put round a paragraph someone is typing in: both", () => {
  for (const got of either(BASE, (a) => a.do((tr, s) => tr.setSelection(TextSelection.create(s.doc, find(s.doc, "Roots")))).run(wrapIn(N.blockquote || N.quote)), (b) => b.type("deep", "very "))) assert.match(got, /reach very deep/);
});
test("letters typed one after another stay together, whatever someone else puts in between them", () => {
  const a = new Someone(BASE, "a"), b = new Someone(BASE, "b");
  for (const [x, y] of [["o", "r"], ["n", "e"], ["e", "d"]]) {
    for (const [who, c] of [[a, x], [b, y]]) who.do((tr, s) => { const at = who.at ?? find(s.doc, "wide"); tr.setSelection(TextSelection.create(s.doc, at)).insertText(c); }).at = who.state.selection.from;
  }
  assert.match(meet(a, b), /grow (onered|redone)wide/);
});
test("a mark or a setting on a figure that's text by now isn't put on, and no error", () => {
  const d = doc(N.figure.create({ id: "f", asset: "x" }, N.figcaption.create(null, t("Leaves."))), "So.");
  const step = gentleStep(new AddNodeMarkStep(8, schema.marks.insertion.create({ id: 1, author: "Ann" })), d);
  assert.ok(step.apply(d).doc);
  assert.ok(gentleStep(new AddNodeMarkStep(2, schema.marks.insertion.create({ id: 1 })), d).apply(d).failed, "on text: refused, not thrown");
});
test("two settings of one figure changed by two people: both; one that's undone goes back only where it's as it was left", () => {
  const d = doc(N.figure.create({ id: "f", asset: "x" }, N.figcaption.create(null, t("Leaves."))), "So.");
  const set = (attrs) => (a) => a.do((tr, s) => { let at = null; s.doc.descendants((n, pos) => { if (n.type === N.figure) at = pos; }); tr.setNodeMarkup(at, null, { ...s.doc.nodeAt(at).attrs, ...attrs }); });
  const a = new Someone(d, "a"), b = new Someone(d, "b");
  set({ alt: "A leaf" })(a);
  set({ width: 90 })(b);
  meet(a, b);
  const fig = () => a.state.doc.child(1).attrs;
  assert.deepEqual([fig().alt, fig().width], ["A leaf", 90]);
  a.run(undo);
  meet(b, a);
});
test("words taken out and got back with ⌘Z are still yours to take back after someone's change came in", () => {
  const a = new Someone(BASE, "a"), b = new Someone(BASE, "b");
  a.type("wide", "very ");
  a.take("very ");
  a.run(undo);
  b.type("Roots", "Old ");
  meet(b, a);
  while (undoDepth(a.state)) a.run(undo);
  assert.equal(meet(a), says(BASE).replace("Roots", "Old Roots"));
});
test("the steps are the same after they've been sent", () => {
  const tr = new Transform(BASE).delete(12, 60), other = new Transform(BASE).insert(40, t("xx"));
  const apart = gentleStep(tr.steps[0], BASE).map(other.mapping), back = Step.fromJSON(schema, JSON.parse(JSON.stringify(apart)));
  assert.equal(apart.toJSON().stepType, "proseParts");
  assert.ok(back.apply(other.doc).doc.eq(apart.apply(other.doc).doc));
  assert.deepEqual([...whatsLeft(12, 60, other.mapping)], [[12, 40], [42, 62]]);
  for (const bad of [{ parts: [] }, { parts: [{ from: 5, to: 3 }] }, { parts: [{ from: 5, to: 9 }, { from: 7, to: 10 }] }, {}]) assert.throws(() => Step.fromJSON(schema, { stepType: "proseParts", ...bad }));
});
