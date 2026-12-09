// Statements entered once (Layout ▸ Statements): who did what, who paid, competing interests, where
// the data and code are, ethics, and the use of AI tools. They're kept with the document's
// information (meta.statements), not typed into a section, so each journal gets them under its own
// heading, in its own place and in its own form, and nothing is rewritten between submissions.
//
// meta.statements = {
//   contributions: {mode: "credit" | "text", roles: {"<author index>": [role ids]}, text},
//   funding:       {grants: [{funder, number, recipient}], text},
//   competing:     {none: bool, text},
//   data, code, ethics, ai, acknowledgements: text
// }
//
// A journal's form for contributions (journals.py STATEMENTS): "credit_list" (Role: A.B., C.D.)
// or "sentence" (A.B. and C.D. conceived the study.), the default.

import { schema } from "./schema.js";
import { sectionsOf, useOf } from "./structure.js";
import { CREDIT, initials, rolesOf, creditParagraphs, wordingOf } from "./credit.js";

const N = schema.nodes;

// The 14 CRediT roles (credit.niso.org), with how each reads in a sentence: credit.js, where the
// CRediT block is made
export { CREDIT };

// The statements, in the order they're listed: [key, the section kind (structure.js), what it's called]
export const STATEMENTS = [
  ["contributions", "author_contributions", "Author contributions"],
  ["funding", "funding", "Funding"],
  ["competing", "competing_interests", "Competing interests"],
  ["data", "data_availability", "Data availability"],
  ["code", "code_availability", "Code availability"],
  ["ethics", "ethics", "Ethics"],
  ["ai", "ai_declaration", "Declaration of generative AI use"],
  ["acknowledgements", "acknowledgements", "Acknowledgements"],
];

// "Ana María" "López-Ruiz" -> "A.M.L.-R." (credit.js)
export { initials };

export const fullName = (a) => [a.given, a.family].map((s) => String(s || "").trim()).filter(Boolean).join(" ");

// "A", "A and B", "A, B and C" (serial: "A, B, and C")
export function listOf(items, serial = false) {
  if (items.length < 2) return items.join("");
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}${serial ? "," : ""} and ${items[items.length - 1]}`;
}

const clean = (s) => String(s || "").replace(/\s+\n/g, "\n").trim();
const paragraphs = (s) => clean(s).split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
const stop = (s) => (/[.!?…]$/.test(s) ? s : `${s}.`);

// Who has each role: [[role id, role name, phrase, [authors]]], roles nobody has left out
// (each author's roles by the author's id where the document has them, else by place: credit.js)
function byRole(meta) {
  const authors = Array.isArray(meta.authors) ? meta.authors : [];
  const roles = rolesOf(meta);
  return CREDIT.map(([id, name, phrase]) => [id, name, phrase,
    authors.filter((_, i) => (roles[i] || []).includes(id))]).filter((r) => r[3].length);
}

// The contributions as a journal wants them: paragraphs of plain text
export function contributionText(meta, form = "sentence") {
  const c = (meta.statements || {}).contributions || {};
  if (c.mode !== "credit") return paragraphs(c.text);
  const rows = byRole(meta);
  if (!rows.length) return paragraphs(c.text);
  const extra = paragraphs(c.text);
  if (form === "credit_list") {
    return [stop(rows.map(([, name, , who]) => `${name}: ${who.map(initials).join(", ")}`).join("; ")), ...extra];
  }
  // Sentences: roles the same people share are said together ("A.B. and C.D. conceived the study and wrote the first draft.")
  const groups = new Map();
  for (const [, , phrase, who] of rows) {
    const key = who.map(initials).join("|");
    if (!groups.has(key)) groups.set(key, { who, phrases: [] });
    groups.get(key).phrases.push(phrase);
  }
  const all = Array.isArray(meta.authors) ? meta.authors.length : 0;
  const text = [...groups.values()].map(({ who, phrases }) =>
    `${who.length === all && all > 2 ? "All authors" : listOf(who.map(initials))} ${listOf(phrases)}.`).join(" ");
  return [text, ...extra];
}

export function fundingText(meta) {
  const f = (meta.statements || {}).funding || {};
  const grants = (f.grants || []).filter((g) => clean(g.funder));
  const out = [];
  if (grants.length) {
    // (one funder's grants together: "the NSF (IOS-1 to A.B.; IOS-2 to C.D.)")
    const funders = new Map();
    for (const g of grants) {
      const key = clean(g.funder);
      if (!funders.has(key)) funders.set(key, []);
      const what = [clean(g.number), clean(g.recipient) ? `to ${clean(g.recipient)}` : ""].filter(Boolean).join(" ");
      if (what) funders.get(key).push(what);
    }
    out.push(`This work was supported by ${listOf([...funders.entries()].map(([name, list]) => (list.length ? `${name} (${list.join("; ")})` : name)))}.`);
  }
  return [...out, ...paragraphs(f.text)];
}

export function competingText(meta) {
  const c = (meta.statements || {}).competing || {};
  const typed = paragraphs(c.text);
  if (typed.length) return typed.map(stop);
  return c.none ? ["The authors declare no competing interests."] : [];
}

// A statement's paragraphs, as the journal would print them ([] when there's nothing to say)
export function statementText(meta, key, forms = {}) {
  const s = meta.statements || {};
  // (CRediT roles ticked: the statement the CRediT block prints, in the journal's wording or the
  // block's own: credit.js; else as typed, or in the older sentence form)
  if (key === "contributions") return creditMode(meta) ? creditParagraphs(meta, wordingOf(meta, forms)) : contributionText(meta, forms.contributions || "sentence");
  if (key === "funding") return fundingText(meta);
  if (key === "competing") return competingText(meta);
  return paragraphs(s[key]);
}

// Whether the contributions are CRediT roles with something ticked
export const creditMode = (meta) => ((meta.statements || {}).contributions || {}).mode === "credit" && rolesOf(meta).some((r) => r.length);

export const hasStatements = (meta) => STATEMENTS.some(([key]) => statementText(meta, key).length);

// What writing the statements into the document would do, for a journal's structure (spec, or
// null) and forms: [{key, kind, name, text: [paragraphs], how: "replace" | "add" | "same" | "left out"}]
// ("left out": the journal takes it elsewhere or has no such section, so it stays with the document's information)
export function planStatements(doc, meta, spec, forms = {}) {
  const secs = sectionsOf(doc);
  const out = [];
  const bodyOf = (sec) => { const now = []; doc.nodesBetween(sec.pos + sec.node.nodeSize, sec.end, (n) => { if (n.isTextblock) now.push(n.textContent.trim()); return !n.isTextblock; }); return now.filter(Boolean); };
  // An AI declaration where the journal has no section for it (forms.ai): with the
  // acknowledgements, or as the methods' last paragraph
  const aiText = statementText(meta, "ai", forms);
  const aiSection = useOf(spec, "ai_declaration") || secs.find((s) => s.kind === "ai_declaration");
  const aiWith = aiText.length && !aiSection && ["methods", "acknowledgements"].includes(forms.ai) ? forms.ai : null;
  for (const [key, kind, name] of STATEMENTS) {
    let text = statementText(meta, key, forms);
    if (key === "acknowledgements" && aiWith === "acknowledgements" && useOf(spec, "acknowledgements") !== "unused") text = [...text, ...aiText];
    if (key === "ai" && aiWith === "acknowledgements" && useOf(spec, "acknowledgements") !== "unused") {
      out.push({ key, kind: "acknowledgements", name: "Acknowledgements", text: aiText, how: "with" });   // (written with them)
      continue;
    }
    if (key === "ai" && aiWith === "methods") {
      const methods = secs.find((s) => s.kind === "methods");
      const there = methods ? bodyOf(methods) : [];
      out.push({ key, kind: "methods", name: methods ? methods.name.trim() : "Methods", text: aiText,
        how: !methods ? "left out" : (aiText.every((t) => there.includes(t)) ? "same" : "append") });
      continue;
    }
    if (!text.length) continue;
    const use = useOf(spec, kind);
    const sec = secs.find((s) => s.kind === kind);
    let how;
    // (the CRediT block in the section already: it prints the statement itself)
    const block = key === "contributions" && sec && hasCreditBlock(doc, sec);
    if (use === "unused") how = "left out";
    else if (block) how = "same";
    else if (sec) {
      const now = [];
      doc.nodesBetween(sec.pos + sec.node.nodeSize, sec.end, (n) => { if (n.isTextblock) now.push(n.textContent.trim()); return !n.isTextblock; });
      how = now.filter(Boolean).join("\n") === text.join("\n") ? "same" : "replace";
    } else how = use || !spec || key !== "ai" ? "add" : "left out";   // (an AI declaration gets a section only where the journal has one)
    out.push({ key, kind, name: use && use !== "unused" ? use.name : (sec ? sec.name : name), text, how });
  }
  return out;
}

// Whether a section has the CRediT block in it
function hasCreditBlock(doc, sec) {
  let found = false;
  doc.nodesBetween(sec.pos, sec.end, (n) => { if (n.type === N.credit_block) found = true; return !found && !n.isTextblock; });
  return found;
}

// Write the statements into the document under the journal's headings: a transaction (one undo
// step), or null when there's nothing to change. A section there already has its text replaced;
// one that's missing is added where the journal has it (else before the references).
export function writeStatements(state, meta, spec, forms = {}) {
  const plan = planStatements(state.doc, meta, spec, forms).filter((p) => p.how === "replace" || p.how === "add" || p.how === "append");
  if (!plan.length) return null;
  const tr = state.tr;
  // (CRediT roles: the CRediT block, which prints them and what's typed to add after them: credit.js)
  const paras = (text, key) => (key === "contributions" && creditMode(meta) ? [N.credit_block.create()] : text.map((t) => N.paragraph.create(null, schema.text(t))));
  for (const p of plan) {
    const secs = sectionsOf(tr.doc);
    const sec = secs.find((s) => s.kind === p.kind);
    if (p.how === "append") {   // (the methods' last paragraph)
      if (sec) tr.insert(sec.end, paras(p.text, p.key));
      continue;
    }
    if (sec) {
      tr.replaceWith(sec.pos + sec.node.nodeSize, sec.end, paras(p.text, p.key));
      continue;
    }
    const use = useOf(spec, p.kind);
    let at = null;
    if (use && use !== "unused") {   // (where the journal has it: after the section before it in its order)
      for (const s of secs) {
        const u = useOf(spec, s.kind);
        if (u && u !== "unused" && u.rank < use.rank) at = s.end;
        if (u && u !== "unused" && u.rank > use.rank && at === null) { at = s.pos; break; }
      }
    }
    if (at === null) {
      const refs = secs.find((s) => s.kind === "references");
      let end = tr.doc.content.size;
      tr.doc.forEach((n, pos) => { if (n.type === N.supplement || n.type === N.supplement_link) end = Math.min(end, pos); });
      at = refs ? refs.pos : (secs.length ? Math.min(secs[secs.length - 1].end, end) : end);
    }
    const level = secs.length ? secs[0].level : 1;
    tr.insert(at, [N.heading.create({ level }, schema.text(p.name)), ...paras(p.text, p.key)]);
  }
  return tr.docChanged ? tr : null;
}
