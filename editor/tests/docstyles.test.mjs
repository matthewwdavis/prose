// The document's own styles (docstyles.js): legends and table captions are the Legend style, its
// font and size come from the journal, a template's look and the document, and a style change is
// one undo step
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history, undo, redo, undoDepth } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { STYLE_NAMES, styleKey, styleDefault, styleChange, stylesOf, withStyle, StyleStep, settingsChange, settingsOf, SettingsStep } from "../src/docstyles.js";

const N = schema.nodes;
const t = (s) => schema.text(s);
const p = (s) => N.paragraph.create(null, t(s));
const doc = () => N.doc.create(null, [
  N.title.create(null, t("Leaf area")),
  N.abstract.create(null, [p("Abstract text.")]),
  N.heading.create({ level: 1 }, t("Results")),
  p("Body text."),
  N.figure.create({ id: "fig-aaaaaa" }, N.figcaption.create(null, t("Trees in the field. a, Leaves."))),
  N.table_figure.create({ id: "tbl-bbbbbb" }, [N.table_caption.create(null, t("All samples.")),
    N.table.create(null, N.table_row.create(null, N.table_cell.create(null, p("1"))))]),
  N.supplement.create(null, [N.data_file.create({ id: "sdata-cccccc", asset: "x.csv", name: "x.csv" }, N.figcaption.create(null, t("All variants.")))]),
]);

// The cursor in the first text block whose text is `text`
function at(text, plugins = []) {
  const d = doc();
  let pos = null;
  d.descendants((n, p) => { if (pos == null && n.isTextblock && n.textContent === text) pos = p + 1; return pos == null; });
  return EditorState.create({ schema, doc: d, plugins, selection: TextSelection.create(d, pos) });
}

test("a figure's legend, a table's caption and a data file's legend are the Legend style", () => {
  assert.equal(styleKey(at("Trees in the field. a, Leaves.")), "caption");
  assert.equal(styleKey(at("All samples.")), "caption");
  assert.equal(styleKey(at("All variants.")), "caption");
  assert.equal(STYLE_NAMES.caption, "Legend");
});

test("body text, the abstract and a table's cells are Normal; headings and the title their own", () => {
  assert.equal(styleKey(at("Body text.")), "normal");
  assert.equal(styleKey(at("Abstract text.")), "normal");
  assert.equal(styleKey(at("1")), "normal");
  assert.equal(styleKey(at("Results")), "h1");
  assert.equal(styleKey(at("Leaf area")), "title");
});

test("the Legend style's font and size: the journal's, a template's look over it, the document's over both", () => {
  const journal = { styles: { normal: { font: "Times New Roman", size: 12 }, caption: { font: "Times New Roman", size: 9.5 } } };
  assert.deepEqual(styleDefault(journal, {}, "caption"), { font: "Times New Roman", size: 9.5 });
  const look = { "caption-font": "Helvetica", "caption-size": 10 };
  assert.deepEqual(styleDefault(journal, {}, "caption", look), { font: "Helvetica", size: 10 });
  assert.deepEqual(styleDefault(journal, { caption: { size: 8 } }, "caption", look), { font: "Helvetica", size: 8 });
  // (the look is for legends only; a style the journal lacks is Normal's)
  assert.deepEqual(styleDefault(journal, {}, "normal", look), { font: "Times New Roman", size: 12 });
  assert.deepEqual(styleDefault(journal, {}, "h1"), { font: "Times New Roman", size: 12 });
});

test("a style change is one undo step that leaves the text alone, and redo puts it back", () => {
  let state = at("Trees in the field. a, Leaves.", [history()]);
  let styles = { normal: { font: "Georgia" } };
  const run = (tr) => { const next = stylesOf(tr, styles); if (next) styles = next; state = state.apply(tr); };
  const text = state.doc.toJSON();
  run(styleChange(state, styles, "caption", { size: 8 }));
  assert.deepEqual(styles, { normal: { font: "Georgia" }, caption: { size: 8 } });
  run(styleChange(state, styles, "caption", { size: 8, font: "Arial" }));
  assert.deepEqual(styles.caption, { size: 8, font: "Arial" });
  assert.deepEqual(state.doc.toJSON(), text, "the text is untouched");
  assert.equal(undoDepth(state), 2, "each change its own step");
  undo(state, run);
  assert.deepEqual(styles, { normal: { font: "Georgia" }, caption: { size: 8 } });
  undo(state, run);
  assert.deepEqual(styles, { normal: { font: "Georgia" } }, "back to the journal's Legend style");
  redo(state, run);
  assert.deepEqual(styles.caption, { size: 8 });
});

test("typing after a style change is undone on its own", () => {
  let state = at("Body text.", [history()]);
  let styles = {};
  const run = (tr) => { const next = stylesOf(tr, styles); if (next) styles = next; state = state.apply(tr); };
  run(styleChange(state, styles, "caption", { size: 8 }));
  run(state.tr.insertText("x"));
  assert.ok(state.doc.textContent.includes("xBody text."));
  undo(state, run);
  assert.deepEqual(styles, { caption: { size: 8 } }, "the style stays");
  assert.ok(state.doc.textContent.includes("ResultsBody text."), "the typing undone");
  undo(state, run);
  assert.deepEqual(styles, {});
});

test("withStyle and the step's JSON", () => {
  assert.deepEqual(withStyle({ caption: { size: 8 }, h1: { size: 14 } }, "caption", null), { h1: { size: 14 } });
  assert.deepEqual(withStyle({}, "caption", {}), {});
  const step = new StyleStep("caption", null, { size: 8 });
  assert.deepEqual(StyleStep.fromJSON(schema, step.toJSON()), step);
  assert.equal(stylesOf(EditorState.create({ schema, doc: doc() }).tr.insertText("x", 2), {}), null, "a change to the text changes no style");
});

// Layout ▸ Theme and a journal switch's "Use the journal's fonts in place of your own" change several
// settings at once: one undo step each, as a style change is (legend-style "Left")
test("a theme (styles, theme and look together) is one undo step; redo puts it back", () => {
  let state = at("Body text.", [history()]);
  const settings = { styles: { caption: { size: 8 } }, docTheme: null, look: null, font: null, journal: "general" };
  const run = (tr) => { const next = settingsOf(tr, settings); if (next) Object.assign(settings, next); state = state.apply(tr); };
  const modern = { styles: { normal: { font: "Helvetica" }, h1: { font: "Helvetica" }, caption: { size: 8 } }, docTheme: "modern", look: { "h1-color": "#1f4e8c" } };
  run(settingsChange(state, settings, modern));
  assert.deepEqual([settings.docTheme, settings.look, settings.styles.normal], ["modern", { "h1-color": "#1f4e8c" }, { font: "Helvetica" }]);
  assert.equal(undoDepth(state), 1);
  undo(state, run);
  assert.deepEqual(settings, { styles: { caption: { size: 8 } }, docTheme: null, look: null, font: null, journal: "general" }, "back to Classic and his own Legend size in one step");
  redo(state, run);
  assert.equal(settings.docTheme, "modern");
  assert.deepEqual(settings.styles, modern.styles);
});

test("the journal's fonts in place of your own: one undo step gives your styles and whole-document font back", () => {
  let state = at("Body text.", [history()]);
  const settings = { styles: { normal: { font: "Arial" }, caption: { size: 8 } }, font: { font: "Arial", size: 11 } };
  const run = (tr) => { const next = settingsOf(tr, settings); if (next) Object.assign(settings, next); state = state.apply(tr); };
  run(settingsChange(state, settings, { styles: {}, font: null }));
  assert.deepEqual(settings, { styles: {}, font: null });
  undo(state, run);
  assert.deepEqual(settings, { styles: { normal: { font: "Arial" }, caption: { size: 8 } }, font: { font: "Arial", size: 11 } });
});

test("settings steps: nothing to change makes none; a style step and its JSON go the same way", () => {
  const state = at("Body text.");
  assert.equal(settingsChange(state, { styles: {}, font: null }, { styles: {}, font: null }), null);
  const step = new SettingsStep({ docTheme: null }, { docTheme: "modern" });
  assert.deepEqual(SettingsStep.fromJSON(schema, step.toJSON()), step);
  assert.deepEqual(settingsOf(styleChange(state, { h1: { size: 14 } }, "caption", { size: 8 }), { styles: { h1: { size: 14 } } }),
    { styles: { h1: { size: 14 }, caption: { size: 8 } } });
  assert.equal(settingsOf(state.tr.insertText("x", 2), {}), null);
});
