// The status bar's words about a document others save too (sharedtext.js)
import test from "node:test";
import assert from "node:assert/strict";
import { timeOf, atTime, openLine, savedLine, copyLine, combinedLine, tidy } from "../src/sharedtext.js";

const at = (d, h, m) => new Date(2026, 11, d, h, m).getTime() / 1000;
const now = at(22, 15, 0), clock = (d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;

test("times: today, yesterday, before", () => {
  assert.equal(timeOf(at(22, 14, 2), now, clock), "14:02");
  assert.equal(timeOf(at(21, 14, 2), now, clock), "yesterday at 14:02");
  assert.match(timeOf(at(3, 9, 5), now, clock), /3.* at 9:05$/);
  assert.equal(atTime(at(22, 14, 2), now, clock), "at 14:02");
  assert.equal(atTime(at(21, 14, 2), now, clock), "yesterday at 14:02");
});

test("who has it open", () => {
  const o = (name, maybe = false) => ({ name, maybe, since: at(22, 14, 2) });
  const say = (xs) => openLine(xs, "Robin", now, clock);
  assert.equal(say([]), "");
  assert.equal(say([o("Dana")]), "Dana has this open, since 14:02");
  assert.equal(say([o("Dana", true)]), "Dana may still have this open, since 14:02");
  assert.equal(say([o("")]), "Someone else has this open, since 14:02");
  assert.equal(say([o("Robin")]), "You have this open on another computer, since 14:02");
  assert.equal(say([o("Dana"), o("Ben")]), "Dana and Ben have this open");
  assert.equal(say([o("Dana"), o("Ben", true)]), "Dana has this open, since 14:02", "those who surely do");
  assert.equal(say([o(""), o("Ben")]), "Ben and someone else have this open");
  assert.equal(say([o("A"), o("B"), o("C"), o("D")]), "A, B and 2 others have this open");
});

test("their saves, and what a combine did", () => {
  assert.equal(savedLine("Dana", at(22, 14, 32), "Robin", now, clock), "Dana saved changes at 14:32");
  assert.equal(savedLine("", at(22, 14, 32), "Robin", now, clock), "This file was changed at 14:32");
  assert.match(copyLine({ by: "Dana", t: at(22, 14, 32) }, "Robin", now, clock), /conflicted copy beside this file, Dana’s from 14:32/);
  assert.equal(combinedLine({ who: "Dana", t: at(22, 14, 32), changes: 6 }, now, clock), "Combined with Dana’s changes from 14:32: 6 changes to review");
  assert.equal(combinedLine({ who: "Dana", t: at(22, 14, 32), changes: 1, comments: 2, notes: 1, apart: 1 }, now, clock), "Combined with Dana’s changes from 14:32: 1 change to review, 2 comments, 1 note where you both changed the same, 1 thing not brought in");
  assert.equal(combinedLine({ who: "Dana", t: at(22, 14, 32) }, now, clock), "Combined with Dana’s changes from 14:32: nothing to review");
  assert.equal(combinedLine({ who: "", t: at(22, 14, 32), changes: 2 }, now, clock), "Combined with the changes saved elsewhere at 14:32: 2 changes to review");
  assert.equal(combinedLine({ who: "Dana", t: at(22, 14, 32), changes: 2, settings: 1 }, now, clock), "Combined with Dana’s changes from 14:32: 2 changes to review, 1 setting kept as yours");
  assert.equal(tidy("someone else deleted this. Yours: “no”. someone else: “b”, and someone else’s"), "Someone else deleted this. Yours: “no”. Someone else: “b”, and someone else’s");
});
