// With one version shown (View ▸ Version), the window agrees with that version's pages: headings,
// supplementary notes, the Contents and the lists of figures and tables, abbreviations' first uses and
// the references count only what the version contains. It's a view: what a save writes is the same
// whichever is shown.
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { docToPandoc } from "../src/pandoc.js";
import { computeNumbers } from "../src/numbering.js";
import { headingNumbers } from "../src/headings.js";
import { setShownVersion, outOfShown } from "../src/versionmarks.js";
import { citedInOrder } from "../src/refs.js";
import { definitions, expansions, abbreviationList } from "../src/abbrev.js";
import { supplementPlugin, supplementKey } from "../src/supplement.js";
import { tocEntries } from "../src/toclist.js";

const N = schema.nodes, M = schema.marks, LO = M.leftout.create();
const only = (...names) => M.version.create({ names });
const t = (s, marks = []) => schema.text(s, marks);
const p = (...kids) => N.paragraph.create(null, kids.map((k) => (typeof k === "string" ? t(k) : k)));
const h = (level, text, marks = [], attrs = {}) => N.heading.create({ level, ...attrs }, Array.isArray(text) ? text : t(text, marks));
const fig = (id, cap, marks = []) => N.figure.create({ id, asset: `${id}.pdf`, width: 80, height: 40 }, N.figcaption.create(null, t(cap)), marks);
const cite = (key, marks = []) => N.citation.create({ keys: [key] }, null, marks);
const doc = (...blocks) => N.doc.create(null, [N.title.create(null, t("Shade")), ...blocks]);
const numbered = (d) => { const nums = headingNumbers(d), out = []; d.descendants((n, pos) => { if (n.type === N.heading) out.push(`${nums.get(pos) || "-"} ${n.textContent}`); return true; }); return out; };

afterEach(() => setShownVersion(null));

test("headings: one in another version only takes no number, and those after it number on, as cross-references to them do", () => {
  const d = doc(h(1, "Introduction"), h(1, "Survey", [only("Thesis")]), h(2, "Sites", [only("Thesis")]), h(1, "Results", [], { id: "sec-res" }), h(2, "Growth"), h(1, "Old", [LO]), h(1, "Outlook"));
  const all = ["1 Introduction", "2 Survey", "2.1 Sites", "3 Results", "3.1 Growth", "- Old", "4 Outlook"];
  assert.deepEqual(numbered(d), all);
  setShownVersion("Paper");
  assert.deepEqual(numbered(d), ["1 Introduction", "- Survey", "- Sites", "2 Results", "2.1 Growth", "- Old", "3 Outlook"]);
  setShownVersion("Thesis");
  assert.deepEqual(numbered(d), all);
});

test("the Contents and the List of Figures in the text: the version shown's headings and figures, with its numbers and words", () => {
  const d = doc(h(1, "Introduction"), h(1, "Survey", [only("Thesis")]), h(1, [t("Results"), t(" of the survey", [only("Thesis")])]),
    fig("fig-a", "Sites.", [only("Thesis")]), fig("fig-b", "Shoots."));
  const list = (kind) => tocEntries(d, kind, { numbered: true, nums: computeNumbers(d) }).map((e) => `${e.num} ${e.text}`);
  assert.deepEqual(list("contents"), ["1 Introduction", "2 Survey", "3 Results of the survey"]);
  assert.equal(list("figures").length, 2);
  setShownVersion("Paper");
  assert.deepEqual(list("contents"), ["1 Introduction", "2 Results"]);
  const figs = list("figures");
  assert.equal(figs.length, 1);
  assert.match(figs[0], /1 Shoots\.$/);
});

test("abbreviations: spelled out at the first use in the version shown; the list has only its own", () => {
  const defs = definitions([{ short: "SNP", long: "single-nucleotide polymorphism" }, { short: "QTL", long: "quantitative trait locus" }]);
  const d = doc(p(t("The SNP and the QTL. ", [only("Thesis")]), t("The SNP here. ")), p("An SNP again, and an SNP."));
  const first = () => expansions(d, defs).filter((e) => e.kind === "first").map((e) => d.textBetween(e.from - 4, e.to + 5));
  assert.deepEqual(first(), ["The SNP and "]);
  assert.deepEqual(abbreviationList(d, defs).map(([a]) => a), ["QTL", "SNP"]);
  setShownVersion("Paper");
  assert.deepEqual(first(), ["The SNP here"]);
  assert.deepEqual(abbreviationList(d, defs).map(([a]) => a), ["SNP"]);
});

test("Supplementary Notes: labelled in the version shown's count", () => {
  const d = doc(p("Text."), N.supplement.create(null, [h(1, "Sampling", [only("Thesis")]), p("One."), h(1, "Statistics"), p("Two.")]));
  const labels = () => {
    const st = EditorState.create({ schema, doc: d, plugins: [supplementPlugin()] });
    return supplementKey.getState(st).find().map((x) => [d.nodeAt(x.from).textContent, x.type.attrs["data-note"].replace(/\D/g, "")]);
  };
  assert.deepEqual(labels(), [["Sampling", "1"], ["Statistics", "2"]]);
  setShownVersion("Paper");
  assert.deepEqual(labels(), [["Statistics", "1"]]);
});

test("the references of the version shown: text left out is in no version, so its references aren't listed with one shown", () => {
  const d = doc(p(t("a "), cite("out", [LO])), p(t("b "), cite("smith", [only("Thesis")])), p(t("c "), cite("lee")));
  assert.deepEqual(citedInOrder(d, outOfShown(d)).keys, ["out", "smith", "lee"]);
  setShownVersion("Paper");
  assert.deepEqual(citedInOrder(d, outOfShown(d)).keys, ["lee"]);
  assert.equal(computeNumbers(d).cite.get("lee"), 1, "numbered in the list as in the text");
  setShownVersion("Thesis");
  assert.deepEqual(citedInOrder(d, outOfShown(d)).keys, ["smith", "lee"]);
  // (a document with nothing marked for a version: the same)
  const plain = doc(p(t("a "), cite("out", [LO])), p(t("c "), cite("lee")));
  assert.deepEqual(citedInOrder(plain, outOfShown(plain)).keys, ["lee"]);
});

test("what a save writes is the same whichever version is shown", () => {
  const li = (...kids) => N.list_item.create(null, [p(...kids)]);
  const d = doc(h(1, "Introduction"), h(1, "Survey", [only("Thesis")], { id: "sec-s" }), p(t("Seen "), cite("smith", [only("Thesis")]), t(" in "), N.xref.create({ target: "fig-b", form: "label" }), N.xref.create({ target: "fig-a", form: "label" })),
    N.ordered_list.create(null, [li(t("One", [only("Thesis")])), li("Two")]), fig("fig-a", "Sites.", [only("Thesis")]), fig("fig-b", "Shoots."));
  const saved = () => JSON.stringify(docToPandoc(d, { keywords: "x" }));
  const all = saved();
  for (const v of ["Paper", "Thesis", null]) { setShownVersion(v); assert.equal(saved(), all, String(v)); }
});
