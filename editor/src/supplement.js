// The Supplementary Information (Insert ▸ Supplementary Information): the last part of the document,
// or a file of its own the document links to. Figures, tables, numbered equations, data files and
// notes in it are numbered on their own (S1, S2…) and named as the journal names them (prose/
// journals.py SUPPLEMENT: "Supplementary Fig. 3", "fig. S3", "S3 Fig"…); the exports make it a file
// of its own. In Nature, whose Supplementary Information holds no figures, its figures are Extended
// Data figures (10 at most), their legends in the manuscript and their files of their own.
//
// An item's id says which part it's in (fig- / sfig-, tbl- / stbl-, eq- / seq-, sec- / snote-;
// sdata- for data files), so every export numbers it with the right words: the plugin here keeps the
// ids so as items move in and out, and its cross-references with them. (Browser-free: the tests
// import it.)

import { Plugin, PluginKey, TextSelection, NodeSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema, newId } from "./schema.js";
import { Transform } from "prosemirror-transform";
import { closeHistory } from "prosemirror-history";
import { computeNumbers, idKind, DEFAULT_SUPP, suppLegend, suppTarget, numberTable, isNote, suppSpec, PARTS, labelStyle, numberingStyle } from "./numbering.js";
import { sectionsOf, kindOf } from "./structure.js";
import { allLeftOut } from "./leaveout.js";
import { viewOf } from "./versionmarks.js";
import { notOurs } from "./turns.js";

const N = schema.nodes;
const BASE = { figure: "fig", table_figure: "tbl", math_display: "eq", heading: "sec" };
const IN_SUPP = { fig: "sfig", tbl: "stbl", eq: "seq", sec: "snote" };

// The supplement at the document's end: {node, pos, linked} or null
export function supplementOf(doc) {
  const last = doc.lastChild;
  if (!last || (last.type !== N.supplement && last.type !== N.supplement_link)) return null;
  return { node: last, pos: doc.content.size - last.nodeSize, linked: last.type === N.supplement_link };
}

// Is a position inside the (in-document) supplement?
export function inSupplement(doc, pos) {
  const s = supplementOf(doc);
  return !!s && !s.linked && pos > s.pos && pos < s.pos + s.node.nodeSize;
}

// 1. Ids that say where each item is. {changes: [{pos, node, attrs}], renamed: Map(old -> new)}
export function idChanges(doc) {
  const changes = [], renamed = new Map();
  const s = supplementOf(doc);
  const from = s && !s.linked ? s.pos : Infinity, to = s && !s.linked ? s.pos + s.node.nodeSize : -1;
  doc.descendants((node, pos) => {
    const t = node.type.name;
    const inSupp = pos > from && pos < to;
    if (t === "data_file") {
      if (idKind(node.attrs.id) !== "sdata") {
        const id = newId("sdata");
        if (node.attrs.id) renamed.set(node.attrs.id, id);
        changes.push({ pos, node, attrs: { ...node.attrs, id } });
      }
      return false;
    }
    if (!(t in BASE)) return true;
    let attrs = null;
    const id = node.attrs.id;
    // (only the ids it knows: a pasted picture's placeholder, paste-…, is left for its picture)
    if (id && [BASE[t], IN_SUPP[BASE[t]]].includes(idKind(id))) {
      const want = inSupp ? IN_SUPP[BASE[t]] : BASE[t];
      if (idKind(id) !== want) {
        const nid = `${want}-${id.includes("-") ? id.slice(id.indexOf("-") + 1) : id}`;
        renamed.set(id, nid);
        attrs = { ...node.attrs, id: nid };
      }
    }
    if (attrs) changes.push({ pos, node, attrs });
    return t === "figure" || t === "table_figure" ? false : t !== "heading" && t !== "math_display";
  });
  return { changes, renamed };
}

// The ids set right, and cross-references following them, on a transaction (null: nothing to do)
export function fixIds(state, tr = null) {
  const doc = tr ? tr.doc : state.doc;
  const { changes, renamed } = idChanges(doc);
  if (!changes.length) return null;
  tr = tr || state.tr;
  for (const c of changes) tr.setNodeMarkup(c.pos, null, c.attrs, c.node.marks);
  return followRenamed(tr, renamed);
}

// Cross-references following items whose ids changed ({old id -> new id}), on a transaction: here,
// and a pasted picture's placeholder (paste-…) given its figure's id when the picture arrives (app.js)
export function followRenamed(tr, renamed) {
  if (!renamed.size) return tr;
  tr.doc.descendants((n, pos) => {
    // (only the attribute changes: no position moves, so Undo of earlier steps maps cleanly over it)
    if (n.type === N.xref && renamed.has(n.attrs.target)) tr.setNodeAttribute(pos, "target", renamed.get(n.attrs.target));
    return true;
  });
  return tr;
}

// In the editor: the supplement's notes labelled as the journal labels them ("Supplementary Note 1:",
// drawn before each heading), where it numbers them
function noteDecorations(source) {
  const doc = viewOf(source);   // (the version shown: a note not in it isn't counted, versionmarks.js)
  const s = supplementOf(doc);
  if (!s || s.linked || !suppSpec("note")) return DecorationSet.empty;
  let top = 9;
  s.node.forEach((c) => { if (c.type === N.heading) top = Math.min(top, c.attrs.level); });
  const decos = [];
  let n = 0;
  s.node.forEach((c, offset) => {
    if (c.type !== N.heading || c.marks.some((m) => m.type.name === "deletion") || allLeftOut(c) || !isNote(c, top)) return;
    const pos = s.pos + 1 + offset;
    decos.push(Decoration.node(pos, pos + c.nodeSize, { "data-note": `${suppLegend("note", ++n)}:` }));
  });
  return DecorationSet.create(doc, decos);
}

export const supplementKey = new PluginKey("supplement");

// Ids kept right as things move (and cross-references with them), and the notes' labels; a
// transaction with this plugin's meta redraws the labels (the journal changed)
export function supplementPlugin() {
  return new Plugin({
    key: supplementKey,
    appendTransaction(trs, oldState, state) {
      if (!trs.some((t) => t.docChanged) || notOurs(trs)) return null;
      const tr = fixIds(state);
      return tr ? tr.setMeta(suggestChangesKey, { skip: true }) : null;
    },
    state: {
      init: (_, state) => noteDecorations(state.doc),
      apply: (tr, old, _o, state) => (tr.docChanged || tr.getMeta(supplementKey) ? noteDecorations(state.doc) : old),
    },
    props: { decorations: (state) => supplementKey.getState(state) },
  });
}

// 2. Commands
// Insert ▸ Supplementary Information: the cursor into it, made at the document's end if there's none
export function insertSupplement(state, dispatch) {
  const s = supplementOf(state.doc);
  if (s && s.linked) return false;   // (it's in a file of its own: the app opens that)
  if (!dispatch) return true;
  let tr = state.tr, at;
  if (s) at = s.pos + 1;
  else {
    at = state.doc.content.size;
    tr = tr.insert(at, N.supplement.create(null, N.paragraph.create()));
    at += 1;
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)));
  dispatch(tr.scrollIntoView());
  return true;
}

// The supplement taken out (it's kept by ⌘Z); a link to its own file taken out the same way
export function removeSupplement(state, dispatch) {
  const s = supplementOf(state.doc);
  if (!s) return false;
  if (dispatch) dispatch(state.tr.delete(s.pos, s.pos + s.node.nodeSize).scrollIntoView());
  return true;
}

// Where an item goes in the supplement: after the last of its kind there, else at its end
function suppSpot(doc, type) {
  const s = supplementOf(doc);
  let at = s.pos + s.node.nodeSize - 1;
  let last = null;
  s.node.forEach((child, offset) => { if (child.type === type) last = s.pos + 1 + offset + child.nodeSize; });
  return last ?? at;
}

// A figure, table or equation moved into the supplement (made if there's none), selected there
export function moveToSupplement(pos) {
  return (state, dispatch) => {
    const node = state.doc.nodeAt(pos);
    if (!node || !["figure", "table_figure", "math_display"].includes(node.type.name) || inSupplement(state.doc, pos)) return false;
    const s = supplementOf(state.doc);
    if (s && s.linked) return false;
    if (!dispatch) return true;
    const tr = state.tr.delete(pos, pos + node.nodeSize);
    let at;
    if (!supplementOf(tr.doc)) {
      at = tr.doc.content.size;
      tr.insert(at, N.supplement.create(null, node));
      at += 1;
    } else {
      at = suppSpot(tr.doc, node.type);
      tr.insert(at, node);
    }
    fixIds(null, tr);
    tr.setSelection(NodeSelection.create(tr.doc, at));
    dispatch(tr.scrollIntoView());
    return true;
  };
}

// Back matter: where an item moved into the main text goes before, when nothing there refers to it
const BACK_KINDS = new Set(["references", "acknowledgements", "funding", "author_contributions", "competing_interests",
  "data_availability", "code_availability", "ethics", "consent", "abbreviations", "accession_numbers", "supplementary",
  "extended_data", "figure_legends", "figures", "tables", "declarations", "additional_information", "authors_information",
  "resource_availability", "materials_availability", "lead_contact", "ai_declaration"]);

// A supplementary figure, table or equation moved into the main text: after the paragraph that first
// refers to it, else at the end of the main text (before References and the statements)
export function moveToMain(pos) {
  return (state, dispatch) => {
    const node = state.doc.nodeAt(pos);
    if (!node || !["figure", "table_figure", "math_display"].includes(node.type.name) || !inSupplement(state.doc, pos)) return false;
    if (!dispatch) return true;
    const s = supplementOf(state.doc);
    const id = node.attrs.id;
    let at = null;
    if (id) {
      state.doc.forEach((block, offset) => {
        if (at !== null || offset >= s.pos) return;
        let refers = false;
        block.descendants((n) => { if (n.type === N.xref && n.attrs.target === id) refers = true; return !refers; });
        if (refers) at = offset + block.nodeSize;
      });
    }
    if (at === null) {
      const back = sectionsOf(state.doc).find((x) => x.pos < s.pos && BACK_KINDS.has(kindOf(x.name)));
      at = back ? back.pos : s.pos;
    }
    let tr = state.tr;
    const alone = s.node.childCount === 1;
    // (the last thing in the supplement: the supplement goes with it)
    if (alone) tr.delete(s.pos, s.pos + s.node.nodeSize);
    else tr.delete(pos, pos + node.nodeSize);
    const where = tr.mapping.map(at, -1);
    // (into the main text: one of its figures or tables, whatever it was set to be in the supplement)
    tr.insert(where, node.attrs.part ? node.type.create({ ...node.attrs, part: null }, node.content, node.marks) : node);
    fixIds(null, tr);
    tr.setSelection(NodeSelection.create(tr.doc, where));
    dispatch(tr.scrollIntoView());
    return true;
  };
}

// Numbered As: a figure's or table's own part (numbering.js PARTS), over the section it's under
// (decided 2026-12-09): the Picture and Table tabs and the right-click menu. The choices
// for the one at pos, each with the label it would then have: [{value, label, checked}] ("" as its
// section or place says, "main", "supp", "extended" where the journal has Extended Data of its kind),
// or null where there's nothing to choose (a dissertation, numbered by chapter). One in the
// Supplementary Information can't be a main-text one: Move to Main Text does that.
export function partChoices(doc, pos) {
  const node = doc.nodeAt(pos);
  if (!node || (node.type !== N.figure && node.type !== N.table_figure) || !node.attrs.id || numberingStyle.byChapter) return null;
  const id = node.attrs.id, fig = node.type === N.figure;
  const si = inSupplement(doc, pos);
  const labelWith = (part) => {
    const d = (node.attrs.part || null) === part ? doc : new Transform(doc).setNodeMarkup(pos, null, { ...node.attrs, part }).doc;
    const nums = computeNumbers(d);
    const st = suppTarget(id, nums);
    if (st) return suppLegend(st[0], st[1]);
    return fig ? `${labelStyle.fig || "Figure"} ${nums.fig.get(id) ?? ""}`.trim() : `Table ${nums.tbl.get(id) ?? ""}`.trim();
  };
  const ed = numberingStyle.extended && (fig || numberingStyle.extendedTables);
  const out = [{ value: "", label: `Automatic: ${labelWith(null)}` }];
  if (!si) out.push({ value: "main", label: `Main Text: ${labelWith("main")}` });
  out.push({ value: "supp", label: `Supplementary: ${labelWith("supp")}` });
  if (ed) out.push({ value: "extended", label: `Extended Data: ${labelWith("extended")}` });
  // (a part this journal doesn't have, Extended Data where it has none, shows as the one it's numbered as)
  const own = PARTS.includes(node.attrs.part) ? node.attrs.part : "";
  const cur = out.some((o) => o.value === own) ? own : own === "extended" ? "supp" : "";
  return out.map((o) => ({ ...o, checked: o.value === cur }));
}

// The part a legend's typed label names, as a Word or LaTeX file's captions have them: "extended"
// (Extended Data Fig. 1, Extended Data Table 2), "supp" (Supplementary Figure 1, Figure S1, Fig. S1,
// Table S2, S1 Fig, S2 Table, SI Appendix, Fig. S1, Additional file 1: Figure S1), "main" (Figure 1,
// Fig. 2, Table 3), or null (no label)
const LEGEND_ED = /^\s*Extended\s+Data\s+(?:Fig(?:ure)?s?\.?|Table)\s*\d/i;
const LEGEND_SUPP = /^\s*(?:(?:Supplementa(?:ry|l)|Supporting)(?:\s+(?:Information|Material))?\s+(?:Fig(?:ure)?\.?|Table)\s*S?\d|(?:SI\s+Appendix,?\s+|Additional\s+file\s+\d+:?\s+)?(?:Fig(?:ure)?\.?|FIG(?:URE)?\.?|Table|TABLE)\s*S\d|S\d+\s+(?:Fig|Table)\b)/i;
const LEGEND_MAIN = /^\s*(?:Fig(?:ure)?\.?|FIG(?:URE)?\.?|Table|TABLE)\s*\d/;
export function legendPart(text) {
  if (LEGEND_ED.test(text)) return "extended";
  if (LEGEND_SUPP.test(text)) return "supp";
  if (LEGEND_MAIN.test(text)) return "main";
  return null;
}

// A Word file's figures and tables, each in the part its legend's typed label names where
// its heading or place doesn't already make it one ("Figure S1" under no supplementary heading): a
// transaction, or null. The labels stay as typed; the link pass makes them the figure's own reference
export function legendParts(state) {
  const nums = computeNumbers(state.doc);
  const tr = state.tr;
  state.doc.descendants((node, pos) => {
    if (node.type !== N.figure && node.type !== N.table_figure) return true;
    if (!node.attrs.id || node.attrs.part) return false;
    const cap = node.firstChild;   // (a figure's legend, a table's caption)
    const want = legendPart(cap ? cap.textContent : "");
    const now = nums.partOf.get(node.attrs.id);
    // (a legend's "Figure 1" leaves it where its heading or place puts it: only a supplementary label moves it)
    const same = !want || want === "main" || want === now || (want === "supp" && now === "si") || (want === "extended" && now === "si" && numberingStyle.siExtended);
    if (!same) tr.setNodeMarkup(pos, null, { ...node.attrs, part: want });
    return false;
  });
  return tr.docChanged ? tr : null;
}

// A figure's or table's own part set ("" or null: none, as its section says): one step, undone with ⌘Z
export function setPart(pos, value) {
  return (state, dispatch) => {
    const node = state.doc.nodeAt(pos);
    if (!node || (node.type !== N.figure && node.type !== N.table_figure)) return false;
    const part = PARTS.includes(value) ? value : null;
    if ((node.attrs.part || null) === part) return false;
    // (a step of its own: two choices made quickly aren't undone together)
    if (dispatch) dispatch(closeHistory(state.tr.setNodeMarkup(pos, null, { ...node.attrs, part })));
    return true;
  };
}

// A data file (Insert ▸ Data File…): in the supplement where the cursor is, else at its end (made if
// there's none), its title's placeholder selected
const DATA_PLACEHOLDER = "Title of the data file. What it holds.";
export function insertDataFile(info) {
  return (state, dispatch) => {
    const s = supplementOf(state.doc);
    if (s && s.linked) return false;
    if (!dispatch) return true;
    const node = N.data_file.create({ id: newId("sdata"), asset: info.asset, name: info.name || "", bytes: info.bytes || 0, original: info.original || "" },
      N.figcaption.create(null, schema.text(DATA_PLACEHOLDER)));
    let tr = state.tr, at;
    const $from = state.selection.$from;
    if (!s) {
      at = state.doc.content.size;
      tr.insert(at, N.supplement.create(null, node));
      at += 1;
    } else if (inSupplement(state.doc, $from.pos) && $from.depth >= 2) {
      at = $from.after(2);
      tr.insert(at, node);
    } else {
      at = s.pos + s.node.nodeSize - 1;
      tr.insert(at, node);
    }
    tr.setSelection(TextSelection.create(tr.doc, at + 2, at + 2 + DATA_PLACEHOLDER.length));
    dispatch(tr.scrollIntoView());
    return true;
  };
}

// 3. The journal's names (prose/journals.py SUPPLEMENT, through the app), with Nature's for anything
// it leaves out
// (false: the journal has none, as notes that aren't numbered, or Extended Data outside Nature)
export function suppForms(journal) {
  const own = (journal && journal.supplement) || {};
  const out = {};
  for (const k of Object.keys(DEFAULT_SUPP)) {
    if (k in own) out[k] = own[k] ? { ...DEFAULT_SUPP[k], ...own[k] } : false;
    else out[k] = DEFAULT_SUPP[k];
  }
  if (!own.extended) out.extended = false;
  // (Extended Data tables: a journal's that has them, Nature's; elsewhere its supplementary tables)
  if (!own.extended_tbl) out.extended_tbl = false;
  // (Nature's: its Supplementary Information holds no figures, those in it its Extended Data figures)
  out.si_extended = !!(own.si_extended && own.extended);
  out.title = own.title || "Supplementary Information";
  out.refs = own.refs || "own";
  if (own.cover_title) out.cover = own.cover_title;
  return out;
}

// The references the main text cites (in order) and those only the supplement cites
export function citeLists(doc) {
  const s = supplementOf(doc);
  const main = [], supp = [], seenMain = new Set(), seenSupp = new Set();
  doc.descendants((n, pos) => {
    if (n.marks.some((m) => m.type.name === "leftout")) return false;   // (left out: leaveout.js)
    if (n.type !== N.citation) return true;
    const inSupp = s && !s.linked && pos > s.pos;
    for (const k of n.attrs.keys || []) {
      if (inSupp) { if (!seenSupp.has(k)) { seenSupp.add(k); supp.push(k); } }
      else if (!seenMain.has(k)) { seenMain.add(k); main.push(k); }
    }
    return false;
  });
  return { main, supp: supp.filter((k) => !seenMain.has(k)) };
}

// 4. What's in the supplement, in order: [{id, kind (sfig, efig, stbl, seq, sdata, snote), number,
// label, title, pos}] (for the Cross-reference box, the checks, and a link's index)
export function supplementItems(doc, nums = computeNumbers(doc)) {
  const s = supplementOf(doc);
  if (!s) return [];
  if (s.linked) return (s.node.attrs.items || []).map((it) => ({ ...it, pos: s.pos }));
  const out = [];
  s.node.descendants((node, offset) => {
    const pos = s.pos + 1 + offset;
    const t = node.type.name;
    const id = node.attrs && node.attrs.id;
    if (!id || !["figure", "table_figure", "math_display", "data_file", "heading"].includes(t)) return t !== "heading";
    const st = suppTarget(id, nums);
    if (!st || st[1] === "??") return false;
    const kind = st[0] === "extended" ? "efig" : idKind(id);
    const title = t === "table_figure" ? node.firstChild.textContent : t === "math_display" ? node.attrs.tex : node.textContent;
    out.push({ id, kind, number: st[1], label: suppLegend(st[0], st[1]), title: title.trim().slice(0, 120), pos });
    return false;
  });
  return out;
}

// The index a document keeps of its supplement in its own file (or a supplement of its manuscript):
// what's numbered in it, by id
export function itemIndex(doc) {
  const nums = computeNumbers(doc);
  const table = numberTable(nums);
  return Object.entries(table).map(([id, v]) => {
    const [kind, number] = v.split(":");
    return { id, kind, number: /^\d+$/.test(number) ? Number(number) : number };
  }).filter((x) => x.number !== "" && x.number != null);
}

// 5. Checks
// The supplementary items the main text never refers to, and the figures and tables the main text
// first refers to out of their order: {unreferenced: [items], outOfOrder: {kind: ids in reference order}}
export function supplementIssues(doc, nums = computeNumbers(doc)) {
  const s = supplementOf(doc);
  const out = { unreferenced: [], outOfOrder: {} };
  if (!s || s.linked) return out;
  const firstRef = new Map();
  let k = 0;
  doc.descendants((n, pos) => {
    if (pos >= s.pos) return false;
    if (n.type === N.xref && !firstRef.has(n.attrs.target)) firstRef.set(n.attrs.target, k++);
    return true;
  });
  const items = supplementItems(doc, nums);
  for (const it of items) if (!firstRef.has(it.id) && it.kind !== "seq" && it.kind !== "snote") out.unreferenced.push(it);
  for (const kind of ["sfig", "efig", "stbl", "sdata"]) {
    const list = items.filter((it) => it.kind === kind && firstRef.has(it.id));
    const ordered = [...list].sort((a, b) => firstRef.get(a.id) - firstRef.get(b.id));
    if (ordered.some((it, i) => it.id !== list[i].id)) out.outOfOrder[kind] = ordered.map((it) => it.id);
  }
  return out;
}

// The supplement's figures, tables or data files put in the order the main text first refers to them
// (the ones it doesn't refer to after them, as they were)
export function orderSupplement(kind) {
  return (state, dispatch) => {
    const s = supplementOf(state.doc);
    const issues = supplementIssues(state.doc);
    const order = issues.outOfOrder[kind];
    if (!s || !order) return false;
    if (!dispatch) return true;
    const want = new Map(order.map((id, i) => [id, i]));
    const nums = computeNumbers(state.doc);
    const isKind = (n) => n.attrs && n.attrs.id && supplementItems(state.doc, nums).some((it) => it.id === n.attrs.id && it.kind === kind);
    // (the slots those items fill, refilled in the new order)
    const slots = [], items = [];
    s.node.forEach((child, offset) => { if (isKind(child) && want.has(child.attrs.id)) { slots.push(s.pos + 1 + offset); items.push(child); } });
    const sorted = [...items].sort((a, b) => want.get(a.attrs.id) - want.get(b.attrs.id));
    const tr = state.tr;
    for (let i = slots.length - 1; i >= 0; i--) {
      const at = slots[i];
      tr.replaceWith(at, at + items[i].nodeSize, sorted[i]);
    }
    dispatch(tr);
    return true;
  };
}

// How many figures the supplement holds (Nature's Extended Data limit: 10)
export function supplementFigureCount(doc) {
  const s = supplementOf(doc);
  if (!s) return 0;
  if (s.linked) return (s.node.attrs.items || []).filter((i) => i.kind === "sfig" || i.kind === "efig").length;
  let n = 0;
  s.node.descendants((node) => { if (node.type === N.figure) { n++; return false; } return true; });
  return n;
}

// 6. For a submission
// Nature's Extended Data: its legends as the manuscript lists them after the references ("Extended
// Data Fig. 1 | …") and its figures (a document of just them, to make their files), or null
export function extendedParts(doc, nums = computeNumbers(doc), bar = true) {
  const s = supplementOf(doc);
  if (!s || s.linked || !nums.efig || !nums.efig.size) return null;
  const legends = [], figures = [];
  s.node.descendants((node) => {
    if (node.type !== N.figure) return true;
    if (nums.efig.has(node.attrs.id)) {
      const label = `${suppLegend("extended", nums.efig.get(node.attrs.id))}${bar ? " | " : ". "}`;
      legends.push(N.paragraph.create(null, [schema.text(label, [schema.marks.strong.create()]), ...node.firstChild.content.content]));
      figures.push(N.figure.create({ ...node.attrs, id: `fig-ed${figures.length + 1}` }, node.firstChild));
    }
    return false;
  });
  if (!figures.length) return null;
  return {
    legends: N.doc.create(null, [N.heading.create({ level: 1 }, schema.text("Extended Data figure legends")), ...legends]),
    figures: N.doc.create(null, figures),
  };
}

// The document without Nature's Extended Data figures in its supplement (they go as files of their own)
export function withoutExtended(doc, nums = computeNumbers(doc)) {
  const s = supplementOf(doc);
  if (!s || s.linked || !nums.efig || !nums.efig.size) return doc;
  const kept = [];
  s.node.forEach((c) => { if (!(c.type === N.figure && nums.efig.has(c.attrs.id))) kept.push(c); });
  if (!kept.length) kept.push(N.paragraph.create());
  return doc.copy(doc.content.replaceChild(doc.childCount - 1, s.node.copy(s.node.content.constructor.from(kept))));
}

// The supplement's data files, labelled as the journal names them: [{asset, name, label, title}]
// (file: the name the package gives it, the journal's pattern where it has one: PLOS's S1_Data)
export function dataFiles(doc, nums = computeNumbers(doc), spec = null) {
  const s = supplementOf(doc);
  if (!s || s.linked) return [];
  const out = [];
  s.node.forEach((c) => {
    if (c.type !== N.data_file || !c.attrs.asset || !nums.sdata.has(c.attrs.id)) return;
    const number = nums.sdata.get(c.attrs.id), label = suppLegend("data", number);
    out.push({ asset: c.attrs.asset, name: c.attrs.name, label, file: fileName(spec, "data", { number, label }), title: c.textContent.trim().slice(0, 160) });
  });
  return out;
}

// 7. The supplement in a journal's exports (prose/journals.py SUPPLEMENT: list, contents, files,
// large_tables, file_names, legends_file, guide)

// What's in the supplement to list or make files of, in order: figures (Nature's Extended Data
// left out: they go apart), tables, data files and notes, each with its label and its legend
// (inline content) or text: [{kind, id, number, label, node, legend (a Fragment), text, pos}]
export function listItems(doc, nums = computeNumbers(doc)) {
  const s = supplementOf(doc);
  if (!s || s.linked) return [];
  let top = 9;
  s.node.forEach((c) => { if (c.type === N.heading) top = Math.min(top, c.attrs.level); });
  const out = [];
  let note = 0;
  s.node.forEach((c, offset) => {
    const pos = s.pos + 1 + offset;
    if (c.marks.some((m) => m.type.name === "deletion")) return;
    if (c.type === N.heading) {
      if (!isNote(c, top)) return;
      note++;
      const n = (c.attrs.id && nums.snote.get(c.attrs.id)) || note;
      out.push({ kind: "note", id: c.attrs.id, number: n, label: suppSpec("note") ? suppLegend("note", n) : c.textContent.trim(), node: c, legend: c.content, text: c.textContent.trim(), pos });
      return;
    }
    c.descendants((node, o) => {
      const id = node.attrs && node.attrs.id;
      if (node.type === N.figure && id && nums.sfig.has(id)) {
        out.push({ kind: "fig", id, number: nums.sfig.get(id), label: suppLegend("fig", nums.sfig.get(id)), node, legend: node.firstChild.content, text: node.firstChild.textContent.trim(), pos: pos + o + 1 });
        return false;
      }
      if (node.type === N.table_figure && id && nums.stbl.has(id)) {
        out.push({ kind: "tbl", id, number: nums.stbl.get(id), label: suppLegend("tbl", nums.stbl.get(id)), node, legend: node.firstChild.content, text: node.firstChild.textContent.trim(), pos: pos + o + 1 });
        return false;
      }
      return node.type !== N.figure && node.type !== N.table_figure;
    });
    if (c.type === N.figure && c.attrs.id && nums.sfig.has(c.attrs.id)) out.push({ kind: "fig", id: c.attrs.id, number: nums.sfig.get(c.attrs.id), label: suppLegend("fig", nums.sfig.get(c.attrs.id)), node: c, legend: c.firstChild.content, text: c.firstChild.textContent.trim(), pos });
    else if (c.type === N.table_figure && c.attrs.id && nums.stbl.has(c.attrs.id)) out.push({ kind: "tbl", id: c.attrs.id, number: nums.stbl.get(c.attrs.id), label: suppLegend("tbl", nums.stbl.get(c.attrs.id)), node: c, legend: c.firstChild.content, text: c.firstChild.textContent.trim(), pos });
    else if (c.type === N.data_file && c.attrs.id && nums.sdata.has(c.attrs.id)) out.push({ kind: "data", id: c.attrs.id, number: nums.sdata.get(c.attrs.id), label: suppLegend("data", nums.sdata.get(c.attrs.id)), node: c, legend: c.firstChild.content, text: c.firstChild.textContent.trim(), pos });
  });
  return out;
}

const firstSentence = (text) => { const m = String(text || "").match(/^.*?[.!?](?=\s|$)/); return (m ? m[0] : String(text || "")).trim(); };
const strong = (t) => schema.text(t, [schema.marks.strong.create()]);

// "Figs. S1 to S5", "Figures S1–S7", "Supplementary Tables 1–3": a run of one kind, as the journal
// names several (range: its range joiner)
export function rangeText(key, numbers, range = "–") {
  const spec = suppSpec(key) || DEFAULT_SUPP[key];
  if (!numbers.length) return "";
  const n = (x) => `${spec.s ? "S" : ""}${x}`;
  const one = numbers.length === 1;
  const [before, after] = one ? spec.one : spec.many;
  const nums = one ? n(numbers[0]) : `${n(numbers[0])}${range}${n(numbers[numbers.length - 1])}`;
  return `${before}${nums}${after}`.trim();
}

// A file's kind from its name (XLSX, ZIP…), for Genome Biology's list
const fileKind = (name) => ((String(name || "").split(".").pop() || "file").toUpperCase());

// The paragraphs the main text lists the supplement with, in the journal's way (spec.list)
export function listingParagraphs(doc, nums, spec, range = "–") {
  const items = listItems(doc, nums);
  if (!items.length || !spec || !spec.list) return [];
  const P = (content) => N.paragraph.create(null, content.filter(Boolean));
  const mode = spec.list;
  if (mode === "files" && spec.files !== "each") {
    // (Genome Biology: Additional file 1 is the supplement's own file, then each data file)
    const inPdf = items.filter((i) => i.kind !== "data");
    const out = [];
    if (inPdf.length) {
      const parts = ["fig", "tbl"].map((k) => rangeText(k, inPdf.filter((i) => i.kind === k).map((i) => i.number), range))
        .filter(Boolean).map((t) => t.replace(/^Additional file 1: /, ""));
      if (inPdf.some((i) => i.kind === "note")) parts.push("supplementary text");
      out.push(P([strong(`${spec.title || "Additional file 1"}`), schema.text(`: ${parts.join(", ").replace(/, ([^,]*)$/, " and $1") || "supplementary information"}. (PDF)`)]));
    }
    for (const i of items.filter((x) => x.kind === "data")) {
      out.push(P([strong(i.label), schema.text(`: ${firstSentence(i.text) || i.node.attrs.name} (${fileKind(i.node.attrs.name)})`)]));
    }
    return out;
  }
  if (mode === "documents") {
    // (Cell: Document S1 and what it holds, then each data file)
    const inPdf = items.filter((i) => i.kind !== "data");
    const out = [];
    if (inPdf.length) {
      const parts = ["fig", "tbl"].map((k) => rangeText(k, inPdf.filter((i) => i.kind === k).map((i) => i.number), range)).filter(Boolean);
      const notes = inPdf.filter((i) => i.kind === "note");
      if (notes.length) parts.push(notes.length === 1 ? notes[0].label : `${notes[0].label}–${notes[notes.length - 1].label}`);
      out.push(P([strong("Document S1."), schema.text(` ${parts.join(", ").replace(/, ([^,]*)$/, ", and $1")}`)]));
    }
    for (const i of items.filter((x) => x.kind === "data")) out.push(P([strong(`${i.label}.`), schema.text(` ${firstSentence(i.text)}`)]));
    return out;
  }
  // (each item: its legend, its first sentence, its title, or "file: title" for GSA's Data availability;
  // text sections only where the journal numbers them, PLOS's S1 Text)
  return items.filter((i) => i.kind !== "note" || suppSpec("note")).map((i) => {
    if (mode === "legends") return P([strong(`${i.label}.`), schema.text(" "), ...(i.kind === "note" ? [schema.text(i.text)] : i.legend.content)]);
    if (mode === "files") return P([strong(i.label), schema.text(`: ${firstSentence(i.text) || (i.node.attrs && i.node.attrs.name) || ""}`)]);
    return P([strong(`${i.label}.`), schema.text(` ${firstSentence(i.text)}`)]);
  });
}

// The document with that list where the journal wants it: in its supplementary section (made at the
// end of the main text when there's none), at the end of Methods, or in its Data availability
// statement; heading: the section's name for a new one
export function withListing(doc, nums, spec, heading, range = "–") {
  const paras = listingParagraphs(doc, nums, spec, range);
  if (!paras.length) return doc;
  const s = supplementOf(doc);
  const secs = sectionsOf(doc).filter((x) => !s || x.pos < s.pos);
  const level = secs.length ? secs[0].level : 1;
  const endOf = (x) => Math.min(x.end, s ? s.pos : x.end);
  let content = [...doc.content.content];
  const at = (pos) => { let i = 0, p = 0; for (; i < content.length && p < pos; i++) p += content[i].nodeSize; return i; };
  const where = spec.list_where || "section";
  const find = (kinds) => secs.find((x) => kinds.includes(kindOf(x.name)));
  let target = null;
  if (where === "methods") target = find(["methods"]);
  else if (where === "data_availability") target = find(["data_availability"]);
  if (target) {
    const i = at(endOf(target));
    const add = where === "methods" ? [N.heading.create({ level: Math.min(3, target.level + 1) }, schema.text(spec.list_heading || "Supplementary information")), ...paras] : paras;
    content.splice(i, 0, ...add);
    return doc.copy(doc.content.constructor.from(content));
  }
  const own = find(["supplementary"]);
  if (own) {
    // (its text replaced by the list; its heading kept)
    const from = at(own.pos) + 1, to = at(endOf(own));
    content.splice(from, to - from, ...paras);
    return doc.copy(doc.content.constructor.from(content));
  }
  const i = s ? content.length - 1 : content.length;
  content.splice(i, 0, N.heading.create({ level }, schema.text(heading || spec.list_heading || spec.title || "Supplementary Information")), ...paras);
  return doc.copy(doc.content.constructor.from(content));
}

// A table's cells as rows of text (a merged cell's text in its first place)
export function tableRows(tableFigure) {
  const rows = [];
  tableFigure.child(1).forEach((row) => {
    const cells = [];
    row.forEach((cell) => { cells.push(cell.textContent.trim()); for (let k = 1; k < (cell.attrs.colspan || 1); k++) cells.push(""); });
    rows.push(cells);
  });
  return rows;
}

// A file's name for an item: the journal's pattern (PLOS's S1_Fig), else its label
const fileName = (spec, kind, item) => {
  const pattern = spec && spec.file_names && spec.file_names[kind];
  return (pattern ? pattern.replace("{n}", String(item.number)) : item.label).replace(/[/:\\]+/g, "-").trim();
};

// The supplement as exported: the journal's cover contents ("This PDF file includes:"), and for a
// submission, tables too long for its pages as spreadsheets of their own (a line in their place).
// {doc, large: [{label, name, title, rows}]}
export function supplementForExport(doc, nums, spec, { submission = false, range = "–" } = {}) {
  const s = supplementOf(doc);
  if (!s || s.linked || !spec) return { doc, large: [] };
  const large = [];
  let inner = [];
  s.node.forEach((c) => {
    if (submission && spec.large_tables && c.type === N.table_figure && c.attrs.id && nums.stbl.has(c.attrs.id) && c.child(1).childCount > (spec.large_rows || 40)) {
      const label = suppLegend("tbl", nums.stbl.get(c.attrs.id));
      const item = { label, number: nums.stbl.get(c.attrs.id), name: "", title: c.firstChild.textContent.trim(), rows: tableRows(c) };
      item.name = fileName(spec, "tbl", item);
      large.push(item);
      inner.push(N.paragraph.create(null, [strong(`${label}.`), schema.text(" "), ...c.firstChild.content.content, schema.text(` (a spreadsheet of its own: ${item.name}.xlsx)`)]));
    } else inner.push(c);
  });
  if (spec.contents === "includes") {
    const items = listItems(doc, nums);
    const lines = [];
    const notes = items.filter((i) => i.kind === "note");
    if (notes.length) lines.push(suppSpec("note") ? (notes.length === 1 ? notes[0].label : `${notes[0].label} to ${notes[notes.length - 1].label}`) : "Supplementary Text");
    for (const k of ["fig", "tbl"]) { const t = rangeText(k, items.filter((i) => i.kind === k).map((i) => i.number), range); if (t) lines.push(t.charAt(0).toUpperCase() + t.slice(1)); }
    const data = items.filter((i) => i.kind === "data");
    if (data.length) lines.push(`Captions for ${rangeText("data", data.map((i) => i.number), range)}`);
    let cites = false;
    s.node.descendants((n) => { if (n.type === N.citation) cites = true; return !cites; });
    if (cites && (spec.refs || "own") !== "main") lines.push("References");
    if (lines.length) inner = [N.paragraph.create(null, strong("This PDF file includes:")), ...lines.map((l) => N.paragraph.create(null, schema.text(l))), ...inner];
  }
  if (!inner.length) inner.push(N.paragraph.create());
  const copy = doc.copy(doc.content.replaceChild(doc.childCount - 1, s.node.copy(s.node.content.constructor.from(inner))));
  return { doc: copy, large };
}

// Each item as a file of its own (spec.files "each": PLOS, GSA, The Plant Journal): figures by id,
// tables as spreadsheets, notes as documents of their own (each from its heading to the next note):
// {figures: [{id, label, name}], tables: [{label, name, title, rows}], notes: [{label, name, doc}]}
export function itemFiles(doc, nums, spec) {
  const items = listItems(doc, nums);
  const out = { figures: [], tables: [], notes: [] };
  const s = supplementOf(doc);
  for (const i of items) {
    const name = fileName(spec, i.kind, i);
    if (i.kind === "fig") out.figures.push({ id: i.id, label: i.label, name });
    else if (i.kind === "tbl") out.tables.push({ label: i.label, name, title: i.text, rows: tableRows(i.node) });
    else if (i.kind === "note") {
      // (the note's heading and what follows, up to the next note or the end)
      const blocks = [];
      let on = false;
      s.node.forEach((c, offset) => {
        const pos = s.pos + 1 + offset;
        if (pos === i.pos) { on = true; blocks.push(c); return; }
        if (on && items.some((x) => x.kind === "note" && x.pos === pos)) on = false;
        else if (on && c.type !== N.figure && c.type !== N.table_figure && c.type !== N.data_file) blocks.push(c);
      });
      out.notes.push({ label: i.label, name, doc: N.doc.create(null, [N.supplement.create(null, blocks)]) });
    }
  }
  return out;
}

// The full legends on their own (The Plant Journal's Word file of them), and the list of files with
// their titles (Nature's SIGuide): documents of their own
export function legendsDoc(doc, nums, title = "Supporting Information legends") {
  const items = listItems(doc, nums).filter((i) => i.kind !== "note");
  if (!items.length) return null;
  return N.doc.create(null, [N.heading.create({ level: 1 }, schema.text(title)),
    ...items.map((i) => N.paragraph.create(null, [strong(`${i.label}.`), schema.text(" "), ...i.legend.content]))]);
}

export function guideDoc(doc, nums, files) {
  if (!files.length) return null;
  return N.doc.create(null, [N.heading.create({ level: 1 }, schema.text("Supplementary Information guide")),
    ...files.map((f) => N.paragraph.create(null, [strong(f.name), schema.text(f.title ? ` — ${f.title}` : "")]))]);
}
