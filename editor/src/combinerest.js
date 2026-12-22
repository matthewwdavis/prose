// Combining History's drafts and copies (File ▸ History… ▸ Combine…, File ▸ Combine with a Copy…): the
// text is combined by combine.js, three ways, as Review ▸ Combine does; this is the rest, three ways
// too. Document Info (the authors, affiliations, CRediT, keywords, short title) and the document's
// settings (its journal, Layout versions, styles), each part on its own: one the other side changed
// and this draft didn't comes in; one both changed, differently, stays as this draft has it and is
// named in the report; Layout versions both added to are put together. The references the other
// side cites that this draft doesn't have come in. (Browser-free: tests/combinerest.test.mjs.)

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

const NAMES = {
  authors: "the authors", affiliations: "the affiliations", keywords: "the keywords", "short-title": "the short title",
  "running-head": "the running head", credit: "the CRediT roles", correspondence: "the corresponding author",
  journal: "the journal", versions: "the Layout versions", styles: "the styles", language: "the language",
};
const named = (k) => NAMES[k] || `“${k}”`;
const list = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// The report's sentences about the rest (none when nothing but the text differed)
export function describeRest(rest, who) {
  const out = [];
  const took = [...rest.taken.meta, ...rest.taken.settings].map(named);
  if (took.length) out.push(`From ${who}: ${list(took)} (changed there, not here).`);
  if (rest.references.length) out.push(`${rest.references.length} reference${rest.references.length === 1 ? "" : "s"} ${who} cites that this draft didn't have.`);
  const kept = [...rest.clashes.meta, ...rest.clashes.settings].map(named);
  if (kept.length) out.push(`Changed on both sides, so kept as this draft has ${kept.length === 1 ? "it" : "them"}: ${list(kept)}.`);
  return out;
}
