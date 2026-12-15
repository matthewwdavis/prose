// Where figures being added land, and their placing in one step (addfigs.js runs the add). Browser-free:
// the tests import it.
//
// - The place is held from the moment the add begins (an anchor, mapped through every change made
//   meanwhile), so typing elsewhere while a big figure is read in doesn't move where it goes.
// - Every figure of one add (each file, each page chosen) goes in with one transaction: one ⌘Z takes
//   the whole add out; a Cancel puts nothing in.

import { Plugin, PluginKey, Selection, TextSelection } from "prosemirror-state";
import { insertFigure } from "./commands.js";

export const addAnchorKey = new PluginKey("addAnchors");
let nextAnchor = 1;

// The anchors of adds still running: {id: position}, each mapped through every change (towards the
// text before it, so typing on at that very place goes after the figure's paragraph, as it would have)
export function addAnchorPlugin() {
  return new Plugin({
    key: addAnchorKey,
    state: {
      init: () => new Map(),
      apply(tr, anchors) {
        let next = anchors;
        if (tr.docChanged && anchors.size) next = new Map([...anchors].map(([id, pos]) => [id, tr.mapping.map(pos, -1)]));
        const meta = tr.getMeta(addAnchorKey);
        if (meta && meta.add) { next = new Map(next); next.set(meta.add.id, Math.max(0, Math.min(meta.add.pos, tr.doc.content.size))); }
        if (meta && meta.remove) { next = new Map(next); next.delete(meta.remove); }
        return next;
      },
    },
  });
}

// A place held for an add (view: the editor's); its id
export function holdPlace(view, pos) {
  const id = nextAnchor++;
  view.dispatch(view.state.tr.setMeta(addAnchorKey, { add: { id, pos } }).setMeta("addToHistory", false).setMeta("noDirty", true));
  return id;
}

// Where a held place is now (null: not held, or no anchor plugin)
export function heldPlace(state, id) {
  const anchors = addAnchorKey.getState(state);
  return anchors && anchors.has(id) ? anchors.get(id) : null;
}

export function letGo(view, id) {
  if (heldPlace(view.state, id) == null) return;
  view.dispatch(view.state.tr.setMeta(addAnchorKey, { remove: id }).setMeta("addToHistory", false).setMeta("noDirty", true));
}

// The figures (each add_figure's info, with its page's size and crop) placed at pos, in order, as one
// transaction: each as Insert ▸ Figure places one (after the block there, or in place of an empty
// paragraph), the next after it; the last one's legend prompt selected and scrolled to, as a single
// insert leaves it: {tr, ids (the new figures', in order)}. null when there's nothing to place
export function placeFiguresTr(state, pos, figures) {
  if (!figures || !figures.length) return null;
  const size = state.doc.content.size;
  const at = Math.max(0, Math.min(pos == null ? state.selection.from : pos, size));
  const tr = state.tr.setSelection(TextSelection.near(state.doc.resolve(at)));
  let st = state.apply(tr);
  const out = state.tr;
  for (const s of tr.steps) out.step(s);
  out.setSelection(Selection.fromJSON(out.doc, st.selection.toJSON()));
  const ids = [];
  for (const f of figures) {
    insertFigure(f)(st, (t) => {
      for (const s of t.steps) out.step(s);
      st = st.apply(t);
      out.setSelection(Selection.fromJSON(out.doc, st.selection.toJSON()));
      const $f = st.selection.$from;
      for (let d = $f.depth; d >= 0; d--) if ($f.node(d).type.name === "figure") { ids.push($f.node(d).attrs.id); break; }
    });
  }
  return { tr: out.scrollIntoView(), ids };
}

// The positions of the figures an add placed (by their ids, in order): for their legends
export function figuresByIds(doc, ids) {
  const want = new Set(ids), found = new Map();
  doc.descendants((n, pos) => {
    if (n.type.name === "figure" && want.has(n.attrs.id)) found.set(n.attrs.id, pos);
    return !n.isTextblock;
  });
  return ids.map((id) => found.get(id)).filter((p) => p != null);
}

// What the status bar says once an add has finished
export function addedText(names) {
  const list = [...new Set((names || []).filter(Boolean))];
  if (!list.length) return "Added";
  if (list.length === 1) return `Added ${list[0]}`;
  return `Added ${list.length} figure files`;
}
