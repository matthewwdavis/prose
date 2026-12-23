// A document others save too, in a shared folder or wherever its file is (sharing.js is told only its
// path): the parts in Python are prose/shared.py (the versions of the file) and prose/presence.py (the
// notes that say who has it open).
//   - Every few seconds, a look at the file: who else has it open, and whether someone saved it. A quiet
//     line in the status bar says so, with Bring In Now.
//   - A save that finds the file changed combines the two by itself and saves again: three ways, from the
//     version both started from; theirs comes in as tracked changes under their name (sharedmerge.js),
//     and a line says what came in, with Undo. When that can't be done whole, prose asks, as it does
//     with Settings ▸ Shared documents ▸ "Combine by itself…" off.
//   - Never over a file that isn't all there yet: a save waits for the rest of it, then asks.
// (Turns, not one text two people type in at once.)

import { TextSelection } from "prosemirror-state";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { undo, closeHistory } from "prosemirror-history";
import { call } from "./rpc.js";
import { esc, openDialog, message } from "./dialogs.js";
import { pandocToDoc } from "./pandoc.js";
import { INFO_KEYS } from "./authorblock.js";
import { describeRest, editedReferences, describeEdited, describeVersions } from "./combinerest.js";
import { describeLost, describeYours } from "./combineparts.js";
import { tookJournals } from "./journalsearch.js";
import { combineShared, relabel, SharedStep } from "./sharedmerge.js";
import { sharedRest, keptLine } from "./sharedrest.js";
import { UNDOABLE_SETTINGS, settingsChange } from "./docstyles.js";
import { openLine, savedLine, copyLine, combinedLine, timeOf, atTime, plural, tidy, UNKNOWN, NOBODY } from "./sharedtext.js";

const LOOK = 5000, HIDDEN = 6;   // (ms between looks; every so many of them with the window hidden)
const ROUNDS = 3;                // (combines one save makes before it asks: the file changing under it each time)
const ARRIVING = 8000;           // (ms a save waits for the rest of a file)
const LINE = 10 * 60000;         // (ms the line about a combine stays, if it isn't closed)
const AGAIN = 4;                 // (combines whose other side is kept at hand, to bring in again after an Undo)
const json = (v) => JSON.stringify(v ?? null);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

export class Sharing {
  constructor(app) {
    this.app = app;
    this.base = null;     // (the version of the file the document here holds: its token in shared.py)
    this.merges = new Map();
    this.reset();
  }

  start() {
    let n = 0;
    setInterval(() => { if (!document.hidden || ++n % HIDDEN === 0) this.look(); }, LOOK);
    window.addEventListener("focus", () => this.look());
    document.addEventListener("visibilitychange", () => { if (!document.hidden) this.look(); });
  }

  // 1. The document here
  reset() { this.merges.clear(); this.seen = null; this.merge = null; this.after = null; this.asking = false; this.closed = new Set(); this.waiting = ""; this.recovered = []; }

  opened(res, sameDoc) {
    if ("base" in res || !sameDoc) this.base = res.base || null;
    this.reset();
    this.recovered = Array.isArray(res.undone) ? res.undone : [];   // (taken back, and not saved since, before a crash)
    this.present();
    this.look();
    this.draw();
  }

  saved(res) {
    this.base = res.base || null;
    this.asking = false;
    this.seen = null;
    for (let m = this.merge; m && m.on; m = m.after) m.kept = true;
    for (const m of this.undone()) m.settled = true;
    this.recovered = [];
    this.after = null;
    this.present();
    this.draw();
    this.look();
  }

  // The note beside the file, as things are now (opened, saved, renamed, a switch or your name changed)
  present() {
    const { docId, path, settings } = this.app;
    return call("shared_present", docId, path || null, settings.id || null).catch(() => false);
  }

  // The name you gave whoever saves this document without one: a prose with no name in its Settings, or
  // another program. Kept on this computer
  nameFor(how) { const { prefs, settings } = this.app; return ((prefs.saverNames || {})[settings.id] || {})[how] || ""; }

  notesOff() { const { prefs, settings } = this.app; return !!settings.id && (prefs.openNotesOff || []).includes(settings.id); }

  // 2. A look at the file (never two at once: a slow folder is looked at as often as it answers)
  async look() {
    const app = this.app, { docId, path, fileStamp } = app, base = this.base;
    if (!docId || !path || this.looking || app.saveBusy || app.comparison) return null;
    this.looking = true;
    try {
      const got = await call("shared_look", docId, path, fileStamp, base, app.settings.id || null);
      if (docId !== app.docId || path !== app.path || fileStamp !== app.fileStamp || base !== this.base || app.saveBusy) return null;
      if (got.state === "same" && got.stamp && fileStamp) app.fileStamp = got.stamp;   // (only touched, by a service that sets its own times)
      this.seen = got;
      this.draw();
      return got;
    } catch { return null; } finally { this.looking = false; }
  }

  // 3. The line in the status bar (app.js updateStatus makes its place)
  model() {
    const app = this.app, me = app.prefs.user_name || "", s = this.seen || {};
    const out = { who: null, line: null };
    const others = s.others || [];
    if (others.length) {
      out.who = { text: openLine(others, me), desc: `${others.some((o) => o.maybe) ? "Their prose hasn’t said so for a while: it may have stopped, or be offline. " : ""}You can both write: whoever saves second gets the other’s changes, tracked. Click for more` };
    }
    const m = this.merge;
    if (this.waiting) out.line = { key: "wait", text: this.waiting, buttons: [] };
    else if (m && m.on) {
      out.line = { key: m.id, text: m.text, desc: m.details, good: true, buttons: [...(m.first ? [["Review", "Go to the first of these changes. Accept or Reject them as any others", () => this.review()]] : []),
        ...(m.how && m.by === UNKNOWN ? [["Name Them…", "The file doesn’t say who saved it. If you know, or would like to, give these changes a name", () => this.nameDialog(m)]] : []),
        ...(m.apart.length + m.more.length + m.settings.length || m.how ? [["Details…", "What came in besides the tracked changes, what couldn’t, and the settings that stay as you have them", () => this.details(m)]] : []),
        ["Undo", "Take the whole combine back, in one step: the document as you had it", () => this.undoMerge()]] };
    } else if (this.after) out.line = { key: `after${this.after.id}`, text: this.after.text, buttons: [] };
    else if (s.state === "changed" && !this.closed.has(s.stamp)) {
      out.line = { key: s.stamp, text: savedLine(s.by || this.nameFor(s.how), s.t, me), desc: app.prefs.combineAtSave === false || this.asking ? "Your next save asks what to do with them" : "They come in when you save, as tracked changes; or now",
        buttons: [["Bring In Now", "Combine them into your document now, as tracked changes under their name. Nothing is saved yet", () => this.bringIn()]] };
    } else {
      const c = (s.copies || []).find((x) => !this.closed.has(x.path + x.t));
      if (c) out.line = { key: c.path + c.t, text: copyLine(c, me), desc: `“${c.name}” is a version of this document the sync service set aside when two were saved at once. It stays where it is until you delete it`,
        buttons: [["Combine It In", "Bring its changes into this document, as tracked changes. The copy’s file is left as it is", () => this.bringIn(c)]] };
    }
    return out;
  }

  // Who, a chip in the status bar; the line, a strip of its own just above it, there only while there's
  // something to say (in the bar itself it was cut short by the bar's other parts)
  draw() {
    const slot = this.app.el.sharedHost;
    if (!slot) return;
    if (!this.strip) {
      this.strip = document.createElement("div");
      this.strip.id = "shared-strip";
      this.strip.setAttribute("aria-live", "polite");
      this.app.el.status.before(this.strip);
    }
    const { who, line } = this.model();
    const key = json([who, line && [line.key, line.text, line.desc, line.buttons.map((b) => b[0])]]);
    if (key === this.drawn) return;
    this.drawn = key;
    this.app.tips?.hide();
    slot.replaceChildren();
    this.strip.replaceChildren();
    const el = (tag, cls, text, tip, desc) => {
      const e = document.createElement(tag);
      e.className = cls;
      e.textContent = text;
      if (tip) { e.dataset.tipName = tip; e.dataset.tipDesc = desc || ""; }
      return e;
    };
    if (who) {
      const b = el("button", "shared-who", who.text, "Who Has It Open", `${who.text}. ${who.desc}`);
      b.onclick = () => this.whoDialog();
      slot.append(b);
    }
    if (line) {
      const box = el("span", `shared-line${line.good ? " good" : ""}`, "");
      box.append(el("span", "shared-text", line.text, line.desc ? line.text : null, line.desc));
      for (const [label, desc, run] of line.buttons) { const b = el("button", "shared-do", label, label, desc); b.onclick = run; box.append(b); }
      if (line.key !== "wait") {
        const x = el("button", "shared-close", "×", "Close", "Closes this line; nothing else changes");
        x.setAttribute("aria-label", "Close");
        x.onclick = () => this.close(line.key);
        box.append(x);
      }
      this.strip.append(box);
    }
  }

  close(key) {
    if (this.merge && this.merge.id === key) this.merge = null;
    else if (this.after && `after${this.after.id}` === key) this.after = null;
    else this.closed.add(key);
    this.draw();
  }

  // Who has it open, each with since when; and this document's own switch
  async whoDialog() {
    const app = this.app, me = app.prefs.user_name || "", others = (this.seen && this.seen.others) || [];
    const body = document.createElement("div");
    body.innerHTML = `${others.length ? `<ul class="shared-list">${others.map((o) => `<li>${esc(openLine([o], me))}</li>`).join("")}</ul>` : "<p>No one else has this document open.</p>"}
      <p>You can all write at once. When a co-author saves, a line here says so; when you save after them, their changes come into yours as tracked changes under their name.</p>
      ${others.some((o) => o.maybe) ? "<p class=\"note\">“May still have it open”: their prose hasn’t said so for ten minutes or more. It may have stopped without closing, or their computer be asleep or offline.</p>" : ""}
      ${app.settings.id ? this.docSwitch() : ""}`;
    const ok = await openDialog({ title: "Who has this document open", body, width: 500, buttons: app.settings.id && app.prefs.openNotes !== false ? [{ label: "Cancel", value: false }, { label: "OK", value: true, primary: true }] : [{ label: "OK", value: false, primary: true }] });
    if (ok) await this.keepSettings(body);
  }

  // 4. Settings ▸ Shared documents
  docSwitch() {
    const off = this.app.prefs.openNotes === false;
    return `<label class="check"><input type="checkbox" class="open-notes-doc" ${off || this.notesOff() ? "" : "checked"} ${off ? "disabled" : ""}> Show co-authors when I have “${esc(this.app.name)}” open${off ? " (off for every document, in Settings ▸ Shared documents)" : ""}</label>`;
  }

  settingsHTML() {
    const { prefs, settings, path } = this.app;
    return `<h3 class="shared-head">Shared documents</h3>
      <label class="check"><input type="checkbox" class="combine-save" ${prefs.combineAtSave === false ? "" : "checked"}> Combine by itself when a co-author also saved: your save brings their changes into yours, tracked under their name, with a line that says so and an Undo. Off: prose asks each time</label>
      <label class="check"><input type="checkbox" class="open-notes" ${prefs.openNotes === false ? "" : "checked"}> Show co-authors when I have a document open: while you have one open, prose keeps a small hidden file beside it with your name (above), since when, and prose’s version, which their status bar shows; it goes when you close the document. Files you save say who saved them. Off: prose writes neither</label>
      ${settings.id && path ? this.docSwitch() : ""}`;
  }

  // (body: Settings, or the dialog above with this document's switch alone)
  fromSettings(body) {
    const { prefs, settings } = this.app, on = (c) => { const e = body.querySelector(c); return e && !e.disabled ? e.checked : null; };
    const out = {}, combine = on(".combine-save"), all = on(".open-notes"), doc = on(".open-notes-doc");
    if (combine !== null) out.combineAtSave = combine;
    if (all !== null) out.openNotes = all;
    if (doc !== null && settings.id) {
      const off = new Set(prefs.openNotesOff || []);
      if (doc) off.delete(settings.id); else off.add(settings.id);
      out.openNotesOff = [...off];
    }
    return out;
  }

  async keepSettings(body) {
    this.app.prefs = await call("prefs_set", this.fromSettings(body));
    await this.settingsSaved();
  }

  settingsSaved() { this.draw(); return this.present(); }

  // 5. A save that found the file changed (res: save_document's): "again" once the two are combined (or
  // the file is whole), "force" to replace it, "copy" to save elsewhere, null to leave it
  async conflict(res, round) {
    if (res.state === "arriving") return this.whole();
    let why = "";
    if (this.app.prefs.combineAtSave !== false && !this.asking) {
      if (round < ROUNDS) {
        const got = await this.combine({ after: round ? this.merge : null });
        if (got.state === "ok") return "again";
        if (got.state === "arriving") return this.whole();
        if (got.state === "closed") return null;
        why = got.state;
      } else why = "again";
    }
    return this.ask(res, why);
  }

  // Before a save: a combine you took back after it was saved is still in the file, so whether your save
  // leaves its changes out is asked first. false: don't save
  async beforeSave() {
    const app = this.app, undone = this.undone(), all = [...undone, ...this.recovered];
    if (!all.length) return true;
    const again = !this.recovered.length && undone.every((m) => m.src);
    const names = [...new Set(all.map((m) => (m.by === UNKNOWN ? "" : m.by)))], one = names.length === 1 && names[0];
    const whose = one ? `${one}’s changes` : "the changes from elsewhere", last = all[all.length - 1];
    const choice = await openDialog({ title: "Leave the undone changes out of the file?", width: 540,
      body: `<p>You took ${esc(whose)} back out of your document${last.t ? ` (saved ${esc(dayTime(last.t))})` : ""}. The file still has them, from your last save. Saving now would leave them out of the file too.</p>
        <p class="note">${again ? "Bring Them In Again puts them back into your document as tracked changes, beside what you’ve written since, and saves. " : ""}Cancel saves nothing.${all.some((m) => m.inHistory) ? " The version they came with is in File ▸ History." : ""}</p>`,
      buttons: [{ label: "Cancel", value: null }, { label: "Leave Them Out", value: "leave", primary: !again }, ...(again ? [{ label: "Bring Them In Again", value: "again", primary: true }] : [])] });
    if (!choice) return false;
    if (choice === "again") {
      let after = null;
      for (const m of undone) {
        const { got, base, from, copy, copyBy } = m.src;
        after = this.bring(got, { base, from, copy, copyBy, after, again: true }).merge;
        m.settled = true;
      }
      this.merge = after;
      this.draw();
    } else for (const m of undone) m.settled = true;
    this.recovered = [];
    this.after = null;
    return true;
  }

  // (for a recovery copy: asked after a crash too)
  toAsk() { return [...this.undone().map((m) => ({ by: m.by, t: m.t, inHistory: m.inHistory })), ...this.recovered]; }

  undone() { return [...this.merges.values()].filter((m) => !m.on && m.kept && !m.settled); }

  async ask(res, why) {
    const app = this.app, by = res.by === app.prefs.user_name ? "" : res.by || this.nameFor(res.how);
    const what = by ? `<b>${esc(by)}</b> saved it ${esc(dayTime(res.changed))}.`
      : `Something else saved it ${esc(dayTime(res.changed))}: Dropbox, iCloud or Google Drive bringing a change from another computer, or the same file open in another window.`;
    const reasons = {
      again: "prose combined the two three times, and each time the file changed again before it could be saved. Your document has everything up to the last of them.",
      other: "The file at its place now is another document, not a version of this one, so there’s nothing to combine. Save a Copy keeps both.",
      nobase: "prose doesn’t have the version you both started from, so it can’t tell your changes from theirs by itself. Combine asks you which version it was.",
      partly: `prose can’t combine all of it by itself (${esc(this.lostText())}), so nothing has been changed. Combine brings in the rest; Compare shows every difference.`,
      failed: "prose couldn’t combine the two by itself, so nothing has been changed.",
    };
    const choice = await openDialog({ title: `“${app.name}” has changed since you opened it`,
      body: `<p>${what} Saving now would replace that version.</p>${reasons[why] ? `<p>${reasons[why]}</p>` : ""}
        <p class="note">Combine brings its changes into yours, as tracked changes; Compare shows what differs between the two; Save a Copy keeps both${why === "other" ? "" : "; Replace It keeps the other version in File ▸ History… first"}.</p>`,
      width: 560, buttons: [{ label: "Cancel", value: null }, { label: "Compare…", value: "compare" }, { label: "Save a Copy…", value: "copy", primary: why === "other" }, { label: "Replace It", value: "force" },
        ...(why === "other" ? [] : [{ label: "Combine", value: "combine", primary: true }])] });
    if (choice === "compare") { await app.compareWith(app.path); return null; }
    if (choice !== "combine") return choice;
    const got = await this.combine({ asked: true });
    if (got.state === "ok") return "again";
    if (got.state === "arriving") return this.whole();
    if (got.state !== "closed") await message("Couldn’t combine", got.state === "other" ? reasons.other : `${got.error || "The other version couldn’t be read."} Your document is as it was, and so is the file.`);
    return null;
  }

  // A file that isn't all there yet (a sync service still writing it, or not downloaded): waited for a
  // moment, then asked. Never written over
  async whole() {
    const app = this.app, docId = app.docId;
    this.waiting = `Waiting for the rest of “${app.name}” to arrive…`;
    this.draw();
    try {
      for (const end = Date.now() + ARRIVING; ;) {
        const got = await call("shared_look", docId, app.path, app.fileStamp, this.base, app.settings.id || null).catch(() => ({ state: "arriving" }));
        if (docId !== app.docId) return null;
        if (got.state !== "arriving") return "again";
        if (Date.now() > end) break;
        await pause(600);
      }
    } finally { this.waiting = ""; this.draw(); }
    const choice = await openDialog({ title: `“${app.name}” isn’t all there yet`,
      body: "<p>Its file has been changed from elsewhere, and only part of the new version has arrived on this computer, or another program is holding it. Saving over it could lose a co-author’s changes, so prose hasn’t.</p><p class=\"note\">Your changes are safe here. Check that Dropbox, iCloud, OneDrive or Google Drive is running and online, then try again; or save yours as a copy.</p>",
      width: 520, buttons: [{ label: "Cancel", value: null }, { label: "Save a Copy…", value: "copy" }, { label: "Try Again", value: "again", primary: true }] });
    return choice;
  }

  // 6. Bring In Now, and a conflicted copy's Combine It In
  async bringIn(copy = null) {
    if (this.busy) return null;
    const from = copy ? { copy: copy.path, copyBy: copy.by } : {};
    const got = await this.combine(from);
    if (got.state === "ok" || got.state === "closed") return got;
    if (got.state === "had") { this.app.flash("Everything in that copy is in this document already"); await this.look(); return got; }
    if (got.state === "arriving") { await message("Not all there yet", "That version is still arriving on this computer. prose looks again every few seconds: try once more in a moment."); return got; }
    if (got.state === "nobase" || got.state === "partly") {
      const why = got.state === "nobase" ? "prose doesn’t have the version you both started from. Combine asks you which it was." : `Not everything in it can be combined (${this.lostText()}): that part stays as you have it. Combine the rest?`;
      if (!(await openDialog({ title: "Combine", body: `<p>${esc(why)}</p>`, buttons: [{ label: "Cancel", value: false }, { label: "Combine", value: true, primary: true }] }))) return got;
      return this.combine({ ...from, asked: true });
    }
    await message("Couldn’t combine", got.state === "other" ? "The file at this document’s place is another document now, so there’s nothing to combine." : got.state === "gone" ? "The file isn’t there any more." : `${got.error || "It couldn’t be read."} Your document is as it was.`);
    return got;
  }

  lostText() {
    const lost = this.dropped || [], files = lost.filter((x) => x.startsWith("file:")).length, cites = lost.filter((x) => x.startsWith("cite:")).length;
    const words = lost.filter((x) => !/^(file|cite|math):/.test(x) && x !== "supplement");
    return [lost.includes("supplement") ? "the Supplementary Information was changed there too" : "", files ? plural(files, "figure") : "", cites ? plural(cites, "citation") : "",
      words.length ? `the words ${words.slice(0, 4).map((w) => `“${w}”`).join(", ")}${words.length > 4 ? "…" : ""}` : ""].filter(Boolean).join("; ") || "part of the text";
  }

  // 7. The combine itself: {state: "ok"}, or why not with nothing changed. asked: you said to, so what
  // can't be combined is left out, and the version both started from asked for. after: the combine this
  // same save made just before (the file changed again): one line and one Undo for them all
  async combine({ copy = null, copyBy = "", asked = false, after = null } = {}) {
    if (this.busy) await this.busy.catch(() => {});
    this.busy = this.combineNow({ copy, copyBy, asked, after });
    try { return await this.busy; } catch (e) {
      call("log_error", `combining a co-author's version: ${e.stack || e.message}`).catch(() => {});
      return { state: "failed", error: e.message };
    } finally { this.busy = null; }
  }

  async combineNow({ copy, copyBy, asked, after }) {
    const app = this.app, docId = app.docId;
    const got = await call("shared_read", docId, app.payload(app.view.state.doc), app.path, app.name, this.base, copy, asked);
    if (docId !== app.docId) return { state: "closed" };
    if (got.state !== "ok") return got;
    let base = got.base && pandocToDoc(got.base.pandoc), from = got.base;
    if (!base) {
      const chosen = await app.chooseSentVersion(got.by ? `${got.by}’s version` : app.name, true);
      if (!chosen || docId !== app.docId) return { state: "closed" };
      base = { doc: chosen.doc, meta: app.meta };
      from = { settings: app.settings, review: app.comments.data() };
    }
    for (let i = 0; app.view.composing && i < 60; i++) await pause(50);   // (an accent or a Chinese word half typed)
    if (docId !== app.docId) return { state: "closed" };
    if (got.journals) tookJournals(app, got.journals);
    const { merge, partly } = this.bring(got, { base, from, copy, copyBy, after, asked });
    if (partly) return { state: "partly" };
    await call("shared_combined", docId, got.token).catch(() => {});
    this.asking = false;
    this.after = null;
    this.merge = merge;
    this.seen = this.seen && { ...this.seen, ...(copy ? { copies: this.seen.copies.filter((c) => c.path !== copy) } : { state: "same" }) };
    this.draw();
    setTimeout(() => { if (this.merge === merge) { this.merge = null; this.draw(); } }, LINE);
    return { state: "ok", merge };
  }

  // A version read, combined into the document: {merge}, or {partly} with nothing changed. again: one you
  // took back after it was saved, brought in once more (the file you hold stays the one it is)
  bring(got, { base, from, copy, copyBy = "", after = null, asked = false, again = false }) {
    const app = this.app, theirs = pandocToDoc(got.theirs.pandoc);
    // (one that doesn't say who saved it, in the file or in a copy's name: whose new tracked changes it has, or a name you gave)
    const known = got.by || copyBy || this.marked(base.doc, theirs.doc), by = known || this.nameFor(got.how) || UNKNOWN;
    const threads = (r) => (r && r.comments) || {};
    const res = combineShared(base.doc, app.view.state.doc, theirs.doc, { author: by, said: by === UNKNOWN ? NOBODY : by, firstId: app.nextSuggestionId(), me: app.author(),
      threads: { base: threads(from.review), ours: threads(app.comments.data()), theirs: threads(got.theirs.review) } });
    if (by === UNKNOWN) for (const n of res.notes) n.text = tidy(n.text);
    this.dropped = res.dropped;
    this.said = res.said;
    if (res.dropped.length && !asked && !again) return { partly: true };
    const merge = this.put(res, { by, how: known ? null : got.how, got, copy, after, again, theirs, base: { meta: base.meta, settings: from.settings, references: from.references || [], threads: threads(from.review) } });
    merge.src = { got, base, from, copy, copyBy };
    for (const m of [...this.merges.values()].slice(0, -AGAIN)) m.src = null;
    return { merge };
  }

  // Who has tracked changes in it that weren't there before, when that's one person
  marked(base, theirs) {
    const marks = (doc) => { const s = new Set(); doc.descendants((n) => { for (const m of n.marks) if (m.attrs.author && m.attrs.author !== UNKNOWN) s.add(`${m.attrs.id}|${m.attrs.author}`); return true; }); return s; };
    const had = marks(base), fresh = new Set([...marks(theirs)].filter((x) => !had.has(x)).map((x) => x.slice(x.indexOf("|") + 1)).filter((x) => x !== this.app.author()));
    return fresh.size === 1 ? [...fresh][0] : "";
  }

  // The combined document in place: one undo step, whatever it takes
  put(res, { by, how, got, copy, after, again, theirs, base }) {
    const app = this.app, who = by === UNKNOWN ? NOBODY : by, id = `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const m = { id, on: true, by, how, t: got.t, token: got.token, kept: again, inHistory: got.kept === true, before: this.parts() };
    this.merges.set(id, m);
    this.group = null;
    try {
      app.applyCombined(res, by, { step: new SharedStep(id), sent: (tr) => { this.group = tr; } });
      for (const [k, v] of Object.entries(res.resolved)) if (app.comments.threads[k]) app.comments.threads[k] = { ...app.comments.threads[k], resolved: v };
      const oursThreads = structuredClone(app.comments.threads);
      const mine = { meta: app.meta, settings: app.settings, references: app.references };
      // (its settings stay as you have them; one said before, no different since, isn't said again)
      const told = [...this.merges.values()].filter((x) => x !== m && x.on).flatMap((x) => x.settings || []);
      const { rest, kept } = sharedRest({ told, base: { meta: base.meta, settings: like(base.settings, app.settings) }, ours: mine,
        theirs: { meta: theirs.meta, settings: like(got.theirs.settings, app.settings), references: got.theirs.references } });
      app.applyCombinedRest(rest);
      const versions = app.addVersionsUsed(got.theirs.settings && got.theirs.settings.versions);
      if ((got.theirs.references || []).length) app.refreshBibliography(true);
      m.settings = kept.filter((x) => x.key !== "versions" || json((x.theirs.versions || {}).list) !== json((app.settings.versions || {}).list));
      app.archive.saidRenamed(got.renamed, by === UNKNOWN ? "the other version" : `${by}’s version`);
      // (what couldn't come in, and what came in without tracking: the line counts the first, Details… says both)
      m.apart = [...res.said, describeLost(res.lost, who)].filter(Boolean).map(tidy);
      m.more = [...describeRest(rest, who).map((x) => x.replace("this draft", "yours")), describeVersions(versions),
        describeEdited(editedReferences(base.references, mine.references, got.theirs.allReferences || []), who),
        ...describeYours(res.yours, oursThreads, base.threads, who), ...res.notes.map((n) => n.text)].filter(Boolean).map(tidy);
    } finally {
      this.group = null;
      app.view.dispatch(closeHistory(app.view.state.tr));   // (what's typed next is a step of its own)
    }
    if (!copy && !again) { this.base = got.token; app.fileStamp = got.stamp; }
    app.markDirty();
    app.comments.render?.();
    m.now = this.parts();
    m.after = after && after.on ? after : null;
    m.sum = { changes: res.changes, comments: res.comments.length + res.replies.length, notes: res.notes.length, apart: m.apart.length, settings: m.settings.length };
    if (m.after) for (const k of Object.keys(m.sum)) m.sum[k] += m.after.sum[k];
    this.sayText(m);
    if (m.after) for (const k of ["apart", "more", "settings"]) m[k] = [...m.after[k], ...m[k]];
    m.details = [...m.apart, ...m.more][0] || (m.inHistory ? "Both versions are in File ▸ History, as they were before." : "");
    m.first = m.sum.changes > 0;
    m.ids = [res.next - res.changes, res.next];
    m.firstId = m.after && m.after.first ? m.after.firstId : m.ids[0];
    m.doc = app.view.state.doc;
    return m;
  }

  sayText(m) { m.text = combinedLine({ who: m.by === UNKNOWN ? "" : m.by, t: m.t, ...m.sum }); }

  // What a combine changes that isn't in the text
  parts() {
    const app = this.app;
    return { settings: { ...app.settings }, meta: { ...app.meta }, threads: { ...app.comments.threads }, base: this.base, stamp: app.fileStamp };
  }

  // (every change made while a combine is going in place joins its undo step: app.js baseDispatch)
  join(tr) {
    if (!this.group || tr === this.group || tr.getMeta("addToHistory") === false) return;
    tr.setMeta("appendedTransaction", this.group);
    tr.setMeta("closeHistory$", false);
  }

  // Undone or redone: what isn't in the text goes with it, unless it's been changed since
  follow(tr) {
    for (const step of tr.steps) {
      if (!(step instanceof SharedStep)) continue;
      const m = this.merges.get(step.id), app = this.app;
      if (!m || !m.now || m.on === step.on) continue;
      m.on = step.on;
      m.settled = false;
      const [from, to] = step.on ? [m.before, m.now] : [m.now, m.before];
      for (const part of ["settings", "meta", "threads"]) {
        const live = part === "threads" ? app.comments.threads : app[part];
        for (const k of new Set([...Object.keys(from[part]), ...Object.keys(to[part])])) {
          if (part === "meta" && INFO_KEYS.includes(k)) continue;   // (Document Info is in the text's own history)
          if (json(from[part][k]) === json(to[part][k]) || json(live[k]) !== json(from[part][k])) continue;
          if (to[part][k] === undefined) { if (part !== "threads") delete live[k]; } else live[k] = to[part][k];
        }
      }
      if (!m.kept && this.base === from.base) {   // (never saved: the document holds the version of before again)
        this.base = to.base;
        app.fileStamp = to.stamp;
        call("shared_combined", app.docId, m.token, !step.on).catch(() => {});
      }
      this.asking = !step.on && !m.kept;   // (you took it back: the next save asks)
      this.after = step.on ? null : { id: m.id, text: `${m.by === UNKNOWN ? "The other version’s" : `${m.by}’s`} changes are out of your document again. Your next save asks ${
        m.kept ? "first whether to leave them out of the file too" : "what to do with them"}` };
      this.merge = step.on ? m : this.merge === m ? null : this.merge;
      queueMicrotask(() => { for (const x of m.settings) if (x.used) this.useSetting(x, step.on); app.applyGeometry(); app.refreshUI(); app.comments.render?.(); this.draw(); this.look(); });
    }
  }

  async undoMerge() {
    const app = this.app, m = this.merge;
    if (!m || !m.on) return false;
    if (app.view.state.doc.textContent !== m.doc.textContent) {
      const ok = await openDialog({ title: "Undo the combine", body: `<p>You’ve changed the document since. Undo takes those changes back too, down to the document as you had it before ${esc(m.by)}’s came in. Redo brings them back.</p><p class="note">To keep what you’ve written since, reject ${esc(m.by)}’s changes instead: Review ▸ Reviewers.</p>`,
        buttons: [{ label: "Cancel", value: false }, { label: "Undo", value: true, primary: true }] });
      if (!ok || this.merge !== m) return false;
    }
    let first = m;
    while (first.after) first = first.after;
    for (let i = 0; first.on && i < 1000 && undo(app.view.state, app.view.dispatch); i++);
    if (first.on) await message("Too far back to undo", first.inHistory ? "The document as it was before the combine is in File ▸ History." : "Reject the changes instead (Review ▸ Reject).");
    return !first.on;
  }

  // Details…: what couldn't come in, what came in without tracking, and the settings that stay as yours
  details(m) {
    const app = this.app, unknown = m.by === UNKNOWN;
    const list = (title, xs) => (xs.length ? `<p><b>${title}</b></p><ul class="shared-list">${xs.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "");
    const body = document.createElement("div");
    body.innerHTML = `${list("Not brought in", m.apart)}${list("Also", m.more)}
      ${m.settings.length ? `<p><b>Settings kept as yours</b></p><ul class="shared-list shared-settings"></ul>` : ""}
      ${m.how ? `<p class="shared-name">${unknown ? `The file doesn’t say who saved it, so these changes are tracked as “${UNKNOWN}”.` : `The file doesn’t say who saved it: “${esc(m.by)}” is the name you gave.`} <button type="button">${unknown ? "Name Them…" : "Change Name…"}</button></p>` : ""}
      ${m.inHistory ? `<p class="note">${esc(unknown ? "The other version" : `${m.by}’s version`)} and yours, as they were before, are both in File ▸ History.</p>` : ""}`;
    const at = body.querySelector(".shared-settings");
    for (const item of at ? m.settings : []) {
      const li = document.createElement("li"), b = document.createElement("button"), can = this.canUse(item);
      const show = () => { b.textContent = item.used ? "Use Mine" : "Use Theirs"; };
      li.append(`${keptLine(item, unknown ? "the other" : `${m.by}’s`, (k, of) => (app.info.journals[k] || {}).name || (of && of.journalName) || k)}${can ? "" : " (that journal isn’t on this computer)"} `);
      b.type = "button";
      b.onclick = () => { this.useSetting(item, !item.used); item.used = !item.used; show(); };
      show();
      if (can) li.append(b);
      at.append(li);
    }
    const done = openDialog({ title: `Combined with ${unknown ? "changes saved elsewhere" : `${m.by}’s changes`}`, width: 580, body });
    const name = body.querySelector(".shared-name button");
    if (name) name.onclick = () => this.nameDialog(m);
    return done;
  }

  // A setting of theirs used here, or yours again
  canUse(item) { return item.key !== "journal" || !!this.app.info.journals[item.theirs.journal]; }

  useSetting(item, theirs) {
    const app = this.app, to = theirs ? item.theirs : item.mine, keys = Object.keys(to);
    if (item.key === "journal") { app.setJournal(to.journal, { view: true }); app.markDirty(); return; }
    if (keys.every((k) => UNDOABLE_SETTINGS.includes(k))) {
      const tr = settingsChange(app.view.state, app.settings, to);
      if (tr) app.view.dispatch(tr);
      return;
    }
    app.applyCombinedRest({ meta: {}, references: [], settings: to });
    if (keys.includes("versions")) app.addVersionsUsed(item.mine.versions);   // (none the text is in goes missing)
    app.settingsTaken();
    app.markDirty();
  }

  // The name of someone whose saves don't say it (yours to give, and never asked for): on this session's
  // tracked changes from them, and on their next ones in this document. Empty: none again
  async nameDialog(m) {
    const app = this.app, uid = app.settings.id;
    const got = await openDialog({ title: "Who made these changes?", width: 480,
      body: `<p>${m.how === "prose" ? "They were saved by a prose with no name in its Settings." : "Another program changed the file, or a prose too old to say who saved it."} They’re tracked as “${esc(m.by)}”.</p>
        <label class="field">Name<input type="text" maxlength="80" value="${m.by === UNKNOWN ? "" : esc(m.by)}" placeholder="${UNKNOWN}"></label>
        <p class="note">prose keeps it on this computer and uses it for the next changes to this document saved the same way, without a name. Leave it empty for “${UNKNOWN}”.</p>`,
      buttons: [{ label: "Cancel", value: null }, { label: "OK", value: (d) => ({ name: d.querySelector("input").value.trim() }), primary: true }] });
    if (!got || uid !== app.settings.id) return;
    const name = got.name || UNKNOWN;
    if (uid) {
      const all = { ...((await call("prefs_get")).saverNames || {}) }, here = { ...(all[uid] || {}) };
      if (got.name) here[m.how] = name; else delete here[m.how];
      if (Object.keys(here).length) all[uid] = here; else delete all[uid];
      app.prefs = await call("prefs_set", { saverNames: all });
    }
    const same = [...this.merges.values()].filter((x) => x.how === m.how && x.by !== name), tr = closeHistory(app.view.state.tr);
    for (const x of same) relabel(tr, x.by, name, (k) => Number(k.attrs.id) >= x.ids[0] && Number(k.attrs.id) < x.ids[1]);
    if (tr.docChanged) { tr.setMeta(suggestChangesKey, { skip: true }); app.view.dispatch(tr); app.markDirty(); app.view.dispatch(closeHistory(app.view.state.tr)); }
    for (const x of same) { x.by = name; this.sayText(x); }
    document.querySelector(".shared-name")?.closest("dialog")?.dispatchEvent(new Event("cancel"));
    this.draw();
  }

  review() {
    const app = this.app, m = this.merge;
    let at = null;
    app.view.state.doc.descendants((n, pos) => {
      if (at === null && n.marks.some((x) => (x.type.name === "insertion" || x.type.name === "deletion") && x.attrs.author === m.by && Number(x.attrs.id) >= m.firstId)) at = pos;
      return at === null;
    });
    if (at === null) { app.run("nextChange"); return; }
    app.view.dispatch(app.view.state.tr.setSelection(TextSelection.near(app.view.state.doc.resolve(Math.min(at + 1, app.view.state.doc.content.size)))).scrollIntoView());
    app.view.focus();
  }
}

// Settings as they'd be in the editor: what a file leaves out and the editor has as nothing are the same;
// and which Layout version shows is yours, not the document's
function like(theirs, ours) {
  const out = { ...(theirs || {}) };
  const nothing = (v) => v === null || v === undefined || v === false || (typeof v === "object" && !Object.keys(v).length);
  for (const k of new Set([...Object.keys(ours), ...Object.keys(out)])) if (nothing(out[k]) && nothing(ours[k])) out[k] = ours[k];
  if (out.versions && ours.versions) out.versions = { ...out.versions, shown: ours.versions.shown, all: ours.versions.all };
  return out;
}

const dayTime = (t) => { const s = timeOf(t); return s.includes(" at ") ? s : `today ${atTime(t)}`; };
