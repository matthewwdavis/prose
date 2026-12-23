// The document's structure: what a prose document can contain.
//
// Every node and mark here maps onto one pandoc element (pandoc.js), so a document converts to
// Typst, LaTeX, Word and Markdown without losing anything. Track Changes marks come from
// @handlewithcare/prosemirror-suggest-changes, with the author and date added to them.

import { HIGHLIGHT_HEX, hexOf } from "./colors.js";
import { noteColour } from "./darkink.js";
import { fontStack } from "./fonts.js";
import { Schema } from "prosemirror-model";
import { tableNodes } from "prosemirror-tables";
import { addSuggestionMarks } from "@handlewithcare/prosemirror-suggest-changes";
import { NO_THREADS } from "./threads.js";
import { TERM_NODE } from "./termnode.js";   // (a defined term's use: terms.js)

const SUGGESTIONS = "insertion modification deletion";
// (and Leave Out on a whole block: a figure, table or equation left out, leaveout.js; or in some
// versions only, versions.js)
const BLOCK_MARKS = `${SUGGESTIONS} leftout version`;

// A paragraph's alignment from pasted HTML: prose's own (data-align), else centred or right-aligned
// text from Word or Google Docs (their left and justified are the document's own)
// A citation's data-each (copy and paste): its papers' own texts, or null
function citeEach(text) {
  if (!text) return null;
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" && !Array.isArray(v) ? v : null;
  } catch { return null; }
}

const ALIGNS = ["left", "center", "right", "justify"];
function alignOf(dom) {
  const own = dom.getAttribute("data-align");
  if (ALIGNS.includes(own)) return own;
  const a = (dom.style.textAlign || dom.getAttribute("align") || "").toLowerCase();
  return a === "center" || a === "right" ? a : null;
}
const alignAttrs = (node) => (node.attrs.align ? { "data-align": node.attrs.align, style: `text-align: ${node.attrs.align}` } : {});

// 1. Nodes
const nodes = {
  // The Supplementary Information, where there is one, comes last: in the document (supplement), or
  // in a file of its own the document links to (supplement_link). A supplement's own file holds only it.
  // (info: Document Info as it stands, for the editor's history: app.commitInfo, authorblock.js)
  doc: { content: "title? abstract? (block+ (supplement | supplement_link)? | supplement)", marks: BLOCK_MARKS, attrs: { info: { default: null }, credit: { default: null }, comments: { default: NO_THREADS } } },   // (comments: their threads, threads.js)

  // The title and abstract sit at the top of the document but are written into its metadata
  title: {
    content: "inline*", marks: "_", defining: true,
    parseDOM: [{ tag: "h1.doc-title" }],
    toDOM: () => ["h1", { class: "doc-title" }, 0],
  },
  abstract: {
    content: "paragraph+", defining: true,
    marks: SUGGESTIONS,   // (Track Changes on a whole block inside it)
    parseDOM: [{ tag: "section.doc-abstract" }],
    toDOM: () => ["section", { class: "doc-abstract" }, 0],
  },

  // align: a paragraph's own alignment (left, center, right, justify), else null: the document's
  paragraph: {
    group: "block", content: "inline*", marks: "_",
    attrs: { align: { default: null } },
    parseDOM: [{ tag: "p", getAttrs: (dom) => ({ align: alignOf(dom) }) }],
    toDOM: (node) => ["p", alignAttrs(node), 0],
  },
  heading: {
    group: "block", content: "inline*", marks: "_", defining: true,
    attrs: { level: { default: 1 }, id: { default: "" }, unnumbered: { default: false }, align: { default: null } },   // (unnumbered: when headings are numbered)
    parseDOM: [1, 2, 3].map((level) => ({ tag: `h${level + 1}`, getAttrs: (dom) => ({ level, unnumbered: dom.hasAttribute("data-unnumbered"), align: alignOf(dom) }) })),
    toDOM: (node) => [`h${node.attrs.level + 1}`, { ...(node.attrs.unnumbered ? { "data-unnumbered": "" } : {}), ...alignAttrs(node) }, 0],
  },
  // A code box (Insert ▸ Code Box, or ``` and Enter): command-line text as typed, in a monospaced box,
  // its spaces and lines kept; no spelling, house style, italics or abbreviations in it. lang: what
  // it is (bash, R, python…), for the reader
  code_block: {
    group: "block", content: "text*", code: true, defining: true,
    marks: `${SUGGESTIONS} comment lineref leftout version`,
    attrs: { lang: { default: "" } },
    parseDOM: [{ tag: "pre", preserveWhitespace: "full", getAttrs: (dom) => ({ lang: dom.dataset.lang || "" }) }],
    toDOM: (node) => ["pre", { class: "code-box", "data-lang": node.attrs.lang || "", spellcheck: "false" }, ["code", 0]],
  },
  blockquote: {
    group: "block", content: "block+", defining: true,
    marks: BLOCK_MARKS,   // (Track Changes on a whole block inside it)
    parseDOM: [{ tag: "blockquote" }],
    toDOM: () => ["blockquote", 0],
  },
  bullet_list: {
    group: "block", content: "list_item+",
    marks: SUGGESTIONS,   // (Track Changes on a whole block inside it)
    parseDOM: [{ tag: "ul" }],
    toDOM: () => ["ul", 0],
  },
  ordered_list: {
    group: "block", content: "list_item+",
    marks: SUGGESTIONS,   // (Track Changes on a whole block inside it)
    attrs: { start: { default: 1 } },
    parseDOM: [{ tag: "ol", getAttrs: (dom) => ({ start: Number(dom.getAttribute("start")) || 1 }) }],
    toDOM: (node) => ["ol", node.attrs.start === 1 ? {} : { start: node.attrs.start }, 0],
  },
  list_item: {
    content: "paragraph block*", defining: true,
    marks: BLOCK_MARKS,   // (Track Changes on a whole block inside it)
    parseDOM: [{ tag: "li" }],
    toDOM: () => ["li", 0],
  },

  // A figure: a picture kept in the document (asset), shown at its true size, with a caption
  figure: {
    group: "block", content: "figcaption", draggable: true, isolating: true,
    attrs: {
      id: { default: "" },        // fig-xxxxxx, for cross-references
      asset: { default: "" },     // file name in the document's assets (sha256.ext)
      page: { default: 1 },       // page of a multi-page PDF
      width: { default: 0 },      // true size in millimetres
      height: { default: 0 },
      original: { default: "" },  // the file it came from, so a re-export can update it
      journalCopy: { default: "" }, // the journal's copy of its mosaic document it shows instead (that
                                    // copy's PDF: the journal's panel labels; journalfigs.py), or ""
      pageId: { default: "" },      // placed from a mosaic document: its page's id there, followed when pages move
      sourceSig: { default: "" },   // placed from a mosaic document: the document's sha256 when it was drawn, so
                                    // a later save of it is noticed and the figure drawn again (mosaicdocs.py)
      cropTop: { default: 0 },    // millimetres cut off each edge; width and height above
      cropBottom: { default: 0 }, // are the page's own
      cropLeft: { default: 0 },
      cropRight: { default: 0 },
      alt: { default: "" },          // alt text: what the figure shows, for screen readers (an accessible PDF)
      altAuto: { default: "" },      // the alt text taken from its file (mosaic's description: figalt.js), so
                                     // a new one can follow it; alt text you wrote yourself differs
      autocrop: { default: false },  // cropped to the drawing (top and bottom), again whenever the
                                     // file changes; off with a crop is a crop by hand
      pin: { default: false },       // Keep Here: printed exactly where it's placed. Otherwise it and its
                                     // legend go to the top or bottom of a page so the text fills the page
      place: { default: "" },        // the top or bottom of a page ("top", "bottom"; "": Automatic, or Here
      placeCol: { default: "" },     // with pin), in the "left" or "right" of two columns, on a page by its
      placePage: { default: null },  // number: right-click ▸ Position on Page (figureplace.js)
      panels: { default: "" },       // the panels its picture prints, as read from it ("a,b,c(i),c(ii)"),
                                     // so the legend can be checked against them; "" unknown (panels.js)
      part: { default: null },       // the part it's numbered in, its own setting: "main", "supp" or
                                     // "extended"; null: the section it's under says (numbering.js PARTS)
      label: { default: null },      // its legend's label set by hand: null the journal's ("Fig. 1 |"),
                                     // "" none, else this text in its place (legendlabels.js)
    },
    parseDOM: [{
      tag: "figure.prose-figure",
      getAttrs: (dom) => ({
        id: dom.dataset.id || "", asset: dom.dataset.asset || "", page: Number(dom.dataset.page) || 1,
        width: Number(dom.dataset.width) || 0, height: Number(dom.dataset.height) || 0,
        original: dom.dataset.original || "", journalCopy: dom.dataset.journalCopy || "", cropTop: Number(dom.dataset.cropTop) || 0,
        cropBottom: Number(dom.dataset.cropBottom) || 0, cropLeft: Number(dom.dataset.cropLeft) || 0,
        cropRight: Number(dom.dataset.cropRight) || 0, autocrop: dom.dataset.autocrop === "true", alt: dom.dataset.alt || "",
        altAuto: dom.dataset.altAuto || "", pin: dom.dataset.pin === "true", panels: dom.dataset.panels || "",
        pageId: dom.dataset.pageId || "", sourceSig: dom.dataset.sourceSig || "", part: dom.dataset.part || null,
        label: dom.dataset.label ?? null,
        place: dom.dataset.place || "", placeCol: dom.dataset.placeCol || "", placePage: Number(dom.dataset.placePage) || null,
      }),
    }],
    toDOM: (node) => ["figure", {
      class: "prose-figure", "data-id": node.attrs.id, "data-asset": node.attrs.asset,
      "data-page": node.attrs.page, "data-width": node.attrs.width, "data-height": node.attrs.height,
      "data-original": node.attrs.original, "data-journal-copy": node.attrs.journalCopy || "", "data-crop-top": node.attrs.cropTop,
      "data-crop-bottom": node.attrs.cropBottom, "data-crop-left": node.attrs.cropLeft,
      "data-crop-right": node.attrs.cropRight, "data-autocrop": String(node.attrs.autocrop), "data-alt": node.attrs.alt || "",
      "data-alt-auto": node.attrs.altAuto || "", ...(node.attrs.pin ? { "data-pin": "true" } : {}),
      ...(node.attrs.place ? { "data-place": node.attrs.place } : {}), ...(node.attrs.placeCol ? { "data-place-col": node.attrs.placeCol } : {}),
      ...(node.attrs.placePage ? { "data-place-page": node.attrs.placePage } : {}),
      ...(node.attrs.panels ? { "data-panels": node.attrs.panels } : {}),
      ...(node.attrs.pageId ? { "data-page-id": node.attrs.pageId } : {}), ...(node.attrs.sourceSig ? { "data-source-sig": node.attrs.sourceSig } : {}),
      ...(node.attrs.part ? { "data-part": node.attrs.part } : {}),
      ...(node.attrs.label !== null && node.attrs.label !== undefined ? { "data-label": node.attrs.label } : {}),
    }, 0],
  },

  // The Supplementary Information: figures, tables, notes and data files numbered on their own (S1,
  // S2…), named as the journal names them, and exported as a file of their own. Items in it carry ids
  // starting sfig-, stbl-, seq-, sdata- (supplement.js keeps them so as things move in and out).
  supplement: {
    content: "(block | data_file)+", defining: true, isolating: true,
    marks: BLOCK_MARKS,   // (Track Changes on a whole block inside it)
    parseDOM: [{ tag: "section.prose-supplement" }],
    toDOM: () => ["section", { class: "prose-supplement" }, 0],
  },
  // The Supplementary Information kept in a file of its own: where it is (file: relative to this
  // document's folder, else absolute), its document id, and what's in it (items: [{id, kind, number,
  // title}]) for cross-references and numbers, as it was when last read
  supplement_link: {
    atom: true, selectable: true,
    attrs: { file: { default: "" }, docId: { default: "" }, items: { default: [] } },
    parseDOM: [{ tag: "div.prose-supplement-link", getAttrs: (dom) => ({ file: dom.dataset.file || "", docId: dom.dataset.docId || "",
      items: JSON.parse(dom.dataset.items || "[]") }) }],
    toDOM: (node) => ["div", { class: "prose-supplement-link", "data-file": node.attrs.file, "data-doc-id": node.attrs.docId,
      "data-items": JSON.stringify(node.attrs.items || []) }],
  },
  // A supplementary data file (a spreadsheet, a table of variants, a zip of sequences) with its title
  // and legend: kept in the document's assets, linked to the file it came from
  data_file: {
    content: "figcaption", isolating: true, draggable: true,
    marks: SUGGESTIONS,
    attrs: { id: { default: "" }, asset: { default: "" }, name: { default: "" }, bytes: { default: 0 }, original: { default: "" } },
    parseDOM: [{ tag: "div.prose-data-file", getAttrs: (dom) => ({ id: dom.dataset.id || "", asset: dom.dataset.asset || "",
      name: dom.dataset.name || "", bytes: Number(dom.dataset.bytes) || 0, original: dom.dataset.original || "" }) }],
    toDOM: (node) => ["div", { class: "prose-data-file", "data-id": node.attrs.id, "data-asset": node.attrs.asset,
      "data-name": node.attrs.name, "data-bytes": node.attrs.bytes, "data-original": node.attrs.original }, 0],
  },
  figcaption: {
    content: "inline*", marks: "_",
    parseDOM: [{ tag: "figcaption" }],
    toDOM: () => ["figcaption", 0],
  },

  // A table with its caption (the table itself is prosemirror-tables' node, with merged cells) and its
  // notes; source: the file it's linked to ({path, sheet, stamp}: datalinks.js), or null
  table_figure: {
    group: "block", content: "table_caption table table_notes?", isolating: true,
    // (colspecs: pandoc's column widths, kept for round trips; pin: Keep Here, as a figure's; part: the
    // part it's numbered in, as a figure's)
    // label: its caption's label set by hand, as a figure's)
    attrs: { id: { default: "" }, colspecs: { default: null }, source: { default: null }, pin: { default: false }, part: { default: null }, label: { default: null } },
    parseDOM: [{ tag: "div.table-figure", getAttrs: (dom) => ({ id: dom.dataset.id || "", source: dom.dataset.source ? JSON.parse(dom.dataset.source) : null, pin: dom.dataset.pin === "true", part: dom.dataset.part || null, label: dom.dataset.label ?? null }) }],
    toDOM: (node) => ["div", { class: "table-figure", "data-id": node.attrs.id, ...(node.attrs.source ? { "data-source": JSON.stringify(node.attrs.source) } : {}), ...(node.attrs.pin ? { "data-pin": "true" } : {}), ...(node.attrs.part ? { "data-part": node.attrs.part } : {}), ...(node.attrs.label !== null && node.attrs.label !== undefined ? { "data-label": node.attrs.label } : {}) }, 0],
  },
  // A dissertation's chapter that is one of its author's papers (Insert ▸ Chapter from Paper,
  // chapters.js): the paper as it stands, read-only, made again whenever the paper is saved; Unlink
  // to edit it here. path, rel (from the thesis's folder), docId (the paper's), stamp (its file's
  // when last read), key (the suffix on its ids), parts ({note, abstract, appendix, statements}:
  // what of the paper it has), note (the words on where it was published)
  paper_chapter: {
    group: "block", content: "block+", isolating: true, defining: true,
    attrs: { path: { default: "" }, rel: { default: null }, docId: { default: null }, stamp: { default: null }, key: { default: "" },
      parts: { default: null }, note: { default: "" } },
    parseDOM: [{ tag: "section.paper-chapter", getAttrs: (dom) => { try { return JSON.parse(dom.dataset.link || "{}"); } catch { return {}; } } }],
    toDOM: (node) => ["section", { class: "paper-chapter", "data-link": JSON.stringify(node.attrs) }, 0],
  },
  // A table's notes, under it: each lettered (or marked *, †, ‡ as the journal marks them) by where
  // its marker first comes in the table
  table_notes: {
    content: "table_note+",
    parseDOM: [{ tag: "div.table-notes" }],
    toDOM: () => ["div", { class: "table-notes" }, 0],
  },
  table_note: {
    content: "inline*", marks: "_", defining: true,
    attrs: { id: { default: "" } },
    parseDOM: [{ tag: "p.table-note", getAttrs: (dom) => ({ id: dom.dataset.id || "" }) }],
    toDOM: (node) => ["p", { class: "table-note", "data-id": node.attrs.id }, 0],
  },
  table_caption: {
    content: "inline*", marks: "_",
    parseDOM: [{ tag: "div.table-caption" }],
    toDOM: () => ["div", { class: "table-caption" }, 0],
  },
  ...tableNodes({
    tableGroup: undefined,
    cellContent: "paragraph+",
    cellAttributes: {
      align: {
        default: null,
        getFromDOM: (dom) => dom.style.textAlign || null,
        setDOMAttr: (value, attrs) => { if (value) attrs.style = `${attrs.style || ""}text-align: ${value};`; },
      },
    },
  }),

  // A displayed equation; with an id (eq-xxxxxx) it is numbered
  math_display: {
    group: "block", atom: true, selectable: true,
    attrs: { tex: { default: "" }, id: { default: "" } },
    parseDOM: [{ tag: "div.math-display", getAttrs: (dom) => ({ tex: dom.dataset.tex || "", id: dom.dataset.id || "" }) }],
    toDOM: (node) => ["div", { class: "math-display", "data-tex": node.attrs.tex, "data-id": node.attrs.id }],
  },
  // Table of Contents, List of Figures, List of Tables: kept up to date in the editor, written as
  // the real thing in each export (Typst's outline, \tableofcontents, Word's TOC field)
  toc: {
    group: "block", atom: true, selectable: true, draggable: true,
    attrs: { kind: { default: "contents" } },   // contents, figures or tables
    parseDOM: [{ tag: "div.prose-toc", getAttrs: (dom) => ({ kind: dom.dataset.kind || "contents" }) }],
    toDOM: (node) => ["div", { class: "prose-toc", "data-kind": node.attrs.kind }],
  },
  // The authors under the title, made from Document Info (a template that prints them in the text:
  // authorblock.js); read-only, drawn by its node view
  author_block: {
    group: "block", atom: true, selectable: true, draggable: false,
    parseDOM: [{ tag: "div.prose-author-block" }],
    toDOM: () => ["div", { class: "prose-author-block" }],
  },
  // The CRediT statement in the Author contributions section, made from the authors' ticked roles
  // (credit.js); read-only text, drawn by its node view as the grid of tick boxes
  credit_block: {
    group: "block", atom: true, selectable: true, draggable: false,
    parseDOM: [{ tag: "div.prose-credit-block" }],
    toDOM: () => ["div", { class: "prose-credit-block" }],
  },
  page_break: {
    group: "block", atom: true, selectable: true,
    parseDOM: [{ tag: "div.page-break" }],
    toDOM: () => ["div", { class: "page-break" }],
  },
  landscape: {
    group: "block", content: "block+", defining: true, marks: BLOCK_MARKS,
    parseDOM: [{ tag: "section.landscape" }],
    toDOM: () => ["section", { class: "landscape" }, 0],
  },

  text: { group: "inline" },
  hard_break: {
    group: "inline", inline: true, selectable: false,
    parseDOM: [{ tag: "br" }],
    toDOM: () => ["br"],
  },
  math_inline: {
    group: "inline", inline: true, atom: true,
    attrs: { tex: { default: "" } },
    parseDOM: [{ tag: "span.math-inline", getAttrs: (dom) => ({ tex: dom.dataset.tex || "" }) }],
    toDOM: (node) => ["span", { class: "math-inline", "data-tex": node.attrs.tex }],
  },
  // A citation of one or more references (citation keys in the document's reference list). form: how
  // it reads, "normal" (the usual bracket), "intext" (author in the sentence), "year", "author";
  // prefix, suffix: its text before and after ("see", "Fig. 3"): citeforms.js
  citation: {
    group: "inline", inline: true, atom: true,
    // (each: a paper's own text before and after, besides prefix on the first and suffix on the last: citeforms.js)
    attrs: { keys: { default: [] }, form: { default: "normal" }, prefix: { default: "" }, suffix: { default: "" }, each: { default: null } },
    parseDOM: [{ tag: "span.citation", getAttrs: (dom) => ({ keys: JSON.parse(dom.dataset.keys || "[]"), form: dom.dataset.form || "normal",
      prefix: dom.dataset.prefix || "", suffix: dom.dataset.suffix || "", ...(dom.dataset.each ? { each: citeEach(dom.dataset.each) } : {}) }) }],
    toDOM: (node) => ["span", { class: "citation", "data-keys": JSON.stringify(node.attrs.keys),
      ...(node.attrs.form !== "normal" ? { "data-form": node.attrs.form } : {}),
      ...(node.attrs.prefix ? { "data-prefix": node.attrs.prefix } : {}), ...(node.attrs.suffix ? { "data-suffix": node.attrs.suffix } : {}),
      ...(node.attrs.each ? { "data-each": JSON.stringify(node.attrs.each) } : {}) }],
  },
  // A cross-reference to a figure, table, equation, supplementary item or heading ("Fig. 2",
  // "Supplementary Table 3", "Section 2.3"), numbered as the document changes. form: "label" (Fig. 2),
  // "plural" (Figs. 2, the first of several), "number" (3, a later one, as in "Figs. 2 and 3"), and
  // for a heading "text" (its words) or "page" (the page it's on). A figure's panel letters belong to
  // it ("Fig. 2b" is one link): panels, the letters as printed after it ("b,c"; "#" where the number
  // is written again, Cell's "B–#D"), panelBold: the letters in bold where the reference isn't (a
  // template that prints references bold). Saved as text after it, as before (figrefs.js section 6)
  xref: {
    group: "inline", inline: true, atom: true,
    attrs: { target: { default: "" }, form: { default: "label" }, panels: { default: "" }, panelBold: { default: false } },
    parseDOM: [{ tag: "span.xref", getAttrs: (dom) => ({ target: dom.dataset.target || "", form: dom.dataset.form || "label",
      panels: dom.dataset.panels || "", panelBold: dom.dataset.panelBold === "true" }) }],
    toDOM: (node) => ["span", { class: "xref", "data-target": node.attrs.target, "data-form": node.attrs.form,
      ...(node.attrs.panels ? { "data-panels": node.attrs.panels, "data-panel-bold": String(!!node.attrs.panelBold) } : {}) }],
  },
  // A panel's label in a figure legend ("a,", "(B)", "a(ii)"): which panel (letters: "a", or "a-c",
  // "a,b" for several; sub: a sub-panel's numeral as the figure prints it, "(ii)", "2", "′"), printed
  // in the journal's way and restyled when the journal changes (panels.js)
  // Set by hand (legendlabels.js): text, printed in its place instead of the journal's ("(i)");
  // off, removed (not printed; shown faintly here, to bring back)
  panel_label: {
    group: "inline", inline: true, atom: true,
    attrs: { letters: { default: "a" }, sub: { default: "" }, text: { default: null }, off: { default: false } },
    leafText: (node) => (node.attrs.off ? "" : node.attrs.text ?? `${node.attrs.letters}${node.attrs.sub || ""}`),
    parseDOM: [{ tag: "span.panel-label", getAttrs: (dom) => ({ letters: dom.dataset.letters || "a", sub: dom.dataset.sub || "", text: dom.dataset.text ?? null, off: dom.dataset.off === "true" }) }],
    toDOM: (node) => ["span", { class: "panel-label", "data-letters": node.attrs.letters, "data-sub": node.attrs.sub || "",
      ...(node.attrs.text !== null && node.attrs.text !== undefined ? { "data-text": node.attrs.text } : {}), ...(node.attrs.off ? { "data-off": "true" } : {}) },
      node.attrs.off ? "" : node.attrs.text ?? `${node.attrs.letters}${node.attrs.sub || ""}`],
  },
  // A legend's prompt, as Word's "Click or tap here to enter text": grey words saying what to write
  // (kind "title", or "panel" for the panel in panel: "a", "c(ii)"); typing replaces it, and it never
  // prints (panels.js)
  legend_prompt: {
    group: "inline", inline: true, atom: true,
    attrs: { kind: { default: "panel" }, panel: { default: "" } },
    leafText: () => "",
    parseDOM: [{ tag: "span.legend-prompt", getAttrs: (dom) => ({ kind: dom.dataset.kind || "panel", panel: dom.dataset.panel || "" }) }],
    toDOM: (node) => ["span", { class: "legend-prompt", "data-kind": node.attrs.kind, "data-panel": node.attrs.panel || "" }],
  },
  // A table note's marker in a cell (its letter or symbol worked out as the table stands)
  tnote_ref: {
    group: "inline", inline: true, atom: true,
    attrs: { note: { default: "" } },
    parseDOM: [{ tag: "sup.tnote-ref", getAttrs: (dom) => ({ note: dom.dataset.note || "" }) }],
    toDOM: (node) => ["sup", { class: "tnote-ref", "data-note": node.attrs.note }],
  },
  // A number from a values file R writes (datalinks.js): its file, its name there, and its value as
  // last read
  value: {
    group: "inline", inline: true, atom: true,
    attrs: { source: { default: "" }, name: { default: "" }, text: { default: "" } },
    leafText: (node) => node.attrs.text,   // (its number counts as text: word counts, Find, checks)
    parseDOM: [{ tag: "span.linked-value", getAttrs: (dom) => ({ source: dom.dataset.source || "", name: dom.dataset.name || "", text: dom.textContent || "" }) }],
    toDOM: (node) => ["span", { class: "linked-value", "data-source": node.attrs.source, "data-name": node.attrs.name }, node.attrs.text || "?"],
  },
  // A defined term's use (Insert ▸ Defined Term, \name typed): its definition's text, following it (terms.js)
  term: TERM_NODE,
  // In a Response to Reviewers: where a passage of its manuscript is, by its line numbers ("lines
  // 212–230"), kept up to date (anchor: the passage's lineref mark there; lines: as last worked out)
  linecite: {
    group: "inline", inline: true, atom: true,
    attrs: { anchor: { default: "" }, lines: { default: "" } },
    parseDOM: [{ tag: "span.linecite", getAttrs: (dom) => ({ anchor: dom.dataset.anchor || "", lines: dom.dataset.lines || "" }) }],
    toDOM: (node) => ["span", { class: "linecite", "data-anchor": node.attrs.anchor, "data-lines": node.attrs.lines }, node.attrs.lines || "lines ?"],
  },
  footnote: {
    group: "inline", inline: true, atom: true,
    content: "(text | hard_break | math_inline | citation)*", marks: "_",
    parseDOM: [{ tag: "span.footnote" }],
    toDOM: () => ["span", { class: "footnote" }, 0],
  },
};

// 2. Marks (their order is how they nest: earlier wraps later)
// (a version mark's names, from pasted HTML: prose's own)
function versionNames(dom) {
  try { const v = JSON.parse(dom.dataset.versions); return Array.isArray(v) && v.length && v.every((x) => typeof x === "string") ? { names: v } : false; } catch { return false; }
}
const baseMarks = {
  // Leave Out (Format ▸ Leave Out, ⌘/: leaveout.js): text kept in the document, shown grey, that no
  // export, page or count has. On a whole block (a figure, table or equation: the mark on the block
  // itself) the block is wrapped in a div
  leftout: {
    parseDOM: [{ tag: "span.leftout" }, { tag: "div.leftout-block" }],
    toDOM: (mark, inline) => (inline ? ["span", { class: "leftout" }, 0] : ["div", { class: "leftout-block" }, 0]),
  },
  // Versions (View ▸ Version, Format ▸ Version: versions.js, versionmarks.js): text, or a whole figure,
  // table or equation, in only some of the document's versions ("Paper", "Thesis"), by name; text
  // without it is in every version
  version: {
    attrs: { names: { default: [] } },
    parseDOM: [{ tag: "span[data-versions]", getAttrs: versionNames }, { tag: "div[data-versions]", getAttrs: versionNames }],
    toDOM: (mark, inline) => [inline ? "span" : "div", { class: inline ? "in-version" : "in-version-block", "data-versions": JSON.stringify(mark.attrs.names) }, 0],
  },
  link: {
    attrs: { href: {}, title: { default: null } }, inclusive: false,
    parseDOM: [{ tag: "a[href]", getAttrs: (dom) => ({ href: dom.getAttribute("href"), title: dom.getAttribute("title") }) }],
    toDOM: (mark) => ["a", { href: mark.attrs.href, title: mark.attrs.title, rel: "noopener" }, 0],
  },
  // (was: the words a comment was on before they were typed over, anchors.js; saved in review.json)
  comment: {
    attrs: { id: {}, was: { default: null } }, excludes: "", inclusive: false,
    parseDOM: [{ tag: "span.comment", getAttrs: (dom) => ({ id: dom.dataset.commentId, was: dom.dataset.was || null }) }],
    toDOM: (mark) => ["span", { class: "comment", "data-comment-id": mark.attrs.id, ...(mark.attrs.was ? { "data-was": mark.attrs.was } : {}) }, 0],
  },
  // A passage its Response to Reviewers refers to by line numbers: invisible, kept as the text moves
  lineref: {
    attrs: { id: {} }, excludes: "", inclusive: false,
    parseDOM: [{ tag: "span.lineref", getAttrs: (dom) => ({ id: dom.dataset.lineref }) }],
    toDOM: (mark) => ["span", { class: "lineref", "data-lineref": mark.attrs.id }, 0],
  },
  // A reference (a figure's, table's, equation's…) whose link was removed (right-click ▸ Remove Link: refedit.js): ordinary text,
  // which typing, opening and switching journals never link again (figrefs.js blockText)
  plainref: {
    inclusive: false,
    parseDOM: [{ tag: "span.plain-ref" }],
    toDOM: () => ["span", { class: "plain-ref" }, 0],
  },
  // An index entry (Insert ▸ Index Entry: indexentries.js): the words it's for, listed in the index
  // under term (and sub, a sub-entry under it, or ""); several can be on the same words
  indexentry: {
    attrs: { term: {}, sub: { default: "" } }, excludes: "", inclusive: false,
    parseDOM: [{ tag: "span.index-entry", getAttrs: (dom) => ({ term: dom.dataset.term || dom.textContent || "", sub: dom.dataset.sub || "" }) }],
    toDOM: (mark) => ["span", { class: "index-entry", "data-term": mark.attrs.term, ...(mark.attrs.sub ? { "data-sub": mark.attrs.sub } : {}),
      title: `Index: ${mark.attrs.term}${mark.attrs.sub ? ` › ${mark.attrs.sub}` : ""}` }, 0],
  },
  font: {
    attrs: { family: {} },
    parseDOM: [{ tag: "span[data-font]", getAttrs: (dom) => ({ family: dom.dataset.font }) }],
    toDOM: (mark) => ["span", { "data-font": mark.attrs.family, style: `font-family: ${fontStack(mark.attrs.family)}` }, 0],
  },
  size: {
    attrs: { pt: {} },
    parseDOM: [{ tag: "span[data-pt]", getAttrs: (dom) => ({ pt: Number(dom.dataset.pt) }) }],
    toDOM: (mark) => ["span", { "data-pt": mark.attrs.pt, style: `font-size: ${mark.attrs.pt}pt` }, 0],
  },
  // Text highlight (one of Word's highlight colours, by name) and font colour (RRGGBB): colors.js;
  // pasted ones arrive as these elements (paste.js)
  highlight: {
    attrs: { color: { default: "yellow" } },
    parseDOM: [{ tag: "mark[data-hl]", getAttrs: (dom) => ({ color: HIGHLIGHT_HEX[dom.dataset.hl] ? dom.dataset.hl : "yellow" }) },
      { tag: "mark", getAttrs: () => ({ color: "yellow" }) }],
    toDOM: (mark) => ["mark", { class: "hl", "data-hl": mark.attrs.color, style: `background-color: #${HIGHLIGHT_HEX[mark.attrs.color] || "FFFF00"}` }, 0],
  },
  color: {
    attrs: { color: {} },
    parseDOM: [{ tag: "span[data-fc]", getAttrs: (dom) => (hexOf(dom.dataset.fc) ? { color: hexOf(dom.dataset.fc) } : false) }],
    // (noted: the dark page shows it in a shade that reads there, darkink.js)
    toDOM: (mark) => { noteColour(mark.attrs.color); return ["span", { class: "fc", "data-fc": mark.attrs.color, style: `color: #${mark.attrs.color}` }, 0]; },
  },
  strong: {
    parseDOM: [{ tag: "strong" }, { tag: "b", getAttrs: (dom) => dom.style.fontWeight !== "normal" && null },
      { style: "font-weight", getAttrs: (value) => /^(bold(er)?|[5-9]\d{2,})$/.test(value) && null }],
    toDOM: () => ["strong", 0],
  },
  em: {
    parseDOM: [{ tag: "i" }, { tag: "em" }, { style: "font-style=italic" }],
    toDOM: () => ["em", 0],
  },
  underline: {
    parseDOM: [{ tag: "u" }, { style: "text-decoration=underline" }],
    toDOM: () => ["u", 0],
  },
  strikeout: {
    parseDOM: [{ tag: "s" }, { tag: "strike" }, { style: "text-decoration=line-through" }],
    toDOM: () => ["s", 0],
  },
  smallcaps: {
    parseDOM: [{ style: "font-variant=small-caps" }],
    toDOM: () => ["span", { style: "font-variant: small-caps" }, 0],
  },
  // All Caps (⇧⌘A): shown in capitals, the text as typed (Word's w:caps)
  caps: {
    parseDOM: [{ tag: "span[data-caps]" }],
    toDOM: () => ["span", { "data-caps": "true", style: "text-transform: uppercase" }, 0],
  },
  superscript: {
    excludes: "subscript",
    parseDOM: [{ tag: "sup" }, { style: "vertical-align=super" }],
    toDOM: () => ["sup", 0],
  },
  subscript: {
    excludes: "superscript",
    parseDOM: [{ tag: "sub" }, { style: "vertical-align=sub" }],
    toDOM: () => ["sub", 0],
  },
  // Inline code (`text` typed in backticks, mdtyping.js): code, so typing rules and smart quotes
  // keep out of it, and no spelling underlines
  code: {
    excludes: "_", code: true,
    parseDOM: [{ tag: "code" }],
    toDOM: () => ["code", { spellcheck: "false" }, 0],
  },
};

// 3. Track Changes marks, with who made each change and when
const withSuggestions = addSuggestionMarks(baseMarks);
for (const name of ["insertion", "deletion"]) {
  const spec = withSuggestions[name];
  const tag = name === "insertion" ? "ins" : "del";
  withSuggestions[name] = {
    ...spec,
    excludes: name,   // (someone's new words crossed out by someone else are both: trackrecord.js)
    attrs: { ...spec.attrs, author: { default: null }, date: { default: null } },
    toDOM: (mark, inline) => [tag, {
      "data-id": JSON.stringify(mark.attrs.id),
      "data-author": mark.attrs.author || "",
      "data-date": mark.attrs.date || "",
      "data-inline": String(inline),
      title: `${mark.attrs.author || "Someone"}${mark.attrs.date ? ", " + new Date(mark.attrs.date).toLocaleString() : ""}`,
      ...(!inline && { style: "display: block" }),
    }, 0],
    parseDOM: [{
      tag,
      getAttrs: (dom) => (dom.dataset.id
        ? { id: JSON.parse(dom.dataset.id), author: dom.dataset.author || null, date: dom.dataset.date || null }
        : false),
    }],
  };
}

// (a block's change of kind keeps who and when too, and stays with the block when that's crossed out)
withSuggestions.modification = { ...withSuggestions.modification, excludes: "",
  attrs: { ...withSuggestions.modification.attrs, author: { default: null }, date: { default: null } } };

// Suggestion marks first, so they wrap the text they change; then the rest in order
// (Leave Out outermost: a left-out stretch is one span, whatever is inside it)
const ordered = {};
for (const name of ["leftout", "link", "insertion", "deletion", "modification"]) ordered[name] = withSuggestions[name];
for (const [name, spec] of Object.entries(withSuggestions)) if (!(name in ordered)) ordered[name] = spec;
// (inline code takes no other mark, but can be left out, be in some versions only, have a comment on it, or be
// a tracked change)
const WITH_CODE = new Set(["leftout", "version", "comment", ...SUGGESTIONS.split(" ")]);
ordered.code = { ...ordered.code, excludes: Object.keys(ordered).filter((n) => !WITH_CODE.has(n)).join(" ") };

export const schema = new Schema({ nodes, marks: ordered });

// Short random ids for figures, tables and equations ("fig-k3x9ta")
export function newId(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}
