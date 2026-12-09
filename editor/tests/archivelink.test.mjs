// archive in the editor (archivelink.js): references dragged in from archive, keys kept apart for two
// papers (4.7 rule 6), the notice's words, and what the References pane says of each entry.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.location ||= { pathname: "/ui/index.html", search: "" };
const { archiveUrls, keysOfCitationText, freeKey, sameArchive, noticeText, sourceLine, ArchiveLink, swapKeys, swapAttrs, publishedText, publishedLine, swappedText } = await import("../src/archivelink.js");

const LIB = "0b6f6a52-3b0e-4c47-9d5e-2f9a1c3e7d10";

test("archive links in a drag's uri-list", () => {
  const text = `# dragged from archive\r\narchive://ref/${LIB}/r7k2m9q4x1ab\nhttps://example.org/paper\narchive://ref/${LIB}/r000000000ab/\n`;
  assert.deepEqual(archiveUrls(text), [`archive://ref/${LIB}/r7k2m9q4x1ab`, `archive://ref/${LIB}/r000000000ab/`]);
  assert.deepEqual(archiveUrls(""), []);
  assert.deepEqual(archiveUrls("archive://ref/x/R7K2"), []);
});

test("a citation as text: its keys, or nothing", () => {
  assert.deepEqual(keysOfCitationText("[@Lee2020-ab; @Kim2019-qq]"), ["Lee2020-ab", "Kim2019-qq"]);
  assert.deepEqual(keysOfCitationText(" [@li2009fast] "), ["li2009fast"]);
  assert.deepEqual(keysOfCitationText("@zotero:ABCD1234"), ["zotero:ABCD1234"]);
  assert.equal(keysOfCitationText("see [@Lee2020-ab]"), null);
  assert.equal(keysOfCitationText("plain words"), null);
  assert.equal(keysOfCitationText("[@a; b]"), null);
  assert.equal(keysOfCitationText(""), null);
});

test("two papers with one key: the incoming one is key-2", () => {
  assert.equal(freeKey("Lee2020-ab", ["Kim2019"]), "Lee2020-ab");
  assert.equal(freeKey("Lee2020-ab", ["Lee2020-ab"]), "Lee2020-ab-2");
  assert.equal(freeKey("Lee2020-ab", ["Lee2020-ab", "Lee2020-ab-2"]), "Lee2020-ab-3");
});

test("the same archive reference", () => {
  const a = { _archive: { library: LIB, id: "r7k2m9q4x1ab" } };
  assert.equal(sameArchive(a, { _archive: { library: LIB, id: "r7k2m9q4x1ab" } }), true);
  assert.equal(sameArchive(a, { _archive: { library: "other", id: "r7k2m9q4x1ab" } }), false);
  assert.equal(sameArchive(a, {}), false);
  assert.equal(sameArchive({}, {}), false);
});

test("the notice's words", () => {
  assert.equal(noticeText({ added: [{}, {}, {}], who: "Giulia", target: { folderName: "From pbts", libraryName: "My Library" } }),
    "3 references from Giulia were added to your library (in “From pbts”, My Library).");
  assert.equal(noticeText({ added: [{}], target: {} }), "1 reference was added to your library.");
  assert.equal(noticeText({ added: [], missing: ["a"] }), "One reference this document cites isn't in your library.");
  assert.equal(noticeText({ added: [], missing: ["a", "b"] }), "2 references this document cites aren't in your library.");
  assert.equal(noticeText({ added: [], missing: [] }), "");
});

test("the picker's line names archive's libraries", () => {
  assert.equal(sourceLine({ archive: { enabled: true, libraries: [{ name: "Mine" }, { name: "Lab" }] } }), "archive: Mine, Lab");
  assert.equal(sourceLine({ archive: { enabled: false, libraries: [{ name: "Mine" }] } }), "archive: off");
  assert.equal(sourceLine({ archive: { libraries: [] } }), "");
  assert.equal(sourceLine({}), "");
});

test("what the References pane says of each entry", () => {
  const link = new ArchiveLink({});
  link.state = { libraries: 1, known: { a: { library: LIB, id: "r1", libraryName: "My Library", how: "doi" } },
    differs: [{ key: "a", library: LIB, id: "r1", fields: ["title", "pages"] }],
    close: [{ key: "c", library: LIB, id: "r3", mine: { title: "Nearly <b>this</b>", authors: "Lee", year: "2020" } }],
    missing: ["b", "c"], added: [] };
  const a = link.paneExtras("a");
  assert.match(a, /Differs from your library \(title, pages\)/);
  assert.match(a, /Use Mine.*Use Theirs.*Update My Library/s);
  assert.match(a, /In My Library/);
  assert.match(a, /Show in archive/);
  assert.match(link.paneExtras("b"), /Not in your library.*Add to My Library/s);
  const c = link.paneExtras("c");
  assert.match(c, /May be “Nearly &lt;b&gt;this&lt;\/b&gt;”/);
  assert.match(c, /Same Paper.*Different Paper/s);
  assert.doesNotMatch(c, /Add to My Library/);   // (asked about first)
  assert.equal(link.paneExtras("zzz"), "");
  link.state.libraries = 0;
  assert.equal(link.paneExtras("b"), "");   // (no archive library: nothing said)
});

test("items for the picker from what archive sends", () => {
  const sent = [{ id: "Lee2020-ab", title: "T", _archive: { library: LIB, id: "r1" } }];
  assert.deepEqual(ArchiveLink.items(sent), [{ key: "Lee2020-ab", csl: sent[0], archive: { library: LIB, id: "r1" } }]);
  const picked = { key: "k", csl: { id: "k" } };
  assert.deepEqual(ArchiveLink.items([picked]), [picked]);
});

// Preprints since published

test("a citation's keys with a preprint swapped for its paper", () => {
  assert.deepEqual(swapKeys(["a", "pre", "b"], { pre: "paper" }), ["a", "paper", "b"]);
  assert.deepEqual(swapKeys(["paper", "pre"], { pre: "paper" }), ["paper"]);   // (the paper cited there already: once)
  assert.deepEqual(swapKeys(["x", "y"], { x: ["p", "q"], y: [] }), ["p", "q"]);   // (archive's replaces: several for one)
  assert.deepEqual(swapKeys(["a"], {}), ["a"]);
  // (a paper's own page goes with it to its new key: citeforms.js each)
  assert.deepEqual(swapAttrs({ keys: ["pre", "b"], form: "normal", prefix: "", suffix: "p. 5", each: { pre: { prefix: "", suffix: "p. 3" } } }, { pre: "paper" }),
    { keys: ["paper", "b"], form: "normal", prefix: "", suffix: "p. 5", each: { paper: { prefix: "", suffix: "p. 3" } } });
  assert.equal(swapAttrs({ keys: ["a"], each: null }, { a: "b" }).each, null);
  assert.deepEqual(swapKeys([], { a: "b" }), []);
});

test("the published-versions notice's words", () => {
  assert.equal(publishedText([{}]), "A preprint you cite has been published");
  assert.equal(publishedText([{}, {}]), "2 preprints you cite have been published");
  assert.equal(publishedText([]), "");
  assert.equal(publishedLine({ key: "Okafor2023-pre", label: "Okafor 2023", server: "bioRxiv", journal: "Genetics", year: "2025" }),
    "Okafor 2023 (bioRxiv), published in Genetics (2025)");
  assert.equal(publishedLine({ key: "k", journal: "", year: "" }), "k, published in a journal");
});

test("what citing anew says when the published paper is cited", () => {
  assert.equal(swappedText([{ paper: { journal: "Genetics", year: "2025" } }]), "Cited the published paper (Genetics 2025) in place of the preprint.");
  assert.equal(swappedText([{ paper: {}, added: true }]), "Cited the published paper in place of the preprint. It was added to your library, linked to its preprint.");
  assert.equal(swappedText([{ paper: {} }, { paper: {} }]), "Cited the published papers of 2 preprints in their place.");
  assert.equal(swappedText([]), "");
});

test("the References pane marks a cited preprint since published, with Replace", () => {
  const link = new ArchiveLink({});
  link.state = { libraries: 1, known: {}, differs: [{ key: "pre", library: LIB, id: "r1", fields: ["title"], preprint: "r9" }], close: [], missing: [], added: [] };
  link.published = [{ key: "pre", journal: "Genetics", year: "2025" }];
  const html = link.paneExtras("pre");
  assert.match(html, /Published since: Genetics \(2025\)/);
  assert.match(html, /data-arch="replace"/);
  assert.doesNotMatch(html, /Update My Library/);   // (a folded preprint's details are kept, not the paper's to change)
});

test("a highlight dragged from archive: its words, its paper's key, and the page as the citation's suffix", async () => {
  const { quoteOf, QUOTE_TYPE } = await import("../src/archivelink.js");
  assert.equal(QUOTE_TYPE, "application/x-archive-quote");
  const q = quoteOf(JSON.stringify({ text: " Plants grew\n taller ", key: "Okafor2019-ab", locator: "4", label: "page", ref: "r7k2m9q4x1ab", library: LIB }));
  assert.deepEqual(q, { text: "Plants grew taller", key: "Okafor2019-ab", suffix: ", p. 4", url: `archive://ref/${LIB}/r7k2m9q4x1ab` });
  assert.equal(quoteOf(JSON.stringify({ text: "x", key: "k", locator: "4-6" })).suffix, ", pp. 4-6");
  assert.equal(quoteOf(JSON.stringify({ text: "x", key: "k", locator: "" })).suffix, "");
  assert.equal(quoteOf(JSON.stringify({ text: "x", key: "k", locator: "2", label: "chapter" })).suffix, ", chap. 2");
  assert.equal(quoteOf("not json"), null);
  assert.equal(quoteOf(JSON.stringify({ text: "", key: "k" })), null);
  assert.equal(quoteOf(JSON.stringify({ text: "x", key: "bad key" })), null);
});

test("without archive (no library on this computer, hello's archive false) nothing of it shows or is asked", async () => {
  const link = new ArchiveLink({ info: { archive: false } });
  assert.equal(link.present, false);
  assert.equal(link.settingsHTML({}, { libraries: [] }), "");
  assert.equal(link.pasteCite("[@Smith2020]"), false);
  const items = [{ key: "Smith2020", csl: { id: "Smith2020", title: "T" } }];
  const ruled = await link.citeRule(items);   // (no call made: rpc would fail here without a page)
  assert.deepEqual(ruled, { items, swaps: [] });
  assert.deepEqual(await link.checkPublished(), []);
  await link.afterCite([{ id: "Smith2020" }]);
  const shown = new ArchiveLink({ info: { archive: true } });
  assert.equal(shown.present, true);
  assert.match(shown.settingsHTML({}, { libraries: [] }), /archive/);
});

