// The self-test's checks of references where they meet a co-author's changes: the details taken from their copy
// in Review ▸ Combine… and what its report says stays (combinerest.js, refaudit.js), a verified reference in a
// shared document's save, each one Undo beside the settings used from theirs (settingchoice.js, sharing.js); and
// the export check with words of theirs you've crossed out (refaudit.js gate). Each makes its own document, of
// the citation audit's made-up papers.

import { call } from "./rpc.js";
import { schema } from "./schema.js";

const N = schema.nodes, M = schema.marks;
const t = (x, ...marks) => schema.text(x, marks);
const P = (...x) => N.paragraph.create(null, x.map((y) => (typeof y === "string" ? t(y) : y)));
const cite = (...keys) => N.citation.create({ keys });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// (time, not tries: a window in the background gets its timers late)
const until = async (f, ms = 20000) => { let x; const t0 = Date.now(); while (!(x = f()) && Date.now() - t0 < ms) await wait(25); return x; };
const open = (sel) => [...document.querySelectorAll("dialog[open]")].reverse().find((d) => d.querySelector(sel));
const press = (dlg, words) => { const b = [...(dlg?.querySelectorAll("button") || [])].find((x) => x.textContent === words); b?.click(); return !!b; };

export async function refsChangesChecks({ check, app }) {
  const v = app.view;
  const ref = (key) => app.references.find((r) => r.id === key);
  const words = () => v.state.doc.textContent;
  const theirs = (who) => { let out = ""; v.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type === M.insertion && m.attrs.author === who)) out += n.text; return true; }); return out; };
  const status = async (key) => { await app.refAudit.refresh(); return app.refAudit.status(key); };
  // A paper citing two of them, the growers' notes approved by hand (verified), saved
  const paper = async (name, ...more) => {
    const { records } = await call("selftest_refaudit_setup");
    const quill = records.find((r) => r.id === "Quill2021"), notes = records.find((r) => r.id === "Board2018");
    const job = await call("refaudit_start", [notes], true);
    let got = null;
    for (const t0 = Date.now(); !(got = await call("refaudit_poll", job)).finished && Date.now() - t0 < 30000;) await wait(50);
    const board = (await call("refaudit_approve", notes, got.result.reports[0], "Ada Birch", "the board's PDF, read in full")).record;
    app.dirty = false;
    app.prefs.last_journal = "nature";
    await app.newDocument(true);
    app.references = [quill, board];
    app.refAudit.reset(null);
    for (const r of app.references) app.refAudit.seen.add(r.id);   // (set up here: not arrivals)
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Branching in an imaginary orchard")),
      P("Shoots branch again and again ", cite("Quill2021"), ", as growers saw ", cite("Board2018"), "."), ...more, P("Leaves fall in autumn.")]));
    app.path = `${await call("selftest_dir")}/${name}.prose`;
    app.name = name;
    await app.save(false);
    return board;
  };
  const fresh = async (fn) => {
    const gate = app.prefs.referenceGate, combineAtSave = app.prefs.combineAtSave, r = {};
    try { await fn(r); } finally {
      app.prefs = await call("prefs_set", { referenceGate: gate !== false, combineAtSave: combineAtSave !== false });
      app.refAudit.quiet = true;
      document.querySelectorAll("dialog[open]").forEach((d) => d.dispatchEvent(new Event("cancel")));
      app.dirty = false;
      await app.newDocument(true);
    }
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  };

  await check("Combine with a co-author's prose copy whose references have other details: those taken aren't said to stay as they are here, the one left is, a verified one says it is before it gives way; the details, a setting used and the combined text are one Undo each", () => fresh(async (r) => {
    const board = await paper("refs-combine"), mine = app.path;
    const vid = await call("keep_version", app.docId, app.settings.id, app.sentPayload(), "Sent to Nora", app.path, app.name);
    app.references = [{ ...ref("Quill2021"), volume: "12" }, { ...board, publisher: "Another Board", _verify: undefined }];
    app.settings.journal = "cell";
    v.dispatch(v.state.tr.insertText("late ", v.state.doc.content.size - "autumn.".length - 1));
    app.path = `${await call("selftest_dir")}/refs-combine-nora.prose`;
    await app.save(false);
    app.dirty = false;
    await app.openPath(mine);
    r.mine = ref("Quill2021").volume === "21" && !words().includes("late") && await status("Board2018") === "verified";
    const done = app.combineFiles([`${await call("selftest_dir")}/refs-combine-nora.prose`], { author: "Nora", baseVid: vid });
    const ask = await until(() => open(".refaudit"));
    const row = (word) => [...(ask?.querySelectorAll(".ra-ref") || [])].find((x) => x.textContent.includes(word));
    const box = (word) => row(word)?.querySelector("input[data-i]");
    r.asked = ask?.querySelectorAll(".ra-ref").length === 2;
    r.warned = /This document's copy is verified; the other isn't/.test(row("Another Board")?.textContent || "") && box("Another Board")?.checked === false;
    if (box("Quill")) box("Quill").checked = true;
    press(ask, "Take Theirs");
    const dlg = await until(() => open(".shared-settings")), said = dlg?.textContent || "";
    r.taken = ref("Quill2021").volume === "12" && ref("Board2018").publisher === board.publisher && await status("Board2018") === "verified";
    r.said = (/other details for 2 references: 1 taken/.test(said) && /Nora changed the details of a reference, which stays as here: “Notes for growers on imaginary blight” \(publisher\)/.test(said)
      && !said.includes("“Branching in an imaginary orchard”")) || said;
    const journal = () => [...(dlg?.querySelectorAll(".shared-settings li") || [])].find((x) => x.textContent.includes("The journal"));
    press(journal(), "Use Theirs");
    r.used = app.settings.journal === "cell";
    press(journal(), "Back to Mine");
    r.back = app.settings.journal === "nature";
    press(journal(), "Use Theirs");
    press(dlg, "OK");
    await done;
    const now = () => [app.settings.journal, ref("Quill2021").volume, theirs("Nora")].join("|");
    const all = "cell|12|late ", seen = [now()];
    for (let i = 0; i < 5; i++) { app.run("undo"); seen.push(now()); }
    r.undone = seen.join(" ; ") === [all, "nature|12|late ", "cell|12|late ", "nature|12|late ", "nature|21|late ", "nature|21|"].join(" ; ") || seen;
    for (let i = 0; i < 5; i++) app.run("redo");
    r.redone = now() === all || now();
  }));

  await check("Shared documents: a co-author's save citing a new paper, with other details for a verified reference: the paper comes in with her words, one Undo and one Redo for both, the verified one stays as it is and is said, and her journal is a step of its own", () => fresh(async (r) => {
    app.prefs = await call("prefs_set", { combineAtSave: true });
    const board = await paper("refs-shared");
    const fern = { id: "Fern2022", type: "book", title: "Ferns of an imaginary wood", author: [{ family: "Fern", given: "Ona" }], issued: { "date-parts": [[2022]] }, publisher: "Imaginary Press" };
    r.hers = (await call("selftest_shared", "save", app.path, { name: "Dana", swap: [["autumn.", "winter."]], cite: "Fern2022",
      references: [{ ...board, publisher: "Another Board", _verify: undefined }, fern], settings: { journal: "science" } })).ok;
    v.dispatch(v.state.tr.insertText("Tall ", v.state.doc.firstChild.nodeSize + 1));   // (yours, so there is something to save)
    const res = await app.save(false);
    r.saved = !!res && !res.conflict;
    const cites = () => { let n = 0; v.state.doc.descendants((x) => { if (x.type === N.citation && x.attrs.keys.includes("Fern2022")) n++; return true; }); return n; };
    const now = () => [app.settings.journal, theirs("Dana"), cites(), !!ref("Fern2022")].join("|");
    r.came = now() === "nature|winter|1|true" || now();
    r.kept = ref("Board2018").publisher === board.publisher && await status("Board2018") === "verified";
    r.file = (await call("selftest_shared", "read", app.path)).keys.sort().join() === "Board2018,Fern2022,Quill2021";
    press(document, "Details…");
    const dlg = await until(() => open(".shared-settings")), said = dlg?.textContent || "";
    r.said = /Dana changed the details of a reference, which stays as here: “Notes for growers on imaginary blight” \(publisher\)/.test(said) || said;
    press([...(dlg?.querySelectorAll(".shared-settings li") || [])].find((x) => x.textContent.includes("The journal")), "Use Theirs");
    r.used = app.settings.journal === "science";
    dlg?.dispatchEvent(new Event("cancel"));
    const seen = [];
    for (let i = 0; i < 2; i++) { app.run("undo"); seen.push(now()); }
    r.undone = seen.join(" ; ") === "nature|winter|1|true ; nature||0|false" && words().includes("Tall ") || seen;
    app.run("redo");
    r.redone = now() === "nature|winter|1|true" || now();
    r.still = ref("Board2018").publisher === board.publisher && await status("Board2018") === "verified";
  }));

  await check("An export with a co-author's new words you've crossed out and a reference not verified: the export check lists it first; Export Anyway makes a Word file with those words as both, and with the check switched off a PDF without them", () => fresh(async (r) => {
    const at = { date: "2026-12-22T10:00:00Z" };
    await paper("refs-export", P("Roots grow ", t("quickly ", M.insertion.create({ id: 8589934601, author: "Dana", ...at }), M.deletion.create({ id: 8589934602, author: app.author(), ...at })), "in sandy soil."));
    app.refAudit.quiet = false;
    app.prefs = await call("prefs_set", { referenceGate: true });
    const d = await call("selftest_dir");
    const finish = async (p) => {
      const panel = await until(() => { const x = document.querySelector("dialog.export-panel"); return x && (x.classList.contains("done") || x.classList.contains("failed")) && x; }, 120000);
      panel?.querySelector(".export-ok")?.click();
      return p;
    };
    let p = app.exportAs("docx", `${d}/refs-export.docx`, { coauthorDetails: false });
    const gate = await until(() => open(".ra-gate"));
    r.listed = gate?.querySelectorAll(".ra-gate li").length === 1 && /Quill/.test(gate.textContent);
    press(gate, "Export Anyway");
    await finish(p);
    const xml = await call("selftest_word_part", `${d}/refs-export.docx`, "word/document.xml");
    const ins = (xml.match(/<w:ins [^]*?<\/w:ins>/g) || []).find((x) => x.includes("quickly")) || "";
    r.word = (/w:author="Dana"/.test(ins) && /<w:del [^]*<w:delText[^>]*>quickly/.test(ins)) || xml.slice(Math.max(0, xml.indexOf("quickly") - 400), xml.indexOf("quickly") + 100);
    app.prefs = await call("prefs_set", { referenceGate: false });
    p = app.exportAs("pdf", `${d}/refs-export.pdf`);
    await finish(p);
    const pdf = await call("selftest_pdf_text", `${d}/refs-export.pdf`);
    r.pdf = (/Roots grow\s+in sandy\s+soil/.test(pdf) && !pdf.includes("quickly")) || pdf.slice(0, 600);
    r.off = /Reference check is off: 1 reference is not verified/.test(app.refAudit.offLine) && !open(".ra-gate");
  }));
}
