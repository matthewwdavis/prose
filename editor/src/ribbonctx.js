// The ribbon following the selection (as chosen 2026-11-14, the rule made the same in prose and
// mosaic 2026-11-22). Tabs for objects appear while one is selected: Picture (a figure, or the
// cursor in its legend), Table (the cursor in a table), Equation and Code (the cursor in a code box).
// Selecting something opens the tab that suits it:
// - an object's own tab (a figure, a panel label: Picture; a table, its cells, a note's marker:
//   Table; an equation: Equation; a code box: Code);
// - References on a citation, a cross-reference or a Table of Contents / List of Figures;
// - Review in a comment (its words, or its card clicked), in someone else's tracked change, or on
//   a Response to Reviewers' line reference (your own changes don't count, or writing with Track
//   Changes on would flip to Review at every click);
// - Insert on a value linked to R, a footnote, a page break, a data file or the linked Supplement;
// - Layout on the authors' block (Document Info);
// - Home for selected text, a heading or the title.
// Clicking the empty page, or round it, goes back to Home. Clicking plain text keeps a tab you opened
// by hand, but leaves the tab an object opened (its own, References, Review…) for Home; in an
// object's own text (a figure's legend, a table's caption) its tab stays. A tab you click yourself
// wins until the selection changes kind. View ▸ Switch Ribbon Tabs Automatically turns the switching
// off; the objects' tabs still come and go. Only your own moves switch tabs (a click in the text, the
// arrow keys): typing, Go To, Find and the panes' steps don't.
// Browser-free, so the tests can import it.
import { NodeSelection } from "prosemirror-state";
import { CellSelection } from "prosemirror-tables";
import { schema } from "./schema.js";

export const OBJECT_TABS = ["picture", "table", "equation", "code"];

const N = schema.nodes;
const CHANGES = ["insertion", "deletion"];

// The tab a selected thing opens (node selected: its type's name)
export const NODE_TABS = new Map([
  ["figure", "picture"], ["panel_label", "picture"],
  ["tnote_ref", "table"],
  ["citation", "references"], ["xref", "references"], ["toc", "references"],
  ["linecite", "review"],
  ["value", "insert"], ["footnote", "insert"], ["page_break", "insert"], ["data_file", "insert"], ["supplement_link", "insert"],
  ["author_block", "layout"], ["credit_block", "layout"],
]);

// The marks at the cursor: those of the text it's in or just after, and of the text just before it
function marksAt($pos) {
  return [...$pos.marks(), ...($pos.nodeAfter ? $pos.nodeAfter.marks : [])];
}

// Is the cursor in a comment, or in a tracked change someone else made?
export function reviewAt(state, me = "") {
  for (const m of marksAt(state.selection.$from)) {
    if (m.type === schema.marks.comment) return true;
    if (CHANGES.includes(m.type.name) && (!m.attrs.author || m.attrs.author !== me)) return true;
  }
  return false;
}

// What the selection is: {show: the objects' tabs to show, want: the tab that suits it, or null}
export function selectionContext(state, me = "") {
  const sel = state.selection;
  const node = sel instanceof NodeSelection ? sel.node : null;
  const cells = sel instanceof CellSelection;
  const $from = sel.$from;
  let inFigure = node?.type === N.figure, inTable = cells || node?.type === N.table_figure || node?.type === N.table;
  let inCell = cells, inHeading = false, inCode = node?.type === N.code_block;
  for (let d = $from.depth; d > 0; d--) {
    const t = $from.node(d).type;
    if (t === N.figure) inFigure = true;
    else if (t === N.table_figure) inTable = true;
    else if (t === N.table_cell || t === N.table_header) inCell = true;
    else if (t === N.heading || t === N.title) inHeading = true;
    else if (t === N.code_block) inCode = true;
  }
  const isMath = !!node && (node.type === N.math_inline || node.type === N.math_display);
  const show = [];
  if (inFigure) show.push("picture");
  if (inTable) show.push("table");
  if (isMath) show.push("equation");
  if (inCode) show.push("code");
  let want = null;
  if (node && NODE_TABS.has(node.type.name)) want = NODE_TABS.get(node.type.name);
  else if (cells || node?.type === N.table_figure || node?.type === N.table) want = "table";
  else if (isMath) want = "equation";
  else if (inCode) want = "code";
  else if (sel.empty && reviewAt(state, me)) want = "review";
  else if (!sel.empty && !node) want = "home";        // selected text (or Select All)
  else if (sel.empty && inCell) want = "table";
  else if (sel.empty && inHeading) want = "home";
  return { show, want };
}

// The tab to show next. model: {current, own (the last ordinary tab you chose: where the ribbon
// goes back to with the switching off), hand (the tab showing is one you opened yourself), lastWant,
// auto}; ctx: selectionContext; moved: the selection moved by your own click or arrow keys
export function nextTab(model, ctx, moved) {
  const shown = new Set(ctx.show);
  const usable = (id) => !!id && (!OBJECT_TABS.includes(id) || shown.has(id));
  let { current, lastWant, hand = false } = model;
  // An object's tab whose object went (clicked away from, or deleted): what suits now, or Home (the
  // switching off: yours)
  if (OBJECT_TABS.includes(current) && !shown.has(current)) {
    // (and the kind it suited is forgotten: a figure clicked again after the selection left it some
    // other way, by typing, Undo, Find or a new document, brings its tab back)
    lastWant = null;
    if (model.auto && moved && usable(ctx.want)) { current = ctx.want; hand = false; }
    else if (model.auto) { current = "home"; hand = false; }
    else { current = model.own; hand = true; }
  }
  // A new kind of selection: its tab. Plain text: a tab you opened stays, as does an object's own tab
  // in its own text (a legend); any other tab the selection opened goes back to Home. (The same kind
  // again leaves a tab you chose.)
  if (moved && ctx.want !== lastWant) {
    lastWant = ctx.want;
    if (model.auto) {
      if (usable(ctx.want)) { current = ctx.want; hand = false; }
      else if (!hand && !(OBJECT_TABS.includes(current) && shown.has(current))) current = "home";
    }
  }
  return { ...model, current, lastWant, hand };
}

// A click on the empty page or round it (not on the text or anything in it): Home, as in Word,
// whichever tab was showing; nothing with the switching off
export function blankTab(model) {
  if (!model.auto) return model;
  return { ...model, current: "home", hand: false, lastWant: null };
}

// Is what was clicked the empty page or round it? The page's own margins and the space between its
// paragraphs (the editor itself, editorDom), the grey round the page, the comments' column between
// cards, and a page break's blank parts (pages.js: the foot of one sheet, the gap, the top of the
// next; a dotted line), not a figure's band in it
const BLANK_IDS = new Set(["scroller", "page-holder", "page", "editor", "comments"]);
const BLANK_CLASSES = ["pb", "pb-filler", "pb-bottom", "pb-gap", "pb-top", "pb-edge"];
export function blankClick(target, editorDom = null) {
  if (!target) return false;
  if (editorDom && target === editorDom) return true;
  if (BLANK_IDS.has(target.id)) return true;
  const cls = target.classList;
  return !!cls && BLANK_CLASSES.some((c) => cls.contains(c));
}
