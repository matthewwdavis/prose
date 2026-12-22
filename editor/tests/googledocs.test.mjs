// The Google Docs sent from a document (googledocslist.js): the list kept with it, and what replacing
// one's text would lose
import test from "node:test";
import assert from "node:assert/strict";
import { googleDocsOf, rememberSent, rememberFetched, forgetSent, atRisk, docLink } from "../src/googledocslist.js";

const sent = (n, more = {}) => ({ id: `F${n}`, link: `https://docs.google.com/document/d/F${n}/edit`, name: `Leaves ${n}`, modified: "2026-12-20T10:00:00.000Z", ...more });

test("each Google Doc sent is listed, the newest first; one sent again is moved up, not listed twice", () => {
  const s = {};
  rememberSent(s, sent(1), "v1", "2026-12-20T10:00:00Z");
  rememberSent(s, sent(2), "v2", "2026-12-21T10:00:00Z");
  assert.deepEqual(googleDocsOf(s).map((d) => [d.id, d.version]), [["F2", "v2"], ["F1", "v1"]]);
  assert.equal(s.googleDoc.id, "F2", "an earlier prose brings back the newest, as it did");
  rememberFetched(s, "F1", "2026-12-20T11:00:00Z", "2026-12-21T12:00:00Z");
  assert.equal(googleDocsOf(s)[1].fetched, "2026-12-21T12:00:00Z");
  rememberSent(s, sent(1, { modified: "2026-12-22T09:00:00Z" }), "v3", "2026-12-22T09:00:00Z");
  assert.deepEqual(googleDocsOf(s).map((d) => [d.id, d.version, d.fetched]), [["F1", "v3", undefined], ["F2", "v2", undefined]]);
  forgetSent(s, "F1");
  assert.deepEqual([googleDocsOf(s).length, s.googleDoc.id], [1, "F2"]);
  forgetSent(s, "F2");
  assert.deepEqual([googleDocsOf(s), s.googleDoc], [[], null]);
});

test("a document from an earlier prose, which kept only the last one, has it in the list", () => {
  assert.deepEqual(googleDocsOf({ googleDoc: { id: "OLD", link: "x", version: "v0", sent: "2026-11-20T10:00:00Z" } }).map((d) => d.id), ["OLD"]);
  assert.deepEqual(googleDocsOf({ googleDoc: { id: "NEWER" }, googleDocs: [{ id: "A" }] }).map((d) => d.id), ["NEWER", "A"], "sent by the earlier prose since");
  for (const s of [undefined, {}, { googleDoc: null, googleDocs: null }, { googleDocs: [null, {}] }]) assert.deepEqual(googleDocsOf(s), []);
});

test("nothing secret is kept: the entry has the link, names and times only", () => {
  const e = rememberSent({}, { ...sent(1), token: "made-up", email: "someone@example.org" }, "v1");
  assert.deepEqual(Object.keys(e).sort(), ["id", "link", "modified", "name", "sent", "version"]);
});

test("replacing a Google Doc's text warns of co-authors' edits and comments, and only of those", () => {
  const doc = sent(1), quiet = { modified: doc.modified, by: null, comments: 0 };
  assert.deepEqual(atRisk(doc, quiet), []);
  assert.deepEqual(atRisk(doc, { ...quiet, modified: "2026-12-20T10:01:00.000Z" }), [], "Google finishing with what prose sent");
  assert.match(atRisk(doc, { ...quiet, modified: "2026-12-20T10:01:00.000Z", by: "Ana" })[0], /changed by Ana .*aren’t in this document yet/);
  assert.match(atRisk(doc, { ...quiet, modified: "2026-12-20T12:00:00.000Z" })[0], /It was changed on/, "your own edits there too");
  assert.deepEqual(atRisk({ ...doc, fetchedModified: "2026-12-20T12:00:00.000Z" }, { ...quiet, modified: "2026-12-20T12:00:00.000Z", by: "Ana" }), [], "brought back since");
  assert.match(atRisk(doc, { ...quiet, comments: 1 })[0], /1 comment, which/);
  assert.match(atRisk(doc, { ...quiet, comments: null })[0], /couldn’t see whether it has comments/);
  assert.equal(atRisk({ id: "OLD" }, quiet).length, 1, "sent by an earlier prose, which didn't keep Google's time: asked");
});

test("Open goes to Google, whatever a document from someone else says", () => {
  assert.equal(docLink(sent(1)), "https://docs.google.com/document/d/F1/edit");
  for (const link of ["https://docs.google.com.example.org/x", "http://example.org", "", undefined]) assert.equal(docLink({ id: "F 9", link }), "https://docs.google.com/document/d/F%209/edit");
});
