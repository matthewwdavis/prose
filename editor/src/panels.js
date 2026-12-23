// Panel labels in legends: live labels, prompts and the legend filled from its figure.
//
// - A panel label (schema panel_label) is which panel it is ("a", or "c" with its sub-panel "(ii)"),
//   printed in the journal's way (legends.js panelPieces: Nature's **a**, Cell's **(A)**, Science's
//   (**A**)), and restyled whenever the journal changes, in the editor, the pages, the PDF, LaTeX and
//   Word. Saved files keep the label as its text (pandoc.js), and opening a document makes the labels
//   written in the journal's way live again (W7's reading of legends: livenPass).
// - ⌘L in a legend puts in the next panel's label (the letter after the last label before the
//   cursor, else a); ⌥⌘L the next sub-panel of the panel the cursor is in (a(i), a(ii)… in the
//   figure's own way: a1, a′). Neither ever changes another label: the letters must match the figure.
// - A legend filled from its figure: the title prompt and, for each panel the figure prints, its
//   label and a prompt ("a Describe panel a"). Prompts (schema legend_prompt) are Word's "Click or
//   tap here to enter text": typing replaces them, they never print, and Check for Submission names
//   those left.
// - The figure's panels (its attribute panels, from the file: prose/panels.py) are checked against
//   the legend: a label for a panel the figure doesn't have is marked, and Check says what's missing.
// (Browser-free: the tests import it.)

import { Plugin, PluginKey, NodeSelection, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { closeHistory, undo } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { straightAfter } from "./turns.js";
import { legendStyle, legendParts, panelPieces, lettersOf, onLegendStyle, planLegends, applyLegends, legendText } from "./legends.js";

const N = schema.nodes, M = schema.marks;

// ---------------------------------------------------------------------------------------------
// 1. A label in the journal's way

// A label's pieces ({text, bold, italic}): its letters and sub-panel as the journal writes them
export function labelPieces(attrs, spec = legendStyle.spec) {
  // (set by hand, legendlabels.js: taken out, nothing printed; its own words, in the journal's bold or italic)
  if (attrs.off) return [];
  if (attrs.text != null) {
    const p = spec.panels || {};
    return attrs.text ? [{ text: attrs.text, bold: p.bold === "letter" || p.bold === "all", italic: !!p.italic }] : [];
  }
  const { letters, range } = lettersOf(attrs.letters);
  return panelPieces({ letters: letters.length ? letters : [0], range, sub: attrs.sub || "" }, spec);
}
// The journal's own label, whatever's set by hand
export const autoPieces = (attrs, spec) => labelPieces({ letters: attrs.letters, sub: attrs.sub }, spec);
export const labelText = (attrs, spec) => labelPieces(attrs, spec).map((p) => p.text).join("");

// A panel's name in words, as its legend's prompt says it: "a", "A(ii)" (the journal's case)
export function panelName(key, spec = legendStyle.spec) {
  const { panel, sub } = splitKey(key);
  const up = ((spec.panels || {}).case || "upper") === "upper";
  return `${up ? panel.toUpperCase() : panel}${sub}`;
}

// A panel as one key: "a", "c(ii)"; and back
export const keyOf = (letters, sub = "") => `${String(letters).toLowerCase()}${sub || ""}`;
export function splitKey(key) {
  const m = /^([a-zA-Z])(.*)$/.exec(String(key || ""));
  return m ? { panel: m[1].toLowerCase(), sub: m[2] || "" } : { panel: "a", sub: "" };
}
// (a sub-panel compared without its brackets: "(ii)" is "ii")
const subCore = (sub) => String(sub || "").replace(/^\((.*)\)$/, "$1");
const sameKey = (a, b) => { const x = splitKey(a), y = splitKey(b); return x.panel === y.panel && subCore(x.sub) === subCore(y.sub); };

// The figure's panels (its attribute: "a,b,c(i),c(ii)") as keys; null: not known
export function figurePanels(fig) {
  const t = fig && fig.attrs.panels;
  return t ? t.split(",").map((x) => x.trim()).filter(Boolean) : null;
}
export const panelsAttr = (panels) => (panels || []).map((p) => keyOf(p.panel, p.sub)).join(",");
// The panels a legend labels: two or more from a, or a with sub-panels; a figure of one panel gets no
// label (2026-12-09: a one-panel supplementary figure's legend was filled with "(v)" and "Describe
// panel v" from a lone "V." mosaic read on it; prose/panels.py plausible() is the same)
export function labelledPanels(keys) {
  const list = (keys || []).filter(Boolean);
  const letters = new Set(list.map((k) => splitKey(k).panel));
  if (letters.size >= 2 && letters.has("a")) return list;
  if (letters.size === 1 && letters.has("a") && list.some((k) => splitKey(k).sub)) return list;
  return [];
}

// Live label views: redrawn when the journal changes
const views = new Set();
onLegendStyle(() => { for (const v of views) v.draw(); });

export class PanelLabelView {
  constructor(node) {
    this.node = node;
    this.dom = document.createElement("span");
    this.dom.className = "panel-label";
    this.dom.contentEditable = "false";
    views.add(this);
    this.draw();
  }
  draw() {
    this.dom.textContent = "";
    // (set by hand, legendlabels.js: marked as such; one taken out shown faintly, never printed)
    const { off, text } = this.node.attrs;
    this.dom.classList.toggle("label-own", text != null && !off);
    this.dom.classList.toggle("label-off", !!off);
    this.dom.title = off ? "Panel label taken out: not printed. Right-click for Use Automatic." : text != null ? "Panel label set by hand. Right-click for Use Automatic." : "";
    for (const p of off ? autoPieces(this.node.attrs) : labelPieces(this.node.attrs)) {
      let el = document.createTextNode(p.text);
      if (p.italic) { const i = document.createElement("em"); i.appendChild(el); el = i; }
      if (p.bold) { const b = document.createElement("strong"); b.appendChild(el); el = b; }
      this.dom.appendChild(el);
    }
    this.dom.dataset.panel = keyOf(this.node.attrs.letters, this.node.attrs.sub);
  }
  update(node) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.draw();
    return true;
  }
  selectNode() { this.dom.classList.add("selected"); }
  deselectNode() { this.dom.classList.remove("selected"); }
  ignoreMutation() { return true; }
  destroy() { views.delete(this); }
}

// A prompt's words: "Title", "Describe panel a"
export const promptText = (attrs, spec = legendStyle.spec) => (attrs.kind === "title" ? "Title" : `Describe panel ${panelName(attrs.panel, spec)}`);

export class PromptView {
  constructor(node) {
    this.node = node;
    this.dom = document.createElement("span");
    this.dom.className = "legend-prompt";
    this.dom.contentEditable = "false";
    this.dom.title = "Type to replace this";
    views.add(this);
    this.draw();
  }
  draw() { this.dom.textContent = promptText(this.node.attrs); }
  update(node) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.draw();
    return true;
  }
  selectNode() { this.dom.classList.add("selected"); }
  deselectNode() { this.dom.classList.remove("selected"); }
  ignoreMutation() { return true; }
  destroy() { views.delete(this); }
}

// ---------------------------------------------------------------------------------------------
// 2. A legend's labels, and the next one

// The figure legend the position is in: {fig, figPos, cap, capStart} or null
export function legendAt(doc, pos) {
  const $p = doc.resolve(pos);
  for (let d = $p.depth; d > 0; d--) {
    if ($p.node(d).type === N.figcaption && d > 1 && $p.node(d - 1).type === N.figure) {
      return { fig: $p.node(d - 1), figPos: $p.before(d - 1), cap: $p.node(d), capStart: $p.start(d) };
    }
  }
  return null;
}

// A legend's labels, live or typed ({at: offset in the legend, end, letters: [numbers], sub, node}), in order
export function legendLabels(cap) {
  return legendParts(cap).tokens.map((t) => ({ at: t.start, end: t.end, letters: t.letters, sub: t.sub || "", node: !!t.node }));
}

// The panels a legend describes, as keys ("a", "c(ii)"): ranges and lists of letters each counted
export function legendKeys(cap) {
  const out = [];
  for (const l of legendLabels(cap)) for (const c of l.letters) out.push(keyOf(String.fromCharCode(97 + c), l.letters.length === 1 ? l.sub : ""));
  return out;
}

// A sub-panel's numeral after this one, in its own way: i → ii, (ii) → (iii), 1 → 2, ′ → ″
const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv"];
const PRIMES = ["′", "″", "‴"];
export function nextSub(sub) {
  const m = /^(\(?)(.*?)(\)?)$/.exec(sub);
  const [, a, core, b] = m;
  let n;
  if (ROMAN.includes(core)) n = ROMAN[Math.min(ROMAN.indexOf(core) + 1, ROMAN.length - 1)];
  else if (/^\d+$/.test(core)) n = String(Number(core) + 1);
  else if (PRIMES.includes(core)) n = PRIMES[Math.min(PRIMES.indexOf(core) + 1, PRIMES.length - 1)];
  else if (core === "'") n = "''";
  else n = core + "′";
  return `${a}${n}${b}`;
}
// The first sub-panel's numeral in the way another is written: (ii) → (i), 3 → 1, ″ → ′
export function firstSub(like) {
  const m = /^(\(?)(.*?)(\)?)$/.exec(like || "(i)");
  const [, a, core, b] = m;
  const first = ROMAN.includes(core) ? "i" : /^\d+$/.test(core) ? "1" : PRIMES.includes(core) || core === "'" ? "′" : "i";
  return `${a}${first}${b}`;
}

// The label ⌘L (sub: ⌥⌘L) puts in at pos: {letters, sub}, or null (not in a figure legend; a
// sub-panel with no panel before it)
export function nextLabel(doc, pos, sub = false) {
  const at = legendAt(doc, pos);
  if (!at) return null;
  const off = pos - at.capStart;
  const before = legendLabels(at.cap).filter((l) => l.at < off);
  const last = before[before.length - 1];
  if (!sub) {
    if (!last) return { letters: "a", sub: "" };
    const c = Math.min(25, Math.max(...last.letters) + 1);
    return { letters: String.fromCharCode(97 + c), sub: "" };
  }
  if (!last) return null;
  const letter = String.fromCharCode(97 + Math.max(...last.letters));
  if (last.sub && last.letters.length === 1) return { letters: letter, sub: nextSub(last.sub) };
  // (the figure's own way: its sub-panels of this panel, else any of its own, else this legend's)
  const known = [...(figurePanels(at.fig) || []), ...legendLabels(at.cap).filter((l) => l.sub).map((l) => keyOf("a", l.sub))];
  const mine = known.map(splitKey).filter((k) => k.sub && k.panel === letter);
  const any = known.map(splitKey).find((k) => k.sub);
  return { letters: letter, sub: mine.length ? mine[0].sub : firstSub(any ? any.sub : "(i)") };
}

// ⌘L / ⌥⌘L in a figure legend: the next label at the cursor, a space either side as needed; false
// elsewhere (⌘L is Align Left there)
export function insertPanelLabel(sub = false) {
  return (state, dispatch) => {
    const { from, to } = state.selection;
    const at = legendAt(state.doc, from);
    if (!at || !legendAt(state.doc, to)) return false;
    const label = nextLabel(state.doc, from, sub);
    if (!label) return false;
    if (!dispatch) return true;
    const tr = state.tr;
    const marks = M.strong.removeFromSet(M.em.removeFromSet(state.storedMarks || state.doc.resolve(from).marks()));
    tr.replaceWith(from, to, N.panel_label.create(label, null, marks.filter((m) => m.type !== M.link)));
    const $a = tr.doc.resolve(from);
    const prev = $a.nodeBefore;
    let pos = from + 1;
    // (a space before it after a word, and after it unless there's one)
    if (prev && (!prev.isText || /[^\s (]$/.test(prev.text))) { tr.insertText(" ", from); pos++; }
    const next = tr.doc.resolve(pos).nodeAfter;
    if (!next || !next.isText || !/^[\s ]/.test(next.text)) tr.insertText(" ", pos);
    tr.setSelection(TextSelection.create(tr.doc, pos + 1));
    tr.setStoredMarks(marks);
    dispatch(tr.scrollIntoView());
    return true;
  };
}

// ---------------------------------------------------------------------------------------------
// 3. A legend filled from its figure: the title's prompt, then each panel's label and prompt

const PLACEHOLDERS = new Set(["", "Figure caption."]);
// Whether a legend is still empty: nothing written, or only the new figure's "Figure caption."
export function legendEmpty(cap) {
  let other = false;
  cap.forEach((c) => { if (!c.isText) other = true; });
  return !other && PLACEHOLDERS.has(cap.textContent.trim());
}

// A panel's label and its prompt, after a space
function panelRun(key) {
  const { panel, sub } = splitKey(key);
  return [schema.text(" "), N.panel_label.create({ letters: panel, sub }), schema.text(" "), N.legend_prompt.create({ kind: "panel", panel: key })];
}

// The legend of the figure at figPos filled for its panels (keys), as one undo step with the title's
// prompt selected (typing writes the title); null if the legend isn't empty
export function fillLegend(state, figPos, keys) {
  const fig = state.doc.nodeAt(figPos);
  if (!fig || fig.type !== N.figure || !legendEmpty(fig.firstChild)) return null;
  const panels = labelledPanels(keys);
  const nodes = [N.legend_prompt.create({ kind: "title" })];
  for (const key of panels) nodes.push(...panelRun(key));
  const tr = state.tr;
  closeHistory(tr);
  tr.replaceWith(figPos + 2, figPos + 2 + fig.firstChild.content.size, nodes);
  tr.setNodeMarkup(figPos, null, { ...fig.attrs, panels: panels.join(",") });
  tr.setSelection(NodeSelection.create(tr.doc, figPos + 2));
  tr.setMeta(suggestChangesKey, { skip: true });
  tr.setMeta(panelsKey, { undoable: { at: figPos + 2 } });
  return tr;
}

// A figure's panels changed (Replace Picture, its file re-exported): prompts for the panels its
// legend doesn't describe, each in its place among the others; nothing written is taken out. The
// figure's panels attribute set too. null: nothing to do
export function addMissingPanels(state, figPos, keys) {
  const fig = state.doc.nodeAt(figPos);
  if (!fig || fig.type !== N.figure) return null;
  const panels = labelledPanels(keys);
  const tr = state.tr;
  const attr = panels.join(",");
  if (fig.attrs.panels !== attr) tr.setNodeMarkup(figPos, null, { ...fig.attrs, panels: attr });
  const cap = fig.firstChild;
  const has = legendKeys(cap);
  const labels = legendLabels(cap);
  // (a sub-panel is missing only where the legend names that panel's sub-panels)
  const subsNamed = new Set(has.map(splitKey).filter((k) => k.sub).map((k) => k.panel));
  const order = (key) => { const k = splitKey(key); const r = ROMAN.indexOf(subCore(k.sub)); return [k.panel.charCodeAt(0), k.sub ? (r >= 0 ? r + 1 : Number(subCore(k.sub)) || 50) : 0]; };
  const less = (a, b) => { const x = order(a), y = order(b); return x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]); };
  const missing = panels.filter((p) => {
    const k = splitKey(p);
    if (has.some((h) => sameKey(h, p))) return false;
    if (k.sub) return subsNamed.has(k.panel) || !has.some((h) => splitKey(h).panel === k.panel);
    return !has.some((h) => splitKey(h).panel === k.panel);
  });
  // (panels with sub-panels the legend lacks entirely: its letter's prompt stands for them)
  const add = missing.filter((p) => !splitKey(p).sub || subsNamed.has(splitKey(p).panel));
  for (const p of missing) if (splitKey(p).sub && !subsNamed.has(splitKey(p).panel) && !add.some((a) => splitKey(a).panel === splitKey(p).panel)) add.push(keyOf(splitKey(p).panel));
  const capStart = figPos + 2;
  // Each before the first label that comes after it, else at the legend's end; from the end back
  const placed = add.map((key) => {
    const after = labels.find((l) => less(key, keyOf(String.fromCharCode(97 + l.letters[0]), l.letters.length === 1 ? l.sub : "")));
    return { key, off: after ? after.at : cap.content.size };
  });
  // (at the legend's end each goes after the one before, so in order; before a label, each before
  // the last put in, so in reverse order)
  const end = cap.content.size;
  for (const { key, off } of [...placed].sort((a, b) => b.off - a.off || (less(a.key, b.key) === (a.off === end) ? -1 : 1))) {
    const at = tr.mapping.map(capStart + off, off === cap.content.size ? 1 : -1);
    const run = panelRun(key);
    // (before a label: the run then a space, so the label keeps its own)
    tr.insert(at, off === cap.content.size ? run : [...run.slice(1), schema.text(" ")]);
  }
  if (!tr.docChanged) return null;
  if (add.length) {
    closeHistory(tr);
    tr.setMeta(suggestChangesKey, { skip: true });
  } else tr.setMeta("addToHistory", false);
  tr.setMeta(panelsKey, { added: add.length });
  return tr;
}

// The legend's labels for panels the figure doesn't have, and the figure's panels it doesn't describe
export function compareLegend(fig) {
  const panels = figurePanels(fig);
  if (!panels) return null;
  const has = legendKeys(fig.firstChild);
  if (!has.length && !panels.length) return { extra: [], missing: [] };
  const letters = new Set(panels.map((p) => splitKey(p).panel));
  const extra = [...new Set(has.filter((h) => {
    const k = splitKey(h);
    if (!letters.has(k.panel)) return true;
    // (a sub-panel the figure's labels don't have, where they name that panel's sub-panels)
    const figSubs = panels.map(splitKey).filter((p) => p.panel === k.panel && p.sub);
    return !!k.sub && figSubs.length > 0 && !figSubs.some((p) => subCore(p.sub) === subCore(k.sub));
  }))];
  const named = new Set(has.map((h) => splitKey(h).panel));
  const missing = [...letters].filter((p) => !named.has(p)).sort();
  return { extra, missing };
}

// The prompts left in figure legends: [{pos, figPos, kind, panel}]
export function promptsLeft(doc) {
  const out = [];
  doc.descendants((n, pos) => {
    if (n.type === N.legend_prompt) { out.push({ pos, kind: n.attrs.kind, panel: n.attrs.panel }); return false; }
    return !n.isLeaf;
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// 4. Labels made live: a legend's typed labels as live ones

// Each typed label in figure legends (W7's reading) as a live label: all of them (a pasted legend
// tidied), or only those already written in the journal's way (as a document opens, so nothing
// looks different). Within [from, to]. null: none
export function typedLabels(doc, { from = 0, to = doc.content.size, inStyle = false, spec = legendStyle.spec } = {}) {
  const off = inStyle ? new Set(planLegends(doc, spec, { from, to }).map((f) => f.from)) : null;
  const found = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type !== N.figure) return node.isBlock && !node.isTextblock;
    const cap = node.firstChild;
    if (!cap || cap.type !== N.figcaption) return false;
    const start = pos + 2;
    for (const t of legendParts(cap).tokens) {
      if (t.node || start + t.end < from || start + t.start > to) continue;
      if (off && off.has(start + t.start)) continue;
      const letters = t.range ? `${String.fromCharCode(97 + t.letters[0])}-${String.fromCharCode(97 + t.letters[t.letters.length - 1])}`
        : t.letters.map((c) => String.fromCharCode(97 + c)).join(",");
      found.push({ from: start + t.start, to: start + t.end, letters, sub: t.sub || "" });
    }
    return false;
  });
  return found;
}
// (each found replaced by a live label, from the end back, in tr)
function liven(tr, found) {
  for (const f of [...found].sort((a, b) => b.from - a.from)) {
    const base = M.strong.removeFromSet(M.em.removeFromSet((tr.doc.nodeAt(f.from) || {}).marks || []));
    tr.replaceWith(f.from, f.to, N.panel_label.create({ letters: f.letters, sub: f.sub }, null, base));
  }
  return tr;
}
// Check for Submission's Put in Style: the typed labels written in the journal's way (legends.js) and
// made live, as one undo step; null: nothing to do
export function styleAndLiven(state, spec = legendStyle.spec) {
  const fixes = planLegends(state.doc, spec);
  const tr = fixes.length ? applyLegends(state, fixes) : state.tr;
  liven(tr, typedLabels(tr.doc, { spec }));
  if (!tr.docChanged) return null;
  closeHistory(tr);
  return tr.setMeta(suggestChangesKey, { skip: true });
}

export function livenLabels(state, opts = {}) {
  const found = typedLabels(state.doc, opts);
  if (!found.length) return null;
  return liven(state.tr, found).setMeta(suggestChangesKey, { skip: true });
}

// A pasted legend tidied (in [from, to] of the legend at figPos): "Figure 1." or "Fig. 1 |" it
// starts with taken out (prose writes the label), its title's own bold taken off (the journal's
// way shows), and its panel labels made live. One undo step; null: nothing to do
const LEAD = /^[\s ]*(?:Supplementary\s+|Extended\s+Data\s+|Supplemental\s+)?(?:Fig(?:ure)?s?\.?|FIG(?:URE)?\.?)\s*S?\d+[A-Za-z]?\s*(?:[|.:—–-]\s*)?/;
export function tidyLegend(state, figPos, { from, to } = {}) {
  const fig = state.doc.nodeAt(figPos);
  if (!fig || fig.type !== N.figure) return null;
  const capStart = figPos + 2;
  from = from == null ? capStart : Math.max(capStart, from);
  to = to == null ? capStart + fig.firstChild.content.size : to;
  const tr = state.tr;
  // 1. The label typed at its start
  const { s } = legendText(fig.firstChild);
  let lead = from === capStart ? LEAD.exec(s) : null;
  // (or a reference to its own figure, which a pasted "Figure 1" became: figrefs.js)
  const first = fig.firstChild.firstChild;
  if (!lead && from === capStart && first && first.type === N.xref) lead = /^.[\s\u00A0]*(?:[|.:—–-][\s\u00A0]*)?/.exec(s);
  if (lead && lead[0].length < s.length) tr.delete(capStart, capStart + lead[0].length);
  // 2. The title's own bold (the journal's look shows on it)
  const capNow = tr.doc.nodeAt(figPos).firstChild;
  const parts = legendParts(capNow);
  let tEnd = parts.titleEnd;
  if (parts.tokens.length && parts.tokens[0].start < tEnd) tEnd = parts.tokens[0].start;
  if (tEnd > 0) tr.removeMark(capStart, capStart + tEnd, M.strong);
  // 3. The labels made live
  liven(tr, typedLabels(tr.doc, { from: tr.mapping.map(from), to: tr.mapping.map(to, 1) }));
  if (!tr.docChanged) return null;
  closeHistory(tr);
  tr.setMeta(suggestChangesKey, { skip: true });
  return tr;
}

// ---------------------------------------------------------------------------------------------
// 5. The editor: typing over prompts, labels the figure doesn't have marked, Backspace after a fill

export const panelsKey = new PluginKey("panels");

function missingDecos(doc) {
  const out = [];
  doc.descendants((node, pos) => {
    if (node.type !== N.figure) return node.isBlock && !node.isTextblock;
    const panels = figurePanels(node);
    if (!panels) return false;
    const letters = new Set(panels.map((p) => splitKey(p).panel));
    const subs = panels.map(splitKey).filter((k) => k.sub);
    node.firstChild.forEach((child, off) => {
      if (child.type !== N.panel_label) return;
      const { letters: ls } = lettersOf(child.attrs.letters);
      const names = ls.map((c) => String.fromCharCode(97 + c));
      let gone = names.filter((l) => !letters.has(l));
      if (!gone.length && child.attrs.sub && names.length === 1 && subs.some((k) => k.panel === names[0])
        && !subs.some((k) => k.panel === names[0] && subCore(k.sub) === subCore(child.attrs.sub))) gone = [keyOf(names[0], child.attrs.sub)];
      if (gone.length) {
        out.push(Decoration.node(pos + 2 + off, pos + 2 + off + 1, { class: "panel-missing",
          title: `The figure has no panel ${gone.map((g) => panelName(g)).join(", ")} (its file was read again). The text is kept: change or delete it.` }));
      }
    });
    return false;
  });
  return out;
}

export function panelsPlugin(opts = {}) {
  return new Plugin({
    key: panelsKey,
    state: {
      init: (_, state) => ({ decos: DecorationSet.create(state.doc, missingDecos(state.doc)), undoable: null }),
      apply(tr, prev, _old, state) {
        const meta = tr.getMeta(panelsKey) || {};
        let { decos, undoable } = prev;
        // (only the blocks are walked, not their text: cheap enough for every change)
        if (tr.docChanged || meta.redraw) decos = DecorationSet.create(state.doc, missingDecos(state.doc));
        if (meta.undoable) undoable = meta.undoable;
        else undoable = straightAfter(undoable, tr);
        return { decos, undoable };
      },
    },
    props: {
      decorations(state) { return panelsKey.getState(state).decos; },
      nodeViews: opts.nodeViews === false ? undefined : {
        panel_label: (n) => new PanelLabelView(n),
        legend_prompt: (n) => new PromptView(n),
      },
      // Typing at a prompt (selected, or with the cursor just before or after it) replaces it
      handleTextInput(view, from, to, text) {
        const st = view.state;
        const sel = st.selection;
        let a = null, b = null;
        if (sel instanceof NodeSelection && sel.node.type === N.legend_prompt) { a = sel.from; b = sel.to; }
        else if (sel.empty) {
          const $p = st.doc.resolve(from);
          if ($p.nodeAfter && $p.nodeAfter.type === N.legend_prompt) { a = from; b = from + 1; }
          else if ($p.nodeBefore && $p.nodeBefore.type === N.legend_prompt) { a = from - 1; b = from; }
        }
        if (a === null) return false;
        const marks = st.storedMarks || st.doc.resolve(a).marks();
        const tr = st.tr.replaceWith(a, b, schema.text(text, marks.filter((m) => m.type !== M.link)));
        tr.setSelection(TextSelection.create(tr.doc, a + text.length));
        view.dispatch(tr.scrollIntoView());
        return true;
      },
    },
  });
}

// Backspace or ⌘Z straight after a legend was filled from its figure: the fill taken back
export function undoPanels(state, dispatch) {
  const st = panelsKey.getState(state);
  if (!st || !st.undoable || state.selection.from !== st.undoable.at) return false;
  return undo(state, dispatch);
}
