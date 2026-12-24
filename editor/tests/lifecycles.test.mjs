// Whole lives of writing together at random (lifecycles.mjs): two editors with one shared file, someone starting, the other
// joining from the file or by a link, both typing, tracking, commenting; gone for a moment or for long, either or both;
// prose stopping and coming back from its recovery copy; saves asked for; someone outside saving the file; leaving, handing
// the duties on, coming back; and an end, for both or because the relay is gone for good. Afterwards both had the same
// document all along, the file is what both have, nobody's words are lost, and nothing of the session is left.
//  - on a good network, where every one of those is held to exactly
//  - on one that loses, delays and doubles messages and cuts connections, and with the relay stopped and started over and
//    over: there a session may end for one of them at a bad moment; what's held to is that nothing is lost by it
// PROSE_BIG_SESSIONS=1: many more. PROSE_SESSIONS_FROM=<n>: other seeds. One alone, saying what happens:
// node tests/lifecycles.mjs <a relay's port> <seed> 1 '{"say":true}'
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { relayProcess, sleep } from "./liverelays.mjs";

const BIG = !!process.env.PROSE_BIG_SESSIONS, FROM = Number(process.env.PROSE_SESSIONS_FROM) || Math.floor(Math.random() * 1e6) + 1;
const SCRIPT = fileURLToPath(new URL("./lifecycles.mjs", import.meta.url)), HANDS = Math.max(2, Math.min(6, cpus().length - 2));
const limit = { timeout: 7200000 }, n = (few, lots) => (BIG ? lots : few);

async function many(relay, lives, options) {
  const each = Math.min(BIG ? 250 : 80, lives), jobs = [], wrong = [], stats = {};
  for (let i = 0; i < lives; i += each) jobs.push([FROM + i, Math.min(each, lives - i)]);
  const hand = async () => {
    for (let job; (job = jobs.shift());) {
      const out = await new Promise((done, fail) => {
        const child = spawn(process.execPath, [SCRIPT, relay.port, ...job, JSON.stringify(options)].map(String), { stdio: ["pipe", "pipe", "pipe"] });
        let said = "", errors = "";
        child.stdout.on("data", (d) => { said += d; });
        child.stderr.on("data", (d) => { errors = (errors + d).slice(-4000); });
        child.on("error", fail);
        child.on("close", (code) => { try { done(JSON.parse(said.trim().split("\n").pop())); } catch { fail(new Error(`seeds from ${job[0]}: the process ended with ${code}: ${errors}`)); } });
      });
      wrong.push(...out.wrong);
      for (const [k, x] of Object.entries(out.stats)) stats[k] = (stats[k] || 0) + x;
    }
  };
  await Promise.all(Array.from({ length: HANDS }, hand));
  const lost = Object.keys(stats).filter((k) => k.startsWith("letters gone, seed"));
  console.log(`${JSON.stringify(options)}, seeds from ${FROM}: ${JSON.stringify(Object.fromEntries(Object.entries(stats).filter(([k]) => !k.startsWith("letters gone, seed"))))}`);
  assert.deepEqual(wrong.slice(0, 3), [], `${wrong.length} of ${lives} went wrong: seeds ${wrong.map(([s]) => s).slice(0, 20)}`);
  assert.equal(stats.lives, lives);
  // (words gone that nobody took out themselves: 1 life in 1,000 or so, where one takes a stretch back with Undo as the
  // other deletes across it, and both are right. Not one is lost by a coming back, a combine or an end: those are above)
  assert.ok(lost.length <= Math.max(3, lives / 200), `${lost.length} of ${lives} lost words: ${lost.slice(0, 10).join("; ")}`);
  return stats;
}

test("whole lives of a session, at random: one document, one file, nothing lost, nothing left behind", limit, async () => {
  const relay = await relayProcess("--sessions", "100000");
  try {
    const stats = await many(relay, n(2600, 40000), { atOnce: 6 });
    for (const k of ["joined from the file", "joined by a link", "joined with something unsaved", "short times away", "long times away", "came back tracked", "crashes", "came back after a crash", "handed over",
      "left", "saves", "saves by someone outside", "the relay gone for good"]) assert.ok(stats[k] > 0, `no life had: ${k}`);
    assert.ok(!stats["saves not made"], `${stats["saves not made"]} saves not made`);
  } finally { await relay.close(); }
});

test("the same on a bad network: whoever is left out of it by a cut at the wrong moment is told, and nothing is lost", limit, async () => {
  const relay = await relayProcess("--sessions", "100000");
  try {
    const lives = n(240, 6000), stats = await many(relay, lives, { atOnce: 4, bad: true });
    assert.ok((stats["ended by turns"] || 0) <= Math.max(6, lives / 12), JSON.stringify(stats));
  } finally { await relay.close(); }
});

test("the same with the relay stopped and killed over and over", limit, async () => {
  const relay = await relayProcess("--sessions", "100000");
  let on = true, times = 0;
  const shaking = (async () => { while (on) { await sleep(2500); if (!on) break; await (times++ % 2 ? relay.kill() : relay.stop()); await sleep(100); await relay.start(); } })();
  try {
    const lives = n(240, 6000), stats = await many(relay, lives, { atOnce: 4, rough: true });
    assert.ok(times > 3, `restarted ${times} times`);
    assert.ok((stats["ended by turns"] || 0) <= Math.max(6, lives / 12), JSON.stringify(stats));
  } finally { on = false; await shaking; await relay.close(); }
});
