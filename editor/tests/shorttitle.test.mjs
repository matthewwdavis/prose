// Document Info's Short title (shorttitle.js): the running title a journal's limit checks, its
// count in Document Info, Check's note for a running head made from the title, a double-click on
// the running head, the submission form's "Short title"
import { test } from "node:test";
import assert from "node:assert/strict";
import { schema } from "../src/schema.js";
import { checkDocument } from "../src/check.js";
import { formFields } from "../src/formfields.js";
import { blindedMeta } from "../src/submission.js";
import { sectionUse } from "../src/structure.js";
import { headFromTitle, onRunningHead, runningTitle, shortCount, shortLength, shortParts } from "../src/shorttitle.js";

const N = schema.nodes;
const t = (text) => schema.text(text);
const p = (text) => N.paragraph.create(null, t(text));
const h = (text) => N.heading.create({ level: 1 }, t(text));
const AUTHORS = [{ given: "Malcolm", family: "Dawes", affiliation: "1", corresponding: true }, { given: "Dana", family: "Park", affiliation: "1" }];

// A journal like GENETICS (a running title of 50 characters at most) and the in-house bioRxiv template
// (a running head at the top of each page, in its 0.75 in top margin on US Letter)
const GENETICS = { name: "GENETICS", label: "Figure", look: {}, structure: { running_title: { chars: 50 }, body: [["introduction", "Introduction"]], back: [] } };
const BIORXIV = { name: "bioRxiv (house style)", label: "Figure", look: { "running-head": true },
  page: { height_mm: 279.4, margin_mm: { top: 19.05, bottom: 19.05, left: 19.05, right: 19.05 } }, structure: { body: [["introduction", "Introduction"]], back: [] } };

const doc = () => N.doc.create(null, [N.title.create(null, t("Seasonal shoot elongation drives leaf curl disease")),
  N.abstract.create(null, [p("We studied a disease.")]), h("Introduction"), p("Trees die.")]);
const check = (journal, meta) => {
  sectionUse.spec = journal.structure;
  const out = checkDocument({ doc: doc(), journal, meta: { authors: AUTHORS, ...meta }, references: [], placeholders: new Set(), limits: null });
  sectionUse.spec = null;
  return out;
};

test("the running title is the Short title, else an older document's whole running head", () => {
  assert.deepEqual(runningTitle({ "short-title": " Leaf area ", "running-head": "Dawes et al. Leaf" }), { text: "Leaf area", field: "short-title" });
  assert.deepEqual(runningTitle({ "running-head": "Dawes et al. Leaf" }), { text: "Dawes et al. Leaf", field: "running-head" });
  assert.deepEqual(runningTitle({}), { text: "", field: null });
});

test("Document Info counts the Short title's words and characters, against the journal's limit when it has one", () => {
  assert.equal(shortCount("Shoot elongation in sunflower orchards", 50), "5 words · 38 of 50 characters");
  assert.equal(shortCount("", 50), "0 words · 0 of 50 characters");
  assert.equal(shortCount("Leaf area"), "2 words · 9 characters");
  assert.equal(shortCount("A"), "1 word · 1 character");
  assert.equal(shortCount(""), "");
  // (over the limit: that part red, with how far over; spaces in a row count once, as the title's do)
  const over = shortParts("Shoot elongation  in sunflower orchards", 30);
  assert.deepEqual(over, [{ text: "5 words", over: false }, { text: "38 of 30 characters · 8 over", over: true }]);
  assert.equal(shortLength("  Leaf   area "), 9);
});

test("Check: a journal's running-title limit checks the Short title", () => {
  const texts = (meta) => check(GENETICS, meta).map((i) => i.text);
  assert.ok(texts({}).includes("GENETICS asks for a short title (running title) of 50 characters at most."));
  assert.equal(check(GENETICS, {}).find((i) => i.text.startsWith("GENETICS asks for a short title")).fix.key, "shortTitle");
  assert.ok(!texts({ "short-title": "Shoot elongation in sunflower" }).some((x) => /short title|running head/i.test(x)));
  const long = "Shoot elongation drives leaf area disease in sunflower orchards";
  assert.ok(texts({ "short-title": long }).includes(`The short title has ${long.length} characters; GENETICS’s limit is 50.`));
  // (an older document: its whole running head, as before)
  assert.ok(!texts({ "running-head": "Dawes et al. Leaf area" }).some((x) => /short title|running head/i.test(x)));
  assert.ok(texts({ "running-head": `Dawes et al. ${long}` }).includes(`The running head has ${long.length + 13} characters; GENETICS’s limit is 50.`));
  // (a journal without a running head of its own gets no note about one)
  assert.ok(!texts({}).some((x) => x.includes("title’s first words")));
});

test("Check: a template's running head made from the title's first words suggests a Short title", () => {
  const note = "The running head at the top of each page uses the title’s first words: add a Short title in Document Info.";
  const got = check(BIORXIV, {}).find((i) => i.text === note);
  assert.ok(got && got.severity === "note" && got.fix.key === "shortTitle");
  assert.ok(!check(BIORXIV, { "short-title": "Leaf area" }).some((i) => i.text === note));
  assert.ok(!check(BIORXIV, { "running-head": "Dawes et al. Leaf area" }).some((i) => i.text === note));
  assert.ok(headFromTitle(BIORXIV, {}) && !headFromTitle(GENETICS, {}));
});

test("Check: a running head with no author (none in Document Info, the authors typed in the text) is noted", () => {
  const note = "The running head at the top of each page has no author: it takes the first author from Document Info, which has none.";
  sectionUse.spec = BIORXIV.structure;
  const out = checkDocument({ doc: doc(), journal: BIORXIV, meta: { "short-title": "Leaf area" }, references: [], placeholders: new Set(), limits: null });
  sectionUse.spec = null;
  assert.equal(out.find((i) => i.text === note)?.fix.key, "docInfo");
  assert.ok(!check(BIORXIV, { "short-title": "Leaf area" }).some((i) => i.text === note));
  assert.ok(!check(GENETICS, {}).some((i) => i.text === note));
});

test("a double-click in a page's top margin is on the running head, for a template that prints one", () => {
  assert.ok(onRunningHead(BIORXIV, 0.03));
  assert.ok(!onRunningHead(BIORXIV, 0.2));
  assert.ok(!onRunningHead(BIORXIV, -0.01));
  assert.ok(!onRunningHead({ ...GENETICS, page: BIORXIV.page }, 0.03));
  assert.ok(!onRunningHead(null, 0.03));
});

test("the submission form's Short title, and a blinded copy keeps it (it names no one)", () => {
  const get = (meta) => formFields({ doc: doc(), meta }).find((g) => g.group === "Manuscript").fields.find((f) => f.label === "Short title")?.text;
  assert.equal(get({ "short-title": "Leaf area", "running-head": "Dawes et al. Old" }), "Leaf area");
  assert.equal(get({ "running-head": "Dawes et al. Old" }), "Dawes et al. Old");
  assert.equal(get({}), undefined);
  assert.deepEqual(blindedMeta({ authors: AUTHORS, "short-title": "Leaf area", "running-head": "Dawes et al. Old" }), { "short-title": "Leaf area" });
});
