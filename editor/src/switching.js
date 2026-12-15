// What switching templates asks of a document, beyond its looks (app.js's checklist): the authors,
// typed under the title in some templates (bioRxiv's) and taken from Document Info in others
// (Nature's), and the abstract, a section in some and the abstract box in others.

import { schema } from "./schema.js";
import { printedMeta, numbering, EQUAL } from "./authorblock.js";

const N = schema.nodes, M = schema.marks;

// ---------------------------------------------------------------------------------------------
// 1. Authors typed under the title: the paragraphs after the title (and the abstract box, if it's
// there), before the first heading, that read as names with affiliation numbers, then
// affiliations, correspondence, ORCIDs. {from, to, paragraphs} or null
const INSTITUTION = /\b(Department|Dept\.|University|Universit[éày]|Institute|Institut|College|School|Cent(?:er|re)|Laborator(?:y|ies)|Faculty|Division|Program(?:me)?|Hospital|Academy|Station|Service|USDA|CNRS|INRAE)\b/;

function supText(node) {
  let s = "";
  node.forEach((c) => { if (c.isText && M.superscript.isInSet(c.marks)) s += c.text; });
  return s;
}

const PARTICLES = new Set(["van", "von", "de", "der", "den", "del", "della", "da", "di", "du", "le", "la", "ten", "ter", "dos", "das", "bin", "al"]);

function namesLine(p) {
  const text = p.textContent.trim();
  if (!text || text.length > 600) return false;
  // (a sentence has words in lower case; a list of names, hardly any)
  const words = text.replace(/[\d*†‡§¶#,;&]/g, " ").split(/\s+/).filter(Boolean);
  if (words.filter((w) => /^\p{Ll}/u.test(w) && !PARTICLES.has(w.toLowerCase()) && w !== "and").length > 1) return false;
  if (/[\d*†‡]/.test(supText(p))) return true;
  // (names without numbers: "Ann Lee, Bo Chen and Cy Diaz")
  return /^\p{Lu}[\p{L}.'’-]*(?:\s\p{Lu}[\p{L}.'’-]*){1,3}(?:\s*(?:,|and|&)\s*\p{Lu}[\p{L}.'’-]*(?:\s\p{Lu}[\p{L}.'’-]*){1,3})+$/u.test(text);
}

// An ORCID iD (0000-0002-1825-0097, or its orcid.org address)
const ORCID_ID = /(?:https?:\/\/(?:www\.)?orcid\.org\/)?(\d{4}-\d{4}-\d{4}-\d{3}[\dX])\b/gi;

// A line of an ORCID list: "Matthew W. Davis: 0009-0004-8933-349X", or a name with none yet ("Yinxin Dong:")
function orcidEntry(text, inList) {
  if (text.length > 400) return false;
  if (new RegExp(ORCID_ID.source, "i").test(text)) return true;
  return inList && /^\p{Lu}[\p{L}.'’ -]{1,80}:\s*$/u.test(text);
}

function authorLine(p, inOrcids = false) {
  const text = p.textContent.trim();
  if (!text) return false;
  const sup = supText(p);
  if (/^\s*[\d*†‡§]/.test(sup) && p.firstChild && p.firstChild.isText && M.superscript.isInSet(p.firstChild.marks)) return true;   // ¹Department of…
  if (/^\d{1,2}\s+\S/.test(text) && INSTITUTION.test(text)) return true;
  if (orcidEntry(text, inOrcids)) return true;
  return /correspond|e-?mail|@\S+\.\S|ORCID|present address/i.test(text) || EQUAL_LINE.test(text) || /^[*†‡§¶‖#☯]/.test(text);
}

export function typedAuthors(doc) {
  let pos = 0, from = null, to = null, inOrcids = false;
  const paragraphs = [];
  for (let i = 0; i < doc.childCount; i++) {
    const node = doc.child(i);
    const at = pos;
    pos += node.nodeSize;
    if (i === 0 && node.type === N.title) continue;
    if (node.type === N.abstract && !paragraphs.length) continue;
    if (node.type !== N.paragraph) break;
    if (!node.content.size) continue;   // (blank lines among them)
    if (!(paragraphs.length ? authorLine(node, inOrcids) || namesLine(node) : namesLine(node))) break;
    if (/ORCID/i.test(node.textContent)) inOrcids = true;
    if (from === null) from = at;
    paragraphs.push(node);
    to = pos;
  }
  return paragraphs.length ? { from, to, paragraphs } : null;
}

// The typed lines read into Document Info's authors and affiliations: names split at commas and
// "and", each with its superscript affiliation numbers and * for the corresponding author; the
// affiliation lines by their numbers; each ORCID iD to the author its line names, and the
// correspondence line's emails to the corresponding authors
const SUFFIXES = /^(?:Jr\.?|Sr\.?|II|III|IV)$/;

const fold = (s) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[.'’]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

// The author a name in an ORCID list is: the same name, else the same family name with one given
// name starting the other ("Ben K. Ortiz" for Benjamin K. Ortiz, "M. Davis" for Matthew W. Davis);
// null when that's none or more than one
export function matchAuthor(name, authors) {
  const want = splitName(name);
  const full = fold(`${want.given} ${want.family}`);
  const exact = authors.filter((a) => fold(`${a.given || ""} ${a.family || ""}`) === full);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const first = (g) => fold(g).split(" ")[0] || "";
  const fam = fold(want.family), g = first(want.given);
  const close = authors.filter((a) => {
    if (fold(a.family || "") !== fam) return false;
    const h = first(a.given || "");
    return !!g && !!h && (g.startsWith(h) || h.startsWith(g));
  });
  return close.length === 1 ? close[0] : null;
}

// "Matthew W. Davis: 0009-0004-8933-349X", "ORCIDs: Ann Lee 0000-…; Bo Chen (https://orcid.org/0000-…)":
// [{name, orcid}] (the name before each iD)
function orcidPairs(text) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(ORCID_ID)) {
    const name = text.slice(last, m.index).replace(/^.*\bORCID\s*(?:iDs?|s)?\b\s*[:–—-]?/i, "").replace(/[\s:;,()[\]–—-]+$/g, "").replace(/^[\s:;,()[\]–—-]+/g, "").trim();
    out.push({ name, orcid: m[1].toUpperCase() });
    last = m.index + m[0].length;
  }
  return out;
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

// The correspondence line's emails, given to the corresponding authors: one whose address has an
// author's family name in it goes to that author; the rest in order, when as many are left of each
function assignEmails(emails, authors) {
  const starred = authors.filter((a) => a.corresponding);
  const pool = starred.length ? starred : authors;
  const left = [];
  for (const email of emails) {
    const local = fold(email.split("@")[0]).replace(/ /g, "");
    const hits = pool.filter((a) => !a.email && fold(a.family || "").replace(/ /g, "").length > 2 && local.includes(fold(a.family || "").replace(/ /g, "")));
    if (hits.length === 1) hits[0].email = email;
    else left.push(email);
  }
  const without = starred.filter((a) => !a.email);
  if (left.length && left.length === without.length) left.forEach((email, i) => { without[i].email = email; });
  return emails.filter((e) => authors.some((a) => a.email === e)).length;
}

export function splitName(name) {
  const tokens = name.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (tokens.length <= 1) return { given: "", family: tokens[0] || "" };
  let k = tokens.length - 1;
  if (SUFFIXES.test(tokens[k]) && k > 1) k--;
  while (k > 1 && PARTICLES.has(tokens[k - 1].toLowerCase())) k--;
  return { given: tokens.slice(0, k).join(" "), family: tokens.slice(k).join(" ") };
}

// A line saying who contributed equally: "†These authors contributed equally to this work.",
// "These authors contributed equally: Ana Lopez, Bo Chen.", "A.L. and B.C. contributed equally to
// this work.", "³Equal contribution"
export const EQUAL_LINE = /contributed equally|equally contributed|equal(?:ly)? contribut(?:ion|ors?|ed)|contributed equal(?:ly)?\b|joint first author|co-first author/i;
// The marks a name or note can carry for it: a symbol (doubled too: ††) or, in a numbered style, a number
const MARK_RUNS = /\d+|\*+|([†‡§¶‖#☯])\1*/g;

// Who contributed equally, from the typed lines: each note line a group, its authors those with its
// mark, or those it names (full names or initials). Sets authors' "equal" ("1", "2"… in the lines'
// order) and takes a numbered mark out of their affiliation numbers
function readEqual(authors, marksOf, lines) {
  const groups = [];
  const symbolsUsed = new Set(authors.flatMap((a, i) => marksOf[i].filter((m) => !/^\d+$/.test(m) && !/^\*+$/.test(m))));
  const explained = new Set();
  for (const { lead, text } of lines) {
    const members = new Set();
    if (lead) authors.forEach((a, i) => { if (marksOf[i].includes(lead)) members.add(i); });
    // (names or initials in the line: "…: Ana Lopez, Bo Chen." or "A.L. and B.C. contributed…")
    const said = text.replace(EQUAL_LINE, " | ").split(/\s*(?:,|;|\band\b|&|:|\||\bwith\b|\bthese authors\b|\bthis work\b|\bto\b)\s*/i)
      .map((x) => x.replace(/^[\s(]+|[\s)]+$/g, "")).filter((x) => x && /\p{Lu}/u.test(x));
    for (const piece of said) {
      // ("A.O. (Ana Ortiz)", as PNAS's template words it: the name in brackets, and the initials)
      for (const w of [piece, ...[...piece.matchAll(/\(([^)]*)\)/g)].map((m) => m[1]), piece.replace(/\([^)]*\)/g, "").trim()]) {
        const byName = /\p{Ll}/u.test(w) ? matchAuthor(w.replace(/\.$/, ""), authors) : null;
        if (byName) { members.add(authors.indexOf(byName)); break; }
        const key = w.replace(/[\s-]+/g, "").toUpperCase();
        if (/^(?:\p{L}{1,3}\.){2,}$/u.test(key)) {
          const hit = authors.findIndex((a) => {
            const ini = `${String(a.given || "")} ${String(a.family || "")}`.split(/[\s-]+/).filter(Boolean).map((x) => `${x[0]}.`).join("").toUpperCase();
            return ini === key;
          });
          if (hit >= 0) { members.add(hit); break; }
        }
      }
    }
    groups.push({ lead, members });
    if (lead) explained.add(lead);
  }
  // (a note without its mark or names, and one symbol on the names it explains: that one)
  const left = [...symbolsUsed].filter((m) => !explained.has(m));
  for (const g of groups) {
    if (g.members.size || g.lead || left.length !== 1) continue;
    g.lead = left[0];
    authors.forEach((a, i) => { if (marksOf[i].includes(g.lead)) g.members.add(i); });
  }
  let n = 0;
  for (const g of groups) {
    if (g.members.size < 2) continue;
    n++;
    for (const i of g.members) {
      authors[i].equal = String(n);
      // (a numbered mark isn't an affiliation's)
      if (g.lead && /^\d+$/.test(g.lead)) authors[i].affiliation = authors[i].affiliation.split(",").filter((x) => x && x !== g.lead).join(",");
    }
  }
}

export function parseAuthors(typed) {
  const [names, ...rest] = typed.paragraphs;
  // (superscripts kept apart, so "1,2" doesn't split a name)
  let s = "";
  names.forEach((c) => { if (c.isText) s += M.superscript.isInSet(c.marks) ? `\u0001${c.text}\u0002` : c.text; });
  const authors = [], marksOf = [];
  for (const piece of s.split(/\s*(?:,|;|\band\b|&)\s*(?![^\u0001]*\u0002)/)) {
    const sup = [...piece.matchAll(/\u0001([^\u0002]*)\u0002/g)].map((m) => m[1]).join(",");
    const plain = piece.replace(/\u0001[^\u0002]*\u0002/g, "");
    const name = plain.replace(/[*†‡§¶‖#☯]/g, "").trim();
    if (!name) continue;
    const ids = (sup.match(/\d+/g) || []);
    authors.push({ ...splitName(name), affiliation: [...new Set(ids)].join(","), corresponding: /\*/.test(sup) || /\*/.test(plain) });
    // (its marks, for who contributed equally: superscript, or symbols typed after the name)
    marksOf.push([...`${sup},${(plain.match(/[†‡§¶‖#☯]+/g) || []).join(",")}`.matchAll(MARK_RUNS)].map((m) => m[0]));
  }
  const affiliations = [], orcids = [], emails = [], equalLines = [];
  let inOrcids = false;
  for (const p of rest) {
    const text = p.textContent.trim();
    if (/ORCID/i.test(text)) inOrcids = true;
    if (/correspond/i.test(text)) emails.push(...(text.match(EMAIL) || []));
    if (orcidEntry(text, inOrcids) || /ORCID/i.test(text)) {
      orcids.push(...orcidPairs(text));
      continue;
    }
    if (EQUAL_LINE.test(text) && !/correspond/i.test(text)) {
      // (its mark: raised first, or a symbol it starts with)
      const first = p.firstChild && p.firstChild.isText && M.superscript.isInSet(p.firstChild.marks) ? p.firstChild.text.trim() : "";
      const lead = (first.match(MARK_RUNS) || [])[0] || (/^([†‡§¶‖#☯])\1*/.exec(text) || [])[0] || "";
      equalLines.push({ lead, text: first ? text.slice(p.firstChild.text.length) : text.replace(/^[†‡§¶‖#☯]+/, "") });
      continue;
    }
    if (/correspond|e-?mail/i.test(text)) continue;
    let id = null, nameText = text;
    if (p.firstChild && p.firstChild.isText && M.superscript.isInSet(p.firstChild.marks) && /^\d+$/.test(p.firstChild.text.trim())) {
      id = p.firstChild.text.trim();
      nameText = text.slice(p.firstChild.text.length);
    } else {
      const m = /^(\d{1,2})\s+(.*)$/.exec(text);
      if (m) { id = m[1]; nameText = m[2]; }
    }
    nameText = nameText.replace(/^[\s.,;:)]+/, "").trim();
    if (nameText && (id || INSTITUTION.test(nameText))) affiliations.push({ id: id || String(affiliations.length + 1), name: nameText });
  }
  if (equalLines.length) readEqual(authors, marksOf, equalLines);
  // The ORCID iDs, each to the author its line names (ORCID's own form: no orcid.org address); one
  // that matches no author, or several, is said (unmatched)
  const unmatched = [];
  for (const { name, orcid } of orcids) {
    const a = name ? matchAuthor(name, authors) : null;
    if (a && !a.orcid) a.orcid = orcid;
    else unmatched.push(name || orcid);
  }
  const emailed = assignEmails(emails, authors);
  return { authors, affiliations, orcids: authors.filter((a) => a.orcid).length, emails: emailed, unmatched };
}

// Document Info's authors as lines typed under the title, as bioRxiv's template has them: the
// names in bold with their affiliation numbers (and * for the corresponding author, the mark of
// those who contributed equally) in superscript, then the affiliations (numbered by first
// appearance, as printed: authorblock.js), then the equal-contribution notes. policy: the journal's
// equal-contribution marks (authorblock.js equalPolicy)
export function authorParagraphs(meta, policy = EQUAL) {
  const nb = numbering(meta, policy);
  const people = new Map(nb.authors.map((p) => [p.index, p]));
  meta = printedMeta(meta);
  const authors = Array.isArray(meta.authors) ? meta.authors : [];
  const affs = Array.isArray(meta.affiliations) ? meta.affiliations : [];
  if (!authors.length) return [];
  const strong = M.strong.create(), sup = M.superscript.create();
  const t = (text, marks) => (text ? [schema.text(text, marks)] : []);
  const names = [];
  authors.forEach((a, i) => {
    if (i) names.push(...t(", ", [strong]));
    names.push(...t(`${a.given || ""} ${a.family || ""}`.trim(), [strong]));
    const p = people.get(i) || {};
    const aff = [a.affiliation || "", p.equalNumber ? p.equal : ""].filter(Boolean).join(",");
    names.push(...t(`${aff}${a.corresponding === true || a.corresponding === "true" ? "*" : ""}${p.equalNumber ? "" : p.equal || ""}`, [strong, sup]));
  });
  const out = [N.paragraph.create(null, names)];
  for (const f of affs) if (f.name) out.push(N.paragraph.create(null, [...t(String(f.id || ""), [sup]), ...t(f.name, [])]));
  for (const n of nb.notes) out.push(N.paragraph.create(null, [...t(n.mark, [sup]), ...t(n.text, [])]));
  return out;
}

// ---------------------------------------------------------------------------------------------
// 2. The abstract: a section ("Abstract" and what follows it, to the next heading) or the box
export function abstractSection(doc) {
  let found = null;
  doc.forEach((node, pos) => {
    if (found && found.open) {
      if (node.type === N.heading && node.attrs.level <= found.level) { found.open = false; return; }
      found.to = pos + node.nodeSize;
      if (node.type === N.paragraph && node.content.size) found.paragraphs.push(node);
      return;
    }
    if (!found && node.type === N.heading && /^\s*abstract\s*$/i.test(node.textContent)) {
      found = { from: pos, to: pos + node.nodeSize, level: node.attrs.level, paragraphs: [], open: true };
    }
  });
  return found;
}

// The author block straight after the abstract box (authorblock.js blockPlace puts it there): {to}
function authorBlockAfter(doc, box) {
  const after = box.pos + box.node.nodeSize;
  const next = doc.nodeAt(after);
  return next && next.type === N.author_block ? { to: after + next.nodeSize } : null;
}

export function abstractBox(doc) {
  let found = null;
  doc.forEach((node, pos) => { if (!found && node.type === N.abstract) found = { node, pos, empty: !node.textContent.trim() }; });
  return found;
}

// The section's paragraphs into the box (under the title), the section gone
export function abstractIntoBox(state) {
  const sec = abstractSection(state.doc);
  if (!sec || !sec.paragraphs.length) return null;
  const box = abstractBox(state.doc);
  if (box && !box.empty) return null;
  const tr = state.tr.delete(sec.from, sec.to);
  const made = N.abstract.create(null, sec.paragraphs);
  if (box) {
    const at = tr.mapping.map(box.pos);
    tr.replaceWith(at, at + box.node.nodeSize, made);
  } else {
    const first = state.doc.firstChild;
    tr.insert(tr.mapping.map(first && first.type === N.title ? first.nodeSize : 0), made);
  }
  return tr;
}

// The box's paragraphs as an "Abstract" section, after the author block or the authors typed under
// the title (or where the box was), the box gone: the authors stay between the title and the abstract
export function abstractIntoSection(state) {
  const box = abstractBox(state.doc);
  if (!box || box.empty || abstractSection(state.doc)) return null;
  const typed = typedAuthors(state.doc);
  const block = authorBlockAfter(state.doc, box);
  const tr = state.tr.delete(box.pos, box.pos + box.node.nodeSize);
  const at = tr.mapping.map(block ? block.to : typed ? typed.to : box.pos);
  const paras = [];
  box.node.forEach((p) => paras.push(p));
  tr.insert(at, [N.heading.create({ level: 1 }, schema.text("Abstract")), ...paras]);
  return tr;
}
