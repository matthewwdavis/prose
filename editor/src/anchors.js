// Comment anchors: a comment keeps its place when the words it's on change (comments.js draws the
// cards). Browser-free: the tests import it.
//
// - Typing (or pasting) over all of a comment's words, with a few words either side or none, moves
//   the comment onto the new words, with a note of what it was on (the mark's `was`: "was: …" on
//   its card). Typing on straight after goes into it too. Backspace straight after puts the comment
//   back (undoMove); ⌘Z takes the edit and the move back together (they are one step).
// - With Track Changes on, the old words stay as a tracked deletion still holding the comment (not
//   highlighted: the card is on the new words), so accepting the change keeps it on the new words
//   and rejecting it leaves it on the old words, the note gone.
// - Words deleted any other way leave the comment detached: kept (with its thread), at the place
//   the words were, shown as a card of its own until it's attached to other words or deleted.
//   Cutting and pasting the words carries the comment with them (the clipboard keeps it).
// - A comment only partly covered by what's typed over keeps the words it has left.
//
// All of it is steps of the document (commentsteps.js), or worked out from the steps alone, so another
// copy of the document given the same steps has every comment in the same place.

import { Plugin, PluginKey, Selection } from "prosemirror-state";
import { Mapping } from "prosemirror-transform";
import { closeHistory } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { straightAfter, theirs } from "./turns.js";
import { CommentStep, piecesOf } from "./commentsteps.js";
import { threadsOf } from "./threads.js";

export const anchorsKey = new PluginKey("commentAnchors");

// "A few words": what's typed over beside a comment's words, at most this many characters (or as
// many as the comment's own words, for a long one), in the same paragraph
export const EXTRA = 40;

const struck = (node) => node.marks.some((m) => m.type.name === "deletion");
const isComment = (m) => m.type === schema.marks.comment;
const inlineText = (node) => (node.isText ? node.text : node.isLeaf ? (node.textContent || " ") : "");

// 1. Every comment's words: id -> {from, to (where its card goes), text, was, live: {from, to} |
// null (words not struck out), held: {from, to} | null (struck out by Track Changes), liveText,
// heldText, moved (typed over with Track Changes on: its old words held, not highlighted)}
export function commentSpans(doc) {
  const out = new Map();
  doc.descendants((node, pos) => {
    if (!node.isInline) return true;
    for (const m of node.marks) {
      if (!isComment(m)) continue;
      let s = out.get(m.attrs.id);
      if (!s) out.set(m.attrs.id, s = { live: null, held: null, liveText: "", heldText: "", was: null });
      const k = struck(node) ? "held" : "live";
      const r = s[k];
      if (!r) s[k] = { from: pos, to: pos + node.nodeSize };
      else r.to = Math.max(r.to, pos + node.nodeSize);
      s[`${k}Text`] += inlineText(node);
      if (k === "live" && m.attrs.was) s.was = m.attrs.was;
    }
    return true;
  });
  for (const s of out.values()) {
    s.moved = !!(s.live && s.held && s.was);
    const a = s.moved || !s.held ? s.live : !s.live ? s.held : { from: Math.min(s.live.from, s.held.from), to: Math.max(s.live.to, s.held.to) };
    s.from = a.from;
    s.to = a.to;
    s.text = s.live ? s.liveText : s.heldText;
  }
  return out;
}

// 2. Detached comments: id -> {pos, text (the words that were deleted), was (what those had replaced)}
export function detachedOf(state) {
  const st = anchorsKey.getState(state);
  return st ? st.detached : new Map();
}
// The same as everyone has them, without what your own changes not yet sent did (writing together)
export function detachedAgreed(state) { const { trail, detached } = anchorsKey.getState(state); return trail.length ? trail[0] : detached; }

// A place in a paragraph near pos (a detached comment's card and Word comment go there)
function textPos(doc, pos) {
  pos = Math.max(0, Math.min(pos, doc.content.size));
  const $p = doc.resolve(pos);
  if ($p.parent.inlineContent) return pos;
  const near = Selection.findFrom($p, -1, true) || Selection.findFrom($p, 1, true);
  return near ? near.from : pos;
}

// Where a detached comment is, as saved: its position and the words either side, to find it again
// if the text was edited outside prose
export function locate(doc, pos) {
  pos = textPos(doc, pos);
  const $p = doc.resolve(pos);
  const text = $p.parent.textBetween(0, $p.parent.content.size, "", "￼");
  const at = $p.parentOffset;
  return { pos, before: text.slice(Math.max(0, at - 30), at), after: text.slice(at, at + 30) };
}

export function relocate(doc, loc) {
  if (!loc) return textPos(doc, 0);
  const fits = (pos) => {
    if (pos == null || pos < 0 || pos > doc.content.size) return false;
    const got = locate(doc, pos);
    return got.pos === pos && got.before === (loc.before || "") && got.after === (loc.after || "");
  };
  if (fits(loc.pos)) return loc.pos;
  // (not where it was: the words either side found again, in a paragraph)
  let found = null;
  const want = `${loc.before || ""}${loc.after || ""}`;
  if (want) {
    doc.descendants((node, pos) => {
      if (found != null) return false;
      if (!node.inlineContent) return true;
      const text = node.textBetween(0, node.content.size, "", "￼");
      const i = text.indexOf(want);
      if (i >= 0) found = pos + 1 + i + (loc.before || "").length;
      return false;
    });
  }
  return found != null ? found : textPos(doc, Math.min(loc.pos || 0, doc.content.size));
}

// 3. What the transactions did
// The comments whose words a step removed or struck out (Track Changes)
function touched(trs) {
  const ids = new Set();
  for (const tr of trs) {
    tr.steps.forEach((step, i) => {
      const doc = tr.docs[i];
      const ranges = [];
      if (step.jsonID === "addMark" && step.mark.type.name === "deletion") ranges.push([step.from, step.to]);
      else if (step.from !== undefined && step.to !== undefined && step.to > step.from && (step.jsonID === "replace" || step.jsonID === "replaceAround")) {
        if (step.jsonID === "replaceAround") { ranges.push([step.from, step.gapFrom], [step.gapTo, step.to]); } else ranges.push([step.from, step.to]);
      }
      for (const [f, t] of ranges) {
        if (t <= f) continue;
        doc.nodesBetween(f, t, (node) => {
          for (const m of node.marks) if (isComment(m)) ids.add(m.attrs.id);
          return true;
        });
      }
    });
  }
  return ids;
}

// What the transactions put in, in the new document's positions
function insertedRanges(trs) {
  let ranges = [];
  for (const tr of trs) {
    for (const map of tr.mapping.maps) {
      ranges = ranges.map(([f, t]) => [map.map(f, 1), map.map(t, -1)]).filter(([f, t]) => t > f);
      map.forEach((oS, oE, nS, nE) => { if (nE > nS) ranges.push([nS, nE]); });
    }
  }
  return ranges;
}

// The words put in between from and to (not struck out), as ranges; null if there are none
function replacement(doc, inserted, from, to) {
  const pieces = [];
  let text = "";
  for (const [f0, t0] of inserted) {
    const f = Math.max(f0, from), t = Math.min(t0, to);
    if (t <= f) continue;
    doc.nodesBetween(f, t, (node, pos) => {
      if (!node.isInline) return true;
      if ((node.isText || node.isLeaf) && !struck(node)) {
        const a = Math.max(pos, f), b = Math.min(pos + node.nodeSize, t);
        if (b > a) {
          const last = pieces[pieces.length - 1];
          if (last && last[1] === a) last[1] = b; else pieces.push([a, b]);
          text += node.isText ? node.text.slice(a - pos, b - pos) : "￼";
        }
      }
      return false;
    });
  }
  pieces.sort((x, y) => x[0] - y[0]);
  return text.trim() ? { pieces, text } : null;
}

// How much was typed over beside a comment's words (old positions from..to): {n (characters),
// within (all in the same paragraph), from, to (old positions: the comment's words and those)}.
// Counted until past limit.
function extraAround(oldDoc, newDoc, mapping, from, to, limit) {
  // (the character after old position p: deleted, or struck out by this change)
  const gone = (p) => {
    const r = mapping.mapResult(p, 1);
    if (r.deletedAfter) return true;
    const o = oldDoc.nodeAt(p), n = r.pos < newDoc.content.size ? newDoc.nodeAt(r.pos) : null;
    return !!(o && o.isInline && n && n.isInline && struck(n) && !struck(o));
  };
  const $f = oldDoc.resolve(from), $t = oldDoc.resolve(to);
  let n = 0, within = true;
  let l = from;
  while (l > $f.start() && n <= limit && gone(l - 1)) { n++; l--; }
  if (l === $f.start() && $f.depth && mapping.mapResult(l, -1).deletedBefore) within = false;
  let r = to;
  while (r < $t.end() && n <= limit && gone(r)) { n++; r++; }
  if (r === $t.end() && $t.depth && mapping.mapResult(r, 1).deletedAfter) within = false;
  return { n, within, from: l, to: r };
}

// A comment's place, as its steps carry it (commentsteps.js): the words it's on, or where they were
export function placeOf(state, id) {
  const on = piecesOf(state.doc, id), d = on.length ? null : detachedOf(state).get(id);
  if (d) return { on, pos: d.pos, text: d.text, was: d.was };
  const s = on.length ? commentSpans(state.doc).get(id) : null;
  return { on, pos: s ? s.from : 0, text: s ? s.text : "", was: s ? s.was : null };
}

// The detached comments after a step, before → after: those there were, moved with the text; a comment
// that lost the last of its words in it, where they were; a comment put on no words by the step itself
// (commentsteps.js place). Nothing but the step and the document counts, so it's the same on every computer
function detachedAfter(detached, step, before, after) {
  const map = step.getMap(), place = step instanceof CommentStep && step.op.do !== "none" ? step.op.place : null;
  let next = detached;
  const change = () => (next === detached ? (next = new Map(detached)) : next);
  if (map.ranges.length) for (const [id, d] of detached) change().set(id, { ...d, pos: map.map(d.pos, -1) });
  const ids = step instanceof CommentStep ? (step.op.id ? [step.op.id] : []) : [...lostIn(step, before), ...(detached.size ? broughtBy(step) : [])];
  if (!ids.length) return next;
  const words = commentSpans(after), threads = threadsOf(after);
  let was = null;
  for (const id of ids) {
    const t = threads.get(id);
    if (words.has(id) || (t && t.gone)) { if (next.has(id)) change().delete(id); continue; }
    if (place && (step.op.do === "anchor" || !next.has(id))) { change().set(id, { pos: textPos(after, place.pos), text: place.text, was: place.was || null }); continue; }
    const s = (was ||= commentSpans(before)).get(id);
    if (s) change().set(id, { pos: textPos(after, map.map((s.live || s.held).from, -1)), text: s.text, was: s.was });
  }
  return next;
}

// The comments a step takes words from
function lostIn(step, doc) {
  const ids = new Set(), look = (f, t) => { if (t > f) doc.nodesBetween(f, t, (node) => { for (const m of node.marks) if (isComment(m)) ids.add(m.attrs.id); return true; }); };
  const marks = (step.steps || [step]).filter((s) => s.jsonID === "removeMark");
  if (marks.length) { for (const s of marks) if (isComment(s.mark)) ids.add(s.mark.attrs.id); } else step.getMap().forEach((from, to) => look(from, to));
  return ids;
}

// The comments on the words a step brings in: back on them (a cut taken back, or pasted)
function broughtBy(step) {
  const ids = new Set(), look = (node) => { for (const m of node.marks) if (isComment(m)) ids.add(m.attrs.id); return true; };
  if (step.slice) step.slice.content.descendants(look);
  for (const s of step.steps || [step]) if (s.jsonID === "addMark" && isComment(s.mark)) ids.add(s.mark.attrs.id);
  return ids;
}

// 4. The plugin: comments moved onto what's typed over them, detached when their words go
export function commentAnchorsPlugin() {
  return new Plugin({
    key: anchorsKey,
    state: {
      init: () => ({ detached: new Map(), fresh: null, undoable: null, trail: [] }),
      apply(tr, prev, oldState, newState) {
        const meta = tr.getMeta(anchorsKey) || {};
        let { detached, fresh, undoable, trail } = prev;
        // (with someone else writing in the document too, their steps come before your own not yet sent: yours
        // are taken back first and made again after theirs (`rebased`: how many), and the detached comments go
        // back to where they were before yours: trail, one for each)
        const together = !!oldState["collab$"], back = tr.getMeta("rebased") || 0;
        if (back && trail.length >= back) { detached = trail[trail.length - back]; trail = trail.slice(0, trail.length - back); }
        // (back after a long time: the text is as everyone has it again, and so are these, without what your own did)
        if (meta.agreed) { detached = trail.length ? trail[0] : detached; trail = []; }
        else tr.steps.forEach((step, i) => {
          if (i < back) return;
          if (together) trail = [...trail, detached];
          detached = detachedAfter(detached, step, tr.docs[i], tr.docs[i + 1] || tr.doc);
        });
        if (together) trail = trail.slice(Math.max(0, trail.length - unsent(tr, oldState)));
        if (meta.saved) detached = new Map([...detached, ...meta.saved]);   // (as the document was saved: restoreAnchors)
        // (typing on at the end of the words a comment just moved onto: kept while the cursor stays
        // there and the changes are in those words; Backspace straight after: only until the next change)
        if ("fresh" in meta) fresh = meta.fresh;
        else if (fresh && theirs(tr)) fresh = straightAfter(fresh, tr);
        else if (fresh && (tr.docChanged || tr.selectionSet)) {
          let ok = true, { start, end } = fresh;
          for (const map of tr.mapping.maps) {
            map.forEach((oS, oE) => { if (oS < start || oE > end) ok = false; });
            start = map.map(start, -1);
            end = map.map(end, 1);
          }
          const sel = newState.selection;
          fresh = ok && sel.empty && sel.from === end ? { ...fresh, start, end } : null;
        }
        if ("undoable" in meta) undoable = meta.undoable;
        else undoable = straightAfter(undoable, tr);
        return { detached, fresh, undoable, trail };
      },
    },
    appendTransaction(trs, oldState, newState) {
      if (!trs.some((tr) => tr.docChanged)) return null;
      // (someone else's change: what it does to a comment came with it)
      if (trs.some((tr) => tr.getMeta("collab$"))) return null;
      // (⌘Z and ⇧⌘Z: the comment was put back with the words, as a step of its own. And nothing may be added
      // after them: the history would count it with what's undone, and miss it when others' changes come in)
      if (trs.some((tr) => tr.getMeta("history$"))) return null;
      // (loading a document, splitting the Supplementary Information off: the comments go on purpose)
      if (trs.some((tr) => (tr.getMeta(anchorsKey) || {}).keep)) return null;
      const out = newState.tr;
      const meta = {};
      // Typing on straight after a comment moved onto typed words: what's typed joins it
      const was = anchorsKey.getState(oldState);
      if (was && was.fresh) {
        const { id, start, end } = was.fresh;
        let s = start, e = end, inside = true;
        for (const tr of trs) for (const map of tr.mapping.maps) {
          map.forEach((oS, oE) => { if (oS < s || oE > e) inside = false; });
          s = map.map(s, -1);
          e = map.map(e, 1);
        }
        const mapping = new Mapping();
        for (const tr of trs) mapping.appendMapping(tr.mapping);
        const at = mapping.map(end, -1);
        if (inside && e > at) {
          const mark = schema.marks.comment.create({ id, was: was.fresh.was }), on = [];
          newState.doc.nodesBetween(at, e, (node, pos) => {
            if (node.isInline && (node.isText || node.isLeaf) && !struck(node) && !mark.isInSet(node.marks)) on.push([Math.max(pos, at), Math.min(pos + node.nodeSize, e), was.fresh.was]);
            return !node.isInline;
          });
          if (on.length) out.step(anchored(id, on));
        }
      }
      // Comments whose words went or were struck out
      const hit = touched(trs);
      if (hit.size) {
        const before = commentSpans(oldState.doc), after = commentSpans(newState.doc);
        const mapping = new Mapping();
        for (const tr of trs) mapping.appendMapping(tr.mapping);
        const inserted = insertedRanges(trs);
        const moves = [], found = detachedOf(newState);
        for (const id of hit) {
          const b = before.get(id), a = after.get(id);
          if (!b || (a && a.live)) continue;   // (some of its words left: it stays on them)
          if (a && !b.live) continue;          // (struck out already)
          const old = b.live || b.held;
          const text = b.live ? b.liveText : b.heldText;
          const limit = Math.max(EXTRA, text.length);
          const extra = extraAround(oldState.doc, newState.doc, mapping, old.from, old.to, limit);
          const repl = extra.within && extra.n <= limit
            ? replacement(newState.doc, inserted, mapping.map(extra.from, -1), mapping.map(extra.to, 1)) : null;
          if (repl) {
            // Typed over: the comment onto the new words, saying what it was on (what it was first on)
            const note = b.was || (repl.text === text ? null : text);
            out.step(anchored(id, repl.pieces.map(([f, t]) => [f, t, note])));
            moves.push({ id, was: note, text, oldWas: b.was || null, start: repl.pieces[0][0], end: repl.pieces[repl.pieces.length - 1][1], held: !!a });
          } else if (!a) {
            // Deleted: detached, where its words were (as detachedAfter has it, unless they went in several steps)
            const place = { on: [], pos: textPos(newState.doc, mapping.map(old.from, -1)), text, was: b.was || null }, has = found.get(id);
            if (!threadsOf(newState.doc).get(id)?.gone && !(has && has.pos === place.pos && has.text === text && has.was === place.was)) out.step(new CommentStep({ do: "anchor", id, off: [], on: [], place }));
          }
          // (all its words struck out with nothing typed in their place: it stays on them, as in Word)
        }
        if (moves.length) {
          const sel = newState.selection, last = moves[moves.length - 1];
          // (straight after typing: typing on joins it, Backspace puts it back)
          if (sel.empty && sel.from === last.end) {
            meta.fresh = { id: last.id, was: last.was, start: last.start, end: last.end };
            meta.undoable = { at: sel.from, moves };
          }
        }
      }
      if (!out.steps.length && !Object.keys(meta).length) return null;
      return out.setMeta(anchorsKey, meta).setMeta(suggestChangesKey, { skip: true });
    },
  });
}

// 5. Backspace straight after a comment moved onto typed words: the typing stays, the comment goes
// back to the old words (struck out, with Track Changes on), or, with them gone, is detached there
export function undoMove(state, dispatch) {
  const st = anchorsKey.getState(state);
  if (!st || !st.undoable || !state.selection.empty || state.selection.from !== st.undoable.at) return false;
  if (dispatch) {
    const tr = closeHistory(state.tr);
    for (const m of st.undoable.moves) {
      const off = [];
      state.doc.nodesBetween(m.start, m.end, (node, pos) => {
        if (!struck(node) && node.marks.some((mk) => isComment(mk) && mk.attrs.id === m.id)) off.push([Math.max(pos, m.start), Math.min(pos + node.nodeSize, m.end)]);
        return true;
      });
      tr.step(new CommentStep({ do: "anchor", id: m.id, off, on: [], ...(m.held ? {} : { place: { on: [], pos: m.start, text: m.text, was: m.oldWas } }) }));
    }
    dispatch(tr.setMeta(anchorsKey, { undoable: null, fresh: null }).setMeta(suggestChangesKey, { skip: true }));
  }
  return true;
}

// (a comment put on these words too: [[from, to, was]])
const anchored = (id, on) => new CommentStep({ do: "anchor", id, off: [], on });

// How many of your steps haven't been sent yet, once this transaction is in
function unsent(tr, oldState) {
  const after = tr.getMeta("collab$");
  return after ? after.unconfirmed.length : oldState["collab$"].unconfirmed.length + tr.steps.length;
}

// 6. A comment put on the words selected (Attach to Selection): off the words it was on, the note
// gone; one step (⌘Z puts it back where it was, detached or not). Its thread is kept by its id, so
// its replies and whether it's resolved go with it.
export function attachComment(state, id, from = state.selection.from, to = state.selection.to) {
  if (to <= from) return null;
  const tr = closeHistory(state.tr).step(new CommentStep({ do: "anchor", id, off: "all", on: [[from, to, null]], prev: placeOf(state, id) }));
  return tr.setMeta(anchorsKey, { fresh: null, undoable: null }).setMeta(suggestChangesKey, { skip: true });
}

// 7. Saved (review.json) and opened again: a moved comment's note on its words, detached comments
// where they were
export function restoreAnchors(state, threads, tr = state.tr) {
  const spans = commentSpans(tr.doc);
  const saved = [];
  for (const [id, t] of Object.entries(threads || {})) {
    const s = spans.get(id);
    if (t.was) noteWas(tr, id, t.was);
    if (t.detached && !s) saved.push([id, savedPlace(tr.doc, t.detached)]);
  }
  return tr.setMeta(anchorsKey, { saved, keep: true }).setMeta("addToHistory", false).setMeta("noDirty", true).setMeta(suggestChangesKey, { skip: true });
}

// A detached comment's place in this document, from the one saved with it: {pos, text, was}
export const savedPlace = (doc, d) => ({ pos: relocate(doc, d.at), text: d.text || "", was: d.was || null });

// A moved comment's note (what it was on) on its words that aren't struck out
export function noteWas(tr, id, was) {
  const on = [];
  tr.doc.descendants((node, pos) => {
    if (!struck(node) && node.marks.some((m) => isComment(m) && m.attrs.id === id && m.attrs.was !== was)) on.push([pos, pos + node.nodeSize, was]);
    return true;
  });
  return on.length ? tr.step(anchored(id, on)) : tr;
}

// What review.json keeps for a thread, beside its messages: {was} or {detached: {text, was, at}}
export function savedAnchor(doc, spans, detached, id) {
  const s = spans.get(id);
  if (s) return s.was ? { was: s.was } : {};
  const d = detached.get(id);
  if (d) return { detached: { text: d.text, ...(d.was ? { was: d.was } : {}), at: locate(doc, d.pos) } };
  return {};
}

// The detached comments still without words (one attached again, or its words back with ⌘Z, isn't)
export function detachedComments(state, spans = commentSpans(state.doc)) {
  return new Map([...detachedOf(state)].filter(([id]) => !spans.has(id)));
}

// 8. The comment the cursor is in (Review ▸ Resolve, Reply, Delete act on it; its card is the
// active one): where comments overlap, the innermost, the one on the fewest words around the cursor
// (two as short as each other, as two comments on the same words are: prefer, the active one, if
// it's one of them, else the first. Without it a new comment on another's words handed its focus to
// the old one's Reply box, and the second card on the same words couldn't be made the active one:
// 26 Nov 2026)
export function commentAt(state, prefer = null) {
  const { $from } = state.selection;
  const ids = [];
  for (const m of [...$from.marks(), ...($from.nodeAfter ? $from.nodeAfter.marks : [])]) if (isComment(m) && !ids.includes(m.attrs.id)) ids.push(m.attrs.id);
  if (ids.length < 2) return ids[0] ?? null;
  // (how many characters each one's words around the cursor take up, in its paragraph: its pieces
  // joined where they touch, the run the cursor is in or just before)
  const parent = $from.parent, at = $from.parentOffset;
  const extent = (id) => {
    const runs = [];
    parent.forEach((node, offset) => {
      if (!node.marks.some((m) => isComment(m) && m.attrs.id === id)) return;
      const last = runs[runs.length - 1];
      if (last && last[1] === offset) last[1] = offset + node.nodeSize; else runs.push([offset, offset + node.nodeSize]);
    });
    const run = runs.find(([f, t]) => f <= at && at <= t) || [0, Infinity];
    return run[1] - run[0];
  };
  let best = ids[0], size = extent(best);
  for (const id of ids.slice(1)) { const s = extent(id); if (s < size || (s === size && id === prefer)) { best = id; size = s; } }
  return best;
}
