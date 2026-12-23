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
// Their own earlier changes, still waiting there for Accept or Reject, aren't yours: what they wrote
// since takes their place, as one change under their name against the words as they were before it
// (Reject gives those back), your changes beside them left as they are. (22 Dec 2026: a word they added
// beside one of theirs still waiting was "both changed", and their earlier word came twice.) A change
// waiting there when the copy was sent, whoever's, isn't an edit of anyone's since.
// Someone else's word still waiting to go in, that they took out, is struck out under their name and waits
// still (both changes on it, as Track Changes records it). Such a word already in yours is neither in the
// text as it was nor as it is: it's put aside while the rest is merged. One still waiting whose look they
// changed waits as it looks now.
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
import { placesOf, placeOf, placeUnits, lcsPlaced } from "./combineplaces.js";

const M = schema.marks;
const sameKey = (x, y) => x.key === y.key;

// Someone's new word that someone else has struck out
const isBoth = (marks) => marks.some((m) => m.type === M.insertion) && marks.some((m) => m.type === M.deletion);

// A word's tracked change, if it has one: {kind: "ins" | "del", author}
function trackOf(marks) {
  for (const m of marks) {
    if (m.type === M.insertion) return { kind: "ins", author: m.attrs.author || "" };
    if (m.type === M.deletion) return { kind: "del", author: m.attrs.author || "" };
  }
  return null;
}

// A stretch of words, character by character (an object whole), so a word that a tracked change cuts in
// two reads as the word it is
const letters = (units) => units.flatMap((u) => (u.node ? [u.key] : [...u.key]));

// Whether a stretch of yours reads as the version sent has it (slice): use(u) says which of its words
// have to be read ("in"), which can't be ("out") and which may be either way ("either")
function reads(region, slice, use) {
  const want = letters(slice);
  let at = new Set([0]);
  for (const u of region) {
    const how = use(u);
    if (how === "out") continue;
    const own = letters([u]), next = how === "either" ? new Set(at) : new Set();
    for (const p of at) if (own.every((c, x) => want[p + x] === c)) next.add(p + own.length);
    at = next;
  }
  return at.has(want.length);
}

// Two lists of words lined up as lcs does, but a word counts for more than the spaces around it, so a word
// put in or taken out never leaves the next one unmatched for the spaces beside it (worth three of them, it
// did where four words were put in beside words struck out): [[i, j]], or null when too long.
// sooner(u): of two of the first list that would do as well, the one to take
const NONE = () => false, WORD = 50;   // (a word, in spaces)
export function lineUpWords(a, b, eq = sameKey, sooner = NONE) {
  const n = a.length, m = b.length;
  if (n * m > MAX_CELLS) return null;
  const worth = a.map((u) => (u.key === " " ? 1000 : 1000 * WORD) + (sooner(u) ? 1 : 0));
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1], eq(a[i], b[j]) ? dp[i + 1][j + 1] + worth[i] : 0);
  const pairs = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    if (eq(a[i], b[j]) && dp[i][j] === dp[i + 1][j + 1] + worth[i]) { pairs.push([i, j]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
  }
  return pairs;
}

// Words that a tracked change in yours cuts ("leaf" and an "s" put in): in the other two, where that word
// is, it's cut there too, so it's the same word in all three (put together again as they go in)
const LETTERS = /^[\p{L}\p{N}]+$/u;
// (letters and numbers with nothing between them are one word here, "CO2": else half of it could be taken for
// half of another's, and someone's words end up between the two)
function wholeWords(list) {
  const out = [];
  for (const u of list) {
    const last = out[out.length - 1];
    if (last && !u.node && !last.node && last.marks === u.marks && LETTERS.test(u.key) && LETTERS.test(last.key)) out[out.length - 1] = { ...last, key: last.key + u.key, text: last.text + u.text };
    else out.push(u);
  }
  return out;
}
function cutWords(tm) {
  const cuts = new Map();
  for (const kind of ["ins", "del"]) {   // (as yours reads now, and as it was before its changes)
    let run = [];
    // (and any part of the run: words run together here by the spaces struck out between them may be apart in
    // the other two, so it's the word and the one after it that read as one there)
    const flush = () => {
      for (let n = run.length; n > 1; n--) for (let x = 0; x + n <= run.length; x++) { const part = run.slice(x, x + n), whole = part.join(""); if (!cuts.has(whole)) cuts.set(whole, part); }
      run = [];
    };
    for (const u of tm) {
      if (u.track && u.track.kind !== kind) continue;
      if (u.node || !LETTERS.test(u.key)) flush(); else run.push(u.key);
    }
    flush();
  }
  return cuts;
}
const cutAs = (list, cuts) => (cuts.size ? list.flatMap((u) => (!u.node && cuts.has(u.key) ? cuts.get(u.key).map((s) => ({ ...u, key: s, text: s })) : [u])) : list);

// How much of the version sent a match has found: its words, before its spaces
const weight = (tb, pairs) => pairs.reduce((sum, [i]) => sum + (tb[i].key === " " ? 1 : WORD), 0);

// Whether everything a stretch reads as now is in theirs too, in order, with nothing they deleted back:
// then theirs was written on from it (written: their own tracked changes there)
function holds(written, live, part) {
  if ((lcs(live, part, sameKey) || []).length < live.length) return false;
  const count = (list, key) => list.filter((u) => u.key === key).length;
  return written.every((u) => u.track.kind !== "del" || count(part, u.key) <= count(live, u.key));
}

// Theirs lined up with the version sent by way of yours, which has words of theirs in it already (now:
// yours as it reads): the same word there and here is the same word, so of two spaces it's the one beside
// the same words. pairs [i, j], or null
function throughMine(tb, tm, tt, pm, now, author, match) {
  // (of two spaces, sooner the one someone else put in, still waiting there, with a word that theirs has too:
  // taking out the other says the same)
  const has = new Set(tt.map((u) => u.key)), other = (u) => !!u && !!u.track && u.track.author !== author;
  const inTheirs = match(now.map((k) => tm[k]), tt, (u) => other(u) && (u.key !== " " || [tm[u.k - 1], tm[u.k + 1]].some((w) => other(w) && w.key !== " " && has.has(w.key))));
  if (!inTheirs) return null;
  const sent = new Map(pm.map(([i, k]) => [k, i])), out = [];
  let i0 = 0, j0 = 0, n = 0;
  const between = (i1, j1) => { for (const [x, y] of match(tb.slice(i0, i1), tt.slice(j0, j1)) || []) out.push([i0 + x, j0 + y]); };
  for (const [x, j] of inTheirs) {
    const k = now[x];
    while (n < pm.length && pm[n][1] < k) n++;   // (the version's words that yours has before this one: pm up to n)
    if (sent.has(k)) {
      between(sent.get(k), j);
      out.push([sent.get(k), j]);
      i0 = sent.get(k) + 1;
    } else if (!tm[k].track || tm[k].track.author === author) {
      // (a word put in since, by them or by you, isn't one of the version's: those before it are before it in theirs)
      const i = n < pm.length ? pm[n][0] : tb.length;
      between(i, j);
      i0 = i;
    } else continue;
    j0 = j + 1;
  }
  between(tb.length, tt.length);
  return out;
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
  const words = (n) => wholeWords(tokens(n)).map((u) => (u.node && u.node.childCount ? { ...u, key: `${u.key}${o.word ? "" : `|${contentKey(u.node)}${lookKey(u.node)}`}${places ? `|${placesOf(u.node.mark([]))}` : ""}` } : u));
  const all = words(mine), aside = new Map();   // (the word of yours, by its place, that those put aside come after)
  const tm = [];
  for (const u of all) if (isBoth(u.marks)) aside.set(tm.length - 1, [...(aside.get(tm.length - 1) || []), u]); else tm.push({ ...u, k: tm.length, track: trackOf(u.marks) });
  const cuts = tm.some((u) => u.track) ? cutWords(tm) : new Map();
  const tb = cutAs(words(base), cuts), tt = cutAs(words(theirs), cuts).map((u, j) => ({ ...u, j }));
  const match = (a, b, sooner) => (places ? lcsPlaced(a, b, sameKey, MAX_CELLS) : lineUpWords(a, b, sameKey, sooner));
  // (yours as it was before its tracked changes: without what they inserted)
  const old = [];
  tm.forEach((u, k) => { if (!u.track || u.track.kind !== "ins") old.push(k); });
  let pm = match(tb, old.map((k) => tm[k])), pt = match(tb, tt);
  if (!pm || !pt) return null;
  // (how well a reading of yours, its words at `at`, fits the version sent: how much of that it has, then how
  // little besides, then how many words look the same. Words struck out here can be the same words as those
  // put in beside them, "the" for "the", so having them all isn't enough: the struck-out ones would be taken
  // for those that are there)
  const read = (at, pairs) => { const got = (pairs || []).map(([i, x]) => [i, at[x]]); return { pairs: got, fit: [weight(tb, got), got.length - at.length, got.filter(([i, k]) => lookOf(tb[i].marks) === lookOf(tm[k].marks)).length] }; };
  const better = (x, y) => { const d = x.fit.map((v, n) => v - y.fit[n]).find((v) => v); return d > 0; };
  let as = read(old, pm);
  pm = as.pairs;
  // (a tracked change of theirs in yours, still waiting; and yours as it reads now)
  const theirsBefore = (u) => !!u.track && u.track.author === ch.author;
  const now = tm.map((_, k) => k).filter((k) => !tm[k].track || tm[k].track.kind !== "del");
  if (tm.some((u) => u.track)) {
    // (sent with changes waiting in it: the version sent has the words they put in, as yours reads now, or
    // but for what's been struck out in yours since)
    let asRead = false;
    for (const at of [now, tm.map((_, k) => k)]) { const got = read(at, match(tb, at.map((k) => tm[k]))); if (better(got, as)) { as = got; asRead = true; } }
    pm = as.pairs;
    // (a word that isn't tracked sooner than the same one beside it that is)
    pm = pm.map(([i, k], x) => {
      if (tm[k].track) for (let q = x ? pm[x - 1][1] + 1 : 0; q < (x + 1 < pm.length ? pm[x + 1][1] : tm.length); q++) if (!tm[q].track && sameKey(tm[q], tb[i])) return [i, q];
      return [i, k];
    });
    if (asRead || tm.some(theirsBefore)) pt = throughMine(tb, tm, tt, pm, now, ch.author, match) || pt;
  }
  // Each word of the version sent: where it is in yours (kept as it was: not deleted, tracked or not; one
  // that was waiting there when it was sent, waiting still) and in theirs, or -1
  const keptM = new Int32Array(tb.length).fill(-1), keptT = new Int32Array(tb.length).fill(-1);
  for (const [i, k] of pm) if (!tm[k].track || tm[k].track.kind === "ins") keptM[i] = k;
  const waiting = new Set(pm.filter(([, k]) => tm[k].track && tm[k].track.kind === "ins").map(([, k]) => k));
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
  const sameLook = (x, y) => (!!o.word || lookOf(x.marks) === lookOf(y.marks)) && (!places || placeOf(x.marks) === placeOf(y.marks));
  const alike = (x, y) => sameKey(x, y) && sameLook(x, y);
  const commentsOn = (u) => u.marks.filter((m) => m.type === M.comment);
  // A stretch with changes of theirs waiting in it, or others' that were waiting when the copy was sent,
  // where nothing else of yours has changed: what they have there now, as one change of theirs. What they
  // wrote before and have still is the same words (your comments on them kept), what they haven't is gone.
  // The units
  const wroteOn = (region, part) => {
    const id = ch.id();
    // (what a change of theirs would start from: the words but those they put in, a deletion of theirs as if not made)
    const from = region.filter((u) => (u.track && u.track.kind === "del" ? theirsBefore(u) && !places : !theirsBefore(u)));
    const stay = new Map((lineUpWords(from, part, alike) || []).map(([x, y]) => [from[x], y]));
    const kept = (u) => !!u.track && u.track.kind === "ins" && !theirsBefore(u) && !stay.has(u);
    const before = region.filter((u) => theirsBefore(u) && u.track.kind === "ins"), taken = new Set(stay.values());
    const rest = part.map((_, y) => y).filter((y) => !taken.has(y));
    const again = new Map((lineUpWords(before, rest.map((y) => part[y])) || []).map(([x, y]) => [rest[y], before[x]]));
    const res = [];
    let y = 0, used = false;
    const mine = (u, kind) => { used = true; return marked(bare(u), ch.mark(kind, id)); };
    const theirsTo = (end) => {
      for (; y < end; y++) {
        const had = again.get(y);
        if (had && sameLook(had, part[y])) res.push(mine(had, "insertion"));
        else res.push(mine(had ? { ...part[y], marks: commentsOn(had).reduce((set, m) => m.addToSet(set), part[y].marks) } : part[y], "insertion"));
      }
    };
    for (const u of region) {
      if (stay.has(u)) { theirsTo(stay.get(u)); res.push(theirsBefore(u) ? bare(u) : u); y++; }
      else if (kept(u)) { used = true; res.push(marked(u, ch.mark("deletion", id))); }   // (put in by someone else, waiting: it waits still, struck out)
      else if (u.track && (u.track.kind === "del" ? !theirsBefore(u) : theirsBefore(u))) { if (u.track.kind === "del") res.push(u); }
      else res.push(mine(u, "deletion"));
    }
    theirsTo(part.length);
    // (a comment on words of theirs that they've since written over: on the words there now)
    const had = new Set(again.values()), over = before.filter((u) => !had.has(u)).flatMap(commentsOn);
    if (over.length) for (let x = 0; x < res.length; x++) if (trackOf(res[x].marks)) res[x] = over.reduce(marked, res[x]);
    if (used || before.length) changes++; else { ch.next--; ch.count--; }
    return res;
  };
  // (a unit without the tracked change on it)
  const bare = (u) => ({ ...u, marks: u.marks.filter((m) => m.type !== M.insertion && m.type !== M.deletion), track: null });
  // One stretch between two words the same in all three: base i0-i1, yours m0-m1, theirs t0-t1
  const stretch = (i0, i1, m0, m1, t0, t1) => {
    // (a word of theirs still waiting that they've since made bold, say, has changed though it's the same word)
    const relooked = !o.word && t1 - t0 === i1 - i0 && tm.slice(m0, m1).some(theirsBefore) && tb.slice(i0, i1).some((u, x) => !sameLook(u, tt[t0 + x]));
    if (unchanged(keptT, i0, i1, t0, t1) && !relooked) { for (let k = m0; k < m1; k++) out.push(tm[k]); return; }   // (only yours changed, or neither)
    if (unchanged(keptM, i0, i1, m0, m1) && !tm.slice(m0, m1).some((u) => u.track)) {
      // Only theirs: the words sent deleted, theirs inserted, as one change of theirs
      const id = ch.id();
      changes++;
      for (let k = m0; k < m1; k++) out.push(marked(tm[k], ch.mark("deletion", id)));
      for (let j = t0; j < t1; j++) out.push(marked(tt[j], ch.mark("insertion", id)));
      return;
    }
    // Both changed these words
    let region = tm.slice(m0, m1);
    const part = tt.slice(t0, t1), slice = tb.slice(i0, i1);
    const reading = (list) => list.filter((u) => !u.track || u.track.kind === "ins");
    let live = reading(region);
    const agree = () => live.map((u) => u.key).join("\u0000") === part.map((u) => u.key).join("\u0000");
    if (agree() && !live.some((u, x) => theirsBefore(u) && !sameLook(u, part[x]))) {   // (the same way: nothing to choose)
      for (const u of region) out.push(u);
      agreed++;
      return;
    }
    // (their own name is yours too, combining your own copy: only where it has all you've written here)
    const theirsOnly = ch.author !== (o.me || "") || holds(region.filter(theirsBefore), live, part);
    if (theirsOnly && reads(region, slice, (u) => (!u.track ? "in" : theirsBefore(u) ? "either" : u.track.kind === "ins" ? "in" : "out"))) {
      out.push(...wroteOn(region, part));
      return;
    }
    // (nothing of the stretch changed but by tracked changes: no edit of yours since that isn't tracked)
    const tracked = reads(region, slice, (u) => (u.track ? "either" : "in"));
    let over = [];
    if (theirsOnly && region.some(theirsBefore)) {   // (their own earlier changes there give way to what they have now)
      over = region.filter((u) => theirsBefore(u) && u.track.kind === "ins").flatMap(commentsOn);
      region = region.filter((u) => !theirsBefore(u) || u.track.kind === "del").map((u) => (theirsBefore(u) ? bare(u) : u));
      live = reading(region);
      if (agree()) { out.push(...region.map((u) => over.reduce(marked, u))); agreed++; return; }
    }
    // Theirs beside yours: against the words of yours that aren't tracked
    const plain = [];
    region.forEach((u, k) => { if (!u.track || (u.track.kind === "ins" && (theirsBefore(u) || waiting.has(u.k)))) plain.push(k); });   // (with your own name on both: what both wrote, once; and what was waiting in the version sent)
    const pairs = lineUpWords(plain.map((k) => region[k]), part) || [];
    const partner = new Map(pairs.map(([a, j]) => [plain[a], j]));
    let id = null;
    const run = () => { if (id === null) { id = ch.id(); changes++; } return id; };
    const start = out.length;
    let j = 0;
    region.forEach((u, k) => {
      const pj = partner.get(k);
      if (u.track && pj === undefined && !(u.track.kind === "ins" && !theirsBefore(u) && waiting.has(u.k))) { out.push(u); return; }
      if (pj === undefined) { out.push(marked(u, ch.mark("deletion", run()))); return; }
      while (j < pj) out.push(marked(part[j++], ch.mark("insertion", run())));
      out.push(u);
      j = pj + 1;
    });
    while (j < part.length) out.push(marked(part[j++], ch.mark("insertion", run())));
    if (over.length) for (let k = start; k < out.length; k++) out[k] = over.reduce(marked, out[k]);
    // The note: whose is whose. Yours: the tracked changes' authors there, and you where the words
    // aren't as sent without them (an edit of yours since, not tracked)
    const who = region.filter((u) => u.track).map((u) => u.track.author);
    if (!tracked || !who.length) who.push(o.me || "");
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
      return now === was || now === mine ? null : `${mine === was ? "theirs" : "both"}${tm[keptM[i]].track ? " waiting" : ""}`;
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
      const looked = (u, n) => {
        const { k, track, ...rest } = u, j = keptT[same.get(x + n)], kept = u.marks.filter((m) => !looksOf([m]).length);
        return { ...rest, j, marks: kept.reduce((set, m) => m.addToSet(set), looksOf(tt[j].marks)) };
      };
      // (words still waiting, whoever's, wait as they look now: nothing of the look they had is left to go back to)
      const waits = kind.endsWith(" waiting"), mark = ch.mark("insertion", id);
      let both = waits ? (kind.startsWith("both") ? run : run.map(looked)) : [...run.map((u) => marked(u, ch.mark("deletion", id))), ...run.map((u, n) => marked(looked(u, n), mark))];
      if (kind.startsWith("both")) {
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
    for (const u of out) for (const m of u.marks) if ((m.type === M.insertion || m.type === M.deletion) && m.attrs.id >= firstId && m.attrs.id < ch.next && m.attrs.author === ch.author && m.attrs.date === ch.date) ids.add(m.attrs.id);
    ch.count += ids.size - (ch.next - firstId);
    changes = ids.size;
  }
  for (const [k, units] of [...aside].reverse()) {
    let at = 0;
    out.forEach((u, x) => { if (u.k !== undefined && u.k <= k) at = x + 1; });
    out.splice(at, 0, ...units);
  }
  return { node: mine.type.create(mine.attrs, inlineNodes(out), mine.marks), changes, clashes, agreed };
}
