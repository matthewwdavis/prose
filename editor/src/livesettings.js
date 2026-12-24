// Writing together: which of a document's settings are everyone's and which stay each person's own. This list is the
// one place that says it (livesession.js sends the first and leaves the second alone; docs/design.md, section 3).
//
// Shared (whoever started changes them, or, once they've left, whoever has their duties): what makes the document what
// it is on the page. A setting that's on neither list is taken as shared, and tests/livesettings.test.mjs says so.
// Yours: what you only look at, or keep for yourself. What isn't the document's at all (the theme, the zoom, the
// markup shown, the dialect, your dictionary) is in prose's Settings, and never leaves this computer.
//
// (Browser-free.)

export const SHARED = ["journal", "journalName", "journalVersion", "submission", "styles", "font", "docTheme", "look", "numberedHeadings", "raggedRight", "hyphenate", "limits", "countMethods",
  "journalNames", "joinCitations", "abbreviations", "terms", "exchanges", "houseKeep", "reviewers", "package", "coauthorDetails", "labelsBeforeExport", "language",
  "role", "main", "mainItems", "mainCites", "response", "manuscript", "lineCopy", "letter", "forJournal", "valuesFile", "linkedRel", "archiveFolder", "blocksPlaced", "versions"];
export const PERSONAL = {
  id: "which document this is on this computer",
  copyOf: "that this is a copy you saved of your own",
  journalWanted: "a journal this computer hasn't got yet",
  grammarIgnored: "the spelling and grammar notes you've ignored",
  googleDoc: "the Google Doc you sent it to",
  googleDocs: "the Google Docs you sent it to",
};
// (and, of the versions, which one you're looking at: versions.shown, with the journal its pages are in)

const without = (o, keys) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => !keys.includes(k)));
const journalOf = (key, journals) => { const j = (journals || {})[key] || {}; return { journal: key, journalName: j.user || j.library ? j.name : undefined, journalVersion: j.library_version || undefined }; };
// (the version looked at: its journal kept in the list, as versions.js does when another is shown)
// (one with no journal of its own, shown in the document's, goes on having none)
const keptIn = (vs, journal, all) => vs.list.map((v) => (v.name === vs.shown && (v.journal || journal !== all) ? { ...v, journal } : v));

/** A document's settings as everyone has them: yours left out, and all of its versions shown. */
export function sharedSettings(settings, journals) {
  const out = without(settings, Object.keys(PERSONAL)), vs = out.versions;
  if (settings?.journalWanted) out.journal = settings.journalWanted;
  if (vs?.shown && vs.list) {
    const all = vs.all || out.journal;
    if (all !== out.journal) Object.assign(out, journalOf(all, journals));
    out.versions = { ...vs, list: keptIn(vs, settings.journal, all), shown: null, all: null };
  } else if (vs?.list) out.versions = { ...vs, all: null };   // (with all of them shown it says nothing)
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}

/** Everyone's settings as this window is to have them: with those of `mine` that are your own. */
export function withMine(shared, mine, journals) {
  const out = { ...without(shared, Object.keys(PERSONAL)) };
  for (const k of Object.keys(PERSONAL)) if (mine?.[k] !== undefined && k !== "journalWanted") out[k] = mine[k];
  const look = mine?.versions?.shown, v = look && out.versions?.list?.find((x) => x.name === look);
  if (v) {
    const all = out.journal;
    if (v.journal && v.journal !== all) { for (const k of ["journalName", "journalVersion"]) delete out[k]; Object.assign(out, journalOf(v.journal, journals)); }
    out.versions = { ...out.versions, shown: look, all };
  }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
  return out;
}
