import { test } from "node:test";
import assert from "node:assert/strict";
import { sizeNotices } from "../src/sizenotice.js";

const LOOP = "ResizeObserver loop completed with undelivered notifications.";

test("a size told a frame late is no error; sizes changing without end are, once; anything else always is", () => {
  const settles = sizeNotices({ most: 5, within: 1000 });
  for (let i = 0; i < 20; i++) assert.equal(settles(LOOP, i * 400), true);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map((i) => settles(LOOP, 20000 + i * 16)), [true, true, true, true, false, true, true]);
  assert.equal(settles("partToRead is not defined", 0), false);
  assert.equal(settles("ReferenceError in a ResizeObserver loop", 0), false);
});
