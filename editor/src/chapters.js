// A dissertation's chapters from its author's papers (Insert ▸ Chapter from Paper): the paper's
// prose document as a chapter, read-only, made again whenever the paper is saved (Unlink to edit it
// here). The paper's title is the chapter's Heading 1 and its headings go down a level; it can have
// a note on where it was published, the paper's abstract, its statements (acknowledgements, author
// contributions, data availability…) and its supplement as the chapter's appendix, where the
// supplementary figures and tables are numbered on from the chapter's (Figure 2.7). The paper's
// changes are taken as accepted and its comments left out; its ids get the chapter's own suffix, so
// two chapters never share one. (Browser-free: the tests import it.)

import { Plugin, PluginKey } from "prosemirror-state";
import { AddMarkStep, RemoveMarkStep, AddNodeMarkStep, RemoveNodeMarkStep } from "prosemirror-transform";
import { Fragment } from "prosemirror-model";
import { schema } from "./schema.js";
import { pandocToDoc } from "./pandoc.js";
import { clean } from "./submission.js";
import { isBackMatter } from "./headings.js";
import { panelsText } from "./figrefs.js";
import { textNodes } from "./terms.js";

const N = schema.nodes, M = schema.marks;
export const DEFAULT_PARTS = { note: true, abstract: true, appendix: true, statements: true };
const REFS = new Set(["references", "bibliography", "literature cited", "works cited", "references cited"]);
const plain = (t) => t.trim().toLowerCase().replace(/[.:]$/, "");
// (the supplement's kinds, numbered on with the chapter's: their ids become the main text's kinds)
const KIND = { sfig: "fig", efig: "fig", stbl: "tbl", seq: "eq", snote: "sec" };

export const fileName = (p) => String(p || "").split(/[\\/]/).pop();

// The words on where it was published, from the paper's details (to rewrite: the citation, a DOI)
export function defaultNote(meta = {}, journalName = "") {
  const authors = (meta.authors || []).map((a) => [a.given, a.family].filter(Boolean).join(" ")).filter(Boolean);
  const who = authors.length > 3 ? `${authors.slice(0, 3).join(", ")} et al.` : authors.join(", ");
  const parts = [who, String(meta.title || "").trim(), journalName].filter(Boolean).map((x) => x.replace(/[.\s]+$/, ""));
  const cite = parts.length ? `${parts.join(". ")}.` : "";
  return `This chapter was published as: ${cite || "[the paper's citation]"} It is reproduced here with the permission of its co-authors.`;
}

// Every node again, children first: f(node, content) gives the new node (or nodes, or null)
function mapTree(node, f) {
  if (node.isText) return f(node, null);
  const kids = [];
  node.forEach((c) => {
    const r = mapTree(c, f);
    if (Array.isArray(r)) kids.push(...r);
    else if (r) kids.push(r);
  });
  return f(node, Fragment.fromArray(kids));
}

// Headings down a level (to Heading 3 at most), here and in what holds them (a landscape page)
function demote(node, by) {
  return mapTree(node, (n, content) => {
    if (n.isText) return n;
    if (n.type === N.heading) return n.type.create({ ...n.attrs, level: Math.min(3, n.attrs.level + by) }, content, n.marks);
    return n.copy(content);
  });
}

// 1. The chapter's blocks from the paper (its pandoc JSON, as read from its file)
export function chapterBlocks(paperPandoc, { key, parts = DEFAULT_PARTS, note = "" } = {}) {
  parts = { ...DEFAULT_PARTS, ...(parts || {}) };
  const doc = clean(pandocToDoc(paperPandoc).doc);
  let title = null, abstract = null, supplement = null;
  const body = [];
  doc.forEach((n) => {
    if (n.type === N.title) title = n;
    else if (n.type === N.abstract) abstract = n;
    else if (n.type === N.supplement) supplement = n;
    else if (n.type !== N.supplement_link) body.push(n);   // (a supplement in a file of its own isn't here)
  });
  const out = [N.heading.create({ level: 1, id: `sec-ch-${key}` }, title && title.content.size ? title.content : schema.text("Untitled paper"))];
  if (parts.note && note.trim()) out.push(N.paragraph.create(null, schema.text(note.trim(), [M.em.create()])));
  if (parts.abstract && abstract && abstract.textContent.trim()) {
    out.push(N.heading.create({ level: 2, unnumbered: true }, schema.text("Abstract")));
    abstract.forEach((p) => out.push(p));
  }
  // The paper's sections, a level down; its reference list goes (the chapter has its own), and its
  // statements unless they're wanted; its own contents lists go
  let skip = 0;
  for (const n of body) {
    if (n.type === N.heading) {
      if (skip && n.attrs.level <= skip) skip = 0;
      if (!skip && (REFS.has(plain(n.textContent)) || (!parts.statements && isBackMatter(n.textContent)))) { skip = n.attrs.level; continue; }
    }
    if (skip || n.type === N.toc) continue;
    out.push(demote(n, 1));
  }
  // The supplement, as the chapter's appendix (its data files as their names and legends)
  const supp = { fig: 0, tbl: 0, data: 0 }, dataNo = new Map(), suppNo = new Map();
  if (supplement) {
    supplement.forEach((c) => {
      const id = c.attrs && c.attrs.id;
      if (c.type === N.figure && id) suppNo.set(id, ["Supplementary Fig.", ++supp.fig]);
      if (c.type === N.table_figure && id) suppNo.set(id, ["Supplementary Table", ++supp.tbl]);
      if (c.type === N.data_file) { ++supp.data; if (id) dataNo.set(id, supp.data); }
    });
  }
  if (parts.appendix && supplement) {
    out.push(N.heading.create({ level: 2, unnumbered: true }, schema.text("Appendix: Supplementary Information")));
    supplement.forEach((c) => {
      if (c.type === N.data_file) {
        const n = dataNo.get(c.attrs.id) || "";
        out.push(N.paragraph.create(null, [schema.text(`Supplementary Data ${n}.`, [M.strong.create()]),
          schema.text(` ${c.attrs.name || "A data file"}${c.textContent.trim() ? `: ${c.textContent.trim()}` : ""} (published with the paper).`)]));
        return;
      }
      out.push(demote(c, 2));
    });
  }
  return withChapterIds(out, key, { appendix: !!(parts.appendix && supplement), dataNo, suppNo });
}

// 2. The ids: each with the chapter's suffix (the supplement's as the main text's kinds); what
// refers to them follows. A reference to what the chapter leaves out (the supplement, without the
// appendix) becomes its words ("Supplementary Fig. 2"); a number linked to R's file, its text (the
// chapter follows the paper, not the file); a table linked to a file, unlinked
function withChapterIds(blocks, key, { appendix, dataNo, suppNo }) {
  const ids = new Map();
  const want = (id) => {
    if (!id) return id;
    if (!ids.has(id)) {
      const [kind, ...rest] = id.split("-");
      ids.set(id, `${KIND[kind] || kind}-${rest.join("-")}-${key}`);
    }
    return ids.get(id);
  };
  const seen = new Set();
  const collect = (n) => n.descendants((c) => { if (c.attrs && c.attrs.id && c.type !== N.tnote_ref) seen.add(c.attrs.id); return true; });
  blocks.forEach((b) => { if (b.attrs && b.attrs.id) seen.add(b.attrs.id); collect(b); });
  const keep = (marks) => marks.filter((m) => m.type !== M.lineref && m.type !== M.comment);
  return blocks.map((b) => mapTree(b, (n, content) => {
    if (n.isText) return n.mark(keep(n.marks));
    if (n.type === N.xref) {
      const t = n.attrs.target;
      if (seen.has(t) && !(String(t).startsWith("sec-ch-"))) return n.type.create({ ...n.attrs, target: want(t) }, null, keep(n.marks));
      if (String(t).startsWith("sec-ch-")) return n;
      // (left out of the chapter: its words)
      const words = dataNo.has(t) ? `Supplementary Data ${dataNo.get(t)}` : suppNo.has(t) ? suppNo.get(t).join(" ") : null;
      // (a figure reference's own panel letters after its words: figrefs.js section 6)
      return words ? schema.text(words + panelsText(n, words.split(" ").pop()), keep(n.marks)) : n.type.create(n.attrs, null, keep(n.marks));
    }
    if (n.type === N.tnote_ref) return n.type.create({ ...n.attrs, note: want(n.attrs.note) }, null, keep(n.marks));
    if (n.type === N.value) return schema.text(n.attrs.text || "?", keep(n.marks));
    if (n.type === N.term) return textNodes(n.attrs.runs, keep(n.marks));   // (a defined term's use: its text, terms.js)
    const attrs = { ...n.attrs };
    if (attrs.id && !String(attrs.id).startsWith("sec-ch-")) attrs.id = want(attrs.id);
    if (n.type === N.table_figure) attrs.source = null;
    // (the paper follows the figure's file; a page of the paper's isn't one of the dissertation's)
    if (n.type === N.figure) { attrs.original = ""; attrs.journalCopy = ""; attrs.placePage = null; }
    return n.type.create(attrs, content, keep(n.marks));
  }));
}

// 3. A chapter whose paper was saved again: made again (its parts and note kept)
export function chapterNode(paperPandoc, attrs) {
  const blocks = chapterBlocks(paperPandoc, attrs);
  return N.paper_chapter.create(attrs, blocks);
}

// The document's chapters from papers: [{pos, node}]
export function paperChapters(doc) {
  const out = [];
  doc.forEach((n, pos) => { if (n.type === N.paper_chapter) out.push({ pos, node: n }); });
  return out;
}

// The chapter the selection is in, or null
export function chapterAt(state) {
  const $f = state.selection.$from;
  for (let d = $f.depth; d > 0; d--) if ($f.node(d).type === N.paper_chapter) return { pos: $f.before(d), node: $f.node(d) };
  if (state.selection.node && state.selection.node.type === N.paper_chapter) return { pos: state.selection.from, node: state.selection.node };
  return null;
}

// Unlinked: its blocks, the author's to edit
export function unlinkChapter(state, pos) {
  const n = state.doc.nodeAt(pos);
  if (!n || n.type !== N.paper_chapter) return null;
  return state.tr.replaceWith(pos, pos + n.nodeSize, n.content).setMeta(chapterKey, "unlink");
}

// 4. Read-only: a change within a chapter is refused (the whole chapter deleted or moved is fine,
// and formatting, which goes when the paper is next read); one marked linkedUpdate (the paper
// saved) goes through
export const chapterKey = new PluginKey("chapters");

function ranges(doc) {
  const out = [];
  doc.forEach((n, pos) => { if (n.type === N.paper_chapter) out.push([pos, pos + n.nodeSize]); });
  return out;
}

export function chapterStepAllowed(step, rs) {
  for (const [a, b] of rs) {
    const within = step.from < b - 1 && step.to > a + 1;   // (touches what's inside it)
    const whole = step.from <= a && step.to >= b;
    if (!within) continue;
    if (step instanceof AddMarkStep) {
      if (step.mark.type.name === "insertion" || step.mark.type.name === "deletion") return false;
      continue;
    }
    if (step instanceof RemoveMarkStep || step instanceof AddNodeMarkStep || step instanceof RemoveNodeMarkStep) continue;
    if (!whole) return false;
  }
  return true;
}

export function chaptersPlugin(onRefused = () => {}) {
  return new Plugin({
    key: chapterKey,
    filterTransaction(tr, state) {
      if (!tr.docChanged || tr.getMeta(chapterKey) || tr.getMeta("linkedUpdate")) return true;
      if (!ranges(state.doc).length) return true;
      for (let i = 0; i < tr.steps.length; i++) {
        if (!chapterStepAllowed(tr.steps[i], ranges(tr.docs[i]))) { onRefused(); return false; }
      }
      return true;
    },
  });
}
