// Grammar and style, the parts that don't need the window (grammar.js has the rest): a paragraph's
// text for the checkers and where each character is, issue kinds, an ignored issue's key, and the
// plugin that underlines the issues and keeps the underlines in place as the text changes.
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { InputRule } from "prosemirror-inputrules";
import { schema } from "./schema.js";

const N = schema.nodes;
export const grammarKey = new PluginKey("grammar");
export const DIALECTS = [["American", "English (US)", "en-US"], ["British", "English (UK)", "en-GB"], ["Canadian", "English (Canada)", "en-CA"],
  ["Australian", "English (Australia)", "en-AU"]];
// (Harper's spelling is off where the Mac's checks: grammar.js; its "split words" rule is off too, as it
// takes scientific compounds for two words: "rootstocks" as "root stocks")
// (sciParts: the scientific dictionary's parts that are on, prose/scidict.py: 1 life sciences and
// medicine, 2 species and genes, 3 chemistry and units, 4 your own words)
export const DEFAULTS = { live: true, dialect: "American", harperOff: ["SpellCheck", "SplitWords"], harperOn: [], ltOffRules: [], ltOffCategories: [], ltSpelling: false, words: [], exchanges: [],
  sciParts: [1, 2, 3, 4] };
export const SCI_PARTS = [[1, "Life sciences and medicine", "MeSH and the Gene Ontology: aneuploidy, kinetochore, chromothripsis"],
  [2, "Species and genes", "NCBI Taxonomy: genera as written (Helianthus), an epithet after its genus (H. annuus)"],
  [3, "Chemistry and units", "ChEBI's names, and every SI prefix with every unit (µmol, kDa, nanomolar)"],
  [4, "Your own words", "Terms that recur in your documents and your library's titles and abstracts"]];
// LanguageTool's spelling checker, off unless asked for (the Mac's spelling underlines already). Not its
// whole "Possible Typo" category: its n-gram rules for confused words (affect/effect) are there too
export const LT_SPELLING_RULES = ["MORFOLOGIK_RULE_EN_US", "MORFOLOGIK_RULE_EN_GB", "MORFOLOGIK_RULE_EN_CA", "MORFOLOGIK_RULE_EN_AU",
  "MORFOLOGIK_RULE_EN_NZ", "MORFOLOGIK_RULE_EN_ZA"];
// LanguageTool's rule categories (Rules…); ones met in a check that aren't here are added as they come
export const LT_CATEGORIES = [["GRAMMAR", "Grammar"], ["PUNCTUATION", "Punctuation"], ["CASING", "Capitalisation"], ["CONFUSED_WORDS", "Commonly confused words"],
  ["COLLOCATIONS", "Collocations"], ["REDUNDANCY", "Redundant phrases"], ["STYLE", "Style"], ["REPETITIONS_STYLE", "Repeated words (style)"],
  ["PLAIN_ENGLISH", "Plain English"], ["TYPOGRAPHY", "Typography"], ["SEMANTICS", "Semantics"], ["COMPOUNDING", "Compound words"],
  ["NONSTANDARD_PHRASES", "Non-standard phrases"], ["MISC", "Miscellaneous"], ["TYPOS", "Possible typos and confused words (affect/effect, from the n-gram data)"]];

// A paragraph's text for the checkers, and where each character is: starts[i] / ends[i] the document
// positions character i begins and ends at (a stand-in's characters all at its node), stand[i] whether
// it's a stand-in's
export function blockText(node, start) {
  let text = "";
  const starts = [], ends = [], stand = [];
  node.forEach((child, offset) => {
    const pos = start + offset;
    // (inline code: read as one stand-in, so neither checker reads it)
    if (child.isText && child.marks.some((m) => m.type === schema.marks.code)) {
      starts.push(pos); ends.push(pos + child.nodeSize); stand.push(true);
      text += "x";
      return;
    }
    if (child.isText) {
      for (let i = 0; i < child.text.length; i++) { starts.push(pos + i); ends.push(pos + i + 1); stand.push(false); }
      text += child.text;
      return;
    }
    // (a number or field linked to a file or the manuscript: its words, as they read)
    // (a citation in the sentence reads as a name; year only as a year: citeforms.js)
    const standIn = child.type === N.citation ? ({ intext: "Smith", author: "Smith", year: "(2020)" }[child.attrs.form] || "[1]") : child.type === N.xref ? "Fig. 1" : child.type === N.math_inline ? "x"
      : child.type === N.hard_break ? " " : child.type === N.value ? (child.attrs.text || "1") : child.type === N.tnote_ref ? ""
      : child.type === N.term ? child.textContent : "";   // (a defined term's use: its text, terms.js)
    for (let i = 0; i < standIn.length; i++) { starts.push(pos); ends.push(pos + child.nodeSize); stand.push(true); }
    text += standIn;
  });
  return { text, starts, ends, stand };
}

export function textblocks(doc) {
  const out = [];
  doc.descendants((n, pos) => {
    if (n.isTextblock) { if (n.content.size && !n.type.spec.code) out.push({ node: n, pos: pos + 1 }); return false; }
    return true;
  });
  return out;
}

// What kind of issue: "spelling", "style" or "grammar" (its underline and its place in the pane)
export function harperCategory(kind) {
  if (/^(Spelling|Typo)$/i.test(kind)) return "spelling";
  if (/^(Style|Readability|Enhancement|Redundancy|WordChoice|Repetition|Regionalism|Nonstandard)$/i.test(kind)) return "style";
  return "grammar";
}
export function ltCategory(issueType, category, rule = "") {
  // (only its spelling checker: LanguageTool calls "a" for "an", and confused words, misspellings too)
  if (/^(MORFOLOGIK|HUNSPELL)/.test(rule)) return "spelling";
  if (/^(style|locale-violation|register)$/.test(issueType) || /STYLE|REDUNDANCY|PLAIN_ENGLISH|REPETITIONS/.test(category || "")) return "style";
  return "grammar";
}

// The Mac's spelling (grammar.js asks prose/app/macspell.py for each paragraph not checked yet): a
// paragraph's misspelled words, [[start, end], ...], as issues. Suggestions come when they're shown
// (the pane, the right-click menu): asking the Mac for guesses for every word at once would be slow.
export const MAC_SPELLING = "Spelling";
export function macIssues(text, ranges) {
  return (ranges || []).filter(([a, b]) => b > a && b <= text.length).map(([start, end]) => ({
    source: MAC_SPELLING, rule: "MacSpelling", ruleName: "the Mac's dictionary", kind: "Spelling", category: "spelling", mac: true,
    message: "Not in the dictionary", problem: text.slice(start, end), start, end, suggestions: [] }));
}

// The words prose knows, which no spelling checker flags: species and gene names (the italics lists:
// a binomial's genus and its epithet), the abbreviations you've defined, words you've added, and the
// scientific dictionary's (sci: "previous word\u0001word" -> whether it has it, as prose/scidict.py
// answered: an epithet counts only after its genus). A lowercase entry matches in any case
// ("aneuploidy", "Aneuploidy"); one with capitals only as written (Pistacia, DNase).
export class KnownWords {
  constructor(words = [], sci = null) {
    this.exact = new Set();
    this.lower = new Set();
    for (const w of words) this.add(w);
    this.sci = sci;
  }
  add(w) {
    if (!w) return;
    this.exact.add(w);
    if (w === w.toLowerCase()) this.lower.add(w);
  }
  has(word, prev = "") {
    if (this.exact.has(word) || this.lower.has(word.toLowerCase())) return true;
    return !!this.sci && this.sci.get(sciKey(prev, word)) === true;
  }
  get size() { return this.exact.size; }
}
export const sciKey = (prev, word) => `${prev || ""}\u0001${word}`;

export function knownWords({ lists = null, abbreviations = [], words = [], sci = null } = {}) {
  const known = new KnownWords(words, sci);
  if (lists) {
    for (const set of [lists.genera, lists.knownGenera, lists.genes]) for (const w of set || []) known.add(w);
    for (const b of lists.binomials || []) { const epithet = b.split(" ")[1]; if (epithet) known.add(epithet); }
  }
  for (const a of abbreviations) known.add(a);
  return known;
}

// The word before a word, as the scientific dictionary reads it: the space-separated word before the
// one it's part of ("Capsella bursa-pastoris": "Capsella" for "pastoris"), less its punctuation but a
// genus's full stop ("P. vera")
export function prevWord(text, start) {
  let i = start;
  while (i > 0 && !/\s/.test(text[i - 1])) i--;   // (the start of the word's own run: bursa-pastoris)
  const before = text.slice(0, i).trimEnd();
  const m = /(\S+)$/.exec(before);
  if (!m) return "";
  const w = m[1].replace(/^[^\p{L}]+/u, "");
  return /^\p{Lu}\.$/u.test(w) ? w : w.replace(/[^\p{L}\p{N}]+$/u, "");
}

// A spelling issue left alone, as Word leaves them by default: a word prose knows, one in capitals (an
// acronym: GATK, SNP), one with a digit (SFL-1), or one inside a web or email address
const ADDRESS_RE = /\b(?:https?:\/\/|www\.)\S+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
export function spellingSkip(text, start, end, known) {
  const word = text.slice(start, end);
  const prev = known.sci ? prevWord(text, start) : "";
  if (known.has(word, prev) || known.has(word.replace(/['’]s$/, ""), prev)) return true;
  if (/\d/.test(word)) return true;
  if (word.length > 1 && word === word.toUpperCase() && /\p{Lu}/u.test(word)) return true;
  for (const m of text.matchAll(ADDRESS_RE)) if (start >= m.index && end <= m.index + m[0].length) return true;
  return false;
}

// An issue the person ignored: by its rule, the words and the paragraph they're in
export const ignoreKey = (issue, text) => `${issue.source}:${issue.rule}:${issue.problem}:${text.length}:${hash(text)}`;
function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }

// The issues (with from/to in the document) as decorations, kept in place as the text changes
export function grammarPlugin() {
  return new Plugin({
    key: grammarKey,
    state: {
      init: () => ({ issues: [], decos: DecorationSet.empty }),
      apply(tr, value, _old, state) {
        const meta = tr.getMeta(grammarKey);
        if (meta) {
          const decos = meta.issues.filter((i) => i.to > i.from).map((i) => Decoration.inline(i.from, i.to,
            { class: `gr gr-${i.category}`, "data-gi": String(i.id) }, { gi: i.id }));
          return { issues: meta.issues, decos: DecorationSet.create(state.doc, decos) };
        }
        if (!tr.docChanged) return value;
        const issues = value.issues.map((i) => ({ ...i, from: tr.mapping.map(i.from, 1), to: tr.mapping.map(i.to, -1) })).filter((i) => i.to > i.from);
        return { issues, decos: value.decos.map(tr.mapping, tr.doc) };
      },
    },
    props: { decorations: (state) => grammarKey.getState(state).decos },
  });
}

// Spelling exchanges (Grammar & Spelling ▸ Spelling Exchanges…): your own replacements, SFL1 → SFL-1,
// from your list for every document and the document's own (its entry winning). Whole words, any case:
// "sfl1" becomes "SFL-1"; "SFL10" and "SFL1a" are left alone.
export function exchangeList(mine = [], own = []) {
  const byWord = new Map();
  for (const e of [...mine, ...own]) {
    const from = String(e.from || "").trim(), to = String(e.to ?? "");
    if (from && from !== to) byWord.set(from.toLowerCase(), { from, to });
  }
  return [...byWord.values()].sort((a, b) => b.from.length - a.from.length);   // (longest first)
}

const WORDCHAR = /[\p{L}\p{N}]/u;

// Where a text has them: [{start, end, entry}], not inside its own replacement (an entry "AI" →
// "AI (artificial intelligence)" isn't found again in what replaced it)
export function exchangeMatches(text, list) {
  const out = [], lower = text.toLowerCase(), taken = [];
  for (const entry of list) {
    const w = entry.from.toLowerCase(), to = entry.to.toLowerCase();
    const inTo = [];
    if (to) for (let k = lower.indexOf(to); k >= 0; k = lower.indexOf(to, k + 1)) inTo.push([k, k + to.length]);
    for (let i = lower.indexOf(w); i >= 0; i = lower.indexOf(w, i + 1)) {
      const end = i + w.length;
      if ((i > 0 && WORDCHAR.test(text[i - 1])) || (end < text.length && WORDCHAR.test(text[end]))) continue;
      if (text.slice(i, end) === entry.to) continue;
      if (inTo.some(([a, b]) => a <= i && end <= b)) continue;
      if (taken.some(([a, b]) => i < b && end > a)) continue;   // (a longer entry has these words)
      taken.push([i, end]);
      out.push({ start: i, end, entry });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

// As you type: the word just finished (by a space or punctuation) exchanged; Backspace straight after
// puts back what you typed (it's an input rule)
export function exchangeRule(getList) {
  return new InputRule(/([\s\S]{1,120})([\s.,;:!?)\]])$/u, (state, match, start, end) => {
    const list = getList();
    if (!list.length || state.doc.resolve(start).marks().some((m) => m.type.name === "code")) return null;
    const before = match[1];
    for (const e of list) {
      const n = e.from.length;
      if (before.length < n || before.slice(-n).toLowerCase() !== e.from.toLowerCase() || before.slice(-n) === e.to) continue;
      if (before.length > n && WORDCHAR.test(before[before.length - n - 1])) continue;
      return state.tr.insertText(e.to + match[2], start + before.length - n, end);
    }
    return null;
  });
}
