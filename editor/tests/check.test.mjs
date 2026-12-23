// Check for Submission: what a journal would send back, each with where it is and its fix
import { test } from "node:test";
import assert from "node:assert/strict";
import { schema } from "../src/schema.js";
import { checkDocument } from "../src/check.js";
import { sectionUse } from "../src/structure.js";

const N = schema.nodes, M = schema.marks;
const t = (text, marks = []) => schema.text(text, marks);
const p = (...nodes) => N.paragraph.create(null, nodes.map((n) => (typeof n === "string" ? t(n) : n)));
const h = (text) => N.heading.create({ level: 1 }, t(text));
const fig = (id, width = 89) => N.figure.create({ id, asset: "a.pdf", width, height: 50, original: "/figs/fig1.pdf" }, N.figcaption.create(null, t("A legend.")));

// A journal like PNAS: its significance statement required, 3–5 keywords, figures 178 mm at most
const JOURNAL = {
  name: "PNAS", label: "Fig.", look: {}, figure_widths_mm: { "one column": 87, "full width": 178 },
  figure_refs: { main: ["Fig.", "Figs."] },
  structure: { keywords: { min: 3, max: 5 }, front: [["significance", "Significance", { required: true, hint: "Up to 120 words for a general reader." }]],
    body: [["introduction", "Introduction"], ["results", "Results"], ["discussion", "Discussion"]], back: [["references", "References"]] },
};
const issues = (doc, extra = {}) => {
  sectionUse.spec = JOURNAL.structure;
  const out = checkDocument({ doc, journal: JOURNAL, meta: {}, references: [{ id: "known", title: "A paper", issued: { "date-parts": [[2020]] } }],
    placeholders: new Set(["Write the introduction here.", "Figure caption."]), limits: null, ...extra });
  sectionUse.spec = null;
  return out;
};

test("what a journal would send back: placeholders, required sections, Document Info, figures too wide, citations with no reference", () => {
  const ins = M.insertion.create({ id: 1, author: "A" });
  const doc = N.doc.create(null, [
    N.title.create(null, t("Leaf area")),
    N.abstract.create(null, [p("We studied a disease.")]),
    h("Introduction"), p("Write the introduction here."), p("Trees die (Figure 1)", N.citation.create({ keys: ["known", "nowhere"] }), " and grow", t(" fast", [ins]), "."),
    fig("fig-one", 183), h("Results"), h("Discussion"), p("See ", N.xref.create({ target: "fig-gone" }), "."), h("References"),
  ]);
  const out = issues(doc, { commentCount: 2 });
  const text = (sev) => out.filter((i) => i.severity === sev).map((i) => i.text);
  const errors = text("error");
  assert.ok(errors.includes("Placeholder text left: “Write the introduction here.”"), errors.join("\n"));
  assert.ok(errors.includes("PNAS requires “Significance”."));
  assert.ok(errors.includes("No authors in Document Info: PNAS prints them from there."));
  assert.ok(errors.includes("PNAS asks for 3–5 keywords; Document Info has 0."));
  assert.ok(errors.some((e) => e.startsWith("Fig. 1 is 183 mm wide; PNAS’s widest is 178 mm (full width).")));
  assert.ok(errors.includes("A citation with no reference: nowhere."));
  assert.ok(errors.some((e) => e.startsWith("A cross-reference to something no longer in the document")));
  const warnings = text("warning");
  assert.ok(warnings.includes("“Results” has nothing under it."), warnings.join("\n"));
  assert.ok(warnings.includes("1 mention of a placed figure isn’t linked to it, so it won’t renumber."), warnings.join("\n"));
  assert.ok(text("note").some((n) => n.startsWith("Tracked changes and 2 comments")));
  // Fixes where prose can do it; Go To where there's a place
  const fixOf = (start) => out.find((i) => i.text.startsWith(start)).fix;
  assert.equal(fixOf("PNAS requires").key, "addSections");
  assert.equal(fixOf("PNAS asks for 3–5 keywords").key, "docInfo");
  assert.equal(fixOf("1 mention of a placed figure").key, "convertRefs");
  assert.ok(out.find((i) => i.text.startsWith("1 mention of a placed figure")).pos > 0);
  assert.ok(out.find((i) => i.text.startsWith("Placeholder text left")).pos > 0);
  assert.equal(out.find((i) => i.text.startsWith("Fig. 1 is")).file, "/figs/fig1.pdf");
  // (errors first)
  assert.deepEqual(out.map((i) => i.severity), [...out.map((i) => i.severity)].sort((a, b) => ["error", "warning", "note"].indexOf(a) - ["error", "warning", "note"].indexOf(b)));
});

test("a document as the journal asks has nothing to send back", () => {
  const doc = N.doc.create(null, [
    N.title.create(null, t("Leaf area")),
    N.abstract.create(null, [p("We studied a disease.")]),
    h("Significance"), p("It matters."), h("Introduction"), p("Trees die."), h("Results"), p("They do."), h("Discussion"), p("Indeed."), h("References"),
  ]);
  const meta = { authors: [{ given: "A", family: "B", affiliation: "1", corresponding: true }], keywords: ["a", "b", "c"] };
  sectionUse.spec = JOURNAL.structure;
  const out = checkDocument({ doc, journal: JOURNAL, meta, references: [], placeholders: new Set(), limits: null });
  sectionUse.spec = null;
  assert.deepEqual(out, []);
});

test("alt text where the journal asks for it under each legend (Horticulture Research)", () => {
  const doc = N.doc.create(null, [N.title.create(null, t("T")), h("Introduction"), p("Text."), fig("fig-one")]);
  const hr = { ...JOURNAL, name: "Horticulture Research", submission: { alt_text: true } };
  sectionUse.spec = hr.structure;
  const out = checkDocument({ doc, journal: hr, meta: {}, references: [], placeholders: new Set(), limits: null });
  sectionUse.spec = null;
  const alt = out.filter((i) => /alt text/.test(i.text));
  assert.equal(alt.length, 1);
  assert.equal(alt[0].fix.key, "alt");
  assert.ok(!issues(doc).some((i) => /alt text/.test(i.text)), "not where it isn't asked for");
});

test("figures from mosaic: panel labels not in the journal's style, with Relabel; a copy changed in mosaic noted", () => {
  const copy = "/figs/fig1_pnas.pdf";
  const doc = (shows) => N.doc.create(null, [N.title.create(null, t("T")), h("Introduction"), p("Text."),
    N.figure.create({ id: "fig-one", asset: "a.pdf", width: 87, height: 50, original: "/figs/fig1.pdf", journalCopy: shows }, N.figcaption.create(null, t("A legend.")))]);
  const pnas = { ...JOURNAL, mosaic_name: "PNAS" };
  const run = (d, labels) => {
    sectionUse.spec = pnas.structure;
    const out = checkDocument({ doc: d, journal: pnas, meta: {}, references: [], placeholders: new Set(), limits: null, labels });
    sectionUse.spec = null;
    return out;
  };
  const states = (needs, state = "current", mosaic = true) => ({ key: "pnas", mosaic, figures: [{ id: "fig-one", needs, copy, state }] });
  const relabel = (out) => out.filter((i) => i.fix && i.fix.key === "relabelFigures");
  assert.equal(relabel(run(doc(""), states(true))).length, 1, "its own file has another journal's labels");
  assert.match(relabel(run(doc(""), states(true)))[0].text, /not in PNAS’s style/);
  assert.equal(relabel(run(doc(copy), states(true))).length, 0, "shows PNAS's copy");
  assert.equal(relabel(run(doc(copy), states(false))).length, 1, "a copy where its own file would do");
  assert.equal(relabel(run(doc(""), states(false))).length, 0);
  assert.ok(run(doc(copy), states(true, "edited")).some((i) => i.severity === "note" && /fig1_pnas.pdf was changed after prose made it/.test(i.text)));
  assert.ok(run(doc(""), states(null, "missing", false)).some((i) => /command line wasn’t found/.test(i.text)));
  assert.equal(relabel(run(doc(""), null)).length, 0, "not known yet: nothing said");
});

test("bioRxiv (house style): any figure size up to 180 mm wide and its text height passes; only a bigger one is warned about", () => {
  const bx = { ...JOURNAL, name: "bioRxiv (house style)", label: "Figure", figure_widths_mm: { "one column": 85.7, "full width": 177.8 },
    figure_any_width: true, figure_max_width_mm: 180, figure_depth_mm: 241.3, figure_fit_mm: [177.8, 241.3] };
  const sized = (id, width, height) => N.figure.create({ id, asset: "a.pdf", width, height, original: "/figs/fig1.pdf" }, N.figcaption.create(null, t("A legend.")));
  const run = (...figs) => {
    sectionUse.spec = bx.structure;
    const out = checkDocument({ doc: N.doc.create(null, [N.title.create(null, t("T")), h("Introduction"), p("Text."), ...figs]),
      journal: bx, meta: {}, references: [], placeholders: new Set(), limits: null });
    sectionUse.spec = null;
    return out.filter((i) => /mm (wide|deep)/.test(i.text));
  };
  // Between the presets, at them, and his 180 mm figures (printed scaled to the 7 in text width): nothing to say
  assert.deepEqual(run(sized("f1", 120, 100), sized("f2", 85.7, 241), sized("f3", 177.8, 200), sized("f4", 180, 170)), []);
  const big = run(sized("f5", 185, 100), sized("f6", 150, 250));
  assert.deepEqual(big.map((i) => i.severity), ["warning", "warning"], "a warning, not an error: a preprint");
  assert.equal(big[0].text, "Figure 1 is 185 mm wide; bioRxiv (house style) takes figures of any size up to 180 mm wide. Re-export it from mosaic.");
  assert.equal(big[1].text, "Figure 2 is 250 mm deep; bioRxiv (house style) takes figures up to 241.3 mm deep (its page’s text height).");
  // A journal of fixed widths still says so, as an error
  const pnas = issues(N.doc.create(null, [N.title.create(null, t("T")), h("Introduction"), p("Text."), fig("f", 180)]));
  assert.ok(pnas.some((i) => i.severity === "error" && i.text.startsWith("Fig. 1 is 180 mm wide; PNAS’s widest is 178 mm")));
});

test("a journal whose file asks each supplementary figure's legend to name its main figure says so (supplement.legend_link)", () => {
  const sfig = (id, cap) => N.figure.create({ id, asset: "s.pdf", width: 80, height: 40 }, N.figcaption.create(null, t(cap)));
  const doc = N.doc.create(null, [N.title.create(null, t("Leaf area")), h("Introduction"), p("Trees."),
    N.supplement.create(null, [sfig("sfig-a", "Leaf counts."), sfig("sfig-b", "Root mass, related to Figure 1.")])]);
  const notes = (supplement) => checkDocument({ doc, journal: { ...JOURNAL, name: "Cell", supplement }, meta: {}, references: [] })
    .filter((i) => i.text.includes("supplementary figure’s legend")).map((i) => i.text);
  assert.deepEqual(notes({ legend_link: "related" }), ["Cell asks each supplementary figure’s legend to say which main figure it is related to (“…, related to Figure 1”): Supplementary Figure 1."]);
  assert.match(notes({ legend_link: "supports" })[0], /supports \(“Supports Figure 1”\)/);
  assert.deepEqual(notes({}), [], "a journal that doesn't ask: nothing");
});

test("Check for Submission counts the cited references not verified against their source, naming them (refaudit.js), and says nothing before the audit has read them", () => {
  const doc = N.doc.create(null, [N.title.create(null, t("Leaves")), h("Introduction"),
    p("Cited ", N.citation.create({ keys: ["Quill2021"] }), " and ", N.citation.create({ keys: ["Alder2020", "Board2018"] }), ".")]);
  const references = ["Quill2021", "Alder2020", "Board2018", "Uncited2000"].map((id) => ({ id, title: "A paper", issued: { "date-parts": [[2020]] } }));
  const marks = { Quill2021: "verified", Alder2020: "changed", Board2018: "unverified", Uncited2000: "unverified" };
  const found = issues(doc, { references, refStatus: (k) => marks[k] }).filter((i) => /verified against/.test(i.text));
  assert.equal(found.length, 1);
  assert.equal(found[0].severity, "error");
  assert.match(found[0].text, /^2 of the 3 cited references aren’t verified against their source \(1 changed since it was verified\): Alder2020, Board2018\./);
  assert.equal(found[0].fix.key, "checkReferences");
  // (all verified: nothing; the audit not yet read: nothing either, rather than every one unverified)
  assert.equal(issues(doc, { references, refStatus: () => "verified" }).filter((i) => /verified against/.test(i.text)).length, 0);
  assert.equal(issues(doc, { references, refStatus: null }).filter((i) => /verified against/.test(i.text)).length, 0);
});

test("Check for Submission says marks of the first format and verified references resting on a person", () => {
  const doc = N.doc.create(null, [N.title.create(null, schema.text("T")),
    p("Cited ", N.citation.create({ keys: ["Quill2021", "Alder2020", "Board2018", "Elm2019"] }), ".")]);
  const references = ["Quill2021", "Alder2020", "Board2018", "Elm2019"].map((id) => ({ id, title: "A paper", issued: { "date-parts": [[2020]] } }));
  const marks = { Quill2021: { status: "verified", how: "audit" }, Alder2020: { status: "verified", how: "audit+hand" },
    Board2018: { status: "verified", how: "hand" }, Elm2019: { status: "unverified", old: true } };
  const got = issues(doc, { references, refStatus: (k) => marks[k].status, refMark: (k) => marks[k] });
  const err = got.find((i) => /verified against/.test(i.text));
  assert.match(err.text, /^1 of the 4 cited references isn’t verified against its source \(1 with a mark made before every printed detail had to be confirmed\): Elm2019\./);
  const note = got.find((i) => /rest on a person/.test(i.text));
  assert.equal(note.severity, "note");
  assert.match(note.text, /^2 of the verified references rest on a person’s check against the source \(1 for details the registry doesn’t give, 1 by hand\): Alder2020, Board2018\./);
});

test("Check for Submission says a DOI an app found that nobody has confirmed, and where it is confirmed", () => {
  const doc = N.doc.create(null, [N.title.create(null, schema.text("T")), p("Cited ", N.citation.create({ keys: ["Quill2021", "Alder2020"] }), ".")]);
  const references = ["Quill2021", "Alder2020"].map((id) => ({ id, title: "A paper", issued: { "date-parts": [[2020]] } }));
  const marks = { Quill2021: { status: "verified", how: "audit" }, Alder2020: { status: "doi-unconfirmed", foundUnconfirmed: true } };
  const err = issues(doc, { references, refStatus: (k) => marks[k].status, refMark: (k) => marks[k] }).find((i) => /verified against/.test(i.text));
  assert.match(err.text, /^1 of the 2 cited references isn’t verified against its source \(1 with a DOI an app found that nobody has confirmed: confirm it in your library app \(archive ▸ Review DOIs Found by Title\)\): Alder2020\./);
});
