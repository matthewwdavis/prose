// Spelling (grammar.js): the Mac's misspelled words as issues, and the words no spelling checker flags:
// those prose knows (species and gene names, your abbreviations, words you've added), and, as Word
// leaves them by default, words in capitals, with a digit, or in a web or email address.
import { test } from "node:test";
import assert from "node:assert/strict";
import { macIssues, knownWords, spellingSkip, DEFAULTS, MAC_SPELLING } from "../src/grammarcore.js";
import { makeLists } from "../src/italics.js";

test("the Mac's misspelled words become spelling issues, suggestions to come", () => {
  const text = "We recieve samples.";
  const [i] = macIssues(text, [[3, 10], [5, 99]]);
  assert.equal(macIssues(text, [[3, 10], [5, 99]]).length, 1, "a range past the text is dropped");
  assert.equal(i.problem, "recieve");
  assert.equal(i.source, MAC_SPELLING);
  assert.equal(i.category, "spelling");
  assert.equal(i.mac, true);
  assert.deepEqual(i.suggestions, []);
});

test("words prose knows, acronyms, words with digits and addresses aren't flagged", () => {
  const known = knownWords({ lists: makeLists({ genes: ["FT1"] }), abbreviations: ["SNV", "DeepVariant"], words: ["seedlots"] });
  const skip = (text, word) => { const a = text.indexOf(word); return spellingSkip(text, a, a + word.length, known); };
  const t = "Helianthus annuus seedlots, DeepVariant calls, GATK, SFL-1 and www.examplelab.org or a.lab@fieldlab.edu; teh recieve.";
  for (const w of ["Helianthus", "annuus", "seedlots", "DeepVariant", "GATK", "SFL-1", "examplelab", "fieldlab"]) assert.equal(skip(t, w), true, w);
  for (const w of ["teh", "recieve"]) assert.equal(skip(t, w), false, w);
  assert.equal(spellingSkip("Helianthus's bark", 0, 12, known), true, "a known word's possessive");
});

test("Harper's spelling and its split-words rule are off by default", () => {
  assert.ok(DEFAULTS.harperOff.includes("SpellCheck"));
  assert.ok(DEFAULTS.harperOff.includes("SplitWords"));
});

test("the scientific dictionary's words: a lowercase entry in any case, one with capitals as written, an epithet after its genus", async () => {
  const { sciKey, prevWord } = await import("../src/grammarcore.js");
  const sci = new Map([[sciKey("", "aneuploidy"), true], [sciKey("Helianthus", "annuus"), true], [sciKey("H.", "annuus"), true], [sciKey("", "Helianthus"), true]]);
  const known = knownWords({ words: ["haplotype", "DNase"], sci });
  const skip = (text, word) => { const a = text.indexOf(word); return spellingSkip(text, a, a + word.length, known); };
  assert.equal(skip("Aneuploidy is common.", "Aneuploidy"), false, "asked as written: the dictionary's answer was for 'aneuploidy' only");
  assert.equal(known.has("Haplotype"), true, "a lowercase word of yours at the start of a sentence");
  assert.equal(known.has("dnase"), false, "one with capitals only as written");
  assert.equal(skip("In Helianthus annuus trees", "annuus"), true, "an epithet after its genus");
  assert.equal(skip("In H. annuus trees", "annuus"), true, "after its genus's initial");
  assert.equal(skip("A annuus tree", "annuus"), false, "an epithet alone isn't known");
  assert.equal(prevWord("Capsella bursa-pastoris", "Capsella bursa-".length), "Capsella", "the word before the hyphenated one");
  assert.equal(prevWord("(Helianthus annuus)", 13), "Helianthus");
  assert.equal(prevWord("annuus", 0), "");
});

// The window's side of grammar.js (Grammar.run), with Python's answers stubbed: rpc.js posts to the
// local server, so fetch is replaced; the Mac's platform is set before the modules load
async function grammarWith(answers) {
  globalThis.location ??= { pathname: "/ui/index.html", search: "", href: "http://127.0.0.1/ui/index.html" };
  Object.defineProperty(globalThis, "navigator", { value: { platform: "MacIntel", userAgent: "Mac" }, configurable: true });
  const calls = [];
  globalThis.fetch = async (_url, req) => {
    const { method, args } = JSON.parse(req.body);
    calls.push({ method, args });
    const a = answers[method];
    const result = typeof a === "function" ? a(...args) : a;
    return { json: async () => (result instanceof Error ? { error: result.message } : { result: result ?? null }) };
  };
  const { Grammar } = await import("../src/grammar.js");
  const { EditorState } = await import("prosemirror-state");
  const { schema } = await import("../src/schema.js");
  const { grammarPlugin } = await import("../src/grammarcore.js");
  const N = schema.nodes;
  const doc = N.doc.create(null, [N.title.create(null, schema.text("T")), N.paragraph.create(null, schema.text("Teh aneuploidy in Helianthus annuus was recieve."))]);
  const app = { prefs: { grammar: { live: true } }, settings: {}, spellingLanguage: () => "en-US", italicLists: () => null, abbrevDefs: () => new Map(),
    view: { state: EditorState.create({ doc, plugins: [grammarPlugin()] }) } };
  app.rawDispatch = (tr) => { app.view.state = app.view.state.apply(tr); };
  const g = new Grammar(app);
  return { g, app, calls };
}

test("a checker that fails leaves the others' issues and is logged: Harper throwing, the Mac's spelling still underlines", async () => {
  const { g, calls } = await grammarWith({
    scidict_status: { installed: true, parts: [], mine: null },
    spelling_check: (texts) => texts.map((t) => ["Teh", "aneuploidy", "annuus", "recieve"].map((w) => [t.indexOf(w), t.indexOf(w) + w.length]).filter(([a]) => a >= 0)),
    scidict_known: (items) => items.map(([w, prev]) => w === "aneuploidy" || (w === "annuus" && prev === "Helianthus") || w === "Helianthus"),
    log_error: true,
  });
  g.lintText = async () => { throw new Error("Harper's WebAssembly didn't load"); };
  await g.run();
  const flagged = g.issues.filter((i) => i.mac).map((i) => i.problem);
  assert.deepEqual(flagged, ["Teh", "recieve"], "the Mac's issues, less the scientific dictionary's words");
  assert.ok(calls.some((c) => c.method === "log_error" && /Harper/.test(c.args[0])), "the failure in prose's log");
  assert.deepEqual(calls.find((c) => c.method === "spelling_check").args[1], "en-US");
  const asked = calls.filter((c) => c.method === "scidict_known");
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].args[1], [1, 2, 3, 4], "the parts that are on");
  await g.run();
  assert.equal(calls.filter((c) => c.method === "scidict_known").length, 1, "each word asked once");
  assert.equal(calls.filter((c) => c.method === "log_error").length, 1, "each failure logged once");
});

test("the Mac's spelling failing doesn't stop Harper's issues", async () => {
  const { g } = await grammarWith({ scidict_status: { installed: false }, spelling_check: new Error("no checker"), log_error: true });
  g.lintText = async (text) => [{ source: "Harper", rule: "Rule", kind: "Grammar", category: "grammar", message: "m", problem: "Teh", start: 0, end: 3, suggestions: [] }];
  await g.run();
  assert.deepEqual(g.issues.map((i) => i.source), ["Harper"]);
});
