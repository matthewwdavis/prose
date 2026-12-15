// File ▸ Copy Co-author Emails (coauthoremails.js): a row per author in order, greyed without an
// address, each address once; the person themselves unticked; the line Copy puts on the clipboard
// (names with a comma or quote quoted) and New Email's mailto: address. The dialog in the window is
// checked in selftest.js ("File ▸ Copy Co-author Emails…").
import { test } from "node:test";
import assert from "node:assert/strict";

// (rpc.js reads the page's address when it's loaded)
globalThis.location ||= { pathname: "/ui/index.html", search: "" };
const { emailRows, youAmong, mailbox, addressLine, chosen, mailtoURL, isAddress } = await import("../src/coauthoremails.js");

const AUTHORS = [
  { given: "Jane", family: "Doe", email: "jane@x.edu" },
  { given: "John", family: "Roe" },
  { given: "Ana", family: "López", email: " <ana@y.org> " },
  { given: "Li", family: "Wei", email: "JANE@X.EDU" },
  { given: "Sam", family: "Lee", email: "sam at z.org" },
  { given: "", family: "", email: "" },
  { given: "", family: "", email: "lab@z.org" },
];

test("a row per author in Document Info's order: no email greyed and unticked, a second copy of an address listed once, a typed mistake said", () => {
  const rows = emailRows(AUTHORS);
  assert.deepEqual(rows.map((r) => [r.index, r.name, r.state, r.ticked]), [
    [0, "Jane Doe", "ok", true], [1, "John Roe", "none", false], [2, "Ana López", "ok", true], [3, "Li Wei", "same", false],
    [4, "Sam Lee", "bad", false], [6, "", "ok", true]]);
  assert.equal(rows[2].email, "ana@y.org");
  assert.equal(rows[3].sameAs, "Jane Doe");
  assert.deepEqual(chosen(rows).map((r) => r.email), ["jane@x.edu", "ana@y.org", "lab@z.org"]);
  assert.deepEqual(emailRows(undefined), []);
  assert.deepEqual(emailRows([{}, null]), []);
});

test("Copy's line: Name <address>, apart with commas; a name with a comma or quote in quotes; no name, the address alone", () => {
  assert.equal(mailbox("Jane Doe", "jane@x.edu"), "Jane Doe <jane@x.edu>");
  assert.equal(mailbox("Doe, Jane", "jane@x.edu"), '"Doe, Jane" <jane@x.edu>');
  assert.equal(mailbox('Jane "JD" Doe', "jane@x.edu"), '"Jane \\"JD\\" Doe" <jane@x.edu>');
  assert.equal(mailbox("J. R. R. Tolkien", "jrrt@x.uk"), "J. R. R. Tolkien <jrrt@x.uk>");
  assert.equal(mailbox("", "lab@z.org"), "lab@z.org");
  assert.equal(addressLine(emailRows(AUTHORS)), "Jane Doe <jane@x.edu>, Ana López <ana@y.org>, lab@z.org");
  const rows = emailRows([{ given: "Jane", family: "Doe, Jr.", email: "jane@x.edu" }, { given: "John", family: "Roe", email: "john@y.org" }]);
  assert.equal(addressLine(rows), '"Jane Doe, Jr." <jane@x.edu>, John Roe <john@y.org>');
  rows[0].ticked = false;
  assert.equal(addressLine(rows), "John Roe <john@y.org>");
  rows[1].ticked = false;
  assert.equal(addressLine(rows), "");
});

test("the person themselves starts unticked: by the email in Your Details, else by name (first given name and family enough); two of that name, neither", () => {
  const authors = [{ given: "Ann", family: "Smith", email: "ann@x.edu" }, { given: "Malcolm W.", family: "Dawes", email: "MWDawes@Example.edu" }, { given: "Bo", family: "Lee", email: "bo@y.org" }];
  assert.equal(youAmong(authors, { email: "mwdawes@example.edu" }), 1);
  assert.equal(youAmong(authors, { email: "other@example.edu", name: "Malcolm Dawes" }), 1);
  assert.equal(youAmong(authors, { name: "Malcolm W. Dawes" }), 1);
  assert.equal(youAmong(authors, { name: "malcolm  dawes" }), 1);
  assert.equal(youAmong(authors, { name: "Mark Dawes" }), -1);
  assert.equal(youAmong(authors, {}), -1);
  assert.equal(youAmong([{ given: "Anna", family: "van der Berg" }], { name: "Anna van der Berg" }), 0);
  assert.equal(youAmong([{ given: "Jo", family: "Kim" }, { given: "Jo", family: "Kim" }], { name: "Jo Kim" }), -1);
  const rows = emailRows(authors, { name: "Malcolm Dawes" });
  assert.deepEqual(rows.map((r) => [r.you, r.ticked]), [[false, true], [true, false], [false, true]]);
  assert.equal(addressLine(rows), "Ann Smith <ann@x.edu>, Bo Lee <bo@y.org>");
});

test("New Email's address: the ticked addresses, each percent-encoded with @ kept, and the manuscript's title as the subject", () => {
  assert.equal(mailtoURL(["jane@x.edu", "john+lab@y.org"], "Leaf area – a study"), "mailto:jane@x.edu,john%2Blab@y.org?subject=Leaf%20area%20%E2%80%93%20a%20study");
  assert.equal(mailtoURL(["jane@x.edu", "JANE@x.edu", "ana@y.org"], ""), "mailto:jane@x.edu,ana@y.org");
  assert.equal(mailtoURL(["jane@x.edu"], "  Two\nlines & a ? mark  "), "mailto:jane@x.edu?subject=Two%20lines%20%26%20a%20%3F%20mark");
  // (only what a web address may hold: the check labapp's platform.open_url makes before opening it)
  const url = mailtoURL(chosen(emailRows(AUTHORS)).map((r) => r.email), "Árboles “y” genomas");
  assert.match(url, /^mailto:[A-Za-z0-9\-._~!$&'()*+,;=:@%/?[\]]*$/);
});

test("what counts as an address", () => {
  for (const ok of ["jane@x.edu", "j.o'neil+lab@sub.y.ac.uk", "ana@universität.de"]) assert.ok(isAddress(ok), ok);
  for (const bad of ["", "jane", "jane@", "@x.edu", "jane@x", "jane doe@x.edu", "jane@x.edu, john@y.org", "<jane@x.edu>", "jane@@x.edu"]) assert.ok(!isAddress(bad), bad);
});
