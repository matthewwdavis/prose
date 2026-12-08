// Combining History's drafts and copies: the rest beside the text (combinerest.js), three ways.
// Document Info and settings part by part (theirs where only they changed it, yours where both did,
// named), Layout versions both added to put together, their references that yours lacks added; and
// combine.js on two drafts, the other draft's changes tracked under its name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { schema } from "../src/schema.js";
import { combineOne } from "../src/combine.js";
import { threeWay, joinVersions, combineRest, describeRest } from "../src/combinerest.js";

test("part by part: theirs where only they changed it, yours where both did (named), and parts taken out", () => {
  const base = { a: 1, b: [1], c: "x", gone: 1 };
  const ours = { a: 1, b: [2], c: "x", gone: 1 };
  const theirs = { a: 2, b: [3], c: "x", added: true };
  const got = threeWay(base, ours, theirs);
  assert.deepEqual(got.taken, { a: 2, gone: undefined, added: true });
  assert.deepEqual(got.clashes, ["b"]);
  assert.deepEqual(threeWay(base, ours, ours), { taken: {}, clashes: [] }, "the same on both sides: nothing");
});

test("Layout versions added on both sides are put together; the id and what a send writes are never combined", () => {
  const v = (...names) => ({ list: names.map((name) => ({ name, journal: "nature" })), shown: null, all: "nature" });
  assert.deepEqual(joinVersions(v("Paper"), v("Paper", "Thesis"), v("Paper", "Preprint")).list.map((x) => x.name), ["Paper", "Thesis", "Preprint"]);
  assert.equal(joinVersions(v("Paper"), v("Paper", "Thesis"), v("Paper", "Thesis")), null);
  const rest = combineRest({
    base: { meta: { keywords: ["a"] }, settings: { id: "1", journal: "nature", versions: v("Paper") } },
    ours: { meta: { keywords: ["a"], "short-title": "Mine" }, settings: { id: "1", journal: "nature", versions: v("Paper", "Thesis"), sentVersion: null }, references: [{ id: "r1" }] },
    theirs: { meta: { keywords: ["a", "b"] }, settings: { id: "2", journal: "science", versions: v("Paper", "Preprint"), sentVersion: "Paper" }, references: [{ id: "r1" }, { id: "r2" }] },
  });
  assert.deepEqual(rest.meta, { keywords: ["a", "b"] }, "a part only this draft has stays");
  assert.equal(rest.settings.journal, "science");
  assert.deepEqual(rest.settings.versions.list.map((x) => x.name), ["Paper", "Thesis", "Preprint"]);
  assert.ok(!("id" in rest.settings) && !("sentVersion" in rest.settings));
  assert.deepEqual(rest.references, [{ id: "r2" }]);
  assert.deepEqual(rest.clashes, { meta: [], settings: [] });
  const said = describeRest(rest, "“Long version”").join(" ");
  assert.match(said, /From “Long version”: the keywords, the journal and the Layout versions/);
  assert.match(said, /1 reference “Long version” cites/);
});

test("both changed the authors: kept as this draft has them, and said", () => {
  const rest = combineRest({ base: { meta: { authors: ["A"] }, settings: {} }, ours: { meta: { authors: ["A", "B"] }, settings: {} },
    theirs: { meta: { authors: ["A", "C"] }, settings: {} } });
  assert.deepEqual(rest.meta, {});
  assert.deepEqual(rest.clashes.meta, ["authors"]);
  assert.match(describeRest(rest, "“Copy”").join(" "), /Changed on both sides, so kept as this draft has it: the authors\./);
  assert.deepEqual(describeRest(combineRest({ base: null, ours: { meta: {}, settings: {} }, theirs: { meta: {}, settings: {} } }), "x"), []);
});

test("another draft combined: its changes tracked under its name, yours since kept", () => {
  const N = schema.nodes;
  const t = (x) => schema.text(x);
  const p = (x) => N.paragraph.create(null, t(x));
  const doc = (...b) => N.doc.create(null, [N.title.create(null, t("Leaf area")), ...b]);
  const base = doc(p("Shared start."), p("Leaves are green."));
  const mine = doc(p("Shared start, mine."), p("Leaves are green."));
  const theirs = doc(p("Shared start."), p("Leaves are green."), p("A paragraph of the long version."));
  const res = combineOne(base, mine, theirs, { author: "Long version", me: "Matthew" });
  const texts = [];
  res.doc.forEach((n) => texts.push(n.textContent));
  assert.deepEqual(texts, ["Leaf area", "Shared start, mine.", "Leaves are green.", "A paragraph of the long version."]);
  let by = null;
  res.doc.descendants((n) => { for (const m of n.marks) if (m.type.name === "insertion") by = m.attrs.author; return true; });
  assert.equal(by, "Long version");
});
