// A figure reference's panel letters are part of its link: "Fig. 2b" is one cross-reference
// (figrefs.js section 6 keeps them in it, writes them out to save and print, and takes them back in
// after every change). This module is what you do with such a reference:
//
// - A click (app.js clickXref; ⌘-click too) goes to what it refers to; for a figure with letters, the
//   cursor goes to the panel's label and its part of the legend lights up (and the label on the
//   picture, where the figure's file says where its labels are: mosaic, a PDF's text); the typeset
//   pages go to the figure and mark that part there too (app.js showOnPages). The item goes to the
//   middle of the window and of the pages, a heading near their tops (centreDelta).
// - Backspace straight after it takes off its last letter (or join), as if they were text; then the
//   reference itself, as before.
// - Double-click (the cross-reference dialog) changes its letters: setPanels.
// - Check for Submission lists references to panels their figure doesn't have, where its labels
//   are known (missingPanels).
// (Browser-free apart from the flash's timer: the tests import it.)

import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { EditorState } from "prosemirror-state";
import { schema } from "./schema.js";
import { writtenOut, panelTerms, panelsText, convert } from "./figrefs.js";
import { figurePanels, splitKey, legendLabels } from "./panels.js";
import { xrefLabel } from "./numbering.js";

const N = schema.nodes;
const isFigure = (id) => /^(?:fig|sfig|efig|paste)-/.test(String(id || ""));

// ---------------------------------------------------------------------------------------------
// 1. The letters a reference names: ["b", "c", "d"] (a range opened out), a sub-panel kept whole
// ("a(ii)"), in lower case
export function refPanels(node) {
  const out = [];
  for (const t of panelTerms(node && node.attrs.panels)) {
    const a = t.a.toLowerCase(), b = t.b ? t.b.toLowerCase() : null;
    if (!b) { out.push(a); continue; }
    const from = a.charCodeAt(0), to = b.charCodeAt(0);
    if (to < from || to - from > 25) { out.push(a, b); continue; }
    for (let c = from; c <= to; c++) out.push(String.fromCharCode(c));
  }
  return out;
}

// The reference as it reads: "Fig. 2b", Cell's "Figure 2B–2D"
export function refText(node, nums) {
  return xrefLabel(node.attrs.target, nums, "label") + panelsText(node, xrefLabel(node.attrs.target, nums, "number"));
}

// ---------------------------------------------------------------------------------------------
// 2. Going to it: the figure, and the label of the panel named first in its legend
// {figPos, label: {from, to} | null, part: {from, to} | null, parts: [text] | null, which: [first, last]
// | null, panel: "b" | null}, or null when what it refers to isn't here. part: that panel's part of the
// legend, its label to the next label (the spaces before it left out); for "Fig. 2b–d" or "2b,c", the
// parts of the panels named one after another from the first. parts: the legend's text cut at its
// labels (parts[0] before the first; parts[i] the words after label i, the labels left out, an object
// such as a citation as U+FFFC), and which: the parts the panels named are, for the typeset pages
// (render.py legend_part)
export function targetOf(doc, node) {
  const id = node.attrs.target;
  let figPos = null, fig = null;
  doc.descendants((n, p) => {
    if (figPos !== null) return false;
    if (n.attrs && n.attrs.id === id && !n.isInline) { figPos = p; fig = n; return false; }
    return true;
  });
  if (figPos === null) return null;
  const named = isFigure(id) ? refPanels(node) : [];
  const panel = named[0] || null;
  let label = null, part = null, parts = null, which = null;
  if (panel && fig.type === N.figure && fig.firstChild && fig.firstChild.type === N.figcaption) {
    const cap = fig.firstChild, capStart = figPos + 2;
    const labels = legendLabels(cap);
    const letter = (k) => splitKey(k).panel.charCodeAt(0) - 97;
    const want = named.map(letter);
    const first = labels.findIndex((l) => l.letters.includes(want[0]));
    if (first >= 0) {
      let last = first;
      while (last + 1 < labels.length && labels[last + 1].letters.some((c) => want.includes(c))) last++;
      const endOf = (i) => (i + 1 < labels.length ? labels[i + 1].at : cap.content.size);
      let to = endOf(last);
      while (to > labels[first].end && /^[\s\u00A0]$/.test(cap.textBetween(to - 1, to, null, "\ufffc"))) to--;
      label = { from: capStart + labels[first].at, to: capStart + labels[first].end };
      part = { from: label.from, to: capStart + Math.max(to, labels[first].end) };
      parts = [cap.textBetween(0, labels.length ? labels[0].at : cap.content.size, null, "\ufffc"),
        ...labels.map((l, i) => cap.textBetween(l.end, Math.max(l.end, endOf(i)), null, "\ufffc"))];
      which = [first + 1, last + 1];
    }
  }
  return { figPos, fig, label, part, parts, which, panel };
}

// A brief highlight (the panel's part of the legend just gone to: its label ringed): decorations that
// fade (CSS) and go
export const flashKey = new PluginKey("panelFlash");
export function flashPlugin() {
  return new Plugin({
    key: flashKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, set) {
        const meta = tr.getMeta(flashKey);
        if (meta === null) return DecorationSet.empty;
        if (meta) return DecorationSet.create(tr.doc, flashDecorations(meta));
        return set.map(tr.mapping, tr.doc);
      },
    },
    props: { decorations: (state) => flashKey.getState(state) },
  });
}

// meta: {from, to, node} (a figure, flashed whole) or {from, to, label: {from, to}} (a part of a
// legend: all of it lit, its label ringed too); seq: which flash it is
function flashDecorations(meta) {
  const seq = String(meta.seq || 0);
  if (meta.node) return [Decoration.node(meta.from, meta.to, { class: "panel-flash", "data-flash": seq })];
  const out = [];
  const label = meta.label || { from: meta.from, to: meta.from };
  if (label.to > label.from) out.push(Decoration.inline(label.from, label.to, { class: "panel-flash panel-flash-label", "data-flash": seq }));
  if (meta.to > label.to) out.push(Decoration.inline(label.to, meta.to, { class: "panel-flash", "data-flash": seq }));
  return out;
}

// How long the highlight stays (17 Nov 2026: about 4 s, fading only near the end). The
// fades in app.css (.panel-flash, .page-mark, .panel-spot) are as long: change them together
export const FLASH_MS = 4000;
let flashSeq = 0;

// Where a followed item goes on screen (17 Nov 2026: "Clicking a linked figure citation should
// always jump the figure and caption to the middle of the view", even when it's in view already).
// How far to scroll (dy; more than 0: down) so that
// - an item that fits (a figure with its legend, a table with its caption, an equation) has its middle
//   at the view's middle;
// - a heading (top) has its top `gap` under the view's top, as a jump from the pages puts it;
// - an item taller than the view has its top `gap` under the view's top, unless that leaves the focus
//   (the panel's lit part of the legend) out of view: then the focus is in the middle (its top `gap`
//   under the view's top, when it's taller than the view too).
// box, focus: {top, bottom} on screen; view: the part of the window that shows ({top, bottom}: under
// the Find bar, say); scroll: {now, max}, the scroller's scrollTop and its largest, so dy is what it
// can do: near the document's start or end, as far as it goes. The same for the text and the pages.
export function centreDelta(box, view, { focus = null, top = false, gap = 24, scroll = null } = {}) {
  const room = Math.max(0, view.bottom - view.top), mid = (view.top + view.bottom) / 2;
  const middle = (b) => (b.top + b.bottom) / 2 - mid;
  const atTop = (b) => b.top - (view.top + Math.min(gap, room / 4));
  let dy;
  if (top) dy = atTop(box);
  else if (box.bottom - box.top <= room) dy = middle(box);
  else {
    dy = atTop(box);
    if (focus) {
      // (the lit part wholly in view, a little clear of the edges; else it's what's shown)
      const edge = Math.min(8, room / 8);
      const shows = focus.top - dy >= view.top + edge && focus.bottom - dy <= view.bottom - edge;
      if (!shows) dy = focus.bottom - focus.top <= room - 2 * edge ? middle(focus) : atTop(focus);
    }
  }
  dy = Math.round(dy);
  if (scroll) dy = Math.min(Math.max(dy, -Math.max(0, scroll.now)), Math.max(0, scroll.max - scroll.now));
  return dy;
}

// Go to what the reference at pos refers to (view: the editor; reveal(from, to, target): brought into
// view (the target: targetOf's, for centreDelta); spot(figPos, panel): the label on the picture, where
// known; pages(target): the item shown in the typeset pages, a figure's panel's part of the legend
// marked there). true when it went
export function followRef(view, pos, { reveal = null, spot = null, pages = null, ms = FLASH_MS } = {}) {
  const node = view.state.doc.nodeAt(pos);
  if (!node || node.type !== N.xref) return false;
  const t = targetOf(view.state.doc, node);
  if (!t) return false;
  // (a highlight still showing taken off first, so the new one is drawn afresh and its fade starts over)
  if (flashKey.getState(view.state) !== DecorationSet.empty) view.dispatch(view.state.tr.setMeta(flashKey, null).setMeta("addToHistory", false));
  const tr = view.state.tr, seq = ++flashSeq;
  if (t.label) {
    // (the cursor at the panel's label; its part of the legend lit up)
    tr.setSelection(TextSelection.create(tr.doc, t.label.from)).setMeta(flashKey, { from: t.part.from, to: t.part.to, label: t.label, seq });
  } else {
    // (the figure: the cursor at the start of its legend, the figure flashed; a heading: at its start)
    const inside = Math.min(t.figPos + (t.fig.isTextblock ? 1 : 2), tr.doc.content.size);
    let sel;
    try { sel = TextSelection.create(tr.doc, inside); } catch { sel = null; }
    if (sel && sel.$from.parent.inlineContent) tr.setSelection(sel);
    tr.setMeta(flashKey, { from: t.figPos, to: t.figPos + t.fig.nodeSize, node: true, seq });
  }
  view.dispatch(tr.setMeta("addToHistory", false).scrollIntoView());
  if (reveal) reveal(t.label ? t.label.from : t.figPos, t.label ? t.part.to : t.figPos + 1, t);
  if (spot && t.panel) spot(t.figPos, t.panel);
  // (every kind: a figure, a table, an equation, a heading; the pages find where each printed)
  if (pages) pages(t);
  // (gone when its time is up, unless another reference was followed since: that one's own time)
  setTimeout(() => { if (seq === flashSeq && flashKey.getState(view.state) !== DecorationSet.empty) view.dispatch(view.state.tr.setMeta(flashKey, null).setMeta("addToHistory", false)); }, ms);
  return true;
}

// ---------------------------------------------------------------------------------------------
// 3. Backspace straight after a reference with letters: its last letter (or join) taken off, as if
// they were text ("Fig. 2b,c" → "Fig. 2b,"; the comma then is text after "Fig. 2b")
export const WRITTEN_META = "refWritten";   // ({at, size}: refedit.js keeps the cursor after it)
export function peelPanels(state, dispatch) {
  const sel = state.selection;
  if (!sel.empty) return false;
  const before = sel.$from.nodeBefore;
  if (!before || before.type !== N.xref || !before.attrs.panels) return false;
  if (dispatch) {
    const at = sel.from - 1;
    const parts = writtenOut(before);
    const last = parts.pop();
    // (a join left at the end, "Fig. 2b,", isn't the reference's any more, nor in the bold it gave)
    const text = last.isText ? last.text.slice(0, -1) : "";
    const join = /[\s,–—&-]*(?:\band\s*|\bto\s*)?$/.exec(text)[0];
    if (text.length > join.length) parts.push(last.cut(0, text.length - join.length));
    if (join) parts.push(schema.text(join, before.marks));
    const tr = state.tr.replaceWith(at, sel.from, parts);
    tr.setSelection(TextSelection.create(tr.doc, at + parts.reduce((n, p) => n + p.nodeSize, 0)));
    tr.setStoredMarks(before.marks);
    tr.setMeta(WRITTEN_META, { at, size: tr.selection.from - at });
    dispatch(tr.scrollIntoView());
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// 4. Changing a reference's letters (the cross-reference dialog): typed "b,c", "B–D", "a(ii)" or ""
// (none), written in the journal's way (figrefs.js, as if typed after it). The transaction, or null
// when the letters don't read as panels
export function setPanels(state, pos, typed, ctx) {
  const node = state.doc.nodeAt(pos);
  if (!node || node.type !== N.xref) return null;
  const text = String(typed || "").trim().replace(/\s*[-–—]\s*/g, "–");
  if (text && !panelTerms(text).length) return null;
  const tr = state.tr;
  const head = writtenOut(node)[0];
  const marks = node.attrs.panelBold ? schema.marks.strong.create().addToSet(node.marks) : node.marks;
  tr.replaceWith(pos, pos + node.nodeSize, text ? [head, schema.text(text, marks)] : [head]);
  if (text) {
    // (put in the journal's way: the reference alone converted, its steps added to this one)
    const end = pos + 1 + text.length;
    const res = convert(EditorState.create({ schema, doc: tr.doc }), ctx, pos, end);
    if (res) for (const step of res.tr.steps) tr.step(step);
  }
  return tr;
}

// ---------------------------------------------------------------------------------------------
// 5. References to panels their figure doesn't have, where its panels are known (its labels read
// from mosaic, a PDF or the picture: panels.js): [{pos, text: "Fig. 2k", figure id, missing: ["k"],
// has: "a–h"}]
export function missingPanels(doc, nums) {
  const figs = new Map();
  doc.descendants((n) => {
    if (n.type === N.figure && n.attrs.id) figs.set(n.attrs.id, n);
    return !n.isTextblock || n.type === N.figcaption;
  });
  const out = [];
  doc.descendants((n, pos) => {
    if (n.type !== N.xref || !n.attrs.panels || !isFigure(n.attrs.target)) return true;
    const fig = figs.get(n.attrs.target);
    const keys = fig ? figurePanels(fig) : null;
    if (!keys || !keys.length) return true;
    const letters = new Set(keys.map((k) => splitKey(k).panel));
    const missing = [];
    for (const p of refPanels(n)) {
      const k = splitKey(p);
      if (!letters.has(k.panel)) { missing.push(p); continue; }
      // (a sub-panel, where the figure's labels name that panel's sub-panels)
      const core = (x) => String(x || "").replace(/^\((.*)\)$/, "$1");
      const subs = keys.map(splitKey).filter((x) => x.panel === k.panel && x.sub);
      if (k.sub && subs.length && !subs.some((x) => core(x.sub) === core(k.sub))) missing.push(p);
    }
    if (missing.length) out.push({ pos, id: n.attrs.target, text: refText(n, nums), missing: [...new Set(missing)], has: describeKeys(keys) });
    return true;
  });
  return out;
}

// A figure's panels in words: "a–h", "a–c, e", "a, b(i), b(ii)"
export function describeKeys(keys) {
  const plain = keys.every((k) => !splitKey(k).sub);
  if (!plain) return keys.join(", ");
  const codes = [...new Set(keys.map((k) => splitKey(k).panel.charCodeAt(0)))].sort((a, b) => a - b);
  const runs = [];
  for (const c of codes) {
    const last = runs[runs.length - 1];
    if (last && c === last[1] + 1) last[1] = c; else runs.push([c, c]);
  }
  const ch = (c) => String.fromCharCode(c);
  return runs.map(([a, b]) => (a === b ? ch(a) : b === a + 1 ? `${ch(a)}, ${ch(b)}` : `${ch(a)}–${ch(b)}`)).join(", ");
}
