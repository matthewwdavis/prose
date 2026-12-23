// What's put right after a change is put right by whoever made it (turns.js): nothing is added to someone else's
// change, nor after ⌘Z or ⇧⌘Z. Plugin by plugin; together.test.mjs has them all at once, at random.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { history, undo } from "prosemirror-history";
import { addRowAfter } from "prosemirror-tables";
import { schema } from "../src/schema.js";
import { tablesPlugin, notOurs } from "../src/turns.js";
import { supplementPlugin } from "../src/supplement.js";
import { tableNotesPlugin } from "../src/tablenotes.js";
import { termsPlugin } from "../src/terms.js";
import { absorbChanged } from "../src/figrefs.js";
import { authorPlugin } from "../src/track.js";

const N = schema.nodes, t = (s) => schema.text(s), p = (...c) => N.paragraph.create(null, c.map((x) => (typeof x === "string" ? t(x) : x)));
const row = (...c) => N.table_row.create(null, c.map((s) => N.table_cell.create(null, p(s))));
const table = (rows, note = "tn-a", id = "tbl-a") => N.table_figure.create({ id }, [N.table_caption.create(null, t("Sizes.")), N.table.create(null, rows), N.table_notes.create(null, N.table_note.create({ id: note }, t("Means.")))]);
const doc = (...b) => N.doc.create(null, b);
const terms = () => termsPlugin({ definitions: () => new Map([["cop", { name: "cop", runs: [{ text: "Cu", marks: [] }] }]]) });
const term = N.term.create({ name: "cop", runs: [] });

// [the plugin, the document, a change after which it puts something right]
const CASES = {
  "the Supplementary Information's ids": [supplementPlugin, doc(p("One."), N.supplement.create(null, [p("Two.")])), (tr) => tr.insert(tr.doc.content.size - 1, table([row("a")]))],
  "table notes' ids": [tableNotesPlugin, doc(p("One."), table([row("a")])), (tr) => { let at; tr.doc.descendants((n, pos) => { if (n.type === N.table_notes) at = pos + 1; }); return tr.insert(at, N.table_note.create({ id: "tn-a" }, t("Twice."))); }],
  "defined terms": [terms, doc(p("One.")), (tr) => tr.insert(2, term)],
  "a change with no name": [() => authorPlugin(() => "Ann"), doc(p("One.")), (tr) => tr.insert(2, schema.text("x", [schema.marks.insertion.create({ id: 7 })]))],
  "a table's short row": [tablesPlugin, doc(p("One."), table([row("a", "b"), row("c", "d")])), (tr) => { let at; tr.doc.descendants((n, pos) => { if (n.type === N.table_cell && n.textContent === "c") at = pos; }); return tr.delete(at, at + 5); }],
};

test("yours is put right; someone else's, and one undone or redone, is left as it came", () => {
  for (const [name, [plugin, start, change]] of Object.entries(CASES)) {
    const state = EditorState.create({ doc: start, plugins: [plugin()] }), done = (meta) => state.applyTransaction(meta ? change(state.tr).setMeta(meta, true) : change(state.tr)).transactions.filter((tr) => tr.docChanged).length;
    assert.equal(done(), 2, name);
    assert.equal(done("collab$"), 1, name);
    assert.equal(done("history$"), 1, name);
  }
});

test("…also where another plugin has added something first, and with ⌘Z itself", () => {
  let state = EditorState.create({ doc: doc(p("One.")), plugins: [history(), terms()] });
  const go = (tr) => { const got = state.applyTransaction(tr); state = got.state; return got.transactions; };
  assert.equal(go(state.tr.insert(2, term)).length, 2);
  let trs;
  undo(state, (tr) => { trs = go(tr); });
  assert.equal(trs.length, 1);
  assert.equal(state.doc.textContent, "One.");
  const root = state.tr.setMeta("collab$", true);
  assert.ok(notOurs([state.tr.setMeta("appendedTransaction", root)]));
  assert.ok(!notOurs([state.tr]));
});

test("a table someone else's change left with a short row is filled up with your next click, before a row is added to it", () => {
  let state = EditorState.create({ doc: CASES["a table's short row"][1], plugins: [history(), tablesPlugin()] });
  const go = (tr) => { state = state.apply(tr); };
  const cells = () => { const out = []; state.doc.descendants((n) => { if (n.type === N.table_row) out.push(n.childCount); }); return out; };
  go(CASES["a table's short row"][2](state.tr).setMeta("collab$", true));
  assert.deepEqual(cells(), [2, 1]);
  let at;
  state.doc.descendants((n, pos) => { if (n.text === "d") at = pos; });
  go(state.tr.setSelection(state.selection.constructor.create(state.doc, at)));
  assert.deepEqual(cells(), [2, 2]);
  addRowAfter(state, go);
  assert.deepEqual(cells(), [2, 2, 2]);
  state.doc.check();
});

test("panel letters typed after a reference are taken into it in your change, not in someone else's or ⌘Z", () => {
  const xref = N.xref.create({ target: "fig-a", form: "label" }), state = EditorState.create({ doc: doc(p("See ", xref, " and.")) });
  const typed = () => state.tr.insertText("b", 6);
  const taken = absorbChanged(typed()).steps.length;
  assert.ok(taken > 1, String(taken));
  for (const meta of ["collab$", "history$"]) assert.equal(absorbChanged(typed().setMeta(meta, true)).steps.length, 1);
});
