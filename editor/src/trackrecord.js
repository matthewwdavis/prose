// What Track Changes records. The suggest-changes library has the switch, the marks and how they show;
// what a change becomes is worked out here, from what it did: the document before it and after it.
//
//   - Words deleted are crossed out where they stand; words put in come after them; each with who and when
//     and the change's number (changeids.js) in the very step that makes it. So a copy of the document
//     given these steps, a few at a time, never has a change with no name, or anyone else's.
//   - Your own words still waiting (a tracked insertion of yours) just go, or change, when you delete or
//     format them.
//   - Someone else's words still waiting stay, crossed out under your name, until someone accepts or
//     rejects: both marks are on them (settle.js says what each Accept and Reject then does).
//   - What someone crossed out stays theirs when someone else deletes across it.
//   - A change made beside one of your own, in the same paragraph, is part of it; beside someone else's,
//     never.
//   - A paragraph break has gone when the words deleted before it and after it are one change's, and was put
//     in when the words inserted either side of it are. Where there are none, a character of no width
//     (MARKER) stands for them; settle.js takes those out.
//   - A block's kind or settings changed (a paragraph made a heading) is on the block, with what it was.
//
// The library's own recording isn't used (it was, mended afterwards, until 23 Dec 2026): it gave a change the
// number of whatever it touched, and took that one's name off; it deleted a co-author's waiting words; its
// steps carried no names; formatting beside struck-out text could throw ("nodeSize of undefined"), as did a
// table's new row; and what one change put in and changed again was there twice.
// (Browser-free: the tests import it.)

import { isSuggestChangesEnabled, suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { Fragment, Slice } from "prosemirror-model";
import { NodeSelection, Selection, TextSelection } from "prosemirror-state";
import { ReplaceStep, ReplaceAroundStep, AddMarkStep, RemoveMarkStep, AddNodeMarkStep, RemoveNodeMarkStep, AttrStep, StepMap, Mapping } from "prosemirror-transform";
import { schema } from "./schema.js";
import { acrossBreaks, joinable, MARKER } from "./settle.js";
import { authorOf, newChangeId } from "./changeids.js";

const M = schema.marks, KINDS = [M.insertion, M.deletion, M.modification];

// With Track Changes OFF, what you delete is gone, but for a co-author's words still waiting: they stay,
// crossed out under your name, as with it on. The one place to change that: false, and they go as all else does
export const KEEP_WAITING_WHEN_OFF = true;

// (a change's own time: typed on within this long, it's still the same stretch)
const SAME_TIME = 10 * 60 * 1000;

const markOf = (n, type) => n.marks.find((m) => m.type === type) || null;
const struck = (n) => markOf(n, M.deletion);
const isObject = (n) => n.isBlock && (n.isAtom || !!n.type.spec.isolating);   // (a figure, a table, an equation…)
const isFront = (n) => n.type.name === "title" || n.type.name === "abstract";   // (kept beside the text in the file, where only their words can carry a change)
const onlyMarkers = (n) => n.isText && !n.text.replaceAll(MARKER, "");

// 1. The editor's dispatch, and the editor's own commands that record what they do. A change that couldn't be
// recorded is made as it was asked for, not tracked, and said (failed): never half of it, or an error
export function recordChanges(dispatch, getAuthor, failed = () => {}) {
  return function dispatchTransaction(tr) {
    let out = tr;
    if (!tr.getMeta("history$") && !tr.getMeta("collab$") && !("skip" in (tr.getMeta(suggestChangesKey) || {}))) {
      try { out = record(tr, this.state, getAuthor() || authorOf(this.state), isSuggestChangesEnabled(this.state)); } catch (e) { console.warn("Track Changes:", e); out = tr; failed(e); }
    }
    dispatch.call(this, out);
  };
}
export function recorded(tr, state, author = authorOf(state)) {
  try { return record(tr, state, author, true); } catch (e) { console.warn("Track Changes:", e); return tr; }
}

// 2. What a run of steps replaced, all told: [{fa, ta (in the document before), fb, tb (after)}], in order,
// none touching another
function replacedBy(steps, before, after) {
  let out = [];
  for (const step of steps) step.getMap().forEach((oldStart, oldEnd, newStart, newEnd) => {
    // (the step's earlier parts are in place already)
    const from = newStart, to = newStart + oldEnd - oldStart, more = newEnd - newStart - (oldEnd - oldStart);
    const before = out.filter((r) => r.tb < from), after = out.filter((r) => r.fb > to), on = out.slice(before.length, out.length - after.length);
    const last = before[before.length - 1], off = last ? last.ta - last.tb : 0;
    let r = { fa: from + off, ta: to + off, fb: from, tb: to };
    if (on.length) {
      const a = on[0], b = on[on.length - 1];
      r = { fa: Math.min(a.fa, a.fa - (a.fb - from)), ta: Math.max(b.ta, b.ta + (to - b.tb)), fb: Math.min(a.fb, from), tb: Math.max(b.tb, to) };
    }
    r.tb += more;
    out = [...before, r, ...after.map((x) => ({ ...x, fb: x.fb + more, tb: x.tb + more }))];
  });
  return out.map((r) => trimmed(r, before, after)).filter((r) => r.ta > r.fa || r.tb > r.fb);
}
// (an end or a start of a block that's there before and after isn't part of it: words deleted up to a paragraph's
// end can come as those and the end, with the end put back)
function trimmed({ fa, ta, fb, tb }, before, after) {
  while (ta > fa && tb > fb) {
    const a = before.resolve(ta).nodeBefore, b = after.resolve(tb).nodeBefore;
    if (!a || !b || a.isLeaf || b.isLeaf || ta - a.nodeSize >= fa || tb - b.nodeSize >= fb) break;
    ta--; tb--;
  }
  while (ta > fa && tb > fb) {
    const a = before.resolve(fa).nodeAfter, b = after.resolve(fb).nodeAfter;
    if (!a || !b || a.isLeaf || b.isLeaf || !a.sameMarkup(b) || fa + a.nodeSize <= ta || fb + b.nodeSize <= tb) break;
    fa++; fb++;
  }
  return { fa, ta, fb, tb };
}

// A block made another kind, or its settings changed (setNodeMarkup): its content as it is
const isMarkup = (s) => s instanceof ReplaceAroundStep && s.insert === 1 && s.slice.size === 2 && s.gapTo === s.to - 1 && s.gapFrom === s.from + 1 && s.structure;
// Words deleted, or typed over, from one kind of block into another (the title into a paragraph): the words left of
// the second are moved into the first, and an empty paragraph left where that has to be one
const isOver = (s, doc) => s instanceof ReplaceAroundStep && !isMarkup(s) && doc.resolve(s.gapFrom).parent.isTextblock;
const isText = (s) => s instanceof ReplaceStep || s instanceof AddMarkStep || s instanceof RemoveMarkStep;
const isKind = (s) => isMarkup(s) || s instanceof AttrStep || s instanceof AddNodeMarkStep || s instanceof RemoveNodeMarkStep;

export function record(tr, state, author, on = true) {
  if (!tr.docChanged || (!on && !(KEEP_WAITING_WHEN_OFF && takesWaiting(tr, author)) && !typedInTheirs(tr, author))) return tr;
  const r = new Recording(state, author, on);
  r.typed = isTyped(tr);
  for (let i = 0; i < tr.steps.length;) {
    const step = tr.steps[i], docs = (k) => tr.docs[k] || tr.doc;
    let j = i + 1;
    if (isText(step)) {
      while (j < tr.steps.length && isText(tr.steps[j])) j++;
      r.text(tr.steps.slice(i, j), docs(i), docs(j));
    } else if (on && isKind(step)) r.kind(step);
    else if (isOver(step, docs(i))) r.over(step, docs(i), docs(j));
    else if (on && step instanceof ReplaceAroundStep) r.blocks(step, docs(i), docs(j));
    else r.asIs(step);
    i = j;
  }
  return r.finish(tr);
}

// With Track Changes off: whether a change deletes someone else's words still waiting
function takesWaiting(tr, author) {
  return tr.steps.some((step, i) => {
    let any = false;
    if (step instanceof ReplaceStep && step.to > step.from) tr.docs[i].nodesBetween(step.from, step.to, (n) => { if (waitsFor(n, author)) any = true; return !any; });
    return any;
  });
}
// …or is typed among them. (The editor gives what's typed the marks of what's beside it: hers would be taken away
// with it when her words are rejected. Not what's pasted or dropped, which can be her own words moved)
const theirs = (n, author) => n.marks.filter((m) => (m.type === M.insertion || m.type === M.deletion) && m.attrs.author !== author);
const isTyped = (tr) => !tr.getMeta("paste") && !["paste", "drop", "cut"].includes(tr.getMeta("uiEvent"));
const flat = (slice) => !slice.openStart && !slice.openEnd && !!slice.content.childCount && slice.content.firstChild.isInline;
function typedInTheirs(tr, author) {
  return isTyped(tr) && tr.steps.some((step, i) => {
    if (!(step instanceof ReplaceStep) || !flat(step.slice)) return false;
    return !withoutBeside(step.slice, tr.docs[i], step.from, step.to, author).eq(step.slice);
  });
}
function withoutBeside(slice, doc, from, to, author) {
  if (!flat(slice)) return slice;
  const beside = [doc.resolve(from).nodeBefore, doc.resolve(from).nodeAfter, doc.resolve(to).nodeAfter].flatMap((n) => (n ? theirs(n, author) : [])), out = [];
  slice.content.forEach((n) => out.push(n.mark(n.marks.filter((m) => !beside.some((x) => x.eq(m))))));
  return new Slice(Fragment.fromArray(out), 0, 0);
}
// (a table or a footnote of your own, not accepted yet, that someone else has written in: it stays too, crossed out)
const holdsTheirs = (n, author) => { let has = false; n.descendants((c) => { if (waitsFor(c, author)) has = true; return !has; }); return has; };
const waitsFor = (n, author) => { const m = markOf(n, M.insertion); return !!m && m.attrs.author !== author; };

class Recording {
  constructor(state, author, on) {
    Object.assign(this, { state, author, on, tr: state.tr, date: new Date().toISOString() });
    this.kept = [];      // (what the document has here and the change as asked for hasn't: [[from, to]], struck out or a marker)
    this.left = [];      // (what it has and the document hasn't, crossed out words that came with what's put in: [[place, how much]])
    this.used = new Set();   // (the numbers of this change)
    this.looked = [];    // (where words were given another look: a break beside them is looked at too)
    this.apart = [];     // (where a stretch was deleted that a paragraph's end was put back in)
    this.whole = true;   // (nothing but text replaced and settings changed: the breaks can be looked at)
  }

  // Places in the change's own document, here: past what's kept there (side 1), or before it (-1)
  get map() {
    const ranges = [], all = [...this.left.map(([at, n]) => [at, at, n]), ...this.kept.map(([a, b]) => [a, b, 0])].sort((x, y) => x[0] - y[0] || y[2] - x[2]);
    let more = 0;
    for (const [from, to, less] of all) { ranges.push(from - more, less, to - from); more += to - from - less; }
    return new StepMap(ranges);
  }
  // (and a place here, in the change's own)
  back(pos) { return this.left.reduce((n, [at, less]) => (at < pos ? n + less : n), 0) + this.kept.reduce((p, [from, to]) => (from < pos ? p - (Math.min(to, pos) - from) : p), pos); }

  keep(from, to) {
    const out = [];
    for (const [a, b] of [...this.kept, [from, to]].sort((x, y) => x[0] - y[0])) { const last = out[out.length - 1]; if (last && a <= last[1]) last[1] = Math.max(last[1], b); else if (b > a) out.push([a, b]); }
    this.kept = out;
  }
  // (what's kept, carried through what's done here; put in at a place inside: around it)
  do(what) {
    const { tr } = this, n = tr.steps.length;
    what(tr);
    for (const map of tr.mapping.maps.slice(n)) {
      map.forEach((from, to, f, t) => { if (from === to) this.kept = this.kept.flatMap(([a, b]) => (a < from && b > from ? [[a, from], [from, b]] : [[a, b]])); });
      this.kept = this.kept.map(([a, b]) => [map.map(a, 1), map.map(b, -1)]).filter(([a, b]) => b > a);
      this.left = this.left.map(([at, n]) => [map.map(at, 1), n]);
    }
  }

  // This change's marks: its number is the one of your own change it's beside, else a new one
  mark(type, near = []) {
    const mine = near.filter(Boolean);
    if (!this.id) { this.id = mine.length ? mine[0].attrs.id : newChangeId(); this.used.add(this.id); }
    const same = mine.find((m) => m.type === type && m.attrs.id === this.id && Math.abs(Date.parse(m.attrs.date) - Date.parse(this.date)) < SAME_TIME);
    return same || type.create({ id: this.id, author: this.author, date: this.date });
  }
  own(n) { return n ? n.marks.find((m) => (m.type === M.deletion || (m.type === M.insertion && !struck(n))) && m.attrs.author === this.author) || null : null; }
  beside(from, to) { const { doc } = this.tr; return [this.own(doc.resolve(from).nodeBefore), this.own(doc.resolve(to).nodeAfter)]; }
  // (inside a block put in whole: whose)
  inNew(pos) { const $p = this.tr.doc.resolve(pos); for (let d = $p.depth; d > 0; d--) { const m = markOf($p.node(d), M.insertion); if (m) return m; } return null; }

  // Steps that change text: what they came to
  text(steps, before, after) {
    const changes = replacedBy(steps, before, after).map((r) => ({ ...r, look: false }));
    const looks = this.looks(steps, changes, before, after);
    for (const c of [...changes, ...looks].sort((x, y) => y.fa - x.fa || y.ta - x.ta)) {
      this.id = null;
      if (c.look) this.look(c, after); else this.replace(c, before, after);
    }
  }

  // A stretch replaced: what's there crossed out, the new words after it
  replace({ fa, ta, fb, tb }, before, after, slice = after.slice(fb, tb), asItIs = false) {
    const { tr, map } = this;
    let from = map.map(fa, 1), to = ta > fa ? map.map(ta, -1) : from;
    const near = this.beside(from, to), n = tr.steps.length, ends = this.on && !asItIs && to > from && slice.openStart !== slice.openEnd ? unevenEnds(slice) : null;
    // (from a place in a paragraph to one between two, or the other way: the break isn't deleted, unless you put it
    // in, and each end's new words go to their own side of it)
    const apart = !!ends && !this.myBreak(from, to);
    if (to > from) { if (this.on) this.strike(from, to, near, apart); else this.cut(from, to); }
    if (ends) {
      if (apart) this.apart.push(fa);
      const [left, right] = ends.map((words) => new Slice(words, 0, 0));
      let less = slice.size;
      for (const [words, pos] of [[right, tr.mapping.slice(n).map(to, 1)], [left, from]]) {
        const at = this.place(pos), put = words.size && tr.doc.resolve(at).parent.isTextblock ? this.news(words, this.mark(M.insertion, [...near, ...this.beside(at, at)]), tr.doc.resolve(at)) : words;
        if (put.size) this.do((t) => t.replace(at, at, put));
        less -= put.size;
      }
      this.left.push([tr.mapping.slice(n).map(to, 1), less]);
      return;
    }
    to = tr.mapping.slice(n).map(to, 1);
    if (!slice.size) return;
    const at = this.place(to), $at = tr.doc.resolve(at), hers = this.inNew(at), size = tr.doc.content.size;
    let put = slice;
    if (this.on) {
      const mark = hers && hers.attrs.author === this.author ? null : this.mark(M.insertion, [...near, ...this.beside(at, at)]);
      put = asItIs ? marked(slice, mark) : this.news(slice, mark, $at, [before.resolve(fa).nodeBefore, before.resolve(ta).nodeAfter].map((n) => n && struck(n)));
    }
    else if (this.typed) put = withoutBeside(slice, before, fa, ta, this.author);
    if (!put.size) { this.left.push([at, slice.size]); return; }   // (all of it crossed out where it came from: what comes after is that much earlier here)
    this.do((t) => t.replace(at, at, put));
    if (tr.doc.content.size === size) throw new Error("what was put in has no place there");
    // (the marks for a break aren't in the change as asked for)
    const end = tr.mapping.maps[tr.mapping.maps.length - 1].map(at, 1), less = slice.size - (end - at - (this.on ? this.markersIn(at, end) : 0));
    if (less > 0) this.left.push([end, less]);
  }

  myBreak(from, to) {
    let any = false;
    this.tr.doc.nodesBetween(from, to, (n) => { if (n.isText && n.text.includes(MARKER) && markOf(n, M.insertion)?.attrs.author === this.author) any = true; return !any; });
    return any;
  }

  markersIn(from, to) {
    let size = 0;
    this.tr.doc.nodesBetween(from, to, (n, pos) => {
      if (n.isText && pos >= from && pos + n.nodeSize <= to && onlyMarkers(n) && markOf(n, M.insertion)) { this.keep(pos, pos + n.nodeSize); size += n.nodeSize; }
      return true;
    });
    return size;
  }

  // Crossed out: your own new words go, someone else's stay. whole: a block that's all in it, as a block
  strike(from, to, near, whole = false) {
    const { tr } = this, { doc } = tr, gone = [], runs = [], blocks = [];
    let already = false;
    const add = (list, a, b, inside) => { const last = list[list.length - 1]; if (last && last[1] === a && last[2] === inside) last[1] = b; else list.push([a, b, inside]); };
    const range = doc.resolve(from).blockRange(doc.resolve(to)), exact = !!range && range.start === from && range.end === to;
    doc.nodesBetween(from, to, (n, pos, parent) => {
      const a = Math.max(from, pos), b = Math.min(to, pos + n.nodeSize), all = pos >= from && pos + n.nodeSize <= to;
      const ins = markOf(n, M.insertion), mine = ins && ins.attrs.author === this.author && !holdsTheirs(n, this.author);
      if (struck(n) && !(mine && (all || n.isText))) { already = true; return false; }
      if (n.isInline) {
        if (!n.isText && !all) return true;   // (a part of a footnote)
        if (mine || (!ins && this.inNew(pos)?.attrs.author === this.author)) add(gone, a, b, parent); else add(runs, a, b, parent);
        return false;
      }
      if (!all) return true;
      if (mine) { add(gone, a, b, parent); return false; }
      // (whole blocks, where that's all that's deleted, and a figure, a table or an equation among the words)
      if (!isFront(n) && (isObject(n) || whole || (exact && parent === range.parent)) && parent.type.allowsMarkType(M.deletion)) { blocks.push(pos); return false; }
      return true;
    });
    // (a table's empty row or column: nothing to cross out, and it can't carry the mark: it goes)
    if (exact && !already && !gone.length && !runs.length && !blocks.length && !range.parent.type.allowsMarkType(M.deletion)) { this.do((t) => t.delete(from, to)); return; }
    const mark = runs.length || blocks.length ? this.mark(M.deletion, near) : null;
    for (const [a, b] of runs) this.do((t) => t.step(new AddMarkStep(a, b, mark)));
    for (const pos of blocks) this.do((t) => t.addNodeMark(pos, mark));
    const n = tr.steps.length;
    for (const [a, b] of gone.reverse()) this.do((t) => t.delete(a, b));
    const end = tr.mapping.slice(n).map(to, -1);
    if (end > from) this.keep(from, end);
  }

  // Track Changes off: all of it goes but someone else's words still waiting, which are crossed out
  cut(from, to) {
    const { tr } = this, { doc } = tr, stay = [], runs = [], blocks = [], near = this.beside(from, to);
    doc.nodesBetween(from, to, (n, pos, parent) => {
      const a = Math.max(from, pos), b = Math.min(to, pos + n.nodeSize), ins = markOf(n, M.insertion);
      // (a whole table or footnote that they've written in stays whole)
      if (KEEP_WAITING_WHEN_OFF && a === pos && b === pos + n.nodeSize && !n.isLeaf && (n.isInline || isObject(n)) && parent.type.allowsMarkType(M.deletion) && !waitsFor(n, this.author) && holdsTheirs(n, this.author)) {
        stay.push([a, b, this.mark(M.insertion, near)]);
        if (!struck(n)) (n.isInline ? runs : blocks).push([a, b]);
        return false;
      }
      if (!KEEP_WAITING_WHEN_OFF || !waitsFor(n, this.author) || (!n.isText && (a > pos || b < pos + n.nodeSize))) return !n.isInline || !n.isLeaf;
      const last = stay[stay.length - 1];
      // (with the paragraph break they put in between two of them)
      if (last && (last[1] === a || (last[2].attrs.id === ins.attrs.id && last[2].attrs.author === ins.attrs.author && joinable(doc, last[1], a) && !doc.textBetween(last[1], a, "", "x")))) last[1] = b; else stay.push([a, b, ins]);
      if (!struck(n)) (n.isInline ? runs : blocks).push([a, b]);
      return false;
    });
    const mark = runs.length || blocks.length ? this.mark(M.deletion, near) : null;
    for (const [a, b] of runs) this.do((t) => t.step(new AddMarkStep(a, b, mark)));
    for (const [pos] of blocks) this.do((t) => t.addNodeMark(pos, mark));
    for (const [a, b] of stay) this.keep(a, b);
    for (let k = stay.length; k >= 0; k--) { const a = k ? stay[k - 1][1] : from, b = k < stay.length ? stay[k][0] : to; if (b > a) this.do((t) => t.delete(a, b)); }
  }

  // Where new words go: not among words crossed out, but after them (and past a break that has gone with them)
  place(pos) {
    const { doc } = this.tr;
    for (;;) {
      const $p = doc.resolve(pos);
      if (!$p.parent.isTextblock) return pos;
      if ($p.nodeAfter) { if (!struck($p.nodeAfter)) return pos; pos += $p.nodeAfter.nodeSize; continue; }
      if (!$p.nodeBefore || !struck($p.nodeBefore)) return pos;
      let next = Selection.findFrom(doc.resolve($p.after()), 1, true);
      while (next && !next.$from.parent.childCount) next = Selection.findFrom(doc.resolve(next.$from.after()), 1, true);
      const over = next && acrossBreaks(doc, M.deletion, sameChange, { from: $p.before(), to: next.$from.after() }).find((r) => r.from <= pos && r.to > pos);
      if (!over) return pos;
      pos = over.to;
    }
  }

  // What's put in, as this change's: words crossed out there don't come along, nor anyone else's changes.
  // (typed among words crossed out (over: whose), it has their marks from the editor: that's new all the same)
  news(slice, mark, $at, over = []) {
    const out = (n) => { const m = struck(n); return !!m && !over.some((x) => x && x.eq(m)); };
    // (whole: inside a block, or a footnote, that's new itself: its words need no mark of their own)
    const walk = (content, left, right, type, whole) => {
      const list = [], can = mark && !whole && type.allowsMarkType(M.insertion), last = content.childCount - 1;
      content.forEach((n, _, i) => {
        const l = i === 0 && left > 0, r = i === last && right > 0, is = looksOf(n);
        if (l || r) {
          // (an open end joins the paragraph it's put in, and is as new as that is; a table's note, whose list takes no
          // marks, isn't said to be)
          const at = r ? $at.node($at.depth - right + 1) : null;
          list.push(n.type.create(n.attrs, walk(n.content, l ? left - 1 : 0, r ? right - 1 : 0, n.type, whole), at ? at.marks.filter((m) => KINDS.includes(m.type) && type.allowsMarkType(m.type)).reduce((set, m) => m.addToSet(set), is) : is));
          return;
        }
        if (out(n) && (n.isInline || content.childCount > 1)) return;
        const marks = can ? mark.addToSet(is) : is;
        if (n.isText) { const text = n.text.replaceAll(MARKER, ""); if (text) list.push(schema.text(text, marks)); return; }
        const inside = walk(n.content, 0, 0, n.type, whole || !!can);
        list.push(n.type.create(n.attrs, n.type.validContent(inside) ? inside : n.content, marks));
      });
      return Fragment.fromArray(list);
    };
    let content = walk(slice.content, slice.openStart, slice.openEnd, $at.node($at.depth - slice.openStart).type, false);
    if (mark) content = ended(ended(content, slice.openStart, -1, mark), slice.openEnd, 1, mark);
    return new Slice(content, slice.openStart, slice.openEnd);
  }

  // (what's moved stays where it is: with the deletion accepted, the two are one)
  over({ from, to, gapFrom, gapTo, insert, slice }, before, after) {
    this.id = null;
    const end = this.map.map(gapTo, 1), n = this.tr.steps.length;
    this.replace(trimmed({ fa: from, ta: gapFrom, fb: from, tb: from + insert }, before, after), before, after);
    const less = slice.size - insert - (to - gapTo);
    if (less > 0) this.left.push([this.tr.mapping.slice(n).map(end, 1), less]);
  }

  // Formatting: the words that got another look. [{fa, ta, fb, tb, look}], each in one paragraph
  looks(steps, changes, before, after) {
    let at = [];
    for (const s of steps) {
      const map = s.getMap();
      at = at.map(([a, b]) => [map.map(a, 1), map.map(b, -1)]).filter(([a, b]) => b > a);
      if (!(s instanceof ReplaceStep)) at.push([s.from, s.to]);
    }
    const out = [], places = [];
    for (const [a, b] of at.sort((x, y) => x[0] - y[0])) { const last = places[places.length - 1]; if (last && a <= last[1]) last[1] = Math.max(last[1], b); else places.push([a, b]); }
    // (what was put in has its look already)
    const isNew = (x, y) => changes.some((c) => c.fb <= x && c.tb >= y), delta = (p) => changes.reduce((d, c) => (c.tb <= p ? c.ta - c.tb : d), 0);
    const add = (a, b, d, parent) => {
      const last = out[out.length - 1];
      if (last && last.tb === a && last.ta === a + d && last.parent === parent) { last.ta = b + d; last.tb = b; } else out.push({ fa: a + d, ta: b + d, fb: a, tb: b, look: true, parent });
    };
    for (const [a, b] of places) after.nodesBetween(a, b, (n, pos, parent) => {
      if (!n.isInline) return true;
      const end = pos + n.nodeSize;
      if (!n.isText) {
        if (isNew(pos, end)) return false;
        const was = before.nodeAt(pos + delta(pos));
        if (!was || sameLook(was, n)) return true;
        add(pos, end, delta(pos), parent);
        return false;
      }
      const from = Math.max(a, pos), to = Math.min(b, end), cuts = [from, to, ...changes.flatMap((c) => [c.fb, c.tb]).filter((p) => p > from && p < to)].sort((x, y) => x - y);
      for (let k = 1; k < cuts.length; k++) {
        const x = cuts[k - 1], y = cuts[k], d = delta(x);
        if (y > x && !isNew(x, y)) before.nodesBetween(x + d, y + d, (o, p) => { if (o.isText && !sameLook(o, n)) add(Math.max(p, x + d) - d, Math.min(p + o.nodeSize, y + d) - d, d, parent); return true; });
      }
      return false;
    });
    return out;
  }

  // Words given another look: your own new words just take it; others are replaced by themselves in it
  look({ fa, ta, fb }, after) {
    const { tr, map } = this, from = map.map(fa, 1), to = map.map(ta, -1), todo = [];
    tr.doc.nodesBetween(from, to, (n, pos, parent) => {
      if (!n.isInline) return true;
      const a = Math.max(from, pos), b = Math.min(to, pos + n.nodeSize), last = todo[todo.length - 1];
      if (!n.isText && (a > pos || b < pos + n.nodeSize)) return true;   // (words in a footnote)
      if (struck(n) || b <= a || onlyMarkers(n)) return false;
      const just = !this.on || (markOf(n, M.insertion) || this.inNew(pos))?.attrs.author === this.author;
      if (last && last.b === a && last.just === just && last.parent === parent) last.b = b; else todo.push({ a, b, just, parent });
      return false;
    });
    if (todo.some((x) => !x.just)) this.looked.push({ fa, ta: fa }, { fa: ta, ta });
    for (const x of todo) x.words = after.slice(this.back(x.a) + fb - fa, this.back(x.b) + fb - fa);
    for (const { a, b, just, words } of todo.reverse()) {
      if (just) { this.relook(a, words); continue; }
      this.id = null;
      const near = this.beside(a, b), mark = this.mark(M.deletion, near);
      this.do((t) => t.step(new AddMarkStep(a, b, mark)));
      const at = this.place(b), put = this.news(words, this.mark(M.insertion, [...near, ...this.beside(at, at)]), tr.doc.resolve(at));
      this.keep(a, b);
      if (put.size) this.do((t) => t.replace(at, at, put));
    }
  }

  relook(at, words) {
    words.content.forEach((n, shift) => {
      const from = at + shift, to = from + n.nodeSize, look = looksOf(n);
      this.do((t) => {
        const off = [], on = [];
        t.doc.nodesBetween(from, to, (c, pos) => {
          if (!c.isInline) return true;
          const a = Math.max(from, pos), b = Math.min(to, pos + c.nodeSize), was = looksOf(c);
          for (const m of was) if (!m.isInSet(look)) off.push([a, b, m]);
          for (const m of look) if (!m.isInSet(was)) on.push([a, b, m]);
          return false;
        });
        for (const [a, b, m] of off) t.removeMark(a, b, m);
        for (const [a, b, m] of on) t.addMark(a, b, m);
      });
    });
  }

  // Blocks made a list, lifted out of one…: the blocks as they were crossed out, and as they are now after
  // them, with everyone's waiting changes in both
  blocks(step, before, after) {
    this.whole = false;
    const map = step.getMap(), $b = after.resolve(map.map(step.from, -1)), range = $b.blockRange(after.resolve(map.map(step.to, 1)));
    if (!range) return this.asIs(step);
    // (as far out as whole blocks go on both sides, and can carry the marks; outside it, the two are the same)
    let [fb, tb] = [range.start, range.end], [fa, ta] = [map.invert().map(fb, -1), map.invert().map(tb, 1)];
    const out = (doc, f, t) => { const $f = doc.resolve(f), $t = doc.resolve(t), d = $f.sharedDepth(t); return [$f.depth > d ? f - $f.before(d + 1) : 0, $t.depth > d ? $t.after(d + 1) - t : 0]; };
    for (;;) {
      const a = out(before, fa, ta), b = out(after, fb, tb), l = Math.max(a[0], b[0]), r = Math.max(a[1], b[1]);
      if (l || r) { fa -= l; fb -= l; ta += r; tb += r; continue; }
      const $a = before.resolve(fa), $t = before.resolve(ta);
      if ($a.parent.type.allowsMarkType(M.deletion) && !$a.parent.isTextblock) break;
      if (!$a.depth) return this.asIs(step);
      const up = fa - $a.before(), down = $t.after() - ta;
      fa -= up; fb -= up; ta += down; tb += down;
    }
    this.id = null;
    this.replace({ fa, ta, fb, tb }, before, after, new Slice(after.slice(fb, tb).content, 0, 0), true);
  }

  asIs(step) {
    if (step instanceof ReplaceStep || step instanceof ReplaceAroundStep) this.whole = false;
    const mapped = step.map(new Mapping([this.map]));
    if (mapped) this.do((t) => t.step(mapped));
  }

  // A block's kind, settings or marks changed: on the block, with what they were
  kind(step) {
    const pos = this.map.map(step.pos ?? step.from, 1), { doc } = this.tr, node = doc.nodeAt(pos);
    if (!node) return;
    if (!doc.resolve(pos).parent.type.allowsMarkType(M.modification)) { this.asIs(step); return; }
    this.id = null;
    let type = node.type, attrs = node.attrs, marks = node.marks.filter((m) => !KINDS.includes(m.type)), mods = node.marks.filter((m) => KINDS.includes(m.type));
    const say = (what, key, previousValue, newValue) => {
      const mine = mods.filter((m) => m.type === M.modification && m.attrs.type === what && m.attrs.attrName === key && m.attrs.author === this.author), last = mods.filter((m) => m.type === M.modification && m.attrs.type === what && m.attrs.attrName === key).pop();
      // (changed again by you, nobody else in between: one change, from what it was first)
      const had = last && mine.includes(last) ? last : null, was = had ? had.attrs.previousValue : previousValue;
      if (had) mods = mods.filter((m) => m !== had);
      if (JSON.stringify(was ?? null) === JSON.stringify(newValue ?? null)) return;
      if (had) this.id = had.attrs.id;
      this.used.add(this.id ||= newChangeId());
      mods = [...mods, M.modification.create({ id: this.id, author: this.author, date: this.date, type: what, attrName: key, previousValue: was, newValue })];
    };
    const setMarks = (next) => {
      for (const m of marks) if (!m.isInSet(next)) say("mark", m.type.name, m.toJSON(), next.find((x) => x.type === m.type)?.toJSON() ?? null);
      for (const m of next) if (!m.isInSet(marks) && !marks.some((x) => x.type === m.type)) say("mark", m.type.name, null, m.toJSON());
      marks = next;
    };
    const setAttrs = (next) => { for (const k of Object.keys(next)) if (JSON.stringify(next[k]) !== JSON.stringify(attrs[k]) && k in attrs) say("attr", k, attrs[k], next[k]); };
    if (step instanceof AttrStep) { const next = { ...attrs, [step.attr]: step.value }; setAttrs(next); attrs = next; } else if (step instanceof AddNodeMarkStep) setMarks(step.mark.addToSet(marks));
    else if (step instanceof RemoveNodeMarkStep) setMarks(step.mark.removeFromSet(marks));
    else {
      const now = step.slice.content.firstChild;
      if (now.type !== type) say("nodeType", null, type.name, now.type.name);
      // (settings only the old kind has: kept for if it's put back)
      for (const k of Object.keys(attrs)) if (!(k in now.attrs)) say("attr", k, attrs[k], null);
      setAttrs(now.attrs);
      setMarks(now.marks.filter((m) => !KINDS.includes(m.type)));
      type = now.type;
      attrs = now.attrs;
    }
    this.do((t) => t.setNodeMarkup(pos, type, attrs, mods.reduce((set, m) => m.addToSet(set), marks)));
  }

  finish(asked) {
    const { tr, state, on } = this;
    const cuts = replacedBy(asked.steps.filter((x) => !isKind(x)), state.doc, asked.doc);
    if (on && this.whole) mendBreaks(this, state.doc, [...cuts, ...this.looked]);
    // The cursor: after what was typed; before what Backspace crossed out, after a selection that was, and
    // after what Delete did (pressed again, it takes the next letter)
    const only = cuts.length > 0 && cuts.every((c) => c.fb === c.tb);
    if (asked.selectionSet || (state.selection.empty && only)) {
      const forward = cuts.length === 1 && cuts[0].fa === state.selection.from;
      const side = state.selection.empty && only && !forward ? -1 : 1, { map } = this, to = (p) => map.map(p, side), sel = asked.selection;
      if (sel instanceof TextSelection) tr.setSelection(TextSelection.between(tr.doc.resolve(to(sel.anchor)), tr.doc.resolve(to(sel.head))));
      else if (sel instanceof NodeSelection && tr.doc.nodeAt(map.map(sel.from, 1)) && NodeSelection.isSelectable(tr.doc.nodeAt(map.map(sel.from, 1)))) tr.setSelection(NodeSelection.create(tr.doc, map.map(sel.from, 1)));
      else tr.setSelection(sel.map(tr.doc, new Mapping([map])));
    }
    if (asked.scrolledIntoView) tr.scrollIntoView();
    if (asked.storedMarksSet) tr.setStoredMarks(asked.storedMarks);
    for (const [key, value] of Object.entries(asked.meta)) tr.setMeta(key, value);
    tr.time = asked.time;
    return tr;
  }
}

const looksOf = (n) => n.marks.filter((m) => !KINDS.includes(m.type));
const sameLook = (a, b) => { const x = looksOf(a), y = looksOf(b); return x.length === y.length && x.every((m) => m.isInSet(y)); };
const sameChange = (a, b) => a.attrs.id === b.attrs.id && a.attrs.author === b.attrs.author;

// A slice open further on one side than the other, with nothing in it but the words at its open ends: those. Else null
function unevenEnds({ content, openStart, openEnd }) {
  const words = (frag, open, side) => { let n = null, f = frag; for (let d = open; d > 0; d--) { n = side < 0 ? f.firstChild : f.lastChild; if (!n || (d > 1 && n.childCount > 1)) return null; f = n.content; } return !n || n.isTextblock ? (n ? n.content : Fragment.empty) : null; };
  const left = words(content, openStart, -1), right = words(content, openEnd, 1);
  if (!left || !right || content.childCount > (openStart > 0) + (openEnd > 0)) return null;
  return [left, right];
}

// Whole blocks, their contents as they are, put in by this change
const marked = (slice, mark) => {
  if (!mark) return slice;
  const out = [];
  slice.content.forEach((n) => out.push(n.mark(mark.addToSet(n.marks.filter((m) => m.type !== M.deletion && m.type !== M.insertion)))));
  return new Slice(Fragment.fromArray(out), slice.openStart, slice.openEnd);
};

// An open end with no words in it (Return pressed): the character of no width that says the break is new
function ended(content, open, side, mark) {
  const i = side < 0 ? 0 : content.childCount - 1, n = content.maybeChild(i);
  if (!n || open < 1) return content;
  if (n.isTextblock) return n.childCount || !n.type.allowsMarkType(mark.type) ? content : content.replaceChild(i, n.copy(Fragment.from(schema.text(MARKER, [mark]))));
  return content.replaceChild(i, n.copy(ended(n.content, open - 1, side, mark)));
}

// 3. The paragraph breaks. A document's paragraphs (headings, legends…) one after another, and the breaks between them: {left, right}
// (places outside each, which is what they're known by after a change), {a, b} (the end of one's text and
// the start of the next's). None where something else is between (an equation), but what's in one of gone
function breaksOf(doc, part, gone = []) {
  const out = [];
  let last = null;
  doc.nodesBetween(part.from, part.to, (n, pos) => {
    if (struck(n)) return false;   // (crossed out whole: the break goes past it)
    if (isObject(n) && gone.some((r) => r.from <= pos && r.to >= pos + n.nodeSize)) return false;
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

// The part of the document a change can reach: the paragraphs it's in, and as far as the next with words
// in it on each side (a long document's typing costs no more than a short one's)
const LETTERLESS = (n) => !n.textContent.replaceAll(MARKER, "");
const backTo = (tr, i) => (pos, side) => { for (let k = i - 1; k >= 0; k--) pos = tr.steps[k].getMap().invert().map(pos, side); return pos; };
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

// What the marks have to say about each break there was: that it's deleted, if it was or is now; that it was put
// in, if it was and is there still. Whatever was typed or deleted beside it
const edge = (doc, brk, side) => { const $p = doc.resolve(side < 0 ? brk.a : brk.b); return side < 0 ? $p.nodeBefore : $p.nodeAfter; };
function mendBreaks(rec, doc, cuts) {
  if (!cuts.length) return;
  const { tr, author, used } = rec, deleted = cuts.map((c) => ({ from: c.fa, to: rec.apart.includes(c.fa) ? c.fa : c.ta })), part = reach(doc, deleted, tr);
  const now = (pos, side) => tr.mapping.map(pos, side), there = () => ({ from: now(part.from, -1), to: now(part.to, 1) });
  const was = { del: acrossBreaks(doc, M.deletion, sameChange, part), ins: acrossBreaks(doc, M.insertion, sameChange, part) };
  const over = (list, b) => list.find((r) => r.from <= b.a && r.to >= b.b);
  const wanted = breaksOf(doc, part, deleted).map((b) => {
    const cut = !!over(deleted, b), ins = over(was.ins, b), del = over(was.del, b), mine = !!ins && ins.mark.attrs.author === author;
    return { left: b.left, right: b.right, del: !!del || (cut && !mine), ins: !!ins && !(cut && mine), join: cut && mine, by: { del: del && del.mark, ins: ins && ins.mark } };
  });
  for (const w of wanted.filter((x) => x.join).reverse()) {   // (a break of yours put in and now deleted: never there)
    const b = breaksOf(tr.doc, there()).find((x) => x.left === now(w.left, -1) && x.right === now(w.right, 1));
    if (!b) continue;
    // (your marks for it too)
    const text = (n) => (n && n.isText && !struck(n) && markOf(n, M.insertion)?.attrs.author === author ? n.text : ""), l = text(edge(tr.doc, b, -1)), r = text(edge(tr.doc, b, 1));
    let x = 0, y = 0;
    while (x < l.length && l[l.length - 1 - x] === MARKER) x++;
    while (y < r.length && r[y] === MARKER) y++;
    // (the marks beside it that weren't asked for: what comes after is that much earlier here)
    const from = b.a - x, to = b.b + y, less = rec.kept.reduce((n, [p, q]) => n - Math.max(0, Math.min(q, to) - Math.max(p, from)), to - from);
    rec.do((t) => t.delete(from, to));
    if (less > 0) rec.left.push([from, less]);
  }
  // (this change's mark for a break: the number it gave what it deleted)
  const newest = () => { let got = null; const { from, to } = there(); tr.doc.nodesBetween(from, to, (n) => { for (const m of n.marks) if (used.has(m.attrs.id) && m.attrs.author === author && m.type === M.deletion) got = m; return true; }); return got; };
  for (let round = 0; round < 2 * wanted.length + 4; round++) {
    const area = there(), has = { del: acrossBreaks(tr.doc, M.deletion, sameChange, area), ins: acrossBreaks(tr.doc, M.insertion, sameChange, area) }, at = new Map(breaksOf(tr.doc, area).map((b) => [b.left, b]));
    let fixed = false;
    for (const w of wanted) {
      if (w.join) continue;
      const b = at.get(now(w.left, -1));
      if (!b || b.right !== now(w.right, 1)) continue;
      // (said by whoever did it: someone else's words on both sides of a break you put in among them say it's new
      // too, but only until they take those back)
      const said = (k) => { const got = over(has[k], b), own = w.by[k]; return !!got && !(w[k] && own && got.mark.attrs.author !== own.attrs.author); };
      const kind = ["del", "ins"].find((k) => said(k) !== w[k]);
      if (!kind) continue;
      const type = kind === "del" ? M.deletion : M.insertion, nodes = [edge(tr.doc, b, -1), edge(tr.doc, b, 1)], sides = nodes.map((n) => (n && markOf(n, type)) || null);
      if (w[kind]) {
        // (one change on both sides: a side's own, where it's by the one who deleted the break; else a mark of its own there)
        const own = w.by[kind] || null, by = own ? own.attrs.author : author, mine = sides.find((m) => m && m.attrs.author === by);
        rec.id = null;
        const mark = mine || own || newest() || rec.mark(type);
        // (a break someone put in that someone else deletes: one marker says both, as only one can be beside it)
        const other = kind === "del" ? "ins" : "del", two = other === "del" ? M.deletion : M.insertion;
        const put = (pos, i) => {
          const n = nodes[i], at = i ? pos : pos - 1, is = n && n.isText && n.text[i ? 0 : n.text.length - 1] === MARKER && !markOf(n, type);
          if (is) { rec.do((t) => t.step(new AddMarkStep(at, at + 1, mark))); return; }
          const too = w[other] && n ? markOf(n, two) : null;
          rec.do((t) => t.insert(pos, schema.text(MARKER, too ? too.addToSet([mark]) : [mark])));
          rec.keep(pos, pos + 1);
        };
        if (!(sides[1] && sameChange(sides[1], mark))) put(b.b, 1);
        if (!(sides[0] && sameChange(sides[0], mark))) put(b.a, 0);
      } else {
        // (two changes: the one just made here, else the one after it, gets a number of its own in its paragraph)
        const side = sides[0] && used.has(sides[0].attrs.id) ? -1 : 1, m = side < 0 ? sides[0] : sides[1];
        if (!m) continue;
        const $p = tr.doc.resolve(side < 0 ? b.a : b.b), id = newChangeId(), list = [];
        if (used.has(m.attrs.id)) used.add(id);
        $p.parent.forEach((c, off) => { const x = markOf(c, type); if (x && sameChange(x, m)) list.push([$p.start() + off, $p.start() + off + c.nodeSize, x]); });
        for (const [x, y, k] of list) rec.do((t) => t.removeMark(x, y, k).addMark(x, y, type.create({ ...k.attrs, id })));
      }
      fixed = true;
      break;   // (the places have moved: looked at again)
    }
    if (!fixed) return;
  }
}
