// Panel labels in legends: ⌘L puts in the next panel's label (never re-lettering the others), ⌥⌘L
// the next sub-panel in the figure's own way; live labels print in the journal's way and follow a
// switch; saved as text, made live again on open; a legend filled from its figure's panels with
// prompts that typing replaces and that never print; a figure whose panels changed gets prompts for
// new panels and its legend's labels for panels gone marked; a pasted legend tidied; Check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection, NodeSelection } from "prosemirror-state";
import { history, undo } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { setLegendStyle, legendParts } from "../src/legends.js";
import {
  insertPanelLabel, nextLabel, labelText, fillLegend, addMissingPanels, compareLegend, livenLabels, tidyLegend, labelledPanels,
  panelsPlugin, undoPanels, promptsLeft, nextSub, firstSub, legendKeys, legendEmpty,
} from "../src/panels.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { checkDocument } from "../src/check.js";

const N = schema.nodes, M = schema.marks;
const t = (text, ...marks) => schema.text(text, marks.map((m) => M[m].create()));
const P = (letters, sub = "") => N.panel_label.create({ letters, sub });
const prompt = (kind, panel = "") => N.legend_prompt.create({ kind, panel });
const cap = (...parts) => N.figcaption.create(null, parts.map((p) => (typeof p === "string" ? t(p) : Array.isArray(p) ? t(p[0], ...p.slice(1)) : p)));
const fig = (c, attrs = {}) => N.figure.create({ id: "fig-a", asset: "a.pdf", width: 80, height: 40, ...attrs }, c);
const doc = (...blocks) => N.doc.create(null, [N.paragraph.create(null, t("Text.")), ...blocks]);

const NATURE = { sep: " |", title: { bold: true, line: false }, panels: { open: "", close: ",", bold: "letter", italic: false, case: "lower" }, scale: 0.8 };
const CELL = { sep: ".", title: { bold: true, line: true }, panels: { open: "(", close: ")", bold: "all", italic: false, case: "upper" }, scale: 0.9 };
const SCIENCE = { sep: ".", title: { bold: true, line: false }, panels: { open: "(", close: ")", bold: "letter", italic: false, case: "upper" }, scale: 0.9 };

// The legend's text, live labels in the journal's way, prompts as [prompt]
const shown = (c, spec) => { let s = ""; c.forEach((n) => { s += n.isText ? n.text : n.type === N.panel_label ? labelText(n.attrs, spec) : n.type === N.legend_prompt ? `[${n.attrs.kind === "title" ? "Title" : n.attrs.panel}]` : "?"; }); return s; };
const capOf = (d) => { let c = null; d.descendants((n) => { if (n.type === N.figcaption) c = n; return !c; }); return c; };
const figPosOf = (d) => { let at = null; d.descendants((n, p) => { if (n.type === N.figure) at = p; return at === null; }); return at; };
const state = (d, sel) => {
  const s = EditorState.create({ doc: d, plugins: [history(), panelsPlugin({ nodeViews: false })] });
  return sel == null ? s : s.apply(s.tr.setSelection(TextSelection.create(d, sel)));
};
const run = (s, cmd) => { let out = s; cmd(s, (tr) => { out = s.apply(tr); }); return out; };

test("labels in each journal's way: Nature a, Cell (A), Science (A) with the letter bold; sub-panels", () => {
  assert.equal(labelText({ letters: "a" }, NATURE), "a,");
  assert.equal(labelText({ letters: "b" }, CELL), "(B)");
  assert.equal(labelText({ letters: "c" }, SCIENCE), "(C)");
  assert.equal(labelText({ letters: "a", sub: "(ii)" }, NATURE), "a(ii),");
  assert.equal(labelText({ letters: "a", sub: "(ii)" }, CELL), "(Aii)", "inside the journal's brackets, without its own");
  assert.equal(labelText({ letters: "b", sub: "2" }, SCIENCE), "(B2)");
  assert.equal(labelText({ letters: "a-c" }, CELL), "(A–C)");
  assert.equal(nextSub("(ii)"), "(iii)");
  assert.equal(nextSub("3"), "4");
  assert.equal(nextSub("′"), "″");
  assert.equal(firstSub("(iv)"), "(i)");
  assert.equal(firstSub("2"), "1");
});

test("⌘L: the letter after the last label before the cursor, else a; the others never re-lettered", () => {
  setLegendStyle(NATURE);
  let d = doc(fig(cap("Trees. ")));
  let s = state(d, figPosOf(d) + 2 + 7);
  s = run(s, insertPanelLabel(false));
  s = s.apply(s.tr.insertText("Height."));
  s = run(s, insertPanelLabel(false));
  s = s.apply(s.tr.insertText("Width."));
  assert.equal(shown(capOf(s.doc), NATURE), "Trees. a, Height. b, Width.");
  // (between a and b: a's next, b; b is left as it is)
  const at = figPosOf(s.doc) + 2 + "Trees. a, Height.".length - 1 - 1;   // (after "Height", before ".")
  s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, at)));
  assert.deepEqual(nextLabel(s.doc, at), { letters: "b", sub: "" });
  // Outside a legend ⌘L is Align Left's: the command declines
  const p = state(d, 2);
  assert.equal(insertPanelLabel(false)(p, () => {}), false);
});

test("⌥⌘L: the next sub-panel of the panel the cursor is in, in the figure's own way", () => {
  setLegendStyle(NATURE);
  // (no sub-panels known: (i), then (ii))
  let d = doc(fig(cap(P("a"), " Overview. ")));
  let s = state(d, figPosOf(d) + 2 + capOf(d).content.size);
  s = run(s, insertPanelLabel(true));
  s = run(s, insertPanelLabel(true));
  assert.equal(shown(capOf(s.doc), NATURE), "a, Overview. a(i), a(ii), ");
  // (the figure prints b1, b2: b's are numbered)
  d = doc(fig(cap(P("a"), " One. ", P("b"), " Two. "), { panels: "a,b,b1,b2" }));
  assert.deepEqual(nextLabel(d, figPosOf(d) + 2 + capOf(d).content.size, true), { letters: "b", sub: "1" });
  // (no panel before the cursor: nothing)
  assert.equal(nextLabel(doc(fig(cap("Title. "))), figPosOf(doc(fig(cap("Title. ")))) + 3, true), null);
});

test("a journal switch restyles live labels: the same document, Nature then Cell then Science", () => {
  const c = cap("Trees. ", P("a"), " Height. ", P("b"), " Width.");
  assert.equal(shown(c, NATURE), "Trees. a, Height. b, Width.");
  assert.equal(shown(c, CELL), "Trees. (A) Height. (B) Width.");
  assert.equal(shown(c, SCIENCE), "Trees. (A) Height. (B) Width.");
});

test("saved as text in the journal's way, made live again as it opens; prompts kept in the file, never in an export", () => {
  setLegendStyle(NATURE);
  const d = doc(fig(cap(prompt("title"), " ", P("a"), " Height. ", P("b"), " ", prompt("panel", "b"))));
  // The save: plain text (bold a), a Span for each prompt
  const saved = docToPandoc(d, {});
  const json = JSON.stringify(saved);
  assert.match(json, /\{"t":"Strong","c":\[\{"t":"Str","c":"a"\}\]\},\{"t":"Str","c":","\}/);
  assert.match(json, /prose-prompt/);
  assert.doesNotMatch(json, /prose-panel-label/);
  // Opened again: prompts back, labels as text, then live (written in the journal's way)
  const back = pandocToDoc(saved).doc;
  assert.equal(promptsLeft(back).length, 2);
  const tr = livenLabels(EditorState.create({ doc: back }), { inStyle: true, spec: NATURE });
  const live = EditorState.create({ doc: back }).apply(tr).doc;
  const labels = []; live.descendants((n) => { if (n.type === N.panel_label) labels.push(n.attrs.letters); return true; });
  assert.deepEqual(labels, ["a", "b"]);
  // An export: labels marked for the filter, no prompt
  const exp = JSON.stringify(docToPandoc(d, {}, { legendTitles: true }));
  assert.match(exp, /prose-panel-label/);
  assert.doesNotMatch(exp, /prose-prompt|Describe panel/);
  // Letters typed in another journal's way stay text as it opens (Check offers Put in Style)
  const typed = doc(fig(cap("Trees. (A) Height. (B) Width.")));
  assert.equal(livenLabels(EditorState.create({ doc: typed }), { inStyle: true, spec: NATURE }), null);
});

test("a legend filled from its figure: title prompt, a label and prompt per panel; typing replaces a prompt; Backspace straight after takes the fill out", () => {
  setLegendStyle(NATURE);
  const d = doc(fig(cap("Figure caption.")));
  const at = figPosOf(d);
  let s = state(d, at + 3);
  assert.equal(legendEmpty(capOf(d)), true);
  s = s.apply(fillLegend(s, at, ["a", "b", "b(i)", "b(ii)"]));
  assert.equal(shown(capOf(s.doc), NATURE), "[Title] a, [a] b, [b] b(i), [b(i)] b(ii), [b(ii)]");
  assert.equal(s.doc.nodeAt(at).attrs.panels, "a,b,b(i),b(ii)");
  assert.ok(s.selection instanceof NodeSelection && s.selection.node.type === N.legend_prompt, "the title's prompt selected");
  // Backspace straight after: the placeholder legend back
  const undone = run(s, undoPanels);
  assert.equal(capOf(undone.doc).textContent, "Figure caption.");
  // Typing over the title's prompt, then at the next prompt (cursor before it)
  const plugin = s.plugins.find((p) => p.props.handleTextInput);
  const view = { get state() { return s; }, dispatch(tr) { s = s.apply(tr); } };
  plugin.props.handleTextInput.call(plugin, view, s.selection.from, s.selection.to, "T");
  s = s.apply(s.tr.insertText("rees."));
  assert.equal(shown(capOf(s.doc), NATURE), "Trees. a, [a] b, [b] b(i), [b(i)] b(ii), [b(ii)]");
  const aPrompt = (() => { let p = null; s.doc.descendants((n, pos) => { if (p === null && n.type === N.legend_prompt) p = pos; return true; }); return p; })();
  s = s.apply(s.tr.setSelection(TextSelection.create(s.doc, aPrompt)));
  plugin.props.handleTextInput.call(plugin, view, aPrompt, aPrompt, "H");
  assert.match(shown(capOf(s.doc), NATURE), /^Trees\. a, H b, \[b\]/);
  // A legend with something written isn't filled
  assert.equal(fillLegend(EditorState.create({ doc: doc(fig(cap("Mine."))) }), at, ["a"]), null);
});

test("a figure of one panel gets no panel label: not filled with (v) from a lone V. its file prints, nor a; added back on re-export neither", () => {
  // (2026-12-09: a one-panel supplementary micrograph's legend filled with "(v)" and "Describe panel v")
  setLegendStyle(SCIENCE);
  for (const keys of [["v"], ["a"], ["v", "w"], []]) {
    const d = doc(fig(cap("Figure caption.")));
    const at = figPosOf(d);
    const s = state(d, at + 3);
    const after = s.apply(fillLegend(s, at, keys));
    assert.equal(shown(capOf(after.doc), SCIENCE), "[Title]", keys.join(","));
    assert.equal(after.doc.nodeAt(at).attrs.panels, "");
  }
  // (re-exported, still one panel: nothing added to what's written)
  const d = doc(fig(cap("Leaf sections.")));
  const at = figPosOf(d);
  assert.equal(addMissingPanels(EditorState.create({ doc: d }), at, ["v"]), null);
  // (two from a, or a with sub-panels: labelled)
  assert.deepEqual(labelledPanels(["a", "b"]), ["a", "b"]);
  assert.deepEqual(labelledPanels(["a", "a(i)", "a(ii)"]), ["a", "a(i)", "a(ii)"]);
  assert.deepEqual(labelledPanels(["v"]), []);
});

test("a figure whose panels changed: prompts for new panels in their places, labels for panels gone marked, nothing taken out", () => {
  setLegendStyle(NATURE);
  const d = doc(fig(cap("Trees. ", P("a"), " Height. ", P("c"), " Depth."), { panels: "a,c" }));
  const at = figPosOf(d);
  const s = EditorState.create({ doc: d, plugins: [panelsPlugin({ nodeViews: false })] });
  const tr = addMissingPanels(s, at, ["a", "b", "c", "d"]);
  const after = s.apply(tr);
  assert.equal(shown(capOf(after.doc), NATURE), "Trees. a, Height. b, [b] c, Depth. d, [d]");
  assert.equal(after.doc.nodeAt(at).attrs.panels, "a,b,c,d");
  // (two new at the end: in order)
  const two = s.apply(addMissingPanels(s, at, ["a", "c", "d", "e"]));
  assert.equal(shown(capOf(two.doc), NATURE), "Trees. a, Height. c, Depth. d, [d] e, [e]");
  // c is no longer in the figure: kept, marked, and Check-able
  const gone = s.apply(addMissingPanels(s, at, ["a", "b"]));
  assert.equal(shown(capOf(gone.doc), NATURE), "Trees. a, Height. b, [b] c, Depth.");
  assert.deepEqual(compareLegend(gone.doc.nodeAt(at)), { extra: ["c"], missing: [] });
  const marked = gone.plugins[0].getState(gone).decos.find().filter((x) => x.type.attrs?.class === "panel-missing");
  assert.equal(marked.length, 1);
});

test("a pasted legend tidied: “Figure 1.” out, the title's own bold off, its labels live (any style, sub-panels too)", () => {
  setLegendStyle(NATURE);
  for (const pasted of [
    cap(["Figure 1. Growth of trees.", "strong"], " (A) Height. (B) Width; (B′) depth."),
    cap("Fig. 1 | Growth of trees. a, Height. b, Width. b′, depth."),
    cap("Growth of trees. ", ["a", "strong"], " Height. ", ["b", "strong"], " Width. ", ["b′", "strong"], " depth."),
    cap("Growth of trees. A. Height. B. Width. B′. Depth."),
    cap("Growth of trees. a | Height. b | Width. b′ | depth."),
    // (a pasted "Figure 1" that figure references linked already)
    N.figcaption.create(null, [N.xref.create({ target: "fig-a" }), t(". Growth of trees. (A) Height. (B) Width. (B′) depth.")]),
  ]) {
    const d = doc(fig(pasted));
    const s = EditorState.create({ doc: d });
    const after = s.apply(tidyLegend(s, figPosOf(d)));
    const c = capOf(after.doc);
    const keys = legendKeys(c);
    assert.deepEqual(keys, ["a", "b", "b′"], shown(c, NATURE));
    assert.match(shown(c, NATURE), /^Growth of trees\. a, Height\. b, Width[.;] b′, [Dd]epth\.$/);
    let bold = false;
    c.forEach((n, off) => { if (off < 16 && n.isText && n.marks.some((m) => m.type === M.strong)) bold = true; });
    assert.equal(bold, false);
  }
});

test("sub-panel labels read from typed text: a(i), a(ii); B1; not (ii) alone", () => {
  const keys = (c) => legendKeys(c);
  assert.deepEqual(keys(cap("Trees. ", ["a(i)", "strong"], ", Height. ", ["a(ii)", "strong"], ", Width. ", ["b", "strong"], ", Depth.")), ["a(i)", "a(ii)", "b"]);
  assert.deepEqual(keys(cap("Trees. (A1) Height. (A2) Width. (B) Depth.")), ["a1", "a2", "b"]);
  assert.deepEqual(legendParts(cap("Trees. ", ["a", "strong"], ", Overview with (i) leaves and (ii) roots.")).tokens.length, 1);
});

test("Check: prompts left; a legend that describes panels the figure doesn't have, or misses ones it does", () => {
  setLegendStyle(NATURE);
  const d = doc(
    fig(cap(prompt("title"), " ", P("a"), " ", prompt("panel", "a")), { id: "fig-a", panels: "a" }),
    N.figure.create({ id: "fig-b", asset: "b.pdf", width: 80, height: 40, panels: "a,b,c" }, cap("Roots. ", P("a"), " One. ", P("b"), " Two. ", P("d"), " Four.")),
  );
  const issues = checkDocument({ doc: d, journal: { name: "Nature", label: "Fig.", legends: NATURE } }).map((i) => i.text);
  assert.ok(issues.some((x) => /Legend prompts still to fill in.*Fig\. 1 \(title, a\)/.test(x)), issues.join("\n"));
  assert.ok(issues.some((x) => x === "Fig. 2’s legend describes panel d, which the figure doesn’t have."), issues.join("\n"));
  assert.ok(issues.some((x) => x === "Fig. 2’s legend doesn’t describe panel c, which the figure has."), issues.join("\n"));
});

test("undo after ⌘L takes the label out as one step", () => {
  setLegendStyle(CELL);
  const d = doc(fig(cap("Trees.")));
  let s = state(d, figPosOf(d) + 2 + 6);
  s = run(s, insertPanelLabel(false));
  assert.equal(shown(capOf(s.doc), CELL), "Trees. (A) ");
  s = run(s, undo);
  assert.equal(shown(capOf(s.doc), CELL), "Trees.");
  setLegendStyle(null);
});

test("a bold title with no full stop running into a bold “a,” (as Matthew's draft has them): its letters read, and Put in Style makes them live in Nature's way", async () => {
  const { styleAndLiven } = await import("../src/panels.js");
  setLegendStyle(NATURE);
  const c = cap(["Chromosomal anomalies determine disease expression a,", "strong"], " Schematic. ", ["b,", "strong"], " Simulation. ", ["c,", "strong"], " Depth.");
  assert.deepEqual(legendKeys(c), ["a", "b", "c"]);
  const d = doc(fig(c));
  const s = EditorState.create({ doc: d });
  const after = s.apply(styleAndLiven(s, NATURE));
  const live = []; after.doc.descendants((n) => { if (n.type === N.panel_label) live.push(n.attrs.letters); return true; });
  assert.deepEqual(live, ["a", "b", "c"]);
  assert.equal(shown(capOf(after.doc), NATURE), "Chromosomal anomalies determine disease expression a, Schematic. b, Simulation. c, Depth.");
  // ("a" in a bold title that isn't followed by b and on stays text)
  assert.deepEqual(legendKeys(cap(["Plants with a, b and c genotypes", "strong"], ". Text.")), []);
});
