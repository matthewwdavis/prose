// The highlighter, font colour and All Caps: applied to the selection, kept in the document's file,
// read from Word's own (pandoc's "mark"); the eraser keeps highlights, as Word's does; ⌘-click
// selects a sentence; Check for Submission notes highlights and colours left in
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { schema } from "../src/schema.js";
import * as cmd from "../src/commands.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { checkDocument } from "../src/check.js";
import { hexOf } from "../src/colors.js";

const N = schema.nodes, M = schema.marks;
const doc = (...paras) => N.doc.create(null, [N.title.create(null, schema.text("T")), ...paras.map((p) => N.paragraph.create(null, typeof p === "string" ? schema.text(p) : p))]);
const apply = (state, c) => { let s = state; c(s, (tr) => { s = s.apply(tr); }); return s; };
const select = (state, from, to) => state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
const marksAt = (state, pos) => state.doc.resolve(pos).marks().map((m) => (m.attrs.color ? `${m.type.name}:${m.attrs.color}` : m.type.name)).sort();

test("highlight, font colour and All Caps on the selection; No Color takes the highlight off", () => {
  let s = EditorState.create({ schema, doc: doc("Leaves turn yellow.") });
  const p = 3;   // (inside the paragraph, after the title)
  s = select(s, p + 1, p + 7);    // "Leaves"
  s = apply(s, cmd.setHighlight("green"));
  s = apply(s, cmd.setFontColor("C00000"));
  s = apply(s, cmd.format.caps);
  assert.deepEqual(marksAt(s, p + 3), ["caps", "color:C00000", "highlight:green"]);
  assert.equal(cmd.markColor(s, M.highlight), "green");
  s = apply(s, cmd.setHighlight("yellow"));   // (a highlight of another colour replaces it)
  assert.deepEqual(marksAt(s, p + 3), ["caps", "color:C00000", "highlight:yellow"]);
  s = apply(s, cmd.setHighlight(null));
  assert.deepEqual(marksAt(s, p + 3), ["caps", "color:C00000"]);
});

test("the eraser and ⌃Space clear the character formatting but keep highlights, as Word does", () => {
  const t = schema.text("Leaves", [M.strong.create(), M.color.create({ color: "C00000" }), M.highlight.create({ color: "yellow" }), M.size.create({ pt: 14 })]);
  let s = EditorState.create({ schema, doc: doc(N.paragraph.create(null, t).content) });
  s = select(s, 4, 10);
  s = apply(s, cmd.clearFormatting);
  assert.deepEqual(marksAt(s, 6), ["highlight:yellow"]);
});

test("kept in the document's file, and Word's highlights (pandoc's mark) read as yellow ones", () => {
  const t = (text, marks) => schema.text(text, marks);
  const d = doc(N.paragraph.create(null, [t("Trees ", []), t("die", [M.highlight.create({ color: "darkCyan" }), M.color.create({ color: "0070C0" })]),
    t(" fast", [M.caps.create()])]).content);
  const back = pandocToDoc(docToPandoc(d, {})).doc;
  const para = back.child(1);
  assert.deepEqual(para.child(1).marks.map((m) => `${m.type.name}:${m.attrs.color}`).sort(), ["color:0070C0", "highlight:darkCyan"]);
  assert.equal(para.child(2).marks[0].type, M.caps);
  const word = { "pandoc-api-version": [1, 23, 1], meta: {}, blocks: [{ t: "Para", c: [{ t: "Span", c: [["", ["mark"], []], [{ t: "Str", c: "seen" }]] }] }] };
  const read = pandocToDoc(word).doc;
  let hl = null;
  read.descendants((n) => { if (n.isText) hl = M.highlight.isInSet(n.marks); });
  assert.equal(hl && hl.attrs.color, "yellow");
});

test("a CSS colour as RRGGBB", () => {
  assert.equal(hexOf("#abc"), "AABBCC");
  assert.equal(hexOf("rgb(192, 0, 0)"), "C00000");
  assert.equal(hexOf("green"), "008000");
  assert.equal(hexOf("transparent"), null);
});

test("⌘-click: the sentence clicked in, with the space after it; not cut at Fig. or et al.", () => {
  const text = "Leaves yellow in Fig. 1 (Smith et al. 2020) as expected. Trees die. The end?";
  const s = EditorState.create({ schema, doc: doc(text) });
  const p = 4;   // (the paragraph's text starts here)
  const at = (word) => p + text.indexOf(word) + 1;
  const sel = (pos) => { const r = cmd.sentenceAt(s, pos); return s.doc.textBetween(r.from, r.to); };
  assert.equal(sel(at("yellow")), "Leaves yellow in Fig. 1 (Smith et al. 2020) as expected. ");
  assert.equal(sel(at("2020")), "Leaves yellow in Fig. 1 (Smith et al. 2020) as expected. ");
  assert.equal(sel(at("die")), "Trees die. ");
  assert.equal(sel(at("end")), "The end?");
});

test("Check for Submission: highlights and coloured text left in, each with a Remove fix", () => {
  const t = (text, marks = []) => schema.text(text, marks);
  const d = doc(N.paragraph.create(null, [t("One ", [M.highlight.create({ color: "yellow" })]), t("two "), t("three", [M.highlight.create({ color: "green" })])]).content,
    N.paragraph.create(null, [t("Red", [M.color.create({ color: "FF0000" })])]).content);
  const out = checkDocument({ doc: d, journal: { name: "Nature", label: "Fig.", look: {}, figure_refs: { main: ["Fig.", "Figs."] } }, meta: {}, references: [], placeholders: new Set(), limits: null });
  const hl = out.find((i) => i.fix && i.fix.key === "removeHighlights");
  const fc = out.find((i) => i.fix && i.fix.key === "removeColors");
  assert.ok(hl && /Highlighted text left in \(2 places\)/.test(hl.text));
  assert.ok(fc && /Coloured text left in \(1 place\)/.test(fc.text));
});
