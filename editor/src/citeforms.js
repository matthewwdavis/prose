// Citation forms (Matthew, 2 Dec 2026: natbib's set, for writers who know LaTeX). A citation reads as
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

// The usual bracket with nothing before or after: as every citation was before forms
export function isPlain(attrs) {
  const f = formOf(attrs);
  return f.form === "normal" && !f.prefix && !f.suffix;
}

// Its text's key in the editor's author–year texts (labels.citeText): its keys ("a|b"), its form too when it has one
export function textKey(attrs) {
  const keys = (attrs.keys || []).join("|");
  if (isPlain(attrs)) return keys;
  const f = formOf(attrs);
  return JSON.stringify([keys, f.form, f.prefix, f.suffix]);
}

// What citation_texts takes for it: its keys, else its keys with its form
export function describe(attrs) {
  if (isPlain(attrs)) return attrs.keys || [];
  return { keys: attrs.keys || [], ...formOf(attrs) };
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
  if (cits.length && prefix) cits[0].citationPrefix = words(prefix);
  if (cits.length && suffix) cits[cits.length - 1].citationSuffix = OWN_PUNCT.test(suffix) ? words(suffix) : [{ t: "Str", c: "," }, { t: "Space" }, ...words(suffix)];
  const marked = keys.map((k) => (form === "year" ? "-@" : "@") + k).join("; ");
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
  const suffix = citations.length ? stringify(citations[citations.length - 1].citationSuffix || []).trim().replace(/^,\s*/, "") : "";
  return { keys, form, prefix, suffix };
}

// 3. Names and years from the references (CSL JSON)
const family = (p) => `${p["non-dropping-particle"] ? `${p["non-dropping-particle"]} ` : ""}${p.family || p.literal || ""}`;

// "Smith", "Smith and Lee", "Smith et al." (natbib's short list, as the pages print it in a numbered
// journal); a reference with no authors, its title's first two words; one prose has no details for, its key
export function shortNames(ref, key = "") {
  if (!ref) return key;
  const a = ref.author || ref.editor || [];
  if (!a.length) return String(ref.title || key).split(/\s+/).slice(0, 2).join(" ");
  if (a.length === 1) return family(a[0]);
  if (a.length === 2) return `${family(a[0])} and ${family(a[1])}`;
  return `${family(a[0])} et al.`;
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
  if (form === "author") return { html: escHTML(joinParts(names, true)), words: true };
  if (form === "year") {
    return { html: escHTML(`(${prefix ? `${prefix} ` : ""}${keys.map((k) => yearOf(refOf(k))).join("; ")}${afterText(suffix)})`), words: true };
  }
  if (form === "intext") {
    const parts = keys.map((k, i) => `${escHTML(names[i])}${raised(labelOf([k]) + (i === keys.length - 1 ? afterText(suffix) : ""))}`);
    return { html: `${prefix ? `${escHTML(prefix)} ` : ""}${joinParts(parts)}`, words: true };
  }
  return { html: escHTML(`${prefix ? `${prefix} ` : ""}${labelOf(keys)}${afterText(suffix)}`), words: false };
}

// In an author–year journal, while the style's own text is on its way (and the menu's examples)
export function authorYearText(attrs, refOf) {
  const { form, prefix, suffix } = formOf(attrs);
  const keys = attrs.keys || [];
  const before = prefix ? `${prefix} ` : "";
  const names = (k) => shortNames(refOf(k), k);
  if (form === "author") return joinParts(keys.map(names), true);
  if (form === "year") return `(${before}${keys.map((k) => yearOf(refOf(k))).join("; ")}${afterText(suffix)})`;
  if (form === "intext") return `${before}${joinParts(keys.map((k, i) => `${names(k)} (${yearOf(refOf(k))}${i === keys.length - 1 ? afterText(suffix) : ""})`))}`;
  return `(${before}${keys.map((k) => `${names(k)}, ${yearOf(refOf(k))}`).join("; ")}${afterText(suffix)})`;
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
