// LaTeX in and out (latexio.js): what counts as LaTeX when pasted (never a stray backslash or %), the
// paste in two changes (⌘Z straight after gives back the text), ids kept apart from the document's,
// Copy as LaTeX's selection as a document of its own, and the plain words of the report after File ▸
// Open. The conversions themselves are Python's (tests/test_latexio.py); the fixture is one of them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EditorState, TextSelection, NodeSelection } from "prosemirror-state";
import { history, undo } from "prosemirror-history";
import { Fragment } from "prosemirror-model";
import { schema } from "../src/schema.js";
import { docToPandoc } from "../src/pandoc.js";
import { keyLabel } from "../src/keys.js";

// (rpc.js reads the page's address as it loads)
globalThis.location ||= { pathname: "/ui/index.html", search: "" };
const {
  looksLikeLatex, rawSlice, convertedSlice, uniqueIds, selectionDoc, selectionPandoc, pastedLatex, pasteLatex, tookLine, leftOutLines,
  pasteNote, isLatexPath, latexPasteSetting, latexPasteFromSettings,
} = await import("../src/latexio.js");

const N = schema.nodes;
const t = (s, marks = []) => schema.text(s, marks);
const p = (...kids) => N.paragraph.create(null, kids.map((k) => (typeof k === "string" ? t(k) : k)));
const FIXTURE = JSON.parse(readFileSync(new URL("./fixtures/latex-paste.json", import.meta.url), "utf8"));

test("Only text that is clearly LaTeX source counts: a section, a citation, an environment begun and ended, several commands", () => {
  for (const yes of [
    "\\section{Introduction}\nTrees grow.",
    "as shown \\citep{smith2020}",
    "\\citet[p.~3]{doe2019} found",
    "\\begin{table}\\begin{tabular}{lr}a & b\\end{tabular}\\end{table}",
    "\\begin{equation}E = mc^2\\end{equation}",
    "\\textit{Pistacia} and \\textbf{vera} in \\emph{orchards}",
    "\\begin{itemize}\n\\item One\n\\item Two\n\\end{itemize}",
    "\\documentclass{article}",
    "\\includegraphics[width=5cm]{fig1}",
  ]) assert.equal(looksLikeLatex(yes), true, yes);
  for (const no of [
    "C:\\Users\\matt\\Documents\\Bushy_Top",   // (a Windows path)
    "50% of the trees, 20% of the leaves",
    "a \\ b",
    "use \\textbf{} for bold",   // (one command, in a sentence about LaTeX)
    "$\\frac{a}{b} + \\sqrt{c} + \\hat{x}$",   // (an equation: paste.js's own way)
    "\\begin{table} without its end",
    "\\n is a newline in R; \\t a tab",
    "",
    "plain words",
  ]) assert.equal(looksLikeLatex(no), false, no);
});

test("A .tex or an Overleaf zip is opened as LaTeX by File ▸ Open; other files are not", () => {
  assert.equal(isLatexPath("/x/main.tex"), true);
  assert.equal(isLatexPath("/x/Project.zip"), true);
  assert.equal(isLatexPath("/x/paper.docx"), false);
  assert.equal(isLatexPath("/x/folder"), false);
});

test("The text as pasted: a paragraph a line, open at both ends", () => {
  const s = rawSlice("\\section{A}\nWords \\cite{x}.\n");
  assert.equal(s.content.childCount, 2);
  assert.equal(s.content.child(0).textContent, "\\section{A}");
  assert.equal(s.openStart, 1);
  assert.equal(s.openEnd, 1);
});

test("What pandoc made of it: a heading, citations, cross-references, a numbered equation and a table", () => {
  const s = convertedSlice(FIXTURE.pandoc, ["fig-growth"]);
  const kinds = [];
  s.content.forEach((n) => kinds.push(n.type.name));
  assert.deepEqual(kinds, ["heading", "paragraph", "math_display", "paragraph", "table_figure"]);
  assert.equal(s.content.child(0).attrs.id, "sec-results");
  const eq = s.content.child(2);
  assert.equal(eq.attrs.id, "eq-rate");
  assert.match(eq.attrs.tex, /\\frac\{\\Delta h\}\{\\Delta t\}/);
  const cites = [], xrefs = [];
  s.content.descendants((n) => { if (n.type === N.citation) cites.push(n.attrs.keys.join("+")); if (n.type === N.xref) xrefs.push(`${n.attrs.target}:${n.attrs.form}`); return true; });
  assert.deepEqual(cites, ["smith2020", "doe2019"]);
  assert.deepEqual(xrefs, ["fig-growth:label", "tbl-n:label", "sec-results:label", "eq-rate:number"]);
  assert.match(s.content.child(1).textContent, /ABC1 rose:$/);   // (\gene{ABC1}: its words kept)
  assert.equal(s.content.child(4).attrs.id, "tbl-n");
});

test("Ids already in the document: the pasted ones renamed, their references following", () => {
  const frag = Fragment.from([N.math_display.create({ id: "eq-rate", tex: "x" }), p("see ", N.xref.create({ target: "eq-rate", form: "number" }), " and ", N.xref.create({ target: "fig-a" }))]);
  const out = uniqueIds(frag, ["eq-rate", "fig-a"]);
  assert.equal(out.child(0).attrs.id, "eq-rate-2");
  const targets = [];
  out.descendants((n) => { if (n.type === N.xref) targets.push(n.attrs.target); return true; });
  assert.deepEqual(targets, ["eq-rate-2", "fig-a"]);   // (a reference to the document's own figure stays)
});

// A stand-in for the app: its view, references and flash
function fakeApp(doc, from, to = from) {
  let state = EditorState.create({ schema, doc, plugins: [history()] });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
  const app = { prefs: {}, references: [{ id: "smith2020" }], said: [], merged: [],
    flash(text) { this.said.push(text); }, mergeReferences(refs) { this.merged.push(...refs); },
    pandocOpts: () => ({ numbers: { "fig-a": 1 }, supp: null }) };
  app.view = { get state() { return state; }, dispatch(tr) { state = state.apply(tr); } };
  return app;
}

test("Pasted LaTeX goes in as prose's own, and ⌘Z straight after gives back the text as pasted", async () => {
  const doc = N.doc.create(null, [p("Before. After.")]);
  const app = fakeApp(doc, 9);
  const asked = [];
  const got = await pasteLatex(app, FIXTURE.text, async (...a) => { asked.push(a); return { pandoc: FIXTURE.pandoc, references: [{ id: "doe2019" }], report: { took: { headings: 1, citations: 2 }, matched: 1 } }; });
  assert.ok(got);
  assert.deepEqual(asked[0][2], ["smith2020"]);   // (the keys the document has: no need to look them up)
  const kinds = [];
  app.view.state.doc.forEach((n) => kinds.push(n.type.name));
  assert.deepEqual(kinds, ["paragraph", "heading", "paragraph", "math_display", "paragraph", "table_figure", "paragraph"]);
  assert.equal(app.view.state.doc.firstChild.textContent, "Before. ");
  assert.equal(app.view.state.doc.lastChild.textContent, "After.");
  assert.deepEqual(app.merged.map((r) => r.id), ["doe2019"]);
  // (the undo key as this system names it: ⌘Z on a Mac, Ctrl+Z on Windows and Linux)
  assert.ok(app.said[0].startsWith(`Pasted LaTeX (1 heading, 2 citations). ${keyLabel("⌘Z")} gives back the text as pasted. 1 reference added from your libraries`), app.said[0]);
  // ⌘Z: the text as pasted, each line a paragraph
  let state = app.view.state;
  undo(state, (tr) => { state = state.apply(tr); });
  assert.match(state.doc.textContent, /\\section\{Results\}\\label\{sec:results\}/);
  assert.equal(state.doc.child(0).textContent, "Before. \\section{Results}\\label{sec:results}");
  // and again: as it was before the paste
  undo(state, (tr) => { state = state.apply(tr); });
  assert.equal(state.doc.textContent, "Before. After.");
});

test("Pasting LaTeX that pandoc can't read pastes it as text, and says so", async () => {
  const app = fakeApp(N.doc.create(null, [p("x")]), 2);
  await pasteLatex(app, "\\section{A}", async () => { throw new Error("pandoc failed"); });
  assert.equal(app.view.state.doc.textContent, "x\\section{A}");
  assert.match(app.said[0], /Pasted as text: prose couldn't read it as LaTeX \(pandoc failed\)/);
});

test("A paste is taken as LaTeX only when it's clearly LaTeX, not prose's own, not into a code box, and not with the switch off", () => {
  const dt = (text, html = "") => ({ getData: (k) => (k === "text/plain" ? text : k === "text/html" ? html : "") });
  const app = fakeApp(N.doc.create(null, [p("x"), N.code_block.create(null, t("code"))]), 1);
  let calls = 0;
  app.view.dispatch = () => { calls++; };
  assert.equal(pastedLatex(app, dt("plain words")), false);
  assert.equal(pastedLatex(app, dt("\\section{A}", '<p data-pm-slice="1 1 []">x</p>')), false);
  app.prefs.latexPaste = false;
  assert.equal(pastedLatex(app, dt("\\section{A}")), false);
  app.prefs.latexPaste = true;
  const inCode = fakeApp(N.doc.create(null, [p("x"), N.code_block.create(null, t("code"))]), 5);
  assert.equal(pastedLatex(inCode, dt("\\section{A}")), false);
  assert.equal(calls, 0);
});

test("Settings: the switch for pasting LaTeX, on unless turned off", () => {
  assert.match(latexPasteSetting({}), /class="latex-paste" checked/);
  assert.doesNotMatch(latexPasteSetting({ latexPaste: false }), /checked/);
  const body = { querySelector: () => ({ checked: false }) };
  assert.deepEqual(latexPasteFromSettings(body), { latexPaste: false });
});

test("Settings: the LaTeX paste switch names the undo key as the system does (Ctrl+Z on Windows and Linux, ⌘Z on a Mac)", () => {
  const off = latexPasteSetting({}, false), mac = latexPasteSetting({}, true);
  assert.match(off, /Ctrl\+Z straight after gives back the text as pasted/);
  assert.doesNotMatch(off, /⌘/);
  assert.match(mac, /⌘Z straight after gives back the text as pasted/);
  assert.equal(latexPasteSetting({}), latexPasteSetting({}, keyLabel("⌘Z") === "⌘Z"));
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

test("The paste's note: what came in, references added, what didn't", () => {
  const { what, notes } = pasteNote({ took: { headings: 1, citations: 2 }, matched: 1, noReference: ["x"], pictures: ["fig1"], leftOut: [{ name: "todo" }], unknownRefs: ["fig:z"] });
  assert.equal(what, "1 heading, 2 citations");
  assert.deepEqual(notes, ["1 reference added from your libraries", "1 citation key not in your libraries (x)",
    "a figure's picture isn't on the clipboard: its legend is pasted, Insert ▸ Picture places it", "left out: \\todo", "1 cross-reference to labels not in the document (shown as ??)"]);
});
