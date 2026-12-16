// The Submission Package's versions of the document: clean (changes accepted, comments out), blinded
// (no authors) and its title page; the document itself untouched
import { test } from "node:test";
import assert from "node:assert/strict";
import { schema } from "../src/schema.js";
import { clean, hasChanges, blinded, titlePage, blindedMeta } from "../src/submission.js";

const N = schema.nodes, M = schema.marks;
const t = (text, marks = []) => schema.text(text, marks);
const p = (...nodes) => N.paragraph.create(null, nodes.map((n) => (typeof n === "string" ? t(n) : n)));
const h = (text) => N.heading.create({ level: 1 }, t(text));

test("the clean copy: tracked changes accepted, comments left out; the document as it was", () => {
  const ins = M.insertion.create({ id: 1, author: "A" }), del = M.deletion.create({ id: 2, author: "A" }), com = M.comment.create({ id: "c1" });
  const doc = N.doc.create(null, [N.title.create(null, t("T")), p("Trees ", t("die", [del]), t("grow", [ins]), " ", t("fast", [com]), ".")]);
  const out = clean(doc);
  assert.equal(out.child(1).textContent, "Trees grow fast.");
  assert.equal(hasChanges(out), false);
  let comments = 0;
  out.descendants((n) => { if (n.marks.some((m) => m.type === M.comment)) comments++; });
  assert.equal(comments, 0);
  assert.equal(doc.child(1).textContent, "Trees diegrow fast.", "the document untouched");
  assert.equal(hasChanges(doc), true);
});

test("the blinded manuscript and its title page: the authors, acknowledgements, funding and contributions moved to the title page", () => {
  const sup = M.superscript.create();
  const doc = N.doc.create(null, [
    N.title.create(null, t("Leaf area")),
    p(t("Ann Lee"), t("1", [sup])), p(t("1", [sup]), t("Department of Botany, Example University")),
    h("Introduction"), p("Trees."), h("Acknowledgements"), p("We thank the lab."), h("Funding"), p("NSF 123."),
    h("Author contributions"), p("A.L. did it."), h("Competing interests"), p("None."),
  ]);
  const b = blinded(doc);
  const heads = []; b.doc.forEach((n) => { if (n.type === N.heading) heads.push(n.textContent); });
  assert.deepEqual(heads, ["Introduction", "Competing interests"]);
  assert.ok(!b.doc.textContent.includes("Ann Lee") && !b.doc.textContent.includes("NSF"));
  const tp = titlePage(doc, { authors: [{ given: "Ann", family: "Lee", affiliation: "1" }], affiliations: [{ id: "1", name: "Example University" }] }, b.removed);
  const parts = []; tp.forEach((n) => parts.push(n.textContent));
  assert.deepEqual(parts, ["Leaf area", "Ann Lee1", "1Example University", "Acknowledgements", "We thank the lab.", "Funding", "NSF 123.", "Author contributions", "A.L. did it."]);
  assert.deepEqual(Object.keys(blindedMeta({ authors: [1], affiliations: [1], "running-head": "x", keywords: ["k"] })), ["keywords"]);
});
