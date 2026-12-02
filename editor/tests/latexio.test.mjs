// LaTeX in and out (latexio.js): what counts as LaTeX when pasted (never a stray backslash or %), the
// paste in two changes (⌘Z straight after gives back the text), ids kept apart from the document's,
// Copy as LaTeX's selection as a document of its own, and the plain words of the report after File ▸
// Open. The conversions themselves are Python's (tests/test_latexio.py); the fixture is one of them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection, NodeSelection } from "prosemirror-state";
import { history, undo } from "prosemirror-history";
import { Fragment } from "prosemirror-model";
import { schema } from "../src/schema.js";
import { docToPandoc } from "../src/pandoc.js";

// (rpc.js reads the page's address as it loads)
globalThis.location ||= { pathname: "/ui/index.html", search: "" };
const { isLatexPath, tookLine, leftOutLines, selectionDoc, selectionPandoc } = await import("../src/latexio.js");

const N = schema.nodes;
const t = (s, marks = []) => schema.text(s, marks);
const p = (...kids) => N.paragraph.create(null, kids.map((k) => (typeof k === "string" ? t(k) : k)));

test("A .tex or an Overleaf zip is opened as LaTeX by File ▸ Open; other files are not", () => {
  assert.equal(isLatexPath("/x/main.tex"), true);
  assert.equal(isLatexPath("/x/Project.zip"), true);
  assert.equal(isLatexPath("/x/paper.docx"), false);
  assert.equal(isLatexPath("/x/folder"), false);
});

test("Copy as LaTeX: the selection as a document of its own (words from a paragraph, a figure, the title)", () => {
  const fig = N.figure.create({ id: "fig-a", asset: "abc.pdf", width: 80, height: 40, original: "/x/main_figures.pdf" }, N.figcaption.create(null, t("Growth.")));
  const doc = N.doc.create(null, [N.title.create(null, t("Leaf shape")), p("Trees grow ", N.citation.create({ keys: ["smith2020"] }), " fast."), fig]);
  let state = EditorState.create({ schema, doc });
  assert.equal(selectionDoc(state), null);
  // (part of a paragraph)
  const at = 1 + "Leaf shape".length + 1 + 1;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, at, at + 12)));
  const d1 = selectionDoc(state);
  assert.equal(d1.childCount, 1);
  assert.equal(d1.firstChild.type, N.paragraph);
  assert.equal(d1.firstChild.childCount, 2);   // ("Trees grow " and the citation)
  // (the figure)
  let figAt = null;
  state.doc.forEach((n, off) => { if (n.type === N.figure) figAt = off; });
  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, figAt)));
  const d2 = selectionDoc(state);
  assert.equal(d2.firstChild.type, N.figure);
  // (the title too: in the metadata, as an export has it)
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, state.doc.content.size - 1)));
  const app = { view: { state }, pandocOpts: () => ({ numbers: { "fig-a": 1 }, supp: null }) };
  const pd = selectionPandoc(app);
  assert.equal(pd.meta.title.c[0].c, "Leaf");
  assert.equal(pd.meta["prose-numbers"].c["fig-a"].c[0].c, "1");   // (each item's number, for references to what isn't copied)
  assert.ok(pd.blocks.some((b) => b.t === "Figure"));
});

test("Copy as LaTeX leaves out what's left out", () => {
  const doc = N.doc.create(null, [p("Kept. ", t("Gone.", [schema.marks.leftout.create()]))]);
  let state = EditorState.create({ schema, doc });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, state.doc.content.size - 1)));
  const pd = selectionPandoc({ view: { state }, pandocOpts: () => ({ numbers: {}, supp: null }) });
  assert.equal(JSON.stringify(pd).includes("Gone"), false);
  assert.ok(JSON.stringify(docToPandoc(doc)).includes("Gone"));
});

test("After opening: what came in in one sentence, what couldn't in plain words", () => {
  assert.equal(tookLine({ headings: 3, figures: 1, tables: 0, citations: 12, references: 40 }), "3 headings, 1 figure, 12 citations and 40 references");
  assert.equal(tookLine({}), "");
  const lines = leftOutLines({
    leftOut: [{ name: "todo", count: 2, example: "\\todo{fix}", where: "main.tex, line 4" }, { name: "tikzpicture", count: 1, example: "\\begin{tikzpicture}…", where: "main.tex, line 9" }],
    kept: ["gene"], missingFiles: ["sections/results.tex"], pictures: [{ file: "growth", why: "not in the project" }], subfigures: 1,
    missingBibs: ["refs.bib"], noReference: ["smith2020"], unknownRefs: ["fig:x"], thebibliography: true, bibs: [],
  });
  assert.match(lines[0], /<code>\\todo<\/code> \(2\): not taken in, e\.g\. <code>\\todo\{fix\}<\/code> \(main\.tex, line 4\)/);
  assert.match(lines[1], /^1 drawing \(<code>tikzpicture<\/code>\): draw it as a figure file and use Insert ▸ Picture/);
  assert.ok(lines.some((l) => /kept as their words/.test(l) && /\\gene/.test(l)));
  assert.ok(lines.some((l) => /sections\/results\.tex<\/code> isn't in the project/.test(l)));
  assert.ok(lines.some((l) => /Figure <code>growth<\/code>: the picture file isn't in the project/.test(l)));
  assert.ok(lines.some((l) => /1 figure with several pictures/.test(l)));
  assert.ok(lines.some((l) => /refs\.bib<\/code>, named for the references, isn't in the project/.test(l)));
  assert.ok(lines.some((l) => /typed out \(thebibliography\)/.test(l)));
  assert.ok(lines.some((l) => /1 citation key with no reference/.test(l)));
  assert.ok(lines.some((l) => /1 cross-reference to a label that isn't in the document \(<code>fig:x<\/code>\): it shows as \?\?/.test(l)));
  assert.deepEqual(leftOutLines({ took: { headings: 1 } }), []);
  // (escaped: what came from the file is never HTML)
  assert.match(leftOutLines({ missingFiles: ["<b>.tex"] })[0], /&lt;b&gt;/);
});
