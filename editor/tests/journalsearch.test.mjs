// Find a Journal (journalsearch.js): each result's row says where the journal is and how far it's
// been checked (Verified / Community), and its ISSNs; journals taken from an answer replace the
// editor's list in place.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.location = { pathname: "/t/ui/index.html", search: "" };   // (rpc.js reads them as it loads)
const { badgeHtml, resultRow, tookJournals, BADGES, awayJournals, isAway, hereText, failedText, journalHere } = await import("../src/journalsearch.js");

test("badges: Verified green, Community grey, none for an unknown level", () => {
  assert.match(badgeHtml("verified"), /journal-badge-verified[^>]*>Verified</);
  assert.match(badgeHtml("verified"), /#2e7d32/);
  assert.match(badgeHtml("community"), /journal-badge-community[^>]*>Community</);
  assert.match(badgeHtml("community"), /title="Shared by someone/);
  assert.equal(badgeHtml("whatever"), "");
  assert.deepEqual(Object.keys(BADGES), ["verified", "community", "unverified"]);
});

test("a result's row: name, badge, publisher, ISSNs, where it is", () => {
  const row = resultRow({ id: "tree_genetics_genomes", name: "Tree Genetics & Genomes", verified: "community", publisher: "Springer",
    issn: ["1614-2942", "1614-2950"], where: "library", needs: [] });
  assert.match(row, /value="tree_genetics_genomes"/);
  assert.match(row, /<b>Tree Genetics &amp; Genomes<\/b>/);
  assert.match(row, /Springer · ISSN 1614-2942, 1614-2950 · from the library/);
  assert.match(row, /Community/);
  const here = resultRow({ id: "nature", name: "Nature", verified: "verified", publisher: "Springer Nature", issn: [], where: "built_in" });
  assert.match(here, /Springer Nature · on this computer/);
  assert.doesNotMatch(here, /ISSN/);
  const needs = resultRow({ id: "x", name: "X", verified: "community", where: "library", needs: ["x.cls"], issn: [] });
  assert.match(needs, /LaTeX needs its publisher’s files/);
});

test("journals from an answer replace the editor's list in place", () => {
  const app = { info: { journals: { nature: { name: "Nature" }, gone: {} } } };
  const same = app.info.journals;
  tookJournals(app, { nature: { name: "Nature" }, tree_genetics_genomes: { name: "Tree", library: true } });
  assert.equal(app.info.journals, same);
  assert.deepEqual(Object.keys(app.info.journals), ["nature", "tree_genetics_genomes"]);
  tookJournals(app, null);
  assert.equal(Object.keys(app.info.journals).length, 2);
});

test("the journals not on this computer: listed until they're here, counted, and only those are fetched", async () => {
  const app = { info: { journals: { nature: { key: "nature", name: "Nature" }, general: { key: "general" }, cover_letter: { key: "cover_letter" }, my_x: { key: "my_x", user: true } },
    journalsAway: [{ key: "genetics", name: "Genetics" }, { key: "g3", name: "G3" }] } };
  assert.deepEqual(awayJournals(app).map((j) => j.key), ["genetics", "g3"]);
  assert.equal(isAway(app, "genetics"), true);
  assert.equal(isAway(app, "nature"), false);
  assert.equal(isAway(app, "unknown"), false);
  assert.match(hereText(app), /^1 of 3 journals are on this computer/);
  assert.equal(await journalHere(app, "nature"), "nature");   // (here already: nothing asked)
  assert.equal(await journalHere(app, null), null);
  app.info.journals.genetics = { key: "genetics" };
  app.info.journals.g3 = { key: "g3" };
  assert.deepEqual(awayJournals(app), []);
  assert.equal(hereText(app), "All 3 journals prose knows of are on this computer.");
});

test("what's said when a journal can't be had: the document is as it was", () => {
  const [title, text] = failedText({ used: [], offline: true, failed: [{ name: "Genetics", why: "x" }] }, "Genetics", false);
  assert.equal(title, "Genetics needs a connection the first time");
  assert.match(text, /Your document is as it was\. Choose it again when you're online/);
  const [, all] = failedText({ used: [1, 2], offline: true, failed: [{ name: "G3", why: "x" }] }, "", true);
  assert.match(all, /2 journals came before that and stay on this computer/);
  assert.doesNotMatch(all, /Your document/);
  const [t2, bad] = failedText({ used: [], offline: false, failed: [{ name: "Genetics", why: "Its checksum differs." }] }, "Genetics", false);
  assert.equal(t2, "Genetics couldn't be used");
  assert.equal(bad, "Its checksum differs. Your document is as it was.");
});
