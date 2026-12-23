// Journal structure (structure.js): sections known by their headings, renamed, in its order, the required ones
// added, and the parts it doesn't use (kept, left out of its pages) or prints without a heading
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { schema } from "../src/schema.js";
import { kindOf, planSections, renameSections, orderSections, addSections, headingUse, useOf, sectionKinds } from "../src/structure.js";
import { docToPandoc } from "../src/pandoc.js";

const N = schema.nodes;
const h = (text, level = 1) => N.heading.create({ level }, schema.text(text));
const p = (text) => N.paragraph.create(null, schema.text(text));
const heads = (doc) => { const out = []; doc.forEach((n) => { if (n.type === N.heading) out.push(`${"#".repeat(n.attrs.level)}${n.textContent}`); }); return out; };

// As bioRxiv (house style)'s starter has them
const BIORXIV = () => N.doc.create(null, [
  N.title.create(null, schema.text("T")),
  h("Abstract"), p("a"), h("Short summary"), p("s"), h("Graphical abstract (optional)"), p("g"),
  h("Introduction"), p("i"), h("Materials and Methods"), h("Methods subheading 1", 3), p("m"),
  h("Results (or Results & Discussion)"), p("r"), h("Discussion"), p("d"),
  h("Acknowledgments"), p("ack"), h("Data availability"), p("data"), h("Code availability"), p("code"),
  h("Author contributions"), p("c"), h("Figures"), p("f"), h("Tables"), p("t"), h("Supplemental Materials"), p("sm"), h("References"),
]);

// A journal like Nature: its opening without a heading, Methods after the main text, the
// statements after the references, competing interests required
const NATURE = {
  front: [],
  body: [["introduction", "Introduction", { headed: false }], ["results", "Results"], ["discussion", "Discussion"], ["methods", "Methods"]],
  back: [["references", "References"], ["data_availability", "Data availability", { required: true }], ["code_availability", "Code availability"],
    ["acknowledgements", "Acknowledgements"], ["author_contributions", "Author contributions", { required: true }],
    ["competing_interests", "Competing interests", { required: true, hint: "The authors declare no competing interests." }]],
};
// A journal like PNAS: a significance statement it requires, after the abstract
const PNAS = { front: [["significance", "Significance Statement", { required: true, hint: "Up to 120 words, for a general reader.", limit: { words: 120 } }]],
  body: [["introduction", "Introduction"], ["results", "Results"], ["discussion", "Discussion"], ["methods", "Materials and Methods"]], back: [] };

test("a section known by its heading, whatever it's called", () => {
  assert.equal(kindOf("Results (or Results & Discussion)"), "results");
  assert.equal(kindOf("Graphical abstract (optional)"), "graphical_abstract");
  assert.equal(kindOf("2. Materials and methods"), "methods");
  assert.equal(kindOf("STAR★Methods"), "methods");
  assert.equal(kindOf("Acknowledgments"), "acknowledgements");
  assert.equal(kindOf("Declaration of interests"), "competing_interests");
  assert.equal(kindOf("Availability of data and materials"), "data_availability");
  assert.equal(kindOf("Literature Cited"), "references");
  assert.equal(kindOf("Data Statement"), "data_availability");   // (The Plant Journal)
  assert.equal(kindOf("Leaf area in the field"), null);
});

test("GENETICS's Article summary is known as a plain-language summary: added once on a switch, not again", () => {
  assert.equal(kindOf("Article summary"), "plain_summary");
  const GENETICS = { front: [["plain_summary", "Article summary", { required: true, hint: "About 100 words.", limit: { words: 100 } }]],
    body: [["introduction", "Introduction"]], back: [] };
  let state = EditorState.create({ schema, doc: N.doc.create(null, [N.title.create(null, schema.text("T")), h("Abstract"), p("a"), h("Introduction"), p("i")]) });
  state = state.apply(addSections(state, GENETICS));
  assert.deepEqual(heads(state.doc), ["#Abstract", "#Article summary", "#Introduction"]);
  assert.equal(addSections(state, GENETICS), null);
});

test("what Nature asks of bioRxiv's sections: names, order, the required ones; the parts it doesn't use; its unheaded opening", () => {
  const plan = planSections(BIORXIV(), NATURE);
  assert.deepEqual(plan.renames.map((r) => `${r.from} → ${r.to}`),
    ["Materials and Methods → Methods", "Results (or Results & Discussion) → Results", "Acknowledgments → Acknowledgements"]);
  assert.deepEqual(plan.unused, ["Short summary", "Graphical abstract (optional)"]);
  assert.deepEqual(plan.headless, ["Introduction"]);
  assert.deepEqual(plan.missing.map((m) => m.name), ["Competing interests"]);
  assert.ok(plan.moved.includes("Materials and Methods") && plan.moved.includes("References"), plan.moved.join(", "));
});

test("applied: renamed, in Nature's order (what follows a section moves with it), the required ones added", () => {
  let state = EditorState.create({ schema, doc: BIORXIV() });
  for (const step of [renameSections, orderSections, addSections]) {
    const tr = step(state, NATURE);
    if (tr) state = state.apply(tr);
  }
  assert.deepEqual(heads(state.doc), ["#Abstract", "#Short summary", "#Graphical abstract (optional)", "#Introduction", "#Results", "#Discussion",
    "#Methods", "###Methods subheading 1", "#References", "#Data availability", "#Code availability", "#Acknowledgements", "#Author contributions",
    "#Competing interests", "#Figures", "#Tables", "#Supplemental Materials"]);   // (with the statements, ahead of what followed them)
  assert.ok(state.doc.textContent.includes("The authors declare no competing interests."));
  // (again: nothing more to do)
  const again = planSections(state.doc, NATURE);
  assert.deepEqual([again.renames.length, !!again.order, again.missing.length], [0, false, 0]);
});

test("a front part the journal requires goes after the abstract, before the sections; one it doesn't use is left out of its pages", () => {
  let state = EditorState.create({ schema, doc: BIORXIV() });
  state = state.apply(addSections(state, PNAS));
  const hs = heads(state.doc);
  assert.equal(hs[hs.indexOf("#Introduction") - 1], "#Significance Statement");
  assert.ok(hs.indexOf("#Abstract") < hs.indexOf("#Significance Statement"));
  assert.equal(useOf(PNAS, "significance").limit.words, 120);
  assert.equal(headingUse(h("Short summary"), PNAS), "unused");
  assert.equal(headingUse(h("Introduction"), NATURE), "headless");
  assert.equal(headingUse(h("Discussion"), NATURE), null);
});

test("every journal's own spec (prose/journals.py): its kinds known, and bioRxiv's starter put in it, nothing left to do after", async () => {
  const { execFileSync } = await import("node:child_process");
  const { existsSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const { KNOWN_KINDS } = await import("../src/structure.js");
  // (PROSE_PYTHON, else the prose environment's on the maintainer's Mac, else the python on the PATH: the CI's environment)
  const py = process.env.PROSE_PYTHON || (existsSync("/opt/anaconda3/envs/prose/bin/python") ? "/opt/anaconda3/envs/prose/bin/python" : "python");
  const journals = JSON.parse(execFileSync(py, ["-c", "import json, prose.journals as j; print(json.dumps({k: v['structure'] for k, v in j.public().items() if v.get('structure')}))"],
    { cwd: fileURLToPath(new URL("../..", import.meta.url)) }).toString());
  assert.ok(Object.keys(journals).length >= 9, Object.keys(journals).join(", "));
  for (const [key, spec] of Object.entries(journals)) {
    for (const [kind, name] of [...spec.front, ...spec.body, ...spec.back]) {
      assert.ok(KNOWN_KINDS.has(kind), `${key}: ${kind}`);
      assert.ok(name && name.trim(), `${key}: ${kind} has a name`);
      // (its name known as its kind again, else a renamed section would seem missing)
      assert.equal(kindOf(name), kind, `${key}: "${name}"`);
    }
    let state = EditorState.create({ schema, doc: BIORXIV() });
    for (const step of [renameSections, orderSections, addSections]) {
      const tr = step(state, spec);
      if (tr) state = state.apply(tr);
    }
    const again = planSections(state.doc, spec);
    assert.deepEqual([key, again.renames.length, !!again.order, again.missing.length], [key, 0, false, 0]);
  }
});

test("the pages and exports know each section's kind (a two-column template's columns run by section)", () => {
  const doc = BIORXIV();
  const pd = docToPandoc(doc, {}, { kinds: sectionKinds });
  const classes = (name) => pd.blocks.find((b) => b.t === "Header" && b.c[2].map((x) => x.c || " ").join("").startsWith(name)).c[1][1];
  assert.deepEqual(classes("Introduction"), ["prose-kind-introduction"]);
  assert.deepEqual(classes("Results"), ["prose-kind-results"]);
  assert.deepEqual(classes("Author"), ["prose-kind-author_contributions"]);
  assert.deepEqual(classes("Methods"), [], "a subheading isn't a section");
  // (a saved document carries none)
  assert.ok(docToPandoc(doc, {}).blocks.filter((b) => b.t === "Header").every((b) => !b.c[1][1].some((c) => c.startsWith("prose-kind-"))));
});

test("the sections put in a journal's order keep a supplement after them all, and every section", () => {
  const h = (name) => N.heading.create({ level: 1, id: "" }, schema.text(name)), p = (s) => N.paragraph.create(null, schema.text(s));
  const doc = N.doc.create(null, [N.title.create(null, schema.text("Leaves")), h("Methods"), p("Two trees."), h("Results"), p("Wide leaves."), N.supplement.create(null, [h("Supplementary Methods"), p("Dried.")])]);
  const tr = orderSections(EditorState.create({ doc }), NATURE);
  const now = [];
  tr.doc.forEach((n) => now.push(n.type === N.supplement ? "supplement" : n.textContent));
  assert.deepEqual(now, ["Leaves", "Results", "Wide leaves.", "Methods", "Two trees.", "supplement"]);
  tr.doc.check();
});
