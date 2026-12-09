// The CRediT block (Contributor Roles Taxonomy, credit.niso.org): a block in the Author
// contributions section, like the author block under the title, made from the document's
// information. In the editor it is a grid of the authors (Document Info's, in their order) by the 14
// roles, with a tick box for each; on the pages and in every export it is the statement those ticks
// make, worded as the journal asks (by author or by role, with initials or full names), as ordinary
// text in the section.
//
// The ticks are kept with the statements entered once (Layout ▸ Statements, statements.js), in
// meta.statements.contributions:
//   byId     {"<author id>": [role ids]}: each author's roles by the author's own id (Document Info
//            gives every author one, kept through renames and moves: authorapp.js), so the ticks
//            follow an author moved, renamed, removed and put back (an undo)
//   roles    {"<author index>": [role ids]}: the same by place in the list, written from byId on
//            every change, for versions of prose from before byId (they read only this)
//   ids      the author ids in the order roles was written, so a roles map edited by such a version
//            is read against the list it was made for
//   wording  {by: "author" | "role", names: "initials" | "full"}: the block's own switch; left out,
//            the journal's rule (journals.py, from prose/data/contributions.json), else by author
//            with initials
//   mode, text   as Layout ▸ Statements has them ("credit": the ticks; text: added after them)
//
// Browser-free: the tests import it.

// The 14 CRediT roles, with how each reads in a sentence (statements.js's sentence form)
export const CREDIT = [
  ["conceptualization", "Conceptualization", "conceived the study"],
  ["data_curation", "Data curation", "curated the data"],
  ["formal_analysis", "Formal analysis", "analysed the data"],
  ["funding_acquisition", "Funding acquisition", "acquired the funding"],
  ["investigation", "Investigation", "carried out the investigation"],
  ["methodology", "Methodology", "developed the methods"],
  ["project_administration", "Project administration", "administered the project"],
  ["resources", "Resources", "provided resources"],
  ["software", "Software", "wrote the software"],
  ["supervision", "Supervision", "supervised the work"],
  ["validation", "Validation", "validated the results"],
  ["visualization", "Visualization", "prepared the figures"],
  ["writing_original", "Writing – original draft", "wrote the first draft"],
  ["writing_review", "Writing – review & editing", "reviewed and edited the manuscript"],
];
const ROLE_IDS = CREDIT.map((r) => r[0]);
const ROLE_NAME = new Map(CREDIT.map(([id, name]) => [id, name]));

const list = (v) => (Array.isArray(v) ? v : []);
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
export const fullName = (a) => [a.given, a.family].map(clean).filter(Boolean).join(" ");

// ---------------------------------------------------------------------------------------------
// 1. Authors' ids

let seq = 0;
export const newAuthorId = () => `au${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// The authors, each with an id (those without one given one; ids repeated, as a copied author's,
// made new for the later one); the same array when nothing changed
export function withAuthorIds(authors, make = newAuthorId) {
  const seen = new Set();
  let changed = false;
  const out = list(authors).map((a) => {
    if (!a || typeof a !== "object") return a;
    let id = typeof a.id === "string" && a.id.trim() ? a.id.trim() : "";
    if (!id || seen.has(id)) { id = make(); changed = true; }
    seen.add(id);
    return id === a.id ? a : { ...a, id };
  });
  return changed ? out : authors;
}

// ---------------------------------------------------------------------------------------------
// 2. The ticks

// An author's key for the ticks: its id; an author without one (a document not yet given ids, the
// tests) by its place, "#0"
export const authorKey = (a, i) => (a && typeof a.id === "string" && a.id) || `#${i}`;
export const contributionsOf = (meta) => ((meta && meta.statements) || {}).contributions || {};
const knownRoles = (l) => ROLE_IDS.filter((id) => list(l).includes(id));

// Each author's roles by id: {id: [role ids]} (the roles in CRediT's order). From byId where the
// document has it; else from the roles by place (read against the ids they were written for, or the
// list as it is)
export function rolesById(meta) {
  const c = contributionsOf(meta);
  const authors = list(meta && meta.authors);
  const out = {};
  if (c.byId && typeof c.byId === "object" && !Array.isArray(c.byId)) {
    for (const [id, l] of Object.entries(c.byId)) { const r = knownRoles(l); if (r.length) out[id] = r; }
    return out;
  }
  const ids = Array.isArray(c.ids) ? c.ids : null;
  for (const [i, l] of Object.entries(c.roles || {})) {
    const k = Number(i);
    const id = ids && ids[k] ? ids[k] : authors[k] ? authorKey(authors[k], k) : null;
    const r = knownRoles(l);
    if (id && r.length) out[id] = r;
  }
  return out;
}

// Each author's roles by place in the list now: [[role ids]] (an author with none: [])
export function rolesOf(meta) {
  const by = rolesById(meta);
  // (ticks made before the authors had ids, by place, still count for the author there)
  return list(meta && meta.authors).map((a, i) => by[authorKey(a, i)] || by[`#${i}`] || []);
}

// The contributions with the ticks written both ways (byId, and roles and ids by place), the rest
// kept; `byId` replaces the ticks when given. Authors no longer in the list keep theirs in byId (an
// undo that puts one back gets them back), not in roles.
export function withRoles(meta, byId = null) {
  const c = contributionsOf(meta);
  const authors = list(meta && meta.authors);
  const by = {};
  if (byId) {
    for (const [id, l] of Object.entries(byId)) { const r = knownRoles(l); if (r.length) by[id] = r; }
  } else {
    // (the authors' own, read as rolesOf does; then those of authors not in the list now, by id)
    const now = rolesOf(meta);
    authors.forEach((a, i) => { if (now[i].length) by[authorKey(a, i)] = now[i].slice(); });
    const ids = new Set(authors.map((a, i) => authorKey(a, i)));
    for (const [id, l] of Object.entries(rolesById(meta))) if (!id.startsWith("#") && !ids.has(id) && l.length) by[id] = l.slice();
  }
  const roles = {};
  authors.forEach((a, i) => { if (by[authorKey(a, i)]) roles[String(i)] = by[authorKey(a, i)].slice(); });
  return { ...c, mode: c.mode || "credit", byId: by, roles, ids: authors.map((a, i) => authorKey(a, i)) };
}

// One tick changed: the contributions after it
export function toggled(meta, authorId, role, on) {
  const by = { ...withRoles(meta).byId };
  const now = new Set(by[authorId] || []);
  if (on) now.add(role); else now.delete(role);
  by[authorId] = knownRoles([...now]);
  return { ...withRoles(meta, by), mode: "credit" };
}

// The ticks follow Document Info: before (the authors as they were) -> meta (as they are now). An
// author is the same author by id; one without (a document from before ids) by name, then by place
export function followAuthors(meta, before) {
  const c = contributionsOf(meta);
  if (!c.byId && !Object.keys(c.roles || {}).length) return null;
  if (c.byId) return withRoles(meta);
  // (roles by place only, written for the list as it was: matched to the list now)
  const was = list(before);
  const authors = list(meta.authors);
  const ids = Array.isArray(c.ids) ? c.ids : was.map((a) => (a && a.id) || null);
  const key = (a) => `${clean(a.given).toLowerCase()}|${clean(a.family).toLowerCase()}`;
  const by = {};
  for (const [i, l] of Object.entries(c.roles || {})) {
    const k = Number(i);
    const old = was[k] || {};
    const id = ids[k] || old.id;
    let at = id ? authors.findIndex((a) => a && a.id === id) : -1;
    if (at < 0 && old.given !== undefined) at = authors.findIndex((a) => a && key(a) === key(old));
    if (at < 0 && !was.length && authors[k]) at = k;
    if (at >= 0) by[authorKey(authors[at], at)] = knownRoles(l);
  }
  return withRoles(meta, by);
}

// ---------------------------------------------------------------------------------------------
// 3. Names: initials (told apart where two authors share them) or full names

// "Ana María" "López-Ruiz" -> "A.M.L.-R."
export function initials(author) {
  const part = (s) => String(s || "").trim().split(/\s+/).filter(Boolean)
    .map((w) => w.split("-").filter(Boolean).map((p) => `${p[0].toUpperCase()}.`).join("-")).join("");
  return part(author.given) + part(author.family);
}

// Each author's initials, those two or more share told apart: more of the family name ("M.Da.",
// "M.Do."), then more of the given name ("Ma.D.", "Mi.D."); authors with the same name are left
// with their full names. [label] in the authors' order
export function distinctInitials(authors) {
  const as = list(authors);
  const base = as.map((a) => initials(a || {}));
  const out = base.slice();
  const groups = new Map();
  base.forEach((b, i) => { if (b) { if (!groups.has(b)) groups.set(b, []); groups.get(b).push(i); } });
  const word = (s) => String(s || "").trim().split(/\s+/).filter(Boolean);
  const cap = (w, n) => `${w.slice(0, n).charAt(0).toUpperCase()}${w.slice(1, n)}.`;
  for (const idx of groups.values()) {
    if (idx.length < 2) continue;
    // (the shortest start of the family name, then of the given names, that tells each apart)
    const tries = [
      (a, n) => word(a.given).map((w) => cap(w, 1)).join("") + word(a.family).map((w, k) => cap(w, k === 0 ? n : 1)).join(""),
      (a, n) => word(a.given).map((w, k) => cap(w, k === 0 ? n : 1)).join("") + word(a.family).map((w) => cap(w, 1)).join(""),
    ];
    let done = false;
    for (const make of tries) {
      for (let n = 2; n <= 12 && !done; n++) {
        const labels = idx.map((i) => make(as[i] || {}, n));
        if (new Set(labels).size === labels.length) { idx.forEach((i, k) => { out[i] = labels[k]; }); done = true; }
      }
      if (done) break;
    }
    if (!done) {
      // (the same name: the full names; the same full name too: numbered, as nothing else tells them apart)
      const names = idx.map((i) => fullName(as[i] || {}));
      idx.forEach((i, k) => { out[i] = names.filter((x) => x === names[k]).length > 1 ? `${names[k]} (${idx.filter((j, m) => m <= k && names[m] === names[k]).length})` : names[k]; });
    }
  }
  return out;
}

export const nameLabels = (authors, names = "initials") => (names === "full" ? list(authors).map((a) => fullName(a || {})) : distinctInitials(authors));

// ---------------------------------------------------------------------------------------------
// 4. The statement

export const DEFAULT_WORDING = { by: "author", names: "initials" };

// The wording a journal asks for (its statements.credit: {by, names}), else by author with initials
export function journalWording(forms = {}) {
  const c = (forms && forms.credit) || {};
  const by = c.by === "role" || c.by === "author" ? c.by : (forms && forms.contributions === "credit_list" ? "role" : DEFAULT_WORDING.by);
  const names = c.names === "full" || c.names === "initials" ? c.names : DEFAULT_WORDING.names;
  return { by, names };
}

// The wording the block uses: its own switch, else the journal's
export function wordingOf(meta, forms = {}) {
  const own = contributionsOf(meta).wording || {};
  const j = journalWording(forms);
  return { by: own.by === "role" || own.by === "author" ? own.by : j.by, names: own.names === "full" || own.names === "initials" ? own.names : j.names };
}

const stop = (s) => (/[.!?…]$/.test(s) ? s : `${s}.`);
const paragraphs = (s) => String(s || "").replace(/\s+\n/g, "\n").trim().split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);

// What the ticks say, as parts: by author [{who, roles: [names]}], by role [{role, who: [labels]}]
export function creditParts(meta, wording = DEFAULT_WORDING) {
  const authors = list(meta && meta.authors);
  const labels = nameLabels(authors, wording.names);
  const roles = rolesOf(meta);
  if (wording.by === "role") {
    return CREDIT.map(([id, name]) => ({ role: name, who: authors.map((_, i) => (roles[i].includes(id) ? labels[i] : null)).filter(Boolean) }))
      .filter((r) => r.who.length);
  }
  return authors.map((a, i) => ({ who: labels[i], roles: roles[i].map((id) => ROLE_NAME.get(id)) })).filter((r) => r.who && r.roles.length);
}

// The statement as one paragraph of text ("" when nothing is ticked):
//   by author  "M.W.D.: Conceptualization, Formal analysis. A.B.: Supervision."
//   by role    "Conceptualization: M.W.D., A.B.; Formal analysis: M.W.D."
export function creditSentence(meta, wording = DEFAULT_WORDING) {
  const parts = creditParts(meta, wording);
  if (!parts.length) return "";
  if (wording.by === "role") return stop(parts.map((r) => `${r.role}: ${r.who.join(", ")}`).join("; "));
  return parts.map((r) => stop(`${r.who}: ${r.roles.join(", ")}`)).join(" ");
}

// The block's paragraphs as printed: the statement, then what Layout ▸ Statements has "in words"
// to add after the roles (mode "credit")
export function creditParagraphs(meta, wording = DEFAULT_WORDING) {
  const c = contributionsOf(meta);
  const s = creditSentence(meta, wording);
  return [...(s ? [s] : []), ...(c.mode === "credit" ? paragraphs(c.text) : [])];
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

// What Copy puts on the clipboard: {text, html} (the html a fragment of <p>s; "" with nothing ticked)
export function creditCopy(meta, wording = DEFAULT_WORDING) {
  const paras = creditParagraphs(meta, wording);
  return { text: paras.join("\n\n"), html: paras.map((p) => `<p>${esc(p)}</p>`).join("") };
}

// A Div.prose-credit, live (prose reads it back as the block), of the statement's paragraphs: on the
// pages and in the exports ordinary text in the section; in a saved document (its document.md too)
// readable, and kept as text by a version of prose from before the block
export function creditPandoc(meta, wording = DEFAULT_WORDING) {
  const words = (text) => {
    const out = [];
    for (const part of String(text).split(/([ \t\n]+)/)) if (part) out.push(/^[ \t\n]+$/.test(part) ? { t: "Space" } : { t: "Str", c: part });
    return out;
  };
  const w = `${wording.by}-${wording.names}`;
  return { t: "Div", c: [["", ["prose-credit"], [["live", "true"], ["wording", w]]], creditParagraphs(meta, wording).map((p) => ({ t: "Para", c: words(p) }))] };
}

// ---------------------------------------------------------------------------------------------
// 5. Which journals have it by default: those that use CRediT, those with no contribution system
// of their own, and the bioRxiv template (journals.py: statements.credit.system "credit" or
// "none"); not one that asks for another system (PNAS's own categories: "other"), a thesis or a letter
export function creditByDefault(journal) {
  if (!journal || journal.thesis || journal.letter) return false;
  const sys = (((journal.statements || {}).credit) || {}).system;
  return sys !== "other";
}

// What the journal's rule is, in words, for the block's switch ("Nature: by author, initials")
export function wordingName(w) {
  return `${w.by === "role" ? "by role" : "by author"}, ${w.names === "full" ? "full names" : "initials"}`;
}

// ---------------------------------------------------------------------------------------------
// 6. Roles typed as text ("Conceptualization: M.W.D., A.B." a line, as bioRxiv's starter has them):
// read into ticks, when every line is a role and every name an author's. {byId, lines} or null
const ROLE_WORDS = new Map(CREDIT.map(([id, name]) => [name.toLowerCase().replace(/[–—-]/g, "-").replace(/\s+/g, " "), id]));
ROLE_WORDS.set("formal analysis", "formal_analysis");
ROLE_WORDS.set("writing - original draft", "writing_original");
ROLE_WORDS.set("writing - review & editing", "writing_review");
ROLE_WORDS.set("writing - review and editing", "writing_review");
ROLE_WORDS.set("writing – original draft preparation", "writing_original");
ROLE_WORDS.set("writing - original draft preparation", "writing_original");
ROLE_WORDS.set("visualisation", "visualization");
ROLE_WORDS.set("conceptualisation", "conceptualization");
export function typedRoles(lines, authors) {
  const as = list(authors);
  if (!as.length) return null;
  const labels = new Map();
  const norm = (s) => String(s || "").replace(/\s+/g, "").replace(/\.$/, "").toLowerCase();
  const add = (k, a) => { if (k && !labels.has(norm(k))) labels.set(norm(k), a); };
  as.forEach((a, i) => { add(initials(a), a); add(distinctInitials(as)[i], a); add(fullName(a), a); });
  const by = {};
  let any = false;
  for (const raw of list(lines)) {
    const line = clean(raw);
    if (!line) continue;
    const m = /^([^:]+):\s*(.*)$/.exec(line);
    if (!m) return null;
    const role = ROLE_WORDS.get(m[1].trim().toLowerCase().replace(/[–—-]/g, "-").replace(/\s+/g, " "));
    if (!role) return null;
    const names = m[2].replace(/\(.*?\)/g, "").replace(/[.;]\s*$/, "").split(/\s*(?:,|;|\band\b|&)\s*/).map((x) => x.trim()).filter(Boolean);
    for (const n of names) {
      const a = labels.get(norm(n));
      if (!a || !a.id) return null;
      (by[a.id] ||= []).push(role);
      any = true;
    }
  }
  return any ? { byId: by } : null;
}
