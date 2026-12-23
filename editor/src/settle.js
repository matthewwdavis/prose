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

// Two pieces of one change (someone's typing has no name on it until authorPlugin gives it one)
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
  let k = 0;
  while (k < pieces.length) {
    const first = pieces[k];
    let end = k;   // (the last piece that goes in one removal with the first)
    if (first.inline) {
      let words = first;   // (the last words so far: whole blocks that go between them, whoever's, go with the break)
      for (let j = k + 1; j < pieces.length; j++) {
        const a = pieces[j - 1], b = pieces[j];
        if (a.inline && b.inline && a.block === b.block) { if (a.to !== b.from) break; } else if ((b.inline && !same(words.mark, b.mark)) || !onlyBlockEnds(doc, a.to, b.from)) break;
        if (b.inline) words = b;
        if (b.inline && (b.block === first.block || joinable(doc, first.from, b.to))) end = j;
      }
    }
    out.push({ from: first.from, to: pieces[end].to, within: first.inline && pieces[end].block === first.block, mark: first.mark, inline: first.inline });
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
// [{from, to, mark}]. same(a, b): whether two pieces are one change (trackrecord.js)
export const acrossBreaks = (doc, goes, same, part) => removals(doc, piecesOf(doc, goes, () => true, null, part), same).filter((r) => r.inline && !r.within);

// The changes settled on a transaction: accept (else reject) those which(mark) says
export function settle(tr, accept, which = () => true) {
  const doc = tr.doc;
  const goes = accept ? M.deletion : M.insertion, stays = accept ? M.insertion : M.deletion;
  const markers = [], kept = [], pieces = piecesOf(doc, goes, which, (node, pos, parent) => {
    const mark = node.marks.find((m) => m.type === stays && which(m));
    if (mark) kept.push({ node, pos, mark });
    // (a deletion's markers are only at its paragraph's start or end: any other was there before)
    if (mark && node.isText) {
      const at = accept ? null : ends(parent, pos - doc.resolve(pos).start());
      for (let i = node.text.indexOf(MARKER); i >= 0; i = node.text.indexOf(MARKER, i + 1)) {
        if (accept || (at.first && !node.text.slice(0, i).replaceAll(MARKER, "")) || (at.last && !node.text.slice(i).replaceAll(MARKER, ""))) markers.push({ from: pos + i, to: pos + i + 1, within: true });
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
// other changes' markers aside
function ends(parent, offset) {
  let first = true, last = true;
  parent.forEach((c, at) => {
    if (c.marks.some((m) => m.type === M.insertion || (m.type === M.deletion && c.isText && !c.text.replaceAll(MARKER, "")))) return;
    if (at < offset) first = false;
    if (at > offset) last = false;
  });
  return { first, last };
}

// A block's kind or settings changed with Track Changes on (a paragraph made a heading, a list's
// start): the library marks the block with what each was
function settleKinds(tr, accept, which) {
  const found = [];
  tr.doc.descendants((node, pos) => {
    const mods = node.marks.filter((m) => m.type === M.modification && which(m));
    if (mods.length) found.push({ node, pos, mods });
    return true;
  });
  for (const { node, pos, mods } of found) {
    if (!accept) {
      let type = node.type, marks = node.marks.filter((m) => !mods.includes(m));
      const attrs = { ...node.attrs };
      for (const { attrs: was } of mods) {
        if (was.type === "nodeType" && schema.nodes[was.previousValue]) type = schema.nodes[was.previousValue];
        else if (was.type === "attr" && was.attrName) attrs[was.attrName] = was.previousValue;
        else if (was.type === "mark") {
          if (was.newValue) marks = schema.markFromJSON(was.newValue).removeFromSet(marks);
          if (was.previousValue) marks = schema.markFromJSON(was.previousValue).addToSet(marks);
        }
      }
      // (only the settings the kind has)
      const own = Object.fromEntries(Object.entries(attrs).filter(([k, v]) => type.spec.attrs && k in type.spec.attrs && v !== undefined));
      try { tr.setNodeMarkup(pos, type, own, marks); continue; } catch { /* (it can't be that kind any more: as it is) */ }
    }
    for (const m of mods) tr.removeNodeMark(pos, m);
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
export const acceptChange = (id) => command(true, (m) => m.attrs.id === id);
export const rejectChange = (id) => command(false, (m) => m.attrs.id === id);
