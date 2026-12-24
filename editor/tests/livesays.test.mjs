// Every sentence of writing together (livesays.js): one for each state, each reason it ends, each thing that waits, in
// plain words; and none written anywhere else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as says from "../src/livesays.js";
import { STATES, FAULTS, reason } from "../src/livestates.js";
import { COMMANDS_THAT_WAIT, KINDS_THAT_WAIT, commandReads, commandWaits, waits } from "../src/insession.js";

const src = (name) => readFileSync(new URL(`../src/${name}`, import.meta.url), "utf8");
const sentence = (s, what) => {
  assert.equal(typeof s, "string", what);
  assert.ok(s.length > 5 && !/undefined|null|NaN|\[object|\s\s/.test(s), `${what}: ${s}`);
};
const given = { who: "Ben", by: "Ben", here: true, met: true, mine: true, file: true, alone: false, since: "14:02", away: "14:02", minutes: 10, detail: "", name: "Birch", host: "relay.example.org", have: true, keys: "⌘S", figures: 2, on: true, why: "Because." };

test("every state has its words, with the other person there, away and not come yet", () => {
  for (const state of Object.keys(STATES)) {
    assert.ok(says.CHIP[state], `no words for ${state}`);
    if (["alone", "ended"].includes(state)) assert.equal(says.CHIP[state](given), "");
    else for (const more of [{}, { here: false }, { here: false, met: false, away: "" }]) sentence(says.CHIP[state]({ ...given, ...more }), state);
  }
  assert.equal(says.CHIP.live(given), "Writing with Ben");
  assert.equal(says.CHIP.live({ ...given, here: false }), "Ben is away, since 14:02");
  assert.equal(says.CHIP.live({ who: says.SOMEONE, met: true, away: "14:02" }), "Your co-author is away, since 14:02");
  for (const k of ["starting", "joining", "away", "apart"]) for (const detail of ["", "busy", "slow", "full", "replaced", "bad", "no such thing"]) sentence(says.LINE[k]({ ...given, detail }), `${k}, ${detail}`);
});

test("every reason it can end has its words, what the relay's client and prose itself give among them; one that's unknown still says nothing is lost", () => {
  const given = new Set([...src("liverelay.js").matchAll(/stop\("([a-z-]+)"/g), ...src("livesession.js").matchAll(/\.end\("([a-z-]+)"/g), ...src("writetogether.js").matchAll(/(?:\.end\(|why: )"([a-z-]+)"/g)].map((m) => m[1]));
  // (the errors that end it: the protocol's list, docs/live-protocol.md)
  for (const code of ["code", "version", "no-session", "ended", "too-big"]) given.add(code);
  for (const why of given) assert.ok(why in says.WHY_ENDED, `no words for ${why}`);
  assert.ok(given.size > 14, [...given].join());
  for (const why of FAULTS) for (const who of ["Ben", undefined]) sentence(reason(why, who), why);
  assert.match(reason("something new"), /You have everything you wrote/);
  // (whoever came by a link has no shared file, and isn't told of one)
  for (const why of ["closed", ...FAULTS, "something new"]) { sentence(reason(why, "Ben", false), why); assert.doesNotMatch(reason(why, "Ben", false), /shared file|next save/, why); }
  assert.equal(reason("left"), "");
});

test("everything that waits says why, in one sentence, wherever it's shown; and is in the panel's list", () => {
  const app = (starter) => ({ live: { over: false, starter } });
  for (const kind of KINDS_THAT_WAIT) {
    sentence(waits(app(false), kind), kind);
    assert.match(waits(app(false), kind), /^(Waits until you finish writing together: |Only the person who started )/);
    sentence(says.WAITING[kind], `${kind} in the list`);
  }
  assert.deepEqual(Object.keys(says.WAITING).sort(), [...KINDS_THAT_WAIT].sort());
  for (const name of COMMANDS_THAT_WAIT) { const why = commandWaits(app(false), name) || commandReads(app(false), name); sentence(why, name); assert.equal(commandWaits({ live: null }, name) || commandReads({ live: null }, name), null, name); }
});

test("the questions and notices: a title, a sentence or more, and nothing left open in them", () => {
  for (const [name, ask] of Object.entries(says.ASK)) for (const more of [{}, { alone: true }, { mine: false }, { file: false }, { by: "", who: says.SOMEONE, have: false }]) {
    const { title, text, note } = ask({ ...given, ...more });
    sentence(title, name);
    for (const t of [...text, ...(note ? [note] : [])]) sentence(t, name);
  }
  for (const [name, say] of Object.entries(says.SAY)) sentence(say(given), name);
  for (const [name, say] of Object.entries(says.HEARD)) sentence(say("Ben"), name);
  for (const [label, desc] of [...Object.values(says.DO), ...Object.values(says.BEGIN)]) { sentence(`${label} ……`, label); sentence(desc, label); }
});

test("plain words: the relay by that name only where its address is typed or missing; no word of how it's made", () => {
  const all = [];
  const walk = (x, path) => {
    if (typeof x === "string") all.push([path, x]);
    else if (typeof x === "function") { for (const g of [given, { ...given, mine: false, alone: true, here: false }]) { try { walk(x.length && /^\(?(who|time|name|n|hosts|kind)\b/.test(String(x)) ? x(String(x).startsWith("(n)") ? 3 : "Ben") : x(g), path); } catch (e) { assert.fail(`${path}: ${e.message}`); } } }
    else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) walk(v, `${path}.${k}`);
  };
  for (const [k, v] of Object.entries(says)) if (!["reason"].includes(k)) walk(v, k);
  assert.ok(all.length > 100);
  for (const [path, words] of all) {
    const text = words.replace("relay.example.org", "");
    if (!/^SETTINGS|noRelay|badAddress|WHY_ENDED\.(address|code)|NOWHERE/.test(path)) assert.doesNotMatch(text, /\brelays?\b/i, `${path}: ${text}`);
    assert.doesNotMatch(text, /\b(sync|websocket|session key|encrypt|protocol|client|cursor position|undefined)\b/i, `${path}: ${text}`);
    assert.doesNotMatch(text, /'/, `${path} has a straight apostrophe`);
  }
});

test("no sentence of it is written anywhere else", () => {
  for (const name of ["writetogether.js", "livepanel.js", "livesession.js", "livestates.js", "insession.js", "livecursors.js"]) {
    const code = src(name).replace(/^\s*(\/\/|\*|\/\*).*$/gm, "").replace(/console\.error\(.*$/gm, "").replace(/\s\/\/ .*$/gm, "").replace(/\s\/\*.*?\*\//g, "");
    const found = [...code.matchAll(/(["`])((?:(?!\1).)*[a-z’]{2,} [a-z’]{2,} [a-z’]{2,}(?:(?!\1).)*)\1/g)].map((m) => m[2]).filter((x) => !/[<{=(]|class=|^\w+ who-/.test(x));
    assert.deepEqual(found, [], name);
  }
});
