// A paragraph merged three ways, for Combine (combine.js): the version that was sent (base), yours
// as it is now (mine: your edits since, and the tracked changes in it, a co-author's combined before
// or your own) and a co-author's copy (theirs: their own tracked changes taken as made).
//
// As diff3 does it, word by word: the words that are the same in all three hold the paragraph
// together, and between two of them,
//   - where only yours changed, yours is taken as it is (its tracked changes too);
//   - where only theirs changed, theirs comes in as tracked changes under their name;
//   - where both changed (the same words, or text added at the same spot: nothing unchanged between
//     the two edits), yours stays as it is and theirs goes in beside it, tracked under their name,
//     with a note on those words naming whose is whose, to keep one. A tracked change already there
//     is left as it is; the words of yours that aren't tracked are what theirs is set against
//     (Accept theirs, and theirs is what's left; Reject, and yours).
// Two edits a word or more apart (a space between them unchanged) both come in tracked. Where the
// words appear (left out, in some versions only) is merged the same way, after them: combineplaces.js.
//
// Words that are the same, but that they made bold, italic, a link… come in as Track Changes records it:
// the words as they looked deleted, and as they look inserted (not from a Word copy, whose own styles
// dress the words: o.word).
//
// (26 Nov 2026: asked for two co-authors' copies of a paragraph to merge as Word's Combine
// merges them: a paragraph both changed used to keep the first's and put the second's in a comment.)

import { schema } from "./schema.js";
import { tokens, inlineNodes, lcs, contentKey, lookKey, lookOf, looksOf, MAX_CELLS } from "./compare.js";
import { placesOf, placeUnits, lcsPlaced } from "./combineplaces.js";

const M = schema.marks;
const sameKey = (x, y) => x.key === y.key;

// A word's tracked change, if it has one: {kind: "ins" | "del", author}
function trackOf(marks) {
  for (const m of marks) {
    if (m.type === M.insertion) return { kind: "ins", author: m.attrs.author || "" };
    if (m.type === M.deletion) return { kind: "del", author: m.attrs.author || "" };
  }
  return null;
}

const shown = (list) => list.map((u) => (u.node ? u.node.textContent : u.text)).join("").replace(/\s+/g, " ").trim();
const quote = (s) => (s ? `“${s.length > 200 ? `${s.slice(0, 197)}…` : s}”` : "nothing (deleted them)");

// Names in a sentence: "Ana", "Ana and Ben", "Ana, Ben and you"; yours as "you"
export function namesText(names, me = "") {
  const out = [...new Set(names.map((n) => (n && me && n.toLowerCase() === me.toLowerCase() ? "you" : n || "you")))];
  out.sort((a, b) => (a === "you") - (b === "you"));
  return out.length <= 1 ? (out[0] || "you") : `${out.slice(0, -1).join(", ")} and ${out[out.length - 1]}`;
}
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// The merge: {node (yours, merged), changes (their changes brought in), clashes: [{id, text}] (the
// notes on words both changed), agreed (places both changed the same way)}; or null when the
// paragraph is too long to compare word by word (combine.js then notes it whole). ch: compare.js's
// Changes, under their name; o: {me (your name), noteId() (a new comment's id), word}
export function mergeText(base, mine, theirs, ch, o = {}) {
  // (whether anything is left out, or in some versions only, in any of the three: combineplaces.js. A
  // footnote with such text in it is a word of its own kind, changed whole)
  const places = !!(placesOf(base) || placesOf(mine) || placesOf(theirs));
  // (a footnote is one word: with what's cited in it, how its words look and where they appear)
  const words = (n) => tokens(n).map((u) => (u.node && u.node.childCount ? { ...u, key: `${u.key}${o.word ? "" : `|${contentKey(u.node)}${lookKey(u.node)}`}${places ? `|${placesOf(u.node.mark([]))}` : ""}` } : u));
  const tb = words(base), tt = words(theirs).map((u, j) => ({ ...u, j }));
  const tm = words(mine).map((u, k) => ({ ...u, k, track: trackOf(u.marks) }));
  const match = (a, b) => (places ? lcsPlaced(a, b, sameKey, MAX_CELLS) : lcs(a, b, sameKey));
  // (yours as it was before its tracked changes: without what they inserted)
  const old = [];
  tm.forEach((u, k) => { if (!u.track || u.track.kind !== "ins") old.push(k); });
  const pm = match(tb, old.map((k) => tm[k]));
  const pt = match(tb, tt);
  if (!pm || !pt) return null;
  // Each word of the version sent: where it is in yours (kept as it was: not deleted, tracked or not)
  // and in theirs, or -1
  const keptM = new Int32Array(tb.length).fill(-1), keptT = new Int32Array(tb.length).fill(-1);
  for (const [i, k] of pm) if (!tm[old[k]].track) keptM[i] = old[k];
  for (const [i, j] of pt) keptT[i] = j;
  let out = [];
  const clashes = [], firstId = ch.next;
  let changes = 0, agreed = 0;
  const marked = (u, mark) => ({ ...u, marks: mark.addToSet(u.marks) });
  // (the same words in the version sent and in one side, from-to: that side left them as they were)
  const unchanged = (kept, i0, i1, s0, s1) => {
    if (s1 - s0 !== i1 - i0) return false;
    for (let i = i0; i < i1; i++) if (kept[i] !== s0 + (i - i0)) return false;
    return true;
  };
  // One stretch between two words the same in all three: base i0-i1, yours m0-m1, theirs t0-t1
  const stretch = (i0, i1, m0, m1, t0, t1) => {
    if (unchanged(keptT, i0, i1, t0, t1)) { for (let k = m0; k < m1; k++) out.push(tm[k]); return; }   // (only yours changed, or neither)
    if (unchanged(keptM, i0, i1, m0, m1)) {
      // Only theirs: the words sent deleted, theirs inserted, as one change of theirs
      const id = ch.id();
      changes++;
      for (let k = m0; k < m1; k++) out.push(marked(tm[k], ch.mark("deletion", id)));
      for (let j = t0; j < t1; j++) out.push(marked(tt[j], ch.mark("insertion", id)));
      return;
    }
    // Both changed these words
    const region = tm.slice(m0, m1), part = tt.slice(t0, t1);
    const live = region.filter((u) => !u.track || u.track.kind === "ins");
    if (live.map((u) => u.key).join("\u0000") === part.map((u) => u.key).join("\u0000")) {   // (the same way: nothing to choose)
      for (const u of region) out.push(u);
      agreed++;
      return;
    }
    // Theirs beside yours: against the words of yours that aren't tracked
    const plain = [];
    region.forEach((u, k) => { if (!u.track) plain.push(k); });
    const pairs = lcs(plain.map((k) => region[k]), part, sameKey) || [];
    const partner = new Map(pairs.map(([a, j]) => [plain[a], j]));
    let id = null;
    const run = () => { if (id === null) { id = ch.id(); changes++; } return id; };
    const start = out.length;
    let j = 0;
    region.forEach((u, k) => {
      if (u.track) { out.push(u); return; }
      const pj = partner.get(k);
      if (pj === undefined) { out.push(marked(u, ch.mark("deletion", run()))); return; }
      while (j < pj) out.push(marked(part[j++], ch.mark("insertion", run())));
      out.push(u);
      j = pj + 1;
    });
    while (j < part.length) out.push(marked(part[j++], ch.mark("insertion", run())));
    // The note: whose is whose. Yours: the tracked changes' authors there, and you where the words
    // aren't as sent without them (an edit of yours since, not tracked)
    const who = region.filter((u) => u.track).map((u) => u.track.author);
    const before = region.filter((u) => !u.track || u.track.kind === "del").map((u) => u.key).join("\u0000");
    if (before !== tb.slice(i0, i1).map((u) => u.key).join("\u0000") || !who.length) who.push(o.me || "");
    const mineNames = namesText(who, o.me);
    const them = ch.author;
    const text = `${capital(mineNames)} and ${them} both changed these words: keep one. ${mineNames === "you" ? "Yours" : capital(mineNames)}: ${quote(shown(live))}. ${them}: ${quote(shown(part))}.`;
    const noteId = o.noteId ? o.noteId() : null;
    if (noteId) {
      const note = M.comment.create({ id: noteId });
      for (let k = start; k < out.length; k++) out[k] = marked(out[k], note);
      // (nothing to put it on: both deleted the words, one with a tracked change)
      if (out.length > start) clashes.push({ id: noteId, text });
      else clashes.push({ id: null, text });
    } else clashes.push({ id: null, text });
  };
  const same = new Map();   // (a word the same in all three: where it is in out, and in the version sent)
  // How the words that are the same look: where they changed it, a change of theirs; where you both did,
  // differently, both, noted
  const looks = () => {
    const news = (x) => {
      if (!same.has(x)) return null;
      const i = same.get(x), was = lookOf(tb[i].marks), mine = lookOf(tm[keptM[i]].marks), now = lookOf(tt[keptT[i]].marks);
      return now === was || now === mine ? null : mine === was ? "theirs" : "both";
    };
    const res = [];
    for (let x = 0; x < out.length;) {
      const kind = news(x);
      let y = x + 1;
      while (kind && y < out.length && news(y) === kind) y++;
      const run = out.slice(x, y);
      if (!kind || run.every((u) => !u.node && !u.text.trim())) { res.push(...run); x = y; continue; }   // (spaces alone: no one's change)
      const id = ch.id();
      changes++;
      const before = run.map((u) => marked(u, ch.mark("deletion", id)));
      const now = run.map((u, n) => {
        const { k, track, ...rest } = u, j = keptT[same.get(x + n)], kept = u.marks.filter((m) => !looksOf([m]).length);
        return marked({ ...rest, j, marks: kept.reduce((set, m) => m.addToSet(set), looksOf(tt[j].marks)) }, ch.mark("insertion", id));
      });
      let both = [...before, ...now];
      if (kind === "both") {
        const text = `You and ${ch.author} both changed how these words look: keep one.`, noteId = o.noteId ? o.noteId() : null;
        if (noteId) both = both.map((u) => marked(u, M.comment.create({ id: noteId })));
        clashes.push({ id: noteId, text });
      }
      res.push(...both);
      x = y;
    }
    return res;
  };
  let i0 = 0, m0 = 0, t0 = 0;
  for (let i = 0; i < tb.length; i++) {
    if (keptM[i] < 0 || keptT[i] < 0) continue;
    stretch(i0, i, m0, keptM[i], t0, keptT[i]);
    same.set(out.length, i);
    out.push(tm[keptM[i]]);   // (the same in all three: yours, with its marks)
    i0 = i + 1; m0 = keptM[i] + 1; t0 = keptT[i] + 1;
  }
  stretch(i0, tb.length, m0, tm.length, t0, tt.length);
  if (!o.word) out = looks();
  if (places) {
    // Where each word appears (yours as it reads now: its tracked deletions aside)
    const live = [];
    tm.forEach((u, k) => { if (!u.track || u.track.kind !== "del") live.push(k); });
    const pl = match(tb, live.map((k) => tm[k]));
    if (!pl) return null;
    const note = (units, text) => {
      const id = o.noteId ? o.noteId() : null;
      clashes.push({ id, text });
      return id ? units.map((u) => marked(u, M.comment.create({ id }))) : units;
    };
    out = placeUnits(out, { tb, tm, tt, pairsM: pl.map(([i, x]) => [i, live[x]]), pairsT: pt, ch, me: o.me || "", names: namesText, note });
    // (words and where they appear changed together are one change: counted as what's there)
    const ids = new Set();
    for (const u of out) for (const m of u.marks) if ((m.type === M.insertion || m.type === M.deletion) && m.attrs.id >= firstId && m.attrs.author === ch.author && m.attrs.date === ch.date) ids.add(m.attrs.id);
    ch.count += ids.size - (ch.next - firstId);
    changes = ids.size;
  }
  return { node: mine.type.create(mine.attrs, inlineNodes(out), mine.marks), changes, clashes, agreed };
}
