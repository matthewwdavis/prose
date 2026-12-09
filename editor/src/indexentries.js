// Index entries (Insert ▸ Index Entry) and the index (Insert ▸ Index), as \index and \printindex do
// in LaTeX. An entry is a mark on the words it's for (schema.js indexentry: term, and sub, a
// sub-entry under it, or ""); several can be on the same words. Marked for this use only, or for
// every use of the words in the document at the time. The index is a Table of Contents–like block
// (toc, kind "index"): in the editor, the terms in order with their pages; on the typeset pages and
// in the PDF, Typst's own list with page numbers (filters/index.lua); in LaTeX \index and
// \printindex; in Word, XE fields and an INDEX field Word fills in. Left-out text makes no entries
// (leaveout.js: the exports never have it; the editor's list skips it).

import { TextSelection } from "prosemirror-state";
import { schema } from "./schema.js";

const IE = schema.marks.indexentry;
const LO = schema.marks.leftout;
const N = schema.nodes;

// A term as typed, tidied: one space between words, none at either end
export const tidyTerm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

// An entry as one line: "DNA › methylation"
export const entryLabel = (term, sub) => (sub ? `${term} › ${sub}` : term);

const sameEntry = (m, term, sub) => m.type === IE && m.attrs.term === term && (m.attrs.sub || "") === (sub || "");

// The words an entry is for: the selection (its ends' spaces left off), or the word at the cursor;
// {from, to, text}, or null (nothing selected and no word there, or a selection across blocks)
export function entryWords(state) {
  const sel = state.selection;
  if (!sel.$from.parent.inlineContent || !sel.$from.sameParent(sel.$to)) return null;
  const $p = sel.$from, text = $p.parent.textBetween(0, $p.parent.content.size, "\u0000", "\u0000"), start = $p.start();
  let s = sel.from - start, e = sel.to - start;
  if (sel.empty) {
    while (s > 0 && /[\p{L}\p{N}'’-]/u.test(text[s - 1])) s--;
    while (e < text.length && /[\p{L}\p{N}'’-]/u.test(text[e])) e++;
  }
  while (s < e && /\s/.test(text[s])) s++;
  while (e > s && /\s/.test(text[e - 1])) e--;
  if (s >= e) return null;
  const words = text.slice(s, e);
  if (words.includes("\u0000")) return null;
  return { from: start + s, to: start + e, text: words };
}

// Text blocks the index takes words from: not the title, a code box, or the Supplementary
// Information (a file of its own, with no index)
function indexable(node) {
  return node.isTextblock && node.type !== N.title && !node.type.spec.code;
}

// Whether the text at pos is left out (its own mark, or a block round it left out whole)
function leftOutAt(doc, pos, node = null) {
  if (node && node.marks.some((m) => m.type === LO)) return true;
  const $p = doc.resolve(pos);
  for (let d = $p.depth; d > 0; d--) if ($p.node(d).marks.some((m) => m.type === LO)) return true;
  return false;
}

// Every use of the words in the document: [{from, to}], in order. Whole words, any capitals; not in
// the title, a code box, the Supplementary Information, or text left out
export function usesOf(doc, words) {
  const want = tidyTerm(words);
  if (!want) return [];
  const pattern = want.split(" ").map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+");
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "giu");
  const out = [];
  doc.descendants((node, pos) => {
    if (node.type === N.supplement || node.type === N.supplement_link) return false;
    if (!indexable(node)) return !node.isTextblock;
    // (the block's text, an object in it as one character that never matches)
    const text = node.textBetween(0, node.content.size, "\u0000", "\u0000");
    for (const m of text.matchAll(re)) {
      const from = pos + 1 + m.index, to = from + m[0].length;
      let lo = false;
      doc.nodesBetween(from, to, (n, p) => { if (n.isText && leftOutAt(doc, p, n)) lo = true; return !lo; });
      if (!lo) out.push({ from, to });
    }
    return false;
  });
  return out;
}

// The entries on the words from..to (any of them): [{term, sub}], each once
export function entriesAt(state, from, to) {
  const seen = new Map();
  const add = (marks) => { for (const m of marks) if (m.type === IE) seen.set(`${m.attrs.term}\u0001${m.attrs.sub || ""}`, { term: m.attrs.term, sub: m.attrs.sub || "" }); };
  if (from === to) add(state.doc.resolve(from).marks().concat(state.doc.resolve(from).nodeBefore?.marks || []));
  else state.doc.nodesBetween(from, to, (n) => { if (n.isText) add(n.marks); });
  return [...seen.values()];
}

// The transaction marking each range with the entry (an entry already there isn't marked twice)
export function markEntries(state, ranges, term, sub = "") {
  term = tidyTerm(term);
  sub = tidyTerm(sub);
  if (!term || !ranges.length) return null;
  const tr = state.tr;
  for (const r of ranges) tr.addMark(r.from, r.to, IE.create({ term, sub }));
  return tr.docChanged || tr.steps.length ? tr : null;
}

// The transaction taking the entry off the use at from..to (the whole stretch of words it's on, where
// only some of them are picked), or, from null, off every use
export function unmarkEntry(state, term, sub = "", from = null, to = from) {
  const tr = state.tr, mark = IE.create({ term, sub: sub || "" });
  for (const [lo, hi] of stretchesOf(state.doc, term, sub)) {
    const hit = from === null || (from === to ? lo <= from && hi >= from : lo < to && hi > from);
    if (hit) tr.removeMark(lo, hi, mark);
  }
  return tr.steps.length ? tr : null;
}

// Each stretch of words an entry is on: [[from, to]], in order (one use each)
function stretchesOf(doc, term, sub) {
  const out = [];
  doc.descendants((n, pos) => {
    if (!n.isText) return true;
    if (!n.marks.some((x) => sameEntry(x, term, sub))) return false;
    const last = out[out.length - 1];
    if (last && last[1] === pos) last[1] = pos + n.nodeSize;
    else out.push([pos, pos + n.nodeSize]);
    return false;
  });
  return out;
}

// Each use of each entry: [{term, sub, pos, words}], in the document's order. Not in left-out text
// (and not in the Supplementary Information, which has no index)
export function entryUses(doc) {
  const open = new Map();   // (key -> the use being read, while its stretch goes on)
  const out = [];
  doc.descendants((n, pos) => {
    if (n.type === N.supplement || n.type === N.supplement_link) return false;
    if (!n.isText) return true;
    const here = new Set();
    for (const m of n.marks) {
      if (m.type !== IE) continue;
      const key = `${m.attrs.term}\u0001${m.attrs.sub || ""}`;
      here.add(key);
      const u = open.get(key);
      if (u && u.end === pos) { u.end = pos + n.nodeSize; u.words += n.text; continue; }
      const use = { term: m.attrs.term, sub: m.attrs.sub || "", pos, end: pos + n.nodeSize, words: n.text, out: leftOutAt(doc, pos, n) };
      open.set(key, use);
      out.push(use);
    }
    for (const k of [...open.keys()]) if (!here.has(k)) open.delete(k);
    return false;
  });
  // (a use partly left out still counts: the words kept are printed)
  return out.filter((u) => !u.out || !allOut(doc, u)).map(({ term, sub, pos, end, words }) => ({ term, sub, pos, end, words }));
}

function allOut(doc, u) {
  let kept = false;
  doc.nodesBetween(u.pos, u.end, (n, p) => { if (n.isText && !leftOutAt(doc, p, n)) kept = true; return !kept; });
  return !kept;
}

// How the index orders its terms: by their letters, ignoring capitals and accents, then as typed
const sortKey = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const compareTerms = (a, b) => (sortKey(a) < sortKey(b) ? -1 : sortKey(a) > sortKey(b) ? 1 : a < b ? -1 : a > b ? 1 : 0);

// The letter a term is listed under: its first letter, without accents; "#" for a number or symbol
export function letterOf(term) {
  const c = sortKey(term).charAt(0);
  return /\p{L}/u.test(c) ? c.toUpperCase() : "#";
}

// Pages as an index prints them: each once, in order, three or more in a row as a range ("4–6")
export function pageList(pages) {
  const nums = [...new Set(pages.filter((p) => p !== null && p !== undefined && p !== ""))];
  const ints = nums.every((p) => Number.isInteger(Number(p)));
  if (!ints) return nums.map(String);
  const sorted = nums.map(Number).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    if (j - i >= 2) out.push(`${sorted[i]}–${sorted[j]}`);
    else for (let k = i; k <= j; k++) out.push(String(sorted[k]));
    i = j + 1;
  }
  return out;
}

// The index as the editor lists it: [{letter, terms: [{term, pos, pages, subs: [{sub, pos, pages}]}]}].
// pageOf(pos): the page a position is on (pages.js pageAt), or null where pages aren't known
export function indexList(doc, pageOf = () => null) {
  const terms = new Map();
  for (const u of entryUses(doc)) {
    if (!terms.has(u.term)) terms.set(u.term, { term: u.term, pos: null, pages: [], subs: new Map() });
    const t = terms.get(u.term);
    const page = pageOf(u.pos);
    if (!u.sub) {
      if (t.pos === null) t.pos = u.pos;
      t.pages.push(page);
      continue;
    }
    if (!t.subs.has(u.sub)) t.subs.set(u.sub, { sub: u.sub, pos: u.pos, pages: [] });
    t.subs.get(u.sub).pages.push(page);
  }
  const groups = [];
  for (const t of [...terms.values()].sort((a, b) => compareTerms(a.term, b.term))) {
    const letter = letterOf(t.term);
    if (!groups.length || groups[groups.length - 1].letter !== letter) groups.push({ letter, terms: [] });
    const subs = [...t.subs.values()].sort((a, b) => compareTerms(a.sub, b.sub)).map((s) => ({ ...s, pages: pageList(s.pages) }));
    groups[groups.length - 1].terms.push({ term: t.term, pos: t.pos ?? (subs[0] ? subs[0].pos : null), pages: pageList(t.pages), subs });
  }
  return groups;
}

// How many entries the document has (uses, not terms)
export const entryCount = (doc) => entryUses(doc).length;

// The selection put on the words, so the dialog's Mark acts on what it showed
export function selectWords(state, w) {
  return state.tr.setSelection(TextSelection.create(state.doc, w.from, w.to));
}

// For pandoc.js: an entry's wrapper round its words (Span.indexentry, term and sub), with a key for
// telling one from the next; one each, in a steady order, when several are on the same words
export function indexWrappers(marks) {
  return marks.filter((m) => m.type === IE)
    .sort((a, b) => compareTerms(entryLabel(a.attrs.term, a.attrs.sub), entryLabel(b.attrs.term, b.attrs.sub)))
    .map((m) => ({ key: `indexentry:${m.attrs.term}\u0001${m.attrs.sub || ""}`,
      make: (c) => ({ t: "Span", c: [["", ["indexentry"], [["term", m.attrs.term], ...(m.attrs.sub ? [["sub", m.attrs.sub]] : [])]], c] }) }));
}

// The index as the editor shows it (nodeviews.js, Insert ▸ Index): a letter over each group, each
// term with its pages, its sub-entries under it; each a link to its first use (data-pos)
export function indexHtml(doc, pageOf = () => null) {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const row = (cls, pos, text, pages) => `<div class="toc-entry ${cls}" data-pos="${pos}"><span class="toc-text">${esc(text)}</span>`
    + `${pages.length ? `<span class="toc-ix-pages">${esc(pages.join(", "))}</span>` : ""}</div>`;
  const groups = indexList(doc, pageOf);
  // (a term kept with its sub-entries, and a letter with its first term, in one column)
  const body = groups.map((g) => g.terms.map((t, i) => `<div class="toc-ix-group">${i ? "" : `<div class="toc-ix-letter">${esc(g.letter)}</div>`}`
    + row("toc-ix-term", t.pos, t.term, t.pages) + t.subs.map((s) => row("toc-ix-sub", s.pos, s.sub, s.pages)).join("") + "</div>").join("")).join("");
  return `<div class="toc-title">Index</div>${body ? `<div class="toc-ix">${body}</div>`
    : '<div class="toc-empty">The words you mark show here, with their pages (Insert ▸ Index Entry).</div>'}`;
}
