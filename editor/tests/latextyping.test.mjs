// LaTeX typing habits (plan 2 Dec, B2): -- – , --- —, \- a soft hyphen, `` and '' curly quotes, ~
// a non-breaking space only between two characters, and \name a defined term (latextyping.js);
// Backspace straight after puts back what was typed; AutoCorrect's own shortcuts keep working.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { inputRules, undoInputRule, smartQuotes, emDash, textblockTypeInputRule } from "prosemirror-inputrules";
import { history } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { markdownTypingPlugins } from "../src/mdtyping.js";
import { autocorrectRules, NAMES } from "../src/symbols.js";
import { latexTypingPlugin, latexTyped, NBSP, SHY } from "../src/latextyping.js";
import { termNode, definitionMap } from "../src/terms.js";

const N = schema.nodes, M = schema.marks;
const docOf = (...blocks) => N.doc.create(null, [N.title.create(null, schema.text("T")), ...blocks]);
const DEFS = definitionMap([{ name: "ecoli", runs: [{ text: "Escherichia", marks: ["em"] }, { text: " K-12" }] }]);

// An editor with the typing rules in prose's order (app.js createState), typed into key by key
function editor({ on = () => true, autocorrect = () => true, terms = () => DEFS } = {}) {
  const told = [];
  const plugins = [...markdownTypingPlugins({ on: () => true }),
    latexTypingPlugin({ on, told: (k) => told.push(k), terms, termNode, code: (n) => autocorrect() && Object.prototype.hasOwnProperty.call(NAMES, n) }),
    inputRules({ rules: [textblockTypeInputRule(/^```([A-Za-z0-9+#.-]*)\s$/, N.code_block, (m) => ({ lang: m[1] || "" })),
      ...autocorrectRules(autocorrect), ...smartQuotes, emDash] }), history()];
  let state = EditorState.create({ schema, doc: docOf(N.paragraph.create()), plugins });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, state.doc.content.size - 1)));
  const view = { composing: false, get state() { return state; }, dispatch(tr) { state = state.apply(tr); } };
  const type = (text) => {
    for (const ch of text) {
      const at = state.selection.from;
      if (!view.state.plugins.some((p) => p.props.handleTextInput && p.props.handleTextInput(view, at, at, ch))) view.dispatch(state.tr.insertText(ch, at, at));
    }
  };
  // (Backspace: the plugins' own first, as in the window, then the keymap's undoInputRule)
  const backspace = () => view.state.plugins.some((p) => p.props.handleKeyDown && p.props.handleKeyDown(view, { key: "Backspace" }))
    || undoInputRule(view.state, view.dispatch);
  const select = (at) => view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)));
  const read = () => {
    let s = "";
    state.doc.lastChild.forEach((c) => { s += c.isText ? c.text : c.type === N.term ? `\\${c.attrs.name}{${c.textContent}}` : "?"; });
    return s.replace(/ /g, "␣").replace(/­/g, "¬");
  };
  return { type, backspace, select, read, told, get state() { return state; }, view };
}

test("-- an en dash, --- an em dash; Backspace straight after puts back the hyphens typed", () => {
  const e = editor();
  e.type("pages 4--7 and so---on");
  assert.equal(e.read(), "pages 4–7 and so—on");
  assert.deepEqual(e.told, ["endash", "endash", "emdash"]);
  const b = editor();
  b.type("a--");
  assert.ok(b.backspace());
  assert.equal(b.read(), "a--");
  const c = editor();
  c.type("a---");
  assert.ok(c.backspace());
  assert.equal(c.read(), "a---");
});

test("AutoCorrect's own shortcuts still work: --> → (and ← from <--), +- ±, ~= ≈, \\mu µ", () => {
  const e = editor();
  e.type("a --> b, c <-- d, +-2, x ~= y, 5 \\mu m");
  assert.equal(e.read(), "a → b, c ← d, ±2, x ≈ y, 5 µ m");
  // (AutoCorrect off: the en dash and > as typed; LaTeX typing off as well: the em dash, as before)
  const off = editor({ autocorrect: () => false });
  off.type("a --> b");
  assert.equal(off.read(), "a –> b");
  const both = editor({ on: () => false, autocorrect: () => false });
  both.type("a -- b");
  assert.equal(both.read(), "a — b");
});

test("\\- is a soft hyphen (a hyphenation point); Backspace puts the \\- back", () => {
  const e = editor();
  e.type("hyphen\\-ation");
  assert.equal(e.read(), "hyphen¬ation");
  assert.equal(e.state.doc.lastChild.textContent, `hyphen${SHY}ation`);
  const b = editor();
  b.type("a\\-");
  assert.ok(b.backspace());
  assert.equal(b.read(), "a\\-");
});

test("`` and '' are curly double quotes, whatever smart quotes made of the first '; ``` stays three backticks for a code box", () => {
  const e = editor();
  e.type("he said ``tall trees'' twice, ''x'' and it's done");
  assert.equal(e.read(), "he said “tall trees” twice, ”x” and it’s done");
  const b = editor();
  b.type("``");
  assert.ok(b.backspace());
  assert.equal(b.read(), "``");
  const code = editor();
  code.type("``` ");
  assert.equal(code.state.doc.lastChild.type, N.code_block);
  // (one ' after a word: still the apostrophe smart quotes make)
  const apos = editor();
  apos.type("the trees' roots");
  assert.equal(apos.read(), "the trees’ roots");
});

test("~ is a non-breaking space only between two characters with no space either side; Backspace puts the ~ back", () => {
  const e = editor();
  e.type("Fig.~2 and et~al. but ~5 cm, (~5 cm), n=~40, a ~ b, end~");
  assert.equal(e.read(), "Fig.␣2 and et␣al. but ~5 cm, (~5 cm), n=~40, a ~ b, end~");
  const b = editor();
  b.type("Fig.~2");
  assert.ok(b.backspace());
  assert.equal(b.read(), "Fig.~2");
  // (typed between two characters already there: at once)
  const mid = editor();
  mid.type("Fig.2");
  mid.select(mid.state.selection.from - 1);
  mid.type("~");
  assert.equal(mid.read(), "Fig.␣2");
});

test("\\name and a space puts in that defined term; a symbol code wins; Backspace puts back what was typed", () => {
  const e = editor();
  e.type("Leaves of \\ecoli, and \\nope here");
  assert.equal(e.read(), "Leaves of \\ecoli{Escherichia K-12}, and \\nope here");
  const use = e.state.doc.lastChild.child(1);
  assert.equal(use.type, N.term);
  assert.deepEqual(use.attrs.runs, [{ text: "Escherichia", marks: ["em"] }, { text: " K-12", marks: [] }]);
  const b = editor();
  b.type("\\ecoli ");
  assert.ok(b.backspace());
  assert.equal(b.read(), "\\ecoli ");
  const clash = editor({ terms: () => definitionMap([{ name: "mu", runs: [{ text: "MU" }] }]) });
  clash.type("\\mu ");
  assert.equal(clash.read(), "µ ");
});

test("Settings' switch off: everything as typed; in inline code and code boxes too", () => {
  const off = editor({ on: () => false });
  off.type("``a'' Fig.~2 \\- \\ecoli ");
  assert.equal(off.read(), "``a’’ Fig.~2 \\- \\ecoli ");
  const code = editor();
  code.type("run `a--b` ok");
  let inCode = "";
  code.state.doc.lastChild.forEach((c) => { if (c.marks.some((m) => m.type === M.code)) inCode = c.text; });
  assert.equal(inCode, "a--b");
});

test("latexTyped: what each key does, as a plain function", () => {
  assert.deepEqual(latexTyped("a-", "-"), { del: 1, text: "–", typed: "--", kind: "endash" });
  assert.equal(latexTyped("<-", "-"), null);
  assert.equal(latexTyped("a–", "-"), null);   // (an en dash typed some other way stays)
  assert.equal(latexTyped("x ~", "5"), null);
  assert.deepEqual(latexTyped("Fig.~", "2"), { del: 1, text: `${NBSP}2`, typed: "~2", kind: "nbsp" });
  assert.equal(latexTyped("a~", "="), null);
  assert.equal(latexTyped("a\\\\", "-"), null);
});
