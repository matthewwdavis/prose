// Table notes (Table ▸ Note): a note under a table, and its marker in a cell or the caption. Each
// note is lettered (a, b, c; or *, †, ‡ as the journal marks them: journals.py TABLE_NOTES) by where
// its marker first comes in the table, caption first, then row by row; a note no marker points to is
// a general note ("Values are means ± SD"), unmarked, and comes first. The notes stay where they
// were typed and are shown, and exported, in that order. (Browser-free: the tests import it.)

import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema, newId } from "./schema.js";
import { notOurs } from "./turns.js";

const N = schema.nodes;

// 1. The journal's markers: letters by default; a list of symbols goes on doubled (**, ††, ‡‡), as
// Science's and PNAS's do
export const DEFAULT_NOTES = { marks: "letters", italic: false };
let style = { ...DEFAULT_NOTES };
export function setNoteStyle(spec) { style = { ...DEFAULT_NOTES, ...(spec || {}) }; }
export const noteStyle = () => style;

export function noteMark(n, spec = style) {
  if (!(n >= 1)) return "?";
  const list = Array.isArray(spec.marks) && spec.marks.length ? spec.marks : null;
  if (list) return list[(n - 1) % list.length].repeat(Math.floor((n - 1) / list.length) + 1);
  // (letters: a … z, then aa, ab …)
  let s = "", k = n;
  while (k > 0) { k--; s = String.fromCharCode(97 + (k % 26)) + s; k = Math.floor(k / 26); }
  return s;
}

// 2. One table's notes: their ids in the order typed, and the marked ones' numbers (by first marker)
export function tableNotes(tf) {
  const ids = [], markers = [];
  tf.forEach((c) => {
    if (c.type === N.table_notes) c.forEach((n) => ids.push(n.attrs.id));
    else c.descendants((n) => { if (n.type === N.tnote_ref) markers.push(n.attrs.note); return true; });
  });
  const known = new Set(ids), order = new Map();
  for (const m of markers) if (known.has(m) && !order.has(m)) order.set(m, order.size + 1);
  return { ids, order, missing: markers.filter((m) => !known.has(m)) };
}

// Every table's: label (id → its letter or symbol; "" for a general note), rank (0 for a general
// note, else its number: the order the notes are shown in)
export function noteLabels(doc, spec = style) {
  const label = new Map(), rank = new Map();
  doc.descendants((n) => {
    if (n.type !== N.table_figure) return true;
    const { ids, order } = tableNotes(n);
    for (const id of ids) {
      label.set(id, order.has(id) ? noteMark(order.get(id), spec) : "");
      rank.set(id, order.get(id) || 0);
    }
    return false;
  });
  return { label: (id) => label.get(id), rank: (id) => rank.get(id) || 0, italic: !!spec.italic };
}

// The notes in the order they're shown (general ones first, as typed; then by letter)
export function sortedNotes(notesNode, labels) {
  const list = [];
  notesNode.forEach((n, _o, i) => list.push({ n, i }));
  list.sort((a, b) => labels.rank(a.n.attrs.id) - labels.rank(b.n.attrs.id) || a.i - b.i);
  return list.map((x) => x.n);
}

// 3. Table ▸ Note: in a cell or the caption, a marker there and its note; in the notes, a general
// note. The cursor goes to the new note.
export function insertTableNote(state, dispatch) {
  const { $from } = state.selection;
  let d = $from.depth;
  while (d > 0 && $from.node(d).type !== N.table_figure) d--;
  if (!d) return false;
  if (!dispatch) return true;
  const tfPos = $from.before(d);
  const inside = $from.depth > d ? $from.node(d + 1).type : null;
  const marked = inside === N.table || inside === N.table_caption;
  const id = newId("tn");
  const tr = state.tr;
  // (the marker after what's selected, as Word puts a footnote's; several cells selected: the last)
  const sel = state.selection;
  if (marked) tr.insert(sel instanceof TextSelection ? sel.to : TextSelection.near(sel.$head).to, N.tnote_ref.create({ note: id }));
  const tf = tr.doc.nodeAt(tfPos);
  const note = N.table_note.create({ id });
  let at;
  if (tf.childCount > 2 && tf.lastChild.type === N.table_notes) {
    at = tfPos + tf.nodeSize - 2;   // (the end of the notes)
    tr.insert(at, note);
  } else {
    at = tfPos + tf.nodeSize - 1;   // (the end of the table, after it: notes of its own)
    tr.insert(at, N.table_notes.create(null, note));
    at += 1;
  }
  tr.setSelection(TextSelection.create(tr.doc, at + 1));
  tr.setMeta(notesKey, "insert");
  dispatch(tr.scrollIntoView());
  return true;
}

// Backspace at the start of a note: an empty one goes (and the notes, with the last of them); the
// first one's words aren't pulled up into the table
export function tableNoteBackspace(state, dispatch) {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type !== N.table_note || $from.parentOffset > 0) return false;
  const notes = $from.node($from.depth - 1);
  const index = $from.index($from.depth - 1);
  if ($from.parent.content.size === 0) {
    if (dispatch) {
      const tr = state.tr;
      if (notes.childCount === 1) {
        const start = $from.before($from.depth - 1);
        tr.delete(start, start + notes.nodeSize);
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.max(0, start - 1)), -1));
      } else {
        const start = $from.before();
        tr.delete(start, start + $from.parent.nodeSize);
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.max(0, start - (index > 0 ? 1 : -1))), index > 0 ? -1 : 1));
      }
      dispatch(tr.scrollIntoView());
    }
    return true;
  }
  return index === 0;   // (the first note: nothing above it to join; a later one joins the one above)
}

// 4. The letters on screen (the markers' and the notes'), the notes shown in order, and each note's
// id kept its own (Enter splits a note; a paste may bring one twice)
export const notesKey = new PluginKey("tablenotes");

function decorate(doc) {
  const labels = noteLabels(doc);
  const decos = [];
  doc.descendants((n, pos) => {
    if (n.type !== N.table_figure) return true;
    const { ids } = tableNotes(n);
    const known = new Set(ids);
    n.descendants((c, p) => {
      const at = pos + 1 + p;
      if (c.type === N.tnote_ref) {
        const missing = !known.has(c.attrs.note);
        decos.push(Decoration.node(at, at + 1, { "data-label": missing ? "?" : labels.label(c.attrs.note),
          class: (labels.italic ? "italic" : "") + (missing ? " missing" : ""),
          title: missing ? "This marker's note was deleted: delete the marker, or Table ▸ Note to write one" : "" }));
      } else if (c.type === N.table_note) {
        const l = labels.label(c.attrs.id);
        decos.push(Decoration.node(at, at + c.nodeSize, { "data-label": l, style: `order: ${labels.rank(c.attrs.id)}`,
          class: (l ? "marked" : "general") + (labels.italic ? " italic" : "") + (c.content.size ? "" : " empty") }));
        return false;
      }
      return true;
    });
    return false;
  });
  return DecorationSet.create(doc, decos);
}

export function tableNotesPlugin() {
  return new Plugin({
    key: notesKey,
    state: {
      init: (_c, state) => decorate(state.doc),
      apply: (tr, old, _o, state) => (tr.docChanged || tr.getMeta(notesKey) === "style" ? decorate(state.doc) : old),
    },
    props: { decorations: (state) => notesKey.getState(state) },
    appendTransaction(trs, _old, state) {
      if (!trs.some((t) => t.docChanged) || notOurs(trs)) return null;
      const seen = new Set();
      let tr = null;
      state.doc.descendants((n, pos) => {
        if (n.type === N.table_note) {
          if (!n.attrs.id || seen.has(n.attrs.id)) {
            tr = tr || state.tr;
            tr.setNodeMarkup(pos, null, { ...n.attrs, id: newId("tn") });
          } else seen.add(n.attrs.id);
          return false;
        }
        return !n.isTextblock;
      });
      if (tr) tr.setMeta("addToHistory", false);
      return tr;
    },
  });
}
