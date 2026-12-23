// A document, or a part of it, made into another by steps that say no more than what's different: a paragraph
// put in, words changed, a mark, a setting. What someone else is writing in it at the same moment stays where
// it is, as it does beside anything you type (gentlesteps.js); with the whole replaced, it wouldn't.
// (Browser-free: tests/smallsteps.test.mjs.)

import { Fragment, Slice } from "prosemirror-model";
import { Transform } from "prosemirror-transform";
import { lineUp } from "./lineup.js";

const json = (x) => JSON.stringify(x);
const WORDS = /[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu;

// The steps, added to tr: false (and tr as it was) where they don't come to `next` exactly
export function smallest(tr, next) {
  const out = new Transform(tr.doc);
  try {
    // (the comments' threads aren't changed this way: commentsteps.js)
    for (const k of Object.keys(next.attrs)) if (k !== "comments" && json(out.doc.attrs[k]) !== json(next.attrs[k])) out.setDocAttribute(k, next.attrs[k]);
    inside(out, tr.doc, next, 0);
    if (out.doc.content.eq(next.content)) { for (const s of out.steps) tr.step(s); return true; }
  } catch { /* said by what's returned */ }
  return false;
}

// What's in `a` (its content starts at `at`) made what's in `b`. From the end back, so the places still to
// be done stay as they are
function inside(tr, a, b, at) {
  if (a.eq(b) || a.content.eq(b.content)) return;
  if (a.isTextblock) return words(tr, a, b, at);
  const x = kids(a), y = kids(b), ids = new Map(), id = (n) => { const k = json(n.toJSON()); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); };
  for (const [i0, i1, j0, j1] of between(x.map((k) => id(k.n)), y.map((k) => id(k.n))).reverse()) {
    // (in what's between: blocks that are the other's made over are changed in place, the rest put in or taken out)
    const pairs = [[-1, -1], ...alike(x.slice(i0, i1), y.slice(j0, j1)).map(([i, j]) => [i + i0, j + j0])];
    for (let k = pairs.length - 1; k >= 0; k--) {
      const [i, j] = k ? pairs[k] : [i0 - 1, j0 - 1], [ni, nj] = pairs[k + 1] || [i1, j1];
      const from = i + 1 < x.length ? x[i + 1].at : a.content.size, to = ni < x.length ? x[ni].at : a.content.size;
      const fresh = y.slice(j + 1, nj).map((m) => m.n);
      if (to > from || fresh.length) tr.replace(at + from, at + to, new Slice(Fragment.fromArray(fresh), 0, 0));
      if (k) become(tr, x[i].n, y[j].n, at + x[i].at);
    }
  }
}
function become(tr, a, b, pos) {
  if (a.isLeaf) { tr.setNodeMarkup(pos, null, b.attrs, b.marks); return; }
  inside(tr, a, b, pos + 1);
  if (!a.sameMarkup(b)) tr.setNodeMarkup(pos, b.type, b.attrs, b.marks);
}
const kids = (n) => { const out = []; n.forEach((c, at) => out.push({ n: c, at })); return out; };
// The stretches between what's the same in both: [from, to) in one, [from, to) in the other
function between(a, b) {
  const out = [];
  let i = 0, j = 0;
  for (const [x, y] of [...lineUp(a, b), [a.length, b.length]]) { if (x > i || y > j) out.push([i, x, j, y]); i = x + 1; j = y + 1; }
  return out;
}

// Which blocks of two runs are the same one changed, in order: of one kind, with the same id or most of their words
const CLOSE = 0.4, MOST = 60;
function alike(a, b) {
  if (a.length * b.length > MOST * MOST) return [];
  const said = (k) => new Set(k.n.textContent.match(/[\p{L}\p{N}]+/gu) || []), A = a.map(said), B = b.map(said);
  const score = (i, j) => {
    const m = a[i].n, n = b[j].n;
    if (m.type !== n.type) return 0;
    if (m.attrs.id && m.attrs.id === n.attrs.id) return 2;
    if (!A[i].size && !B[j].size) return a.length === b.length ? 0.5 : 0;
    let same = 0;
    for (const w of A[i]) if (B[j].has(w)) same++;
    const s = (2 * same) / (A[i].size + B[j].size);
    return s >= CLOSE ? s : a.length === 1 && b.length === 1 && s > 0 ? s : 0;
  };
  const best = Array.from({ length: a.length + 1 }, () => new Float64Array(b.length + 1)), S = a.map((_, i) => b.map((__, j) => score(i, j)));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], S[i][j] ? S[i][j] + best[i + 1][j + 1] : 0);
  const out = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (S[i][j] && best[i][j] === S[i][j] + best[i + 1][j + 1]) out.push([i++, j++]);
    else if (best[i][j] === best[i + 1][j]) i++; else j++;
  }
  return out;
}

// 2. A paragraph's words: those that differ replaced, and marks put on or taken off where the words are the same
function words(tr, a, b, at) {
  const pieces = (n) => {
    const out = [];
    n.forEach((c, off) => {
      if (!c.isText) { out.push({ key: json({ ...c.toJSON(), marks: undefined }), at: off, end: off + c.nodeSize, marks: c.marks }); return; }
      for (const w of c.text.matchAll(WORDS)) out.push({ key: `"${w[0]}`, at: off + w.index, end: off + w.index + w[0].length, marks: c.marks });
    });
    return out;
  };
  const x = pieces(a), y = pieces(b), same = lineUp(x.map((w) => w.key), y.map((w) => w.key));
  const end = (list, i, n) => (i < list.length ? list[i].at : n.content.size);
  for (const [i, j] of same) {
    const f = at + x[i].at, t = at + x[i].end;
    for (const m of x[i].marks) if (!m.isInSet(y[j].marks)) tr.removeMark(f, t, m);
    for (const m of y[j].marks) if (!m.isInSet(x[i].marks)) tr.addMark(f, t, m);
  }
  for (const [i0, i1, j0, j1] of between(x.map((w) => w.key), y.map((w) => w.key)).reverse())
    tr.replace(at + end(x, i0, a), at + end(x, i1, a), b.slice(end(y, j0, b), end(y, j1, b)));
}
