// The self-test's check that this window can carry writing together (liverelay.js): that it has what the
// protocol needs on the editor's own page (Web Crypto, compression, a WebSocket to another address), and
// that two sessions in it talk through the real relay, which api_shared.py's selftest_live_relay starts on this computer.
// Then two people writing together: this window and a second one of prose's own, each a whole editor, joined by
// livesession.js (loaded by the self-test and the tests alone) through that relay, both pressing keys at once.

import { call } from "./rpc.js";
import { knock, openDoor, readLink } from "./livedoor.js";
import { join, missing, newKey, start } from "./liverelay.js";
import { workerSocket } from "./livecarrier.js";
import { startSession, joinSession } from "./livesession.js";
import { stepReceived } from "./livesteps.js";
import { inStages, whatDiffers, whereTheyStand } from "./selftest-livesays.js";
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
  await check("Writing together: only the relay in Settings can be reached, by one script alone; not another address, not by the page itself, and nothing with it switched off", async () => {
    const { relay, why } = await call("selftest_live_relay");
    if (why) return why;
    if (!relay) return true;   // (not a checkout: no relay here to talk to)
    const was = await call("prefs_get"), { address: there } = await call("selftest_live_listener", "open");
    // (how it ended: what a web view says of a connection its policy refuses is its own affair. Safari's engine closes
    // it, Chrome's gives an error and no close. What counts is that none opens, and that nothing reached the listener)
    const tried = (make, ms = 15000) => new Promise((done) => {
      let s;
      try { s = make(); } catch (e) { return done(`threw ${e.name}`); }
      const end = (what) => { clearTimeout(t); s.onopen = s.onclose = s.onerror = null; try { s.close(); } catch { /* never open */ } done(what); }, t = setTimeout(() => end("no answer"), ms);
      s.onopen = () => end("open");
      s.onclose = () => end("closed");
      s.onerror = () => setTimeout(() => end("error"), 300);   // (its close, if there is one, comes first)
    });
    // (what the page may not do is said as an error of the window's: it's meant to be, here)
    const page = async (url) => {
      const got = await tried(() => new WebSocket(url));
      await wait(300);
      window.__proseErrors = window.__proseErrors.filter((x) => !(x.includes("connect-src") && x.includes(there)));
      return got;
    };
    const settings = (together, relay) => call("prefs_set", { together, relay, relaysJoined: [] });
    const reached = async (name) => (await call("selftest_live_listener", "seen")).seen.filter((x) => x === `/${name}` || !x).length;
    const wrong = [];
    // (the listener hears what's allowed, first and last: so its silence in between is worth something)
    const allowed = async (name) => {
      await settings(true, there);
      const got = await tried(() => workerSocket(`${there}/${name}`)), n = await until2(() => reached(name), 5000) ? await reached(name) : 0;
      if (!n) wrong.push(`${name}: a connection was to reach the listener; none did, and the window saw “${got}”`);
    };
    const never = async (name, set, how) => {
      await set();
      const got = await how(`${there}/${name}`);
      await wait(300);
      const n = await reached(name);
      if (got === "open" || n) wrong.push(`${name}: nothing was to reach the listener; ${n} connection${n === 1 ? "" : "s"} did, and the window saw “${got}”`);
    };
    const worker = (url) => tried(() => workerSocket(url), 5000);
    try {
      await settings(true, relay);
      const real = await tried(() => workerSocket(`${relay}/v1/${"ab".repeat(16)}`));
      if (real !== "open") wrong.push(`the relay in Settings: it was to open; the window saw “${real}”`);
      await allowed("the-address-in-Settings");
      await never("another-address-than-in-Settings", () => settings(true, relay), worker);
      await never("the-page-itself", () => settings(true, there), page);
      await never("no-relay-in-Settings", () => settings(true, ""), worker);
      await never("switched-off", () => settings(false, there), worker);
      await allowed("the-address-in-Settings-again");
      return !wrong.length || wrong.join("; ");
    } finally {
      await call("prefs_set", { together: was.together, relay: was.relay, relaysJoined: was.relaysJoined || [] });
      await call("selftest_live_listener", "close");
      await call("selftest_live_relay", false);
    }
  });

  await check("Writing together: this window can seal, open and carry messages through a relay, two people have one log, and a link lets someone in", async () => {
    const lacks = missing();
    if (lacks) return `this window has no ${lacks}`;
    const { relay, why } = await call("selftest_live_relay");
    if (why) return why;
    if (!relay) return true;   // (not a checkout: no relay here to talk to)
    const all = [];
    try {
      const key = newKey(), logs = [[], []];
      let people = [];
      await call("prefs_set", { together: true, relay });
      const carrier = workerSocket, a = start(key, { relay, carrier }), b = join(key, { relay, carrier });
      all.push(a, b);
      a.onSteps((e) => logs[0].push(...e.steps));
      b.onSteps((e) => logs[1].push(...e.steps));
      a.onPresence((p) => { people = p; });
      // (b may come before the session is there: then it's joined again)
      if (!await until(() => a.status.state === "live")) return `a: ${JSON.stringify(a.status)}`;
      let c = b;
      if (!await until(() => b.status.state !== "connecting") || b.status.state !== "live") {
        c = join(key, { relay, carrier });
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
      const door = openDoor({ invitation: { relay, key }, carrier, onAsk: (x) => { if (x.name === "Robin") x.letIn(); } });
      all.push(door.live);
      if (!await until(() => door.live.status.state === "live")) return `door: ${JSON.stringify(door.live.status)}`;
      const guest = knock(readLink(door.link), { name: "Robin", carrier });
      all.push(guest.live);
      const got = await Promise.race([guest.answer, new Promise((done) => setTimeout(done, 30000))]);
      return got?.key === key || `the door gave ${JSON.stringify(got)}`;
    } finally {
      for (const h of all) h.stop("closed");
      await call("prefs_set", { together: false, relay: "" });
      await call("selftest_live_relay", false);
    }
  });

  await check("Writing together, an export with a reference not verified: its question says the checking waits, and Cancel is what Return presses; on your own again, Check References is", async () => {
    const { live, references } = app, quiet = app.refAudit.quiet, was = app.prefs, seen = {};
    const doc = schema.nodes.doc.create(null, [schema.nodes.title.create(null, schema.text("Leaves")), schema.nodes.paragraph.create(null, [schema.text("They fell "), schema.nodes.citation.create({ keys: ["Quill2021"] })])]);
    app.dirty = false;
    await app.newDocument(true);
    try {
      app.references = [{ id: "Quill2021", type: "article-journal", title: "Leaf fall", author: [{ family: "Quill", given: "R." }] }];
      app.view.dispatch(app.view.state.tr.replaceWith(0, app.view.state.doc.content.size, doc.content));
      app.prefs = { ...was, referenceGate: true };
      app.refAudit.quiet = false;
      for (const together of [true, false]) {
        app.live = together ? { over: false, starter: true, soon() {}, references: () => app.references, leave() {} } : null;
        const answer = app.refAudit.gate("the Word file", { supplement: false });
        const find = () => [...document.querySelectorAll("dialog[open]")].find((d) => d.querySelector(".ra-gate"));
        if (!await until(find, 20000)) return `no question ${together ? "writing together" : "on your own"}`;
        const dlg = find(), buttons = [...dlg.querySelectorAll(".dialog-buttons button")], first = buttons.find((b) => b.classList.contains("primary"));
        seen[together ? "together" : "alone"] = `${/Checking the references waits until/.test(dlg.textContent)} ${first?.textContent} of ${buttons.map((b) => b.textContent).join(", ")}`;
        buttons.find((b) => b.textContent === "Cancel").click();
        if (await answer) return "Cancel exported";
      }
    } finally {
      app.live = live;
      app.refAudit.quiet = quiet;
      app.prefs = was;
      app.references = references;
      app.dirty = false;
      await app.newDocument(true);
    }
    return (seen.together === "true Cancel of Export Anyway, Cancel" && seen.alone === "false Check References… of Export Anyway, Cancel, Check References…") || JSON.stringify(seen);
  });

  await check("Writing together, two windows of prose through a relay: both type at the same moments, in one paragraph and at one place, cross out, press Return, comment and take back; both end with the same document, every letter once and under its writer's name, and Reject All gives the text as it was", async () => {
    if (missing()) return true;   // (said by the check before)
    const N = schema.nodes, para = (s) => N.paragraph.create(null, s ? schema.text(s) : null), was = app.prefs;
    const BASE = ["Leaves fell early in the autumn.", "Roots grew deep in wet soil.", "Shoots were counted twice.", "Trees stood alone."];
    // (something done in the other window, and what it says)
    let session = null;
    try {
      return await inStages(async (at) => {
        at("the relay started on this computer");
        const { relay, why } = await call("selftest_live_relay");
        if (why) return why;
        if (!relay) return true;   // (not a checkout: no relay here)
        at("this window's document");
        app.dirty = false;
        await app.newDocument(true);
        app.prefs = { ...(await call("prefs_set", { together: true, relay })), user_name: "Ann", user_id: "id-ann" };
        const v = app.view, ann = person(app, PAGE_KEYS);
        ann.track(false);
        const cell = (s) => N.table_cell.create(null, para(s)), row = (...c) => N.table_row.create(null, c.map(cell));
        v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Leaves")), ...BASE.map(para),
          N.table_figure.create({ id: "tbl-live" }, [N.table_caption.create(null, schema.text("Leaf sizes.")), N.table.create(null, [row("Leaf", "4"), row("Root", "9")]), N.table_notes.create()])]));
        await ann.select("counted", 0, 7);
        app.comments.add();
        app.comments.post(app.comments.active, "By whom?");
        const base = v.state.doc;
        ann.track(true);
        const no = await secondWindow(at);
        if (no) return no;
        at("this window reached the relay");
        // (what the relay's changes, in its order, make of the document both begin with: which of two that differ is wrong)
        let inOrder = v.state.doc;
        session = startSession(app, { relay, carrier: workerSocket });
        session.live.onSteps(({ steps }) => { for (const s of steps) inOrder = inOrder && stepReceived(s).apply(inOrder).doc; });
        if (!await until(() => session.live.status.state === "live")) return `not in 30 s: ${JSON.stringify(session.live.status)}`;
        at("the second window joined");
        const joined = await ben("join", { relay, key: session.key, pageKeys: PAGE_KEYS });
        if (joined !== true) return joined;
        const times = [], now = v.props.dispatchTransaction;
        v.setProps({ dispatchTransaction(tr) { const t = performance.now(); now.call(v, tr); if (tr.getMeta("collab$")) times.push(performance.now() - t); } });
        // (each at the same time as the other: in one paragraph, at one place, in one word)
        const both = async (mine, theirs) => {
          const other = ben("do", theirs).catch((e) => e.message), here = ann.all(mine).then(() => true, (e) => e.message), [a, b] = await Promise.all([here, other]);
          if (a !== true || b !== true) throw new Error([a === true ? null : `this window: ${a}`, b === true ? null : `the other: ${b}`].filter(Boolean).join("; "));
        };
        const arrived = async () => (await together(session, there) ? null : whereTheyStand(stand(session), await ben("stand")));
        const alike = async () => {
          const relays = inOrder ? parts(inOrder) : [];
          return whatDiffers(summary(app), await ben("summary"), relays) || (relays[0] !== undefined && whatDiffers(summary(app).slice(0, 3), relays) ? "both windows have the same document, and it isn't what the relay's changes make" : null);
        };
        at("both typing in one paragraph");
        await both([["type", "Leaves", 6, " slowly turned and"], ["type", "wet", 0, "very "]], [["type", "autumn", 0, "long warm "], ["type", "deep", 4, " and wide"]]);
        at("both typing at one place, Return, a table's cells");
        await both([["type", "Trees", 0, "Tall "], ["keys", "twice", 5, ["Enter"]], ["type", "9", 1, "00"]], [["type", "Trees", 0, "Old "], ["over", "stood", "grew"], ["type", "4", 1, "44"]]);
        at("that arrived in both windows");
        let wrong = await arrived() || await alike();
        if (wrong) return wrong;
        // (the other's waiting words crossed out stay, under both names; ⌘Z takes back your own only)
        at("one crossing out the other's words, a comment");
        await both([["over", "warm", ""], ["type", "alone", 5, " mostly"]], [["type", "soil", 4, " again"], ["comment", "slowly", "How slowly?"], ["type", "early", 0, "rather "]]);
        at("that arrived in both windows too");
        wrong = await arrived() || await alike();
        if (wrong) return wrong;
        at("every word there once, under its writer's name (both windows alike)");
        const said = saysTracked(v.state.doc);
        const typed = [" slowly turned and](+Ann)", "[very ](+Ann)", "long ](+Ben)", "[warm](+Ben-Ann)", "[ and wide](+Ben)", "Tall ", "Old ", "[grew](+Ben)", "[00](+Ann)", "[44](+Ben)", "[ mostly](+Ann)", "[ again](+Ben)", "[rather ](+Ben)"];
        const lost = typed.filter((x) => said.split(x).length !== 2);
        if (lost.length) return `not there once: ${lost.join(", ")} in ${said}`;
        if (Object.keys(app.comments.threads).length !== 2) return `${Object.keys(app.comments.threads).length} comments, not 2`;
        at("Reject All giving the text as it was");
        let back = v.state;
        back = back.apply((() => { let t = null; rejectAll(back, (x) => { t = x; }); return t || back.tr; })());
        const lines = (d) => { const out = []; d.descendants((n) => { if (n.isTextblock) out.push(n.textContent); return !n.isTextblock; }); return out.join(" / "); };
        if (lines(back.doc) !== lines(base)) return `it leaves ${lines(back.doc)}, not ${lines(base)}`;
        at("this window's Undo, of its own changes only");
        for (let i = 0; i < 300 && undoDepth(v.state) > 0 && saysTracked(v.state.doc).includes("(+Ann)"); i++) app.run("undo");
        wrong = await arrived() || await alike();
        if (wrong) return wrong;
        const left = saysTracked(v.state.doc), theirs = ["[long warm ](+Ben)", "[ and wide](+Ben)", "Old ", "[ again](+Ben)", "[rather ](+Ben)", "[44](+Ben)"].filter((x) => !left.includes(x));
        if (theirs.length || left.includes("(+Ann)")) return `it took the other's, or left your own: ${theirs.join(", ")} in ${left}`;
        times.sort((x, y) => x - y);
        console.log(`writing together: ${times.length} changes from the other window, taken in within ${times[times.length >> 1]?.toFixed(1)} ms (half), ${times.at(-1)?.toFixed(1)} ms (all)`);
        at("no errors in this window");
        return window.__proseErrors.length ? window.__proseErrors.slice(0, 3).join("; ") : true;
      }, 225000);
    } finally {
      await session?.leave({ end: true }).catch(() => {});
      await call("selftest_second", "close").catch(() => {});
      await call("selftest_live_relay", false).catch(() => {});
      await call("prefs_set", { together: was.together === true, relay: was.relay || "" });
      person(app, true).track(false);
      app.prefs = was;
      app.dirty = false;
      await app.newDocument(true);
    }
  }, { limit: 270000 });

  // The whole of it, as a person does it: from the menu and the line, with the shared file, the invitation and the relay
  const N = schema.nodes, t = (s) => schema.text(s), para = (s) => N.paragraph.create(null, t(s));
  const dialogWith = (words) => [...document.querySelectorAll("dialog[open]")].find((d) => d.textContent.includes(words));
  const pressIn = (d, label) => { const b = [...d.querySelectorAll("button")].find((x) => x.textContent === label); b?.click(); return !!b; };
  const life = async (run) => {
    const was = await call("prefs_get"), prefs = app.prefs, carrier = app.together.carrier;
    try {
      return await inStages(async (at) => {
        at("the relay started on this computer");
        const { relay, why } = await call("selftest_live_relay");
        if (why) return why;
        if (!relay) return true;   // (not a checkout: no relay here)
        at("this window's document, saved");
        app.dirty = false;
        await app.newDocument(true);
        app.prefs = { ...(await call("prefs_set", { together: true, relay })), user_name: "Ann", user_id: "id-ann" };
        const info = await call("selftest_figure", app.docId), v = app.view;
        v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaves")), para("Leaves fell early in the autumn."),
          N.figure.create({ id: "fig-live", asset: info.asset, page: 1, width: 80, height: Math.round(80 * info.height / info.width), autocrop: false }, N.figcaption.create(null, t("Each point is a tree."))),
          para("Roots grew deep in wet soil.")]));
        person(app, PAGE_KEYS).track(false);
        app.path = `${(await call("selftest_dir")).replace(/\\/g, "/")}/Written together ${++lives}.pwf`;
        app.name = `Written together ${lives}`;
        if (!await app.save(false)) return "it wasn't saved";
        const no = await secondWindow(at);
        if (no) return no;
        const ann = person(app, PAGE_KEYS), live = (state) => until(() => app.together.state === state, 60000);
        const both = async (mine, theirs) => {
          const other = ben("do", theirs).catch((e) => e.message), here = ann.all(mine).then(() => true, (e) => e.message), [a, b] = await Promise.all([here, other]);
          if (a !== true || b !== true) throw new Error([a === true ? null : `this window: ${a}`, b === true ? null : `the other: ${b}`].filter(Boolean).join("; "));
        };
        const alike = async () => (await together(app.live, there) ? whatDiffers(summary(app), await ben("summary"), []) : whereTheyStand(stand(app.live), await ben("stand")));
        return await run({ at, ann, both, alike, live, path: app.path });
      }, 225000);
    } finally {
      app.together.carrier = carrier;
      for (const d of document.querySelectorAll("dialog[open]")) d.dispatchEvent(new Event("cancel"));
      if (app.live) await app.together.end().catch(() => {});
      app.live?.end("test over");
      await call("selftest_second", "close").catch(() => {});
      await call("selftest_live_relay", false).catch(() => {});
      await call("prefs_set", { together: was.together === true, relay: was.relay || "", relaysJoined: was.relaysJoined || [] });
      app.prefs = prefs;
      person(app, true).track(false);
      app.dirty = false;
      await app.newDocument(true);
      app.buildMenus();
    }
  };

  await check("Writing together, a whole session from the shared file: started from the Review menu, joined from the line in the other window, both typing, one gone for a moment and back, the other's save made by the starter's prose, ended for both: the file is what both windows have, and nothing of the session stays", () => {
    if (missing()) return true;   // (said by the check before)
    return life(async ({ at, ann, both, alike, live, path }) => {
      at("the same file open in the second window");
      let got = await ben("open", { path, pageKeys: PAGE_KEYS });
      if (got !== true) return got;
      at("started from the Review menu");
      app.buildMenus();
      app.run("liveStart");
      if (!await live("live")) return `not in 60 s: ${app.together.state} ${app.together.said} ${JSON.stringify(app.live?.live.status)} ${dialogWith("")?.textContent || ""}`;
      at("the invitation seen in the second window, and joined from its line");
      got = await ben("joinFile");
      if (got !== true) return got;
      let wrong = await alike();
      if (wrong) return wrong;
      if (!await until(() => /^Writing with Ben/.test(document.querySelector("#status .shared-who")?.textContent || ""))) return `the status bar says ${document.querySelector("#status .shared-who")?.textContent}`;
      at("both typing");
      await both([["type", "Leaves fell", 6, " slowly"]], [["type", "wet", 0, "very "], ["comment", "soil", "Which?"]]);
      wrong = await alike();
      if (wrong) return wrong;
      at("the second window cut off, both typing on, and back by itself");
      await ben("cut");
      if (!await until(() => app.live && !app.live.other?.here, 60000)) return "this window still sees the other";
      await both([["type", "Roots", 0, "Old "]], [["type", "autumn", 0, "warm "]]);
      await ben("back");
      wrong = await alike();
      if (wrong) return wrong;
      at("a save asked for in the second window, made by this one");
      got = await ben("save");
      if (got !== true) return got;
      if (app.dirty) return "this window has something unsaved after it";
      at("ended for everyone");
      await ann.all([["type", "Old", 0, "Very "]]);
      app.run("liveEnd");
      if (!await until(() => app.together.state === "ended" && !app.live, 60000)) return `this window is still in it: ${app.together.state} ${app.together.said}`;
      got = await ben("ended");
      if (got !== true) return got;
      at("the file as both windows have it");
      const file = await call("open_document", path), here = oneOrder(app.payload(app.view.state.doc)), theirs = await ben("content"), inFile = oneOrder(file);
      await call("close_document", file.docId);
      if (inFile !== here) return `the file isn't what this window has: ${whereApart(inFile, here)}`;
      if (inFile !== theirs) return `the file isn't what the other window has: ${whereApart(inFile, theirs)}`;
      for (const x of ["Very Old Roots", "very wet", "warm autumn", "slowly"]) if (!plainText(app.view.state.doc).includes(x)) return `no “${x}” in ${plainText(app.view.state.doc)}`;
      if (app.dirty || !await until(async () => (await app.sharing.lookNow())?.state === "same", 20000)) return `something is left to save (${app.dirty}), or the file reads as changed`;
      at("nothing of the session left");
      if ((await call("live_invitations", "nobody", path)).length) return "the invitation is still beside the document";
      return window.__proseErrors.length ? window.__proseErrors.slice(0, 3).join("; ") : true;
    });
  }, { limit: 270000 });

  await check("Writing together by a link: whoever has it asks to come in, both windows show the same four words, and once let in they have the text, tracked changes and comments, with the pictures' places marked as not in their copy, and keep a copy of their own at the end", () => {
    if (missing()) return true;
    return life(async ({ at, both, alike, live, path }) => {
      at("started, and a link made");
      app.run("liveStart");
      if (!await live("live")) return `not in 60 s: ${app.together.state} ${app.together.said} ${JSON.stringify(app.live?.live.status)}`;
      app.run("liveLink");
      if (!await until(() => document.querySelector("dialog[open] .live-link"), 60000)) return `no link: ${dialogWith("")?.textContent}`;
      const link = document.querySelector("dialog[open] .live-link").value;
      if (!/^prose:\/\/join#/.test(link) || link.includes(app.live.key)) return `the link isn't one, or has the session's key in it: ${link}`;
      pressIn(document.querySelector("dialog[open]"), "Close");
      at("the second window asks to come in");
      let got = await ben("knock", { link, pageKeys: PAGE_KEYS });
      if (got !== true) return got;
      const asks = () => dialogWith("They must be");
      if (!await until(asks, 60000)) return "nobody asked in this window";
      const words = asks().querySelector(".live-words").textContent.trim(), theirs = await ben("words");
      if (words !== theirs || words.split(" ").length !== 4) return `two sets of words: ${words} / ${theirs}`;
      at("let in");
      if (!pressIn(asks(), "Let In")) return "no Let In";
      got = await ben("letIn");
      if (got !== true) return got;
      let wrong = await alike();
      if (wrong) return wrong;
      at("the figure's place in the second window");
      got = await ben("figure");
      if (got !== true) return got;
      at("both typing");
      await both([["type", "wet", 0, "very "]], [["type", "Leaves fell", 6, " slowly"], ["comment", "soil", "Which?"]]);
      wrong = await alike();
      if (wrong) return wrong;
      at("ended, the text theirs to keep");
      app.run("liveEnd");
      if (!await until(() => app.together.state === "ended" && !app.live, 60000)) return `this window is still in it: ${app.together.state} ${app.together.said}`;
      got = await ben("ended", { copy: true });
      if (got !== true) return got;
      const file = await call("open_document", path), here = oneOrder(app.payload(app.view.state.doc)), inFile = oneOrder(file);
      await call("close_document", file.docId);
      if (inFile !== here) return `the file isn't what this window has: ${whereApart(inFile, here)}`;
      return window.__proseErrors.length ? window.__proseErrors.slice(0, 3).join("; ") : true;
    });
  }, { limit: 270000 });
}

let lives = 0;
// (something done in the second window, and what it says)
const there = async (expr, ms = 90000) => {
  await call("selftest_second", "run", `window.__there = null; (async () => (${expr}))().then((v) => { window.__there = { v: v ?? null }; }, (e) => { window.__there = { e: String(e && e.stack || e) }; }); true`);
  for (const end = Date.now() + ms; Date.now() < end;) {
    const said = await call("selftest_second", "run", "JSON.stringify(window.__there)"), got = said && JSON.parse(said);
    if (got) { if (got.e) throw new Error(`the other window: ${got.e}`); return got.v; }
    await wait(60);
  }
  throw new Error(`the other window didn't answer in ${ms / 1000} s: ${expr.slice(0, 80)}`);
};
const ben = (what, given) => there(`window.__proseSelfTest.secondPerson(${JSON.stringify(what)}, ${JSON.stringify(given ?? null)})`);
async function secondWindow(at) {
  at("the second window opened");
  if (!(await call("selftest_second", "open")).window) return "no second window came in 30 s";
  at("prose started in the second window");
  if (await until2(async () => await call("selftest_second", "run", "!!(window.PR && PR.app && PR.app.view && PR.app.docId && window.__proseSelfTest)"), 60000)) return null;
  return `not in 60 s: ${await call("selftest_second", "run", "JSON.stringify([document.readyState, !!window.PR, !!(window.PR && PR.app && PR.app.view), !!window.__proseSelfTest, (window.__proseErrors || []).slice(0, 3)])")}`;
}
// A document's text and comments as the file has them, whatever order their fields are in
const oneOrder = ({ pandoc, review }) => inOneOrder([pandoc.blocks, review?.comments || {}]);
const whereApart = (a, b) => { let i = 0; while (a[i] === b[i] && i < a.length) i++; return `${a.slice(Math.max(0, i - 60), i + 120)} / ${b.slice(Math.max(0, i - 60), i + 120)}`; };
const plainText = (doc) => doc.textBetween(0, doc.content.size, " / ", "#");

// Everything the two must have alike (selftest-livesays.js PARTS: the first three are the document's own, which
// the relay's changes make). What's in an object in one order, whoever made it
const inOneOrder = (y) => JSON.stringify(y ?? null, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
function parts(doc) {
  const { attrs, ...text } = doc.toJSON();
  return [text, { ...attrs, comments: null }, threadsOf(doc)].map(inOneOrder);
}
const summary = (app) => [...parts(app.view.state.doc), ...[[...detachedOf(app.view.state)], app.comments.data(), app.references, app.settings.journal, app.settings.styles].map(inOneOrder)];
const settled = (s) => !s.waiting && s.live.status.state === "live";
const stand = (s) => ({ state: s.over ? "out of the session" : s.live.status.state, why: s.why || s.live.status.why || s.live.status.detail || "", at: s.version, relay: s.live.version, waiting: s.waiting });
// Everything sent and heard, on both sides
const together = (session, there) => until2(async () => { const other = await there('window.__proseSelfTest.secondPerson("version")'); return settled(session) && other === session.live.version; }, 40000);

// Someone at the keyboard. On a Mac the keys are real ones, given to this window as AppKit gives them (api
// selftest_keys); elsewhere, and there with PROSE_SELFTEST_KEYS=page, each is the page's key event, and where
// nothing took that, the browser's own edit
const PAGE_KEYS = !IS_MAC || new URLSearchParams(location.search).get("keys") === "page";
function person(app, pageKeys) {
  const v = app.view, KEYS = { Backspace: ["backspace", 8, "delete"], Enter: ["return", 13, "insertParagraph"] };
  const track = (on) => { if (isSuggestChangesEnabled(v.state) !== on) app.run("trackToggle"); };
  const key = async (name) => {
    const [mac, code, edit] = KEYS[name] || [name, name.toUpperCase().charCodeAt(0), null], had = mine;
    if (!v.hasFocus()) v.focus();
    if (!pageKeys) await call("selftest_keys", [["key", mac]]);
    else if (v.dom.dispatchEvent(new KeyboardEvent("keydown", { key: name, keyCode: code, which: code, bubbles: true, cancelable: true }))) document.execCommand(edit || "insertText", false, edit ? undefined : name);
    if (mine === had) await Promise.race([new Promise((done) => { did = done; }), wait(8000)]);
    if (mine === had) throw new Error(`the key ${name} did nothing: ${saysTracked(v.state.doc)}`);
  };
  // (your own changes, counted: the other's come in between. Waited for by the change itself: a hidden window's
  // timers come once a second)
  let mine = 0, did = () => {};
  const goes = v.props.dispatchTransaction;
  v.setProps({ dispatchTransaction(tr) { goes.call(v, tr); if (tr.docChanged && !tr.getMeta("collab$")) { mine++; did(); } } });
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

// The other window's part. (cut: its connection gone, and none to be had until "back")
let second = null, down = false;
const sockets = new Set();
const cuttable = (url) => { if (down) throw new Error("no network"); const s = workerSocket(url); sockets.add(s); return s; };
const said = () => `${window.PR.app.together.state} ${window.PR.app.together.said} ${[...document.querySelectorAll("dialog[open]")].map((d) => d.textContent.trim().slice(0, 200)).join(" | ")} ${JSON.stringify(window.PR.app.live?.live.status ?? null)}`;
export async function secondPerson(what, given) {
  const { app } = window.PR;
  if (what === "join") {
    app.dirty = false;
    app.prefs = { ...app.prefs, user_name: "Ben", user_id: "id-ben" };
    const session = joinSession(app, { ...given, carrier: workerSocket });
    if (!await Promise.race([session.ready, wait(40000)])) return `not in 40 s, or refused: ${session.why} ${JSON.stringify(session.live.status)}`;
    second = { ...person(app, given.pageKeys), session };
    second.track(true);
    return true;
  }
  // (a whole session: from the shared file, or by a link)
  const joined = async () => {
    if (!await until(() => app.together.state === "live" && app.live, 60000)) return `not joined in 60 s: ${said()}`;
    second.session = app.live;
    return true;
  };
  if (what === "open" || what === "knock") {
    app.prefs = { ...app.prefs, user_name: "Ben", user_id: "id-ben" };
    app.together.carrier = cuttable;
  }
  if (what === "open") {
    app.dirty = false;
    app.elsewhere = async () => false;   // (one prose has a document in one window: here the second stands in for another computer's)
    await app.openPath(given.path);
    second = person(app, given.pageKeys);
    return app.path ? true : `not opened: ${said()}`;
  }
  if (what === "joinFile") {
    const line = () => document.querySelector("#shared-strip"), button = () => [...(line()?.querySelectorAll("button") || [])].find((b) => b.textContent === "Join");
    if (!await until(button, 60000)) return `no line to join from: ${line()?.textContent} ${said()}`;
    button().click();
    return joined();
  }
  if (what === "knock") { app.dirty = false; second = person(app, given.pageKeys); app.together.joinLink(given.link); return await until(() => (document.querySelector("dialog[open] .live-words")?.textContent || "").trim().split(" ").length === 4, 60000) || `no words: ${said()}`; }
  if (what === "words") return document.querySelector("dialog[open] .live-words").textContent.trim();
  if (what === "letIn") return joined();
  if (what === "figure") {
    const fig = () => document.querySelector(".prose-figure.figure-away"), says = () => getComputedStyle(fig().querySelector(".figure-clip"), "::after").content;
    if (!await until(fig, 20000)) return "its figure isn't marked";
    if (!/isn’t in this copy/.test(says())) return `it says ${says()}`;
    return /Its pictures stay with its file/.test(document.querySelector("#shared-strip .shared-text")?.textContent || "") || `the line says ${document.querySelector("#shared-strip .shared-text")?.textContent}`;
  }
  if (what === "cut") { down = true; for (const s of sockets) { const { onclose } = s; s.close(); onclose?.({ code: 1006 }); } sockets.clear(); return true; }
  if (what === "back") { down = false; app.live?.live.retryNow(); return true; }
  if (what === "save") return (await app.save(false)) ? (!app.dirty || "it has something unsaved after it") : `not saved: ${said()}`;
  if (what === "ended") {
    if (!await until(() => app.together.state === "ended" && !app.live, 60000)) return `the other window is still in it: ${said()}`;
    if (given?.copy) return (!app.path && app.dirty && /fell/.test(app.view.state.doc.textContent)) || `it should have the text, unsaved: ${app.path} ${app.dirty}`;
    return !app.dirty || "the other window has something unsaved";
  }
  if (what === "content") return oneOrder(app.payload(app.view.state.doc));
  if (what === "do") { await second.all(given); return window.__proseErrors.slice(0, 3).join("; ") || true; }
  if (what === "stand") return stand(second.session);
  if (what === "version") return settled(second.session) ? second.session.live.version : -1;
  return summary(app);
}
