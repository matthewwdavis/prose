// labapp audit rules 11 in the editor: a hold a check of the paper's PDF or the publisher's page found
// in archive (labapp evidencehold) said in the References pane's words and Check for Submission, read
// from your library before each check (withFoundRecords: archive_held), never verified; a pass a
// service refused part-way said plainly (unaskedText); a paper your library may have offered, never
// added twice (matchedText, closeWhy). Python's part is stubbed (rpc.js posts to the local server, so
// fetch is replaced). Made-up papers only.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.location ??= { pathname: "/ui/index.html", search: "", href: "http://127.0.0.1/ui/index.html" };
const { schema } = await import("../src/schema.js");
const { checkDocument } = await import("../src/check.js");
const { markWords, heldList, heldText, unaskedText, withFoundRecords, HELD_WHERE } = await import("../src/refaudit.js");
const { closeWhy, matchedText } = await import("../src/archivelink.js");
const N = schema.nodes;
const t = (x) => schema.text(x);
const p = (...nodes) => N.paragraph.create(null, nodes.map((n) => (typeof n === "string" ? t(n) : n)));

const HOLD = { v: 1, holds: [{ id: "pdf-differs", field: "volume", kind: "pdf", values: { label: "Volume", source: "13", stored: "12", registry: "12" } }] };
let heldAnswer = () => ({}), foundAnswer = () => ({});
globalThis.fetch = async (_url, req) => {
  const { method, args } = JSON.parse(req.body);
  let result = null;
  if (method === "archive_found") result = foundAnswer(args[0] || []);
  else if (method === "archive_held") result = heldAnswer(args[0] || []);
  return { json: async () => ({ result }) };
};

test("a held reference's words name the detail and the source, and say it is settled in archive", () => {
  const st = { status: "evidence-held", evidenceHeld: [{ id: "pdf-differs", field: "volume", label: "Volume", kind: "pdf", text: "…" },
    { id: "page-differs", field: "issue", label: "Issue", kind: "page", text: "…" }] };
  const w = markWords(st);
  assert.equal(w.words, "Not verified: archive's check found the volume (its PDF), the issue (the publisher's page) printed otherwise");
  assert.equal(w.detail, HELD_WHERE);
  assert.match(HELD_WHERE, /Settle it in archive, where the PDF is/);
  assert.match(HELD_WHERE, /never clears a hold by itself/);
  // (a verified-looking status with a hold: still held; one that isn't marked: held all the same)
  assert.match(markWords({ status: "verified", evidenceHeld: st.evidenceHeld }).words, /^Not verified: archive's check found/);
  assert.match(markWords({ status: "unverified", evidenceHeld: st.evidenceHeld.slice(0, 1) }).words, /the volume \(its PDF\)/);
  assert.equal(heldList([]), "");
  assert.match(heldText(1), /^One reference is held by a check of the paper's PDF or the publisher's page in archive: it isn't verified/);
  assert.match(heldText(3), /^3 references are held/);
});

test("Check for Submission counts a held reference as not verified and says where it is settled", () => {
  const doc = N.doc.create(null, [N.title.create(null, t("T")), p("Cited ", N.citation.create({ keys: ["Quill2021", "Alder2020"] }), ".")]);
  const references = ["Quill2021", "Alder2020"].map((id) => ({ id, title: "A paper", issued: { "date-parts": [[2020]] } }));
  const marks = { Quill2021: { status: "verified", how: "audit" }, Alder2020: { status: "evidence-held", evidenceHeld: [{ label: "Volume", kind: "pdf" }] } };
  const journal = { name: "Any", label: "Fig.", look: {}, figure_widths_mm: {}, figure_refs: { main: ["Fig.", "Figs."] }, structure: null };
  const err = checkDocument({ doc, journal, meta: {}, references, placeholders: new Set(), limits: null,
    refStatus: (k) => marks[k].status, refMark: (k) => marks[k] }).find((i) => /verified against/.test(i.text));
  assert.match(err.text, /^1 of the 2 cited references isn’t verified against its source \(1 held by a check of the paper’s PDF or the publisher’s page in archive: settle it there, or set it aside in Check References after checking the source\): Alder2020\./);
  assert.equal(err.severity, "error");
});

test("withFoundRecords joins your library's holds into the records, and never takes one off", async () => {
  const quill = { id: "Quill2021", title: "Branching in an imaginary orchard" };
  const alder = { id: "Alder2020", title: "Leaves of an imaginary alder", _archive_evidence_held: HOLD };
  heldAnswer = () => ({ Quill2021: HOLD });
  const got = await withFoundRecords([quill, alder]);
  assert.deepEqual(got[0]._archive_evidence_held, HOLD);
  assert.equal(got[1], alder);
  // (no answer, or an answer of nothing: each keeps its own)
  heldAnswer = () => { throw new Error("no answer"); };
  assert.equal((await withFoundRecords([alder]))[0]._archive_evidence_held, HOLD);
  heldAnswer = () => ({ Alder2020: null });
  assert.deepEqual((await withFoundRecords([alder]))[0]._archive_evidence_held, HOLD);
  heldAnswer = () => ({});
});

test("a pass a service refused part-way says how many couldn't be asked and when to try again", () => {
  const at = new Date(2026, 11, 23, 10, 0).getTime();
  const ua = { registry: ["Quill2021", "Alder2020", "Gone2019"], second: ["Birch2018"], refused: ["Crossref"], pause: 30 };
  const got = unaskedText(ua, ["Quill2021", "Alder2020", "Birch2018"], at);
  assert.deepEqual(got.keys, ["Quill2021", "Alder2020", "Birch2018"]);
  assert.match(got.text, /^2 references couldn't be asked: Crossref refused further requests part-way \(it asks to be left alone for a while\), so they weren't checked against their registry, and none of them is marked verified\./);
  assert.match(got.text, /For one more, the second index couldn't be asked, so it can't be verified from the indexes alone\./);
  assert.match(got.text, /prose leaves Crossref alone for 30 minutes after a refusal: check them again after about 10:30/);
  // (unreachable, nothing refused: said too, no time)
  const one = unaskedText({ registry: ["Quill2021"], second: [], refused: [], pause: 30 }, ["Quill2021"], at);
  assert.match(one.text, /^One reference couldn't be asked: the service couldn't be reached, so it wasn't checked against its registry, and it isn't marked verified\.$/);
  // (nothing left unasked among the references cited now: nothing said)
  assert.equal(unaskedText({ registry: ["Gone2019"], second: [], refused: ["Crossref"] }, ["Quill2021"], at), null);
  assert.equal(unaskedText(null, ["Quill2021"]), null);
});

test("a paper your library may already have is offered, never added twice", () => {
  assert.match(matchedText([{ key: "Quill2021" }]), /^One reference wasn't added: your library may already have it \(a paper cited by the same key or with nearly the same title\)\. The References pane asks: Same Paper, or Different Paper to add it as new\.$/);
  assert.match(matchedText([{ key: "A" }, { key: "B" }]), /^2 references weren't added/);
  assert.equal(matchedText([]), "");
  assert.match(closeWhy({ how: "key", mine: { title: "Branching in an imaginary orchard", authors: "Quill", year: "2021" } }),
    /^may be the same paper as “Branching in an imaginary orchard”, Quill 2021 in your library \(cited by the same key\): tick it only if it is$/);
  assert.match(closeWhy({ how: "close", mine: {} }), /nearly the same title/);
});
