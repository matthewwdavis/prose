// Word counts against the journal's limits (Review ▸ Word Count, or the word count in the status
// bar): the title, abstract, short summary, main text, Methods, each figure legend, display items,
// references and keywords, each beside its limit. The limits are the journal's own
// (its journal file's "limits"; ≈ where only search excerpts of its page could be read), or the document's
// own where they've been changed here. Each journal counts its main text its own way: whether the
// abstract, Methods and figure legends count is part of its data. Text a tracked change deleted
// isn't counted. Citations count as Review ▸ Word Count's switch says (countParts' how): without
// (prose's citations count as nothing, and citations typed as text, from a Word or Google Docs
// file, are left out too), or with (each counted as the words it shows: "(Smith et al., 2020)"
// four, "[1–3]" one).
//
// Characters (22 Nov 2026: Matthew asked for both kinds, as Word's Word Count gives them): with
// spaces (the status bar's) and without, for every part, counted from the same text as its words:
// what prints, spaces in a row once, a paragraph's end not a character, and a citation left out
// takes the space before it with it ("leaves (Smith, 2020)." is "leaves."). A line break is a
// space, an equation the characters it shows, a linked value its number: the same as a title's
// count (countTitle), so a selection, a part and the title's badge always agree.
//
// 26 Nov 2026 (Matthew: the main text over-counted in a bioRxiv draft): words are
// what Word counts, the runs between spaces with a letter or a number in them ("25°C", "A–Ci",
// "m⁻²", "1b–x", "US$100" one word each, where they used to be two); a figure or table reference
// counts as what it prints ("Fig. 1a,b": two words, where it used to be none); and Methods count in
// the main text only where the journal's rules say so, or the document's own switch in Word Count
// (app.js countRules): a journal that doesn't say leaves them out.

import { isBackMatter } from "./headings.js";
import { sectionMarks } from "./structure.js";
import { computeNumbers, numberingStyle, xrefLabel, headingPart } from "./numbering.js";
import { allLeftOut, leftOut } from "./leaveout.js";
import { viewOf } from "./versionmarks.js";

// What isn't counted: text a tracked change deleted, and what's left out (Format ▸ Leave Out:
// leaveout.js), a paragraph all left out included
const uncounted = (n) => !!n.marks && (n.marks.some((m) => m.type.name === "deletion" || m.type.name === "leftout") || (n.isTextblock && allLeftOut(n)));

const METHODS = /^(materials and methods|materials & methods|methods and materials|methods|online methods|experimental procedures|star\s*methods)$/i;
const SUMMARY = /^(significance|significance statement|author summary|article summary|short summary|plain language summary|lay summary|etoc|etoc blurb|in brief)$/i;
const ABSTRACT = /^(abstract|summary)$/i;

export const PARTS = [
  // [key, label, limit key in the journal's data, what's counted]
  ["title", "Title", "title_chars", "characters"],
  ["title_words", "Title", "title_words", "words"],
  ["abstract", "Abstract", "abstract_words", "words"],
  ["summary", "Short summary", "summary_words", "words"],
  ["main", "Main text", "main_text_words", "words"],
  ["methods", "Methods", "methods_words", "words"],
  ["legend", "Longest figure legend", "legend_words", "words"],
  ["display", "Figures and tables", "display_items", "items"],
  ["figures", "Figures", "figures", "items"],
  ["tables", "Tables", "tables", "items"],
  ["references", "References cited", "references", "items"],
  ["keywords", "Keywords", "keywords", "items"],
];

// Words as Word counts them: the runs of text between spaces that have a letter or a number in them
// (a dash or a symbol on its own isn't one)
const WORD = /[\p{L}\p{N}]/u;
const words = (text) => String(text || "").split(/\s+/).filter((w) => WORD.test(w)).length;
export const countWords = words;

// Citations typed as text, which the count without citations leaves out: "(Smith et al., 2020;
// Lee and Kim 2019a)", "(e.g. WHO 2020)", "[1]", "[1, 3–5]", and the year of "Smith et al. (2020)"
// (the names in a sentence are its words). (Built as strings: no lookbehind, which older WebKit lacks.)
const NAME = "(?:(?:van|von|de|da|del|der|di|le|la|du)\\s+)?\\p{Lu}[\\p{L}'’-]+";
const YEAR = "(?:19|20)\\d{2}[a-z]?(?:,\\s?[a-z](?![\\p{L}]))*";
const GROUP = `(?:(?:e\\.g\\.|i\\.e\\.|see|cf\\.),?\\s+)?${NAME}(?:\\s+(?:et\\s+al\\.?|(?:and|&)\\s+${NAME}))?,?\\s+${YEAR}(?:\\s*,\\s*${YEAR})*`;
const AUTHOR_YEAR = new RegExp(`\\(\\s*${GROUP}(?:\\s*;\\s*${GROUP})*\\s*\\)`, "gu");
const NUMERIC = /\[\s*\d+(?:\s*[-–—,]\s*\d+)*\s*\]/gu;
const NARRATIVE = new RegExp(`(et\\s+al\\.?|${NAME})(\\s*)\\(\\s*${YEAR}(?:\\s*[,;]\\s*${YEAR})*\\s*\\)`, "gu");

export function withoutTypedCitations(text, gap = " ") {
  return text.replace(AUTHOR_YEAR, gap).replace(NUMERIC, gap).replace(NARRATIVE, "$1$2");
}

// A title's (or heading's, or short title's) words and characters, the way journals count them:
// characters including spaces (Nature's "75 characters including spaces", Cell's, Science's; no
// journal in prose counts without them), words as Word Count counts them. What it looks like doesn't
// change it (italics, sub- and superscripts: "CO₂" typed with a subscript 2 is 3 characters);
// citations, footnote marks and text a tracked change deleted aren't counted, nor citations typed as
// text; spaces in a row count once (they print as one). {words, chars}
const GONE = "\u0000";   // (where a citation or footnote mark was taken out)
export function countTitleText(text) {
  let t = withoutTypedCitations(String(text || "").normalize("NFC"), GONE);
  t = t.replace(/[ \t\u00a0]*\u0000+(?=[.,;:!?)\]]|$)/g, "").replace(/\u0000/g, "").replace(/\s+/g, " ").trim();
  return { words: words(t), chars: [...t].length, nospaces: [...t.replace(/ /g, "")].length };
}

// The characters in a stretch of text (one paragraph's): {spaces, nospaces}. Citations taken out
// are GONE marks (with the space before one going too, before punctuation or the end), as in a title
export function charsOf(text) {
  const t = String(text || "").normalize("NFC").replace(/[ \t\u00a0]*\u0000+(?=[.,;:!?)\]]|$)/g, "").replace(/\u0000/g, "").replace(/\s+/g, " ").trim();
  return { spaces: [...t].length, nospaces: [...t.replace(/ /g, "")].length };
}
const NO_CHARS = () => ({ spaces: 0, nospaces: 0 });
const plus = (a, b) => { a.spaces += b.spaces; a.nospaces += b.nospaces; return a; };

// The text of a title or heading node as countTitleText reads it: citations and footnote marks
// taken out (GONE), a line break a space, an equation as the characters it shows ("CO_2": 3)
export function titleText(node) {
  let out = "";
  node.descendants((d) => {
    if (uncounted(d)) return false;
    const t = d.type.name;
    if (t === "citation" || t === "footnote" || t === "tnote_ref" || t === "legend_prompt") { out += GONE; return false; }
    if (d.isText) out += d.text;
    else if (t === "hard_break") out += " ";
    else if (t === "math_inline") out += mathShown(d.attrs.tex || "");
    else if (t === "xref") out += xrefShown(d, null);
    else if (d.isLeaf && d.type.spec.leafText) out += d.type.spec.leafText(d);
    return true;
  });
  return out;
}
export const countTitle = (node) => countTitleText(titleText(node));

// The characters an equation shows, roughly: a font command (\mathrm{…}) nothing, any other command
// (\alpha) one, braces, ^ and _ nothing
function mathShown(tex) {
  return tex.replace(/\\(?:math[a-z]*|text[a-z]*|operatorname|left|right|[,;:! ])/g, "").replace(/\\[A-Za-z]+/g, "x").replace(/[{}^_\\\s]/g, "");
}

// What a figure, table, equation or section reference prints ("Fig. 2b", "Table 1", "Section 2.3"):
// its label and its panel letters, numbered as the document numbers them (nums: computeNumbers');
// without the numbers, 1 stands in for each (the same words, near enough the same characters). A
// label spelled out at a sentence's start ("Figure 2") is counted as the short one: the same words.
const NO_NUMS = () => ({ fig: new Map(), tbl: new Map(), eq: new Map(), cite: new Map(), note: new Map(), sec: new Map(),
  sfig: new Map(), stbl: new Map(), seq: new Map(), sdata: new Map(), efig: new Map(), etbl: new Map(), snote: new Map() });
function xrefShown(n, nums) {
  const { target, form, panels } = n.attrs;
  try {
    const at = nums || NO_NUMS();
    const text = xrefLabel(target, at, form) + (panels ? panels.split("#").join(xrefLabel(target, at, "number")) : "");
    return nums ? text : text.replace(/\?\?/g, "1");
  } catch { return "Fig. 1"; }
}

// The words in a node, leaving out what a tracked change deleted; cite(node): the words a citation
// shows, when citations count (else they're nothing); nums: the document's numbers (xrefShown)
function textOf(node, cite = null, nums = null) {
  return textBetween(node, 0, node.content.size, cite, "", true, nums);
}

// Every part's count. rules: the journal's {abstract, methods, legends} (whether each counts in the
// main text: Methods only where it's true); meta: the document's (keywords); how: {citations: whether
// citations count as words, citeText(node): the words one shows (else a number's one word), nums: the
// document's numbers, for what its references print (else they're worked out here), cache: a WeakMap kept between
// counts (blockCache), so a block unchanged since the last count isn't read again: after an edit
// only the block typed in is}. Besides the parts: sections, the document's sections in order (the
// stretch before the first heading, then one per heading at its top level: sectionCounts), and
// items, each figure's legend and each table's caption words by id (the Supplementary
// Information's too), for the status bar's count of the part the cursor is in
export function countParts(source, meta = {}, rules = {}, how = {}) {
  const doc = viewOf(source);   // (the version shown: what's in other versions only isn't counted, versionmarks.js)
  const cite = how.citations ? (how.citeText || (() => "1")) : null;
  const nums = how.nums || computeNumbers(doc);
  const wc = (text) => words(cite ? text : withoutTypedCitations(text));
  const txt = (node) => textOf(node, cite, nums);
  const memo = how.cache || null;
  // (a block's words, and the figures, tables and citations in it: read once per block while it's unchanged)
  const info = (n) => {
    let got = memo && memo.get(n);
    if (got) return got;
    got = blockInfo(n, wc, txt, cite, nums);
    if (memo) memo.set(n, got);
    return got;
  };
  const c = { title: 0, title_words: 0, abstract: 0, summary: 0, main: 0, methods: 0, legend: 0, legendName: "",
    legends: [], display: 0, figures: 0, tables: 0, references: 0, keywords: 0, total: 0, summaryName: "", methodsName: "",
    sections: [], items: new Map(), supplement: 0,
    // (each part's characters, with spaces and without: {spaces, nospaces})
    chars: { title: NO_CHARS(), abstract: NO_CHARS(), summary: NO_CHARS(), main: NO_CHARS(), methods: NO_CHARS(), legend: NO_CHARS(),
      supplement: NO_CHARS(), total: NO_CHARS() }, itemChars: new Map() };
  const keys = new Set();
  let hasAbstract = false, top = 9;
  doc.forEach((n) => {
    if (n.type.name === "abstract") hasAbstract = true;
    if (n.type.name === "heading") top = Math.min(top, n.attrs.level);
  });
  let section = "main", sectionLevel = 9;
  // (the section the walk is in: words as its part counts them, or, in a part not counted, its own)
  let span = null;
  const add = (w, ch) => {
    if (span) { span.words += w; plus(span.chars, ch); }   // (in a part not counted, the section's own words still)
    if (section === "main") { c.main += w; plus(c.chars.main, ch); }
    else if (section === "methods") { c.methods += w; plus(c.chars.methods, ch); }
    else if (section === "summary") { c.summary += w; plus(c.chars.summary, ch); }
    else if (section === "abstract") { c.abstract += w; plus(c.chars.abstract, ch); }
  };
  // Figures and tables (anywhere): each legend counted, and in the main text when the journal counts legends
  const figure = (d) => {
    const b = d.type.name === "figure" ? info(d) : info(d.firstChild);
    const w = b.words, ch = b.chars;
    if (d.attrs.id) { c.items.set(d.attrs.id, w); c.itemChars.set(d.attrs.id, ch); }
    // (one numbered as supplementary or Extended Data, under such a heading or set so: not the main text's)
    const kind = d.attrs.id && nums.kindOf ? nums.kindOf.get(d.attrs.id) : null;
    if (kind && kind !== "fig" && kind !== "tbl") return;
    if (d.type.name === "figure") {
      c.legends.push({ n: c.legends.length + 1, words: w, chars: ch });
      c.figures++;
    } else c.tables++;
    if (rules.legends && section === "main") add(w, { ...ch });
  };
  // (a part the journal doesn't use is left out of its pages: not counted)
  const unused = [...sectionMarks(doc)].filter(([, m]) => m.use === "unused").map(([at, m]) => [at, m.end]);
  let index = -1;
  doc.forEach((n, pos) => {
    index++;
    const t = n.type.name;
    // (a new section at each heading of the top level: its name, the part it's in, where it starts)
    if (t === "heading" && n.attrs.level === top) {
      if (span) span.end = index;
      span = { name: n.textContent.trim(), heading: true, index, end: index + 1, pos, part: "main", words: 0, chars: NO_CHARS(), unused: false };
      c.sections.push(span);
    } else if (!span && t !== "title" && t !== "abstract" && t !== "supplement" && t !== "supplement_link") {
      span = { name: "", heading: false, index, end: index + 1, pos, part: "main", words: 0, chars: NO_CHARS(), unused: false };
      c.sections.push(span);
    }
    if (span) span.end = index + 1;
    if (uncounted(n)) return;
    const b = info(n);
    c.total += b.all;
    plus(c.chars.total, b.allChars);
    if (unused.some(([a, e]) => pos >= a && pos < e)) {
      if (span) { span.unused = true; if (t !== "heading") { span.words += b.words; plus(span.chars, b.chars); } }
      return;
    }
    // (the Supplementary Information isn't counted: its references count where the journal lists
    // them with the main text's, Science's way)
    if (t === "supplement" || t === "supplement_link") {
      if (numberingStyle.suppRefs === "main") for (const k of b.keys) keys.add(k);
      if (t === "supplement") {
        c.supplement = b.all;
        c.chars.supplement = { ...b.allChars };
        n.descendants((d) => {
          if (uncounted(d)) return false;
          if (d.type.name === "figure" || d.type.name === "table_figure") {
            const fb = d.type.name === "figure" ? info(d) : info(d.firstChild);
            if (d.attrs.id) { c.items.set(d.attrs.id, fb.words); c.itemChars.set(d.attrs.id, fb.chars); }
            return false;
          }
          return !d.isTextblock;
        });
      }
      return;
    }
    for (const k of b.keys) keys.add(k);
    if (t === "title") {
      // (the same count as the title's own badge and the status bar: countTitle)
      const tc = countTitle(n);
      c.title = tc.chars;
      c.title_words = tc.words;
      c.chars.title = { spaces: tc.chars, nospaces: tc.nospaces };
      return;
    }
    if (t === "abstract") { c.abstract += b.words; plus(c.chars.abstract, b.chars); return; }
    if (t === "heading") {
      if (n.attrs.level <= sectionLevel || section === "main") {
        const name = n.textContent.trim();
        if (METHODS.test(name)) { section = "methods"; c.methodsName = name; }
        else if (SUMMARY.test(name)) { section = "summary"; c.summaryName = name; }
        else if (ABSTRACT.test(name) && !hasAbstract) section = "abstract";
        else if (isBackMatter(name) || headingPart(name) || /^(figures|figure legends|tables|supplement(ary|al) (figures|tables))$/i.test(name)) section = "back";
        else section = "main";
        sectionLevel = section === "main" ? 9 : n.attrs.level;
        if (span && span.pos === pos) span.part = section;
      }
      if (section === "main" || section === "methods") add(b.words, b.chars);
      return;
    }
    if (t === "figure" || t === "table_figure") { figure(n); return; }
    // Other blocks: their words, less any figures or tables inside (a landscape page, a list)
    for (const d of b.figures) figure(d);
    add(b.words, b.chars);
  });
  if (rules.abstract) { c.main += c.abstract; plus(c.chars.main, c.chars.abstract); }
  if (methodsInMain(rules)) { c.main += c.methods; plus(c.chars.main, c.chars.methods); }
  c.display = c.figures + c.tables;
  c.references = keys.size;
  c.keywords = Array.isArray(meta.keywords) ? meta.keywords.length : 0;
  const longest = c.legends.reduce((x, y) => (!x || y.words > x.words ? y : x), null);
  c.legend = longest ? longest.words : 0;
  c.chars.legend = longest ? { ...longest.chars } : NO_CHARS();
  c.legendName = longest ? `Fig. ${longest.n}` : "";
  return c;
}

// Whether Methods count in the main text: only where the rules say so (a journal that doesn't say
// leaves them out, as most journals that set a main-text limit do)
export const methodsInMain = (rules) => !!rules && rules.methods === true;

// One block's count, as countParts reads it: words (its own, less any figures or tables inside),
// all (with them: the whole document's count adds these up), figures (the figures and tables in
// it) and keys (the references its citations cite)
function blockInfo(n, wc, txt, cite, nums) {
  const keys = [], figures = [];
  n.descendants((d) => { if (leftOut(d)) return false; if (d.type.name === "citation") for (const k of d.attrs.keys) keys.push(k); return true; });
  const all = wc(txt(n));
  const allChars = charsIn(n, cite, false, nums);
  if (n.isTextblock) return { words: all, all, chars: allChars, allChars, figures, keys };
  let text = "";
  n.descendants((d) => {
    if (uncounted(d)) return false;
    if (d.type.name === "figure" || d.type.name === "table_figure") { figures.push(d); return false; }
    if (d.type.name === "citation") { if (cite) text += ` ${cite(d)} `; return false; }
    if (d.isText) text += d.text;
    else if (d.isLeaf) text += leafShown(d, nums);
    else if (d.isBlock) text += " ";
    return true;
  });
  return { words: wc(text), all, chars: figures.length ? charsIn(n, cite, true, nums) : allChars, allChars, figures, keys };
}

// The characters in a block (charsOf's), each paragraph in it counted on its own (a paragraph's
// end isn't a character), less any figures or tables inside (skipFigures)
function charsIn(n, cite, skipFigures, nums = null) {
  const out = NO_CHARS();
  const one = (tb) => {
    const raw = textBetween(tb, 0, tb.content.size, cite, GONE, false, nums);
    plus(out, charsOf(cite ? raw : withoutTypedCitations(raw, GONE)));
  };
  if (n.inlineContent) { one(n); return out; }   // (a paragraph, a heading, a footnote)
  n.descendants((d) => {
    if (skipFigures && (d.type.name === "figure" || d.type.name === "table_figure")) return false;
    if (uncounted(d)) return false;
    if (d.isTextblock) { one(d); return false; }
    return true;
  });
  return out;
}

// The words in one node (a footnote, a section's text), counted as countParts counts them
export function countNode(node, how = {}) {
  return countNodeFull(node, how).words;
}

// The same, with its characters: {words, chars: {spaces, nospaces}}
export function countNodeFull(node, how = {}) {
  const cite = how.citations ? (how.citeText || (() => "1")) : null;
  const nums = how.nums || null;
  const text = textOf(node, cite, nums);
  return { words: words(cite ? text : withoutTypedCitations(text)), chars: charsIn(node, cite, false, nums) };
}

// The words in the selected text (the status bar's "X of Y words"), counted as the whole
// document's are (countParts' total): what a tracked change deleted left out, citations as
// how.citations says. ranges: [{from, to}] (a selection's ranges: a table's cells are several);
// a word cut by the selection's edge counts once, as Word counts it.
export function countRange(doc, ranges, how = {}) {
  return countRangeFull(doc, ranges, how).words;
}

// The same, with the selection's characters (as its parts' are counted: each paragraph's part on
// its own): {words, chars: {spaces, nospaces}}
export function countRangeFull(source, ranges, how = {}) {
  const doc = viewOf(source);   // (the version shown, as countParts)
  const cite = how.citations ? (how.citeText || (() => "1")) : null;
  const nums = how.nums || computeNumbers(doc);
  let total = 0;
  const chars = NO_CHARS();
  for (const { from, to } of ranges) {
    if (to <= from) continue;
    total += words(cite ? textBetween(doc, from, to, cite, "", true, nums) : withoutTypedCitations(textBetween(doc, from, to, null, "", true, nums)));
    doc.nodesBetween(from, to, (n, pos) => {
      if (uncounted(n)) return false;
      if (!n.isTextblock) return true;
      const start = pos + 1, a = Math.max(from, start) - start, b = Math.min(to, start + n.content.size) - start;
      if (b > a) {
        const raw = textBetween(n, a, b, cite, GONE, false, nums);
        plus(chars, charsOf(cite ? raw : withoutTypedCitations(raw, GONE)));
      }
      return false;
    });
  }
  return { words: total, chars };
}

// What a leaf in the text shows, as a title counts it (titleText): a line break a space, an
// equation the characters it shows, a reference what it prints (xrefShown), a linked value its
// number, a panel label its letters
function leafShown(n, nums = null) {
  const t = n.type.name;
  if (t === "hard_break") return " ";
  if (t === "math_inline") return mathShown(n.attrs.tex || "");
  if (t === "xref") return xrefShown(n, nums);
  return n.type.spec.leafText ? n.type.spec.leafText(n) : "";
}

// The words in the stretch from-to of a node's content (textOf's, and a selection's). cite: a
// citation's words when citations count (padded with spaces, so they're words of their own: pad);
// gone: what stands where one is left out (GONE, for counting characters); nums: the document's
// numbers, for what a reference prints
function textBetween(doc, from, to, cite = null, gone = "", pad = true, nums = null) {
  let out = "";
  doc.nodesBetween(from, to, (n, pos) => {
    if (uncounted(n)) return false;
    if (n.type.name === "citation") { out += cite ? (pad ? ` ${cite(n)} ` : cite(n)) : gone; return false; }
    if (n.isText) out += n.text.slice(Math.max(0, from - pos), Math.max(0, to - pos));
    else if (n.isLeaf) out += leafShown(n, nums);
    else if (n.isBlock) out += " ";
    return true;
  });
  return out;
}

// The limit for each part: the document's own (settings.limits; "" for none), else the journal's,
// else ≈ the journal's unconfirmed one: {value, from: "document" | "journal" | "unconfirmed"};
// extra: limits from the journal's structure (structureLimits), where its data has none
export function limitsFor(journalLimits, own = {}, extra = {}) {
  const out = {};
  const verified = (journalLimits && journalLimits.limits) || {};
  const unverified = (journalLimits && journalLimits.unverified && journalLimits.unverified.limits) || {};
  for (const [, , key] of PARTS) {
    if (own && key in own) {   // ("" : no limit for this document)
      if (own[key] !== "" && own[key] != null) out[key] = { value: Number(own[key]), from: "document" };
    } else if (verified[key] != null) {
      out[key] = { value: verified[key], from: "journal" };
      // (what the journal says beside the limit: New Phytologist's usual 6,500–7,500 words)
      const note = journalLimits.limit_notes && journalLimits.limit_notes[key];
      if (note) out[key].note = note;
    }
    else if (unverified[key] != null) out[key] = { value: unverified[key], from: "unconfirmed" };
    else if (extra && extra[key] != null) out[key] = { value: extra[key], from: "journal" };
  }
  return out;
}

// The parts over their limit: [{label, count, limit}]
export function overLimits(counts, limits) {
  const out = [];
  for (const [part, label, key] of PARTS) {
    const lim = limits[key];
    if (lim && counts[part] > lim.value) out.push({ part, label, count: counts[part], limit: lim.value, from: lim.from, ...(lim.note ? { note: lim.note } : {}) });
  }
  return out;
}
