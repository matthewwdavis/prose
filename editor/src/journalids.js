// Journal ids a built-in journal had before, as they are now: a document saved with an old id
// opens in the same journal and is saved with the new one. The table (renamed: {old id: new id})
// is _labapp/journallibrary.py's RENAMED_IDS, sent in the app's info as "renamedJournals"; the
// Python side is prose/journals.py current_key and current_settings, which the editor matches.

// A journal key as it is now (any other key, or none, as it is)
export function currentKey(key, renamed) {
  return typeof key === "string" && renamed && Object.prototype.hasOwnProperty.call(renamed, key) ? renamed[key] : key;
}

// A document's settings with each journal id in them as it is now: its journal, the journal a cover
// letter is for, and its versions' journals (versions.js). A new object where one changed.
export function currentSettings(settings, renamed) {
  if (!settings || typeof settings !== "object" || !renamed) return settings;
  const out = { ...settings };
  for (const k of ["journal", "forJournal"]) if (typeof out[k] === "string") out[k] = currentKey(out[k], renamed);
  const vs = out.versions;
  if (vs && typeof vs === "object") {
    out.versions = { ...vs };
    if (typeof vs.all === "string") out.versions.all = currentKey(vs.all, renamed);
    if (Array.isArray(vs.list)) {
      out.versions.list = vs.list.map((v) => (v && typeof v.journal === "string" ? { ...v, journal: currentKey(v.journal, renamed) } : v));
    }
  }
  return JSON.stringify(out) === JSON.stringify(settings) ? settings : out;
}
