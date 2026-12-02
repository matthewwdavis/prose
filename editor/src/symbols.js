// Symbols: Insert ▸ Symbol (the ones science writing uses, by group, with names to search) and
// AutoCorrect, which turns a few typing shortcuts into symbols as you type. It's kept cautious:
// nothing Word's "(c)" → © would do to a panel label like "Fig. 1(c)", and ≤ ≥ ≠ ≈ only once the
// space after them is typed. Backspace straight after a replacement puts back what was typed, and
// Settings turns AutoCorrect off.

import { InputRule } from "prosemirror-inputrules";

// [symbol, names] by group
export const SYMBOLS = [
  ["Science", [["µ", "micro mu"], ["°", "degree"], ["±", "plus minus"], ["×", "times multiply cross"], ["÷", "divide"],
    ["≈", "approximately"], ["≠", "not equal"], ["≤", "less or equal"], ["≥", "greater or equal"], ["→", "arrow right yields"],
    ["⇌", "equilibrium"], ["∞", "infinity"], ["∝", "proportional"], ["‰", "per mille"], ["Å", "angstrom"], ["′", "prime minute"],
    ["″", "double prime second"], ["·", "middle dot"], ["♀", "female"], ["♂", "male"], ["%", "percent"]]],
  ["Greek", "αβγδεζηθικλμνξοπρστυφχψω".split("").map((c, i) => [c, ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta",
    "iota", "kappa", "lambda", "mu", "nu", "xi", "omicron", "pi", "rho", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega"][i]])
    .concat("ΓΔΘΛΞΠΣΦΨΩ".split("").map((c, i) => [c, ["Gamma", "Delta", "Theta", "Lambda", "Xi", "Pi", "Sigma", "Phi", "Psi", "Omega"][i] + " capital"]))],
  ["Arrows", [["→", "right"], ["←", "left"], ["↑", "up"], ["↓", "down"], ["↔", "left right"], ["⇒", "implies double right"],
    ["⇐", "double left"], ["⇔", "if and only if double"], ["↗", "up right"], ["↘", "down right"], ["⇌", "equilibrium"]]],
  ["Maths", [["∓", "minus plus"], ["≡", "identical"], ["≃", "asymptotically"], ["≪", "much less"], ["≫", "much greater"], ["∂", "partial"],
    ["∇", "nabla"], ["∑", "sum"], ["∏", "product"], ["∫", "integral"], ["√", "square root"], ["∈", "element of in"], ["∉", "not in"],
    ["⊂", "subset"], ["∪", "union"], ["∩", "intersection"], ["∅", "empty set"], ["∀", "for all"], ["∃", "exists"], ["¬", "not"]]],
  ["Typography", [["–", "en dash range"], ["—", "em dash"], ["…", "ellipsis"], ["‘", "left single quote"], ["’", "right single quote apostrophe"],
    ["“", "left double quote"], ["”", "right double quote"], ["•", "bullet"], ["§", "section"], ["¶", "pilcrow paragraph"], ["†", "dagger"],
    ["‡", "double dagger"], ["©", "copyright"], ["®", "registered"], ["™", "trademark"], [" ", "non-breaking space"],
    [" ", "thin space"]]],
];

// AutoCorrect's LaTeX-style names: \alpha → α, \pm → ±
export const NAMES = {
  ...Object.fromEntries(SYMBOLS[1][1].map(([c, n]) => [n.replace(" capital", ""), c])),
  mu: "µ", micro: "µ", pm: "±", mp: "∓", times: "×", div: "÷", deg: "°", degree: "°", approx: "≈", neq: "≠", ne: "≠",
  leq: "≤", le: "≤", geq: "≥", ge: "≥", ll: "≪", gg: "≫", to: "→", rightarrow: "→", leftarrow: "←", leftrightarrow: "↔",
  Rightarrow: "⇒", Leftarrow: "⇐", Leftrightarrow: "⇔", rightleftharpoons: "⇌", infty: "∞", propto: "∝", partial: "∂",
  nabla: "∇", sum: "∑", prod: "∏", int: "∫", sqrt: "√", cdot: "·", bullet: "•", permil: "‰", angstrom: "Å",
  female: "♀", male: "♂", dagger: "†", ddagger: "‡", equiv: "≡", "in": "∈", notin: "∉", emptyset: "∅",
};

// The shortcuts, as shown in Insert ▸ Symbol and checked by the tests
export const SHORTCUTS = [["+-", "±"], ["-->", "→"], ["<--", "←"], ["<->", "↔"], ["==>", "⇒"], ["<==", "⇐"], ["<=>", "⇔"],
  ["<= ", "≤ "], [">= ", "≥ "], ["!= ", "≠ "], ["~= ", "≈ "]];

// The input rules; enabled() is read each time (Settings ▸ AutoCorrect), and names() (the typed
// codes: yours, Settings ▸ Symbol Shortcuts, else NAMES)
export function autocorrectRules(enabled, names = () => NAMES) {
  const inCode = (state, start) => state.doc.resolve(start).marks().some((m) => m.type.name === "code");
  const rule = (re, out) => new InputRule(re, (state, match, start, end) => {
    if (!enabled() || inCode(state, start)) return null;
    const text = typeof out === "function" ? out(match) : out;
    if (text == null) return null;
    return state.tr.insertText(text, start, end);
  });
  return [
    rule(/<(?:--|—)$/, "←"),
    rule(/(?:--|[—–])>$/, "→"),
    rule(/<->$/, "↔"),
    rule(/<=>$/, "⇔"),
    rule(/==>$/, "⇒"),
    rule(/<==$/, "⇐"),
    rule(/\+-$/, "±"),
    rule(/(?<![<>=!~-])<= $/, "≤ "),
    rule(/(?<![<>=!~-])>= $/, "≥ "),
    rule(/!= $/, "≠ "),
    rule(/~= $/, "≈ "),
    // \alpha then a space or punctuation
    rule(/\\([A-Za-z]+)([\s.,;:)\]])$/, (m) => { const map = names(); return Object.prototype.hasOwnProperty.call(map, m[1]) ? map[m[1]] + m[2] : null; }),
  ];
}
