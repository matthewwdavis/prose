// Typed figure references ("Fig. 2", "Figures 2–4", "Fig. 1b,c", "Supplementary Fig. 3", "S3 Fig"),
// kept in the template's own form, panels included. A reference to a figure that's placed becomes a
// live cross-reference, which relabels with the template and renumbers when figures move (Cell's
// repeated numbers too: "Figures 1B–1D"). The rest (a figure not placed yet, a supplementary figure,
// another paper's figure) are rewritten as text in the template's form.
//
// It happens as you type (⌘Z, or Backspace straight after, puts back what you typed), on paste and
// import, and when you switch templates (app.js, with the switch's checklist). Format ▸ Figure
// References Follow the Template turns the typing and pasting part off.

import { Plugin, PluginKey } from "prosemirror-state";
import { Fragment, Mark, Slice } from "prosemirror-model";
import { closeHistory, undo } from "prosemirror-history";
import { ReplaceStep, Transform } from "prosemirror-transform";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { computeNumbers, pluralLabel, textPlace, placedLabel, abbreviation, idKind } from "./numbering.js";
import { figurePanels, legendKeys, splitKey } from "./panels.js";
import { notOurs, theirs, straightAfter, carried } from "./turns.js";

const N = schema.nodes, M = schema.marks;

// ---------------------------------------------------------------------------------------------
// 1. The template's forms (prose/journals.py, FIGURE_REFS):
//   fig, figs   the text's label, singular and plural ("Fig.", "Figs.")
//   start, outside  [singular, plural] spelled out at a sentence's start (Nature) or outside
//               parentheses (Genome Research)
//   range       what joins a range of figures: "–", Science's " to "
//   list        how a list of figures is joined: "and" (2, 3 and 5), "serial" (2, 3, and 5),
//               "commas" (2, 3, 5), or null (as typed)
//   panels      {case: "lower" | "upper" | null, style: null (as typed, only the case changed) or
//               {one, many, list, range, repeat, plural, outside}}:
//                 one, many  how one letter / several attach to the number: "closed" (2a; 2a,b),
//                            "space" (PNAS's 1 C and D), "comma" (Science's 1, B and C), "paren"
//                            (New Phytologist's 2(b))
//                 list       between letters: "," (2a,b,e), "and" (B, C and E), "serial" (B, C, and E)
//                 range      "–" or " to "
//                 repeat     the number before each letter (Cell's 1B–1D, 2C and 2D)
//                 plural     the label plural for several letters of one figure: "any" (Cell's
//                            Figures 1B–1D) or "list" (Molecular Plant's Figures 1A and 1B; Figure 1A–1E)
//                 outside    overrides outside parentheses (Genome Research's Figure 2, A and B)
//   supp        supplementary figures: {one, many: [before, after], s (numbers written S3; null: as
//               typed), first (the document's first supplementary item's words: New Phytologist's
//               "Supporting Information"), outside}, or null: left as typed
//   extended    Nature's Extended Data figures, a category of their own (same shape as supp)
//   bold        references in bold (a house template's habit)
export function formsOf(journal) {
  const refs = (journal && journal.figure_refs) || {};
  const fig = (refs.main && refs.main[0]) || (journal && journal.label) || "Figure";
  return {
    fig, figs: (refs.main && refs.main[1]) || pluralLabel(fig), start: refs.start || null, outside: refs.outside || null,
    range: refs.range || "–", list: refs.list || null, panels: refs.panels || null, supp: refs.supp || null,
    extended: refs.extended || null, bold: !!(journal && journal.look && journal.look["xref-bold"]),
  };
}

// The kind each figure and table of a document is numbered as (numbering.js kindOf: fig, sfig,
// efig…), as a lookup by id; figures' ids else (a document's are immutable: worked out once each)
const KINDS = new WeakMap();
export function kindsOf(doc) {
  let get = KINDS.get(doc);
  if (!get) {
    let map = null;
    get = (id) => { if (!map) map = computeNumbers(doc).kindOf; return map.get(id) || idKind(id); };
    KINDS.set(doc, get);
  }
  return get;
}
// (a live reference's figure: a main one, or a supplementary one, Extended Data's included)
const mainFig = (id, kindOf) => (kindOf ? kindOf(id) : idKind(id)) === "fig";
const suppFig = (id, kindOf) => ["sfig", "efig"].includes(kindOf ? kindOf(id) : idKind(id));

// What a conversion needs to know: the forms, the placed figures by number ("2", or "2.3" in a
// dissertation) and by id, and how to go about it (toExtended: supplementary figures become
// Nature's Extended Data figures, a switch's choice)
export function contextFor(doc, journal, extra = {}) {
  let byNumber = null, numOf = null, firstSupp, suppByNumber, suppMaps;   // (worked out only when a reference needs them, not at every keystroke)
  const count = () => {
    byNumber = new Map();
    numOf = new Map();
    for (const [id, n] of computeNumbers(doc).fig) { byNumber.set(String(n), id); numOf.set(id, String(n)); }
  };
  return {
    forms: formsOf(journal), dotted: !!(journal && journal.thesis), link: true, typing: false, boldFrom: null, toExtended: false, ...extra,
    get byNumber() { if (!byNumber) count(); return byNumber; },
    get numOf() { if (!numOf) count(); return numOf; },
    get firstSupp() {
      if (firstSupp === undefined) firstSupp = firstSupplementary(doc);
      return firstSupp;
    },
    // (the Supplementary Information's figures by number: Nature's are its Extended Data figures)
    get suppByNumber() {
      if (suppByNumber === undefined) {
        const nums = computeNumbers(doc);
        const map = nums.efig.size ? nums.efig : nums.sfig;
        suppByNumber = new Map([...map].map(([id, n]) => [String(n), id]));
      }
      return suppByNumber;
    },
    // (the supplementary figures by number, of the kind a typed reference names: ed, Extended Data
    // ("Extended Data Fig. 3"), else supplementary ("Supplementary Fig. 3", "Fig. S3"); where the
    // document has none of that kind, the other's, as before: Nature's Supplementary Information's
    // figures are Extended Data figures, which "Supplementary Fig. 3" typed links to)
    suppMap(ed) {
      if (!suppMaps) {
        const nums = computeNumbers(doc);
        const by = (map) => new Map([...map].map(([id, n]) => [String(n), id]));
        // (a journal without Extended Data numbers them with its supplementary figures: "Extended
        // Data Fig. 2" is still the second figure placed as Extended Data)
        const ext = [...nums.sfig.keys()].filter((id) => nums.partOf.get(id) === "extended");
        suppMaps = { s: by(nums.sfig), e: nums.efig.size ? by(nums.efig) : new Map(ext.map((id, i) => [String(i + 1), id])) };
      }
      const [want, other] = ed ? [suppMaps.e, suppMaps.s] : [suppMaps.s, suppMaps.e];
      return want.size ? want : other;
    },
    // (the kind each figure is numbered as: a figure under a supplementary heading is a supplementary one)
    get kindOf() { return kindsOf(doc); },
    // (the panel letters of the figure an item of a reference names, where they're known)
    letters(what) {
      if (what.node) return lettersOfFigure(doc, what.node.attrs.target);
      const id = what.supp ? this.suppMap(!!what.ed).get(what.num) : this.byNumber.get(what.num);
      return id ? lettersOfFigure(doc, id) : null;
    },
  };
}

// The panel letters a figure has (lower case): those its file prints and those its legend describes,
// or null where neither says (each document's worked out once, and only when a reference asks)
const LETTERS = new WeakMap();
export function lettersOfFigure(doc, id) {
  let map = LETTERS.get(doc);
  if (!map) LETTERS.set(doc, map = new Map());
  if (!map.has(id)) {
    let fig = null;
    doc.descendants((n) => { if (!fig && n.type === N.figure && n.attrs.id === id) fig = n; return !fig && !n.isTextblock; });
    const cap = fig && fig.firstChild && fig.firstChild.type === N.figcaption ? fig.firstChild : null;
    const set = new Set([...((fig && figurePanels(fig)) || []), ...(cap ? legendKeys(cap) : [])].map((k) => splitKey(k).panel));
    map.set(id, set.size >= 2 ? set : null);
  }
  return map.get(id);
}

// ---------------------------------------------------------------------------------------------
// 2. Finding references in a textblock's text: one character for each position in the block (text
// as itself; a cross-reference, a citation or anything else as a marker), so a match's place in
// the string is its place in the block
const XREF = "", CITE = "", OTHER = "￼";

export function blockText(block) {
  let s = "";
  if (block.type.spec.code) return OTHER.repeat(block.content.size);   // (a code box isn't read)
  block.forEach((child) => {
    if (child.isText) {
      // (text a tracked change took out, code, or a reference whose link was removed, isn't read)
      const skip = child.marks.some((m) => m.type.name === "deletion" || m.type === M.code || m.type === M.plainref);
      s += skip ? OTHER.repeat(child.text.length) : child.text;
    } else if (child.type === N.xref) s += XREF;
    else if (child.type === N.citation) s += CITE;
    else s += OTHER.repeat(child.nodeSize);
  });
  return s;
}

const SP = "[ \\u00A0]";
const START = "(?<![\\p{L}\\p{N}])";
const LABEL = "(?:Figs?\\.?|Figures?|FIGS?\\.?|FIGURES?|figs?\\.?|figures?)";
const JOIN = `(?:${SP}?[–—-]${SP}?|,${SP}?(?:and${SP}|&${SP})?|${SP}(?:and|&|to|or)${SP})`;
const RANGE = /^[  ]?[–—-][  ]?$|^[  ]to[  ]$/;
const isPlural = (label) => /s\.?$/i.test(label);

// A figure's panel letters after its number, in any journal's way: 2a, 2a,b, 2a–c, 2a and b (closed
// up), 2(b), 2(c,d) (New Phytologist), 1 C and D (PNAS), 1, B and C, 2, A to C (Science).
// {style, terms: [{a, b, at}], start, end} or null; a term is a letter, or a range of two (b)
// (a sub-panel's numeral may follow, as the figure prints it: 2a(ii), 2a1, 3b′; panels.js)
const LETTER = "[a-zA-Z](?:\\((?:[ivx]{1,4}|\\d{1,2})\\)|\\d{1,2}|[′″‴])?(?![\\p{L}\\p{N}])";   // (not the S of a supplementary S3)
const TERM = `${LETTER}(?:(?:[–—-]|${SP}to${SP})${LETTER})?`;
const LIST_JOIN = `(?:,${SP}?(?:and${SP}|&${SP})?|${SP}(?:and|&)${SP})`;
const TERMS = `${TERM}(?:${LIST_JOIN}${TERM})*`;
const GROUPS = [
  ["paren", new RegExp(`\\((${TERMS})\\)`, "uy"), 1, 1],
  ["closed", new RegExp(`(${TERMS})`, "uy"), 1, 0],
  ["space", new RegExp(`${SP}(${TERMS})`, "uy"), 2, 1],
  ["comma", new RegExp(`,${SP}?(${TERMS})`, "uy"), 2, -1],
];

function termsOf(text, base) {
  // (split at the joins first: the "d" of "and" isn't a panel)
  const pieces = [];
  const J = new RegExp(LIST_JOIN, "gu");
  let pos = 0, m;
  while ((m = J.exec(text))) { pieces.push([pos, text.slice(pos, m.index)]); pos = J.lastIndex; }
  pieces.push([pos, text.slice(pos)]);
  const T = new RegExp(`^(${LETTER})(?:([–—-]|${SP}to${SP})(${LETTER}))?$`, "u");
  const out = [];
  for (const [at, piece] of pieces) {
    const t = T.exec(piece);
    if (t) out.push({ a: t[1], b: t[3] || null, at: base + at });
  }
  return out;
}

// Which of the letters after a number are panels. A letter closed up to the number, or to the letter
// before it ("2a", "2a,b", "2a–c"), always is. One after a space ("2a, b", "2a and b", "2, B and C") may be
// a word, or the start of one, so it's a panel only when (the letters from the first that isn't on are
// ordinary text)
// - it's in the case of the letters before it: "2a, B cells" names one panel;
// - it isn't "a" before a word ("2b, a new"), a cell type ("2A, B cells") or a statistic ("2a, n = 5");
// - the figure has that panel, where its panels are known, and it isn't named already; where they
//   aren't known, it comes after the one before, and isn't a variable's usual name far on from it
//   ("2a, n", "2a, x").
// opts: letters() the figure's panel letters or null (asked only when needed); own: the letters the
// reference has already (still its own, whatever its figure's file says now); next: what's being typed
// after s; caret: where the cursor is: a letter just typed after a space waits for what follows it
// ("2a, s" may be "2a, see"), and letters after the cursor aren't joined to the reference over it;
// settled: text being opened, not typed (a letter its figure lacks still read, for Check to name);
// loose: any letters (typed as panels in a dialog, or a reference's own)
const VARIABLE = /^[nprtxyz]$/i;
function isPanel(s, letter, at, spaced, before, opts) {
  const end = at + letter.length;
  const own = !!opts.own && opts.own.has(letter.toLowerCase());
  if (opts.caret != null && opts.caret >= opts.from && (opts.caret < end || (spaced && opts.caret === end && !own))) return false;
  if (!spaced || opts.loose) return true;
  const c = letter.charAt(0), low = c.toLowerCase();
  if (before.length && (before[0] === before[0].toLowerCase()) !== (c === low)) return false;
  const rest = s.slice(end, end + 24) || opts.next || "";
  if (/^[ \u00A0]?[=<>≤≥≈~×]/.test(rest)) return false;
  if (low === "a" && letter.length === 1 && /^[ \u00A0](?!(?:and|or|to)[ \u00A0]|&)/.test(rest)) return false;
  if (/^[BTK]$/.test(letter) && /^[ \u00A0-]?(?:cells?|lymphocytes?)(?!\p{L})/u.test(rest)) return false;
  if (before.includes(letter)) return false;
  if (own) return true;
  const known = opts.letters ? opts.letters() : null;
  if (known && known.has(low)) return true;
  if (known && !opts.settled) return false;
  if (!before.length) return true;
  const gap = low.charCodeAt(0) - before[before.length - 1].toLowerCase().charCodeAt(0);
  return letter.length > 1 ? gap >= 0 : gap === 1 || (gap > 1 && !VARIABLE.test(c));
}

export function panelGroup(s, at, opts = {}) {
  for (const [style, re, least, skip] of GROUPS) {
    re.lastIndex = at;
    const m = re.exec(s);
    if (!m || !m[1]) continue;
    const base = skip >= 0 ? at + skip : re.lastIndex - m[1].length;   // (where the letters begin)
    const all = termsOf(m[1], base);
    // (the letters that are panels, up to the first that isn't)
    const terms = [], before = [];
    let to = base, whole = true;
    for (const t of all) {
      const spaced = terms.length ? /[ \u00A0]/.test(s.slice(to, t.at)) : style === "space" || (style === "comma" && /[ \u00A0]/.test(s.charAt(base - 1)));
      if (!isPanel(s, t.a, t.at, spaced, before, { ...opts, from: at })) { whole = false; break; }
      const aEnd = t.at + t.a.length;
      before.push(t.a);
      to = aEnd;
      let b = t.b;
      if (b) {
        const join = /^(?:[–—-]|[ \u00A0]to[ \u00A0])/.exec(s.slice(aEnd))[0];
        if (isPanel(s, b, aEnd + join.length, join.length > 1, before, { ...opts, from: at })) { before.push(b); to = aEnd + join.length + b.length; } else { b = null; whole = false; }
      }
      terms.push({ a: t.a, b, at: t.at });
      if (!whole) break;
    }
    if (terms.reduce((n, t) => n + (t.b ? 2 : 1), 0) < least || (!whole && style === "paren")) continue;
    // (how it was joined, to write it the same way where the journal has no way of its own)
    const text = s.slice(base, to);
    const joins = text.match(new RegExp(LIST_JOIN, "gu")) || [];
    const list = joins.some((j) => /,[  ]?and/.test(j)) ? "serial" : joins.some((j) => /and|&/.test(j)) ? "and" : ",";
    const range = /to/.test(text.replace(/[a-zA-Z](?!\p{L})/gu, "")) ? " to " : "–";
    return { style, terms, start: at, end: whole ? re.lastIndex : to, list, range };
  }
  return null;
}

// The letters a cross-reference had before it was written out (section 6), still its own
const HAD = new WeakMap();
const ownLetters = (node) => HAD.get(node) || null;
// What panelGroup needs to know for a live reference (node), or a typed number (what)
const lettersFor = (opts, node, what = null) => ({ caret: opts.caret, settled: opts.settled, next: opts.next, own: node ? ownLetters(node) : null,
  letters: opts.letters ? () => opts.letters(node ? { node } : what) : null });

// One item of a chain: a number (S3 for a supplementary figure) with its panels, or a live
// reference already in the chain (the number alone, as in "Figs. 2 and 3")
function itemAt(s, at, opts) {
  const { sNumbers = "no", dotted = false, live = null, kindOf = null } = opts;
  if (s[at] === XREF) {
    const node = live && live(at);
    if (!node || node.type !== N.xref || !mainFig(node.attrs.target, kindOf) || node.attrs.form !== "number") return null;
    const panels = panelGroup(s, at + 1, lettersFor(opts, node));
    return { start: at, numStart: at, numEnd: at + 1, live: node, s: false, num: null, panels, end: panels ? panels.end : at + 1 };
  }
  const ITEM = new RegExp(`(S?)(${dotted ? "\\d+(?:\\.\\d+)*" : "\\d+"})`, "uy");
  ITEM.lastIndex = at;
  const m = ITEM.exec(s);
  if (!m || (sNumbers === "no" && m[1]) || (sNumbers === "yes" && !m[1])) return null;
  const numStart = at + m[1].length, numEnd = numStart + m[2].length;
  const panels = panelGroup(s, numEnd, lettersFor(opts, null, { num: m[2], supp: !!m[1] || !!opts.supp, ed: !!opts.ed }));
  return { start: at, numStart, numEnd, s: !!m[1], num: m[2], panels, end: panels ? panels.end : numEnd };
}

// The items after a label: 2, 2a, 2.3 (a dissertation's), joined by commas, "and", "to" or dashes
// ("Figs. 2 and 3", "Figures 2–4"). After a label in the singular only a range joins them, or the
// same figure again (Cell's "Figure 1B–1D"), so "Fig. 2 and 30 trees" stays one reference.
function chain(s, at, { s: sNumbers = "no", dotted = false, joins = "any", live = null, first = null, mixed = false, kindOf = null, placed = null, ...reading } = {}) {
  const opts = { ...reading, sNumbers, dotted, live, kindOf };
  let it = first || itemAt(s, at, opts);
  if (!it) return null;
  const nextAt = (from) => itemAt(s, from, opts) || (mixed ? itemAt(s, from, { ...opts, sNumbers: "yes" }) : null);
  const items = [], seps = [];
  const SEP = new RegExp(JOIN, "uy");
  for (;;) {
    items.push(it);
    SEP.lastIndex = it.end;
    const j = SEP.exec(s);
    if (!j) break;
    const next = nextAt(SEP.lastIndex);
    if (!next) break;
    // (typed after a reference: a figure's number only when that figure is there: "Fig. 2a, 10 trees")
    if (placed && next.num !== null && !next.s && !placed(next.num)) break;
    const same = next.num !== null && next.num === items[items.length - 1].num && next.panels;
    if (joins === "dash" && !/[–—-]/.test(j[0]) && !same) break;
    seps.push({ start: j.index, end: SEP.lastIndex });
    it = next;
  }
  return { items, seps, end: items[items.length - 1].end };
}

// Every reference in a block's text, in order: {kind, start, end, items, seps, ...}. Kinds: "main"
// (Fig. 2), "supp" (Supplementary Fig. 3, Fig. S3, S3 Fig; ed: Nature's Extended Data Fig. 3),
// "live" (a cross-reference with what's typed after it: "Fig. 2a and 3"), "slive" (cross-references
// to supplementary figures with their panel letters and a journal's words after them: linkedSupp)
// and "keep" (BMC's
// "Additional file 1: Fig. S3": left as typed, its file numbers can't be made up)
// (letters, caret, next, settled: how the letters after a number are read, panelGroup; placed(num): while
// typing, whether a figure has the number)
export function findRefs(s, { dotted = false, live = null, kindOf = null, letters = null, caret = null, next = "", settled = false, placed = null } = {}) {
  const reading = { letters, caret, next, settled };
  const refs = [], taken = [];
  const free = (a, b) => !taken.some(([x, y]) => a < y && b > x);
  const claim = (r) => { taken.push([r.start, r.end]); refs.push(r); };
  let m;
  const KEEP = new RegExp(`${START}Additional${SP}file${SP}\\d+:${SP}?${LABEL}${SP}?(?=S?\\d)`, "gu");
  while ((m = KEEP.exec(s))) {
    const c = chain(s, KEEP.lastIndex, { ...reading, s: "any", supp: true });
    if (c) claim({ kind: "keep", start: m.index, end: c.end });
  }
  // MBE writes supplementary figures "supplementary fig. S3, Supplementary Material online"
  const tail = (r) => {
    const T = new RegExp(`,${SP}Supplementary${SP}Material${SP}online`, "uy");
    T.lastIndex = r.end;
    if (T.exec(s)) r.end = T.lastIndex;
    return r;
  };
  const supp = (re, opts, extra = {}) => {
    while ((m = re.exec(s))) {
      if (!free(m.index, re.lastIndex)) continue;
      const c = chain(s, re.lastIndex, { ...reading, ...opts, supp: true, ed: !!extra.ed, joins: isPlural(m[1]) ? "any" : "dash" });
      if (c) claim(tail({ kind: "supp", start: m.index, ...c, tailStart: c.end, ...extra }));
    }
  };
  // Nature's Extended Data Fig. 3
  supp(new RegExp(`${START}Extended${SP}Data${SP}(${LABEL})${SP}?(?=\\d)`, "gu"), { s: "no" }, { ed: true });
  // A word before: Supplementary Fig. 3, Supplemental Figure S3, SI Appendix, Fig. S3
  supp(new RegExp(`${START}(?:Supplementary|Supplemental|Suppl\\.|Supporting${SP}Information|SI${SP}Appendix,?|supplementary|supplemental|SUPPLEMENTARY)${SP}(${LABEL})${SP}?(?=S?\\d)`, "gu"), { s: "any" });
  // S before the numbers: Fig. S3, Figures S3–S5, fig. S3 (Science)
  supp(new RegExp(`${START}(${LABEL})${SP}?(?=S\\d)`, "gu"), { s: "yes" });
  // PLOS: S3 Fig, S3 and S4 Figs
  const PLOS = new RegExp(`${START}S(?=\\d)`, "gu");
  while ((m = PLOS.exec(s))) {
    if (!free(m.index, m.index + 1)) continue;
    const c = chain(s, m.index, { ...reading, s: "yes" });
    if (!c) continue;
    const F = new RegExp(`${SP}Figs?(?!\\p{L})`, "uy");
    F.lastIndex = c.end;
    if (F.exec(s) && free(m.index, F.lastIndex)) claim({ kind: "supp", start: m.index, ...c, tailStart: c.end, end: F.lastIndex });
  }
  // Main figures: Fig. 2, Figs. 2 and 3, Figure 2a–c, FIGURE 2
  const MAIN = new RegExp(`${START}(${LABEL})(${SP}?)(?=\\d)`, "gu");
  while ((m = MAIN.exec(s))) {
    const plural = isPlural(m[1]);
    // (a supplementary figure among them stays as typed: Cell's "Figures 7 and S12")
    const c = chain(s, MAIN.lastIndex, { ...reading, s: "no", dotted, joins: plural ? "any" : "dash", live, mixed: true, kindOf });
    if (!c || !free(m.index, c.end)) continue;
    claim({ kind: "main", start: m.index, label: m[1], sep: m[2], labelEnd: m.index + m[1].length, plural, ...c });
  }
  // A cross-reference to a figure with what follows it: its panels, and more numbers
  if (live) {
    for (let i = s.indexOf(XREF); i >= 0; i = s.indexOf(XREF, i + 1)) {
      const node = live(i);
      if (!node || node.type !== N.xref || !free(i, i + 1)) continue;
      // (a supplementary figure's: "slive", linkedSupp)
      if (suppFig(node.attrs.target, kindOf)) {
        const r = linkedSupp(s, i, live, kindOf, reading);
        if (r && free(r.start, r.end)) claim(r);
        continue;
      }
      if (!mainFig(node.attrs.target, kindOf) || node.attrs.form === "number") continue;
      const panels = panelGroup(s, i + 1, lettersFor(reading, node));
      const anchor = { start: i, numStart: i, numEnd: i + 1, live: node, s: false, num: null, panels, end: panels ? panels.end : i + 1 };
      const c = chain(s, i, { ...reading, s: "no", dotted, live, first: anchor, kindOf, placed });
      claim({ kind: "live", start: i, end: c.end, node, ...c });
    }
  }
  return refs.sort((a, b) => a.start - b.start);
}

// A linked supplementary reference ("slive"): its cross-references (the first, and later ones joined
// to it: "Supplementary Figs. [3]b and [4]c", PLOS's "[S3]A–[S3]C Fig"), each one's panel letters,
// and the words a journal writes after the numbers (PLOS's " Fig", " Figs"). Only cross-references to
// supplementary figures are joined, never typed numbers, which could be read as the main text's
// figures ("Supplementary Fig. 3b and 4" keeps 4 as text). null for one bare reference in the label
// form: it relabels by itself
const SUPP_TAIL = new RegExp(`${SP}Figs?(?![\\p{L}\\p{N}]|\\.?${SP}?\\d)`, "uy");
function linkedSupp(s, i, live, kindOf = null, reading = {}) {
  const suppAt = (at) => {
    const n = s[at] === XREF ? live(at) : null;
    return n && n.type === N.xref && suppFig(n.attrs.target, kindOf) ? n : null;
  };
  const first = suppAt(i);
  if (!first) return null;
  const items = [], seps = [];
  for (let at = i, node = first; ;) {
    const panels = panelGroup(s, at + 1, lettersFor(reading, node));
    items.push({ start: at, node, panels, end: panels ? panels.end : at + 1 });
    const SEP = new RegExp(JOIN, "uy");
    SEP.lastIndex = items[items.length - 1].end;
    const j = SEP.exec(s);
    const next = j ? suppAt(SEP.lastIndex) : null;
    if (!next) break;
    seps.push({ start: j.index, end: SEP.lastIndex });
    at = SEP.lastIndex;
    node = next;
  }
  let end = items[items.length - 1].end, tail = null;
  SUPP_TAIL.lastIndex = end;
  if (SUPP_TAIL.exec(s)) { tail = { start: end, end: SUPP_TAIL.lastIndex }; end = tail.end; }
  if (items.length === 1 && !items[0].panels && !tail && first.attrs.form === "label") return null;
  return { kind: "slive", start: i, end, node: first, items, seps, tail };
}

// Where the document's first supplementary item is (a figure, a table, methods, notes, data), or
// null: New Phytologist names the first one "Supporting Information Fig. S1", the rest bare
const OTHER_SUPP = new RegExp(`${START}(?:Supporting${SP}Information${SP})?(?:Tables?|Methods|Notes|Data(?:${SP}?[Ss]ets?)?|Videos?|Movies?)${SP}?S\\d`, "u");

export function firstSupplementary(doc) {
  let first = null;
  doc.descendants((node, pos) => {
    if (first !== null || node.type === N.title) return false;
    if (node.inlineContent) {
      const s = blockText(node);
      const at = findRefs(s).filter((r) => r.kind === "supp" && !r.ed).map((r) => r.start);
      const m = OTHER_SUPP.exec(s);
      if (m) at.push(m.index);
      if (at.length) first = pos + 1 + Math.min(...at);
    }
    return true;
  });
  return first;
}

// ---------------------------------------------------------------------------------------------
// 3. Another paper's figure: "(Smith et al., Fig. 2)", "(ref. 12, Fig. 3)", "their Fig. 2", "Fig. 2
// of Smith et al.": left as text (rewritten, not linked to this document's figures)
function clauseStart(s, at) {
  let depth = 0;
  for (let i = at - 1; i >= 0; i--) {
    const c = s[i];
    if (c === ")") depth++;
    else if (c === "(") { if (depth === 0) return { from: i + 1, paren: true }; depth--; }
    else if (depth === 0 && /[.!?]/.test(c) && /[  ]/.test(s[i + 1] || "") && !abbreviation(s.slice(Math.max(0, i - 8), i + 1))) return { from: i + 1, paren: false };
  }
  return { from: 0, paren: false };
}

export function otherPaper(s, start, end) {
  const { from, paren } = clauseStart(s, start);
  const before = s.slice(from, start);
  if (/\b(?:their|its|his|her)[  ]$/i.test(before)) return true;
  if (/\bet[  ]al\b|\brefs?\.[  ]?\d|\breferences?[  ]\d/i.test(before)) return true;
  if (paren && before.includes(CITE)) return true;
  const after = s.slice(end, end + 48);
  return /^[  ](?:of|in|from)[  ](?:|refs?\.|[A-Z][\p{L}'’-]+[  ](?:et[  ]al|and[  ][A-Z])|the[  ](?:original|cited|earlier|previous)\b)/u.test(after);
}

const cap = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);

// ---------------------------------------------------------------------------------------------
// 4. A reference written in the journal's way. Its figures first: the chain's items, a figure
// named twice in a row (Cell's "1B–1D", "2C and 2D") one figure with its panels together
function figuresOf(r, s, ctx) {
  const id = (it) => (it.live ? it.live.attrs.target : null);
  const numOf = (it) => (it.live ? ctx.numOf.get(it.live.attrs.target) || null : it.num);
  const figs = [], joins = [];
  r.items.forEach((it, k) => {
    const prev = figs[figs.length - 1];
    const sep = k ? r.seps[k - 1] : null;
    const same = prev && it.panels && prev.panels && ((it.live && prev.items[0].live && id(it) === id(prev.items[0])) || (numOf(it) !== null && numOf(it) === prev.num));
    if (same) {
      // (the same figure's panels: a range "1B–1D" joins two letters into one term)
      const terms = it.panels.terms.map((t) => ({ ...t }));
      const last = prev.terms[prev.terms.length - 1];
      if (RANGE.test(s.slice(sep.start, sep.end)) && last && !last.b && terms.length && !terms[0].b) {
        last.b = terms.shift().a;
      }
      prev.terms.push(...terms);
      prev.items.push(it);
      prev.repeated = true;
      prev.end = it.end;
      return;
    }
    if (sep) joins.push(sep);
    figs.push({ items: [it], num: numOf(it), s: it.s, supp: r.kind !== "supp" && it.s, id: it.live ? id(it) : (r.kind !== "supp" && it.s ? null : ctx.byNumber.get(it.num) || null),
      terms: it.panels ? it.panels.terms.map((t) => ({ ...t })) : [], panels: it.panels, repeated: false, end: it.end });
  });
  return { figs, joins };
}

// The panels' way: the journal's, or (where it has none) as typed, in the journal's case
function panelStyle(ctx, fig, place) {
  const p = ctx.forms.panels || {};
  const typed = fig.panels ? { one: fig.panels.style === "paren" ? "paren" : "closed", many: fig.panels.style, list: fig.panels.list, range: fig.panels.range, repeat: fig.repeated } : {};
  let style = p.style ? { ...p.style } : typed;
  if (p.style && p.style.outside && !place.paren) style = { ...style, ...p.style.outside };
  return { case: p.case || null, one: "closed", many: "closed", list: ",", range: "–", ...style };
}

// (the letter only: a sub-panel's numeral stays as the figure prints it, 2A(ii))
const cased = (a, c) => (c === "lower" ? a.charAt(0).toLowerCase() : c === "upper" ? a.charAt(0).toUpperCase() : a.charAt(0)) + a.slice(1);

// Pieces joined as a list: two with "and" (or a comma), more with commas and "and" (or ", and")
function listJoins(n, kind) {
  const two = kind === "," ? "," : kind === "commas" ? ", " : " and ";
  const last = kind === "," ? "," : kind === "commas" ? ", " : kind === "serial" ? ", and " : " and ";
  return Array.from({ length: Math.max(0, n - 1) }, (_, i) => (n === 2 ? two : i === n - 2 ? last : kind === "," ? "," : ", "));
}

// A figure's panels as pieces: text, and {num} for a number written again (Cell's 1B–1D)
function panelPieces(fig, P, at) {
  const t = fig.terms;
  if (!t.length) return [];
  const joins = listJoins(t.length, P.list);
  const out = [];
  if (P.repeat) {
    t.forEach((term, k) => {
      if (k) { out.push({ text: joins[k - 1], at }); out.push({ num: true, item: fig.items[Math.min(k, fig.items.length - 1)] }); }
      out.push({ text: cased(term.a, P.case), at });
      if (term.b) { out.push({ text: P.range, at }); out.push({ num: true, item: fig.items[Math.min(k + 1, fig.items.length - 1)] }); out.push({ text: cased(term.b, P.case), at }); }
    });
    return out;
  }
  const inner = t.map((term, k) => (k ? joins[k - 1] : "") + cased(term.a, P.case) + (term.b ? P.range + cased(term.b, P.case) : "")).join("");
  const attach = t.length > 1 || t[0].b ? P.many : P.one;
  out.push({ text: attach === "space" ? ` ${inner}` : attach === "comma" ? `, ${inner}` : attach === "paren" ? `(${inner})` : inner, at });
  return out;
}

// The figures after the first number, as pieces (text, and {num, item, fig} for a number: the next
// figure's, or one written again): each figure's panels in the journal's way. Where the journal
// writes the number before each panel (Cell, PLOS) and the figures are a list, the panels of all
// of them make one list, joined as the journal joins one (Cell's "2A, 3B, and 3C", PLOS's "S2A, S4B
// and S4C Figs"), not a list in a list ("2A and 3B and 3C"). P0: the first figure's panel way;
// tweak: a change to each figure's (suppNodes)
function figurePieces(s, figs, joins, between, ctx, place, P0, tweak = (P) => P) {
  const out = [];
  const at = (f) => (f.panels ? f.panels.start : f.items && f.items[0] ? f.items[0].numEnd : 0);
  const joinText = joins.map((j) => s.slice(j.start, j.end));
  const styles = figs.map((f, k) => tweak(k ? panelStyle(ctx, f, place) : { ...P0 }));
  const flat = figs.length > 1 && styles.some((P, k) => P.repeat && figs[k].terms.length)
    && joinText.every((t) => !RANGE.test(t) && !/\bor\b/.test(t));
  if (!flat) {
    figs.forEach((f, k) => {
      if (k) { out.push({ text: between[k - 1], at: joins[k - 1].start }); out.push({ num: true, item: f.items[0], fig: f }); }
      for (const p of panelPieces(f, styles[k], at(f))) out.push(p.num ? { ...p, fig: f } : p);
    });
    return out;
  }
  // One list: a unit for each panel (or panel range, S1B–S1D) and for each figure without panels
  const units = [];
  figs.forEach((f, k) => {
    const P = styles[k];
    let n = 0;
    const num = () => ({ num: true, item: f.items[Math.min(n++, f.items.length - 1)], fig: f });
    if (!f.terms.length) { units.push(k ? [num()] : []); return; }
    f.terms.forEach((term, i) => {
      const u = [];
      if (k || i) u.push(num()); else n++;
      u.push({ text: cased(term.a, P.case), at: at(f) });
      if (term.b) { u.push({ text: P.range, at: at(f) }, num(), { text: cased(term.b, P.case), at: at(f) }); }
      units.push(u);
    });
  });
  const kind = ctx.forms.list || P0.list || "and";
  const js = listJoins(units.length, kind);
  units.forEach((u, i) => {
    if (i) out.push({ text: js[i - 1], at: joins.length ? joins[0].start : at(figs[0]) });
    out.push(...u);
  });
  return out;
}

// The joins between figures: a range in the journal's way ("2–4", Science's "2 to 4"); a list as
// the journal joins one ("2, 3 and 5"), or as typed
function figureJoins(s, joins, ctx) {
  const text = joins.map((j) => s.slice(j.start, j.end));
  const lists = text.map((t, k) => (RANGE.test(t) ? -1 : k)).filter((k) => k >= 0);
  const want = listJoins(lists.length + 1, ctx.forms.list);
  return text.map((t, k) => {
    if (RANGE.test(t)) return ctx.forms.range;
    if (!ctx.forms.list || /\bor\b/.test(t)) return t;
    return want[lists.indexOf(k)];
  });
}

// marks: a piece's, from the text it replaces (at)
function marksAt(doc, pos) {
  const $p = doc.resolve(pos);
  return ($p.nodeAfter || $p.nodeBefore || { marks: $p.marks() }).marks;
}

// A reference's bold, as the template has references: a house template's put on; bold a switch from
// such a template leaves behind taken off (typing never takes bold off: it may be the sentence's own)
function textMarks(marks, ctx) {
  if (ctx.forms.bold) return M.strong.create().addToSet(marks);
  return ctx.boldFrom && !ctx.typing ? M.strong.removeFromSet(marks) : marks;
}
function xrefMarks(marks, ctx) {
  return ctx.forms.bold || (ctx.boldFrom && !ctx.typing) ? M.strong.removeFromSet(marks) : marks;
}

// What to write in a reference's place: nodes, its text as a string (a cross-reference as its
// marker, to tell whether anything changes), and whether it's linked
function plan(doc, s, r, pos, ctx) {
  const place = textPlace(s, r.start);
  const { figs, joins } = figuresOf(r, s, ctx);
  if (!figs.length) return null;
  const between = figureJoins(s, joins, ctx);
  const many = new Set(figs.map((f) => f.num || f.id)).size > 1;
  const P0 = panelStyle(ctx, figs[0], place);
  const panelPlural = !many && figs.length === 1 && ((P0.plural === "any" && (figs[0].terms.length > 1 || (figs[0].terms[0] && figs[0].terms[0].b)))
    || (P0.plural === "list" && figs[0].terms.length > 1));
  const pieces = [];
  let numbers = (it) => it.num;   // (how a number is written: supplementary ones may be S3)
  let after = "";
  if (r.kind === "main" || r.kind === "live") {
    const plural = many || panelPlural || (ctx.typing && r.kind === "main" && r.plural);
    pieces.push({ head: true, plural, label: placedLabel(ctx.forms, place, plural), at: r.start });
  } else {
    // Supplementary figures: the journal's form (Nature's Extended Data for a switch that chose it);
    // Extended Data's own, where the journal has it, else its supplementary figures
    let form = ctx.forms.supp;
    if (r.ed) form = ctx.forms.extended || ctx.forms.supp;
    else if (ctx.toExtended && ctx.forms.extended) form = ctx.forms.extended;
    if (!form) {
      // (the journal's words around them not confirmed: placed ones still linked, so they renumber
      // and take its supplement's names (numbering.js xrefLabel); others left as typed)
      const out = linkSupp(doc, s, r, pos, ctx, figs, between, joins, place);
      return out ? { ...out, many, head: undefined } : null;
    }
    if (form.outside && !place.paren) form = { ...form, ...form.outside };
    let before;
    [before, after] = many ? form.many : form.one;
    if (form.first && ctx.firstSupp === pos + r.start && form !== ctx.forms.extended) before = form.first + before;
    if (textPlace(s, r.start).start) before = cap(before);
    pieces.push({ text: before, at: r.start });
    numbers = (it) => (form.s === true || (form.s == null && it.s) ? "S" : "") + it.num;
    pieces.push({ num: true, item: figs[0].items[0], fig: figs[0] });
    // Placed supplementary figures: linked, as the main text's are, so they renumber and take each
    // journal's words (Nature's: Extended Data). Their panel letters follow each number as text
    // ("Supplementary Fig. 3b,c"), in the journal's case; not where the journal's words follow the
    // numbers (PLOS's "S3 Fig": its letters go inside, "S3A Fig"), which stay as typed
    const out = linkSupp(doc, s, r, pos, ctx, figs, between, joins, place);
    if (out) return { ...out, many, head: pieces[0] };
  }
  pieces.push(...figurePieces(s, figs, joins, between, ctx, place, P0));
  if (after) pieces.push({ text: after, at: Math.max(r.start, r.end - 1) });
  // Linked: every figure placed, and not another paper's
  const linkable = r.kind !== "supp" && ctx.link && !otherPaper(s, r.start, r.end);
  const linked = linkable && (r.kind === "live" || figs.every((f) => f.id || f.supp));
  // The nodes, and the text they read as
  const nodes = [];
  let read = "";
  const first = figs[0];
  const used = new Set(r.kind === "live" ? [r.node] : []);
  for (const p of pieces) {
    if (p.head) {
      if (r.kind === "live") continue;   // (the cross-reference stays: its form below)
      if (linked) { nodes.push(N.xref.create({ target: first.id, form: p.plural ? "plural" : "label" }, null, xrefMarks(marksAt(doc, pos + r.start), ctx))); read += XREF; continue; }
      const t = `${p.label}${r.sep || " "}${first.num}`;
      nodes.push(schema.text(t, textMarks(marksAt(doc, pos + r.start), ctx)));
      read += t;
    } else if (p.num) {
      const it = p.item, f = p.fig;
      // (a live number kept, once: the cross-reference the reference starts from stays where it is, so
      // a number written again for its next panel, Cell's or PLOS's "2A and 2B", is a new one)
      if (it.live && it.live.attrs.target === f.id && !used.has(it.live)) { used.add(it.live); nodes.push(it.live); read += XREF; continue; }
      const target = linkable && !f.supp ? f.id : null;
      if (target && r.kind !== "supp") { nodes.push(N.xref.create({ target, form: "number" }, null, xrefMarks(marksAt(doc, pos + it.numStart), ctx))); read += XREF; continue; }
      const t = r.kind === "supp" ? numbers({ ...it, num: f.num }) : (f.supp ? "S" : "") + f.num;
      if (!t) return null;   // (a live reference to a figure no longer there: left alone)
      nodes.push(schema.text(t, textMarks(marksAt(doc, pos + it.numStart), ctx)));
      read += t;
    } else if (p.text) {
      nodes.push(schema.text(p.text, textMarks(marksAt(doc, pos + p.at), ctx)));
      read += p.text;
    }
  }
  return { nodes, read, linked, figs, panelPlural, many, head: pieces[0] };
}

// Typed supplementary figures linked to the placed ones they name (by number, of the kind named:
// contextFor's suppMap): {nodes, read, linked, figs, panelPlural} or null
function linkSupp(doc, s, r, pos, ctx, figs, between, joins, place) {
  const sMap = ctx.link && !otherPaper(s, r.start, r.end) ? (ctx.suppMap ? ctx.suppMap(!!r.ed) : ctx.suppByNumber) : null;
  if (!sMap || !sMap.size || !figs.every((f) => sMap.has(String(f.num)))) return null;
  const out = suppNodes(doc, s, pos, ctx, figs.map((f) => ({ ...f, id: sMap.get(String(f.num)) })), between, joins, place, r);
  return out ? { nodes: out.nodes, read: out.read, linked: true, figs, panelPlural: false } : null;
}

// Linked supplementary figures in the journal's way (W5's linking of typed ones, and a switch's or
// Put in Form's rewriting of linked ones, "slive"): the cross-references (the first in the label
// form, or the plural for several; later ones the number alone) and the panel letters, in the
// journal's case and way as the main text's figures have them (FIGURE_REFS panels). Where the
// journal's words follow the number (PLOS: "S3B Fig", "S3A and S3B Fig", "S3A–S3C Fig", "S2A and
// S4A Figs", as its articles write them), the letters go straight onto the number and the words
// after them all, as text after the last: the first cross-reference then shows the number alone.
// figs: [{id, terms, panels, repeated}]; between: the joins between figures as the journal writes
// them; r: the reference (start, end) for the marks. {nodes, read} or null (the journal's words
// unconfirmed and words after the numbers there to take out)
function suppNodes(doc, s, pos, ctx, figs, between, joins, place, r) {
  let form = ctx.forms.supp;
  if (r.ed) form = ctx.forms.extended || ctx.forms.supp;
  else if (ctx.toExtended && ctx.forms.extended) form = ctx.forms.extended;
  if (form && form.outside && !place.paren) form = { ...form, ...form.outside };
  if (!form && r.tail) return null;
  const many = new Set(figs.map((f) => f.id)).size > 1;
  const after = form ? (many ? form.many : form.one)[1] : "";
  const lettered = figs.some((f) => f.terms.length);
  const xm = xrefMarks(marksAt(doc, pos + r.start), ctx);
  const nodes = [];
  let read = "";
  const text = (t, at) => { nodes.push(schema.text(t, textMarks(marksAt(doc, pos + at), ctx))); read += t; };
  const xref = (target, f) => { nodes.push(N.xref.create({ target, form: f }, null, xm)); read += XREF; };
  const P0 = panelStyle(ctx, figs[0], place);
  const panelPlural = !many && figs.length === 1 && ((P0.plural === "any" && (figs[0].terms.length > 1 || (figs[0].terms[0] && figs[0].terms[0].b)))
    || (P0.plural === "list" && figs[0].terms.length > 1));
  // (words after: the first shows the number alone, the words follow; else the label, or the plural)
  const firstForm = after ? (many || lettered ? "plural" : "label") : (many || panelPlural ? "plural" : "label");
  xref(figs[0].id, firstForm);
  // (S3B Fig: the letters closed up to the number)
  const tweak = (P) => (after ? { ...P, one: "closed", many: "closed" } : P);
  for (const p of figurePieces(s, figs, joins, between, ctx, place, P0, tweak)) {
    if (p.num) xref(p.fig.id, "number");
    else if (p.text) text(p.text, p.at);
  }
  if (after && firstForm === "plural") text(after, Math.max(r.start, r.end - 1));
  return { nodes, read };
}

// A linked supplementary reference ("slive", linkedSupp) in the journal's way: its figures (a figure
// named again, PLOS's "[S3]A–[S3]C", one figure with its panels together), then suppNodes. Counted
// as a rewrite: it links nothing new
function planLinkedSupp(doc, s, r, pos, ctx) {
  const figs = [], joins = [];
  r.items.forEach((it, k) => {
    const id = it.node.attrs.target, sep = k ? r.seps[k - 1] : null;
    const prev = figs[figs.length - 1];
    if (prev && prev.id === id && it.panels && prev.terms.length) {
      const join = s.slice(sep.start, sep.end);
      const terms = it.panels.terms.map((t) => ({ ...t }));
      const last = prev.terms[prev.terms.length - 1];
      if (RANGE.test(join) && !last.b && terms.length && !terms[0].b) last.b = terms.shift().a;
      else prev.panels = { ...prev.panels, list: /,[  ]?and/.test(join) ? "serial" : /and|&/.test(join) ? "and" : prev.panels ? prev.panels.list : "," };
      prev.terms.push(...terms);
      prev.repeated = true;
      return;
    }
    if (sep) joins.push(sep);
    figs.push({ id, terms: it.panels ? it.panels.terms.map((t) => ({ ...t })) : [], panels: it.panels, repeated: false, items: [{ numEnd: it.start + 1 }] });
  });
  const out = suppNodes(doc, s, pos, ctx, figs, figureJoins(s, joins, ctx), joins, textPlace(s, r.start), r);
  if (!out) return null;
  const now = doc.slice(pos + r.start, pos + r.end).content;
  const want = out.nodes.reduce((f, n) => f.append(Fragment.from(n)), Fragment.empty);
  if (now.eq(want)) return null;
  return { ops: [{ from: pos + r.start, to: pos + r.end, nodes: out.nodes }], linked: false, rewritten: true, adds: 0 };
}

// The change for one reference: [ops], linked or rewritten, or null when it's in its form already
function planRef(doc, s, r, pos, ctx) {
  if (r.kind === "keep") return null;
  if (r.kind === "slive") return planLinkedSupp(doc, s, r, pos, ctx);
  const p = plan(doc, s, r, pos, ctx);
  if (!p) return null;
  if (r.kind === "live") {
    // What follows the cross-reference, and its form (the first of several in the plural; on its
    // own again, the singular)
    const ops = [];
    const from = r.start + 1;
    const same = p.read === s.slice(from, r.end) && sameMarks(doc, pos + from, p.nodes);
    if (!same) ops.push({ from: pos + from, to: pos + r.end, nodes: p.nodes });
    const want = p.many || p.panelPlural ? "plural" : ctx.typing && r.node.attrs.form === "plural" ? "plural" : "label";
    if (r.node.attrs.form !== want) ops.push({ at: pos + r.start, node: r.node, form: want });
    const adds = p.nodes.filter((n) => n.type === N.xref && !r.items.some((it) => it.live === n)).length;
    return ops.length ? { ops, linked: adds > 0, rewritten: !adds, adds } : null;
  }
  if (!p.linked && p.read === s.slice(r.start, r.end) && sameMarks(doc, pos + r.start, p.nodes)) return null;
  // (adds: the cross-references it makes; a reference whose first figure isn't placed links the rest)
  const adds = p.nodes.filter((n) => n.type === N.xref).length;
  return { ops: [{ from: pos + r.start, to: pos + r.end, nodes: p.nodes }], linked: p.linked, rewritten: !p.linked, adds };
}

// Whether nodes are the text already there with its marks (bold put on or taken off is a change)
function sameMarks(doc, from, nodes) {
  let at = from;
  for (const n of nodes) {
    if (n.isText) {
      let ok = true;
      doc.nodesBetween(at, at + n.nodeSize, (d) => { if (d.isText && !M.strong.isInSet(d.marks) !== !M.strong.isInSet(n.marks)) ok = false; });
      if (!ok) return false;
    }
    at += n.nodeSize;
  }
  return true;
}

// Every reference in one block (pos: where its content starts), or those `only` picks. ctx.linkOnly:
// only the references that link to a placed figure (the link pass: nothing else rewritten)
function planBlock(doc, block, pos, ctx, only = null) {
  const s = blockText(block);
  const refs = findRefs(s, { dotted: ctx.dotted, live: (i) => block.nodeAt(i), kindOf: ctx.kindOf || kindsOf(doc), letters: ctx.letters ? (what) => ctx.letters(what) : null });
  const out = { ops: [], linked: 0, rewritten: 0 };
  for (const r of refs) {
    if (only && !only(r)) continue;
    const res = planRef(doc, s, r, pos, ctx);
    if (!res || (ctx.linkOnly && !res.adds)) continue;
    out.ops.push(...res.ops);
    if (res.linked || (ctx.linkOnly && res.adds)) out.linked++;
    else if (res.rewritten) out.rewritten++;
  }
  return out;
}

// The blocks with text (paragraphs, headings, captions, cells, footnotes; not the title), within
// [from, to] or all of them
function planBlocks(doc, ctx, from = 0, to = doc.content.size) {
  const out = { ops: [], linked: 0, rewritten: 0 };
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type === N.title) return false;
    if (node.inlineContent) {
      const res = planBlock(doc, node, pos + 1, ctx, (r) => pos + 1 + r.end >= from && pos + 1 + r.start <= to);
      out.ops.push(...res.ops);
      out.linked += res.linked;
      out.rewritten += res.rewritten;
    }
    return true;
  });
  return out;
}
// (the references' letters written out first, as the planners read them; the changes' positions
// given back in the document's own: Check's Go To)
export function planDoc(doc, ctx, from = 0, to = doc.content.size) {
  const out = writeOut(doc, from, to);
  const p = planBlocks(out.doc, ctx, out.map(from, -1), out.map(to, 1));
  const back = out.tr.mapping.invert();
  p.ops = p.ops.map((o) => ({ ...o, ...(o.from !== undefined ? { from: back.map(o.from, -1), to: back.map(o.to, 1) } : {}), ...(o.at !== undefined ? { at: back.map(o.at, -1) } : {}) }));
  return p;
}
export { planDoc as plan };

// The supplementary figures a document names (their numbers), for Nature's Extended Data limit
export function supplementaryFigures(doc) {
  const nums = new Set();
  doc.descendants((node) => {
    if (node.type === N.title) return false;
    if (node.inlineContent) {
      const s = blockText(node);
      for (const r of findRefs(s)) {
        if (r.kind !== "supp" || r.ed) continue;
        for (const it of r.items) if (it.num) nums.add(it.num);
      }
    }
    return true;
  });
  return nums;
}

// The changes made in a transaction: content from the end back, then forms. base: the step the ops'
// positions are from (after the cross-references' letters were written out: section 6)
export function applyOps(tr, ops, base = 0) {
  const map = (pos, assoc) => tr.mapping.slice(base).map(pos, assoc);
  const content = ops.filter((o) => o.nodes || o.text !== undefined).sort((a, b) => b.from - a.from || b.to - a.to);
  for (const o of content) {
    const from = map(o.from, -1), to = map(o.to, -1);
    if (o.nodes) tr.replaceWith(from, to, Fragment.fromArray(o.nodes));
    else if (o.text) tr.replaceWith(from, to, schema.text(o.text, o.marks || []));
    else if (to > from) tr.delete(from, to);
  }
  for (const o of ops) {
    if (!o.form) continue;
    const at = map(o.at, 1);
    const node = tr.doc.nodeAt(at);
    if (node && node.type === N.xref) tr.setNodeMarkup(at, null, { ...node.attrs, form: o.form }, node.marks);
  }
  return tr;
}

// A conversion as one transaction (an undo step of its own, not a tracked change), or null when
// there's nothing to do: {tr, linked, rewritten}
// (planned on the document with its references' letters written out, as it's saved; they're taken
// back into the references as the change is applied: absorbChanged, section 6)
export function convert(state, ctx, from = 0, to = state.doc.content.size) {
  const out = writeOut(state.doc, from, to);
  const p = planBlocks(out.doc, ctx, out.map(from, -1), out.map(to, 1));
  if (!p.ops.length) return null;
  const tr = expandRange(state.tr, from, to);
  applyOps(tr, p.ops, tr.steps.length);
  if (!tr.docChanged || tr.doc.eq(state.doc)) return null;
  closeHistory(tr);
  tr.setMeta(suggestChangesKey, { skip: true });
  return { tr, linked: p.linked, rewritten: p.rewritten };
}

// The link pass: every mention of a placed figure linked to it ("Fig. 3" typed before Figure 3 was
// placed, made text at import, or pasted before its picture arrived), and nothing else changed (the
// rest stays as it is: Put in Form rewrites it). On open, when figures come or go, after a paste's
// pictures arrive (app.js). One transaction, an undo step of its own: {tr, linked}, or null
export function linkPass(state, ctx, tr = null) {
  const doc = tr ? tr.doc : state.doc;
  const out = writeOut(doc);
  const p = planBlocks(out.doc, { ...ctx, linkOnly: true, typing: false });
  if (!p.ops.length) return null;
  tr = expandRange(tr || state.tr);
  applyOps(tr, p.ops, tr.steps.length);
  if (!tr.docChanged || tr.doc.eq(doc)) return null;
  closeHistory(tr);
  tr.setMeta(suggestChangesKey, { skip: true });
  return { tr, linked: p.linked };
}

// A figure named without its number, "Fig. c, g" (a slip: the figure is the one the sentences around
// it name): [ops] linking each that targetFor(block, pos, start, end, letters) places, written as
// the journal writes panels ("Fig. 4c,g" in Nature)
const BARE = new RegExp(`${START}(${LABEL})${SP}(${TERMS})(?![\\p{L}\\p{N}])`, "gu");
export function planBare(doc, ctx, targetFor) {
  const ops = [];
  doc.descendants((block, bpos) => {
    if (block.type === N.title) return false;
    if (!block.inlineContent) return true;
    const s = blockText(block), pos = bpos + 1;
    for (const m of s.matchAll(BARE)) {
      if (/\d/.test(m[2])) continue;
      const at = m.index + m[0].length - m[2].length;
      const terms = termsOf(m[2], at);
      if (!terms.length) continue;
      const letters = new Set();
      for (const t of terms) for (let c = t.a.toLowerCase().charCodeAt(0); c <= (t.b || t.a).toLowerCase().charCodeAt(0); c++) letters.add(String.fromCharCode(c));
      const target = targetFor(block, pos, m.index, m.index + m[0].length, letters);
      if (!target) continue;
      const place = textPlace(s, m.index);
      const joins = m[2].match(new RegExp(LIST_JOIN, "gu")) || [];
      const panels = { style: "closed", terms, start: at, end: m.index + m[0].length,
        list: joins.some((j) => /,[  ]?and/.test(j)) ? "serial" : joins.some((j) => /and|&/.test(j)) ? "and" : ",", range: "–" };
      const fig = { items: [{ numEnd: at }], terms: terms.map((t) => ({ ...t })), panels, repeated: false };
      const P = { ...panelStyle(ctx, fig, place), repeat: false };
      const nodes = [N.xref.create({ target, form: "label" }, null, xrefMarks(marksAt(doc, pos + m.index), ctx))];
      for (const p of panelPieces(fig, P, at)) if (p.text) nodes.push(schema.text(p.text, textMarks(marksAt(doc, pos + p.at), ctx)));
      ops.push({ from: pos + m.index, to: pos + m.index + m[0].length, nodes });
    }
    return false;
  });
  return ops;
}

// The one reference the text just typed finishes: it ends where the typing is, and the typing
// isn't a digit (the number goes on), or a full stop in a dissertation ("2.3")
export function planTyping(state, pos, text, ctx) {
  if (!text || /^\d/.test(text) || (ctx.dotted && text === ".")) return null;
  const $real = state.doc.resolve(pos);
  if (!$real.parent.inlineContent || $real.parent.type === N.title) return null;
  // (the block's references' letters written out, as the planners read them: section 6)
  const out = writeOut(state.doc, $real.start(), $real.end());
  pos = out.map(pos, 1);
  const $pos = out.doc.resolve(pos);
  const block = $pos.parent;
  const offset = $pos.parentOffset;
  const s = blockText(block).slice(0, offset);
  // (a letter after a letter is a word going on, "Fig. 2as", "S3 Figs": nothing finished)
  if (/^\p{L}/u.test(text) && /\p{L}$/u.test(s)) return null;
  if (!/[\d.a-zA-Z)]$/.test(s)) return null;   // (a reference ends in a number, a panel letter, Fig or a bracket)
  const refs = findRefs(s, { dotted: ctx.dotted, live: (i) => block.nodeAt(i), kindOf: ctx.kindOf || kindsOf(out.doc), next: text,
    letters: ctx.letters ? (what) => ctx.letters(what) : null, placed: (num) => ctx.byNumber.has(num) });
  const r = refs.reverse().find((x) => x.end === offset || (ctx.dotted && x.end === offset - 1 && s[offset - 1] === "."));
  if (!r || r.kind === "keep") return null;
  const typing = Object.create(ctx);   // (ctx's figures, counted only if needed)
  typing.typing = true;
  const res = planRef(out.doc, s, r, $pos.start(), typing);
  if (!res || !res.ops.length) return null;
  const back = out.tr.mapping.invert();
  // (from: where it starts in the document as it is)
  const from = back.map(Math.min(...res.ops.map((o) => (o.from !== undefined ? o.from : o.at))), -1);
  return { ops: res.ops, linked: !!res.linked, start: $pos.start(), text: s, from };
}

// ---------------------------------------------------------------------------------------------
// 6. A figure's panel letters belong to its cross-reference: "Fig. 2b" is one link. The xref keeps
// them in its attribute panels exactly as printed after it ("b,c", Science's ", B and C"; AGAIN where
// the number is written again, Cell's "B–#D", PLOS's "A and #B"), and panelBold where they're bold and
// it isn't (a template that prints references in bold). Written out, the reference is what it was
// before: the cross-reference, the letters as text, a number cross-reference for each AGAIN. That's
// what's saved and exported (pandoc.js), and what the planners above read, so every journal's way,
// typing, switching and Check work as they did; the change is then taken back in (absorbRange).
// Taken in only where that's exact: the letters in one set of marks (the reference's, or its own
// plus bold), no tracked change; otherwise they stay text after it, as before.
export const AGAIN = "#";
export const PANELS_META = "panelsTaken";
const tracked = (marks) => marks.some((m) => m.type.name === "insertion" || m.type.name === "deletion");

// A cross-reference written out: [the xref without its letters, text, number xrefs…]
export function writtenOut(node) {
  if (node.type !== N.xref || !node.attrs.panels) return [node];
  const marks = node.marks, letters = node.attrs.panelBold ? M.strong.create().addToSet(marks) : marks;
  const out = [node.type.create({ ...node.attrs, panels: "", panelBold: false }, null, marks)];
  const had = new Set(node.attrs.panels.toLowerCase().match(new RegExp(LETTER, "gu")) || []);
  HAD.set(out[0], had);
  node.attrs.panels.split(AGAIN).forEach((t, k) => {
    if (k) { const again = node.type.create({ target: node.attrs.target, form: "number" }, null, marks); HAD.set(again, had); out.push(again); }
    if (t) out.push(schema.text(t, letters));
  });
  return out;
}

// The letters as they read, each number written again as `number` (its label: nodeviews.js)
export const panelsText = (node, number = "") => String(node.attrs.panels || "").split(AGAIN).join(number);

// The panel letters a reference names ("b–d,f" → b, c, d, f; "a(ii)" kept whole), from its letters
// as printed: [{a, b}] terms (panelGroup's), or [] when none
export function panelTerms(text) {
  const t = String(text || "").split(AGAIN).join("");
  if (!t) return [];
  const g = panelGroup(XREF + t, 1, { loose: true });
  return g && g.end === t.length + 1 ? g.terms : [];
}

// Every cross-reference in [from, to] written out, in tr (one step each, from the end back)
export function expandRange(tr, from = 0, to = tr.doc.content.size) {
  const spots = [];
  tr.doc.nodesBetween(Math.max(0, from), Math.min(to, tr.doc.content.size), (n, pos) => {
    if (n.type === N.xref && n.attrs.panels) spots.push([pos, n]);
    return true;
  });
  for (const [pos, n] of spots.reverse()) tr.replaceWith(pos, pos + 1, Fragment.fromArray(writtenOut(n)));
  return tr;
}

// A document written out in [from, to]: {doc, tr, map(pos, assoc)}
export function writeOut(doc, from = 0, to = doc.content.size) {
  const tr = expandRange(new Transform(doc), from, to);
  return { doc: tr.doc, tr, map: (pos, assoc = 1) => tr.mapping.map(pos, assoc) };
}

// A block with each cross-reference's letters taken into it, as the places that change:
// {edits: [{from, to, content}] (positions in the block, in order, apart), held}; held: whether letters by
// the cursor were left as text for now (panelGroup). opts: {kindOf, letters(node), caret (the cursor's
// place in the block, or null), settled}
// (each place on its own: one replacement from the first to the last would carry the cursor between
// them to the end of the last, "hopping" to the paragraph's last figure reference)
function absorbedEdits(block, { kindOf = null, letters = null, caret = null, settled = false } = {}) {
  const parts = [], was = [];   // (was: each reference written out: its place in the block, and written out)
  let flatAt = 0, at0 = null;
  block.forEach((c, off) => {
    if (caret === off) at0 = flatAt;
    else if (caret != null && caret > off && caret < off + c.nodeSize) at0 = flatAt + (caret - off);
    // (one put in or struck out by a tracked change stays as it is)
    const w = c.type === N.xref && c.attrs.panels && !tracked(c.marks) ? writtenOut(c) : [c];
    const size = w.reduce((n, x) => n + x.nodeSize, 0);
    if (w.length > 1) was.push({ from: off, to: off + 1, at: flatAt, end: flatAt + size, node: c });
    parts.push(...w);
    flatAt += size;
  });
  if (caret === block.content.size) at0 = flatAt;
  const flat = was.length ? Fragment.fromArray(parts) : block.content;
  const fb = was.length ? block.copy(flat) : block;
  const s = blockText(fb);
  if (!s.includes(XREF)) return { edits: [], held: false };
  const read = (c) => {
    const runs = [];
    for (const r of findRefs(s, { live: (i) => fb.nodeAt(i), kindOf, letters: letters ? (what) => (what.node ? letters(what.node) : null) : null, caret: c, settled })) {
      if (!r.items) continue;
      let run = null;
      for (const it of r.items) {
        const node = it.live || it.node || null;
        if (!node || node.type !== N.xref) { run = null; continue; }
        // (the same figure's number written again, with its letters: Cell's "2B–2D", one reference; not
        // over the cursor)
        if (run && it.panels && run.lettered && node.attrs.target === run.head.attrs.target && node.attrs.form === "number"
          && !(c != null && c > run.at && c < it.end)) { run.end = it.end; continue; }
        run = { at: it.start, end: it.panels ? it.panels.end : it.start + 1, head: node, lettered: !!it.panels };
        if (run.lettered) runs.push(run);
      }
    }
    return runs.sort((x, y) => x.at - y.at);
  };
  const runs = read(at0);
  const held = at0 != null && runs.map((r) => `${r.at}-${r.end}`).join() !== read(null).map((r) => `${r.at}-${r.end}`).join();
  const take = [];
  for (const run of runs) {
    const head = run.head;
    if (tracked(head.marks) || run.end <= run.at + 1) continue;
    const bolder = M.strong.isInSet(head.marks) ? null : M.strong.create().addToSet(head.marks);
    let text = "", bold = null, ok = true;
    flat.cut(run.at + 1, run.end).forEach((c) => {
      if (!ok) return;
      if (c.isText) {
        const b = Mark.sameSet(c.marks, head.marks) ? false : bolder && Mark.sameSet(c.marks, bolder) ? true : null;
        if (b === null || (bold !== null && b !== bold) || c.text.includes(AGAIN)) ok = false;
        bold = b;
        text += c.text;
      } else if (c.type === N.xref && c.attrs.target === head.attrs.target && c.attrs.form === "number" && Mark.sameSet(c.marks, head.marks)) {
        text += AGAIN;
      } else ok = false;
    });
    if (!ok || !text || text.startsWith(AGAIN) || text.endsWith(AGAIN)) continue;
    take.push({ at: run.at, end: run.end, node: head.type.create({ ...head.attrs, panels: text, panelBold: !!bold }, null, head.marks) });
  }
  // The places: each reference taken in or written out, those that touch the same letters as one
  const places = [];
  for (const p of [...take, ...was].map(({ at, end }) => ({ at, end })).sort((x, y) => x.at - y.at || x.end - y.end)) {
    const last = places[places.length - 1];
    if (last && p.at < last.end) last.end = Math.max(last.end, p.end); else places.push({ ...p });
  }
  // (a place in the text written out, as one in the block: never inside a reference written out)
  const back = (p) => { let d = 0; for (const w of was) { if (w.end <= p) d += w.end - w.at - 1; else break; } return p - d; };
  // (letters no longer the reference's, a word now, lose the bold it gave them)
  const plain = (from, to) => {
    let out = Fragment.empty, p = from;
    flat.cut(from, to).forEach((c) => {
      const w = c.isText && M.strong.isInSet(c.marks) && was.find((x) => x.node.attrs.panelBold && x.at < p + c.nodeSize && p < x.end);
      out = out.addToEnd(w ? c.mark(M.strong.removeFromSet(c.marks)) : c);
      p += c.nodeSize;
    });
    return out;
  };
  const edits = [];
  for (const p of places) {
    let content = Fragment.empty, x = p.at;
    for (const t of take) if (t.at >= p.at && t.end <= p.end) { content = content.append(plain(x, t.at)).append(Fragment.from(t.node)); x = t.end; }
    content = content.append(plain(x, p.end));
    const from = back(p.at), to = back(p.end);
    if (!block.content.cut(from, to).eq(content)) edits.push({ from, to, content });
  }
  return { edits, held };
}

// The cross-references in [from, to] (or in `ranges`, [[from, to]…]) with their letters taken in,
// in tr: only the parts of each block that change are replaced, each on its own (the cursor stays
// where it is). settled: a document being opened. Letters by tr's cursor left for now: HELD_META
export function absorbRange(tr, from = 0, to = tr.doc.content.size, ranges = null, { settled = false } = {}) {
  const blocks = [];
  const visit = (n, pos) => {
    if (n.type === N.title) return false;
    if (n.inlineContent) blocks.push(pos);
    return true;
  };
  const size = tr.doc.content.size;
  for (const [a, b] of ranges || [[from, to]]) {
    const x = Math.max(0, Math.min(a, size)), y = Math.max(x, Math.min(b, size));
    // (the blocks either end is in, and those between)
    for (const p of [x, y]) {
      const $p = tr.doc.resolve(p);
      for (let d = $p.depth; d > 0; d--) if ($p.node(d).inlineContent) { if ($p.node(d).type !== N.title) blocks.push($p.before(d)); break; }
    }
    if (y > x) tr.doc.nodesBetween(x, y, visit);
  }
  const base = tr.steps.length;
  // (the kind each figure is numbered as, and its panels, as the document stood: a supplementary one's
  // letters as its own)
  const doc0 = tr.doc, kindOf = kindsOf(doc0);
  const letters = (node) => lettersOfFigure(doc0, node.attrs.target);
  const sel = tr.selection && tr.selection.empty ? tr.selection.from : null;
  let held = false;
  // (from the end back; each block read as it is then, so a footnote's change is in its paragraph's)
  for (const pos0 of [...new Set(blocks)].sort((a, b) => b - a)) {
    const pos = tr.mapping.slice(base).map(pos0, 1);
    const n = tr.doc.nodeAt(pos);
    if (!n || !n.inlineContent || n.type === N.title) continue;
    const start = pos + 1;
    const cur = sel === null ? null : tr.selection.from;
    const res = absorbedEdits(n, { kindOf, letters, settled, caret: cur !== null && cur >= start && cur <= start + n.content.size ? cur - start : null });
    if (res.held) held = true;
    for (const e of res.edits.reverse()) tr.replace(start + e.from, start + e.to, new Slice(e.content, 0, 0));
  }
  if (held && tr.setMeta) tr.setMeta(HELD_META, true);
  return tr;
}
export const HELD_META = "panelsHeld";

// After any change (app.js, before it's applied): the blocks it touched, their letters taken in. The
// transaction says so (PANELS_META: the number of steps before), for what reads its steps
// (not into ⌘Z or ⇧⌘Z, nor someone else's change: they're in already: turns.js)
export function absorbChanged(tr) {
  if (!tr.docChanged || notOurs([tr])) return tr;
  const ranges = [];
  const n0 = tr.steps.length;
  tr.steps.forEach((step, i) => {
    const rest = tr.mapping.slice(i + 1);
    let any = false;
    tr.mapping.maps[i].forEach((_s, _e, from, to) => { any = true; ranges.push([rest.map(from, -1), rest.map(to, 1)]); });
    if (!any && step.from !== undefined) { const m = tr.mapping.slice(i); ranges.push([m.map(step.from, -1), m.map(step.to, 1)]); }
  });
  absorbRange(tr, 0, 0, ranges);
  if (tr.steps.length > n0) tr.setMeta(PANELS_META, { steps: n0 });
  return tr;
}

// A whole document's letters taken in (opening it): the document, or the same one if nothing changed
export function absorbDoc(doc) {
  const tr = absorbRange(new Transform(doc), 0, doc.content.size, null, { settled: true });
  return tr.docChanged ? tr.doc : doc;
}

// ---------------------------------------------------------------------------------------------
// 5. As you type and paste. opts: {on: () => bool, context: (doc) => ctx, notify: (res) => void}
export const figrefsKey = new PluginKey("figrefs");

// Where typing just ended: the position after a character typed into a textblock, or null
function typedEnd(tr, state) {
  // (the letters taken into a reference after the typing, section 6: the typing's step is the first)
  const own = tr.getMeta(PANELS_META) ? tr.getMeta(PANELS_META).steps : tr.steps.length;
  if (own !== 1 || !state.selection.empty) return null;
  const step = tr.steps[0], c = step.slice && step.slice.content;
  if (!(step instanceof ReplaceStep) || !c || c.childCount !== 1 || !c.firstChild.isText || step.slice.openStart || step.slice.openEnd) return null;
  const end = tr.mapping.slice(1).map(step.from + c.size, 1);
  return state.selection.from === end ? end : null;
}

// The reference typed text finished (planTyping), put in once its block is as planned: a step of
// its own. undoable: Backspace straight after puts the typing back (not after Enter or a click away)
export function finishTyped(view, p, undoable) {
  const st = view.state;
  const $r = st.doc.resolve(Math.min(p.start, st.doc.content.size));
  if ($r.start() !== p.start || !$r.parent.inlineContent) return;
  // (the block's letters written out, as planned; taken back into its references after)
  const tr = expandRange(st.tr, $r.start(), $r.end());
  const $s = tr.doc.resolve(p.start);
  if (blockText($s.parent).slice(0, p.text.length) !== p.text) return;   // (changed meanwhile)
  applyOps(tr, p.ops, tr.steps.length);
  absorbRange(tr, p.start, tr.mapping.map($r.end(), 1));
  if (!tr.docChanged || tr.doc.eq(st.doc)) return;
  closeHistory(tr);
  tr.setMeta(suggestChangesKey, { skip: true });
  tr.setMeta(figrefsKey, { undoable: undoable ? { at: tr.selection.from } : null, typed: null });
  view.dispatch(tr);
}

// The letters held back by the cursor (panelGroup) taken in, now that it's elsewhere: nothing reads
// differently, so not an undo step
function settleHeld(view, at) {
  const st = view.state;
  if ((figrefsKey.getState(st) || {}).held !== at || at > st.doc.content.size) return;
  const tr = absorbRange(st.tr, at, at);
  const again = tr.getMeta(HELD_META) && tr.selection.empty ? tr.selection.from : null;
  tr.setMeta(figrefsKey, { held: again }).setMeta("addToHistory", false).setMeta(suggestChangesKey, { skip: true });
  view.dispatch(tr);
}

export function figrefsPlugin(opts) {
  // A reference finished by Enter, or by leaving it (a click elsewhere, another window): as a space
  // typed after it would. Only where the typing just was, so moving the cursor through older text
  // changes nothing
  const leave = (view, at, after = false) => {
    if (!opts.on()) return;
    const p = planTyping(view.state, at, " ", opts.context(view.state.doc));
    if (!p) return;
    // (the cursor moved back into the reference itself, to change its number: not left yet)
    const sel = view.state.selection;
    if (!after && sel.empty && sel.from >= p.from && sel.from < at) return;
    if (after) queueMicrotask(() => finishTyped(view, p, false));
    else finishTyped(view, p, false);
  };
  return new Plugin({
    key: figrefsKey,
    state: {
      init: () => ({ undoable: null, pasted: null, typed: null, held: null }),
      apply(tr, prev, oldState, newState) {
        let { undoable, pasted, typed, held } = prev;
        // (a letter just typed after a reference, not taken into it till the cursor leaves it: panelGroup)
        if (tr.docChanged) held = theirs(tr) ? carried(held, tr) : tr.getMeta(HELD_META) && newState.selection.empty ? newState.selection.from : null;
        if (pasted && tr.docChanged) pasted = { from: tr.mapping.map(pasted.from, -1), to: tr.mapping.map(pasted.to, 1) };
        if (tr.docChanged) typed = theirs(tr) ? carried(typed, tr) : typedEnd(tr, newState);
        const meta = tr.getMeta(figrefsKey);
        if (meta) return { undoable, pasted, typed, held, ...meta };
        undoable = straightAfter(undoable, tr);   // (Backspace straight after only)
        if ((tr.getMeta("paste") || tr.getMeta("uiEvent") === "drop") && tr.docChanged) {
          pasted = { from: tr.mapping.map(oldState.selection.from, -1), to: newState.selection.to };
        }
        return { undoable, pasted, typed, held };
      },
    },
    props: {
      // The typing goes in as usual (other input rules too); then, a step of its own, the reference
      handleTextInput(view, from, to, text) {
        if (!opts.on() || from !== to) return false;
        const p = planTyping(view.state, from, text, opts.context(view.state.doc));
        if (!p) return false;
        queueMicrotask(() => finishTyped(view, p, true));
        return false;
      },
      // Enter straight after "Fig. 2": the paragraph splits as usual, then the reference is made
      // (its own undo step: ⌘Z takes it back, Backspace joins the paragraphs again as ever)
      handleKeyDown(view, event) {
        if (event.key !== "Enter" || event.isComposing || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false;
        const sel = view.state.selection;
        if (sel.empty) leave(view, sel.from, true);
        return false;
      },
      handleDOMEvents: {
        blur(view) {
          const st = figrefsKey.getState(view.state);
          if (st && st.typed != null && view.state.selection.empty && view.state.selection.from === st.typed) leave(view, st.typed);
          return false;
        },
      },
    },
    view() {
      let timer = null, seen = null;
      return {
        update(view, prevState) {
          // The cursor moved away (a click, an arrow key) from just after typed text: finish it there
          const was = prevState && figrefsKey.getState(prevState);
          if (was && was.typed != null && prevState.doc === view.state.doc && view.state.selection.from !== was.typed
            && prevState.selection.empty && prevState.selection.from === was.typed && !view.composing) {
            const at = was.typed;
            queueMicrotask(() => { if (view.state.doc === prevState.doc) leave(view, at); });
          }
          // (and from a letter held back: "(Fig. 2a, b" left there is panel b, taken into the reference)
          if (was && was.held != null && prevState.doc === view.state.doc && view.state.selection.from !== was.held && !view.composing) {
            queueMicrotask(() => settleHeld(view, was.held));
          }
          const st = figrefsKey.getState(view.state);
          if (!st.pasted || st.pasted === seen) return;
          seen = st.pasted;
          clearTimeout(timer);
          // (after the paste settles: Word's pictures, Paperpile's citations)
          timer = setTimeout(() => {
            const cur = figrefsKey.getState(view.state).pasted;
            if (!cur) return;
            const res = opts.on() ? convert(view.state, opts.context(view.state.doc), cur.from, cur.to) : null;
            const tr = res ? res.tr : view.state.tr;
            tr.setMeta(figrefsKey, { pasted: null, undoable: null });
            view.dispatch(tr);
            if (res && opts.notify) opts.notify(res);
          }, 400);
        },
        destroy() { clearTimeout(timer); },
      };
    },
  });
}

// Backspace straight after a reference was made: puts back what was typed
export function undoFigref(state, dispatch) {
  const st = figrefsKey.getState(state);
  if (!st || !st.undoable || !state.selection.empty || state.selection.from !== st.undoable.at) return false;
  return undo(state, dispatch);
}

// "7 linked to their figures, 3 rewritten as text"
export function describe(res, forms) {
  const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
  const parts = [];
  if (res.linked) parts.push(`${plural(res.linked, "figure reference")} linked to ${res.linked === 1 ? "its figure" : "their figures"}`);
  if (res.rewritten) parts.push(`${plural(res.rewritten, res.linked ? "other" : "figure reference")} now in the form “${forms.fig} 2”`);
  return parts.join("; ");
}
