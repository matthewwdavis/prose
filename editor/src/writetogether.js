// Writing together, this window's part in it (app.together): starting a session from a shared document, joining one
// from the file or by a link, leaving and ending; who saves the file and what the other's prose knows of it; the
// invitation beside it; recovery; and what's said. The session itself is livesession.js, its states livestates.js,
// and what it all has to hold to is in docs/design.md, section 3.
//
// All of it is behind Settings ▸ Write together, off unless it's turned on: with it off nothing here asks Python for
// anything, and no menu shows it.

import { undo } from "prosemirror-history";
import { call } from "./rpc.js";
import { esc, message, openDialog, ask } from "./dialogs.js";
import { startSession, joinSession, resumeSession } from "./livesession.js";
import { openDoor, knock, readInvitation, readLink, writeInvitation } from "./livedoor.js";
import { newKey, relayAddress } from "./liverelay.js";
import { sessionKeys } from "./livecrypt.js";
import { workerSocket } from "./livecarrier.js";
import { after, reason, together, LONG } from "./livestates.js";
import { pandocToDoc } from "./pandoc.js";
import { sameThreads } from "./threads.js";
import { plural } from "./sharedtext.js";
import { keyLabel } from "./keys.js";

const LOOK = 5000;               // between two looks for an invitation beside the document
const AWAY_SAVE = 8000;          // a save waits this long for the connection to come back
const ANSWER = 30000;            // for the other's prose to say it has saved
const CATCH_UP = 20000;          // joining: for the rest of the log to be in, before what's here goes in
const AGAIN = 6 * 3600000;       // the invitation is written again this often, as a sign that it's not a forgotten one
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const hostOf = (relay) => { try { return new URL(relay).host; } catch { return String(relay); } };
const comments = (review) => (review && review.comments) || {};

export class Together {
  // (carrier, timing, times: the tests' own)
  constructor(app, { carrier = workerSocket, timing, times } = {}) {
    Object.assign(this, { app, carrier, timing, times, state: "alone", session: null, said: "", door: null, found: null, asked: new Map(), invited: null, done: new Set() });
  }

  get on() { return this.app.prefs.together === true; }
  get who() { return this.session?.other?.name || this.with || "The other person"; }
  go(event) { this.state = after(this.state, event); this.draw(); }
  draw() { this.app.sharing?.draw?.(); }

  // 1. Starting, joining, coming back

  options(more) { return { carrier: this.carrier, timing: this.timing, times: this.times, hooks: this.hooks(), ...more }; }

  async start() {
    const { app } = this;
    if (!this.on || this.session || this.state === "starting") return false;
    const { relay } = await call("live_settings");
    if (!relay) return void await message("No relay yet", "Writing together goes through a relay, a small server that passes sealed changes between you. Put its address in Settings ▸ Write together.");
    if (!app.path) return void await message("Save the document first", "A co-author joins from the shared file, and your prose saves what you both write there. Save this document in a folder you share, then start.");
    const there = await this.look();
    if (there) {
      const go = await openDialog({ title: "Someone has started already", width: 460, body: `<p>${esc(there.by || "Someone")} is writing together in this document. Join them?</p>`, buttons: [{ label: "Cancel", value: null }, { label: "Join", value: true, primary: true }] });
      return go ? this.join() : false;
    }
    // (everyone starts from the file as it is: a co-author has it, or gets it)
    if (app.dirty && !((await app.save(false)) && !app.dirty)) return false;
    const key = newKey(), code = (await call("live_code")) || undefined;
    this.relay = relay;
    this.said = "";
    this.go("start");
    this.session = startSession(app, this.options({ relay, code, key, file: true, track: true, saved: await this.savedNow() }));
    app.updateTitle();
    return true;
  }

  // The version of the file this window has, as the others' prose is to know it
  async savedNow() {
    const line = await call("live_line", this.app.docId);
    return this.app.sharing.base && line.length ? { mark: this.app.sharing.base, saved: { id: line[0], line: line.slice(1) }, v: 0 } : null;
  }

  async join() {
    const { app } = this;
    if (!this.on || this.session || this.state === "joining") return false;
    const found = await this.look();
    if (!found) return void await message("Nobody has started", `Nobody is writing together in “${app.name}” just now, or their invitation (a small hidden file beside the document) hasn’t reached this computer yet. You can start it yourself.`);
    if (found.newer) return void await message("A later prose started it", "Update prose to join.");
    if (!(await this.allowed(found.relay, found.by))) return false;
    return this.enter({ relay: found.relay, key: found.key, from: found.from, file: true, by: found.by });
  }

  enter({ relay, key, from = null, file, by = "" }) {
    Object.assign(this, { relay, with: by, said: "", mine: null, resuming: false });
    this.go("join");
    this.session = joinSession(this.app, this.options({ relay, key, from, file }));
    return this.session.ready.then((s) => !!s);
  }

  // The relay a session goes through, when it isn't the one in Settings: used only when you say so (the policy of
  // relaysocket.js allows no other, prose/live.py). A co-author usually has none in Settings
  async allowed(relay, by) {
    const { prefs } = this.app, known = [relayAddress(prefs.relay), ...(prefs.relaysJoined || [])];
    if (known.includes(relay)) return true;
    const ok = await openDialog({ title: "Use this relay?", width: 500,
      body: `<p>${by ? `${esc(by)}’s session` : "This session"} goes through the relay at <b>${esc(hostOf(relay))}</b>${relayAddress(prefs.relay) ? ", which isn’t the one in your Settings" : ""}. It passes on what you both write, sealed: it can’t read it.</p><p class="note">Use it if you know where the invitation comes from.</p>`,
      buttons: [{ label: "Cancel", value: null }, { label: "Use It", value: true, primary: true }] });
    if (!ok) return false;
    this.app.prefs = await call("prefs_set", { relaysJoined: [relay, ...(prefs.relaysJoined || []).filter((x) => x !== relay)].slice(0, 5) });
    return true;
  }

  hooks() {
    const mine = {
      opening: (s) => this.opening(s), opened: (s) => this.opened(s), changed: (state) => this.changed(state), snapped: (at) => { this.from = at; this.invite(); },
      keeper: (me) => this.keeper(me), saved: (data, how) => this.saved(data, how), noted: (name, data, how) => this.noted(name, data, how),
      broughtIn: (what) => this.broughtIn(what), settledIn: () => this.go("ready"), over: (why) => this.over(why),
    };
    // (a session that's over, or was never this window's, says nothing any more)
    const me = this;
    return Object.fromEntries(Object.entries(mine).map(([name, does]) => [name, function said(...args) { return me.session === this ? does(...args) : undefined; }]));
  }

  changed(state) {
    const { session } = this;
    // (starting is over once the document's in the log and the invitation's there; joining, once it's here)
    if (state === "live" && together(this.state)) this.go(session.back ? "backLong" : "back");
    // (after a crash nothing's waited for but the connection, and what broughtBack does)
    else if (state === "live" && this.state === "joining" && this.resuming && !session.back) this.go("ready");
    else if (state === "away") this.go("lost");
    else this.draw();
  }

  // The session's document is about to take this one's place: what's here that it may not have
  opening(s) {
    const { app, session } = this, file = session.file;
    this.mine = file ? { doc: app.view.state.doc, comments: comments(app.comments.data()), dirty: app.dirty, name: app.name, meta: { ...app.meta }, settings: { ...app.settings }, references: app.references } : null;
    this.with = (s.people.find(([id]) => id === s.keeper) || [])[1]?.name || this.with;
    return file ? { path: app.path, id: app.settings.id } : null;
  }

  // It's here. From the shared file: this window's copy of the file may be older than the session's (it's replaced),
  // or have changes the session hasn't: unsaved, or saved and not at the others' yet. Those come in tracked, from the
  // newest version both know; without one nothing is guessed, and this window goes back to how it was
  async opened(s) {
    const { app, session, mine } = this;
    app.sharing.reset();
    app.updateTitle();
    if (!mine) {
      this.go("ready");
      app.sharing.draw();
      const figures = app.usedAssets(app.view.state.doc).length;
      this.say(`You’re writing in ${this.who}’s document. ${this.who}’s prose saves it; ${keyLabel("⌘S")} keeps a copy of your own.${figures ? " Its pictures stay with its file: here you see their places and legends" : ""}`);
      return;
    }
    // (leaving or ending meanwhile waits for this; and if the session is over before, it goes into the text there is)
    this.settling = this.settle(session, mine, s).finally(() => { this.settling = null; });
    return this.settling;
  }
  async settle(session, mine, s) {
    const { app } = this, { docId, path } = app;
    // (what came after it in the log first: what's been saved since)
    await session.caughtUp(CATCH_UP);
    const known = () => { const { saved } = session; return call("live_common", docId, app.settings.id || null, saved ? [saved.saved.id, ...saved.saved.line] : []); };
    let common = await known();
    // (the file here is newer than the session has: someone else saved it. The next save there brings that in)
    if ((mine.dirty || common.ahead) && !common.base && !session.over && await this.request()) common = await known();
    if (app.docId !== docId || app.path !== path) return;
    const { saved } = session;
    this.mine = null;
    if (mine.dirty || common.ahead) {
      if (!common.base) {
        if (!session.over) await session.leave();
        app.load({ docId: app.docId, path: app.path, name: mine.name, doc: mine.doc, meta: mine.meta, settings: mine.settings, references: mine.references, review: { comments: mine.comments }, imported: {} });
        app.dirty = mine.dirty;
        app.updateTitle();
        return void await message("Not joined", "This window’s document has changes prose can’t place in the session’s: it doesn’t have the version both started from. Nothing has changed here. Save, let the file reach your co-author, and join again.");
      }
      const base = pandocToDoc(common.base.pandoc);
      session.bringIn({ base: base.doc, baseThreads: comments(common.base.review), doc: mine.doc, threads: mine.comments });
    }
    if (session.over || this.session !== session) return;
    // (which version of the file it is: the last one saved, where this window has the text of it; else one's asked for)
    const first = session.ring[0].version, at = !saved ? null : saved.v >= first ? saved.v : s.clean ? first : null;
    if (at !== null) await this.known({ ...saved, v: at });
    this.go("ready");
    if (at === null) session.live.note("save?", {});
  }

  // After a crash: the recovered document (recovery_restore's `live`) goes back into its session, if that's still
  // there; if not it's the recovered document it is
  async recovered(kept) {
    const { app } = this;
    if (!this.on || !kept || this.session) return false;
    let key = null;
    for (const x of app.path ? await this.invitations() : []) if (x.key && (await sessionKeys(x.key)).id === kept.id) { key = x; break; }
    if (!key) return false;
    const other = (kept.people.find(([id]) => id !== kept.me) || [])[1]?.name;
    const go = await openDialog({ title: "Go back to writing together?", width: 480,
      body: `<p>You were writing${other ? ` with ${esc(other)}` : " together"} in this document when prose stopped. Going back brings in what was written since, and sends what you wrote.</p>`,
      buttons: [{ label: "Not Now", value: null }, { label: "Go Back", value: true, primary: true }] });
    if (!go || !(await this.allowed(key.relay, key.by))) return false;
    Object.assign(this, { relay: key.relay, with: other, said: "", from: key.from, mine: null, resuming: true });
    this.go("join");
    this.session = resumeSession(app, this.options({ relay: key.relay, key: key.key, kept }));
    app.updateTitle();
    return this.session.ready.then((s) => !!s);
  }
  keep() { const kept = this.session?.keep(); return kept ? { ...kept, relay: this.relay } : null; }

  // 2. The invitation beside the shared file: whoever saves the file keeps it up
  async invitations() {
    const { app } = this;
    return (await call("live_invitations", app.docId, app.path)).map((x) => ({ sid: x.sid, ...readInvitation(x.text) })).filter((x) => x.key || x.newer).sort((a, b) => (a.since || 0) - (b.since || 0));
  }
  async look() {
    const { app } = this;
    if (!this.on || !app.path || this.session) { this.found = null; return null; }
    const path = app.path, [first] = await this.invitations();
    if (path !== app.path || this.session) return null;
    this.found = first || null;
    this.draw();
    return this.found;
  }

  async invite() {
    const { app, session } = this;
    if (!session || !session.starter || !session.file || !app.path) return;
    this.since ??= Date.now() / 1000;
    const text = writeInvitation({ relay: this.relay, key: session.key, from: this.from, by: app.prefs.user_name || "", since: this.since });
    const sid = await call("live_invite", app.docId, app.path, text);
    if (this.session !== session || session.over || !session.starter) return void (sid && call("live_uninvite", app.docId));
    if (this.state === "starting") this.go("ready");
    if (!sid) return this.say("prose can’t write beside the document, so nobody can join from the file. A link does it: Review ▸ Invite by Link…");
    this.invited = { path: app.path, at: Date.now() };
    // (another of this same session, left by a prose that stopped, or whoever had the duties before: one is enough, and
    // theirs stays until this one's there)
    for (const x of await this.invitations()) if (x.key === session.key) call("live_invitation_over", app.path, x.sid);
  }

  async uninviteAll(key) { for (const x of await this.invitations()) if (x.key === key) await call("live_invitation_over", this.app.path, x.sid); }

  keeper(me) {
    const { app, session } = this;
    // (whoever was ending it went before it was saved: it's ended from here)
    if (me && session.closing) { session.shut = session.closing = false; session.go(); this.end(); }
    if (me) { this.from = session.snap?.at ?? this.from; session.snapshot(); if (session.file && app.dirty) this.say(`${this.with || "The other person"} has gone: your prose saves the document now`); }
    this.draw();
  }

  tick() {
    if (!this.on) return;
    const { app, session } = this;
    if (!session) { if (app.path && !(Date.now() - (this.lookedAt ?? 0) < LOOK)) { this.lookedAt = Date.now(); this.look().catch(() => {}); } return; }
    if (this.state === "away" && session.awayAt && Date.now() - session.awayAt > LONG.minutes * 60000) this.go("long");
    if (session.starter && this.invited && (this.invited.path !== app.path || Date.now() - this.invited.at > AGAIN)) { this.invited.at = Date.now(); this.invite(); }
  }

  // 3. Saving. One prose writes the shared file: whoever has the starter's duties. The other's ⌘S asks it to
  async save(saveAs) {
    const { app, session } = this;
    if (saveAs || !session.file) return this.copy();
    if (this.state === "starting" || this.state === "joining") return null;
    if (this.state !== "live" && this.state !== "returning") {
      // (away: for a moment, waited for; with nobody else in it, or for long, an ordinary save, and it ends here)
      const alone = !session.other;
      if (this.state !== "apart" && !alone) {
        for (const end = Date.now() + (this.times?.awaySave ?? AWAY_SAVE); this.session === session && this.state === "away" && Date.now() < end;) await pause(50);
        if (this.session === session && this.state === "away") {
          this.say(session.starter ? "Not saved: you’re not connected, and the document is saved for both of you. What you write is kept on this computer meanwhile" : `Not saved yet: ${this.who}’s prose saves this document, and you’re not connected. What you write is kept on this computer, and goes in when you’re back`);
          return null;
        }
        if (this.session === session) return this.save(false);
      }
      return this.apart();
    }
    // (the duties can go back to the other in the middle of it, to whoever started: then it's asked of them)
    return (session.starter && await this.write()) || (this.session === session && !session.starter ? this.request() : null);
  }

  // The shared file, as everyone has the text at a version; then said, with the version
  async write({ last = false, ids = [] } = {}) {
    const { app, session } = this;
    while (app.saveBusy) await app.saveBusy.catch(() => {});
    session.busy = true;
    let res = null;
    try {
      if (!session.paused) await session.quiet(1500);
      if (this.session !== session || !session.starter) return null;
      res = await (app.saveBusy = app.saveNow(false));
    } finally {
      app.saveBusy = null;
      session.busy = false;
      if (!res && !session.over) session.live.note("unsaved", { ids, last });
    }
    if (!res || session.over) return res;
    session.live.note("saved", { v: this.wroteAt, mark: session.file ? res.base : null, saved: res.saved, by: app.prefs.user_name || "", ids, last });
    return res;
  }
  // (app.js saveNow: what to save, and that it's been)
  content() { const s = this.session.shared(); this.writing = { ...s, rest: JSON.stringify(this.session.settings()) }; return s.doc; }
  wrote(res) {
    const { app, session, writing } = this;
    this.wroteAt = writing.version;
    if (session) session.saved = { mark: res.base, saved: res.saved, v: writing.version };
    app.dirty = !(writing.doc.eq(app.view.state.doc) && sameThreads(writing.doc, app.view.state.doc) && (!session || JSON.stringify(session.settings()) === writing.rest));
  }
  // (something is in the text for this save, someone else's version combined, say: it goes on once that's in the log)
  async combined() {
    const { session } = this;
    if (!session) return;
    // (while leaving or ending, too: nothing else goes out then, but this has to)
    const { shut, paused } = session;
    Object.assign(session, { shut: false, paused: false });
    session.go();
    await session.settle(10000);
    Object.assign(session, { shut, paused });
  }

  async request() {
    const { app, session } = this, ids = [];
    await session.quiet(5000);
    if (this.session !== session) return null;
    let answer = null;
    // (each time by a name of its own: "not saved", said to one from before the duties moved, isn't an answer to the next)
    const ask = () => {
      const id = Math.random().toString(36).slice(2, 10);
      ids.push(id);
      answer = new Promise((done) => { for (const x of ids) this.asked.set(x, (data) => { if (data.mark || x === id) done(data); }); });
      session.live.note("save?", { id });
    };
    // (asked of whoever has the duties: again if they move meanwhile, and not at all once they're this window's)
    let got = null, of = null;
    for (const end = Date.now() + (this.times?.answer ?? ANSWER); got === null && this.session === session && Date.now() < end;) {
      if (session.starter) { for (const id of ids) this.asked.delete(id); return this.write(); }
      if (of !== (session.moves ?? 0)) { of = session.moves ?? 0; ask(); }
      got = await Promise.race([answer.then((x) => x ?? false), pause(100).then(() => null)]);
      if (got && !got.mark && (session.moves ?? 0) !== of) got = null;   // (not saved, as the duties had just moved: asked again)
    }
    for (const id of ids) this.asked.delete(id);
    if (got?.mark) { app.flash(`Saved in the shared file, by ${this.who}’s prose`); return { path: app.path, name: app.name, base: got.mark }; }
    this.say(got ? `${this.who}’s prose didn’t save: it asked ${this.who} about it. What you both wrote is on both computers` : `${this.who}’s prose hasn’t said that it has saved yet. What you both wrote is on both computers`);
    return null;
  }

  // The other's prose saved: this window's file is that version, now or when it gets here
  async saved(data, { mine }) {
    const { app, session } = this;
    if (mine) return;
    if (this.leaving && (data.ids || []).some((id) => this.asked.has(id))) session.paused = true;
    if (data.mark && session.file && this.state !== "joining") await this.known(data);
    for (const id of data.ids || []) this.asked.get(id)?.(data);
    if (data.last) await session.leave({ why: "closed" });   // (said, too: whoever ends it waits for that)
  }
  async known({ v, mark, saved }) {
    const { app, session } = this, doc = session.docAt(v);
    if (!doc) return;
    const same = doc.eq(app.view.state.doc) && sameThreads(doc, app.view.state.doc);
    app.sharing.base = mark;
    if (same) { app.dirty = false; app.recoveredRev = app.editRev; app.updateTitle(); }
    const { stamp } = await call("live_saved", app.docId, app.path, { ...app.payload(doc), together: this.who }, mark, saved);
    if (stamp && app.sharing.base === mark) app.fileStamp = stamp;
    app.sharing.draw();
  }

  // A copy of your own, somewhere else: a document by itself, that says which moment of the session it is
  async copy() {
    const { app, session } = this, id = app.settings.id;
    app.settings.copyOf = { name: app.name, ...(session.file ? { id } : {}), n: session.at()?.n ?? 0, version: session.version, t: Math.round(Date.now() / 1000) };
    try {
      if (!session.file) return await app.saveNow(false);
      const doc = app.view.state.doc, res = await call("live_copy", app.docId, { ...app.payload(doc), suggestedName: `${app.name} (copy)` });
      if (res) app.flash(`Saved a copy, ${res.name}. You’re still writing in the shared document`, 7000);
      return res;
    } finally { if (session.file) delete app.settings.copyOf; }
  }

  // Away, and it's to be saved all the same: the ordinary way, by turns, and writing together ends in this window
  async apart() {
    const { app, session } = this;
    session.end("apart");
    return app.save(false);
  }

  // 4. Leaving and ending
  async noted(name, data, { mine, from }) {
    const { app, session } = this;
    if (mine) return;
    // (asked of someone who came by a link, and has no file to save: whoever has it does it themselves)
    const theirs = !session.file && session.people.get(from)?.file;
    if (["save?", "end?"].includes(name) && session.starter && theirs) return void session.give(from);
    if (name === "save?" && session.starter) await this.write({ ids: data.id ? [data.id] : [] });
    if (name === "unsaved") { for (const id of data.ids || []) this.asked.get(id)?.(data); if (data.last) { session.shut = session.closing = false; session.go(); } }   // (it goes on, then)
    if (name === "close") { await session.quiet(4000); session.shut = session.closing = true; session.live.note("done", {}); }
    if (name === "done") this.done.add(from);
    if (name === "end?" && session.starter) { app.flash(`${this.who} ended writing together`, 6000); await this.end(); }
  }

  /** Leave: true once it's done. Whoever saves for both saves first, and hands that on; or, if nobody else has the file, ends it. */
  async leave() {
    const { app, session } = this;
    if (!session) return true;
    if (this.settling) await this.settling;
    if (this.session !== session) return true;
    this.with = this.who;
    if (this.state === "live") {
      await session.met();
      // (someone whose connection is gone for the moment has it handed to them all the same: they see so when they're back)
      const { other } = session, mine = session.starter;
      if (mine && !(other?.file && !other.left)) return this.end();
      if (mine) {
        // (from here on what the other writes stays with them: this window has the file as it's saved)
        await session.quiet(2000);
        session.paused = session.going = true;
        for (let i = 0; i < 3 && app.dirty && session.file; i++) if (!(await this.write())) {
          session.paused = session.going = false;
          session.go();
          return !session.starter && this.session === session ? this.leave() : this.session !== session;   // (the duties went to whoever started, just then: asked of them)
        }
        if (this.session !== session) return true;
        await session.give(other.sender);
      } else if (session.file) {
        this.leaving = true;
        try { for (let i = 0; i < 4 && app.dirty && this.session === session; i++) { session.paused = false; session.go(); if (!(await this.request())) break; } } finally { this.leaving = false; }   // (again, where the other wrote on meanwhile)
      }
    }
    await session.leave();
    return true;
  }

  /** End for everyone: the last of what's written saved, the session forgotten by the relay. */
  async end() {
    const { app, session } = this;
    if (!session) return true;
    if (this.settling) await this.settling;
    if (this.session !== session) return true;
    if (this.state !== "live") { session.end("left"); return true; }
    if (!session.starter) return this.endAsked();
    await session.met();
    // (with no file here to save: whoever has it ends it)
    if (!session.file && session.other?.file && session.other.here) { await session.give(session.other.sender); return this.endAsked(); }
    this.with = this.who;
    session.going = true;
    const { other } = session, heard = () => this.done.size > 0 && session.others.every((p) => !p.here || this.done.has(p.sender)), here = () => !session.others.find((p) => p.sender === other.sender)?.left;
    this.done.clear();
    if (other && here()) {
      session.live.note("close", {});
      for (const end = Date.now() + (other.here ? 6000 : 2000); here() && !heard() && Date.now() < end && !session.over;) await pause(20);
    }
    await session.settle(this.times?.answer ?? 8000);
    if (session.over) return true;
    session.shut = true;
    if (!(await this.write({ last: true })) && !session.over) {
      // (nothing's ended before it's saved: it goes on, or, where the duties went to the other just now, they end it)
      session.shut = session.going = false;
      session.go();
      return session.starter ? false : this.endAsked();
    }
    // (the relay forgets it once the other has that)
    for (const until = Date.now() + 5000; other && heard() && here() && !session.over && Date.now() < until;) await pause(20);
    this.ending = true;
    await session.leave({ end: true });
    // (something of yours never reached the other's prose: it's in your text, so it's in the file too, and theirs combines it)
    if (app.dirty && app.path && session.file) await app.save(false);
    return true;
  }

  // (asked of whoever has the duties, who saves and ends it: again if they move meanwhile)
  async endAsked() {
    const { session } = this;
    let of = null;
    for (const end = Date.now() + (this.times?.answer ?? ANSWER); this.session === session && Date.now() < end; await pause(50)) {
      if (session.starter) return this.end();
      if (of !== (session.moves ?? 0)) { of = session.moves ?? 0; session.live.note("end?", {}); }
    }
    if (this.session !== session) return true;
    this.say(`${this.who}’s prose hasn’t ended it: it saves the document first, and may be asking ${this.who} about that`);
    return false;
  }

  over(why) {
    const { app, session, state } = this;
    this.why = why;
    const had = this.invited || session.starter;
    this.session = null;
    this.invited = null;
    this.from = undefined;
    this.since = undefined;
    this.closeDoor();
    const gone = had ? call("live_uninvite", app.docId).catch(() => {}) : Promise.resolve();
    // (it's over for everyone, or the relay says there's no such session: no invitation to it stays, not one left by a
    // prose that stopped either)
    if (app.path && (this.ending || ["closed", "no-session", "ended"].includes(why))) gone.then(() => this.uninviteAll(session.key)).catch(() => {});
    this.ending = false;
    for (const done of this.asked.values()) done(null);
    this.go(why === "closed" ? "closed" : why === "left" ? "leave" : "fault");
    if (this.state !== "ended") this.state = "ended";
    const text = reason(why, this.with || "The other person");
    if (state === "joining" && why !== "left") message("Couldn’t join", text);
    else if (text) this.say(text);
    app.updateTitle();
    app.buildMenus?.();
    app.sharing.look?.();
    this.lookedAt = Date.now();
  }

  // 5. By a link: the person who has the session waits behind a door; whoever has the link asks, both see the same
  // four words, and only then does the session's key go to them (livedoor.js)
  async link() {
    const { app, session } = this;
    if (!session || this.state !== "live") return void await message("Start first", "A link lets someone into what you’re writing together. Start that first (Review ▸ Start Writing Together).");
    const code = (await call("live_code")) || undefined;
    this.closeDoor();
    this.door = openDoor({ invitation: () => this.invitation(), relay: this.relay, code, carrier: this.carrier, timing: this.timing, onAsk: (who) => this.asking(who),
      onStatus: (s) => { if (s.state === "stopped" && s.why === "code") message("No link", reason("code")); } });
    // (there before the link is: whoever opens it at once would be told there's no such session)
    const { link, live } = this.door;
    for (const until = Date.now() + 10000; live.status.state !== "live" && live.status.state !== "stopped" && Date.now() < until;) await pause(20);
    if (live.status.state !== "live") { this.closeDoor(); return void await message("No link", "The relay didn’t answer. Try again in a moment."); }
    await openDialog({ title: "Invite by link", width: 520, body: `<p>Send this link to one co-author, in a message only they read. When they open it in prose (Review ▸ Join by Link…), you’re asked to let them in. It works while you’re writing together.</p><p><input type="text" readonly class="live-link" value="${esc(link)}" style="width:100%"></p>`,
      buttons: [{ label: "Copy Link", value: "copy", primary: true }, { label: "Close", value: null }] }).then((v) => (v === "copy" ? call("copy_text", link).then(() => app.flash("Link copied")) : null));
    return link;
  }
  async invitation() { const { session } = this, snap = await session.snapshot() || session.snap; return { relay: this.relay, key: session.key, from: snap?.at ?? null, by: this.app.prefs.user_name || "" }; }
  async asking(who) {
    const { session } = this;
    if (session?.other?.here) { this.app.flash(`${who.name || "Someone"} asked to come in by the link: two can write together for now`, 8000); return who.refuse(); }
    const ok = await openDialog({ title: `${who.name || "Someone"} asks to come in`, width: 480,
      body: `<p>Let them write in this document? To be sure who it is, ask them (by phone, say) for the four words their prose shows. They must be:</p><p class="live-words"><b>${esc(who.words.join(" "))}</b></p>`,
      buttons: [{ label: "Refuse", value: null }, { label: "Let In", value: true, primary: true }] });
    if (!ok || !this.session) return who.refuse();
    await who.letIn();
    return this.closeDoor();
  }
  closeDoor() { this.door?.close(); this.door = null; }

  async joinLink(typed = null) {
    const { app } = this;
    if (!this.on || this.session) return false;
    const text = typed ?? await ask("Join by link", "Paste the link your co-author sent", "", "prose://join#…");
    if (!text) return false;
    const link = readLink(text);
    if (!link || link.newer) return void await message("That isn’t a link to join by", link ? "It’s from a later prose: update prose to join." : "It starts with prose://join. Copy all of it from the message.");
    if (!(await this.allowed(link.relay, ""))) return false;
    if (!(await app.confirmDiscard())) return false;
    let words = "", dialog = null;
    const guest = knock(link, { name: app.prefs.user_name || "", carrier: this.carrier, timing: this.timing, onWords: (w) => { words = w.join(" "); const at = dialog?.querySelector(".live-words"); if (at) at.textContent = words; } });
    this.guest = guest;
    const waiting = openDialog({ title: "Asking to come in", width: 460, body: `<p>Waiting to be let in. If your co-author asks for the four words, they are:</p><p class="live-words"><b>${esc(words || "…")}</b></p>`, buttons: [{ label: "Cancel", value: "cancel" }], onOpen: (d) => { dialog = d; } });
    const got = await Promise.race([guest.answer, waiting.then(() => "cancel")]);
    this.guest = null;
    if (got === "cancel") { guest.close(); return false; }
    dialog?.dispatchEvent(new Event("cancel"));
    if (!got) return void await message("Not let in", "Your co-author didn’t let you in, or the link isn’t in use any more. Ask them for a new one.");
    app.dirty = false;
    await app.newDocument(true);
    return this.enter({ relay: got.relay, key: got.key, from: got.from, file: false, by: got.by });
  }

  // 6. What's said, in the line above the status bar and the chip in it (sharing.js model)
  say(text) { this.said = text; this.draw(); }
  broughtIn({ id, n, ids }) {
    this.app.sharing.brought?.(id, `What you wrote while you were away came in as tracked changes (${plural(n, "change")})`, ids);
    this.session?.live.note("returned", { n });
  }
  model() {
    if (!this.on) return null;
    const { session, state, found } = this, name = this.who, button = (label, desc, run) => [label, desc, run], out = { who: null, line: null };
    if (session) {
      const here = session.other?.here, text = { starting: "Starting…", joining: "Joining…", returning: "Back: bringing in what you wrote…",
        away: "Not connected: keep writing", apart: "Not connected for a while: keep writing", live: here ? `Writing with ${name}` : "Writing together: nobody else is here yet" }[state] || "Writing together";
      const saver = session.starter ? "your prose saves the document" : `${name}’s prose saves the document`;
      out.who = { text, desc: `${session.file || session.starter ? saver.replace(/^./, (c) => c.toUpperCase()) : "The document is your co-author’s"}. Leave and End are under Review`, run: () => this.panel() };
      if (state === "away" || state === "apart") out.line = { key: `away${state}`, text: state === "away" ? "The connection is gone. It comes back by itself; what you write is kept here and goes in then" : `You’ve been away from ${name} for more than ${LONG.minutes} minutes. What you write comes in as tracked changes when you’re back`,
        buttons: [button("Save It Myself", "Saves the document in the shared file the ordinary way, and ends writing together in this window. Your co-author gets your changes, tracked, at their next save", () => this.apart())] };
    } else if (found) {
      out.line = { key: `found${found.sid}`, text: `${found.by || "Someone"} is writing together in this document`, buttons: [button("Join", "Write in it at the same time. What you haven’t saved comes in as tracked changes", () => this.join())] };
    }
    if (this.said && !out.line) out.line = { key: `said${this.said}`, text: this.said, buttons: [], close: () => this.say("") };
    return out.who || out.line ? out : null;
  }
  panel() {
    const { session } = this;
    if (!session) return null;
    return openDialog({ title: "Writing together", width: 460, body: `<p>${esc(this.model().who.text)}.</p><p>${esc(this.model().who.desc)}.</p>`, buttons: [{ label: "End for Everyone", value: "end" }, { label: "Leave", value: "leave" }, { label: "Close", value: null, primary: true }] })
      .then((v) => (v === "end" ? this.end() : v === "leave" ? this.leave() : null));
  }
  menu() {
    if (!this.on) return [];
    const s = this.session;
    return ["-", ...(s ? [{ title: "Invite by Link…", action: "liveLink" }, { title: "Leave Writing Together", action: "liveLeave" }, { title: "End Writing Together for Everyone", action: "liveEnd" }]
      : [{ title: "Start Writing Together", action: "liveStart" }, { title: "Join Writing Together", action: "liveJoin" }, { title: "Join by Link…", action: "liveJoinLink" }])];
  }
  run(what) { return this.on ? { liveStart: () => this.start(), liveJoin: () => this.join(), liveJoinLink: () => this.joinLink(), liveLink: () => this.link(), liveLeave: () => this.leave(), liveEnd: () => this.end() }[what]() : null; }

  // 7. Settings ▸ Write together
  settingsHTML() {
    const { prefs } = this.app, joined = prefs.relaysJoined || [];
    return `<h3 class="together-head">Write together (trying it out)</h3>
      <label class="check"><input type="checkbox" class="together-on" ${this.on ? "checked" : ""}> Write in one document at the same time as a co-author. Off: prose shows none of it and connects to nothing for it</label>
      <div class="together-more" ${this.on ? "" : "hidden"}>
        <label class="field">Relay<input class="together-relay" placeholder="relay.example.org" value="${esc(prefs.relay || "")}"></label>
        <label class="field">Starting code (kept with this computer’s passwords)<input class="together-code" type="password" autocomplete="off" placeholder=""></label>
        <div class="pp-row"><p class="muted together-said">Only whoever starts needs these. The relay passes on what you both write, sealed: it can’t read it.</p><button type="button" class="together-try">Try the Connection</button></div>
        ${joined.length ? `<label class="check"><input type="checkbox" class="together-joined" checked> Also use the relays of sessions you’ve joined: ${esc(joined.map(hostOf).join(", "))}</label>` : ""}</div>`;
  }
  wireSettings(body) {
    const at = (c) => body.querySelector(c), said = at(".together-said"), on = at(".together-on");
    if (!on) return;
    on.onchange = () => { at(".together-more").hidden = !on.checked; };
    if (this.on) call("live_settings").then((got) => { if (got.code) at(".together-code").placeholder = "One is kept; type to change it"; }).catch(() => {});
    at(".together-try").onclick = async () => {
      said.textContent = "Trying…";
      try { said.textContent = (await call("live_try", at(".together-relay").value, at(".together-code").value || null, on.checked)).say; } catch (e) { said.textContent = e.message; }
    };
  }
  fromSettings(body) {
    const at = (c) => body.querySelector(c);
    if (!at(".together-on")) return {};
    this.typed = at(".together-code").value;
    return { together: at(".together-on").checked, relay: at(".together-relay").value.trim(), ...(at(".together-joined")?.checked === false ? { relaysJoined: [] } : {}) };
  }
  async settingsSaved(was) {
    if (this.typed) await call("live_code_set", this.typed);
    this.typed = "";
    if (this.app.prefs.relay && !relayAddress(this.app.prefs.relay)) await message("That isn’t a relay’s address", "It looks like relay.example.org, and the connection has to be a secure one (wss://). Nothing can start until it’s put right.");
    if (!this.on && this.session) await this.leave();
    if (!!was.together !== this.on) { this.found = null; this.app.buildMenus(); }
    this.draw();
  }
}

/** The step a tracked return was, taken back whole (sharing.js undoMerge): your own ⌘Z's, over and over. */
export const takeBack = (app) => app.takeBack(undo);
