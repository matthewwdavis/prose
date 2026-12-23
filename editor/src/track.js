// Track Changes: the suggest-changes library records insertions and deletions; this adds who made
// each one and when, and finds, accepts and rejects them (settle.js).

import { Plugin } from "prosemirror-state";
import { TextSelection } from "prosemirror-state";
import { closeHistory } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { settle, acceptAll, rejectAll, acceptChange, rejectChange } from "./settle.js";

const KINDS = ["insertion", "deletion"];

// 1. Who and when: suggestion marks added without an author get the current user and time
export function authorPlugin(getAuthor) {
  return new Plugin({
    appendTransaction(trs, oldState, state) {
      if (!trs.some((t) => t.docChanged || t.steps.length)) return null;
      // (⌘Z and ⇧⌘Z bring back marks as they were, names and all, and nothing may be added after them: the history
      // would count it with what's undone, and miss it when others' changes come in. As in anchors.js)
      if (trs.some((t) => t.getMeta("history$"))) return null;
      // The parts of the document these transactions touched
      let ranges = [];
      for (const tr of trs) {
        ranges = ranges.map(([f, t]) => [tr.mapping.map(f, -1), tr.mapping.map(t, 1)]);
        tr.steps.forEach((step, i) => {
          const after = tr.mapping.slice(i + 1);
          step.getMap().forEach((oS, oE, nS, nE) => ranges.push([after.map(nS, -1), after.map(nE, 1)]));
          if (step.from !== undefined && step.to !== undefined) ranges.push([after.map(step.from, -1), after.map(step.to, 1)]);
          if (step.pos !== undefined) ranges.push([after.map(step.pos, -1), after.map(step.pos + 1, 1)]);
        });
      }
      const size = state.doc.content.size;
      const author = getAuthor() || "Unknown author";
      const date = new Date().toISOString();
      let tr = null;
      for (const [f, t] of ranges) {
        const from = Math.max(0, Math.min(f, t)), to = Math.min(size, Math.max(f, t));
        if (to <= from) continue;
        state.doc.nodesBetween(from, to, (node, pos) => {
          for (const mark of node.marks) {
            if (!KINDS.includes(mark.type.name) || mark.attrs.author) continue;
            const fixed = mark.type.create({ ...mark.attrs, author, date });
            tr = tr || state.tr;
            if (node.isInline) {
              tr.removeMark(pos, pos + node.nodeSize, mark).addMark(pos, pos + node.nodeSize, fixed);
            } else {
              tr.removeNodeMark(pos, mark).addNodeMark(pos, fixed);
            }
          }
          return true;
        });
      }
      return tr;
    },
  });
}

// 2. Finding suggestions
export function listSuggestions(doc) {
  const byId = new Map();
  doc.descendants((node, pos) => {
    for (const mark of node.marks) {
      if (!KINDS.includes(mark.type.name)) continue;
      const id = mark.attrs.id;
      const s = byId.get(id) || { id, kind: mark.type.name, author: mark.attrs.author, date: mark.attrs.date, from: pos, to: pos, text: "" };
      s.from = Math.min(s.from, pos);
      s.to = Math.max(s.to, pos + node.nodeSize);
      if (node.isText) s.text += node.text;
      byId.set(id, s);
    }
    return true;
  });
  return [...byId.values()].sort((a, b) => a.from - b.from);
}

export function suggestionAt(state) {
  const { from, to } = state.selection;
  const all = listSuggestions(state.doc);
  return all.find((s) => from <= s.to && to >= s.from) || null;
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
  return s ? acceptChange(s.id)(state, dispatch) : false;
}

export function rejectAt(state, dispatch) {
  const s = suggestionAt(state);
  return s ? rejectChange(s.id)(state, dispatch) : false;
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
    // (a block's change of kind carries no name: it goes with that person's change it was made with)
    const theirs = (m) => ids.has(m.attrs.id) && (!KINDS.includes(m.type.name) || (m.attrs.author || "Unknown author") === name);
    dispatch(closeHistory(settle(state.tr, accept, theirs)).setMeta(suggestChangesKey, { skip: true }));   // (its own Undo)
    return true;
  };
}

export const acceptAllBy = (name) => byReviewer(name, true);
export const rejectAllBy = (name) => byReviewer(name, false);
