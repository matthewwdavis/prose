// Compare: two versions as one, the differences tracked; accepting every change gives the revised
// version and rejecting every change the original
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { suggestChanges } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "../src/schema.js";
import { acceptAll, rejectAll } from "../src/settle.js";
import { compareDocs } from "../src/compare.js";

const N = schema.nodes;
const t = (s, marks) => schema.text(s, marks);
const p = (s) => N.paragraph.create(null, t(s));
const h = (level, s) => N.heading.create({ level }, t(s));
const li = (s) => N.list_item.create(null, [p(s)]);
const cell = (s, header) => (header ? N.table_header : N.table_cell).create(null, [p(s)]);
const table = (rows) => N.table_figure.create({ id: "tbl-1" }, [N.table_caption.create(null, t("Counts.")),
  N.table.create(null, rows.map((r, i) => N.table_row.create(null, r.map((c) => cell(c, i === 0)))))]);
const fig = (asset, cap) => N.figure.create({ id: "fig-1", asset, width: 80, height: 40 }, N.figcaption.create(null, t(cap)));
const doc = (...blocks) => N.doc.create(null, blocks);

const original = doc(N.title.create(null, t("Leaf shape in orchards")), h(1, "Introduction"),
  p("Leaves vary in shape and size across the orchard."), p("This paragraph will be removed."),
  N.bullet_list.create(null, [li("First point"), li("Second point")]),
  table([["Line", "Height"], ["A", "12"]]), fig("aaa.png", "The layout."), p("The end."));
const revised = doc(N.title.create(null, t("Leaf shape in sunflower orchards")), h(1, "Introduction"),
  p("Leaves vary in form and size across every orchard."),
  N.bullet_list.create(null, [li("First point"), li("A new point"), li("Second point")]),
  table([["Line", "Height"], ["A", "14"]]), fig("bbb.png", "The layout."), p("A paragraph that is new."), p("The end."));

const settle = (d, command) => {
  let state = EditorState.create({ schema, doc: d, plugins: [suggestChanges()] });
  command(state, (tr) => { state = state.apply(tr); });
  return state.doc;
};
const text = (d) => { const out = []; d.descendants((n) => { if (n.isTextblock) { out.push(n.textContent); return false; } if (n.type.name === "figure") out.push(`[${n.attrs.asset}]`); return true; }); return out.join(" | "); };

test("the same document twice: no changes", () => {
  const r = compareDocs(original, original, { author: "Ann" });
  assert.equal(r.changes, 0);
  assert.ok(r.doc.eq(original));
});

test("accepting every change gives the revised version, rejecting every change the original", () => {
  const r = compareDocs(original, revised, { author: "Ann", date: "2026-11-13T10:00:00Z" });
  assert.ok(r.changes > 0);
  r.doc.check();
  assert.equal(text(settle(r.doc, acceptAll)), text(revised));
  assert.equal(text(settle(r.doc, rejectAll)), text(original));
});

test("a changed paragraph shows the words that changed; added and removed ones show whole", () => {
  const { doc: d } = compareDocs(original, revised, { author: "Ann" });
  const para = [];
  d.forEach((n) => para.push(n));
  const leaves = para.find((n) => n.textContent.startsWith("Leaves"));
  const kinds = (n, kind) => { const out = []; n.forEach((c) => { if (c.marks.some((m) => m.type.name === kind)) out.push(c.textContent); }); return out.join(""); };
  assert.equal(kinds(leaves, "deletion"), "shapethe");
  assert.equal(kinds(leaves, "insertion"), "formevery");
  const removed = para.find((n) => n.textContent === "This paragraph will be removed.");
  assert.deepEqual(removed.marks.map((m) => `${m.type.name}:${m.attrs.author}`), ["deletion:Ann"]);
  const added = para.find((n) => n.textContent === "A paragraph that is new.");
  assert.deepEqual(added.marks.map((m) => m.type.name), ["insertion"]);
  // The list: the new item inserted whole; the table: the cell's words; the figure: replaced
  const list = para.find((n) => n.type.name === "bullet_list");
  assert.deepEqual(list.child(1).marks.map((m) => m.type.name), ["insertion"]);
  const tf = para.find((n) => n.type.name === "table_figure");
  const c = tf.child(1).child(1).child(1).firstChild;
  assert.equal(kinds(c, "deletion") + "/" + kinds(c, "insertion"), "12/14");
  const figs = para.filter((n) => n.type.name === "figure");
  assert.deepEqual(figs.map((f) => `${f.attrs.asset}:${f.marks.map((m) => m.type.name)}`), ["aaa.png:deletion", "bbb.png:insertion"]);
  // The title's word
  assert.equal(kinds(para[0], "insertion"), "sunflower ");
});
