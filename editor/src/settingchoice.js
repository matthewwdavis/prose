// The settings that stay as yours when a co-author's changes are combined, one by one: "The journal: Cell
// in Dana's version, Nature here", with Use Theirs, and Back to Mine once it's taken. The same list in
// Review ▸ Combine's report, File ▸ History…'s and a shared document's Details… (sharing.js); which
// settings are listed: sharedrest.js.
//
// Each choice is a step of its own in the editor's history (ChoiceStep), so ⌘Z takes it back. The step
// carries the settings before and after and leaves the text as it is; app.js's baseDispatch hands each
// transaction to follow, which puts them in place, but not over a setting changed since in another way
// (Layout ▸ Journal isn't in the history). Fonts and styles go as Layout ▸ Theme's do (docstyles.js).
// (Browser-free but for the list: tests/settingchoice.test.mjs.)

import { Step, StepResult, StepMap } from "prosemirror-transform";
import { closeHistory } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { UNDOABLE_SETTINGS } from "./docstyles.js";
import { keptLine } from "./sharedrest.js";
import { versionsFor } from "./combinerest.js";
import { namesUsed } from "./versionmarks.js";

const copy = (v) => (v === undefined ? undefined : structuredClone(v));
const nothing = (v) => v === null || v === undefined || v === false || (typeof v === "object" && !Object.keys(v).length);
const same = (a, b) => (nothing(a) && nothing(b)) || JSON.stringify(a) === JSON.stringify(b);

export class ChoiceStep extends Step {
  // (key: the setting; before/after: its value and those that go with it, {setting: value})
  constructor(key, before, after) { super(); this.key = key; this.before = copy(before); this.after = copy(after); }
  apply(doc) { return StepResult.ok(doc); }
  getMap() { return StepMap.empty; }
  invert() { return new ChoiceStep(this.key, this.after, this.before); }
  map() { return this; }
  toJSON() { return { stepType: "proseChoice", key: this.key, before: this.before, after: this.after }; }
  static fromJSON(_, j) { return new ChoiceStep(j.key, j.before, j.after); }
}
Step.jsonID("proseChoice", ChoiceStep);

// 1. How a setting is now, as an item has it. With a Layout version shown, the pages are in that one's
// journal: the document's own is kept beside it (versions.all)
const shown = (app) => (app.settings.versions && app.settings.versions.shown ? app.settings.versions : null);
function live(app, item) {
  const now = Object.fromEntries(Object.keys(item.mine).map((k) => [k, copy(app.settings[k])]));
  if (item.key === "journal" && shown(app)) return { journal: shown(app).all || app.settings.journal };
  return now;
}
// (the same choice: a journal by its key, versions by their names and journals and not by which one shows)
const says = (key, v) => (key === "versions" ? ((v && v.versions) || {}).list : v && v[key]);
const alike = (key, a, b) => (UNDOABLE_SETTINGS.includes(key) ? Object.keys(a).every((k) => same(a[k], b[k])) : same(says(key, a), says(key, b)));
export const usesTheirs = (app, item) => alike(item.key, live(app, item), item.taken || item.theirs);

// 2. Whether theirs can be used: a journal that's on this computer; not a file or a folder on theirs (away)
const LINKS = ["valuesFile", "letter", "archiveFolder", "response", "manuscript", "package"];
export function whyNot(app, item, { away = false } = {}) {
  if (item.key === "journal" && !app.info.journals[item.theirs.journal]) return "that journal isn’t on this computer";
  return away && LINKS.includes(item.key) ? "on their computer" : "";
}

// 3. A setting of theirs used here, or yours again. items: all those offered together (one taken from
// another co-author isn't yours)
export function chooseSetting(app, item, theirs, items = []) {
  const now = live(app, item);
  if (theirs) {
    // (yours is what's here now, where you've changed it since they were combined)
    if (!items.some((x) => x !== item && x.key === item.key && alike(item.key, now, x.taken || x.theirs))) item.mine = { ...item.mine, ...now };
    item.taken = toTake(app, item);
  }
  const to = theirs ? item.taken : item.mine;
  if (alike(item.key, now, to)) return;
  const step = UNDOABLE_SETTINGS.includes(item.key) ? null : new ChoiceStep(item.key, now, to);
  if (!step) { app.dispatchSettings(to); return; }
  app.rawDispatch(closeHistory(app.view.state.tr).step(step).setMeta(suggestChangesKey, { skip: true }));
}
// (a journal as this computer has it: its name and version are said with it)
function journalHere(app, key) {
  const j = app.info.journals[key] || {};
  return { journal: key, journalName: j.user || j.library ? j.name : undefined, journalVersion: j.library_version || undefined, journalWanted: undefined };
}
function toTake(app, item) {
  if (item.key === "journal") return journalHere(app, item.theirs.journal);
  if (item.key === "versions") {   // (none that the text is in goes missing)
    const got = versionsFor(namesUsed(app.view.state.doc), item.theirs.versions, item.mine.versions);
    return { versions: got ? got.versions : item.theirs.versions };
  }
  return item.theirs;
}

// 4. A transaction's choices put in place, made, undone or done again (app.js baseDispatch)
export function follow(app, tr) {
  for (const step of tr.steps) if (step instanceof ChoiceStep && alike(step.key, live(app, { key: step.key, mine: step.before }), step.before)) put(app, step.key, step.after);
}
function set(app, to) { for (const [k, v] of Object.entries(to)) { if (v === undefined) delete app.settings[k]; else app.settings[k] = copy(v); } }
function put(app, key, to) {
  const vs = shown(app);
  app.markDirty();
  if (key === "journal" && vs) { vs.all = to.journal; return; }   // (the pages stay in the version's own)
  if (key === "versions") {
    const was = app.settings.versions || {}, next = says(key, to)?.length ? to.versions : null, stays = next && next.list.some((v) => v.name === was.shown);
    if (was.shown && !stays && app.info.journals[was.all]) app.settings.journal = was.all;   // (the one shown has gone: all of the text, in the document's journal)
    app.settings.versions = next && { ...copy(next), shown: stays ? was.shown : null, all: was.all || null };
  } else set(app, key === "journal" && !("journalName" in to) ? journalHere(app, to.journal) : to);
  queueMicrotask(() => app.settingChosen(key));   // (the pages, numbers and marks after the change that's going in)
}

// 5. The list: a line for each, with its button. whose: "Dana’s"; there: where theirs is ("Dana’s version")
export function settingsList(app, items, { whose = "", there = undefined, away = false, all = items } = {}) {
  const ul = document.createElement("ul"), names = (k, of) => (app.info.journals[k] || {}).name || (of && of.journalName) || k;
  ul.className = "shared-list shared-settings";
  for (const item of items) {
    const li = document.createElement("li"), why = whyNot(app, item, { away });
    li.append(`${keptLine(item, whose, names, there)}${why ? ` (${why})` : ""} `);
    if (!why) {
      const b = document.createElement("button");
      b.type = "button";
      b.showChoice = () => { b.textContent = usesTheirs(app, item) ? "Back to Mine" : "Use Theirs"; };
      b.onclick = () => {
        chooseSetting(app, item, !usesTheirs(app, item), all);
        // (all in the dialog: two co-authors' journals are one setting)
        for (const x of (ul.closest("dialog") || ul).querySelectorAll(".shared-settings button")) x.showChoice?.();
      };
      b.showChoice();
      li.append(b);
    }
    ul.append(li);
  }
  return ul;
}
