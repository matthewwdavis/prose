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
const { isLatexPath, tookLine, leftOutLines } = await import("../src/latexio.js");

const N = schema.nodes;
const t = (s, marks = []) => schema.text(s, marks);
const p = (...kids) => N.paragraph.create(null, kids.map((k) => (typeof k === "string" ? t(k) : k)));

test("A .tex or an Overleaf zip is opened as LaTeX by File ▸ Open; other files are not", () => {
  assert.equal(isLatexPath("/x/main.tex"), true);
  assert.equal(isLatexPath("/x/Project.zip"), true);
  assert.equal(isLatexPath("/x/paper.docx"), false);
  assert.equal(isLatexPath("/x/folder"), false);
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
