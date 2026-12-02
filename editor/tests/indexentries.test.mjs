// Index entries (Insert ▸ Index Entry) and the index (Insert ▸ Index): this use or every use of the
// words, sub-entries, kept in the saved file, listed in order with their pages, none from left-out text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { docToPandoc, pandocToDoc } from "../src/pandoc.js";
import { withoutLeftOut } from "../src/leaveout.js";
import {
  entryWords, usesOf, markEntries, unmarkEntry, entriesAt, entryUses, indexList, pageList, letterOf, compareTerms, tidyTerm,
} from "../src/indexentries.js";

const N = schema.nodes, M = schema.marks;
const t = (s, marks = []) => schema.text(s, marks);
const p = (...kids) => N.paragraph.create(null, kids.map((k) => (typeof k === "string" ? t(k) : k)));
const doc = (...blocks) => N.doc.create(null, [N.title.create(null, t("Roots in the shade")), ...blocks]);
const posOf = (d, text, nth = 0) => {
  let found = -1, k = 0;
  d.descendants((n, pos) => {
    if (found >= 0 || !n.isText) return found < 0;
    let i = n.text.indexOf(text);
    while (i >= 0) { if (k++ === nth) { found = pos + i; break; } i = n.text.indexOf(text, i + 1); }
    return found < 0;
  });
  return found;
};
const state = (d, from, to = from) => {
  const s = EditorState.create({ schema, doc: d });
  return s.apply(s.tr.setSelection(TextSelection.create(s.doc, from, to)));
};
const plain = (inls) => inls.map((i) => (i.t === "Str" ? i.c : i.t === "Space" ? " " : i.t === "Span" ? plain(i.c[1]) : Array.isArray(i.c) ? plain(i.c) : "")).join("");
const spans = (pd) => {
  const out = [];
  const walk = (x) => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== "object") return;
    if (x.t === "Span" && x.c[0][1].includes("indexentry")) out.push({ ...Object.fromEntries(x.c[0][2]), words: plain(x.c[1]) });
    Object.values(x).forEach(walk);
  };
  walk(pd.blocks);
  return out;
};

test("The words an entry is for: the selection without its spaces, or the word at the cursor", () => {
  const d = doc(p("Roots of Arabidopsis thaliana grew."));
  const a = posOf(d, "Arabidopsis");
  assert.deepEqual(entryWords(state(d, a - 1, a + "Arabidopsis thaliana".length + 1)), { from: a, to: a + 20, text: "Arabidopsis thaliana" });
  assert.equal(entryWords(state(d, a + 3)).text, "Arabidopsis");
  assert.equal(entryWords(state(d, posOf(d, " grew"))).text, "thaliana", "the word just before the cursor");
  const blank = doc(p("  "));
  assert.equal(entryWords(state(blank, blank.child(0).nodeSize + 2)), null);
});

test("Every use: whole words, any capitals, not in the title, a code box, the supplement or left-out text", () => {
  const LO = M.leftout.create();
  const d = doc(p("DNA methylation varies. Methylation of DNA too; methylations aren't counted."),
    p(t("DNA methylation", [LO]), t(" here is left out.")),
    N.code_block.create(null, t("dna methylation")),
    p("dna  methylation with two spaces."),
    N.supplement.create(null, [p("DNA methylation in the supplement.")]));
  const uses = usesOf(d, "DNA methylation");
  assert.equal(uses.length, 2);
  assert.equal(d.textBetween(uses[0].from, uses[0].to), "DNA methylation");
  assert.equal(d.textBetween(uses[1].from, uses[1].to), "dna  methylation");
  assert.equal(usesOf(d, "methylation").length, 3, "\"methylations\" isn't a use of \"methylation\"");
  assert.deepEqual(usesOf(d, "  "), []);
});

test("Marking this use, every use and a sub-entry; the same entry isn't marked twice; taken off again", () => {
  let d = doc(p("DNA methylation varies. DNA methylation again."));
  let s = state(d, posOf(d, "DNA"), posOf(d, "DNA") + 15);
  s = s.apply(markEntries(s, [{ from: s.selection.from, to: s.selection.to }], "DNA methylation"));
  assert.deepEqual(entriesAt(s, posOf(s.doc, "DNA") + 2, posOf(s.doc, "DNA") + 2), [{ term: "DNA methylation", sub: "" }]);
  assert.deepEqual(entriesAt(s, posOf(s.doc, "DNA", 1) + 2, posOf(s.doc, "DNA", 1) + 2), []);
  // (every use, with a sub-entry as well: two entries on the same words)
  s = s.apply(markEntries(s, usesOf(s.doc, "DNA methylation"), "  methylation ", " DNA "));
  assert.equal(entryUses(s.doc).length, 3);
  assert.deepEqual(entriesAt(s, posOf(s.doc, "DNA") + 2, posOf(s.doc, "DNA") + 2).map((e) => `${e.term}/${e.sub}`).sort(), ["DNA methylation/", "methylation/DNA"]);
  // (again: nothing new)
  const again = markEntries(s, usesOf(s.doc, "DNA methylation"), "methylation", "DNA");
  assert.equal(again ? s.apply(again).doc.eq(s.doc) : true, true);
  // (this use taken off, by a cursor inside it; then every use)
  const one = unmarkEntry(s, "methylation", "DNA", posOf(s.doc, "DNA", 1) + 5);
  s = s.apply(one);
  assert.equal(entryUses(s.doc).filter((u) => u.term === "methylation").length, 1);
  s = s.apply(unmarkEntry(s, "methylation", "DNA"));
  assert.deepEqual(entryUses(s.doc).map((u) => u.term), ["DNA methylation"]);
  assert.equal(markEntries(s, [], "x"), null);
  assert.equal(markEntries(s, [{ from: 2, to: 4 }], "  "), null);
});

test("Kept in the saved file: Span.indexentry with term and sub, read back the same; formatting inside one entry stays one Span", () => {
  const IE = (term, sub = "") => M.indexentry.create({ term, sub });
  const d = doc(p("We studied ", t("DNA ", [IE("DNA methylation")]), t("methylation", [IE("DNA methylation"), M.em.create()]), t(" and ", []),
    t("auxin", [IE("auxin"), IE("hormones", "auxin")]), t(".")));
  const pd = docToPandoc(d, {}, {});
  const got = spans(pd);
  assert.deepEqual(got.map((x) => `${x.term}|${x.sub || ""}|${x.words}`), ["DNA methylation||DNA methylation", "auxin||auxin", "hormones|auxin|auxin"]);
  assert.equal(got.filter((x) => x.term === "DNA methylation").length, 1, "one Span round the whole entry, its italic word inside");
  assert.equal(got.length, 3);
  const back = pandocToDoc(pd).doc;
  assert.deepEqual(entryUses(back).map((u) => `${u.term}|${u.sub}|${u.words}`), entryUses(d).map((u) => `${u.term}|${u.sub}|${u.words}`));
  assert.ok(back.eq(d), "the same document back");
});

test("Left-out text makes no entries: not in the list, not in what's exported", () => {
  const IE = (term) => M.indexentry.create({ term });
  const LO = M.leftout.create();
  const d = doc(p(t("auxin", [IE("auxin")]), t(" kept.")), p(t("auxin", [IE("auxin"), LO]), t(" left out", [LO])),
    p(t("cytokinin", [IE("cytokinin"), LO])));
  assert.deepEqual(entryUses(d).map((u) => u.term), ["auxin"]);
  assert.deepEqual(indexList(d).flatMap((g) => g.terms.map((x) => x.term)), ["auxin"]);
  const out = docToPandoc(withoutLeftOut(d).doc, {}, {});
  assert.deepEqual(spans(out).map((x) => x.term), ["auxin"]);
});

test("The index: terms in order (capitals and accents aside), letters, sub-entries under their term, pages once each with runs as ranges", () => {
  const IE = (term, sub = "") => M.indexentry.create({ term, sub });
  const d = doc(p(t("zebra", [IE("Zebrafish")]), t(" "), t("éclair", [IE("Éclairs")]), t(" "), t("apple", [IE("apple")]), t(" "),
    t("Apple", [IE("Apple")]), t(" "), t("3D", [IE("3D imaging")]), t(" "), t("auxin", [IE("hormones", "auxin")]), t(" "),
    t("ABA", [IE("hormones", "abscisic acid")]), t(" "), t("hormone", [IE("hormones")])));
  const pages = { auxin: 4, ABA: 2, hormone: 7 };
  const pageOf = (pos) => { for (const [w, pg] of Object.entries(pages)) if (posOf(d, w) === pos) return pg; return 1; };
  const list = indexList(d, pageOf);
  assert.deepEqual(list.map((g) => g.letter), ["#", "A", "E", "H", "Z"]);
  assert.deepEqual(list[1].terms.map((x) => x.term), ["Apple", "apple"]);
  const h = list[3].terms[0];
  assert.equal(h.term, "hormones");
  assert.deepEqual(h.pages, ["7"]);
  assert.deepEqual(h.subs.map((x) => `${x.sub}:${x.pages.join(",")}`), ["abscisic acid:2", "auxin:4"]);
  assert.equal(h.pos, posOf(d, "hormone"));
  assert.deepEqual(pageList([3, 4, 5, 9, 3, 11, 12]), ["3–5", "9", "11", "12"]);
  assert.deepEqual(pageList(["iv", "iv", "2"]), ["iv", "2"]);
  assert.deepEqual(pageList([null, 2]), ["2"]);
  assert.equal(letterOf("Ångström"), "A");
  assert.equal(letterOf("β-catenin"), "Β");
  assert.ok(compareTerms("abc", "ABD") < 0);
  assert.equal(tidyTerm("  a \n b "), "a b");
});
