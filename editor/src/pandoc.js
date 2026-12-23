// The editor's document <-> pandoc's document (its JSON form).
//
// pandoc turns that JSON into Typst (the pages on screen), LaTeX (journals), Word and the
// Markdown a .prose file keeps, so this is the one place where prose's document meets theirs.
//
// Conventions shared with pandoc's own Word reader and writer:
//   comments         Span.comment-start / Span.comment-end markers around the commented text
//   line references  Span.lineref-start / Span.lineref-end (lr-id) round a passage a response
//                    refers to; Span.linecite (anchor, lines) for the reference itself
//   tracked changes  Span.insertion / Span.deletion with author and date attributes; a whole block
//                    inserted or deleted: Div.insertion / Div.deletion around it
//   cross-references citations whose keys start fig-, tbl-, eq- (the main text's), sfig-, stbl-,
//                    seq-, sdata-, snote- (the Supplementary Information's) or sec- (a heading);
//                    a heading's text or page: Span.xref-text / Span.xref-page round it
//   numbered maths   Para [Span #eq-x [Math DisplayMath]]
//   page breaks      Div.pagebreak     landscape pages  Div.landscape
//   contents lists   Div.toc (kind=contents|figures|tables|abbreviations|index)
//   index entries    Span.indexentry (term, sub) round the words an entry is for (indexentries.js)
//   alignment        Div.prose-align (align=left|center|right|justify) around a paragraph or heading
//   chapters         Div.paper-chapter (link: its file and parts, as JSON) round a chapter from a paper
//   left out         Span.leftout round text left out (Format ▸ Leave Out: leaveout.js), Div.leftout round a
//                    whole block; saved only: the pages and exports (opts.leaveOut) leave them out
//   versions         Span.version (versions: a JSON list of names) round text in some versions only
//                    (versions.js), Div.version round a whole block; saved only: the pages and exports
//                    are made from the version shown, with none (versionmarks.js resolveVersion)
//   code boxes       CodeBlock (lang as its class); one with tracked changes in it, Div.code-box
//   tables           Div #tbl-x (source: the file it's linked to, as JSON) [Table, Div.table-notes
//                    [Div.table-note #tn-x [Para [Span.tnote-label [Superscript], …]]]]; a note's
//                    marker Span.tnote-ref (note) [Superscript label]; a number from R's values file
//                    Span.linked-value (source, name) [its text]
//   defined terms    Span.prose-term (name) [its text, formatted]: a use of a defined term (terms.js);
//                    the pages and exports print its text
//   panel labels     in a legend, the label's text as the journal writes it (saved: read back by
//                    legends.js); an export puts it in Span.prose-panel-label (panel, sub); a legend's
//                    prompt is Span.prose-prompt (kind, panel), saved only (panels.js)

import { HIGHLIGHT_HEX, hexOf } from "./colors.js";
import { plainAbstract } from "./frontmatter.js";
import { typedAuthors } from "./switching.js";
import { blockPandoc, coauthorPandoc } from "./authorblock.js";
import { creditPandoc, wordingOf, creditParagraphs, DEFAULT_WORDING } from "./credit.js";
import { Mark } from "prosemirror-model";
import { TableMap } from "prosemirror-tables";
import { legendTitleEnd, panelStarts } from "./legends.js";
import { labelPieces, promptText } from "./panels.js";
import { schema, newId } from "./schema.js";
import { noteLabels, sortedNotes, noteStyle } from "./tablenotes.js";
import { computeNumbers, referencedNumbers, referencedGone } from "./numbering.js";
import { portableTex } from "./mathtex.js";
import { writtenOut } from "./figrefs.js";
import { leftOut, allLeftOut, cutsOf, keptPieces, goneNode, markLeftOut } from "./leaveout.js";
import { citeToPandoc, citeFromPandoc } from "./citeforms.js";
import { runsFromNodes } from "./terms.js";
import { markVersion, readNames, resolveVersion } from "./versionmarks.js";
import { indexWrappers } from "./indexentries.js";
import { Transform } from "prosemirror-transform";
import { commentSpans, locate } from "./anchors.js";
import { sorted } from "./commentsteps.js";   // (comments on the same words, in one order)

export const API_VERSION = [1, 23, 1];
const XREF = /^(fig|tbl|eq|sfig|stbl|seq|sdata|snote|sec)-/;
const attr = (id = "", classes = [], kv = []) => [id, classes, kv];
const Str = (s) => ({ t: "Str", c: s });

// ---------------------------------------------------------------------------------------------
// 1. Editor -> pandoc

// Text as pandoc words and spaces (non-breaking spaces stay inside words)
export function textToInlines(text) {
  const out = [];
  for (const part of text.split(/([ \t\n\r]+)/)) {
    if (!part) continue;
    out.push(/^[ \t\n\r]+$/.test(part) ? { t: "Space" } : Str(part));
  }
  return out;
}

const WRAPPERS = ["leftout", "version", "indexentry", "plainref", "link", "insertion", "deletion", "font", "size", "highlight", "color", "strong", "em", "underline", "strikeout", "smallcaps", "caps", "superscript", "subscript"];
const PANDOC_NAME = {
  strong: "Strong", em: "Emph", underline: "Underline", strikeout: "Strikeout",
  smallcaps: "SmallCaps", superscript: "Superscript", subscript: "Subscript",
};

// The wrappers a run of text sits in, outermost first, each with a key for comparing runs
function chainFor(marks) {
  const chain = [];
  for (const name of WRAPPERS) {
    const m = marks.find((x) => x.type.name === name);
    if (!m) continue;
    if (name === "link") {
      chain.push({ key: `link:${m.attrs.href}|${m.attrs.title || ""}`,
        make: (c) => ({ t: "Link", c: [attr(), c, [m.attrs.href, m.attrs.title || ""]] }) });
    } else if (name === "leftout") {
      chain.push({ key: "leftout", make: (c) => ({ t: "Span", c: [attr("", ["leftout"], []), c] }) });
    } else if (name === "plainref") {
      chain.push({ key: "plainref", make: (c) => ({ t: "Span", c: [attr("", ["plain-ref"], []), c] }) });
    } else if (name === "version") {
      const names = JSON.stringify(m.attrs.names);
      chain.push({ key: `version:${names}`, make: (c) => ({ t: "Span", c: [attr("", ["version"], [["versions", names]]), c] }) });
    } else if (name === "indexentry") {
      chain.push(...indexWrappers(marks));   // (Insert ▸ Index Entry: Span.indexentry, indexentries.js)
    } else if (name === "insertion" || name === "deletion") {
      const kv = [];
      if (m.attrs.author) kv.push(["author", m.attrs.author]);
      if (m.attrs.date) kv.push(["date", m.attrs.date]);
      kv.push(["sid", String(m.attrs.id)]);
      chain.push({ key: `${name}:${m.attrs.id}:${m.attrs.author}:${m.attrs.date}`,
        make: (c) => ({ t: "Span", c: [attr("", [name], kv), c] }) });
    } else if (name === "font") {
      chain.push({ key: `font:${m.attrs.family}`, make: (c) => ({ t: "Span", c: [attr("", [], [["font", m.attrs.family]]), c] }) });
    } else if (name === "size") {
      chain.push({ key: `size:${m.attrs.pt}`, make: (c) => ({ t: "Span", c: [attr("", [], [["size", String(m.attrs.pt)]]), c] }) });
    } else if (name === "highlight" || name === "color") {
      chain.push({ key: `${name}:${m.attrs.color}`, make: (c) => ({ t: "Span", c: [attr("", [], [[name, m.attrs.color]]), c] }) });
    } else if (name === "caps") {
      chain.push({ key: "caps", make: (c) => ({ t: "Span", c: [attr("", [], [["caps", "true"]]), c] }) });
    } else {
      chain.push({ key: name, make: (c) => ({ t: PANDOC_NAME[name], c }) });
    }
  }
  return chain;
}

// Runs of pandoc inlines, each with its wrappers, folded into the fewest nested wrappers
function buildInlines(leaves) {
  const root = { children: [] };
  let stack = [{ key: null, node: root }];
  for (const leaf of leaves) {
    let i = 0;
    while (i < leaf.chain.length && i + 1 < stack.length && stack[i + 1].key === leaf.chain[i].key) i++;
    stack = stack.slice(0, i + 1);
    for (let j = i; j < leaf.chain.length; j++) {
      const w = { key: leaf.chain[j].key, make: leaf.chain[j].make, children: [] };
      stack[stack.length - 1].node.children.push(w);
      stack.push({ key: w.key, node: w });
    }
    for (const item of leaf.items) stack[stack.length - 1].node.children.push({ leaf: item });
  }
  const realize = (n) => n.children.map((ch) => (ch.leaf ? ch.leaf : ch.make(realize(ch))));
  return realize(root);
}

function citationObject(id, mode = "NormalCitation") {
  return { citationId: id, citationPrefix: [], citationSuffix: [], citationMode: { t: mode },
    citationNoteNum: 0, citationHash: 0 };
}

// A comment's start or end marker; for Word, the start carries the comment's text and author. With
// its whole thread (opts.commentThread: Word, Google Docs), a marker for each message, numbered for
// Word ("id"), each reply saying which it answers ("reply-to") and a resolved thread's saying so: the
// Word file then has each reply as a comment of its own on the same words, tied to the first
// (exporting.word_comment_threads), as Word keeps them
function commentMarker(kind, id, ctx) {
  const kv = [["comment-id", String(id)]];
  let content = [];
  const thread = ctx.commentThread ? ctx.commentThread(id) : null;
  if (thread && thread.messages.length) {
    ctx.wordIds = ctx.wordIds || new Map();
    if (!ctx.wordIds.has(String(id))) {
      ctx.wordNext = ctx.wordNext || 0;
      ctx.wordIds.set(String(id), ctx.wordNext);
      ctx.wordNext += thread.messages.length;
    }
    const base = ctx.wordIds.get(String(id));
    const spans = thread.messages.map((m, k) => {
      const mkv = [["comment-id", String(id)], ["id", String(base + k)]];
      if (kind === "start") {
        if (m.author) mkv.push(["author", m.author]);
        if (m.date) mkv.push(["date", m.date]);
        if (k) mkv.push(["reply-to", String(base)]);
        if (thread.resolved) mkv.push(["resolved", "true"]);
      }
      return { t: "Span", c: [attr("", [`comment-${kind}`], mkv), kind === "start" ? textToInlines(m.text || "") : []] };
    });
    return kind === "start" ? spans : spans.reverse();
  }
  if (kind === "start" && ctx.commentText) {
    const c = ctx.commentText(id);
    if (c) {
      if (c.author) kv.push(["author", c.author]);
      if (c.date) kv.push(["date", c.date]);
      content = textToInlines(c.text || "");
    }
  }
  return { t: "Span", c: [attr("", [`comment-${kind}`], kv), content] };
}

// The inline content of a text block (paragraph, heading, caption...) as pandoc inlines
// titleEnd: a legend's title ends there (legends.js): the inlines before it in a
// Span.prose-legend-title, which the filter prints in the journal's way (style_legend)
// panels: where each panel's description starts (legends.js), an empty Span.prose-panel there, which
// the filter turns into a line break where the journal starts each panel on a line of its own
function inlinesOf(node, ctx, titleEnd = 0, panels = null) {
  const leaves = [];
  let titleLeaves = null;
  const closeTitle = () => { if (titleEnd > 0 && !titleLeaves) { titleLeaves = leaves.splice(0); } };
  // (abbreviations spelled out where they're first used: abbrev.js, by the block they're in)
  const spelled = ctx.abbrevAt ? ctx.abbrevAt.get(node) : null;
  let textAt = -1;
  const visit = (child, offset) => {
    if (titleEnd > 0 && offset >= titleEnd) closeTitle();
    textAt = -1;
    const chain = chainFor(child.marks);
    // Comments start and end where their marks do (they may run across paragraphs)
    if (ctx.open) {
      const here = new Set(child.marks.filter((m) => m.type.name === "comment").map((m) => String(m.attrs.id)));
      for (const id of [...ctx.open]) {
        if (!here.has(id)) { leaves.push({ chain, items: [].concat(commentMarker("end", id, ctx)) }); ctx.open.delete(id); }
      }
      for (const id of here) {
        if (!ctx.open.has(id)) { leaves.push({ chain, items: [].concat(commentMarker("start", id, ctx)) }); ctx.open.add(id); }
      }
    }
    // Passages a response refers to by line numbers, the same way
    if (ctx.openLr) {
      const here = new Set(child.marks.filter((m) => m.type.name === "lineref").map((m) => String(m.attrs.id)));
      for (const id of [...ctx.openLr]) if (!here.has(id)) { leaves.push({ chain, items: [lrMarker("end", id)] }); ctx.openLr.delete(id); }
      for (const id of here) if (!ctx.openLr.has(id)) { leaves.push({ chain, items: [lrMarker("start", id)] }); ctx.openLr.add(id); }
    }
    let items;
    switch (child.type.name) {
      case "linecite":
        items = [{ t: "Span", c: [attr("", ["linecite"], [["anchor", child.attrs.anchor || ""], ["lines", child.attrs.lines || ""]]), textToInlines(child.attrs.lines || "lines ?")] }];
        break;
      case "tnote_ref":
        items = [{ t: "Span", c: [attr("", ["tnote-ref"], [["note", child.attrs.note || ""]]), [noteLabelInline((ctx.tnotes && ctx.tnotes.label(child.attrs.note)) || "?", ctx)]] }];
        break;
      case "value":
        items = [{ t: "Span", c: [attr("", ["linked-value"], [["source", child.attrs.source || ""], ["name", child.attrs.name || ""]]), textToInlines(child.attrs.text || "?")] }];
        break;
      case "term":
        // (a defined term: its text, formatted as defined, terms.js)
        items = [{ t: "Span", c: [attr("", ["prose-term"], [["name", child.attrs.name || ""]]),
          buildInlines((child.attrs.runs || []).map((r) => ({ chain: chainFor((r.marks || []).filter((n) => schema.marks[n]).map((n) => schema.marks[n].create())), items: textToInlines(r.text || "") })))] }];
        break;
      case "text": {
        textAt = leaves.length;
        let text = child.text;
        if (spelled) {
          for (const e of [...spelled].reverse()) {
            if (e.off >= offset && e.off + e.len <= offset + text.length) text = text.slice(0, e.off - offset) + e.text + text.slice(e.off - offset + e.len);
          }
        }
        // (a legend's title ending inside this text: the title's part, then the rest)
        const cut = titleEnd > offset && titleEnd < offset + child.text.length && !ctx.inCode && !spelled
          && !child.marks.some((m) => m.type.name === "code") ? titleEnd - offset : 0;
        if (cut) {
          leaves.push({ chain, items: textToInlines(text.slice(0, cut)) });
          closeTitle();
          text = text.slice(cut);
        }
        const at = panels && !ctx.inCode && !spelled && !child.marks.some((m) => m.type.name === "code")
          ? panels.filter((p) => p >= offset + cut && p < offset + cut + text.length).map((p) => p - offset - cut) : [];
        if (at.length) {
          let prev = 0;
          for (const c of at) {
            if (c > prev) leaves.push({ chain, items: textToInlines(text.slice(prev, c)) });
            leaves.push({ chain: [], items: [{ t: "Span", c: [attr("", ["prose-panel"]), []] }] });
            prev = c;
          }
          text = text.slice(prev);
        }
        items = ctx.inCode
          // (a code box's text exactly: each line as code, its spaces kept, a line break between)
          ? child.text.split("\n").flatMap((seg, i) => [...(i ? [{ t: "LineBreak" }] : []), ...(seg ? [{ t: "Code", c: [attr(), seg] }] : [])])
          : child.marks.some((m) => m.type.name === "code")
            ? [{ t: "Code", c: [attr(), child.text] }]
            : textToInlines(text);
        break;
      }
      case "hard_break":
        items = [{ t: "LineBreak" }];
        break;
      case "math_inline":
        items = [{ t: "Math", c: [{ t: "InlineMath" }, portableTex(child.attrs.tex)] }];
        break;
      case "citation":
        // (its form, text before and after: citeforms.js)
        items = [citeToPandoc(child.attrs, textToInlines)];
        break;
      case "xref": {
        // (its form: the number alone is pandoc's suppressed author, -@fig-x; the first of several,
        // "Figs. 2", a Span.xref-plural round it. Its panel letters written out after it, as text,
        // as before they belonged to it: figrefs.js section 6)
        const cite = (x) => {
          const form = x.attrs.form || "label", number = form === "number";
          const c = { t: "Cite", c: [[citationObject(x.attrs.target, number ? "SuppressAuthor" : "AuthorInText")], [Str((number ? "-@" : "@") + x.attrs.target)]] };
          return [form === "plural" || form === "text" || form === "page" ? { t: "Span", c: [["", [`xref-${form}`], []], [c]] } : c];
        };
        const parts = writtenOut(child);
        items = cite(parts[0]);
        if (parts.length > 1) {
          leaves.push({ chain, items });
          for (const x of parts.slice(1)) leaves.push({ chain: chainFor(x.marks), items: x.isText ? textToInlines(x.text) : cite(x), letters: x.isText ? x.marks : null });
          items = null;
        }
        break;
      }
      case "footnote":
        items = [{ t: "Note", c: [{ t: "Para", c: inlinesOf(child, { ...ctx, open: null, openLr: null }) }] }];
        break;
      case "panel_label": {
        // (a live panel label, as the journal writes it: saved as that text, read back as a label by
        // legends.js; an export marks it Span.prose-panel, for the filter)
        const own = (p) => [...(p.bold ? [schema.marks.strong.create()] : []), ...(p.italic ? [schema.marks.em.create()] : [])];
        const base = child.marks.filter((m) => m.type.name !== "strong" && m.type.name !== "em");
        const pieces = labelPieces(child.attrs);
        // (one set by hand, its words or taken out, legendlabels.js: kept as such, in the file and for the filter)
        const byHand = child.attrs.text != null || child.attrs.off;
        if (ctx.legendTitles || byHand) {
          const kv = [["panel", child.attrs.letters], ...(child.attrs.sub ? [["sub", child.attrs.sub]] : []),
            ...(child.attrs.text != null ? [["text", child.attrs.text]] : []), ...(child.attrs.off ? [["off", "true"]] : [])];
          // (where a panel's description starts: the filter's marker for a line of its own, as for typed letters)
          if (ctx.legendTitles && !child.attrs.off && panels && panels.includes(offset)) leaves.push({ chain: [], items: [{ t: "Span", c: [attr("", ["prose-panel"]), []] }] });
          items = [{ t: "Span", c: [attr("", ["prose-panel-label"], kv), buildInlines(pieces.map((p) => ({ chain: chainFor(own(p)), items: textToInlines(p.text) })))] }];
        } else {
          for (const p of pieces) leaves.push({ chain: chainFor([...base, ...own(p)]), items: textToInlines(p.text) });
          items = null;
        }
        break;
      }
      case "legend_prompt":
        // (a legend's prompt never prints: kept in the saved file only, Span.prose-prompt)
        items = ctx.legendTitles ? null : [{ t: "Span", c: [attr("", ["prose-prompt"], [["kind", child.attrs.kind], ["panel", child.attrs.panel || ""]]), textToInlines(promptText(child.attrs))] }];
        break;
      default:
        items = [];
    }
    if (items) leaves.push({ chain, items });
    if (textAt >= 0 && leaves[textAt]) leaves[textAt].text = child.marks;
  };
  // Detached comments (their words deleted: comments.js), for Word: a zero-length comment each,
  // where the words were (ctx.detachedAt: this block -> [{offset, id}]), a text split there
  const det = ctx.detachedAt && ctx.detachedAt.get(node) ? [...ctx.detachedAt.get(node)].sort((x, y) => x.offset - y.offset) : [];
  const flushDetached = (upTo) => {
    while (det.length && det[0].offset <= upTo) {
      const { id } = det.shift();
      leaves.push({ chain: [], items: [...[].concat(commentMarker("start", id, ctx)), ...[].concat(commentMarker("end", id, ctx))] });
    }
  };
  // (the pages and exports: what's left out not there, nor the space it would leave doubled: leaveout.js)
  const kept = ctx.leaveOut ? keptPieces(node, cutsOf(node)) : null;
  const each = kept ? (fn) => { for (const [c, off] of kept) fn(c, off); } : (fn) => node.forEach(fn);
  each((child, offset) => {
    flushDetached(offset);
    if (!child.isText || !det.length || det[0].offset >= offset + child.text.length) { visit(child, offset); return; }
    let at = offset, rest = child.text;
    while (det.length && det[0].offset < at + rest.length) {
      const k = det[0].offset - at;
      visit(schema.text(rest.slice(0, k), child.marks), at);
      at += k;
      rest = rest.slice(k);
      flushDetached(at);
    }
    if (rest) visit(schema.text(rest, child.marks), at);
  });
  flushDetached(Infinity);
  joinLetters(leaves);
  if (titleLeaves) joinLetters(titleLeaves);
  const out = titleLeaves && titleLeaves.length
    ? [{ t: "Span", c: [attr("", ["prose-legend-title"]), buildInlines(titleLeaves)] }, ...buildInlines(leaves)]
    : buildInlines(titleLeaves ? [...titleLeaves, ...leaves] : leaves);
  ctx.lastInlines = out;
  return out;
}

// A reference's panel letters, written out after it (figrefs.js section 6), joined to the text after
// them where that has the same marks: one run, as they were before they belonged to the reference
function joinLetters(leaves) {
  for (let i = leaves.length - 2; i >= 0; i--) {
    const a = leaves[i], b = leaves[i + 1];
    if (!a.letters || !b.text || !Mark.sameSet(a.letters, b.text)) continue;
    const last = a.items[a.items.length - 1], first = b.items[0];
    a.items = last && first && last.t === "Str" && first.t === "Str"
      ? [...a.items.slice(0, -1), Str(last.c + first.c), ...b.items.slice(1)] : [...a.items, ...b.items];
    a.text = b.text;
    leaves.splice(i + 1, 1);
  }
}

// A legend's inlines, its title (its first sentence) marked: legends.js finds where it ends
function legendInlines(cap, ctx) {
  if (!ctx.legendTitles) return inlinesOf(cap, ctx);
  const end = legendTitleEnd(cap);
  const panels = cap.type === schema.nodes.figcaption ? panelStarts(cap) : null;
  if (end > 0 && end >= cap.content.size) {   // (a legend that's all title)
    const all = inlinesOf(cap, ctx);
    return all.length ? [{ t: "Span", c: [attr("", ["prose-legend-title"]), all] }] : all;
  }
  return inlinesOf(cap, ctx, end, panels && panels.length ? panels : null);
}

// A line reference's start or end marker
const lrMarker = (kind, id) => ({ t: "Span", c: [attr("", [`lineref-${kind}`], [["lr-id", String(id)]]), []] });

// A marker Typst fills with where the block landed (page and height), for page breaks
function marker(id) {
  return { t: "RawBlock", c: ["typst", `#context [#metadata((id: ${id}, page: here().page(), x: here().position().x.pt(), y: here().position().y.pt())) <blk>]`] };
}

// Text of a block for finding where a page starts inside it, with each character's position
function blockText(node, pos, ctx = null) {
  const chars = [], positions = [];
  const add = (s, p) => { for (let i = 0; i < s.length; i++) { chars.push(s[i]); positions.push(p + i); } };
  node.descendants((child, offset) => {
    const p = pos + 1 + offset;
    if (ctx && ctx.leaveOut && leftOut(child)) return false;   // (not on the pages)
    if (child.isText) add(child.text, p);
    else if (child.isInline) add(" ", p);
    else if (child.isTextblock && chars.length) add(" ", p);
    return !child.isInline || child.type.name !== "footnote";
  });
  return { text: chars.join(""), positions };
}

function cellBlocks(cell, ctx) {
  const out = [];
  cell.forEach((p) => out.push({ t: "Plain", c: inlinesOf(p, ctx) }));
  return out;
}

const ALIGN = { left: "AlignLeft", center: "AlignCenter", right: "AlignRight" };

// A table note's letter or symbol, superscript (Genetics and G3: italic letters)
function noteLabelInline(label, ctx) {
  const inl = [Str(label)];
  return { t: "Superscript", c: ctx.tnotes && ctx.tnotes.italic && /^[a-z]+$/.test(label) ? [{ t: "Emph", c: inl }] : inl };
}

// A table's notes: general ones first, then by letter, each its letter first
function notesToPandoc(notes, ctx) {
  return { t: "Div", c: [attr("", ["table-notes"]), sortedNotes(notes, ctx.tnotes).filter((n) => !(ctx.leaveOut && allLeftOut(n))).map((n) => {
    const label = ctx.tnotes.label(n.attrs.id) || "";
    const lead = label ? [{ t: "Span", c: [attr("", ["tnote-label"]), [noteLabelInline(label, ctx)]] }] : [];
    return { t: "Div", c: [attr(n.attrs.id || "", ["table-note"]), [{ t: "Para", c: [...lead, ...inlinesOf(n, ctx)] }]] };
  })] };
}

function tableToPandoc(node, ctx, pos = null) {
  const caption = legendInlines(node.child(0), ctx);
  const table = node.child(1);
  const notes = node.childCount > 2 ? node.child(2) : null;
  const width = TableMap.get(table).width;
  const rows = [];
  table.forEach((row) => rows.push(row));
  let nHead = 0;
  while (nHead < rows.length - 1 && rows[nHead].childCount > 0) {
    let all = true;
    rows[nHead].forEach((c) => { if (c.type.name !== "table_header") all = false; });
    if (!all) break;
    nHead++;
  }
  const cell = (c) => [attr(), { t: ALIGN[c.attrs.align] || "AlignDefault" }, c.attrs.rowspan || 1, c.attrs.colspan || 1, cellBlocks(c, ctx)];
  const toRow = (r) => { const cells = []; r.forEach((c) => cells.push(cell(c))); return [attr(), cells]; };
  const kept = node.attrs.colspecs;
  const colspecs = Array.isArray(kept) && kept.length === width
    ? kept
    : Array.from({ length: width }, () => [{ t: "AlignDefault" }, { t: "ColWidthDefault" }]);
  const tableEl = { t: "Table", c: [
    attr(),
    [null, caption.length ? [{ t: "Plain", c: caption }] : []],
    colspecs,
    [attr(), rows.slice(0, nHead).map(toRow)],
    [[attr(), 0, [], rows.slice(nHead).map(toRow)]],
    [attr(), []],
  ] };
  const kv = node.attrs.source ? [["source", JSON.stringify(node.attrs.source)]] : [];
  if (node.attrs.pin) kv.push(["pin", "true"]);   // (Keep Here, as a figure's)
  if (node.attrs.part) kv.push(["part", node.attrs.part]);   // (its own part: numbering.js PARTS)
  if (node.attrs.label != null) kv.push(["own-label", node.attrs.label]);   // (its label set by hand, "" none: legendlabels.js)
  if (ctx.markers && pos != null) kv.push(["float-pos", String(pos)]);   // (the pages: where it lands is asked back, as a figure's)
  if (!node.attrs.id && !kv.length && !notes) return tableEl;
  return { t: "Div", c: [attr(node.attrs.id || "", node.attrs.id ? [] : ["prose-table"], kv), [tableEl, ...(notes ? [notesToPandoc(notes, ctx)] : [])]] };
}

// One block (and, when rendering, its marker before it); pos is where the block starts
function blockToPandoc(node, pos, ctx, tight = false) {
  // (left out: not on the pages or in an export, nor a list or quote left with nothing in it)
  if (ctx.leaveOut && (leftOut(node) || (node.isTextblock && allLeftOut(node)) || (!node.isLeaf && !node.inlineContent && goneNode(node)))) return [];
  const out = [];
  const textlike = node.isTextblock || ["figure", "math_display", "table_figure", "page_break", "toc", "data_file", "supplement_link", "credit_block"].includes(node.type.name);
  if (ctx.markers && textlike) {
    out.push(marker(pos));
    ctx.blocks.push({ id: pos, ...blockText(node, pos, ctx) });
  }
  const kids = (n, base, tightKids = false) => {
    const blocks = [];
    n.forEach((child, offset) => blocks.push(...blockToPandoc(child, base + 1 + offset, ctx, tightKids)));
    return blocks;
  };
  switch (node.type.name) {
    case "paragraph":
      out.push(aligned(node, { t: tight ? "Plain" : "Para", c: inlinesOf(node, ctx) }));
      break;
    case "heading":
    {
      // (a part the journal doesn't use, or a heading it doesn't print: the filter leaves it out)
      const use = ctx.sections && ctx.sections.get(pos);
      const kind = ctx.kinds && ctx.kinds.get(pos);
      const classes = [...(node.attrs.unnumbered ? ["unnumbered"] : []), ...(use ? [`prose-${use.use}`] : []), ...(kind ? [`prose-kind-${kind}`] : [])];
      out.push(aligned(node, { t: "Header", c: [node.attrs.level, attr(node.attrs.id || "", classes), inlinesOf(node, ctx)] }));
    }
      break;
    case "blockquote":
      out.push({ t: "BlockQuote", c: kids(node, pos) });
      break;
    case "code_block": {
      // (pandoc's own code block; one with tracked changes or comments in it keeps them: a
      // Div.code-box of its text, which the filter makes a code block for the exports)
      const marked = (() => { let m = false; node.forEach((c) => { if (c.marks.length) m = true; }); return m; })();
      const classes = node.attrs.lang ? [node.attrs.lang] : [];
      if (!marked) out.push({ t: "CodeBlock", c: [attr("", classes), node.textContent] });
      else {
        ctx.inCode = true;
        const inl = inlinesOf(node, ctx);
        ctx.inCode = false;
        out.push({ t: "Div", c: [attr("", ["code-box"], node.attrs.lang ? [["lang", node.attrs.lang]] : []), [{ t: "Para", c: inl }]] });
      }
      break;
    }
    case "bullet_list":
    case "ordered_list": {
      const items = [];
      // (an item inserted or deleted whole: its blocks in one Div.insertion / Div.deletion)
      node.forEach((item, offset) => { if (!(ctx.leaveOut && goneNode(item))) items.push(trackedItem(item, kids(item, pos + 1 + offset, true))); });
      if (!items.length) break;
      out.push(node.type.name === "bullet_list"
        ? { t: "BulletList", c: items }
        : { t: "OrderedList", c: [[node.attrs.start || 1, { t: "Decimal" }, { t: "Period" }], items] });
      break;
    }
    case "figure": {
      const a = node.attrs;
      const kv = [["page", String(a.page || 1)]];
      if (a.width) kv.push(["width", `${a.width}mm`]);
      if (a.height) kv.push(["height", `${a.height}mm`]);
      if (a.cropTop) kv.push(["crop-top", `${a.cropTop}mm`]);
      if (a.cropBottom) kv.push(["crop-bottom", `${a.cropBottom}mm`]);
      if (a.cropLeft) kv.push(["crop-left", `${a.cropLeft}mm`]);
      if (a.cropRight) kv.push(["crop-right", `${a.cropRight}mm`]);
      if (a.autocrop) kv.push(["autocrop", "true"], ["crop-pad", "0.5pt"]);   // (its crop keeps 0.5 pt of room: figureNode)
      if (a.original) kv.push(["original", a.original]);
      if (a.journalCopy) kv.push(["journal-copy", a.journalCopy]);
      if (a.pageId) kv.push(["page-id", a.pageId]);   // (placed from a mosaic document: mosaicdocs.py)
      if (a.sourceSig) kv.push(["source-sig", a.sourceSig]);
      if (a.alt) kv.push(["alt", a.alt]);
      if (a.altAuto) kv.push(["alt-auto", a.altAuto]);
      if (a.pin) kv.push(["pin", "true"]);   // (Keep Here: printed where it's placed; else it fills the page: the filter)
      // (its position on the page: figureplace.js, placing.py)
      if (a.place) kv.push(["place", a.place]);
      if (a.placeCol) kv.push(["place-col", a.placeCol]);
      if (a.placePage && !(ctx.pageShift && a.placePage <= ctx.pageShift)) kv.push(["place-page", String(a.placePage - (ctx.pageShift || 0))]);
      if (a.panels) kv.push(["panels", a.panels]);   // (the panels its picture prints: panels.js)
      if (a.part) kv.push(["part", a.part]);   // (the part it's numbered in, its own setting: numbering.js PARTS)
      if (a.label != null) kv.push(["own-label", a.label]);   // (its legend's label set by hand, "" none: legendlabels.js)
      if (ctx.markers) kv.push(["float-pos", String(pos)]);   // (the pages: where it lands is asked back, by this)
      const caption = legendInlines(node.child(0), ctx);
      const image = { t: "Image", c: [attr("", [], kv), JSON.parse(JSON.stringify(caption)), [`assets/${a.asset}`, ""]] };
      out.push({ t: "Figure", c: [attr(a.id), [null, [{ t: "Plain", c: caption }]], [{ t: "Plain", c: [image] }]] });
      break;
    }
    case "table_figure":
      // (a table left with no cells keeps its caption, as a paragraph, and its notes)
      if (TableMap.get(node.child(1)).width > 0) out.push(tableToPandoc(node, ctx, pos));
      else {
        out.push({ t: "Para", c: inlinesOf(node.child(0), ctx) });
        if (node.childCount > 2) out.push(notesToPandoc(node.child(2), ctx));
      }
      break;
    case "math_display": {
      const math = { t: "Math", c: [{ t: "DisplayMath" }, portableTex(node.attrs.tex)] };
      out.push({ t: "Para", c: [node.attrs.id ? { t: "Span", c: [attr(node.attrs.id), [math]] } : math] });
      break;
    }
    case "toc":
      // (the list of abbreviations, for the pages and exports: the ones used, spelled out)
      if (node.attrs.kind === "abbreviations" && ctx.abbrevList) {
        const cell = (t) => [attr(), { t: "AlignDefault" }, 1, 1, [{ t: "Plain", c: textToInlines(t) }]];
        out.push({ t: "Header", c: [1, attr("", ["unnumbered"]), textToInlines("List of Abbreviations")] });
        if (ctx.abbrevList.length) {
          out.push({ t: "Table", c: [attr("", ["abbreviation-list"]), [null, []], [[{ t: "AlignLeft" }, { t: "ColWidth", c: 0.22 }], [{ t: "AlignLeft" }, { t: "ColWidth", c: 0.78 }]],
            [attr(), []], [[attr(), 0, [], ctx.abbrevList.map(([a, b]) => [attr(), [cell(a), cell(b)]])]], [attr(), []]] });
        }
      } else out.push({ t: "Div", c: [attr("", ["toc"], [["kind", node.attrs.kind]]), []] });
      break;
    case "page_break":
      out.push({ t: "Div", c: [attr("", ["pagebreak"]), []] });
      break;
    case "credit_block":
      // (the CRediT statement the ticks make, worded as the journal asks or as the block's switch
      // says: ordinary paragraphs in the section, credit.js)
      out.push(creditPandoc(ctx.meta || {}, wordingOf(ctx.meta || {}, ctx.creditForms || {})));
      break;
    case "landscape":
      out.push({ t: "Div", c: [attr("", ["landscape"]), kids(node, pos)] });
      break;
    case "paper_chapter":
      // (a chapter from a paper: its link kept in the .prose file; the exports have its blocks)
      out.push({ t: "Div", c: [attr("", ["paper-chapter"], [["link", JSON.stringify(node.attrs)]]), kids(node, pos)] });
      break;
    case "supplement":
      // (a part of the export that leaves the supplement out: opts.part "main"; on the pages, a
      // marker of its own first, which the filter puts after its page break: a page starts there)
      if (ctx.part !== "main") {
        const lead = [];
        if (ctx.markers) { lead.push(marker(pos)); ctx.blocks.push({ id: pos, text: "", positions: [] }); }
        out.push({ t: "Div", c: [attr("", ["supplement"]), [...lead, ...kids(node, pos)]] });
      }
      break;
    case "supplement_link":
      if (ctx.part !== "main") out.push({ t: "Div", c: [attr("", ["supplement-link"], [["file", node.attrs.file || ""], ["doc-id", node.attrs.docId || ""],
        ["items", JSON.stringify(node.attrs.items || [])]]), []] });
      break;
    case "data_file": {
      const a = node.attrs;
      const kv = [["asset", a.asset || ""], ["name", a.name || ""], ["bytes", String(a.bytes || 0)]];
      if (a.original) kv.push(["original", a.original]);
      out.push({ t: "Div", c: [attr(a.id || "", ["data-file"], kv), [{ t: "Plain", c: inlinesOf(node.child(0), ctx) }]] });
      break;
    }
    default:
      break;
  }
  return versionBlock(node, leftOutBlock(node, trackedBlock(node, out, ctx), ctx), ctx);
}

// A whole block in some versions only (the mark on the block: versions.js), as saved: in a
// Div.version with their names (the pages' marker stays outside)
function versionBlock(node, out, ctx) {
  const m = node.isInline ? null : node.marks.find((x) => x.type.name === "version");
  if (!m || ctx.leaveOut) return out;
  const lead = ctx.markers && out.length && out[0].t === "RawBlock" ? [out[0]] : [];
  return [...lead, { t: "Div", c: [attr("", ["version"], [["versions", JSON.stringify(m.attrs.names)]]), out.slice(lead.length)] }];
}

// A whole block left out (the mark on the block: a figure, table, equation), as saved: in a
// Div.leftout (the pages' marker stays outside)
function leftOutBlock(node, out, ctx) {
  if (!leftOut(node) || node.isInline) return out;
  const lead = ctx.markers && out.length && out[0].t === "RawBlock" ? [out[0]] : [];
  return [...lead, { t: "Div", c: [attr("", ["leftout"], []), out.slice(lead.length)] }];
}

// A paragraph or heading aligned by hand: in a Div.prose-align with its alignment
function aligned(node, block) {
  return node.attrs.align ? { t: "Div", c: [attr("", ["prose-align"], [["align", node.attrs.align]]), [block]] } : block;
}

function trackedItem(item, blocks) {
  const m = item.marks.find((x) => x.type.name === "insertion" || x.type.name === "deletion");
  if (!m) return blocks;
  const kv = [];
  if (m.attrs.author) kv.push(["author", m.attrs.author]);
  if (m.attrs.date) kv.push(["date", m.attrs.date]);
  kv.push(["sid", String(m.attrs.id)]);
  return [{ t: "Div", c: [attr("", [m.type.name, "prose-item"], kv), blocks] }];
}

// A whole block inserted or deleted with Track Changes on (the mark on the block itself): its
// pandoc blocks inside a Div.insertion or Div.deletion with who and when (the marker stays outside)
function trackedBlock(node, out, ctx) {
  const m = node.marks.find((x) => x.type.name === "insertion" || x.type.name === "deletion");
  if (!m) return out;
  const kv = [];
  if (m.attrs.author) kv.push(["author", m.attrs.author]);
  if (m.attrs.date) kv.push(["date", m.attrs.date]);
  kv.push(["sid", String(m.attrs.id)]);
  const lead = ctx.markers && out.length && out[0].t === "RawBlock" ? [out[0]] : [];
  return [...lead, { t: "Div", c: [attr("", [m.type.name], kv), out.slice(lead.length)] }];
}

// The same, on each of the paragraph's words instead of the paragraph
function trackedWords(node) {
  const m = node.marks.find((x) => x.type.name === "insertion" || x.type.name === "deletion");
  if (!m) return node;
  const words = [];
  node.forEach((c) => words.push(c.mark(m.addToSet(c.marks))));
  return node.type.create(node.attrs, words, m.removeFromSet(node.marks));
}

function toMetaValue(v) {
  if (Array.isArray(v)) return { t: "MetaList", c: v.map(toMetaValue) };
  if (v && typeof v === "object") {
    const c = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined && x !== null) c[k] = toMetaValue(x);
    return { t: "MetaMap", c };
  }
  if (typeof v === "boolean") return { t: "MetaBool", c: v };
  return { t: "MetaInlines", c: textToInlines(String(v ?? "")) };
}

// The whole document. opts.markers adds page markers (for the Typst render) and returns the
// blocks' text; opts.commentText(id) fills comment markers with their text (for Word), and
// opts.commentThread(id) with each message of the thread, a marker each (Word, with replies);
// opts.typedAuthorsOut leaves out the authors typed under the title (switching.js typedAuthors),
// for a journal that prints them from Document Info, where they are too: else they'd print twice.
// They stay in the document, for a journal that prints the typed ones.
export function docToPandoc(doc, meta = {}, opts = {}) {
  const ctx = { open: new Set(), openLr: new Set(), markers: !!opts.markers, blocks: [], commentText: opts.commentText || null, lastInlines: null,
    commentThread: opts.commentThread || null,
    // (detached comments, for Word: zero-length comments where their words were, comments.js detachedAt)
    detachedAt: opts.detachedComments || null,
    // (the pages' and exports': the section headings the journal leaves out, by position)
    sections: opts.sections ? opts.sections(doc) : null,
    // (each top-level section heading's kind, by position, sent as a class prose-kind-<kind>: a
    // two-column template's columns run by section, prose.lua section 9)
    kinds: opts.kinds ? opts.kinds(doc) : null,
    // (part: "main" leaves the Supplementary Information out, "supplement" keeps only it; null: all)
    // (abbreviations spelled out at their first use: abbrev.js's expansionMap, by the block they're
    // in, so a copy of the document that shares its blocks spells them out too)
    // (pageShift: the pages before the supplement, when it's a file of its own: a figure's page counts from its first)
    pageShift: opts.pageShift || 0,
    part: opts.part || null, abbrevAt: opts.abbrevAt || null, abbrevList: opts.abbrevList || null,
    // (each legend's title marked for the filter: the pages' and exports', not a saved document's)
    legendTitles: !!opts.legendTitles,
    // (what's left out, left out: the pages' and exports', not a saved document's: leaveout.js)
    leaveOut: !!opts.leaveOut,
    // (table notes' letters, or the journal's symbols: tablenotes.js)
    tnotes: noteLabels(doc, opts.tableNotes || noteStyle()),
    // (the document's information and the journal's forms, for the CRediT block's statement: credit.js)
    meta, creditForms: opts.creditForms || null };
  const pmeta = {};
  // (opts.meta: what an export adds that the document doesn't keep: a cover letter's letterhead, date and addressee)
  for (const [k, v] of Object.entries({ ...meta, ...(opts.meta || {}) })) if (v !== undefined && v !== null && v !== "") pmeta[k] = toMetaValue(v);
  // (every item's number in the whole document, for a part that refers to what's in the other, and
  // the journal's names for supplementary items: supplement.js)
  if (opts.numbers) pmeta["prose-numbers"] = toMetaValue(opts.numbers);
  if (opts.supp) pmeta["prose-supp"] = toMetaValue(opts.supp);
  if (ctx.part) pmeta["prose-part"] = toMetaValue(ctx.part);
  // (the number each referenced figure, table or equation last had: a reference whose item is gone
  // stands for the one with that number then, in the pages and when the document is opened again)
  // (counted over every version, as a save has them, whichever version is shown; the pages' and exports'
  // document has only the version's text, marked so, and no version marks left)
  const xnums = referencedNumbers(doc, computeNumbers(resolveVersion(doc, null)));
  if (Object.keys(xnums).length) pmeta["prose-xref-numbers"] = toMetaValue(xnums);
  // (and, for those deleted while it was open, the items there then: numbering.js xrefMemory.gone)
  const xgone = referencedGone(doc);
  if (Object.keys(xgone).length) pmeta["prose-xref-gone"] = toMetaValue(xgone);
  // (the references the main text cites, in order, and those only the supplement cites: for a journal
  // that numbers the supplement's on from the main text's, or lists them with them)
  if (ctx.part && opts.cites) {
    if (opts.cites.main.length) pmeta["prose-cites-main"] = toMetaValue(opts.cites.main);
    if (opts.cites.supp.length) pmeta["prose-cites-supp"] = toMetaValue(opts.cites.supp);
  }
  const blocks = [];
  // The author lines typed under the title (switching.js typedAuthors): left out where the journal
  // prints Document Info's (opts.typedAuthorsOut), else kept in a Div.prose-authors, in which no word
  // is broken with a hyphen (prose.lua), as none in the title is
  const typed = doc.firstChild && doc.firstChild.type.name === "title" ? typedAuthors(doc) : null;
  let authorsDiv = null;
  // The author block made from Document Info (authorblock.js): its lines, left out where the journal
  // prints the authors itself; with opts.coauthorDetails (a Word copy for co-authors), the table for
  // them to fill in after it (or first, for a journal that prints Document Info's: prose.lua word_front)
  const details = opts.coauthorDetails && ctx.part !== "supplement" ? coauthorPandoc(meta) : null;
  let detailsAt = details ? 0 : -1;
  doc.forEach((child, offset) => {
    if (child.type.name === "author_block") {
      if (opts.typedAuthorsOut || opts.authorBlockOut || ctx.part === "supplement") return;
      const div = blockPandoc(meta, opts.authorStyle);
      if (div) blocks.push(div);
      if (details) detailsAt = blocks.length;
      return;
    }
    if (typed && offset >= typed.from && offset < typed.to) {
      if (opts.typedAuthorsOut || ctx.part === "supplement") return;   // (printed from Document Info; a supplement: only itself)
      if (!authorsDiv) { blocks.push(authorsDiv = { t: "Div", c: [attr("", ["prose-authors"], []), []] }); if (details) detailsAt = blocks.length; }
      authorsDiv.c[1].push(...blockToPandoc(child, offset, ctx));
      return;
    }
    if (child.type.name === "title") {
      const inl = inlinesOf(child, ctx);
      if (inl.length) pmeta.title = { t: "MetaInlines", c: inl };
    } else if (child.type.name === "abstract") {
      if (ctx.part === "supplement") return;
      const paras = [];
      const nodes = [];
      child.forEach((p) => nodes.push(p));
      // (a structured abstract for a journal that prints a plain one: its headings left out, one paragraph)
      // A paragraph of it inserted or deleted whole keeps who and when, as in the text; in one paragraph, its words do
      for (const p of (opts.plainAbstract ? plainAbstract(nodes.map(trackedWords)) : nodes)) if (!(ctx.leaveOut && allLeftOut(p))) paras.push(...trackedBlock(p, [{ t: "Para", c: inlinesOf(p, ctx) }], { markers: false }));
      pmeta.abstract = { t: "MetaBlocks", c: paras };
    } else if (ctx.part === "supplement" && child.type.name !== "supplement") {
      // (only the supplement)
    } else {
      blocks.push(...blockToPandoc(child, offset, ctx));
    }
  });
  if (details) blocks.splice(detailsAt, 0, details);
  // Comments still open at the end close there
  if (ctx.open.size && ctx.lastInlines) for (const id of ctx.open) ctx.lastInlines.push(...[].concat(commentMarker("end", id, ctx)));
  if (ctx.openLr.size && ctx.lastInlines) for (const id of ctx.openLr) ctx.lastInlines.push(lrMarker("end", id));
  const pandoc = { "pandoc-api-version": API_VERSION, meta: pmeta, blocks };
  return opts.markers ? { pandoc, blocks: ctx.blocks } : pandoc;
}

// ---------------------------------------------------------------------------------------------
// 2. pandoc -> editor

export function stringify(inlines) {
  let s = "";
  const walk = (list) => {
    for (const el of list || []) {
      if (el.t === "Str") s += el.c;
      else if (el.t === "Space" || el.t === "SoftBreak" || el.t === "LineBreak") s += " ";
      else if (el.t === "Code" || el.t === "Math") s += el.c[1];
      else if (["Emph", "Strong", "Underline", "Strikeout", "SmallCaps", "Superscript", "Subscript"].includes(el.t)) walk(el.c);
      else if (el.t === "Quoted") { s += "“"; walk(el.c[1]); s += "”"; }
      else if (el.t === "Span" || el.t === "Link") walk(el.c[1]);
      else if (el.t === "Cite") walk(el.c[1]);
    }
  };
  walk(inlines);
  return s;
}

function blocksText(blocks) {
  return (blocks || []).map((b) => (b.t === "Para" || b.t === "Plain" ? stringify(b.c) : "")).filter(Boolean).join("\n");
}

function fromMetaValue(v) {
  if (!v) return null;
  switch (v.t) {
    case "MetaList": return v.c.map(fromMetaValue);
    case "MetaMap": { const o = {}; for (const [k, x] of Object.entries(v.c)) o[k] = fromMetaValue(x); return o; }
    case "MetaBool": return v.c;
    case "MetaString": return v.c;
    case "MetaInlines": return stringify(v.c);
    case "MetaBlocks": return blocksText(v.c);
    default: return null;
  }
}

const kvGet = (kv, key) => (kv.find(([k]) => k === key) || [])[1];
const addMark = (marks, name, attrs) => schema.marks[name].create(attrs).addToSet(marks);

function inlineNodes(inls, ctx, marks = Mark.none) {
  const out = [];
  const withComments = (ms) => {
    let set = ms;
    for (const id of ctx.open) set = schema.marks.comment.create({ id }).addToSet(set);
    for (const id of ctx.openLr || []) set = schema.marks.lineref.create({ id }).addToSet(set);
    return set;
  };
  const pushText = (s) => { if (s) out.push(schema.text(s, withComments(marks))); };
  const wrap = (content, name, attrs) => out.push(...inlineNodes(content, ctx, addMark(marks, name, attrs)));
  for (const el of inls || []) {
    switch (el.t) {
      case "Str": pushText(el.c); break;
      case "Space": case "SoftBreak": pushText(" "); break;
      case "LineBreak": out.push(schema.nodes.hard_break.create(null, null, withComments(marks))); break;
      case "Emph": wrap(el.c, "em"); break;
      case "Strong": wrap(el.c, "strong"); break;
      case "Underline": wrap(el.c, "underline"); break;
      case "Strikeout": wrap(el.c, "strikeout"); break;
      case "SmallCaps": wrap(el.c, "smallcaps"); break;
      case "Superscript": wrap(el.c, "superscript"); break;
      case "Subscript": wrap(el.c, "subscript"); break;
      case "Quoted": {
        const [open, close] = el.c[0].t === "DoubleQuote" ? ["“", "”"] : ["‘", "’"];
        pushText(open); out.push(...inlineNodes(el.c[1], ctx, marks)); pushText(close);
        break;
      }
      // (in a code box, its text as it is, with what it's in: a tracked change, a comment)
      case "Code": if (el.c[1]) out.push(schema.text(el.c[1], ctx.codeBox ? withComments(marks) : schema.marks.code.create().addToSet(withComments(marks)))); break;
      case "Math": out.push(schema.nodes.math_inline.create({ tex: el.c[1] }, null, withComments(marks))); break;
      case "Cite": {
        const ids = el.c[0].map((c) => c.citationId);
        if (ids.length && ids.every((id) => XREF.test(id))) {
          ids.forEach((id, i) => {
            if (i) pushText(", ");
            const number = el.c[0][i].citationMode?.t === "SuppressAuthor";
            out.push(schema.nodes.xref.create({ target: id, form: number ? "number" : "label" }, null, withComments(marks)));
          });
        } else if (ids.length) {
          out.push(schema.nodes.citation.create(citeFromPandoc(el.c[0], stringify), null, withComments(marks)));
        }
        break;
      }
      case "Link": wrap(el.c[1], "link", { href: el.c[2][0], title: el.c[2][1] || null }); break;
      case "Note": {
        const inner = [];
        for (const b of el.c) if (b.t === "Para" || b.t === "Plain") {
          if (inner.length) inner.push(schema.text(" "));
          inner.push(...inlineNodes(b.c, { ...ctx, open: new Set() }).filter((n) => schema.nodes.footnote.contentMatch.matchType(n.type) || n.isText));
        }
        out.push(schema.nodes.footnote.create(null, inner, withComments(marks)));
        break;
      }
      case "Span": {
        const [[ident, classes, kv], content] = el.c;
        // pandoc's Word reader writes comment-id (older versions and Markdown: id, or the identifier)
        const markerId = () => String(kvGet(kv, "comment-id") ?? kvGet(kv, "id") ?? ident);
        const cite = content.length === 1 && content[0].t === "Cite" && content[0].c[0].length === 1 ? content[0].c[0][0] : null;
        const form = ["plural", "text", "page"].find((f) => classes.includes(`xref-${f}`));
        if (form && cite && XREF.test(cite.citationId)) {
          // (the first of several references, "Figs. 2"; a heading's text or page)
          out.push(schema.nodes.xref.create({ target: cite.citationId, form }, null, withComments(marks)));
        } else if (classes.includes("cite-author") && content.length === 1 && content[0].t === "Cite" && !content[0].c[0].some((c) => XREF.test(c.citationId))) {
          // (a citation as its author only: citeforms.js)
          out.push(schema.nodes.citation.create(citeFromPandoc(content[0].c[0], stringify, true), null, withComments(marks)));
        } else if (classes.includes("lineref-start")) {
          ctx.openLr = ctx.openLr || new Set();
          ctx.openLr.add(String(kvGet(kv, "lr-id") ?? ident));
        } else if (classes.includes("lineref-end")) {
          if (ctx.openLr) ctx.openLr.delete(String(kvGet(kv, "lr-id") ?? ident));
        } else if (classes.includes("linecite")) {
          out.push(schema.nodes.linecite.create({ anchor: kvGet(kv, "anchor") || "", lines: kvGet(kv, "lines") || "" }, null, withComments(marks)));
        } else if (classes.includes("tnote-ref")) {
          out.push(schema.nodes.tnote_ref.create({ note: kvGet(kv, "note") || "" }, null, withComments(marks)));
        } else if (classes.includes("tnote-label")) {
          // (a note's letter: worked out again)
        } else if (classes.includes("prose-panel-label")) {
          out.push(schema.nodes.panel_label.create({ letters: kvGet(kv, "panel") || "a", sub: kvGet(kv, "sub") || "",
            text: kvGet(kv, "text") ?? null, off: kvGet(kv, "off") === "true" }, null, withComments(marks)));
        } else if (classes.includes("prose-prompt")) {
          out.push(schema.nodes.legend_prompt.create({ kind: kvGet(kv, "kind") || "panel", panel: kvGet(kv, "panel") || "" }, null, withComments(marks)));
        } else if (classes.includes("linked-value")) {
          out.push(schema.nodes.value.create({ source: kvGet(kv, "source") || "", name: kvGet(kv, "name") || "", text: stringify(content) }, null, withComments(marks)));
        } else if (classes.includes("prose-term")) {
          // (a defined term's use: terms.js)
          out.push(schema.nodes.term.create({ name: kvGet(kv, "name") || "", runs: runsFromNodes(inlineNodes(content, { ...ctx, open: new Set(), openLr: null })) }, null, withComments(marks)));
        } else if (classes.includes("comment-start")) {
          const id = markerId();
          ctx.comments[id] = { id, author: kvGet(kv, "author") || "", date: kvGet(kv, "date") || "", text: stringify(content) };
          ctx.open.add(id);
          (ctx.startedAt = ctx.startedAt || new Map()).set(id, { out, at: out.length });
        } else if (classes.includes("comment-end")) {
          const id = markerId();
          // (a comment on no words, its end straight after its start, as Word can make: a placeholder
          // carrying it, which pandocToDoc takes out again, keeping its place)
          const started = ctx.startedAt && ctx.startedAt.get(id);
          if (started && started.out === out && started.at === out.length) out.push(schema.text(NO_WORDS, [schema.marks.comment.create({ id })]));
          ctx.open.delete(id);
        } else if (classes.includes("leftout")) {
          wrap(content, "leftout");   // (Format ▸ Leave Out: leaveout.js)
        } else if (classes.includes("plain-ref")) {
          wrap(content, "plainref");   // (a figure reference with its link removed: refedit.js)
        } else if (classes.includes("version") && readNames(kvGet(kv, "versions"))) {
          wrap(content, "version", { names: readNames(kvGet(kv, "versions")) });   // (in some versions only: versions.js)
        } else if (classes.includes("indexentry")) {
          // (Insert ▸ Index Entry: indexentries.js)
          wrap(content, "indexentry", { term: kvGet(kv, "term") || stringify(content), sub: kvGet(kv, "sub") || "" });
        } else if (classes.includes("insertion") || classes.includes("deletion")) {
          const name = classes.includes("insertion") ? "insertion" : "deletion";
          const sid = kvGet(kv, "sid");
          const id = sid !== undefined && !Number.isNaN(Number(sid)) ? Number(sid) : ctx.nextSuggestion++;
          ctx.nextSuggestion = Math.max(ctx.nextSuggestion, id + 1);
          wrap(content, name, { id, author: kvGet(kv, "author") || null, date: kvGet(kv, "date") || null });
        } else if (kvGet(kv, "font") || kvGet(kv, "size") || kvGet(kv, "highlight") || kvGet(kv, "color") || kvGet(kv, "caps") || classes.includes("mark")) {
          let ms = marks;
          if (kvGet(kv, "font")) ms = addMark(ms, "font", { family: kvGet(kv, "font") });
          if (kvGet(kv, "size")) ms = addMark(ms, "size", { pt: Number(kvGet(kv, "size")) });
          // (a highlight: prose's own colour, or pandoc's "mark" from a Word file or Markdown's ==text==)
          if (kvGet(kv, "highlight") || classes.includes("mark")) ms = addMark(ms, "highlight", { color: HIGHLIGHT_HEX[kvGet(kv, "highlight")] ? kvGet(kv, "highlight") : "yellow" });
          if (hexOf(kvGet(kv, "color"))) ms = addMark(ms, "color", { color: hexOf(kvGet(kv, "color")) });
          if (kvGet(kv, "caps") === "true") ms = addMark(ms, "caps", {});
          out.push(...inlineNodes(content, ctx, ms));
        } else {
          out.push(...inlineNodes(content, ctx, marks));
        }
        break;
      }
      default: break;   // Image (inline), RawInline: nothing in the editor
    }
  }
  return out;
}

const ensurePara = (nodes) => (nodes.length ? nodes : [schema.nodes.paragraph.create()]);
const isBlank = (el) => el.t === "Space" || el.t === "SoftBreak";

// A paragraph that is just a displayed equation ([Span #eq-x] [Math DisplayMath])
function displayMathOf(inlines) {
  const core = inlines.filter((el) => !isBlank(el));
  if (core.length !== 1) return null;
  const el = core[0];
  if (el.t === "Math" && el.c[0].t === "DisplayMath") return { tex: el.c[1], id: "" };
  if (el.t === "Span" && el.c[1].length) {
    const inner = el.c[1].filter((x) => !isBlank(x));
    if (inner.length === 1 && inner[0].t === "Math" && inner[0].c[0].t === "DisplayMath") return { tex: inner[0].c[1], id: el.c[0][0] || "" };
  }
  return null;
}

// Room kept above and below a figure cropped to its drawing (0.5 pt, in mm; workspace.CROP_PAD_PT)
export const CROP_PAD_MM = 0.5 * 25.4 / 72;

// A figure's or table's own part, as saved ("main", "supp", "extended"), else null
const partValue = (v) => (["main", "supp", "extended"].includes(v) ? v : null);

function figureNode(image, captionInlines, id, ctx) {
  const [[, , kv], alt, [src]] = image.c;
  const width = parseFloat(kvGet(kv, "width") || "0") || 0;
  const height = parseFloat(kvGet(kv, "height") || "0") || 0;
  const autocrop = kvGet(kv, "autocrop") === "true";
  // (a figure cropped to its drawing before the crop kept room around it, 16 Nov 2026: given the
  // room once, as it opens; saved with crop-pad from then on. A crop by hand is left as it is)
  const pad = autocrop && !kvGet(kv, "crop-pad") ? CROP_PAD_MM : 0;
  const padded = (mm) => (pad && mm > 0 ? Math.max(0, Math.round((mm - pad) * 100) / 100) : mm);
  const caption = schema.nodes.figcaption.create(null, inlineNodes(captionInlines.length ? captionInlines : alt, ctx));
  return schema.nodes.figure.create({
    // (a picture from a Word file has no id: it gets one, so it's numbered and can be referred to)
    id: id || newId("fig"), asset: (src || "").replace(/^assets\//, ""), page: Number(kvGet(kv, "page")) || 1,
    width, height, original: kvGet(kv, "original") || "", journalCopy: kvGet(kv, "journal-copy") || "",
    cropTop: padded(parseFloat(kvGet(kv, "crop-top") || "0") || 0), cropBottom: padded(parseFloat(kvGet(kv, "crop-bottom") || "0") || 0),
    cropLeft: parseFloat(kvGet(kv, "crop-left") || "0") || 0, cropRight: parseFloat(kvGet(kv, "crop-right") || "0") || 0,
    autocrop,
    // (alt text: prose's own attribute, else the picture's description when it isn't just the caption
    // again: Markdown's alt="…", a Word picture's description)
    alt: kvGet(kv, "alt") || (captionInlines.length && stringify(alt) !== stringify(captionInlines) ? stringify(alt).trim() : ""),
    altAuto: kvGet(kv, "alt-auto") || "", pin: kvGet(kv, "pin") === "true", panels: kvGet(kv, "panels") || "",
    place: ["top", "bottom"].includes(kvGet(kv, "place")) ? kvGet(kv, "place") : "", placePage: parseInt(kvGet(kv, "place-page") || "", 10) || null,
    placeCol: ["left", "right"].includes(kvGet(kv, "place-col")) ? kvGet(kv, "place-col") : "",
    pageId: kvGet(kv, "page-id") || "", sourceSig: kvGet(kv, "source-sig") || "", part: partValue(kvGet(kv, "part")),
    label: kvGet(kv, "own-label") ?? null,
  }, caption);
}

function tableNode(el, ctx, idOverride, extra = {}) {
  const [[id], [, captionBlocks], colspecs, [, headRows], bodies, [, footRows]] = el.c;
  const capInlines = (captionBlocks || []).flatMap((b) => (b.t === "Plain" || b.t === "Para" ? b.c : []));
  const rowNode = (row, header) => {
    const [, cells] = row;
    const pm = cells.map(([, align, rowspan, colspan, blocks]) => {
      const paras = ensurePara((blocks || []).flatMap((b) => blockNodes(b, ctx)).filter((n) => n.type.name === "paragraph"));
      const alignName = { AlignLeft: "left", AlignCenter: "center", AlignRight: "right" }[align.t] || null;
      return (header ? schema.nodes.table_header : schema.nodes.table_cell).create({ rowspan, colspan, align: alignName }, paras);
    });
    return schema.nodes.table_row.create(null, pm.length ? pm : [schema.nodes.table_cell.createAndFill()]);
  };
  const rows = [
    ...headRows.map((r) => rowNode(r, true)),
    ...bodies.flatMap(([, , bodyHead, bodyRows]) => [...bodyHead.map((r) => rowNode(r, true)), ...bodyRows.map((r) => rowNode(r, false))]),
    ...footRows.map((r) => rowNode(r, false)),
  ];
  const table = schema.nodes.table.create(null, rows.length ? rows : [schema.nodes.table_row.create(null, [schema.nodes.table_cell.createAndFill()])]);
  // (its notes: each a Div.table-note, its letter dropped)
  const notes = [];
  if (extra.notes) {
    for (const d of extra.notes.c[1]) {
      const [nid, inner] = d.t === "Div" ? [d.c[0][0], d.c[1]] : ["", [d]];
      const inl = inner.flatMap((b) => (b.t === "Plain" || b.t === "Para" ? b.c : []));
      notes.push(schema.nodes.table_note.create({ id: nid || newId("tn") }, inlineNodes(inl, ctx)));
    }
  }
  return schema.nodes.table_figure.create({ id: idOverride || id || "", colspecs, source: extra.source || null, pin: !!extra.pin, part: partValue(extra.part), label: extra.label ?? null }, [
    schema.nodes.table_caption.create(null, inlineNodes(capInlines, ctx)), table, ...(notes.length ? [schema.nodes.table_notes.create(null, notes)] : [])]);
}

function blockNodes(el, ctx) {
  switch (el.t) {
    case "Para":
    case "Plain": {
      const math = displayMathOf(el.c);
      if (math) return [schema.nodes.math_display.create(math)];
      const core = el.c.filter((x) => !isBlank(x));
      if (core.length === 1 && core[0].t === "Image") return [figureNode(core[0], [], "", ctx)];
      return [schema.nodes.paragraph.create(null, inlineNodes(el.c, ctx))];
    }
    case "Header":
      return [schema.nodes.heading.create({ level: Math.min(Math.max(el.c[0], 1), 3), id: el.c[1][0] || "",
        unnumbered: (el.c[1][1] || []).includes("unnumbered") }, inlineNodes(el.c[2], ctx))];
    case "BlockQuote":
      return [schema.nodes.blockquote.create(null, ensurePara(el.c.flatMap((b) => blockNodes(b, ctx))))];
    case "BulletList":
    case "OrderedList": {
      const items = el.t === "BulletList" ? el.c : el.c[1];
      const pmItems = items.map((blocks) => {
        // An item inserted or deleted whole (one Div.insertion / Div.deletion of it): the item carries the mark
        let itemMark = null;
        if (blocks.length === 1 && blocks[0].t === "Div" && blocks[0].c[0][1].includes("prose-item")) {
          const [[, classes, kv], inner] = blocks[0].c;
          const kvs = Object.fromEntries(kv || []);
          const name = classes.includes("insertion") ? "insertion" : "deletion";
          const sid = Number(kvs.sid);
          const mid = kvs.sid !== undefined && !Number.isNaN(sid) ? sid : ctx.nextSuggestion++;
          ctx.nextSuggestion = Math.max(ctx.nextSuggestion, mid + 1);
          itemMark = schema.marks[name].create({ id: mid, author: kvs.author || null, date: kvs.date || null });
          blocks = inner;
        }
        let content = blocks.flatMap((b) => blockNodes(b, ctx));
        if (!content.length || content[0].type.name !== "paragraph") content = [schema.nodes.paragraph.create(), ...content];
        return schema.nodes.list_item.create(null, content, itemMark ? [itemMark] : undefined);
      });
      if (!pmItems.length) return [];
      return [el.t === "BulletList"
        ? schema.nodes.bullet_list.create(null, pmItems)
        : schema.nodes.ordered_list.create({ start: el.c[0][0] || 1 }, pmItems)];
    }
    case "Figure": {
      const [[id], [, capBlocks], blocks] = el.c;
      let image = null;
      const find = (list) => { for (const b of list || []) for (const x of b.c || []) if (!image && x && x.t === "Image") image = x; };
      find(blocks);
      if (!image) return blocks.flatMap((b) => blockNodes(b, ctx));
      const capInlines = (capBlocks || []).flatMap((b) => (b.t === "Plain" || b.t === "Para" ? b.c : []));
      return [figureNode(image, capInlines, id, ctx)];
    }
    case "Table":
      // (its part, where a LaTeX file's renaming made it a supplementary one: prose/latexin.py)
      return [tableNode(el, ctx, undefined, { part: kvGet(el.c[0][2] || [], "part"), label: kvGet(el.c[0][2] || [], "own-label") })];
    case "Div": {
      const [[id, classes, kv], blocks] = el.c;
      // (a whole block left out: Format ▸ Leave Out, leaveout.js)
      if (classes.includes("leftout")) return blocks.flatMap((b) => blockNodes(b, ctx)).map(markLeftOut);
      // (a whole block in some versions only: versions.js)
      const vnames = classes.includes("version") ? readNames(Object.fromEntries(kv || []).versions) : null;
      if (vnames) return blocks.flatMap((b) => blockNodes(b, ctx)).map((n) => markVersion(n, vnames));
      if (classes.includes("insertion") || classes.includes("deletion")) {
        const name = classes.includes("insertion") ? "insertion" : "deletion";
        const kvs = Object.fromEntries(kv || []);
        const sid = Number(kvs.sid);
        const sidOk = kvs.sid !== undefined && !Number.isNaN(sid);
        const mid = sidOk ? sid : ctx.nextSuggestion++;
        ctx.nextSuggestion = Math.max(ctx.nextSuggestion, mid + 1);
        const mark = schema.marks[name].create({ id: mid, author: kvs.author || null, date: kvs.date || null });
        return blocks.flatMap((b) => blockNodes(b, ctx)).map((n) => n.mark(mark.addToSet(n.marks)));
      }
      if (classes.includes("toc")) return [schema.nodes.toc.create({ kind: (Object.fromEntries(kv || [])).kind || "contents" })];
      if (classes.includes("prose-align")) {
        const align = (Object.fromEntries(kv || [])).align || null;
        return blocks.flatMap((b) => blockNodes(b, ctx)).map((n) => ("align" in n.attrs ? n.type.create({ ...n.attrs, align }, n.content, n.marks) : n));
      }
      if (classes.includes("landscape")) return [schema.nodes.landscape.create(null, ensurePara(blocks.flatMap((b) => blockNodes(b, ctx))))];
      if (classes.includes("paper-chapter")) {
        let link = {};
        try { link = JSON.parse(kvGet(kv, "link") || "{}"); } catch { link = {}; }
        return [schema.nodes.paper_chapter.create(link, ensurePara(blocks.flatMap((b) => blockNodes(b, ctx))))];
      }
      if (classes.includes("pagebreak")) return [schema.nodes.page_break.create()];
      // (the author block, made from Document Info again; a co-author table that came back is read by pandoc_io.py)
      if (classes.includes("prose-authors") && kvGet(kv || [], "live") === "true") return [schema.nodes.author_block.create()];
      // (the CRediT block, made from the ticks again: its text was the statement as last written. A
      // block whose document came without the ticks (its information lost or edited by hand) keeps
      // that text, as ordinary paragraphs, rather than printing nothing; a Word copy's is the block
      // whatever its information, for Combine to compare with the document's own: pandoc_io.py)
      if (classes.includes("prose-credit") && kvGet(kv || [], "live") === "true") {
        const text = blocks.filter((b) => (b.t === "Para" || b.t === "Plain") && stringify(b.c).trim());
        if (text.length && !ctx.creditPrints && kvGet(kv || [], "from") !== "word") return text.flatMap((b) => blockNodes(b, ctx));
        return [schema.nodes.credit_block.create()];
      }
      if (classes.includes("prose-coauthor-details")) return [];
      if (classes.includes("code-box")) {
        // (a code box with tracked changes or comments in it: its text, the marks kept)
        const inl = blocks.flatMap((b) => (b.t === "Plain" || b.t === "Para" ? b.c : []));
        ctx.codeBox = true;
        const kids = inlineNodes(inl, ctx).flatMap((n) => (n.isText ? [n] : n.type.name === "hard_break" ? [schema.text("\n", n.marks)] : []));
        ctx.codeBox = false;
        return [schema.nodes.code_block.create({ lang: kvGet(kv, "lang") || "" }, kids)];
      }
      // The Supplementary Information, a link to its own file, a data file in it (pandocToDoc puts
      // them at the end, where they go)
      if (classes.includes("supplement")) {
        const inner = blocks.flatMap((b) => blockNodes(b, ctx)).flatMap((n) => (n.type.name === "supplement" ? n.content.content : [n]))
          .filter((n) => n.type.name !== "supplement_link");
        return [schema.nodes.supplement.create(null, ensurePara(inner))];
      }
      if (classes.includes("supplement-link")) {
        const kvs = Object.fromEntries(kv || []);
        let items = [];
        try { items = JSON.parse(kvs.items || "[]"); } catch { items = []; }
        return [schema.nodes.supplement_link.create({ file: kvs.file || "", docId: kvs["doc-id"] || "", items })];
      }
      if (classes.includes("data-file")) {
        const kvs = Object.fromEntries(kv || []);
        const capInlines = blocks.flatMap((b) => (b.t === "Plain" || b.t === "Para" ? b.c : []));
        return [schema.nodes.data_file.create({ id: id || newId("sdata"), asset: kvs.asset || "", name: kvs.name || "",
          bytes: Number(kvs.bytes) || 0, original: kvs.original || "" }, schema.nodes.figcaption.create(null, inlineNodes(capInlines, ctx)))];
      }
      if (id === "refs") return [];
      if ((/^(tbl|stbl)-/.test(id) || classes.includes("prose-table")) && blocks.length && blocks[0].t === "Table"
        && blocks.slice(1).every((b) => b.t === "Div" && b.c[0][1].includes("table-notes"))) {
        let source = null;
        try { source = kvGet(kv, "source") ? JSON.parse(kvGet(kv, "source")) : null; } catch { source = null; }
        return [tableNode(blocks[0], ctx, id, { source, notes: blocks[1] || null, pin: kvGet(kv, "pin") === "true", part: kvGet(kv, "part"), label: kvGet(kv, "own-label") })];
      }
      return blocks.flatMap((b) => blockNodes(b, ctx));
    }
    case "CodeBlock":
      return [schema.nodes.code_block.create({ lang: (el.c[0][1] || [])[0] || "" }, el.c[1] ? schema.text(el.c[1]) : null)];
    case "LineBlock":
      return el.c.map((line) => schema.nodes.paragraph.create(null, inlineNodes(line, ctx)));
    case "DefinitionList":
      return el.c.flatMap(([term, defs]) => [
        schema.nodes.paragraph.create(null, inlineNodes([{ t: "Strong", c: term }], ctx)),
        ...defs.flatMap((blocks) => blocks.flatMap((b) => blockNodes(b, ctx))),
      ]);
    default:
      return [];   // HorizontalRule, RawBlock
  }
}

// A comment on no words (its place only), while a document is read in: a character Word text doesn't use
const NO_WORDS = "\uE000";

// The comments on no words taken out of a document just read in: each such comment's place (anchors.js
// locate, as a detached comment's is saved) in comments[id].at
function placeWordless(doc, comments) {
  const found = [];
  doc.descendants((node, pos) => {
    if (!node.isText) return true;
    for (let i = node.text.indexOf(NO_WORDS); i >= 0; i = node.text.indexOf(NO_WORDS, i + 1)) {
      found.push({ pos: pos + i, ids: node.marks.filter((m) => m.type === schema.marks.comment).map((m) => String(m.attrs.id)) });
    }
    return false;
  });
  if (!found.length) return doc;
  const tr = new Transform(doc);
  for (const f of [...found].reverse()) tr.delete(f.pos, f.pos + 1);
  const spans = commentSpans(tr.doc);
  found.forEach((f, k) => {
    for (const id of f.ids) if (comments[id] && !spans.has(id) && !comments[id].at) comments[id].at = locate(tr.doc, f.pos - k);
  });
  return tr.doc;
}

// A pandoc document as the editor's: {doc, meta, comments (from Word; a comment on no words with its
// place, at: it comes in as a detached comment, comments.js load), nextSuggestion}
export function pandocToDoc(pd) {
  const ctx = { open: new Set(), comments: {}, nextSuggestion: 1 };
  const m = pd.meta || {};
  // (whether the document's information makes a CRediT statement: a block without it keeps its text)
  ctx.creditPrints = creditParagraphs({ authors: fromMetaValue(m.authors) || [], statements: fromMetaValue(m.statements) || {} }, DEFAULT_WORDING).length > 0;
  const content = [];
  if (m.title) {
    const inl = m.title.t === "MetaInlines" ? m.title.c : textToInlines(String(fromMetaValue(m.title) || ""));
    content.push(schema.nodes.title.create(null, inlineNodes(inl, ctx)));
  }
  if (m.abstract) {
    const blocks = m.abstract.t === "MetaBlocks" ? m.abstract.c : [{ t: "Para", c: m.abstract.t === "MetaInlines" ? m.abstract.c : textToInlines(String(fromMetaValue(m.abstract) || "")) }];
    const paras = blocks.flatMap((b) => blockNodes(b, ctx)).filter((n) => n.type.name === "paragraph");
    content.push(schema.nodes.abstract.create(null, ensurePara(paras)));
  }
  // (the Supplementary Information goes last: one, gathering any data files found outside it; a link
  // to its own file when there's nothing of it here)
  const supp = [];
  let suppLink = null;
  for (const b of pd.blocks || []) {
    for (const n of blockNodes(b, ctx)) {
      if (n.type.name === "supplement") supp.push(...n.content.content);
      else if (n.type.name === "data_file") supp.push(n);
      else if (n.type.name === "supplement_link") suppLink = suppLink || n;
      else content.push(n);
    }
  }
  if (!content.some((n) => n.type.name !== "title" && n.type.name !== "abstract") && !supp.length) content.push(schema.nodes.paragraph.create());
  if (supp.length) content.push(schema.nodes.supplement.create(null, supp));
  else if (suppLink) content.push(suppLink);
  const meta = {};
  for (const [k, v] of Object.entries(m)) if (k !== "title" && k !== "abstract") meta[k] = fromMetaValue(v);
  // Word's single author field becomes prose's author list
  if (meta.author && !meta.authors) {
    const names = Array.isArray(meta.author) ? meta.author : [meta.author];
    meta.authors = names.filter(Boolean).map((n) => {
      const parts = String(n).trim().split(/\s+/);
      return { given: parts.slice(0, -1).join(" "), family: parts[parts.length - 1] || "" };
    });
    delete meta.author;
  }
  // (who contributed equally, read from a LaTeX manuscript's author commands: prose/latexin.py
  // equal_authors, [[names]]: each group Document Info's "Contributed equally" 1, 2…)
  if (Array.isArray(meta["prose-equal"])) {
    if (Array.isArray(meta.authors)) {
      const fold = (s) => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      let n = 0;
      for (const names of meta["prose-equal"]) {
        const who = (Array.isArray(names) ? names : []).map((x) => meta.authors.find((a) => fold(`${a.given || ""} ${a.family || ""}`) === fold(x))).filter(Boolean);
        if (new Set(who).size < 2) continue;
        n++;
        for (const a of who) a.equal = String(n);
      }
    }
    delete meta["prose-equal"];
  }
  const doc = sorted(placeWordless(schema.nodes.doc.createChecked(null, content), ctx.comments));
  return { doc, meta, comments: ctx.comments, nextSuggestion: ctx.nextSuggestion };
}
