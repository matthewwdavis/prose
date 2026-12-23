// Citation forms (citeforms.js; the pages and exports: prose/filters/citeforms.lua, tests/test_citeforms.py;
// the right-click menu and the Edit Citation box in the window: selftest.js "Citation forms…"): author in the
// sentence, the usual bracket, year only, author only, with text before and after.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { EditorState, NodeSelection } from "prosemirror-state";
import { DOMSerializer } from "prosemirror-model";
import { schema } from "../src/schema.js";
import { docToPandoc, pandocToDoc, textToInlines, stringify } from "../src/pandoc.js";
import { computeNumbers, citeLabel } from "../src/numbering.js";
import {
  FORMS, formOf, isPlain, textKey, describe, citeToPandoc, citeFromPandoc, shortNames, numberedView, authorYearText,
  isOthers, namedPeople, examples, shownWords, setCitationForm, afterText,
} from "../src/citeforms.js";

const N = schema.nodes;
const PANDOC = process.env.PANDOC || (existsSync("/opt/anaconda3/envs/prose/bin/pandoc") ? "/opt/anaconda3/envs/prose/bin/pandoc" : "pandoc");
const pandoc = (args, input) => execFileSync(PANDOC, args, { input, maxBuffer: 64 << 20 }).toString();
const toJson = (md) => JSON.parse(pandoc(["-f", "markdown", "-t", "json"], md));
const toMd = (json) => pandoc(["-f", "json", "-t", "markdown", "--wrap=none"], JSON.stringify(json)).trim();
const t = (s) => schema.text(s);
const doc = (...inl) => N.doc.create(null, [N.title.create(null, t("Shoots")), N.paragraph.create(null, inl)]);
const REFS = {
  smith2020: { id: "smith2020", author: [{ family: "Smith" }, { family: "Lee" }, { family: "Wong" }], issued: { "date-parts": [[2020]] } },
  lee2018: { id: "lee2018", author: [{ family: "Lee" }, { family: "Park" }], issued: { "date-parts": [[2018]] } },
  jones2019: { id: "jones2019", author: [{ family: "Jones" }], issued: { "date-parts": [[2019]] } },
  berg2001: { id: "berg2001", author: [{ family: "Berg", "non-dropping-particle": "van den" }], issued: { "date-parts": [[2001]] } },
};
const refOf = (k) => REFS[k];

test("a citation's form: the usual bracket by default, text before and after trimmed; a plain one keeps its old key and is sent as its keys", () => {
  assert.deepEqual(formOf({ keys: ["a"] }), { form: "normal", prefix: "", suffix: "" });
  assert.deepEqual(formOf({ keys: ["a"], form: "odd", prefix: " see ", suffix: " Fig. 3 " }), { form: "normal", prefix: "see", suffix: "Fig. 3" });
  assert.deepEqual(FORMS, ["intext", "normal", "year", "author"]);
  assert.ok(isPlain({ keys: ["a"], form: "normal", prefix: " ", suffix: "" }));
  assert.equal(textKey({ keys: ["a", "b"] }), "a|b");
  assert.deepEqual(describe({ keys: ["a", "b"] }), ["a", "b"]);
  assert.notEqual(textKey({ keys: ["a"], form: "intext" }), textKey({ keys: ["a"], form: "year" }));
  assert.deepEqual(describe({ keys: ["a"], form: "year", suffix: "p. 3" }), { keys: ["a"], form: "year", prefix: "", suffix: "p. 3" });
  assert.equal(afterText("Fig. 3"), ", Fig. 3");
  assert.equal(afterText("; also"), "; also");
});

test("each form goes to pandoc as natbib's: \\citet's author in text, \\citeyearpar's suppressed author, \\citeauthor's span; text before on the first reference, text after on the last", () => {
  const modes = (c) => c.c[0].map((x) => x.citationMode.t);
  assert.deepEqual(modes(citeToPandoc({ keys: ["a", "b"] }, textToInlines)), ["NormalCitation", "NormalCitation"]);
  assert.deepEqual(modes(citeToPandoc({ keys: ["a"], form: "intext" }, textToInlines)), ["AuthorInText"]);
  assert.deepEqual(modes(citeToPandoc({ keys: ["a"], form: "year" }, textToInlines)), ["SuppressAuthor"]);
  const author = citeToPandoc({ keys: ["a"], form: "author" }, textToInlines);
  assert.equal(author.t, "Span");
  assert.deepEqual(author.c[0][1], ["cite-author"]);
  const both = citeToPandoc({ keys: ["a", "b"], prefix: "see", suffix: "Fig. 3" }, textToInlines);
  assert.equal(stringify(both.c[0][0].citationPrefix), "see");
  assert.deepEqual(both.c[0][0].citationSuffix, []);
  assert.equal(stringify(both.c[0][1].citationSuffix), ", Fig. 3");
  assert.equal(stringify(citeToPandoc({ keys: ["a"], suffix: "; also" }, textToInlines).c[0][0].citationSuffix), "; also");
  // (and back)
  assert.deepEqual(citeFromPandoc(both.c[0], stringify), { keys: ["a", "b"], form: "normal", prefix: "see", suffix: "Fig. 3" });
  assert.deepEqual(citeFromPandoc(author.c[1][0].c[0], stringify, true), { keys: ["a"], form: "author", prefix: "", suffix: "" });
});

test("every form, with text before and after, survives the editor -> pandoc -> Markdown -> editor round trip (a .pwf's document.md), as pandoc's own citation syntax", () => {
  const cites = [
    { keys: ["smith2020"], form: "intext", prefix: "", suffix: "" },
    { keys: ["smith2020", "jones2019"], form: "normal", prefix: "see", suffix: "Fig. 3" },
    { keys: ["lee2018"], form: "year", prefix: "", suffix: "p. 12" },
    { keys: ["jones2019"], form: "author", prefix: "", suffix: "" },
    { keys: ["lee2018"], form: "normal", prefix: "", suffix: "" },
  ].map((c) => ({ ...c, each: null }));
  const d = doc(t("A "), ...cites.flatMap((c) => [N.citation.create(c), t(" and ")]), t("end."));
  const md = toMd(docToPandoc(d, {}));
  assert.match(md, /@smith2020 and \[see @smith2020; @jones2019, Fig\. 3\] and \[-@lee2018, p\. 12\] and \[@jones2019\]\{\.cite-author\} and \[@lee2018\]/);
  const back = pandocToDoc(toJson(md)).doc;
  const got = [];
  // (pandoc's Markdown keeps "p." with its number: a non-breaking space)
  back.descendants((n) => { if (n.type === N.citation) got.push({ ...n.attrs, suffix: n.attrs.suffix.replace(/\u00a0/g, " ") }); return true; });
  assert.deepEqual(got, cites);
  // (pandoc's own syntax typed or imported: a citation in its form)
  const typed = pandocToDoc(toJson("As @lee2018 [p. 4] showed [-@jones2019].")).doc;
  const forms = [];
  typed.descendants((n) => { if (n.type === N.citation) forms.push([n.attrs.form, n.attrs.suffix.replace(/\u00a0/g, " ")]); return true; });
  assert.deepEqual(forms, [["intext", "p. 4"], ["year", ""]]);
});

test("copied and pasted inside prose, a citation keeps its form and its text before and after", () => {
  const node = N.citation.create({ keys: ["a"], form: "intext", prefix: "see", suffix: "Fig. 3" });
  const dom = DOMSerializer.fromSchema(schema).serializeNode(node, { document: fakeDocument() });
  assert.equal(dom.attrs["data-form"], "intext");
  const parsed = schema.nodes.citation.spec.parseDOM[0].getAttrs({ dataset: { keys: dom.attrs["data-keys"], form: dom.attrs["data-form"], prefix: dom.attrs["data-prefix"], suffix: dom.attrs["data-suffix"] } });
  assert.deepEqual(parsed, { keys: ["a"], form: "intext", prefix: "see", suffix: "Fig. 3" });
  const plain = DOMSerializer.fromSchema(schema).serializeNode(N.citation.create({ keys: ["a"] }), { document: fakeDocument() });
  assert.equal(plain.attrs["data-form"], undefined, "a plain citation is written as before");
});

test("names as natbib's short list: one author, two with 'and', three or more 'et al.', a particle kept; no details, its key", () => {
  assert.equal(shortNames(REFS.jones2019), "Jones");
  assert.equal(shortNames(REFS.lee2018), "Lee and Park");
  assert.equal(shortNames(REFS.smith2020), "Smith et al.");
  assert.equal(shortNames(REFS.berg2001), "van den Berg");
  assert.equal(shortNames({ title: "Flora of the Sierra Nevada" }), "Flora of");
  assert.equal(shortNames(undefined, "nowhere1999"), "nowhere1999");
});

test("a list cut short is 'et al.' in every form, however its 'others' is written; a person called Others stays a person", () => {
  const Q = { family: "Quill", given: "A." }, F = { family: "Ferrow", given: "B." };
  for (const marker of [{ literal: "others" }, { family: "Others" }, { family: "al.", given: "et" }, { literal: "et al." }, { literal: "And Others" }, { family: "Others", given: "and" }]) {
    assert.ok(isOthers(marker), JSON.stringify(marker));
    assert.equal(shortNames({ author: [Q, marker] }), "Quill et al.");
    assert.equal(shortNames({ author: [Q, F, marker] }), "Quill et al.");
    const ref = { id: "q", author: [Q, marker], issued: { "date-parts": [[2019]] } };
    assert.equal(numberedView({ keys: ["q"], form: "author" }, () => "1", () => ref).html, "Quill et al.");
    assert.match(numberedView({ keys: ["q"], form: "intext" }, () => "1", () => ref).html, /^Quill et al\.<sup/);
    assert.equal(authorYearText({ keys: ["q"], form: "intext" }, () => ref), "Quill et al. (2019)");
    assert.equal(authorYearText({ keys: ["q"] }, () => ref), "(Quill et al., 2019)");
  }
  // (people, as labapp's format.is_et_al reads them: "Others, Jane", "Other", "Et Al", "etc.")
  for (const person of [{ family: "Others", given: "Jane" }, { family: "Other", given: "Anna" }, { literal: "Other" }, { family: "Al", given: "Et" },
    { family: "Other", given: "Al" }, { literal: "etc." }, { family: "Quill" }, {}]) assert.ok(!isOthers(person), JSON.stringify(person));
  assert.equal(shortNames({ author: [{ family: "Others", given: "Jane" }, Q] }), "Others and Quill");
  // (only the word: no name and no "et al.", its title's first words, as for no authors)
  assert.equal(shortNames({ title: "Cut short lists", author: [{ literal: "others" }] }), "Cut short");
  assert.deepEqual(namedPeople([Q, { literal: "others" }]), { named: [Q], cut: true });
  assert.deepEqual(namedPeople([Q, F]), { named: [Q, F], cut: false });
  // (an entry that isn't a name: written whole, never dropped; one name not in a list)
  assert.deepEqual(namedPeople(["Ferrow, B.", Q, null, ""]), { named: [{ literal: "Ferrow, B." }, Q], cut: false });
  assert.deepEqual(namedPeople(Q), { named: [Q], cut: false });
  for (const s of [shortNames({ author: [Q, { literal: "others" }] }), shortNames({ author: [Q, { family: "Others" }] })]) assert.doesNotMatch(s, /\bothers\b/i);
});

test("the et-al test is labapp's format.is_et_al, name for name (tests/data/et_al_cases.json)", () => {
  const cases = JSON.parse(readFileSync(new URL("../../tests/data/et_al_cases.json", import.meta.url), "utf8"));
  for (const p of cases.marker) assert.ok(isOthers(p), JSON.stringify(p));
  for (const p of cases.person) assert.ok(!isOthers(p), JSON.stringify(p));
});

test("a numbered journal in the editor: the bracket a raised number; in the sentence, the names on the line with each number raised; year only and author only as words", () => {
  const label = (keys) => keys.map((k) => ({ smith2020: 3, jones2019: 4, lee2018: 1 }[k])).join(",");
  assert.deepEqual(numberedView({ keys: ["smith2020"] }, label, refOf), { html: "3", words: false });
  assert.deepEqual(numberedView({ keys: ["smith2020"], prefix: "see", suffix: "Fig. 3" }, label, refOf), { html: "see 3, Fig. 3", words: false });
  assert.deepEqual(numberedView({ keys: ["smith2020"], form: "intext" }, label, refOf), { html: 'Smith et al.<sup class="cite-n">3</sup>', words: true });
  assert.equal(numberedView({ keys: ["smith2020", "jones2019"], form: "intext", suffix: "p. 4" }, label, refOf).html,
    'Smith et al.<sup class="cite-n">3</sup> and Jones<sup class="cite-n">4, p. 4</sup>');
  assert.deepEqual(numberedView({ keys: ["smith2020"], form: "year" }, label, refOf), { html: "(2020)", words: true });
  assert.deepEqual(numberedView({ keys: ["lee2018", "jones2019"], form: "author" }, label, refOf), { html: "Lee and Park, Jones", words: true });
  // (word count's Count Citations as Words: the names it shows, a number one word)
  assert.equal(shownWords({ keys: ["smith2020"] }, refOf), "1");
  assert.equal(shownWords({ keys: ["smith2020"], form: "intext" }, refOf).replace(/\s+/g, " ").trim(), "Smith et al. 1");
});

test("an author–year journal while the style's own text comes, and the examples the menu and the Edit Citation box show for each form", () => {
  assert.equal(authorYearText({ keys: ["smith2020", "jones2019"], prefix: "see", suffix: "Fig. 3" }, refOf), "(see Smith et al., 2020; Jones, 2019, Fig. 3)");
  assert.equal(authorYearText({ keys: ["smith2020", "jones2019"], form: "intext" }, refOf), "Smith et al. (2020) and Jones (2019)");
  assert.equal(authorYearText({ keys: ["smith2020"], form: "year" }, refOf), "(2020)");
  assert.equal(authorYearText({ keys: ["smith2020"], form: "author" }, refOf), "Smith et al.");
  const label = () => "3";
  assert.deepEqual(examples({ keys: ["smith2020"] }, { numbered: false, labelOf: label, refOf }),
    { intext: "Smith et al. (2020)", normal: "(Smith et al., 2020)", year: "(2020)", author: "Smith et al." });
  assert.deepEqual(examples({ keys: ["smith2020"] }, { numbered: true, labelOf: label, refOf }),
    { intext: "Smith et al. [3]", normal: "[3]", year: "(2020)", author: "Smith et al." });
});

test("a citation's form changed in one step, selected after; the same form again changes nothing", () => {
  const d = doc(t("Trees "), N.citation.create({ keys: ["a"] }), t(" grow."));
  let pos = null;
  d.descendants((n, p) => { if (n.type === N.citation) pos = p; return true; });
  let state = EditorState.create({ schema, doc: d });
  let steps = 0;
  const view = { get state() { return state; }, dispatch: (tr) => { steps++; state = state.apply(tr); } };
  assert.ok(setCitationForm(view, pos, { form: "intext" }));
  assert.equal(state.doc.nodeAt(pos).attrs.form, "intext");
  assert.ok(state.selection instanceof NodeSelection && state.selection.from === pos);
  setCitationForm(view, pos, { prefix: " see ", suffix: "Fig. 3 " });
  assert.deepEqual(formOf(state.doc.nodeAt(pos).attrs), { form: "intext", prefix: "see", suffix: "Fig. 3" });
  setCitationForm(view, pos, { form: "intext" });
  assert.equal(steps, 2);
  assert.equal(setCitationForm(view, pos - 1, { form: "year" }), false, "only on a citation");
});

test("a citation in a form still numbers its references in order", () => {
  const d = doc(N.citation.create({ keys: ["b"], form: "author" }), t(" and "), N.citation.create({ keys: ["a"], form: "intext" }), t(" "), N.citation.create({ keys: ["b"] }));
  const nums = computeNumbers(d);
  assert.equal(citeLabel(["b"], nums), "1");
  assert.equal(citeLabel(["a"], nums), "2");
});

// (a document just good enough for DOMSerializer: its output read back as attrs)
function fakeDocument() {
  const el = (tag) => ({ tag, attrs: {}, children: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); return c; } });
  return { createElement: el, createElementNS: (_ns, tag) => el(tag), createTextNode: (text) => ({ text }) };
}

test("a paper of several with its own page (archive's Word add-in, a Word file prose wrote): kept as each, out to pandoc again as it came, through a .pwf's Markdown, copy and paste", () => {
  const W = (s) => textToInlines(s);
  const cit = (id, pre, suf, mode = "NormalCitation") => ({ citationId: id, citationPrefix: pre ? W(pre) : [], citationSuffix: suf ? [{ t: "Str", c: "," }, { t: "Space" }, ...W(suf)] : [],
    citationMode: { t: mode }, citationNoteNum: 0, citationHash: 0 });
  // (as wordimport.carrier_citations writes a Word file's citation: each paper's page on it)
  const fromWord = [cit("smith2020", "see", "p. 3"), cit("lee2018", "also", "chap. 2"), cit("jones2019", "", "p. 5")];
  const attrs = citeFromPandoc(fromWord, stringify);
  assert.deepEqual(attrs, { keys: ["smith2020", "lee2018", "jones2019"], form: "normal", prefix: "see", suffix: "p. 5",
    each: { smith2020: { prefix: "", suffix: "p. 3" }, lee2018: { prefix: "also", suffix: "chap. 2" } } });
  const out = citeToPandoc(attrs, textToInlines);
  assert.deepEqual(out.c[0].map((c) => [c.citationId, stringify(c.citationPrefix), stringify(c.citationSuffix)]),
    [["smith2020", "see", ", p. 3"], ["lee2018", "also", ", chap. 2"], ["jones2019", "", ", p. 5"]]);
  assert.equal(out.c[1][0].c, "[see @smith2020, p. 3; also @lee2018, chap. 2; @jones2019, p. 5]");
  // (one with none is as before: no each)
  assert.deepEqual(citeFromPandoc([cit("a", "see", ""), cit("b", "", "p. 2")], stringify), { keys: ["a", "b"], form: "normal", prefix: "see", suffix: "p. 2" });
  assert.ok(!isPlain({ keys: ["a", "b"], each: { a: { suffix: "p. 3" } } }));
  assert.notEqual(textKey({ keys: ["a", "b"], each: { a: { suffix: "p. 3" } } }), textKey({ keys: ["a", "b"] }));
  assert.deepEqual(describe({ keys: ["a", "b"], each: { a: { suffix: "p. 3" }, gone: { suffix: "x" } } }),
    { keys: ["a", "b"], form: "normal", prefix: "", suffix: "", each: { a: { prefix: "", suffix: "p. 3" } } });
  // (in the sentence too, to pandoc and back)
  const intext = { ...attrs, form: "intext", prefix: "" };
  assert.deepEqual(citeFromPandoc(citeToPandoc(intext, textToInlines).c[0], stringify), intext);
  // Through the editor and a .pwf's Markdown and back
  const d = doc(t("A "), N.citation.create(attrs), t(" end."));
  const md = toMd(docToPandoc(d, {}));
  assert.match(md, /\[see @smith2020, p\.\s3; also @lee2018, chap\.\s2; @jones2019, p\.\s5\]/);
  const back = [];
  pandocToDoc(toJson(md)).doc.descendants((n) => { if (n.type === N.citation) back.push(n.attrs); return true; });
  const tidy = (a) => JSON.parse(JSON.stringify(a).replace(/ /g, " "));
  assert.deepEqual(tidy(back), [attrs]);
  // Copied and pasted inside prose
  const dom = DOMSerializer.fromSchema(schema).serializeNode(N.citation.create(attrs), { document: fakeDocument() });
  const parsed = schema.nodes.citation.spec.parseDOM[0].getAttrs({ dataset: { keys: dom.attrs["data-keys"], prefix: dom.attrs["data-prefix"], suffix: dom.attrs["data-suffix"], each: dom.attrs["data-each"] } });
  assert.deepEqual(parsed, attrs);
  assert.equal(DOMSerializer.fromSchema(schema).serializeNode(N.citation.create({ keys: ["a"] }), { document: fakeDocument() }).attrs["data-each"], undefined);
  // How it reads while the style's text comes, and in a numbered journal
  assert.equal(authorYearText(attrs, refOf), "(see Smith et al., 2020, p. 3; also Lee and Park, 2018, chap. 2; Jones, 2019, p. 5)");
  assert.equal(authorYearText({ ...attrs, form: "intext", prefix: "" }, refOf), "Smith et al. (2020, p. 3), also Lee and Park (2018, chap. 2) and Jones (2019, p. 5)");
  const label = (keys) => keys.map((k) => ({ smith2020: 3, jones2019: 4, lee2018: 1 }[k])).join(",");
  // ("; " between a paper with its own text and the papers either side, as the pages have it: citeforms.lua)
  assert.equal(numberedView(attrs, label, refOf).html, "see 3, p. 3; also 1, chap. 2; 4, p. 5");
  assert.equal(numberedView({ keys: ["smith2020", "jones2019", "lee2018"], each: { smith2020: { suffix: "p. 3" } } }, label, refOf).html, "3, p. 3; 4, 1");
  assert.equal(numberedView({ keys: ["smith2020", "jones2019"], each: { jones2019: { prefix: "also" } } }, label, refOf).html, "3; also 4");
  assert.equal(numberedView({ keys: ["smith2020", "jones2019"], suffix: "p. 5" }, label, refOf).html, "3,4, p. 5");
  assert.equal(numberedView({ ...attrs, form: "intext", prefix: "" }, label, refOf).html,
    'Smith et al.<sup class="cite-n">3, p. 3</sup>, also Lee and Park<sup class="cite-n">1, chap. 2</sup> and Jones<sup class="cite-n">4, p. 5</sup>');
});
