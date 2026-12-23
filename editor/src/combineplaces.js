// Combine and where text appears: text left out (Format ▸ Leave Out: leaveout.js) or in some Layout
// versions only (versions.js). A co-author's leaving a passage out, putting one back, or moving one
// between versions, its words the same, is a change like any other, so it comes in tracked, as prose
// tracks it when you do it with Track Changes on: the words as they were deleted and the same words,
// left out or in those versions, inserted, as one change (accept it, or reject it).
//
// Three ways, as the words are (merge3.js calls placeWords once it has merged the words):
//   - only theirs changed where a word appears: tracked;
//   - both did, the same way: nothing to choose;
//   - both did, differently (yours only in Paper, theirs only in Thesis): both, side by side, noted;
//   - words of yours new in the middle of a passage they left out go with it (yours: tracked too; a
//     co-author's tracked words, combined before: with it, and a note says so, as they wait as one
//     change of that co-author's);
//   - words of theirs new in the middle of a passage you left out are left out with it.
// (22 Dec 2026: Combine used to keep yours and say nothing of these. Browser-free: the tests import it.)

import { schema } from "./schema.js";

const M = schema.marks;
const JOINTS = /[\ue000\ue001]/;   // (where combine.js joined blocks: never part of a change)

// Where marks put text: "" (printed, in every version), or a key saying whether it's left out and in
// which versions it is
export function placeOf(marks) {
  let out = false, names = null;
  for (const m of marks) {
    if (m.type === M.leftout) out = true;
    else if (m.type === M.version) names = [...m.attrs.names].sort();
  }
  return out || names ? JSON.stringify([out, names]) : "";
}

// The same marks, putting text there instead
export function withPlace(marks, place) {
  let set = marks.filter((m) => m.type !== M.leftout && m.type !== M.version);
  if (!place) return set;
  const [out, names] = JSON.parse(place);
  if (out) set = M.leftout.create().addToSet(set);
  if (names) set = M.version.create({ names }).addToSet(set);
  return set;
}
export const putAt = (node, place) => node.mark(withPlace(node.marks, place));

// Where everything in a block appears, as one key ("": all of it printed, in every version): two
// blocks with the same words and the same key have nothing of this between them
const KEYS = new WeakMap();
export function placesOf(node) {
  if (KEYS.has(node)) return KEYS.get(node);
  const runs = [];
  const add = (from, to, place) => {
    if (!place) return;
    const last = runs[runs.length - 1];
    if (last && last[1] === from && last[2] === place) last[1] = to; else runs.push([from, to, place]);
  };
  add(-1, node.nodeSize, placeOf(node.marks));
  node.descendants((n, pos) => { add(pos, pos + n.nodeSize, placeOf(n.marks)); return true; });
  const key = runs.length ? JSON.stringify(runs) : "";
  KEYS.set(node, key);
  return key;
}
export const samePlaces = (a, b) => placesOf(a) === placesOf(b);

// The document with nothing left out or in some versions only (its text all there): what a Word copy,
// which carries neither, is compared with
export function everywhere(node) {
  if (node.isText) return putAt(node, "");
  const kids = [];
  node.forEach((c) => kids.push(everywhere(c)));
  return node.type.create(node.attrs, kids, withPlace(node.marks, ""));
}

const list = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
// In a sentence: "left out", "only in Paper", "in every version"
export function placeText(place) {
  if (!place) return "in every version";
  const [out, names] = JSON.parse(place);
  return out ? "left out" : `only in ${list(names)}`;
}

// What someone did to a block, in a note ("changed", or, its words the same, "left out", "put back",
// "put only in Thesis"): b: as it was sent, t: theirs; sameWords: whether only this differs
export function didTo(b, t, sameWords) {
  if (!sameWords || samePlaces(b, t)) return "changed";
  const all = (n) => {
    const own = placeOf(n.marks);
    if (own) return own;
    const seen = new Set();
    n.descendants((c) => { if (c.isInline) seen.add(placeOf(c.marks)); return !c.isInline; });
    return seen.size === 1 ? [...seen][0] : null;
  };
  const now = all(t), was = all(b);
  if (now === null) return "changed";
  if (now) return JSON.parse(now)[0] ? "left out" : `put ${placeText(now)}`;
  return was !== null && was && !JSON.parse(was)[0] ? "put in every version" : "put back";
}

// The longest list of words two lists share, as compare.js's lcs, but a word counts for more than a
// space, and of the ways to match them it's the one with the most next to each other in both, then the
// most in the same place (so a "the" or a space in a passage left out isn't taken for one beside it)
export function lcsPlaced(a, b, eq, max) {
  const n = a.length, m = b.length;
  if (n * m > max) return null;
  const W = 3 * Math.min(n, m) + 1;   // (a word more outweighs all of these)
  const pa = a.map((u) => placeOf(u.marks)), pb = b.map((u) => placeOf(u.marks));
  const worth = (i, j) => (eq(a[i], b[j]) ? (a[i].key === " " ? W : 2 * W) + (pa[i] === pb[j] ? 1 : 0) : 0);
  // The best from (i, j) on: free, and next (the words just before are a pair: one here follows on)
  const table = () => Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const free = table(), next = table();
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    const w = worth(i, j), skip = Math.max(free[i + 1][j], free[i][j + 1]);
    free[i][j] = w ? Math.max(skip, w + next[i + 1][j + 1]) : skip;
    next[i][j] = w ? Math.max(skip, w + 2 + next[i + 1][j + 1]) : skip;
  }
  const pairs = [];
  let i = 0, j = 0, on = false;
  while (i < n && j < m) {
    const w = worth(i, j), best = on ? next[i][j] : free[i][j];
    if (w && best === w + (on ? 2 : 0) + next[i + 1][j + 1]) { pairs.push([i, j]); i++; j++; on = true; continue; }
    if (free[i + 1][j] === best) i++; else j++;
    on = false;
  }
  return pairs;
}

const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// The words of a paragraph, merged already (out: compare.js's tokens, yours with k, where they are in
// tm, theirs with j, where they are in tt; tb: the version sent), each put where it now appears. names:
// merge3.js's namesText; note(units, text): a note on these (units with it). The tokens again
export function placeUnits(out, { tb, tm, tt, pairsM, pairsT, ch, me, names, note }) {
  const at = (u) => placeOf(u.marks);
  // Where each word of the version sent is, in yours as it reads now, and in theirs
  const inMine = new Map(pairsM), inTheirs = new Map(pairsT);
  const baseOfMine = new Map(pairsM.map(([i, k]) => [k, i])), baseOfTheirs = new Map(pairsT.map(([i, j]) => [j, i]));
  const blank = (u) => !u.node && !u.text.trim();
  // What they did to each: {was, to} (to: where they put it, or null: left where it was)
  const theirDoing = (i) => {
    if (!inTheirs.has(i)) return null;   // (deleted by them)
    const was = at(tb[i]), now = at(tt[inTheirs.get(i)]);
    return { was, to: now === was ? null : now };
  };
  // (the whole paragraph moved the same way by one side: where to; else null)
  const whole = (pairs, sent, side) => {
    let to = null;
    for (const [i, x] of pairs) {
      if (blank(tb[i])) continue;
      const now = at(side[x]);
      if (now === at(sent[i]) || (to !== null && now !== to)) return null;
      to = now;
    }
    return to;
  };
  const theirWhole = whole(pairsT, tb, tt), myWhole = whole(pairsM, tb, tm);
  const live = [];
  tm.forEach((u, k) => { if (!u.track || u.track.kind !== "del") live.push(k); });
  const near = (xs, x, step, ok) => { for (let p = xs.indexOf(x) + step; p >= 0 && p < xs.length; p += step) if (ok(xs[p])) return xs[p]; return null; };
  // What they did to each word of yours; to one of yours that's new, what they did to those around it
  // (at the paragraph's end: only when they did it to all of the paragraph)
  const doing = new Map();
  for (const k of live) if (baseOfMine.has(k)) { const d = theirDoing(baseOfMine.get(k)); if (d) doing.set(k, d); }
  const known = new Map(doing);
  for (const k of live) {
    if (baseOfMine.has(k)) continue;
    const l = near(live, k, -1, (x) => known.has(x)), r = near(live, k, 1, (x) => known.has(x));
    const [a, b] = [l === null ? null : known.get(l), r === null ? null : known.get(r)];
    const from = a || b;
    if (!from || from.to === null || (a && b ? a.to !== b.to : from.to !== theirWhole)) continue;
    if (at(tm[k]) === at(tm[l === null ? r : l])) doing.set(k, from);
  }
  // Where each word of yours ends up (both moved it, differently: yours)
  const finalOf = (k) => { const d = doing.get(k), mine = at(tm[k]); return d && d.to !== null && (mine === d.was) ? d.to : mine; };
  // Where a new word of theirs goes: with the words it's among, when it was where they were
  const allTheirs = tt.map((_, j) => j);
  const placeTheirs = (j) => {
    const own = at(tt[j]);
    const placed = (x) => baseOfTheirs.has(x) && inMine.has(baseOfTheirs.get(x));
    const l = near(allTheirs, j, -1, placed), r = near(allTheirs, j, 1, placed);
    const of = (x) => (x !== null && at(tt[x]) === own ? finalOf(inMine.get(baseOfTheirs.get(x))) : null);
    const a = of(l), b = of(r);
    if (l !== null && r !== null) return a !== null && a === b ? a : own;
    const f = a !== null ? a : b;
    return f !== null && (f === myWhole || f === theirWhole) ? f : own;
  };
  // Each merged word: what's to be done with it
  const act = out.map((u) => {
    if (!u.node && JOINTS.test(u.text)) return { u, what: "stay" };
    if (u.j !== undefined) return { u: { ...u, marks: withPlace(u.marks, placeTheirs(u.j)) }, what: "theirs" };
    const own = tm[u.k], d = doing.get(u.k);
    if (own.track && own.track.kind === "del") return { u, what: "stay" };
    if (u.marks.some((m) => m.type === M.deletion)) return { u, what: own.track ? "stay" : "deleted" };
    const mine = at(own);
    if (!d || d.to === null || d.to === mine) return { u, what: "stay" };
    const both = mine !== d.was;
    return { u, what: own.track ? (both ? "beside" : "along") : "move", to: d.to, both, who: own.track ? own.track.author : me };
  });
  const res = [];
  const marked = (u, mark) => ({ ...u, marks: mark.addToSet(u.marks) });
  const put = (u, place) => ({ ...u, marks: withPlace(u.marks, place) });
  const bothText = (mine, who, to) => {
    const n = names([who], me);
    return `${capital(n)} and ${ch.author} both changed where these words appear: keep one. ${n === "you" ? "Yours" : capital(n)}: ${placeText(mine)}. ${ch.author}: ${placeText(to)}.`;
  };
  const alike = (a, b) => a.what === b.what && a.to === b.to && a.both === b.both && a.who === b.who && (!a.both || at(a.u) === at(b.u));
  for (let x = 0; x < act.length;) {
    const first = act[x];
    if (["along", "beside"].includes(first.what)) {
      let y = x + 1;
      while (y < act.length && alike(first, act[y])) y++;
      const run = act.slice(x, y).map((a) => a.u);
      if (first.what === "along") {
        const n = names([first.who], me);
        const how = JSON.parse(first.to || "[false,null]")[0] ? "left out" : first.to ? `put ${placeText(first.to)}` : "put back";
        res.push(...note(run.map((u) => put(u, first.to)), `${ch.author} ${how} the text around these words, which ${n} added since it was sent: they go with it. If you reject that change, change these back too.`));
      } else {
        const id = ch.id();
        const copies = run.map((u) => marked(put(u, first.to), ch.mark("insertion", id)));
        res.push(...note([...run, ...copies], bothText(at(run[0]), first.who, first.to)));
      }
      x = y;
      continue;
    }
    if (first.what === "stay") { res.push(first.u); x++; continue; }
    // A stretch of theirs: words of yours they moved, with the words they deleted and wrote among them:
    // one change, what was there before it and what's there after
    let y = x, move = null;
    while (y < act.length && ["move", "deleted", "theirs"].includes(act[y].what)) {
      if (act[y].what === "move") { if (move && !alike(move, act[y])) break; move = move || act[y]; }
      y++;
    }
    const run = act.slice(x, y);
    x = y;
    if (!move) { res.push(...run.map((a) => a.u)); continue; }
    const id = ch.id();
    const before = run.filter((a) => a.what !== "theirs").map((a) => marked(a.u, ch.mark("deletion", id)));
    const after = run.filter((a) => a.what !== "deleted").map((a) => marked(a.what === "move" ? put(a.u, a.to) : a.u, ch.mark("insertion", id)));
    const both = [...before, ...after];
    res.push(...(move.both ? note(both, bothText(at(move.u), move.who, move.to)) : both));
  }
  return res;
}
