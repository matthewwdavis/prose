// Accepting and rejecting tracked changes: all of them, one, or one person's. What it promises, for
// any mix of authors, formatting and kinds of change (tests/settle.test.mjs tries thousands):
//   - every change rejected, the text is what it was before any of them;
//   - every change accepted, it's the text with each of them made;
//   - one change settled leaves everyone else's as they are.
//
// The suggest-changes library records the changes, but its own accepting and rejecting isn't used:
// it took a change's end from the next change beside it, whoever's that was, so rejecting one took
// the words of the next as well; it then took a space beside the words with them, and where that space
// began a further stretch of the next change (bold words after plain ones are a stretch of their own),
// that stretch was passed over and stayed in the text. It also left the markers it puts where a
// change crosses from one paragraph into the next (a character of no width) in accepted text, and
// settled every change of a heading's or paragraph's kind along with any one change. (22 Dec 2026)
//
// The words to go are found first, all of them, in the document as it stands, and taken out from the
// end to the start, so no removal moves another. (Browser-free: the tests import it.)

import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";

const M = schema.marks;
export const MARKER = "\u200B";

// Two pieces of one change
const sameChange = (a, b) => a.attrs.id === b.attrs.id && (a.attrs.author === b.attrs.author || !a.attrs.author || !b.attrs.author);

// Nothing between two places but where blocks end and start (empty paragraphs too)
function onlyBlockEnds(doc, from, to) {
  if (to <= from) return true;
  let only = true;
  doc.nodesBetween(from, to, (n, pos) => {
    if ((n.isLeaf || n.isInline) && pos >= from && pos + n.nodeSize <= to) only = false;
    return only;
  });
  return only;
}

// Can one removal go from one block's text to another's? (never out of a table's cell, a legend or a footnote)
export function joinable(doc, from, to) {
  const a = doc.resolve(from), b = doc.resolve(to), shared = a.sharedDepth(to);
  if (a.parent.isInline || b.parent.isInline) return false;
  for (const $p of [a, b]) for (let d = $p.depth; d > shared; d--) if ($p.node(d).type.spec.isolating) return false;
  return true;
}

// What goes, as ranges: pieces ({from, to, inline, block (its paragraph's place), mark}, in order)
// side by side in a paragraph go together, and a change that runs from one paragraph into the next
// takes the break between them with it, and whole blocks on the way
function removals(doc, pieces, same = sameChange) {
  const out = [];
  // (whose the break is between a piece and the next, words of two paragraphs: a change that has a piece in both of
  // the runs that meet at it. Not only the two beside it: someone else's words can have come between a change's
  // words, or marker, and the break, and so can another change's break)
  const across = (i) => {
    const run = (from, step) => { const list = []; for (let k = from; ; k += step) { list.push(pieces[k].mark); const [a, b] = step < 0 ? [pieces[k - 1], pieces[k]] : [pieces[k], pieces[k + 1]]; if (!a || !b || !a.inline || !b.inline || a.block !== b.block || a.to !== b.from) return list; } };
    const after = run(i, 1);
    return run(i - 1, -1).find((m) => after.some((x) => same(m, x))) || null;
  };
  let k = 0;
  while (k < pieces.length) {
    const first = pieces[k];
    let end = k, over = [];   // (the last piece that goes in one removal with the first, and the breaks it goes over)
    if (first.inline) {
      const passed = [];
      let words = first, whose = null;   // (the last words so far: whole blocks that go between them, whoever's, go with the break)
      for (let j = k + 1; j < pieces.length; j++) {
        const a = pieces[j - 1], b = pieces[j];
        if (a.inline && b.inline && a.block === b.block) { if (a.to !== b.from) break; } else if ((b.inline && !(whose = a.inline ? across(j) : same(words.mark, b.mark) && words.mark)) || !onlyBlockEnds(doc, a.to, b.from)) break;
        if (!b.inline) continue;
        if (b.block !== words.block) passed.push({ from: words.to, to: b.from, mark: whose });
        words = b;
        if (b.block === first.block || joinable(doc, first.from, b.to)) { end = j; over = passed.slice(); }
      }
    }
    out.push({ from: first.from, to: pieces[end].to, within: first.inline && pieces[end].block === first.block, over });
    k = end + 1;
  }
  return out;
}

// A block made only of what goes, goes with it (the Supplementary Information, the abstract, a list…),
// not left there empty; a table's cell or a legend stays. The mark that takes it, or null
const GOES_WITH = new Set(["supplement", "abstract", "bullet_list", "ordered_list", "list_item", "blockquote", "landscape", "table_notes"]);
function goneMark(node, goes, which) {
  const own = node.marks.find((m) => m.type === goes && which(m));
  if (own || !GOES_WITH.has(node.type.name) || !node.childCount) return own || null;
  let mark = null;
  for (let k = 0; k < node.childCount; k++) { mark = goneMark(node.child(k), goes, which); if (!mark) return null; }
  return mark;
}

// What goes, piece by piece, in order: words, and whole blocks. rest: called with each node that stays.
// part: {from, to}, only that much of the document
function piecesOf(doc, goes, which, rest = null, part = { from: 0, to: doc.content.size }) {
  const pieces = [];
  doc.nodesBetween(part.from, part.to, (node, pos, parent) => {
    const gone = goneMark(node, goes, which);
    if (gone) {
      pieces.push({ from: pos, to: pos + node.nodeSize, inline: node.isInline, block: node.isInline ? doc.resolve(pos).start() : -1, mark: gone });
      return false;
    }
    rest?.(node, pos, parent);
    return true;
  });
  return pieces;
}

// Where accepting deletions (goes: deletion), or rejecting insertions, takes paragraph breaks out:
// [{from, to (the end of the words before, the start of those after), mark (whose)}]. same(a, b): whether two
// pieces are one change (trackrecord.js)
export const acrossBreaks = (doc, goes, same, part) => removals(doc, piecesOf(doc, goes, () => true, null, part), same).flatMap((r) => r.over);

// The changes settled on a transaction: accept (else reject) those which(mark) says
export function settle(tr, accept, which = () => true) {
  const doc = tr.doc;
  const goes = accept ? M.deletion : M.insertion, stays = accept ? M.insertion : M.deletion;
  const markers = [], kept = [], pieces = piecesOf(doc, goes, which, (node, pos, parent) => {
    const mark = node.marks.find((m) => m.type === stays && which(m));
    if (mark) kept.push({ node, pos, mark });
    // (a break's marker that's someone else's change too: theirs still says what it says)
    if (mark && node.marks.some((m) => m.type === goes)) return;
    // (a deletion's markers are at its paragraph's start or end, or alone, where someone else took the break itself
    // out at the same moment: any other was there before)
    if (mark && node.isText) {
      const at = accept ? null : ends(parent, pos - doc.resolve(pos).start(), mark);
      for (let i = node.text.indexOf(MARKER); i >= 0; i = node.text.indexOf(MARKER, i + 1)) {
        if (accept || at.alone || (at.first && !node.text.slice(0, i).replaceAll(MARKER, "")) || (at.last && !node.text.slice(i).replaceAll(MARKER, ""))) markers.push({ from: pos + i, to: pos + i + 1, within: true });
      }
    }
  });
  for (const { node, pos, mark } of kept) {
    if (node.isInline) tr.removeMark(pos, pos + node.nodeSize, mark); else tr.removeNodeMark(pos, mark);
  }
  const all = [...removals(doc, pieces), ...markers].sort((a, b) => b.from - a.from);
  for (const r of all) if (r.within) tr.delete(r.from, r.to); else tr.deleteRange(r.from, r.to);
  settleKinds(tr, accept, which);
  return tr;
}

// Whether a stretch of a paragraph (at an offset in it) is its first or its last, what's inserted and
// other changes' markers aside; and whether it's a marker with nothing of its change (mark) beside it
function ends(parent, offset, mark) {
  let first = true, last = true;
  const at = parent.childAfter(offset), beside = [at.index - 1, at.index + 1].map((i) => parent.maybeChild(i));
  const alone = !at.node.text.replaceAll(MARKER, "") && !beside.some((n) => n && n.marks.some((m) => m.type === mark.type && sameChange(m, mark)));
  parent.forEach((c, at) => {
    if (c.marks.some((m) => m.type === M.insertion || (m.type === M.deletion && c.isText && !c.text.replaceAll(MARKER, "")))) return;
    if (at < offset) first = false;
    if (at > offset) last = false;
  });
  return { first, last, alone };
}

// A block's kind or settings changed with Track Changes on (a paragraph made a heading, a list's
// start): the block is marked with what each was, the later changes after the earlier
const sameThing = (a, b) => a.attrs.type === b.attrs.type && (a.attrs.attrName || null) === (b.attrs.attrName || null);
function settleKinds(tr, accept, which) {
  const found = [];
  tr.doc.descendants((node, pos) => {
    if (node.marks.some((m) => m.type === M.modification && which(m))) found.push({ node, pos });
    return true;
  });
  for (const { node, pos } of found) {
    let type = node.type, marks = node.marks.filter((m) => m.type !== M.modification), mods = node.marks.filter((m) => m.type === M.modification);
    const attrs = { ...node.attrs };
    if (accept) mods = mods.filter((m) => !which(m));
    // (from the last to the first; one changed again since by someone else: theirs now starts from what this one did)
    else for (let k = mods.length - 1; k >= 0; k--) {
      const m = mods[k], was = m.attrs;
      if (!which(m)) continue;
      const later = mods.findIndex((x, i) => i > k && x && sameThing(x, m));
      if (later >= 0) mods[later] = M.modification.create({ ...mods[later].attrs, previousValue: was.previousValue });
      else if (was.type === "nodeType" && schema.nodes[was.previousValue]) type = schema.nodes[was.previousValue];
      else if (was.type === "attr" && was.attrName) attrs[was.attrName] = was.previousValue;
      else if (was.type === "mark") {
        if (was.newValue) marks = schema.markFromJSON(was.newValue).removeFromSet(marks);
        if (was.previousValue) marks = schema.markFromJSON(was.previousValue).addToSet(marks);
      }
      mods.splice(k, 1);
    }
    // (only the settings the kind has)
    const own = Object.fromEntries(Object.entries(attrs).filter(([k, v]) => type.spec.attrs && k in type.spec.attrs && v !== undefined));
    try { tr.setNodeMarkup(pos, type, own, mods.reduce((set, m) => m.addToSet(set), marks)); } catch {   // (it can't be that kind any more: as it is)
      for (const m of node.marks) if (m.type === M.modification && which(m)) tr.removeNodeMark(pos, m);
    }
  }
}

// As commands: not itself recorded as a change, and one Undo
function command(accept, which, always = false) {
  return (state, dispatch) => {
    const tr = settle(state.tr, accept, which);
    if (!tr.steps.length && !always) return false;
    if (dispatch) dispatch(tr.setMeta(suggestChangesKey, { skip: true }));
    return true;
  };
}
export const acceptAll = command(true, () => true, true);
export const rejectAll = command(false, () => true, true);
// (by: whose, as two people's changes from before could have one number)
const isOne = (id, by) => (m) => m.attrs.id === id && (by === undefined || !m.attrs.author || m.attrs.author === by);
export const acceptChange = (id, by) => command(true, isOne(id, by));
export const rejectChange = (id, by) => command(false, isOne(id, by));
