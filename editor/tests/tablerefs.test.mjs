// Linked references to tables, equations, data files and headings edited where they stand, as figures'
// are (refedit.test.mjs): Backspace takes off a character, another number links to that one, a number
// that names nothing stays text and is marked, Escape and undo restore, a removed link stays removed
// till it's linked again; in each journal's words, with Track Changes too (22 Dec 2026)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history, undo } from "prosemirror-history";
import { suggestChanges, enableSuggestChanges } from "@handlewithcare/prosemirror-suggest-changes";
import { recordChanges } from "../src/trackrecord.js";
import { schema } from "../src/schema.js";
import { contextFor, figrefsPlugin, absorbChanged, linkPass } from "../src/figrefs.js";
import { peelPanels } from "../src/panelrefs.js";
import { computeNumbers, xrefLabel, labelStyle, numberingStyle, resetXrefMemory, DEFAULT_SUPP } from "../src/numbering.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { readRef } from "../src/refwords.js";
import { setShownVersion } from "../src/versionmarks.js";
import { editRef, refEditPlugin, refEditKey, unlinkRef, relinkRef, plainRefAt, refMenuItems, plainRefMenuItems } from "../src/refedit.js";

const N = schema.nodes, M = schema.marks;
const JOURNAL = { label: "Fig.", look: {}, figure_refs: { main: ["Fig.", "Figs."], list: "and", supp: null, panels: { case: "lower", style: { one: "closed", many: "closed", list: ",", range: "–" } } } };
// The journals' words for supplementary items (prose/journals.py): Nature's, PLOS's, Science's, BMC's
const tbl = (before, after = "", s = true, many = null) => ({ one: [before, after], many: many || [before.replace(/able $/, "ables "), after && `${after}s`], s, legend: [before, after] });
const PLOS = { ...DEFAULT_SUPP, tbl: tbl("", " Table"), note: { ...tbl("", " Text") }, data: { one: ["", " Data"], many: ["", " Data"], s: true, legend: ["", " Data"] } };
const SCIENCE = { ...DEFAULT_SUPP, tbl: tbl("table "), note: null };
const BMC = { ...DEFAULT_SUPP, tbl: tbl("Additional file 1: Table "), data: { one: ["Additional file ", ""], many: ["Additional files ", ""], s: false, legend: ["Additional file ", ""] } };

const t = (x, ...marks) => schema.text(x, marks.map((m) => M[m].create()));
const p = (...parts) => N.paragraph.create(null, parts.map((x) => (typeof x === "string" ? t(x) : x)));
const ref = (target, form = "label") => N.xref.create({ target, form });
const table = (id, part = "") => N.table_figure.create({ id, ...(part ? { part } : {}) }, [N.table_caption.create(null, t("A table.")), N.table.create(null, N.table_row.create(null, N.table_cell.create(null, p("1"))))]);
const eq = (id) => N.math_display.create({ id, tex: "x" });
const head = (text, id = null, level = 1) => N.heading.create({ level, id }, t(text));
const fig = (id) => N.figure.create({ id, asset: "a.pdf", width: 89, height: 50 }, N.figcaption.create(null, t("A figure.")));
// Tables 1–4, Supplementary Tables 1–5, Extended Data Tables 1–2, equations 1–4, equations S1–S2, a figure
const ITEMS = [...[1, 2, 3, 4].map((n) => table(`tbl-m${n}`)), ...[1, 2, 3, 4, 5].map((n) => table(`tbl-s${n}`, "supp")), ...[1, 2].map((n) => table(`tbl-e${n}`, "extended")),
  ...[1, 2, 3, 4].map((n) => eq(`eq-m${n}`)), eq("seq-1"), eq("seq-2"), fig("fig-m1")];
const docOf = (...blocks) => N.doc.create(null, [N.title.create(null, t("T")), ...blocks, ...ITEMS]);
const shape = (block) => { let s = ""; block.forEach((c) => { s += c.isText ? c.text : c.type === N.xref ? `[${c.attrs.target}${c.attrs.form === "label" ? "" : ` ${c.attrs.form}`}]` : "?"; }); return s; };

function style({ supp = DEFAULT_SUPP, headings = false } = {}) {
  resetXrefMemory({});
  Object.assign(numberingStyle, { extended: true, extendedTables: true, byChapter: false, headings });
  Object.assign(labelStyle, { fig: "Fig.", ref: "Fig.", refs: "Figs.", supp, start: null, outside: null, pageOf: () => 12 });
}

// An editor as the app has it (refedit.test.mjs)
function editor(doc, { tracked = false, ...opts } = {}) {
  style(opts);
  const said = [];
  const context = (d) => contextFor(d, JOURNAL);
  const plugins = [figrefsPlugin({ on: () => true, context }), refEditPlugin({ context, notify: (x) => said.push(x) }), history(), suggestChanges()];
  const ed = { state: EditorState.create({ schema, doc, plugins }), composing: false, said, focus() {} };
  const views = [];
  const apply = (tr) => { if (tr.docChanged) absorbChanged(tr); const prev = ed.state; ed.state = prev.apply(tr); views.forEach((v) => v.update && v.update(ed, prev)); };
  ed.dispatch = recordChanges(apply, () => "Ana").bind(ed);
  if (tracked) enableSuggestChanges(ed.state, (tr) => { ed.state = ed.state.apply(tr); });
  for (const pl of plugins) if (pl.spec.view) views.push(pl.spec.view(ed));
  const settle = () => new Promise((r) => setTimeout(r, 0));
  ed.settle = settle;
  ed.type = async (text) => {
    for (const ch of text) {
      const { from, to } = ed.state.selection;
      if (!plugins.some((pl) => pl.props.handleTextInput && pl.props.handleTextInput.call(pl, ed, from, to, ch))) ed.dispatch(ed.state.tr.insertText(ch, from, to));
      await settle();
    }
  };
  ed.go = async (at) => { ed.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at))); await settle(); };
  ed.backspace = async (times = 1) => {
    for (let i = 0; i < times; i++) {
      if (!peelPanels(ed.state, ed.dispatch) && !editRef(ed.state, ed.dispatch)) ed.dispatch(ed.state.tr.delete(ed.state.selection.from - 1, ed.state.selection.from));
      await settle();
    }
  };
  ed.escape = async () => { const pl = ed.state.plugins.find((x) => x.key === refEditKey.key); const did = pl.props.handleKeyDown.call(pl, ed, { key: "Escape" }); await settle(); return did; };
  ed.block = (k = 1) => ed.state.doc.child(k);
  ed.text = (k) => shape(ed.block(k));
  ed.after = (words, k = 1) => {
    let pos = 1;
    for (let i = 0; i < k; i++) pos += ed.state.doc.child(i).nodeSize;
    const s = ed.block(k).textBetween(0, ed.block(k).content.size, "", "￼"), i = s.indexOf(words);
    assert.ok(i >= 0, `“${words}” in “${s}”`);
    return pos + i + words.length;
  };
  ed.ahead = () => { const { parent, parentOffset } = ed.state.selection.$from; return parent.textBetween(parentOffset, Math.min(parent.content.size, parentOffset + 4), "", "￼"); };
  ed.edit = () => refEditKey.getState(ed.state).edit;
  ed.bad = () => refEditKey.getState(ed.state).bad;
  return ed;
}

test("Backspace takes off one character of a table's or an equation's reference, and the number typed there links it: Table 2 → 3, Supplementary Table 4 → 5, Extended Data Table 1 → 2, equation (3) → (4), equation (S1) → (S2)", async () => {
  for (const [from, label, times, typed, to] of [["tbl-m2", "Table 2", 1, "3", "tbl-m3"], ["tbl-s4", "Supplementary Table 4", 1, "5", "tbl-s5"], ["tbl-e1", "Extended Data Table 1", 1, "2", "tbl-e2"],
    ["eq-m3", "equation (3)", 2, "4", "eq-m4"], ["eq-m3", "equation (3)", 2, "4)", "eq-m4"], ["seq-1", "equation (S1)", 2, "2", "seq-2"]]) {
    const ed = editor(docOf(p("As (", ref(from), ") and ", ref("fig-m1"), " here.")));
    await ed.go(ed.after("(￼"));
    await ed.backspace();
    assert.equal(ed.text(), `As (${label.slice(0, -1)}) and [fig-m1] here.`);
    assert.ok(ed.edit());
    await ed.backspace(times - 1);
    assert.equal(ed.text(), `As (${label.slice(0, -times)}) and [fig-m1] here.`);
    assert.equal(ed.ahead(), ") an", "the cursor stays where the edit is");
    await ed.type(typed);
    assert.equal(ed.ahead(), ") an");
    await ed.go(ed.after("here"));
    assert.equal(ed.text(), `As ([${to}]) and [fig-m1] here.`, typed);
    assert.equal(ed.edit(), null);
    assert.deepEqual(ed.said, []);
  }
});

test("linked again as soon as the typing goes on past the number, the cursor after it; “Eq. 3” and “Tables” typed too", async () => {
  for (const [from, back, typed, want] of [["tbl-m2", 1, "3 shows", "[tbl-m3] shows"], ["tbl-m2", 1, "3, and", "[tbl-m3], and"], ["tbl-m2", 1, "3. The", "[tbl-m3]. The"], ["tbl-m2", 1, "3a ", "[tbl-m3]a "],
    ["eq-m3", 2, "2 gives", "[eq-m2] gives"], ["eq-m3", 2, "2) gives", "[eq-m2] gives"], ["eq-m3", 12, "Eq. 2 gives", "[eq-m2] gives"], ["eq-m3", 12, "Table 2 gives", "[tbl-m2] gives"], ["tbl-m2", 7, "trees gives", "trees gives"], ["tbl-m2", 2, "s 1 and", "[tbl-m1 plural] and"],
    ["tbl-m2", 3, "e S4 has", "[tbl-s4] has"]]) {
    const ed = editor(docOf(p("As ", ref(from), " here.")));
    await ed.go(ed.after("As ￼"));
    await ed.backspace(back);
    await ed.type(typed);
    await ed.settle();
    assert.deepEqual(ed.bad(), []);
    assert.equal(ed.text(), `As ${want} here.`, typed);
    assert.equal(ed.ahead(), " her", typed);
  }
});

test("a number with no such table stays as typed, marked and said, never linked to another part's table; corrected, or its table put in, it links", async () => {
  const ed = editor(docOf(p("As ", ref("tbl-m2"), " and ", ref("eq-m1"), " here.")));
  await ed.go(ed.after("As ￼"));
  await ed.backspace();
  await ed.type("5");   // (there's a Supplementary Table 5)
  await ed.go(ed.after("here"));
  assert.equal(ed.text(), "As Table 5 and [eq-m1] here.");
  assert.equal(ed.bad().length, 1);
  assert.match(ed.said.join(), /^There’s no Table 5 in this document, so this isn’t linked/);
  // An equation's, its bracket left open
  await ed.go(ed.after("and ￼"));
  await ed.backspace(2);
  await ed.type("9");
  await ed.go(ed.after("here"));
  assert.match(ed.said[1], /^There’s no equation \(9\) in this document/);
  // Typing elsewhere leaves both alone; Table 5 put in: linked, the cursor where it was
  await ed.type("!");
  assert.equal(ed.text(), "As Table 5 and equation (9 here!.");
  ed.dispatch(ed.state.tr.insert(ed.state.doc.content.size, table("tbl-m5")));
  await ed.settle();
  assert.equal(ed.text(), "As [tbl-m5] and equation (9 here!.");
  assert.equal(ed.ahead(), ".");
  // (undone: text again, and left so)
  undo(ed.state, ed.dispatch);
  await ed.settle();
  await ed.type("?");
  assert.equal(ed.text(), "As Table 5 and equation (9 here!?.");
  // The 9 corrected to 2
  await ed.go(ed.after("equation (9"));
  await ed.backspace();
  await ed.type("2");
  await ed.go(ed.after("here"));
  assert.equal(ed.text(), "As Table 5 and [eq-m2] here!?.");
  assert.equal(ed.bad().length, 0);
});

test("left without its number it's marked; Escape and undo put the reference back; the same number typed again is the same reference", async () => {
  const ed = editor(docOf(p("As ", ref("tbl-m2", "plural"), " here.")));
  const start = async () => { await ed.go(ed.after("As ￼")); await ed.backspace(); };
  await start();
  await ed.go(ed.after("here"));
  assert.match(ed.said[0], /^This table reference has no number/);
  assert.equal(ed.text(), "As Tables  here.");
  undo(ed.state, ed.dispatch);
  await ed.settle();
  assert.equal(ed.text(), "As [tbl-m2 plural] here.");
  await start();
  await ed.type("4");
  assert.equal(await ed.escape(), true);
  assert.equal(ed.text(), "As [tbl-m2 plural] here.");
  assert.equal(ed.edit(), null);
  await start();
  await ed.type("2 ");
  assert.equal(ed.text(), "As [tbl-m2 plural]  here.");
});

test("a later number in a list: “Tables 1 and 2”, “equations (1) and (2)”, supplementary ones", async () => {
  for (const [first, second, back, typed, to] of [["tbl-m1", "tbl-m2", 1, "4", "tbl-m4"], ["eq-m1", "eq-m2", 2, "3", "eq-m3"], ["tbl-s1", "tbl-s2", 1, "3", "tbl-s3"]]) {
    const ed = editor(docOf(p("As ", ref(first, "plural"), " and ", ref(second, "number"), " here.")));
    await ed.go(ed.after("and ￼"));
    await ed.backspace(back);
    await ed.type(typed);
    await ed.go(ed.after("As"));
    assert.equal(ed.text(), `As [${first} plural] and [${to} number] here.`);
    await ed.go(ed.after("and ￼"));
    await ed.backspace(back);
    await ed.type("9");
    await ed.go(ed.after("As"));
    assert.match(ed.text(), /and \(?9 here/);
    assert.equal(ed.bad().length, 1);
  }
});

test("each journal's words for supplementary tables and data files: PLOS's S1 Table, Science's table S1, BMC's Additional file 1: Table S1 (never data file 1)", async () => {
  const data = [N.supplement.create(null, [head("Supplementary Information"), ...[1, 2, 3].map((n) => N.data_file.create({ id: `sdata-${n}` }))])];
  const doc = (x) => { const d = docOf(p("As ", x, " here.")); return d.copy(d.content.append(schema.nodes.doc.create(null, [N.title.create(null, t("T")), ...data]).content.cut(3))); };
  for (const [supp, from, back, typed, label, to] of [[PLOS, "tbl-s1", 7, "3 Table", "S3 Table", "tbl-s3"], [PLOS, "tbl-s1", 1, "", "S1 Table", "tbl-s1"], [SCIENCE, "tbl-s1", 1, "4", "table S4", "tbl-s4"],
    [BMC, "tbl-s2", 1, "3", "Additional file 1: Table S3", "tbl-s3"], [BMC, "tbl-s2", 2, "3", "Additional file 1: Table S3", "tbl-s3"], [BMC, "sdata-2", 1, "3", "Additional file 3", "sdata-3"],
    [DEFAULT_SUPP, "sdata-2", 1, "1", "Supplementary Data 1", "sdata-1"], [PLOS, "sdata-2", 6, "3 Data", "S3 Data", "sdata-3"]]) {
    const ed = editor(doc(ref(from)), { supp });
    await ed.go(ed.after("As ￼"));
    await ed.backspace(back);
    await ed.type(typed);
    await ed.go(ed.after("here"));
    assert.equal(ed.text(), `As [${to}] here.`, label);
    assert.equal(xrefLabel(to, computeNumbers(ed.state.doc)), label);
  }
  // BMC's with its number gone: marked, not data file 1
  const ed = editor(doc(ref("tbl-s2")), { supp: BMC });
  await ed.go(ed.after("As ￼"));
  await ed.backspace();
  await ed.go(ed.after("here"));
  assert.equal(ed.text(), "As Additional file 1: Table S here.");
  assert.match(ed.said.join(), /has no number/);
});

test("headings: Section 1 → 2 by number (one never referred to gets its id), and by their words; a page number isn't guessed", async () => {
  const heads = [head("Introduction", "sec-i"), p("x"), head("Results"), p("x"), head("Materials and methods", "sec-m")];
  const ed = editor(docOf(p("See ", ref("sec-i"), " here."), ...heads), { headings: true });
  await ed.go(ed.after("See ￼"));
  await ed.backspace();
  assert.equal(ed.text(), "See Section  here.");
  await ed.type("2");
  await ed.go(ed.after("here"));
  const id = ed.block(4).attrs.id;
  assert.match(id || "", /^sec-/);
  assert.equal(ed.text(), `See [${id}] here.`);
  assert.equal(xrefLabel(id, computeNumbers(ed.state.doc)), "Section 2");
  undo(ed.state, ed.dispatch);
  assert.equal(ed.text(), "See Section 2 here.");
  // By its words, headings not numbered
  const two = editor(docOf(p("See ", ref("sec-i"), " here."), ...heads));
  await two.go(two.after("See ￼"));
  await two.backspace("Introduction".length - 1);
  assert.equal(two.text(), "See I here.");
  await two.go(two.after("here"));
  assert.match(two.said[0], /^No heading here reads “I”/);
  await two.go(two.after("See I"));
  await two.backspace();
  assert.equal(two.text(), "See  here.");
  // (all of it gone: other words typed there are words)
  await two.type("trees that grow ");
  assert.equal(two.text(), "See trees that grow  here.");
  assert.deepEqual([two.bad().length, two.said.length], [0, 1]);
  const three = editor(docOf(p("See ", ref("sec-m"), " here."), ...heads));
  await three.go(three.after("See ￼"));
  await three.backspace();
  assert.equal(three.text(), "See Materials and method here.");
  await three.type("s, too");
  assert.equal(three.text(), "See [sec-m], too here.");
  const four = editor(docOf(p("See p. ", ref("sec-i", "page"), " here."), ...heads));
  await four.go(four.after("p. ￼"));
  await four.backspace();
  await four.type("3");
  await four.go(four.after("here"));
  assert.equal(four.text(), "See p. 13 here.");
  assert.match(four.said[0], /^A page number/);
});

test("with Track Changes on: the old reference struck out, the new one put in, linked, the cursor after it; Escape leaves the reference", async () => {
  for (const [from, back, typed, to] of [["tbl-m2", 1, "3", "tbl-m3"], ["eq-m3", 2, "4", "eq-m4"]]) {
    const ed = editor(docOf(p("As (", ref(from), ") here.")), { tracked: true });
    await ed.go(ed.after("(￼"));
    await ed.backspace(back);
    assert.ok(ed.edit(), ed.text());
    await ed.type(typed);
    assert.equal(ed.ahead(), ") he");
    await ed.go(ed.after("here"));
    const refs = [];
    ed.block().forEach((c) => { if (c.type === N.xref) refs.push([c.attrs.target, c.marks.map((m) => m.type.name).join()]); });
    assert.deepEqual(refs, [[from, "deletion"], [to, "insertion"]], ed.text());
    assert.deepEqual(ed.said, []);
    const two = editor(docOf(p("As (", ref(from), ") here.")), { tracked: true });
    await two.go(two.after("(￼"));
    await two.backspace(back);
    await two.type("1");
    await two.escape();
    const left = [];
    two.block().forEach((c) => { if (!c.marks.some((m) => m.type.name === "deletion")) left.push(c.isText ? c.text : c.attrs.target); });
    assert.deepEqual(left, ["As (", from, ") here."]);
  }
});

test("Remove Link: text nothing links again, saved so, till Link to Its Table; an equation's, a list's number and a heading's too", () => {
  style();
  const doc = docOf(p("As ", ref("tbl-s4"), ", ", ref("eq-m2"), ", ", ref("tbl-m1", "plural"), " and ", ref("tbl-m3", "number"), " in ", ref("sec-r"), "."), head("Results", "sec-r"));
  const flat = "As Supplementary Table 4, equation (2), Tables 1 and 3 in Results.";
  let st = EditorState.create({ schema, doc });
  const at = doc.child(0).nodeSize + 1;
  const spots = [];
  doc.child(1).forEach((c, off) => { if (c.type === N.xref) spots.push(at + off); });
  for (const pos of spots.reverse()) st = st.apply(unlinkRef(st, pos));
  assert.equal(shape(st.doc.child(1)), flat);
  const back = pandocToDoc(docToPandoc(st.doc, {})).doc;
  assert.equal(linkPass(EditorState.create({ schema, doc: back }), contextFor(back, JOURNAL)), null);
  // (saved and opened: each still text, and each linked again to its own by the menu)
  st = EditorState.create({ schema, doc: back });
  const app = { view: { get state() { return st; }, dispatch(tr) { st = st.apply(tr); }, focus() {} }, journal: () => JOURNAL, flash: (x) => assert.fail(x) };
  for (const [words, label] of [["Results", "Link to Its Heading"], ["and 3", "Link to Its Table"], ["Tables 1", "Link to Its Table"], ["equation (2", "Link to Its Equation"], ["Supplementary Table 4", "Link to Its Table"]]) {
    const para = st.doc.child(1), s = para.textBetween(0, para.content.size, "", "￼");
    const pos = st.doc.child(0).nodeSize + 1 + s.indexOf(words) + words.length;
    assert.ok(plainRefAt(st.doc, pos), words);
    const items = plainRefMenuItems(app, pos);
    assert.deepEqual(items.map((i) => i.label), [label], words);
    items[0].run();
  }
  assert.equal(shape(st.doc.child(1)), "As [tbl-s4], [eq-m2], [tbl-m1 plural] and [tbl-m3 number] in [sec-r].");
  let marked = false;
  st.doc.child(1).forEach((c) => { if (M.plainref.isInSet(c.marks)) marked = true; });
  assert.equal(marked, false);
  // A table that isn't there: said, and left as text
  let un = EditorState.create({ schema, doc: docOf(p("As ", t("Table 9", "plainref"), " here.")) });
  const res = relinkRef(un, plainRefAt(un.doc, un.doc.child(0).nodeSize + 1 + 5), (d) => contextFor(d, JOURNAL));
  assert.equal(res.linked, false);
  assert.equal(shape(un.apply(res.tr).doc.child(1)), "As Table 9 here.");
});

test("right-click on a reference offers Change Table…, Change Equation… and so on, for its own kind, and Remove Link", () => {
  style();
  const doc = docOf(p(ref("tbl-m2"), ref("tbl-s3"), ref("eq-m1"), ref("sec-r"), ref("fig-m1")), head("Results", "sec-r"));
  const st = EditorState.create({ schema, doc }), asked = [];
  const app = { view: { state: st, focus() {} }, editXref: (pos, opts) => asked.push(opts.only) };
  const at = doc.child(0).nodeSize + 1;
  const items = [0, 1, 2, 3, 4].map((i) => refMenuItems(app, at + i));
  assert.deepEqual(items.map((l) => l.map((x) => x.label)), [
    ["Reference to Table 2", "Change Table…", "Remove Link"], ["Reference to Supplementary Table 3", "Change Table…", "Remove Link"], ["Reference to equation (1)", "Change Equation…", "Remove Link"],
    ["Reference to Results", "Change Heading…", "Remove Link"], ["Reference to Fig. 1", "Change Figure…", "Change Panels…", "Remove Link"]]);
  items.forEach((l) => l[1].run());
  assert.deepEqual(asked, ["table", "table", "equation", "heading", "figure"]);
});

test("with one version shown, a number typed names what has it in that version, as its pages do; the same text with all shown again goes by all", () => {
  style({ headings: true });
  const thesis = schema.marks.version.create({ names: ["Thesis"] });
  const doc = docOf(head("Opening", "sec-o"), N.heading.create({ level: 1, id: "sec-s" }, t("Survey").mark([thesis])), head("Findings", "sec-f"),
    table("tbl-t").mark([thesis]), table("tbl-p"));
  const names = (text) => readRef(doc, text)?.attrs?.target;
  const all = ["sec-s", "sec-f", "tbl-t"];
  try {
    assert.deepEqual([names("Section 2"), names("Section 3"), names("Table 1")], all);
    setShownVersion("Paper");
    assert.deepEqual([names("Section 2"), names("Section 3"), names("Table 1")], ["sec-f", undefined, "tbl-p"]);
    setShownVersion(null);
    assert.deepEqual([names("Section 2"), names("Section 3"), names("Table 1")], all);
  } finally { setShownVersion(null); }
});
