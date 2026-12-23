// What a co-author's save has besides the text (sharing.js), three ways, as combinerest.js sorts it out:
//   - what's written about the paper comes in where only they changed it, and Details… lists it: Document
//     Info (all of the document's metadata: authors, affiliations, keywords, titles, statements, a thesis's
//     front matter) and the lists of words kept in its settings (WORDS);
//   - how the document is set (its journal, styles, font, Layout versions, limits, switches, linked files)
//     stays as you have it: Details… lists each, what it is there and here, with Use Theirs
//     (settingchoice.js), and so is a list of words you both changed;
//   - what prose notes for itself (QUIET) comes in unsaid: nothing on the page changes with it.
// Review ▸ Combine and History's Combine list the settings the same way, and as nothing there comes in by
// itself but Document Info, the lists of words too (offer). (Browser-free: tests/sharedrest.test.mjs.)

import { combineRest, named } from "./combinerest.js";
import { STYLE_NAMES, fontWords } from "./docstyles.js";

export const WORDS = ["abbreviations", "terms", "reviewers", "exchanges"];
export const QUIET = ["googleDoc", "googleDocs", "linkedRel", "blocksPlaced", "mainCites", "mainItems", "role", "main", "houseKeep", "grammarIgnored", "lineCopy", "forJournal"];
// Settings that belong to another: chosen with it, and not listed for themselves
const ALONG = { journal: ["journalName", "journalVersion", "journalWanted"], look: ["docTheme"] };
const json = (v) => JSON.stringify(v ?? null);

// {rest (combineRest's, to go in), kept: [{key, both (you changed it too), theirs, mine: {setting: value}}]}.
// told: [item], those said before: one that's no different since isn't said again at every save.
// offer: the lists of words stay as yours too, and are listed
export function sharedRest({ base, ours, theirs, told = [], offer = false }) {
  const rest = combineRest({ base, ours, theirs }), kept = [];
  const news = [...rest.taken.settings, ...rest.clashes.settings];
  const mine = (k) => !QUIET.includes(k) && (offer || !WORDS.includes(k) || rest.clashes.settings.includes(k));
  const joined = rest.settings.versions;   // (Layout versions added on both sides: all of them)
  for (const key of news.filter(mine)) {
    const of = Object.keys(ALONG).find((k) => ALONG[k].includes(key));
    if (of && (news.includes(of) || of === "journal")) continue;
    const keys = [key, ...(ALONG[key] || [])];
    const item = { key, both: rest.clashes.settings.includes(key),
      theirs: Object.fromEntries(keys.map((k) => [k, k === "versions" && joined ? joined : theirs.settings[k]])), mine: Object.fromEntries(keys.map((k) => [k, ours.settings[k]])) };
    if (!told.some((x) => x.key === key && json(x.theirs[key]) === json(item.theirs[key]))) kept.push(item);
  }
  const words = (list) => list.filter((k) => WORDS.includes(k) && !mine(k));
  const settings = Object.fromEntries(Object.entries(rest.settings).filter(([k]) => !mine(k)));
  return { rest: { ...rest, settings, taken: { ...rest.taken, settings: words(rest.taken.settings) }, clashes: { ...rest.clashes, settings: words(rest.clashes.settings) } }, kept };
}

// What a list of theirs and yours has differently, by name: "ROS, ABA"
const NAMED = { abbreviations: (x) => x.short, terms: (x) => x.name, versions: (x) => x.name, exchanges: (x) => x.from };
function apart(key, there, here) {
  const list = (v) => (key === "versions" ? (v && v.list) || [] : Array.isArray(v) ? v : []), a = list(there), b = list(here), name = NAMED[key];
  const only = (x, y) => x.filter((v) => !y.some((w) => json(w) === json(v))).map(name);
  return [...new Set([...only(a, b), ...only(b, a)])].filter(Boolean).join(", ");
}

// "The journal: Cell in Dana’s version, Nature here". journalName: (key) => its name; there: where theirs
// is, when it isn't who's version
export function keptLine(item, who, journalName = (k) => k, place = `${who} version`) {
  const { key } = item, there = item.theirs[key], here = item.mine[key];
  const say = (v, of) => {
    if (key === "journal") return journalName(v, of);
    if (key === "font") return v && (v.font || v.size) ? fontWords(v) : "the journal’s";
    if (typeof v === "boolean" || typeof there === "boolean" || typeof here === "boolean") return v === true ? "on" : v === false ? "off" : "as the journal has it";
    return null;
  };
  const name = named(key).replace(/^./, (c) => c.toUpperCase()).replace(/'/g, "’"), both = item.both ? " (you both changed it)" : "";
  if (key === "styles") {
    const changed = [...new Set([...Object.keys(there || {}), ...Object.keys(here || {})])].filter((k) => json((there || {})[k]) !== json((here || {})[k]));
    return `${name}: ${changed.map((k) => STYLE_NAMES[k] || k).join(", ") || "as the journal has them"}${both}`;
  }
  if (NAMED[key]) { const which = apart(key, there, here); return `${name}${which ? `: ${which}` : ""}${both}`; }
  const a = say(there, item.theirs), b = say(here, item.mine);
  return a === null ? `${name}${both}` : `${name}: ${a} in ${place}, ${b} here${both}`;
}

// Settings as they'd be in the editor: what a file leaves out and the editor has as nothing are the same;
// and which Layout version shows is yours, not the document's
export function like(theirs, ours) {
  const out = { ...(theirs || {}) };
  const nothing = (v) => v === null || v === undefined || v === false || (typeof v === "object" && !Object.keys(v).length);
  for (const k of new Set([...Object.keys(ours), ...Object.keys(out)])) if (nothing(out[k]) && nothing(ours[k])) out[k] = ours[k];
  // (their file with one version shown is in that one's journal: the document's own is kept beside it)
  if (out.versions && out.versions.shown && out.versions.all) { out.journal = out.versions.all; for (const k of ["journalName", "journalVersion"]) delete out[k]; }
  if (out.versions && ours.versions) out.versions = { ...out.versions, shown: ours.versions.shown, all: ours.versions.all };
  return out;
}
