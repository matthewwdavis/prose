// Citation forms (2 Dec 2026: natbib's set, for writers who know LaTeX). A citation reads as
//
//   author in the sentence   Smith et al. (2020)    Smith et al. [3]   \citet          form "intext"
//   the usual bracket       (Smith et al., 2020)   [3]                \citep          form "normal"
//   year only               (2020)                 (2020)             \citeyearpar    form "year"
//   author only              Smith et al.           Smith et al.       \citeauthor     form "author"
//
// with text before and after inside it, "(see Smith et al., 2020, Fig. 3)" (prefix, suffix). Chosen
// from the citation's right-click menu and the Edit Citation box (cite.js); each citation keeps its
// own, so a journal switch keeps it. Saved as pandoc has it: each reference's mode (AuthorInText,
// SuppressAuthor, NormalCitation), the text before on the first reference, the text after on the
// last (after a comma); author only, Span.cite-author round it. The pages and every export:
// prose/filters/citeforms.lua; the editor's author–year text: pandoc_io.citation_texts.
//
// A paper of several may have its own page or text (archive's Word add-in, a Word file prose wrote:
// "(Smith, 2020, p. 3; Jones, 2019, p. 5)"): each, {key: {prefix, suffix}}, holds the texts the
// citation's own prefix (first paper) and suffix (last paper) don't, so they come back from pandoc and
// go out again as they were (null: none, as every citation had before).

import { NodeSelection } from "prosemirror-state";
import { closeHistory } from "prosemirror-history";
import { citeLabel } from "./numbering.js";

export const FORMS = ["intext", "normal", "year", "author"];
export const FORM_NAMES = { intext: "Author in the Sentence", normal: "In Brackets", year: "Year Only", author: "Author Only" };
const MODE = { normal: "NormalCitation", intext: "AuthorInText", year: "SuppressAuthor", author: "AuthorInText" };
// (text after that starts with its own punctuation goes in as it is; other text after a comma)
const OWN_PUNCT = /^[,;:.)\]]/;

const escHTML = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// 1. A citation's form, tidied: {form, prefix, suffix}
export function formOf(attrs) {
  const form = FORMS.includes(attrs && attrs.form) ? attrs.form : "normal";
  return { form, prefix: String((attrs && attrs.prefix) || "").trim(), suffix: String((attrs && attrs.suffix) || "").trim() };
}

// A paper's own texts, besides the citation's prefix and suffix: {key: {prefix, suffix}}, tidied (null: none)
export function eachOf(attrs) {
  const each = attrs && attrs.each;
  if (!each || typeof each !== "object") return null;
  const out = {};
  for (const k of attrs.keys || []) {
    const e = each[k];
    if (!e || typeof e !== "object") continue;
    const prefix = String(e.prefix || "").trim(), suffix = String(e.suffix || "").trim();
    if (prefix || suffix) out[k] = { prefix, suffix };
  }
  return Object.keys(out).length ? out : null;
}

// each with its papers' keys changed (rename(key): the new key, or several: the texts go with the first)
export function eachRenamed(each, rename) {
  if (!each || typeof each !== "object") return null;
  const out = {};
  for (const [k, v] of Object.entries(each)) {
    const n = rename(k);
    const to = Array.isArray(n) ? n[0] : n;
    if (to && !out[to]) out[to] = v;
  }
  return Object.keys(out).length ? out : null;
}

// The text before and after one paper of several (i: its place): the citation's own on the first and
// last, the paper's own (each) between
function partOf(attrs, i) {
  const keys = attrs.keys || [];
  const { prefix, suffix } = formOf(attrs);
  const own = (eachOf(attrs) || {})[keys[i]] || { prefix: "", suffix: "" };
  return { prefix: i === 0 ? prefix : own.prefix, suffix: i === keys.length - 1 ? suffix : own.suffix };
}

// The usual bracket with nothing before or after: as every citation was before forms
export function isPlain(attrs) {
  const f = formOf(attrs);
  return f.form === "normal" && !f.prefix && !f.suffix && !eachOf(attrs);
}

// Its text's key in the editor's author–year texts (labels.citeText): its keys ("a|b"), its form too when it has one
export function textKey(attrs) {
  const keys = (attrs.keys || []).join("|");
  if (isPlain(attrs)) return keys;
  const f = formOf(attrs), each = eachOf(attrs);
  return JSON.stringify(each ? [keys, f.form, f.prefix, f.suffix, each] : [keys, f.form, f.prefix, f.suffix]);
}

// What citation_texts takes for it: its keys, else its keys with its form
export function describe(attrs) {
  if (isPlain(attrs)) return attrs.keys || [];
  const each = eachOf(attrs);
  return { keys: attrs.keys || [], ...formOf(attrs), ...(each ? { each } : {}) };
}

// The text after as it follows the number or year: "Fig. 3" after a comma, "; also" as it is
export function afterText(suffix) {
  return suffix ? (OWN_PUNCT.test(suffix) ? suffix : `, ${suffix}`) : "";
}

// 2. pandoc. words: text as pandoc's words and spaces (pandoc.js textToInlines)
export function citeToPandoc(attrs, words) {
  const { form, prefix, suffix } = formOf(attrs);
  const keys = attrs.keys || [];
  const cits = keys.map((k) => ({ citationId: k, citationPrefix: [], citationSuffix: [], citationMode: { t: MODE[form] }, citationNoteNum: 0, citationHash: 0 }));
  const after = (s) => (OWN_PUNCT.test(s) ? words(s) : [{ t: "Str", c: "," }, { t: "Space" }, ...words(s)]);
  if (cits.length && prefix) cits[0].citationPrefix = words(prefix);
  if (cits.length && suffix) cits[cits.length - 1].citationSuffix = after(suffix);
  // (a paper's own text before or after, between the first and the last: each)
  const each = eachOf(attrs);
  if (each) {
    cits.forEach((c, i) => {
      const own = each[c.citationId];
      if (!own) return;
      if (i > 0 && own.prefix) c.citationPrefix = words(own.prefix);
      if (i < cits.length - 1 && own.suffix) c.citationSuffix = after(own.suffix);
    });
  }
  const marked = keys.map((k, i) => {
    const part = each ? partOf(attrs, i) : { prefix: "", suffix: "" };
    return `${i > 0 && part.prefix ? `${part.prefix} ` : ""}${form === "year" ? "-@" : "@"}${k}${i < keys.length - 1 ? afterText(part.suffix) : ""}`;
  }).join("; ");
  const text = form === "intext" || form === "author" ? marked : `[${prefix ? `${prefix} ` : ""}${marked}${afterText(suffix)}]`;
  const cite = { t: "Cite", c: [cits, [{ t: "Str", c: text }]] };
  return form === "author" ? { t: "Span", c: [["", ["cite-author"], []], [cite]] } : cite;
}

// A Cite's citation attrs (author: it was in Span.cite-author). stringify: pandoc inlines as text
export function citeFromPandoc(citations, stringify, author = false) {
  const keys = citations.map((c) => c.citationId);
  const modes = new Set(citations.map((c) => (c.citationMode && c.citationMode.t) || "NormalCitation"));
  const only = (m) => modes.size === 1 && modes.has(m);
  const form = author ? "author" : only("AuthorInText") ? "intext" : only("SuppressAuthor") ? "year" : "normal";
  const prefix = citations.length ? stringify(citations[0].citationPrefix || []).trim() : "";
  const after = (c) => stringify(c.citationSuffix || []).trim().replace(/^,\s*/, "");
  const suffix = citations.length ? after(citations[citations.length - 1]) : "";
  // (a paper's own text between the first and the last, kept: each)
  const each = {};
  citations.forEach((c, i) => {
    const own = { prefix: i > 0 ? stringify(c.citationPrefix || []).trim() : "", suffix: i < citations.length - 1 ? after(c) : "" };
    if (own.prefix || own.suffix) each[c.citationId] = own;
  });
  return Object.keys(each).length ? { keys, form, prefix, suffix, each } : { keys, form, prefix, suffix };
}

// 3. Names and years from the references (CSL JSON)
const family = (p) => `${p["non-dropping-particle"] ? `${p["non-dropping-particle"]} ` : ""}${p.family || p.literal || ""}`;

// A name that only says the list is cut short: labapp's format.ET_AL_PATTERN ("others", "and others",
// "et al.", "et al", "et. al.", "et al. Others", "u. a.", "et coll.", "y col."), any capitals, held whole in
// one part or split across given and family with the given part in lower case ({"given": "et", "family":
// "al."}); "Other", {"given": "Ann", "family": "Others"} or {"given": "Et", "family": "Al"} are people. The
// same test as labapp's format.is_et_al (citeforms.lua is_others too)
const ET_AL_PATTERN = String.raw`(?:(?:et\s+al\.?\s+)?others|and\s+others|et(?:\.\s*|\s+)al(?:\.|…)?,?|u\.\s?a\.|et\s+coll\.|y\s+cols?\.)`;
// (Python's \s and strip(), not JavaScript's: U+001C-U+001F and U+0085 are spaces there, U+FEFF isn't;
// and its re.IGNORECASE reads "ſ" as "s")
const PY_WS = "\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const pyStrip = (s) => s.replace(new RegExp(`^[${PY_WS}]+|[${PY_WS}]+$`, "g"), "");
const ET_AL = new RegExp(`^${ET_AL_PATTERN.replace(/\\s/g, "\u0000").replace(/s/g, "[s\u017f]").replace(/\u0000/g, `[${PY_WS}]`)}$`, "i");
const NAME_PARTS = ["literal", "given", "dropping-particle", "non-dropping-particle", "family", "suffix"];
export function isOthers(p) {
  if (!p || typeof p !== "object") return false;
  const parts = NAME_PARTS.map((k) => pyStrip(String(p[k] ?? ""))).filter(Boolean);
  if (!parts.length) return false;
  const given = pyStrip(String(p.given ?? ""));
  if (parts.length > 1 && given !== given.toLowerCase()) return false;
  return ET_AL.test(parts.join(" "));
}

// A list's people, without the word that says it goes on; cut: it had one (so it is printed "et al.").
// An entry that isn't a name (a string, a number) is a name written whole, as refprep.printable_name
// prints it: never dropped
export function namedPeople(people) {
  const list = Array.isArray(people) ? people : (people ? [people] : []);
  const all = list.map((p) => (typeof p === "string" || typeof p === "number" ? (String(p).trim() ? { literal: String(p) } : null) : p))
    .filter((p) => p && typeof p === "object");
  const named = all.filter((p) => !isOthers(p));
  return { named, cut: named.length !== all.length };
}

// "Smith", "Smith and Lee", "Smith et al." (natbib's short list, as the pages print it in a numbered
// journal; a list cut short is "Smith et al." however many names it keeps); a reference with no
// authors, its title's first two words; one prose has no details for, its key
export function shortNames(ref, key = "") {
  if (!ref) return key;
  const { named: a, cut } = namedPeople(ref.author || ref.editor);
  if (!a.length) return String(ref.title || key).split(/\s+/).slice(0, 2).join(" ");
  if (cut || a.length > 2) return `${family(a[0])} et al.`;
  if (a.length === 1) return family(a[0]);
  return `${family(a[0])} and ${family(a[1])}`;
}

export function yearOf(ref) {
  const y = ref && ref.issued && (ref.issued["date-parts"] || [[]])[0][0];
  return y ? String(y) : "n.d.";
}

// "A", "A and B", "A, B and C" (commas only: author only, whose names may have "and" in them)
export function joinParts(parts, commas = false) {
  if (commas || parts.length < 2) return parts.join(", ");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

// 4. How it reads. In a numbered journal ({labelOf(keys): "1–3"}): {html, words} (words: on the
// line, not raised; the usual bracket is the raised number, as before). refOf(key): its reference
export function numberedView(attrs, labelOf, refOf) {
  const { form, prefix, suffix } = formOf(attrs);
  const keys = attrs.keys || [];
  const names = keys.map((k) => shortNames(refOf(k), k));
  const raised = (t) => `<sup class="cite-n">${escHTML(t)}</sup>`;
  // (a paper's own text before and after, between the first and the last: each)
  const each = eachOf(attrs);
  const inner = (i) => (each ? partOf(attrs, i) : { prefix: "", suffix: "" });
  const pre = (i) => (i > 0 && inner(i).prefix ? `${inner(i).prefix} ` : "");
  const post = (i) => (i < keys.length - 1 ? afterText(inner(i).suffix) : afterText(suffix));
  if (form === "author") return { html: escHTML(joinParts(names, true)), words: true };
  if (form === "year") {
    return { html: escHTML(`(${prefix ? `${prefix} ` : ""}${keys.map((k, i) => `${pre(i)}${yearOf(refOf(k))}${i < keys.length - 1 ? post(i) : ""}`).join("; ")}${afterText(suffix)})`), words: true };
  }
  if (form === "intext") {
    const parts = keys.map((k, i) => `${escHTML(pre(i) + names[i])}${raised(labelOf([k]) + post(i))}`);
    return { html: `${prefix ? `${escHTML(prefix)} ` : ""}${joinParts(parts)}`, words: true };
  }
  // (each paper's number of its own where one has its own page, "; " between it and the papers either
  // side, as the pages have it: "1, p. 3; 2, p. 5", "1; also 2,3"; citeforms.lua DELIM)
  const last = keys.length - 1;
  const ownAfter = (i) => !!(i < last ? inner(i).suffix : suffix);
  const own = (i) => ownAfter(i) || !!pre(i);
  const apart = keys.some((k, i) => (i < last && inner(i).suffix) || pre(i));
  const sep = (i) => (apart && (own(i) || ownAfter(i - 1)) ? "; " : ", ");
  const numbers = each ? keys.map((k, i) => `${i > 0 ? sep(i) : ""}${pre(i)}${labelOf([k])}${i < last ? post(i) : ""}`).join("") : labelOf(keys);
  return { html: escHTML(`${prefix ? `${prefix} ` : ""}${numbers}${afterText(suffix)}`), words: false };
}

// In an author–year journal, while the style's own text is on its way (and the menu's examples)
export function authorYearText(attrs, refOf) {
  const { form, prefix, suffix } = formOf(attrs);
  const keys = attrs.keys || [];
  const before = prefix ? `${prefix} ` : "";
  const names = (k) => shortNames(refOf(k), k);
  // (a paper's own text before and after, between the first and the last: each)
  const each = eachOf(attrs);
  const inner = (i) => (each ? partOf(attrs, i) : { prefix: "", suffix: "" });
  const pre = (i) => (i > 0 && inner(i).prefix ? `${inner(i).prefix} ` : "");
  const post = (i) => (i < keys.length - 1 ? afterText(inner(i).suffix) : "");
  if (form === "author") return joinParts(keys.map(names), true);
  if (form === "year") return `(${before}${keys.map((k, i) => `${pre(i)}${yearOf(refOf(k))}${post(i)}`).join("; ")}${afterText(suffix)})`;
  if (form === "intext") return `${before}${joinParts(keys.map((k, i) => `${pre(i)}${names(k)} (${yearOf(refOf(k))}${i === keys.length - 1 ? afterText(suffix) : post(i)})`))}`;
  return `(${before}${keys.map((k, i) => `${pre(i)}${names(k)}, ${yearOf(refOf(k))}${post(i)}`).join("; ")}${afterText(suffix)})`;
}

// Each form as this citation would read in it, as text: the menu's and the Edit Citation box's
// examples. numbered: the journal numbers its citations (its numbers in brackets, as natbib's)
export function examples(attrs, { numbered, labelOf, refOf }) {
  const out = {};
  for (const form of FORMS) {
    const a = { ...attrs, form };
    if (!numbered) { out[form] = authorYearText(a, refOf); continue; }
    const v = numberedView(a, labelOf, refOf);
    const text = v.html.replace(/<sup class="cite-n">([^<]*)<\/sup>/g, " [$1]").replace(/<[^>]+>/g, "")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
    out[form] = v.words ? text : `[${text}]`;
  }
  return out;
}

// 5. The citation in the text (nodeviews.js RefView): ay, the editor shows author and year; text, the
// style's own (HTML: citation_texts) once it has come; labelOf, refOf as above; fallback(keys): the
// plain citation's author and year while the style's text comes (app.js citeFallback)
export function paintCitation(dom, attrs, { ay, text, labelOf, refOf, fallback }) {
  const plain = isPlain(attrs);
  let words = ay;
  if (ay && text) dom.innerHTML = text;
  else if (ay) dom.textContent = plain && fallback ? fallback(attrs.keys || []) : authorYearText(attrs, refOf);
  else if (plain) dom.textContent = labelOf(attrs.keys || []);
  else {
    const v = numberedView(attrs, labelOf, refOf);
    words = v.words;
    if (v.words) dom.innerHTML = v.html; else dom.textContent = v.html.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  }
  dom.classList.toggle("cite-ay", ay);
  dom.classList.toggle("cite-words", words && !ay);
  if (plain) delete dom.dataset.form; else dom.dataset.form = formOf(attrs).form;
}

// The words a citation shows, for Word Count's Count Citations as Words: numbered, its number's one
// word ("1"), or the names it shows with it
export function shownWords(attrs, refOf) {
  const { form } = formOf(attrs);
  if (isPlain(attrs) || form === "normal") return "1";
  const v = numberedView(attrs, () => "1", refOf);
  return v.html.replace(/<sup class="cite-n">[^<]*<\/sup>/g, " 1").replace(/<[^>]+>/g, " ").replace(/&[a-z]+;/g, "&");
}

// 6. Changing it: its own step for ⌘Z, however soon after typing (the Edit Citation box's change too)
export function ownStep(tr) {
  return closeHistory(tr);
}

// The citation at pos given a form or text before and after
export function setCitationForm(view, pos, patch) {
  const node = view.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "citation") return false;
  const next = { ...node.attrs, ...patch };
  next.prefix = String(next.prefix || "").trim();
  next.suffix = String(next.suffix || "").trim();
  if (next.form === node.attrs.form && next.prefix === node.attrs.prefix && next.suffix === node.attrs.suffix) return true;
  const tr = ownStep(view.state.tr).setNodeMarkup(pos, null, next);
  tr.setSelection(NodeSelection.create(tr.doc, pos));
  view.dispatch(tr);
  return true;
}

// The right-click menu's items for the citation at pos: the four forms, the one it's in ticked, each
// with how it would read; Text Before and After… opens the Edit Citation box at them
// (nums: the document's numbers, nodeviews.js labels.nums)
export function formMenuItems(app, pos, nums) {
  const node = app.view.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "citation") return [];
  const ex = examples(node.attrs, citeContext(app, nums, pos));
  const now = formOf(node.attrs).form;
  const items = FORMS.map((form) => ({
    label: `${FORM_NAMES[form]}: ${ex[form]}`,
    checked: form === now,
    run: () => { setCitationForm(app.view, pos, { form }); app.view.focus(); },
  }));
  items.push({ label: "Text Before and After…", run: () => app.editCitation(pos, { focus: "prefix" }) });
  // (citations side by side joined into one, in this document: citejoin.js)
  if (app.setJoinCitations) {
    const on = !app.settings || app.settings.joinCitations !== false;
    items.push({ label: "Join Citations Side by Side", checked: on, run: () => { app.setJoinCitations(!on); app.view.focus(); } });
  }
  return items;
}

// What examples need from the app: whether the journal numbers its citations (the editor's own
// view, View ▸ Citations While Writing, aside: the pages follow the journal), its numbers (nums:
// labels.nums), its references
export function citeContext(app, nums = null, pos = null) {
  const refs = app.references || [];
  const numbered = !(app.journal && app.journal().citation_format === "author-date");
  return {
    numbered,
    refOf: (k) => refs.find((r) => r.id === k),
    labelOf: (keys) => {
      const n = nums && nums.cite ? citeLabel(keys, nums, pos) : "?";
      return n === "?" ? "1" : n;
    },
  };
}

// 7. The Edit Citation box's part (cite.js): the four forms as choices, each showing how it reads,
// and the text before and after. ctx: citeContext's. focus: "prefix" puts the cursor there
export function formPanel(attrs, ctx, focus = null) {
  const panel = document.createElement("div");
  panel.className = "cite-forms";
  let current = { ...formOf(attrs), keys: attrs.keys || [] };
  const radios = FORMS.map((form) => `<label class="cf-choice" title="${escHTML(FORM_NAMES[form])}"><input type="radio" name="cite-form" value="${form}">
    <span class="cf-name">${escHTML(FORM_NAMES[form])}</span> <span class="cf-example"></span></label>`).join("");
  panel.innerHTML = `<div class="cf-head">Cite as</div><div class="cf-choices">${radios}</div>
    <div class="cf-text"><label>Text before <input class="cf-prefix" type="text" placeholder="e.g. see" autocomplete="off" spellcheck="false"></label>
    <label>Text after <input class="cf-suffix" type="text" placeholder="e.g. Fig. 3, or p. 12" autocomplete="off" spellcheck="false"></label></div>
    <div class="cf-reads note"></div>`;
  const prefix = panel.querySelector(".cf-prefix"), suffix = panel.querySelector(".cf-suffix"), reads = panel.querySelector(".cf-reads");
  prefix.value = current.prefix;
  suffix.value = current.suffix;
  const sync = () => {
    current = { ...current, prefix: prefix.value, suffix: suffix.value };
    const ex = examples(current, ctx);
    for (const r of panel.querySelectorAll("input[name=cite-form]")) {
      r.checked = r.value === current.form;
      r.closest("label").querySelector(".cf-example").textContent = examples({ ...current, prefix: "", suffix: "" }, ctx)[r.value];
    }
    // (author only takes no text before or after: natbib's \citeauthor has none)
    const author = current.form === "author";
    prefix.disabled = suffix.disabled = author;
    panel.querySelector(".cf-text").title = author ? "Author only has no text before or after it" : "";
    reads.textContent = current.keys.length ? `Reads: ${ex[current.form]}` : "";
  };
  for (const r of panel.querySelectorAll("input[name=cite-form]")) r.addEventListener("change", () => { current.form = r.value; sync(); });
  prefix.addEventListener("input", sync);
  suffix.addEventListener("input", sync);
  sync();
  return {
    el: panel,
    // (the papers chosen changed: the examples follow)
    setKeys(keys) { current.keys = keys; sync(); },
    focus() { if (focus === "prefix") { prefix.focus(); prefix.select(); } },
    value() { return { form: current.form, prefix: prefix.value.trim(), suffix: suffix.value.trim() }; },
  };
}
