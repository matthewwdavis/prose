// Versions, like LaTeX's \iftoggle (View ▸ Version, Format ▸ Version: versions.js): the model, with
// nothing of the window in it.
//
// Text, or a whole figure, table or equation, can be in only some of the document's versions
// ("Paper", "Thesis"): it carries the version mark with their names (schema.js). Text without it is
// in every version, and text in none is left out (leaveout.js). One version is shown at a time, or all
// of them (shown null). What isn't in the version shown is, for the pages, the counts, the numbers,
// Check for Submission and every export, as if it were left out: resolveVersion gives the document
// with the leftout mark on it, and no version marks left, its positions unchanged, so all of Leave
// Out's handling applies to it as it is.

import { Transform } from "prosemirror-transform";
import { Fragment } from "prosemirror-model";
import { schema } from "./schema.js";
import { WHOLE, setAsPrinted } from "./leaveout.js";

const VM = schema.marks.version, LO = schema.marks.leftout;

// 1. The version shown: its name, or null for all of them (set by the app as the document opens and
// as the view changes: versions.js)
let shown = null;
export const shownVersion = () => shown;
export function setShownVersion(name) { shown = typeof name === "string" && name ? name : null; }

// The versions a node is in (the names on its mark), or null: every version
export function versionsOf(node) {
  const m = node && node.marks && node.marks.length ? node.marks.find((x) => x.type === VM) : null;
  return m ? m.attrs.names : null;
}

// Whether a node is in a version (null: all of them, and so is everything)
export const inVersion = (node, name) => { const v = versionsOf(node); return !v || name == null || v.includes(name); };

// Whether the document has any text or block in some versions only
const MARKED = new WeakMap();
export function hasVersionMarks(doc) {
  if (!doc) return false;
  if (MARKED.has(doc)) return MARKED.get(doc);
  let found = false;
  doc.descendants((n) => {
    if (found) return false;
    if (n.marks.length && n.marks.some((m) => m.type === VM)) found = true;
    return !found;
  });
  MARKED.set(doc, found);
  return found;
}

// Every version name used in the document, in the order first met
export function namesUsed(doc) {
  const out = [];
  if (!hasVersionMarks(doc)) return out;
  doc.descendants((n) => { for (const v of versionsOf(n) || []) if (!out.includes(v)) out.push(v); return true; });
  return out;
}

// 2. The document as a version prints it (name; null: all versions): what's in other versions only
// carries the leftout mark, and no version mark is left. Positions are unchanged (only marks
// change), so a place in it is the same place in the document. Kept for each document and version
const RESOLVED = new WeakMap();
export function resolveVersion(doc, name = shown) {
  if (!hasVersionMarks(doc)) return doc;
  let per = RESOLVED.get(doc);
  if (!per) RESOLVED.set(doc, (per = new Map()));
  const key = name == null ? "" : `=${name}`;
  if (per.has(key)) return per.get(key);
  const tr = new Transform(doc);
  doc.descendants((node, pos) => {
    const v = versionsOf(node);
    if (!v) return true;
    const out = name != null && !v.includes(name);
    if (node.isInline) {
      tr.removeMark(pos, pos + node.nodeSize, VM);
      if (out) tr.addMark(pos, pos + node.nodeSize, LO.create());
    } else {
      tr.removeNodeMark(pos, VM);
      if (out && !node.marks.some((m) => m.type === LO)) tr.addNodeMark(pos, LO.create());
    }
    return true;
  });
  per.set(key, tr.doc);
  MARKED.set(tr.doc, false);
  return tr.doc;
}

// What the counts and numbers in the window are worked out from: the version shown (numbering.js,
// wordcount.js); with all versions shown, the document itself (its version marks change no count)
export const viewOf = (doc) => (shown == null || !doc ? doc : resolveVersion(doc, shown));

// What isn't in the version shown, for a walk over the document (refs.js citedInOrder, so the
// reference list and pane have only the version's references, as its pages do): (node, pos) => true
// for a node out of it, or null with all versions shown. Text left out is in no version, so it's out
// of the one shown too (its references, listed, took numbers the text and the pages don't give them)
export function outOfShown(doc) {
  if (shown == null || !doc) return null;
  const view = viewOf(doc);
  return (_node, pos) => { const v = view.nodeAt(pos); return !!v && v.marks.some((m) => m.type === LO); };
}

// (the pages and every export: leaveout.js withoutLeftOut and printedDoc)
setAsPrinted((doc) => resolveVersion(doc, shown));

// 3. Marking: a node read back from a saved file (Div.version: pandoc.js) in these versions. A block
// that isn't text takes the mark itself; text takes it on its words; a list or quote, on what's in it
export function markVersion(node, names) {
  const mark = VM.create({ names });
  if (WHOLE.has(node.type.name) || node.isInline) return node.mark(mark.addToSet(node.marks));
  if (node.inlineContent) {
    const kids = [];
    node.forEach((c) => kids.push(c.mark(mark.addToSet(c.marks))));
    return node.type.create(node.attrs, Fragment.from(kids), node.marks);
  }
  if (node.isLeaf) return node;
  const kids = [];
  node.forEach((c) => kids.push(markVersion(c, names)));
  return node.type.create(node.attrs, Fragment.from(kids), node.marks);
}

// A version mark's names as saved (Span.version / Div.version: a JSON list), or null
export function readNames(value) {
  try {
    const v = JSON.parse(value);
    return Array.isArray(v) && v.length && v.every((x) => typeof x === "string") ? v : null;
  } catch { return null; }
}
