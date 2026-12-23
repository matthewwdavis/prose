// Combine (Review ▸ Combine…): co-authors' copies of the document folded into this one, as Word's
// Combine does, but three ways: each copy is compared with the version that was sent to them (what
// prose kept when it made the Word file: its "prose-version" stamp, else the version you choose), and
// only what they changed comes in, as tracked changes under their name, onto the document as it is
// now, so what you've changed since isn't undone. Their comments come in on the same words.
// (Browser-free: the tests import it.)
//
// A paragraph both of you changed (you since sending it, or a co-author whose copy was combined
// before: their tracked changes are in yours) is merged word by word (merge3.js): edits to different
// words all come in, theirs tracked; where you both changed the same words, theirs goes in tracked
// beside yours with a note naming whose is whose. Lists, quotes, the abstract, tables (the same rows
// and columns) and figure legends are merged the same way, paragraph by paragraph. What can't be
// merged so (a table reshaped, a paragraph turned into a heading) keeps yours, with theirs in a note
// on it; a paragraph you've deleted that they changed is noted. Text a prose copy has left out, put back
// or put in some Layout versions only, its words the same, is their change too, tracked the same way: a
// figure, table or equation as the old one deleted and the same one, left out, inserted
// (combineplaces.js; a Word copy carries none of this: its version is given with none). (Before 26 Nov 2026 any paragraph
// both changed kept yours, theirs in a comment.)
//
// Blocks they added that still wait in yours since an earlier combine are the same blocks in their next
// copy, whichever version it's compared with (lineUpAll): written on, moved or taken out there, they are
// here, and never come in a second time. Someone else's block still waiting that they took out waits
// still, with a note. (22 Dec 2026: against the version first sent, a waiting paragraph came twice.)
//
// A picture swapped, a heading's level, a paragraph's alignment and other settings of a block are their
// change too: the block as it was deleted, and as it is inserted (combineparts.js). The Supplementary
// Information merges like the text, its figures, tables, notes and data files numbered where they end
// up; what can't go in (yours is in a file of its own, say) is said in the report.

import { Fragment } from "prosemirror-model";
import { schema } from "./schema.js";
import { keyOf, contentKey, lcs, Changes, compareDocs, similarity, CONTAINERS, FIXED } from "./compare.js";
import { mergeText, namesText } from "./merge3.js";
import { placeOf, samePlaces, putAt, placeText, didTo } from "./combineplaces.js";
import { kids, partsOf, followMoves, unchanged, asSent, attrNews, goesAlong, sameValue, settingsText, quoteOf, newsOf, quoted, fromOwnFile } from "./combineparts.js";
import { clean as cleanCopy } from "./submission.js";
import { typedAuthors } from "./switching.js";
import { sameFirst, threadNews } from "./commentedit.js";

const N = schema.nodes;
// (yours has the author block made from Document Info: author lines typed under the title in theirs,
// or in the version sent, aren't text to compare; their filled-in details come in apart: authorapp.js)
function withoutTyped(d) {
  const typed = d.firstChild && d.firstChild.type === N.title ? typedAuthors(d) : null;
  if (!typed) return d;
  const keep = [];
  d.forEach((c, pos) => { if (pos < typed.from || pos >= typed.to) keep.push(c); });
  return d.type.create(d.attrs, keep);
}

// Two runs of blocks paired in order, each with one that's alike (0.4 of their words or more): of the ways
// to do it the one most alike in all, so a paragraph changed a little isn't taken for a new one before it.
// alike(x, y): how alike as[x] and bs[y] are. [[x, y]]
const MOST = 2500;   // (comparisons; more than that, each with the first that's alike)
const SAME_ID = 100;   // (a figure, table or equation by its id: before any likeness)
function pairAlike(n, m, alike) {
  const pairs = [];
  if (n * m > MOST) {
    for (let x = 0, y = 0; x < n; x++) {
      let k = -1;
      for (let t = y; t < m; t++) { const s = alike(x, t); if (s >= SAME_ID) { k = t; break; } if (k < 0 && s >= 0.4) k = t; }
      if (k >= 0) { pairs.push([x, k]); y = k + 1; }
    }
    return pairs;
  }
  const s = Array.from({ length: n }, (_, x) => Array.from({ length: m }, (_, y) => { const v = alike(x, y); return v >= 0.4 ? v : 0; }));
  const best = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) best[x][y] = Math.max(best[x + 1][y], best[x][y + 1], s[x][y] ? best[x + 1][y + 1] + s[x][y] : 0);
  for (let x = 0, y = 0; x < n && y < m;) {
    if (s[x][y] && best[x][y] === best[x + 1][y + 1] + s[x][y]) { pairs.push([x, y]); x++; y++; } else if (best[x][y] === best[x][y + 1]) y++; else x++;
  }
  return pairs;
}

// How the blocks of one version line up with another's: for each block of `as`, its counterpart in
// `bs` ("same", "changed": the index; "gone"), and the blocks of `bs` new after each of `as`
// (after[-1]: before the first). The same words left out, in other versions, or with another citation
// among them, are "changed"
function lineUp(as, bs, word) {
  const ids = new Set(as.map((n) => n.attrs.id).filter(Boolean));
  const anchors = lcs(as, bs, (x, y) => keyOf(x) === keyOf(y)) || [];
  const fate = new Array(as.length).fill(null);
  const after = new Map();
  const addAfter = (i, j) => { if (!after.has(i)) after.set(i, []); after.get(i).push(j); };
  let i = 0, j = 0;
  for (const [ai, bj] of [...anchors, [as.length, bs.length]]) {
    // (between anchors: alike blocks paired in order, the rest gone or new)
    const ra = as.slice(i, ai), rb = bs.slice(j, bj);
    // (a figure, table or equation by its id, whatever its words)
    const pair = new Map(pairAlike(ra.length, rb.length, (x, y) => (ra[x].type !== rb[y].type ? 0 : ra[x].attrs.id && ra[x].attrs.id === rb[y].attrs.id ? SAME_ID
      : rb[y].attrs.id && ids.has(rb[y].attrs.id) ? 0 : similarity(ra[x], rb[y]))));
    let y = 0;
    for (let x = 0; x < ra.length; x++) {
      const k = pair.has(x) ? pair.get(x) : -1;
      if (k < 0) { fate[i + x] = { kind: "gone" }; continue; }
      for (let t = y; t < k; t++) addAfter(i + x - 1, j + t);
      fate[i + x] = { kind: "changed", j: j + k };
      y = k + 1;
    }
    for (let t = y; t < rb.length; t++) addAfter(ai - 1, j + t);
    if (ai < as.length) fate[ai] = { kind: unchanged(as[ai], bs[bj], word) ? "same" : "changed", j: bj };
    i = ai + 1; j = bj + 1;
  }
  return { fate, after };
}

// The comments in a document by the words they're on: [{id, text (the words), before (a few words
// before them), thread}]
function commentsOf(doc, threads = {}) {
  const spans = new Map();
  let prev = "";
  doc.descendants((n) => {
    if (n.isText) {
      for (const m of n.marks) {
        if (m.type !== schema.marks.comment) continue;
        const s = spans.get(m.attrs.id) || { id: m.attrs.id, text: "", before: prev.slice(-40) };
        s.text += n.text;
        spans.set(m.attrs.id, s);
      }
      prev += n.text;
    } else if (n.isBlock) prev += " ";
    return true;
  });
  return [...spans.values()].filter((s) => threads[s.id]).map((s) => ({ ...s, thread: threads[s.id] }));
}

// A comment of theirs that's one of yours (sent with the copy): the same id (a prose copy), else the
// same first message (a Word copy numbers its comments afresh; prose's Word file starts a moved or
// detached comment with what it was on, "(was: …) ", taken off to compare; the message's own id, or
// its text before you edited it: commentedit.js sameFirst). Only then their words.
function yoursOf(id, thread, ours) {
  if (ours[id]) return id;
  const first = thread && thread.thread && thread.thread[0];
  if (!first) return null;
  for (const [oid, t] of Object.entries(ours)) {
    if (sameFirst(t.thread && t.thread[0], first)) return oid;
  }
  return null;
}

// Who changed a block of yours since it was sent: the authors of the tracked changes in it, and you
// where its words aren't as sent without them (an edit of yours, not tracked)
// (but: whose changes aren't told, being the co-author's own)
function whoChanged(base, mine, me, but = null) {
  const who = [];
  let before = "";
  mine.descendants((n) => {
    for (const m of n.marks) if (m.type === schema.marks.insertion || m.type === schema.marks.deletion) { if (but === null || m.attrs.author !== but) who.push(m.attrs.author || ""); }
    if (n.isText && !n.marks.some((m) => m.type === schema.marks.insertion)) before += n.text;
    else if (n.isBlock) before += " ";
    return true;
  });
  for (const m of mine.marks) if (m.type === schema.marks.insertion || m.type === schema.marks.deletion) who.push(m.attrs.author || "");
  const norm = (x) => x.replace(/\s+/g, " ").trim();
  let sent = "";
  base.descendants((n) => { if (n.isText) sent += n.text; else if (n.isBlock) sent += " "; return true; });
  if (norm(before) !== norm(sent) || !who.length) who.push(me || "");
  return namesText(who, me);
}

// A note (a comment from prose) on all of a block's words: the block with its mark, or null when it
// has no words to carry one (a picture alone)
function noted(node, id) {
  const mark = schema.marks.comment.create({ id });
  let any = false;
  const walk = (n) => {
    if (n.isInline) { any = true; return n.mark(mark.addToSet(n.marks)); }
    if (!n.childCount) return n;
    const kids = [];
    n.forEach((c) => kids.push(walk(c)));
    return n.copy(Fragment.fromArray(kids));
  };
  const out = walk(node);
  return any ? out : null;
}

const KIND = { math_display: "equation", data_file: "data file", code_block: "code box", page_break: "page break", landscape: "landscape section", paper_chapter: "chapter",
  heading: "heading", title: "title", figure: "figure legend", table_figure: "table", abstract: "abstract",
  bullet_list: "list", ordered_list: "list", list_item: "list item", blockquote: "quote" };
const kindOf = (n) => KIND[n.type.name] || "paragraph";

// One block both of you changed, merged (merge3.js for its words; a list, quote or abstract block by
// block; a table of the same shape cell by cell; a figure with the same picture by its legend): the
// merged block, or null when it can't be merged so
function mergeBlock(b, m, t, ch, st) {
  if (m.type !== b.type || t.type !== b.type) return null;
  if (b.isTextblock) {
    const got = mergeText(b, m, t, ch, st.o);
    if (!got) return null;
    st.clashes.push(...got.clashes);
    return got.node;
  }
  if (CONTAINERS.has(b.type.name)) {
    const content = mergeBlocks(kids(b), kids(m), kids(t), ch, st);
    try { return m.type.createChecked(m.attrs, Fragment.fromArray(content), m.marks); } catch { return null; }
  }
  if (FIXED.has(b.type.name) && b.childCount === m.childCount && b.childCount === t.childCount) {
    const content = [];
    for (let k = 0; k < b.childCount; k++) {
      const [x, y, z] = [b.child(k), m.child(k), t.child(k)];
      if (unchanged(x, z, st.word)) { content.push(y); continue; }   // (theirs as sent: yours)
      if (attrNews(x, z, st.word).length) return null;   // (a cell's shape or alignment: the table whole)
      const got = mergeBlock(x, y, z, ch, st);
      if (!got) return null;
      content.push(got);
    }
    try { return m.type.createChecked(m.attrs, content, m.marks); } catch { return null; }
  }
  return null;
}

// The same, leaving no trace (a note, a change counted) when it can't be merged
function tryMerge(b, m, t, ch, st) {
  const lists = [st.clashes, st.conflicts, st.leftOut, st.gone], sizes = lists.map((l) => l.length), was = [ch.next, ch.count];
  const got = mergeBlock(b, m, t, ch, st);
  if (!got) { lists.forEach((l, k) => { l.length = sizes[k]; }); [ch.next, ch.count] = was; }
  return got;
}

// (where blocks were joined or cut: merge3.js sees each as a word of its own. The version's joints
// (merged blocks) are dropped after; yours (split blocks) are where the merged words are cut again)
const JOINT_SENT = "", JOINT_MINE = "";

// A block's words, counted (for how much of one is in another)
const wordCounts = (n) => {
  const m = new Map();
  for (const w of n.textBetween(0, n.content.size, " ", " ").toLowerCase().split(/[^\p{L}\p{N}]+/u)) if (w) m.set(w, (m.get(w) || 0) + 1);
  return m;
};
const sizeOf = (m) => { let k = 0; for (const v of m.values()) k += v; return k; };
// How much of a's words are in b (0 to 1)
function within(a, b) {
  const n = sizeOf(a);
  if (!n) return 0;
  let common = 0;
  for (const [w, k] of a) common += Math.min(k, b.get(w) || 0);
  return common / n;
}

// How your blocks came from the version that was sent: groups of its blocks and yours (bs, ms: their
// indices) that are the same text, changed, moved, merged or split, or rewritten; bg/mg: each block's
// group (-1: a block of the version you deleted, a new block of yours).
//   1. the same text in the same order (anchors);
//   2. between anchors, alike blocks in order (changed);
//   3. what's left: a block alike one of yours left anywhere (moved; the most alike first);
//   4. a block left whose words are mostly in a block of yours next to it (merged into it), or a block
//      of yours left whose words are mostly in a block of the version next to it (split from it);
//   5. between anchors still, what's left of the version and of yours, in order, of a kind (rewritten).
// (a block a co-author's tracked change replaced, the old one deleted and the new one after it, is one
// block of yours, the new one: the old goes with it)
export function lineUpMine(B, Ms) {
  const olds = new Map();
  Ms.forEach((m, j) => { if (replacedBy(m, Ms[j + 1])) olds.set(j, j + 1); });
  if (!olds.size) return lineUpBlocks(B, Ms);
  const at = Ms.map((_, j) => j).filter((j) => !olds.has(j));
  const got = lineUpBlocks(B, at.map((j) => Ms[j]));
  const mg = new Array(Ms.length).fill(-1);
  at.forEach((j, x) => { mg[j] = got.mg[x]; });
  for (const [j, k] of olds) mg[j] = mg[k];
  return { groups: got.groups.map((g) => ({ ...g, ms: g.ms.map((x) => at[x]) })), bg: got.bg, mg };
}
const trackedBy = (n, type) => { const m = n && n.marks.find((x) => x.type === type); return m ? (m.attrs.author || "") : null; };
function replacedBy(a, b) {
  const by = trackedBy(a, schema.marks.deletion);
  return by !== null && (!a.isTextblock || !!a.attrs.id) && !!b && a.type === b.type && a.attrs.id === b.attrs.id && trackedBy(b, schema.marks.insertion) === by;
}

// Whether a block has a tracked change or a comment in it (its own mark aside)
function markedInside(n) {
  let any = false;
  n.descendants((c) => { if (c.marks.some((m) => [schema.marks.insertion, schema.marks.deletion, schema.marks.modification, schema.marks.comment].includes(m.type))) any = true; return !any; });
  return any;
}

// A block of theirs waiting in yours as they had it: their own changes in it made, no one else's
function asTheyHad(n, them) {
  const { insertion, deletion, modification, comment } = schema.marks;
  const walk = (x) => {
    const marks = x.marks.filter((m) => ![insertion, deletion, modification, comment].includes(m.type));
    if (x.isText) return x.mark(marks);
    const list = [];
    x.forEach((c) => {
      const ins = trackedBy(c, insertion), del = trackedBy(c, deletion);
      if ((ins === null || ins === them) && del !== them) list.push(walk(c));
    });
    return x.type.create(x.attrs, list, marks);
  };
  return walk(n);
}

// A block of yours as it was before what they changed in it, waiting still, or null when someone else has
// changed something in it too
function beforeThem(n, them) {
  const { insertion, deletion, modification } = schema.marks;
  let others = false;
  const walk = (x) => {
    if (x.isText) return x;
    const list = [];
    x.forEach((c) => {
      const tracked = c.marks.filter((m) => [insertion, deletion, modification].includes(m.type));
      if (tracked.some((m) => m.attrs.author !== them || m.type === modification)) others = true;
      if (trackedBy(c, insertion) === null) list.push(walk(c.mark(c.marks.filter((m) => !tracked.includes(m)))));
    });
    return x.type.create(x.attrs, list, x.marks);
  };
  const out = walk(n);
  return others ? null : out;
}

// How yours, and theirs, line up with the version sent (lineUpMine, lineUp), where yours has blocks they
// added that still wait since an earlier combine. Those are the same blocks in their copy, not new ones,
// also where the version sent hasn't them (it was sent before they were added): then they're put into it,
// where yours has them, as they had them. The rest is lined up without them, so when one has moved it's
// that one that has, not the paragraphs around it.
// {B (the version, with them), lm, bt, dropped: blocks of yours (indices) that are elsewhere in theirs now}
function lineUpAll(B, Ms, T, them, word) {
  const theirsIn = (j) => trackedBy(Ms[j], schema.marks.insertion) === them && !(j && replacedBy(Ms[j - 1], Ms[j]));
  if (!Ms.some((_, j) => theirsIn(j))) return { B, lm: lineUpMine(B, Ms), bt: lineUp(B, T, word), dropped: new Set() };
  // (yours without them first, and them with what's left of the version: none takes another's place)
  const lm = { groups: [], bg: new Array(B.length).fill(-1), mg: new Array(Ms.length).fill(-1) };
  for (const pick of [(j) => !theirsIn(j), theirsIn]) {
    const bs = B.map((_, i) => i).filter((i) => lm.bg[i] < 0), ms = Ms.map((_, j) => j).filter(pick);
    for (const g of lineUpMine(bs.map((i) => B[i]), ms.map((j) => Ms[j])).groups) {
      const one = { ...g, bs: g.bs.map((i) => bs[i]), ms: g.ms.map((j) => ms[j]) };
      if (pick === theirsIn && one.kind === "rewritten") continue;
      for (const i of one.bs) lm.bg[i] = lm.groups.length;
      for (const j of one.ms) lm.mg[j] = lm.groups.length;
      lm.groups.push(one);
    }
  }
  const alone = (j) => { const g = lm.groups[lm.mg[j]]; return g.bs.length === 1 && g.ms.length === 1; };
  const waiting = Ms.map((_, j) => j).filter((j) => theirsIn(j) && (lm.mg[j] < 0 || alone(j)));
  const had = new Map(waiting.map((j) => [j, lm.mg[j] < 0 ? asTheyHad(Ms[j], them) : B[lm.groups[lm.mg[j]].bs[0]]]));
  // Each with the block of theirs it's likeliest to be, unless that's likelier one of the version's others
  const own = B.filter((_, i) => lm.bg[i] < 0 || !lm.groups[lm.bg[i]].ms.some((j) => had.has(j)));
  const exact = new Set((lcs(own, T, (x, y) => keyOf(x) === keyOf(y)) || []).map(([, k]) => k)), like = new Map();
  const other = (k) => {
    if (!like.has(k)) like.set(k, exact.has(k) ? Infinity : Math.max(0, ...own.map((b) => (b.type === T[k].type ? similarity(b, T[k]) : 0))));
    return like.get(k);
  };
  const cands = [];
  for (const j of waiting) for (let k = 0; k < T.length; k++) {
    const m = had.get(j), n = T[k];
    if (m.type !== n.type) continue;
    const s = m.attrs.id && m.attrs.id === n.attrs.id ? 3 : keyOf(m) === keyOf(n) ? 2 : m.isLeaf ? 0 : Math.max(similarity(m, n), sizeOf(wordCounts(m)) > 1 && within(wordCounts(m), wordCounts(n)) >= 0.6 ? 0.4 : 0);
    if (s >= 0.4 && s > other(k)) cands.push([s, j, k]);
  }
  cands.sort((a, b) => b[0] - a[0] || a[1] - b[1] || a[2] - b[2]);
  const pairs = new Map(), ks = new Set();   // (j: k)
  for (const [, j, k] of cands) if (!pairs.has(j) && !ks.has(k)) { pairs.set(j, k); ks.add(k); }
  // The version with those it hasn't: each after the block before it in yours
  const next = new Map();
  for (const j of [...pairs.keys()].sort((a, b) => a - b)) {
    if (lm.mg[j] >= 0) continue;
    let x = j - 1;
    while (x >= 0 && lm.mg[x] < 0) x--;
    const i = x < 0 ? -1 : Math.max(...lm.groups[lm.mg[x]].bs);
    if (!next.has(i)) next.set(i, []);
    next.get(i).push(j);
  }
  const all = [], now = [], added = [], bg = [], mg = lm.mg.slice(), put = new Set();
  const add = (i) => { for (const j of next.get(i) || []) { mg[j] = lm.groups.length + added.length; bg.push(mg[j]); put.add(j); added.push({ bs: [all.push(had.get(j)) - 1], ms: [j], kind: "changed" }); } };
  add(-1);
  B.forEach((b, i) => { now[i] = all.push(b) - 1; bg.push(lm.bg[i]); add(i); });
  const groups = [...lm.groups.map((g) => ({ ...g, bs: g.bs.map((i) => now[i]) })), ...added];
  // Theirs lined up without them
  const at = new Map([...pairs].map(([j, k]) => [groups[mg[j]].bs[0], [j, k]]));
  const bi = all.map((_, i) => i).filter((i) => !at.has(i)), ti = T.map((_, k) => k).filter((k) => !ks.has(k));
  const rest = lineUp(bi.map((i) => all[i]), ti.map((k) => T[k]), word);
  const fate = new Array(all.length).fill(null), after = new Map(), dropped = new Set(), fixed = [];
  rest.fate.forEach((f, x) => { fate[bi[x]] = f.kind === "gone" ? f : { ...f, j: ti[f.j] }; if (f.kind !== "gone") fixed.push([bi[x], ti[f.j]]); });
  const there = [], news = [];
  for (const [i, [j, k]] of [...at].sort((a, b) => a[0] - b[0])) {
    const same = unchanged(all[i], T[k], word), stays = fixed.every(([x, y]) => (x < i) === (y < k));
    // (moved since: it goes where theirs has it, unless there may be something of someone else's in it)
    if (!stays && !markedInside(Ms[j]) && (put.has(j) ? same : asSent(all[i], Ms[j], word))) { fate[i] = { kind: "gone" }; dropped.add(j); news.push([Math.max(-1, ...fixed.filter(([, y]) => y < k).map(([x]) => x)), k]); continue; }
    fate[i] = { kind: same ? "same" : "changed", j: k };
    if (stays) { fixed.push([i, k]); there.push([i, k]); }
  }
  for (const [x, list] of rest.after) for (const y of list) news.push([x < 0 ? -1 : bi[x], ti[y]]);
  for (const [x, k] of news.sort((a, b) => a[1] - b[1])) {   // (a new one of theirs after or before one of these is so here)
    const i = Math.min(Math.max(x, ...there.filter(([, y]) => y < k).map(([w]) => w)), ...there.filter(([, y]) => y > k).map(([w]) => w - 1));
    if (!after.has(i)) after.set(i, []);
    after.get(i).push(k);
  }
  return { B: all, lm: { groups, bg, mg }, bt: { fate, after }, dropped };
}

function lineUpBlocks(B, Ms) {
  const groups = [];
  const bg = new Array(B.length).fill(-1), mg = new Array(Ms.length).fill(-1);
  const add = (bs, ms, kind) => { const g = groups.length; groups.push({ bs, ms, kind }); for (const i of bs) bg[i] = g; for (const j of ms) mg[j] = g; };
  const anchors = lcs(B, Ms, (x, y) => keyOf(x) === keyOf(y)) || [];
  for (const [i, j] of anchors) add([i], [j], "same");
  // (a figure, table or equation is itself wherever it is and whatever its words: by its id)
  B.forEach((b, i) => {
    if (bg[i] >= 0 || !b.attrs.id) return;
    const j = Ms.findIndex((m, k) => mg[k] < 0 && m.type === b.type && m.attrs.id === b.attrs.id);
    if (j >= 0) add([i], [j], "moved");
  });
  const gaps = [];
  let i0 = 0, j0 = 0;
  for (const [ai, aj] of [...anchors, [B.length, Ms.length]]) { gaps.push([i0, ai, j0, aj]); i0 = ai + 1; j0 = aj + 1; }
  for (const [a0, a1, b0, b1] of gaps) {
    const xs = [], ys = [];
    for (let x = a0; x < a1; x++) if (bg[x] < 0) xs.push(x);
    for (let t = b0; t < b1; t++) if (mg[t] < 0) ys.push(t);
    for (const [x, y] of pairAlike(xs.length, ys.length, (a, b) => (B[xs[a]].type === Ms[ys[b]].type ? similarity(B[xs[a]], Ms[ys[b]]) : 0))) add([xs[x]], [ys[y]], "changed");
  }
  const leftB = () => B.map((_, i) => i).filter((i) => bg[i] < 0);
  const leftM = () => Ms.map((_, j) => j).filter((j) => mg[j] < 0);
  // 3. Moved
  const cands = [];
  for (const i of leftB()) for (const j of leftM()) {
    if (B[i].type !== Ms[j].type) continue;
    const s = keyOf(B[i]) === keyOf(Ms[j]) ? 1 : similarity(B[i], Ms[j]);
    if (s >= 0.5) cands.push([s, i, j]);
  }
  cands.sort((a, b) => b[0] - a[0]);
  for (const [, i, j] of cands) if (bg[i] < 0 && mg[j] < 0) add([i], [j], "moved");
  // 4. Merged and split (blocks of text only, of two words or more)
  const wb = B.map(wordCounts), wm = Ms.map(wordCounts);
  const gapOf = (i) => gaps.find(([a0, a1]) => i >= a0 && i < a1);
  for (let grew = true; grew;) {
    grew = false;
    for (const i of leftB()) {
      if (!B[i].isTextblock || sizeOf(wb[i]) < 2) continue;
      // (into the block of yours that has its neighbour's words, or a block of yours left over beside it)
      const near = new Set();
      for (const n of [i - 1, i + 1]) if (n >= 0 && n < B.length && bg[n] >= 0) for (const j of groups[bg[n]].ms) near.add(j);
      const gap = gapOf(i);
      if (gap) for (let j = gap[2]; j < gap[3]; j++) if (mg[j] < 0) near.add(j);
      let best = -1, score = 0.6;
      for (const j of near) if (Ms[j].isTextblock && within(wb[i], wm[j]) >= score) { score = within(wb[i], wm[j]); best = j; }
      if (best < 0) continue;
      if (mg[best] >= 0) { const g = groups[mg[best]]; g.bs.push(i); g.bs.sort((a, b) => a - b); g.kind = "merged"; bg[i] = mg[best]; }
      else add([i], [best], "merged");
      grew = true;
    }
    for (const j of leftM()) {
      if (!Ms[j].isTextblock || sizeOf(wm[j]) < 2) continue;
      let best = -1, score = 0.6;
      for (const n of [j - 1, j + 1]) {
        if (n < 0 || n >= Ms.length || mg[n] < 0) continue;
        for (const i of groups[mg[n]].bs) if (B[i].isTextblock && within(wm[j], wb[i]) >= score) { score = within(wm[j], wb[i]); best = n; }
      }
      if (best < 0) continue;
      const g = groups[mg[best]];
      g.ms.push(j); g.ms.sort((a, b) => a - b); g.kind = "split"; mg[j] = mg[best];
      grew = true;
    }
  }
  // 5. Rewritten
  for (const [a0, a1, b0, b1] of gaps) {
    const ml = [];
    for (let j = b0; j < b1; j++) if (mg[j] < 0) ml.push(j);
    let y = 0;
    for (let i = a0; i < a1; i++) {
      if (bg[i] >= 0) continue;
      const k = ml.findIndex((j, at) => at >= y && Ms[j].type === B[i].type);
      if (k >= 0) { add([i], [ml[k]], "rewritten"); y = k + 1; }
    }
  }
  return { groups, bg, mg };
}

// A block's text cut where your blocks met (JOINT_MINE), the version's joints (JOINT_SENT) taken out:
// the pieces' inline content
function cutAt(content) {
  const parts = [[]];
  content.forEach((n) => {
    if (!n.isText) { parts[parts.length - 1].push(n); return; }
    const segs = n.text.split(JOINT_MINE);
    segs.forEach((seg, k) => {
      if (k) parts.push([]);
      const text = seg.split(JOINT_SENT).join("");
      if (text) parts[parts.length - 1].push(schema.text(text, n.marks));
    });
  });
  return parts.map((list) => Fragment.fromArray(list));
}

// A note (a comment from prose) on the last word of a block's text (or the first: atEnd false): the
// block with it, or null when it has no words
function noteOnEdge(node, id, atEnd = true) {
  const mark = schema.marks.comment.create({ id });
  const walk = (n) => {
    if (n.isTextblock) {
      const kids = [];
      n.forEach((c) => kids.push(c));
      const order = atEnd ? kids.map((_, k) => kids.length - 1 - k) : kids.map((_, k) => k);
      for (const k of order) {
        const c = kids[k];
        if (c.isText) {
          const m = atEnd ? /\S+\s*$/.exec(c.text) : /^\s*\S+/.exec(c.text);
          if (!m) continue;
          const cut = atEnd ? m.index : m[0].length;
          const a = c.text.slice(0, cut), b = c.text.slice(cut);
          const [plain, marked] = atEnd ? [a, b] : [b, a];
          const parts = [];
          const w = schema.text(marked, mark.addToSet(c.marks));
          if (atEnd) { if (plain) parts.push(schema.text(plain, c.marks)); parts.push(w); } else { parts.push(w); if (plain) parts.push(schema.text(plain, c.marks)); }
          kids.splice(k, 1, ...parts);
          return n.copy(Fragment.fromArray(kids));
        }
      }
      return null;
    }
    const kids = [];
    n.forEach((c) => kids.push(c));
    const order = atEnd ? kids.map((_, k) => kids.length - 1 - k) : kids.map((_, k) => k);
    for (const k of order) {
      const got = walk(kids[k]);
      if (got) { kids[k] = got; return n.copy(Fragment.fromArray(kids)); }
    }
    return null;
  };
  return walk(node);
}

// The blocks of one level (the document's, a list's, a quote's) merged: yours in your order, each with
// their changes (lineUpMine: a block of yours found wherever you moved it, and in the blocks you merged
// or split), and their new blocks after the block of yours theirs followed. st: {o, clashes,
// conflicts, leftOut, gone}
function mergeBlocks(B, Ms, T, ch, st) {
  const them = ch.author;
  const { lm, bt, dropped, ...sent } = lineUpAll(B, Ms, T, them, st.word);
  B = sent.B;
  const me = st.o.me;
  const INS = schema.marks.insertion;
  const pieces = new Map();   // (each block of yours, merged)
  // Where a block of the version is now: its group's last block of yours; one you deleted, the block
  // of yours before it (the start: -1)
  const whereNow = (i) => {
    for (let k = i; k >= 0; k--) if (lm.bg[k] >= 0) return Math.max(...lm.groups[lm.bg[k]].ms);
    return -1;
  };
  // A note on a block (all its words): the block with it; where it has none, the note in the report only
  const noteOn = (node, text, list) => {
    const id = st.o.noteId();
    const withNote = noted(node, id);
    list.push({ id: withNote ? id : null, note: text, text });
    if (!withNote) st.gone.push(text);
    return withNote || node;
  };
  // One block of the version, one of yours (the same, changed, moved or rewritten), with theirs: the
  // block merged, or the two blocks a change of a whole one makes (the old, then the new)
  const one = (i, j, kind) => {
    const tf = bt.fate[i];
    const what = kindOf(Ms[j]);
    if (tf.kind === "changed" && kind !== "rewritten" && (!samePlaces(B[i], T[tf.j]) || attrNews(B[i], T[tf.j], st.word).length)) return moved(B[i], Ms[j], T[tf.j]);
    if (kind === "rewritten") {
      const text = tf.kind === "gone"
        ? `${them} deleted this ${what}'s earlier version, which ${whoChanged(B[i], Ms[j], me)} rewrote since it was sent.`
        : `${them} ${didTo(B[i], T[tf.j], keyOf(B[i]) === keyOf(T[tf.j]))} this ${what}'s earlier version, which ${whoChanged(B[i], Ms[j], me)} rewrote since it was sent. ${them}'s: “${quoteOf(T[tf.j])}”`;
      return noteOn(Ms[j], text, st.leftOut);
    }
    if (tf.kind === "gone") {
      if (deletedBlock(Ms[j]) !== null) return Ms[j];   // (deleted already, by a tracked change: the same)
      const by = trackedBy(Ms[j], INS), sent = asSent(B[i], Ms[j], st.word) && !markedInside(Ms[j]);
      if (by === them && sent) { ch.id(); return []; }   // (their own, still waiting, taken back: nothing left to decide)
      if (by !== null && by !== them && sent) return noteOn(Ms[j], `${them} deleted this ${what}, which ${namesText([by], me)} added and is still waiting: keep it, or reject it.`, st.conflicts);
      // (only their own changes wait in it: the whole of it deleted instead, as it was before them)
      const was = by === null && markedInside(Ms[j]) ? beforeThem(Ms[j], them) : null;
      if (was && !attrNews(B[i], was).length && [was, asTheyHad(Ms[j], them)].some((x) => contentKey(x) === contentKey(B[i]))) return was.mark(ch.mark("deletion", ch.id()).addToSet(was.marks));
      if (contentKey(B[i]) === contentKey(Ms[j]) && !attrNews(B[i], Ms[j]).length && trackedBy(Ms[j], schema.marks.insertion) === null) return Ms[j].mark(ch.mark("deletion", ch.id()).addToSet(Ms[j].marks));
      return noteOn(Ms[j], `${them} deleted this ${what}, which ${whoChanged(B[i], Ms[j], me, them)} changed since it was sent.`, st.conflicts);
    }
    const merged = tryMerge(B[i], Ms[j], T[tf.j], ch, st);
    if (!merged && canSwap(B[i], Ms[j])) return swapped(Ms[j], T[tf.j]);
    if (!merged) {
      return noteOn(Ms[j], `${them} also changed this ${what}, which ${whoChanged(B[i], Ms[j], me)} changed since it was sent. ${them}'s: “${quoteOf(T[tf.j])}”`, st.conflicts);
    }
    // (a block a co-author's tracked change deleted, that they changed: both kept, noted)
    const by = deletedBlock(Ms[j]);
    if (by === null) return merged;
    return noteOn(merged, `${capitalName(namesText([by], me))} deleted this ${what} and ${them} changed it: keep one (${them}'s changes are tracked in it).`, st.clashes);
  };
  // Theirs in the place of yours, whole (yours is as it was sent, and theirs can't be merged into it: a
  // table with another row): one change
  // (one still waiting to go in, of theirs: as it is now; someone else's can't carry a second change)
  const canSwap = (b, m) => asSent(b, m, st.word) && [null, them].includes(trackedBy(m, INS));
  const swapped = (m, t) => {
    const id = ch.id(), own = m.marks.find((x) => x.type === INS);
    if (own) return t.mark(own.addToSet(t.marks));
    return [m.mark(ch.mark("deletion", id).addToSet(m.marks)), t.mark(ch.mark("insertion", id).addToSet(t.marks))];
  };
  // One block of theirs that has its words, or itself, in another place than it was sent (left out, put
  // back, in other versions), or other settings (a figure's picture, a heading's level), and yours
  const moved = (b, m, t) => {
    const what = kindOf(m), del = schema.marks.deletion, ins = schema.marks.insertion;
    const was = placeOf(b.marks), mine = placeOf(m.marks), theirs = placeOf(t.marks);
    // Its settings that they changed (and yours don't have already); those you both did
    const news = attrNews(b, t, st.word).filter((k) => !sameValue(k, m.attrs[k], t.attrs[k]));
    const both = news.filter((k) => !sameValue(k, m.attrs[k], b.attrs[k]));
    const saying = news.length ? ` (${settingsText(news)})` : "";
    // Its words, merged (the block's own place and settings apart)
    const bare = (n) => putAt(n.type.create(b.attrs, n.content, n.marks), "");
    let merged = m;
    if (!unchanged(bare(b), bare(t), st.word)) {
      merged = tryMerge(bare(b), m, bare(t), ch, st);
      if (!merged && canSwap(b, m)) return swapped(m, t);
      if (!merged) return noteOn(m, `${them} also changed this ${what}${saying}, which ${whoChanged(b, m, me)} changed since it was sent${placed(b, t)}. ${them}'s: “${quoteOf(t)}”`, st.conflicts);
    }
    const by = trackedBy(m, del);
    const elsewhere = theirs !== was && theirs !== mine;
    if (!elsewhere && !news.length) {
      return by === null ? merged : noteOn(merged, `${capitalName(namesText([by], me))} deleted this ${what} and ${them} ${didTo(b, t, keyOf(b) === keyOf(t))} it: keep one.`, st.clashes);
    }
    // The whole block somewhere else, or set otherwise: as it was deleted, and as it is inserted, one change
    if (by !== null) return noteOn(merged, `${capitalName(namesText([by], me))} deleted this ${what} and ${them} ${elsewhere ? didTo(b, t, true) : "changed"} it${saying}: keep the deletion, or reject it and do the same here.`, st.clashes);
    const id = ch.id();
    const taken = Object.fromEntries([...news, ...goesAlong(news, t)].map((k) => [k, t.attrs[k]]));
    const there = putAt(merged.type.create({ ...merged.attrs, ...taken }, merged.content, merged.marks), elsewhere ? theirs : mine);
    const put = there.mark(ch.mark("insertion", id).addToSet(there.marks));
    const other = trackedBy(m, ins);
    if (other === them || (other !== null && !both.length && !(elsewhere && mine !== was))) return there;   // (still waiting to go in: it waits as it is now)
    if (other !== null || both.length || (elsewhere && mine !== was)) {   // (both changed it: both kept, noted)
      const who = other !== null ? other : me, n = namesText([who], me);
      const shown = ["tex", "level", "align", "start"].filter((k) => news.includes(k));
      const set = (x) => settingsText(news) + (shown.length ? ` “${shown.map((k) => x.attrs[k] ?? "as usual").join(", ")}”` : "");
      const where = !elsewhere ? ` ${n === "you" ? "Yours" : capitalName(n)}, first: ${set(m)}. ${them}: ${set(t)}, after it.`
        : mine !== was ? ` ${n === "you" ? "Yours" : capitalName(n)}: ${placeText(mine)}. ${them}: ${placeText(theirs)}.` : ` ${them}: ${placeText(theirs)}.`;
      const old = other !== null ? m : m.mark(ch.mark("deletion", id).addToSet(m.marks));
      return [old, noteOn(put, `${capitalName(n)} and ${them} both changed this ${what}: keep one.${where}`, st.clashes)];
    }
    return [m.mark(ch.mark("deletion", id).addToSet(m.marks)), put];
  };
  const placed = (b, t) => (placeOf(b.marks) === placeOf(t.marks) ? "" : ` (${them}: ${placeText(placeOf(t.marks))})`);
  // Blocks of the version merged into one of yours, or one split into several of yours: their words
  // joined (with the joints marked), merged word by word, and cut again where yours are cut
  const regroup = (g) => {
    const bs = g.bs.map((i) => B[i]), ms = g.ms.map((j) => Ms[j]);
    const ts = g.bs.map((i) => { const f = bt.fate[i]; return f.kind === "changed" ? T[f.j] : f.kind === "gone" ? null : B[i]; });
    if (![...bs, ...ms, ...ts.filter(Boolean)].every((n) => n.isTextblock)) return null;
    const join = (nodes, joint) => {
      let c = Fragment.empty;
      nodes.forEach((n, k) => { if (k) c = c.append(Fragment.from(schema.text(joint))); if (n) c = c.append(n.content); });
      return c;
    };
    const P = N.paragraph;
    let got;
    try { got = mergeText(P.create(null, join(bs, JOINT_SENT)), P.create(null, join(ms, JOINT_MINE)), P.create(null, join(ts, JOINT_SENT)), ch, st.o); } catch { return null; }
    if (!got) return null;
    const parts = cutAt(got.node.content);
    if (parts.length !== ms.length) return null;
    try {
      const out = ms.map((m, k) => m.type.createChecked(m.attrs, parts[k], m.marks));
      st.clashes.push(...got.clashes);
      return out;
    } catch { return null; }
  };
  // Each block of yours, merged
  for (const j of dropped) { pieces.set(j, []); ch.id(); }   // (moved in theirs: new there)
  for (const g of lm.groups) {
    if (g.ms.some((j) => dropped.has(j))) continue;
    const changed = g.bs.some((i) => bt.fate[i] && bt.fate[i].kind !== "same");
    if (!changed) { for (const j of g.ms) pieces.set(j, Ms[j]); continue; }
    if (g.bs.length === 1 && g.ms.length === 1) { pieces.set(g.ms[0], one(g.bs[0], g.ms[0], g.kind)); continue; }
    const got = regroup(g);
    if (got) {
      g.ms.forEach((j, k) => pieces.set(j, got[k]));
      // (their other settings of a block that's no longer one of its own: said)
      const set = g.bs.flatMap((i) => (bt.fate[i].kind === "changed" ? attrNews(B[i], T[bt.fate[i].j], st.word) : []));
      if (set.length) pieces.set(g.ms[0], noteOn(got[0], `${them} also changed the text you ${g.kind === "split" ? "split" : "joined"} here since it was sent (${settingsText(set)}).`, st.conflicts));
      continue;
    }
    // (can't be merged so: yours, theirs in a note on the first)
    g.ms.forEach((j) => pieces.set(j, Ms[j]));
    const theirs = g.bs.map((i) => { const f = bt.fate[i]; return f.kind === "changed" ? quoteOf(T[f.j]) : f.kind === "gone" ? "" : quoteOf(B[i]); }).filter(Boolean).join(" ");
    pieces.set(g.ms[0], noteOn(Ms[g.ms[0]], `${them} also changed the text you ${g.kind === "split" ? "split" : "joined"} here since it was sent. ${them}'s: “${theirs}”`, st.conflicts));
  }
  // Their changes to blocks you deleted: a note on the words next to where the block was
  for (let i = 0; i < B.length; i++) {
    const f = bt.fate[i];
    if (lm.bg[i] >= 0 || !f || f.kind !== "changed") continue;
    const at = whereNow(i);
    const target = at >= 0 ? at : Ms.findIndex((_, j) => pieces.has(j) || lm.mg[j] < 0);
    const what = kindOf(B[i]);
    const text = `${them} ${didTo(B[i], T[f.j], keyOf(B[i]) === keyOf(T[f.j]))} the ${what} that came ${at >= 0 ? "after" : "before"} this one, which you've deleted since it was sent. ${them}'s: “${quoteOf(T[f.j])}”`;
    // (a block of yours that's two now, the old and the new: the one next to where it was)
    const now = target >= 0 ? [].concat(pieces.get(target) || Ms[target]) : [];
    const node = now.length ? now[at >= 0 ? now.length - 1 : 0] : null;
    const id = st.o.noteId();
    const withNote = node ? noteOnEdge(node, id, at >= 0) : null;
    if (withNote) { pieces.set(target, now.map((n) => (n === node ? withNote : n))); st.leftOut.push({ id, note: text, text }); }
    else { st.leftOut.push({ id: null, note: text, text }); st.gone.push(text); }
  }
  // Their new blocks: after the block of yours theirs followed
  const theirsAt = new Map();
  for (let i = -1; i < B.length; i++) {
    const js = bt.after.get(i);
    if (!js) continue;
    const at = i < 0 ? -1 : whereNow(i);
    if (!theirsAt.has(at)) theirsAt.set(at, []);
    theirsAt.get(at).push(...js.map((k) => T[k].mark(ch.mark("insertion", ch.id()).addToSet(T[k].marks))));
  }
  // At one place, new blocks of yours and theirs: yours first, then theirs; a new section (from its
  // heading on) after the new paragraphs, so no one's paragraph goes under the other's heading; a
  // subsection of theirs deeper than a section of yours before yours
  const together = (mine, theirs) => {
    const cut = (run) => { const k = run.findIndex((n) => n.type === N.heading); return k < 0 ? [run, []] : [run.slice(0, k), run.slice(k)]; };
    const [ml, mr] = cut(mine), [tl, tr] = cut(theirs);
    const deeper = tr.length && mr.length && tr[0].attrs.level > mr[0].attrs.level;
    return [...ml, ...tl, ...(deeper ? [...tr, ...mr] : [...mr, ...tr])];
  };
  const out = [];
  const at = (place, j) => {   // (yours new from j on, with theirs at place: the index after yours)
    const run = [];
    while (j < Ms.length && lm.mg[j] < 0) run.push(...[].concat(pieces.get(j) || Ms[j])), j++;
    out.push(...together(run, theirsAt.get(place) || []));
    return j;
  };
  let j = theirsAt.has(-1) ? at(-1, 0) : 0;
  for (; j < Ms.length; j++) {
    out.push(...[].concat(pieces.get(j) || Ms[j]));
    if (theirsAt.has(j)) j = at(j, j + 1) - 1;
  }
  return out;
}

// (a block deleted by a tracked change: whose)
function deletedBlock(n) {
  const m = n.marks.find((x) => x.type === schema.marks.deletion);
  return m ? (m.attrs.author || "") : null;
}
const capitalName = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// (a note's id: a comment's, as the app makes them)
let seq = 0;
const newNoteId = () => `c${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

// The title and the abstract: merged as the rest; a title one of the three hasn't, as an empty one
// (blocks: the merged ones, none where there's none)
function mergeFront(b, m, t, ch, st) {
  const out = [], none = N.title.create();
  if ((m.title || t.title) && !unchanged(b.title || none, t.title || none, st.word)) out.push(mergeBlock(b.title || none, m.title || none, t.title || none, ch, st) || m.title || t.title);
  else if (m.title) out.push(m.title);
  const list = (n) => (n ? kids(n) : []);
  const paras = mergeBlocks(list(b.abstract), list(m.abstract), list(t.abstract), ch, st);
  if (paras.length) out.push(N.abstract.create(m.abstract ? m.abstract.attrs : null, paras, m.abstract ? m.abstract.marks : null));
  return out;
}

// The Supplementary Information: in the document on both sides, merged like the text; one they added
// comes in, one they took out goes, tracked. In a file of its own on either side, it isn't here to
// merge: said (st.said), with what they changed. blocks: the merged text, for a note where yours was
function mergeSupplement(b, m, t, blocks, ch, st) {
  const them = ch.author, SI = "the Supplementary Information";
  const news = newsOf(b.supp || [], t.supp || [], st.word);
  if (m.link) {
    if (t.supp && news.any) st.said.push(`${them} ${b.supp || b.link ? "changed" : "added"} ${SI}, which is in a file of its own here (“${m.link.attrs.file}”): make the change there.${quoted(news.quotes)}`);
    else if (!t.supp && !t.link && (b.supp || b.link)) st.said.push(`${them} took out ${SI}: yours, in a file of its own (“${m.link.attrs.file}”), stays.`);
    else if (t.link && (!b.link || t.link.attrs.file !== b.link.attrs.file) && t.link.attrs.file !== m.link.attrs.file) st.said.push(`${them}'s copy has ${SI} in another file, “${t.link.attrs.file}”: yours stays “${m.link.attrs.file}”.`);
    return m.link;
  }
  const keep = m.supp && m.supp.length ? N.supplement.create(null, m.supp) : null;
  if (t.link) {
    if (!b.link) st.said.push(`${them} moved ${SI} into a file of its own (“${t.link.attrs.file}”)${keep ? ": yours stays in the document" : ""}. What they changed in it is in that file, not here.`);
    return keep;
  }
  if (b.link && !t.supp) { st.said.push(`${them} took out ${SI}, which was in a file of its own${keep ? ": yours stays" : ""}.`); return keep; }
  if (!news.any) return keep;
  if (!keep && b.supp) {   // (you've taken it out)
    if (!t.supp) return null;
    const text = `${them} changed ${SI}, which you've taken out since it was sent.${quoted(news.quotes)}`;
    const id = st.o.noteId(), last = blocks.length - 1;
    const withNote = last >= 0 ? noteOnEdge(blocks[last], id) : null;
    if (withNote) blocks[last] = withNote; else st.gone.push(text);
    st.leftOut.push({ id: withNote ? id : null, note: text, text });
    return null;
  }
  const content = mergeBlocks(b.supp || [], m.supp || [], t.supp || [], ch, st);
  return content.length ? N.supplement.create(null, content) : null;
}

// A Word copy in prose's own terms: the version it was made from with what they changed in Word (its
// figures, equations and references kept as prose's, where Word has a picture and typed words)
function inProse(base, copy, { spell = null, refTitles = [] } = {}) {
  const whole = N.doc.create(null, [...(base.title ? [base.title] : []), ...(base.abstract ? [base.abstract] : []), ...base.body]);
  return partsOf(cleanCopy(compareDocs(whole, copy, { author: "Word", wordSide: "revised", spell, refTitles }).doc));
}
// The same for the Supplementary Information's own Word file: its blocks (supp: those that were sent)
function suppInProse(supp, copy, { spell = null, refTitles = [] } = {}) {
  const as = (list) => N.doc.create(null, list);
  const got = compareDocs(as(supp), as(fromOwnFile(copy, supp)), { author: "Word", wordSide: "revised", spell, refTitles }).doc;
  return got.childCount ? partsOf(cleanCopy(as([N.supplement.create(null, kids(got))]))).supp || [] : [];
}

// One co-author's copy folded in: {doc, changes, conflicts: [{text, mine, deleted, id, note, from,
// to}] (blocks both changed that couldn't be merged: yours kept, theirs in a note), clashes: [{id,
// text, from, to}] (words both changed: theirs tracked beside yours, noted), notes: [{id, text}] (the
// notes' comments, on the words in doc already: their threads to add), gone: [text], comments:
// [{id, thread, from, to}], replies: [{id, messages}], said: [sentence] (what of theirs isn't in the
// document, for the report), lost: [{author, text, on}] (their comments on no words that are here),
// yours: {id: thread} (your comments as they are in their copy)}
// (comments: where their comments go in the new document; replies: their answers to comments of yours,
// for those threads). ours: your threads, so a comment of yours that came back with their copy isn't
// added twice (wherever it is now: moved onto other words, or detached); me: your name (a tracked
// change of yours is "you" in a note). word: a Word copy (true, or {spell, refTitles}: compare.js's),
// which has none of prose's settings, nor the Supplementary Information, a file of its own; part
// "supplement": the copy is that file, and only that part is combined
export function combineOne(base, mine, theirs, { author, date = new Date().toISOString(), firstId = 1, threads = {}, ours = {}, me = "", noteId = newNoteId, word = false, part = null } = {}) {
  const block = kids(mine).find((c) => c.type === N.author_block) || null;
  if (block) { base = withoutTyped(base); theirs = withoutTyped(theirs); }
  const theirsFinal = cleanCopy(theirs);   // (their own tracked changes taken as made: theirs, by them)
  const ch = new Changes(author, date, firstId);
  const st = { o: { me, noteId, word: !!word }, word: !!word, clashes: [], conflicts: [], leftOut: [], gone: [], said: [] };
  const m = partsOf(mine);
  let b = partsOf(cleanCopy(base)), t = partsOf(theirsFinal);
  if (part === "supplement") {
    const own = [...t.body, ...(t.supp || [])];
    t = { ...b, supp: word ? suppInProse(b.supp || [], own, word === true ? {} : word) : own, link: null };
  } else if (word) t = { ...inProse(b, theirsFinal, word === true ? {} : word), supp: b.supp, link: b.link };
  [b, t] = followMoves(b, m, t);
  const front = mergeFront(b, m, t, ch, st);
  const blocks = mergeBlocks(b.body, m.body, t.body, ch, st);
  const tail = mergeSupplement(b, m, t, blocks, ch, st);
  const all = [...front, ...(block ? [block] : []), ...blocks, ...(tail ? [tail] : [])];
  let doc;
  try { doc = N.doc.createChecked(null, all); } catch { doc = N.doc.create(null, all); }
  // (each note's place: the words its comment is on)
  const spans = new Map();
  doc.descendants((n, pos) => {
    if (!n.isInline) return true;
    for (const m of n.marks) {
      if (m.type !== schema.marks.comment) continue;
      const s = spans.get(m.attrs.id);
      if (s) s.to = pos + n.nodeSize; else spans.set(m.attrs.id, { from: pos, to: pos + n.nodeSize });
    }
    return false;
  });
  const placed = (x) => ({ ...x, ...(x.id && spans.get(x.id) ? spans.get(x.id) : {}) });
  const conflicts = st.conflicts.map(placed), clashes = st.clashes.map(placed), leftOut = st.leftOut.map(placed);
  const notes = [...conflicts, ...clashes, ...leftOut].filter((c) => c.id).map((c) => ({ id: c.id, text: c.note || c.text }));
  // Where their comments go: the same words, found again in the new document
  // (words left out come twice, the old deleted and the same inserted: on the ones that stay, if they're there)
  const comments = [];
  const flatten = (deletedToo) => {
    const text = [], positions = [];
    const gone = (n) => !deletedToo && n.marks.some((m) => m.type === schema.marks.deletion);
    doc.descendants((n, pos) => {
      if (gone(n)) return false;
      if (n.isText) for (let k = 0; k < n.text.length; k++) { text.push(n.text[k]); positions.push(pos + k); }
      else if (n.isBlock && text.length) { text.push(" "); positions.push(-1); }
      return true;
    });
    return { flat: text.join(""), positions };
  };
  const places = [flatten(false), flatten(true)];
  const replies = [], lost = [];
  const isLost = (thread, on) => {
    const first = ((thread && thread.thread) || [])[0];
    if (first && !thread.resolved) lost.push({ author: first.author || "", text: thread.thread.map((x) => x.text).join(" / "), on: on.trim() });
  };
  for (const c of commentsOf(theirs, threads)) {
    const yours = yoursOf(c.id, c.thread, ours);
    if (yours) {
      // (yours: their replies to it, if any, in your thread, matched message by message: one you
      // edited or deleted since doesn't come back; one they edited since is theirs: commentedit.js)
      const news = threadNews(ours[yours], c.thread);
      if (news.messages.length || news.edits.length) replies.push({ id: yours, messages: news.messages, ...(news.edits.length ? { edits: news.edits } : {}) });
      continue;
    }
    if (!c.text.trim()) { isLost(c.thread, ""); continue; }
    let found = false;
    for (const [flat, positions, off] of [...places.map((x) => [x.flat, x.positions, c.before.length]), ...places.map((x) => [x.flat, x.positions, 0])]) {
      const at = flat.indexOf(off ? c.before + c.text : c.text);
      if (at < 0) continue;
      const from = positions[at + off], to = positions[at + off + c.text.length - 1];
      if (from === undefined || to === undefined || from < 0 || to < 0) continue;
      comments.push({ id: c.id, thread: c.thread, from, to: to + 1 });
      found = true;
      break;
    }
    if (!found) isLost(c.thread, c.text);
  }
  // (their comments whose words were deleted, or that were on none)
  const onWords = new Set(commentsOf(theirs, threads).map((c) => String(c.id)));
  const yours = {};
  for (const [id, thread] of Object.entries(threads)) {
    const mine = yoursOf(id, thread, ours);
    if (mine) yours[mine] = thread; else if (!onWords.has(id)) isLost(thread, "");
  }
  return { doc, changes: ch.count, next: ch.next, conflicts, clashes, leftOut, notes, gone: st.gone, comments, replies, said: st.said, lost, yours };
}
