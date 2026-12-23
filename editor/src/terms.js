// Defined terms, as LaTeX's \newcommand: a name (\ecoli) that stands for a piece of text with its
// formatting ("Escherichia coli K-12", the species in italics). Each use in the text is a `term`
// object (termnode.js) showing the definition's current text; change the definition and every use
// follows. Exports print the text.
//
// The definitions are the document's own (settings.terms: [{name, runs}]). Your saved list
// (prefs.terms, "My Terms") is where you keep terms to pull into other documents: pulling one in
// copies it, so changing a term in one document never changes another. A use pasted from another
// document brings its term along (the document's own definition wins where it has one).
// (Browser-free: the tests import it.)

import { Plugin, PluginKey } from "prosemirror-state";
import { schema } from "./schema.js";
import { TERM_FORMATS, runsText } from "./termnode.js";
import { notOurs } from "./turns.js";

export { TERM_FORMATS, runsText };

const N = schema.nodes, M = schema.marks;
const OBJ = "￼";
// (what a use keeps of the marks where it goes: not formatting, which is the definition's, nor a
// tracked change's, which Track Changes gives the replacement itself)
const KEEP = new Set(["comment", "lineref", "leftout", "link", "font", "size", "color", "highlight"]);
const keptMarks = (marks) => marks.filter((m) => KEEP.has(m.type.name));

// 1. Definitions

// A name: letters only, as LaTeX's command names
export const NAME_RE = /^[A-Za-z]+$/;

// Runs tidied: formatting in a fixed order, empty runs out, neighbours with the same formatting
// joined, no spaces at either end
export function cleanRuns(runs) {
  const out = [];
  for (const r of Array.isArray(runs) ? runs : []) {
    if (!r || typeof r.text !== "string" || !r.text) continue;
    const marks = TERM_FORMATS.filter((m) => (r.marks || []).includes(m));
    const prev = out[out.length - 1];
    if (prev && prev.marks.join() === marks.join()) prev.text += r.text;
    else out.push({ text: r.text.replace(/[\n\r\t]+/g, " "), marks });
  }
  if (out.length) out[0].text = out[0].text.replace(/^\s+/, "");
  if (out.length) out[out.length - 1].text = out[out.length - 1].text.replace(/\s+$/, "");
  return out.filter((r) => r.text);
}

export const sameRuns = (a, b) => JSON.stringify(cleanRuns(a)) === JSON.stringify(cleanRuns(b));

// The definitions in use, by name: [{name, runs}] -> Map
export function definitionMap(list) {
  const map = new Map();
  for (const d of Array.isArray(list) ? list : []) {
    if (!d || !NAME_RE.test(d.name || "")) continue;
    const runs = cleanRuns(d.runs);
    if (runs.length) map.set(d.name, { name: d.name, runs });
  }
  return map;
}

// Why a name won't do, or null. taken(name): true where another term has it; code(name): true for a
// typed symbol code (\mu), which typing gives its symbol
export function nameProblem(name, { taken = () => false, code = () => false } = {}) {
  if (!name) return "Give it a name, such as ecoli: you then type \\ecoli for it.";
  if (!NAME_RE.test(name)) return "Use letters only (as LaTeX's command names): ecoli, Atha.";
  if (code(name)) return `\\${name} is a symbol code (Settings ▸ Symbol Shortcuts…): choose another name.`;
  if (taken(name)) return `\\${name} is already a term in this document.`;
  return null;
}

// Inline content as runs: text with its formatting; a use of another term as its text; anything else
// that shows text (a linked value) as that text
export function runsFromNodes(nodes) {
  const runs = [];
  const each = (fn) => (nodes && typeof nodes.forEach === "function" ? nodes.forEach(fn) : null);
  each((n) => {
    const fmt = n.marks.map((m) => m.type.name).filter((x) => TERM_FORMATS.includes(x));
    if (n.isText) {
      if (n.marks.some((m) => m.type.name === "deletion")) return;
      runs.push({ text: n.text, marks: fmt });
    } else if (n.type === N.term) {
      for (const r of n.attrs.runs || []) runs.push({ text: r.text, marks: [...new Set([...fmt, ...(r.marks || [])])] });
    } else if (n.type === N.hard_break) {
      runs.push({ text: " ", marks: fmt });
    } else if (n.isLeaf && n.type.spec.leafText) {
      runs.push({ text: n.type.spec.leafText(n), marks: fmt });
    }
  });
  return cleanRuns(runs);
}

// Runs as text nodes (marks: added to each, as a use's own marks when it's made ordinary text)
export function textNodes(runs, marks = []) {
  return cleanRuns(runs).map((r) => {
    let set = keptMarks(marks);
    for (const name of r.marks) if (M[name]) set = M[name].create().addToSet(set);
    return schema.text(r.text, set);
  });
}

export function termNode(def, marks = []) {
  return N.term.create({ name: def.name, runs: cleanRuns(def.runs) }, null, keptMarks(marks));
}

// 2. Uses

// Each use, in order: [{name, pos, node}] (one name's only, given name)
export function termUses(doc, name = null) {
  const out = [];
  doc.descendants((n, pos) => {
    if (n.type === N.term && (name == null || n.attrs.name === name)) out.push({ name: n.attrs.name, pos, node: n });
    return n.isBlock;
  });
  return out;
}

// How many times each is used (a use deleted with Track Changes, still waiting, not counted)
export function useCounts(doc) {
  const counts = new Map();
  for (const u of termUses(doc)) {
    if (u.node.marks.some((m) => m.type.name === "deletion")) continue;
    counts.set(u.name, (counts.get(u.name) || 0) + 1);
  }
  return counts;
}

// Every use brought up to its definition (a transaction), or null when they all are already
export function syncTerms(state, defs) {
  let tr = null;
  for (const u of termUses(state.doc)) {
    const def = defs.get(u.name);
    if (!def || sameRuns(u.node.attrs.runs, def.runs)) continue;
    tr ||= state.tr;
    tr.setNodeMarkup(u.pos, null, { ...u.node.attrs, runs: cleanRuns(def.runs) });
  }
  return tr;
}

// A term renamed: its uses take the new name
export function renameUses(state, from, to) {
  const uses = termUses(state.doc, from);
  if (!uses.length) return null;
  const tr = state.tr;
  for (const u of uses) tr.setNodeMarkup(u.pos, null, { ...u.node.attrs, name: to });
  return tr;
}

// Uses made ordinary text (one term's, or the one at pos), with the definition's formatting
export function unlinkUses(state, name, pos = null) {
  const uses = pos != null ? termUses(state.doc).filter((u) => u.pos === pos) : termUses(state.doc, name);
  if (!uses.length) return null;
  const tr = state.tr;
  for (const u of [...uses].reverse()) {
    const nodes = textNodes(u.node.attrs.runs, u.node.marks);
    if (nodes.length) tr.replaceWith(u.pos, u.pos + u.node.nodeSize, nodes);
    else tr.delete(u.pos, u.pos + u.node.nodeSize);
  }
  return tr;
}

// Uses of terms this document doesn't define (pasted from another), the first of each: [{name, runs}]
export function undefinedUses(doc, defs) {
  const seen = new Map();
  for (const u of termUses(doc)) if (!defs.has(u.name) && !seen.has(u.name)) seen.set(u.name, { name: u.name, runs: cleanRuns(u.node.attrs.runs) });
  return [...seen.values()].filter((d) => d.runs.length && NAME_RE.test(d.name));
}

// 3. A term made from what's selected

// The selection's text as runs, or null (nothing selected, or more than one paragraph)
export function selectionRuns(state) {
  const { $from, $to, empty } = state.selection;
  if (empty || !$from.sameParent($to) || !$from.parent.inlineContent || $from.parent.type.spec.code) return null;
  const runs = runsFromNodes(state.doc.slice($from.pos, $to.pos).content);
  return runs.length ? runs : null;
}

// A name to start from: an abbreviation's letters ("SNP" snp), a phrase's initials ("single
// nucleotide polymorphism" snp), else its first word ("Arabidopsis thaliana" arabidopsis); not one
// taken, nor a symbol code
export function suggestName(text, bad = () => false) {
  const words = String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").match(/[A-Za-z]+/g) || [];
  let base = !words.length ? "term" : words.length >= 3 ? words.map((w) => w[0]).join("") : words[0];
  base = base.toLowerCase().slice(0, 12);
  if (!bad(base)) return base;
  // (the next word's letters, then a, b, c …)
  const more = words.slice(1).join("").toLowerCase();
  for (let i = 1; i <= Math.min(4, more.length); i++) if (!bad(base + more.slice(0, i))) return base + more.slice(0, i);
  for (let i = 0; i < 26; i++) { const n = base + String.fromCharCode(97 + i); if (!bad(n)) return n; }
  return `${base}term`;
}

// Where else the same text is typed (whole words, not in code or another object), as ranges
// [{from, to}], skipping skip ({from, to})
export function sameTextRanges(doc, text, skip = null) {
  const want = String(text || "");
  if (!want.trim()) return [];
  const out = [];
  const esc = want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])${esc}(?![\\p{L}\\p{N}_])`, "gu");
  doc.descendants((block, pos) => {
    if (!block.isTextblock) return true;
    if (block.type.spec.code) return false;
    let s = "";
    block.forEach((ch) => {
      if (ch.isText) s += ch.marks.some((m) => m.type.name === "code" || m.type.name === "deletion") ? OBJ.repeat(ch.text.length) : ch.text;
      else s += OBJ.repeat(ch.nodeSize);
    });
    for (const m of s.matchAll(re)) {
      const from = pos + 1 + m.index, to = from + want.length;
      if (skip && from < skip.to && to > skip.from) continue;
      out.push({ from, to });
    }
    return false;
  });
  return out;
}

// Those ranges made uses of the term (each keeping the comment or link it was in)
export function makeUses(state, ranges, def, tr = state.tr) {
  for (const r of [...ranges].sort((a, b) => b.from - a.from)) {
    const from = tr.mapping.map(r.from), to = tr.mapping.map(r.to);
    tr.replaceWith(from, to, termNode(def, tr.doc.resolve(from + 1).marks()));
  }
  return tr;
}

// 4. The plugin: a use put in (pasted, undone, dropped) shows its definition's text at once; one of a
// term this document doesn't have gives the term to the document (unknown(defs), after the change)
export const termsKey = new PluginKey("terms");

function insertsTerm(tr) {
  for (const step of tr.steps) {
    const slice = step.slice;
    if (!slice || !slice.content.size) continue;
    let found = false;
    slice.content.descendants((n) => { if (n.type === N.term) found = true; return !found; });
    if (found) return true;
  }
  return false;
}

export function termsPlugin({ definitions = () => new Map(), unknown = () => {} } = {}) {
  return new Plugin({
    key: termsKey,
    // (true: a use came in with the last change, to check after it)
    state: {
      init: () => false,
      apply: (tr, prev) => (tr.docChanged && !tr.getMeta(termsKey) ? insertsTerm(tr) : prev),
    },
    appendTransaction(trs, _old, state) {
      if (!trs.some((tr) => tr.docChanged && !tr.getMeta(termsKey) && insertsTerm(tr)) || notOurs(trs)) return null;
      const tr = syncTerms(state, definitions());
      return tr ? tr.setMeta(termsKey, "sync") : null;
    },
    view: () => {
      let seen = null;
      return {
        update(view) {
          if (!termsKey.getState(view.state) || view.state.doc === seen) return;
          seen = view.state.doc;
          const missing = undefinedUses(view.state.doc, definitions());
          if (missing.length) unknown(missing);
        },
      };
    },
  });
}

// 5. Your saved list (My Terms): a term kept there, or replaced by the document's
export function saveToList(list, def) {
  const rest = (Array.isArray(list) ? list : []).filter((d) => d && d.name !== def.name);
  return [...rest, { name: def.name, runs: cleanRuns(def.runs) }].sort((a, b) => a.name.localeCompare(b.name));
}
