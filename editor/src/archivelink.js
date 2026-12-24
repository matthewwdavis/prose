// archive, the suite's reference manager, in the editor (the build plan's sections 4.5 and 4.7;
// prose/archivelink.py does the work through labapp.references, so archive needn't be open):
//
// - Insert Citation lists archive's references first, each saying its library (cite.js; the search is
//   citations.py's). A cited one carries where it came from ({"_archive": {"library", "id"}}).
// - A document opened: its references matched to your libraries. Those you lack are added (a notice
//   with Undo; Settings ▸ Citation Sources: "ask me first" instead), and the References pane marks one
//   whose details differ from your library's (Use Mine / Use Theirs / Update My Library), one that may
//   be a paper you have (Same Paper / Different Paper), and offers Show in archive for each you have.
// - References ▸ Archive Folder: the folder this document's references go in (what you cite is put
//   there); Shared Library for This Paper (archive's shared libraries: not ready yet, said so).
// - archive's Cite in prose arrives as archiveCite(items); references dragged from archive's list
//   (archive://ref/ links, or [@key] text) become a citation where they're dropped.
//
// - Preprints that have since been published (prose/archivelink.py's notes): on opening, a notice lists
//   the cited preprints your libraries know a published paper of, ticked, with Replace and Not Now
//   (remembered for the document and the preprint); References ▸ Published Versions… lists them any
//   time. Replace swaps every citation of each ticked preprint for the paper (one Undo; tracked changes
//   with Track Changes on). Citing anew (Insert Citation, a dropped or pasted citation) cites the
//   published paper in the preprint's place, with a notice and Cite the Preprint Instead (Settings ▸
//   Citation Sources: "Cite the published paper when a preprint has one"). archive's Cite in prose may
//   say which citation it stands in for ("replaces": its own Cite the Preprint Instead): that one is
//   swapped, not a second added.
//
// - A DOI an app found (labapp doifound): how it came, as your own library keeps it (confirmed there,
//   or not yet), is set on the document's copies on opening, before Check References and before every
//   export check (syncFound; archivelink.py found_records). Only that note changes, outside Undo, and the
//   document isn't marked changed: nothing that prints changes.
// - A hold a check of the paper's PDF or the publisher's page found in archive (labapp evidencehold): the
//   holds your library's reference carries that nobody set aside here are joined into the document's
//   copy at the same moments (archivelink.py held_records), never taken off; Use Mine joins the copy's own
//   into your library's details.
// - Add Them never adds a second copy of a paper your library may have (one nearly matching, or cited by
//   the same key): each is offered as that paper instead (Same Paper / Different Paper), and Use Mine for
//   All lists those too, unticked (taking one says it is the same paper: its key is added to yours).
//
// The pure parts (archiveUrls, keysOfCitationText, quoteOf, freeKey, sameArchive, noticeText, swapKeys,
// publishedText, swappedText) are tested in tests/archivelink.test.mjs without a browser.

import { call } from "./rpc.js";
import { openDialog, message, ask, esc } from "./dialogs.js";
import { schema } from "./schema.js";
import { eachRenamed } from "./citeforms.js";
import { markWords } from "./refaudit.js";
import { sameDoi } from "./citesearch.js";
import { closeHistory, undo as historyUndo } from "prosemirror-history";
import { isSuggestChangesEnabled, suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { refsChange } from "./refsstep.js";

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The archive://ref/<library>/<id> links in a drag's text/uri-list (comment lines left out)
export function archiveUrls(text) {
  return String(text || "").split(/\r?\n/).map((s) => s.trim())
    .filter((s) => s && !s.startsWith("#") && /^archive:\/\/ref\/[A-Za-z0-9][A-Za-z0-9-]{0,63}\/[a-z][a-z0-9]{11}\/?$/.test(s));
}

// The keys of a citation written as text ("[@a; @b]", "@a"), or null if the text isn't only that
export function keysOfCitationText(text) {
  const t = String(text || "").trim();
  const m = /^\[\s*(@[^\]]+)\]$/.exec(t) || (/^@[A-Za-z0-9_][\w:.\-/]*$/.test(t) ? [t, t] : null);
  if (!m) return null;
  const keys = m[1].split(/\s*;\s*/).map((k) => k.trim());
  if (!keys.length || !keys.every((k) => /^@[A-Za-z0-9_][\w:.\-/]*$/.test(k))) return null;
  return keys.map((k) => k.slice(1).replace(/[.,]$/, ""));
}

// A highlight dragged from archive (application/x-archive-quote: {text, key, locator, label, ref,
// library…}): the words to put in quotation marks, the paper's key, and the citation's suffix with
// its page (", p. 4"); null when it isn't one
export const QUOTE_TYPE = "application/x-archive-quote";
const LABEL_TERMS = { page: "p.", chapter: "chap.", section: "sec.", figure: "fig.", table: "tab.", paragraph: "para.", line: "l.", note: "n." };
export function quoteOf(json) {
  let q;
  try { q = JSON.parse(String(json || "")); } catch { return null; }
  if (!q || typeof q !== "object" || typeof q.text !== "string" || !q.text.trim() || !/^[A-Za-z0-9_][\w:.\-/]*$/.test(String(q.key || ""))) return null;
  const loc = String(q.locator ?? "").trim();
  const term = LABEL_TERMS[q.label || "page"] || "p.";
  const pages = /[-–,]/.test(loc) && term === "p." ? "pp." : term;
  return { text: q.text.replace(/\s+/g, " ").trim(), key: q.key, suffix: loc ? `, ${pages} ${loc}` : "",
    url: q.ref && q.library ? `archive://ref/${q.library}/${q.ref}` : "" };
}

// A citation's attributes for keys with quoteOf's suffix (", p. 4"): the citation's text after
// (citeforms.js keeps it without the comma, "p. 4", and writes the comma itself)
export function citationAttrs(keys, suffix = "") {
  const after = String(suffix || "").replace(/^\s*,\s*/, "").trim();
  return { keys, ...(after ? { suffix: after } : {}) };
}

// A key not taken by another paper in the document: the key, else key-2, key-3 … (4.7 rule 6)
export function freeKey(key, taken) {
  const have = new Set(taken);
  if (!have.has(key)) return key;
  let n = 2;
  while (have.has(`${key}-${n}`)) n++;
  return `${key}-${n}`;
}

// Two document entries from the same archive reference
export function sameArchive(a, b) {
  const x = a && a._archive, y = b && b._archive;
  return !!(x && y && x.id && x.id === y.id && x.library === y.library);
}

// What the notice says after a document's references were set beside your libraries (the report of
// archive_document_opened / archive_add_missing)
export function noticeText(r) {
  if (!r) return "";
  if (r.added && r.added.length) {
    const n = r.added.length, t = r.target || {};
    const where = t.folderName ? ` (in “${t.folderName}”${t.libraryName ? `, ${t.libraryName}` : ""})` : t.libraryName ? ` (${t.libraryName})` : "";
    return `${plural(n, "reference")}${r.who ? ` from ${r.who}` : ""} ${n === 1 ? "was" : "were"} added to your library${where}.`;
  }
  const out = [];
  if (r.missing && r.missing.length) {
    const n = r.missing.length;
    out.push(`${n === 1 ? "One reference" : `${n} references`} this document cites ${n === 1 ? "isn't" : "aren't"} in your library.`);
  }
  if (r.trashed && r.trashed.length) {   // (never added again unasked: archivelink.py in_trash)
    const n = r.trashed.length;
    out.push(`${n === 1 ? "One paper" : `${n} papers`} this document cites ${n === 1 ? "is" : "are"} in your library's Trash.`);
  }
  if (r.aliases && r.aliases.length && !(r.missing && r.missing.length)) {   // (asked first: archivelink.py document_opened)
    const n = r.aliases.length;
    out.push(`${n === 1 ? "One paper" : `${n} papers`} you have ${n === 1 ? "is" : "are"} cited here by ${n === 1 ? "a key" : "keys"} your library doesn't know.`);
  }
  return out.join(" ");
}

// Why a paper your library may have is listed (archivelink.py "close": a nearly matching title, or the same key)
export function closeWhy(c) {
  const mine = (c && c.mine) || {};
  const what = [mine.title ? `“${mine.title}”` : "", [mine.authors, mine.year].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return `may be the same paper as ${what || "one"} in your library${c && c.how === "key" ? " (cited by the same key)" : " (nearly the same title)"}: tick it only if it is`;
}

// Add Them's references your library may already have (archivelink.py add_missing "matched"): never added
export function matchedText(matched) {
  const n = (matched || []).length;
  if (!n) return "";
  return `${n === 1 ? "One reference wasn't" : `${n} references weren't`} added: your library may already have ${n === 1 ? "it" : "them"} (${n === 1 ? "a paper" : "papers"} cited by the same key or with nearly the same title). The References pane asks: Same Paper, or Different Paper to add ${n === 1 ? "it" : "each"} as new.`;
}

// A citation's keys with some swapped ({old: new}): each new key where its old one was, none twice
// A citation's attrs with its keys swapped, each paper's own text (citeforms.js each) going with it
export function swapAttrs(attrs, map) {
  const has = (k) => Object.prototype.hasOwnProperty.call(map, k);
  return { ...attrs, keys: swapKeys(attrs.keys, map), each: eachRenamed(attrs.each, (k) => (has(k) ? map[k] : k)) };
}

export function swapKeys(keys, map) {
  const out = [];
  for (const k of keys || []) {
    const n = Object.prototype.hasOwnProperty.call(map, k) ? map[k] : k;
    for (const x of Array.isArray(n) ? n : [n]) if (x && !out.includes(x)) out.push(x);
  }
  return out;
}

// The notice's heading for the cited preprints now published
export function publishedText(items) {
  const n = (items || []).length;
  if (!n) return "";
  return n === 1 ? "A preprint you cite has been published" : `${n} preprints you cite have been published`;
}

// One line of that list: "Okafor 2023 (bioRxiv), published in Genetics (2025)"
export function publishedLine(it) {
  const where = it.journal ? `${it.journal}${it.year ? ` (${it.year})` : ""}` : it.year ? `${it.year}` : "a journal";
  return `${it.label || it.key}${it.server ? ` (${it.server})` : ""}, published in ${where}`;
}

// What the notice says after a new citation was given the published paper in the preprint's place
export function swappedText(swaps) {
  const n = (swaps || []).length;
  if (!n) return "";
  if (n === 1) {
    const p = swaps[0].paper || {};
    const where = [p.journal, p.year].filter(Boolean).join(" ");
    return `Cited the published paper${where ? ` (${where})` : ""} in place of the preprint${swaps[0].added ? ". It was added to your library, linked to its preprint" : ""}.`;
  }
  return `Cited the published papers of ${n} preprints in their place${swaps.some((s) => s.added) ? " (added to your library, linked to their preprints)" : ""}.`;
}

// The citation nodes citing all of these keys, the nearest to pos first
function citationsWith(doc, keys, pos = 0) {
  const out = [];
  doc.descendants((n, at) => {
    if (n.type === schema.nodes.citation && keys.every((k) => (n.attrs.keys || []).includes(k))) out.push({ node: n, pos: at });
    return true;
  });
  return out.sort((a, b) => Math.abs(a.pos - pos) - Math.abs(b.pos - pos));
}

const STYLE = `
.archive-notice { position: fixed; left: 50%; bottom: 34px; transform: translateX(-50%); z-index: 60; max-width: min(640px, 92vw);
  display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: 9px; font-size: 12.5px;
  background: var(--menu, #fff); color: var(--ink, #222); border: 1px solid var(--menu-border, rgba(0,0,0,.15)); box-shadow: 0 6px 22px rgba(0,0,0,.18); }
.archive-notice .an-text { flex: 1; }
.archive-notice button { font-size: 12px; }
.archive-notice .an-close { border: none; background: none; color: var(--ink-faint, #888); font-size: 15px; cursor: pointer; }
#refpane .rp-archive { margin-top: 4px; font-size: 11.5px; color: var(--ink-2, #555); display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
#refpane .rp-archive.rp-warn { color: var(--warn, #a60); }
#refpane .rp-archive button { font-size: 11px; }
.archive-tie select { width: 100%; margin: 4px 0 10px; }
.archive-published { position: fixed; right: 18px; bottom: 34px; z-index: 61; width: min(440px, 92vw); padding: 10px 12px; border-radius: 9px;
  font-size: 12.5px; background: var(--menu, #fff); color: var(--ink, #222); border: 1px solid var(--menu-border, rgba(0,0,0,.15)); box-shadow: 0 6px 22px rgba(0,0,0,.18); }
.archive-published .ap-head { display: flex; align-items: center; gap: 8px; font-weight: 600; margin-bottom: 6px; }
.archive-published .ap-head span { flex: 1; }
.archive-published .an-close { border: none; background: none; color: var(--ink-faint, #888); font-size: 15px; cursor: pointer; }
.ap-list { list-style: none; margin: 0 0 8px; padding: 0; max-height: 40vh; overflow: auto; }
.ap-list label { display: flex; gap: 7px; align-items: flex-start; padding: 3px 0; }
.ap-list input { margin-top: 2px; }
.ap-sub { color: var(--ink-2, #555); font-size: 11.5px; }
.archive-published .ap-buttons { display: flex; justify-content: flex-end; gap: 6px; }
.archive-published button { font-size: 12px; }
`;

export class ArchiveLink {
  constructor(app) {
    this.app = app;
    this.state = ArchiveLink.empty();
    this.noticeEl = null;
    // (whether archive has a library on this computer: hello's answer, looked at again on opening a
    // document and when the window comes forward. Without one, the usual case, prose is as it was
    // before archive: no menu items, buttons, settings or notices of it, and nothing asked of it)
    this.present = !!(app.info && app.info.archive);
    this.shared = !!(app.info && app.info.archiveShared);
    if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("focus", () => this.look());
    if (typeof document !== "undefined") {
      const style = document.createElement("style");
      style.textContent = STYLE;
      document.head.appendChild(style);
      // (references dragged in from archive: before the editor's own drop, which would paste the text)
      document.addEventListener("drop", (e) => this.onDrop(e), true);
    }
  }

  static empty() { return { libraries: 0, known: {}, differs: [], close: [], missing: [], added: [], trashed: [], aliases: [] }; }

  // archive's libraries looked for again: the menus and ribbon follow when that changed
  async look() {
    let now;
    try { now = !!(await call("archive_present")); } catch { return this.present; }
    if (now !== this.present) {
      this.present = now;
      this.app.archiveChanged?.();
    }
    return now;
  }

  // A document was opened (app.load with a file): its references beside your libraries, then its
  // cited preprints that have since been published
  async opened() {
    this.published = [];
    this.hidePublished();
    if (!(await this.look())) return null;
    const r = await this.openedRefs();
    if (this.app.prefs?.archiveAskMoved) this.sayAskMoved();
    if (r && this.app.docId === this.openedDoc) await this.checkPublished(true);
    return r;
  }

  // Once, for someone whose settings had "add without asking" on as the old default (api.py
  // _archive_ask_moved): it's off now, and said, with the notice this document brought if any
  sayAskMoved() {
    const app = this.app;
    const said = "prose now asks before adding a document's references to your library (Settings ▸ Citation Sources adds without asking again).";
    const text = this.noticeEl?.querySelector(".an-text");
    if (text) text.textContent = `${said} ${text.textContent}`;
    else this.notice(said, [{ label: "Settings…", run: () => app.citationSources() }], 30000);
    app.prefs.archiveAskMoved = false;
    call("prefs_set", { archiveAskMoved: false }).catch(() => {});
  }

  // How each found DOI came, as your own library keeps it (archivelink.py found_records), set on this
  // document's copies: a confirmation you made in the library app counts from now; one the document
  // holds otherwise (a file's, a co-author's) doesn't. The number of copies changed
  async syncFound() {
    const app = this.app, docId = app.docId;
    if (!(app.references || []).length) return 0;
    let got, held = null;
    try { got = await call("archive_found", app.references); } catch { return 0; }
    // (and the holds from the PDF or the page your library's references carry: archivelink.py held_records)
    try { held = await call("archive_held", app.references); } catch { held = null; }
    if (app.docId !== docId) return 0;
    return this.applyFound(got) + this.applyHeld(held);
  }

  // held_records' answer ({key: the joined record}) on the copies: as applyFound, outside Undo and not
  // marking the document changed (a hold never prints); only ever joined in, never taken off here
  applyHeld(got) {
    const app = this.app, changes = {};
    for (const [key, rec] of Object.entries(got || {})) {
      const r = (app.references || []).find((x) => x.id === key);
      if (!r || !rec) continue;
      changes[key] = { ...r, _archive_evidence_held: rec };
    }
    const tr = Object.keys(changes).length && app.view ? refsChange(app.view.state, app.references, changes) : null;
    if (!tr) return 0;
    app.rawDispatch(tr.setMeta("addToHistory", false).setMeta("noDirty", true).setMeta(suggestChangesKey, { skip: true }));
    return Object.keys(changes).length;
  }

  // found_records' answer ({key: record | null}) on the copies: one step outside Undo, the document not
  // marked changed (a note that never prints)
  applyFound(got) {
    const app = this.app, changes = {};
    for (const [key, rec] of Object.entries(got || {})) {
      const r = (app.references || []).find((x) => x.id === key);
      if (!r) continue;
      const next = { ...r };
      if (rec == null) delete next._archive_doi_found;
      else next._archive_doi_found = rec;
      changes[key] = next;
    }
    const tr = Object.keys(changes).length && app.view ? refsChange(app.view.state, app.references, changes) : null;
    if (!tr) return 0;
    app.rawDispatch(tr.setMeta("addToHistory", false).setMeta("noDirty", true).setMeta(suggestChangesKey, { skip: true }));
    return Object.keys(changes).length;
  }

  // A new document (no file): nothing said of the one before
  closed() {
    this.published = [];
    this.hidePublished();
  }

  async openedRefs() {
    const app = this.app, docId = app.docId;
    this.openedDoc = docId;
    this.state = ArchiveLink.empty();
    this.hideNotice();
    if (!(app.references || []).length) return null;
    let r;
    try { r = await call("archive_document_opened", app.references, app.settings, app.name); } catch (e) { console.warn("archive:", e.message); return null; }
    if (app.docId !== docId) return null;
    this.state = { ...ArchiveLink.empty(), ...r };
    if (r.found && this.applyFound(r.found)) app.refAudit?.refreshSoon?.();   // (how found DOIs came, as your library keeps it)
    try { if (this.applyHeld(await call("archive_held", app.references))) app.refAudit?.refreshSoon?.(); } catch { /* read again before the next check */ }
    app.refPane?.render?.();
    const extra = [];
    // (each field that would change shown first, a verified reference never replaced unasked: refaudit.js;
    // the papers your library may have (close) listed too, unticked)
    if (r.differs.length + r.close.length > 1 && r.differs.length) extra.push({ label: "Use Mine for All…", run: () => this.useMineAll() });
    if (r.differs.length || r.close.length) extra.push({ label: "References Pane", run: () => app.refPane.open() });
    const trash = (r.trashed || []).length ? [{ label: "Restore from Trash", run: () => this.addMissing((r.trashed || []).map((t) => t.key), "restore") },
      { label: "Add as New", run: () => this.addMissing((r.trashed || []).map((t) => t.key), "new") }] : [];
    const more = [r.differs.length ? `${plural(r.differs.length, "reference")} ${r.differs.length === 1 ? "differs" : "differ"} from your library` : "",
      r.close.length ? `${plural(r.close.length, "reference")} may be ${r.close.length === 1 ? "a paper" : "papers"} you have` : ""].filter(Boolean).join("; ");
    if (r.added.length) {
      this.notice(noticeText(r) + (more ? ` ${more[0].toUpperCase()}${more.slice(1)}.` : ""), [
        { label: "Undo", run: () => this.undo(r.undo) }, ...extra, { label: "Settings…", run: () => app.citationSources() }]);
    } else if ((r.missing.length || (r.trashed || []).length) && r.libraries) {
      // (Add Them writes the keys this document cites your papers by too: nothing goes into your
      // library before you say so, unless Settings ▸ Citation Sources says add without asking)
      this.notice(noticeText(r) + (more ? ` ${more[0].toUpperCase()}${more.slice(1)}.` : ""), [
        ...(r.missing.length ? [{ label: "Add Them", run: () => this.addMissing(r.missing) }]
          : (r.aliases || []).length ? [{ label: "Add Their Keys", run: () => this.addAliases() }] : []), ...trash, ...extra], 30000);
    } else if ((r.aliases || []).length && r.libraries) {
      this.notice(noticeText(r) + (more ? ` ${more[0].toUpperCase()}${more.slice(1)}.` : ""), [
        { label: "Add Their Keys", run: () => this.addAliases() }, ...extra], 30000);
    } else if (more) {
      this.notice(`${more[0].toUpperCase()}${more.slice(1)}.`, extra);
    }
    return r;
  }

  async undo(token) {
    if (!token) return;
    const got = await call("archive_undo", token).catch((e) => ({ error: e.message }));
    if (got.error) return this.notice(got.error, []);
    for (const a of this.state.added || []) delete this.state.known[a.key];
    this.state.missing = [...new Set([...(this.state.missing || []), ...(this.state.added || []).map((a) => a.key)])];
    this.state.added = [];
    this.app.refPane?.render?.();
    this.notice("Taken out of your library again.", [], 5000);
  }

  // trashed: "restore" (papers in the library's Trash put back) or "new" (added again as new
  // references); otherwise they stay in the Trash, and that is said
  async addMissing(keys, trashed = null) {
    const app = this.app;
    const r = await call("archive_add_missing", app.references, keys, app.settings, app.name, trashed, this.state.aliases || []).catch((e) => ({ error: e.message }));
    if (r.error) return this.notice(`Couldn't add them: ${r.error}`, []);
    this.state.aliases = [];
    this.state.aliased = (this.state.aliased || 0) + (r.aliased || 0);
    for (const a of r.added) this.state.known[a.key] = { library: a.library, id: a.id, how: "added", libraryName: a.libraryName, refKey: a.refKey };
    this.state.missing = (this.state.missing || []).filter((k) => !r.added.some((a) => a.key === k) && !(r.trashed || []).some((t) => t.key === k));
    this.state.trashed = [...(this.state.trashed || []).filter((t) => !r.added.some((a) => a.key === t.key) && !(r.trashed || []).some((x) => x.key === t.key)), ...(r.trashed || [])];
    this.state.added = [...(this.state.added || []), ...r.added];
    // (a paper your library may already have: never added as a second copy, offered as that paper instead)
    const matched = (r.matched || []).filter((m) => !(this.state.close || []).some((c) => c.key === m.key));
    if (matched.length) {
      this.state.close = [...(this.state.close || []), ...matched];
      this.state.missing = (this.state.missing || []).filter((k) => !matched.some((m) => m.key === k));
    }
    app.refPane?.render?.();
    if (matched.length && !r.added.length) {
      this.notice(matchedText(matched), [{ label: "References Pane", run: () => app.refPane.open() }], 30000);
      return r;
    }
    if (r.added.length) this.notice(noticeText({ ...r, trashed: [] }) + ((r.trashed || []).length ? ` ${noticeText({ trashed: r.trashed })}` : "") + (matched.length ? ` ${matchedText(matched)}` : ""), [{ label: "Undo", run: () => this.undo(r.undo) }]);
    else if ((r.trashed || []).length) this.notice(`${noticeText({ trashed: r.trashed })} Nothing was added again.`, [
      { label: "Restore from Trash", run: () => this.addMissing(r.trashed.map((t) => t.key), "restore") },
      { label: "Add as New", run: () => this.addMissing(r.trashed.map((t) => t.key), "new") }], 30000);
    return r;
  }

  // Add Their Keys: the keys this document cites papers you have by, made those references' keys too
  // (so the document finds them when it comes back): one checkpoint in each library
  async addAliases() {
    const app = this.app, pending = this.state.aliases || [];
    if (!pending.length) return 0;
    const n = await call("archive_add_aliases", pending, app.name).catch((e) => ({ error: e.message }));
    if (n && n.error) return this.notice(`Couldn't add their keys: ${n.error}`, []);
    this.state.aliases = [];
    this.state.aliased = (this.state.aliased || 0) + n;
    this.notice(n ? `${plural(n, "reference")} in your library ${n === 1 ? "has" : "have"} this document's key${n === 1 ? "" : "s"} for ${n === 1 ? "it" : "them"} now.` : "Nothing to add: your library has those keys already.", [], 5000);
    return n;
  }

  // Use Mine for All: your library's details for every reference that differs, each field that would
  // change shown first; a verified reference giving way to an unverified one isn't ticked. One Undo
  async useMineAll() {
    const app = this.app, s = this.state;
    const pairs = [];
    const entryOf = (key) => (app.references || []).find((r) => r.id === key) || null;
    for (const d of s.differs) {
      const got = await call("archive_use_mine", d.key, d.library, d.id, d.preprint || null, entryOf(d.key)).catch(() => ({ error: "no answer" }));
      if (!got.error && got.entry) pairs.push({ key: d.key, after: got.entry, why: `differs in: ${d.fields.join(", ")}` });
    }
    // (a paper your library may have under another key or title, "close": listed too, never ticked; taking
    // one is your word that it is the same paper, so its key is added to your library's reference)
    const close = [];
    for (const c of s.close || []) {
      const got = await call("archive_use_mine", c.key, c.library, c.id, null, entryOf(c.key)).catch(() => ({ error: "no answer" }));
      if (!got.error && got.entry) { close.push(c); pairs.push({ key: c.key, after: got.entry, close: true, why: closeWhy(c) }); }
    }
    if (!pairs.length) return [];
    const keys = await app.refAudit.preview("Use your library's details", "Each reference below differs from your library. Tick the ones to take your library's details for; the rest keep this document's. One marked “may be the same paper” is ticked only if it is that paper.", pairs, { apply: "Use Mine" });
    if (!keys.length) return [];
    const old = Object.fromEntries(keys.map((k) => [k, app.references.find((r) => r.id === k)]));
    app.refAudit.commit(Object.fromEntries(pairs.filter((p) => keys.includes(p.key)).map((p) => [p.key, p.after])));
    // (a close one taken: the same paper, by your tick; its key written to your library as Same Paper writes it)
    for (const c of close.filter((x) => keys.includes(x.key))) {
      const got = await call("archive_confirm", old[c.key] || entryOf(c.key), c.library, c.id, true, app.settings, app.name).catch(() => null);
      if (got && got.known) s.known[c.key] = got.known;
    }
    s.close = (s.close || []).filter((c) => !keys.includes(c.key));
    const taken = s.differs.filter((d) => keys.includes(d.key));
    s.differs = s.differs.filter((d) => !keys.includes(d.key));
    app.refPane?.render?.();
    this.notice(`${keys.length === 1 ? "One reference now has" : `${keys.length} references now have`} your library's details in this document (⌘Z takes them back).`, [{ label: "Put Back", run: () => {
      app.refAudit.commit(old);
      s.differs = [...s.differs, ...taken];
      app.refPane?.render?.();
    } }]);
    return keys;
  }

  // The notice at the bottom of the window: text and buttons; it goes after a while (pointing at it keeps it)
  notice(text, buttons = [], ms = 20000) {
    if (typeof document === "undefined" || !text) return;
    this.hideNotice();
    const el = document.createElement("div");
    el.className = "archive-notice";
    el.setAttribute("role", "status");
    el.innerHTML = `<span class="an-text">${esc(text)}</span>${buttons.map((b, i) => `<button type="button" data-i="${i}">${esc(b.label)}</button>`).join("")}<button type="button" class="an-close" title="Close" aria-label="Close">×</button>`;
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      this.hideNotice();
      if (b.dataset.i != null) buttons[Number(b.dataset.i)].run?.();
    });
    let timer = setTimeout(() => this.hideNotice(el), ms);
    el.addEventListener("mouseenter", () => clearTimeout(timer));
    el.addEventListener("mouseleave", () => { timer = setTimeout(() => this.hideNotice(el), 6000); });
    document.body.appendChild(el);
    this.noticeEl = el;
  }

  hideNotice(which = null) {
    if (this.noticeEl && (!which || which === this.noticeEl)) { this.noticeEl.remove(); this.noticeEl = null; }
  }

  // The References pane: what archive says of an entry (by its key)
  paneExtras(key) {
    const s = this.state, k = esc(key);
    const differs = s.differs.find((d) => d.key === key), close = s.close.find((c) => c.key === key), known = s.known[key];
    const out = [];
    if (differs) {
      out.push(`<div class="rp-archive rp-warn">Differs from your library (${esc(differs.fields.join(", "))}):
        <button data-arch="mine" data-key="${k}" title="This document takes your library's details (still cited as ${k})">Use Mine</button>
        <button data-arch="theirs" data-key="${k}" title="This document keeps its details; prose stops saying they differ">Use Theirs</button>
        ${differs.preprint ? "" : `<button data-arch="update" data-key="${k}" title="Your library takes this document's details (its notes and PDFs stay)">Update My Library</button>`}</div>`);
    }
    const pub = (this.published || []).find((p) => p.key === key);
    if (pub) {
      out.push(`<div class="rp-archive">Published since: ${esc(pub.journal || "a journal")}${pub.year ? ` (${esc(pub.year)})` : ""}
        <button data-arch="replace" data-key="${k}" title="Cite the published paper wherever this preprint is cited">Replace</button></div>`);
    }
    if (close) {
      out.push(`<div class="rp-archive rp-warn">May be “${esc(close.mine.title)}” (${esc(close.mine.authors)} ${esc(close.mine.year)}) in your library:
        <button data-arch="same" data-key="${k}">Same Paper</button><button data-arch="notsame" data-key="${k}">Different Paper</button></div>`);
    }
    if (known) {
      out.push(`<div class="rp-archive">In ${esc(known.libraryName || "your library")}${known.how === "added" ? " (added from this document)" : ""}
        <button data-arch="show" data-key="${k}" title="archive, at this reference">Show in archive</button></div>`);
    } else if (!close && s.libraries && (s.missing || []).includes(key)) {
      out.push(`<div class="rp-archive">Not in your library <button data-arch="add" data-key="${k}">Add to My Library</button></div>`);
    }
    return out.join("");
  }

  wirePane(el) {
    for (const b of el.querySelectorAll("button[data-arch]")) b.onclick = () => this.paneAction(b.dataset.arch, b.dataset.key, b);
  }

  async paneAction(act, key, button) {
    const app = this.app, s = this.state;
    const entry = app.references.find((r) => r.id === key);
    if (!entry) return;
    if (button) button.disabled = true;
    const done = (text) => { app.refPane?.render?.(); if (text) app.flash(text, 6000); };
    try {
      if (act === "show") {
        const k = s.known[key];
        const got = await call("archive_show", k.library, k.id);
        if (!got.ok) await message("Couldn't show it in archive", got.error || "archive didn't answer.");
        return done("");
      }
      if (act === "add") { await this.addMissing([key]); return done(""); }
      if (act === "replace") { await this.replace([key]); return done(""); }
      const d = s.differs.find((x) => x.key === key), c = s.close.find((x) => x.key === key);
      if (act === "mine" && d) {
        const got = await call("archive_use_mine", key, d.library, d.id, d.preprint || null, entry);
        if (got.error) return message("Couldn't use your library's details", got.error);
        // (each field that would change shown first; a verified copy giving way to an unverified one,
        // said and not ticked: refaudit.js)
        const keys = await app.refAudit.preview("Use your library's details", `“${key}” in this document, and the details your library has.`, [{ key, after: got.entry }], { apply: "Use Mine" });
        if (!keys.includes(key)) return done("");
        const old = entry;
        app.refAudit.commit({ [key]: got.entry });
        s.differs = s.differs.filter((x) => x !== d);
        done("");
        return this.notice(`“${key}” now has your library's details in this document (⌘Z takes it back).`, [{ label: "Put Back", run: () => {
          app.refAudit.commit({ [key]: old });
          s.differs = [...s.differs, d];
          app.refPane?.render?.();
        } }]);
      }
      if (act === "theirs" && d) {
        await call("archive_keep_theirs", entry, d.library, d.id, d.preprint || null);
        s.differs = s.differs.filter((x) => x !== d);
        return done(`“${key}” keeps this document's details`);
      }
      if (act === "update" && d) {
        // (what it would change in your library, asked first; a verified reference there said so)
        const cmp = await call("archive_update_preview", entry, d.library, d.id).catch((e) => ({ error: e.message }));
        if (cmp.error) return message("Couldn't update your library", cmp.error);
        const body = `<div class="refaudit"><p>Your library's reference would take this document's details for “${esc(key)}”${cmp.fields.length ? ":" : " (nothing it prints would change)."}</p>
          ${cmp.downgrade ? `<p class="ra-warn">Your library's reference is verified; this document's details aren't. Updating it means checking it again in archive.</p>` : ""}
          ${cmp.after === "verified" && cmp.afterMark ? `<p class="note">This document's mark goes with its details: ${esc(markWords(cmp.afterMark).words)}.</p>` : ""}
          ${cmp.markLeftBy ? `<p class="note">This document's mark rests on ${esc(cmp.markLeftBy)}'s confirmation by hand, so it stays with the document: your library's reference is checked again in archive.</p>` : ""}
          ${cmp.fields.length ? `<table class="ra-table"><thead><tr><th>Detail</th><th>Your library now</th><th>Would be</th></tr></thead><tbody>${cmp.fields.map((f) => `<tr><td>${esc(f.label)}</td><td class="ra-old">${f.before || "<i>none</i>"}</td><td class="ra-new">${f.after || "<i>none</i>"}</td></tr>`).join("")}</tbody></table>` : ""}
          <p class="note">Its notes and PDFs stay. Undo on the notice afterwards takes it back.</p></div>`;
        const ok = await openDialog({ title: "Update My Library", body, width: 720, buttons: [{ label: "Cancel", value: null }, { label: "Update My Library", value: true, primary: !cmp.downgrade }] });
        if (!ok) return done("");
        const got = await call("archive_update_library", entry, d.library, d.id, app.name);
        if (got.error) return message("Couldn't update your library", got.error);
        s.differs = s.differs.filter((x) => x !== d);
        done("");
        return this.notice(`Your library now has this document's details for “${key}”.`, got.undo ? [{ label: "Undo", run: () => this.undo(got.undo) }] : []);
      }
      if ((act === "same" || act === "notsame") && c) {
        const got = await call("archive_confirm", entry, c.library, c.id, act === "same", app.settings, app.name);
        s.close = s.close.filter((x) => x !== c);
        if (act === "same" && got.known) s.known[key] = got.known;
        for (const a of got.added || []) s.known[a.key] = { library: a.library, id: a.id, how: "added", libraryName: a.libraryName, refKey: a.refKey };
        done("");
        if (got.added && got.added.length) this.notice(noticeText(got), [{ label: "Undo", run: () => this.undo(got.undo) }]);
      }
    } catch (e) {
      await message("archive", e.message);
    } finally {
      if (button) button.disabled = false;
    }
  }

  // Just cited (app.addReferences): a tied document's references put in its folder; an entry that came
  // from elsewhere (Zotero, Paperpile) takes the archive id it now has there
  async afterCite(entries) {
    const app = this.app;
    if (!entries.length || !this.present) return;
    let got;
    try { got = await call("archive_cited", entries, app.settings, app.name); } catch { return; }
    let changed = false;
    for (const [key, where] of Object.entries(got.updates || {})) {
      const r = app.references.find((x) => x.id === key);
      if (r && !r._archive) { r._archive = where; changed = true; }
      this.state.known[key] = { library: where.library, id: where.id, how: "added", libraryName: "" };
    }
    if (changed) app.markDirty();
  }

  // Picker items from archive's own entries (what archive sends, and drops)
  static items(entries) {
    return entries.map((e) => (e.csl ? e : { key: e.id, csl: e, archive: e._archive || null }));
  }

  insertAt(items, pos = null, suffix = "") {
    const app = this.app, view = app.view;
    const keys = app.addReferences(ArchiveLink.items(items));
    if (!keys.length) return [];
    const node = schema.nodes.citation.create(citationAttrs(keys, suffix));
    const tr = pos == null ? view.state.tr.replaceSelectionWith(node, false) : view.state.tr.insert(pos, node);
    let at = tr.mapping.map(pos == null ? view.state.selection.from : pos, -1);
    // (right next to another citation: joined into it, one citation of all their papers: citejoin.js)
    const before = tr.steps.length;
    app.joinCitationsAround?.(tr, at);
    if (tr.steps.length > before) at = tr.mapping.slice(before).map(at, -1);
    view.dispatch(app.withAddedRefs?.(tr.scrollIntoView()) || tr.scrollIntoView());   // (with the references it added: one Undo)
    view.focus();
    this.lastInsert = { keys, pos: at };
    return keys;
  }

  // archive's Cite in prose: these references cited at the cursor, as archive chose them (its own
  // switch for preprints). replaces: the keys of the citation archive sent just before that this one
  // stands in for (archive's Cite the Preprint Instead): that citation's keys swapped for these
  cite(items, replaces = null) {
    const app = this.app;
    items = items || [];
    if (replaces && replaces.length) {
      const sent = this.lastSent || { incoming: [], keys: [], pos: 0 };
      const mine = replaces.map((k) => { const i = sent.incoming.indexOf(k); return i >= 0 ? sent.keys[i] : k; });
      const hit = citationsWith(app.view.state.doc, mine, sent.pos)[0];
      if (hit) {
        const keys = app.addReferences(ArchiveLink.items(items));
        if (items.length && !keys.length) return [];
        const map = Object.fromEntries(mine.map((k, i) => [k, i === 0 ? keys : []]));
        const tr = app.view.state.tr.setNodeMarkup(hit.pos, null, swapAttrs(hit.node.attrs, map));
        app.view.dispatch(app.withAddedRefs ? app.withAddedRefs(tr, true) : closeHistory(tr));
        this.lastSent = { incoming: items.map((it) => it.id), keys, pos: hit.pos };
        app.markDirty?.();
        app.flash(`Cited ${keys.map((k) => `@${k}`).join("; ")} from archive in place of ${mine.map((k) => `@${k}`).join("; ")}`, 6000);
        return keys;
      }
    }
    const keys = this.insertAt(items);
    if (keys.length) {
      this.lastSent = { incoming: items.map((it) => it.id), keys, pos: this.lastInsert ? this.lastInsert.pos : 0 };
      app.flash(`Cited ${keys.map((k) => `@${k}`).join("; ")} from archive`, 5000);
    }
    return keys;
  }

  // Citing anew: the picked references (picker items: {key, csl, ...}) with the citing rule applied
  // (prose/archivelink.py, cite_rule): a preprint whose published paper is known becomes the paper.
  // Items the picker listed as the paper in a preprint's place ("inPlaceOf") count as swapped too.
  // exact: the items picked as the preprint on purpose (its row under the paper). {items, swaps}
  async citeRule(items) {
    const app = this.app;
    items = items || [];
    if (!items.length || !this.present) return { items, swaps: [] };
    const entries = items.map((it) => ({ ...(it.csl || {}), id: it.key || (it.csl || {}).id }));
    const exact = items.map((it, i) => (it.exact || it.inPlaceOf ? i : -1)).filter((i) => i >= 0);
    let got = null;
    try { got = await call("archive_cite_rule", entries, exact, app.name); } catch (e) { console.warn("archive:", e.message); }
    const out = items.slice(), swaps = [];
    for (const sw of (got && got.swaps) || []) {
      const e = got.entries[sw.index];
      out[sw.index] = { key: e.id, csl: e, source: items[sw.index].source, archive: e._archive || null };
      swaps.push({ ...sw, index: sw.index });
    }
    items.forEach((it, i) => {
      if (!it.inPlaceOf) return;
      const pre = (it.preprints || []).find((p) => p.key === it.inPlaceOf);
      if (pre) swaps.push({ index: i, preprint: { key: pre.key, label: `${pre.authors || ""} ${pre.year || ""}`.trim(), entry: { ...pre.csl, id: pre.key } },
        paper: { key: it.key, journal: it.journal || "", year: it.year || "" }, added: false });
    });
    for (const f of (got && got.failed) || []) app.flash(`Cited the preprint ${f.key}: ${f.error}`, 8000);
    return { items: out, swaps };
  }

  // After a citation was put in with swaps (citeRule): the notice, with Cite the Preprint Instead.
  // keys: the citation's keys as put in (in the items' order); pos: where it is
  saidSwapped(swaps, keys, pos) {
    if (!swaps || !swaps.length) return;
    const pairs = swaps.map((s) => ({ paper: keys[s.index], preprint: s.preprint }));
    this.notice(swappedText(swaps), [{ label: "Cite the Preprint Instead", run: () => this.preprintInstead(pairs, pos) }], 30000);
  }

  // Cite the Preprint Instead: in the citation just put in, the paper's key swapped back for the preprint's
  preprintInstead(pairs, pos) {
    const app = this.app;
    const hit = citationsWith(app.view.state.doc, pairs.map((p) => p.paper), pos)[0];
    if (!hit) { app.flash("That citation isn't in the document any more", 5000); return null; }
    const keys = app.addReferences(pairs.map((p) => ({ key: p.preprint.key, csl: { ...p.preprint.entry, id: p.preprint.key } })));
    if (!keys.length) return null;
    const map = Object.fromEntries(pairs.map((p, i) => [p.paper, keys[i]]));
    const tr = app.view.state.tr.setNodeMarkup(hit.pos, null, swapAttrs(hit.node.attrs, map));
    app.view.dispatch(app.withAddedRefs ? app.withAddedRefs(tr, true) : closeHistory(tr));
    app.markDirty?.();
    app.flash(pairs.length === 1 ? "Cited the preprint instead" : "Cited the preprints instead", 5000);
    return keys;
  }

  // Preprints since published -----------------------------------------------------------------------

  // The document's cited preprints that have since been published (this.published); on opening, the
  // notice lists those not put off with Not Now (Settings can turn the notice off)
  async checkPublished(onOpen = false) {
    const app = this.app, docId = app.docId;
    if (!this.present) return [];
    let got;
    try { got = await call("archive_published", app.citedReferences(app.view.state.doc), app.settings); } catch (e) { console.warn("archive:", e.message); return []; }
    if (app.docId !== docId) return [];
    this.published = got.items || [];
    this.publishedHeld = { items: got.held || [], text: got.heldText || "" };   // (not offered: their DOIs unconfirmed, N1)
    app.refPane?.render?.();
    const now = this.published.filter((p) => !p.notNow);
    if (onOpen && got.notice && now.length) this.showPublished(now);
    return this.published;
  }

  listHTML(items) {
    return `<ul class="ap-list">${items.map((it) => `<li><label><input type="checkbox" data-key="${esc(it.key)}" checked>
      <span>${esc(publishedLine(it))}${it.notNow ? ' <span class="ap-sub">(not now)</span>' : ""}<div class="ap-sub">${esc(it.paperTitle || it.title || "")}</div></span></label></li>`).join("")}</ul>`;
  }

  static ticked(el) { return [...el.querySelectorAll(".ap-list input:checked")].map((i) => i.dataset.key); }

  showPublished(items) {
    if (typeof document === "undefined") return;
    this.hidePublished();
    const el = document.createElement("div");
    el.className = "archive-published";
    el.setAttribute("role", "status");
    el.innerHTML = `<div class="ap-head"><span>${esc(publishedText(items))}</span><button type="button" class="an-close" title="Close" aria-label="Close">×</button></div>
      ${this.listHTML(items)}
      <div class="ap-buttons"><button type="button" class="ap-later" title="Don't list these for this document again (References ▸ Published Versions… still does)">Not Now</button>
      <button type="button" class="ap-replace primary" title="Cite the published paper wherever each ticked preprint is cited">Replace</button></div>`;
    el.querySelector(".an-close").onclick = () => this.hidePublished();
    el.querySelector(".ap-later").onclick = async () => {
      this.hidePublished();
      await call("archive_not_now", this.app.settings, items.map((it) => it.key), true).catch(() => null);
      for (const it of this.published) if (items.some((x) => x.key === it.key)) it.notNow = true;
      this.app.flash("Not now: References ▸ Published Versions… lists them when you want them", 6000);
    };
    el.querySelector(".ap-replace").onclick = async () => {
      const keys = ArchiveLink.ticked(el);
      this.hidePublished();
      if (keys.length) await this.replace(keys);
    };
    for (const box of el.querySelectorAll(".ap-list input")) box.onchange = () => { el.querySelector(".ap-replace").disabled = !ArchiveLink.ticked(el).length; };
    document.body.appendChild(el);
    this.publishedEl = el;
  }

  hidePublished() {
    if (this.publishedEl) { this.publishedEl.remove(); this.publishedEl = null; }
  }

  // References ▸ Published Versions…: every cited preprint now published, Not Now ones too
  async publishedDialog() {
    const items = await this.checkPublished(false);
    const held = this.publishedHeld || { items: [], text: "" };
    // (a preprint whose DOI an app found and nobody confirmed: not offered, and why: cross-app re-check N1)
    const heldLine = held.items.length ? `${held.items.map((h) => h.label).join(", ")}: ${held.text}` : "";
    if (!items.length) {
      return message("Published Versions", heldLine || "None of the preprints this document cites has a published version your archive libraries know of.");
    }
    const body = document.createElement("div");
    body.innerHTML = `<p>${esc(publishedText(items))}. Replace cites the published paper wherever each ticked preprint is cited${isSuggestChangesEnabled(this.app.view.state) ? ", as tracked changes" : ""}; Undo takes it back.</p>${this.listHTML(items)}${heldLine ? `<p class="hint ap-held">${esc(heldLine)}</p>` : ""}`;
    const keys = await openDialog({ title: "Published Versions", body, width: 520,
      buttons: [{ label: "Cancel", value: null }, { label: "Replace", value: () => ArchiveLink.ticked(body), primary: true }] });
    if (!keys || !keys.length) return null;
    return this.replace(keys);
  }

  // Replace: each of these preprints' citations swapped for its published paper (archive's library
  // first: a linked preprint folded into its paper, a found one added and folded), one Undo
  async replace(keys) {
    const app = this.app;
    let got;
    try { got = await call("archive_replace", keys, app.citedReferences(app.view.state.doc), app.settings, app.name); }
    catch (e) { return message("Couldn't replace them", e.message); }
    const swaps = got.swaps || [];
    if (got.failed && got.failed.length && !swaps.length) {
      return message("Couldn't replace them", got.failed.map((f) => `${f.key}: ${f.error}`).join("\n"));
    }
    // (the paper's key in this document: the one it's cited by already, else its own, kept apart from another paper's)
    const map = {}, fresh = [];
    for (const sw of swaps) {
      const e = sw.entry;
      const same = [...app.references, ...fresh].find((r) => r.id !== sw.from && (sameArchive(r, e) || sameDoi(r.DOI, e.DOI)));
      const key = same ? same.id : freeKey(e.id, [...app.references, ...fresh].map((r) => r.id));
      if (!same) fresh.push({ ...e, id: key });
      map[sw.from] = key;
    }
    const view = app.view;
    const swapped = (node) => node.type === schema.nodes.citation && (node.attrs.keys || []).some((k) => k in map) && !node.marks.some((m) => m.type.name === "deletion");
    let n = 0;
    view.state.doc.descendants((node) => { if (swapped(node)) n++; return true; });
    // (the published papers as a step of the editor's history, with the citations swapped to them: one
    // Undo takes back both, never leaving a reference that nothing cites: app.addReferenceRecords; no
    // citation left to swap, none added (last check n4))
    app.refsAdded = n ? app.addReferenceRecords(fresh) : null;
    let tr = view.state.tr;
    view.state.doc.descendants((node, pos) => {
      if (swapped(node)) tr = tr.setNodeMarkup(tr.mapping.map(pos), null, swapAttrs(node.attrs, map));
      return true;
    });
    const tracked = isSuggestChangesEnabled(view.state);
    if (n) view.dispatch(app.withAddedRefs(tr, true));
    app.refsAdded = null;
    const after = view.state.doc;
    this.published = (this.published || []).filter((p) => !(p.key in map));
    app.markDirty?.();
    app.refreshBibliography(true);
    app.refreshCitationTexts?.(true);
    app.refPane?.render?.();
    const count = Object.keys(map).length;
    const text = `Replaced ${count === 1 ? "a preprint" : `${count} preprints`} with ${count === 1 ? "its published paper" : "their published papers"}`
      + ` (${n === 1 ? "1 citation" : `${n} citations`}${tracked ? ", as tracked changes" : ""}).`
      + (got.failed && got.failed.length ? ` Not replaced: ${got.failed.map((f) => f.key).join(", ")}.` : "");
    this.notice(text, [{ label: "Undo", run: async () => {
      if (view.state.doc === after && n) historyUndo(view.state, view.dispatch);
      else if (n) app.flash("The document changed since: Edit ▸ Undo takes the replacement back", 6000);
      for (const token of got.undo || []) await call("archive_undo", token).catch(() => null);
      app.refreshBibliography(true);
      app.refreshCitationTexts?.(true);
      await this.checkPublished(false);
    } }], 30000);
    return { map, citations: n, tracked };
  }

  onDrop(e) {
    const view = this.app.view;
    if (!this.present || !view || !e.dataTransfer || !view.dom.contains(e.target)) return;
    const dt = e.dataTransfer;
    // (a highlight from archive: the quotation, then its citation with the page)
    const quote = [...(dt.types || [])].includes(QUOTE_TYPE) ? quoteOf(dt.getData(QUOTE_TYPE)) : null;
    if (quote) {
      e.preventDefault();
      e.stopPropagation();
      const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
      this.dropQuote(quote, at ? at.pos : null, dt.getData("text/plain"));
      return;
    }
    const urls = archiveUrls(dt.getData("text/uri-list"));
    const keys = urls.length ? null : keysOfCitationText(dt.getData("text/plain"));
    if (!urls.length && !keys) return;
    e.preventDefault();
    e.stopPropagation();
    const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
    this.dropCite(urls, keys || [], at ? at.pos : null, dt.getData("text/plain"));
  }

  // The quotation's words at the drop, then its paper cited with the page (the paper found as a
  // dropped citation's is: in the document, else from archive by its key or link)
  async dropQuote(quote, pos, text = "") {
    const app = this.app, view = app.view;
    const inDoc = app.references.some((r) => r.id === quote.key);
    let items = inDoc ? [app.summary(app.references.find((r) => r.id === quote.key), "This document")] : [];
    if (!items.length) {
      try {
        const got = await call("archive_entries_for", quote.url ? [] : [quote.key], quote.url ? [quote.url] : []);
        items = got.entries || [];
      } catch { items = []; }
    }
    if (!items.length) {   // (the paper isn't found: the quotation goes in as archive wrote it, "…" [@key, p. 4])
      if (text) view.dispatch(pos == null ? view.state.tr.insertText(text) : view.state.tr.insertText(text, pos));
      return [];
    }
    const words = `“${quote.text}” `;
    const tr = pos == null ? view.state.tr.insertText(words) : view.state.tr.insertText(words, pos);
    view.dispatch(tr);
    const after = pos == null ? null : pos + words.length;
    const keys = this.insertAt(items.slice(0, 1), after, quote.suffix);
    return keys;
  }

  async dropCite(urls, keys, pos, text = "") {
    const app = this.app;
    const inDoc = keys.filter((k) => app.references.some((r) => r.id === k));
    let got = { entries: [], missing: [] };
    const ask = keys.filter((k) => !inDoc.includes(k));
    if (urls.length || ask.length) {
      try { got = await call("archive_entries_for", ask, urls); } catch { got = { entries: [], missing: [...ask, ...urls] }; }
    }
    const items = [...inDoc.map((k) => app.summary(app.references.find((r) => r.id === k), "This document")), ...got.entries];
    if (!items.length) {   // (nothing known by those keys: the text goes in as it was dragged)
      if (text) app.view.dispatch(pos == null ? app.view.state.tr.insertText(text) : app.view.state.tr.insertText(text, pos));
      return [];
    }
    // (a preprint whose published paper is known: the paper, with the notice: citeRule)
    const ruled = await this.citeRule(items);
    const cited = this.insertAt(ruled.items, pos);
    if (got.missing.length) app.flash(`Not found in your libraries: ${got.missing.join(", ")}`, 8000);
    else if (cited.length) this.saidSwapped(ruled.swaps, cited, this.lastInsert ? this.lastInsert.pos : 0);
    return cited;
  }

  // A citation pasted as text ("[@key]", archive's Copy Key): cited as a dropped one is; false when
  // the text isn't only a citation
  pasteCite(text) {
    if (!this.present) return false;
    const keys = /^\s*\[/.test(String(text || "")) ? keysOfCitationText(text) : null;   // (only "[@…]": a pasted "@name" stays words)
    if (!keys) return false;
    this.dropCite([], keys, null, text);
    return true;
  }

  // Combine: a co-author's copy had a different paper under one of this document's keys
  saidRenamed(renamed, who) {
    if (!renamed || !renamed.length) return;
    const one = (r) => `“${r.from}” was another paper in ${who || "their copy"} (${r.title || "untitled"}): it's cited as “${r.to}” now.`;
    this.notice(renamed.map(one).join(" "), [], 30000);
  }

  // References ▸ Archive Folder: the folder this document's references go in
  async tieDialog() {
    const app = this.app;
    let libs, tie;
    try { [libs, tie] = await Promise.all([call("archive_folders"), call("archive_tie", app.settings)]); } catch (e) { return message("archive", e.message); }
    if (!libs.length) {
      return message("No archive library", "There's no archive library on this computer yet. Open archive to make one; prose then searches it when you cite, and can put this document's references in one of its folders.");
    }
    const options = [];
    for (const lib of libs) {
      options.push(`<optgroup label="${esc(lib.name)}"><option value="${esc(lib.id)}|">${esc(lib.name)} (no folder)</option>`
        + lib.folders.map((f) => `<option value="${esc(lib.id)}|${esc(f.id)}">${esc(f.name)}</option>`).join("")
        + `<option value="${esc(lib.id)}|+">New folder in ${esc(lib.name)}…</option></optgroup>`);
    }
    const cur = tie ? `${tie.library}|${tie.folder || ""}` : "";
    const body = document.createElement("div");
    body.className = "archive-tie";
    body.innerHTML = `<p>What you cite in this document goes in this folder too (added to that library if it isn't in it), so the paper's references stay together in archive.</p>
      <select>${cur ? "" : '<option value="" selected>Choose a folder…</option>'}${options.join("")}</select>
      <p class="hint">${tie ? `Now: ${esc(tie.folderName || "no folder")}, ${esc(tie.libraryName)}${tie.own ? "" : " (yours only: the document's own folder is in a library you don't have)"}.` : "Not tied to a folder yet."}</p>`;
    if (cur) body.querySelector("select").value = cur;
    const choice = await openDialog({ title: "Archive Folder", body, width: 480,
      buttons: [...(app.settings.archiveFolder ? [{ label: "Untie", value: "untie" }] : []), { label: "Cancel", value: null }, { label: "Tie", value: (dlg) => dlg.querySelector("select").value, primary: true }] });
    if (!choice) return null;
    if (choice === "untie") { delete app.settings.archiveFolder; app.markDirty(); app.flash("This document isn't tied to an archive folder now"); return null; }
    let [library, folder] = choice.split("|");
    if (folder === "+") {
      const name = await ask("New Folder", "Name", app.name || "");
      if (!name) return null;
      try { folder = (await call("archive_new_folder", library, name)).id; } catch (e) { return message("Couldn't make the folder", e.message); }
    }
    app.settings.archiveFolder = { library, folder: folder || null };
    app.markDirty();
    // (what's cited already goes in too)
    const cited = app.citedReferences(app.view.state.doc);
    if (cited.length) await this.afterCite(cited);
    app.flash(`Tied to ${folder ? "the folder" : "the library"}: what you cite here goes in it`, 6000);
    return app.settings.archiveFolder;
  }

  // References ▸ Shared Library for This Paper (4.7 rule 9): made by archive's sharing, once it's there
  async sharedLibrary() {
    const app = this.app;
    const people = ((app.meta && app.meta.author) || []).map((a) => (typeof a === "string" ? a : a.name || "")).filter(Boolean);
    const ok = await openDialog({ title: "Shared Library for This Paper", width: 500,
      body: `<p>A shared archive library for “${esc(app.name)}”: its co-authors are its members, anything any of you cites goes into it as it's cited, everyone searches the same papers, and the PDFs are shared.</p>`,
      buttons: [{ label: "Not Now", value: false }, { label: "Make It", value: true, primary: true }] });
    if (!ok) return null;
    const got = await call("archive_shared_library", app.name, people).catch((e) => ({ available: false, message: e.message }));
    if (got.available === false) return message("Not available yet", got.message);
    app.settings.archiveFolder = { library: got.library.id, folder: null };
    app.markDirty();
    app.flash(`Tied to the shared library “${got.library.name}”`, 6000);
    return got;
  }

  // Settings ▸ Citation Sources: archive's part
  settingsHTML(prefs, status) {
    if (!this.present) return "";
    const st = status || { libraries: [] };
    const libs = st.libraries || [];
    const list = libs.length ? libs.map((l) => `${esc(l.name)}${l.count != null ? ` (${l.count})` : ""}`).join(", ") : "";
    const chosen = prefs.archive_library || "";
    return `<h3>archive</h3><p>${libs.length ? `Your libraries: ${list}. Searched first when you cite, whether archive is open or not.` : "No archive library on this computer. Once there is one, prose searches it first when you cite."}</p>
      <label class="check"><input type="checkbox" class="ar-source" ${prefs.archive_source === false ? "" : "checked"}> Search my archive libraries when citing (before Zotero, Paperpile and .bib files)</label>
      <label class="check"><input type="checkbox" class="ar-auto" data-was="${prefs.archive_add_auto === true ? 1 : 0}" ${prefs.archive_add_auto === true ? "checked" : ""}> When a document I open cites papers I don't have, add them to my library without asking (a notice says so, with Undo), and the keys it cites my papers by. Off, as it starts: a notice asks first, with Add Them. A paper in the library's Trash is never added again without asking.</label>
      <label class="check"><input type="checkbox" class="ar-cite-published" ${prefs.archive_cite_published === false ? "" : "checked"}> Cite the published paper when a preprint has one (when you cite, a notice says so, with Cite the Preprint Instead). Off: what you pick is cited as it is.</label>
      <label class="check"><input type="checkbox" class="ar-published-notice" ${prefs.archive_published_notice === false ? "" : "checked"}> When I open a document, tell me which preprints it cites have since been published, so I can replace them</label>
      ${libs.length > 1 ? `<label class="field">Add references from documents to <select class="ar-lib"><option value="">${esc(libs[0].name)} (the first)</option>${libs.map((l) => `<option value="${esc(l.id)}" ${l.id === chosen ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select></label>` : ""}`;
  }

  fromSettings(body) {
    const out = {};
    const src = body.querySelector(".ar-source"), auto = body.querySelector(".ar-auto"), lib = body.querySelector(".ar-lib");
    if (src) out.archive_source = src.checked;
    // (written only when changed here: a choice the person made, kept from then on: api.py prefs_set)
    if (auto && auto.checked !== (auto.dataset.was === "1")) out.archive_add_auto = auto.checked;
    const pub = body.querySelector(".ar-cite-published"), note = body.querySelector(".ar-published-notice");
    if (pub) out.archive_cite_published = pub.checked;
    if (note) out.archive_published_notice = note.checked;
    if (lib) out.archive_library = lib.value || null;
    return out;
  }
}

// The picker's status line: archive's libraries, first
export function sourceLine(status) {
  const a = status && status.archive;
  if (!a || !a.libraries || !a.libraries.length) return "";
  if (a.enabled === false) return "archive: off";
  return `archive: ${a.libraries.map((l) => l.name).join(", ")}`;
}
