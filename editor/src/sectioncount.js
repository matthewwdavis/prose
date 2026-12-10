// The status bar's word count with nothing selected: the part of the document the cursor is in and
// its words, against the journal's limit where it sets one, as Review ▸ Word Count shows them.
// A part is the stretch under a heading of the document's top level (Heading 1) to the next one, or
// the title, the abstract, a figure's legend, a table's caption, a footnote or the Supplementary
// Information. The counts are countParts' (wordcount.js), made once the typing pauses; moving the
// cursor only looks up the part it's in (sectionAt) and words the label (sectionLabel), so it
// follows the cursor at once.
//
//   Introduction: 812 words · 4,950 characters · main text 4,031 of 4,300
//   Abstract: 210 of 200 words · 10 over · 1,312 characters
//   Figure 2 legend: 143 of 250 words · 902 characters
//   Methods: 2,104 of ≈3,000 words · 13,870 characters   (≈: a limit not confirmed from the journal's page)
//   References: 48 of 50 references
//   Title: 14 words · 96 of 150 characters
//   Main text: 6,212 words · 38,950 characters · 4,108 words under this heading   (a heading named Main text)
//   Heading: 9 words · 64 characters · Results: 1,240 words · … · main text 4,031 of 4,300   (the cursor in a heading)
//
// Characters are with spaces, as Word's status bar would show them (Word Count shows both kinds).
// A section whose heading is itself "Main text" shows the main text's count, the same as Word
// Count's Main text row (with Methods where the journal counts them), then its own words: it used
// to show its own count as "Main text: …" beside the main text's, two different main-text counts.

import { kindOf } from "./structure.js";
import { suppLegend, suppTarget } from "./numbering.js";
import { countNodeFull, countTitle, methodsInMain } from "./wordcount.js";
import { against, headingLimits, partsText, titleLimits, titleParts } from "./titlecount.js";

export { against };

const N_FIGURE = "figure", N_TABLE = "table_figure";

// Where the selection is: {kind: "footnote" | "title" | "abstract" | "figure" | "table" |
// "supplement" | "section", ...}. A section: {ordinal (which heading of the top level it's under,
// -1 before the first), name, from, to (its stretch, after its heading)}; the title's and a
// heading's node too (title, heading: their own words and characters are counted as shown)
export function sectionAt(doc, sel) {
  const at = partAt(doc, sel);
  if (!sel.node && sel.$head.parent.type.name === "heading") at.heading = sel.$head.parent;
  if (at.kind === "title" && !sel.node) at.node = sel.$head.parent.type.name === "title" ? sel.$head.parent : null;
  return at;
}

function partAt(doc, sel) {
  if (sel.node && sel.node.type.name === "footnote") return { kind: "footnote", node: sel.node, pos: sel.from };
  const $p = sel.$from;
  for (let d = $p.depth; d >= 1; d--) {
    const n = $p.node(d);
    const t = n.type.name;
    if (t === "footnote") return { kind: "footnote", node: n, pos: $p.before(d) };
    if (t === N_FIGURE || t === N_TABLE) {
      const supp = $p.node(1).type.name === "supplement";
      return { kind: t === N_FIGURE ? "figure" : "table", id: n.attrs.id || "", supp };
    }
    if (t === "title") return { kind: "title" };
    if (t === "abstract") return { kind: "abstract" };
    if (t === "supplement") return { kind: "supplement" };
  }
  // (the heading of the top level at or above the cursor: the top level is the document's first used)
  let top = 9;
  doc.forEach((n) => { if (n.type.name === "heading") top = Math.min(top, n.attrs.level); });
  const at = Math.min($p.index(0), doc.childCount - 1);
  let ordinal = -1, head = -1, from = 0, pos = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const n = doc.child(i);
    if (i > at) break;
    if (n.type.name === "heading" && n.attrs.level === top) { ordinal++; head = i; from = pos + n.nodeSize; }
    pos += n.nodeSize;
  }
  // (its end: the next heading of the top level, or the supplement)
  let to = doc.content.size;
  pos = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const n = doc.child(i);
    if (i > Math.max(at, head) && ((n.type.name === "heading" && n.attrs.level === top) || n.type.name === "supplement" || n.type.name === "supplement_link")) { to = pos; break; }
    pos += n.nodeSize;
  }
  if (head < 0) return { kind: "section", ordinal: -1, name: "", from: 0, to };
  return { kind: "section", ordinal, name: doc.child(head).textContent.trim(), from, to };
}

// (a heading that names the main text itself: "Main text", "Main", "Main body", "Body")
const MAIN_TEXT = /^(?:\d+(?:\.\d+)*\.?\s+)?(?:main(?:\s+(?:text|body))?|body(?:\s+text)?)[\s:.]*$/i;
export const namesMainText = (name) => MAIN_TEXT.test(String(name || "").trim());

// " · 4,950 characters" (with spaces), or nothing before the first count
export const charsText = (ch) => (ch && ch.spaces != null ? ` · ${Number(ch.spaces).toLocaleString()} character${ch.spaces === 1 ? "" : "s"}` : "");

const short = (name) => (name.length > 40 ? `${name.slice(0, 38).trimEnd()}…` : name) || "Untitled section";

// The status bar's label for where the cursor is: {text, over (what it shows is over its limit),
// shown (the parts it shows, by countParts' keys)}. counts: countParts' (null before the first
// count); limits: limitsFor's; o: {doc, rules (the journal's main-text rules), journal (its name),
// nums (numbering.js computeNumbers, for the figures' and footnotes' numbers), how (how citations
// count, for a footnote or keywords counted here), over (overLimits': the parts over)}
export function sectionLabel(at, counts, limits = {}, o = {}) {
  const c = counts || {};
  const rules = o.rules || {};
  const nums = o.nums || null;
  const shown = [];
  let text, over = false;
  const show = (part, n, lim) => { shown.push(part); if (lim && n > lim.value) over = true; };
  const mainTail = () => {
    const lim = limits.main_text_words;
    show("main", c.main, lim);
    return ` · main text ${against(c.main, lim, "")}`;
  };
  if (at.kind === "title") {
    // (its words and characters as they stand, not the last count's: the same as the badge under it, titlecount.js)
    const n = at.node ? countTitle(at.node) : { words: c.title_words, chars: c.title };
    const lim = titleLimits(limits);
    show("title", n.chars, lim.chars);
    show("title_words", n.words, lim.words);
    text = `Title: ${partsText(titleParts(n, lim))}`;
  } else if (at.kind === "abstract") {
    show("abstract", c.abstract, limits.abstract_words);
    text = `Abstract: ${against(c.abstract, limits.abstract_words)}${charsText(c.chars && c.chars.abstract)}`;
  } else if (at.kind === "figure" || at.kind === "table") {
    const fig = at.kind === "figure";
    const words = c.items ? c.items.get(at.id) : null;
    let name;
    // (one numbered as supplementary or Extended Data: its own label, as its legend shows it)
    const st = nums && nums.kindOf && nums.kindOf.has(at.id) ? suppTarget(at.id, nums) : null;
    if (st) name = `${suppLegend(st[0], st[1])} ${fig ? "legend" : "caption"}`;
    else if (fig && nums && nums.efig && nums.efig.has(at.id)) name = `${suppLegend("extended", nums.efig.get(at.id))} legend`;
    else if (fig && at.supp) name = nums && nums.sfig && nums.sfig.has(at.id) ? `${suppLegend("fig", nums.sfig.get(at.id))} legend` : "Supplementary figure legend";
    else if (fig) name = nums && nums.fig && nums.fig.has(at.id) ? `Figure ${nums.fig.get(at.id)} legend` : "Figure legend";
    else if (at.supp) name = nums && nums.stbl && nums.stbl.has(at.id) ? `${suppLegend("tbl", nums.stbl.get(at.id))} caption` : "Supplementary table caption";
    else name = nums && nums.tbl && nums.tbl.has(at.id) ? `Table ${nums.tbl.get(at.id)} caption` : "Table caption";
    // (the journal's legend limit is for each of the main text's figure legends)
    const lim = fig && !at.supp && !st ? limits.legend_words : null;
    if (lim && words > lim.value) { shown.push("legend"); over = true; }
    text = `${name}: ${against(words, lim)}${charsText(c.itemChars && c.itemChars.get(at.id))}`;
  } else if (at.kind === "footnote") {
    const n = nums && nums.note && nums.note.get(at.pos);
    const fc = countNodeFull(at.node, o.how);
    text = `Footnote${n ? ` ${n}` : ""}: ${against(fc.words)}${charsText(fc.chars)}`;
  } else if (at.kind === "supplement") {
    text = `Supplementary Information: ${against(c.supplement ?? null)}${charsText(c.chars && c.chars.supplement)}`;
  } else {
    // A section: the counted one under the same heading (the same name, the same place among them)
    const s = at.ordinal < 0 ? null : (c.sections || []).filter((x) => x.heading)[at.ordinal];
    const same = s && s.name === at.name ? s : null;
    const words = same ? same.words : null;
    // (in a heading, its own characters lead: the section's are left out, to keep the line short)
    const ch = at.heading ? "" : charsText(same && same.chars);
    const kind = kindOf(at.name);
    const name = short(at.name);
    const mainChars = at.heading ? "" : charsText(c.chars && c.chars.main);
    if (at.ordinal < 0) {
      // (before the first heading, or no headings at all: the main text's count, as Word Count's Main text row)
      show("main", c.main, limits.main_text_words);
      text = `Main text: ${against(c.main, limits.main_text_words)}${mainChars}`;
    } else if (same && same.unused) {
      text = `${name}: ${against(words)}${ch} · not used by ${o.journal || "this journal"}`;
    } else if (namesMainText(at.name) && (!same || same.part === "main")) {
      // (a heading named Main text: the main text's count, as Word Count's row, then this heading's own words)
      show("main", c.main, limits.main_text_words);
      const own = words != null && words !== c.main ? ` · ${Number(words).toLocaleString()} words under this heading` : "";
      text = `Main text: ${against(c.main, limits.main_text_words)}${mainChars}${own}`;
    } else if (kind === "references") {
      show("references", c.references, limits.references);
      text = `${name}: ${against(c.references, limits.references, "references")}`;
    } else if (kind === "keywords") {
      // (the keywords typed under their heading, separated by commas or semicolons)
      const typed = o.doc ? o.doc.textBetween(at.from, at.to, ",").split(/[,;]/).map((x) => x.trim()).filter(Boolean).length : null;
      show("keywords", typed, limits.keywords);
      text = `${name}: ${against(typed, limits.keywords, "keywords")}`;
    } else {
      const part = same ? same.part : "main";
      if (part === "methods" && limits.methods_words) {
        show("methods", words, limits.methods_words);
        text = `${name}: ${against(words, limits.methods_words)}${ch}`;
      } else if (part === "summary" || part === "abstract") {
        const lim = part === "summary" ? limits.summary_words : limits.abstract_words;
        show(part, words, lim);
        text = `${name}: ${against(words, lim)}${ch}`;
      } else if (part === "main" || (part === "methods" && methodsInMain(rules))) {
        text = `${name}: ${against(words)}${ch}${mainTail()}`;
      } else {
        text = `${name}: ${against(words)}${ch}`;
      }
    }
  }
  // (in a heading: its own words and characters first, against a limit only where the journal sets one)
  if (at.heading) {
    const parts = titleParts(countTitle(at.heading), headingLimits(limits));
    if (parts.some((p) => p.over)) over = true;
    text = `Heading: ${partsText(parts)} · ${text}`;
  }
  // (other parts over their limits: how many, as the status bar said before it followed the cursor)
  const others = (o.over || []).filter((x) => !shown.includes(x.part)).length;
  if (others) text += ` · ${others} other part${others === 1 ? "" : "s"} over limit`;
  return { text, over, shown };
}
