// Leave Out (Format ▸ Leave Out, ⌘/; Ctrl+/ off the Mac): prose's way of commenting out text, as %
// does in LaTeX. Text left out stays in the document, light grey with a % in the margin beside its
// paragraph, still editable, found by Find and checked for spelling; it isn't in any export, the
// typeset pages or print, nor in word counts or Check for Submission, and a figure, table or
// equation left out takes no number. ⌘/ again (or Put Back In) puts it back.
//
// How it's kept: text (anywhere, and the citations, references and equations in it) carries the
// leftout mark; a whole figure, table, equation or other block that isn't text carries it on the block
// itself (schema.js). A paragraph whose text is all left out goes from the exports whole. The saved
// file has Span.leftout / Div.leftout (pandoc.js), which the filter also drops (prose.lua).
//
// Not "Comment Out": prose's margin Comments are review notes, and the two are never to be confused.

import { Plugin, PluginKey, NodeSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { Transform } from "prosemirror-transform";
import { Fragment } from "prosemirror-model";
import { CellSelection } from "prosemirror-tables";
import { isSuggestChangesEnabled, suggestChangesKey, transformToSuggestionTransaction } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";

const N = schema.nodes;
const LO = schema.marks.leftout;

// Blocks left out whole (the mark on the block): those that aren't text
export const WHOLE = new Set(["figure", "table_figure", "math_display", "toc", "page_break", "data_file", "supplement_link",
  "author_block", "credit_block", "paper_chapter"]);
// The legend or caption of these: ⌘/ in it leaves out the whole figure, table or data file
const CAPTIONED = new Set(["figure", "table_figure", "data_file"]);
// What doesn't keep a paragraph in an export once the rest of it is left out
const EMPTYISH = new Set(["hard_break", "legend_prompt"]);

export const leftOut = (node) => !!node && node.marks.some((m) => m.type === LO);

// Whether a text block (paragraph, heading, legend) has text and all of it is left out (spaces, line
// breaks and a legend's prompt left over don't count)
export function allLeftOut(tb) {
  if (!tb || !tb.inlineContent || !tb.content.size) return false;
  let any = false, kept = false;
  tb.forEach((c) => {
    if (leftOut(c)) any = true;
    else if (!(c.isText ? !c.text.trim() : EMPTYISH.has(c.type.name))) kept = true;
  });
  return any && !kept;
}

// Whether a text block has any text left out
export function someLeftOut(tb) {
  let any = false;
  if (tb && tb.inlineContent) tb.forEach((c) => { if (leftOut(c)) any = true; });
  return any;
}

// Whether a node is left out of the exports: a block with the mark, a left-out text block, or a
// container (list item, quote) all of whose content is
export function goneNode(node) {
  if (leftOut(node)) return true;
  if (node.inlineContent) return allLeftOut(node);
  if (node.isLeaf || !node.childCount || WHOLE.has(node.type.name)) return false;
  let all = true;
  node.forEach((c) => { if (all && !goneNode(c) && !(c.inlineContent && !c.content.size)) all = false; });
  // (a list item whose paragraphs are all left out, or empty, but one at least left out)
  if (!all) return false;
  let one = false;
  node.forEach((c) => { if (goneNode(c)) one = true; });
  return one;
}

// Whether the document has anything left out at all
export function hasLeftOut(doc) {
  let found = false;
  doc.descendants((n) => {
    if (found) return false;
    if (leftOut(n)) found = true;
    return !found;
  });
  return found;
}

// The stretches of a text block to take out of an export: [from, to] offsets in its content. Each
// left-out run, and with it one of the spaces it leaves doubled ("the cat [sat] on" prints "the cat
// on", not two spaces), or the space it leaves at the start or end of the paragraph. A code box keeps
// its spaces exactly. All of the block when all of it is left out
export function cutsOf(tb) {
  if (!tb || !tb.inlineContent) return [];
  const runs = [];
  tb.forEach((c, off) => {
    if (!leftOut(c)) return;
    const last = runs[runs.length - 1];
    if (last && last[1] === off) last[1] = off + c.nodeSize;
    else runs.push([off, off + c.nodeSize]);
  });
  if (!runs.length || tb.type.spec.code) return runs;
  // (a character for each place: text as it is, a line break "\n", anything else a stand-in)
  const chars = [];
  tb.forEach((c) => {
    if (c.isText) chars.push(...c.text);
    else for (let i = 0; i < c.nodeSize; i++) chars.push(c.type === N.hard_break ? "\n" : "\ufffc");
  });
  const size = chars.length;
  const gone = (i) => runs.some(([a, b]) => i >= a && i < b);
  const sp = (i) => i >= 0 && i < size && /[ \t\u00a0]/.test(chars[i]) && !gone(i);
  const out = [];
  for (const [a, b] of runs) {
    let from = a, to = b;
    const prev = out[out.length - 1];
    // (at the paragraph's start, or a line's, or straight after a stretch that was)
    const startish = a === 0 || chars[a - 1] === "\n" || (prev && prev[0] === 0 && prev[1] === a);
    if (sp(b) && (startish || sp(a - 1) || b === size - 1)) to = b + 1;   // (the space after it)
    else if (sp(a - 1) && (b === size || chars[b] === "\n" || /[.,;:!?)\]]/.test(chars[b] || ""))) from = a - 1;   // (the one before it, at the end or before punctuation)
    if (prev && prev[1] >= from) prev[1] = Math.max(prev[1], to);
    else out.push([from, to]);
  }
  return out;
}

// A text block's children kept in an export, each with its offset: the left-out ones gone and a
// space trimmed where cutsOf says ([[child, offset]…], or null when nothing in it is left out)
export function keptPieces(tb, cuts = cutsOf(tb)) {
  if (!cuts.length) return null;
  const out = [];
  tb.forEach((c, off) => {
    const end = off + c.nodeSize;
    let pieces = [[off, end]];
    for (const [a, b] of cuts) {
      pieces = pieces.flatMap(([x, y]) => (b <= x || a >= y ? [[x, y]] : [[x, Math.max(x, a)], [Math.min(y, b), y]].filter(([p, q]) => q > p)));
    }
    for (const [x, y] of pieces) {
      if (x === off && y === end) out.push([c, off]);
      else if (c.isText) out.push([schema.text(c.text.slice(x - off, y - off), c.marks), x]);
    }
  });
  return out;
}

// A text block's words as they print, without those left out ("Results of the survey", its last three
// words in another version only: "Results")
export function printedText(tb) {
  const pieces = keptPieces(tb);
  return pieces ? pieces.map(([c]) => c.textContent).join("") : tb.textContent;
}

// 1. The document without what's left out (Check for Submission, the Submission Form, every export:
// app.js), and back(pos): where a place in it is in the document itself. A document with nothing
// left out is given back as it is
export function withoutLeftOut(source) {
  // (text in versions other than the one shown is left out too: versionmarks.js)
  const doc = printedDoc(source);
  if (!hasLeftOut(doc)) return { doc, back: (p) => p, map: (p) => p, same: true };
  const cuts = [];   // [from, to, whole]
  doc.descendants((node, pos, parent) => {
    if (leftOut(node) && !node.isInline) { cuts.push([pos, pos + node.nodeSize, true]); return false; }
    if (!node.inlineContent) {
      // (a list item, quote or landscape section all of whose text is left out goes whole)
      if (!node.isLeaf && !WHOLE.has(node.type.name) && goneNode(node) && droppable(parent)) {
        cuts.push([pos, pos + node.nodeSize, true]);
        return false;
      }
      return true;
    }
    // (a paragraph all left out goes whole, except where something must stay: a legend, a table's
    // cell, the title: then only its text)
    if (allLeftOut(node) && droppable(parent) && node.type !== N.title) { cuts.push([pos, pos + node.nodeSize, true]); return false; }
    for (const [a, b] of cutsOf(node)) cuts.push([pos + 1 + a, pos + 1 + b, false]);
    return false;
  });
  const tr = new Transform(doc);
  for (const [a, b, whole] of cuts) {
    const from = tr.mapping.map(a, 1), to = tr.mapping.map(b, -1);
    if (to <= from) continue;
    try { if (whole) tr.deleteRange(from, to); else tr.delete(from, to); } catch { /* (left as it is) */ }
  }
  const inv = tr.mapping.invert();
  const out = tr.doc;
  SOURCE.set(out, source);
  // (map(pos): where a place in the document is in the copy, null where it was left out)
  const map = (p) => { const r = tr.mapping.mapResult(p); return r.deletedAcross ? null : r.pos; };
  return { doc: out, back: (p) => inv.map(p, -1), map, same: false };
}
// (a stripped copy's document, so what's worked out from the document itself still applies: app.js pandocOpts)
const SOURCE = new WeakMap();
export const sourceOf = (doc) => SOURCE.get(doc) || doc;

// The document as it prints, its positions unchanged: with the version shown (versionmarks.js sets
// asPrinted), what's in other versions only carries the leftout mark; the pages are made from it
let asPrinted = (doc) => doc;
export function setAsPrinted(fn) { asPrinted = fn; }
export function printedDoc(doc) {
  const out = asPrinted(doc);
  if (out !== doc) SOURCE.set(out, SOURCE.get(doc) || doc);
  return out;
}

// Whether a block in this parent can go whole (not a table cell's only paragraph, a legend, the title)
function droppable(parent) {
  return !!parent && ![N.table_cell, N.table_header, N.figure, N.table_figure, N.data_file].includes(parent.type);
}

// 2. Marking: a node with the mark, as it's read back from a saved file (Div.leftout: pandoc.js). A
// block that isn't text takes the mark itself; text takes it on its words; a list or quote, on
// what's in it
export function markLeftOut(node) {
  if (WHOLE.has(node.type.name) || node.isInline) return node.mark(LO.create().addToSet(node.marks));
  if (node.inlineContent) {
    const kids = [];
    node.forEach((c) => kids.push(c.mark(LO.create().addToSet(c.marks))));
    return node.type.create(node.attrs, Fragment.from(kids), node.marks);
  }
  if (node.isLeaf) return node;
  const kids = [];
  node.forEach((c) => kids.push(markLeftOut(c)));
  return node.type.create(node.attrs, Fragment.from(kids), node.marks);
}

// 3. What ⌘/ acts on: {ranges: [[from, to]] (text to mark), blocks: [pos] (whole blocks), out:
// whether all of it is left out already (so ⌘/ puts it back), stored: an empty paragraph (the next
// words typed are left out)}
export function targetOf(state) {
  const sel = state.selection, doc = state.doc;
  const ranges = [], blocks = [];
  // (a left-out block the selection is inside: put back whole)
  const outer = (pos) => {
    const $p = doc.resolve(pos);
    for (let d = 1; d <= $p.depth; d++) if (leftOut($p.node(d)) && !$p.node(d).isInline) return $p.before(d);
    return null;
  };
  if (sel instanceof NodeSelection) {
    const n = sel.node;
    if (n.isInline) ranges.push([sel.from, sel.to]);
    else if (WHOLE.has(n.type.name)) blocks.push(sel.from);
    else addRange(doc, sel.from, sel.to, ranges, blocks);
  } else if (sel instanceof CellSelection) {
    sel.forEachCell((cell, pos) => addRange(doc, pos + 1, pos + cell.nodeSize - 1, ranges, blocks));
  } else if (sel.empty) {
    const $c = sel.$from;
    const around = outer($c.pos);
    if (around !== null) return { ranges: [], blocks: [around], out: true, stored: false };
    const tb = $c.parent;
    if (!tb.inlineContent) return { ranges: [], blocks: [], out: false, stored: false };
    // (in or beside left-out words: that run, the one it's in or just after first)
    if (leftOut($c.nodeBefore) || leftOut($c.nodeAfter)) {
      const start = $c.start(), kids = [];
      tb.forEach((c, off) => kids.push([c, start + off, start + off + c.nodeSize]));
      let i = kids.findIndex(([c, a, b]) => leftOut(c) && $c.pos > a && $c.pos <= b);
      if (i < 0) i = kids.findIndex(([c, a]) => leftOut(c) && a === $c.pos);
      let j = i;
      while (i > 0 && leftOut(kids[i - 1][0])) i--;
      while (j < kids.length - 1 && leftOut(kids[j + 1][0])) j++;
      return { ranges: [[kids[i][1], kids[j][2]]], blocks: [], out: true, stored: false };
    }
    // (in a legend or caption: its figure, table or data file)
    const holder = $c.depth > 1 ? $c.node($c.depth - 1) : null;
    if (holder && CAPTIONED.has(holder.type.name) && tb === holder.firstChild) return { ranges: [], blocks: [$c.before($c.depth - 1)], out: false, stored: false };
    // (an empty paragraph: what's typed next is left out, as ⌘B makes it bold)
    if (!tb.content.size) return { ranges: [], blocks: [], out: (state.storedMarks || []).some((m) => m.type === LO), stored: true };
    ranges.push([$c.start(), $c.end()]);
    return { ranges, blocks, out: false, stored: false };
  } else {
    addRange(doc, sel.from, sel.to, ranges, blocks);
    // (all of it inside one left-out block: put that back)
    if (!blocks.length) {
      const around = outer(sel.from);
      if (around !== null && around === outer(sel.to)) return { ranges: [], blocks: [around], out: true, stored: false };
    }
  }
  return { ranges, blocks, out: allOut(doc, ranges, blocks), stored: false };
}

// The text in from-to (each text block's part of it) and the whole blocks inside it (versions.js too)
export function addRange(doc, from, to, ranges, blocks) {
  doc.nodesBetween(from, to, (node, pos) => {
    if (WHOLE.has(node.type.name) && pos >= from && pos + node.nodeSize <= to) { blocks.push(pos); return false; }
    if (node.inlineContent) {
      const a = Math.max(from, pos + 1), b = Math.min(to, pos + 1 + node.content.size);
      if (b > a) ranges.push([a, b]);
      return false;
    }
    return true;
  });
}

// Whether every word in the ranges and every block is left out already (a block inside a left-out one counts)
function allOut(doc, ranges, blocks) {
  if (!ranges.length && !blocks.length) return false;
  for (const p of blocks) if (!leftOut(doc.nodeAt(p)) && !insideLeftOut(doc, p)) return false;
  for (const [a, b] of ranges) {
    if (insideLeftOut(doc, a)) continue;
    let all = true;
    doc.nodesBetween(a, b, (n) => { if (n.isInline && !leftOut(n)) all = false; return all; });
    if (!all) return false;
  }
  return true;
}

function insideLeftOut(doc, pos) {
  const $p = doc.resolve(pos);
  for (let d = 1; d <= $p.depth; d++) if (leftOut($p.node(d)) && !$p.node(d).isInline) return true;
  return false;
}

// 4. The commands. toggle (⌘/): puts back what's all left out already, else leaves it out; leave
// (Leave Out) and putBack (Put Back In) do only that. With Track Changes on, text left out or put
// back is tracked as other formatting is (the words struck through and the new look inserted);
// whole blocks are applied directly (prose tracks no change of a block's look)
export function leaveOutCommand(how = "toggle") {
  return (state, dispatch) => {
    const t = targetOf(state);
    if (!t.ranges.length && !t.blocks.length && !t.stored) return false;
    const putBack = how === "putBack" || (how === "toggle" && t.out);
    if (how === "leave" && t.out) return false;
    if (putBack && !t.out && !anyOut(state.doc, t)) return false;
    if (!dispatch) return true;
    if (t.stored) {
      dispatch(putBack ? state.tr.removeStoredMark(LO) : state.tr.addStoredMark(LO.create()));
      return true;
    }
    let tr = state.tr;
    for (const [a, b] of t.ranges) putBack ? tr.removeMark(a, b, LO) : tr.addMark(a, b, LO.create());
    const blockSteps = (into) => {
      for (const p of t.blocks) {
        const at = into.mapping.map(p);
        const node = into.doc.nodeAt(at);
        if (!node) continue;
        if (putBack) {
          if (leftOut(node)) into.removeNodeMark(at, LO);
          else {   // (inside a left-out block: that one)
            const $p = into.doc.resolve(at);
            for (let d = 1; d <= $p.depth; d++) if (leftOut($p.node(d)) && !$p.node(d).isInline) into.removeNodeMark($p.before(d), LO);
          }
        } else if (!leftOut(node)) into.addNodeMark(at, LO.create());
      }
    };
    if (isSuggestChangesEnabled(state) && tr.steps.length) {
      // (the words tracked, as formatting is; the blocks applied directly, in the same Undo)
      const tracked = transformToSuggestionTransaction(tr, state);
      blockSteps(tracked);
      tracked.setMeta(suggestChangesKey, { skip: true });
      tracked.setMeta("leaveOut", putBack ? "back" : "out");
      dispatch(tracked);
      return true;
    }
    blockSteps(tr);
    if (!tr.docChanged) return false;
    tr.setMeta(suggestChangesKey, { skip: true }).setMeta("leaveOut", putBack ? "back" : "out");
    dispatch(tr);
    return true;
  };
}

function anyOut(doc, t) {
  for (const p of t.blocks) if (leftOut(doc.nodeAt(p)) || insideLeftOut(doc, p)) return true;
  for (const [a, b] of t.ranges) if (doc.rangeHasMark(a, b, LO)) return true;
  return false;
}

export const toggleLeaveOut = leaveOutCommand("toggle");
export const leaveOut = leaveOutCommand("leave");
export const putBackIn = leaveOutCommand("putBack");

// What the selection is, for the menus and the ribbon: "out" (all left out: Put Back In), "in"
// (Leave Out), or null (nothing to act on)
export function leaveOutState(state) {
  const t = targetOf(state);
  if (!t.ranges.length && !t.blocks.length && !t.stored) return null;
  return t.out ? "out" : "in";
}

// The right-click menu's item: {label, out} ("Leave Out Paragraph", "Leave Out Figure", "Leave Out"
// for a selection, "Put Back In"), or null
export function leaveOutLabel(state) {
  const t = targetOf(state);
  if (!t.ranges.length && !t.blocks.length && !t.stored) return null;
  if (t.out) return { label: "Put Back In", out: true };
  const sel = state.selection;
  const kind = t.blocks.length === 1 && !t.ranges.length ? state.doc.nodeAt(t.blocks[0]).type.name : null;
  const what = { figure: "Figure", table_figure: "Table", math_display: "Equation", data_file: "Data File" }[kind];
  if (what) return { label: `Leave Out ${what}`, out: false };
  if (sel.empty && !t.stored) return { label: sel.$from.parent.type === N.heading ? "Leave Out Heading" : "Leave Out Paragraph", out: false };
  return { label: "Leave Out", out: false };
}

// 5. How it looks: a % in the margin beside each paragraph with left-out text (the block's own, for
// a figure, table or equation left out: CSS on its wrapper), and an ordered list numbered as it
// prints, its left-out items taking no number, nor those outside the version shown (asPrinted:
// versionmarks.js; greyed there, versions.js)
export const leaveOutKey = new PluginKey("leaveOut");

export function leaveOutDecorations(doc) {
  const decos = [];
  const printed = asPrinted(doc);   // (positions the same as doc's)
  const widget = () => {
    const el = document.createElement("span");
    el.className = "leftout-pct";
    el.contentEditable = "false";
    el.setAttribute("aria-hidden", "true");
    el.title = "Left out: kept here, but not printed or counted";
    el.textContent = "%";
    return el;
  };
  doc.descendants((node, pos) => {
    if (leftOut(node) && !node.isInline) return false;   // (the block's own %)
    if (node.inlineContent) {
      if (someLeftOut(node)) decos.push(Decoration.widget(pos + 1, widget, { side: -1, key: "leftout-pct", ignoreSelection: true, marks: [] }));
      return false;
    }
    if (node.type === N.ordered_list || node.type === N.bullet_list) {
      let n = node.attrs.start || 1, shifted = false;
      node.forEach((item, off) => {
        const at = pos + 1 + off;
        const shown = printed === doc ? item : printed.nodeAt(at);
        if (goneNode(item)) {
          decos.push(Decoration.node(at, at + item.nodeSize, { class: "leftout-item" }));
          shifted = true;
        } else if (shown && goneNode(shown)) {
          decos.push(Decoration.node(at, at + item.nodeSize, { class: "version-out-item" }));
          shifted = true;
        } else {
          if (shifted && node.type === N.ordered_list) decos.push(Decoration.node(at, at + item.nodeSize, { value: String(n) }));
          n++;
        }
      });
    }
    return true;
  });
  return DecorationSet.create(doc, decos);
}

export function leaveOutPlugin() {
  return new Plugin({
    key: leaveOutKey,
    state: {
      init: (_, state) => leaveOutDecorations(state.doc),
      // (again for another version shown: versions.js redraw)
      apply: (tr, old) => (tr.docChanged || tr.getMeta(leaveOutKey) ? leaveOutDecorations(tr.doc) : old),
    },
    props: { decorations: (state) => leaveOutKey.getState(state) },
  });
}
