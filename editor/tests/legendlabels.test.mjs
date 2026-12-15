// A legend's automatic pieces set by hand (legendlabels.js): a figure's or table's label and each
// panel label edited, taken out and put back (Use Automatic), each one undo step; Track Changes;
// kept through a save, an export, a copy and a journal switch; the others' numbers as before; Check

import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, NodeSelection } from "prosemirror-state";
import { history, undo } from "prosemirror-history";
import { suggestChanges, suggestChangesKey, transformToSuggestionTransaction } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "../src/schema.js";
import { setLegendStyle } from "../src/legends.js";
import { labelText } from "../src/panels.js";
import { setItemLabel, setPanelLabel, removeSelectedLabel, ownLabels, itemLabelText, panelLabelText } from "../src/legendlabels.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { computeNumbers, numberTable } from "../src/numbering.js";
import { checkDocument } from "../src/check.js";

const N = schema.nodes;
const t = (text) => schema.text(text);
const P = (letters, extra = {}) => N.panel_label.create({ letters, ...extra });
const cap = (...parts) => N.figcaption.create(null, parts.map((p) => (typeof p === "string" ? t(p) : p)));
const fig = (id, c, attrs = {}) => N.figure.create({ id, asset: "a.pdf", width: 80, height: 40, ...attrs }, c);
const doc = (...blocks) => N.doc.create(null, [N.heading.create({ level: 1 }, t("Results")), N.paragraph.create(null, t("Text.")), ...blocks]);
const NATURE = { sep: " |", title: { bold: true, line: false }, panels: { open: "", close: ",", bold: "letter", italic: false, case: "lower" }, scale: 0.8 };
const CELL = { sep: ".", title: { bold: true, line: true }, panels: { open: "(", close: ")", bold: "all", italic: false, case: "upper" }, scale: 0.9 };
const posOf = (d, id) => { let at = null; d.descendants((n, p) => { if (at === null && n.attrs && n.attrs.id === id) at = p; return at === null; }); return at; };
const panelPos = (d, letters) => { let at = null; d.descendants((n, p) => { if (at === null && n.type === N.panel_label && n.attrs.letters === letters) at = p; return at === null; }); return at; };
const SAMPLE = () => doc(fig("fig-a", cap("Trees. ", P("a"), " Height. ", P("b"), " Width."), { panels: "a,b" }), fig("fig-b", cap("Leaves.")), fig("fig-c", cap("Roots. ", P("v"), " Section.")));
const run = (s, cmd) => { let out = s; cmd(s, (tr) => { out = s.apply(tr); }); return out; };

test("a figure's legend label edited, taken out and put back, each one undo step; the other figures numbered as before", () => {
  setLegendStyle(NATURE);
  let s = EditorState.create({ doc: SAMPLE(), plugins: [history()] });
  const before = numberTable(computeNumbers(s.doc));
  const at = posOf(s.doc, "fig-b");
  s = run(s, setItemLabel(at, "  Figure S1.  "));
  assert.equal(s.doc.nodeAt(at).attrs.label, "Figure S1.", "spaces at its ends left out");
  s = run(s, setItemLabel(at, ""));
  assert.equal(s.doc.nodeAt(at).attrs.label, "");
  assert.equal(setItemLabel(at, "")(s), false, "already so: nothing to do");
  s = run(s, setItemLabel(at, null));
  assert.equal(s.doc.nodeAt(at).attrs.label, null);
  assert.deepEqual(numberTable(computeNumbers(s.doc)), before, "the others' numbers, and its own, as before");
  // (⌘Z: one step at a time, back to none, then the words, then the journal's)
  s = run(s, undo); assert.equal(s.doc.nodeAt(at).attrs.label, "");
  s = run(s, undo); assert.equal(s.doc.nodeAt(at).attrs.label, "Figure S1.");
  s = run(s, undo); assert.equal(s.doc.nodeAt(at).attrs.label, null);
  const nums = computeNumbers(s.doc);
  assert.deepEqual(itemLabelText(s.doc.nodeAt(at), nums), { now: "Fig. 2", auto: "Fig. 2", own: false });
});

test("a panel label: Backspace on it selected takes it out (shown faintly, not printed), once more deletes it; its own words; Use Automatic; undo", () => {
  setLegendStyle(NATURE);
  let s = EditorState.create({ doc: SAMPLE(), plugins: [history()] });
  const v = panelPos(s.doc, "v");
  s = s.apply(s.tr.setSelection(NodeSelection.create(s.doc, v)));
  s = run(s, removeSelectedLabel);
  assert.equal(s.doc.nodeAt(v).attrs.off, true);
  assert.equal(labelText(s.doc.nodeAt(v).attrs, NATURE), "", "not printed");
  assert.equal(panelLabelText(s.doc.nodeAt(v)).auto, "v,", "the journal's still known, to put back");
  s = s.apply(s.tr.setSelection(NodeSelection.create(s.doc, v)));
  assert.equal(removeSelectedLabel(s), false, "taken out already: Backspace deletes it, as any selection");
  s = run(s, undo);
  assert.equal(s.doc.nodeAt(v).attrs.off, false, "one undo step");
  const a = panelPos(s.doc, "a");
  s = run(s, setPanelLabel(a, { text: "(i)" }));
  assert.equal(labelText(s.doc.nodeAt(a).attrs, NATURE), "(i)");
  // (another journal: its own words stay; the others restyled)
  assert.equal(labelText(s.doc.nodeAt(a).attrs, CELL), "(i)");
  assert.equal(labelText(s.doc.nodeAt(panelPos(s.doc, "b")).attrs, CELL), "(B)");
  s = run(s, setPanelLabel(a, {}));
  assert.equal(labelText(s.doc.nodeAt(a).attrs, NATURE), "a,", "Use Automatic: the journal's again");
});

test("under Track Changes each is a tracked change", () => {
  setLegendStyle(NATURE);
  let s = EditorState.create({ doc: SAMPLE(), plugins: [suggestChanges()] });
  s = s.apply(s.tr.setMeta(suggestChangesKey, { enabled: true }));
  const track = (cmd) => cmd(s, (tr) => { s = s.apply(transformToSuggestionTransaction(tr, s)); });
  track(setItemLabel(posOf(s.doc, "fig-b"), "Figure S1."));
  const f = s.doc.nodeAt(posOf(s.doc, "fig-b"));
  assert.equal(f.attrs.label, "Figure S1.");
  assert.ok(f.marks.some((m) => m.type.name === "modification"), "the label marked as a change");
  // (a panel label, an atom in the text: the journal's marked deleted, the one taken out inserted, one change)
  track(setPanelLabel(panelPos(s.doc, "v"), { off: true }));
  const vs = []; s.doc.descendants((n) => { if (n.type === N.panel_label && n.attrs.letters === "v") vs.push(n); return true; });
  assert.deepEqual(vs.map((n) => [n.attrs.off, n.marks.map((m) => m.type.name).join()]), [[false, "deletion"], [true, "insertion"]]);
  assert.equal(vs[0].marks[0].attrs.id, vs[1].marks[0].attrs.id, "accepted or rejected as one");
});

test("saved and opened again, exported for the filter, copied: as set", () => {
  setLegendStyle(NATURE);
  let s = EditorState.create({ doc: SAMPLE() });
  s = run(s, setItemLabel(posOf(s.doc, "fig-b"), "Figure S1."));
  s = run(s, setItemLabel(posOf(s.doc, "fig-c"), ""));
  s = run(s, setPanelLabel(panelPos(s.doc, "v"), { off: true }));
  s = run(s, setPanelLabel(panelPos(s.doc, "a"), { text: "(i)" }));
  const saved = docToPandoc(s.doc, {});
  const back = pandocToDoc(JSON.parse(JSON.stringify(saved))).doc;
  assert.equal(back.nodeAt(posOf(back, "fig-b")).attrs.label, "Figure S1.");
  assert.equal(back.nodeAt(posOf(back, "fig-c")).attrs.label, "");
  assert.equal(back.nodeAt(posOf(back, "fig-a")).attrs.label, null);
  assert.equal(back.nodeAt(panelPos(back, "v")).attrs.off, true);
  assert.equal(back.nodeAt(panelPos(back, "a")).attrs.text, "(i)");
  assert.equal(panelPos(back, "b"), null, "an automatic one saved as text, as before (live again as it opens)");
  // (an export: the label for the filter, own-label; the panel label taken out, empty and marked off)
  const exp = JSON.stringify(docToPandoc(s.doc, {}, { legendTitles: true }));
  assert.match(exp, /\["own-label","Figure S1\."\]/);
  assert.match(exp, /\["own-label",""\]/);
  assert.match(exp, /\["off","true"\]\]\],\[\]\]/);
  assert.match(exp, /\["text","\(i\)"\]\]\],\[\{"t":"Strong","c":\[\{"t":"Str","c":"\(i\)"\}\]\}\]/);
  // (copied and pasted: the clipboard's HTML carries them, schema toDOM/parseDOM)
  const f = s.doc.nodeAt(posOf(s.doc, "fig-b"));
  const dom = N.figure.spec.toDOM(f)[1];
  assert.equal(dom["data-label"], "Figure S1.");
  assert.equal(N.figure.spec.parseDOM[0].getAttrs({ dataset: { label: "Figure S1." } }).label, "Figure S1.");
  assert.equal(N.figure.spec.parseDOM[0].getAttrs({ dataset: {} }).label, null);
  const pv = N.panel_label.spec.toDOM(s.doc.nodeAt(panelPos(s.doc, "v")))[1];
  assert.equal(pv["data-off"], "true");
  assert.deepEqual(N.panel_label.spec.parseDOM[0].getAttrs({ dataset: { letters: "a", text: "(i)" } }), { letters: "a", sub: "", text: "(i)", off: false });
  // (a table's too)
  const tbl = N.table_figure.create({ id: "tbl-a", label: "Table S9." }, [N.table_caption.create(null, t("Sites.")),
    N.table.create(null, [N.table_row.create(null, [N.table_cell.create(null, N.paragraph.create(null, t("x")))])])]);
  const td = doc(tbl);
  const tback = pandocToDoc(JSON.parse(JSON.stringify(docToPandoc(td, {})))).doc;
  assert.equal(tback.nodeAt(posOf(tback, "tbl-a")).attrs.label, "Table S9.");
});

test("Check for Submission notes each label set by hand, and the panel labels", () => {
  setLegendStyle(NATURE);
  let s = EditorState.create({ doc: SAMPLE() });
  s = run(s, setItemLabel(posOf(s.doc, "fig-b"), "Figure S1."));
  s = run(s, setItemLabel(posOf(s.doc, "fig-c"), ""));
  s = run(s, setPanelLabel(panelPos(s.doc, "v"), { off: true }));
  assert.deepEqual(ownLabels(s.doc).map((o) => [o.id, o.what, o.text, o.off]),
    [["fig-b", "label", "Figure S1.", false], ["fig-c", "label", "", true], ["fig-c", "panel", "", true]]);
  const issues = checkDocument({ doc: s.doc, journal: { key: "nature", name: "Nature" } }).map((x) => x.text || x.message || "");
  assert.ok(issues.some((x) => /Fig\. 2’s legend label is set by hand: it prints “Figure S1\.”/.test(x)), issues.join("\n"));
  assert.ok(issues.some((x) => /Fig\. 3’s legend label is taken out by hand/.test(x)));
  assert.ok(issues.some((x) => /A panel label is set by hand or taken out \(Fig\. 3\)/.test(x)));
});
