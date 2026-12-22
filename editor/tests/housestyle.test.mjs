// House style in the journal's way: P values, "et al.", number–unit spaces, ranges, small numbers,
// thousands, % and °C, Latin phrases, unit spellings; and what must be left alone (identifiers,
// coordinates, years, figure panels, "from 10 to 20", a sentence's start, code and links).
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState, TextSelection } from "prosemirror-state";
import { history } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { planHouse, applyHouse, fixHouse, findIssues, blockText, describeHouse, keepKey, houseNow, houseStylePlugin } from "../src/housestyle.js";

const N = schema.nodes, M = schema.marks;
const NB = "\u00A0", THIN = "\u2009";

// One paragraph of text (parts: strings, or [text, ...mark names]) with the style applied
function run(parts, style, opts = {}) {
  const nodes = (Array.isArray(parts) ? parts : [parts]).map((p) => (typeof p === "string" ? schema.text(p) : schema.text(p[0], p.slice(1).map((m) => M[m].create()))));
  const doc = N.doc.create(null, [N.paragraph.create(null, nodes)]);
  const state = EditorState.create({ doc });
  const tr = fixHouse(state, style, opts);
  const out = tr ? state.apply(tr).doc : doc;
  const para = out.firstChild;
  const runs = [];
  para.forEach((n) => runs.push([n.text, n.marks.map((m) => m.type.name).join("+")]));
  return { text: para.textContent, runs, fixes: planHouse(doc, style, opts) };
}
const italicOf = (r, text) => r.runs.filter(([t, m]) => t.includes(text)).map(([, m]) => m.includes("em"));

test("P values: the letter, italics, spaces, a leading zero; R's e-notation as × 10 with a superscript", () => {
  const nature = { p: { letter: "P", italic: true, space: true, zero: true } };
  let r = run("Trees differed (p<0.05).", nature);
  assert.equal(r.text, `Trees differed (P${NB}<${NB}0.05).`);
  assert.deepEqual(italicOf(r, "P"), [true]);
  assert.equal(run("Significant (P = .05).", nature).text, `Significant (P${NB}=${NB}0.05).`);
  r = run("A peak (p = 3.2e-05).", nature);
  assert.equal(r.text, `A peak (P${NB}=${NB}3.2${NB}×${NB}10−5).`);
  assert.ok(r.runs.some(([t, m]) => t === "−5" && m.includes("superscript")), "the exponent superscript");
  assert.equal(run("P≤0.01 here", nature).text, `P${NB}≤${NB}0.01 here`);
  assert.equal(run("with P = 2 parents", nature).fixes.length, 0, "not a P value");
  assert.equal(run("pH = 7.5 and P2 = 0.3", nature).fixes.length, 0);
  assert.equal(run([["P", "em"], " = 0.003"], nature).fixes.length, 0, "already the journal's way (a space is a space)");
  const lower = { p: { letter: "p", italic: true, space: true, zero: true } };
  assert.equal(run([["P", "em"], " = 0.01"], lower).text, `p${NB}=${NB}0.01`);
});

test("et al., Latin phrases: in italics or not", () => {
  assert.deepEqual(italicOf(run(["Smith ", ["et al.", "em"], " found"], { etal: { italic: false } }), "et al."), [false]);
  assert.deepEqual(italicOf(run("Smith et al. found", { etal: { italic: true } }), "et al."), [true]);
  assert.deepEqual(italicOf(run("grown in vitro and de novo", { latin: { italic: true } }), "in vitro"), [true]);
  assert.deepEqual(italicOf(run(["tested ", ["in vivo", "em"]], { latin: { italic: false } }), "in vivo"), [false]);
});

test("a number and its unit: a non-breaking space where they're closed up, not in identifiers or figure panels", () => {
  const st = { unit_space: "nbsp" };
  assert.equal(run("a 10kb window and 5mM salt for 30min", st).text, `a 10${NB}kb window and 5${NB}mM salt for 30${NB}min`);
  assert.equal(run("as in Fig. 3d and 2h, SFL1kb", st).fixes.length, 0);
  assert.equal(run("a 10 kb window", st).fixes.length, 0, "a space already");
});

test("ranges: an en dash, or Science's \"to\"; not from…to, coordinates, identifiers or dates", () => {
  const dash = { range: "–" };
  assert.equal(run("between 10-20 kb and 3 – 5 leaves", dash).text, "between 10-20 kb and 3–5 leaves", "between X-Y left: it reads as a range already");
  assert.equal(run("windows of 10-20 kb", dash).text, "windows of 10–20 kb");
  assert.equal(run("from 10 to 20 kb", dash).fixes.length, 0);
  assert.equal(run("at chr1:100-200, SFL-1-2 and 2020-11-14", dash).fixes.length, 0);
  assert.equal(run("increased 2 to 3 times", dash).text, "increased 2–3 times");
  assert.equal(run("windows of 10–20 kb, from 10–20 cm", { range: " to " }).text, "windows of 10 to 20 kb, from 10 to 20 cm");
});

test("small numbers: words or numerals before a word; measurements, statistics, labels, lists, ranges and series past nine left", () => {
  const words = { small: "words" };
  assert.equal(run("We sampled 3 trees and 2 leaves.", words).text, "We sampled three trees and 2 leaves.", "\"and 2\" is part of a list: left");
  assert.equal(run("We sampled 3 trees.", words).text, "We sampled three trees.");
  assert.equal(run("We kept 1 tree and saw 4 of the leaves.", words).text, "We kept one tree and saw four of the leaves.");
  assert.equal(run("after 3 days, in 2 or 3 trees, Figure 3 panels, 3 trees and 12 shrubs.", words).fixes.length, 0);
  // (units, statistics, labels, ranges, and series that go past nine)
  for (const t of ["cut 5 mm pieces", "for 3 h and 2 min at 4 dpi", "with n = 5 trees", "a 2-fold rise", "in Replicate 2 trees", "on chromosome 5 arms",
    "in Fig. 3 panels", "3–5 trees", "3 of 12 trees", "3, 7 and 15 plants", "at 3 times", "SFL-1 trees", "0.5 mM", "chr1:3 reads"]) {
    assert.equal(run(t, words).fixes.length, 0, t);
  }
  // (a year, a measurement or a decimal nearby isn't a series: "3 trees" still in words)
  assert.equal(run("In 2023 we sampled 3 trees at 25 °C and P = 0.05.", words).text, "In 2023 we sampled three trees at 25 °C and P = 0.05.");
  // (a sentence's start: a word with its capital)
  assert.equal(run("3 trees died.", words).text, "Three trees died.");
  const nums = { small: "numerals" };
  assert.equal(run("We sampled three trees.", nums).text, "We sampled 3 trees.");
  assert.equal(run("Three trees died, in two or three plots, after two days.", nums).fixes.length, 0);
});

test("small numbers as you type: once the next word is finished and isn't a unit", () => {
  const words = { small: "words" };
  const typed = (text) => {
    const { s, italic } = blockText(N.paragraph.create(null, schema.text(text)));
    return findIssues(s, italic, words, { typing: true }).filter((f) => f.last >= s.length - 1 && f.last <= s.length);
  };
  assert.equal(typed("We sampled 3 tree").length, 0, "the word isn't finished");
  assert.equal(typed("We sampled 3 trees ").length, 1);
  assert.equal(typed("We sampled 3 trees,").length, 1);
  assert.equal(typed("We cut 5 mm ").length, 0, "a unit");
  assert.equal(typed("We sampled 3 trees and more ").length, 0, "only what the character just ended");
});

test("ordinals: raised or on the line, as the journal prints them; a wrong ending left", () => {
  const raised = run("the 1st, 2nd, 3rd, 11th, 21st and 102nd leaves", { ordinal: "super" });
  assert.deepEqual(raised.runs.filter(([, m]) => m === "superscript").map(([t]) => t), ["st", "nd", "rd", "th", "st", "nd"]);
  assert.equal(raised.text, "the 1st, 2nd, 3rd, 11th, 21st and 102nd leaves");
  assert.equal(run("the 2st leaf and v1.2nd", { ordinal: "super" }).fixes.length, 0);
  assert.equal(run("on the 3rd day", { ordinal: "super" }).fixes[0].rule, "ordinal");
  const line = run(["the 3", ["rd", "superscript"], " day"], { ordinal: "line" });
  assert.deepEqual(line.runs, [["the 3rd day", ""]]);
  // (as you type: once something follows it)
  const typed = (text) => { const { s, italic } = blockText(N.paragraph.create(null, schema.text(text))); return findIssues(s, italic, { ordinal: "super" }, { typing: true }); };
  assert.equal(typed("the 3rd").length, 0);
  assert.equal(typed("the 3rd ").length, 1);
});

test("kept as typed: one place by the words round it, or a phrase wherever it is; the house style in effect", () => {
  const words = { small: "words" };
  const text = "We sampled 3 trees, then 3 trees again.";
  const { s } = blockText(N.paragraph.create(null, schema.text(text)));
  const first = keepKey(s, 11, 12);
  const kept = run(text, { ...words, keep: { instances: [first] } });
  assert.equal(kept.text, "We sampled 3 trees, then three trees again.");
  assert.equal(run("In Block 3 trees grew; 3 trees died.", { ...words, keep: { phrases: ["3 trees grew"] } }).text, "In Block 3 trees grew; three trees died.");
  // (Format's switches: the journal's house style, its ordinals; raised where it doesn't say)
  assert.deepEqual(houseNow({ small: "words" }, {}), { small: "words", ordinal: "super" });
  assert.deepEqual(houseNow({ small: "words", ordinal: "line" }, { house: false }), { ordinal: "line" });
  assert.deepEqual(houseNow({ small: "words" }, { ordinals: false }), { small: "words" });
  assert.equal(houseNow(null, { ordinals: false }), null);
  assert.deepEqual(houseNow(null, { keep: { phrases: ["x"] } }), { ordinal: "super", keep: { phrases: ["x"] } });
});

test("thousands: commas or a thin space, from four or five digits; years, coordinates and IDs left", () => {
  assert.equal(run("12345 reads in 2020, 1500 trees, chr1:12345678, SRR1234567", { thousands: { sep: ",", from: 4 } }).text,
    "12,345 reads in 2020, 1500 trees, chr1:12345678, SRR1234567");
  assert.equal(run("12,345 and 1,000 reads", { thousands: { sep: THIN, from: 5 } }).text, `12${THIN}345 and 1000 reads`);
  assert.equal(run("P = 0.0001 and 3.14159", { thousands: { sep: ",", from: 4 } }).fixes.length, 0);
});

test("% and °C; unit spellings", () => {
  assert.equal(run("5 % of trees at 25°C", { percent: { space: false }, celsius: { space: true } }).text, `5% of trees at 25${NB}°C`);
  assert.equal(run("5% and 6 %", { percent: { space: true } }).text, `5${NB}% and 6 %`, "a space already is fine");
  assert.equal(run("at 25 ° C", { celsius: { space: true } }).text, `at 25${NB}°C`);
  const units = { units: { h: "h", s: "s", mL: "mL", uL: "μL" } };
  assert.equal(run("3 hr, 10 secs, 5 mins, 2 ml and 5 ul, for 3 hours", units).text, "3 h, 10 s, 5 min, 2 mL and 5 μL, for 3 hours");
});

test("left alone: code and links; several rules together; as you type, only what the character just ended", () => {
  const all = { p: { letter: "P", italic: true, space: true, zero: true }, range: "–", thousands: { sep: ",", from: 4 }, unit_space: "nbsp" };
  assert.equal(run([["p<0.05 10-20", "code"]], all).fixes.length, 0);
  assert.equal(run("10000-20000 reads in 10-20kb windows", all).text, "10,000–20,000 reads in 10–20\u00A0kb windows", "a second pass for what overlapped");
  // As you type: the text up to the character just typed
  const { s, italic } = blockText(N.paragraph.create(null, schema.text("so p<0.05 and 10-20 ")));
  const typed = findIssues(s, italic, all, { typing: true }).filter((f) => (f.last ?? f.end) >= s.length - 1);
  assert.deepEqual(typed.map((f) => f.rule), ["range"], "only the range just finished");
  assert.equal(describeHouse(planHouse(N.doc.create(null, [N.paragraph.create(null, schema.text("p<0.05, p<0.01 and 10-20"))]), all)), "2 P values, 1 range");
});

// A stand-in for the editor's view with the plugins that put words in italics as you type: each
// character through handleTextInput, then in the text with the marks the cursor has, as typing does
async function typing(plugins, start = "") {
  let state = EditorState.create({ doc: N.doc.create(null, [N.paragraph.create(null, start ? schema.text(start) : null)]), plugins: [history(), ...plugins] });
  state = state.apply(state.tr.setSelection(TextSelection.atEnd(state.doc)));
  const view = { get state() { return state; }, dispatch(tr) { state = state.apply(tr); } };
  return {
    get state() { return state; },
    dispatch: (tr) => view.dispatch(tr),
    async type(text) {
      for (const ch of text) {
        const at = state.selection.from;
        for (const p of plugins) p.props.handleTextInput.call(p, view, at, at, ch);
        view.dispatch(state.tr.insertText(ch));
        await Promise.resolve();
      }
    },
    italic: () => { const out = []; state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type === M.em)) out.push(n.text); return true; }); return out; },
  };
}
const LATIN_STYLE = { latin: { italic: true }, etal: { italic: true } };
const house = () => houseStylePlugin({ style: () => LATIN_STYLE, on: () => true });

test("as you type: only the Latin phrase itself goes italic, whatever follows it", async () => {
  for (const phrase of ["in vitro", "in vivo", "in situ", "in planta", "ex vivo", "ex situ", "de novo", "in silico", "per se", "ad hoc", "a priori", "sensu lato", "sensu stricto", "et al."]) {
    for (const after of [" and then more words.", ", but not here.", ". Then a sentence.", ") closed it"]) {
      const t = await typing([house()]);
      await t.type(`Grown ${phrase}${after}`);
      assert.deepEqual(t.italic(), [phrase], `${phrase}${after}`);
      assert.equal(t.state.doc.textContent, `Grown ${phrase}${after}`);
    }
  }
});

test("as you type: a word that only starts like a Latin phrase stays as typed", async () => {
  const t = await typing([house()]);
  await t.type("Shoots per seedling, per second, a prioritized list.");
  assert.deepEqual(t.italic(), []);
});

test("typing goes on plain after a phrase house style put in italics: back at its end later, or pasted with the cursor after it", async () => {
  const t = await typing([house()]);
  await t.type("Grown in vitro x");
  t.dispatch(t.state.tr.delete(t.state.selection.from - 2, t.state.selection.from));   // (back to the phrase's end)
  await t.type(" again here");
  assert.deepEqual(t.italic(), ["in vitro"]);
  // (what a paste does, a moment after: the cursor still at the phrase's end)
  const p = await typing([house()], "Grown in vitro");
  p.dispatch(applyHouse(p.state, planHouse(p.state.doc, LATIN_STYLE, { typing: true })));
  await p.type(" again");
  assert.deepEqual(p.italic(), ["in vitro"]);
  // (italics you turned on yourself go on)
  const m = await typing([house()]);
  await m.type("Grown ");
  m.dispatch(m.state.tr.addStoredMark(M.em.create()));
  await m.type("in vitro assays");
  assert.deepEqual(m.italic(), ["in vitro assays"]);
});
