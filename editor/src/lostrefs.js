// Cross-references whose figure or table is gone: a Word file's placeholder figure deleted and the
// real figure put in as a new one, or a figure deleted by mistake. Each reference points at one
// item (its id), so they'd show ??. Three things keep them right:
// 1. numbering.js remembers the number each item last had (and pandoc.js keeps it with the
//    document): a reference whose item is gone stands for the item put in its place, which has
//    that number now (not one that renumbered into it: ?? till then)
// 2. Check for Submission lists the references to each item that's gone, and Point Them… (the
//    dialog in app.js) points them at the figure or table chosen
// 3. Deleting a figure or table that's referenced asks first (figureGuardPlugin), with Replace
//    Picture offered, which keeps the figure and so its references
// 4. On open, the lost groups prose can settle are pointed for good: by the number remembered, or
//    (none remembered) at the item whose place in the text and legend clearly fit (inferLost). One
//    deleted while prose had it open stands only for a figure put in after the deletion (numbering.js
//    standingTarget): until one is, its references show ?? and stay lost, across a save and reopen too

import { Plugin, PluginKey } from "prosemirror-state";
import { closeHistory } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { computeNumbers, idKind, numberOf, standingTarget, xrefLabel, deletionKnown, isLeftOut } from "./numbering.js";
import { Fragment } from "prosemirror-model";
import { blockText, panelGroup, linkPass, planBare, writtenOut } from "./figrefs.js";

const N = schema.nodes;
// (the items a reference can lose: figures, tables and equations, the supplement's too)
const ITEM_TYPES = new Set(["figure", "table_figure", "math_display"]);
const LOSABLE = new Set(["fig", "tbl", "eq", "sfig", "stbl", "seq"]);

// Every item that can be referenced, in order: [{id, kind, pos, node}]
export function itemsIn(doc) {
  const out = [];
  doc.descendants((n, pos) => {
    // (one left out, leaveout.js, is as good as gone: its references show ??)
    if (ITEM_TYPES.has(n.type.name) && n.attrs.id && !n.marks.some((m) => m.type.name === "deletion" || m.type.name === "leftout")) {
      out.push({ id: n.attrs.id, kind: idKind(n.attrs.id), pos, node: n });
    }
    return true;
  });
  return out;
}

// The sentence up to a position: what the reference there is in, for choosing
function contextAt(doc, pos, label) {
  const $p = doc.resolve(pos);
  const before = $p.parent.textBetween(0, $p.parentOffset, " ", " ");
  const s = before.replace(/\s+/g, " ");
  return `${s.length > 90 ? "…" + s.slice(-90).replace(/^\S*\s/, "") : s}${label}`;
}

// The references whose item is gone, one group per item, in the order they're first met: {target,
// kind, count, pos (the first), positions, context, standing (the item they stand for now, by the
// number they had, or null), shows (what they show: "Fig. 1", or "??"), deleted (prose saw it deleted)}
export function lostReferences(doc, nums) {
  const groups = new Map();
  doc.descendants((n, pos) => {
    if (n.type !== N.xref) return true;
    const t = n.attrs.target, kind = idKind(t);
    if (!LOSABLE.has(kind) || numberOf(t, nums)) return true;
    let g = groups.get(t);
    if (!g) {
      const standing = standingTarget(t, nums);
      const shows = standing ? xrefLabel(standing, nums, "label") : "??";
      g = { target: t, kind, count: 0, pos, positions: [], context: contextAt(doc, pos, shows), standing, shows, deleted: deletionKnown(t) };
      groups.set(t, g);
    }
    g.count++;
    g.positions.push(pos);
    return true;
  });
  return [...groups.values()];
}

// ---------------------------------------------------------------------------------------------
// Which item a lost group most likely was, when no number was remembered (a document from before
// prose kept them: a real draft, whose Word placeholders were deleted). Two clues, scored for each
// item of its kind:
// 1. Where its references sit among the references that work: figures are cited in order and in
//    runs, so a reference between two to Fig. 1 is Fig. 1's, and one between Fig. 1's and Fig. 3's
//    is likely Fig. 2's when nothing else refers to Fig. 2
// 2. The panel letters the lost references use (1f–h): a figure whose legend has them all fits; one
//    whose legend lacks some fits less (a legend whose panels can't be read says nothing)

// The panel letters a legend names: "a, Timeline…", "(B) Trees…", "c. Leaves…", "d | …"
const LEGEND_PANEL = /(?<![\p{L}\p{N}])(?:\(([a-zA-Z])\)|([a-zA-Z])(?=,|\.(?![\p{L}\p{N}])|:|\s?\|))/gu;
export function legendPanels(node) {
  const out = new Set();
  const text = node.textContent;
  for (const m of text.matchAll(LEGEND_PANEL)) out.add((m[1] || m[2]).toLowerCase());
  // (live panel labels, panels.js: their letters, "a" or "a-c")
  node.descendants((n) => {
    if (n.type.name !== "panel_label") return true;
    const t = String(n.attrs.letters || "");
    const r = /^([a-z])-([a-z])$/.exec(t);
    if (r) for (let c = r[1].charCodeAt(0); c <= r[2].charCodeAt(0); c++) out.add(String.fromCharCode(c));
    else for (const x of t.split(",")) if (/^[a-z]$/.test(x)) out.add(x);
    return false;
  });
  return out.size >= 2 ? out : null;   // (fewer: not read as panels)
}

// The panel letters written straight after a cross-reference at pos (1f–h: f, g, h)
export function lettersAfter(doc, pos) {
  const $p = doc.resolve(pos);
  // (a reference's own letters, figrefs.js section 6: read as written out after it)
  const node = doc.nodeAt(pos);
  const own = node && node.type === N.xref && node.attrs.panels;
  const block = own ? $p.parent.copy(Fragment.fromArray([...$p.parent.content.content.slice(0, $p.index()), ...writtenOut(node), ...$p.parent.content.content.slice($p.index() + 1)])) : $p.parent;
  const s = blockText(block);
  const g = panelGroup(s, $p.parentOffset + 1);
  const out = new Set();
  if (!g) return out;
  for (const t of g.terms) {
    const a = t.a.toLowerCase().charCodeAt(0), b = (t.b || t.a).toLowerCase().charCodeAt(0);
    for (let c = Math.min(a, b); c <= Math.max(a, b) && c - a < 26; c++) out.add(String.fromCharCode(c));
  }
  return out;
}

// The references that work, in order: [{pos, kind, idx (the item's place among its kind's)}]
function workingRefs(doc, nums, index) {
  const out = [];
  doc.descendants((n, pos) => {
    if (n.type !== N.xref) return true;
    const t = standingTarget(n.attrs.target, nums);
    if (t && index.has(t)) out.push({ pos, kind: idKind(t), idx: index.get(t) });
    return true;
  });
  return out;
}

// Each item of a lost group's kind with its score, best first: [{id, score}]. taken: items earlier
// groups were given, which a tie passes over (so two groups don't both start on the first figure)
export function scoreItems(doc, nums, g, { items = itemsIn(doc), refs = null, taken = new Set() } = {}) {
  const mine = items.filter((it) => it.kind === g.kind);
  if (!mine.length) return [];
  const index = new Map(mine.map((it, i) => [it.id, i]));
  refs = (refs || workingRefs(doc, nums, new Map(items.map((it) => [it.id, items.filter((x) => x.kind === it.kind).indexOf(it)])))).filter((r) => r.kind === g.kind);
  const cited = new Set(refs.map((r) => r.idx));
  const letters = new Set();
  if (/fig$/.test(g.kind)) for (const p of g.positions) for (const l of lettersAfter(doc, p)) letters.add(l);
  const scored = mine.map((it, n) => {
    let sum = 0;
    for (const p of g.positions) {
      let b = null, a = null;
      for (const r of refs) { if (r.pos < p) b = r; else if (r.pos > p) { a = r; break; } }
      const inside = (!b || b.idx <= n) && (!a || n <= a.idx);
      sum += inside ? 1 : -1;
      if (b && b.idx === n) sum++;
      if (a && a.idx === n) sum++;
      // (in the gap between two others' references, and cited nowhere else: as good as both neighbours)
      if (inside && !cited.has(n) && (!b || b.idx < n) && (!a || n < a.idx)) sum += 2;
    }
    let score = sum / (3 * g.positions.length);
    const panels = letters.size ? legendPanels(it.node) : null;
    if (panels) {
      const missing = [...letters].filter((l) => !panels.has(l)).length;
      score += missing ? -0.5 * (missing / letters.size) : 0.5;
    }
    return { id: it.id, score, n };
  });
  return scored.sort((x, y) => y.score - x.score || (taken.has(x.id) - taken.has(y.id)) || x.n - y.n).map(({ id, score }) => ({ id, score }));
}

// One item clearly the best: well placed, and well ahead of the next
const CLEAR = 0.5, AHEAD = 0.25;
const clearWinner = (scores) => (scores.length && scores[0].score >= CLEAR && (scores.length === 1 || scores[0].score - scores[1].score >= AHEAD) ? scores[0].id : null);

// What each lost group is offered: the items of its kind, each with its label and the start of its
// legend, and the one it starts on: the item its references stand for now (the number they had),
// else the best scored (scoreItems), else nothing chosen
export function repointChoices(doc, nums, groups) {
  const items = itemsIn(doc);
  const taken = new Set();
  return groups.map((g) => {
    const options = items.filter((it) => it.kind === g.kind).map((it) => ({
      id: it.id, label: xrefLabel(it.id, nums, "label"), legend: it.node.textContent.replace(/\s+/g, " ").trim().slice(0, 70) }));
    let pick = g.standing;
    if (!pick) {
      const best = scoreItems(doc, nums, g, { items, taken })[0];
      pick = best && best.score > 0 ? best.id : null;
    }
    if (pick) taken.add(pick);
    return { ...g, options, pick: pick || "" };
  });
}

// The lost groups prose can settle itself (on open): those with a remembered number pointed at the
// item that has it now, for good; the others at the item that clearly fits best, if one does (else
// they stay ??, and Point Them… starts on the best guess). {choices: {lost: id}, settled: [{target,
// to, count, remembered}]}
export function inferLost(doc, nums) {
  const groups = lostReferences(doc, nums);
  const choices = {}, settled = [];
  if (!groups.length) return { choices, settled };
  const items = itemsIn(doc);
  for (const g of groups) {
    // (deleted while prose had the document open: its standing is a figure put in after it, never
    // one that was there and took its number as the rest renumbered; no guess: lost till then)
    if (deletionKnown(g.target) && !g.standing) continue;
    // (one left out is still there: its references wait for it to be put back in, leaveout.js)
    if (isLeftOut(g.target, nums)) continue;
    const to = g.standing || clearWinner(scoreItems(doc, nums, g, { items }));
    if (!to) continue;
    choices[g.target] = to;
    settled.push({ target: g.target, to, count: g.count, remembered: !!g.standing });
  }
  return { choices, settled };
}

// The references to each lost item pointed at the item chosen ({lost target: new id}; "" leaves
// them), on a transaction
export function repointIn(tr, choices) {
  tr.doc.descendants((n, pos) => {
    if (n.type === N.xref && choices[n.attrs.target]) tr.setNodeMarkup(pos, null, { ...n.attrs, target: choices[n.attrs.target] }, n.marks);
    return true;
  });
  return tr;
}

// The same as one transaction, so one Undo. null if nothing changes
export function repoint(state, choices) {
  const tr = repointIn(state.tr, choices);
  return tr.docChanged ? tr : null;
}

// References to items that are going (a pasted picture that couldn't be had): written as the text
// they show now, so nothing is left pointing nowhere. nums: as the document was
export function unlinkRefs(tr, ids, nums) {
  const gone = new Set(ids);
  const spots = [];
  tr.doc.descendants((n, pos) => { if (n.type === N.xref && gone.has(n.attrs.target)) spots.push({ n, pos }); return true; });
  // (with a figure reference's own letters, as they read: figrefs.js section 6)
  for (const { n, pos } of spots.reverse()) {
    tr.replaceWith(pos, pos + 1, [schema.text(xrefLabel(n.attrs.target, nums, n.attrs.form), n.marks), ...writtenOut(n).slice(1).map((x) => (x.isText ? x : schema.text(xrefLabel(n.attrs.target, nums, "number"), n.marks)))]);
  }
  return tr;
}

// ---------------------------------------------------------------------------------------------
// Opening a document: every mention of a placed figure linked (figrefs.js linkPass), the lost groups
// prose can settle pointed (inferLost), and a figure named without its number ("Fig. c, g") linked
// when the references either side of it in its paragraph are the same figure's. One transaction (one
// Undo): {tr, linked, settled, bare}, or null when there's nothing to do
export function tidyReferences(state, ctx, { infer = true } = {}) {
  const lp = linkPass(state, ctx);
  const tr = lp ? lp.tr : state.tr;
  const out = { linked: lp ? lp.linked : 0, settled: [], bare: 0 };
  if (infer) {
    const inf = inferLost(tr.doc, computeNumbers(tr.doc));
    if (inf.settled.length) { repointIn(tr, inf.choices); out.settled = inf.settled; }
    const nums = computeNumbers(tr.doc);
    const ops = planBare(tr.doc, ctx, (block, pos, start, end, letters) => sameFigureAround(block, pos, start, end, letters, nums, tr.doc));
    // (positions in tr.doc as it is now: put in from the end back, not mapped through tr's earlier steps)
    for (const o of ops.sort((a, b) => b.from - a.from)) tr.replaceWith(o.from, o.to, Fragment.fromArray(o.nodes));
    out.bare = ops.length;
  }
  if (!tr.docChanged) return null;
  closeHistory(tr);
  tr.setMeta(suggestChangesKey, { skip: true });
  return { tr, ...out };
}

// The figure a numberless mention in a block stands for: the references nearest before and after it
// in the same block are to one figure (whose legend, where it can be read, has the letters)
function sameFigureAround(block, pos, start, end, letters, nums, doc) {
  let before = null, after = null;
  block.forEach((c, off) => {
    if (c.type !== N.xref || idKind(c.attrs.target) !== "fig") return;
    const t = standingTarget(c.attrs.target, nums);
    if (!t) return;
    if (off < start) before = t;
    else if (off >= end && after === null) after = t;
  });
  if (!before || before !== after) return null;
  let fig = null;
  doc.descendants((n) => { if (!fig && n.type === N.figure && n.attrs.id === before) fig = n; return !fig; });
  const panels = fig ? legendPanels(fig) : null;
  if (panels && [...letters].some((l) => !panels.has(l))) return null;
  return before;
}

// "14 figure mentions linked to their figures; 5 references to a deleted figure pointed at Fig. 1"
export function describeTidy(res, nums) {
  const parts = [];
  const n = res.linked + res.bare;
  if (n) parts.push(`${n} figure mention${n === 1 ? "" : "s"} linked to ${n === 1 ? "its figure" : "their figures"}`);
  const to = new Map();
  for (const s of res.settled) to.set(s.to, (to.get(s.to) || 0) + s.count);
  if (to.size) {
    const count = [...to.values()].reduce((a, b) => a + b, 0);
    const names = [...to.keys()].map((id) => xrefLabel(id, nums, "label"));
    const kinds = new Set([...to.keys()].map((id) => idKind(id).replace(/^s/, "")));
    const what = kinds.size === 1 ? { fig: "figures", tbl: "tables", eq: "equations" }[[...kinds][0]] || "items" : "items";
    parts.push(`${count} reference${count === 1 ? "" : "s"} to deleted ${what} pointed at ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]}`);
  }
  return parts.join("; ");
}

// Figures and tables a change would delete while the text still refers to them: [{id, kind, pos
// (in the document before), count}]. Cheap when nothing that holds one is deleted (typing)
export function referencedItemsRemoved(tr) {
  const hit = [];
  tr.steps.forEach((step, i) => {
    const doc = tr.docs[i];
    step.getMap().forEach((from, to) => {
      if (to > from) doc.nodesBetween(from, to, (n) => {
        if ((n.type === N.figure || n.type === N.table_figure) && n.attrs.id) hit.push(n.attrs.id);
        return n.isBlock;
      });
    });
  });
  if (!hit.length) return [];
  const after = new Set(), counts = new Map();
  tr.doc.descendants((n) => {
    if ((n.type === N.figure || n.type === N.table_figure) && n.attrs.id) after.add(n.attrs.id);
    // (the Supplementary Information moved to a file of its own: its items are there, numbered still)
    if (n.type === N.supplement_link) for (const it of n.attrs.items || []) if (it && it.id) after.add(it.id);
    if (n.type === N.xref) counts.set(n.attrs.target, (counts.get(n.attrs.target) || 0) + 1);
    return true;
  });
  const out = [];
  for (const id of new Set(hit)) {
    if (after.has(id) || !counts.get(id)) continue;
    let pos = null;
    tr.before.descendants((n, p) => { if (pos === null && n.attrs && n.attrs.id === id) pos = p; return pos === null; });
    out.push({ id, kind: idKind(id), pos, count: counts.get(id) });
  }
  return out;
}

// Asks before a figure or table that's referenced is deleted: the change is held back and
// confirm(tr, gone) called; the app dispatches it again with ALLOW to go ahead. Undo and Redo,
// changes the app makes itself (not added to the history), and appended ones go through
export const guardKey = new PluginKey("figureGuard");
export const ALLOW = "allow";

export function figureGuardPlugin({ on = () => true, confirm }) {
  return new Plugin({
    key: guardKey,
    filterTransaction(tr) {
      if (!tr.docChanged || !on() || tr.getMeta(guardKey) === ALLOW || tr.getMeta("appendedTransaction")
        || tr.getMeta("history$") || tr.getMeta("addToHistory") === false) return true;
      const gone = referencedItemsRemoved(tr);
      if (!gone.length) return true;
      setTimeout(() => confirm(tr, gone), 0);
      return false;
    },
  });
}
