// The Google Docs sent from a document are listed in its settings (googleDocs, newest first): {id,
// link, name, version (the checkpoint "Sent to Google Docs" it was made from), sent, modified
// (Google's time when prose last wrote it), fetched and fetchedModified (when it was last brought
// back, and Google's time for what was)}. Nothing secret: the key and the sign-in are in the system's
// credential store, and a link opens only for whoever the Google Doc is shared with. googleDoc, the
// newest alone, is what an earlier prose kept and still reads. (The windows: googledocs.js.)

// A time as a person reads it: 3 Dec 2026, 14:05
export const day = (t) => { const d = new Date(t || NaN); return Number.isNaN(+d) ? "" : d.toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); };

// Newest first
export function googleDocsOf(settings) {
  const s = settings || {};
  const list = (Array.isArray(s.googleDocs) ? s.googleDocs : []).filter((d) => d && d.id);
  const one = s.googleDoc && s.googleDoc.id ? s.googleDoc : null;   // (sent by an earlier prose, perhaps since)
  return one && !list.some((d) => d.id === one.id) ? [one, ...list] : list;
}

// Its page, always at Google (a document's list came with the document, perhaps from someone else)
export const docLink = (d) => (/^https:\/\/docs\.google\.com\//.test(d.link || "") ? d.link : `https://docs.google.com/document/d/${encodeURIComponent(d.id)}/edit`);

function setList(settings, list) {
  settings.googleDocs = list;
  settings.googleDoc = list[0] || null;
}

// One just sent (or its text replaced): first in the list, what's known of it as it now is
export function rememberSent(settings, res, version, now = new Date().toISOString()) {
  const entry = { id: res.id, link: res.link, name: res.name || "", version: version || null, sent: now, modified: res.modified || null };
  setList(settings, [entry, ...googleDocsOf(settings).filter((d) => d.id !== res.id)]);
  return entry;
}

export function rememberFetched(settings, id, modified, now = new Date().toISOString()) {
  setList(settings, googleDocsOf(settings).map((d) => (d.id === id ? { ...d, fetched: now, fetchedModified: modified || null } : d)));
}

export function forgetSent(settings, id) {
  setList(settings, googleDocsOf(settings).filter((d) => d.id !== id));
}

// What replacing a Google Doc's text would lose, in sentences: look is Python's (gdrive.look), doc
// its entry in the list. [] when prose can see nothing of anyone's in it
export function atRisk(doc, look) {
  const out = [];
  // (Google's time for the text as prose last wrote it or brought it back: anything later is new work)
  // (your own last change, within two minutes of prose's: Google finishing with what prose sent)
  const known = Math.max(...[doc.modified, doc.fetchedModified].map((t) => +new Date(t || 0) || 0));
  if (!known || !(+new Date(look.modified) <= known + (look.by ? 0 : 120000))) {
    out.push(`It was changed${look.by ? ` by ${look.by}` : ""}${day(look.modified) ? ` on ${day(look.modified)}` : ""}, and those edits and suggestions aren’t in this document yet.`);
  }
  if (look.comments === null || look.comments === undefined) out.push("prose couldn’t see whether it has comments.");
  else if (look.comments) out.push(`It has ${look.comments} comment${look.comments === 1 ? "" : "s"}, which can lose the words they’re on.`);
  return out;
}
