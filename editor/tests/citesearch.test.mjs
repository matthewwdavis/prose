// Searching references in Insert Citation (citesearch.js; the libraries' search is citations.py's
// match_score, with the same rules: tests/test_citations.py). The failing searches are Matthew's
// own library's (22 Nov 2026): surnames typed without their accents, the journal, "Smith, 2020",
// "Smith et al. 2020", a given name, and a common surname drowned by other matches.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.location ||= { pathname: "/ui/index.html", search: "" };
const { fold, parseQuery, matchScore, searchEntries, samePaper } = await import("../src/citesearch.js");
const { clickAction, returnAction, toggleChosen, toCite } = await import("../src/cite.js");

const REFS = [
  { id: "Bradai2019-yf", title: "Somatic embryogenesis in olive", author: [{ family: "Bradaï", given: "Fatiha" }, { family: "Sánchez-Romero", given: "Carolina" }],
    "container-title": "Sci. Hortic. (Amsterdam)", issued: { "date-parts": [[2019]] } },
  { id: "DAmico2022", title: "Genetic diversity of almond", author: [{ family: "D’Amico-Willman", given: "Katherine" }], issued: { "date-parts": [[2022]] }, DOI: "https://doi.org/10.1093/hr/uhac001" },
  { id: "Nik2012", title: "Mutational processes molding the genomes of 21 breast cancers", author: [{ family: "Nik-Zainal" }, { family: "Langerød" }, { family: "Børresen-Dale" }],
    "container-title": "Cell", issued: { "date-parts": [[2012]] } },
  { id: "Wang2019", title: "Climate and lipid profiles", author: [{ family: "Wang" }], issued: { "date-parts": [[2019]] } },
  { id: "Li2020", title: "Leaf development", author: [{ family: "Li", given: "Wei" }, { family: "Zhu" }], issued: { "date-parts": [[2020]] }, "container-title": "Ann. Bot." },
  { id: "Muller1990", title: "Weeds", author: [{ family: "Müller", given: "Jürgen" }], issued: { "date-parts": [[1990]] } },
];
const find = (q) => searchEntries(q, REFS).map((r) => r.id);

test("accents, apostrophes and special letters are ignored both ways", () => {
  assert.equal(fold("Bradaï Müller Børresen D’Amico Straße"), "bradai muller borresen damico strasse");
  assert.deepEqual(find("Bradai"), ["Bradai2019-yf"]);
  assert.deepEqual(find("Sanchez-Romero"), ["Bradai2019-yf"]);
  assert.deepEqual(find("sanchezromero"), ["Bradai2019-yf"]);
  assert.deepEqual(find("muller"), ["Muller1990"]);
  assert.deepEqual(find("Müller"), ["Muller1990"]);
  assert.deepEqual(find("Langerod"), ["Nik2012"]);
  assert.deepEqual(find("Borresen"), ["Nik2012"]);
  assert.deepEqual(find("D'Amico"), ["DAmico2022"]);
  assert.deepEqual(find("damico"), ["DAmico2022"]);
});

test("any author, any title word, in any order, part of a word, given names, year, journal", () => {
  assert.deepEqual(find("Sánchez"), ["Bradai2019-yf"]);              // (the second author)
  assert.deepEqual(find("olive embryo"), ["Bradai2019-yf"]);          // (any order, part of a word)
  assert.deepEqual(find("Carolina Sanchez"), ["Bradai2019-yf"]);      // (a given name)
  assert.deepEqual(find("Sci Hortic"), ["Bradai2019-yf"]);            // (the journal)
  assert.deepEqual(find("cell breast"), ["Nik2012"]);
  assert.deepEqual(find("2012"), ["Nik2012"]);
});

test("citations typed as they print still find the paper", () => {
  assert.deepEqual(find("Bradaï, 2019"), ["Bradai2019-yf"]);
  assert.deepEqual(find("Bradai et al. 2019"), ["Bradai2019-yf"]);
  assert.deepEqual(find("(Li and Zhu, 2020)"), ["Li2020"]);
  assert.deepEqual(find("Li & Zhu 2020"), ["Li2020"]);
});

test("a DOI, bare or as a link, finds its paper", () => {
  assert.deepEqual(find("10.1093/hr/uhac001"), ["DAmico2022"]);
  assert.deepEqual(find("https://doi.org/10.1093/HR/uhac001"), ["DAmico2022"]);
  assert.deepEqual(find("doi:10.1093/hr/uhac001."), ["DAmico2022"]);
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

// (Matthew, 10 Dec 2026: "the window closes after 1 is selected": click to collect, then Insert)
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
