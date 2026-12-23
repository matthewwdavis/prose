// Find and Replace (Edit ▸ Find…, ⌘F; Edit ▸ Find & Replace…, ⌃H): every match highlighted, the current
// one marked, and replacements made as ordinary edits, so Track Changes records them and Undo takes
// them back. Text a tracked change has deleted isn't searched. Options: Word's wildcards (? * @ [ ]
// [! ] < > { } ( ) and \1 in the replacement), regular expressions, and formatting: find only bold or
// italic… text (or, with nothing typed, all of it), and replace with formatting.

import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "./schema.js";
import { keepCase } from "./keepcase.js";

export const searchKey = new PluginKey("search");
const ATOM = "\uFFFC";   // (stands for a citation, equation or other inline object in the searched text)
const WORDCH = "[\\p{L}\\p{N}_]";

// Formatting, by its name in the bar: the mark it is
export const FORMATS = { bold: "strong", italic: "em", underline: "underline", superscript: "superscript", subscript: "subscript",
  highlight: "highlight", smallcaps: "smallcaps", strikethrough: "strikeout", code: "code" };

// Word's wildcards as a regular expression ("Use wildcards"): ? one character, * any run of them, @ one
// or more of what's before, {n,m} so many, [abc] [a-z] [!a-z] one of (not) these, < > the start and
// end of a word, ( ) a group for \1 in the replacement, \? a ? itself
export function wildcardSource(q) {
  let out = "", i = 0;
  while (i < q.length) {
    const c = q[i];
    if (c === "\\" && i + 1 < q.length) { out += q[i + 1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); i += 2; continue; }
    if (c === "?") out += ".";
    else if (c === "*") out += "[^]*?";
    else if (c === "@") out += "+";
    else if (c === "<") out += `(?<!${WORDCH})(?=${WORDCH})`;
    else if (c === ">") out += `(?<=${WORDCH})(?!${WORDCH})`;
    else if (c === "(" || c === ")") out += c;
    else if (c === "{") {
      const m = /^\{(\d*)(,?)(\d*)\}/.exec(q.slice(i));
      if (!m) throw new Error("A { } needs a count: {3}, {2,} or {1,3}");
      out += `{${m[1] || "0"}${m[2]}${m[3]}}`;
      i += m[0].length;
      continue;
    } else if (c === "[") {
      const end = q.indexOf("]", i + 1);
      if (end < 0) throw new Error("A [ has no ] after it");
      let body = q.slice(i + 1, end);
      const not = body.startsWith("!");
      if (not) body = body.slice(1);
      out += `[${not ? "^" : ""}${body.replace(/[\\\]^]/g, "\\$&")}]`;
      i = end + 1;
      continue;
    } else out += c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    i++;
  }
  return out;
}

// The search as a regular expression, or {error}
export function pattern(query, { caseSensitive = false, wholeWord = false, mode = "plain" } = {}) {
  if (!query) return null;
  let src;
  try {
    src = mode === "regex" ? query : mode === "wildcards" ? wildcardSource(query) : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (wholeWord) src = `(?<!${WORDCH})(?:${src})(?!${WORDCH})`;
    return new RegExp(src, `gu${caseSensitive ? "" : "i"}`);
  } catch (e) {
    return { error: mode === "wildcards" ? String(e.message || e) : `Not a regular expression: ${String(e.message || e).replace(/^Invalid regular expression: /, "")}` };
  }
}

// Whether a character's marks fit the formatting asked for ({bold: true, italic: false…})
const fits = (names, format) => {
  for (const [k, want] of Object.entries(format || {})) {
    if (want === null || want === undefined) continue;
    if (names.has(FORMATS[k]) !== want) return false;
  }
  return true;
};
const hasFormat = (format) => Object.values(format || {}).some((v) => v === true || v === false);

// Every match in the document: [{from, to, text, groups}], in order (opts.error: what's wrong with it)
export function findAll(doc, query, opts = {}) {
  const re = pattern(query, opts);
  const format = opts.format || null;
  if (re && re.error) return Object.assign([], { error: re.error });
  if (!re && !hasFormat(format)) return [];
  const out = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // The block's text, with each character's document position and marks (deleted text left out)
    let text = "";
    const at = [], marks = [];
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (child.isText) {
        if (child.marks.some((m) => m.type.name === "deletion")) { text += ATOM; at.push(start); marks.push(null); return; }
        const names = new Set(child.marks.map((m) => m.type.name));
        for (let i = 0; i < child.text.length; i++) { text += child.text[i]; at.push(start + i); marks.push(names); }
      } else {
        text += ATOM;
        at.push(start);
        marks.push(null);
      }
    });
    const ok = (a, b) => { for (let i = a; i < b; i++) if (!marks[i] || !fits(marks[i], format)) return false; return true; };
    if (!re) {
      // (formatting alone: each run of text that has it)
      let i = 0;
      while (i < text.length) {
        if (!marks[i] || !fits(marks[i], format)) { i++; continue; }
        let j = i;
        while (j < text.length && marks[j] && fits(marks[j], format)) j++;
        if (text.slice(i, j).trim()) out.push({ from: at[i], to: at[j - 1] + 1, text: text.slice(i, j), groups: [] });
        i = j;
      }
      return false;
    }
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      if (!m[0].length) { re.lastIndex++; continue; }
      if (m[0].includes(ATOM)) continue;
      if (format && !ok(m.index, m.index + m[0].length)) continue;
      out.push({ from: at[m.index], to: at[m.index + m[0].length - 1] + 1, text: m[0], groups: m.slice(1) });
    }
    return false;
  });
  return out;
}

// What replaces a match: \1–\9 a group, ^& (Word's) or $& the match; regular expressions take $1 too
export function replacementFor(text, match, mode = "plain") {
  if (mode === "plain" || !match) return text;
  const g = (n) => (n === 0 ? match.text : (match.groups[n - 1] ?? ""));
  let out = text.replace(/\\(\d)|\^&|\$&/g, (s, d) => (d !== undefined ? g(Number(d)) : g(0)));
  if (mode === "regex") out = out.replace(/\$(\d)/g, (s, d) => g(Number(d)));
  return out;
}

// What goes in for a match: replacementFor, with the found text's capitals when Keep capitals is on
// (keepcase.js; the search, s, says how it was typed)
function putFor(text, m, mode, keep, s) {
  const put = replacementFor(text, m, mode);
  return keep ? keepCase(m.text, put, { query: s.query, mode: (s.opts && s.opts.mode) || mode }) : put;
}

// The replacement's formatting ({bold: true, italic: false…}), on what was put in
function formatRange(tr, from, to, format) {
  for (const [k, want] of Object.entries(format || {})) {
    const type = schema.marks[FORMATS[k]];
    if (!type || want === null || want === undefined) continue;
    if (want) tr.addMark(from, to, k === "highlight" ? type.create({ color: "yellow" }) : type.create());
    else tr.removeMark(from, to, type);
  }
}

export function searchPlugin() {
  return new Plugin({
    key: searchKey,
    state: {
      init: () => ({ query: "", opts: {}, matches: [], current: -1 }),
      apply(tr, s) {
        const set = tr.getMeta(searchKey);
        if (set) {
          const next = { ...s, ...set };
          if ("query" in set || "opts" in set || tr.docChanged) next.matches = findAll(tr.doc, next.query, next.opts);
          if (next.current >= next.matches.length) next.current = next.matches.length ? 0 : -1;
          return next;
        }
        if (tr.docChanged && (s.query || hasFormat(s.opts && s.opts.format))) {
          const matches = findAll(tr.doc, s.query, s.opts);
          return { ...s, matches, current: Math.min(s.current, matches.length - 1) };
        }
        return s;
      },
    },
    props: {
      decorations(state) {
        const s = searchKey.getState(state);
        if (!s.matches.length) return null;
        return DecorationSet.create(state.doc, s.matches.map((m, i) =>
          Decoration.inline(m.from, m.to, { class: i === s.current ? "find-match find-current" : "find-match" })));
      },
    },
  });
}

// The Find bar's button that shows or hides the Replace fields: its words and tooltip (it only
// shows them; Replace and Replace All in that row do the replacing)
export function replaceToggle(shown) {
  return shown ? { label: "Find & Replace ▴", title: "Hide the Replace fields" }
    : { label: "Find & Replace ▾", title: "Show the Replace fields (⌃H)" };
}

export function setSearch(view, query, opts) {
  view.dispatch(view.state.tr.setMeta(searchKey, { query, opts, current: -1 }).setMeta("addToHistory", false));
}

// How far to scroll the window's text so a match shows: {dx, dy}, both 0 when it's already in view
// and clear of the Find bar; else what puts it in the middle of the part the bar doesn't cover.
// box: the match's rectangle on screen; view: the scroller's; cover: the Find bar's, or null.
// (ProseMirror's own scrolling does nothing while the typing is in the Find box, so Find scrolls
// by itself, as Go To does.)
export function revealDelta(box, view, cover = null, margin = 24) {
  // (the bar sits over the top of the text: the part below it is what's clear)
  const top = cover && cover.bottom > view.top && cover.top < view.bottom ? Math.max(view.top, cover.bottom) : view.top;
  const bottom = view.bottom;
  let dy = 0, dx = 0;
  const room = Math.max(0, bottom - top);
  if (box.top < top + Math.min(margin, room / 4) || box.bottom > bottom - Math.min(margin, room / 4)) {
    dy = Math.round((box.top + box.bottom) / 2 - (top + bottom) / 2);
  }
  if (box.left < view.left + margin || box.right > view.right - margin) {
    dx = Math.round((box.left + box.right) / 2 - (view.left + view.right) / 2);
  }
  return { dx, dy };
}

// A stretch of the text scrolled into view in the scroller (revealDelta)
export function revealRange(view, scroller, from, to = from, cover = null) {
  if (!scroller) return false;
  try {
    const size = view.state.doc.content.size;
    const a = view.coordsAtPos(Math.min(from, size), 1), b = view.coordsAtPos(Math.min(Math.max(from, to), size), -1);
    const box = { top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom), left: Math.min(a.left, b.left), right: Math.max(a.right, b.right) };
    const { dx, dy } = revealDelta(box, scroller.getBoundingClientRect(), cover);
    if (dy) scroller.scrollTop += dy;
    if (dx) scroller.scrollLeft += dx;
    return true;
  } catch { return false; }   // (not laid out yet)
}

// A match selected and marked as the current one, and shown (reveal(from, to))
function select(view, s, i, reveal) {
  const m = s.matches[i];
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, m.from, m.to))
    .setMeta(searchKey, { current: i }).setMeta("addToHistory", false).scrollIntoView());
  if (reveal) reveal(m.from, m.to);
  return { index: i, total: s.matches.length, from: m.from, to: m.to };
}

// As the search is typed: the first match at or after the cursor (or the first of all, past the
// last), selected and shown, as Word's Find does
export function findFirst(view, reveal = null) {
  const s = searchKey.getState(view.state);
  if (!s.matches.length) return null;
  const { from } = view.state.selection;
  let i = s.matches.findIndex((m) => m.from >= from);
  if (i < 0) i = 0;
  return select(view, s, i, reveal);
}

// The next match after the selection (or before it, backwards): selected and scrolled to
export function findNext(view, backwards = false, reveal = null) {
  const s = searchKey.getState(view.state);
  if (!s.matches.length) return null;
  const { from, to } = view.state.selection;
  let i;
  if (backwards) {
    i = s.matches.findLastIndex((m) => m.from < from);
    if (i < 0) i = s.matches.length - 1;
  } else {
    i = s.matches.findIndex((m) => m.from >= to && !(m.from === from && m.to === to));
    if (i < 0) i = s.matches.findIndex((m) => m.from > from);
    if (i < 0) i = 0;
  }
  return select(view, s, i, reveal);
}

// Replace the current match (the one selected) and move to the next (keepCase: the replacement
// takes the found text's capitals)
export function replaceCurrent(view, text, { mode = "plain", format = null, reveal = null, keepCase: keep = false } = {}) {
  const s = searchKey.getState(view.state);
  const { from, to } = view.state.selection;
  const m = s.matches.find((x) => x.from === from && x.to === to);
  if (!m) return findNext(view, false, reveal);
  const put = putFor(text, m, mode, keep, s);
  const tr = view.state.tr.insertText(put, m.from, m.to);
  if (put) formatRange(tr, m.from, m.from + put.length, format);
  view.dispatch(tr.setMeta("onlyIfThere", true));
  const next = findNext(view, false, reveal);
  // (the last one replaced: the replacement shown)
  if (!next && reveal) reveal(m.from, m.from + put.length);
  return next;
}

// Replace every match, in one change (one Undo); the last replacement shown (reveal)
export function replaceAll(view, text, { mode = "plain", format = null, reveal = null, keepCase: keep = false } = {}) {
  const s = searchKey.getState(view.state);
  if (!s.matches.length) return 0;
  const tr = view.state.tr;
  for (const m of [...s.matches].reverse()) {
    const put = putFor(text, m, mode, keep, s);
    tr.insertText(put, m.from, m.to);
    if (put) formatRange(tr, m.from, m.from + put.length, format);
  }
  const last = s.matches[s.matches.length - 1];
  const end = tr.mapping.map(last.to, 1), start = tr.mapping.map(last.from, -1);
  view.dispatch(tr.setMeta("onlyIfThere", true));   // (someone else replacing the same words at the same moment: once)
  if (reveal) {
    const size = view.state.doc.content.size;
    reveal(Math.min(start, size), Math.min(end, size));
  }
  return s.matches.length;
}
