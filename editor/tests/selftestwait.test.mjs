// The self-test's waits that end (selftest-wait.js): the dialog an action opens is waited for until
// it opens or the action has finished, not a fixed second (9 Dec 2026: changeJournal's dialog came
// after the second on a loaded Mac, the check found none and then waited on it for ever); a check
// that doesn't finish fails and lets go of its dialogs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dialogOf, withinLimit, cancelDialogs, slowSpec, slowAnswers } from "../src/selftest-wait.js";

// A pretend clock: wait(ms) moves it on at once
const clock = () => { const c = { now: 0 }; c.wait = async (ms) => { c.now += ms; }; return c; };

test("a dialog that opens after more than a second is found when the action's promise is given", async () => {
  const c = clock();
  const dlg = { title: "Switched to PLOS Genetics" };
  const open = () => (c.now >= 1500 ? dlg : null);   // (the server's answer about the figures took 1.5 s)
  const pending = new Promise(() => {});   // (changeJournal, waiting on its dialog)
  assert.equal(await dialogOf(open, pending, { wait: c.wait }), dlg);
  assert.ok(c.now >= 1500 && c.now < 2000);
});

test("without the action's promise the wait is still the quick second (a dialog that may not come)", async () => {
  const c = clock();
  assert.equal(await dialogOf(() => null, null, { wait: c.wait }), null);
  assert.equal(c.now, 1000);
});

test("an action that finishes without a dialog ends the wait at once", async () => {
  const c = clock();
  const done = Promise.resolve();
  await Promise.resolve();
  assert.equal(await dialogOf(() => null, done, { wait: c.wait }), null);
  assert.ok(c.now <= 25, `waited ${c.now} ms`);
});

test("a dialog that never comes ends the wait at the long limit", async () => {
  const c = clock();
  assert.equal(await dialogOf(() => null, new Promise(() => {}), { wait: c.wait, longMs: 5000 }), null);
  assert.equal(c.now, 5000);
});

test("a check that hangs fails after its limit, its dialogs let go of", async () => {
  let release;
  const hung = () => new Promise((r) => { release = r; });
  let cancelled = 0;
  const got = await withinLimit(hung, 30, { onTimeout: () => { cancelled++; release("let go"); }, graceMs: 50 });
  assert.deepEqual(got, { timedOut: true });
  assert.equal(cancelled, 1);
});

test("a check that finishes in time gives its answer, or its error", async () => {
  assert.deepEqual(await withinLimit(async () => "detail", 1000), { value: "detail" });
  const err = new Error("broke");
  assert.deepEqual(await withinLimit(() => { throw err; }, 1000), { error: err });
});

test("cancelDialogs cancels each open dialog as Escape does", () => {
  const seen = [];
  const d = (n) => ({ dispatchEvent: (e) => seen.push(`${n}:${e.type}`) });
  const doc = { querySelectorAll: (q) => (q === "dialog[open]" ? [d("a"), d("b")] : []) };
  assert.equal(cancelDialogs(doc), 2);
  assert.deepEqual(seen, ["a:cancel", "b:cancel"]);
});

test("PROSE_SELFTEST_SLOW: the calls it names are answered that much later, the others at once", async () => {
  assert.deepEqual(slowSpec("render=1500, figure_place=400,nonsense"), { render: 1500, figure_place: 400 });
  assert.deepEqual(slowSpec(null), {});
  const c = clock(), win = { fetch: async (url) => `answer to ${url}` }, real = win.fetch;
  slowAnswers("", win, c.wait);
  assert.equal(win.fetch, real);
  slowAnswers("render=1500", win, c.wait);
  const ask = (method) => win.fetch("rpc", { body: JSON.stringify({ method, args: [] }) });
  assert.equal(await ask("hello"), "answer to rpc");
  assert.equal(await win.fetch("page.png"), "answer to page.png");
  assert.equal(c.now, 0);
  assert.equal(await ask("render"), "answer to rpc");
  assert.equal(c.now, 1500);
});
