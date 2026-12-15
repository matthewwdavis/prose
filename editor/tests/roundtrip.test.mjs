// Round trips through the editor's document: Markdown -> pandoc -> editor -> pandoc -> Markdown,
// and Word -> editor -> Word, checking nothing is lost on the way.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { schema as proseSchema } from "../src/schema.js";
const awaitSchema = { schema: proseSchema };

// (PANDOC, else the prose environment's on the maintainer's Mac, else the pandoc on the PATH: the CI's environment)
const PANDOC = process.env.PANDOC || (existsSync("/opt/anaconda3/envs/prose/bin/pandoc") ? "/opt/anaconda3/envs/prose/bin/pandoc" : "pandoc");
const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "fixtures");
const pandoc = (args, input) => execFileSync(PANDOC, args, { input, maxBuffer: 64 << 20 }).toString();
const toJson = (md) => JSON.parse(pandoc(["-f", "markdown", "-t", "json"], md));
const toMd = (json) => pandoc(["-f", "json", "-t", "markdown", "--wrap=none"], JSON.stringify(json));

test("the pandoc API version matches pandoc's", () => {
  const v = toJson("x")["pandoc-api-version"];
  assert.deepEqual(v.slice(0, 2), [1, 23]);
});

test("the sample paper survives Markdown -> editor -> Markdown", () => {
  const md = readFileSync(join(fixtures, "sample.md"), "utf8");
  const original = toJson(md);
  const { doc, meta } = pandocToDoc(original);
  const back = docToPandoc(doc, meta);
  const a = toMd(original), b = toMd(back);
  // Same text, figures, tables, maths and references, block for block
  assert.equal(b, a, "Markdown differs after the round trip");
});

test("comments and tracked changes survive Word -> editor -> Word", () => {
  const dir = mkdtempSync(join(tmpdir(), "prose-test-"));
  const src = join(dir, "in.docx");
  // A Word file with a comment spanning two paragraphs, an insertion and a deletion
  const md = [
    "First [paragraph]{.comment-start id=\"7\" author=\"Ada\" date=\"2026-11-13T10:00:00Z\"}starts a comment.",
    "",
    "Second paragraph ends it[]{.comment-end id=\"7\"} here, with [new words]{.insertion author=\"Ben\" date=\"2026-11-13T11:00:00Z\"} and [old words]{.deletion author=\"Ben\" date=\"2026-11-13T11:00:00Z\"}.",
    "",
    "A [second]{.comment-start id=\"8\" author=\"Cy\" date=\"2026-11-13T12:00:00Z\"}comment here[]{.comment-end id=\"8\"}.",
  ].join("\n");
  execFileSync(PANDOC, ["-f", "markdown", "-o", src], { input: md });
  const json = JSON.parse(pandoc(["-f", "docx", "--track-changes=all", "-t", "json", src]));
  const { doc, meta, comments } = pandocToDoc(json);
  assert.equal(Object.keys(comments).length, 2, "both comments are read");
  const authors = Object.values(comments).map((x) => x.author).sort();
  assert.deepEqual(authors, ["Ada", "Cy"]);
  let commented = "", inserted = "", deleted = "";
  doc.descendants((n) => {
    if (!n.isText) return;
    if (n.marks.some((m) => m.type.name === "comment")) commented += n.text;
    if (n.marks.some((m) => m.type.name === "insertion" && m.attrs.author === "Ben")) inserted += n.text;
    if (n.marks.some((m) => m.type.name === "deletion" && m.attrs.author === "Ben")) deleted += n.text;
  });
  assert.match(commented, /starts a comment\..*Second paragraph ends it/s);
  assert.equal(inserted, "new words");
  assert.equal(deleted, "old words");
  // And back to Word: one comment, one insertion, one deletion
  const out = docToPandoc(doc, meta, { commentText: (id) => comments[id] });
  const dst = join(dir, "out.docx");
  execFileSync(PANDOC, ["-f", "json", "-o", dst], { input: JSON.stringify(out) });
  const xml = execFileSync("unzip", ["-p", dst, "word/document.xml"]).toString();
  const cxml = execFileSync("unzip", ["-p", dst, "word/comments.xml"]).toString();
  assert.equal((cxml.match(/<w:comment /g) || []).length, 2, "two comments in Word");
  assert.ok(cxml.includes("Ada") && cxml.includes("Cy"), "with their authors");
  assert.ok(/<w:ins /.test(xml) && /<w:del /.test(xml), "the insertion and deletion are tracked changes in Word");
});

test("a comment thread for Word: a marker for each message, numbered, the replies saying which they answer, a resolved thread's saying so", () => {
  const { doc } = pandocToDoc(toJson("Some [words]{.comment-start comment-id=\"c1\"}here[]{.comment-end comment-id=\"c1\"}."));
  const thread = { messages: [{ author: "Ada", date: "2026-11-13T10:00:00Z", text: "Why?" }, { author: "Ben", date: "2026-11-13T11:00:00Z", text: "Because." }], resolved: true };
  const out = docToPandoc(doc, {}, { commentThread: (id) => (id === "c1" ? thread : null) });
  const spans = [];
  JSON.stringify(out.blocks, (k, v) => { if (v && v.t === "Span") spans.push(v); return v; });
  const marks = spans.map((s) => [s.c[0][1][0], Object.fromEntries(s.c[0][2])]);
  assert.deepEqual(marks.map(([kind, kv]) => [kind, kv.id, kv["reply-to"] || "", kv.resolved || ""]), [
    ["comment-start", "0", "", "true"], ["comment-start", "1", "0", "true"], ["comment-end", "1", "", ""], ["comment-end", "0", "", ""]]);
  assert.equal(marks[1][1].author, "Ben");
});

test("markers for the page map: one per block, with each block's text", () => {
  const md = "# Heading\n\nA paragraph with *emphasis*.\n\n- item one\n- item two\n";
  const { doc, meta } = pandocToDoc(toJson(md));
  const { pandoc: pd, blocks } = docToPandoc(doc, meta, { markers: true });
  const raw = JSON.stringify(pd.blocks).match(/<blk>/g) || [];
  assert.equal(raw.length, 4, "heading, paragraph and two list items");
  assert.equal(blocks.length, 4);
  assert.equal(blocks[1].text, "A paragraph with emphasis.");
  // Each character knows its position in the document
  const p = blocks[1];
  assert.equal(doc.textBetween(p.positions[2], p.positions[2] + 9), "paragraph");
});

test("a figure's crop survives the editor and Markdown: by hand on four sides, and cropped to the drawing", () => {
  const md = [
    '![Hand](assets/a.pdf){#fig-a page="1" width="120mm" height="80mm" crop-top="5mm" crop-bottom="30.5mm" crop-left="10mm" crop-right="7.25mm"}',
    "",
    '![Auto](assets/b.pdf){#fig-b page="1" width="89mm" height="60mm" crop-bottom="12.34mm" autocrop="true" crop-pad="0.5pt"}',
    "",
  ].join("\n");
  const { doc, meta } = pandocToDoc(toJson(md));
  const figs = [];
  doc.descendants((n) => { if (n.type.name === "figure") figs.push(n.attrs); return true; });
  assert.equal(figs.length, 2);
  assert.deepEqual([figs[0].cropTop, figs[0].cropBottom, figs[0].cropLeft, figs[0].cropRight, figs[0].autocrop], [5, 30.5, 10, 7.25, false]);
  assert.deepEqual([figs[1].cropTop, figs[1].cropBottom, figs[1].cropLeft, figs[1].cropRight, figs[1].autocrop], [0, 12.34, 0, 0, true]);
  const back = toMd(docToPandoc(doc, meta));
  assert.match(back, /crop-left="10mm"/);
  assert.match(back, /crop-right="7.25mm"/);
  assert.match(back, /crop-bottom="12.34mm"/);
  assert.doesNotMatch(back.split("Auto")[1], /crop-left/);
});

test("a figure cropped to its drawing before the crop kept room gets 0.5 pt of room once; a crop by hand doesn't", () => {
  const md = [
    '![Old](assets/b.pdf){#fig-b page="1" width="89mm" height="60mm" crop-top="8mm" crop-bottom="12.34mm" autocrop="true"}',
    "",
    '![Edge](assets/d.pdf){#fig-d page="1" width="89mm" height="60mm" crop-bottom="0.1mm" autocrop="true"}',
    "",
    '![Hand](assets/a.pdf){#fig-a page="1" width="120mm" height="80mm" crop-top="5mm" crop-bottom="30.5mm"}',
    "",
  ].join("\n");
  const attrs = (d) => { const out = []; d.descendants((n) => { if (n.type.name === "figure") out.push(n.attrs); return true; }); return out; };
  const first = pandocToDoc(toJson(md));
  let [old, edge, hand] = attrs(first.doc);
  assert.deepEqual([old.cropTop, old.cropBottom], [7.82, 12.16], "0.18 mm (0.5 pt) less off each");
  assert.deepEqual([edge.cropTop, edge.cropBottom], [0, 0], "never past the page's edge");
  assert.deepEqual([hand.cropTop, hand.cropBottom], [5, 30.5], "a crop by hand is left as it is");
  // Saved with crop-pad: opened again, the room isn't given twice
  const saved = docToPandoc(first.doc, first.meta);
  assert.match(toMd(saved), /crop-pad="0.5pt"/);
  [old, edge, hand] = attrs(pandocToDoc(saved).doc);
  assert.deepEqual([old.cropTop, old.cropBottom, hand.cropTop, hand.cropBottom], [7.82, 12.16, 5, 30.5]);
  assert.doesNotMatch(toMd(saved).split("Hand")[1], /crop-pad/);
});

test("a figure showing a journal's copy of its mosaic document keeps it, and its own file", () => {
  const md = '![Leaf](assets/c.pdf){#fig-c page="2" width="180mm" height="90mm" original="/f/main_figures_v1.pdf" journal-copy="/f/main_figures_v1_cell.pdf"}\n';
  const { doc, meta } = pandocToDoc(toJson(md));
  let a = null;
  doc.descendants((n) => { if (n.type.name === "figure") a = n.attrs; return true; });
  assert.deepEqual([a.original, a.journalCopy, a.page], ["/f/main_figures_v1.pdf", "/f/main_figures_v1_cell.pdf", 2]);
  assert.match(toMd(docToPandoc(doc, meta)), /journal-copy="\/f\/main_figures_v1_cell.pdf"/);
});

test("a whole block inserted or deleted with Track Changes survives saving (and the filter makes Word's runs of it)", () => {
  const { schema } = awaitSchema;
  const N = schema.nodes;
  const date = "2026-11-13T10:00:00Z";
  const del = schema.marks.deletion.create({ id: 7, author: "Ann", date });
  const ins = schema.marks.insertion.create({ id: 8, author: "Bob", date });
  const p = (t) => N.paragraph.create(null, schema.text(t));
  const doc = N.doc.create(null, [p("Kept."), p("Gone.").mark([del]), p("New.").mark([ins]),
    N.bullet_list.create(null, [N.list_item.create(null, [p("Item one.")]), N.list_item.create(null, [p("Item two.")]).mark([ins])])]);
  const pd = docToPandoc(doc, {});
  const back = pandocToDoc(pd).doc;
  const marksOf = (n) => n.marks.map((m) => `${m.type.name}:${m.attrs.id}:${m.attrs.author}`).join(",");
  assert.equal(back.child(1).textContent, "Gone.");
  assert.equal(marksOf(back.child(1)), "deletion:7:Ann");
  assert.equal(marksOf(back.child(2)), "insertion:8:Bob");
  assert.equal(marksOf(back.child(3).child(1)), "insertion:8:Bob");
  assert.equal(marksOf(back.child(0)), "");
  back.check();   // (a valid document: lists may hold marked items)
  // Word: the filter makes the blocks' text tracked runs (w:del / w:ins)
  const dir = mkdtempSync(join(tmpdir(), "prose-trk-"));
  const out = join(dir, "t.docx");
  execFileSync(PANDOC, ["-f", "json", "-t", "docx", `--lua-filter=${join(here, "..", "..", "prose", "filters", "prose.lua")}`, "-o", out], { input: JSON.stringify(pd) });
  const xml = execFileSync("unzip", ["-p", out, "word/document.xml"]).toString();
  assert.match(xml, /<w:del [^>]*w:author="Ann"[\s\S]*?Gone\./);
  assert.match(xml, /<w:ins [^>]*w:author="Bob"[\s\S]*?New\./);
});
