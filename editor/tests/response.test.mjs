// Response to Reviewers: a decision letter split into reviewers and points; the manuscript's
// comments as points; the response document with each point quoted and a Response to write
import { test } from "node:test";
import assert from "node:assert/strict";
import { schema } from "../src/schema.js";
import { parseLetter, commentSections, buildResponse } from "../src/response.js";

const NATURE = `Dear Dr Davis,

Thank you for submitting your manuscript, which has now been seen by two referees.

Reviewer #1 (Remarks to the Author):

The authors describe leaf area syndrome in sunflower. The work is interesting.

1. The sampling in Figure 2 is unclear: how many trees per block were
sampled, and were they chosen at random?

2. The statistics need more detail.

They should report the test used for each comparison.

Reviewer #2 (Remarks to the Author):

Major comments:
1) The shade claim needs more plants.
2) Please discuss alternative explanations.

Minor comments:
- line 45: "Helianthus" should be italic.
- line 120: typo in "pistacio".

Sincerely,
The Editor`;

test("a decision letter: its reviewers, their points (numbered, wrapped, in groups)", () => {
  const s = parseLetter(NATURE);
  // (the editor's lines here are only the letter's greeting and boilerplate: no Editor section)
  assert.deepEqual(s.map((x) => x.name), ["Reviewer 1", "Reviewer 2"]);
  const r1 = s[0].groups[0].points;
  assert.equal(r1.length, 3);
  assert.equal(r1[0], "The authors describe leaf area syndrome in sunflower. The work is interesting.");
  assert.equal(r1[1], "1. The sampling in Figure 2 is unclear: how many trees per block were sampled, and were they chosen at random?");
  assert.equal(r1[2], "2. The statistics need more detail.\nThey should report the test used for each comparison.");
  assert.deepEqual(s[1].groups.map((g) => [g.title, g.points.length]), [["Major comments", 2], ["Minor comments", 2]]);
  assert.ok(!JSON.stringify(s).includes("Dear Dr Davis") && !JSON.stringify(s).includes("Sincerely"));
});

test("a reviewer's first comment on the heading's line; Referee and Associate Editor headings", () => {
  const s = parseLetter("Associate Editor:\nPlease shorten the introduction considerably.\n\nReferee 2: The manuscript is well written and clear.\nMinor points:\na) Fix Fig. 3 axis labels.");
  assert.deepEqual(s.map((x) => [x.name, x.short]), [["Editor", "E"], ["Reviewer 2", "R2"]]);
  assert.equal(s[1].groups[0].points[0], "The manuscript is well written and clear.");
  assert.deepEqual(s[1].groups[1], { title: "Minor points", points: ["a) Fix Fig. 3 axis labels."], numbered: true });
});

test("the manuscript's comments become points, with the text they're on and where; the response document", () => {
  const N = schema.nodes;
  const doc = N.doc.create(null, [N.paragraph.create(null, schema.text("Leaf area affects many trees."))]);
  const threads = { c1: { thread: [{ author: "Ann", text: "Which cultivar?" }, { author: "Matthew", text: "Zelora." }], resolved: false },
    c2: { thread: [{ author: "Ann", text: "Done?" }], resolved: true } };
  const anchors = new Map([["c1", { from: 1, to: 10 }], ["c2", { from: 12, to: 16 }]]);
  const cs = commentSections(threads, anchors, doc, () => "page 1, Introduction");
  assert.deepEqual(cs.map((x) => x.name), ["Comments from Ann"]);
  assert.deepEqual(cs[0].groups[0].points, [{ text: "Which cultivar?\nMatthew: Zelora.", quote: "Leaf area", where: "page 1, Introduction" }]);
  const r = buildResponse({ manuscript: "Leaf area", sections: [...parseLetter(NATURE), ...cs], date: new Date(2026, 10, 13) });
  r.check();
  const text = [];
  r.forEach((n) => text.push(`${n.type.name}:${n.textContent}`));
  assert.equal(text[0], "title:Response to Reviewers");
  assert.ok(text.includes("heading:Reviewer 1") && text.includes("heading:Major comments") && text.includes("heading:Comments from Ann"));
  assert.ok(text.some((x) => x.startsWith("blockquote:R1.2 1. The sampling")));
  assert.ok(text.some((x) => x.startsWith("blockquote:R2.3 - line 45")));   // (numbered through the reviewer's groups)
  assert.ok(text.some((x) => x.startsWith("blockquote:C1.1 On “Leaf area” (page 1, Introduction): Which cultivar?")));
  assert.equal(text.filter((x) => x === "paragraph:Response: ").length, 3 + 4 + 1);
});

// A comment whose words were deleted (detached, anchors.js) is a point too, where its words were,
// quoting them as deleted (comment-anchors "Left": they were left out)
test("a comment whose words were deleted comes in, in its place, quoting the deleted words", () => {
  const N = schema.nodes;
  const doc = N.doc.create(null, [N.paragraph.create(null, schema.text("Leaf area affects many trees."))]);
  const threads = { c1: { thread: [{ author: "Ann", text: "Which cultivar?" }], resolved: false },
    c2: { thread: [{ author: "Ann", text: "Why so tall?" }], resolved: false },
    c3: { thread: [{ author: "Ann", text: "Done." }], resolved: true } };
  const anchors = new Map([["c1", { from: 11, to: 18 }]]);
  const detached = new Map([["c2", { pos: 3, text: "very tall" }], ["c3", { pos: 5, text: "x" }]]);
  const cs = commentSections(threads, anchors, doc, (pos) => `at ${pos}`, detached);
  assert.deepEqual(cs[0].groups[0].points, [
    { text: "Why so tall?", quote: "very tall", deleted: true, where: "at 3" },
    { text: "Which cultivar?", quote: "affects", where: "at 11" }]);
  const r = buildResponse({ manuscript: "Leaf area", sections: cs });
  const text = [];
  r.forEach((n) => text.push(`${n.type.name}:${n.textContent}`));
  assert.ok(text.includes("blockquote:C1.1 On words since deleted, “very tall” (at 3): Why so tall?"), text.join("\n"));
  assert.ok(text.includes("blockquote:C1.2 On “affects” (at 11): Which cultivar?"));
});
