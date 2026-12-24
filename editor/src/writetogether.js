// Writing together, this window's part in it (app.together): starting a session from a shared document, joining one
// from the file or by a link, leaving and ending; who saves the file and what the other's prose knows of it; the
// invitation beside it; recovery; and what's said. The session itself is livesession.js, its states livestates.js,
// and what it all has to hold to is in docs/design.md, section 3.
//
// All of it is behind Settings ▸ Write together, off unless it's turned on: with it off nothing here asks Python for
// anything, and no menu shows it.

import { undo } from "prosemirror-history";
import { call } from "./rpc.js";
import { esc, openDialog } from "./dialogs.js";
import { startSession, joinSession, resumeSession } from "./livesession.js";
import { openDoor, knock, readInvitation, readLink, writeInvitation } from "./livedoor.js";
import { newKey, relayAddress } from "./liverelay.js";
import { sessionKeys } from "./livecrypt.js";
import { workerSocket } from "./livecarrier.js";
import { after, reason, together, LONG } from "./livestates.js";
import { pandocToDoc } from "./pandoc.js";
import { sameThreads } from "./threads.js";
import { timeOf } from "./sharedtext.js";
import { keyLabel } from "./keys.js";
import * as says from "./livesays.js";
import { LivePanel, askWith, clock, wordsHTML } from "./livepanel.js";
import { drawCursors } from "./livecursors.js";

const LOOK = 5000;               // between two looks for an invitation beside the document
const AWAY_SAVE = 8000;          // a save waits this long for the connection to come back
const ANSWER = 30000;            // for the other's prose to say it has saved
const CATCH_UP = 20000;          // joining: for the rest of the log to be in, before what's here goes in
const HUSH = 3000;               // a connection gone for less than this isn't mentioned
const DUE = 1000;                // after the duties come from someone who's gone: what they hadn't saved is
const SLOW = 6000;               // not connected after this: said, with what's known of why
const AGAIN = 6 * 3600000;       // the invitation is written again this often, as a sign that it's not a forgotten one
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const hostOf = (relay) => { try { return new URL(relay).host; } catch { return String(relay); } };
const comments = (review) => (review && review.comments) || {};

export class Together {
  // (carrier, timing, times: the tests' own)
  constructor(app, { carrier = workerSocket, timing, times } = {}) {
    Object.assign(this, { app, carrier, timing, times, state: "alone", session: null, said: "", door: null, found: null, asked: new Map(), invited: null, done: new Set(), savedTime: null });
    this.panes = new LivePanel(this);
    // (whether this window is the one being worked in: where the cursor is goes to the other person only then)
    this.front = () => typeof document === "undefined" || !document.hasFocus || (!document.hidden && document.hasFocus());
  }

  get on() { return this.app.prefs.together === true; }
  get who() { return this.session?.other?.name || this.with || says.SOMEONE; }
  notice(kind, given = {}) { return askWith(says.ASK[kind](given), { buttons: [{ label: "OK", value: true, primary: true }] }); }
  question(kind, given, label, more = {}) { return askWith(says.ASK[kind](given), { buttons: [{ label: more.no || "Cancel", value: null }, { label, value: true, primary: true }], ...more }); }
  /** Everyone who's been in it, you first: {sender, name, colour, here, since, away, left, me}. */
  everyone() { const { session } = this; return session ? [{ ...session.me, me: true }, ...session.others.filter((p) => !p.left || p.sender === session.other?.sender)] : []; }
  async named() { if (!this.app.prefs.user_name) await this.app.askName?.(); }
  go(event) {
    const was = this.state;
    this.state = after(was, event);
    if (this.state !== was) this.stateAt = Date.now();
    this.draw();
  }
  draw() { this.panes.wear(this.on); this.app.sharing?.draw?.(); }

  // 1. Starting, joining, coming back

  // (and from here to its end, this window isn't slowed while it's hidden: prose/app/awake.py)
  options(more) { call("live_awake", true).catch(() => {}); return { carrier: this.carrier, timing: this.timing, times: this.times, hooks: this.hooks(), ...more }; }

  async start() {
    const { app } = this;
    if (!this.on || this.session || this.state === "starting") return false;
    const { relay } = await call("live_settings");
    if (!relay) return void await this.notice("noRelay");
    if (!app.path) return void await this.notice("saveFirst");
    await this.named();
    const there = await this.look();
    if (there) {
      const go = await this.question("started", { by: there.by }, "Join");
      return go ? this.join() : false;
    }
    // (everyone starts from the file as it is: a co-author has it, or gets it)
    if (app.dirty && !((await app.save(false)) && !app.dirty)) return false;
    const key = newKey(), code = (await call("live_code")) || undefined;
    this.relay = relay;
    Object.assign(this, { said: "", savedTime: null });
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
    if (!found) return void await this.notice("nobody", { name: app.name });
    if (found.newer) return void await this.notice("newer");
    await this.named();
    if (!(await this.allowed(found.relay, found.by))) return false;
    return this.enter({ relay: found.relay, key: found.key, from: found.from, file: true, by: found.by });
  }

  enter({ relay, key, from = null, file, by = "" }) {
    Object.assign(this, { relay, with: by, said: "", savedTime: null, mine: null, resuming: false });
    this.go("join");
    this.session = joinSession(this.app, this.options({ relay, key, from, file }));
    return this.session.ready.then((s) => !!s);
  }

  // The relay a session goes through, when it isn't the one in Settings: used only when you say so (the policy of
  // relaysocket.js allows no other, prose/live.py). A co-author usually has none in Settings
  async allowed(relay, by) {
    const { prefs } = this.app, known = [relayAddress(prefs.relay), ...(prefs.relaysJoined || [])];
    if (known.includes(relay)) return true;
    const ok = await this.question("otherRelay", { by, host: hostOf(relay), have: !!relayAddress(prefs.relay) }, "Connect", { width: 500 });
    if (!ok) return false;
    this.app.prefs = await call("prefs_set", { relaysJoined: [relay, ...(prefs.relaysJoined || []).filter((x) => x !== relay)].slice(0, 5) });
    return true;
  }

  // (someone came, went, or is away or back: their colour, the menu's own line about them, and a word for a screen reader)
  seen(id, how) {
    if (!this.session.people.has(id)) return;
    this.panes.colours();
    this.panes.hear(says.HEARD[how](this.nameOf(id)));
    this.app.buildMenus?.();
  }
  nameOf(id) { return this.session?.people.get(id)?.name || says.SOMEONE; }

  hooks() {
    const { app } = this, mine = {
      opening: (s) => this.opening(s), opened: (s) => this.opened(s), changed: (state) => this.changed(state), snapped: (at) => { this.from = at; this.invite(); },
      keeper: (me, how) => this.keeper(me, how), saved: (data, how) => this.saved(data, how), noted: (name, data, how) => this.noted(name, data, how),
      broughtIn: (what) => this.broughtIn(what), settledIn: () => this.go("ready"), over: (why) => this.over(why),
      front: () => this.front(),
      came: (id, again) => this.seen(id, again ? "again" : "came"), went: (id) => this.seen(id, "went"), lostSight: (id) => this.seen(id, "lost"), backAgain: (id) => this.seen(id, "again"),
      trackTurned: (on, id) => app.flash(says.SAY.trackTurned({ who: this.nameOf(id), on }), 6000),
    };
    // (a session that's over, or was never this window's, says nothing any more)
    const me = this;
    return Object.fromEntries(Object.entries(mine).map(([name, does]) => [name, function said(...args) { return me.session === this ? does(...args) : undefined; }]));
  }

  changed(state) {
    const { session } = this;
    if (state === "away" && this.state === "live") { clearTimeout(this.hush); this.hush = setTimeout(() => { if (this.session === session && this.state === "away") { this.panes.hear(says.HEARD.away()); this.toldAway = true; this.draw(); } }, this.times?.hush ?? HUSH); }
    if (state === "live" && this.toldAway) { this.toldAway = false; this.panes.hear(says.HEARD.back()); }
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
    this.mine = file ? { doc: app.view.state.doc, comments: comments(app.comments.data()), dirty: app.dirty, name: app.name, meta: { ...app.meta }, settings: { ...app.settings }, references: app.references, past: this.past?.docId === app.docId ? this.past : null } : null;
    this.with = (s.people.find(([id]) => id === s.keeper) || [])[1]?.name || this.with;
    return file ? { path: app.path, settings: { ...app.settings } } : null;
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
      this.say(says.SAY.linkGuest({ who: this.who, keys: keyLabel("⌘S"), figures }));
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
    let common = await known(), { base } = common;
    // (someone who was in it before has all of it up to then)
    const before = mine.past ? this.common({ s: session.live.keys?.id.slice(0, 16), v: Infinity }, common.baseBoth, mine.past) : null;
    // (the file here is newer than the session has: someone else saved it. The next save there brings that in)
    if ((mine.dirty || common.ahead) && !before && !base && !session.over && await this.request()) ({ base } = common = await known());
    if (app.docId !== docId || app.path !== path) return;
    const { saved } = session;
    this.mine = null;
    if (mine.dirty || common.ahead) {
      if (!before && !base) {
        if (!session.over) await session.leave();
        this.past = mine.past;
        app.load({ docId: app.docId, path: app.path, name: mine.name, doc: mine.doc, meta: mine.meta, settings: mine.settings, references: mine.references, review: { comments: mine.comments }, imported: {} });
        app.dirty = mine.dirty;
        app.updateTitle();
        return void await this.notice("notPlaced");
      }
      const from = before || { doc: pandocToDoc(base.pandoc).doc, comments: comments(base.review) };
      session.bringIn({ base: from.doc, baseThreads: from.comments, doc: mine.doc, threads: mine.comments });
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
    const go = await this.question("goBack", { who: other }, "Go Back", { no: "Not Now" });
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
    if (!sid) return this.say(says.SAY.noInvitation());
    this.invited = { path: app.path, at: Date.now() };
    // (another of this same session, left by a prose that stopped, or whoever had the duties before: one is enough, and
    // theirs stays until this one's there)
    for (const x of await this.invitations()) if (x.key === session.key) call("live_invitation_over", app.path, x.sid);
  }

  async uninviteAll(key) { for (const x of await this.invitations()) if (x.key === key) await call("live_invitation_over", this.app.path, x.sid); }

  keeper(me, { left = false, taken = false } = {}) {
    const { app, session } = this;
    // (whoever was ending it went before it was saved: it's ended from here)
    if (me && session.closing) { session.shut = session.closing = false; session.go(); this.end(); }
    if (this.session !== session) return;   // (what was waiting in line was its end)
    if (me && (left || taken)) this.saveSoon();
    if (me) { this.from = session.snap?.at ?? this.from; session.snapshot(); if (session.file) app.flash(says.SAY.took({ who: this.gone() }), 8000); this.hadIt = true; }
    else if (this.hadIt) { this.hadIt = false; app.flash(says.SAY.gave({ who: this.who }), 8000); }
    this.draw();
  }

  // Whoever had the duties left, or is gone: what they hadn't saved is in the file a moment later, without anyone asking.
  // (Not where a save would have to ask something: that waits for ⌘S)
  saveSoon() {
    const { app, session } = this;
    clearTimeout(this.due);
    this.due = setTimeout(() => {
      if (this.session !== session || !session.starter || !session.file || !app.dirty || this.leaving || session.going || session.shut) return;
      if (this.state !== "live" || app.asking?.()) return this.saveSoon();
      if (!app.sharing.toAsk().length) this.write();
    }, this.times?.due ?? DUE);
  }

  // (whoever had the duties before: gone, so not session.other any more, maybe)
  gone() { const { session } = this; return session.others.filter((p) => p.left || !p.here).pop()?.name || this.with || says.SOMEONE; }

  // Settings ▸ Write together switched on or off, here or in another window: off, all of it goes, the session too
  async switched() {
    const { app } = this;
    this.wasOn = this.on;
    if (!this.on) {
      Object.assign(this, { found: null, said: "" });
      this.closeDoor();
      const { session } = this;
      if (session) await this.leave().catch(() => false);
      // (not saved, say: it's left all the same. What's here stays here, unsaved, and the other has what they have)
      if (session && !session.over && !this.on) await session.leave().catch(() => {});
      if (!this.on) this.said = "";
    }
    app.buildMenus?.();
    this.draw();
    app.refreshUI?.();
  }

  tick() {
    if (this.wasOn === undefined) this.wasOn = this.on;
    else if (this.wasOn !== this.on) this.switched();
    if (!this.on) return;
    // (another window's Settings may have switched it off: asked now and then, while it's on)
    if (Date.now() - (this.askedOn ?? 0) >= LOOK) { this.askedOn = Date.now(); call("live_settings").then((s) => { if (s?.on === false && this.on) this.app.prefs = { ...this.app.prefs, together: false }; }).catch(() => {}); }
    if (this.session && this.state !== "live") this.draw();   // (what's said as it lasts)
    else if (!this.session) this.panes.wear(true);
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
          this.say(session.starter ? says.SAY.notSavedMine() : says.SAY.notSavedTheirs({ who: this.who }));
          return null;
        }
        if (this.session === session) return this.save(false);
      }
      return this.apart();
    }
    // (the duties can move in the middle of it, to and fro even: then it's asked of whoever has them. Never dropped without a word)
    let res = null;
    for (let i = 0; i < 4 && !res && this.session === session; i++) {
      const { moves } = session;
      res = await (session.starter ? this.write() : this.request());
      if (session.moves === moves) break;
    }
    return res;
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
    this.savedTime = Date.now();
    this.draw();
    app.flash(this.savedLine());
    session.live.note("saved", { v: this.wroteAt, mark: session.file ? res.base : null, saved: res.saved, by: app.prefs.user_name || "", ids, last });
    return res;
  }
  // (app.js saveNow: what to save, and that it's been)
  // What the document here has of what's been written together, for the file to say (prose/shared.py): which session,
  // up to which change of its log. null: nothing
  get both() { const { s, v } = this.has() || {}; return s ? { s, v } : null; }
  // (with the text at each of the last changes, this session's or the last one's in this document)
  has(session = this.session) {
    const id = session?.live.keys?.id, { ring = [] } = session || {};
    if (session?.agreed && id && ring.length) return { s: id.slice(0, 16), v: ring[ring.length - 1].version, ring, docId: session.docId };
    return this.past?.docId === this.app.docId ? this.past : null;
  }
  // The text both have, where that's later than the version of the file both know: they wrote together until one was
  // cut off, say, and each has saved their own since. Read against the older one all of it is news of both, and may
  // come in twice. (24 Dec 2026: 1 made-up session in 5,400 over a bad connection ended with a paragraph twice.)
  // theirs, file: how far the other text and that version go. {doc, comments}, or null
  common(theirs, file, mine = this.has()) {
    if (!mine || theirs?.s !== mine.s || file === "?") return null;
    const v = Math.min(mine.v, theirs.v), after = file?.s === mine.s ? file.v : -1, { doc } = mine.ring.filter((x) => x.version <= v && x.version > after).pop() || {};
    if (!doc) return null;
    const { pandoc, review } = this.app.payload(doc);
    return { doc: pandocToDoc(JSON.parse(JSON.stringify(pandoc))).doc, comments: comments(review) };
  }
  content() { const s = this.session.shared(); this.writing = { ...s, session: this.session, rest: JSON.stringify(this.session.settings()) }; return s.doc; }
  wrote(res) {
    const { app, writing } = this, session = this.session === writing.session ? this.session : null;   // (left meanwhile, or in another one by now)
    this.wroteAt = writing.version;
    if (session) session.saved = { mark: res.base, saved: res.saved, v: writing.version };
    app.dirty = !(writing.doc.eq(app.view.state.doc) && sameThreads(writing.doc, app.view.state.doc) && (!session || JSON.stringify(session.settings()) === writing.rest));
  }
  // (something is in the text for this save, someone else's version combined, say: it goes on once that's in the log)
  async combined() {
    const { session } = this;
    if (!session) return;
    // (while leaving or ending, too: nothing else goes out then, but this has to)
    // (counted, not put back as it was: someone may start leaving while this waits)
    session.letIn = (session.letIn || 0) + 1;
    try { session.go(); await session.settle(10000); } finally { session.letIn--; }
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
    if (got?.mark) { app.flash(says.SAY.savedBy({ who: this.who })); return { path: app.path, name: app.name, base: got.mark }; }
    this.say(says.SAY[got ? "notSavedAsked" : "notSavedSilent"]({ who: this.who }));
    return null;
  }

  // The other's prose saved: this window's file is that version, now or when it gets here
  async saved(data, { mine }) {
    const { app, session } = this;
    if (mine) return;
    if (data.mark) { this.savedTime = Date.now(); this.draw(); }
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
      if (res) app.flash(says.SAY.copied({ name: res.name }), 7000);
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
    // (leaving: it's asked again of whoever has the duties next)
    if (["save?", "end?"].includes(name) && this.leaving) return;
    if (["save?", "end?"].includes(name) && session.starter && theirs) return void session.give(from);
    if (name === "save?" && session.starter) await this.write({ ids: data.id ? [data.id] : [] });
    if (name === "unsaved") { for (const id of data.ids || []) this.asked.get(id)?.(data); if (data.last) { session.shut = session.closing = false; session.go(); } }   // (it goes on, then)
    if (name === "close") { await session.quiet(4000); session.shut = session.closing = true; session.live.note("done", {}); }
    if (name === "done") this.done.add(from);
    if (name === "end?" && session.starter) { app.flash(says.SAY.theyEnded({ who: this.nameOf(from) }), 6000); await this.end(); }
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
      if (session.over) return true;
      const { other } = session, mine = session.starter;
      if (mine && !(other?.file && !other.left)) return this.end();
      const free = this.hold();
      try {
        if (mine) {
          const got = await this.lastSave();
          if (got !== "saved") {
            session.paused = session.going = false;
            session.go();
            if (got === "over") return true;
            if (got === "not") return false;
          } else await session.give(other.sender, session.file && !app.dirty ? session.version : null);
          if (got === "theirs") { free(); return this.leave(); }   // (the duties went to whoever started, just then: asked of them)
        } else if (!session.file) await session.settle(4000);
        else for (let i = 0; i < 4 && app.dirty && this.session === session; i++) { session.paused = false; session.go(); if (!(await this.request())) break; }   // (again, where the other wrote on meanwhile)
      } finally { free(); }
    }
    await session.leave();
    return true;
  }

  // Typing held for the moment a last save takes, so that what's saved is all there is
  hold(leaving = true) {
    const { app, session } = this, { view } = app, had = view.hasFocus();
    const set = (on) => { session.still = on; if (leaving) this.leaving = on; view.updateState(view.state); };
    set(true);
    let held = true;
    return () => { if (held) { held = false; set(false); if (had) view.focus(); } };
  }

  // Before the duties are handed on: everything in the log up to one place is in the text here, nothing more comes in
  // (what the other writes from then on stays with them), and that's what's saved. Again where something of one's own came
  // in between. "saved"; "not": it couldn't be; "theirs": the duties have moved; "over"
  async lastSave() {
    const { app, session } = this;
    session.going = true;
    for (let i = 0; i < 5; i++) {
      session.paused = false;
      // (a save under way first: it may be letting changes in, to put someone else's version in the text)
      while (app.saveBusy) await app.saveBusy.catch(() => {});
      session.go();
      await session.settle(2000);
      if (this.session !== session) return "over";
      if (!session.starter) return "theirs";
      if (app.saveBusy) continue;
      session.paused = true;
      if (!session.file) return "saved";
      if (app.dirty && !(await this.write())) return this.session !== session ? "over" : session.starter ? "not" : "theirs";
      if (this.session !== session) return "over";
      if (!app.dirty && !app.saveBusy && !session.unsent) return "saved";
    }
    return "saved";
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
    if (session.over) return true;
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
    if (session.over) return true;
    const free = this.hold(false);
    let wrote = null;
    try {
      await session.settle(this.times?.answer ?? 8000);
      if (session.over) return true;
      session.shut = true;
      wrote = await this.write({ last: true });
    } finally { free(); }
    if (!wrote && !session.over) {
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
    if (!session) return true;   // (what was waiting has ended it)
    let of = null;
    for (const end = Date.now() + (this.times?.answer ?? ANSWER); this.session === session && Date.now() < end; await pause(50)) {
      if (session.starter) return this.end();
      if (of !== (session.moves ?? 0)) { of = session.moves ?? 0; session.live.note("end?", {}); }
    }
    if (this.session !== session) return true;
    this.say(says.SAY.notEnded({ who: this.who }));
    return false;
  }

  over(why) {
    const { app, session, state } = this;
    clearTimeout(this.hush);
    Object.assign(this, { why, toldAway: false, hadIt: false });
    const had = this.invited || session.starter;
    this.past = this.has();
    this.session = null;
    call("live_awake", false).catch(() => {});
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
    // (ended by the other as you wrote, or as you'd only just joined: what you wrote is here alone)
    const text = why === "closed" && session.file && app.dirty ? says.SAY.closedBefore({ who: this.with || says.SOMEONE }) : says.reason(why, this.with || says.SOMEONE, session.file !== false);
    if (state === "joining" && why !== "left") this.notice("couldnt", { why: text });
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
    if (!session || this.state !== "live") return void await this.notice("startFirst");
    const code = (await call("live_code")) || undefined;
    this.closeDoor();
    this.door = openDoor({ invitation: () => this.invitation(), relay: this.relay, code, carrier: this.carrier, timing: this.timing, onAsk: (who) => this.asking(who),
      onStatus: (s) => { if (s.state === "stopped" && s.why === "code") askWith({ title: says.ASK.noLink().title, text: [says.reason("code")] }); } });
    // (there before the link is: whoever opens it at once would be told there's no such session)
    const { link, live } = this.door;
    for (const until = Date.now() + 10000; live.status.state !== "live" && live.status.state !== "stopped" && Date.now() < until;) await pause(20);
    if (live.status.state !== "live") { this.closeDoor(); return void await this.notice("noLink"); }
    const v = await askWith(says.ASK.link(), { width: 520, extra: `<p><input type="text" readonly class="live-link" aria-label="Link" value="${esc(link)}"></p>`,
      buttons: [{ label: "Close", value: null }, { label: "Copy Link", value: "copy", primary: true }], onOpen: (d) => { const at = d.querySelector(".live-link"); at?.focus?.(); at?.select?.(); } });
    if (v === "copy") await call("copy_text", link).then(() => app.flash(says.SAY.linkCopied()));
    return link;
  }
  async invitation() { const { session } = this, snap = await session.snapshot() || session.snap; return { relay: this.relay, key: session.key, from: snap?.at ?? null, by: this.app.prefs.user_name || "" }; }
  async asking(who) {
    const { session } = this;
    if (session?.other?.here) { this.app.flash(says.SAY.asksThird({ who: who.name }), 8000); return who.refuse(); }
    const ok = await askWith(says.ASK.asks({ who: who.name }), { extra: wordsHTML(who.words), width: 500, buttons: [{ label: "Don’t Let In", value: null }, { label: "Let In", value: true, primary: true }] });
    if (!ok || !this.session) return who.refuse();
    await who.letIn();
    return this.closeDoor();
  }
  closeDoor() { this.door?.close(); this.door = null; }

  async joinLink(typed = null) {
    const { app } = this;
    if (!this.on || this.session) return false;
    const paste = says.ASK.pasteLink();
    const text = typed ?? await openDialog({ title: paste.title, body: `<label class="field">${esc(paste.text[0])}<input type="text" placeholder="prose://join#…"></label>`, buttons: [{ label: "Cancel", value: null }, { label: "Ask to Come In", value: (d) => d.querySelector("input").value, primary: true }] });
    if (!text) return false;
    const link = readLink(text);
    if (!link || link.newer) return void await this.notice(link ? "newerLink" : "badLink");
    await this.named();
    if (!(await this.allowed(link.relay, ""))) return false;
    if (!(await app.confirmDiscard())) return false;
    // (the words' place in the dialog filled in as they come: a moment later, once the other prose has answered)
    let words = [], dialog = null;
    const guest = knock(link, { name: app.prefs.user_name || "", carrier: this.carrier, timing: this.timing, onWords: (w) => { words = w; const at = dialog?.querySelector(".live-words"); if (at) at.outerHTML = wordsHTML(w); } });
    this.guest = guest;
    const waiting = askWith(says.ASK.asking(), { extra: wordsHTML(words.length ? words : ["…"]), width: 500, buttons: [{ label: "Cancel", value: "cancel" }], onOpen: (d) => { dialog = d; } });
    const got = await Promise.race([guest.answer, waiting.then(() => "cancel")]);
    this.guest = null;
    if (got === "cancel") { guest.close(); return false; }
    dialog?.dispatchEvent(new Event("cancel"));
    if (!got) return void await this.notice("notIn");
    app.dirty = false;
    await app.newDocument(true);
    return this.enter({ relay: got.relay, key: got.key, from: got.from, file: false, by: got.by });
  }

  // 6. What's said, in the line above the status bar and the chip in it (sharing.js model)
  say(text) { this.said = text; this.draw(); }
  broughtIn({ id, n, ids }) {
    this.app.sharing.brought?.(id, says.LINE.returned(n), ids);
    this.session?.live.note("returned", { n });
  }
  savedLine() { return this.savedTime ? says.savedAt(clock(this.savedTime)) : ""; }

  // {who: the chip's part, with what livepanel.js draws it from; line: {key, text, buttons, close}}
  model() {
    if (!this.on) return null;
    const { session, found } = this, who = this.who, out = { who: null, line: null }, detail = session?.live.status.detail || "";
    const button = ([label, desc], run) => [label, desc, run], stuck = (Date.now() - (this.stateAt ?? 0)) > (this.times?.slow ?? SLOW);
    if (session) {
      // (a moment without the connection is nothing to mention)
      const state = this.state === "away" && Date.now() - (session.awayAt ?? 0) < (this.times?.hush ?? HUSH) ? "live" : this.state;
      const { other } = session, waiting = session.heldBack;
      const text = (says.CHIP[state] || says.CHIP.joining)({ who, here: !!other?.here, met: !!other, away: other && !other.here ? clock(other.left || other.away || Date.now()) : "" });
      out.who = { text, desc: `${this.savedTime ? `${this.savedLine()}. ` : ""}${says.chipDesc({ mine: session.starter, who, file: session.file || session.starter })}`, run: () => this.panel(), people: this.everyone(), saved: this.savedLine(), waiting,
        waitingDesc: waiting ? says.waitingDesc(who, this.app.view.composing || session.boxComposing) : "" };
      out.who.element = () => this.panes.strip(out.who);
      if (state === "away") out.line = { key: "away", text: says.LINE.away({ since: clock(session.awayAt), detail }), buttons: [button(says.DO.saveSelf, () => this.apart())] };
      else if (state === "apart") out.line = { key: "apart", text: says.LINE.apart({ who, minutes: LONG.minutes }), buttons: [button(says.DO.saveSelf, () => this.apart())] };
      else if ((state === "starting" || state === "joining") && stuck && session.live.status.state !== "live") out.line = { key: state, text: says.LINE[state]({ detail }), buttons: [button(says.DO.stop, () => session.leave())] };
    } else if (found) out.line = { key: `found${found.sid}`, text: says.LINE.found(found), buttons: [button(says.DO.join, () => this.join())] };
    if (this.said && !out.line) out.line = { key: `said${this.said}`, text: this.said, buttons: [], close: () => this.say("") };
    return out.who || out.line ? out : null;
  }
  panel() { return this.panes.open(); }

  menu() {
    if (!this.on) return [];
    const s = this.session, other = s?.other;
    return ["-", ...(s ? [{ title: "Writing Together…", action: "liveTogether" }, { title: "Invite by Link…", action: "liveLink" }, ...(other ? [{ title: says.PANEL.go[0], action: "liveGoTo", ...(other.here ? {} : { enabled: false }) }] : []), { title: "Leave Writing Together…", action: "liveLeave" }, { title: "End Writing Together for Everyone…", action: "liveEnd" }]
      : [{ title: "Start Writing Together", action: "liveStart" }, { title: "Join Writing Together", action: "liveJoin" }, { title: "Join by Link…", action: "liveJoinLink" }])];
  }
  // (leaving and ending from a menu or the panel are asked about, with what becomes of the file; not as prose does it itself)
  async sure(kind, label) {
    const { session, who } = this, { other } = session || {};
    return !!session && !!await this.question(kind, { who, mine: session.starter, file: session.file, alone: !other || !!other.left }, label) && this.session === session;
  }
  run(what) {
    return this.on ? { liveTogether: () => this.panel(), liveStart: () => this.start(), liveJoin: () => this.join(), liveJoinLink: () => this.joinLink(), liveLink: () => this.link(), liveGoTo: () => this.session?.other && this.panes.goTo(this.session.other.sender),
      liveLeave: async () => (await this.sure("leave", "Leave")) && this.leave(), liveEnd: async () => (await this.sure("end", "End for Everyone")) && this.end() }[what]() : null;
  }
  // (View ▸ Other People's Cursors turned)
  cursorsTurned() { if (this.session) drawCursors(this.session); }
  /** What the one Track Changes switch says of itself during a session; "" outside one. */
  trackSays(on) { const { session } = this, by = session?.trackBy; return session ? says.trackDesc({ on, by: by ? (by.id === session.live.me ? "You" : by.name || says.SOMEONE.replace(/^./, "Y")) : "", time: by ? timeOf(by.t) : "" }) : ""; }

  // 7. Settings ▸ Write together
  settingsHTML() {
    const { prefs } = this.app, joined = prefs.relaysJoined || [];
    return `<h3 class="together-head">${esc(says.SETTINGS.head)}</h3>
      <label class="check"><input type="checkbox" class="together-on" ${this.on ? "checked" : ""}> ${esc(says.SETTINGS.on)}</label>
      <div class="together-more" ${this.on ? "" : "hidden"}>
        <label class="field">${esc(says.SETTINGS.relay)}<input class="together-relay" placeholder="relay.example.org" value="${esc(prefs.relay || "")}"></label>
        <label class="field">${esc(says.SETTINGS.code)}<input class="together-code" type="password" autocomplete="off" placeholder=""></label>
        <p class="muted together-said" role="status">${esc(says.SETTINGS.about)}</p><p><button type="button" class="together-try">${esc(says.SETTINGS.test)}</button></p>
        ${joined.length ? `<label class="check"><input type="checkbox" class="together-joined" checked> ${esc(says.SETTINGS.joined(joined.map(hostOf).join(", ")))}</label>` : ""}</div>`;
  }
  wireSettings(body) {
    const at = (c) => body.querySelector(c), said = at(".together-said"), on = at(".together-on");
    if (!on) return;
    on.onchange = () => { at(".together-more").hidden = !on.checked; };
    if (this.on) call("live_settings").then((got) => { if (got.code) at(".together-code").placeholder = says.SETTINGS.kept; }).catch(() => {});
    at(".together-try").onclick = async () => {
      said.textContent = says.SETTINGS.trying;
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
    if (this.app.prefs.relay && !relayAddress(this.app.prefs.relay)) await this.notice("badAddress");
    if (!!was.together !== this.on) await this.switched(); else this.draw();
  }
}

/** The step a tracked return was, taken back whole (sharing.js undoMerge): your own ⌘Z's, over and over. */
export const takeBack = (app) => app.takeBack(undo);
