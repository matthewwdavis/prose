// The citation audit in the editor (prose/refaudit.py, on labapp's verify.py): no reference reaches a
// reader unverified.
//  - A DOI an app found (labapp doifound: by the paper's title, from its PubMed record…) blocks the mark
//    until a person confirms it is the paper's, in the library app (archive ▸ Review DOIs Found by Title):
//    prose offers no confirm of its own, no Dismiss and no Keep, and reads the confirmation from the
//    person's own library before each check and export check (archivelink.py found_records: a document's
//    or a file's confirmation confirms nothing). Merge check M2 of 22 Dec 2026.
//  - References ▸ Check References: a details pass (the rules always; each DOI's record from its registry
//    when online), with progress and Stop; each reference's findings in words, Replace with the
//    Registry's Record (stored and proposed side by side, the ticked fields taken as one Undo), Dismiss,
//    Confirm These Details (what the registry can't confirm, each detail ticked by a person against the
//    source, one Undo), Approve by Hand (a source no registry knows); what passes is marked verified
//    (one Undo). A registry answer more than a day old marks nothing: the check asks to be run again.
//  - Each mark says how it was earned and what it covered: the registry confirmed every printed detail,
//    or some and a person the rest (listed), or a person all of them (by hand).
//  - The References pane: each reference's mark (from archive when cited from it; any change to what
//    prints undoes it) and the count, "127 of 127 verified" or "3 need checking", which opens the check.
//  - Exports and sending (PDF, Word, LaTeX, the submission package, Google Docs, Export References) stop
//    with the list when a cited reference isn't verified: Check References, or Export Anyway for this
//    once; Settings ▸ References switches the check off. Saving never waits for it.
//  - References that arrive (an import, a paste, a .bib) get the rules at once; what they find is said.
//  - Replacing a reference's details (Use Mine, Combine, citing it again) shows each field that would
//    change first, and asks before a verified record gives way to one that isn't.
//  - A hold a check of the paper's PDF or the publisher's page found in archive (labapp evidencehold,
//    audit rules 11) travels with the reference: prose has neither, so it shows the hold (never verified,
//    counted as needing a person, in the pane, Check References, Check for Submission and the export
//    check), says which source printed what and that archive settles it, and clears it only when the
//    person sets the finding aside, as any finding is set aside. Your library's holds are read with the
//    found DOIs' records before each check (archivelink.py held_records).
//  - Retraction Watch's list holds the mark of a paper it lists (retracted-watch, concern-watch).
//  - A pass a registry or index refused part-way (HTTP 429: it asks to be left alone for a while) says how
//    many references couldn't be asked, never as checked, and offers Check These Again.
// Every reference change here is one step of the editor's history (refsstep.js).
import { closeHistory } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { call } from "./rpc.js";
import { openDialog, message, esc } from "./dialogs.js";
import { refsChange } from "./refsstep.js";
import { supplementOf, citeLists } from "./supplement.js";
import { withoutLeftOut } from "./leaveout.js";
import { waits } from "./insession.js";

const STATUS_WORDS = { verified: "Verified", changed: "Changed since it was verified", "earlier-rules": "Verified under earlier rules: not verified until checked again",
  "doi-unconfirmed": "Not verified: its DOI was found by an app and nobody has confirmed it",
  "evidence-held": "Not verified: a check of its PDF or the publisher's page found a detail printed otherwise", unverified: "Not verified" };
const SEVERITY_WORDS = { error: "Error", warning: "Check", notice: "Note" };
const NEEDS_PERSON = "registry-cannot-confirm";   // (labapp verify.NEEDS_PERSON)
const FOUND = "doi-found-unconfirmed";   // (labapp verify.FOUND_UNCONFIRMED: a DOI an app found, nobody has confirmed)
// Where a found DOI is confirmed: the person's library app, never here (a confirmation counts only where
// their own library keeps it)
export const FOUND_VIA_WHERE = "Confirm that preprint's DOI, or this paper's own, in your library app (archive ▸ Review DOIs Found by Title), where each is shown beside the registry's record. If your library doesn't hold this paper, Add to My Library puts it there first, with how its DOI came. prose reads your confirmation from your library at the next check; nothing a file says clears it, and nothing done to the preprint does either.";
export const FOUND_WHERE = "Confirm it in your library app (archive ▸ Review DOIs Found by Title), where its record is shown beside the registry's, or take the DOI off this reference. If your library doesn't list it there, Add to My Library puts it there first, with how its DOI was found. prose doesn't confirm a found DOI itself: it reads your confirmation from your library at the next check.";
// Where a hold from the PDF or the publisher's page is settled (labapp evidencehold): archive, which has the
// PDF; prose shows it and clears it only when you set the finding aside in Check References
export const HELD_WHERE = "archive found this when it checked the paper's PDF or the publisher's page. Settle it in archive, where the PDF is (correct the reference, or set the finding aside there); prose reads that at the next check. prose has no PDFs, so it never clears a hold by itself: set it aside in Check References only once you have checked the source yourself.";
const HELD_SOURCE = { pdf: "its PDF", page: "the publisher's page" };
// "the volume (its PDF)", "the pages (the publisher's page)": what each hold is about, and which source said it
export function heldList(held) {
  return (held || []).map((h) => (h.label ? `the ${String(h.label).toLowerCase()}` : "a detail") + (HELD_SOURCE[h.kind] ? ` (${HELD_SOURCE[h.kind]})` : "")).join(", ");
}
// "2 references are held by a check of the paper's PDF or the publisher's page in archive: …"
export function heldText(n) {
  return `${n === 1 ? "One reference is" : `${n} references are`} held by a check of the paper's PDF or the publisher's page in archive: ${n === 1 ? "it isn't" : "they aren't"} verified until that is settled in archive, or you set ${n === 1 ? "it" : "each"} aside in Check References after checking the source.`;
}

// Check References' "No DOI" row (app.js renderRefHealth; refcheck.find_doi): the record Crossref has
// for the reference's title, shown beside the reference (its title, authors, journal, year) with the
// question whether it is this paper. "It's This Paper: Add the DOI" is the person's confirmation for
// that one reference, so the DOI goes in as theirs, with no record of a found DOI (labapp doifound;
// cross-app check of 22 Dec 2026, S5). who, title: the reference's own, as the row shows them.
export function doiCandidateText(is, who, title) {
  const cand = [is.title ? `“${String(is.title).replace(/<[^>]+>/g, "")}”` : "", is.authors || "", is.journal || "", is.year ? `(${is.year})` : ""].filter(Boolean).join(", ").replace(/, \(/, " (");
  return `<b>No DOI:</b> ${esc(who)} ${esc(title)}. Crossref has ${esc(is.doi)} for a paper of that title${cand ? `: ${esc(cand)}` : ""}. Is it this paper?`;
}
export const DOI_ACCEPT = "It's This Paper: Add the DOI";

// Check References' row for a cited preprint whose own DOI an app found and nobody has confirmed
// (refcheck.py "published-held"; cross-app re-check N1): its published version isn't offered (no Use
// the Published Version, not in Update All), and the row says why and what to do (is.held: labapp
// preprints.HELD). who, title: the reference's own, as the row shows them.
export function publishedHeldText(is, who, title) {
  return `<b>Published version not offered:</b> the preprint ${esc(who)} ${esc(title)}. ${esc(is.held || "")}`;
}
// The rows Use the Published Version and Update All act on: "published" only, never "published-held"
export const offersPublished = (is) => is.kind === "published";

export const STYLE = `
.refaudit .ra-summary { margin: 0 0 8px; }
.refaudit .ra-list { max-height: 52vh; overflow: auto; }
.refaudit .ra-ref { border-top: 1px solid var(--line, #ddd); padding: 6px 0; }
.refaudit .ra-head { font-size: 13px; }
.refaudit .ra-status { font-size: 11px; margin-left: 6px; padding: 0 5px; border-radius: 3px; background: #eee; }
.refaudit .ra-status.verified { background: #e3f1e5; }
.refaudit .ra-status.changed, .refaudit .ra-status.unverified { background: #fbeedd; }
.refaudit ul.ra-findings { margin: 4px 0 4px 18px; padding: 0; font-size: 12px; }
.refaudit li.sev-error b { color: #b3261e; }
.refaudit li.sev-warning b { color: #8a5a00; }
.refaudit li.ra-dismissed { opacity: .6; }
.refaudit .ra-buttons button, .refaudit li button { font-size: 11px; margin-left: 6px; }
.refaudit .ra-listfind { font-size: 12px; margin: 2px 0; }
.ra-table { border-collapse: collapse; width: 100%; font-size: 12px; }
.ra-table th, .ra-table td { border-bottom: 1px solid var(--line, #ddd); padding: 4px 6px; text-align: left; vertical-align: top; }
.ra-table td.ra-new { background: #eef6ee; }
.ra-table td.ra-old { background: #fbf1f0; }
.ra-table b.ra-diff { background: rgba(255, 214, 102, .45); border-radius: 2px; }
.ra-table tr.ra-alt td { border-top: 0; }
.refaudit .ra-lists { margin: 4px 0 2px; }
.ra-warn { color: #8a5a00; font-size: 12px; }
.ra-gate li { margin: 2px 0; font-size: 12px; }
.rp-verify { font-size: 11px; margin-top: 2px; }
.rp-verify.verified { color: #2e6b36; }
.rp-verify.changed, .rp-verify.unverified, .rp-verify.evidence-held { color: #8a5a00; }
.rp-count { display: inline-block; margin: 6px 12px 2px; font-size: 12px; border: 0; background: none; padding: 0; text-decoration: underline; cursor: pointer; color: inherit; }
.rp-count.attention { color: #8a5a00; font-weight: 600; }
.rp-names { font-size: 12px; display: block; margin: 2px 12px 6px; }
`;

const plainTitle = (r) => String((r && r.title) || "").replace(/<[^>]+>/g, "");
export function who(r, key) {
  const a = ((r && r.author) || [])[0] || {};
  const y = r && r.issued && r.issued["date-parts"] ? r.issued["date-parts"][0][0] : "";
  return `${a.family || a.literal || (r && r.title ? plainTitle(r).slice(0, 40) : key)} ${y}`.trim();
}

const STALE = "its registry's answer is more than a day old: check it again";
const SOURCES = { crossref: "Crossref", datacite: "DataCite", biorxiv: "bioRxiv", medrxiv: "medRxiv" };
const sourceName = (s) => SOURCES[String(s || "").toLowerCase()] || s;
// The second index's name (labapp secondindex's sources)
const INDEX_NAMES = { europepmc: "Europe PMC", pubmed: "PubMed", biorxiv: "bioRxiv", medrxiv: "medRxiv" };
const day = (t) => String(t || "").slice(0, 10);

// How a mark was earned and what it covered, in words (refaudit.mark_view): {words, detail}: detail
// names the details the registry confirmed and those a person did (the References pane's tooltip)
export function markWords(st) {
  const s = st.status;
  if (st.foundVia) {   // (a paper reached through a preprint whose own found DOI nobody confirmed: refaudit.preprint_label)
    return { words: `Not verified: it is linked as the published version of the preprint ${st.foundVia}, whose own DOI nobody has confirmed`,
      detail: FOUND_VIA_WHERE };
  }
  if (st.foundUnconfirmed || s === "doi-unconfirmed") {
    return { words: `Not verified: its DOI was found ${st.foundBy || "by an app"} and nobody has confirmed it is this paper's`, detail: FOUND_WHERE };
  }
  if ((st.evidenceHeld && st.evidenceHeld.length) || s === "evidence-held") {
    // (a hold from the PDF or the page, carried from archive: which detail, which source, and where it's settled)
    const what = heldList(st.evidenceHeld);
    return { words: `Not verified: archive's check found ${what || "a detail"} printed otherwise`, detail: HELD_WHERE };
  }
  if (s !== "verified") {
    if (st.old) return { words: "Not verified: its mark was made before every printed detail had to be confirmed", detail: "Check References marks it again" };
    if (st.olderRules || s === "earlier-rules") return { words: "Not verified: its mark was made under older checking rules", detail: "Check References checks it again under today's" };
    return { words: STATUS_WORDS[s] || s, detail: "" };
  }
  const src = sourceName(st.registry && st.registry.source) || "its registry";
  // (a mark of format 3 names the second index that agreed with the registry: labapp audit rules 8; one
  // of format 4 its record's source too, "Europe PMC (PubMed)": rules 9)
  const index = st.second && st.second.source ? (st.second.name || INDEX_NAMES[st.second.source] || st.second.source) : "";
  const who = st.by ? `, ${st.by}` : "";
  const reg = (st.registryFields || []).join(", "), mine = (st.personFields || []).join(", ");
  if (st.how === "hand") return { words: `Verified by hand (${st.by || "a person"}${st.when ? `, ${day(st.when)}` : ""})`, detail: `Every printed detail checked against the source by ${st.by || "a person"}${st.note ? `: ${st.note}` : ""}${mine ? ` (${mine})` : ""}` };
  if (index) {
    if (st.how === "audit+hand") return { words: `Verified: the two indexes confirmed ${st.registryFields.length}, ${st.by || "a person"} confirmed ${st.personFields.length} (${mine})`, detail: `${src}'s record${st.registry && st.registry.fetched ? ` of ${day(st.registry.fetched)}` : ""} and ${index} both confirmed: ${reg}. Checked against the source by ${st.by || "a person"}${st.note ? ` (${st.note})` : ""}: ${mine}.` };
    return { words: `Verified: the two indexes agree (${src}'s record and ${index}, ${day((st.registry && st.registry.fetched) || st.when)}${who})`, detail: `${src} and ${index} both confirmed every printed detail: ${reg}.` };
  }
  if (st.how === "audit+hand") return { words: `Verified: ${src} confirmed ${st.registryFields.length}, ${st.by || "a person"} confirmed ${st.personFields.length} (${mine})`, detail: `${src}'s record${st.registry && st.registry.fetched ? ` of ${day(st.registry.fetched)}` : ""} confirmed: ${reg}. Checked against the source by ${st.by || "a person"}${st.note ? ` (${st.note})` : ""}: ${mine}.` };
  return { words: `Verified against ${src}'s record (${day((st.registry && st.registry.fetched) || st.when)}${who})`, detail: `${src} confirmed every printed detail: ${reg}.` };
}

// What an export prints, read once (last check N1), so the export check checks exactly the references
// the export is handed: this document's cited ones (what's left out isn't printed: leaveout.js) and, for
// an export that prints it, a linked supplement read fresh from its own file with only the references its
// text cites and this document doesn't (that file's own records). {mainDoc, main, linked: null | {got,
// suppDoc, refs, file}, references (main, then linked.refs: what the export is handed), error: words
// when a linked supplement can't be read (the export stops: printing without it, or an older copy, would
// print what wasn't checked)}. withAssets: the supplement's figures copied in for the export.
// Records kept under one key more than once, the copies differing (a file edited outside prose: prose
// never makes them): [{id, copies}] (merge check S2). Copies alike aren't (oneEach keeps one).
export function duplicateRecords(records) {
  const by = new Map();
  for (const r of records || []) if (r && r.id) by.set(r.id, [...(by.get(r.id) || []), r]);
  const out = [];
  for (const [id, copies] of by) if (new Set(copies.map((c) => JSON.stringify(c))).size > 1) out.push({ id, copies });
  return out;
}

// One record per key (the first, where the copies are alike)
export function oneEach(records) {
  const seen = new Set();
  return (records || []).filter((r) => !(r && r.id && seen.has(r.id)) && (!r || !r.id || seen.add(r.id)));
}

// What an export says when a printed key holds two different records
export function dupesText(dupes, file = null) {
  const keys = dupes.map((d) => `“${d.id}”`);
  const where = file ? `the supplement's own file, “${file}”,` : "this document";
  return `${where[0].toUpperCase()}${where.slice(1)} holds two different records under ${keys.length === 1 ? "the key" : "the keys"} ${keys.join(", ")} (a file edited outside prose), so prose can't tell which one ${keys.length === 1 ? "its citations mean" : "each key's citations mean"}, and nothing was made. Choose the record to keep${file ? " in that file (open it: prose asks which)" : ""}, then export again.`;
}

// A found DOI's record as the person's own library keeps it (archivelink.py found_records), for records
// that aren't this document's (a linked supplement's own): copies, the file left as it is; [] when
// none changes, or no answer (each keeps its own, which a file's confirmation never makes confirmed).
// And the holds from the PDF or the page their library references carry (held_records: only ever joined)
export async function withFoundRecords(records) {
  let got = null, held = null;
  try { got = await call("archive_found", records); } catch { got = null; }
  try { held = await call("archive_held", records); } catch { held = null; }
  if ((!got || typeof got !== "object") && (!held || typeof held !== "object")) return records;
  const has = (o, k) => o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k);
  return records.map((r) => {
    if (!r || !r.id || (!has(got, r.id) && !has(held, r.id))) return r;
    const out = { ...r };
    if (has(got, r.id)) { if (got[r.id] == null) delete out._archive_doi_found; else out._archive_doi_found = got[r.id]; }
    if (has(held, r.id) && held[r.id]) out._archive_evidence_held = held[r.id];
    return out;
  });
}

export async function printedParts(app, { supplement = true, withAssets = false } = {}) {
  // (a found DOI's record as your library keeps it, on this document's copies first: archivelink.js)
  if (app.archive && app.archive.syncFound) await app.archive.syncFound();
  const mainDoc = withoutLeftOut(app.view.state.doc).doc;
  // (the records as they are now, these very objects: a change made while the supplement's file is read
  // is in neither what's checked nor what's printed (merge check S1); one record per key, two that
  // differ stopping the export (S2))
  const mainAll = app.citedReferences(mainDoc);
  const main = oneEach(mainAll);
  const out = { mainDoc, main, linked: null, references: [...main], error: null, dupes: [] };
  const twice = duplicateRecords(mainAll);
  if (twice.length) {
    out.dupes = twice.map((d) => ({ ...d, where: null }));
    out.error = dupesText(twice);
    return out;
  }
  const s = supplement ? supplementOf(mainDoc) : null;
  if (!s || !s.linked) return out;
  const got = await Promise.resolve(app.readLinkedSupplement(withAssets)).catch(() => null);
  if (!got || !got.doc) {
    out.error = `prose couldn't read the supplement's own file, “${s.node.attrs.file}”, beside this document, so its references couldn't be checked and nothing was made. If it was moved or renamed, move it back beside this document, then try again.`;
    return out;
  }
  const suppDoc = withoutLeftOut(got.doc).doc;
  const mainCites = citeLists(mainDoc).main;
  const here = new Set(main.map((r) => r.id));
  const own = citeLists(suppDoc).supp.filter((k) => !mainCites.includes(k) && !here.has(k));
  const records = (got.references || []).filter((r) => r && r.id);
  const theirs = duplicateRecords(records.filter((r) => own.includes(r.id)));
  if (theirs.length) {
    out.dupes = theirs.map((d) => ({ ...d, where: got.file || s.node.attrs.file }));
    out.error = dupesText(theirs, got.file || s.node.attrs.file);
    return out;
  }
  // (its found DOIs' records as your library keeps them: the copies checked and handed on; its file unchanged)
  const refs = await withFoundRecords(own.map((k) => records.find((r) => r.id === k)).filter(Boolean));
  out.linked = { got, suppDoc, refs, file: got.file || s.node.attrs.file };
  out.references = [...main, ...refs];
  return out;
}

// "2 references have a DOI an app found that nobody has confirmed: …"
export function foundText(n) {
  return `${n === 1 ? "One reference has" : `${n} references have`} a DOI an app found that nobody has confirmed is the paper's: ${n === 1 ? "it isn't" : "they aren't"} verified until you confirm ${n === 1 ? "it" : "each"} in your library app (archive ▸ Review DOIs Found by Title).`;
}

// What a pass couldn't ask (refaudit.unasked): {text, keys} for the references still cited, or null. at:
// when the pass ended (a refused service is left alone for `pause` minutes from then at most)
export function unaskedText(ua, cited, at = null) {
  if (!ua) return null;
  const here = new Set(cited || []);
  const reg = (ua.registry || []).filter((k) => here.has(k)), second = (ua.second || []).filter((k) => here.has(k));
  if (!reg.length && !second.length) return null;
  const n = reg.length, m = second.length;
  const svc = (ua.refused || []).length ? ua.refused.join(" and ") : "";
  const when = svc && at ? new Date(at + (ua.pause || 30) * 60000).toTimeString().slice(0, 5) : "";
  const why = svc ? `${svc} refused further requests part-way (it asks to be left alone for a while)` : "the service couldn't be reached";
  const parts = [];
  if (n) parts.push(`${n === 1 ? "One reference" : `${n} references`} couldn't be asked: ${why}, so ${n === 1 ? "it wasn't" : "they weren't"} checked against ${n === 1 ? "its" : "their"} registry, and ${n === 1 ? "it isn't" : "none of them is"} marked verified.`);
  if (m) parts.push(`For ${m === 1 ? "one more" : `${m} more`}, the second index couldn't be asked${!n && svc ? ` (${why})` : ""}, so ${m === 1 ? "it" : "they"} can't be verified from the indexes alone.`);
  if (svc) parts.push(`prose leaves ${svc} alone for ${ua.pause || 30} minutes after a refusal: check ${n + m === 1 ? "it" : "them"} again after about ${when}${(ua.refused || []).length ? ", or once archive's own checks have finished" : ""}.`);
  return { text: parts.join(" "), keys: [...reg, ...second] };
}

export class RefAudit {
  constructor(app) {
    this.app = app;
    this.reports = {};        // (key: the last audit's report of that reference)
    this.listFindings = [];   // (the list's own: one journal written two ways, one DOI twice)
    this.state = { by_key: {}, summary: null };
    this.seen = new Set();
    this.lastRun = null;
    // (the self-test's other checks export and import freely: it sets this, and its own citation-audit
    // checks clear it; nothing else does)
    this.quiet = false;
    if (typeof document !== "undefined") {
      const style = document.createElement("style");
      style.textContent = STYLE;
      document.head.appendChild(style);
    }
  }

  // A document opened: what it had when opened is no arrival (an opened file's references), what an
  // import brings is (no file yet)
  reset(path) {
    this.reports = {};
    this.listFindings = [];
    this.state = { by_key: {}, summary: null };
    this.lastRun = null;
    this.seen = new Set(path ? (this.app.references || []).map((r) => r.id) : []);
    this.refresh();
  }

  cited() {
    const keys = this.app.citedKeys(this.app.view.state.doc);
    return (this.app.references || []).filter((r) => keys.has(r.id));
  }

  me() { return this.app.prefs.user_name || "prose"; }

  // The marks and the count (the cited references), and references that arrived since, audited
  async refresh() {
    const cited = this.cited();
    try { this.state = await call("refaudit_state", cited); } catch { return; }
    this.app.refPane?.render?.();
    if (this.app.checkPane?.visible) this.app.checkPane.soon();   // (Check for Submission counts them too: check.js)
    await this.arrivals();
  }

  refreshSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), 300);
  }

  status(key) { return (this.state.by_key[key] || {}).status || "unverified"; }

  // The References pane's count: "127 of 127 verified", or "3 need checking" (it opens the check)
  countHTML() {
    const s = this.state.summary;
    if (!s || !s.total) return "";
    const attention = s.need_checking > 0;
    const words = attention ? `${s.attentionText} (${s.lineText})` : s.lineText;
    const how = s.waysText ? ` Verified: ${s.waysText}.` : "";
    const old = (s.old ? ` ${s.old === 1 ? "One mark was" : `${s.old} marks were`} made before every printed detail had to be confirmed: ${s.old === 1 ? "it no longer counts" : "they no longer count"}.` : "")
      + (s.olderRules ? ` ${s.olderRules === 1 ? "One mark was" : `${s.olderRules} marks were`} made under older checking rules: ${s.olderRules === 1 ? "it doesn't count" : "they don't count"} until checked again.` : "")
      + (s.foundUnconfirmed ? ` ${foundText(s.foundUnconfirmed)}` : "")
      + (s.evidenceHeld ? ` ${heldText(s.evidenceHeld)}` : "");
    return `<button type="button" class="rp-count${attention ? " attention" : ""}" title="${esc(`References ▸ Check References: each reference against its registry's record.${how}${old}`)}">${esc(words)}</button>`;
  }

  markHTML(key) {
    const st = this.state.by_key[key];
    if (!st) return "";
    const s = st.status;
    const { words, detail } = markWords(st);
    const rep = this.reports[key];
    const open = rep ? (rep.findings || []).filter((f) => !f.dismissed) : [];
    const first = s !== "verified" && open.length ? `: ${open[0].text}` : (s !== "verified" && rep && rep.registry_stale ? `: ${STALE}` : "");
    return `<div class="rp-verify ${esc(s)}"${detail ? ` title="${esc(detail)}"` : ""}>${esc(words + first)}</div>`;
  }

  // One step of the editor's history: the references with these keys given these records
  commit(changes, flash = "") {
    const app = this.app;
    const tr = refsChange(app.view.state, app.references, changes);
    if (!tr) return false;
    app.rawDispatch(closeHistory(tr).setMeta(suggestChangesKey, { skip: true }));
    if (flash) app.flash(flash, 5000);
    return true;
  }

  // References that came in since the document was opened: the rules at once (no network); what they
  // find is said, and the export check lists them until they're checked
  async arrivals() {
    const fresh = (this.app.references || []).filter((r) => r && r.id && !this.seen.has(r.id));
    if (!fresh.length) return;
    for (const r of fresh) this.seen.add(r.id);
    let got;
    try { got = await call("refaudit_quick", fresh); } catch { return; }
    let bad = 0;
    for (const rep of got.reports || []) {
      this.reports[rep.key] = rep;
      if ((rep.findings || []).some((f) => !f.dismissed && f.severity !== "notice")) bad += 1;
    }
    this.app.refPane?.render?.();
    if (!bad || this.quiet) return;
    const text = `${bad === 1 ? "A reference that came in has" : `${bad} references that came in have`} details to check before ${bad === 1 ? "it reaches" : "they reach"} a reader: References ▸ Check References.`;
    this.app.flash(text, 10000);
    this.lastArrivalNotice = text;
  }

  // ---------------------------------------------------------------------------------------------
  // The details pass, in Check References' dialog (body: its element). Resolves when done or stopped.
  // The dialog's other buttons (Add the DOI, Use the Published Version) and Undo may change references
  // while it runs: what it finds is written only as the references are when it ends (finishPass), and
  // a reference whose DOI it never asked is checked again in a pass of its own (at most twice more).
  // only: the keys to check (Check These Again, for those a refused or unreachable service left unasked)
  async run(body, online = true, only = null) {
    const box = body.querySelector(".ra-details");
    // (a found DOI's record as your library keeps it: a confirmation made there since is read now)
    if (this.app.archive && this.app.archive.syncFound) await this.app.archive.syncFound();
    let items = this.cited();
    if (Array.isArray(only)) items = items.filter((r) => only.includes(r.id));
    box.innerHTML = `<p class="ra-progress">Checking the details of ${items.length} reference${items.length === 1 ? "" : "s"}${online ? ` against their registries (Crossref, DataCite, bioRxiv)${this.app.prefs && this.app.prefs.secondIndex === false ? "" : " and a second index (Europe PMC, PubMed)"}` : ""}… <button type="button" class="ra-stop">Stop</button></p><div class="ra-out"></div>`;
    let first = null, stopped = false, left = [];
    // (what a refused or unreachable service left unasked, over every round: said, never as checked)
    const unasked = { registry: new Set(), second: new Set(), refused: new Set(), pause: 30 };
    let watch = null;
    this.stopAsked = false;
    for (let round = 0; round < 3 && items.length; round++) {
      // (Stop, or Check References closed, between two rounds: no more asked of the registries)
      if (round > 0 && (this.stopAsked || !box.isConnected)) { stopped = true; break; }
      const res = await this.pass(box, items, online);
      if (!res) return null;
      if (!res.complete) stopped = true;
      if (res.unasked) {
        for (const k of res.unasked.registry || []) unasked.registry.add(k);
        for (const k of res.unasked.second || []) unasked.second.add(k);
        for (const n of res.unasked.refused || []) unasked.refused.add(n);
        unasked.pause = res.unasked.pause || unasked.pause;
      }
      watch = watch || res.watch || null;
      left = await this.finishPass(items, res, online, round === 0);
      first = first || res;
      if (left === null) {   // (its results couldn't be written: said, and nothing marked)
        this.app.flash("The check's results couldn't be written, so nothing was marked verified: Check References again", 10000);
        stopped = true;
        left = [];
        break;
      }
      if (stopped || !left.length) break;
      items = this.cited().filter((r) => left.includes(r.id));
    }
    if (left.length && !stopped) this.app.flash(`${left.length === 1 ? "A reference" : `${left.length} references`} changed while ${left.length === 1 ? "it was" : "they were"} checked: Check References again`, 8000);
    this.lastRun = { at: Date.now(), online, complete: !stopped, watch,
      unasked: online ? { registry: [...unasked.registry], second: [...unasked.second].filter((k) => !unasked.registry.has(k)), refused: [...unasked.refused], pause: unasked.pause } : null };
    await this.refresh();
    this.render(box, stopped);
    return first;
  }

  // One pass over these references: its result, or null (said in the dialog)
  async pass(box, items, online) {
    const settings = this.app.settings ? { journal: this.app.settings.journal, journalNames: this.app.settings.journalNames } : null;
    let job;
    try { job = await call("refaudit_start", items, online !== false, settings); } catch (e) { box.querySelector(".ra-progress").textContent = `The check couldn't start: ${e.message}`; return null; }
    this.job = job;
    const stop = box.querySelector(".ra-stop");
    if (stop) stop.onclick = () => { this.stopAsked = true; call("refaudit_stop", job).catch(() => {}); };
    let st;
    for (;;) {
      st = await call("refaudit_poll", job).catch((e) => ({ finished: true, error: e.message }));
      if (st.finished) break;
      const p = box.querySelector(".ra-progress");
      if (p && p.firstChild) p.firstChild.textContent = `Checking the details: ${st.done} of ${st.total}… `;
      await new Promise((r) => setTimeout(r, 300));
    }
    this.job = null;
    if (st.error || !st.result) { box.querySelector(".ra-progress").textContent = `The details check didn't finish: ${st.error || "no result"}`; return null; }
    return st.result;
  }

  // A pass's results written as the references are now (refaudit.settle): its reports kept, each
  // reference that still prints as the pass read it marked (only its mark changes; one Undo), one
  // changed meanwhile audited again or left for another pass. whole: the pass was over every cited
  // reference (its list findings are the list's). Resolves to the keys to check again; null when its
  // results couldn't be written (refaudit_settle failed: nothing marked, the caller says so)
  async finishPass(items, res, online, whole = true) {
    const now = this.cited();
    const got = await call("refaudit_settle", items, now, res.reports, this.me(), online !== false).catch(() => null);
    if (!got || !Array.isArray(got.marks)) return null;
    for (const rep of res.reports) if (!Object.prototype.hasOwnProperty.call(got.reports, rep.key)) this.reports[rep.key] = rep;
    for (const [key, rep] of Object.entries(got.reports)) { if (rep) this.reports[key] = rep; else delete this.reports[key]; }
    if (whole) this.listFindings = res.list_findings || [];
    // (a reference changed again since settle read it: not marked now, checked again)
    const was = Object.fromEntries(now.map((r) => [r.id, JSON.stringify(r)]));
    const ok = got.marks.filter((m) => { const r = this.record(m.key); return r && JSON.stringify(r) === was[m.key]; });
    if (ok.length) this.commit(Object.fromEntries(ok.map((m) => [m.key, m.record])));
    const late = got.marks.filter((m) => !ok.includes(m) && this.record(m.key)).map((m) => m.key);
    return [...new Set([...(got.again || []), ...late])];
  }

  // The details pass's results: the count, the list's own findings, then each reference not verified
  render(box, stopped = false) {
    const app = this.app;
    const items = this.cited();
    const s = this.state.summary || {};
    const rows = [];
    for (const r of items) {
      const rep = this.reports[r.id];
      const st = this.status(r.id);
      const findings = rep ? [...(rep.findings || []), ...(rep.suggestions || [])] : [];
      const open = findings.filter((f) => !f.dismissed);
      if (st === "verified" && !open.length) continue;
      // (a DOI an app found: confirmed in the library app only; no Dismiss, no Keep: archivelink.py found_records)
      const known = app.archive && app.archive.state && app.archive.state.known ? app.archive.state.known[r.id] : null;
      const button = (f) => f.id === FOUND
        ? ` <span class="note ra-found-where">${esc(f.found_by === "preprint" ? FOUND_VIA_WHERE : FOUND_WHERE)}</span>${app.archive && app.archive.present ? ` <button type="button" data-act="found-add" title="This reference, with how its DOI was found, put in your library (on its reference there, or added), where Review DOIs Found by Title lists it for you to confirm">Add to My Library</button>` : ""}${known ? ` <button type="button" data-act="show-archive" title="archive, at this reference">Show in archive</button>` : ""}`
        : f.fixFirst
        ? ` <span class="note">Setting this aside can't verify it: correct the reference where it comes from (its library), or take the registry's details, then check it again.</span>`
        : f.id === NEEDS_PERSON
        ? ` <button type="button" data-act="confirm" title="You check each of these details against the source (the paper, the page, the report); nothing is ticked for you">Confirm These Details…</button>`
        : f.carried
        ? ` <button type="button" data-act="dismiss" data-sig="${esc(f.sig)}" title="${esc(HELD_WHERE)}">Set Aside</button>${known ? ` <button type="button" data-act="show-archive" title="archive, at this reference, where the PDF is">Show in archive</button>` : ""}`
        : ` <button type="button" data-act="dismiss" data-sig="${esc(f.sig)}" title="${f.listsShown ? "Keep this document's whole author list, as shown beside the registry's: only once you have checked it against the source" : "Keep this reference's details as they are: this finding is set aside while they stay the same"}">Dismiss</button>`;
      // (an author list that doesn't align with the registry's: both whole lists shown before anyone keeps theirs)
      const lists = (f) => f.listsShown ? `<table class="ra-table ra-lists"><thead><tr><th>Authors in this document</th><th>The registry's</th></tr></thead><tbody><tr><td class="ra-old">${f.listsShown.stored || "<i>none</i>"}</td><td class="ra-new">${f.listsShown.registry || "<i>none</i>"}</td></tr></tbody></table>` : "";
      let lis = findings.map((f) => `<li class="sev-${esc(f.severity)}${f.dismissed ? " ra-dismissed" : ""}"><b>${esc(f.suggestion ? "Suggestion" : (SEVERITY_WORDS[f.severity] || f.severity))}:</b> ${esc(f.text)}${f.dismissed ? (f.id === NEEDS_PERSON ? " (confirmed)" : " (dismissed)") : button(f)}${f.dismissed ? "" : lists(f)}</li>`).join("");
      if (rep && rep.registry_stale && st !== "verified") lis += `<li class="sev-warning"><b>Check:</b> ${esc(STALE)}</li>`;
      const reg = rep ? rep.registry_status : null;
      // (labapp's words for the registry's status, verify.REGISTRY_STATUS: "Differs from the registry: kept by hand", never "agrees")
      const regWords = [(rep && rep.registry_label) || (rep ? "" : "Not checked yet"), (rep && rep.second_label) || ""].filter(Boolean).join(" · ");
      // (a found DOI nobody has confirmed: its registry's record may be another paper's, so only a rule's
      // proposal is offered (refaudit.rows), and no approval by hand until the DOI is confirmed)
      const foundOpen = findings.some((f) => f.id === FOUND && !f.dismissed);
      const fixable = rep && findings.some((f) => !f.dismissed && f.change && !(foundOpen && f.kind === "registry"));
      // (Approve by Hand: a source no registry knows; one its registry knows goes through Confirm These Details)
      const handable = rep && !foundOpen && (reg === "no-doi" || reg === "not-found") && !findings.some((f) => f.id === NEEDS_PERSON && !f.dismissed);
      rows.push(`<div class="ra-ref" data-key="${esc(r.id)}"><div class="ra-head"><b>${esc(who(r, r.id))}</b> ${esc(plainTitle(r).slice(0, 120))} <span class="ra-status ${esc(st)}">${esc(STATUS_WORDS[st])}</span> <span class="note">${esc(regWords)}</span></div>
        ${lis ? `<ul class="ra-findings">${lis}</ul>` : ""}
        <div class="ra-buttons">${fixable ? `<button type="button" data-act="replace">Replace with the Registry's Record…</button>` : ""}${handable ? `<button type="button" data-act="approve" title="You read the source (the paper, the page, the report) and these details are right">Approve by Hand…</button>` : ""}<button type="button" data-act="goto">Go To</button></div></div>`);
    }
    const list = this.listFindings.map((f) => `<p class="ra-listfind"><b>${esc(SEVERITY_WORDS[f.severity] || "Note")}:</b> ${esc(f.text)}</p>`).join("");
    const stale = items.filter((r) => this.reports[r.id] && this.reports[r.id].registry_stale && this.status(r.id) !== "verified").length;
    const unasked = unaskedText(this.lastRun && this.lastRun.unasked, items.map((r) => r.id), this.lastRun && this.lastRun.at);
    box.innerHTML = `<p class="ra-summary"><b>${esc(s.lineText || "")}</b>${s.need_checking ? `; ${esc(s.attentionText)}` : ""}.${s.waysText ? ` Verified: ${esc(s.waysText)}.` : ""}${s.old ? ` ${s.old === 1 ? "One reference's mark was" : `${s.old} references' marks were`} made before every printed detail had to be confirmed: ${s.old === 1 ? "it is" : "they are"} checked again.` : ""}${s.olderRules ? ` ${s.olderRules === 1 ? "One reference's mark was" : `${s.olderRules} references' marks were`} made under older checking rules: ${s.olderRules === 1 ? "it is" : "they are"} checked again.` : ""}${s.foundUnconfirmed ? ` ${esc(foundText(s.foundUnconfirmed))}` : ""}${s.evidenceHeld ? ` ${esc(heldText(s.evidenceHeld))}` : ""}${stopped ? " Stopped before the end: the rest weren't checked." : ""}${this.lastRun && !this.lastRun.online ? " Offline: the registries weren't asked, so nothing new could be marked verified." : ""}${this.lastRun && this.lastRun.online && this.lastRun.watch === "unavailable" ? " The Retraction Watch list couldn't be read, so a paper it lists couldn't be held here (each registry's own retraction notices were read)." : ""}</p>
      ${unasked ? `<p class="ra-warn ra-unasked">${esc(unasked.text)} <button type="button" class="ra-retry">Check These Again</button></p>` : ""}
      ${stale ? `<p class="ra-warn">The registries' answers for ${stale === 1 ? "one reference are" : `${stale} references are`} more than a day old, too old to mark ${stale === 1 ? "it" : "them"} verified. <button type="button" class="ra-again">Check Again</button></p>` : ""}
      ${list}<div class="ra-list">${rows.join("") || "<p>Every reference cited is verified.</p>"}</div>`;
    const again = box.querySelector(".ra-again");
    if (again) again.onclick = () => this.run(box.parentElement, true);
    const retry = box.querySelector(".ra-retry");
    if (retry) retry.onclick = () => this.run(box.parentElement, true, unasked.keys);
    box.querySelectorAll(".ra-ref button").forEach((b) => {
      b.onclick = async () => {
        const key = b.closest(".ra-ref").dataset.key;
        b.disabled = true;
        try {
          if (b.dataset.act === "goto") app.goToCitation(key);
          else if (b.dataset.act === "dismiss") await this.dismiss(key, b.dataset.sig);
          else if (b.dataset.act === "replace") await this.replaceDialog(key);
          else if (b.dataset.act === "approve") await this.approveDialog(key);
          else if (b.dataset.act === "confirm") await this.confirmDialog(key);
          else if (b.dataset.act === "show-archive") await this.showInArchive(key);
          else if (b.dataset.act === "found-add") await this.foundAdd(key);
        } finally { b.disabled = false; }
        if (b.dataset.act !== "goto" && b.dataset.act !== "show-archive") this.render(box);
      };
    });
  }

  record(key) { return (this.app.references || []).find((r) => r.id === key); }

  // archive brought forward at this reference (a found DOI is confirmed there: Review DOIs Found by Title)
  async showInArchive(key) {
    const k = this.app.archive && this.app.archive.state ? this.app.archive.state.known[key] : null;
    if (!k) return;
    const got = await call("archive_show", k.library, k.id).catch((e) => ({ ok: false, error: e.message }));
    if (!got.ok) await message("Couldn't show it in archive", got.error || "archive didn't answer.");
  }

  // Add to My Library, the way out for a DOI an app found that your library can't confirm yet
  // (archivelink.py found_add; cross-app check S2 of 22 Dec 2026): the record of how it came put where
  // you confirm it (archive ▸ Review DOIs Found by Title), on this same reference in your library or with
  // the reference added, and this copy linked to it. Says what comes next; Undo takes the library's step back.
  async foundAdd(key) {
    const app = this.app, rec = this.record(key);
    if (!rec) return null;
    const got = await call("archive_found_add", rec, app.settings, app.name).catch((e) => ({ error: e.message }));
    if (got.error) { this.said = got.error; await message("Couldn't put it in your library", got.error); return got; }
    // (linked, as a citation from that library is: a step of the editor's history, so Undo takes the link
    // back with the library's own Undo on the notice; re-check m-b)
    if (got.link && !rec._archive) this.commit({ [key]: { ...rec, _archive: got.link } });
    const archive = app.archive;
    if (archive && archive.state) archive.state.known[key] = { library: got.library, id: got.id, how: "added", libraryName: got.libraryName || "", refKey: "" };
    const where = got.libraryName ? `“${got.libraryName}”` : "your library";
    const next = "Confirm its DOI there (archive ▸ Review DOIs Found by Title); prose reads your confirmation at the next check.";
    this.said = got.how === "confirmed" ? `Its DOI is confirmed in ${where}: Check References again to see it.`
      : got.how === "waiting" ? `${where} already lists it. ${next}`
      : got.how === "took" ? `Its reference in ${where} now holds how its DOI was found. ${next}`
      : `Added to ${where}, with how its DOI was found. ${next}`;
    const buttons = [{ label: "Show in archive", run: () => this.showInArchive(key) }];
    if (got.undo) buttons.push({ label: "Undo", run: async () => {
      const back = await call("archive_undo", got.undo).catch((e) => ({ error: e.message }));
      // (the copy's link to a reference that is gone taken off too)
      const now = this.record(key);
      if (!back.error && got.link && now && now._archive && now._archive.id === got.link.id) {
        const { _archive, ...rest } = now;
        this.commit({ [key]: rest });
      }
      archive?.notice?.(back.error || "Your library is as it was.", [], 6000);
    } });
    if (archive && archive.notice) archive.notice(this.said, buttons, 30000);
    else app.flash(this.said, 10000);
    if (archive && archive.syncFound) await archive.syncFound();
    return got;
  }

  async dismiss(key, sig) {
    const rec = this.record(key), rep = this.reports[key];
    if (!rec || !rep) return;
    const got = await call("refaudit_dismiss", rec, rep, sig, this.me(), "").catch((e) => ({ error: e.message }));
    if (got.error) return message("Couldn't dismiss it", got.error);
    this.reports[key] = got.report;
    this.commit({ [key]: got.record });
    await this.refresh();
  }

  // Replace with the Registry's Record: each field a finding proposes a value for, this document's
  // value beside the proposed one; only the ticked fields are taken (one Undo)
  async replaceDialog(key) {
    const rec = this.record(key), rep = this.reports[key];
    if (!rec || !rep) { this.said = "Check this reference again first"; this.app.flash(this.said); return false; }
    let rows;
    try { rows = await call("refaudit_rows", rec, rep); } catch (e) { this.said = e.message; return message("Couldn't read the proposals", e.message); }
    if (!rows.length) { this.said = "Nothing to replace: no finding proposes a value"; this.app.flash(this.said); return false; }
    const body = document.createElement("div");
    body.className = "refaudit";
    body.innerHTML = `<p>${esc(who(rec, key))}: tick the details to take. ${rep.registry && rep.registry.source ? `The proposals come from ${esc(sourceName(rep.registry.source))}'s record of ${esc(rep.registry.doi || "its DOI")}${rows.some((r) => r.source !== "registry") ? ", the checks and the reference list" : ""}.` : "The proposals come from the checks and the reference list."}</p>
      <table class="ra-table"><thead><tr><th></th><th>Detail</th><th>In this document</th><th>Proposed</th></tr></thead><tbody>${rows.map((r, i) => `<tr${r.alt ? ' class="ra-alt"' : ""}>
        <td><input type="checkbox" data-i="${i}" data-field="${esc(r.field)}" ${r.ticked ? "checked" : ""}></td><td>${esc(r.label)}${r.alt ? '<div class="note">instead of the row above: one of the two</div>' : ""}${r.suggestion ? '<div class="note">a suggestion</div>' : ""}${r.registry_may_be_wrong ? '<div class="ra-warn">the registry may be wrong here</div>' : ""}${r.whyText ? `<div class="note">${esc(r.whyText)}</div>` : ""}</td>
        <td class="ra-old">${r.storedShown || "<i>none</i>"}</td><td class="ra-new">${r.proposedShown || "<i>taken out</i>"}</td></tr>`).join("")}</tbody></table>`;
    // (two proposals for one detail, the single-name repairs and every name as the registry gives it: one of them)
    body.querySelectorAll("input[data-field]").forEach((c) => c.addEventListener("change", () => {
      if (c.checked) body.querySelectorAll("input[data-field]").forEach((o) => { if (o !== c && o.dataset.field === c.dataset.field) o.checked = false; });
    }));
    const picked = await openDialog({ title: "Replace with the Registry's Record", body, width: 760,
      buttons: [{ label: "Cancel", value: null }, { label: "Replace Ticked", primary: true, value: (dlg) => [...dlg.querySelectorAll("input[data-i]:checked")].map((c) => rows[Number(c.dataset.i)]) }] });
    if (!picked || !picked.length) return false;
    const fields = Object.fromEntries(picked.map((r) => [r.field, r.proposed]));
    const got = await call("refaudit_apply", rec, rep, fields, this.me()).catch((e) => ({ error: e.message }));
    if (got.error) return message("Couldn't replace them", got.error);
    this.reports[key] = got.report;
    this.commit({ [key]: got.record }, `${who(rec, key)}: ${picked.length === 1 ? "1 detail" : `${picked.length} details`} replaced (Undo takes ${picked.length === 1 ? "it" : "them"} back)`);
    await this.refresh();
    return true;
  }

  // Confirm These Details: the details the registry can't confirm (registry-cannot-confirm), each with
  // the value this document holds as it prints; nothing ticked: the person ticks each one after
  // checking it against the source and says what against. One Undo
  async confirmDialog(key) {
    const rec = this.record(key), rep = this.reports[key];
    const f = rep && (rep.findings || []).find((x) => x.id === NEEDS_PERSON && !x.dismissed);
    if (!rec || !f) { this.said = "Check this reference again first"; this.app.flash(this.said); return false; }
    const src = sourceName(rep.registry && rep.registry.source) || "Its registry";
    const body = document.createElement("div");
    body.className = "refaudit";
    body.innerHTML = `<p>The two indexes (${esc(src)}'s record and a second index) don't both confirm ${f.confirm.length === 1 ? "this detail" : "these details"} of ${esc(who(rec, key))} as this document prints ${f.confirm.length === 1 ? "it" : "them"}: one may not give ${f.confirm.length === 1 ? "it" : "them"}, give ${f.confirm.length === 1 ? "it" : "them"} otherwise, or not have the work${f.confirm.some((c) => c.names) ? " (authors are checked one by one: only the names it can't confirm are listed)" : ""}. Tick each one only after checking it against the source itself (the paper, the journal's page, the report).</p>
      <table class="ra-table"><thead><tr><th></th><th>Detail</th><th>As this document prints it</th></tr></thead><tbody>${f.confirm.map((c, i) => `<tr>
        <td><input type="checkbox" data-i="${i}"></td><td>${esc(c.label)}</td><td class="ra-old">${c.storedShown || "<i>none</i>"}</td></tr>`).join("")}</tbody></table>
      <label class="field">What you checked ${f.confirm.length === 1 ? "it" : "them"} against<input type="text" class="ra-note" placeholder="e.g. the PDF on the publisher's site, read 21 Dec 2026"></label>`;
    const got = await openDialog({ title: "Confirm These Details", body, width: 640,
      buttons: [{ label: "Cancel", value: null }, { label: "Confirm", primary: true, value: (dlg) => ({ fields: [...dlg.querySelectorAll("input[data-i]:checked")].map((c) => f.confirm[Number(c.dataset.i)].field), note: dlg.querySelector(".ra-note").value.trim() }) }],
      validate: (v) => (v && v.fields.length < f.confirm.length ? "Tick each detail once you've checked it against the source" : (v && !v.note ? "Say what you checked them against" : null)) });
    if (!got) return false;
    const res = await call("refaudit_confirm", rec, rep, got.fields, this.me(), got.note).catch((e) => ({ error: e.message }));
    if (res.error) return message("Couldn't confirm them", res.error);
    this.reports[key] = res.report;
    this.commit({ [key]: res.record }, `${who(rec, key)}: ${got.fields.length === 1 ? "1 detail" : `${got.fields.length} details`} confirmed against the source (Undo takes ${got.fields.length === 1 ? "it" : "them"} back)`);
    await this.refresh();
    return true;
  }

  async approveDialog(key) {
    const rec = this.record(key), rep = this.reports[key];
    if (!rec || !rep) return false;
    const body = `<p>No registry knows ${esc(who(rec, key))}. Approve it only after reading the source itself (the paper, the report, the page) and checking every detail that prints: authors, title, where it appeared, year, volume, pages and address.</p>
      <label class="field">What you checked it against<input type="text" class="ra-note" placeholder="e.g. the PDF on the publisher's site, read 21 Dec 2026"></label>`;
    const note = await openDialog({ title: "Approve by Hand", body, width: 520,
      buttons: [{ label: "Cancel", value: null }, { label: "Approve", primary: true, value: (dlg) => dlg.querySelector(".ra-note").value.trim() }],
      validate: (v) => (v ? null : "Say what you checked it against") });
    if (note == null) return false;
    const got = await call("refaudit_approve", rec, rep, this.me(), note).catch((e) => ({ error: e.message }));
    if (got.error) return message("Couldn't approve it", got.error);
    this.reports[key] = got.report;
    this.commit({ [key]: got.record }, `${who(rec, key)}: approved by hand`);
    await this.refresh();
    return true;
  }

  // ---------------------------------------------------------------------------------------------
  // The references an export prints, by document (final review M3), from what it will print
  // (printedParts, read once: the export is handed the same parts). [{doc, refs, byKey}]: byKey, the
  // supplement's marks (refaudit.state of its own records; null for this document's, this.state)
  async printedGroups(parts) {
    const app = this.app;
    // (each group's marks read from the very records the export is handed (merge check S1), never the
    // live ones by key; an answer that doesn't come: none verified)
    const marks = async (refs) => {
      if (!refs.length) return {};
      try { return ((await call("refaudit_state", refs)) || {}).by_key || {}; } catch { return {}; }
    };
    const groups = [{ doc: app.name ? `“${app.name}”` : "This document", refs: parts.main, byKey: await marks(parts.main), own: true }];
    const linked = parts.linked;
    if (linked && linked.refs.length) {
      groups.push({ doc: linked.file ? `“${linked.file}” (its supplement)` : "Its supplement's own file", refs: linked.refs, byKey: await marks(linked.refs) });
    }
    return groups;
  }

  // What the export check reads: {groups (printedGroups, each with its "failing"), total, bad}. parts:
  // what the export prints (printedParts; read here when not given)
  async printedState({ supplement = true, parts = null } = {}) {
    parts = parts || await printedParts(this.app, { supplement });
    const groups = await this.printedGroups(parts);
    const statusOf = (g, r) => (g.byKey[r.id] || {}).status || "unverified";
    for (const g of groups) g.failing = g.refs.filter((r) => statusOf(g, r) !== "verified");
    return { groups, total: groups.reduce((n, g) => n + g.refs.length, 0), bad: groups.reduce((n, g) => n + g.failing.length, 0) };
  }

  // The export check: true to go on. what: "the PDF", "the Word file" … (said in the dialog). parts: what
  // the export prints and is handed (printedParts, read once by the export: the check checks exactly
  // those references, this document's and a linked supplement's own); without it, read here (supplement:
  // false, this document's only). Switched off in Settings ▸ References it never stops an export, but
  // says how many aren't verified (a flash, and the export panel's note: offLine), so it is never silent.
  async gate(what = "this export", { supplement = true, parts = null } = {}) {
    const app = this.app;
    this.offLine = "";
    if (this.quiet) return true;
    parts = parts || await printedParts(app, { supplement });
    if (parts.error) { app.exportStopped ? app.exportStopped(parts) : message("Couldn't export", parts.error); return false; }
    const { groups, total, bad } = await this.printedState({ supplement, parts });
    if (app.prefs.referenceGate === false) {
      if (bad) {
        this.offLine = `Reference check is off: ${bad} reference${bad === 1 ? " is" : "s are"} not verified.`;
        app.flash(`${this.offLine} Settings ▸ References turns it back on.`, 9000);
      }
      return true;
    }
    if (!bad) return true;
    const line = (g, r) => {
      // (the last pass's finding, said with it: this document's; the verdict is the record's own, above)
      const rep = g.own ? this.reports[r.id] : null;
      const open = rep ? (rep.findings || []).filter((f) => !f.dismissed) : [];
      const st = g.byKey[r.id] || { status: "unverified" };
      const words = markWords(st).words;
      // (a found DOI: where it is confirmed, never here)
      if (st.foundUnconfirmed || st.status === "doi-unconfirmed") return `<li><b>${esc(who(r, r.id))}</b> (${esc(r.id)}): ${esc(words)}; confirm it in your library app (archive ▸ Review DOIs Found by Title), or take the DOI off</li>`;
      // (a hold from the PDF or the page: settled in archive, where the PDF is)
      if ((st.evidenceHeld && st.evidenceHeld.length) || st.status === "evidence-held") return `<li><b>${esc(who(r, r.id))}</b> (${esc(r.id)}): ${esc(words)}; settle it in archive, where the PDF is, or set it aside in Check References after checking the source</li>`;
      return `<li><b>${esc(who(r, r.id))}</b> (${esc(r.id)}): ${esc(words)}${open.length ? `; ${esc(open[0].text)}` : (rep && rep.registry_stale ? `; ${esc(STALE)}` : "")}</li>`;
    };
    // (grouped by document when a linked supplement prints references of its own)
    const shown = groups.filter((g) => g.failing.length);
    let room = 40;
    const lists = shown.map((g) => {
      const some = g.failing.slice(0, Math.max(room, 0));
      room -= some.length;
      const more = g.failing.length - some.length;
      return `${groups.length > 1 ? `<h4 class="ra-gate-doc">${esc(g.doc)}</h4>` : ""}<ul>${some.map((r) => line(g, r)).join("")}${more > 0 ? `<li>and ${more} more</li>` : ""}</ul>`;
    }).join("");
    // (while two write together the checking waits: cancelling is the safe choice then)
    const off = waits(app, "checking");
    const body = `<div class="ra-gate"><p>${bad} of the ${total} references ${esc(what)} would print ${bad === 1 ? "isn't" : "aren't"} verified against ${bad === 1 ? "its" : "their"} source. A reader would see ${bad === 1 ? "it" : "them"} as ${bad === 1 ? "it is" : "they are"}.</p>
      ${lists}
      <p class="note">${off ? `${esc(off)}. Return and Escape cancel.` : `Return checks them (Check References${groups.length > 1 ? "; the supplement's in its own file" : ""}); Escape cancels.`} Export Anyway, clicked, goes ahead this once. Settings ▸ References turns this check off.</p></div>`;
    // (the safe choice is the default: Return reviews the list, Escape cancels; going ahead unverified
    // takes a click on Export Anyway, which starts without the keyboard's focus)
    const choice = await openDialog({ title: "References not verified", body, width: 620,
      buttons: [{ label: "Export Anyway", value: "anyway" }, { label: "Cancel", value: null, primary: !!off }, ...(off ? [] : [{ label: "Check References…", value: "check", primary: true }])],
      onOpen: (dlg) => dlg.querySelector(".dialog-buttons button.primary")?.focus() });
    if (choice === "check") { app.checkReferences(true); return false; }
    if (choice === "anyway") {
      app.flash(`Exported with ${bad} reference${bad === 1 ? "" : "s"} not verified`, 8000);
      this.overridden = { at: Date.now(), what, n: bad };
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------------------------------
  // Another copy's details for some references (pairs: [{key, after, why, close}]; close: a paper your
  // library may have, never ticked for you), each field that would
  // change shown first. Another copy has no registry behind it, so one starts ticked only when it changes
  // nothing printed and no identifier (refaudit.compare "ticked": copy_starts_ticked); a verified one giving
  // way to an unverified one is said, and so is a DOI, a name list or a year it would change ("replaces").
  // Resolves to the keys chosen ([] when none or cancelled)
  async preview(title, intro, pairs, { apply = "Use These Details" } = {}) {
    const shown = [];
    for (const p of pairs) {
      const before = this.record(p.key);
      const cmp = await call("refaudit_compare", before || null, p.after).catch(() => null);
      if (cmp && cmp.fields.length) shown.push({ ...p, before, cmp });
    }
    if (!shown.length) return [];
    const body = document.createElement("div");
    body.className = "refaudit";
    body.innerHTML = `<p>${esc(intro)}</p>${shown.map((p, i) => `<div class="ra-ref"><label class="check"><input type="checkbox" data-i="${i}" ${p.cmp.ticked === true && !p.close ? "checked" : ""}> <b>${esc(who(p.before || p.after, p.key))}</b> (${esc(p.key)})${p.why ? ` <span class="note">${esc(p.why)}</span>` : ""}</label>
      ${p.cmp.downgrade ? `<p class="ra-warn">This document's copy is verified; the other isn't${p.cmp.after === "changed" ? " any more" : ""}. Taking it means checking it again.</p>` : ""}
      ${(p.cmp.replaces || []).length ? `<p class="ra-warn">The other copy's ${esc(p.cmp.replaces.map((x) => x.toLowerCase()).join(" and "))} ${p.cmp.replaces.length === 1 ? "isn't" : "aren't"} this one's (another DOI, other people or another year): tick it only if the other copy is right.</p>` : ""}
      <table class="ra-table"><thead><tr><th>Detail</th><th>Now</th><th>Would be</th></tr></thead><tbody>${p.cmp.fields.map((f) => `<tr><td>${esc(f.label)}</td><td class="ra-old">${f.before || "<i>none</i>"}</td><td class="ra-new">${f.after || "<i>none</i>"}</td></tr>`).join("")}</tbody></table></div>`).join("")}`;
    const picked = await openDialog({ title, body, width: 780,
      buttons: [{ label: "Cancel", value: null }, { label: apply, primary: true, value: (dlg) => [...dlg.querySelectorAll("input[data-i]:checked")].map((c) => shown[Number(c.dataset.i)].key) }] });
    return picked || [];
  }

  // Citing again a paper the document already has, from a library whose details now differ: offered
  async offerNewer(key, csl, source = "your library") {
    const rec = this.record(key);
    if (!rec || this.quiet) return;
    const cmp = await call("refaudit_compare", rec, { ...csl, id: key }).catch(() => null);
    if (!cmp || !cmp.fields.length) return;
    const names = cmp.fields.map((f) => f.label.toLowerCase()).slice(0, 4).join(", ");
    this.app.archive?.notice?.(`“${key}” is already in this document, with other details than ${source} has now (${names}).`, [
      { label: "Compare…", run: async () => {
        const keys = await this.preview("Details of a reference cited again", `The copy in this document, and the details ${source} has now.`, [{ key, after: { ...csl, id: key } }], { apply: "Use the New Details" });
        if (keys.includes(key)) this.commit({ [key]: { ...csl, id: key } }, `“${key}” now has ${source}'s details`);
      } }], 30000);
  }
}
