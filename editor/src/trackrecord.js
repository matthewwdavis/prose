// What Track Changes records, put right where the suggest-changes library that records it gets it wrong.
// Accept and Reject (settle.js) read everything from the marks: a paragraph break has gone when the words
// deleted before it and after it are one change's (one id, one person), and was put in when the words
// inserted either side of it are. What a recorded change promises:
//   - a break deleted stays deleted, and one that wasn't isn't, whatever is typed or deleted beside it after;
//   - words nobody deleted aren't struck out, and someone's new words stay new until they're deleted;
//   - a word one person deleted, or put in, stays theirs when someone else deletes across it or types beside it.
// The library gives a change the id of the one it touches, and the words of that one next to it, not all
// of it: the two ends of a deletion that ran across a break then had different ids, and Accept left the
// paragraphs apart (in 1 of 15 made-up documents typed in by two people); and a new word on each side of
// a break, with one id between them, lost the break on Reject. Taking out the character of no width it marks a break
// with at a paragraph's start, it also struck out the next words in its place. (23 Dec 2026)
//
// So each recorded change is compared with what was asked for, and only what differs is put right, in the
// same transaction (one Undo). Where a break has no words of its change beside it, it gets the library's
// own mark for that, a character of no width; settle.js takes those out. (Browser-free: the tests import it.)

import { withSuggestChanges, transformToSuggestionTransaction } from "@handlewithcare/prosemirror-suggest-changes";
import { Selection } from "prosemirror-state";
import { ReplaceStep, AddMarkStep, RemoveMarkStep } from "prosemirror-transform";
import { schema } from "./schema.js";
import { acrossBreaks, joinable, MARKER } from "./settle.js";
import { CommentStep } from "./commentsteps.js";

const M = schema.marks;
const tracks = (n) => n.marks.find((m) => m.type === M.insertion || m.type === M.deletion) || null;

// A transaction recorded as tracked changes, for the editor's own commands that record what they do
export function recorded(tr, state, author = "") {
  return mend(tr, state.doc, transformToSuggestionTransaction(tr, state), author);
}

// The editor's dispatch: the library decides what's recorded (not an undo, nor what says skip) and records it
export function recordChanges(dispatch, getAuthor) {
  return function dispatchTransaction(tr) {
    const { doc } = this.state;
    withSuggestChanges(function put(out) { dispatch.call(this, out === tr ? tr : mend(tr, doc, out, getAuthor() || "Unknown author")); }).call(this, tr);
  };
}

// 1. A document's paragraphs (headings, legends…) one after another, and the breaks between them: {left, right}
// (places outside each, which is what they're known by after a change), {a, b} (the end of one's text and
// the start of the next's). None where something else is between (an equation)
function breaksOf(doc, part) {
  const out = [];
  let last = null;
  doc.nodesBetween(part.from, part.to, (n, pos) => {
    if (n.marks.some((m) => m.type === M.deletion)) return false;   // (struck out whole: the break goes past it)
    if (n.isTextblock) {
      const end = pos + n.nodeSize;
      if (last && joinable(doc, last.a, pos + 1)) out.push({ left: last.end, right: pos, a: last.a, b: pos + 1 });
      last = { end, a: end - 1 };
      return false;
    }
    if (n.isLeaf) last = null;
    return true;
  });
  return out;
}

// 2. The ranges a transaction deletes, in the document it began with; null when it does more than
// replace text (a list made, a paragraph lifted out): recorded as the library has it
const backTo = (tr, i) => (pos, side) => { for (let k = i - 1; k >= 0; k--) pos = tr.steps[k].getMap().invert().map(pos, side); return pos; };
function asked(tr) {
  const out = [];
  for (const [i, step] of tr.steps.entries()) {
    // (marks delete nothing, nor does a comment changed in the same transaction: commentsteps.js)
    if (step instanceof AddMarkStep || step instanceof RemoveMarkStep || step instanceof CommentStep) continue;
    if (!(step instanceof ReplaceStep)) return null;
    const back = backTo(tr, i), from = back(step.from, 1), to = back(step.to, -1);
    out.push({ from, to: Math.max(from, to) });   // (from = to: only typed there)
  }
  return out;
}

// The part of the document a change can reach: the paragraphs it's in, and as far as the next with words
// in it on each side (a long document's typing costs no more than a short one's)
const LETTERLESS = (n) => !n.textContent.replaceAll(MARKER, "");
function reach(doc, deleted, tr) {
  const out = (at, dir) => {
    const $at = doc.resolve(at);
    let depth = $at.depth, pos = at;
    while (depth && !$at.node(depth).isTextblock) depth--;
    if (depth) pos = dir < 0 ? $at.before(depth) : $at.after(depth);
    for (;;) {
      const next = Selection.findFrom(doc.resolve(pos), dir, true);
      if (!next) return dir < 0 ? 0 : doc.content.size;
      pos = dir < 0 ? next.$from.before() : next.$from.after();
      if (!LETTERLESS(next.$from.parent)) return pos;
    }
  };
  // (what was asked for, and where the library put it: past a deletion there, maybe a paragraph on)
  const at = [...deleted.flatMap((r) => [r.from, r.to]), ...tr.steps.flatMap((s, i) => (s.from === undefined ? [] : [backTo(tr, i)(s.from, -1), backTo(tr, i)(s.to, 1)]))];
  return { from: out(Math.min(...at), -1), to: out(Math.max(...at), 1) };
}

export function mend(original, doc, tr, author = "") {
  if (!tr.docChanged) return tr;
  const deleted = asked(original);
  if (!deleted || !deleted.length) return tr;
  const part = reach(doc, deleted, tr), there = () => ({ from: tr.mapping.map(part.from, -1), to: tr.mapping.map(part.to, 1) });
  const who = (m) => m.attrs.author || author, same = (x, y) => x.attrs.id === y.attrs.id && who(x) === who(y);
  const stored = tr.storedMarksSet ? tr.storedMarks : undefined, before = tr.steps.length;
  const now = (pos, side) => tr.mapping.map(pos, side);
  const news = putIn(tr);
  mendBlocks(tr, doc, now, part);
  mendWords(tr, doc, deleted, now, who, news, part);
  mendPlace(tr, deleted, now);
  mendIds(tr, doc, who, author, part, there);
  mendBreaks(tr, doc, deleted, now, who, same, author, part, there);
  if (tr.steps.length > before && stored !== undefined) tr.setStoredMarks(stored);
  return tr;
}

// A block put in whole (a paragraph and a list joined come back so), partly deleted since: still put in
function mendBlocks(tr, doc, now, part) {
  doc.nodesBetween(part.from, part.to, (n, pos) => {
    if (n.isInline) return false;
    const was = n.marks.find((m) => m.type === M.insertion);
    if (!was) return true;
    const end = now(pos + n.nodeSize, -1), left = tr.doc.resolve(end).nodeBefore;
    if (left && left.type === n.type && !tracks(left) && now(pos, 1) < end) tr.addNodeMark(end - left.nodeSize, was);
    return false;
  });
}

// What a transaction has put in, as ranges in its document now (the marks for a break aside)
function putIn(tr) {
  const out = [];
  tr.steps.forEach((step, i) => {
    if (!(step instanceof ReplaceStep) || !step.slice.size) return;
    if (step.slice.content.childCount === 1 && step.slice.content.firstChild.text === MARKER) return;
    const after = tr.mapping.slice(i + 1), from = after.map(step.from, 1), to = after.map(step.from + step.slice.size, -1);
    if (to > from) out.push({ from, to });
  });
  return out;
}

// What was typed over a deletion that ends at a paragraph's start: where that ends, not after the first
// word that's still there (the library takes the mark for the break out, and that word for it)
function mendPlace(tr, deleted, now) {
  const news = putIn(tr);   // (mapped on past the words put right)
  if (deleted.length !== 1 || news.length !== 1) return;
  const at = now(deleted[0].to, -1), { from, to } = news[0], $at = tr.doc.resolve(at), $from = tr.doc.resolve(from);
  if (from <= at || !$at.sameParent($from) || !$at.parent.isTextblock || !$from.sameParent(tr.doc.resolve(to))) return;
  let kept = false;
  tr.doc.nodesBetween(at, from, (c) => { if (c.isInline && !c.marks.some((m) => m.type === M.deletion)) kept = true; return !c.isInline; });
  if (!kept) return;
  const words = tr.doc.slice(from, to).content;
  tr.delete(from, to).insert(at, words);
}

// 3. The words: each as it was before, but for what was deleted
function mendWords(tr, doc, deleted, now, who, news, part) {
  const todo = [], isNew = (x) => news.some((r) => x >= r.from && x < r.to);
  doc.nodesBetween(part.from, part.to, (n, pos) => {
    if (!n.isInline) return !tracks(n);
    if (n.isText && !n.text.replaceAll(MARKER, "")) return false;
    const was = tracks(n), cuts = [pos, pos + n.nodeSize];
    if (n.isText) for (const r of deleted) for (const p of [r.from, r.to]) if (p > pos && p < pos + n.nodeSize) cuts.push(p);
    cuts.sort((x, y) => x - y);
    for (let i = 1; i < cuts.length; i++) {
      const from = now(cuts[i - 1], 1), to = now(cuts[i], -1);
      if (to <= from) continue;
      const gone = deleted.some((r) => r.to > r.from && r.from <= cuts[i - 1] && r.to >= cuts[i]);
      tr.doc.nodesBetween(from, to, (c, at) => {
        if (!c.isInline) return !tracks(c);
        const is = tracks(c), x = Math.max(from, at), y = Math.min(to, at + c.nodeSize);
        if (y <= x || (c.isText && !c.text.replaceAll(MARKER, ""))) return false;
        if (isNew(x)) return false;
        const kept = was && is && is.type === was.type && who(is) === who(was);
        if (was ? (was.type === M.insertion && gone) || !kept : !gone && is) todo.push({ x, y, is, was: was && was.type === M.insertion && gone ? null : was, cut: !!was && was.type === M.insertion && gone });
        return false;
      });
    }
    return false;
  });
  for (const { x, y, is, was, cut } of todo.sort((p, q) => q.x - p.x)) {
    if (cut) { tr.delete(x, y); continue; }
    if (is) tr.removeMark(x, y, is);
    if (was) tr.addMark(x, y, was);
  }
}

// Each person's change has an id of its own: the library gives a change made beside someone else's theirs,
// and accepting or rejecting the one then took the other along
// (past every id there, before the change and after it)
function nextId(...docs) {
  let max = 0;
  for (const d of docs) d.descendants((n) => { const m = tracks(n) || n.marks.find((x) => x.type === M.modification); if (m && Number(m.attrs.id) > max) max = Number(m.attrs.id); return true; });
  return max + 1;
}
function mendIds(tr, doc, who, author, part, there) {
  const others = new Set(), now = [];
  doc.nodesBetween(part.from, part.to, (n) => { const m = tracks(n); if (m && who(m) !== author) others.add(m.attrs.id); return true; });
  if (!others.size) return;
  const { from, to } = there();
  tr.doc.nodesBetween(from, to, (n, pos) => { const m = tracks(n); if (m && !m.attrs.author && others.has(m.attrs.id)) now.push({ n, pos, m }); return true; });
  const fresh = new Map();
  let next = now.length ? nextId(doc, tr.doc) : 0;
  for (const { n, pos, m } of now) {
    if (!fresh.has(m.attrs.id)) fresh.set(m.attrs.id, next++);
    const mark = m.type.create({ ...m.attrs, id: fresh.get(m.attrs.id) });
    if (n.isInline) tr.removeMark(pos, pos + n.nodeSize, m).addMark(pos, pos + n.nodeSize, mark); else tr.removeNodeMark(pos, m).addNodeMark(pos, mark);
  }
}

// 4. The breaks: each that was deleted, or is now, and each that was put in, is, and no other
const edge = (doc, brk, side) => { const $p = doc.resolve(side < 0 ? brk.a : brk.b); return side < 0 ? $p.nodeBefore : $p.nodeAfter; };
function mendBreaks(tr, doc, deleted, now, who, same, author, part, there) {
  const wanted = [];
  const was = { del: acrossBreaks(doc, M.deletion, same, part), ins: acrossBreaks(doc, M.insertion, same, part) };
  const over = (list, b) => list.find((r) => r.from <= b.a && r.to >= b.b);
  for (const b of breaksOf(doc, part)) {
    const cut = !!over(deleted, b), ins = over(was.ins, b), del = over(was.del, b);
    wanted.push({ left: b.left, right: b.right, del: !!del || (cut && !ins), ins: !!ins && !cut, join: !!ins && cut, owner: (del && del.mark) || (ins && ins.mark) || null });
  }
  if (!wanted.length) return;
  // (this change's mark: the one it gave what it deleted)
  const newest = () => { let got = null; const { from, to } = there(); tr.doc.nodesBetween(from, to, (n) => { const m = tracks(n); if (m && !m.attrs.author) got = got && got.type === M.deletion ? got : m; return true; }); return got; };
  for (const w of wanted.filter((x) => x.join).reverse()) {   // (a break put in and now deleted: never there)
    const b = breaksOf(tr.doc, there()).find((x) => x.left === now(w.left, -1) && x.right === now(w.right, 1));
    if (!b) continue;
    // (the marks for it too)
    const text = (n) => (n && n.isText ? n.text : ""), l = text(edge(tr.doc, b, -1)), r = text(edge(tr.doc, b, 1));
    let x = 0, y = 0;
    while (x < l.length && l[l.length - 1 - x] === MARKER) x++;
    while (y < r.length && r[y] === MARKER) y++;
    tr.delete(b.a - x, b.b + y);
  }
  for (let round = 0; round < 2 * wanted.length + 4; round++) {
    const area = there(), has = { del: acrossBreaks(tr.doc, M.deletion, same, area), ins: acrossBreaks(tr.doc, M.insertion, same, area) }, at = new Map(breaksOf(tr.doc, area).map((b) => [b.left, b]));
    let fixed = false;
    for (const w of wanted) {
      if (w.join) continue;
      const b = at.get(now(w.left, -1));
      if (!b || b.right !== now(w.right, 1)) continue;
      const kind = ["del", "ins"].find((k) => !!over(has[k], b) !== w[k]);
      if (!kind) continue;
      const type = kind === "del" ? M.deletion : M.insertion, sides = [edge(tr.doc, b, -1), edge(tr.doc, b, 1)].map((n) => (n && n.marks.find((m) => m.type === type)) || null);
      if (w[kind]) {
        // (one change on both sides: a side's own, where it's by the one who deleted the break; else a mark of its own there)
        const own = w.owner && w.owner.type === type ? w.owner : null, by = own ? who(own) : author, mine = sides.find((m) => m && who(m) === by);
        const mark = mine || own || type.create({ id: (newest() || { attrs: { id: nextId(doc, tr.doc) } }).attrs.id });
        if (!(sides[1] && same(sides[1], mark))) tr.insert(b.b, schema.text(MARKER, [mark]));
        if (!(sides[0] && same(sides[0], mark))) tr.insert(b.a, schema.text(MARKER, [mark]));
      } else {
        // (two changes: the one just made here, else the one after it, gets an id of its own in its paragraph)
        const side = sides[0] && !sides[0].attrs.author ? -1 : 1, m = side < 0 ? sides[0] : sides[1];
        if (!m) continue;
        const $p = tr.doc.resolve(side < 0 ? b.a : b.b), id = nextId(doc, tr.doc), list = [];
        $p.parent.forEach((c, off) => { const x = c.marks.find((y) => y.type === type && same(y, m)); if (x) list.push([$p.start() + off, $p.start() + off + c.nodeSize, x]); });
        for (const [x, y, k] of list) tr.removeMark(x, y, k).addMark(x, y, type.create({ ...k.attrs, id }));
      }
      fixed = true;
      break;   // (the places have moved: looked at again)
    }
    if (!fixed) return;
  }
}
