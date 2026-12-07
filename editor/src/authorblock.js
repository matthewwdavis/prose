// The author block under the title, made from Document Info (Layout ▸ Document Info), for a template
// that prints the authors in the text (bioRxiv's): the author line (names in Document Info's order,
// affiliation numbers by first appearance, * for corresponding authors), the affiliations numbered
// the same way, and the correspondence line from the corresponding authors' e-mails. It is one
// read-only object in the document (schema.js author_block): clicking it opens Document Info at what
// was clicked, typing over it only offers that. Under it in the editor, a list of the authors' ORCID
// iDs for you (never printed or exported, unless a Word copy asks for the co-authors' table).
//
// Document Info is kept in the document's metadata (app.meta); every change to it also goes into the
// editor's history as the document's "info" attribute (app.commitInfo), so ⌘Z takes it back.
//
// The numbering, the block's lines (pandoc's and the editor's), reading typed lines into Document Info
// and taking in a co-author's filled-in table are browser-free: the tests import them.

import { Plugin, PluginKey, NodeSelection, Selection, TextSelection, AllSelection } from "prosemirror-state";
import { schema } from "./schema.js";
import { parseAuthors, matchAuthor, typedAuthors } from "./switching.js";
import { copyButtonHTML, openCopyMenu } from "./copymenu.js";

const N = schema.nodes, M = schema.marks;
const list = (v) => (Array.isArray(v) ? v : []);
export const isTrue = (v) => v === true || v === "true";
export const fullName = (a) => `${a.given || ""} ${a.family || ""}`.replace(/\s+/g, " ").trim();
// An author's affiliation ids: "1,3" -> ["1", "3"]
export const affIds = (a) => String(a.affiliation ?? "").split(/[,;\s]+/).filter(Boolean);
const fold = (s) => String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9@.]+/g, " ").trim();

// Document Info's fields, kept together in the editor's history (app.commitInfo)
export const INFO_KEYS = ["authors", "affiliations", "keywords", "short-title", "running-head"];
export function infoOf(meta) {
  const out = {};
  for (const k of INFO_KEYS) if (meta[k] !== undefined && meta[k] !== null && !(Array.isArray(meta[k]) && !meta[k].length) && meta[k] !== "") out[k] = meta[k];
  return out;
}
export const infoJSON = (meta) => JSON.stringify(infoOf(meta));

// A template's punctuation for the block (its look's "author-block"): what goes before the last name
// ("and" or bioRxiv's ", &"), and the correspondence line's start and last separator
const STYLE = { last: ", ", correspondence: "*Corresponding author. E-mail: ", correspondenceMany: "*Corresponding authors. E-mail: ", correspondenceLast: ", " };
export function blockStyle(journal) {
  const own = ((journal && journal.look) || {})["author-block"] || {};
  return { ...STYLE, ...own, correspondenceMany: own.correspondenceMany || own.correspondence || STYLE.correspondenceMany };
}

// Whether a journal has the author block in the text (made from Document Info) rather than printing
// the authors from Document Info itself
export const authorsInText = (journal) => !!journal && !journal.thesis && !journal.letter && !!(journal.look || {})["authors-in-text"];

// Whether the editor shows the block under the title: for every journal (and General), since 6 Dec
// 2026; not a thesis (its title page is its own) or a letter. Where the journal prints the authors in
// its own title block from Document Info (every template but bioRxiv's), the block shows what that
// title block prints and is left out of the pages and exports, so they print once (pandoc.js
// authorBlockOut, pandoc_io.authors_once)
export const authorBlockShown = (journal) => !!journal && !journal.thesis && !journal.letter;

// ---------------------------------------------------------------------------------------------
// 1. The numbering: affiliations by first appearance, in the authors' order, as journals number
// them; an author's own numbers in order ("1,3"). An affiliation no author has isn't printed (and
// isn't numbered), except when no author has any: then all are printed, without numbers.
// {authors: [{index, name, sup: [numbers], corresponding, email, orcid}], affiliations: [{index, n,
// name}], unused: [indexes of affiliations not printed], emails: [corresponding authors' e-mails]}
export function numbering(meta) {
  const authors = list(meta.authors), affs = list(meta.affiliations);
  const byId = new Map();
  affs.forEach((f, k) => { const id = String(f.id ?? k + 1).trim(); if (!byId.has(id)) byId.set(id, k); });
  const num = new Map(), order = [];
  const people = authors.map((a, index) => {
    const sup = [];
    for (const id of affIds(a)) {
      const k = byId.get(id);
      if (k === undefined || !(affs[k].name || "").trim()) continue;
      if (!num.has(k)) { num.set(k, num.size + 1); order.push(k); }
      if (!sup.includes(num.get(k))) sup.push(num.get(k));
    }
    sup.sort((x, y) => x - y);
    return { index, name: fullName(a), sup, corresponding: isTrue(a.corresponding), email: String(a.email || "").trim(), orcid: String(a.orcid || "").trim() };
  }).filter((p) => p.name);
  const named = affs.map((f, k) => k).filter((k) => (affs[k].name || "").trim());
  const none = !order.length;
  const shown = none ? named : order;
  return {
    authors: people,
    affiliations: shown.map((k) => ({ index: k, n: none ? null : num.get(k), name: String(affs[k].name).trim() })),
    unused: none ? [] : named.filter((k) => !num.has(k)),
    emails: people.filter((p) => p.corresponding && p.email).map((p) => p.email),
  };
}

// Document Info with the affiliations numbered as printed: the affiliations in that order (those no
// author has left out), each author's numbers the printed ones (for the title page's lines)
export function printedMeta(meta) {
  const nb = numbering(meta);
  if (!nb.affiliations.length || nb.affiliations[0].n === null) return meta;
  const affs = list(meta.affiliations);
  const byId = new Map();
  affs.forEach((f, k) => { const id = String(f.id ?? k + 1).trim(); if (!byId.has(id)) byId.set(id, k); });
  const newNum = new Map(nb.affiliations.map((f) => [f.index, f.n]));
  const authors = list(meta.authors).map((a) => {
    const ns = [...new Set(affIds(a).map((id) => newNum.get(byId.get(id))).filter(Boolean))].sort((x, y) => x - y);
    return { ...a, affiliation: ns.join(",") };
  });
  return { ...meta, authors, affiliations: nb.affiliations.map((f) => ({ ...affs[f.index], id: String(f.n) })) };
}

// "A, B and C" by the template's punctuation
function joined(items, sep, last) {
  if (items.length <= 1) return items.slice();
  const out = [];
  items.forEach((x, i) => {
    if (i) out.push(i === items.length - 1 ? last : sep);
    out.push(x);
  });
  return out;
}

// The block's lines: [{role: "author"|"affiliation"|"correspondence", runs: [{text, sup?, author?,
// affiliation?, href?}]}] (author, affiliation: the index in Document Info, for a click)
export function blockLines(meta, style = STYLE) {
  const nb = numbering(meta);
  if (!nb.authors.length) return [];
  const names = nb.authors.map((p) => {
    const sup = `${p.sup.join(",")}${p.corresponding ? "*" : ""}`;
    return [{ text: p.name, author: p.index }, ...(sup ? [{ text: sup, sup: true, author: p.index }] : [])];
  });
  // (style.bold: the author line in bold, as bioRxiv's starter and his draft have it)
  const lines = [{ role: "author", runs: joined(names, [{ text: ", " }], [{ text: style.last }]).flat().map((r) => (style.bold ? { ...r, bold: true } : r)) }];
  for (const f of nb.affiliations) {
    lines.push({ role: "affiliation", runs: [...(f.n !== null ? [{ text: String(f.n), sup: true, affiliation: f.index }] : []), { text: f.name, affiliation: f.index }] });
  }
  if (nb.emails.length) {
    const lead = nb.emails.length > 1 ? style.correspondenceMany : style.correspondence;
    const mails = nb.emails.map((e) => [{ text: e, href: `mailto:${e}` }]);
    lines.push({ role: "correspondence", runs: [{ text: lead }, ...joined(mails, [{ text: ", " }], [{ text: style.correspondenceLast }]).flat()] });
  }
  return lines;
}

// ---------------------------------------------------------------------------------------------
// The block's Copy menu: the authors as text to paste elsewhere (a submission system, a cover
// letter, an email), each as HTML (superscripts kept) and as plain text. kind:
//   "names"   the names in order on one line, as the block prints them: "Ana López, Li Wei and
//             Matthew Davis" (a template that joins the last with its own, bioRxiv's ", &", keeps it)
//   "marked"  the same with each name's affiliation numbers and * (corresponding), raised in the
//             HTML, as superscript characters in the plain text ("Ana López¹,²*")
//   "full"    the whole block: the author line, the affiliations numbered, the correspondence line
// {text, html} ("" with no authors)
const SUP_DIGIT = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };
export const supText = (s) => String(s).replace(/[0-9]/g, (d) => SUP_DIGIT[d]);
export const COPY_KINDS = [
  ["names", "Names Only", "The authors’ names in order, on one line"],
  ["marked", "Names with Affiliation Numbers", "The names with their affiliation numbers and * for corresponding authors, raised"],
  ["full", "Full Author Information", "The author line, the affiliations and the correspondence line, as the block shows them"],
];
export function authorCopy(meta, style = STYLE, kind = "names") {
  const escH = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const nb = numbering(meta);
  if (!nb.authors.length) return { text: "", html: "" };
  const last = style.last && style.last !== ", " ? style.last : " and ";
  const mark = (p) => `${p.sup.join(",")}${p.corresponding ? "*" : ""}`;
  const names = (marked) => {
    const t = [], h = [];
    nb.authors.forEach((p, i) => {
      if (i) { const sep = i === nb.authors.length - 1 ? last : ", "; t.push(sep); h.push(escH(sep)); }
      const m = marked ? mark(p) : "";
      t.push(p.name + supText(m));
      h.push(escH(p.name) + (m ? `<sup>${escH(m)}</sup>` : ""));
    });
    return { text: t.join(""), html: h.join("") };
  };
  if (kind === "names") { const n = names(false); return { text: n.text, html: `<p>${n.html}</p>` }; }
  if (kind === "marked") { const n = names(true); return { text: n.text, html: `<p>${n.html}</p>` }; }
  // (the whole block, line by line, as blockLines has it)
  const lines = blockLines(meta, style);
  const text = lines.map((l) => l.runs.map((r) => (r.sup ? supText(r.text) : r.text)).join("")).join("\n");
  const html = lines.map((l) => `<p>${l.runs.map((r) => {
    const t = escH(r.text);
    const inner = r.sup ? `<sup>${t}</sup>` : r.href ? `<a href="${escH(r.href)}">${t}</a>` : t;
    return r.bold ? `<b>${inner}</b>` : inner;
  }).join("")}</p>`).join("");
  return { text, html };
}

// The ORCID list for you, one line per author: [{index, name, orcid}] (orcid "" when blank)
export const orcidLines = (meta) => numbering(meta).authors.map((p) => ({ index: p.index, name: p.name, orcid: p.orcid }));

// ---------------------------------------------------------------------------------------------
// 2. The block as pandoc's (pages, exports, the saved file) and as editor paragraphs

const words = (text) => {
  const out = [];
  for (const part of String(text).split(/([ \t\n]+)/)) {
    if (!part) continue;
    out.push(/^[ \t\n]+$/.test(part) ? { t: "Space" } : { t: "Str", c: part });
  }
  return out;
};

function runsToPandoc(runs) {
  const out = [];
  for (const r of runs) {
    let inl = r.sup ? [{ t: "Superscript", c: words(r.text) }] : r.href ? [{ t: "Link", c: [["", [], []], words(r.text), [r.href, ""]] }] : words(r.text);
    if (r.bold) inl = [{ t: "Strong", c: inl }];
    out.push(...inl);
  }
  return out;
}

// A Div.prose-authors (live: made from Document Info, so prose reads it back as the block) of the
// lines, each line's role in "roles" (prose.lua gives Word's Author, Affiliation and Correspondence
// styles, which a Word file read back takes into Document Info); null when there are no authors
export function blockPandoc(meta, style = STYLE) {
  const lines = blockLines(meta, style);
  if (!lines.length) return null;
  return { t: "Div", c: [["", ["prose-authors"], [["live", "true"], ["roles", lines.map((l) => l.role).join(" ")]]],
    lines.map((l) => ({ t: "Para", c: runsToPandoc(l.runs) }))] };
}

// The table for co-authors to fill in (a Word copy, when asked for): a Div.prose-coauthor-details
// with its rows (author, ORCID, e-mail; blank where Document Info has none), which prose.lua makes
// a table in Word and leaves out elsewhere
export const COAUTHOR_LABEL = "For co-authors: please fill in your ORCID iD and e-mail where they are blank. This table is not part of the manuscript; prose reads it back into its author details and takes it out.";
export function coauthorPandoc(meta) {
  const rows = numbering(meta).authors.map((p) => ({ name: p.name, orcid: p.orcid, email: p.email }));
  if (!rows.length) return null;
  return { t: "Div", c: [["", ["prose-coauthor-details"], [["rows", JSON.stringify(rows)], ["label", COAUTHOR_LABEL]]], []] };
}

// The block's lines as editor paragraphs (the title page's, switching.js authorParagraphs)
export function blockParagraphs(meta, style = STYLE) {
  const sup = M.superscript.create();
  const strong = M.strong.create();
  return blockLines(meta, style).map((l) => N.paragraph.create(null, l.runs.filter((r) => r.text).map((r) =>
    schema.text(r.text, [...(r.bold ? [strong] : []), ...(r.sup ? [sup] : r.href ? [M.link.create({ href: r.href })] : [])]))));
}

// Where the block is: {node, pos} or null (it sits under the title, so only the first few are looked
// at: enough for one that landed under a long "Abstract" section, blockMisplaced)
export function findBlock(doc) {
  let found = null;
  for (let i = 0, pos = 0; i < Math.min(doc.childCount, 40) && !found; i++) {
    const n = doc.child(i);
    if (n.type === N.author_block) found = { node: n, pos };
    pos += n.nodeSize;
  }
  return found;
}

// Where a new block goes: after the title (and the abstract box, if it's straight after it)
export function blockPlace(doc) {
  const first = doc.firstChild;
  let at = first && first.type === N.title ? first.nodeSize : 0;
  const next = doc.childCount > 1 && at ? doc.child(1) : null;
  if (next && next.type === N.abstract) at += next.nodeSize;
  return at;
}

// The block somewhere other than straight under the title (and the abstract box): one that landed
// under the "Abstract" section (a switch that made the box a section before the block went in, as
// before 22 Nov 2026), so the abstract printed between the title and the authors. {from, to, node,
// at (where it belongs)} or null
export function blockMisplaced(doc) {
  const b = findBlock(doc);
  if (!b) return null;
  const at = blockPlace(doc);
  return b.pos === at ? null : { from: b.pos, to: b.pos + b.node.nodeSize, node: b.node, at };
}

// The block moved back under the title (on tr: a transaction), or null when it's there already
export function moveBlockUp(tr) {
  const m = blockMisplaced(tr.doc);
  if (!m) return null;
  tr.delete(m.from, m.to);
  tr.insert(tr.mapping.map(m.at, -1), m.node);
  return tr;
}

// ---------------------------------------------------------------------------------------------
// 3. Typed lines read into Document Info (a document from before the block, or a Word file): the
// order as typed (the typed text is the newer edit), the affiliations, corresponding marks, e-mails
// and ORCID iDs as typed; what the typed lines lack from Document Info. {meta (Document Info's
// fields), authors, affiliations, differences: [text], dropped: [names]}
export function mergeTyped(typed, meta) {
  const read = parseAuthors(typed);
  const old = list(meta.authors), oldAffs = list(meta.affiliations);
  const oldAffName = (id) => { const f = oldAffs.find((x, k) => String(x.id ?? k + 1) === String(id)); return f ? String(f.name || "").trim() : ""; };
  const typedAffName = (id) => { const f = read.affiliations.find((x) => String(x.id) === String(id)); return f ? f.name.trim() : ""; };
  const anyStar = read.authors.some((a) => a.corresponding);
  const pool = [...old];
  const differences = [];
  const merged = read.authors.map((t) => {
    const name = fullName(t);
    const d = matchAuthor(name, pool);
    if (d) pool.splice(pool.indexOf(d), 1);
    const was = d || {};
    if (d && fold(fullName(d)) !== fold(name)) differences.push(`${name}: Document Info had “${fullName(d)}” (the typed name kept)`);
    const tAffs = affIds(t).map(typedAffName).filter(Boolean);
    const dAffs = d ? affIds(d).map(oldAffName).filter(Boolean) : [];
    if (tAffs.length && dAffs.length && tAffs.map(fold).join("|") !== dAffs.map(fold).join("|")) differences.push(`${name}: affiliations as typed, not Document Info’s`);
    const pick = (field, label) => {
      const tv = String(t[field] || "").trim(), dv = String(was[field] || "").trim();
      if (tv && dv && fold(tv) !== fold(dv)) differences.push(`${name}: ${label} typed ${tv}, Document Info had ${dv} (typed kept)`);
      return tv || dv;
    };
    const email = pick("email", "e-mail"), orcid = pick("orcid", "ORCID");
    const out = { ...was, given: t.given, family: t.family, affNames: tAffs.length ? tAffs : dAffs,
      corresponding: anyStar ? !!t.corresponding : isTrue(was.corresponding) };
    delete out.email; delete out.orcid; delete out.affiliation;
    if (email) out.email = email;
    if (orcid) out.orcid = orcid;
    return out;
  });
  // (the affiliations by first appearance, then the rest of the typed ones, kept unused; Document
  // Info's that no one has now are left out, and said)
  const names = [];
  const add = (n) => { if (n && !names.some((x) => fold(x) === fold(n))) names.push(n); };
  merged.forEach((a) => a.affNames.forEach(add));
  read.affiliations.forEach((f) => add(f.name.trim()));
  const goneAffs = oldAffs.map((f) => String(f.name || "").trim()).filter((n) => n && !names.some((x) => fold(x) === fold(n)));
  if (goneAffs.length) differences.push(`In Document Info but not in the typed lines, so left out: ${goneAffs.map((n) => `“${n}”`).join(", ")}`);
  const affiliations = names.map((name, i) => ({ id: String(i + 1), name }));
  const authors = merged.map((a) => {
    const { affNames, ...rest } = a;
    const ids = affNames.map((n) => names.findIndex((x) => fold(x) === fold(n)) + 1).filter((k) => k > 0);
    return { ...rest, affiliation: ids.join(",") };
  });
  const was = read.authors.map((t) => old.indexOf(matchAuthor(fullName(t), old))).filter((k) => k >= 0);
  if (was.some((k, i) => i && k < was[i - 1])) differences.unshift("The author order is as typed; Document Info had another order");
  for (const u of read.unmatched || []) differences.push(`no author found for the ORCID iD of “${u}”`);
  return { info: { ...infoOf(meta), authors, affiliations }, authors: authors.length, affiliations: affiliations.length,
    differences, dropped: pool.map(fullName).filter(Boolean) };
}

// The typed lines under the title, if a template that prints the block has them and no block yet
export function typedToMigrate(doc) {
  if (findBlock(doc)) return null;
  if (!doc.firstChild || doc.firstChild.type !== N.title) return null;
  const typed = typedAuthors(doc);
  return typed && parseAuthors(typed).authors.length ? typed : null;
}

// The note after the typed lines became the block
export function migrationNote(res) {
  const n = (k, one) => `${k} ${one}${k === 1 ? "" : "s"}`;
  return `The author lines are now made from Document Info: ${n(res.authors, "author")}, ${n(res.affiliations, "affiliation")}. Undo puts the typed lines back.`;
}

// ---------------------------------------------------------------------------------------------
// 4. A co-author's filled-in table (a Word copy read back, pandoc_io.py coauthor_table_of): their
// ORCID iDs and e-mails into Document Info where it has none. {meta (Document Info's fields, or null:
// nothing new), orcids, emails (how many added), differ: [text] (kept as Document Info has them),
// unmatched: [names]}
const ORCID = /(\d{4}-\d{4}-\d{4}-\d{3}[\dX])/i;
export function takeCoauthorRows(rows, meta) {
  const authors = list(meta.authors).map((a) => ({ ...a }));
  let orcids = 0, emails = 0;
  const differ = [], unmatched = [];
  for (const r of list(rows)) {
    const name = String(r.name || "").trim();
    if (!name) continue;
    const a = matchAuthor(name, authors);
    const orcid = (String(r.orcid || "").match(ORCID) || [])[1] || "";
    const email = (String(r.email || "").match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/) || [])[0] || "";
    if (!a) { if (orcid || email) unmatched.push(name); continue; }
    if (orcid) {
      if (!a.orcid) { a.orcid = orcid.toUpperCase(); orcids++; }
      else if (a.orcid.toUpperCase() !== orcid.toUpperCase()) differ.push(`${fullName(a)}’s ORCID (theirs ${orcid}, yours ${a.orcid} kept)`);
    }
    if (email) {
      if (!a.email) { a.email = email; emails++; }
      else if (a.email.toLowerCase() !== email.toLowerCase()) differ.push(`${fullName(a)}’s e-mail (theirs ${email}, yours ${a.email} kept)`);
    }
  }
  return { info: orcids || emails ? { ...infoOf(meta), authors } : null, orcids, emails, differ, unmatched };
}

// A prose copy's Document Info, as rows of that table
export const rowsOfMeta = (meta) => list(meta.authors).map((a) => ({ name: fullName(a), orcid: a.orcid || "", email: a.email || "" }));

// "2 ORCIDs and 1 e-mail added from Kevin Morimoto's copy"
export function takenNote(res, whose) {
  const n = (k, one) => `${k} ${one}${k === 1 ? "" : "s"}`;
  const parts = [res.orcids && n(res.orcids, "ORCID"), res.emails && n(res.emails, "e-mail")].filter(Boolean);
  let s = parts.length ? `${parts.join(" and ")} added from ${whose}` : "";
  if (res.differ.length) s += `${s ? "; " : ""}${n(res.differ.length, "detail")} differ${res.differ.length === 1 ? "s" : ""} from yours, yours kept: ${res.differ.join(", ")}`;
  if (res.unmatched.length) s += `${s ? "; " : ""}no author in Document Info for ${res.unmatched.map((x) => `“${x}”`).join(", ")}`;
  return s;
}

// ---------------------------------------------------------------------------------------------
// 5. Document Info's lists reordered (its drag and its ↑ ↓ buttons): a copy of the list with the
// item at `from` moved to `to`
export function moved(items, from, to) {
  const out = items.slice();
  if (from < 0 || from >= out.length) return out;
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, x);
  return out;
}

// ---------------------------------------------------------------------------------------------
// 6. In the editor: typing over the block only offers Document Info (offer()); a click on it opens
// Document Info there (the view, below)
export const authorBlockKey = new PluginKey("authorBlock");

const touches = (state, from, to) => {
  let hit = false;
  state.doc.nodesBetween(from, Math.max(to, from + 1), (n) => { if (n.type === N.author_block) hit = true; return false; });
  return hit;
};

// Select All kept whole: WebKit moves a whole-document selection's ends into the first and last
// text once the page has an uneditable block in it (the author block), and the editor, reading that
// back, would lose what's before the first text or after the last (an equation or figure ending the
// document, from ⌘C and Copy as LaTeX). Such a read straight after Select All is Select All again
// (a few times at most in a moment: never a tug of war with the page)
export function keptAll(before, tr) {
  if (!(before instanceof AllSelection) || tr.docChanged || !(tr.selection instanceof TextSelection)) return false;
  const doc = tr.doc, first = Selection.findFrom(doc.resolve(0), 1, true), last = Selection.findFrom(doc.resolve(doc.content.size), -1, true);
  return !!first && !!last && tr.selection.from === first.from && tr.selection.to === last.to && !tr.selection.empty;
}

export function authorBlockPlugin(offer) {
  let kept = [];
  return new Plugin({
    key: authorBlockKey,
    appendTransaction(trs, oldState, newState) {
      if (trs.length !== 1 || !findBlock(newState.doc) || !keptAll(oldState.selection, trs[0])) return null;
      const now = Date.now();
      kept = kept.filter((t) => now - t < 1000);
      if (kept.length >= 3) return null;
      kept.push(now);
      return newState.tr.setSelection(new AllSelection(newState.doc));
    },
    props: {
      handleTextInput(view, from, to) {
        if (!touches(view.state, from, to)) return false;
        offer();
        return true;
      },
      handleKeyDown(view, e) {
        const sel = view.state.selection;
        if (!(sel instanceof NodeSelection) || sel.node.type !== N.author_block) return false;
        if (e.metaKey || e.ctrlKey || e.altKey) return false;
        if (e.key === "Backspace" || e.key === "Delete" || e.key === "Enter" || e.key.length === 1) { e.preventDefault(); offer(); return true; }
        return false;
      },
    },
  });
}

export const authorBlocks = {
  views: new Set(),
  refresh() { for (const v of this.views) v.render(); },
};

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// The block's HTML in the editor (ctx.authorInfo(): {meta, style, printed, journal})
export function blockHTML(info) {
  const lines = blockLines(info.meta, info.style);
  const run = (r) => {
    const data = r.author !== undefined ? ` data-author="${r.author}"` : r.affiliation !== undefined ? ` data-aff="${r.affiliation}"` : "";
    const text = esc(r.text);
    if (r.bold) return `<b>${run({ ...r, bold: false })}</b>`;
    if (r.sup) return `<sup${data}>${text}</sup>`;
    if (r.href) return `<a class="ab-mail" data-mail="1">${text}</a>`;
    return data ? `<span${data}>${text}</span>` : text;
  };
  let html = lines.length ? lines.map((l) => `<p class="ab-${l.role}">${l.runs.map(run).join("")}</p>`).join("")
    : '<p class="ab-empty">The authors go here, made from Document Info: click to add them.</p>';
  const orcids = orcidLines(info.meta);
  if (orcids.length) {
    html += `<div class="ab-orcids" title="For you: not printed or exported"><div class="ab-orcids-title">ORCIDs (not printed)</div>${orcids.map((o) =>
      `<div class="ab-orcid" data-author="${o.index}" data-field="orcid">${esc(o.name)}: ${o.orcid ? `<b>${esc(o.orcid)}</b>` : '<span class="ab-blank">—</span>'}</div>`).join("")}</div>`;
  }
  return html;
}

export class AuthorBlockView {
  constructor(node, view, getPos, ctx) {
    this.node = node; this.view = view; this.getPos = getPos; this.ctx = ctx;
    this.dom = document.createElement("div");
    this.dom.className = "prose-author-block";
    this.dom.contentEditable = "false";
    this.dom.title = "Made from Document Info: click to change it";
    this.dom.addEventListener("mousedown", (e) => e.preventDefault());
    this.dom.addEventListener("click", (e) => {
      e.preventDefault();
      // (Copy ▾: the names, the names with their numbers, or the whole block, onto the clipboard)
      const copy = e.target.closest(".block-copy");
      if (copy) {
        const info = ctx.authorInfo();
        openCopyMenu(copy, COPY_KINDS.map(([key, label, desc]) => ({ key, label, desc })), (kind) => authorCopy(info.meta, info.style, kind), { flash: ctx.flash });
        return;
      }
      const at = e.target.closest("[data-author], [data-aff]");
      const focus = !at ? {} : at.dataset.author !== undefined ? { author: Number(at.dataset.author), field: at.dataset.field || "given" } : { affiliation: Number(at.dataset.aff) };
      ctx.openAuthorInfo(focus);
    });
    authorBlocks.views.add(this);
    this.render();
  }

  render() {
    const info = this.ctx.authorInfo();
    const lines = blockLines(info.meta, info.style).length;
    const html = (lines ? copyButtonHTML("The authors as text to paste elsewhere: the names only, the names with their affiliation numbers, or the whole block") : "") + blockHTML(info);
    // (a journal that prints the authors in its own title block: the block shows what it prints there)
    const note = info.printed || !lines ? "" : `Printed in ${info.journal}’s title block, from Document Info`;
    if (html === this.last && note === this.lastNote) return;
    this.dom.innerHTML = html;
    this.dom.classList.remove("prose-unused", "prose-unused-head");
    this.dom.classList.toggle("ab-title-block", !!note);
    if (note) this.dom.setAttribute("data-note", note); else this.dom.removeAttribute("data-note");
    this.last = html; this.lastNote = note;
    if (this.ctx.layoutSoon) this.ctx.layoutSoon();
  }

  update(node) {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.render();
    return true;
  }

  selectNode() { this.dom.classList.add("selected"); }
  deselectNode() { this.dom.classList.remove("selected"); }
  stopEvent(e) { return e.type === "mousedown" || e.type === "click"; }
  ignoreMutation() { return true; }
  destroy() { authorBlocks.views.delete(this); document.querySelectorAll(".block-copy-menu").forEach((m) => m.remove()); }
}

// A short note at the top of the document, with buttons ([{label, run}]): the block made from the
// typed lines (with Undo), typing over the block (with Document Info…)
export function showNote(text, { details = [], buttons = [], ms = 0 } = {}) {
  document.querySelectorAll(".author-note").forEach((n) => n.remove());
  const el = document.createElement("div");
  el.className = "author-note";
  el.setAttribute("role", "status");
  el.innerHTML = `<p class="an-text">${esc(text)}</p>${details.length ? `<ul class="an-details">${details.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>` : ""}<div class="an-buttons"></div>`;
  const close = () => el.remove();
  for (const b of [...buttons, { label: "OK", run: () => {} }]) {
    const btn = document.createElement("button");
    btn.textContent = b.label;
    if (b.label !== "OK") btn.className = "an-action";
    btn.onclick = () => { close(); b.run(); };
    el.querySelector(".an-buttons").appendChild(btn);
  }
  document.body.appendChild(el);
  if (ms) setTimeout(close, ms);
  return el;
}
