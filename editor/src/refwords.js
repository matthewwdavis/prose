// A reference to anything but a figure, read back from its words (22 Dec 2026): what refedit.js links a
// reference edited in place to. Figures are read by figrefs.js, panel letters and all.
//
// The kinds (every one a cross-reference can point to, by its target's id):
//   figure    fig-, sfig-, efig-: figrefs.js
//   table     tbl-, stbl-: "Table 2", "Supplementary Table 4", "Table S4", "S4 Table", "Extended Data Table 1"
//   equation  eq-, seq-: "equation (3)", "equation (S3)"; "Eq. 3" and "Equation 3" typed too
//   data      sdata-: a data file of the supplement, "Supplementary Data 3", "Additional file 3"
//   heading   sec-, snote-: "Section 2.3", "Chapter 3", "Supplementary Note 2", a heading's words, its
//             number alone, or the page it's on
// The words are the journal's own (numbering.js suppSpec) or the usual ones. Which part a number is in
// goes by the words as they're typed (a supplementary word, or the S of "S4"), never by what's there:
// "Table 7" never means Supplementary Table 7.

import { Transform } from "prosemirror-transform";
import { schema } from "./schema.js";
import { computeNumbers, idKind, itemKind, suppSpec, xrefLabel } from "./numbering.js";
import { inSupplement } from "./supplement.js";

const N = schema.nodes;

const GROUP = { fig: "figure", sfig: "figure", efig: "figure", tbl: "table", stbl: "table", etbl: "table", eq: "equation", seq: "equation", sdata: "data", sec: "heading", snote: "heading" };
export const groupOfKind = (kind) => GROUP[kind] || null;
export const refGroup = (id) => groupOfKind(idKind(id));
// (as the menus and notes name them)
export const NOUN = { figure: "figure", table: "table", equation: "equation", data: "data file", heading: "heading" };
export const TITLE = { figure: "Figure", table: "Table", equation: "Equation", data: "Data File", heading: "Heading" };

// ---------------------------------------------------------------------------------------------
// 1. The words before a number. Each: {kind, plural, sure, after, re}; re matches from the start, up
// to the number; after: the words after it (PLOS's "S1 Table"); needS: only with the S before the number
const SP = "[ \\u00A0]";
const SUPP = `(?:[Ss]upplementary|[Ss]upplemental|[Ss]uppl\\.|[Ss]upporting${SP}[Ii]nformation|SI${SP}Appendix,?)${SP}+`;
// (as written, either case at each word's start, any space)
const asTyped = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/(^|[ \u00A0])(\p{L})/gu, (_m, a, c) => `${a}[${c.toUpperCase()}${c.toLowerCase()}]`).replace(/[ \u00A0]+/g, `${SP}+`);
const USUAL = [
  { kind: "tbl", re: `(${SUPP}|[Ee]xtended${SP}+[Dd]ata${SP}+)?(?:[Tt]able|[Tt]ab\\.)(s?)${SP}*` },
  { kind: "eq", re: `(${SUPP})?(?:[Ee]quation|[Ee]q)(s?)\\.?${SP}*` },
  { kind: "sdata", re: `(${SUPP})?[Dd]ata(?:${SP}*[Ss]et(s?)|${SP}+[Ff]ile(s?))?${SP}*` },
  { kind: "snote", re: `(${SUPP})?[Nn]ote(s?)${SP}*` },
  { kind: "sec", re: `()(?:[Ss]ection|[Cc]hapter)(s?)${SP}*` },
].map((w) => ({ ...w, usual: true, after: "", re: new RegExp(w.re, "uy") }));

function wordings() {
  const out = [...USUAL];
  for (const [kind, key] of [["stbl", "tbl"], ["etbl", "extended_tbl"], ["sdata", "data"], ["snote", "note"]]) {
    const spec = suppSpec(key);
    if (!spec) continue;
    const same = spec.one[0] === spec.many[0];
    for (const [form, [before, after]] of [["label", spec.one], ["plural", spec.many]]) {
      // (nothing before the number: PLOS's, whose first of several is "S1" alone, the words after the last)
      out.push({ kind, form, same, after: form === "plural" && !before ? "" : after, bare: !before,
        // (the S told apart from the main text's "Table 4" only where nothing else does)
        needS: spec.s && (!before || /^tables?[ \u00A0]*$/i.test(before)), re: new RegExp(asTyped(before.trimEnd()) + (before ? `${SP}*` : ""), "uy") });
    }
  }
  return out;
}

// The number at i: {s, num, end}; odd: letters and digits that are no number ("4abc"); or null
function numberAt(text, i) {
  const at = (re) => { re.lastIndex = i; return re.exec(text); };
  let m = at(/(S?)(\d+(?:\.\d+)*)(?=[a-zA-Z](?![\p{L}\p{N}])|[^\p{L}\p{N}]|$)/uy);
  if (m) return { s: !!m[1], num: m[2], end: i + m[0].length };
  m = at(/S?\d[\p{L}\p{N}]*/uy);
  return m ? { s: false, num: null, end: i + m[0].length } : null;
}

// A number at i, in an equation's brackets (or not, "Eq. 3"), the closing one typed yet or not
function bracketed(text, i, kind) {
  const open = kind === "eq" && text[i] === "(";
  const n = numberAt(text, i + (open ? 1 : 0));
  if (!n) return null;
  const closed = open && text[n.end] === ")";
  return { ...n, end: n.end + (closed ? 1 : 0), closed };
}

// Words and a number at the start of `text`: {kind, num (null: letters among its digits), form, end,
// closed} or null. kind: what the reference was (numbering.js itemKind), or null
export function readNumbered(text, { kind = null, form = "label" } = {}) {
  let best = null;
  for (const w of wordings()) {
    w.re.lastIndex = 0;
    const m = w.re.exec(text);
    if (!m) continue;
    const n = bracketed(text, m[0].length, w.kind);
    if (!n || (w.needS && !n.s)) continue;
    // (BMC's "Additional file 1: Table S3" isn't data file 1)
    if (w.kind === "sdata" && text[n.end] === ":") continue;
    let k = w.kind, end = n.end, closed = n.closed;
    if (w.usual && (k === "tbl" || k === "eq")) k = /^extended/i.test(m[1] || "") ? "etbl" : m[1] || n.s ? (k === "tbl" ? "stbl" : "seq") : k;
    if (w.after) {
      // (its words after the number, as far as they're typed, when that's what it was; else whole)
      const rest = text.slice(end);
      if (rest.startsWith(w.after) && !/^\p{L}/u.test(rest.slice(w.after.length))) { end += w.after.length; closed = true; }
      else if (k === kind && w.after.startsWith(rest)) end = text.length;
      else continue;
    } else if (w.bare && !(k === kind && form === "plural")) continue;
    const plural = w.usual ? m.slice(2).some((x) => x === "s") : w.form === "plural" && (!w.same || form === "plural");
    if (!best || end > best.end) best = { kind: k, num: n.num, form: plural && k !== "sec" ? "plural" : "label", end, closed, chapter: k === "sec" ? /^chapter/i.test(m[0]) : null };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// 2. What the document has

// Its headings with their numbers and words, those never referred to (no id yet) too:
// [{pos, node, id, num, text, chapter, note, supp}]. Not kept for the document: showing one version, or
// switching journals, numbers the same document differently
export function headingsOf(doc) {
  const found = [];
  doc.descendants((n, pos) => {
    if (n.type === N.heading) { if (n.textContent.trim()) found.push({ pos, node: n }); return false; }
    return n.type === N.supplement || n.type === N.landscape || n.type === N.blockquote;   // (as the cross-reference dialog lists them)
  });
  const tr = new Transform(doc);
  for (const h of found) if (!h.node.attrs.id) tr.setNodeMarkup(h.pos, null, { ...h.node.attrs, id: `new-${h.pos}` }, h.node.marks);
  const nums = computeNumbers(tr.doc);
  const out = [];
  for (const h of found) {
    const id = h.node.attrs.id || `new-${h.pos}`, sec = nums.sec.get(id);
    if (sec) out.push({ ...h, id: h.node.attrs.id || null, num: sec.num, text: sec.text, chapter: sec.chapter, note: nums.snote.get(id) ?? null, supp: inSupplement(doc, h.pos) });
  }
  return out;
}

// What a number names, of its own kind: {id} or {heading} (one with no id yet), or null
function find(doc, r) {
  if (r.num === null) return null;
  const nums = computeNumbers(doc);
  if (r.kind === "sec" || r.kind === "snote") {
    const h = headingsOf(doc).find((x) => (r.kind === "snote" ? String(x.note) === r.num : x.num === r.num && (r.chapter === null || r.chapter === !!x.chapter)));
    if (h) return h.id ? { id: h.id } : { heading: h };
  }
  // (the other file's too: a supplement kept apart)
  for (const [id, n] of nums[r.kind === "sec" ? "" : r.kind] || []) if (String(n) === r.num) return { id };
  return null;
}

const plain = (s) => s.replace(/[\s\u00A0]+/g, " ").trim().toLowerCase();
const endsThere = (rest) => !/^[\p{L}\p{N}]/u.test(rest);

// The heading whose words `text` starts with (the longest): {heading, end} or null
function byWords(doc, text) {
  let best = null;
  for (const h of headingsOf(doc)) {
    const re = new RegExp(`${asTyped(h.text)}`, "iuy"), m = re.exec(text);
    if (m && endsThere(text.slice(m[0].length)) && (!best || m[0].length > best.end)) best = { heading: h, end: m[0].length };
  }
  return best;
}

// Whether a reference reads as its heading's words ("Methods"), not a number or a page
function wordy(node, nums) {
  const { target, form } = node.attrs, h = refGroup(target) === "heading" && nums.sec.get(target);
  if (!h || form === "page") return false;
  return idKind(target) === "snote" ? !suppSpec("note") || !nums.snote.has(target) : form === "text" || !h.num;
}

// ---------------------------------------------------------------------------------------------
// 3. The text of a reference that was edited (node: as it was), or of one whose link was removed (kind:
// what the text around says it is). null: ordinary words now. Else {end: how much of the text is it}
// and one of
//   attrs     the cross-reference it is now (heading: the one to give an id, with none yet)
//   none      nothing's there of that number: "number", or "empty" (no number), "words" (no heading so named), "page"
export function readRef(doc, text, { node = null, kind = null } = {}) {
  const nums = computeNumbers(doc);
  const form = node ? node.attrs.form : "label";
  if (node) kind = itemKind(node.attrs.target, nums);
  const label = node ? xrefLabel(node.attrs.target, nums, form) : "", words = !!node && wordy(node, nums);
  const shown = text.trimEnd();
  if (!shown) return null;
  const linked = (to, end, how) => ({ end, attrs: { target: to.id || (to.heading && to.heading.id), form: how }, heading: to.heading && !to.heading.id ? to.heading : null });
  // As it was: the same reference
  if (label && !label.includes("??") && text.startsWith(label) && !/^(?:\p{N}|\.\p{N}|[\p{L}\p{N}]{2})/u.test(text.slice(label.length)) && (!words || endsThere(text.slice(label.length)))) {
    return { end: label.length, attrs: { ...node.attrs } };
  }
  if (form === "page") return { end: shown.length, none: "page" };
  const byNumber = (r) => {
    const to = find(doc, r);
    return to ? linked(to, r.end, r.form) : { end: r.end, none: "number", kind: r.kind, num: r.num };
  };
  // Its number not typed yet: only its words left ("Additional file 1: Table S")
  const digits = words ? -1 : label.search(/\d[\d.]*[^\d]*$/);
  if (digits >= 0 && shown.length <= digits && label.startsWith(shown)) return { end: shown.length, none: "empty" };
  // The number alone: a later one of a list ("Tables 2 and 3"), its kind the reference's
  if (form === "number" || (!node && kind)) {
    const base = { stbl: "tbl", etbl: "tbl", seq: "eq" }[kind] || kind;
    const n = words ? null : bracketed(text, 0, base);
    if (n) {
      const k = kind === "tbl" && n.s ? "stbl" : base === "eq" ? (n.s ? "seq" : "eq") : kind;
      return byNumber({ ...n, kind: k, form: "number", chapter: null });
    }
  }
  const r = form === "number" ? null : readNumbered(text, { kind, form });
  if (r) return byNumber(r);
  // A heading's words
  if (groupOfKind(kind) === "heading" || !kind) {
    const w = byWords(doc, text);
    if (w && (node || w.end === shown.length)) return linked(w, w.end, w.heading.num || form === "text" ? "text" : "label");
    if (words) return { end: shown.length, none: "words" };
  }
  return digits < 0 && label.startsWith(shown) ? { end: shown.length, none: "empty" } : null;
}

// Whether what's typed goes on past the reference: its number, then a space, a bracket, a comma; a
// heading's words, then something that no heading goes on with
export function goneOn(doc, text, node) {
  const nums = computeNumbers(doc);
  if (wordy(node, nums) && !readNumbered(text)) {
    return /[^\p{L}\p{N}]$/u.test(text) && !headingsOf(doc).some((h) => plain(h.text).startsWith(plain(text)) && plain(h.text) !== plain(text));
  }
  const kind = itemKind(node.attrs.target, nums);
  const base = { seq: "eq" }[kind] || kind;
  const r = node.attrs.form === "number" || node.attrs.form === "page" ? bracketed(text, 0, base) : readNumbered(text, { kind, form: node.attrs.form });
  if (!r) return false;
  const rest = text.slice(r.end);
  return (base === "eq" && r.closed) || /^(?:[a-zA-Z]?[^\p{L}\p{N}.]|\.[^\p{N}])/u.test(rest);
}

// ---------------------------------------------------------------------------------------------
// 4. What text whose link was removed is a reference to: its kind (numbering.js), "figure", or
// "heading". A number alone goes by the list it's in: "Tables 2 and 3" (before: the text before it,
// references as they read; after: PLOS's words after the last)
export function kindOfText(text, before = "", after = "") {
  if (!/^\(?S?\d[\d.]*\)?$/.test(text.trim())) {
    const r = readNumbered(text.trim());
    if (r) return r.kind;
    return /\bfigs?(?:ures?)?\b/i.test(text) ? "figure" : "heading";
  }
  const NUM = "\\(?S?\\d+(?:\\.\\d+)*[a-z]?\\)?", JOIN = `(?:,${SP}?(?:and${SP}|&${SP})?|${SP}(?:and|&|or|to)${SP}|${SP}?[–-]${SP}?)`;
  const WORDS = "([Ff]ig(?:ure)?s?|[Tt]ables?|[Ee]q(?:uation)?s?|[Dd]ata(?:sets?)?|[Ff]iles?|[Nn]otes?|[Ss]ections?|[Cc]hapters?|[Tt]exts?)";
  const m = new RegExp(`(?<![\\p{L}\\p{N}])((?:${SUPP}|[Ee]xtended${SP}+[Dd]ata${SP}+)?)${WORDS}\\.?${SP}*(?:${NUM}${JOIN})+$`, "u").exec(before)
    || new RegExp(`^()(?:${JOIN}${NUM})*${SP}${WORDS}(?!\\p{L})`, "u").exec(after);
  if (!m) return "figure";
  const w = m[2].toLowerCase();
  if (w.startsWith("fig")) return "figure";
  const supp = !!m[1] || /S/.test(text);
  if (w.startsWith("table")) return /^extended/i.test(m[1]) ? "etbl" : supp ? "stbl" : "tbl";
  if (w.startsWith("eq")) return supp ? "seq" : "eq";
  return w.startsWith("data") || w.startsWith("file") ? "sdata" : w.startsWith("note") || w.startsWith("text") ? "snote" : "sec";
}
