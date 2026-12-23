// A capital at a sentence's start, as Word's AutoCorrect gives one ("Capitalize first letter of
// sentences"): a word typed in lower case where a sentence really starts (sentences.js) gets its
// capital once it's finished (a space or punctuation after it). Not after a closing bracket, a
// symbol, "Fig.", "e.g.", "et al." or "U.S."; not words with capitals or digits of their own (mRNA,
// p53), nor one letter other than "a" (x, n, p are variables). Backspace straight after puts back what
// was typed, and that word isn't given a capital again. Settings ▸ AutoCorrect turns it off.
//
// The Mac gives capitals of its own ("Capitalize words automatically" in its Keyboard settings), and
// takes a word after ")" for a sentence's start: the page asks it for none (autocapitalize off), and
// a capital it puts in anywhere but a sentence's start is turned away before it's made.
// (Browser-free: the tests import it.)

import { Plugin, PluginKey } from "prosemirror-state";
import { closeHistory, undo } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema } from "./schema.js";
import { straightAfter } from "./turns.js";
import { startsSentence } from "./sentences.js";

const N = schema.nodes, M = schema.marks;
const OBJ = "￼";
export const capitalsKey = new PluginKey("capitals");

// A block's text, one character a position (anything not plain text, or in code or a link, as OBJ)
function blockText(block) {
  let s = "";
  block.forEach((child) => {
    if (child.isText) s += child.marks.some((m) => m.type === M.code || m.type === M.link) ? OBJ.repeat(child.text.length) : child.text;
    else s += OBJ.repeat(child.nodeSize);
  });
  return s;
}

// The word that ends at `end` in a text, if it should get a capital there: its start, or -1
export function capitalAt(s, end) {
  let a = end;
  while (a > 0 && /[\p{L}\p{N}'’\-]/u.test(s[a - 1])) a--;
  const word = s.slice(a, end);
  if (!word || !/^\p{Ll}[\p{Ll}'’\-]*$/u.test(word)) return -1;   // (capitals or digits of its own: as typed)
  if (word.length === 1 && word !== "a") return -1;
  if (/^[\-'’]/.test(word) || s[a - 1] === "-") return -1;
  return startsSentence(s, a) ? a : -1;
}

// Whether a replacement only gives a word's first letter a capital ("then" → "Then")
export const onlyCapital = (was, now) => !!was && !!now && was !== now && was.length === now.length && was.slice(1) === now.slice(1)
  && /\p{Ll}/u.test(was[0]) && now[0] === was[0].toUpperCase();

export function capitalsPlugin(opts) {
  return new Plugin({
    key: capitalsKey,
    state: {
      init: () => ({ undoable: null, kept: [] }),
      apply(tr, prev) {
        const meta = tr.getMeta(capitalsKey);
        let kept = prev.kept;
        if (tr.docChanged && kept.length) kept = kept.map((k) => ({ from: tr.mapping.map(k.from, 1), to: tr.mapping.map(k.to, -1) })).filter((k) => k.to > k.from);
        if (meta && meta.keep) kept = [...kept.slice(-30), meta.keep];
        const undoable = meta && "undoable" in meta ? meta.undoable : straightAfter(prev.undoable, tr);
        return { undoable, kept };
      },
    },
    props: {
      // (the Mac's own capitals: none asked for)
      attributes: { autocapitalize: "off" },
      handleTextInput(view, from, to, text) {
        if (!opts.on() || from !== to || !/^[\s.,;:!?)\]]$/u.test(text)) return false;
        const $p = view.state.doc.resolve(from);
        if (!$p.parent.inlineContent || $p.parent.type.spec.code) return false;
        queueMicrotask(() => {
          const st = view.state;
          const at = st.selection.from;
          const $a = st.doc.resolve(at);
          if (!st.selection.empty || !$a.parent.inlineContent || $a.parent.type.spec.code) return;
          const start = $a.start();
          const s = blockText($a.parent).slice(0, at - start);
          if (!/^[\s.,;:!?)\]]$/u.test(s[s.length - 1] || "")) return;   // (typed on since: the word isn't finished here)
          const a = capitalAt(s, s.length - 1);
          if (a < 0) return;
          const pos = start + a;
          if (capitalsKey.getState(st).kept.some((k) => k.from === pos)) return;   // (put back once: left as typed)
          const node = st.doc.nodeAt(pos);
          if (!node || !node.isText) return;
          const tr = st.tr.replaceWith(pos, pos + 1, schema.text(s[a].toUpperCase(), node.marks));
          closeHistory(tr);
          tr.setMeta(suggestChangesKey, { skip: true });
          tr.setMeta(capitalsKey, { undoable: { at: tr.selection.from, from: pos, to: start + s.length - 1 } });
          view.dispatch(tr);
        });
        return false;
      },
      handleDOMEvents: {
        // The Mac's capital for a word that isn't at a sentence's start: turned away
        beforeinput(view, e) {
          if (e.inputType !== "insertReplacementText" && e.inputType !== "insertText") return false;
          const now = e.data ?? (e.dataTransfer ? e.dataTransfer.getData("text/plain") : null);
          const ranges = typeof e.getTargetRanges === "function" ? e.getTargetRanges() : [];
          if (!now || ranges.length !== 1 || ranges[0].collapsed) return false;
          let from, to;
          try {
            from = view.posAtDOM(ranges[0].startContainer, ranges[0].startOffset);
            to = view.posAtDOM(ranges[0].endContainer, ranges[0].endOffset);
          } catch { return false; }
          const doc = view.state.doc;
          if (to <= from || to - from !== now.length) return false;
          const was = doc.textBetween(from, to);
          if (!onlyCapital(was, now)) return false;
          const $f = doc.resolve(from);
          if (!$f.parent.inlineContent) return false;
          const s = blockText($f.parent);
          if (startsSentence(s, from - $f.start())) return false;
          e.preventDefault();
          return true;
        },
      },
    },
  });
}

// Backspace straight after a capital was given: the word as typed (and left so)
export function undoCapital(state, dispatch) {
  const st = capitalsKey.getState(state);
  if (!st || !st.undoable || !state.selection.empty || state.selection.from !== st.undoable.at) return false;
  const keep = { from: st.undoable.from, to: st.undoable.to };
  return undo(state, dispatch && ((tr) => dispatch(tr.setMeta(capitalsKey, { keep, undoable: null }))));
}
