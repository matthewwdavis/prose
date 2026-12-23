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

import { Step, StepMap, StepResult, ReplaceStep, Transform } from "prosemirror-transform";
import { schema } from "./schema.js";
import { combineOne } from "./combine.js";
import { clean as cleanCopy } from "./submission.js";

const N = schema.nodes, M = schema.marks;
const json = (v) => JSON.stringify(v ?? null);
const gone = (n) => n.marks.some((m) => m.type === M.deletion);

// 1. Lists lined up: [i, j] pairs, in order (the same at both ends first, then the longest run in common)
const CELLS = 4e6;
export function lineUp(a, b) {
  const out = [];
  let s = 0, ea = a.length, eb = b.length;
  while (s < ea && s < eb && a[s] === b[s]) { out.push([s, s]); s++; }
  const tail = [];
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb--; tail.push([ea, eb]); }
  const n = ea - s, m = eb - s;
  if (n && m && n * m <= CELLS) {
    const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[s + i] === b[s + j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) {
      if (a[s + i] === b[s + j]) { out.push([s + i, s + j]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
    }
  }
  return [...out, ...tail.reverse()];
}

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

// 4. The whole of it, but for the app's own parts: combine.js's result, with `dropped` (missing, above)
// and `resolved` ({comment: whether it's resolved now}: marked by them, not by you). threads: {base,
// ours, theirs}, by comment. said: how the notes name them, where the changes are under words that are no name
export function combineShared(base, mine, theirs, { author, said = author, firstId, threads = {}, me = "", noteId } = {}) {
  const from = cleanCopy(base), to = cleanCopy(theirs);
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
  const res = combineOne(from, yours, theirs, { author: said, firstId, threads: hers, ours, me, ...(noteId ? { noteId } : {}) });
  const out = new Transform(res.doc);
  if (said !== author) relabel(out, said, author, (m) => ids(m) || (m.attrs.id >= res.ids[0] && m.attrs.id < res.ids[1]));
  return { ...res, doc: out.doc, resolved, dropped: missing(from, mine, to, out.doc, [...res.notes.map((n) => n.text), ...res.gone]) };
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
