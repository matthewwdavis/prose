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
const UCB = { name: "ucb", runs: [{ text: "Prunus", marks: ["em"] }, { text: " UCB-1" }] };
const docOf = (...paras) => N.doc.create(null, [N.title.create(null, t("T")), ...paras.map((c) => N.paragraph.create(null, c))]);
const stateOf = (doc, plugins = []) => EditorState.create({ schema, doc, plugins });

test("Definitions: letters-only names, runs tidied (formatting in order, neighbours joined, ends trimmed), symbol codes and names taken refused", () => {
  assert.deepEqual(cleanRuns([{ text: " Pru", marks: ["em"] }, { text: "nus", marks: ["em"] }, { text: "" }, { text: " UCB-1 ", marks: ["strong", "bogus"] }]),
    [{ text: "Prunus", marks: ["em"] }, { text: " UCB-1", marks: ["strong"] }]);
  const defs = definitionMap([UCB, { name: "bad name", runs: [{ text: "x" }] }, { name: "empty", runs: [] }]);
  assert.deepEqual([...defs.keys()], ["ucb"]);
  assert.match(nameProblem("ucb1"), /letters only/);
  assert.match(nameProblem("mu", { code: (n) => n === "mu" }), /symbol code/);
  assert.match(nameProblem("ucb", { taken: (n) => n === "ucb" }), /already/);
  assert.equal(nameProblem("Atha"), null);
});

test("A use shows its text (word counts and Find read it), and every use follows the definition when it changes", () => {
  const doc = docOf([t("Leaves of "), termNode(UCB), t(" and "), termNode(UCB), t(".")]);
  assert.equal(doc.lastChild.textContent, "Leaves of Prunus UCB-1 and Prunus UCB-1.");
  const state = stateOf(doc);
  assert.equal(syncTerms(state, definitionMap([UCB])), null);
  const changed = definitionMap([{ name: "ucb", runs: [{ text: "Prunus dulcis", marks: ["em"] }, { text: " ‘UCB-1’" }] }]);
  const next = state.apply(syncTerms(state, changed));
  assert.equal(next.doc.lastChild.textContent, "Leaves of Prunus dulcis ‘UCB-1’ and Prunus dulcis ‘UCB-1’.");
  assert.deepEqual(termUses(next.doc).map((u) => u.node.attrs.runs[0]), [{ text: "Prunus dulcis", marks: ["em"] }, { text: "Prunus dulcis", marks: ["em"] }]);
  assert.equal(useCounts(next.doc).get("ucb"), 2);
});

test("Renamed, its uses take the new name; made ordinary text, a use keeps the definition's formatting", () => {
  const state = stateOf(docOf([t("A "), termNode(UCB), t(".")]));
  const renamed = state.apply(renameUses(state, "ucb", "almond"));
  assert.equal(termUses(renamed.doc)[0].name, "almond");
  const plain = state.apply(unlinkUses(state, "ucb"));
  const para = plain.doc.lastChild;
  assert.equal(para.textContent, "A Prunus UCB-1.");
  assert.ok(para.child(1).marks.some((m) => m.type === M.em) && para.child(1).text === "Prunus");
  assert.equal(termUses(plain.doc).length, 0);
});

test("From the selection: its formatted text, a name to start from, and the other places it's typed (whole words only) made uses", () => {
  const doc = docOf([t("In "), t("Prunus", [EM]), t(" UCB-1 trees.")], [t("More Prunus UCB-1, not Prunus UCB-10 nor xPrunus UCB-1.")]);
  let state = stateOf(doc);
  const from = 4 + "In ".length, to = from + "Prunus UCB-1".length;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
  const runs = selectionRuns(state);
  assert.deepEqual(runs, [{ text: "Prunus", marks: ["em"] }, { text: " UCB-1", marks: [] }]);
  assert.equal(suggestName(runsText(runs)), "prunus");
  assert.equal(suggestName("single nucleotide polymorphism"), "snp");
  assert.equal(suggestName("UCB-1", (n) => n === "ucb"), "ucba");
  const def = { name: "ucb", runs };
  const others = sameTextRanges(state.doc, runsText(runs), { from, to });
  assert.equal(others.length, 1);
  const tr = makeUses(state, [{ from, to }, ...others], def);
  const done = state.apply(tr);
  assert.equal(termUses(done.doc).length, 2);
  assert.equal(done.doc.child(2).textContent, "More Prunus UCB-1, not Prunus UCB-10 nor xPrunus UCB-1.");
});

test("Exports print the text, formatted; saved and read back, a use is the same use", () => {
  const doc = docOf([t("Leaves of "), termNode(UCB), t(".")]);
  const pd = docToPandoc(doc, {}, { leaveOut: true });
  const para = pd.blocks.find((b) => b.t === "Para");
  const span = para.c.find((x) => x.t === "Span");
  assert.deepEqual(span.c[0], ["", ["prose-term"], [["name", "ucb"]]]);
  assert.equal(span.c[1][0].t, "Emph");
  assert.equal(stringify(para.c), "Leaves of Prunus UCB-1.");
  const back = pandocToDoc(docToPandoc(doc)).doc;
  const use = termUses(back)[0];
  assert.equal(use.name, "ucb");
  assert.deepEqual(use.node.attrs.runs, cleanRuns(UCB.runs));
});

test("A use pasted in (or brought back by Undo) shows this document's definition at once; one this document doesn't have gives it its term", () => {
  let defs = definitionMap([{ name: "ucb", runs: [{ text: "Prunus dulcis UCB-1" }] }]);
  const got = [];
  let state = stateOf(docOf([t("Hi ")]), [termsPlugin({ definitions: () => defs, unknown: (d) => got.push(...d) }), history()]);
  const end = state.doc.content.size - 1;
  const pasted = new Slice(Fragment.from([termNode(UCB), termNode({ name: "atha", runs: [{ text: "Arabidopsis", marks: ["em"] }] })]), 0, 0);
  state = state.apply(state.tr.replace(end, end, pasted));
  const uses = termUses(state.doc);
  assert.deepEqual(uses[0].node.attrs.runs, [{ text: "Prunus dulcis UCB-1", marks: [] }]);
  assert.deepEqual(undefinedUses(state.doc, defs), [{ name: "atha", runs: [{ text: "Arabidopsis", marks: ["em"] }] }]);
  // (the view's update hands the unknown ones over)
  const plugin = state.plugins[0];
  plugin.spec.view().update({ state });
  assert.deepEqual(got.map((d) => d.name), ["atha"]);
  // Undo, then the definition changes and Redo-like re-insertion: still the definition's text
  defs = definitionMap([{ name: "ucb", runs: [{ text: "UCB-1", marks: ["strong"] }] }]);
  undo(state, (tr) => { state = state.apply(tr); });
  assert.equal(termUses(state.doc).length, 0);
  state = state.apply(state.tr.replace(state.doc.content.size - 1, state.doc.content.size - 1, new Slice(Fragment.from(termNode(UCB)), 0, 0)));
  assert.deepEqual(termUses(state.doc)[0].node.attrs.runs, [{ text: "UCB-1", marks: ["strong"] }]);
});

test("My Terms: saved by name (one of the same name replaced), in order", () => {
  const list = saveToList([{ name: "zz", runs: [{ text: "Z" }] }, { name: "ucb", runs: [{ text: "old" }] }], UCB);
  assert.deepEqual(list.map((d) => d.name), ["ucb", "zz"]);
  assert.equal(runsText(list[0].runs), "Prunus UCB-1");
});

test("A use's look: its text formatted inside, its name kept for copying and pasting within prose", () => {
  const spec = N.term.spec.toDOM(termNode(UCB));
  assert.equal(spec[0], "span");
  assert.equal(spec[1].class, "term");
  assert.equal(spec[1]["data-name"], "ucb");
  assert.deepEqual(JSON.parse(spec[1]["data-runs"]), cleanRuns(UCB.runs));
  assert.deepEqual(spec[2], ["em", "Prunus"]);
  assert.equal(spec[3], " UCB-1");
  assert.deepEqual(runsFromNodes(Fragment.from([t("a "), termNode(UCB, [M.strong.create()])])),
    [{ text: "a ", marks: [] }, { text: "Prunus", marks: ["em"] }, { text: " UCB-1", marks: [] }]);
});

test("Grammar and spelling read a use as its text; a paper made a dissertation's chapter has the text, formatted, not the use", async () => {
  const { blockText } = await import("../src/grammarcore.js");
  const { chapterBlocks } = await import("../src/chapters.js");
  const doc = docOf([t("Leaves of "), termNode(UCB), t(" grew.")]);
  const read = blockText(doc.lastChild, 0);
  assert.equal(read.text, "Leaves of Prunus UCB-1 grew.");
  assert.equal(read.stand.filter(Boolean).length, "Prunus UCB-1".length);
  const blocks = chapterBlocks(docToPandoc(doc), { key: "p1" });
  const para = blocks.find((b) => b.type === N.paragraph);
  assert.equal(para.textContent, "Leaves of Prunus UCB-1 grew.");
  assert.equal(termUses(N.doc.create(null, [N.title.create(null, t("T")), ...blocks])).length, 0);
  let em = "";
  para.forEach((c) => { if (c.isText && c.marks.some((m) => m.type === M.em)) em += c.text; });
  assert.equal(em, "Prunus");
});
