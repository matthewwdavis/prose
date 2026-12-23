// Tables and numbers linked to the files R writes (Insert ▸ Table from File, Value from File;
// prose/datalinks.py reads them): a linked table is locked (Unlink to edit it by hand; its caption
// and notes stay editable, and formatting its words is fine, as are table-note markers in it), and
// when its file changes it follows, cell by cell. With Track Changes on, a changed cell or number
// shows as a tracked change by "R: <file>", so co-authors see what the new analysis changed.
// (Browser-free: the tests import it.)

import { Plugin, PluginKey } from "prosemirror-state";
import { AddMarkStep, RemoveMarkStep, ReplaceStep, ReplaceAroundStep } from "prosemirror-transform";
import { schema, newId } from "./schema.js";

const N = schema.nodes, M = schema.marks;
export const fileName = (p) => String(p || "").split(/[\\/]/).pop();
export const linkAuthor = (path) => `R: ${fileName(path)}`;
const TRACK = new Set(["insertion", "deletion"]);
const isDeleted = (n) => n.marks.some((m) => m.type === M.deletion);

// 1. A table from a file's rows: the first row its header, its caption the file's name to rewrite
export function tableFromRows(rows, { header = true, caption = "", source = null } = {}) {
  const width = Math.max(1, ...rows.map((r) => r.length));
  const cell = (type, text) => type.create(null, N.paragraph.create(null, text ? schema.text(text) : null));
  const trs = (rows.length ? rows : [[""]]).map((r, i) => N.table_row.create(null, Array.from({ length: width }, (_, k) => cell(header && i === 0 ? N.table_header : N.table_cell, r[k] || ""))));
  const cap = caption || `Table caption (from ${fileName(source && source.path)}).`;
  return N.table_figure.create({ id: newId("tbl"), source }, [N.table_caption.create(null, schema.text(cap)), N.table.create(null, trs)]);
}

// A cell's text as it stands (words deleted with Track Changes, still waiting, left out)
export function cellText(cell) {
  const paras = [];
  cell.forEach((p) => {
    let t = "";
    p.forEach((ch) => { if (ch.isText && !isDeleted(ch)) t += ch.text; });
    paras.push(t);
  });
  return paras.join("\n");
}

const tableOf = (tf) => { let t = null; tf.forEach((c) => { if (c.type === N.table) t = c; }); return t; };

// The cells' text, row by row
export function rowsOf(tableFigure) {
  const rows = [];
  const table = tableOf(tableFigure);
  if (!table) return rows;
  table.forEach((row) => { const r = []; row.forEach((cell) => r.push(cellText(cell))); rows.push(r); });
  return rows;
}

// 2. A linked table brought up to its file: {node (the new table_figure), changed (cells), next (the
// next tracked-change id)}, null
// when nothing changed. Same shape: each changed cell rewritten (tracked: its words deleted and the
// new ones inserted, by R; a change of R's still waiting is replaced); another shape: the table made
// again (reshaped: true; its caption, notes and id kept). Table-note markers stay in their cells.
export function updatedTable(tf, rows, { track = false, author = "R", date = new Date().toISOString(), firstId = 1, source = null } = {}) {
  const old = rowsOf(tf);
  const width = Math.max(1, ...rows.map((r) => r.length));
  const sameShape = old.length === rows.length && old.every((r) => r.length === width);
  let id = firstId;
  const mark = (kind) => M[kind].create({ id: id++, author, date });
  const table = tableOf(tf);
  const attrs = { ...tf.attrs, source: source || tf.attrs.source };
  const refsIn = (cell) => { const out = []; cell.descendants((n) => { if (n.type === N.tnote_ref) out.push(n); return true; }); return out; };
  const firstPara = (cell) => (cell.firstChild && cell.firstChild.type === N.paragraph ? cell.firstChild.attrs : null);
  let changed = 0;
  if (sameShape && table) {
    const newRows = [];
    table.forEach((row, _o, i) => {
      const cells = [];
      row.forEach((cell, _p, k) => {
        const want = rows[i][k] || "";
        if (cellText(cell) === want) { cells.push(cell); return; }
        changed++;
        const runs = [];
        if (track) {
          const del = mark("deletion");
          cell.forEach((p) => p.forEach((ch) => {
            if (!ch.isText) return;
            if (isDeleted(ch)) runs.push(ch);   // (deleted earlier, still waiting: kept)
            else if (!ch.marks.some((m) => m.type === M.insertion && m.attrs.author === author)) runs.push(ch.mark(del.addToSet(ch.marks)));
            // (the file's own value still waiting goes: the new one takes its place. A person's waiting words stay, struck out)
          }));
        }
        if (want) runs.push(schema.text(want, track ? [mark("insertion")] : []));
        cells.push(cell.type.create(cell.attrs, N.paragraph.create(firstPara(cell), [...runs, ...refsIn(cell)])));
      });
      newRows.push(row.type.create(row.attrs, cells));
    });
    if (!changed) return null;
    const content = [];
    tf.forEach((c) => content.push(c.type === N.table ? N.table.create(table.attrs, newRows) : c));
    return { node: tf.type.create(attrs, content, tf.marks), changed, next: id };
  }
  // Another shape: made again (a header row if it had one; the markers back in the same cells)
  let header = true;
  if (table && table.firstChild) table.firstChild.forEach((c) => { if (c.type !== N.table_header) header = false; });
  const fresh = tableOf(tableFromRows(rows, { header, source: attrs.source }));
  const oldRefs = [];
  if (table) table.forEach((row, _o, i) => row.forEach((cell, _p, k) => { const r = refsIn(cell); if (r.length) oldRefs.push({ i, k, r }); }));
  const freshRows = [];
  fresh.forEach((row, _o, i) => {
    const cells = [];
    row.forEach((cell, _p, k) => {
      const keep = oldRefs.find((x) => x.i === i && x.k === k);
      cells.push(keep ? cell.type.create(cell.attrs, N.paragraph.create(null, [...cell.firstChild.content.content, ...keep.r])) : cell);
    });
    freshRows.push(row.type.create(row.attrs, cells));
  });
  const content = [];
  tf.forEach((c) => content.push(c.type === N.table ? N.table.create(null, freshRows) : c));
  return { node: tf.type.create({ ...attrs, colspecs: null }, content, tf.marks), changed: -1, reshaped: true, next: id };
}

// 3. Linked numbers: each value node read again ({path: {values}}); {tr, changed, names} or null.
// Tracked: the old number deleted and the new one put beside it, inserted, by R
export function updateValues(state, byPath, { track = false, date = new Date().toISOString(), firstId = 1 } = {}) {
  const tr = state.tr;
  let changed = 0, id = firstId;
  const spots = [];
  state.doc.descendants((n, pos) => {
    if (n.type !== N.value) return true;
    const got = byPath[n.attrs.source];
    if (!got || !got.values || !(n.attrs.name in got.values) || isDeleted(n)) return false;
    const want = got.values[n.attrs.name];
    if (want !== n.attrs.text) spots.push({ pos, n, want });
    return false;
  });
  for (const s of spots.reverse()) {
    changed++;
    const author = linkAuthor(s.n.attrs.source);
    const pending = s.n.marks.find((m) => m.type === M.insertion);
    if (track && !(pending && pending.attrs.author === author)) {
      const del = M.deletion.create({ id: id++, author, date }), ins = M.insertion.create({ id: id++, author, date });
      tr.setNodeMarkup(s.pos, null, s.n.attrs, del.addToSet(s.n.marks));
      tr.insert(s.pos + s.n.nodeSize, N.value.create({ ...s.n.attrs, text: s.want }, null, ins.addToSet(s.n.marks.filter((m) => !TRACK.has(m.type.name)))));
    } else {
      // (untracked, or R's own insertion still waiting: that one takes the new number)
      tr.setNodeMarkup(s.pos, null, { ...s.n.attrs, text: s.want });
    }
  }
  return changed ? { tr, changed } : null;
}

// The files a document's tables and numbers come from, to check ([{kind, path, rel, sheet, stamp}])
export function linksOf(doc, stamps = {}) {
  const out = [], seen = new Set();
  doc.descendants((n) => {
    if (n.type === N.table_figure) {
      if (n.attrs.source && n.attrs.source.path) out.push({ kind: "table", ...n.attrs.source });
      return false;
    }
    // (a field of another document's, "@manuscript" in a cover letter, isn't a file)
    if (n.type === N.value && n.attrs.source && !n.attrs.source.startsWith("@") && !seen.has(n.attrs.source)) {
      seen.add(n.attrs.source);
      out.push({ kind: "values", path: n.attrs.source, stamp: stamps[n.attrs.source] || null });
    }
    return true;
  });
  return out;
}

// 4. A linked table is locked: changes to its cells' words are refused; formatting them, accepting or
// rejecting tracked changes in them, and table-note markers are fine (its caption and notes are
// outside the lock). A transaction marked linkedUpdate (the file changed) goes through.
export const linkKey = new PluginKey("datalinks");

function lockedRanges(doc) {
  const out = [];
  doc.descendants((n, pos) => {
    if (n.type === N.table_figure) {
      if (n.attrs.source) n.forEach((c, off) => { if (c.type === N.table) out.push([pos + 1 + off, pos + 1 + off + c.nodeSize]); });
      return false;
    }
    return !n.isTextblock;
  });
  return out;
}

// (only markers, and words already marked as tracked changes: what accepting or rejecting removes)
function onlyNotesOrTracked(fragment, deleting) {
  let ok = true;
  fragment.descendants((n) => {
    if (!ok) return false;
    if (n.type === N.tnote_ref) return false;
    if (n.isText) { if (!deleting || !n.marks.some((m) => TRACK.has(m.type.name))) ok = false; return false; }
    if (n.isLeaf) ok = false;
    return true;
  });
  return ok;
}

export function stepAllowed(step, docBefore, ranges) {
  const inside = ranges.some(([a, b]) => step.from > a && step.to < b);
  if (!inside) return true;
  if (step instanceof AddMarkStep) return !TRACK.has(step.mark.type.name);
  if (step instanceof RemoveMarkStep) return true;
  if (step instanceof ReplaceAroundStep) {
    // (a cell's alignment: its attributes set, its content untouched)
    return step.structure && step.gapFrom - step.from === 1 && step.to - step.gapTo === 1 && step.slice.size === 2;
  }
  if (step instanceof ReplaceStep) {
    const $a = docBefore.resolve(step.from), $b = docBefore.resolve(step.to);
    if (!$a.sameParent($b) || !$a.parent.isTextblock) return false;
    if (step.slice.openStart || step.slice.openEnd) return false;
    return onlyNotesOrTracked(step.slice.content, false) && onlyNotesOrTracked(docBefore.slice(step.from, step.to).content, true);
  }
  return true;
}

export function dataLinksPlugin(onRefused = () => {}) {
  return new Plugin({
    key: linkKey,
    filterTransaction(tr, state) {
      if (!tr.docChanged || tr.getMeta(linkKey) || tr.getMeta("linkedUpdate")) return true;
      if (!lockedRanges(state.doc).length) return true;
      for (let i = 0; i < tr.steps.length; i++) {
        const before = tr.docs[i];
        if (!stepAllowed(tr.steps[i], before, lockedRanges(before))) { onRefused(); return false; }
      }
      return true;
    },
  });
}

// A table unlinked: its words the author's to edit
export function unlinkTable(state, pos) {
  const n = state.doc.nodeAt(pos);
  if (!n || n.type !== N.table_figure || !n.attrs.source) return null;
  return state.tr.setNodeMarkup(pos, null, { ...n.attrs, source: null }).setMeta(linkKey, "unlink");
}

// A number unlinked: its text, as typed
export function unlinkValue(state, pos) {
  const n = state.doc.nodeAt(pos);
  if (!n || n.type !== N.value) return null;
  return state.tr.replaceWith(pos, pos + 1, schema.text(n.attrs.text || "?", n.marks));
}
