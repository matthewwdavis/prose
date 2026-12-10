// The Submission Package's versions of the document (app.js sends them to prose/exporting.py):
// clean (tracked changes accepted, comments left out), marked (the changes shown, comments left out:
// a revision's marked-up copy), blinded (no authors: double-anonymised review) and its title page.
// Each is made on a copy; the document itself is untouched.

import { EditorState } from "prosemirror-state";
import { applySuggestions } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { typedAuthors, authorParagraphs } from "./switching.js";
import { sectionsOf } from "./structure.js";

const N = schema.nodes, M = schema.marks;

export function hasChanges(doc) {
  let found = false;
  doc.descendants((n) => {
    if (found) return false;
    if (n.marks.some((m) => m.type.name === "insertion" || m.type.name === "deletion")) found = true;
    return !found;
  });
  return found;
}

export function withoutComments(doc) {
  const st = EditorState.create({ schema, doc });
  return st.apply(st.tr.removeMark(0, doc.content.size, M.comment)).doc;
}

// The changes accepted, as Review ▸ Accept All Changes would
export function accepted(doc) {
  const st = EditorState.create({ schema, doc });
  let out = doc;
  applySuggestions(st, (tr) => { out = st.apply(tr).doc; });
  return out;
}

export const clean = (doc) => withoutComments(accepted(doc));

// What a blinded manuscript leaves out (to the title page): the authors typed under the title, and the
// sections that name them
const NAMING = new Set(["acknowledgements", "funding", "author_contributions"]);

// The blinded manuscript and what it left out: {doc, removed: [nodes]}
export function blinded(doc) {
  let st = EditorState.create({ schema, doc });
  const removed = [];
  const tr = st.tr;
  for (const s of [...sectionsOf(doc)].reverse()) {
    if (!NAMING.has(s.kind)) continue;
    const nodes = [];
    doc.nodesBetween(s.pos, s.end, (n, pos) => { if (pos >= s.pos && pos < s.end) nodes.push(n); return false; });
    removed.unshift(...nodes);
    tr.delete(s.pos, s.end);
  }
  const typed = typedAuthors(doc);
  if (typed) tr.delete(tr.mapping.map(typed.from), tr.mapping.map(typed.to));
  // (the author block made from Document Info)
  doc.forEach((n, pos) => { if (n.type === N.author_block) tr.delete(tr.mapping.map(pos), tr.mapping.map(pos + n.nodeSize)); });
  st = st.apply(tr);
  return { doc: st.doc, removed };
}

// The title page: the title, the authors (Document Info's, with the marks of those who contributed
// equally in the journal's way, policy: authorblock.js equalPolicy; else the lines typed under the
// title), and what the blinded manuscript left out
export function titlePage(doc, meta, removed, policy) {
  let title = null;
  doc.forEach((n) => { if (n.type === N.title && !title) title = n; });
  const typed = typedAuthors(doc);
  const authors = Array.isArray(meta.authors) && meta.authors.length ? authorParagraphs(meta, policy) : typed ? typed.paragraphs : [];
  const blocks = [title || N.title.create(), ...authors, ...removed];
  if (blocks.length === 1) blocks.push(N.paragraph.create());
  return N.doc.create(null, blocks);
}

// Document Info without the authors (a blinded manuscript's)
export function blindedMeta(meta) {
  const out = { ...meta };
  for (const k of ["authors", "affiliations", "running-head"]) delete out[k];
  return out;
}
