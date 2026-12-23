// The self-test's checks of a document others save too (sharing.js): a co-author, stood in for by
// api_shared.py's selftest_shared, saves the same file or has it open, as her prose would from
// another computer. Each check makes its own document, in the self-test's scratch folder.

import { TextSelection } from "prosemirror-state";
import { undo } from "prosemirror-history";
import { call } from "./rpc.js";
import { schema } from "./schema.js";

const N = schema.nodes, M = schema.marks;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const t = (x) => schema.text(x);
const until = async (cond, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end;) { try { if (await cond()) return true; } catch { /* not yet */ } await wait(50); } return false; };
const dialog = () => document.querySelector("dialog[open]");
const line = () => document.querySelector("#shared-strip .shared-text")?.textContent || "";
const who = () => document.querySelector("#status .shared-who")?.textContent || "";
const press = (label, root = document.querySelector("#shared-strip")) => { const b = [...(root?.querySelectorAll("button") || [])].find((x) => x.textContent === label); b?.click(); return !!b; };
const sayAll = (r) => Object.values(r).every((x) => x === true) || JSON.stringify(r);   // (true, not just something: a failure's own words are kept in it)
const tracked = (app, name, author) => { const out = []; app.view.state.doc.descendants((n) => { for (const m of n.marks) if (m.type === M[name] && m.attrs.author === author) out.push(n.textContent); return true; }); return out; };

let made = 0;
// A paper with a figure, saved; its cursor in "Roots"
async function paper(app, name) {
  const v = app.view;
  app.prefs.last_journal = "nature";
  app.dirty = false;
  await app.newDocument(true);
  const info = await call("selftest_figure", app.docId);
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaves over a season")),
    N.paragraph.create(null, t("Leaves grow in spring. They fall in autumn.")),
    N.figure.create({ id: "fig-s1", asset: info.asset, page: 1, width: 80, height: Math.round(80 * info.height / info.width), autocrop: false }, N.figcaption.create(null, t("Leaves. Each point is a tree."))),
    N.paragraph.create(null, t("Roots grow slowly under the ground.")), N.paragraph.create(null, t("Bark protects the trunk."))]));
  app.path = `${(await call("selftest_dir")).replace(/\\/g, "/")}/${name} ${++made}.pwf`;
  app.name = `${name} ${made}`;
  const res = await app.save(false);
  type(app, "Roots", 0, "");
  return res;
}
const find = (app, word) => { let at = null; app.view.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.includes(word)) at = pos + n.text.indexOf(word); return at === null; }); return at; };
function type(app, before, off, words) {
  const v = app.view, at = find(app, before) + off;
  const tr = v.state.tr.setSelection(TextSelection.create(v.state.doc, at));
  v.dispatch(words ? tr.insertText(words) : tr);
}
const dana = (app, swap, more = {}) => call("selftest_shared", "save", app.path, { name: "Dana", swap, ...more });
const onDisk = async (app) => (await call("selftest_shared", "read", app.path)).text;

export async function sharingChecks({ check, app }) {
  const v = app.view;
  const fresh = async (fn) => {
    const prefs = { combineAtSave: app.prefs.combineAtSave, openNotes: app.prefs.openNotes, openNotesOff: app.prefs.openNotesOff };
    try { return await fn(); } finally {
      app.prefs = await call("prefs_set", { combineAtSave: prefs.combineAtSave !== false, openNotes: prefs.openNotes !== false, openNotesOff: prefs.openNotesOff || [] });
      document.querySelectorAll("dialog[open]").forEach((d) => d.dispatchEvent(new Event("cancel")));
      app.dirty = false;
      await app.newDocument(true);
    }
  };

  await check("Shared documents: the status bar says who else has the document open and since when, that she may still have it open once her note goes quiet, and nothing once she closes it; the document is worked in as usual; the details have this document's own switch", () => fresh(async () => {
    const r = {};
    await paper(app, "Open by two");
    // (a folder that's slow to list, as any is on a busy machine, is listed once a minute: its news may take that long)
    const shows = (cond) => until(async () => { await app.sharing.look(); return cond(); }, 75000);
    r.none = await shows(() => who() === "" && line() === "");
    await call("selftest_shared", "note", app.path, { name: "Dana" });
    r.says = await shows(() => /^Dana has this open, since \d/.test(who()));
    r.tip = /Dana has this open, since/.test(document.querySelector("#status .shared-who")?.dataset.tipDesc || "");
    r.editable = v.editable === true;
    document.querySelector("#status .shared-who").click();
    await until(dialog);
    const box = dialog()?.querySelector(".open-notes-doc");
    r.dialog = /Dana has this open, since/.test(dialog()?.textContent || "") && !!box && box.checked;
    const notes = async () => (await call("selftest_shared", "notes", app.path)).notes;
    r.mine = await until(async () => (await notes()).length === 2);
    box.click();
    press("OK", dialog());
    r.offHere = await until(async () => (await notes()).length === 1) && app.prefs.openNotesOff.includes(app.settings.id);
    await call("selftest_shared", "note", app.path, { leave: true });
    r.gone = await shows(() => who() === "");
    await call("selftest_shared", "note", app.path, { name: "Ben", ago: 3000 });
    r.maybe = await shows(() => /^Ben may still have this open, since/.test(who()));
    await call("selftest_shared", "note", app.path, { leave: true });
    return sayAll(r);
  }));

  await check("Shared documents: a save that finds a co-author's save combines the two by itself: hers tracked under her name with yours beside it, both in the file, the cursor where it was, a line that says so; its Undo is one step back to the document as it was, and Redo one step again", () => fresh(async () => {
    const r = {};
    await paper(app, "Both saved");
    type(app, "under the ground", 0, "deep ");
    const mine = v.state.doc, cursor = v.state.selection.head;
    r.hers = (await dana(app, [["autumn.", "late"], ["trunk.", "trunk"]])).ok === true && (await dana(app, [["spring.", "early"]])).ok;
    const res = await app.save(false);
    r.saved = !!res && !res.conflict && !dialog() && app.dirty === false;
    r.tracked = tracked(app, "insertion", "Dana").join("|");
    r.tracked = /early/.test(r.tracked) && /late/.test(r.tracked) ? true : r.tracked;
    r.struck = /spring/.test(tracked(app, "deletion", "Dana").join("|"));
    r.kept = v.state.doc.textContent.includes("slowly deep under the ground");
    const here = v.state.selection.$head;
    r.cursor = here.parent.textContent.slice(0, here.parentOffset) === "Roots grow slowly deep " && v.state.selection.head !== cursor;
    const file = await onDisk(app);
    r.file = file.includes("deep") && file.includes("early") && file.includes("late");
    r.line = /^Combined with Dana’s changes from .+: \d+ changes to review/.test(line()) || line();
    // Her prose saves on from the file as you saved it: nothing of it comes twice
    const count = tracked(app, "insertion", "Dana").length;
    r.again = (await dana(app, [["Bark", "Birch"]])).ok;
    const res2 = await app.save(false);
    r.twice = !!res2 && !dialog() && tracked(app, "insertion", "Dana").length === count + 1 && /Birch/.test(tracked(app, "insertion", "Dana").join("|"));
    undo(v.state, v.dispatch);
    r.oneStep = tracked(app, "insertion", "Dana").length === count;
    undo(v.state, v.dispatch);
    r.back = v.state.doc.eq(mine) || v.state.doc.textContent;
    r.says = await until(() => /out of your document again/.test(line())) || line();
    app.run("redo");
    r.redo = await until(() => tracked(app, "insertion", "Dana").length === count && /^Combined with Dana/.test(line())) || line();
    r.whole = (app.settings.id && app.path) ? true : false;
    return sayAll(r);
  }));

  await check("Shared documents: a co-author's save shows as a line while you write, and Bring In Now combines it with nothing saved yet; Undo in the line takes it back whole, and the next save then asks, with Combine", () => fresh(async () => {
    const r = {};
    await paper(app, "Bring in now");
    type(app, "under the ground", 0, "deep ");
    const mine = v.state.doc, disk = (await dana(app, [["spring.", "summer."]])).ok;
    r.hers = disk;
    await app.sharing.look();
    r.line = /^Dana saved changes at /.test(line()) || line();
    r.button = press("Bring In Now");
    r.combined = await until(() => /^Combined with Dana/.test(line())) || line();
    r.tracked = tracked(app, "insertion", "Dana").join("") .includes("summer") && tracked(app, "deletion", "Dana").join("").includes("spring");
    r.unsaved = app.dirty === true && !(await onDisk(app)).includes("deep");
    press("Review");
    r.review = /Leaves grow in/.test(v.state.selection.$head.parent.textContent);
    r.undo = press("Undo") && await until(() => v.state.doc.eq(mine));
    await app.sharing.look();
    const saving = app.save(false);
    r.asks = await until(() => /has changed since you opened it/.test(dialog()?.textContent || "") && [...dialog().querySelectorAll("button")].some((b) => b.textContent === "Combine"));
    r.untouched = (await onDisk(app)).includes("summer");
    press("Combine", dialog());
    const res = await saving;
    r.saved = !!res && !res.conflict && (await onDisk(app)).includes("deep") && (await onDisk(app)).includes("summer");
    return sayAll(r);
  }));

  await check("Shared documents: with Track Changes on, a comment, a citation, text left out, text in one Layout version and a figure of hers and yours, both sides are in the combined file, and the figures' files with them", () => fresh(async () => {
    const r = {};
    await paper(app, "Everything");
    app.references.push({ id: "lee2020", type: "article-journal", title: "Leaves", author: [{ family: "Lee" }], issued: { "date-parts": [[2020]] } });
    app.run("trackToggle");
    try {
      type(app, "under the ground", 0, "deep ");
      const at = find(app, "Bark");
      v.dispatch(v.state.tr.addMark(at, at + 4, M.leftout.create()).setMeta("noDirty", false));
      v.dispatch(v.state.tr.insert(find(app, "protects"), N.citation.create({ keys: ["lee2020"] })));
      const slow = find(app, "slowly");
      app.comments.merge({ "c-shared": { thread: [{ author: app.author(), date: new Date().toISOString(), text: "How slowly?" }], resolved: false } });
      v.dispatch(v.state.tr.addMark(slow, slow + 6, M.comment.create({ id: "c-shared" })).addMark(slow, slow + 6, M.version.create({ names: ["Thesis"] })));
      const shot = await call("selftest_shared", "figure", app.path, { name: "Dana", caption: "Dana’s roots. Each point is a root." });
      r.hers = shot.ok === true;
      const res = await app.save(false);
      r.saved = !!res && !res.conflict && !dialog();
      const kept = await call("selftest_shared", "read", app.path);
      r.figures = kept.missing.length === 0 && kept.assets >= 2 ? true : JSON.stringify(kept);
      r.legend = kept.text.includes("Dana’s") && kept.text.includes("root.");
      r.mine = tracked(app, "insertion", app.author()).join("|").includes("deep") && kept.keys.includes("lee2020");
      r.comment = kept.comments.includes("How slowly?");
      let out = "", inVersion = "";
      v.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type === M.version && m.attrs.names[0] === "Thesis")) inVersion += n.text; return true; });
      r.version = inVersion === "slowly" && (app.settings.versions?.list || []).some((x) => x.name === "Thesis");
      v.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type === M.leftout)) out += n.text; return true; });
      r.leftOut = out === "Bark";
    } finally { app.run("trackToggle"); }
    return sayAll(r);
  }));

  await check("Shared documents: a file only half arrived is waited for and never saved over; when the rest comes the save goes on by itself, both sides in it", () => fresh(async () => {
    const r = {};
    await paper(app, "Half here");
    type(app, "under the ground", 0, "deep ");
    await dana(app, [["spring.", "summer."]]);
    await call("selftest_shared", "part", app.path);
    const saving = app.save(false);
    r.waits = await until(() => /^Waiting for the rest of/.test(line()));
    r.nothing = (await call("selftest_shared", "size", app.path)).half === true;
    await call("selftest_shared", "rest", app.path);
    const res = await saving;
    const file = await onDisk(app);
    r.both = !!res && !res.conflict && file.includes("deep") && file.includes("summer");
    return sayAll(r);
  }));

  await check("Shared documents: a conflicted copy beside the file is offered, Combine It In brings its changes in from the version both started from, and it isn't offered again, its file left where it is", () => fresh(async () => {
    const r = {};
    await paper(app, "Two copies");
    const copy = app.path.replace(/\.pwf$/, " (Dana's conflicted copy 2026-12-22).pwf");
    await dana(app, [["spring.", "summer."]], { to: copy });
    type(app, "under the ground", 0, "deep ");
    await app.save(false);
    await app.sharing.look();
    r.offered = /^There’s a conflicted copy beside this file, Dana’s from/.test(line()) || line();
    press("Combine It In");
    r.combined = await until(() => /^Combined with Dana/.test(line())) || line();
    r.tracked = tracked(app, "insertion", "Dana").join("").includes("summer") && v.state.doc.textContent.includes("deep");
    await app.save(false);
    press("×");
    await app.sharing.look();
    r.once = line() === "" || line();
    r.left = (await call("selftest_shared", "size", copy)).size > 0;
    return sayAll(r);
  }));

  await check("Shared documents: a file that changes again before the combined one is saved is combined again; one that never holds still is asked about after three goes, nothing of anyone's written over", () => fresh(async () => {
    const r = {};
    await paper(app, "Changing");
    type(app, "under the ground", 0, "deep ");
    const mine = v.state.doc;
    const real = app.sharing.combine;
    let n = 0, times = 1;
    const words = ["birch", "cork", "dust", "elm", "fern"], was = ["spring.", ...words];
    app.sharing.combine = async function (o) { const got = await real.call(this, o); if (n < times) { await dana(app, [[was[n + 1], was[n + 2]]]); n++; } return got; };
    try {
      await dana(app, [["spring.", "birch"]]);
      const res = await app.save(false);
      let file = await onDisk(app);
      r.twice = !!res && !dialog() && file.includes("deep") && file.includes("cork") && !file.includes("birch") || file;
      r.oneLine = /^Combined with Dana.*: 2 changes to review/.test(line()) || line();
      press("Undo");
      r.oneUndo = await until(() => v.state.doc.eq(mine));
      app.run("redo");
      app.run("redo");
      r.redo = v.state.doc.textContent.includes("cork");
      await dana(app, [["cork", "dust"]]);
      was.splice(0, was.length, "", "cork", "dust", "elm", "fern", "grass", "holly");
      n = 1;
      times = 9;
      const saving = app.save(false);
      r.asks = await until(() => /each time the file changed again/.test(dialog()?.textContent || ""));
      file = await onDisk(app);
      r.hers = file.includes("grass") || file;
      press("Cancel", dialog());
      r.none = (await saving) === null && app.dirty === true;
    } finally { delete app.sharing.combine; }
    return sayAll(r);
  }));

  await check("Shared documents: a change Combine can't bring in whole is never dropped quietly: either it comes in tracked, or the save asks, says what it is, and has changed nothing", () => fresh(async () => {
    const r = {};
    await paper(app, "Supplement");
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.supplement.create(null, [N.paragraph.create(null, t("Extra methods for the hairs."))])));
    await app.save(false);
    type(app, "under the ground", 0, "deep ");
    const mine = v.state.doc;
    r.hers = (await dana(app, [["hairs.", "stomata."]])).ok;
    const saving = app.save(false);
    let done = false;
    saving.then(() => { done = true; });
    await until(() => done || dialog());
    if (dialog()) {
      r.says = /Supplementary Information was changed there too/.test(dialog().textContent);
      r.nothing = v.state.doc.eq(mine) && (await onDisk(app)).includes("stomata.");
      press("Cancel", dialog());
      await saving;
    } else r.came = /stomata/.test(tracked(app, "insertion", "Dana").join("")) && (await onDisk(app)).includes("stomata");
    return sayAll(r);
  }));

  await check("Shared documents: settings only the co-author changed (the journal, the text's right edge) stay as yours, counted in the line and listed in its Details… with Use Theirs and Back to Mine, each a step ⌘Z takes back; what can't come in (a comment on words that are gone) is listed too; Undo puts back a setting taken there", () => fresh(async () => {
    const r = {};
    await paper(app, "Details");
    type(app, "under the ground", 0, "deep ");
    const was = !!app.settings.raggedRight, theirs = { raggedRight: !was, journal: "science", abbreviations: [{ short: "ROS", long: "reactive oxygen species" }] };
    r.hers = (await dana(app, [["spring.", "summer."]], { settings: theirs, comment: "Which hairs?" })).ok;
    const res = await app.save(false);
    r.saved = !!res && !res.conflict && !dialog();
    r.line = await until(() => /1 thing not brought in, 2 settings kept as yours$/.test(line())) || line();
    r.mine = app.settings.raggedRight === was && app.settings.journal === "nature";
    r.words = (app.settings.abbreviations || []).some((x) => x.short === "ROS");
    r.button = press("Details…");
    await until(dialog);
    const said = dialog()?.textContent || "", items = [...dialog().querySelectorAll(".shared-settings li")];
    r.said = /Not brought in[^]*Which hairs\?[^]*Also[^]*the abbreviations[^]*Settings kept as yours/.test(said) || said;
    r.items = items.length === 2 && items.some((x) => /^The journal: Science in Dana’s version, Nature here Use Theirs$/.test(x.textContent)) || items.map((x) => x.textContent).join("|");
    const button = (word) => items.find((x) => x.textContent.includes(word)).querySelector("button");
    button("The journal").click();
    r.used = app.settings.journal === "science" && button("The journal").textContent === "Back to Mine" && app.dirty === true;
    app.run("undo");
    r.stepBack = app.settings.journal === "nature" && tracked(app, "insertion", "Dana").length === 1;
    app.run("redo");
    r.stepAgain = app.settings.journal === "science";
    button("The journal").click();
    r.back = app.settings.journal === "nature" && button("The journal").textContent === "Use Theirs";
    button("right edge").click();
    r.edge = app.settings.raggedRight === !was;
    dialog()?.dispatchEvent(new Event("cancel"));
    await until(() => !dialog());
    press("Undo");
    r.undone = await until(() => app.settings.raggedRight === was && !tracked(app, "insertion", "Dana").length);
    for (let i = 0; i < 20 && app.settings.raggedRight === was; i++) app.run("redo");   // (the combine, then the settings chosen after it, a step each)
    r.redone = await until(() => app.settings.raggedRight === !was && tracked(app, "insertion", "Dana").length === 1);
    app.settings.raggedRight = was;   // (yours again: so her next save, no different in it, says nothing of it)
    await app.save(false);
    await dana(app, [["Bark", "Birch"]], { settings: theirs });
    await app.save(false);
    r.once = await until(() => /1 change to review$/.test(line())) || line();
    await paper(app, "Details, another");   // (another document in the window: said for it too)
    await dana(app, [["spring.", "summer."]], { settings: theirs });
    await app.save(false);
    r.another = await until(() => /1 change to review, 2 settings kept as yours$/.test(line())) || line();
    return sayAll(r);
  }));

  await check("Shared documents: a combine taken back after it was saved is asked about at the next save: Cancel saves nothing, Bring Them In Again puts her changes back beside what's been written since, Leave Them Out takes them out of the file, and each is asked once", () => fresh(async () => {
    const r = {};
    await paper(app, "Taken back");
    await dana(app, [["spring.", "summer."]]);
    await app.save(false);
    r.saved = (await onDisk(app)).includes("summer") && tracked(app, "insertion", "Dana").join("").includes("summer");
    const asks = () => until(() => /Leave the undone changes out of the file/.test(dialog()?.textContent || "") && /Dana’s changes/.test(dialog().textContent));
    press("Undo");
    r.line = await until(() => /Your next save asks first whether to leave them out/.test(line())) || line();
    type(app, "under the ground", 0, "deep ");
    const mine = v.state.doc;
    let saving = app.save(false);
    r.asks = await asks();
    press("Cancel", dialog());
    r.cancelled = (await saving) === null && v.state.doc.eq(mine) && app.dirty === true && (await onDisk(app)).includes("summer") && !(await onDisk(app)).includes("deep");
    saving = app.save(false);
    r.again = await asks();
    press("Bring Them In Again", dialog());
    let res = await saving, file = await onDisk(app);
    r.both = !!res && !res.conflict && file.includes("summer") && file.includes("deep") && tracked(app, "insertion", "Dana").join("").includes("summer") && v.state.doc.textContent.includes("deep");
    r.says = /^Combined with Dana’s changes/.test(line()) || line();
    press("Undo");
    await until(() => !tracked(app, "insertion", "Dana").length);
    saving = app.save(false);
    r.third = await asks();
    press("Leave Them Out", dialog());
    res = await saving;
    file = await onDisk(app);
    r.out = !!res && !res.conflict && file.includes("spring") && !file.includes("summer") && file.includes("deep");
    type(app, "protects", 0, "still ");
    res = await app.save(false);
    r.once = !!res && !dialog();
    return sayAll(r);
  }));

  await check("Shared documents: changes from a file that doesn't say who saved it are tracked as “Changed outside prose”, with nothing asked; Name Them… gives them a name, which the next ones have too; ⌘Z takes the name off; left empty, there's none", () => fresh(async () => {
    const r = {}, UNKNOWN = "Changed outside prose";
    await paper(app, "No name");
    await dana(app, [["spring.", "summer."]], { program: true });
    const res = await app.save(false);
    r.saved = !!res && !res.conflict && !dialog() && tracked(app, "insertion", UNKNOWN).join("").includes("summer") || JSON.stringify(res);
    r.line = await until(() => /^Combined with the changes saved elsewhere/.test(line())) || line();
    const name = async (to) => { await until(dialog); dialog().querySelector("input").value = to; press("OK", dialog()); await until(() => !dialog()); };
    r.button = press("Name Them…");
    await name("Ana");
    r.named = await until(() => tracked(app, "insertion", "Ana").join("").includes("summer") && !tracked(app, "deletion", UNKNOWN).length && /^Combined with Ana’s changes/.test(line())) || line();
    app.run("undo");
    r.undo = tracked(app, "insertion", UNKNOWN).length === 1;
    app.run("redo");
    await app.save(false);
    await dana(app, [["Bark", "Birch"]], { program: true });
    await app.save(false);
    r.next = tracked(app, "insertion", "Ana").join("").includes("Birch") || tracked(app, "insertion", UNKNOWN).join("|");
    // (a prose with no name is another one who saves: not Ana)
    await dana(app, [["trunk.", "stem."]], { name: "" });
    await app.save(false);
    r.other = tracked(app, "insertion", UNKNOWN).join("").includes("stem");
    press("Undo");
    await until(() => !tracked(app, "insertion", UNKNOWN).length);
    app.run("redo");
    await dana(app, [["ground.", "soil."]], { program: true });
    await app.save(false);
    r.change = press("Details…") && await until(() => /“Ana” is the name you gave/.test(dialog()?.textContent || ""));
    [...dialog().querySelectorAll("button")].find((b) => b.textContent === "Change Name…").click();
    await until(() => document.querySelectorAll("dialog[open]").length === 2);
    const box = [...document.querySelectorAll("dialog[open]")].at(-1);
    box.querySelector("input").value = "";
    press("OK", box);
    r.none = await until(() => !dialog() && tracked(app, "insertion", UNKNOWN).join("").includes("soil") && !((app.prefs.saverNames || {})[app.settings.id])) || JSON.stringify(app.prefs.saverNames);
    return sayAll(r);
  }));

  await check("Settings ▸ Shared documents: three switches, all on: combine by itself (off: the save asks, with Combine, Compare, Save a Copy and Replace It), show co-authors when a document is open here (off: no file beside any document), and the same for this document alone", () => fresh(async () => {
    const r = {};
    await paper(app, "Switches");
    const open = async () => { const done = app.run("preferences"); await until(() => dialog()?.querySelector(".combine-save")); return { done, q: (c) => dialog().querySelector(c) }; };
    let s = await open();
    r.on = s.q(".combine-save").checked && s.q(".open-notes").checked && s.q(".open-notes-doc").checked;
    s.q(".combine-save").click();
    s.q(".open-notes").click();
    press("Save", dialog());
    await s.done;
    r.kept = await until(async () => { const p = await call("prefs_get"); return p.combineAtSave === false && p.openNotes === false; });
    r.none = await until(async () => (await call("selftest_shared", "notes", app.path)).notes.length === 0);
    type(app, "under the ground", 0, "deep ");
    await dana(app, [["spring.", "summer."]]);
    const saving = app.save(false);
    r.asks = await until(() => /has changed since you opened it/.test(dialog()?.textContent || "")) && /Dana saved it/.test(dialog().textContent)
      && ["Cancel", "Compare…", "Save a Copy…", "Replace It", "Combine"].every((x) => [...dialog().querySelectorAll("button")].some((b) => b.textContent === x));
    r.mine = tracked(app, "insertion", "Dana").length === 0;
    press("Combine", dialog());
    const res = await saving;
    r.combined = !!res && !res.conflict && tracked(app, "insertion", "Dana").join("").includes("summer");
    s = await open();
    r.shows = !s.q(".combine-save").checked && !s.q(".open-notes").checked && s.q(".open-notes-doc").disabled;
    press("Cancel", dialog());
    await s.done;
    return sayAll(r);
  }));
}

// Pictures (PROSE_SNAPSHOT_ONLY=sharing-open,sharing-saved,sharing-combined,sharing-settings,sharing-ask,sharing-who,sharing-details,sharing-unnamed,sharing-name,sharing-undone; -dark after any)
export async function sharingScene(app, which) {
  const [, what, theme] = which.split("-");
  if (theme) await app.setTheme({ theme, pageWhite: false, accent: "blue" });
  await paper(app, "Leaf paper");
  if (!["settings", "unnamed", "name"].includes(what)) await call("selftest_shared", "note", app.path, { name: "Dana" });
  if (["saved", "combined", "ask"].includes(what)) { type(app, "under the ground", 0, "deep "); await dana(app, [["spring.", "early"], ["autumn.", "October."], ["Bark", "Birch"]]); }
  if (what === "details") { type(app, "under the ground", 0, "deep "); await dana(app, [["spring.", "early"]], { settings: { raggedRight: true, journal: "science", abbreviations: [{ short: "ROS", long: "reactive oxygen species" }] }, comment: "Which hairs?" }); }
  if (["unnamed", "name"].includes(what)) { await dana(app, [["spring.", "early"]], { program: true }); await app.save(false); }
  if (what === "undone") { await dana(app, [["spring.", "early"]]); await app.save(false); press("Undo"); type(app, "under the ground", 0, "deep "); app.save(false); await until(dialog); }
  if (what === "name") press("Name Them…");
  if (what === "combined" || what === "details") await app.save(false);
  if (what === "ask") { app.prefs.combineAtSave = false; app.save(false); }
  await app.sharing.look();
  if (what === "details") press("Details…");
  if (what === "who") document.querySelector("#status .shared-who")?.click();
  if (what === "settings") { app.run("preferences"); await until(() => dialog()?.querySelector(".shared-head")); await wait(600); dialog().querySelector(".shared-head").scrollIntoView({ block: "start" }); }
  await app.render();
  await wait(500);
}
