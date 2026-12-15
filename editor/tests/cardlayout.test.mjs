// The comment cards down the margin: none overlapping, and the comment you're in level with its
// words, as Word has it (15 Nov 2026: clicking a comment's words highlighted its card
// without bringing it to them)
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardTops } from "../src/cardlayout.js";

test("one under another, each as high as it can go, when none is active", () => {
  assert.deepEqual(cardTops([10, 20, 400], [50, 50, 50]), [10, 68, 400]);
});

test("the active card level with its words; those above moved up, those below down", () => {
  // Three comments on one line, at 300: the third active
  assert.deepEqual(cardTops([300, 300, 300], [40, 60, 50], 2), [184, 232, 300]);
  // The first active: the others below it, as before
  assert.deepEqual(cardTops([300, 300, 300], [40, 60, 50], 0), [300, 348, 416]);
  // A card further down pushed by the active one only as far as needed
  assert.deepEqual(cardTops([100, 120, 500], [80, 80, 80], 1), [32, 120, 500]);
});

test("never off the top, and the active card still level with its words: those above that don't fit stacked at the top", () => {
  // (16 Nov 2026: moving them all down put the active card 2,400 px below its words, and another
  // comment's card beside them)
  assert.deepEqual(cardTops([20, 30], [100, 50], 1), [0, 30]);
  assert.deepEqual(cardTops([0, 10, 20, 400], [100, 100, 100, 50], 3), [0, 6, 20, 400]);
  // (none active: one under another, as before)
  assert.deepEqual(cardTops([20, 30], [100, 50]), [20, 128]);
});
