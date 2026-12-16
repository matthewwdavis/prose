// The ribbon following the selection: which objects' tabs show and which tab suits the selection
// (a figure, a table, an equation, a citation, a comment or someone else's change, selected text, a
// heading); switching to it and back to yours, a tab you click yourself winning, typing not
// switching, the switch off. The Equation tab's Inline/Numbered and the Table tab's Delete Table.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, NodeSelection, TextSelection, AllSelection } from "prosemirror-state";
import { CellSelection } from "prosemirror-tables";
import { schema } from "../src/schema.js";
import { selectionContext, nextTab, blankTab, blankClick } from "../src/ribbonctx.js";
import { equationKind, deleteTableFigure, headerRowOn, removeCodeBox } from "../src/commands.js";

const N = schema.nodes, M = schema.marks;
const t = (s, marks) => schema.text(s, marks);

// A document with one of everything; where each thing is
function sample() {
  const cell = (type, s) => type.create(null, N.paragraph.create(null, t(s)));
  const doc = N.doc.create(null, [
    N.title.create(null, t("Leaf area")),
    N.heading.create({ level: 1 }, t("Introduction")),
    N.paragraph.create(null, [t("Trees "), N.citation.create({ keys: ["smith2020"] }), t(" grow "), N.math_inline.create({ tex: "x^2" }), t(" fast.")]),
    N.figure.create({ id: "fig-1", asset: "a.png", width: 80, height: 60 }, N.figcaption.create(null, t("Leaves."))),
    N.table_figure.create({ id: "tbl-1" }, [N.table_caption.create(null, t("Sizes.")),
      N.table.create(null, [N.table_row.create(null, [cell(N.table_header, "A"), cell(N.table_header, "B")]),
        N.table_row.create(null, [cell(N.table_cell, "1"), cell(N.table_cell, "2")])])]),
    N.paragraph.create(null, [t("Plain then "), t("noted", [M.comment.create({ id: "c1" })]), t(" and "),
      t("theirs", [M.insertion.create({ id: 1, author: "Nora" })]), t(" and "), t("mine", [M.insertion.create({ id: 2, author: "Malcolm" })]), t(" end.")]),
  ]);
  const at = {};
  doc.descendants((n, pos) => {
    if (n.type === N.citation) at.citation = pos;
    if (n.type === N.math_inline) at.math = pos;
    if (n.type === N.figure) at.figure = pos;
    if (n.type === N.table_figure) at.table = pos;
    if (n.isText && !at[n.text]) at[n.text] = pos;
    return true;
  });
  return { doc, at, state: EditorState.create({ doc }) };
}

const withSel = (state, sel) => state.apply(state.tr.setSelection(sel));
const ctxAt = (state, sel) => selectionContext(withSel(state, sel), "Malcolm");

test("what the selection is: each object's tab and the tab that suits it", () => {
  const { doc, at, state } = sample();
  const cursor = (pos) => TextSelection.create(doc, pos);
  assert.deepEqual(ctxAt(state, NodeSelection.create(doc, at.figure)), { show: ["picture"], want: "picture" }, "a figure");
  assert.deepEqual(ctxAt(state, cursor(at["Leaves."] + 2)), { show: ["picture"], want: null }, "the cursor in its legend: the tab shows, no switch");
  assert.deepEqual(ctxAt(state, TextSelection.create(doc, at["Leaves."], at["Leaves."] + 6)), { show: ["picture"], want: "home" }, "legend text selected: Home");
  assert.deepEqual(ctxAt(state, cursor(at["1"] + 1)), { show: ["table"], want: "table" }, "the cursor in a table cell");
  assert.deepEqual(ctxAt(state, cursor(at["Sizes."] + 1)), { show: ["table"], want: null }, "in the table's caption: the tab shows, no switch");
  const cells = CellSelection.create(doc, at["A"] - 2, at["2"] - 2);
  assert.deepEqual(ctxAt(state, cells), { show: ["table"], want: "table" }, "cells selected");
  assert.deepEqual(ctxAt(state, NodeSelection.create(doc, at.math)), { show: ["equation"], want: "equation" }, "an equation");
  assert.deepEqual(ctxAt(state, NodeSelection.create(doc, at.citation)), { show: [], want: "references" }, "a citation");
  assert.deepEqual(ctxAt(state, cursor(at.noted + 2)), { show: [], want: "review" }, "in a comment");
  assert.deepEqual(ctxAt(state, cursor(at.theirs + 2)), { show: [], want: "review" }, "in Nora's change");
  assert.deepEqual(ctxAt(state, cursor(at.mine + 2)), { show: [], want: null }, "in my own change: no switch (writing with Track Changes on)");
  assert.deepEqual(ctxAt(state, TextSelection.create(doc, at["Plain then "], at["Plain then "] + 5)), { show: [], want: "home" }, "selected text");
  assert.deepEqual(ctxAt(state, new AllSelection(doc)), { show: [], want: "home" }, "Select All");
  assert.deepEqual(ctxAt(state, cursor(at.Introduction + 3)), { show: [], want: "home" }, "a heading");
  assert.deepEqual(ctxAt(state, cursor(at["Leaf area"] + 3)), { show: [], want: "home" }, "the title");
  assert.deepEqual(ctxAt(state, cursor(at["Plain then "] + 3)), { show: [], want: null }, "plain text");
});

test("switching: to what suits the selection, Home on clicking away from an object, your own tab stays on plain text, typing doesn't switch", () => {
  const ctx = (want, show = []) => ({ want, show });
  let m = { current: "insert", own: "insert", hand: true, lastWant: null, auto: true };
  m = nextTab(m, ctx(null), true);
  assert.equal(m.current, "insert", "plain text clicked: a tab you opened stays");
  m = nextTab(m, ctx("picture", ["picture"]), true);
  assert.equal(m.current, "picture", "a figure clicked: its tab");
  assert.equal(m.hand, false);
  m = nextTab(m, ctx(null, ["picture"]), true);
  assert.equal(m.current, "picture", "into its legend: its tab stays");
  m = nextTab(m, ctx(null), true);
  assert.equal(m.current, "home", "clicked away into plain text: Home (not back to Insert)");
  m = nextTab(m, ctx("references"), true);
  assert.equal(m.current, "references", "a citation: References");
  m = nextTab(m, ctx(null), true);
  assert.equal(m.current, "home", "clicked away from it: Home");
  m = nextTab(m, ctx("home"), true);
  assert.equal(m.current, "home", "text selected: Home");
  m = { ...m, current: "layout", own: "layout", hand: true };   // (you click Layout)
  m = nextTab(m, ctx("home"), true);
  assert.equal(m.current, "layout", "more text selected: the tab you chose stays");
  m = nextTab(m, ctx(null), true);
  assert.equal(m.current, "layout", "plain text: the tab you chose stays");
  m = nextTab(m, ctx("table", ["table"]), true);
  assert.equal(m.current, "table");
  m = nextTab(m, ctx("table", ["table"]), false);
  assert.equal(m.current, "table", "typing in a cell");
  m = nextTab(m, ctx(null), false);
  assert.equal(m.current, "home", "the table deleted (typing, no move): its tab goes, Home");
  m = { ...m, current: "layout", own: "layout", hand: true };
  m = nextTab(m, ctx("review"), false);
  assert.equal(m.current, "layout", "typing into a change doesn't switch");
  m = nextTab(m, ctx("review"), true);
  assert.equal(m.current, "review", "clicking into one does");
  m = nextTab(m, ctx(null), true);
  assert.equal(m.current, "home", "and out of it: Home");
  // The empty page clicked: Home, whatever was showing (a tab you opened too)
  m = blankTab({ ...m, current: "view", own: "view", hand: true });
  assert.equal(m.current, "home");
  assert.equal(m.hand, false);
  m = nextTab(m, ctx(null), true);
  assert.equal(m.current, "home", "then plain text: still Home");
  // The switch off: objects' tabs still come and go, nothing switches
  m = { current: "insert", own: "insert", hand: true, lastWant: null, auto: false };
  m = nextTab(m, ctx("picture", ["picture"]), true);
  assert.equal(m.current, "insert", "off: no switch to the Picture tab");
  m = { ...m, current: "picture" };   // (you click the Picture tab)
  m = nextTab(m, ctx(null), true);
  assert.equal(m.current, "insert", "off: its tab gone with the figure, back to yours");
  assert.equal(blankTab(m).current, "insert", "off: the empty page doesn't switch either");
});

test("an object's tab comes back when the object is clicked again after the selection left it without a click (Undo, Find, a new document)", () => {
  const ctx = (want, show = []) => ({ want, show });
  let m = { current: "home", own: "home", hand: false, lastWant: null, auto: true };
  m = nextTab(m, ctx("picture", ["picture"]), true);
  assert.equal(m.current, "picture", "a figure clicked: its tab");
  m = nextTab(m, ctx(null), false);
  assert.equal(m.current, "home", "the selection taken away from it, not by you: Home");
  m = nextTab(m, ctx("picture", ["picture"]), true);
  assert.equal(m.current, "picture", "the figure clicked again: its tab again");
  m = nextTab(m, ctx(null), false);
  m = nextTab(m, ctx("table", ["table"]), true);
  assert.equal(m.current, "table", "another kind of object: its own tab, as before");
});

test("every selectable thing's tab: cross-references, contents lists, line references, linked values, footnotes, page breaks, the authors' block, panel labels, table notes, code boxes", () => {
  const cell = (s) => N.table_cell.create(null, N.paragraph.create(null, s));
  const doc = N.doc.create(null, [
    N.title.create(null, t("Everything")),
    N.author_block.create(),
    N.toc.create({ kind: "contents" }),
    N.paragraph.create(null, [t("See "), N.xref.create({ target: "fig-1" }), t(", "), N.value.create({ source: "v.csv", name: "n", text: "12" }),
      t(" and "), N.linecite.create({ anchor: "l1", lines: "lines 2–3" }), t("."), N.footnote.create(null, t("A note."))]),
    N.page_break.create(),
    N.code_block.create({ lang: "bash" }, t("ls -l\ncd ..")),
    N.figure.create({ id: "fig-1", asset: "a.png", width: 80, height: 60 }, N.figcaption.create(null, [N.panel_label.create({ letters: "a" }), t(" Leaves.")])),
    N.table_figure.create({ id: "tbl-1" }, [N.table_caption.create(null, t("Sizes.")),
      N.table.create(null, [N.table_row.create(null, [cell([t("1"), N.tnote_ref.create({ note: "n1" })])])])]),
  ]);
  const state = EditorState.create({ doc });
  const at = {};
  doc.descendants((n, pos) => { if (at[n.type.name] == null) at[n.type.name] = pos; return true; });
  const want = (name) => ctxAt(state, NodeSelection.create(doc, at[name])).want;
  assert.equal(want("xref"), "references", "a cross-reference");
  assert.equal(want("toc"), "references", "a Table of Contents");
  assert.equal(want("linecite"), "review", "a Response to Reviewers' line reference");
  assert.equal(want("value"), "insert", "a value linked to R");
  assert.equal(want("footnote"), "insert", "a footnote");
  assert.equal(want("page_break"), "insert", "a page break");
  assert.equal(want("author_block"), "layout", "the authors' block: Document Info");
  assert.deepEqual(ctxAt(state, NodeSelection.create(doc, at.panel_label)), { show: ["picture"], want: "picture" }, "a panel label");
  assert.deepEqual(ctxAt(state, NodeSelection.create(doc, at.tnote_ref)), { show: ["table"], want: "table" }, "a table note's marker");
  assert.deepEqual(ctxAt(state, TextSelection.create(doc, at.code_block + 3)), { show: ["code"], want: "code" }, "the cursor in a code box");
  assert.deepEqual(ctxAt(state, TextSelection.create(doc, at.paragraph + 2)), { show: [], want: null }, "plain text");
});

test("the empty page: its margins, the grey round it, the comments' column and a page break's blank parts, not the text or a figure's band", () => {
  const el = (id = "", ...cls) => ({ id, classList: { contains: (c) => cls.includes(c) } });
  const editor = el("", "ProseMirror");
  assert.equal(blankClick(editor, editor), true, "the page's margin (the editor itself)");
  for (const id of ["scroller", "page-holder", "page", "editor", "comments"]) assert.equal(blankClick(el(id), editor), true, id);
  for (const c of ["pb-gap", "pb-filler", "pb-bottom", "pb-top", "pb"]) assert.equal(blankClick(el("", c), editor), true, c);
  assert.equal(blankClick(el("", "pb-band"), editor), false, "a moved figure's band");
  assert.equal(blankClick(el("", "comment-card"), editor), false, "a comment's card");
  assert.equal(blankClick({ id: "", classList: { contains: () => false } }, editor), false, "a paragraph");
  assert.equal(blankClick(null, editor), false);
});

test("Code ▸ Remove Box: the code box back into paragraphs, one a line, the cursor where it was", () => {
  const doc = N.doc.create(null, [N.paragraph.create(null, t("Run:")), N.code_block.create({ lang: "bash" }, t("ls -l\ncd ..\n\necho hi"))]);
  let at = 0;
  doc.descendants((n, pos) => { if (n.type === N.code_block) at = pos; return true; });
  let s = withSel(EditorState.create({ doc }), TextSelection.create(doc, at + 1 + "ls -l\ncd".length));
  assert.ok(removeCodeBox(s, (tr) => { s = s.apply(tr); }));
  const blocks = [];
  s.doc.forEach((n) => blocks.push(`${n.type.name}:${n.textContent}`));
  assert.deepEqual(blocks, ["paragraph:Run:", "paragraph:ls -l", "paragraph:cd ..", "paragraph:", "paragraph:echo hi"]);
  assert.equal(s.selection.$from.parent.textContent, "cd ..");
  assert.equal(s.selection.$from.parentOffset, 2, "after “cd”");
  assert.equal(removeCodeBox(s, null), false, "not in a code box: nothing");
});

test("the Equation tab's Numbered and Inline; the Table tab's Delete Table and Header Row", () => {
  const { doc, at, state } = sample();
  let s = withSel(state, NodeSelection.create(doc, at.math));
  const run = (cmd) => { let next = null; assert.ok(cmd(s, (tr) => { next = s.apply(tr); })); s = next; };
  run(equationKind(at.math, true));
  const blocks = [];
  s.doc.forEach((n) => blocks.push(n.type.name === "paragraph" ? `p:${n.textContent}` : n.type.name));
  assert.deepEqual(blocks.slice(2, 5), ["p:Trees  grow ", "math_display", "p: fast."], "the paragraph split around it (its citation kept)");
  assert.equal(s.doc.child(2).childCount, 3, "Trees, the citation, grow");
  assert.equal(s.selection.node.type, N.math_display, "the numbered equation selected");
  assert.equal(s.selection.node.attrs.tex, "x^2");
  assert.ok(s.selection.node.attrs.id.startsWith("eq-"), "with an id: numbered");
  run(equationKind(s.selection.from, false));
  assert.equal(s.selection.node.type, N.math_inline, "back in the text");
  assert.equal(s.selection.$from.parent.type, N.paragraph, "in a paragraph of its own");
  // A table
  let ts = withSel(state, TextSelection.create(doc, at["1"] + 1));
  assert.equal(headerRowOn(ts), true, "a header row: lit");
  assert.ok(deleteTableFigure(ts, (tr) => { ts = ts.apply(tr); }));
  let tables = 0;
  ts.doc.descendants((n) => { if (n.type === N.table_figure || n.type === N.table_caption) tables++; return true; });
  assert.equal(tables, 0, "the table and its caption gone");
  assert.equal(deleteTableFigure(withSel(state, TextSelection.create(doc, at["Plain then "] + 1)), null), false, "not in a table: nothing");
});
