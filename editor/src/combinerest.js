// Combining History's drafts and copies (File ▸ History… ▸ Combine…, File ▸ Combine with a Copy…): the
// text is combined by combine.js, three ways, as Review ▸ Combine does; this is the rest, three ways
// too. Document Info (the authors, affiliations, CRediT, keywords, short title) and the document's
// settings (its journal, Layout versions, styles), each part on its own: one the other side changed
// and this draft didn't comes in; one both changed, differently, stays as this draft has it and is
// named in the report; Layout versions both added to are put together. The references the other
// side cites that this draft doesn't have come in. (Browser-free: tests/combinerest.test.mjs.)
// Review ▸ Combine… of a co-author's prose copy does the same (restOfCopy), but its settings stay as
// this document has them: what's set otherwise there is named in the report. A reference both have
// whose details they corrected is named too, not changed: two libraries' records of a paper differ.

// Settings that aren't the document's to combine: its id, and what a save or a send writes
const SETTINGS_SKIP = new Set(["id", "sentVersion", "sentFrom", "format", "markdown_sha256", "submission"]);

const json = (v) => (v === undefined ? undefined : JSON.stringify(v));

// One object three ways, part by part: {taken: {part: theirs (undefined: taken out)}, clashes: [part]}
export function threeWay(base, ours, theirs, skip = new Set()) {
  const b = base || {}, o = ours || {}, t = theirs || {};
  const taken = {}, clashes = [];
  for (const k of new Set([...Object.keys(b), ...Object.keys(o), ...Object.keys(t)])) {
    if (skip.has(k)) continue;
    const jb = json(b[k]), jo = json(o[k]), jt = json(t[k]);
    if (jt === jb || jt === jo) continue;   // (theirs as it was, or the same as yours)
    if (jo === jb) taken[k] = t[k];
    else clashes.push(k);
  }
  return { taken, clashes };
}

// Layout versions both sides added to (settings.versions: {list: [{name, journal}], shown, all}):
// this draft's, with the other's new ones after them (a name both have: this draft's)
export function joinVersions(base, ours, theirs) {
  if (!ours || !theirs) return null;
  const had = new Set(((base && base.list) || []).map((v) => v.name));
  const names = new Set((ours.list || []).map((v) => v.name));
  const more = (theirs.list || []).filter((v) => !had.has(v.name) && !names.has(v.name));
  if (!more.length) return null;
  return { ...ours, list: [...(ours.list || []), ...more] };
}

// Layout versions the combined text is in that aren't among the document's (a co-author's copy with
// a version of its own, or one this draft has taken out since): the settings with them added, their
// journals the other side's, or null when there are none. names: every version the text names
export function versionsFor(names, ours, theirs) {
  const have = new Set(((ours && ours.list) || []).map((v) => v.name));
  const more = names.filter((n) => !have.has(n));
  if (!more.length) return null;
  const journalOf = (n) => { const v = ((theirs && theirs.list) || []).find((x) => x.name === n); return (v && v.journal) || null; };
  return { versions: { shown: null, all: null, ...(ours || {}), list: [...((ours && ours.list) || []), ...more.map((name) => ({ name, journal: journalOf(name) }))] }, added: more };
}
export const describeVersions = (added) => (added.length ? `Layout version${added.length === 1 ? "" : "s"} added, as text of theirs is in ${added.length === 1 ? "it" : "them"}: ${added.map((n) => `“${n}”`).join(", ")}.` : "");

// The rest combined: {meta, settings (the parts to set: undefined takes one out), references (to
// add), taken: {meta: [part], settings: [part]}, clashes: {meta: [part], settings: [part]}}
export function combineRest({ base, ours, theirs }) {
  const meta = threeWay(base && base.meta, ours.meta, theirs.meta);
  const settings = threeWay(base && base.settings, ours.settings, theirs.settings, SETTINGS_SKIP);
  // (Layout versions added on both sides: put together, not a clash)
  const vi = settings.clashes.indexOf("versions");
  if (vi >= 0) {
    const joined = joinVersions(base && base.settings && base.settings.versions, ours.settings.versions, theirs.settings.versions);
    if (joined) { settings.clashes.splice(vi, 1); settings.taken.versions = joined; }
  }
  const have = new Set((ours.references || []).map((r) => r && r.id));
  const references = (theirs.references || []).filter((r) => r && r.id && !have.has(r.id));
  return { meta: meta.taken, settings: settings.taken, references,
    taken: { meta: Object.keys(meta.taken), settings: Object.keys(settings.taken) },
    clashes: { meta: meta.clashes, settings: settings.clashes } };
}

// The references both have whose details the other side changed (its title, authors, journal, pages…)
// since base and this side hasn't the same: [{id, title, fields: [name]}]
const FIELDS = { title: "title", author: "authors", editor: "editors", "container-title": "journal", issued: "year", volume: "volume", issue: "issue", page: "pages", DOI: "DOI", URL: "web address", publisher: "publisher", type: "kind", edition: "edition", note: "note" };
export function editedReferences(base, ours, theirs) {
  const by = (list) => new Map((list || []).filter((r) => r && r.id).map((r) => [r.id, r]));
  const b = by(base), o = by(ours), out = [];
  for (const t of theirs || []) {
    const was = t && b.get(t.id), here = t && o.get(t.id);
    if (!was || !here) continue;
    const fields = Object.keys(FIELDS).filter((k) => json(t[k]) !== json(was[k]) && json(t[k]) !== json(here[k]));
    if (fields.length) out.push({ id: t.id, title: String(here.title || t.id).replace(/<[^>]*>/g, ""), fields: fields.map((k) => FIELDS[k]) });
  }
  return out;
}
export const describeEdited = (edited, who) => (edited.length
  ? `${who} changed the details of ${edited.length === 1 ? "a reference" : `${edited.length} references`}, which ${edited.length === 1 ? "stays" : "stay"} as here: ${edited.map((e) => `“${e.title}” (${list(e.fields)})`).join("; ")}.` : "");

// Settings prose keeps for itself (what it last knew of a linked file, a window's or an export's choices)
const OWN_SETTINGS = new Set([...SETTINGS_SKIP, "versions", "role", "main", "mainCites", "mainItems", "linkedRel", "journalWanted", "journalName", "journalVersion", "forJournal",
  "blocksPlaced", "houseKeep", "lineCopy", "googleDoc", "manuscript", "response", "package", "docTheme"]);

// The rest of a co-author's prose copy (Review ▸ Combine…): Document Info three ways; the settings
// they changed named, none taken. known: whether the version it was made from is (else what differs in
// Document Info is only named). References come in apart (by paper: archivelink.py)
export function restOfCopy({ base, ours, theirs, known = true }) {
  const got = combineRest({ base, ours: { ...ours, references: [] }, theirs: { ...theirs, references: [] } });
  const differ = [...got.taken.settings, ...got.clashes.settings].filter((k) => !OWN_SETTINGS.has(k));
  const meta = known ? got.meta : {};
  return { meta, settings: {}, references: [], taken: { meta: Object.keys(meta), settings: [] },
    clashes: { meta: known ? got.clashes.meta : [], settings: [] }, differ: { meta: known ? [] : [...got.taken.meta, ...got.clashes.meta], settings: differ } };
}

const NAMES = {
  authors: "the authors", affiliations: "the affiliations", keywords: "the keywords", "short-title": "the short title",
  "running-head": "the running head", credit: "the CRediT roles", correspondence: "the corresponding author",
  journal: "the journal", versions: "the Layout versions", styles: "the styles", language: "the language",
  statements: "the statements", font: "the font", abbreviations: "the abbreviations", terms: "the terms", hyphenate: "hyphenation", raggedRight: "the text's right edge",
  countMethods: "whether Methods counts in the words", limits: "the limits", coauthorDetails: "whether co-authors' details are asked for", joinCitations: "how citations are joined",
  numberedHeadings: "whether headings are numbered", look: "the pages' look", valuesFile: "the values' file", letter: "the letter's details", reviewers: "the reviewers", submission: "Submission Version",
  exchanges: "this document's spelling exchanges", docTheme: "the theme", response: "the response to reviewers it's linked to", manuscript: "the manuscript it's linked to",
  package: "the Submission Package's choices", labelsBeforeExport: "whether an export asks about figures' labels", archiveFolder: "the archive folder it's tied to",
};
export const named = (k) => NAMES[k] || `“${k}”`;
const list = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// The report's sentences about the rest (none when nothing but the text differed)
export function describeRest(rest, who) {
  const out = [];
  const took = [...rest.taken.meta, ...rest.taken.settings].map(named);
  if (took.length) out.push(`From ${who}: ${list(took)} (changed there, not here).`);
  if (rest.references.length) out.push(`${rest.references.length} reference${rest.references.length === 1 ? "" : "s"} ${who} cites that this draft didn't have.`);
  const kept = [...rest.clashes.meta, ...rest.clashes.settings].map(named);
  if (kept.length) out.push(`Changed on both sides, so kept as this draft has ${kept.length === 1 ? "it" : "them"}: ${list(kept)}.`);
  const differ = rest.differ ? [...rest.differ.meta, ...rest.differ.settings].map(named) : [];
  if (differ.length) out.push(`Different in ${who}, and not brought in: ${list(differ)}.`);
  return out;
}
