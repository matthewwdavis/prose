// Abbreviations, spelled out where they're first used: type SNP everywhere, and the first use in each
// part (the abstract, the main text, each chapter of a dissertation, and each figure legend or table
// where the journal asks) reads "single-nucleotide polymorphism (SNP)", on screen and in every
// export. One used too few times to be worth it (once, PLOS's fewer than three) is printed as its long
// form alone. Moving text moves the definition: nothing is written into the text.
//
// On screen the page reads exactly as it prints: the spelled-out words are ordinary text with a faint
// tint (nothing struck through or greyed), and the Abbreviations pane (abbrevpane.js) lists each one,
// its uses and where it's spelled out, with Previous and Next.
//
// The definitions: the document's own (settings.abbreviations) and your own for every document
// (prefs.abbreviations), the document's winning: [{short, long, plural?, longPlural?}]. Typing a
// definition ("single-nucleotide polymorphism (SNP)") offers to add it ("Add as abbreviation?"); only
// a click on Add takes it in, leaving "SNP" (Backspace straight after puts back what was typed).
// Check for Submission lists abbreviations used with no definition.
// A journal's rules (prose/journals.py ABBREVIATIONS): {abstract: its own part (default), legends:
// each legend its own, min: uses for an abbreviation (default 2), exempt: needing no definition}.
// (Browser-free: the tests import it.)

import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { closeHistory, undo } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { straightAfter } from "./turns.js";
import { isBackMatter } from "./headings.js";
import { viewOf } from "./versionmarks.js";

const N = schema.nodes, M = schema.marks;
const OBJ = "￼";

// Common abbreviations no journal asks to be defined
export const STANDARD = new Set(["DNA", "RNA", "mRNA", "cDNA", "tRNA", "rRNA", "PCR", "qPCR", "ATP", "ADP", "NADH", "NADPH", "pH", "UV", "SD", "SE",
  "SEM", "CI", "ANOVA", "USA", "UK", "EU", "UN", "US", "WT", "ID", "IDs", "OK", "TV", "AM", "PM", "CO2", "O2", "N2", "H2O", "NaCl", "GPS", "PDF", "URL", "DOI",
  "HTTP", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "Fig", "Figs", "NA", "N/A", "kb", "Mb", "Gb", "bp", "nt", "aa", "ml", "mL", "mM"]);

// 1. The definitions in use: the document's over your own; plural forms worked out where not given
const pluralOf = (word) => {
  if (/(s|x|z|ch|sh)$/i.test(word)) return /locus$/i.test(word) ? word.replace(/us$/i, "i") : `${word}es`;
  if (/[^aeiou]y$/i.test(word)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
};
export function definitions(own = [], personal = []) {
  const map = new Map();
  for (const d of [...(personal || []), ...(own || [])]) {
    if (!d || !d.short || !d.long) continue;
    map.set(d.short, { short: d.short, long: d.long, plural: d.plural || `${d.short}s`, longPlural: d.longPlural || pluralOf(d.long), personal: personal.includes(d) && !own.includes(d) });
  }
  return map;
}

// 2. A block's text (one character a position; anything not plain text, or in code or a link, deleted
// or left out (leaveout.js: it doesn't print, so it isn't where an abbreviation is first used), as OBJ)
function blockText(block) {
  let s = "";
  block.forEach((child) => {
    if (child.isText) s += child.marks.some((m) => m.type === M.code || m.type === M.link || m.type.name === "deletion" || m.type.name === "leftout") ? OBJ.repeat(child.text.length) : child.text;
    else s += OBJ.repeat(child.nodeSize);
  });
  return s;
}

const escapeRe = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The uses of each abbreviation in the document, in order, each with the part it's in:
// [{def, from, to, plural, part}] (a part: "abstract", "main", "chapter:N", "legend:<pos>"). With one
// version shown, only its uses (versionmarks.js): the first of them is where it's spelled out
export function usesOf(source, defs, rules = {}, byChapter = false) {
  if (!defs.size) return [];
  const doc = viewOf(source);
  const forms = [];
  for (const d of defs.values()) { forms.push([d.plural, d, true]); forms.push([d.short, d, false]); }
  forms.sort((a, b) => b[0].length - a[0].length);   // (SNPs before SNP)
  const re = new RegExp(`(?<![\\p{L}\\p{N}_-])(${forms.map((f) => escapeRe(f[0])).join("|")})(?![\\p{L}\\p{N}_-])`, "gu");
  const byForm = new Map(forms.map((f) => [f[0], f]));
  const out = [];
  let chapter = 0, inAbstractSection = false, sectionLevel = 9;
  doc.descendants((node, pos, parent) => {
    if (node.type === N.title) return false;
    if (node.type === N.heading && parent === doc) {
      const name = node.textContent.trim().toLowerCase();
      if (node.attrs.level <= sectionLevel || inAbstractSection) {
        inAbstractSection = /^(abstract|summary)$/.test(name);
        sectionLevel = inAbstractSection ? node.attrs.level : 9;
      }
      if (byChapter && node.attrs.level === 1 && !node.attrs.unnumbered && !isBackMatter(node.textContent)) chapter++;
      return false;   // (a heading defines nothing)
    }
    if (!node.isTextblock) return !node.marks.some((m) => m.type.name === "leftout");   // (a figure left out: leaveout.js)
    if (node.type.spec.code) return false;   // (a code box isn't read)
    const $p = doc.resolve(pos + 1);
    let part = "main";
    for (let d = $p.depth; d > 0; d--) {
      const t = $p.node(d).type;
      if (t === N.abstract) part = "abstract";
      if ((t === N.figure || t === N.table_figure || t === N.data_file) && rules.legends) { part = `legend:${$p.before(d)}`; break; }
    }
    if (part === "main" && inAbstractSection && rules.abstract !== false) part = "abstract";
    if (part === "abstract" && rules.abstract === false) part = "main";
    if (part === "main" && byChapter && chapter) part = `chapter:${chapter}`;
    const s = blockText(node);
    for (const m of s.matchAll(re)) {
      const [form, d, plural] = byForm.get(m[1]);
      // (inside a definition written out by hand, "heat shock protein (HSP)": that's its definition)
      const typed = s[m.index - 1] === "(" && s[m.index + form.length] === ")" && !!longFormFor(s.slice(Math.max(0, m.index - 122), m.index - 2), d.short);
      out.push({ def: d, from: pos + 1 + m.index, to: pos + 1 + m.index + form.length, plural, part, typed });
    }
    return false;
  });
  return out;
}

// What each use reads as: {from, to, text, kind: "first" (long form, then the abbreviation in
// brackets), "long" (too few uses: the long form alone), def}; the other uses read as they're written
export function expansions(doc, defs, rules = {}, byChapter = false) {
  const uses = usesOf(doc, defs, rules, byChapter);
  const min = rules.min || 2;
  const groups = new Map();
  for (const u of uses) {
    const k = `${u.part}|${u.def.short}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(u);
  }
  const out = [];
  for (const list of groups.values()) {
    const first = list[0];
    const d = first.def;
    if (first.typed) continue;   // (defined by hand where it's first used: left as written)
    // (too few uses, or the abstract of a journal that wants none there: the long form each time)
    if (list.length < min || (first.part === "abstract" && rules.abstract === "none")) {
      for (const u of list) out.push({ from: u.from, to: u.to, text: u.plural ? d.longPlural : d.long, kind: "long", def: d });
    } else {
      out.push({ from: first.from, to: first.to, text: first.plural ? `${d.longPlural} (${d.plural})` : `${d.long} (${d.short})`, kind: "first", def: d });
    }
  }
  return out.sort((a, b) => a.from - b.from);
}

// The abbreviations used but not defined (capitals, at least two letters; the common ones left out)
export function undefinedAbbreviations(doc, defs, exempt = []) {
  const skip = new Set([...STANDARD, ...exempt]);
  const found = new Map();
  doc.descendants((node, pos) => {
    if (node.type === N.title) return false;
    if (!node.isTextblock) return true;
    if (node.type.spec.code) return false;   // (a code box isn't read)
    const s = blockText(node);
    for (const m of s.matchAll(/(?<![\p{L}\p{N}_-])([A-Z][A-Z0-9]*[A-Z][A-Z0-9]*)(s?)(?![\p{L}\p{N}_-])/gu)) {
      const t = m[1];
      if (t.length < 2 || t.length > 8 || skip.has(t) || defs.has(t) || /^[IVXLC]+$/.test(t) || /\d{3,}/.test(t)) continue;
      if (!found.has(t)) found.set(t, { short: t, pos: pos + 1 + m.index, count: 0 });
      found.get(t).count++;
    }
    return false;
  });
  return [...found.values()].filter((x) => x.count >= 1);
}

// 3. A definition in the text: "single-nucleotide polymorphism (SNP)" (the long form found as the
// shortest run of words before the brackets whose letters spell the abbreviation: Schwartz and
// Hearst's way). {from, to, short, long, plural}, ending at `end` (just after the bracket) if given
export function longFormFor(words, short) {
  // (right to left: each of the abbreviation's letters found in the long form, the first at a word's start)
  const s = short.toLowerCase().replace(/[^a-z0-9]/g, ""), l = words.toLowerCase();
  if (!s) return null;
  let si = s.length - 1, li = l.length - 1;
  while (si >= 0) {
    const c = s[si];
    while (li >= 0 && (l[li] !== c || (si === 0 && li > 0 && /[a-z0-9]/.test(l[li - 1])))) li--;
    if (li < 0) return null;
    si--; li--;
  }
  const start = l.lastIndexOf(" ", li + 1) + 1;
  const long = words.slice(start).trim();
  const nWords = long.split(/[\s-]+/).length;
  return nWords <= Math.min(s.length + 5, s.length * 2) ? long : null;
}

export function definitionsIn(text, { end = null } = {}) {
  const out = [];
  const re = /([\p{L}][\p{L}\p{N}' -]{2,120}?)\s\(([A-Z][A-Za-z0-9-]{1,9}?)(s?)\)/gu;
  for (const m of text.matchAll(re)) {
    const mEnd = m.index + m[0].length;
    if (end !== null && mEnd !== end) continue;
    const short = m[2], plural = !!m[3];
    if (!/[A-Z].*[A-Z]|[A-Z][a-z]*[A-Z]|^[A-Z]{2,}/.test(short) && short.length < 2) continue;
    const long = longFormFor(m[1], short);
    if (!long || long.length <= short.length) continue;
    const from = m.index + m[1].length - long.length;
    out.push({ from, to: mEnd, short, long: plural ? long.replace(/s$/, "") : long, plural });
  }
  return out;
}

// 4. In the editor: the page as it prints. A first use reads "single-nucleotide polymorphism (SNP)",
// the added words ordinary text with a faint tint; one used too few times reads its long form alone
// (the abbreviation typed there isn't shown). Redrawn when the text, the definitions or the journal
// change (a transaction with this plugin's meta).
export const abbrevKey = new PluginKey("abbreviations");

const PART_WORDS = { abstract: "the abstract", main: "the main text" };
export const partName = (part) => PART_WORDS[part] || (part.startsWith("chapter:") ? `chapter ${part.slice(8)}` : part.startsWith("legend:") ? "its legend" : part);

function decorationsFor(doc, opts) {
  const defs = opts.definitions();
  if (!defs.size || !opts.on()) return DecorationSet.empty;
  const decos = [];
  const usesBy = new Map();
  for (const e of expansions(doc, defs, opts.rules(), opts.byChapter())) {
    const d = e.def;
    if (e.kind === "first") {
      const long = e.text.slice(0, e.text.length - (e.to - e.from) - 3);   // ("long form (" … ")")
      const title = `${d.short} spelled out: its first use here. References ▸ Abbreviations lists every use`;
      decos.push(Decoration.widget(e.from, () => span(`${long} (`, "abbr-shown", title), { side: -1, ignoreSelection: true, key: `a${e.from}${long}` }));
      decos.push(Decoration.inline(e.from, e.to, { class: "abbr-shown", title }));
      decos.push(Decoration.widget(e.to, () => span(")", "abbr-shown", title), { side: 1, ignoreSelection: true, key: `b${e.to}` }));
    } else {
      const n = usesBy.get(d.short) ?? usesOf(doc, new Map([[d.short, d]]), opts.rules(), opts.byChapter()).length;
      usesBy.set(d.short, n);
      const title = `${d.short} is used ${n === 1 ? "once" : `${n} times`}, too few to abbreviate, so it prints as “${e.text}”. References ▸ Abbreviations lists it`;
      decos.push(Decoration.widget(e.from, () => span(e.text, "abbr-shown", title), { side: -1, ignoreSelection: true, key: `c${e.from}${e.text}` }));
      decos.push(Decoration.inline(e.from, e.to, { class: "abbr-hidden" }));
    }
  }
  return DecorationSet.create(doc, decos);
}
function span(text, cls, title = "") {
  if (typeof document === "undefined") return null;
  const el = document.createElement("span");
  el.className = cls;
  el.textContent = text;
  if (title) el.title = title;
  el.contentEditable = "false";
  return el;
}

// Each abbreviation, for the pane: its uses in order, and in each part where it's spelled out
// ("first": prose spells it out there; "long": too few uses, its long form each time; "typed": you
// wrote the definition out there yourself): [{def, uses: [{from, to, part}], parts: [{part, from, to, kind}]}]
export function abbreviationReport(doc, defs, rules = {}, byChapter = false) {
  const uses = usesOf(doc, defs, rules, byChapter);
  const exp = expansions(doc, defs, rules, byChapter);
  const out = new Map([...defs.values()].map((d) => [d.short, { def: d, uses: [], parts: [] }]));
  for (const u of uses) out.get(u.def.short).uses.push({ from: u.from, to: u.to, part: u.part, typed: u.typed });
  for (const r of out.values()) {
    const seen = new Set();
    for (const u of r.uses) {
      if (seen.has(u.part)) continue;
      seen.add(u.part);
      const e = exp.find((x) => x.from === u.from);
      r.parts.push({ part: u.part, from: u.from, to: u.to, kind: u.typed ? "typed" : e ? e.kind : "typed" });
    }
  }
  return [...out.values()].sort((a, b) => a.def.short.localeCompare(b.def.short, "en", { sensitivity: "base" }));
}

// Definitions typed out in the text, not taken in yet (the pane offers to add them):
// [{short, long, from, to}] in document positions; existing(short): its long form now, or null
export function typedDefinitions(doc, existing = () => null) {
  const out = [];
  doc.descendants((node, pos) => {
    if (node.type === N.title) return false;
    if (!node.isTextblock) return true;
    if (node.type.spec.code) return false;
    for (const f of definitionsIn(blockText(node))) {
      const e = existing(f.short);
      if (e && e.toLowerCase() === f.long.toLowerCase()) continue;   // (defined the same: left as written)
      if (!e && !out.some((d) => d.short === f.short)) out.push({ short: f.short, long: f.long, from: pos + 1 + f.from, to: pos + 1 + f.to });
    }
    return false;
  });
  return out;
}

export function abbrevPlugin(opts) {
  return new Plugin({
    key: abbrevKey,
    state: {
      init: (_, state) => ({ decos: decorationsFor(state.doc, opts), undoable: null }),
      apply(tr, prev, oldState, newState) {
        const meta = tr.getMeta(abbrevKey);
        const undoable = meta && "undoable" in meta ? meta.undoable : straightAfter(prev.undoable, tr);
        const decos = tr.docChanged || (meta && meta.redraw) ? decorationsFor(newState.doc, opts) : prev.decos;
        return { decos, undoable };
      },
    },
    props: {
      decorations: (state) => abbrevKey.getState(state).decos,
      // Typing a definition, "single-nucleotide polymorphism (SNP)": offered (opts.offer shows "Add as
      // abbreviation?"); nothing changes until Add is clicked (takeInTyped)
      handleTextInput(view, from, to, text) {
        if (text !== ")" || !opts.on() || !opts.offer) return false;
        queueMicrotask(() => {
          const st = view.state;
          const at = st.selection.from;
          const $a = st.doc.resolve(at);
          if (!$a.parent.inlineContent || $a.parent.type === N.title) return;
          const s = blockText($a.parent);
          const found = definitionsIn(s.slice(0, at - $a.start()), { end: at - $a.start() });
          if (!found.length) return;
          const f = found[found.length - 1];
          const have = opts.definitions().get(f.short);
          if (have && have.long.toLowerCase() !== f.long.toLowerCase()) return;   // (defined another way: left as typed)
          const start = $a.start();
          opts.offer({ short: f.short, long: f.long, plural: f.plural, from: start + f.from, to: start + f.to, known: !!have });
        });
        return false;
      },
    },
  });
}

// "Add" clicked: the typed definition made the abbreviation alone, a step of its own (Backspace
// straight after puts back what was typed, and the definition it added goes with it). def: as
// offered; undefine(): takes the definition out again (when Add added it). Returns false if the text
// has changed since.
export function takeInTyped(view, def, undefine = null) {
  const st = view.state;
  if (def.to > st.doc.content.size) return false;
  const typed = st.doc.textBetween(def.from, def.to);
  if (!typed.startsWith(def.long.slice(0, 3)) || !typed.endsWith(`(${def.short}${def.plural ? "s" : ""})`)) return false;
  const shortText = def.plural ? `${def.short}s` : def.short;
  const tr = st.tr.replaceWith(def.from, def.to, schema.text(shortText, st.doc.resolve(def.from).marks()));
  closeHistory(tr);
  tr.setMeta(suggestChangesKey, { skip: true });
  const end = tr.mapping.map(def.to);
  tr.setMeta(abbrevKey, { undoable: { at: end, short: def.short, undefine }, redraw: true });
  view.dispatch(tr);
  return true;
}

// Backspace straight after a typed definition was taken in: puts back what was typed
export function undoAbbrev(state, dispatch) {
  const st = abbrevKey.getState(state);
  if (!st || !st.undoable || !state.selection.empty || state.selection.from !== st.undoable.at) return false;
  const done = undo(state, dispatch);
  // (the definition that typing added goes with it: what was typed stays as typed)
  if (done && dispatch && st.undoable.undefine) st.undoable.undefine();
  return done;
}

// Definitions typed out in the text already (an imported or pasted document): each taken in, the
// text left with the abbreviation alone (one already defined another way left as typed);
// existing(short): its long form now, or null. {tr, defined: [{short, long}]} or null
export function takeInDefinitions(state, existing = () => null) {
  const tr = state.tr;
  const defined = [];
  state.doc.descendants((node, pos) => {
    if (node.type === N.title) return false;
    if (!node.isTextblock) return true;
    if (node.type.spec.code) return false;   // (a code box isn't read)
    const s = blockText(node);
    const found = definitionsIn(s).filter((f) => { const e = existing(f.short); return !e || e.toLowerCase() === f.long.toLowerCase(); });
    for (const f of found) if (!defined.some((d) => d.short === f.short)) defined.push({ short: f.short, long: f.long });
    for (const f of [...found].reverse()) {
      const from = tr.mapping.map(pos + 1 + f.from), to = tr.mapping.map(pos + 1 + f.to);
      tr.replaceWith(from, to, schema.text(f.plural ? `${f.short}s` : f.short, tr.doc.resolve(from).marks()));
    }
    return false;
  });
  if (!tr.docChanged) return null;
  tr.setMeta(suggestChangesKey, { skip: true });
  return { tr, defined };
}

// The list of abbreviations (a dissertation's front matter, Insert ▸ List of Abbreviations): the
// ones used, alphabetically: [[short, long]]
export function abbreviationList(doc, defs) {
  const used = new Set(usesOf(doc, defs).map((u) => u.def.short));
  return [...defs.values()].filter((d) => used.has(d.short)).sort((a, b) => a.short.localeCompare(b.short, "en", { sensitivity: "base" })).map((d) => [d.short, d.long]);
}

// The expansions by the block they're in (pandoc.js's opts.abbrevAt): Map(block -> [{off, len, text}])
export function expansionMap(doc, list) {
  const map = new Map();
  if (!list.length) return map;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.spec.code) return false;   // (a code box isn't read)
    const a = pos + 1, b = a + node.content.size;
    const here = list.filter((e) => e.from >= a && e.to <= b).map((e) => ({ off: e.from - a, len: e.to - e.from, text: e.text }));
    if (here.length) map.set(node, here);
    return false;
  });
  return map;
}
