// The export check (refaudit.js gate) and what an export prints (printedParts), read once: this
// document's cited references and a linked supplement's own, fresh from its file and only those its text
// cites (final review M3, last check N1); switched off, it still says how many aren't verified (S3).
// Python's part (refaudit_state) is stubbed: rpc.js posts to the local server, so fetch is replaced. The
// cases are the reviewer's gate_probe.mjs. The dialog and every export route are the self-test's ("the
// export check lists a linked supplement's own references too"). Made-up papers only.
import { test } from "node:test";
import assert from "node:assert/strict";

globalThis.location ??= { pathname: "/ui/index.html", search: "", href: "http://127.0.0.1/ui/index.html" };
const { schema } = await import("../src/schema.js");
const { RefAudit, printedParts, duplicateRecords, oneEach, dupesText, markWords, foundText, withFoundRecords, FOUND_WHERE, FOUND_VIA_WHERE, doiCandidateText, DOI_ACCEPT, publishedHeldText, offersPublished } = await import("../src/refaudit.js");
const N = schema.nodes;
const t = (x) => schema.text(x);

const quill = { id: "Quill2021", type: "article-journal", title: "Branching in an imaginary orchard", _verified: true };
const alder = { id: "Alder2020", type: "article-journal", title: "Leaves of an imaginary alder", _verified: true };
const birch = { id: "Birch2018", type: "article-journal", title: "Bark of an imaginary birch" };   // in the supplement's file, not cited there

// Python's answers: a reference is verified when the made-up "_verified" says so; what it was asked, kept
let asked = [], askedRecords = [], stateFails = false, foundAnswer = () => ({}), foundAsked = [], foundAddAnswer = () => ({}), foundAddAsked = [];
// (a found DOI nobody confirmed, as labapp reads it: a record whose "confirmed" isn't a person's {by, when})
const unconfirmedFound = (r) => !!(r._archive_doi_found && !(r._archive_doi_found.confirmed && typeof r._archive_doi_found.confirmed === "object"));
globalThis.fetch = async (_url, req) => {
  const { method, args } = JSON.parse(req.body);
  let result = null;
  if (method === "refaudit_state") {
    if (stateFails) throw new Error("no answer");
    asked.push((args[0] || []).map((r) => r.id));
    askedRecords.push(...(args[0] || []));
    const by_key = Object.fromEntries((args[0] || []).map((r) => [r.id, unconfirmedFound(r)
      ? { status: r._verified ? "doi-unconfirmed" : "unverified", foundUnconfirmed: true, foundBy: "by the paper's title" }
      : { status: r._verified ? "verified" : "unverified" }]));
    result = { by_key, summary: { total: args[0].length } };
  } else if (method === "archive_found") {
    foundAsked.push((args[0] || []).map((r) => r.id));
    result = foundAnswer(args[0] || []);
  } else if (method === "archive_found_add") {
    foundAddAsked.push(args[0]);
    result = foundAddAnswer(args[0]);
  } else if (method === "refaudit_quick") result = { reports: [] };
  return { json: async () => ({ result }) };
};

const cite = (...keys) => N.citation.create({ keys });
// This document: cites Quill2021, its supplement in a file of its own
const mainDoc = () => N.doc.create(null, [N.title.create(null, t("Orchard")), N.paragraph.create(null, [t("Shoots branch "), cite("Quill2021"), t(".")]),
  N.supplement_link.create({ file: "orchard SI.prose" })]);
// The supplement's file: cites Alder2020 (and Quill2021, this document's copy printing)
const suppDoc = (...keys) => N.doc.create(null, [N.title.create(null, t("Orchard SI")),
  N.supplement.create(null, [N.paragraph.create(null, [t("Leaves were counted "), cite(...keys), t(".")])])]);

function appWith({ gate = true, read = () => ({ doc: suppDoc("Alder2020"), references: [alder, birch], file: "orchard SI.prose" }) } = {}) {
  const flashes = [];
  const app = {
    name: "orchard", references: [quill, alder, birch], prefs: { user_name: "Tester", referenceGate: gate }, settings: {},
    view: { state: { doc: mainDoc() } },
    citedKeys(doc) { const k = new Set(); doc.descendants((n) => { if (n.type === N.citation) for (const x of n.attrs.keys) k.add(x); return true; }); return k; },
    citedReferences(doc) { const k = this.citedKeys(doc); return this.references.filter((r) => k.has(r.id)); },
    reads: 0,
    async readLinkedSupplement() { this.reads += 1; return read(); },
    flash: (text) => flashes.push(text),
  };
  return { app, flashes };
}

test("1. a record in the supplement's file that its text doesn't cite is neither checked nor handed to the export", async () => {
  const { app } = appWith();
  const parts = await printedParts(app);
  assert.deepEqual(parts.references.map((r) => r.id), ["Quill2021", "Alder2020"]);   // (no Birch2018 in a LaTeX references.bib)
  assert.deepEqual(parts.linked.refs.map((r) => r.id), ["Alder2020"]);
  const ra = new RefAudit(app);
  ra.seen = new Set(["Quill2021"]);
  asked = [];
  assert.equal(await ra.gate("the LaTeX package", { parts }), true);
  assert.deepEqual(asked.filter((a) => a.includes("Alder2020") || a.includes("Birch2018")), [["Alder2020"]]);
  assert.equal(app.reads, 1);   // (read once: the check didn't read it again)
  // (a reference both cite is this document's: listed and handed once)
  const both = appWith({ read: () => ({ doc: suppDoc("Quill2021", "Alder2020"), references: [{ ...quill, title: "Their copy" }, alder], file: "orchard SI.prose" }) });
  assert.deepEqual((await printedParts(both.app)).references.map((r) => [r.id, r.title]), [["Quill2021", quill.title], ["Alder2020", alder.title]]);
  // (no supplement asked for, as Send to Google Docs and Export References: this document's alone, not read)
  const none = appWith();
  assert.deepEqual((await printedParts(none.app, { supplement: false })).references.map((r) => r.id), ["Quill2021"]);
  assert.equal(none.app.reads, 0);
});

test("2. a supplement that can't be read: an error that stops the export, nothing of an earlier read handed on", async () => {
  const { app } = appWith({ read: () => null });
  const parts = await printedParts(app);
  assert.match(parts.error, /couldn't read the supplement's own file, “orchard SI\.prose”/);
  assert.equal(parts.linked, null);
  assert.equal("linkedReferences" in app, false);
  const thrown = appWith({ read: () => { throw new Error("gone"); } });
  assert.ok((await printedParts(thrown.app)).error);
});

test("3. switched off, the check never stops an export but says how many references aren't verified", async () => {
  const unverified = appWith({ gate: false, read: () => ({ doc: suppDoc("Alder2020"), references: [{ ...alder, _verified: false }], file: "orchard SI.prose" }) });
  const ra = new RefAudit(unverified.app);
  ra.seen = new Set(["Quill2021"]);
  assert.equal(await ra.gate("the PDF", { parts: await printedParts(unverified.app) }), true);
  assert.equal(ra.offLine, "Reference check is off: 1 reference is not verified.");
  assert.ok(unverified.flashes.some((f) => f.startsWith("Reference check is off: 1 reference is not verified.")));
  // (everything verified: nothing to say)
  const clean = appWith({ gate: false });
  const rb = new RefAudit(clean.app);
  rb.seen = new Set(["Quill2021"]);
  assert.equal(await rb.gate("the PDF", { parts: await printedParts(clean.app) }), true);
  assert.equal(rb.offLine, "");
  assert.deepEqual(clean.flashes, []);
});

test("4. the check checks the very copy the export is handed: read again when the file changed, never another read's", async () => {
  // (the package dialog's first gathering read Alder2020 unverified, volume 9; the file was saved since, checked)
  let copy = { ...alder, _verified: false, volume: "9" };
  const { app } = appWith({ read: () => ({ doc: suppDoc("Alder2020"), references: [copy], file: "orchard SI.prose" }) });
  const first = await printedParts(app);
  copy = { ...alder, volume: "10" };
  const ra = new RefAudit(app);
  ra.seen = new Set(["Quill2021"]);
  // (the first gathering, checked: stops, as that's what it would hand on)
  assert.equal((await ra.printedState({ parts: first })).bad, 1);
  // (gathered again at Make: the new copy is checked and handed on)
  const again = await printedParts(app);
  assert.deepEqual(again.references.find((r) => r.id === "Alder2020").volume, "10");
  assert.equal((await ra.printedState({ parts: again })).bad, 0);
  assert.equal(await ra.gate("the submission package", { parts: again }), true);
});

// The merge check's gate3.mjs, R1-R2 and n3
const quillOld = { id: "Quill2021", type: "article-journal", title: "Branching in an imaginary orchrad", volume: "9" };   // unverified, a typo
const quillNew = { id: "Quill2021", type: "article-journal", title: "Branching in an imaginary orchard", volume: "10", _verified: true };

test("R1. a record changed while the supplement's file is read is in neither what's checked nor what's printed: the check judges the very records handed on", async () => {
  // (the document's record replaced by a verified, corrected copy during the read: Redo of a repair, Use Mine…)
  const { app } = appWith({ read: () => { app.references = [quillNew, alder]; return { doc: suppDoc("Alder2020"), references: [alder], file: "orchard SI.prose" }; } });
  app.references = [quillOld, alder];
  const parts = await printedParts(app, { withAssets: true });
  const handed = parts.references.find((r) => r.id === "Quill2021");
  assert.equal(handed, quillOld);   // (the snapshot's own object)
  const ra = new RefAudit(app);
  ra.seen = new Set(["Quill2021", "Alder2020"]);
  ra.state = { by_key: { Quill2021: { status: "verified" } }, summary: null };   // (the live record's, as the pane last read it)
  askedRecords = [];
  const got = await ra.printedState({ parts });
  assert.equal(got.bad, 1);   // (the unverified copy, which is the one printed)
  assert.deepEqual(got.groups[0].failing, [quillOld]);
  assert.ok(askedRecords.some((r) => r.title === quillOld.title) && !askedRecords.some((r) => r.title === quillNew.title));
  // (switched off, the line counts it too)
  app.prefs.referenceGate = false;
  assert.equal(await ra.gate("the PDF", { parts }), true);
  assert.equal(ra.offLine, "Reference check is off: 1 reference is not verified.");
});

test("n3. no answer about the marks: every reference counts as not verified, never an earlier answer", async () => {
  const { app } = appWith();
  const ra = new RefAudit(app);
  ra.state = { by_key: { Quill2021: { status: "verified" } }, summary: null };
  const parts = await printedParts(app);
  stateFails = true;
  try {
    const got = await ra.printedState({ parts });
    assert.equal(got.bad, 2);
  } finally { stateFails = false; }
});

test("R2. two different records under one key: found, named, and the export stops; copies alike are kept once", async () => {
  const { app } = appWith({ read: () => ({ doc: suppDoc("Alder2020"), references: [alder], file: "orchard SI.prose" }) });
  app.references = [quillOld, quillNew, alder];
  const parts = await printedParts(app);
  assert.match(parts.error, /two different records under the key “Quill2021”/);
  assert.deepEqual(parts.dupes.map((d) => [d.id, d.copies.length, d.where]), [["Quill2021", 2, null]]);
  assert.equal(app.reads, 0);   // (stopped before the supplement's file is read)
  // (a RefAudit given those parts stops too, never judging one copy)
  let stopped = null;
  app.exportStopped = (p) => { stopped = p; return null; };
  assert.equal(await new RefAudit(app).gate("the LaTeX package"), false);
  assert.match(stopped.error, /“Quill2021”/);
  // (in the supplement's file: named with the file)
  const supp = appWith({ read: () => ({ doc: suppDoc("Alder2020"), references: [alder, { ...alder, title: "Another alder" }], file: "orchard SI.prose" }) });
  const sp = await printedParts(supp.app);
  assert.match(sp.error, /The supplement's own file, “orchard SI\.prose”, holds two different records under the key “Alder2020”/);
  assert.equal(sp.dupes[0].where, "orchard SI.prose");
  // (copies alike: one, no stop)
  const alike = appWith();
  alike.app.references = [quill, { ...quill }, alder];
  const ap = await printedParts(alike.app);
  assert.equal(ap.error, null);
  assert.deepEqual(ap.references.map((r) => r.id), ["Quill2021", "Alder2020"]);
  assert.deepEqual(duplicateRecords([quill, { ...quill }]), []);
  assert.deepEqual(oneEach([quill, { ...quill }, alder]).map((r) => r.id), ["Quill2021", "Alder2020"]);
  assert.match(dupesText([{ id: "A" }, { id: "B" }]), /under the keys “A”, “B”/);
});


// Merge check M2 (labapp 8833510, doifound): a DOI an app found and nobody confirmed is never verified at
// the export check; how it came is read from your own library first (this document's copies through
// app.archive.syncFound; a linked supplement's own records as copies, its file untouched)
test("M2. a found DOI nobody confirmed counts as not verified, read from your library before the check", async () => {
  const ben = { by: "Ben", when: "2026-12-02T10:00:00Z" };
  const theirs = { ...alder, _archive_doi_found: { doi: "10.5555/alder.2020.3", by: "title", confirmed: ben } };
  const { app } = appWith({ gate: false, read: () => ({ doc: suppDoc("Alder2020"), references: [theirs], file: "orchard SI.prose" }) });
  let syncs = 0;
  app.archive = { syncFound: async () => { syncs += 1; app.references = [{ ...quill, _archive_doi_found: { doi: "10.5555/quill.2021.1", by: "title" } }, alder]; } };
  // (your library hasn't confirmed Alder2020's DOI: Ben's confirmation, in the supplement's file, reads as made elsewhere)
  foundAnswer = (records) => Object.fromEntries(records.filter((r) => r._archive_doi_found).map((r) => [r.id, { ...r._archive_doi_found, confirmed: true }]));
  foundAsked = [];
  const parts = await printedParts(app);
  assert.equal(syncs, 1);
  assert.deepEqual(foundAsked, [["Alder2020"]]);
  const supp = parts.linked.refs[0];
  assert.equal(supp._archive_doi_found.confirmed, true);
  assert.deepEqual(theirs._archive_doi_found.confirmed, ben);   // (a copy: the supplement's file's record left as it is)
  assert.ok(parts.main[0]._archive_doi_found);   // (this document's copies as your library had them, before they were read)
  const ra = new RefAudit(app);
  ra.seen = new Set(["Quill2021", "Alder2020"]);
  const got = await ra.printedState({ parts });
  assert.equal(got.bad, 2);
  assert.deepEqual(got.groups.map((g) => g.failing.map((r) => r.id)), [["Quill2021"], ["Alder2020"]]);
  assert.equal(await ra.gate("the PDF", { parts }), true);   // (switched off: said, never stopped)
  assert.equal(ra.offLine, "Reference check is off: 2 references are not verified.");
  // (no answer from the library: each keeps its own record, which a file's confirmation never makes confirmed)
  foundAnswer = () => { throw new Error("no answer"); };
  assert.equal((await withFoundRecords([theirs]))[0], theirs);
  foundAnswer = () => ({});
  // (the words: where it is confirmed, never here)
  const words = markWords({ status: "doi-unconfirmed", foundUnconfirmed: true, foundBy: "by the paper's title" });
  assert.match(words.words, /^Not verified: its DOI was found by the paper's title and nobody has confirmed it is this paper's$/);
  assert.match(words.detail, /archive ▸ Review DOIs Found by Title/);
  assert.match(markWords({ status: "unverified", foundUnconfirmed: true }).words, /found by an app/);
  assert.match(foundText(2), /^2 references have a DOI an app found that nobody has confirmed/);
});


// Cross-app check S2 (22 Dec 2026): when your library can't confirm a found DOI yet (it holds that DOI
// with no record, or not this reference at all), Add to My Library is the way out: the record put where
// archive's Review DOIs Found by Title lists it, the copy linked, and the notice says what comes next.
test("S2. Add to My Library puts a found DOI where your library confirms it, and says so", async () => {
  assert.match(FOUND_WHERE, /Add to My Library puts it there first/);
  assert.match(FOUND_WHERE, /archive ▸ Review DOIs Found by Title/);
  const { app, flashes } = appWith();
  const notices = [];
  let syncs = 0;
  app.references = [{ ...alder, DOI: "10.5555/alder.2020.3", _archive_doi_found: { doi: "10.5555/alder.2020.3", by: "title" } }];
  app.markDirty = () => { app.dirty = true; };
  app.archive = { present: true, state: { known: {} }, notice: (text, buttons) => notices.push([text, buttons.map((b) => b.label)]), syncFound: async () => { syncs += 1; } };
  const ra = new RefAudit(app);
  const commits = [];
  ra.commit = (changes) => { commits.push(changes); app.references = app.references.map((r) => changes[r.id] || r); return true; };   // (a step of the editor's history: m-b)
  foundAddAsked = [];
  foundAddAnswer = () => ({ how: "took", library: "lib-1", id: "ref-9", libraryName: "Orchard library", link: { library: "lib-1", id: "ref-9" }, undo: "tok" });
  const got = await ra.foundAdd("Alder2020");
  assert.equal(got.how, "took");
  assert.equal(foundAddAsked[0].id, "Alder2020");
  assert.deepEqual(app.references[0]._archive, { library: "lib-1", id: "ref-9" });   // (linked: found_records reads that reference first)
  assert.equal(commits.length, 1, "the link is one step Undo takes back");
  assert.deepEqual(app.archive.state.known.Alder2020, { library: "lib-1", id: "ref-9", how: "added", libraryName: "Orchard library", refKey: "" });
  assert.match(notices[0][0], /^Its reference in “Orchard library” now holds how its DOI was found\. Confirm its DOI there \(archive ▸ Review DOIs Found by Title\)/);
  assert.deepEqual(notices[0][1], ["Show in archive", "Undo"]);
  assert.equal(syncs, 1);
  // (already listed there; added; nothing to confirm: each said)
  foundAddAnswer = () => ({ how: "waiting", library: "lib-1", id: "ref-9", libraryName: "Orchard library", link: null, undo: null });
  await ra.foundAdd("Alder2020");
  assert.match(notices[1][0], /^“Orchard library” already lists it\. Confirm its DOI there/);
  assert.deepEqual(notices[1][1], ["Show in archive"]);
  foundAddAnswer = () => ({ how: "added", library: "lib-1", id: "ref-10", libraryName: "", link: null, undo: "t2" });
  await ra.foundAdd("Alder2020");
  assert.match(notices[2][0], /^Added to your library, with how its DOI was found\./);
  assert.equal(flashes.length, 0);
});

// Cross-app check S5 (22 Dec 2026): Check References' "No DOI" row shows the record Crossref has for the
// reference's title (title, authors, journal, year) beside the reference and asks whether it is this
// paper; the person's "It's This Paper" adds the DOI as theirs, with no record of a found DOI (app.js).
test("S5. a DOI found by the title is shown with its paper and asked about before it goes in", () => {
  const text = doiCandidateText({ kind: "doi", key: "Fernwhistle2018", doi: "10.5555/catkin.2018.7", title: "Catkin timing in an <i>invented</i> hazel orchard",
    authors: "Fernwhistle, Quill et al.", journal: "Journal of Orchard Studies", year: "2018" }, "Fernwhistle 2018", "“Catkin timing in an invented hazel orchard”");
  assert.equal(text.replace(/<[^>]+>/g, ""), "No DOI: Fernwhistle 2018 “Catkin timing in an invented hazel orchard”. Crossref has 10.5555/catkin.2018.7 for a paper of that title: "
    + "“Catkin timing in an invented hazel orchard”, Fernwhistle, Quill et al., Journal of Orchard Studies (2018). Is it this paper?");
  assert.equal(DOI_ACCEPT, "It's This Paper: Add the DOI");
});

// Cross-app re-check N1 (22 Dec 2026): Check References' row for a cited preprint whose own DOI an app
// found and nobody confirmed: no Use the Published Version, not counted by Update All, and it says why.
test("N1. a preprint whose DOI an app found: its published version not offered, and why", () => {
  const held = "No published version is offered for a preprint whose DOI an app found until a person confirms that DOI is this preprint's: confirm it first in archive's Review DOIs Found by Title.";
  const text = publishedHeldText({ kind: "published-held", key: "Ruiz2022", held }, "Ruiz 2022", "“Somatic mutations in long-lived birch”");
  assert.equal(text.replace(/<[^>]+>/g, ""), `Published version not offered: the preprint Ruiz 2022 “Somatic mutations in long-lived birch”. ${held}`);
  const issues = [{ kind: "published", key: "A" }, { kind: "published-held", key: "B", held }, { kind: "published", key: "C" }];
  assert.deepEqual(issues.filter(offersPublished).map((i) => i.key), ["A", "C"]);   // (Update All 2, never B)
});

// Cross-app re-check 2, M1 (22 Dec 2026): a paper whose DOI came through a preprint whose own found DOI
// nobody confirmed (archive's held pair: refaudit.mark_view's "foundVia") says so, naming the preprint,
// and where it is confirmed: that preprint's DOI, in the library app.
test("M1. a paper reached through a held preprint names it, and where its DOI is confirmed", () => {
  const words = markWords({ status: "unverified", foundUnconfirmed: true, foundBy: "", foundVia: "Ruiz 2022" });
  assert.equal(words.words, "Not verified: it is linked as the published version of the preprint Ruiz 2022, whose own DOI nobody has confirmed");
  assert.equal(words.detail, FOUND_VIA_WHERE);
  assert.match(FOUND_VIA_WHERE, /archive ▸ Review DOIs Found by Title/);
  assert.match(markWords({ status: "doi-unconfirmed", foundUnconfirmed: true, foundBy: "by the paper's title" }).words, /found by the paper's title/);
});
