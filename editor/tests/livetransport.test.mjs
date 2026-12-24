// Writing together (docs/live-protocol.md): two copies of prose's side, over the real relay on this computer, on a
// bad network and past a dishonest relay. LIVE_MESSAGES=10000 sends as many through every kind of bad network
// (by default 10,000 on a good one and 1,000 on each bad one); LIVE_SEED=<n> repeats a run.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join as path } from "node:path";
import { after, before, test } from "node:test";
import { LOG, PRESENCE, b64, chain, fromB64, head, hex, newKey, openFrame, padded, random, sealFrame, sessionKeys } from "../src/livecrypt.js";
import { join, relayAddress, start } from "../src/liverelay.js";
import { knock, openDoor, readInvitation, readLink, writeInvitation, writeLink } from "../src/livedoor.js";
import { WORDS } from "../src/livewords.js";
import { HostedRelay, dice, hosted, relayProcess, sleep, through, until, wire } from "./liverelays.mjs";

const SEED = Number(process.env.LIVE_SEED) || Math.floor(Math.random() * 1e9);
const MANY = Number(process.env.LIVE_MESSAGES) || 0;
const QUICK = { tick: 10, answer: 250, gap: 60, beat: 80, presence: 10, retry: 10, retryMost: 100, quiet: 400, gone: 30000, turn: 5 };

let relay;
const open = [];
const live = (h) => { open.push(h); return h; };
before(async () => { relay = await relayProcess(); });
after(async () => { for (const h of open) h.stop("closed"); await relay.close(); });

const isLive = (h) => until(() => h.status.state === "live" || (h.status.state === "stopped" && assert.fail(`stopped: ${h.status.why} ${h.status.detail}`)), "live");
const stopped = (h) => until(() => h.status.state === "stopped" && h.status.why, "stopped");
const logOf = (h) => { const log = []; h.onSteps((e) => log.push(...e.steps)); h.log = log; return h; };
async function two({ relay: address = relay.address, ...more } = {}, other = more) {
  const key = newKey();
  const a = logOf(live(start(key, { relay: address, timing: QUICK, ...more })));
  await isLive(a);
  const b = logOf(live(join(key, { relay: address, timing: QUICK, ...other })));
  await isLive(b);
  return Object.assign([a, b], { key });
}

// --- keys and sealing

test("a session's values are the protocol's, and don't change from one version of prose to the next", async () => {
  const keys = await sessionKeys(b64(new Uint8Array(32).fill(7)));
  const sender = new Uint8Array(16).fill(1);
  assert.equal(keys.id.length, 32);
  const f = await sealFrame(await keys.seal(LOG, sender), { kind: LOG, n: 1, sender, counter: 1 }, { k: "n", n: "x", d: null }, keys.start);
  // (tests/test_live_relay.py works the same out from the document with another library)
  const want = JSON.parse(readFileSync(new URL("./fixtures/live-vector.json", import.meta.url), "utf8"));
  assert.deepEqual({ id: keys.id, auth: keys.auth, start: hex(keys.start), frame: hex(f), chain: hex(await chain(keys.start, f)) }, want);
});

test("a message opens only as it was sealed, in its place, after its chain", async () => {
  const keys = await sessionKeys(newKey()), sender = random(16);
  const key = await keys.seal(LOG, sender), what = { k: "s", v: 0, c: 1, s: [{ text: "birch ".repeat(200) }] };
  const f = await sealFrame(key, { kind: LOG, n: 5, sender, counter: 9 }, what, keys.start);
  assert.deepEqual(await openFrame(key, f, keys.start), what);
  assert.deepEqual({ ...head(f), sender: null }, { kind: LOG, n: 5, sender: null, from: hex(sender), counter: 9 });
  for (let i = 0; i < f.length; i++) {
    const g = f.slice();
    g[i] ^= 1 << (i % 8);
    assert.equal(await openFrame(key, g, keys.start), undefined, `byte ${i}`);
  }
  assert.equal(await openFrame(key, f, await chain(keys.start, f)), undefined);
  assert.equal(await openFrame(key, f), undefined);
  assert.equal(await openFrame(await keys.seal(PRESENCE, sender), f, keys.start), undefined);
  assert.equal(await openFrame(await keys.seal(LOG, random(16)), f, keys.start), undefined);
  assert.equal(await openFrame(await (await sessionKeys(newKey())).seal(LOG, sender), f, keys.start), undefined);
});

test("sizes are rounded, so a letter and a sentence look alike", async () => {
  assert.deepEqual([1, 256, 257, 5000, 65536, 65537, 200000].map(padded), [256, 256, 512, 8192, 65536, 131072, 262144]);
  const keys = await sessionKeys(newKey()), sender = random(16), key = await keys.seal(LOG, sender);
  const size = async (s) => (await sealFrame(key, { kind: LOG, n: 1, sender, counter: 1 }, s, keys.start)).length;
  assert.equal(await size("a"), await size("a sentence about alder and birch"));
});

test("a relay's address needs TLS, except on this computer", () => {
  for (const [typed, want] of [["relay.example.org", "wss://relay.example.org"], [" https://Relay.example.org/ ", "wss://relay.example.org"],
    ["wss://example.org/prose/", "wss://example.org/prose"], ["ws://127.0.0.1:99", "ws://127.0.0.1:99"], ["http://localhost:8787", "ws://localhost:8787"],
    ["ws://[::1]:1", "ws://[::1]:1"], ["ws://relay.example.org", null], ["http://relay.example.org", null], ["ws://127.0.0.1.example.org", null],
    ["ws://localhost@example.org", null], ["wss://example.org/#a", null], ["ftp://example.org", null], ["", null], [null, null]]) {
    assert.equal(relayAddress(typed), want, String(typed));
  }
});

test("an address without TLS stops at once, and nothing is connected to", async () => {
  let asked = 0;
  const h = start(newKey(), { relay: "ws://relay.example.org", carrier: () => { asked += 1; } });
  assert.equal(await stopped(h), "address");
  assert.equal(asked, 0);
});

// --- a good and a bad network

/** Each of two people sends `count` messages, whoever comes first; both logs end the same, with every message once. */
async function exchange(a, b, count, { during = async () => {} } = {}) {
  let going = true;
  const write = async (h, name) => {
    for (let i = 0; i < count; i++) {
      for (;;) {
        const r = await h.send([{ from: name, i }], name, h.version);
        if (r.accepted) break;
        if (h.status.state === "stopped") assert.fail(`${name} stopped: ${h.status.why} ${h.status.detail ?? ""} (LIVE_SEED=${SEED})`);
        await sleep(r.reason === "behind" ? 0 : 5);
      }
    }
  };
  const extra = during(() => going);
  await Promise.all([write(a, "a"), write(b, "b")]);
  going = false;
  await extra;
  await until(() => a.log.length >= 2 * count && b.log.length >= 2 * count, "the whole log", 120000);
  await sleep(50);
  assert.deepEqual(a.log, b.log);
  for (const name of ["a", "b"]) assert.deepEqual(a.log.filter((m) => m.from === name).map((m) => m.i), Array.from({ length: count }, (_, i) => i));
  assert.deepEqual(a.place(), b.place());
  assert.equal(a.version, 2 * count);
}

const limit = { timeout: 900000 };

// (2,000 on GitHub, where Windows takes minutes over 10,000)
test("a good network: 10,000 messages from two people, one log", limit, async () => {
  await exchange(...await two(), (MANY || (process.env.CI ? 2000 : 10000)) / 2);
});

test("the network is back after a long time: when the first try doesn't get through either, the next ones come soon", limit, async () => {
  let asked = [];
  const h = live(join(newKey(), { relay: relay.address, timing: { retry: 4, retryMost: 60000, tick: 2 }, carrier: () => { asked.push(Date.now()); throw new Error("no network"); } }));
  await until(() => h.status.tries >= 9, "tried for a while");   // (the next try is a second or more away)
  asked = [];
  h.retryNow();
  await until(() => asked.length >= 4, "four more", 900);
  assert.ok(h.status.tries < 9, String(h.status.tries));
});

const each = (n) => (MANY || n) / 2;
const chance = (seed) => dice(SEED + seed);

const FATES = {
  drop: (r) => (m) => (r() < 0.01 ? [] : [[m, 0]]),
  delay: (r) => { let free = 0; return (m) => { const now = Date.now(); free = Math.max(free, now + r() * 3); return [[m, free - now]]; }; },
  duplicate: (r) => (m) => (r() < 0.1 ? [[m, 0], [m, r() * 5]] : [[m, 0]]),
  reorder: (r) => (m) => [[m, r() < 0.1 ? r() * 8 : 0]],
  everything: (r) => (m) => (r() < 0.005 ? [] : r() < 0.05 ? [[m, r() * 5], [m, r() * 5]] : [[m, r() < 0.1 ? r() * 5 : 0]]),
};
for (const [name, fate] of Object.entries(FATES)) {
  test(`a bad network (${name}): one log, every message once`, limit, async () => {
    const r = chance(name.length);
    await exchange(...await two({ carrier: through(fate(r)) }, { carrier: through(fate(r)) }), each(1000));
  });
}

test("connections cut in the middle of messages: one log, every message once", limit, async () => {
  const r = chance(20), w = await wire(relay.port);
  const [a, b] = await two({ relay: w.address });
  w.cutAfter = () => 2000 + r() * 200000;
  await exchange(a, b, each(1000), { during: async (going) => { while (going()) { await sleep(20 + r() * 300); w.cut(); } } });
  await w.close();
});

test("the relay restarted and killed over and over: one log, every message once", limit, async () => {
  const own = await relayProcess(), r = chance(30);
  const [a, b] = await two({ relay: own.address });
  let times = 0;
  await exchange(a, b, each(1000), { during: async (going) => {
    while (going() || times < 2) {
      await sleep(100 + r() * 400);
      await (times % 2 ? own.stop() : own.kill());
      await own.start();
      times += 1;
    }
  } });
  a.stop("closed"); b.stop("closed");
  await own.close();
});

test("the hosted relay's rules give the same: good and bad networks", limit, async () => {
  const where = hosted(), r = chance(40);
  await exchange(...await two(where), each(1000));
  const bad = () => ({ ...where, carrier: through(FATES.everything(r), where.carrier) });
  await exchange(...await two(bad(), bad()), each(1000));
});

// --- coming late, coming back

for (const [kind, make] of [["the relay", () => ({})], ["the hosted relay", hosted]]) {
  test(`${kind}: a latecomer has the whole log, and one who comes back goes on from their place`, async () => {
    const where = { relay: relay.address, timing: QUICK, ...make() }, key = newKey();
    const a = logOf(live(start(key, where)));
    const notes = [];
    a.onNote((n) => notes.push(n));
    await isLive(a);
    await a.note("document", { text: "alder ".repeat(400000) });
    for (let i = 0; i < 40; i++) assert.ok((await a.send([{ i }, { i }], "a", a.version)).accepted);
    const b = logOf(live(join(key, where)));
    let got = null;
    b.onNote((n) => { got = n; });
    await isLive(b);
    assert.equal(got.data.text.length, 2400000);
    assert.deepEqual(b.log, a.log);
    assert.equal(notes[0].mine, true);
    const place = b.place();
    assert.deepEqual([place.n, place.version], [41, 80]);
    await b.close();
    assert.ok((await a.send([{ later: true }], "a", a.version)).accepted);
    const c = logOf(live(join(key, { ...where, place })));
    await isLive(c);
    assert.deepEqual(c.log, [{ later: true }]);
    assert.ok((await c.send([{ back: true }], "c", 81)).accepted);
    await until(() => a.log.at(-1).back, "c's steps");
  });

  test(`${kind}: a third person is kept out until there's room; ending is for everyone`, async () => {
    const where = { relay: relay.address, ...make() };
    const pair = await two(where), [a, b] = pair, { key } = pair;
    const c = live(join(key, { ...where, timing: QUICK }));
    await until(() => c.status.tries > 1, "c refused");
    assert.equal(c.status.state, "connecting");
    await b.close();
    await isLive(c);
    await a.close({ end: true });
    assert.equal(await stopped(c), "ended");
    assert.equal(await stopped(live(join(key, { ...where, timing: QUICK }))), "no-session");
  });
}

test("steps made on an older version are refused; one batch goes at a time; what's too big says so", async () => {
  const [a, b] = await two();
  assert.ok((await a.send([{}], "a", 0)).accepted);
  assert.deepEqual(await a.send([{}], "a", 0), { accepted: false, reason: "behind" });
  const first = a.send([{}], "a", 1);
  assert.deepEqual(await a.send([{}], "a", 1), { accepted: false, reason: "busy" });
  assert.ok((await first).accepted);
  await until(() => b.version === 2, "b has both");
  const big = Array.from({ length: 1500000 }, () => Math.random().toString(36)[2]).join("");
  assert.deepEqual(await a.send([{ big }], "a", 2), { accepted: false, reason: "too-big" });
  assert.ok((await a.send([{}], "a", 2)).accepted);
  a.stop("closed");
  assert.deepEqual(await a.send([{}], "a", 3), { accepted: false, reason: "stopped" });
});

test("while the relay is gone the status says so, notes wait, and it goes on by itself", async () => {
  const own = await relayProcess();
  const [a, b] = await two({ relay: own.address });
  await own.stop();
  await until(() => a.status.state === "away" && a.status.tries > 2, "away");
  assert.ok(a.status.since > Date.now() - 60000);
  assert.deepEqual(await a.send([{}], "a", 0), { accepted: false, reason: "away" });
  const waits = a.note("saved", 3);
  await own.start();
  assert.ok((await waits).accepted);
  assert.equal(a.status.state, "live");
  await until(() => b.last === 1, "b has the note");
  a.stop("closed"); b.stop("closed");
  await own.close();
});

test("people: seen while they're here, with what they show; gone when they leave", async () => {
  const [a, b] = await two();
  let people = [];
  a.onPresence((p) => { people = p; });
  b.setPresence({ name: "Birch", at: 12 });
  await until(() => people[0]?.data?.at === 12, "b's cursor");
  assert.equal(people[0].id, b.me);
  b.setPresence({ name: "x".repeat(70000).split("").map(() => Math.random().toString(36)[2]).join("") });
  await until(() => people[0]?.data === null, "too much to show is left out, not sent");
  await b.close();
  await until(() => !people.length, "b gone");
});

// --- a dishonest relay

/** Two people past `fate`, which sees and changes every message, on both sides. */
async function past(fate) {
  const [a, b] = await two({ carrier: through((m, up) => fate("a", m, up)) }, { carrier: through((m, up) => fate("b", m, up)) });
  return [a, b];
}
const kindOf = (m) => (typeof m === "string" ? 0 : new Uint8Array(m)[1]);
const numberOf = (m) => Number(new DataView(m).getBigUint64(2));
const renumber = (m, n) => { const c = m.slice(0); new DataView(c).setBigUint64(2, BigInt(n)); return c; };
const plain = (m) => [[m, 0]];

async function caught(fate, wants, { go = async () => {}, say = 6 } = {}) {
  const [a, b] = await past(fate);
  const talk = async (h, name) => {
    for (let i = 0; i < say && h.status.state !== "stopped"; i++) {
      const r = await h.send([{ name, i }], name, h.version);
      if (!r.accepted) await sleep(5);
    }
  };
  await talk(a, "a");
  await go(a, b);
  await talk(b, "b");
  const why = await until(() => [a, b].map((h) => h.status.state === "stopped" && h.status.why).find(Boolean), "caught");
  assert.ok(wants.includes(why), `${why}, not ${wants}`);
  // (nothing false was handed on: each log is a beginning of the true one)
  const n = Math.min(a.log.length, b.log.length);
  if (!wants.includes("forked")) assert.deepEqual(a.log.slice(0, n), b.log.slice(0, n));
  a.stop("closed"); b.stop("closed");
}

test("a flipped bit is caught wherever it is (100 places)", async () => {
  const r = chance(50);
  for (let i = 0; i < 100; i++) {
    await caught((who, m, up) => {
      if (who !== "b" || up || kindOf(m) !== LOG || numberOf(m) !== 3) return plain(m);
      const c = m.slice(0);
      const at = 10 + Math.floor(r() * (c.byteLength - 10));   // (after the number: that is the next test's)
      new Uint8Array(c)[at] ^= 1 << Math.floor(r() * 8);
      return plain(c);
    }, ["altered", "protocol"]);
  }
});

test("an old message given a new number is caught", async () => {
  let old = null;
  await caught((who, m, up) => {
    if (who !== "b" || up || kindOf(m) !== LOG) return plain(m);
    if (numberOf(m) === 1) old = m;
    return plain(numberOf(m) === 4 ? renumber(old, 4) : m);
  }, ["altered"]);
});

test("two messages swapped are caught", async () => {
  let held = null;
  await caught((who, m, up) => {
    if (who !== "b" || up || kindOf(m) !== LOG) return plain(m);
    if (numberOf(m) === 3) { held = m; return []; }
    if (numberOf(m) === 4 && held) { const h = held; held = null; return [[renumber(m, 3), 0], [renumber(h, 4), 0]]; }
    return plain(m);
  }, ["altered"]);
});

test("a second message under a number already had is caught", async () => {
  await caught((who, m, up) => (who === "b" && !up && kindOf(m) === LOG && numberOf(m) === 4 ? [[m, 0], [renumber(m, 2), 0]] : plain(m)), ["forked"]);
});

test("one message left out, and the rest passed on under its number, is caught", async () => {
  await caught((who, m, up) => {
    if (who !== "b" || up || kindOf(m) !== LOG) return plain(m);
    return numberOf(m) === 2 ? [] : plain(numberOf(m) > 2 ? renumber(m, numberOf(m) - 1) : m);
  }, ["altered"]);
});

test("messages held back are caught when the other says it has them", async () => {
  // b is told the log ends at 2, whatever it asks; the presence of a goes through
  await caught((who, m, up) => {
    if (who !== "b" || up) return plain(m);
    if (kindOf(m) === LOG) return numberOf(m) > 2 ? [] : plain(m);
    if (typeof m !== "string") return plain(m);
    const o = JSON.parse(m);
    if (o.last > 2) { o.last = 2; if (o.n > 2) o.n = 2; }
    return plain(JSON.stringify(o));
  }, ["withheld"]);
});

test("two people given different logs find out, from the first message or sign of life that crosses", async () => {
  for (let i = 0; i < 20; i++) {
    // The relay keeps two sessions, one for each, and passes one's presence (or steps) to the other.
    const mine = new HostedRelay(), theirs = new HostedRelay();
    const lines = {};
    const split = (who, host) => (url) => {
      const s = through((m, up) => {
        if (up && kindOf(m) === (i % 2 ? PRESENCE : LOG)) setImmediate(() => lines[who === "a" ? "b" : "a"]?.onmessage?.({ data: Uint8Array.from(m).buffer }));
        return plain(m);
      }, host.carrier)(url);
      lines[who] = s;
      return s;
    };
    const key = newKey(), where = { relay: "ws://localhost", timing: QUICK };
    const a = logOf(live(start(key, { ...where, carrier: split("a", mine) })));
    const b = logOf(live(start(key, { ...where, carrier: split("b", theirs) })));
    await Promise.all([isLive(a), isLive(b)]);
    const talk = async (h, name) => { for (let k = 0; k < 5 && h.status.state === "live"; k++) await h.send([{ name, k }], name, h.version); };
    await Promise.all([talk(a, "a"), talk(b, "b")]);
    const why = await until(() => [a, b].map((h) => h.status.state === "stopped" && h.status.why).find(Boolean), "the fork found");
    assert.ok(["forked", "altered"].includes(why), why);
    a.stop("closed"); b.stop("closed");
  }
});

test("a welcome that comes twice, the second late, isn't taken for a log that has shrunk", async () => {
  const [a, b] = await past((who, m, up) => (!up && kindOf(m) === 0 && m.includes('"welcome"') ? [[m, 0], [m, 60]] : plain(m)));
  for (const end = Date.now() + 200; Date.now() < end;) assert.ok((await a.send([{}], "a", a.version)).accepted, a.status.why);
  await until(() => b.last === a.last, "b has all");
});

test("a relay that has lost part of the log is caught", async () => {
  const host = new HostedRelay();
  const [a, b] = await two({ relay: "ws://localhost", carrier: host.carrier });
  for (let i = 0; i < 5; i++) await a.send([{ i }], "a", a.version);
  await until(() => b.last === 5, "b has five");
  host.sessions.get(a.keys.id).db.exec("DELETE FROM log WHERE n > 3");
  b.drop(); b.retryNow();
  assert.equal(await stopped(b), "lost");
});

test("a relay that takes nothing and says nothing isn't shown as live", async () => {
  const [a, b] = await past((who, m, up) => (who === "a" && up && kindOf(m) === LOG ? [] : plain(m)));
  a.send([{}], "a", 0);
  await until(() => a.status.state === "away", "away");
  assert.equal(b.last, 0);
});

test("a session the relay has forgotten has ended, for the one who started it too", async () => {
  const host = new HostedRelay(), where = { relay: "ws://localhost", carrier: host.carrier };
  const [a, b] = await two(where);
  await a.send([{}], "a", 0);
  b.stop("closed");
  const { session, state } = host.sessions.get(a.keys.id);
  await session.alarm();
  assert.ok(session.stored() && state.alarm > Date.now(), "kept while someone is there");
  const line = a.socket;
  a.connect = () => {};   // (away, for now)
  line.close();
  a.drop();
  await until(() => !session.members().length, "nobody there");
  await session.alarm();
  assert.equal(session.stored(), null);
  delete a.connect;
  a.retryAt = 1;
  assert.equal(await stopped(a), "ended");
});

test("an old recording of someone's presence doesn't make them be here", async () => {
  const taken = [];
  const pair = await two({ carrier: through((m, up) => { if (up && kindOf(m) === PRESENCE) taken.push(m); return plain(m); }) }, {}), [a] = pair, { key } = pair;
  a.setPresence({ name: "Alder" });
  await until(() => taken.length > 3, "a recording");
  a.stop("closed");
  let shown = 0, back = null;
  const c = live(join(key, { relay: relay.address, timing: QUICK, carrier: (url) => { back = through(plain)(url); return back; } }));
  c.onPresence((p) => { shown += p.filter((x) => x.id === a.me).length; });
  await isLive(c);
  for (const m of taken) back.onmessage({ data: Uint8Array.from(m).buffer });
  await c.after(() => {});
  assert.ok(c.people.has(a.me), "it opened");
  assert.equal(shown, 0);
});

// --- what the relay has

test("nothing readable is on the relay's disk or in its log, and an ended session is off the disk", async () => {
  const own = await relayProcess();
  const pair = await two({ relay: own.address }), [a, b] = pair, { key } = pair;
  a.setPresence({ name: "Hornbeam Person" });
  await a.note("document", "Betula pendula in the north");
  for (let i = 0; i < 30; i++) await a.send([{ slice: "Betula pendula" }], "a", a.version);
  await until(() => b.last === 31, "b has all");
  const { id, auth } = a.keys;
  a.stop("closed"); b.stop("closed");
  await own.stop();
  const disk = readdirSync(own.folder).map((f) => readFileSync(path(own.folder, f)));
  const secrets = ["Betula", "pendula", "Hornbeam", key, auth, "slice"].map((s) => Buffer.from(s)).concat([Buffer.from(fromB64(key)), Buffer.from(fromB64(auth))]);
  for (const s of secrets) for (const d of disk) assert.equal(d.indexOf(s), -1);
  const said = JSON.stringify(own.log) + own.errors();
  for (const s of ["Betula", "Hornbeam", key, auth, id, "127.0.0.1", "Traceback"]) assert.ok(!said.includes(s), s);
  assert.ok(disk.some((d) => d.indexOf(Buffer.from(id)) >= 0));
  await own.start();
  const c = live(join(key, { relay: own.address, timing: QUICK }));
  await isLive(c);
  await c.close({ end: true });
  await until(() => own.log.some((l) => l.event === "ended"), "ended");
  await own.stop();
  for (const f of readdirSync(own.folder)) assert.equal(readFileSync(path(own.folder, f)).indexOf(Buffer.from(id)), -1, f);
  await own.close();
});

// --- the invitation, the link and the door

test("the invitation and the link are read as they were written, and nothing else is", () => {
  const it = { relay: "wss://relay.example.org", key: newKey() }, place = { n: 7, version: 40, chain: newKey() };
  assert.deepEqual(readInvitation(writeInvitation({ ...it, since: 5 })), { ...it, from: null, by: "", since: 5 });
  assert.deepEqual(readInvitation(writeInvitation({ ...it, from: place, by: "Ann", since: 5 })), { ...it, from: place, by: "Ann", since: 5 });
  assert.equal(readInvitation(writeInvitation({ ...it, from: { ...place, chain: "short" } })).from, null, "a place that isn't one: from the beginning");
  assert.deepEqual(readLink(`Here: ${writeLink(it)} (from Alder)`), it);
  assert.ok(!writeLink(it).split("#")[0].includes(it.key));
  for (const bad of ["", "{}", "[]", "null", '{"prose-live":1,"relay":"ws://relay.example.org","key":"' + it.key + '"}', '{"prose-live":1,"relay":"wss://a.example","key":"short"}']) {
    assert.equal(readInvitation(bad), null, bad);
  }
  assert.deepEqual(readInvitation('{"prose-live":2}'), { newer: true });
  assert.deepEqual(readLink("prose://join#2.abc"), { newer: true });
  for (const bad of ["prose://join#1.abc", "https://example.org/#1.a.b", null]) assert.equal(readLink(bad), null);
});

test("the four words come from a list of 256 different ones", () => {
  assert.equal(new Set(WORDS).size, 256);
  assert.ok(WORDS.every((w) => /^[a-z]{3,10}$/.test(w)));
});

test("by a link: asked, the same four words on both sides, let in with the session's key; or refused", async () => {
  const invitation = { relay: relay.address, key: newKey() };
  const asked = [];
  const door = openDoor({ invitation, timing: QUICK, onAsk: (x) => asked.push(x) });
  live(door.live);
  await isLive(door.live);
  const link = readLink(door.link);
  assert.notEqual(link.key, invitation.key);
  let words = null;
  const first = knock(link, { name: "Hazel", timing: QUICK, onWords: (w) => { words = w; } });
  await until(() => asked.length && words, "asked");
  assert.equal(asked[0].name, "Hazel");
  assert.deepEqual(asked[0].words, words);
  assert.equal(words.length, 4);
  await asked[0].refuse();
  assert.equal(await first.answer, null);
  const second = knock(link, { name: "Rowan", timing: QUICK });
  await until(() => asked.length === 2, "asked again");
  await asked[1].letIn();
  const got = await second.answer;
  assert.deepEqual({ relay: got.relay, key: got.key }, invitation);
  await door.close();
  assert.equal(await knock(link, { name: "Late", timing: QUICK }).answer, null);
});

test("someone at the door who changes their key after promising it isn't shown", async () => {
  const asked = [];
  const door = openDoor({ invitation: { relay: relay.address, key: newKey() }, timing: QUICK, onAsk: (x) => asked.push(x) });
  live(door.live);
  await isLive(door.live);
  const { key } = readLink(door.link);
  const guest = live(join(key, { relay: relay.address, timing: QUICK }));
  const answers = [];
  guest.onNote((n) => { if (!n.mine && n.name === "answer") answers.push(n); });
  await isLive(guest);
  await guest.note("ask", { name: "Sly", commit: b64(random(32)) });
  await until(() => answers.length, "answered");
  await guest.note("reveal", { key: b64(random(65)), r: b64(random(32)) });
  await guest.note("reveal", { key: null, r: 4 });
  await until(() => door.live.last === guest.last, "read");
  await sleep(20);
  assert.equal(asked.length, 0);
});
