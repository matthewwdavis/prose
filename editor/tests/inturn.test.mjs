// History's pictures are asked for one at a time (editor/src/inturn.js), and Settings ▸ History and
// the panel are given what shows them (app.js)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inTurn } from "../src/inturn.js";

const tick = () => new Promise((ok) => setTimeout(ok, 1));

test("one at a time, in order, a failed one null and the rest still answered", async () => {
  let going = 0, most = 0;
  const asked = [];
  const ask = inTurn(async (x) => {
    asked.push(x);
    most = Math.max(most, ++going);
    await tick();
    going--;
    if (x === 2) throw new Error("no page");
    return `picture ${x}`;
  });
  assert.deepEqual(await Promise.all([1, 2, 3, 4].map(ask)), ["picture 1", null, "picture 3", "picture 4"]);
  assert.deepEqual(asked, [1, 2, 3, 4]);
  assert.equal(most, 1);
});

test("once the panel is closed, those still waiting aren't asked for", async () => {
  let open = true;
  const asked = [];
  const ask = inTurn(async (x) => { asked.push(x); await tick(); open = false; return x; }, () => open);
  assert.deepEqual(await Promise.all([1, 2, 3].map(ask)), [1, null, null]);
  assert.deepEqual(asked, [1]);
});

test("the History panel is given each checkpoint's picture, and Settings ▸ History says when backups aren't set up", () => {
  const src = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  assert.match(src, /thumbnail: inTurn\(\(entry\) => call\("history_thumbnail", uid, entry\.id\)/);
  assert.match(src, /historyAccount\(document, \{[\s\S]{0,700}showNotSetUp: true/);
});
