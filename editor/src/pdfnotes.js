// An annotated PDF's notes placed in the document (Review ▸ Annotated PDF…; prose/pdfnotes.py reads
// them): each found by its words and the words around them, the PDF's text and the document's
// compared with ligatures spelled out, quotes, dashes and spaces evened out and a word broken over two
// lines joined; where the same words come more than once, the place whose surroundings are most like
// the note's wins (so a citation or a figure reference, written differently in the PDF, doesn't
// throw it). Comments, deletions, insertions and replacements are made as the annotator's, the
// pictures (handwriting, drawings) in their comments. (Browser-free: the tests import it.)

import { schema } from "./schema.js";
import { newCommentId } from "./commentedit.js";

const N = schema.nodes, M = schema.marks;
const LIG = { "ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl", "ﬅ": "st", "ﬆ": "st" };

// 1. The document's text: each character's position (deleted text and objects left out of the words)
export function docText(doc) {
  let text = "";
  const at = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (text) { text += "\n"; at.push(pos); }
    node.forEach((child, off) => {
      const p = pos + 1 + off;
      if (child.isText) {
        if (child.marks.some((m) => m.type === M.deletion)) return;
        for (let i = 0; i < child.text.length; i++) { text += child.text[i]; at.push(p + i); }
      } else { text += " "; at.push(p); }
    });
    return false;
  });
  return { text, at };
}

// As compared: lower case, ligatures spelled out, quotes and dashes alike, each run of spaces one
// space; map: each compared character's place in the original
export function normalize(s) {
  let out = "";
  const map = [];
  let space = false;
  for (let i = 0; i < s.length; i++) {
    let c = LIG[s[i]] || s[i];
    if (/\s/.test(c)) {
      if (!space) { out += " "; map.push(i); }
      space = true;
      continue;
    }
    space = false;
    c = c.replace(/[‘’‚′]/g, "'").replace(/[“”„″]/g, '"').replace(/[‐-―−]/g, "-").toLowerCase();
    for (const ch of c) { out += ch; map.push(i); }
  }
  return { out, map };
}
// (the PDF's: a word broken over two lines, "nurs-\nery", joined first)
const needle = (s) => normalize(String(s || "").replace(/([A-Za-z])[-­‐]\s*\r?\n\s*(?=[a-z])/g, "$1").replace(/­/g, "")).out;

// How alike two short stretches are (the longest run of characters they share in order, as a share)
function alike(x, y) {
  if (!x || !y) return 0;
  const n = x.length, m = y.length;
  let prev = new Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    const cur = new Array(m + 1).fill(0);
    for (let j = 1; j <= m; j++) cur[j] = x[i - 1] === y[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    prev = cur;
  }
  return prev[m] / Math.max(n, m);
}

function occurrences(hay, s) {
  const out = [];
  if (!s) return out;
  for (let i = hay.indexOf(s); i >= 0; i = hay.indexOf(s, i + 1)) out.push(i);
  return out;
}

// 2. Where a note's words are: {from, to} (document positions), or null
export function locate(dt, norm, { marked = "", before = "", after = "" }) {
  const m = needle(marked).trim();
  const b = needle(before).slice(-40), a = needle(after).slice(0, 40);
  const toDoc = (i, j) => ({ from: dt.at[norm.map[i]], to: dt.at[norm.map[j - 1]] + 1 });
  if (!m) {
    // (an insertion: just after the words before it, where the words after it follow)
    const bb = b.trimEnd();
    if (bb.length < 3) return null;
    const key = bb.slice(-24);
    const cands = occurrences(norm.out, key).map((i) => i + key.length);
    if (!cands.length) return null;
    const scored = cands.map((i) => ({ i, s: alike(norm.out.slice(Math.max(0, i - 40), i), bb) + alike(norm.out.slice(i, i + 40), a) })).sort((x, y) => y.s - x.s);
    if (scored.length > 1 && scored[0].s < 0.6 && scored[0].s - scored[1].s < 0.2) return null;
    const i = scored[0].i;
    // (at a paragraph's end: after its last character, not at the next one's start)
    const last = norm.map[i - 1];
    const at = i >= norm.map.length || dt.text[norm.map[i]] === "\n" ? dt.at[last] + 1 : dt.at[norm.map[i]];
    return { from: at, to: at };
  }
  let cands = occurrences(norm.out, m);
  let len = m.length;
  if (!cands.length) {
    // (its ends trimmed of punctuation: a highlight often takes a comma or full stop with it)
    const t = m.replace(/^[\s,.;:!?)"'-]+|[\s,.;:!?("'-]+$/g, "");
    if (t.length >= 2) { cands = occurrences(norm.out, t); len = t.length; }
  }
  if (!cands.length) return null;
  const scored = cands.map((i) => ({ i, s: alike(norm.out.slice(Math.max(0, i - b.length), i), b) + alike(norm.out.slice(i + len, i + len + a.length), a) }))
    .sort((x, y) => y.s - x.s);
  // (several, none like the note's surroundings: not placed rather than placed wrongly)
  if (scored.length > 1 && scored[0].s < 0.6 && scored[0].s - scored[1].s < 0.2) return null;
  return toDoc(scored[0].i, scored[0].i + len);
}

// 3. The notes made: comments (with replies, pictures), deletions, insertions, replacements;
// {tr, threads (new comment threads by id), counts, unplaced}
export function applyNotes(state, notes, { firstId = 1, now = new Date().toISOString(), commentId = newCommentId } = {}) {
  const dt = docText(state.doc);
  const norm = normalize(dt.text);
  const tr = state.tr;
  const threads = {}, byNote = {}, counts = { comment: 0, delete: 0, insert: 0, replace: 0, handwriting: 0, drawing: 0, reply: 0 };
  const unplaced = [];
  let id = firstId;
  const change = (kind, n) => M[kind].create({ id: id++, author: n.author || "Reviewer", date: n.date || now });
  const message = (n) => ({ author: n.author || "Reviewer", date: n.date || now,
    text: n.kind === "handwriting" ? (n.words || "") : n.text || (n.kind === "drawing" ? "(a drawing)" : n.kind === "comment" ? "(highlighted)" : ""),
    ...(n.image ? { image: n.image } : {}), ...(n.kind === "handwriting" ? { handwriting: true } : {}) });
  const steps = [];
  for (const n of notes) {
    if (n.reply_to) continue;
    const where = locate(dt, norm, n);
    if (!where) { unplaced.push(n); continue; }
    steps.push({ n, ...where });
  }
  // (the last first, so the places before stay put)
  steps.sort((x, y) => y.from - x.from || y.to - x.to);
  for (const { n, from, to } of steps) {
    if (n.kind === "delete" || n.kind === "replace") {
      if (to > from) tr.addMark(from, to, change("deletion", n));
      if (n.kind === "replace" && n.replaces_with) tr.insert(to, schema.text(n.replaces_with, [change("insertion", n)]));
      counts[n.kind]++;
      if (n.text && n.text.trim() && n.kind === "delete") {
        const cid = commentId();
        threads[cid] = { thread: [message({ ...n, kind: "comment" })], resolved: false };
        if (to > from) tr.addMark(from, to, M.comment.create({ id: cid }));
        byNote[n.id] = cid;
      }
    } else if (n.kind === "insert") {
      let text = (n.text || "").replace(/\s+/g, " ");
      if (!text.trim()) { unplaced.push(n); continue; }
      // (spaced as the words around it are: "Roots|spread" takes " deeply")
      const prev = from > 0 ? tr.doc.textBetween(Math.max(0, from - 1), from, "", " ") : "";
      const next = tr.doc.textBetween(from, Math.min(tr.doc.content.size, from + 1), "", " ");
      if (/\S/.test(prev) && /^\w/.test(text.trim()) && (!next || /\s/.test(next))) text = ` ${text.trim()}`;
      else if (/\s/.test(prev) && /\w/.test(next) && !/\s$/.test(text)) text = `${text.trim()} `;
      tr.insert(from, schema.text(text, [change("insertion", n)]));
      counts.insert++;
    } else {
      const cid = commentId();
      threads[cid] = { thread: [message(n)], resolved: false };
      const end = to > from ? to : Math.min(from + 1, tr.doc.content.size);
      tr.addMark(from, end, M.comment.create({ id: cid }));
      byNote[n.id] = cid;
      counts[n.kind === "handwriting" ? "handwriting" : n.kind === "drawing" ? "drawing" : "comment"]++;
    }
  }
  // Replies: under their note's comment
  for (const n of notes) {
    if (!n.reply_to) continue;
    const cid = byNote[n.reply_to];
    if (cid && threads[cid]) { threads[cid].thread.push(message({ ...n, kind: "comment" })); counts.reply++; }
    else unplaced.push(n);
  }
  return { tr, threads, counts, unplaced, next: id };
}
