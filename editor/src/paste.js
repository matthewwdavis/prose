// Paste from Word, Google Docs and web pages: their HTML made prose's own before the editor reads
// it, so what's pasted keeps its shape:
// - Heading 1–3 become prose's headings (4–6 become Heading 3); Word's heading numbers go
// - Word's lists (paragraphs it draws bullets and numbers on) become lists, nested by level;
//   Google Docs' nested lists go inside their items
// - tables stay tables, the first row as the header, a "Table 1." line just above as the caption
// - pictures become figures at the size they were shown, a "Figure 1." line just below as the
//   caption; the pictures themselves arrive just after (from Word's files, Google's links, or
//   inside the page) and pictures inside a line of text, or Word's equations, are left out
// - Word's equations (their OMML) and a web page's (MathML) become prose's equations: placeholders
//   here, their LaTeX from pandoc just after (app.js fillPastedEquations); $…$, \(…\) and $$…$$ in
//   pasted plain text too (textWithMath)
// - Word's and Google Docs' footnotes become footnotes; super- and subscripts are kept
// - text colours, highlights and backgrounds stay behind (21 Dec 2026: text copied from a dark window
//   came in white on the white page): the words take the Automatic colour. Bold, italic, super- and
//   subscripts, capitals and links are kept
// - what Word's Track Changes deleted is left out, and so are Word's comment marks
// prose's own copies (ProseMirror's) pass through untouched.

import { Slice, Fragment } from "prosemirror-model";

// A pasted equation's placeholder (until pandoc's LaTeX for it arrives): its number in the paste
export const EQ_MARK = (n) => `\\text{…}\\vphantom{\\mathrm{peq${n}}}`;
export const EQ_RE = /\\vphantom\{\\mathrm\{peq(\d+)\}\}$/;

const CAPTION_FIG = /^\s*(?:Supplementary\s+)?Fig(?:ure|\.)?\s*S?\d+[A-Za-z]?\s*[.:|–—]\s*/i;
const CAPTION_TABLE = /^\s*(?:Supplementary\s+)?Table\s+S?\d+[A-Za-z]?\s*[.:|–—]\s*/i;
const MARKER = /^\s*(?:[·•▪◦§o\-–]|\(?(?:\d{1,3}|[ivxlcdm]{1,6}|[a-z])[.)])(?:\s| )+/i;
const INLINE_TALL = 40;   // pictures less tall than this (px) inside a line of text: a symbol or equation

// The size an image was shown at, in CSS pixels (Word's and Google Docs' are at 96 per inch)
function cssPx(v) {
  const m = /^([\d.]+)\s*(px|pt|in|cm|mm)?$/i.exec(String(v || "").trim());
  if (!m) return null;
  const n = parseFloat(m[1]);
  return { px: n, pt: n * 96 / 72, in: n * 96, cm: n * 96 / 2.54, mm: n * 96 / 25.4 }[(m[2] || "px").toLowerCase()];
}
const pxToMm = (px) => (px ? Math.round(px * 25.4 / 96 * 100) / 100 : 0);

// Remove the start of an element's text matched by re (across its text nodes); true if it matched
function stripLead(el, re) {
  const walk = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let text = "";
  while (walk.nextNode() && text.length < 200) { nodes.push(walk.currentNode); text += walk.currentNode.data; }
  const m = re.exec(text);
  if (!m) return false;
  let n = m[0].length;
  for (const t of nodes) {
    if (n <= 0) break;
    const k = Math.min(n, t.data.length);
    t.data = t.data.slice(k);
    n -= k;
  }
  return true;
}

function unwrap(el) {
  el.replaceWith(...el.childNodes);
}

function rename(doc, el, tag) {
  const n = doc.createElement(tag);
  for (const a of el.attributes) if (["colspan", "rowspan", "style", "start", "class"].includes(a.name)) n.setAttribute(a.name, a.value);
  while (el.firstChild) n.appendChild(el.firstChild);
  el.replaceWith(n);
  return n;
}

const textOf = (el) => (el.textContent || "").replace(/ /g, " ").trim();

// Word's list paragraphs: their level, whether numbered, and the number they start at
function listInfo(p) {
  const style = p.getAttribute("style") || "";
  const level = Number((/level(\d+)/i.exec(style) || [])[1] || 1);
  let marker = "";
  const ignore = p.querySelector('[style*="mso-list:ignore" i], [style*="mso-list: ignore" i]');
  if (ignore) {
    marker = textOf(ignore);
    ignore.remove();
  } else {
    const m = MARKER.exec(p.textContent || "");
    if (m) { marker = m[0].trim(); stripLead(p, MARKER); }
  }
  const ordered = /^\(?(\d{1,3}|[ivxlcdm]{1,6}|[a-z])[.)]$/i.test(marker);
  const start = ordered && /^\(?\d+/.test(marker) ? parseInt(marker.replace("(", ""), 10) : 1;
  return { level, ordered, start };
}

function buildList(doc, run) {
  let root = null;
  const stack = [];   // [{level, list}]
  for (const p of run) {
    const { level, ordered, start } = listInfo(p);
    while (stack.length && stack[stack.length - 1].level > level) stack.pop();
    let top = stack[stack.length - 1];
    if (!top || top.level < level) {
      const list = doc.createElement(ordered ? "ol" : "ul");
      if (ordered && start > 1) list.setAttribute("start", String(start));
      if (top) {
        const li = top.list.lastElementChild || top.list.appendChild(doc.createElement("li"));
        li.appendChild(list);
      } else root = list;
      top = { level, list };
      stack.push(top);
    }
    const li = doc.createElement("li");
    const para = doc.createElement("p");
    while (p.firstChild) para.appendChild(p.firstChild);
    li.appendChild(para);
    top.list.appendChild(li);
  }
  return root;
}

// The block an element sits in, for a table's caption above: the table, or a wrapper holding only it
function outerOf(el) {
  let o = el;
  while (o.parentElement && o.parentElement.tagName === "DIV" && o.parentElement.children.length === 1 && !textOf(o.parentElement).replace(textOf(o), "").trim()) o = o.parentElement;
  return o;
}

// The tidy itself: {html, pictures: [{id, src, width, height}] (placeholders' ids), paperpile:
// how many Paperpile citation links, skipped: {inline, equations, other}}. html unchanged when
// it's prose's own.
export function tidyPastedHTML(html) {
  const result = { html, pictures: [], equations: [], paperpile: 0, skipped: { inline: 0, equations: 0, other: 0 }, foreign: false };
  if (!html || /data-pm-slice/.test(html)) return result;
  result.foreign = true;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const body = doc.body;
  const word = /urn:schemas-microsoft-com:office|class=["']?Mso|mso-[a-z]/i.test(html);

  // 1. Word's equations: the picture drawn for each (after its own markup, in a comment) is marked
  const comments = [];
  const cw = doc.createTreeWalker(body, NodeFilter.SHOW_COMMENT);
  while (cw.nextNode()) comments.push(cw.currentNode);
  // (each an equation of prose's in its place, its LaTeX from pandoc after: app.js)
  const placeholder = (n) => { const s = doc.createElement("span"); s.className = "math-inline"; s.dataset.tex = EQ_MARK(n); return s; };
  for (const c of comments) {
    if (!/msEquation|<m:oMath/i.test(c.data)) continue;
    const omml = /<m:oMath/i.test(c.data) ? c.data : null;
    let img = null;
    for (let n = c.nextSibling; n; n = n.nextSibling) {
      img = n.nodeType === 1 ? (n.tagName === "IMG" ? n : n.querySelector("img")) : null;
      if (img) break;
    }
    if (!omml) { if (img) img.dataset.equation = "1"; continue; }
    const id = result.equations.length;
    result.equations.push({ id, omml, display: /<m:oMathPara/i.test(c.data) });
    if (img) img.replaceWith(placeholder(id));
    else c.parentNode.insertBefore(placeholder(id), c);
  }
  for (const c of comments) c.remove();
  // A web page's equations (MathML), the same way
  for (const m of [...body.getElementsByTagName("math")]) {
    const id = result.equations.length;
    result.equations.push({ id, mathml: m.outerHTML, display: m.getAttribute("display") === "block" });
    m.replaceWith(placeholder(id));
  }
  // 2. What isn't text: styles, scripts, Office's own elements (VML drawings, paragraph marks)
  for (const el of [...body.querySelectorAll("style, script, meta, link, title, xml, template")]) el.remove();
  for (const el of [...body.getElementsByTagName("*")]) {
    const tag = el.tagName.toLowerCase();
    if (!tag.includes(":")) continue;
    if (tag === "o:p" || tag.startsWith("v:") || tag.startsWith("w:") || tag.startsWith("m:")) el.remove();
    else unwrap(el);   // (smart tags around a name or place: the text stays)
  }
  // 3. Track Changes: Word's deletions left out; elsewhere <del> is struck-through text
  if (word) {
    for (const el of [...body.querySelectorAll("del")]) el.remove();
    for (const el of [...body.querySelectorAll("ins")]) unwrap(el);
  } else {
    for (const el of [...body.querySelectorAll("del")]) rename(doc, el, "s");
    for (const el of [...body.querySelectorAll("ins")]) unwrap(el);
  }
  // 4. Word's comments: the marks and the comments' own text go, the commented text stays
  for (const el of [...body.querySelectorAll('.MsoCommentReference, a.msocomanchor, [style*="mso-element:comment-list" i]')]) el.remove();
  for (const el of [...body.querySelectorAll('[style*="mso-comment-reference" i]')]) unwrap(el);
  // 5. Footnotes: Word's (and endnotes), then Google Docs'
  const noteHolders = new Set();
  for (const a of [...body.querySelectorAll('a[href^="#_ftn"], a[href^="#_edn"]')]) {
    const href = a.getAttribute("href");
    if (/^#_(ftn|edn)ref/i.test(href)) continue;
    const note = doc.getElementById(href.slice(2));
    if (!note) { unwrap(a); continue; }
    noteHolders.add(note);
    for (const back of note.querySelectorAll('a[href^="#_ftnref"], a[href^="#_ednref"]')) back.remove();
    const span = doc.createElement("span");
    span.className = "footnote";
    span.innerHTML = [...note.querySelectorAll("p")].map((p) => p.innerHTML.trim()).filter(Boolean).join(" ") || note.innerHTML;
    a.replaceWith(span);
  }
  for (const el of [...body.querySelectorAll('[style*="mso-element:footnote-list" i], [style*="mso-element:endnote-list" i]')]) el.remove();
  for (const el of noteHolders) el.remove();
  for (const a of [...body.querySelectorAll('a[href^="#ftnt"]')]) {
    const href = a.getAttribute("href");
    if (/^#ftnt_ref/i.test(href)) continue;
    const back = doc.getElementById(href.slice(1));
    const holder = back && (back.closest("p") || back.parentElement);
    const ref = a.parentElement && a.parentElement.tagName === "SUP" && a.parentElement.children.length === 1 ? a.parentElement : a;
    if (!holder) { unwrap(a); continue; }
    back.remove();
    const span = doc.createElement("span");
    span.className = "footnote";
    span.innerHTML = holder.innerHTML.replace(/^(\s|&nbsp;)+/, "");
    ref.replaceWith(span);
    const box = holder.parentElement && holder.parentElement.tagName === "DIV" && holder.parentElement.children.length === 1 ? holder.parentElement : holder;
    box.remove();
  }
  // Links within the copied page (Word's table of contents, bookmarks): their text only
  for (const a of [...body.querySelectorAll('a[href^="#"]')]) unwrap(a);
  // 6. Word's lists: runs of list paragraphs become nested lists
  const listParas = new Set([...body.querySelectorAll("p")].filter((p) =>
    /mso-list:\s*l\d+\s+level\d+/i.test(p.getAttribute("style") || "") || /^MsoListParagraph/i.test(p.className)));
  const seen = new Set();
  for (const p of listParas) {
    if (seen.has(p)) continue;
    const run = [p];
    for (let n = p.nextElementSibling; n && listParas.has(n); n = n.nextElementSibling) run.push(n);
    run.forEach((x) => seen.add(x));
    const list = buildList(doc, run);
    p.before(list);
    run.forEach((x) => x.remove());
  }
  // Google Docs' nested lists (a list straight inside a list): inside the item before
  for (const inner of [...body.querySelectorAll("ul > ul, ul > ol, ol > ul, ol > ol")]) {
    const prev = inner.previousElementSibling;
    if (prev && prev.tagName === "LI") prev.appendChild(inner);
    else { const li = doc.createElement("li"); inner.before(li); li.appendChild(inner); }
  }
  // 7. Headings: Heading 1 is prose's first level (prose's own h1 is the title); Word's numbers go
  for (const h of [...body.querySelectorAll("h1, h2, h3, h4, h5, h6")]) {
    for (const m of h.querySelectorAll('[style*="mso-list:ignore" i], [style*="mso-list: ignore" i]')) m.remove();
    rename(doc, h, `h${Math.min(Number(h.tagName[1]), 3) + 1}`);
  }
  for (const m of [...body.querySelectorAll('[style*="mso-list:ignore" i], [style*="mso-list: ignore" i]')]) m.remove();
  // 8. Tables: a header row, a caption, in prose's table figure
  for (const t of [...body.querySelectorAll("table")]) {
    if (t.parentElement.closest("table")) continue;
    const rows = [...t.querySelectorAll("tr")].filter((r) => r.closest("table") === t);
    if (rows.length > 1) for (const td of [...rows[0].children].filter((c) => c.tagName === "TD")) rename(doc, td, "th");
    const cap = doc.createElement("div");
    cap.className = "table-caption";
    const outer = outerOf(t);
    const above = outer.previousElementSibling;
    if (above && above.tagName === "P" && (/MsoCaption/i.test(above.className) || CAPTION_TABLE.test(above.textContent || ""))) {
      stripLead(above, CAPTION_TABLE);
      while (above.firstChild) cap.appendChild(above.firstChild);
      above.remove();
    }
    const fig = doc.createElement("div");
    fig.className = "table-figure";
    outer.before(fig);
    fig.append(cap, t);
    if (outer !== t) outer.remove();
  }
  // 9. Pictures: figures (placeholders until each picture arrives), by the paragraph they're in
  const byBlock = new Map();
  for (const img of [...body.querySelectorAll("img")]) {
    const w = cssPx(img.style.width) || cssPx(img.getAttribute("width"));
    const h = cssPx(img.style.height) || cssPx(img.getAttribute("height"));
    if (w && h && w < 8 && h < 8) { img.remove(); continue; }   // (a spacer or a web page's tracking dot)
    if (img.dataset.equation) { result.skipped.equations++; img.remove(); continue; }
    if (img.closest("table, li, h2, h3, h4, .footnote, .table-figure")) { result.skipped.other++; img.remove(); continue; }
    const block = img.closest("p, blockquote") || img;
    if (!byBlock.has(block)) byBlock.set(block, []);
    byBlock.get(block).push({ img, w, h });
  }
  for (const [block, list] of byBlock) {
    const text = block === list[0].img ? "" : textOf(block);
    const figs = [];
    for (const { img, w, h } of list) {
      if (text && (h || 0) < INLINE_TALL) { result.skipped.inline++; img.remove(); continue; }
      const id = `paste-${Math.random().toString(36).slice(2, 10)}`;
      const f = doc.createElement("figure");
      f.className = "prose-figure";
      f.setAttribute("data-id", id);
      f.setAttribute("data-width", String(pxToMm(w)));
      f.setAttribute("data-height", String(pxToMm(h)));
      f.appendChild(doc.createElement("figcaption"));
      result.pictures.push({ id, src: img.getAttribute("src") || "", width: pxToMm(w), height: pxToMm(h) });
      figs.push(f);
      if (block !== img) img.remove();
    }
    if (!figs.length) continue;
    if (block === list[0].img) block.replaceWith(...figs);
    else if (text) block.after(...figs);
    else block.replaceWith(...figs);
    // The caption: Word's Caption style, or a "Figure 1." / "Fig. 1 |" line, just below
    const last = figs[figs.length - 1];
    const below = last.nextElementSibling;
    if (below && below.tagName === "P" && (/MsoCaption/i.test(below.className) || CAPTION_FIG.test(below.textContent || ""))) {
      stripLead(below, CAPTION_FIG);
      const cap = last.querySelector("figcaption");
      while (below.firstChild) cap.appendChild(below.firstChild);
      below.remove();
    }
  }
  // 10. Links: Google Docs underlines a link's text itself, and both colour it (prose shows links as links)
  for (const el of body.querySelectorAll("a[href] [style], a[href][style]")) {
    el.style.removeProperty("text-decoration");
    el.style.removeProperty("text-decoration-line");
    el.style.removeProperty("color");
  }
  // 10b. Colours: none come in, whatever they were on (a run, a paragraph, the page itself). An
  // element's own style isn't read by the editor (schema.js), but prose's marks for them are, and
  // <mark>: a web page's, or prose's copied some other way than from its text
  for (const el of [...body.querySelectorAll("mark")]) unwrap(el);
  for (const el of [body, ...body.querySelectorAll("[style], [color], [bgcolor], [data-fc], [data-hl]")]) {
    for (const p of ["color", "background", "background-color", "background-image", "-webkit-text-fill-color", "caret-color"]) el.style?.removeProperty(p);
    for (const a of ["color", "bgcolor", "data-fc", "data-hl"]) el.removeAttribute(a);
  }
  // Capitals given to words: the editor's own mark
  for (const el of [...body.querySelectorAll("span[style], font[style]")]) {
    const style = el.getAttribute("style") || "";
    if (!/text-transform:\s*uppercase/i.test(style)) continue;
    const w = doc.createElement("span");
    w.setAttribute("data-caps", "true");
    while (el.firstChild) w.appendChild(el.firstChild);
    el.appendChild(w);
  }
  result.paperpile = body.querySelectorAll('a[href*="paperpile.com/c/"]').length;
  // 11. Empty lines: Google Docs' <br> between paragraphs, Word's &nbsp; paragraphs
  for (const br of [...body.querySelectorAll("br")]) {
    const parent = br.parentElement;
    if (parent === body || (parent.tagName === "B" && /^docs-internal-guid/.test(parent.id || ""))) br.replaceWith(doc.createElement("p"));
  }
  for (const p of body.querySelectorAll("p")) if (!textOf(p) && !p.querySelector("img, figure, span.footnote")) p.textContent = "";
  result.html = body.innerHTML;
  return result;
}

// Plain text with LaTeX in it ($x^2$, \(x^2\), and $$…$$ or \[…\] on a line of their own) pasted as
// prose's equations; null when there's none (the editor's own way then). A $ before a number or a
// space isn't one ($5 and $10)
const TEX_INLINE = /\$\$([^$]+?)\$\$|\\\(([\s\S]+?)\\\)|\$(?![\s\d])((?:[^$\n\\]|\\.)*?)(?<![\s\\])\$/g;
const looksTex = (t) => /[\\^_{}]/.test(t) || /^[A-Za-z]$/.test(t.trim());
export function textWithMath(text, schema) {
  if (!/\$|\\\(|\\\[/.test(text)) return null;
  const N = schema.nodes;
  let found = false;
  const nodes = [];
  for (const line of text.split(/\r\n?|\n/)) {
    const block = /^\s*(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])\s*$/.exec(line);
    if (block) { nodes.push(N.math_display.create({ tex: (block[1] || block[2]).trim() })); found = true; continue; }
    const parts = [];
    let last = 0;
    for (const m of line.matchAll(TEX_INLINE)) {
      const tex = (m[1] ?? m[2] ?? m[3] ?? "").trim();
      if (!tex || (m[3] !== undefined && !looksTex(tex))) continue;
      if (m.index > last) parts.push(schema.text(line.slice(last, m.index)));
      parts.push(N.math_inline.create({ tex }));
      last = m.index + m[0].length;
      found = true;
    }
    if (last < line.length) parts.push(schema.text(line.slice(last)));
    nodes.push(N.paragraph.create(null, parts));
  }
  if (!found) return null;
  const isPara = (n) => n.type === N.paragraph;
  return new Slice(Fragment.from(nodes), isPara(nodes[0]) ? 1 : 0, isPara(nodes[nodes.length - 1]) ? 1 : 0);
}
