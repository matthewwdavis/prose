// Searching references in Insert Citation (citesearch.js; the libraries' search is citations.py's
// match_score, with the same rules: tests/test_citations.py). The failing searches are a real
// library's (22 Nov 2026): surnames typed without their accents, the journal, "Smith, 2020",
// "Smith et al. 2020", a given name, and a common surname drowned by other matches.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.location ||= { pathname: "/ui/index.html", search: "" };
const { fold, parseQuery, matchScore, searchEntries, samePaper, asciiLower, sameDoi, doiKey, bareDoi } = await import("../src/citesearch.js");
import { readFileSync } from "node:fs";
const { clickAction, returnAction, toggleChosen, toCite } = await import("../src/cite.js");

const REFS = [
  { id: "Bradai2019-yf", title: "Somatic embryogenesis in olive", author: [{ family: "Bradaï", given: "Fatiha" }, { family: "Sánchez-Romero", given: "Carolina" }],
    "container-title": "Sci. Hortic. (Amsterdam)", issued: { "date-parts": [[2019]] } },
  { id: "DAmico2022", title: "Genetic diversity of hazel", author: [{ family: "D’Amico-Ferrante", given: "Lucia" }], issued: { "date-parts": [[2022]] }, DOI: "https://doi.org/10.5555/hr.2022.001" },
  { id: "Ost2012", title: "Growth rings in 21 birch trees", author: [{ family: "Ost-Halvorsen" }, { family: "Fjellerød" }, { family: "Bøllingsen-Vik" }],
    "container-title": "Journal of Tree Cell Studies", issued: { "date-parts": [[2012]] } },
  { id: "Wang2019", title: "Climate and lipid profiles", author: [{ family: "Wang" }], issued: { "date-parts": [[2019]] } },
  { id: "Li2020", title: "Leaf development", author: [{ family: "Li", given: "Wei" }, { family: "Zhu" }], issued: { "date-parts": [[2020]] }, "container-title": "Ann. Bot." },
  { id: "Muller1990", title: "Weeds", author: [{ family: "Müller", given: "Jürgen" }], issued: { "date-parts": [[1990]] } },
];
const find = (q) => searchEntries(q, REFS).map((r) => r.id);

test("accents, apostrophes and special letters are ignored both ways", () => {
  assert.equal(fold("Bradaï Müller Bøllingsen D’Amico Straße"), "bradai muller bollingsen damico strasse");
  assert.deepEqual(find("Bradai"), ["Bradai2019-yf"]);
  assert.deepEqual(find("Sanchez-Romero"), ["Bradai2019-yf"]);
  assert.deepEqual(find("sanchezromero"), ["Bradai2019-yf"]);
  assert.deepEqual(find("muller"), ["Muller1990"]);
  assert.deepEqual(find("Müller"), ["Muller1990"]);
  assert.deepEqual(find("Fjellerod"), ["Ost2012"]);
  assert.deepEqual(find("Bollingsen"), ["Ost2012"]);
  assert.deepEqual(find("D'Amico"), ["DAmico2022"]);
  assert.deepEqual(find("damico"), ["DAmico2022"]);
});

test("any author, any title word, in any order, part of a word, given names, year, journal", () => {
  assert.deepEqual(find("Sánchez"), ["Bradai2019-yf"]);              // (the second author)
  assert.deepEqual(find("olive embryo"), ["Bradai2019-yf"]);          // (any order, part of a word)
  assert.deepEqual(find("Carolina Sanchez"), ["Bradai2019-yf"]);      // (a given name)
  assert.deepEqual(find("Sci Hortic"), ["Bradai2019-yf"]);            // (the journal)
  assert.deepEqual(find("cell birch"), ["Ost2012"]);
  assert.deepEqual(find("2012"), ["Ost2012"]);
});

test("citations typed as they print still find the paper", () => {
  assert.deepEqual(find("Bradaï, 2019"), ["Bradai2019-yf"]);
  assert.deepEqual(find("Bradai et al. 2019"), ["Bradai2019-yf"]);
  assert.deepEqual(find("(Li and Zhu, 2020)"), ["Li2020"]);
  assert.deepEqual(find("Li & Zhu 2020"), ["Li2020"]);
});

test("a DOI, bare or as a link, finds its paper", () => {
  assert.deepEqual(find("10.5555/hr.2022.001"), ["DAmico2022"]);
  assert.deepEqual(find("https://doi.org/10.5555/HR.2022.001"), ["DAmico2022"]);
  assert.deepEqual(find("doi:10.5555/hr.2022.001."), ["DAmico2022"]);
  assert.deepEqual(find("10.1000/none"), []);
});

test("the best matches come first: a surname before a part of a word", () => {
  // ("li" is in "lipid" and "climate" too; the paper by Li comes first)
  assert.equal(find("li")[0], "Li2020");
  assert.ok(find("li").includes("Wang2019"));
  assert.ok(matchScore("li", REFS[4]) > matchScore("li", REFS[3]));
  assert.equal(matchScore("nothing", REFS[0]), 0);
  assert.equal(parseQuery("   "), null);
  // (only fillers: searched for as they are)
  assert.deepEqual(parseQuery("et al").words, ["et", "al"]);
});

test("the same paper: the same DOI, else the same title and year", () => {
  assert.ok(samePaper({ DOI: "10.1/A" }, { DOI: "https://doi.org/10.1/a".replace("https://doi.org/", "") }));
  assert.ok(samePaper({ title: "Leaf  development!", issued: { "date-parts": [[2020]] } }, REFS[4]));
  assert.ok(!samePaper({ title: "Leaf development", issued: { "date-parts": [[2021]] } }, REFS[4]));
});

// (10 Dec 2026: "the window closes after 1 is selected": click to collect, then Insert)
test("a click collects (⌘ or ⇧ held or not); a double-click's second press cites straight away", () => {
  assert.equal(clickAction({ detail: 1 }), "gather");
  assert.equal(clickAction({}), "gather");
  assert.equal(clickAction({ detail: 1, metaKey: true }), "gather");
  assert.equal(clickAction({ detail: 1, shiftKey: true }), "gather");
  assert.equal(clickAction({ detail: 2 }), "insert");
});

test("Return cites; ⌘↩, Ctrl+↩ or ⇧↩ collects the marked paper", () => {
  assert.equal(returnAction({ key: "Enter" }), "insert");
  assert.equal(returnAction({ key: "Enter", metaKey: true }), "gather");
  assert.equal(returnAction({ key: "Enter", ctrlKey: true }), "gather");
  assert.equal(returnAction({ key: "Enter", shiftKey: true }), "gather");
});

test("several collected are cited as one citation, in the order chosen; one taken out is left out", () => {
  const a = { key: "a" }, b = { key: "b" }, c = { key: "c" };
  const chosen = new Map();
  assert.equal(toggleChosen(chosen, c), true);
  toggleChosen(chosen, a);
  toggleChosen(chosen, b);
  assert.deepEqual(toCite(chosen).map((x) => x.key), ["c", "a", "b"]);
  assert.equal(toggleChosen(chosen, a), false);
  assert.deepEqual(toCite(chosen).map((x) => x.key), ["c", "b"]);
  // (the marked paper only counts when none are chosen)
  assert.deepEqual(toCite(chosen, null, a).map((x) => x.key), ["c", "b"]);
  assert.deepEqual(toCite(new Map(), null, a).map((x) => x.key), ["a"]);
  assert.deepEqual(toCite(new Map()), []);
});

test("a double-click cites that paper alone, or after those already chosen", () => {
  const a = { key: "a" }, b = { key: "b" };
  // (its first press collected it: cited once)
  const one = new Map();
  toggleChosen(one, a);
  assert.deepEqual(toCite(one, a).map((x) => x.key), ["a"]);
  assert.deepEqual(toCite(new Map(), a).map((x) => x.key), ["a"]);
  const some = new Map([["b", b]]);
  assert.deepEqual(toCite(some, a).map((x) => x.key), ["b", "a"]);
});

test("a DOI is the same in any case, but a character outside ASCII is never folded into a plain one", () => {
  // (labapp ids.ascii_lower, review S3: the Kelvin sign "\u212a" is not "K")
  assert.equal(asciiLower("10.5555/ABC\u212a"), "10.5555/abc\u212a");
  assert.equal(sameDoi("https://doi.org/10.5555/QUILL.2021.1", "doi:10.5555/quill.2021.1."), true);
  assert.equal(sameDoi("10.5555/QUILK.2021.1", "10.5555/QUIL\u212a.2021.1"), false);
  assert.equal(sameDoi("", ""), false);
  assert.equal(samePaper({ DOI: "10.5555/KAB.1" }, { DOI: "10.5555/\u212aAB.1" }), false);
  assert.equal(samePaper({ DOI: "10.5555/KAB.1" }, { DOI: "10.5555/kab.1" }), true);
  assert.equal(parseQuery("10.5555/\u212aAB.1").doi, "10.5555/\u212aab.1");
});

test("the same DOI is Python's rule exactly: every case in the shared list (tests/data/doi_cases.json)", () => {
  // (final review S2: the editor and Python disagreed on "10.5555/a b", "%2F", ")", ">", ":", "'", prefixes)
  const data = JSON.parse(readFileSync(new URL("../../tests/data/doi_cases.json", import.meta.url), "utf8"));
  const wrong = [];
  for (const c of data.cases) {
    const got = { key: doiKey(c.input), bare: bareDoi(c.input) };
    if (got.key !== c.key || got.bare !== c.bare) wrong.push({ input: c.input, want: { key: c.key, bare: c.bare }, got });
  }
  assert.deepEqual(wrong, []);
  for (const [a, b, same] of data.same) assert.equal(sameDoi(a, b), same, `${a} / ${b}`);
  assert.equal(sameDoi("10.5555/a b", "10.5555/a c"), false);
  assert.ok(data.cases.length >= 80);
});

