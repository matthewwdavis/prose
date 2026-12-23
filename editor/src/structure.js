// A document's sections in a journal's way (app.js's switch): each section known by its heading
// ("Materials and Methods", "Acknowledgments", "Results (or Results & Discussion)"), renamed and put
// in the journal's order, the sections it requires added with a placeholder, and the parts it
// doesn't use kept in the document but left out of its pages and exports (switch back and they're
// used again). A journal's spec (prose/journals.py, STRUCTURE):
//   front  the parts after the abstract, in order ([kind, name, {required, hint, limit}])
//   body   the main sections, in order ({headed: false}: its heading isn't printed, Nature's opening)
//   back   the statements after them, in order
// A part kind (a significance statement, highlights, a short summary…) the spec doesn't list is a
// part the journal doesn't use.

import { Fragment } from "prosemirror-model";
import { Plugin } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "./schema.js";
import { smallest } from "./smallsteps.js";

const N = schema.nodes;

// What kind of section a heading names, or null
const KINDS = [
  ["abstract", /^(abstract|summary)$/],
  ["significance", /^significance(\s+statement)?$/],
  ["highlights", /^highlights$/],
  ["etoc", /^(etoc(\s+blurb)?|in\s+brief)$/],
  ["graphical_abstract", /^graphical\s+abstract$/],
  ["author_summary", /^author\s+summary$/],
  ["one_sentence_summary", /^one[\s-]sentence\s+summary$/],
  ["short_summary", /^short\s+summary$/],
  ["in_a_nutshell", /^in\s+a\s+nutshell$/],
  ["plain_summary", /^(plain[\s-]language\s+summary|lay\s+summary|article\s+summary)$/],   // (GENETICS's Article summary)
  ["keywords", /^key\s*words?$/],
  ["introduction", /^(introduction|background)$/],   // (the opening: Genome Biology's Background)
  ["results", /^results$/],
  ["discussion", /^discussion$/],
  ["results_discussion", /^results\s+(and|&)\s+discussion$/],
  ["conclusions", /^conclusions?$/],
  ["methods", /^(methods|materials?\s+(and|&)\s+methods|methods\s+(and|&)\s+materials|experimental\s+procedures|star\s*★?\s*methods|online\s+methods)$/],
  ["references", /^(references|literature\s+cited|references\s+and\s+notes|bibliography|works\s+cited)$/],
  ["figure_legends", /^(figure\s+legends|legends(\s+to\s+figures)?|figure\s+captions)$/],
  ["figures", /^figures$/],
  ["tables", /^tables$/],
  ["acknowledgements", /^acknowledge?ments?$/],
  ["funding", /^(funding|funding\s+(information|statement|sources)|financial\s+(support|disclosure))$/],
  ["author_contributions", /^(authors?['’]?\s+contributions?|contributions|author\s+contribution\s+statement)$/],
  ["competing_interests", /^(competing\s+(financial\s+)?interests?(\s+statement)?|conflicts?\s+of\s+interests?(\s+statement)?|declaration\s+of\s+(competing\s+)?interests?|disclosures?)$/],
  ["data_availability", /^(data(,?\s+(and\s+)?(materials|code|software))*,?(\s+and\s+(materials|code|software))?\s+availability(\s+statement)?|availability\s+of\s+data(\s+and\s+materials?)?|data\s+access(ibility)?|data\s+deposition|data\s+archiving|data\s+statement)$/],   // (The Plant Journal: Data Statement)
  ["code_availability", /^(code\s+availability|software\s+availability)$/],
  ["ethics", /^(ethics(\s+(declarations?|statement))?|ethics\s+approval(\s+and\s+consent\s+to\s+participate)?|research\s+ethics(\s+statement)?)$/],
  ["consent", /^consent\s+for\s+publication$/],
  ["abbreviations", /^(abbreviations|list\s+of\s+abbreviations)$/],
  ["accession_numbers", /^accession\s+numbers?$/],
  ["resource_availability", /^resource\s+availability$/],
  ["materials_availability", /^materials\s+availability$/],
  ["lead_contact", /^lead\s+contact$/],
  ["ai_declaration", /^declaration\s+of\s+generative\s+ai\b.*$/],
  ["authors_information", /^authors?['’]?\s+information$/],
  ["declarations", /^declarations$/],
  ["additional_information", /^additional\s+information$/],
  ["supplementary", /^(supplementa(l|ry)\s+(information|materials?|data)|supporting\s+information)$/],
  ["extended_data", /^extended\s+data\b.*$/],
];
export const KNOWN_KINDS = new Set(KINDS.map(([k]) => k));
// Parts a journal may not use (unlike sections such as Results, which are only renamed)
export const PART_KINDS = new Set(["significance", "highlights", "etoc", "graphical_abstract", "author_summary",
  "one_sentence_summary", "short_summary", "in_a_nutshell", "plain_summary", "keywords"]);

export function kindOf(text) {
  const t = String(text || "").toLowerCase()
    .replace(/\s*\([^)]*\)\s*/g, " ")            // ("(optional)", "(or Results & Discussion)")
    .replace(/^\s*(?:\d+(?:\.\d+)*|[ivx]+)[.)]?\s+/, "")   // (a number before it)
    .replace(/[\s:.]+$/, "").replace(/\s+/g, " ").trim();
  for (const [kind, re] of KINDS) if (re.test(t)) return kind;
  return null;
}

// The journal's spec in use (set by the app), for the pages, the exports and the numbering
export const sectionUse = { spec: null, name: "" };

const entries = (spec) => (spec ? [...(spec.front || []), ...(spec.body || []), ...(spec.back || [])] : []);

// How the journal uses a kind: {name, rank, headed, required, hint, limit}, "unused", or null (not
// one it says anything about). spec.omit: kinds it takes elsewhere (PLOS's submission form takes
// funding and the like), so they're left out of the manuscript as unused parts are
export function useOf(spec, kind) {
  if (!spec || !kind) return null;
  if (spec.omit && spec.omit.includes(kind)) return "unused";
  const list = entries(spec);
  const k = list.findIndex((e) => e[0] === kind);
  if (k < 0) return PART_KINDS.has(kind) ? "unused" : null;
  const [, name, opts = {}] = list[k];
  return { name, rank: k, headed: opts.headed !== false, required: !!opts.required, hint: opts.hint || "", limit: opts.limit || null };
}

// The document's sections: the headings at its top level of the first level used, each to the
// next such heading. [{kind, name, pos, end, level, node}]
export function sectionsOf(doc) {
  let level = 9;
  doc.forEach((n) => { if (n.type === N.heading) level = Math.min(level, n.attrs.level); });
  const out = [];
  doc.forEach((n, pos) => {
    if (n.type === N.heading && n.attrs.level === level) out.push({ kind: kindOf(n.textContent), name: n.textContent, pos, end: pos + n.nodeSize, level, node: n });
    // (the supplement comes last whatever the journal's order: it isn't part of the section before it)
    else if (out.length && n.type !== N.supplement && n.type !== N.supplement_link) out[out.length - 1].end = pos + n.nodeSize;
  });
  return out;
}

// For the pages and the exports: each top-level section heading's kind, by position (a two-column
// template sets its columns by section: prose.lua, section 9)
export function sectionKinds(doc) {
  const out = new Map();
  for (const s of sectionsOf(doc)) if (s.kind) out.set(s.pos, s.kind);
  return out;
}

// For the pages and the exports: a heading's use ("unused": the section left out; "headless": the
// heading left out, its text kept), or null
export function headingUse(node, spec = sectionUse.spec) {
  const use = useOf(spec, kindOf(node.textContent));
  if (use === "unused") return "unused";
  return use && !use.headed ? "headless" : null;
}

// The section headings the journal leaves out ("unused": the section; "headless": the heading
// alone), by position: for the pages, the exports and the numbering
export function sectionMarks(doc, spec = sectionUse.spec) {
  const out = new Map();
  if (!spec) return out;
  for (const s of sectionsOf(doc)) {
    const use = headingUse(s.node, spec);
    if (use) out.set(s.pos, { use, end: s.end });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// What a journal asks of the document's sections: {renames: [{pos, from, to}], order (the sections
// in the journal's order, or null when they're in it), moved: [names], missing: [{kind, name,
// hint}], unused: [names], headless: [names]}
export function planSections(doc, spec) {
  const out = { renames: [], order: null, moved: [], missing: [], unused: [], headless: [] };
  if (!spec) return out;
  const secs = sectionsOf(doc);
  for (const s of secs) {
    const use = useOf(spec, s.kind);
    if (use === "unused") { out.unused.push(s.name); continue; }
    if (!use) continue;
    if (use.name && use.name !== s.name.trim()) out.renames.push({ pos: s.pos, from: s.name, to: use.name });
    if (!use.headed) out.headless.push(use.name);
  }
  // The order: each section the journal ranks leads a group, the ones it doesn't follow the one before
  const groups = [];
  for (const s of secs) {
    const use = useOf(spec, s.kind);
    const rank = use && use !== "unused" ? use.rank : null;
    if (rank !== null || !groups.length) groups.push({ rank: rank === null ? -1 : rank, secs: [s] });
    else groups[groups.length - 1].secs.push(s);
  }
  const sorted = groups.map((g, i) => ({ ...g, i })).sort((a, b) => a.rank - b.rank || a.i - b.i);
  if (sorted.some((g, i) => g.i !== i)) {
    out.order = sorted;
    const lis = new Set();   // (the sections that keep their places: the longest run already in order)
    let best = [];
    const ranks = groups.map((g) => g.rank);
    const tails = [];
    ranks.forEach((r, i) => {
      let k = tails.findIndex((t) => ranks[t] > r);
      if (k < 0) k = tails.length;
      tails[k] = i;
      best[i] = k ? tails[k - 1] : -1;
    });
    for (let i = tails[tails.length - 1]; i !== undefined && i >= 0; i = best[i]) lis.add(i);
    out.moved = groups.filter((g, i) => !lis.has(i)).map((g) => g.secs[0].name);
  }
  // The sections it requires that aren't there
  const have = new Set(secs.map((s) => s.kind));
  for (const [kind, name, opts = {}] of entries(spec)) if (opts.required && !have.has(kind)) out.missing.push({ kind, name, hint: opts.hint || "" });
  return out;
}

// The sections renamed, one transaction
export function renameSections(state, spec) {
  const plan = planSections(state.doc, spec);
  if (!plan.renames.length) return null;
  const tr = state.tr;
  for (const r of plan.renames) {
    const node = tr.doc.nodeAt(tr.mapping.map(r.pos));
    const at = tr.mapping.map(r.pos);
    tr.replaceWith(at + 1, at + node.nodeSize - 1, schema.text(r.to, node.firstChild ? node.firstChild.marks : []));
  }
  return tr;
}

// The sections in the journal's order (what comes before the first section stays where it is)
export function orderSections(state, spec) {
  const plan = planSections(state.doc, spec);
  if (!plan.order) return null;
  const secs = plan.order.flatMap((g) => g.secs);
  const from = Math.min(...secs.map((s) => s.pos)), to = Math.max(...secs.map((s) => s.end));
  const blocks = [];
  for (const s of secs) state.doc.nodesBetween(s.pos, s.end, (n, pos) => { if (pos >= s.pos && pos < s.end) blocks.push(n); return false; });
  // (the sections moved, not all of it replaced: what someone else is writing in the others stays)
  const doc = state.doc, tr = state.tr;
  const next = doc.copy(doc.slice(0, from).content.append(Fragment.fromArray(blocks)).append(doc.slice(to).content));
  return smallest(tr, next) ? tr : tr.replaceWith(from, to, blocks);
}

// The sections the journal requires added, each with its placeholder, after the section before it
// in the journal's order (front parts after the abstract and the authors, before the first section).
// opts.credit: the Author contributions get the CRediT block in place of the placeholder (a journal
// that has it by default: credit.js creditByDefault)
export function addSections(state, spec, opts = {}) {
  const plan = planSections(state.doc, spec);
  if (!plan.missing.length) return null;
  const tr = state.tr;
  for (const m of plan.missing) {
    const secs = sectionsOf(tr.doc);
    const rank = useOf(spec, m.kind).rank;
    let at = null;
    for (const s of secs) {
      const u = useOf(spec, s.kind);
      if (u && u !== "unused" && u.rank < rank) at = s.end;
      if (u && u !== "unused" && u.rank > rank && at === null) { at = s.pos; break; }
    }
    if (at === null) at = secs.length ? (rank < 0 ? secs[0].pos : secs[secs.length - 1].end) : tr.doc.content.size;
    const level = secs.length ? secs[0].level : 1;
    const nodes = [N.heading.create({ level }, schema.text(m.name))];
    if (opts.credit && m.kind === "author_contributions") nodes.push(N.credit_block.create());
    else if (m.hint) nodes.push(N.paragraph.create(null, schema.text(m.hint)));
    tr.insert(at, nodes);
  }
  return tr;
}

// The limits a journal's structure gives its parts (where its limits data has none): the summary
// kinds' words (a significance statement, an author summary…), the keywords, the abstract's words
const SUMMARY_KINDS = new Set(["significance", "author_summary", "short_summary", "etoc", "in_a_nutshell", "plain_summary", "one_sentence_summary"]);
export function structureLimits(spec) {
  const out = {};
  for (const [kind, , opts = {}] of entries(spec)) {
    const l = opts.limit;
    if (!l) continue;
    if (SUMMARY_KINDS.has(kind) && l.words) out.summary_words = l.words;
    if (kind === "keywords" && l.items) out.keywords = l.items;
  }
  if (spec && spec.abstract && spec.abstract.words) out.abstract_words = spec.abstract.words;
  if (spec && spec.keywords && spec.keywords.max) out.keywords = spec.keywords.max;
  return out;
}

// In the editor: a part the journal doesn't use greyed, with a note on its heading; a heading it
// doesn't print marked so
export function structurePlugin() {
  return new Plugin({
    props: {
      decorations(state) {
        const marks = sectionMarks(state.doc);
        if (!marks.size) return null;
        const name = sectionUse.name || "this journal";
        const decos = [];
        for (const [pos, m] of marks) {
          const head = state.doc.nodeAt(pos);
          if (m.use === "unused") {
            decos.push(Decoration.node(pos, pos + head.nodeSize, { class: "prose-unused prose-unused-head", "data-note": `Not used by ${name}: kept, and left out of its pages and exports` }));
            state.doc.nodesBetween(pos + head.nodeSize, m.end, (n, p) => { if (p >= pos + head.nodeSize && p < m.end) decos.push(Decoration.node(p, p + n.nodeSize, { class: "prose-unused" })); return false; });
          } else {
            decos.push(Decoration.node(pos, pos + head.nodeSize, { class: "prose-headless", "data-note": `No heading in ${name}: its text is printed` }));
          }
        }
        return DecorationSet.create(state.doc, decos);
      },
    },
  });
}
