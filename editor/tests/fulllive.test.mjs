// Two and three of prose's own editors, with everything prose loads into one, doing what people do at random and
// at the same moment, joined by the session (livesession.js): afterwards each has the same document, marks with
// their names, comments, references and settings, what anyone typed is there, and what they took out is gone.
//  - one process, each change heard late, in pieces, or after a time away, by a clock of the test's own: a seed
//    does the same every time (node tests/fulllive.mjs <seed> '{"kind":"whole"}' for one alone)
//  - through the real relay on this computer, over a network that loses, delays and doubles messages and cuts
//    connections, several at a time (not the same twice)
// PROSE_BIG_SESSIONS=1: many more. PROSE_SESSIONS_FROM=<n>: other seeds.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { relayProcess } from "./liverelays.mjs";

const BIG = !!process.env.PROSE_BIG_SESSIONS, FROM = Number(process.env.PROSE_SESSIONS_FROM) || Math.floor(Math.random() * 1e6) + 1;
const SCRIPT = fileURLToPath(new URL("./fulllive.mjs", import.meta.url));
const HANDS = Math.max(2, Math.min(6, cpus().length - 2));

// Sessions shared out over a few processes: how many of each, and what they counted
async function many(how, sessions, options, before = []) {
  const each = Math.min(BIG ? 500 : 60, sessions), jobs = [];
  for (let i = 0; i < sessions; i += each) jobs.push([FROM + i, Math.min(each, sessions - i)]);
  const wrong = [], stats = {};
  const hand = async () => {
    for (let job; (job = jobs.shift());) {
      const out = await new Promise((done, fail) => {
        const child = spawn(process.execPath, [SCRIPT, how, ...before, ...job, JSON.stringify(options)].map(String), { stdio: ["pipe", "pipe", "pipe"] });
        let said = "", errors = "";
        child.stdout.on("data", (d) => { said += d; });
        child.stderr.on("data", (d) => { errors = (errors + d).slice(-4000); });
        child.on("error", fail);
        child.on("close", (code) => { try { done(JSON.parse(said.trim().split("\n").pop())); } catch { fail(new Error(`seeds from ${job[0]}: the process ended with ${code}: ${errors}`)); } });
      });
      wrong.push(...out.wrong);
      for (const [k, n] of Object.entries(out.stats)) stats[k] = (stats[k] || 0) + n;
    }
  };
  await Promise.all(Array.from({ length: HANDS }, hand));
  console.log(`${how} ${JSON.stringify(options)}, seeds from ${FROM}: ${JSON.stringify(stats)}`);
  assert.deepEqual(wrong.slice(0, 3), [], `${wrong.length} of ${sessions} went wrong: seeds ${wrong.map(([s]) => s).slice(0, 20)}`);
  assert.equal(stats.sessions, sessions);
  // (a break's own mark, which shows as nothing, struck across by one while the other takes the break back: 1 in 2,000)
  assert.ok((stats["an invisible mark left"] || 0) <= Math.max(2, sessions / 300), JSON.stringify(stats));
  return stats;
}
// Words gone that nobody took out: about one session in 20,000, where someone takes out nearly the whole document (or a
// stretch across a table's edge) and types over what's left before the other's words are in. Undo brings them back
function wordsKept(stats, sessions) {
  const lost = Object.keys(stats).filter((k) => k.startsWith("typed letters gone, seed"));
  assert.ok(lost.length <= Math.max(1, sessions / 5000), `${lost.length} of ${sessions} sessions lost words: ${lost.slice(0, 10)}`);
}
const limit = { timeout: 7200000 };
const n = (few, lots) => (BIG ? lots : few);
// (a quarter on a test machine of GitHub's, whose hour has the Python tests and the self-test in it too: CI)
const some = (few) => (process.env.CI ? few / 4 : few);
const slow = (few) => (process.env.CI ? few / 10 : few);   // (through the relay: 8 minutes on GitHub's Windows at a quarter)

for (const [name, sessions, options] of [
  ["everything people do", n(300, 20000), { kind: "whole" }],
  ["everything, tracked", n(300, 20000), { kind: "whole", track: true }],
  ["everything, tracked, three people", n(100, 5000), { kind: "whole", track: true, people: ["Ann", "Ben", "Cy"] }],
  ["text and settling, tracked", n(200, 20000), { kind: "text, settled", track: true }],
]) test(`${name}: the same document for everyone`, limit, async () => {
  const stats = await many("list", sessions, options);
  // (only copies of someone's waiting words, made by moving a stretch or a list put round it, go with an undo)
  assert.ok((stats["others' letters gone by undo"] || 0) < sessions / 2, "⌘Z takes back your own only");
});
test("text, tracked: Reject All gives back the document as it was", limit, async () => {
  const stats = await many("list", n(300, 20000), { kind: "text", track: true });
  assert.ok((stats["not as it was"] || 0) <= Math.max(2, stats.ends / 300), JSON.stringify(stats));
});
for (const track of [false, true]) test(`every letter another one${track ? ", tracked" : ""}: what's typed isn't lost or doubled, what's taken out stays out`, limit, async () => {
  const stats = await many("list", n(200, 20000), { kind: "letters", track }), few = stats.letters / 1000;
  wordsKept(stats, stats.sessions);
  assert.ok((stats["a letter typed, there twice"] || 0) <= few);
  assert.ok((stats["letters back that someone took out"] || 0) <= few * 5, JSON.stringify(stats));
  // (a deletion that would leave no paragraph at all isn't done: hundreds of letters at once, so it's counted by the time and not by the letter. 1 or 2 in 200 sessions, 8 at most)
  assert.ok((stats["a deletion of nearly everything, not done"] || 0) <= 10 + stats.sessions / 50, JSON.stringify(stats));
});
for (const track of [false, true]) test(`every letter another one, with a table and a figure${track ? ", tracked" : ""}: what's typed in a cell or a legend isn't lost or doubled, whatever is taken out round it`, limit, async () => {
  const stats = await many("list", n(200, 20000), { kind: "letters, tables", track }), few = stats.letters / 1000;
  wordsKept(stats, stats.sessions);
  assert.ok((stats["a letter typed, there twice"] || 0) <= few);
});
test("through the relay, on a bad network: the same document for everyone, two people and three", limit, async () => {
  const relay = await relayProcess("--sessions", "100000", "--members", "3");
  try {
    for (const [sessions, options] of [[n(slow(1600), 30000), { kind: "whole" }], [n(slow(1200), 30000), { kind: "whole", track: true }], [n(slow(400), 10000), { kind: "whole", track: true, people: ["Ann", "Ben", "Cy"] }], [n(slow(400), 10000), { kind: "letters" }]]) {
      const stats = await many("through", sessions, { ...options, takeBack: options.kind !== "whole" || BIG }, [relay.port]);
      if (options.kind === "letters") wordsKept(stats, sessions);
    }
  } finally { await relay.close(); }
});
