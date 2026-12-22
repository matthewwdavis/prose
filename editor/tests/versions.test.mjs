// Versions (View ▸ Version, Format ▸ Version), like LaTeX's \iftoggle: text, or a whole figure, in
// only some versions ("Paper", "Thesis"). With one version shown, what isn't in it is as if left out:
// no number, not counted, not on the pages or in an export; text in no version is left out.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection, NodeSelection } from "prosemirror-state";
import { suggestChanges, suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "../src/schema.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { computeNumbers, rememberNumbers, resetXrefMemory, standingTarget, xrefLabel } from "../src/numbering.js";
import { countParts, countRange } from "../src/wordcount.js";
import { withoutLeftOut, printedDoc, sourceOf, leftOut } from "../src/leaveout.js";
import { setShownVersion, shownVersion, resolveVersion, versionsOf, hasVersionMarks, viewOf, namesUsed } from "../src/versionmarks.js";
import { setVersions, versionTarget, versionState, renameVersions, versionDecorations, tidyVersions } from "../src/versions.js";

const N = schema.nodes, M = schema.marks, LO = M.leftout.create();
const only = (...names) => M.version.create({ names });
const t = (s, marks = []) => schema.text(s, marks);
const p = (...kids) => N.paragraph.create(null, kids.map((k) => (typeof k === "string" ? t(k) : k)));
const fig = (id, cap) => N.figure.create({ id, asset: `${id}.pdf`, width: 80, height: 40 }, N.figcaption.create(null, t(cap)));
const doc = (...blocks) => N.doc.create(null, [N.title.create(null, t("Shade")), ...blocks]);
const ALL = ["Paper", "Thesis"];
const run = (state, cmd) => { let s = state; const ok = cmd(s, (tr) => { s = s.apply(tr); }); return { s, ok }; };
const at = (state, from, to = from) => state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to)));
const posOf = (d, text) => { let found = -1; d.descendants((n, pos) => { if (found < 0 && n.isText && n.text.includes(text)) found = pos + n.text.indexOf(text); return found < 0; }); return found; };
// (the version names on the text at a place)
const namesAt = (d, text) => { const a = posOf(d, text); return versionsOf(d.nodeAt(a)); };
const plain = (d) => { const out = []; d.descendants((n) => { if (n.isText) out.push(n.text); return true; }); return out.join("|"); };

afterEach(() => setShownVersion(null));

test("Only in Thesis: the paragraph the cursor is in, exactly the selection, a whole figure from its legend; In Every Version takes it off", () => {
  const d = doc(p("Roots grew in shade."), p("Shoots grew in sun."), fig("fig-a", "Shoot counts."));
  let s = EditorState.create({ schema, doc: d });
  // (the cursor in a paragraph: all of it)
  s = at(s, posOf(s.doc, "grew in shade"));
  let r = run(s, setVersions(["Thesis"], ALL));
  assert.ok(r.ok);
  assert.deepEqual(namesAt(r.s.doc, "Roots grew"), ["Thesis"]);
  assert.equal(namesAt(r.s.doc, "Shoots grew"), null, "the next paragraph untouched");
  // (a selection: just that)
  let s2 = at(r.s, posOf(r.s.doc, "in sun"), posOf(r.s.doc, "in sun") + 6);
  r = run(s2, setVersions(["Paper"], ALL));
  assert.deepEqual(namesAt(r.s.doc, "in sun"), ["Paper"]);
  assert.equal(namesAt(r.s.doc, "Shoots grew "), null);
  // (the cursor in a legend: the whole figure, the mark on the figure)
  s2 = at(r.s, posOf(r.s.doc, "counts"));
  r = run(s2, setVersions(["Thesis"], ALL));
  let figPos = -1;
  r.s.doc.descendants((n, pos) => { if (n.type === N.figure) figPos = pos; return true; });
  assert.deepEqual(versionsOf(r.s.doc.nodeAt(figPos)), ["Thesis"]);
  // (a figure selected; every version: the mark off)
  s2 = r.s.apply(r.s.tr.setSelection(NodeSelection.create(r.s.doc, figPos)));
  r = run(s2, setVersions(null, ALL));
  assert.equal(versionsOf(r.s.doc.nodeAt(figPos)), null);
  // (both versions ticked is every version: no mark)
  s2 = at(r.s, posOf(r.s.doc, "Roots"));
  r = run(s2, setVersions(["Paper", "Thesis"], ALL));
  assert.equal(namesAt(r.s.doc, "Roots grew"), null);
  // (in none is Leave Out's to do)
  assert.equal(setVersions([], ALL)(s2, null), false);
});

test("text left out, put in a version, is put back in; an empty paragraph: the next words typed are in it", () => {
  const d = doc(p(t("Gone for now.", [LO])), p());
  let s = EditorState.create({ schema, doc: d });
  s = at(s, posOf(s.doc, "Gone"));
  let r = run(s, setVersions(["Paper"], ALL));
  assert.deepEqual(namesAt(r.s.doc, "Gone"), ["Paper"]);
  assert.ok(!leftOut(r.s.doc.nodeAt(posOf(r.s.doc, "Gone"))), "put back in");
  const empty = r.s.doc.content.size - 1;
  r = run(at(r.s, empty), setVersions(["Thesis"], ALL));
  assert.ok(r.ok && versionTarget(at(r.s, empty)).stored);
  const typed = r.s.apply(r.s.tr.insertText("New words"));
  assert.deepEqual(namesAt(typed.doc, "New words"), ["Thesis"]);
});

test("which versions the selection is in: the right-click menu's ticks", () => {
  const d = doc(p(t("Both.")), p(t("Thesis only.", [only("Thesis")])), p(t("Out.", [LO])), p(t("Mixed ", [only("Paper")]), t("words", [only("Paper", "Thesis")])));
  let s = EditorState.create({ schema, doc: d });
  assert.deepEqual(versionState(at(s, posOf(s.doc, "Both")), ALL), { every: true, none: false, in: ALL });
  assert.deepEqual(versionState(at(s, posOf(s.doc, "only")), ALL), { every: false, none: false, in: ["Thesis"] });
  assert.equal(versionState(at(s, posOf(s.doc, "Out")), ALL).none, true);
  assert.deepEqual(versionState(at(s, posOf(s.doc, "Mixed")), ALL).in, ["Paper"]);
});

test("the document as a version prints: the other versions' text left out, no version marks left, its positions the same", () => {
  const d = doc(p(t("Shared "), t("paper words", [only("Paper")]), t(" thesis words", [only("Thesis")])), fig("fig-a", "A.").mark([only("Thesis")]));
  assert.ok(hasVersionMarks(d));
  assert.deepEqual(namesUsed(d), ["Paper", "Thesis"]);
  const paper = resolveVersion(d, "Paper");
  assert.equal(paper.content.size, d.content.size);
  assert.ok(!hasVersionMarks(paper));
  assert.ok(leftOut(paper.nodeAt(posOf(paper, "thesis words"))) && !leftOut(paper.nodeAt(posOf(paper, "paper words"))));
  let figPos = -1;
  paper.descendants((n, pos) => { if (n.type === N.figure) figPos = pos; return true; });
  assert.ok(leftOut(paper.nodeAt(figPos)), "the thesis's figure left out of the paper");
  // (all versions: every word, the marks gone)
  const all = resolveVersion(d, null);
  assert.ok(!hasVersionMarks(all) && !leftOut(all.nodeAt(posOf(all, "thesis words"))) && !leftOut(all.nodeAt(figPos)));
  assert.equal(resolveVersion(d, "Paper"), paper, "kept, not worked out again");
  // (the counts and numbers in the window: the version shown)
  assert.equal(viewOf(d), d);
  setShownVersion("Thesis");
  assert.equal(shownVersion(), "Thesis");
  assert.ok(leftOut(viewOf(d).nodeAt(posOf(d, "paper words"))));
});

test("the pages and every export: the version shown's text only, in no Span.version; its document behind it", () => {
  const d = doc(p(t("Shared "), t("Zanzibar", [only("Paper")]), t(" Quixote", [only("Thesis")]), t(" end.")), fig("fig-a", "Xylophone.").mark([only("Thesis")]), fig("fig-b", "Kept."));
  setShownVersion("Paper");
  const lo = withoutLeftOut(d);
  const json = JSON.stringify(docToPandoc(lo.doc, {}, { leaveOut: true }));
  assert.ok(json.includes("Zanzibar") && !json.includes("Quixote") && !json.includes("Xylophone") && !json.includes('"version"'));
  assert.equal(sourceOf(lo.doc), d, "worked out from the document itself");
  // (the pages: the same positions, the thesis's words not there)
  const printed = printedDoc(d);
  assert.equal(sourceOf(printed), d);
  const pages = docToPandoc(printed, {}, { leaveOut: true, markers: true });
  assert.ok(!JSON.stringify(pages.pandoc).includes("Quixote") && !JSON.stringify(pages.pandoc).includes('"version"'));
  setShownVersion("Thesis");
  const thesis = JSON.stringify(docToPandoc(withoutLeftOut(d).doc, {}, { leaveOut: true }));
  assert.ok(!thesis.includes("Zanzibar") && thesis.includes("Quixote") && thesis.includes("Xylophone"));
  // (all versions: everything, still no version marks)
  setShownVersion(null);
  const all = withoutLeftOut(d);
  assert.ok(!hasVersionMarks(all.doc));
  const both = JSON.stringify(docToPandoc(all.doc, {}, { leaveOut: true }));
  assert.ok(both.includes("Zanzibar") && both.includes("Quixote"));
});

test("with a version shown, what's in other versions only takes no number and isn't counted; a reference to it shows ??", () => {
  const ref = N.xref.create({ target: "fig-a" });
  const d = doc(N.heading.create({ level: 1 }, t("Results")), p(t("See "), ref, t(". Shared words here.")),
    p(t("Five thesis words go here.", [only("Thesis")])), fig("fig-a", "A.").mark([only("Thesis")]), fig("fig-b", "B."),
    p(t("cited "), N.citation.create({ keys: ["smith"] }, null, [only("Thesis")]), t(" "), N.citation.create({ keys: ["lee"] })));
  resetXrefMemory({}, {});
  let nums = computeNumbers(d);
  assert.equal(nums.fig.get("fig-a"), 1);
  assert.equal(nums.fig.get("fig-b"), 2);
  const allWords = countParts(d, {}, {}).main;
  setShownVersion("Paper");
  nums = computeNumbers(d);
  rememberNumbers(nums);
  assert.equal(nums.fig.has("fig-a"), false);
  assert.equal(nums.fig.get("fig-b"), 1);
  assert.equal(nums.cite.has("smith"), false);
  assert.equal(nums.cite.get("lee"), 1);
  assert.equal(standingTarget("fig-a", nums), null, "never Fig. 1 (fig-b)");
  assert.equal(xrefLabel("fig-a", nums), "Fig. ??");
  // (the words: five fewer, and the reference reads "Fig. ??", one word less)
  assert.equal(countParts(d, {}, {}).main, allWords - 5 - 1);
  // (the words selected: those shown)
  const a = posOf(d, "Five"), b = posOf(d, "go here.") + 8;
  assert.equal(countRange(d, [{ from: a, to: b }]), 0);
  setShownVersion("Thesis");
  nums = computeNumbers(d);
  assert.equal(nums.fig.get("fig-a"), 1);
  assert.equal(xrefLabel("fig-a", nums), "Fig. 1");
  assert.equal(countRange(d, [{ from: a, to: b }]), 5);
  resetXrefMemory({}, {});
});

test("saved: Span.version and Div.version with the versions' names, read back the same", () => {
  const d = doc(p(t("The cat "), t("sat", [only("Thesis"), M.strong.create()]), t(" on the "), t("mat", [only("Paper", "Thesis")]), t(".")),
    p(t("All of it.", [only("Paper")])), fig("fig-a", "Shade.").mark([only("Thesis")]), p(t("Out and thesis.", [LO, only("Thesis")])),
    p(t("Code: "), t("x <- 1", [M.code.create(), only("Paper")])));
  const saved = docToPandoc(d, {});
  const json = JSON.stringify(saved);
  assert.ok(json.includes('"version"') && json.includes('[\\"Paper\\",\\"Thesis\\"]'));
  assert.ok(saved.blocks.some((b) => b.t === "Div" && b.c[0][1].includes("version")), "a whole figure in a Div.version");
  const back = pandocToDoc(saved).doc;
  assert.ok(back.eq(d), "the same document back");
});

test("a version renamed or deleted: the text follows; text only in a deleted one is left out, kept", () => {
  const d = doc(p(t("Paper words.", [only("Paper")])), p(t("Thesis words.", [only("Thesis")])), p(t("Both.", [only("Paper", "Thesis")])),
    fig("fig-a", "A.").mark([only("Thesis")]));
  const s = EditorState.create({ schema, doc: d });
  // (Thesis renamed Dissertation)
  let tr = renameVersions(s, { Thesis: "Dissertation" }, [], ["Paper", "Dissertation"]);
  assert.deepEqual(namesAt(tr.doc, "Thesis words"), ["Dissertation"]);
  assert.equal(namesAt(tr.doc, "Both"), null, "in both, which is every version");
  // (Thesis deleted)
  tr = renameVersions(s, {}, ["Thesis"], ["Paper"]);
  const gone = tr.doc.nodeAt(posOf(tr.doc, "Thesis words"));
  assert.ok(leftOut(gone) && !versionsOf(gone), "left out");
  assert.equal(namesAt(tr.doc, "Paper words"), null, "the only version left: every version");
  let figPos = -1;
  tr.doc.descendants((n, pos) => { if (n.type === N.figure) figPos = pos; return true; });
  assert.ok(leftOut(tr.doc.nodeAt(figPos)));
  assert.ok(plain(tr.doc).includes("Thesis words"), "kept");
});

test("how it looks: the names beside each paragraph with text in some versions; outside the version shown, greyed; a figure faded", () => {
  const d = doc(p(t("Kept.")), p(t("a "), t("b", [only("Thesis")])), fig("fig-a", "Shade.").mark([only("Thesis")]), p(t("c", [only("Paper")])));
  let found = versionDecorations(d, null).find();
  const tags = found.filter((x) => x.spec && String(x.spec.key).startsWith("version-tag:"));
  assert.deepEqual(tags.map((x) => x.spec.key), ["version-tag:Thesis", "version-tag:Thesis", "version-tag:Paper"]);
  assert.ok(!found.some((x) => x.type.attrs && /version-out/.test(x.type.attrs.class || "")), "all shown: nothing greyed");
  found = versionDecorations(d, "Paper").find();
  const greyed = found.filter((x) => x.type.attrs && x.type.attrs.class === "version-out");
  assert.equal(greyed.length, 1);
  assert.ok(found.some((x) => x.type.attrs && x.type.attrs.class === "version-out-block"), "the thesis's figure faded");
  assert.equal(versionDecorations(doc(p("Nothing here.")), "Paper").find().length, 0);
  // (a footnote is greyed itself, by a decoration on the node: one over a stretch reaches only its words)
  const note = N.footnote.create(null, t("Twice."), [only("Thesis")]);
  const over = versionDecorations(doc(p("Counted", note)), "Paper").find().filter((x) => x.type.attrs && x.type.attrs.class === "version-out");
  assert.deepEqual(over.map((x) => [!!x.inline, x.to - x.from]), [[false, note.nodeSize]]);
});

test("with Track Changes on, putting words in a version is tracked as other formatting is", () => {
  const d = doc(p("Roots grew in shade."));
  let s = EditorState.create({ schema, doc: d, plugins: [suggestChanges()] });
  s = s.apply(s.tr.setMeta(suggestChangesKey, { enabled: true }));
  s = at(s, posOf(s.doc, "grew"), posOf(s.doc, "grew") + 4);
  const r = run(s, setVersions(["Thesis"], ALL));
  assert.ok(r.ok);
  let tracked = false;
  r.s.doc.descendants((n) => { if (n.marks.some((m) => m.type.name === "insertion" || m.type.name === "deletion" || m.type.name === "modification")) tracked = true; return true; });
  assert.ok(tracked);
});

test("the versions as saved, tidied: names unique, the one shown kept only if it's there", () => {
  assert.equal(tidyVersions(null), null);
  assert.equal(tidyVersions({ list: [] }), null);
  assert.deepEqual(tidyVersions({ list: [{ name: " Paper ", journal: "nature" }, { name: "Paper" }, { name: "" }, { name: "Thesis", journal: 3 }], shown: "Gone", all: "nature" }),
    { list: [{ name: "Paper", journal: "nature" }, { name: "Thesis", journal: null }], shown: null, all: "nature" });
  assert.equal(tidyVersions({ list: [{ name: "Thesis" }], shown: "Thesis" }).shown, "Thesis");
});

// In the window too (versions "Not done"): with a version shown, a numbered list skips the items not
// in it, the reference list has only its references, and a tag too long for its margin is shortened
test("a numbered list in the window counts only the version shown's items", async () => {
  const { leaveOutDecorations } = await import("../src/leaveout.js");
  const li = (...kids) => N.list_item.create(null, [p(...kids)]);
  const d = doc(N.ordered_list.create(null, [li("One"), li(t("Two", [only("Thesis")])), li("Three")]));
  const decos = () => leaveOutDecorations(d).find().map((x) => [x.from, x.type.attrs.class || null, x.type.attrs.value || null]);
  assert.deepEqual(decos(), [], "all versions: numbered as typed");
  setShownVersion("Paper");
  const two = posOf(d, "Two") - 2, three = posOf(d, "Three") - 2;
  assert.deepEqual(decos(), [[two, "version-out-item", null], [three, null, "2"]]);
  setShownVersion("Thesis");
  assert.deepEqual(decos(), []);
});

test("the reference list in the window: only the version shown's citations", async () => {
  const { citedInOrder } = await import("../src/refs.js");
  const { outOfShown } = await import("../src/versionmarks.js");
  const d = doc(p(t("cited "), N.citation.create({ keys: ["smith"] }, null, [only("Thesis")]), t(" "), N.citation.create({ keys: ["lee"] })),
    p(t("Only in the thesis ", [only("Thesis")]), N.citation.create({ keys: ["kim"] }, null, [only("Thesis")])),
    p(t("left out "), N.citation.create({ keys: ["out"] }, null, [LO])));
  assert.equal(outOfShown(d), null);
  assert.deepEqual(citedInOrder(d, outOfShown(d)).keys, ["smith", "lee", "kim", "out"]);
  setShownVersion("Paper");
  assert.deepEqual(citedInOrder(d, outOfShown(d)).keys, ["lee"], "text left out is in no version, so not in the one shown");
  setShownVersion("Thesis");
  assert.deepEqual(citedInOrder(d, outOfShown(d)).keys, ["smith", "lee", "kim"]);
});

test("a version tag shortened for a narrow margin: each name's shortest beginning no other version shares", async () => {
  const { shortNames } = await import("../src/versions.js");
  assert.deepEqual(shortNames(["Paper", "Thesis"]), ["P", "T"]);
  assert.deepEqual(shortNames(["Paper"], ["Paper", "Proposal", "Thesis"]), ["Pa"]);
  assert.deepEqual(shortNames(["Thesis", "Proposal"], ["Paper", "Proposal", "Thesis"]), ["T", "Pr"]);
  assert.deepEqual(shortNames(["Draft", "Draft 2"]), ["Draft", "Draft "]);
});
