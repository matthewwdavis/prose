// A co-author's version combined by itself (sharing.js): what goes around combine.js, which merges the
// words, how they look, figures, tables and the Supplementary Information. Before it, the version both
// started from is read with its tracked changes taken as made, as the co-author's is, so a change still
// waiting for its Accept or Reject in both stays waiting, however often the document goes back and
// forth; and a comment you've deleted is left out of theirs. (What a word still waiting for you comes to,
// when its writer or someone else changes it, is Combine's own work: merge3.js.)
// After it: every word, figure, citation and equation new in theirs is looked for in the result and its
// notes (missing below); one that isn't there and nothing is combined by itself.
// The result then goes in place only where it differs, so the cursor and the page stay where they are,
// and SharedStep goes with it in the same undo step, so taking it back takes back what isn't in the text.
// (Browser-free: tests/sharedmerge.test.mjs.)

import { Fragment } from "prosemirror-model";
import { Step, StepMap, StepResult, ReplaceStep, Transform, insertPoint } from "prosemirror-transform";
import { schema } from "./schema.js";
import { combineOne } from "./combine.js";
import { clean as cleanCopy } from "./submission.js";
import { lineUp } from "./lineup.js";
import { smallest } from "./smallsteps.js";

const N = schema.nodes, M = schema.marks;
const json = (v) => JSON.stringify(v ?? null);
const gone = (n) => n.marks.some((m) => m.type === M.deletion);

// 1. Lists lined up (lineup.js), and the smallest steps from one document to another
export { lineUp };

// 2. A document's paragraphs, headings, captions, as words with their places (struck-out ones aside)
function blocksOf(doc) {
  const out = [];
  doc.descendants((n, pos) => {
    if (gone(n)) return false;
    if (!n.isTextblock) return true;
    const words = [];
    n.forEach((c, off) => {
      if (gone(c)) return;
      const at = pos + 1 + off;
      if (!c.isText) { words.push({ key: `${c.type.name}${json(c.attrs)}`, from: at, to: at + c.nodeSize, marks: c.marks }); return; }
      for (const w of c.text.matchAll(/[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu)) words.push({ key: w[0], from: at + w.index, to: at + w.index + w[0].length, marks: c.marks });
    });
    out.push({ node: n, pos, words, text: `${n.type.name}|${words.map((w) => w.key).join("")}` });
    return false;
  });
  return out;
}

// Two paragraphs that a deletion still waiting runs across are one when it's taken as made, and two as long as it
// waits. Where it waits in all three, the paragraph's end is left alone in the two that are read with their changes
// made: what's struck out on each side of it goes, and the end stays, so they're the paragraphs yours has. (Run
// together, what was typed in the second one brought the words of the first with it, a second time: 24 Dec 2026.)
const struck = (n) => (n && n.marks.find((m) => m.type === M.deletion)) || null;
// (the authors' block, made from Document Info, is in the window alone and never in a file: between two paragraphs, it's no
// part of either's text. And a deletion that runs across an empty paragraph has both its sides still where someone has
// typed in that one since)
const edge = (n, by) => (n?.isTextblock && struck(by > 0 ? n.lastChild : n.firstChild))?.attrs?.id;
function endAt(n, i, by) {   // the paragraph's end after (by: 1) or before (-1) the i-th in n, struck out on both sides: its two ids
  const id = edge(n.child(i), by);
  for (let k = i + by, next = true; id !== undefined && k >= 0 && k < n.childCount; k += by) {
    const c = n.child(k), other = edge(c, -by);
    if (c.type === N.author_block) continue;
    if (!c.isTextblock) break;
    if (other !== undefined && (next || other === id)) return by > 0 ? `${id}|${other}` : `${other}|${id}`;
    next = false;
  }
  return null;
}
// (the words struck out beside an end: a few, enough to tell it by where the deletion has another id in one of them, made
// again with more in it)
function wordsAt(n, by) {
  let t = "";
  for (let i = by > 0 ? n.childCount - 1 : 0; t.length < 8 && struck(n.maybeChild(i)); i -= by) { const w = n.child(i).text || "\ufffc"; t = by > 0 ? w + t : t + w; }
  return by > 0 ? t.slice(-8) : t.slice(0, 8);
}
function struckEnds(doc) {   // the paragraphs' ends that wait to be deleted ({name: the changes' ids on each side, words}), and each side alone
  const ends = [], sides = new Set(), look = (n) => {
    if (n.isTextblock) return;
    n.forEach((c, _, i) => {
      look(c);
      const [l, r] = [edge(c, 1), edge(c, -1)], name = endAt(n, i, 1);
      if (l !== undefined) sides.add(`${l}|`);
      if (r !== undefined) sides.add(`|${r}`);
      if (!name) return;
      let next = i + 1;
      while (`${l}|${edge(n.child(next), -1)}` !== name) next++;
      ends.push({ name, sides: [`${l}|`, `|${name.split("|")[1]}`], words: [wordsAt(c, 1), wordsAt(n.child(next), -1)] });
    });
  };
  look(doc);
  return { ends, sides };
}
// Those that all three have, by name in the version both know and in theirs. One that waits in the version and has only one
// side still waiting in another is an end there all the same
function endsInAll(base, mine, theirs) {
  const alike = ({ words: [l, r] }, { words: [k, q] }) => !!(l && r && k && q) && (l.endsWith(k) || k.endsWith(l)) && (r.startsWith(q) || q.startsWith(r));   // (more struck out in one)
  const [b, a, c] = [base, mine, theirs].map(struckEnds), once = (list, e) => list.filter((x) => alike(e, x)).length === 1;
  const same = (e, x, list) => e.name === x.name || e.sides.some((s) => x.sides.includes(s)) || (alike(e, x) && once(b.ends, x) && once(list, e));
  const has = (d, e) => e.sides.some((s) => d.sides.has(s)) || d.ends.some((x) => same(e, x, d.ends));
  const kept = b.ends.filter((e) => has(a, e) && has(c, e));
  return { base: new Set(kept.map((e) => e.name)), theirs: new Set(c.ends.filter((x) => kept.some((e) => same(e, x, c.ends))).map((x) => x.name)) };
}
function endsKept(doc, ends) {
  const walk = (n) => {
    if (n.isTextblock || n.isLeaf) return n;
    const list = [];
    n.forEach((c, _, i) => {
      if (!ends.has(endAt(n, i, -1)) && !ends.has(endAt(n, i, 1))) return void list.push(walk(c));
      const left = [];
      c.forEach((k) => { if (!struck(k)) left.push(k); });
      // (one struck out from end to end goes)
      if (left.length) list.push(c.copy(Fragment.fromArray(left)));
    });
    return list.length ? n.copy(Fragment.fromArray(list)) : n;
  };
  return ends.size ? walk(doc) : doc;
}

// 3. Everything in a document that a combine could drop, as a set: words, figures' files, citations,
// equations (a word with a tracked change half way through it is whole: its pieces are joined)
export function contents(doc, { deleted = true } = {}) {
  const got = new Set();
  const words = (s) => { for (const w of s.matchAll(/[\p{L}\p{N}]+/gu)) got.add(w[0]); };
  const text = { all: "", left: "" };
  const flush = () => { words(text.all); words(text.left); text.all = text.left = ""; };
  doc.descendants((n) => {
    const out = gone(n);
    if (out && !deleted) return false;
    if (n.isBlock) flush();
    if (n.isText) { text.all += n.text; if (!out) text.left += n.text; words(n.text); return false; }
    if (n.type === N.citation) { flush(); for (const k of n.attrs.keys) got.add(`cite:${k}`); }
    else if (n.type === N.math_inline || n.type === N.math_display) { flush(); got.add(`math:${n.attrs.tex}`); }
    else if (n.type === N.figure || n.type === N.data_file) got.add(`file:${n.attrs.asset}`);
    else if (n.isInline && !n.type.isText) flush();
    return true;
  });
  flush();
  return got;
}

const partOf = (doc, type) => { let got = null; doc.forEach((c) => { if (c.type === type) got = c; }); return got; };

// What's new in theirs and isn't in the combined document or its notes. (Counted as a set, so a word
// that's elsewhere in the document too isn't missed: this is the last net, combine.js's work the first.)
export function missing(base, mine, theirs, doc, notes = []) {
  const had = contents(base), has = contents(doc), said = new Set();
  for (const t of notes) for (const w of String(t).matchAll(/[\p{L}\p{N}]+/gu)) said.add(w[0]);
  const out = [...contents(theirs, { deleted: false })].filter((x) => !had.has(x) && !has.has(x) && !said.has(x));
  // (the Supplementary Information, a part that's combined or isn't as one: theirs changed and yours as it was)
  const [b, m, t, d] = [base, mine, theirs, doc].map((x) => partOf(x, N.supplement));
  const text = (x) => (x ? blocksOf(x).map((y) => y.text).join("\n") : "");
  if (text(t) !== text(b) && text(t) !== text(m) && (d === m || (d && m && d.eq(m)))) out.push("supplement");
  return out;
}

// Written since into a paragraph that waited to be deleted already (as they are, not cleaned): it's struck out whole, so
// nothing in it is looked at. What's in none of the others
function intoStruck(base, theirs, doc, notes) {
  const struck = new Set(), strikes = (n) => (n.isTextblock ? n.marks.filter((k) => k.type === M.deletion).map((k) => k.attrs.id) : []), out = new Set();
  base.descendants((n) => { for (const id of strikes(n)) struck.add(id); return !n.isTextblock; });
  if (!struck.size) return [];
  const had = contents(base), has = contents(doc), said = notes.join(" ");
  theirs.descendants((n) => {
    if (strikes(n).some((id) => struck.has(id))) for (const x of contents(n, { deleted: false })) if (!had.has(x) && !has.has(x) && !said.includes(x)) out.add(x);
    return !n.isTextblock;
  });
  return [...out];
}

// 4. The whole of it, but for the app's own parts: combine.js's result, with `dropped` (missing, above)
// and `resolved` ({comment: whether it's resolved now}: marked by them, not by you). threads: {base,
// ours, theirs}, by comment. said: how the notes name them, where the changes are under words that are no name
export function combineShared(base, mine, theirs, { author, said = author, firstId, threads = {}, me = "", noteId, strict = false } = {}) {
  const ends = endsInAll(base, mine, theirs), hersKept = endsKept(theirs, ends.theirs), from = cleanCopy(endsKept(base, ends.base)), to = cleanCopy(hersKept);
  const ours = threads.ours || {}, past = threads.base || {}, hers = {}, resolved = {};
  for (const [id, th] of Object.entries(threads.theirs || {})) {
    if (past[id] && !ours[id]) continue;   // (a comment you've deleted since doesn't come back)
    hers[id] = th;
    if (past[id] && ours[id] && !!th.resolved !== !!past[id].resolved && !!ours[id].resolved === !!past[id].resolved) resolved[id] = !!th.resolved;
  }
  // (words that are no name: changes of theirs still waiting in yours are theirs too, so they go through it
  // under the same words, and back)
  const own = new Set(), ids = (m) => own.has(m.attrs.id);
  let yours = mine;
  if (said !== author) {
    mine.descendants((n) => { for (const m of n.marks) if (m.attrs.author === author && m.attrs.id !== undefined) own.add(m.attrs.id); return true; });
    const tr = new Transform(mine);
    relabel(tr, author, said, ids);
    yours = tr.doc;
  }
  const res = combineOne(from, yours, hersKept, { author: said, firstId, threads: hers, ours, me, ...(noteId ? { noteId } : {}) });
  const out = new Transform(res.doc);
  if (said !== author) relabel(out, said, author, (m) => ids(m) || (m.attrs.id >= res.ids[0] && m.attrs.id < res.ids[1]));
  // (strict: where nobody reads what couldn't be placed, gone, that's dropped too)
  const notes = [...res.notes.map((n) => n.text), ...(strict ? [] : res.gone)];
  return { ...res, doc: out.doc, resolved, dropped: [...new Set([...missing(from, mine, to, out.doc, notes), ...intoStruck(base, theirs, out.doc, notes)])] };
}

// What combineShared couldn't place (dropped), where nobody can be asked about it and nothing may go: the paragraphs of
// theirs that have it, whole, each after the one it followed there, as a tracked insertion (mark). (Words written into a
// paragraph that the other took out, or wrote anew, meanwhile.) Into tr, whose document the rest is in
export function putDropped(tr, theirs, dropped, mark) {
  const lost = new Set(dropped), blocks = [];
  theirs.forEach((top, _, i) => {
    const take = (n) => {
      if (gone(n) && !n.isTextblock) return;   // (words in a paragraph that waits to be deleted: missing, above)
      if (lost.has(`file:${n.attrs.asset}`) || (n.type === N.math_display && lost.has(`math:${n.attrs.tex}`))) blocks.push([i, n]);
      else if (!n.isTextblock) n.forEach(take);
      else if ([...contents(n, { deleted: false })].some((x) => lost.has(x))) blocks.push([i, n]);
    };
    take(top);
  });
  const said = (n) => { let t = ""; if (!gone(n)) n.descendants((c) => { if (gone(c)) return false; if (c.isText) t += c.text; return true; }); return t; };
  for (const [i, n] of blocks) {
    const { doc } = tr, ends = [], texts = [];
    doc.forEach((c, pos) => { ends.push(pos + c.nodeSize); texts.push(said(c)); });
    let after = -1;
    for (let k = i - 1; k >= 0 && after < 0; k--) { const t = said(theirs.child(k)); if (t) after = texts.indexOf(t); }
    if (after < 0) after = Math.min(i, ends.length - 1);
    const inline = [];
    if (n.isTextblock) n.forEach((c) => { if (!gone(c)) inline.push(c.mark(mark.addToSet(c.marks.filter((m) => m.type !== M.insertion && m.type !== M.comment)))); });
    const node = n.isTextblock ? N.paragraph.create(null, inline, [mark]) : n.mark([mark]);
    for (; after >= 0; after--) { const at = insertPoint(doc, ends[after], node.type); if (at !== null) { tr.insert(at, node); break; } }
  }
}

// Tracked changes put under another name: one's (from), those `pick` says. How many places
export function relabel(tr, from, to, pick = () => true) {
  const at = [];
  tr.doc.descendants((n, pos) => {
    for (const m of n.marks) if ((m.type === M.insertion || m.type === M.deletion || m.type === M.modification) && m.attrs.author === from && pick(m)) at.push({ n, pos, m, now: m.type.create({ ...m.attrs, author: to }) });
    return true;
  });
  for (const { n, pos, m, now } of at) {
    if (n.isInline) tr.removeMark(pos, pos + n.nodeSize, m).addMark(pos, pos + n.nodeSize, now); else tr.removeNodeMark(pos, m).addNodeMark(pos, now);
  }
  return at.length;
}

// 5. The document made into `next` by the fewest steps: what's the same isn't touched, so the cursor, the
// comments' places and the page stay
export function becomes(tr, next) {
  if (smallest(tr, next)) return tr;
  const kids = (d) => { const out = []; d.forEach((c, pos) => out.push({ c, pos, end: pos + c.nodeSize })); return out; };
  const a = kids(tr.doc), b = kids(next), whole = tr.doc;
  const ids = new Map();
  const idOf = (n) => { const k = json(n.toJSON()); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); };
  const keys = new Map(), keyed = (n) => { if (!keys.has(n)) keys.set(n, idOf(n)); return keys.get(n); };
  const pairs = lineUp(a.map((x) => keyed(x.c)), b.map((x) => keyed(x.c)));
  const at = tr.steps.length;
  pairs.push([a.length, b.length]);
  const runs = [];
  let i = 0, j = 0;
  for (const [x, y] of pairs) { if (x > i || y > j) runs.push([i, x, j, y]); i = x + 1; j = y + 1; }
  const end = (list, k, size) => (k < list.length ? list[k].pos : size);
  try {
    for (const [i0, i1, j0, j1] of runs.reverse()) {
      const from = end(a, i0, whole.content.size), to = end(a, i1, whole.content.size);
      const nf = end(b, j0, next.content.size), nt = end(b, j1, next.content.size);
      const old = whole.slice(from, to).content, now = next.slice(nf, nt).content;
      const start = old.findDiffStart(now);
      if (start == null) continue;
      let { a: ea, b: eb } = old.findDiffEnd(now);
      const over = start - Math.min(ea, eb);
      if (over > 0) { ea += over; eb += over; }
      tr.step(new ReplaceStep(from + start, from + ea, next.slice(nf + start, nf + eb)));
    }
    if (tr.doc.eq(next)) return tr;
  } catch { /* the whole of it, below */ }
  if (tr.steps.length > at) { const back = new Transform(tr.doc); for (let k = tr.steps.length - 1; k >= at; k--) back.step(tr.steps[k].invert(tr.docs[k])); for (const s of back.steps) tr.step(s); }
  return tr.replaceWith(0, tr.doc.content.size, next.content);
}

// 6. The mark a combine leaves in the undo history: undone or redone with it, so what isn't in the text
// (settings, the version of the file the document holds) goes back and forth too (sharing.js follow)
export class SharedStep extends Step {
  constructor(id, on = true) { super(); this.id = id; this.on = on; }
  apply(doc) { return StepResult.ok(doc); }
  getMap() { return StepMap.empty; }
  invert() { return new SharedStep(this.id, !this.on); }
  map() { return this; }
  toJSON() { return { stepType: "proseShared", id: this.id, on: this.on }; }
  static fromJSON(_, j) { return new SharedStep(j.id, j.on); }
}
Step.jsonID("proseShared", SharedStep);
