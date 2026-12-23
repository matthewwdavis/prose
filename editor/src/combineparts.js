// Combine and what isn't a block's words: whether two versions of a block are the same altogether
// (the citations, cross-references and equations in it, how its words look, a figure's picture, a
// heading's level), and the parts of the document that aren't its text's blocks: its title, its
// abstract and its Supplementary Information, in the document or in a file of its own. What Combine
// can't put into the text is said in its report, never left out unsaid.
// (22 Dec 2026: Combine kept the Supplementary Information as yours without a word, and a citation
// swapped for another, a heading's level, italics and the like weren't noticed at all where a
// block's words were the same. Browser-free: the tests import it.)

import { schema } from "./schema.js";
import { keyOf, contentKey, lookKey } from "./compare.js";
import { samePlaces } from "./combineplaces.js";

const N = schema.nodes;
export const kids = (d) => { const k = []; d.forEach((c) => k.push(c)); return k; };

// What prose works out or looks up by itself: a difference here is no one's change
const OWN = new Set(["id", "original", "sourceSig", "pageId", "altAuto", "panels", "journalCopy", "rel", "path", "stamp", "colspecs", "bytes"]);
const value = (k, v) => JSON.stringify(k === "source" && v ? { ...v, stamp: undefined } : v ?? null);
export const sameValue = (k, a, b) => value(k, a) === value(k, b);

// The settings of a block that differ between two versions of it: ["asset", "level"…]. A Word copy
// has none of prose's (word): only the shape of a table's cells counts
export function attrNews(a, b, word = false) {
  const keys = [...new Set([...Object.keys(a.attrs), ...Object.keys(b.attrs)])];
  return keys.filter((k) => (word ? k === "colspan" || k === "rowspan" : !OWN.has(k)) && !sameValue(k, a.attrs[k], b.attrs[k]));
}
// Those that go with a new picture
export const goesAlong = (keys, t) => (keys.includes("asset") ? [...OWN].filter((k) => k !== "id" && k in t.attrs) : []);

// Two versions of a block, the same: its words and what else is in them, how they look, where they
// appear (combineplaces.js), and the block's own settings
export function unchanged(a, b, word = false) {
  return a.type === b.type && (word || keyOf(a) === keyOf(b)) && samePlaces(a, b) && contentKey(a, word) === contentKey(b, word)
    && !attrNews(a, b, word).length && (word || lookKey(a) === lookKey(b));
}
// Yours as it was sent (nothing tracked in it, nothing changed but how words look)
export const asSent = (b, m, word = false) => b.type === m.type && samePlaces(b, m) && contentKey(b, word) === contentKey(m, word) && !attrNews(b, m, word).length;

// A block's settings, in a sentence
const NAMES = { asset: "its picture", page: "its page", width: "its size", height: "its size", cropTop: "its crop", cropBottom: "its crop", cropLeft: "its crop",
  cropRight: "its crop", autocrop: "its crop", alt: "its alt text", pin: "its position", place: "its position", placeCol: "its position", placePage: "its position",
  part: "what it's numbered as", label: "its label", level: "its level", unnumbered: "whether it's numbered", align: "its alignment", start: "its first number",
  lang: "its language", source: "the file it's linked to", tex: "the equation", name: "its file's name", kind: "what it lists" };
export const settingsText = (keys) => [...new Set(keys.map((k) => NAMES[k] || "its settings"))].join(", ");

// A block, quoted in a note: its words; a table's rows apart; an equation's TeX
export function quoteOf(node) {
  if (node.type === N.math_display) return node.attrs.tex;
  const rows = [];
  node.descendants((n) => {
    if (n.type === N.table_row) { rows.push(kids(n).map((c) => c.textContent.trim()).join(" | ")); return false; }
    if (n.isTextblock) { if (n.textContent.trim()) rows.push(n.textContent.trim()); return false; }
    if (n.type === N.math_display) rows.push(n.attrs.tex);
    return true;
  });
  return node.isTextblock ? node.textContent : rows.join("; ");
}

// The document in its parts: {title, abstract, body, supp (the blocks of its Supplementary
// Information, or null), link (to it, in a file of its own), block (the authors', made from Document Info)}
export function partsOf(doc) {
  const out = { title: null, abstract: null, body: [], supp: null, link: null, block: null };
  for (const c of kids(doc)) {
    if (c.type === N.title) out.title = c;
    else if (c.type === N.abstract) out.abstract = c;
    else if (c.type === N.supplement) out.supp = [...(out.supp || []), ...kids(c)];
    else if (c.type === N.supplement_link) out.link = c;
    else if (c.type === N.author_block) out.block = c;
    else out.body.push(c);
  }
  return out;
}

// A figure, table or equation has one id in the text and another in the Supplementary Information
// (supplement.js), the same but for its beginning
const MOVES = { figure: ["fig", "sfig"], table_figure: ["tbl", "stbl"], math_display: ["eq", "seq"] };
const places = (parts) => {
  const at = new Map();
  for (const where of ["body", "supp"]) for (const n of parts[where] || []) {
    const id = MOVES[n.type.name] && n.attrs.id;
    if (id && id.includes("-")) at.set(`${n.type.name}-${id.slice(id.indexOf("-") + 1)}`, where);
  }
  return at;
};

// Figures, tables and equations you've moved between the text and the Supplementary Information since
// the version was sent: put where yours are in the version and in theirs too, so what they changed in
// one follows it, and a reference of theirs to it is to where it is now
export function followMoves(base, mine, theirs) {
  const yours = places(mine), sent = places(base);
  const moved = new Map([...yours].filter(([k, where]) => sent.has(k) && sent.get(k) !== where));
  if (!moved.size) return [base, theirs];
  const settle = (parts) => {
    const now = places(parts), renamed = new Map(), out = { body: [], supp: [] }, to = { body: [], supp: [] };
    for (const where of ["body", "supp"]) for (const n of parts[where] || []) {
      const id = MOVES[n.type.name] && n.attrs.id;
      const key = id ? `${n.type.name}-${id.slice(id.indexOf("-") + 1)}` : null;
      if (!key || !moved.has(key) || now.get(key) === moved.get(key)) { out[where].push(n); continue; }
      const nid = `${MOVES[n.type.name][moved.get(key) === "supp" ? 1 : 0]}-${id.slice(id.indexOf("-") + 1)}`;
      renamed.set(id, nid);
      to[moved.get(key)].push(n.type.create({ ...n.attrs, id: nid }, n.content, n.marks));
    }
    const follow = (n) => {
      if (n.type === N.xref && renamed.has(n.attrs.target)) return n.type.create({ ...n.attrs, target: renamed.get(n.attrs.target) }, null, n.marks);
      return n.childCount ? n.copy(n.content.constructor.from(kids(n).map(follow))) : n;
    };
    const supp = [...out.supp, ...to.supp];
    return { ...parts, abstract: parts.abstract && follow(parts.abstract), body: [...out.body, ...to.body].map(follow), supp: parts.supp || supp.length ? supp.map(follow) : null };
  };
  return [settle(base), settle(theirs)];
}

// What a list of blocks has that another hadn't, quoted (for a part of theirs that can't go in), and
// whether anything differs at all (their order too)
export function newsOf(was, now, word) {
  return { quotes: now.filter((n) => !was.some((b) => unchanged(b, n, word))).map(quoteOf).filter((q) => q.trim()),
    any: was.length !== now.length || was.some((b, k) => !unchanged(b, now[k], word)) };
}
// (the first of them, up to a page's worth; how many more)
export function quoted(list) {
  let n = 0;
  for (let size = 0; n < list.length && (!n || size + list[n].length < 3000); n++) size += list[n].length;
  return list.length ? ` Theirs: ${list.slice(0, n).map((q) => `“${q}”`).join(" ")}${n < list.length ? ` and ${list.length - n} more passages (Review ▸ Compare shows them all)` : ""}` : "";
}

// The comments of theirs that couldn't go on any words, for the report
export function describeLost(lost, who) {
  if (!lost.length) return "";
  const one = (c) => `${c.author && c.author !== who ? `${c.author}: ` : ""}“${c.text}”${c.on ? ` (on “${c.on}”)` : ""}`;
  return `${lost.length === 1 ? "A comment" : `${lost.length} comments`} from ${who} ${lost.length === 1 ? "is" : "are"} on no words that are in the text now, so not brought in: ${lost.map(one).join("; ")}.`;
}

// What they did to comments of yours besides answering them, for the report: resolved there and open
// here; deleted there. theirs: your comments as their copy has them (combineOne's yours); sent: the
// threads of the version sent, for a prose copy
export function describeYours(theirs, ours, sent, who) {
  const first = (t) => { const m = t && t.thread && t.thread[0]; return m ? `“${m.text}”` : ""; };
  const done = Object.entries(ours).filter(([id, t]) => !t.resolved && theirs[id] && theirs[id].resolved && !(sent && sent[id] && sent[id].resolved));
  const gone = sent ? Object.entries(ours).filter(([id]) => sent[id] && !theirs[id]) : [];
  const say = (list, what) => (list.length ? [`${who} ${what} ${list.length === 1 ? "a comment" : `${list.length} comments`} that ${list.length === 1 ? "is" : "are"} still open here: ${list.map(([, t]) => first(t)).filter(Boolean).join("; ")}.`] : []);
  return [...say(done, "resolved"), ...say(gone.filter(([, t]) => !t.resolved), "deleted")];
}

// The Supplementary Information's own Word file, read back: its blocks as they are in the document
// (blocks: the file's; supp: the document's). Its contents list ("This PDF file includes:") and the
// numbers prose prints before a note's title aren't text, and a data file's legend is the data file's
const LABELLED = /^(?:Supplementary|Supporting|Extended Data|Additional|SI|Text|Note|Movie|Audio|Data(?:set)?|File)\b[^\d:.|]{0,40}S?\d+\s*[:.|]?\s*/i;
const LISTED = /^(?:Supplementary|Supporting|Extended Data|Text|Materials|Figs?\b|Tables?\b|Captions? for|Legends? for|References$|Movies?\b|Data\b)/i;
const drop = (node, from, to) => node.copy(node.content.cut(0, from).append(node.content.cut(to)));
export function fromOwnFile(blocks, supp) {
  const had = new Set(supp.map((n) => n.textContent.trim()));
  const files = supp.filter((n) => n.type === N.data_file);
  const out = [];
  let listing = false, k = 0;
  for (const n of blocks) {
    const text = n.textContent.trim();
    if (n.type === N.paragraph && /^This (?:PDF )?file includes:?$/i.test(text) && !had.has(text)) { listing = true; continue; }
    if (listing && n.type === N.paragraph && text.length < 160 && LISTED.test(text) && !had.has(text)) continue;
    listing = false;
    const label = LABELLED.exec(n.textContent);
    if (label && !had.has(text) && n.type === N.heading) { out.push(drop(n, 0, label[0].length)); continue; }
    if (label && !had.has(text) && n.type === N.paragraph && k < files.length && n.firstChild.marks.some((m) => m.type.name === "strong")) {
      const file = files[k++];
      let legend = drop(n, 0, label[0].length);
      const end = file.attrs.name ? ` (${file.attrs.name})` : "";
      if (end && legend.textContent.endsWith(end)) legend = drop(legend, legend.content.size - end.length, legend.content.size);
      out.push(N.data_file.create(file.attrs, N.figcaption.create(null, legend.content)));
      continue;
    }
    out.push(n);
  }
  return out;
}

// Whether a co-author's copy is the Supplementary Information's file and not the document's: most of
// its text is in the document's supplement and not in its main text (a Word file from Google Docs, or
// a prose file of its own, doesn't say)
export function isSupplementCopy(base, theirs) {
  const b = partsOf(base), t = partsOf(theirs);
  if (!b.supp) return false;
  if (t.supp && !t.body.length) return true;
  const words = (list) => new Set(list.flatMap((n) => { const out = []; n.descendants((c) => { if (c.isTextblock) { out.push(c.textContent.replace(LABELLED, "").trim()); return false; } return true; }); return out; }).filter((x) => x.length > 12));
  const main = words(b.body), supp = words(b.supp);
  let inMain = 0, inSupp = 0;
  for (const x of words(t.body)) { if (main.has(x)) inMain++; if (supp.has(x)) inSupp++; }
  return inSupp > 0 && inSupp > 2 * inMain;
}

// The names and affiliations typed over in a Word copy (they're Document Info's here, not text): what's
// new there, for the report. theirs, sent: Document Info as each has it (meta)
export function authorNews(theirs, sent, who) {
  const list = (v) => (Array.isArray(v) ? v : []);
  const flat = (x) => String(x || "").normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase();
  const names = (m) => list(m && m.authors).map((a) => [a.given, a.family].filter(Boolean).join(" ") || a.name || "").filter(Boolean);
  const places = (m) => list(m && m.affiliations).map((a) => (typeof a === "string" ? a : a.name || "")).filter(Boolean);
  if (!names(theirs).length || !names(sent).length) return "";   // (the file says nothing of them, or nothing's here to compare)
  const out = [];
  for (const [of, what] of [[names, "author"], [places, "affiliation"]]) {
    const here = of(sent), there = of(theirs);
    if (!there.length) continue;
    const a = new Set(here.map(flat)), b = new Set(there.map(flat));
    const added = there.filter((x) => !a.has(flat(x))), gone = here.filter((x) => !b.has(flat(x)));
    if (added.length) out.push(`${what}${added.length === 1 ? "" : "s"} not here: ${added.map((x) => `“${x}”`).join(", ")}`);
    if (gone.length) out.push(`${what}${gone.length === 1 ? "" : "s"} not there: ${gone.map((x) => `“${x}”`).join(", ")}`);
  }
  return out.length ? `The author lines in ${who}’s Word copy are different (${out.join("; ")}): they're Document Info's here, so change them there if ${who} is right.` : "";
}
