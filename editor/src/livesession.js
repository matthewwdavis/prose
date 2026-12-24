// Writing together: one window's editor joined to a session (liverelay.js carries it, encrypted; the relay keeps
// the changes in order). prosemirror-collab keeps your own changes on top of the ones that have come, makes
// them again after someone else's, and knows which haven't been sent.
//
//   const mine = startSession(app, { relay });                 // this window's document, for others to join
//   const hers = joinSession(app, { relay, key });             // mine.key; hers.ready: the document is here
//   const again = resumeSession(app, { relay, key, kept });    // after a crash: kept = session.keep(), from before
//   mine.leave();
//
// What's in the log: the document whole ("doc" notes: opened() below; a fresh one now and then, so someone who
// comes late needn't read the log from its start), everyone's steps, and notes that both have to see at the same
// place in it: who's here, who has the starter's duties, the Track Changes switch, what's been saved. Their rules
// are in docs/design.md, section 3; writetogether.js does what they ask for (saving, the invitation, what's shown).

import { collab, sendableSteps, receiveTransaction, getVersion } from "prosemirror-collab";
import { Slice } from "prosemirror-model";
import { Selection, TextSelection } from "prosemirror-state";
import { StepMap, insertPoint } from "prosemirror-transform";
import { isSuggestChangesEnabled, suggestChangesKey, toggleSuggestChanges } from "@handlewithcare/prosemirror-suggest-changes";
import { closeHistory } from "prosemirror-history";
import { start, join, newKey } from "./liverelay.js";
import { stepToSend, stepReceived } from "./livesteps.js";
import { isLong } from "./livestates.js";
import { gentlePlugin, gentleHistory, whatsLeft } from "./gentlesteps.js";
import { anchorsKey, detachedAfter, detachedOf } from "./anchors.js";
import { xrefMemory } from "./numbering.js";
import { foldRefs, RefsStep } from "./refsstep.js";
import { combineShared, becomes, putDropped, SharedStep } from "./sharedmerge.js";
import { CommentStep } from "./commentsteps.js";
import { threadsOf, sameThreads } from "./threads.js";
import { newChangeId } from "./changeids.js";
import { sharedSettings, withMine } from "./livesettings.js";
import { CURSOR_EVERY, Moves, Pace, colourFor, endsOf, placeBefore, through } from "./livepeople.js";
import { cursorsPlugin, drawCursors } from "./livecursors.js";
import { schema } from "./schema.js";

const PART = 200000;       // characters of the document in one message
const COMPOSING = 20000;   // how long an unfinished é or 漢 holds others' changes back, at most
const AGAIN = 60;          // before trying again what can't go in, or out, just now
const RING = 400;          // versions of the text kept, for a save made a moment ago
export const TIMES = {
  tick: 1000,
  take: 15000,             // after the starter's prose has been gone from the relay (20 s without a sign of it): its duties are another's
  first: 20000,            // the same for one never seen since you came
  alike: 10000,            // between two looks at whether the copies are alike
};
const HELD = 1000;         // others' changes waiting for longer than this are said to be
const FRESH = 400;         // messages in the log since the last whole document, with nobody else here: a new one
const copy = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const json = (x) => JSON.stringify(x ?? null);
const threads = (review) => (review && review.comments) || {};

// (live: the connection, where it isn't to be liverelay.js's own: the tests'. hooks: writetogether.js's part.
// file: this window has the shared document's file. track: the switch as everyone is to have it)
export function startSession(app, { key = newKey(), live = null, hooks, file = false, track, saved = null, times, ...options }) {
  const s = new LiveSession(app, live || start(key, options), { key, hooks, file, times, began: true, saved });
  s.keeper = s.live.me;
  s.agreed = app.view.state.doc;
  s.placed = detachedOf(app.view.state);
  s.enter();
  gentleHistory(app.view.state);
  if (track !== undefined) s.tracked(track);
  s.track = isSuggestChangesEnabled(app.view.state);
  s.snapshot();
  return s;
}

// (from: a place in the log with a whole document after it, from the invitation)
export const joinSession = (app, { key, live = null, hooks, file = false, from = null, times, ...options }) =>
  new LiveSession(app, live || join(key, { ...options, place: from || undefined }), { key, hooks, file, times, since: from?.n });

export function resumeSession(app, { key, live = null, hooks, kept, times, ...options }) {
  const s = new LiveSession(app, live || join(key, { ...options, place: kept.place }), { key, hooks, times, file: kept.file, began: kept.began, saved: kept.saved });
  s.resumed(kept);
  return s;
}

export class LiveSession {
  constructor(app, live, { key = null, hooks = {}, file = false, began = false, saved = null, times, since = 0 } = {}) {
    Object.assign(this, { app, live, key, hooks, file, began, saved, since, times: { ...TIMES, ...times }, over: false, why: "", inbox: [], parts: new Map(), sending: false,
      people: new Map(), here: [], keeper: null, agreed: null, ring: [], snap: null, turned: 0, awayAt: null, back: false, shut: false,
      placed: new Map(), paths: new Moves(), gone: new Map(), cursor: null, trackBy: null, toldHeld: 0 });
    this.pace = new Pace(CURSOR_EVERY, () => this.tellCursor());
    this.docId = app.docId;
    this.ready = new Promise((done) => { this.isReady = done; });
    this.said = json(this.settings());
    live.onNote((n) => this.note(n));
    live.onSteps((batch) => { this.inbox.push({ batch, place: this.at(), t: Date.now() }); this.go(); });
    live.onPresence?.((people) => this.seen(people));
    live.onStatus((s) => {
      if (s.state === "stopped") return this.end(s.why);
      if (s.state === "away" && this.awayAt === null) { this.awayAt = Date.now(); this.plain = !this.track; }
      if (s.state === "live") {
        // (everything the relay has is in the inbox by now; what's waiting here is yours from while you were away)
        if (this.awayAt !== null && isLong(Date.now() - this.awayAt, this.unsent)) this.back = true;
        // (whoever has the duties: not seen while away doesn't count, and a moment more to be heard of)
        const now = Date.now(), seen = this.keeperSeen ?? now + this.times.first;
        this.keeperSeen = this.awayAt === null ? seen : Math.min(now, Math.max(seen + now - this.awayAt, now - this.times.take / 2));
        this.awayAt = null;
        this.go();
      }
      this.hook("changed", s.state);
    });
    this.clock = setInterval(() => this.tick(), this.times.tick);
    this.clock.unref?.();
  }

  hook(name, ...args) { return this.hooks?.[name]?.call(this, ...args); }
  at() { return this.live.place?.() ?? null; }

  // Whether this window has the starter's duties: the settings, Document Info, the repairs, the saves
  get starter() { return !!this.keeper && this.keeper === this.live.me; }
  // The other person (v1: two): their name as they gave it, where they are, whether they're here now
  get others() { return [...this.people].filter(([id]) => id !== this.live.me).map(([id, p]) => ({ ...p, sender: id, here: this.here.some((h) => h.id === id), away: this.gone.get(id) ?? null })); }
  get me() { return { ...(this.people.get(this.live.me) || { name: this.app.prefs?.user_name || "", colour: 0 }), sender: this.live.me, here: true, me: true }; }
  get other() { const all = this.others; return all.find((p) => p.here) || all.filter((p) => !p.left).pop() || null; }

  // 1. In and out

  // The editor's own state goes on (its history, what's selected, Track Changes on or off), with the two
  // plugins that make it one of several
  enter(version = 0, place = this.at()) {
    const { app } = this, { state } = app.view;
    this.references0 = copy(app.references);
    this.said = json(this.settings());   // (the settings as everyone has them: whoever has the duties says so when theirs are others)
    this.trackBefore = isSuggestChangesEnabled(state);
    app.live = this;
    app.view.updateState(state.reconfigure({ plugins: [...state.plugins, gentlePlugin(), collab({ version, clientID: this.live.me }), cursorsPlugin(this)] }));
    this.paths = new Moves(version, RING);
    this.remember(version, place);
    this.listen(true);
    app.buildMenus?.();
    app.refreshUI();
    this.keeperSeen = Date.now() + this.times.first;
    this.tellHere();
    this.isReady(this);
  }

  // The document as someone joining needs it. Its text has the comments and Document Info's own step in it;
  // where the comments on no words are, and the numbers of deleted figures, are kept beside it
  asItIs() {
    const { app, app: { view: { state } } } = this;
    return { format: 1, name: app.name, doc: state.doc.toJSON(), detached: [...this.placed], references: app.references, track: this.track, trackBy: this.trackBy, keeper: this.keeper,
      people: [...this.people], saved: this.saved, clean: !app.dirty, ...this.settings(),
      meta: { ...app.meta, "prose-xref-numbers": Object.fromEntries(xrefMemory.numbers), "prose-xref-gone": Object.fromEntries(xrefMemory.gone) } };
  }

  /** The document whole, in the log: by whoever has the duties, when everything's in and sent. Becomes the place to join
   *  from, once all of it is in the log ({n, version, chain}; null: the log's beginning), or null when it can't be now. */
  async snapshot() {
    if (this.over || !this.starter) return null;
    if (this.waiting) { this.snapSoon = true; return null; }   // (at the first moment it can: go(). The first words typed count too: they'd be in it, and sent besides)
    this.snapSoon = false;
    // (at: the place in the log this is the document of. Whoever joins there checks every message from it on
    // against the log's running hash, so nobody without the key can have put another document there)
    const at = this.version ? this.at() : null, id = (this.snaps = (this.snaps || 0) + 1), whole = json(this.asItIs()), parts = [];
    this.snapAt = at?.n ?? 0;
    for (let i = 0; i < whole.length;) {
      // (never between the two halves of one character: each part is text of its own)
      let end = Math.min(whole.length, i + PART);
      if (end < whole.length && /[\ud800-\udbff]/.test(whole[end - 1])) end--;
      parts.push(whole.slice(i, end));
      i = end;
    }
    const all = await Promise.all(parts.map((text, i) => this.live.note("doc", { id: `${this.live.me} ${id}`, at, v: at?.version ?? 0, i, of: parts.length, text })));
    if (!all.every((x) => x.accepted) || this.over) return null;
    this.snap = { at };
    this.hook("snapped", at);
    return this.snap;
  }

  // The last part of the document has come: it's opened here as it is, with nothing put right (whoever
  // started has done that), so the next steps find what they were made on
  opened(whole, version) {
    const { app } = this, s = JSON.parse(whole);
    if (s.format !== 1) return this.end("format");
    const own = this.hook("opening", s) || {};   // (the file this window has it from, and what's unsaved in it)
    app.load({ docId: app.docId, path: own.path || null, name: s.name, doc: docFrom(s.doc), meta: s.meta, settings: { ...withMine(s.settings, own.settings, this.journals), copyOf: undefined, id: own.settings?.id || null }, references: s.references, shared: true });
    app.view.dispatch(app.view.state.tr.setMeta(anchorsKey, { saved: s.detached }).setMeta("addToHistory", false).setMeta("noDirty", true));
    this.docId = app.docId;
    this.keeper = s.keeper;
    this.people = new Map(s.people);
    this.saved = s.saved;
    this.trackBy = s.trackBy ?? null;
    this.agreed = app.view.state.doc;
    this.placed = detachedOf(app.view.state);
    // (steps from before it, on the way here: they're in it)
    this.inbox = this.inbox.filter((x) => !(x.batch && x.batch.version < version));
    this.enter(version);
    this.track = s.track;
    this.tracked(s.track);
    app.dirty = !s.clean;
    this.hook("opened", s);
    this.go();
  }

  // After a crash: the document as everyone had it at a place in the log, then your changes that weren't sent
  resumed(kept) {
    const { app } = this;
    app.load({ docId: app.docId, path: app.path, name: kept.name, doc: docFrom(kept.doc), meta: kept.meta, settings: withMine(kept.settings, app.settings, this.journals), references: kept.references, shared: true });
    app.view.dispatch(app.view.state.tr.setMeta(anchorsKey, { saved: kept.detached }).setMeta("addToHistory", false).setMeta("noDirty", true));
    this.keeper = kept.keeper;
    this.people = new Map(kept.people);
    this.agreed = app.view.state.doc;
    this.placed = detachedOf(app.view.state);
    // (what went out after the copy was kept, or whose answer never came, is in the log under the name of before)
    this.was = { id: kept.me, unsure: false, base: app.view.state.doc, threads: threads(app.comments.data()) };
    this.enter(kept.place.version, kept.place);
    if (kept.said) this.said = kept.said;
    this.track = kept.track;
    this.tracked(kept.track);
    if (kept.steps.length) {
      const { tr } = app.view.state;
      for (const s of kept.steps) tr.step(stepReceived(s));
      app.rawDispatch(tr.setMeta(suggestChangesKey, { skip: true }));
    }
    this.was.doc = app.view.state.doc;
    this.was.mine = threads(app.comments.data());
    this.awayAt = kept.t;
    app.dirty = true;
  }

  /** What a recovery copy needs to come back to this session. Not its key: that's in the invitation only. */
  keep() {
    const { app } = this, last = this.ring[this.ring.length - 1];
    if (this.over || app.live !== this || !last?.place) return null;
    return { id: this.live.keys?.id ?? null, me: this.live.me, place: last.place, doc: last.doc.toJSON(), detached: [...this.placed],
      steps: (sendableSteps(app.view.state)?.steps || []).map(stepToSend), keeper: this.keeper, people: [...this.people], track: this.track, saved: this.saved, file: this.file, began: this.began,
      name: app.name, references: this.references0, ...this.settings(), said: this.said, t: this.awayAt ?? Date.now() };
  }

  // (end: for everyone. What's not sent yet goes first, if it can)
  async leave({ why = "left", ...options } = {}) {
    if (this.over) return;
    const { live } = this;
    this.push();
    live.note("left", {});
    this.end(why, false);
    await live.close(options);
  }

  // The document stays as it is here, an ordinary one again: with ⌘Z for your own changes
  end(why, close = true) {
    if (this.over) return;
    Object.assign(this, { over: true, why });
    clearTimeout(this.timer);
    clearInterval(this.clock);
    this.pace.stop();
    this.listen(false);
    if (close) this.live.stop("closed");
    const { app } = this;
    if (app.live === this) {
      app.live = null;
      clearTimeout(this.drawSoon);
      const gone = new Set(["collab$", "gentle$", "cursors$"]), { state } = app.view;
      app.view.updateState(state.reconfigure({ plugins: state.plugins.filter((p) => !gone.has(p.key)) }));
      this.tracked(this.trackBefore);   // (your own switch, as you had it before)
      app.buildMenus?.();
      app.refreshUI();
    }
    this.hook("over", why);
    this.isReady(null);
  }

  // 2. Notes, in the log's order with the steps
  note({ name, data, mine, from }) {
    if (name === "doc") {
      // (an earlier one, still on its way as the one you were told of was made: what was written between them isn't in it,
      // nor who has the duties since, with not a word written: by its place in the log, then)
      if (this.app.live === this || this.over || (data.at?.n ?? 0) < this.since) return;
      const id = data.id ?? "", got = this.parts.get(id) || [];
      this.parts.set(id, got);
      got[data.i] = data.text;
      if (got.filter((x) => x !== undefined).length === data.of) { this.parts.clear(); this.opened(got.join(""), data.v ?? 0); }
      return;
    }
    this.inbox.push({ name, data, mine, from: from ?? (mine ? this.live.me : null), place: this.at() });
    this.go();
  }

  noted({ name, data, mine, from }) {
    if (name === "settings") { if (!mine) this.settled(data); }
    else if (name === "here") {
      // (the colour: worked out here, in the log's order, so it's the same in every window: livepeople.js)
      const colour = this.people.get(from)?.colour ?? colourFor(this.people, { id: data.id ?? null, was: data.was ?? null }), before = this.people.get(data.was);
      this.people.set(from, { name: String(data.name ?? "").slice(0, 80), id: data.id ?? null, file: !!data.file, began: !!data.began, colour, since: before?.since ?? (Number(data.t) || Date.now() / 1000) });
      if (!mine) { this.cursor = null; this.pace.ask(); this.hook("came", from, !!before); }   // (they have the text now: told where your cursor is again)
      // (back after a crash, as someone new to the relay: the duties were theirs, and are)
      if (data.was && data.was !== from) { this.people.delete(data.was); if (this.keeper === data.was) this.keptBy(from); }
    } else if (name === "left") {
      const p = this.people.get(from);
      if (p) p.left = Date.now();
      this.here = this.here.filter((h) => h.id !== from);
      if (!mine) { drawCursors(this); this.hook("went", from); }
      if (from === this.keeper && !mine && !this.starter) this.takeDuties();
    } else if (name === "keeper") this.keptBy(data.to, { v: data.v, from });
    else if (name === "track") {
      if (mine) this.turned--;
      if (this.track !== !!data.on) { this.trackBy = { id: from, name: this.people.get(from)?.name || "", t: Date.now() / 1000 }; if (!mine) this.hook("trackTurned", !!data.on, from); }
      this.track = !!data.on;
      if (!this.turned) this.tracked(this.track);   // (turned at the same moment: the later in the log is how it is)
    } else if (name === "saved") {
      if (data.mark) this.saved = { mark: data.mark, saved: data.saved, v: data.v };
      this.hook("saved", data, { mine, from });
    } else this.hook("noted", name, data, { mine, from });
    this.hook("changed");
  }

  tellHere() {
    const { prefs = {} } = this.app;
    this.live.note("here", { name: prefs.user_name || "", id: prefs.user_id || null, file: this.file, began: this.began, t: Math.round(Date.now() / 1000), ...(this.was ? { was: this.was.id } : {}) });
    this.setPresence();
  }
  setPresence() { this.live.setPresence?.({ name: this.app.prefs?.user_name || "", ...(this.alike ? { alike: this.alike } : {}), ...(this.cursor ? { cur: this.cursor } : {}) }); }

  // Who's at the relay just now, and what each last said of their text and their cursor
  seen(people) {
    const was = new Set(this.here.map((h) => h.id)), now = new Set(people.map((p) => p.id));
    this.here = people;
    for (const id of was) if (!now.has(id) && !this.people.get(id)?.left) { this.gone.set(id, Date.now()); this.hook("lostSight", id); }
    for (const id of now) if (this.gone.delete(id)) this.hook("backAgain", id);
    for (const p of people) this.compare(p.data?.alike);
    drawCursors(this);
    this.hook("changed");
  }

  // Where your cursor is, for the other person: in the text as everyone has it (livepeople.js). Not said when they can
  // tell by what you type, nor while this window isn't the one in front
  tellCursor() {
    if (this.over || this.app.live !== this || this.hook("front") === false) return false;
    const { state } = this.app.view, mine = sendableSteps(state)?.steps || [], now = endsOf(state.selection), there = this.cursor && this.paths.place(this.cursor, this.live.me);
    if (there && this.paths.version - this.cursor[0] < RING / 2 && json(through(there, mine, 1)) === json(now)) return false;
    const next = [this.paths.version, placeBefore(now[0], mine), placeBefore(now[1], mine), now[2]];
    if (json(next) === json(this.cursor)) return false;
    this.cursor = next;
    this.setPresence();
    return true;
  }
  /** Where the others' cursors are in the text here: [{id, name, colour, a, h, kind}]. steps: yours, not sent yet. */
  places(steps) {
    const size = this.app.view.state.doc.content.size, out = [];
    for (const { id, data } of this.here) {
      const p = this.people.get(id), at = data?.cur;
      if (!p || p.left || id === this.live.me || !Array.isArray(at) || !at.slice(0, 3).every((x) => Number.isInteger(x) && x >= 0) || at[1] > size * 2 + 1e6 || at[2] > size * 2 + 1e6) continue;
      const there = this.paths.place(at, id);
      if (!there) continue;
      const [a, h, kind] = through(there, steps, -1);
      out.push({ id, name: p.name, colour: p.colour ?? 0, a, h, kind });
    }
    return out;
  }

  // 3. Whose the starter's duties are: whoever the last "keeper" note in the log names, so they're one person's at
  // each place in it, and both see the same one. Given away by whoever has them (leaving; or to whoever
  // started, when they're back); taken when their prose has gone from the relay for long enough that it knows so
  // itself, and has stopped using them (it learns from the log, before it's live again, that they've moved)
  // (v: the version the shared file is as they go, from someone leaving; null: it's behind)
  give(to, v) { return this.live.note("keeper", { to, ...(v === undefined ? {} : { v }) }); }
  takeDuties() { if (!this.taking) { this.taking = true; this.give(this.live.me).then((r) => { if (!r.accepted) this.taking = false; }); } }
  keptBy(to, { v, from = null } = {}) {
    const was = this.keeper;
    this.keeper = to;
    this.taking = false;
    if (was === to) return;
    this.moves = (this.moves || 0) + 1;   // (how often they've moved: what was asked of whoever had them may have been missed, though they're back where they were)
    this.app.buildMenus?.();
    this.app.refreshUI();
    // (whether the file has what everyone has, at this place in the log: not what came in between the last save and this)
    const file = v === undefined || v === null ? null : this.docAt(v), behind = v !== undefined && !(file && file.eq(this.agreed) && sameThreads(file, this.agreed));
    if (this.starter && this.file && behind) this.app.dirty = true;
    this.hook("keeper", this.starter, { left: v !== undefined, taken: from === to });
  }

  tick() {
    if (this.over || this.app.live !== this || this.live.status.state !== "live") return;
    const now = Date.now(), here = new Set(this.here.map((h) => h.id));
    if (this.starter || here.has(this.keeper)) this.keeperSeen = now;
    else if (now - this.keeperSeen > this.times.take && (!this.shut || this.closing)) this.takeDuties();
    // (or, from someone who came by a link and has no file to save, to anyone who has it)
    const files = this.others.filter((p) => p.here && p.file), began = files.find((p) => p.began) || (this.file ? null : files[0]);
    if (this.starter && !this.began && began && !this.busy && !this.going && !this.shut && this.gave !== began.sender) { this.gave = began.sender; this.give(began.sender); }
    if (this.starter && !here.size && !this.waiting && this.at()?.n - (this.snapAt ?? 0) >= FRESH) this.snapshot();
    this.sameSettings();
    if (now - (this.alikeAt ?? 0) > this.times.alike) { this.alikeAt = now; this.lookAlike(); }
  }

  // 4. Others' changes in, yours out. Held while a word's being composed (é, 漢: taken in the middle of it, the
  // letters go) and while a dialog or a menu is open, which has the place it was opened for in mind
  get held() {
    const { app } = this, { view } = app;
    if (view.composing || this.boxComposing) { this.composingSince ??= Date.now(); if (Date.now() - this.composingSince < COMPOSING) return "composing"; } else this.composingSince = null;
    return app.asking() ? "asking" : null;
  }

  // (in a comment's box too, whose card is drawn again as a comment comes. And the window in front again: where the
  // cursor went meanwhile is said)
  listen(on) {
    if (typeof window === "undefined" || !window.addEventListener || !!this.heard === on) return;
    if (on) this.heard = { compositionstart: (e) => { this.boxComposing = !this.app.view.dom.contains?.(e.target); }, compositionend: () => { this.boxComposing = false; this.soon(AGAIN); }, focus: () => this.pace.ask() };
    for (const [name, does] of Object.entries(this.heard)) window[on ? "addEventListener" : "removeEventListener"](name, does, true);
    if (!on) this.heard = null;
  }

  /** How many of the others' changes have waited for longer than a moment: for a dialog of yours, a menu, a letter being composed. */
  get heldBack() { const waiting = this.inbox.filter((x) => x.batch); return waiting.length && this.app.live === this && !this.paused && this.held && Date.now() - waiting[0].t > HELD ? waiting.length : 0; }
  tellHeld() { const n = this.heldBack; if (n !== this.toldHeld) { this.toldHeld = n; this.hook("changed"); } }

  soon(ms = 0) { if (this.timer || this.over) return; this.timer = setTimeout(() => { this.timer = null; this.go(); }, ms); }

  go() {
    if (this.over || this.app.live !== this) return;
    while (this.inbox.length) {
      if (this.inbox[0].batch && this.paused && !this.letIn) return;   // (leaving: this window has what it saved, and no more)
      if (this.inbox[0].batch && this.held) { this.tellHeld(); return this.soon(AGAIN); }
      const x = this.inbox.shift();
      try {
        if (x.batch) this.take(x.batch); else this.noted(x);
        if (this.over) return;
        this.remember(this.version, x.place);
      } catch (e) {
        // (a step this prose doesn't know, or that doesn't fit: the copies aren't one document any more)
        console.error("Writing together stopped:", e);
        return this.end("differs");
      }
    }
    this.tellHeld();
    this.placeCards();
    this.push();
    this.sameSettings();
    if (this.snapSoon && !this.waiting) this.snapshot();
  }

  // The comments on no words: their places as the log's changes, in their order, leave them; the same in every window.
  // (Each editor takes them along by itself between: anchors.js. With something of yours not sent yet that can differ)
  placeCards() {
    const { view } = this.app, own = detachedOf(view.state);
    if (sendableSteps(view.state) || (own.size === this.placed.size && [...own].every(([id, d]) => { const p = this.placed.get(id); return p && p.pos === d.pos && p.text === d.text && (p.was || null) === (d.was || null); }))) return;
    this.app.rawDispatch(view.state.tr.setMeta(anchorsKey, { placed: this.placed }).setMeta("addToHistory", false).setMeta("noDirty", true).setMeta(suggestChangesKey, { skip: true }));
    this.app.comments.render?.();
  }

  // The text as everyone has it at each version, for a little while: what a save is of
  remember(version, place = this.at()) {
    const last = this.ring[this.ring.length - 1];
    if (last?.version === version) Object.assign(last, { place, doc: this.agreed });
    else this.ring.push({ version, place, doc: this.agreed });
    if (this.ring.length > RING) this.ring.shift();
  }
  docAt(version) { return this.ring.find((x) => x.version === version)?.doc ?? null; }

  take({ steps, clientID }) {
    const { view } = this.app, { state } = view, got = steps.map(stepReceived), ids = steps.map(() => clientID);
    if (this.was && clientID === this.was.id) this.known(steps, ids);
    for (const step of got) {
      const { doc, failed } = step.apply(this.agreed);
      if (failed) throw new Error(failed);
      this.placed = detachedAfter(this.placed, step, this.agreed, doc);
      this.agreed = doc;
      this.paths.add(step.getMap(), clientID);
    }
    this.references0 = foldRefs(this.references0, got);
    const tr = receiveTransaction(state, got, ids, { mapSelectionBackward: true });
    // (a figure or a cell that was selected and is gone: the library looks for it, and throws)
    if (!(state.selection instanceof TextSelection)) try { void tr.selection; } catch { tr.setSelection(Selection.near(tr.doc.resolve(Math.min(tr.mapping.map(state.selection.from), tr.doc.content.size)))); }
    if (state.storedMarks) tr.setStoredMarks(state.storedMarks);   // (⌘B pressed, nothing typed yet)
    const kept = unplaced(state, tr);
    view.dispatch(tr);
    this.pace.ask();   // (only now: what's told is of one version, the text's and the changes' alike)
    for (const [pos, inline] of kept.reverse()) putBack(view, pos, inline);
    // (a table that their change and one of yours left a cell short: filled up by one of you, turns.js)
    if (this.starter && tr.docChanged) view.dispatch(view.state.tr.setMeta("addToHistory", false));
  }

  // Your own changes from before a crash that had reached the log after all: the first of those kept, taken as
  // sent; any after them went out later than the copy was kept, and come in like anyone's
  known(steps, ids) {
    const mine = sendableSteps(this.app.view.state)?.steps || [];
    let k = 0;
    while (k < steps.length && k < mine.length && json(stepToSend(mine[k])) === json(steps[k])) ids[k++] = this.live.me;
    if (k < steps.length && k < mine.length) this.was.unsure = true;
  }

  push() {
    if (this.sending || this.over || (this.shut && !this.letIn)) return;
    if (this.back || this.was?.unsure) return this.broughtBack();
    if (this.starter) this.tellSettings();
    const mine = sendableSteps(this.app.view.state);
    if (!mine || mine.version !== this.live.version) return;   // (others' first: they're on their way in)
    if (this.live.status.state !== "live") return;
    const all = mine.steps.map(stepToSend);
    // (as many as go in one message: a long time away, a large paste)
    let n = 0, size = 0;
    while (n < all.length && (!n || size + json(all[n]).length < (this.most || PART * 2))) size += json(all[n++]).length;
    this.sending = true;
    this.live.send(all.slice(0, n), mine.clientID, mine.version).then(({ accepted, reason }) => {
      this.sending = false;
      if (reason === "too-big") { if (n === 1) return this.end("too-big"); this.most = size / 2; }
      // (taken: it comes in like everyone's, and the rest goes then. Behind: others' are coming. Away: when it's back)
      if (!accepted && reason !== "stopped") this.soon(reason === "away" ? 500 : AGAIN);
      else if (accepted) this.soon();
    });
  }

  // 5. Back after a long time, or not sure what of yours had arrived: the document as everyone has it, then what you
  // wrote combined into it the way a co-author's save is: tracked changes under your name, and one Undo
  broughtBack() {
    const { app } = this, { view } = app;
    if (this.version !== this.live.version || this.inbox.length || this.live.status.state !== "live") return;
    if (this.held) return this.soon(AGAIN);
    const was = this.was?.unsure ? this.was : null, mine = sendableSteps(view.state)?.steps || [];
    const now = view.state.doc;
    this.back = false;
    this.was = null;
    if (!mine.length) { this.hook("settledIn"); return this.push(); }
    // (not sure: from the copy kept before the crash, against the text it was made on: what's in both is seen to be)
    const yours = was ? { base: was.base, baseThreads: was.threads, doc: was.doc, threads: was.mine } : { base: this.agreed, doc: view.state.doc, threads: threads(app.comments.data()) };
    // (changes to what isn't text, Document Info or a reference's details: they go in as they are. Nothing with a place in
    // the text, bold say: its place is another one now, and the combine sees to it)
    const rest = mine.filter((s) => s.getMap() === StepMap.empty && s.from === undefined && s.pos === undefined && !(s instanceof CommentStep) && !(s instanceof SharedStep));
    // (its comments too: they're on the document, not in its text)
    // (them first: that step puts the comments on the same words in order, and the text everyone has may have them in another)
    app.rawDispatch(becomes(view.state.tr.step(new CommentStep({ do: "open", state: threadsOf(this.agreed).toJSON() })), this.agreed).setMeta("collab$", { version: this.version, unconfirmed: [] }).setMeta(anchorsKey, { agreed: true }).setMeta("addToHistory", false).setMeta(suggestChangesKey, { skip: true }));
    app.references = foldRefs(this.references0, []);
    this.placeCards();
    // (⌘Z starts again from here: what it had to take back is in the one step now)
    const { state } = view, { plugins } = state;
    view.updateState(state.reconfigure({ plugins: plugins.filter((p) => p.key !== "history$") }).reconfigure({ plugins }));
    gentleHistory(view.state);
    // (written with Track Changes on all the while: it's tracked already, and goes in as it is)
    if (!was && this.track && !this.plain) this.putIn(mine, now); else this.bringIn({ baseThreads: threads(app.comments.data()), ...yours }, rest);
    this.plain = !this.track;
    this.hook("settledIn");
    this.push();
  }

  // The same changes over again, as one
  putIn(steps, doc) {
    const { app } = this, me = app.author(), had = idsBy(app.view.state.doc, me), ids = [...idsBy(doc, me)].filter((x) => !had.has(x)), { tr } = app.view.state, id = shareId();
    for (const s of steps) tr.step(s);
    app.rawDispatch(closeHistory(tr.step(new SharedStep(id)).setMeta(suggestChangesKey, { skip: true })));
    app.rawDispatch(closeHistory(app.view.state.tr));
    app.comments.render?.();
    this.hook("broughtIn", { id, n: ids.length, ids: ids.map((x) => [x, x + 1]) });
  }

  /** What you wrote (doc, threads) since a version both have (base, baseThreads), into the document here. Whether
   *  there was anything. */
  bringIn({ base, baseThreads, doc, threads: yours }, rest = []) {
    const { app } = this, me = app.author();
    const res = combineShared(base, app.view.state.doc, doc, { author: me, me, strict: true, firstId: newChangeId(), threads: { base: baseThreads, ours: threads(app.comments.data()), theirs: yours } });
    const none = !rest.length && !res.changes && !res.dropped.length && !res.comments.length && !(res.replies || []).length && app.view.state.doc.eq(res.doc);
    if (none) return false;
    const id = shareId(), mark = schema.marks.insertion.create({ id: res.ids[1], author: me, date: new Date().toISOString() });
    // (nobody can be asked in the middle of this, and what you wrote isn't to go: what has no place is a paragraph of its own)
    app.applyCombined(res, me, { step: new SharedStep(id), sent: (tr) => { if (res.dropped.length) putDropped(tr, doc, res.dropped, mark); for (const s of rest) if (!s.apply(tr.doc).failed) tr.step(s); } });
    this.hook("broughtIn", { id, n: res.changes + res.comments.length + (res.replies || []).length + (res.dropped.length ? 1 : 0), ids: [[res.ids[0], res.ids[1] + (res.dropped.length ? 1 : 0)]] });
    return true;
  }

  // 6. What isn't in the text. The starter's settings and Document Info go to everyone as they change
  // (but each person's own: livesettings.js has both lists)
  settings() {
    const { settings = {}, meta, name } = this.app;
    return { settings: sharedSettings(settings, this.journals), meta, name };
  }
  get journals() { return this.app.info?.journals; }
  tellSettings() {
    const now = json(this.settings());
    if (now === this.said) return;
    this.said = now;
    this.live.note("settings", JSON.parse(now));
  }
  // Settings changed here as the duties went, or just before prose stopped, and never said: whoever started has the
  // duties back soon, and says them then; anyone else has them as everyone has
  sameSettings() {
    if (this.over || this.starter || (this.began && this.file) || this.waiting || this.back || this.was?.unsure) return;
    if (json(this.settings()) !== this.said) this.settled(JSON.parse(this.said));
  }
  settled({ settings, meta, name }) {
    Object.assign(this.app, { meta, name });
    this.app.liveSettings(withMine(settings, this.app.settings, this.journals));
    this.said = json(this.settings());
  }

  // The references after a change to them (refsstep.js): those everyone has, then yours not sent yet on top
  references(tr) {
    if (tr.getMeta("collab$") === undefined) return foldRefs(this.app.references, tr.steps);
    return foldRefs(this.references0, sendableSteps(this.app.view.state)?.steps || []);
  }

  // The one Track Changes switch: whoever turns it turns it for both
  tracked(on) { if (isSuggestChangesEnabled(this.app.view.state) !== !!on) toggleSuggestChanges(this.app.view.state, (tr) => this.app.rawDispatch(tr)); }
  toggleTrack() {
    this.turned++;
    this.plain = true;   // (for what's written while the connection's gone: some of it isn't tracked)
    this.tracked(!isSuggestChangesEnabled(this.app.view.state));
    this.live.note("track", { on: isSuggestChangesEnabled(this.app.view.state) });
  }

  // 7. Whether the copies are alike: every so often each says what its text comes to at a version, and the other
  // looks at its own at that version
  lookAlike() {
    const { state } = this.app.view, last = this.ring[this.ring.length - 1];
    if (!last) return;
    if (!this.waiting && !(state.doc.eq(this.agreed) && sameThreads(state.doc, this.agreed))) { console.error("Writing together stopped: this window’s own text isn’t what everyone agreed on"); return void this.end("differs"); }
    if (this.alike?.[0] !== last.version) { this.alike = [last.version, sum(last.doc)]; this.setPresence(); }
  }
  compare(said) {
    if (!Array.isArray(said) || this.over || this.compared === said[0]) return;
    const doc = this.docAt(said[0]);
    if (!doc) return;
    this.compared = said[0];
    if (sum(doc) !== said[1]) { console.error(`Writing together stopped: two different texts at version ${said[0]}`); this.end("differs"); }
  }

  get version() { return getVersion(this.app.view.state); }
  get unsent() { return this.app.live === this ? sendableSteps(this.app.view.state)?.steps.length ?? 0 : 0; }
  get waiting() { return this.inbox.length > 0 || !!sendableSteps(this.app.view.state) || this.version !== this.live.version; }
  /** What the shared file is to have: the text as everyone has it, yours that isn't in the log yet left out. */
  shared() { return this.waiting ? { doc: this.agreed, version: this.version } : { doc: this.app.view.state.doc, version: this.version }; }
  /** Everything the relay has is in: true once it's so; false when it's over, or after `ms`. */
  async caughtUp(ms) {
    for (const end = Date.now() + ms; !this.over && Date.now() < end && (this.live.status.state !== "live" || this.inbox.length || this.version !== this.live.version);) await new Promise((r) => setTimeout(r, 20));
    return !this.over && !this.inbox.length && this.version === this.live.version;
  }
  /** Whoever's at the relay has said who they are: someone who came this moment is about to. */
  async met(ms = 2000) { for (const end = Date.now() + ms; !this.over && Date.now() < end && this.here.some((h) => h.id !== this.live.me && !this.people.has(h.id));) await new Promise((r) => setTimeout(r, 20)); }
  /** The same, through a connection that's gone for a moment. */
  async settle(ms) { for (const end = Date.now() + ms; !this.over && Date.now() < end; await new Promise((r) => setTimeout(r, 20))) if (await this.quiet(end - Date.now())) return true; return false; }
  /** Everything in, and yours sent: true once it's so, false after `ms`, or with no connection. */
  async quiet(ms) {
    for (const end = Date.now() + ms; !this.over; await new Promise((r) => setTimeout(r, 20))) {
      if (!this.waiting && !this.sending && !this.back) return true;
      if (Date.now() > end || this.live.status.state !== "live") return false;
      this.go();
    }
    return false;
  }
}

// (its comments as the steps to come make them, so two texts that are one are seen to be: threads.js)
const docFrom = (made) => { const d = schema.nodeFromJSON(made); return d.type.create({ ...d.attrs, comments: threadsOf(d) }, d.content, d.marks); };
const shareId = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const idsBy = (doc, who) => { const ids = new Set(); doc.descendants((n) => { for (const m of n.marks) if (m.attrs.author === who && m.attrs.id !== undefined) ids.add(m.attrs.id); return true; }); return ids; };

// A text's sum, 53 bits (cyrb53): two that differ have different ones, near enough always. Not a secret, nor a seal
function sum(doc) {
  const s = JSON.stringify(doc.toJSON());
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return 4294967296 * (2097151 & b) + (a >>> 0);
}

// What you wrote that isn't anywhere now: in a paragraph, a caption or a cell that someone else took out whole at
// that moment. [[where it was, the words]], places after their change
function unplaced(state, tr) {
  const mine = sendableSteps(state)?.steps || [], left = [];
  if (!tr.docChanged) return left;
  let wrote = [];
  // (not what gives way by itself: a word replaced by the thousand, an undo)
  for (const s of mine) {
    const map = s.getMap(), on = wrote.flatMap(([a, b]) => whatsLeft(a, b, map));
    if (!s.back) map.forEach((a, b, from, to) => { if (to > from) on.push([from, to]); });
    // (letters typed one after another are one stretch: an hour's writing is a few, not ten thousand)
    wrote = on.sort((a, b) => a[0] - b[0]).reduce((out, [a, b]) => { const p = out[out.length - 1]; if (p && p[1] >= a) p[1] = Math.max(p[1], b); else out.push([a, b]); return out; }, []);
  }
  for (const [from, to] of wrote) {
    state.doc.nodesBetween(from, to, (n, pos) => {
      if (!n.isTextblock) return true;
      const f = Math.max(from, pos + 1), t = Math.min(to, pos + 1 + n.content.size);
      const gone = (a, b) => {
        const words = n.content.cut(a - pos - 1, b - pos - 1), before = left[left.length - 1];
        if (before && before[2] === a) { before[1] = before[1].append(words); before[2] = b; } else left.push([tr.mapping.map(a), words, b]);
      };
      if (t <= f) return false;
      const there = whatsLeft(f, t, tr.mapping).reduce((sum, [a, b]) => sum + b - a, 0);
      if (!there) gone(f, t);
      // (some of the stretch: which letters)
      else if (there < t - f) for (let p = f; p < t; p++) if (!whatsLeft(p, p + 1, tr.mapping).length) gone(p, p + 1);
      return false;
    });
  }
  return left;
}
// Put back where it was: in the words there, or as a paragraph of its own; after the table where it was in a row
// or a column that's gone
function putBack(view, pos, inline) {
  const { state } = view, { tr, schema } = state, $at = state.doc.resolve(pos);
  if ($at.parent.inlineContent) tr.replace(pos, pos, new Slice(inline, 0, 0));
  else {
    let at = insertPoint(state.doc, pos, schema.nodes.paragraph);
    for (let d = $at.depth; d > 0 && at === null; d--) at = insertPoint(state.doc, $at.after(d), schema.nodes.paragraph);
    if (at !== null) tr.insert(at, schema.nodes.paragraph.create(null, inline));
  }
  if (tr.docChanged) view.dispatch(tr);
}
