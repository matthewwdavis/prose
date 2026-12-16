// The equation editor: typed letters stay letters unless they name a real function or a Greek
// letter; the palette finds Word's words; MathLive's own commands leave as standard LaTeX.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EQUATION_SHORTCUTS, MATH_PALETTE, searchPalette, portableTex } from "../src/mathtex.js";
import { schema } from "../src/schema.js";
import { docToPandoc } from "../src/pandoc.js";

// MathLive's matching (keyboard-input.ts onKeystroke): after each key, the longest run of keys
// typed since the last shortcut that names one, checked against what's to its left
function typeInto(table, keys) {
  const atoms = [];   // what the field holds: { kind: "letter" | "shortcut", text }
  let run = [];       // keys since the last shortcut: { key, leftIsLetter, start }
  for (const key of keys) {
    run.push({ key, left: atoms.length ? atoms[atoms.length - 1].kind : "nothing", start: atoms.length });
    atoms.push({ kind: /[a-zA-Z]/.test(key) ? "letter" : "other", text: key });
    for (let i = 0; i < run.length; i++) {
      const cand = run.slice(i).map((r) => r.key).join("");
      const sc = table[cand];
      if (!sc) continue;
      if (typeof sc === "object" && sc.after !== undefined) {
        const left = run[i].left;
        const ok = sc.after.split("+").includes(left === "letter" ? "letter" : left === "nothing" ? "nothing" : "binop");
        if (!ok) continue;
      }
      atoms.splice(run[i].start, atoms.length - run[i].start, { kind: "shortcut", text: typeof sc === "string" ? sc : sc.value });
      run = [];
      break;
    }
  }
  return atoms.map((a) => a.text).join("");
}

test("typing chr, change, the leaves plain letters (MathLive's own table made them function names)", () => {
  for (const w of ["chr", "change", "the", "shoot", "tgf", "lbs", "dx", "dt", "iiee", "degree", "mm", "kg", "and", "or", "not", "of", "model", "pin", "must", "number", "integer", "product", "bin"])
    assert.equal(typeInto(EQUATION_SHORTCUTS, [...w]), w, `${w} stays letters`);
  // (MathLive's defaults really did change them: the test's matcher is the one MathLive uses)
  const MATHLIVE = { ch: "\\operatorname{ch}", th: "\\operatorname{th}" };
  assert.equal(typeInto(MATHLIVE, [..."chr"]), "\\operatorname{ch}r");
  assert.equal(typeInto(MATHLIVE, [..."the"]), "\\operatorname{th}e");
});

test("real functions and Greek letters still turn into themselves, but not inside a word", () => {
  for (const [w, want] of [["sin", "\\sin"], ["cos", "\\cos"], ["tan", "\\tan"], ["log", "\\log"], ["ln", "\\ln"], ["exp", "\\exp"],
    ["max", "\\max"], ["min", "\\min"], ["alpha", "\\alpha"], ["theta", "\\theta"], ["sigma", "\\sigma"], ["Delta", "\\Delta"]])
    assert.equal(typeInto(EQUATION_SHORTCUTS, [...w]), want, w);
  assert.equal(typeInto(EQUATION_SHORTCUTS, [..."using"]), "using", "sin inside a word stays letters");
  assert.equal(typeInto(EQUATION_SHORTCUTS, [..."2sin"]), "2\\sin", "after a number it's still a function");
  assert.equal(EQUATION_SHORTCUTS.log.value, "\\log", "log has no base box to fill (log x, as Word types it)");
  for (const k of ["ch", "sh", "th", "tg", "lb", "lg", "ii", "jj", "ee", "dx", "dy", "dt", "deg", "oo", "in", "xin", "mod", "and", "or", "of", "not", "mm", "cm", "kg", "pi", "mu", "nu", "xi", "int", "prod", "sub", "sup"])
    assert.ok(!(k in EQUATION_SHORTCUTS), `${k} is not a shortcut`);
  // Every word shortcut is guarded against the letter before it
  for (const [k, v] of Object.entries(EQUATION_SHORTCUTS))
    if (/^[a-zA-Z]+$/.test(k)) assert.ok(typeof v === "object" && !v.after.split("+").includes("letter"), `${k} waits for a word's start`);
});

test("the palette has Word's tabs and the operators that were missing", () => {
  assert.deepEqual(MATH_PALETTE.map((t) => t.name), ["Operators", "Arrows", "Large Operators", "Greek", "Accents", "Structures"]);
  const all = MATH_PALETTE.flatMap((t) => t.items);
  for (const g of ["×", "÷", "·", "±", "∓", "∝", "≡", "≈", "≠", "≤", "≥", "∈", "⊂", "∪", "∩", "∇", "∂", "∞", "→", "←", "↔", "⇒", "⇔", "⇌", "∑", "∏", "∫"])
    assert.ok(all.some((i) => i.glyph === g), `${g} is in the palette`);
  const greekTab = MATH_PALETTE.find((t) => t.id === "greek").items;
  assert.ok(greekTab.filter((i) => /^[a-z]/.test(i.name)).length >= 24 && greekTab.filter((i) => /^[A-Z]/.test(i.name)).length === 24, "both cases");
  for (const n of ["Hat", "Bar", "Vector", "Dot"]) assert.ok(MATH_PALETTE.find((t) => t.id === "accents").items.some((i) => i.name === n), n);
  for (const n of ["Fraction", "Square root", "Superscript", "Subscript", "Matrix", "Brackets"]) assert.ok(MATH_PALETTE.find((t) => t.id === "structures").items.some((i) => i.name === n), n);
});

test("the search box finds multiply, times, divide", () => {
  assert.equal(searchPalette("multiply")[0].glyph, "×");
  assert.ok(searchPalette("times").some((i) => i.glyph === "×"));
  assert.deepEqual(searchPalette("divide").map((i) => i.glyph).slice(0, 2), ["÷", "a/b"]);
  assert.ok(searchPalette("mult").some((i) => i.glyph === "·"), "a word's start is enough");
  assert.ok(searchPalette("greater equal").some((i) => i.glyph === "≥"), "every word");
  assert.ok(searchPalette("equilibrium").some((i) => i.glyph === "⇌"));
  assert.deepEqual(searchPalette(""), []);
  assert.deepEqual(searchPalette("zzzz"), []);
});

test("MathLive's own commands leave as standard LaTeX", () => {
  assert.equal(portableTex("\\int f\\,\\differentialD x"), "\\int f\\,\\mathrm{d}x");
  assert.equal(portableTex("\\exponentialE^{x}"), "\\mathrm{e}^{x}");
  assert.equal(portableTex("\\imaginaryI\\pi"), "\\mathrm{i}\\pi");
  assert.equal(portableTex("30\\degree C"), "30^{\\circ}C");
  assert.equal(portableTex("x^2\\degree"), "x^2{}^{\\circ}", "no double superscript");
  assert.equal(portableTex("f^{\\doubleprime}(x)"), "f''(x)");
  assert.equal(portableTex("f^\\doubleprime (x)"), "f''(x)");
  assert.equal(portableTex("\\mleft(x\\mright)"), "\\left(x\\right)");
  assert.equal(portableTex("\\frac{\\placeholder{}}{2}"), "\\frac{}{2}");
  // Left alone: standard LaTeX, and commands that only start with a mapped name
  for (const t of ["\\text{per tree}", "\\operatorname{ch}", "a\\times b", "a\\div b", "a\\cdot b", "a\\:b", "\\rdots", "\\degrees", "x^2 + 1"])
    assert.equal(portableTex(t), t);
});

test("equations go to pandoc (pages, PDF, Word, LaTeX) as standard LaTeX, even ones saved before", () => {
  const N = schema.nodes;
  const doc = N.doc.create(null, [N.title.create(null, schema.text("Eq")),
    N.paragraph.create(null, [schema.text("Growth "), N.math_inline.create({ tex: "\\differentialD y" }), schema.text(".")]),
    N.math_display.create({ tex: "T = 30\\degree", id: "eq-t" })]);
  const json = JSON.stringify(docToPandoc(doc, {}));
  assert.ok(json.includes("\\\\mathrm{d}y") && json.includes("30^{\\\\circ}"), json);
  assert.ok(!json.includes("differentialD") && !json.includes("degree"));
});
