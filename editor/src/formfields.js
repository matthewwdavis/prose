// What a journal's submission system asks to have typed in again (Editorial Manager, ScholarOne,
// eJournalPress…), gathered from the document so each can be copied in one click: the title, the
// abstract as plain text, the keywords, each author's details, the counts, the statements.
// [{group, fields: [{label, text, note?}]}], fields with nothing to copy left out.

import { printedMeta, numbering, EQUAL } from "./authorblock.js";
import { schema } from "./schema.js";
import { abstractBox, abstractSection } from "./switching.js";
import { STATEMENTS, statementText, fullName } from "./statements.js";
import { runningTitle } from "./shorttitle.js";

const N = schema.nodes;

export function titleOf(doc) {
  let title = "";
  doc.forEach((n) => { if (n.type === N.title && !title) title = n.textContent.trim(); });
  return title;
}

// The abstract as plain text, its paragraphs a blank line apart
export function abstractText(doc) {
  const box = abstractBox(doc);
  const out = [];
  if (box && !box.empty) box.node.forEach((p) => { if (p.textContent.trim()) out.push(p.textContent.trim()); });
  else {
    const sec = abstractSection(doc);
    if (sec) for (const p of sec.paragraphs) out.push(p.textContent.trim());
  }
  return out.join("\n\n");
}

// An author's affiliations in words: "1,2" -> ["Department of…", "Institute of…"]
export function affiliationsOf(author, meta) {
  const affs = Array.isArray(meta.affiliations) ? meta.affiliations : [];
  return String(author.affiliation || "").split(/[,;\s]+/).filter(Boolean)
    .map((id) => (affs.find((a) => String(a.id) === id) || {}).name).filter(Boolean);
}

const n = (x) => Number(x || 0).toLocaleString("en-US");

// c: {doc, meta, counts (wordcount.js countParts, or null), forms (the journal's statement forms),
// supplementItems (how many figures and tables the supplement has), reviewers ({suggested, excluded}, or null),
// equal (the journal's equal-contribution marks: authorblock.js equalPolicy)}
export function formFields(c) {
  const { doc, meta = {}, counts = null, forms = {}, supplementItems = 0, reviewers = null, equal = EQUAL } = c;
  const authors = Array.isArray(meta.authors) ? meta.authors : [];
  const groups = [];
  const group = (name, fields) => { const kept = fields.filter((f) => f && String(f.text || "").trim()); if (kept.length) groups.push({ group: name, fields: kept }); };

  group("Manuscript", [
    { label: "Title", text: titleOf(doc) },
    { label: "Short title", text: runningTitle(meta).text },
    { label: "Abstract", text: abstractText(doc), note: "as plain text" },
    { label: "Keywords", text: (meta.keywords || []).join("; "), note: "separated by semicolons" },
    { label: "Keywords, one on each line", text: (meta.keywords || []).length > 1 ? (meta.keywords || []).join("\n") : "" },
  ]);

  // (the equal-contribution groups as printed: authorblock.js numbering)
  const notes = numbering(meta, equal).notes;
  const equallyWith = (i) => { const n = notes.find((x) => x.members.includes(i)); return n ? n.members.filter((k) => k !== i).map((k) => fullName(authors[k])) : []; };
  group("Authors", [
    { label: "All authors, in order", text: authors.map(fullName).join(", ") },
    { label: "Corresponding author", text: authors.filter((a) => a.corresponding === true || a.corresponding === "true")
      .map((a) => [fullName(a), a.email].filter(Boolean).join(", ")).join("; ") },
    // (numbered as printed: by first appearance, authorblock.js)
    { label: "Affiliations", text: (printedMeta(meta).affiliations || []).map((a) => `${a.id ? `${a.id}. ` : ""}${a.name}`).join("\n") },
    // (who contributed equally, a group on each line, with its mark and note as printed)
    { label: "Contributed equally", text: notes.map((n) => `${n.members.map((k) => fullName(authors[k])).join(", ")} (${n.mark}: ${n.text})`).join("\n") },
  ]);
  authors.forEach((a, i) => group(`Author ${i + 1}: ${fullName(a)}`, [
    { label: "Given name", text: a.given || "" }, { label: "Family name", text: a.family || "" },
    { label: "Email", text: a.email || "" }, { label: "ORCID", text: a.orcid || "" },
    { label: "Affiliation", text: affiliationsOf(a, meta).join("; ") },
    { label: "Contributed equally with", text: equallyWith(i).join(", ") },
  ]));

  if (counts) {
    group("Counts", [
      { label: "Words in the main text", text: n(counts.main) }, { label: "Words in the abstract", text: counts.abstract ? n(counts.abstract) : "" },
      { label: "Words in the methods", text: counts.methods ? n(counts.methods) : "" },
      { label: "Figures", text: String(counts.figures) }, { label: "Tables", text: String(counts.tables) },
      { label: "References", text: String(counts.references) },
      { label: "Supplementary figures and tables", text: supplementItems ? String(supplementItems) : "" },
      { label: "Characters in the title", text: counts.title ? String(counts.title) : "", note: "with spaces" },
    ]);
  }

  group("Statements", STATEMENTS.map(([key, , name]) => ({ label: name, text: statementText(meta, key, forms).join("\n\n") })));

  if (reviewers) {
    const who = (r) => [r.name, r.institution, r.email, r.expertise || r.reason].filter(Boolean).join(", ");
    group("Reviewers", [
      { label: "Suggested reviewers", text: (reviewers.suggested || []).map(who).join("\n") },
      { label: "Reviewers to exclude", text: (reviewers.excluded || []).map(who).join("\n") },
    ]);
  }
  return groups;
}
