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

import { Fragment } from "prosemirror-model";
import { schema } from "./schema.js";
import { keyOf, lcs, compareNode, Changes, similarity, sameAttrs, CONTAINERS, FIXED } from "./compare.js";
import { mergeText, namesText } from "./merge3.js";
import { placeOf, samePlaces, putAt, placeText, didTo } from "./combineplaces.js";
import { clean as cleanCopy } from "./submission.js";
import { typedAuthors } from "./switching.js";
import { sameFirst, threadNews } from "./commentedit.js";

const N = schema.nodes;
const kids = (d) => { const k = []; d.forEach((c) => k.push(c)); return k; };
const body = (d) => kids(d).filter((c) => c.type !== N.title && c.type !== N.abstract && c.type !== N.supplement && c.type !== N.supplement_link && c.type !== N.author_block);
// (yours has the author block made from Document Info: author lines typed under the title in theirs,
// or in the version sent, aren't text to compare; their filled-in details come in apart: authorapp.js)
function withoutTyped(d) {
  const typed = d.firstChild && d.firstChild.type === N.title ? typedAuthors(d) : null;
  if (!typed) return d;
  const keep = [];
  d.forEach((c, pos) => { if (pos < typed.from || pos >= typed.to) keep.push(c); });
  return d.type.create(d.attrs, keep);
}
const same = (a, b) => keyOf(a) === keyOf(b) && a.eq(b);

// How the blocks of one version line up with another's: for each block of `as`, its counterpart in
// `bs` ("same", "changed": the index; "gone"), and the blocks of `bs` new after each of `as`
// (after[-1]: before the first). The same words left out, or in other versions, are "changed"
function lineUp(as, bs) {
  const anchors = lcs(as, bs, (x, y) => keyOf(x) === keyOf(y)) || [];
  const fate = new Array(as.length).fill(null);
  const after = new Map();
  const addAfter = (i, j) => { if (!after.has(i)) after.set(i, []); after.get(i).push(j); };
  let i = 0, j = 0;
  for (const [ai, bj] of [...anchors, [as.length, bs.length]]) {
    // (between anchors: alike blocks paired in order, the rest gone or new)
    const ra = as.slice(i, ai), rb = bs.slice(j, bj);
    let y = 0;
    for (let x = 0; x < ra.length; x++) {
      let k = -1;
      for (let t = y; t < rb.length; t++) if (ra[x].type === rb[t].type && similarity(ra[x], rb[t]) >= 0.4) { k = t; break; }
      if (k < 0) { fate[i + x] = { kind: "gone" }; continue; }
      for (let t = y; t < k; t++) addAfter(i + x - 1, j + t);
      fate[i + x] = { kind: "changed", j: j + k };
      y = k + 1;
    }
    for (let t = y; t < rb.length; t++) addAfter(ai - 1, j + t);
    if (ai < as.length) fate[ai] = { kind: samePlaces(as[ai], bs[bj]) ? "same" : "changed", j: bj };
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
function whoChanged(base, mine, me) {
  const who = [];
  let before = "";
  mine.descendants((n) => {
    for (const m of n.marks) if (m.type === schema.marks.insertion || m.type === schema.marks.deletion) who.push(m.attrs.author || "");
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

const KIND = { heading: "heading", title: "title", figure: "figure legend", table_figure: "table", abstract: "abstract",
  bullet_list: "list", ordered_list: "list", list_item: "list item", blockquote: "quote" };
const kindOf = (n) => KIND[n.type.name] || "paragraph";

// One block both of you changed, merged (merge3.js for its words; a list, quote or abstract block by
// block; a table of the same shape cell by cell; a figure with the same picture by its legend): the
// merged block, or null when it can't be merged so
function mergeBlock(b, m, t, ch, st) {
  if (b.isTextblock && m.type === b.type && t.type === b.type) {
    const got = mergeText(b, m, t, ch, st.o);
    if (!got) return null;
    st.clashes.push(...got.clashes);
    return got.node;
  }
  if (m.type !== b.type || t.type !== b.type) return null;
  if (CONTAINERS.has(b.type.name)) {
    const content = mergeBlocks(kids(b), kids(m), kids(t), ch, st);
    try { return m.type.createChecked(m.attrs, Fragment.fromArray(content), m.marks); } catch { return null; }
  }
  if (FIXED.has(b.type.name) && b.childCount === m.childCount && b.childCount === t.childCount && sameAttrs(b, t)) {
    const content = [];
    for (let k = 0; k < b.childCount; k++) {
      const [x, y, z] = [b.child(k), m.child(k), t.child(k)];
      if (keyOf(x) === keyOf(z) && samePlaces(x, z)) content.push(y);   // (theirs as sent: yours)
      else if (same(x, y) && samePlaces(x, z)) {
        const got = compareNode(x, z, ch);
        if (got.length !== 1) return null;
        content.push(got[0]);
      } else {
        const got = mergeBlock(x, y, z, ch, st);
        if (!got) return null;
        content.push(got);
      }
    }
    try { return m.type.createChecked(m.attrs, content, m.marks); } catch { return null; }
  }
  return null;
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
  return by !== null && !a.isTextblock && !!b && a.type === b.type && a.attrs.id === b.attrs.id && trackedBy(b, schema.marks.insertion) === by;
}

function lineUpBlocks(B, Ms) {
  const groups = [];
  const bg = new Array(B.length).fill(-1), mg = new Array(Ms.length).fill(-1);
  const add = (bs, ms, kind) => { const g = groups.length; groups.push({ bs, ms, kind }); for (const i of bs) bg[i] = g; for (const j of ms) mg[j] = g; };
  const anchors = lcs(B, Ms, (x, y) => keyOf(x) === keyOf(y)) || [];
  for (const [i, j] of anchors) add([i], [j], "same");
  const gaps = [];
  let i0 = 0, j0 = 0;
  for (const [ai, aj] of [...anchors, [B.length, Ms.length]]) { gaps.push([i0, ai, j0, aj]); i0 = ai + 1; j0 = aj + 1; }
  for (const [a0, a1, b0, b1] of gaps) {
    let y = b0;
    for (let x = a0; x < a1; x++) {
      for (let t = y; t < b1; t++) if (B[x].type === Ms[t].type && similarity(B[x], Ms[t]) >= 0.4) { add([x], [t], "changed"); y = t + 1; break; }
    }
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
  const lm = lineUpMine(B, Ms), bt = lineUp(B, T);
  const them = ch.author;
  const me = st.o.me;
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
    if (tf.kind === "changed" && kind !== "rewritten" && !samePlaces(B[i], T[tf.j])) return moved(B[i], Ms[j], T[tf.j]);
    if (kind === "rewritten") {
      const text = tf.kind === "gone"
        ? `${them} deleted this ${what}'s earlier version, which ${whoChanged(B[i], Ms[j], me)} rewrote since it was sent.`
        : `${them} ${didTo(B[i], T[tf.j], keyOf(B[i]) === keyOf(T[tf.j]))} this ${what}'s earlier version, which ${whoChanged(B[i], Ms[j], me)} rewrote since it was sent. ${them}'s: “${T[tf.j].textContent}”`;
      return noteOn(Ms[j], text, st.leftOut);
    }
    const mineAsSent = keyOf(B[i]) === keyOf(Ms[j]) && same(B[i], Ms[j]);
    if (tf.kind === "gone") {
      if (deletedBlock(Ms[j]) !== null) return Ms[j];   // (deleted already, by a tracked change: the same)
      if (keyOf(B[i]) === keyOf(Ms[j]) && trackedBy(Ms[j], schema.marks.insertion) === null) return Ms[j].mark(ch.mark("deletion", ch.id()).addToSet(Ms[j].marks));
      return noteOn(Ms[j], `${them} deleted this ${what}, which ${whoChanged(B[i], Ms[j], me)} changed since it was sent.`, st.conflicts);
    }
    if (mineAsSent) {
      const got = compareNode(B[i], T[tf.j], ch);
      if (got.length === 1) return got[0];
    }
    const merged = mineAsSent ? null : mergeBlock(B[i], Ms[j], T[tf.j], ch, st);
    if (!merged) {
      return noteOn(Ms[j], `${them} also changed this ${what}, which ${whoChanged(B[i], Ms[j], me)} changed since it was sent. ${them}'s: “${T[tf.j].textContent}”`, st.conflicts);
    }
    // (a block a co-author's tracked change deleted, that they changed: both kept, noted)
    const by = deletedBlock(Ms[j]);
    if (by === null) return merged;
    return noteOn(merged, `${capitalName(namesText([by], me))} deleted this ${what} and ${them} changed it: keep one (${them}'s changes are tracked in it).`, st.clashes);
  };
  // One block of theirs that has its words, or itself, in another place than it was sent (left out, put
  // back, in other versions), and yours
  const moved = (b, m, t) => {
    const what = kindOf(m), del = schema.marks.deletion, ins = schema.marks.insertion;
    const was = placeOf(b.marks), mine = placeOf(m.marks), theirs = placeOf(t.marks);
    const mineAsSent = same(b, m) && samePlaces(b, m);
    // Its words, merged (the block's own place apart)
    let merged = m;
    if (keyOf(b) !== keyOf(t) || !samePlaces(putAt(b, ""), putAt(t, ""))) {
      merged = mergeBlock(putAt(b, ""), m, putAt(t, ""), ch, st);
      if (!merged && mineAsSent) {   // (it can't be merged, and yours is as it was sent: theirs in its place)
        const id = ch.id();
        return [m.mark(ch.mark("deletion", id).addToSet(m.marks)), t.mark(ch.mark("insertion", id).addToSet(t.marks))];
      }
      if (!merged) return noteOn(m, `${them} also changed this ${what}, which ${whoChanged(b, m, me)} changed since it was sent${placed(b, t)}. ${them}'s: “${t.textContent}”`, st.conflicts);
    }
    const by = trackedBy(m, del);
    if (theirs === was || theirs === mine) {
      return by === null ? merged : noteOn(merged, `${capitalName(namesText([by], me))} deleted this ${what} and ${them} ${didTo(b, t, keyOf(b) === keyOf(t))} it: keep one.`, st.clashes);
    }
    // The whole block somewhere else: as it was deleted, and there inserted, one change
    if (by !== null) return noteOn(merged, `${capitalName(namesText([by], me))} deleted this ${what} and ${them} ${didTo(b, t, true)} it: keep the deletion, or reject it and do the same here.`, st.clashes);
    const id = ch.id();
    const there = putAt(merged, theirs);
    const put = there.mark(ch.mark("insertion", id).addToSet(there.marks));
    const other = trackedBy(m, ins);
    if (other !== null || mine !== was) {   // (both changed it: both kept, noted)
      const who = other !== null ? other : me, n = namesText([who], me);
      const where = mine !== was ? ` ${n === "you" ? "Yours" : capitalName(n)}: ${placeText(mine)}. ${them}: ${placeText(theirs)}.` : ` ${them}: ${placeText(theirs)}.`;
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
  const pieces = new Map();
  for (const g of lm.groups) {
    const changed = g.bs.some((i) => bt.fate[i] && bt.fate[i].kind !== "same");
    if (!changed) { for (const j of g.ms) pieces.set(j, Ms[j]); continue; }
    if (g.bs.length === 1 && g.ms.length === 1) { pieces.set(g.ms[0], one(g.bs[0], g.ms[0], g.kind)); continue; }
    const got = regroup(g);
    if (got) { g.ms.forEach((j, k) => pieces.set(j, got[k])); continue; }
    // (can't be merged so: yours, theirs in a note on the first)
    g.ms.forEach((j) => pieces.set(j, Ms[j]));
    const theirs = g.bs.map((i) => { const f = bt.fate[i]; return f.kind === "changed" ? T[f.j].textContent : f.kind === "gone" ? "" : B[i].textContent; }).filter(Boolean).join(" ");
    pieces.set(g.ms[0], noteOn(Ms[g.ms[0]], `${them} also changed the text you ${g.kind === "split" ? "split" : "joined"} here since it was sent. ${them}'s: “${theirs}”`, st.conflicts));
  }
  // Where a block of the version is now: its group's last block of yours; one you deleted, the block
  // of yours before it (the start: -1)
  const whereNow = (i) => {
    for (let k = i; k >= 0; k--) if (lm.bg[k] >= 0) return Math.max(...lm.groups[lm.bg[k]].ms);
    return -1;
  };
  // Their changes to blocks you deleted: a note on the words next to where the block was
  for (let i = 0; i < B.length; i++) {
    const f = bt.fate[i];
    if (lm.bg[i] >= 0 || !f || f.kind !== "changed") continue;
    const at = whereNow(i);
    const target = at >= 0 ? at : Ms.findIndex((_, j) => pieces.has(j) || lm.mg[j] < 0);
    const what = kindOf(B[i]);
    const text = `${them} ${didTo(B[i], T[f.j], keyOf(B[i]) === keyOf(T[f.j]))} the ${what} that came ${at >= 0 ? "after" : "before"} this one, which you've deleted since it was sent. ${them}'s: “${T[f.j].textContent}”`;
    // (a block of yours that's two now, the old and the new: the one next to where it was)
    const now = target >= 0 ? [].concat(pieces.get(target) || Ms[target]) : [];
    const node = now.length ? now[at >= 0 ? now.length - 1 : 0] : null;
    const id = st.o.noteId();
    const withNote = node ? noteOnEdge(node, id, at >= 0) : null;
    if (withNote) { pieces.set(target, now.map((n) => (n === node ? withNote : n))); st.leftOut.push({ id, note: text, text }); }
    else { st.leftOut.push({ id: null, note: text, text }); st.gone.push(T[f.j].textContent); }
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

// One co-author's copy folded in: {doc, changes, conflicts: [{text, mine, deleted, id, note, from,
// to}] (blocks both changed that couldn't be merged: yours kept, theirs in a note), clashes: [{id,
// text, from, to}] (words both changed: theirs tracked beside yours, noted), notes: [{id, text}] (the
// notes' comments, on the words in doc already: their threads to add), gone: [text], comments:
// [{id, thread, from, to}], replies: [{id, messages}]} (comments: where their comments go in the new
// document; replies: their answers to comments of yours, for those threads). ours: your threads, so
// a comment of yours that came back with their copy isn't added twice (wherever it is now: moved
// onto other words, or detached); me: your name (a tracked change of yours is "you" in a note)
export function combineOne(base, mine, theirs, { author, date = new Date().toISOString(), firstId = 1, threads = {}, ours = {}, me = "", noteId = newNoteId } = {}) {
  const block = kids(mine).find((c) => c.type === N.author_block) || null;
  if (block) { base = withoutTyped(base); theirs = withoutTyped(theirs); }
  const theirsFinal = cleanCopy(theirs);   // (their own tracked changes taken as made: theirs, by them)
  const ch = new Changes(author, date, firstId);
  const st = { o: { me, noteId }, clashes: [], conflicts: [], leftOut: [], gone: [] };
  const out = mergeBlocks(body(base), body(mine), body(theirsFinal), ch, st);
  // The title and abstract: merged the same way
  const head = (d, type) => kids(d).find((c) => c.type === type) || null;
  const blocks = [];
  for (const type of [N.title, N.abstract]) {
    const b = head(base, type), m = head(mine, type), t = head(theirsFinal, type);
    if (!m) continue;
    if (!b || !t || (keyOf(b) === keyOf(t) && samePlaces(b, t))) { blocks.push(m); continue; }   // (theirs as sent)
    if (same(b, m) && samePlaces(b, t)) { blocks.push(...compareNode(b, t, ch)); continue; }
    const merged = mergeBlock(b, m, t, ch, st);
    if (merged) { blocks.push(merged); continue; }
    // (can't be merged: yours, theirs in a note)
    const id = noteId();
    const text = `${author} also changed the ${kindOf(m)}, which ${whoChanged(b, m, me)} changed since it was sent. ${author}'s: “${t.textContent}”`;
    const withNote = noted(m, id);
    blocks.push(withNote || m);
    st.conflicts.push({ mine: m.textContent, text: t.textContent, deleted: false, id: withNote ? id : null, note: text });
  }
  if (block) blocks.push(block);
  const tail = kids(mine).filter((c) => c.type === N.supplement || c.type === N.supplement_link);
  let doc;
  try { doc = N.doc.createChecked(null, [...blocks, ...out, ...tail]); } catch { doc = N.doc.create(null, [...blocks, ...out, ...tail]); }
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
  const replies = [];
  for (const c of commentsOf(theirs, threads)) {
    const yours = yoursOf(c.id, c.thread, ours);
    if (yours) {
      // (yours: their replies to it, if any, in your thread, matched message by message: one you
      // edited or deleted since doesn't come back; one they edited since is theirs: commentedit.js)
      const news = threadNews(ours[yours], c.thread);
      if (news.messages.length || news.edits.length) replies.push({ id: yours, messages: news.messages, ...(news.edits.length ? { edits: news.edits } : {}) });
      continue;
    }
    if (!c.text.trim()) continue;
    for (const [flat, positions, off] of [...places.map((x) => [x.flat, x.positions, c.before.length]), ...places.map((x) => [x.flat, x.positions, 0])]) {
      const at = flat.indexOf(off ? c.before + c.text : c.text);
      if (at < 0) continue;
      const from = positions[at + off], to = positions[at + off + c.text.length - 1];
      if (from === undefined || to === undefined || from < 0 || to < 0) continue;
      comments.push({ id: c.id, thread: c.thread, from, to: to + 1 });
      break;
    }
  }
  return { doc, changes: ch.count, next: ch.next, conflicts, clashes, leftOut, notes, gone: st.gone, comments, replies };
}
