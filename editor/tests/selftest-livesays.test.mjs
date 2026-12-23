// What the self-test's two-window check says when it fails (src/selftest-livesays.js)
import { test } from "node:test";
import assert from "node:assert/strict";
import { inStages, whatDiffers, whereTheyStand } from "../src/selftest-livesays.js";

test("two documents alike say nothing; one that isn't what the relay's changes make is named, with its part", () => {
  const right = ["leaves fell early", "{}", "[c1]", "[]"], late = ["leaves fell", "{}", "[c1]", "[]"];
  assert.equal(whatDiffers(right, right, right.slice(0, 3)), null);
  assert.match(whatDiffers(right, late, right.slice(0, 3)), /^the text and its tracked changes: the other window's isn't what the relay's changes make: this window …leaves fell early… the other …leaves fell…$/);
  assert.match(whatDiffers(late, right, right.slice(0, 3)), /^the text and its tracked changes: this window's isn't/);
  assert.match(whatDiffers(right, late, ["roots"]), /neither is/);
  assert.match(whatDiffers(right, [...right.slice(0, 3), "[c2]"], right.slice(0, 3)), /^where the comments on no words are: this window/);
});
test("a check in stages gives true, or the stage it stopped at and why: an answer, an error, no end", async () => {
  assert.equal(await inStages(async (at) => { at("the relay"); return true; }, 1000), true);
  assert.equal(await inStages(async (at) => { at("the relay"); at("joined"); return "refused"; }, 1000), "stopped at stage 2, joined: refused");
  assert.equal(await inStages(async (at) => { at("the relay"); throw new Error("no port"); }, 1000), "stopped at stage 1, the relay: no port");
  assert.equal(await inStages(async (at) => { at("typing"); return new Promise(() => {}); }, 50), "stopped at stage 1, typing: not finished after 0.05 s");
});
test("how the two stand with the relay: who hasn't taken in, or sent, what", () => {
  assert.equal(whereTheyStand({ state: "live", why: "", at: 9, relay: 9, waiting: false }, { state: "connecting", why: "busy", at: 4, relay: 6, waiting: true }),
    "this window is live, has taken in 9 of the 9 changes it knows of; the other is connecting (busy), has taken in 4 of the 6 changes it knows of, and has something still to send or take in");
  assert.match(whereTheyStand({ state: "live", at: 1, relay: 1 }, null), /the other says nothing/);
});
