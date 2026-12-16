// A figure reference's panel letters are part of its link (fix plan 2026-11-16, panel-refs): "Fig. 2b"
// is one cross-reference. The letters are kept in it (figrefs.js section 6) exactly as each journal
// prints them, saved and printed written out after it as before, and read back into it on open;
// typing, switching journals, Backspace, the cross-reference dialog, ⌘-click and Check work on them
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { contextFor, convert, linkPass, absorbDoc, absorbChanged, absorbRange, expandRange, figrefsPlugin, panelsText, PANELS_META } from "../src/figrefs.js";
import { refPanels, refText, peelPanels, setPanels, missingPanels, targetOf, describeKeys, followRef, flashPlugin, flashKey, FLASH_MS, centreDelta } from "../src/panelrefs.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { checkDocument } from "../src/check.js";
import { computeNumbers, xrefLabel, labelStyle, resetXrefMemory, DEFAULT_SUPP } from "../src/numbering.js";

const N = schema.nodes, M = schema.marks;
const P = (style, kase) => ({ case: kase, style });
const J = (main, extra, words, look = {}) => ({ label: main[0], look, figure_refs: { main, ...extra }, words });
const NATURE = J(["Fig.", "Figs."], { start: ["Figure", "Figures"], list: "and", panels: P({ one: "closed", many: "closed", list: ",", range: "–" }, "lower"),
  supp: { one: ["Supplementary Fig. ", ""], many: ["Supplementary Figs. ", ""], s: false } }, DEFAULT_SUPP.fig);
const CELL = J(["Figure", "Figures"], { list: "serial", panels: P({ repeat: true, list: "serial", range: "–", plural: "any" }, "upper"),
  supp: { one: ["Figure ", ""], many: ["Figures ", ""], s: true } }, { one: ["Figure ", ""], many: ["Figures ", ""], s: true });
const SCIENCE = J(["Fig.", "Figs."], { range: " to ", panels: P({ one: "closed", many: "comma", list: "serial", range: " to " }, "upper"),
  supp: { one: ["fig. ", ""], many: ["figs. ", ""], s: true } }, { one: ["fig. ", ""], many: ["figs. ", ""], s: true });
const PLOS = J(["Fig", "Figs"], { list: "and", panels: P({ repeat: true, list: "and", range: "–" }, "upper"), supp: { one: ["", " Fig"], many: ["", " Figs"], s: true } },
  { one: ["", " Fig"], many: ["", " Figs"], s: true });
// (bioRxiv, in house: references in bold, lower-case letters, as many figures have them)
const BIORXIV = J(["Fig.", "Figs."], { panels: P(null, "lower") }, DEFAULT_SUPP.fig, { "xref-bold": true });

const fig = (id, panels = "") => N.figure.create({ id, asset: "a.pdf", width: 89, height: 50, panels }, N.figcaption.create(null, schema.text("A figure.")));
const para = (...parts) => N.paragraph.create(null, parts.map((p) => (typeof p === "string" ? schema.text(p) : p)));
const SUPP = () => N.supplement.create(null, [fig("sfig-s1"), fig("sfig-s2"), fig("sfig-s3"), fig("sfig-s4")]);
const docOf = (...paras) => N.doc.create(null, [N.title.create(null, schema.text("T")), ...paras, fig("fig-m1"), fig("fig-m2", "a,b,c,d,e,f,g,h"), fig("fig-m3"), fig("fig-m4"), SUPP()]);
// The structure: each cross-reference with its letters in braces
const read = (node) => { let s = ""; node.forEach((c) => { s += c.isText ? c.text : c.type === N.xref ? `[${c.attrs.target} ${c.attrs.form}${c.attrs.panels ? ` {${c.attrs.panels}}` : ""}]` : "?"; }); return s; };
// As it prints: each cross-reference as its label, its letters after it
const shown = (doc, j, k = 1) => {
  labelStyle.fig = j.label; labelStyle.ref = j.figure_refs.main[0]; labelStyle.refs = j.figure_refs.main[1]; labelStyle.supp = { fig: j.words };
  const nums = computeNumbers(doc);
  let s = "";
  doc.child(k).forEach((c) => { s += c.isText ? c.text : xrefLabel(c.attrs.target, nums, c.attrs.form) + panelsText(c, xrefLabel(c.attrs.target, nums, "number")); });
  return s;
};
const written = (doc) => expandRange(EditorState.create({ schema, doc }).tr).doc;
const switchTo = (doc, j) => { const st = EditorState.create({ schema, doc }); const res = convert(st, contextFor(doc, j)); return res ? absorbChanged(res.tr).doc : doc; };
const xrefs = (node) => { const out = []; node.descendants((n) => { if (n.type === N.xref) out.push(n); return true; }); return out; };
// What's saved: the same pandoc either way
const saved = (doc) => JSON.stringify(docToPandoc(doc, {}).blocks);

const TYPED = "Trees (Fig. 2b), leaves (Fig. 2b–d), bark (Fig. 2b,c,e), roots (Figs. 2a and 3b,c), buds (Fig. 2a(ii)) and shoots (Supplementary Fig. 3b,c; Supplementary Figs. 2a and 4b).";

test("each journal's way: one, a range, a list, figures together, a sub-panel, supplementary; the letters in the reference, printed as before", () => {
  // Written out (as before this change) and taken in: what shows is the same, in every journal
  const plain = (doc, j) => convert(EditorState.create({ schema, doc }), contextFor(doc, j)).tr.doc;
  const typed = docOf(para(TYPED));
  const want = {
    NATURE: "Trees (Fig. 2b), leaves (Fig. 2b–d), bark (Fig. 2b,c,e), roots (Figs. 2a and 3b,c), buds (Fig. 2a(ii)) and shoots (Supplementary Fig. 3b,c; Supplementary Figs. 2a and 4b).",
    CELL: "Trees (Figure 2B), leaves (Figures 2B–2D), bark (Figures 2B, 2C, and 2E), roots (Figures 2A, 3B, and 3C), buds (Figure 2A(ii)) and shoots (Figures S3B and S3C; Figures S2A and S4B).",
    PLOS: "Trees (Fig 2B), leaves (Fig 2B–2D), bark (Fig 2B, 2C and 2E), roots (Figs 2A, 3B and 3C), buds (Fig 2A(ii)) and shoots (S3B and S3C Fig; S2A and S4B Figs).",
    SCIENCE: "Trees (Fig. 2B), leaves (Fig. 2, B to D), bark (Fig. 2, B, C, and E), roots (Figs. 2A and 3, B and C), buds (Fig. 2A(ii)) and shoots (fig. S3, B and C; figs. S2A and S4B).",
    BIORXIV: "Trees (Fig. 2b), leaves (Fig. 2b–d), bark (Fig. 2b,c,e), roots (Figs. 2a and 3b,c), buds (Fig. 2a(ii)) and shoots (Supplementary Fig. 3b,c; Supplementary Figs. 2a and 4b).",
  };
  for (const [name, j] of Object.entries({ NATURE, CELL, PLOS, SCIENCE, BIORXIV })) {
    const before = plain(typed, j);
    const now = absorbDoc(before);
    assert.equal(shown(now, j), want[name], name);
    assert.equal(shown(now, j), shown(before, j), name);
    // Every letter belongs to a reference: none left as text straight after one
    // (bioRxiv's words for supplementary references aren't confirmed: its placed supplementary
    // figures are linked all the same, in its supplement's names, 2026-12-09)
    const n = 9;
    assert.equal(xrefs(now).filter((x) => x.attrs.panels).length, n, name);
    assert.equal(xrefs(now).length, n, name);
    // Saved exactly as before, and read back into the references on open
    assert.equal(saved(now), saved(before), name);
    assert.ok(absorbDoc(pandocToDoc(docToPandoc(now, {})).doc).eq(absorbDoc(pandocToDoc(docToPandoc(before, {})).doc)), name);
    // Written out again: what it was
    assert.ok(written(now).eq(before), name);
  }
  // Cell's repeated number belongs to its reference: "Figures 2B–2D" is one, its second 2 within it
  const cell = absorbDoc(plain(typed, CELL));
  assert.match(read(cell.child(1)), /leaves \(\[fig-m2 plural \{B–#D\}\]\)/);
  assert.match(read(cell.child(1)), /roots \(\[fig-m2 plural \{A\}\], \[fig-m3 number \{B, and #C\}\]\)/);
  // Lists across figures stay one list (figrefs2): Cell's serial comma, PLOS's "S2A and S4B Figs"
  assert.match(shown(absorbDoc(plain(typed, PLOS)), PLOS), /S2A and S4B Figs/);
  // A sub-panel is its letter with its numeral
  const subs = xrefs(absorbDoc(plain(typed, NATURE))).find((x) => /\(ii\)/.test(x.attrs.panels));
  assert.deepEqual(refPanels(subs), ["a(ii)"]);
  assert.deepEqual(refPanels(xrefs(cell).find((x) => x.attrs.panels === "B–#D")), ["b", "c", "d"]);
});

test("switching journals with the letters in the references: Nature → Cell → PLOS → Science → Nature, as if they were text", () => {
  const nature = switchTo(docOf(para(TYPED)), NATURE);
  assert.equal(read(nature.child(1)).includes("[fig-m2 label {b}]"), true);
  let doc = nature;
  for (const j of [CELL, PLOS, SCIENCE, BIORXIV, NATURE]) {
    const next = switchTo(doc, j);
    // (the same as switching the written-out document, then taking the letters in)
    const viaText = absorbDoc(convert(EditorState.create({ schema, doc: written(doc) }), contextFor(doc, j))?.tr.doc || written(doc));
    assert.equal(read(next.child(1)), read(viaText.child(1)));
    doc = next;
  }
  assert.equal(read(doc.child(1)), read(nature.child(1)));
  assert.equal(shown(switchTo(nature, CELL), CELL).includes("Figure 2B)"), true);
  // Already in the journal's way: nothing to do
  assert.equal(convert(EditorState.create({ schema, doc: nature }), contextFor(nature, NATURE)), null);
  assert.equal(linkPass(EditorState.create({ schema, doc: nature }), contextFor(nature, NATURE)), null);
});

test("opening an older document: its letters read into the references, nothing else changed; only where that's exact", () => {
  const xb = (target, marks = []) => N.xref.create({ target }, null, marks);
  const B = [M.strong.create()];
  const comment = schema.marks.comment ? [schema.marks.comment.create({ id: "c1" })] : null;
  const old = docOf(
    para("A (", xb("fig-m2"), "b,c), B (", xb("fig-m1"), "a, see), C (", xb("fig-m3"), "as shown), D (", xb("fig-m2"), "k)."),
    // (a real draft's way, bioRxiv: the letters bold, the reference not)
    para("E (", xb("fig-m2"), schema.text("c", B), ") and F (", xb("fig-m2"), schema.text("f–h", B), ", Extended Data Fig. 1)."),
    // (the letters in another mark than the reference: kept as text after it, as before)
    para("G (", xb("fig-m2"), ...(comment ? [schema.text("d", comment)] : [schema.text("d", [M.em.create()])]), ")."),
    // (Cell's repeated number, and a tracked letter: kept)
    para("H (", N.xref.create({ target: "fig-m2", form: "plural" }), "B–", N.xref.create({ target: "fig-m2", form: "number" }), "D) and I (", xb("fig-m4"),
      schema.text("b", [M.insertion.create({ id: 1 })]), ")."));
  const opened = absorbDoc(old);
  assert.equal(read(opened.child(1)), "A ([fig-m2 label {b,c}]), B ([fig-m1 label {a}], see), C ([fig-m3 label]as shown), D ([fig-m2 label {k}]).");
  assert.equal(read(opened.child(2)), "E ([fig-m2 label {c}]) and F ([fig-m2 label {f–h}], Extended Data Fig. 1).");
  assert.equal(xrefs(opened.child(2)).every((x) => x.attrs.panelBold), true);
  assert.equal(read(opened.child(3)), "G ([fig-m2 label]d).");
  assert.equal(read(opened.child(4)), "H ([fig-m2 plural {B–#D}]) and I ([fig-m4 label]b).");
  // Saved: exactly the older document's pandoc (Markdown and JSON alike)
  assert.equal(saved(opened), saved(old));
  assert.ok(written(opened).eq(old));
  // Taken in again: nothing to do; an unchanged document stays the same object
  assert.equal(absorbDoc(opened), opened);
  // Pasted or put in as several paragraphs at once: every one of them taken in
  const st = EditorState.create({ schema, doc: docOf(para("x")) });
  const tr = absorbChanged(st.tr.replaceWith(st.doc.child(0).nodeSize, st.doc.child(0).nodeSize + st.doc.child(1).nodeSize, [old.child(1), old.child(2), old.child(4)]));
  assert.deepEqual([1, 2, 3].map((k) => read(tr.doc.child(k))), [read(opened.child(1)), read(opened.child(2)), read(opened.child(4))]);
});

test("typing Fig. 2b links the whole of it; Backspace straight after puts back what was typed; typing after it adds letters; Backspace later takes one off", async () => {
  resetXrefMemory({});
  const plugin = figrefsPlugin({ on: () => true, context: (doc) => contextFor(doc, NATURE) });
  let state = EditorState.create({ schema, doc: docOf(N.paragraph.create()), plugins: [plugin, history()] });
  // (as the app dispatches: the letters taken in wherever a change touched)
  const view = { composing: false, get state() { return state; }, dispatch(tr) { const prev = state; state = state.apply(absorbChanged(tr)); views.forEach((v) => v.update(view, prev)); } };
  const views = [plugin.spec.view(view)];
  const type = async (text) => {
    for (const ch of text) {
      const at = state.selection.from;
      plugin.props.handleTextInput(view, at, at, ch);
      view.dispatch(state.tr.insertText(ch, at, at));
      await new Promise((r) => setTimeout(r, 0));
    }
  };
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, state.doc.child(0).nodeSize + 1)));
  await type("As Fig. 2b");
  assert.equal(read(state.doc.child(1)), "As [fig-m2 label {b}]");
  // Backspace straight after: what was typed
  const { undoFigref } = await import("../src/figrefs.js");
  assert.equal(undoFigref(state, view.dispatch), true);
  assert.equal(read(state.doc.child(1)), "As Fig. 2b");
  await type(" ");
  assert.equal(read(state.doc.child(1)), "As [fig-m2 label {b}] ");
  // Typing straight after it adds to its letters
  view.dispatch(state.tr.delete(state.selection.from - 1, state.selection.from));
  await type(",c");
  assert.equal(read(state.doc.child(1)), "As [fig-m2 label {b,c}]");
  await type(" shows");
  assert.equal(read(state.doc.child(1)), "As [fig-m2 label {b,c}] shows");
  // Backspace straight after it (later): its last letter, then the comma, then the reference
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, state.doc.child(0).nodeSize + 5)));
  assert.equal(peelPanels(state, view.dispatch), true);
  assert.equal(read(state.doc.child(1)), "As [fig-m2 label {b}], shows");
  assert.equal(peelPanels(state, view.dispatch), false);   // (the comma is text: Backspace as ever)
  view.dispatch(state.tr.delete(state.selection.from - 1, state.selection.from));
  assert.equal(peelPanels(state, view.dispatch), true);
  assert.equal(read(state.doc.child(1)), "As [fig-m2 label] shows");
  // A word straight after: not letters ("Fig. 2as" stays a reference with text after it)
  await type("as");
  assert.equal(read(state.doc.child(1)), "As [fig-m2 label]as shows");
  // Another reference typed later in the same paragraph, after one with its letters in it
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, state.doc.child(0).nodeSize + state.doc.child(1).nodeSize - 1)));
  await type(" (Fig. 2d) then Fig. 1a,b ");
  assert.equal(read(state.doc.child(1)), "As [fig-m2 label]as shows ([fig-m2 label {d}]) then [fig-m1 label {a,b}] ");
  // The typing's step is still known as typing (Enter or a click away finishes it)
  const tr = state.tr.insertText("b", state.selection.from);
  absorbChanged(tr);
  assert.equal(tr.getMeta(PANELS_META), undefined);
});

test("the cross-reference dialog changes the letters, in the journal's way; ⌘-click finds the panel's label", () => {
  const legend = N.figcaption.create(null, [schema.text("Roots. "), N.panel_label.create({ letters: "a" }), schema.text(" One. "), N.panel_label.create({ letters: "b" }), schema.text(" Two.")]);
  const doc = N.doc.create(null, [N.title.create(null, schema.text("T")), para("See ", N.xref.create({ target: "fig-x" }), " here."),
    N.figure.create({ id: "fig-x", asset: "a.pdf", width: 80, height: 40, panels: "a,b" }, legend)]);
  const st = EditorState.create({ schema, doc });
  const at = st.doc.child(0).nodeSize + 5;
  assert.equal(st.doc.nodeAt(at).type, N.xref);
  for (const [typed, j, want] of [["B,C", NATURE, "{b,c}"], ["b-d", CELL, "{B–#D}"], ["b", SCIENCE, "{B}"], ["", NATURE, ""]]) {
    const tr = setPanels(st, at, typed, contextFor(doc, j));
    const after = absorbChanged(tr).doc;
    assert.equal(read(after.child(1)).includes(`[fig-x ${want ? (j === CELL ? "plural" : "label") + " " + want : "label"}]`), true, `${typed} ${read(after.child(1))}`);
  }
  assert.equal(setPanels(st, at, "see", contextFor(doc, NATURE)), null);
  // ⌘-click: panel b's label in the legend
  const withB = absorbChanged(setPanels(st, at, "b", contextFor(doc, NATURE))).doc;
  const t = targetOf(withB, withB.nodeAt(at));
  assert.equal(t.panel, "b");
  assert.equal(withB.nodeAt(t.label.from).type, N.panel_label);
  assert.equal(withB.nodeAt(t.label.from).attrs.letters, "b");
  // Without letters: the figure
  assert.equal(targetOf(doc, doc.nodeAt(at)).label, null);
});

test("⌘-click finds the panel's part of the legend, live labels or typed, and the legend's parts for the typeset pages", () => {
  const t = (x, marks) => schema.text(x, marks);
  const bold = [M.strong.create()];
  // (live labels, a citation in panel b's words)
  const live = N.figcaption.create(null, [t("Roots. "), N.panel_label.create({ letters: "a" }), t(" One tree. "), N.panel_label.create({ letters: "b" }), t(" Two "),
    N.citation.create({ keys: ["k1"] }), t(" trees.  "), N.panel_label.create({ letters: "c" }), t(" Three.")]);
  // (typed labels, as a real draft has them: (A) in bold, the letters in upper case)
  const typed = N.figcaption.create(null, [t("Roots", bold), t(" "), t("(", bold), t("A", bold), t(")", bold), t(" One tree. "), t("(", bold), t("B", bold), t(")", bold), t(" Two trees. "),
    t("(", bold), t("C", bold), t(")", bold), t(" Three.")]);
  for (const [name, legend] of [["live", live], ["typed", typed]]) {
    for (const [panels, want, which] of [["b", /^(\ufffc|\(B\)) Two .*trees\.$/, [2, 2]], ["b–c", /^(\ufffc|\(B\)) Two .*trees\. +(\ufffc|\(C\)) Three\.$/, [2, 3]], ["c", /^(\ufffc|\(C\)) Three\.$/, [3, 3]], ["a,c", /^(\ufffc|\(A\)) One tree\.$/, [1, 1]]]) {
      const doc = N.doc.create(null, [N.title.create(null, t("T")), para("See ", N.xref.create({ target: "fig-x", panels }), " here."),
        N.figure.create({ id: "fig-x", asset: "a.pdf", width: 80, height: 40, panels: "a,b,c" }, legend)]);
      const at = doc.child(0).nodeSize + 5;
      const got = targetOf(doc, doc.nodeAt(at));
      const text = doc.textBetween(got.part.from, got.part.to, null, "\ufffc");
      assert.match(text, want, `${name} ${panels}: ${JSON.stringify(text)}`);
      assert.equal(got.part.from, got.label.from, `${name} ${panels}`);
      assert.deepEqual(got.which, which, `${name} ${panels}`);
      // (the legend's parts: before the first label, then each label's words, the labels left out)
      assert.equal(got.parts.length, 4, name);
      assert.match(got.parts[0], /^Roots\.? ?$/, name);
      assert.match(got.parts[2], /^ Two (\ufffc )?trees\. +$/, `${name}: ${JSON.stringify(got.parts[2])}`);
      assert.equal(got.parts[3], " Three.", name);
    }
  }
});

test("following a reference: its panel lit for about 4 s; followed again meanwhile, the new highlight keeps its own 4 s", () => {
  const t = (x) => schema.text(x);
  const legend = N.figcaption.create(null, [t("Roots. "), N.panel_label.create({ letters: "a" }), t(" One. "), N.panel_label.create({ letters: "b" }), t(" Two.")]);
  const doc = N.doc.create(null, [N.title.create(null, t("T")), para("See ", N.xref.create({ target: "fig-x", panels: "b" }), " here."),
    N.figure.create({ id: "fig-x", asset: "a.pdf", width: 80, height: 40, panels: "a,b" }, legend)]);
  const view = { state: EditorState.create({ schema, doc, plugins: [flashPlugin()] }), dispatch(tr) { this.state = this.state.apply(tr); } };
  const at = doc.child(0).nodeSize + 5;
  const lit = () => flashKey.getState(view.state).find().length > 0;
  assert.equal(FLASH_MS, 4000);
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    assert.equal(followRef(view, at), true);
    assert.equal(view.state.doc.nodeAt(view.state.selection.from).attrs.letters, "b");
    assert.equal(lit(), true);
    mock.timers.tick(3000);
    assert.equal(lit(), true, "still lit at 3 s");
    mock.timers.tick(1100);
    assert.equal(lit(), false, "gone after 4 s");
    // (followed again 2 s into the first: the first one's time doesn't take the second away)
    followRef(view, at);
    mock.timers.tick(2000);
    followRef(view, at);
    mock.timers.tick(2500);
    assert.equal(lit(), true, "the second still lit 2.5 s in");
    mock.timers.tick(1600);
    assert.equal(lit(), false);
  } finally {
    mock.timers.reset();
  }
});

test("Check lists references to panels their figure doesn't have, where its labels are known", () => {
  const xb = (target, panels) => N.xref.create({ target, panels });
  const doc = docOf(para("A (", xb("fig-m2", "k"), "), B (", xb("fig-m2", "b–d"), "), C (", xb("fig-m1", "z"), ") and D (", xb("fig-m2", "g,j"), ")."));
  labelStyle.fig = "Fig."; labelStyle.ref = "Fig."; labelStyle.refs = "Figs.";
  const nums = computeNumbers(doc);
  const got = missingPanels(doc, nums);
  // (Figure 1's panels aren't known: not checked)
  assert.deepEqual(got.map((m) => [m.text, m.missing, m.has]), [["Fig. 2k", ["k"], "a–h"], ["Fig. 2g,j", ["j"], "a–h"]]);
  const issues = checkDocument({ doc, journal: NATURE, meta: {}, references: [], placeholders: new Set(), limits: null });
  const mine = issues.filter((i) => /doesn’t have \(its panels/.test(i.text));
  assert.equal(mine.length, 2);
  assert.match(mine[0].text, /^Fig\. 2k refers to panel k, which Fig\. 2 doesn’t have \(its panels: a–h\)\.$/);
  assert.equal(mine[0].pos, got[0].pos);
  assert.equal(describeKeys(["a", "b", "c", "e", "f"]), "a–c, e, f");
  assert.equal(refText(doc.child(1).child(1), nums), "Fig. 2k");
});

test("a followed item goes to the middle of the view, even when it's in view already; a heading near the top; one taller than the view keeps its lit part in view", () => {
  const view = { top: 100, bottom: 900 };   // (its middle at 500; 800 high)
  // (in view already, above the middle: still moved, its middle to the view's)
  assert.equal(centreDelta({ top: 150, bottom: 450 }, view), -200);
  // (in view, below the middle; far below; far above)
  assert.equal(centreDelta({ top: 600, bottom: 800 }, view), 200);
  assert.equal(centreDelta({ top: 5000, bottom: 5400 }, view), 4700);
  assert.equal(centreDelta({ top: -3000, bottom: -2600 }, view), -3300);
  // (already in the middle: nothing to do)
  assert.equal(centreDelta({ top: 400, bottom: 600 }, view), 0);
  // (just fits: centred, both ends showing)
  assert.equal(centreDelta({ top: 300, bottom: 1100 }, view), 200);
  // A heading: its top 40 px under the view's top, wherever it was
  assert.equal(centreDelta({ top: 500, bottom: 530 }, view, { top: true, gap: 40 }), 360);
  assert.equal(centreDelta({ top: 120, bottom: 150 }, view, { top: true, gap: 40 }), -20);
  // Taller than the view (1500 high): its top 24 px under the view's top...
  const tall = { top: 2000, bottom: 3500 };
  assert.equal(centreDelta(tall, view), 1876);
  // ...when that shows the lit part (300 px into it)
  assert.equal(centreDelta(tall, view, { focus: { top: 2300, bottom: 2400 } }), 1876);
  // ...else the lit part in the middle (near the legend's end)
  assert.equal(centreDelta(tall, view, { focus: { top: 3300, bottom: 3400 } }), 2850);
  // ...and when the lit part is taller than the view too, its top near the view's top
  assert.equal(centreDelta(tall, view, { focus: { top: 2500, bottom: 3450 } }), 2376);
  // Near the document's start or end: as far as it goes
  assert.equal(centreDelta({ top: 150, bottom: 450 }, view, { scroll: { now: 80, max: 9000 } }), -80);
  assert.equal(centreDelta({ top: 5000, bottom: 5400 }, view, { scroll: { now: 8000, max: 9000 } }), 1000);
  assert.equal(centreDelta({ top: 5000, bottom: 5400 }, view, { scroll: { now: 9000, max: 9000 } }), 0);
  // (a Find bar over the top: the view below it, its middle lower)
  assert.equal(centreDelta({ top: 400, bottom: 600 }, { top: 300, bottom: 900 }), -100);
});
