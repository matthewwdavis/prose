// archive in the editor (archivelink.js): references dragged in from archive, keys kept apart for two
// papers (4.7 rule 6), the notice's words, and what the References pane says of each entry.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.location ||= { pathname: "/ui/index.html", search: "" };
const { archiveUrls, keysOfCitationText, freeKey, sameArchive, noticeText, sourceLine, ArchiveLink } = await import("../src/archivelink.js");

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
