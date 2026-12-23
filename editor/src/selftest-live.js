// The self-test's check that this window can carry writing together (liverelay.js): that it has what the
// protocol needs on the editor's own page (Web Crypto, compression, a WebSocket to another address), and
// that two sessions in it talk through the real relay, which api_shared.py's selftest_live_relay starts on this computer.
// Then two people writing together: this window and a second one of prose's own, each a whole editor, joined by
// livesession.js (loaded by the self-test and the tests alone) through that relay, both pressing keys at once.

import { call } from "./rpc.js";
import { knock, openDoor, readLink } from "./livedoor.js";
import { join, missing, newKey, start } from "./liverelay.js";
import { startSession, joinSession } from "./livesession.js";
import { TextSelection } from "prosemirror-state";
import { undoDepth } from "prosemirror-history";
import { isSuggestChangesEnabled } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { IS_MAC } from "./keys.js";
import { detachedOf } from "./anchors.js";
import { threadsOf } from "./threads.js";
import { rejectAll } from "./track.js";
import { saysTracked } from "./selftest-tracked.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until2 = async (what, ms) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await what()) return true; await wait(80); } return false; };
const until = async (what, ms = 30000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (what()) return true; await new Promise((r) => setTimeout(r, 50)); } return false; };

export async function liveChecks({ check, app }) {
  await check("Writing together: this window can seal, open and carry messages through a relay, two people have one log, and a link lets someone in", async () => {
    const lacks = missing();
    if (lacks) return `this window has no ${lacks}`;
    const { relay } = await call("selftest_live_relay");
    if (!relay) return true;   // (not a checkout: no relay here to talk to)
    const all = [];
    try {
      const key = newKey(), logs = [[], []];
      let people = [];
      const a = start(key, { relay }), b = join(key, { relay });
      all.push(a, b);
      a.onSteps((e) => logs[0].push(...e.steps));
      b.onSteps((e) => logs[1].push(...e.steps));
      a.onPresence((p) => { people = p; });
      // (b may come before the session is there: then it's joined again)
      if (!await until(() => a.status.state === "live")) return `a: ${JSON.stringify(a.status)}`;
      let c = b;
      if (!await until(() => b.status.state !== "connecting") || b.status.state !== "live") {
        c = join(key, { relay });
        all.push(c);
        logs[1].length = 0;
        c.onSteps((e) => logs[1].push(...e.steps));
        if (!await until(() => c.status.state === "live")) return `b: ${JSON.stringify(c.status)}`;
      }
      c.setPresence({ name: "Dana" });
      const write = async (h, name) => {
        for (let i = 0; i < 20;) {
          const r = await h.send([{ name, i, text: "é 𝛼 birch ".repeat(i * 20) }], name, h.version);
          if (r.accepted) i++; else await new Promise((done) => setTimeout(done, 20));
        }
      };
      await Promise.race([Promise.all([write(a, "a"), write(c, "b")]), new Promise((done) => setTimeout(done, 30000))]);
      if (!await until(() => logs[0].length === 40 && logs[1].length === 40)) return `logs of ${logs.map((l) => l.length)}: ${JSON.stringify([a.status, c.status])}`;
      if (JSON.stringify(logs[0]) !== JSON.stringify(logs[1])) return "two different logs";
      if (!await until(() => people[0]?.data?.name === "Dana")) return "nobody seen";
      const door = openDoor({ invitation: { relay, key }, onAsk: (x) => { if (x.name === "Robin") x.letIn(); } });
      all.push(door.live);
      if (!await until(() => door.live.status.state === "live")) return `door: ${JSON.stringify(door.live.status)}`;
      const guest = knock(readLink(door.link), { name: "Robin" });
      all.push(guest.live);
      const got = await Promise.race([guest.answer, new Promise((done) => setTimeout(done, 30000))]);
      return got?.key === key || `the door gave ${JSON.stringify(got)}`;
    } finally {
      for (const h of all) h.stop("closed");
      await call("selftest_live_relay", false);
    }
  });

  await check("Writing together, two windows of prose through a relay: both type at the same moments, in one paragraph and at one place, cross out, press Return, comment and take back; both end with the same document, every letter once and under its writer's name, and Reject All gives the text as it was", async () => {
    if (missing()) return true;   // (said by the check before)
    const { relay } = await call("selftest_live_relay");
    if (!relay) return true;
    const N = schema.nodes, para = (s) => N.paragraph.create(null, s ? schema.text(s) : null), was = app.prefs;
    const BASE = ["Leaves fell early in the autumn.", "Roots grew deep in wet soil.", "Shoots were counted twice.", "Trees stood alone."];
    // (something done in the other window, and what it says)
    const there = async (expr, ms = 90000) => {
      await call("selftest_second", "run", `window.__there = null; (async () => (${expr}))().then((v) => { window.__there = { v: v ?? null }; }, (e) => { window.__there = { e: String(e && e.stack || e) }; }); true`);
      for (const end = Date.now() + ms; Date.now() < end;) {
        const said = await call("selftest_second", "run", "JSON.stringify(window.__there)"), got = said && JSON.parse(said);
        if (got) { if (got.e) throw new Error(`the other window: ${got.e}`); return got.v; }
        await wait(60);
      }
      throw new Error(`the other window didn't answer: ${expr.slice(0, 80)}`);
    };
    let session = null;
    try {
      app.dirty = false;
      await app.newDocument(true);
      app.prefs = { ...was, user_name: "Ann", user_id: "id-ann" };
      const v = app.view, ann = person(app);
      ann.track(false);
      const cell = (s) => N.table_cell.create(null, para(s)), row = (...c) => N.table_row.create(null, c.map(cell));
      v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Leaves")), ...BASE.map(para),
        N.table_figure.create({ id: "tbl-live" }, [N.table_caption.create(null, schema.text("Leaf sizes.")), N.table.create(null, [row("Leaf", "4"), row("Root", "9")]), N.table_notes.create()])]));
      await ann.select("counted", 0, 7);
      app.comments.add();
      app.comments.post(app.comments.active, "By whom?");
      const base = v.state.doc;
      ann.track(true);
      if (!(await call("selftest_second", "open")).window) return "no second window";
      if (!await until2(async () => await call("selftest_second", "run", "!!(window.PR && PR.app && PR.app.view && PR.app.docId && window.__proseSelfTest)"), 60000)) return "the second window didn't start";
      session = startSession(app, { relay });
      if (!await until(() => session.live.status.state === "live")) return `not live: ${JSON.stringify(session.live.status)}`;
      const given = JSON.stringify({ relay, key: session.key });
      const joined = await there(`window.__proseSelfTest.secondPerson("join", ${given})`);
      if (joined !== true) return `not joined: ${joined}`;
      const times = [], now = v.props.dispatchTransaction;
      v.setProps({ dispatchTransaction(tr) { const t = performance.now(); now.call(v, tr); if (tr.getMeta("collab$")) times.push(performance.now() - t); } });
      // (each at the same time as the other: in one paragraph, at one place, in one word)
      const both = async (mine, theirs) => { const other = there(`window.__proseSelfTest.secondPerson("do", ${JSON.stringify(theirs)})`); const [, b] = await Promise.all([ann.all(mine), other]); if (b !== true) throw new Error(`the other: ${b}`); };
      await both([["type", "Leaves", 6, " slowly turned and"], ["type", "wet", 0, "very "]], [["type", "autumn", 0, "long warm "], ["type", "deep", 4, " and wide"]]);
      await both([["type", "Trees", 0, "Tall "], ["keys", "twice", 5, ["Enter"]], ["type", "9", 1, "00"]], [["type", "Trees", 0, "Old "], ["over", "stood", "grew"], ["type", "4", 1, "44"]]);
      if (!await together(session, there)) return `not everything arrived: ${await where(session, there)}`;
      // (the other's waiting words crossed out stay, under both names; ⌘Z takes back your own only)
      await both([["over", "warm", ""], ["type", "alone", 5, " mostly"]], [["type", "soil", 4, " again"], ["comment", "slowly", "How slowly?"], ["type", "early", 0, "rather "]]);
      if (!await together(session, there)) return `not everything arrived: ${await where(session, there)}`;
      const said = saysTracked(v.state.doc);
      const typed = [" slowly turned and](+Ann)", "[very ](+Ann)", "long ](+Ben)", "[warm](+Ben-Ann)", "[ and wide](+Ben)", "Tall ", "Old ", "[grew](+Ben)", "[00](+Ann)", "[44](+Ben)", "[ mostly](+Ann)", "[ again](+Ben)", "[rather ](+Ben)"];
      const lost = typed.filter((x) => said.split(x).length !== 2);
      if (lost.length) return `not there once: ${lost.join(", ")} in ${said}`;
      const a = summary(app), b = await there('window.__proseSelfTest.secondPerson("summary")');
      if (a !== b) { let i = 0; while (a[i] === b[i]) i++; return `two documents: …${a.slice(Math.max(0, i - 80), i + 120)} and …${b.slice(Math.max(0, i - 80), i + 120)}`; }
      if (Object.keys(app.comments.threads).length !== 2) return "the comments aren't there";
      let back = v.state;
      back = back.apply((() => { let t = null; rejectAll(back, (x) => { t = x; }); return t || back.tr; })());
      const lines = (d) => { const out = []; d.descendants((n) => { if (n.isTextblock) out.push(n.textContent); return !n.isTextblock; }); return out.join(" / "); };
      if (lines(back.doc) !== lines(base)) return `Reject All leaves ${lines(back.doc)}, not ${lines(base)}`;
      for (let i = 0; i < 300 && undoDepth(v.state) > 0 && saysTracked(v.state.doc).includes("(+Ann)"); i++) app.run("undo");
      if (!await together(session, there)) return `not everything arrived after undoing: ${await where(session, there)}`;
      const left = saysTracked(v.state.doc), theirs = ["[long warm ](+Ben)", "[ and wide](+Ben)", "Old ", "[ again](+Ben)", "[rather ](+Ben)", "[44](+Ben)"].filter((x) => !left.includes(x));
      if (theirs.length || left.includes("(+Ann)")) return `⌘Z took the other's, or left your own: ${theirs.join(", ")} in ${left}`;
      if (summary(app) !== await there('window.__proseSelfTest.secondPerson("summary")')) return "two documents after undoing";
      times.sort((x, y) => x - y);
      console.log(`writing together: ${times.length} changes from the other window, taken in within ${times[times.length >> 1]?.toFixed(1)} ms (half), ${times.at(-1)?.toFixed(1)} ms (all)`);
      if (window.__proseErrors.length) return `errors: ${window.__proseErrors.slice(0, 3).join("; ")}`;
      return true;
    } finally {
      await session?.leave({ end: true }).catch(() => {});
      await call("selftest_second", "close").catch(() => {});
      await call("selftest_live_relay", false);
      person(app).track(false);
      app.prefs = was;
      app.dirty = false;
      await app.newDocument(true);
    }
  });
}

// Everything the two must have alike
function summary(app) {
  const { attrs, ...text } = app.view.state.doc.toJSON();
  return JSON.stringify([text, { ...attrs, comments: null }, threadsOf(app.view.state.doc), [...detachedOf(app.view.state)], app.comments.data(), app.references, app.settings.journal, app.settings.styles],
    // (what's in an object in one order, whoever made it)
    (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
}
const settled = (s) => !s.waiting && s.live.status.state === "live";
// Everything sent and heard, on both sides
const together = (session, there) => until2(async () => { const other = await there('window.__proseSelfTest.secondPerson("version")'); return settled(session) && other === session.live.version; }, 40000);
const where = async (session, there) => JSON.stringify([session.live.status, session.live.version, session.waiting, await there('window.__proseSelfTest.secondPerson("version")')]);

// Someone at the keyboard. On a Mac the keys are real ones, given to this window as AppKit gives them (api
// selftest_keys); elsewhere each is the page's key event, and where nothing took that, the browser's own edit
function person(app) {
  const v = app.view, KEYS = { Backspace: ["backspace", 8, "delete"], Enter: ["return", 13, "insertParagraph"] };
  const track = (on) => { if (isSuggestChangesEnabled(v.state) !== on) app.run("trackToggle"); };
  const key = async (name) => {
    const [mac, code, edit] = KEYS[name] || [name, name.toUpperCase().charCodeAt(0), null], had = mine;
    if (!v.hasFocus()) v.focus();
    if (IS_MAC) await call("selftest_keys", [["key", mac]]);
    else if (v.dom.dispatchEvent(new KeyboardEvent("keydown", { key: name, keyCode: code, which: code, bubbles: true, cancelable: true }))) document.execCommand(edit || "insertText", false, edit ? undefined : name);
    if (!await until(() => mine > had, 8000)) throw new Error(`the key ${name} did nothing: ${saysTracked(v.state.doc)}`);
  };
  // (your own changes, counted: the other's come in between)
  let mine = 0;
  const goes = v.props.dispatchTransaction;
  v.setProps({ dispatchTransaction(tr) { goes.call(v, tr); if (tr.docChanged && !tr.getMeta("collab$")) mine++; } });
  const find = (words) => { let got = null; v.state.doc.descendants((n, pos) => { if (n.isTextblock && got === null) { const i = n.textBetween(0, n.content.size, "", "#").indexOf(words); if (i >= 0) got = pos + 1 + i; } return got === null; }); if (got === null) throw new Error(`“${words}” isn't in ${saysTracked(v.state.doc)}`); return got; };
  const select = async (words, from, to = from) => {
    v.focus();
    for (let i = 0; i < 40; i++) {
      const at = find(words);
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at + from, at + to)));
      await wait(40);
      const now = find(words), { selection } = v.state;
      if (selection.from === now + from && selection.to === now + to) return;
    }
    throw new Error(`couldn't select in ${words}`);
  };
  const type = async (text) => { for (const ch of text) await key(ch); };
  const all = async (list) => {
    for (const [what, words, at, more] of list) {
      if (what === "type") { await select(words, at); await type(more); }
      if (what === "keys") { await select(words, at); for (const k of more) await key(k); }
      if (what === "over") { await select(words, 0, words.length); if (at) await type(at); else await key("Backspace"); }
      if (what === "comment") { await select(words, 0, words.length); app.comments.add(); app.comments.post(app.comments.active, at); }
    }
  };
  return { track, select, all };
}

// The other window's part
let ben = null;
export async function secondPerson(what, given) {
  const { app } = window.PR;
  if (what === "join") {
    app.dirty = false;
    app.prefs = { ...app.prefs, user_name: "Ben", user_id: "id-ben" };
    const session = joinSession(app, given);
    if (!await Promise.race([session.ready, wait(40000)])) return `${session.why} ${JSON.stringify(session.live.status)}`;
    ben = { ...person(app), session };
    ben.track(true);
    return true;
  }
  if (what === "do") { await ben.all(given); return window.__proseErrors.slice(0, 3).join("; ") || true; }
  if (what === "version") return settled(ben.session) ? ben.session.live.version : -1;
  return summary(app);
}
