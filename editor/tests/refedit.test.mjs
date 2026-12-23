// Working in the parentheses of a linked figure reference (21 Dec 2026): only real panel letters are
// read as panels, the cursor stays where the typing is, a reference is edited in place and stays
// linked, its link can be changed or removed; and words added after a bold panel letter aren't bold
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history, undo } from "prosemirror-history";
import { suggestChanges, enableSuggestChanges } from "@handlewithcare/prosemirror-suggest-changes";
import { recordChanges } from "../src/trackrecord.js";
import { schema } from "../src/schema.js";
import { contextFor, figrefsPlugin, absorbChanged, absorbDoc, linkPass, convert, findRefs, blockText } from "../src/figrefs.js";
import { peelPanels } from "../src/panelrefs.js";
import { computeNumbers, xrefLabel, labelStyle, numberingStyle, resetXrefMemory, DEFAULT_SUPP } from "../src/numbering.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { editRef, refEditPlugin, refEditKey, unlinkRef, relinkRef, plainRefAt } from "../src/refedit.js";
import { plainTypingPlugin } from "../src/plaintyping.js";
import { legendsPlugin, legendParts, legendTitleEnd } from "../src/legends.js";

const N = schema.nodes, M = schema.marks;
// (the in-house bioRxiv template: references bold, letters lower case, Extended Data named)
const HOUSE = { label: "Figure", look: { "xref-bold": true }, figure_refs: { main: ["Fig.", "Figs."], list: "and", supp: null,
  panels: { case: "lower", style: { one: "closed", many: "closed", list: ",", range: "–" } } } };
const NATURE = { ...HOUSE, label: "Fig.", look: {} };
const CELL = { label: "Figure", look: {}, figure_refs: { main: ["Figure", "Figures"], list: "serial", panels: { case: "upper", style: { repeat: true, list: "serial", range: "–", plural: "any" } } } };
const t = (x, ...marks) => schema.text(x, marks.map((m) => M[m].create()));
const p = (...parts) => N.paragraph.create(null, parts.map((x) => (typeof x === "string" ? t(x) : x)));
const ref = (target, panels = "", form = "label") => N.xref.create({ target, form, panels });
const fig = (id, panels = "", part = "") => N.figure.create({ id, asset: "a.pdf", width: 89, height: 50, panels, ...(part ? { part } : {}) }, N.figcaption.create(null, t("A figure.")));
// Fig. 1 (a–c), Fig. 2 (a–h), Fig. 3 (panels unknown); Extended Data Figs. 1–5
const docOf = (...blocks) => N.doc.create(null, [N.title.create(null, t("T")), ...blocks, fig("fig-m1", "a,b,c"), fig("fig-m2", "a,b,c,d,e,f,g,h"), fig("fig-m3"),
  ...[1, 2, 3, 4, 5].map((n) => fig(`fig-e${n}`, "a,b,c,d", "extended"))]);
const shape = (block) => { let s = ""; block.forEach((c) => { s += c.isText ? c.text : c.type === N.xref ? `[${c.attrs.target.slice(4)}${c.attrs.form === "label" ? "" : ` ${c.attrs.form}`}${c.attrs.panels ? ` ${c.attrs.panels}` : ""}]` : "?"; }); return s; };
const boldIn = (block) => { let s = ""; block.forEach((c) => { if (c.isText && M.strong.isInSet(c.marks)) s += c.text; }); return s; };

// An editor as the app has it: the letters taken in at each change, typing through the plugins
function editor(doc, journal = HOUSE, { figrefs = true, legends = null, tracked = false } = {}) {
  resetXrefMemory({});
  Object.assign(numberingStyle, { extended: true, byChapter: false });
  Object.assign(labelStyle, { fig: journal.label, ref: journal.figure_refs.main[0], refs: journal.figure_refs.main[1], supp: DEFAULT_SUPP, start: null, outside: null });
  const said = [];
  const context = (d) => contextFor(d, journal);
  const plugins = [figrefsPlugin({ on: () => figrefs, context }), refEditPlugin({ context, notify: (x) => said.push(x) }), plainTypingPlugin(),
    ...(legends ? [legendsPlugin({ on: () => true, spec: () => legends })] : []), history(), suggestChanges()];
  const ed = { state: EditorState.create({ schema, doc, plugins }), composing: false, said };
  const views = [];
  const apply = (tr) => { if (tr.docChanged) absorbChanged(tr); const prev = ed.state; ed.state = prev.apply(tr); views.forEach((v) => v.update && v.update(ed, prev)); };
  ed.dispatch = recordChanges(apply, () => "Ana").bind(ed);
  if (tracked) enableSuggestChanges(ed.state, (tr) => { ed.state = ed.state.apply(tr); });
  for (const pl of plugins) if (pl.spec.view) views.push(pl.spec.view(ed));
  const settle = () => new Promise((r) => setTimeout(r, 0));
  ed.type = async (text) => {
    for (const ch of text) {
      const { from, to } = ed.state.selection;
      if (!plugins.some((pl) => pl.props.handleTextInput && pl.props.handleTextInput.call(pl, ed, from, to, ch))) ed.dispatch(ed.state.tr.insertText(ch, from, to));
      await settle();
    }
  };
  ed.go = async (at) => { ed.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at))); await settle(); };
  // (as the app's Backspace: a reference's letters, then the reference, else the character before)
  ed.backspace = async () => {
    if (!peelPanels(ed.state, ed.dispatch) && !editRef(ed.state, ed.dispatch)) ed.dispatch(ed.state.tr.delete(ed.state.selection.from - 1, ed.state.selection.from));
    await settle();
  };
  ed.block = (k = 1) => ed.state.doc.child(k);
  ed.text = (k) => shape(ed.block(k));
  // The place after `words` (as shape() reads a paragraph) in block k
  ed.after = (words, k = 1) => {
    let pos = 1;
    for (let i = 0; i < k; i++) pos += ed.state.doc.child(i).nodeSize;
    const s = ed.block(k).textBetween(0, ed.block(k).content.size, "", "￼"), i = s.indexOf(words);
    assert.ok(i >= 0, `“${words}” in “${s}”`);
    return pos + i + words.length;
  };
  // (what's just before and after the cursor)
  ed.around = () => { const { parent, parentOffset } = ed.state.selection.$from; return [parent.textBetween(Math.max(0, parentOffset - 4), parentOffset, "", "￼"), parent.textBetween(parentOffset, Math.min(parent.content.size, parentOffset + 4), "", "￼")]; };
  return ed;
}

test("typed in parentheses: the owner's example, letter by letter; only its panels are linked, the words and spaces stay as typed, none bold", async () => {
  for (const j of [HOUSE, NATURE]) {
    const ed = editor(docOf(p("Trees grow ().")), j);
    await ed.go(ed.after("("));
    const seen = [];
    for (const ch of "Fig. 2a, b; see also Extended Data Fig. 4c and methods") {
      await ed.type(ch);
      seen.push(ed.text());
      const bold = boldIn(ed.block());
      assert.equal(bold, "", `bold “${bold}” after “${ed.text()}”`);
      assert.equal(ed.around()[1], ").", ed.text());
    }
    assert.equal(ed.text(), "Trees grow ([m2 a,b]; see also [e4 c] and methods).");
    // (a word's first letter never in the reference, not for a moment: "[m2 a,b]; s", "[e4 c] a")
    assert.ok(!seen.some((s) => /\[e4 c[^\]]+\]|\[m2 a,b[^\]]+\]/.test(s)), seen.join("\n"));
  }
});

test("words after a reference and a comma stay words from their first letter: “2a, see”, “2a and leaves”, “2b, a new”, “2a, n = 5”, “2a, 10 trees”", async () => {
  for (const [typed, want] of [["Fig. 2a, see text", "[m2 a], see text"], ["Fig. 2a, s ", "[m2 a], s "], ["Fig. 2a and leaves", "[m2 a] and leaves"], ["Fig. 2b, a new leaf", "[m2 b], a new leaf"],
    ["Fig. 2a, n = 5", "[m2 a], n = 5"], ["Fig. 3a, n = 5", "[m3 a], n = 5"], ["Fig. 2a, B cells", "[m2 a], B cells"], ["Fig. 2a, 10 trees", "[m2 a], 10 trees"],
    ["Fig. 2ab ", "[m2]ab "], ["Fig. 2a, b, d–f;", "[m2 a,b,d–f];"], ["Fig. 2a and b)", "[m2 a,b])"], ["Fig. 3a, b)", "[m3 a,b])"], ["Fig. 2a, a)", "[m2 a], a)"]]) {
    const ed = editor(docOf(p("As ")));
    await ed.go(ed.after("As "));
    await ed.type(typed);
    assert.equal(ed.text(), `As ${want}`, typed);
    // (nothing but a reference's letters in bold)
    assert.equal(boldIn(ed.block()), "", typed);
  }
});

test("a letter waits for what follows: “2a, b” with the cursor after the b is text, then panel b when the cursor leaves", async () => {
  const ed = editor(docOf(p("As  here")), NATURE);
  await ed.go(ed.after("As "));
  await ed.type("Fig. 2a, b");
  assert.equal(ed.text(), "As [m2 a], b here");
  await ed.go(ed.after("here"));
  assert.match(ed.text(), /^As \[m2 a, ?b\] here$/);
  // (a word made of it instead: ordinary text)
  await ed.go(ed.after("As ￼"));
  await ed.type(", bark");
  assert.match(ed.text(), /^As \[m2 a, ?b\], bark here$/);
});

test("the figure's own panels decide, in either case, and a reference keeps letters it had", () => {
  const known = new Set(["a", "b", "c"]);
  const read = (s, opts = {}) => { const r = findRefs(s, { letters: () => known, ...opts })[0]; return s.slice(r.start, r.end); };
  assert.equal(read("Fig. 1a, b, c, d and e"), "Fig. 1a, b, c");
  assert.equal(read("Fig. 1a, d"), "Fig. 1a");
  assert.equal(read("Fig. 1A and B"), "Fig. 1A and B");
  assert.equal(read("Fig. 1, B and C"), "Fig. 1, B and C");
  assert.equal(read("Fig. 1a to s"), "Fig. 1a");
  assert.equal(read("Fig. 1d"), "Fig. 1d", "closed up to its number: a panel (Check says the figure lacks it)");
  assert.equal(read("Fig. 1a, P < 0.05", { letters: null }), "Fig. 1a");
  // (Science's "1, B and K" where Figure 1 has no k: still the reference's, for Check to name, opened or edited)
  const doc = docOf(p("As ", ref("fig-m1", ", B and K"), " here."));
  assert.equal(absorbDoc(doc), doc);
  const written = pandocToDoc(docToPandoc(doc, {})).doc;
  assert.equal(shape(absorbDoc(written).child(1)), "As [m1 , B and K] here.");
  const st = EditorState.create({ schema, doc });
  const at = doc.child(0).nodeSize + 1 + 3;
  assert.equal(shape(absorbChanged(st.tr.insertText("!", at + 2)).doc.child(1)), "As [m1 , B and K] !here.");
});

test("the cursor stays where the typing is, between other references in the paragraph, in every journal's way", async () => {
  for (const j of [HOUSE, NATURE, CELL]) {
    const ed = editor(docOf(p("One (", ref("fig-m1", "a"), ") two (", ref("fig-m2", "b"), ") three (", ref("fig-e4", "c"), ").")), j);
    await ed.go(ed.after("two (￼"));
    for (const ch of ", see also Fig. 1b, and Extended Data Fig. 2a; more") {
      await ed.type(ch);
      assert.match(ed.around()[1], /^\) th/, `after “${ch}”: ${ed.text()} at ${ed.around()}`);
    }
    // And a reference finished by leaving it: the cursor where it was put
    await ed.go(ed.after("One (￼"));
    await ed.type("; Fig. 3");
    await ed.go(ed.after("two"));
    assert.deepEqual(ed.around(), [" two", " (￼;".slice(0, 2) + ed.around()[1].slice(2)]);
    assert.match(ed.text(), /; \[m3\]\) two/);
  }
});

test("a whole paragraph's references rewritten at once (a journal switch, the link pass): the cursor stays between them", () => {
  const doc = docOf(p("One (Fig. 1a) two (", ref("fig-m2", "b"), ") three (Fig. 2c)."));
  for (const run of [(st) => linkPass(st, contextFor(doc, NATURE)), (st) => convert(st, contextFor(doc, CELL))]) {
    let st = EditorState.create({ schema, doc });
    const at = doc.child(0).nodeSize + 1 + "One (Fig. 1a) tw".length;
    st = st.apply(st.tr.setSelection(TextSelection.create(doc, at)));
    const tr = absorbChanged(run(st).tr);
    assert.equal(tr.selection.$from.parent.textBetween(0, tr.selection.$from.parentOffset, "", "￼"), "One (￼) tw");
  }
});

test("Backspace takes off one character and the reference stays linked: Extended Data Fig. 4c → 4 → 5", async () => {
  const ed = editor(docOf(p("As (", ref("fig-m1", "a"), "; ", ref("fig-e4", "c"), ") and (", ref("fig-m2", "b"), ").")));
  await ed.go(ed.after("; ￼"));
  await ed.backspace();
  assert.equal(ed.text(), "As ([m1 a]; [e4]) and ([m2 b]).");
  await ed.backspace();
  assert.equal(ed.text(), "As ([m1 a]; Extended Data Fig. ) and ([m2 b]).");
  assert.ok(refEditKey.getState(ed.state).edit);
  assert.deepEqual(ed.around(), ["ig. ", ") an"]);
  await ed.type("5");
  await ed.go(ed.after("and"));
  assert.equal(ed.text(), "As ([m1 a]; [e5]) and ([m2 b]).");
  assert.equal(refEditKey.getState(ed.state).edit, null);
  assert.equal(xrefLabel("fig-e5", computeNumbers(ed.state.doc)), "Extended Data Fig. 5");
  assert.deepEqual(ed.said, []);
  // With its panel typed too; and a two-digit number cut to one
  await ed.go(ed.after("; ￼"));
  await ed.backspace();
  await ed.type("3b, d");
  await ed.go(ed.after("and"));
  assert.match(ed.text(), /; \[e3 b, ?d\]\) and/);
  assert.deepEqual(ed.said, []);
});

test("a number with no such figure is said and marked, never linked to another; corrected, it links; Escape and ⌘Z put the reference back", async () => {
  const ed = editor(docOf(p("As (", ref("fig-e1"), ") here.")));
  const edit = async (typed) => { await ed.go(ed.after("(￼")); await ed.backspace(); await ed.type(typed); };
  await edit("12");
  await ed.go(ed.after("here"));
  assert.equal(ed.text(), "As (Extended Data Fig. 12) here.");
  assert.equal(refEditKey.getState(ed.state).bad.length, 1);
  assert.match(ed.said.join(), /^There’s no Extended Data Fig\. 12 in this document/);
  // The 2 taken off again: Extended Data Fig. 1, linked when the cursor leaves
  await ed.go(ed.after("Fig. 12"));
  await ed.backspace();
  await ed.go(ed.after("here"));
  assert.equal(ed.text(), "As ([e1]) here.");
  assert.equal(refEditKey.getState(ed.state).bad.length, 0);
  // Left without a number: marked too
  await edit("");
  await ed.go(ed.after("here"));
  assert.match(ed.said[1], /has no number/);
  undo(ed.state, ed.dispatch);
  assert.equal(ed.text(), "As ([e1]) here.");
  // Escape, half-way
  await edit("4");
  const plugin = ed.state.plugins.find((x) => x.key === refEditKey.key);
  assert.equal(plugin.props.handleKeyDown.call(plugin, ed, { key: "Escape" }), true);
  assert.equal(ed.text(), "As ([e1]) here.");
});

test("with Track Changes on: the old reference struck out, the new one in its place, linked", async () => {
  const ed = editor(docOf(p("As (", ref("fig-e4"), ") here.")), HOUSE, { tracked: true });
  await ed.go(ed.after("(￼"));
  await ed.backspace();
  assert.ok(refEditKey.getState(ed.state).edit, ed.text());
  await ed.type("5");
  await ed.go(ed.after("here"));
  const refs = [];
  ed.block().forEach((c) => { if (c.type === N.xref) refs.push([c.attrs.target, c.marks.map((m) => m.type.name).join()]); });
  assert.deepEqual(refs, [["fig-e4", "deletion"], ["fig-e5", "insertion"]], ed.text());
  assert.deepEqual(ed.said, []);
  // Its letters one at a time too, the cursor after what's left
  const two = editor(docOf(p("As (", ref("fig-e4", "a,b"), ") here.")), HOUSE, { tracked: true });
  await two.go(two.after("(￼"));
  await two.backspace();
  assert.equal(two.around()[1], ") he", two.text());
  await two.type("c");
  assert.match(two.text(), /^As \(\[e4 a,b\]\[e4\]a,c\) here\.$/);
});

test("a later number in a list is edited the same way, Extended Data's too; with the typing part switched off as well", async () => {
  for (const figrefs of [true, false]) {
    const ed = editor(docOf(p("As (", ref("fig-e1", "", "plural"), " and ", ref("fig-e3", "", "number"), ") and ", ref("fig-m1", "", "plural"), " and ", ref("fig-m2", "", "number"), " here.")), HOUSE, { figrefs });
    await ed.go(ed.after("and ￼"));
    await ed.backspace();
    await ed.type("4");
    await ed.go(ed.after("here"));
    assert.equal(ed.text(), "As ([e1 plural] and [e4 number]) and [m1 plural] and [m2 number] here.");
    await ed.go(ed.after("and ￼ here") - " here".length);
    await ed.backspace();
    await ed.type("3");
    await ed.go(ed.after("As"));
    assert.equal(ed.text(), "As ([e1 plural] and [e4 number]) and [m1 plural] and [m3 number] here.");
    await ed.go(ed.after("and ￼"));
    await ed.backspace();
    await ed.type("8");
    await ed.go(ed.after("As"));
    assert.equal(ed.text().slice(0, 25), "As ([e1 plural] and 8) an");
    assert.match(ed.said.join(), /There’s no Extended Data Fig\. 8/);
  }
});

test("Remove Link: plain text that nothing links again, saved so; Link to Its Figure links it again", () => {
  const doc = docOf(p("As (", ref("fig-e4", "c"), ") and Fig. 1a."));
  let st = EditorState.create({ schema, doc });
  editor(doc);   // (the labels)
  st = st.apply(absorbChanged(unlinkRef(st, doc.child(0).nodeSize + 1 + 4)));
  assert.equal(shape(st.doc.child(1)), "As (Extended Data Fig. 4c) and Fig. 1a.");
  const passed = (d) => { const s = EditorState.create({ schema, doc: d }); const r = linkPass(s, contextFor(d, HOUSE)); return r ? absorbChanged(r.tr).doc : d; };
  assert.equal(shape(passed(st.doc).child(1)), "As (Extended Data Fig. 4c) and [m1 a].");
  const back = pandocToDoc(docToPandoc(st.doc, {})).doc;
  assert.equal(shape(passed(back).child(1)), "As (Extended Data Fig. 4c) and [m1 a].");
  const at = st.doc.child(0).nodeSize + 1 + 8;
  const range = plainRefAt(st.doc, at);
  const res = relinkRef(st, range, (d) => contextFor(d, HOUSE));
  assert.equal(res.linked, true);
  assert.equal(shape(absorbChanged(res.tr).doc.child(1)), "As ([e4 c]) and Fig. 1a.");
});

const LEG = { sep: ".", title: { bold: true, line: true }, panels: { open: "(", close: ")", bold: "letter", italic: false, case: "lower" }, scale: 0.9 };
const NATLEG = { sep: " |", title: { bold: true, line: false }, panels: { open: "", close: ",", bold: "letter", italic: false, case: "lower" }, scale: 0.8 };
const legendDoc = (...parts) => N.doc.create(null, [N.title.create(null, t("T")), p("x"), N.figure.create({ id: "fig-l", asset: "a.pdf", width: 80, height: 40 }, N.figcaption.create(null, parts.map((x) => (typeof x === "string" ? t(x) : x))))]);
const boldRuns = (cap) => { const out = []; cap.forEach((c) => { if (c.isText && M.strong.isInSet(c.marks)) out.push(c.text); }); return out; };

test("words typed after a panel letter in a legend already written aren't bold, typed or live labels, its bold space or not", async () => {
  const label = (letters) => N.panel_label.create({ letters });
  const cases = [
    [LEG, ["Growth. ", t("(a)", "strong"), t(" ", "strong"), "Height. ", t("(b)", "strong"), t(" ", "strong"), "Width."], 0],
    [LEG, ["Growth. ", label("a"), t(" ", "strong"), "Height. ", label("b"), t(" ", "strong"), "Width."], 0],
    [NATLEG, ["Growth. ", t("a", "strong"), ", Height. ", t("b", "strong"), ", Width."], 0],
  ];
  for (const [spec, parts] of cases) {
    const doc = legendDoc(...parts);
    const figAt = doc.child(0).nodeSize + doc.child(1).nodeSize, cap0 = doc.child(2).firstChild;
    const before = boldRuns(cap0);
    const s = cap0.textBetween(0, cap0.content.size, "", "￼");
    // (everywhere from just before the first label to where its words start, and before the second)
    const first = s.search(/￼|\(a\)|a,/), words = s.indexOf("Height"), second = s.indexOf("Width");
    for (const off of [first + (s[first] === "￼" ? 1 : s[first] === "(" ? 3 : 2), words, second]) {
      const ed = editor(doc, HOUSE, { legends: spec });
      await ed.go(figAt + 2 + off);
      await ed.type(" new words, a tree ");
      const cap = ed.state.doc.child(2).firstChild;
      assert.ok(cap.textContent.includes("new words, a tree"));
      assert.ok(!/new|words|tree/.test(boldRuns(cap).join("|")), `at ${off} of “${s}”: ${JSON.stringify(boldRuns(cap))}`);
      assert.equal(legendParts(cap).tokens.length, 2, cap.textContent);
      assert.equal(cap.textContent.slice(0, legendTitleEnd(cap)), "Growth.");
      assert.ok(boldRuns(cap).length >= before.length);
    }
  }
});

test("“a, a new…” and “a, b cells” written after a label keep label a, not a title in bold or a second label; a new label still gets its bold", async () => {
  const tokens = (...parts) => { const cap = legendDoc(...parts).child(2).firstChild; const x = legendParts(cap); return [x.tokens.map((k) => x.s.slice(k.start, k.end)), x.s.slice(0, legendTitleEnd(cap))]; };
  assert.deepEqual(tokens("Growth. ", t("a", "strong"), ", a new Height. ", t("b", "strong"), ", Width."), [["a,", "b,"], "Growth."]);
  assert.deepEqual(tokens("Growth. ", t("a", "strong"), ", b cells. ", t("b", "strong"), ", Width."), [["a,", "b,"], "Growth."]);
  assert.deepEqual(tokens(t("a", "strong"), ", a new Height."), [["a,"], ""]);
  assert.deepEqual(tokens("Growth. ", t("a", "strong"), ", ", t("b", "strong"), ", Height."), [["a, b,"], "Growth."]);
  // First-time typing: a and b bold, the words not
  const ed = editor(legendDoc("x"), HOUSE, { legends: NATLEG });
  const start = ed.state.doc.child(0).nodeSize + ed.state.doc.child(1).nodeSize + 2;
  ed.dispatch(ed.state.tr.delete(start, start + 1));
  await ed.go(start);
  await ed.type("Growth. a, Height. b, b cells. c, Leaf.");
  const cap = () => ed.state.doc.child(2).firstChild;
  assert.deepEqual(boldRuns(cap()), ["a", "b", "c"]);
  // A letter added inside a label later: bold as the others, the cursor after it
  await ed.go(start + "Growth. a, Height. b, b cells. c".length);
  await ed.type("–d");
  assert.deepEqual(boldRuns(cap()), ["a", "b", "c", "d"]);
  assert.equal(ed.state.selection.from, start + "Growth. a, Height. b, b cells. c–d".length);
});

test("bold you mean stays bold: ⌘B then typing, words added to bold words, bold in parentheses", async () => {
  const doc = legendDoc("Growth. ", t("a", "strong"), ", Height ", t("very tall", "strong"), " trees.");
  const at = (s) => doc.child(0).nodeSize + doc.child(1).nodeSize + 2 + "Growth. a, Height very tall trees.".indexOf(s) + s.length;
  let ed = editor(doc, HOUSE, { legends: NATLEG });
  await ed.go(at("very"));
  await ed.type("y");
  await ed.go(at("very tall") + 1);
  await ed.type("er");
  assert.deepEqual(boldRuns(ed.state.doc.child(2).firstChild), ["a", "veryy taller"]);
  ed = editor(doc, HOUSE, { legends: NATLEG });
  await ed.go(at("a, "));
  ed.dispatch(ed.state.tr.setStoredMarks([M.strong.create()]));
  await ed.type("All mice");
  assert.deepEqual(boldRuns(ed.state.doc.child(2).firstChild), ["a", "All mice", "very tall"]);
  // After a reference whose comma and space a template left bold: regular
  ed = editor(docOf(p("As (", ref("fig-m1", "a"), t(", ", "strong"), "Methods).")));
  await ed.go(ed.after(", "));
  await ed.type("see ");
  assert.equal(boldIn(ed.block()), ", ");
  // Backspace over a letter: the comma it leaves isn't bold
  ed = editor(docOf(p("As (", N.xref.create({ target: "fig-m2", panels: "b,c", panelBold: true }), ").")));
  await ed.go(ed.after("(￼"));
  await ed.backspace();
  await ed.type(" see");
  assert.equal(ed.text(), "As ([m2 b], see).");
  assert.equal(boldIn(ed.block()), "");
  assert.equal(blockText(ed.block()).length, ed.block().content.size);
});
