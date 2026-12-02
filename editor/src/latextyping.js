// LaTeX typing habits, as you type: -- an en dash (–), --- an em dash (—), \- a hyphenation point
// (a soft hyphen: the word may break there at the end of a line, and shows nothing otherwise), ``
// and '' curly double quotes (“ ”), and ~ a non-breaking space where it's typed between two
// characters with no space either side ("Fig.~2", "et~al."). " ~5 cm" and "(~5 cm)" keep their
// tilde: biologists' "about". Backspace straight after puts back what was typed, and Settings ▸
// "LaTeX-style typing" turns them all off.
//
// Its own plugin, put before the other typing rules (app.js createState). It takes only what it
// converts, and leaves AutoCorrect's own shortcuts to AutoCorrect: <-- (←), +- (±), ~= (≈) and the
// typed symbol codes (\mu …) are never taken here, and --> still becomes → (symbols.js reads the en
// dash made of -- as it reads the em dash the Mac makes of it).

import { Plugin, PluginKey } from "prosemirror-state";

export const NBSP = " ", SHY = "­";
const OBJ = "￼";

// Where a ~ stays a tilde: nothing before it, a space, an opening bracket or quote, or a maths sign
// ("(~5 cm)", "n=~40", "≈~"); and what can't follow a tie: a space, = (AutoCorrect's ~= ≈), another
// ~, or a quote mark (smart quotes' to make curly)
const NO_TIE_BEFORE = /(^|[\s([{“‘"'«=<>≤≥≈±×÷~])$/u;
const tieAfter = (c) => !!c && !/[\s=~'"`]/u.test(c);
const tieBefore = (s) => !!s && !NO_TIE_BEFORE.test(s);
// An opening ` not yet closed before the cursor (as mdtyping.js reads one)
const OPEN_CODE = /(?:^|[^`\p{L}\p{N}_\\])`[^`]*$/u;

// What typing `typed` does here, or null: {del: characters before the cursor it replaces, text:
// what goes in, typed: what Backspace straight after puts back (null: nothing), kind}. before /
// after: the text block's text either side of the cursor (an inline object as ￼). ctx: last (this
// plugin's conversion just before the cursor: {kind}), quoteJust (a ' that smart quotes just made
// curly is the one before the cursor)
export function latexTyped(before, typed, after = "", ctx = {}) {
  if (typeof typed !== "string" || [...typed].length !== 1) return null;
  const last = ctx.last || null;
  const end = before.slice(-1);
  // (inside inline code being typed, `--help: left as typed, for the closing ` to make code of; its
  // second - kept from the em dash rule too)
  if (typed !== "`" && OPEN_CODE.test(before)) return typed === "-" && end === "-" ? { del: 0, text: "-", typed: null, kind: "plain" } : null;
  // ~ typed a moment ago, now something after it: a tie ("Fig.~2"), as long as there's no space
  // before it either
  if (end === "~" && tieAfter(typed) && tieBefore(before.slice(0, -1))) {
    return { del: 1, text: NBSP + typed, typed: `~${typed}`, kind: "nbsp" };
  }
  switch (typed) {
    case "~":
      // (typed between two characters already there)
      return tieBefore(before) && tieAfter(after.slice(0, 1)) ? { del: 0, text: NBSP, typed: "~", kind: "nbsp" } : null;
    case "-":
      if (last && last.kind === "endash" && end === "–") return { del: 1, text: "—", typed: "---", kind: "emdash" };
      // (not <-- : AutoCorrect's ←; nor a third - after two left as typed)
      if (end === "-" && !/[<-]-$/.test(before)) return { del: 1, text: "–", typed: "--", kind: "endash" };
      if (end === "\\" && !/\\\\$/.test(before)) return { del: 1, text: SHY, typed: "\\-", kind: "softhyphen" };
      return null;
    case "`":
      // (a third straight after: ``` as typed, for a code box)
      if (last && last.kind === "lquote" && end === "“") return { del: 1, text: "```", typed: null, kind: "backticks" };
      if (end === "`" && !before.endsWith("``")) return { del: 1, text: "“", typed: "``", kind: "lquote" };
      return null;
    case "'":
      if (end === "'" || ((end === "’" || end === "‘") && ctx.quoteJust)) return { del: 1, text: "”", typed: "''", kind: "rquote" };
      return null;
    default:
      return null;
  }
}

export const latexKey = new PluginKey("latexTyping");

// The plugin. on() is read each time (Settings); told(kind) after each conversion, for a first-time
// note
export function latexTypingPlugin({ on = () => true, told = () => {} } = {}) {
  return new Plugin({
    key: latexKey,
    // (the conversion just made, for Backspace: {from, to, typed, kind}; gone with the next change)
    state: {
      init: () => null,
      apply(tr, prev) {
        const m = tr.getMeta(latexKey);
        if (m !== undefined) return m;
        return tr.docChanged || tr.selectionSet ? null : prev;
      },
    },
    props: {
      handleTextInput(view, from, to, text) {
        if (!on() || from !== to) return false;
        const state = view.state;
        const $from = state.doc.resolve(from);
        const parent = $from.parent;
        if (!parent.inlineContent || parent.type.spec.code || $from.marks().some((m) => m.type.name === "code")) return false;
        const off = $from.parentOffset;
        const before = parent.textBetween(Math.max(0, off - 120), off, null, OBJ);
        const after = parent.textBetween(off, Math.min(parent.content.size, off + 1), null, OBJ);
        const mine = latexKey.getState(state);
        const last = mine && mine.to === from ? mine : null;
        // (the ' before the cursor made curly by smart quotes just now: the inputrules plugins' own state)
        const quoteJust = state.plugins.some((p) => {
          if (!p.spec.isInputRules) return false;
          const u = p.getState(state);
          return !!u && u.text === "'" && u.from === from - 1;
        });
        const got = latexTyped(before, text, after, { last, quoteJust });
        if (!got) return false;
        const start = from - got.del;
        const marks = state.storedMarks || $from.marks();
        const tr = state.tr.replaceWith(start, from, state.schema.text(got.text, marks));
        tr.setMeta(latexKey, got.typed == null ? null : { from: start, to: start + got.text.length, typed: got.typed, kind: got.kind });
        view.dispatch(tr.scrollIntoView());
        if (got.kind !== "plain") told(got.kind);
        return true;
      },
      // Backspace straight after: what was typed, back
      handleKeyDown(view, e) {
        if (e.key !== "Backspace" || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
        const last = latexKey.getState(view.state);
        const sel = view.state.selection;
        if (!last || !sel.empty || sel.from !== last.to) return false;
        const marks = view.state.doc.resolve(last.from).marks().filter((m) => m.type.name !== "code");
        const tr = view.state.tr.replaceWith(last.from, last.to, view.state.schema.text(last.typed, marks)).setMeta(latexKey, null);
        view.dispatch(tr.scrollIntoView());
        return true;
      },
    },
  });
}

// What each conversion is, for the note the first time one happens
export const TOLD = {
  endash: "An en dash, from --", emdash: "An em dash, from ---", softhyphen: "A hyphenation point, from \\- (the word may break there at a line's end)",
  lquote: "An opening quote, from ``", rquote: "A closing quote, from ''", nbsp: "A non-breaking space, from ~ (the two sides stay on one line)",
};

// The first of each kind made this session: a note saying what happened and how to undo it
export function tellOnce(app, kind) {
  app.latexTypingNoted ||= new Set();
  if (!TOLD[kind] || app.latexTypingNoted.has(kind)) return;
  app.latexTypingNoted.add(kind);
  setTimeout(() => app.flash(`${TOLD[kind]} (Backspace straight after puts back what you typed; Settings turns LaTeX-style typing off)`, 7000), 0);
}
