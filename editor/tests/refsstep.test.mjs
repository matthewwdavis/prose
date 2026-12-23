// A change to the document's references as a step of the editor's history (refsstep.js): the
// repair, a verified mark, Use Mine or a co-author's details taken are each one Undo, and Redo puts
// them back; the text is untouched. Made-up papers only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { history, undo, redo, undoDepth } from "prosemirror-history";
import { Step } from "prosemirror-transform";
import { schema } from "../src/schema.js";
import { RefsStep, refsChange, refsOf, withRefs } from "../src/refsstep.js";

const N = schema.nodes;
const doc = () => N.doc.create(null, [N.title.create(null, schema.text("Orchard")), N.paragraph.create(null, schema.text("Body text."))]);
const quill = { id: "Quill2021", type: "article-journal", title: "Branching in an imaginary orchard", volume: "21", page: "110-119" };
const alder = { id: "Alder2020", type: "article-journal", title: "Leaves of an imaginary alder", volume: "3" };

// The app's part: the references the transactions name, kept beside the state (app.baseDispatch)
function harness() {
  let refs = [quill, alder];
  let state = EditorState.create({ doc: doc(), plugins: [history()] });
  const dispatch = (tr) => {
    state = state.apply(tr);
    const changed = refsOf(tr);
    if (changed) refs = withRefs(refs, changed);
  };
  return { get refs() { return refs; }, get state() { return state; }, dispatch };
}

test("a repair of two fields is one step: Undo puts both back, Redo takes them again", () => {
  const h = harness();
  const text = h.state.doc.textContent;
  const tr = refsChange(h.state, h.refs, { Quill2021: { ...quill, volume: "12", page: "101-109" } });
  h.dispatch(tr);
  assert.equal(h.refs[0].volume, "12");
  assert.equal(h.refs[0].page, "101-109");
  assert.equal(undoDepth(h.state), 1);
  undo(h.state, h.dispatch);
  assert.deepEqual(h.refs, [quill, alder]);
  assert.equal(h.state.doc.textContent, text);
  redo(h.state, h.dispatch);
  assert.equal(h.refs[0].page, "101-109");
  assert.equal(h.refs[1], alder);   // (the other reference untouched)
});

test("several references at once (Use Mine for All, a co-author's details) are one Undo too", () => {
  const h = harness();
  h.dispatch(refsChange(h.state, h.refs, { Quill2021: { ...quill, volume: "12" }, Alder2020: { ...alder, volume: "4" } }));
  assert.deepEqual(h.refs.map((r) => r.volume), ["12", "4"]);
  undo(h.state, h.dispatch);
  assert.deepEqual(h.refs.map((r) => r.volume), ["21", "3"]);
});

test("no change is no step; the order of the list is kept; a new key goes at the end", () => {
  const h = harness();
  assert.equal(refsChange(h.state, h.refs, { Quill2021: { ...quill } }), null);
  assert.deepEqual(withRefs([quill, alder], { Quill2021: { ...quill, volume: "1" } }).map((r) => r.id), ["Quill2021", "Alder2020"]);
  assert.deepEqual(withRefs([quill], { New2024: { id: "New2024" } }).map((r) => r.id), ["Quill2021", "New2024"]);
  assert.deepEqual(withRefs([quill, alder], { Quill2021: null }).map((r) => r.id), ["Alder2020"]);
});

test("the step survives JSON (History, collaboration) and its record isn't shared with the caller's", () => {
  const rec = { ...quill, volume: "12" };
  const step = new RefsStep({ Quill2021: quill }, { Quill2021: rec });
  rec.volume = "99";
  assert.equal(step.after.Quill2021.volume, "12");
  const back = Step.fromJSON(schema, step.toJSON());
  assert.ok(back instanceof RefsStep);
  assert.deepEqual(back.after, step.after);
  assert.deepEqual(back.invert().after, { Quill2021: quill });
});
