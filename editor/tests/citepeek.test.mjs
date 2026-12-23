// A citation's references in full on pointing at it (18 Nov 2026: reviewers see what a
// citation cites even when it isn't in their own library). citepeek.js; the card in the window is
// checked in selftest.js ("pointing at a citation…").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// (rpc.js reads the page's address when it's loaded)
globalThis.location ||= { pathname: "/ui/index.html", search: "" };
const { bareDoi, plainEntry, peekItems, peekHTML, peekPlace } = await import("../src/citepeek.js");

const REFS = [
  { id: "watson1953", type: "article-journal", title: "Molecular structure of nucleic acids", author: [{ family: "Watson", given: "J. D." }, { family: "Crick", given: "F. H. C." }],
    "container-title": "Nature", volume: "171", issue: "4356", page: "737-738", issued: { "date-parts": [[1953]] }, DOI: "https://doi.org/10.5555/nature.171737", PMID: "13000017" },
  { id: "darwin1859", type: "book", title: "On the Origin of Species", author: [{ family: "Darwin", given: "Charles" }], issued: { "date-parts": [[1859]] }, publisher: "John Murray" },
  { id: "web2020", type: "webpage", title: "A <page> & more", URL: "https://example.org/a?b=1", issued: { "date-parts": [[2020]] } },
];
const ENTRIES = [{ id: "watson1953", html: '<div class="csl-left-margin">1.</div><div class="csl-right-inline">Watson, J. D. &amp; Crick, F. H. C. <i>Nature</i> <b>171</b>, 737–738 (1953).</div>' }];

test("a DOI as written anywhere is just the DOI", () => {
  assert.equal(bareDoi("https://doi.org/10.5555/nature.171737"), "10.5555/nature.171737");
  assert.equal(bareDoi("doi:10.1101/2024.01.01.123."), "10.1101/2024.01.01.123");
  assert.equal(bareDoi("10.1/abc_1"), "10.1/abc_1");
  assert.equal(bareDoi(""), "");
  assert.equal(bareDoi(undefined), "");
  assert.equal(bareDoi("not a doi"), "");
});

test("each key of a citation, in its order: the reference list's own entry, its DOI and PubMed to open; one the document has no details for says so", () => {
  const items = peekItems(["watson1953", "missing2001", "darwin1859"], REFS, ENTRIES);
  assert.deepEqual(items.map((i) => i.key), ["watson1953", "missing2001", "darwin1859"]);
  assert.equal(items[0].html, ENTRIES[0].html);
  assert.deepEqual(items[0].links, [{ label: "doi.org/10.5555/nature.171737", url: "https://doi.org/10.5555/nature.171737" },
    { label: "PubMed", url: "https://pubmed.ncbi.nlm.nih.gov/13000017/" }]);
  assert.equal(items[1].missing, true);
  // (no entry yet, as while the list is being formatted: author, year, title, where, as plain words)
  assert.match(items[2].html, /Darwin, Charles \(1859\)\. On the Origin of Species\. John Murray\./);
  assert.deepEqual(items[2].links, []);
});

test("a DOI the style prints in the entry (APA's) isn't given again; PubMed still is", () => {
  const apa = [{ id: "watson1953", html: "Watson, J. D., &amp; Crick, F. H. C. (1953). <i>Nature</i>, <i>171</i>, 737–738. <a href=\"https://doi.org/10.5555/nature.171737\">https://doi.org/10.5555/nature.171737</a>" }];
  const [it] = peekItems(["watson1953"], REFS, apa);
  assert.deepEqual(it.links, [{ label: "PubMed", url: "https://pubmed.ncbi.nlm.nih.gov/13000017/" }]);
  // (Nature's links its title to the DOI without printing it: the DOI given)
  const nature = [{ id: "watson1953", html: "Watson, J. D. <a href=\"https://doi.org/10.5555/nature.171737\">Molecular structure</a>. <i>Nature</i> (1953)." }];
  assert.equal(peekItems(["watson1953"], REFS, nature)[0].links[0].url, "https://doi.org/10.5555/nature.171737");
});

test("a reference with no DOI links to its web address; text is escaped", () => {
  const [it] = peekItems(["web2020"], REFS, []);
  assert.deepEqual(it.links, [{ label: "example.org/a?b=1", url: "https://example.org/a?b=1" }]);
  assert.match(it.html, /A &lt;page&gt; &amp; more\./);
  const html = peekHTML(peekItems(["web2020", "x<y"], REFS, []));
  assert.match(html, /<a href="https:\/\/example\.org\/a\?b=1" data-url="https:\/\/example\.org\/a\?b=1">/);
  assert.match(html, /<b>x&lt;y<\/b>: this document has no details for this reference/);
  assert.doesNotMatch(html, /<y/);
});

test("a plain entry: many authors cut to six, et al.; a journal's volume, issue and pages", () => {
  const many = { author: Array.from({ length: 8 }, (_, i) => ({ family: `F${i}`, given: "G" })), issued: { "date-parts": [[2001]] }, title: "T",
    "container-title": "J", volume: "3", issue: "2", page: "1-9" };
  const s = plainEntry(many);
  assert.match(s, /^F0, G; F1, G; F2, G; F3, G; F4, G; F5, G; et al\. \(2001\)\. T\. <i>J, 3\(2\), 1-9<\/i>\.$/);
  assert.equal(plainEntry({ literal: "x", author: [{ literal: "Sunflower Genome Consortium" }] }), "Sunflower Genome Consortium.");
  assert.equal(plainEntry({}), "");
});

test("a plain entry for a list cut short: its names, then et al., never an author called others", () => {
  const cut = { author: [{ family: "Quill", given: "A." }, { family: "Others" }], issued: { "date-parts": [[2019]] }, title: "T" };
  assert.equal(plainEntry(cut), "Quill, A.; et al. (2019). T.");
  assert.equal(plainEntry({ ...cut, author: [{ family: "Quill", given: "A." }, { literal: "others" }] }), "Quill, A.; et al. (2019). T.");
  assert.equal(plainEntry({ ...cut, author: [{ literal: "others" }] }), "2019. T.");
});

test("the card goes under the citation, kept in the window; above it when there's no room under it", () => {
  const room = { width: 1200, height: 800 };
  assert.deepEqual(peekPlace({ left: 300, top: 200, bottom: 216 }, { width: 400, height: 120 }, room), { left: 300, top: 222 });
  // (near the right edge: moved left to fit)
  assert.deepEqual(peekPlace({ left: 1100, top: 200, bottom: 216 }, { width: 400, height: 120 }, room), { left: 792, top: 222 });
  // (near the bottom: above)
  assert.deepEqual(peekPlace({ left: 300, top: 740, bottom: 756 }, { width: 400, height: 120 }, room), { left: 300, top: 614 });
  // (no room either way: under it, kept on screen at the top)
  assert.deepEqual(peekPlace({ left: -50, top: 20, bottom: 36 }, { width: 400, height: 900 }, room), { left: 8, top: 42 });
});

test("a citation carries its keys for the card, and no tooltip of its own", () => {
  const src = readFileSync(new URL("../src/nodeviews.js", import.meta.url), "utf8");
  assert.match(src, /this\.dom\.dataset\.keys = JSON\.stringify\(keys\)/);
  assert.doesNotMatch(src, /this\.dom\.title = keys\.map/);
  const app = readFileSync(new URL("../src/app.js", import.meta.url), "utf8");
  assert.match(app, /this\.citePeek = new CitePeek\(this, this\.scroller\)/);
});
