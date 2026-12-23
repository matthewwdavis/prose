// Check References' details pass in the window (refaudit.js, finishPass): what a finished pass writes
// when the references changed while it ran (review M1). Python's part (refaudit.settle) is stubbed:
// rpc.js posts to the local server, so fetch is replaced. Made-up papers only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { EditorState } from "prosemirror-state";
import { history, undo, undoDepth } from "prosemirror-history";
import { schema } from "../src/schema.js";
import { refsOf, withRefs, refsChange } from "../src/refsstep.js";

globalThis.location ??= { pathname: "/ui/index.html", search: "", href: "http://127.0.0.1/ui/index.html" };
const { RefAudit, markWords } = await import("../src/refaudit.js");

const N = schema.nodes;
const quill = { id: "Quill2021", type: "article-journal", title: "Branching in an imaginary orchard", volume: "12" };
const alder = { id: "Alder2020", type: "article-journal", title: "Leaves of an imaginary alder", volume: "3" };
const marked = (r) => ({ ...r, _verify: { mark: { by: "Tester", fingerprint: "fp" } } });

// The app's part: the references beside the editor's state, as app.baseDispatch keeps them
function appWith(references) {
  const app = {
    references,
    view: { state: EditorState.create({ doc: N.doc.create(null, [N.title.create(null, schema.text("Orchard"))]), plugins: [history()] }) },
    prefs: { user_name: "Tester" },
    citedKeys: () => new Set(app.references.map((r) => r.id)),
    rawDispatch(tr) {
      app.view.state = app.view.state.apply(tr);
      const c = refsOf(tr);
      if (c) app.references = withRefs(app.references, c);
    },
    flash() {},
  };
  return app;
}

// Python's answers: settle as given, and something done in the window while it answers
function stub(answer, meanwhile = () => {}) {
  const calls = [];
  globalThis.fetch = async (_url, req) => {
    const { method, args } = JSON.parse(req.body);
    calls.push({ method, args });
    let result = null;
    if (method === "refaudit_settle") { result = answer(...args); meanwhile(); }
    return { json: async () => ({ result }) };
  };
  return calls;
}

test("a finished pass marks what settle allows, as one Undo, and sends the references as they are now", async () => {
  const app = appWith([quill, alder]);
  const ra = new RefAudit(app);
  const started = [quill, alder];   // (as the pass read them)
  // (while the pass ran: Alder's volume fixed by hand)
  app.rawDispatch(refsChange(app.view.state, app.references, { Alder2020: { ...alder, volume: "4" } }));
  const calls = stub((_started, now) => ({ marks: [{ key: "Quill2021", record: marked(now.find((r) => r.id === "Quill2021")) }],
    reports: { Alder2020: { key: "Alder2020", findings: [] } }, again: [], changed: ["Alder2020"] }));
  const res = { reports: [{ key: "Quill2021", findings: [] }, { key: "Alder2020", findings: [{ id: "old" }] }], list_findings: [] };
  const depth = undoDepth(app.view.state);
  const left = await ra.finishPass(started, res, true);
  assert.deepEqual(left, []);
  const sent = calls.find((c) => c.method === "refaudit_settle").args;
  assert.equal(sent[1].find((r) => r.id === "Alder2020").volume, "4", "settle reads the references as they are now");
  assert.ok(app.references.find((r) => r.id === "Quill2021")._verify, "Quill marked");
  assert.equal(app.references.find((r) => r.id === "Alder2020").volume, "4", "Alder's fix kept");
  assert.deepEqual(ra.reports.Alder2020.findings, [], "Alder's report the new one, not the pass's");
  assert.equal(undoDepth(app.view.state), depth + 1);
  undo(app.view.state, (tr) => app.rawDispatch(tr));
  assert.equal(app.references.find((r) => r.id === "Quill2021")._verify, undefined, "one Undo takes the mark off");
  assert.equal(app.references.find((r) => r.id === "Alder2020").volume, "4");
});

test("a reference changed while settle answered isn't marked: it is checked again", async () => {
  const app = appWith([quill]);
  const ra = new RefAudit(app);
  // (Add DOI clicked while Python answered)
  stub((_s, now) => ({ marks: [{ key: "Quill2021", record: marked(now[0]) }], reports: {}, again: [], changed: [] }),
    () => app.rawDispatch(refsChange(app.view.state, app.references, { Quill2021: { ...quill, DOI: "10.5555/quill.2021.1" } })));
  const left = await ra.finishPass([quill], { reports: [{ key: "Quill2021", findings: [] }], list_findings: [] }, true);
  assert.deepEqual(left, ["Quill2021"]);
  const now = app.references.find((r) => r.id === "Quill2021");
  assert.equal(now.DOI, "10.5555/quill.2021.1", "the DOI added is kept");
  assert.equal(now._verify, undefined, "and not marked from a report of the record without it");
});

test("a reference settle says to check again has no report from the old pass, and one merged away isn't brought back", async () => {
  const app = appWith([quill]);
  const ra = new RefAudit(app);
  stub(() => ({ marks: [], reports: { Quill2021: null }, again: ["Quill2021"], changed: ["Quill2021"] }));
  const res = { reports: [{ key: "Quill2021", findings: [{ id: "old" }] }, { key: "Gone2019", findings: [] }], list_findings: [] };
  const left = await ra.finishPass([quill, { id: "Gone2019" }], res, true);
  assert.deepEqual(left, ["Quill2021"]);
  assert.equal(ra.reports.Quill2021, undefined);
  assert.deepEqual(app.references.map((r) => r.id), ["Quill2021"]);
});

test("each mark says how it was earned and what it covered (refaudit.mark_view, labapp mark v2)", () => {
  const reg = { source: "Crossref", doi: "10.5555/quill.2021.1", fetched: "2026-12-21T09:00:00Z" };
  const audit = markWords({ status: "verified", how: "audit", by: "Tester", when: "2026-12-21", registry: reg, registryFields: ["Authors", "Title", "Pages"], personFields: [] });
  assert.equal(audit.words, "Verified against Crossref's record (2026-12-21, Tester)");
  assert.equal(audit.detail, "Crossref confirmed every printed detail: Authors, Title, Pages.");
  const both = markWords({ status: "verified", how: "audit+hand", by: "Tester", note: "the journal's cover", registry: reg, registryFields: ["Authors", "Title"], personFields: ["Short journal name"] });
  assert.equal(both.words, "Verified: Crossref confirmed 2, Tester confirmed 1 (Short journal name)");
  assert.match(both.detail, /Checked against the source by Tester \(the journal's cover\): Short journal name\./);
  const hand = markWords({ status: "verified", how: "hand", by: "Tester", when: "2026-12-20", note: "the PDF", personFields: ["Title"] });
  assert.equal(hand.words, "Verified by hand (Tester, 2026-12-20)");
  assert.match(markWords({ status: "unverified", old: true }).words, /made before every printed detail had to be confirmed/);
  assert.equal(markWords({ status: "changed" }).words, "Changed since it was verified");
});

test("a mark of format 3 names both indexes that agreed (labapp audit rules 8)", () => {
  const reg = { source: "Crossref", doi: "10.5555/quill.2021.1", fetched: "2026-12-22T09:00:00Z" };
  const second = { status: "found", source: "europepmc" };
  const audit = markWords({ status: "verified", how: "audit", by: "Tester", when: "2026-12-22", registry: reg, second, registryFields: ["Authors", "Title", "Pages"], personFields: [] });
  assert.equal(audit.words, "Verified: the two indexes agree (Crossref's record and Europe PMC, 2026-12-22, Tester)");
  assert.equal(audit.detail, "Crossref and Europe PMC both confirmed every printed detail: Authors, Title, Pages.");
  const both = markWords({ status: "verified", how: "audit+hand", by: "Tester", note: "the cover", registry: reg, second, registryFields: ["Authors", "Title"], personFields: ["Short journal name"] });
  assert.equal(both.words, "Verified: the two indexes confirmed 2, Tester confirmed 1 (Short journal name)");
  // (a format-2 mark reads as made under older rules, never as the first format's)
  assert.match(markWords({ status: "earlier-rules", olderRules: true, old: false }).words, /older checking rules/);
});

test("settle failing: nothing marked, and the pass says so (second review P7)", async () => {
  const app = appWith([quill]);
  const said = [];
  app.flash = (t) => said.push(t);
  const ra = new RefAudit(app);
  globalThis.fetch = async (_url, req) => {
    const { method } = JSON.parse(req.body);
    if (method === "refaudit_settle") return { json: async () => ({ error: "settle broke" }) };
    return { json: async () => ({ result: null }) };
  };
  const left = await ra.finishPass([quill], { reports: [{ key: "Quill2021", findings: [] }], list_findings: [] }, true);
  assert.equal(left, null);
  assert.equal(app.references[0]._verify, undefined, "nothing marked");
  // (the whole run: one round, its results not written, said in a notice)
  ra.cited = () => app.references;
  ra.refresh = async () => {};
  ra.render = () => {};
  ra.pass = async () => ({ complete: true, reports: [{ key: "Quill2021", findings: [] }], list_findings: [] });
  const body = { querySelector: () => ({ isConnected: true, innerHTML: "", querySelector: () => null }) };
  await ra.run(body, true);
  assert.ok(said.some((t) => /couldn.t be written/.test(t)), said.join(" | "));
  assert.equal(ra.lastRun.complete, false);
});

test("Check References closed or Stop pressed between rounds: no further round is started (second review P7)", async () => {
  for (const how of ["closed", "stop"]) {
    const app = appWith([quill, alder]);
    const ra = new RefAudit(app);
    const box = { isConnected: true, innerHTML: "", querySelector: () => null };
    ra.cited = () => app.references;
    ra.refresh = async () => {};
    ra.render = () => {};
    let passes = 0;
    ra.pass = async () => { passes++; return { complete: true, reports: [], list_findings: [] }; };
    // (the first round leaves Alder to check again; the dialog closes, or Stop is pressed, meanwhile)
    ra.finishPass = async () => { if (how === "closed") box.isConnected = false; else ra.stopAsked = true; return ["Alder2020"]; };
    await ra.run({ querySelector: () => box }, true);
    assert.equal(passes, 1, how);
    assert.equal(ra.lastRun.complete, false, how);
  }
});

test("Published Versions ▸ Replace adds the published paper and swaps its citations as one Undo (final review m4)", async () => {
  const { ArchiveLink } = await import("../src/archivelink.js");
  const { closeHistory } = await import("prosemirror-history");
  const { refsChange: change } = await import("../src/refsstep.js");
  const pre = { id: "Quill2020-pre", type: "article", title: "Branching in an imaginary orchard (preprint)" };
  const pub = { id: "Quill2021", type: "article-journal", title: "Branching in an imaginary orchard", DOI: "10.5555/quill.2021.1" };
  const app = appWith([pre]);
  app.view.state = EditorState.create({ doc: N.doc.create(null, [N.title.create(null, schema.text("Orchard")),
    N.paragraph.create(null, [schema.text("As shown "), N.citation.create({ keys: ["Quill2020-pre"] })])]), plugins: [history()] });
  app.view.dispatch = (tr) => app.rawDispatch(tr);
  app.addReferenceRecords = (records) => {
    const tr = change(app.view.state, app.references, Object.fromEntries(records.map((r) => [r.id, r])));
    if (!tr) return null;
    app.rawDispatch(closeHistory(tr));
    return tr;
  };
  app.withAddedRefs = (tr, close = false) => { const refs = app.refsAdded; app.refsAdded = null; return refs ? tr.setMeta("appendedTransaction", refs) : (close ? closeHistory(tr) : tr); };
  app.refreshBibliography = () => {};
  app.citedReferences = () => app.references;
  app.settings = {};
  app.name = "orchard";
  globalThis.fetch = async (_url, req) => {
    const { method } = JSON.parse(req.body);
    return { json: async () => ({ result: method === "archive_replace" ? { swaps: [{ from: "Quill2020-pre", entry: pub }], undo: [] } : null }) };
  };
  const link = new ArchiveLink(app);
  const depth = undoDepth(app.view.state);
  const got = await link.replace(["Quill2020-pre"]);
  assert.deepEqual(got.map, { "Quill2020-pre": "Quill2021" });
  assert.ok(app.references.some((r) => r.id === "Quill2021"));
  assert.equal(undoDepth(app.view.state), depth + 1);   // (one step: the paper and its citations)
  undo(app.view.state, (tr) => app.rawDispatch(tr));
  assert.ok(!app.references.some((r) => r.id === "Quill2021"));   // (no reference left that nothing cites)
  let cites = [];
  app.view.state.doc.descendants((n) => { if (n.type === N.citation) cites = cites.concat(n.attrs.keys); return true; });
  assert.deepEqual(cites, ["Quill2020-pre"]);
  // (no citation of it left to swap: nothing added, no step made: last check n4)
  app.view.state = EditorState.create({ doc: N.doc.create(null, [N.title.create(null, schema.text("Orchard")), N.paragraph.create(null, schema.text("Nothing cited."))]), plugins: [history()] });
  const none = await link.replace(["Quill2020-pre"]);
  assert.equal(none.citations, 0);
  assert.ok(!app.references.some((r) => r.id === "Quill2021"));
  assert.equal(undoDepth(app.view.state), 0);
});
