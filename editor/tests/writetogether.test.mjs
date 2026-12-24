// Writing together as this window has it (writetogether.js), two whole editors and the real relay on this computer: what
// each of its parts does, one at a time. Whole lives at random are in lifecycles.test.mjs.
import { after as afterAll, before, test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { undo } from "prosemirror-history";
import { answers, asked, pair } from "./lifecycles.mjs";
import { relayProcess, sleep, until } from "./liverelays.mjs";
import { pandocToDoc } from "../src/pandoc.js";
import { differences } from "./fulllive.mjs";
import { commentSpans, detachedOf } from "../src/anchors.js";
import { FAULTS, LONG, STATES, after, isLong, reason } from "../src/livestates.js";
import { KINDS_THAT_WAIT, commandWaits, waits } from "../src/insession.js";
import { readInvitation } from "../src/livedoor.js";

let relay, n = 0;
before(async () => { relay = await relayProcess("--sessions", "1000"); });
afterAll(async () => { await relay.close(); });

const with2 = async (run, options) => { const p = await pair(relay.address, `t${++n}#`, options), was = answers.length; try { return await run(p); } finally { answers.splice(0, answers.length - was); p.over(); } };
// (how a question is answered from here on, in this test)
const say = (question, answer) => answers.unshift([question, answer]);
const live = (x) => until(() => x.live, () => `${x.name}: ${x.app.together.state} ${x.app.together.said}`);
const both = async (ann, ben) => { await ann.app.together.start(); await live(ann); await until(async () => await ben.app.together.look(), "the invitation"); await ben.app.together.join(); await live(ben); await alike(ann, ben); await until(() => ann.app.live.other?.here && ben.app.live.other?.here, "each knows of the other"); };
const alike = async (ann, ben) => {
  await until(() => [ann, ben].every((x) => x.live && !x.app.live.waiting && !x.app.live.back) && ann.app.live.live.last === ben.app.live.live.last, "both have everything");
  assert.deepEqual(differences([ann.app, ben.app]), []);
};
const by = (doc, kind) => { const out = {}; doc.descendants((x) => { for (const m of x.marks) if (m.type.name === kind && x.isText) out[m.attrs.author] = (out[m.attrs.author] || "") + x.text; return true; }); return out; };
const write = async (x, text, at = 3) => { x.app.select(at); await x.app.type(text); };

test("the states: each event leads somewhere known, every state can end, and what means nothing changes nothing", () => {
  for (const [name, events] of Object.entries(STATES)) {
    for (const to of Object.values(events)) assert.ok(STATES[to], `${name} leads to ${to}`);
    if (!["alone", "ended"].includes(name)) for (const e of ["fault", "leave"]) assert.equal(after(name, e), "ended", `${name}, ${e}`);
    assert.equal(after(name, "nothing of the kind"), name);
  }
  assert.deepEqual(["start", "ready", "lost", "back", "lost", "long", "backLong", "ready", "leave"].reduce((s, e) => [...s, after(s.at(-1), e)], ["alone"]),
    ["alone", "starting", "live", "away", "live", "away", "apart", "returning", "live", "ended"]);
  for (const why of FAULTS) assert.ok(reason(why, "Ben").length > 20 && !reason(why, "Ben").includes("stopped ("), why);
});

test("a time away is long past the minutes or the changes, and never with nothing written", () => {
  const ms = LONG.minutes * 60000;
  assert.deepEqual([isLong(ms, 1), isLong(ms + 1, 1), isLong(ms * 100, 0), isLong(1, LONG.changes), isLong(1, LONG.changes + 1)], [false, true, false, false, true]);
});

test("switched off, it's nowhere: no menu, nothing asked of Python, nothing connected to", () => with2(async ({ ann }) => {
  const { app } = ann, { together } = app, asks = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (...x) => { calls++; return asks(...x); };
  try {
    app.prefs = { ...app.prefs, together: false };
    assert.deepEqual(together.menu(), []);
    assert.equal(together.model(), null);
    for (let i = 0; i < 5; i++) together.tick();
    assert.equal(await together.look(), null);
    for (const what of ["liveStart", "liveJoin", "liveJoinLink", "liveLink"]) assert.ok(!(await together.run(what)));
    assert.equal(await together.start(), false);
    assert.equal(await together.joinLink("prose://join#x"), false);
  } finally { globalThis.fetch = asks; }
  assert.equal(calls, 0);
  assert.equal(ann.sockets.size, 0);
}));

test("switched off in the middle of a session, here or in another window: it's left with everything saved, and all of it goes", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  await write(ben, "Late rain. ");
  await alike(ann, ben);
  const asks = globalThis.fetch, told = [];
  let on = true;
  globalThis.fetch = (url, x) => { const { method, args } = JSON.parse(x.body); told.push(method + (method === "live_awake" ? ` ${args}` : "")); return method === "live_settings" && !on ? Promise.resolve({ json: async () => ({ result: { on: false, relay: null, code: false } }) }) : asks(url, x); };
  try {
    // (Ben's: another window's Settings; it's heard of at the next look)
    on = false;
    ben.app.together.askedOn = 0;
    ben.app.together.tick();
    await until(() => !ben.app.together.on, "heard of");
    on = true;
    ben.app.together.tick();
    await until(() => !ben.app.live && !ben.app.together.session, "Ben's has gone");
    assert.equal(ben.app.together.model(), null);
    assert.ok(told.includes("live_awake false"), told.join(" "));
    assert.ok(ben.doc.textContent.includes("Late rain. "));
    // (Ann's: this window's Settings, as they're saved)
    const was = ann.app.prefs;
    ann.app.prefs = { ...was, together: false };
    await ann.app.together.settingsSaved(was);
    assert.ok(!ann.app.live && !ann.app.together.session && !ann.app.dirty);
    assert.equal(ann.app.together.model(), null);
    await until(() => w.hidden.size === 0, "no invitation left");
    told.length = 0;
    for (const x of [ann, ben]) for (let i = 0; i < 3; i++) x.app.together.tick();
    assert.deepEqual(told, []);
  } finally { globalThis.fetch = asks; }
}));

test("started from a saved document only, with a relay, and once: what each is told", () => with2(async ({ w, ann, ben }) => {
  const { path } = ann.app;
  ann.app.path = null;
  await ann.app.together.start();
  assert.match(asked.at(-1), /^Save the document first: /);
  ann.app.path = path;
  const asks = globalThis.fetch;
  globalThis.fetch = async (url, x) => (JSON.parse(x.body).method === "live_settings" ? { json: async () => ({ result: { on: true, relay: null, code: false } }) } : asks(url, x));
  await ann.app.together.start().finally(() => { globalThis.fetch = asks; });
  assert.match(asked.at(-1), /^One thing to set up first: /);
  assert.ok(!ann.app.live && !ann.sockets.size);
  await ann.app.together.start();
  await live(ann);
  say(/^Someone has started already/, "Join");
  await ben.app.together.start();   // (Ben presses Start too: it's one session, not two)
  await live(ben);
  assert.equal(ben.app.live.key, ann.app.live.key);
  await alike(ann, ben);
  assert.equal(w.hidden.size, 1);
}));

test("back after a long time: what you wrote is tracked under your name, says so, and one ⌘Z takes it out whole, at the other's too", () => with2(async ({ ann, ben }) => {
  await both(ann, ben);
  ben.app.run("trackToggle");   // (off, for both)
  await until(() => !ann.app.live.track, "Track Changes off for both");
  const before = ben.doc.textContent;
  ben.drop();
  await until(() => ben.app.together.state === "away", "away");
  await write(ben, "Late rain. ", 11);
  await write(ben, "Wind. ", 55);
  await write(ann, "Early sun. ", 77);
  const said = ann.doc.textContent;
  ben.app.live.awayAt = Date.now() - LONG.minutes * 60000 - 1000;
  ben.app.together.tick();
  assert.equal(ben.app.together.state, "apart");
  assert.match(ben.app.together.model().line.text, /more than 10 minutes/);
  ben.back();
  await until(() => ann.doc.textContent !== said, "Ben's words at Ann's");
  await alike(ann, ben);
  assert.deepEqual(by(ann.doc, "insertion"), { Ben: "Late rain. Wind. " });
  assert.ok(ann.doc.textContent.includes("Early sun. "));
  assert.match(ben.app.sharing.model().line.text, /what you wrote went in as tracked changes/);
  undo(ben.app.state, ben.app.view.dispatch);
  assert.deepEqual(by(ben.doc, "insertion"), {});
  await alike(ann, ben);
  assert.equal(ann.doc.textContent.replace("Early sun. ", ""), before);
}));

test("back after a short time: what you wrote goes in as it is, with nothing said", () => with2(async ({ ann, ben }) => {
  await both(ann, ben);
  ben.app.run("trackToggle");
  await until(() => !ann.app.live.track, "Track Changes off for both");
  ben.drop();
  await write(ben, "Late rain. ", 11);
  await write(ann, "Early sun. ", 77);
  ben.back();
  await until(() => ann.doc.textContent.includes("Late rain. "), "Ben's words at Ann's");
  await alike(ann, ben);
  assert.deepEqual(by(ann.doc, "insertion"), {});
}));

test("Track Changes is one switch for both, whoever presses it, and each has their own back afterwards", () => with2(async ({ ann, ben }) => {
  await both(ann, ben);
  const first = ann.app.live.track;
  assert.equal(ben.app.live.track, first);
  for (const x of [ben, ann, ben]) {
    const was = ann.app.live.track;
    x.app.run("trackToggle");
    await until(() => ann.app.live.track === !was && ben.app.live.track === !was, `${x.name} turned it`);
  }
  const before = [ann, ben].map((x) => x.app.live.trackBefore);
  let left = null;
  const { tracked } = ben.app.live;
  ben.app.live.tracked = function said(is) { left = is; return tracked.call(this, is); };
  await ben.app.together.leave();
  assert.equal(left, before[1]);
}));

test("Accept and Reject of the change at the cursor, alone and in a session, the other's change too", () => with2(async ({ ann, ben }) => {
  const at = (x, text) => { let pos = null; x.doc.descendants((n, p) => { if (n.isText && n.text.includes(text.trim())) pos ??= p + n.text.indexOf(text.trim()) + 1; }); x.app.select(pos); };
  if (!by(ann.doc, "insertion").Ann) { ann.app.run("trackToggle"); await write(ann, "Alone. ", 11); if (!by(ann.doc, "insertion").Ann) { ann.app.run("trackToggle"); await write(ann, "Alone. ", 11); } }
  at(ann, "Alone. ");
  ann.app.run("accept");
  assert.ok(!by(ann.doc, "insertion").Ann && ann.doc.textContent.includes("Alone. "));
  await both(ann, ben);
  if (!ann.app.live.track) { ann.app.run("trackToggle"); await until(() => ben.app.live.track, "on for both"); }
  for (const [text, what] of [["Kept. ", "accept"], ["Refused. ", "reject"]]) {
    await write(ben, text, 11);
    await alike(ann, ben);
    assert.ok(by(ann.doc, "insertion").Ben.includes(text.trim()));
    at(ann, text);
    ann.app.run(what);
    await alike(ann, ben);
    assert.ok(!by(ben.doc, "insertion").Ben, what);
    assert.equal(ben.doc.textContent.includes(text.trim()), what === "accept");
  }
}));

test("a relay that isn't the one in Settings is used only once you say so, and not asked about again", () => with2(async ({ ann, ben }) => {
  await ann.app.together.start();
  await live(ann);
  ben.app.prefs = { ...ben.app.prefs, relay: "wss://relay.example.org", relaysJoined: [] };
  await until(async () => await ben.app.together.look(), "the invitation");
  say(/^Connect through /, "Cancel");
  assert.equal(await ben.app.together.join(), false);
  assert.match(asked.at(-1), /127\.0\.0\.1.*which isn’t the one in your Settings/);
  assert.equal(ben.sockets.size, 0, "nothing connected to before the answer");
  say(/^Connect through /, "Connect");
  await ben.app.together.join();
  await live(ben);
  assert.deepEqual(ben.app.prefs.relaysJoined, [relay.address]);
  const times = asked.filter((x) => /^Connect through /.test(x)).length;
  assert.equal(await ben.app.together.allowed(relay.address, "Ann"), true);
  assert.equal(asked.filter((x) => /^Connect through /.test(x)).length, times);
}));

test("someone with the link who isn't let in has nothing: not the key, not a word; and the next session has another key", () => with2(async ({ w, ann, ben }) => {
  await ann.app.together.start();
  await live(ann);
  const link = await ann.app.together.link(), { key } = ann.app.live, was = ben.doc;
  assert.ok(!link.includes(key));
  say(/asks to come in/, "Don’t Let In");
  assert.ok(!(await ben.app.together.joinLink(link)));
  assert.match(asked.at(-1), /^Not let in: /);
  assert.ok(ben.doc.eq(was) && !ben.app.live && !JSON.stringify(asked.filter((x) => !/^Ben asks/.test(x))).includes(key));
  const text = [...w.hidden.values()][0].text;
  await ann.app.together.end();
  assert.equal(w.hidden.size, 0);
  // (the old invitation, kept by someone: the relay has no such session)
  const old = readInvitation(text);
  say(/^Connect through /, "Connect");
  assert.ok(!(await ben.app.together.enter({ relay: old.relay, key: old.key, from: old.from, file: true, by: "Ann" })));
  assert.ok(!ben.app.live);
  await ann.app.together.start();
  await live(ann);
  assert.notEqual(ann.app.live.key, key);
}));

test("the first words typed, not sent yet as the document goes out whole again: in it once", () => with2(async ({ ann, ben }) => {
  await ann.app.together.start();
  await live(ann);
  const typing = write(ann, "First words. ", 11);
  assert.ok(ann.app.live.waiting && !ann.app.live.version);
  const invited = ann.app.together.invitation();   // (as when someone is let in by a link at that moment)
  await typing;
  await invited;
  await until(async () => await ben.app.together.look(), "the invitation");
  await ben.app.together.join();
  await live(ben);
  await alike(ann, ben);
  assert.equal(ben.doc.textContent.split("First words. ").length, 2);
}));

test("two whole documents on their way at once, written between: whoever joins takes the one their invitation is for", () => with2(async ({ ann, ben }) => {
  await ann.app.together.start();
  await live(ann);
  await write(ann, "Early sun. ", 11);
  await until(() => !ann.app.live.waiting, "sent");
  const { live: log } = ann.app.live, real = log.note.bind(log), held = [];
  log.note = (name, data) => (name === "doc" ? new Promise((done) => { held.push(() => done(real(name, data))); }) : real(name, data));
  ann.app.live.snapshot();   // (its answer is slow)
  await write(ann, "Late rain. ", 11);
  await until(() => !ann.app.live.waiting, "sent");
  const invited = ann.app.together.invitation();
  await until(() => held.length === 2, "the second");
  log.note = real;
  for (const go of held) go();
  const { from } = await invited, { session } = ann.app.together;
  assert.ok(from.version > 1);
  await ben.app.together.enter({ relay: ann.app.together.relay, key: session.key, from, file: true, by: "Ann" });
  await live(ben);
  await alike(ann, ben);
}));

test("the session's key is in the invitation alone: not in the file, a recovery copy, the settings, or on the relay's disk; nor is a word of the text there", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  await write(ann, "Unpublished birch leaves. ", 14);
  await alike(ann, ben);
  const { key } = ann.app.live, raw = Buffer.from(key, "base64url");
  for (const x of [ann, ben]) { x.app.recoveredRev = null; x.app.dirty = true; assert.ok(await x.app.writeRecovery()); }
  assert.ok(await ann.app.save(false));
  assert.ok([...w.hidden.values()].every((x) => x.text.includes(key)));
  const places = { file: [...w.files.values()], recovery: [...w.recovery.values()], settings: [ann, ben].map((x) => [x.app.prefs, x.app.settings]) };
  for (const [what, x] of Object.entries(places)) assert.ok(!JSON.stringify(x).includes(key), what);
  const disk = readdirSync(relay.folder).map((f) => readFileSync(join(relay.folder, f)));
  assert.ok(disk.length && disk.every((d) => !d.includes(key) && !d.includes(raw) && !d.includes("Unpublished") && !d.includes("birch")));
}));

test("the other's save is made by the starter's prose, and both know which text is on disk", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  await write(ben, "Late rain. ", 11);
  const saves = [...w.files.values()].at(-1).stamp;
  assert.ok(await ben.app.save(false));
  const f = w.files.get(w.file);
  assert.notEqual(f.stamp, saves);
  assert.match(f.by, /Ann/);
  assert.ok(!ann.app.dirty && !ben.app.dirty);
  assert.equal(ann.app.sharing.base, f.mark);
  assert.equal(ben.app.sharing.base, f.mark);
  // (written on: unsaved at both)
  await write(ann, "x", 14);
  await alike(ann, ben);
  assert.ok(ann.app.dirty && ben.app.dirty);
}));

test("a save asked for as the duties go to and fro: asked again, though they end where they were", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  await write(ben, "Late rain. ", 11);
  await alike(ann, ben);
  // (Ben's prose has just taken them as he asks; Ann's gets them back at once)
  const { live: log } = ben.app.live, real = log.note.bind(log);
  let once = true;
  log.note = (name, data) => {
    if (name !== "save?" || !once) return real(name, data);
    once = false;
    real("keeper", { to: ben.app.live.live.me });
    const asked = real(name, data);
    real("keeper", { to: ann.app.live.live.me });
    return asked;
  };
  assert.ok(await ben.app.save(false));
  log.note = real;
  assert.ok(!ben.app.dirty && !ann.app.dirty);
  assert.ok(ann.app.live.starter);
  assert.match(w.files.get(w.file).by, /Ann/);
}));

test("whoever came by a link has the duties for a moment: a save, and an end, are still the shared file's", () => with2(async ({ w, ann, ben }) => {
  await ann.app.together.start();
  await live(ann);
  const link = await ann.app.together.link();
  say(/asks to come in/, "Let In");
  await ben.app.together.joinLink(link);
  await live(ben);
  await write(ben, "Late rain. ", 11);
  await alike(ann, ben);
  const text = () => JSON.stringify(w.files.get(w.file).pandoc);
  // (as when Ann's connection was gone for a minute)
  const lend = async () => { ben.app.live.gave = ann.app.live.live.me; /* (not given back by itself) */ ann.app.live.give(ben.app.live.live.me); await until(() => ben.app.live.starter, "Ben has them"); };
  await lend();
  assert.ok(await ann.app.save(false));
  assert.ok(text().includes("Late") && !ann.app.dirty);
  await write(ann, "Wind. ", 11);
  await alike(ann, ben);
  await lend();
  await ben.app.together.end();
  await until(() => !ann.app.live && !ben.app.live, "both out of it");
  assert.ok(text().includes("Wind.") && !ann.app.dirty);
  assert.match(w.files.get(w.file).by, /Ann/);
}));

test("a setting changed as the duties go to the other: one setting for both, and it's the starter's once they're back", () => with2(async ({ ann, ben }) => {
  await both(ann, ben);
  const { live: a } = ann.app, { live: b } = ben.app, alikeNow = () => JSON.stringify(a.settings()) === JSON.stringify(b.settings());
  a.give(b.live.me);   // (as when her connection was gone for a minute)
  ann.app.settings.hyphenate = !ann.app.settings.hyphenate;
  const { hyphenate } = ann.app.settings;
  await until(() => a.starter && !b.starter && a.moves >= 2, "Ann has them back");
  await until(alikeNow, "the same settings");
  assert.equal(ben.app.settings.hyphenate, hyphenate);
}));

for (const crashed of [false, true]) test(`back ${crashed ? "after prose stopped" : "after a long time"}: a comment whose words went meanwhile, or that came and went, leaves the same behind for both`, () => with2(async ({ ann, ben }) => {
  const comment = async (x, from, to, words) => { x.app.select(from, to); assert.ok(x.app.comments.add()); const id = x.app.comments.active; x.app.comments.post(id, words); return id; };
  await both(ann, ben);
  const first = await comment(ann, 24, 28, "Sure?");
  const second = await comment(ann, 40, 44, "And this?");
  await alike(ann, ben);
  ben.app.run("trackToggle");
  await until(() => !ann.app.live.track, "Track Changes off for both");
  ben.drop();
  const own = await comment(ben, 60, 64, "Mine");
  for (const id of [own, first]) { const { from, to } = commentSpans(ben.doc).get(id); ben.app.view.dispatch(ben.app.state.tr.delete(from, to)); }
  undo(ben.app.state, ben.app.view.dispatch);
  await write(ann, "Early sun. ", 77);
  const { from, to } = commentSpans(ann.doc).get(second);
  ann.app.view.dispatch(ann.app.state.tr.delete(from, to));
  if (crashed) {
    ben.app.recoveredRev = null;
    ben.app.dirty = true;
    assert.ok(await ben.app.writeRecovery());
    const kept = await ben.crash();
    kept.t = 1;
    assert.ok(await ben.app.together.recovered(kept));
    await live(ben);
  } else {
    ben.app.live.awayAt = Date.now() - LONG.minutes * 60000 - 1000;
    ben.app.together.tick();
    ben.back();
  }
  await until(() => detachedOf(ben.app.state).has(second), "Ann's change at Ben's");
  await alike(ann, ben);
}));

test("a setting changed here that never went out, by a prose that stopped as the duties moved: it goes back to everyone's", () => with2(async ({ ann, ben }) => {
  await both(ann, ben);
  ben.app.live.gave = ann.app.live.live.me;   // (Ben keeps them, though Ann started)
  ann.app.live.give(ben.app.live.live.me);
  await until(() => ben.app.live.starter, "Ben has them");
  const { hyphenate } = ann.app.settings;
  ben.drop();
  ben.app.settings.hyphenate = !hyphenate;
  ben.app.recoveredRev = null;
  ben.app.dirty = true;
  assert.ok(await ben.app.writeRecovery());
  const kept = await ben.crash();
  await until(() => ann.app.live.starter, "Ann has them back");
  assert.ok(await ben.app.together.recovered(kept));
  await live(ben);
  await alike(ann, ben);
  await until(() => JSON.stringify(ann.app.live.settings()) === JSON.stringify(ben.app.live.settings()), "the same settings", 5000);
  assert.equal(ben.app.settings.hyphenate, hyphenate);
}));

test("ended while whoever came by a link was cut off: what they wrote meanwhile stays with them, unsaved, and they're told", () => with2(async ({ ann, ben }) => {
  await ann.app.together.start();
  await live(ann);
  const link = await ann.app.together.link();
  say(/asks to come in/, "Let In");
  await ben.app.together.joinLink(link);
  await live(ben);
  await alike(ann, ben);
  ben.app.dirty = false;
  ben.drop();
  await write(ben, "Late rain. ", 11);
  await ann.app.together.end();
  ben.back();
  await until(() => !ben.app.live, "Ben out of it");
  assert.ok(ben.doc.textContent.includes("Late rain. ") && ben.app.dirty);
  assert.notEqual(ben.app.together.why, "closed");
  assert.ok(ben.app.together.said.length > 20);
}));

test("the starter leaves: the other's prose saves from then on, and hands it back when the starter returns", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  await write(ben, "Late rain. ", 11);
  await ann.app.together.leave();
  await until(() => ben.app.live.starter, "Ben has the duties");
  assert.ok(!ann.app.dirty, "saved as it was handed on");
  await until(() => w.hidden.size === 1 && [...w.hidden.keys()][0].includes("Ben"), "one invitation, Ben's");
  await write(ben, "More. ", 11);
  assert.ok(await ben.app.save(false));
  assert.match(w.files.get(w.file).by, /Ben/);
  await until(async () => await ann.app.together.look(), "the invitation");
  await ann.app.together.join();
  await live(ann);
  await alike(ann, ben);
  assert.ok(ann.doc.textContent.includes("More. Late rain. "), ann.doc.textContent);
  assert.equal([ann, ben].filter((x) => x.app.live.starter).length, 1);
}));

const inFile = (w) => pandocToDoc(JSON.parse(JSON.stringify(w.files.get(w.file).pandoc))).doc.textContent;
const sameFile = (w, x) => assert.equal(inFile(w), x.doc.textContent, `${x.name}'s text is what's on disk`);

test("whoever saves leaves as a save is under way: what they leave behind is on disk, and what came after goes there by itself", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  await write(ben, "Late rain. ", 11);
  await alike(ann, ben);
  // (a save that has something to put in the text first, and waits for it to be in the log: as with someone else's version)
  const { session } = ann.app.together, settle = session.settle.bind(session), look = ann.app.sharing.beforeSave;
  let left = null, once = true;
  ann.app.sharing.beforeSave = async () => {
    ann.app.sharing.beforeSave = look;
    await write(ann, "Early sun. ", 77);
    session.settle = async (ms) => { session.settle = settle; left = ann.app.together.leave(); const got = await settle(ms); await sleep(80); return got; };
    return true;
  };
  // (and the other writes between the last save and the duties going over)
  const give = session.give.bind(session);
  session.give = async (...x) => {
    if (once) { once = false; await write(ben, "More wind. ", 11); await until(() => session.live.version > session.version || ann.doc.textContent.includes("More wind."), "Ben's words at Ann's prose"); session.go(); await sleep(30); }
    return give(...x);
  };
  ann.app.save(false);
  await until(() => left, "leaving");
  assert.ok(await left);
  assert.ok(!ann.app.dirty, "nothing unsaved");
  assert.ok(ann.doc.textContent.includes("Early sun. ") && !ann.doc.textContent.includes("More wind."), ann.doc.textContent);
  assert.ok([...w.track(ann.app.docId).kept.values()].some((x) => pandocToDoc(JSON.parse(JSON.stringify(x.pandoc))).doc.textContent === ann.doc.textContent), "what Ann has was saved");
  // (nobody presses ⌘S)
  await until(() => inFile(w).includes("More wind."), "Ben's prose saves what Ann's hadn't", 5000);
  await until(() => !ben.app.dirty, "and says so");
  sameFile(w, ben);
}));

test("something put in the text as the last save is made: saved again before the duties go", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  await write(ann, "Late rain. ", 11);
  const { session } = ann.app.together, write1 = ann.app.saveNow.bind(ann.app);
  let first = true, held = null;
  ann.app.saveNow = async (...x) => {
    const res = await write1(...x);
    if (first) { first = false; held = session.still; await write(ann, "By itself. ", 11); await sleep(60); }   // (a linked table's new numbers, say)
    return res;
  };
  assert.ok(await ann.app.together.leave());
  assert.equal(held, true, "typing waits");
  assert.ok(!session.still && !ann.app.together.leaving);
  assert.ok(!ann.app.dirty);
  sameFile(w, ann);
  assert.ok(inFile(w).includes("By itself. "));
}));

test("whoever saves is gone without a word: the other's prose saves what they hadn't, unasked", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  await write(ann, "Late rain. ", 11);
  await write(ben, "Wind. ", 55);
  await alike(ann, ben);
  assert.ok(!inFile(w).includes("Late rain."));
  ann.drop();
  await until(() => ben.app.live.starter, "Ben has the duties", 20000);
  await until(() => inFile(w).includes("Late rain. ") && !ben.app.dirty, "saved", 5000);
  sameFile(w, ben);
}));

test("whoever came by a link has the duties, and leaves: the shared file has everything, unasked", () => with2(async ({ w, ann, ben }) => {
  await ann.app.together.start();
  await live(ann);
  const link = await ann.app.together.link();
  say(/asks to come in/, "Let In");
  await ben.app.together.joinLink(link);
  await live(ben);
  ben.app.live.gave = ann.app.live.live.me;   // (not given back by itself)
  ann.app.live.give(ben.app.live.live.me);
  await until(() => ben.app.live.starter, "Ben has them");
  await write(ben, "Late rain. ", 11);
  assert.ok(await ben.app.together.leave());
  await until(() => inFile(w).includes("Late rain. ") && !ann.app.dirty, "saved by Ann's prose", 5000);
  sameFile(w, ann);
}));

test("the starter leaves in the moment the other has joined, before knowing of them: their words stay with them, they're told so, and a save puts them in the file", () => with2(async ({ w, ann, ben }) => {
  await ann.app.together.start();
  await live(ann);
  // (what tells Ann that somebody's there is late)
  ann.app.live.seen = () => {};
  const { noted } = ann.app.live;
  ann.app.live.noted = function (x) { if (x.name !== "here" || x.mine) noted.call(this, x); };
  await until(async () => await ben.app.together.look(), "the invitation");
  await ben.app.together.join();
  await live(ben);
  ben.app.live.paused = true;   // (and what Ben types isn't on its way yet)
  await write(ben, "Late rain. ", 11);
  await ann.app.together.leave();
  await until(() => !ben.app.live, "Ben out of it");
  assert.ok(ben.doc.textContent.includes("Late rain. ") && ben.app.dirty && !ann.doc.textContent.includes("Late rain. "));
  assert.match(ben.app.together.said, /not in the shared file yet/);
  const inFile = () => pandocToDoc(structuredClone(w.files.get(w.file)).pandoc).doc.textContent.includes("Late rain. ");
  assert.ok(!inFile());
  assert.ok(await ben.app.save(false));
  assert.ok(inFile());
}));

test("browsing History goes on in a session; Restore, Combine and Compare wait, and say why", () => with2(async ({ ann, ben }) => {
  await both(ann, ben);
  assert.ok(!commandWaits(ann.app, "history"));
  for (const kind of ["restore", "combine"]) { assert.match(waits(ann.app, kind), /writ/, kind); assert.ok(ann.app.offNow(kind)); }
  await ben.app.together.end();
  await until(() => !ann.app.live && !ben.app.live, "both out of it");
  for (const kind of KINDS_THAT_WAIT) assert.ok(!waits(ann.app, kind), kind);
}));

// (the connection gone for good, long enough that each may save on their own)
const cutOff = async (...people) => {
  for (const x of people) x.drop();
  for (const x of people) { await until(() => x.app.together.state === "away", `${x.name} away`); x.app.live.awayAt = Date.now() - LONG.minutes * 60000 - 1000; x.app.together.tick(); }
};
const times = (text, words) => text.split(words).length - 1;

test("cut off for good, each saves their own: what they had written together is there once, and what they had taken out stays out", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  // (none of this is in the file yet: a paragraph made two, words in both, some taken out again)
  await write(ann, "Late rain fell. ", 11);
  ann.app.select(20);
  ann.app.press("Enter");
  await ann.app.type("Roots drank it. ");
  await write(ann, "Mistaken words. ", 11);
  for (let i = 0; i < 16; i++) ann.app.press("Backspace");
  await alike(ann, ben);
  assert.ok(!inFile(w).includes("Roots drank it. ") && !ann.doc.textContent.includes("Mistaken"));
  await cutOff(ann, ben);
  await write(ann, "Early sun. ", 11);
  await write(ben, "Some wind. ", ben.doc.content.size - 3);
  assert.ok(await ann.app.save(false));
  assert.ok(await ben.app.save(false));
  const text = inFile(w);
  for (const x of ["Roots drank it. ", "Early sun. ", "Some wind. ", "rain"]) assert.equal(times(text, x), 1, `${x}: ${text}`);
  assert.ok(!text.includes("Mistaken"), text);
  assert.deepEqual([ben.app.sharing.dropped, Object.keys(w.files.get(w.file).review.comments || {})], [[], []], "nothing to choose between");
  // (which session, up to where: its public id's start and a number, nothing that lets anyone in)
  const said = w.files.get(w.file).saved.both;
  assert.deepEqual([Object.keys(said).sort(), /^[0-9a-f]{16}$/.test(said.s), Number.isInteger(said.v)], [["s", "v"], true, true]);
}));

test("cut off, written on alone, and back in the same session: only what's new comes in, tracked", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  await write(ben, "Roots drank it. ", 11);
  await alike(ann, ben);
  await cutOff(ben);
  await write(ben, "Early sun. ", 11);
  assert.ok(await ben.app.save(false));
  assert.ok(!ben.app.live, "on their own");
  await write(ann, "Some wind. ", ann.doc.content.size - 3);
  ben.back();
  await until(async () => await ben.app.together.look(), "the invitation");
  await ben.app.together.join();
  await live(ben);
  await alike(ann, ben);
  for (const x of ["Roots drank it. ", "Early sun. ", "Some wind. "]) assert.equal(times(ann.doc.textContent, x), 1, `${x}: ${ann.doc.textContent}`);
}));

test("two whole documents on their way at once, as the duties move: whoever joins after the later one takes that, and knows whose the duties are", () => with2(async ({ ann, ben }) => {
  await both(ann, ben);
  await write(ann, "Late rain. ", 11);
  await alike(ann, ben);
  // (each one's document kept back: Ann's, of just before the duties moved, gets into the log after they did)
  const held = { Ann: [], Ben: [] };
  for (const x of [ann, ben]) { const { live: line } = x.app.live, note = line.note.bind(line); line.note = (name, data) => (name === "doc" ? new Promise((go) => { held[x.name].push(() => go(note(name, data))); }) : note(name, data)); }
  const first = ann.app.live.snapshot();
  await until(() => held.Ann.length, "Ann's document");
  ben.app.live.gave = ann.app.live.live.me;   // (they stay with Ben: not given back to whoever began)
  await ann.app.live.give(ben.app.live.live.me);
  await until(() => ben.app.live.starter && held.Ben.length, "Ben has the duties");
  assert.ok(!ann.app.live.starter);
  for (const go of held.Ann) go();
  await first;
  for (const go of held.Ben) go();
  await until(() => ben.app.live.snap?.at?.n === ben.app.live.snapAt, "Ben's document in the log");
  ann.crash();
  await until(async () => (await ann.app.together.look())?.from?.n === ben.app.live.snapAt, "the invitation, at its place");
  await ann.app.together.join();
  await live(ann);
  await alike(ann, ben);
  assert.deepEqual([ann.app.live.starter, ben.app.live.starter], [false, true]);
  assert.equal(ann.app.live.keeper, ben.app.live.live.me, "both know whose they are");
}));

test("quitting in the middle of it: what both have is in the file first, and what the other writes on is saved by theirs", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  await write(ann, "Late rain. ", 11);
  const quit = ann.app.saveToClose();   // (File ▸ Close, Quit: app/closing.py)
  await write(ben, "Some wind. ", ben.doc.content.size - 3);
  assert.equal(await quit, true);
  assert.ok(!ann.app.dirty && !ann.app.live, "nothing left to save, and out of it");
  assert.ok(inFile(w).includes("Late rain. "));
  await until(() => ben.app.live.starter && !ben.app.dirty, "Ben's prose saves");
  for (const x of ["Late rain. ", "Some wind. "]) assert.equal(times(inFile(w), x), 1, inFile(w));
}));

test("the duties come as it was being ended, and what waits in line is its end: over, and nothing more is done for it", () => with2(async ({ ann, ben }) => {
  await both(ann, ben);
  const { live: s, together } = ben.app;
  s.shut = s.closing = true;
  s.go = () => s.end("closed");
  together.keeper(true, { taken: true });
  assert.ok(!ben.app.live && !together.session);
  await sleep(60);   // (past the moment a save would be due: QUICK's 20 ms)
  assert.equal(together.why, "closed");
}));

test("a save still waiting when its session is left and another begun: it isn't the other's", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  const { live: s, together } = ann.app, other = { live: {} }, had = inFile(w);
  await write(ann, "Late rain. ", 11);
  ann.app.live.paused = true;
  together.combined = async () => { s.end("closed"); together.session = other; };
  Object.defineProperty(s, "unsent", { get: () => 11 });
  assert.equal(await ann.app.saveNow(false), null);
  assert.equal(inFile(w), had);
  // (and one whose session is another by the time it's written: that one hears nothing of it)
  together.writing = { session: s, version: 11, doc: ann.app.state.doc, rest: "" };
  together.wrote({ base: "mark", saved: {} });
  assert.deepEqual([together.session, "saved" in other], [other, false]);
  together.session = null;
}));

test("the duties go to the other and come back in the middle of a save: it's made all the same", () => with2(async ({ w, ann, ben }) => {
  await both(ann, ben);
  await write(ann, "Late rain. ", 11);
  const { live: s, together } = ann.app, made = together.write.bind(together);
  let first = true;
  together.write = async (...x) => {
    if (!first) return made(...x);
    first = false;
    s.keptBy(ben.app.live.live.me);
    await null;
    s.keptBy(s.live.me);
    return null;   // (they weren't this window's as it looked)
  };
  assert.ok(await together.save(false));
  assert.ok(inFile(w).includes("Late rain. ") && !ann.app.dirty);
}));

test("ended by the other in the moment this window's own end goes on, its save not made: over, with no error", () => with2(async ({ ann, ben }) => {
  await both(ann, ben);
  const { live: s, together } = ann.app;
  together.write = async () => { s.keptBy(ben.app.live.live.me); s.go = () => { delete s.go; s.end("closed"); }; return null; };
  assert.equal(await together.end(), true);
  assert.ok(!ann.app.live);
}));
