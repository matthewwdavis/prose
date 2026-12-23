// Compare (Review ▸ Compare…): two versions of a document as one, their differences as tracked
// changes, as Word's Compare does: what the revised version has and the original hasn't is
// inserted, what it lacks is deleted, by whoever made the revised version. A paragraph that
// changed shows the words that changed; a paragraph added or removed shows whole; a list, quote or
// abstract is compared paragraph by paragraph; a table with the same rows and columns cell by
// cell; a figure with the same picture by its caption; anything else that changed (a different
// picture, equation or table shape) shows as the old one deleted and the new one inserted.

import { Fragment, Mark } from "prosemirror-model";
import { schema } from "./schema.js";

const M = schema.marks;
const CONTAINERS = new Set(["abstract", "blockquote", "bullet_list", "ordered_list", "list_item", "landscape", "supplement", "table_notes"]);
const FIXED = new Set(["table_figure", "table", "table_row", "table_cell", "table_header", "figure", "data_file"]);   // compared child by child only when the same shape
const MAX_CELLS = 4e6;   // word comparisons beyond this size: the paragraph shows replaced whole

const norm = (s) => s.replace(/\s+/g, " ").trim();
// A block's text with its blocks (a table's cells, a list's items) apart
const textOf = (n) => n.textBetween(0, n.content.size, " ", " ");
const sameAttrs = (a, b) => {
  const strip = (x) => { const { id, ...rest } = x || {}; return JSON.stringify(rest); };
  return strip(a.attrs) === strip(b.attrs);
};
// A block's identity for matching: its kind, its text and what isn't text (a picture, an equation)
const keyOf = (n) => `${n.type.name}|${norm(textOf(n))}|${n.isTextblock || CONTAINERS.has(n.type.name) ? "" : JSON.stringify({ ...n.attrs, id: undefined })}`;
const wordsOf = (s) => norm(s).toLowerCase().split(" ").filter(Boolean);

// Everything in a block but its own settings, as one string: its words and the citations,
// cross-references, equations and pictures among them, which keyOf counts as spaces. (word: one of
// the two is a Word file's: the settings of the blocks in it aside)
const plain = (attrs) => { const { id, original, sourceSig, pageId, altAuto, panels, journalCopy, rel, path, stamp, colspecs, bytes, ...rest } = attrs; return JSON.stringify(rest); };
const CONTENT = [new WeakMap(), new WeakMap()];
function contentKey(node, word = false) {
  const kept = CONTENT[word ? 1 : 0];
  if (!kept.has(node)) {
    let out = "";
    node.forEach((c) => {
      if (c.isText) out += c.text;
      else if (c.isInline) out += `\u0001${c.type.name}${JSON.stringify(c.attrs)}${contentKey(c, word)}\u0002`;
      else out += ` \u0003${c.type.name}${word ? "" : plain(c.attrs)} ${contentKey(c, word)}\u0004 `;
    });
    kept.set(node, norm(out));
  }
  return kept.get(node);
}
// How a block's words look (bold, italic, a font, a link, an index entry…), as one string: not who
// changed them, what's commented on, or where they appear
const NOT_LOOKS = new Set(["insertion", "deletion", "modification", "comment", "lineref", "leftout", "version"]);
const looksOf = (marks) => marks.filter((m) => !NOT_LOOKS.has(m.type.name));
const lookOf = (marks) => looksOf(marks).map((m) => `${m.type.name}${JSON.stringify(m.attrs)}`).sort().join("|");
const LOOKS = new WeakMap();
function lookKey(node) {
  if (!LOOKS.has(node)) {
    const runs = [];
    let at = 0;
    node.descendants((n) => {
      if (!n.isInline) { at++; return true; }
      const look = lookOf(n.marks), size = n.isText ? n.text.length : 1;
      const last = runs[runs.length - 1];
      if (look && last && last[1] === at && last[2] === look) last[1] += size; else if (look) runs.push([at, at + size, look]);
      at += size;
      return true;
    });
    LOOKS.set(node, JSON.stringify(runs));
  }
  return LOOKS.get(node);
}

// How alike two blocks' words are (0 to 1, Dice's coefficient on words)
function similarity(a, b) {
  const wa = wordsOf(textOf(a)), wb = wordsOf(textOf(b));
  if (!wa.length && !wb.length) return a.type === b.type ? 1 : 0;
  const counts = new Map();
  for (const w of wa) counts.set(w, (counts.get(w) || 0) + 1);
  let common = 0;
  for (const w of wb) { const c = counts.get(w); if (c) { common++; counts.set(w, c - 1); } }
  return (2 * common) / (wa.length + wb.length);
}

// The longest common subsequence of two lists by key: [[i, j]] pairs, in order
function lcs(a, b, eq) {
  const n = a.length, m = b.length;
  if (n * m > MAX_CELLS) return null;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    dp[i][j] = eq(a[i], b[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  const pairs = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (eq(a[i], b[j])) { pairs.push([i, j]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++;
  }
  return pairs;
}

class Changes {
  constructor(author, date, firstId = 1, wordSide = null, spell = null) {
    this.author = author; this.date = date; this.next = firstId; this.count = 0; this.wordSide = wordSide; this.spell = spell;
  }
  id() { this.count++; return this.next++; }
  mark(kind, id) { return M[kind].create({ id, author: this.author, date: this.date }); }
  // (the comparison's own, in place of a tracked change that was there: what's compared is the text as each has it)
  on(marks, kind, id = this.id()) { return this.mark(kind, id).addToSet(marks.filter((m) => m.type !== M.insertion && m.type !== M.deletion)); }
}

// A paragraph's (or heading's) inline content as words, numbers, spaces and punctuation, and
// objects. spell(node): an object's text as Word shows it (a citation's numbers, "Fig. 1"), when
// comparing with a Word file: spelled out, so the same words there match it
const split = (text) => text.match(/\s+|\p{L}+(?:['’]\p{L}+)*|\p{N}+|[^\s\p{L}\p{N}]/gu) || [];
function tokens(block, spell = null) {
  const out = [];
  block.forEach((child) => {
    if (child.isText) {
      for (const t of split(child.text)) out.push({ key: /^\s+$/.test(t) ? " " : t, text: t, marks: child.marks });
      return;
    }
    const spelled = spell ? spell(child) : null;
    if (spelled) {
      const parts = split(spelled);
      parts.forEach((t, k) => out.push({ key: /^\s+$/.test(t) ? " " : t, text: t, marks: child.marks, atom: child, part: k, of: parts.length }));
    } else {
      out.push({ key: `${child.type.name}|${JSON.stringify(child.attrs)}|${child.textContent}${child.childCount && !spell ? `|${contentKey(child)}` : ""}`, node: child, marks: child.marks });
    }
  });
  return out;
}

function inlineNodes(list) {
  const out = [];
  for (const t of list) {
    if (t.node) { out.push(t.node.mark(t.marks)); continue; }
    const last = out[out.length - 1];
    if (last && last.isText && Mark.sameSet(last.marks, t.marks)) out[out.length - 1] = schema.text(last.text + t.text, t.marks);
    else out.push(schema.text(t.text, t.marks));
  }
  return out;
}

// Two versions of one paragraph: the words that changed marked. A citation or cross-reference
// spelled out (comparing with Word) stays the object where all its words match, else it's changed
function compareText(a, b, ch) {
  const spellA = ch.spell && ch.wordSide === "revised" ? ch.spell : null;
  const spellB = ch.spell && ch.wordSide === "original" ? ch.spell : null;
  // (the Word file's own citations, when they came back as citations (archive's carrier, Paperpile),
  // spelled the same way, so the same citation matches)
  const spellWord = ch.spell && ch.wordSide ? ch.spell : null;
  const ta = tokens(a, spellWord), tb = tokens(b, spellWord);
  const pairs = lcs(ta, tb, (x, y) => x.key === y.key);
  if (!pairs) return [a.mark(ch.on(a.marks, "deletion")), b.mark(ch.on(b.marks, "insertion"))];
  // Spelled-out objects whose every word matched
  const whole = new Set();
  const seen = new Map();
  for (const [pi, pj] of pairs) for (const t of [ta[pi], tb[pj]]) if (t.atom) seen.set(t.atom, (seen.get(t.atom) || 0) + 1);
  for (const [atom, n] of seen) if (n === split(ch.spell(atom)).length) whole.add(atom);
  const out = [];
  let i = 0, j = 0, run = null;
  const emitted = new Set();
  const asNode = (t, marks) => ({ node: t.atom, marks });
  const change = (t, kind) => {
    if (!run) run = ch.id();
    const marks = ch.on(t.marks, kind, run);
    if (t.atom) { if (!emitted.has(t.atom)) { emitted.add(t.atom); out.push(asNode(t, marks)); } return; }
    out.push({ ...t, marks });
  };
  // (a space just before a spelled-out object that Word's copy hasn't: Word set the citation's
  // superscript numbers against the word, so it's no change)
  const spaceBeforeAtom = (t, side, k) => /^\s+$/.test(t.text) && side[k + 1] && side[k + 1].atom && whole.has(side[k + 1].atom);
  for (const [pi, pj] of [...pairs, [ta.length, tb.length]]) {
    while (i < pi) { if (spellA && spaceBeforeAtom(ta[i], ta, i)) { out.push(ta[i]); i++; continue; } change(ta[i++], "deletion"); }
    while (j < pj) { if (spellB && spaceBeforeAtom(tb[j], tb, j)) { out.push(tb[j]); j++; continue; } change(tb[j++], "insertion"); }
    if (pi < ta.length) {
      const x = ta[pi], y = tb[pj];
      const atom = y.atom && whole.has(y.atom) ? y.atom : x.atom || y.atom;
      if (atom && whole.has(atom)) {
        if (!emitted.has(atom)) { emitted.add(atom); out.push(asNode({ atom }, atom.marks)); }      } else if (x.atom && y.atom) {   // (a citation on both sides that changed: the old one deleted, the new one inserted)
        change(x, "deletion");
        change(y, "insertion");
      } else if (x.atom) {   // (part of an object that changed: the object deleted, Word's words kept)
        change(x, "deletion");
        out.push(y);
      } else if (y.atom) {   // (the object inserted, the Word file's words deleted)
        change(y, "insertion");
        change(x, "deletion");
      } else out.push(y);
      run = null; i++; j++;
    }
  }
  return [b.type.create(b.attrs, inlineNodes(out), b.marks)];
}

// Two versions of a list of blocks: matched, compared within, the rest inserted or deleted
function compareBlocks(as, bs, ch) {
  const anchors = lcs(as, bs, (x, y) => keyOf(x) === keyOf(y)) || [];
  const out = [];
  let i = 0, j = 0;
  for (const [ai, bj] of [...anchors, [as.length, bs.length]]) {
    out.push(...compareRun(as.slice(i, ai), bs.slice(j, bj), ch));
    // (the same words, but another citation or equation among them: compared)
    if (ai < as.length) out.push(...(ch.wordSide || contentKey(as[ai]) === contentKey(bs[bj]) ? [bs[bj]] : compareNode(as[ai], bs[bj], ch)));
    i = ai + 1; j = bj + 1;
  }
  return out;
}

// Between two matched blocks: pair up those alike enough (in order), compare each pair, and show
// the others inserted or deleted
function compareRun(as, bs, ch) {
  const out = [];
  if (!as.length && !bs.length) return out;
  const alike = (x, y) => x.type === y.type && (x.type.name === "supplement" || similarity(x, y) >= 0.4 || (ch.wordSide && ["figure", "math_display"].includes(x.type.name) && similarity(x, y) >= 0.2));
  const n = as.length, m = bs.length;
  // Best pairing in order (the most similarity), by dynamic programming
  const score = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) {
    const pair = alike(as[x], bs[y]) ? similarity(as[x], bs[y]) + score[x + 1][y + 1] : -1;
    score[x][y] = Math.max(pair, score[x + 1][y], score[x][y + 1]);
  }
  let x = 0, y = 0;
  // (with a Word file, prose's page breaks and contents lists, which Word's copy hasn't, stay as they are)
  const keep = (node, side) => ch.wordSide && ch.wordSide !== side && ["page_break", "toc", "credit_block"].includes(node.type.name);
  const deleted = (node) => out.push(keep(node, "original") ? node : node.mark(ch.on(node.marks, "deletion")));
  const inserted = (node) => out.push(keep(node, "revised") ? node : node.mark(ch.on(node.marks, "insertion")));
  while (x < n && y < m) {
    const pair = alike(as[x], bs[y]) ? similarity(as[x], bs[y]) + score[x + 1][y + 1] : -1;
    if (pair >= 0 && pair >= score[x + 1][y] && pair >= score[x][y + 1]) { out.push(...compareNode(as[x], bs[y], ch)); x++; y++; }
    else if (score[x + 1][y] >= score[x][y + 1]) deleted(as[x++]);
    else inserted(bs[y++]);
  }
  while (x < n) deleted(as[x++]);
  while (y < m) inserted(bs[y++]);
  return out;
}

// What a Word file has that prose writes for it, set aside before comparing (wordSide: which
// version is the Word file): caption labels ("Fig. 1 |", "Table 1."), the "Abstract" heading and
// its paragraphs (as the abstract, when the prose version has one), equation numbers on their own
const LABEL = /^\s*(?:Supplementary\s+)?(?:Fig(?:ure|\.)?|Table)\s*S?\d+[A-Za-z]?\s*[.:|–—]\s*/i;
function fromWord(doc, proseDoc, refTitles = []) {
  const kids = [];
  doc.forEach((c) => kids.push(c));
  // The reference list prose wrote into the Word file: paragraphs with one of the document's
  // references' titles
  // (a title of 12 characters or more is enough; a shorter one with its first author's name)
  const refs = refTitles.map((r) => (typeof r === "string" ? { title: r } : r))
    .map((r) => ({ title: norm(String(r.title || "")).toLowerCase(), family: norm(String(r.family || "")).toLowerCase() }))
    .filter((r) => r.title.length >= 12 || (r.title.length >= 4 && r.family));
  const isEntry = (n) => {
    if (n.type.name !== "paragraph") return false;
    const text = norm(n.textContent).toLowerCase();
    return refs.some((r) => text.includes(r.title) && (r.title.length >= 12 || text.includes(r.family)));
  };
  const strip = (cap) => {
    const m = LABEL.exec(cap.textContent);
    return m ? cap.copy(cap.content.cut(m[0].length)) : cap;
  };
  const relabel = (n) => {
    if (n.type.name === "figure") return n.copy(Fragment.from(strip(n.firstChild)));
    if (n.type.name === "table_figure") { const rest = []; n.forEach((c, _o, i) => { if (i > 0) rest.push(c); }); return n.copy(Fragment.fromArray([strip(n.firstChild), ...rest])); }
    return n;
  };
  let out = [];
  for (let k = 0; k < kids.length; k++) {
    const n = kids[k];
    if (n.type.name === "paragraph" && /^\s*\(\d+\)\s*$/.test(n.textContent) && k > 0 && kids[k - 1].type.name === "math_display") continue;
    if (isEntry(n)) continue;
    out.push(relabel(n));
  }
  // Landscape sections: the run of Word's blocks with the same text, wrapped again
  proseDoc.forEach((L) => {
    if (L.type.name !== "landscape") return;
    const want = norm(textOf(L));
    for (let k = 0; k < out.length; k++) {
      if (out[k].type.name === "landscape") continue;
      let text = "", end = k;
      while (end < out.length && text.length < want.length) { text = norm(`${text} ${textOf(out[end])}`); end++; }
      if (text === want && end > k) {
        try { out.splice(k, end - k, schema.nodes.landscape.createChecked(null, out.slice(k, end))); } catch { /* left as is */ }
        break;
      }
    }
  });
  let hasAbstract = false, proseAbstract = false;
  out.forEach((n) => { if (n.type.name === "abstract") hasAbstract = true; });
  proseDoc.forEach((n) => { if (n.type.name === "abstract") proseAbstract = true; });
  if (!hasAbstract && proseAbstract) {
    const at = out.findIndex((n) => (n.type.name === "paragraph" || n.type.name === "heading") && /^\s*abstract\s*$/i.test(n.textContent));
    if (at >= 0) {
      let end = at + 1;
      while (end < out.length && out[end].type.name === "paragraph") end++;
      if (end > at + 1) {
        const abstract = schema.nodes.abstract.create(null, out.slice(at + 1, end));
        const titled = out.slice(0, at).filter((n) => n.type.name === "title");
        out = [...titled, abstract, ...out.slice(0, at).filter((n) => n.type.name !== "title"), ...out.slice(end)];
      }
    }
  }
  try { return schema.nodes.doc.createChecked(doc.attrs, out); } catch { /* checked next */ }
  // (the Supplementary Information's blocks alone, with a data file among them, aren't a document: as they are)
  try { doc.check(); } catch { return schema.nodes.doc.create(doc.attrs, out); }
  return doc;
}

// Two versions of one block
function compareNode(a, b, ch) {
  if (keyOf(a) === keyOf(b) && a.eq(b)) return [b];
  if (ch.wordSide) {
    const prose = ch.wordSide === "revised" ? a : b;
    // (Word has these as pictures and text: prose's own picture or equation stays; a figure's caption is compared)
    if (a.type === b.type && (a.type.name === "math_display" || a.type.name === "page_break" || a.type.name === "toc" || a.type.name === "credit_block")) return [prose];
    if (a.type === b.type && a.type.name === "figure") {
      const cap = compareText(a.firstChild, b.firstChild, ch)[0];
      return [prose.type.create(prose.attrs, [cap], prose.marks)];
    }
  }
  if (a.isTextblock && b.isTextblock && a.type === b.type) return compareText(a, b, ch);
  if (CONTAINERS.has(a.type.name) && a.type === b.type) {
    const kids = (n) => { const k = []; n.forEach((c) => k.push(c)); return k; };
    const content = compareBlocks(kids(a), kids(b), ch);
    // (a list item must start with a paragraph: if the comparison doesn't, it's shown replaced)
    try { return [b.type.createChecked(b.attrs, Fragment.fromArray(content), b.marks)]; } catch { return replaced(a, b, ch); }
  }
  const shape = (n) => (n.type.name === "table_cell" || n.type.name === "table_header" ? `${n.attrs.colspan}x${n.attrs.rowspan}` : "");
  const same = ch.wordSide && n0(a) ? shape(a) === shape(b) : sameAttrs(a, b);
  if (FIXED.has(a.type.name) && a.type === b.type && a.childCount === b.childCount && same) {
    const content = [];
    for (let k = 0; k < a.childCount; k++) {
      const [x, y] = [a.child(k), b.child(k)];
      const got = x.isTextblock && y.isTextblock && x.type === y.type ? compareText(x, y, ch)
        : x.type === y.type ? compareNode(x, y, ch) : null;
      if (!got || got.length !== 1) return replaced(a, b, ch);
      content.push(got[0]);
    }
    try { return [b.type.createChecked(b.attrs, content, b.marks)]; } catch { return replaced(a, b, ch); }
  }
  return replaced(a, b, ch);
}

// (a table's own nodes, compared by shape when one version is a Word file)
const n0 = (n) => ["table_figure", "table", "table_row", "table_cell", "table_header"].includes(n.type.name);

function replaced(a, b, ch) {
  return [a.mark(ch.on(a.marks, "deletion")), b.mark(ch.on(b.marks, "insertion"))];
}

// The comparison: the revised document with the differences from the original tracked, by author.
// {doc, changes}. The title and abstract are compared too.
export function compareDocs(original, revised, { author = "Compared", date = new Date().toISOString(), firstId = 1, wordSide = null, spell = null,
  refTitles = [] } = {}) {
  // With a Word file (wordSide: "original" or "revised"), what Word has for prose's own (caption
  // labels, the abstract's heading, the reference list, citations and cross-references as text) is set aside
  if (wordSide === "revised") revised = fromWord(revised, original, refTitles);
  else if (wordSide === "original") original = fromWord(original, revised, refTitles);
  const ch = new Changes(author, date, firstId, wordSide, spell);
  const kids = (d) => { const k = []; d.forEach((c) => k.push(c)); return k; };
  const head = (d, type) => kids(d).find((c) => c.type.name === type) || null;
  const body = (d) => kids(d).filter((c) => c.type.name !== "title" && c.type.name !== "abstract");
  const out = [];
  // The title: compared as a paragraph (a title only one version has is kept as the revised one's)
  const ta = head(original, "title"), tb = head(revised, "title");
  if (tb) out.push(ta ? compareText(ta, tb, ch)[0] : tb);
  else if (ta) out.push(ta);
  const aa = head(original, "abstract"), ab = head(revised, "abstract");
  if (ab || aa) out.push(aa && ab ? compareNode(aa, ab, ch)[0] : (ab || aa));
  out.push(...compareBlocks(body(original), body(revised), ch));
  let doc;
  try { doc = schema.nodes.doc.createChecked(null, out); } catch { doc = schema.nodes.doc.create(null, out); }
  return { doc, changes: ch.count };
}

// (for Combine, combine.js: the same matching and comparing, block by block; and word by word,
// merge3.js: a paragraph's words, and its inline content again from them)
export { keyOf, contentKey, lookKey, lookOf, looksOf, similarity, lcs, compareNode, Changes, fromWord, tokens, inlineNodes, sameAttrs, CONTAINERS, FIXED, MAX_CELLS };
