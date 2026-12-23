// House style: the small things each journal prints its own way, put in the journal's way as you
// type, on paste, when you switch journals and from Check for Submission's Fix (prose/journals.py
// HOUSE_STYLE, from each journal's author pages and its typeset articles):
//   p          P values: the letter (P or p), italic or not, spaces round the sign, a leading zero
//              (0.05, not .05); R's 3.2e-05 written 3.2 × 10⁻⁵
//   etal       "et al." in italics or not
//   unit_space a space (non-breaking) between a number and its unit: 10 kb, 5 mM, 3 h
//   range      what joins a range of numbers: an en dash (10–20) or Science's " to "
//   small      numbers under ten before a word: "words" (three trees) or "numerals" (Genetics' 3
//              trees); as you type once the next word shows it isn't a unit ("5 mm" stays)
//   ordinal    1st, 2nd, 3rd: "super" (the letters raised, Word's default) or "line" (on the line)
//   thousands  {sep: ",", " " (a thin space) or "", from: 4 or 5 digits}: 10,000 / 10 000 / 10000
//   percent    {space}: 5% or 5 %;  celsius {space}: 25 °C or 25°C
//   latin      {italic}: in vitro, in vivo, in situ, de novo, in silico… in italics or not
//   units      unit spellings after a number: h (not hr), s (not sec), min (not mins), mL or ml, μL or µl
// A field left out (or null) is left as typed. Text in code, links, citations, equations or a
// tracked deletion isn't touched, nor are identifiers (SFL-1, chr1:100-200), years, or "from 10 to 20".
// keep {instances, phrases}: what's kept as typed (right-click ▸ Keep as Typed: one place, by the
// words round it; Format ▸ Phrases Kept as Typed…: a phrase wherever it is).
// (Browser-free: the tests import it.)

import { Plugin, PluginKey } from "prosemirror-state";
import { closeHistory, undo } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { Mark } from "prosemirror-model";
import { schema } from "./schema.js";
import { straightAfter } from "./turns.js";
import { sentences, startsSentence } from "./sentences.js";

const N = schema.nodes, M = schema.marks;
const OBJ = "\uFFFC";             // (anything that isn't plain text: not matched across)
const NB = "\u00A0", THIN = "\u2009", MINUS = "−";
const SP = "[ \\u00A0\\u2009\\u202F]";

// ---------------------------------------------------------------------------------------------
// 1. A textblock's text, one character for each position (anything not plain text as OBJ), with
// whether each character is in italics
export function blockText(block) {
  let s = "";
  const italic = [];
  italic.sup = [];
  // (a code box: nothing in it read)
  if (block.type.spec.code) {
    for (let i = 0; i < block.content.size; i++) { s += OBJ; italic.push(false); italic.sup.push(false); }
    return { s, italic };
  }
  block.forEach((child) => {
    if (child.isText) {
      const skip = child.marks.some((m) => m.type === M.code || m.type === M.link || m.type.name === "deletion");
      const em = child.marks.some((m) => m.type === M.em);
      const sup = child.marks.some((m) => m.type === M.superscript);
      s += skip ? OBJ.repeat(child.text.length) : child.text;
      for (let i = 0; i < child.text.length; i++) { italic.push(em); italic.sup.push(sup); }
    } else {
      s += OBJ.repeat(child.nodeSize);
      for (let i = 0; i < child.nodeSize; i++) { italic.push(false); italic.sup.push(false); }
    }
  });
  return { s, italic };
}
const spaces = (t) => t.replace(/[\u00A0\u2009\u202F ]/g, " ");

// ---------------------------------------------------------------------------------------------
// 2. The rules: each finds what isn't in the journal's way in a block's text and says what to
// write instead: {start, end, pieces: [{text, em (true, false or null: as it is), sup}], rule}
const isItalic = (italic, a, b) => { for (let i = a; i < b; i++) if (!italic[i]) return false; return b > a; };
const anyItalic = (italic, a, b) => { for (let i = a; i < b; i++) if (italic[i]) return true; return false; };

// P values: P = 0.03, p<0.001, P ≤ .05, p = 3.2e-05, P = 3 × 10−5 (its exponent superscript or not)
const P_RE = new RegExp(`(?<![\\p{L}\\p{N}_.${OBJ}])([Pp])(${SP}*)(<=|>=|=|<|>|≤|≥)(${SP}*)(\\d*\\.\\d+|\\d+)(?:([eE])([-−+]?)(\\d+)|(${SP}*[×x]${SP}*)10(${SP}*\\^?)([-−]?)(\\d+))?(?![\\p{L}\\p{N}_]|\\.\\d)`, "gu");
function pValues(s, italic, st) {
  const out = [];
  for (const m of s.matchAll(P_RE)) {
    const [whole, letter, s1, op, s2, num, eMark, eSign, eDigits, times, , xSign, xDigits] = m;
    const start = m.index, end = start + whole.length;
    // (a number over 1 that isn't in scientific notation isn't a P value: "P = 2" is something else)
    const sci = !!(eMark || times);
    if (!sci && Number(num) > 1) continue;
    const wantLetter = st.letter || letter;
    const sign = { "<=": "≤", ">=": "≥" }[op] || op;
    const gap = st.space === false ? "" : st.space === true ? NB : (s1 || s2 ? NB : "");
    let n = num;
    if (st.zero === true && /^\./.test(n)) n = `0${n}`;
    if (st.zero === false && /^0\./.test(n)) n = n.slice(1);
    const pieces = [{ text: wantLetter, em: st.italic == null ? null : !!st.italic }, { text: `${gap}${sign}${gap}`, em: false }];
    let expAt = null;
    if (sci) {
      const expSign = (eMark ? eSign : xSign) || "";
      const expDigits = String(Number(eMark ? eDigits : xDigits));
      pieces.push({ text: `${n}${NB}×${NB}10`, em: false });
      pieces.push({ text: `${expSign === "-" || expSign === MINUS ? MINUS : ""}${expDigits}`, em: false, sup: true });
      if (times) expAt = end - (xSign || "").length - xDigits.length;
    } else pieces.push({ text: n, em: false });
    const text = pieces.map((x) => x.text).join("");
    const letterOk = st.italic == null || isItalic(italic, start, start + 1) === !!st.italic;
    // (R's e-notation is always rewritten; otherwise only what differs, a space being any space)
    const supOk = expAt === null || (italic.sup || []).slice(expAt, end).every(Boolean);
    if (!eMark && letterOk && supOk && spaces(text) === spaces(whole.replace(/\^/, ""))) continue;
    out.push({ start, end, pieces, rule: "p" });
  }
  return out;
}

// "et al." in italics, or not
function etAl(s, italic, st) {
  const out = [];
  for (const m of s.matchAll(/(?<![\p{L}])et\s?al\./gu)) {
    const start = m.index, end = start + m[0].length;
    if (st.italic ? isItalic(italic, start, end) : !anyItalic(italic, start, end)) continue;
    out.push({ start, end, pieces: [{ text: m[0], em: !!st.italic }], rule: "etal" });
  }
  return out;
}

// A number and its unit closed up: a non-breaking space between (only units that can't be read as
// something else when closed up: 10kb, 5mM, 3min; 3h and 5d too)
const UNIT_CLOSED = ["kb", "Mb", "Gb", "bp", "nt", "kDa", "mM", "µM", "μM", "nM", "pM", "mg", "µg", "μg", "ng", "kg", "ml", "mL", "µl", "µL", "μl", "μL",
  "min", "mm", "cm", "µm", "μm", "nm", "km", "Hz", "kHz", "rpm", "Gy", "mol", "mmol", "µmol", "μmol"];   // (not h or d: Fig. 3d, 2h are panels)
const UNIT_RE = new RegExp(`(?<![\\p{L}\\p{N}_.,${OBJ}])(\\d+(?:\\.\\d+)?)(${UNIT_CLOSED.map((u) => u.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})(?![\\p{L}\\p{N}_])`, "gu");
function unitSpaces(s) {
  const out = [];
  for (const m of s.matchAll(UNIT_RE)) {
    if (/\b(figs?\.?|figures?|tables?)\s*$/i.test(s.slice(Math.max(0, m.index - 12), m.index))) continue;
    const start = m.index + m[1].length;
    out.push({ start, end: start, last: m.index + m[0].length, pieces: [{ text: NB, em: null }], rule: "unit_space" });
  }
  return out;
}

// Ranges of numbers: 10–20, 10-20, 10 – 20, 10 to 20 (not "from 10 to 20", "between 10 and 20", or
// identifiers and coordinates: SFL-1-2, chr1:100-200)
const RANGE_RE = new RegExp(`(?<![\\p{L}\\p{N}_.,:/#\\-–−${OBJ}])(\\d+(?:\\.\\d+)?)(${SP}?[-–]${SP}?| to )(\\d+(?:\\.\\d+)?)(?![\\p{L}\\p{N}_]|[-–]\\d|\\.\\d)`, "gu");
function ranges(s, italic, st) {
  const out = [];
  for (const m of s.matchAll(RANGE_RE)) {
    const [whole, a, join, b] = m;
    const want = st === " to " ? " to " : "–";
    if (join === want) continue;
    const before = s.slice(Math.max(0, m.index - 9), m.index).toLowerCase();
    if (join === " to " && /\b(from|between)\s$/.test(before)) continue;
    if (/^-$/.test(join) && /[=<>±×]\s*$/.test(before)) continue;   // (arithmetic: 5 = 8-3)
    if (want === "–" && /\b(from|between)\s$/.test(before)) continue;   // (from 10–20 reads wrongly)
    out.push({ start: m.index, end: m.index + whole.length, pieces: [{ text: `${a}${want}${b}`, em: null }], rule: "range" });
  }
  return out;
}

// Numbers under ten before a word: as words, or as numerals (as you type once the next word is
// finished, on switching and from Check). Left as they are: measurements (5 mm, 3 days, 2-fold),
// statistics (n = 5, P < 3), labels (Fig. 3, chromosome 5, Replicate 2), lists and ranges ("2 or 3
// trees", 3–5) and series that go past nine ("3 of 12"); at a sentence's start, a word ("Three trees").
const WORDS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const KEEP_BEFORE = /\b(figs?\.?|figures?|tables?|chromosomes?|chr|days?|weeks?|months?|years?|steps?|lanes?|panels?|groups?|lines?|versions?|phases?|types?|class(?:es)?|no\.|nos?\.|n|generations?|rounds?|experiments?|stages?|sections?|chapters?|equations?|eqs?\.?|exons?|introns?|ages?|patients?|plots?|blocks?|batch(?:es)?|cohorts?|sites?|trees?|samples?|replicates?|reps?|points?|plates?|wells?|rows?|columns?|cols?|sets?|series|items?|questions?|scores?|levels?|grades?|zones?|regions?|clusters?|modules?|clades?|haplotypes?|alleles?|loci|locus|lg|genes?|isoforms?|accessions?|lines?|clones?|cultivars?|cv\.?|var\.?|hours?|dpi|dpa|appendix|supplementary|notes?|files?)\s*$/i;
// (measurements and the like after the number: units, times, folds)
const UNITS = new Set(["mm", "cm", "km", "nm", "um", "µm", "μm", "pm", "ml", "µl", "μl", "ul", "nl", "dl", "mg", "kg", "µg", "μg", "ug", "ng", "pg", "fg",
  "mol", "mmol", "µmol", "μmol", "umol", "nmol", "pmol", "min", "mins", "ms", "hr", "hrs", "sec", "secs", "wk", "wks", "yr", "yrs", "mo", "bp", "kb", "kbp", "nt",
  "aa", "rpm", "lx", "lux", "ppm", "ppb", "dpi", "hpi", "dpa", "dap", "dag", "das", "hpa", "wpa", "wpi", "cfu", "pfu", "kda", "da", "hz", "khz", "mhz", "mv", "kpa", "mpa",
  "pa", "gy", "cgy", "mgy", "kcal", "cal", "kj", "ha", "ft", "lb", "lbs", "oz", "gal", "fold", "x", "mosm"]);
const KEEP_NOUN = /^(seconds?|minutes?|hours?|days?|weeks?|months?|years?|decades?|centuries|generations?|replicates?|percent|per|degrees?|times|folds?|o'clock|am|pm|dimensions?|digits?|decimal|significant)$/;
// (capitalised words a sentence often starts with: "In 3 trees" isn't a label as "Replicate 3" is)
const OPENING = /^(the|in|at|of|on|for|with|by|from|to|all|only|about|after|before|over|under|within|between|among|these|those|its|their|our|we|they|and|but|or|then|each|both|another|some|just|nearly|approximately|around|almost|exactly|here|there|when|while|although|since|until|during|across|per|of|for|only|again|also|another|every|first|finally|overall|together|thus|however|moreover|in|on)$/i;
const inList = (s, a, b) => /\b(or|and|to|nor|vs\.?)\s$/.test(s.slice(Math.max(0, a - 5), a)) || /^\s?(or|and|to|nor|-|–|—|×|x|\/)\s/.test(s.slice(b, b + 6)) || /[-–—\/]$/.test(s.slice(Math.max(0, a - 1), a));
const STAT_BEFORE = /(?:[=<>±×≤≥~≈]|\b(?:n|N|df|P|p|r|R2|SD|SE|SEM|CI|χ2|t|F|z|k|K)\s*[=<>≤≥]?)\s*$/;
function smallNumbers(s, italic, st, typing) {
  const out = [];
  // (a series that goes past nine: another whole number of 10 or more in the sentence, not a year,
  // decimal, measurement, figure or identifier: "3 of 12 trees", "3, 7 and 15 plants")
  let sents = null;   // (worked out once, when first wanted)
  const series = (a, b) => {
    sents ||= sentences(s);
    const sent = sents.find((x) => a >= x.start && a < x.end) || { start: 0, end: s.length };
    const text = s.slice(sent.start, sent.end);
    for (const m of text.matchAll(/(?<![\p{L}\p{N}_.,:\/\-–])(\d{2,})(?![\p{L}\p{N}_:]|[.,]\d|-\d)(\s*([\p{L}°%µμ]+))?/gu)) {
      const at = sent.start + m.index;
      if (at >= a && at < b) continue;
      if (/^(1[5-9]|20)\d\d$/.test(m[1])) continue;   // (a year)
      const unit = (m[3] || "").toLowerCase();
      if (unit && (UNITS.has(unit) || /^[°%]/.test(unit) || KEEP_NOUN.test(unit))) continue;
      if (KEEP_BEFORE.test(text.slice(Math.max(0, m.index - 16), m.index))) continue;
      return true;
    }
    return false;
  };
  const before = (start) => s.slice(Math.max(0, start - 20), start);
  const labelled = (start) => {
    const prev = before(start).match(/([\p{L}][\p{L}\p{N}.'’-]*)\s+$/u);
    if (!prev) return false;
    return /^\p{Lu}/u.test(prev[1]) && !OPENING.test(prev[1]);
  };
  // (as you type: only once the next word is finished, a character after it)
  const nextWord = typing ? "([\\p{Ll}][\\p{Ll}'’-]+)(?=[^\\p{L}\\p{N}'’-])" : "([\\p{Ll}][\\p{Ll}'’-]+)(?![\\p{L}\\p{N}'’-])";
  if (st === "words") {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_.,:/\\-–−×±=<>(${OBJ}])([1-9])(?![.,]\\d) ${nextWord}`, "gu");
    for (const m of s.matchAll(re)) {
      const start = m.index, noun = m[2], end = start + 1;
      const nounEnd = start + 2 + noun.length;
      if (UNITS.has(noun.toLowerCase()) || KEEP_NOUN.test(noun) || /fold$/.test(noun)) continue;
      if (KEEP_BEFORE.test(before(start)) || STAT_BEFORE.test(before(start)) || labelled(start)) continue;
      if (inList(s, start, end) || series(start, nounEnd)) continue;
      const word = WORDS[Number(m[1])];
      const text = startsSentence(s, start) ? word[0].toUpperCase() + word.slice(1) : word;
      out.push({ start, end, last: nounEnd + 1, pieces: [{ text, em: null }], rule: "small" });
    }
  } else if (st === "numerals") {
    const re = new RegExp(`(?<![\\p{L}\\p{N}-])(two|three|four|five|six|seven|eight|nine) ${nextWord}`, "gu");
    for (const m of s.matchAll(re)) {
      const start = m.index, end = start + m[1].length, noun = m[2];
      if (!/s$/.test(noun) || noun.length < 4) continue;   // (before a plural: "three trees", not "two of")
      if (startsSentence(s, start) || inList(s, start, end) || KEEP_NOUN.test(noun)) continue;
      out.push({ start, end, last: end + 1 + noun.length + 1, pieces: [{ text: String(WORDS.indexOf(m[1])), em: null }], rule: "small" });
    }
  }
  return out;
}

// Ordinals, 1st, 2nd, 3rd, 21st: their letters raised (superscript, Word's default) or on the line,
// as the journal prints them; a wrong ending ("2st") is left for the grammar check
const ORD_RE = new RegExp(`(?<![\\p{L}\\p{N}_.,${OBJ}])(\\d+)(st|nd|rd|th)(?![\\p{L}\\p{N}_])`, "gu");
const suffixOf = (n) => (/1[123]$/.test(n) ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n.slice(-1)] || "th");
function ordinals(s, italic, st, typing) {
  const out = [];
  const want = st === "super" ? true : st === "line" ? false : null;
  if (want === null) return out;
  for (const m of s.matchAll(ORD_RE)) {
    const [, digits, suf] = m;
    if (suf !== suffixOf(digits)) continue;
    const start = m.index + digits.length, end = start + suf.length;
    if (typing && end >= s.length) continue;   // (as you type: once something follows it)
    const raised = (italic.sup || []).slice(start, end).every(Boolean);
    if (raised === want) continue;
    out.push({ start, end, last: end + 1, pieces: [{ text: suf, em: null, sup: want }], rule: "ordinal" });
  }
  return out;
}

// Thousands: 12,345 / 12 345 / 12345 as the journal writes them (years, identifiers, decimals' digits
// and numbers in coordinates left alone)
const THOU_RE = new RegExp(`(?<![\\p{L}\\p{N}_.,:/#${OBJ}])(?<![\\p{L}_][-–])(\\d{1,3}(?:[,\\u2009\\u202F\\u00A0]\\d{3})+|\\d{4,})(?![\\p{L}\\p{N}_:]|[.,]\\d|[\\u2009\\u202F\\u00A0]\\d)`, "gu");
function thousands(s, italic, st) {
  const out = [];
  const from = st.from || 4;
  for (const m of s.matchAll(THOU_RE)) {
    const digits = m[1].replace(/[^\d]/g, "");
    if (digits.length > 15 || /^0/.test(digits)) continue;
    if (digits.length === 4 && /^(1[5-9]|20)\d\d$/.test(digits) && !/[,\u2009\u202F\u00A0]/.test(m[1])) continue;   // (a year)
    const grouped = digits.length < from ? digits : digits.replace(/\B(?=(\d{3})+(?!\d))/g, st.sep === undefined ? "," : st.sep);
    if (grouped === m[1]) continue;
    out.push({ start: m.index, end: m.index + m[1].length, pieces: [{ text: grouped, em: null }], rule: "thousands" });
  }
  return out;
}

// % and °C: closed up, or a non-breaking space before
function signSpaces(s, italic, st, sign, rule) {
  const out = [];
  const re = new RegExp(`(\\d)(${SP}?)(${sign === "%" ? "%" : "°" + SP + "?C(?![\\p{L}])"})`, "gu");
  for (const m of s.matchAll(re)) {
    const want = st.space ? NB : "";
    const signText = sign === "%" ? "%" : "°C";
    if (m[2] === want && m[3] === signText) continue;
    if (st.space && m[2] && m[2] !== NB && m[3] === signText) continue;   // (a space of some kind already: fine)
    const start = m.index + 1;
    out.push({ start, end: m.index + m[0].length, pieces: [{ text: `${want}${signText}`, em: null }], rule });
  }
  return out;
}

// Latin phrases in italics, or not
const LATIN = ["in vitro", "in vivo", "in situ", "in planta", "ex vivo", "ex situ", "de novo", "in silico", "per se", "ad hoc", "a priori", "sensu lato", "sensu stricto"];
const LATIN_RE = new RegExp(`(?<![\\p{L}])(${LATIN.map((l) => l.replace(" ", " ")).join("|")})(?![\\p{L}])`, "giu");
function latin(s, italic, st) {
  const out = [];
  for (const m of s.matchAll(LATIN_RE)) {
    const start = m.index, end = start + m[0].length;
    const on = isItalic(italic, start, end);
    if (st.italic ? on : !anyItalic(italic, start, end)) continue;
    out.push({ start, end, pieces: [{ text: m[0], em: !!st.italic }], rule: "latin" });
  }
  return out;
}

// Unit spellings after a number: 3 hr → 3 h, 10 sec → 10 s, 5 mins → 5 min, 2 ml ↔ 2 mL, 5 µl ↔ 5 μL
const UNIT_WORDS = [
  [/^(?:hrs?|hours?)$/, "h"], [/^(?:secs?)$/, "s"], [/^mins$/, "min"],
  [/^(?:ml|mL)$/, "mL"], [/^(?:[µμu][lL])$/, "μL"], [/^(?:l|L)$/, "L"],
];
const UNITW_RE = new RegExp(`(?<![\\p{L}\\p{N}_.,${OBJ}])(\\d+(?:\\.\\d+)?)(${SP}?)(hrs?|hours?|secs?|mins|ml|mL|[µμu][lL]|l|L)(?![\\p{L}\\p{N}_])`, "gu");
function unitSpellings(s, italic, st) {
  const out = [];
  for (const m of s.matchAll(UNITW_RE)) {
    const unit = m[3];
    const rule = UNIT_WORDS.find(([re]) => re.test(unit));
    if (!rule) continue;
    let want = rule[1];
    if (want === "h" && /^hours?$/.test(unit)) continue;   // ("3 hours" as words: fine anywhere)
    if (want === "h" && st.h) want = st.h;
    if (want === "s" && st.s) want = st.s;
    if (want === "mL") want = st.mL || null;
    if (want === "μL") want = st.uL || null;
    if (want === "L") { want = st.L || null; if (!m[2]) continue; }   // ("5l" closed: left alone)
    if (!want || want === unit) continue;
    const start = m.index + m[1].length + m[2].length;
    out.push({ start, end: start + unit.length, pieces: [{ text: want, em: null }], rule: "units" });
  }
  return out;
}

// What's kept as typed: one place, known by its text, the 16 characters before it and the word after
// it (right-click ▸ Keep as Typed), or a phrase wherever it is (Format ▸ Phrases Kept as Typed…)
const norm = (t) => t.replace(/[\s\u00A0\u2009\u202F]+/g, " ");
export function keepKey(s, start, end) {
  const after = s.slice(end).match(/^[\s\u00A0\u2009\u202F]*[^\s\u00A0\u2009\u202F]*/)[0];
  return `${norm(s.slice(Math.max(0, start - 16), start))}⟦${norm(s.slice(start, end))}⟧${norm(after)}`;
}
export function keptAt(s, start, end, keep) {
  if ((keep.instances || []).includes(keepKey(s, start, end))) return true;
  const lower = norm(s).toLowerCase();
  for (const phrase of keep.phrases || []) {
    const p = norm(String(phrase)).trim().toLowerCase();
    if (!p) continue;
    for (let i = lower.indexOf(p); i >= 0; i = lower.indexOf(p, i + 1)) if (i <= start && i + p.length >= Math.max(end, start + 1)) return true;
  }
  return false;
}

// The house style in effect: the journal's (Format ▸ House Style Follows the Journal), its ordinals
// (Format ▸ Ordinals Follow the Journal: raised, Word's default, where it doesn't settle them) and
// what's kept as typed; null when nothing is on
export function houseNow(style, { house = true, ordinals = true, keep = null } = {}) {
  const out = house && style ? { ...style } : {};
  delete out.ordinal;
  delete out.keep;
  if (ordinals) out.ordinal = (style && style.ordinal) || "super";
  if (!Object.keys(out).length) return null;
  if (keep && ((keep.instances || []).length || (keep.phrases || []).length)) out.keep = keep;
  return out;
}

// Every rule the journal has, over one block's text (typing: the rules that apply as you type)
export function findIssues(s, italic, style, { typing = false } = {}) {
  if (!style) return [];
  let out = [];
  if (style.p) out = out.concat(pValues(s, italic, style.p));
  if (style.etal) out = out.concat(etAl(s, italic, style.etal));
  if (style.unit_space) out = out.concat(unitSpaces(s, italic));
  if (style.range) out = out.concat(ranges(s, italic, style.range));
  if (style.small) out = out.concat(smallNumbers(s, italic, style.small, typing));
  if (style.ordinal) out = out.concat(ordinals(s, italic, style.ordinal, typing));
  if (style.thousands) out = out.concat(thousands(s, italic, style.thousands));
  if (style.percent) out = out.concat(signSpaces(s, italic, style.percent, "%", "percent"));
  if (style.celsius) out = out.concat(signSpaces(s, italic, style.celsius, "°C", "celsius"));
  if (style.latin) out = out.concat(latin(s, italic, style.latin));
  if (style.units) out = out.concat(unitSpellings(s, italic, style.units));
  // (what's kept as typed: left as it is)
  if (style.keep) out = out.filter((f) => !keptAt(s, f.start, f.end, style.keep));
  // (overlapping fixes: the first wins; a P value's own number isn't a range or thousands)
  out.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept = [];
  for (const o of out) {
    const last = kept[kept.length - 1];
    if (last && o.start < last.end && !(o.start === o.end && o.start <= last.start)) continue;
    kept.push(o);
  }
  return kept;
}

// ---------------------------------------------------------------------------------------------
// 3. The document: every block's fixes ({pos: where the block's content starts, ...fix}), or only
// those in [from, to]
const textblocks = (doc, from, to, f) => doc.nodesBetween(from, to, (node, pos) => {
  if (node.type === N.title || node.type.spec.code) return false;
  if (node.isTextblock) { f(node, pos + 1); return false; }
  return true;
});

export function planHouse(doc, style, { from = 0, to = doc.content.size, typing = false } = {}) {
  const fixes = [];
  textblocks(doc, from, to, (block, start) => {
    const { s, italic } = blockText(block);
    for (const f of findIssues(s, italic, style, { typing })) {
      const a = start + f.start, b = start + f.end;
      if (b < from || a > to) continue;
      fixes.push({ ...f, from: a, to: b });
    }
  });
  return fixes;
}

// The fixes made, as one transaction (an undo step of its own, not a tracked change); null: none
export function applyHouse(state, fixes) {
  if (!fixes.length) return null;
  const tr = state.tr;
  for (const f of [...fixes].sort((a, b) => b.from - a.from)) {
    const $at = tr.doc.resolve(f.from);
    const base = (f.to > f.from ? tr.doc.nodeAt(f.from) : $at.nodeBefore || $at.nodeAfter)?.marks || $at.marks();
    const nodes = f.pieces.filter((p) => p.text).map((p) => {
      let marks = base.filter((m) => m.type !== M.superscript && m.type !== M.subscript);
      if (p.em === true) marks = M.em.create().addToSet(marks);
      else if (p.em === false) marks = M.em.removeFromSet(marks);
      else marks = base;
      if (p.sup) marks = M.superscript.create().addToSet(M.em.removeFromSet(marks));
      else if (p.sup === false) marks = M.superscript.removeFromSet(marks);
      return schema.text(p.text, marks);
    });
    tr.replaceWith(f.from, f.to, nodes);
  }
  if (!tr.docChanged) return null;
  // (what each fix replaced, where it is now: right-click ▸ Keep as Typed puts it back)
  tr.setMeta(HOUSE_CHANGES, fixes.map((f) => ({ from: tr.mapping.map(f.from, -1), to: tr.mapping.map(f.to, 1), was: state.doc.textBetween(f.from, f.to), slice: state.doc.slice(f.from, f.to), rule: f.rule })));
  typeOnAsBefore(state, tr);
  closeHistory(tr);
  tr.setMeta(suggestChangesKey, { skip: true });
  return tr;
}

// A change that put the words just before the cursor in italics (or raised them): what's typed next
// is as it would have been without it, not in italics too (a mark goes on at its end)
export function typeOnAsBefore(state, tr) {
  if (!state.selection.empty || !tr.selection.empty) return;
  const marks = state.storedMarks || state.selection.$from.marks();
  if (!Mark.sameSet(marks, tr.selection.$from.marks())) tr.setStoredMarks(marks);
}

// The same later on, the cursor back at the end of a phrase put in italics: a space or punctuation
// just typed there (the character before `at`) and what follows it are plain. ends: where those
// phrases end. null when there's nothing to do
export function plainAfter(state, at, ends) {
  if (!ends.includes(at - 1) || /[\p{L}\p{N}]/u.test(state.doc.textBetween(at - 1, at, "", OBJ))) return null;
  if (!state.doc.rangeHasMark(at - 1, at, M.em)) return null;
  const tr = state.tr.removeMark(at - 1, at, M.em);
  tr.setMeta(suggestChangesKey, { skip: true });
  return tr.setMeta("addToHistory", false);   // (undone with the character itself)
}

// Every fix the journal's style makes, in one transaction: a second and third look for what a first
// fix overlapped (10000-20000: the range, then its thousands); null when there's nothing to do
export function fixHouse(state, style, opts = {}) {
  let tr = null;
  for (let pass = 0; pass < 3; pass++) {
    const doc = tr ? tr.doc : state.doc;
    const fixes = planHouse(doc, style, { ...opts, to: opts.to === undefined ? doc.content.size : tr ? tr.mapping.map(opts.to) : opts.to, from: opts.from === undefined ? 0 : tr ? tr.mapping.map(opts.from) : opts.from });
    if (!fixes.length) break;
    const next = applyHouse(tr ? stateOf(state, tr) : state, fixes);
    if (!next) break;
    if (!tr) tr = next;
    else for (const step of next.steps) tr.step(step);
  }
  return tr;
}
const stateOf = (state, tr) => state.apply(tr);

// What a list of fixes amounts to, for the switch's list and Check: "3 P values, 2 units, a range"
const RULE_WORDS = { p: ["P value", "P values"], etal: ["“et al.”", "“et al.”s"], unit_space: ["number and unit", "numbers and units"],
  range: ["range", "ranges"], small: ["small number", "small numbers"], thousands: ["thousand separator", "thousands separators"],
  percent: ["%", "% signs"], celsius: ["°C", "°C signs"], latin: ["Latin phrase", "Latin phrases"], units: ["unit spelling", "unit spellings"],
  ordinal: ["ordinal", "ordinals"] };
export function describeHouse(fixes) {
  const counts = new Map();
  for (const f of fixes) counts.set(f.rule, (counts.get(f.rule) || 0) + 1);
  return [...counts].map(([rule, n]) => `${n} ${RULE_WORDS[rule][n === 1 ? 0 : 1]}`).join(", ");
}

// ---------------------------------------------------------------------------------------------
// 4. As you type: when a character finishes something the journal writes its own way (not a digit
// or a decimal point, which may go on), that thing in the journal's way, a step of its own (⌘Z or
// Backspace straight after puts back what was typed); and what's pasted, once it's settled
export const houseKey = new PluginKey("houseStyle");
const HOUSE_CHANGES = "houseChanges";

// The changes house style made in this session that are still there: [{from, to, was, rule}]
export const houseChanges = (state) => (houseKey.getState(state) || {}).changes || [];

export function houseStylePlugin(opts) {
  return new Plugin({
    key: houseKey,
    state: {
      init: () => ({ undoable: null, pasted: null, changes: [] }),
      apply(tr, prev, oldState, newState) {
        let { undoable, pasted, changes } = prev;
        if (pasted && tr.docChanged) pasted = { from: tr.mapping.map(pasted.from, -1), to: tr.mapping.map(pasted.to, 1) };
        // (each change kept where it is while it's as house style left it; one typed over is forgotten)
        if (tr.docChanged && changes.length) {
          changes = changes.map((c) => { const r = tr.mapping.mapResult(c.from, 1), e = tr.mapping.mapResult(c.to, -1); return r.deleted || e.deleted ? null : { ...c, from: r.pos, to: e.pos }; })
            .filter((c) => c && c.to >= c.from);
        }
        if (tr.getMeta(HOUSE_CHANGES)) changes = [...changes, ...tr.getMeta(HOUSE_CHANGES)].slice(-300);
        const meta = tr.getMeta(houseKey);
        if (meta) return { undoable, pasted, changes, ...meta };
        undoable = straightAfter(undoable, tr);
        if ((tr.getMeta("paste") || tr.getMeta("uiEvent") === "drop") && tr.docChanged) pasted = { from: tr.mapping.map(oldState.selection.from, -1), to: newState.selection.to };
        return { undoable, pasted, changes };
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        const style = opts.style();
        if (!style || !opts.on() || from !== to || !text || /^\d$/.test(text) || text.length > 1) return false;
        const $p = view.state.doc.resolve(from);
        if (!$p.parent.inlineContent || $p.parent.type === N.title) return false;
        if (text === "." && /\d$/.test($p.parent.textBetween(0, $p.parentOffset, "", OBJ))) return false;   // (a decimal point: the number may go on)
        queueMicrotask(() => {
          const plain = plainAfter(view.state, view.state.selection.from, houseChanges(view.state).filter((c) => c.rule === "latin" || c.rule === "etal").map((c) => c.to));
          if (plain) view.dispatch(plain);
          const st = view.state;
          const at = st.selection.from;
          const $a = st.doc.resolve(at);
          if (!$a.parent.inlineContent) return;
          const start = $a.start();
          const { s, italic } = blockText($a.parent);
          const upTo = at - start;
          // (only what ends at the character just typed, give or take the character itself)
          const cut = italic.slice(0, upTo);
          cut.sup = (italic.sup || []).slice(0, upTo);
          const fixes = findIssues(s.slice(0, upTo), cut, style, { typing: true })
            .filter((f) => (f.last ?? f.end) >= upTo - 1 && (f.last ?? f.end) <= upTo)
            // (a Latin phrase once something follows it: "per se" may be going on to "per seedling")
            .filter((f) => f.rule !== "latin" || f.end < upTo).map((f) => ({ ...f, from: start + f.start, to: start + f.end }));
          const tr = applyHouse(st, fixes);
          if (!tr) return;
          tr.setMeta(houseKey, { undoable: { at: tr.selection.from } });
          view.dispatch(tr);
        });
        return false;
      },
    },
    view() {
      let timer = null, seen = null;
      return {
        update(view) {
          const st = houseKey.getState(view.state);
          if (!st.pasted || st.pasted === seen) return;
          seen = st.pasted;
          clearTimeout(timer);
          timer = setTimeout(() => {
            const cur = houseKey.getState(view.state).pasted;
            if (!cur) return;
            const style = opts.style();
            const tr = (style && opts.on() ? applyHouse(view.state, planHouse(view.state.doc, style, { from: cur.from, to: cur.to, typing: true })) : null) || view.state.tr;
            tr.setMeta(houseKey, { pasted: null, undoable: null });
            view.dispatch(tr);
          }, 450);
        },
        destroy() { clearTimeout(timer); },
      };
    },
  });
}

// Backspace straight after a fix made as you type: puts back what was typed
export function undoHouse(state, dispatch) {
  const st = houseKey.getState(state);
  if (!st || !st.undoable || !state.selection.empty || state.selection.from !== st.undoable.at) return false;
  return undo(state, dispatch);
}
