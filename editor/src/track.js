// Track Changes: who made each change and when; the changes found, accepted and rejected (settle.js).
// What's recorded, with its name on it already, is trackrecord.js's.

import { Plugin } from "prosemirror-state";
import { TextSelection } from "prosemirror-state";
import { closeHistory } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { settle, acceptAll, rejectAll, acceptChange, rejectChange } from "./settle.js";
import { authorKey, NOBODY_NAMED } from "./changeids.js";
import { notOurs } from "./turns.js";

const KINDS = ["insertion", "deletion"];

// 1. Who's writing: the name trackrecord.js puts on each change as it makes it. A change that came some other
// way with no name on it (pasted from elsewhere, with Track Changes off) gets the current user and time.
// Nothing is added after a change that came from someone else, who has named their own, nor after ⌘Z and
// ⇧⌘Z: the history would count it with what's undone, and miss it when others' changes come in. And a change
// from before that has no name isn't yours for being beside what you typed
export function authorPlugin(getAuthor) {
  return new Plugin({
    key: authorKey,
    author: getAuthor,
    appendTransaction(trs, oldState, state) {
      if (!trs.some((t) => t.docChanged) || notOurs(trs)) return null;
      const nameless = (doc, from, to) => {
        const out = [];
        doc.nodesBetween(from, to, (node, pos) => { for (const mark of node.marks) if (KINDS.includes(mark.type.name) && !mark.attrs.author) out.push({ node, pos, mark }); return true; });
        return out;
      };
      const found = [];
      let ranges = [];
      for (const tr of trs) for (const step of tr.steps) {
        const map = step.getMap();
        ranges = ranges.map(([f, t]) => [map.map(f, -1), map.map(t, 1)]);
        map.forEach((oS, oE, nS, nE) => ranges.push([nS, nE]));
        if (step.from !== undefined && step.to !== undefined && !map.ranges.length) ranges.push([step.from, step.to]);
        if (step.pos !== undefined) ranges.push([step.pos, step.pos + 1]);
      }
      const size = state.doc.content.size;
      for (const [f, t] of ranges) { const to = Math.min(size, t); if (to > f) found.push(...nameless(state.doc, Math.max(0, f), to)); }
      if (!found.length) return null;
      const before = new Set(nameless(oldState.doc, 0, oldState.doc.content.size).map(({ mark }) => `${mark.type.name} ${mark.attrs.id}`));
      const author = getAuthor() || NOBODY_NAMED, date = new Date().toISOString(), tr = state.tr;
      for (const { node, pos, mark } of found) {
        if (before.has(`${mark.type.name} ${mark.attrs.id}`)) continue;
        const named = mark.type.create({ ...mark.attrs, author, date });
        if (node.isInline) tr.addMark(pos, pos + node.nodeSize, named); else tr.addNodeMark(pos, named);
      }
      return tr.steps.length ? tr.setMeta(suggestChangesKey, { skip: true }) : null;
    },
  });
}

// 2. Finding suggestions
export function listSuggestions(doc) {
  const byId = new Map();
  doc.descendants((node, pos) => {
    for (const mark of node.marks) {
      if (!KINDS.includes(mark.type.name)) continue;
      const id = mark.attrs.id, key = `${id} ${mark.attrs.author || ""}`;   // (two people's are two, whatever their numbers)
      const s = byId.get(key) || { id, kind: mark.type.name, author: mark.attrs.author, date: mark.attrs.date, from: pos, to: pos, text: "" };
      s.from = Math.min(s.from, pos);
      s.to = Math.max(s.to, pos + node.nodeSize);
      if (node.isText) s.text += node.text;
      byId.set(key, s);
    }
    return true;
  });
  return [...byId.values()].sort((a, b) => a.from - b.from);
}

// (someone's new words that someone else has crossed out: the crossing out, which is what's seen of them)
export function suggestionAt(state) {
  const { from, to } = state.selection;
  const at = listSuggestions(state.doc).filter((s) => from <= s.to && to >= s.from);
  const over = (s) => s.kind === "insertion" && at.find((d) => d.kind === "deletion" && d.from <= Math.max(from, s.from) && d.to >= Math.min(to, s.to) && struckThrough(state.doc, s, d));
  return at.length ? over(at[0]) || at[0] : null;
}
function struckThrough(doc, ins, del) {
  const has = (n, kind, s) => n.marks.some((m) => m.type.name === kind && m.attrs.id === s.id && m.attrs.author === s.author);
  let both = false;
  doc.descendants((n) => { if (has(n, "insertion", ins) && has(n, "deletion", del)) both = true; return !both; });
  return both;
}

export function goToSuggestion(dir) {
  return (state, dispatch) => {
    const all = listSuggestions(state.doc);
    if (!all.length) return false;
    const { from, to } = state.selection;
    const next = dir > 0 ? all.find((s) => s.from > to - (from === to ? 0 : 1) && s.from !== from) || all[0]
      : [...all].reverse().find((s) => s.to < from) || all[all.length - 1];
    if (dispatch) dispatch(state.tr.setSelection(TextSelection.create(state.doc, next.from, next.to)).scrollIntoView());
    return true;
  };
}

// 3. Accepting and rejecting
export function acceptAt(state, dispatch) {
  const s = suggestionAt(state);
  return s ? acceptChange(s.id, s.author || undefined)(state, dispatch) : false;
}

export function rejectAt(state, dispatch) {
  const s = suggestionAt(state);
  return s ? rejectChange(s.id, s.author || undefined)(state, dispatch) : false;
}

export { acceptAll, rejectAll };

// 4. By reviewer: who made changes (and how many), and all of one person's accepted or rejected in
// one change (one Undo), not itself recorded as a change
export function reviewers(doc) {
  const out = new Map();
  for (const s of listSuggestions(doc)) {
    const name = s.author || "Unknown author";
    const r = out.get(name) || { name, insertions: 0, deletions: 0 };
    if (s.kind === "insertion") r.insertions++; else r.deletions++;
    out.set(name, r);
  }
  return [...out.values()];
}

function byReviewer(name, accept) {
  return (state, dispatch) => {
    const ids = new Set(listSuggestions(state.doc).filter((s) => (s.author || "Unknown author") === name).map((s) => s.id));
    if (!ids.size) return false;
    if (!dispatch) return true;
    const theirs = (m) => (m.attrs.author ? m.attrs.author === name : ids.has(m.attrs.id) && (!KINDS.includes(m.type.name) || name === "Unknown author"));
    dispatch(closeHistory(settle(state.tr, accept, theirs)).setMeta(suggestChangesKey, { skip: true }));   // (its own Undo)
    return true;
  };
}

export const acceptAllBy = (name) => byReviewer(name, true);
export const rejectAllBy = (name) => byReviewer(name, false);
