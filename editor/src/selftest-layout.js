// The self-test's checks that the text in the window agrees with its typeset pages: the "Column 2" marks
// where a second column really starts, whatever the front matter is; and with one version shown
// (versions.js), everything numbered counted as that version's pages count it, nothing saved changed.
// Each makes its own document, sets the view it needs and puts it back. Nothing here goes by the
// width of a line: the pages' own lines are read back (selftest_page_lines).

import { call } from "./rpc.js";
import { pagesKey } from "./pages.js";
import { schema } from "./schema.js";
import { shownVersion } from "./versionmarks.js";
import * as versionsUI from "./versions.js";

const N = schema.nodes, M = schema.marks;
const t = (x, marks) => schema.text(x, marks);
const p = (...kids) => N.paragraph.create(null, kids.map((k) => (typeof k === "string" ? t(k) : k)));
const h = (text, marks) => N.heading.create({ level: 1 }, t(text, marks));
const only = (name) => [M.version.create({ names: [name] })];
const until = async (ok, ms = 20000) => { const end = performance.now() + ms; while (!ok() && performance.now() < end) await new Promise((r) => setTimeout(r, 25)); return !!ok(); };

// 1. Documents by their front matter. The main text's words are its own (no front matter has them)
const TREES = "alder birch cedar dogwood elm fir ginkgo hazel ironwood juniper kauri larch maple nutmeg oak pine quince rowan spruce tamarack".split(" ");
const sentence = (k, i) => `The ${TREES[(k * 7 + i) % 20]} and ${TREES[(k * 3 + i * 5 + 1) % 20]} trees grew through the season and were measured each week. `;
const words = (s) => (s.match(/[A-Za-z][A-Za-z'’-]{2,}/g) || []).map((w) => w.toLowerCase());
const BODY = new Set(words(`${TREES.join(" ")} ${sentence(0, 0)}`));
const body = (n) => Array.from({ length: n }, (_, k) => p(Array.from({ length: 8 }, (_x, i) => sentence(k, i)).join("")));
const title = () => N.title.create(null, t("Quokkas nibble seedlings"));

async function fronts(app) {
  const info = await call("selftest_figure", app.docId);
  const fig = N.figure.create({ id: "fig-front", asset: info.asset, page: 1, width: 80, height: Math.round(80 * info.height / info.width) }, N.figcaption.create(null, t("Quokkas.")));
  return {
    "title alone": [title(), h("Introduction")],
    "title and authors": [title(), p("Malcolm Dawes, Dana Park"), h("Introduction")],
    "title, authors, abstract": [title(), p("Malcolm Dawes, Dana Park"), h("Abstract"), p("Quokkas nibble seedlings at dusk."), h("Introduction")],
    "nothing before the first heading": [h("Introduction")],
    "a figure first": [title(), h("Introduction"), fig],
    "no headings": [title()],
  };
}

async function newIn(app, journal) {
  app.dirty = false;
  await app.newDocument(true);
  app.setJournal(journal);
}
const fill = (app, blocks) => app.view.dispatch(app.view.state.tr.replaceWith(0, app.view.state.doc.content.size, blocks));

// 2. A paper that's also a thesis chapter: of everything numbered, one that's only in the thesis first
const REFS = [["smith2020", "Smith", 2020, "Light shapes shoots"], ["lee2021", "Lee", 2021, "Water shapes roots"], ["park2022", "Park", 2022, "Wind shapes leaves"]]
  .map(([id, family, year, name]) => ({ id, type: "article-journal", title: name, author: [{ family, given: "Ann" }], issued: { "date-parts": [[year]] }, "container-title": "Plant Cell" }));

async function twoVersions(app) {
  await newIn(app, "nature");
  const info = await call("selftest_figure", app.docId);
  const fig = (id, legend, marks) => N.figure.create({ id, asset: info.asset, page: 1, width: 60, height: Math.round(60 * info.height / info.width) }, N.figcaption.create(null, t(legend)), marks);
  const cell = (x) => N.table_cell.create(null, [p(x)]);
  const table = (id, legend, marks) => N.table_figure.create({ id }, [N.table_caption.create(null, t(legend)), N.table.create(null, [N.table_row.create(null, [cell("Tree"), cell("3")])])], marks);
  const eq = (id, marks) => N.math_display.create({ id, tex: "h = a + b" }, null, marks);
  const cite = (key, marks) => N.citation.create({ keys: [key] }, null, marks);
  const note = (x, marks) => N.footnote.create(null, t(x), marks);
  const li = (x, marks) => N.list_item.create(null, [N.paragraph.create(null, t(x, marks))]);
  const T = only("Thesis");
  app.references = REFS.map((r) => ({ ...r }));
  app.settings.numberedHeadings = true;
  fill(app, [N.title.create(null, t("One text, two versions")), N.toc.create({ kind: "contents" }), h("Opening"), h("Survey", T),
    p(t("Counted by hand", T), note("Twice.", T), cite("smith2020", T), t(" ", T), "Counted by eye", note("Once."), cite("lee2021"), ", as ", N.xref.create({ target: "fig-lv2", form: "label" }), " has it", cite("park2022", [M.leftout.create()]), "."),
    N.ordered_list.create(null, [li("Quokkas", T), li("Wombats")]),
    fig("fig-lv1", "Survey sites.", T), fig("fig-lv2", "Shoots."), table("tbl-lv1", "Sites.", T), table("tbl-lv2", "Counts."), eq("eq-lv1", T), eq("eq-lv2"),
    h("Findings"), p("The shoots grew."), h("References")]);
  app.settings.versions = { list: [{ name: "Paper", journal: "nature" }, { name: "Thesis", journal: "nature" }], shown: null, all: "nature" };
  versionsUI.loadVersions(app);
}

// What the window shows of it: each thing's number (null: none), and the references listed
function shownNumbers(app) {
  const dom = app.view.dom, all = (sel) => [...dom.querySelectorAll(sel)];
  const label = (el) => (getComputedStyle(el).getPropertyValue("--label").match(/\d+/) || [null])[0];
  return {
    headings: all("h2").map((e) => `${e.closest("[data-num]")?.dataset.num || "-"} ${e.textContent.replace(/^Thesis|^T(?=S)/, "")}`).join(", "),
    contents: all(".prose-toc .toc-entry").map((e) => `${e.querySelector(".toc-num")?.textContent || "-"} ${e.querySelector(".toc-text").textContent}`).join(", "),
    // (a footnote's number is the stylesheet's counter: whether each counts, or shows *)
    notes: all(".footnote").map((e) => { const s = getComputedStyle(e, "::after"); return s.counterIncrement.startsWith("prose-footnote") ? "counts" : s.content.replace(/["']/g, ""); }).join(", "),
    cites: all("sup.citation").map((e) => e.textContent).join(", "),
    xref: all(".xref").map((e) => e.textContent).join(", "),
    list: all("ol > li").map((e) => (getComputedStyle(e).listStyleType === "none" ? "-" : e.getAttribute("value") || String([...e.parentElement.children].indexOf(e) + 1))).join(", "),
    figures: all(".prose-figure").map(label).join(", "),
    tables: all(".table-figure").map(label).join(", "),
    equations: all(".math-display").map((e) => (e.textContent.match(/\((\d+)\)\s*$/) || [null, "-"])[1]).join(", "),
    refs: all(".ref-list .ref-entry").map((e) => (e.textContent.match(/Smith|Lee|Park/) || ["?"])[0]).join(", "),
  };
}

export async function layoutChecks({ check, app }) {
  const v = app.view;

  await check("The “Column 2” mark is where the page's second column starts, never above the title: with a title alone, with authors, with an abstract, nothing before the first heading, a figure first; and there's none in a one-column journal", async () => {
    const was = { layout: app.layoutNow(), journal: app.prefs.last_journal }, r = {}, seen = {};
    try {
      await newIn(app, "biorxiv_house");
      await app.setView({ layout: "print" });
      const shapes = await fronts(app);
      for (const [name, front] of Object.entries(shapes)) {
        fill(app, [...front, ...body(16)]);
        await app.render();
        const { cols } = pagesKey.getState(v.state), marks = v.dom.querySelectorAll(".pb-col").length;
        const first = cols.find((c) => c.page === 1);
        // (no main section, one column on the pages too: no mark)
        if (name === "no headings") { r[name] = !cols.length && !marks; if (!r[name]) seen[name] = cols; continue; }
        // (the page's right-hand column: its first line of the main text)
        const printed = await call("selftest_page_lines", app.docId, app.pageMap.rev, 0);
        const line = printed.lines.find((l) => l.col === 1 && !l.across && words(l.text).length > 2 && words(l.text).slice(1, -1).every((w) => BODY.has(w)));
        const at = first ? words(v.state.doc.textBetween(first.pos, Math.min(first.pos + 160, v.state.doc.content.size), " ", " ")).slice(0, 3).join(" ") : null;
        let intro = null;
        v.state.doc.descendants((n, pos) => { if (n.type === N.heading && n.textContent === "Introduction") intro = pos; return intro === null; });
        const want = line ? words(line.text).slice(0, 3).join(" ") : null;
        r[name] = !!first && !!want && first.pos > intro && at === want && marks === cols.length;
        if (!r[name]) seen[name] = { cols, marks, intro, at, want };
      }
      app.setJournal("nature");
      fill(app, [title(), h("Introduction"), ...body(16)]);
      await app.render();
      r["one column"] = app.pageCount > 1 && !pagesKey.getState(v.state).cols.length && !v.dom.querySelector(".pb-col");
    } finally {
      await app.setView({ layout: was.layout });
      app.prefs.last_journal = was.journal;
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, seen });
  });

  await check("With one version shown, the window counts what its pages count: headings, Contents, footnotes, citations, references, lists, figures, tables and equations; with all shown, everything again; renaming the one shown keeps its numbers", async () => {
    const was = { layout: app.layoutNow(), pane: app.refPane.visible }, r = {}, seen = {};
    const ALL = { headings: "1 Opening, 2 Survey, 3 Findings, - References", contents: "1 Opening, 2 Survey, 3 Findings, - References", notes: "counts, counts",
      cites: "1, 2, ?", xref: "Fig. 2", list: "1, 2", figures: "1, 2", tables: "1, 2", equations: "1, 2" };
    const PAPER = { headings: "1 Opening, - Survey, 2 Findings, - References", contents: "1 Opening, 2 Findings, - References", notes: "*, counts",
      cites: "?, 1, ?", xref: "Fig. 1", list: "-, 1", figures: ", 1", tables: ", 1", equations: "-, 1", refs: "Lee" };
    const agree = (name, want) => { const got = shownNumbers(app); for (const k of Object.keys(want)) if (!(r[`${name} ${k}`] = got[k] === want[k])) seen[`${name} ${k}`] = [got[k], want[k]]; };
    const refs = (want) => until(() => shownNumbers(app).refs === want);
    try {
      await twoVersions(app);
      await app.setView({ layout: "print" });
      await refs("Smith, Lee, Park");
      agree("all", ALL);
      versionsUI.showVersion(app, "Paper", { quiet: true });
      r["paper refs"] = await refs(PAPER.refs);
      agree("paper", PAPER);
      // (the pages: the same headings' numbers, the same one reference)
      await app.render();
      let text = "";
      for (let i = 0; i < app.pageCount; i++) text += (await call("selftest_page_lines", app.docId, app.pageMap.rev, i)).lines.map((l) => l.text).join("\n") + "\n";
      r.pages = /^\s*1\.?\s+Opening/m.test(text) && /^\s*2\.?\s+Findings/m.test(text) && !/Survey/.test(text) && /Lee/.test(text) && !/Smith|Park/.test(text);
      if (!r.pages) seen.pages = text.slice(0, 600);
      // (what isn't in it: greyed)
      const grey = v.dom.querySelector(".version-out"), plain = [...v.dom.querySelectorAll("p")].find((e) => /The shoots grew/.test(e.textContent));
      r.grey = !!grey && getComputedStyle(grey).color !== getComputedStyle(plain).color;
      // (the References pane: the version's, none said to be missing from the libraries)
      if (!was.pane) app.refPane.open();
      const pane = document.getElementById("refpane");
      r.pane = await until(() => pane.querySelectorAll(".rp-list li").length === 1) && /cited once/.test(pane.textContent) && !pane.querySelector(".rp-missing");
      if (!r.pane) seen.pane = pane.textContent.slice(0, 300);
      // Versions…: Paper renamed while it's shown
      versionsUI.applyVersions(app, [{ name: "Article", journal: "nature", was: "Paper" }, { name: "Thesis", journal: "nature", was: "Thesis" }], [{ name: "Paper" }, { name: "Thesis" }]);
      r.renamed = shownVersion() === "Article";
      agree("renamed", PAPER);
      versionsUI.showVersion(app, "Thesis", { quiet: true });
      r["thesis refs"] = await refs("Smith, Lee");
      agree("thesis", ALL);
      versionsUI.showVersion(app, null, { quiet: true });
      r["all again refs"] = await refs("Smith, Lee, Park");
      agree("all again", ALL);
      r.nothingGrey = !v.dom.querySelector(".version-out, .version-out-block, .version-out-item");
    } finally {
      if (app.refPane.visible && !was.pane) app.refPane.close();
      if (shownVersion()) versionsUI.showVersion(app, null, { quiet: true });
      app.settings.versions = null;
      await app.setView({ layout: was.layout });
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify({ failed: Object.keys(r).filter((k) => !r[k]), seen });
  });

  await check("Showing one version changes nothing in the document: not marked as changed, and saved with it shown, the file has the same text, comments and references; with all shown again, the same file", async () => {
    const r = {}, seen = {};
    const dir = await call("selftest_dir");
    const saved = async (file) => {
      app.path = `${dir}/${file}`;
      app.fileStamp = null;
      if (!(await app.save(false))) return null;
      const parts = {};
      for (const name of ["document.md", "document.json", "review.json", "references.json", "settings.json"]) parts[name] = await call("selftest_word_part", app.path, name);
      return parts;
    };
    try {
      await twoVersions(app);
      const doc = v.state.doc;
      await saved("one-text.pwf");   // (the first save gives the document its id)
      const before = await saved("one-text.pwf");
      app.dirty = false;
      versionsUI.showVersion(app, "Paper", { quiet: true });
      await app.render();
      r.view = v.state.doc === doc && !app.dirty;
      const during = await saved("one-text.pwf");
      app.dirty = false;
      versionsUI.showVersion(app, null, { quiet: true });
      await app.render();
      r.viewBack = v.state.doc === doc && !app.dirty;
      const after = await saved("one-text.pwf");
      const same = (a, b, names) => names.filter((n) => !a || !b || !a[n] || a[n] !== b[n]);
      const text = ["document.md", "document.json", "review.json", "references.json"];
      r.textKept = !same(before, during, text).length;
      r.allKept = !same(before, after, [...text, "settings.json"]).length;
      if (!r.textKept) seen.during = same(before, during, text);
      if (!r.allKept) seen.after = same(before, after, [...text, "settings.json"]);
      // (and the settings with it shown differ only by which one is shown)
      const [a, b] = [before, during].map((x) => JSON.parse(x["settings.json"]));
      r.settings = a.versions.shown === null && b.versions.shown === "Paper" && JSON.stringify({ ...a, versions: 0 }) === JSON.stringify({ ...b, versions: 0 });
      if (!r.settings) seen.settings = [a, b];
    } finally {
      if (shownVersion()) versionsUI.showVersion(app, null, { quiet: true });
      app.settings.versions = null;
      app.path = null;
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, seen });
  });
}

// The snapshots: a two-column paper with only a title (column-mark); a paper and thesis with the paper
// shown (one-version), and with both (one-version-all)
export async function layoutScene(app, which) {
  await app.setTheme({ theme: "light", pageWhite: false, accent: "blue" });
  if (which === "column-mark") {
    await newIn(app, "biorxiv_house");
    fill(app, [title(), h("Introduction"), ...body(16)]);
  } else await twoVersions(app);
  await app.setView({ layout: "print", pagesHidden: false, comments: false, navigation: false });
  if (which === "one-version") {
    versionsUI.showVersion(app, "Paper", { quiet: true });
    await until(() => shownNumbers(app).refs === "Lee");
  }
  await app.render();
  app.scroller.scrollTop = 0;
}
