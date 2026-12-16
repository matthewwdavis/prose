// The status bar's count of the part the cursor is in (sectioncount.js): which part that is, and
// how its label reads against the journal's limits
import { test } from "node:test";
import assert from "node:assert/strict";
import { TextSelection, NodeSelection } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { countParts, countRangeFull, countTitle, limitsFor, overLimits } from "../src/wordcount.js";
import { sectionAt, sectionLabel, against, namesMainText } from "../src/sectioncount.js";
import { computeNumbers } from "../src/numbering.js";

const N = schema.nodes;
const t = (s) => schema.text(s);
const p = (s) => N.paragraph.create(null, t(s));
const h = (level, s) => N.heading.create({ level }, t(s));
const many = (n, w) => Array.from({ length: n }, () => w).join(" ");
const fig = (id, cap) => N.figure.create({ id, asset: "a.png", width: 80, height: 40 }, N.figcaption.create(null, t(cap)));
const doc = () => N.doc.create(null, [
  N.title.create(null, t("Leaf shape in a toy orchard")),
  N.abstract.create(null, [p(many(210, "abs"))]),
  h(1, "Introduction"), p(many(12, "intro")), fig("fig-a", many(9, "lega")),
  h(1, "Results"), p(many(20, "res")), h(2, "Growth"), p(many(5, "grow")), fig("fig-b", many(14, "legb")),
  h(1, "Methods"), p(many(30, "meth")),
  h(1, "Acknowledgements"), p("thanks to many people"),
  h(1, "References"),
  N.paragraph.create(null, [t("cited"), N.citation.create({ keys: ["a", "b"] }), N.footnote.create(null, t("a note of five words"))]),
]);
// The cursor in the first text that starts with `text`
const cursor = (d, text) => {
  let at = null;
  d.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith(text)) at = pos + 1; return at === null; });
  return TextSelection.create(d, at);
};
const journal = { limits: { abstract_words: 200, legend_words: 10, references: 50 }, unverified: { limits: { main_text_words: 60, methods_words: 3000 } } };
const label = (d, text, extra = {}) => {
  const rules = extra.rules || {};
  const counts = countParts(d, {}, rules);
  const limits = limitsFor(journal, extra.own || {});
  return sectionLabel(sectionAt(d, extra.sel || cursor(d, text)), counts, limits,
    { doc: d, rules, journal: "Nature", nums: computeNumbers(d), over: extra.noOver ? [] : overLimits(counts, limits) });
};
const withMethods = { methods: true };

test("the part the cursor is in: the title, the abstract, a legend, a footnote, a section by its Heading 1", () => {
  const d = doc();
  assert.equal(sectionAt(d, cursor(d, "Leaf")).kind, "title");
  assert.equal(sectionAt(d, cursor(d, "abs")).kind, "abstract");
  assert.deepEqual(sectionAt(d, cursor(d, "legb")), { kind: "figure", id: "fig-b", supp: false });
  const intro = sectionAt(d, cursor(d, "intro"));
  assert.equal(intro.kind, "section");
  assert.equal(intro.name, "Introduction");
  assert.equal(intro.ordinal, 0);
  // Under a Heading 2: still its Heading 1's section
  const grow = sectionAt(d, cursor(d, "grow"));
  assert.equal(grow.name, "Results");
  assert.equal(grow.ordinal, 1);
  assert.equal(sectionAt(d, cursor(d, "Growth")).name, "Results", "on the Heading 2 itself");
  assert.equal(sectionAt(d, cursor(d, "Results")).name, "Results", "on the Heading 1 itself");
  // A footnote (selected: its own little editor is open)
  let fn = null;
  d.descendants((n, pos) => { if (n.type === N.footnote) fn = pos; return true; });
  assert.equal(sectionAt(d, NodeSelection.create(d, fn)).kind, "footnote");
});

test("the counts per section add up to the main text, and a section's words are its own", () => {
  const c = countParts(doc(), {}, {});
  const by = Object.fromEntries(c.sections.map((s) => [s.name, s]));
  assert.equal(by.Introduction.words, 1 + 12);
  assert.equal(by.Results.words, 1 + 20 + 1 + 5, "the Heading 2 and its text are in Results");
  assert.equal(by.Methods.part, "methods");
  assert.equal(by.Methods.words, 1 + 30);
  assert.equal(by.Acknowledgements.part, "back");
  assert.equal(by.Acknowledgements.words, 4, "its text, not counted in the main text");
  assert.equal(c.main, by.Introduction.words + by.Results.words, "Methods left out: the rules don't say");
  assert.equal(countParts(doc(), {}, withMethods).main, by.Introduction.words + by.Results.words + by.Methods.words);
  assert.equal(c.items.get("fig-a"), 9);
  assert.equal(c.items.get("fig-b"), 14);
});

test("the abstract against its limit, and over it", () => {
  const d = doc();
  const { text, over } = label(d, "abs", { noOver: true });
  assert.equal(text, "Abstract: 210 of 200 words · 10 over · 839 characters");
  assert.equal(over, true);
});

test("a Heading 1 section in the main text: its words, then the main text's against its limit (≈ unconfirmed)", () => {
  const d = doc();
  // main text: Introduction 13 + Results 27 = 40, of ≈60 (Methods left out: the rules don't say)
  assert.equal(label(d, "intro", { noOver: true }).text, "Introduction: 13 words · 83 characters · main text 40 of ≈60");
  // with Methods (a journal that counts them, or the document's switch): + Methods 31 = 71, of ≈60
  assert.equal(label(d, "intro", { noOver: true, rules: withMethods }).text, "Introduction: 13 words · 83 characters · main text 71 of ≈60 · 11 over");
  assert.equal(label(d, "grow", { noOver: true, rules: withMethods }).text, "Results: 27 words · 116 characters · main text 71 of ≈60 · 11 over", "from under its Heading 2");
  // No limit for this document: the main text's total alone
  assert.equal(label(d, "intro", { noOver: true, own: { main_text_words: "" }, rules: withMethods }).text, "Introduction: 13 words · 83 characters · main text 71");
  // Methods: its own limit
  assert.equal(label(d, "meth", { noOver: true, rules: withMethods }).text, "Methods: 31 of ≈3,000 words · 156 characters");
  // Other parts over their limits: how many
  assert.equal(label(d, "intro", { rules: withMethods }).text, "Introduction: 13 words · 83 characters · main text 71 of ≈60 · 11 over · 2 other parts over limit");
});

test("a figure's legend against the legend limit; the references; back matter; a footnote", () => {
  const d = doc();
  assert.equal(label(d, "lega", { noOver: true }).text, "Figure 1 legend: 9 of 10 words · 44 characters");
  assert.equal(label(d, "legb", { noOver: true }).text, "Figure 2 legend: 14 of 10 words · 4 over · 69 characters");
  assert.equal(label(d, "cited", { noOver: true }).text, "References: 2 of 50 references");
  assert.equal(label(d, "thanks", { noOver: true }).text, "Acknowledgements: 4 words · 21 characters");
  let fn = null;
  d.descendants((n, pos) => { if (n.type === N.footnote) fn = pos; return true; });
  assert.equal(label(d, null, { noOver: true, sel: NodeSelection.create(d, fn) }).text, "Footnote 1: 5 words · 20 characters");
});

test("the title's characters against the limit; before any heading the main text's own count", () => {
  const d = doc();
  assert.equal(label(d, "Leaf", { noOver: true, own: { title_chars: 20 } }).text, `Title: 6 words · ${"Leaf shape in a toy orchard".length} of 20 characters · 7 over`);
  assert.equal(label(d, "Leaf", { noOver: true }).text, "Title: 6 words · 27 characters");
  const plain = N.doc.create(null, [p("just a few words here")]);
  assert.equal(label(plain, "just", { noOver: true, own: { main_text_words: "" } }).text, "Main text: 5 words · 21 characters");
});

test("a section's count is shown once counted; until then (headings changed since) it waits", () => {
  const d = doc();
  const counts = countParts(d, {}, {});
  const at = sectionAt(d, cursor(d, "intro"));
  assert.match(sectionLabel(at, counts, {}, {}).text, /^Introduction: 13 words/);
  assert.match(sectionLabel({ ...at, name: "Background" }, counts, {}, {}).text, /^Background: … words/);
  assert.equal(against(1, null), "1 word");
  assert.equal(against(null, { value: 5, from: "journal" }), "… of 5 words");
});

test("the block cache: the same counts as without it, and a block unchanged isn't read again", () => {
  const d = doc();
  const cache = new WeakMap();
  const a = countParts(d, {}, {}, { cache }), b = countParts(d, {}, {});
  for (const k of ["main", "methods", "abstract", "summary", "total", "references", "legend", "figures"]) assert.equal(a[k], b[k], k);
  assert.deepEqual(a.sections.map((s) => s.words), b.sections.map((s) => s.words));
  // An edit in Results: the other blocks are the same objects, found in the cache
  assert.equal(d.child(6).textContent.slice(0, 3), "res");
  const d2 = d.copy(d.content.replaceChild(6, p(many(22, "res"))));
  let reads = 0;
  const counting = new Proxy(cache, { get: (o, k) => (k === "set" ? (n, v) => { reads++; return o.set(n, v); } : o[k].bind(o)) });
  const c2 = countParts(d2, {}, {}, { cache: counting });
  assert.equal(reads, 1, "only the paragraph typed in");
  assert.equal(c2.sections.find((s) => s.name === "Results").words, 1 + 22 + 1 + 5);
  assert.equal(c2.total, countParts(d2, {}, {}).total);
});

// (22 Nov 2026: a real draft has a Heading 1 "Main text" over Results and Discussion, and the
// status bar there read "Main text: 6,0xx words · main text 8,5xx": two different main-text counts)
test("a heading named Main text: the main text's count, as Word Count's row has it, then that heading's own words", () => {
  const d = N.doc.create(null, [
    h(1, "Main text"), p(many(20, "res")), h(3, "Discussion"), p(many(5, "disc")),
    h(1, "Materials and Methods"), p(many(30, "meth")),
  ]);
  // (26 Nov 2026: the rules not saying, as bioRxiv's don't, Methods are left out: the heading's own count)
  const plain = countParts(d, {}, {});
  assert.equal(plain.main, 1 + 1 + 20 + 1 + 5);
  assert.equal(label(d, "res", { noOver: true, own: { main_text_words: "" } }).text, `Main text: 28 words · ${plain.chars.main.spaces} characters`);
  const c = countParts(d, {}, withMethods);
  assert.equal(c.main, 1 + 1 + 20 + 1 + 5 + 3 + 30, "with Methods, as the journal counts them");
  const text = label(d, "res", { noOver: true, own: { main_text_words: "" }, rules: withMethods }).text;
  assert.equal(text, `Main text: ${c.main} words · ${c.chars.main.spaces} characters · 28 words under this heading`);
  assert.equal((text.match(/main text/gi) || []).length, 1, "one main-text count");
  // (no Methods: the same count, said once)
  const only = N.doc.create(null, [h(1, "Main text"), p(many(4, "res"))]);
  assert.equal(label(only, "res", { noOver: true, own: { main_text_words: "" } }).text, "Main text: 6 words · 24 characters");
  assert.ok(namesMainText("Main text") && namesMainText("Main") && namesMainText("2. Main Body") && !namesMainText("Main results"));
});

test("characters with spaces and without, for every part; a citation left out takes its space with it", () => {
  const d = doc();
  const c = countParts(d, {}, {});
  assert.deepEqual(c.chars.abstract, { spaces: 839, nospaces: 630 });
  assert.deepEqual(c.chars.title, { spaces: 27, nospaces: 22 });
  assert.equal(c.chars.main.spaces, 83 + 116, "Introduction and Results (Methods left out)");
  assert.equal(countParts(d, {}, { methods: true }).chars.main.spaces, 83 + 116 + 156);
  assert.deepEqual(c.chars.legend, { spaces: 69, nospaces: 56 }, "the longest legend's");
  const cited = N.doc.create(null, [N.paragraph.create(null, [t("Leaves fall "), N.citation.create({ keys: ["a"] }), t(". So (Smith et al., 2020) do trees.")])]);
  assert.deepEqual(countParts(cited, {}, {}).chars.main, { spaces: "Leaves fall. So do trees.".length, nospaces: "Leavesfall.Sodotrees.".length });
});

test("the status bar, Word Count, the title's badge and a selection agree: the whole document selected is the whole count; the title selected is its badge's", () => {
  const br = N.hard_break.create(), eq = N.math_inline.create({ tex: "x^2" });
  const d = N.doc.create(null, [
    N.title.create(null, [t("Leaf"), br, t("shape of "), eq, t(" trees")]),
    h(1, "Introduction"), N.paragraph.create(null, [t("Two"), br, t("lines "), N.citation.create({ keys: ["a"] }), t(" and "), eq, t(".")]),
    N.figure.create({ id: "f", asset: "a.png", width: 80, height: 40 }, N.figcaption.create(null, t("A legend here"))),
  ]);
  const c = countParts(d, {}, {});
  const all = countRangeFull(d, [{ from: 0, to: d.content.size }]);
  assert.equal(all.words, c.total);
  assert.deepEqual(all.chars, c.chars.total);
  const tn = d.child(0);
  const sel = countRangeFull(d, [{ from: 1, to: 1 + tn.content.size }]);
  const badge = countTitle(tn);
  assert.equal(sel.words, badge.words, "a line break is a space; an equation its characters");
  assert.equal(sel.chars.spaces, badge.chars);
  assert.equal(badge.words, 5);
});
