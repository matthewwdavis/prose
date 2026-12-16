// A dissertation's chapters from papers: the paper's title as the chapter's heading, its headings a
// level down, a note on where it was published, its abstract, statements and supplement (as the
// appendix, its items numbered on with the chapter's) as chosen; its changes accepted and comments
// left out; its ids the chapter's own; read-only in the dissertation; kept in the .prose file.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { chapterBlocks, chapterNode, chaptersPlugin, unlinkChapter, paperChapters, defaultNote } from "../src/chapters.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { computeNumbers, numberingStyle } from "../src/numbering.js";

const N = schema.nodes, M = schema.marks;
const t = (s, marks) => schema.text(s, marks);
const p = (...c) => N.paragraph.create(null, c.map((x) => (typeof x === "string" ? t(x) : x)));
const h = (level, text, attrs = {}) => N.heading.create({ level, ...attrs }, t(text));
const fig = (id, caption) => N.figure.create({ id, asset: "a1.png", width: 40, height: 20, original: "/Users/x/fig.pdf" }, N.figcaption.create(null, t(caption)));

function paper() {
  const ins = M.insertion.create({ id: 1, author: "Nora" }), del = M.deletion.create({ id: 2, author: "Nora" });
  const doc = N.doc.create(null, [
    N.title.create(null, t("Leaf area in sunflower")),
    N.abstract.create(null, p("Trees lose apical dominance.")),
    h(1, "Introduction"),
    p("Shoots grow ", t("very ", [ins]), t("quite ", [del]), "tall (", N.xref.create({ target: "fig-aaaaaa" }), "; ", N.xref.create({ target: "sfig-bbbbbb" }), "; ",
      N.xref.create({ target: "sdata-cccccc" }), ") ", N.citation.create({ keys: ["smith2020"] }), t(" as noted.", [M.comment.create({ id: "c1" })])),
    fig("fig-aaaaaa", "Affected trees."),
    h(2, "A subsection"),
    h(1, "Acknowledgements"),
    p("We thank the growers."),
    h(1, "References"),
    N.supplement.create(null, [h(1, "Supplementary Note"), p("More detail."), fig("sfig-bbbbbb", "Allele frequencies."),
      N.data_file.create({ id: "sdata-cccccc", asset: "d.csv", name: "variants.csv" }, N.figcaption.create(null, t("Every variant.")))]),
  ]);
  return docToPandoc(doc, { authors: [{ given: "Malcolm", family: "Dawes" }] });
}

const texts = (blocks) => blocks.map((b) => `${b.type.name}${b.type.name === "heading" ? b.attrs.level : ""}:${b.textContent}`);

test("the paper as a chapter: title, note, abstract, its sections a level down, statements, and the supplement as the appendix", () => {
  const blocks = chapterBlocks(paper(), { key: "k1", note: "Published as Dawes et al. 2026." });
  assert.deepEqual(texts(blocks), [
    "heading1:Leaf area in sunflower", "paragraph:Published as Dawes et al. 2026.", "heading2:Abstract", "paragraph:Trees lose apical dominance.",
    "heading2:Introduction", "paragraph:Shoots grow very tall (; ; Supplementary Data 1)  as noted.", "figure:Affected trees.", "heading3:A subsection",
    "heading2:Acknowledgements", "paragraph:We thank the growers.",
    "heading2:Appendix: Supplementary Information", "heading3:Supplementary Note", "paragraph:More detail.", "figure:Allele frequencies.",
    "paragraph:Supplementary Data 1. variants.csv: Every variant. (published with the paper).",
  ]);
  assert.equal(blocks[0].attrs.id, "sec-ch-k1");
  assert.ok(blocks[1].firstChild.marks.some((m) => m.type === M.em), "the note in italics");
  assert.equal(blocks[2].attrs.unnumbered, true);
  const ids = [], targets = [];
  let marks = 0;
  const look = (n) => {
    if (n.attrs && n.attrs.id && n.type !== N.heading) ids.push(n.attrs.id);
    if (n.type === N.xref) targets.push(n.attrs.target);
    if (n.marks.some((m) => ["insertion", "deletion", "comment"].includes(m.type.name))) marks++;
    if (n.type === N.figure) assert.equal(n.attrs.original, "", "the paper follows the figure's file, the chapter the paper");
    return true;
  };
  for (const b of blocks) { look(b); b.descendants(look); }
  assert.deepEqual(ids, ["fig-aaaaaa-k1", "fig-bbbbbb-k1"], "the supplement's figure numbered with the chapter's");
  assert.deepEqual(targets, ["fig-aaaaaa-k1", "fig-bbbbbb-k1"]);
  assert.equal(marks, 0, "changes accepted, comments left out");
});

test("left out as chosen: a reference to the supplement without the appendix becomes its words", () => {
  const blocks = chapterBlocks(paper(), { key: "k2", parts: { note: false, abstract: false, statements: false, appendix: false }, note: "x" });
  assert.deepEqual(texts(blocks), ["heading1:Leaf area in sunflower", "heading2:Introduction",
    "paragraph:Shoots grow very tall (; Supplementary Fig. 1; Supplementary Data 1)  as noted.", "figure:Affected trees.", "heading3:A subsection"]);
  assert.match(defaultNote({ title: "Leaf area", authors: [{ given: "M", family: "Dawes" }] }, "Nature"), /published as: M Dawes\. Leaf area\. Nature\./);
});

test("numbered by chapter in a dissertation; read-only; kept in the .prose file; unlinked, editable", () => {
  const attrs = { path: "/p/Paper.prose", rel: "Paper.prose", docId: "d1", stamp: "1:2", key: "k3", parts: null, note: "Published." };
  const ch = chapterNode(paper(), attrs);
  const thesis = N.doc.create(null, [N.title.create(null, t("Thesis")), h(1, "Introduction"), p("Intro."), fig("fig-intro0", "An overview."), ch, h(1, "Conclusions")]);
  numberingStyle.byChapter = true;
  try {
    const nums = computeNumbers(thesis);
    assert.equal(nums.fig.get("fig-intro0"), "1.1");
    assert.equal(nums.fig.get("fig-aaaaaa-k3"), "2.1");
    assert.equal(nums.fig.get("fig-bbbbbb-k3"), "2.2", "the appendix's figure on from the chapter's");
  } finally { numberingStyle.byChapter = false; }
  // Kept in the file: the link and the blocks
  const back = pandocToDoc(docToPandoc(thesis, {})).doc;
  const [{ node }] = paperChapters(back);
  assert.deepEqual({ ...node.attrs }, attrs);
  assert.equal(node.firstChild.textContent, "Leaf area in sunflower");
  // Read-only: typing in it refused; deleting it whole, fine
  let refused = 0;
  let state = EditorState.create({ schema, doc: thesis, plugins: [chaptersPlugin(() => refused++)] });
  const [{ pos, node: n }] = paperChapters(state.doc);
  const typed = state.apply(state.tr.insertText("x", pos + 3));
  assert.ok(typed.doc.eq(state.doc) && refused === 1);
  assert.ok(!state.apply(state.tr.delete(pos, pos + n.nodeSize)).doc.eq(state.doc));
  state = state.apply(unlinkChapter(state, pos));
  assert.equal(paperChapters(state.doc).length, 0);
  assert.match(state.apply(state.tr.insertText("x", pos + 2)).doc.textContent, /Lxeaf/, "unlinked: yours to edit");
});
