// Clicking a page in Typeset Pages: what's under the pointer there (a figure, a table, a line of a
// paragraph; the page's top for a click in its margins), found by the pages' own map of what's where
// (render.py page_spot), shown in the text near the top of the window and lit up for a moment.
//
// The map is the one of the pages on screen. Its places are where things were when those pages were
// sent to be typeset, so the changes made since are kept (pageMap) and a place is carried through
// them: a click on pages that are a little behind the typing lands on the same words in the text as
// it is now.

import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { Mapping } from "prosemirror-transform";

export const jumpKey = new PluginKey("pagejump");

// The things shown whole when jumped to: selected as an object, not a place in their text
const WHOLE = new Set(["figure", "table_figure", "math_display", "toc", "page_break", "data_file", "supplement_link", "credit_block"]);

// A render's map of places: each block's characters' positions (by the block's id: its place when the
// pages were sent), and the changes made since (more added as the text changes: addChange)
export function pageMap(rev, positions, maps = []) {
  const mapping = new Mapping();
  for (const m of maps) mapping.appendMapping(m);
  return { rev, positions, mapping };
}

export function addChange(map, mapping) {
  if (map) map.mapping.appendMapping(mapping);
}

// A place on the pages (a block's id and an offset in its text) where it is in the text now
export function placeNow(map, id, offset = 0, assoc = 1) {
  if (id == null) return null;
  const arr = map.positions.get(id);
  let pos = id;
  if (arr && arr.length && offset > 0) pos = arr[Math.min(offset, arr.length - 1)];
  return map.mapping.map(pos, assoc);
}

// What's at a place in the text, to jump to: {from, to, whole} — whole: a figure, table or equation
// (from its start, shown and selected whole); else a stretch of text from `from` (to: a line's end, or
// from). A place between blocks goes into the block after it.
export function targetAt(doc, pos, to = pos) {
  const size = doc.content.size;
  pos = Math.max(0, Math.min(pos, size));
  const n = pos < size ? doc.nodeAt(pos) : null;
  if (n && WHOLE.has(n.type.name)) return { from: pos, to: pos + n.nodeSize, whole: true };
  if (doc.resolve(pos).parent.inlineContent) return { from: pos, to: Math.max(pos, Math.min(to, size)), whole: false };
  const from = Math.min(pos + 1, size);
  return { from, to: Math.max(from, Math.min(to, size)), whole: false };
}

// What a spot on a page (page_spot's answer) is in the document now (targetAt); null: the
// document's top
export function spotTarget(doc, map, spot) {
  if (!spot || spot.id == null || !map) return null;
  const size = doc.content.size;
  const arr = map.positions.get(spot.id);
  // (the block itself, where it is now: a figure or table, or a block with no text in it)
  const at = Math.min(map.mapping.map(spot.id, 1), size);
  const node = at < size ? doc.nodeAt(at) : null;
  if (node && WHOLE.has(node.type.name) && (spot.kind === "float" || !spot.offset)) return targetAt(doc, at);
  const from = arr && arr.length ? map.mapping.map(arr[Math.min(spot.offset || 0, arr.length - 1)], 1) : at;
  let to = from;
  if (spot.end != null && arr && arr.length) to = map.mapping.map(arr[Math.min(spot.end, arr.length) - 1] + 1, -1);
  return targetAt(doc, from, to);
}

// How far to scroll so a thing whose top is at `top` on screen sits near the top of the window's text,
// below the Find bar when that's open over it (the bar's rectangle: cover). margin: the room left above it.
export function nearTopDelta(top, view, cover = null, margin = 40) {
  const clear = cover && cover.bottom > view.top && cover.top < view.bottom ? Math.max(view.top, cover.bottom) : view.top;
  return Math.round(top - (clear + margin));
}

// What was jumped to, lit up for a moment (as Go to Reference lights its entry)
export function jumpFlashPlugin() {
  return new Plugin({
    key: jumpKey,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, deco) {
        const meta = tr.getMeta(jumpKey);
        if (meta && meta.clear) return DecorationSet.empty;
        if (meta) {
          const { from, to, whole } = meta;
          const node = whole ? tr.doc.nodeAt(from) : null;
          if (node) return DecorationSet.create(tr.doc, [Decoration.node(from, from + node.nodeSize, { class: "jump-flash" })]);
          if (to > from) return DecorationSet.create(tr.doc, [Decoration.inline(from, to, { class: "jump-flash" })]);
          // (no line's end known: its paragraph)
          const $f = tr.doc.resolve(from);
          if ($f.depth > 0) return DecorationSet.create(tr.doc, [Decoration.node($f.before(), $f.after(), { class: "jump-flash" })]);
          return DecorationSet.empty;
        }
        return tr.docChanged ? deco.map(tr.mapping, tr.doc) : deco;
      },
    },
    props: { decorations: (state) => jumpKey.getState(state) },
  });
}
