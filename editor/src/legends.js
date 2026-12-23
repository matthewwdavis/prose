// Legends in the journal's way (prose/journals.py LEGENDS): a figure legend's panel letters as the
// journal writes them (Nature's **a**, Cell's **(A)**, Science's (**A**), OUP's a), PNAS's (*A*)…),
// restyled as you type (Backspace straight after puts back what was typed), on paste, when you switch
// journals and from Check for Submission's Fix; and its title, the legend's first sentence, shown bold
// and on a line of its own where the journal prints it so (decorations only: the document keeps one
// run of text, and the filter prints the title from the Span pandoc.js puts round it).
//
// A panel letter is recognised only where a panel's description starts (the legend's start, after its
// title, or after a "." or ";"), and only when the letters run in order from a/A, at least two of them,
// or are bold already: "A total of", "a priori" and "B cells were" are left alone. A bare letter
// ("a The…") counts only when bold, and "A." only before a capital (not "A. thaliana").
// (Browser-free: the tests import it.)

import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { closeHistory, undo } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { straightAfter } from "./turns.js";

const N = schema.nodes, M = schema.marks;
const OBJ = "￼";   // (anything that isn't plain text)

// The journal's legends, as the editor uses them (null fields: General's)
export const DEFAULT_LEGENDS = { sep: ".", title: { bold: true, line: false }, panels: { open: "(", close: ")", bold: null, italic: false, case: "upper", newline: false }, scale: 0.9 };
export const legendStyle = { spec: DEFAULT_LEGENDS };
// (what follows the journal's legends: live panel labels redrawn, panels.js)
const styleListeners = new Set();
export const onLegendStyle = (fn) => { styleListeners.add(fn); return () => styleListeners.delete(fn); };
export function setLegendStyle(spec) {
  legendStyle.spec = spec ? { ...DEFAULT_LEGENDS, ...spec, title: { ...DEFAULT_LEGENDS.title, ...(spec.title || {}) }, panels: { ...DEFAULT_LEGENDS.panels, ...(spec.panels || {}) } } : DEFAULT_LEGENDS;
  for (const fn of styleListeners) { try { fn(legendStyle.spec); } catch { /* (a view gone) */ } }
  return legendStyle.spec;
}
// What follows a legend's number: "Fig. 1 | ", "Figure 1. ", "Fig. 1 "
export const legendEnd = (spec = legendStyle.spec) => `${spec.sep || ""} `;
// A table's caption, measured apart in the journal's print (LEGENDS "table"): "Table 1 | ", "Table 1. ",
// "Table 1 ", and its title's look; else the figure legends'
export const tableSpec = (spec = legendStyle.spec) => ({ sep: spec.table?.sep ?? spec.sep, title: { ...spec.title, ...(spec.table?.title || {}) } });
export const tableEnd = (spec = legendStyle.spec) => `${tableSpec(spec).sep || ""} `;
// Where each panel's description starts after the title (positions in the legend's text): a line of
// its own there where the journal prints each panel so (panels.newline), on screen and in the exports
export function panelStarts(block) {
  const { s, tokens, titleEnd: end } = legendParts(block);
  const first = firstText(s, 0);
  return tokens.map((t) => t.start).filter((at) => at > first && at >= end);
}

// ---------------------------------------------------------------------------------------------
// 1. A legend's text, one character per position (anything not plain text as OBJ), with each
// character's bold and italic
export function legendText(block) {
  let s = "";
  const bold = [], italic = [];
  block.forEach((child) => {
    if (child.isText) {
      const skip = child.marks.some((m) => m.type === M.code || m.type === M.link || m.type.name === "deletion");
      const b = child.marks.some((m) => m.type === M.strong), i = child.marks.some((m) => m.type === M.em);
      s += skip ? OBJ.repeat(child.text.length) : child.text;
      for (let k = 0; k < child.text.length; k++) { bold.push(b); italic.push(i); }
    } else {
      s += OBJ.repeat(child.nodeSize);
      for (let k = 0; k < child.nodeSize; k++) { bold.push(false); italic.push(false); }
    }
  });
  return { s, bold, italic };
}

// The title's end: after the legend's first sentence and the spaces after it (0: no title, the legend
// starts with a panel letter). Abbreviations and initials don't end it (et al., e.g., Fig., A. thaliana).
const ABBREV = /(?:^|[\s(])(?:et al|e\.g|i\.e|cf|vs|ca|approx|Fig|Figs|Ref|Refs|Eq|Eqs|No|Nos|sp|spp|subsp|var|cv|Dr|St|resp|incl|min|max|Suppl|Supp)$/i;
function titleEnd(s, tokens) {
  if (tokens.length && tokens[0].start === firstText(s, 0)) return 0;
  // (a title typed without its full stop ends where the first panel letter starts: "… Syndrome **a**, …")
  const end = sentenceEnd(s, tokens);
  return tokens.length && tokens[0].start < end ? tokens[0].start : end;
}
function sentenceEnd(s, tokens) {
  for (const m of s.matchAll(/[.?!](?=[\s ]+|$)/g)) {
    const at = m.index;
    const before = s.slice(0, at);
    if (ABBREV.test(before) || /(?:^|[\s(])[A-Za-z]$/.test(before) || /\d$/.test(before) && /^\.\d/.test(s.slice(at))) continue;
    let end = at + 1;
    while (end < s.length && /[\s ]/.test(s[end])) end++;
    // (a sentence goes on after a lower-case word, unless a panel letter starts there)
    if (end < s.length && /[a-z]/.test(s[end]) && !tokens.some((t) => t.start === end)) continue;
    return end;
  }
  return s.replace(/[\s ]+$/, "").length;
}
const firstText = (s, i) => { while (i < s.length && /[\s ]/.test(s[i])) i++; return i; };

// 2. The panel letters: where each one is and what it says ({start, end, letters: [codes], case,
// bold: every letter bold already, form})
const GROUP = (L) => `${L}(?:\\s?[–-]\\s?${L}|(?:,\\s?|\\s(?:and|&)\\s)${L})*`;
// (what closes a panel letter: a bracket, a comma, a full stop, a colon, or a bar, "a |")
const CLOSE = "\\)|,|\\.|:|\\s?\\|";
const TOKEN = { lower: new RegExp(`(\\()?(${GROUP("[a-z]")})(${CLOSE})?(?=[\\s\\u00A0]|$)`, "y"), upper: new RegExp(`(\\()?(${GROUP("[A-Z]")})(${CLOSE})?(?=[\\s\\u00A0]|$)`, "y") };
// A sub-panel's label: a panel's letter with a numeral after it, as its figure prints it: a(i), Aii,
// b2, c′ (Science's primes)
export const SUB = "\\((?:[ivx]{1,4}|\\d{1,2})\\)|[ivx]{1,4}|\\d{1,2}|[′″‴']";
const SUBTOKEN = { lower: new RegExp(`(\\()?([a-z])(${SUB})(${CLOSE})?(?=[\\s\\u00A0]|$)`, "y"), upper: new RegExp(`(\\()?([A-Z])(${SUB})(${CLOSE})?(?=[\\s\\u00A0]|$)`, "y") };

// One letter with what closes it, "a,", "a)" ("a," of "a, b cells")
const SINGLE = { lower: new RegExp(`([a-z])(${CLOSE})(?=[\\s\\u00A0])`, "y"), upper: new RegExp(`([A-Z])(${CLOSE})(?=[\\s\\u00A0])`, "y") };
function singleAt(s, bold, at, kase) {
  const re = SINGLE[kase];
  re.lastIndex = at;
  const m = re.exec(s);
  if (!m || (m[2] === "." && !/^[\s\u00A0]+[A-Z0-9(]/.test(s.slice(re.lastIndex)))) return null;
  return { start: at, end: re.lastIndex, letters: [m[1].toLowerCase().charCodeAt(0) - 97], case: kase, bold: !!bold[at], letterAt: [at], range: false, open: "", close: m[2], group: m[1] };
}

function tokenAt(s, bold, at) {
  // (a sub-panel's label first: "a(ii)," is one label, not "a" then "(ii)")
  for (const kase of ["lower", "upper"]) {
    const re = SUBTOKEN[kase];
    re.lastIndex = at;
    const m = re.exec(s);
    if (!m) continue;
    const [whole, open, letter, sub, close] = m;
    if (open && close !== ")") continue;
    if (/^[ivx]+$/i.test(letter + sub.replace(/[()]/g, ""))) continue;   // ("(ii)", "iv": a numeral alone)
    const gStart = at + (open ? 1 : 0);
    const allBold = !!bold[gStart];
    if (!open && !close && !allBold) continue;
    if (close === "." && !/^[\s\u00A0]+[A-Z0-9(]/.test(s.slice(at + whole.length))) continue;
    return { start: at, end: at + whole.length, letters: [letter.toLowerCase().charCodeAt(0) - 97], case: kase, bold: allBold, letterAt: [gStart],
      range: false, open: open || "", close: close || "", group: letter + sub, sub };
  }
  for (const kase of ["lower", "upper"]) {
    const re = TOKEN[kase];
    re.lastIndex = at;
    const m = re.exec(s);
    if (!m) continue;
    const [whole, open, group, close] = m;
    if (open && close !== ")") continue;
    const gStart = at + (open ? 1 : 0);
    // (each letter's place, and the letters: a range a–c counts a, b and c)
    const parts = group.split(/(\s?[–-]\s?|,\s?|\s(?:and|&)\s)/);
    const letterAt = [], codes = [];
    let off = 0;
    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 0) {
        letterAt.push(gStart + off);
        const c = parts[i].toLowerCase().charCodeAt(0) - 97;
        if (i && /[–-]/.test(parts[i - 1]) && codes.length) for (let k = codes[codes.length - 1] + 1; k < c; k++) codes.push(k);
        codes.push(c);
      }
      off += parts[i].length;
    }
    const allBold = letterAt.every((i) => bold[i]);
    // (several letters only as a label writes them, "a, b," or "(a, b)": in "a, b cells" and "a, a new"
    // the label is "a,", the rest its description)
    if (!open && parts.length > 1 && ((!close && !allBold) || codes.some((c, i) => i && c <= codes[i - 1]))) {
      const one = singleAt(s, bold, at, kase);
      if (one) return one;
      continue;
    }
    // (a bare letter only when bold; "A." only before a capital or a digit)
    if (!open && !close && !allBold) continue;
    if (close === "." && !/^[\s\u00A0]+[A-Z0-9(]/.test(s.slice(at + whole.length))) continue;
    const range = parts.length === 3 && /[–-]/.test(parts[1]);
    return { start: at, end: at + whole.length, letters: codes, case: kase, bold: allBold, letterAt, range, open: open || "", close: close || "", group };
  }
  return null;
}

// Where a panel's description can start: the legend's start, after a "." or ";" (or anything not text);
// and a bold "a"/"A" after a word that isn't bold, where the title before it lacks its full stop
function candidates(s, bold = []) {
  const out = [firstText(s, 0)];
  for (const m of s.matchAll(/[.;￼][\s ]*/g)) {
    const at = m.index + m[0].length;
    if (at > out[out.length - 1] && at < s.length && (m[0].length > 1 || s[m.index] === OBJ)) out.push(at);
  }
  for (const m of s.matchAll(/(?<=[^\s ][\s ]+)\(?[aA](?=[,):.]?(?:[\s ]|$))/g)) {
    const at = m.index, letter = at + (s[at] === "(" ? 1 : 0);
    let prev = at - 1;
    while (prev >= 0 && /[\s ]/.test(s[prev])) prev--;
    if (bold[letter] && !bold[prev] && !out.includes(at)) out.push(at);
  }
  // (and an "a," or "(a)" where a title without its full stop runs straight into it, bold like the
  // title: "… Leaf Area Syndrome **a**, Timeline"; it counts only if b and on follow it, panelTokens)
  const weak = new Set();
  for (const m of s.matchAll(/(?<=[^\s\u00A0][\s\u00A0]+)(?:[aA],|\([aA]\))(?=[\s\u00A0])/g)) {
    if (bold[m.index + (s[m.index] === "(" ? 1 : 0)] && !out.includes(m.index)) { out.push(m.index); weak.add(m.index); }
  }
  out.weak = weak;
  return out.sort((a, b) => a - b);
}

// (live: how many live labels the legend has besides, panels.js: a lone typed letter among them counts)
export function panelTokens(s, bold, live = 0) {
  const found = [];
  const cands = candidates(s, bold);
  for (const at of cands) {
    const t = tokenAt(s, bold, at);
    // (one found inside a bold title only as itself, "a,", with more panels after it)
    if (t && cands.weak.has(at) && (t.letters.length > 1 || !/^\(?[aA][,)]$/.test(s.slice(t.start, t.end)))) continue;
    if (t) found.push({ ...t, weak: cands.weak.has(at) });
  }
  // In order from a/A, in one case; or bold already
  const run = [];
  let next = 0, kase = null;
  for (const t of found) {
    if (kase && t.case !== kase) continue;
    if (!run.length ? t.letters[0] !== 0 : t.letters[0] < next - (t.sub ? 1 : 0)) continue;
    if (t.letters.some((c, i) => i && c <= t.letters[i - 1])) continue;
    run.push(t);
    kase = t.case;
    next = t.letters[t.letters.length - 1] + 1;
  }
  if (run.length === 1 && run[0].weak && !live) run.length = 0;
  // (a lone letter only when bold already: "A total of" is a sentence)
  const letters = new Set(run.flatMap((t) => t.letters));
  return letters.size >= 2 || (live && run.length) ? run : run.filter((t) => t.bold);
}

// A legend's parts: its title's end and its panel letters, the live panel labels among them
// ({node: true}: panels.js), in order
export function legendParts(block) {
  const { s, bold, italic } = legendText(block);
  let liveCount = 0;
  block.forEach((child) => { if (child.type === N.panel_label) liveCount++; });
  const tokens = panelTokens(s, bold, liveCount);
  const live = [];
  block.forEach((child, offset) => {
    // (one taken out by hand, legendlabels.js: as if not there)
    if (child.type !== N.panel_label || child.attrs.off || child.marks.some((m) => m.type.name === "deletion")) return;
    const { letters, range } = lettersOf(child.attrs.letters);
    live.push({ start: offset, end: offset + 1, letters, range, case: (legendStyle.spec.panels || {}).case || "upper", bold: true, node: true, sub: child.attrs.sub || "" });
  });
  const all = live.length ? [...tokens, ...live].sort((a, b) => a.start - b.start) : tokens;
  return { s, bold, italic, tokens: all, titleEnd: titleEnd(s, all) };
}

// A live label's letters ("a", "a-c", "a,b") as letter numbers (0 for a), and whether a range
export function lettersOf(text) {
  const t = String(text || "a").toLowerCase();
  const code = (c) => c.charCodeAt(0) - 97;
  const r = /^([a-z])[-–]([a-z])$/.exec(t);
  if (r) {
    const out = [];
    for (let c = code(r[1]); c <= code(r[2]); c++) out.push(c);
    return { letters: out, range: true };
  }
  return { letters: t.split(/[,\s]+/).filter((x) => /^[a-z]$/.test(x)).map(code), range: false };
}

// Where a legend's title ends (its last character, the spaces after it left out; 0: none)
export function legendTitleEnd(block) {
  if (!block || !block.content.size) return 0;
  const { s, tokens } = legendParts(block);
  let end = titleEnd(s, tokens);
  while (end > 0 && /[\s\u00A0]/.test(s[end - 1])) end--;
  return end;
}

// 3. A panel letter in the journal's way: the pieces to write ({text, bold, italic})
export function panelPieces(t, spec) {
  const p = spec.panels;
  const up = (p.case || "upper") === "upper";
  const ch = (c) => String.fromCharCode((up ? 65 : 97) + c);
  const letter = (c) => ({ text: ch(c), bold: p.bold === "letter" || p.bold === "all", italic: !!p.italic });
  const punct = (text) => ({ text, bold: p.bold === "all", italic: false });
  const out = [];
  if (p.open) out.push(punct(p.open));
  const L = t.letters;
  // (a sub-panel's numeral after its letter, as the figure prints it; inside the journal's own
  // brackets without its own: Cell's (Ai))
  const sub = t.sub ? (p.open === "(" ? String(t.sub).replace(/^\((.*)\)$/, "$1") : String(t.sub)) : "";
  if (sub && L.length === 1) {
    out.push({ ...letter(L[0]), text: ch(L[0]) + sub });
  } else if (t.range && L.length >= 2) {
    out.push(letter(L[0]), punct("–"), letter(L[L.length - 1]));
  } else {
    // (several: Nature's a,b, closed up; else "A and B")
    const join = p.close === "," && !p.open ? "," : " and ";
    L.forEach((c, i) => { if (i) out.push(punct(i === L.length - 1 ? join : join === "," ? "," : ", ")); out.push(letter(c)); });
    if (L.length > 2 && join !== ",") for (let i = 1; i < out.length; i++) if (out[i].text === ", " && i === out.length - 2) out[i].text = " and ";
  }
  if (p.close) out.push(punct(p.close));
  // (merge neighbours that look alike)
  const merged = [];
  for (const x of out) {
    const last = merged[merged.length - 1];
    if (last && last.bold === x.bold && last.italic === x.italic) last.text += x.text;
    else merged.push({ ...x });
  }
  return merged;
}

// Whether a token is written as the pieces say already (text, bold and italic)
function sameAs(s, bold, italic, t, pieces) {
  const text = pieces.map((x) => x.text).join("");
  if (s.slice(t.start, t.end) !== text) return false;
  let i = t.start;
  for (const x of pieces) {
    for (let k = 0; k < x.text.length; k++, i++) {
      if (bold[i] !== x.bold) return false;
      if (/[A-Za-z]/.test(x.text[k]) && italic[i] !== x.italic) return false;
    }
  }
  return true;
}

// 4. The document: each figure legend's panel letters not in the journal's way, as fixes
// ({from, to, pieces}), only those in [from, to]
export function planLegends(doc, spec, { from = 0, to = doc.content.size } = {}) {
  if (!spec || !spec.panels) return [];
  const fixes = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type === N.figure) {
      const cap = node.firstChild;
      if (!cap || cap.type !== N.figcaption) return false;
      const start = pos + 2;
      const { s, bold, italic, tokens } = legendParts(cap);
      for (const t of tokens) {
        if (t.node) continue;   // (a live label: printed in the journal's way already)
        const pieces = panelPieces(t, spec);
        if (sameAs(s, bold, italic, t, pieces)) continue;
        const a = start + t.start, b = start + t.end;
        if (b < from || a > to) continue;
        fixes.push({ from: a, to: b, pieces, legend: pos });
      }
      return false;
    }
    return node.isBlock && !node.isTextblock;
  });
  return fixes;
}

// The fixes made, as one transaction (an undo step of its own, not a tracked change); null: none
export function applyLegends(state, fixes) {
  if (!fixes.length) return null;
  const tr = state.tr;
  for (const f of [...fixes].sort((a, b) => b.from - a.from)) {
    const base = (tr.doc.nodeAt(f.from) || {}).marks || [];
    const nodes = f.pieces.map((p) => {
      let marks = M.strong.removeFromSet(M.em.removeFromSet(base));
      if (p.bold) marks = M.strong.create().addToSet(marks);
      if (p.italic) marks = M.em.create().addToSet(marks);
      return schema.text(p.text, marks);
    });
    tr.replaceWith(f.from, f.to, nodes);
  }
  if (!tr.docChanged) return null;
  closeHistory(tr);
  tr.setMeta(suggestChangesKey, { skip: true });
  return tr;
}

export function fixLegends(state, spec, opts = {}) {
  return applyLegends(state, planLegends(state.doc, spec, opts));
}

// What the fixes amount to: "6 panel letters in 2 legends"
export function describeLegends(fixes) {
  const n = fixes.length, legends = new Set(fixes.map((f) => f.legend)).size;
  return `${n} panel letter${n === 1 ? "" : "s"} in ${legends} legend${legends === 1 ? "" : "s"}`;
}

// How the journal writes panel letters, in words with an example: "a, (bold)"
export function panelExample(spec) {
  return panelPieces({ letters: [0], range: false }, spec).map((x) => x.text).join("");
}

// ---------------------------------------------------------------------------------------------
// 5. The editor: titles shown as the journal prints them, letters restyled as you type and paste
export const legendsKey = new PluginKey("legends");

function titleDecos(doc, spec, from = 0, to = doc.content.size, out = []) {
  const tspec = tableSpec(spec);
  if (!spec.title.bold && !spec.title.line && !tspec.title.bold && !tspec.title.line && !spec.panels?.newline) return out;
  doc.nodesBetween(from, to, (node, pos) => {
    const cap = node.type === N.figure ? node.firstChild : node.type === N.table_figure ? node.firstChild : null;
    if (cap && (cap.type === N.figcaption || cap.type === N.table_caption) && cap.content.size) {
      const start = pos + 2;
      const { s, tokens } = legendParts(cap);
      const fig = node.type === N.figure;
      const title = fig ? spec.title : tspec.title;
      let end = fig ? titleEnd(s, tokens) : titleEnd(s, []);
      let textEnd = end;
      while (textEnd > 0 && /[\s ]/.test(s[textEnd - 1])) textEnd--;
      // (each panel on a line of its own: a break before its letter, not where the title's own break is)
      if (fig && spec.panels?.newline) {
        for (const at of panelStarts(cap)) {
          if (title.line && at === end) continue;
          out.push(Decoration.widget(start + at, () => {
            const br = document.createElement("br");
            br.className = "legend-panel-break";
            return br;
          }, { side: -1, key: `lpb-${at}`, ignoreSelection: true }));
        }
      }
      if (textEnd > 0) {
        if (title.bold) out.push(Decoration.inline(start, start + textEnd, { class: "legend-title" }));
        if (title.line && end < s.length) {
          out.push(Decoration.widget(start + end, () => {
            const br = document.createElement("br");
            br.className = "legend-title-break";
            return br;
          }, { side: -1, key: `ltb-${end}`, ignoreSelection: true }));
        }
      }
      return false;
    }
    return node.isBlock && !node.isTextblock;
  });
  return out;
}

export function legendsPlugin(opts) {
  const spec = () => opts.spec() || DEFAULT_LEGENDS;
  return new Plugin({
    key: legendsKey,
    state: {
      init: (_, state) => ({ decos: DecorationSet.create(state.doc, titleDecos(state.doc, spec())), undoable: null, pasted: null }),
      apply(tr, prev, oldState, newState) {
        let { decos, undoable, pasted } = prev;
        const meta = tr.getMeta(legendsKey);
        if (meta === "style") return { decos: DecorationSet.create(newState.doc, titleDecos(newState.doc, spec())), undoable, pasted };
        if (pasted && tr.docChanged) pasted = { from: tr.mapping.map(pasted.from, -1), to: tr.mapping.map(pasted.to, 1) };
        if (tr.docChanged) {
          // (only the legends the change touched are looked at again: typing stays fast)
          decos = decos.map(tr.mapping, tr.doc);
          const touched = [];
          tr.mapping.maps.forEach((map, i) => map.forEach((a, b, c, d) => {
            const rest = tr.mapping.slice(i + 1);
            touched.push([rest.map(c, -1), rest.map(d, 1)]);
          }));
          for (const [a, b] of touched) {
            const lo = Math.max(0, a), hi = Math.min(newState.doc.content.size, b);
            newState.doc.nodesBetween(lo, hi, (node, pos) => {
              if (node.type === N.figure || node.type === N.table_figure) {
                decos = decos.remove(decos.find(pos, pos + node.nodeSize));
                decos = decos.add(newState.doc, titleDecos(newState.doc, spec(), pos, pos + node.nodeSize));
                return false;
              }
              return node.isBlock && !node.isTextblock;
            });
          }
        }
        if (meta) return { decos, undoable, pasted, ...meta };
        undoable = straightAfter(undoable, tr);
        if ((tr.getMeta("paste") || tr.getMeta("uiEvent") === "drop") && tr.docChanged) pasted = { from: tr.mapping.map(oldState.selection.from, -1), to: newState.selection.to };
        return { decos, undoable, pasted };
      },
    },
    props: {
      decorations(state) { return legendsKey.getState(state).decos; },
      // A character that ends a panel letter ("," ")" "." or a space after it): that letter in the
      // journal's way, a step of its own
      handleTextInput(view, from, to, text) {
        if (!opts.on() || from !== to || !text || text.length > 1) return false;
        const $p = view.state.doc.resolve(from);
        // (or a letter added inside a label, "a–c,": bold as the others, the cursor where it is)
        const adds = /[a-zA-Z]/.test(text) && !!$p.nodeAfter && $p.nodeAfter.isText && /^[),.:]/.test($p.nodeAfter.text)
          && /[a-zA-Z][ \u00A0]?[–,-][ \u00A0]?$/.test($p.parent.textBetween(0, $p.parentOffset, null, OBJ));
        if (!adds && !/[\s ,).:]/.test(text)) return false;
        if ($p.parent.type !== N.figcaption || $p.node($p.depth - 1).type !== N.figure) return false;
        queueMicrotask(() => {
          const st = view.state;
          const at = st.selection.from;
          const $a = st.doc.resolve(at);
          if ($a.parent.type !== N.figcaption) return;
          const figPos = $a.before($a.depth - 1);
          // (the whole legend, once a letter just typed is one: "b," makes the "a," before it one too)
          const fixes = planLegends(st.doc, spec(), { from: figPos, to: figPos + $a.node($a.depth - 1).nodeSize });
          if (!fixes.some((f) => (adds ? f.from < at && f.to >= at : f.to >= at - 2 && f.to <= at))) return;
          const tr = applyLegends(st, fixes);
          if (!tr) return;
          const inside = adds && fixes.find((f) => f.from < at && f.to >= at);
          if (inside && inside.pieces.map((x) => x.text).join("") === st.doc.textBetween(inside.from, inside.to)) {
            tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(inside.from, -1) + at - inside.from));
          }
          // (what's typed next isn't bold or italic because a letter just made so is: Cell's "(A)|")
          if (tr.selection.empty && fixes.some((f) => tr.mapping.map(f.to) === tr.selection.from)) {
            tr.setStoredMarks(M.strong.removeFromSet(M.em.removeFromSet(tr.doc.resolve(tr.selection.from).marks())));
          }
          tr.setMeta(legendsKey, { undoable: { at: tr.selection.from } });
          view.dispatch(tr);
        });
        return false;
      },
    },
    view() {
      let timer = null, seen = null;
      return {
        update(view) {
          const st = legendsKey.getState(view.state);
          if (!st.pasted || st.pasted === seen) return;
          seen = st.pasted;
          clearTimeout(timer);
          timer = setTimeout(() => {
            const cur = legendsKey.getState(view.state).pasted;
            if (!cur) return;
            // (a legend pasted into a legend: tidied, its labels made live, panels.js; Backspace
            // straight after puts back what was pasted)
            const tidied = opts.tidy ? opts.tidy(view.state, cur.from, cur.to) : null;
            const tr = tidied || (opts.on() ? fixLegends(view.state, spec(), { from: cur.from, to: cur.to }) : null) || view.state.tr;
            tr.setMeta(legendsKey, { pasted: null, undoable: tidied ? { at: tr.selection.from } : null });
            view.dispatch(tr);
          }, 450);
        },
        destroy() { clearTimeout(timer); },
      };
    },
  });
}

// Backspace straight after a panel letter restyled as you typed: puts back what was typed
export function undoLegend(state, dispatch) {
  const st = legendsKey.getState(state);
  if (!st || !st.undoable || !state.selection.empty || state.selection.from !== st.undoable.at) return false;
  return undo(state, dispatch);
}
