// Species and gene names in italics: the built-in species and their short forms, a genus alone only
// when you've italicized it alone, genes only from your list; learned from your italics (not from
// emphasis) and your references' titles; as you type (Backspace puts it back) and from Check's Fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { makeLists, findNames, planItalics, applyItalics, learnFrom, italicsPlugin, undoItalics, SPECIES } from "../src/italics.js";
import { blockText } from "../src/housestyle.js";

const N = schema.nodes, M = schema.marks;
const t = (s, marks) => schema.text(s, marks);
const p = (...c) => N.paragraph.create(null, c.map((x) => (typeof x === "string" ? t(x) : x)));
const doc = (...blocks) => N.doc.create(null, [N.title.create(null, t("Leaf area")), ...blocks]);
const em = [M.em.create()];
const names = (para, lists) => { const { s, italic } = blockText(para); return findNames(s, italic, lists).map((f) => s.slice(f.start, f.end)); };

test("the built-in species, their short forms; genes from your list only; a genus alone only when learned alone", () => {
  assert.ok(SPECIES.length > 300 && SPECIES.includes("Helianthus annuus") && SPECIES.includes("Botrytis cinerea"));
  const lists = makeLists({ genes: ["BRC1"], learned: ["Betula"] });
  assert.deepEqual(names(p("In Arabidopsis thaliana and A. thaliana, BRC1 (not brc1) acts; Helianthus annuus and Betula trees; Arabidopsis alone."), lists),
    ["Arabidopsis thaliana", "A. thaliana", "BRC1", "Helianthus annuus", "Betula"]);
  assert.deepEqual(names(p("Already ", t("Escherichia coli", em), " and E. coli."), lists), ["E. coli"]);
  assert.deepEqual(names(p("Note that Data analysis of SFL-1 is done."), lists), [], "no false friends");
});

test("learned from your italics, not from emphasis, and from your references' titles", () => {
  const lists = makeLists();
  const d = doc(p("We grew ", t("Helianthus petiolaris", em), " (a known genus) and ", t("Foobaria lutea", em), " twice: ", t("Foobaria lutea", em), "."),
    p(t("Very important", em), " and ", t("Note that", em), "; ", t("Unknownia rara", em), " once; the genus ", t("Betula", em), " alone."));
  const refs = [{ id: "r1", title: "A genome of <i>Ostrya virginiana</i> and <i>BRC1</i> in <i>Data analysis</i>" }];
  assert.deepEqual(learnFrom(d, lists, refs), ["Betula", "Foobaria lutea", "Helianthus petiolaris", "Ostrya virginiana"]);
});

test("as you type: the name in italics once what follows it is typed; Backspace straight after puts it back", async () => {
  const lists = makeLists({ genes: ["TB1"] });
  let state = EditorState.create({ schema, doc: doc(p()), plugins: [history(), italicsPlugin({ on: () => true, lists: () => lists })] });
  const view = { get state() { return state; }, dispatch(tr) { state = state.apply(tr); } };
  const plugin = state.plugins.find((pl) => pl.props.handleTextInput);
  const type = async (text) => {
    for (const ch of text) {
      const { from, to } = state.selection;
      if (!plugin.props.handleTextInput(view, from, to, ch)) view.dispatch(state.tr.insertText(ch, from, to));
      await Promise.resolve();
    }
  };
  state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
  await type("Leaves of Arabidopsis thaliana ");
  const italicText = () => { let out = ""; state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type === M.em)) out += `[${n.text}]`; return true; }); return out; };
  assert.equal(italicText(), "[Arabidopsis thaliana]");
  assert.ok(undoItalics(state, view.dispatch.bind(view)));
  assert.equal(italicText(), "", "Backspace: as typed");
  assert.equal(state.doc.textContent.endsWith("Arabidopsis thaliana "), true);
  await type("and TB1, here.");
  assert.equal(italicText(), "[TB1]");
  // Check's Fix: the rest
  state = state.apply(state.tr.insertText(" In P. vera too.", state.doc.content.size - 1));
  const left = planItalics(state.doc, lists);
  assert.deepEqual(left.map((f) => f.text), ["Arabidopsis thaliana", "P. vera"]);
  state = state.apply(applyItalics(state, left));
  assert.equal(planItalics(state.doc, lists).length, 0);
  // Back at a name's end later: what's typed there is plain, as it is after a Latin phrase
  state = state.apply(state.tr.insertText(" Then TB1", state.doc.content.size - 1));
  state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
  await type(" x");
  view.dispatch(state.tr.delete(state.selection.from - 2, state.selection.from));
  await type(" and more");
  assert.match(italicText(), /\[TB1\]$/);
});
