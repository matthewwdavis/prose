// What a co-author's save has besides the text (sharing.js), three ways, as combinerest.js sorts it out:
//   - what's written about the paper comes in where only they changed it, and Details… lists it: Document
//     Info (all of the document's metadata: authors, affiliations, keywords, titles, statements, a thesis's
//     front matter) and the lists of words kept in its settings (WORDS);
//   - how the document is set (its journal, styles, font, Layout versions, limits, switches, linked files)
//     stays as you have it: Details… lists each, what it is there and here, with Use Theirs;
//   - what prose notes for itself (QUIET) comes in unsaid: nothing on the page changes with it.
// (Browser-free: tests/sharedrest.test.mjs.)

import { combineRest, named } from "./combinerest.js";
import { STYLE_NAMES, fontWords } from "./docstyles.js";

export const WORDS = ["abbreviations", "terms", "reviewers", "exchanges"];
export const QUIET = ["googleDoc", "googleDocs", "linkedRel", "blocksPlaced", "mainCites", "mainItems", "role", "main", "houseKeep", "grammarIgnored", "lineCopy", "forJournal"];
// Settings that belong to another: chosen with it, and not listed for themselves
const ALONG = { journal: ["journalName", "journalVersion", "journalWanted"], look: ["docTheme"] };
const json = (v) => JSON.stringify(v ?? null);

// {rest (combineRest's, to go in), kept: [{key, both (you changed it too), theirs, mine: {setting: value}}]}.
// told: [item], those said before: one that's no different since isn't said again at every save
export function sharedRest({ base, ours, theirs, told = [] }) {
  const rest = combineRest({ base, ours, theirs }), kept = [];
  const news = [...rest.taken.settings, ...rest.clashes.settings], mine = (k) => !WORDS.includes(k) && !QUIET.includes(k);
  const joined = rest.settings.versions;   // (Layout versions added on both sides: all of them)
  for (const key of news.filter(mine)) {
    const of = Object.keys(ALONG).find((k) => ALONG[k].includes(key));
    if (of && (news.includes(of) || of === "journal")) continue;
    const keys = [key, ...(ALONG[key] || [])];
    const item = { key, both: rest.clashes.settings.includes(key),
      theirs: Object.fromEntries(keys.map((k) => [k, k === "versions" && joined ? joined : theirs.settings[k]])), mine: Object.fromEntries(keys.map((k) => [k, ours.settings[k]])) };
    if (!told.some((x) => x.key === key && json(x.theirs[key]) === json(item.theirs[key]))) kept.push(item);
  }
  const words = (list) => list.filter((k) => WORDS.includes(k));
  const settings = Object.fromEntries(Object.entries(rest.settings).filter(([k]) => !mine(k)));
  return { rest: { ...rest, settings, taken: { ...rest.taken, settings: words(rest.taken.settings) }, clashes: { ...rest.clashes, settings: words(rest.clashes.settings) } }, kept };
}

// "The journal: Cell in Dana’s version, Nature here". journalName: (key) => its name
export function keptLine(item, who, journalName = (k) => k) {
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
  const a = say(there, item.theirs), b = say(here, item.mine);
  return a === null ? `${name}${both}` : `${name}: ${a} in ${who} version, ${b} here${both}`;
}
