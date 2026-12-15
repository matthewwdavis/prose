// Numbers as the document stands: figures, tables and equations in order, references in the
// order they're first cited (Nature's numbered style). The typeset pages number the same way. In a
// dissertation (numberingStyle.byChapter) they go by chapter: Figure 2.3, and each chapter's
// references numbered from 1 for its own reference list.

import { isBackMatter } from "./headings.js";
import { sectionMarks } from "./structure.js";
import { allLeftOut } from "./leaveout.js";
import { viewOf } from "./versionmarks.js";

// (set by the app) byChapter: a dissertation's; extended: the journal's supplementary figures are
// its Extended Data figures (Nature, whose Supplementary Information holds no figures); headings:
// headings are numbered (Layout ▸ Numbered Headings); suppRefs: how the supplement's references are
// numbered ("own": from 1, its own list; "continue": on from the main text's, Nature; "main": in the
// main text's list, Science); dataAfterFile: data files numbered after the supplement's own file
// (Genome Biology's Additional file 2, 3… after Additional file 1); linked: the items of the other
// file of a manuscript and its supplement kept apart ([{id, kind, number, title}])
// extendedTables: the journal names Extended Data tables too (Nature's "Extended Data Table 1"; without
// them an Extended Data table is one of its supplementary tables)
export const numberingStyle = { byChapter: false, extended: false, extendedTables: false, siExtended: false, headings: false, suppRefs: "own", dataAfterFile: false, linked: [] };

// A chapter starts at each numbered Heading 1 (not front or back matter)
const startsChapter = (node) => node.type.name === "heading" && node.attrs.level === 1 && !node.attrs.unnumbered && !isBackMatter(node.textContent);

// The kind of an item by its id: fig, tbl, eq (the main text's), sfig, stbl, seq, sdata, snote (the
// Supplementary Information's), sec (a heading). A figure's or table's number can be of another kind
// than its id says (a figure placed under a "Supplementary Figures" heading, or set Supplementary
// itself): computeNumbers' kindOf has the kind it's numbered as.
export const idKind = (id) => String(id || "").split("-")[0];

// Which part a figure or table belongs to (Matthew's decision, 2026-12-09): its own setting (a
// figure's or table's `part`: "main", "supp" or "extended"), else the section it's under (a heading
// naming a supplementary part: "Supplementary Information", "Supplementary Figures", "Supporting
// Information", "SI Appendix", "Extended Data"…), else the Supplementary Information it's in, else the
// main text. Each part is numbered on its own, from 1, and named as the journal names it; a journal
// without Extended Data takes Extended Data items as its supplementary ones. The filter
// (prose/filters/prose.lua) takes the numbers and kinds from here (prose-numbers).
export const PARTS = ["main", "supp", "extended"];
const FIGTBL = new Set(["fig", "sfig", "efig", "tbl", "stbl", "etbl"]);
const ED_HEADING = /^extended\s+data\b/i;
// (the whole supplementary part by one of its names: as the Supplementary Information itself, whose
// figures are Nature's Extended Data figures; a heading naming its figures, tables, methods… makes
// them supplementary ones)
const SI_HEADING = /^(?:(?:supplementary|supplemental|supporting)(?:\s+(?:information|materials?|online\s+material))?|si(?:\s+appendix)?|electronic\s+supplementary\s+(?:material|information)|additional\s+files?(?:\s+\d+)?)$/i;
const SUPP_HEADING = /^(?:supplementary|supplemental|supporting|electronic\s+supplementary|si\s+appendix)\b/i;
// A heading's text as a section name: numbering before it ("S1.", "2.3") and its stops after it taken off
const sectionName = (text) => String(text || "").trim().replace(/^[A-Z]?\d+(?:\.\d+)*[.):]?\s+/, "").replace(/[\s.:]+$/, "");
// The part a heading's section is ("supp", "extended", "si": the whole supplementary part), or null
// (a section of the main text)
export function headingPart(text) {
  const name = sectionName(text);
  if (ED_HEADING.test(name)) return "extended";
  if (SI_HEADING.test(name)) return "si";
  if (SUPP_HEADING.test(name)) return "supp";
  return null;
}
// A heading's text as it reads now: its tracked deletions left out
const shownText = (node) => {
  let t = "";
  node.forEach((c) => { if (c.isText && !c.marks.some((m) => m.type.name === "deletion")) t += c.text; });
  return t;
};
// The map an item of a part is numbered in: fig/sfig/efig, tbl/stbl/etbl. "extended": Extended Data
// where the journal has it (numberingStyle.extended: Nature, bioRxiv, General, your own journals),
// else supplementary. "si": in the Supplementary Information with no part of its own (Nature's
// figures there are its Extended Data figures, as before: numberingStyle.siExtended)
export function mapFor(type, part) {
  const ed = numberingStyle.extended;
  if (type === "figure") return part === "main" ? "fig" : (part === "extended" && ed) || (part === "si" && numberingStyle.siExtended) ? "efig" : "sfig";
  return part === "main" ? "tbl" : part === "extended" && ed && numberingStyle.extendedTables ? "etbl" : "stbl";
}

// A supplementary note: a heading at the supplement's top level, not set unnumbered, not naming a
// group of items (Supplementary Figures, Methods…). The filter has the same list
// (prose/filters/prose.lua, GROUP_HEADING): keep them alike.
const GROUP_HEADING = new Set(["supplementary figures", "supplementary tables", "supplementary methods", "supplementary notes",
  "supplementary text", "supplementary references", "supplementary data", "supplemental figures", "supplemental tables",
  "supplemental methods", "supplemental references", "supplementary information", "supplemental information",
  "supporting information", "materials and methods", "methods", "figures", "tables", "references", "contents"]);
export const isNote = (node, topLevel) => node.attrs.level === topLevel && !node.attrs.unnumbered
  && !GROUP_HEADING.has(node.textContent.trim().toLowerCase().replace(/[\s.:]+$/, ""));

export function computeNumbers(source) {
  const doc = viewOf(source);   // (the version shown: what's in other versions only takes no number, versionmarks.js)
  const byChapter = numberingStyle.byChapter;
  const fig = new Map(), tbl = new Map(), eq = new Map(), cite = new Map(), note = new Map();
  // (the Supplementary Information's, numbered on their own; efig: Nature's Extended Data figures;
  // sec: headings, {num, text, chapter})
  const sfig = new Map(), stbl = new Map(), seq = new Map(), sdata = new Map(), efig = new Map(), etbl = new Map(), snote = new Map(), sec = new Map();
  const maps = { fig, tbl, eq, sfig, stbl, seq, sdata, efig, etbl, snote };
  // (each figure's and table's kind as numbered: fig, sfig, efig, tbl, stbl, etbl; its part: main,
  // supp, extended, si)
  const kindOf = new Map(), partOf = new Map(), sectionOf = new Map();
  let chapter = 0;
  let count = { fig: 0, tbl: 0, eq: 0 };
  const scount = { sfig: 0, stbl: 0, seq: 0, sdata: 0, efig: 0, etbl: 0, snote: 0 };
  // (the sections open where the walk is: [{level, part}], the innermost last; the Supplementary
  // Information starts them afresh. Not in a dissertation, which numbers by chapter)
  let sections = [];
  const sectionPart = () => { for (let i = sections.length - 1; i >= 0; i--) if (sections[i].part) return sections[i].part; return null; };
  let chapterCite = new Map();
  const citeBy = [[0, chapterCite]];   // [where a chapter starts, its references' numbers]
  const label = (n) => (byChapter ? `${chapter}.${n}` : n);
  const heads = [0, 0, 0];
  let suppEnd = -1, suppLevel = 9;
  // (a part the journal doesn't use is left out of its pages: nothing in it counted)
  const unused = [...sectionMarks(doc)].filter(([, m]) => m.use === "unused").map(([pos, m]) => [pos, m.end]);
  // (the items left out: still in the document, so their references are never taken by another item, standingTarget)
  const leftOut = new Set();
  doc.descendants((node, pos) => {
    // (a tracked deletion, and what's left out (leaveout.js), take no number: those after number as if they weren't there)
    const out = node.marks.some((m) => m.type.name === "leftout") || (node.type.name === "heading" && allLeftOut(node));
    if (out) {
      if (node.attrs.id) leftOut.add(node.attrs.id);
      node.descendants((n) => { if (n.attrs.id) leftOut.add(n.attrs.id); return true; });
      // (a heading left out still ends the section before it and names its own: "Supplemental
      // tables", left out, after "Extended data figures" makes the tables under it supplementary)
      if (node.type.name === "heading" && !byChapter && !node.marks.some((m) => m.type.name === "deletion")) {
        const level = node.attrs.level || 1;
        while (sections.length && sections[sections.length - 1].level >= level) sections.pop();
        sections.push({ level, part: headingPart(shownText(node)) });
      }
    }
    if (out || node.marks.some((m) => m.type.name === "deletion")) return false;
    if (unused.some(([a, b]) => pos >= a && pos < b)) return false;
    if (byChapter && startsChapter(node) && pos > suppEnd) {
      chapter++;
      count = { fig: 0, tbl: 0, eq: 0 };
      chapterCite = new Map();
      citeBy.push([pos, chapterCite]);
    }
    const inSupp = pos < suppEnd;
    const id = node.attrs && node.attrs.id;
    switch (node.type.name) {
      case "supplement":
        suppEnd = pos + node.nodeSize;
        sections = [];
        node.forEach((c) => {
          if (c.type.name === "heading") suppLevel = Math.min(suppLevel, c.attrs.level);
          // (Genome Biology: anything but data files makes Additional file 1, so data files start at 2)
          if (numberingStyle.dataAfterFile && c.type.name !== "data_file" && c.content.size) scount.sdata = 1;
        });
        // (its references from 1, for a list of its own)
        if (numberingStyle.suppRefs === "own" && !byChapter) { chapterCite = new Map(); citeBy.push([pos, chapterCite]); }
        break;
      case "supplement_link":
        for (const it of node.attrs.items || []) if (maps[it.kind] && it.id) { maps[it.kind].set(it.id, it.number); if (FIGTBL.has(it.kind)) kindOf.set(it.id, it.kind); }
        return false;
      case "figure":
      case "table_figure": {
        if (!id) break;
        // (its part: its own setting, the section it's under, the Supplementary Information it's in
        // (an sfig-/stbl- id), else the main text; a dissertation's as before: by the id alone)
        const si = idKind(id) === "sfig" || idKind(id) === "stbl";
        const own = !byChapter && PARTS.includes(node.attrs.part) && !(si && node.attrs.part === "main") ? node.attrs.part : null;
        const part = own || (!byChapter && sectionPart()) || (si ? "si" : "main");
        const k = mapFor(node.type.name, part);
        if (k === "fig" || k === "tbl") maps[k].set(id, label(++count[k]));
        else maps[k].set(id, ++scount[k]);
        kindOf.set(id, k);
        partOf.set(id, part);
        sectionOf.set(id, (!byChapter && sectionPart()) || (si ? "si" : "main"));   // (what it'd be with no setting of its own)
        break;
      }
      case "math_display":
        if (id) { if (idKind(id) === "seq") seq.set(id, ++scount.seq); else eq.set(id, label(++count.eq)); }
        break;
      case "data_file": if (id) sdata.set(id, ++scount.sdata); break;
      case "heading": {
        if (!byChapter) {
          const level = node.attrs.level || 1;
          while (sections.length && sections[sections.length - 1].level >= level) sections.pop();
          sections.push({ level, part: headingPart(shownText(node)) });
        }
        if (inSupp) {
          if (isNote(node, suppLevel)) { scount.snote++; if (id) snote.set(id, scount.snote); }
          if (id) sec.set(id, { num: "", text: node.textContent.trim(), chapter: false, level: node.attrs.level });
          break;
        }
        // (numbered as the pages number them; a dissertation's chapters, at least)
        let num = "";
        if (!node.attrs.unnumbered && !isBackMatter(node.textContent)) {
          const l = Math.min(Math.max(node.attrs.level, 1), 3);
          heads[l - 1]++;
          for (let i = l; i < 3; i++) heads[i] = 0;
          num = heads.slice(0, l).join(".");
        }
        if (id) sec.set(id, { num: numberingStyle.headings || (byChapter && node.attrs.level === 1) ? num : "", text: node.textContent.trim(),
          chapter: byChapter && node.attrs.level === 1 && !!num, level: node.attrs.level });
        break;
      }
      case "citation":
        for (const k of node.attrs.keys) {
          if (!cite.has(k)) cite.set(k, cite.size + 1);
          if (!chapterCite.has(k)) chapterCite.set(k, chapterCite.size + 1);
        }
        break;
      case "footnote": note.set(pos, note.size + 1); break;
      default: break;
    }
    return true;
  });
  // (the other file's items: a manuscript's supplement kept apart, or the manuscript a supplement belongs to)
  for (const it of numberingStyle.linked || []) {
    if (maps[it.kind] && it.id && !maps[it.kind].has(it.id)) { maps[it.kind].set(it.id, it.number); if (FIGTBL.has(it.kind) && !kindOf.has(it.id)) kindOf.set(it.id, it.kind); }
  }
  // (by chapter, or a supplement with its own list: the reference numbers where a position is)
  const citeAt = citeBy.length > 1 ? (pos) => { let m = citeBy[0][1]; for (const [start, map] of citeBy) if (start <= pos) m = map; return m; }
    : byChapter ? () => citeBy[0][1] : null;
  return { fig, tbl, eq, sfig, stbl, seq, sdata, efig, etbl, snote, sec, cite, note, citeAt, leftOut, kindOf, partOf, sectionOf };
}

// The kind a figure or table is numbered as (fig, sfig, efig, tbl, stbl, etbl), else its id's
export const itemKind = (id, nums) => (nums && nums.kindOf && nums.kindOf.get(id)) || idKind(id);
// Whether an item is numbered as a supplementary one (Extended Data's included)
export const isSuppKind = (k) => ["sfig", "stbl", "efig", "etbl", "seq", "sdata", "snote"].includes(k);

// Every numbered item's number, by id: what a part of the document exported alone needs to number
// what it refers to in the other part (pandoc.js's opts.numbers)
export function numberTable(nums) {
  const out = {};
  for (const k of ["fig", "tbl", "eq", "sfig", "stbl", "seq", "sdata", "efig", "etbl", "snote"]) for (const [id, n] of nums[k] || []) out[id] = `${k}:${n}`;
  for (const [id, h] of nums.sec || []) out[id] = `sec:${h.num}`;
  return out;
}

// The journal's (set by the app): its legends' label and bar, and how its text names figures: ref,
// refs (singular and plural, which can differ from the legends': MBE's legends say Figure, its text
// Fig.), start (spelled out at a sentence's start, as Nature has "Figure 4c illustrates") and
// outside (outside parentheses, as Genome Research has "Figure 2" against "(Fig. 2C)")
export const labelStyle = { fig: "Fig.", bar: true, ref: null, refs: null, start: null, outside: null, supp: null, pageOf: null };

// How a journal names supplementary items (Nature's, until the app sets the journal's: prose/journals.py
// SUPPLEMENT): for figures, tables, equations, data files, notes and Extended Data figures, the words
// before and after the number in the text, one and several ([before, after]), whether the number is
// written S3, and the legend's own words
export const DEFAULT_SUPP = {
  fig: { one: ["Supplementary Fig. ", ""], many: ["Supplementary Figs. ", ""], s: false, legend: ["Supplementary Figure ", ""] },
  tbl: { one: ["Supplementary Table ", ""], many: ["Supplementary Tables ", ""], s: false, legend: ["Supplementary Table ", ""] },
  eq: { one: ["equation (", ")"], many: ["equations (", ")"], s: true, legend: ["", ""] },
  data: { one: ["Supplementary Data ", ""], many: ["Supplementary Data ", ""], s: false, legend: ["Supplementary Data ", ""] },
  note: { one: ["Supplementary Note ", ""], many: ["Supplementary Notes ", ""], s: false, legend: ["Supplementary Note ", ""] },
  extended: { one: ["Extended Data Fig. ", ""], many: ["Extended Data Figs. ", ""], s: false, legend: ["Extended Data Fig. ", ""] },
  extended_tbl: { one: ["Extended Data Table ", ""], many: ["Extended Data Tables ", ""], s: false, legend: ["Extended Data Table ", ""] },
};
const SUPP_KEY = { sfig: "fig", stbl: "tbl", seq: "eq", sdata: "data", snote: "note", efig: "extended", etbl: "extended_tbl" };
// (false: the journal has none, as notes it doesn't number: they're named by their headings)
export const suppSpec = (key) => (labelStyle.supp && key in labelStyle.supp ? labelStyle.supp[key] : DEFAULT_SUPP[key]) || null;
export const suppNumber = (spec, n) => (n === "??" ? n : `${spec.s ? "S" : ""}${n}`);

// A supplementary item as the text names it: form "label" (Supplementary Fig. 3, fig. S3, S3 Fig),
// "plural" (the first of several), "number" (S3, a later one); key: fig, tbl, eq, data, note, extended
export function suppLabel(key, n, form = "label") {
  const spec = suppSpec(key) || DEFAULT_SUPP[key];
  const num = suppNumber(spec, n);
  if (key === "eq") return form === "number" ? `(${num})` : `${form === "plural" ? "equations" : "equation"} (${num})`;
  if (form === "number") return num;
  const [before, after] = form === "plural" ? spec.many : spec.one;
  if (form === "plural" && after) return num;   // (a form with words after the numbers: they follow the last, as text)
  return `${before}${num}${after}`;
}

// A supplementary item's legend label (Supplementary Figure 3, Fig. S3, S3 Fig), without the bar or stop
export function suppLegend(key, n) {
  const spec = suppSpec(key) || DEFAULT_SUPP[key];
  const [before, after] = spec.legend || spec.one;
  return `${before}${suppNumber(spec, n)}${after}`.trim();
}

// A figure's or table's label as its legend has it, in the journal's words: "Fig. 3", "Table 2",
// "Supplementary Figure 1", "Fig. S2", "S1 Table", "Extended Data Fig. 1"; "" with no number
export function itemLabel(id, nums) {
  const st = suppTarget(id, nums);
  if (st) return st[1] === "??" ? "" : suppLegend(st[0], st[1]);
  if (nums.fig.has(id)) return `${labelStyle.fig || "Figure"} ${nums.fig.get(id)}`;
  if (nums.tbl.has(id)) return `Table ${nums.tbl.get(id)}`;
  return "";
}

// What an item's id names in the numbers: [the label key, its number] for a supplementary one, else null
export function suppTarget(target, nums) {
  // (a figure or table: the kind it's numbered as, whatever its id says)
  const k = nums && nums.kindOf && nums.kindOf.get(target);
  if (k) return SUPP_KEY[k] ? [SUPP_KEY[k], nums[k].get(target)] : null;
  const kind = idKind(target);
  if (!SUPP_KEY[kind] || kind === "efig" || kind === "etbl") return null;
  if (kind === "sfig" && nums.efig && nums.efig.has(target)) return ["extended", nums.efig.get(target)];
  const map = nums[kind];
  return [SUPP_KEY[kind], map && map.has(target) ? map.get(target) : "??"];
}

// A heading as a cross-reference names it: "label" (Chapter 3, Section 2.3, else its text), "text",
// "number" (2.3, else its text) or "page"
export function headingLabel(target, nums, form = "label") {
  const h = nums.sec && nums.sec.get(target);
  if (!h) return "??";
  if (form === "page") return labelStyle.pageOf ? String(labelStyle.pageOf(target) ?? "?") : "?";
  if (form === "text") return h.text;
  if (form === "number") return h.num || h.text;
  if (h.chapter) return `Chapter ${h.num}`;
  return h.num ? `Section ${h.num}` : h.text;
}

// A label's plural: Fig. → Figs., Fig → Figs, Figure → Figures
export const pluralLabel = (label) => (label.endsWith(".") ? `${label.slice(0, -1)}s.` : `${label}s`);

// Where a place in a block's text stands: {start: at a sentence's start, paren: inside parentheses}
const ABBREV = /(?:\bet al|\be\.g|\bi\.e|\bcf|\bvs|\bca|\bapprox|\bFigs?|\bfigs?|\brefs?|\bEqs?|\bNo|\bSuppl|\bDr|\bMr|\bMs|\bSt)\.$/i;
export const abbreviation = (text) => ABBREV.test(text);

export function textPlace(s, at) {
  let i = at - 1;
  while (i >= 0 && /[  "“‘'(\[]/.test(s[i])) i--;
  const start = i < 0 || (/[.!?]/.test(s[i]) && !ABBREV.test(s.slice(Math.max(0, i - 8), i + 1)));
  let depth = 0, paren = false;
  for (let j = at - 1; j >= 0; j--) {
    if (s[j] === ")") depth++;
    else if (s[j] === "(") { if (depth === 0) { paren = true; break; } depth--; }
  }
  return { start, paren };
}

// The label a place takes: [singular, plural] pairs from the forms (start, outside), else the text's own
export function placedLabel({ fig, figs, start = null, outside = null }, place, plural) {
  const pick = (pair) => pair[plural ? 1 : 0];
  if (place && place.start && start) return pick(start);
  if (place && !place.paren && outside) return pick(outside);
  return plural ? figs : fig;
}

// References to an item that's gone (a placeholder figure deleted and the real one put in as a new
// figure; lostrefs.js): the number each item last had, kept as the document changes (rememberNumbers,
// after each change) and with the document (pandoc.js: prose-xref-numbers). A reference whose item
// is gone stands for the item put in its place: the one that has that number now, and ?? when none has.
// {numbers: target id -> "fig:2"}
// An item deleted while the document is open also has the items of its kind that were there then
// remembered (gone: target id -> [ids], kept with the document as prose-xref-gone): its number may
// fall to one of them as the rest renumber (Fig. 3 becomes Fig. 2), which is no replacement for it,
// so its references never stand for one of them: they show ?? (in the session, after opening again,
// in the pages and exports: prose.lua standing) until a figure put in after the deletion has the
// number, which takes them (and is made theirs for good on the next open, lostrefs.js inferLost).
// A deletion with no record (a document saved before prose kept them) stands for whatever has the
// number. known: the items seen in the document since it was opened
// An item left out (leaveout.js) shows ?? as a deleted one does, but it's still there: its references
// never stand for another item, nor are pointed at one on open (lostrefs.js inferLost), and its number
// isn't kept (leftOut: its id, as the document last had it, for the copy exports are made from)
export const xrefMemory = { numbers: new Map(), gone: new Map(), known: new Set(), leftOut: new Set() };
const REMEMBERED = ["fig", "tbl", "eq", "sfig", "stbl", "seq", "sdata"];
// (a supplementary figure is numbered as an Extended Data figure in Nature)
const mapsFor = (kind, nums) => (kind === "sfig" ? [nums.sfig, nums.efig] : [nums[kind]]);
// (what an item is: a figure, table, equation or data file, whatever part it's numbered in)
const BASE = { fig: "fig", sfig: "fig", efig: "fig", tbl: "tbl", stbl: "tbl", etbl: "tbl", eq: "eq", seq: "eq", sdata: "sdata" };
// An item's kind as remembered: the kind it's numbered as (fig, sfig, efig, tbl, stbl, etbl, eq, seq,
// sdata); an Extended Data figure in the Supplementary Information as its id says, sfig, as always
function memKind(id, nums) {
  const k = nums.kindOf && nums.kindOf.get(id);
  if (k) return k === "efig" && idKind(id) === "sfig" ? "sfig" : k;
  const ik = idKind(id);
  if (!REMEMBERED.includes(ik)) return null;
  for (const m of mapsFor(ik, nums)) if (m && m.has(id)) return ik;
  return null;
}

// An item's number as remembered ("fig:2"), or null when it isn't in the document
export function numberOf(target, nums) {
  if (!REMEMBERED.includes(idKind(target))) return null;
  const mk = memKind(target, nums);
  if (!mk) return null;
  for (const m of mapsFor(mk, nums)) if (m && m.has(target)) return `${mk}:${m.get(target)}`;
  return null;
}

export function rememberNumbers(nums) {
  const present = new Set();
  xrefMemory.leftOut = new Set(nums.leftOut || []);
  for (const kind of [...REMEMBERED, "efig", "etbl"]) for (const [id, n] of nums[kind] || []) {
    if (!REMEMBERED.includes(idKind(id))) continue;
    const mk = memKind(id, nums);
    if (mk) { xrefMemory.numbers.set(id, `${mk}:${n}`); present.add(id); }
  }
  // (an item back again, by Undo: not gone; one seen and gone now: the items of its kind seen before
  // this change, which a figure put in by the same change isn't)
  const { gone, known } = xrefMemory;
  for (const id of [...gone.keys()]) if (present.has(id)) gone.delete(id);
  for (const id of known) {
    if (present.has(id) || gone.has(id)) continue;
    gone.set(id, [...present].filter((x) => known.has(x) && idKind(x) === idKind(id)));
  }
  for (const id of present) known.add(id);
}

// A document opened: the numbers it was saved with ({id: "fig:2"}) and the items there when each
// that's gone was deleted ({id: [ids]}; none in a document saved before prose kept them)
export function resetXrefMemory(saved, gone = null) {
  xrefMemory.numbers = new Map(Object.entries(saved && typeof saved === "object" ? saved : {}).map(([k, v]) => [k, String(v)]));
  xrefMemory.gone = new Map(Object.entries(gone && typeof gone === "object" && !Array.isArray(gone) ? gone : {})
    .map(([k, v]) => [k, (Array.isArray(v) ? v : []).map(String)]));
  xrefMemory.known = new Set();
  xrefMemory.leftOut = new Set();
}

// Whether the item is left out (in this document, or in the one a copy without it was made from)
export const isLeftOut = (target, nums) => !!(nums && nums.leftOut && nums.leftOut.has(target)) || xrefMemory.leftOut.has(target);

// Whether prose saw the item deleted (and so knows which items were there then)
export const deletionKnown = (target) => xrefMemory.gone.has(target);

// What's kept with the document of the deletions its references' items went in ({id: [ids]})
export function referencedGone(doc) {
  const out = {};
  doc.descendants((n) => {
    if (n.type.name === "xref" && xrefMemory.gone.has(n.attrs.target)) out[n.attrs.target] = xrefMemory.gone.get(n.attrs.target);
    return true;
  });
  return out;
}

// The item a reference stands for: its own; its item gone, the one that has the number it had, if
// put in after the deletion (null if none, or for a heading, whose references aren't by number)
export function standingTarget(target, nums) {
  const kind = idKind(target);
  if (!REMEMBERED.includes(kind) || numberOf(target, nums)) return target;
  if (isLeftOut(target, nums)) return null;
  const last = xrefMemory.numbers.get(target) || "";
  const i = last.indexOf(":");
  const mk = i < 0 ? "" : last.slice(0, i);
  if (!BASE[mk] || BASE[mk] !== BASE[kind]) return null;
  const n = last.slice(i + 1);
  // (never one that was there when it was deleted: a figure that renumbered into its number; only one
  // numbered in the same part: a supplementary figure's references never stand for a main one)
  const there = xrefMemory.gone.get(target);
  for (const m of mapsFor(mk, nums)) for (const [id, v] of m || []) {
    if (BASE[idKind(id)] === BASE[kind] && memKind(id, nums) === mk && String(v) === n) return there && there.includes(id) ? null : id;
  }
  return null;
}

// The numbers to keep with the document: each referenced item's, now or as last seen ({id: "fig:2"})
export function referencedNumbers(doc, nums = computeNumbers(doc)) {
  const out = {};
  doc.descendants((n) => {
    if (n.type.name === "xref" && n.attrs.target && !(n.attrs.target in out)) {
      const v = numberOf(n.attrs.target, nums) || (!isLeftOut(n.attrs.target, nums) && xrefMemory.numbers.get(n.attrs.target));
      if (v) out[n.attrs.target] = v;
    }
    return true;
  });
  return out;
}

// A cross-reference as it reads, in its form: "label" (Fig. 2), "plural" (Figs. 2, the first of
// several) or "number" (3, a later one: "Figs. 2 and 3"); place: where it stands (textPlace)
export function xrefLabel(target, nums, form = "label", place = null) {
  // (a pasted picture's placeholder, paste-…, is a main figure until its picture arrives)
  const kind = idKind(target) === "paste" ? "fig" : idKind(target);
  // (an item that's gone: the one that has its number now)
  const standing = standingTarget(target, nums);
  if (standing) target = standing;
  const n = (map) => (map && map.has(target) ? map.get(target) : "??");
  const supp = suppTarget(target, nums);
  // (a note the journal doesn't number, or a heading in the supplement that isn't a note: named by its heading)
  if (supp && supp[0] === "note" && (!suppSpec("note") || supp[1] === "??")) return headingLabel(target, nums, form === "page" ? "page" : "text");
  if (supp) return suppLabel(supp[0], supp[1], form);
  if (kind === "sec") return headingLabel(target, nums, form);
  const fig = labelStyle.ref || labelStyle.fig;
  const forms = { fig, figs: labelStyle.refs || pluralLabel(fig), start: labelStyle.start, outside: labelStyle.outside };
  if (kind === "fig") return form === "number" ? `${n(nums.fig)}` : `${placedLabel(forms, place, form === "plural")} ${n(nums.fig)}`;
  if (kind === "tbl") return form === "number" ? `${n(nums.tbl)}` : `${form === "plural" ? "Tables" : "Table"} ${n(nums.tbl)}`;
  if (kind === "eq") return form === "number" ? `(${n(nums.eq)})` : `${form === "plural" ? "equations" : "equation"} (${n(nums.eq)})`;
  return "??";
}

// "1–3,5": a citation's reference numbers, runs of three or more joined with a dash
export function citeLabel(keys, nums, pos = null) {
  const map = nums.citeAt && pos != null ? nums.citeAt(pos) : nums.cite;
  const ns = [...new Set(keys.map((k) => map.get(k)).filter(Boolean))].sort((a, b) => a - b);
  if (!ns.length) return "?";
  const parts = [];
  for (let i = 0; i < ns.length;) {
    let j = i;
    while (j + 1 < ns.length && ns[j + 1] === ns[j] + 1) j++;
    parts.push(j - i >= 2 ? `${ns[i]}–${ns[j]}` : ns.slice(i, j + 1).join(","));
    i = j + 1;
  }
  return parts.join(",");
}
