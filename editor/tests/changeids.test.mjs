// The number each tracked change is known by (changeids.js), and steps as they're sent (livesteps.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { Step, AddMarkStep, RemoveMarkStep } from "prosemirror-transform";
import { schema } from "../src/schema.js";
import { newChangeId, changeIdFrom, openedChangeId } from "../src/changeids.js";
import { stepToSend, stepReceived } from "../src/livesteps.js";
import { listSuggestions, acceptAt } from "../src/track.js";
import { combineOne } from "../src/combine.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";

const N = schema.nodes, M = schema.marks;
const t = (s, ...marks) => schema.text(s, marks), p = (...c) => N.paragraph.create(null, c.map((x) => (typeof x === "string" ? t(x) : x)));
const doc = (...blocks) => N.doc.create(null, blocks);
const ins = (author, id) => M.insertion.create({ id, author, date: "2026-12-01T10:00:00Z" });

test("a new change's number: whole, with room above it for an older prose to number on, never one there already", () => {
  const made = new Set();
  for (let i = 0; i < 200000; i++) { const id = newChangeId(); assert.ok(Number.isSafeInteger(id) && id >= 2 ** 32 && id < 2 ** 52); made.add(id); }
  assert.equal(made.size, 200000);
  // (as saved and read)
  const [id] = made;
  assert.equal(Number(String(id)), id);
});

test("opening: a number stays; anything else gets one worked out from what's there, the same on every computer", () => {
  assert.equal(openedChangeId("12"), 12);
  assert.equal(openedChangeId("4503599627370495"), 4503599627370495);
  assert.equal(openedChangeId("ann-7"), openedChangeId("ann-7", { nth: 5, author: "Ann" }), "one change in two pieces stays one");
  assert.notEqual(openedChangeId("ann-7"), openedChangeId("ben-7"));
  for (const none of [undefined, "", " "]) {
    assert.equal(openedChangeId(none, { kind: "insertion", author: "Ann", nth: 1 }), openedChangeId(none, { kind: "insertion", author: "Ann", nth: 1 }));
    assert.notEqual(openedChangeId(none, { kind: "insertion", author: "Ann", nth: 1 }), openedChangeId(none, { kind: "insertion", author: "Ann", nth: 2 }));
  }
  for (const odd of ["1e400", "0x10zz", "NaN", "9007199254740993000"]) assert.ok(Number.isSafeInteger(openedChangeId(odd)), odd);
  assert.equal(changeIdFrom("sid ann-7"), openedChangeId("ann-7"));
});

test("a document with changes from before, from now and from Word: opened twice the same, and saved as it was", () => {
  const span = (kind, text, kv) => ({ t: "Span", c: [["", [kind], kv], [{ t: "Str", c: text }]] });
  const pd = { "pandoc-api-version": [1, 23, 1], meta: {}, blocks: [{ t: "Para", c: [span("insertion", "a", [["author", "Ann"], ["sid", "3"]]), span("deletion", "b", [["author", "Ben"], ["sid", "8061234567890"]]),
    span("insertion", "c", [["author", "Cy"], ["date", "2026-12-01T10:00:00Z"]]), span("insertion", "d", [["author", "Cy"], ["date", "2026-12-01T10:00:00Z"]]), span("insertion", "e", [["author", "Di"], ["sid", "x1"]]), { t: "Str", c: "-" }, span("insertion", "f", [["author", "Di"], ["sid", "x1"]])] }] };
  const open = () => pandocToDoc(structuredClone(pd)).doc, one = open();
  assert.ok(one.eq(open()));
  const ids = [];
  one.descendants((n) => { if (n.isText && n.marks.length) ids.push(n.marks[0].attrs.id); });
  assert.deepEqual(ids.slice(0, 2), [3, 8061234567890]);
  assert.equal(ids[4], ids[5]);
  assert.equal(new Set(ids).size, 5);
  assert.ok(pandocToDoc(docToPandoc(one)).doc.eq(one));
});

test("two people's changes with one number (documents from before): two changes, one accepted alone", () => {
  const d = doc(p("a ", t("x", ins("Ann", 1)), " b ", t("y", ins("Ben", 1)), " c"));
  assert.deepEqual(listSuggestions(d).map((s) => [s.author, s.text]), [["Ann", "x"], ["Ben", "y"]]);
  let state = EditorState.create({ doc: d });
  state = state.apply(state.tr.setSelection(state.selection.constructor.near(d.resolve(4))));
  acceptAt(state, (tr) => { state = state.apply(tr); });
  assert.deepEqual(listSuggestions(state.doc).map((s) => s.author), ["Ben"]);
});

test("changes combined are numbered on from one number, and say which are theirs", () => {
  const base = doc(p("One two three.")), got = combineOne(base, base, doc(p("One 2 three, four.")), { author: "Ann", firstId: 5e12 });
  const ids = listSuggestions(got.doc).map((s) => s.id);
  assert.ok(ids.length && ids.every((id) => id >= got.ids[0] && id < got.ids[1]), JSON.stringify([ids, got.ids]));
});

test("a set of changes of marks within a set (what ⌘Z of one makes) is sent as one the library reads, and does the same", () => {
  const d = doc(p("One two three.")), strong = M.strong.create(), em = M.em.create();
  // (the class isn't exported: read one)
  const real = Step.fromJSON(schema, { stepType: "markSet", steps: [new AddMarkStep(1, 4, strong), new AddMarkStep(5, 8, em)].map((s) => s.toJSON()) });
  const nested = new real.constructor([real, new RemoveMarkStep(1, 2, strong), new real.constructor([new AddMarkStep(3, 6, em)])]);
  assert.throws(() => Step.fromJSON(schema, nested.toJSON()), /Invalid JSON for MarkSetStep/, "when this no longer throws, stepToSend can go");
  const sent = JSON.parse(JSON.stringify(stepToSend(nested))), read = stepReceived(sent);
  assert.equal(sent.steps.length, 4);
  assert.ok(read.apply(d).doc.eq(nested.apply(d).doc));
  assert.ok(read.invert(d).apply(read.apply(d).doc).doc.eq(d));
  // (any other step, as it is)
  const add = new AddMarkStep(1, 4, strong);
  assert.deepEqual(stepToSend(add), add.toJSON());
  assert.deepEqual(stepReceived(stepToSend(add)).toJSON(), add.toJSON());
  assert.throws(() => stepReceived({ stepType: "nothing prose knows" }));
});
