// A legend's automatic pieces set by hand: a figure's or table's label ("Fig. 1 |", "Extended Data
// Fig. 1 |": the figure's or table's label attribute, null the journal's, "" none, else these words in
// place of the label and what follows it) and each panel label (panel_label text: its own words; off:
// taken out). Each is printed as set in every export, kept through a journal switch, and put back with
// Use Automatic; the editor marks them (never printed). The numbers go on as before: an item whose label
// is set by hand is still counted, and references to it say the journal's label. Edit, Remove and Use
// Automatic on the right-click menu, the Picture tab's Label menu, and Backspace on a selected panel
// label; each one undo step.

import { NodeSelection } from "prosemirror-state";
import { closeHistory } from "prosemirror-history";
import { schema } from "./schema.js";
import { itemLabel } from "./numbering.js";
import { autoPieces, labelPieces } from "./panels.js";

const N = schema.nodes;
const owner = (node) => node && (node.type === N.figure || node.type === N.table_figure);

// The figure or table at pos: its label set to value (null: the journal's; "": none; else these words)
export function setItemLabel(pos, value) {
  return (state, dispatch) => {
    const node = state.doc.nodeAt(pos);
    if (!owner(node)) return false;
    const label = value == null ? null : String(value).replace(/\s+/g, " ").trim();
    if ((node.attrs.label ?? null) === label) return false;
    if (dispatch) dispatch(closeHistory(state.tr.setNodeMarkup(pos, null, { ...node.attrs, label })));
    return true;
  };
}

// The panel label at pos set by hand: { text } its own words, { off: true } taken out, {} the journal's
export function setPanelLabel(pos, { text = null, off = false } = {}) {
  return (state, dispatch) => {
    const node = state.doc.nodeAt(pos);
    if (!node || node.type !== N.panel_label) return false;
    const want = { text: text == null ? null : String(text), off: !!off };
    if ((node.attrs.text ?? null) === want.text && !!node.attrs.off === want.off) return false;
    if (dispatch) dispatch(closeHistory(state.tr.setNodeMarkup(pos, null, { ...node.attrs, ...want })));
    return true;
  };
}

// Backspace or Delete on a selected panel label the journal wrote: taken out (shown faintly, not
// printed; Use Automatic puts it back). Once more, on one taken out: gone from the legend
export function removeSelectedLabel(state, dispatch) {
  const sel = state.selection;
  if (!(sel instanceof NodeSelection) || sel.node.type !== N.panel_label || sel.node.attrs.off) return false;
  return setPanelLabel(sel.from, { off: true })(state, dispatch);
}

// What a figure's or table's legend label says now ("Fig. 1 |", or the words set by hand), and the
// journal's own (objectLabel: nodeviews.js's, with what follows the number; else numbering.js's)
export function itemLabelText(node, nums, objectLabel = null) {
  const auto = !nums ? "" : objectLabel ? objectLabel(node.attrs.id, nums, node.type === N.figure ? "fig" : "tbl").trim() : (itemLabel(node.attrs.id, nums) || "");
  const own = node.attrs.label;
  return { now: own == null ? auto : own, auto, own: own != null };
}

// A panel label's words now and the journal's
export function panelLabelText(node) {
  const join = (ps) => ps.map((p) => p.text).join("");
  return { now: node.attrs.off ? "" : join(labelPieces(node.attrs)), auto: join(autoPieces(node.attrs)), own: node.attrs.text != null || !!node.attrs.off };
}

// Every label set by hand in a document, in order: [{ pos, id (its figure's or table's), what: "label"
// | "panel", text, off }]
export function ownLabels(doc) {
  const out = [];
  doc.descendants((n, pos) => {
    if (owner(n)) {
      if (n.attrs.label != null) out.push({ pos, id: n.attrs.id, what: "label", text: n.attrs.label, off: n.attrs.label === "" });
      n.descendants((c, p) => {
        if (c.type === N.panel_label && (c.attrs.text != null || c.attrs.off)) out.push({ pos: pos + 1 + p, id: n.attrs.id, what: "panel", text: c.attrs.text ?? "", off: !!c.attrs.off, auto: autoPieces(c.attrs).map((x) => x.text).join("") });
        return true;
      });
      return false;
    }
    return !n.isTextblock;
  });
  return out;
}

// The right-click menu's and the Picture tab's items for the figure or table at pos (its legend's
// label) and the panel label at panelPos, if one was clicked: Edit…, Remove, Use Automatic
export function labelMenuItems(app, pos, panelPos = null, nums = null, objectLabel = null) {
  const state = app.view.state;
  const items = [];
  const node = pos != null ? state.doc.nodeAt(pos) : null;
  const run = (cmd) => () => { cmd(app.view.state, (tr) => app.view.dispatch(tr)); app.view.focus(); };
  const panel = panelPos != null ? state.doc.nodeAt(panelPos) : null;
  if (panel && panel.type === N.panel_label) {
    const t = panelLabelText(panel);
    items.push({ label: "Panel Label", submenu: async () => [
      { label: "Edit Panel Label…", run: async () => {
        const v = await app.askText("Edit Panel Label", "Printed in its place (the journal's style no longer applies):", t.now || t.auto);
        if (v != null) run(setPanelLabel(panelPos, v.trim() === "" ? { off: true } : { text: v.trim() }))();
      } },
      { label: "Remove Panel Label", disabled: !!panel.attrs.off, run: run(setPanelLabel(panelPos, { off: true })) },
      { label: `Use Automatic (${t.auto})`, disabled: !t.own, run: run(setPanelLabel(panelPos, {})) },
    ] });
  }
  if (owner(node)) {
    const t = itemLabelText(node, nums, objectLabel);
    items.push({ label: "Legend Label", submenu: async () => [
      { label: "Edit Legend Label…", run: async () => {
        const v = await app.askText("Edit Legend Label", "Printed in place of the journal's label and what follows it:", t.now);
        if (v != null) run(setItemLabel(pos, v))();
      } },
      { label: "Remove Legend Label", disabled: node.attrs.label === "", run: run(setItemLabel(pos, "")) },
      { label: `Use Automatic${t.auto ? ` (${t.auto})` : ""}`, disabled: !t.own, run: run(setItemLabel(pos, null)) },
    ] });
  }
  return items;
}
