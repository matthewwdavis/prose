// Defined terms (plan 2 Dec, B2), as LaTeX's \newcommand: a use shows its definition's text,
// formatting included, follows it when it changes, and prints as that text (terms.js, termnode.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { Slice, Fragment } from "prosemirror-model";
import { history, undo } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { docToPandoc, pandocToDoc, stringify } from "../src/pandoc.js";
import {
  cleanRuns, definitionMap, nameProblem, runsFromNodes, termNode, termUses, useCounts, syncTerms, renameUses, unlinkUses,
  undefinedUses, selectionRuns, suggestName, sameTextRanges, makeUses, termsPlugin, saveToList, runsText,
} from "../src/terms.js";

const N = schema.nodes, M = schema.marks;
const t = (s, marks = []) => schema.text(s, marks);
const EM = M.em.create();
const ECOLI = { name: "ecoli", runs: [{ text: "Escherichia", marks: ["em"] }, { text: " K-12" }] };
const docOf = (...paras) => N.doc.create(null, [N.title.create(null, t("T")), ...paras.map((c) => N.paragraph.create(null, c))]);
const stateOf = (doc, plugins = []) => EditorState.create({ schema, doc, plugins });

test("Definitions: letters-only names, runs tidied (formatting in order, neighbours joined, ends trimmed), symbol codes and names taken refused", () => {
  assert.deepEqual(cleanRuns([{ text: " Esche", marks: ["em"] }, { text: "richia", marks: ["em"] }, { text: "" }, { text: " K-12 ", marks: ["strong", "bogus"] }]),
    [{ text: "Escherichia", marks: ["em"] }, { text: " K-12", marks: ["strong"] }]);
  const defs = definitionMap([ECOLI, { name: "bad name", runs: [{ text: "x" }] }, { name: "empty", runs: [] }]);
  assert.deepEqual([...defs.keys()], ["ecoli"]);
  assert.match(nameProblem("ecoli1"), /letters only/);
  // (the hint's example is a neutral one, also the name box's placeholder: termspane.js)
  assert.match(nameProblem(""), /such as ecoli: you then type \\ecoli for it/);
  assert.match(nameProblem("mu", { code: (n) => n === "mu" }), /symbol code/);
  assert.match(nameProblem("ecoli", { taken: (n) => n === "ecoli" }), /already/);
  assert.equal(nameProblem("Atha"), null);
});

test("A use shows its text (word counts and Find read it), and every use follows the definition when it changes", () => {
  const doc = docOf([t("Leaves of "), termNode(ECOLI), t(" and "), termNode(ECOLI), t(".")]);
  assert.equal(doc.lastChild.textContent, "Leaves of Escherichia K-12 and Escherichia K-12.");
  const state = stateOf(doc);
  assert.equal(syncTerms(state, definitionMap([ECOLI])), null);
  const changed = definitionMap([{ name: "ecoli", runs: [{ text: "Escherichia coli", marks: ["em"] }, { text: " ‘K-12’" }] }]);
  const next = state.apply(syncTerms(state, changed));
  assert.equal(next.doc.lastChild.textContent, "Leaves of Escherichia coli ‘K-12’ and Escherichia coli ‘K-12’.");
  assert.deepEqual(termUses(next.doc).map((u) => u.node.attrs.runs[0]), [{ text: "Escherichia coli", marks: ["em"] }, { text: "Escherichia coli", marks: ["em"] }]);
  assert.equal(useCounts(next.doc).get("ecoli"), 2);
});

test("Renamed, its uses take the new name; made ordinary text, a use keeps the definition's formatting", () => {
  const state = stateOf(docOf([t("A "), termNode(ECOLI), t(".")]));
  const renamed = state.apply(renameUses(state, "ecoli", "almond"));
  assert.equal(termUses(renamed.doc)[0].name, "almond");
  const plain = state.apply(unlinkUses(state, "ecoli"));
  const para = plain.doc.lastChild;
  assert.equal(para.textContent, "A Escherichia K-12.");
  assert.ok(para.child(1).marks.some((m) => m.type === M.em) && para.child(1).text === "Escherichia");
  assert.equal(termUses(plain.doc).length, 0);
});

test("From the selection: its formatted text, a name to start from, and the other places it's typed (whole words only) made uses", () => {
  const doc = docOf([t("In "), t("Escherichia", [EM]), t(" K-12 trees.")], [t("More Escherichia K-12, not Escherichia K-120 nor xEscherichia K-12.")]);
  let state = stateOf(doc);
  const from = 4 + "In ".length, to = from + "Escherichia K-12".length;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
  const runs = selectionRuns(state);
  assert.deepEqual(runs, [{ text: "Escherichia", marks: ["em"] }, { text: " K-12", marks: [] }]);
  assert.equal(suggestName(runsText(runs)), "escherichia");
  assert.equal(suggestName("single nucleotide polymorphism"), "snp");
  assert.equal(suggestName("K-12", (n) => n === "k"), "ka");
  const def = { name: "ecoli", runs };
  const others = sameTextRanges(state.doc, runsText(runs), { from, to });
  assert.equal(others.length, 1);
  const tr = makeUses(state, [{ from, to }, ...others], def);
  const done = state.apply(tr);
  assert.equal(termUses(done.doc).length, 2);
  assert.equal(done.doc.child(2).textContent, "More Escherichia K-12, not Escherichia K-120 nor xEscherichia K-12.");
});

test("Exports print the text, formatted; saved and read back, a use is the same use", () => {
  const doc = docOf([t("Leaves of "), termNode(ECOLI), t(".")]);
  const pd = docToPandoc(doc, {}, { leaveOut: true });
  const para = pd.blocks.find((b) => b.t === "Para");
  const span = para.c.find((x) => x.t === "Span");
  assert.deepEqual(span.c[0], ["", ["prose-term"], [["name", "ecoli"]]]);
  assert.equal(span.c[1][0].t, "Emph");
  assert.equal(stringify(para.c), "Leaves of Escherichia K-12.");
  const back = pandocToDoc(docToPandoc(doc)).doc;
  const use = termUses(back)[0];
  assert.equal(use.name, "ecoli");
  assert.deepEqual(use.node.attrs.runs, cleanRuns(ECOLI.runs));
});

test("A use pasted in (or brought back by Undo) shows this document's definition at once; one this document doesn't have gives it its term", () => {
  let defs = definitionMap([{ name: "ecoli", runs: [{ text: "Escherichia coli K-12" }] }]);
  const got = [];
  let state = stateOf(docOf([t("Hi ")]), [termsPlugin({ definitions: () => defs, unknown: (d) => got.push(...d) }), history()]);
  const end = state.doc.content.size - 1;
  const pasted = new Slice(Fragment.from([termNode(ECOLI), termNode({ name: "atha", runs: [{ text: "Arabidopsis", marks: ["em"] }] })]), 0, 0);
  state = state.apply(state.tr.replace(end, end, pasted));
  const uses = termUses(state.doc);
  assert.deepEqual(uses[0].node.attrs.runs, [{ text: "Escherichia coli K-12", marks: [] }]);
  assert.deepEqual(undefinedUses(state.doc, defs), [{ name: "atha", runs: [{ text: "Arabidopsis", marks: ["em"] }] }]);
  // (the view's update hands the unknown ones over)
  const plugin = state.plugins[0];
  plugin.spec.view().update({ state });
  assert.deepEqual(got.map((d) => d.name), ["atha"]);
  // Undo, then the definition changes and Redo-like re-insertion: still the definition's text
  defs = definitionMap([{ name: "ecoli", runs: [{ text: "K-12", marks: ["strong"] }] }]);
  undo(state, (tr) => { state = state.apply(tr); });
  assert.equal(termUses(state.doc).length, 0);
  state = state.apply(state.tr.replace(state.doc.content.size - 1, state.doc.content.size - 1, new Slice(Fragment.from(termNode(ECOLI)), 0, 0)));
  assert.deepEqual(termUses(state.doc)[0].node.attrs.runs, [{ text: "K-12", marks: ["strong"] }]);
});

test("My Terms: saved by name (one of the same name replaced), in order", () => {
  const list = saveToList([{ name: "zz", runs: [{ text: "Z" }] }, { name: "ecoli", runs: [{ text: "old" }] }], ECOLI);
  assert.deepEqual(list.map((d) => d.name), ["ecoli", "zz"]);
  assert.equal(runsText(list[0].runs), "Escherichia K-12");
});

test("A use's look: its text formatted inside, its name kept for copying and pasting within prose", () => {
  const spec = N.term.spec.toDOM(termNode(ECOLI));
  assert.equal(spec[0], "span");
  assert.equal(spec[1].class, "term");
  assert.equal(spec[1]["data-name"], "ecoli");
  assert.deepEqual(JSON.parse(spec[1]["data-runs"]), cleanRuns(ECOLI.runs));
  assert.deepEqual(spec[2], ["em", "Escherichia"]);
  assert.equal(spec[3], " K-12");
  assert.deepEqual(runsFromNodes(Fragment.from([t("a "), termNode(ECOLI, [M.strong.create()])])),
    [{ text: "a ", marks: [] }, { text: "Escherichia", marks: ["em"] }, { text: " K-12", marks: [] }]);
});

test("Grammar and spelling read a use as its text; a paper made a dissertation's chapter has the text, formatted, not the use", async () => {
  const { blockText } = await import("../src/grammarcore.js");
  const { chapterBlocks } = await import("../src/chapters.js");
  const doc = docOf([t("Leaves of "), termNode(ECOLI), t(" grew.")]);
  const read = blockText(doc.lastChild, 0);
  assert.equal(read.text, "Leaves of Escherichia K-12 grew.");
  assert.equal(read.stand.filter(Boolean).length, "Escherichia K-12".length);
  const blocks = chapterBlocks(docToPandoc(doc), { key: "p1" });
  const para = blocks.find((b) => b.type === N.paragraph);
  assert.equal(para.textContent, "Leaves of Escherichia K-12 grew.");
  assert.equal(termUses(N.doc.create(null, [N.title.create(null, t("T")), ...blocks])).length, 0);
  let em = "";
  para.forEach((c) => { if (c.isText && c.marks.some((m) => m.type === M.em)) em += c.text; });
  assert.equal(em, "Escherichia");
});
