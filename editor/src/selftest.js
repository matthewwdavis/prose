// The self-test: runs inside the real window (PROSE_SMOKE=1) and checks the things a person
// would do: typing and formatting, styles, Track Changes, comments, figures, tables, equations,
// citations, cross-references, the typeset pages and page breaks, saving and opening, Word
// import, and the three exports.

import { TextSelection, NodeSelection, AllSelection } from "prosemirror-state";
import { sectionAt, sectionLabel } from "./sectioncount.js";
import { schema } from "./schema.js";
import { call, pageUrl, assetUrl, pending } from "./rpc.js";
import { pagesKey, pageAt } from "./pages.js";
import { placeNow } from "./pagejump.js";
import { computeNumbers } from "./numbering.js";
import { labels, objectLabel } from "./nodeviews.js";
import { labelMenuItems } from "./legendlabels.js";
import * as cmd from "./commands.js";
import { isSuggestChangesEnabled } from "@handlewithcare/prosemirror-suggest-changes";
import { docToPandoc, pandocToDoc } from "./pandoc.js";
import { writtenOut } from "./figrefs.js";
import { WORD_HTML, GDOCS_HTML, WORD_FIGREF_HTML } from "./selftest-paste.js";
import { tidyPastedHTML } from "./paste.js";
import { insertDataFile, supplementOf } from "./supplement.js";
import { Slice, Fragment } from "prosemirror-model";
import { undo, redo, undoDepth, closeHistory } from "prosemirror-history";
import { searchKey } from "./search.js";
import { rgba } from "./glass.js";
import { paperChapters } from "./chapters.js";
import { openDialog } from "./dialogs.js";
import { SHOW_IN, IS_MAC, keyLabel } from "./keys.js";
import { symbolShortcutsDialog } from "./symbolkeys.js";
import { zoomToSlider } from "./zoom.js";
import { findBlock, authorBlocks, blockMisplaced } from "./authorblock.js";
import { withAuthorIds, rolesOf, withRoles } from "./credit.js";
import { creditBlocks, findCredit, creditToText } from "./creditblock.js";
import { pictureScale, columnLeft, textRoomPx, paneWidth, MIN_PANE_PX, BESIDE_DEFAULT } from "./beside.js";
import { browserLean } from "./breakcaret.js";

import { findJournal, documentJournal, tookJournals, awayJournals } from "./journalsearch.js";
import { drawnFigure, replaceFigureFile, linkToMosaic, labelsBeforeExport } from "./mosaicfigs.js";
import { termChecks, termScene } from "./selftest-terms.js";   // (LaTeX-style typing and defined terms)
import { equalContributionChecks } from "./selftest-equal.js";   // (authors who contributed equally)
import { refChecks } from "./selftest-refs.js";   // (table and equation references edited in place)
import { panesChecks, panesScene } from "./selftest-panes.js";   // (the panes over the glass, the combo boxes)
import { colourChecks, colourScene } from "./selftest-colours.js";   // (text colours on the dark page; colours left behind by a paste)
import { saveIconsChecks, saveIconsScene } from "./selftest-saveicons.js";   // (Home ▸ File: Save, Save As, Checkpoint)
import { caretChecks } from "./selftest-caret.js";   // (the cursor and the scroll near page marks and legends)
import { togetherChecks, togetherScene } from "./selftest-together.js";   // (features that meet)
import { refsChangesChecks } from "./selftest-refschanges.js";   // (references, where they meet a co-author's changes)
import { trackedChecks } from "./selftest-tracked.js";   // (what Track Changes records, with the keys)
import { liveChecks } from "./selftest-live.js";
export { secondPerson } from "./selftest-live.js";   // (run in the other window: main.js's window.__proseSelfTest)   // (writing together: the relay)
import { togetherScene as liveScene } from "./selftest-livepictures.js";
import { sharingChecks, sharingScene } from "./selftest-sharing.js";   // (a document co-authors save too)
import { layoutChecks, layoutScene } from "./selftest-layout.js";   // (the text agreeing with its pages: column marks, one version shown)
import { figureDragChecks, figureDragScene } from "./selftest-figuredrag.js";   // (figures dragged in Print Layout, and to Here)
import * as versionsUI from "./versions.js";
import { searchItems } from "./commandsearch.js";
import { shownVersion } from "./versionmarks.js";
import { dialogOf, withinLimit, cancelDialogs, slowAnswers } from "./selftest-wait.js";   // (waits that end)
const N = schema.nodes;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// A sample of what Word or Google Docs put on the clipboard, pasted into a new document (the
// paste check, and the snapshots' picture of it); the notes the paste showed
export async function pasteSample(app, which) {
  const c = document.createElement("canvas");
  c.width = 240; c.height = 160;
  const g = c.getContext("2d");
  g.fillStyle = "#2b5fc7"; g.fillRect(20, 20, 200, 120);
  const png = c.toDataURL("image/png");
  app.dirty = false;
  await app.newDocument(true);
  const v = app.view;
  v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
  app.lastPaste = null;
  v.pasteHTML((which === "word" ? WORD_HTML : GDOCS_HTML).replaceAll("DATA_URI", png));
  const info = app.lastPaste;
  app.lastPaste = null;
  return info ? app.afterPaste(info) : null;
}

// A figure exported from a mosaic document (api.selftest_mosaic_figure), placed at the end; false
// without mosaic's command line
export async function placeMosaicFigure(app) {
  const info = await call("selftest_mosaic_figure", app.docId);
  if (info.skip) return false;
  const v = app.view;
  v.dispatch(v.state.tr.insert(v.state.doc.content.size, schema.nodes.paragraph.create(null, schema.text("The figure from mosaic:"))));
  v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
  cmd.insertFigure(info)(v.state, v.dispatch);
  return true;
}

// For a picture: a paragraph with highlighted and coloured words, two words selected with the mouse,
// the mini toolbar over them with its highlighter's palette open
export async function miniSample(app) {
  const v = app.view, N = schema.nodes, M = schema.marks;
  const t = (text, marks = []) => schema.text(text, marks);
  v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create(null, [
    t("Leaves of Sunny Top trees "), t("turned yellow", [M.highlight.create({ color: "yellow" })]), t(" and "),
    t("fell early", [M.color.create({ color: "C00000" })]), t(" in the orchard. The cause is too little light in the lower canopy.")])));
  const para = v.state.doc.lastChild, p = v.state.doc.content.size - para.nodeSize + 1;
  const from = p + para.textContent.indexOf("too little light"), to = from + "too little light".length;
  v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, from, to)));
  v.focus();
  app.minibar.mouse = true;
  document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: v.coordsAtPos(from).left + 60 }));
  await new Promise((r) => setTimeout(r, 80));
  app.minibar.el.style.opacity = "1";
  app.minibar.el.querySelector('[data-palette="highlight"]').click();
}

// For pictures: a blank prose; a PDF's pages to choose from; the references cited, under References
// and in the pane; Print Preview
// A small table with a note, for the pictures
function tableFromRowsForScene() {
  const N = schema.nodes, t = (x) => schema.text(x);
  const cell = (type, x, extra = []) => type.create(null, N.paragraph.create(null, [t(x), ...extra]));
  return N.table_figure.create({ id: "tbl-dark01" }, [N.table_caption.create(null, t("Trees sampled.")),
    N.table.create(null, [N.table_row.create(null, [cell(N.table_header, "Tree"), cell(N.table_header, "Height (m)")]),
      N.table_row.create(null, [cell(N.table_cell, "SFL-1", [N.tnote_ref.create({ note: "tn-dark1" })]), cell(N.table_cell, "4.2")]),
      N.table_row.create(null, [cell(N.table_cell, "SFL2"), cell(N.table_cell, "3.8")])]),
    N.table_notes.create(null, N.table_note.create({ id: "tn-dark1" }, t("The seed lot.")))]);
}

// A document for following a figure reference: "As Fig. 1b shows" at its top and the figure (live
// labels a–c) some pages down, so the text and the typeset pages both have to go to it. The
// reference's span once the pages are typeset
async function xrefJumpDoc(app) {
  const v = app.view, N = schema.nodes;
  const info = await call("selftest_figure", app.docId);
  const t = (x) => schema.text(x);
  const legend = N.figcaption.create(null, [t("Growth of the trees. "), N.panel_label.create({ letters: "a" }), t(" Height of the alder trees through the season, measured each week. "),
    N.panel_label.create({ letters: "b" }), t(" Width of the birch trunks at breast height, in the second year. "),
    N.panel_label.create({ letters: "c" }), t(" Leaves counted on the cedar shoots.")]);
  const filler = (i) => N.paragraph.create(null, t(`Paragraph ${i}. The trees grew through the season and were measured each week: their height, the width of their trunks and their leaves, in both fields and in both years of the trial.`));
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Following a figure reference")),
    N.paragraph.create(null, [t("As "), N.xref.create({ target: "fig-jump1", form: "label", panels: "b" }), t(" shows, the trunks widen.")]),
    ...Array.from({ length: 34 }, (_, i) => filler(i + 1)),
    N.figure.create({ id: "fig-jump1", asset: info.asset, page: 1, width: info.width, height: info.height, panels: "a,b,c" }, legend),
    ...Array.from({ length: 8 }, (_, i) => filler(i + 35))]));
  await app.render();
  for (let i = 0; i < 100 && !(app.pageMap && app.preview.pages.length > 2); i++) await wait(50);
  return v.dom.querySelector("span.xref");
}

// A document for following each kind of reference to the middle of the window (17 Nov
// 2026): at its top, references to a heading, a table, an equation and a tall figure (Fig. 2d, its
// picture taller than the window), each pages away; "As Fig. 1c shows" just before Figure 1, so the
// figure can be on screen when its reference is clicked. {spans: the references' spans, by name;
// at(id): an item's place now}
async function xrefCentreDoc(app) {
  const v = app.view, N = schema.nodes;
  const info = await call("selftest_figure", app.docId);
  const t = (x) => schema.text(x);
  const legend = (title, words) => N.figcaption.create(null, [t(`${title} `), ...words.flatMap((w, i) => [N.panel_label.create({ letters: "abcd"[i] }), t(` ${w} `)])]);
  const long = (tree) => `The ${tree} trees measured each week through both seasons, their height, the width of their trunks at breast height and the leaves on their shoots, in both fields and both years of the trial.`;
  const filler = (i) => N.paragraph.create(null, t(`Paragraph ${i}. The trees grew through the season and were measured each week: their height, the width of their trunks and their leaves, in both fields and in both years of the trial.`));
  const fill = (from, n) => Array.from({ length: n }, (_, i) => filler(from + i));
  const cell = (type, x) => type.create(null, N.paragraph.create(null, t(x)));
  const table = N.table_figure.create({ id: "tbl-ctr1" }, [N.table_caption.create(null, t("Trees sampled in each field.")),
    N.table.create(null, [N.table_row.create(null, [cell(N.table_header, "Tree"), cell(N.table_header, "Height (m)")]),
      ...["alder", "birch", "cedar", "elm"].map((x, i) => N.table_row.create(null, [cell(N.table_cell, x), cell(N.table_cell, `${3 + i}.2`)]))])]);
  const ref = (target, panels = "") => N.xref.create({ target, form: "label", ...(panels ? { panels } : {}) });
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Following references to the middle")),
    N.paragraph.create(null, [t("See "), ref("sec-ctr1"), t(", "), ref("tbl-ctr1"), t(", "), ref("eq-ctr1"), t(" and "), ref("fig-ctr2", "d"), t(".")]),
    ...fill(1, 14),
    N.heading.create({ level: 1, id: "sec-ctr1" }, t("Measuring the trees")),
    ...fill(15, 10), table, ...fill(25, 10),
    N.math_display.create({ tex: "h = a + b t + c t^2", id: "eq-ctr1" }),
    ...fill(35, 10),
    N.paragraph.create(null, [t("As "), ref("fig-ctr1", "c"), t(" shows, the leaves came late.")]),
    N.figure.create({ id: "fig-ctr1", asset: info.asset, page: 1, width: info.width, height: info.height, panels: "a,b,c" },
      legend("Growth of the trees.", ["Height of the alder trees.", "Width of the birch trunks.", "Leaves counted on the cedar shoots."])),
    ...fill(45, 10),
    N.figure.create({ id: "fig-ctr2", asset: info.asset, page: 1, width: 150, height: 260, panels: "a,b,c,d" },
      legend("The trees through two seasons.", [long("alder"), long("birch"), long("cedar"), long("dogwood")])),
    ...fill(55, 10)]));
  await app.render();
  for (let i = 0; i < 100 && !(app.pageMap && app.preview.pages.length > 4); i++) await wait(50);
  // (the passes that follow a change (links, numbers) given their moment, and the pages set again
  // after them: new pages arriving mid-check would start the pane again from its top)
  await wait(800);
  await app.render();
  const at = (id) => { let p = null; v.state.doc.descendants((n, q) => { if (p === null && n.attrs && n.attrs.id === id && !n.isInline) p = q; return p === null; }); return p; };
  const spans = {};
  v.state.doc.descendants((n, q) => { if (n.type === N.xref && !spans[n.attrs.target]) spans[n.attrs.target] = v.nodeDOM(q); });
  return { spans, at };
}

// Where a followed item sits in the text (17 Nov 2026: in the middle of the window): its
// middle's distance from the window's middle (off), its top's from the window's top (gap), its
// height and the window's (h, view); end: the text scrolled as far as it goes; shown: all of it in
// view; lit: the lit part of its legend wholly in view, and that part's middle's distance from the
// window's (litOff)
function textPlace(app, pos) {
  const sc = app.scroller, sr = sc.getBoundingClientRect(), r = app.view.nodeDOM(pos).getBoundingClientRect();
  const top = sr.top, bottom = sr.top + sc.clientHeight;
  const parts = [...app.view.dom.querySelectorAll(".panel-flash")].map((e) => e.getBoundingClientRect()).filter((b) => b.height > 0);
  const lt = parts.length ? Math.min(...parts.map((b) => b.top)) : null, lb = parts.length ? Math.max(...parts.map((b) => b.bottom)) : null;
  return { off: Math.round((r.top + r.bottom) / 2 - (top + bottom) / 2), gap: Math.round(r.top - top), h: Math.round(r.height), view: Math.round(bottom - top),
    end: sc.scrollTop <= 1 || sc.scrollTop >= sc.scrollHeight - sc.clientHeight - 1, shown: r.top >= top - 1 && r.bottom <= bottom + 1,
    lit: lt != null && lt >= top - 1 && lb <= bottom + 1, litOff: lt != null ? Math.round((lt + lb) / 2 - (top + bottom) / 2) : null, top: sc.scrollTop };
}

// The same in the typeset pages' pane, for what a follow marked there (placed: app.followedOnPages):
// the item's box on its page; marks: what it marked all in view, and its middle's distance from the pane's
function pagePlace(app, placed) {
  const pane = app.preview.el, el = app.preview.list.children[placed.page - 1];
  const r = el.getBoundingClientRect(), pr = pane.getBoundingClientRect();
  const top = pr.top + app.preview.bar.offsetHeight, bottom = pr.top + pane.clientHeight;
  const y = (q) => r.top + (q / placed.h) * r.height;
  const bt = y(placed.box[1]), bb = y(placed.box[3]);
  // (the marks where markSpot put them, gone or not: a window the self-test runs in may be slow)
  const marks = (placed.rects || []).map((q) => ({ top: y(q[1]), bottom: y(q[3]) }));
  const mt = marks.length ? Math.min(...marks.map((b) => b.top)) : null, mb = marks.length ? Math.max(...marks.map((b) => b.bottom)) : null;
  return { off: Math.round((bt + bb) / 2 - (top + bottom) / 2), gap: Math.round(bt - top), h: Math.round(bb - bt), view: Math.round(bottom - top),
    end: pane.scrollTop <= 1 || pane.scrollTop >= pane.scrollHeight - pane.clientHeight - 1, shown: bt >= top - 1 && bb <= bottom + 1,
    marks: marks.length > 0 && mt >= top - 1 && mb <= bottom + 1, markOff: mt != null ? Math.round((mt + mb) / 2 - (top + bottom) / 2) : null, top: Math.round(pane.scrollTop) };
}

// In the middle (within 4 px), or as far as the scroll goes
const centredAt = (p) => Math.abs(p.off) <= 4 || p.end;
// Taller than the view: its top 24 px (the pages: 12) under the view's top with its lit part in view,
// or that part in the middle
const tallRule = (p, gap, lit, litOff) => lit && (Math.abs(p.gap - gap) <= 4 || Math.abs(litOff) <= 4 || p.end);

// A real click on an element's middle (⌘ held: command), scrolled into view first
async function clickOn(el, command) {
  el.scrollIntoView({ block: "center" });
  await wait(250);
  const b = el.getBoundingClientRect();
  return clickAt(b.left + b.width / 2, b.top + b.height / 2, { command });
}

// A real click at (x, y) in the window: on a Mac through WebKit's own handling (api selftest_click),
// elsewhere as events made here. command, shift: held; clicks: the click's count (2: a double-click's
// second click); to: [x, y], a drag there before the release. "webkit" or "events"
async function clickAt(x, y, { command = false, shift = false, clicks = 1, to = null, series = false } = {}) {
  const mac = /Mac/.test(navigator.platform || "");
  try {
    // (series: a double- or triple-click's clicks all in one go, as a hand makes them: api selftest_click)
    await call("selftest_click", x, y, !!command, clicks, to ? to[0] : null, to ? to[1] : null, !!shift, false, !!series);
    return "webkit";
  } catch {
    const at = document.elementFromPoint(x, y) || document.body;
    // (⌘ pressed for the click, as a person presses it: cmdchord.js)
    const modKey = (type) => window.dispatchEvent(new KeyboardEvent(type, { key: mac ? "Meta" : "Control", metaKey: mac && type === "keydown", ctrlKey: !mac && type === "keydown" }));
    if (command) modKey("keydown");
    const mouse = (cx, cy) => ({ bubbles: true, cancelable: true, clientX: cx, clientY: cy, button: 0, detail: clicks, view: window, shiftKey: !!shift,
      metaKey: !!command && mac, ctrlKey: !!command && !mac });
    at.dispatchEvent(new MouseEvent("mousedown", mouse(x, y)));
    const end = to ? document.elementFromPoint(to[0], to[1]) || at : at;
    if (to) document.dispatchEvent(new MouseEvent("mousemove", mouse(to[0], to[1])));
    end.dispatchEvent(new MouseEvent("mouseup", mouse(...(to || [x, y]))));
    if (!to) at.dispatchEvent(new MouseEvent("click", mouse(x, y)));
    if (!to && clicks === 2) at.dispatchEvent(new MouseEvent("dblclick", mouse(x, y)));
    if (command) modKey("keyup");
    return "events";
  }
}

// Two versions of a short paper with every kind of difference (words changed, a paragraph removed,
// one added, one rewritten, one moved, one moved and edited, a list item added), compared and shown
// side by side (sidebyside.js): for the scene and the self-test
export function besideSample(app) {
  const N = schema.nodes, t = (x) => schema.text(x), p = (x) => N.paragraph.create(null, t(x)), h = (x) => N.heading.create({ level: 1 }, t(x));
  const li = (x) => N.list_item.create(null, [p(x)]);
  const sampled = "Trees were sampled in June at two sites along the northern edge of the orchard, where the soil is shallow and the rows run east to west.";
  const scanned = "Leaf area was measured with a flatbed scanner and the images were processed in batches of forty.";
  const models = "Statistical analyses were carried out with mixed models fitted by restricted maximum likelihood, with tree as a random effect.";
  const moved = "All plant material was collected under permit and the voucher specimens were deposited in the university herbarium.";
  const older = N.doc.create(null, [N.title.create(null, t("Leaf shape in orchards")), h("Methods"), p(moved), p(sampled), p("Weather was not recorded."), p(scanned),
    N.bullet_list.create(null, [li("First site"), li("Second site")]), p("Shoots were counted by hand."), p(models), h("Results"), p("Leaves differed between the sites.")]);
  const newer = N.doc.create(null, [N.title.create(null, t("Leaf shape in sunflower orchards")), h("Methods"),
    p(sampled.replace("June", "July").replace("two sites", "three sites").replace("where the soil is shallow and the rows run east to west", "where the soil is shallow, the trees are older, the canopy is denser and the rows run from east to west across a gentle slope that drains towards the river")),
    p(scanned), N.bullet_list.create(null, [li("First site"), li("A third site, added in the second season"), li("Second site")]),
    p("Every shoot longer than five centimetres was tagged in spring, then counted again in autumn by two people working independently, and the two counts were averaged for each tree before any analysis."),
    p(models), p(moved.replace("university herbarium", "national herbarium")), h("Results"), p("Leaves differed between the sites."), p("Shoot number did not differ.")]);
  app.showComparison({ docId: app.docId, original: docToPandoc(older, {}), revised: docToPandoc(newer, {}), references: [], settings: { journal: "nature" }, author: "Sam",
    name: "leaf-v2 compared with leaf-v1", oldName: "leaf-v1", newName: "leaf-v2", view: "beside" });
  return app.sideBySide;
}

// A paper in two columns with a figure given a position it can't have (the note under it), its
// right-click menu open at Position on Page, or the box for a page's number
async function figurePositionScene(app, which) {
  const v = app.view, N = schema.nodes, t = (x) => schema.text(x);
  app.prefs.last_journal = "biorxiv_house";
  app.dirty = false;
  await app.newDocument(true);
  const info = await call("selftest_figure", app.docId);
  const para = (k) => N.paragraph.create(null, t(`Paragraph ${k}. ${"The trees grew through the season and were measured each week. ".repeat(9)}`));
  const fig = N.figure.create({ id: "fig-place01", asset: info.asset, width: 80, height: Math.round(80 * info.height / info.width), autocrop: false, place: "top", placeCol: "right", placePage: 1 },
    [N.figcaption.create(null, t("Shoots of each tree, counted in autumn."))]);
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Figure positions")), N.heading.create({ level: 1 }, t("Introduction")),
    ...Array.from({ length: 14 }, (_, k) => para(k + 1)), N.paragraph.create(null, [t("As "), N.xref.create({ target: "fig-place01" }), t(" shows, the trees grew.")]),
    fig, ...Array.from({ length: 12 }, (_, k) => para(k + 15))]));
  let at = null; v.state.doc.descendants((n, pos) => { if (n.type === N.figure) at = pos; return at === null; });
  v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, at)));
  await app.render();
  await new Promise((r) => setTimeout(r, 300));
  app.ribbon.select("picture");
  const dom = v.nodeDOM(at);
  dom.scrollIntoView({ block: "center" });
  await new Promise((r) => setTimeout(r, 200));
  if (which === "figure-position-page") { app.editPosition(at); return; }
  if (which === "figure-drag") {
    await app.setView({ layout: "beside", pagesHidden: false });
    app.setPosition(at, { where: "auto" });
    await app.render();
    app.preview.setZoom(0.55);
    await new Promise((r) => setTimeout(r, 1200));
    const b = app.lastRender.figures[0], { sizes, half } = app.lastRender.sheet, box = app.preview.list.children[b.page - 1];
    app.preview.el.scrollTop = box.offsetTop - 60;
    await new Promise((r) => setTimeout(r, 900));
    const q = box.getBoundingClientRect(), [w, h] = sizes[b.page - 1];
    const sx = (x) => q.left + (x / w) * q.width, sy = (y) => q.top + (y / h) * q.height;
    const send = (type, target, x, y) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, pointerId: 7 }));
    const x = sx(b.x > half ? half + 60 : 100), y = sy((b.top + b.bottom) / 2);
    send("pointerdown", box, x, y);
    send("pointermove", window, x + 10, y + 10);
    send("pointermove", window, sx(b.x > half ? 120 : half + 90), sy(b.top > h / 2 ? 140 : h - 160));
    return;
  }
  const art = dom.querySelector(".figure-art"), b = art.getBoundingClientRect();
  art.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: b.left + 30, clientY: b.top + 10 }));
  await new Promise((r) => setTimeout(r, 300));
  const row = [...document.querySelectorAll(".context-menu .cm-item")].find((x) => /Position on Page/.test(x.textContent));
  row?.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
  row?.click();
}

// A new document citing the citation audit's made-up papers (api.selftest_refaudit_setup: one with a wrong
// volume and pages, one right but for a short journal name its registry doesn't give, a report no
// registry knows; their registry records recorded, never the
// network), the References pane open. The records, as set up
export async function refauditDocument(app) {
  const v = app.view;
  const t = (x) => schema.text(x);
  const { records } = await call("selftest_refaudit_setup");
  app.dirty = false;
  app.prefs.last_journal = "nature";
  await app.newDocument(true);
  app.references = JSON.parse(JSON.stringify(records));
  app.refAudit.reset(null);
  for (const r of records) app.refAudit.seen.add(r.id);   // (set up here: not arrivals)
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Branching in an imaginary orchard")), N.heading.create({ level: 1 }, t("Introduction")),
    N.paragraph.create(null, [t("Shoots branch again and again "), N.citation.create({ keys: ["Quill2021", "Alder2020"] }), t(", as growers saw "), N.citation.create({ keys: ["Board2018"] }), t(".")])]));
  await app.refreshBibliography(true);
  await app.refAudit.refresh();
  app.refPane.open();
  return records;
}

export async function scene(app, which) {
  if (which.startsWith("live-")) return liveScene(app, which);   // (writing together: one session for all its pictures)
  const v = app.view, N = schema.nodes;
  app.dirty = false;
  if (which !== "preview") await app.newDocument(true);
  if (which === "pages") {
    const pdf = await call("selftest_pdf_pages", 4);
    app.insertPicture(pdf);   // (the dialog stays open for the picture)
  } else if (which.startsWith("panes-")) {
    await panesScene(app, which);   // (the panes over the glass: selftest-panes.js)
  } else if (which.startsWith("sharing-")) {
    await sharingScene(app, which);   // (a document co-authors save too: selftest-sharing.js)
  } else if (which.startsWith("saveicons-")) {
    await saveIconsScene(app, which);   // (Home ▸ File's buttons: selftest-saveicons.js)
  } else if (which === "terms" || which === "terms-dialog") {
    await termScene(app, which);   // (defined terms: the pane's tab, the box to change one: selftest-terms.js)
  } else if (which === "grammar") {
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area")), N.heading.create({ level: 1 }, t("Introduction")),
      N.paragraph.create(null, t("Irrigated trees lose apical dominance, and there shoots grows in a unusual way. In order to test this, we sampled the the leaves of each tree , and its very unique pattern was clear."))]));
    for (let i = 0; i < 200 && app.grammar.issues.length < 3; i++) await new Promise((r) => setTimeout(r, 100));
    app.grammarPane.open();
    app.ribbon.select("grammar");
  } else if (/^agents-model(-default)?(-dark)?$/.test(which)) {
    // The ribbon's AI Agents tab with Claude Code (a stand-in) on Opus, High effort, and the pane's line saying so;
    // agents-model-default: both menus on Default, saying what it means now ("Default (Fable)", from Claude Code's own settings)
    await app.setTheme({ theme: which.endsWith("-dark") ? "dark" : "light", pageWhite: false, accent: "blue" });
    const claude = await call("selftest_agent", false, "claude");
    if (!app.prefs.agents) { await call("prefs_set", { agents: true }); await app.agentsChanged(); }
    const choice = which.includes("-default") ? { agent: "claude", model: "", effort: "" } : { agent: "claude", model: "opus", effort: "high" };
    await call("agentchat", "settings", { agent: "claude", level: "ask", paths: { claude: claude.path }, choice });
    await app.agentsPane.ctl?.reload();
    app.ribbon.select("agents");
    if (!app.agentsPane.visible) app.run("agentsPane");
    await new Promise((r) => setTimeout(r, 500));
  } else if (which === "agents" || which === "agents-dark" || which === "agents-settings") {
    // The ribbon's AI Agents tab and the chat pane (a stand-in agent as the custom command), after one
    // message; then Codex chosen on the ribbon (a stand-in speaking as Codex: "Edit files" greyed on
    // the slider, the pane's line and note following); or Settings ▸ AI agents
    await app.setTheme({ theme: which === "agents-dark" ? "dark" : "light", pageWhite: false, accent: "blue" });
    const stand = await call("selftest_agent", false);
    const codex = await call("selftest_agent", false, "codex");
    if (!app.prefs.agents) { await call("prefs_set", { agents: true }); await app.agentsChanged(); }
    await call("agentchat", "settings", { agent: "custom", level: "ask", custom: { name: "Stand-in", command: stand.command }, paths: { codex: codex.path } });
    await app.agentsPane.ctl?.reload();
    if (which === "agents-settings") {
      app.run("preferences");
      await new Promise((r) => setTimeout(r, 800));
      document.querySelector("dialog[open] .agents-slot")?.scrollIntoView({ block: "start" });
    } else {
      v.dispatch(v.state.tr.insertText("Leaves were sampled at two sites."));
      app.ribbon.select("agents");
      if (!app.agentsPane.visible) app.run("agentsPane");
      await new Promise((r) => setTimeout(r, 500));
      const pane = document.getElementById("agents");
      pane.querySelector(".agentchat-input").value = "Check the Methods for missing sample sizes";
      pane.querySelector(".agentchat-send").click();
      for (let i = 0; i < 100 && app.agentsPane.chat.state().state !== "idle"; i++) await new Promise((r) => setTimeout(r, 100));
      await app.agentsPane.ctl.setAgent("codex");
      await new Promise((r) => setTimeout(r, 300));
    }
  } else if (which === "button-tip" || which === "button-tip-dark") {
    // (a button's callout: the Review tab's Thesaurus, its name, shortcut and what it does: tips.js)
    await app.setTheme({ theme: which === "button-tip-dark" ? "dark" : "light", pageWhite: false, accent: "blue" });
    app.prefs.buttonTips = true;
    document.querySelector('.ribbon-tab[data-tab="review"]')?.click();
    await new Promise((r) => setTimeout(r, 100));
    document.querySelector('#ribbon [data-tip-name="Thesaurus"]')?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 900));
  } else if (which === "side-by-side" || which === "side-by-side-dark") {
    // Review ▸ Compare… ▸ side by side: the older version left, the newer right, the third difference current
    await app.setTheme({ theme: which === "side-by-side-dark" ? "dark" : "light", pageWhite: false, accent: "blue" });
    const view = besideSample(app);
    await new Promise((r) => setTimeout(r, 300));
    view.act("next"); view.act("next"); view.act("next");
  } else if (which === "side-by-side-objects") {
    // Side by side with what isn't plain text: a figure moved (its legend edited), a table with a
    // cell changed, one with a row added (its two versions beside each other), a citation, an equation added
    const t = (x) => schema.text(x), p = (...x) => N.paragraph.create(null, x.map((y) => (typeof y === "string" ? t(y) : y)));
    const info = await call("selftest_figure", app.docId);
    app.references = [{ id: "smith2020", type: "article-journal", title: "Light shapes the leaves of a shoot", author: [{ family: "Smith", given: "Ann" }], issued: { "date-parts": [[2020]] }, "container-title": "Plant Cell" }];
    const cell = (x, head) => (head ? N.table_header : N.table_cell).create(null, [N.paragraph.create(null, x ? t(x) : null)]);
    const table = (id, cap, rows) => N.table_figure.create({ id }, [N.table_caption.create(null, t(cap)), N.table.create(null, rows.map((r, i) => N.table_row.create(null, r.map((c) => cell(c, i === 0)))))]);
    const fig = (cap) => N.figure.create({ id: "fig-shotch", asset: info.asset, width: info.width, height: info.height, cropTop: info.crop_top || 0, cropBottom: info.crop_bottom || 0, autocrop: true }, N.figcaption.create(null, t(cap)));
    const cite = () => N.citation.create({ keys: ["smith2020"] }), ref = () => N.xref.create({ target: "fig-shotch" });
    const intro = "Affected trees share the same shade responses in every orchard that we visited over the two seasons";
    const older = N.doc.create(null, [N.title.create(null, t("Shade responses in sunflower")), N.heading.create({ level: 1 }, t("Results")),
      fig("Variant allele frequencies in each tree."), p(`${intro} `, cite(), " (", ref(), ")."),
      table("tbl-a", "Heights of the trees.", [["Tree", "Height (m)"], ["SFL-1", "4.2"], ["SFL-2", "3.8"]]),
      table("tbl-b", "Shoots on each tree.", [["Tree", "Shoots"], ["SFL-1", "31"]]), p("The two measures agreed closely across all of the trees.")]);
    const newer = N.doc.create(null, [N.title.create(null, t("Shade responses in sunflower")), N.heading.create({ level: 1 }, t("Results")),
      p(`${intro} `, cite(), " (", ref(), ")."),
      table("tbl-a", "Heights of the trees.", [["Tree", "Height (m)"], ["SFL-1", "4.6"], ["SFL-2", "3.8"]]),
      fig("Variant allele frequencies in each tree, by site."),
      table("tbl-b", "Shoots on each tree.", [["Tree", "Shoots"], ["SFL-1", "31"], ["SFL-2", "12"]]),
      N.math_display.create({ tex: "h = a + b\\,s" }), p("The two measures agreed closely across all of the trees.")]);
    app.showComparison({ docId: app.docId, original: docToPandoc(older, {}), revised: docToPandoc(newer, {}), references: app.references, settings: { journal: "nature" }, author: "Sam",
      name: "shade-v2 compared with shade-v1", oldName: "shade-v1", newName: "shade-v2", view: "beside" });
    await new Promise((r) => setTimeout(r, 900));
  } else if (which === "history" || which === "history-dark" || which === "history-settings") {
    // File ▸ History…: a document with saves, a named checkpoint and a draft (history,
    // history-dark); Settings ▸ History switched on (history-settings). Left open for the picture
    await app.setTheme({ theme: which === "history-dark" ? "dark" : "light", pageWhite: false, accent: "blue" });
    const t = (x) => schema.text(x), dir = await call("selftest_dir");
    await call("history", "set_settings", { changes: { enabled: true } });
    await app.historyChanged();
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area in irrigated trees")), N.heading.create({ level: 1, id: "" }, t("Results")),
      ...Array.from({ length: 5 }, () => N.paragraph.create(null, t("Irrigated trees grow tall, and their leaves are larger and thicker than those of dry trees in every year measured. ".repeat(4))))]));
    app.path = `${dir}/history-scene.pwf`;
    app.name = "history-scene";
    await app.save(false);
    for (const [words, note] of [["Leaves are green in spring.", "Sent to Sam for comments"], ["Shoots grow from the base.", null], ["Roots were weighed dry.", null]]) {
      v.dispatch(v.state.tr.insert(v.state.doc.content.size, [N.heading.create({ level: 2, id: "" }, t(words.replace(".", ""))), N.paragraph.create(null, t(`${words} `.repeat(14)))]));
      await app.save(false);
      if (note) await call("history_checkpoint", app.docId, app.payload(v.state.doc), note, app.path, app.name);
    }
    await call("history", "new_version", { doc: app.settings.id, name: "Shorter abstract", switch: false });
    if (which === "history-settings") app.citationSources();
    else {
      app.openHistory();
      for (let i = 0; i < 100 && document.querySelectorAll(".labapp-history-row").length < 3; i++) await new Promise((r) => setTimeout(r, 50));
      document.querySelectorAll(".labapp-history-row")[1]?.click();
      // (each checkpoint's picture in)
      for (let i = 0; i < 400 && [...document.querySelectorAll(".labapp-history-row")].some((x) => !x.querySelector(".labapp-history-thumb img")); i++) await new Promise((r) => setTimeout(r, 50));
      document.querySelector(".history-dialog .dialog-buttons, dialog[open] .dialog-buttons button")?.blur?.();
    }
    if (which === "history-settings") {
      for (let i = 0; i < 100 && !document.querySelector(".history-slot [data-key]"); i++) await new Promise((r) => setTimeout(r, 50));
      document.querySelector(".history-slot")?.scrollIntoView({ block: "start" });
    }
  } else if (which === "author-block") {
    // The author block made from Document Info, on a copy of a document with typed author lines put
    // in the cache folder as author-draft.prose (PROSE_CACHE): read in on opening, with its note
    const dir = await call("selftest_dir");
    await app.openPath(dir.replace(/[\\/]selftest-\d+$/, "/author-draft.prose"));
    await app.render();
    app.scroller.scrollTop = 0;
  } else if (which === "equation" || which === "equation-keyboard") {
    // The Equation dialog: Word's gallery, Text, the field (equation-keyboard: the on-screen keyboard open)
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Equations")),
      N.paragraph.create(null, [t("Height follows "), N.math_inline.create({ tex: "h = \\frac{a}{1+\\mathrm{e}^{-kt}}\\:\\text{per tree}" }), t(" in each orchard.")])]));
    let pos = null;
    v.state.doc.descendants((n, p) => { if (pos == null && n.type === N.math_inline) pos = p; return pos == null; });
    app.editMath(pos);   // (left open for the picture)
    await new Promise((r) => setTimeout(r, 300));
    if (which === "equation-keyboard") { window.mathVirtualKeyboard.show({ animate: false }); await new Promise((r) => setTimeout(r, 300)); }
  } else if (which === "typing" || which === "hold-menu" || which === "inline-equation") {
    // New ways to type: `code` and $x^2$ as typed (typing); a held a's menu (hold-menu); ⌃='s box
    document.__proseHoldMenu?.close();
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Typing")), N.paragraph.create()]));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    v.focus();
    const type = (text) => { for (const ch of text) { const at = v.state.selection.from; if (!v.someProp("handleTextInput", (f) => f(v, at, at, ch))) v.dispatch(v.state.tr.insertText(ch, at, at)); } };
    type(which === "typing" ? "Reads were sorted with `samtools sort -@ 8` and scaled by $\\alpha x^2$, which cost $5 and $10 per run. Ca" : which === "hold-menu" ? "Reads were sorted at 37 °C, then the Mal" : "The tree height was ");
    if (which === "hold-menu") {
      v.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA", bubbles: true, cancelable: true }));
      type("a");
      await new Promise((r) => setTimeout(r, 700));   // (left open for the picture)
    } else if (which === "inline-equation") {
      // (an equation in the text selected, then ⌃=: it's changed in the box)
      const at = v.state.selection.from;
      v.dispatch(v.state.tr.insert(at, N.math_inline.create({ tex: "\\frac{a}{b}+x^2" })));
      v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, at)));
      app.run("inlineEquationBox");
      await new Promise((r) => setTimeout(r, 300));
    }
  } else if (which.startsWith("ribbon-")) {
    // The objects' tabs: a figure, a table or an equation clicked (Home was the tab before)
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Ribbon")),
      N.paragraph.create(null, [t("Growth follows "), N.math_inline.create({ tex: "y = ax^2 + b" }), t(" in each tree.")])]));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    cmd.insertFigure(await call("selftest_figure", app.docId))(v.state, v.dispatch);
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    cmd.insertTable(3, 3)(v.state, v.dispatch);
    const kind = { "ribbon-picture": N.figure, "ribbon-table": N.table_cell, "ribbon-equation": N.math_inline }[which];
    let pos = null;
    v.state.doc.descendants((n, p) => { if (pos == null && n.type === kind) pos = p; return pos == null; });
    app.ribbon.select("home");
    app.inputAt = { kind: "click", t: performance.now() };
    const sel = kind === N.table_cell ? TextSelection.create(v.state.doc, pos + 2) : NodeSelection.create(v.state.doc, pos);
    v.dispatch(v.state.tr.setSelection(sel).setMeta("pointer", true).scrollIntoView());
  } else if (which === "package" || which === "package-customise") {
    // File ▸ Submission Package…: its summary (a choice kept from before, its files marked changed), and
    // Customise, each choice beside the journal's rule
    app.setJournal("genome_research");
    const t = (x) => schema.text(x);
    const info = await call("selftest_figure", app.docId);
    const fig = (id, text) => N.figure.create({ id, asset: info.asset, width: info.width, height: info.height, cropTop: info.crop_top || 0, cropBottom: info.crop_bottom || 0, autocrop: true }, N.figcaption.create(null, t(text)));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area in sunflower")), N.heading.create({ level: 1 }, t("Results")),
      N.paragraph.create(null, [t("Leaves curl ("), N.xref.create({ target: "sfig-shot11" }), t(").")]), fig("fig-shot10", "Leaf area by tree."),
      N.supplement.create(null, [N.heading.create({ level: 1 }, t("Methods in full")), N.paragraph.create(null, t("Reads were aligned.")),
        ...[1, 2, 3, 4, 5].map((n) => fig(`sfig-shot1${n}`, `Supplementary figure ${n}.`))])]));
    app.settings.package = { genome_research: { first: { supp_figures: "legends" } } };
    app.submissionPackage();   // (not waited for: the picture is of the dialog)
    for (let i = 0; i < 80 && !document.querySelector("dialog[open] .package"); i++) await new Promise((r) => setTimeout(r, 50));
    const dlg = document.querySelector("dialog[open]");
    if (dlg && which === "package-customise") dlg.querySelector(".pk-toggle").click();
    for (let i = 0; i < 80 && dlg && dlg.querySelector(".pk-files .pk-wait"); i++) await new Promise((r) => setTimeout(r, 50));
  } else if (which.startsWith("supplement")) {
    // The Supplementary Information: a note, a figure and a data file, referred to from the main text
    // (supplement-nature: Nature's Extended Data; supplement-plos: PLOS's S1 Fig)
    app.setJournal(which === "supplement-plos" ? "plos_genetics" : "nature");
    const t = (x) => schema.text(x);
    const info = await call("selftest_figure", app.docId);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area in sunflower")),
      N.heading.create({ level: 1 }, t("Results")),
      N.paragraph.create(null, [t("Affected trees carry the same shade responses ("), N.xref.create({ target: "sfig-shot01" }), t(" and "), N.xref.create({ target: "sdata-shot02" }), t(").")]),
      N.supplement.create(null, [N.heading.create({ level: 1 }, t("Variant calling")), N.paragraph.create(null, t("Reads were aligned to the SFL-1 genome and variants called in each tree.")),
        N.figure.create({ id: "sfig-shot01", asset: info.asset, width: info.width, height: info.height, cropTop: info.crop_top || 0, cropBottom: info.crop_bottom || 0, autocrop: true },
          N.figcaption.create(null, t("Variant allele frequencies in each tree."))),
        N.data_file.create({ id: "sdata-shot02", asset: info.asset, name: "shade_responses.xlsx", bytes: 482113 }, N.figcaption.create(null, t("Every somatic variant called, with its depth and frequency.")))])]));
    await new Promise((r) => setTimeout(r, 300));
    let pos = null;
    v.state.doc.descendants((n, p) => { if (pos == null && n.type === N.supplement) pos = p; return pos == null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(pos + 2))).scrollIntoView());
    app.scroller.scrollTop = Math.max(0, (v.coordsAtPos(pos + 1).top + app.scroller.scrollTop) - app.scroller.getBoundingClientRect().top - 220);
  } else if (which === "dark" || which === "dark-white" || which === "theme-modern") {
    // The dark theme, its page dark too (dark) or kept white with another accent (dark-white); a
    // General document in the Modern theme (theme-modern)
    if (which === "theme-modern") { await app.setTheme({ theme: "light", pageWhite: false, accent: "blue" }); app.setJournal("general"); }
    else await app.setTheme({ theme: "dark", pageWhite: which === "dark-white", accent: which === "dark-white" ? "green" : "blue" });
    const t = (x, m) => schema.text(x, m);
    const em = [schema.marks.em.create()];
    const ins = [schema.marks.insertion.create({ id: 1, author: "Nora", date: new Date().toISOString() })];
    const del = [schema.marks.deletion.create({ id: 2, author: "Nora", date: new Date().toISOString() })];
    const info = await call("selftest_figure", app.docId);
    app.references = [{ id: "smith2020", type: "article-journal", title: "Light shapes the leaves of a shoot", author: [{ family: "Smith", given: "Ann" }], issued: { "date-parts": [[2020]] }, "container-title": "Plant Cell" }];
    const tbl = tableFromRowsForScene();
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade responses mark leaf area in sunflower")),
      N.heading.create({ level: 1 }, t("Results")),
      N.paragraph.create(null, [t("Affected "), t("Helianthus annuus", em), t(" seedlings share "), t("three ", ins), t("two ", del), t("shade responses "),
        N.citation.create({ keys: ["smith2020"] }), t(" ("), N.xref.create({ target: "fig-dark01" }), t("; "), N.xref.create({ target: tbl.attrs.id }), t(").")]),
      N.figure.create({ id: "fig-dark01", asset: info.asset, width: info.width, height: info.height, cropTop: info.crop_top || 0, cropBottom: info.crop_bottom || 0, autocrop: true },
        N.figcaption.create(null, t("Variant allele frequencies in each tree."))),
      tbl]));
    if (which === "theme-modern") app.setDocTheme("modern");
    await new Promise((r) => setTimeout(r, which === "theme-modern" ? 1500 : 400));
    app.scroller.scrollTop = 0;
  } else if (which === "letter") {
    // A cover letter on screen: its letterhead (your details), the journal's questions to answer
    try { app.prefs = await call("prefs_set", { letterhead: { name: "Matthew Davis", position: "PhD Candidate", department: "Department of Plant Biology",
      institution: "University of California, Davis", address: "One Shields Avenue\nDavis, CA 95616", email: "student@example.edu" } }); } catch { /* in memory */ }
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade responses mark leaf area in sunflower seedlots")), N.paragraph.create(null, t("Text."))]));
    const dir = await call("selftest_dir");
    app.path = `${dir}/scene-letter-ms.prose`;
    app.setJournal("new_phytologist");
    await app.save(false);
    app.letterPathForTest = `${dir}/scene-letter-ms - Cover Letter.prose`;
    await app.coverLetter();
    app.letterPathForTest = null;
    await new Promise((r) => setTimeout(r, 1500));
    app.scroller.scrollTop = 0;
  } else if (which === "pdfnotes") {
    // An annotated PDF brought back in: its notes as comments (a drawing's picture in one), a
    // strike-through as the annotator's deletion
    app.setJournal("nature");
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area in sunflower")), N.heading.create({ level: 1 }, t("Results")),
      N.paragraph.create(null, t("Irrigated trees lose apical dominance in the nursery, and their shoots branch again and again.")),
      N.paragraph.create(null, t("Affected trees grow very tall shoots in their first year, then stop.")),
      N.paragraph.create(null, t("Roots spread wide in sandy soil, as in healthy trees."))]));
    const dir = await call("selftest_dir");
    const pdf = `${dir}/scene-notes.pdf`;
    const p = app.exportAs("pdf", pdf);
    for (let i = 0; i < 900; i++) { const pnl = document.querySelector("dialog.export-panel"); if (pnl && (pnl.classList.contains("done") || pnl.classList.contains("failed"))) { pnl.querySelector(".export-ok")?.click(); break; } await wait(50); }
    await p;
    const annotated = await call("selftest_annotate_pdf", pdf, `${dir}/scene-notes-annotated.pdf`);
    const importing = app.importAnnotatedPdf(annotated);
    let dlg = null;
    for (let i = 0; i < 600 && !dlg; i++) { await wait(100); dlg = [...document.querySelectorAll("dialog[open]")].find((d) => /Annotated PDF/.test(d.textContent)); }
    await wait(400);
  } else if (which === "refaudit-count" || which === "refaudit-check" || which === "refaudit-gate") {
    // The citation audit (refaudit.js): the References pane's count and marks after the details pass;
    // Check References' details; the export check's list
    app.refAudit.quiet = false;
    await refauditDocument(app);
    const waitFor = async (f, n = 400) => { let x = null; for (let i = 0; i < n && !(x = f()); i++) await new Promise((r) => setTimeout(r, 25)); return x; };
    const checking = app.checkReferences(true);
    await waitFor(() => document.querySelector("dialog[open] .ra-summary"));
    if (which === "refaudit-check") return;
    document.querySelector("dialog[open] .dialog-buttons button.primary")?.click();
    await checking;
    await app.refAudit.refresh();
    if (which === "refaudit-gate") {
      const dir = await call("selftest_dir");
      app.exportAs("pdf", `${dir}/scene-gate.pdf`);
      await waitFor(() => document.querySelector("dialog[open] .ra-gate"));
    }
  } else if (which === "refcheck") {
    // Check References' results (sample ones: the services are stand-ins in the tests), over a
    // document whose species went into italics as typed
    const t = (x, m) => schema.text(x, m);
    const em = [schema.marks.em.create()];
    app.references = [
      { id: "lee2019", type: "article-journal", title: "Shoot branching in grafted trees", DOI: "10.1/bad", author: [{ family: "Lee" }], issued: { "date-parts": [[2019]] } },
      { id: "kim2023", type: "article", title: "Shade responses in <i>Helianthus</i> seedlings", DOI: "10.1101/2023.01.01.000001", author: [{ family: "Kim" }], issued: { "date-parts": [[2023]] } },
      { id: "smith2020", type: "article-journal", title: "Leaves of sunflower trees in summer", author: [{ family: "Smith" }], issued: { "date-parts": [[2020]] } },
      { id: "ross2021a", type: "article-journal", title: "Seedling vigour", DOI: "10.7/same", author: [{ family: "Ross" }], issued: { "date-parts": [[2021]] } },
      { id: "ross2021b", type: "article-journal", title: "Seedling vigour", DOI: "10.7/SAME", author: [{ family: "Ross" }], issued: { "date-parts": [[2021]] } }];
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area in sunflower")), N.heading.create({ level: 1 }, t("Introduction")),
      N.paragraph.create(null, [t("Leaf area in "), t("Helianthus annuus", em), t(" seedlots has been tied to "), t("Botrytis cinerea", em), t(" "),
        N.citation.create({ keys: ["lee2019", "kim2023"] }), t(", as in other trees "), N.citation.create({ keys: ["smith2020", "ross2021a", "ross2021b"] }), t(".")])]));
    app.refHealth = { checked: 5, retractions: "fresh", issues: [
      { kind: "retracted", key: "lee2019", date: "2021-03-02", notice: "10.9/notice1" },
      { kind: "published", key: "kim2023", doi: "10.1038/s41586-024-00001-1", journal: "Nature", date: "2024-05-01" },
      { kind: "doi", key: "smith2020", doi: "10.5/leaves", title: "Leaves of sunflower trees in summer" },
      { kind: "duplicate", keys: ["ross2021a", "ross2021b"], why: "the same DOI" }] };
    const body = document.createElement("div");
    body.className = "refcheck";
    body.innerHTML = `<p class="refcheck-progress dialog-note"></p><div class="refcheck-list"></div>`;
    openDialog({ title: "Check References", body, width: 620, buttons: [{ label: "Done", value: true, primary: true }], onOpen: () => app.renderRefHealth(body) });
  } else if (which === "thesis-chapter") {
    // A dissertation with a chapter from a paper: the band, the note, the abstract, the paper's
    // sections a level down, its figure numbered by chapter
    const t = (x) => schema.text(x);
    const info = await call("selftest_figure", app.docId);
    app.references = [{ id: "smith2020", type: "article-journal", title: "Light shapes the leaves of a shoot", author: [{ family: "Smith", given: "Ann" }], issued: { "date-parts": [[2020]] }, "container-title": "Plant Cell" }];
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade responses mark leaf area in sunflower seedlots")),
      N.abstract.create(null, N.paragraph.create(null, t("Irrigated trees lose apical dominance in the nursery. We grew shaded and sunlit SFL-1 seedlings and measured the shade responses of every plant."))),
      N.heading.create({ level: 1 }, t("Results")),
      N.paragraph.create(null, [t("Affected trees share the same shade responses "), N.citation.create({ keys: ["smith2020"] }), t(" ("), N.xref.create({ target: "fig-shotch" }), t(").")]),
      N.figure.create({ id: "fig-shotch", asset: info.asset, width: info.width, height: info.height, cropTop: info.crop_top || 0, cropBottom: info.crop_bottom || 0, autocrop: true }, N.figcaption.create(null, t("Variant allele frequencies in each tree."))),
      N.heading.create({ level: 1 }, t("Acknowledgements")), N.paragraph.create(null, t("We thank the nursery growers."))]));
    const dir = await call("selftest_dir");
    app.path = `${dir}/scene-paper.prose`;
    await app.save(false);
    const paperPath = app.path;
    app.dirty = false;
    app.prefs.last_journal = "ucdavis_dissertation";
    await app.newDocument(true);
    let at = null;
    v.state.doc.forEach((n, pos) => { if (at === null && n.type === N.heading && n.textContent === "Introduction") at = pos; });
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(at + 1))));
    await app.insertPaperChapter(paperPath, { parts: { note: true, abstract: true, appendix: true, statements: true },
      note: "This chapter was published as: Lee A, Orton B. Shade responses mark leaf area in sunflower seedlots. Plant Cell (2026). It is reproduced here with the permission of its co-authors." });
    await new Promise((r) => setTimeout(r, 400));
    const ch = v.dom.querySelector(".paper-chapter");
    if (ch) app.scroller.scrollTop = Math.max(0, ch.getBoundingClientRect().top + app.scroller.scrollTop - app.scroller.getBoundingClientRect().top - 40);
  } else if (which === "export-choices" || which === "view-tab" || which === "view-tab-full") {
    await togetherScene(app, which);
  } else if (which === "column-mark" || which === "one-version" || which === "one-version-all") {
    await layoutScene(app, which);
  } else if (which === "figure-position" || which === "figure-position-page" || which === "figure-drag") {
    await figurePositionScene(app, which);
  } else if (which === "figure-drag-print" || which.startsWith("figure-here")) {
    await figureDragScene(app, which);
  } else if (which === "linked-table") {
    // A table linked to the file R writes, a number from its values file, a note on one cell; R
    // wrote both again with Track Changes on: its changes tracked as R's; the Table tab showing
    const t = (x) => schema.text(x);
    const rows = (h) => [["Tree", "Height (m)", "Shoots"], ["SFL-1", h, "31"], ["SFL2", "3.8", "12"], ["Ostara", "3.1", "9"]];
    const files = await call("selftest_linked_files", rows("4.2"), { n_trees: "48" });
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area in sunflower")), N.heading.create({ level: 1 }, t("Results")),
      N.paragraph.create(null, t("We measured  trees in three orchards (Table 1).")), N.paragraph.create()]));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    await app.linkTable(files.table);
    const vals = await call("read_linked_values", files.values, null);
    app.valueStamps[files.values] = vals.stamp;
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("We measured")) at = pos + "We measured ".length; return at === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
    cmd.insertInline(N.value.create({ source: files.values, name: "n_trees", text: vals.values.n_trees }))(v.state, v.dispatch);
    // (its caption, and a note on SFL-1's height)
    let cap = null, cell = null;
    v.state.doc.descendants((n, pos) => { if (n.type === N.table_caption) cap = pos; if (cell === null && n.isText && n.text === "4.2") cell = pos; return true; });
    const capNode = v.state.doc.nodeAt(cap);
    v.dispatch(v.state.tr.insertText("Height and shoots of each tree.", cap + 1, cap + 1 + capNode.content.size));
    cell = null;
    v.state.doc.descendants((n, pos) => { if (cell === null && n.isText && n.text === "4.2") cell = pos; return cell === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, cell + 3)));
    app.run("tableNote");
    v.dispatch(v.state.tr.insertText("Mean of three years."));
    app.run("trackToggle");
    await call("selftest_linked_files", rows("4.4"), { n_trees: "52" });
    await app.checkLinkedData(true);
    cell = null;
    v.state.doc.descendants((n, pos) => { if (cell === null && n.isText && n.text === "Ostara") cell = pos; return cell === null; });
    app.inputAt = { kind: "click", t: performance.now() };
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, cell + 2)).setMeta("pointer", true).scrollIntoView());
  } else if (which === "refs" || which === "preview" || which === "authoryear") {
    if (which === "preview") await app.newDocument(true);
    app.references = [
      { id: "smith2020", type: "article-journal", title: "Light shapes the leaves of a shoot", author: [{ family: "Smith", given: "Ann" }, { family: "Lee", given: "Bo" }], issued: { "date-parts": [[2020]] }, "container-title": "Plant Cell", volume: "32", page: "100-112" },
      { id: "jones2019", type: "book", title: "Sunflower orchards of California", author: [{ family: "Jones", given: "Cy" }], issued: { "date-parts": [[2019]] }, publisher: "UC Press" }];
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area")), N.heading.create({ level: 1 }, t("Introduction")),
      N.paragraph.create(null, [t("Irrigated trees lose apical dominance "), N.citation.create({ keys: ["smith2020"] }), t(", first seen in California orchards "), N.citation.create({ keys: ["jones2019"] }), t(".")]),
      N.heading.create({ level: 1 }, t("References"))]));
    await app.refreshBibliography(true);
    if (which === "refs") app.run("refsPane");
    else if (which === "authoryear") await app.setCiteView("author-year");
    else await app.printPreview.show();
  } else if (which.startsWith("tab-") || which.startsWith("full-")) {
    // A ribbon tab, compact (tab-…) or full (full-…); its height and how far it runs past the window
    // printed with the picture (window.py)
    app.prefs.ribbonCompact = !which.startsWith("full-");
    app.ribbon.select(which.replace(/^(tab|full)-/, ""));
  } else if (which === "zoom" || which === "zoom-box" || which === "zoom-typing" || which.startsWith("zoom-list")) {
    // The View tab's Zoom group and the status bar's slider at 66% (zoom-box: the Zoom box open too;
    // zoom-typing: 150 typed into the status bar's percentage; zoom-list, zoom-list-dark: its ▾ list open)
    if (which.endsWith("-dark")) await app.setTheme({ theme: "dark", pageWhite: false, accent: "blue" });
    if (document.activeElement === app.el.zoomBox?.field) app.view.focus();   // (a scene before left it typing)
    await app.sampleDocument();
    await app.render();
    app.ribbon.select("view");
    app.zoomTo(0.66);
    if (which === "zoom-box") app.zoomDialog();   // (left open for the picture)
    const zb = app.el.zoomBox;
    if (which === "zoom-typing") { zb.field.focus(); zb.field.value = "150"; }
    if (which.startsWith("zoom-list")) { zb.field.focus(); zb.open(); }
  } else if (which.startsWith("beside-arrow")) {
    // Pages Beside's arrow at the divider's top, level with the pages' − Fit Width + bar: the pages
    // shown or hidden (…-hidden), light or dark (…-dark): beside-arrow, beside-arrow-hidden,
    // beside-arrow-dark, beside-arrow-dark-hidden
    await app.setTheme({ theme: which.includes("-dark") ? "dark" : "light", pageWhite: false, accent: "blue" });
    await app.sampleDocument();
    await app.render();
    await app.setView({ layout: "beside", pagesFraction: 0.45, pagesHidden: which.endsWith("-hidden"), navigation: false });
    await new Promise((r) => setTimeout(r, 400));
  } else if (which.startsWith("xref-jump")) {
    // A figure reference clicked (17 Nov 2026: it should go to the panel in the text and
    // in the typeset pages, its part of the legend lit up): xref-jump (Pages Beside, the default
    // view, at 119% with comments shown, as he has it), xref-jump-print (Print Layout with Typeset
    // Pages shown), xref-jump-dark. The marks kept for the picture
    await app.setTheme({ theme: which.includes("-dark") ? "dark" : "light", pageWhite: false, accent: "blue" });
    app.prefs.last_journal = "nature";
    await app.newDocument(true);
    await app.setView(which.includes("-print") ? { layout: "print", pages: true, comments: true, navigation: false }
      : { layout: "beside", pagesHidden: false, pagesFraction: 0.42, comments: true, markup: "all", navigation: false });
    app.zoomTo(which.includes("-print") ? 1 : 1.19);
    await xrefJumpDoc(app);
    await wait(600);
    app.scroller.scrollTop = 0;
    app.preview.el.scrollTop = 0;
    let at = null;
    v.state.doc.descendants((n, p) => { if (at === null && n.type === N.xref) at = p; return at === null; });
    app.goToXref(at, { ms: 30000 });
    const still = document.createElement("style");
    still.textContent = ".panel-flash, .page-mark, .panel-spot { animation: none !important; }";
    document.head.append(still);
    await app.followedOnPages;
    await wait(900);
  } else if (which.startsWith("comment-zoom")) {
    // Comments at the page's zoom, just right of the page (17 Nov 2026: zoomed out they
    // stayed large, over the text): comment-zoom-50, comment-zoom-200, light or dark (…-dark-…),
    // Print Layout or Pages Beside with the pages hidden (…-beside-…); the cursor in one comment's words
    const dark = which.includes("-dark"), beside = which.includes("-beside"), pct = Number(/(\d+)$/.exec(which)[1]);
    await app.setTheme({ theme: dark ? "dark" : "light", pageWhite: false, accent: "blue" });
    await app.setView(beside ? { layout: "beside", pagesHidden: true, comments: true, markup: "all", navigation: false } : { layout: "print", comments: true, markup: "all", navigation: false });
    const still = document.createElement("style");
    still.textContent = ".comment-card { transition: none !important; }";
    document.head.append(still);
    const t = (x) => schema.text(x);
    const para = "Irrigated trees lose apical dominance early in the season, and their shoots branch at almost every node of the older wood. ";
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade responses mark leaf area in sunflower")),
      N.heading.create({ level: 1 }, t("Introduction")),
      ...["Leaves", "Roots", "Shoots", "Flowers", "Seeds", "Seedlings", "Clones", "Fields", "Samples", "Variants"].map((w) => N.paragraph.create(null, t(`${w} were followed in each tree. ${para}${para}`)))]));
    const at = (w) => { let p = null; v.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(w)) p = pos + n.text.indexOf(w); return p === null; }); return p; };
    const notes = [["Leaves", "Which leaves: the first flush or all of them?", "Both flushes, I think."], ["Shoots", "Irrigated trees branch more.", null], ["Seeds", "Is this from the 2024 harvest?", null], ["Clones", "Say which clones.", "SFL-1 and SFL2."]];
    for (const [w, say, reply] of notes) {
      const id = `zoomshot${w}`;
      app.comments.merge({ [id]: { thread: [{ author: "Nora", date: new Date().toISOString(), text: say }, ...(reply ? [{ author: "Self-test", date: new Date().toISOString(), text: reply }] : [])], resolved: false } });
      v.dispatch(v.state.tr.addMark(at(w), at(w) + w.length, schema.marks.comment.create({ id })));
    }
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("Shoots") + 2)));
    app.zoomTo(pct / 100);
    await new Promise((r) => setTimeout(r, 500));
    app.comments.render();
    app.comments.place();
    const sc = app.scroller, box = sc.getBoundingClientRect();
    sc.scrollTop += v.coordsAtPos(at(pct > 100 ? "Shoots" : "Leaves")).top - box.top - (pct > 100 ? 160 : 40);
    sc.scrollLeft = sc.scrollWidth;   // (the comments in view, when the page is wider than the window)
    await new Promise((r) => setTimeout(r, 300));
  } else if (which.startsWith("comment-narrow")) {
    // Comments in a narrow window (run with PROSE_SNAPSHOT_SIZE=980x700): comment-narrow-print-100,
    // …-beside-50, …-print-hidden-100 (the pages hidden: Typeset Pages off in Print Layout, hidden in
    // Pages Beside), …-out (the cursor in no comment: the cards as they hang; else in "Leaves": its
    // card brought into view by the app itself, no scrolling by hand)
    const beside = which.includes("-beside"), hidden = which.includes("-hidden"), out = which.endsWith("-out");
    const pct = Number(/-(\d+)(-out)?$/.exec(which)[1]);
    await app.setTheme({ theme: "light", pageWhite: false, accent: "blue" });
    await app.setView(beside ? { layout: "beside", pagesHidden: hidden, pagesFraction: 0.45, comments: true, markup: "all", navigation: false }
      : { layout: "print", pages: !hidden, comments: true, markup: "all", navigation: false });
    const still = document.createElement("style");
    still.textContent = ".comment-card { transition: none !important; }";
    document.head.append(still);
    const t = (x) => schema.text(x);
    const para = "Irrigated trees lose apical dominance early in the season, and their shoots branch at almost every node of the older wood. ";
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade responses mark leaf area in sunflower")),
      N.heading.create({ level: 1 }, t("Introduction")),
      ...["Leaves", "Roots", "Shoots", "Flowers", "Seeds", "Seedlings"].map((w) => N.paragraph.create(null, t(`${w} were followed in each tree. ${para}${para}`)))]));
    const at = (w) => { let p = null; v.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(w)) p = pos + n.text.indexOf(w); return p === null; }); return p; };
    for (const [w, say] of [["Leaves", "Which leaves: the first flush or all of them?"], ["Shoots", "Irrigated trees branch more."], ["Seeds", "Is this from the 2024 harvest?"]]) {
      const id = `narrowshot${w}`;
      app.comments.merge({ [id]: { thread: [{ author: "Nora", date: new Date().toISOString(), text: say }], resolved: false } });
      v.dispatch(v.state.tr.addMark(at(w), at(w) + w.length, schema.marks.comment.create({ id })));
    }
    app.zoomTo(pct / 100);
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 2)));
    await new Promise((r) => setTimeout(r, 500));
    app.equalize();
    app.comments.render();
    app.scroller.scrollLeft = 0;
    app.scroller.scrollTop = 0;
    if (!out) {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("Leaves") + 2)));
      app.comments.render();
    }
    await new Promise((r) => setTimeout(r, 300));
  } else if (which === "sample") {
    // Help ▸ Sample Document: the figure in view, the comment's thread beside it
    await app.sampleDocument();
    await app.render();
    document.querySelector(".prose-figure")?.scrollIntoView({ block: "start" });
  } else if (which === "report") {
    app.reportProblem();
    await new Promise((r) => setTimeout(r, 300));
    const box = document.querySelector("dialog[open] .pr-notes");
    if (box) box.value = "Pasting a table from Excel froze the window for a few seconds.";
  } else if (which === "coauthor-emails" || which === "coauthor-emails-dark") {
    // File ▸ Copy Co-author Emails (coauthoremails.js): one author without an email, one address
    // twice, you unticked; -dark in the dark theme
    await app.setTheme({ theme: which.endsWith("-dark") ? "dark" : "light", pageWhite: false, accent: "blue" });
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Leaf area in irrigated birch trees"))]));
    app.prefs.letterhead = { ...(app.prefs.letterhead || {}), name: "Matthew Davis", email: "" };
    app.meta = { authors: [{ given: "Matthew", family: "Davis", email: "mwdavis@example.edu" }, { given: "Ana", family: "López", email: "alopez@example.edu" },
      { given: "Li", family: "Wei" }, { given: "Sam", family: "Lee", email: "slee@example.org" }, { given: "Jo", family: "Kim, Jr.", email: "ALOPEZ@example.edu" },
      { given: "Ann", family: "Smith", email: "asmith@example.ac.uk" }] };
    app.run("coauthorEmails");   // (left open for the picture)
    await new Promise((r) => setTimeout(r, 300));
  } else if (which === "command-search" || which === "command-search-dark" || which === "command-search-recent") {
    // Help ▸ Search Commands… (⇧⌘P: commandsearch.js, labapp's cmdsearch.js): "chan" typed, or
    // (-recent) nothing typed, with three commands used lately on top; -dark in the dark theme
    document.querySelector("dialog.labapp-cmdsearch")?._cmdsearch?.close();   // (the last scene's)
    await app.setTheme({ theme: which.endsWith("-dark") ? "dark" : "light", pageWhite: false, accent: "blue" });
    await app.sampleDocument();
    app.prefs.recentCommands = ["trackToggle", "exportPdf", "wordCount"];
    app.run("commandSearch");
    await new Promise((r) => setTimeout(r, 100));
    const input = document.querySelector("dialog.labapp-cmdsearch input");
    if (input && which !== "command-search-recent") {
      input.value = "chan";
      input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "n" }));
    }
  } else if (which === "menubar") {
    // The menus as Windows and Linux have them: a bar in the window, File open
    await app.sampleDocument();
    app.drawMenuBar();
    await new Promise((r) => setTimeout(r, 100));
    document.querySelector('#menubar .menubar-top[data-i="0"]')?.click();
  } else if (which === "cite-peek" || which === "cite-peek-dark" || which === "cite-peek-ay" || which === "ref-export") {
    // A citation pointed at: its references in full (citepeek.js), as Nature lists them or, -ay, as
    // APA does while writing; -dark in the dark theme; ref-export: References ▸ Export References' choices
    const dark = which.endsWith("-dark");
    await app.setTheme({ theme: dark ? "dark" : "light", pageWhite: false, accent: "blue" });
    await app.setView({ layout: "print", comments: false, navigation: false });
    app.citePeek.hide();   // (the last scene's card)
    if ((which === "cite-peek-ay") !== (app.prefs.citeView === "author-year")) await app.setCiteView(which === "cite-peek-ay" ? "author-year" : "journal");
    const t = (x) => schema.text(x);
    app.references = [
      { id: "ling2024", type: "article-journal", title: "Growth slows in the shoot apical meristem of long-lived trees", author: [{ family: "Ling", given: "Wei" }, { family: "Okafor", given: "Grace" }, { family: "Park", given: "Dana" }],
        "container-title": "The Plant Cell", volume: "36", issue: "4", page: "1120-1135", issued: { "date-parts": [[2024]] }, DOI: "10.5555/plcell.koae001", PMID: "38000001" },
      { id: "darwin1859", type: "book", title: "On the Origin of Species", author: [{ family: "Darwin", given: "Charles" }], issued: { "date-parts": [[1859]] }, publisher: "John Murray", "publisher-place": "London" },
    ];
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade responses mark leaf area in sunflower")),
      N.heading.create({ level: 1 }, t("Introduction")),
      N.paragraph.create(null, [t("Long-lived trees slow their growth from shoot to shoot "), N.citation.create({ keys: ["ling2024", "darwin1859", "nowhere1999"] }),
        t(", and irrigated trees branch at almost every node of the older wood.")])]));
    await app.refreshBibliography(true);
    if (which === "cite-peek-ay") await app.refreshCitationTexts(true);
    await new Promise((r) => setTimeout(r, 600));
    app.scroller.scrollTop = 0;
    if (which === "ref-export") {
      app.exportReferenceFile();
      await new Promise((r) => setTimeout(r, 300));
    } else {
      const el = document.querySelector(".ProseMirror .citation");
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, clientX: r.left + 1, clientY: r.top + 1 }));
      await new Promise((r2) => setTimeout(r2, 600));
    }
  } else if (which === "cite-forms-menu" || which === "cite-forms-box" || which === "cite-forms-numbered") {
    // Citation forms (citeforms.js): the right-click menu's forms; the Edit Citation box's forms and
    // text before and after; -numbered: Nature's numbers with the names in the sentence
    app.contextMenu.close();   // (the last scene's menu)
    await app.setTheme({ theme: "light", pageWhite: false, accent: "blue" });
    await app.setView({ layout: "print", comments: false, navigation: false });
    if (app.prefs.citeView === "author-year") await app.setCiteView("journal");
    app.setJournal(which === "cite-forms-numbered" ? "nature" : "genetics");
    const t = (x) => schema.text(x);
    app.references = [
      { id: "ling2024", type: "article-journal", title: "Growth slows in the shoot apical meristem of long-lived trees", author: [{ family: "Ling", given: "Wei" }, { family: "Okafor", given: "Grace" }, { family: "Park", given: "Dana" }],
        "container-title": "The Plant Cell", issued: { "date-parts": [[2024]] } },
      { id: "darwin1859", type: "book", title: "On the Origin of Species", author: [{ family: "Darwin", given: "Charles" }], issued: { "date-parts": [[1859]] }, publisher: "John Murray" },
      { id: "ross2021", type: "article-journal", title: "Shade and branching", author: [{ family: "Ross", given: "A." }, { family: "Kim", given: "B." }], issued: { "date-parts": [[2021]] }, "container-title": "New Phytologist" },
    ];
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade responses mark leaf area in sunflower")),
      N.heading.create({ level: 1 }, t("Introduction")),
      N.paragraph.create(null, [N.citation.create({ keys: ["ling2024"], form: "intext" }), t(" found that long-lived trees slow their growth from shoot to shoot "),
        N.citation.create({ keys: ["darwin1859", "ross2021"], prefix: "see", suffix: "ch. 4" }), t(". "), N.citation.create({ keys: ["ross2021"], form: "author" }),
        t(" saw the same in irrigated trees "), N.citation.create({ keys: ["ross2021"], form: "year" }), t(".")])]));
    await app.refreshBibliography(true);
    await app.refreshCitationTexts(true);
    await new Promise((r) => setTimeout(r, 600));
    app.scroller.scrollTop = 0;
    let pos = null;
    v.state.doc.descendants((n, p) => { if (n.type === N.citation && pos === null) pos = p; return pos === null; });
    if (which === "cite-forms-menu") {
      const el = v.nodeDOM(pos), r = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: (r.top + r.bottom) / 2, button: 2 }));
      await new Promise((r2) => setTimeout(r2, 300));
    } else if (which === "cite-forms-box") {
      let second = null;
      v.state.doc.descendants((n, p) => { if (n.type === N.citation && p > pos && second === null) second = p; return second === null; });
      app.editCitation(second, { focus: "prefix" });
      await new Promise((r2) => setTimeout(r2, 900));
    }
  } else if (which === "text-colours" || which === "text-colours-dark") {
    await colourScene(app, which.endsWith("-dark"));
  } else if (which === "highlights" || which === "highlights-dark" || which === "highlights-view") {
    // Comments (yellow) and Find's matches (green, outlined), one match inside a comment: markcolours.js
    await app.setTheme({ theme: which.endsWith("-dark") ? "dark" : "light", pageWhite: false, accent: "blue", commentColour: null, findColour: null });
    await app.setView({ layout: "print", comments: true, markup: "all", navigation: false });
    const still = document.createElement("style");
    still.textContent = ".comment-card { transition: none !important; }";
    document.head.append(still);
    const t = (x, marks) => schema.text(x, marks);
    app.comments.merge({ hl1: { thread: [{ author: "Nora", date: new Date().toISOString(), text: "Which shoots: this year's or all of them?" }], resolved: false } });
    app.comments.merge({ hl2: { thread: [{ author: "Nora", date: new Date().toISOString(), text: "Say how the shoots were counted." }], resolved: false } });
    const c = (id) => [schema.marks.comment.create({ id })];
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade responses mark leaf area in sunflower")),
      N.heading.create({ level: 1 }, t("Results")),
      N.paragraph.create(null, [t("Irrigated trees grow many more shoots than their neighbours. "), t("Their shoots branch at almost every node", c("hl1")),
        t(" of the older wood, and the shoots that grow from those branches are short. "), t("We counted the shoots on each tree", c("hl2")), t(" in spring.")])]));
    app.comments.render();
    app.openFind(false);
    document.querySelector("#find-bar .find-q").value = "shoots";
    app.runSearch();
    await new Promise((r) => setTimeout(r, 500));
    app.scroller.scrollTop = 0;
    // (-view: the View tab, its Highlights beside Appearance)
    if (which === "highlights-view") { document.querySelector('.ribbon-tab[data-tab="view"]')?.click(); await new Promise((r) => setTimeout(r, 200)); }
  } else if (which === "leaveout" || which === "leaveout-dark" || which === "leaveout-menu" || which === "leaveout-beside") {
    // Format ▸ Leave Out (leaveout.js): a paragraph, words in one, a numbered list's item and a
    // figure left out, light grey with a % in the margin; -menu: the right-click menu's Put Back In
    await app.setTheme({ theme: which === "leaveout-dark" ? "dark" : "light", pageWhite: false, accent: "blue" });
    await app.setView({ layout: which === "leaveout-beside" ? "beside" : "print", pagesHidden: false, comments: false, navigation: false });
    const t = (x, marks) => schema.text(x, marks), LO = [schema.marks.leftout.create()];
    const info = await call("selftest_figure", app.docId);
    const fig = N.figure.create({ id: "fig-lo", asset: info.asset, width: info.width, height: info.height, cropTop: info.crop_top || 0, cropBottom: info.crop_bottom || 0, autocrop: true },
      N.figcaption.create(null, t("Variant allele frequencies in each tree.")));
    const item = (x, marks) => N.list_item.create(null, N.paragraph.create(null, t(x, marks)));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade responses in sunflower")),
      N.heading.create({ level: 1 }, t("Results")),
      N.paragraph.create(null, [t("Irrigated trees grow many more shoots than their neighbours"), t(", perhaps twice as many,", LO), t(" and the shoots branch at almost every node of the older wood.")]),
      N.paragraph.create(null, t("An older draft of this paragraph, kept for now: the shoots were counted twice, in spring and in autumn, and the counts agreed.", LO)),
      N.ordered_list.create(null, [item("Shoots counted in spring."), item("Shoots counted again in autumn.", LO), item("Leaves weighed fresh.")]),
      fig.mark(LO),
      N.paragraph.create(null, t("Roots spread wide in sandy soil, as in healthy trees."))]));
    app.ribbon.select("home");
    await new Promise((r) => setTimeout(r, 700));
    app.scroller.scrollTop = 0;
    if (which === "leaveout-menu") {
      const span = v.dom.querySelectorAll(".leftout")[1];
      const r = span.getBoundingClientRect();
      span.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 60, clientY: r.top + 6 }));
      await new Promise((r) => setTimeout(r, 300));
    }
  } else if (which.startsWith("versions")) {
    // Versions (versions.js): Paper in New Phytologist, Thesis in UC Davis's dissertation; words, a
    // paragraph and a figure only in the thesis, a sentence only in the paper. versions: all shown;
    // -paper: the paper shown; -thesis-beside: the thesis, its pages beside; -status: the status bar's menu
    await app.setTheme({ theme: which === "versions-dark" ? "dark" : "light", pageWhite: false, accent: "blue" });
    await app.setView({ layout: which.endsWith("beside") ? "beside" : "print", pagesHidden: false, comments: false, navigation: false });
    app.setJournal("new_phytologist");
    const t = (x, marks) => schema.text(x, marks), only = (n) => [schema.marks.version.create({ names: [n] })];
    const info = await call("selftest_figure", app.docId);
    const fig = N.figure.create({ id: "fig-v", asset: info.asset, width: info.width, height: info.height, cropTop: info.crop_top || 0, cropBottom: info.crop_bottom || 0, autocrop: true },
      N.figcaption.create(null, t("Shoots on each tree, counted in spring and in autumn.")));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade responses in sunflower")),
      N.heading.create({ level: 1 }, t("Results")),
      N.paragraph.create(null, [t("Irrigated trees grow many more shoots than their neighbours"), t(", as the first chapter showed,", only("Thesis")), t(" and the shoots branch at almost every node of the older wood.")]),
      N.paragraph.create(null, t("The longer story: the shoots were counted twice, in spring and in autumn, and the two counts agreed within a few per cent on every tree.", only("Thesis"))),
      N.paragraph.create(null, t("In short, the trees branch more in shade.", only("Paper"))),
      fig.mark(only("Thesis")),
      N.paragraph.create(null, t("Roots spread wide in sandy soil, as in healthy trees."))]));
    app.settings.versions = { list: [{ name: "Paper", journal: "new_phytologist" }, { name: "Thesis", journal: "ucdavis_dissertation" }], shown: null, all: "new_phytologist" };
    versionsUI.loadVersions(app);
    if (which === "versions-paper" || which === "versions-status") versionsUI.showVersion(app, "Paper", { quiet: true });
    if (which === "versions-thesis-beside") versionsUI.showVersion(app, "Thesis", { quiet: true });
    app.ribbon.select("home");
    await new Promise((r) => setTimeout(r, 900));
    app.scroller.scrollTop = 0;
    if (which === "versions-status") { document.querySelector(".status-version")?.click(); await new Promise((r) => setTimeout(r, 300)); }
  } else if (which === "comment-box" || which === "comment-box-wrap") {
    // A comment's reply box being typed in: two typos (does the Mac underline them there?) and the
    // grey rest of a word (boxcomplete.js); -wrap: the grey runs past the box's edge onto the next line
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Comment box")),
      N.paragraph.create(null, schema.text("Chromoanagenesis shapes these genomes; chromoanagenesis is rare."))]));
    document.body.classList.add("show-comments");
    app.prefs.completion = true;
    app.completion.ensure();
    app.completion.docNow();
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 1 + "Comment box".length + 2, 1 + "Comment box".length + 18)));
    app.run("newComment");
    await new Promise((r) => setTimeout(r, 100));
    const box = document.querySelector(".comment-card.active textarea");
    box.focus();
    const text = which === "comment-box" ? "Teh samples were recieve. We saw chr" : "We see it in the samples of all of these chr";
    for (const ch of text) { document.execCommand("insertText", false, ch); await new Promise((r) => setTimeout(r, 5)); }
    await new Promise((r) => setTimeout(r, 300));
  } else if (which === "comment-cards") {
    // Comment cards as in Google Docs: the active one with its reply box and buttons (prose's spelling
    // underlines in it: "teh", not "chromothripsis" or "Betula"), the others the thread alone, one
    // with a reply not posted yet
    if (IS_MAC) app.grammar.sciChanged(await call("selftest_scidict"));   // (the dictionary that knows "chromothripsis")
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Comment cards")),
      N.paragraph.create(null, schema.text("Leaves grow early in spring, before the flowers open on the older wood.")),
      N.paragraph.create(null, schema.text("Roots spread out in the summer heat. Shoots branch at every node."))]));
    document.body.classList.add("show-comments");
    // (no slide: a hidden window doesn't run it, and would draw the cards where they were)
    const still = document.createElement("style");
    still.textContent = ".comment-card { transition: none !important; }";
    document.head.append(still);
    const at = (w) => { let p = null; v.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(w)) p = pos + n.text.indexOf(w); return p === null; }); return p; };
    const ids = [];
    for (const [w, say] of [["Leaves", "Which leaves: the first flush or all of them?"], ["Roots", "Is this from the 2024 data?"], ["Shoots", "Irrigated trees branch more."]]) {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(w), at(w) + w.length)));
      app.comments.add();
      ids.push(app.comments.active);
      app.comments.post(app.comments.active, say);
    }
    const wait0 = (ms) => new Promise((r) => setTimeout(r, ms));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("Shoots") + 2)));
    await wait0(80);
    const draft = document.querySelector(`.comment-card[data-id="${ids[2]}"] textarea`);
    draft.focus();
    document.execCommand("insertText", false, "Half a thought");
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("Roots") + 2)));
    await wait0(80);
    const box = document.querySelector(".comment-card.active textarea");
    box.focus();
    for (const ch of "We saw teh chromothripsis in Betula.") { document.execCommand("insertText", false, ch); await wait0(5); }
    await wait0(1500);
  } else if (which === "comments-outdated" || which === "comments-outdated-full" || which === "comments-outdated-ask") {
    // Review ▸ Delete Outdated and Compare's ▾ (compact and full ribbon): a comment whose text was
    // deleted with its card opened by a click on its message, one resolved, one neither; -ask: the question
    app.contextMenu.close();
    app.setJournal("nature");
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade and growth in sunflower")),
      N.paragraph.create(null, t("Seedlings wilt by noon in the glasshouse, so the trays were watered twice a day.")),
      N.paragraph.create(null, t("Roots spread out in the summer heat. Shoots branch at every node."))]));
    await app.setView({ comments: true });
    app.prefs = { ...app.prefs, ribbonCompact: which !== "comments-outdated-full" };   // (after setView: it reads the settings again)
    const still = document.createElement("style");
    still.textContent = ".comment-card { transition: none !important; }";
    document.head.append(still);
    const at = (w) => { let p = null; v.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(w)) p = pos + n.text.indexOf(w); return p === null; }); return p; };
    const ids = [];
    for (const [w, say] of [["by noon", "Which noon: solar or clock?"], ["Roots", "Is this from the 2024 data?"], ["Shoots", "Count the branches."]]) {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(w), at(w) + w.length)));
      app.comments.add();
      ids.push(app.comments.active);
      app.comments.post(app.comments.active, say);
    }
    app.comments.resolve(ids[2]);
    v.dispatch(v.state.tr.delete(at("by noon"), at("by noon") + 8));
    await new Promise((r) => setTimeout(r, 80));
    document.querySelector(`.comment-card[data-id="${ids[0]}"] .comment-text`).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    app.ribbon.select("review");
    await new Promise((r) => setTimeout(r, 200));
    if (which === "comments-outdated-ask") app.run("commentsOutdated");
    else document.querySelector('[data-id="compareButton"]').parentElement.querySelector(".ribbon-split-arrow").click();
    await new Promise((r) => setTimeout(r, 200));
  } else if (which === "todos" || which === "todos-package") {
    // To-dos: comments ticked as To-do on their cards, the To-do List beside the page (one done, shown);
    // todos-package: the Submission Package saying how many are still open, with Show them
    app.setJournal("nature");
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade and growth in sunflower")), N.heading.create({ level: 1 }, t("Results")),
      N.paragraph.create(null, t("Seedlings wilt by noon in the glasshouse, so the trays were watered twice a day.")),
      N.paragraph.create(null, t("Roots spread out in the summer heat. Shoots branch at every node, and the older wood flowers first."))]));
    await app.setView({ comments: true });
    const still = document.createElement("style");
    still.textContent = ".comment-card { transition: none !important; }";
    document.head.append(still);
    const at = (w) => { let p = null; v.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(w)) p = pos + n.text.indexOf(w); return p === null; }); return p; };
    for (const [w, say, kind] of [["Seedlings", "Check the watering times in the glasshouse log.", "todo"], ["Roots", "Is this from the 2024 data?", ""],
      ["Shoots", "Count the branches on the second tree.", "todo"], ["older wood", "Add the flowering dates to Table 1.", "done"]]) {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(w), at(w) + w.length)));
      app.comments.add();
      const id = app.comments.active;
      app.comments.post(id, say);
      if (kind) app.comments.setTodo(id, true);
      if (kind === "done") app.comments.resolve(id, true);
    }
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("Seedlings") + 2)));
    app.todoPane.showDone = true;
    app.todoPane.open();
    app.equalize();   // (as the next frame would: a hidden window doesn't draw one)
    app.comments.render();
    if (which === "todos-package") {
      app.submissionPackage();   // (not waited for: the picture is of the dialog)
      for (let i = 0; i < 80 && !document.querySelector("dialog[open] .pk-todos"); i++) await new Promise((r) => setTimeout(r, 50));
    }
    await new Promise((r) => setTimeout(r, 600));
  } else if (which === "index-entry" || which === "index") {
    // The index: Insert ▸ Index Entry on a word already in it (index-entry), and the index itself at the
    // end, by letter, each term with its pages and sub-entries (index)
    app.setJournal("general");
    if (app.todoPane.visible) app.todoPane.close();
    const t = (x) => schema.text(x), p = (x) => N.paragraph.create(null, t(x));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Shade avoidance in sunflower")), N.heading.create({ level: 1 }, t("Introduction")),
      p("Auxin moves down the stem toward the roots, where it slows their growth."), p("Shoots in shade grow taller: auxin and gibberellin both rise, and the leaves turn up."),
      N.page_break.create(), N.heading.create({ level: 1 }, t("Results")), p("Roots bend toward the auxin. Wax covers the leaves of the shaded trees."), p("Gibberellin levels doubled within a day.")]));
    // (the entries, as Index Entry marks them: every use of a word, or one)
    const uses = (w) => { const out = []; const re = new RegExp(`\\b${w}\\b`, "gi"); v.state.doc.descendants((n, pos) => { if (n.isText) for (const m of n.text.matchAll(re)) out.push(pos + m.index); return true; }); return out.map((f) => [f, f + w.length]); };
    const tr = v.state.tr;
    for (const [w, term, sub, every] of [["auxin", "auxin", "", true], ["gibberellin", "gibberellin", "", true], ["roots", "roots", "", true], ["Wax", "plant surfaces", "wax", false],
      ["leaves", "plant surfaces", "leaves", true], ["shade", "shade avoidance", "", false]]) {
      for (const [from, to] of every ? uses(w) : uses(w).slice(0, 1)) tr.addMark(from, to, schema.marks.indexentry.create({ term, sub }));
    }
    app.rawDispatch(tr);
    if (which === "index") {
      v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
      app.run("insertIndex");
      await new Promise((r) => setTimeout(r, 1500));
      document.querySelector(".prose-toc")?.scrollIntoView({ block: "center" });
    } else {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, uses("auxin")[1][0] + 2)).scrollIntoView());
      app.run("insertIndexEntry");   // (not waited for: the picture is of the dialog)
      for (let i = 0; i < 80 && !document.querySelector("dialog[open] .index-entry-dialog"); i++) await new Promise((r) => setTimeout(r, 50));
    }
    await new Promise((r) => setTimeout(r, 400));
  } else if (which === "comment-edit" || which === "comment-edit-box") {
    // Your own comments edited: the active card with Edit under your messages (Delete on your reply),
    // none beside Nora's, one marked "edited"; a closed card with an edit not saved yet;
    // -box: the edit box open, with Save and Cancel
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Comment edits")),
      N.paragraph.create(null, schema.text("Leaves grow early in spring, before the flowers open on the older wood.")),
      N.paragraph.create(null, schema.text("Roots spread out in the summer heat. Shoots branch at every node."))]));
    document.body.classList.add("show-comments");
    const still = document.createElement("style");
    still.textContent = ".comment-card { transition: none !important; }";
    document.head.append(still);
    const at = (w) => { let p = null; v.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(w)) p = pos + n.text.indexOf(w); return p === null; }); return p; };
    const wait0 = (ms) => new Promise((r) => setTimeout(r, ms));
    const ids = [];
    for (const [w, say] of [["Leaves", "Which leaves: the first flush?"], ["Roots", "Is this from the 2024 data?"]]) {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(w), at(w) + w.length)));
      app.comments.add();
      ids.push(app.comments.active);
      app.comments.post(app.comments.active, say);
    }
    app.comments.change({ do: "say", id: ids[0], msg: { id: "m-nora", author: "Nora", date: new Date().toISOString(), text: "Both flushes, I think." } });
    app.comments.post(ids[0], "Thanks: I'll say so.");
    const m0 = app.comments.threads[ids[0]].thread[0];
    app.comments.startEdit(ids[0], m0.id);
    app.comments.saveEdit(ids[0], "Which leaves: the first flush or all of them?");
    // (the second: an edit not saved, then the first made active)
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("Roots") + 2)));
    await wait0(80);
    app.comments.startEdit(ids[1], app.comments.threads[ids[1]].thread[0].id);
    await wait0(40);
    const eb = document.querySelector(`.comment-card[data-id="${ids[1]}"] .comment-edit-box`);
    eb.focus();
    document.execCommand("insertText", false, " Or 2025?");
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("Leaves") + 2)));
    await wait0(80);
    if (which === "comment-edit-box") {
      app.comments.startEdit(ids[0], m0.id);
      await wait0(400);
    }
    await wait0(600);
  } else if (which === "typed-authors") {
    // The authors typed under the title, greyed where the journal prints Document Info's (typedauthors.js)
    app.setJournal("nature");
    app.meta.authors = [{ given: "Ana", family: "Lopez", affiliation: "1", corresponding: true }, { given: "Li", family: "Wei", affiliation: "1,2" }];
    const t = (x) => schema.text(x), sup = (x) => schema.text(x, [schema.marks.superscript.create()]);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area in sunflower")),
      N.paragraph.create(null, [t("Ana Lopez"), sup("1"), t(", Li Wei"), sup("1,2")]),
      N.paragraph.create(null, [sup("1"), t("Department of Plant Sciences, Sample University")]),
      N.paragraph.create(null, [sup("2"), t("Institute of Examples, Example College")]),
      N.heading.create({ level: 1 }, t("Introduction")),
      N.paragraph.create(null, t("Irrigated trees lose apical dominance, and their shoots branch at every node."))]));
    await app.render();
  } else if (which === "find" || which === "find-replace") {
    // The Find bar: Find & Replace ▾ (find), or the Replace fields shown with Keep capitals (find-replace)
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Find")),
      N.paragraph.create(null, t("Gene one. gene two. GENE three."))]));
    app.openFind(which === "find-replace");
    app.showReplaceRow(which === "find-replace");
    const bar = document.getElementById("find-bar");
    bar.querySelector(".find-options").hidden = true;
    bar.querySelector(".find-more").classList.remove("on");
    bar.querySelector(".find-mode").value = "plain";
    bar.querySelector(".find-q").value = "gene";
    if (which === "find-replace") bar.querySelector(".find-r").value = "locus";
    app.runSearch();
  } else if (which === "latex-open" || which === "latex-open-dark") {
    // A LaTeX project folder opened (latexio.js): the document, and what prose couldn't take in
    await app.setTheme({ theme: which === "latex-open-dark" ? "dark" : "light", pageWhite: false, accent: "blue" });
    const files = await call("selftest_latex_project");
    app.dirty = false;
    app.dropFiles([files.folder]);
    for (let i = 0; i < 300 && !document.querySelector("dialog[open] .latex-left"); i++) await new Promise((r) => setTimeout(r, 50));
  }
}

export async function runSelfTest(app) {
  app.singleWindow = true;   // (everything opens in this window; the windows are checked from Python)
  // (the export check and the arrival notes stay out of the way of the checks that aren't about them:
  // the "citation audit" checks turn them on: refaudit.js)
  if (app.refAudit) app.refAudit.quiet = true;
  const results = [];
  slowAnswers(new URLSearchParams(location.search).get("slow"));   // (PROSE_SELFTEST_SLOW: as on a slow machine)
  // (PROSE_SELFTEST_ONLY=<words>: only the checks with those words in their names, for a quick run;
  // several, apart with "|"; "=<name>", that check's whole name: one check alone, tools/selftest_alone.py)
  const only = (new URLSearchParams(location.search).get("only") || "").split("|").filter(Boolean);
  const wanted = (name) => only.some((w) => (w.startsWith("=") ? name === w.slice(1) : name.toLowerCase().includes(w.toLowerCase())));
  // A check that builds on earlier ones names them (after: their names, STEP's): run alone, it runs
  // them first, quietly, as the whole run would have; in the whole run they've run already. The
  // checks are kept as they come (seen), so a later check can run an earlier one; one naming a check
  // there isn't (a step renamed) fails the run. (27 Nov 2026: 31 checks passed only after others)
  const seen = new Map(), ran = new Set(), unknown = [];
  // Parts of a check that can't be tried on this machine, each said with why (never left out
  // silently): listed in the result as "skipped", which the CI's log prints (tools/ci_selftest.py)
  const skipped = [];
  let running = "";
  const skipPart = (what, why) => skipped.push({ name: running, what, why });
  // Whether this window gets focus and blur events. Chromium (Linux's Qt, Windows' WebView2) sends
  // none to a page without the keyboard focus, as a test machine's window may be (the CI's Xvfb
  // screen has no window manager to give it); WebKit sends them all the same
  // (the probe in the open dialog, if there's one: outside a modal dialog nothing takes the focus)
  const focusEventsCome = () => {
    const probe = document.createElement("input");
    probe.style.cssText = "position:fixed;left:-99px;top:0;width:10px";
    let got = false;
    probe.addEventListener("focus", () => { got = true; });
    (document.querySelector("dialog[open]") || document.body).append(probe);
    probe.focus();
    probe.remove();
    return got;
  };
  const NO_FOCUS = "the window hasn't the keyboard focus here, so focus and blur events don't come (a test machine's screen with no window manager)";
  // A check's time limit, and what a check stuck past it was waiting for: the calls into Python not
  // answered (with how long they'd waited) and the dialogs open
  const CHECK_LIMIT = 180000;
  const stuckWith = () => {
    const now = Date.now();
    const calls = [...pending.values()].map((c) => `${c.method} (${Math.round((now - c.t) / 1000)} s)`);
    const dialogs = [...document.querySelectorAll("dialog[open]")].map((d) => (d.querySelector("h2")?.textContent || d.textContent).trim().slice(0, 60));
    return `waiting for ${calls.length ? calls.join(", ") : "no call into Python"}; dialogs open: ${dialogs.length ? dialogs.join(" | ") : "none"}`;
  };
  // (and the dialogs a failed or stuck check left open closed, as Cancel would, so the next check starts clean)
  const closeDialogs = () => {
    for (const d of document.querySelectorAll("dialog[open]")) {
      const buttons = [...d.querySelectorAll(".dialog-buttons button")];
      const cancel = buttons.find((b) => /^(Cancel|Close|Not Now|No)$/.test(b.textContent.trim())) || buttons.find((b) => !b.classList.contains("primary"));
      if (cancel) cancel.click(); else d.close();
    }
  };
  const tidy = () => {
    // (whatever a check left open goes, so one check's failure can't take the next with it: an open
    // menu takes the Escape that the next check meant for something else)
    app.contextMenu?.close?.();
    if (app.printPreview?.open) app.printPreview.close();
  };
  // One time limit for every check, and for each step a check builds on (selftest-wait.js withinLimit):
  // past CHECK_LIMIT it fails, saying what it was waiting for (stuckWith, read before anything is let
  // go), its dialogs are cancelled so what it awaits lets go (a few seconds' grace), and the run goes on.
  // One stuck check no longer hides every check after it (Windows' CI, the nightly at "Switching
  // Nature → PLOS → …", 9 Dec 2026). Waits inside a check that can end are bounded on their own
  // (dialogOf: a dialog until it opens or its action finishes, a minute at most), well inside this.
  let stuckNote = "";
  // (a check slow by its nature says how long it may take, check(…, { limit }): the same mechanism, its
  // own limit. A check stopped at its limit isn't: it goes on behind the next and can upset it, as
  // Pages Beside's typing check did "save and open again" at 180 s on a busy Mac, 9 Dec 2026)
  const limited = (fn, ms = CHECK_LIMIT) => withinLimit(fn, ms, { onTimeout: () => { stuckNote = stuckWith(); cancelDialogs(); } });
  const before = async (after, forName, failed) => {
    for (const p of after) {
      if (ran.has(p)) continue;
      const step = seen.get(p);
      if (!step) { unknown.push(`${forName}: “${p}”`); continue; }
      await before(step.after, p, failed);
      ran.add(p);
      document.body.dataset.selftestAt = `${forName} (first: ${p})`;
      const got = await limited(step.fn, step.limit);
      if (got.timedOut || got.error || got.value !== true) { failed.push(p); closeDialogs(); }
      tidy();
    }
  };
  const check = async (name, fn, { after = [], limit = CHECK_LIMIT } = {}) => {
    for (const p of after) if (!seen.has(p)) unknown.push(`${name}: “${p}”`);
    seen.set(name, { fn, after, limit });
    if (only.length && !wanted(name)) return;
    const failed = [];
    await before(after, name, failed);
    document.body.dataset.selftestAt = name;   // which check is running, should one hang
    running = name;
    ran.add(name);
    const first = failed.length ? ` (the checks it builds on failed first: ${failed.join("; ")})` : "";
    // (the window without the keyboard focus, as a test machine's may be: said with a failure, as
    // focus and blur events don't come then)
    const unfocused = () => (document.hasFocus() ? "" : " (the window didn't have the keyboard focus)");
    const nameAt = yourName();
    const got = await limited(fn, limit);
    const ok = got.value;
    if (got.timedOut) results.push({ name, ok: false, error: `didn't finish in ${limit / 1000} s (its dialogs cancelled, the run going on): ${stuckNote}${first}` });
    else if (got.error) results.push({ name, ok: false, error: (got.error?.message ?? String(got.error)) + first + unfocused() });
    else results.push(typeof ok === "string" ? { name, ok: false, detail: ok + first + unfocused() } : ok !== false ? { name, ok: true } : { name, ok: false, detail: first + unfocused() });
    // (a check that failed may have left a dialog open, which the next would take for its own, and
    // whose modality keeps the focus from the window behind it: closed, as Cancel would)
    if (!results.at(-1).ok) closeDialogs();
    tidy();
    // (the person's name, on their comments and changes, as it was. A check that leaves it changed
    // fails, saying how, so a later check isn't the one blamed: 16 Dec 2026, the settings read twice
    // at once at the start lost the self-test's name, and "Response to Reviewers" failed for it)
    const nameNow = yourName();
    if (nameNow !== nameAt && results.at(-1).ok) results[results.length - 1] = { name, ok: false, detail: `left your name changed: ${nameAt} → ${nameNow}` };
  };
  // (the window's copy: a settings file that lost it shows here at the next change of any setting,
  // whose answer is the settings whole)
  function yourName() { return JSON.stringify(app.prefs?.user_name ?? null); }
  // The opening checks write one document step by step; these are the steps later checks build on
  // (after: [STEP.typing]), run first when such a check runs alone
  const STEP = {
    typing: "typing goes into the document",
    heading: "the Title and Heading 1 styles",
    comment: "a comment is anchored to its text and keeps its thread",
    figure: "a figure goes in at its true size",
    citation: "a citation is numbered and its reference kept",
    xref: "a cross-reference reads Fig. 1 and follows the figure",
    pages: "the typeset pages update, with page breaks in the text",
    saved: "save and open again: the same document",
  };
  const v = app.view;
  const textOf = () => v.state.doc.textContent;
  const findNode = (type) => { let f = null; v.state.doc.descendants((n, pos) => { if (!f && n.type === type) f = { n, pos }; return !f; }); return f; };
  const settle = async () => { await wait(50); await app.render(); await wait(150); };
  // (the app settled after a change: its own timers have run, however long a busy Mac takes them: the
  // numbers, contents lists and navigation (docChangedSoon), the ribbon and status bar (refreshUI), the
  // status bar's word count (updateStatus); 30 s at most)
  const appSettled = async (ms = 30000) => {
    const t0 = Date.now();
    await wait(0);
    while (Date.now() - t0 < ms && (app.docTimer || app.uiFrame || app.wcTimer)) await wait(20);
  };
  const dir = await call("selftest_dir");

  await check("A new document opens in Pages Beside: one clean column to type in (no sheet round it, dotted marks where pages start), the typeset pages large beside it with a divider to drag and its arrow to hide them; the View tab and menu name it, and Draft is gone from both", async () => {
    await wait(300);   // (the self-test's own new prose: no view chosen, so the default)
    const b = document.body.classList, pane = document.getElementById("preview"), main = document.getElementById("main");
    const div = document.getElementById("pages-divider");
    const ribbon = app.ribbonTabs().find((t) => t.id === "view").groups.find((g) => g.name === "Views").items;
    const menu = app.menuSpec().find((m) => m.title === "View").items.slice(0, 2).map((i) => i.title);
    const arrow = div && div.querySelector(".pd-toggle");
    const got = { layout: app.prefs.view.layout, cls: b.contains("layout-beside") && !b.contains("layout-draft") && !b.contains("layout-print") && !b.contains("beside-hidden"),
      pane: pane.offsetWidth, main: main.clientWidth, divider: div && div.offsetWidth > 0 && getComputedStyle(div).cursor,
      sheet: getComputedStyle(v.dom).boxShadow, mode: pagesKey.getState(v.state).mode,
      ribbon: ribbon.map((i) => `${i.label}${i.active() ? "*" : ""}`).join(","), menu: menu.join(","),
      arrow: !!arrow && arrow.textContent === "›" && arrow.title.startsWith("Hide the pages") && arrow.offsetHeight > 0,
      // (Draft nowhere: not in the View menu, the ribbon's views, nor as a command)
      noDraft: !/"(title|label)":"Draft"|viewDraft/.test(JSON.stringify(app.menuSpec()) + JSON.stringify(app.ribbonTabs())) };
    // (large: their share of the window (45%), or, where the window's too narrow to give them that with
    // the typing column (and its comments) at their least, all the room the text leaves them (beside.js
    // paneWidth): 27% of a 1291 px window, a 14" MacBook Pro's beside Stage Manager's strip, 12-14)
    const want = paneWidth(BESIDE_DEFAULT, got.main, app.beside.fixedWidth(), app.beside.comments());
    got.want = want.width;
    got.share = app.beside.fraction();
    return (got.layout === "beside" && got.cls && got.share === BESIDE_DEFAULT && got.pane >= MIN_PANE_PX && !want.narrow && Math.abs(got.pane - want.width) <= 2 && got.divider === "col-resize" && got.sheet === "none"
      && got.mode === "draft" && got.ribbon === "Pages Beside*,Print Layout" && got.menu === "Pages Beside,Print Layout" && got.arrow && got.noDraft) || JSON.stringify(got);
  });

  await check("typing goes into the document", () => {
    const p = findNode(N.paragraph);
    v.dispatch(v.state.tr.insertText("Hello prose world.", p.pos + 1));
    return textOf().includes("Hello prose world.");
  });

  await check("Bold (⌘B) formats the selection", () => {
    const p = findNode(N.paragraph);
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, p.pos + 1, p.pos + 6)));
    app.run("bold");
    return v.state.doc.rangeHasMark(p.pos + 1, p.pos + 6, schema.marks.strong);
  }, { after: [STEP.typing] });

  await check("the Title and Heading 1 styles", () => {
    const t = v.state.doc.firstChild;
    v.dispatch(v.state.tr.insertText("A self-test document", 1));
    const p = findNode(N.paragraph);
    v.dispatch(v.state.tr.insert(p.pos + p.n.nodeSize, N.paragraph.create(null, schema.text("Introduction"))));
    const q = v.state.doc.resolve(p.pos + p.n.nodeSize + 2);
    v.dispatch(v.state.tr.setSelection(TextSelection.near(q)));
    app.run("styleH1");
    return t.type === N.title && !!findNode(N.heading) && cmd.currentStyle(v.state) === "h1";
  });

  await check("Track Changes records an insertion with its author, and Accept All keeps it", () => {
    app.run("trackToggle");
    if (!isSuggestChangesEnabled(v.state)) return false;
    const end = v.state.doc.content.size - 1;
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(end))));
    v.dispatch(v.state.tr.insertText(" Tracked words."));
    let marked = null;
    v.state.doc.descendants((n) => { const m = n.marks.find((x) => x.type.name === "insertion"); if (m) marked = m; return true; });
    const authorOk = marked && marked.attrs.author === app.author() && !!marked.attrs.date;
    app.run("acceptAll");
    let left = 0;
    v.state.doc.descendants((n) => { if (n.marks.some((x) => x.type.name === "insertion")) left++; return true; });
    app.run("trackToggle");
    return authorOk && left === 0 && textOf().includes("Tracked words.") && !isSuggestChangesEnabled(v.state);
  });

  await check("a tracked deletion can be rejected", () => {
    app.run("trackToggle");
    const p = findNode(N.paragraph);
    v.dispatch(v.state.tr.delete(p.pos + 7, p.pos + 12));
    const struck = []; v.state.doc.descendants((n) => { if (n.isText && n.marks.some((x) => x.type.name === "deletion")) struck.push(n.text); return true; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, p.pos + 7, p.pos + 12)));
    app.run("reject");
    app.run("trackToggle");
    return struck.join("").length === 5 && textOf().includes("Hello prose world.");
  }, { after: [STEP.typing] });

  await check("a comment is anchored to its text and keeps its thread", async () => {
    const p = findNode(N.paragraph);
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, p.pos + 7, p.pos + 12)));
    app.comments.add();
    const id = app.comments.active;
    app.comments.post(id, "Is this the right word?");
    await wait(50);
    return !!id && app.comments.data().comments[id].thread.length === 1 && app.comments.anchors(v.state.doc).has(id)
      && !!document.querySelector(`.comment-card[data-id="${id}"]`);
  }, { after: [STEP.typing] });

  await check("a comment's reply box grows with its words at 119% and never scrolls (a box that scrolled blurred the whole comments column at any zoom but 100%); the card under it moves down; posted, the box is two rows again", async () => {
    // (18 Nov 2026: "if I type 3 lines in a comment, the entire comment pane gets fuzzy":
    // boxgrow.js)
    // (the comments shown as View ▸ Comments shows them, and as they were afterwards: a class put on by
    // hand would be taken off again when posting puts the saved view back)
    const z0 = app.zoomNow(), shown = !!app.prefs.view?.comments;
    await app.setView({ comments: true });
    app.zoomTo(1.19);
    // (a paragraph of its own at the end, two comments on its first words, side by side)
    const start = v.state.doc.content.size, ids = [];
    v.dispatch(v.state.tr.insert(start, N.paragraph.create(null, schema.text("Leaves grow early in spring, before the flowers open."))));
    const p = { pos: start };
    for (const [from, to, say] of [[1, 5, "First."], [8, 12, "Second."]]) {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, p.pos + from, p.pos + to)));
      app.comments.add();
      ids.push(app.comments.active);
      app.comments.post(app.comments.active, say);
    }
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, p.pos + 2)));   // (the cursor in the first one's words)
    app.comments.render();
    await wait(100);
    const cardOf = (id) => document.querySelector(`.comment-card[data-id="${id}"]`);
    const got = { active: cardOf(ids[0])?.classList.contains("active") };
    const box = cardOf(ids[0])?.querySelector("textarea.comment-reply");
    if (!box) return JSON.stringify(got);
    box.focus();
    got.h0 = box.offsetHeight;
    let scrolled = 0;
    const text = "Should this say which trees, and in which years? The 2024 and 2025 harvests were scored the same way, and the clones were the same in both, so the reader can't tell them apart here.";
    for (const ch of text) {
      document.execCommand("insertText", false, ch);
      if (box.scrollHeight > box.clientHeight + 1) scrolled++;
    }
    await wait(100);   // (the cards under it placed again as it grows: comments.js placeGrown)
    got.scrolled = scrolled;
    got.h1 = box.offsetHeight;
    got.overflow = getComputedStyle(box).overflowY;
    const a = cardOf(ids[0]), b = cardOf(ids[1]);
    got.gap = Math.round(parseFloat(b.style.top) - (parseFloat(a.style.top) + a.offsetHeight));
    app.comments.post(ids[0], box.value);
    await wait(100);
    got.h2 = cardOf(ids[0])?.querySelector("textarea.comment-reply")?.offsetHeight;
    // (tidied away)
    for (const id of ids) app.comments.remove(id);
    v.dispatch(v.state.tr.delete(start, v.state.doc.content.size));
    if (!shown) await app.setView({ comments: false });
    app.zoomTo(z0);
    await wait(500);   // (the zoom as it was saved too, a moment after: app.js zoomSaveTimer; the next checks measure at it)
    return (got.active && got.scrolled === 0 && got.overflow === "hidden" && got.h1 >= got.h0 + 40 && got.gap >= 0
      && Math.abs(got.h2 - got.h0) <= 1) || JSON.stringify(got);
  });

  await check("a comment's strong highlight shows only while it or its words are selected or clicked: one just made loses it when you click away in the text, and gets it back when you click its words", async () => {
    // (22 Nov 2026: recently made comments stayed highlighted after clicking away)
    const start = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(start, N.paragraph.create(null, schema.text("Shoots grow fast after pruning in winter."))));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, start + 1, start + 7)));
    app.comments.add();
    const id = app.comments.active;
    app.comments.post(id, "Which shoots?");
    const span = () => document.querySelector(`.ProseMirror span.comment[data-comment-id="${id}"]`);
    const bg = () => (span() ? getComputedStyle(span()).backgroundColor : "none");
    const strong = () => { const probe = document.createElement("span"); probe.style.background = getComputedStyle(v.dom).getPropertyValue("--comment-active"); document.body.appendChild(probe); const c = getComputedStyle(probe).backgroundColor; probe.remove(); return c; };
    const settled = async () => { await wait(30); for (let i = 0; i < 100 && app.uiFrame; i++) await wait(20); };
    // (a click in the text, as ProseMirror's own clicks look)
    const click = async (pos) => {
      app.inputAt = { kind: "click", t: performance.now() };
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, pos)).setMeta("pointer", true));
      await settled();
    };
    await settled();
    const got = { made: bg() === strong() };
    await click(start + 20);
    got.away = bg() !== strong() && app.comments.active === null;
    await click(start + 3);
    got.back = bg() === strong() && app.comments.active === id;
    app.comments.remove(id);
    v.dispatch(v.state.tr.delete(start, v.state.doc.content.size));
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, bg: bg(), strong: strong() });
  });

  await check("Typing in a new comment's box after clicking away from it: its card becomes the active one, on top of every other card, and the card under it moves down as it grows (no other card's words over or under what's typed)", async () => {
    // (22 Nov 2026: "typing in a comment sometimes briefly draws other words on top of or
    // under the typed words": a card typed in without being the active one grew under its neighbour)
    const z0 = app.zoomNow(), shown = !!app.prefs.view?.comments;
    await app.setView({ comments: true });
    app.zoomTo(1.19);
    const start = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(start, N.paragraph.create(null, schema.text("Leaves grow early in spring, before the flowers open, and the roots spread wide."))));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, start + 20, start + 26)));
    app.comments.add();
    const below = app.comments.active;
    app.comments.post(below, "Which flowers?");
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, start + 1, start + 7)));
    app.comments.add();
    const id = app.comments.active;
    await wait(100);
    // (clicked away in the text, then its box clicked)
    document.activeElement?.blur?.();
    v.focus();
    app.inputAt = { kind: "click", t: performance.now() };
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, start + 60)).setMeta("pointer", true));
    for (let i = 0; i < 100 && app.uiFrame; i++) await wait(20);
    const cardOf = (x) => document.querySelector(`.comment-card[data-id="${x}"]`);
    const got = { awayInactive: !cardOf(id)?.classList.contains("active") };
    const box = cardOf(id).querySelector("textarea");
    box.focus();
    await wait(50);
    for (const ch of "Should this say which trees, and in which years? The clones were the same in both.") document.execCommand("insertText", false, ch);
    await wait(150);
    const a = cardOf(id), b = cardOf(below);
    got.active = a.classList.contains("active") && app.comments.active === id;
    const z = (el) => parseInt(getComputedStyle(el).zIndex, 10) || 0;
    got.onTop = z(a) > z(b);
    got.gap = Math.round(parseFloat(b.style.top) - (parseFloat(a.style.top) + a.offsetHeight));
    const r = box.getBoundingClientRect();
    got.clear = [0.2, 0.5, 0.8].every((fy) => a.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height * fy)));
    for (const x of [id, below]) app.comments.remove(x);
    v.dispatch(v.state.tr.delete(start, v.state.doc.content.size));
    if (!shown) await app.setView({ comments: false });
    app.zoomTo(z0);
    await wait(300);
    return (got.awayInactive && got.active && got.onTop && got.gap >= 0 && got.clear) || JSON.stringify(got);
  });

  await check("Typing real keys in the active comment card's box at 119% and 80%, misspelled words and Tab completion's grey in it: after every key nothing in the comments column can scroll (WebKit would draw the whole scaled column as one stretched picture, stale words over the typed ones), the see-through copies lie exactly on the box, and nothing else is over it", async () => {
    // (22 Nov 2026: "other words drawn over or under the typed words" while typing in a
    // comment; webkit-scaled-scroll-blur: a box inside the scaled #comments that has more to show
    // than its size, even a pixel, is drawn as a layer of its own at 100% and stretched)
    const keys = async (steps) => { try { await call("selftest_keys", steps); return true; } catch { return false; } };
    if (!(await keys([]))) return true;   // (real keys: on a Mac)
    const z0 = app.zoomNow(), shown = !!app.prefs.view?.comments;
    await app.setView({ comments: true });
    const start = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(start, N.paragraph.create(null, schema.text("Shoots branch at every node after the trees are pruned in winter."))));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, start + 1, start + 7)));
    app.comments.add();
    const id = app.comments.active;
    app.comments.post(id, "Which shoots?");
    const cardOf = () => document.querySelector(`.comment-card[data-id="${id}"]`);
    const col = document.getElementById("comments");
    // (what in the column could scroll now: a box clipping more than it shows)
    const scrollers = () => [...col.querySelectorAll("*")].filter((e) => {
      const cs = getComputedStyle(e);
      if (cs.display === "none" || !/(hidden|auto|scroll)/.test(cs.overflowX + cs.overflowY)) return false;
      return e.scrollHeight > e.clientHeight || e.scrollWidth > e.clientWidth;
    }).map((e) => `${e.tagName.toLowerCase()}.${[...e.classList].join(".")} ${e.scrollWidth}x${e.scrollHeight}>${e.clientWidth}x${e.clientHeight}`);
    const text = "Shoud this say which trees and in which yeers? The clones were the same in both seasons, so the reeder cant tell them apart.";
    const got = {}, seen = {};
    for (const z of [1.19, 0.8]) {
      app.zoomTo(z);
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, start + 3)));
      app.comments.render();
      await wait(150);
      const box = cardOf()?.querySelector("textarea.comment-reply");
      if (!box || !cardOf().classList.contains("active")) { got[z] = false; seen[z] = "no active card's box"; continue; }
      box.focus();
      box.value = "";
      box.dispatchEvent(new Event("input"));
      const bad = new Set(), off = new Set(), covered = new Set();
      let k = 0;
      for (const ch of text) {
        await keys([["key", ch]]);
        if (++k % 3 && k < text.length) continue;   // (looked at every third key, and the last)
        await wait(20);
        for (const s of scrollers()) bad.add(s);
        const r = box.getBoundingClientRect();
        for (const c of cardOf().querySelectorAll(".box-ghost, .box-spell")) {
          if (c.style.display === "none") continue;
          const q = c.getBoundingClientRect(), bw = box.clientLeft * z;
          if (Math.abs(q.left - r.left - bw) > 1.5 || Math.abs(q.top - r.top - bw) > 1.5) off.add(`${c.className} ${Math.round(q.left - r.left)},${Math.round(q.top - r.top)}`);
        }
        for (const fy of [0.2, 0.5, 0.8]) { const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height * fy); if (e && !cardOf().contains(e)) covered.add(e.className || e.tagName); }
      }
      // (and the misspellings did get their see-through copy: the case the probe is for)
      await wait(1200);
      const spellShown = !!cardOf().querySelector(".box-spell .gr-spelling");
      got[z] = !bad.size && !off.size && !covered.size && box.value === text && spellShown;
      seen[z] = { scrolls: [...bad].slice(0, 4), off: [...off].slice(0, 4), covered: [...covered].slice(0, 4), typed: box.value === text ? "ok" : box.value.slice(-30), spellShown };
      box.value = "";
      box.dispatchEvent(new Event("input"));
      box.blur();
    }
    app.comments.remove(id);
    v.dispatch(v.state.tr.delete(start, v.state.doc.content.size));
    if (!shown) await app.setView({ comments: false });
    app.zoomTo(z0);
    await wait(500);
    return Object.values(got).every(Boolean) || JSON.stringify(seen);
  });

  await check("A new comment on words that already have one: its own box gets the cursor and stays the active card; either card on the same words can be made the active one", async () => {
    // (26 Nov 2026: "a new comment box opens but the cursor is automatically in the old
    // comment reply instead")
    const shown = !!app.prefs.view?.comments;
    await app.setView({ comments: true });
    const start = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(start, N.paragraph.create(null, schema.text("Leaves grow early in spring."))));
    const words = () => v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, start + 1, start + 7)));
    words();
    app.comments.add();
    const old = app.comments.active;
    app.comments.post(old, "Which leaves?");
    v.focus();
    words();
    await wait(100);
    app.comments.add();
    const id = app.comments.active;
    await wait(150);
    const cardOf = (x) => document.querySelector(`.comment-card[data-id="${x}"]`);
    const got = { fresh: id !== old, focus: document.activeElement === cardOf(id)?.querySelector("textarea.comment-reply") };
    for (const ch of "Only the young ones.") document.execCommand("insertText", false, ch);
    // (the window redraws the cards while it's typed in)
    for (let i = 0; i < 100 && app.uiFrame; i++) await wait(20);
    await wait(200);
    got.typed = cardOf(id)?.querySelector("textarea.comment-reply")?.value === "Only the young ones.";
    got.oldEmpty = (cardOf(old)?.querySelector("textarea.comment-reply")?.value || "") === "";
    got.active = app.comments.active === id && cardOf(id).classList.contains("active") && !cardOf(old).classList.contains("active");
    app.comments.post(id, cardOf(id).querySelector("textarea.comment-reply").value);
    // (the old one's card clicked, then the new one's: each the active one in turn)
    app.comments.goTo(old);
    await wait(100);
    got.oldClicked = app.comments.active === old && cardOf(old).classList.contains("active");
    app.comments.goTo(id);
    await wait(100);
    got.newClicked = app.comments.active === id && cardOf(id).classList.contains("active") && app.comments.activeAt(v.state) === id;
    for (const x of [id, old]) app.comments.remove(x);
    v.dispatch(v.state.tr.delete(start, v.state.doc.content.size));
    if (!shown) await app.setView({ comments: false });
    await wait(200);
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("a resolved comment's words lose their highlight, even with the cursor still in them; Reopen brings it back", async () => {
    const p = findNode(N.paragraph);
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, p.pos + 14, p.pos + 18)));
    app.comments.add();
    const id = app.comments.active;
    app.comments.post(id, "Resolve me.");
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, p.pos + 16)));   // (the cursor inside its words)
    app.comments.render();
    await wait(50);
    const span = document.querySelector(`.ProseMirror span.comment[data-comment-id="${id}"]`);
    const lit = () => getComputedStyle(span).backgroundColor !== "rgba(0, 0, 0, 0)" && getComputedStyle(span).backgroundColor !== "transparent";
    const before = lit();
    app.comments.resolve(id, true);
    app.comments.render();
    await wait(50);
    const after = lit();
    app.comments.resolve(id, false);
    app.comments.render();
    await wait(50);
    const reopened = lit();
    app.comments.remove(id);
    return (before && !after && reopened) || JSON.stringify({ before, after, reopened });
  }, { after: [STEP.typing] });

  await check("a click in a comment's words far down a document with more comment cards than room brings its card level with them, highlighted; Review ▸ Resolve then resolves that comment, not a neighbour", async () => {
    // 1. Forty-one short commented paragraphs at the end: more cards than room beside them
    const start = v.state.doc.content.size, ids = [], paras = [];
    for (let k = 0; k < 41; k++) {
      const id = `cstack${k}`;
      ids.push(id);
      app.comments.merge({ [id]: { thread: [{ author: "Self-test", date: "", text: `Note ${k}: long enough to take two lines in its card, or three.` }], resolved: false } });
      paras.push(N.paragraph.create(null, [schema.text("Line "), schema.text(`word${k}`, [schema.marks.comment.create({ id })]), schema.text(" ends.")]));
    }
    v.dispatch(v.state.tr.insert(start, paras));
    app.comments.render();
    await wait(100);
    // 2. The last one's words scrolled into view and clicked (the window's selection put there, as a click does)
    const target = ids[40], a = app.comments.anchors(v.state.doc).get(target), sc = app.scroller;
    sc.scrollTop += v.coordsAtPos(a.from).top - (sc.getBoundingClientRect().top + sc.clientHeight / 2);
    await wait(50);
    const d = v.domAtPos(a.from + 2);
    v.focus();
    getSelection().collapse(d.node, d.offset);
    document.dispatchEvent(new Event("selectionchange"));
    await wait(100);
    // (a window without the focus doesn't take the selection from the page: put there as a click would)
    if (v.state.selection.from !== a.from + 2) v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, a.from + 2)));
    await wait(200);
    // (where the card is put, not where it is drawn: a hidden window doesn't run the cards' slide)
    const card = document.querySelector(`.comment-card[data-id="${target}"]`);
    const got = { at: app.comments.activeAt(v.state), active: document.querySelector(".comment-card.active")?.dataset.id,
      diff: card ? Math.round(parseFloat(card.style.top) + app.comments.el.getBoundingClientRect().top - v.coordsAtPos(a.from).top) : null };
    // 3. Review ▸ Resolve
    app.run("commentResolve");
    got.resolved = ids.filter((id) => app.comments.threads[id].resolved);
    // (tidied away: the comments, then their paragraphs)
    for (const id of ids) app.comments.remove(id);
    v.dispatch(v.state.tr.delete(start, v.state.doc.content.size));
    return (got.at === target && got.active === target && Math.abs(got.diff) <= 3 && got.resolved.length === 1 && got.resolved[0] === target) || JSON.stringify(got);
  });

  await check("a figure goes in at its true size", async () => {
    const info = await call("selftest_figure", app.docId);
    const p = findNode(N.heading);
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(p.pos + 1))));
    cmd.insertFigure(info)(v.state, v.dispatch);
    await wait(100);
    const f = findNode(N.figure);
    const img = document.querySelector(".prose-figure img");
    return f && Math.round(f.n.attrs.width) === 120 && img && img.style.width === "120mm";
  }, { after: [STEP.heading] });

  await check("a figure with empty space below is cropped to its drawing, keeping 0.5 pt of room (none past the page's edge), and the switch undoes it", async () => {
    const info = await call("selftest_figure", app.docId, true);
    const p = findNode(N.heading);
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(p.pos + 1))));
    cmd.insertFigure(info)(v.state, v.dispatch);
    await wait(100);
    let f = null; v.state.doc.descendants((n, pos) => { if (n.type === N.figure && n.attrs.asset === info.asset) f = { n, pos }; return true; });
    const pad = 0.5 * 25.4 / 72;   // (0.5 pt of room kept below the drawing; at the top, its page's edge)
    const cropped = f && Math.abs(f.n.attrs.cropBottom - (30 - pad)) < 0.03 && f.n.attrs.cropTop === 0;
    const clip = document.querySelectorAll(".figure-clip");
    const want = 80 - f.n.attrs.cropBottom - f.n.attrs.cropTop;
    const shownOk = [...clip].some((c) => Math.abs(parseFloat(c.style.height) - want) < 0.02);
    await app.toggleCrop(f.pos);
    const off = v.state.doc.nodeAt(f.pos).attrs.cropBottom === 0;
    await app.toggleCrop(f.pos);
    const on = Math.abs(v.state.doc.nodeAt(f.pos).attrs.cropBottom - (30 - pad)) < 0.03;
    // Take it out again so the later checks see the first figure as Fig. 1
    v.dispatch(v.state.tr.delete(f.pos, f.pos + v.state.doc.nodeAt(f.pos).nodeSize));
    const got = { cropped, shownOk, off, on };
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  }, { after: [STEP.heading] });

  await check("a figure cropped by hand on all four sides: typed, dragged, Enter, Escape, then re-exported", async () => {
    const info = await call("selftest_figure", app.docId, true);
    const p = findNode(N.heading);
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(p.pos + 1))));
    cmd.insertFigure(info)(v.state, v.dispatch);
    await wait(100);
    const find = () => { let f = null; v.state.doc.descendants((n, pos) => { if (n.type === N.figure && n.attrs.original === info.original) f = { n, pos }; return true; }); return f; };
    const metaLink = (text) => [...v.nodeDOM(find().pos).querySelectorAll(".figure-meta a")].find((x) => x.textContent === text);
    const startBottom = find().n.attrs.cropBottom;   // (cropped to the drawing: 30 mm less 0.5 pt of room)
    metaLink("crop by hand").click();
    await wait(30);
    let dom = v.nodeDOM(find().pos);
    const bar = dom.querySelector(".figure-crop-bar");
    const handles = !!bar && dom.querySelectorAll(".crop-handle").length === 8;
    // Typed: 10 mm off the left, 7.5 off the right, 5 off the top
    const type = (b, edge, val) => { const i = b.querySelector(`input[data-edge="${edge}"]`); i.value = String(val); i.dispatchEvent(new Event("input", { bubbles: true })); };
    type(bar, "left", 10); type(bar, "right", 7.5); type(bar, "top", 5);
    // Dragged: the bottom handle 40 px up from the drawing's edge (30 mm of empty space below it)
    const mmPerPx = 80 / dom.querySelector(".figure-clip").getBoundingClientRect().height;
    const hs = dom.querySelector(".crop-handle.s"), r = hs.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    hs.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 }));
    window.dispatchEvent(new MouseEvent("mousemove", { clientX: x, clientY: y - 40 }));
    window.dispatchEvent(new MouseEvent("mouseup", { clientX: x, clientY: y - 40 }));
    const wantBottom = Math.round((startBottom + 40 * mmPerPx) * 10) / 10;
    const typedBottom = parseFloat(bar.querySelector('input[data-edge="bottom"]').value);
    // Enter keeps it
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await wait(50);
    let a = find().n.attrs;
    const kept = !a.autocrop && a.cropLeft === 10 && a.cropRight === 7.5 && a.cropTop === 5 && Math.abs(a.cropBottom - wantBottom) < 0.11;
    dom = v.nodeDOM(find().pos);
    const clip = dom.querySelector(".figure-clip");
    const shown = Math.abs(parseFloat(clip.style.width) - 102.5) < 0.02 && Math.abs(parseFloat(clip.style.height) - (75 - a.cropBottom)) < 0.02
      && clip.querySelector("img").style.marginLeft === "-10mm" && !dom.querySelector(".figure-crop-layer");
    const noted = dom.querySelector(".figure-meta").textContent.includes("cropped by hand");
    // Escape puts it back as it was
    metaLink("change the crop").click();
    await wait(30);
    type(v.nodeDOM(find().pos).querySelector(".figure-crop-bar"), "left", 30);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await wait(30);
    const escaped = find().n.attrs.cropLeft === 10 && !v.nodeDOM(find().pos).querySelector(".figure-crop-bar");
    // Saved with the document, and typeset
    const json = JSON.stringify(docToPandoc(v.state.doc, app.meta));
    const carried = json.includes('["crop-left","10mm"]') && json.includes('["crop-right","7.5mm"]');
    await app.render();
    const rendered = !(app.statusParts.render && app.statusParts.render.error);
    // Re-exported with a taller drawing (60 mm): cropped to the new drawing again
    await call("selftest_figure", app.docId, true, 60);
    await app.checkFigures(true);
    await wait(50);
    a = find().n.attrs;
    const reexported = a.autocrop && a.cropLeft === 0 && a.cropRight === 0 && Math.abs(a.cropBottom - (20 - 0.5 * 25.4 / 72)) < 0.03;
    // Take it out again so the later checks see the first figure as Fig. 1
    const f = find();
    v.dispatch(v.state.tr.delete(f.pos, f.pos + f.n.nodeSize));
    const got = { handles, typed: Math.abs(typedBottom - wantBottom) < 0.11, kept, shown, noted, escaped, carried, rendered, reexported };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, a, wantBottom, typedBottom });
  }, { after: [STEP.heading] });

  await check("a table with merged cells and a caption number", async () => {
    cmd.insertTable(3, 3)(v.state, v.dispatch);
    await wait(80);
    const t = findNode(N.table_figure);
    const el = document.querySelector(".table-figure");
    return !!t && el && el.style.getPropertyValue("--label").includes("Table 1");
  });

  await check("equations: inline and numbered", async () => {
    cmd.insertMathInline("x^2")(v.state, v.dispatch);
    cmd.insertMathDisplay("E = mc^2")(v.state, v.dispatch);
    await wait(120);
    const num = document.querySelector(".math-display .math-number");
    return !!findNode(N.math_inline) && !!findNode(N.math_display) && num && num.textContent === "(1)"
      && !!document.querySelector(".math-inline .math-body *");
  });

  // The Equation dialog (mathdialog.js), opened on an equation of its own at the end
  const openEquation = async (tex) => {
    const end = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(end, N.paragraph.create(null, [schema.text("Eq: "), N.math_inline.create({ tex })])));
    const pos = end + 1 + 4;
    const done = app.editMath(pos);
    let dlg = null;
    for (let i = 0; i < 80 && !(dlg = document.querySelector("dialog[open] .math-editor")?.closest("dialog")); i++) await wait(25);
    await wait(120);
    const mf = dlg.querySelector("math-field");
    // (key by key into the field's keyboard sink, as the keyboard sends them: the key, then its
    // character unless the key was taken; MathLive's typedText command doesn't match shortcuts as typing does)
    const code = (c) => c === " " ? "Space" : c === "=" ? "Equal" : /\d/.test(c) ? `Digit${c}` : `Key${c.toUpperCase()}`;
    const type = (text) => {
      const sink = mf.shadowRoot.querySelector("[part=keyboard-sink]");
      for (const c of text) {
        const kd = new KeyboardEvent("keydown", { key: c, code: code(c), shiftKey: /[A-Z]/.test(c), bubbles: true, cancelable: true, composed: true });
        sink.dispatchEvent(kd);
        if (!kd.defaultPrevented) sink.dispatchEvent(new InputEvent("input", { data: c, inputType: "insertText", bubbles: true, composed: true }));
      }
      return mf.getValue();
    };
    const button = (label) => [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === label);
    return { dlg, mf, type, pos, done, ok: async () => { button("OK").click(); await done; return v.state.doc.nodeAt(pos)?.attrs.tex; },
      cancel: async () => { button("Cancel").click(); await done; } };
  };

  await check("Equation: typing chr, change or the leaves the letters as typed (no “ch” function); sin and alpha still become a function and a Greek letter", async () => {
    const got = {};
    for (const w of ["chr", "change", "the", "sin", "alpha", "using"]) {   // (each in an empty equation of its own)
      const e = await openEquation("");
      got[w] = e.type(w);
      await e.cancel();
    }
    const want = { chr: "chr", change: "change", the: "the", sin: "\\sin", alpha: "\\alpha", using: "using" };
    return JSON.stringify(got) === JSON.stringify(want) || JSON.stringify(got);
  });

  await check("Equation: a space typed in maths is a space, and Text types words with their spaces", async () => {
    let e = await openEquation("");
    const spaced = e.type("a b");
    await e.cancel();
    e = await openEquation("");
    e.type("y=");
    const textBtn = e.dlg.querySelector(".eq-text");
    textBtn.click();
    const pressed = textBtn.getAttribute("aria-pressed") === "true";
    e.type("per tree");
    const hint = e.dlg.querySelector(".eq-hint")?.textContent.includes("Text");
    const tex = await e.ok();
    const got = { spaced: spaced === "a\\:b", pressed, hint, text: /^y=\\text\{per tree\}$/.test(tex || "") };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, spaced, tex });
  });

  await check("Equation: the on-screen keyboard (the field's keyboard button) opens in front of the dialog, which moves up out of its way, and its keys type into the equation", async () => {
    const e = await openEquation("");
    const kbd = window.mathVirtualKeyboard;
    e.mf.focus();
    const toggle = e.mf.shadowRoot.querySelector("[part=virtual-keyboard-toggle]");
    toggle?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, composed: true, pointerId: 1, isPrimary: true, button: 0 }));
    const shown = () => !!e.dlg.querySelector(".ML__keyboard.is-visible");
    for (let i = 0; i < 40 && !shown(); i++) await wait(25);
    // (it slides in on the next animation frame, which a window behind others may not get: shown at once)
    if (!shown()) { kbd.hide(); kbd.show({ animate: false }); }
    await wait(100);
    let key = null;
    for (let i = 0; i < 80 && !(key = [...e.dlg.querySelectorAll(".MLK__keycap")].find((k) => /^7/.test(k.textContent.trim()) && k.getBoundingClientRect().width)); i++) await wait(25);
    let onTop = false, hitAt = null;
    if (key) {
      // (the key is what a click there reaches: not under the dialog's dimming, not off the window)
      const r = key.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      onTop = !!hit && (hit === key || key.contains(hit));
      hitAt = [Math.round(r.top), window.innerHeight, hit?.className || hit?.tagName || null];
      const ev = (type) => new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, pointerType: "mouse", button: 0, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
      // (a quick click: held longer, the key offers its variants instead)
      key.dispatchEvent(ev("pointerdown"));
      key.dispatchEvent(ev("pointerup"));
      await wait(80);
    }
    const typed = e.mf.getValue().includes("7");
    const room = e.dlg.classList.contains("eq-keyboard-open") && e.dlg.getBoundingClientRect().bottom <= (key ? key.closest(".MLK__backdrop").getBoundingClientRect().top + 1 : 0);
    await e.cancel();
    await wait(50);
    const back = kbd.container === document.body && !kbd.visible;
    const got = { toggle: !!toggle, key: !!key, onTop, typed, room, back };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, hitAt, value: e.mf.getValue() });
  });

  await check("Equation: the dialog has Word's gallery (Operators, Arrows, Large Operators, Greek, Accents, Structures); × and ÷ go in with a click, and the search finds “multiply” and “divide”", async () => {
    const e = await openEquation("");
    const tabs = [...e.dlg.querySelectorAll(".eq-tabs button")].map((b) => b.textContent);
    const sym = (glyph) => [...e.dlg.querySelectorAll(".eq-palette .eq-sym")].find((b) => b.textContent === glyph);
    e.mf.focus();
    e.type("a");
    sym("×")?.click();
    e.type("b");
    const search = e.dlg.querySelector(".eq-search");
    search.value = "divide";
    search.dispatchEvent(new Event("input"));
    const found = sym("÷");
    found?.click();
    e.type("c");
    search.value = "multiply";
    search.dispatchEvent(new Event("input"));
    const multiply = !!sym("×");
    e.dlg.querySelector('.eq-tabs button[data-tab="greek"]').click();
    const greek = e.dlg.querySelectorAll(".eq-palette .eq-sym").length >= 48 && !!sym("Ω") && !!sym("ω");
    e.dlg.querySelector('.eq-tabs button[data-tab="operators"]').click();
    const tex = await e.ok();
    const got = { tabs: tabs.join("|") === "Operators|Arrows|Large Operators|Greek|Accents|Structures", found: !!found, multiply, greek,
      tex: (tex || "").replace(/\s+/g, "") === "a\\timesb\\divc" };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, tex });
  });

  await check("Equation: d, e, degrees and double primes made in the dialog are saved as standard LaTeX, so pages, PDF and Word show them (not raw code)", async () => {
    const e = await openEquation("");
    e.mf.focus();
    e.mf.insert("\\int f\\,\\differentialD x+\\exponentialE^{2}+30\\degree+g^{\\doubleprime}", { focus: true });
    e.mf.dispatchEvent(new Event("input"));
    const tex = await e.ok();
    const clean = !!tex && !/differentialD|exponentialE|degree|doubleprime|placeholder/.test(tex) && tex.includes("\\mathrm{d}") && tex.includes("\\mathrm{e}") && tex.includes("^{\\circ}");
    await settle();
    const shown = !!document.querySelectorAll(".math-inline .math-body *").length;
    return (clean && shown) || JSON.stringify({ tex, shown });
  });

  await check("a citation is numbered and its reference kept", async () => {
    const keys = app.addReferences([{ key: "doe2021test", authors: "Doe", year: "2021", title: "A test reference",
      csl: { id: "doe2021test", type: "article-journal", title: "A test reference", author: [{ family: "Doe", given: "J." }], issued: { "date-parts": [[2021]] }, "container-title": "Journal of Tests" } }]);
    cmd.insertInline(N.citation.create({ keys }))(v.state, v.dispatch);
    await wait(120);
    const el = document.querySelector("sup.citation");
    return keys[0] === "doe2021test" && el && el.textContent === "1";
  });

  await check("references added with what cites them are one Undo with it (Insert Citation, Add by DOI, Combine, a supplement brought back: refsstep.js)", async () => {
    const start = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(start, N.paragraph.create(null, schema.text("Undo me"))));
    v.dispatch(closeHistory(v.state.tr.setSelection(TextSelection.create(v.state.doc, v.state.doc.content.size - 1))));
    const has = (k) => app.references.some((r) => r.id === k);
    const cites = (k) => { let n = 0; v.state.doc.descendants((x) => { if (x.type === N.citation && x.attrs.keys.includes(k)) n++; return true; }); return n; };
    const keys = app.addReferences([{ key: "undo2024test", csl: { id: "undo2024test", type: "article-journal", title: "Undone together",
      author: [{ family: "Undo", given: "U." }], issued: { "date-parts": [[2024]] } } }]);
    cmd.insertInline(N.citation.create({ keys }))(v.state, (tr) => v.dispatch(app.withAddedRefs(tr)));
    await wait(60);
    const r = { added: has("undo2024test") && cites("undo2024test") === 1 };
    undo(v.state, v.dispatch);
    await wait(60);
    r.undone = !has("undo2024test") && cites("undo2024test") === 0;
    redo(v.state, v.dispatch);
    await wait(60);
    r.redone = has("undo2024test") && cites("undo2024test") === 1;
    // (joined to the change just made, as Combine and a supplement brought back add theirs)
    v.dispatch(closeHistory(v.state.tr.insertText(" zqjoin", v.state.doc.content.size - 1)));
    app.addReferenceRecords([{ id: "undo2025join", type: "article-journal", title: "Joined", issued: { "date-parts": [[2025]] } }], true);
    r.joined = has("undo2025join") && v.state.doc.textContent.includes("zqjoin");
    undo(v.state, v.dispatch);
    await wait(60);
    r.joinUndone = !has("undo2025join") && !v.state.doc.textContent.includes("zqjoin") && has("undo2024test");
    undo(v.state, v.dispatch);
    await wait(60);
    r.clean = !has("undo2024test") && cites("undo2024test") === 0;
    if (v.state.doc.content.size > start) v.dispatch(v.state.tr.delete(start, v.state.doc.content.size));
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("Insert Citation finds a paper by a surname typed without its accent, \"Name, year\", its journal or part of a title word; its list keeps its size as the search changes; a real double-click on a paper cites it", async () => {
    // (22 Nov 2026: searches missed papers, and citing sometimes took two clicks: cite.js, citesearch.js)
    app.addReferences([{ key: "muller2018accent", csl: { id: "muller2018accent", type: "article-journal", title: "Branching in grafted sunflower",
      author: [{ family: "Müller", given: "Jürgen" }, { family: "Bradaï", given: "Fatiha" }], issued: { "date-parts": [[2018]] }, "container-title": "Tree Physiology" } }]);
    const start = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(start, N.paragraph.create(null, schema.text("Grafts branch"))));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, v.state.doc.content.size - 1)));
    const done = app.insertCitation();
    await wait(250);
    const picker = document.querySelector("dialog[open] .cite-picker");
    const got = {};
    if (picker) {
      const input = picker.querySelector("input"), list = picker.querySelector(".cite-results"), dlg = picker.closest("dialog");
      const ask = async (q) => { input.value = q; input.dispatchEvent(new Event("input")); await wait(600); };
      const shows = () => [...picker.querySelectorAll(".cite-row")].some((r) => r.dataset.key === "muller2018accent");
      for (const q of ["Muller", "bradai, 2018", "Bradai et al. 2018", "tree physiology", "sunf graft"]) { await ask(q); got[q] = shows(); }
      const size = () => { const d = dlg.getBoundingClientRect(), l = list.getBoundingClientRect(); return `${Math.round(d.top)},${Math.round(d.height)},${Math.round(l.height)}`; };
      const before = size();
      await ask("zzzz nothing at all");
      got.steady = size() === before || `${before} → ${size()}`;
      await ask("Muller");
      got.steady = got.steady === true && size() === before ? true : got.steady;
      const row = [...picker.querySelectorAll(".cite-row")].find((r) => r.dataset.key === "muller2018accent");
      // (a click collects it; the double-click's second click cites: cite.js)
      if (row) await clickOn(row);
      if (row) { const b = row.getBoundingClientRect(); got.clicked = await clickAt(b.left + b.width / 2, b.top + b.height / 2, { clicks: 2 }); } else got.clicked = "no row";
      const items = await Promise.race([done, wait(1500).then(() => "still open")]);
      got.closed = !document.querySelector("dialog[open] .cite-picker") || items;
    }
    let cited = null;
    v.state.doc.nodesBetween(start, v.state.doc.content.size, (n) => { if (n.type === N.citation) cited = n.attrs.keys.join(","); return true; });
    got.cited = cited === "muller2018accent" || cited;
    document.querySelector("dialog[open] .cite-picker")?.closest("dialog")?.dispatchEvent(new Event("cancel"));
    v.dispatch(v.state.tr.delete(start, v.state.doc.content.size));
    // (off the Mac the self-test's clicks are events made in the page: clickAt)
    return (picker && Object.entries(got).every(([k, x]) => x === true || (k === "clicked" && (x === "webkit" || (!IS_MAC && x === "events"))))) || JSON.stringify(got);
  });

  await check("Insert Citation: every paper listed under “In this document” is the paper itself, none marked a preprint or cited as an exact entry (only a preprint listed under its published paper is)", async () => {
    // (14 Dec 2026: the list's rows were made with mine.map(row), which handed each row its place in the
    // list as row()'s "a preprint under its paper": the second paper on showed a "preprint" badge: cite.js)
    const csl = (id, family, title, year) => ({ key: id, csl: { id, type: "article-journal", title, author: [{ family, given: "A" }], issued: { "date-parts": [[year]] },
      "container-title": "Plant Journal" } });
    app.addReferences([csl("rowsone2011", "Rowsone", "Seedling vigour one", 2011), csl("rowstwo2012", "Rowstwo", "Seedling vigour two", 2012),
      csl("rowsthree2013", "Rowsthree", "Seedling vigour three", 2013)]);
    const done = app.insertCitation();
    let picker = null;
    for (let i = 0; i < 80 && !(picker = document.querySelector("dialog[open] .cite-picker")); i++) await wait(25);
    const got = {};
    if (picker) {
      const input = picker.querySelector("input");
      input.value = "Seedling vigour";
      input.dispatchEvent(new Event("input"));
      const mine = () => {
        const out = [];
        for (const el of picker.querySelector(".cite-results").children) {
          if (el.classList.contains("cite-head") && el.textContent !== "In this document") break;
          if (el.classList.contains("cite-row")) out.push(el);
        }
        return out;
      };
      // (until the search has narrowed the list to the three: in a full run the document already
      // cites earlier papers, listed before the search applies, 15 Dec 2026)
      const keys = () => mine().map((r) => r.dataset.key).sort().join(",");
      for (let i = 0; i < 80 && keys() !== "rowsone2011,rowsthree2013,rowstwo2012"; i++) await wait(25);
      const rows = mine();
      got.listed = rows.map((r) => r.dataset.key).sort().join(",") === "rowsone2011,rowsthree2013,rowstwo2012" || rows.map((r) => r.dataset.key).join(",");
      got.noBadge = rows.every((r) => !r.classList.contains("cite-preprint") && !r.querySelector(".cite-badge")) || rows.map((r) => r.className).join("|");
      got.notExact = rows.every((r) => r.__item && !r.__item.exact) || rows.map((r) => !!r.__item?.exact).join(",");
      picker.closest("dialog").dispatchEvent(new Event("cancel"));
      await Promise.race([done, wait(1500)]);
    } else got.picker = "no picker";
    return Object.values(got).every((x) => x === true) || JSON.stringify(got);
  });

  await check("Insert Citation: clicks collect papers at the top and the window stays open, the search can change between picks, a click on a chip takes it out, Insert cites the chosen as one citation in the order chosen; ⌘↩ collects the marked paper; Escape cancels", async () => {
    // (10 Dec 2026: "the window closes after 1 is selected": cite.js)
    const csl = (id, family, title, year) => ({ key: id, csl: { id, type: "article-journal", title, author: [{ family, given: "A" }], issued: { "date-parts": [[year]] } } });
    app.addReferences([csl("pickalpha2001", "Pickalpha", "Grafting alpha", 2001), csl("pickbeta2002", "Pickbeta", "Grafting beta", 2002),
      csl("pickgamma2003", "Pickgamma", "Grafting gamma", 2003)]);
    const start = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(start, N.paragraph.create(null, schema.text("Collected"))));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, v.state.doc.content.size - 1)));
    const cited = () => { const out = []; v.state.doc.nodesBetween(start, v.state.doc.content.size, (n) => { if (n.type === N.citation) out.push(n.attrs.keys.join(",")); return true; }); return out; };
    const open = () => document.querySelector("dialog[open] .cite-picker");
    const got = {};
    const ask = async (picker, q) => { const input = picker.querySelector("input"); input.value = q; input.dispatchEvent(new Event("input")); await wait(600); };
    const rowOf = (picker, key) => [...picker.querySelectorAll(".cite-row")].find((r) => r.dataset.key === key);
    const chips = (picker) => [...picker.querySelectorAll(".cite-chosen .chip")].map((c) => c.dataset.key).join(",");
    // 1. Collect gamma, alpha, beta (searching between), take beta out by its chip, then Insert
    let done = app.insertCitation();
    await wait(250);
    let picker = open();
    if (picker) {
      await ask(picker, "Pickgamma");
      got.how = await clickOn(rowOf(picker, "pickgamma2003"));
      await wait(150);
      got.open = !!open() && chips(picker) === "pickgamma2003" || chips(picker);
      got.top = picker.firstElementChild?.classList.contains("cite-chosen") || "chosen row not first";
      await ask(picker, "Pickalpha");
      await clickOn(rowOf(picker, "pickalpha2001"));
      await ask(picker, "Pickbeta");
      await clickOn(rowOf(picker, "pickbeta2002"));
      await wait(150);
      got.kept = chips(picker) === "pickgamma2003,pickalpha2001,pickbeta2002" || chips(picker);
      picker.querySelector('.cite-chosen .chip[data-key="pickbeta2002"]')?.click();
      got.removed = chips(picker) === "pickgamma2003,pickalpha2001" || chips(picker);
      [...picker.closest("dialog").querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Insert")?.click();
      await Promise.race([done, wait(1500)]);
      got.closed = !open();
      got.one = JSON.stringify(cited()) === JSON.stringify(["pickgamma2003,pickalpha2001"]) || JSON.stringify(cited());
    } else got.picker = "no picker";
    // 2. ⌘↩ collects the marked paper (Return then cites it); Escape cancels with nothing cited
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    done = app.insertCitation();
    await wait(250);
    picker = open();
    if (picker) {
      await ask(picker, "Pickbeta");
      const input = picker.querySelector("input");
      // (⌘↩ on a Mac, Ctrl+Enter elsewhere; the marked paper may wait for the search to finish: up
      // to 3 s. It failed on Windows twice, with no paper chosen: what the list had is said)
      const rowsBefore = [...picker.querySelectorAll(".cite-row")].map((r) => r.dataset.key + (r.classList.contains("marked") ? "*" : ""));
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: IS_MAC, ctrlKey: !IS_MAC, bubbles: true, cancelable: true }));
      for (let i = 0; i < 150 && chips(picker) !== "pickbeta2002"; i++) await wait(20);
      got.cmdReturn = (!!open() && chips(picker) === "pickbeta2002")
        || JSON.stringify({ chips: chips(picker), open: !!open(), rows: rowsBefore, focus: document.activeElement === input });
      picker.closest("dialog").dispatchEvent(new Event("cancel"));
      got.escape = ((await Promise.race([done.then(() => "closed"), wait(1500).then(() => "still open")])) === "closed" && !open() && cited().length === 1) || JSON.stringify(cited());
    } else got.picker2 = "no picker";
    open()?.closest("dialog")?.dispatchEvent(new Event("cancel"));
    v.dispatch(v.state.tr.delete(start, v.state.doc.content.size));
    return Object.entries(got).every(([k, x]) => x === true || (k === "how" && (x === "webkit" || (!IS_MAC && x === "events")))) || JSON.stringify(got);
  });

  await check("Copied to Word: text with no colour chosen goes as Word's Automatic colour (WebKit's black taken out of the clipboard's HTML), a colour chosen stays, a highlight is Word's highlight, a citation its text; pasted back into prose it's as it was", async () => {
    // (22 Nov 2026: pasted into Word's dark page, prose's text was black: copyword.js, maccopy.py)
    if (!/Mac/.test(navigator.platform || "")) return true;
    await call("selftest_clipboard", "save");
    const start = v.state.doc.content.size;
    const got = {};
    try {
      const keys = app.addReferences([{ key: "word2020copy", csl: { id: "word2020copy", type: "article-journal", title: "Copying to Word", author: [{ family: "Word" }], issued: { "date-parts": [[2020]] } } }]);
      const red = schema.marks.color.create({ color: "C00000" }), hl = schema.marks.highlight.create({ color: "yellow" });
      v.dispatch(v.state.tr.insert(start, N.paragraph.create(null, [schema.text("Plain words, "), schema.text("red words", [red]), schema.text(" and "),
        schema.text("marked", [hl]), schema.text(" cited"), N.citation.create({ keys }), schema.text(".")])));
      await app.refreshBibliography(true);
      await wait(150);
      const para = v.state.doc.lastChild, from = v.state.doc.content.size - para.nodeSize + 1;
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, from, from + para.content.size)));
      v.focus();
      const shownCite = v.nodeDOM(from + para.content.size - 2)?.textContent || "";
      await call("selftest_edit", "copy");
      await wait(900);
      const clip = await call("selftest_clipboard", "read");
      const html = clip.html || "";
      got.prosesOwn = clip.types.includes("com.apple.WebKit.custom-pasteboard-data") && /Plain words, red words and marked cited/.test(clip.text || "");
      // (one colour in it: the one chosen, as #C00000 or rgb(192, 0, 0))
      got.noBlack = html.includes("<!--StartFragment-->") && !/rgb\(0, 0, 0\)|caret-color/.test(html) && (html.match(/(^|[^-])color:/g) || []).length === 1;
      got.chosenStays = /[^-]color: ?(#C00000|rgb\(192, 0, 0\))/i.test(html);
      got.highlight = /mso-highlight:yellow/.test(html);
      got.citation = !!shownCite && html.includes(shownCite) && /class="citation"[^>]*>(<sup>)?[^<]+/.test(html);
      // Pasted back into prose: its own copy, the colour, highlight and citation as they were
      v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create()));
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, v.state.doc.content.size - 1)));
      v.focus();
      await call("selftest_edit", "paste");
      await wait(500);
      const back = v.state.doc.lastChild;
      let cites = 0, reds = 0, hls = 0;
      back.descendants((n) => { if (n.type === N.citation) cites++; if (n.marks.some((m) => m.type === schema.marks.color && m.attrs.color === "C00000")) reds++; if (n.marks.some((m) => m.type === schema.marks.highlight)) hls++; return true; });
      got.pastedBack = back.textContent === para.textContent && cites === 1 && reds === 1 && hls === 1 || `${back.textContent} ${cites}/${reds}/${hls}`;
      if (!got.noBlack || !got.citation) got.html = html.slice(0, 600);
    } finally {
      await call("selftest_clipboard", "restore");
      v.dispatch(v.state.tr.delete(start, v.state.doc.content.size));
    }
    return Object.entries(got).every(([k, x]) => x === true) || JSON.stringify(got);
  });

  await check("pointing at a citation shows its references in full, as the reference list has them, with the DOI and PubMed to open; a key the document has no details for says so; a key pressed puts it away", async () => {
    // (18 Nov 2026: reviewers see what's cited without it being in their own library: citepeek.js)
    const keys = app.addReferences([{ key: "peek2022test", csl: { id: "peek2022test", type: "article-journal", title: "Shade responses in sunflower shoots",
      author: [{ family: "Peek", given: "Ann" }], issued: { "date-parts": [[2022]] }, "container-title": "Plant Cell", DOI: "10.5555/plcell.koab001", PMID: "33000001" } }]);
    const start = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(start, N.paragraph.create(null, [schema.text("Shoots vary "), N.citation.create({ keys: [...keys, "nowhere1999"] }), schema.text(".")])));
    await app.refreshBibliography(true);
    await wait(150);
    const el = [...document.querySelectorAll(".ProseMirror .citation")].find((e) => (e.dataset.keys || "").includes("nowhere1999"));
    if (!el) { v.dispatch(v.state.tr.delete(start, v.state.doc.content.size)); return "no citation"; }
    // (the card waits for what puts it away to be over (citepeek.js): a dialog still up, the scroll
    // bringing the citation into view, whose event comes a moment later on a busy Mac)
    for (let i = 0; i < 400 && document.querySelector("dialog[open]"); i++) await wait(25);
    const scroller = app.scroller, top0 = scroller.scrollTop;
    el.scrollIntoView({ block: "center" });
    if (scroller.scrollTop !== top0) await new Promise((res) => { const t = setTimeout(res, 3000); scroller.addEventListener("scroll", () => { clearTimeout(t); setTimeout(res, 0); }, { once: true }); });
    await wait(50);
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, clientX: r.left + 1, clientY: r.top + 1 }));
    // (its own sign: shown, after its SHOW_AFTER pause, however late a busy Mac's timer runs)
    for (let i = 0; i < 400 && document.querySelector(".cite-peek")?.style.display !== "block"; i++) await wait(25);
    const card = document.querySelector(".cite-peek"), c = card?.getBoundingClientRect(), text = card ? card.textContent : "";
    const got = { shown: card?.style.display === "block", title: text.includes("Shade responses in sunflower shoots"),
      // (the DOI as a link: the card's own, or in the entry where the style prints it, as APA's does)
      doi: !!card?.querySelector('a[data-url="https://doi.org/10.5555/plcell.koab001"], a[href="https://doi.org/10.5555/plcell.koab001"]'), pubmed: !!card?.querySelector('a[data-url="https://pubmed.ncbi.nlm.nih.gov/33000001/"]'),
      missing: text.includes("nowhere1999") && text.includes("no details"), noTooltip: !el.hasAttribute("title"),
      beside: c ? (c.top >= r.bottom && c.top - r.bottom <= 12) || (c.bottom <= r.top && r.top - c.bottom <= 12) : false,
      inWindow: c ? c.left >= 0 && c.right <= innerWidth && c.top >= 0 && c.bottom <= innerHeight : false };
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    got.gone = card?.style.display === "none";
    v.dispatch(v.state.tr.delete(start, v.state.doc.content.size));
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("References ▸ Export References: the references cited as a file for anyone's reference manager (RIS chosen here, and remembered); a citation with no details named and left out", async () => {
    const keys = app.addReferences([{ key: "exp2023test", csl: { id: "exp2023test", type: "article-journal", title: "Export me, with <i>Helianthus annuus</i>",
      author: [{ family: "Out", given: "Ann" }], issued: { "date-parts": [[2023]] }, "container-title": "Plant Cell", DOI: "10.5555/plcell.koab002" } }]);
    const start = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(start, N.paragraph.create(null, [schema.text("Exported "), N.citation.create({ keys: [...keys, "nowhere1999"] }), schema.text(".")])));
    const was = app.prefs.refExportFormat ?? null;
    const opened = () => document.querySelector("dialog[open]");
    const dialogTitled = async (t) => { for (let i = 0; i < 80; i++) { const d = opened(); if (d && d.querySelector("h2")?.textContent === t) return d; await wait(25); } return null; };
    const press = (d, label) => [...(d?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === label)?.click();
    await call("selftest_next_save", dir);
    const p = app.exportReferenceFile();
    const ask = await dialogTitled("Export References");
    const got = { formats: [...(ask?.querySelectorAll('input[name="ref-format"]') || [])].map((x) => x.value).join(","), named: !!ask && ask.textContent.includes("nowhere1999") };
    ask?.querySelector('input[name="ref-format"][value="ris"]')?.click();
    press(ask, "Export…");
    const done = await dialogTitled("References exported");
    got.done = !!done && /Saved \d+ references? in .+ references\.ris/.test(done.textContent) && done.textContent.includes("EndNote");
    press(done, "OK");
    const res = await p;
    const file = res ? await call("selftest_text", res.path) : "";
    got.file = !!res && res.path.endsWith(" references.ris") && /TI {2}- Export me, with Helianthus annuus\r\n/.test(file) && file.includes("DO  - 10.5555/plcell.koab002") && !file.includes("nowhere1999");
    got.remembered = app.prefs.refExportFormat === "ris";
    // (tidied away: the paragraph, the format as it was)
    v.dispatch(v.state.tr.delete(start, v.state.doc.content.size));
    try { app.prefs = await call("prefs_set", { refExportFormat: was }); } catch { /* kept */ }
    return (got.formats === "bib,ris,json" && got.named && got.done && got.file && got.remembered) || JSON.stringify({ ...got, path: res?.path, head: file.slice(0, 200) });
  });

  await check("a cross-reference reads Fig. 1 and follows the figure", async () => {
    const f = findNode(N.figure);
    // (in a paragraph's text, inside a sentence, where the label isn't spelled out: run alone, straight
    // after the figure goes in, the cursor is at a sentence's start, or on the figure)
    const $c = v.state.selection.$from;
    const startsSentence = $c.parent.type !== N.paragraph || /(^|[.!?]\s*)$/.test($c.parent.textBetween(0, $c.parentOffset, null, "\ufffc"));
    if (startsSentence) { const p = findNode(N.paragraph); v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, p.pos + 1 + Math.min(11, p.n.content.size)))); }
    cmd.insertInline(N.xref.create({ target: f.n.attrs.id }))(v.state, v.dispatch);
    // Wait for the label rather than a fixed time: it can take longer when the machine is busy
    for (let i = 0; i < 80; i += 1) { const e = document.querySelector("span.xref"); if (e && e.textContent === "Fig. 1") break; await wait(50); }
    const el = document.querySelector("span.xref");
    return (el && el.textContent === "Fig. 1") || JSON.stringify({ text: el ? el.textContent : null, xrefs: document.querySelectorAll("span.xref").length,
      figures: document.querySelectorAll(".prose-figure").length, at: v.state.selection.$from.parent.type.name, nums: !!labels.nums });
  }, { after: [STEP.typing, STEP.figure] });

  await check("the Font and Size menus change the selection, and can change a whole style", async () => {
    const p = findNode(N.paragraph);
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, p.pos + 1, p.pos + 6)));
    app.chooseFont("Arial");
    await app.chooseSize("14");
    const hasFont = v.state.doc.rangeHasMark(p.pos + 1, p.pos + 6, schema.marks.font);
    const hasSize = v.state.doc.rangeHasMark(p.pos + 1, p.pos + 6, schema.marks.size);
    const shown = app.currentText(v.state, "font") === "Arial" && String(app.currentText(v.state, "size")) === "14";
    // The whole Normal style in Georgia, then back
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, p.pos + 8)));
    app.applyTextMark("font", "Georgia");
    app.chooseFont("__style");
    const styled = app.settings.styles.normal && app.settings.styles.normal.font === "Georgia"
      && document.getElementById("page").style.getPropertyValue("--normal-font").includes("Georgia");
    await app.render();
    const rendered = !(app.statusParts.render && app.statusParts.render.error);
    app.settings.styles = {};
    app.applyGeometry();
    const got = { hasFont, hasSize, shown, styled, rendered };
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  }, { after: [STEP.typing] });

  await check("in a legend the style is Legend: its size changes every legend, not the text, and ⌘Z takes it back", async () => {
    const f = findNode(N.figure);
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, f.pos + 2)));
    app.minibar.refresh(v.state);
    const named = app.minibar.el.querySelector(".mb-style").textContent.startsWith("Legend")
      && app.sizeOptions(v.state).at(-1).label.endsWith("for all Legend text");
    // (sizes on screen as a share of the text's: the page's zoom cancels out)
    const px = (sel) => { const el = document.querySelector(sel); return el ? parseFloat(getComputedStyle(el).fontSize) : null; };
    // (size marks counted: the earlier check left some on the first paragraph; none may be added)
    const marked = () => { let n = 0; v.state.doc.descendants((x) => { if (x.isText && schema.marks.size.isInSet(x.marks)) n++; }); return n; };
    const marks = marked();
    const body = px(".ProseMirror > p"), want = 7 / app.styleDefault("normal").size;
    const near = (sel) => px(sel) == null || Math.abs(px(sel) / body - want) < 0.02;
    app.applyTextMark("size", 7);
    await app.chooseSize("__style");
    await wait(50);
    const legend = near(".prose-figure figcaption") && near(".table-figure .table-caption")
      && document.getElementById("page").style.getPropertyValue("--caption-size") === "7pt";
    const own = app.settings.styles.caption?.size === 7 && !app.settings.styles.normal;
    const same = px(".ProseMirror > p") === body && marked() === marks;
    await app.render();
    const rendered = !(app.statusParts.render && app.statusParts.render.error);
    app.run("undo");
    await wait(50);
    const undone = !app.settings.styles.caption && document.getElementById("page").style.getPropertyValue("--caption-size") !== "7pt";
    app.settings.styles = {};
    app.applyGeometry();
    const got = { named, legend, own, same, rendered, undone };
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  }, { after: [STEP.figure] });

  await check("switching journals: figure labels, cross-references and pages follow", async () => {
    app.setJournal("science");
    await wait(100);
    const fig = document.querySelector(".prose-figure").style.getPropertyValue("--label");
    await app.render();
    const scienceOk = fig.includes("Fig. 1.") && !(app.statusParts.render && app.statusParts.render.error);
    app.setJournal("plos_genetics");
    await wait(100);
    const xref = document.querySelector("span.xref").textContent;
    await app.render();
    const plosOk = xref === "Fig 1" && !(app.statusParts.render && app.statusParts.render.error) && app.journal().paper === "letter";
    app.setJournal("nature");
    await wait(100);
    const back = document.querySelector(".prose-figure").style.getPropertyValue("--label").includes("Fig. 1 |");
    const got = { fig, scienceOk, xref, plosOk, back, journals: Object.keys(app.info.journals).length };
    // The 16 journals from mosaic and General, plus any in-house templates
    const listed = Object.values(app.info.journals).filter((j) => !j.house).length === 17;
    return (scienceOk && plosOk && back && listed) || JSON.stringify(got);
  }, { after: [STEP.xref] });

  await check("the typeset pages update, with page breaks in the text", async () => {
    // Enough text for several pages
    const paras = [];
    for (let i = 0; i < 40; i++) paras.push(N.paragraph.create(null, schema.text(`Paragraph ${i + 1}. ` + "This sentence fills the page with text so that the document runs over several pages. ".repeat(4))));
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, paras));
    await settle();
    const { starts } = pagesKey.getState(v.state);
    const got = { pages: app.pageCount, starts: starts.filter((s) => s.page > 1 && s.pos != null).length,
      widgets: document.querySelectorAll(".pb").length, previews: document.querySelectorAll("#preview .preview-page").length,
      raw: (app.lastRender && app.lastRender.starts || []).map((s) => [s.page, s.id, s.offset]).slice(0, 8),
      status: (app.statusParts && app.statusParts.render && app.statusParts.render.text) || "" };
    return (got.pages >= 3 && got.starts === got.pages - 1 && got.widgets === got.pages - 1 && got.previews === got.pages) || JSON.stringify(got);
  });

  await check("a page break lands on the word where the typeset page starts", async () => {
    const res = app.lastRender;
    const mid = res.starts.find((s) => s.page > 1 && s.offset > 0);
    return !mid || mid.exact === true;
  }, { after: [STEP.pages] });

  // The cursor at the dotted page lines (breakcaret.js, pages.js lean), with real clicks and keys
  // (api selftest_click, selftest_keys: WebKit's own handling, as in the app). 22 Nov 2026.
  const realKeys = async (steps) => { try { await call("selftest_keys", steps); return true; } catch { return false; } };
  const markIn = () => [...v.dom.querySelectorAll(".pb-draft")].find((e) => e.parentElement.tagName === "P"
    && v.posAtDOM(e, 0) > v.state.doc.resolve(v.posAtDOM(e, 0)).start() + 8);
  // (a page that starts inside a paragraph: a paragraph longer than a page added at the end if none does)
  const midMark = async () => {
    if (!markIn()) {
      v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create(null, schema.text("A long paragraph. " + "Its sentences run on over a page so that one starts inside it. ".repeat(90)))));
      await settle();
      for (let i = 0; i < 8 && !markIn(); i++) { await app.render(); await wait(400); }
    }
    return markIn();
  };
  const lineTop = (pos, side = 1) => Math.round(v.coordsAtPos(pos, side).top);
  const leanNow = () => pagesKey.getState(v.state).lean;
  // (the cursor put there, drawn below a mark at that place, not leaning)
  const parkAt = (pos) => v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(pos))).setMeta(pagesKey, { lean: null }));
  // (a paragraph of several lines: the long ones the page breaks check added)
  const longPara = () => { let f = null; v.state.doc.descendants((n, pos) => { if (!f && n.type === N.paragraph && n.textContent.length > 300) f = { n, pos }; return !f; }); return f; };

  await check("A click on a dotted page line, on its “Page 2” label or in the gap round it puts the cursor on the nearer line of text at that spot (not at the start of the line below, not left where it was), a drag from it selects, and a click right of the end of the line above it puts the cursor at that line's end, where typing carries on", async () => {
    if (!(await realKeys([]))) return true;   // (real clicks and keys: on a Mac)
    const el = await midMark();
    if (!el) return "no page starts inside a paragraph";
    el.scrollIntoView({ block: "center" });
    await wait(250);
    const W = v.posAtDOM(el, 0), r = el.getBoundingClientRect(), lab = el.querySelector("span").getBoundingClientRect();
    const upper = lineTop(W - 1), lower = lineTop(W + 1, -1), far = Math.max(1, W - 2000);
    const got = {};
    const at = async (x, y, opts) => { parkAt(far); await wait(30); await clickAt(x, y, opts); await wait(120); return v.state.selection; };
    // Just above the dotted line, in the gap: the line above, at that spot
    let s = await at(r.left + 30, r.top - 1.5);
    got.gapAbove = s.empty && s.head < W && lineTop(s.head) === upper;
    // Just under it: the line below
    s = await at(r.left + 120, r.bottom + 1.5);
    got.gapBelow = s.empty && s.head > W && lineTop(s.head) === lower;
    // On the dotted line itself (1.5 px): one line or the other, not left where it was
    s = await at(r.left + 200, (r.top + r.bottom) / 2);
    got.onLine = s.empty && Math.abs(s.head - W) < 200;
    // The label (it took the click before: nothing happened)
    s = await at((lab.left + lab.right) / 2, lab.bottom - 2);
    got.label = s.empty && s.head >= W && s.head < W + 200;
    // A drag starting in the gap selects, from that spot
    const end = v.coordsAtPos(W + 150);
    s = await at(r.left + 120, r.bottom + 1.5, { to: [end.left + 1, (end.top + end.bottom) / 2] });
    got.drag = !s.empty && s.from > W && s.from < W + 40 && Math.abs(s.to - (W + 150)) <= 2;
    // Right of the end of the line above: that line's end (the cursor drawn before the mark), and a letter
    // typed there goes on that line, the page's start moving on with it
    const lastX = v.coordsAtPos(W - 1).left;
    if (lastX + 30 < lab.left) {
      s = await at(lastX + 20, (v.coordsAtPos(W - 1).top + v.coordsAtPos(W - 1).bottom) / 2);
      await wait(60);
      got.lineEnd = s.empty && s.head === W && leanNow() === W && browserLean(v) === true;
      await realKeys([["key", "q"]]);
      await wait(150);
      const start = pagesKey.getState(v.state).starts.find((x) => x.page > 1 && x.pos === W + 1);
      got.typed = v.state.doc.textBetween(W, W + 1) === "q" && !!start && leanNow() === W + 1 && lineTop(W) === upper;
      await realKeys([["key", "backspace"]]);
      await wait(100);
      got.undone = v.state.doc.textBetween(W - 1, W + 1) !== "q";
    } else got.lineEnd = got.typed = got.undone = "skipped";
    return Object.values(got).every((x) => x === true || x === "skipped") || JSON.stringify({ W, got });
  }, { after: [STEP.pages] });

  await check("A double-click next to a dotted page line selects the word there, a triple-click the paragraph, as everywhere else: on the line above it, the line below, the dotted line itself and its gap (the nearer line's word)", async () => {
    if (!(await realKeys([]))) return true;   // (real clicks: on a Mac)
    const el = await midMark();
    if (!el) return "no page starts inside a paragraph";
    el.scrollIntoView({ block: "center" });
    await wait(250);
    const W = v.posAtDOM(el, 0), r = el.getBoundingClientRect(), far = Math.max(1, W - 2000);
    const para = v.state.doc.resolve(W);
    const pFrom = para.start(), pTo = para.end();
    // (a click as a person makes it: a press counted 1, then 2, then 3, at the same spot)
    const multi = async (x, y, n) => {
      parkAt(far);
      await wait(30);
      await clickAt(x, y, { clicks: n, series: true });
      await wait(150);
      const s = v.state.selection;
      return { s, text: v.state.doc.textBetween(s.from, s.to) };
    };
    const word = (got) => !got.s.empty && /^[A-Za-z]+\s?$/.test(got.text);
    const whole = (got) => got.s.from <= pFrom + 1 && got.s.to >= pTo - 1;
    const middle = (pos, side) => { const c = v.coordsAtPos(pos, side); return [c.left + 1, (c.top + c.bottom) / 2]; };
    const got = {}, seen = {};
    // The line above: a word near its end; the line below: its first word
    const [ax, ay] = middle(W - 3, -1), [bx, by] = middle(W + 2, 1);
    for (const [name, x, y] of [["above", ax, ay], ["below", bx, by], ["onLine", r.left + 200, (r.top + r.bottom) / 2], ["gapBelow", bx, r.bottom + 1.5]]) {
      const two = await multi(x, y, 2), three = await multi(x, y, 3);
      got[`${name}2`] = word(two);
      got[`${name}3`] = whole(three);
      seen[name] = [two.text.slice(0, 30), three.s.from, three.s.to];
    }
    parkAt(W + 1);
    return Object.values(got).every(Boolean) || JSON.stringify({ W, para: [pFrom, pTo], got, seen });
  }, { after: [STEP.pages] });

  await check("↑ and ↓ next to a dotted page line go to the very next line of text (WebKit's own skipped the line just above it), and → from the end of the line above shows the cursor at that line's end", async () => {
    if (!(await realKeys([]))) return true;
    const el = await midMark();
    if (!el) return "no page starts inside a paragraph";
    el.scrollIntoView({ block: "center" });
    await wait(200);
    const W = v.posAtDOM(el, 0), upper = lineTop(W - 1), lower = lineTop(W + 1, -1);
    const got = {};
    // From the start of the line below: ↑ to the line above, ↓ back
    parkAt(W);
    v.focus();
    await wait(50);
    await realKeys([["key", "up"]]);
    await wait(120);
    let h = v.state.selection.head;
    got.up = (h < W && lineTop(h) === upper) || (h === W && leanNow() === W);
    await realKeys([["key", "down"]]);
    await wait(120);
    h = v.state.selection.head;
    got.down = h >= W && leanNow() == null && lineTop(h === W ? W + 1 : h, h === W ? -1 : 1) === lower;
    // From the line above that one: ↓ to the line just above the mark
    let above = W - 1;
    while (above > 1 && lineTop(above) === upper) above--;
    parkAt(above - 3);
    await wait(50);
    await realKeys([["key", "down"]]);
    await wait(120);
    h = v.state.selection.head;
    got.downToUpper = (h < W && lineTop(h) === upper) || (h === W && leanNow() === W);
    // → from the last letter of the line above: its end, drawn before the mark
    parkAt(W - 1);
    await wait(50);
    await realKeys([["key", "right"]]);
    await wait(150);
    got.right = v.state.selection.head === W && leanNow() === W && browserLean(v) === true;
    await realKeys([["key", "right"]]);
    await wait(150);
    got.rightAgain = v.state.selection.head === W + 1 && leanNow() == null;
    return Object.values(got).every(Boolean) || JSON.stringify({ W, upper, lower, got });
  }, { after: [STEP.pages] });

  await check("Typing at a dotted page line leaves the text where it is (no scroll anchoring: WebKit's moved it by hundreds of pixels)", async () => {
    if (!(await realKeys([]))) return true;
    const el = await midMark();
    if (!el) return "no page starts inside a paragraph";
    el.scrollIntoView({ block: "center" });
    await wait(200);
    const W = v.posAtDOM(el, 0);
    const moves = [];
    for (const at of [W, W - 1, W + 1]) {
      parkAt(at);
      v.focus();
      await wait(100);
      const top0 = app.scroller.scrollTop, y0 = v.coordsAtPos(v.state.selection.head).top;
      await realKeys([["key", "k"]]);
      await wait(200);
      moves.push(Math.round(app.scroller.scrollTop - top0), Math.round(v.coordsAtPos(v.state.selection.head).top - y0));
      await realKeys([["key", "backspace"]]);
      await wait(100);
    }
    const style = getComputedStyle(app.scroller).overflowAnchor;
    return (style === "none" && moves.every((d) => Math.abs(d) <= 30)) || JSON.stringify({ style, moves });
  }, { after: [STEP.pages] });

  await check("Two spaces at the end of a line: → steps between them one at a time, each place inside the column (not out in the margin, where the cursor couldn't be seen or clicked)", async () => {
    const style = getComputedStyle(v.dom).whiteSpace;
    // A line's end: a space with the next letter on the line below; a second space put there
    const para = longPara(), from = para.pos + 1, to = para.pos + para.n.nodeSize - 1;
    let end = null;
    for (let q = from + 5; q < to - 2 && end === null; q++)
      if (v.state.doc.textBetween(q - 1, q) === " " && v.coordsAtPos(q + 1).top > v.coordsAtPos(q - 1).top + 3) end = q;
    if (end === null) return "no line end found";
    v.dispatch(v.state.tr.insertText(" ", end));
    await wait(80);
    const word = end - 1, right = v.dom.getBoundingClientRect().right - parseFloat(getComputedStyle(v.dom).paddingRight);
    const inside = [word, word + 1, word + 2].every((q) => v.coordsAtPos(q).left <= right + 1);
    let steps = "skipped";
    if (await realKeys([])) {
      parkAt(word);
      v.focus();
      const seen = [];
      for (let i = 0; i < 3; i++) { await realKeys([["key", "right"]]); await wait(80); seen.push(v.state.selection.head - word); }
      steps = seen.join(",") === "1,2,3" || seen.join(",");
    }
    v.dispatch(v.state.tr.delete(end, end + 1));
    return (style === "break-spaces" && inside && (steps === true || steps === "skipped")) || JSON.stringify({ style, inside, steps });
  }, { after: [STEP.pages] });

  await check("After ⌘C, a click with ⌘ still held only places the cursor (it used to select the whole sentence, which the paste then replaced); ⌘ pressed again, ⌘-click selects the sentence", async () => {
    if (!(await realKeys([]))) return true;
    const para = longPara();
    // (the spot clicked in the middle of the window: centring the paragraph put it above the window
    // when the paragraph was pages long, and the clicks missed the text: 27 Nov 2026)
    const box = app.scroller.getBoundingClientRect();
    app.scroller.scrollTop += v.coordsAtPos(para.pos + 1 + 120).top - (box.top + app.scroller.clientHeight / 2);
    await wait(200);
    const a = para.pos + 1 + 20;
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, a, a + 9)));
    v.focus();
    await realKeys([["cmd", true], ["key", "c"]]);
    await wait(100);
    const spot = v.coordsAtPos(para.pos + 1 + 120);
    await call("selftest_click", spot.left + 1, (spot.top + spot.bottom) / 2, true, 1, null, null, false, true);
    await wait(150);
    const held = v.state.selection;
    await realKeys([["cmd", false]]);
    await wait(200);
    const plain = held.empty && Math.abs(held.head - (para.pos + 1 + 120)) <= 1;
    // ⌘ pressed for the click: the sentence
    const seen = [];
    const note = (e) => seen.push(`${e.type}:${e.key || ""}:${e.metaKey ? "⌘" : ""}`);
    for (const t of ["keydown", "keyup", "mousedown", "mouseup"]) window.addEventListener(t, note, true);
    await clickAt(spot.left + 1, (spot.top + spot.bottom) / 2, { command: true });
    await wait(250);
    for (const t of ["keydown", "keyup", "mousedown", "mouseup"]) window.removeEventListener(t, note, true);
    const sentence = v.state.selection;
    const picked = !sentence.empty && /[.!?]\s*$/.test(v.state.doc.textBetween(sentence.from, sentence.to));
    return (plain && picked) || JSON.stringify({ plain, held: [held.from, held.to], picked, sel: [sentence.from, sentence.to], seen, text: v.state.doc.textBetween(sentence.from, sentence.to).slice(0, 60) });
  }, { after: [STEP.pages] });

  await check("pages and figure pictures asked for many at once all arrive (PDFium used by one thread at a time, nothing left for the garbage collector)", async () => {
    const res = app.lastRender, fig = findNode(N.figure);
    const urls = [];
    for (let k = 0; k < 3; k++) for (let i = 0; i < res.pages.length; i++) urls.push(pageUrl(app.docId, res.rev, i, 0.31 + k * 0.07 + i * 0.01));
    if (fig) for (let k = 0; k < 8; k++) urls.push(assetUrl(app.docId, fig.n.attrs.asset, fig.n.attrs.page || 1, 0.5 + k * 0.13));
    const got = await Promise.all(urls.map((u) => fetch(u).then((r) => r.ok && /^image\//.test(r.headers.get("Content-Type") || ""), () => false)));
    const bad = got.filter((ok) => !ok).length;
    return (urls.length >= 17 && bad === 0) || JSON.stringify({ n: urls.length, bad, figure: !!fig });
  }, { after: [STEP.figure, STEP.pages] });

  await check("a figure file that can't be read shows as missing (not found), and pictures go on arriving", async () => {
    const name = await call("selftest_unreadable_figure", app.docId);
    const codes = await Promise.all([1, 2, 3].map((k) => fetch(assetUrl(app.docId, name, 1, k)).then((r) => r.status, () => 0)));
    const after = await fetch(pageUrl(app.docId, app.lastRender.rev, 0, 0.4)).then((r) => r.ok, () => false);
    return (codes.every((c) => c === 404) && after) || JSON.stringify({ codes, after });
  }, { after: [STEP.pages] });

  await check("the PDF reader stopped while drawing: prose goes on, and pages and figure pictures still arrive", async () => {
    const res = app.lastRender, fig = findNode(N.figure);
    const urls = res.pages.map((_, i) => pageUrl(app.docId, res.rev, i, 0.53 + i * 0.01));
    if (fig) for (let k = 0; k < 3; k++) urls.push(assetUrl(app.docId, fig.n.attrs.asset, fig.n.attrs.page || 1, 0.61 + k * 0.11));
    const before = await call("selftest_pdf_helper", false);
    const asked = urls.map((u) => fetch(u).then((r) => r.ok && /^image\//.test(r.headers.get("Content-Type") || ""), () => false));
    await call("selftest_pdf_helper", true);
    const got = await Promise.all(asked);
    const next = await fetch(pageUrl(app.docId, res.rev, 0, 0.71)).then((r) => r.ok, () => false);
    const after = await call("selftest_pdf_helper", false);
    const bad = got.filter((ok) => !ok).length;
    return (before && after && after !== before && bad === 0 && next) || JSON.stringify({ before, after, bad, next, n: urls.length });
  }, { after: [STEP.figure, STEP.pages] });

  await check("Print Layout shows sheets; Pages Beside shows dotted lines, with its pages shown or hidden", async () => {
    await app.setView({ layout: "print" });
    await wait(120);
    const sheets = document.querySelectorAll(".pb-print").length;
    // (Pages Beside with the pages hidden, what Draft gave: the dotted lines, no sheets)
    await app.setView({ layout: "beside", pagesHidden: true });
    await wait(120);
    const dotted = document.querySelectorAll(".pb-draft").length;
    const hidden = document.body.classList.contains("beside-hidden") && !document.querySelector(".pb-print");
    // (and with them shown: the same dotted lines, no sheets; back to Print Layout from it)
    await app.setView({ layout: "beside", pagesHidden: false });
    await wait(120);
    const beside = document.querySelectorAll(".pb-draft").length === app.pageCount - 1 && !document.querySelector(".pb-print") && document.body.classList.contains("layout-beside") && hidden;
    app.run("viewPrint");
    await wait(300);
    const back = document.body.classList.contains("layout-print") && !document.body.classList.contains("layout-beside") && app.prefs.view.layout === "print";
    await app.setView({ layout: "print" });
    // (several pages, so there are sheets and dotted lines to count: the pages made by STEP.pages)
    return (app.pageCount >= 2 && sheets === app.pageCount - 1 && dotted === app.pageCount - 1 && beside && back) || JSON.stringify({ sheets, dotted, beside, back, pages: app.pageCount });
   }, { after: [STEP.pages] });

  await check("Pages Beside: dragging the divider resizes the pages (remembered as a share of the window, kept when the window is resized), a double-click puts back 45%, ← and → on it too; the text isn't laid out again until the divider is let go, then the typing column fits beside the pages and their pictures come at the pane's size", async () => {
    await app.setView({ layout: "beside", pagesFraction: 0.45 });
    await wait(400);
    const pane = document.getElementById("preview"), main = document.getElementById("main"), div = document.getElementById("pages-divider");
    const r = {};
    const at = () => div.getBoundingClientRect();
    // (while dragging, the text stays exactly as it was: its column's width and place, the room
    // beside it; only the pages and the divider move, laid out for the text once, when let go)
    const textNow = () => `${v.dom.offsetWidth}|${app.el.page.style.getPropertyValue("--beside-w")}|${app.scroller.clientWidth}|${Math.round(app.el.page.getBoundingClientRect().left)}`;
    // (the self-test's window is hidden and draws no frames: the drag's frames are run as tasks)
    const raf = window.requestAnimationFrame, caf = window.cancelAnimationFrame;
    const frames = (on) => {
      window.requestAnimationFrame = on ? (f) => setTimeout(() => f(performance.now()), 0) : raf;
      window.cancelAnimationFrame = on ? (id) => clearTimeout(id) : caf;
    };
    r.still = true;
    r.live = true;
    const drag = async (dx) => {
      const d = at(), x = d.left + d.width / 2, y = d.top + d.height / 2;
      const text0 = textNow(), pane0 = pane.offsetWidth, cols = new Set(), panes = new Set();
      frames(true);
      try {
        div.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 7 }));
        for (let k = 1; k <= 4; k++) {
          window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x + (dx * k) / 4, clientY: y, pointerId: 7 }));
          await wait(30);
          cols.add(textNow()); panes.add(pane.offsetWidth);
        }
      } finally { frames(false); }
      r.still = r.still && cols.size === 1 && cols.has(text0);
      if (!r.still && !r.stillWhy) r.stillWhy = { text0, during: [...cols] };
      // (the pages follow the pointer as it goes)
      r.live = r.live && [...panes].some((w) => w !== pane0);
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: x + dx, clientY: y, pointerId: 7 }));
      await wait(500);
    };
    const w0 = pane.offsetWidth;
    // 1. Dragged 120 px left: the pages 120 px wider (as far as the text's room allows), remembered
    await app.setView({ navigation: false });
    await wait(300);
    const wa = pane.offsetWidth;
    pane.scrollTop = 0;
    await drag(-120);
    const w1 = pane.offsetWidth;
    const saved = (await call("prefs_get")).view.pagesFraction;
    // (120 px, or as far as the text's room goes: with a scroll bar beside the text, Windows' and
    // Linux's, a little less)
    const most = main.clientWidth - app.beside.fixedWidth() - textRoomPx(app.beside.comments());
    r.drag = Math.abs(w1 - Math.min(wa + 120, most)) <= 3 && Math.abs(app.prefs.view.pagesFraction - w1 / main.clientWidth) < 0.003 && Math.abs(saved - app.prefs.view.pagesFraction) < 1e-6;
    // (and the typing column fits beside them: nothing to scroll sideways)
    r.column = app.scroller.scrollWidth <= app.scroller.clientWidth + 1 && v.dom.offsetWidth >= 400;
    const columnWhy = { sw: app.scroller.scrollWidth, cw: app.scroller.clientWidth, ow: app.scroller.offsetWidth, z: app.zoomNow(),
      bw: app.el.page.style.getPropertyValue("--beside-w"), ml: app.el.page.style.getPropertyValue("--beside-ml"),
      page: Math.round(app.el.page.getBoundingClientRect().right), holder: app.el.page.parentElement.scrollWidth,
      comments: document.getElementById("comments")?.getBoundingClientRect().right, sc: Math.round(app.scroller.getBoundingClientRect().right) };
    // (the pictures in view asked for at the pane's size)
    await wait(600);
    const box = pane.querySelector(".preview-page");
    const want = pictureScale(box.clientWidth * (window.devicePixelRatio || 1) / (app.lastRender.pages[0].w / 25.4 * 72));
    r.sized = box.dataset.scale === String(want) && (box.querySelector("img").getAttribute("src") || "").includes(`scale=${want.toFixed(2)}`);
    // 2. The window narrower: the same share
    main.style.width = "1700px";
    app.equalize();   // (as a resize does, a frame later: layoutSoon)
    await wait(200);
    r.window = Math.abs(pane.offsetWidth - Math.round(app.prefs.view.pagesFraction * main.clientWidth)) <= 2;
    main.style.width = "";
    app.equalize();
    await wait(200);
    // 3. A double-click: back to 45%
    div.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await wait(400);
    r.reset = app.prefs.view.pagesFraction === 0.45 && (await call("prefs_get")).view.pagesFraction === 0.45 && Math.abs(pane.offsetWidth - Math.round(0.45 * main.clientWidth)) <= 2;
    // 4. Keys: ← wider, → narrower
    div.focus();
    div.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    await wait(300);
    r.keys = app.prefs.view.pagesFraction === 0.47;
    div.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await wait(300);
    r.keys = r.keys && app.prefs.view.pagesFraction === 0.45;
    // 5. The text's room kept: dragged right a little past the least width the pages stop at 240 px
    // (to the window's edge hides them: the next check); far left, the column at about 420
    await drag(pane.offsetWidth - 200);
    r.least = pane.offsetWidth === 240 && !document.body.classList.contains("beside-hidden");
    await drag(-3000);
    r.most = v.dom.offsetWidth >= 418;
    // 6. The pages' own zoom: ⌘-scroll over the pages zooms them, not the text
    div.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await wait(300);
    const zText = app.zoomNow(), bw = pane.querySelector(".preview-page").offsetWidth, pr = pane.getBoundingClientRect();
    pane.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, metaKey: true, deltaY: -50, clientX: pr.left + 100, clientY: pr.top + 200 }));
    await wait(450);
    r.paneZoom = pane.querySelector(".preview-page").offsetWidth > bw * 1.3 && app.zoomNow() === zText;
    // (a pinch over the pages, as WebKit sends it: smaller again)
    const gesture = (type, scale) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(e, { scale: { value: scale }, clientX: { value: pr.left + 100 }, clientY: { value: pr.top + 200 } });
      pane.dispatchEvent(e);
    };
    const bz = pane.querySelector(".preview-page").offsetWidth;
    gesture("gesturestart", 1); gesture("gesturechange", 0.5); gesture("gestureend", 0.5);
    await wait(200);
    r.pinch = Math.abs(pane.querySelector(".preview-page").offsetWidth - bz * 0.5) <= 3 && app.zoomNow() === zText;
    pane.querySelector(".pz-fit").click();
    await wait(200);
    r.fit = Math.abs(pane.querySelector(".preview-page").offsetWidth - bw) <= 1;
    await app.setView({ navigation: true });
    const { stillWhy, ...must } = r;
    return Object.values(must).every(Boolean) || JSON.stringify({ ...r, w0, wa, w1, frac: app.prefs.view.pagesFraction, pane: pane.offsetWidth, main: main.clientWidth, text: v.dom.offsetWidth, columnWhy });
  });

  await check("Pages Beside: the pages hide and show three ways, the text then having the window with its dotted page marks: the divider dragged to the window's edge (dragged out again, or double-clicked, shows them), the arrow at the divider's top, level with the pages' buttons (Return and Space too), and View ▸ Typeset Pages, which stays in Pages Beside; remembered, at the width remembered; the column as near the window's middle as the pages leave room for (in it with them hidden)", async () => {
    await app.setView({ layout: "beside", pagesFraction: 0.4, pagesHidden: false, navigation: false });
    await wait(400);
    const b = document.body.classList, pane = document.getElementById("preview"), main = document.getElementById("main"), div = document.getElementById("pages-divider");
    const arrow = div.querySelector(".pd-toggle");
    const r = {};
    const hidden = () => b.contains("beside-hidden") && getComputedStyle(pane).display === "none" && app.prefs.view.layout === "beside" && b.contains("layout-beside");
    const shownAt = (f) => !b.contains("beside-hidden") && pane.offsetWidth > 0 && Math.abs(pane.offsetWidth - Math.round(f * main.clientWidth)) <= 3;
    const saved = async () => (await call("prefs_get")).view;
    const ticked = () => app.menuSpec().find((m) => m.title === "View").items.find((i) => i.title === "Typeset Pages").check;
    const ribbonOn = () => app.ribbonTabs().find((t) => t.id === "view").groups.find((g) => g.name === "Show").items.find((i) => i.label === "Typeset Pages").active();
    const raf = window.requestAnimationFrame, caf = window.cancelAnimationFrame;
    const frames = (on) => {
      window.requestAnimationFrame = on ? (f) => setTimeout(() => f(performance.now()), 0) : raf;
      window.cancelAnimationFrame = on ? (id) => clearTimeout(id) : caf;
    };
    // (the divider dragged from its middle to x, its frames run as tasks: the self-test's window draws none)
    const drag = async (toX) => {
      const d = div.getBoundingClientRect(), x = d.left + d.width / 2, y = d.top + d.height / 2;
      frames(true);
      try {
        div.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 8 }));
        for (let k = 1; k <= 4; k++) {
          window.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: x + ((toX - x) * k) / 4, clientY: y, pointerId: 8 }));
          await wait(30);
        }
      } finally { frames(false); }
      window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: toX, clientY: y, pointerId: 8 }));
      await wait(500);
    };
    r.start = shownAt(0.4) && arrow.textContent === "›" && ticked() && ribbonOn();
    // (the arrow at the divider's top, level with the pages' bar of − Fit Width +, clear of its buttons
    // and the pages; the grip alone in the middle)
    const a0 = arrow.getBoundingClientRect(), bar = pane.querySelector(".preview-bar"), bb = bar.getBoundingClientRect();
    const btn = bar.querySelector("button").getBoundingClientRect(), grip = div.querySelector(".pd-grip").getBoundingClientRect(), dv = div.getBoundingClientRect();
    r.arrowTop = (Math.abs(a0.top + a0.height / 2 - (btn.top + btn.height / 2)) <= 1 && a0.bottom <= bb.bottom && a0.right <= btn.left
      && a0.right <= pane.querySelector(".preview-page").getBoundingClientRect().left && a0.bottom < grip.top - 40
      && Math.abs(grip.top + grip.height / 2 - (dv.top + dv.height / 2)) <= 1) || JSON.stringify({ a0, btn, bb, grip });
    const col0 = v.dom.offsetWidth, edge = main.getBoundingClientRect().right;
    // 1. Dragged to the window's right edge: hidden; the width remembered unchanged
    await drag(edge - 2);
    let sv = await saved();
    r.dragHide = hidden() && app.prefs.view.pagesHidden === true && sv.pagesHidden === true && sv.pagesFraction === 0.4;
    // (the divider a thin strip at the edge, its arrow ‹; Typeset Pages unticked)
    const d = div.getBoundingClientRect();
    r.strip = Math.abs(d.right - edge) <= 1 && d.width <= 16 && arrow.textContent === "‹" && arrow.title.startsWith("Show the pages") && !ticked() && !ribbonOn();
    // (its arrow at the top of the strip, at the same height as with the pages shown)
    const a1 = arrow.getBoundingClientRect();
    r.stripArrow = (Math.abs(a1.top - a0.top) <= 1 && a1.left >= d.left - 1 && a1.right <= d.right + 1) || JSON.stringify({ a0, a1, d });
    // (the text has the window: as wide as it less the strip (and, over the glass, the glass left of
    // it), its dotted page marks, nothing to scroll sideways)
    r.fills = app.scroller.offsetWidth >= main.clientWidth - d.width - (parseFloat(getComputedStyle(main).paddingLeft) || 0) - 1 && document.querySelectorAll(".pb-draft").length === app.pageCount - 1
      && !document.querySelector(".pb-print") && app.scroller.scrollWidth <= app.scroller.clientWidth + 1 && v.dom.offsetWidth >= col0;
    // (and in the window's middle: hidden pages leave the column centred on screen, comments or not)
    const mid = () => { const m = main.getBoundingClientRect(); return m.left + m.width / 2; };
    const colBox = () => app.el.page.getBoundingClientRect();
    r.centred = Math.abs(colBox().left + colBox().width / 2 - mid()) <= 2;
    // 2. Dragged out again, 500 px: shown at that width, remembered
    await drag(d.left + d.width / 2 - 500);
    sv = await saved();
    r.dragShow = !b.contains("beside-hidden") && Math.abs(pane.offsetWidth - 500) <= 12 && app.prefs.view.pagesHidden === false && sv.pagesHidden === false
      && Math.abs(sv.pagesFraction - pane.offsetWidth / main.clientWidth) < 0.01 && arrow.textContent === "›";
    // (the column as near the window's middle as it fits: where columnLeft puts it, at 40%, 20% and 60%;
    // the comment cards, when shown, just right of it)
    const placed = () => {
      const sc = app.scroller.getBoundingClientRect(), cs = getComputedStyle(app.el.page.parentElement), c = colBox();
      const want = columnLeft({ center: mid() - sc.left, paneWidth: app.scroller.clientWidth, col: c.width, padL: parseFloat(cs.paddingLeft), padR: parseFloat(cs.paddingRight) });
      const cards = document.getElementById("comments"), cb = cards.getBoundingClientRect();
      // (the comments' column starts at the column's right edge, its cards 12 px in, at the zoom: app.css #comments)
      const hug = getComputedStyle(cards).display === "none" || cb.width === 0 || Math.abs(cb.left - c.right) <= 2;
      return Math.abs(c.left - sc.left - want) <= 2 && c.right <= pane.getBoundingClientRect().left && hug;
    };
    r.placed = [];
    for (const f of [0.4, 0.2, 0.6]) {
      await app.setView({ pagesFraction: f });
      await wait(300);
      r.placed.push(placed());
    }
    r.placed = r.placed.every(Boolean) || r.placed.join(",");
    await app.setView({ pagesFraction: 0.4 });
    await wait(300);
    // 3. Hidden by dragging, then a double-click on the strip: shown at the width remembered (40%)
    await drag(edge - 2);
    const hid3 = hidden();
    div.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    await wait(400);
    r.dblclick = hid3 && shownAt(0.4) && (await saved()).pagesHidden === false;
    // 4. The arrow: a click hides; Return on it shows; Space hides; a click shows (remembered each time)
    arrow.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    await wait(400);
    r.arrowHide = hidden() && (await saved()).pagesHidden === true;
    arrow.focus();
    arrow.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await wait(400);
    r.arrowReturn = shownAt(0.4) && (await saved()).pagesHidden === false && app.prefs.view.pagesFraction === 0.4;   // (not the divider's Return: the usual 45%)
    arrow.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }));
    await wait(400);
    r.arrowSpace = hidden();
    arrow.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
    await wait(400);
    r.arrowShow = shownAt(0.4);
    // (a click on the arrow is not a drag: nothing else changed)
    r.arrowNoDrag = !b.contains("beside-dragging") && !document.querySelector(".beside-shield");
    // 5. View ▸ Typeset Pages: hides them and stays in Pages Beside; again: shown
    app.run("togglePages");
    await wait(400);
    r.menuHide = hidden() && !ticked() && (await saved()).layout === "beside" && (await saved()).pagesHidden === true;
    // (the divider's keys with them hidden: ← shows them)
    div.focus();
    div.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    await wait(400);
    r.keyShow = shownAt(0.4);
    app.run("togglePages");
    await wait(300);
    app.run("togglePages");
    await wait(400);
    r.menuShow = shownAt(0.4) && ticked() && ribbonOn() && app.prefs.view.layout === "beside";
    await app.setView({ pagesFraction: 0.45, navigation: true });
    await wait(200);
    return Object.values(r).every((x) => x === true) || JSON.stringify({ ...r, pane: pane.offsetWidth, main: main.clientWidth, frac: app.prefs.view.pagesFraction, cls: document.body.className });
   }, { after: [STEP.pages] });

  await check("A view saved as Draft opens in Pages Beside with the pages hidden (the same clean column, its dotted page marks), and says so once", async () => {
    const r = {};
    // What prefs saved as Draft open as (api.py, nothing read or written): before Pages Beside came and since
    const old = await call("selftest_view_moved", { layout: "draft", pagesFraction: 0.35 });
    const since = await call("selftest_view_moved", { layout: "draft", layoutVersion: 2, pagesFraction: 0.35 });
    r.prefs = [old, since].every((x) => x.layout === "beside" && x.pagesHidden === true && x.pagesFraction === 0.35 && x.draftMoved === true);
    r.print = (await call("selftest_view_moved", { layout: "print", layoutVersion: 2 })).layout === "print";
    // This window opened with them: Pages Beside, the pages hidden, Draft nowhere
    const keep = app.prefs;
    let said = [];   // (what the status bar said: in the detail when it isn't once)
    try {
      app.prefs = { ...keep, view: { ...keep.view, ...since } };
      app.applyView();
      await wait(300);
      const b = document.body.classList;
      const menu = app.menuSpec().find((m) => m.title === "View").items;
      r.view = b.contains("layout-beside") && b.contains("beside-hidden") && !b.contains("layout-print") && getComputedStyle(document.getElementById("preview")).display === "none"
        && menu.find((i) => i.title === "Pages Beside").check && !menu.find((i) => i.title === "Typeset Pages").check && document.querySelectorAll(".pb-draft").length === app.pageCount - 1;
      // (a view still saying "draft" in this window, Python's move not made: the same)
      app.prefs = { ...keep, view: { ...keep.view, layout: "draft", pagesHidden: false } };
      app.applyView();
      await wait(200);
      r.js = b.contains("layout-beside") && b.contains("beside-hidden") && app.layoutNow() === "beside";
      // (the status bar says so, once)
      app.prefs = { ...keep, besideHint: true, view: { ...keep.view, ...since } };
      app.besideHinted = false;
      await wait(700);   // (a new prose's own first hint, 600 ms after it opens, said before these are counted: run alone, it was)
      const flashed = []; said = flashed;
      const flash = app.flash;
      app.flash = (msg, ...rest) => { flashed.push(msg); return flash.call(app, msg, ...rest); };
      try { app.besideHint(); await wait(800); app.besideHint(); await wait(700); } finally { app.flash = flash; }
      r.hint = flashed.length === 1 && /^Draft is now Pages Beside with the pages hidden/.test(flashed[0]) && /arrow/.test(flashed[0]) && app.prefs.view.draftMoved === false;
    } finally {
      app.prefs = keep;
      await app.setView({ layout: "beside", pagesHidden: false, draftMoved: false });
      await wait(200);
    }
    r.back = !document.body.classList.contains("beside-hidden");
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, said, old, since });
  }, { after: [STEP.pages] });

  await check("Pages Beside: the cursor's page is marked in the pages and brought into view (page 3's text: page 3); scrolling the text marks the page at its top; pages scrolled by hand stay put until the text is typed in or clicked; clicking a page goes there", async () => {
    await app.setView({ layout: "beside", pagesFraction: 0.45 });
    await app.render();
    await wait(400);
    const pane = document.getElementById("preview");
    const r = {};
    const { starts } = pagesKey.getState(v.state);
    const startOf = (page) => (starts.find((x) => x.page === page) || {}).pos;
    if (app.pageCount < 4 || startOf(3) == null) return JSON.stringify({ pages: app.pageCount });
    const marked = () => Number(pane.querySelector(".preview-page.current")?.dataset.index ?? -1) + 1;
    const shown = (page) => { const b = pane.querySelectorAll(".preview-page")[page - 1].getBoundingClientRect(), p = pane.getBoundingClientRect(); return b.bottom > p.top + 40 && b.top < p.bottom - 40; };
    // (the cursor put there and the text scrolled to it, as clicking there would leave it)
    const cursorTo = (pos) => {
      v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(pos))));
      const c = v.coordsAtPos(v.state.selection.from), sr = app.scroller.getBoundingClientRect();
      if (c.top < sr.top + 40 || c.bottom > sr.bottom - 40) app.scroller.scrollTop += c.top - sr.top - 120;
    };
    // 1. The cursor into page 3's text
    app.jumpedTo = null;
    pane.scrollTop = 0;
    v.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift", bubbles: true }));   // (as when typing: the pages follow again)
    cursorTo(startOf(3) + 20);
    await wait(900);
    r.page3 = marked() === 3 && shown(3);
    // 2. The text scrolled by hand to its top: page 1
    app.scroller.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -400 }));
    app.scroller.scrollTop = 0;
    await wait(900);
    r.scrolled = marked() === 1 && shown(1);
    // 3. The pages scrolled by hand to the end: the cursor moved (page 2) leaves them there
    pane.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 400 }));
    pane.scrollTop = pane.scrollHeight;
    await wait(200);
    const end = pane.scrollTop;
    cursorTo(startOf(2) + 20);
    await wait(900);
    r.held = marked() === 2 && Math.abs(pane.scrollTop - end) < 2;
    // ...until the text is typed in: page 2 brought back into view
    v.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    cursorTo(startOf(2) + 21);
    await wait(900);
    r.released = marked() === 2 && shown(2) && pane.scrollTop < end;
    // 4. A page clicked (its margin): the text goes to that page's top, the page marked
    app.scroller.scrollTop = 0;
    const box = pane.querySelectorAll(".preview-page")[3];
    box.scrollIntoView({ block: "start" });
    await wait(300);
    const br = box.getBoundingClientRect();
    box.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: br.left + br.width * 0.02, clientY: br.top + br.height * 0.5 }));
    for (let i = 0; i < 40 && !(app.jumpedTo && app.jumpedTo.page === 4); i++) await wait(50);
    await wait(500);
    r.click = !!app.jumpedTo && app.jumpedTo.page === 4 && marked() === 4 && app.scroller.scrollTop > 0;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, marked: marked(), pages: app.pageCount, top: pane.scrollTop });
  }, { after: [STEP.pages] });

  await check("Pages Beside: typing is as quick with the pages shown as with them hidden (the pages kept in step cost nothing per key)", async () => {
    const slow = [];   // (each key: the pages shown or hidden, ms, typesetting under way)
    const per = async (layout) => {
      await app.setView({ layout: "beside", pagesHidden: layout === "hidden" });
      await app.render();   // (the pages typeset first: none arriving part-way through)
      const { starts } = pagesKey.getState(v.state);
      const at = (starts.find((x) => x.page === 2) || { pos: 5 }).pos + 10;
      v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(at))).scrollIntoView());
      // (and settled: the app's own redraws done, and with the pages shown, their pictures in view
      // arrived, so what the keys are timed against is typing, not pictures still coming in)
      await appSettled();
      const pane = document.getElementById("preview");
      const inView = () => { const pr = pane.getBoundingClientRect(); return [...pane.querySelectorAll(".preview-page img")].filter((img) => { const b = img.getBoundingClientRect(); return b.width > 0 && b.bottom > pr.top && b.top < pr.bottom; }); };
      for (let i = 0; i < 400 && layout === "beside" && inView().some((img) => !img.getAttribute("src") || !img.complete); i++) await wait(25);
      await Promise.race([Promise.all(inView().map((img) => img.decode?.().catch(() => {}))), wait(5000)]);   // (and decoded)
      const times = [];
      // (60 keys at about 80 words a minute: the pages are typeset again part-way, as when typing)
      for (let i = 0; i < 60; i++) {
        const t = performance.now();
        v.dispatch(v.state.tr.insertText("x"));
        void v.dom.offsetHeight;   // (laid out, as the next frame would)
        v.coordsAtPos(v.state.selection.from);
        times.push(performance.now() - t);
        slow.push([layout, Math.round(performance.now() - t), app.rendering ? 1 : 0]);
        await wait(12);
      }
      await app.render();
      v.dispatch(v.state.tr.delete(v.state.selection.from - 60, v.state.selection.from));
      times.sort((a, b) => a - b);
      return { median: times[30], p90: times[54] };
    };
    // (twice each, in turn; each one's best)
    const runs = { hidden: [], beside: [] };
    for (const layout of ["beside", "hidden", "beside", "hidden"]) runs[layout].push(await per(layout));
    const best = (xs) => ({ median: Math.min(...xs.map((x) => x.median)), p90: Math.min(...xs.map((x) => x.p90)) });
    const hidden = best(runs.hidden), beside = best(runs.beside);   // (hidden: the clean column alone, as Draft gave it)
    await app.setView({ layout: "print", pagesHidden: false });
    const ok = beside.median <= hidden.median * 1.5 + 4 && beside.p90 <= hidden.p90 * 1.5 + 8;
    return ok || JSON.stringify({ hidden, beside, slow: slow.filter((x) => x[1] > 6) });
  // (240 keys with a pause between each, the pages typeset again part-way: under 3 minutes on the CI's
  // machines, over 11 on a busy Mac with the window hidden, run alone, main as it was too, 9 Dec 2026)
  }, { after: [STEP.pages], limit: 900000 });

  await check("save and open again: the same document", async () => {
    const path = `${dir}/selftest.prose`;
    const before = v.state.doc.textContent;
    app.path = path;
    const res = await app.save(false);
    if (!res) return false;
    await app.openPath(path);
    await wait(100);
    const after = v.state.doc.textContent;
    const got = { same: after === before, comments: Object.keys(app.comments.data().comments).length, refs: app.references.length };
    if (got.same && got.comments === 1 && got.refs === 1) return true;
    let i = 0; while (i < before.length && before[i] === after[i]) i++;
    return JSON.stringify({ ...got, before: before.slice(Math.max(0, i - 30), i + 40), after: after.slice(Math.max(0, i - 30), i + 40) });
  }, { after: [STEP.comment, STEP.citation] });

  await check("a resolved comment stays resolved when its words are typed over: no highlight, no card; saved and opened again, still resolved", async () => {
    const path = app.path, id = "cresolvedmove";
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create(null, [schema.text("Clones are "), schema.text("denser", [schema.marks.comment.create({ id })]), schema.text(" in vitro.")])));
    app.comments.merge({ [id]: { thread: [{ author: "Self-test", date: "", text: "Pull the data." }], resolved: false } });
    const a = app.comments.anchors(v.state.doc).get(id);
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, a.from + 2)));
    app.comments.render();
    await wait(50);
    // 1. Resolved with its card's Resolve, then exactly its words selected and typed over
    document.querySelector(`.comment-card[data-id="${id}"] .resolve`)?.click();
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, a.from, a.to)));
    for (const ch of "more compact") { const { from, to } = v.state.selection; if (!v.someProp("handleTextInput", (f) => f(v, from, to, ch))) v.dispatch(v.state.tr.insertText(ch, from, to)); }
    app.comments.render();
    await wait(80);
    const look = () => {
      const span = document.querySelector(`.ProseMirror span.comment[data-comment-id="${id}"]`), bg = span && getComputedStyle(span).backgroundColor;
      const s = app.comments.anchors(v.state.doc).get(id);
      return { resolved: !!app.comments.threads[id]?.resolved, lit: !!bg && bg !== "rgba(0, 0, 0, 0)" && bg !== "transparent",
        card: !!document.querySelector(`.comment-card[data-id="${id}"]`), words: s ? v.state.doc.textBetween(s.from, s.to) : null };
    };
    const typed = look();
    // 2. Saved and opened again
    await app.save(false);
    await app.openPath(path);
    await wait(150);
    const reopened = look();
    // (tidied away, and saved so)
    app.comments.remove(id);
    v.dispatch(v.state.tr.delete(v.state.doc.content.size - v.state.doc.lastChild.nodeSize, v.state.doc.content.size));
    await app.save(false);
    const ok = (g) => g.resolved && !g.lit && !g.card && g.words === "more compact";
    return (ok(typed) && ok(reopened)) || JSON.stringify({ typed, reopened });
  }, { after: [STEP.saved] });

  await check("opening a document puts how long it took, step by step, in prose's log", async () => {
    const was = app.openClock.watchMs;
    app.openClock.watchMs = 300;   // (the window watched for stalls a moment, not 10 seconds)
    try {
      await app.openPath(`${dir}/selftest.prose`);
      await app.render();
      for (let i = 0; i < 60 && !(app.openClock.run && app.openClock.run.line); i++) await wait(100);
      const line = (app.openClock.run && app.openClock.run.line) || "no line";
      return /^opened “selftest” in \d+\.\d s: read [\d.]+, convert [\d.]+, editor [\d.]+, links [\d.]+, panels [\d.]+, shown [\d.]+; pages [\d.]+ s after; (no stalls|\d+ stalls?, .*)$/.test(line) || line;
    } finally {
      app.openClock.watchMs = was;
    }
  }, { after: [STEP.saved] });

  await check("exports: PDF, Word and a LaTeX package that compiles", async () => {
    const pd = docToPandoc;
    const doc = v.state.doc, settings = app.renderSettings(doc), refs = app.citedReferences(doc);
    const pdf = await call("export", app.docId, "pdf", pd(doc, app.meta), settings, refs, "selftest", `${dir}/selftest.pdf`);
    const docx = await call("export", app.docId, "docx", pd(doc, app.meta, { commentThread: (id) => app.comments.threadFor(id) }), settings, refs, "selftest", `${dir}/selftest.docx`);
    const tex = await call("export", app.docId, "latex", pd(doc, app.meta), settings, refs, "selftest", `${dir}/selftest.zip`);
    return !!pdf && !!docx && !!tex && tex.pdf === true;
  });

  await check("Word: the authors and affiliations print under the title, and come back as Document Info when opened again", async () => {
    const doc = v.state.doc, path = `${dir}/selftest-authors.docx`;
    const meta = { ...app.meta, authors: [{ given: "Ana", family: "Lopez", affiliation: "1", corresponding: true, email: "ana@example.edu" },
      { given: "Li", family: "Wei", affiliation: "1,2" }], affiliations: [{ id: "1", name: "Plant Sciences, Example University" }, { id: "2", name: "Genome Center" }] };
    const out = await call("export", app.docId, "docx", docToPandoc(doc, meta, { typedAuthorsOut: true }), { ...app.renderSettings(doc), journal: "nature" }, [], "selftest", path);
    const back = await call("import_word", path);
    const m = (back && back.pandoc.meta) || {}, text = JSON.stringify(back ? back.pandoc.blocks : []);
    const word = (x) => (x && x.c ? x.c.map((i) => i.c || " ").join("") : "");
    const got = { out: !!out, names: ((m.authors || {}).c || []).map((a) => word(a.c.family)).join(","),
      email: word(((m.authors || {}).c || [{ c: {} }])[0].c.email), affiliations: ((m.affiliations || {}).c || []).length,
      notText: !/Lopez|Example University/.test(text) };
    return (got.out && got.names === "Lopez,Wei" && got.email === "ana@example.edu" && got.affiliations === 2 && got.notText) || JSON.stringify(got);
  });

  // Word export in PNAS's printed look: a subheading run into its paragraph, the running feet, the
  // table's rules (one export, three checks)
  let pnasWord = null;
  const pnasExport = async () => {
    if (pnasWord) return pnasWord;
    const s = (t) => t.split(" ").flatMap((w, i) => (i ? [{ t: "Space" }, { t: "Str", c: w }] : [{ t: "Str", c: w }]));
    const cell = (t) => [["", [], []], { t: "AlignDefault" }, 1, 1, [{ t: "Plain", c: s(t) }]];
    const row = (cells) => [["", [], []], cells.map(cell)];
    const table = { t: "Div", c: [["tbl-orchards", [], []], [{ t: "Table", c: [["", [], []], [null, [{ t: "Plain", c: s("Orchards and their chilling.") }]],
      [[{ t: "AlignDefault" }, { t: "ColWidthDefault" }], [{ t: "AlignDefault" }, { t: "ColWidthDefault" }]],
      [["", [], []], [row(["Orchard", "Chill hours"])]], [[["", [], []], 0, [], [row(["Ashby", "620"]), row(["Lyle", "480"])]]], [["", [], []], []]] }]] };
    const pd = { "pandoc-api-version": [1, 23, 1], meta: { title: { t: "MetaInlines", c: s("Seasonal growth") } },
      blocks: [{ t: "Header", c: [1, ["", [], []], s("Results")] }, { t: "Para", c: s("Trees grew.") },
        { t: "Header", c: [2, ["", [], []], s("Growth of the trees")] }, { t: "Para", c: s("The trees grew fastest in spring.") }, table] };
    const path = `${dir}/selftest-pnas.docx`;
    const out = await call("export", app.docId, "docx", pd, { ...app.renderSettings(v.state.doc), journal: "pnas", submission: false }, [], "selftest", path);
    pnasWord = { out, path, xml: await call("selftest_word_part", path, "word/document.xml") };
    return pnasWord;
  };

  await check("Word: a PNAS subheading runs into its paragraph (Style Separator), and opens again as a heading and its paragraph", async () => {
    const w = await pnasExport();
    const head = (w.xml.match(/<w:p>(?:(?!<\/w:p>).)*Growth of the trees(?:(?!<\/w:p>).)*<\/w:p>/s) || [""])[0];
    const back = await call("import_word", w.path);
    const blocks = back ? back.pandoc.blocks : [];
    const i = blocks.findIndex((b) => b.t === "Header" && b.c[0] === 2);
    const next = i >= 0 && blocks[i + 1] && blocks[i + 1].t === "Para" ? blocks[i + 1].c : [];
    const got = { out: !!w.out, heading2: head.includes('w:val="Heading2"'), separator: head.includes("<w:specVanish/>"),
      punct: /RunInHeading2End(?:(?!<\/w:r>).)*>\.<\/w:t>/s.test(w.xml), back: i >= 0, text: next.length ? next[0].c : null };
    return (got.out && got.heading2 && got.separator && got.punct && got.back && got.text === "The") || JSON.stringify(got);
  });

  await check("Word: PNAS's running feet (its footer line, \"2 of 4\" and pnas.org on even pages) as the journal prints them, without its template's placeholders", async () => {
    const w = await pnasExport();
    const odd = await call("selftest_word_part", w.path, "word/footerProseOdd.xml");
    const even = await call("selftest_word_part", w.path, "word/footerProseEven.xml");
    const settings = await call("selftest_word_part", w.path, "word/settings.xml");
    const got = { odd: odd.includes(">PNAS") && odd.includes(" PAGE ") && odd.includes(" NUMPAGES "), even: even.includes("pnas.org"),
      evenOdd: settings.includes("<w:evenAndOddHeaders/>"), refs: /<w:footerReference w:type="even"/.test(w.xml),
      noPlaceholders: !/XX|LaTex v/.test(odd + even) };
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("Word: tables ruled as PNAS prints them (0.5 pt rules, none at the bottom, none upright)", async () => {
    const w = await pnasExport();
    const borders = (w.xml.match(/<w:tblBorders>.*?<\/w:tblBorders>/s) || [""])[0];
    const got = { top: borders.includes('<w:top w:val="single" w:sz="4"'), bottom: borders.includes('<w:bottom w:val="nil"/>'),
      upright: borders.includes('<w:insideV w:val="nil"/>'), header: /<w:tcBorders><w:bottom w:val="single" w:sz="4"/.test(w.xml) };
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("Word: a figure floats with its legend at the top or bottom of a page (one frame, the text around it), and opens again where it was typed", async () => {
    const info = await call("selftest_figure", app.docId);
    const s = (t) => t.split(" ").flatMap((w, i) => (i ? [{ t: "Space" }, { t: "Str", c: w }] : [{ t: "Str", c: w }]));
    const para = (n) => ({ t: "Para", c: s(`Paragraph ${n} of the self-test, long enough to fill a few lines of a column in the journal's Word file, as text does on a typeset page.`.repeat(3)) });
    const fig = { t: "Figure", c: [["fig-float", [], []], [null, [{ t: "Plain", c: s("Floating figure legend.") }]],
      [{ t: "Plain", c: [{ t: "Image", c: [["", [], [["width", "120mm"], ["page", "1"]]], [], [`assets/${info.asset}`, ""]] }] }]] };
    const blocks = [{ t: "Header", c: [1, ["", [], []], s("Results")] }, ...[1, 2, 3].map(para), fig, ...[4, 5, 6, 7, 8, 9].map(para)];
    const pd = { "pandoc-api-version": [1, 23, 1], meta: { title: { t: "MetaInlines", c: s("Floating figures") } }, blocks };
    const path = `${dir}/selftest-float.docx`;
    const out = await call("export", app.docId, "docx", pd, { ...app.renderSettings(v.state.doc), journal: "nature", submission: false }, [], "selftest", path);
    const xml = await call("selftest_word_part", path, "word/document.xml");
    const paras = xml.match(/<w:p\b[^>]*>(?:(?!<\/w:p>).)*<\/w:p>/gs) || [];
    const pic = paras.findIndex((p) => p.includes("CaptionedFigure"));
    const frame = (p) => ((p || "").match(/<w:framePr\b[^>]*\/>/) || [""])[0];
    const back = await call("import_word", path);
    const bl = back ? back.pandoc.blocks : [];
    const at = bl.findIndex((b) => b.t === "Figure");
    const prev = at > 0 ? JSON.stringify(bl[at - 1]) : "";
    const got = { out: !!out, framed: /w:yAlign="(top|bottom)"/.test(frame(paras[pic])) && /w:vAnchor="margin"/.test(frame(paras[pic])),
      legend: pic >= 0 && frame(paras[pic + 1]) === frame(paras[pic]) && paras[pic + 1].includes("ImageCaption"),
      back: at > 0 && prev.includes('"Paragraph"') && prev.includes('"3"') };
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("the export panel: a bar filling step by step, the step named, then Exported; Cancel leaves no file", async () => {
    const widths = [], steps = new Set();
    const p = app.exportAs("latex", `${dir}/panel.zip`);
    let dlg = null;
    for (let i = 0; i < 400; i++) {
      dlg = document.querySelector("dialog.export-panel");
      if (dlg) {
        widths.push(parseFloat(dlg.querySelector(".export-fill").style.width) || 0);
        steps.add(dlg.querySelector(".export-step").textContent.replace(/… \d+%$/, ""));
        if (dlg.classList.contains("done") || dlg.classList.contains("failed")) break;
      }
      await wait(100);
    }
    // (closing by itself, Show in Finder is in its "Saved" line; staying, it's a button beside OK)
    const closes = !!dlg && dlg.classList.contains("closes");
    const done = !!dlg && dlg.classList.contains("done") && dlg.querySelector("h2").textContent === "Exported the LaTeX package"
      && [...dlg.querySelectorAll(".dialog-buttons button")].map((b) => b.textContent).join("|") === (closes ? "OK" : `${SHOW_IN}|OK`)
      && (!closes || dlg.querySelector(".export-step").textContent === `Saved panel.zip · ${SHOW_IN}`);
    const filled = widths.length > 3 && widths.every((w, i) => !i || w >= widths[i - 1]) && widths[widths.length - 1] === 100
      && new Set(widths).size > 3;
    const named = [...steps].some((x) => x.startsWith("Checking that the LaTeX compiles"));
    dlg?.querySelector(".export-ok")?.click();
    const res = await p;
    const exported = !!res && res.pdf === true && await call("selftest_exists", `${dir}/panel.zip`);
    // Cancel during the compile check: the panel goes and nothing is written
    const p2 = app.exportAs("latex", `${dir}/cancel.zip`);
    let d2 = null;
    for (let i = 0; i < 800; i++) {
      d2 = document.querySelector("dialog.export-panel");
      if (d2 && d2.querySelector(".export-step").textContent.includes("compiles")) break;
      await wait(25);
    }
    d2?.querySelector(".export-cancel")?.click();
    const cancelled = (await p2) === null && !document.querySelector("dialog.export-panel")
      && !(await call("selftest_exists", `${dir}/cancel.zip`)) && !(await call("selftest_exists", `${dir}/cancel.zip.tmp`));
    const got = { done, filled, named, exported, cancelled };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, widths: widths.slice(-8), steps: [...steps] });
  });

  await check("The export bar closes by itself a few seconds after a successful export (held while the pointer is over it); a failed export's stays until OK", async () => {
    const r = {};
    const at = Date.now();
    const p = app.exportAs("docx", `${dir}/closes.docx`);
    let dlg = null;
    // (the panel's own sign that the export has finished, done or failed, however long a busy Mac takes: 5 minutes at most)
    for (const t0 = Date.now(); Date.now() - t0 < 300000;) { dlg = document.querySelector("dialog.export-panel"); if (dlg && (dlg.classList.contains("done") || dlg.classList.contains("failed"))) break; await wait(50); }
    const doneAt = Date.now();
    r.saved = !!dlg && dlg.classList.contains("closes") && dlg.querySelector(".export-step").textContent === `Saved closes.docx · ${SHOW_IN}`;
    // The pointer over it: still there after the countdown; then it leaves, and the bar goes
    dlg?.dispatchEvent(new MouseEvent("mouseenter"));
    await wait(5000);
    r.held = !!dlg && dlg.isConnected && !dlg.classList.contains("fading");
    dlg?.dispatchEvent(new MouseEvent("mouseleave"));
    const leftAt = Date.now();
    for (let i = 0; i < 240 && dlg && dlg.isConnected; i++) await wait(50);
    const closedIn = Date.now() - leftAt;
    r.closed = !!dlg && !dlg.isConnected && closedIn >= 3500 && closedIn <= 9000 && !document.querySelector("dialog.export-panel");
    const res = await p;
    r.result = !!res && res.path === `${dir}/closes.docx` && await call("selftest_exists", `${dir}/closes.docx`);
    // A failure (inside a file, not a folder: it can't be written): it stays, with OK
    const p2 = app.exportAs("docx", `${dir}/closes.docx/fails.docx`);
    let d2 = null;
    for (const t0 = Date.now(); Date.now() - t0 < 300000;) { d2 = document.querySelector("dialog.export-panel"); if (d2 && (d2.classList.contains("done") || d2.classList.contains("failed"))) break; await wait(50); }
    await wait(6000);
    r.stays = !!d2 && d2.isConnected && d2.classList.contains("failed") && d2.querySelector(".dialog-buttons button.primary")?.textContent === "OK";
    d2?.querySelector(".dialog-buttons button.primary")?.click();
    r.failed = (await p2) === null && !document.querySelector("dialog.export-panel");
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, exportMs: doneAt - at, closedIn, step: d2 && d2.querySelector(".export-step").textContent });
  });

  await check("Every export asks what to leave out of the figures (pictures, legends: off each time), Word also whether it's for Google Docs; a Word file without its pictures has the legends and none of them", async () => {
    const info = await call("selftest_figure", app.docId);
    const s = (t) => t.split(" ").flatMap((w, i) => (i ? [{ t: "Space" }, { t: "Str", c: w }] : [{ t: "Str", c: w }]));
    const fig = { t: "Figure", c: [["fig-leave", [], []], [null, [{ t: "Plain", c: s("Legend kept.") }]],
      [{ t: "Plain", c: [{ t: "Image", c: [["", [], [["width", "60mm"], ["page", "1"]]], [], [`assets/${info.asset}`, ""]] }] }]] };
    const pd = { "pandoc-api-version": [1, 23, 1], meta: {}, blocks: [{ t: "Para", c: s("Before the figure.") }, fig, { t: "Para", c: s("After the figure.") }] };
    const withFigure = pandocToDoc(pd).doc;
    const asked = async (kind, tick, button, opts = {}) => {
      const p = app.exportChoices(kind, withFigure, null, { coauthorDetails: false, ...opts });
      let body = null;
      for (let i = 0; i < 100 && !body; i++) { body = document.querySelector("dialog .export-choices"); if (!body) await wait(20); }
      const boxes = body ? [...body.querySelectorAll("input")].map((b) => `${b.className}${b.checked ? " on" : ""}`).join(",") : "no dialog";
      if (body && tick) body.querySelector(`.${tick}`).click();
      if (body) [...body.closest("dialog").querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === button).click();
      return { boxes, got: await p };
    };
    const a = await asked("pdf", "ec-pictures", "Export…"), b = await asked("latex", "ec-legends", "Export…");
    const c = await asked("docx", "ec-google", "Export…"), d = await asked("pdf", "ec-pictures", "Cancel");
    const plain = await app.exportChoices("pdf", pandocToDoc({ ...pd, blocks: [pd.blocks[0]] }).doc);
    const two = "ec-pictures,ec-legends";
    const path = `${dir}/selftest-figureless.docx`;
    await call("export", app.docId, "docx", pd, { ...app.renderSettings(v.state.doc), journal: "pnas", submission: false, leavePictures: true }, [], "selftest", path);
    const xml = await call("selftest_word_part", path, "word/document.xml");
    const got = { pdf: a.boxes === two && a.got.leavePictures && !a.got.leaveLegends, latex: b.boxes === two && b.got.leaveLegends && !b.got.leavePictures,
      word: c.boxes === `${two},ec-google` && c.got.google && !c.got.leavePictures, cancelled: d.boxes === two && d.got === null,
      notAsked: !!plain && !plain.leavePictures && !document.querySelector("dialog .export-choices"),
      file: !xml.includes("<w:drawing") && xml.includes("kept") };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, boxes: [a, b, c, d].map((x) => x.boxes) });
  });

  // (17 Nov 2026: "the export window disappears, but prose is still working through temp files")
  await check("The export bar stays until the file is really there: switching to Finder or the pointer passing over it while it exports doesn't close it, it never shows 100% early, and it says Exported only with the file in place and nothing temporary beside it", async () => {
    const folder = `${dir}/export-stays-${Date.now()}`;
    const path = `${folder}/stays.docx`;
    await call("selftest_export_hold", 6);   // (the export waits 6 s before putting the file in place)
    const at = Date.now();
    const p = app.exportAs("docx", path, { coauthorDetails: false });
    let dlg = null;
    // (the panel, as soon as the export has opened it: 60 s at most on a busy Mac)
    for (const t0 = Date.now(); !dlg && Date.now() - t0 < 60000;) { dlg = document.querySelector("dialog.export-panel"); if (!dlg) await wait(25); }
    // Switching to Finder: focus leaves the panel's Cancel button (as WebKit does when the window
    // stops being the active one); the pointer passes over the panel and off it
    dlg?.querySelector(".export-cancel")?.dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: null }));
    dlg?.dispatchEvent(new MouseEvent("mouseenter"));
    dlg?.dispatchEvent(new MouseEvent("mouseleave"));
    const r = { early: [], others: [], maxPct: 0 };
    let doneAt = 0;
    for (let i = 0; i < 2400 && dlg; i++) {
      // (the panel's state and its bar read together, before the wait for the file's check: the bar
      // reaches 100% in the same moment the panel says Exported, 15 Dec 2026)
      const done = dlg.classList.contains("done") || dlg.classList.contains("failed");
      const pct = Number(dlg.querySelector(".export-bar").getAttribute("aria-valuenow"));
      const there = await call("selftest_exists", path);
      if (!dlg.isConnected) { r.early.push(`closed at ${Date.now() - at} ms`); break; }
      if (done) {
        doneAt = Date.now() - at;
        if (!there) r.early.push("Exported before the file was there");
        break;
      }
      r.maxPct = Math.max(r.maxPct, pct);
      for (const n of await call("selftest_list", folder)) if (n !== "stays.docx" && !r.others.includes(n)) r.others.push(n);
      await wait(100);
    }
    await call("selftest_export_hold", 0);
    r.done = !!dlg && dlg.classList.contains("done") && dlg.querySelector("h2").textContent === "Exported the Word document";
    r.held = doneAt >= 6000;   // (the hold: it waited, open, all that time)
    r.listing = (await call("selftest_list", folder)).join(",");
    dlg?.querySelector(".export-ok")?.click();
    const res = await p;
    const ok = r.early.length === 0 && r.others.length === 0 && r.maxPct < 100 && r.done && r.held && r.listing === "stays.docx" && !!res && res.path === path;
    return ok || JSON.stringify({ ...r, doneAt });
  });

  await check("Word import: comments and tracked changes come in; File ▸ Open takes a Word file too (as a new document), and has no separate Import item", async () => {
    const path = await call("selftest_docx");
    const res = await call("import_word", path);
    app.loadResult(res, true);
    await wait(100);
    let ins = 0;
    v.state.doc.descendants((n) => { if (n.marks.some((m) => m.type.name === "insertion" && m.attrs.author === "Ben")) ins++; return true; });
    const imported = Object.keys(app.comments.data().comments).length === 1 && ins > 0;
    // (Open with a Word file: imported, a new document with no file of its own yet)
    app.dirty = false;
    await app.newDocument(true);
    await app.openPath(path);
    await wait(100);
    let ins2 = 0;
    v.state.doc.descendants((n) => { if (n.marks.some((m) => m.type.name === "insertion" && m.attrs.author === "Ben")) ins2++; return true; });
    const opened = ins2 > 0 && !app.path;
    const file = app.menuSpec().find((m) => m.title === "File");
    const oneOpen = !!file && !file.items.some((it) => it && it.title && /^Import Word/.test(it.title));
    app.dirty = false;
    return (imported && opened && oneOpen) || JSON.stringify({ imported, opened, oneOpen, path: app.path });
  });

  // Crash protection and the file's name: rename, recovery copies, versions
  const dialogOpen = () => document.querySelector("dialog[open]");
  // (the dialog an action opens: given the action's promise, waited for until it opens or the action
  // has finished, not a fixed second, which a busy Mac can overrun before the dialog comes)
  const settleDialog = (done = null) => dialogOf(dialogOpen, done);
  // (a file's path as prose gives it back: Windows' "\" between folders, where these checks write "/")
  const samePath = (a, b) => !!a && !!b && a.replace(/\\/g, "/") === b.replace(/\\/g, "/");
  const pathEnds = (a, tail) => !!a && a.replace(/\\/g, "/").endsWith(tail);
  const endText = (text) => { const end = v.state.doc.content.size; v.dispatch(v.state.tr.insert(end, schema.nodes.paragraph.create(null, schema.text(text)))); };
  // (a document with a file: the one the checks before have saved, else this one saved as `name`, so a
  // check run alone saves without a save box waiting for an answer)
  const ensureSaved = async (name) => {
    if (app.path) return;
    app.path = `${dir}/${name}.prose`;
    app.name = name;
    await app.save(false);
  };

  await check("File ▸ Rename…: renames the file in its folder, and says why when it can't", async () => {
    await app.newDocument(true);
    endText("Rename and history test.");
    app.path = `${dir}/rename-me.prose`;
    app.name = "rename-me";
    await app.save(false);
    let p = app.rename();
    let dlg = await settleDialog();
    dlg.querySelector("#rename-input").value = "renamed-by-test";
    dlg.querySelector(".dialog-buttons button.primary").click();
    await p;
    const renamed = samePath(app.path, `${dir}/renamed-by-test.prose`) && app.name === "renamed-by-test"
      && await call("selftest_exists", app.path) && !(await call("selftest_exists", `${dir}/rename-me.prose`));
    // A name already taken: the box stays open, with the reason
    await call("selftest_touch", `${dir}/taken.prose`);
    p = app.rename();
    dlg = await settleDialog();
    dlg.querySelector("#rename-input").value = "taken";
    dlg.querySelector(".dialog-buttons button.primary").click();
    await wait(120);
    const err = dlg.querySelector(".dialog-error");
    const said = dialogOpen() === dlg && !err.hidden && err.textContent.includes("already");
    [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Cancel").click();
    const cancelled = (await p) === null && pathEnds(app.path, "/renamed-by-test.prose");
    const got = { renamed, said, cancelled };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, path: app.path });
  });

  await check("documents are .pwf: a new one is saved as .pwf; an older .prose opens, Save keeps its name and Rename its ending, Save As offers .pwf; either opens when dropped", async () => {
    await ensureSaved("pwf-alone");   // (the document it goes back to at the end, run alone)
    const was = { path: app.path, name: app.name };
    const listed = app.info.docExt === ".pwf" && (app.info.docExts || []).join() === ".pwf,.prose";
    // A new document saved (the save box stood in for, answering a name without an ending)
    await app.newDocument(true);
    endText("A new document.");
    await call("selftest_next_save", `${dir}/ext-new`);
    const fresh = await app.save(false);
    const isNew = !!fresh && samePath(fresh.path, `${dir}/ext-new.pwf`) && /\.pwf$/.test(await call("selftest_last_offered"));
    // An older .prose: opened, changed and saved where it is, under its own name
    await app.newDocument(true);
    endText("An older document.");
    app.path = `${dir}/ext-old.prose`;
    app.name = "ext-old";
    await app.save(false);
    await app.newDocument(true);
    await app.openPath(`${dir}/ext-old.prose`);
    const opened = samePath(app.path, `${dir}/ext-old.prose`) && textOf().includes("An older document.");
    endText("Changed.");
    await app.save(false);
    const kept = samePath(app.path, `${dir}/ext-old.prose`) && !app.dirty && !(await call("selftest_exists", `${dir}/ext-old.pwf`));
    const p = app.rename();
    const dlg = await settleDialog(p);
    const ending = dlg?.querySelector(".rename-row .note")?.textContent;
    [...(dlg?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Cancel")?.click();
    await p;
    // Save As: the box offers its name as .pwf (answered as offered, in the same folder); the .prose stays
    await call("selftest_next_save", dir);
    const as = await app.save(true);
    const offered = await call("selftest_last_offered");
    const saveAs = offered === "ext-old.pwf" && samePath(as?.path, `${dir}/ext-old.pwf`) && await call("selftest_exists", `${dir}/ext-old.prose`);
    // Dropped on a blank window: each opens
    await app.newDocument(true);
    await app.dropFiles([`${dir}/ext-new.pwf`]);
    const droppedNew = samePath(app.path, `${dir}/ext-new.pwf`) && textOf().includes("A new document.");
    await app.newDocument(true);
    await app.dropFiles([`${dir}/ext-old.prose`]);
    const droppedOld = samePath(app.path, `${dir}/ext-old.prose`) && textOf().includes("Changed.");
    await app.openPath(was.path);   // (back to the document the next checks use)
    const got = { listed, isNew, opened, kept, ending: ending === ".prose", saveAs, droppedNew, droppedOld, back: samePath(app.path, was.path) };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, ending, offered, path: app.path });
  });

  await check("unsaved changes are kept for recovery, and offered back as after a crash", async () => {
    await ensureSaved("recovery-alone");   // (run alone: a document with a file, as the checks before leave it)
    const named = { name: app.name, path: app.path };   // (the document it comes back to: renamed-by-test after the checks before)
    endText("Recovered words.");
    const wrote = await app.writeRecovery();
    const kept = await call("selftest_recovery_exists", app.docId);
    const session = await call("selftest_orphan_recovery", app.docId);   // (as if prose had stopped here)
    // Take the words out again and save: the file doesn't have them, and its own copy goes
    const last = v.state.doc.lastChild;
    v.dispatch(v.state.tr.delete(v.state.doc.content.size - last.nodeSize, v.state.doc.content.size));
    await app.save(false);
    const gone = !(await call("selftest_recovery_exists", app.docId)) && !textOf().includes("Recovered words.");
    const entry = (await call("recovery_left")).find((e) => e.session === session);
    const p = app.restoreRecovery(entry);
    const msg = await settleDialog(p);
    const told = !!msg && msg.textContent.includes("prose kept");
    msg?.querySelector("button.primary")?.click();
    await p;
    const back = textOf().includes("Recovered words.") && app.dirty && app.name === named.name && samePath(app.path, named.path);
    await app.save(false);
    const cleared = !(await call("selftest_recovery_exists", app.docId)) && !(await call("recovery_left")).some((e) => e.session === session);
    const got = { wrote, kept, offered: !!entry, gone, told, back, cleared };
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("a recovery copy is kept 2 seconds after the first change; one left behind is looked for again after start-up and offered once, Open on the left, Delete on the right", async () => {
    await ensureSaved("recovery-copy-alone");   // (run alone: a document with a file)
    endText("Kept within seconds.");
    await wait(600);
    const notYet = !(await call("selftest_recovery_exists", app.docId));
    let kept = false;
    // (up to 10 s: the 1 s clock runs late in the hidden self-test window when the machine is busy)
    for (let i = 0; i < 100 && !kept; i++) { await wait(100); kept = await call("selftest_recovery_exists", app.docId); }
    if (!kept) return JSON.stringify({ notYet, kept, dirty: app.dirty, clock: app.recoveryClock });
    const session = await call("selftest_orphan_recovery", app.docId);   // (as if a prose that crashed had left it)
    const last = v.state.doc.lastChild;
    v.dispatch(v.state.tr.delete(v.state.doc.content.size - last.nodeSize, v.state.doc.content.size));
    await app.save(false);
    // The check again (5 and 30 seconds after start-up): the copy is offered
    const p = app.recoveryRecheck();
    const dlg = await settleDialog(p);
    const row = dlg && [...dlg.querySelectorAll(".recovery-actions")][0];
    const order = row ? [...row.querySelectorAll("button")].map((b) => b.textContent.trim()) : [];
    const primaryOpen = !!row && row.querySelector("button.primary")?.textContent.trim() === "Open";
    [...(dlg?.querySelectorAll("button") || [])].find((b) => b.textContent.trim() === "Later")?.click();
    await p;
    // Answered (Later): not offered again by the next check; still listed by File ▸ Recover Unsaved Changes…
    const again = await app.recoveryRecheck();
    const noDialog = !dialogOpen();
    const listed = (await call("recovery_left")).some((e) => e.session === session);
    await call("recovery_delete", session);
    const got = { notYet, kept, offered: !!dlg, order: order.join(",") === "Open,Delete", primaryOpen, notAgain: again === false && noDialog, listed };
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("History is on by default: each save is a checkpoint in File ▸ History… (prose keeps no versions of its own any more), and the File menu has no Browse Versions or Name This Version", async () => {
    // (run alone: a history of its own, as File ▸ Rename…'s check leaves one)
    if (!app.path) {
      await app.newDocument(true);
      endText("Rename and history test.");
      await ensureSaved("history-alone");
    }
    const r = {};
    const rules = (await call("history", "settings", {})).rules;
    r.on = app.historyOn() && rules.enabled === true;
    const before = (await call("history", "list", { doc: app.settings.id })).entries;
    endText("Second version.");
    await app.save(false);
    const after = (await call("history", "list", { doc: app.settings.id })).entries;
    r.kept = after.length === before.length + 1 && after[0].kind === "save" && after[0].words > 0
      && after.every((x, i) => !i || after[i - 1].t >= x.t);
    r.noVersions = !(await call("selftest_exists", `${await call("selftest_settings_dir")}/versions`));
    const titles = app.menuSpec()[0].items.filter((x) => x && x.title).map((x) => x.title);
    r.menu = !titles.includes("Browse Versions…") && !titles.includes("Name This Version…") && titles.includes("History…") && titles.includes("Save Checkpoint…");
    r.gone = typeof app.browseVersions !== "function" && typeof app.nameThisVersion !== "function" && typeof app.offerHistory !== "function";
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, n: after.length });
  });

  // History (File ▸ History…, prose/history.py; the panel is labapp's web/history.js): on by default;
  // a check that turns it off turns it on again after it, as the checks after expect
  const topDialog = () => [...document.querySelectorAll("dialog[open]")].pop() || null;
  const clickIn = (dlg, label) => { const b = [...(dlg?.querySelectorAll("button") || [])].find((x) => x.textContent.trim() === label); b?.click(); return !!b; };
  const untilTrue = async (fn, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await fn()) return true; await wait(40); } return !!(await fn()); };
  const historyImported = async () => { for (let i = 0; i < 900; i++) { const got = await call("history", "import", {}); if (!got.running) return got; await wait(50); } return null; };
  const historySwitch = async (on) => { await call("history", "set_settings", { changes: { enabled: on } }); await app.historyChanged(); if (on) await historyImported(); };
  const fileItems = () => app.menuSpec()[0].items.filter((x) => x && x.title);

  // AI agents (agentspane.js, on labapp's shared chat): on by default, its own ribbon tab; switched off,
  // nowhere; a stand-in agent (labapp's fake agent, a custom command in the scratch folder: never a real agent)
  await check("AI agents: on by default, the ribbon's AI Agents tab beside the others (Chat Pane ⌥⌘I, the agent picker, the slider, New Conversation, Stop, Settings), View ▸ AI Agents and command search have it, the chat's code loaded at the start; the pane is compact and in step with the ribbon both ways; a stand-in agent answers in the document's folder (a document never saved: save it first), the pane says when the agent changed the open document's file and a save asks first; switched off in Settings, all of it goes (tab, menus, search, pane, controller) and the chat answers only that it's off; on again, it's back", async () => {
    const r = {};
    const inMenus = () => JSON.stringify(app.menuSpec()).includes('"agentsPane"');
    const inRibbon = () => app.ribbon.tabs.some((t) => t.id === "agents") && !!document.querySelector('.ribbon-tab[data-tab="agents"]');
    const inSearch = () => searchItems(app.menuSpec()).some((i) => i.id === "agentsPane");
    const pane = () => document.getElementById("agents");
    const sheet = () => document.querySelector('link[href*="agentchat"]');
    const rb = (name) => document.querySelector(`#ribbon .ribbon-btn[data-tip-name="${name}"]`);
    const until = async (cond, ms = 10000) => { for (let i = 0; i < ms / 50; i++) { try { if (await cond()) return true; } catch { /* not yet */ } await wait(50); } return false; };
    const tabWas = app.ribbon.current;
    try {
      // On by default: the tab after View, before the objects' tabs; the menus and command search; the chat's code loaded at the start
      r.onPrefs = app.prefs.agents === true && app.agentsShown && !!app.agentsPane.ctl;
      const order = app.ribbon.tabs.filter((t) => !t.object).map((t) => t.id);
      r.tab = inRibbon() && order.at(-1) === "agents" && order.at(-2) === "view"
        && document.querySelector('.ribbon-tab[data-tab="agents"]').textContent === "AI Agents";
      r.menus = inMenus() && inSearch() && searchItems(app.menuSpec()).some((i) => i.id === "agentsSettings");
      r.loaded = await until(async () => (await call("selftest_agents_imported")) === true && app.agentsPane.snapshot().ready !== false);
      // What the tab holds; the old View ▸ Show button is gone
      app.ribbon.select("agents");
      r.controls = !!document.querySelector("#ribbon .agentchat-picker") && !!document.querySelector("#ribbon .agentchat-slider")
        && rb("Chat Pane")?.dataset.tipKeys === "⌥⌘I" && !!rb("New Conversation") && !!rb("Settings") && rb("Stop")?.disabled === true;
      // (as in a window just opened, whose ribbon hasn't been refreshed yet: Stop greyed there too)
      app.ribbon.lastState = null;
      app.ribbon.select("agents");
      r.greyedAtOnce = rb("Stop")?.disabled === true && rb("New Conversation")?.disabled === true && app.ribbon.lastState === null;
      app.ribbon.select("view");
      r.noOldButton = !document.querySelector('#ribbon [data-tip-name="AI Agents"]');
      // Settings ▸ AI agents: its switch, on; the agents and the custom command (a stand-in)
      const stand = await call("selftest_agent", false);
      let p = app.run("preferences");
      let dlg = await settleDialog();
      let sw = dlg?.querySelector(".agents-slot .agents-switch");
      r.settingsOn = !!sw && sw.checked && await until(() => dlg.querySelector(".agents-custom-command"));
      dlg.querySelector(".agents-custom-name").value = "Stand-in";
      const line = dlg.querySelector(".agents-custom-command");
      line.value = stand.command;
      line.dispatchEvent(new Event("change"));
      r.settingsList = await until(() => /Found: /.test(dlg.querySelector(".agents-custom")?.textContent || "")) && dlg.querySelectorAll(".agents-row").length === 3;
      clickIn(dlg, "Cancel");
      await p;
      // The ribbon's picker has the stand-in (Settings told it); chosen there
      app.ribbon.select("agents");
      const picker = () => document.querySelector("#ribbon .agentchat-picker");
      r.picker = await until(() => [...picker().options].some((o) => o.value === "custom" && o.textContent === "Stand-in"));
      picker().value = "custom";
      picker().dispatchEvent(new Event("change"));
      await until(() => app.agentsPane.snapshot().agent === "custom");
      // The pane: compact (no picker or slider of its own), its line saying which agent and what it may do
      await ensureSaved("agents-alone");
      if (app.dirty) await app.save(false);
      app.run("agentsPane");
      const words = () => pane()?.querySelector(".agentchat-summary-words")?.textContent || "";
      r.pane = await until(() => words() === "Stand-in · It may: Ask me first")
        && getComputedStyle(pane()).display === "flex" && pane().offsetWidth > 200 && !!sheet() && app.agentsPane.visible
        && !pane().querySelector(".agentchat-picker") && !pane().querySelector(".agentchat-slider") && !pane().querySelector(".agentchat-new");
      app.ribbon.select("agents");
      r.paneTicked = await until(() => rb("Chat Pane")?.classList.contains("on"), 3000);
      // In step: the ribbon's slider moves, the pane's line follows; the pane's Change… shows the ribbon's tab
      const slider = document.querySelector("#ribbon .agentchat-slider");
      slider.value = "0";
      slider.dispatchEvent(new Event("input"));
      slider.dispatchEvent(new Event("change"));
      r.syncLevel = await until(() => words() === "Stand-in · It may: Look only") && (await call("prefs_get")).agentChatLevel === "look";
      slider.value = "1";
      slider.dispatchEvent(new Event("change"));
      await until(() => words() === "Stand-in · It may: Ask me first");
      app.ribbon.select("home");
      pane().querySelector(".agentchat-change").click();
      r.change = app.ribbon.current === "agents";
      // A message from the pane: the ribbon's Stop on while it works, off after; the answer, in the document's folder
      let stopSeen = false;
      const off = app.agentsPane.ctl.subscribe(() => { if (app.agentsPane.snapshot().running) stopSeen ||= app.agentsPane.snapshot().canStop; });
      const input = pane().querySelector(".agentchat-input");
      input.value = "hello there";
      pane().querySelector(".agentchat-send").click();
      r.reply = await until(() => /HELLO/.test(app.agentsPane.chat.text()) && /THERE/.test(app.agentsPane.chat.text()) && app.agentsPane.chat.state().state === "idle");
      off();
      await wait(120);
      r.stop = stopSeen && rb("Stop")?.disabled === true && rb("New Conversation")?.disabled === false;
      r.folder = (pane().querySelector(".agentchat-start")?.getAttribute("title") || "").replace(/\\/g, "/") === app.path.replace(/\\/g, "/").replace(/\/[^/]*$/, "");
      // An agent that changes the open document's file: the pane says so; prose's copy stays, and a save asks first
      const editor = await call("selftest_agent", true);
      await call("agentchat", "settings", { custom: { name: "Stand-in", command: editor.command } });
      rb("New Conversation").click();   // (from the ribbon: the pane's conversation goes)
      r.newConversation = await until(() => pane().querySelector(".agentchat-log").childElementCount === 0 && rb("New Conversation").disabled === true);
      const stampWas = app.fileStamp;
      input.value = "change it";
      pane().querySelector(".agentchat-send").click();
      r.notice = await until(() => !pane().querySelector(".ag-notice").hidden)
        && /changed “.*” on disk/.test(pane().querySelector(".ag-notice").textContent)
        && [...pane().querySelectorAll(".ag-notice button")].some((b) => b.textContent === "Compare…");
      r.kept = app.fileStamp === stampWas;
      endText("Typed while the agent worked.");
      app.prefs.combineAtSave = false;   // (the question itself; combined by itself: selftest-sharing.js)
      p = app.save(false);
      dlg = await settleDialog();
      r.asks = !!dlg && /has changed since you opened it/.test(dlg.textContent);
      clickIn(dlg, "Cancel");
      await p;
      r.notSaved = app.dirty === true;
      app.prefs.combineAtSave = true;
      await app.save(false, null, true);   // (Replace It: the document as typed here)
      // A document never saved: the pane says to save it first, and no message goes (not to the home folder)
      const pathWas = app.path;
      app.path = null;
      app.agentsPane.follow();
      r.unsaved = !pane().querySelector(".agentchat-blocked").hidden && /Save the document first/.test(pane().querySelector(".agentchat-blocked").textContent)
        && pane().querySelector(".agentchat-send").disabled && pane().querySelector(".agentchat-where").textContent === ""
        && /Save the document first/.test((await call("agentchat", "send", { text: "hi", context: { app: "prose", folder: dir } })).error || "");
      app.path = pathWas;
      app.agentsPane.follow();
      r.savedAgain = pane().querySelector(".agentchat-blocked").hidden && !pane().querySelector(".agentchat-send").disabled
        && /^In /.test(pane().querySelector(".agentchat-where").textContent);
      // Off (Settings): everything of it gone, the ribbon back on Home
      app.ribbon.select("agents");
      p = app.run("preferences");
      dlg = await settleDialog();
      sw = dlg?.querySelector(".agents-slot .agents-switch");
      r.settingsChecked = !!sw && sw.checked;
      sw.click();
      await until(() => !pane());
      clickIn(dlg, "Cancel");
      await p;
      r.offAgain = !pane() && !sheet() && !document.body.classList.contains("show-agents") && !inMenus() && !inRibbon() && !inSearch()
        && !document.querySelector("#ribbon .agentchat-slider") && app.ribbon.current !== "agents" && app.agentsPane.ctl === null
        && JSON.stringify(await call("agentchat", "state")) === '{"on":false}' && (await call("prefs_get")).agentsChosen === true;
      app.run("agentsPane");
      app.run("agentsNew");
      await wait(60);
      r.offRun = !pane();
      // On again: the tab is back
      await call("prefs_set", { agents: true });
      await app.agentsChanged();
      r.onAgain = inRibbon() && inMenus() && !!app.agentsPane.ctl;
    } finally {
      if (!app.prefs.agents) { await call("prefs_set", { agents: true }); await app.agentsChanged(); }
      if (app.agentsPane?.visible) app.run("agentsPane");   // (the pane closed again: the checks after it have the room they had)
      app.ribbon.select(tabWas);
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("AI agents: the ribbon's Model group (the model, and the effort where the agent program has one), Default first, saying what it means now where the agent program's own settings tell (“Default (Fable)”, with that model's description); Opus and High kept for Claude Code and said on the pane's line; Gemini CLI has no effort menu (hidden, not greyed), Other… refuses “--yolo” and takes a typed name, listed after; each agent program keeps its own choice, read back after AI agents are switched off and on; off, no trace of the menus", async () => {
    const r = {};
    const until = async (cond, ms = 10000) => { for (let i = 0; i < ms / 50; i++) { try { if (await cond()) return true; } catch { /* not yet */ } await wait(50); } return false; };
    const q = (sel) => document.querySelector(`#ribbon ${sel}`);
    const opts = (sel) => [...(q(sel)?.options || [])].map((o) => o.textContent).join("|");
    const choose = (el, value) => { el.value = value; el.dispatchEvent(new Event("change")); };
    const snap = () => app.agentsPane.snapshot();
    const tabWas = app.ribbon.current;
    const paneWas = app.agentsPane?.visible;
    try {
      if (!app.prefs.agents) { await call("prefs_set", { agents: true }); await app.agentsChanged(); }
      const claude = await call("selftest_agent", false, "claude");
      const gemini = await call("selftest_agent", false, "gemini");
      await call("agentchat", "settings", { paths: { claude: claude.path, gemini: gemini.path } });
      await app.agentsPane.ctl.reload();
      app.ribbon.select("agents");
      const picker = () => q(".agentchat-picker");
      await until(() => [...picker().options].some((o) => o.value === "claude") && [...picker().options].some((o) => o.value === "gemini"));
      choose(picker(), "claude");
      // (Default says what it means now, read from Claude Code's own settings on this computer: "Default (Fable)"
      // where they name a model; plain "Default model" where they don't. As mosaic's check reads it)
      const saidDefault = (key, plain) => { const c = snap().choice; return c && c[key] ? `Default (${c[key]})` : plain; };
      r.claudeMenus = await until(() => snap().agent === "claude"
        && opts(".agentchat-model") === `${saidDefault("defaultModel", "Default model")}|Fable|Opus|Sonnet|Haiku|Other…`
        && opts(".agentchat-effort") === `${saidDefault("defaultEffort", "Default effort")}|Low|Medium|High|Extra high|Max` && !q(".agentchat-effort").hidden)
        && !!q(".agents-ribbon-choice") && /next message/.test(q(".agentchat-model").dataset.tipDesc || "") && !!q(".agentchat-effort").dataset.tipDesc;
      // (Default's tooltip is that model's description; Fable's says it may use paid credits)
      const c0 = snap().choice || {};
      r.defaultDesc = !c0.defaultModel || (q(".agentchat-model").options[0].title === c0.defaultModelDesc && (c0.defaultModel !== "Fable" || /credits/.test(c0.defaultModelDesc)));
      choose(q(".agentchat-model"), "opus");
      await until(() => snap().choice?.model === "opus");
      // (the effort's Default is told anew for Opus)
      r.opusEffort = await until(() => q(".agentchat-effort").options[0]?.textContent === saidDefault("defaultEffort", "Default effort"));
      choose(q(".agentchat-effort"), "high");
      if (!app.agentsPane.visible) app.run("agentsPane");
      const words = () => document.getElementById("agents")?.querySelector(".agentchat-summary-words")?.textContent || "";
      r.said = await until(() => words() === "Claude Code · Opus · High effort · It may: Ask me first");
      const kept = (await call("prefs_get")).agentChatModels?.claude || {};
      r.kept = kept.model === "opus" && kept.effort === "high";
      // Gemini CLI: no effort menu; Other… for a name typed
      choose(picker(), "gemini");
      r.noEffort = await until(() => snap().agent === "gemini" && /^(Default model|Default \(.+\))\|Auto\|Pro\|Flash\|Flash-Lite\|(.*\|)?Other…$/.test(opts(".agentchat-model"))
        && q(".agentchat-effort").hidden && q(".agentchat-effort").offsetParent === null);
      choose(q(".agentchat-model"), "\u0000other");
      const box = () => q(".agentchat-model-other");
      r.boxOpen = await until(() => !box().hidden && q(".agentchat-model").hidden && document.activeElement === box(), 3000);
      const enter = () => box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
      box().value = "--yolo";
      enter();
      r.refused = await until(() => box().getAttribute("aria-invalid") === "true", 3000) && !(await call("prefs_get")).agentChatModels?.gemini?.model;
      box().value = "gemini-test-9";
      box().dispatchEvent(new Event("input"));
      enter();
      r.typed = await until(() => box().hidden && q(".agentchat-model").value === "gemini-test-9" && opts(".agentchat-model").includes("|gemini-test-9|Other…"));
      choose(picker(), "claude");
      r.perProgram = await until(() => q(".agentchat-model").value === "opus" && q(".agentchat-effort").value === "high");
      // Off: no trace; on again: the choices read back
      await call("prefs_set", { agents: false });
      await app.agentsChanged();
      r.off = await until(() => !document.querySelector(".agentchat-model, .agentchat-effort, .agentchat-model-other, .agents-ribbon-choice"));
      await call("prefs_set", { agents: true });
      await app.agentsChanged();
      await until(() => snap().settings?.choices);
      const ch = snap().settings?.choices || {};
      r.readBack = ch.claude?.model === "opus" && ch.claude?.effort === "high" && ch.gemini?.model === "gemini-test-9" && (ch.gemini?.typed || []).includes("gemini-test-9");
    } finally {
      // (as the checks after it expect: the stand-in custom agent, Default model and effort, no paths)
      await call("agentchat", "settings", { agent: "custom", paths: { claude: "", gemini: "" }, choice: { agent: "claude", model: "", effort: "" } }).catch(() => {});
      await call("agentchat", "settings", { choice: { agent: "gemini", model: "", effort: "" } }).catch(() => {});
      await app.agentsPane?.ctl?.reload();
      if (app.agentsPane?.visible && !paneWas) app.run("agentsPane");
      app.ribbon.select(tabWas);
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("AI agents: the open document's file changed by the agent, the pane's Reopen from Disk opens the file's version here; with unsaved changes it asks first (Cancel keeps them; Discard My Changes is said so), and nothing is reopened unasked", async () => {
    const r = {};
    const pane = () => document.getElementById("agents");
    const until = async (cond, ms = 10000) => { for (let i = 0; i < ms / 50; i++) { try { if (await cond()) return true; } catch { /* not yet */ } await wait(50); } return false; };
    const reopenBtn = () => [...(pane()?.querySelectorAll(".ag-notice button") || [])].find((b) => b.textContent === "Reopen from Disk");
    const text = () => v.state.doc.textContent;
    const tabWas = app.ribbon.current;
    try {
      // On, with the stand-in that changes the open document's file (its time: the content as saved)
      await call("prefs_set", { agents: true });
      await app.agentsChanged();
      const editor = await call("selftest_agent", true);
      await call("agentchat", "settings", { agent: "custom", custom: { name: "Stand-in", command: editor.command } });
      await ensureSaved("agents-reopen-alone");
      endText("Saved before the agent.");
      await app.save(false);
      const changed = async () => {
        if (!app.agentsPane.visible) app.run("agentsPane");
        await until(() => pane()?.querySelector(".agentchat-input"));
        app.run("agentsNew");
        await wait(150);
        pane().querySelector(".agentchat-input").value = "change it";
        pane().querySelector(".agentchat-send").click();
        return until(() => !pane().querySelector(".ag-notice").hidden && !!reopenBtn());
      };
      // Unsaved changes: asked first; Cancel keeps them and reopens nothing
      r.notice = await changed();
      endText("Typed after the agent.");
      const stampWas = app.fileStamp;
      reopenBtn().click();
      let dlg = await settleDialog();
      const labels = [...(dlg?.querySelectorAll(".dialog-buttons button") || [])].map((b) => b.textContent.trim());
      r.asks = !!dlg && /Reopen “.*” from disk\?/.test(dlg.textContent) && /aren't saved/.test(dlg.textContent)
        && ["Cancel", "Compare…", "Discard My Changes", "Save My Version as a Copy…"].every((l) => labels.includes(l));
      clickIn(dlg, "Cancel");
      await wait(300);
      r.cancelKeeps = app.dirty && /Typed after the agent\./.test(text()) && app.fileStamp === stampWas && !pane().querySelector(".ag-notice").hidden;
      // Discard My Changes: the file's version in, nothing unsaved, the editor's stamp the file's
      reopenBtn().click();
      dlg = await settleDialog();
      clickIn(dlg, "Discard My Changes");
      r.discarded = await until(() => !app.dirty && !/Typed after the agent\./.test(text()) && /Saved before the agent\./.test(text()));
      const disk = await call("document_stamp", app.path);
      r.stamp = !!disk && app.fileStamp === disk && pane().querySelector(".ag-notice").hidden;
      // Nothing unsaved: reopened at once, no question
      r.notice2 = await changed();
      reopenBtn().click();
      await wait(200);
      r.noQuestion = !dialogOpen();
      r.reopened = await until(async () => app.fileStamp === (await call("document_stamp", app.path)) && !app.dirty && /Saved before the agent\./.test(text()));
    } finally {
      for (const d of document.querySelectorAll("dialog[open]")) clickIn(d, "Cancel");
      if (!app.prefs.agents) { await call("prefs_set", { agents: true }); await app.agentsChanged(); }
      if (app.agentsPane?.visible) app.run("agentsPane");   // (the pane closed again: the checks after it have the room they had)
      app.ribbon.select(tabWas);
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("History: the versions an earlier prose kept are brought in at the start, with their ids, dates and names, and left as they were; the one notice for someone who used prose before says History is on now, in the status bar, with Settings ▸ History…; the File menu has Save Checkpoint… (⌥⌘S) and History… (⇧⌘H), and with History off a line saying so, never Browse Versions", async () => {
    const r = {};
    await ensureSaved("history-earlier-alone");
    if (app.dirty) await app.save(false);
    const uid = app.settings.id;
    try {
      // Two versions as prose 0.2.0 kept them (one named), then prose's start: brought in, left as they were
      const old = await call("selftest_old_versions", uid, app.path);
      const started = await call("selftest_history_start", true);
      r.imported = !!(await historyImported()) && started.waited;
      const entries = (await call("history", "list", { doc: uid })).entries;
      r.brought = old.versions.length === 2 && old.versions.every((x) => entries.some((e) => e.id === x.id && Math.abs(e.t - x.t) < 0.01))
        && entries.some((e) => e.named && e.note === "Sent to Sam");
      r.untouched = (await call("selftest_old_versions", uid, app.path, true)).same === true;
      // The notice, once, in the status bar (asked for as a window does at its start)
      await app.takeHistoryNotices();
      const note = app.el.historyNotices?.querySelector(".labapp-history-notice");
      r.notice = !!note && /History is now on/.test(note.textContent) && /Settings ▸ History/.test(note.textContent) && !/git/i.test(note.textContent);
      note?.querySelector('[data-act="close"]')?.click();
      r.once = (await call("history", "notices", {})).every((n) => !n.kind.startsWith("history_"));
      const items = fileItems(), titles = items.map((x) => x.title);
      r.onMenu = !titles.includes("Browse Versions…") && !titles.includes("Name This Version…") && !titles.some((x) => /^History Is Off/.test(x))
        && items.find((x) => x.title === "History…")?.keys === "⇧⌘H" && items.find((x) => x.title === "Save Checkpoint…")?.keys === "⌥⌘S";
      await historySwitch(false);
      const off = fileItems().map((x) => x.title);
      r.offMenu = off.some((x) => /^History Is Off/.test(x)) && !off.includes("Browse Versions…") && !off.includes("Name This Version…") && off.includes("History…");
    } finally {
      if (app.el.historyNotices) app.el.historyNotices.replaceChildren();
      await historySwitch(true);
    }
    r.onAgain = app.historyOn();
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("File ▸ History…: Save Checkpoint… keeps the document with a note; the panel lists it under its day; Restore brings it back as the newest checkpoint and saves the file (what came after stays); a new draft starts from an older checkpoint, switching back opens the other's newest; Open as Copy… writes a checkpoint as a new document with its history", async () => {
    const r = {}, why = {};
    await ensureSaved("history-panel-alone");
    try {
      if (!app.historyOn()) await historySwitch(true);
      endText("History base.");
      await app.save(false);
      const origPath = app.path, uid = app.settings.id;
      // Save Checkpoint…: a note asked for
      let p = app.saveCheckpoint();
      let dlg = await settleDialog();
      r.asked = !!dlg && /Save Checkpoint/.test(dlg.textContent);
      dlg.querySelector("input").value = "Before the big edit";
      clickIn(dlg, "OK");
      const named = await p;
      r.named = !!named && named.named && named.note === "Before the big edit";
      endText("Big edit.");
      await app.save(false);
      // The panel: newest first, under Today
      p = app.openHistory();
      dlg = await settleDialog();
      const panel = () => dlg.querySelector(".labapp-history");
      const rows = () => [...(panel()?.querySelectorAll(".labapp-history-row") || [])];
      await untilTrue(() => rows().length >= 2);
      const titles = rows().map((x) => x.querySelector(".labapp-history-title").textContent);
      r.listed = titles[0] === "Saved" && titles.includes("Before the big edit") && panel().querySelector(".labapp-history-day")?.textContent === "Today";
      const n = (await call("history", "list", { doc: uid })).entries.length;
      // Delete… on the newest: the panel says it stays (its message, prose's dialog)
      rows()[0].click();
      panel().querySelector('[data-act="delete"]').click();
      let said = null;
      await untilTrue(() => (said = topDialog()) !== dlg);
      r.newestStays = !!said && said !== dlg && /so it stays/.test(said.textContent);
      clickIn(said, "OK");
      await untilTrue(() => topDialog() === dlg);
      // Restore the named one: asked first, then in the editor and saved (Track Changes, on, stays on)
      if (!isSuggestChangesEnabled(v.state)) app.run("trackToggle");
      rows().find((x) => x.dataset.id === named.id).click();
      panel().querySelector('[data-act="restore"]').click();
      let ask = null;
      await untilTrue(() => (ask = topDialog()) !== dlg);
      r.restoreAsked = /Make the checkpoint/.test(ask?.textContent || "");
      clickIn(ask, "OK");
      await untilTrue(() => !textOf().includes("Big edit.") && !app.dirty);
      const afterRestore = (await call("history", "list", { doc: uid })).entries;
      r.restored = textOf().includes("History base.") && !textOf().includes("Big edit.") && !app.dirty && afterRestore[0].kind === "restore"
        && /^Restored from/.test(afterRestore[0].note || "") && afterRestore.some((e) => e.id === named.id);
      r.nothingLost = afterRestore.length === n + 1 || JSON.stringify(afterRestore.map((e) => e.kind));   // (the save after it the same: no checkpoint of its own)
      r.trackingStays = isSuggestChangesEnabled(v.state);
      if (r.trackingStays) app.run("trackToggle");
      // A new draft from the save with "Big edit." in it
      const bigEdit = afterRestore[1];
      await untilTrue(() => rows().some((x) => x.dataset.id === bigEdit.id) && rows().length === afterRestore.length);
      rows().find((x) => x.dataset.id === bigEdit.id).click();
      panel().querySelector('[data-act="newversion"]').click();
      await untilTrue(() => (ask = topDialog()) !== dlg);
      ask.querySelector("input").value = "Long version";
      clickIn(ask, "OK");
      await untilTrue(() => textOf().includes("Big edit.") && !app.dirty);
      let listed = await call("history", "list", { doc: uid });
      r.alternate = listed.versions.length === 2 && listed.versions.find((x) => x.current)?.name === "Long version" && textOf().includes("Big edit.");
      await untilTrue(() => panel().querySelector(".labapp-history-version")?.selectedOptions[0]?.textContent.startsWith("Long version"));
      // A name already taken: History's words, in prose's message
      why.shown = panel().querySelector(".labapp-history-version")?.selectedOptions[0]?.textContent;
      panel().querySelector('[data-act="renameversion"]').click();
      await untilTrue(() => (ask = topDialog()) !== dlg);
      why.ask = ask?.querySelector("input")?.value;
      ask.querySelector("input").value = "Main";
      const t0 = Date.now();
      clickIn(ask, "OK");
      await untilTrue(() => (said = topDialog()) !== dlg && said !== ask && /already a draft/.test(said.textContent));
      why.ms = Date.now() - t0;
      why.said = (said?.textContent || "").slice(0, 120);
      r.nameTaken = !!said && /already a draft called/.test(said.textContent);
      clickIn(said, "OK");
      await untilTrue(() => topDialog() === dlg);
      clickIn(dlg, "Close");
      await p;
      endText("Only in the long version.");
      await app.save(false);
      // The draft that's open, in the status bar (not for Main)
      r.draftShown = await untilTrue(() => /Draft: Long version/.test(document.querySelector("#status .status-draft")?.textContent || ""));
      // Back to Main: chosen in the panel, then Switch to This Draft
      p = app.openHistory();
      dlg = await settleDialog();
      await untilTrue(() => panel()?.querySelector(".labapp-history-version"));
      const sel = panel().querySelector(".labapp-history-version");
      sel.value = "v1";
      sel.dispatchEvent(new Event("change"));
      await untilTrue(() => panel().querySelector('[data-act="switch"]'));
      panel().querySelector('[data-act="switch"]').click();
      await untilTrue(() => !textOf().includes("Big edit.") && !app.dirty);
      listed = await call("history", "list", { doc: uid });
      r.draftGone = await untilTrue(() => !document.querySelector("#status .status-draft"));
      r.switchedBack = textOf().includes("History base.") && !textOf().includes("Only in the long version.") && listed.current === "v1"
        && (await call("history", "list", { doc: uid, version: listed.versions.find((x) => x.name === "Long version").id })).entries[0].words > 0;
      // Open as Copy… of the named checkpoint: a new document (here: the self-test's one window), its history the original's up to it
      await untilTrue(() => rows().some((x) => x.dataset.id === named.id));
      rows().find((x) => x.dataset.id === named.id).click();
      app.historyCopyPathForTest = `${dir}/history-copy.pwf`;
      panel().querySelector('[data-act="copy"]').click();
      await untilTrue(() => samePath(app.path, `${dir}/history-copy.pwf`));
      await p;   // (the panel closed for it)
      const copyList = await call("history", "list", { doc: app.settings.id });
      r.copy = app.settings.id !== uid && textOf().includes("History base.") && !textOf().includes("Big edit.") && copyList.entries[0]?.id === named.id;
      await app.openPath(origPath);
      r.back = app.settings.id === uid && textOf().includes("History base.");
    } finally {
      app.historyCopyPathForTest = null;
      for (const d of [...document.querySelectorAll("dialog[open]")].reverse()) clickIn(d, "Cancel") || clickIn(d, "Close");
      await historySwitch(true);
    }
    return Object.values(r).every((x) => x === true) || JSON.stringify({ ...r, why });
  });

  await check("History's pictures: each checkpoint in File ▸ History… has its first typeset page beside it, in a box of a fixed size, so the rows stay where they are as the pictures come; one that can't be drawn keeps its empty box", async () => {
    const r = {};
    await ensureSaved("history-pictures-alone");
    const { uid, name, was } = { uid: app.settings.id, name: app.name, was: v.state.doc };
    try {
      if (!app.historyOn()) await historySwitch(true);
      // (at the top, under the title and the author block, which come first)
      const onTop = (text) => {
        let at = 0;
        v.state.doc.forEach((n, pos) => { if (pos === at && ["title", "author_block"].includes(n.type.name)) at = pos + n.nodeSize; });
        v.dispatch(v.state.tr.insert(at, N.paragraph.create(null, schema.text(text))));
      };
      onTop("The first page, as it was. ".repeat(20));
      await app.save(false);
      onTop("The first page, as it is now. ".repeat(40));
      await app.save(false);
      const ids = (await call("history", "list", { doc: uid })).entries.map((e) => e.id);
      r.saved = ids.length >= 2 || `${ids.length} checkpoints`;
      r.drawn = /^data:image\/png;base64,/.test(await call("history_thumbnail", uid, ids[0]) || "") && (await call("history_thumbnail", uid, "20200101-000000-000")) === null;
      const p = app.openHistory();
      const dlg = await settleDialog();
      const rows = () => [...dlg.querySelectorAll(".labapp-history-row")];
      r.listed = await untilTrue(() => rows().length >= 2);
      const box = (x) => x.querySelector(".labapp-history-thumb").getBoundingClientRect();
      // (places in the list: the dialog itself moves when the line saying how much room History takes comes)
      const at = () => rows().slice(0, 2).map((x) => { const b = x.getBoundingClientRect(), l = x.parentElement.getBoundingClientRect(); return `${Math.round(b.top - l.top)} ${Math.round(b.height)}`; }).join();
      const before = at();
      const pics = () => rows().slice(0, 2).map((x) => x.querySelector(".labapp-history-thumb img"));
      r.shown = await untilTrue(() => pics().every((img) => img && img.complete && img.naturalHeight === 144), 60000);
      r.differ = !!pics()[0] && !!pics()[1] && pics()[0].src !== pics()[1].src;
      r.box = rows().every((x) => Math.round(box(x).height) === 48 && Math.round(box(x).width) === 37) || JSON.stringify(rows().slice(0, 2).map(box));
      r.still = at() === before || `${before} | ${at()}`;
      r.inside = pics().every((img) => img && img.getBoundingClientRect().height <= 48.5 && img.getBoundingClientRect().width <= 37.5);
      clickIn(dlg, "Close");
      await p;
      // Settings ▸ History ▸ Show a picture of each checkpoint, off: no boxes, and none drawn
      await call("history", "set_settings", { changes: { pictures: false } });
      const q = app.openHistory();
      const bare = await settleDialog();
      r.offRows = await untilTrue(() => bare.querySelectorAll(".labapp-history-row").length >= 2);
      r.offNone = !bare.querySelector(".labapp-history-thumb") && (await call("history_thumbnail", uid, ids[0])) === null;
      clickIn(bare, "Close");
      await q;
    } finally {
      await call("history", "set_settings", { changes: { pictures: true } });
      for (const d of [...document.querySelectorAll("dialog[open]")].reverse()) clickIn(d, "Close") || clickIn(d, "Cancel");
      if (app.name === name) { v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, was.content)); await app.save(false); }
    }
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("History: after a Restore, Undo Restore stays in the status bar once the panel is closed and brings the document back; with History off the panel still looks back and restores, but drafts wait for it to be on; the size notice shows in the status bar with its Settings button", async () => {
    const r = {};
    await ensureSaved("history-undo-alone");
    try {
      if (!app.historyOn()) await historySwitch(true);
      endText("Undo base.");
      await app.save(false);
      const uid = app.settings.id;
      const base = (await call("history", "list", { doc: uid })).entries[0];
      endText("Undo later.");
      await app.save(false);
      // Restore the base in the panel, then close it: Undo Restore in the status bar
      let p = app.openHistory();
      let dlg = await settleDialog();
      const panel = () => dlg.querySelector(".labapp-history");
      const rows = () => [...(panel()?.querySelectorAll(".labapp-history-row") || [])];
      await untilTrue(() => rows().some((x) => x.dataset.id === base.id));
      rows().find((x) => x.dataset.id === base.id).click();
      panel().querySelector('[data-act="restore"]').click();
      let ask = null;
      await untilTrue(() => (ask = topDialog()) !== dlg);
      clickIn(ask, "OK");
      await untilTrue(() => !textOf().includes("Undo later.") && !app.dirty);
      r.inPanel = await untilTrue(() => !!panel().querySelector('[data-act="undorestore"]'));
      clickIn(dlg, "Close");
      await p;
      const undo = () => document.querySelector('#status .status-history [data-act="go"]');
      r.inStatus = await untilTrue(() => /Undo Restore/.test(undo()?.textContent || ""));
      undo()?.click();
      r.undone = await untilTrue(() => textOf().includes("Undo later.") && !app.dirty) && !undo();
      // History off: the panel looks and restores; New Draft… is refused with History's words
      await historySwitch(false);
      p = app.openHistory();
      dlg = await settleDialog();
      await untilTrue(() => rows().length >= 2);
      r.offShown = /History is off/.test(panel()?.textContent || "") && !!panel().querySelector('[data-act="restore"]');
      r.offNoDrafts = !panel().querySelector('[data-act="newversion"]') && !!panel().querySelector('[data-act="settings"]');
      clickIn(dlg, "Close");
      await p;
      // The size notice (as HistoryService gives it): in the status bar, its button opening Settings ▸ History
      app.showHistoryNotice({ kind: "size", text: "History now takes 2.1 GB on this computer, more than the 2 GB set in Settings ▸ History.", action: "settings" });
      const go = document.querySelector('#status .status-history [data-act="go"]');
      r.sizeShown = /Settings ▸ History/.test(go?.textContent || "");
      go?.click();
      r.settings = await untilTrue(() => !!document.querySelector("dialog[open] .history-slot .labapp-history-settings"));
      for (const d of [...document.querySelectorAll("dialog[open]")].reverse()) clickIn(d, "Cancel") || clickIn(d, "Close") || clickIn(d, "Done") || clickIn(d, "OK");
      app.dirty = false;
    } finally {
      for (const d of [...document.querySelectorAll("dialog[open]")].reverse()) clickIn(d, "Cancel") || clickIn(d, "Close");
      if (app.el.historyNotices) app.el.historyNotices.replaceChildren();
      await historySwitch(true);
    }
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("History ▸ Combine…: another draft's changes come into the open one, tracked under the draft's name, from the checkpoint both came from; Undo Combine in the panel and then the status bar brings it back; File ▸ Combine with a Copy… does the same for a Save As copy; refused while History is off", async () => {
    const r = {};
    await ensureSaved("history-combine-alone");
    // (what's tracked as inserted by one name: words, or whole paragraphs, marked on the paragraph)
    const tracked = (author) => { const out = []; v.state.doc.descendants((n) => { if (n.marks.some((m) => m.type.name === "insertion" && m.attrs.author === author)) { out.push(n.isText ? n.text : n.textContent); return false; } return true; }); return out.join(""); };
    try {
      if (!app.historyOn()) await historySwitch(true);
      endText("Combine base.");
      await app.save(false);
      const uid = app.settings.id, origPath = app.path;
      // (a draft "Long version" with a paragraph of its own; Main changed on its own since)
      await call("history", "new_version", { doc: uid, name: "Combined draft" });
      endText("Only in the long version.");
      const journal = app.settings.journal, other = journal === "cell" ? "nature" : "cell";
      app.setJournal(other);
      await app.save(false);
      const vid = (await call("history", "list", { doc: uid })).current;
      await app.historyLoad(await call("history", "switch_version", { doc: uid, version: "v1" }));
      endText("Main's own edit.");
      await app.save(false);
      // Combine… on the long version, in the panel
      let p = app.openHistory();
      let dlg = await settleDialog();
      const panel = () => dlg.querySelector(".labapp-history");
      await untilTrue(() => panel()?.querySelector(".labapp-history-version"));
      r.noButtonOnMain = !panel().querySelector('[data-act="combine"]');
      const sel = panel().querySelector(".labapp-history-version");
      sel.value = vid;
      sel.dispatchEvent(new Event("change"));
      await untilTrue(() => panel().querySelector('[data-act="combine"]'));
      panel().querySelector('[data-act="combine"]').click();
      let said = null;
      await untilTrue(() => (said = topDialog()) !== dlg && /Combined/.test(said?.textContent || ""), 60000);
      r.report = /Combined draft/.test(said?.textContent || "") && /Undo Combine/.test(said.textContent);
      // (the other draft's journal: offered, not taken)
      const use = [...said.querySelectorAll(".shared-settings li")].find((x) => /^The journal: .* in “Combined draft”, .* here/.test(x.textContent))?.querySelector("button");
      r.journalKept = app.settings.journal === journal && use?.textContent === "Use Theirs" || said.textContent;
      use?.click();
      r.journalUsed = app.settings.journal === other && use.textContent === "Back to Mine";
      use?.click();
      r.journalBack = app.settings.journal === journal;
      app.dirty = false;
      clickIn(said, "OK");
      await untilTrue(() => topDialog() === dlg);
      r.combined = (textOf().includes("Main's own edit.") && /Only in the long version\./.test(tracked("Combined draft")) && !app.dirty) || JSON.stringify([textOf().slice(-120), tracked("Combined draft"), app.dirty]);
      const listed = await call("history", "list", { doc: uid });
      r.kept = listed.entries[0].kind === "combine" && /Combined with the draft “Combined draft”/.test(listed.entries[0].note || "") && listed.current === "v1";
      r.undoInPanel = await untilTrue(() => /Undo Combine/.test(panel().querySelector('[data-act="undorestore"]')?.textContent || ""));
      clickIn(dlg, "Close");
      await p;
      const undo = () => document.querySelector('#status .status-history [data-act="go"]');
      r.undoInStatus = await untilTrue(() => /Undo Combine/.test(undo()?.textContent || ""));
      undo()?.click();
      r.undone = await untilTrue(() => !textOf().includes("Only in the long version.") && textOf().includes("Main's own edit.") && !app.dirty);
      // File ▸ Combine with a Copy…: a Save As copy, changed, combined back into the original
      r.menu = fileItems().some((x) => x.title === "Combine with a Copy…") && fileItems().some((x) => x.title === "Export with History…");
      const copyPath = `${dir}/history-combine-copy.pwf`;
      await call("selftest_next_save", copyPath);
      await app.save(true);
      r.copySaved = samePath(app.path, copyPath) && app.settings.id !== uid;
      endText("Written in the copy.");
      await app.save(false);
      await app.openPath(origPath);
      app.historyCopyPathForTest = copyPath;
      p = app.run("combineCopy");
      // (the report found by its words, given time: on a slow machine combining takes a while)
      const report = () => [...document.querySelectorAll("dialog[open]")].find((d) => /Combined/.test(d.textContent) && /history-combine-copy/.test(d.textContent));
      r.copyReport = await untilTrue(() => !!report(), 60000);
      clickIn(report(), "OK");
      await Promise.race([p, wait(60000)]);
      r.copyCombined = (/Written in the copy\./.test(tracked("history-combine-copy")) && textOf().includes("Main's own edit.")) || JSON.stringify([textOf().slice(-120), tracked("history-combine-copy")]);
      r.copyUndo = /Undo Combine/.test(undo()?.textContent || "");
      // History off: Combine with a Copy… greyed in the File menu, the line after it saying why and
      // opening Settings ▸ History (Export with History… works either way); run anyway, it offers to turn it on first
      r.onEnabled = fileItems().find((x) => x.title === "Combine with a Copy…")?.enabled !== false && !fileItems().some((x) => /^History Is Off/.test(x.title));
      await historySwitch(false);
      const offItems = fileItems();
      r.offGreyed = offItems.find((x) => x.title === "Combine with a Copy…")?.enabled === false && offItems.find((x) => x.title === "Export with History…")?.enabled !== false
        && !searchItems(app.menuSpec()).some((x) => x.id === "combineCopy");
      const why = offItems.find((x) => x.title === "History Is Off: Settings ▸ History…");
      r.offWhy = !!why && offItems.indexOf(why) > offItems.findIndex((x) => x.title === "Combine with a Copy…");
      if (why) {
        app.run(why.action);
        r.offSettings = await untilTrue(() => !!document.querySelector("dialog[open] .history-slot"), 30000);
        const sdlg = document.querySelector("dialog[open] .history-slot")?.closest("dialog");
        clickIn(sdlg, "Cancel");
        await untilTrue(() => !document.querySelector("dialog[open] .history-slot"), 30000);
      }
      // (the offer found by its words: on a slow machine Settings may still be closing)
      p = app.historyCombineCopy();
      const offer = () => [...document.querySelectorAll("dialog[open]")].find((d) => /Combining is kept by History/.test(d.textContent));
      r.offAsked = await untilTrue(() => !!offer(), 30000) && /Turn On History/.test(offer().textContent);
      clickIn(offer(), "Cancel");
      r.offRefused = (await Promise.race([p, wait(30000).then(() => "still asking")])) === null && !app.historyOn();
    } finally {
      app.historyCopyPathForTest = null;
      for (const d of [...document.querySelectorAll("dialog[open]")].reverse()) clickIn(d, "Cancel") || clickIn(d, "Close") || clickIn(d, "OK");
      if (app.el.historyNotices) app.el.historyNotices.replaceChildren();
      app.dirty = false;
      await historySwitch(true);
    }
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("File ▸ Export with History…: the document saved, then a copy of its file with its whole history inside; opened with History off, prose offers to turn it on and brings the history in (its named checkpoint and drafts there); opened again, nothing more", async () => {
    const r = {};
    // (a document of its own: not one the checks before left open, whose last save may still be landing)
    await app.newDocument(true);
    app.path = `${dir}/history-export-source.pwf`;
    app.name = "history-export-source";
    try {
      if (!app.historyOn()) await historySwitch(true);
      endText("Exported text.");
      await app.save(false);
      const uid = app.settings.id;
      await call("history_checkpoint", app.docId, app.payload(v.state.doc), "Sent to Sam", app.path, app.name);
      await call("history", "new_version", { doc: uid, name: "Short version", switch: false });
      const out = `${dir}/history-exported.pwf`;
      app.historyExportPathForTest = out;
      const got = await app.exportWithHistory();
      r.exported = !!got && samePath(got.path, out) && (await call("file_stamp", out)) !== null;
      // (as on another computer: this one forgets the document's history, History off)
      await call("history", "forget", { doc: uid });
      await historySwitch(false);
      const p = app.openPath(out);
      const dlg = await settleDialog(p);
      r.offered = /carries its history/.test(dlg?.textContent || "") && /Turn On History/.test(dlg.textContent);
      clickIn(dlg, "Turn On History");
      await p;
      r.on = app.historyOn() && app.settings.id === uid && textOf().includes("Exported text.");
      const listed = await call("history", "list", { doc: uid });
      r.cameIn = listed.entries.some((e) => e.note === "Sent to Sam") && listed.versions.some((x) => x.name === "Short version");
      r.said = /history came in/i.test(app.statusParts?.flash?.text || "");
      // (opened again: nothing new, nothing asked)
      const again = await call("history_import", out);
      r.again = again && again.status === "unchanged";
    } finally {
      app.historyExportPathForTest = null;
      for (const d of [...document.querySelectorAll("dialog[open]")].reverse()) clickIn(d, "Cancel") || clickIn(d, "Close") || clickIn(d, "Not Now");
      app.dirty = false;
      await historySwitch(true);
    }
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("Google Docs (a stand-in for Google): Setup… walks through a key that lasts; Send makes a Google Doc and remembers it; sent again, it asks: a new one unless you choose to replace one, and co-authors' edits and comments there are said before anything is replaced; Bring Back asks which, one too big for Google to hand over says how by hand, and an ended sign-in asks to sign in again", async () => {
    const r = {};
    await ensureSaved("google-docs-alone");
    app.selftestNoBrowser = true;
    app.selftestOpened = [];
    const kept = { googleDoc: app.settings.googleDoc, googleDocs: app.settings.googleDocs };
    Object.assign(app.settings, { googleDoc: null, googleDocs: [] });
    let dlg = null;
    const asks = (re) => untilTrue(() => (dlg = [...document.querySelectorAll("dialog.prose-dialog[open]")].at(-1)) && re.test(dlg.textContent), 30000);
    const press = (label) => clickIn(dlg, label);
    const files = async () => (await call("selftest_google", "look")).files;
    const list = () => app.settings.googleDocs;
    try {
      // Setup…, with no key: Google's Personal mode, step by step
      let p = app.googleSetup();
      r.setup = await asks(/Personal mode.*Desktop app.*Continue.*Download JSON.*Choose the Key File/s) && !/test user/i.test(dlg.textContent);
      press("Open Google’s Page");
      r.page = app.selftestOpened.at(-1) === "https://console.cloud.google.com/auth/overview/personal";
      press("Done");
      await p;
      await call("selftest_google", "on");
      p = app.googleSetup();
      r.signedIn = await asks(/Signed in to Google as someone@example\.org/);
      press("Done");
      await p;
      // Sent: no window in the way the first time
      app.dirty = false;
      const one = await app.sendToGoogle();
      r.sent = !!one && one.id === "FILE1" && !!one.version && app.selftestOpened.at(-1) === one.link && app.dirty && list().length === 1;
      // Again: a new one is what's chosen; the one before, with Ana's work in it, isn't replaced unasked
      p = app.sendToGoogle();
      r.asked = await asks(/A new Google Doc.*Replace the text/s) && dlg.querySelector('[value="new"]').checked;
      await call("selftest_google", "edit", { id: "FILE1", by: "Ana", comments: 2 });
      dlg.querySelector('[value="old"]').click();
      press("Send");
      r.warned = await asks(/Bring It Back First/) && /changed by Ana/.test(dlg.textContent) && /2 comments/.test(dlg.textContent);
      press("Send as a New Google Doc");
      const two = await p;
      r.asNew = !!two && two.id === "FILE2" && list().map((d) => d.id).join() === "FILE2,FILE1" && Object.keys(await files()).length === 2;
      // Replaced, nobody having touched it
      p = app.sendToGoogle();
      await asks(/Replace the text/);
      dlg.querySelector('[value="old"]').click();
      press("Send");
      const again = await p;
      r.replaced = !!again && again.id === "FILE2" && Object.keys(await files()).length === 2 && list().length === 2;
      // Bring Back: which one
      p = app.fetchFromGoogle();
      r.which = await asks(/Which Google Doc/) && dlg.querySelectorAll(".google-row").length === 2;
      dlg.querySelector('[value="FILE1"]').click();
      press("Bring Back");
      r.combined = await asks(/compared with/);
      press("OK");
      await p;
      r.when = !!list().find((d) => d.id === "FILE1").fetched && !list().find((d) => d.id === "FILE2").fetched;
      // Too big for Google to hand over
      await call("selftest_google", "trouble", { export_limit: 10, no_long: true });
      p = app.fetchFromGoogle();
      await asks(/Which Google Doc/);
      press("Bring Back");
      r.byHand = await asks(/downloaded by hand/) && /10 MB/.test(dlg.textContent);
      press("Download in Browser");
      r.link = await untilTrue(() => /exportFormat=docx/.test(app.selftestOpened.at(-1)));
      await asks(/downloaded by hand/);
      press("Close");
      await p;
      // The sign-in ended
      await call("selftest_google", "trouble", { revoked: true });
      p = app.fetchFromGoogle();
      await asks(/Which Google Doc/);
      press("Bring Back");
      r.ended = await asks(/Sign in to Google again/) && /has ended/.test(dlg.textContent);
      press("Cancel");
      await p;
      p = app.googleSetup();
      r.endedSetup = await asks(/sign-in \(someone@example\.org\) has ended/);
      press("Done");
      await p;
    } finally {
      for (const d of [...document.querySelectorAll("dialog[open]")].reverse()) clickIn(d, "Cancel") || clickIn(d, "Done") || clickIn(d, "Close");
      await call("selftest_google", "off").catch(() => {});
      app.selftestNoBrowser = false;
      Object.assign(app.settings, kept);
    }
    return Object.values(r).every((x) => x === true) || JSON.stringify({ ...r, now: dlg && dlg.textContent.slice(0, 200) });
  });

  await check("History's GitHub backup (a stand-in for GitHub): while this copy isn't set up, Settings ▸ History says so and what to do meanwhile, with nothing to press; Settings ▸ History signs in with a code, then shows the switches for backing up; the panel's foot says when it was backed up, with Back Up Now; File ▸ Restore from Backup… only while signed in; Sign Out takes it all away again", async () => {
    const r = {};
    await ensureSaved("history-backup-alone");
    app.selftestNoBrowser = true;
    try {
      if (!app.historyOn()) await historySwitch(true);
      await app.save(false);
      const uid = app.settings.id;
      // Not set up (this copy has no GitHub App: githubapp.json empty): Settings ▸ History says so in one line
      let p = app.citationSources();
      let dlg = null;
      await untilTrue(() => (dlg = document.querySelector("dialog[open] .backup-slot")?.closest("dialog")));
      const row = () => dlg && dlg.querySelector(".backup-slot .labapp-history-account");
      r.saysSo = await untilTrue(() => /isn't set up in this copy of prose yet/.test(row()?.textContent || "") && /Export with History…/.test(row().textContent));
      r.notSetUp = !!row() && !dlg.querySelector(".backup-slot button") && !dlg.querySelector('.history-slot [data-key="backup"]');
      clickIn(dlg, "Cancel");
      await p;
      await call("selftest_github", true);
      await app.backupFollow();
      r.noMenu = !fileItems().some((x) => x.title === "Restore from Backup…");
      let listed = await call("history", "list", { doc: uid });
      r.noLine = !listed.backup.available;
      // Settings ▸ History: Sign In to GitHub…, a code, then signed in (labapp's sign-in line)
      p = app.citationSources();
      await untilTrue(() => (dlg = document.querySelector("dialog[open] .backup-slot")?.closest("dialog")));
      const slot = () => dlg && dlg.querySelector(".backup-slot");
      r.signInOffered = await untilTrue(() => slot()?.querySelector('[data-act="signin"]')?.textContent.trim() === "Sign In to GitHub…");
      r.noSwitch = !dlg.querySelector('.history-slot [data-key="backup"]');
      slot().querySelector('[data-act="signin"]').click();
      r.code = await untilTrue(() => /WDJB-MJHT/.test(slot()?.textContent || "") || /Signed in to GitHub as/.test(slot()?.textContent || ""));
      r.signedIn = await untilTrue(() => /Signed in to GitHub as selftest/.test(slot()?.textContent || ""), 8000) || slot()?.textContent || "";
      r.switch = await untilTrue(() => !!dlg.querySelector('.history-slot [data-key="backup"]'));
      r.menu = await untilTrue(() => fileItems().some((x) => x.title === "Restore from Backup…"));
      clickIn(dlg, "Cancel");
      await p;
      // Backing up on, only when asked: the panel's foot and Back Up Now
      await call("history", "set_settings", { changes: { backup: true, backup_when: "manual" } });
      p = app.openHistory();
      dlg = await settleDialog();
      const panel = () => dlg.querySelector(".labapp-history");
      await untilTrue(() => panel()?.querySelector('[data-act="backup"]'));
      r.line = /Not backed up yet/.test(panel().querySelector(".labapp-history-backup")?.textContent || "");
      panel().querySelector('[data-act="backup"]').click();
      r.backedUp = await untilTrue(async () => (await call("history", "backup_state", { doc: uid })).last_ok, 15000);
      const repos = (await call("selftest_github", true)).repos;
      r.private = repos.length === 1 && repos[0].startsWith("selftest/prose-");
      clickIn(dlg, "Close");
      await p;
      // Sign Out: nothing offered any more
      p = app.citationSources();
      await untilTrue(() => (dlg = document.querySelector("dialog[open] .backup-slot")?.closest("dialog")));
      r.out = await untilTrue(() => slot()?.querySelector('[data-act="signout"]')) || (dlg ? slot()?.textContent : [...document.querySelectorAll("dialog[open]")].map((d) => d.textContent.slice(0, 80)).join(" | ") || "no dialog");
      slot()?.querySelector('[data-act="signout"]')?.click();
      const asking = () => [...document.querySelectorAll("dialog[open]")].find((d) => d !== dlg && /backups already there stay/.test(d.textContent));
      r.outAsked = await untilTrue(() => !!asking());
      clickIn(asking(), "Sign Out");
      r.signedOut = await untilTrue(() => !!slot()?.querySelector('[data-act="signin"]')) && await untilTrue(() => !dlg.querySelector('.history-slot [data-key="backup"]'));
      r.menuGone = await untilTrue(() => !fileItems().some((x) => x.title === "Restore from Backup…"));
      clickIn(dlg, "Cancel");
      await p;
      listed = await call("history", "list", { doc: uid });
      r.lineGone = !listed.backup.available;
    } finally {
      app.selftestNoBrowser = false;
      for (const d of [...document.querySelectorAll("dialog[open]")].reverse()) clickIn(d, "Cancel") || clickIn(d, "Close");
      await call("history", "set_settings", { changes: { backup: false, backup_when: "named" } }).catch(() => {});
      await call("selftest_github", false).catch(() => {});
      await app.backupFollow();
      await historySwitch(true);
    }
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("File ▸ History… ▸ Compare…: a checkpoint compared with the document as it is, or with another checkpoint, side by side: the older one on the left under its date, the newer on the right, unsaved changes and all", async () => {
    const r = {};
    await ensureSaved("history-compare-alone");
    const before = app.prefs.compareView || "tracked";
    try {
      if (!app.historyOn()) await historySwitch(true);
      endText("Compare base.");
      await app.save(false);
      endText("Compare later.");
      await app.save(false);
      endText("Not saved yet.");
      const name = app.name;
      const p = app.openHistory();
      const dlg = await settleDialog(p);
      const panel = () => dlg.querySelector(".labapp-history");
      const rows = () => [...(panel()?.querySelectorAll(".labapp-history-row") || [])];
      await untilTrue(() => rows().length >= 2);
      r.button = !!panel().querySelector('[data-act="compare"]');
      rows()[1].click();   // (the save before the last: "Compare base.")
      await wait(40);
      panel().querySelector('[data-act="compare"]').click();
      const asking = () => [...document.querySelectorAll("dialog[open]")].find((d) => d.querySelector(".cmp-other"));
      await untilTrue(() => !!asking());
      const ask = asking();
      const options = [...ask.querySelectorAll(".cmp-other option")];
      r.choices = options.length >= 2 && options[0].textContent === "The document as it is now" && ask.querySelector(".cmp-other").value === "" && ask.querySelectorAll('input[name="cmp-view"]').length === 2;
      ask.querySelector('input[name="cmp-view"][value="beside"]').checked = true;
      ask.querySelector(".dialog-buttons button.primary").click();
      await untilTrue(() => !!app.sideBySide);
      await p;   // (the panel closed for it)
      await wait(200);
      const sbs = app.sideBySide;
      const seen = (side) => {
        const root = sbs.el.querySelector(`.sbs-${side} .ProseMirror`), walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let out = "";
        for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.parentElement.getClientRects().length && getComputedStyle(n.parentElement).visibility !== "hidden") out += `${n.nodeValue} `;
        return out;
      };
      const old = seen("old"), now = seen("new");
      r.older = /Compare base\./.test(old) && !/Compare later|Not saved yet/.test(old);
      r.newer = /Compare base\./.test(now) && /Compare later\./.test(now) && /Not saved yet\./.test(now);
      const heads = [sbs.el.querySelector(".sbs-head-old").textContent, sbs.el.querySelector(".sbs-head-new").textContent];
      r.heads = heads[0].includes(`${name}, 20`) && heads[1].includes(`${name}, as it is now`);
      r.unsavedCopy = !app.path && app.settings.id == null;   // (the comparison is a document of its own, not the one compared)
    } finally {
      app.closeSideBySide();
      app.dirty = false;
      app.prefs = { ...app.prefs, compareView: before };
      await call("prefs_set", { compareView: before }).catch(() => {});
      for (const d of [...document.querySelectorAll("dialog[open]")].reverse()) clickIn(d, "Cancel") || clickIn(d, "Close");
      await historySwitch(true);
    }
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("Settings ▸ History: every option, off until it's switched on (asked first); a choice is kept as it's made; the File menu follows", async () => {
    const r = {};
    try {
      const p = app.citationSources();
      const dlg = await settleDialog(p);
      const box = dlg?.querySelector(".history-slot .labapp-history-settings");
      await untilTrue(() => box?.querySelector('[data-key="enabled"]'));
      const keys = [...box.querySelectorAll("[data-key]")].map((x) => x.dataset.key);
      r.knobs = ["enabled", "on_save", "every_minutes", "keep_all_hours", "hourly_days", "daily_days", "weekly_days", "after", "thin_imported", "duplicates", "warn_gb"].every((k) => keys.includes(k));
      r.onFirst = box.querySelector('[data-key="enabled"]').checked && !box.querySelector("fieldset").disabled;
      r.offNote = /nothing new is kept/.test(box.textContent) && /Google Docs or as Word/.test(box.textContent);
      // Turned off the first time: what that means asked first
      let master = box.querySelector('[data-key="enabled"]');
      master.checked = false;
      master.dispatchEvent(new Event("change"));
      let ask = null;
      await untilTrue(() => (ask = topDialog()) !== dlg);
      r.offAsked = /Turn Off History/.test(ask?.textContent || "") && /nothing new is kept/.test(ask?.textContent || "");
      clickIn(ask, "Turn Off");
      await untilTrue(() => box.querySelector("fieldset").disabled);
      const offRules = (await call("history", "settings", {})).rules;
      r.off = offRules.enabled === false && offRules.chosen === true && offRules.told_off === true;
      master = box.querySelector('[data-key="enabled"]');
      master.checked = true;
      master.dispatchEvent(new Event("change"));
      ask = null;
      await untilTrue(() => (ask = topDialog()) !== dlg);
      r.asked = /Turn On History/.test(ask?.textContent || "");
      clickIn(ask, "OK");
      await untilTrue(() => !box.querySelector("fieldset").disabled);
      r.on = (await call("history", "settings", {})).rules.enabled === true;
      const every = box.querySelector('[data-key="every_minutes"]');
      every.value = "30";
      every.dispatchEvent(new Event("change"));
      r.minutes = await untilTrue(async () => (await call("history", "settings", {})).rules.every_minutes === 30);
      clickIn(dlg, "Cancel");
      await p;
      r.menu = app.historyOn() && !fileItems().some((x) => x.title === "Browse Versions…");
    } finally {
      await call("history", "set_settings", { changes: { every_minutes: 10 } }).catch(() => {});
      await historyImported();
      await historySwitch(true);
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  // Home ▸ File: Save, Save As and (History on) Checkpoint (selftest-saveicons.js)
  await saveIconsChecks({ check, app });
  await caretChecks({ check, app });
  await togetherChecks({ check, app });
  await sharingChecks({ check, app });
  await trackedChecks({ check, app });
  await refsChangesChecks({ check, app });
  await liveChecks({ check, app });
  await layoutChecks({ check, app });
  await figureDragChecks({ check, app });

  await check("a Word file from Google Docs: Paperpile's citations become citations, look-alikes are chosen, replies threaded", async () => {
    const files = await call("selftest_paperpile_docx");
    app.prefs = await call("prefs_set", { bib_files: [files.bib] });
    app.dirty = false;
    const p = app.importWord(files.docx);
    let dlg = null;
    for (let i = 0; i < 80 && !(dlg = document.querySelector("dialog[open] select[data-code]")?.closest("dialog")); i++) await wait(50);
    const selects = dlg ? [...dlg.querySelectorAll("select[data-code]")] : [];
    const offered = selects.map((x) => x.value).join(",") === "lindqvistA,lindqvistB" && dlg.textContent.includes("Darwin, 1859")
      && dlg.textContent.includes("1 of 4 Paperpile citations is now");
    [...(dlg?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Link These")?.click();
    await p;
    const keysNow = () => { const k = []; v.state.doc.descendants((n) => { if (n.type === N.citation) k.push(n.attrs.keys.join("+")); return true; }); return k; };
    const linked = JSON.stringify(keysNow()) === JSON.stringify(["lindqvistA", "lindqvistA+lindqvistB+okafor2020", "brandt2019+marsh1984"]);
    const refs = ["lindqvistA", "lindqvistB", "okafor2020", "brandt2019", "marsh1984"].every((id) => app.references.some((r) => r.id === id));
    const thread = app.comments.threads["0"];
    const threaded = !!thread && thread.thread.length === 2 && thread.thread[1].author === "Ben";
    let emptyHeading = false;
    v.state.doc.forEach((n) => { if (n.type === N.heading && !n.textContent.trim()) emptyHeading = true; });
    // Linking the look-alikes is one change: Undo puts them back as text
    app.run("undo");
    const undone = keysNow().length === 1;
    app.run("redo");
    const redone = keysNow().length === 3;
    app.prefs = await call("prefs_set", { bib_files: [] });
    const got = { offered, linked, refs, threaded, noEmptyHeading: !emptyHeading, undone, redone };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, keys: keysNow(), choices: selects.map((x) => x.value) });
  });

  // LaTeX in and out (2 Dec 2026: latexio.js, latexin.py, latexout.py)
  const latexDialog = async () => {
    let dlg = null;
    for (let i = 0; i < 300 && !(dlg = [...document.querySelectorAll("dialog[open]")].find((d) => d.querySelector("h2")?.textContent === "Opened from LaTeX")); i++) await wait(50);
    return dlg;
  };
  const latexParts = () => {
    const got = { heads: [], cites: [], xrefs: [], figs: [], tables: [], eqs: [] };
    v.state.doc.descendants((n) => {
      if (n.type === N.heading) got.heads.push(n.textContent);
      if (n.type === N.citation) got.cites.push(n.attrs.keys.join("+"));
      if (n.type === N.xref) got.xrefs.push(`${n.attrs.target}:${n.attrs.form}`);
      if (n.type === N.figure) got.figs.push(`${n.attrs.id}:p${n.attrs.page}:${n.attrs.asset ? "asset" : "none"}:${n.firstChild.textContent}`);
      if (n.type === N.table_figure) got.tables.push(`${n.attrs.id}:${n.firstChild.textContent}`);
      if (n.type === N.math_display) got.eqs.push(`${n.attrs.id}:${n.attrs.tex}`);
      return true;
    });
    return got;
  };
  await check("a LaTeX project folder dropped on the window opens as a new document: headings, citations with refs.bib's references, the figure's page placed from its file, the table, the numbered equation and cross-references; the LaTeX files are left as they were, and what couldn't come in is listed", async () => {
    const files = await call("selftest_latex_project");
    app.dirty = false;
    const p = app.dropFiles([files.folder]);
    const dlg = await latexDialog();
    const said = dlg ? dlg.textContent : "";
    dlg?.querySelector(".dialog-buttons button.primary")?.click();
    await p;
    const parts = latexParts();
    const got = {
      title: v.state.doc.firstChild.type === N.title && v.state.doc.firstChild.textContent === "Leaf shape in Betula",
      authors: (app.meta.authors || []).map((a) => a.family).join(",") === "Doe,Roe",
      heads: parts.heads.join("|") === "Introduction|Methods",
      cites: parts.cites.join("|") === "smith2020+doe2019|smith2020",
      refs: ["smith2020", "doe2019"].every((id) => app.references.some((r) => r.id === id)),
      figure: parts.figs.join("|") === "fig-leaf:p2:asset:Leaf outlines.",
      table: parts.tables.join("|") === "tbl-n:Trees measured.",
      equation: parts.eqs.join("|") === "eq-area:A = \\pi r^2",
      xrefs: parts.xrefs.join("|") === "fig-leaf:label|tbl-n:label|eq-area:number",
      footnote: !!findNode(N.footnote),
      named: app.name === "Leaf paper" && !app.path && app.dirty,
      listed: /What prose couldn.t take in/.test(said) && said.includes("tikzpicture") && said.includes("\\todo") && said.includes("Brought in: 2 headings, 1 figure, 1 table, 1 equation"),
      untouched: (await call("selftest_latex_project", files.folder)).hash === files.hash,
    };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, parts, said: said.slice(0, 400) });
  });

  await check("File ▸ Open with an Overleaf zip: the same document, the zip only read", async () => {
    const files = await call("selftest_latex_project");
    app.dirty = false;
    const p = app.openPath(files.zip);
    const dlg = await latexDialog();
    dlg?.querySelector(".dialog-buttons button.primary")?.click();
    await p;
    const parts = latexParts();
    const got = { dialog: !!dlg, name: app.name === "Leaf paper", figure: parts.figs.join("|") === "fig-leaf:p2:asset:Leaf outlines.",
      cites: parts.cites.length === 2, table: parts.tables.length === 1, untouched: (await call("selftest_latex_project", files.folder)).hash === files.hash };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, parts });
  });

  await check("Edit ▸ Copy as LaTeX (and on the right-click menu): the selection's LaTeX on the clipboard, citations as \\citep (\\citet where one names its authors in the text), the table as booktabs, the figure as \\includegraphics of its file", async () => {
    const files = await call("selftest_latex_project");
    app.dirty = false;
    const p = app.dropFiles([files.folder]);
    (await latexDialog())?.querySelector(".dialog-buttons button.primary")?.click();
    await p;
    v.dispatch(v.state.tr.setSelection(new AllSelection(v.state.doc)));
    v.focus();
    // (right-click: the item, on while something is selected)
    const at = v.coordsAtPos(v.state.doc.child(1).nodeSize + 3);
    v.dom.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: at.left + 2, clientY: at.top + 4 }));
    await wait(40);
    const item = [...document.querySelectorAll(".context-menu .cm-item")].find((b) => b.textContent === "Copy as LaTeX");
    const menu = !!item && !item.disabled;
    app.contextMenu.close();
    const edit = app.menuSpec().find((m) => m.title === "Edit").items.some((i) => i && i.action === "copyLatex" && i.title === "Copy as LaTeX");
    const flashed = [], flash = app.flash;
    app.flash = (msg, ...rest) => { flashed.push(msg); return flash.call(app, msg, ...rest); };
    try { await app.run("copyLatex"); } finally { app.flash = flash; }
    const tex = ((await call("copied_text")) || {}).text || "";
    // (the citation of smith2020 on its own names its authors in the text, \citet, where the document
    // keeps a citation's form)
    let alone = null;
    JSON.stringify(docToPandoc(v.state.doc, {}), (k, x) => {
      if (x && x.t === "Cite" && x.c[0].length === 1 && x.c[0][0].citationId === "smith2020") alone ||= x.c[0][0].citationMode?.t;
      return x;
    });
    const got = { menu, edit, said: /^Copied as LaTeX \(\d+ lines\): paste it into your \.tex$/.test(flashed[0] || ""),
      title: tex.startsWith("\\title{Leaf shape in \\emph{Betula}}"),
      cites: tex.includes("\\citep{smith2020, doe2019}") && tex.includes(alone === "AuthorInText" ? "\\citet{smith2020}" : "\\citep{smith2020}"),
      refs: tex.includes("Fig.~\\ref{fig-leaf}") && tex.includes("\\label{fig-leaf}"),
      table: tex.includes("\\begin{tabular}{@{}lr@{}}\n\\toprule\nTree & Leaves \\\\\n\\midrule\nA & 12 \\\\\n\\bottomrule"),
      figure: /\\includegraphics\[page=2[^\]]*\]\{leaf\.pdf\}/.test(tex),
      equation: tex.includes("\\begin{equation}\nA = \\pi r^2\n\\label{eq-area}\n\\end{equation}") };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, tex: tex.slice(0, 900) });
  });

  await check("pasting text that is clearly LaTeX makes it prose's own (a heading, citations matched to your library by key, a table, a numbered equation), and ⌘Z straight after gives back the text as pasted; a Windows path with backslashes and a % paste as text", async () => {
    const files = await call("selftest_latex_project");
    app.prefs = await call("prefs_set", { bib_files: [files.folder + "/refs.bib"] });
    app.dirty = false;
    await app.newDocument(true);
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create(null, schema.text("Start."))));
    const tex = "\\section{Results}\\label{sec:res}\nLeaves grew \\citep{smith2020} as \\citet{doe2019} saw (Table~\\ref{tab:x}).\n"
      + "\\begin{equation}\\label{eq:g}\ng = \\frac{\\Delta L}{\\Delta t}\n\\end{equation}\n"
      + "\\begin{table}\\caption{Growth.}\\label{tab:x}\\begin{tabular}{lr}\\toprule Tree & cm\\\\ \\midrule A & 3\\\\ \\bottomrule\\end{tabular}\\end{table}\n";
    const paste = async (text) => {
      v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
      v.focus();
      app.lastLatexPaste = null;
      // (on a Mac, the clipboard itself and WebKit's own paste; elsewhere, the paste event as the web view sends it)
      if (IS_MAC && await call("selftest_latex_clipboard", text)) {
        try { await call("selftest_edit", "paste"); await wait(150); } finally { await call("selftest_latex_clipboard", null); }
      } else {
        const dt = new DataTransfer();
        dt.setData("text/plain", text);
        v.dom.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      }
      for (let i = 0; i < 100 && !app.lastLatexPaste; i++) await wait(50);
      await wait(100);
    };
    const got = {};
    try {
      await paste(tex);
      const parts = latexParts();
      got.converted = !!app.lastLatexPaste;
      got.heading = parts.heads.join("|") === "Results";
      got.cites = parts.cites.join("|") === "smith2020|doe2019";
      got.refs = ["smith2020", "doe2019"].every((id) => app.references.some((r) => r.id === id));
      got.table = parts.tables.join("|") === "tbl-x:Growth.";
      got.equation = parts.eqs.length === 1 && parts.eqs[0].startsWith("eq-g:g = \\frac");
      got.xref = parts.xrefs.join("|") === "tbl-x:label";
      // ⌘Z straight after: the text as pasted
      app.run("undo");
      got.undone = v.state.doc.textContent.includes("\\section{Results}\\label{sec:res}") && latexParts().tables.length === 0;
      app.run("undo");
      got.gone = !v.state.doc.textContent.includes("\\section");
      // Not LaTeX: as text
      const before = app.references.length;
      await paste("C:\\Users\\matt\\Documents and 50% of the trees");
      got.plain = !app.lastLatexPaste && v.state.doc.textContent.includes("C:\\Users\\matt\\Documents and 50% of the trees") && app.references.length === before;
    } finally {
      app.prefs = await call("prefs_set", { bib_files: [] });
    }
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, parts: latexParts(), text: v.state.doc.textContent.slice(0, 300) });
  });

  await check("an in-house template: File ▸ New starts with its sections (editable), in its look, and typesets", async () => {
    app.dirty = false;
    app.prefs.last_journal = "biorxiv_house";
    await app.newDocument(true);
    const heads = [];
    v.state.doc.forEach((n) => { if (n.type === N.heading) heads.push(n.textContent); });
    const sections = ["Abstract", "Short summary", "Introduction", "Materials and Methods", "Discussion", "Author contributions",
      "Figures", "Tables", "Supplemental Materials", "References"].every((h) => heads.includes(h));
    let short = null;
    v.state.doc.forEach((n, pos) => { if (!short && n.type === N.heading && n.textContent === "Short summary") short = pos; });
    v.dispatch(v.state.tr.insertText(" for the press", short + 1 + "Short summary".length));
    const editable = v.state.doc.nodeAt(short).textContent === "Short summary for the press";
    const look = app.el.page.style.getPropertyValue("--h1-color") === "#1c4587" && app.el.page.classList.contains("xref-bold")
      && app.el.page.style.getPropertyValue("--title-align") === "left" && app.journal().name === "bioRxiv (house style)";
    await app.render();
    // (the front matter and the two columns on page 1, the end from page 2: the template's sections)
    const rendered = !(app.statusParts.render && app.statusParts.render.error) && app.pageCount >= 2;
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const got = { sections, editable, look, rendered };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, heads, pages: app.pageCount });
  });
  await check("an in-house template's id from before it was renamed (the app's renamedJournals): a document saved with it opens in that template, as the template, and File ▸ New after choosing it under that id starts in it", async () => {
    const [old, now] = Object.entries(app.info.renamedJournals || {})[0] || [];
    if (!old) return "the app's info has no renamed journal";
    app.dirty = false;
    app.prefs.last_journal = old;
    await app.newDocument(true);
    const fresh = app.settings.journal === now && app.journal().name === "bioRxiv (house style)";
    // (the document as a file saved before the rename comes back from open_document: its settings with the old id)
    const pandoc = docToPandoc(v.state.doc, app.meta);
    app.loadResult({ docId: app.docId, path: null, name: "Old id", pandoc, references: [], review: { comments: {} },
      settings: { journal: old, submission: false, versions: { list: [{ name: "Preprint", journal: old }], shown: null, all: old } } }, false);
    await new Promise((r) => setTimeout(r, 300));
    const opened = app.settings.journal === now && app.journal().name === "bioRxiv (house style)"
      && app.el.page.style.getPropertyValue("--h1-color") === "#1c4587" && app.settings.versions?.list?.[0]?.journal === now
      && app.settings.versions?.all === now;
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const got = { fresh, opened };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, journal: app.settings.journal, versions: app.settings.versions });
  });

  await check("bioRxiv (house style): Typeset Pages show the main text in two columns under the front matter, on its first page; the typing view stays one column", async () => {
    app.dirty = false;
    app.prefs.last_journal = "biorxiv_house";
    await app.newDocument(true);
    let intro = null;
    v.state.doc.forEach((n, pos) => { if (intro === null && n.type === N.heading && n.textContent === "Introduction") intro = pos + n.nodeSize; });
    const words = "The trees grew through the season and were measured each week, branch by branch. ".repeat(70);
    v.dispatch(v.state.tr.insert(intro, N.paragraph.create(null, schema.text(words))));
    await app.render();
    const res = app.lastRender;
    const img = new Image();
    img.src = pageUrl(app.docId, res.rev, 0, 0.6);
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    // (dark pixels in a box of the page: fractions of its width and height)
    const ink = (x0, x1, y0, y1) => {
      let n = 0;
      for (let y = Math.round(y0 * c.height); y < y1 * c.height; y++) {
        for (let x = Math.round(x0 * c.width); x < x1 * c.width; x++) { const i = (y * c.width + x) * 4; if (px[i] + px[i + 1] + px[i + 2] < 300) n++; }
      }
      return n;
    };
    // The page's lower part: text either side of the 0.25 in gap down its middle; its top (the front
    // matter) across the middle
    const left = ink(0.1, 0.45, 0.65, 0.88), right = ink(0.55, 0.9, 0.65, 0.88), gap = ink(0.492, 0.508, 0.65, 0.88);
    const across = ink(0.3, 0.7, 0.05, 0.3) > 0;
    const oneColumn = getComputedStyle(v.dom).columnCount === "auto" || getComputedStyle(v.dom).columnCount === "1";
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const got = { left: left > 50, right: right > 50, gap: gap === 0, across, oneColumn };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, ink: [left, right, gap] });
  });

  await check("bioRxiv (house style): a figure of any width up to 180 mm passes Check, its size line saying when it prints scaled to the 7 in text width; a wider one is a warning", async () => {
    app.dirty = false;
    app.prefs.last_journal = "biorxiv_house";
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    let intro = null;
    v.state.doc.forEach((n, pos) => { if (intro === null && n.type === N.heading && n.textContent === "Introduction") intro = pos + n.nodeSize; });
    v.dispatch(v.state.tr.insert(intro, N.figure.create({ id: "fig-bxsize", asset: info.asset, width: 120, height: 80 }, N.figcaption.create(null, schema.text("Sizes.")))));
    const at = () => { let p = null; v.state.doc.descendants((n, pos) => { if (n.type === N.figure && n.attrs.id === "fig-bxsize") p = pos; return p === null; }); return p; };
    const size = async (width, height) => {
      v.dispatch(v.state.tr.setNodeMarkup(at(), null, { ...v.state.doc.nodeAt(at()).attrs, width, height }));
      await wait(50);
      const line = v.nodeDOM(at()).querySelector(".figure-meta");
      return { line: line.textContent, warn: line.classList.contains("warn"), says: app.checkIssues().filter((x) => /mm (wide|deep)/.test(x.text)) };
    };
    const between = await size(120, 80), his = await size(180, 120), wide = await size(185, 120);
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const got = { between: /fits full width \(177\.8 mm\)/.test(between.line) && !between.warn && between.says.length === 0,
      his: /fits \(up to 180 mm\), printed at 98\.8% to fit the text area/.test(his.line) && !his.warn && his.says.length === 0,
      wide: wide.warn && wide.says.length === 1 && wide.says[0].severity === "warning" && /185 mm wide; bioRxiv \(house style\) takes figures of any size up to 180 mm wide/.test(wide.says[0].text) };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, lines: [between.line, his.line, wide.line], says: wide.says.map((x) => x.text) });
  });

  await check("bioRxiv (house style): a double-click on the running head opens Document Info at Short title; with one set, the page header reads “Dawes et al. <Short title>”", async () => {
    app.dirty = false;
    app.prefs.last_journal = "biorxiv_house";
    await app.newDocument(true);
    await app.render();
    // (a real double-click on page 1's top margin when the pages are showing; else the same call)
    const box = app.el.preview.querySelector(".preview-page");
    const r = box && box.getBoundingClientRect();
    if (r && r.height) box.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, clientX: r.left + r.width * 0.2, clientY: r.top + r.height * 0.03 }));
    else app.pageDoubleClick(1, 0.03);
    const dlg = await settleDialog();
    const short = dlg && dlg.querySelector(".short-title");
    const focused = !!short && document.activeElement === short;
    const given = dlg.querySelectorAll(".author .given"), family = dlg.querySelectorAll(".author .family");
    given[0].value = "Malcolm"; family[0].value = "Dawes";
    dlg.querySelector(".add-author").click();
    const rows = dlg.querySelectorAll(".author");
    rows[1].querySelector(".given").value = "Dana"; rows[1].querySelector(".family").value = "Park";
    short.value = "Shoot elongation in sunflower";
    short.dispatchEvent(new Event("input"));
    const counted = dlg.querySelector(".short-count").textContent === "4 words · 29 characters";
    dlg.querySelector(".dialog-buttons button.primary").click();
    await wait(60);
    const saved = app.meta["short-title"] === "Shoot elongation in sunflower";
    await app.render();
    const head = await call("selftest_page_head", app.docId, "biorxiv_house", 1);
    const printed = head.includes("Dawes et al. Shoot elongation in sunflower");
    // (a double-click lower on the page is not on the running head)
    const below = !app.pageDoubleClick(1, 0.5);
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const got = { focused, counted, saved, printed, below };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, head, count: dlg.querySelector(".short-count")?.textContent });
  });

  await check("bioRxiv (house style): in Print Preview too, a double-click on a sheet's running head opens Document Info at Short title (the preview closed for it); lower on the sheet it does nothing", async () => {
    app.dirty = false;
    app.prefs.last_journal = "biorxiv_house";
    await app.newDocument(true);
    await app.render();
    const dbl = (fy) => {
      const sheet = document.querySelector(".print-preview .pp-sheet"), r = sheet.getBoundingClientRect();
      sheet.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true, clientX: r.left + r.width * 0.2, clientY: r.top + r.height * fy }));
    };
    await app.printPreview.show();
    const opened = app.printPreview.open && !!document.querySelector(".print-preview .pp-sheet");
    // (lower on the sheet: nothing, the preview still open)
    dbl(0.5);
    const none = !(await settleDialog()) && app.printPreview.open;
    dbl(0.03);
    const dlg = await settleDialog();
    const short = dlg && dlg.querySelector(".short-title");
    const got = { opened, none, closed: !app.printPreview.open, info: !!short, focused: !!short && document.activeElement === short };
    if (dlg) clickIn(dlg, "Cancel");
    await wait(60);
    app.prefs.last_journal = "nature";
    app.dirty = false;
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("bioRxiv (house style): Print Layout has one sheet per typeset page, each starting where its page does, with a Column 2 mark where each page's second column starts; they follow an edit", async () => {
    app.dirty = false;
    app.prefs.last_journal = "biorxiv_house";
    await app.newDocument(true);
    const view = { ...app.prefs.view };
    await app.setView({ layout: "print" });
    let intro = null;
    v.state.doc.forEach((n, pos) => { if (intro === null && n.type === N.heading && n.textContent === "Introduction") intro = pos + n.nodeSize; });
    // (sentences of their own, so a line's words are in one place in the text)
    const names = "alder birch cedar dogwood elm fir ginkgo hazel ironwood juniper kauri larch maple nutmeg oak pine quince rowan spruce tamarack".split(" ");
    const para = (k) => N.paragraph.create(null, schema.text(Array.from({ length: 8 }, (_, i) =>
      `The ${names[(k * 7 + i) % names.length]} and ${names[(k * 3 + i * 5 + 1) % names.length]} trees grew through the season and were measured each week. `).join("")));
    v.dispatch(v.state.tr.insert(intro, Array.from({ length: 18 }, (_, k) => para(k))));
    const words = (s) => (s.match(/[A-Za-z][A-Za-z'’-]{2,}/g) || []).map((w) => w.toLowerCase());
    const at = (pos) => words(v.state.doc.textBetween(pos, Math.min(pos + 160, v.state.doc.content.size), " ", " "));
    // Each sheet's first words are its typeset page's first words; each Column 2 mark's, its page's
    // second column's (the pages read back: selftest_page_lines)
    const compare = async () => {
      await app.render();
      await wait(250);
      const { starts, cols } = pagesKey.getState(v.state);
      const off = [];
      for (let p = 1; p <= app.pageCount; p++) {
        const shown = await call("selftest_page_lines", app.docId, app.pageMap.rev, p - 1);
        // (a column's first line; for the second column, not a line across the page's middle: one column there)
        const first = (c) => shown.lines.find((l) => l.col === c && !(c === 1 && l.across) && words(l.text).length >= 1);
        const s = starts.find((x) => x.page === p), c = cols.find((x) => x.page === p), f0 = first(0), f1 = first(1);
        const same = (pos, line) => { const a = at(pos), b = words(line.text).slice(0, 2); return a.slice(0, b.length).join(" ") === b.join(" ") || a[0]?.endsWith(b[0]); };
        if (p > 1 && f0 && !(s && s.pos != null && same(s.pos, f0))) off.push({ p, sheet: f0.text.slice(0, 30), got: s && s.pos != null ? at(s.pos).slice(0, 4).join(" ") : null });
        if (p > 1 && f1 && !(c && same(c.pos, f1))) off.push({ p, column: f1.text.slice(0, 30), got: c ? at(c.pos).slice(0, 4).join(" ") : null });   // (page 1: the front matter across both)
      }
      return { sheets: document.querySelectorAll(".pb-print").length === app.pageCount - 1, marks: document.querySelectorAll(".pb-col").length === cols.length && cols.length >= 2, off };
    };
    const r1 = await compare();
    // An edit: a paragraph added at the Introduction's start; the pages typeset again
    v.dispatch(v.state.tr.insert(intro, para(40)));
    const r2 = await compare();
    await app.setView({ layout: view.layout || "print" });
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const ok = (r) => r.sheets && r.marks && r.off.length === 0;
    return (ok(r1) && ok(r2) && app.pageCount >= 3) || JSON.stringify({ r1, r2, pages: app.pageCount });
  });

  await check("References ▸ Sources opens at once while the libraries are slow to answer, its Zotero line filled in when they do (Windows took a second or two to find Zotero wasn't running, and Settings came late: 9 Dec 2026)", async () => {
    await call("selftest_slow_libraries", 3);
    const until = async (ok, ms) => { const end = performance.now() + ms; while (!ok() && performance.now() < end) await wait(25); return ok(); };
    const t0 = performance.now();
    let p = null, dlg = null;
    const r = {};
    try {
      p = app.citationSources();
      await until(() => (dlg = document.querySelector("dialog[open] .pp-update")?.closest("dialog")), 1500);
      r.soon = !!dlg && performance.now() - t0 < 1500;
      const line = () => dlg?.querySelector(".zotero-line")?.textContent || "";
      r.looking = line() === "Looking for Zotero…";
      r.filled = await until(() => /^(Connected|Not connected)/.test(line()), 8000);
      r.ms = Math.round(performance.now() - t0);
      r.line = line().slice(0, 40);
    } finally {
      await call("selftest_slow_libraries", 0);
      if (!dlg) await until(() => (dlg = document.querySelector("dialog[open] .pp-update")?.closest("dialog")), 5000);   // (come late: closed all the same)
      [...(dlg?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Cancel")?.click();
      if (p) await p;
    }
    return (r.soon && r.looking && r.filled) || JSON.stringify(r);
  });

  await check("References ▸ Sources: Update Now downloads the BibTeX link again and says how many and when", async () => {
    const files = await call("selftest_paperpile_docx");
    const p = app.citationSources();
    let dlg = null;
    for (let i = 0; i < 80 && !(dlg = document.querySelector("dialog[open] .pp-update")?.closest("dialog")); i++) await wait(25);
    // (a file: URL as Windows has it too: file:///D:/…, not file://D:\…)
    dlg.querySelector(".paperpile").value = `file://${/^[A-Za-z]:/.test(files.bib) ? "/" : ""}${files.bib.replace(/\\/g, "/")}`;
    dlg.querySelector(".pp-update").click();
    const line = dlg.querySelector(".pp-status");
    for (let i = 0; i < 200 && !/references/.test(line.textContent); i++) await wait(25);
    const said = /^5 references, last updated today at /.test(line.textContent);
    [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Cancel").click();
    await p;
    app.prefs = await call("prefs_set", { paperpile_url: "" });
    return said || JSON.stringify(line.textContent);
  });

  await check("archive: without a library on this computer (archive not installed), nothing of archive shows: no menu items or buttons, no settings, a pasted [@key] stays text; a library made then brings them", async () => {
    await call("selftest_archive_clear");
    const gone = !(await app.archive.look());
    const actions = () => { const out = []; const walk = (items) => { for (const it of items || []) { if (it && it.action) out.push(it.action); if (it && it.items) walk(it.items); } }; for (const m of app.menuSpec()) walk(m.items); return out; };
    const ribbonItem = (label) => app.ribbonTabs().flatMap((t) => (t.groups || []).flatMap((g) => (g.rows ? g.rows.flat() : g.items || []))).find((it) => it && it.label === label);
    const archiveActions = ["archiveFolder", "sharedLibrary", "publishedVersions"];
    const shown = (label) => { const it = ribbonItem(label); return !!it && (!it.shown || !!it.shown(v.state)); };
    const before = { gone, menus: !actions().some((a) => archiveActions.includes(a)), folder: !shown("Archive Folder"), published: !shown("Published Versions"),
      more: !(ribbonItem("Check References") || {}).more, settings: app.archive.settingsHTML(app.prefs, { libraries: [] }) === "", paste: app.archive.pasteCite("[@Smith2020]") === false,
      sources: !/archive/.test((ribbonItem("Sources") || {}).title || "") };
    await call("selftest_archive_setup");
    const back = await app.archive.look();
    const after = { back, menus: actions().includes("archiveFolder") && actions().includes("publishedVersions"), folder: shown("Archive Folder"), more: !!(ribbonItem("Check References") || {}).more };
    const ok = Object.values(before).every(Boolean) && Object.values(after).every(Boolean);
    return ok || JSON.stringify({ before, after });
  });

  await check("archive: Insert Citation lists an archive library's papers first, saying which library; a co-author's document asks before adding the paper you lack or the key it cites yours by (a notice with Add Them, then Undo) and finds the one you have under another key; the References pane offers Show in archive; a reference dropped from archive's list and Cite in prose become citations", async () => {
    const s = await call("selftest_archive_setup");
    await app.archive.look();   // (archive has a library now: its menu items and buttons come)
    app.dirty = false;
    await app.newDocument(true);
    // 1. Insert Citation: the archive library's paper, said to be archive's, cited with where it came from
    const p = app.insertCitation();
    let dlg = null;
    for (let i = 0; i < 80 && !(dlg = document.querySelector("dialog[open] .cite-picker")?.closest("dialog")); i++) await wait(25);
    const input = dlg.querySelector("input");
    input.value = "Lee root hydraulics";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    let row = null;
    for (let i = 0; i < 200 && !(row = [...dlg.querySelectorAll(".cite-row")].find((r) => /archive ·/.test(r.textContent))); i++) await wait(25);
    const listed = !!row && row.textContent.includes("Selftest library") && [...dlg.querySelectorAll(".cite-row")].indexOf(row) === 0;
    // (a double-click's second press cites it straight away: cite.js)
    row?.dispatchEvent(new MouseEvent("mousedown", { button: 0, detail: 2, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    await p;
    const cited = app.references.find((r) => r.id === s.rootsKey);
    const carried = !!cited && !!cited._archive && cited._archive.library === s.library && cited._archive.id === s.rootsId;
    // 2. A co-author's document: asked first (the setting starts off: 21 Dec 2026), nothing added until
    // Add Them; then the paper you lack added (the notice, with Undo), the one you have found by its DOI
    app.dirty = false;
    await app.openPath(s.doc);
    let note = null;
    for (let i = 0; i < 200 && !(note = document.querySelector(".archive-notice")); i++) await wait(25);
    // (nothing written before Add Them: neither the paper nor the key Livia cites yours by)
    const unasked = await call("selftest_archive_refs", s.library);
    const asked = !!note && /One reference this document cites isn't in your library/.test(note.textContent)
      && unasked.length === 2 && !unasked.some((r) => r.title.startsWith("A chromosome") && (r.aliases || []).includes(s.genomeKey));
    [...(note?.querySelectorAll("button") || [])].find((b) => b.textContent === "Add Them")?.click();
    for (let i = 0; i < 200 && !/was added/.test((note = document.querySelector(".archive-notice"))?.textContent || ""); i++) await wait(25);
    const said = asked && !!note && /1 reference from Livia was added to your library/.test(note.textContent);
    let refs = await call("selftest_archive_refs", s.library);
    const gained = refs.length === 3 && refs.some((r) => r.title.startsWith("Leaf curl"));
    const aliased = refs.some((r) => r.title.startsWith("A chromosome") && r.aliases.includes(s.genomeKey));
    app.refPane.open();
    for (let i = 0; i < 100 && !document.querySelector("#refpane .rp-archive button[data-arch=show]"); i++) await wait(25);
    const pane = document.querySelectorAll("#refpane .rp-archive button[data-arch=show]").length === 2;
    app.refPane.close();
    [...(note?.querySelectorAll("button") || [])].find((b) => b.textContent === "Undo")?.click();
    for (let i = 0; i < 100 && (refs = await call("selftest_archive_refs", s.library)).length !== 2; i++) await wait(25);
    const undone = refs.length === 2;
    // 3. Dropped from archive's list (its link), and archive's Cite in prose
    app.dirty = false;
    await app.newDocument(true);
    v.dispatch(v.state.tr.insertText("Dropped here."));
    const dt = new DataTransfer();
    dt.setData("text/uri-list", `archive://ref/${s.library}/${s.rootsId}`);
    dt.setData("text/plain", `[@${s.rootsKey}]`);
    const para = v.dom.querySelector("p") || v.dom, box = para.getBoundingClientRect();
    para.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, clientX: box.left + 4, clientY: box.top + box.height / 2, bubbles: true, cancelable: true }));
    const citations = () => { const k = []; v.state.doc.descendants((n) => { if (n.type === N.citation) k.push(n.attrs.keys.join("+")); return true; }); return k; };
    for (let i = 0; i < 100 && !citations().length; i++) await wait(25);
    const dropped = JSON.stringify(citations()) === JSON.stringify([s.rootsKey]) && !v.state.doc.textContent.includes("[@");
    app.archiveCite([{ ...cited, id: s.rootsKey }]);
    const sent = citations().length === 2 && app.references.filter((r) => r.id === s.rootsKey).length === 1;
    app.dirty = false;
    const got = { listed, carried, said, gained, aliased, pane, undone, dropped, sent };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, keys: citations(), note: note?.textContent });
  });

  await check("archive: preprints since published: opening a document lists its cited preprints now published (folded, linked, found by archive) with ticks; a folded one keeps its own details; Replace swaps their citations as one Undo (folding in the library first), as tracked changes with Track Changes on; Not Now is remembered, and References ▸ Published Versions… still lists them", async () => {
    const s = await call("selftest_archive_preprints");
    await app.archive.look();
    const cites = () => { const k = []; v.state.doc.descendants((n) => { if (n.type === N.citation) k.push(n.attrs.keys.join("+")); return true; }); return k; };
    const waitFor = async (f, n = 200) => { let x = null; for (let i = 0; i < n && !(x = f()); i++) await wait(25); return x; };
    app.dirty = false;
    await app.openPath(s.doc);
    // 1. The notice: three preprints, each with its journal and year, ticked
    let box = await waitFor(() => document.querySelector(".archive-published"));
    const listed = !!box && /3 preprints you cite have been published/.test(box.textContent) && box.querySelectorAll(".ap-list input:checked").length === 3
      && /Genetics \(2025\)/.test(box.textContent) && /Plant Cell \(2024\)/.test(box.textContent) && /The Plant Journal \(2025\)/.test(box.textContent);
    // 2. Before: the folded preprint's own details in the reference list (not the paper's)
    await waitFor(() => app.refPane.entries.length === 3);
    const flat = (e) => e.html.replace(/\s+/g, " ");   // (pandoc's HTML wraps its lines)
    const before = app.refPane.entries.some((e) => flat(e).includes(s.titles.a));
    // 3. Replace the folded and the linked ones (the found one unticked): every citation swapped, one Undo
    for (const i of box.querySelectorAll(".ap-list input")) i.checked = i.dataset.key !== s.d;
    box.querySelector(".ap-replace").click();
    await waitFor(() => !cites().some((k) => k.includes(s.a)));
    const swapped = JSON.stringify(cites()) === JSON.stringify([s.p, `${s.c}+${s.p}`, s.d]);
    let refs = await call("selftest_archive_refs", s.library);
    const folded = refs.some((r) => r.key === s.c && r.folded.includes(s.b)) && !refs.some((r) => r.key === s.b);
    await waitFor(() => app.refPane.entries.some((e) => flat(e).includes(s.titles.p) && !flat(e).includes("(preprint)")));
    const after = app.refPane.entries.length === 3 && !app.refPane.entries.some((e) => flat(e).includes(s.titles.a));
    undo(v.state, v.dispatch);
    const undone = JSON.stringify(cites()) === JSON.stringify([s.a, `${s.b}+${s.a}`, s.d]);
    // 4. With Track Changes on: References ▸ Published Versions…, the found one: its paper added in archive, the citation a tracked change
    app.run("trackToggle");
    const dp = app.archive.publishedDialog();
    const dlg = await waitFor(() => document.querySelector("dialog[open] .ap-list")?.closest("dialog"));
    const inDialog = !!dlg && dlg.querySelectorAll(".ap-list input").length === 3;
    for (const i of dlg?.querySelectorAll(".ap-list input") || []) i.checked = i.dataset.key === s.d;
    [...(dlg?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Replace")?.click();
    await dp;
    let ins = null, del = null;
    v.state.doc.descendants((n) => { if (n.type === N.citation) { for (const m of n.marks) { if (m.type.name === "insertion") ins = n.attrs.keys; if (m.type.name === "deletion") del = n.attrs.keys; } } return true; });
    refs = await call("selftest_archive_refs", s.library);
    const e = refs.find((r) => r.doi === s.eDoi);
    const tracked = !!e && JSON.stringify(ins) === JSON.stringify([e.key]) && JSON.stringify(del) === JSON.stringify([s.d]) && e.folded.includes(s.d);
    app.run("acceptAll");
    app.run("trackToggle");
    // 5. Not Now: remembered for this document (opened again: no notice), still in Published Versions…
    app.dirty = false;
    await app.openPath(s.doc);
    box = await waitFor(() => document.querySelector(".archive-published"));
    box?.querySelector(".ap-later")?.click();
    await wait(300);
    app.dirty = false;
    await app.openPath(s.doc);
    await waitFor(() => (app.archive.published || []).length === 3);
    await wait(400);
    const quiet = !document.querySelector(".archive-published") && app.archive.published.every((p) => p.notNow);
    const dp2 = app.archive.publishedDialog();
    const dlg2 = await waitFor(() => document.querySelector("dialog[open] .ap-list")?.closest("dialog"));
    const still = !!dlg2 && /not now/.test(dlg2.textContent) && dlg2.querySelectorAll(".ap-list input").length === 3;
    [...(dlg2?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Cancel")?.click();
    await dp2;
    app.dirty = false;
    const got = { listed, before, swapped, folded, after, undone, inDialog, tracked, quiet, still };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, cites: cites(), ins, del, box: box?.textContent });
  });

  await check("archive: citing a preprint whose published paper is known cites the paper, with a notice and Cite the Preprint Instead (Insert Citation lists the paper in its place, the preprint under it; a dropped or pasted key; a paper archive found is added first); the Settings switch off cites the preprint; archive's Cite the Preprint Instead swaps its citation", async () => {
    const s = await call("selftest_archive_preprints");
    await app.archive.look();
    const cites = () => { const k = []; v.state.doc.descendants((n) => { if (n.type === N.citation) k.push(n.attrs.keys.join("+")); return true; }); return k; };
    const waitFor = async (f, n = 200) => { let x = null; for (let i = 0; i < n && !(x = f()); i++) await wait(25); return x; };
    app.prefs = await call("prefs_set", { archive_cite_published: true });
    app.archive.hideNotice();
    app.archive.hidePublished();
    app.dirty = false;
    await app.newDocument(true);
    // 1. Insert Citation: the linked preprint's paper listed in its place, the preprint under it
    const p = app.insertCitation();
    const dlg = await waitFor(() => document.querySelector("dialog[open] .cite-picker")?.closest("dialog"));
    const input = dlg.querySelector("input");
    input.value = "Ruiz somatic birch";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    const row = await waitFor(() => [...dlg.querySelectorAll(".cite-row")].find((r) => r.dataset.key === s.c));
    const under = !!row && row.nextElementSibling?.classList.contains("cite-preprint") && row.nextElementSibling.dataset.key === s.b
      && /preprint/i.test(row.nextElementSibling.textContent) && ![...dlg.querySelectorAll(".cite-row")].some((r) => r.dataset.key === s.b && !r.classList.contains("cite-preprint"));
    // (a double-click's second press cites it straight away: cite.js)
    row?.dispatchEvent(new MouseEvent("mousedown", { button: 0, detail: 2, bubbles: true }));
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    await p;
    let note = await waitFor(() => document.querySelector(".archive-notice"));
    const said = JSON.stringify(cites()) === JSON.stringify([s.c]) && !!note && /Cited the published paper \(Plant Cell 2024\) in place of the preprint/.test(note.textContent);
    [...(note?.querySelectorAll("button") || [])].find((b) => b.textContent === "Cite the Preprint Instead")?.click();
    const instead = JSON.stringify(cites()) === JSON.stringify([s.b]) && app.references.some((r) => r.id === s.b && r.DOI && r.DOI.startsWith("10.1101/"));
    // 2. A pasted key of a preprint archive found published: its paper added and linked in archive, then cited
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    app.archive.pasteCite(`[@${s.d}]`);
    await waitFor(() => cites().length === 2);
    let refs = await call("selftest_archive_refs", s.library);
    const e = refs.find((r) => r.doi === s.eDoi);
    note = await waitFor(() => document.querySelector(".archive-notice"));
    const added = !!e && cites()[1] === e.key && refs.some((r) => r.key === s.d && r.publishedAs === e.id) && /added to your library/.test(note?.textContent || "");
    // 3. The switch off (Settings ▸ Citation Sources): a dropped preprint key cited as it is
    app.citationSources();
    const sd = await waitFor(() => document.querySelector("dialog[open] .ar-cite-published")?.closest("dialog"));
    const sw = sd?.querySelector(".ar-cite-published");
    const shown = !!sw && sw.checked && /Cite the published paper when a preprint has one/.test(sw.parentElement.textContent);
    if (sw) sw.checked = false;
    [...(sd?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Save")?.click();
    await waitFor(() => app.prefs.archive_cite_published === false);
    // (words between: a citation dropped right next to another joins it, citejoin.js)
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    v.dispatch(v.state.tr.insertText(" and "));
    await app.archive.dropCite([], [s.a], null, `[@${s.a}]`);
    const off = cites()[2] === s.a && app.references.some((r) => r.id === s.a && r.title === s.titles.a);
    app.prefs = await call("prefs_set", { archive_cite_published: true });
    // 4. archive's Cite in prose, then its Cite the Preprint Instead ("replaces"): one citation, swapped
    const paper = (await call("archive_entries_for", [s.c], [])).entries[0].csl;
    const pre = (await call("archive_entries_for", [s.b], [])).entries[0].csl;
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    v.dispatch(v.state.tr.insertText(" and "));
    app.archiveCite([paper]);
    const n = cites().length;
    app.archiveCite([pre], [paper.id]);
    const replaced = cites().length === n && cites()[n - 1] === s.b;
    app.dirty = false;
    const got = { under, said, instead, added, shown, off, replaced };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, cites: cites(), note: note?.textContent });
  });

  await check("References ▸ Sync Zotero and Paperpile: with no Paperpile link it says so, and changes nothing", async () => {
    // (the self-test's settings have no Paperpile link, so this can't reach a real library)
    const p = app.syncLibraries();
    let dlg = null;
    for (let i = 0; i < 200 && !(dlg = document.querySelector("dialog[open]")); i++) await wait(25);
    const title = dlg ? dlg.querySelector("h2").textContent : "";
    dlg?.querySelector(".dialog-buttons button.primary")?.click();
    await p;
    return ["No Paperpile link yet", "Zotero isn't connected"].includes(title) || JSON.stringify(title);
  });

  await check("Comments are yellow and Find's matches green, each match outlined (one inside a comment still shows as one, the comment's underline under it); View ▸ Comment Colour and Search Colour change them", async () => {
    // (18 Nov 2026: both were pale yellow, hard to tell apart: markcolours.js)
    app.dirty = false;
    await app.newDocument(true);
    await app.setView({ comments: true });
    const was = { comment: app.prefs.commentColour ?? null, find: app.prefs.findColour ?? null };
    await app.setTheme({ commentColour: null, findColour: null });
    const id = "markcolours";
    app.comments.merge({ [id]: { thread: [{ author: "Self-test", date: "", text: "Which leaves?" }], resolved: false } });
    const end = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(end, N.paragraph.create(null, [schema.text("Leaf shape and "), schema.text("leaf size", [schema.marks.comment.create({ id })]), schema.text(" of a shoot.")])));
    app.comments.render();
    app.openFind(true);
    const bar = document.getElementById("find-bar");
    bar.querySelector(".find-q").value = "leaf";
    app.runSearch();
    await wait(100);
    const bg = (el) => el ? getComputedStyle(el).backgroundColor : "";
    const matches = [...document.querySelectorAll(".ProseMirror .find-match")];
    const inComment = matches.find((m) => m.closest("span.comment")), outside = matches.find((m) => !m.closest("span.comment"));
    const commentSpan = document.querySelector(`.ProseMirror span.comment[data-comment-id="${id}"]`);
    const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };
    const light = !document.documentElement.dataset.theme || document.documentElement.dataset.theme === "light";
    const got = { matches: matches.length, inComment: !!inComment, outlined: !!outside && /inset/.test(getComputedStyle(outside).boxShadow),
      underlined: !!commentSpan && getComputedStyle(commentSpan).borderBottomStyle === "solid",
      differ: bg(outside) !== bg(commentSpan) && bg(inComment) !== bg(commentSpan) };
    if (light) {
      const current = matches.find((m) => m.classList.contains("find-current")), other = matches.find((m) => !m.classList.contains("find-current"));
      got.green = bg(other) === rgb("#d6f5d2") && bg(current) === rgb("#8ddc86");
    }
    // View ▸ Comment Colour ▸ Purple, Search Colour ▸ Orange: both changed at once, the menu ticked
    // (each saved before the next: a fixed wait wasn't always long enough on a busy machine)
    await app.run("commentColour_purple");
    await app.run("findColour_orange");
    await wait(100);
    const outside2 = [...document.querySelectorAll(".ProseMirror .find-match")].find((m) => !m.closest("span.comment"));
    const span2 = document.querySelector(`.ProseMirror span.comment[data-comment-id="${id}"]`);
    got.changed = app.prefs.commentColour === "purple" && app.prefs.findColour === "orange"
      && (!light || (bg(span2) === rgb(app.comments.active === id ? "#c8adff" : "#ece3ff")
        && bg(outside2) === rgb(outside2?.classList.contains("find-current") ? "#ffbc77" : "#ffe7cf")));
    if (!got.changed) got.seen = { prefs: [app.prefs.commentColour, app.prefs.findColour], span: bg(span2), match: bg(outside2), current: outside2?.classList.contains("find-current") };
    const menus = app.menuSpec ? app.menuSpec() : null;
    got.ticked = !menus || JSON.stringify(menus).includes('"commentColour_purple","check":true');
    // (as they were)
    app.closeFind();
    app.comments.clear([id]);
    await app.setTheme({ commentColour: was.comment, findColour: was.find });
    app.dirty = false;
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("Find and Replace: counts, whole words, Replace, Replace All (one Undo), tracked when Track Changes is on", async () => {
    app.dirty = false;
    app.prefs.last_journal = "nature";
    await app.newDocument(true);
    const end = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(end, N.paragraph.create(null, schema.text("Leaf shape, leaf size and leaf area of a leafy shoot."))));
    const body = () => v.state.doc.lastChild.textContent;
    app.openFind(true);
    const bar = document.getElementById("find-bar");
    bar.querySelector(".find-q").value = "leaf";
    bar.querySelector(".find-word").checked = true;
    app.runSearch();
    const info = () => bar.querySelector(".find-info").textContent;
    // (what's typed selects the first match after the cursor, as Word does: here the first of the three)
    const counted = info() === "1 of 3" && v.state.doc.textBetween(v.state.selection.from, v.state.selection.to) === "Leaf";
    app.findAgain(false);
    const stepped2 = info() === "2 of 3";
    app.findAgain(true);
    const stepped = stepped2 && info() === "1 of 3";
    bar.querySelector(".find-r").value = "blade";
    bar.querySelector(".find-replace").click();
    // (Keep capitals, on by default: "Leaf" became "Blade")
    const one = body() === "Blade shape, leaf size and leaf area of a leafy shoot." && info() === "1 of 2";
    bar.querySelector(".find-replace-all").click();
    const all = body() === "Blade shape, blade size and blade area of a leafy shoot.";
    app.run("undo");
    const undone = body() === "Blade shape, leaf size and leaf area of a leafy shoot.";
    // With Track Changes on, Replace All leaves the old words as deletions and the new as insertions
    app.run("trackToggle");
    app.runSearch();
    bar.querySelector(".find-replace-all").click();
    let ins = 0, del = 0;
    v.state.doc.lastChild.descendants((n) => { if (n.marks.some((m) => m.type.name === "insertion")) ins++; if (n.marks.some((m) => m.type.name === "deletion")) del++; return true; });
    const tracked = ins === 2 && del === 2 && info() === "Replaced 2";
    app.run("trackToggle");
    app.closeFind();
    const cleared = !document.querySelector(".ProseMirror .find-match");
    app.dirty = false;
    const got = { counted, stepped, one, all, undone, tracked, cleared };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, info: info(), ins, del, body: body() });
  });

  await check("Keep capitals in Replace (on by default): Gene/gene/GENE become Locus/locus/LOCUS; switched off, the replacement goes in as typed; DNA stays DNA; the Find & Replace ▾/▴ button shows and hides the Replace fields", async () => {
    app.dirty = false;
    app.prefs.last_journal = "nature";
    await app.newDocument(true);
    const end = v.state.doc.content.size;
    // (put in outside Undo, so Undo takes back the replacing alone)
    v.dispatch(v.state.tr.insert(end, N.paragraph.create(null, schema.text("Gene one. gene two. GENE three."))).setMeta("addToHistory", false));
    const body = () => v.state.doc.lastChild.textContent;
    app.openFind(true);
    const bar = document.getElementById("find-bar");
    const keep = bar.querySelector(".find-keepcase");
    const byDefault = keep.checked && !bar.querySelector(".replace-row").hidden && /found word's capitals/.test(keep.closest("label").title);
    // The Find & Replace ▾/▴ button only shows and hides the Replace fields; Replace and Replace All replace
    const toggle = bar.querySelector(".find-toggle");
    const shownLabel = toggle.textContent === "Find & Replace ▴" && toggle.title === "Hide the Replace fields";
    toggle.click();
    const hidLabel = bar.querySelector(".replace-row").hidden && toggle.textContent === "Find & Replace ▾" && toggle.title === "Show the Replace fields (⌃H)";
    toggle.click();
    const buttons = !bar.querySelector(".replace-row").hidden && bar.querySelector(".find-replace").textContent === "Replace" && bar.querySelector(".find-replace-all").textContent === "Replace All";
    const toggled = shownLabel && hidLabel && buttons;
    // More shows and hides its options row (it used to stay shown)
    const opts = bar.querySelector(".find-options"), more = bar.querySelector(".find-more");
    if (!opts.hidden) more.click();
    const moreHides = getComputedStyle(opts).display === "none";
    more.click();
    const moreShows = getComputedStyle(opts).display !== "none";
    more.click();
    bar.querySelector(".find-q").value = "gene";
    bar.querySelector(".find-word").checked = false;
    bar.querySelector(".find-case").checked = false;
    app.runSearch();
    bar.querySelector(".find-r").value = "locus";
    bar.querySelector(".find-replace-all").click();
    const kept = body() === "Locus one. locus two. LOCUS three.";
    const kept1 = body();
    app.run("undo");
    const undone = body() === "Gene one. gene two. GENE three.";
    // Switched off (and remembered): as typed
    keep.checked = false;
    keep.dispatchEvent(new Event("change"));
    await wait(100);
    app.runSearch();
    bar.querySelector(".find-replace-all").click();
    const typed = body() === "locus one. locus two. locus three.";
    const typed1 = body();
    await wait(300);
    const remembered = app.prefs.findKeepCase === false && (await call("prefs_get")).findKeepCase === false;
    app.run("undo");
    keep.checked = true;
    keep.dispatchEvent(new Event("change"));
    await wait(300);
    // "dna" → "DNA": DNA at a sentence start and in the middle of one
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create(null, schema.text("Dna was extracted. The dna was clean."))).setMeta("addToHistory", false));
    bar.querySelector(".find-q").value = "dna";
    app.runSearch();
    bar.querySelector(".find-r").value = "DNA";
    bar.querySelector(".find-replace-all").click();
    const acronym = body() === "DNA was extracted. The DNA was clean.";
    const acronym1 = body();
    app.closeFind();
    app.dirty = false;
    const back = (await call("prefs_get")).findKeepCase !== false;
    const got = { byDefault, toggled, moreHides, moreShows, kept, undone, typed, remembered, acronym, back };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, kept1, typed1, acronym1 });
  });

  await check("Find hops to the match: typing in the Find box, Next, Previous, Return, Replace All and the Grammar pane's Go To bring it into view, clear of the Find bar, in Print Layout and Pages Beside", async () => {
    app.dirty = false;
    app.prefs.last_journal = "nature";
    await app.newDocument(true);
    const filler = "Sunflower leaves were measured in the orchard each spring for growth and shape.";
    const extra = { 10: " An early marker alpha.", 120: " The marker alpha sits far down.", 150: " Another marker alpha near the end." };
    const paras = Array.from({ length: 160 }, (_, i) => N.paragraph.create(null, schema.text(filler + (extra[i] || ""))));
    const first = v.state.doc.childCount;   // (the new document's own parts, then these paragraphs)
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, paras));
    const sc = app.scroller;
    const paraOf = (pos) => { let k = -1; v.state.doc.forEach((n, at, i) => { if (pos >= at && pos < at + n.nodeSize) k = i; }); return k; };
    // (in view: inside the window's text, and below the Find bar)
    const seen = [];
    const shows = (from = v.state.selection.from, to = v.state.selection.to) => {
      const a = v.coordsAtPos(from), b = v.coordsAtPos(to), box = sc.getBoundingClientRect();
      const barEl = document.getElementById("find-bar"), bar = barEl && !barEl.hidden ? barEl.getBoundingClientRect() : null;
      const ok = a.top >= Math.max(box.top, bar ? bar.bottom : box.top) && b.bottom <= box.bottom && a.left >= box.left && b.right <= box.right;
      if (!ok) seen.push({ para: paraOf(from), sel: selected(), a: [a.left, a.top].map(Math.round), b: [b.right, b.bottom].map(Math.round), box: [box.left, box.top, box.right, box.bottom].map(Math.round), bar: bar && Math.round(bar.bottom), scroll: sc.scrollTop });
      return ok;
    };
    const selected = () => v.state.doc.textBetween(v.state.selection.from, v.state.selection.to);
    const r = {};
    for (const layout of ["print", "beside"]) {
      await app.setView({ layout });
      await wait(400);
      // (the pages typeset for the 160 paragraphs first: Print Layout's sheets laid out after them moved
      // the text down under a match already shown, on a slower machine, the CI's on Linux, 9 Dec 2026)
      await settle();
      // The cursor well down the document, the window at the top: typing finds the next one after the cursor
      let at100 = 0;
      v.state.doc.forEach((n, pos, i) => { if (i === first + 100) at100 = pos + 1; });
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at100)));
      sc.scrollTop = 0;
      app.openFind();
      const bar = document.getElementById("find-bar"), q = bar.querySelector(".find-q");
      q.value = "marker alpha";
      q.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(250);
      r[`${layout}Typed`] = selected() === "marker alpha" && paraOf(v.state.selection.from) === first + 120 && shows();
      if (!r[`${layout}Typed`]) seen.push({ typed: layout, sel: selected(), para: paraOf(v.state.selection.from) - first, info: bar.querySelector(".find-info").textContent });
      // Next (↓), Next again (round to the first), Previous (↑), Return in the box
      sc.scrollTop = 0;
      bar.querySelector('[data-dir="next"]').click();
      r[`${layout}Next`] = paraOf(v.state.selection.from) === first + 150 && shows();
      bar.querySelector('[data-dir="next"]').click();
      const wrapped = paraOf(v.state.selection.from) === first + 10 && shows();
      bar.querySelector('[data-dir="prev"]').click();
      r[`${layout}Prev`] = wrapped && paraOf(v.state.selection.from) === first + 150 && shows();
      sc.scrollTop = 0;
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at100)));
      q.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      r[`${layout}Enter`] = paraOf(v.state.selection.from) === first + 120 && shows();
      // Replace All: the last replacement in view
      sc.scrollTop = 0;
      bar.querySelector(".replace-row").hidden = false;
      bar.querySelector(".find-r").value = "marker beta";
      bar.querySelector(".find-replace-all").click();
      let last = null;
      v.state.doc.descendants((n, pos) => { if (n.isText && n.text.includes("marker beta")) last = pos + n.text.lastIndexOf("marker beta"); return true; });
      r[`${layout}ReplaceAll`] = last !== null && paraOf(last) === first + 150 && shows(last, last + 11);
      app.run("undo");
      app.closeFind();
      // Go To in the Grammar pane (the focus in the pane): app.selectRange
      sc.scrollTop = 0;
      let at120 = 0;
      v.state.doc.descendants((n, pos) => { if (!at120 && n.isText && n.text.includes("sits far down")) at120 = pos + n.text.indexOf("sits"); return !at120; });
      document.querySelector(".find-q")?.focus();
      app.selectRange(at120, at120 + 4);
      r[`${layout}GoTo`] = shows();
    }
    await app.setView({ layout: "print" });
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, seen: seen.slice(0, 4), info: document.querySelector("#find-bar .find-info")?.textContent });
  });

  await check("Zoom: ⌘-scroll and a pinch zoom about the pointer, the slider sets it, Page Width and Whole Page fit, 10%–500%; Find still brings a match into view at 300% and 50%", async () => {
    app.dirty = false;
    await app.newDocument(true);
    await app.setView({ layout: "print" });
    const filler = "Sunflower leaves were measured in the orchard each spring for growth and shape.";
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, Array.from({ length: 120 }, (_, i) => N.paragraph.create(null, schema.text(filler + (i === 100 ? " The zoom marker sits here." : ""))))));
    app.zoomTo(1);
    await wait(300);
    const sc = app.scroller, r = {}, seen = [];
    sc.scrollTop = 1200;   // (room above to scroll back into as it zooms out)
    // A spot of the text in the window; where it is on screen after a zoom (the pointer was there)
    const box = sc.getBoundingClientRect();
    const spotAt = (x, y) => v.posAtCoords({ left: x, top: y })?.pos;
    const stays = (name, pos, x, y) => {
      // (across too while the page is wider than the window; narrower, it sits in the middle)
      const c = v.coordsAtPos(pos), across = !app.pageFits(app.zoomNow());
      const ok = (!across || Math.abs(c.left - x) < 3) && Math.abs((c.top + c.bottom) / 2 - y) < 3;
      if (!ok) seen.push({ name, zoom: app.zoomNow(), at: [Math.round(c.left), Math.round((c.top + c.bottom) / 2)], want: [Math.round(x), Math.round(y)] });
      return ok;
    };
    const point = () => {
      const pos = spotAt(box.left + box.width / 2, box.top + box.height / 2);
      const c = v.coordsAtPos(pos);
      return { pos, x: c.left, y: (c.top + c.bottom) / 2 };
    };
    // ⌘-scroll (a trackpad's: 50 px up, ×1.65), over the page's text: zoomed at once as a picture, then for real
    let a = point();
    const wheel = new WheelEvent("wheel", { metaKey: true, deltaY: -50, clientX: a.x, clientY: a.y, bubbles: true, cancelable: true });
    v.dom.dispatchEvent(wheel);
    r.wheelStopped = wheel.defaultPrevented;
    r.wheelLive = !!app.liveZoom && stays("wheel live", a.pos, a.x, a.y);
    await wait(400);
    r.wheelSet = !app.liveZoom && app.zoomNow() === 1.65 && app.el.page.style.zoom === "1.65" && stays("wheel", a.pos, a.x, a.y);
    // A pinch as WebKit sends it on a Mac: gesturestart, gesturechange (scale 1.3, then 0.4), gestureend
    a = point();
    const gesture = (type, scale) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(e, { scale: { value: scale }, clientX: { value: a.x }, clientY: { value: a.y } });
      v.dom.dispatchEvent(e);
      return e.defaultPrevented;
    };
    r.pinchStopped = gesture("gesturestart", 1);
    gesture("gesturechange", 1.3);
    gesture("gesturechange", 0.4);
    r.pinchLive = !!app.liveZoom && document.querySelector("#status .zoom-pct input").value === "66%";
    gesture("gestureend", 0.4);
    r.pinch = app.zoomNow() === 0.66 && stays("pinch", a.pos, a.x, a.y);
    // Ctrl-wheel over the ribbon: nothing zooms (the window never does)
    const onRibbon = new WheelEvent("wheel", { ctrlKey: true, deltaY: -50, bubbles: true, cancelable: true });
    document.getElementById("ribbon").dispatchEvent(onRibbon);
    r.ribbonLeft = onRibbon.defaultPrevented && app.zoomNow() === 0.66 && !app.liveZoom;
    // The slider: 200% (dragged), then the 100% mark
    const slider = document.querySelector("#status .zoom-track input");
    slider.value = String(zoomToSlider(2));
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    slider.dispatchEvent(new Event("change", { bubbles: true }));
    r.slider = app.zoomNow() === 2 && document.querySelector("#status .zoom-pct input").value === "200%";
    document.querySelector("#status .zoom-mark").click();
    r.mark = app.zoomNow() === 1;
    // Page Width: the page as wide as the room; Whole Page: a whole sheet in the window
    app.run("zoomPageWidth");
    // (the comments' column beside it, when shown, zoomed with it and in the room too)
    // (its zoom a whole percent, rounded down: the page and comments up to 1% of their own width at
    // 100% short of the room, never past it. 1% of the room, as this was, is less than that whenever
    // Page Width zooms out: a 1291 px window, 12-14, was 9 px short of a 697 px room at 68%, within 1%)
    const room = app.pageRoom(), across = app.el.page.getBoundingClientRect().width + room.aside * app.zoomNow();
    const atFull = app.el.page.offsetWidth + room.aside;
    r.pageWidth = across <= room.w + 1 && room.w - across <= 0.01 * atFull + 1;
    if (!r.pageWidth) seen.push({ pageWidth: Math.round(across), room: Math.round(room.w), atFull, zoom: app.zoomNow() });
    app.run("zoomWholePage");
    const sheetH = app.journal().page.height_mm * 96 / 25.4 * app.zoomNow();
    r.wholePage = sheetH <= sc.clientHeight && sheetH > sc.clientHeight * 0.6;
    // 10%–500%: the keys stop there
    app.zoomTo(9);
    app.run("zoomIn");
    const top = app.zoomNow();
    app.zoomTo(0.01);
    app.run("zoomOut");
    r.range = top === 5 && app.zoomNow() === 0.1;
    // Find at 300% and 50%: the match in the window, below the Find bar
    for (const z of [3, 0.5]) {
      app.zoomTo(z);
      await wait(200);
      sc.scrollTop = 0;
      app.openFind();
      const bar = document.getElementById("find-bar"), q = bar.querySelector(".find-q");
      q.value = "zoom marker";
      q.dispatchEvent(new Event("input", { bubbles: true }));
      await wait(250);
      const { from, to } = v.state.selection, c1 = v.coordsAtPos(from), c2 = v.coordsAtPos(to), b = sc.getBoundingClientRect(), fb = bar.getBoundingClientRect();
      r[`find${z * 100}`] = v.state.doc.textBetween(from, to) === "zoom marker" && c1.top >= Math.max(b.top, fb.bottom) && c2.bottom <= b.bottom && c1.left >= b.left && c2.right <= b.right;
      if (!r[`find${z * 100}`]) seen.push({ find: z, at: [c1.left, c1.top, c2.right, c2.bottom].map(Math.round), box: [b.left, b.top, b.right, b.bottom].map(Math.round), bar: Math.round(fb.bottom) });
      app.closeFind();
    }
    // Remembered: the zoom saved a moment after it's set
    app.zoomTo(1.25);
    // (saved 300 ms after the last change; a busy machine's full run can take longer to reach the prefs)
    for (let t = 0; t < 25 && app.prefs.view.zoom !== 1.25; t++) await wait(100);
    r.saved = app.prefs.view.zoom === 1.25;
    app.zoomTo(1);
    await wait(700);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, seen: seen.slice(0, 4) });
  });

  await check("The status bar's zoom percentage (labapp's zoom box, as mosaic's; 27 Nov 2026): a click selects it to type over; Enter, Tab or a click elsewhere sets the zoom typed, past 10%–500% the limit; Escape puts it back; words change nothing; typed codes and held keys leave it alone; ▾ lists 50%–200% (the zoom now ticked), Page Width and Whole Page, above the status bar; ↓ Enter and a click choose", async () => {
    app.dirty = false;
    await app.newDocument(true);
    await app.setView({ layout: "print" });
    app.zoomTo(1);
    await wait(200);
    const r = {};
    const field = document.querySelector("#status .zoom-pct input"), arrow = document.querySelector("#status .zoom-pct button");
    if (!field || !arrow) return "no zoom box in the status bar";
    const focusOK = focusEventsCome();
    const press = (key) => field.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    const type = (text, key = "Enter") => {
      field.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
      const selected = document.activeElement === field && field.selectionStart === 0 && field.selectionEnd === field.value.length;
      field.value = text;
      field.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text.slice(-1) }));
      if (key) press(key);
      return selected;
    };
    r.shows = field.value === "100%";
    r.selected = type("150");
    r.typed = app.zoomNow() === 1.5 && field.value === "150%" && v.hasFocus();
    type("9000");
    r.top = app.zoomNow() === 5 && field.value === "500%";
    type("2 %");
    r.bottom = app.zoomNow() === 0.1 && field.value === "10%";
    type("33,4");
    r.comma = app.zoomNow() === 0.33 && field.value === "33%";
    type("80", "Escape");
    r.escape = app.zoomNow() === 0.33 && field.value === "33%" && v.hasFocus();
    type("abc");
    r.words = app.zoomNow() === 0.33 && field.value === "33%";
    type("120", null);
    r.whileTyping = app.zoomNow() === 0.33;
    // (a click elsewhere: the box's blur, which comes only to a window with the keyboard focus)
    if (focusOK) {
      field.blur();
      r.away = app.zoomNow() === 1.2 && field.value === "120%";
    } else {
      skipPart("a click elsewhere sets the zoom typed", NO_FOCUS);
      app.zoomTo(1.2);
    }
    // ▾: the list, 120% isn't one of its zooms; at 75% it's ticked
    app.zoomTo(0.75);
    arrow.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    arrow.click();
    let list = document.querySelector(".labapp-zoombox-list");
    const names = list ? [...list.querySelectorAll(".labapp-zoombox-name")].map((n) => n.textContent).join() : "";
    r.list = names === "50%,75%,100%,125%,150%,200%,Page Width,Whole Page" && list.querySelector('[aria-selected="true"]')?.textContent === "75%";
    r.above = !!list && list.getBoundingClientRect().bottom <= arrow.getBoundingClientRect().top + 1;
    // (in prose's menu colours and font)
    const like = document.createElement("div");
    like.style.cssText = "position:fixed;left:-99px;background:var(--menu);color:var(--ink);font-family:var(--ui)";
    document.body.append(like);
    const cs = list && getComputedStyle(list), ls = getComputedStyle(like);
    r.colours = !!cs && cs.backgroundColor === ls.backgroundColor && cs.color === ls.color && cs.fontFamily === ls.fontFamily;
    like.remove();
    press("ArrowDown");
    press("ArrowDown");
    press("ArrowDown");
    press("Enter");
    r.keys = app.zoomNow() === 1 && !document.querySelector(".labapp-zoombox-list") && v.hasFocus();
    arrow.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    arrow.click();
    list = document.querySelector(".labapp-zoombox-list");
    [...(list?.querySelectorAll(".labapp-zoombox-item") || [])].find((l) => l.textContent === "Whole Page")?.click();
    const whole = app.zoomNow();
    app.zoomTo(1);
    app.run("zoomWholePage");
    r.wholePage = whole === app.zoomNow() && whole !== 1;
    arrow.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0 }));
    arrow.click();
    press("Escape");
    r.closes = !document.querySelector(".labapp-zoombox-list") && document.activeElement === field && app.zoomNow() === whole;
    press("Escape");
    // Typed codes (AutoCorrect's in text boxes) and held keys' symbols leave the percentage alone
    r.noSymbols = !!field.closest("[data-no-symbols]");
    app.zoomTo(1);
    await wait(700);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, names, zoom: app.zoomNow(), value: field.value });
  });

  await check("A long note in the status bar (Pages Beside's first hint) leaves the zoom in the bar, whole: the note cut short with …, the whole of it on hover; at the window's width and at 980 px", async () => {
    const status = document.getElementById("status");
    const hint = "Pages Beside: type on the left, the typeset pages on the right; drag the bar between them to resize, or click its arrow to hide them. View ▸ Print Layout brings back the sheets.";
    const r = {}, seen = {};
    for (const w of [0, 980]) {
      status.style.width = w ? `${w}px` : "";
      app.setStatus("flash", hint);
      await wait(30);
      const bar = status.getBoundingClientRect(), zoom = status.querySelector(".zoom"), z = zoom.getBoundingClientRect();
      const box = status.querySelector(".zoom-pct").getBoundingClientRect(), note = [...status.querySelectorAll(".status-note")].find((n) => n.textContent === hint);
      seen[w || "window"] = { bar: [bar.left, bar.right], zoom: [z.left, z.right], box: [box.left, box.right], note: note && [note.scrollWidth, note.clientWidth] };
      r[w || "window"] = z.right <= bar.right + 0.5 && z.left >= bar.left && box.right <= bar.right + 0.5 && box.width > 20
        && !!note && note.title === hint && getComputedStyle(note).textOverflow === "ellipsis";
    }
    status.style.width = "";
    app.setStatus("flash", "");
    return Object.values(r).every(Boolean) || JSON.stringify({ r, seen });
  });

  await check("Comments zoom with the page, as Word's do (17 Nov 2026: zoomed out they stayed large, over the text): at 50%, 100% and 200%, in Print Layout and Pages Beside (pages hidden and shown), the cards are at the page's zoom, beside the page and never over its text, each level with its words, the column in the window's middle with the pages hidden; the same while a pinch is under way and after; Page Width leaves room for them; Tab completion's grey still over a comment's box", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const was = { layout: app.prefs.view.layout, comments: !!app.prefs.view.comments, pagesHidden: !!app.prefs.view.pagesHidden };
    await app.setView({ layout: "print", comments: true, markup: "all" });
    // (no slide: cards measured where they are, not on their way there)
    const still = document.createElement("style");
    still.textContent = ".comment-card { transition: none !important; }";
    document.head.append(still);
    const words = ["alpha", "bravo", "charlie"];
    const filler = "Sunflower shoots were measured in the orchard each spring for growth, branching and shape of the canopy.";
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Comments at any zoom")),
      ...Array.from({ length: 36 }, (_, i) => N.paragraph.create(null, schema.text(i % 12 === 2 ? `${filler} The ${words[(i - 2) / 12]} trees.` : filler)))]));
    const ids = [];
    for (const w of words) {
      let at = null;
      v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.includes(w)) at = pos + n.text.indexOf(w); return at === null; });
      const id = `zoomc${w}`;
      app.comments.merge({ [id]: { thread: [{ id: `m${w}`, author: "Self-test", date: "", text: `A note on ${w}.` }], resolved: false } });
      v.dispatch(v.state.tr.addMark(at, at + w.length, schema.marks.comment.create({ id })));
      ids.push(id);
    }
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 2)));
    // (the zoom's own re-layout let finish, then the cards placed as they would be a moment later)
    const settled = async () => { await wait(350); app.comments.render(); app.comments.place(); };
    const card = (id) => document.querySelector(`.comment-card[data-id="${id}"]`);
    await settled();
    const size100 = Object.fromEntries(ids.map((id) => { const r = card(id).getBoundingClientRect(); return [id, { w: r.width, h: r.height }]; }));
    const bad = [];
    // Each card: at the page's zoom (its width and height), right of the page's text, level with its words
    const measure = (label, z = app.zoomNow() * (app.liveZoom ? app.liveZoom.k : 1), wide = size100) => {
      const text = v.dom.getBoundingClientRect();
      for (const id of ids) {
        const c = card(id);
        if (!c) { bad.push({ label, id, missing: true }); continue; }
        const r = c.getBoundingClientRect(), a = app.comments.anchors(v.state.doc).get(id), w = v.coordsAtPos(a.from);
        // (as wide as at 100% times the zoom; as tall, near enough: small text's lines round to whole pixels)
        const scaled = Math.abs(r.width - wide[id].w * z) <= 2 && Math.abs(r.height - wide[id].h * z) <= Math.max(3, 0.25 * wide[id].h * z);
        const beside = r.left >= text.right - 0.5;
        const level = Math.abs(r.top - w.top) <= 3;
        if (!(scaled && beside && level)) bad.push({ label, id, z: Math.round(z * 100), scaled, beside, level, card: [r.left, r.top, r.width, r.height].map(Math.round), text: Math.round(text.right), words: Math.round(w.top) });
      }
    };
    const r = {};
    // 1. Print Layout and Pages Beside (pages hidden, pages shown): 50%, 100%, 200%
    for (const [name, view] of [["print", { layout: "print" }], ["beside-hidden", { layout: "beside", pagesHidden: true }], ["beside", { layout: "beside", pagesHidden: false }]]) {
      await app.setView(view);
      for (const z of [0.5, 1, 2]) {
        app.zoomTo(z);
        await settled();
        const n = bad.length;
        measure(`${name} ${z * 100}%`);
        // (Pages Beside with the pages hidden, at 50% and 100%: the column in the window's middle and
        // the comments beside it inside the window, no sideways scrolling; the zoomed page's margin
        // came out twice as wide at 50% and slid the column right, under its comments)
        let centred = true;
        if (name === "beside-hidden" && z <= 1) {
          const m = document.getElementById("main").getBoundingClientRect(), c = app.el.page.getBoundingClientRect(), sc = app.scroller;
          centred = Math.abs(c.left + c.width / 2 - (m.left + m.width / 2)) <= 2 && sc.scrollWidth <= sc.clientWidth + 1;
          if (!centred) bad.push({ label: `${name} ${z * 100}% centred`, col: [c.left, c.width].map(Math.round), main: [m.left, m.width].map(Math.round), sw: sc.scrollWidth, cw: sc.clientWidth });
        }
        r[`${name}${z * 100}`] = bad.length === n && centred;
      }
    }
    // 2. A pinch (WebKit's gesture events) under way, zooming out to about 60%, then let go
    await app.setView({ layout: "print" });
    app.zoomTo(1);
    await settled();
    const a1 = v.coordsAtPos(app.comments.anchors(v.state.doc).get(ids[1]).from);
    const gesture = (type, scale) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(e, { scale: { value: scale }, clientX: { value: a1.left }, clientY: { value: a1.top } });
      v.dom.dispatchEvent(e);
    };
    gesture("gesturestart", 1);
    gesture("gesturechange", 0.6);
    await wait(30);
    let n = bad.length;
    measure("pinch under way");
    r.pinchLive = !!app.liveZoom && bad.length === n;
    gesture("gestureend", 0.6);
    await settled();
    n = bad.length;
    measure("pinch let go");
    const pinchZoom = app.zoomNow();
    r.pinchSet = !app.liveZoom && Math.abs(pinchZoom - 0.6) < 0.005 && bad.length === n;
    // 3. Page Width: the page and its comments both in the window, the cards inside it
    app.run("zoomPageWidth");
    await settled();
    n = bad.length;
    measure("page width");
    const sc = app.scroller.getBoundingClientRect(), right = sc.left + app.scroller.clientWidth;
    const rights = ids.map((id) => Math.round(card(id).getBoundingClientRect().right));
    r.pageWidth = bad.length === n && rights.every((x) => x <= right + 1) && app.scroller.scrollWidth <= app.scroller.clientWidth + 1;
    // 4. The active card (the cursor in its words) at 50%: still level with them; Tab completion's
    //    grey laid over its box where the box is
    app.zoomTo(0.5);
    await settled();
    let at2 = app.comments.anchors(v.state.doc).get(ids[2]).from;
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at2 + 2)));
    await settled();
    const act = card(ids[2]);
    r.active = act.classList.contains("active") && Math.abs(act.getBoundingClientRect().top - v.coordsAtPos(at2).top) <= 3 && act.getBoundingClientRect().left >= v.dom.getBoundingClientRect().right - 0.5;
    const wasOn = app.prefs.completion;
    app.prefs.completion = true;
    app.completion.ensure();
    app.completion.docNow();
    const ta = act.querySelector("textarea.comment-reply");
    ta.focus();
    const tick = () => new Promise((res) => { const ch = new MessageChannel(); ch.port1.onmessage = () => { ch.port1.close(); res(); }; ch.port2.postMessage(0); });
    for (const ch of "The bran") { document.execCommand("insertText", false, ch); await tick(); }
    let cover = null;
    for (let i = 0; i < 40; i++) { cover = ta.__completion?.el; if (cover && cover.style.display !== "none" && cover.querySelector(".completion-ghost")?.textContent) break; await wait(50); }
    const tr0 = ta.getBoundingClientRect(), cr = cover ? cover.getBoundingClientRect() : null, k = app.zoomNow();
    r.ghost = !!cr && cover.style.display !== "none" && Math.abs(cr.left - (tr0.left + ta.clientLeft * k)) < 1.5 && Math.abs(cr.top - (tr0.top + ta.clientTop * k)) < 1.5 && Math.abs(cr.width - ta.clientWidth * k) < 1.5;
    const ghostAt = cr ? { box: [tr0.left, tr0.top, tr0.width].map(Math.round), cover: [cr.left, cr.top, cr.width].map(Math.round), grey: cover.querySelector(".completion-ghost")?.textContent } : null;
    ta.value = "";
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    app.prefs.completion = wasOn;
    v.focus();
    // (tidied away: the comments, the zoom, the view as it was)
    for (const id of ids) app.comments.remove(id);
    still.remove();
    app.zoomTo(1);
    await app.setView({ layout: was.layout || "beside", comments: was.comments, pagesHidden: was.pagesHidden });
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, bad: bad.slice(0, 10), ghostAt, pinchZoom, size100 });
  });

  await check("AutoCorrect and Insert ▸ Symbol: shortcuts become symbols, Fig. 1(c) stays, Backspace undoes, Settings turns it off; a symbol clicked in the Symbol box goes in and the box closes", async () => {
    app.dirty = false;
    await app.newDocument(true);
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create()));
    const para = () => v.state.doc.lastChild.textContent;
    const type = (text) => {
      for (const ch of text) {
        const at = v.state.selection.from;
        if (!v.someProp("handleTextInput", (f) => f(v, at, at, ch))) v.dispatch(v.state.tr.insertText(ch, at, at));
      }
    };
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(v.state.doc.content.size - 1))));
    type("x +-2, a --> b, c <= d, \\alpha and Fig. 1(c).");
    const converted = para() === "x ±2, a → b, c ≤ d, α and Fig. 1(c).";
    type(" +-");
    v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace" })));
    const undone = para().endsWith(" +-");
    app.prefs.autocorrect = false;
    type(" -->");
    const off = para().endsWith("-->") || para().endsWith("—>") || para().endsWith("–>");   // (–: LaTeX-style typing's -- )
    app.prefs.autocorrect = true;
    // Insert ▸ Symbol: search, click
    const p = app.insertSymbol();
    let dlg = null;
    for (let i = 0; i < 80 && !(dlg = document.querySelector("dialog[open] .symbols")?.closest("dialog")); i++) await wait(25);
    const search = dlg.querySelector(".sym-search");
    search.value = "alpha";
    search.dispatchEvent(new Event("input"));
    const visible = [...dlg.querySelectorAll(".sym")].filter((b) => !b.hidden).map((b) => b.dataset.c);
    dlg.querySelector('.sym[data-c="α"]').click();
    const inserted = para().endsWith("α");
    // (the box closes once a symbol is in, as Word's does: no Close to press)
    const closed = await Promise.race([p.then(() => true), wait(1000).then(() => false)]);
    if (!closed) { dlg.querySelector(".dialog-buttons button.primary")?.click(); await p; }
    const remembered = (app.prefs.recent_symbols || [])[0] === "α";
    app.dirty = false;
    const got = { converted, undone, off, searched: visible.includes("α") && !visible.includes("β"), inserted, closed: closed && !dlg.isConnected, remembered };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, para: para(), visible });
  });

  // New ways to type (mdtyping.js, inlinemath.js, symbolkeys.js): typed key by key, as the window types
  const w5Type = (text) => {
    for (const ch of text) {
      const at = v.state.selection.from;
      if (!v.someProp("handleTextInput", (f) => f(v, at, at, ch))) v.dispatch(v.state.tr.insertText(ch, at, at));
    }
  };
  const w5Line = async () => {
    app.dirty = false;
    await app.newDocument(true);
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create()));
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(v.state.doc.content.size - 1))));
    v.focus();
  };
  await check("Typing `samtools sort` makes inline code (monospaced, no spelling underlines) and $x^2$ an inline equation drawn as maths; $5 and $10 stay as typed; Backspace straight after puts the text back", async () => {
    await w5Line();
    w5Type("Run `samtools sort` with $x^2$ for $5 and $10.");
    await wait(80);
    const last = v.state.doc.lastChild;
    let code = null, eq = null;
    last.forEach((c) => { if (c.isText && c.marks.some((m) => m.type.name === "code")) code = c.text; if (c.type === N.math_inline) eq = c.attrs.tex; });
    const codeEl = v.dom.querySelector("p code");
    const mono = !!codeEl && /mono|Menlo|Consolas/i.test(getComputedStyle(codeEl).fontFamily) && codeEl.spellcheck === false;
    const drawn = !!v.dom.querySelector(".math-inline .math-body *");
    const prices = last.textContent.endsWith(" for $5 and $10.");
    w5Type(" `a`");
    v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace" })));
    const undone = v.state.doc.lastChild.textContent.endsWith(" `a`");
    app.dirty = false;
    const got = { code: code === "samtools sort", eq: eq === "x^2", mono, drawn, prices, undone };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, text: last.textContent });
  });

  // LaTeX-style typing, defined terms (selftest-terms.js)
  await termChecks({ check, app, wait, line: w5Line, type: w5Type });

  await check("⌃= opens a small equation box at the cursor; what's typed there goes into the line as an equation on Return, and typing goes on after it", async () => {
    await w5Line();
    w5Type("Area ");
    const caret = v.coordsAtPos(v.state.selection.from);
    v.dom.dispatchEvent(new KeyboardEvent("keydown", IS_MAC ? { key: "=", code: "Equal", ctrlKey: true, bubbles: true, cancelable: true }
      : { key: "=", code: "Equal", altKey: true, bubbles: true, cancelable: true }));
    let box = null;
    for (let i = 0; i < 40 && !(box = document.querySelector(".eq-inline-box")); i++) await wait(25);
    if (!box) return "no box";
    await wait(120);
    const r = box.getBoundingClientRect();
    const atCursor = Math.abs(r.left - caret.left) < 30 && Math.abs(r.top - caret.top) < 30;
    const mf = box.querySelector("math-field");
    const sink = mf.shadowRoot.querySelector("[part=keyboard-sink]");
    for (const c of "x^2") {
      const kd = new KeyboardEvent("keydown", { key: c, code: c === "^" ? "Digit6" : /\d/.test(c) ? `Digit${c}` : `Key${c.toUpperCase()}`, shiftKey: c === "^", bubbles: true, cancelable: true, composed: true });
      sink.dispatchEvent(kd);
      if (!kd.defaultPrevented) sink.dispatchEvent(new InputEvent("input", { data: c, inputType: "insertText", bubbles: true, composed: true }));
    }
    await wait(80);
    sink.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true, composed: true }));
    await wait(60);
    let eq = null;
    v.state.doc.lastChild.forEach((c) => { if (c.type === N.math_inline) eq = c.attrs.tex; });
    const gone = !document.querySelector(".eq-inline-box");
    w5Type(" grows");
    const after = v.state.doc.lastChild.lastChild?.text === " grows";
    app.dirty = false;
    const got = { atCursor, eq: !!eq && /^x\^\{?2\}?$/.test(eq), gone, after };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, eq, box: [r.left, r.top], caret: [caret.left, caret.top] });
  });

  await check("Hold m: a menu of symbols opens by the cursor and 1 puts µ in place of the m; held a, the Mac's accents come first, then α; in a dialog's box too, where \\mu typed becomes µ (Backspace puts it back); the Mac's own accent menu is off", async () => {
    await w5Line();
    const hold = async (target, key, code, typeIt) => {
      target.dispatchEvent(new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true }));
      typeIt(key);
      // (held: the key repeats, which mustn't type more)
      const rep = new KeyboardEvent("keydown", { key, code, repeat: true, bubbles: true, cancelable: true });
      target.dispatchEvent(rep);
      await wait(600);
      const menu = document.querySelector(".hold-menu");
      target.dispatchEvent(new KeyboardEvent("keyup", { key, code, bubbles: true, cancelable: true }));
      return { menu, items: menu ? [...menu.querySelectorAll(".sym")].map((s) => s.textContent) : [], repeatStopped: rep.defaultPrevented };
    };
    const press = (target, key, code) => target.dispatchEvent(new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true }));
    w5Type("10 ");
    const caret = v.coordsAtPos(v.state.selection.from);
    const m = await hold(v.dom, "m", "KeyM", (k) => w5Type(k));
    const near = !!m.menu && Math.abs(m.menu.getBoundingClientRect().left - caret.left) < 40 && m.menu.getBoundingClientRect().bottom <= caret.top + 2;
    press(v.dom, "1", "Digit1");
    const micro = v.state.doc.lastChild.textContent.endsWith("10 µ") && !document.querySelector(".hold-menu");
    w5Type(" ");
    const a = await hold(v.dom, "a", "KeyA", (k) => w5Type(k));
    press(v.dom, "Escape", "Escape");
    const accents = a.items.slice(0, 2).join("") === "àá" && a.items.includes("α") && v.state.doc.lastChild.textContent.endsWith(" a");
    // A dialog's text box: its menu above the dialog, and a typed code
    const body = document.createElement("div");
    body.innerHTML = `<textarea class="st-hold" rows="2"></textarea>`;
    const p = openDialog({ title: "Typing", body, buttons: [{ label: "OK", value: true, primary: true }] });
    await wait(60);
    const ta = body.querySelector("textarea");
    ta.focus();
    const typeTa = (s) => { for (const c of s) { ta.setRangeText(c, ta.selectionStart, ta.selectionEnd, "end"); ta.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: c })); } };
    typeTa("5 ");
    const d = await hold(ta, "d", "KeyD", (k) => typeTa(k));
    const inDialog = !!d.menu && !!d.menu.closest("dialog[open]");
    press(ta, "1", "Digit1");
    const degree = ta.value === "5 °";
    typeTa(" \\mu ");
    const coded = ta.value === "5 ° µ ";
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", code: "Backspace", bubbles: true, cancelable: true }));
    const back = ta.value === "5 ° \\mu ";
    body.closest("dialog").querySelector(".dialog-buttons button").click();
    await p;
    const macMenu = await call("mac_accent_menu").catch(() => "failed");
    app.dirty = false;
    const got = { menu: m.items[0] === "µ", near, repeatStopped: m.repeatStopped, micro, accents, inDialog, degree, coded, back, macOff: macMenu === false || (macMenu === null && !IS_MAC) };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, macMenu, ta: ta.value, items: a.items });
  });

  await check("Hold m with another pane scrolling by itself (Pages Beside following the cursor): the menu stays open; the page scrolling shuts it", async () => {
    await w5Line();
    w5Type("1 ");
    const openMenu = async () => {
      v.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "m", code: "KeyM", bubbles: true, cancelable: true }));
      w5Type("m");
      let menu = null;
      for (let i = 0; i < 100 && !(menu = document.querySelector(".hold-menu")); i++) await wait(20);
      return menu;
    };
    const keyUp = () => v.dom.dispatchEvent(new KeyboardEvent("keyup", { key: "m", code: "KeyM", bubbles: true, cancelable: true }));
    const opened = !!(await openMenu());
    document.getElementById("preview").dispatchEvent(new Event("scroll"));   // (a pane beside the page)
    const stays = !!document.querySelector(".hold-menu");
    keyUp();
    app.el.scroller.dispatchEvent(new Event("scroll"));   // (the page the text is on)
    const shut = !document.querySelector(".hold-menu");
    app.dirty = false;
    const got = { opened, stays, shut };
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("Settings ▸ Symbol Shortcuts…: the keys to hold and the codes to type listed in tables; a key added there (v for ν) is kept, the rest stay prose's", async () => {
    const p = symbolShortcutsDialog(app.prefs);
    let dlg = null;
    for (let i = 0; i < 80 && !(dlg = document.querySelector("dialog[open] .symbol-shortcuts")?.closest("dialog")); i++) await wait(25);
    if (!dlg) return "no dialog";
    const rows = dlg.querySelectorAll('.sk-table[data-kind="hold"] tbody tr').length, codes = dlg.querySelectorAll('.sk-table[data-kind="codes"] tbody tr').length;
    dlg.querySelector('.sk-add[data-kind="hold"]').click();
    const last = dlg.querySelector('.sk-table[data-kind="hold"] tbody tr:last-child');
    last.querySelector(".sk-key").value = "v";
    last.querySelector(".sk-val").value = "ν";
    dlg.querySelector(".dialog-buttons button.primary").click();
    const got = await p;
    const hold = got && got.symbolHold;
    const ok = { rows: rows > 20, codes: codes > 40, added: !!hold && hold.v === "ν" && hold.m === "µ", codesKept: got && got.symbolCodes === null };
    return Object.values(ok).every(Boolean) || JSON.stringify({ ...ok, rows, codes });
  });

  await check("Format Painter and Change Case from the ribbon", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const end = v.state.doc.content.size;
    v.dispatch(v.state.tr.insert(end, N.paragraph.create(null, [schema.text("Painted", [schema.marks.strong.create()]), schema.text(" words here.")])));
    const start = v.state.doc.content.size - v.state.doc.lastChild.nodeSize + 1;
    const select = (a, b) => v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, start + a, start + b)));
    select(0, 7);
    app.run("formatPainter");
    const armed = !!app.painter && v.dom.classList.contains("painting");
    select(8, 13);
    v.dom.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    await wait(40);
    const words = v.state.doc.lastChild.childAfter(8).node;
    const painted = words.text === "words" && words.marks.some((m) => m.type.name === "strong") && !app.painter && !v.dom.classList.contains("painting");
    select(14, 18);
    const caseSelect = [...document.querySelectorAll("#ribbon select")].find((x) => x.title.startsWith("Change Case"));
    caseSelect.value = "upper";
    caseSelect.dispatchEvent(new Event("change"));
    await wait(20);
    const upper = v.state.doc.lastChild.textContent === "Painted words HERE.";
    app.dirty = false;
    const got = { armed, painted, upper, menu: !!caseSelect };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, text: v.state.doc.lastChild.textContent });
  });

  await check("the right-click menu: the Mac's spelling suggestions, Cut/Copy/Paste, and what fits a table, a link, a figure, a text box", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const labelsOf = () => [...document.querySelectorAll(".context-menu .cm-item")].map((b) => b.firstElementChild.textContent);
    const itemNamed = (l) => [...document.querySelectorAll(".context-menu .cm-item")].find((b) => b.firstElementChild.textContent === l);
    const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(30); } return false; };
    const rightClickAt = (x, y, el) => (el || document.elementFromPoint(x, y) || v.dom)
      .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
    const rightClick = (pos) => { const c = v.coordsAtPos(pos); rightClickAt(c.left + 1, (c.top + c.bottom) / 2); };
    const escape = () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    // 1. A misspelled word: the word is selected, suggestions on top, one click replaces it
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create(null, schema.text("We recieve the samples."))));
    const start = v.state.doc.content.size - v.state.doc.lastChild.nodeSize + 1;
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, start)).scrollIntoView());
    await wait(50);
    // (Windows, Linux: the spelling is Harper's, as you type: its issue's fixes and Add to Dictionary,
    // once it has underlined the word; on a Mac the Mac's suggestions, in bold, and Learn Spelling)
    if (!IS_MAC) await until(() => app.grammar?.at(start + 5)?.category === "spelling", 10000);
    rightClick(start + 5);
    const guessed = await until(() => (IS_MAC ? document.querySelector(".context-menu .cm-bold") : itemNamed("receive")));
    const selected = v.state.doc.textBetween(v.state.selection.from, v.state.selection.to) === "recieve";
    const spellLabels = labelsOf();
    const basics = ["Cut", "Copy", "Paste", "New Comment", "Link…", IS_MAC ? "Learn Spelling" : "Add to Dictionary"].every((l) => spellLabels.includes(l));
    itemNamed("receive")?.click();
    await wait(30);
    const fixed = v.state.doc.lastChild.textContent === "We receive the samples." && !document.querySelector(".context-menu");
    // 2. A word spelled right: no suggestions; Esc closes the menu
    rightClick(start + 18);
    await until(() => !labelsOf().includes("Checking spelling…"));
    const quiet = !document.querySelector(".context-menu .cm-bold") && labelsOf().includes("Copy");
    escape();
    const closed = !document.querySelector(".context-menu");
    // 3. A table: rows, columns, merge and split
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, v.state.doc.content.size - 1)));
    cmd.insertTable(2, 2)(v.state, v.dispatch);
    await wait(80);
    const cell = findNode(N.table_cell);
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, cell.pos + 2)).scrollIntoView());
    await wait(30);
    rightClick(cell.pos + 2);
    await wait(30);
    const tableLabels = labelsOf();
    const table = ["Insert Row Below", "Insert Column Right", "Delete Row", "Delete Column", "Merge Cells", "Split Cell"].every((l) => tableLabels.includes(l));
    escape();
    // 4. A link: open, edit or remove it
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create(null,
      [schema.text("See "), schema.text("the site", [schema.marks.link.create({ href: "https://example.org" })]), schema.text(" now.")])));
    const ls = v.state.doc.content.size - v.state.doc.lastChild.nodeSize + 1;
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, ls)).scrollIntoView());
    await wait(30);
    rightClick(ls + 6);
    await wait(30);
    const linkLabels = labelsOf();
    const linkItems = ["Open Link", "Edit Link…", "Remove Link"].every((l) => linkLabels.includes(l)) && !linkLabels.includes("Link…");
    itemNamed("Remove Link")?.click();
    await wait(20);
    let linked = false;
    v.state.doc.lastChild.forEach((n) => { if (n.marks.some((m) => m.type.name === "link")) linked = true; });
    // 5. A figure: Crop and Replace Picture, and the figure selected
    const info = await call("selftest_figure", app.docId);
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, v.state.doc.content.size - 1)));
    cmd.insertFigure(info)(v.state, v.dispatch);
    await wait(150);
    const art = [...document.querySelectorAll(".prose-figure .figure-art")].pop();
    art.scrollIntoView();
    const r = art.getBoundingClientRect();
    rightClickAt(r.left + 10, r.top + 10, art);
    await wait(30);
    const figLabels = labelsOf();
    const figure = figLabels.includes("Crop…") && figLabels.includes("Replace Picture…") && v.state.selection.node?.type === N.figure;
    escape();
    // 6. A comment box: spelling for the word the web view selects there, and Select All
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, start + 15, start + 22)));
    app.comments.add();
    await wait(60);
    const ta = document.querySelector(".comment-card textarea");
    let box = false;
    if (ta) {
      ta.focus();
      ta.value = "I recieve";
      ta.setSelectionRange(2, 9);
      const tr2 = ta.getBoundingClientRect();
      rightClickAt(tr2.left + 5, tr2.top + 5, ta);
      await until(() => itemNamed("receive"));
      const boxLabels = labelsOf();
      itemNamed("receive")?.click();
      await wait(20);
      box = ta.value === "I receive" && ["Cut", "Copy", "Paste", "Select All"].every((l) => boxLabels.includes(l)) && !boxLabels.includes("New Comment");
    }
    const bogus = (await call("edit_action", "bogus")) === false;
    app.dirty = false;
    const got = { guessed, selected, basics, fixed, quiet, closed, table, linkItems, unlinked: !linked, figure, box, bogus };
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("paste from Word and Google Docs: headings, lists, tables, footnotes, sub/superscripts, links, pictures as figures with their captions", async () => {
    const pasteIn = (which) => pasteSample(app, which);
    const exact = (text) => { let f = null; v.state.doc.descendants((n) => { if (!f && n.isText && n.text === text) f = n; return !f; }); return f ? f.marks.map((m) => m.type.name) : null; };
    const within = (word) => { let f = null; v.state.doc.descendants((n) => { if (!f && n.isText && new RegExp(`\\b${word}\\b`).test(n.text)) f = n; return !f; }); return f ? f.marks.map((m) => m.type.name) : null; };
    const all = (type) => { const out = []; v.state.doc.descendants((n) => { if (n.type === type) out.push(n); return true; }); return out; };
    // 1. Word
    const wordNotes = await pasteIn("word") || [];
    const h = all(N.heading)[0];
    const para = all(N.paragraph).find((p) => p.textContent.startsWith("Plants were"));
    const note = all(N.footnote)[0];
    const lists = all(N.bullet_list);
    const outer = lists.find((l) => l.childCount === 2);
    const ol = all(N.ordered_list)[0];
    const tf = all(N.table_figure)[0];
    const fig = all(N.figure)[0];
    const word = {
      heading: !!h && h.attrs.level === 1 && h.textContent === "Results",
      text: !!para && para.textContent.includes("at 25 °C") && para.textContent.endsWith("and CO2 was kept constant.") && !para.textContent.includes("not"),
      // ("vitro" may sit in a longer italic run: a journal or template whose house style puts Latin
      // phrases in italics, e.g. bioRxiv (house style), turns "in vitro" italic as it's pasted)
      marks: (exact("grown") || []).includes("strong") && (within("vitro") || []).includes("em") && (exact("2") || []).includes("subscript"),
      footnote: !!note && note.textContent.trim() === "In a growth chamber.",
      lists: !!outer && outer.child(0).textContent.startsWith("First point") && outer.child(0).lastChild.type === N.bullet_list
        && outer.child(0).lastChild.textContent === "A sub-point" && outer.child(1).textContent === "Second point"
        && !!ol && ol.textContent === "Step one",
      table: !!tf && tf.child(0).textContent === "Plant heights" && tf.child(1).child(0).child(0).type === N.table_header
        && tf.child(1).child(1).child(1).textContent === "12",
      figure: !!fig && !!fig.attrs.asset && fig.attrs.id.startsWith("fig-") && Math.abs(fig.attrs.width - 63.5) < 0.05
        && fig.textContent === "Leaves under stress.",
      // (Word's equation: prose's own, its LaTeX from its OMML)
      equation: !wordNotes.some((n) => n.includes("equation")) && all(N.math_inline).some((m) => m.attrs.tex === "x")
        && all(N.paragraph).some((p) => p.textContent.replace(/\s+/g, " ") === "The equation holds."),
      noMarkers: !v.state.doc.textContent.includes("·") && !v.state.doc.textContent.includes("[1]"),
    };
    // 2. Google Docs
    await pasteIn("gdocs");
    const gh = all(N.heading)[0];
    const glists = all(N.bullet_list);
    const gouter = glists.find((l) => l.childCount === 2);
    const gtf = all(N.table_figure)[0];
    const gfig = all(N.figure)[0];
    const link = (exact("a link") || []);
    const gdocs = {
      heading: !!gh && gh.attrs.level === 1 && gh.textContent === "Methods",
      marks: (exact("Bold") || []).includes("strong") && !(exact(" then ") || ["strong"]).includes("strong")
        && (exact("italic") || []).includes("em") && (exact("2") || []).includes("superscript"),
      link: link.includes("link") && !link.includes("underline"),
      lists: !!gouter && gouter.child(0).lastChild.type === N.bullet_list && gouter.child(0).lastChild.textContent === "Nested"
        && gouter.child(1).textContent === "Item two",
      table: !!gtf && gtf.child(1).child(0).child(0).type === N.table_header && gtf.child(1).child(1).child(0).textContent === "ABC1",
      figure: !!gfig && !!gfig.attrs.asset && Math.abs(gfig.attrs.width - 79.38) < 0.05 && gfig.textContent === "Seedlings.",
    };
    // 3. A copy of a figure already in the document gets its own id; a moved one keeps it
    const copy = app.freshIds(new Slice(Fragment.from(gfig), 0, 0)).content.firstChild;
    const ids = { copied: copy.attrs.id !== gfig.attrs.id && copy.attrs.id.startsWith("fig-") };
    app.dirty = false;
    const got = { ...Object.fromEntries(Object.entries(word).map(([k, x]) => [`word_${k}`, x])),
      ...Object.fromEntries(Object.entries(gdocs).map(([k, x]) => [`gdocs_${k}`, x])), ...ids };
    return Object.values(got).every(Boolean) || JSON.stringify(Object.fromEntries(Object.entries(got).filter(([, x]) => !x)));
  });

  await check("Help ▸ Sample Document: a short made-up paper (its figure drawn at its true size, a table, an equation, citations, a footnote, a code box, a co-author's changes and comment thread), not saved anywhere; it typesets", async () => {
    app.dirty = false;
    const res = await app.sampleDocument();
    const found = { figure: null, table: false, eq: false, code: false, ins: false, del: false, cite: false, note: false };
    v.state.doc.descendants((n) => {
      if (n.type === N.figure) found.figure = n.attrs;
      if (n.type === N.table_figure) found.table = true;
      if (n.type === N.math_display) found.eq = true;
      if (n.type === N.code_block) found.code = true;
      if (n.type === N.citation) found.cite = true;
      if (n.type === N.footnote) found.note = true;
      if (n.isText && n.marks.some((m) => m.type === schema.marks.insertion)) found.ins = true;
      if (n.isText && n.marks.some((m) => m.type === schema.marks.deletion)) found.del = true;
      return true;
    });
    const thread = ((app.comments.threads || {})["sample-c1"] || {}).thread || [];
    await settle();
    const r = { opened: !!res && app.name === "Welcome to prose" && !app.path && !app.dirty,
      figure: !!found.figure && Math.abs(found.figure.width - 89) < 0.5 && /^Bar chart:/.test(found.figure.alt),
      parts: found.table && found.eq && found.code && found.cite && found.note, changes: found.ins && found.del,
      thread: thread.length === 2 && thread[1].author === "Matthew Davis", refs: app.references.length === 2,
      typeset: app.pageCount >= 2 && !(app.lastRender && app.lastRender.error) };
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, found, pages: app.pageCount });
  });

  await check("Help ▸ Report a Problem: a report file (the version, the system, switches and choices, the log's end; nothing of the documents), and the editor's errors in the log", async () => {
    await call("log_error", "selftest: an error in the page, for the log");
    const making = app.reportProblem();
    let dlg = await settleDialog(making);
    const asked = !!dlg && /None of your documents go in it/.test(dlg.textContent) && !!dlg.querySelector(".pr-notes");
    if (dlg) { dlg.querySelector(".pr-notes").value = "The self-test's report."; dlg.querySelector(".dialog-buttons button.primary").click(); }
    await wait(300);
    dlg = await settleDialog();
    const saved = !!dlg && /prose-report-\d{8}-\d{6}\.zip is in your/.test(dlg.textContent);
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    const got = await making;
    const there = !!got && await call("selftest_exists", got.path);
    const r = { asked, saved, there };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, got });
  });

  await check("Help ▸ Cite prose copies the reference (APA, this version) and shows it with the title in italics; Copy BibTeX and Copy RIS copy those", async () => {
    const info = await call("hello");
    const opening = app.run("citeProse");
    const dlg = await settleDialog(opening);
    const ref = dlg && dlg.querySelector(".cite-ref");
    const first = await call("copied_text");
    const press = async (label) => {
      const b = dlg && [...dlg.querySelectorAll(".cite-copy button")].find((x) => x.textContent === label);
      if (b) b.click();
      await wait(200);
      return (await call("copied_text")) || {};
    };
    const bib = await press("Copy BibTeX"), ris = await press("Copy RIS");
    const r = { title: !!dlg && dlg.querySelector("h2").textContent === "Cite prose",
      apa: !!ref && ref.textContent.startsWith("Davis, M. (") && ref.textContent.includes(`prose (Version ${info.version}) [Computer software]`),
      italics: !!ref && (ref.querySelector("i") || {}).textContent === "prose",
      copied: !!first && !!ref && first.text === ref.textContent && /<i>prose<\/i>/.test(first.html || ""),
      bib: (bib.text || "").startsWith("@software{Davis_prose_") && bib.text.includes(`version = {${info.version}}`),
      ris: (ris.text || "").startsWith("TY  - COMP") && ris.text.includes(`ET  - ${info.version}`) };
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    await opening;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, ref: ref && ref.textContent, first });
  });

  // Updates (updates.js): the updater told what to say (selftest_update), so each state shows as an
  // installed prose would show it; Restart Now asks prose to close and install, but the self-test's
  // window stays (api.py update_restart). Each check sets its own state and puts the real one back.
  const upd = (() => {
    const notes = "What's new:\n\n- Pages twice as fast\n- Figures snap to the margins";
    const v9 = { version: "9.9.9", notes, prerelease: false, env_changed: false, approved: false, go_back: false };
    const base = { kind: "installed", mode: "auto", channel: "stable", error: null, busy: null, failed: null, update: null, staged: null,
      previous: null, updated: null, installing: false, log: null, checked: Date.now() / 1000 };
    const top = () => [...document.querySelectorAll("dialog[open]")].at(-1);
    const closeAll = () => { for (const d of document.querySelectorAll("dialog[open]")) { const b = [...d.querySelectorAll(".dialog-buttons button")].find((x) => !x.classList.contains("primary")) || d.querySelector(".dialog-buttons button"); if (b) b.click(); else d.close(); } };
    const button = (el, text) => [...((el && el.querySelectorAll("button")) || [])].find((b) => b.textContent === text);
    const soon = async (cond, ms = 4000) => { for (let t = 0; t < ms; t += 100) { if (await cond()) return true; await wait(100); } return !!(await cond()); };
    const fake = async (st) => { await call("selftest_update", { ...base, ...st }); await app.updates.poll(); };
    const chip = () => app.updates.chip;
    const restarting = async () => (await call("update_status")).restarting;
    const run = async (fn) => {
      const keep = app.updates.restartDelay;
      app.updates.restartDelay = 50;
      try { return await fn(); } finally {
        closeAll();
        app.updates.restartDelay = keep;
        await call("selftest_update", null);
        await app.updates.poll();
      }
    };
    return { notes, v9, top, closeAll, button, soon, fake, chip, restarting, run };
  })();

  await check("Updates: a downloaded update shows in the status bar (it installs when prose quits); clicking it shows What's new, and Restart Now has prose close to install it", () => upd.run(async () => {
    await upd.fake({ staged: upd.v9, update: upd.v9 });
    const c = upd.chip();
    const shown = !!c && !c.hidden && c.textContent === "prose 9.9.9 is ready" && /installs when you quit/.test(c.title) && !!c.closest("#status");
    c.click();
    await settleDialog();
    const dlg = upd.top();
    const whatsNew = !!dlg && dlg.querySelector("h2").textContent === "prose 9.9.9" && dlg.querySelectorAll(".release-notes li").length === 2
      && !!upd.button(dlg, "Restart Now") && !!upd.button(dlg, "Skip This Version") && /installs when you quit/.test(dlg.textContent);
    upd.button(dlg, "Restart Now")?.click();
    const restarted = await upd.soon(upd.restarting) && await upd.soon(() => /closes now and opens again/.test((upd.top() || {}).textContent || ""));
    const r = { shown, whatsNew, restarted };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, chip: c && [c.hidden, c.textContent, c.title], dlg: dlg && dlg.textContent });
  }));

  await check("Updates: Restart Now with unsaved changes asks first; Restart Without Saving keeps a recovery copy to offer back", () => upd.run(async () => {
    const before = v.state.doc, wasDirty = app.dirty;
    await upd.fake({ staged: upd.v9, update: upd.v9 });
    endText("A change before updating.");
    const installing = app.updates.install("update");
    await settleDialog();
    const dlg = upd.top();
    const asked = !!dlg && dlg.querySelector("h2").textContent === "Unsaved changes" && !!upd.button(dlg, "Save and Restart") && !!upd.button(dlg, "Restart Without Saving");
    upd.button(dlg, "Restart Without Saving")?.click();
    const ok = await installing;
    const kept = await call("selftest_recovery_exists", app.docId);
    const r = { asked, ok, kept, restarting: await upd.restarting() };
    await call("recovery_discard", app.docId);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, before.content));
    app.dirty = wasDirty;
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  }));

  await check("Updates: with Ask me first a newer version shows as out, with Update Now and Skip This Version, which skips it", () => upd.run(async () => {
    await upd.fake({ mode: "ask", update: { version: "9.9.9", notes: upd.notes, prerelease: false } });
    const c = upd.chip();
    const out = !c.hidden && c.textContent === "prose 9.9.9 is out";
    c.click();
    await settleDialog();
    const dlg = upd.top();
    const choices = !!upd.button(dlg, "Update Now") && !!upd.button(dlg, "Skip This Version");
    upd.button(dlg, "Skip This Version")?.click();
    const skipped = await upd.soon(async () => (await call("update_status")).skip === "9.9.9");
    await call("update_skip", null);
    const r = { out, choices, skipped };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, chip: c.textContent, dlg: dlg && dlg.textContent });
  }));

  await check("Updates: an update that didn't install shows in the status bar, says why, and offers Try Again Now and the log", () => upd.run(async () => {
    await upd.fake({ staged: upd.v9, failed: { version: "9.9.9", error: "the tools prose uses couldn't be updated" }, tries: 2, max_tries: 2 });
    const c = upd.chip();
    const shown = !c.hidden && c.textContent === "The update didn't install" && c.classList.contains("warn");
    c.click();
    await settleDialog();
    const dlg = upd.top();
    const said = !!dlg && /couldn't be updated/.test(dlg.textContent) && /won't try again by itself/.test(dlg.textContent)
      && !!upd.button(dlg, "Try Again Now") && !!upd.button(dlg, "Show the Log");
    const r = { shown, said };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, chip: c.textContent, dlg: dlg && dlg.textContent });
  }));

  await check("Settings ▸ Updates: when a new version is out (install when prose quits, ask, don't look), test versions, where things stand, Restart Now and Go Back; the setting is kept with Save", () => upd.run(async () => {
    const keepPrefs = { updates: app.prefs.updates || "auto", update_channel: app.prefs.update_channel || "stable" };
    await upd.fake({ staged: upd.v9, update: upd.v9, previous: { version: "9.9.8", notes: "", prerelease: false } });
    const opening = app.run("preferences");
    await settleDialog(opening);
    const dlg = upd.top();
    const sel = dlg && dlg.querySelector(".upd-mode"), test = dlg && dlg.querySelector(".upd-test");
    const view = dlg && dlg.querySelector(".update-view");
    await upd.soon(() => !!view && /9\.9\.9 is ready/.test(view.textContent));
    const shown = !!sel && sel.value === keepPrefs.updates && [...sel.options].map((o) => o.value).join() === "auto,ask,off" && !!test
      && !!view && /9\.9\.9 is ready/.test(view.textContent) && !!upd.button(view, "Restart Now") && !!upd.button(view, "Go Back to 9.9.8") && !!upd.button(view, "Check Now");
    if (sel) sel.value = "ask";
    dlg?.querySelector(".dialog-buttons button.primary")?.click();
    await opening;
    const kept = await upd.soon(async () => (await call("prefs_get")).updates === "ask");
    app.prefs = await call("prefs_set", keepPrefs);
    const r = { shown, kept };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, view: view && view.textContent });
  }));

  await check("Updates: after an update, What's new shows once (in the window prose opened with)", () => upd.run(async () => {
    await call("selftest_update", { kind: "installed", mode: "auto", updated: { version: "9.9.9", from: "9.9.8", notes: upd.notes, go_back: false } });
    const firstWindow = app.info.firstWindow;
    app.info.firstWindow = true;
    try { await app.updates.poll(true); } finally { app.info.firstWindow = firstWindow; }
    await settleDialog();
    const dlg = upd.top();
    const shown = !!dlg && dlg.querySelector("h2").textContent === "Updated to prose 9.9.9" && dlg.querySelectorAll(".release-notes li").length === 2;
    return shown || (dlg ? dlg.textContent : "no dialog");
  }));

  await check("Check for Updates…: in the prose menu on a Mac, in Help elsewhere; from a source folder it says prose doesn't update itself", async () => {
    const help = app.menuSpec().find((m) => m.title === "Help").items.some((i) => i && i.action === "checkForUpdates");
    const where = IS_MAC ? !help : help;
    const opening = app.run("checkForUpdates");
    await settleDialog(opening);
    const dlg = document.querySelector("dialog[open]");
    const said = !!dlg && dlg.querySelector("h2").textContent === "Check for Updates" && /source folder/.test(dlg.textContent);
    dlg?.querySelector(".dialog-buttons button.primary")?.click();
    await opening;
    const r = { where, said };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, dlg: dlg && dlg.textContent });
  });

  await check("Help ▸ Search Commands… (⇧⌘P; labapp's command search, shared with mosaic; 2 Dec 2026): every command in the menus, each with its shortcut and menu, in prose's colours; a few letters find one, letters starting its words or in order too (tc: Track Changes; expdf: Export as PDF…), a menu's name too; ↓ ↑ choose, Return runs it with the keys back in the page; the ones used lately on top next time; Escape closes it; not over another dialog; ⌘/ stays Leave Out", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    const box = () => document.querySelector("dialog.labapp-cmdsearch[open]");
    const input = () => box()?.querySelector(".labapp-cmdsearch-input");
    const type = (q) => { input().value = q; input().dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: q.slice(-1) })); };
    const press = (key) => input()?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    const rows = () => [...(box()?.querySelectorAll(".labapp-cmdsearch-item") || [])];
    const part = (li, what) => li?.querySelector(`.labapp-cmdsearch-${what}`)?.textContent || "";
    const lit = () => part(box()?.querySelector('.labapp-cmdsearch-item[aria-selected="true"]'), "name");
    // ⇧⌘P: a real key press on a Mac (through WebKit as AppKit hands it), else as the page gets it
    v.focus();
    const real = IS_MAC && (await realKeys([["cmd", true], ["shift", true], ["key", "P"], ["shift", false], ["cmd", false]]));
    if (!real) v.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "P", shiftKey: true, metaKey: IS_MAC, ctrlKey: !IS_MAC, bubbles: true, cancelable: true }));
    for (let i = 0; i < 40 && !box(); i++) await wait(25);
    r.opens = !!box() && document.activeElement === input() && !!box().closest("[data-no-symbols]");
    // Every command in the menus, once (not Search Commands… itself)
    const actions = new Set();
    const walk = (items) => { for (const it of items || []) if (it && typeof it === "object" && !it.recent && !it.window) { if (it.items) walk(it.items); else if (it.action && it.enabled !== false) actions.add(it.action); } };
    for (const m of app.menuSpec()) if (!m.window) walk(m.items);
    actions.delete("commandSearch");
    r.all = rows().length === actions.size && actions.size > 150;
    // (in prose's colours and font)
    const like = document.createElement("div");
    like.style.cssText = "position:fixed;left:-99px;background:var(--surface);color:var(--ink);font-family:var(--ui)";
    document.body.append(like);
    const cs = getComputedStyle(box()), ls = getComputedStyle(like);
    r.colours = cs.backgroundColor === ls.backgroundColor && cs.color === ls.color && cs.fontFamily === ls.fontFamily;
    like.remove();
    type("export pdf");
    r.shortcut = part(rows()[0], "name") === "Export as PDF…" && part(rows()[0], "keys") === keyLabel("⌘P") && part(rows()[0], "path") === "File"
      && !!rows()[0].querySelector("mark");
    type("tc");
    const tc = rows().slice(0, 3).map((li) => part(li, "name"));
    type("expdf");
    r.fuzzy = tc.includes("Track Changes") && part(rows()[0], "name") === "Export as PDF…";
    type("theme dark");
    r.menuWords = part(rows()[0], "name") === "Dark" && part(rows()[0], "path") === "View ▸ Theme";
    type("leave out");
    r.leaveOut = part(rows()[0], "name") === "Leave Out" && part(rows()[0], "keys") === keyLabel("⌘/");
    type("zzqqxx");
    r.none = rows().length === 0 && box().querySelector(".labapp-cmdsearch-empty")?.textContent === "No command matches";
    // ↓ ↑ choose, Return runs (Zoom In), the keys back in the page
    const zoomWas = app.zoomNow();
    app.zoomTo(1);
    type("zoom");
    const first = lit();
    press("ArrowDown");
    const second = lit();
    press("ArrowDown");
    const third = lit();
    press("ArrowUp");
    r.choose = first === "Zoom…" && second === "Zoom In" && third === "Zoom Out" && lit() === "Zoom In";
    press("Enter");
    await wait(150);
    r.ran = !box() && app.zoomNow() > 1 && v.hasFocus();
    r.kept = (app.prefs.recentCommands || [])[0] === "zoomIn";
    app.zoomTo(zoomWas);   // (as it was, for the checks after)
    // Next time: the ones used lately on top; Escape closes it, the keys back in the page
    app.run("commandSearch");
    const heads = [...(box()?.querySelectorAll(".labapp-cmdsearch-head") || [])].map((h) => h.textContent);
    r.recent = heads[0] === "Recently used" && part(rows()[0], "name") === "Zoom In";
    press("Escape");
    await wait(50);
    r.escape = !box() && !document.querySelector("dialog.labapp-cmdsearch") && v.hasFocus();
    // In the Help menu with its shortcut; not over another dialog
    const help = app.menuSpec().find((m) => m.title === "Help").items[0];
    r.menu = help?.title === "Search Commands…" && help.keys === "⇧⌘P";
    const other = document.createElement("dialog");
    document.body.append(other);
    other.showModal();
    app.run("commandSearch");
    r.notOver = !box();
    other.close();
    other.remove();
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, real, rows: rows().length, actions: actions.size, tc, first, second, third, heads, fg: [cs.color, ls.color], bg: [cs.backgroundColor, ls.backgroundColor] });
  });

  await check("Statements entered once go under the journal's headings; the Submission Form lists what to copy; journals are compared; items move to the supplement; figure sizes are listed", async () => {
    const top = () => [...document.querySelectorAll("dialog[open]")].at(-1);
    const until = async (cond, ms = 4000) => { for (let i = 0; i < ms / 50 && !cond(); i += 1) await wait(50); return !!cond(); };
    const press = (dlg, label) => { const b = [...dlg.querySelectorAll("button")].find((x) => x.textContent === label); if (b) b.click(); return !!b; };
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    const t = (text) => schema.text(text);
    const fig = (id) => N.figure.create({ id, asset: info.asset, width: 200, height: info.height, autocrop: true }, [N.figcaption.create(null, t(`Legend of ${id}.`))]);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Trees and their genomes")),
      N.abstract.create(null, [N.paragraph.create(null, t("An abstract of a few words."))]),
      N.heading.create({ level: 1 }, t("Results")), N.paragraph.create(null, t("The trees grew.")), fig("fig-move01"), fig("fig-move02"),
      N.heading.create({ level: 1 }, t("References"))]));
    app.meta = { authors: [{ given: "Ana", family: "Lopez", affiliation: "1", corresponding: true, email: "ana@example.edu" }, { given: "Li", family: "Wei", affiliation: "1" }],
      affiliations: [{ id: "1", name: "A University" }], keywords: ["trees", "genomes"] };
    // 1. Statements
    const stating = app.run("statements");
    await until(() => top() && /Statements/.test(top().querySelector("h2").textContent));
    let dlg = top();
    const grid = dlg.querySelectorAll("input[data-role]").length === 14 * 2;
    dlg.querySelector('input[data-role="conceptualization"][data-author="0"]').click();
    dlg.querySelector('input[data-role="software"][data-author="1"]').click();
    dlg.querySelector("[name=data]").value = "Reads are at the SRA under PRJNA1.";
    dlg.querySelector("[name=none]").click();
    dlg.querySelector(".dialog-buttons button.primary").click();
    await stating;
    await wait(200);
    const heads = []; v.state.doc.forEach((n) => { if (n.type === N.heading) heads.push(n.textContent); });
    const text = v.state.doc.textContent;
    const written = heads.includes("Data availability") && heads.includes("Author contributions") && /Reads are at the SRA under PRJNA1\./.test(text)
      && /The authors declare no competing interests\./.test(text)
      // (the roles as the CRediT block, worded as the journal asks: by author, initials; 6 Dec 2026)
      && findCredit(v.state.doc).length === 1
      && /A\.L\.: Conceptualization\. L\.W\.: Software\./.test(document.querySelector(".ProseMirror .prose-credit-block .cr-out")?.textContent || "");
    const kept = app.meta.statements.contributions.roles["1"][0] === "software" && app.meta.statements.competing.none === true;
    // 2. The submission form
    const forming = app.run("submissionForm");
    await until(() => top() && /Submission form/.test(top().querySelector("h2").textContent));
    dlg = top();
    const labels = [...dlg.querySelectorAll(".sf-label")].map((e) => e.textContent.replace(/\s*\(.*$/, ""));
    const fields = ["Title", "Abstract", "Keywords", "All authors, in order", "Corresponding author", "Email", "Words in the main text", "Data availability"].every((l) => labels.includes(l));
    const copy = dlg.querySelector("button[data-i]");
    copy.click();
    await until(() => copy.textContent !== "Copy");
    const copied = copy.textContent;   // ("Copied", or "Couldn't copy" in a window that isn't in front)
    dlg.querySelector(".dialog-buttons button.primary").click();
    await forming;
    // 3. Journals compared
    const comparing = app.run("compareJournals");
    await until(() => top() && /Compare journals/.test(top().querySelector("h2").textContent));
    dlg = top();
    for (const box of dlg.querySelectorAll("input[type=checkbox]")) box.checked = ["nature", "pnas", "cell"].includes(box.value);
    dlg.querySelector(".dialog-buttons button.primary").click();
    await until(() => top() && /against each journal/.test(top().querySelector("h2").textContent));
    dlg = top();
    const rows = dlg.querySelectorAll(".compare-journals tr").length - 1;
    const compared = rows === 3 && dlg.querySelectorAll("button[data-key]").length === 2 && /wider than its widest figure/.test(dlg.textContent);
    dlg.querySelector(".dialog-buttons button.primary").click();
    await comparing;
    // 4. Figure sizes (Nature's widest is 180 mm; these are 200)
    const fitting = app.run("figureFit");
    await until(() => top() && /Figure sizes/.test(top().querySelector("h2").textContent));
    dlg = top();
    const sized = dlg.querySelectorAll(".figure-fit tr.ff-bad").length === 2 && /wider than Nature/.test(dlg.textContent);
    dlg.querySelector(".dialog-buttons button.primary").click();
    await fitting;
    // 5. To the supplement and back
    const moving = app.run("moveItems");
    await until(() => top() && /Main text or supplement/.test(top().querySelector("h2").textContent));
    dlg = top();
    dlg.querySelector('input[value="fig-move02"]').checked = true;
    dlg.querySelector(".dialog-buttons button.primary").click();
    await moving;
    await wait(200);
    const s = supplementOf(v.state.doc);
    let inSupp = 0; if (s) s.node.forEach((n) => { if (n.type === N.figure) inSupp += 1; });
    let mainFigs = 0; v.state.doc.forEach((n) => { if (n.type === N.figure) mainFigs += 1; });
    const moved = inSupp === 1 && mainFigs === 1;
    const back = app.run("moveItems");
    await until(() => top() && /Main text or supplement/.test(top().querySelector("h2").textContent));
    dlg = top();
    for (const box of dlg.querySelectorAll("input[type=checkbox]")) box.checked = /^sfig-|^efig-/.test(box.value);
    const offered = [...dlg.querySelectorAll("input[type=checkbox]")].filter((b) => b.checked).length === 1;
    dlg.querySelector(".dialog-buttons button.primary").click();
    await back;
    await wait(200);
    mainFigs = 0; v.state.doc.forEach((n) => { if (n.type === N.figure) mainFigs += 1; });
    const returned = offered && mainFigs === 2;
    app.dirty = false;
    const r = { grid, written, kept, fields, compared, sized, moved, returned };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, heads, labels: labels.slice(0, 12), copied, rows, inSupp, mainFigs });
  });

  await check("Authors and CRediT (6 Dec 2026): a new Nature document has the author block under the title, as Nature's title block prints it; its Copy ▾ puts the names, the names with their numbers, or the whole block on the clipboard as HTML and text, and says Copied; the CRediT block ticks a role (⌘Z takes it back, ⇧⌘Z puts it back), its switch words the statement by role, and the pages print the statement once in the Author contributions and the authors once", async () => {
    const until = async (cond, ms = 4000) => { for (let i = 0; i < ms / 50 && !cond(); i += 1) await wait(50); return !!cond(); };
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (text) => schema.text(text);
    const r = { fresh: !!findBlock(v.state.doc) };
    app.meta.authors = withAuthorIds([{ given: "Ana", family: "Lopez", affiliation: "1", corresponding: true, email: "ana@x.edu" }, { given: "Li", family: "Wei", affiliation: "1,2" }]);
    app.meta.affiliations = [{ id: "1", name: "Department of Roots" }, { id: "2", name: "Department of Shoots" }];
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Roots in shade")), N.author_block.create(),
      N.heading.create({ level: 1 }, t("Introduction")), N.paragraph.create(null, t("Bodyword roots grew.")),
      N.heading.create({ level: 1 }, t("Author contributions")), N.credit_block.create(), N.heading.create({ level: 1 }, t("References"))]));
    authorBlocks.refresh();
    creditBlocks.refresh();
    await wait(30);
    const block = document.querySelector(".ProseMirror .prose-author-block");
    r.shown = !!block && /Ana Lopez/.test(block.textContent) && /Nature’s title block/.test(block.getAttribute("data-note") || "");
    // Copy ▾ ▸ Names with Affiliation Numbers
    block.querySelector(".block-copy").click();
    await until(() => document.querySelector(".block-copy-menu"));
    const menu = document.querySelector(".block-copy-menu");
    r.menu = !!menu && [...menu.querySelectorAll("button")].map((b) => b.textContent).join("|") === "Names Only|Names with Affiliation Numbers|Full Author Information";
    menu.querySelector('[data-key="marked"]').click();
    await until(() => block.querySelector(".block-copy.said"));
    const copied = (await call("copied_text")) || {};
    r.copied = copied.text === "Ana Lopez¹* and Li Wei¹,²" && /Ana Lopez<sup>1\*<\/sup> and Li Wei<sup>1,2<\/sup>/.test(copied.html || "") || JSON.stringify(copied);
    r.said = !!block.querySelector(".block-copy.said");
    block.querySelector(".block-copy").click();
    await until(() => document.querySelector(".block-copy-menu"));
    document.querySelector('.block-copy-menu [data-key="full"]').click();
    await wait(100);
    const full = (await call("copied_text")) || {};
    r.full = /Department of Roots/.test(full.text || "") && /Corresponding author/.test(full.text || "") || JSON.stringify(full);
    // The CRediT block: a tick, undone, redone; the wording by role
    const credit = document.querySelector(".ProseMirror .prose-credit-block");
    const box = credit && credit.querySelector(`input[data-role="conceptualization"][data-key="${app.meta.authors[0].id}"]`);
    r.grid = !!credit && credit.querySelectorAll("input[type=checkbox]").length === 28;
    box.click();
    // (the block drawn again with the tick: asked for afresh)
    const out = () => document.querySelector(".ProseMirror .prose-credit-block .cr-out")?.textContent || "";
    await until(() => /A\.L\.: Conceptualization\./.test(out()));
    r.ticked = rolesOf(app.meta)[0].includes("conceptualization") && /A\.L\.: Conceptualization\./.test(out()) || out();
    undo(v.state, v.dispatch);
    await wait(30);
    r.undone = !rolesOf(app.meta)[0].length;
    redo(v.state, v.dispatch);
    await wait(30);
    r.redone = rolesOf(app.meta)[0].includes("conceptualization");
    const by = document.querySelector(".ProseMirror .prose-credit-block .cr-by");
    by.value = "role";
    by.dispatchEvent(new Event("change", { bubbles: true }));
    await wait(30);
    r.reworded = /Conceptualization: A\.L\./.test(document.querySelector(".ProseMirror .prose-credit-block .cr-out").textContent);
    // The pages: the statement in the Author contributions, the authors once
    await app.render();
    const lines = [];
    for (let p = 0; p < 3; p++) { try { lines.push(...(await call("selftest_page_lines", app.docId, app.lastRender.rev, p)).lines.map((l) => l.text)); } catch { break; } }
    const text = lines.join(" ");
    r.printed = /Conceptualization: A\.L\./.test(text) || text.slice(0, 400);
    r.once = (text.match(/Li Wei/g) || []).length === 1 || text.slice(0, 400);
    r.inDoc = findCredit(v.state.doc).length === 1;
    app.dirty = false;
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("Authors and CRediT, opening (review 7 Dec 2026): a document opened the first time gets the author block and the CRediT block, with nothing to save; opened again once they were placed, a block taken out stays out; Make Text makes the statement ordinary text and ⌘Z puts the block back", async () => {
    const t = (text) => schema.text(text);
    const doc = N.doc.create(null, [N.title.create(null, t("Roots")), N.heading.create({ level: 1 }, t("Introduction")), N.paragraph.create(null, t("Text.")),
      N.heading.create({ level: 1 }, t("Author contributions")), N.heading.create({ level: 1 }, t("References"))]);
    const meta = { authors: withAuthorIds([{ given: "Ana", family: "Lopez" }]) };
    const open = (settings) => app.loadResult({ docId: app.docId, path: null, name: "Blocks", pandoc: docToPandoc(doc, meta), settings }, false);
    app.dirty = false;
    open({ journal: "nature" });
    await wait(30);
    const r = { author: !!findBlock(v.state.doc), credit: findCredit(v.state.doc).length === 1, placed: app.settings.blocksPlaced === true, clean: !app.dirty };
    // Make Text: the statement as text, ⌘Z the block again
    app.meta.statements = { contributions: { ...withRoles(app.meta, { [app.meta.authors[0].id]: ["conceptualization"] }), mode: "credit" } };
    creditToText(app, findCredit(v.state.doc)[0].pos);
    r.text = !findCredit(v.state.doc).length && /A\.L\.: Conceptualization\./.test(v.state.doc.textContent);
    undo(v.state, v.dispatch);
    r.back = findCredit(v.state.doc).length === 1 && !/A\.L\.: Conceptualization\./.test(v.state.doc.textContent);
    // Opened again, the blocks placed before and taken out since: they stay out
    open({ journal: "nature", blocksPlaced: true });
    await wait(30);
    r.authorOut = !findBlock(v.state.doc);
    r.creditOut = !findCredit(v.state.doc).length;
    app.dirty = false;
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  // Authors who contributed equally (selftest-equal.js)
  await equalContributionChecks({ check, app, wait });

  await check("File ▸ Copy Co-author Emails: each author in order, ticked, with their address (none: greyed, and Add in Document Info opens it at their email box; you: unticked; an address twice: once); Copy puts “Name <address>, …” on the clipboard; New Email asks for an email to them with the title as its subject; Document Info's Copy Emails… lists the authors as typed there; no authors: Document Info offered", async () => {
    // (2 Dec 2026: coauthoremails.js; the copy and the email stay in prose while testing: api.py copied_text, mailed_url)
    const top = () => [...document.querySelectorAll("dialog[open]")].at(-1);
    const titled = (re) => () => !!top() && re.test(top().querySelector("h2").textContent);
    const until = async (cond, ms = 4000) => { for (let i = 0; i < ms / 50 && !cond(); i += 1) await wait(50); return !!cond(); };
    const press = (dlg, label) => { const b = dlg && [...dlg.querySelectorAll("button")].find((x) => x.textContent === label); if (b) b.click(); return !!b; };
    const listed = (dlg) => [...dlg.querySelectorAll(".ce-row")].map((r) => `${r.querySelector(".ce-name").textContent}|${r.querySelector("input").checked ? "ticked" : "-"}${r.classList.contains("ce-off") ? "|greyed" : ""}`);
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (text) => schema.text(text);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area – a study")), N.paragraph.create(null, t("The trees grew."))]));
    const letterhead = app.prefs.letterhead;
    app.prefs.letterhead = { name: "Sam Lee", email: "sam@z.org" };
    app.meta = { authors: [{ given: "Jane", family: "Doe", email: "jane@x.edu", affiliation: "1" }, { given: "John", family: "Roe", affiliation: "1" },
      { given: "Ana", family: "López, Jr.", email: "ana@y.org", affiliation: "1" }, { given: "Li", family: "Wei", email: "JANE@x.edu", affiliation: "1" },
      { given: "Sam", family: "Lee", email: "sam@z.org", affiliation: "1" }], affiliations: [{ id: "1", name: "A University" }] };
    const got = {};
    try {
      got.menu = app.menuSpec().find((m) => m.title === "File").items.some((i) => i.title === "Copy Co-author Emails…" && i.action === "coauthorEmails");
      // 1. The list, then Copy
      let opening = app.run("coauthorEmails");
      await until(titled(/Co-author emails/));
      let dlg = top();
      const rows = listed(dlg);
      got.listed = JSON.stringify(rows) === JSON.stringify(["Jane Doe|ticked", "John Roe|-|greyed", "Ana López, Jr.|ticked", "Li Wei|-|greyed", "Sam Lee (you)|-"]) || rows;
      press(dlg, "Copy");
      const said = await opening;
      const copied = (await call("copied_text")) || {};
      got.copied = copied.text === 'Jane Doe <jane@x.edu>, "Ana López, Jr." <ana@y.org>' || copied.text;
      got.said = said === "Copied 2 addresses (paste them into To in your mail app)" || said;
      // 2. New Email, yourself ticked too
      opening = app.run("coauthorEmails");
      await until(titled(/Co-author emails/));
      dlg = top();
      dlg.querySelectorAll(".ce-row input")[4].click();
      press(dlg, "New Email");
      await opening;
      const url = await call("mailed_url");
      got.mailed = url === "mailto:jane@x.edu,ana@y.org,sam@z.org?subject=Leaf%20area%20%E2%80%93%20a%20study" || url;
      // 3. Add in Document Info: Document Info at John's email box; typed there and OK, the list again with him ticked
      opening = app.run("coauthorEmails");
      await until(titled(/Co-author emails/));
      press(top(), "Add in Document Info");
      await until(titled(/Document Information/));
      dlg = top();
      const box = document.activeElement;
      got.atEmail = !!box && box.classList.contains("email") && box.closest(".author-card")?.querySelector(".given").value === "John";
      if (got.atEmail) box.value = "john@y.org";
      press(dlg, "OK");
      await until(titled(/Co-author emails/));
      dlg = top();
      got.again = (app.meta.authors[1].email === "john@y.org" && listed(dlg)[1] === "John Roe|ticked") || listed(dlg);
      press(dlg, "Cancel");
      await opening;
      // 4. Document Info's Copy Emails…: the authors as typed there now (not yet OK'd)
      opening = app.run("docInfo");
      await until(titled(/Document Information/));
      const info = top();
      info.querySelector(".author-card .email").value = "jane.doe@x.edu";
      info.querySelector(".copy-emails").click();
      await until(() => top() !== info && titled(/Co-author emails/)());
      dlg = top();
      got.fromInfo = (dlg !== info && listed(dlg)[3] === "Li Wei|ticked" && dlg.querySelector(".ce-email").textContent === "jane.doe@x.edu") || listed(dlg);
      press(dlg, "Copy");
      await until(() => top() === info && !!info.querySelector(".copy-emails-said").textContent);
      const besides = info.querySelector(".copy-emails-said").textContent, again = (await call("copied_text")) || {};
      got.copiedFromInfo = (besides === "Copied 4 addresses (paste them into To in your mail app)"
        && again.text === 'Jane Doe <jane.doe@x.edu>, John Roe <john@y.org>, "Ana López, Jr." <ana@y.org>, Li Wei <JANE@x.edu>') || `${besides} / ${again.text}`;
      press(info, "Cancel");
      await opening;
      got.infoKept = app.meta.authors[0].email === "jane@x.edu";
      // 5. No authors: said, with Document Info offered
      app.meta = {};
      opening = app.run("coauthorEmails");
      await until(titled(/Co-author emails/));
      dlg = top();
      got.none = /no authors in Document Info/.test(dlg.textContent) && [...dlg.querySelectorAll("button")].some((b) => b.textContent === "Open Document Info");
      press(dlg, "Cancel");
      await opening;
    } finally {
      app.prefs.letterhead = letterhead;
      app.dirty = false;
    }
    return Object.values(got).every((x) => x === true) || JSON.stringify(got);
  });

  await check("Filling the page: a figure that doesn't fit where it's placed prints at the top of the next page and the text carries on, said under the figure; Keep Here prints it where it is", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    const t = (text) => schema.text(text);
    const para = (k) => N.paragraph.create(null, t(`Paragraph ${k}. ${"The trees grew through the season and were measured each week. ".repeat(9)}`));
    // (text alone first, to see where the first page ends; then a deep figure two paragraphs before
    // that: there's room after it for more text, and not for it)
    const paras = Array.from({ length: 12 }, (_, k) => para(k + 1));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Filling pages")), ...paras]));
    await app.render();
    await wait(200);
    const breakAt = ((app.lastRender.starts || []).find((x) => x.page === 2) || {}).id;
    let k = 0; v.state.doc.forEach((n, pos) => { if (n.type === N.paragraph && pos + n.nodeSize <= breakAt) k += 1; });   // (whole paragraphs on page 1)
    const tall = N.figure.create({ id: "fig-fill01", asset: info.asset, width: 170, height: Math.round(170 * info.height / info.width), cropTop: 0, cropBottom: 0, autocrop: false },
      [N.figcaption.create(null, t("A legend that goes with its figure."))]);
    const before = Math.max(1, k - 1);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Filling pages")),
      ...paras.slice(0, before), tall, ...paras.slice(before)]));
    await app.render();
    await wait(300);
    const deep = k >= 2;   // (else the page is too small for this check to mean anything)
    const floats = (app.lastRender.floats || []);
    const moved = floats.length === 1 && floats[0].page === 2 && floats[0].where === "top";
    const where = () => { let at = null; v.state.doc.descendants((n, pos) => { if (n.type === N.figure) at = pos; return at === null; }); return at; };
    const note = () => (v.nodeDOM(where()).querySelector(".figure-meta, .prose-figure-meta, [class*=meta]") || v.nodeDOM(where())).textContent;
    const said = /prints at the top of page 2, so the text fills the page/.test(note());
    // (the first page's text carries on past the figure: the paragraph after it starts on page 1)
    const starts = app.lastRender.starts || [];
    let after = null, seen = false; v.state.doc.forEach((n, pos) => { if (n.type === N.figure) seen = true; else if (seen && after === null) after = pos; });
    const second = starts.find((s) => s.page === 2);
    const filled = !!second && second.id >= after;
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, where())));
    app.run("keepHere");
    await app.render();
    await wait(300);
    const kept = v.state.doc.nodeAt(where()).attrs.pin === true && (app.lastRender.floats || []).length === 0 && /kept here/.test(note());
    const second2 = (app.lastRender.starts || []).find((s) => s.page === 2);
    const left = !!second2 && second2.id <= where();   // (page 2 now starts at the figure: the old behaviour, by choice)
    app.run("keepHere");
    await app.render();
    await wait(200);
    const back = v.state.doc.nodeAt(where()).attrs.pin === false && (app.lastRender.floats || []).length === 1;
    app.dirty = false;
    const r = { deep, moved, said, filled, kept, left, back };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, floats, k, h: tall.attrs.height, note: note().slice(-90), second, after });
  });

  await check("Print Layout: a figure that prints on another page shows beside the sheet of that page, with a band where it prints and the sheet a page long; a slim bar stays where it's typed; clicking the band selects it (open where it's typed); Keep Here and Pages Beside keep it in the text", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    await app.setView({ layout: "print" });
    const info = await call("selftest_figure", app.docId);
    const t = (text) => schema.text(text);
    const para = (k) => N.paragraph.create(null, t(`Paragraph ${k}. ${"The trees grew through the season and were measured each week. ".repeat(9)}`));
    const paras = Array.from({ length: 12 }, (_, k) => para(k + 1));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Moved figures")), ...paras]));
    await app.render();
    await wait(200);
    const breakAt = ((app.lastRender.starts || []).find((x) => x.page === 2) || {}).id;
    let k = 0; v.state.doc.forEach((n, pos) => { if (n.type === N.paragraph && pos + n.nodeSize <= breakAt) k += 1; });
    const tall = N.figure.create({ id: "fig-away01", asset: info.asset, width: 170, height: Math.round(170 * info.height / info.width), cropTop: 0, cropBottom: 0, autocrop: false },
      [N.figcaption.create(null, t("A legend that goes with its figure."))]);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Moved figures")),
      ...paras.slice(0, Math.max(1, k - 1)), tall, ...paras.slice(Math.max(1, k - 1))]));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    await app.render();
    await wait(400);
    const where = () => { let at = null; v.state.doc.descendants((n, pos) => { if (n.type === N.figure) at = pos; return at === null; }); return at; };
    const figDom = () => v.nodeDOM(where());
    const band = () => v.dom.querySelector('.pb-band[data-id="fig-away01"]');
    const z = app.zoomNow();
    const pageH = app.journal().page.height_mm * (96 / 25.4) * z;
    // (the figure out of the flow: its bar where it's typed; its band on page 2's sheet; its picture left of that sheet)
    const away = figDom().classList.contains("fig-away") && figDom().querySelector(".figure-art").offsetHeight === 0
      && /prints at the top of page 2/.test(figDom().querySelector(".figure-away").textContent);
    const b = band();
    const onPage2 = !!b && b.closest(".pb-print")?.dataset.page === "2" && b.classList.contains("pb-band-top");
    const thumb = b && b.querySelector(".pb-thumb"), sheetLeft = v.dom.getBoundingClientRect().left;
    const beside = !!thumb && !!thumb.querySelector("img") && thumb.getBoundingClientRect().right <= sheetLeft + 1 && thumb.getBoundingClientRect().width > 60
      && /top of page 2/.test(thumb.textContent);
    // (each sheet a page long: page 1's from the top to the end of its bottom margin, page 2's from its top margin on;
    // the typing view's text set small for this, so each page's text fits its sheet as printed)
    v.dom.style.setProperty("--normal-size", "7pt");
    app.equalize();
    const pb = v.dom.querySelector('.pb-print[data-page="2"]');
    const next = v.dom.querySelector('.pb-print[data-page="3"]');
    const top = v.dom.getBoundingClientRect().top;
    const sheet1 = pb.querySelector(".pb-bottom").getBoundingClientRect().bottom - top;
    const sheet2 = next ? next.querySelector(".pb-bottom").getBoundingClientRect().bottom - pb.querySelector(".pb-top").getBoundingClientRect().top
      : v.dom.getBoundingClientRect().bottom - pb.querySelector(".pb-top").getBoundingClientRect().top;
    const pageLong = Math.abs(sheet1 - pageH) < 3 && Math.abs(sheet2 - pageH) < 3;
    v.dom.style.removeProperty("--normal-size");
    app.equalize();
    // (a click on the band: the figure selected, open where it's typed, in view)
    b.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, clientX: b.getBoundingClientRect().left + 30, clientY: b.getBoundingClientRect().top + 30 }));
    await wait(100);
    const sel = v.state.selection;
    const sr = app.scroller.getBoundingClientRect(), fr = figDom().getBoundingClientRect();
    const picked = sel instanceof NodeSelection && sel.from === where() && !figDom().classList.contains("fig-away") && figDom().querySelector(".figure-art").offsetHeight > 50
      && fr.top >= sr.top - 1 && fr.top < sr.bottom;
    // (a click in the text under it: out of the flow again, the text clicked staying put on screen)
    const after = where() + v.state.doc.nodeAt(where()).nodeSize + 30;
    const y0 = v.coordsAtPos(after).top;
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, after)));
    const closed = figDom().classList.contains("fig-away");
    const steady = Math.abs(v.coordsAtPos(after).top - y0) < 3;
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    // (a click on the bar where it's typed: open there, the bar's top staying put)
    const bar = figDom().querySelector(".figure-away"), barTop = bar.getBoundingClientRect().top;
    bar.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, clientX: bar.getBoundingClientRect().left + 20, clientY: barTop + 4 }));
    const opened = v.state.selection instanceof NodeSelection && !figDom().classList.contains("fig-away") && Math.abs(figDom().getBoundingClientRect().top - barTop) < 30;
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    // (Pages Beside: in the text, no bands)
    await app.setView({ layout: "beside" });
    await wait(100);
    const inText = !figDom().classList.contains("fig-away") && !band() && !document.body.classList.contains("has-away");
    await app.setView({ layout: "print" });
    await wait(100);
    const back = figDom().classList.contains("fig-away") && !!band();
    // (Keep Here: in the text at once, its band gone)
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, where())));
    app.run("keepHere");
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    const kept = !figDom().classList.contains("fig-away") && !band();
    await app.render();
    await wait(200);
    const keptAfter = !figDom().classList.contains("fig-away") && !band() && (app.lastRender.floats || []).length === 0;
    app.dirty = false;
    const r = { away, onPage2, beside, pageLong, picked, closed, steady, opened, inText, back, kept, keptAfter };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, k, floats: app.lastRender.floats, sheet1, sheet2, pageH });
  });

  // (a paper in two columns or one, with three figures of the self-test's, for the checks of figure positions)
  const placeDoc = async (journal, attrs = {}) => {
    app.prefs.last_journal = journal;
    app.dirty = false;
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    const t = (text) => schema.text(text);
    const para = (k) => N.paragraph.create(null, t(`Paragraph ${k}. ${"The trees grew through the season and were measured each week. ".repeat(9)}`));
    const fig = (id, width, more = {}) => N.figure.create({ id, asset: info.asset, width, height: Math.round(width * info.height / info.width), autocrop: false, ...more },
      [N.figcaption.create(null, t(`The legend of ${id}.`))]);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Figure positions")), N.heading.create({ level: 1 }, t("Introduction")),
      ...Array.from({ length: 5 }, (_, k) => para(k + 1)), N.paragraph.create(null, [t("As "), N.xref.create({ target: "fig-place01" }), t(" shows, the trees grew.")]),
      fig("fig-place01", 80, attrs), ...Array.from({ length: 22 }, (_, k) => para(k + 6)), fig("fig-place02", 170), para(30)]));
    await app.render();
    await wait(200);
  };
  const figAt = (id) => { let at = null; v.state.doc.descendants((n, pos) => { if (n.type === N.figure && n.attrs.id === id) at = pos; return at === null; }); return at; };

  await check("Position on Page: a figure goes to the top or bottom of its page, a page by its number and a column of two, from its right-click menu, the Picture tab and the Format menu; a page it can't have gives the nearest with a note under it; Automatic puts it all back", async () => {
    await placeDoc("biorxiv_house");
    const r = {};
    const pick = () => v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, figAt("fig-place01"))));
    const rec = () => (app.lastRender.placed || []).find((x) => x.id === "fig-place01");
    const meta = () => v.nodeDOM(figAt("fig-place01")).querySelector(".figure-meta");
    const before = app.lastRender.pages.map((x) => x.key || x).join();
    r.none = (app.lastRender.placed || []).length === 0;
    // (right-click ▸ Position on Page: Automatic ticked, and the columns offered)
    pick();
    const f = v.nodeDOM(figAt("fig-place01")).querySelector("img, .figure-art").getBoundingClientRect();
    v.nodeDOM(figAt("fig-place01")).querySelector("img, .figure-art").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: f.left + 20, clientY: f.top + 20 }));
    await wait(200);
    const row = [...document.querySelectorAll(".context-menu *")].find((x) => x.childElementCount <= 3 && /^Position on Page/.test(x.textContent.trim()));
    r.inMenu = !!row;
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    document.querySelectorAll(".context-menu").forEach((x) => x.remove());
    // (the menu commands)
    app.run("figureBottom");
    app.run("figureRight");
    await app.setPosition(figAt("fig-place01"), { page: 2 });
    await app.render();
    await wait(200);
    const a = v.state.doc.nodeAt(figAt("fig-place01")).attrs;
    r.kept = a.place === "bottom" && a.placeCol === "right" && a.placePage === 2 && !a.pin;
    r.put = !!rec() && rec().page === 2 && rec().where === "bottom" && rec().col === "right" && rec().note === null;
    r.said = /position: .*Page 2, bottom right/.test(meta().textContent) && !meta().querySelector(".figure-place-note");
    // (typed on another page: Print Layout's band and bar know where it prints)
    const typed = pageAt(v.state, figAt("fig-place01") - 2);
    const moved = (app.lastRender.floats || []).find((f) => placeNow(app.pageMap, f.id) === figAt("fig-place01"));
    r.moved = typed === 2 || (!!moved && moved.page === 2 && moved.where === "bottom" && moved.wide === false);
    r.menuTicks = app.positionMenu().items.filter((i) => i.check).map((i) => i.title).join() === "Bottom of Page,Right Column,On a Page…";
    // (a page before the text first mentions it, or past the end)
    await app.setPosition(figAt("fig-place01"), { page: 60 });
    await app.render();
    await wait(200);
    r.pastEnd = !!rec() && rec().note?.why === "pages" && rec().asked.page === 60 && /Not on page 60/.test(meta().querySelector(".figure-place-note")?.textContent || "");
    // (a wide one can't be Here in two columns: said, and nothing changed)
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, figAt("fig-place02"))));
    app.run("figureHere");
    r.wide = !v.state.doc.nodeAt(figAt("fig-place02")).attrs.pin;
    // (saved and opened again: figureplace.test.mjs; back to Automatic from under the figure: the same pages as before)
    pick();
    [...meta().querySelectorAll("a, button")].find((x) => x.textContent === "back to automatic").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    [...meta().querySelectorAll("a, button")].find((x) => x.textContent === "back to automatic")?.click();
    await app.render();
    await wait(200);
    r.back = (app.lastRender.placed || []).length === 0 && v.state.doc.nodeAt(figAt("fig-place01")).attrs.place === "" && app.lastRender.pages.map((x) => x.key || x).join() === before;
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, rec: rec(), meta: meta().textContent, a, menu: app.positionMenu().items.filter((i) => i.check).map((i) => i.title) });
  });

  await check("Dragging a figure on the typeset pages: its places show while it's dragged (the ends of each page, each column), one page's grey with why; let go on one, the figure prints there; Escape, or letting go on itself, changes nothing; a click still goes to it in the text; Undo takes a drop back", async () => {
    const view = { layout: app.layoutNow(), pagesHidden: !!app.prefs.view.pagesHidden };
    await placeDoc("biorxiv_house");
    await app.setView({ layout: "beside", pagesHidden: false });
    await app.render();
    await wait(400);
    const r = {}, list = app.preview.list, drag = app.preview.figureDrag, sheet = () => app.lastRender.sheet;
    const attrs = () => v.state.doc.nodeAt(figAt("fig-place01")).attrs;
    const boxOf = () => app.lastRender.figures.find((f) => placeNow(app.pageMap, f.id) === figAt("fig-place01"));
    // (a point on a page, in points from its top left, on screen)
    const at = (page, x, y) => { const b = list.children[page - 1].getBoundingClientRect(), [w, h] = sheet().sizes[page - 1]; return [b.left + (x / w) * b.width, b.top + (y / h) * b.height]; };
    const show = async (page) => { app.preview.el.scrollTop = list.children[page - 1].offsetTop - 10; await wait(60); };
    const send = (type, target, [x, y]) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y, pointerId: 7 }));
    // (pages shown small, so the one it's on and the next are in view)
    const zoom = app.preview.zoom;
    app.preview.setZoom(0.4);
    await wait(200);
    const b = boxOf();
    r.known = !!b && b.bottom > b.top;
    if (!b) return JSON.stringify({ figures: app.lastRender.figures });
    const half = sheet().half, on = () => at(b.page, b.x > half ? half + 60 : 100, (b.top + b.bottom) / 2);
    const start = async () => { await show(b.page); const q = on(); send("pointerdown", list.children[b.page - 1], q); send("pointermove", window, [q[0] + 3, q[1]]); const early = drag.now.active; send("pointermove", window, [q[0] + 14, q[1] + 14]); return early; };
    // (a small move isn't a drag; then the places on every page it can go on, four on each)
    r.threshold = (await start()) === false && drag.now.active === true;
    const spotsOf = (page) => list.children[page - 1].querySelectorAll(".figure-spot").length;
    const first = drag.now.pages.from;
    r.places = spotsOf(first) === 4 && !!document.querySelector(".figure-ghost");
    r.greyed = first === 1 || (spotsOf(first - 1) === 0 && list.children[first - 2].classList.contains("no-figure"));
    r.home = document.querySelector(".figure-drag-tip").textContent === "Where it is now";
    // (Escape: all of it gone, nothing changed)
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    r.escape = !drag.now && !document.querySelector(".figure-spot, .figure-ghost, .figure-drag-tip, .no-figure") && !document.body.classList.contains("figure-dragging") && attrs().place === "" && !attrs().pin;
    // (let go on itself: nothing)
    await start();
    send("pointerup", window, on());
    r.itself = !drag.now && attrs().place === "";
    // (dropped at the bottom right of a page: the next one, or its own)
    const page = Math.min(b.page + 1, drag.sheet.sizes.length), to = () => at(page, half + 80, sheet().sizes[page - 1][1] - 20);   // (in its bottom margin, never between two paragraphs)
    await start();
    send("pointermove", window, to());
    r.named = document.querySelector(".figure-drag-tip").textContent === `Page ${page}, bottom right` && list.children[page - 1].querySelectorAll(".figure-spot.on").length === 1;
    send("pointerup", window, to());
    r.set = attrs().place === "bottom" && attrs().placeCol === "right" && attrs().placePage === page;
    await app.render();
    await wait(200);
    const now = boxOf();
    r.printed = now.page === page && now.x > half && now.bottom > sheet().sizes[page - 1][1] * 0.8 && app.lastRender.placed[0]?.note === null;
    app.run("undo");
    r.undone = attrs().place === "" && attrs().placePage === null;
    await app.render();
    await wait(500);
    // (a click, with no move: the figure selected in the text)
    v.dispatch(v.state.tr.setSelection(TextSelection.atStart(v.state.doc)));
    await show(b.page);
    const q = on(), box = list.children[b.page - 1];
    send("pointerdown", box, q);
    send("pointerup", window, q);
    box.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: q[0], clientY: q[1] }));
    for (let i = 0; i < 30 && !(v.state.selection instanceof NodeSelection); i++) await wait(100);
    r.click = v.state.selection instanceof NodeSelection && v.state.selection.from === figAt("fig-place01");
    app.preview.setZoom(zoom);
    await app.setView(view);   // (left in Pages Beside, the checks after it had its narrow margin: a version's name shortened there)
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, b, now, page, first, a: attrs(), placed: app.lastRender.placed });
  });

  await check("Typeset Pages: a click on a page goes to what's under the pointer in the text (a figure moved to that page, the line clicked, the page's top from its margin), near the top of the window, below the Find bar, at any zoom, and just after typing", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    const t = (text) => schema.text(text);
    // (sentences of their own, so a line's words are in one place in the text)
    const names = "alder birch cedar dogwood elm fir ginkgo hazel ironwood juniper kauri larch maple nutmeg oak pine quince rowan spruce tamarack".split(" ");
    const para = (k) => N.paragraph.create(null, t(`Paragraph ${k}. ${Array.from({ length: 9 }, (_, i) =>
      `The ${names[(k * 7 + i) % names.length]} and ${names[(k * 3 + i * 5 + 1) % names.length]} trees grew through the season and were measured each week. `).join("")}`));
    const paras = Array.from({ length: 16 }, (_, k) => para(k + 1));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Page jumps")), ...paras]));
    await app.render();
    const breakAt = ((app.lastRender.starts || []).find((x) => x.page === 2) || {}).id;
    let k = 0; v.state.doc.forEach((n, pos) => { if (n.type === N.paragraph && pos + n.nodeSize <= breakAt) k += 1; });
    const tall = N.figure.create({ id: "fig-jump01", asset: info.asset, width: 170, height: Math.round(170 * info.height / info.width), cropTop: 0, cropBottom: 0, autocrop: false },
      [N.figcaption.create(null, t("A legend that goes with its figure."))]);
    const before = Math.max(1, k - 1);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Page jumps")), ...paras.slice(0, before), tall, ...paras.slice(before)]));
    await app.render();
    await wait(200);
    const r = {};
    const moved = (app.lastRender.floats || [])[0];
    r.moved = !!moved;
    if (!moved) return JSON.stringify({ floats: app.lastRender.floats, k });
    const page = moved.page;
    const view = { ...app.prefs.view };
    await app.setView({ pages: true, comments: true });
    await wait(300);
    const figPos = () => { let at = null; v.state.doc.descendants((n, pos) => { if (n.type === N.figure) at = pos; return at === null; }); return at; };
    const sc = app.scroller;
    // (near the top of the window: within 20–90 px of its top, or of the Find bar's bottom; or the
    // window scrolled as far as it goes)
    const nearTop = (top, below = null) => {
      const b = sc.getBoundingClientRect(), clear = below ? Math.max(b.top, below) : b.top;
      return (top >= clear + 10 && top <= clear + 90) || (sc.scrollTop >= sc.scrollHeight - sc.clientHeight - 2 && top >= clear);
    };
    const lit = () => !!v.dom.querySelector(".jump-flash");
    const words = (s) => (s.match(/[A-Za-z][A-Za-z'’-]{2,}/g) || []).map((w) => w.toLowerCase());
    // The words at the cursor are the line's (its first word may be the end of one hyphenated across)
    const atLine = (line) => {
      const here = words(v.state.doc.textBetween(v.state.selection.from, Math.min(v.state.selection.from + 120, v.state.doc.content.size), " ", " "));
      const printed = words(line.text);
      return here.slice(0, 3).join(" ") === printed.slice(0, 3).join(" ") || here.slice(1, 3).join(" ") === printed.slice(0, 2).join(" ");
    };
    let shown = await call("selftest_page_lines", app.docId, app.pageMap.rev, page - 1);
    const box = shown.boxes[0];
    const body = shown.lines.filter((l) => l.text.length > 40 && l.fy < 0.9 && (!box || l.fy > box.fy));
    const line = body[Math.floor(body.length * 0.6)];
    r.lines = !!box && !!line;
    if (!r.lines) return JSON.stringify({ shown, page });
    // 1. The figure, clicked on its page's picture in the pane: selected, near the top, lit up
    sc.scrollTop = 0;
    const el = document.querySelector(`#preview .preview-page[data-index="${page - 1}"]`);
    const rect = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, clientX: rect.left + box.fx * rect.width, clientY: rect.top + box.fy * rect.height }));
    for (let i = 0; i < 40 && !(v.state.selection.node && v.state.selection.node.type === N.figure); i++) await wait(50);
    r.figure = !!v.state.selection.node && v.state.selection.from === figPos() && nearTop(v.nodeDOM(figPos()).getBoundingClientRect().top) && lit();
    // (the pane and the status bar say that page, as the text is scrolled to it)
    await wait(400);
    r.pane = document.querySelector("#preview .preview-page.current")?.dataset.index === String(page - 1) && document.getElementById("status").textContent.includes(`Page ${page} of`);
    // 2. A line of text on that page (the paragraph begun on the page before, carried on under the figure)
    sc.scrollTop = 0;
    await app.pageClick(page, line.fx, line.fy);
    r.line = atLine(line) && nearTop(v.coordsAtPos(v.state.selection.from).top) && lit();
    await app.pageClick(page, body[0].fx, body[0].fy);   // (the first line under the figure: carried on from the page before)
    r.carried = atLine(body[0]);
    // 3. The margin: the page's top, the figure printed first on it
    await app.pageClick(page, 0.02, 0.5);
    r.margin = !!v.state.selection.node && v.state.selection.from === figPos();
    // 4. Below the Find bar when it's open, and at 200% and 50%
    app.openFind();
    await app.pageClick(page, line.fx, line.fy);
    r.find = atLine(line) && nearTop(v.coordsAtPos(v.state.selection.from).top, document.getElementById("find-bar").getBoundingClientRect().bottom);
    app.closeFind();
    for (const z of [2, 0.5]) {
      app.zoomTo(z);
      await wait(150);
      sc.scrollTop = 0;
      await app.pageClick(page, line.fx, line.fy);
      r[`zoom${z * 100}`] = atLine(line) && nearTop(v.coordsAtPos(v.state.selection.from).top);
    }
    app.zoomTo(1);
    // 5. Just after typing, before the pages are typeset again: the same words (the pages shown are a
    // moment behind; their places are carried through the typing)
    v.dispatch(v.state.tr.insert(v.state.doc.firstChild.nodeSize, N.paragraph.create(null, t("A new first paragraph, typed just now."))));
    await app.pageClick(page, line.fx, line.fy);
    r.typing = atLine(line);
    await app.render();
    await wait(200);
    await app.setView({ pages: !!view.pages, comments: !!view.comments });
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, page, clicked: line.text.slice(0, 50), at: v.state.doc.textBetween(v.state.selection.from, Math.min(v.state.selection.from + 50, v.state.doc.content.size)) });
  });

  await check("A figure moves up and down the page with its legend (Picture ▸ Move Up / Move Down, ⌥↑ / ⌥↓), renumbering as it goes; one undo puts it back", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    const t = (text) => schema.text(text);
    const fig = (id) => N.figure.create({ id, asset: info.asset, width: info.width, height: info.height, autocrop: true }, [N.figcaption.create(null, t(`Legend of ${id}.`))]);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Moving figures")),
      N.paragraph.create(null, t("First paragraph.")), fig("fig-up01"), N.paragraph.create(null, t("Second paragraph.")), fig("fig-up02"),
      N.paragraph.create(null, t("Third paragraph."))]));
    const order = () => { const out = []; v.state.doc.forEach((n) => out.push(n.type === N.figure ? n.attrs.id : n.textContent.split(" ")[0])); return out.join(" "); };
    const where = (id) => { let at = null; v.state.doc.descendants((n, pos) => { if (n.type === N.figure && n.attrs.id === id) at = pos; return at === null; }); return at; };
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, where("fig-up01"))));
    app.run("moveItemDown");
    const down = order() === "Moving First Second fig-up01 fig-up02 Third";
    app.run("moveItemDown");   // (past the other figure: they change places and numbers)
    await wait(150);
    const swapped = order() === "Moving First Second fig-up02 fig-up01 Third" && v.state.selection.node && v.state.selection.node.attrs.id === "fig-up01";
    const legend = v.state.doc.nodeAt(where("fig-up01")).textContent === "Legend of fig-up01.";
    const nums = computeNumbers(v.state.doc);
    const renumbered = nums.fig.get("fig-up01") === 2 && nums.fig.get("fig-up02") === 1;
    // ⌥↑ while it's selected
    v.focus();
    const key = (k) => v.dom.dispatchEvent(new KeyboardEvent("keydown", { key: k, code: k, altKey: true, bubbles: true, cancelable: true }));
    key("ArrowUp"); key("ArrowUp");
    const up = order() === "Moving First fig-up01 Second fig-up02 Third";
    await wait(700);   // (a pause, as between a person's steps: the next move is an undo step of its own)
    key("ArrowUp"); key("ArrowUp"); key("ArrowUp");
    const top = order() === "Moving fig-up01 First Second fig-up02 Third";   // (it stops under the title)
    undo(v.state, v.dispatch);
    const undone = order() === "Moving First fig-up01 Second fig-up02 Third";
    app.dirty = false;
    const r = { down, swapped, legend, renumbered, up, top, undone };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, order: order() });
  });

  await check("My Journals: a journal of your own, built from the form, is listed, lays out the pages, has a LaTeX wrapper, and goes when deleted", async () => {
    const fill = (dlg, name, value) => { const el = dlg.querySelector(`[name=${name}]`); el.value = value; el.dispatchEvent(new Event("input", { bubbles: true })); };
    const opening = app.myJournals();
    let dlg = await settleDialog(opening);
    const listed = !!dlg && /My journals/.test(dlg.querySelector("h2").textContent);
    [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Add a Journal…").click();
    await wait(200);
    dlg = await settleDialog();
    dlg.querySelector("[data-v=form]").click();   // (Add a Journal ▸ Fill In the Form…)
    await wait(200);
    dlg = await settleDialog();
    dlg.querySelector(".dialog-buttons button.primary").click();   // (nothing filled in)
    await wait(400);
    const said = !dlg.querySelector(".dialog-error").hidden && /name/i.test(dlg.querySelector(".dialog-error").textContent);
    fill(dlg, "name", "Selftest Journal");
    fill(dlg, "paper", "letter"); fill(dlg, "margin_mm", "20"); fill(dlg, "font", "Arial"); fill(dlg, "size_pt", "11");
    fill(dlg, "label", "Fig."); fill(dlg, "depth_mm", "230"); fill(dlg, "csl", "nature");
    fill(dlg, "sections", "Introduction\nResults\nDiscussion\nReferences"); fill(dlg, "limit-abstract_words", "250");
    const rows = dlg.querySelectorAll(".my-journal-width");
    rows[0].querySelectorAll("input")[1].value = "84"; rows[1].querySelectorAll("input")[1].value = "174";
    dlg.querySelector(".dialog-buttons button.primary").click();
    for (let i = 0; i < 100 && !Object.values(app.info.journals).some((j) => j.name === "Selftest Journal"); i += 1) await wait(100);
    await wait(300);
    dlg = await settleDialog();   // (the list again)
    const back = !!dlg && /Selftest Journal/.test(dlg.textContent);
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    const key = await opening;
    const j = app.info.journals[key] || {};
    const kept = j.user === true && j.paper === "letter" && j.label === "Fig." && j.latex === true && j.styles.normal.font === "Arial"
      && j.figure_widths_mm["double column"] === 174 && j.word_limits.limits.abstract_words === 250 && j.structure.body.length === 3;
    app.setJournal(key);
    await wait(300);
    const used = app.journal().name === "Selftest Journal" && app.settings.journal === key;
    app.setJournal("nature");
    const after = await call("my_journal_delete", j.user_id);
    const gone = !after.journals[key] && !after.mine.length;
    for (const k of Object.keys(app.info.journals)) delete app.info.journals[k];
    Object.assign(app.info.journals, after.journals);
    const r = { listed, said, back, kept, used, gone };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, key, j: { paper: j.paper, label: j.label, latex: j.latex, user: j.user } });
  });

  // Making a journal easily (journalcreate.js): from its reference style, from its author guidelines
  const myJournalsDialog = async () => { const opening = app.myJournals(); const dlg = await settleDialog(opening); return { opening, dlg }; };
  const press = async (dlg, label) => { [...dlg.querySelectorAll("button")].find((b) => b.textContent.trim() === label).click(); await wait(250); return settleDialog(); };
  const typeIn = (el, value) => { el.value = value; el.dispatchEvent(new Event("input", { bubbles: true })); };

  await check("Add a Journal ▸ Start from a Journal's Reference Style finds Genome Biology by its ISSN, fills in the form, and the saved journal keeps its ISSN and numbered citations", async () => {
    let { opening, dlg } = await myJournalsDialog();
    dlg = await press(dlg, "Add a Journal…");
    const offered = ["style", "guidelines", "form"].every((v) => dlg.querySelector(`[data-v=${v}]`));
    dlg.querySelector("[data-v=style]").click();
    await wait(250);
    dlg = await settleDialog();
    typeIn(dlg.querySelector("[name=q]"), "1474760X");
    let row = null;
    for (let i = 0; i < 40 && !(row = dlg.querySelector(".journal-style-row")); i += 1) await wait(50);
    const found = !!row && /Genome Biology/.test(row.textContent) && /numbered/.test(row.textContent);
    row.click();
    await wait(300);
    dlg = await settleDialog();   // (read its guidelines too?)
    const asked = /Read the Author Guidelines/.test(dlg.textContent);
    dlg = await press(dlg, "Fill In the Rest Myself");
    const f = (n) => dlg.querySelector(`[name=${n}]`);
    const filled = f("name").value === "Genome Biology" && f("csl").value === "genome-biology" && /ISSN 1474-760X/.test(dlg.textContent);
    typeIn(f("name"), "Selftest Genome Biology");
    typeIn(f("depth_mm"), "225");
    const rows = dlg.querySelectorAll(".my-journal-width");
    rows[0].querySelectorAll("input")[1].value = "85"; rows[1].querySelectorAll("input")[1].value = "170";
    dlg.querySelector(".dialog-buttons button.primary").click();
    for (let i = 0; i < 100 && !Object.values(app.info.journals).some((j) => j.name === "Selftest Genome Biology"); i += 1) await wait(100);
    await wait(300);
    dlg = await settleDialog();
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    const key = await opening;
    const mine = (await call("my_journals")).mine.find((m) => m.name === "Selftest Genome Biology");
    const kept = !!mine && mine.journal.issn.online === "1474-760X" && mine.journal.references.citations === "numeric" && mine.journal.verified.status === "unverified";
    const after = await call("my_journal_delete", mine ? mine.id : "selftest_genome_biology");
    for (const k of Object.keys(app.info.journals)) delete app.info.journals[k];
    Object.assign(app.info.journals, after.journals);
    const r = { offered, found, asked, filled, kept, key: !!key };
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("Add a Journal ▸ Set Up from Author Guidelines reads a saved page, shows each value with its sentence, and fills the form with the ones kept (a review's limit left out)", async () => {
    const page = await call("selftest_guidelines_page", "<h1>Instructions for authors</h1><h2>Research articles</h2><p>Research articles should not exceed 6,000 words. "
      + "The abstract should be no more than 200 words. Titles should be no more than 120 characters (including spaces).</p><h2>Reviews</h2>"
      + "<p>Reviews can be up to 9,000 words, with up to 150 references.</p><h2>Figures</h2><p>Figures should be 85 mm (single column) or 175 mm "
      + "(double column) wide, and no more than 235 mm high. Photographs should be at least 300 dpi.</p>");
    let { opening, dlg } = await myJournalsDialog();
    dlg = await press(dlg, "Add a Journal…");
    dlg.querySelector("[data-v=guidelines]").click();
    await wait(250);
    dlg = await settleDialog();
    const local = /nothing is sent/.test(dlg.textContent);
    typeIn(dlg.querySelector("[name=url]"), page);
    dlg.querySelector(".dialog-buttons button.primary").click();
    for (let i = 0; i < 60 && !document.querySelector("dialog[open] .guideline-item"); i += 1) await wait(100);
    dlg = await settleDialog();
    const items = [...dlg.querySelectorAll(".guideline-item")];
    const item = (label) => items.find((el) => el.textContent.includes(label));
    const abs = item("Abstract");
    const quoted = !!abs && abs.querySelector(".guideline-quote").textContent.includes("The abstract should be no more than 200 words.");
    const main = item("Main text");
    const research = !!main && main.querySelector(".guideline-value").value === "6000" && !items.some((el) => el.textContent.includes("Most references"));
    const title = item("Title");
    if (title) title.querySelector("input[type=checkbox]").checked = false;   // (skipped)
    if (abs) abs.querySelector(".guideline-value").value = "250";   // (changed)
    dlg.querySelector(".dialog-buttons button.primary").click();
    await wait(400);
    dlg = await settleDialog();   // (the form)
    const f = (n) => dlg.querySelector(`[name=${n}]`);
    const widths = [...dlg.querySelectorAll(".my-journal-width")].map((r) => r.querySelectorAll("input")[1].value);
    const filled = f("depth_mm").value === "235" && widths.join(",") === "85,175" && f("limit-abstract_words").value === "250"
      && f("limit-main_text_words").value === "6000" && f("limit-title_chars").value === "";
    dlg = await press(dlg, "Cancel");
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    await opening;
    const r = { local, quoted, research, filled };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, widths, n: items.length });
  });

  await check("My Journals ▸ Measure Word Layout says in words what it needs when a journal has no publisher's LaTeX class", async () => {
    const can = await call("my_journal_measure_check", "no_such_journal_here");
    return (can.ok === false && /no such journal/i.test(can.why)) || JSON.stringify(can);
  });

  await check("Journal files: one written by hand, with legends, figure references, house style and a cover letter of its own, imports into My Journals and prose writes in its way", async () => {
    const file = { format: 1, id: "selftest_handmade", name: "Selftest Handmade", publisher: "Selftest Press",
      figures: { depth_mm: 230, types: [{ name: "Single column", width_mm: 84 }] }, captions: { label: "Fig.", bar: false },
      legends: { sep: "", title: { bold: true, line: false }, panels: { open: "(", close: ")", bold: "letter" }, scale: 0.8 },
      figure_refs: { main: ["Fig.", "Figs."], panels: { case: "lower", style: null } },
      house_style: { p: { italic: true, space: true, zero: true, letter: "P" } },
      cover_letter: { type: "Original Article", reviewers: "form", points: ["why it suits the journal"] }, references: { csl: "nature" } };
    const got = await call("selftest_import_journal", JSON.stringify(file, null, 1));
    const key = got.key;
    for (const k of Object.keys(app.info.journals)) delete app.info.journals[k];
    Object.assign(app.info.journals, got.journals);
    const j = app.info.journals[key] || {};
    const kept = j.user === true && j.legends && j.legends.sep === "" && j.legends.scale === 0.8 && j.figure_refs.main[1] === "Figs."
      && j.house_style && j.house_style.p.letter === "P" && j.cover_letter.type === "Original Article" && j.figure_widths_mm["single column"] === 84;
    app.setJournal(key);
    await wait(300);
    const used = app.journal().name === "Selftest Handmade" && app.journal().legends.sep === "";
    app.setJournal("nature");
    const after = await call("my_journal_delete", "selftest_handmade");
    for (const k of Object.keys(app.info.journals)) delete app.info.journals[k];
    Object.assign(app.info.journals, after.journals);
    const r = { kept, used, gone: !after.journals[key] };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, key, legends: j.legends });
  });

  await check("Find a Journal finds Tree Genetics & Genomes by its ISSN in the library, with its Community badge, and PNAS by its full name", async () => {
    await call("selftest_journal_library", true);
    const opening = findJournal(app, "1614-2942");
    let dlg = await settleDialog();
    for (let i = 0; i < 50 && !dlg.querySelector(".journal-find-row"); i += 1) await wait(100);
    const row = dlg.querySelector(".journal-find-row");
    const found = !!row && /Tree Genetics & Genomes/.test(row.textContent) && /from the library/.test(row.textContent)
      && row.querySelector(".journal-badge-community")?.textContent === "Community";
    const input = dlg.querySelector("input[type=search]");
    input.value = "Proceedings of the National Academy of Sciences";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    for (let i = 0; i < 50 && !/PNAS/.test(dlg.querySelector(".journal-find-row")?.textContent || ""); i += 1) await wait(100);
    const first = dlg.querySelector(".journal-find-row");
    const pnas = !!first && /PNAS/.test(first.textContent) && /on this computer/.test(first.textContent) && !!first.querySelector(".journal-badge-verified");
    [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Cancel").click();
    const none = (await opening) === null;
    const r = { found, pnas, none };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, rows: [...dlg.querySelectorAll(".journal-find-row")].map((x) => x.textContent.trim().slice(0, 80)) });
  });

  await check("With only the starter set on this computer: Genetics is marked not downloaded in the lists, fetched when it's chosen, and one that can't be had leaves the document in its journal", async () => {
    app.dirty = false;
    await app.newDocument(true);
    app.setJournal("nature");
    const took = (got) => { tookJournals(app, got.journals); app.info.journalsAway = got.away; app.refreshUI(); };
    took(await call("selftest_small_core", true));
    try {
      const marked = app.journalOptions({ away: true }).some((o) => o.value === "genetics" && /not downloaded/.test(o.label)) && !app.info.journals.genetics && !!app.info.journals.cell;
      const picker = app.chooseJournal("nature", "Journal", "Use This Journal");
      let dlg = await settleDialog();
      const row = dlg.querySelector('.journal-row input[value="genetics"]').closest(".journal-row");
      const listed = /not downloaded/.test(row.textContent) && /journals are on this computer/.test(dlg.querySelector(".journal-here").textContent)
        && [...dlg.querySelectorAll(".dialog-buttons button")].some((b) => b.textContent === "Download All");
      row.querySelector("input").checked = true;
      dlg.querySelector(".dialog-buttons button.primary").click();
      const key = await picker;
      const fetched = key === "genetics" && !!app.info.journals.genetics && !awayJournals(app).some((j) => j.key === "genetics");
      app.setJournal(key);
      await wait(300);
      const used = app.settings.journal === "genetics" && app.journal().name === "Genetics";
      app.setJournal("nature");
      // G3 isn't in this library, and a scratch prose never reads the public one: said, the document as it was
      const trying = app.changeJournal("g3");
      for (let i = 0; i < 100 && !/needs a connection/.test(document.querySelector("dialog.prose-dialog h2")?.textContent || ""); i += 1) await wait(100);
      dlg = document.querySelector("dialog.prose-dialog");
      const said = !!dlg && /G3 needs a connection the first time/.test(dlg.textContent) && /Your document is as it was/.test(dlg.textContent);
      if (dlg) dlg.querySelector(".dialog-buttons button").click();
      await trying;
      const r = { marked, listed, fetched, used, said, kept: app.settings.journal === "nature" };
      return Object.values(r).every(Boolean) || JSON.stringify({ ...r, key, text: dlg && dlg.textContent.slice(0, 200) });
    } finally {
      app.setJournal("nature");
      app.dirty = false;
      took(await call("selftest_small_core", false));
    }
  });

  await check("With only the starter set on this computer: Compare Journals and Versions list the others too, a stopped download changes nothing, and Download All Journals says what couldn't be had", async () => {
    app.dirty = false;
    await app.newDocument(true);
    app.setJournal("nature");
    const took = (got) => { tookJournals(app, got.journals); app.info.journalsAway = got.away; app.refreshUI(); };
    const button = (d, label) => [...d.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === label);
    const titled = async (re) => {
      for (let i = 0; i < 100; i += 1) {
        const d = [...document.querySelectorAll("dialog.prose-dialog")].find((x) => re.test(x.querySelector("h2")?.textContent || ""));
        if (d) return d;
        await wait(100);
      }
      return null;
    };
    took(await call("selftest_small_core", true));
    try {
      const comparing = app.run("compareJournals");
      let dlg = await titled(/^Compare journals/);
      const compare = !!dlg && /Genetics\s+not downloaded/.test(dlg.textContent);
      if (dlg) button(dlg, "Cancel").click();
      await comparing;
      const versions = app.run("version:manage");
      dlg = await titled(/^Versions/);
      const inVersions = !!dlg && [...dlg.querySelectorAll("select option")].some((o) => o.value === "genetics" && /not downloaded/.test(o.textContent));
      if (dlg) button(dlg, "Cancel").click();
      await versions;
      // (Cancel pressed the moment the download's dialog is up: this library is a folder, had at once)
      let pressed = false;
      const watch = new MutationObserver(() => {
        const d = [...document.querySelectorAll("dialog.prose-dialog")].find((x) => /^Getting Genetics/.test(x.querySelector("h2")?.textContent || ""));
        if (d && !pressed) { pressed = true; button(d, "Cancel").click(); }
      });
      watch.observe(document.body, { childList: true });
      await app.changeJournal("genetics");
      watch.disconnect();
      const stopped = pressed && app.settings.journal === "nature";
      const all = app.run("downloadJournals");
      dlg = await titled(/can't be reached/);
      const said = !!dlg && /Try again when you're online/.test(dlg.textContent);
      if (dlg) button(dlg, "OK").click();
      await all;
      const r = { compare, inVersions, stopped, said, kept: app.settings.journal === "nature" && !app.settings.versions };
      return Object.values(r).every(Boolean) || JSON.stringify(r);
    } finally {
      app.setJournal("nature");
      app.dirty = false;
      took(await call("selftest_small_core", false));
    }
  });

  await check("A journal from the library is fetched the first time it's chosen, listed From the library with its badge, and lays out the pages; one that can't be had is said in a bar", async () => {
    await call("selftest_journal_library", true);   // (the library stood in for, as Find a Journal's check leaves it: run alone too)
    app.dirty = false;
    await app.newDocument(true);
    const opening = findJournal(app, "Tree Genet Genomes");
    const dlg = await settleDialog();
    for (let i = 0; i < 50 && !dlg.querySelector(".journal-find-row"); i += 1) await wait(100);
    dlg.querySelector(".dialog-buttons button.primary").click();
    const key = await opening;
    const j = app.info.journals[key] || {};
    const listed = key === "tree_genetics_genomes" && j.library === true && j.verified === "community" && j.publisher === "From the library";
    app.setJournal(key);
    await wait(300);
    const used = app.journal().label === "Fig." && app.settings.journalVersion === "1.0.0" && app.journal().figure_widths_mm["double column"] === 174;
    const picker = app.chooseJournalOnce(key, "Journal", "Use This Journal");
    const pdlg = await settleDialog(picker);
    const badge = !!pdlg.querySelector(`.journal-row input[value="${key}"]`)?.closest(".journal-row").querySelector(".journal-badge-community");
    [...pdlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Cancel").click();
    await picker;
    // A document set for a journal the library doesn't have: General's pages, the id kept, a bar
    app.settings.journalWanted = "selftest_nowhere";
    app.settings.journalName = "Selftest Nowhere";
    await documentJournal(app, "selftest_nowhere", "1.0.0");
    const bar = document.querySelector(".journal-bar");
    const said = !!bar && /Selftest Nowhere, which isn't on this computer yet/.test(bar.textContent) && app.settings.journalWanted === "selftest_nowhere";
    if (bar) bar.remove();
    app.setJournal("nature");
    app.dirty = false;
    const back = await call("selftest_journal_library", false);
    for (const k of Object.keys(app.info.journals)) delete app.info.journals[k];
    Object.assign(app.info.journals, back.journals);
    const r = { listed, used, badge, said, gone: !app.info.journals.tree_genetics_genomes };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, key, j: { library: j.library, verified: j.verified, publisher: j.publisher, label: j.label } });
  });

  await check("Windows and Linux: a picture the paste hands the page (a screenshot, a figure file copied in Explorer) placed as a figure; a Word file said", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const canvas = document.createElement("canvas");
    canvas.width = 300; canvas.height = 150;
    const g = canvas.getContext("2d");
    g.fillStyle = "#2b5fc7"; g.fillRect(20, 20, 260, 110);
    const blob = await new Promise((r) => canvas.toBlob(r, "image/png"));
    const shot = new File([blob], "image.png", { type: "image/png" }), fig = new File([blob], "figure 2.png", { type: "image/png" });
    const got = await app.pasteFiles([shot, fig]);
    for (const info of got.pictures) cmd.insertFigure(info)(v.state, v.dispatch);
    let figs = 0;
    v.state.doc.descendants((n) => { if (n.type === N.figure && n.attrs.asset) figs++; return true; });
    const word = await app.pasteFiles([new File(["PK"], "notes.docx", { type: "" })]);
    app.dirty = false;
    const r = { two: got.pictures.length === 2 && !got.error, placed: figs === 2, said: /not “notes.docx”/.test(word.error || "") };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, error: got.error });
  });

  await check("Navigation: drag a heading to move its section; right-click to promote, demote, move or delete", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const h = (level, text) => N.heading.create({ level }, schema.text(text));
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const body = [h(1, "Intro"), p("a"), h(2, "Sub"), p("b"), h(1, "Methods"), p("c"), h(1, "Results"), p("d")];
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, body));
    await wait(150);
    const nav = document.getElementById("nav");
    const item = (text) => [...nav.querySelectorAll(".nav-item")].find((x) => x.textContent === text);
    const outline = () => { const out = []; v.state.doc.forEach((n) => { if (n.type === N.heading) out.push(`${n.attrs.level}:${n.textContent}`); }); return out.join(" "); };
    const fire = (el, type, y) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: 40, clientY: y, dataTransfer: new DataTransfer() }));
    // 1. Methods dragged above Intro
    const methods = item("Methods"), intro = item("Intro");
    const draggable = methods.getAttribute("draggable") === "true" && !item("Methods").classList.contains("nav-title");
    const ir = intro.getBoundingClientRect();
    fire(methods, "dragstart", methods.getBoundingClientRect().top + 4);
    const moving = item("Methods").classList.contains("nav-moving") && !item("Intro").classList.contains("nav-moving");
    fire(intro, "dragover", ir.top + 3);
    const line = intro.classList.contains("nav-drop");
    fire(intro, "drop", ir.top + 3);
    fire(methods, "dragend", 0);
    const moved = outline() === "1:Methods 1:Intro 2:Sub 1:Results";
    // 2. Its own subheading can't take it: no line there
    await wait(120);
    fire(item("Intro"), "dragstart", item("Intro").getBoundingClientRect().top + 4);
    const sr = item("Sub").getBoundingClientRect();
    fire(item("Sub"), "dragover", sr.top + 3);
    const refused = !nav.querySelector(".nav-drop");
    fire(item("Intro"), "dragend", 0);
    // 3. Right-click Intro: Promote can't (Heading 1), Demote takes Sub along
    const r2 = item("Intro").getBoundingClientRect();
    item("Intro").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r2.left + 10, clientY: r2.top + 5 }));
    await wait(30);
    const btn = (l) => [...document.querySelectorAll(".context-menu .cm-item")].find((b) => b.firstElementChild.textContent === l);
    const menu = !!btn("Demote") && btn("Promote").disabled && !btn("Move Up").disabled && !btn("Move Down").disabled;
    btn("Demote")?.click();
    const demoted = outline() === "1:Methods 2:Intro 3:Sub 1:Results";
    app.run("undo");
    const undone = outline() === "1:Methods 1:Intro 2:Sub 1:Results";
    app.dirty = false;
    const got = { draggable, moving, line, moved, refused, menu, demoted, undone };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, outline: outline() });
  });

  await check("Numbered headings: 1, 1.1 shown before headings and in Navigation; back matter not; right-click leaves one out", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const h = (level, text) => N.heading.create({ level }, schema.text(text));
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size,
      [h(1, "Intro"), p("a"), h(2, "Sub"), p("b"), h(1, "Methods"), p("c"), h(1, "References"), p("d")]));
    await wait(120);
    const nums = () => [...v.dom.querySelectorAll("h2, h3, h4")].map((e) => `${e.dataset.num || "-"} ${e.textContent}`).join(" | ");
    const offAtFirst = nums() === "- Intro | - Sub | - Methods | - References" && !app.numberedHeadings();
    app.run("toggleNumbering");
    await wait(120);
    const shown = nums() === "1 Intro | 1.1 Sub | 2 Methods | - References";
    const navText = [...document.querySelectorAll("#nav .nav-item")].map((x) => x.textContent);
    const nav = navText.includes("1  Intro") && navText.includes("1.1  Sub") && navText.includes("References");
    const own = app.settings.numberedHeadings === true && app.renderSettings(v.state.doc).numberedHeadings === true;
    // Right-click Methods: leave it out; References: back matter
    const methodsEl = [...v.dom.querySelectorAll("h2")].find((e) => e.textContent === "Methods");
    const r = methodsEl.getBoundingClientRect();
    methodsEl.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + r.height / 2 }));
    await wait(40);
    const btn = (l) => [...document.querySelectorAll(".context-menu .cm-item")].find((b) => b.firstElementChild.textContent === l);
    btn("Leave This Heading Unnumbered")?.click();
    await wait(60);
    const leftOut = nums() === "1 Intro | 1.1 Sub | - Methods | - References";
    const refsEl = [...v.dom.querySelectorAll("h2")].find((e) => e.textContent === "References");
    const rr = refsEl.getBoundingClientRect();
    refsEl.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: rr.left + 20, clientY: rr.top + rr.height / 2 }));
    await wait(40);
    const back = !!btn("Back Matter Isn't Numbered") && btn("Back Matter Isn't Numbered").disabled;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    // The pandoc document carries the left-out heading; turned off again, it follows the journal
    const pd = docToPandoc(v.state.doc, app.meta);
    const marked = pd.blocks.some((b) => b.t === "Header" && b.c[1][1].includes("unnumbered") && JSON.stringify(b.c[2]).includes("Methods"));
    app.run("toggleNumbering");
    await wait(60);
    const followsJournal = app.settings.numberedHeadings === null && nums().startsWith("- Intro");
    app.dirty = false;
    const got = { offAtFirst, shown, nav, own, leftOut, back, marked, followsJournal };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, nums: nums(), navText });
  });

  await check("Table of Contents and List of Tables: kept up to date as headings and tables change; click an entry to go there", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const h = (level, text) => N.heading.create({ level }, schema.text(text));
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [p("Start."), h(1, "Intro"), p("a"), h(2, "Sub"), p("b")]));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, first + 1)));
    app.run("insertToc");
    await appSettled();   // (the lists drawn again after the change: docChangedSoon)
    const entries = (kind) => [...document.querySelectorAll(`.prose-toc`)].filter((el) => el.querySelector(".toc-title").textContent === kind)
      .flatMap((el) => [...el.querySelectorAll(".toc-entry")].map((e) => `${e.querySelector(".toc-num")?.textContent || ""}|${e.querySelector(".toc-text").textContent}`));
    const listed = entries("Contents").join(" ") === "|Intro |Sub";
    // A new heading appears in it
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, [h(1, "Methods"), p("c")]));
    await appSettled();
    const updated = entries("Contents").join(" ") === "|Intro |Sub |Methods";
    // Numbered headings: their numbers too
    // (up to 2 s: the contents are redrawn after the pages' numbering, which can lag under load)
    const until = async (fn, ms = 2000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(30); } return fn(); };
    app.run("toggleNumbering");
    // (the pages typeset with the numbers, and the app's own redraw after it: app.render resolves once
    // the pages show the document as it is now)
    await app.render();
    await appSettled();
    const numbered = await until(() => entries("Contents").join(" ") === "1|Intro 1.1|Sub 2|Methods");
    const numberedAs = entries("Contents");
    app.run("toggleNumbering");
    // Click an entry: the cursor goes to that heading
    const methodsEntry = [...document.querySelectorAll(".prose-toc .toc-entry")].find((e) => e.textContent.includes("Methods"));
    methodsEntry.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    await wait(30);
    const went = v.state.selection.$from.parent.textContent === "Methods";
    // A table, then a List of Tables
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    cmd.insertTable(2, 2)(v.state, v.dispatch);
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    app.run("insertListTables");
    await appSettled();
    const tables = entries("List of Tables").join(" ") === "Table 1|Table caption.";
    const pd = docToPandoc(v.state.doc, app.meta);
    const saved = pd.blocks.filter((b) => b.t === "Div" && b.c[0][1].includes("toc")).map((b) => b.c[0][2][0][1]).join(",") === "contents,tables";
    app.dirty = false;
    const got = { listed, updated, numbered, went, tables, saved };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, numberedAs, contents: entries("Contents"), lot: entries("List of Tables") });
  });

  await check("Insert ▸ Index Entry marks a word, this use or every use, with a sub-entry if wanted; Insert ▸ Index lists each term letter by letter with its pages, an entry clicked goes there; ⌘Z takes an entry back; a left-out use isn’t listed, and the PDF has the index", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [p("Auxin moves down the stem."), p("Roots bend toward the auxin."),
      N.page_break.create(), p("Shoots need auxin and light."), p("Wax covers the leaves.")]));
    const textAt = (word) => { let at = null; v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.includes(word)) at = pos + n.text.indexOf(word); return at === null; }); return at; };
    const spans = (term) => v.dom.querySelectorAll(`span.index-entry[data-term="${term}"]`).length;
    const until = async (fn, ms = 2000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(30); } return fn(); };
    const r = {};
    // 1. The cursor in "auxin": Index Entry offers it, and every use of it (three: "Auxin" too)
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, textAt("auxin.") + 2)));
    app.run("insertIndexEntry");
    let dlg = await settleDialog();
    r.offered = !!dlg && dlg.querySelector(".ix-term").value === "auxin" && /Every use of “auxin” \(3 places/.test(dlg.querySelector(".ix-scope").textContent);
    if (dlg) { dlg.querySelector("input[name=ix-scope][value=every]").checked = true; dlg.querySelector(".dialog-buttons button.primary").click(); }
    r.every = await until(() => spans("auxin") === 3, 500);
    // 2. "Wax", this use, under a main entry with a sub-entry
    await wait(600);   // (its own step for ⌘Z)
    const wax = textAt("Wax");
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, wax, wax + 3)));
    app.run("insertIndexEntry");
    dlg = await settleDialog();
    if (dlg) {
      // (the main entry is needed)
      dlg.querySelector(".ix-term").value = " ";
      dlg.querySelector(".dialog-buttons button.primary").click();
      await wait(50);
      r.needsTerm = !!dialogOpen() && /Type the main entry/.test(dlg.textContent);
      dlg.querySelector(".ix-term").value = "plant surfaces";
      dlg.querySelector(".ix-sub").value = "wax";
      dlg.querySelector(".dialog-buttons button.primary").click();
    }
    r.sub = await until(() => v.dom.querySelectorAll('span.index-entry[data-term="plant surfaces"][data-sub="wax"]').length === 1, 500);
    // 3. ⌘Z takes it back (the auxin ones stay); Redo puts it back
    app.run("undo");
    await wait(50);
    r.undo = spans("plant surfaces") === 0 && spans("auxin") === 3;
    app.run("redo");
    await wait(50);
    r.redo = spans("plant surfaces") === 1;
    // 4. The words already in the index, listed in the dialog with Remove
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, textAt("Auxin") + 1)));
    app.run("insertIndexEntry");
    dlg = await settleDialog();
    r.already = !!dlg && [...dlg.querySelectorAll(".ix-here-row span")].map((e) => e.textContent).join() === "auxin" && !!dlg.querySelector(".ix-here-row .ix-remove");
    if (dlg) dlg.querySelector(".dialog-buttons button").click();
    await wait(50);
    // 5. Insert ▸ Index at the end: by letter, each term with its pages (auxin on both), a sub-entry under its term
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    app.run("insertIndex");
    const index = () => [...document.querySelectorAll(".prose-toc")].find((el) => el.querySelector(".toc-title")?.textContent === "Index");
    const rows = () => [...(index()?.querySelectorAll(".toc-ix-letter, .toc-entry") || [])].map((e) => (e.classList.contains("toc-ix-letter") ? `[${e.textContent}]`
      : `${e.classList.contains("toc-ix-sub") ? "  " : ""}${e.querySelector(".toc-text").textContent}|${e.querySelector(".toc-ix-pages")?.textContent || ""}`));
    r.listed = await until(() => { const x = rows(); return x.length === 5 && x[0] === "[A]" && /^auxin\|\S+, \S+$/.test(x[1]) && x[2] === "[P]" && x[3] === "plant surfaces|" && /^ {2}wax\|\S+$/.test(x[4]); });
    const listedAs = rows();
    // (an entry clicked: the cursor goes to its words)
    index()?.querySelector(".toc-ix-sub")?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    await wait(30);
    r.went = v.state.selection.$from.parent.textContent === "Wax covers the leaves.";
    // 6. The page-2 use left out: auxin on one page only
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, textAt("Shoots") + 2)));
    app.run("leaveOut");
    r.leftOut = await until(() => /^auxin\|\S+$/.test(rows()[1] || "")) && spans("auxin") === 3;
    // 7. A PDF: the index at the end, with its pages, without the left-out use
    const dir = await call("selftest_dir");
    const pdf = `${dir}/index.pdf`;
    const exporting = app.exportAs("pdf", pdf);
    for (let i = 0; i < 900; i++) { const pnl = document.querySelector("dialog.export-panel"); if (pnl && (pnl.classList.contains("done") || pnl.classList.contains("failed"))) { pnl.querySelector(".export-ok")?.click(); break; } await wait(50); }
    await exporting;
    const text = (await call("selftest_pdf_text", pdf)).replace(/\s+/g, " ");
    const tail = text.slice(text.lastIndexOf("Index"));
    r.pdf = /auxin, \d+/.test(tail) && !/auxin, \d+, \d+/.test(tail) && /plant surfaces/.test(tail) && /wax, \d+/.test(tail) && !/Shoots/.test(text);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, listedAs, now: rows(), tail: tail.slice(0, 300) });
  });

  await check("Word Count: each part against the journal's limits (≈ where unconfirmed), limits set for the document, the status bar says what's over; citations counted or not (typed ones too), the status bar giving the main text's count", async () => {
    app.dirty = false;
    await app.newDocument(true);
    app.setJournal("nature");
    const h = (level, text) => N.heading.create({ level }, schema.text(text));
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const many = (n, w) => Array.from({ length: n }, () => w).join(" ");
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size,
      [N.abstract.create(null, [p(many(210, "word"))]), h(1, "Introduction"), p(many(30, "intro")), h(1, "Methods"), p(many(20, "meth")), h(1, "Acknowledgements"), p("thanks")]));
    await wait(80);
    const open = async () => { app.run("wordCount"); await wait(80); return document.querySelector("dialog.prose-dialog .wordcount"); };
    const close = (label) => [...document.querySelectorAll("dialog.prose-dialog .dialog-buttons button")].find((b) => b.textContent === label).click();
    const rowOf = (dlg, text) => [...dlg.querySelectorAll("tr[data-key]")].find((tr) => tr.firstElementChild.textContent.startsWith(text));
    let dlg = await open();
    const abs = rowOf(dlg, "Abstract");
    const absOk = !!abs && abs.querySelector(".wc-n").textContent.startsWith("210") && abs.querySelector(".wc-limit").value === "200"
      && !abs.querySelector(".wc-tag.unconfirmed") && abs.querySelector(".wc-over").textContent === "10 over"; // confirmed from Nature's page (template audit, 16 Nov)
    // Nature counts its summary paragraph (the abstract) in the main text, without Methods: 210 + 1 + 30
    const main = rowOf(dlg, "Main text");
    const mainOk = main.querySelector(".wc-n").textContent.startsWith("241");
    const methods = rowOf(dlg, "Methods");
    const methodsOk = methods.querySelector(".wc-n").textContent.startsWith("21") && methods.querySelector(".wc-limit").value === "3000";
    // Characters with spaces and without, for every part (the abstract's 1,049 and the Introduction's 191; 1,002 without spaces)
    const chOf = (row, kind) => row.querySelector(`.wc-ch[data-kind="${kind}"]`)?.textContent;
    const charsOk = chOf(main, "spaces") === "1,240" && chOf(main, "nospaces") === "1,002" && chOf(abs, "spaces") === "1,049"
      && /^[\d,]+ characters with spaces, [\d,]+ without/.test(dlg.querySelector(".wc-total-ch").textContent);
    // A limit of the document's own
    main.querySelector(".wc-limit").value = "100";
    close("OK");
    await wait(600);
    const saved = app.settings.limits && app.settings.limits.main_text_words === 100 && app.dirty;
    // (the status bar counts once the typing has paused: 700 ms, app.js updateStatus; the cursor in
    // the Introduction: its words, then the main text's against the limit, and the abstract over too)
    const intoIntro = () => { let at = null; v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("intro")) at = pos + 1; return at === null; }); v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at))); };
    intoIntro();
    app.updateStatus();
    await wait(800);
    const status = document.querySelector(".status-words");
    const statusOk = !!status && status.classList.contains("over") && status.textContent === "Introduction: 31 words · 191 characters · main text 241 of 100 · 141 over · 1 other part over limit";
    dlg = await open();
    const mineTag = !!rowOf(dlg, "Main text").querySelector(".wc-tag.mine");
    close("Use the Journal's Limits");
    await wait(30);
    const reset = app.settings.limits === null;
    // Citations: none counted (prose's own, nor one typed as text), or each as the words it shows
    // (Count Citations as Words); the status bar gives the main text's count, following the switch
    let introEnd = null;
    v.state.doc.descendants((n, pos) => { if (introEnd === null && n.type === N.paragraph && n.textContent.startsWith("intro")) introEnd = pos + n.nodeSize - 1; return introEnd === null; });
    app.rawDispatch(v.state.tr.insert(introEnd, [N.citation.create({ keys: ["smith2020"] }), schema.text(" (Lee and Kim, 2019)")]));
    await wait(600);
    intoIntro();
    app.updateStatus();
    await wait(800);
    const statusMain = /^Introduction: 31 words · 191 characters · main text 241\b/.test(document.querySelector(".status-words").textContent);
    dlg = await open();
    const mainRow = rowOf(dlg, "Main text");
    const bothShown = mainRow.querySelector(".wc-off").textContent === "241" && mainRow.querySelector(".wc-on").textContent === "246";
    dlg.querySelector(".wc-cites").click();
    close("OK");
    await wait(600);
    app.updateStatus();
    await wait(800);
    const followed = app.prefs.wordCountCitations === true && /^Introduction: 36 words · [\d,]+ characters · main text 246\b/.test(document.querySelector(".status-words").textContent);
    app.prefs = await call("prefs_set", { wordCountCitations: false });
    app.dirty = false;
    const got = { absOk, mainOk, methodsOk, charsOk, saved, statusOk, mineTag, reset, statusMain, bothShown, followed };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, status: status && status.textContent, now: document.querySelector(".status-words").textContent });
  });

  await check("With text selected, the status bar shows its words of the whole document's (\"3 of 40 words\"), and the section's count again when nothing is selected", async () => {
    app.dirty = false;
    await app.newDocument(true);
    app.setJournal("nature");
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size,
      [N.heading.create({ level: 1 }, schema.text("Introduction")), p("Leaves of Sunny Top trees turned yellow and fell early in the orchard."), p("The cause is too little light.")]));
    app.updateStatus();
    await wait(800);
    const status = () => document.querySelector(".status-words").textContent;
    const total = app.countsNow(v.state.doc).total;
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("Leaves")) at = pos; return at === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
    app.updateStatus();
    const emptyBefore = /^Introduction: \d+ words · [\d,]+ characters · main text/.test(status());
    // "Leaves of Sunny" selected
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at, at + "Leaves of Sunny".length)));
    app.updateStatus();
    const three = status() === `3 of ${total.toLocaleString()} words · 15 characters`;
    // Across the two paragraphs: "orchard." and "The cause"
    const o = at + v.state.doc.textBetween(at, v.state.doc.content.size, "\n").indexOf("orchard");
    let cause = null;
    v.state.doc.descendants((n, pos) => { if (cause === null && n.isText && n.text.startsWith("The cause")) cause = pos; return cause === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, o, cause + "The cause".length)));
    app.updateStatus();
    const across = status() === `3 of ${total.toLocaleString()} words · 17 characters`;   // ("orchard." and "The cause": a paragraph's end isn't one)
    // Everything selected: all of them
    v.dispatch(v.state.tr.setSelection(new AllSelection(v.state.doc)));
    app.updateStatus();
    const all = status() === `${total.toLocaleString()} of ${total.toLocaleString()} words · ${app.countsNow(v.state.doc).chars.total.spaces.toLocaleString()} characters`;
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
    app.updateStatus();
    const emptyAfter = /^Introduction: \d+ words · [\d,]+ characters · main text/.test(status());
    app.dirty = false;
    const got = { emptyBefore, three, across, all, emptyAfter };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, total, now: status() });
  });

  await check("Format ▸ Leave Out (⌘/): the paragraph with the cursor in it goes light grey with a % in the margin, the word count drops by its words, a PDF export hasn't it, and ⌘/ again puts it back", async () => {
    app.dirty = false;
    await app.newDocument(true);
    app.setJournal("nature");
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [N.heading.create({ level: 1 }, schema.text("Introduction")),
      p("Roots spread wide in sandy soil."), p("Quokkas nibble the seedlings at dusk."), p("Leaves fall early in the orchard.")]));
    const before = v.state.doc;
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("Quokkas")) at = pos + 3; return at === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
    app.updateStatus();
    await wait(1100);   // (the status bar counts once the typing pauses: 700 ms)
    // (the words: Word Count's, and the status bar's for the section)
    const section = () => Number((/^Introduction: ([\d,]+) words/.exec(document.querySelector(".status-words").textContent) || [, "-1"])[1].replace(/,/g, ""));
    const main = () => app.countsNow(v.state.doc).total;
    const r = {}, words = main(), shown = section();
    const told = !!app.prefs.leaveOutTold;
    const flashed = [];
    const flash = app.flash;
    app.flash = (msg, ...rest) => { flashed.push(msg); return flash.call(app, msg, ...rest); };
    // ⌘/, as typed (a Mac's real key), or as Format ▸ Leave Out sends it
    try {
      v.focus();
      if (!(IS_MAC && (await realKeys([["cmd", true], ["key", "/"], ["cmd", false]])))) app.run("leaveOut");
      await wait(300);
    } finally { app.flash = flash; }
    const para = [...v.dom.querySelectorAll("p")].find((e) => e.textContent.includes("Quokkas"));
    const span = para && para.querySelector(".leftout");
    r.marked = !!span && span.textContent === "Quokkas nibble the seedlings at dusk.";
    const grey = (el) => getComputedStyle(el).color;
    const plain = [...v.dom.querySelectorAll("p")].find((e) => e.textContent.includes("Roots"));
    r.grey = !!span && grey(span) !== grey(plain);
    const pct = para && para.querySelector(".leftout-pct");
    r.pct = !!pct && pct.textContent === "%" && pct.getBoundingClientRect().right <= span.getBoundingClientRect().left + 1 && getComputedStyle(pct).visibility !== "hidden";
    r.told = told || flashed.some((m) => /^Left out: it stays in your document but won.t print or count/.test(m));
    app.updateStatus();
    await wait(1100);
    r.count = main() === words - 6 && section() === shown - 6;
    // A PDF of it: without it
    const dir = await call("selftest_dir");
    const pdf = `${dir}/leaveout.pdf`;
    const exporting = app.exportAs("pdf", pdf);
    for (let i = 0; i < 900; i++) { const pnl = document.querySelector("dialog.export-panel"); if (pnl && (pnl.classList.contains("done") || pnl.classList.contains("failed"))) { pnl.querySelector(".export-ok")?.click(); break; } await wait(50); }
    await exporting;
    const text = (await call("selftest_pdf_text", pdf)).replace(/\s+/g, " ");
    r.pdf = /Roots spread wide/.test(text) && /Leaves fall early/.test(text) && !/Quokka|seedlings/.test(text);
    r.kept = v.state.doc.textContent.includes("Quokkas nibble");   // (still in the document)
    // ⌘/ again: back in, as it was
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
    v.focus();
    if (!(IS_MAC && (await realKeys([["cmd", true], ["key", "/"], ["cmd", false]])))) app.run("leaveOut");
    await wait(300);
    r.back = v.state.doc.eq(before) && !v.dom.querySelector(".leftout, .leftout-pct");
    app.updateStatus();
    await wait(1100);
    r.countBack = main() === words && section() === shown;
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, words, shown, now: main(), status: document.querySelector(".status-words").textContent, text: text.slice(0, 300) });
  });

  await check("Copied and pasted within prose, what's left out stays left out: words in a paragraph, a whole paragraph and a numbered equation", async () => {
    if (!/Mac/.test(navigator.platform || "")) return true;
    app.dirty = false;
    await app.newDocument(true);
    const LO = [schema.marks.leftout.create()];
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [
      N.paragraph.create(null, [schema.text("Roots spread wide"), schema.text(" in sandy soil", LO), schema.text(".")]),
      N.paragraph.create(null, schema.text("A draft sentence kept for now.", LO)),
      N.math_display.create({ id: "eq-lo", tex: "h = a + b" }).mark(LO),
      N.paragraph.create(null, schema.text("Leaves fall early."))]));
    const from = first + 1, to = v.state.doc.content.size - 1;
    const copied = v.state.doc.slice(from, to);
    await call("selftest_clipboard", "save");
    const r = {};
    try {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, from, to)));
      v.focus();
      await call("selftest_edit", "copy");
      await wait(700);
      v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create()));
      const at = v.state.doc.content.size - 1;
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
      v.focus();
      await call("selftest_edit", "paste");
      await wait(500);
      const pasted = v.state.doc.slice(at, v.state.doc.content.size);
      const outs = (frag) => { const o = []; frag.descendants((n) => { if (n.marks.some((m) => m.type.name === "leftout")) o.push(n.isText ? n.text : n.type.name); return true; }); return o.join("|"); };
      r.same = outs(pasted.content) === outs(copied.content) || `${outs(pasted.content)} ≠ ${outs(copied.content)}`;
    } finally {
      await call("selftest_clipboard", "restore");
    }
    app.dirty = false;
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("Versions: Versions… makes Paper (New Phytologist) and Thesis (UC Davis dissertation); a paragraph put only in Thesis has its name in the margin; showing Paper from the status bar greys it, drops the word count by its words and puts the pages in New Phytologist's journal without changing the text or asking the journal-switch list; Export as PDF asks which version (Paper first) and prints only that version's text, back to Paper after; In No Version leaves out", async () => {
    app.dirty = false;
    await app.newDocument(true);
    app.setJournal("nature");
    // (Print Layout, whose margin has room for the whole name; beside the pages it can be shortened: the next check)
    const layout = app.layoutNow();
    await app.setView({ layout: "print" });
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [N.heading.create({ level: 1 }, schema.text("Introduction")),
      p("Roots spread wide in sandy soil."), p("Quokkas nibble the seedlings at dusk."), p("Leaves fall early in the orchard.")]));
    const r = {};
    const dialogWith = async (sel) => { for (let i = 0; i < 100; i++) { const d = document.querySelector(`dialog[open] ${sel}`); if (d) return d.closest("dialog"); await wait(50); } return null; };
    // Versions…: two to start with, each given its journal
    const managing = app.run("version:manage");
    const dlg = await dialogWith(".versions-dialog");
    const rows = dlg ? [...dlg.querySelectorAll(".version-edit")] : [];
    r.starters = rows.map((x) => x.querySelector("input").value).join(",") === "Paper,Thesis" || rows.map((x) => x.querySelector("input").value).join(",");
    if (rows.length === 2) { rows[0].querySelector("select").value = "new_phytologist"; rows[1].querySelector("select").value = "ucdavis_dissertation"; }
    dlg?.querySelector(".dialog-buttons button.primary").click();
    await managing;
    r.made = JSON.stringify(app.settings.versions) === JSON.stringify({ list: [{ name: "Paper", journal: "new_phytologist" }, { name: "Thesis", journal: "ucdavis_dissertation" }], shown: null, all: "nature" })
      || JSON.stringify(app.settings.versions);
    // Format ▸ Version ▸ Only in Thesis, the cursor in the paragraph
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("Quokkas")) at = pos + 3; return at === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
    app.run("version:only:Thesis");
    await wait(200);
    versionsUI.fitVersionTags(v.dom);   // (as the app does a frame after they're drawn, which a hidden window, the self-test's on a Mac, never draws)
    const para = () => [...v.dom.querySelectorAll("p")].find((e) => e.textContent.includes("Quokkas"));
    const tag = para()?.querySelector(".version-tag");
    const span = para()?.querySelector(".in-version");
    r.tag = !!tag && tag.textContent === "Thesis" && !!span && tag.getBoundingClientRect().right <= span.getBoundingClientRect().left + 1;
    app.updateStatus();
    await wait(1100);
    const section = () => Number((/^Introduction: ([\d,]+) words/.exec(document.querySelector(".status-words").textContent) || [, "-1"])[1].replace(/,/g, ""));
    const words = section();
    // The status bar's Version button ▸ Paper: a view (the same text, not marked as changed, no list of journal changes)
    const before = v.state.doc;
    app.dirty = false;
    const button = document.querySelector(".status-version");
    r.button = !!button && button.textContent === "All Versions";
    button?.click();
    await wait(200);
    const item = [...document.querySelectorAll(".context-menu .cm-item")].find((b) => b.textContent.includes("Paper (New Phytologist)"));
    r.menu = !!item;
    item?.click();
    await wait(600);
    r.shown = shownVersion() === "Paper" && app.settings.journal === "new_phytologist" && document.querySelector(".status-version")?.textContent === "Version: Paper"
      && document.querySelector(".status-journal")?.textContent === app.info.journals.new_phytologist.name;
    r.view = v.state.doc === before && !app.dirty && !document.querySelector("dialog[open]");
    const out = para()?.querySelector(".version-out");
    const plain = [...v.dom.querySelectorAll("p")].find((e) => e.textContent.includes("Roots"));
    r.grey = !!out && getComputedStyle(out).color !== getComputedStyle(plain).color;
    app.updateStatus();
    await wait(1100);
    r.count = section() === words - 6 || `${words} → ${section()}`;
    // Export as PDF: which version? (Paper first); then Thesis, in its journal, and back to Paper
    const dir = await call("selftest_dir");
    const exportIn = async (name, file) => {
      const exporting = app.exportAs("pdf", `${dir}/${file}`);
      const ask = await dialogWith(".version-choice");
      const preset = ask?.querySelector("input:checked")?.value;
      const radio = ask ? [...ask.querySelectorAll("input[name=version]")].find((x) => x.value === name) : null;
      if (radio) radio.checked = true;
      ask?.querySelector(".dialog-buttons button.primary").click();
      let during = null;
      for (let i = 0; i < 900; i++) {
        const pnl = document.querySelector("dialog.export-panel");
        if (pnl && during === null) during = `${shownVersion()}|${app.settings.journal}`;
        if (pnl && (pnl.classList.contains("done") || pnl.classList.contains("failed"))) { pnl.querySelector(".export-ok")?.click(); break; }
        await wait(50);
      }
      await exporting;
      return { preset, during, text: (await call("selftest_pdf_text", `${dir}/${file}`)).replace(/\s+/g, " ") };
    };
    const paper = await exportIn("Paper", "versions-paper.pdf");
    r.asked = paper.preset === "Paper" || paper.preset;
    r.paperPdf = (/Roots spread wide/.test(paper.text) && !/Quokka/.test(paper.text)) || paper.text.slice(0, 200);
    const thesis = await exportIn("Thesis", "versions-thesis.pdf");
    r.thesisPdf = (/Quokkas nibble/.test(thesis.text) && /Roots spread wide/.test(thesis.text)) || thesis.text.slice(0, 200);
    r.inItsJournal = thesis.during === "Thesis|ucdavis_dissertation" || thesis.during;
    r.back = shownVersion() === "Paper" && app.settings.journal === "new_phytologist" && v.state.doc === before;
    // In No Version: Leave Out's mark
    v.state.doc.descendants((n, pos) => { if (n.isText && n.text.startsWith("Leaves")) at = pos + 2; return true; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
    app.run("version:none");
    await wait(100);
    r.none = !![...v.dom.querySelectorAll("p")].find((e) => e.textContent.includes("Leaves"))?.querySelector(".leftout");
    // View ▸ Version ▸ All Versions: back in the document's journal
    app.run("version:show:");
    await wait(300);
    r.all = shownVersion() === null && app.settings.journal === "nature" && !v.dom.querySelector(".version-out");
    await app.setView({ layout });
    app.dirty = false;
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  // A version shown, in the window (versions "Not done"): a numbered list counts only its items, and a
  // tag too long for its margin is shortened to the names' first letters, not cut off with "…"
  await check("Versions in the window: a numbered list skips the items not in the version shown; a tag in a narrow margin shortened (T), in full again with room", async () => {
    app.dirty = false;
    await app.newDocument(true);
    app.setJournal("nature");
    const r = {};
    const only = (names) => [schema.marks.version.create({ names })];
    const li = (text, marks = []) => N.list_item.create(null, [N.paragraph.create(null, schema.text(text, marks))]);
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [N.ordered_list.create(null, [li("Roots"), li("Quokkas", only(["Thesis"])), li("Leaves")]),
      N.paragraph.create(null, schema.text("Shade trees grow tall.", only(["Paper", "Thesis"])))]));
    app.settings.versions = { list: [{ name: "Paper", journal: "nature" }, { name: "Thesis", journal: "nature" }], shown: null, all: "nature" };
    versionsUI.showVersion(app, "Paper", { quiet: true });
    await wait(300);
    const items = [...v.dom.querySelectorAll("ol > li")];
    r.list = items.length === 3 && items[1].classList.contains("version-out-item") && getComputedStyle(items[1]).listStyleType === "none"
      && items[2].getAttribute("value") === "2" || items.map((x) => `${x.className}|${x.getAttribute("value")}`).join(",");
    versionsUI.showVersion(app, null, { quiet: true });
    await wait(300);
    r.allAgain = ![...v.dom.querySelectorAll("ol > li")].some((x) => x.classList.contains("version-out-item") || x.getAttribute("value")) || "numbers left";
    const tag = [...v.dom.querySelectorAll(".version-tag")].find((x) => x.dataset.full === "Thesis");
    const both = [...v.dom.querySelectorAll(".version-tag")].find((x) => x.dataset.full === "Paper · Thesis");
    // (in full where the margin has room for it, else shortened: the room is the window's and the
    // words' width the system's fonts'; with room made below, in full)
    // (fitted as the app does a frame after the tags are drawn, which a hidden window, the self-test's
    // on a busy Mac, never draws: the tags were then left in full however narrow the margin)
    versionsUI.fitVersionTags(v.dom);
    const fits = (el) => { const was = el.textContent; el.textContent = el.dataset.full; const ok = el.scrollWidth <= el.clientWidth + 0.5; el.textContent = was; return ok; };
    const asRoom = (el) => (fits(el) ? el.textContent === el.dataset.full : el.textContent !== el.dataset.full && el.textContent.length > 0);
    r.full = (!!tag && asRoom(tag) && !!both && asRoom(both)) || `${tag?.textContent}|${both?.textContent}|${tag && fits(tag)}|${both && fits(both)}`;
    if (tag && both) {
      tag.style.maxWidth = "18px";
      both.style.maxWidth = "36px";
      versionsUI.fitVersionTags(v.dom);
      r.short = (tag.textContent === "T" && both.textContent === "P · T") || `${tag.textContent}|${both.textContent}`;
      tag.style.maxWidth = "200px";
      both.style.maxWidth = "200px";
      versionsUI.fitVersionTags(v.dom);
      r.back = (tag.textContent === "Thesis" && both.textContent === "Paper · Thesis") || `${tag.textContent}|${both.textContent}`;
      tag.style.maxWidth = "";
      both.style.maxWidth = "";
      versionsUI.fitVersionTags(v.dom);
    }
    app.settings.versions = null;
    app.dirty = false;
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("Under a heading named \"Main text\" the status bar gives one main-text count, the same as Word Count's Main text row (with its characters); bioRxiv doesn't say how it counts its main text, so Methods stay out of it until Word Count's switch puts them in (kept with the document), and then the heading's own words follow", async () => {
    // (22 Nov 2026: a draft's status bar read "Main text: N words · main text M", two different
    // counts; 26 Nov 2026: a real draft read 8,411 words, with Methods, for 3,363 under its heading)
    app.dirty = false;
    await app.newDocument(true);
    app.setJournal("biorxiv_house");
    const h = (level, text) => N.heading.create({ level }, schema.text(text));
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const many = (n, w) => Array.from({ length: n }, () => w).join(" ");
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size,
      [h(1, "Main text"), h(3, "Results"), p(many(40, "res")), h(1, "Materials and Methods"), p(many(25, "meth"))]));
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("res")) at = pos + 1; return at === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
    app.updateStatus();
    await wait(800);
    const status = () => document.querySelector(".status-words").textContent;
    const open = async () => { app.run("wordCount"); await wait(80); return document.querySelector("dialog.prose-dialog .wordcount"); };
    const close = (label) => [...document.querySelectorAll("dialog.prose-dialog .dialog-buttons button")].find((b) => b.textContent === label).click();
    const mainRow = (dlg) => [...dlg.querySelectorAll("tr[data-key]")].find((tr) => tr.firstElementChild.textContent.startsWith("Main text"));
    const recount = async () => { await wait(600); app.updateStatus(); await wait(800); };
    const before = status();
    let dlg = await open();
    const words = mainRow(dlg).querySelector(".wc-off").textContent, chars = mainRow(dlg).querySelector('.wc-ch[data-kind="spaces"]').textContent;
    // The switch: off (bioRxiv doesn't say); ticked, the Main text row counts Methods at once (43 + 28)
    const sw = dlg.querySelector(".wc-methods");
    const unticked = !!sw && !sw.checked && /Materials and Methods/.test(sw.parentElement.textContent);
    sw.click();
    const recounted = mainRow(dlg).querySelector(".wc-off").textContent === "71" && /with Methods/.test(dlg.querySelector(".wc-how").textContent);
    close("OK");
    await recount();
    const withMethods = status();
    const kept = app.settings.countMethods === true && app.dirty;
    // Unticked again: the journal's way, nothing kept for the document
    dlg = await open();
    dlg.querySelector(".wc-methods").click();
    close("OK");
    await recount();
    const back = app.settings.countMethods === null && status() === before;
    const got = { once: (before.match(/main text/gi) || []).length === 1, same: before === `Main text: ${words} words · ${chars} characters`, words: words === "43",
      unticked, recounted, kept, withMethods: withMethods.startsWith("Main text: 71 words · ") && / · 43 words under this heading$/.test(withMethods), back };
    app.dirty = false;
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, before, withMethods, now: status(), words, chars });
  });

  await check("The status bar's word count follows the cursor: the abstract against its limit, then Results (under its Heading 2 too) with the main text's total, then a figure's legend, in Print Layout and Pages Beside; selected text still shows \"X of Y words\"", async () => {
    app.dirty = false;
    await app.newDocument(true);
    app.setJournal("nature");
    const info = await call("selftest_figure", app.docId);
    const h = (level, text) => N.heading.create({ level }, schema.text(text));
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const many = (n, w) => Array.from({ length: n }, () => w).join(" ");
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size,
      [N.abstract.create(null, [p(many(210, "word"))]), h(1, "Introduction"), p(many(30, "intro")), h(1, "Results"), p(many(40, "res")),
        h(2, "Growth"), p(many(10, "grow")),
        N.figure.create({ id: "fig-sect01", asset: info.asset, width: 120, height: info.height, autocrop: true }, [N.figcaption.create(null, schema.text(many(20, "legend")))]),
        h(1, "Methods"), p(many(20, "meth"))]));
    app.updateStatus();
    await appSettled();   // (the count made: its timer has run)
    const status = () => document.querySelector(".status-words").textContent;
    const put = (text) => {
      let at = null;
      v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith(text)) at = pos + 1; return at === null; });
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
      app.updateStatus();   // (no waiting: moving the cursor shows the counts made already)
      return status();
    };
    const got = {};
    const view = app.prefs.view.layout;
    for (const layout of ["print", "beside"]) {
      await app.setView({ layout });
      await wait(300);
      // (Nature: the abstract counts in its main text, Methods don't; 200 words for the abstract, 250 for each legend)
      got[`${layout} abstract`] = put("word") === "Abstract: 210 of 200 words · 10 over · 1,049 characters";
      got[`${layout} results`] = put("res") === "Results: 52 words · 221 characters · main text 293 · 1 other part over limit";
      got[`${layout} growth`] = put("grow") === "Results: 52 words · 221 characters · main text 293 · 1 other part over limit";
      got[`${layout} legend`] = put("legend") === "Figure 1 legend: 20 of 250 words · 139 characters · 1 other part over limit";
      got[`${layout} methods`] = put("meth") === "Methods: 21 of 3,000 words · 106 characters · 1 other part over limit";
      if (!Object.values(got).every(Boolean)) { got.now = status(); break; }
    }
    // Typing in Results: its count follows once the typing pauses
    put("res");
    v.dispatch(v.state.tr.insertText(" more words", v.state.selection.from));
    app.updateStatus();
    await appSettled();   // (counted once the typing paused: its timer has run)
    got.typed = status() === "Results: 54 words · 232 characters · main text 295 · 1 other part over limit";
    // Selected text: its words of the whole document's, as before
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("intro")) at = pos; return at === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at, at + "intro intro intro".length)));
    app.updateStatus();
    got.selected = /^3 of [\d,]+ words/.test(status());
    // Typing stays fast: in a long document (40 sections, ~39,000 words) finding the cursor's section and
    // wording its count takes a small part of a millisecond a key; the count waits for the typing to pause
    const big = [];
    for (let k = 0; k < 40; k++) { big.push(h(1, `Section ${k}`)); for (let j = 0; j < 8; j++) big.push(p(many(120, "long"))); }
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, big));
    app.updateStatus();
    await appSettled();
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, v.state.doc.content.size - 30)));
    let labelMs = 0, statusMs = 0;
    for (let k = 0; k < 100; k++) {
      v.dispatch(v.state.tr.insertText("x"));
      let t0 = performance.now();
      app.updateStatus();
      statusMs += performance.now() - t0;
      t0 = performance.now();
      sectionLabel(sectionAt(v.state.doc, v.state.selection), app.wcCounts, app.wcLimits || {}, { doc: v.state.doc, over: [] });
      labelMs += performance.now() - t0;
    }
    got.fast = labelMs / 100 < 0.5;
    call("log_error", `selftest: section word count, 100 keys in ~39,000 words: its label ${(labelMs / 100).toFixed(3)} ms a key; the whole status bar ${(statusMs / 100).toFixed(3)} ms a key`).catch(() => {});
    await app.setView({ layout: view || "print" });
    app.dirty = false;
    return (!got.now && Object.values(got).every(Boolean)) || JSON.stringify({ ...got, now: status(), labelMs, statusMs });
  });

  await check("The cursor in the title shows its words and characters under it, against Nature's 75 characters (red with \"· N over\" past it, the italics and a citation not counted), and the status bar says the same; a heading's own count shows in the status bar, and the count goes when the cursor leaves", async () => {
    app.dirty = false;
    await app.newDocument(true);
    app.setJournal("nature");
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const title = N.title.create(null, [schema.text("Shoot elongation drives "), schema.text("Pisum sativum", [schema.marks.em.create()]), schema.text(" leaf area"), N.citation.create({ keys: ["smith2020"] })]);
    const body = [N.heading.create({ level: 1 }, schema.text("Results")), p("The trees grew.")];
    app.rawDispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [title, ...body]));
    const status = () => document.querySelector(".status-words").textContent;
    const badge = () => v.dom.querySelector("h1.doc-title .title-count");
    const put = (pos) => { v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, pos))); app.updateStatus(); };
    const got = {};
    put(5);
    await wait(50);
    got.shown = !!badge() && badge().textContent === "7 words · 47 of 75 characters" && !badge().querySelector(".tc-over");
    got.status = status() === "Title: 7 words · 47 of 75 characters";
    // (under the title's right end, out of the text: the title's height is as it was)
    const h1 = v.dom.querySelector("h1.doc-title"), r = badge() && badge().getBoundingClientRect(), hr = h1.getBoundingClientRect();
    got.placed = !!r && r.top >= hr.bottom - 1 && Math.abs(r.right - hr.right) < 2 && r.height > 0;
    // Typing past the limit: at once, red, with how far over
    const end = v.state.doc.firstChild.nodeSize - 1;
    v.dispatch(v.state.tr.insertText(" disease in orchards across the northern hills", end - 1));
    app.updateStatus();
    const red = badge() && badge().querySelector(".tc-over");
    got.over = !!red && badge().textContent === "14 words · 93 of 75 characters · 18 over" && red.textContent === "93 of 75 characters · 18 over"
      && getComputedStyle(red).color !== getComputedStyle(badge()).color;
    got.statusOver = status().startsWith("Title: 14 words · 93 of 75 characters · 18 over");
    // A heading: its words and characters ahead of its section's; no count in the text (Nature sets no heading limit)
    put(v.state.doc.firstChild.nodeSize + 2);
    got.heading = /^Heading: 1 word · 7 characters · Results: /.test(status()) && !v.dom.querySelector(".title-count");
    put(v.state.doc.content.size - 3);
    got.gone = !v.dom.querySelector(".title-count") && !status().startsWith("Heading");
    // Back in the title, then GENETICS's Short title in Document Info: words too, red past its 50 characters
    app.setJournal("genetics");
    put(3);
    got.noLimit = badge() && badge().textContent === "14 words · 93 characters";
    app.documentInfo({ focus: "short-title" });
    const dlg = await settleDialog();
    const short = dlg && dlg.querySelector(".short-title");
    if (short) {
      short.value = "Shoot elongation drives leaf area disease in sunflower";
      short.dispatchEvent(new Event("input"));
      const c = dlg.querySelector(".short-count");
      got.short = c.textContent === "8 words · 54 of 50 characters · 4 over" && !!c.querySelector(".tc-over");
      [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Cancel").click();
      await wait(60);
    }
    app.setJournal("nature");
    app.dirty = false;
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, badge: badge() && badge().textContent, now: status(), r, hr });
  });

  await check("Any dialog moves by its title (a click doesn't, nor a drag from its body), stays in reach, and a double-click on the title centres it again", async () => {
    const fire = (el, type, x, y) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, pointerId: 7 }));
    app.run("wordCount");
    await wait(80);
    const dlg = [...document.querySelectorAll("dialog[open]")].at(-1), title = dlg && dlg.querySelector("h2");
    if (!title) return "no dialog";
    const r0 = dlg.getBoundingClientRect(), tx = r0.left + 40, ty = title.getBoundingClientRect().top + 8;
    fire(title, "pointerdown", tx, ty);
    fire(document, "pointerup", tx, ty);
    const clickStays = !dlg.classList.contains("dialog-moved") && Math.abs(dlg.getBoundingClientRect().left - r0.left) < 1;
    fire(title, "pointerdown", tx, ty);
    fire(document, "pointermove", tx - 150, ty + 90);
    fire(document, "pointerup", tx - 150, ty + 90);
    const r1 = dlg.getBoundingClientRect();
    const moves = dlg.classList.contains("dialog-moved") && Math.abs(r1.left - (r0.left - 150)) < 2 && Math.abs(r1.top - (r0.top + 90)) < 2;
    fire(title, "pointerdown", r1.left + 40, r1.top + 8);
    fire(document, "pointermove", 5000, 5000);
    fire(document, "pointerup", 5000, 5000);
    const r2 = dlg.getBoundingClientRect();
    const inReach = r2.left <= window.innerWidth - 80 && r2.top <= window.innerHeight - 40 && r2.top >= 0;
    const inBody = dlg.querySelector(".dialog-body");
    fire(inBody, "pointerdown", r2.left + 30, r2.top + 120);
    fire(document, "pointermove", r2.left - 200, r2.top - 100);
    fire(document, "pointerup", r2.left - 200, r2.top - 100);
    const bodyStays = Math.abs(dlg.getBoundingClientRect().left - r2.left) < 1;
    title.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
    const centred = !dlg.classList.contains("dialog-moved") && Math.abs(dlg.getBoundingClientRect().left - r0.left) < 2;
    [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Cancel")?.click();
    const r = { clickStays, moves, inReach, bodyStays, centred };
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, r0: [r0.left, r0.top], r1: [r1.left, r1.top], r2: [r2.left, r2.top] });
  });

  await check("Markup views (All, Simple, No Markup, Original) and Reviewers: hide one person's changes, accept all of theirs", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const date = new Date().toISOString();
    const ins = (text, id, author) => schema.text(text, [schema.marks.insertion.create({ id, author, date })]);
    const del = (text, id, author) => schema.text(text, [schema.marks.deletion.create({ id, author, date })]);
    const para = N.paragraph.create(null, [schema.text("Keep "), ins("added ", 101, "Ann"), del("removed ", 102, "Bob"), schema.text("end"), ins(" more", 103, "Bob")]);
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [para]));
    await wait(60);
    const shown = (sel) => { const el = v.dom.querySelector(sel); return !!el && getComputedStyle(el).display !== "none"; };
    const bar = () => { const p = [...v.dom.querySelectorAll("p")].find((x) => x.textContent.includes("Keep")); return p ? getComputedStyle(p).borderLeftWidth : "none"; };
    await app.setView({ markup: "all" });
    const all = shown('ins[data-author="Ann"]') && shown('del[data-author="Bob"]') && bar() === "0px";
    await app.setView({ markup: "simple" });
    const simple = shown('ins[data-author="Ann"]') && !shown('del[data-author="Bob"]') && bar() === "2px"
      && getComputedStyle(v.dom.querySelector('ins[data-author="Ann"]')).textDecorationLine === "none";
    await app.setView({ markup: "none" });
    const none = !shown('del[data-author="Bob"]') && bar() === "0px";
    await app.setView({ markup: "original" });
    const original = !shown('ins[data-author="Ann"]') && shown('del[data-author="Bob"]') && v.editable === false;
    await app.setView({ markup: "all" });
    const editableAgain = v.editable === true;
    // Reviewers: Bob's changes hidden, then all accepted
    app.run("reviewers");
    await wait(60);
    const row = (name) => document.querySelector(`.reviewers .rv-row[data-name="${name}"]`);
    const listed = !!row("Ann") && !!row("Bob") && row("Bob").querySelector(".note").textContent === "1 insertion, 1 deletion";
    const box = row("Bob").querySelector("input");
    box.checked = false;
    box.dispatchEvent(new Event("change"));
    const hidden = !shown('del[data-author="Bob"]') && shown('ins[data-author="Ann"]');
    row("Bob").querySelector('button[data-act="accept"]').click();
    await wait(30);
    const text = v.state.doc.textContent;
    let bobMarks = 0, annMarks = 0;
    v.state.doc.descendants((n) => { for (const m of n.marks) { if (m.attrs.author === "Bob") bobMarks++; if (m.attrs.author === "Ann") annMarks++; } return true; });
    const accepted = text.includes("Keep added end more") && !text.includes("removed") && bobMarks === 0 && annMarks === 1;
    [...document.querySelectorAll("dialog.prose-dialog .dialog-buttons button")].find((b) => b.textContent === "Done").click();
    app.run("undo");
    const undone = v.state.doc.textContent.includes("removed");
    app.hiddenReviewers = new Set();
    app.applyReviewerFilter();
    app.dirty = false;
    const got = { all, simple, none, original, editableAgain, listed, hidden, accepted, undone };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, text, bar: bar() });
  });

  await check("Compare Documents: another version's differences as tracked changes, by its author; Accept All gives that version", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [p("Alpha beta gamma."), p("Second paragraph.")]));
    app.path = `${dir}/compare-b.prose`;
    app.name = "compare-b";
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [p("Alpha delta gamma."), p("Second paragraph."), p("Third.")]));
    await app.save(false);
    // The older version, as this document
    app.dirty = false;
    await app.newDocument(true);
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [p("Alpha beta gamma."), p("Second paragraph.")]));
    app.name = "compare-a";
    const done = app.compareWith(`${dir}/compare-b.prose`);
    const dlg = await settleDialog(done);
    const asked = !!dlg.querySelector(".compare-ask") && dlg.querySelector(".cmp-author").value === "compare-b";
    dlg.querySelector(".dialog-buttons button.primary").click();
    await done;
    await wait(80);
    const kinds = (kind) => { const out = []; v.state.doc.descendants((n) => { if (n.marks.some((m) => m.type.name === kind)) out.push(n.isText ? n.text : `[${n.textContent}]`); return true; }); return out.join(" "); };
    const authors = new Set();
    v.state.doc.descendants((n) => { for (const m of n.marks) if (m.attrs.author) authors.add(m.attrs.author); return true; });
    const marked = kinds("deletion") === "beta" && kinds("insertion") === "delta [Third.]" && [...authors].join() === "compare-b";
    const named = app.name === "compare-a compared with compare-b" && app.dirty && !app.path;
    app.run("acceptAll");
    await wait(30);
    const accepted = v.state.doc.textContent === "Alpha delta gamma.Second paragraph.Third.";
    app.dirty = false;
    const got = { asked, marked, named, accepted };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, del: kinds("deletion"), ins: kinds("insertion"), authors: [...authors], name: app.name, text: v.state.doc.textContent });
  });

  await check("Compare Documents side by side: the dialog's choice opens the older version on the left and the newer on the right, each showing only its own words, lit; rows level; Next counts through the differences; Tracked Changes and Review ▸ Side by Side switch between the two views", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const p = (text) => N.paragraph.create(null, schema.text(text));
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.path = `${dir}/beside-b.prose`;
    app.name = "beside-b";
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [p("Alpha delta gamma."), p("Second paragraph."), p("Third.")]));
    await app.save(false);
    app.dirty = false;
    await app.newDocument(true);
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [p("Alpha beta gamma."), p("Second paragraph.")]));
    app.name = "beside-a";
    const before = app.prefs.compareView || "tracked";
    const done = app.compareWith(`${dir}/beside-b.prose`);
    const dlg = await settleDialog(done);
    const radios = [...dlg.querySelectorAll('input[name="cmp-view"]')];
    const asked = radios.length === 2 && radios.find((r) => r.checked)?.value === before;
    radios.find((r) => r.value === "beside").checked = true;
    dlg.querySelector(".dialog-buttons button.primary").click();
    await done;
    await wait(200);
    const sbs = app.sideBySide;
    if (!sbs) return JSON.stringify({ asked, opened: false });
    const kept = app.prefs.compareView === "beside";
    // (the words a side shows: not those hidden from it)
    const seen = (side) => {
      const root = sbs.el.querySelector(`.sbs-${side} .ProseMirror`), walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let out = "";
      for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.parentElement.getClientRects().length && getComputedStyle(n.parentElement).visibility !== "hidden") out += `${n.nodeValue} `;
      return out.replace(/\s+/g, " ").trim();
    };
    const old = seen("old"), now = seen("new");
    const sides = /Alpha beta gamma\./.test(old) && !/delta|Third/.test(old) && /Alpha delta gamma\./.test(now) && /Third\./.test(now) && !/beta/.test(now);
    const heads = /Older\s*beside-a/.test(sbs.el.querySelector(".sbs-head-old").textContent) && /Newer\s*beside-b/.test(sbs.el.querySelector(".sbs-head-new").textContent);
    const lit = (sel) => { const el = sbs.el.querySelector(sel); return !!el && getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)" && getComputedStyle(el).textDecorationLine === "none"; };
    const marked = lit(".sbs-old del") && lit(".sbs-new ins");
    const topOf = (side, text) => [...sbs.el.querySelectorAll(`.sbs-${side} .ProseMirror p`)].find((el) => el.textContent === text)?.getBoundingClientRect().top;
    const level = Math.abs(topOf("old", "Second paragraph.") - topOf("new", "Second paragraph.")) < 0.6;
    const counted = sbs.count.textContent === "2 differences" && sbs.marks.children.length === 2;
    sbs.el.querySelector("[data-act=next]").click();
    const first1 = sbs.count.textContent === "1 of 2 differences" && !!sbs.el.querySelector(".sbs-new .sbs-run.sbs-current");
    sbs.el.querySelector("[data-act=next]").click();
    const second = sbs.count.textContent === "2 of 2 differences" && !!sbs.el.querySelector(".sbs-new .sbs-block.sbs-current");
    const readOnly = sbs.views.old.editable === false && sbs.views.new.editable === false;
    sbs.el.querySelector("[data-act=tracked]").click();
    await wait(40);
    const kinds = (kind) => { const out = []; v.state.doc.descendants((n) => { if (n.marks.some((m) => m.type.name === kind)) out.push(n.isText ? n.text : `[${n.textContent}]`); return true; }); return out.join(" "); };
    const tracked = !app.sideBySide && !document.querySelector(".sbs") && kinds("deletion") === "beta" && kinds("insertion") === "delta [Third.]";
    app.run("sideBySide");
    await wait(60);
    const again = !!app.sideBySide && document.body.classList.contains("side-by-side");
    // (a change accepted while it shows: drawn again without it)
    app.run("acceptAll");
    await wait(300);
    const followed = !!app.sideBySide && app.sideBySide.count.textContent === "No differences";
    app.closeSideBySide();
    // (a document with no tracked changes: the button says so in a dialog that offers to compare)
    app.dirty = false;
    await app.newDocument(true);
    const none = app.toggleSideBySide();
    const told = await settleDialog(none);
    const said = !!told && /no tracked changes/.test(told.textContent) && [...told.querySelectorAll(".dialog-buttons button")].some((x) => /Compare with a File/.test(x.textContent)) && !app.sideBySide;
    clickIn(told, "Cancel");
    await none;
    app.prefs = { ...app.prefs, compareView: before };
    await call("prefs_set", { compareView: before }).catch(() => {});
    app.dirty = false;
    const got = { asked, kept, sides, heads, marked, level, counted, first1, second, readOnly, tracked, again, followed, said };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, old, now });
  });

  await check("Review ▸ Compare is one button with a ▾: Compare until another is chosen; Side by Side chosen in its menu runs, is kept in the settings and is what the button then says and does, in the compact ribbon and the full one; both stay in command search", async () => {
    const wasWay = app.prefs.compareButton, wasCompact = app.prefs.ribbonCompact;
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    app.prefs = { ...app.prefs, compareButton: undefined, ribbonCompact: true };
    app.ribbon.select("review");
    const button = () => document.querySelector('.ribbon-body [data-id="compareButton"]');
    const name = () => button()?.dataset.tipName;
    const alone = (text) => [...document.querySelectorAll(".ribbon-body .ribbon-btn")].filter((b) => b.dataset.tipName === text).length;
    const menu = () => { button().parentElement.querySelector(".ribbon-split-arrow").click(); return [...document.querySelectorAll(".context-menu .cm-item")]; };
    const told = async () => { const dlg = await settleDialog(); const ok = /no tracked changes/.test(dlg?.textContent || ""); clickIn(dlg, "Cancel"); await wait(40); return ok; };
    r.first = name() === "Compare" && alone("Compare") === 1 && alone("Side by Side") === 0;
    let items = menu();
    r.menu = items.length === 2 && /^✓?Compare \(Tracked Changes\)…$/.test(items[0].textContent) && items[0].textContent.startsWith("✓") && items[1].textContent === "Side by Side";
    items[1].click();
    r.ran = await told();
    // (the setting is saved while Side by Side opens: a busy machine may take a moment)
    let saved = null;
    for (let i = 0; i < 60 && saved !== "sideBySide"; i++) { if (i) await wait(50); saved = (await call("prefs_get")).compareButton; }
    r.kept = name() === "Side by Side" && saved === "sideBySide";
    button().click();
    r.repeats = await told();
    app.prefs = { ...app.prefs, ribbonCompact: false };
    app.ribbon.select("review");
    r.full = name() === "Side by Side" && !!button().parentElement.querySelector(".ribbon-split-arrow");
    items = menu();
    r.ticked = items[1]?.textContent === "✓Side by Side";
    app.contextMenu.close();
    const titles = JSON.stringify(app.menuSpec().find((m) => m.title === "Review").items);
    r.search = /"compare"/.test(titles) && /"sideBySide"/.test(titles);
    app.prefs = { ...app.prefs, ribbonCompact: wasCompact, compareButton: wasWay || "compare" };
    await call("prefs_set", { compareButton: wasWay || "compare" }).catch(() => {});
    app.ribbon.select("home");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, name: name() });
  });

  await check("Side by Side keeps every row level through a paragraph that got longer, one rewritten, one added, one removed and a list item added; a moved paragraph is shown as moved, with a note across from each place that goes to the other", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const sbs = besideSample(app);
    await wait(300);
    if (!sbs) return "not opened";
    const paras = (side) => [...sbs.el.querySelectorAll(`.sbs-${side} .ProseMirror :is(p, h2, li)`)].filter((el) => getComputedStyle(el).visibility !== "hidden" && el.getClientRects().length);
    const tops = (side) => new Map(paras(side).map((el) => [el.textContent, el.getBoundingClientRect().top]));
    const a = tops("old"), b = tops("new");
    // (what both versions have, word for word: at the same height on both sides)
    const shared = [...a.keys()].filter((k) => b.has(k));
    const off = shared.filter((k) => Math.abs(a.get(k) - b.get(k)) > 0.6);
    const level = shared.length >= 8 && !off.length;
    const height = (side) => sbs.el.querySelector(`.sbs-${side} .ProseMirror`).getBoundingClientRect().height;
    const equal = Math.abs(height("old") - height("new")) < 0.6;
    // (the rewritten paragraph beside the one it replaced, tops level)
    const pair = Math.abs([...a].find(([k]) => /^Shoots were counted/.test(k))[1] - [...b].find(([k]) => /^Every shoot longer/.test(k))[1]) < 0.6;
    const moved = sbs.diff.moves.length === 1 && sbs.el.querySelectorAll(".sbs-old .sbs-moved.sbs-del").length === 1 && sbs.el.querySelectorAll(".sbs-new .sbs-moved.sbs-ins").length === 1;
    const shown = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
    const noteOld = sbs.el.querySelector(".sbs-old .sbs-note-old button"), noteNew = sbs.el.querySelector(".sbs-new .sbs-note-new button");
    const notes = shown(noteOld) && shown(noteNew) && !shown(sbs.el.querySelector(".sbs-old .sbs-note-new button")) && /Moved here from above/.test(noteOld.textContent) && /Moved down/.test(noteNew.textContent);
    // (the edited word in the moved paragraph, lit on each side)
    const words = sbs.el.querySelector(".sbs-old .sbs-moved .sbs-word-old")?.textContent === "university" && sbs.el.querySelector(".sbs-new .sbs-moved .sbs-word-new")?.textContent === "national";
    sbs.scroller.scrollTop = sbs.scroller.scrollHeight;
    noteOld.click();
    await wait(60);
    const view = sbs.scroller.getBoundingClientRect(), place = sbs.el.querySelector(".sbs-old .sbs-moved.sbs-del").getBoundingClientRect();
    const went = place.top >= view.top && place.bottom <= view.bottom && /of \d+ differences/.test(sbs.count.textContent);
    const kinds = sbs.diff.stops.map((s) => s.kind).join();
    const strip = sbs.marks.children.length === sbs.diff.stops.length && !!sbs.marks.querySelector(".sbs-mark-moved");
    // (nothing in either pane scrolls sideways or by itself)
    const tidy = [...sbs.el.querySelectorAll(".sbs-pane")].every((el) => el.scrollWidth <= el.clientWidth + 1);
    app.closeSideBySide();
    app.dirty = false;
    const got = { level, equal, pair, moved, notes, words, went, strip, tidy };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, off, kinds, shared: shared.length, view: [view.top, view.bottom], place: [place.top, place.bottom], count: sbs.count.textContent });
  });

  await check("Response to Reviewers: a pasted decision letter split into reviewers and points, the manuscript's comments too, each with a Response", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [N.paragraph.create(null, schema.text("Leaf area affects many trees."))])
      .setMeta("addToHistory", false));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, first + 1, first + 10)));
    app.comments.add();
    const cid = Object.keys(app.comments.data().comments).pop();
    app.comments.post(cid, "Which cultivar?");
    app.name = "Leaf area";
    const done = app.responseToReviewers();
    const dlg = await settleDialog(done);
    const ta = dlg.querySelector(".rsp-letter");
    ta.value = "Reviewer #1 (Remarks to the Author):\n\n1. The sampling is unclear.\n\n2. More statistics, please.";
    ta.dispatchEvent(new Event("input"));
    const found = dlg.querySelector(".rsp-found").textContent === "Found: Reviewer 1 (2 points)" && dlg.querySelector(".rsp-comments").checked;
    dlg.querySelector(".dialog-buttons button.primary").click();
    await done;
    await wait(80);
    const blocks = [];
    v.state.doc.forEach((n) => blocks.push(`${n.type.name}:${n.textContent}`));
    const made = blocks[0] === "title:Response to Reviewers" && blocks.includes("heading:Reviewer 1")
      && blocks.some((b) => b.startsWith("blockquote:R1.1 1. The sampling is unclear."))
      && blocks.some((b) => b.startsWith("blockquote:R1.2 2. More statistics"))
      && blocks.includes("heading:Comments from Self-test")
      && blocks.some((b) => b.startsWith("blockquote:C1.1 On “Leaf area” (page 1): Which cultivar?"))
      && blocks.filter((b) => b === "paragraph:Response: ").length === 3;
    const named = app.name === "Response to Reviewers – Leaf area" && app.dirty;
    app.dirty = false;
    const got = { found, made, named };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, blocks: blocks.slice(0, 12), name: app.name });
  });

  await check("Alignment: Center, Right, Left, Justify per paragraph (⌘E…); Layout ▸ Justify Text off: left throughout", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [N.paragraph.create(null, schema.text("One.")), N.paragraph.create(null, schema.text("Two."))]));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, first + 2)));
    const para = (t) => [...v.dom.querySelectorAll("p")].find((x) => x.textContent === t);
    const press = (key) => v.dom.dispatchEvent(new KeyboardEvent("keydown", { key, metaKey: IS_MAC, ctrlKey: !IS_MAC, bubbles: true, cancelable: true }));
    press("e");
    await wait(20);
    const centred = getComputedStyle(para("One.")).textAlign === "center" && v.state.doc.child(first ? 1 : 0).attrs.align === "center"
      && getComputedStyle(para("Two.")).textAlign === "justify";
    const btn = [...document.querySelectorAll("#ribbon button")].find((b) => b.title.startsWith("Center"));
    const active = !!btn && btn.classList.contains("on");
    press("r");
    await wait(20);
    const righted = getComputedStyle(para("One.")).textAlign === "right";
    press("j");   // (justified: the document's own, so no alignment of its own)
    await wait(20);
    const own = v.state.doc.child(first ? 1 : 0).attrs.align === null && !para("One.").hasAttribute("data-align");
    press("e");
    const pd = docToPandoc(v.state.doc, app.meta);
    const saved = pd.blocks.some((b) => b.t === "Div" && b.c[0][1].includes("prose-align") && b.c[0][2][0][1] === "center");
    app.run("toggleJustify");
    await wait(30);
    const ragged = app.settings.raggedRight === true && getComputedStyle(para("Two.")).textAlign === "left" && getComputedStyle(para("One.")).textAlign === "center"
      && app.renderSettings(v.state.doc).raggedRight === true;
    app.run("toggleJustify");
    app.dirty = false;
    const got = { centred, active, righted, own, saved, ragged };
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("Hyphenation: off unless Layout ▸ Hyphenate is on, in the editor and what the pages and exports are given; the title and headings never", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const hyphens = (el) => getComputedStyle(el).hyphens || getComputedStyle(el).webkitHyphens;
    const para = () => v.dom.querySelector("p");
    const title = () => v.dom.querySelector("h1.doc-title");
    const off = !app.settings.hyphenate && app.renderSettings(v.state.doc).hyphenate === false && hyphens(para()) === "manual";
    const btn = () => [...document.querySelectorAll("#ribbon button")].find((b) => (b.title || "").startsWith("Break a long word with a hyphen"));
    app.ribbon.select("layout");
    await wait(30);
    const shown = !!btn() && !btn().classList.contains("on");
    btn()?.click();
    await wait(30);
    const on = app.settings.hyphenate === true && app.renderSettings(v.state.doc).hyphenate === true && hyphens(para()) === "auto"
      && hyphens(title()) === "manual" && btn().classList.contains("on") && app.dirty;
    app.run("toggleHyphenate");
    await wait(30);
    const back = app.settings.hyphenate === false && hyphens(para()) === "manual";
    app.ribbon.select("home");
    app.dirty = false;
    const got = { off, shown, on, back };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, para: para() && hyphens(para()), title: title() && hyphens(title()) });
  });

  await check("Thesaurus: right-click ▸ Synonyms in the word's own form; ⇧F7 pane with meanings, usage in papers and vocabularies", async () => {
    // (the Mac's Oxford thesaurus: on Windows and Linux the thesaurus is Open English WordNet, a download
    // the person agrees to first (wordnet.py; tests/test_wordnet.py), which a fresh self-test hasn't)
    if (!IS_MAC) return true;
    app.dirty = false;
    await app.newDocument(true);
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [N.paragraph.create(null, schema.text("Expression has increased by half."))]));
    const start = first + 1;
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, start)).scrollIntoView());
    await wait(40);
    const until = async (fn, ms = 4000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(30); } return false; };
    const c = v.coordsAtPos(start + 18);
    (document.elementFromPoint(c.left + 1, (c.top + c.bottom) / 2) || v.dom)
      .dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: c.left + 1, clientY: (c.top + c.bottom) / 2, button: 2 }));
    await wait(40);
    const synItem = [...document.querySelectorAll(".context-menu .cm-item")].find((b) => b.firstElementChild.textContent === "Synonyms");
    synItem?.click();
    // (the Mac's dictionary can take a while when the computer is busy)
    const listed = await until(() => document.querySelector(".cm-child .cm-item:not([aria-disabled])"), 10000);
    const labels = [...document.querySelectorAll(".cm-child .cm-item")].map((b) => b.firstElementChild.textContent);
    // ("has increased": participles, "risen", "grown", "enlarged"…, not "rose" or "enlarge")
    const form = labels.includes("risen") && labels.includes("grown") && !labels.includes("rose") && labels.includes("Thesaurus…");
    const pick = labels.includes("risen") ? "risen" : labels[0];
    [...document.querySelectorAll(".cm-child .cm-item")].find((b) => b.firstElementChild.textContent === pick)?.click();
    await wait(30);
    const replaced = v.state.doc.textContent.includes(`Expression has ${pick} by half.`) && !document.querySelector(".context-menu");
    // ⇧F7: the pane, for the word at the cursor
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, start + 17)));
    v.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "F7", shiftKey: true, bubbles: true, cancelable: true }));
    const pane = document.getElementById("thesaurus");
    const opened = await until(() => pane.querySelector(".th-sense")) && getComputedStyle(pane).display !== "none"
      && pane.querySelector(".th-word").value === pick;
    const usage = await until(() => pane.querySelectorAll(".th-row").length >= 2) && /has ___ by/.test(pane.querySelector(".th-context").textContent);
    const vocab = await until(() => pane.querySelector(".th-term"));
    const chip = pane.querySelector(".th-meanings .th-syn");
    const chosen = chip ? chip.dataset.text : "";
    chip?.click();
    await wait(30);
    const used = !!chosen && v.state.doc.textContent.includes(`Expression has ${chosen} by half.`);
    pane.querySelector(".th-eg")?.click();
    const examples = await until(() => pane.querySelector(".th-example"));
    app.run("thesaurus");
    const closed = getComputedStyle(pane).display === "none";
    app.dirty = false;
    const got = { listed, form, replaced, opened, usage: !!usage, vocab: !!vocab, used, examples: !!examples, closed };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, labels, chosen, text: v.state.doc.textContent });
  });

  await check("UC Davis dissertation: File ▸ New starts with its front matter and chapters; numbers by chapter; its details; alt text; it typesets", async () => {
    app.dirty = false;
    app.prefs.last_journal = "ucdavis_dissertation";
    await app.newDocument(true);
    const heads = [];
    v.state.doc.forEach((n) => { if (n.type === N.heading) heads.push(`${n.attrs.unnumbered ? "-" : "#"}${n.textContent}`); });
    const tocs = [];
    v.state.doc.forEach((n) => { if (n.type === N.toc) tocs.push(n.attrs.kind); });
    const started = heads.join("|") === "-Dedication|-Acknowledgments|#Introduction|#Title of the First Study|#Conclusions"
      && tocs.join(",") === "contents,figures,tables" && app.journal().thesis && document.body.classList.contains("thesis");
    // A figure in Chapter 2: numbered 2.1; its alt text
    const info = await call("selftest_figure", app.docId);
    let ch2 = null;
    v.state.doc.forEach((n, pos) => { if (ch2 === null && n.type === N.heading && n.textContent === "Title of the First Study") ch2 = pos + n.nodeSize; });
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(ch2 + 1))));
    cmd.insertFigure(info)(v.state, v.dispatch);
    await wait(150);
    const figEl = [...document.querySelectorAll(".prose-figure")].pop();
    const numbered = (figEl.style.getPropertyValue("--label") || figEl.querySelector(".figure-caption")?.style.getPropertyValue("--label") || "").includes("2.1")
      || figEl.outerHTML.includes("Figure 2.1") || labels.nums.fig.get(findNode(N.figure).n.attrs.id) === "2.1";
    const chapterLabel = getComputedStyle([...v.dom.querySelectorAll("h2")].find((h) => h.textContent === "Introduction"), "::before").content.includes("Chapter");
    const addAlt = figEl.querySelector(".figure-alt-missing");
    addAlt?.click();
    let dlg = await settleDialog();
    dlg.querySelector(".alt-text").value = "A grey box standing in for a figure.";
    dlg.querySelector(".dialog-buttons button.primary").click();
    await wait(60);
    const alt = findNode(N.figure).n.attrs.alt === "A grey box standing in for a figure.";
    // Document Info: the dissertation's details
    app.run("docInfo");
    dlg = await settleDialog();
    const asked = !!dlg.querySelector(".thesis-info");
    dlg.querySelector(".name").value = "Test Student";
    dlg.querySelector(".major").value = "Plant Biology";
    dlg.querySelector(".year").value = "2027";
    const members = dlg.querySelectorAll(".member");
    members[0].value = "Chair Person"; members[1].value = "Member One"; members[2].value = "Member Two";
    dlg.querySelector(".dialog-buttons button.primary").click();
    await wait(60);
    const t = app.meta.thesis || {};
    const details = t.name === "Test Student" && t.major === "Plant Biology" && t.committee.length === 3 && t.committee[0].chair === true;
    await app.render();
    const rendered = !(app.statusParts.render && app.statusParts.render.error) && app.pageCount >= 8;
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const got = { started, numbered, chapterLabel, alt, asked, details, rendered };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, heads, tocs, pages: app.pageCount, err: app.statusParts.render && app.statusParts.render.text });
  });

  await check("The reference list starts a new page of the typeset pages, its heading first there; the page count, Print Layout's sheets and each heading's page agree; nothing cited: no extra page", async () => {
    app.dirty = false;
    app.prefs.last_journal = "general";
    await app.newDocument(true);
    app.references = [{ id: "smith2020", type: "article-journal", title: "Light shapes the leaves of a shoot", author: [{ family: "Smith", given: "Ann" }], issued: { "date-parts": [[2020]] }, "container-title": "Plant Cell" }];
    const t = (x) => schema.text(x);
    const body = (cited) => [N.title.create(null, t("Roots in shade")), N.heading.create({ level: 1 }, t("Introduction")),
      N.paragraph.create(null, cited ? [t("Shaded roots branch less "), N.citation.create({ keys: ["smith2020"] }), t(".")] : t("Shaded roots branch less.")),
      N.heading.create({ level: 1 }, t("References")), N.heading.create({ level: 1 }, t("Supplementary Information")), N.paragraph.create(null, t("After the list."))];
    const headAt = (name) => { let at = null; v.state.doc.forEach((n, pos) => { if (at === null && n.type === N.heading && n.textContent === name) at = pos; }); return at; };
    const shown = async (cited) => {
      v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, body(cited)));
      await app.refreshBibliography(true);
      await settle();
      const refs = headAt("References"), starts = pagesKey.getState(v.state).starts;
      return { pages: app.pageCount, model: (app.lastRender && app.lastRender.pages || []).length, sheets: document.querySelectorAll(".pb").length,
        refsPage: pageAt(v.state, refs + 1), introPage: pageAt(v.state, headAt("Introduction") + 1), afterPage: pageAt(v.state, headAt("Supplementary Information") + 1),
        startsAtRefs: starts.some((s) => s.page > 1 && s.pos != null && s.pos >= refs && s.pos <= refs + 1),
        err: !!(app.statusParts.render && app.statusParts.render.error) };
    };
    // (cited: the list on page 2 under its heading, what follows it after it on that page)
    const a = await shown(true);
    const withList = !a.err && a.pages === 2 && a.model === 2 && a.sheets === 1 && a.introPage === 1 && a.refsPage === 2 && a.startsAtRefs && a.afterPage === 2;
    // (nothing cited: no list, so no break, all on one page)
    const b = await shown(false);
    const without = !b.err && b.pages === 1 && b.model === 1 && b.sheets === 0 && b.refsPage === 1;
    app.prefs.last_journal = "nature";
    app.dirty = false;
    return (withList && without) || JSON.stringify({ a, b });
  });

  await check("Typed figure references: “Figure 1” becomes a live reference as you type (Nature’s Fig. 1); Backspace straight after puts the typing back; one not placed in Nature’s form; the switch turns it off", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    cmd.insertFigure(info)(v.state, v.dispatch);
    const figId = findNode(N.figure).n.attrs.id;
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create()));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    const type = (text) => {
      for (const ch of text) {
        const at = v.state.selection.from;
        if (!v.someProp("handleTextInput", (f) => f(v, at, at, ch))) v.dispatch(v.state.tr.insertText(ch, at, at));
      }
    };
    const read = () => { let s = ""; v.state.doc.lastChild.forEach((c) => { s += c.isText ? c.text : c.type === N.xref ? `[${c.attrs.target === figId ? "fig" : c.attrs.target} ${c.attrs.form}]` : "?"; }); return s; };
    type("As Figure 1 shows");
    await wait(120);
    const linked = read() === "As [fig label] shows";
    const shown = [...v.dom.querySelectorAll("span.xref")].some((x) => x.textContent === "Fig. 1");
    type(", see Figure 1)");
    await wait(10);
    v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace" })));
    const putBack = read().endsWith(", see Figure 1)");
    type(" and Figure 9.");
    await wait(10);
    const unplaced = read().endsWith(" and Fig. 9.");
    app.prefs.figrefs = false;
    type(" Figure 9 ");
    await wait(10);
    const off = read().endsWith(" Figure 9 ");
    app.prefs.figrefs = true;
    app.dirty = false;
    const got = { linked, shown, putBack, unplaced, off };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, text: read() });
  });

  await check("Figure references link themselves: a plain “Fig. 2b” once Figure 2 is placed (one ⌘Z takes it back), on opening a document, and on Enter straight after a typed “Figure 1”; a paste whose picture arrives late keeps its reference", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    // (timers in the hidden self-test window can run a second late: wait for the result, not a time)
    const until = async (ok, ms = 4000) => { for (let i = 0; i < ms / 50 && !ok(); i++) await wait(50); return ok(); };
    const paraWith = (start) => { let f = null; v.state.doc.descendants((n) => { if (!f && n.type === N.paragraph && n.textContent.startsWith(start)) f = n; return !f; }); return f; };
    const targets = (start) => { const p = paraWith(start), out = []; if (p) p.forEach((c) => { if (c.type === N.xref) out.push(c.attrs.target); }); return out; };
    const info = await call("selftest_figure", app.docId);
    const figNode = (id) => N.figure.create({ id, asset: info.asset, page: 1, width: info.width, height: info.height }, N.figcaption.create(null, schema.text("A figure.")));
    // 1. Figure 1 placed: "Fig. 1" linked; then Figure 2 (Insert ▸ Figure): "Fig. 2b" linked too
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Links")),
      N.paragraph.create(null, schema.text("Depth (Fig. 2b) and leaves (Fig. 1).")), figNode("fig-w5one")]));
    r.first = await until(() => targets("Depth").join() === "fig-w5one");
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    cmd.insertFigure(info)(v.state, v.dispatch);
    let second = null;
    v.state.doc.descendants((n) => { if (n.type === N.figure && n.attrs.id !== "fig-w5one") second = n.attrs.id; return true; });
    r.inserted = await until(() => targets("Depth").join() === `${second},fig-w5one`);
    r.shown = [...v.dom.querySelectorAll("span.xref")].some((x) => x.textContent === "Fig. 2b");
    undo(v.state, v.dispatch);
    await wait(150);
    r.undone = targets("Depth").join() === "fig-w5one" && paraWith("Depth").textContent.startsWith("Depth (Fig. 2b)");
    // 2. Enter straight after a typed "Figure 1"
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create()));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    for (const ch of "As Figure 1") {
      const at = v.state.selection.from;
      if (!v.someProp("handleTextInput", (f) => f(v, at, at, ch))) v.dispatch(v.state.tr.insertText(ch, at, at));
      await Promise.resolve();
    }
    v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Enter", keyCode: 13 })));
    r.enter = await until(() => targets("As").join() === "fig-w5one", 1000) && v.state.selection.$from.parent.content.size === 0;
    // 3. Opening a document whose mention is text (saved with the switch off): linked, not marked as changed
    app.prefs.figrefs = false;
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Opened")),
      N.paragraph.create(null, schema.text("Leaves (Figure 1) curl.")), figNode("fig-w5open")]));
    app.path = `${dir}/w5-links.prose`;
    await app.save(false);
    app.prefs.figrefs = true;
    await app.openPath(`${dir}/w5-links.prose`);
    r.opened = targets("Leaves").join() === "fig-w5open" && !app.dirty;
    // 4. A paste whose picture arrives after the paste's references were linked (to its placeholder)
    app.dirty = false;
    await app.newDocument(true);
    const c = document.createElement("canvas");
    c.width = 240; c.height = 160;
    c.getContext("2d").fillRect(20, 20, 200, 120);
    const fill = app.fillPastedPictures;
    const toPlaceholder = () => { let x = false; v.state.doc.descendants((n) => { if (n.type === N.xref && n.attrs.target.startsWith("paste-")) x = true; return !x; }); return x; };
    app.fillPastedPictures = async function (...a) { r.raced = await until(toPlaceholder); return fill.apply(this, a); };
    try {
      v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
      app.lastPaste = null;
      v.pasteHTML(WORD_FIGREF_HTML.replaceAll("DATA_URI", c.toDataURL("image/png")));
      const pasted = app.lastPaste;
      app.lastPaste = null;
      if (pasted) await app.afterPaste(pasted);
    } finally { app.fillPastedPictures = fill; }
    const pfig = findNode(N.figure);
    r.paste = !!pfig && pfig.n.attrs.id.startsWith("fig-") && targets("Leaves turn yellow").join() === pfig.n.attrs.id;
    // (its label redrawn once the numbers are counted again, a moment later)
    const labelsNow = () => [...v.dom.querySelectorAll("span.xref")].map((x) => x.textContent);
    r.pasteShown = await until(() => labelsNow().join() === "Fig. 1");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, labels: labelsNow() });
  });

  await check("A deleted figure’s references show ?? (not the figure that renumbered into its number), in the session and after saving and opening again, Check offering Point Them…; a figure put in where it was takes them at once, for good on the next open", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    const until = async (ok, ms = 4000) => { for (let i = 0; i < ms / 50 && !ok(); i++) await wait(50); return ok(); };
    const info = await call("selftest_figure", app.docId);
    const figNode = (id) => N.figure.create({ id, asset: info.asset, page: 1, width: info.width, height: info.height }, N.figcaption.create(null, schema.text("A figure.")));
    const t = (x) => schema.text(x);
    const figAt = (id) => { let at = null; v.state.doc.descendants((n, pos) => { if (at === null && n.type === N.figure && n.attrs.id === id) at = pos; return at === null; }); return at; };
    const targets = () => { const out = []; v.state.doc.descendants((n) => { if (n.type === N.xref) out.push(n.attrs.target); return true; }); return out.join(); };
    const shown = () => [...v.dom.querySelectorAll("span.xref")].map((x) => x.textContent).join("|");
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Lost references")),
      N.paragraph.create(null, [t("Leaves ("), N.xref.create({ target: "fig-fr2b" }), t("b) and roots ("), N.xref.create({ target: "fig-fr2c" }), t(").")]),
      figNode("fig-fr2a"), figNode("fig-fr2b"), figNode("fig-fr2c")]));
    await wait(200);
    // 1. Fig. 2 deleted as you would (selected, Delete, the dialog's Delete): ??, not the old Fig. 3 that's Fig. 2 now
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, figAt("fig-fr2b"))));
    v.dispatch(v.state.tr.deleteSelection());
    const dlg = await settleDialog();
    r.dialog = !!dlg && /\?\? until a figure is put in its place/.test(dlg.textContent);
    [...(dlg ? dlg.querySelectorAll(".dialog-buttons button") : [])].find((b) => b.textContent === "Delete")?.click();
    r.deleted = await until(() => figAt("fig-fr2b") === null);
    r.session = await until(() => shown() === "Fig. ??b|Fig. 2");
    // 2. Saved and opened again: still to the deleted figure, Check offering Point Them…
    const path = `${dir}/figrefs2-lost.prose`;
    app.path = path;
    await app.save(false);
    await app.openPath(path);
    r.reopened = targets() === "fig-fr2b,fig-fr2c" && !app.dirty && await until(() => shown() === "Fig. ??b|Fig. 2");
    r.check = app.checkIssues().some((x) => x.fix && x.fix.key === "repointRefs");
    // 3. A figure put in where Fig. 2 was: shown at once; saved and opened again, pointed at it for good
    v.dispatch(v.state.tr.insert(figAt("fig-fr2a") + v.state.doc.nodeAt(figAt("fig-fr2a")).nodeSize, figNode("fig-fr2new")));
    r.taken = await until(() => shown() === "Fig. 2b|Fig. 3");
    await app.save(false);
    await app.openPath(path);
    r.replaced = targets() === "fig-fr2new,fig-fr2c";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, targets: targets(), shown: shown() });
  });

  await check("Switching Nature → Cell: panels in Cell’s way, Fig. 1b–d becomes Figures 1B–1D with both numbers live", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    cmd.insertFigure(info)(v.state, v.dispatch);
    const figId = findNode(N.figure).n.attrs.id;
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create(null, schema.text("Trees branch (Fig. 1b–d)."))));
    // (each switch's list: Apply, as you'd press it)
    const switchTo = async (key) => {
      const done = app.changeJournal(key);
      const dlg = await settleDialog(done);
      if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
      await done;
      await wait(150);
    };
    let para = null;
    const read = () => { let s = ""; v.state.doc.descendants((n) => { if (n.type === N.paragraph && n.textContent.startsWith("Trees branch")) para = n; return !para; }); para.forEach((c0) => writtenOut(c0).forEach((c) => { s += c.isText ? c.text : c.type === N.xref ? `[${c.attrs.target === figId ? "fig" : c.attrs.target} ${c.attrs.form}]` : "?"; })); para = null; return s; };
    await switchTo("cell");
    const linked = read() === "Trees branch ([fig plural]B–[fig number]D).";
    const shown = [...v.dom.querySelectorAll("span.xref")].map((x) => x.textContent).join("|") === "Figures 1B–1D";
    await switchTo("nature");
    const back = read() === "Trees branch ([fig label]b–d).";
    app.dirty = false;
    const got = { linked, shown, back };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, text: read(), labels: [...v.dom.querySelectorAll("span.xref")].map((x) => x.textContent) });
  });

  await check("A figure reference’s panel letters are part of its link: typing “Fig. 1b” makes one cross-reference reading Fig. 1b; switching Nature → Cell it reads Figure 1B; ⌘-click goes to it and flashes panel b’s label in the legend", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    const until = async (ok, ms = 4000) => { for (let i = 0; i < ms / 50 && !ok(); i++) await wait(50); return ok(); };
    const info = await call("selftest_figure", app.docId);
    const t = (x) => schema.text(x);
    const legend = N.figcaption.create(null, [t("Trees. "), N.panel_label.create({ letters: "a" }), t(" Height. "), N.panel_label.create({ letters: "b" }), t(" Width.")]);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Panel links")), N.paragraph.create(),
      N.figure.create({ id: "fig-prefs1", asset: info.asset, page: 1, width: info.width, height: info.height, panels: "a,b" }, legend)]));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, v.state.doc.child(0).nodeSize + 1)));
    for (const ch of "As Fig. 1b shows") {
      const at = v.state.selection.from;
      if (!v.someProp("handleTextInput", (f) => f(v, at, at, ch))) v.dispatch(v.state.tr.insertText(ch, at, at));
      await Promise.resolve();
    }
    const para = () => v.state.doc.child(1);
    const refAt = () => { let at = null; para().forEach((c, off) => { if (at === null && c.type === N.xref) at = v.state.doc.child(0).nodeSize + 1 + off; }); return at; };
    const spans = () => [...v.dom.querySelectorAll("span.xref")].map((x) => x.textContent);
    r.one = await until(() => para().childCount === 3 && para().child(1).type === N.xref && para().child(1).attrs.panels === "b" && para().textContent === "As  shows");
    r.shown = await until(() => spans().join("|") === "Fig. 1b");
    // Switching to Cell: the letters with it, in Cell's way
    const done = app.changeJournal("cell");
    const dlg = await settleDialog(done);
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    await done;
    r.cell = await until(() => spans().join("|") === "Figure 1B") && para().child(1).attrs.panels === "B";
    // ⌘-click (Ctrl-click off the Mac): panel b's label in the legend flashed, the cursor there
    const mac = /Mac/.test(navigator.platform || "");
    r.followed = app.followXref(refAt(), { metaKey: mac, ctrlKey: !mac, shiftKey: false, altKey: false }) === true;
    r.flash = await until(() => { const f = v.dom.querySelector(".panel-flash"); return !!f && f.dataset.panel === "b"; }, 1000);
    const $s = v.state.selection.$from;
    r.cursor = $s.parent.type === N.figcaption && v.state.doc.nodeAt(v.state.selection.from)?.attrs.letters === "b";
    // Saved as before: the letter written after the reference
    const saved = JSON.stringify(docToPandoc(v.state.doc, {}).blocks[0]);
    r.saved = /"citationId":"fig-prefs1".*?\{"t":"Str","c":"B"\}/.test(saved);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, spans: spans(), text: para().toString() });
  });

  await check("Working in a linked reference’s parentheses: the cursor stays where the typing is, words stay words; Backspace edits “Extended Data Fig. 4” in place and 5 typed links it again; right-click changes its figure and panels or removes its link; words added after a legend’s bold panel letter aren’t bold", async () => {
    app.prefs.last_journal = "biorxiv_house";
    app.dirty = false;
    await app.newDocument(true);
    const r = {}, seen = {};
    const until = async (ok, ms = 4000) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await wait(50); return ok(); };
    const info = await call("selftest_figure", app.docId);
    const t = (x, bold) => schema.text(x, bold ? [schema.marks.strong.create()] : []);
    const fig = (id, part) => N.figure.create({ id, asset: info.asset, page: 1, width: info.width, height: info.height, panels: "a,b,c", ...(part ? { part } : {}) },
      N.figcaption.create(null, [t("Trees. "), t("(a)", true), t(" ", true), t("Height. "), t("(b)", true), t(" ", true), t("Width.")]));
    const x = (target, panels) => N.xref.create({ target, form: "label", panels });
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Parentheses")),
      N.paragraph.create(null, [t("One ("), x("fig-pe1", "a"), t(") two ("), x("fig-pe2", "b"), t(") three ("), x("fig-pe4", "c"), t(").")]),
      fig("fig-pe1"), fig("fig-pe2"), ...[3, 4, 5].map((n) => fig(`fig-pe${n}`, "extended"))]));
    const para = () => v.state.doc.child(1), start = () => v.state.doc.child(0).nodeSize + 1;
    const spans = () => [...v.dom.querySelectorAll("span.xref")].map((e) => e.textContent).join("|");
    const read = () => { let s = ""; para().forEach((c) => { s += c.isText ? c.text : "[]"; }); return s; };
    const near = () => { const $f = v.state.selection.$from; return $f.parent.textBetween($f.parentOffset, Math.min($f.parent.content.size, $f.parentOffset + 7), "", "~"); };
    // (the cursor after the nth reference; typing and Backspace as ProseMirror gives them to the plugins)
    const refAt = (n) => { let at = null, k = 0; para().forEach((c, off) => { if (c.type === N.xref && ++k === n) at = start() + off; }); return at; };
    const go = async (at) => { v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at))); await wait(10); };
    const type = async (text) => {
      for (const ch of text) {
        const { from, to } = v.state.selection;
        if (!v.someProp("handleTextInput", (f) => f(v, from, to, ch))) v.dispatch(v.state.tr.insertText(ch, from, to));
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
      }
    };
    const back = () => v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace", keyCode: 8 })));
    r.shown = await until(() => spans() === "Fig. 1a|Fig. 2b|Extended Data Fig. 2c");
    // 1. Typing after the second of three references
    await go(refAt(2) + 1);
    await type(", see also Fig. 1b, c and text");
    r.typed = read() === "One ([]) two ([], see also [] and text) three ([]).";
    r.cursor = near() === ") three";
    seen.typed = [read(), near()];
    // 2. Backspace: the letter, then the number; another number typed, and the cursor taken away
    await go(refAt(4) + 1);
    r.peeled = back() && await until(() => /Extended Data Fig\. 2$/.test(spans()));
    r.back = back() && read().endsWith("(Extended Data Fig. ).") && await until(() => !!v.dom.querySelector(".xref-editing"));
    await type("3");
    await go(start());
    r.relinked = await until(() => /Extended Data Fig\. 3$/.test(spans())) && v.state.doc.nodeAt(refAt(4)).attrs.target === "fig-pe5";
    // (a number with no figure: marked, not linked)
    await go(refAt(4) + 1);
    back();
    await type("9");
    await go(start());
    r.none = await until(() => /^There’s no Extended Data Fig\. 9/.test(v.dom.querySelector(".xref-none")?.title || "")) && refAt(4) === null;
    await go(start() + para().content.size - 2);
    v.dispatch(v.state.tr.delete(v.state.selection.from - 1, v.state.selection.from));
    await type("1");
    await go(start());
    r.corrected = await until(() => /Extended Data Fig\. 1$/.test(spans())) && !v.dom.querySelector(".xref-none");
    // 3. The right-click menu
    const menu = async (n, label) => {
      const el = v.nodeDOM(refAt(n)), b = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.left + b.width / 2, clientY: b.top + b.height / 2 }));
      await wait(30);
      const items = [...document.querySelectorAll(".context-menu .cm-item")];
      seen.menu = items.map((i) => i.textContent);
      const it = items.find((i) => i.textContent === label);
      if (it) it.click(); else app.contextMenu.close();
      return !!it;
    };
    const press = (dlg, label) => [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === label)?.click();
    let dlg = await menu(4, "Change Figure…") && await settleDialog();
    seen.figures = dlg ? [...dlg.querySelectorAll(".xref-group")].map((g) => g.textContent) : null;
    if (dlg) { dlg.querySelector('input[value="fig-pe4"]').click(); press(dlg, "Change"); }
    r.figure = await until(() => /Extended Data Fig\. 2$/.test(spans()));
    dlg = await menu(4, "Change Panels…") && await settleDialog();
    if (dlg) { dlg.querySelector(".ref-panels").value = "A, B"; press(dlg, "Change"); }
    r.panels = await until(() => /Extended Data Fig\. 2a,b$/.test(spans()));
    r.unlink = await menu(4, "Remove Link") && await until(() => refAt(4) === null) && read().endsWith("(Extended Data Fig. 2a,b).");
    app.linkFigureRefs("figures");
    await wait(30);
    r.unlinked = refAt(4) === null;
    // 4. In the legend, typed in the page itself after “(a) ” and its bold space
    let cap = null;
    v.state.doc.descendants((n, p) => { if (cap === null && n.type === N.figcaption) cap = p; return cap === null; });
    v.focus();
    await go(cap + 1 + "Trees. (a) ".length);
    document.execCommand("insertText", false, "New words of ");
    await wait(60);
    const legend = v.state.doc.nodeAt(cap), bold = [];
    legend.forEach((c) => { if (c.isText && schema.marks.strong.isInSet(c.marks)) bold.push(c.text); });
    seen.legend = [legend.textContent, bold];
    r.legend = legend.textContent === "Trees. (a) New words of Height. (b) Width." && !bold.join("").includes("New");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, spans: spans(), text: read(), ...seen });
  });

  // Table and equation references edited in place (selftest-refs.js)
  await refChecks({ check, app, wait, settleDialog });

  await check("Following a figure reference as he has the window (Pages Beside with the pages shown, the default view; 119%, comments shown): a real plain click on “Fig. 1b” goes to panel b in the legend, the cursor at its label, its part of the legend lit up and scrolled into view; the typeset pages scroll to the figure and mark panel b’s part there; the figure with its legend in the middle of the text and of the pages; both still lit at 3 s and gone by 5 s; ⌘-click goes there too; a click just before or just after the reference puts the cursor there, a drag starting on it selects, the arrow keys step past it, Shift-click stretches the selection to it and a double-click opens its dialog, none of them following it; the same click with Typeset Pages beside Print Layout; its tooltip says Click to go to Fig. 1b, its pointer is a hand", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    await app.setView({ layout: "beside", pagesHidden: false, pagesFraction: 0.42, comments: true, markup: "all", navigation: false });
    app.zoomTo(1.19);
    const r = {}, seen = {};
    const until = async (ok, ms = 4000) => { for (let i = 0; i < ms / 50 && !ok(); i++) await wait(50); return ok(); };
    let span = await xrefJumpDoc(app);
    r.pages = app.preview.pages.length > 2;
    r.tooltip = span.title === "Click to go to Fig. 1b; double-click to choose what it refers to or change the panels";
    r.hand = getComputedStyle(span).cursor === "pointer" && getComputedStyle(span.querySelector(".xref-letters") || span).cursor === "pointer";
    seen.tooltip = span.title;
    const pane = app.preview.el;
    const xrefAt = () => { let at = null; v.state.doc.descendants((n, p) => { if (at === null && n.type === N.xref) at = p; return at === null; }); return at; };
    // (the text and the pages back at their tops, the reference in view)
    const toTop = async () => {
      await wait(400);
      app.scroller.scrollTop = 0;
      pane.scrollTop = 0;
      await wait(300);
      span = v.dom.querySelector("span.xref");
      return span.getBoundingClientRect();
    };
    const lit = () => !!v.dom.querySelector(".panel-flash") || !!pane.querySelector(".page-mark");
    const stayed = () => !lit() && app.scroller.scrollTop < 50 && pane.scrollTop < 50;
    const follow = async (label, command, timing = false) => {
      await toTop();
      const top0 = app.scroller.scrollTop, pane0 = pane.scrollTop;
      // (timing: when the highlight appears and goes, in the text and on the page, taken as the page
      // changes (MutationObserver), not by polling: a self-test window behind others has its timers
      // slowed to about once a second; and its fade, read from its CSS animation)
      const life = { text: {}, page: {} };
      const watch = (key, root, sel) => {
        const note = () => {
          const el = root.querySelector(sel), t = performance.now(), l = life[key];
          if (el && l.on == null) {
            l.on = t;
            const anim = el.getAnimations ? el.getAnimations() : [];
            l.fades = anim.map((a) => {
              const frames = a.effect.getKeyframes(), d = a.effect.getComputedTiming().duration;
              const hold = Math.max(...frames.filter((f) => f.offset < 1).map((f) => f.offset));
              return { name: a.animationName, ms: d, fullUntil: Math.round(hold * d) };
            });
          }
          if (!el && l.on != null && l.off == null) l.off = t;
        };
        const mo = new MutationObserver(note);
        mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
        return mo;
      };
      const observers = timing ? [watch("text", v.dom, ".panel-flash-label"), watch("page", pane, ".page-mark")] : [];
      seen[`${label}Click`] = await clickOn(span, command);
      const flashed = await until(() => v.dom.querySelector(".panel-flash-label")?.dataset.panel === "b", 3000);
      const sel = v.state.selection;
      const cursor = sel.empty && sel.$from.parent.type === N.figcaption && v.state.doc.nodeAt(sel.from)?.attrs.letters === "b";
      // (panel b's words lit, not panel a's or c's)
      const words = [...v.dom.querySelectorAll(".panel-flash")].map((e) => e.textContent).join("");
      const part = words.includes("Width of the birch trunks at breast height, in the second year.") && !words.includes("Leaves") && !words.includes("alder");
      const lb = v.dom.querySelector(".panel-flash-label")?.getBoundingClientRect(), sr = app.scroller.getBoundingClientRect();
      const inView = !!lb && app.scroller.scrollTop > top0 + 200 && lb.top >= sr.top && lb.bottom <= sr.bottom;
      // (the typeset pages: gone to the figure's page, panel b's lines marked, in view)
      const placed = await app.followedOnPages;
      await wait(900);   // (the pane's smooth scroll)
      await until(() => !placed || !placed.to || Math.abs(pane.scrollTop - placed.to.top) <= 1, 4000);
      const marks = [...pane.querySelectorAll(".page-mark")];
      const pr = pane.getBoundingClientRect();
      const onPage = marks.length > 0 && marks.every((m) => { const b = m.getBoundingClientRect(); return b.top >= pr.top && b.bottom <= pr.bottom && b.height > 2; });
      const page = marks[0]?.closest(".preview-page");
      const current = !!page && page.classList.contains("current") && Number(page.dataset.index) > 0;
      // (17 Nov 2026: the figure and its legend in the middle of the text and of the pages)
      let figAt = null;
      v.state.doc.descendants((n, q) => { if (figAt === null && n.type === N.figure) figAt = q; return figAt === null; });
      const inText = textPlace(app, figAt), inPages = placed ? pagePlace(app, placed) : null;
      const middle = centredAt(inText) && inText.shown && !!inPages && centredAt(inPages) && inPages.shown;
      seen[label] = { flashed, cursor, part, words, inView, placed, marks: marks.length, onPage, current, pane: [pane0, Math.round(pane.scrollTop)], text: [top0, Math.round(app.scroller.scrollTop)],
        middle, inText, inPages };
      let fade = true;
      if (timing) {
        // (17 Nov 2026: about 4 s, fading only near the end: still at full strength at 3 s, gone by 5 s)
        await until(() => life.text.off != null && life.page.off != null, 9000);
        for (const mo of observers) mo.disconnect();
        // (shown for at least 3 s and gone within 5 s; each fade held at full strength past 3 s and
        // over within 5 s)
        const ok = (l) => l.on != null && l.off != null && l.off - l.on >= 3000 && l.off - l.on <= 5000
          && l.fades.length > 0 && l.fades.every((f) => f.fullUntil >= 3000 && f.ms <= 5000);
        fade = ok(life.text) && ok(life.page);
        const show = (l) => ({ shownMs: l.on != null && l.off != null ? Math.round(l.off - l.on) : null, fades: l.fades });
        seen[`${label}Fade`] = { text: show(life.text), page: show(life.page) };
      }
      await until(() => !lit(), 6000);
      return flashed && cursor && part && inView && !!placed && placed.part && onPage && current && pane.scrollTop > pane0 && middle && fade;
    };
    // A plain click follows it (after the moment a double-click would take)
    r.beside = await follow("beside", false, true);
    // ⌘-click still does
    r.command = await follow("command", true);
    // On a slow machine the window is redrawn late: here not from the click until the marks have gone.
    // The pages stay where they were put, and once they and the text have been scrolled away from it, the
    // cursor still where the reference took it, they aren't scrolled back to its page (22 Dec 2026, once
    // on GitHub's Linux machine: they were, 4 s after a reference was followed)
    {
      const beside = app.beside;
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 1)));   // (from the first page, as the cursor began)
      await until(() => beside.marked === 1);
      beside.follow = () => {};
      let went;
      try { went = await follow("late", true); } finally { delete beside.follow; }
      await toTop();
      await wait(600);
      seen.lateAfter = { went, pane: Math.round(pane.scrollTop), text: Math.round(app.scroller.scrollTop) };
      r.late = went && stayed();
    }
    // A click just after the reference, and just before it: the cursor there, nothing followed
    let b = await toTop();
    const mid = b.top + b.height / 2;
    // (off the Mac the click is events made in the page, which don't move the browser's cursor: only
    // that it didn't follow the reference is checked there)
    const afterHow = await clickAt(b.right + 1, mid);
    await wait(1200);
    const after = v.state.selection;
    r.after = (afterHow === "events" || (after.empty && after.from === xrefAt() + 1)) && stayed();
    seen.after = { sel: after.toJSON(), at: xrefAt(), stayed: stayed() };
    b = await toTop();
    const beforeHow = await clickAt(b.left - 1, b.top + b.height / 2);
    await wait(1200);
    const before = v.state.selection;
    r.before = (beforeHow === "events" || (before.empty && before.from === xrefAt())) && stayed();
    seen.before = { sel: before.toJSON(), at: xrefAt(), stayed: stayed() };
    // (the control: a drag in the words after it selects them)
    b = await toTop();
    await clickAt(b.right + 30, b.top + b.height / 2, { to: [b.right + 120, b.top + b.height / 2] });
    await wait(600);
    seen.control = { sel: v.state.selection.toJSON(), dom: String(document.getSelection()) };
    // A drag starting on the reference: from it to where the mouse went selected, the reference
    // included, as a drag through text selects; nothing followed
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 1)));
    b = await toTop();
    await clickAt(b.left + b.width / 2, b.top + b.height / 2, { to: [b.right + 90, b.top + b.height / 2] });
    await wait(1200);
    const dragged = v.state.selection;
    r.drag = dragged.from === xrefAt() && dragged.to > xrefAt() + 3 && stayed() && String(document.getSelection()).startsWith("Fig. 1b shows");
    seen.drag = { sel: dragged.toJSON(), text: v.state.doc.textBetween(dragged.from, dragged.to, " ", "[ref]"), stayed: stayed(), dom: String(document.getSelection()) };
    // The arrow keys: from just before it, → selects it and → again puts the cursor after it, as before
    v.focus();
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, xrefAt())));
    const arrow = () => v.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", code: "ArrowRight", keyCode: 39, bubbles: true, cancelable: true }));
    arrow();
    const onIt = v.state.selection.node?.type === N.xref;
    arrow();
    await wait(1200);
    r.arrows = onIt && v.state.selection.empty && v.state.selection.from === xrefAt() + 1 && stayed();
    seen.arrows = { onIt, sel: v.state.selection.toJSON() };
    // Shift-click: the selection stretched to it, the reference included
    const paraStart = xrefAt() - 3;   // ("As " before it)
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, paraStart)));
    b = await toTop();
    await clickAt(b.left + b.width / 2, b.top + b.height / 2, { shift: true });
    await wait(1200);
    const shifted = v.state.selection;
    r.shift = shifted.anchor === paraStart && shifted.head === xrefAt() + 1 && stayed();
    seen.shift = { sel: shifted.toJSON(), at: xrefAt() };
    // A double-click: the cross-reference dialog, and nothing followed
    b = await toTop();
    const x2 = b.left + b.width / 2, y2 = b.top + b.height / 2;
    await clickAt(x2, y2);
    await clickAt(x2, y2, { clicks: 2 });
    const dlg = await settleDialog();
    await wait(1200);
    r.double = !!dlg && !!dlg.querySelector(".xref-picker") && stayed();
    seen.double = { dialog: !!dlg, picker: !!dlg?.querySelector(".xref-picker"), stayed: stayed() };
    if (dlg) {
      const cancel = [...dlg.querySelectorAll("button")].find((x) => /cancel/i.test(x.textContent)) || dlg.querySelector(".dialog-buttons button:not(.primary)");
      if (cancel) cancel.click();
      else dlg.close();
      await wait(300);
    }
    // Print Layout with Typeset Pages shown beside it
    await app.setView({ layout: "print", pages: true });
    app.zoomTo(1);
    await app.render();
    await wait(800);
    r.print = await follow("print", false);
    await app.setView({ layout: "beside", pagesHidden: false, pages: true });
    app.zoomTo(1);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, seen });
  });

  await check("Following a reference puts what it refers to in the middle of the view, in the text and in the typeset pages (17 Nov 2026), with real clicks in Pages Beside at 119%: a figure already on screen moves to the middle all the same; a figure pages away comes to the middle; a figure taller than the window has its top near the window’s top with the lit panel in view, or that panel in the middle (the pages zoomed in so it’s taller than their pane too); a table with its caption and an equation come to the middle; a heading goes near the top; the cursor’s own scrolling doesn’t undo it a second later", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    await app.setView({ layout: "beside", pagesHidden: false, pagesFraction: 0.42, comments: true, markup: "all", navigation: false });
    app.zoomTo(1.19);
    const { spans, at } = await xrefCentreDoc(app);
    const pane = app.preview.el, sc = app.scroller, r = {}, seen = {};
    const until = async (ok, ms = 4000) => { for (let i = 0; i < ms / 50 && !ok(); i++) await wait(50); return ok(); };
    const lit = () => !!v.dom.querySelector(".panel-flash") || !!pane.querySelector(".page-mark");
    // A real plain click on a reference where it is now (not scrolled to first); then where its item
    // went, once the pages' smooth scroll is over and again a second later (nothing undid it)
    const follow = async (id, { scroll = true } = {}) => {
      await until(() => !lit(), 6000);
      app.followedOnPages = null;
      const span = spans[id];
      if (scroll) { span.scrollIntoView({ block: "center" }); await wait(250); }
      // (the middle of its first line: a reference that breaks over two lines, as one may with another
      // system's fonts, has its bounding box's middle on neither)
      const b = span.getClientRects()[0] || span.getBoundingClientRect();
      const before = textPlace(app, at(id)), paneBefore = Math.round(pane.scrollTop);
      const x = b.left + b.width / 2, y = b.top + b.height / 2, under = document.elementFromPoint(x, y);
      seen[`${id}Click`] = await clickAt(x, y);
      if (!span.contains(under)) seen[`${id}Under`] = { at: [Math.round(x), Math.round(y)], el: under ? `${under.tagName}.${under.className}` : null, lines: span.getClientRects().length };
      const went = await until(() => !!app.followedOnPages && v.state.selection.from > at(id), 3000);
      // (the text at once, its panel still lit)
      const text = textPlace(app, at(id));
      const placed = await app.followedOnPages;
      // (the pages once their smooth scroll has got there; a self-test window's timers can be slow)
      await until(() => !placed || !placed.to || Math.abs(pane.scrollTop - placed.to.top) <= 1, 5000);
      await wait(200);
      const pages = placed ? pagePlace(app, placed) : null;
      await wait(1000);
      const later = textPlace(app, at(id)), pagesLater = placed ? pagePlace(app, placed) : null;
      const kept = Math.abs(later.top - text.top) <= 1 && !!pages && Math.abs(pagesLater.top - pages.top) <= 1;
      return { went, before, text, pages, placed: !!placed, kept, paneBefore, at: placed && { page: placed.page, box: placed.box, h: placed.h } };
    };
    // Figure 1 (Fig. 1c, the pages at their top, so far from it): to the middle of both
    sc.scrollTop = 0;
    pane.scrollTop = 0;
    await wait(300);
    const first = await follow("fig-ctr1");
    r.first = first.went && first.kept && centredAt(first.text) && first.text.shown && first.placed && centredAt(first.pages) && first.pages.shown && first.pages.marks;
    seen.first = first;
    // The same figure already on screen in both, low down (its bottom 12 px above the window's and the
    // pane's bottom), its reference in view above it: moved to the middle all the same
    await until(() => !lit(), 6000);
    const fr = v.nodeDOM(at("fig-ctr1")).getBoundingClientRect(), sr = sc.getBoundingClientRect();
    sc.scrollTop += Math.round(fr.bottom - (sr.top + sc.clientHeight - 12));
    if (first.at) {
      const now = pagePlace(app, first.at);
      pane.scrollTop += Math.round(now.off + now.h / 2 - now.view / 2 + 12);
    }
    await wait(400);
    const sb = spans["fig-ctr1"].getBoundingClientRect();
    seen.nearSetup = { refShown: sb.top >= sr.top && sb.bottom <= sr.top + sc.clientHeight, pages: first.at ? pagePlace(app, first.at) : null };
    const near = await follow("fig-ctr1", { scroll: false });
    const moved = Math.abs(near.text.top - near.before.top) > 20 && Math.abs(near.pages ? near.pages.top - near.paneBefore : 0) > 20;
    r.near = near.before.shown && seen.nearSetup.refShown && !!seen.nearSetup.pages && seen.nearSetup.pages.shown && near.went && near.kept && moved && centredAt(near.text) && near.text.shown && near.placed && centredAt(near.pages) && near.pages.shown;
    seen.near = near;
    // A figure taller than the window (Fig. 2d, the last panel): its top near the top with panel d's part
    // in view, or that part in the middle; the pages zoomed in so it's taller than their pane too
    app.preview.setZoom(4);
    await wait(800);
    const tall = await follow("fig-ctr2");
    r.tall = tall.went && tall.kept && tall.text.h > tall.text.view && tallRule(tall.text, 24, tall.text.lit, tall.text.litOff)
      && tall.placed && tall.pages.h > tall.pages.view && tallRule(tall.pages, 12, tall.pages.marks, tall.pages.markOff);
    seen.tall = tall;
    app.preview.setZoom(1);
    await wait(800);
    // A table with its caption, and an equation: to the middle
    const tbl = await follow("tbl-ctr1");
    r.table = tbl.went && tbl.kept && centredAt(tbl.text) && tbl.text.shown && tbl.placed && centredAt(tbl.pages) && tbl.pages.shown;
    seen.table = tbl;
    const eq = await follow("eq-ctr1");
    r.equation = eq.went && eq.kept && centredAt(eq.text) && eq.text.shown && eq.placed && centredAt(eq.pages) && eq.pages.shown;
    seen.equation = eq;
    // A heading: near the top (40 px under the window's top; the pages, 12 px under the pane's)
    const sec = await follow("sec-ctr1");
    r.heading = sec.went && sec.kept && (Math.abs(sec.text.gap - 40) <= 4 || sec.text.end) && sec.placed && (Math.abs(sec.pages.gap - 12) <= 4 || sec.pages.end);
    seen.heading = sec;
    await until(() => !lit(), 6000);
    app.zoomTo(1);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, seen });
  });

  await check("Switching Nature → PLOS → Cell → Nature: a supplementary figure’s panel letters follow too (PLOS’s S1B and S1C Fig, Cell’s Figures S1B and S1C), the main figure after it stays Figure 2, the 2 after it stays text; back in Nature, b,c", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    const figNode = (id) => N.figure.create({ id, asset: info.asset, page: 1, width: info.width, height: info.height }, N.figcaption.create(null, schema.text("A figure.")));
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Supplementary letters")),
      N.paragraph.create(null, [t("Leaves ("), N.xref.create({ target: "sfig-fr2s", form: "label" }), t("b,c and 2) curl ("), N.xref.create({ target: "fig-fr2b", form: "label" }), t("b).")]),
      figNode("fig-fr2a"), figNode("fig-fr2b"), N.supplement.create(null, [figNode("sfig-fr2s")])]));
    const switchTo = async (key) => {
      const done = app.changeJournal(key);
      const dlg = await settleDialog(done);
      if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
      await done;
      await wait(150);
    };
    const read = () => { let p = null, s = ""; v.state.doc.descendants((n) => { if (!p && n.type === N.paragraph && n.textContent.startsWith("Leaves")) p = n; return !p; }); p.forEach((c0) => writtenOut(c0).forEach((c) => { s += c.isText ? c.text : c.type === N.xref ? `[${c.attrs.target}]` : "?"; })); return s; };
    // (as it reads on the screen, cross-references' labels and all)
    const labels = () => [...v.dom.querySelectorAll("p")].find((p) => p.textContent.startsWith("Leaves"))?.textContent.replace(/\s+/g, " ");
    const r = {}, seen = {};
    await switchTo("plos_genetics");
    seen.plos = [read(), labels()];
    r.plos = read() === "Leaves ([sfig-fr2s]B and [sfig-fr2s]C Fig and 2) curl ([fig-fr2b]B)." && labels() === "Leaves (S1B and S1C Fig and 2) curl (Fig 2B).";
    await switchTo("cell");
    seen.cell = [read(), labels()];
    r.cell = read() === "Leaves ([sfig-fr2s]B and [sfig-fr2s]C and 2) curl ([fig-fr2b]B)." && labels() === "Leaves (Figures S1B and S1C and 2) curl (Figure 2B).";
    await switchTo("nature");
    seen.nature = [read(), labels()];
    r.back = read() === "Leaves ([sfig-fr2s]b,c and 2) curl ([fig-fr2b]b).";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, seen });
  });

  await check("Switching bioRxiv → Nature: one Apply takes out the typed author lines, puts the abstract in its box and the figure references in Nature’s form", async () => {
    app.prefs.last_journal = "biorxiv_house";
    app.dirty = false;
    await app.newDocument(true);
    app.meta.authors = [{ given: "First", family: "Author", affiliation: "1", corresponding: false }];
    app.meta.affiliations = [{ id: "1", name: "Department of Botany, Example University" }];
    const info = await call("selftest_figure", app.docId);
    // (a reference typed as plain text, and its figure)
    let intro = null;
    v.state.doc.forEach((n, pos) => { if (!intro && n.type === N.heading && n.textContent === "Introduction") intro = pos + n.nodeSize; });
    const para = v.state.doc.nodeAt(intro);
    v.dispatch(v.state.tr.replaceWith(intro, intro + para.nodeSize, N.paragraph.create(null, schema.text("Trees branch (Figure 1)."))));
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(intro + 1))));
    cmd.insertFigure(info)(v.state, v.dispatch);
    const figId = findNode(N.figure).n.attrs.id;
    const done = app.changeJournal("nature");
    const dlg = await settleDialog(done);
    const items = dlg ? [...dlg.querySelectorAll(".switch-item span")].map((x) => x.textContent) : [];
    // (the author block stays: Nature's title block prints what it shows, 6 Dec 2026)
    const listed = !items.some((t) => t.startsWith("Take out the author block under the title")) && items.some((t) => t.startsWith("Move the “Abstract” section"))
      && items.some((t) => /^Put the 2 typed figure references/.test(t));   // (ours, and the starter's "(Figure 1)")
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    await done;
    await wait(120);
    const doc = v.state.doc;
    const authorsGone = !doc.textContent.includes("Corresponding Author") && !doc.textContent.includes("Correspondence to");
    const boxed = doc.child(1).type === N.abstract && doc.child(1).textContent.includes("Write the abstract here");
    let section = false, xref = null;
    doc.descendants((n) => { if (n.type === N.heading && n.textContent === "Abstract") section = true; if (n.type === N.xref) xref = n; });
    const linked = !!xref && xref.attrs.target === figId && [...v.dom.querySelectorAll("span.xref")].some((x) => x.textContent === "Fig. 1");
    const journal = app.settings.journal === "nature";
    // Its sections: renamed, in Nature's order, the required ones added; the parts it doesn't use
    // greyed; its unheaded opening marked
    const heads = [];
    doc.forEach((n) => { if (n.type === N.heading && n.attrs.level === 1) heads.push(n.textContent); });
    const sectionItems = items.some((t) => t.startsWith("Rename")) && items.some((t) => t.startsWith("Put the sections in Nature’s order")) && items.some((t) => t.startsWith("Add what Nature requires"));
    const renamed = heads.includes("Methods") && heads.includes("Acknowledgements") && !heads.includes("Materials and Methods");
    const ordered = heads.indexOf("Discussion") < heads.indexOf("References") && heads.indexOf("References") < heads.indexOf("Methods");
    const added = heads.includes("Competing interests") && heads.includes("Additional information");
    await wait(50);
    const greyed = [...v.dom.querySelectorAll(".prose-unused-head")].some((e) => e.textContent.startsWith("Short summary"));
    const headless = [...v.dom.querySelectorAll(".prose-headless")].some((e) => e.textContent.startsWith("Introduction"));
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const got = { listed, authorsGone, boxed, noSection: !section, linked, journal, sectionItems, renamed, ordered, added, greyed, headless, blockKept: !!findBlock(doc) };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, items, heads });
  });

  await check("Authors typed under the title print once: left out of the pages and exports where the journal prints Document Info’s, kept where it prints the typed ones", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    app.meta.authors = [{ given: "Ana", family: "Lopez", affiliation: "1", corresponding: true }];
    const sup = (s) => schema.text(s, [schema.marks.superscript.create()]);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [
      N.title.create(null, schema.text("Roots in shade")),
      N.paragraph.create(null, [schema.text("Ana Lopez"), sup("1"), schema.text(", Li Wei"), sup("1")]),
      N.paragraph.create(null, [sup("1"), schema.text("Department of Examples, Sample University")]),
      N.heading.create({ level: 1 }, schema.text("Introduction")),
      N.paragraph.create(null, schema.text("Roots grew.")),
    ]));
    // (each word its own Str in what's sent)
    const sent = () => JSON.stringify(docToPandoc(v.state.doc, app.meta, app.pandocOpts(v.state.doc)).blocks);
    const has = (word) => sent().includes(`"${word}"`);
    const out = !has("Wei") && !has("Department") && has("grew.");
    const typedStays = v.state.doc.textContent.includes("Li Wei");
    app.checkPane.open();
    await wait(80);
    const noted = [...document.querySelectorAll("#check .ck-item p")].some((p) => p.textContent.startsWith("The authors are typed under the title too. The pages and exports leave those lines out"));
    app.checkPane.close();
    // In the editor: the lines greyed, the note under them; not greyed while they print (a journal
    // that prints the typed lines, or no authors in Document Info)
    const greyed = () => [...v.dom.querySelectorAll(".prose-unused")].filter((e) => /Wei|Department/.test(e.textContent)).length;
    const note = () => [...v.dom.querySelectorAll("[data-note]")].some((e) => e.getAttribute("data-note").startsWith("Not printed: Nature prints the authors from Document Info"));
    const shown = greyed() === 2 && note();
    app.setJournal("biorxiv_house");
    await wait(30);
    const kept = has("Wei") && has("Department") && greyed() === 0;
    app.setJournal("nature");
    await wait(30);
    const again = greyed() === 2;
    app.meta.authors = [];
    app.scheduleRender(0);
    await wait(30);
    const noInfo = has("Wei") && greyed() === 0;
    app.dirty = false;
    const got = { out, typedStays, noted, shown, kept, again, noInfo };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, sent: sent().slice(0, 300) });
  });
  await check("bioRxiv (house style): the authors under the title are made from Document Info: an author moved there (↑, or dragged) moves in the block, its numbers follow, ⌘Z takes it back; a click on the block opens Document Info at that author; typing over it only offers Document Info; the ORCID list isn't on the pages; typed lines become the block, with Undo", async () => {
    app.prefs.last_journal = "biorxiv_house";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    r.starter = !!findBlock(v.state.doc);
    app.meta.authors = [{ given: "Ana", family: "Lopez", affiliation: "1", corresponding: true, email: "ana@example.edu", orcid: "0000-0002-1825-0097" },
      { given: "Li", family: "Wei", affiliation: "2" }];
    app.meta.affiliations = [{ id: "1", name: "Department of Roots, Example University" }, { id: "2", name: "Department of Shoots, Example University" }];
    authorBlocks.refresh();
    const dom = () => v.dom.querySelector(".prose-author-block");
    const lineNow = () => (dom().querySelector(".ab-author") || {}).textContent || "";
    const affsNow = () => [...dom().querySelectorAll(".ab-affiliation")].map((p) => p.textContent);
    r.drawn = lineNow() === "Ana Lopez1*, & Li Wei2" && affsNow()[0] === "1Department of Roots, Example University";
    r.orcidList = /ORCIDs \(not printed\)/.test(dom().textContent) && /Li Wei: —/.test(dom().textContent);
    // A click on Li Wei: Document Info at Li Wei; ↑ moves Li Wei first; OK
    dom().querySelector('[data-author="1"]').click();
    let dlg = await settleDialog();
    r.focused = !!dlg && document.activeElement === dlg.querySelector('.author-card[data-orig="1"] .given');
    dlg.querySelector('.author-card[data-orig="1"] .up').click();
    r.badges = [...dlg.querySelectorAll(".affil .aff-num")].map((b) => b.textContent).join() === "2,1";
    dlg.querySelector(".dialog-buttons button.primary").click();
    await wait(60);
    r.moved = lineNow() === "Li Wei1, & Ana Lopez2*" && affsNow()[0] === "1Department of Shoots, Example University" && app.meta.authors[0].family === "Wei";
    // ⌘Z: Document Info, the block and the numbers as they were
    undo(v.state, v.dispatch);
    await wait(30);
    r.undone = app.meta.authors[0].family === "Lopez" && lineNow() === "Ana Lopez1*, & Li Wei2";
    // Dragged by its grip: Li Wei's card above Ana Lopez's
    app.documentInfo();
    dlg = await settleDialog();
    const cards = () => [...dlg.querySelectorAll(".author-card")];
    const grip = cards()[1].querySelector(".grip"), top = cards()[0].getBoundingClientRect();
    grip.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 5, clientY: grip.getBoundingClientRect().top + 2 }));
    window.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 5, clientY: top.top + 2 }));
    window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    r.dragged = cards()[0].querySelector(".family").value === "Wei";
    dlg.querySelector(".dialog-buttons button.primary").click();
    await wait(60);
    r.dragApplied = lineNow() === "Li Wei1, & Ana Lopez2*";
    // Typing over the block: nothing typed, Document Info offered
    const b = findBlock(v.state.doc);
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, b.pos)));
    const before = v.state.doc;
    const handled = v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "x" })));
    r.offered = !!handled && v.state.doc.eq(before) && !!document.querySelector(".author-note") && /Document Info/.test(document.querySelector(".author-note").textContent);
    document.querySelectorAll(".author-note").forEach((n) => n.remove());
    // On the pages: the authors, not the ORCID list
    await app.render();
    const lines = (await call("selftest_page_lines", app.docId, app.lastRender.rev, 0)).lines.map((l) => l.text).join(" ");
    r.printed = /Li Wei/.test(lines) && /Department of Shoots/.test(lines);
    r.noOrcids = !/0000-0002-1825-0097|ORCID/.test(lines);
    // Typed lines (an older document's): read into Document Info once, the block in their place, Undo puts them back
    const sp = (s) => schema.text(s, [schema.marks.superscript.create()]);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Roots in shade")),
      N.paragraph.create(null, [schema.text("Cy Diaz"), sp("2"), schema.text(", Ana Lopez"), sp("1*")]),
      N.paragraph.create(null, [sp("1"), schema.text("Department of Roots, Example University")]),
      N.paragraph.create(null, [sp("2"), schema.text("Department of Leaves, Example University")]),
      N.heading.create({ level: 1 }, schema.text("Introduction")), N.paragraph.create(null, schema.text("Roots grew."))]));
    await app.checkFix({ key: "liveAuthors" });
    await wait(30);
    const note = document.querySelector(".author-note");
    r.migrated = !!findBlock(v.state.doc) && lineNow() === "Cy Diaz1, & Ana Lopez2*" && !!note && /2 authors, 2 affiliations/.test(note.textContent);
    note.querySelector(".an-action").click();
    await wait(30);
    r.undoNote = !findBlock(v.state.doc) && v.state.doc.textContent.includes("Cy Diaz") && app.meta.authors.length === 2 && app.meta.authors[0].family === "Wei";
    app.prefs.last_journal = "nature";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, line: lineNow && dom() ? lineNow() : null, lines: lines.slice(0, 300) });
  });

  await check("bioRxiv (house style): the authors print straight after the title, before the abstract: a block that landed under the Abstract section moves back under the title (with Undo), and the pages print title, authors, abstract", async () => {
    app.prefs.last_journal = "biorxiv_house";
    app.dirty = false;
    await app.newDocument(true);
    app.meta.authors = [{ given: "Ana", family: "Lopez", affiliation: "1" }];
    app.meta.affiliations = [{ id: "1", name: "Department of Roots, Example University" }];
    // (his 22 Nov draft: the "Abstract" section first, the block under it)
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Roots in shade")),
      N.heading.create({ level: 1 }, schema.text("Abstract")), N.paragraph.create(null, schema.text("Abstractword roots grew.")),
      N.author_block.create(), N.heading.create({ level: 1 }, schema.text("Introduction")), N.paragraph.create(null, schema.text("Bodyword text."))]));
    authorBlocks.refresh();
    const r = { misplaced: !!blockMisplaced(v.state.doc) };
    await app.checkFix({ key: "placeAuthorBlock" });
    await wait(30);
    const note = document.querySelector(".author-note");
    r.moved = !blockMisplaced(v.state.doc) && v.state.doc.child(1).type === N.author_block && !!note && /back under the title/.test(note.textContent);
    note.querySelector(".an-action").click();
    await wait(30);
    r.undone = !!blockMisplaced(v.state.doc);
    document.querySelectorAll(".author-note").forEach((n) => n.remove());
    // (the pages put the authors first even so, as every export does)
    await app.render();
    const lines = (await call("selftest_page_lines", app.docId, app.lastRender.rev, 0)).lines.map((l) => l.text).join(" ");
    const at = (w) => lines.indexOf(w);
    r.printed = at("Roots in shade") >= 0 && at("Roots in shade") < at("Ana Lopez") && at("Ana Lopez") < at("Abstractword") && at("Abstractword") < at("Bodyword");
    app.prefs.last_journal = "nature";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, lines: lines.slice(0, 300) });
  });

  await check("bioRxiv (house style): under each heading the first paragraph is flush and every later one indented by a tab (0.5 in), in the typing view and on the pages; Nature's aren't", async () => {
    app.prefs.last_journal = "biorxiv_house";
    app.dirty = false;
    await app.newDocument(true);
    const para = (s) => N.paragraph.create(null, schema.text(s + " the trees grew through the season and were measured each week.".repeat(3)));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Indents")),
      N.heading.create({ level: 1 }, schema.text("Introduction")), para("Firstword"), para("Secondword"), N.math_display.create({ tex: "x^2" }), para("Thirdword"),
      N.heading.create({ level: 1 }, schema.text("Discussion")), para("Fourthword"), para("Fifthword")]));
    await wait(30);
    const indent = (w) => { const p = [...v.dom.querySelectorAll("p")].find((x) => x.textContent.startsWith(w)); return p ? parseFloat(getComputedStyle(p).textIndent) : NaN; };
    const tab = 0.5 * 96;   // (CSS px)
    const r = {};
    r.typing = indent("Firstword") === 0 && indent("Fourthword") === 0 && ["Secondword", "Thirdword", "Fifthword"].every((w) => Math.abs(indent(w) - tab) < 0.5);
    // (on the pages: each later paragraph's first word a tab in from the heading's left edge)
    await app.render();
    const lines = (await call("selftest_page_lines", app.docId, app.lastRender.rev, 0)).lines;
    const x = (w) => { const l = lines.find((k) => k.text.startsWith(w)); return l ? l.x : NaN; };
    const left = x("Introduction");
    r.pages = Math.abs(x("Firstword") - left) < 1 && Math.abs(x("Fourthword") - left) < 1 && ["Secondword", "Thirdword", "Fifthword"].every((w) => Math.abs(x(w) - left - 36) < 1.5);
    app.setJournal("nature");
    await wait(30);
    r.nature = indent("Secondword") === 0;
    app.prefs.last_journal = "nature";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, typing: ["Firstword", "Secondword", "Thirdword", "Fourthword", "Fifthword"].map(indent),
      pages: ["Introduction", "Firstword", "Secondword", "Thirdword", "Fourthword", "Fifthword"].map(x) });
  });

  await check("A word too long for a line (a URL, a DNA sequence, an accession) stays inside the page: in the title, a paragraph, a heading, a table cell and a legend, in the typing view and on the pages, one column and two", async () => {
    const SEQ = "ACGTTGCAAGCTTGCATGCCTGCAGGTCGACTCTAGAGGATCCCCGGGTACCGAGCTCGAATTCACTGGCCGTCGTTTTACAACGTCGTGACTGGG";
    const ID = "GCF_000001405.40_GRCh38.p14_genomic_annotation_release_110_reference_sequence";
    const URL = "https://www.ncbi.nlm.nih.gov/bioproject/PRJNA1234567/very_long_path_component_for_testing";
    const r = {};
    for (const key of ["nature", "biorxiv_house"]) {
      app.prefs.last_journal = key;
      app.dirty = false;
      await app.newDocument(true);
      const info = await call("selftest_figure", app.docId);
      const t = (x) => schema.text(x);
      const cell = (type, x) => type.create(null, N.paragraph.create(null, t(x)));
      const table = N.table_figure.create({ id: "tbl-long1" }, [N.table_caption.create(null, t(`Accessions ${ID}.`)),
        N.table.create(null, [N.table_row.create(null, [cell(N.table_header, "Tree"), cell(N.table_header, "Sequence"), cell(N.table_header, "Accession")]),
          N.table_row.create(null, [cell(N.table_cell, "alder"), cell(N.table_cell, SEQ), cell(N.table_cell, ID)])])]);
      v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t(`Long words ${SEQ.slice(0, 50)}`)),
        N.heading.create({ level: 1 }, t("Introduction")),
        N.paragraph.create(null, t(`The sequence ${SEQ} was read from ${URL} and filed as ${ID}. `.repeat(2))),
        N.heading.create({ level: 1 }, t(`Results ${SEQ.slice(0, 60)}`)), table,
        N.figure.create({ id: "fig-long1", asset: info.asset, page: 1, width: 80, height: 40 }, N.figcaption.create(null, t(`Growth. Reads of ${SEQ} at ${URL}.`))),
        N.heading.create({ level: 1 }, t("Discussion")), N.paragraph.create(null, t("The trees grew. ".repeat(30)))]));
      await wait(60);
      // (the typing view: nothing past the page's text edge)
      const page = v.dom.getBoundingClientRect(), padR = parseFloat(getComputedStyle(v.dom).paddingRight);
      const edge = page.right - padR + 1;
      const over = [...v.dom.querySelectorAll("p, h1, h2, h3, h4, td, th, figcaption, .long-word")].filter((e) => e.getBoundingClientRect().right > edge)
        .map((e) => e.textContent.slice(0, 30));
      r[`${key}Typing`] = over.length === 0 && v.dom.querySelectorAll(".long-word").length >= 6 || over.join(" | ");
      // (the pages: every line inside the text area)
      await app.render();
      const out = [];
      for (let i = 0; i < (app.preview.pages || []).length; i++) {
        const got = await call("selftest_page_lines", app.docId, app.lastRender.rev, i);
        // (right: about, the last character's left edge and 0.6 of its size; a word run off the page goes far past)
        // (only lines with a long word's piece in them: a justified line of short words can end in a full
        // stop that hangs a little past the edge by design, which the estimate overstates: Linux's fonts)
        for (const l of got.lines) if (l.right > got.textRight + 6 && /\S{16,}/.test(l.text)) out.push(`p${i + 1}: ${l.text.slice(0, 30)} (${Math.round(l.right - got.textRight)} pt)`);
      }
      r[`${key}Pages`] = out.length === 0 || out.join(" | ");
    }
    app.prefs.last_journal = "nature";
    app.dirty = false;
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("A comment ticked as To-do: tagged on its card and in the To-do List; Check for Submission lists it as an error, with Done; the Submission Package says it’s still open, with Show them, and can still be made; Done in the list closes it", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const shown = !!app.prefs.view?.comments;
    await app.setView({ comments: true });
    const first = v.state.doc.firstChild.type === N.title ? v.state.doc.firstChild.nodeSize : 0;
    app.rawDispatch(v.state.tr.replaceWith(first, v.state.doc.content.size, [N.heading.create({ level: 1 }, schema.text("Introduction")),
      N.paragraph.create(null, schema.text("Seedlings wilt by noon in the glasshouse."))]));
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("Seedlings")) at = pos; return at === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at, at + 9)));
    const r = {};
    // 1. Review ▸ New To-do: a comment on the words, ticked as a to-do
    app.run("newTodo");
    const id = app.comments.active;
    app.comments.post(id, "Check the watering times.");
    await wait(100);
    const card = () => document.querySelector(`.comment-card[data-id="${id}"]`);
    const box = () => card()?.querySelector(".comment-todo-box input");
    r.card = !!card() && card().classList.contains("todo") && card().querySelector(".comment-todo-tag")?.textContent === "To-do" && !!box()?.checked
      && card().querySelector(".comment-actions .resolve")?.textContent === "Done";
    // (unticked on its card, it's a comment again; ticked, a to-do)
    box()?.click();
    await wait(50);
    r.untick = !app.comments.threads[id]?.todo && !card().classList.contains("todo") && app.openTodos().length === 0;
    box()?.click();
    await wait(50);
    r.tick = app.comments.threads[id]?.todo === true && app.openTodos().length === 1;
    r.saved = app.comments.data().comments[id]?.todo === true;   // (kept with the document's comments)
    // 2. Check for Submission: an error, with Go To and Done
    app.checkPane.open();
    await wait(80);
    const item = [...document.querySelectorAll("#check .ck-item")].find((x) => x.querySelector("p").textContent.startsWith("To-do still open: “Check the watering times.” (on “Seedlings”)"));
    r.check = !!item && item.classList.contains("ck-error") && ["Go To", "Done"].every((b) => [...item.querySelectorAll("button")].some((x) => x.textContent === b));
    app.checkPane.close();
    // 3. The Submission Package: how many are open, with Show them; Make the Package still there
    const making = app.submissionPackage();
    const dlg = await settleDialog(making);
    const line = dlg && dlg.querySelector(".pk-todos");
    r.package = !!line && line.textContent.startsWith("1 to-do still open. Show them") && !!dlg.querySelector(".dialog-buttons button.primary") && !dlg.querySelector(".dialog-buttons button.primary").disabled;
    if (line) line.querySelector(".pk-todos-show").click();
    else if (dlg) dlg.querySelector(".dialog-buttons button").click();
    await making;
    // 4. Show them: the To-do List, with it in
    const pane = document.getElementById("todopane");
    r.list = !dialogOpen() && app.todoPane.visible && pane.getBoundingClientRect().width > 100
      && pane.querySelector(".td-summary").textContent === "1 to-do still open" && pane.querySelector(".td-item .td-text")?.textContent === "Check the watering times.";
    // 5. Done ticked in the list: resolved, off Check for Submission, and the package says nothing
    pane.querySelector(".td-item .td-done input")?.click();
    await wait(80);
    r.done = !!app.comments.threads[id]?.resolved && app.openTodos().length === 0 && !app.checkIssues().some((i) => i.text.startsWith("To-do still open"))
      && pane.querySelector(".td-summary").textContent === "Nothing left to do";
    const again = app.submissionPackage();
    const dlg2 = await settleDialog(again);
    r.packageClear = !!dlg2 && !dlg2.querySelector(".pk-todos");
    if (dlg2) dlg2.querySelector(".dialog-buttons button").click();
    await again;
    app.todoPane.close();
    app.comments.remove(id);
    if (!shown) await app.setView({ comments: false });
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, item: item?.textContent, pk: line?.textContent, summary: pane.querySelector(".td-summary").textContent });
  });

  await check("Check for Submission and the Submission Package: what Nature would send back, with Go To and Fix; a first submission’s files in a folder", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, [N.heading.create({ level: 1 }, schema.text("Introduction")), N.paragraph.create(null, schema.text("Write the introduction here."))]));
    app.checkPane.open();
    await wait(80);
    const pane = document.getElementById("check");
    const items = () => [...pane.querySelectorAll(".ck-item")].map((x) => ({ text: x.querySelector("p").textContent, buttons: [...x.querySelectorAll("button")].map((b) => b.textContent) }));
    const before = items();
    const placeholder = before.some((i) => i.text.startsWith("Placeholder text left: “Write the introduction here.”") && i.buttons.includes("Go To"));
    const noAuthors = before.some((i) => i.text.startsWith("No authors in Document Info") && i.buttons.includes("Document Info…"));
    const required = [...pane.querySelectorAll(".ck-item")].find((x) => x.querySelector("p").textContent.startsWith("Nature requires"));
    const summary = /error/.test(pane.querySelector(".ck-summary").textContent);
    // A fix: the required sections added, and the pane checks again
    if (required) [...required.querySelectorAll("button")].find((b) => b.textContent.startsWith("Add")).click();
    await wait(150);
    const fixed = !items().some((i) => i.text.startsWith("Nature requires")) && v.state.doc.textContent.includes("Competing interests");
    app.checkPane.close();
    // The package: first submission, Nature's preferred format ticked, made in a folder
    app.packageFolder = `${await call("selftest_dir")}/package-${Date.now()}`;
    const making = app.submissionPackage();
    const dlg = await settleDialog(making);
    const ticked = dlg ? [...dlg.querySelectorAll(".pk-formats input:checked")].map((b) => b.value).join(",") : "";
    const warned = dlg ? /error/.test(dlg.querySelector(".pk-check").textContent) : false;
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    let panel = null;
    for (let i = 0; i < 300 && !(panel && panel.classList.contains("done")); i++) { await wait(100); panel = document.querySelector("dialog.export-panel"); }
    const notes = panel ? panel.querySelector(".export-notes").textContent : "";
    const made = !!panel && panel.classList.contains("done") && notes.includes("Manuscript.pdf") && notes.includes("Read me.txt");
    if (panel) panel.querySelector(".export-ok").click();
    await making;
    app.packageFolder = null;
    app.dirty = false;
    const got = { placeholder, noAuthors, summary, fixed, ticked: ticked === "pdf", warned, made };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, before, ticked, notes });
  });

  await check("The Submission Package opens on what the journal asks for and the files it will make; Customise shows each choice beside the journal’s rule; supplementary figures as files of their own (only their legends in the supplement), marked (changed), kept with the document, made from its own supplement and from a linked one; Back to the journal’s rules", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    app.setJournal("genome_research");
    const info = await call("selftest_figure", app.docId);
    const t = (x) => schema.text(x);
    const fig = (id, text) => N.figure.create({ id, asset: info.asset, width: info.width, height: info.height, cropTop: info.crop_top || 0, cropBottom: info.crop_bottom || 0, autocrop: true }, N.figcaption.create(null, t(text)));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area")), N.heading.create({ level: 1 }, t("Results")),
      N.paragraph.create(null, [t("Leaves curl ("), N.xref.create({ target: "sfig-pk0001" }), t(").")]), fig("fig-pk0000", "The main figure."),
      N.supplement.create(null, [N.heading.create({ level: 1 }, t("Methods in full")), N.paragraph.create(null, t("Reads were aligned.")),
        fig("sfig-pk0001", "First supplementary."), fig("sfig-pk0002", "Second supplementary.")])]));
    await wait(300);
    const until = async (fn, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await wait(50); } return !!fn(); };
    const listed = (dlg) => [...dlg.querySelectorAll(".pk-files li")].map((li) => li.textContent.replace(/\s+/g, " ").trim());
    const make = async (dlg) => {
      dlg.querySelector(".dialog-buttons button.primary").click();
      let panel = null;
      for (let i = 0; i < 600 && !(panel && (panel.classList.contains("done") || panel.classList.contains("failed"))); i++) { await wait(100); panel = document.querySelector("dialog.export-panel"); }
      const done = !!panel && panel.classList.contains("done");
      if (panel) (panel.querySelector(".export-ok") || panel.querySelector("button"))?.click();
      return done;
    };
    const r = {};
    // The summary: Genome Research's first submission in words, its author pages, the files
    const folder = `${await call("selftest_dir")}/package-choices-${Date.now()}`;
    app.packageFolder = folder;
    let making = app.submissionPackage();
    let dlg = await settleDialog();
    r.asks = !!dlg && dlg.querySelector(".pk-asks-head").textContent === "Genome Research asks for (first submission)"
      && [...dlg.querySelectorAll(".pk-asks li")].some((li) => li.textContent.startsWith("The manuscript as a PDF"))
      && !dlg.querySelector(".pk-custom").offsetParent;
    r.link = !!dlg && /^https:\/\/genome\.cshlp\.org\//.test(dlg.querySelector(".pk-guide")?.dataset.url || "");
    await until(() => dlg && !dlg.querySelector(".pk-files .pk-wait"));
    r.files = dlg && listed(dlg).join(" | ") === "Manuscript.pdf | Supplemental Material.pdf | Read me.txt";
    // Customise: each choice beside Genome Research's rule; supplementary figures as files, only their legends left
    const toggle = dlg && dlg.querySelector(".pk-toggle");
    toggle?.click();
    const row = (key) => dlg.querySelector(`.pk-row[data-key=${key}]`);
    r.customise = !!dlg && !!dlg.querySelector(".pk-custom").offsetParent && toggle.textContent === "Back"
      && row("figures").querySelector(".pk-asks-for").textContent === "Genome Research asks: in the manuscript"
      && row("supp_figures").querySelector(".pk-asks-for").textContent === "Genome Research doesn’t say"
      && !row("naming").offsetParent && !row("pdf_embedded").offsetParent && !!row("supp_figures").offsetParent;
    if (dlg) {
      const box = row("supp_figures").querySelector(".pk-sfig-files");
      box.checked = true;
      box.dispatchEvent(new Event("change", { bubbles: true }));
      const legends = row("supp_figures").querySelector("input[value=legends]");
      legends.checked = true;
      legends.dispatchEvent(new Event("change", { bubbles: true }));
    }
    r.changedRow = !!dlg && row("supp_figures").querySelector(".pk-changed") !== null && !!row("supp_naming").offsetParent
      && row("supp_naming").querySelector(".pk-example").textContent === "Fig S1, Fig S2…";
    // Back to the journal's rules, then the choice again
    dlg?.querySelector(".pk-reset").click();
    r.reset = !!dlg && !row("supp_figures").querySelector(".pk-sfig-files").checked && !dlg.querySelector(".pk-custom .pk-changed");
    if (dlg) {
      const box = row("supp_figures").querySelector(".pk-sfig-files");
      box.checked = true;
      box.dispatchEvent(new Event("change", { bubbles: true }));
      const legends = row("supp_figures").querySelector("input[value=legends]");
      legends.checked = true;
      legends.dispatchEvent(new Event("change", { bubbles: true }));
    }
    toggle?.click();
    r.summaryAgain = !!dlg && toggle.textContent === "Customise… (1 changed)";
    await until(() => dlg && listed(dlg).includes("Fig S1.pdf (changed)"));
    r.listed = dlg && listed(dlg).join(" | ") === "Manuscript.pdf | Supplemental Material.pdf (changed) | Fig S1.pdf (changed) | Fig S2.pdf (changed) | Read me.txt";
    r.made = !!dlg && await make(dlg);
    await making;
    const names = await call("selftest_list", folder);
    r.folder = ["Fig S1.pdf", "Fig S2.pdf", "Manuscript.pdf", "Read me.txt", "Supplemental Material.pdf"].every((n) => names.includes(n));
    const readme = await call("selftest_text", `${folder}/Read me.txt`);
    r.readme = readme.includes("Fig S1.pdf: Supplemental Figure S1 (its legend is in the Supplemental Material)") && readme.includes("Chosen in place of Genome Research’s rules")
      && readme.includes("- Supplementary figures: as files of their own (only their legends in the Supplemental Material file) (Genome Research doesn’t say)");
    // Kept with the document; the dialog opens with it again
    r.kept = ((app.settings.package || {}).genome_research || {}).first?.supp_figures === "legends" && app.dirty;
    // The supplement in a file of its own, linked: its figures split from it all the same
    await ensureSaved("package-choices");
    await app.supplementToOwnFile(`${dir}/package-choices – Supplemental Material.prose`);
    await wait(200);
    const folder2 = `${folder}-linked`;
    app.packageFolder = folder2;
    making = app.submissionPackage();
    dlg = await settleDialog();
    await until(() => dlg && !dlg.querySelector(".pk-files .pk-wait"));
    r.linkedListed = !!supplementOf(v.state.doc)?.linked && dlg && listed(dlg).includes("Fig S2.pdf (changed)");
    r.linkedMade = !!dlg && await make(dlg);
    await making;
    const names2 = await call("selftest_list", folder2);
    r.linkedFolder = ["Fig S1.pdf", "Fig S2.pdf", "Supplemental Material.pdf"].every((n) => names2.includes(n));
    app.packageFolder = null;
    app.setJournal("nature");
    app.prefs.last_journal = "nature";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, list: dlg ? listed(dlg) : null, names, names2, readme: readme.slice(0, 600) });
  });

  await check("A blank prose’s way in; the Contents lists toggle in and out; a PDF’s pages chosen, each a figure, and Choose Page…; files dropped placed or opened; the references under References and in the pane; Print Preview", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    await wait(60);
    const hint = document.querySelector(".blank-hint");
    const blank = !!hint && hint.querySelectorAll("button").length === 1 && hint.querySelector("button").textContent === "Open a Document…";
    endText("Something typed.");
    await wait(60);
    const hintGone = !document.querySelector(".blank-hint");
    // The Contents lists: in, the button lit; again, out
    app.run("insertToc");
    const tocIn = cmd.hasToc(v.state, "contents");
    app.ribbon.select("references");
    app.ribbon.refresh(v.state);
    const lit = [...document.querySelectorAll(".ribbon-btn")].some((b) => b.title.startsWith("The headings") && b.classList.contains("on"));
    app.run("insertToc");
    const tocOut = !cmd.hasToc(v.state, "contents");
    app.ribbon.select("home");
    // A PDF of three figures: pages 2 and 3 placed, each a figure; then the first one shows page 1
    const pdf = await call("selftest_pdf_pages", 3);
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    const placing = app.dropFiles([pdf]);
    let dlg = await settleDialog(placing);
    const thumbs = dlg ? dlg.querySelectorAll(".pk-thumb") : [];
    if (thumbs.length === 3) {
      thumbs[1].dispatchEvent(new MouseEvent("click", { bubbles: true }));
      thumbs[2].dispatchEvent(new MouseEvent("click", { bubbles: true, metaKey: true }));
      dlg.querySelector(".dialog-buttons button.primary").click();
    }
    await placing;
    const figs = () => { const out = []; v.state.doc.descendants((n, pos) => { if (n.type === N.figure) out.push({ pos, page: n.attrs.page, height: n.attrs.height }); return true; }); return out; };
    const placed = figs().map((f) => f.page).join(",") === "2,3" && figs()[0].height !== figs()[1].height;
    const choosing = app.chooseFigurePage(figs()[0].pos);
    dlg = await settleDialog(choosing);
    if (dlg) { dlg.querySelectorAll(".pk-thumb")[0].dispatchEvent(new MouseEvent("click", { bubbles: true })); dlg.querySelector(".dialog-buttons button.primary").click(); }
    await choosing;
    const rechosen = figs().map((f) => f.page).join(",") === "1,3";
    // An SVG dropped: placed as a figure at its size (kept as a vector PDF)
    await app.dropFiles([await call("selftest_svg")]);
    let svgFig = null;
    v.state.doc.descendants((n) => { if (n.type === N.figure && /plot\.svg$/.test(n.attrs.original)) svgFig = n.attrs; return true; });
    const svgPlaced = !!svgFig && /\.pdf$/.test(svgFig.asset) && Math.abs(svgFig.width - 120) < 1;
    // A Word file dropped on a blank prose: opened in it (on one with text, it gets a window of its own)
    app.dirty = false;
    await app.newDocument(true);
    const docx = await call("selftest_drop_docx");
    const blankBefore = { blank: app.isBlank(), path: app.path, dirty: app.dirty, touched: app.touched, windows: !!app.info.windows, single: !!app.singleWindow };
    await app.dropFiles([docx]);
    const opened = v.state.doc.textContent.includes("A paragraph from a dropped Word file.");
    const after = v.state.doc.textContent.slice(0, 80);
    // The references cited: under References, and in the pane
    await scene(app, "refs");
    await wait(80);
    const listed = [...document.querySelectorAll(".ref-list .ref-entry")].map((e) => e.textContent);
    const underRefs = listed.length === 2 && listed[0].startsWith("1.") && listed[0].includes("Smith");
    const pane = document.getElementById("refpane");
    const inPane = document.body.classList.contains("show-refs") && pane.querySelectorAll(".rp-list li").length === 2 && /cited once/.test(pane.textContent);
    app.run("refsPane");
    // Print Preview: every page, Escape closes it
    await app.printPreview.show();
    await wait(80);
    const sheets = document.querySelectorAll(".print-preview .pp-sheet").length;
    const previewed = sheets > 0 && sheets === app.lastRender.pages.length;
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    const closed = !document.querySelector(".print-preview");
    app.dirty = false;
    const got = { blank, hintGone, tocIn, lit, tocOut, placed, rechosen, svgPlaced, opened, underRefs, inPane, previewed, closed };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, blankBefore, after, docx });
  });

  await check("An italic inside an italic title shows upright in the reference list, the References pane and the citation's card, as the pages print it (a third level italic again)", async () => {
    const shown = {};
    for (const box of ["ref-list", "rp-text", "cp-text"]) {
      const el = document.createElement("div");
      el.className = box;
      el.innerHTML = "<em>Leaf curl in <em>Betula <em>pendula</em></em></em>";
      document.body.appendChild(el);
      const [a, b, c] = el.querySelectorAll("em");
      shown[box] = [a, b, c].map((e) => getComputedStyle(e).fontStyle).join(" ");
      el.remove();
    }
    return Object.values(shown).every((s) => s === "italic normal italic") || JSON.stringify(shown);
  });

  await check("Print Preview opens at 100% every time, even after Fit Width or Bigger last time", async () => {
    if (!app.lastRender || !app.lastRender.pages || !app.lastRender.pages.length) { app.scheduleRender(0); await wait(1500); }
    await app.printPreview.show();
    await wait(60);
    const first = app.printPreview.scale === 1 && app.printPreview.zoom === "100";
    document.querySelector('.print-preview [data-z="fit"]').click();
    const fitted = app.printPreview.zoom === "fit";
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await app.printPreview.show();
    const again = app.printPreview.scale === 1;
    document.querySelector('.print-preview [data-z="in"]').click();
    app.printPreview.close();
    await app.printPreview.show();
    const third = app.printPreview.scale === 1;
    // (100% is the page's real size: an A4 or Letter page about 794 or 816 px wide)
    const w = parseFloat(document.querySelector(".print-preview .pp-sheet")?.style.width || "0");
    const actual = Math.abs(w - app.lastRender.pages[0].w * 96 / 25.4) <= 1;
    app.printPreview.close();
    const got = { first, fitted, again, third, actual };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, scale: app.printPreview.scale, w });
  });

  await check("Print Preview zooms by itself: ⌘-scroll and a pinch about the pointer, its place in the pages kept, 10%–500%", async () => {
    if (!app.lastRender || !app.lastRender.pages || !app.lastRender.pages.length) { app.scheduleRender(0); await wait(1500); }
    const editing = app.zoomNow();
    await app.printPreview.show();
    await wait(60);
    const pp = app.printPreview, pages = pp.pagesEl, sheet = pages.querySelector(".pp-sheet");
    const s = sheet.getBoundingClientRect(), x = s.left + s.width * 0.3, y = s.top + Math.min(s.height, pages.clientHeight) * 0.4;
    const fx = (x - s.left) / s.width, fy = (y - s.top) / s.height;
    // (up and down; across only once the sheet is wider than the window: until then it sits in the middle)
    const kept = () => { const t = sheet.getBoundingClientRect(); return (t.width < pages.clientWidth || Math.abs(t.left + fx * t.width - x) < 2) && Math.abs(t.top + fy * t.height - y) < 2; };
    const wheel = new WheelEvent("wheel", { metaKey: true, deltaY: -40, clientX: x, clientY: y, bubbles: true, cancelable: true });
    sheet.dispatchEvent(wheel);
    const live = wheel.defaultPrevented && pp.liveScale > 1.4 && kept();
    await wait(400);
    const set = pp.liveScale == null && pp.scale === 1.49 && kept();
    const gesture = (type, scale) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(e, { scale: { value: scale }, clientX: { value: x }, clientY: { value: y } });
      sheet.dispatchEvent(e);
    };
    gesture("gesturestart", 1); gesture("gesturechange", 100); gesture("gestureend", 100);
    const top = pp.scale === 5;
    gesture("gesturestart", 1); gesture("gesturechange", 0.001); gesture("gestureend", 0.001);
    const bottom = pp.scale === 0.1;
    pp.close();
    const own = app.zoomNow() === editing;
    return (live && set && top && bottom && own) || JSON.stringify({ live, set, top, bottom, own, scale: pp.scale });
  });

  await check("Grammar as you type (Harper): 'a example' and 'the the' underlined; a fix taken; Ignore; Turn Off Rule; the Issues pane", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    endText("Trees show a example of the the problem in orchards , and more.");
    const until = async (test, n = 200) => { for (let i = 0; i < n && !test(); i++) await wait(100); return test(); };
    await until(() => app.grammar.issues.length >= 3);
    const rules = app.grammar.issues.map((i) => i.rule).sort().join(",");
    const underlined = document.querySelectorAll(".gr").length >= 2;
    const inWorker = app.grammar.inWorker === true;   // (the page's security policy lets its worker run)
    const an = app.grammar.issues.find((i) => i.rule === "AnA");
    if (an) app.grammar.fix(an, an.suggestions[0]);
    const fixed = v.state.doc.textContent.includes("an example") && await until(() => !app.grammar.issues.some((x) => x.rule === "AnA"), 100);
    const rep = app.grammar.issues.find((i) => i.rule === "RepeatedWords");
    if (rep) await app.grammar.ignore(rep);
    const ignored = !!rep && !app.grammar.issues.some((i) => i.rule === "RepeatedWords");
    endText("This is a apple.");
    await until(() => app.grammar.issues.some((x) => x.rule === "AnA"), 100);
    const again = app.grammar.issues.find((x) => x.rule === "AnA");
    if (again) await app.grammar.ruleOff(again);
    const off = !!again && !app.grammar.issues.some((x) => x.rule === "AnA");
    // Turned back on, it finds them again
    await app.grammar.savePrefs({ harperOff: app.grammar.prefs().harperOff.filter((r) => r !== "AnA") });
    await app.grammar.applyRules(await app.grammar.linter());
    await app.grammar.run();
    const backOn = await until(() => app.grammar.issues.some((x) => x.rule === "AnA"), 100);
    app.grammarPane.open();
    await wait(50);
    const pane = document.getElementById("grammar");
    const paned = document.body.classList.contains("show-grammar") && !!pane.querySelector(".gp-thorough");
    app.grammarPane.close();
    app.settings.grammarIgnored = [];
    app.dirty = false;
    const got = { rules: /AnA/.test(rules) && /RepeatedWords/.test(rules) && /CommaFixes/.test(rules), underlined, inWorker, fixed, ignored, off, backOn, paned };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, rules });
  });

  await check("Long sentences: two sentences that end “(Fig. 1A).”, “SFL-1.”, “37 °C.”, “the U.S.” or “et al.” aren't read as one long one; a 50-word sentence with “Fig. 2” and “et al.” inside is; no capital asked for after “et al.”", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const until = async (test, n = 200) => { for (let i = 0; i < n && !test(); i++) await wait(100); return test(); };
    const w = (n) => Array.from({ length: n }, (_, i) => ["trees", "grew", "tall", "in", "orchards", "near", "the", "river"][i % 8]).join(" ");
    const joined = ["grew (Fig. 1A).", "grown in SFL-1.", "kept at 37 °C.", "found in the U.S.", "shown by Smith et al."].map((end) => `The ${w(22)} ${end} The ${w(23)} end.`);
    const long = `The ${w(20)} (Fig. 2) as Smith et al. showed and ${w(20)} end.`;
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Sentences")),
      ...joined.map((t) => N.paragraph.create(null, schema.text(t))), N.paragraph.create(null, schema.text(long)), N.paragraph.create(null, schema.text("As Smith et al. showed, the trees grew."))]));
    await app.grammar.run();
    const longOnes = () => app.grammar.issues.filter((i) => i.rule === "LongSentences");
    await until(() => longOnes().length >= 1, 300);
    const got = { long: longOnes().map((i) => i.problem.slice(0, 40)), msg: longOnes()[0]?.message, n: app.grammar.issues.length, on: app.grammar.harperRuleOn("LongSentences"),
      caps: app.grammar.issues.filter((i) => i.rule === "SentenceCapitalization").map((i) => i.problem) };
    app.dirty = false;
    return (got.long.length === 1 && got.long[0] === long.slice(0, 40) && /^This sentence is 50 words long\.$/.test(got.msg) && !got.caps.length) || JSON.stringify(got);
  });

  await check("Spelling on the Mac: every paragraph checked with the Mac's dictionary (text put in, not typed, too), underlined and in the pane with its suggestions; species, acronyms and words with digits left alone; right-click: suggestions, Learn Spelling, Ignore", async () => {
    if (!/Mac/.test(navigator.platform)) return true;   // (Windows and Linux: Harper's spelling)
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const until = async (test, n = 100) => { for (let i = 0; i < n && !test(); i++) await wait(100); return test(); };
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Spelling")),
      N.paragraph.create(null, schema.text("We recieve samples of Helianthus annuus from SFL-1, and GATK calls were seperate."))]));
    await app.grammar.run();
    const words = () => app.grammar.issues.filter((i) => i.mac).map((i) => i.problem);
    const caught = await until(() => words().includes("recieve") && words().includes("seperate"));
    const spared = !words().some((w) => ["Helianthus", "annuus", "SFL", "SFL-1", "GATK"].includes(w));
    const underlined = [...v.dom.querySelectorAll(".gr-spelling")].some((e) => e.textContent === "recieve");
    // The pane: listed, with the Mac's suggestions once they come, and Learn Spelling
    app.grammarPane.open();
    const pane = document.getElementById("grammar");
    const item = () => [...pane.querySelectorAll(".gp-list li")].find((li) => li.querySelector(".gp-ctx")?.textContent.includes("recieve"));
    const listed = await until(() => !!item() && [...item().querySelectorAll("button")].some((b) => b.textContent === "receive"), 50);
    const learnButton = !!item() && [...item().querySelectorAll("button")].some((b) => b.textContent === "Learn Spelling");
    app.grammarPane.close();
    // Right-click the word: the Mac's suggestions, Learn Spelling and Ignore, once (no second block)
    const issue = app.grammar.issues.find((i) => i.mac && i.problem === "recieve");
    const c = issue && v.coordsAtPos(issue.from + 2);
    if (c) document.elementFromPoint(c.left, (c.top + c.bottom) / 2)?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: c.left, clientY: (c.top + c.bottom) / 2, button: 2 }));
    await until(() => !!document.querySelector(".context-menu .cm-bold"), 40);
    const labels = [...document.querySelectorAll(".context-menu .cm-item")].map((b) => b.firstElementChild?.textContent);
    const menu = labels.includes("receive") && labels.filter((l) => l === "Learn Spelling").length === 1 && labels.includes("Ignore") && !labels.some((l) => (l || "").startsWith("Turn Off"));
    // Ignore: gone from this document
    [...document.querySelectorAll(".context-menu .cm-item")].find((b) => b.firstElementChild?.textContent === "Ignore")?.click();
    const ignored = await until(() => !words().includes("recieve"), 40) && words().includes("seperate");
    app.contextMenu.close();
    app.settings.grammarIgnored = [];
    app.dirty = false;
    const got = { caught, spared, underlined, listed, learnButton, menu, ignored };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, words: words(), labels });
  });

  // (typed as ProseMirror takes keys: its input handlers first, then the text; a task between keys
  // for the "key" counts, so jobs queued after a keystroke, as the hidden window runs them, run)
  const keyTask = () => new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => { ch.port1.close(); r(); }; ch.port2.postMessage(0); });
  const typeKeys = async (text, task = false) => {
    for (const ch of text) {
      const { from, to } = v.state.selection;
      if (!v.someProp("handleTextInput", (f) => f(v, from, to, ch))) v.dispatch(v.state.tr.insertText(ch, from, to));
      if (task) await keyTask(); else { await Promise.resolve(); await Promise.resolve(); }
    }
  };

  await check("Spelling as you type, in American English: three plain typos typed into a paragraph get three red underlines (“Teh” too, which the Mac's own guess at the language let pass)", async () => {
    if (!/Mac/.test(navigator.platform)) return true;   // (Windows and Linux: Harper's spelling)
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const until = async (test, n = 100) => { for (let i = 0; i < n && !test(); i++) await wait(100); return test(); };
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    await typeKeys("Teh samples were recieve and seperate today. ");
    await app.grammar.run();
    const underlined = () => [...v.dom.querySelectorAll(".gr-spelling")].map((e) => e.textContent);
    const three = await until(() => ["Teh", "recieve", "seperate"].every((w) => underlined().includes(w)));
    const only = underlined().length === 3;
    const lang = app.spellingLanguage() === "en-US";
    app.dirty = false;
    const got = { three, only, lang };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, underlined: underlined() });
  });

  await check("The scientific dictionary: its words left alone (chromoanagenesis, Betula pendula, µmol); a near miss offered its word on the right-click menu (chromoanagensis → chromoanagenesis); a part switched off flags its words again", async () => {
    if (!/Mac/.test(navigator.platform)) return true;
    const g = app.grammar, before = g.prefs().sciParts;
    g.sciChanged(await call("selftest_scidict"));
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const until = async (test, n = 100) => { for (let i = 0; i < n && !test(); i++) await wait(100); return test(); };
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Dictionary")),
      N.paragraph.create(null, schema.text("Chromoanagenesis and chromoanagensis in Betula pendula at 5 µmol."))]));
    await g.run();
    const words = () => g.issues.filter((i) => i.category === "spelling").map((i) => i.problem);
    const caught = await until(() => words().includes("chromoanagensis"));
    const spared = !words().some((w) => ["Chromoanagenesis", "Betula", "pendula", "µmol"].includes(w));
    // Right-click the near miss: the dictionary's word first
    const issue = g.issues.find((i) => i.problem === "chromoanagensis");
    const c = issue && v.coordsAtPos(issue.from + 2);
    if (c) document.elementFromPoint(c.left, (c.top + c.bottom) / 2)?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: c.left, clientY: (c.top + c.bottom) / 2, button: 2 }));
    await until(() => !!document.querySelector(".context-menu .cm-bold"), 40);
    const firstGuess = document.querySelector(".context-menu .cm-bold")?.firstElementChild?.textContent;
    app.contextMenu.close();
    // Part 1 (life sciences) off: chromoanagenesis flagged again; back on: left alone
    await g.savePrefs({ sciParts: [2, 3, 4] });
    g.sciChanged();
    await g.run();
    const off = await until(() => words().includes("Chromoanagenesis"));
    await g.savePrefs({ sciParts: before });
    g.sciChanged();
    await g.run();
    const back = await until(() => !words().includes("Chromoanagenesis"));
    app.dirty = false;
    const got = { caught, spared, menu: firstGuess === "chromoanagenesis", off, back };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, words: words(), firstGuess });
  });

  await check("Tab completes the word: “chr” after chromoanagenesis is used twice shows “omoanagenesis” in grey (not in the text), one Tab takes it, Escape puts it away; with nothing showing Tab still goes to the next table cell; the switch turns it off; typing as fast with it on; the Mac's predictions off in text boxes", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const until = async (test, n = 40) => { for (let i = 0; i < n && !test(); i++) await wait(50); return test(); };
    const wasOn = app.prefs.completion;
    app.prefs.completion = true;
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Completion")),
      N.paragraph.create(null, schema.text("Chromoanagenesis shapes these genomes; chromoanagenesis is rare.")), N.paragraph.create()]));
    app.completion.ensure();
    app.completion.docNow();
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    v.focus();
    const ghost = () => v.dom.querySelector(".completion-ghost")?.textContent || "";
    const key = (name, code) => v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: name, keyCode: code })));
    await typeKeys("We saw chr", true);
    const shown = await until(() => ghost() === "omoanagenesis");
    const notText = v.state.doc.lastChild.textContent === "We saw chr";
    key("Tab", 9);
    const taken = v.state.doc.lastChild.textContent === "We saw chromoanagenesis" && !ghost();
    await typeKeys(" and chr", true);
    await until(() => ghost() === "omoanagenesis");
    key("Escape", 27);
    const escaped = !ghost() && v.state.doc.lastChild.textContent.endsWith("and chr");
    // A table: Tab with nothing showing goes to the next cell
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    cmd.insertTable(2, 2)(v.state, v.dispatch);
    await wait(50);
    let cell = null;
    v.state.doc.descendants((n, pos) => { if (!cell && n.type === N.table_header) cell = pos; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, cell + 2)));
    await typeKeys("Tre", true);
    await wait(100);
    const cellOf = () => { const $h = v.state.selection.$head; for (let d = $h.depth; d > 0; d--) if ($h.node(d).type.spec.tableRole) return $h.before(d); return -1; };
    const at = cellOf();
    key("Tab", 9);
    const nextCell = cellOf() > at && !v.state.doc.textContent.includes("Tree");
    // Typing speed: the same keys with it on and off, in turns (each key its own task, as typed), and
    // completion's own work after the keys: under 2 ms a key on average
    const timeKeys = async (on) => {
      app.prefs.completion = on;
      v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
      const t = performance.now();
      await typeKeys(" chromoanagenesis shapes genomes", true);
      return performance.now() - t;
    };
    let onMs = 0, offMs = 0;
    const before = { ...app.completion.stats };
    for (let round = 0; round < 4; round++) { offMs += await timeKeys(false); onMs += await timeKeys(true); }
    const work = app.completion.stats.ms - before.ms, jobs = app.completion.stats.jobs - before.jobs;
    const perKey = work / 128;
    app.prefs.completion = false;
    await typeKeys(" chr", true);
    await wait(100);
    const offNone = !ghost();
    app.prefs.completion = true;
    const fast = perKey < 2;
    call("log_error", `selftest: typing 128 keys: completion on ${onMs.toFixed(0)} ms, off ${offMs.toFixed(0)} ms; its own work ${work.toFixed(1)} ms in ${jobs} lookups (${perKey.toFixed(2)} ms a key)`).catch(() => {});
    // The Mac's own predictions: off on the page, in the editor and in a text box
    const box = document.createElement("textarea");
    document.body.appendChild(box);
    box.focus();
    // (the Mac's predictions: a Mac's only, machelp.js)
    const ws = !IS_MAC || (document.documentElement.getAttribute("writingsuggestions") === "false" && v.dom.getAttribute("writingsuggestions") === "false"
      && box.getAttribute("writingsuggestions") === "false");
    box.remove();
    app.prefs.completion = wasOn;
    app.dirty = false;
    const got = { shown, notText, taken, escaped, nextCell, offNone, fast, ws };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, ghost: ghost(), onMs, offMs, perKey, last: v.state.doc.lastChild.textContent.slice(-40) });
  });

  await check("The Mac's own writing help is off in the window (no underlines under words, no spelling corrected as you type, no predictions, no Mac smart quotes); Settings' switch turns it on and off again, the red spelling underlines staying", async () => {
    if (!/Mac/.test(navigator.platform)) return true;   // (the Mac's own: machelp.js, macwriting.py)
    // (the switch reaches the window through Python; on, each typing setting is what System
    // Settings ▸ Keyboard has, so only Always-On Proofreading is sure to be on)
    const allOff = (st) => Object.values(st).every((x) => x === null || x === false);
    const settled = async (want) => {
      let st = {};
      for (let i = 0; i < 40; i++) {
        st = await call("selftest_mac_writing");
        if (want ? st.proofreading === true : allOff(st)) break;
        await wait(50);
      }
      return st;
    };
    const page = () => document.documentElement.getAttribute("writingsuggestions") + "/" + app.view.dom.getAttribute("writingsuggestions");
    const off0 = await settled(false);
    const offOk = allOff(off0) && "proofreading" in off0 && page() === "false/false";
    const spell0 = app.view.dom.getAttribute("spellcheck");
    // Settings ▸ the Mac's writing help, ticked and saved
    const toggle = async (on) => {
      const p = app.citationSources();
      let dlg = null;
      for (let i = 0; i < 80 && !(dlg = document.querySelector("dialog[open] .mac-help")?.closest("dialog")); i++) await wait(25);
      if (!dlg) return false;
      dlg.querySelector(".mac-help").checked = on;
      [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Save").click();
      await p;
      return true;
    };
    const shown = await toggle(true);
    const on1 = await settled(true);
    const onOk = shown && app.prefs.macWritingHelp === true && on1.proofreading === true && page() === "true/true";
    await toggle(false);
    const off2 = await settled(false);
    const offAgain = app.prefs.macWritingHelp === false && allOff(off2) && page() === "false/false";
    const spelling = app.view.dom.getAttribute("spellcheck") === spell0;
    const got = { offOk, onOk, offAgain, spelling };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, off0, on1, off2, page: page() });
  });

  await check("Spelling exchanges: SFL1 and sfl1 already there underlined, Fix All gives SFL-1 (not SFL10); typing SFL1 gives SFL-1, Backspace puts it back; a document's own entry wins", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    await app.grammar.savePrefs({ exchanges: [{ from: "SFL1", to: "SFL-1" }] });
    endText("We compared SFL1 and sfl1 seedlots with SFL10.");
    const until = async (test, n = 150) => { for (let i = 0; i < n && !test(); i++) await wait(100); return test(); };
    await until(() => app.grammar.issues.filter((i) => i.exchange).length === 2);
    const flagged = app.grammar.issues.filter((i) => i.exchange).map((i) => i.problem).join(",") === "SFL1,sfl1";
    const ex = app.grammar.issues.find((i) => i.exchange);
    if (ex) app.grammar.fixAll(ex);
    const allFixed = v.state.doc.textContent.includes("We compared SFL-1 and SFL-1 seedlots with SFL10.");
    // Typing: the space after the word
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    v.dispatch(v.state.tr.insertText(" Later SFL1"));
    v.someProp("handleTextInput", (f) => f(v, v.state.selection.from, v.state.selection.to, " "));
    const typed = v.state.doc.textContent.endsWith("Later SFL-1 ");
    v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace" })));
    const undone = v.state.doc.textContent.endsWith("Later SFL1 ");
    app.settings.exchanges = [{ from: "sfl1", to: "SFL 1" }];
    const docWins = app.grammar.exchanges().find((e) => e.from.toLowerCase() === "sfl1").to === "SFL 1";
    await app.grammar.savePrefs({ exchanges: [] });
    app.settings.exchanges = [];
    app.dirty = false;
    const got = { flagged, allFixed, typed, undone, docWins };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, text: v.state.doc.textContent.slice(-80) });
  });

  await check("Citations While Writing: Nature’s numbers, or author and year (APA’s) with the writing view on; an author–year journal’s own style in the editor anyway", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const keys = app.addReferences([{ key: "doe2021ay", authors: "Doe", year: "2021", title: "A test reference",
      csl: { id: "doe2021ay", type: "article-journal", title: "A test reference", author: [{ family: "Doe", given: "J." }, { family: "Roe", given: "K." }], issued: { "date-parts": [[2021]] }, "container-title": "Journal of Tests" } }]);
    endText("Trees die ");
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    cmd.insertInline(N.citation.create({ keys }))(v.state, v.dispatch);
    const shown = async (want) => {
      for (let i = 0; i < 100; i++) { const el = document.querySelector("sup.citation"); if (el && el.textContent === want) return true; await wait(50); }
      return document.querySelector("sup.citation")?.textContent;
    };
    await app.refreshCitationTexts(true);
    const numbered = (await shown("1")) === true;
    await app.setCiteView("author-year");
    const apa = (await shown("(Doe & Roe, 2021)")) === true && document.querySelector("sup.citation").classList.contains("cite-ay");
    await app.setCiteView("journal");
    app.setJournal("genetics");
    const genetics = (await shown("(Doe and Roe 2021)")) === true;
    app.setJournal("nature");
    const back = (await shown("1")) === true;
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const got = { numbered, apa, genetics, back };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, now: document.querySelector("sup.citation")?.textContent });
  });

  await check("Citation forms: a citation's right-click menu puts the author in the sentence, “Doe and Roe (2021)”, in the text and on the pages; the Edit Citation box adds text before and after, “(see Doe and Roe 2021, Fig. 3)”; ⌘Z puts it back; a numbered journal prints “Doe and Roe [1]” and switching back keeps the form; Word gets it too", async () => {
    // (citeforms.js; the pages and exports: citeforms.lua)
    const until = async (cond, ms = 4000) => { for (let i = 0; i < ms / 50 && !cond(); i += 1) await wait(50); return !!cond(); };
    app.prefs.last_journal = "genetics";
    app.dirty = false;
    await app.newDocument(true);
    const keys = app.addReferences([{ key: "doe2021cf", authors: "Doe", year: "2021", title: "Shoot forms",
      csl: { id: "doe2021cf", type: "article-journal", title: "Shoot forms", author: [{ family: "Doe", given: "J." }, { family: "Roe", given: "K." }], issued: { "date-parts": [[2021]] }, "container-title": "Journal of Tests" } }]);
    endText("Branching follows shade, as ");
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    cmd.insertInline(N.citation.create({ keys }))(v.state, v.dispatch);
    v.dispatch(v.state.tr.insertText(" showed."));
    let pos = null;
    v.state.doc.descendants((n, p) => { if (n.type === N.citation) pos = p; return pos === null; });
    const el = () => v.nodeDOM(pos);
    const attrs = () => v.state.doc.nodeAt(pos).attrs;
    await app.refreshCitationTexts(true);
    const bracket = await until(() => el()?.textContent === "(Doe and Roe 2021)");
    // Right-click it: the four forms, the bracket ticked; Author in the Sentence
    const r = el().getBoundingClientRect();
    el().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: (r.top + r.bottom) / 2, button: 2 }));
    await until(() => !!document.querySelector(".context-menu"));
    const items = [...document.querySelectorAll(".context-menu .cm-item")];
    const item = (words) => items.find((b) => b.textContent.includes(words));
    const menu = ["Author in the Sentence: Doe and Roe (2021)", "In Brackets: (Doe and Roe, 2021)", "Year Only: (2021)", "Author Only: Doe and Roe", "Text Before and After…"].every((w) => !!item(w))
      && item("In Brackets")?.querySelector(".cm-tick")?.textContent === "✓";
    item("Author in the Sentence")?.click();
    const intext = attrs().form === "intext" && await until(() => el()?.textContent === "Doe and Roe (2021)");
    // The pages beside
    await app.render();
    const pageText = async () => ((await call("selftest_page_lines", app.docId, app.pageMap.rev, 0)).lines || []).map((l) => l.text).join(" ");
    const pages = (await pageText()).includes("as Doe and Roe (2021) showed.");
    // Edit Citation: straight to the text before (the menu's Text Before and After…), the bracket again
    const done = app.editCitation(pos, { focus: "prefix" });
    await until(() => !!document.querySelector(".prose-dialog .cite-forms"));
    const box = document.querySelector(".prose-dialog .cite-forms");
    const pre = box.querySelector(".cf-prefix"), post = box.querySelector(".cf-suffix");
    const focused = document.activeElement === pre && box.querySelector("input[value=intext]").checked;
    pre.value = "see"; pre.dispatchEvent(new Event("input"));
    post.value = "Fig. 3"; post.dispatchEvent(new Event("input"));
    box.querySelector("input[value=normal]").click();
    const reads = box.querySelector(".cf-reads").textContent === "Reads: (see Doe and Roe, 2021, Fig. 3)";
    [...document.querySelectorAll(".prose-dialog .dialog-buttons button")].find((b) => b.textContent === "OK")?.click();
    await done;
    const a = attrs();
    const edited = a.form === "normal" && a.prefix === "see" && a.suffix === "Fig. 3" && a.keys.join() === keys.join()
      && await until(() => el()?.textContent === "(see Doe and Roe 2021, Fig. 3)");
    // ⌘Z: back in the sentence
    undo(v.state, v.dispatch);
    const undone = attrs().form === "intext" && !attrs().prefix && await until(() => el()?.textContent === "Doe and Roe (2021)");
    // A numbered journal: the names, then its number; back again, still in the sentence
    app.setJournal("plos_genetics");
    const numbered = await until(() => el()?.textContent === "Doe and Roe1" && !!el().querySelector(".cite-n"));
    await app.render();
    const numberedPages = (await pageText()).includes("as Doe and Roe [1] showed.");
    app.setJournal("genetics");
    const kept = attrs().form === "intext" && await until(() => el()?.textContent === "Doe and Roe (2021)");
    // Word
    const doc = v.state.doc, path = `${dir}/selftest-citeforms.docx`;
    const out = await call("export", app.docId, "docx", docToPandoc(doc, app.meta), app.renderSettings(doc), app.citedReferences(doc), "selftest", path);
    const back = out ? await call("import_word", path) : null;
    const word = !!back && JSON.stringify(back.pandoc.blocks).includes('"Doe"},{"t":"Space"},{"t":"Str","c":"and"},{"t":"Space"},{"t":"Str","c":"Roe"},{"t":"Space"},{"t":"Str","c":"(2021)"}');
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const got = { bracket, menu, intext, pages, focused, reads, edited, undone, numbered, numberedPages, kept, word };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, now: el()?.textContent, page: await pageText() });
  });

  await check("The mini toolbar over a mouse selection (Bold, highlighter), none for a keyboard one or with View ▸ Mini Toolbar off; the ribbon’s highlighter palette; pasted highlights and colours, not black", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    endText("Leaves turn yellow in autumn.");
    const end = v.state.doc.content.size, at = end - v.state.doc.lastChild.nodeSize + 1;
    const choose = (a, b) => v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, a, b)));
    const marks = (pos) => v.state.doc.resolve(pos).marks().map((m) => (m.attrs.color ? `${m.type.name}:${m.attrs.color}` : m.type.name));
    const bar = document.querySelector(".minibar");
    // (a hidden window's timers can run late: wait until the toolbar has looked at the selection)
    const mouseSelect = async (a, b) => {
      const before = app.minibar.asked || 0;
      choose(a, b);
      app.minibar.mouse = true;
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 400 }));
      for (let i = 0; i < 100 && (app.minibar.asked || 0) === before; i++) await wait(30);
    };
    await mouseSelect(at, at + 6);   // "Leaves"
    const shown = bar.classList.contains("shown");
    const why = { asked: app.minibar.asked, skip: app.minibar.skip, hid: app.minibar.lastHide };
    bar.querySelector('[data-action="bold"]').click();
    bar.querySelector('[data-action="highlight"]').click();
    const formatted = marks(at + 2).includes("strong") && marks(at + 2).includes("highlight:yellow") && bar.querySelector('[data-action="bold"]').classList.contains("on");
    // Typing hides it; a selection made with the keys doesn't bring it
    v.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", shiftKey: true, bubbles: true }));
    await wait(30);
    const hidden = !bar.classList.contains("shown");
    choose(at + 7, at + 11);
    await wait(30);
    const notByKeys = !bar.classList.contains("shown");
    // The ribbon's highlighter: its palette, a colour chosen, which the button then gives
    const arrow = document.querySelector(".ribbon-split-arrow");
    arrow.click();
    await wait(30);
    const swatch = document.querySelector('.color-palette.highlight [data-value="green"]');
    if (swatch) swatch.click();
    await wait(30);
    const fromRibbon = marks(at + 8).includes("highlight:green") && app.lastHighlight === "green" && !document.querySelector(".color-palette");
    // View ▸ Mini Toolbar off: no toolbar
    app.prefs.miniToolbar = false;
    await mouseSelect(at, at + 6);
    const off = !bar.classList.contains("shown");
    app.prefs.miniToolbar = true;
    // Pasted from Google Docs: no highlight or colour of its own comes in, its link does
    const tidy = tidyPastedHTML('<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr"><span style="color:#000000;background-color:#ffff00;">Marked</span><span style="color:#000000;"> plain </span><span style="color:#ff0000;">red</span> <a href="https://example.org"><span style="color:#1155cc;text-decoration:underline;">link</span></a></p></b>').html;
    const pasted = tidy.includes("Marked") && /href="https:\/\/example.org"/.test(tidy) && !/<mark|data-hl|data-fc|color/i.test(tidy);
    app.dirty = false;
    const got = { shown, formatted, hidden, notByKeys, fromRibbon, off, pasted };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, why, tidy });
  });

  await colourChecks(app, check);

  await check("Figures from mosaic: their alt text from mosaic's description; a switch puts their panel labels in the journal’s style, in a copy mosaic makes beside them; ⌘Z puts back their own file; the Submission Package relabels them first", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    if (!(await placeMosaicFigure(app))) return true;   // (no mosaic here: nothing to check)
    await wait(100);
    const fig = () => { let a = null; v.state.doc.descendants((n) => { if (n.type === N.figure) a = n.attrs; return true; }); return a; };
    // (its alt text: the page's description in mosaic, from `mosaic info`)
    await app.fillFigureAlts();
    const alt = (fig() || {}).alt === "Two panels, a green box and a blue one.";
    const switching = app.changeJournal("cell");
    const dlg = await settleDialog(switching);
    const row = dlg ? [...dlg.querySelectorAll(".switch-item")].find((x) => x.querySelector(".switch-labels")) : null;
    const listed = !!row && row.textContent.includes("Panel labels in Cell’s style for the figure from mosaic") && row.textContent.includes("main_figures_v1_cell.mff");
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    await switching;
    let a = fig();
    for (let i = 0; i < 900 && !(a && a.journalCopy); i++) { await wait(100); a = fig(); }
    const relabelled = !!a && pathEnds(a.journalCopy, "/main_figures_v1_cell.pdf") && pathEnds(a.original, "/main_figures_v1.pdf");
    const made = relabelled && await call("selftest_exists", a.journalCopy);
    // Check for Submission: nothing to relabel for Cell; ⌘Z: its own file again, which Check flags
    const relabelIssue = async () => {
      app.labelStates = null;
      app.checkIssues();
      for (let i = 0; i < 300 && !(app.labelStates && app.labelStates.key === app.journal().key && !app.labelStatesBusy); i++) await wait(100);
      return app.checkIssues().some((x) => x.fix && x.fix.key === "relabelFigures");
    };
    const quiet = !(await relabelIssue());
    app.run("undo");
    await wait(100);
    const back = fig().journalCopy === "";
    const flagged = await relabelIssue();
    // The Submission Package: the relabelling offered (ticked) and done first, then the package made
    app.packageFolder = `${await call("selftest_dir")}/package-relabel-${Date.now()}`;
    const packing = app.submissionPackage();
    const pdlg = await settleDialog(packing);
    const offered = !!pdlg && !!pdlg.querySelector(".pk-relabel input:checked");
    if (pdlg) pdlg.querySelector(".dialog-buttons button.primary").click();
    let panel = null;
    for (let i = 0; i < 900 && !(panel && panel.classList.contains("done")); i++) { await wait(100); panel = document.querySelector("dialog.export-panel"); }
    const packed = !!panel && panel.classList.contains("done") && pathEnds(fig().journalCopy, "/main_figures_v1_cell.pdf");
    if (panel) panel.querySelector(".export-ok")?.click();
    await packing;
    app.packageFolder = null;
    // A journal mosaic doesn't know (General; the in-house bioRxiv template is mosaic's bioRxiv since 2026-11-16):
    // a figure still showing Cell's copy is flagged
    app.run("redo");
    await wait(100);
    app.setJournal("general");
    const house = fig().journalCopy !== "" && app.checkIssues().some((x) => x.fix && x.fix.key === "relabelFigures");
    app.setJournal("nature");
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const got = { alt, listed, relabelled, made, quiet, back, flagged, offered, packed, house };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, a, row: row && row.textContent });
  });

  // (a mosaic document's two pages placed as figures straight away, as Insert ▸ Picture places them,
  // without its page picker; {path} or null without mosaic)
  const placeMosaicDocument = async (autosave = true) => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const made = await call("selftest_mosaic_document", [{ id: "pg_one", letters: "ab", alt: "Two panels from mosaic." }, { id: "pg_two", letters: "abc", height_mm: 80 }], null, autosave);
    if (made.skip) return null;
    const info = await drawnFigure(app, await call("add_figure", app.docId, made.path));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    for (const page of [1, 2]) {
      const p = (await call("figure_pages", app.docId, info.asset, [page])).pages[0];
      cmd.insertFigure({ ...info, ...p, pageId: info.pageIds[page - 1] })(v.state, v.dispatch);
    }
    return made;
  };
  const mosaicFigs = () => { const out = []; v.state.doc.descendants((n, pos) => { if (n.type === N.figure) out.push({ ...n.attrs, pos }); return true; }); return out; };
  const nextDialog = async (tries = 300) => { let d = null; for (let i = 0; i < tries && !(d = dialogOpen()); i++) await wait(50); return d; };

  await check("A mosaic document placed as figures: mosaic draws it, its pages chosen, its AutoSave being off said; saved again in mosaic, each figure follows its own page by itself (⌘Z puts it back)", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const made = await call("selftest_mosaic_document", [{ id: "pg_one", letters: "ab", alt: "Two panels from mosaic." }, { id: "pg_two", letters: "abc", height_mm: 80 }], null, false);
    if (made.skip) return true;   // (no mosaic here: nothing to check)
    const figs = mosaicFigs;
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    const placing = app.insertPicture(made.path);
    const dlg = await nextDialog();
    const picker = !!dlg && dlg.querySelectorAll(".pk-thumb").length === 2 && dlg.textContent.includes("main_figures.mff");
    if (dlg) { dlg.querySelector(".pk-all")?.click(); dlg.querySelector(".dialog-buttons button.primary").click(); }
    await wait(100);
    const hint = await nextDialog(100);
    const told = !!hint && hint.textContent.includes("mosaic’s AutoSave is off for this figure: R plot updates reach prose when you save it in mosaic.");
    if (hint) hint.querySelector(".dialog-buttons button")?.click();
    await placing;
    let f = figs();
    const placed = f.length === 2 && f.every((a) => pathEnds(a.original, "/main_figures.mff") && /\.pdf$/.test(a.asset) && a.sourceSig)
      && f[0].pageId === "pg_one" && f[1].pageId === "pg_two" && f[1].page === 2 && Math.abs(f[1].height - 80) < 1;
    await app.fillFigureAlts();
    const alt = figs()[0].alt === "Two panels from mosaic.";
    // Saved again in mosaic: page two moved to the front, page one made taller; each figure follows its own page
    const before = figs().map((a) => a.asset);
    await call("selftest_mosaic_document", [{ id: "pg_two", letters: "abc", height_mm: 80 }, { id: "pg_one", letters: "ab", height_mm: 95, alt: "Two panels from mosaic." }], made.path, false);
    for (let i = 0; i < 150 && figs()[0].asset === before[0]; i++) { await app.checkFigures(true); await wait(100); }
    f = figs();
    const followed = f[0].asset !== before[0] && f[0].page === 2 && Math.abs(f[0].height - 95) < 1 && f[1].page === 1 && f[1].pageId === "pg_two";
    const flashed = ((app.statusParts || {}).flash || {}).text || "";
    app.run("undo");
    await wait(30);
    const undone = figs()[0].asset === before[0] && figs()[0].page === 1;
    app.dirty = false;
    const got = { picker, told, placed, alt, followed, flashed: flashed.includes("updated from main_figures.mff"), undone };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, flashed, f: figs().map(({ asset, page, pageId, height }) => ({ asset, page, pageId, height })) });
  });

  await check("A mosaic document placed as figures, on a switch: mosaic makes the journal’s copy beside it (main_figures_cell.mff and .pdf) and the figures show the copy; ⌘Z puts back their own document", async () => {
    const made = await placeMosaicDocument();
    if (!made) return true;
    const switching = app.changeJournal("cell");
    const dlg = await nextDialog(100);
    const row = dlg ? [...dlg.querySelectorAll(".switch-item")].find((x) => x.querySelector(".switch-labels")) : null;
    const listed = !!row && row.textContent.includes("main_figures_cell.mff");
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    await switching;
    for (let i = 0; i < 900 && !mosaicFigs().every((a) => a.journalCopy); i++) await wait(100);
    const f = mosaicFigs();
    const copied = f.length === 2 && f.every((a) => pathEnds(a.journalCopy, "/main_figures_cell.mff") && pathEnds(a.original, "/main_figures.mff") && a.sourceSig)
      && await call("selftest_exists", f[0].journalCopy) && await call("selftest_exists", f[0].journalCopy.replace(/\.mff$/, ".pdf"));
    app.run("undo");
    await wait(50);
    const back = mosaicFigs().every((a) => !a.journalCopy);
    app.setJournal("nature");
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const got = { listed, copied, back };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, row: row && row.textContent, f: f.map((a) => a.journalCopy) });
  });

  await check("Exporting with figures from mosaic that lack the journal’s panel labels: asked first (Relabel, then Export; Export as They Are; Cancel); Don’t ask again keeps it from asking for this document", async () => {
    const made = await placeMosaicDocument();
    if (!made) return true;
    app.setJournal("cell");
    app.labelStates = null;
    const dir = await call("selftest_dir");
    const exporting = app.exportAs("pdf", `${dir}/mff-labels.pdf`);
    let ask = await nextDialog();
    const asked = !!ask && ask.textContent.includes("Give the figures Cell’s panel labels first?") && ask.textContent.includes("2 figures from mosaic have panel labels not in Cell’s style")
      && [...ask.querySelectorAll(".dialog-buttons button")].map((b) => b.textContent).join("|") === "Cancel|Export as They Are|Relabel, then Export";
    if (ask) [...ask.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Cancel")?.click();
    const cancelled = (await exporting) === null;
    // Don't ask again (kept in the document's settings), and Export as They Are: exported, and not asked after
    const exporting2 = app.exportAs("pdf", `${dir}/mff-labels.pdf`);
    ask = await nextDialog();
    if (ask) {
      ask.querySelector(".lf-never").checked = true;
      [...ask.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Export as They Are")?.click();
    }
    let panel = null;
    for (let i = 0; i < 900 && !(panel && panel.classList.contains("done")); i++) { await wait(100); panel = document.querySelector("dialog.export-panel"); }
    const exported = !!panel && panel.classList.contains("done") && mosaicFigs().every((a) => !a.journalCopy);
    if (panel) panel.querySelector(".export-ok")?.click();
    await exporting2;
    const never = app.settings.labelsBeforeExport === false && (await labelsBeforeExport(app)) === true && !dialogOpen();
    delete app.settings.labelsBeforeExport;
    app.setJournal("nature");
    app.prefs.last_journal = "nature";
    app.dirty = false;
    const got = { asked, cancelled, exported, never };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, ask: ask && ask.textContent.slice(0, 300) });
  });

  // Adding figures with progress past a second (addfigs.js, labapp workprogress.js; 9 Dec 2026:
  // "a progress bar for adding images if it will take longer than a second"), each add slowed on purpose
  // (selftest_slow_adds: every stage of reading a file waits that long first)
  const workEl = () => document.querySelector("#status .labapp-work");
  const workShown = () => { const el = workEl(); return !!el && !el.hidden && !el.classList.contains("done"); };
  // What the status bar shows, as it changes: watched (a MutationObserver), not looked at now and then,
  // as a window behind others has its timers slowed to once a second. seen.shown: when the progress
  // first showed and what it said; seen.steps: each "name:stage" it showed; seen.done: its "Added …";
  // seen.live: what the polite live region said; seen.when(): a promise for the progress showing
  const watchWork = () => {
    const t0 = performance.now();
    const seen = { shown: null, done: null, live: [], steps: [], any: false };
    let woke = null;
    const look = () => {
      const el = workEl();
      if (el && !el.hidden) seen.any = true;
      if (el && !el.hidden && !el.classList.contains("done")) {
        const name = el.querySelector(".labapp-work-name")?.textContent, step = el.querySelector(".labapp-work-step")?.textContent;
        if (!seen.shown) {
          const bar = el.querySelector(".labapp-work-bar");
          seen.shown = { at: performance.now() - t0, name, step, bar: bar?.getAttribute("role") === "progressbar" && bar.getAttribute("aria-valuenow") !== null };
          if (woke) woke();
        }
        if (!seen.steps.includes(`${name}:${step}`)) seen.steps.push(`${name}:${step}`);
      }
      if (el && el.classList.contains("done") && !seen.done) seen.done = el.textContent;
      const live = document.querySelector("#status .labapp-work-live");
      if (live && live.textContent && live.getAttribute("aria-live") === "polite" && !seen.live.includes(live.textContent)) seen.live.push(live.textContent);
    };
    const mo = new MutationObserver(look);
    mo.observe(document.getElementById("status"), { subtree: true, childList: true, attributes: true, characterData: true });
    const shownYet = new Promise((resolve) => { woke = resolve; });
    seen.when = (ms) => Promise.race([shownYet, wait(ms)]);
    return { seen, stop: () => mo.disconnect() };
  };
  const figsNow = () => { const out = []; v.state.doc.descendants((n, pos) => { if (n.type === N.figure) out.push({ ...n.attrs, pos }); return n.type !== N.figure; }); return out; };
  const addScene = async (paras = ["Methods paragraph.", "Results paragraph."]) => {
    app.dirty = false;
    await app.newDocument(true);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Adding figures")), ...paras.map((t) => N.paragraph.create(null, schema.text(t)))]));
  };
  const endOf = (text) => { let at = null; v.state.doc.descendants((n, pos) => { if (at === null && n.type === N.paragraph && n.textContent === text) at = pos + n.nodeSize - 1; return at === null; }); return at; };

  await check("Adding a figure that takes under a second shows no progress at all (nothing flashes), and the figure is placed and selected as before", async () => {
    await addScene();
    await call("selftest_slow_adds", 0);
    const pdf = await call("selftest_pdf_pages", 1, "quick_one.pdf");
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, endOf("Methods paragraph."))));
    const w = watchWork();
    const t0 = performance.now();
    try { await app.insertPicture(pdf); } finally { w.stop(); }
    const ms = performance.now() - t0;
    const seen = w.seen.any;
    const figs = figsNow();
    const sel = v.state.selection;
    const got = { fast: ms < 1000, seen: !seen, placed: figs.length === 1, selected: v.state.doc.textBetween(sel.from, sel.to) === "Figure caption.", after: !workEl() };
    app.dirty = false;
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, ms: Math.round(ms) });
  });

  await check("Adding a figure that takes over a second: the status bar shows its name, its stage and a progress bar after a second, then “Added …”; typing elsewhere meanwhile is fine, and the figure goes where the add began", async () => {
    await addScene();
    const pdf = await call("selftest_pdf_pages", 1, "slow_one.pdf");
    await call("selftest_slow_adds", 0.7);
    const r = {};
    const w = watchWork(), seen = w.seen;
    try {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, endOf("Methods paragraph."))));
      const placing = app.insertPicture(pdf);
      // (typing in the results paragraph while it works: not blocked, and the figure still goes after Methods)
      await wait(300);
      const at = endOf("Results paragraph.");
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
      v.dispatch(v.state.tr.insertText(" Typed meanwhile."));
      r.typed = v.state.doc.textContent.includes("Results paragraph. Typed meanwhile.");
      await placing;
      await wait(50);
      const top = []; v.state.doc.forEach((n) => top.push(n.type.name === "paragraph" ? n.textContent : n.type.name));
      r.where = top.join("|") === "title|Methods paragraph.|figure|Results paragraph. Typed meanwhile.";
      // (the cursor in the new figure's legend, as a quick add leaves it; its prompt may be filled in already)
      r.selected = v.state.selection.$from.parent.type === N.figcaption;
      // (its legend filled from it is a step of its own, taken back first: then the figure, the typing kept)
      for (let i = 0; i < 100 && v.state.doc.textContent.includes("Figure caption."); i++) await wait(50);
      for (let i = 0; i < 3 && figsNow().length; i++) undo(v.state, v.dispatch);
      r.undo = figsNow().length === 0 && v.state.doc.textContent.includes("Typed meanwhile.");
    } finally {
      w.stop();
      await call("selftest_slow_adds", 0);
    }
    app.dirty = false;
    const sh = seen.shown || {};
    r.shown = !!seen.shown && sh.at >= 950;
    r.at = Math.round(sh.at || 0);
    r.name = sh.name;
    r.step = sh.step;
    r.bar = sh.bar;
    r.added = seen.done === "Added slow_one.pdf";
    r.live = seen.live;
    const ok = r.shown && r.name === "slow_one.pdf" && /^(Reading figure|Preparing preview)…$/.test(r.step || "") && r.bar && r.typed && r.where && r.selected
      && r.added && seen.live.includes("Adding figures: slow_one.pdf") && seen.live.includes("Added slow_one.pdf") && r.undo;
    return ok || JSON.stringify(r);
  });

  await check("Cancel while a figure is being added leaves the document exactly as it was, with nothing to undo and no copy of the file left among its figures", async () => {
    await addScene();
    const pdf = await call("selftest_pdf_pages", 2, "cancelled_two.pdf");
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, endOf("Methods paragraph."))));
    const before = v.state.doc, depth = undoDepth(v.state), assets = JSON.stringify(await call("selftest_add_assets", app.docId));
    await call("selftest_slow_adds", 2.0);   // (long enough to be seen and cancelled with timers slowed: a window behind others)
    const r = {};
    try {
      const w = watchWork();
      const placing = app.insertPicture(pdf);
      await w.seen.when(4000);
      w.stop();
      r.shown = workShown();
      workEl()?.querySelector(".labapp-work-cancel")?.click();
      r.result = await placing;
      r.gone = !workEl();
    } finally {
      await call("selftest_slow_adds", 0);
    }
    // (what the add wrote taken out in the background: looked at for a moment)
    let left = "";
    for (let i = 0; i < 40; i++) { left = JSON.stringify(await call("selftest_add_assets", app.docId)); if (left === assets) break; await wait(50); }
    r.same = v.state.doc.eq(before);
    r.noUndo = undoDepth(v.state) === depth;
    r.noAsset = left === assets;
    r.noDialog = !dialogOpen();
    app.dirty = false;
    return (r.shown && r.result === null && r.gone && r.same && r.noUndo && r.noAsset && r.noDialog) || JSON.stringify({ ...r, left, assets });
  });

  await check("Several figure files dropped at once are added as one: the progress says file k of n, they go in in order where they were dropped, and one ⌘Z takes them all out", async () => {
    await addScene();
    const files = [];
    for (const name of ["drop_a.pdf", "drop_b.pdf", "drop_c.pdf"]) files.push(await call("selftest_pdf_pages", 1, name));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, endOf("Methods paragraph."))));
    await call("selftest_slow_adds", 0.5);   // (each file a second: its k of n seen however slowly the page asks)
    const r = { steps: new Set() };
    try {
      const w = watchWork();
      try { await app.dropFiles(files); } finally { w.stop(); }
      for (const st of w.seen.steps) { const m = /^(.*?):.*?(\d) of 3$/.exec(st); if (m) r.steps.add(`${m[1]}:${m[2]}`); }
    } finally {
      await call("selftest_slow_adds", 0);
    }
    const figs = figsNow();
    r.order = figs.map((f) => (f.original || "").split(/[\\/]/).pop()).join(",");
    r.kn = r.steps.has("drop_b.pdf:2") && r.steps.has("drop_c.pdf:3");
    const top = []; v.state.doc.forEach((n) => top.push(n.type.name === "paragraph" ? n.textContent : n.type.name));
    r.where = top.join("|") === "title|Methods paragraph.|figure|figure|figure|Results paragraph.";
    // (the legends filled from each figure are steps of their own, taken back first; the figures then go together)
    for (let i = 0; i < 100 && v.state.doc.textContent.includes("Figure caption."); i++) await wait(50);
    const counts = [];
    for (let i = 0; i < 8 && figsNow().length; i++) { undo(v.state, v.dispatch); counts.push(figsNow().length); }
    r.oneStep = figsNow().length === 0 && !counts.includes(1) && !counts.includes(2);
    r.counts = counts.join(",");
    r.steps = [...r.steps];
    app.dirty = false;
    return (r.order === "drop_a.pdf,drop_b.pdf,drop_c.pdf" && r.kn && r.where && r.oneStep) || JSON.stringify(r);
  });

  await check("Replace Figure File: three figures from pages of one PDF put onto a new four-page PDF at once, each on its own page, the page left over offered (unticked) as a new figure; one ⌘Z puts all three back", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const figs = () => { const out = []; v.state.doc.descendants((n, pos) => { if (n.type === N.figure) out.push({ ...n.attrs, pos }); return true; }); return out; };
    const pdf = await call("selftest_pdf_pages", 3, "replace_old.pdf");
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    const placing = app.insertPicture(pdf);
    let dlg = await settleDialog(placing);
    if (dlg) { dlg.querySelector(".pk-all")?.click(); dlg.querySelector(".dialog-buttons button.primary").click(); }
    await placing;
    // (each legend filled from its figure first: it moves the figures after it)
    for (let i = 0; i < 100 && v.state.doc.textContent.includes("Figure caption."); i++) await wait(50);
    await wait(100);
    const before = figs();
    const placed = before.length === 3 && before.map((a) => a.page).join(",") === "1,2,3";
    const pdf4 = await call("selftest_pdf_pages", 4, "replace_new.pdf");
    const replacing = replaceFigureFile(app, before[1].pos, { path: pdf4 });
    dlg = await settleDialog();
    for (let i = 0; i < 100 && !dlg; i++) { await wait(50); dlg = dialogOpen(); }
    const rows = dlg ? [...dlg.querySelectorAll(".rf-row")] : [];
    const mapped = rows.length === 3 && rows.map((r) => r.querySelector(".rf-page").value).join(",") === "1,2,3" && rows.every((r) => r.querySelector("img.rf-now") && r.querySelector("img.rf-new"));
    const scopes = !!dlg && dlg.querySelectorAll('input[name="rf-scope"]').length === 2 && dlg.querySelector('input[value="same"]').checked;
    const box = dlg && dlg.querySelector(".rf-place");
    const extra = !!box && !box.checked && dlg.querySelector(".rf-extra").textContent.includes("page 4");
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    await replacing;
    const after = figs();
    const replaced = after.length === 3 && after.every((a, i) => pathEnds(a.original, "/replace_new.pdf") && a.page === i + 1 && a.asset !== before[i].asset && a.id === before[i].id && a.autocrop);
    app.run("undo");
    await wait(30);
    const back = figs().length === 3 && figs().every((a, i) => a.asset === before[i].asset && pathEnds(a.original, "/replace_old.pdf"));
    // Insert ▸ Replace Figure File… is in the menu
    const menu = app.menuSpec().find((m) => m.title === "Insert").items.some((i) => i && i.title === "Replace Figure File…");
    app.dirty = false;
    const got = { placed, mapped, scopes, extra, replaced, back, menu };
    return Object.values(got).every(Boolean) || JSON.stringify(got);
  });

  await check("Link to the mosaic document: a figure placed as an exported PDF with its .mff beside it is offered on its right-click menu and listed by Check for Submission (a note); linked, it’s drawn from the .mff and follows it; ⌘Z puts it back", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    if (!(await placeMosaicFigure(app))) return true;   // (no mosaic here: nothing to check)
    const fig = () => { let a = null; v.state.doc.descendants((n, pos) => { if (n.type === N.figure) a = { ...n.attrs, pos }; return true; }); return a; };
    await app.checkFigures(true);
    const linkIssue = () => app.checkIssues().find((x) => x.fix && x.fix.key === "linkMosaic");
    for (let i = 0; i < 100 && !linkIssue(); i++) { await wait(50); if (i % 20 === 19) await app.checkFigures(true); }
    const issue = linkIssue();
    const listed = !!issue && issue.severity === "note" && issue.text.includes("main_figures_v1.mff");
    // (its right-click menu)
    const art = [...document.querySelectorAll(".prose-figure .figure-art")].pop();
    art.scrollIntoView();
    const r = art.getBoundingClientRect();
    art.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 10, clientY: r.top + 10, button: 2 }));
    await wait(40);
    const items = [...document.querySelectorAll(".context-menu .cm-item")].map((b) => b.firstElementChild.textContent);
    const offered = items.includes("Link to the mosaic document") && items.includes("Replace File…");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    // (then a click back in the text: the ribbon follows the selection there, as after any right-click)
    app.inputAt = { kind: "click", t: performance.now() };
    v.dispatch(v.state.tr.setSelection(TextSelection.atStart(v.state.doc)).setMeta("pointer", true));
    await wait(60);
    const before = fig();
    const linking = linkToMosaic(app);
    // (its AutoSave is off: said once, as when it's placed)
    const hint = await nextDialog(200);
    const told = !!hint && hint.textContent.includes("mosaic’s AutoSave is off for this figure");
    if (hint) hint.querySelector(".dialog-buttons button")?.click();
    await linking;
    const a = fig();
    const linked = pathEnds(a.original, "/main_figures_v1.mff") && !!a.sourceSig && !!a.pageId && a.id === before.id;   // (its picture may be the same bytes: mosaic drew the same document)
    app.run("undo");
    await wait(30);
    const back = pathEnds(fig().original, "/main_figures_v1.pdf") && fig().asset === before.asset;
    app.dirty = false;
    const got = { listed, offered, told, linked, back };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, items, issue: issue && issue.text, hint: hint && hint.textContent.slice(0, 200), a: { original: a.original, sourceSig: a.sourceSig, pageId: a.pageId, asset: a.asset, was: before.asset } });
  });

  await check("The ribbon: compact by default (names beside the icons, two rows), no tab taller than Home's two rows, Review and References fitting the window, Accept All behind Accept's arrow, Published Versions behind Check References'; View ▸ Compact Ribbon off gives the full ribbon, no tab taller than Home; hidden buttons stay hidden; the dropdowns show their choices", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const tabsList = ["home", "insert", "layout", "references", "review", "grammar", "view"];
    const body = () => document.querySelector(".ribbon-body");
    const measure = () => document.getElementById("ribbon").offsetHeight;
    const was = app.prefs.ribbonCompact;
    // (Published Versions shows only with an archive library: a stand-in one, the self-test's own
    // ARCHIVE_HOME, as the archive checks make, whatever ran before; archive left as it was found)
    const archiveWas = app.archive.present;
    await call("selftest_archive_setup");
    await app.archive.look();
    app.prefs.ribbonCompact = true;
    const compact = {}, over = {};
    for (const t of tabsList) { app.ribbon.select(t); compact[t] = measure(); over[t] = body().scrollWidth - body().clientWidth; }
    app.ribbon.select("review");
    // (a button by its name, shown or, where its group gave way to icons alone, in its aria-label: in a
    // window narrower than the tab, as a 1291 px one's References and Review, 12-14)
    const label = (text) => [...document.querySelectorAll(".ribbon-body .ribbon-btn")].find((b) => (b.querySelector(".label")?.textContent ?? b.getAttribute("aria-label")) === text);
    const r = {
      compact: body().classList.contains("compact") && Object.values(compact).every((h) => h <= 114),
      fits: over.review <= 0 && over.references <= 0 && over.insert <= 0,
      // (a response's buttons, in a paper with none: hidden)
      hidden: !label("Update Line Numbers") || label("Update Line Numbers").offsetParent === null,
      more: !!document.querySelector(".ribbon-body .ribbon-more .ribbon-split-arrow") && !label("Accept All"),
    };
    // (References: Published Versions behind Check References' arrow, its own button in the full ribbon)
    const arrowOf = (text) => label(text)?.closest(".ribbon-more")?.querySelector(".ribbon-split-arrow");
    app.ribbon.select("references");
    r.published = !label("Published Versions") && !!arrowOf("Check References")?.title.includes("Published Versions");
    app.ribbon.select("review");
    const markup = [...document.querySelectorAll(".ribbon-body select")].find((s) => s.title.startsWith("What changes look like"));
    r.filled = !!markup && markup.options.length === 4 && markup.options[0].textContent === "All Markup" && markup.value === (app.prefs.view.markup || "all");
    // The full ribbon: big buttons, a dropdown beside its button; no tab taller than Home
    await app.toggleRibbonCompact();
    const full = {};
    for (const t of tabsList) { app.ribbon.select(t); full[t] = measure(); }
    // (a Mac's only: Windows' Segoe UI and Linux's Arial look-alike are wider than the Mac's own font, so
    // a few of the full ribbon's labels take a third line there and Review and View come out taller.
    // The big buttons looked for on Home: View, the last measured, is wider than a 1291 px window and
    // every one of its groups gives way there, 12-14)
    app.ribbon.select("home");
    r.full = !body().classList.contains("compact") && !!document.querySelector(".ribbon-body .ribbon-btn.large")
      && (!IS_MAC || Object.values(full).every((h) => h <= full.home + 6));
    // (its own button while its group is drawn full size; where the tab is wider than the window and its
    // group gave way to the compact layout, behind the arrow again: ribbon.js fit)
    app.ribbon.select("references");
    const papers = label("Check References")?.closest(".ribbon-group");
    r.publishedFull = papers?.classList.contains("gave-way")
      ? !label("Published Versions") && !!arrowOf("Check References")?.title.includes("Published Versions")
      : !!label("Published Versions") && !arrowOf("Check References");
    await app.toggleRibbonCompact();
    r.backOn = app.prefs.ribbonCompact !== false && body().classList.contains("compact");
    app.prefs.ribbonCompact = was;
    app.ribbon.select("home");
    if (!archiveWas) { await call("selftest_archive_clear"); await app.archive.look(); }
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, compact, over, heights: full, papersGaveWay: !!papers?.classList.contains("gave-way") });
  });

  await check("Every ribbon tab fits the window, compact and full, at 1280 px, 1480 px and the window's own width, without archive and with an archive library (its buttons shown): groups from the last give way first, the full ribbon's to the compact layout, then to icons alone, their names in their callouts; a window widened again gives their names back", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const ribbon = document.getElementById("ribbon"), body = () => ribbon.querySelector(".ribbon-body");
    const was = app.prefs.ribbonCompact, tabWas = app.ribbon.current;
    // (every tab there is, the objects' too: a button added later can't run past the edge unnoticed)
    const tabs = app.ribbon.tabs.map((t) => t.id);
    const widths = [...new Set([1280, 1480, Math.round(document.getElementById("app").clientWidth)])];
    const over = {}, bare = {};
    // (the ribbon as wide as a window of w px: a resize, as the window gives one; the self-test's window
    // is hidden and draws no frames, so nothing here waits on one)
    const settle = async () => { window.dispatchEvent(new Event("resize")); await wait(30); };
    // (without archive, and with a stand-in archive library as the archive checks make one, its buttons
    // shown: Archive Folder, Published Versions, Check References' arrow; the self-test's own ARCHIVE_HOME)
    const archiveWas = app.archive.present;
    for (const withArchive of [false, true]) {
      await call(withArchive ? "selftest_archive_setup" : "selftest_archive_clear");
      if ((await app.archive.look()) !== withArchive) { over[withArchive ? "archive not set up" : "archive not cleared"] = true; continue; }
      for (const compact of [true, false]) {
        if ((app.prefs.ribbonCompact !== false) !== compact) await app.toggleRibbonCompact();
        for (const w of widths) {
          ribbon.style.width = `${w}px`;
          await settle();
          for (const t of tabs) {
            app.ribbon.select(t, "auto");
            const b = body(), past = b.scrollWidth - b.clientWidth;
            if (past > 0) over[`${withArchive ? "archive " : ""}${compact ? "compact" : "full"} ${w} ${t}`] = past;
            // (a button with no name showing still has it: its callout and what a screen reader says)
            for (const x of b.querySelectorAll(".ribbon-btn.bare")) if (!x.getAttribute("aria-label")) bare[t] = (bare[t] || 0) + 1;
          }
        }
      }
    }
    // Narrower, the last group gives way first; widened again, the names that fit back
    if (app.prefs.ribbonCompact === false) await app.toggleRibbonCompact();
    app.ribbon.select("review", "auto");
    ribbon.style.width = "900px";
    await settle();
    const groups = () => [...body().querySelectorAll(".ribbon-group")].filter((g) => !g.hidden);
    const narrow = groups().map((g) => !!g.querySelector(".ribbon-btn.bare"));
    const order = narrow.at(-1) === true && !narrow[0] && narrow.indexOf(true) > 0 && narrow.slice(narrow.indexOf(true)).every(Boolean);
    ribbon.style.width = "";
    await settle();
    // (back at the window's own width: the tab as fit() draws it afresh at that width, no more groups
    // as icons alone than at 900 px. Not every name back: in a window narrower than the tab needs with
    // all of them, as a 1291 px one (a 14" MacBook Pro beside Stage Manager's strip) is for Review's
    // 1478 px, its last groups rightly stay icons alone, 12-14)
    const bareGroups = () => groups().filter((g) => g.querySelector(".ribbon-btn.bare")).length;
    const sizesBack = app.ribbon.drawn.map((d) => d.size).join(), bareBack = bareGroups();
    app.ribbon.drawBody();
    const sizesFresh = app.ribbon.drawn.map((d) => d.size).join();
    const back = sizesBack === sizesFresh && bareBack <= narrow.filter(Boolean).length && body().scrollWidth <= body().clientWidth;
    if ((app.prefs.ribbonCompact !== false) !== (was !== false)) await app.toggleRibbonCompact();
    app.ribbon.select(tabWas, "auto");
    if (!archiveWas) { await call("selftest_archive_clear"); await app.archive.look(); }
    return (!Object.keys(over).length && !Object.keys(bare).length && order && back) || JSON.stringify({ over, bare, narrow, order, back, sizesBack, sizesFresh, widths });
  });

  await check("The full ribbon's Home a little too wide for the window: Styles, its last group, gives way to the compact ribbon's smaller chips, which gains the room, and File, first, keeps its big buttons", async () => {
    // (12-14: Styles' chips stayed full size when it gave way, so it gained nothing and File gave way
    // after it: in a 1291 px window, a 14" MacBook Pro's beside Stage Manager's strip, with History on)
    app.dirty = false;
    await app.newDocument(true);
    const ribbon = document.getElementById("ribbon"), body = () => ribbon.querySelector(".ribbon-body");
    const was = app.prefs.ribbonCompact, tabWas = app.ribbon.current;
    const settle = async () => { window.dispatchEvent(new Event("resize")); await wait(30); };
    const r = {};
    try {
      if (app.prefs.ribbonCompact !== false) await app.toggleRibbonCompact();
      app.ribbon.select("home", "auto");
      const sizes = () => app.ribbon.drawn.map((d) => d.size[0]).join("");
      const at = async (w) => { ribbon.style.width = `${w}px`; await settle(); return sizes(); };
      const allBig = (s) => !/[mb]/.test(s);
      // The narrowest ribbon with every group full size, found by halving; then a pixel narrower
      let lo = 300, hi = 3000;
      r.wide = allBig(await at(hi));
      while (r.wide && hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (allBig(await at(mid))) hi = mid; else lo = mid; }
      await at(hi);
      const styles = () => app.ribbon.drawn.find((d) => d.g.name === "Styles");
      const bigW = styles().el.offsetWidth;
      const just = await at(hi - 1);
      r.styles = styles().size === "medium" && styles().el.classList.contains("gave-way") && styles().el.offsetWidth < bigW;
      r.file = app.ribbon.drawn[0].g.name === "File" && app.ribbon.drawn[0].size === "large";
      r.fits = body().scrollWidth <= body().clientWidth;
      r.why = { at: hi, just, big: bigW, gave: styles().el.offsetWidth };
    } finally {
      ribbon.style.width = "";
      await settle();
      if ((app.prefs.ribbonCompact !== false) !== (was !== false)) await app.toggleRibbonCompact();
      app.ribbon.select(tabWas, "auto");
    }
    return (r.wide && r.styles && r.file && r.fits) || JSON.stringify(r);
  });

  await check("Home ▸ Styles shows each style as the journal prints it:Nature's Times New Roman headings, bold, Heading 3 italic; the in-house bioRxiv's Arial and blue Heading 1, Heading 3 upright; Numbered Headings puts 1, 1.1, 1.1.1 on them; switching back puts Nature's back", async () => {
    app.dirty = false;
    await app.newDocument(true);
    app.setJournal("nature");
    app.ribbon.select("home");
    const settled = async () => { await wait(30); for (let i = 0; i < 100 && app.uiFrame; i++) await wait(20); };
    await settled();
    const chip = (id) => document.querySelector(`.ribbon-body .style-chip.style-${id}`);
    const seen = (id) => { const c = chip(id), cs = c && getComputedStyle(c); return c ? { font: cs.fontFamily.split(",")[0].replace(/["']/g, ""), weight: cs.fontWeight, italic: cs.fontStyle === "italic", color: cs.color, size: parseFloat(cs.fontSize), text: c.textContent } : null; };
    const r = {};
    const n1 = seen("h1"), n3 = seen("h3"), nn = seen("normal");
    r.nature = n1?.font === "Times New Roman" && Number(n1.weight) >= 600 && n3?.italic && n1.size > nn.size && n1.text === "Heading 1";
    app.setJournal("biorxiv_house");
    await settled();
    const b1 = seen("h1"), b3 = seen("h3");
    // (its blue #1c4587, lightened on a dark ribbon)
    const blue = document.documentElement.dataset.theme === "dark" ? "rgb(153, 171, 201)" : "rgb(28, 69, 135)";
    r.biorxiv = b1?.font === "Arial" && b1.color === blue && b3 && !b3.italic;
    app.toggleNumbering();
    await settled();
    r.numbered = seen("h1")?.text === "1 Heading 1" && seen("h2")?.text === "1.1 Heading 2" && seen("h3")?.text === "1.1.1 Heading 3";
    app.toggleNumbering();
    app.setJournal("nature");
    await settled();
    r.back = JSON.stringify(seen("h1")) === JSON.stringify(n1);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, n1, n3, b1, b3, h1now: seen("h1") });
  });

  await check("The ribbon follows the selection: a figure’s, table’s, equation’s and code box’s own tabs (Home when you click away), References on a citation or a cross-reference, Review in a comment, on its card or in a co-author’s change, Home for selected text or a heading or a click on the empty page; a tab you click wins, and stays on plain text; typing, and the switch off, don’t switch", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const M = schema.marks;
    const t = (x, marks) => schema.text(x, marks);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [
      N.title.create(null, t("Ribbon")), N.heading.create({ level: 1 }, t("Introduction")),
      N.paragraph.create(null, [t("Trees "), N.citation.create({ keys: ["smith2020"] }), t(" grow "), N.math_inline.create({ tex: "x^2" }), t(" fast.")]),
      N.paragraph.create(null, [t("Plain then "), t("noted", [M.comment.create({ id: "cRibbon" })]), t(" and "), t("theirs", [M.insertion.create({ id: 901, author: "Nora" })]), t(" end.")]),
      N.paragraph.create(null, [t("As in "), N.xref.create({ target: "sec-intro" }), t(".")]),
      N.code_block.create({ lang: "bash" }, t("ls -l\ncd .."))]));
    app.comments.merge({ cRibbon: { thread: [{ author: "Nora", date: "", text: "Check this" }], resolved: false } });
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    cmd.insertFigure(await call("selftest_figure", app.docId))(v.state, v.dispatch);
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    cmd.insertTable(2, 2)(v.state, v.dispatch);
    const find = () => {
      const at = { cells: [] };
      v.state.doc.descendants((n, pos) => {
        if (n.type === N.figure) at.figure = pos;
        if (n.type === N.math_inline || n.type === N.math_display) at.math = pos;
        if (n.type === N.citation) at.citation = pos;
        if (n.type === N.xref) at.xref = pos;
        if (n.type === N.code_block) at.code = pos;
        if (n.type === N.table_cell) at.cells.push(pos);
        if (n.isText && at[n.text] == null) at[n.text] = pos;
        return true;
      });
      return at;
    };
    const settle = async () => { for (let i = 0; i < 100 && app.uiFrame; i++) await wait(20); };
    // (a click in the text: what ProseMirror's own clicks look like)
    const click = async (sel) => {
      app.inputAt = { kind: "click", t: performance.now() };
      v.dispatch(v.state.tr.setSelection(sel).setMeta("pointer", true));
      await settle();
      return app.ribbon.current;
    };
    const at0 = find();
    const cursor = (pos) => TextSelection.create(v.state.doc, pos);
    const tabs = () => [...document.querySelectorAll(".ribbon-tab")].map((b) => b.dataset.tab);
    const buttons = () => [...document.querySelectorAll(".ribbon-body .ribbon-btn")];
    // (by its name, shown or, where its group gave way to icons alone in a narrow window, its aria-label)
    const button = (label) => buttons().find((b) => (b.querySelector(".label")?.textContent ?? b.getAttribute("aria-label")) === label);
    const press = async (label) => { button(label)?.click(); await wait(50); await settle(); };
    const insertTab = app.ribbon.tabs.find((x) => x.id === "insert").groups.flatMap((g) => g.items.map((i) => i.label));
    // (a click in plain text first: what an earlier check last clicked, a figure on the CI, is still
    // the ribbon's last kind of selection, and clicking a figure then isn't a new kind: the tab
    // clicked by hand rightly stayed)
    const wantBefore = app.ribbon.lastWant;
    await click(cursor(at0["Plain then "] + 2));
    app.ribbon.select("insert");
    const r = {};
    r.insertTidy = insertTab.includes("Picture") && insertTab.includes("Table") && !insertTab.includes("Crop") && !insertTab.includes("Merge Cells");
    r.figure = (await click(NodeSelection.create(v.state.doc, at0.figure))) === "picture" && tabs().includes("picture");
    const figSeen = { tab: app.ribbon.current, sel: v.state.selection.node?.type.name || v.state.selection.$from.parent.type.name, tabs: tabs(), lastWant: wantBefore };
    r.pictureTools = ["Crop", "To the Drawing", "Whole Page", "Replace Picture", "Choose Page", "Alt Text", "Relabel"].every((l) => !!button(l));
    // A clicked figure stays selected (a moment later WebKit reports the selection around it again,
    // which ProseMirror read as its legend's text); a click in the legend then puts the cursor there
    await wait(300);
    await settle();
    r.staysSelected = v.state.selection.node?.type === N.figure && app.ribbon.current === "picture";
    const fdom = v.nodeDOM(find().figure);
    const cap = fdom.querySelector(".figure-caption");
    fdom.scrollIntoView({ block: "center" });
    const box = cap.getBoundingClientRect();
    const mouse = { bubbles: true, cancelable: true, clientX: box.left + 40, clientY: box.top + box.height / 2, button: 0, view: window };
    cap.firstElementChild.dispatchEvent(new MouseEvent("mousedown", mouse));
    cap.firstElementChild.dispatchEvent(new MouseEvent("mouseup", mouse));
    await wait(100);
    await settle();
    r.legendClick = v.state.selection.empty && v.state.selection.$from.parent.type === N.figcaption;
    r.back = (await click(cursor(at0["Plain then "] + 2))) === "home" && !tabs().includes("picture");
    // (a tab you open yourself stays when you click in plain text)
    app.ribbon.select("insert");
    r.handStays = (await click(cursor(at0["Plain then "] + 4))) === "insert";
    r.table = (await click(cursor(at0.cells[0] + 1))) === "table" && tabs().includes("table");
    const rows = () => { let n = 0; v.state.doc.descendants((x) => { if (x.type === N.table_row) n++; return true; }); return n; };
    const rowsBefore = rows();
    await press("Insert Above");
    r.rowAbove = rows() === rowsBefore + 1 && app.ribbon.current === "table";
    r.equation = (await click(NodeSelection.create(v.state.doc, find().math))) === "equation" && tabs().includes("equation");
    await press("Numbered");
    r.numbered = v.state.selection.node?.type === N.math_display && v.state.selection.node.attrs.tex === "x^2" && app.ribbon.current === "equation";
    await press("Inline");
    r.inline = v.state.selection.node?.type === N.math_inline && app.ribbon.current === "equation";
    let at = find();
    r.citation = (await click(NodeSelection.create(v.state.doc, at.citation))) === "references" && !!button("Edit Citation") && !button("Edit Citation").disabled;
    r.comment = (await click(cursor(at.noted + 2))) === "review" && !!button("Reply") && !button("Reply").disabled && !button("Resolve").disabled;
    await click(cursor(at["Plain then "] + 2));
    r.theirs = (await click(cursor(at.theirs + 2))) === "review";
    r.home = (await click(TextSelection.create(v.state.doc, at["Plain then "], at["Plain then "] + 5))) === "home";
    await click(cursor(at["Plain then "] + 2));
    r.heading = (await click(cursor(at.Introduction + 3))) === "home";
    r.backAgain = (await click(cursor(at["Plain then "] + 2))) === "home";
    r.xref = (await click(NodeSelection.create(v.state.doc, find().xref))) === "references";
    // A comment's card clicked (comments.js goTo): Review; then plain text: Home
    await click(cursor(find()["Plain then "] + 2));
    app.comments.goTo("cRibbon");
    await settle();
    r.card = app.ribbon.current === "review" && (await click(cursor(find()["Plain then "] + 2))) === "home";
    // The cursor in a code box: its Code tab; Remove Box makes it paragraphs again, and the tab goes
    r.code = (await click(cursor(find().code + 3))) === "code" && tabs().includes("code") && !!button("Language");
    await press("Remove Box");
    r.codeRemoved = find().code == null && !tabs().includes("code") && app.ribbon.current === "home";
    // A click on the empty page round the text: Home, from a tab you opened too
    app.ribbon.select("view");
    const holder = document.getElementById("page-holder");
    holder.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, view: window }));
    holder.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, button: 0, view: window }));
    await settle();
    r.blank = app.ribbon.current === "home";
    app.ribbon.select("insert");
    // A tab you click wins until the selection changes kind
    await click(cursor(find().cells[0] + 1));
    app.ribbon.select("layout");
    r.yours = (await click(cursor(find().cells[1] + 1))) === "layout" && (await click(cursor(find()["Plain then "] + 2))) === "layout";
    // Typing doesn't switch: Track Changes on, your own change typed (at the end) and clicked in
    await click(cursor(find()[" end."] + 4));
    app.run("trackToggle");
    v.dispatch(v.state.tr.insertText(" new words"));
    await settle();
    const own = find()[" new words"];
    r.typing = app.ribbon.current === "layout" && (await click(cursor(own + 3))) === "layout";
    app.run("trackToggle");
    // Inserting a table from the Insert tab: its tab, as in Word
    app.ribbon.select("insert");
    app.run("insertTable");
    await settle();
    r.inserted = app.ribbon.current === "table";
    // The switch off: the objects' tabs still come and go, nothing switches
    app.prefs.ribbonAuto = false;
    await click(cursor(find()["Plain then "] + 2));
    r.off = (await click(NodeSelection.create(v.state.doc, find().figure))) === "insert" && tabs().includes("picture");
    delete app.prefs.ribbonAuto;
    await click(cursor(find()["Plain then "] + 2));
    app.ribbon.select("home");
    app.comments.clear(["cRibbon"]);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, figSeen, current: app.ribbon.current, tabs: tabs(), box: [Math.round(box.left), Math.round(box.top), Math.round(box.height)] });
  });

  await check("Supplementary Information: numbered on its own and named in the journal's way (Nature's Extended Data, PLOS's S1 Fig), moved in and out by its figures, a data file in it, in the Cross-reference box, exported as a file of its own, and kept in a file of its own, linked", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Supplement check")),
      N.heading.create({ level: 1 }, t("Results")), N.paragraph.create(null, [t("As shown here.")])]));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    const info = await call("selftest_figure", app.docId);
    cmd.insertFigure(info)(v.state, v.dispatch);
    const r = {};
    const figAt = () => { let at = null; v.state.doc.descendants((n, pos) => { if (n.type === N.figure && at === null) at = pos; return true; }); return at; };
    const figId = () => v.state.doc.nodeAt(figAt()).attrs.id;
    // A reference to it, then the figure into the supplement
    const para = () => { let at = null; v.state.doc.descendants((n, pos) => { if (n.type === N.paragraph && n.textContent.startsWith("As shown") && at === null) at = pos; return true; }); return at; };
    v.dispatch(v.state.tr.insert(para() + 1 + "As shown".length, [t(" in "), N.xref.create({ target: figId() })]));
    app.moveObjectToSupplement(figAt());
    await wait(200);
    const xrefText = () => document.querySelector(".ProseMirror span.xref")?.textContent;
    r.moved = /^sfig-/.test(figId()) && xrefText() === "Extended Data Fig. 1";
    r.band = document.querySelector(".ProseMirror .supp-title")?.textContent === "Supplementary Information";
    r.legend = (getComputedStyle(document.querySelector(".ProseMirror .prose-figure")).getPropertyValue("--label") || "").includes("Extended Data Fig. 1 |");
    // Another journal: its names
    app.setJournal("plos_genetics");
    await wait(200);
    r.plos = xrefText() === "S1 Fig" && document.querySelector(".ProseMirror .supp-title")?.textContent === "Supporting information";
    // A data file, numbered S1 Data there
    insertDataFile({ asset: info.asset, name: "variants.xlsx", bytes: 1234 })(v.state, v.dispatch);
    await wait(200);
    r.data = (getComputedStyle(document.querySelector(".ProseMirror .prose-data-file")).getPropertyValue("--label") || "").includes("S1 Data")
      && document.querySelector(".ProseMirror .data-name")?.textContent === "variants.xlsx";
    // The Cross-reference box lists it with its words, and the headings
    const targets = app.targets();
    r.targets = targets.some((x) => x.label === "S1 Fig") && targets.some((x) => x.label === "S1 Data") && targets.some((x) => x.heading && x.text === "" && x.label === "Results");
    // Exported: the PDF, and the supplement beside it
    const p = app.exportAs("pdf", `${dir}/supp.pdf`);
    for (let i = 0; i < 600; i++) { const dlg = document.querySelector("dialog.export-panel"); if (dlg && (dlg.classList.contains("done") || dlg.classList.contains("failed"))) { dlg.querySelector(".export-ok")?.click(); break; } await wait(200); }
    await p;
    r.exported = await call("selftest_exists", `${dir}/supp.pdf`) && await call("selftest_exists", `${dir}/supp \u2013 Supporting information.pdf`);
    // In a file of its own, linked: the card here, the numbers still right; and back in
    app.path = `${dir}/supp-main.prose`;
    await app.save(false);
    const res = await app.supplementToOwnFile(`${dir}/supp-main – Supporting information.prose`);
    await wait(200);
    r.ownFile = !!res && supplementOf(v.state.doc)?.linked && xrefText() === "S1 Fig" && !!document.querySelector(".ProseMirror .prose-supplement-link b")
      && await call("selftest_exists", `${dir}/supp-main – Supporting information.prose`);
    await app.supplementBringIn();
    await wait(200);
    r.back = supplementOf(v.state.doc) && !supplementOf(v.state.doc).linked && xrefText() === "S1 Fig";
    // Moved back into the main text: a main figure again
    app.moveObjectToMain(figAt());
    await wait(200);
    r.main = /^fig-/.test(figId()) && xrefText() === "Fig 1";
    app.setJournal("nature");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, xref: xrefText() });
  });

  await check("Supplementary figures placed in the text: under a Supplementary Figures heading numbered on their own in the journal's names, the main text's going on; Numbered As on the Picture tab makes one Extended Data, ⌘Z puts it back; another journal renames them", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Parts check")), N.paragraph.create()]));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    const info = await call("selftest_figure", app.docId);
    cmd.insertFigure(info)(v.state, v.dispatch);
    let made = null;
    v.state.doc.descendants((n) => { if (n.type === N.figure && !made) made = n; return !made; });
    const fig = (id, legend) => N.figure.create({ ...made.attrs, id }, N.figcaption.create(null, t(legend)));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Parts check")),
      N.heading.create({ level: 1 }, t("Results")), N.paragraph.create(null, [t("As in "), N.xref.create({ target: "fig-a" }), t(", "), N.xref.create({ target: "fig-b" }), t(" and "), N.xref.create({ target: "fig-c" }), t(".")]),
      fig("fig-a", "Main one."), N.heading.create({ level: 1 }, t("Supplementary Figures")), fig("fig-b", "Supplementary one."),
      N.heading.create({ level: 1 }, t("Discussion")), fig("fig-c", "Main two.")]));
    await wait(200);
    const labels = () => { const out = [...document.querySelectorAll(".ProseMirror .prose-figure")].map((el) => (getComputedStyle(el).getPropertyValue("--label") || "").replace(/^["']|["']$/g, "")); return [0, 1, 2].map((i) => out[i] || ""); };
    const refs = () => [...document.querySelectorAll(".ProseMirror span.xref")].map((el) => el.textContent);
    const r = {};
    r.heading = labels()[1].includes("Supplementary Figure 1") && labels()[2].includes("Fig. 2") && refs().join("|") === "Fig. 1|Supplementary Fig. 1|Fig. 2";
    // The main text's second figure set Extended Data, on the Picture tab
    let at = null;
    v.state.doc.descendants((n, pos) => { if (n.attrs && n.attrs.id === "fig-c") at = pos; return at === null; });
    // (a click, as ProseMirror's own: the Picture tab comes up)
    app.inputAt = { kind: "click", t: performance.now() };
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, at)).setMeta("pointer", true));
    for (let i = 0; i < 100 && (app.uiFrame || app.ribbon.current !== "picture"); i++) await wait(20);
    // (the Numbered As list: its title, as a narrow window's ribbon shows no group names)
    const select = [...document.querySelectorAll(".ribbon-body select.ribbon-select")].find((el) => el.title.startsWith("Which figures this figure is numbered with"));
    r.offered = (!!select && [...select.options].map((o) => o.value).join(",") === ",main,supp,extended" && select.value === ""
      && select.options[0].textContent === "Automatic: Fig. 2" && select.options[3].textContent === "Extended Data: Extended Data Fig. 1")
      || JSON.stringify({ tab: app.ribbon.current, options: select ? [...select.options].map((o) => o.value + "=" + o.textContent) : null, value: select?.value });
    if (select) { select.value = "extended"; select.dispatchEvent(new Event("change")); }
    await wait(200);
    r.extended = labels()[2].includes("Extended Data Fig. 1") && refs()[2] === "Extended Data Fig. 1" && v.state.doc.nodeAt(at).attrs.part === "extended";
    // (⌘Z: only if the choice was made, else it would take back the document itself)
    if (r.extended) undo(v.state, v.dispatch);
    await wait(200);
    r.undone = labels()[2].includes("Fig. 2") && !v.state.doc.nodeAt(at).attrs.part;
    // Another journal: its names, and back
    app.setJournal("science");
    await wait(200);
    r.science = labels()[1].includes("Fig. S1") && refs().join("|") === "Fig. 1|fig. S1|Fig. 2";
    app.setJournal("nature");
    await wait(200);
    r.back = refs().join("|") === "Fig. 1|Supplementary Fig. 1|Fig. 2";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, labels: labels(), refs: refs() });
  });

  await check("Legend labels by hand: the Picture tab's Legend Label takes a figure's label out or sets its words, ⌘Z puts it back, another journal keeps it; a panel label taken out with Backspace, put back with the right-click menu's Use Automatic; the others numbered as before", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Labels check")), N.paragraph.create()]));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    const info = await call("selftest_figure", app.docId);
    cmd.insertFigure(info)(v.state, v.dispatch);
    let made = null;
    v.state.doc.descendants((n) => { if (n.type === N.figure && !made) made = n; return !made; });
    const fig = (id, parts) => N.figure.create({ ...made.attrs, id, panels: "" }, N.figcaption.create(null, parts.map((x) => (typeof x === "string" ? t(x) : x))));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Labels check")),
      N.heading.create({ level: 1 }, t("Results")), N.paragraph.create(null, [t("As in "), N.xref.create({ target: "fig-a" }), t(", "), N.xref.create({ target: "fig-b" }), t(" and "), N.xref.create({ target: "fig-c" }), t(".")]),
      fig("fig-a", ["Trees."]), fig("fig-b", ["Leaf sections. ", N.panel_label.create({ letters: "v" }), t(" Vasculature.")]), fig("fig-c", ["Roots."])]));
    await wait(200);
    const views = () => [...document.querySelectorAll(".ProseMirror .prose-figure")];
    const labelOf = (i) => (getComputedStyle(views()[i]).getPropertyValue("--label") || "").replace(/^["']|["']$/g, "");
    const refs = () => [...document.querySelectorAll(".ProseMirror span.xref")].map((el) => el.textContent);
    const posOf = (id) => { let at = null; v.state.doc.descendants((n, pos) => { if (at === null && n.attrs && n.attrs.id === id) at = pos; return at === null; }); return at; };
    const r = {};
    // The second figure, selected: the Picture tab's Legend Label list
    app.inputAt = { kind: "click", t: performance.now() };
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, posOf("fig-b"))).setMeta("pointer", true));
    for (let i = 0; i < 100 && (app.uiFrame || app.ribbon.current !== "picture"); i++) await wait(20);
    const select = () => [...document.querySelectorAll(".ribbon-body select.ribbon-select")].find((el) => el.title.startsWith("The label at the start of this figure's legend"));
    const sel = select();
    r.offered = (!!sel && [...sel.options].map((o) => o.value).join(",") === "auto,own,none" && sel.value === "auto" && sel.options[0].textContent === "Automatic: Fig. 2 |")
      || JSON.stringify({ tab: app.ribbon.current, options: sel ? [...sel.options].map((o) => o.value + "=" + o.textContent) : null });
    if (sel) { sel.value = "none"; sel.dispatchEvent(new Event("change")); }
    await wait(200);
    r.removed = v.state.doc.nodeAt(posOf("fig-b")).attrs.label === "" && views()[1].classList.contains("label-off") && labelOf(2).includes("Fig. 3");
    if (r.removed) undo(v.state, v.dispatch);
    await wait(100);
    r.undone = v.state.doc.nodeAt(posOf("fig-b")).attrs.label === null && !views()[1].classList.contains("label-off");
    // Its own words (the dialog answered): shown, marked, kept through another journal
    const ask = app.askText;
    app.askText = async () => "Figure S9.";
    try {
      v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, posOf("fig-b"))));
      await wait(100);
      const s2 = select();
      if (s2) { s2.value = "own"; s2.dispatchEvent(new Event("change")); }
      for (let i = 0; i < 50 && v.state.doc.nodeAt(posOf("fig-b")).attrs.label !== "Figure S9."; i++) await wait(20);
    } finally { app.askText = ask; }
    r.own = labelOf(1).startsWith("Figure S9.") && views()[1].classList.contains("label-own") && refs().join("|") === "Fig. 1|Fig. 2|Fig. 3";
    app.setJournal("science");
    await wait(200);
    r.science = labelOf(1).startsWith("Figure S9.") && labelOf(2).startsWith("Fig. 3");
    app.setJournal("nature");
    await wait(200);
    // The panel label "v": selected, Backspace takes it out (shown faintly), Use Automatic puts it back
    let vAt = null;
    v.state.doc.descendants((n, pos) => { if (vAt === null && n.type === N.panel_label) vAt = pos; return vAt === null; });
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, vAt)));
    v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace", keyCode: 8 })));
    await wait(100);
    const pl = document.querySelector(".ProseMirror .prose-figure .panel-label");
    r.panelOff = v.state.doc.nodeAt(vAt)?.type === N.panel_label && v.state.doc.nodeAt(vAt).attrs.off === true && !!pl && pl.classList.contains("label-off");
    const items = labelMenuItems(app, posOf("fig-b"), vAt, labels.nums, objectLabel);
    const panelMenu = items.find((x) => x.label === "Panel Label");
    const sub = panelMenu ? await panelMenu.submenu() : [];
    const back = sub.find((x) => /^Use Automatic/.test(x.label));
    r.menu = (!!back && !back.disabled && items.some((x) => x.label === "Legend Label")) || JSON.stringify(items.map((x) => x.label).concat(sub.map((x) => x.label)));
    if (back) back.run();
    await wait(100);
    r.panelBack = v.state.doc.nodeAt(vAt).attrs.off === false && !document.querySelector(".ProseMirror .prose-figure .panel-label.label-off");
    app.dirty = false;
    return Object.values(r).every((x) => x === true) || JSON.stringify({ ...r, labels: [0, 1, 2].map(labelOf), refs: refs() });
  });

  // Typing as ProseMirror does: its input handlers first (input rules, figure references, house
  // style, abbreviations), then the text itself if none took it
  const typeText = async (text) => {
    for (const ch of text) {
      const { from, to } = v.state.selection;
      if (!v.someProp("handleTextInput", (f) => f(v, from, to, ch))) v.dispatch(v.state.tr.insertText(ch, from, to));
      // (the conversions run as microtasks: no timer, which a hidden window slows to a second)
      await Promise.resolve();
      await Promise.resolve();
    }
    await wait(30);
  };
  const backspace = () => v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace", keyCode: 8 })));

  await check("House style as you type: P values, a closed-up unit, a range in the journal's way, Backspace straight after keeps what was typed; Check for Submission's Fix puts the rest in style", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const j = app.journal();
    const saved = j.house_style;
    j.house_style = { p: { letter: "P", italic: true, space: true, zero: true }, unit_space: "nbsp", range: "–", thousands: { sep: ",", from: 4 } };
    const r = {};
    try {
      v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("House")), N.paragraph.create()]));
      v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
      await typeText("Trees differed (p<0.05) ");
      const para = () => v.state.doc.lastChild.textContent;
      r.p = para().startsWith("Trees differed (P\u00A0<\u00A00.05)");
      let italicP = false;
      v.state.doc.lastChild.forEach((n) => { if (n.isText && n.text.startsWith("P") && n.marks.some((m) => m.type.name === "em")) italicP = true; });
      r.italic = italicP;
      await typeText("in 10kb ");
      r.unit = para().includes("10\u00A0kb ");
      // Backspace straight after: what was typed
      await typeText("windows of 3-5 ");
      r.range = para().includes("3–5 ");
      backspace();
      await wait(30);
      r.undo = para().includes("3-5");
      // Check for Submission's Fix: the rest of the document
      v.dispatch(v.state.tr.insertText(" and 12345 reads", v.state.doc.content.size - 1));
      const issue = app.checkIssues().find((i) => i.fix && i.fix.key === "houseStyle");
      r.check = !!issue;
      if (issue) await app.checkFix(issue.fix);
      r.fixed = para().includes("12,345 reads") && para().includes("3–5");
    } finally { j.house_style = saved; }
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, text: v.state.doc.lastChild.textContent });
  });

  await check("Capitals as you type: a sentence's first word gets its capital, after “(Fig. 1b).” and “37 °C.” too, but not a word after “)”, “Fig.” or “et al.”; Backspace straight after keeps what was typed; the Mac is asked for none", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Capitals")), N.paragraph.create()]));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    const para = () => v.state.doc.lastChild.textContent;
    await typeText("the trees grew (Fig. 1a) and then died (Fig. 1b). so they were kept at 37 °C. then Smith et al. showed it. ");
    r.typed = para() === "The trees grew (Fig. 1a) and then died (Fig. 1b). So they were kept at 37 °C. Then Smith et al. showed it. ";
    await typeText("it ");
    backspace();
    await wait(30);
    r.undo = para().endsWith("showed it. it ");
    await typeText("went.");
    r.kept = para().endsWith("showed it. it went.");
    r.mac = v.dom.getAttribute("autocapitalize") === "off";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, text: para() });
  });

  await check("Numbers under ten and ordinals as you type: “3 trees” becomes “three trees” once the next word is typed, “5 mm” stays, Backspace keeps what was typed; “3rd” on the line for Nature, “2nd” raised where the journal doesn't say; right-click ▸ Keep as Typed puts one back and Check's Fix leaves it", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const j = app.journal();
    const saved = j.house_style;
    const r = {};
    try {
      j.house_style = { ...saved, small: "words" };
      r.nature = saved.ordinal === "line";
      v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Numbers")), N.paragraph.create()]));
      v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
      const para = () => v.state.doc.lastChild.textContent;
      const raised = (x) => { let up = null; v.state.doc.lastChild.forEach((n) => { if (n.isText && n.text === x) up = n.marks.some((m) => m.type.name === "superscript"); }); return up; };
      await typeText("We sampled 3 trees and cut 5 mm pieces on the 3rd day ");
      r.typed = para() === "We sampled three trees and cut 5 mm pieces on the 3rd day " && !v.dom.querySelector(".ProseMirror p sup");
      await typeText("with 4 leaves ");
      r.leaves = para().endsWith("with four leaves ");
      backspace();
      await wait(30);
      r.undo = para().endsWith("with 4 leaves ");
      // (a journal that doesn't settle ordinals: raised, as Word does)
      j.house_style = { ...saved, small: "words", ordinal: undefined };
      await typeText("and the 2nd one.");
      r.raised = raised("nd") === true;
      // Right-click "three": Keep as Typed
      const at = para().indexOf("three") + v.state.doc.content.size - v.state.doc.lastChild.nodeSize + 3;
      const c = v.coordsAtPos(at);
      document.elementFromPoint(c.left, (c.top + c.bottom) / 2)?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: c.left, clientY: (c.top + c.bottom) / 2, button: 2 }));
      let item = null;
      for (let i = 0; i < 40 && !item; i++) { await wait(25); item = [...document.querySelectorAll(".context-menu .cm-item")].find((b) => /^Keep as Typed/.test(b.textContent)); }
      r.menu = !!item;
      if (item) item.click();
      await wait(40);
      r.kept = para().startsWith("We sampled 3 trees") && (app.settings.houseKeep || []).length === 1;
      // Check's Fix: the rest in style, the kept one left
      const issue = app.checkIssues().find((i) => i.fix && i.fix.key === "houseStyle");
      if (issue) await app.checkFix(issue.fix);
      r.check = !!issue && para().startsWith("We sampled 3 trees") && para().includes("with four leaves");
    } finally { j.house_style = saved; app.contextMenu?.close?.(); }
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, text: v.state.doc.lastChild.textContent });
  });

  await check("Legends in the journal's way: Nature's “Fig. 1 |” and bold title, panel letters a, typed restyled; switching to Cell makes them (A) with the title on its own line and each panel on a line of its own, and back to Nature exactly; the title and panels marked for the pages and exports", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    const t = (text, ...marks) => schema.text(text, marks.map((m) => schema.marks[m].create()));
    const r = {};
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Legends")), N.paragraph.create(null, t("Some text.")),
      N.figure.create({ id: "fig-leg01", asset: info.asset, width: 120, height: info.height, autocrop: true }, N.figcaption.create())]));
    let capPos = null;
    v.state.doc.descendants((n, pos) => { if (n.type === N.figcaption) capPos = pos + 1; return capPos === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, capPos)));
    await typeText("Growth of the trees. (A) Height. (B) Width.");
    await wait(80);
    const cap = () => { let c = null; v.state.doc.descendants((n) => { if (n.type === N.figcaption) c = n; return !c; }); return c; };
    const bold = (c, x) => { let b = false; c.forEach((n) => { if (n.isText && n.text === x && n.marks.some((m) => m.type.name === "strong")) b = true; }); return b; };
    r.typed = cap().textContent === "Growth of the trees. a, Height. b, Width." && bold(cap(), "a") && bold(cap(), "b");
    const figEl = document.querySelector(".ProseMirror figure.prose-figure figcaption");
    r.label = getComputedStyle(figEl, "::before").content.includes("Fig. 1 | ");
    r.title = figEl.querySelector(".legend-title")?.textContent === "Growth of the trees.";
    const nature = cap();
    // Switching to Cell: the row ticked, Apply: (A) and the title on a line of its own
    const switching = app.changeJournal("cell");
    const dlg = await settleDialog(switching);
    r.row = !!dlg && !!dlg.querySelector(".switch-legends:checked");
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    await switching;
    await wait(80);
    r.cell = cap().textContent === "Growth of the trees. (A) Height. (B) Width." && bold(cap(), "(A)");
    r.line = !!document.querySelector(".ProseMirror figcaption br.legend-title-break");
    r.cellLabel = getComputedStyle(document.querySelector(".ProseMirror figure.prose-figure figcaption"), "::before").content.includes("Figure 1. ");
    // (each panel on a line of its own: (B) on a new line; (A) already follows the title's break)
    r.panelLines = document.querySelectorAll(".ProseMirror figcaption br.legend-panel-break").length === 1;
    // Back to Nature: the same legend again
    const back = app.changeJournal("nature");
    const dlg2 = await settleDialog(back);
    if (dlg2) dlg2.querySelector(".dialog-buttons button.primary").click();
    await back;
    await wait(80);
    r.back = cap().eq(nature);
    r.nature = !document.querySelector(".ProseMirror figcaption br.legend-panel-break");
    // The pages and exports: the title marked for the filter, which prints it bold after "Fig. 1 |"
    // (tests/test_legends.py); a saved document keeps one run of text
    const pd = docToPandoc(v.state.doc, app.meta, app.pandocOpts(v.state.doc));
    r.marked = JSON.stringify(pd.blocks).includes("prose-legend-title") && !JSON.stringify(docToPandoc(v.state.doc, app.meta).blocks).includes("prose-legend-title");
    r.panelsMarked = JSON.stringify(pd.blocks).includes("prose-panel") && !JSON.stringify(docToPandoc(v.state.doc, app.meta).blocks).includes("prose-panel");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, text: cap().textContent });
  });

  // Font for Whole Document (Format ▸ Font for Whole Document…, docstyles.js): his font over the
  // one Nature's guidelines ask for, on the page, the pages and the status bar; kept on a journal
  // switch (its row unticked); Use Nature's Font takes it off again
  await check("Font for Whole Document: his font over Nature's, kept on a switch, and back to Nature's", async () => {
    const r = {};
    if (app.settings.journal !== "nature") app.setJournal("nature");
    app.settings.styles = {};
    app.settings.font = null;
    app.applyGeometry();
    app.updateStatus();
    const page = () => document.getElementById("page").style;
    const status = () => document.querySelector("#status .status-font")?.textContent || "";
    r.nature = page().getPropertyValue("--normal-font").includes("Times New Roman") && status().startsWith("Times New Roman 12 pt · Nature");
    const opening = app.wholeFontDialog();
    const dlg = await settleDialog(opening);
    r.says = !!dlg && dlg.textContent.includes("Nature’s font is in use") && dlg.textContent.includes("12-point Times New Roman");
    if (dlg) {
      dlg.querySelector(".wf-font").value = [...dlg.querySelectorAll(".wf-font option")].some((o) => o.value === "Arial") ? "Arial" : dlg.querySelector(".wf-font option").value;
      dlg.querySelector(".wf-size").value = "11";
      dlg.querySelector(".dialog-buttons button.primary").click();
    }
    await opening;
    const font = app.settings.font?.font;
    app.updateStatus();
    r.set = app.settings.font?.size === 11 && page().getPropertyValue("--size") === "11pt" && page().getPropertyValue("--h1-size") === "13pt"
      && page().getPropertyValue("--normal-font").includes(font) && status().includes("your font");
    await app.render();
    r.rendered = !(app.statusParts.render && app.statusParts.render.error);
    // A switch keeps it: the row offering Cell's fonts is there, unticked
    const switching = app.changeJournal("cell");
    const sw = await settleDialog(switching);
    const row = sw && [...sw.querySelectorAll(".switch-item")].find((x) => x.textContent.includes("in place of your own"));
    r.row = !!row && !row.querySelector("input").checked;
    if (sw) sw.querySelector(".dialog-buttons button.primary").click();
    await switching;
    r.kept = app.settings.journal === "cell" && app.settings.font?.font === font && app.settings.font?.size === 11 && page().getPropertyValue("--size") === "11pt";
    const back = app.changeJournal("nature");
    const sw2 = await settleDialog(back);
    if (sw2) sw2.querySelector(".dialog-buttons button.primary").click();
    await back;
    // Back to Nature's font
    const again = app.wholeFontDialog();
    const dlg2 = await settleDialog(again);
    const journalBtn = dlg2 && [...dlg2.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Use Nature’s Font");
    r.button = !!journalBtn;
    if (journalBtn) journalBtn.click(); else if (dlg2) dlg2.querySelector(".dialog-buttons button:not(.primary)").click();
    await again;
    app.updateStatus();
    r.back = app.settings.font == null && page().getPropertyValue("--size") === "12pt" && status().includes("Nature");
    app.settings.font = null;
    app.settings.styles = {};
    app.applyGeometry();
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  // Layout ▸ Theme and a journal switch's "Use the journal's fonts in place of your own" change the
  // document's settings as one step in the history (docstyles.js SettingsStep): ⌘Z takes each back
  // whole, ⇧⌘Z puts it back
  await check("Undo settings: Layout ▸ Theme, and a switch's use-the-journal's-fonts row, are each one step ⌘Z takes back and ⇧⌘Z puts back", async () => {
    const r = {};
    app.prefs.last_journal = "general";
    app.dirty = false;
    await app.newDocument(true);
    app.useForStyle("size", 9);   // (a style of his own first: the theme keeps it, undo leaves it)
    const own = JSON.stringify(app.settings.styles);
    app.setDocTheme("modern");
    r.theme = app.settings.docTheme === "modern" && !!app.settings.look && app.el.page.style.getPropertyValue("--h1-color") === "#1f4e8c";
    undo(v.state, v.dispatch);
    r.undone = !app.settings.docTheme && !app.settings.look && JSON.stringify(app.settings.styles) === own && !app.el.page.style.getPropertyValue("--h1-color");
    redo(v.state, v.dispatch);
    r.redone = app.settings.docTheme === "modern" && app.el.page.style.getPropertyValue("--h1-color") === "#1f4e8c";
    app.setDocTheme("classic");
    // The switch to Cell with its "Use Cell's fonts" row ticked, then ⌘Z: his own fonts again
    app.setWholeFont({ font: app.settings.styles?.normal?.font || "Arial", size: 11 });
    const styles = JSON.stringify(app.settings.styles), font = JSON.stringify(app.settings.font);
    const switching = app.changeJournal("cell");
    const sw = await settleDialog(switching);
    const row = sw && [...sw.querySelectorAll(".switch-item")].find((x) => x.textContent.includes("in place of your own"));
    if (row && !row.querySelector("input").checked) row.querySelector("input").click();
    if (sw) sw.querySelector(".dialog-buttons button.primary").click();
    await switching;
    r.reset = !!row && app.settings.journal === "cell" && !app.settings.font && !Object.keys(app.settings.styles || {}).length;
    undo(v.state, v.dispatch);
    r.back = JSON.stringify(app.settings.styles) === styles && JSON.stringify(app.settings.font) === font
      && app.el.page.style.getPropertyValue("--size") === "11pt";
    app.settings.font = null;
    app.settings.styles = {};
    app.settings.docTheme = null;
    app.settings.look = null;
    app.applyGeometry();
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  // Panel labels in legends (panels.js): ⌘L, a legend filled from its figure, a pasted legend tidied,
  // a figure whose panels changed
  const keyDown = (key, opts = {}) => v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key, keyCode: opts.keyCode || key.toUpperCase().charCodeAt(0),
    metaKey: /Mac/.test(navigator.platform), ctrlKey: !/Mac/.test(navigator.platform), altKey: !!opts.alt, bubbles: true, cancelable: true })));
  const capOf = () => { let c = null, at = null; v.state.doc.descendants((n, pos) => { if (n.type === N.figcaption) { c = n; at = pos; } return !c; }); return c && { c, at }; };
  const liveKeys = () => { const out = []; capOf().c.forEach((n) => { if (n.type === N.panel_label) out.push(n.attrs.letters + (n.attrs.sub || "")); }); return out; };
  const until = async (ok, ms = 4000) => { for (let i = 0; i < ms / 50 && !ok(); i++) await wait(50); return ok(); };

  await check("⌘L in a legend puts in the next panel label in the journal's way (Nature's bold a, then b), ⌥⌘L a sub-panel (b(i), b(ii)), never re-lettering the others; switching to Cell shows (A) (B) (Bi); ⌘L outside a legend still aligns left", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    const r = {};
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Panels")), N.paragraph.create({ align: "center" }, schema.text("Some text.")),
      N.figure.create({ id: "fig-pnl01", asset: info.asset, width: 120, height: info.height, autocrop: true }, N.figcaption.create(null, schema.text("Trees.")))]));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, capOf().at + 1 + 6)));
    r.key1 = keyDown("l");
    await typeText("Height.");
    keyDown("l");
    await typeText("Width.");
    // (⌥L types ¬ on a Mac; Ctrl+Alt+L on Windows is l, which ProseMirror doesn't look up by its key
    // code there, Ctrl+Alt being AltGr)
    const subKey = IS_MAC ? "¬" : "l";
    r.sub = keyDown(subKey, { alt: true, keyCode: 76 });
    await typeText("Left.");
    keyDown(subKey, { alt: true, keyCode: 76 });
    await typeText("Right.");
    r.keys = JSON.stringify(liveKeys()) === JSON.stringify(["a", "b", "b(i)", "b(ii)"]);
    const shown = () => [...document.querySelectorAll(".ProseMirror figcaption .panel-label")].map((e) => e.textContent).join(" ");
    r.nature = shown() === "a, b, b(i), b(ii)," && !!document.querySelector(".ProseMirror figcaption .panel-label strong");
    // (in front of b: a's next is b again; b keeps its letter)
    const bAt = (() => { let p = null; v.state.doc.descendants((n, pos) => { if (p === null && n.type === N.panel_label && n.attrs.letters === "b") p = pos; return p === null; }); return p; })();
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, bAt)));
    keyDown("l");
    r.noRelabel = JSON.stringify(liveKeys()) === JSON.stringify(["a", "b", "b", "b(i)", "b(ii)"]);
    undo(v.state, v.dispatch);
    r.undone = JSON.stringify(liveKeys()) === JSON.stringify(["a", "b", "b(i)", "b(ii)"]);
    // Switching to Cell: the same labels as Cell prints them
    const switching = app.changeJournal("cell");
    const dlg = await settleDialog(switching);
    if (dlg) dlg.querySelector(".dialog-buttons button.primary").click();
    await switching;
    await wait(80);
    r.cell = shown() === "(A) (B) (Bi) (Bii)";
    // Outside a legend ⌘L is Align Left
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 9)));
    keyDown("l");
    r.alignLeft = v.state.doc.child(1).attrs.align !== "center";
    app.setJournal("nature");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, keys: liveKeys(), shown: shown() });
  });

  await check("A figure placed with an empty legend has its legend filled from its panel labels (a to d, read from the PDF): the title's prompt selected, a line per panel; typing replaces a prompt; prompts never print and Check names those left; Backspace straight after takes the fill out", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Filled")), N.paragraph.create(null, schema.text("Some text."))]));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    const info = await call("add_figure", app.docId, await call("selftest_panel_figure", "abcd", "fill4"));
    await app.placeFigure(info);
    r.filled = await until(() => liveKeys().length === 4);
    r.keys = JSON.stringify(liveKeys()) === JSON.stringify(["a", "b", "c", "d"]);
    r.selected = v.state.selection.node?.type === N.legend_prompt && v.state.selection.node.attrs.kind === "title";
    r.prompts = document.querySelectorAll(".ProseMirror figcaption .legend-prompt").length === 5
      && document.querySelector(".ProseMirror figcaption .legend-prompt").textContent === "Title";
    await typeText("Trees");
    r.typed = capOf().c.textContent.startsWith("Trees") && document.querySelectorAll(".ProseMirror figcaption .legend-prompt").length === 4;
    const pd = JSON.stringify(docToPandoc(v.state.doc, app.meta, app.pandocOpts(v.state.doc)).blocks);
    r.noPrint = !pd.includes("Describe panel") && pd.includes("prose-panel-label");
    r.saved = JSON.stringify(docToPandoc(v.state.doc, app.meta).blocks).includes("prose-prompt");
    r.check = app.checkIssues().some((x) => /Legend prompts still to fill in/.test(x.text));
    // Another, then Backspace straight after: the new figure's own "Figure caption." again
    const info2 = await call("add_figure", app.docId, await call("selftest_panel_figure", "ab", "fill2"));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 9)));
    await app.placeFigure(info2);
    const second = () => { let c = null; v.state.doc.descendants((n) => { if (n.type === N.figure && n.attrs.asset === info2.asset) c = n.firstChild; return true; }); return c; };
    r.second = await until(() => second() && second().childCount > 1);
    backspace();
    await wait(30);
    r.backspace = second().textContent === "Figure caption.";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, keys: liveKeys(), legend: capOf().c.toString() });
  });

  await check("A legend pasted into a legend is tidied: “Figure 1.” taken out, its labels made live in the journal's way (Nature's a, b from a pasted (A) (B)); Backspace straight after puts back what was pasted", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const info = await call("selftest_figure", app.docId);
    const r = {};
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Pasted")), N.paragraph.create(null, schema.text("Some text.")),
      N.figure.create({ id: "fig-pst01", asset: info.asset, width: 120, height: info.height, autocrop: true }, N.figcaption.create())]));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, capOf().at + 1)));
    v.pasteHTML("<p><b>Figure 1. Growth of the trees.</b> (A) Height over the season. (B) Width over the season.</p>");
    await wait(150);   // (figure references linked as pasted; the tidy-up comes at 450 ms)
    const pasted = capOf().c;
    r.tidied = await until(() => liveKeys().length === 2, 2000);
    r.text = capOf().c.textContent.startsWith("Growth of the trees.") && JSON.stringify(liveKeys()) === JSON.stringify(["a", "b"]);
    r.shown = [...document.querySelectorAll(".ProseMirror figcaption .panel-label")].map((e) => e.textContent).join(" ") === "a, b,";
    backspace();
    await wait(30);
    r.back = capOf().c.eq(pasted) && liveKeys().length === 0;
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, legend: capOf().c.toString() });
  });

  await check("Replace Picture with a figure that has a new panel and lacks one: a prompt for the new panel in its place, the label of the panel gone underlined in red with its text kept, and Check says so", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    const old = await call("add_figure", app.docId, await call("selftest_panel_figure", "abc", "repl3"));
    const P = (letters) => N.panel_label.create({ letters });
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Replaced")), N.paragraph.create(null, schema.text("Some text.")),
      N.figure.create({ id: "fig-rpl01", asset: old.asset, width: old.width, height: old.height, panels: "a,b,c", autocrop: true },
        N.figcaption.create(null, [schema.text("Trees. "), P("a"), schema.text(" One. "), P("b"), schema.text(" Two. "), P("c"), schema.text(" Three.")]))]));
    const figPos = () => { let p = null; v.state.doc.descendants((n, pos) => { if (p === null && n.type === N.figure) p = pos; return p === null; }); return p; };
    await app.replaceFigure(figPos(), await call("selftest_panel_figure", "abde", "repl4"));
    r.prompts = await until(() => liveKeys().join() === "a,b,c,d,e");
    r.kept = capOf().c.textContent.includes("Three.");
    r.attr = v.state.doc.nodeAt(figPos()).attrs.panels === "a,b,d,e";
    await wait(50);
    const marked = [...document.querySelectorAll(".ProseMirror figcaption .panel-label.panel-missing")].map((e) => e.textContent);
    r.marked = marked.length === 1 && marked[0] === "c,";
    r.check = app.checkIssues().some((x) => /describes panel c, which the figure doesn’t have/.test(x.text));
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, keys: liveKeys(), marked, panels: v.state.doc.nodeAt(figPos()).attrs.panels });
  });

  await check("Abbreviations show what prints: a definition typed is only offered (“Add as abbreviation?”) and Add takes it in; the first use reads “single-nucleotide polymorphism (SNP)” with a faint tint, one used once its long form alone, nothing struck through or greyed; the Abbreviations pane lists each with its uses and steps through them; the exports; the List of Abbreviations; Backspace keeps what was typed", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Abbreviations")), N.paragraph.create()]));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    const para = () => v.state.doc.lastChild.textContent;
    const add = async () => { for (let i = 0; i < 20 && !document.querySelector(".abbr-offer .ao-add"); i++) await wait(25); const b = document.querySelector(".abbr-offer .ao-add"); if (b) b.click(); await wait(40); return !!b; };
    await typeText("We called single-nucleotide polymorphism (SNP)");
    r.offered = !!document.querySelector(".abbr-offer") && para() === "We called single-nucleotide polymorphism (SNP)" && !(app.settings.abbreviations || []).some((d) => d.short === "SNP");
    r.added = await add();
    r.taken = para() === "We called SNP" && (app.settings.abbreviations || []).some((d) => d.short === "SNP" && d.long === "single-nucleotide polymorphism");
    await typeText(" in every tree, and each SNP held; a quantitative trait locus (QTL)");
    await add();
    await typeText(" mapped");
    await wait(80);
    const shownEls = [...document.querySelectorAll(".ProseMirror .abbr-shown")];
    const shown = shownEls.map((e) => e.textContent);
    r.screen = shown.includes("single-nucleotide polymorphism (") && shown.includes("SNP") && shown.includes("quantitative trait locus");
    // (as it prints: a tint, nothing struck through, greyed or smaller; the QTL typed there not shown)
    const looks = shownEls.map((e) => getComputedStyle(e));
    const ink = getComputedStyle(v.dom.querySelector("p")).color;
    r.looks = looks.every((c) => c.backgroundColor !== "rgba(0, 0, 0, 0)" && !/line-through/.test(c.textDecorationLine) && c.color === ink)
      && !document.querySelector(".ProseMirror .abbr-dropped");
    const hidden = document.querySelector(".ProseMirror .abbr-hidden");
    r.hidden = !!hidden && hidden.textContent === "QTL" && getComputedStyle(hidden).display === "none";
    const pd = docToPandoc(v.state.doc, app.meta, app.pandocOpts(v.state.doc));
    const text = JSON.stringify(pd.blocks);
    r.export = text.includes("polymorphism") && text.includes("(SNP)") && !text.includes("(QTL)") && text.includes("locus");
    // The pane: each abbreviation, its uses, where it's spelled out; Next steps to the next use
    app.run("abbreviations");
    await wait(60);
    const pane = document.getElementById("abbrevpane");
    const row = pane.querySelector('.ab-row[data-short="SNP"]');
    r.pane = document.body.classList.contains("show-abbrev") && !!row && /2 uses/.test(row.textContent) && /spelled out in the main text/.test(row.textContent)
      && /too few/.test(pane.querySelector('.ab-row[data-short="QTL"]')?.textContent || "");
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 1)));
    row.querySelector(".ab-next").click();
    const first = v.state.doc.textBetween(v.state.selection.from, v.state.selection.to);
    const at1 = v.state.selection.from;
    row.querySelector(".ab-next").click();
    const at2 = v.state.selection.from;
    row.querySelector(".ab-prev").click();
    r.steps = first === "SNP" && at2 > at1 && v.state.selection.from === at1;
    app.abbrevPane.close();
    // Backspace straight after Add: what was typed
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    await typeText(" and a heat shock protein (HSP)");
    await add();
    r.hsp = para().endsWith("and a HSP");
    backspace();
    await wait(30);
    r.undo = para().endsWith("heat shock protein (HSP)") && !(app.settings.abbreviations || []).some((d) => d.short === "HSP");
    // The List of Abbreviations
    app.run("insertListAbbreviations");
    await wait(80);
    const list = document.querySelector(".ProseMirror .prose-toc")?.textContent || "";
    r.list = list.includes("List of Abbreviations") && list.includes("SNP") && list.includes("single-nucleotide polymorphism");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, text: para(), shown });
  });

  await check("Line references: the response a file beside its saved manuscript, linked both ways; a passage's line numbers worked out from the manuscript's line-numbered copy; a reference sent between windows", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x) => schema.text(x);
    const filler = "Irrigated trees lose apical dominance and grow many short shoots in every season of the year. ".repeat(3);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Lines check")),
      ...[0, 1, 2, 3, 4].map((k) => N.paragraph.create(null, t(`Paragraph ${k}. ${filler}`)))]));
    const r = {};
    app.path = `${dir}/lines-ms.prose`;
    await app.save(false);
    const msPath = app.path;
    // The response: a file beside it, linked both ways
    app.responsePathForTest = `${dir}/lines-ms – Response to Reviewers.prose`;
    const done = app.responseToReviewers();
    const dlg = await settleDialog(done);
    dlg.querySelector(".rsp-letter").value = "Reviewer #1:\n\n1. Say where the shoots grow.";
    dlg.querySelector(".rsp-letter").dispatchEvent(new Event("input"));
    dlg.querySelector(".dialog-buttons button.primary").click();
    await done;
    await wait(150);
    delete app.responsePathForTest;
    r.response = app.settings.role === "response" && app.settings.manuscript?.file === "lines-ms.prose" && app.path.endsWith("Response to Reviewers.prose");
    const respPath = app.path;
    // The manuscript keeps its link; a passage in it anchored (as right-click ▸ Line Reference does) and saved
    await app.openPath(msPath);
    r.link = !!app.settings.response && app.settings.response.file === "lines-ms – Response to Reviewers.prose";
    let from = null, to = null;
    v.state.doc.descendants((n, pos) => { if (from === null && n.isText && n.text.startsWith("Paragraph 3")) { from = pos; to = pos + n.text.indexOf(". ", 12) + 1; } return from === null; });
    v.dispatch(v.state.tr.addMark(from, to, schema.marks.lineref.create({ id: "lr-selftest" })));
    await app.save(false);
    // The response: the reference put in, its numbers from the manuscript's file (its window is closed)
    await app.openPath(respPath);
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    app.insertLineCite({ kind: "lines", anchor: "lr-selftest", quote: "" });
    await app.refreshLineNumbers(true);
    await wait(100);
    let lines = null;
    v.state.doc.descendants((n) => { if (n.type === N.linecite) lines = n.attrs.lines; return true; });
    r.lines = /^lines? \d+(–\d+)?$/.test(lines || "") && Number(lines.match(/\d+/)[0]) > 5;
    r.shown = document.querySelector(".ProseMirror .linecite")?.textContent === lines;
    // A reference sent from another window: delivered to this one
    await call("send_to_document", respPath, { kind: "lines", anchor: "lr-selftest", quote: "" }, false);
    await wait(300);
    await app.takeMessages();
    await app.refreshLineNumbers(true);
    let count = 0;
    v.state.doc.descendants((n) => { if (n.type === N.linecite) count++; return true; });
    r.sent = count === 2;
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, lines });
  });

  await check("Combine: a Word file stamped with the version it was made from; a co-author's copy folded in against it, their change tracked under their name, yours since left as it is", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Combine check")),
      N.paragraph.create(null, t("Irrigated trees grow tall.")), N.paragraph.create(null, t("Leaves are green in spring."))]));
    app.path = `${dir}/combine.prose`;
    await app.save(false);
    const r = {};
    // Sent as Word: stamped
    const p = app.exportAs("docx", `${dir}/combine-sent.docx`);
    for (let i = 0; i < 600; i++) { const dlg = document.querySelector("dialog.export-panel"); if (dlg && (dlg.classList.contains("done") || dlg.classList.contains("failed"))) { dlg.querySelector(".export-ok")?.click(); break; } await wait(50); }
    await p;
    const theirs = await call("selftest_coauthor", `${dir}/combine-sent.docx`, "grow tall", "grow very tall");
    // Yours since: the second paragraph changed
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("Leaves")) at = pos + "Leaves are ".length; return at === null; });
    v.dispatch(v.state.tr.insertText("bright ", at));
    const done = app.combineFiles([theirs], { author: "Nora" });
    const dlg = await settleDialog(done);
    r.report = !!dlg && /Nora/.test(dlg.textContent) && /compared with the version it was made from/.test(dlg.textContent);
    dlg?.querySelector(".dialog-buttons button.primary")?.click();
    await done;
    const texts = [];
    v.state.doc.forEach((n) => texts.push(n.textContent));
    r.text = texts[1] === "Irrigated trees grow very tall." && texts[2] === "Leaves are bright green in spring.";
    let by = null;
    v.state.doc.descendants((n) => { for (const m of n.marks) if (m.type.name === "insertion" && n.text && n.text.includes("very")) by = m.attrs.author; return true; });
    r.theirs = by === "Nora";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, texts, by });
  });

  await check("Combine finds what a Word copy was made from by the id stamped in it: a copy sent while History was off (kept all the same, a named checkpoint) and a “Sent as Word” checkpoint kept with History on", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("History round trip")),
      N.paragraph.create(null, t("Irrigated trees grow tall.")), N.paragraph.create(null, t("Leaves are green in spring."))]));
    app.path = `${dir}/history-trip.prose`;
    await app.save(false);
    const r = {};
    const exported = async (file) => {
      const p = app.exportAs("docx", `${dir}/${file}`);
      for (let i = 0; i < 600; i++) { const dlg = document.querySelector("dialog.export-panel"); if (dlg && (dlg.classList.contains("done") || dlg.classList.contains("failed"))) { dlg.querySelector(".export-ok")?.click(); break; } await wait(50); }
      await p;
    };
    const combined = async (theirs) => {
      const done = app.combineFiles([theirs], { author: "Nora" });
      const dlg = await settleDialog(done);
      const ok = !!dlg && /compared with the version it was made from/.test(dlg.textContent);
      dlg?.querySelector(".dialog-buttons button.primary")?.click();
      await done;
      return ok;
    };
    try {
      await historySwitch(false);
      await exported("trip-before.docx");   // (History off: kept all the same, a named checkpoint)
      await historySwitch(true);
      const before = await call("selftest_coauthor", `${dir}/trip-before.docx`, "grow tall", "grow very tall", "trip-before-nora.docx");
      r.beforeFound = await combined(before);
      r.beforeIn = textOf().includes("grow very tall");
      app.run("undo");   // (one step: the document as it was)
      await app.save(false);
      await exported("trip-on.docx");   // (History on: a named checkpoint)
      const entries = (await call("history", "list", { doc: app.settings.id })).entries;
      r.named = entries.some((e) => e.named && e.note === "Sent as Word");
      const on = await call("selftest_coauthor", `${dir}/trip-on.docx`, "are green", "are dark green", "trip-on-nora.docx");
      r.onFound = await combined(on);
      r.onIn = (textOf().includes("dark green") && !textOf().includes("very tall")) || JSON.stringify(textOf().slice(0, 120));
      app.dirty = false;
    } finally { await historySwitch(true); }
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("Sent as Word with text left out: the named checkpoint keeps the whole document (the left-out paragraph too, so restoring it loses nothing), and Combine still compares the co-author's copy with what was sent, leaving the left-out paragraph as it is", async () => {
    // (7 Dec 2026: the version kept was the document without what's left out, so a Restore of
    // “Sent as Word” dropped it)
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x, marks) => schema.text(x, marks);
    const LO = [schema.marks.leftout.create()];
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Left out and sent")),
      N.paragraph.create(null, t("Irrigated trees grow tall.")), N.paragraph.create(null, t("A draft sentence kept for now.", LO)),
      N.paragraph.create(null, t("Leaves are green in spring."))]));
    app.path = `${dir}/leftout-sent.prose`;
    await app.save(false);
    const r = {};
    try {
      await historySwitch(true);
      const p = app.exportAs("docx", `${dir}/leftout-sent.docx`);
      for (let i = 0; i < 600; i++) { const dlg = document.querySelector("dialog.export-panel"); if (dlg && (dlg.classList.contains("done") || dlg.classList.contains("failed"))) { dlg.querySelector(".export-ok")?.click(); break; } await wait(50); }
      await p;
      const sent = (await call("history", "list", { doc: app.settings.id })).entries.find((e) => e.named && e.note === "Sent as Word");
      const keptGot = sent ? await call("version_pandoc", app.docId, app.settings.id, sent.id) : { pandoc: {} };
      const kept = JSON.stringify(keptGot.pandoc);
      r.whole = kept.includes("draft") && kept.includes("Irrigated");
      r.versionKept = "sentVersion" in keptGot && keptGot.sentVersion === null;   // (no Layout versions: all of it was sent)
      const theirs = await call("selftest_coauthor", `${dir}/leftout-sent.docx`, "grow tall", "grow very tall", "leftout-nora.docx");
      const done = app.combineFiles([theirs], { author: "Nora" });
      const dlg = await settleDialog(done);
      r.found = !!dlg && /compared with the version it was made from/.test(dlg.textContent);
      dlg?.querySelector(".dialog-buttons button.primary")?.click();
      await done;
      const texts = [];
      v.state.doc.forEach((n) => texts.push(n.textContent));
      r.text = texts[1] === "Irrigated trees grow very tall." && texts[2] === "A draft sentence kept for now." && texts[3] === "Leaves are green in spring.";
      let deleted = false;
      v.state.doc.descendants((n) => { if (n.isText && n.text.includes("draft") && n.marks.some((m) => m.type.name === "deletion")) deleted = true; return true; });
      r.notDeleted = !deleted;
      app.dirty = false;
      return Object.values(r).every(Boolean) || JSON.stringify({ ...r, texts });
    } finally { await historySwitch(true); }
  });

  await check("Combine with a co-author's prose copy: a paragraph they left out and a sentence they put in a Layout version of their own come in as tracked changes, and the version is added to this document's; the settings they have otherwise (the journal, an abbreviation) stay as yours, each with Use Theirs, Back to Mine and a step of its own for ⌘Z", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x, ...marks) => schema.text(x, marks);
    const LO = schema.marks.leftout.create(), TH = schema.marks.version.create({ names: ["Thesis"] });
    const write = (...paras) => v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Combine left out")), ...paras.map((c) => N.paragraph.create(null, c))]));
    const r = {};
    const mine = `${dir}/combine-places.prose`, theirs = `${dir}/combine-places-nora.prose`;
    write([t("Irrigated trees grow tall. "), t("Leaves are green in spring.")], [t("Roots spread wide in sandy soil.")]);
    app.path = mine;
    await app.save(false);
    // (Nora's copy: a file of its own)
    write([t("Irrigated trees grow tall. "), t("Leaves are green in spring.", TH)], [t("Roots spread wide in sandy soil.", LO)]);
    app.settings.versions = { list: [{ name: "Thesis", journal: null }], shown: null, all: null };
    app.settings.journal = "cell";
    app.settings.abbreviations = [{ short: "ROS", long: "reactive oxygen species" }];
    app.path = theirs;
    await app.save(false);
    await app.openPath(mine);
    r.mine = !app.settings.versions && textOf().includes("Roots spread");
    const done = app.combineFiles([theirs], { author: "Nora" });
    const ask = await settleDialog(done);
    const now = ask && ask.querySelector('input[name="base"][value=""]');   // (compared with the document as it is)
    if (now) now.checked = true;
    ask?.querySelector(".dialog-buttons button.primary")?.click();
    let dlg = null;
    await untilTrue(() => (dlg = [...document.querySelectorAll("dialog[open]")].pop()) && dlg !== ask && /Nora/.test(dlg.textContent));
    r.report = (/2 changes/.test(dlg.textContent) && /“Thesis”/.test(dlg.textContent)) || dlg.textContent;
    const items = () => [...dlg.querySelectorAll(".shared-settings li")], item = (word) => items().find((x) => x.textContent.includes(word))?.querySelector("button");
    const abbr = () => (app.settings.abbreviations || []).map((x) => x.short).join();
    r.kept = (app.settings.journal === "nature" && abbr() === "") || JSON.stringify([app.settings.journal, abbr()]);
    r.offered = items().map((x) => x.textContent).sort().join(" / ") === "The abbreviations: ROS Use Theirs / The journal: Cell in Nora’s copy, Nature here Use Theirs" || items().map((x) => x.textContent).join(" / ");
    item("The journal")?.click();
    r.used = app.settings.journal === "cell" && item("The journal").textContent === "Back to Mine";
    item("The journal")?.click();
    r.back = app.settings.journal === "nature" && item("The journal").textContent === "Use Theirs";
    item("The abbreviations")?.click();
    r.words = abbr() === "ROS" || abbr();
    dlg?.querySelector(".dialog-buttons button.primary")?.click();
    await done;
    const at = (type, mark) => { let out = ""; v.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type.name === type && m.attrs.author === "Nora") && n.marks.some((m) => m.type.name === mark)) out += n.text; return true; }); return out; };
    r.left = at("insertion", "leftout") === "Roots spread wide in sandy soil." || at("insertion", "leftout");
    r.version = at("insertion", "version") === "Leaves are green in spring." || at("insertion", "version");
    r.added = (app.settings.versions?.list || []).map((x) => x.name).join() === "Thesis";
    app.run("undo");
    r.undone = (abbr() === "" && at("insertion", "leftout") !== "") || abbr();   // (that choice only: their changes are there)
    app.dirty = false;
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("Combine with the Supplementary Information: a co-author's Word copy of its own file changes only that part, their prose copy the figure, citation, heading and Document Info too; Reject All puts back what was there", async () => {
    // (22 Dec 2026: Combine left that section as it was here and said nothing of theirs)
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x) => schema.text(x);
    const P = (...x) => N.paragraph.create(null, x.map((y) => (typeof y === "string" ? t(y) : y)));
    const cite = (key) => N.citation.create({ keys: [key] });
    const write = ({ key = "roots", level = 1, legend = "The orchard rows.", soil = "Soil was sampled twice each season.", more = [] } = {}) => v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [
      N.title.create(null, t("Combine supplement")), N.heading.create({ level }, t("Results")), P("Irrigated trees grow tall ", cite(key), " in rows."),
      N.supplement.create(null, [N.heading.create({ level: 2, id: "snote-m" }, t("Soil methods")), P(soil), N.table_figure.create({ id: "stbl-m" }, [N.table_caption.create(null, t(legend)),
        N.table.create(null, [N.table_row.create(null, [N.table_cell.create(null, P("North")), N.table_cell.create(null, P("Ten"))])])]), ...more])]));
    const suppText = () => { const last = v.state.doc.lastChild, out = []; if (last.type.name === "supplement") last.forEach((n) => out.push(n.textContent)); return out.join(" | "); };
    const mainText = () => { const out = []; v.state.doc.forEach((n) => { if (n.type.name !== "supplement" && n.type.name !== "author_block") out.push(n.textContent); }); return out.join(" | "); };
    const by = (type) => { let out = ""; v.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type.name === type && /Nora|Ben/.test(m.attrs.author || ""))) out += n.text; return true; }); return out; };
    const combine = async (path, opts) => {
      const done = app.combineFiles([path], opts);
      const dlg = await settleDialog(done);
      const text = dlg ? dlg.textContent : "";
      dlg?.querySelector(".dialog-buttons button.primary")?.click();
      await done;
      return text;
    };
    const r = {};
    const mine = `${dir}/combine-si.prose`, theirs = `${dir}/combine-si-nora.prose`;
    app.references = [{ id: "roots", type: "book", title: "Roots of orchard trees", author: [{ family: "Lee", given: "A" }], issued: { "date-parts": [[2020]] } },
      { id: "leaves", type: "book", title: "Leaves of orchard trees", author: [{ family: "Kim", given: "B" }], issued: { "date-parts": [[2019]] } }];
    app.meta = { ...app.meta, keywords: ["orchard"] };
    write();
    app.path = mine;
    await app.save(false);
    const before = [mainText(), suppText()].join(" || ");
    // The Supplementary Information's own Word file, changed by a co-author
    const p = app.exportAs("docx", `${dir}/combine-si-sent.docx`);
    let made = null;
    await untilTrue(() => (made = document.querySelector("dialog.export-panel")) && (made.classList.contains("done") || made.classList.contains("failed")), 120000);
    made?.querySelector(".export-ok")?.click();
    await p;
    const file = await call("selftest_coauthor", `${dir}/combine-si-sent – Supplementary Information.docx`, "sampled twice", "sampled daily", "combine-si-ben.docx");
    const report = await combine(file, { author: "Ben" });
    r.wordReport = (/compared with the version it was made from\): 1 change,/.test(report) && /Only the Supplementary Information was compared/.test(report)) || report;
    r.wordIn = (by("insertion") === "daily" && by("deletion") === "twice") || [by("insertion"), by("deletion")].join(" / ");
    r.wordMain = mainText() === before.split(" || ")[0] || mainText();
    app.run("rejectAll");
    r.wordRejected = [mainText(), suppText()].join(" || ") === before || suppText();
    // Their prose copy: the supplement, a citation, a heading's level, the keywords
    app.dirty = false;
    await app.openPath(mine);
    const vid = await call("keep_version", app.docId, app.settings.id, app.sentPayload(), "Sent to Nora", app.path, app.name);
    write({ key: "leaves", level: 2, legend: "The orchard rows, by block.", more: [P("A new supplementary remark.")] });
    app.meta = { ...app.meta, keywords: ["orchard", "soil"] };
    app.path = theirs;
    await app.save(false);
    app.dirty = false;
    await app.openPath(mine);
    r.mine = [mainText(), suppText()].join(" || ") === before;
    const said = await combine(theirs, { author: "Nora", baseVid: vid });
    r.proseReport = (/4 changes/.test(said) && /From Nora’s copy: the keywords/.test(said)) || said;
    r.proseSupp = suppText() === "Soil methods | Soil was sampled twice each season. | The orchard rows, by block.NorthTen | A new supplementary remark." || suppText();
    const keys = [], levels = [];
    v.state.doc.descendants((n) => { const m = n.marks.find((x) => x.type.name === "insertion"); if (m && n.type.name === "citation") keys.push(n.attrs.keys.join()); if (m && n.type.name === "heading") levels.push(n.attrs.level); return true; });
    r.cite = keys.join() === "leaves" || keys.join();
    r.level = levels.join() === "2" || levels.join();
    r.keywords = [].concat(app.meta.keywords || []).join() === "orchard,soil" || JSON.stringify(app.meta.keywords);
    app.run("rejectAll");
    r.proseRejected = [mainText(), suppText()].join(" || ") === before || [mainText(), suppText()].join(" || ");
    app.dirty = false;
    await app.newDocument(true);
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("Track Changes: Reject All with two people's words side by side, the second's bold from a space on, leaves none of them, and rejecting one person's leaves the other's", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const ins = (id, author) => schema.marks.insertion.create({ id, author, date: "2026-12-22T10:00:00Z" });
    const write = () => v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.paragraph.create(null, [schema.text("Trees "), schema.text("grow ", [ins(1, "Ana")]), schema.text("tall", [ins(2, "Ben")]),
      schema.text(" and wide", [ins(2, "Ben"), schema.marks.strong.create()]), schema.text(".")])]));
    const r = {};
    write();
    app.run("rejectAll");
    r.reject = textOf() === "Trees ." || textOf();
    write();
    app.run("acceptAll");
    r.accept = textOf() === "Trees grow tall and wide." || textOf();
    write();
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 9)));
    app.run("reject");
    r.one = textOf() === "Trees tall and wide." || textOf();
    app.dirty = false;
    await app.newDocument(true);
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("Combine with a co-author's prose copy whose Layout version is in a journal not on this computer: their copy brings it, so the version is shown in that journal at once", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    const mine = `${dir}/combine-journal.prose`, theirs = `${dir}/combine-journal-nora.prose`;
    const write = (...marks) => v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Combine journal")), N.paragraph.create(null, schema.text("Trees grow tall.")), N.paragraph.create(null, schema.text("Roots spread wide.", marks))]));
    const took = (got) => { tookJournals(app, got.journals); app.info.journalsAway = got.away; app.refreshUI(); };
    write();
    app.path = mine;
    await app.save(false);
    write(schema.marks.version.create({ names: ["Paper"] }));
    app.settings.versions = { list: [{ name: "Paper", journal: "plant_cell" }], shown: null, all: null };
    app.path = theirs;
    await app.save(false);
    await app.openPath(mine);
    took(await call("selftest_small_core", true));
    try {
      r.away = !app.info.journals.plant_cell;
      const done = app.combineFiles([theirs], { author: "Nora" });
      const ask = await settleDialog(done);
      const now = ask && ask.querySelector('input[name="base"][value=""]');
      if (now) now.checked = true;
      ask?.querySelector(".dialog-buttons button.primary")?.click();
      let dlg = null;
      await untilTrue(() => (dlg = [...document.querySelectorAll("dialog[open]")].pop()) && dlg !== ask && /Nora/.test(dlg.textContent));
      dlg?.querySelector(".dialog-buttons button.primary")?.click();
      await done;
      r.here = !!app.info.journals.plant_cell;
      versionsUI.showVersion(app, "Paper", { quiet: true });
      r.shown = app.settings.journal === "plant_cell" && /Plant Cell/.test(app.journal().name);
      versionsUI.showVersion(app, null, { quiet: true });
      r.back = app.settings.journal === "nature";
    } finally {
      took(await call("selftest_small_core", false));
      app.dirty = false;
      await app.newDocument(true);   // (no Layout versions left for the checks after this one)
    }
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });

  await check("Combine with several co-authors' Word copies of one paragraph: edits to different words all come in, tracked under each one's name; the same words both tracked, with a note naming both", async () => {
    // (26 Nov 2026: asked how two co-authors' copies merge; a paragraph both changed used to
    // keep the first's and put the second's in a comment)
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Combine three")),
      N.paragraph.create(null, t("Irrigated trees grow tall in the orchard.")), N.paragraph.create(null, t("Leaves are green in spring."))]));
    app.path = `${dir}/combine3.prose`;
    await app.save(false);
    const r = {};
    const p = app.exportAs("docx", `${dir}/combine3-sent.docx`);
    for (let i = 0; i < 600; i++) { const dlg = document.querySelector("dialog.export-panel"); if (dlg && (dlg.classList.contains("done") || dlg.classList.contains("failed"))) { dlg.querySelector(".export-ok")?.click(); break; } await wait(50); }
    await p;
    const ana = await call("selftest_coauthor", `${dir}/combine3-sent.docx`, "grow tall", "grow very tall", "combine3-ana.docx");
    const ben = await call("selftest_coauthor", `${dir}/combine3-sent.docx`, "the orchard", "the Ashby orchard", "combine3-ben.docx");
    const cleo = await call("selftest_coauthor", `${dir}/combine3-sent.docx`, "grow tall", "grow quite tall", "combine3-cleo.docx");
    const combine = async (path, author) => {
      const done = app.combineFiles([path], { author });
      const dlg = await settleDialog(done);
      const text = dlg ? dlg.textContent : "";
      dlg?.querySelector(".dialog-buttons button.primary")?.click();
      await done;
      return text;
    };
    const byOf = (word) => { let by = null; v.state.doc.descendants((n) => { for (const m of n.marks) if (m.type.name === "insertion" && n.text && n.text.includes(word)) by = m.attrs.author; return true; }); return by; };
    const notes = () => Object.values(app.comments.threads).filter((th) => th.thread && th.thread[0] && th.thread[0].author === "prose").map((th) => th.thread[0].text);
    await combine(ana, "Ana");
    await combine(ben, "Ben");
    r.both = v.state.doc.child(1).textContent === "Irrigated trees grow very tall in the Ashby orchard." && byOf("very") === "Ana" && byOf("Ashby") === "Ben" && notes().length === 0;
    const report = await combine(cleo, "Cleo");
    r.clash = v.state.doc.child(1).textContent === "Irrigated trees grow very quite tall in the Ashby orchard." && byOf("quite") === "Cleo" && byOf("very") === "Ana";
    r.note = notes().length === 1 && notes()[0] === "Ana and Cleo both changed these words: keep one. Ana: “very”. Cleo: “quite”.";
    r.report = /1 place where Cleo and someone else changed the same words/.test(report);
    // (the note's card: on those words)
    let noted = "";
    v.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type.name === "comment" && app.comments.threads[m.attrs.id]?.thread?.[0]?.author === "prose")) noted += n.text; return true; });
    r.on = noted.replace(/\s+/g, " ").trim() === "very quite";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, text: v.state.doc.child(1).textContent, notes: notes(), noted, report });
  });

  await check("Combine after you've reorganised since sending: their change follows a paragraph you moved; their change to one you deleted is a note where it was; their new paragraph goes after the one it followed", async () => {
    // (26 Nov 2026: asked what happens when you have changed the document to varying degrees)
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Combine moved")),
      N.paragraph.create(null, t("Irrigated trees grow tall in the orchard.")), N.paragraph.create(null, t("Leaves are green in spring.")),
      N.paragraph.create(null, t("Roots spread wide in sandy soil."))]));
    app.path = `${dir}/combine-moved.prose`;
    await app.save(false);
    const r = {};
    const p = app.exportAs("docx", `${dir}/combine-moved-sent.docx`);
    for (let i = 0; i < 600; i++) { const dlg = document.querySelector("dialog.export-panel"); if (dlg && (dlg.classList.contains("done") || dlg.classList.contains("failed"))) { dlg.querySelector(".export-ok")?.click(); break; } await wait(50); }
    await p;
    const leaves = await call("selftest_coauthor", `${dir}/combine-moved-sent.docx`, "Leaves are green", "Leaves are dark green", "combine-moved-a.docx");
    const roots = await call("selftest_coauthor", `${dir}/combine-moved-sent.docx`, "spread wide", "spread very wide", "combine-moved-b.docx");
    const added = await call("selftest_coauthor", `${dir}/combine-moved-sent.docx`, "Leaves are green in spring.", "Leaves are green in spring.\n\nTheir new paragraph.", "combine-moved-c.docx");
    // Yours since: the leaves paragraph moved to the top, the roots paragraph deleted
    const d = v.state.doc;
    v.dispatch(v.state.tr.replaceWith(d.child(0).nodeSize, d.content.size, [N.paragraph.create(null, t("Leaves are green in spring.")), N.paragraph.create(null, t("Irrigated trees grow tall in the orchard."))]));
    const combine = async (path, author) => {
      const done = app.combineFiles([path], { author });
      const dlg = await settleDialog(done);
      const text = dlg ? dlg.textContent : "";
      dlg?.querySelector(".dialog-buttons button.primary")?.click();
      await done;
      return text;
    };
    await combine(leaves, "Ana");
    const report = await combine(roots, "Ben");
    await combine(added, "Cleo");
    const texts = [];
    v.state.doc.forEach((n) => texts.push(n.textContent));
    r.moved = texts[1] === "Leaves are dark green in spring.";
    r.added = texts[2] === "Their new paragraph." && texts[3] === "Irrigated trees grow tall in the orchard.";
    const notes = Object.values(app.comments.threads).filter((th) => th.thread?.[0]?.author === "prose").map((th) => th.thread[0].text);
    r.note = notes.length === 1 && notes[0] === "Ben changed the paragraph that came after this one, which you've deleted since it was sent. Ben's: “Roots spread very wide in sandy soil.”";
    let on = "";
    v.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type.name === "comment" && app.comments.threads[m.attrs.id]?.thread?.[0]?.author === "prose")) on += n.text; return true; });
    r.on = on === "spring.";
    r.report = /1 change of theirs to paragraphs you've deleted or rewritten since/.test(report);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, texts, notes, on, report });
  });

  await check("Resting the pointer on a button shows its name, its keyboard shortcut and what it does after ¾ second (Settings ▸ Buttons, on by default); the next button's at once; a click takes it away; off, the button's own tooltip", async () => {
    // (26 Nov 2026: asked for a button's shortcut when the pointer rests on it, 0.75 s)
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    const wasOn = app.prefs.buttonTips;
    app.prefs.buttonTips = true;
    document.querySelector('.ribbon-tab[data-tab="home"]')?.click();
    await wait(50);
    // (the new document's pages typeset first: the status bar is drawn again when they are, its Track
    // Changes button a new one, and on the CI's slower machines that came mid-check: the callout
    // was then measured against, and the click made on, a button no longer in the window)
    await app.render();
    app.updateStatus();
    await wait(900);
    const over = (el) => el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    const out = (el, to = document.body) => el.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: to }));
    const showing = () => app.tips.showing();
    const bold = document.querySelector('#ribbon [data-tip-name="Bold"]'), italic = document.querySelector('#ribbon [data-tip-name="Italic"]');
    const boldTitle = bold.getAttribute("title");
    over(bold);
    await wait(450);
    r.notYet = showing() === "" && bold.getAttribute("title") === "";
    await wait(400);
    r.shown = showing() === `Bold${keyLabel("⌘B")}`;
    const box = document.querySelector(".labapp-tip");
    r.under = box.getBoundingClientRect().top >= bold.getBoundingClientRect().bottom;
    // The next button straight after: at once; the first's own tooltip given back
    out(bold, italic);
    over(italic);
    await wait(40);
    r.next = showing() === `Italic${keyLabel("⌘I")}` && bold.getAttribute("title") === boldTitle;
    out(italic);
    // The status bar's Track Changes: above it, with what a click does. (Looked up again each time:
    // the status bar is drawn again whenever any of its words change, a new button each time, and on
    // the CI's machines that came mid-check: a click on the old one, no longer in the window, never
    // reached the page)
    const track = () => document.querySelector(".status-track");
    const on = track().classList.contains("on");
    const hovered = track();
    over(hovered);
    await wait(850);
    const trackSaid = showing();
    r.track = trackSaid === `Track Changes${keyLabel("⇧⌘E")}Turn it ${on ? "off" : "on"}` && box.getBoundingClientRect().bottom <= track().getBoundingClientRect().top + 1;
    const redrawn = !hovered.isConnected;
    // A click: gone
    track().dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    const clickSaid = showing();
    r.click = clickSaid === "";
    out(track());
    // A ribbon button's shortcut from the menus (Zoom In: ⌘+)
    document.querySelector('.ribbon-tab[data-tab="view"]')?.click();
    await wait(50);
    const zoom = document.querySelector('#ribbon [data-tip-name="Zoom In"]');
    r.menuKeys = !!zoom && zoom.dataset.tipKeys === "⌘+";
    document.querySelector('.ribbon-tab[data-tab="home"]')?.click();
    await wait(50);
    // Off: no callout, the button's own tooltip as it was
    app.prefs.buttonTips = false;
    const bold2 = document.querySelector('#ribbon [data-tip-name="Bold"]');
    over(bold2);
    await wait(900);
    r.off = showing() === "" && bold2.getAttribute("title") === boldTitle;
    out(bold2);
    app.prefs.buttonTips = wasOn;
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, now: showing(), boldTitle, trackSaid, clickSaid, redrawn });
  });

  await check("A status-bar button's callout when the status bar is drawn again under it (a note coming, the word count arriving): the button under the pointer stays the same one, so moving off it or clicking it takes the callout away as on any button; a callout whose words the redraw made out of date (Track Changes turned on) is taken away (9 Dec 2026)", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    const wasOn = app.prefs.buttonTips;
    app.prefs.buttonTips = true;
    await app.render();
    app.updateStatus();
    await appSettled();
    const over = (el) => el.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    const out = (el, to = document.body) => el.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: to }));
    const showing = () => app.tips.showing();
    const track = () => document.querySelector(".status-track");
    try {
      // Moving off it after the redraw
      const hovered = track();
      over(hovered);
      await wait(850);
      r.shown = /^Track Changes/.test(showing());
      app.setStatus("selftest", "A note for the status bar");
      r.redrawn = !!document.querySelector("#status .status-note");
      r.same = hovered.isConnected && track() === hovered;
      r.held = hovered.getAttribute("title") === "";   // (its own tooltip still held back while the callout shows)
      out(hovered);
      r.offGone = showing() === "";
      r.titleBack = /^Track Changes/.test(hovered.getAttribute("title") || "");
      // Clicking it after the redraw
      over(track());
      await wait(850);
      app.setStatus("selftest", "Another note for the status bar");
      track().dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      r.clickGone = showing() === "";
      out(track());
      // What it says made out of date: Track Changes turned on from elsewhere ("Turn it on" no longer so)
      over(track());
      await wait(850);
      r.shownAgain = /Turn it on$/.test(showing());
      app.run("trackToggle");
      await appSettled();
      r.staleGone = showing() === "" && track().classList.contains("on");
      out(track());
      app.run("trackToggle");
      await appSettled();
    } finally {
      app.setStatus("selftest", "");
      app.prefs.buttonTips = wasOn;
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, now: showing() });
  });

  await check("Tables and numbers linked to R: a table from a CSV and a number from a values file; R writes them again and, with Track Changes on, the changes show as R's; the table's cells locked; Table ▸ Note letters its note", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Linked check")), N.paragraph.create(null, t("We sampled  trees.")), N.paragraph.create()]));
    const r = {};
    const files = await call("selftest_linked_files", [["Tree", "Height (m)"], ["SFL1", "4.2"], ["SFL2", "3.8"]], { n_trees: "48" });
    // The table, at the cursor in the empty paragraph; the number, in the sentence
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    await app.linkTable(files.table);
    let tf = null, tfPos = null;
    v.state.doc.descendants((n, pos) => { if (n.type === N.table_figure) { tf = n; tfPos = pos; } return !tf; });
    r.table = !!tf && tf.attrs.source && tf.attrs.source.path === files.table && tf.textContent.includes("SFL14.2");
    const vals = await call("read_linked_values", files.values, null);
    app.valueStamps[files.values] = vals.stamp;
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("We sampled")) at = pos + "We sampled ".length; return at === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at)));
    cmd.insertInline(N.value.create({ source: files.values, name: "n_trees", text: vals.values.n_trees }))(v.state, v.dispatch);
    r.value = v.state.doc.child(1).textContent === "We sampled 48 trees.";
    // Locked: typing in a cell refused
    let cell = null;
    v.state.doc.descendants((n, pos) => { if (cell === null && n.isText && n.text === "4.2") cell = pos; return cell === null; });
    const before = v.state.doc;
    v.dispatch(v.state.tr.insertText("9", cell));
    r.locked = v.state.doc.eq(before);
    // A note on SFL1's height: lettered a, on screen and in the notes
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, cell + 3)));
    app.run("tableNote");
    v.dispatch(v.state.tr.insertText("Mean of three years."));
    await wait(50);
    const marker = document.querySelector(".table-figure sup.tnote-ref");
    const note = document.querySelector(".table-notes .table-note");
    r.note = !!marker && marker.getAttribute("data-label") === "a" && !!note && note.getAttribute("data-label") === "a" && note.textContent === "Mean of three years.";
    // R writes them again: with Track Changes on, the changes are R's
    app.run("trackToggle");
    await call("selftest_linked_files", [["Tree", "Height (m)"], ["SFL1", "4.4"], ["SFL2", "3.8"]], { n_trees: "52" });
    app.checkingLinks = new Promise((done) => setTimeout(() => { app.checkingLinks = null; done(); }, 200));   // (as prose's own look, still going)
    await app.checkLinkedData(true);
    const changes = [];
    v.state.doc.descendants((n) => { for (const m of n.marks) if (m.type.name === "insertion" || m.type.name === "deletion") changes.push(`${m.type.name}:${m.attrs.author}:${n.isText ? n.text : n.attrs.text}`); return true; });
    r.tracked = ["deletion:R: summary_table.csv:4.2", "insertion:R: summary_table.csv:4.4", "deletion:R: values.csv:48", "insertion:R: values.csv:52"].every((c) => changes.includes(c));
    let refs = 0;
    v.state.doc.descendants((n) => { if (n.type === N.tnote_ref) refs++; return true; });
    r.markerKept = refs === 1;
    app.run("trackToggle");
    // Unlinked: the cells are yours again
    tfPos = null;
    v.state.doc.descendants((n, pos) => { if (n.type === N.table_figure) tfPos = pos; return tfPos === null; });
    app.unlinkTableAt(tfPos);
    let pg = null;
    v.state.doc.descendants((n, pos) => { if (pg === null && n.isText && n.text === "SFL2") pg = pos; return pg === null; });
    v.dispatch(v.state.tr.insertText("x", pg + 4));
    r.unlinked = v.state.doc.textContent.includes("SFL2x");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, changes });
  });

  await check("Species and genes in italics as you type (Backspace puts it back), from Check's Fix, learned from your italics; Check References merges the same paper twice; Add by DOI says what it can't read", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    const before = { genes: app.prefs.italicGenes, learned: app.prefs.italicLearned, auto: app.prefs.italicAuto };
    app.prefs = { ...app.prefs, italicGenes: ["BRC1"], italicAuto: true };
    const italics = () => { const out = []; v.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type.name === "em")) out.push(n.text); return true; }); return out; };
    try {
      v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Italics")), N.paragraph.create()]));
      v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
      await typeText("Buds of Helianthus annuus ");
      r.typed = italics().join("|") === "Helianthus annuus";
      backspace();
      r.undone = italics().length === 0 && v.state.doc.lastChild.textContent === "Buds of Helianthus annuus ";
      await typeText("and BRC1 in P. vera, ");
      r.genes = italics().join("|") === "BRC1|P. vera";
      const it = app.checkIssues().find((i) => /species or gene name/.test(i.text));
      r.check = !!it && /Helianthus annuus/.test(it.text);
      if (it) await app.checkFix(it.fix);
      r.fixed = italics().includes("Helianthus annuus");
      v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create(null, [schema.text("And "), schema.text("Helianthus petiolaris", [schema.marks.em.create()]), schema.text(" too.")])));
      const learned = await app.learnItalics(true);
      r.learned = learned.includes("Helianthus petiolaris") && app.italicLists().binomials.has("Helianthus petiolaris");
    } finally {
      try { app.prefs = await call("prefs_set", { italicGenes: before.genes || [], italicLearned: (before.learned || []), italicAuto: before.auto !== false }); } catch { /* kept in memory */ }
    }
    // Check References (here without going online): two records of one paper, merged into the first
    app.references = [{ id: "dup2020a", type: "article-journal", title: "One paper", DOI: "10.7/same", author: [{ family: "Lee" }], issued: { "date-parts": [[2020]] } },
      { id: "dup2020b", type: "article-journal", title: "One paper again", DOI: "10.7/SAME", author: [{ family: "Lee" }], issued: { "date-parts": [[2020]] } }];
    v.dispatch(v.state.tr.insert(v.state.doc.content.size, N.paragraph.create(null, [schema.text("Cited "), N.citation.create({ keys: ["dup2020a"] }), schema.text(" and "), N.citation.create({ keys: ["dup2020b"] }), schema.text(".")])));
    const checking = app.checkReferences(false);
    const dlg = await settleDialog(checking);
    let merge = null;
    for (let i = 0; i < 100 && !merge; i++) { await wait(100); merge = [...(dlg?.querySelectorAll(".refcheck-row button") || [])].find((b) => /Merge into dup2020a/.test(b.textContent)); }
    merge?.click();
    await wait(50);
    const keys = [];
    v.state.doc.descendants((n) => { if (n.type === N.citation) keys.push(...n.attrs.keys); return true; });
    r.merged = !!merge && keys.length === 2 && keys.every((k) => k === "dup2020a") && !app.references.some((x) => x.id === "dup2020b");
    // (one Undo puts the citations and the reference back together; Redo merges them again)
    const citedKeys = () => { const out = []; v.state.doc.descendants((n) => { if (n.type === N.citation) out.push(...n.attrs.keys); return true; }); return out.join(","); };
    undo(v.state, v.dispatch);
    r.mergeUndo = citedKeys() === "dup2020a,dup2020b" && app.references.some((x) => x.id === "dup2020b");
    redo(v.state, v.dispatch);
    r.mergeRedo = citedKeys() === "dup2020a,dup2020a" && !app.references.some((x) => x.id === "dup2020b");
    dlg?.querySelector(".dialog-buttons button.primary")?.click();
    await checking;
    // Add by DOI: what it can't read, said in the box (its box waits for the question whether Zotero
    // is open, which on Windows takes 2 s to hear no when it isn't: Windows tries a closed port again)
    const adding = app.addByDoi();
    for (let i = 0; i < 240 && !dialogOpen(); i++) await wait(25);
    const box = dialogOpen();
    if (box) {
      box.querySelector(".doi-in").value = "sunflower";
      box.querySelector(".dialog-buttons button.primary").click();
      for (let i = 0; i < 40 && !(box.querySelector(".dialog-error")?.textContent); i++) await wait(50);
      r.doiError = /isn't a DOI/.test(box.querySelector(".dialog-error")?.textContent || "");
      [...box.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Cancel")?.click();
    }
    await adding;
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  // The citation audit (refaudit.js, prose/refaudit.py): no reference reaches a reader unverified
  await check("citation audit: Check References checks each reference's details against its registry (recorded answers): a detail the registry doesn't give is confirmed by a person, each one ticked (none for them), then marked as the registry's and the person's; a wrong one's ticked fields replaced as one Undo, a report no registry knows approved by hand; the References pane counts them and says how each was verified; Journal Names switches full and abbreviated as one Undo", async () => {
    const r = {};
    // (time, not tries: a window in the background gets its timers late)
    const waitFor = async (f, n = 400) => { let x = null; const t0 = Date.now(); while (!(x = f()) && Date.now() - t0 < n * 25) await wait(25); return x; };
    const ref = (k) => app.references.find((x) => x.id === k);
    const count = () => document.querySelector("#refpane .rp-count")?.textContent || "";
    // (a step that didn't come: said at once, with what the dialog shows, rather than every later wait
    // running out in turn)
    const must = (x, what) => {
      if (x) return x;
      throw new Error(`${what}: ${JSON.stringify(r)} | reports: ${Object.keys(app.refAudit.reports).join(", ")} | said: ${app.refAudit.said || ""} | ${(document.querySelector("dialog[open] .ra-details")?.textContent || "").replace(/\s+/g, " ").slice(0, 400)}`);
    };
    app.refAudit.quiet = false;
    try {
      document.body.dataset.selftestAt = "citation audit details: setting up";
      await refauditDocument(app);
      document.body.dataset.selftestAt = "citation audit details: set up";
      r.countBefore = /3 need checking/.test(await waitFor(() => /need/.test(count()) && count())) && /0 of 3 verified/.test(count());
      // 1. The details pass: Alder agrees with its registry but its record gives no short journal name (a
      // person confirms it); Quill's volume and pages don't agree
      document.body.dataset.selftestAt = "citation audit details: step 1 (1. The details pass: Alder agrees wit)";
      const checking = app.checkReferences(true);
      const dlg = await settleDialog(checking);
      await waitFor(() => dlg?.querySelector(".ra-summary"), 1200);
      if (!dlg?.querySelector(".ra-summary")) return `the details pass didn't finish: ${(dlg?.querySelector(".ra-details")?.textContent || "no dialog").trim().slice(0, 300)}`;
      r.marked = app.refAudit.status("Alder2020") === "unverified" && app.refAudit.status("Quill2021") === "unverified";
      const quillRow = must(dlg?.querySelector('.ra-ref[data-key="Quill2021"]'), "Quill2021 isn't listed");
      r.findings = !!quillRow && /The volume is “21”; the registry says “12”/.test(quillRow.textContent) && /The pages are “110-119”/.test(quillRow.textContent);
      r.listed = !!dlg?.querySelector('.ra-ref[data-key="Board2018"]') && !!dlg?.querySelector('.ra-ref[data-key="Alder2020"]');
      // 1b. Confirm These Details: the short journal name with the value it prints, not ticked; Confirm
      // without a tick stays open; ticked, with what it was checked against, it's marked (one step)
      const alderRow = must(dlg?.querySelector('.ra-ref[data-key="Alder2020"]'), "Alder2020 isn't listed");
      r.needsPerson = /don't both confirm 1 printed detail/.test(alderRow.textContent) && /Short journal name/.test(alderRow.textContent)
        && !!alderRow.querySelector('button[data-act="confirm"]') && !alderRow.querySelector('button[data-act="approve"]');
      alderRow.querySelector('button[data-act="confirm"]')?.click();
      const cf = must(await waitFor(() => [...document.querySelectorAll("dialog[open]")].find((d) => d.querySelector(".ra-table") && d.querySelector(".ra-note"))), "no Confirm dialog");
      const boxes = [...cf.querySelectorAll("input[data-i]")];
      r.confirmRows = boxes.length === 1 && boxes.every((i) => !i.checked) && /J\. Imag\. Bot\./.test(cf.textContent);
      cf.querySelector(".ra-note").value = "the journal's cover";
      [...cf.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Confirm")?.click();
      await wait(300);
      r.untickedRefused = cf.open && app.refAudit.status("Alder2020") !== "verified";
      boxes[0].checked = true;
      [...cf.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Confirm")?.click();
      await waitFor(() => app.refAudit.status("Alder2020") === "verified");
      const am = app.refAudit.state.by_key.Alder2020 || {};
      r.confirmed = app.refAudit.status("Alder2020") === "verified" && am.how === "audit+hand" && (am.personFields || []).join() === "Short journal name"
        && (am.registryFields || []).includes("Title");
      // (one step: Undo takes the confirmation and the mark back, Redo puts them back)
      undo(v.state, v.dispatch);
      await app.refAudit.refresh();
      r.confirmUndo = app.refAudit.status("Alder2020") !== "verified" && !(ref("Alder2020")._verify || {}).dismissed;
      redo(v.state, v.dispatch);
      await app.refAudit.refresh();
      r.confirmRedo = app.refAudit.status("Alder2020") === "verified";
      // 2. Replace with the Registry's Record: both rows ticked; only the volume taken first
      document.body.dataset.selftestAt = "citation audit details: step 2 (2. Replace with the Registry's Record)";
      quillRow?.querySelector('button[data-act="replace"]')?.click();
      let rep = must(await waitFor(() => [...document.querySelectorAll("dialog[open]")].find((d) => d.querySelector(".ra-table"))), "no Replace dialog");
      // (a registry's value differing from the stored one isn't ticked for you: which is right is yours to say)
      const ticks = [...(rep?.querySelectorAll("input[data-i]") || [])];
      r.rows = ticks.length === 2 && ticks.every((i) => !i.checked) && /110-119/.test(rep.textContent) && /101-109/.test(rep.textContent);
      ticks[0] && (ticks[0].checked = true);
      [...(rep?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Replace Ticked")?.click();
      await waitFor(() => ref("Quill2021")?.volume === "12");
      r.onlyTicked = ref("Quill2021").volume === "12" && ref("Quill2021").page === "110-119" && app.refAudit.status("Quill2021") === "unverified";
      // (then the pages: nothing left open, marked)
      document.body.dataset.selftestAt = "citation audit details: step 3 ((then the pages: nothing left open, m)";
      must(await waitFor(() => dlg.querySelector('.ra-ref[data-key="Quill2021"] button[data-act="replace"]')), "no second Replace button");
      dlg.querySelector('.ra-ref[data-key="Quill2021"] button[data-act="replace"]')?.click();
      rep = must(await waitFor(() => [...document.querySelectorAll("dialog[open]")].find((d) => d.querySelector(".ra-table"))), "no second Replace dialog");
      for (const i of rep.querySelectorAll("input[data-i]")) i.checked = true;
      [...(rep?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Replace Ticked")?.click();
      await waitFor(() => ref("Quill2021")?.page === "101-109");
      await waitFor(() => app.refAudit.status("Quill2021") === "verified");
      r.replaced = ref("Quill2021").page === "101-109" && app.refAudit.status("Quill2021") === "verified";
      // 3. Approve by Hand: a report no registry knows, with what it was checked against
      document.body.dataset.selftestAt = "citation audit details: step 4 (3. Approve by Hand: a report no regis)";
      must(await waitFor(() => dlg.querySelector('.ra-ref[data-key="Board2018"] button[data-act="approve"]')), "no Approve by Hand button");
      dlg.querySelector('.ra-ref[data-key="Board2018"] button[data-act="approve"]')?.click();
      const ap = must(await waitFor(() => [...document.querySelectorAll("dialog[open]")].find((d) => d.querySelector(".ra-note"))), "no Approve dialog");
      if (ap) ap.querySelector(".ra-note").value = "the board's PDF, read in full";
      [...(ap?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Approve")?.click();
      await waitFor(() => app.refAudit.status("Board2018") === "verified");
      r.approved = app.refAudit.status("Board2018") === "verified" && (app.refAudit.state.by_key.Board2018 || {}).how === "hand";
      dlg.querySelector(".dialog-buttons button.primary")?.click();
      r.closed = await Promise.race([checking.then(() => true), wait(10000).then(() => false)]);
      await app.refAudit.refresh();
      r.countAfter = /3 of 3 verified/.test(await waitFor(() => /3 of 3/.test(count()) && count()));
      // (each mark says how it was earned: the two indexes alone, the two indexes and a person, by hand)
      const markText = [...document.querySelectorAll("#refpane .rp-verify.verified")].map((x) => x.textContent).join(" | ");
      r.paneMarks = document.querySelectorAll("#refpane .rp-verify.verified").length === 3 && /Verified: the two indexes agree \(\w+'s record and Europe PMC/.test(markText)
        && /confirmed 1 \(Short journal name\)/.test(markText) && /Verified by hand/.test(markText);
      if (!r.paneMarks) r.paneMarksSaid = markText;
      // 4. One Undo takes the approval back, the next the pages (the volume stays); Redo puts them back
      document.body.dataset.selftestAt = "citation audit details: step 5 (4. One Undo takes the approval back, )";
      undo(v.state, v.dispatch);
      await app.refAudit.refresh();
      r.undoApprove = app.refAudit.status("Board2018") !== "verified" && ref("Quill2021").page === "101-109";
      undo(v.state, v.dispatch);
      r.undoPages = ref("Quill2021").page === "110-119" && ref("Quill2021").volume === "12";
      redo(v.state, v.dispatch);
      redo(v.state, v.dispatch);
      await app.refAudit.refresh();
      r.redo = ref("Quill2021").page === "101-109" && app.refAudit.status("Board2018") === "verified";
      // 5. Journal Names: the pane's reference list in full, then abbreviated, then back with Undo
      document.body.dataset.selftestAt = "citation audit details: step 6 (5. Journal Names: the pane's referenc)";
      const flat = () => app.refPane.entries.map((e) => e.html.replace(/\s+/g, " ")).join(" ");
      app.setJournalNames("full");
      await waitFor(() => /Journal of Imaginary Botany/.test(flat()));
      r.full = /Journal of Imaginary Botany/.test(flat());
      app.setJournalNames("abbreviated");
      await waitFor(() => /J\. Imag\. Bot\./.test(flat()));
      r.abbreviated = /J\. Imag\. Bot\./.test(flat()) && !/Journal of Imaginary Botany/.test(flat()) && app.settings.journalNames === "abbreviated";
      undo(v.state, v.dispatch);
      await waitFor(() => /Journal of Imaginary Botany/.test(flat()));
      r.namesUndo = app.settings.journalNames === "full" && /Journal of Imaginary Botany/.test(flat());
    } finally {
      app.refAudit.quiet = true;
      app.refPane.close();
      closeDialogs();
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("citation audit: a file holding two different records under one key (edited outside prose) asks which to keep when it opens; until then every export stops, naming the key, and nothing is made; kept, one record is left and exports go ahead", async () => {
    const r = {};
    const waitFor = async (f, n = 400) => { let x = null; const t0 = Date.now(); while (!(x = f()) && Date.now() - t0 < n * 25) await wait(25); return x; };
    const chooser = () => [...document.querySelectorAll("dialog[open]")].find((d) => d.querySelector(".dup-records"));
    try {
      const t = (x) => schema.text(x);
      const d = await call("selftest_dir");
      const quillOld = { id: "Quill2021", type: "article-journal", title: "Branching in an imaginary orchrad", volume: "9", issued: { "date-parts": [[2021]] } };
      const quillNew = { id: "Quill2021", type: "article-journal", title: "Branching in an imaginary orchard", volume: "10", issued: { "date-parts": [[2021]] } };
      const pd = docToPandoc(N.doc.create(null, [N.title.create(null, t("Two of one")), N.paragraph.create(null, [t("Shoots branch "), N.citation.create({ keys: ["Quill2021"] }), t(".")])]), app.meta);
      const made = await call("write_linked_document", app.docId, d, "two-of-one", { pandoc: pd, review: { comments: {} }, references: [quillOld, quillNew], assets: [], settings: { journal: "nature" } }, `${d}/two-of-one.prose`);
      app.dirty = false;
      await app.openPath(made.path);
      // 1. Asked on opening; Decide Later keeps both
      let dlg = await waitFor(chooser);
      r.asked = !!dlg && /“Quill2021”/.test(dlg.textContent) && /orchrad/.test(dlg.textContent) && /orchard/.test(dlg.textContent);
      [...(dlg?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Decide Later")?.click();
      await wait(200);
      r.both = app.references.filter((x) => x.id === "Quill2021").length === 2;
      // 2. An export stops, naming the key, nothing made
      const q = app.exportAs("pdf", `${d}/two-of-one.pdf`);
      dlg = await waitFor(chooser);
      r.stopped = !!dlg && /two different records under the key “Quill2021”/.test(dlg.textContent) && !document.querySelector("dialog[open] .ra-gate");
      // 3. Kept: the corrected one; one record left, the export goes ahead next time
      dlg?.querySelectorAll('input[type=radio]')[1]?.click();
      [...(dlg?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Keep These")?.click();
      r.nothingMade = (await q) === null && !(await call("selftest_exists", `${d}/two-of-one.pdf`));
      await wait(200);
      const left = app.references.filter((x) => x.id === "Quill2021");
      r.kept = left.length === 1 && left[0].title === quillNew.title && app.dirty === true;
      const parts = await app.printedParts();
      r.goesAhead = !parts.error && parts.references.length === 1 && parts.references[0].title === quillNew.title;
    } finally {
      closeDialogs();
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("citation audit: a DOI an app found that nobody has confirmed (archive's record, carried in a file) is never verified: a confirmation the file holds reads as made elsewhere; Check References says so and where to confirm it (the library app), with no Dismiss, no Approve by Hand and no registry value; the References pane and the export check say it too, and the export stops", async () => {
    const r = {};
    const waitFor = async (f, n = 400) => { let x = null; const t0 = Date.now(); while (!(x = f()) && Date.now() - t0 < n * 25) await wait(25); return x; };
    const gateOpen = () => [...document.querySelectorAll("dialog[open]")].find((d) => d.querySelector(".ra-gate"));
    app.refAudit.quiet = false;
    try {
      const t = (x) => schema.text(x);
      const { records } = await call("selftest_refaudit_setup");
      const alder = records.find((x) => x.id === "Alder2020");
      // (found by its title; a co-author's confirmation, as their library app wrote it, in the file)
      const found = { doi: alder.DOI, by: "title", when: "2026-12-01T09:00:00Z", filled: { volume: alder.volume }, confirmed: { by: "Ben", when: "2026-12-02T10:00:00Z" } };
      const d = await call("selftest_dir");
      const pd = docToPandoc(N.doc.create(null, [N.title.create(null, t("Found by title")), N.paragraph.create(null, [t("Leaves fell "), N.citation.create({ keys: ["Alder2020"] }), t(".")])]), app.meta);
      const made = await call("write_linked_document", app.docId, d, "found-doi", { pandoc: pd, review: { comments: {} }, references: [{ ...alder, _archive_doi_found: found }], assets: [], settings: { journal: "nature" } }, `${d}/found-doi.prose`);
      app.dirty = false;
      await app.openPath(made.path);
      const ref = () => app.references.find((x) => x.id === "Alder2020");
      // 1. Read as made elsewhere: who and when never kept in the file, the DOI not confirmed here
      r.readAsElsewhere = !!ref() && ref()._archive_doi_found && ref()._archive_doi_found.confirmed === true && ref()._archive_doi_found.doi === alder.DOI;
      await app.refAudit.refresh();
      app.refPane.open();
      const pane = await waitFor(() => document.querySelector("#refpane .rp-verify")?.textContent);
      r.pane = /DOI was found by the paper's title and nobody has confirmed it/.test(pane || "");
      // 2. Check References: the finding, where to confirm it, no Dismiss, no Approve by Hand, no Replace
      const checking = app.checkReferences(true);
      const dlg = await settleDialog(checking);
      await waitFor(() => dlg?.querySelector(".ra-summary"), 1200);
      const row = dlg?.querySelector('.ra-ref[data-key="Alder2020"]');
      const li = row ? [...row.querySelectorAll("li")].find((x) => /was found by an app/.test(x.textContent)) : null;
      r.finding = !!li && /found by the paper's title/.test(li.textContent) && /Volume came with it/.test(li.textContent)
        && !!li.querySelector(".ra-found-where") && /archive ▸ Review DOIs Found by Title/.test(li.textContent);
      r.noDismiss = !!li && !li.querySelector('button[data-act="dismiss"]') && !!row && !row.querySelector('button[data-act="approve"]') && !row.querySelector('button[data-act="replace"]');
      r.notVerified = app.refAudit.status("Alder2020") !== "verified" && !(ref()._verify && ref()._verify.mark);
      r.summary = /a DOI an app found that nobody has confirmed/.test(dlg?.querySelector(".ra-summary")?.textContent || "");
      dlg?.querySelector(".dialog-buttons button.primary")?.click();
      await Promise.race([checking, wait(10000)]);
      // 3. The export check lists it, saying where it's confirmed; cancelled, nothing made
      const q = app.exportAs("pdf", `${d}/found-doi.pdf`);
      const g = await waitFor(gateOpen);
      const items = g ? [...g.querySelectorAll(".ra-gate li")].map((x) => x.textContent) : [];
      g?.dispatchEvent(new Event("cancel"));
      r.gate = items.length === 1 && /Alder2020/.test(items[0]) && /confirm it in your library app/.test(items[0]) && !(await q)
        && !(await call("selftest_exists", `${d}/found-doi.pdf`));
      if (!r.gate) r.gateSaid = items;
    } finally {
      app.refAudit.quiet = true;
      app.refPane.close();
      closeDialogs();
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("citation audit: a hold archive found from the paper's PDF (carried in a file) is never verified: the References pane, Check References (which detail, which source, settled in archive; Set Aside) and the export check say so, and set aside it goes; a check Crossref refused part-way says how many references couldn't be asked, with Check These Again, and marks none of them", async () => {
    const r = {};
    const waitFor = async (f, n = 400) => { let x = null; const t0 = Date.now(); while (!(x = f()) && Date.now() - t0 < n * 25) await wait(25); return x; };
    const gateOpen = () => [...document.querySelectorAll("dialog[open]")].find((d) => d.querySelector(".ra-gate"));
    app.refAudit.quiet = false;
    try {
      const t = (x) => schema.text(x);
      const { records } = await call("selftest_refaudit_setup");
      const alder = records.find((x) => x.id === "Alder2020");
      // (the PDF printing volume 12 where the reference and Crossref say 11, as archive's audit writes the hold)
      const hold = { v: 1, holds: [{ id: "pdf-differs", field: "volume", kind: "pdf", values: { label: "Volume", source: "12", stored: alder.volume, registry: alder.volume },
        stored: alder.volume, registry: { registry: alder.volume, source: "12", from: "a".repeat(64) } }] };
      // (and a paper whose DOI Crossref refuses to answer for: "too many requests")
      const rowan = { id: "Rowan2019", type: "article-journal", title: "Roots of an imaginary rowan", author: [{ family: "Rowan", given: "Ola" }],
        "container-title": "Journal of Imaginary Botany", volume: "8", issue: "1", page: "1-9", issued: { "date-parts": [[2019]] }, DOI: "10.5555/selftest.refused" };
      const d = await call("selftest_dir");
      const pd = docToPandoc(N.doc.create(null, [N.title.create(null, t("Held by the PDF")), N.paragraph.create(null, [t("Leaves fell "), N.citation.create({ keys: ["Alder2020", "Rowan2019"] }), t(".")])]), app.meta);
      const made = await call("write_linked_document", app.docId, d, "evidence-held", { pandoc: pd, review: { comments: {} }, references: [{ ...alder, _archive_evidence_held: hold }, rowan], assets: [], settings: { journal: "nature" } }, `${d}/evidence-held.prose`);
      app.dirty = false;
      await app.openPath(made.path);
      const ref = () => app.references.find((x) => x.id === "Alder2020");
      // 1. The file's hold read and kept; the References pane counts it and says where it's settled
      r.kept = !!ref() && JSON.stringify(ref()._archive_evidence_held) === JSON.stringify(hold);
      await app.refAudit.refresh();
      app.refPane.open();
      const mark = await waitFor(() => [...document.querySelectorAll("#refpane .rp-verify")].find((x) => /archive's check found/.test(x.textContent)));
      r.pane = !!mark && /^Not verified: archive's check found the volume \(its PDF\) printed otherwise/.test(mark.textContent)
        && /Settle it in archive, where the PDF is/.test(mark.title || "")
        && /held by a check of the paper's PDF or the publisher's page in archive/.test(document.querySelector("#refpane .rp-count")?.title || "");
      if (!r.pane) r.paneSaid = [...document.querySelectorAll("#refpane .rp-verify, #refpane .rp-count")].map((x) => `${x.textContent} | ${x.title}`);
      // 2. Check References: the finding names the volume and the PDF, says archive settles it; Set Aside;
      // Crossref's refusal said, the reference it couldn't ask not shown as checked, Check These Again
      const checking = app.checkReferences(true);
      const dlg = await settleDialog(checking);
      await waitFor(() => dlg?.querySelector(".ra-summary"), 1200);
      const row = dlg?.querySelector('.ra-ref[data-key="Alder2020"]');
      const li = row ? [...row.querySelectorAll("li")].find((x) => /paper's PDF, which prose doesn't have/.test(x.textContent)) : null;
      r.finding = !!li && /Volume/.test(li.textContent) && /12/.test(li.textContent) && /settle it in archive/.test(li.textContent)
        && /^Set Aside$/.test(li.querySelector('button[data-act="dismiss"]')?.textContent || "");
      r.notVerified = app.refAudit.status("Alder2020") !== "verified";
      r.summary = /held by a check of the paper's PDF/.test(dlg?.querySelector(".ra-summary")?.textContent || "");
      const ua = dlg?.querySelector(".ra-unasked");
      r.refused = !!ua && /^One reference couldn't be asked: Crossref refused further requests part-way/.test(ua.textContent) && !!ua.querySelector("button.ra-retry")
        && app.refAudit.status("Rowan2019") !== "verified";
      if (!r.refused) r.refusedSaid = ua?.textContent || dlg?.querySelector(".ra-details")?.textContent?.slice(0, 400) || null;
      // 3. Set Aside (after checking the source): the hold goes from the reference
      li?.querySelector('button[data-act="dismiss"]')?.click();
      await waitFor(() => !ref()._archive_evidence_held, 200);
      r.setAside = !ref()._archive_evidence_held;
      dlg?.querySelector(".dialog-buttons button.primary")?.click();
      await Promise.race([checking, wait(10000)]);
      // 4. Undo puts the hold back; the export check then lists it, saying where it's settled; cancelled, nothing made
      undo(app.view.state, app.view.dispatch);
      await waitFor(() => ref()._archive_evidence_held, 200);
      r.undo = JSON.stringify(ref()._archive_evidence_held) === JSON.stringify(hold);
      await app.refAudit.refresh();
      const q = app.exportAs("pdf", `${d}/evidence-held.pdf`);
      const g = await waitFor(gateOpen);
      const items = g ? [...g.querySelectorAll(".ra-gate li")].map((x) => x.textContent) : [];
      g?.dispatchEvent(new Event("cancel"));
      r.gate = items.some((x) => /Alder2020/.test(x) && /settle it in archive, where the PDF is/.test(x)) && !(await q)
        && !(await call("selftest_exists", `${d}/evidence-held.pdf`));
      if (!r.gate) r.gateSaid = items;
    } finally {
      app.refAudit.quiet = true;
      app.refPane.close();
      closeDialogs();
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("citation audit: the export check lists a linked supplement's own references too, under its name, on every route that prints them (PDF, Word, LaTeX, Copy for Google Docs, the submission package; not Send to Google Docs or Export References, which print this document's only), and only those its text cites; the export is handed exactly what was checked (a record the supplement's file holds but doesn't print is in no references.bib); a supplement that can't be read stops the export, also when it went while the package's dialog was open; switched off, an export says how many aren't verified", async () => {
    const r = {}, seenAt = {};
    const waitFor = async (f, n = 400) => { let x = null; const t0 = Date.now(); while (!(x = f()) && Date.now() - t0 < n * 25) await wait(25); return x; };
    const gateOpen = () => [...document.querySelectorAll("dialog[open]")].find((d) => d.querySelector(".ra-gate"));
    const was = app.prefs.referenceGate;
    app.refAudit.quiet = false;
    try {
      // This document cites Quill2021; its supplement, in a file of its own, cites Alder2020 and holds
      // Board2018's record for a citation left out (not printed: leaveout.js)
      await refauditDocument(app);
      const t = (x) => schema.text(x);
      const leftOut = N.citation.create({ keys: ["Board2018"] }, null, [schema.marks.leftout.create()]);
      v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Branching in an imaginary orchard")),
        N.paragraph.create(null, [t("Shoots branch "), N.citation.create({ keys: ["Quill2021"] }), t(".")]),
        N.supplement.create(null, [N.heading.create({ level: 1 }, t("Methods in full")), N.paragraph.create(null, [t("Leaves were counted "), N.citation.create({ keys: ["Alder2020"] }), t(". "), leftOut])])]));
      const d = await call("selftest_dir");
      app.path = `${d}/gate-supp.prose`;
      app.name = "gate-supp";
      await app.save(false);
      r.linked = !!(await app.supplementToOwnFile(`${d}/gate-supp \u2013 Supporting information.prose`)) && !!supplementOf(v.state.doc)?.linked;
      await app.refAudit.refresh();
      // Each route: stopped, Alder2020 listed under the supplement's own file, nothing made
      const listed = (g) => ({ heads: [...g.querySelectorAll(".ra-gate-doc")].map((h) => h.textContent),
        items: [...g.querySelectorAll(".ra-gate li")].map((li) => li.textContent) });
      const route = async (name, start, before = null) => {
        const q = start();
        if (before) await before();
        const g = await waitFor(gateOpen);
        const seen = g ? listed(g) : null;
        g?.dispatchEvent(new Event("cancel"));
        const got = await q;
        r[name] = !!seen && seen.items.some((x) => x.includes("Alder2020")) && seen.items.some((x) => x.includes("Quill2021"))
          && !seen.items.some((x) => x.includes("Board2018")) && seen.heads.length === 2 && /Supporting information/.test(seen.heads[1]) && !got;
        if (!r[name]) seenAt[name] = seen;
      };
      await route("pdf", () => app.exportAs("pdf", `${d}/gate-supp.pdf`));
      await route("word", () => app.exportAs("docx", `${d}/gate-supp.docx`, { coauthorDetails: false }));
      await route("latex", () => app.exportAs("latex", `${d}/gate-supp-latex`));
      await route("googleCopy", () => app.copyForGoogleDocs());
      // (Send to Google Docs sends this document's text alone: its references only)
      {
        const q = app.sendToGoogle();
        const g = await waitFor(gateOpen);
        const seen = g ? listed(g) : null;
        g?.dispatchEvent(new Event("cancel"));
        const got = await q;
        r.googleSend = !!seen && seen.items.some((x) => x.includes("Quill2021")) && !seen.items.some((x) => x.includes("Alder2020")) && seen.heads.length === 0 && !got;
        if (!r.googleSend) seenAt.googleSend = seen;
      }
      app.packageFolder = `${d}/gate-supp-package`;
      await route("package", () => app.submissionPackage(), async () => {
        const dlg = await settleDialog();
        dlg?.querySelector(".dialog-buttons button.primary")?.click();
      });
      app.packageFolder = null;
      r.nothingMade = !(await call("selftest_exists", `${d}/gate-supp.pdf`)) && !(await call("selftest_exists", `${d}/gate-supp.docx`));
      // Export References writes this document's references only: the supplement's aren't listed
      const q = app.exportReferenceFile();
      const g = await waitFor(gateOpen);
      const seen = g ? listed(g) : null;
      g?.dispatchEvent(new Event("cancel"));
      await q;
      r.refFile = !!seen && seen.items.some((x) => x.includes("Quill2021")) && !seen.items.some((x) => x.includes("Alder2020")) && seen.heads.length === 0;
      if (!r.refFile) seenAt.refFile = seen;
      // Switched off: the export goes on, and its panel says how many aren't verified; the LaTeX
      // package's references.bib holds what was checked: this document's and the supplement's printed ones
      app.prefs = await call("prefs_set", { referenceGate: false });
      const p = app.exportAs("latex", `${d}/gate-supp-off.zip`);
      let panel = null;
      for (let i = 0; i < 2400 && !(panel && (panel.classList.contains("done") || panel.classList.contains("failed"))); i++) { await wait(50); panel = document.querySelector("dialog.export-panel"); }
      const notes = panel ? panel.querySelector(".export-notes").textContent : "";
      panel?.querySelector(".export-ok")?.click();
      await p;
      r.offSaid = !gateOpen() && notes.includes("Reference check is off: 2 references are not verified.");
      if (!r.offSaid) seenAt.notes = notes;
      const bib = await call("selftest_word_part", `${d}/gate-supp-off.zip`, "manuscript/references.bib");
      r.bib = /\{Quill2021,/.test(bib) && /\{Alder2020,/.test(bib) && !bib.includes("Board2018");
      if (!r.bib) seenAt.bib = bib.slice(0, 600);
      app.prefs = await call("prefs_set", { referenceGate: true });
      // A supplement that can't be read (moved away): the export stops and says so, nothing made
      const link = supplementOf(v.state.doc);
      const moveAway = () => { const s = supplementOf(v.state.doc); v.dispatch(v.state.tr.setNodeMarkup(s.pos, null, { ...s.node.attrs, file: "gate-supp (moved).prose" }).setMeta("addToHistory", false)); };
      const putBack = () => { const s = supplementOf(v.state.doc); v.dispatch(v.state.tr.setNodeMarkup(s.pos, null, { ...link.node.attrs }).setMeta("addToHistory", false)); };
      const stopped = async (start, before = null) => {
        const q = start();
        if (before) await before();
        const dlg = await waitFor(() => [...document.querySelectorAll("dialog[open]")].find((x) => /couldn't read the supplement's own file/.test(x.textContent)));
        const said = !!dlg && /gate-supp \(moved\)\.prose/.test(dlg.textContent) && !gateOpen();
        dlg?.querySelector(".dialog-buttons button")?.click();
        const got = await q;
        return said && !got;
      };
      moveAway();
      r.unreadablePdf = await stopped(() => app.exportAs("pdf", `${d}/gate-supp-gone.pdf`)) && !(await call("selftest_exists", `${d}/gate-supp-gone.pdf`));
      putBack();
      // (the package's dialog opened with the supplement there; it went before Make: gathered again, stopped)
      app.packageFolder = `${d}/gate-supp-package-2`;
      r.unreadablePackage = await stopped(() => app.submissionPackage(), async () => {
        const dlg = await settleDialog();
        moveAway();
        dlg?.querySelector(".dialog-buttons button.primary")?.click();
      }) && (await call("selftest_list", `${d}/gate-supp-package-2`)).length === 0;
      putBack();
      app.packageFolder = null;
    } finally {
      app.prefs = await call("prefs_set", { referenceGate: was !== false });
      app.packageFolder = null;
      app.refAudit.quiet = true;
      app.refPane.close();
      closeDialogs();
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, seenAt });
  });

  await check("citation audit: an export with a cited reference not verified stops with the list (Return checks them, Escape cancels, a click on Export Anyway goes on and says so); Settings ▸ References' switch turns the check off; saving never waits for it", async () => {
    const r = {};
    // (time, not tries: a window in the background gets its timers late)
    const waitFor = async (f, n = 400) => { let x = null; const t0 = Date.now(); while (!(x = f()) && Date.now() - t0 < n * 25) await wait(25); return x; };
    const gateOpen = () => [...document.querySelectorAll("dialog[open]")].find((d) => d.querySelector(".ra-gate"));
    const finishExport = async (p) => {
      for (let i = 0; i < 900; i++) { const pnl = document.querySelector("dialog.export-panel"); if (pnl && (pnl.classList.contains("done") || pnl.classList.contains("failed"))) { pnl.querySelector(".export-ok")?.click(); break; } await wait(50); }
      return p;
    };
    const was = app.prefs.referenceGate;
    app.refAudit.quiet = false;
    try {
      await refauditDocument(app);
      const d = await call("selftest_dir");
      // 1. Stopped, with the three references listed; Escape cancels: no file
      let p = app.exportAs("pdf", `${d}/gate-cancel.pdf`);
      let g = await waitFor(gateOpen);
      r.listed = !!g && g.querySelectorAll(".ra-gate li").length === 3 && /Quill/.test(g.textContent) && /Export Anyway/.test(g.textContent);
      // (Return is the safe choice: the default button checks the references, and has the focus; Export
      // Anyway takes a click)
      const primary = g?.querySelector(".dialog-buttons button.primary");
      r.safeDefault = primary?.textContent === "Check References…" && document.activeElement === primary
        && [...g.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Export Anyway")?.className !== "primary";
      g?.dispatchEvent(new Event("cancel"));
      r.cancelled = (await p) === null && !(await call("selftest_exists", `${d}/gate-cancel.pdf`));
      // 2. Saving doesn't ask
      app.path = `${d}/gate-save.prose`;
      app.name = "gate-save";
      await app.save(false);
      r.saved = !gateOpen() && await call("selftest_exists", `${d}/gate-save.prose`);
      // 3. Export Anyway: the PDF made, and said
      p = app.exportAs("pdf", `${d}/gate-anyway.pdf`);
      g = await waitFor(gateOpen);
      [...(g?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Export Anyway")?.click();
      await finishExport(p);
      r.anyway = await call("selftest_exists", `${d}/gate-anyway.pdf`) && !!app.refAudit.overridden && app.refAudit.overridden.n === 3;
      // 4. The other routes ask too: Export References, the submission package's, Word's
      const asks = async (start) => {
        const q = start();
        const gg = await waitFor(gateOpen);
        gg?.dispatchEvent(new Event("cancel"));
        await q;
        return !!gg;
      };
      r.routes = await asks(() => app.exportReferenceFile()) && await asks(() => app.exportAs("docx", `${d}/gate.docx`, { coauthorDetails: false }));
      // 5. Settings ▸ References' switch off: no list, the export goes straight on
      app.prefs = await call("prefs_set", { referenceGate: false });
      p = app.exportAs("pdf", `${d}/gate-off.pdf`);
      await wait(300);
      r.off = !gateOpen();
      await finishExport(p);
      r.offMade = await call("selftest_exists", `${d}/gate-off.pdf`);
    } finally {
      app.prefs = await call("prefs_set", { referenceGate: was !== false });
      app.refAudit.quiet = true;
      app.refPane.close();
      closeDialogs();
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("citation audit: archive's Use Mine shows each field that would change before taking your library's details, as one Undo; Cancel keeps the document's", async () => {
    const r = {};
    // (time, not tries: a window in the background gets its timers late)
    const waitFor = async (f, n = 400) => { let x = null; const t0 = Date.now(); while (!(x = f()) && Date.now() - t0 < n * 25) await wait(25); return x; };
    const s = await call("selftest_archive_setup");
    await app.archive.look();
    const doc = await call("selftest_archive_differs", s.library, s.rootsId);
    app.refAudit.quiet = false;
    try {
      app.dirty = false;
      await app.openPath(doc.doc);
      app.refPane.open();
      const ref = () => app.references.find((x) => x.id === doc.key);
      let btn = await waitFor(() => document.querySelector(`#refpane .rp-archive button[data-arch=mine][data-key="${doc.key}"]`));
      r.differs = !!btn;
      // 1. Cancel: nothing taken
      btn?.click();
      let pv = await waitFor(() => [...document.querySelectorAll("dialog[open]")].find((x) => x.querySelector(".ra-table")));
      const rows = [...(pv?.querySelectorAll(".ra-table tbody tr") || [])].map((tr) => tr.firstElementChild.textContent);
      r.preview = rows.includes("Title") && rows.includes("Volume") && /Betula/.test(pv?.textContent || "");
      [...(pv?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Cancel")?.click();
      await wait(300);
      r.kept = /Betula/.test(ref().title) && ref().volume === "41";
      // 2. Use Mine: a title and volume another copy changes start unticked (final review M2: no registry
      // behind either copy); ticked by hand, taken, one Undo puts the document's back
      btn = await waitFor(() => document.querySelector(`#refpane .rp-archive button[data-arch=mine][data-key="${doc.key}"]`));
      btn?.click();
      pv = await waitFor(() => [...document.querySelectorAll("dialog[open]")].find((x) => x.querySelector(".ra-table")));
      const box = pv?.querySelector(".ra-ref input[type=checkbox]");
      r.unticked = !!box && !box.checked;
      if (box) box.checked = true;
      [...(pv?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Use Mine")?.click();
      await waitFor(() => !/Betula/.test(ref().title));
      r.taken = !/Betula/.test(ref().title) && ref().volume !== "41";
      undo(v.state, v.dispatch);
      r.undone = /Betula/.test(ref().title) && ref().volume === "41";
    } finally {
      app.refAudit.quiet = true;
      app.refPane.close();
      closeDialogs();
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("Appearance: Dark makes the page dark too, Keep the Page White keeps it white, the accent colour follows; a General document's Modern theme sets its fonts and heading colour", async () => {
    app.prefs.last_journal = "general";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    const page = () => getComputedStyle(v.dom).backgroundColor;
    const lum = (c) => { const m = c.match(/\d+(\.\d+)?/g) || [255, 255, 255]; return (Number(m[0]) + Number(m[1]) + Number(m[2])) / 3; };
    try {
      await app.setTheme({ theme: "dark", pageWhite: false, accent: "blue" });
      r.dark = document.documentElement.dataset.theme === "dark" && lum(page()) < 60 && lum(getComputedStyle(document.body).backgroundColor) < 60;
      await app.setTheme({ pageWhite: true });
      r.white = document.documentElement.dataset.page === "white" && lum(page()) > 240 && lum(getComputedStyle(v.dom).color) < 80;
      await app.setTheme({ accent: "green" });
      r.accent = /hsl\(148/.test(document.documentElement.style.getPropertyValue("--accent"));
      await app.setTheme({ theme: "light", pageWhite: false, accent: "blue" });
      r.light = document.documentElement.dataset.theme === "light" && lum(page()) > 240;
      app.setDocTheme("modern");
      const fonts = new Set(app.info.fonts || []);
      const want = ["Helvetica Neue", "Helvetica", "Arial", "Verdana"].find((f) => fonts.has(f));
      r.theme = app.settings.docTheme === "modern" && (!want || app.settings.styles.normal.font === want)
        && app.el.page.style.getPropertyValue("--h1-color") === "#1f4e8c";
      app.setDocTheme("classic");
      r.classic = !app.settings.docTheme && !app.settings.look && !app.el.page.style.getPropertyValue("--h1-color");
    } finally {
      await app.setTheme({ theme: "light", pageWhite: false, accent: "blue" });
    }
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("Themes: each of the suite's themes colours the window as its catalogue says, with the ribbon's and status bar's text readable (4.5:1), and keeps the page white paper with dark text (prose's Dark alone darkens it); View ▸ Accent Colour and Keep the Page White are for Light and Dark only, greyed with the reason elsewhere; Match the system takes the day or night theme; the Settings gallery lists every theme and choosing one applies it", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const root = document.documentElement, r = {}, bad = [];
    const was = Object.fromEntries(["theme", "theme_day", "theme_night", "glass", "pageWhite", "accent"].map((k) => [k, app.prefs[k]]));
    // (colours as numbers, WCAG contrast; a colour with alpha laid over the one behind it)
    const num = (c) => { const m = String(c).match(/[\d.]+/g); return m ? [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]] : null; };
    const hex = (h) => { const s = h.replace("#", ""); const f = s.length === 3 ? [...s].map((x) => x + x) : s.match(/../g); return [...f.slice(0, 3).map((x) => parseInt(x, 16)), 1]; };
    const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
    const lumOf = (c) => { const [R, G, B] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * R + 0.7152 * G + 0.0722 * B; };
    const ratio = (f, b) => { const x = lumOf(over(f, b)), y = lumOf(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const same = (a, b) => a && b && [0, 1, 2].every((i) => Math.abs(a[i] - b[i]) <= 1);
    const bgOf = (el) => num(getComputedStyle(el).backgroundColor);
    const page = () => bgOf(v.dom), pageInk = () => num(getComputedStyle(v.dom).color);
    const themes = app.info?.themes || [];
    r.count = themes.length === 22;
    try {
      // 1. Every theme, chosen in turn (glass off, so the chrome is its own colour)
      for (const t of themes) {
        await app.setTheme({ theme: t.id, glass: "off", pageWhite: false, accent: "green" });
        const tab = app.el.ribbon.querySelector(".ribbon-tab.active");
        const status = bgOf(app.el.status), own = t.id === "light" || t.id === "dark";
        const menuNote = app.themeMenu().find((m) => m && m.title === "Keep the Page White");
        const accents = app.accentMenu().filter((m) => m && /^accent_/.test(m.action || ""));
        const why = [
          root.dataset.uiTheme === t.id || "data-ui-theme",
          root.dataset.theme === (t.dark ? "dark" : "light") || "data-theme",
          same(status, hex(t.colors.chrome)) || `status bar ${getComputedStyle(app.el.status).backgroundColor} not ${t.colors.chrome}`,
          ratio(num(getComputedStyle(app.el.status).color), status) >= 4.5 || "status text contrast",
          !tab || ratio(num(getComputedStyle(tab).color), bgOf(tab)) >= 4.5 || "ribbon tab contrast",
          t.id === "dark" ? page()[0] < 60 || "Dark's dark page" : same(page(), [255, 255, 255]) || `page ${getComputedStyle(v.dom).backgroundColor}`,
          ratio(pageInk(), page()) >= 7 || "page text",
          own === !!root.style.getPropertyValue("--accent") || "accent inline",
          own === accents.every((m) => m.enabled !== false) || "accent menu",
          own || accents.every((m) => m.enabled === false) && /has its own/.test(app.accentMenu()[0].title) || "accent menu greyed",
          own === (menuNote?.enabled !== false) || "Keep the Page White",
          own || app.themeMenu().some((m) => m && m.title === `The page is always white in ${t.name}`) || "page note",
        ].filter((x) => x !== true);
        if (why.length) bad.push(`${t.id}: ${why.join(", ")}`);
      }
      r.themes = !bad.length;
      // 2. Keep the Page White in prose's Dark
      await app.setTheme({ theme: "dark", pageWhite: true });
      r.darkWhite = root.dataset.page === "white" && same(page(), [255, 255, 255]);
      // 3. Match the system: the day theme or the night theme, by the system's mode
      await app.setTheme({ theme: "system", theme_day: "pistachio", theme_night: "dracula", pageWhite: false });
      const night = matchMedia("(prefers-color-scheme: dark)").matches;
      const css = document.getElementById("theme-vars")?.textContent || "";
      r.system = root.dataset.uiTheme === (night ? "dracula" : "pistachio") && /prefers-color-scheme: dark/.test(css)
        && same(bgOf(app.el.status), hex(themes.find((t) => t.id === (night ? "dracula" : "pistachio")).colors.chrome));
      r.systemMenu = app.themeMenu()[0].check === true;
      // 4. The Settings gallery: Match the system and every theme, a tile chosen applies it
      const p = app.citationSources({ focus: "theme" });
      let dlg = null;
      for (let i = 0; i < 80 && !(dlg = document.querySelector("dialog[open] .theme-chooser")?.closest("dialog")); i++) await wait(25);
      const tiles = dlg ? [...dlg.querySelectorAll(".theme-tile")] : [];
      r.gallery = tiles.length === themes.length + 1 && tiles[0].dataset.themeId === "system" && tiles[0].getAttribute("aria-checked") === "true";
      tiles.find((b) => b.dataset.themeId === "solarized-light")?.click();
      for (let i = 0; i < 80 && root.dataset.uiTheme !== "solarized-light"; i++) await wait(25);
      await app.glassReady;
      r.chosen = app.prefs.theme === "solarized-light" && root.dataset.uiTheme === "solarized-light"
        && tiles.find((b) => b.dataset.themeId === "solarized-light").getAttribute("aria-checked") === "true"
        && same(page(), [255, 255, 255]);
      if (dlg) [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Cancel")?.click();
      await p;
    } finally {
      await app.setTheme({ theme: was.theme || "light", theme_day: was.theme_day || "light", theme_night: was.theme_night || "dark",
        glass: was.glass || "off", pageWhite: !!was.pageWhite, accent: was.accent || "blue" });
    }
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, bad });
  });

  await check("View ▸ Glass: the ribbon, panes and status bar show the glass (the Mac's own behind the window, the title bar tinted to match), the page stays solid, menus are frosted; Subtle paints more of prose's colour than Standard, Clear the least; Off is solid; Reduce Transparency turns it off and Increase Contrast makes it nearly solid", async () => {
    const r = {};
    const alpha = (el) => { const c = rgba(getComputedStyle(el).backgroundColor); return c ? c[3] : 1; };
    const ribbon = app.el.ribbon, status = app.el.status, nav = app.el.nav, scroller = app.el.scroller;
    const was = app.prefs.glass;
    try {
      await app.setTheme({ theme: "light", glass: "standard" });
      const st = app.glass.state, root = document.documentElement;
      r.standard = root.dataset.glass === "standard" && alpha(ribbon) < 0.8 && alpha(status) < 0.8 && alpha(nav) < 0.8;
      r.solid = alpha(scroller) === 1 && alpha(app.view.dom) === 1;
      r.mac = app.info.platform !== "darwin" || (st.material === "glass" || st.material === "vibrancy");
      if (app.info.platform === "darwin") {
        const d = await call("glass_describe");
        const tint = app.glass.tint("standard", st.material);
        r.native = !!d.effect && d.behind && d.fills && !d.opaque && !d.drawsBackground && JSON.stringify(d.titlebarTint) === JSON.stringify(tint);
      }
      app.contextMenu.show([{ label: "One", run: () => {} }], 200, 200);
      const menu = document.querySelector(".context-menu");
      r.frosted = !!menu && /blur/.test(getComputedStyle(menu).webkitBackdropFilter || getComputedStyle(menu).backdropFilter || "") && alpha(menu) < 1;
      app.contextMenu.close();
      const levels = {};
      for (const level of ["subtle", "standard", "clear"]) { await app.setTheme({ glass: level }); levels[level] = alpha(ribbon); }
      r.order = levels.subtle > levels.standard && levels.standard > levels.clear;
      await app.setTheme({ theme: "dark", glass: "clear" });
      r.dark = alpha(ribbon) < 0.8 && alpha(app.view.dom) === 1;
      await app.setTheme({ theme: "light", glass: "off" });
      r.off = root.dataset.glass === "off" && alpha(ribbon) === 1 && alpha(document.body) === 1;
      if (app.info.platform === "darwin") { const d = await call("glass_describe"); r.offNative = !d.effect && d.opaque && d.drawsBackground; }
      r.menu = app.menuSpec().find((m) => m.title === "View").items.find((i) => i.title === "Glass")?.items.map((i) => i.title).join() === "Off,Subtle,Standard,Clear";
      await app.setTheme({ glass: "standard" });
      await app.glass.systemChanged({ reduceTransparency: true, increaseContrast: false });
      r.reduce = root.dataset.glass === "off" && alpha(ribbon) === 1;
      await app.glass.systemChanged({ reduceTransparency: false, increaseContrast: true });
      r.contrast = root.dataset.glass === "standard" && alpha(ribbon) > 0.9;
      await app.glass.systemChanged({ reduceTransparency: false, increaseContrast: false });
      r.back = root.dataset.glass === "standard" && alpha(ribbon) < 0.8;
    } finally {
      await app.glass.systemChanged({ reduceTransparency: false, increaseContrast: false });
      await app.setTheme({ theme: "light", glass: was || "standard" });
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  // The panes over the glass (labapp panes.css), the combo boxes (selftest-panes.js)
  await panesChecks({ check, app, focusEventsCome, skipPart, NO_FOCUS });

  await check("A code box from ``` (house style keeps out of it); Find with Word's wildcards, Replace with a group; Save Checkpoint… with a note, in History by its name", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Code")), N.paragraph.create(null, schema.text("Samples SFL-1 and SFL-12 by Smith 2020.")), N.paragraph.create()]));
    v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
    await typeText("```bash ");
    r.box = v.state.selection.$from.parent.type === N.code_block && v.state.selection.$from.parent.attrs.lang === "bash";
    await typeText("awk '$3 > 10000' p<0.05 10kb ");
    r.untouched = v.state.selection.$from.parent.textContent === "awk '$3 > 10000' p<0.05 10kb ";
    // Find: wildcards
    app.openFind(true);
    const bar = document.getElementById("find-bar");
    bar.querySelector(".find-mode").value = "wildcards";
    bar.querySelector(".find-q").value = "SFL-[0-9]@";
    app.runSearch();
    r.found = searchKey.getState(v.state).matches.length === 2;
    bar.querySelector(".find-q").value = "(<[A-Z][a-z]@>) (<[0-9]{4}>)";
    bar.querySelector(".find-case").checked = true;
    app.runSearch();
    bar.querySelector(".find-r").value = "\\1 (\\2)";
    app.replaceEvery();
    r.replaced = v.state.doc.textContent.includes("by Smith (2020).");
    app.closeFind();
    bar.querySelector(".find-mode").value = "plain";
    bar.querySelector(".find-case").checked = false;
    // Save Checkpoint… with a note (a saved document's; History on, as by default)
    app.path = `${dir}/named.prose`;
    await app.save(false);
    const naming = app.saveCheckpoint();
    const box = await settleDialog(naming);
    if (box) { box.querySelector("input").value = "Submitted to Nature"; box.querySelector(".dialog-buttons button.primary").click(); }
    await naming;
    const list = await call("versions_list", app.settings.id);
    r.named = list.versions.some((x) => x.label === "Submitted to Nature");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("Replace Picture on a figure that's page 3 of a PDF of main figures: the new file's page 3, measured and cropped as page 3 (not page 1's size and crop); a one-page file: its page 1", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const pdf = await call("selftest_pdf_pages", 3);   // (pages 90, 105 and 120 mm tall, each drawn on its top 70%)
    const placed = await call("add_figure", app.docId, pdf);
    const got = await call("figure_pages", app.docId, placed.asset, [3]);
    const p3 = got.pages[0];
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Replace")), N.paragraph.create(null, schema.text("Text.")),
      N.figure.create({ id: "fig-repl01", asset: placed.asset, page: 3, width: p3.width, height: p3.height, cropTop: p3.crop_top, cropBottom: p3.crop_bottom, autocrop: true },
        [N.figcaption.create(null, schema.text("The third figure."))])]));
    const fig = () => { let f = null; v.state.doc.descendants((n, pos) => { if (!f && n.type === N.figure) f = { n, pos }; return !f; }); return f; };
    const r = {};
    // The same file again (a new export of the figures): still its page 3, at page 3's size and crop
    await app.replaceFigure(fig().pos, pdf);
    let a = fig().n.attrs;
    r.page3 = a.page === 3 && Math.abs(a.height - 120) < 0.2 && Math.abs(a.cropBottom - 36) < 0.5 && a.id === "fig-repl01";
    // A one-page file (an SVG, 120 × 50 mm): its page 1, at its own size
    await app.replaceFigure(fig().pos, await call("selftest_svg"));
    a = fig().n.attrs;
    r.onePage = a.page === 1 && Math.abs(a.width - 120) < 0.5 && a.id === "fig-repl01";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, attrs: fig().n.attrs });
  });

  await check("Comments, as in Word: clicking a comment's words brings its card level with them (the cards above moved up to make room); clicking a card selects its words, in the middle of the window, the editor keeping the focus; text selected in a card (to copy) doesn't jump", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const shown = document.body.classList.contains("show-comments");
    document.body.classList.add("show-comments");
    // (the cards glide to their places, a CSS transition, which the hidden self-test window doesn't
    // run: they'd be measured where they started from)
    const still = document.createElement("style");
    still.textContent = ".comment-card { transition: none !important; }";
    document.head.append(still);
    const filler = () => N.paragraph.create(null, schema.text("Filler that pushes the commented paragraph down the page, and the end further."));
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Cards")),
      ...Array.from({ length: 14 }, filler), N.paragraph.create(null, schema.text("Alpha beta gamma delta epsilon zeta eta theta.")), ...Array.from({ length: 40 }, filler)]));
    const at = (word) => { let p = null; v.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(word)) p = pos + n.text.indexOf(word); return p === null; }); return p; };
    // Three comments on words of one line: their cards stack down from it
    const ids = [];
    for (const w of ["Alpha", "gamma", "epsilon"]) {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(w), at(w) + w.length)));
      app.comments.add();
      ids.push(app.comments.active);
      app.comments.post(app.comments.active, `About ${w}, a comment long enough to take two lines in its card.`);
    }
    const r = {};
    const card = (id) => document.querySelector(`.comment-card[data-id="${id}"]`)?.getBoundingClientRect();
    // The third's words clicked: its card level with them, the other two above it
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("epsilon") + 2)));
    // (up to 1.5 s for the cards to be laid out again: a busy machine, the CI's, can take longer than 60 ms)
    let words, third, first, second;
    for (let i = 0; i < 30; i++) {
      await wait(50);
      words = v.coordsAtPos(at("epsilon")); third = card(ids[2]); first = card(ids[0]); second = card(ids[1]);
      if (third && Math.abs(third.top - words.top) < 4) break;
    }
    r.level = !!third && Math.abs(third.top - words.top) < 4;
    r.aboveIt = !!first && !!second && first.bottom <= second.top && second.bottom <= third.top;
    // Text selected in a card (to copy): no jump
    const sc = document.getElementById("scroller");
    const before = v.state.selection.from, words0 = document.querySelector(`.comment-card[data-id="${ids[0]}"] .comment-text`);
    const range = document.createRange();
    range.selectNodeContents(words0);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    words0.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await wait(60);
    r.copyable = v.state.selection.from === before && !window.getSelection().isCollapsed;
    // The first card clicked (its message, not its reply box): its words selected and in the middle of the window
    window.getSelection().removeAllRanges();
    sc.scrollTop = 0;
    document.querySelector(`.comment-card[data-id="${ids[0]}"] .comment-text`).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await wait(60);
    // (and its header: the same)
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("theta"))));
    await wait(60);
    document.querySelector(`.comment-card[data-id="${ids[1]}"] .comment-who`).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
    await wait(60);
    r.header = v.state.selection.from === at("gamma") && v.state.selection.to === at("gamma") + 5;
    document.querySelector(`.comment-card[data-id="${ids[0]}"] .comment-text`).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await wait(60);
    const sel = v.state.selection, alpha = at("Alpha");
    r.selected = sel.from === alpha && sel.to === alpha + 5;
    const w0 = v.coordsAtPos(alpha), box = sc.getBoundingClientRect();
    r.centred = Math.abs((w0.top + w0.bottom) / 2 - (box.top + box.height / 2)) < 40;
    r.focused = v.hasFocus();
    const c0 = card(ids[0]);
    r.cardLevel = !!c0 && Math.abs(c0.top - w0.top) < 4;
    still.remove();
    document.body.classList.toggle("show-comments", shown);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, words: Math.round(words.top), third: third && Math.round(third.top), c0: c0 && Math.round(c0.top), w0: Math.round(w0.top) });
  });

  await check("A comment being typed survives the cards being drawn again (as the pages typeset); in a narrow window the active card is scrolled into view (Print Layout, Pages Beside with the pages hidden and shown); a save checks the file hasn't changed since (another computer, another window)", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Drafts")), N.paragraph.create(null, schema.text("Leaves grow in spring."))]));
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("Leaves")) at = pos; return at === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at, at + 6)));
    app.run("newComment");
    await wait(80);
    let ta = document.querySelector(".comment-card textarea");
    if (ta) { ta.focus(); ta.value = "Which trees"; ta.setSelectionRange(5, 5); }
    app.comments.render();
    v.dispatch(v.state.tr.insertText("!", v.state.doc.content.size - 1));   // (a change to the text: drawn again)
    app.comments.render();
    ta = document.querySelector(".comment-card textarea");
    r.draft = !!ta && ta.value === "Which trees";
    r.focus = !!ta && document.activeElement === ta && ta.selectionStart === 5;
    if (ta) ta.value = "";
    // A window too narrow for the page and the comments both: clicking the commented words brings
    // the card into view sideways. In each view (Print Layout; Pages Beside, its pages hidden and
    // shown, the default), set here rather than left from the checks before: Pages Beside fits its
    // column to the text's pane, so how far the card hangs past the edge depends on the view
    // (17 Nov 2026: it failed whenever the view left over was Pages Beside with the pages shown,
    // the card then only partly past the edge, which the check had taken for "in view")
    const sc = app.scroller, was = { layout: app.prefs.view.layout, pagesHidden: !!app.prefs.view.pagesHidden, comments: !!app.prefs.view.comments, navigation: !!app.prefs.view.navigation, markup: app.prefs.view.markup || "all" };
    const cardBox = () => document.querySelector(".comment-card")?.getBoundingClientRect();
    const seen = {};
    for (const [name, view] of [["print", { layout: "print" }], ["besideHidden", { layout: "beside", pagesHidden: true }], ["beside", { layout: "beside", pagesHidden: false }]]) {
      await app.setView({ ...view, comments: true, markup: "all", navigation: false });
      // (the text's pane narrowed, and laid out for it at once, as a window resized is: app.windowResized)
      sc.style.maxWidth = "620px";
      app.equalize();
      sc.scrollLeft = 0;
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 1)));
      app.comments.render();
      const box = sc.getBoundingClientRect(), off = cardBox();
      // (out of view to start with, wholly or in part: past the pane's right edge)
      r[`${name}Off`] = !!off && off.right > box.right + 1;
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at + 2)));
      app.comments.render();
      const card = cardBox();
      r[`${name}Shown`] = !!card && card.left >= box.left && card.right <= box.right;
      r[`${name}Cards`] = !!card && card.width < 240;
      seen[name] = { off: off && [off.left, off.right].map(Math.round), card: card && [card.left, card.right].map(Math.round), pane: [box.left, box.right].map(Math.round), scrolled: Math.round(sc.scrollLeft) };
      sc.style.maxWidth = "";
      app.equalize();
      sc.scrollLeft = 0;
    }
    await app.setView(was);
    // The save, and the same file saved from elsewhere in between
    app.path = `${dir}/conflict.prose`;
    await app.save(false);
    // (another window's save, with words of its own: one with nothing changed leaves the same file, and nothing to ask)
    const payload = { ...app.payload(v.state.tr.insertText(" Typed elsewhere.", v.state.doc.content.size - 1).doc), settings: { ...app.settings } };
    await call("save_document", app.docId, payload, app.path, false);
    v.dispatch(v.state.tr.insertText(" More.", v.state.doc.content.size - 1));
    app.prefs.combineAtSave = false;   // (the question itself; combined by itself: selftest-sharing.js)
    const saving = app.save(false);
    const dlg = await settleDialog(saving);
    r.asked = !!dlg && /changed since you opened it/.test(dlg.textContent);
    r.when = !!dlg && /saved it today at/.test(dlg.textContent);   // (when the other save was: just now)
    [...(dlg?.querySelectorAll(".dialog-buttons button") || [])].find((b) => b.textContent === "Replace It")?.click();
    const res = await saving;
    app.prefs.combineAtSave = true;
    r.replaced = !!res && !res.conflict && !app.dirty;
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, seen });
  });

  await check("A comment's reply box is empty after posting, with Reply or with ⌘↩", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Replies")), N.paragraph.create(null, schema.text("Leaves grow in spring."))]));
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("Leaves")) at = pos; return at === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at, at + 6)));
    app.run("newComment");
    await wait(80);
    const id = app.comments.active;
    const box = () => document.querySelector(`.comment-card[data-id="${id}"] textarea`);
    const thread = () => app.comments.data().comments[id].thread;
    // The first comment, then a reply by clicking Reply
    box().focus();
    box().value = "Which trees?";
    document.querySelector(`.comment-card[data-id="${id}"] .post`).click();
    await wait(60);
    const posted = thread().length === 1 && box() && box().value === "";
    box().focus();
    box().value = "The sunflowers.";
    document.querySelector(`.comment-card[data-id="${id}"] .post`).click();
    await wait(60);
    const replied = thread().length === 2 && thread()[1].text === "The sunflowers." && box() && box().value === "";
    // ⌘↩
    box().focus();
    box().value = "All of them.";
    box().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", metaKey: true, bubbles: true, cancelable: true }));
    await wait(60);
    const keyed = thread().length === 3 && box() && box().value === "";
    // (and still empty once the cards are drawn again, as the pages typeset)
    v.dispatch(v.state.tr.insertText("!", v.state.doc.content.size - 1));
    app.comments.render();
    await wait(60);
    const stays = box() && box().value === "";
    app.dirty = false;
    const got = { posted, replied, keyed, stays };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, now: box() && box().value, n: thread().length });
  });

  await check("Tab completes the word in a comment's reply box too: “chr” typed there shows “omoanagenesis” in grey right after it (over the box, not in it), Tab takes it and the cursor stays in the box; Escape puts it away; with Complete Words off nothing shows; typing there as fast with it on", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    document.body.classList.add("show-comments");
    const wasOn = app.prefs.completion;
    app.prefs.completion = true;
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Box completion")),
      N.paragraph.create(null, schema.text("Chromoanagenesis shapes these genomes; chromoanagenesis is rare."))]));
    app.completion.ensure();
    app.completion.docNow();
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("Chromo")) at = pos; return at === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at, at + 16)));
    app.run("newComment");
    await wait(80);
    const id = app.comments.active;
    const box = () => document.querySelector(`.comment-card[data-id="${id}"] textarea`);
    const until = async (test, n = 40) => { for (let i = 0; i < n && !test(); i++) await wait(50); return test(); };
    const ghostEl = () => { const g = box()?.__completion?.el; return g && g.style.display !== "none" ? g.querySelector(".completion-ghost") : null; };
    const ghost = () => ghostEl()?.textContent || "";
    // (typed as the web view types: its insertText, an input event after, a task between keys)
    const typeBox = async (text) => { for (const ch of text) { document.execCommand("insertText", false, ch); await keyTask(); } };
    box().focus();
    await typeBox("We saw chr");
    const shown = await until(() => ghost() === "omoanagenesis");
    const notText = box().value === "We saw chr";
    // (laid over the box's inside, the grey on the line of the cursor, inside the box)
    const ta = box(), g = ghostEl(), cover = ta.__completion.el;
    const tr = ta.getBoundingClientRect(), cr = cover ? cover.getBoundingClientRect() : null, gr = g ? g.getBoundingClientRect() : null;
    const placed = !!cr && Math.abs(cr.left - (tr.left + ta.clientLeft)) < 1 && Math.abs(cr.top - (tr.top + ta.clientTop)) < 1 && Math.abs(cr.width - ta.clientWidth) < 1
      && !!gr && gr.top >= tr.top && gr.bottom <= tr.bottom + 1 && gr.left > tr.left + 20 && gr.right <= tr.right;
    const tab = new KeyboardEvent("keydown", { key: "Tab", keyCode: 9, bubbles: true, cancelable: true });
    ta.dispatchEvent(tab);
    const taken = tab.defaultPrevented && box().value === "We saw chromoanagenesis" && document.activeElement === box() && box().selectionStart === box().value.length && !ghost();
    await typeBox(" and chr");
    await until(() => ghost() === "omoanagenesis");
    box().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
    const escaped = !ghost() && document.activeElement === box() && box().value.endsWith("and chr") && !!app.comments.threads[id];
    // Typing speed in the box: the same keys with it on and off, in turns; its own work under 2 ms a key
    const stats = app.completion.boxStats;
    const timeKeys = async (on) => { app.prefs.completion = on; const t = performance.now(); await typeBox(" chromoanagenesis shapes genomes"); return performance.now() - t; };
    let onMs = 0, offMs = 0;
    const before = { ...stats };
    for (let round = 0; round < 4; round++) { offMs += await timeKeys(false); onMs += await timeKeys(true); }
    const work = stats.ms - before.ms, jobs = stats.jobs - before.jobs;
    const fast = work / 128 < 2;
    call("log_error", `selftest: typing 128 keys in a comment box: completion on ${onMs.toFixed(0)} ms, off ${offMs.toFixed(0)} ms; its own work ${work.toFixed(1)} ms in ${jobs} lookups (${(work / 128).toFixed(2)} ms a key)`).catch(() => {});
    // Complete Words off: nothing
    app.prefs.completion = false;
    await typeBox(" chr");
    await wait(150);
    const offNone = !ghost();
    app.prefs.completion = wasOn;
    box().value = "";
    app.comments.remove(id);
    app.dirty = false;
    const got = { shown, notText, placed, taken, escaped, offNone, fast };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, ghost: ghost(), value: box()?.value, tr, cr, gr, onMs, offMs, work });
  });

  await check("Comment cards as in Google Docs: only the active card shows its reply box and Resolve, the others about half as tall; clicking another comment's words moves them there, its card level with its words; a reply typed and not posted survives switching cards; an inactive card's Reply (on hover) opens it", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const shown0 = document.body.classList.contains("show-comments");
    document.body.classList.add("show-comments");
    const still = document.createElement("style");   // (no slide: a hidden window doesn't run it)
    still.textContent = ".comment-card { transition: none !important; }";
    document.head.append(still);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Cards")),
      N.paragraph.create(null, schema.text("Leaves grow early in spring.")), N.paragraph.create(null, schema.text("A gap between them.")),
      N.paragraph.create(null, schema.text("Roots spread out in the summer."))]));
    const at = (w) => { let p = null; v.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(w)) p = pos + n.text.indexOf(w); return p === null; }); return p; };
    const ids = [];
    for (const w of ["Leaves", "Roots"]) {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(w), at(w) + w.length)));
      app.comments.add();
      ids.push(app.comments.active);
      app.comments.post(app.comments.active, `About ${w.toLowerCase()}: a note long enough to take two lines in its card.`);
    }
    const card = (id) => document.querySelector(`.comment-card[data-id="${id}"]`);
    const seen = (el) => !!el && el.offsetWidth > 0 && el.offsetHeight > 0;
    const shownBoxes = () => [...document.querySelectorAll(".comment-card textarea")].filter(seen).map((t) => t.closest(".comment-card").dataset.id);
    const shownResolves = () => [...document.querySelectorAll(".comment-card .resolve")].filter(seen).map((b) => b.closest(".comment-card").dataset.id);
    // (a click in the text: the focus goes there from a card's box first, as in the window)
    const clickIn = async (w) => { v.focus(); v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(w) + 2))); await wait(60); };
    const level = (id, w) => { const c = card(id); return !!c && Math.abs(parseFloat(c.style.top) + app.comments.el.getBoundingClientRect().top - v.coordsAtPos(at(w)).top) <= 3; };
    const r = {};
    await clickIn("Leaves");
    r.oneBox = JSON.stringify(shownBoxes()) === JSON.stringify([ids[0]]) && JSON.stringify(shownResolves()) === JSON.stringify([ids[0]]);
    const tall = card(ids[0]).offsetHeight, short = card(ids[1]).offsetHeight;
    r.halfAsTall = short < tall * 0.65;
    r.level0 = level(ids[0], "Leaves");
    // A reply typed in the first, not posted; the second comment's words clicked
    const box0 = card(ids[0]).querySelector("textarea");
    box0.focus();
    document.execCommand("insertText", false, "Half a thought");
    await clickIn("Roots");
    r.moved = JSON.stringify(shownBoxes()) === JSON.stringify([ids[1]]) && JSON.stringify(shownResolves()) === JSON.stringify([ids[1]]);
    r.level1 = level(ids[1], "Roots");
    r.draftKept = card(ids[0]).querySelector("textarea").value === "Half a thought" && card(ids[0]).classList.contains("has-draft")
      && /Reply not posted yet/.test(getComputedStyle(card(ids[0]), "::after").content || "");
    // (the cards drawn again, a reply posted on the second: the draft still there)
    app.comments.post(ids[1], "A reply to roots.");
    await wait(60);
    await clickIn("Leaves");
    r.draftBack = shownBoxes()[0] === ids[0] && card(ids[0]).querySelector("textarea").value === "Half a thought";
    // An inactive card's Reply: shown on hover only, makes it active with its box focused
    const hover = card(ids[1]).querySelector(".comment-hover-reply");
    r.hoverHidden = !!hover && !seen(hover);
    hover?.click();
    await wait(60);
    r.hoverOpens = app.comments.active === ids[1] && shownBoxes()[0] === ids[1] && document.activeElement === card(ids[1]).querySelector("textarea");
    card(ids[0]).querySelector("textarea").value = "";
    still.remove();
    document.body.classList.toggle("show-comments", shown0);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, boxes: shownBoxes(), resolves: shownResolves(), tall, short });
  });

  await check("Editing your own comments: Edit under your message, none under a co-author's; Save changes its words and shows “edited” (when, in its tooltip), the date kept; ⌘Z puts the old words back, Redo the new; an edit not saved survives switching cards (“Edit not saved yet”); saved and opened again, still edited", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const shown0 = document.body.classList.contains("show-comments");
    document.body.classList.add("show-comments");
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Edits")),
      N.paragraph.create(null, schema.text("Leaves grow early in spring.")), N.paragraph.create(null, schema.text("Roots spread out in the summer."))]));
    const at = (w) => { let p = null; v.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(w)) p = pos + n.text.indexOf(w); return p === null; }); return p; };
    const ids = [];
    for (const w of ["Leaves", "Roots"]) {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(w), at(w) + w.length)));
      app.comments.add();
      ids.push(app.comments.active);
      app.comments.post(app.comments.active, `Which ${w.toLowerCase()}?`);
    }
    // (a co-author's reply, as Combine or a Word file brings one)
    app.comments.change({ do: "say", id: ids[0], msg: { id: "m-nora", author: "Nora", date: new Date().toISOString(), text: "The young ones." } });
    app.comments.render();
    const card = (id) => document.querySelector(`.comment-card[data-id="${id}"]`);
    const seen = (el) => !!el && el.offsetWidth > 0 && el.offsetHeight > 0;
    const msgEl = (id, k) => card(id) && card(id).querySelectorAll(".comment-msg")[k];
    // (a click in the text: the focus goes there from a card's box first, as in the window)
    const clickIn = async (w) => { v.focus(); v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(w) + 2))); await wait(60); };
    const first = () => app.comments.threads[ids[0]].thread[0];
    const r = {};
    await clickIn("Leaves");
    r.ownEdit = seen(msgEl(ids[0], 0)?.querySelector(".comment-msg-edit"));
    r.notTheirs = !!msgEl(ids[0], 1) && !msgEl(ids[0], 1).querySelector(".comment-msg-edit");
    r.closedNone = !seen(card(ids[1]).querySelector(".comment-msg-edit"));
    // Edit, new words, Save
    const date0 = first().date;
    msgEl(ids[0], 0).querySelector(".comment-msg-edit").click();
    await wait(60);
    const box = card(ids[0]).querySelector(".comment-edit-box");
    r.box = seen(box) && document.activeElement === box && box.value === "Which leaves?" && !seen(msgEl(ids[0], 0).querySelector(".comment-text"));
    box.select();
    document.execCommand("insertText", false, "Which leaves, the young or the old?");
    card(ids[0]).querySelector(".edit-save").click();
    await wait(60);
    const mark = msgEl(ids[0], 0)?.querySelector(".comment-edited");
    r.saved = first().text === "Which leaves, the young or the old?" && !!first().edited && first().date === date0 && !card(ids[0]).querySelector(".comment-edit-box")
      && msgEl(ids[0], 0).querySelector(".comment-text").textContent === "Which leaves, the young or the old?";
    r.mark = seen(mark) && /^Edited \d+ \w{3}/.test(mark.title) && app.dirty;
    // ⌘Z straight after: the old words; Redo: the new
    v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "z", metaKey: IS_MAC, ctrlKey: !IS_MAC })));
    await wait(40);
    r.undo = first().text === "Which leaves?" && !first().edited && !msgEl(ids[0], 0).querySelector(".comment-edited");
    app.run("redo");
    await wait(40);
    r.redo = first().text === "Which leaves, the young or the old?" && !!first().edited;
    // An edit not saved, on the second comment: kept when the first is made active
    await clickIn("Roots");
    msgEl(ids[1], 0).querySelector(".comment-msg-edit").click();
    await wait(60);
    const box1 = card(ids[1]).querySelector(".comment-edit-box");
    box1.focus();
    document.execCommand("insertText", false, " Deep ones");
    await clickIn("Leaves");
    r.draft = card(ids[1]).classList.contains("has-edit-draft") && !seen(card(ids[1]).querySelector(".comment-edit-box"))
      && /Edit not saved yet/.test(getComputedStyle(card(ids[1]), "::after").content || "") && app.comments.threads[ids[1]].thread[0].text === "Which roots?";
    await clickIn("Roots");
    r.draftBack = seen(card(ids[1]).querySelector(".comment-edit-box")) && card(ids[1]).querySelector(".comment-edit-box").value === "Which roots? Deep ones";
    card(ids[1]).querySelector(".edit-cancel").click();
    await wait(40);
    r.cancelled = app.comments.threads[ids[1]].thread[0].text === "Which roots?" && !card(ids[1]).querySelector(".comment-edit-box");
    // Saved and opened again
    app.path = `${await call("selftest_dir")}/comment-edit.pwf`;
    app.fileStamp = null;
    await app.save(false);
    await app.openPath(app.path);
    app.comments.render();
    await wait(80);
    const t0 = Object.values(app.comments.threads).find((t) => t.thread[0] && /^Which leaves/.test(t.thread[0].text));
    r.reopened = !!t0 && t0.thread[0].text === "Which leaves, the young or the old?" && !!t0.thread[0].edited && !!t0.thread[0].id && t0.thread[0].date === date0;
    await clickIn("Leaves");
    const c0 = document.querySelector(".comment-card.active");
    r.reopenedCard = !!c0 && seen(c0.querySelector(".comment-edited")) && seen(c0.querySelector(".comment-msg .comment-msg-edit"));
    document.body.classList.toggle("show-comments", shown0);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("Spelling in a comment's reply box is prose's own, as in the text: “teh” underlined, “chromothripsis” and “Betula” not (the web view's own checker off); typing there as fast with it on", async () => {
    // (the scientific dictionary that knows "chromothripsis", as the dictionary's own check makes it:
    // without it this check passed only when that one had run first, 27 Nov 2026)
    if (IS_MAC) app.grammar.sciChanged(await call("selftest_scidict"));
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    document.body.classList.add("show-comments");
    const wasOn = app.prefs.spelling;
    app.prefs.spelling = true;
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Box spelling")), N.paragraph.create(null, schema.text("Leaves grow in spring."))]));
    const leaves = v.state.doc.child(0).nodeSize + 1;   // ("Leaves", the paragraph's first word)
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, leaves, leaves + 6)));
    app.run("newComment");
    await wait(80);
    const id = app.comments.active;
    const ta = document.querySelector(`.comment-card[data-id="${id}"] textarea`);
    const until = async (test, n = 80) => { for (let i = 0; i < n && !test(); i++) await wait(50); return test(); };
    const typeBox = async (text) => { for (const ch of text) { document.execCommand("insertText", false, ch); await keyTask(); } };
    const under = () => { const el = ta.__spelling?.el; return el && el.style.display !== "none" ? [...el.querySelectorAll(".gr-spelling")] : []; };
    const r = {};
    r.webkitOff = ta.spellcheck === false;
    ta.focus();
    await typeBox("We saw teh chromothripsis in Betula.");
    await until(() => under().length > 0);
    await wait(300);
    const words = under().map((s) => s.textContent);
    // (off the Mac, Harper's spelling, with no Mac dictionary that knows "chromothripsis": that may be
    // underlined too there; "teh" must be, and the genus never)
    r.teh = JSON.stringify(words) === JSON.stringify(["teh"])
      || (!IS_MAC && words[0] === "teh" && words.every((w) => ["teh", "chromothripsis"].includes(w)));
    const s0 = under()[0]?.getBoundingClientRect(), tr = ta.getBoundingClientRect();
    r.inBox = !!s0 && s0.left > tr.left + 20 && s0.right < tr.right && s0.top >= tr.top && s0.bottom <= tr.bottom
      && getComputedStyle(under()[0]).textDecorationStyle === "wavy";
    // Typing speed: the same keys with spelling on and off, in turns; its own work under 0.5 ms a key
    const b = ta.__spelling;
    b.stats = { keys: 0, ms: 0 };
    let onMs = 0, offMs = 0;
    const timeKeys = async (on) => { app.prefs.spelling = on; const t = performance.now(); await typeBox(" chromothripsis shapes genomes"); return performance.now() - t; };
    for (let round = 0; round < 4; round++) { offMs += await timeKeys(false); onMs += await timeKeys(true); }
    const perKey = b.stats.ms / Math.max(1, b.stats.keys);
    r.fast = perKey < 0.5;
    call("log_error", `selftest: typing 240 keys in a comment box: spelling on ${onMs.toFixed(0)} ms, off ${offMs.toFixed(0)} ms; its own work ${b.stats.ms.toFixed(1)} ms in ${b.stats.keys} keys (${perKey.toFixed(3)} ms a key)`).catch(() => {});
    b.stats = null;
    app.prefs.spelling = wasOn;
    ta.value = "";
    app.comments.remove(id);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, words, s0, tr, onMs, offMs, perKey });
  });

  // Comments keep their place when their words change (anchors.js)
  const commentedDoc = async (title) => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    document.body.classList.add("show-comments");
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text(title)),
      N.paragraph.create(null, schema.text("The trees grew very tall in May. Their leaves fell early.")), N.paragraph.create(null, schema.text("A second paragraph to attach to."))]));
    const at = (w) => { let p = null; v.state.doc.descendants((n, pos) => { if (p === null && n.isText && n.text.includes(w) && !n.marks.some((m) => m.type.name === "deletion")) p = pos + n.text.indexOf(w); return p === null; }); return p; };
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("very tall"), at("very tall") + 9)));
    app.comments.add();
    const id = app.comments.active;
    app.comments.post(id, "How tall?");
    const typeOver = (text) => {
      for (const ch of text) {
        const { from, to } = v.state.selection;
        if (!v.someProp("handleTextInput", (f) => f(v, from, to, ch))) v.dispatch(v.state.tr.insertText(ch, from, to));
      }
    };
    const card = () => document.querySelector(`.comment-card[data-id="${id}"]`);
    return { id, at, typeOver, card };
  };

  await check("A comment's words typed over: it moves onto the new words, its card saying “was: very tall”; Backspace straight after puts it back (detached, the words being gone), ⌘Z then moves it again", async () => {
    const { id, at, typeOver, card } = await commentedDoc("Typed over");
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("very tall"), at("very tall") + 9)));
    typeOver("s");
    app.comments.render();
    await wait(60);
    const r = {};
    r.moved = app.comments.anchors(v.state.doc).has(id) && v.state.doc.textBetween(app.comments.anchors(v.state.doc).get(id).from, app.comments.anchors(v.state.doc).get(id).to) === "s";
    r.note = !!card() && /was: very tall/.test(card().querySelector(".comment-was")?.textContent || "");
    v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace" })));
    app.comments.render();
    await wait(60);
    r.typingKept = v.state.doc.child(1).textContent === "The trees grew s in May. Their leaves fell early.";
    r.back = !app.comments.anchors(v.state.doc).has(id) && !!card() && card().classList.contains("detached") && /Text deleted: “very tall”/.test(card().textContent);
    undo(v.state, v.dispatch);
    app.comments.render();
    await wait(60);
    r.undo = app.comments.anchors(v.state.doc).has(id) && !card()?.classList.contains("detached");
    // (typing on: what's typed joins it)
    const t = await commentedDoc("Typed on");
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, t.at("very tall"), t.at("very tall") + 9)));
    t.typeOver("short");
    const a = app.comments.anchors(v.state.doc).get(t.id);
    r.typedOn = !!a && v.state.doc.textBetween(a.from, a.to) === "short";
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("A comment's sentence deleted: a detached card appears where it was (Text deleted: …, Attach to Selection, Delete); Check for Submission lists it with Go To; Attach to Selection puts it on the words selected; saved and opened again, a detached one is still there", async () => {
    const { id, at, card } = await commentedDoc("Detached");
    const s0 = at("The trees"), s1 = at("Their leaves");
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, s0, s1)));
    v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace" })));
    app.comments.render();
    await wait(60);
    const r = {};
    r.detached = !!card() && card().classList.contains("detached") && /Text deleted: “very tall”/.test(card().textContent)
      && !!card().querySelector(".attach") && !!card().querySelector(".delete") && /How tall\?/.test(card().textContent);
    const issue = app.checkIssues().find((x) => /lost its words/.test(x.text));
    r.check = !!issue && issue.pos === s0;
    // Saved and opened again
    app.path = `${await call("selftest_dir")}/detached-comment.pwf`;
    app.fileStamp = null;
    await app.save(false);
    r.saved = !app.dirty;
    await app.openPath(app.path);
    app.comments.render();
    await wait(80);
    r.reopened = !!card() && card().classList.contains("detached") && /Text deleted: “very tall”/.test(card().textContent);
    // Attach to Selection: the second paragraph's first words
    const b = at("A second");
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, b, b + 8)));
    card().querySelector(".attach").click();
    await wait(60);
    const a = app.comments.anchors(v.state.doc).get(id);
    r.attached = !!a && v.state.doc.textBetween(a.from, a.to) === "A second" && !!card() && !card().classList.contains("detached")
      && app.comments.threads[id].thread[0].text === "How tall?";
    r.checkClear = !app.checkIssues().some((x) => /lost its words/.test(x.text));
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("Review ▸ Delete Outdated: greyed with why when there's nothing to delete; asks first with how many of each; the comments whose text was deleted and the resolved ones go with their replies, one ⌘Z puts them back. A text-deleted comment's card opens by a click on its message, its buttons showing", async () => {
    const { id, at, card } = await commentedDoc("Outdated");
    app.comments.post(id, "In metres");
    const button = () => [...document.querySelectorAll(".ribbon-body .ribbon-btn")].find((b) => b.dataset.tipName === "Delete Outdated");
    app.ribbon.select("review");
    await wait(60);
    const r = {};
    r.grey = !!button()?.disabled && /^Nothing to delete/.test(button().dataset.tipDesc) && /^Nothing to delete/.test(button().title);
    // One comment resolved, one with its text deleted, one neither
    const add = (w, say) => { v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(w), at(w) + w.length))); app.comments.add(); const x = app.comments.active; app.comments.post(x, say); return x; };
    const done = add("early", "Which week?"), kept = add("paragraph", "Which one?");
    app.comments.resolve(done);
    v.dispatch(v.state.tr.delete(at("very tall"), at("very tall") + 9));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("paragraph") + 2)));
    await wait(80);
    r.ready = !!button() && !button().disabled && /^Delete every comment/.test(button().dataset.tipDesc);
    const shown = (el) => !!el && el.getClientRects().length > 0;
    r.closed = !shown(card()?.querySelector(".delete"));
    card().querySelector(".comment-text").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await wait(80);
    r.opened = card().classList.contains("active") && shown(card().querySelector(".delete")) && shown(card().querySelector(".attach")) && v.hasFocus();
    // Cancel keeps them; Delete deletes them
    for (const [say, left] of [["Cancel", 3], ["Delete", 1]]) {
      button().click();
      const dlg = await settleDialog();
      r[`asked${say}`] = /Delete 2 comments\? 1 whose text was deleted, 1 resolved\./.test(dlg?.textContent || "");
      clickIn(dlg, say);
      await wait(80);
      r[`left${say}`] = Object.keys(app.comments.threads).length === left;
    }
    r.gone = !card() && !app.comments.anchors(v.state.doc).has(done) && !!app.comments.threads[kept] && !!button()?.disabled;
    app.run("undo");
    await wait(80);
    r.back = !!card() && card().classList.contains("detached") && /In metres/.test(card().textContent) && app.comments.threads[done]?.resolved === true && app.comments.anchors(v.state.doc).has(done) && !button()?.disabled;
    app.run("redo");
    await wait(80);
    r.again = Object.keys(app.comments.threads).length === 1;
    app.ribbon.select("home");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("One comment's Delete (its card's, Review ▸ Delete) and a reply's: ⌘Z in the text, after typing too, brings it back with its replies, its words or its place, and resolved if it was; Redo deletes it again; Track Changes doesn't record it", async () => {
    const { id, at, card } = await commentedDoc("Delete one");
    const c = app.comments, r = {};
    const add = (w, say) => { v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(w), at(w) + w.length))); c.add(); const x = c.active; c.post(x, say); return x; };
    const cardOf = (x) => document.querySelector(`.comment-card[data-id="${x}"]`);
    // (the key itself, where the keyboard is: the text has it after Delete is clicked)
    const press = (key) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, code: "KeyZ", ...(IS_MAC ? { metaKey: true } : { ctrlKey: true }), bubbles: true, cancelable: true }));
    const saved = () => JSON.stringify(c.data());
    c.post(id, "In metres");
    const todo = add("early", "Which week?"), done = add("paragraph", "Which one?");
    c.setTodo(todo, true);
    c.resolve(done);
    v.dispatch(v.state.tr.delete(at("very tall"), at("very tall") + 9));   // (the first: its text deleted)
    app.run("trackToggle");
    try {
      const text = v.state.doc.textContent;
      for (const [x, how] of [[id, "detached"], [todo, "todo"], [done, "resolved"]]) {
        const before = saved();
        if (how === "resolved") {   // (hidden: Review ▸ Delete, the cursor in its words)
          v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("paragraph") + 2)));
          app.run("commentDelete");
        } else {
          c.goTo(x);
          c.render();
          cardOf(x).querySelector(".comment-actions .delete").click();
        }
        r[`${how}Gone`] = await untilTrue(() => !c.threads[x] && !cardOf(x) && !c.places().has(x)) && v.state.doc.textContent === text && !document.querySelector(".ProseMirror ins, .ProseMirror del");
        r[`${how}Keys`] = await untilTrue(() => v.hasFocus());
        v.dispatch(v.state.tr.insertText("Now ", at("A second")));
        press("z");
        r[`${how}Typing`] = await untilTrue(() => v.state.doc.textContent === text) && !c.threads[x];
        press("z");
        r[`${how}Back`] = await untilTrue(() => saved() === before && (how === "resolved" ? c.threads[x].resolved : !!cardOf(x)));
        app.run("redo");
        r[`${how}Again`] = await untilTrue(() => !c.threads[x]);
        app.run("undo");
        r[`${how}Back2`] = await untilTrue(() => saved() === before);
      }
      r.detachedCard = /Text deleted: “very tall”/.test(card()?.textContent || "") && /In metres/.test(card()?.textContent || "");
      // One reply
      c.post(todo, "Mine");
      c.goTo(todo);
      c.render();
      const before = saved();
      cardOf(todo).querySelector(".comment-msg-delete").click();
      r.replyGone = await untilTrue(() => c.threads[todo].thread.length === 1 && !/Mine/.test(cardOf(todo)?.textContent || ""));
      v.dispatch(v.state.tr.insertText("Now ", at("A second")));
      press("z");
      press("z");
      r.replyBack = await untilTrue(() => saved() === before && /Mine/.test(cardOf(todo)?.textContent || ""));
    } finally {
      if (isSuggestChangesEnabled(v.state)) app.run("trackToggle");
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("Every comment action is taken back with ⌘Z in its turn among the typing: a new comment with its words, a reply (from its emptied box), an edit, To-do, Resolve and Reopen; Redo makes them again", async () => {
    const { id, at, card } = await commentedDoc("Undo comments");
    const c = app.comments, r = {};
    const press = (key, more = {}) => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key, code: "KeyZ", ...(IS_MAC ? { metaKey: true } : { ctrlKey: true }), ...more, bubbles: true, cancelable: true }));
    const now = () => JSON.stringify([c.data(), v.state.doc.textContent]);
    const type = (x) => v.dispatch(v.state.tr.insertText(x, at("A second")));
    const open = async () => { c.goTo(id); c.render(); return untilTrue(() => !!card()?.classList.contains("active")); };
    try {
      const looks = [now()];
      const did = async (name, act) => { await act(); r[name] = await untilTrue(() => now() !== looks.at(-1)); looks.push(now()); };
      await did("typed", () => type("Now "));
      await did("made", () => {
        v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("paragraph"), at("paragraph") + 9)));
        c.add();
        c.post(c.active, "Which one?");
      });
      await open();
      await did("todo", () => card().querySelector(".comment-todo-box input").click());
      await did("typedAgain", () => type("And "));
      await open();
      await did("resolved", () => card().querySelector(".resolve").click());
      r.keys = await untilTrue(() => v.hasFocus());
      await did("reopened", () => c.resolve(id, false));
      await open();
      await did("edited", async () => {
        const m = c.threads[id].thread[0];
        c.startEdit(id, m.id);
        c.saveEdit(id, "How tall, on average?");
      });
      await open();
      await did("replied", () => {
        const box = card().querySelector(".comment-reply");
        box.focus();
        document.execCommand("insertText", false, "In metres");
        box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ...(IS_MAC ? { metaKey: true } : { ctrlKey: true }), bubbles: true, cancelable: true }));
      });
      // (straight after posting, wherever the keyboard is; then in the text)
      press("z");
      r.replyBack = await untilTrue(() => now() === looks.at(-2));
      for (let k = looks.length - 3; k >= 0; k--) { v.focus(); press("z"); r[`back${k}`] = await untilTrue(() => now() === looks[k]); }
      for (let k = 1; k < looks.length; k++) { app.run("redo"); r[`again${k}`] = await untilTrue(() => now() === looks[k]); }
    } finally {
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("Review ▸ Delete Outdated with to-dos marked done: “Keep to-dos marked done” ticked to start with, the question's counts following it, one whose text was deleted kept too; the choice is remembered; with nothing else to delete, Delete is grey until it's unticked; no box when there are none", async () => {
    const { id, at } = await commentedDoc("Keep to-dos");
    const c = app.comments, r = {}, was = app.prefs.keepDoneTodos;
    const add = (w, say) => { v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at(w), at(w) + w.length))); c.add(); const x = c.active; c.post(x, say); return x; };
    const ask = async () => { app.run("commentsOutdated"); const dlg = await settleDialog(); return { dlg, box: dlg?.querySelector(".outdated-keep"), yes: dlg?.querySelector(".dialog-buttons .primary"), says: (t) => (dlg?.textContent || "").includes(t) }; };
    const left = (...ids) => untilTrue(() => JSON.stringify(Object.keys(c.threads).sort()) === JSON.stringify([...ids].sort()));
    const remembered = async (on) => untilTrue(async () => app.prefs.keepDoneTodos === on && (await call("prefs_get")).keepDoneTodos === on);
    const closed = () => untilTrue(() => !document.querySelector("dialog[open]"));
    try {
      app.prefs = await call("prefs_set", { keepDoneTodos: null });   // (as never chosen)
      c.resolve(id);
      let q = await ask();
      r.noBox = q.says("Delete 1 comment? 1 resolved.") && !q.box;
      clickIn(q.dlg, "Cancel");
      await closed();
      const todo = add("early", "Which week?"), lost = add("paragraph", "Which one?");
      for (const x of [todo, lost]) { c.setTodo(x, true); c.resolve(x); }
      v.dispatch(v.state.tr.delete(at("paragraph"), at("paragraph") + 9));
      q = await ask();
      r.ticked = !!q.box?.checked && q.says("Delete 1 comment? 1 resolved. 2 to-dos marked done are kept.");
      q.box?.click();
      r.unticked = q.says("Delete 3 comments? 1 whose text was deleted, 2 resolved.") && !q.says("are kept");
      q.box?.click();
      r.tickedAgain = q.says("2 to-dos marked done are kept.");
      clickIn(q.dlg, "Delete");
      r.kept = await left(todo, lost);
      await closed();
      q = await ask();
      r.nothing = q.says("Nothing to delete. 2 to-dos marked done are kept.") && !!q.yes?.disabled;
      q.box?.click();
      r.can = !q.yes?.disabled && q.says("Delete 2 comments? 1 whose text was deleted, 1 resolved.");
      clickIn(q.dlg, "Delete");
      r.allGone = await left();
      r.saved = await remembered(false);
      app.run("undo");
      r.back = await left(todo, lost);
      await closed();
      q = await ask();
      r.stays = !!q.box && !q.box.checked && q.says("Delete 2 comments?");
      clickIn(q.dlg, "Cancel");
      await closed();
    } finally {
      app.prefs = await call("prefs_set", { keepDoneTodos: was ?? null });
      app.dirty = false;
    }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("Track Changes on, a comment's words typed over: the old words a tracked deletion, the comment on the new ones (“was: …”); Reject puts it back on the old words, the note gone; Accept keeps it on the new words", async () => {
    const r = {};
    for (const how of ["reject", "accept"]) {
      const { id, at, typeOver, card } = await commentedDoc(`Track ${how}`);
      app.run("trackToggle");
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at("very tall"), at("very tall") + 9)));
      typeOver("short");
      app.comments.render();
      await wait(60);
      const a = app.comments.anchors(v.state.doc).get(id);
      r[`${how}Moved`] = !!a && v.state.doc.textBetween(a.from, a.to) === "short" && /was: very tall/.test(card()?.textContent || "");
      r[`${how}Struck`] = (document.querySelector(`.ProseMirror del span.comment[data-comment-id="${id}"]`)?.textContent || "") === "very tall";
      app.run(how === "reject" ? "rejectAll" : "acceptAll");
      app.comments.render();
      await wait(60);
      const b = app.comments.anchors(v.state.doc).get(id);
      const words = b ? v.state.doc.textBetween(b.from, b.to) : null;
      r[how] = how === "reject" ? words === "very tall" && !card()?.querySelector(".comment-was") : words === "short" && /was: very tall/.test(card()?.textContent || "");
      if (isSuggestChangesEnabled(v.state)) app.run("trackToggle");
    }
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("Copying out of a comment: words selected in its card are what ⌘C copies, though the editor has the commented words selected; right-click a card ▸ Copy, Copy Comment", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const shown = document.body.classList.contains("show-comments");
    document.body.classList.add("show-comments");
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Copying")), N.paragraph.create(null, schema.text("Roots grew in shade."))]));
    let at = null;
    v.state.doc.descendants((n, pos) => { if (at === null && n.isText && n.text.startsWith("Roots")) at = pos; return at === null; });
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at, at + 5)));
    app.run("newComment");
    await wait(80);
    const id = app.comments.active;
    app.comments.post(id, "Check the second figure's scale bar.");
    await wait(80);
    // (the editor has the commented words selected and the keyboard, as a click on the card leaves it)
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at, at + 5)));
    v.focus();
    await wait(30);
    const textEl = document.querySelector(`.comment-card[data-id="${id}"] .comment-text`);
    const node = textEl && textEl.firstChild;
    const from = node ? node.textContent.indexOf("second figure") : -1;
    const pick = () => {
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, from + "second figure".length);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    };
    if (node && from >= 0) pick();
    // ⌘C, as the web view sends it: the card's words, not the editor's
    const copy = (target) => {
      const dt = new DataTransfer();
      const ev = new ClipboardEvent("copy", { clipboardData: dt, bubbles: true, cancelable: true });
      target.dispatchEvent(ev);
      return { text: dt.getData("text/plain"), taken: ev.defaultPrevented };
    };
    const fromCard = copy(document.activeElement || document.body);
    const copied = fromCard.text === "second figure" && fromCard.taken;
    // Right-click on the card: Copy (for the selection) and Copy Comment
    if (node && from >= 0) pick();
    textEl?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 120 }));
    await wait(30);
    const items = [...document.querySelectorAll(".context-menu .cm-item")].map((b) => ({ label: b.textContent, on: !b.disabled }));
    const item = (name) => items.find((i) => i.label.replace(/⌘C$|Ctrl\+C$/, "") === name);
    const menu = !!item("Copy")?.on && !!item("Copy Comment")?.on;
    app.contextMenu.close();
    // The editor's own copy is left alone: its words, when nothing in a card is selected
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at, at + 5)));
    v.focus();
    await wait(30);
    const fromEditor = copy(v.dom);
    const editor = fromEditor.text === "Roots";
    document.body.classList.toggle("show-comments", shown);
    app.dirty = false;
    const got = { copied, menu, editor };
    return Object.values(got).every(Boolean) || JSON.stringify({ ...got, fromCard, fromEditor, items });
  });

  await check("Cover letter: made beside the saved manuscript, letterhead from your details, the journal's points to write, its fields following the manuscript to another journal; reviewers; its PDF typeset in LaTeX", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const before = app.prefs.letterhead || null;
    try { app.prefs = await call("prefs_set", { letterhead: { name: "Test Writer", position: "PhD Candidate", institution: "Example University", address: "1 Example Road\nAshby, CA 90000", email: "writer@example.edu" } }); } catch { /* in memory */ }
    const r = {};
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Leaf area in sunflower")), N.paragraph.create(null, schema.text("Trees lose apical dominance."))]));
    app.path = `${dir}/letter-ms.prose`;
    await app.save(false);
    const msPath = app.path;
    app.letterPathForTest = `${dir}/letter-ms - Cover Letter.prose`;
    await app.coverLetter();   // (one window here: the letter opens in it)
    app.letterPathForTest = null;
    const letterPath = app.path;
    r.letter = !!app.journal().letter && app.settings.role === "letter" && /for publication as an article in Nature\./.test(v.state.doc.textContent)
      && /\[Why the work matters/.test(v.state.doc.textContent);
    r.check = app.checkIssues().some((i) => /highlighted paragraph/.test(i.text));
    // The manuscript moves to PLOS Genetics (saved): the letter follows
    await app.openPath(msPath);
    r.linked = !!app.settings.letter && /Cover Letter/.test(app.settings.letter.file);
    app.setJournal("plos_genetics");
    app.markDirty();
    await app.save(false);
    await app.openPath(letterPath);
    await app.syncLetterFields(true);
    r.followed = /for publication as a research article in PLOS Genetics\./.test(v.state.doc.textContent) && app.settings.forJournal === "plos_genetics";
    // Reviewers: PLOS takes them in its form; asked, in the letter too
    const asking = app.letterReviewers();
    const dlg = await settleDialog(asking);
    if (dlg) {
      const row = dlg.querySelector(".rv-list.sug .rv-edit");
      row.querySelector('[data-f="name"]').value = "Ann Smith";
      row.querySelector('[data-f="institution"]').value = "UC Riverside";
      dlg.querySelector(".rv-force").checked = true;
      dlg.querySelector(".dialog-buttons button.primary").click();
    }
    await asking;
    r.reviewers = /Suggested reviewers/.test(v.state.doc.textContent) && /Ann Smith, UC Riverside/.test(v.state.doc.textContent);
    // Its PDF: the letter's own LaTeX, by Tectonic
    const out = `${dir}/letter.pdf`;
    const p = app.exportAs("pdf", out);
    for (let i = 0; i < 900; i++) { const pnl = document.querySelector("dialog.export-panel"); if (pnl && (pnl.classList.contains("done") || pnl.classList.contains("failed"))) { r.pdf = pnl.classList.contains("done"); pnl.querySelector(".export-ok")?.click(); break; } await wait(50); }
    await p;
    r.pdf = r.pdf && (await call("file_stamp", out)) != null;
    try { app.prefs = await call("prefs_set", { letterhead: before }); } catch { /* in memory */ }
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("An annotated PDF brought in: a highlight's note and a sticky note as comments, a strike-through as the annotator's deletion, a drawing as a picture in a comment; Undo takes it all back", async () => {
    app.prefs.last_journal = "nature";
    app.dirty = false;
    await app.newDocument(true);
    const t = (x) => schema.text(x);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area")),
      N.paragraph.create(null, t("Irrigated trees lose apical dominance in the nursery.")), N.paragraph.create(null, t("Affected trees grow very tall shoots in their first year.")),
      N.paragraph.create(null, t("Roots spread wide in sandy soil, as in healthy trees."))]));
    const before = v.state.doc;
    const pdf = `${dir}/notes.pdf`;
    const p = app.exportAs("pdf", pdf);
    for (let i = 0; i < 900; i++) { const pnl = document.querySelector("dialog.export-panel"); if (pnl && (pnl.classList.contains("done") || pnl.classList.contains("failed"))) { pnl.querySelector(".export-ok")?.click(); break; } await wait(50); }
    await p;
    const annotated = await call("selftest_annotate_pdf", pdf, `${dir}/notes-annotated.pdf`);
    const importing = app.importAnnotatedPdf(annotated);
    let dlg = null;
    for (let i = 0; i < 600 && !dlg; i++) { await wait(100); dlg = [...document.querySelectorAll("dialog[open]")].find((d) => /Annotated PDF/.test(d.textContent)); }
    const r = { report: !!dlg && /2 comments, 1 deletion/.test(dlg.textContent) && /1 drawing/.test(dlg.textContent) };
    dlg?.querySelector(".dialog-buttons button.primary")?.click();
    await importing;
    const threads = Object.values(app.comments.threads);
    r.comment = threads.some((th) => th.thread[0].text === "Say which hormone." && th.thread[0].author === "Nora");
    r.sticky = threads.some((th) => th.thread[0].text === "Which trees?" && th.thread[0].author === "Ann");
    r.drawing = threads.some((th) => !!th.thread[0].image);
    let deleted = null;
    v.state.doc.descendants((n) => { if (n.isText && n.marks.some((m) => m.type.name === "deletion" && m.attrs.author === "Nora")) deleted = n.text; return true; });
    r.deletion = deleted !== null && deleted.trim() === "very";
    await wait(80);
    r.picture = !!document.querySelector(".comment-card .comment-image");
    for (let i = 0; i < 3 && !v.state.doc.eq(before); i++) undo(v.state, v.dispatch);
    r.undone = v.state.doc.eq(before);
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, deleted });
  });

  await check("Windows and Linux: the menus in a bar in the window (File ▸ Save…, ticks as they are, the Window menu listing the windows), shortcuts written Ctrl+B there", async () => {
    const r = {};
    const { keyLabel } = await import("./keys.js");
    r.labels = keyLabel("⇧⌘N", false) === "Ctrl+Shift+N" && keyLabel("⌥⌘F", false) === "Ctrl+Alt+F" && keyLabel("⌃=", false) === "Alt+=" && keyLabel("⌘B", true) === "⌘B";
    const had = !!document.getElementById("menubar");
    app.drawMenuBar();
    const bar = document.getElementById("menubar");
    const tops = [...bar.querySelectorAll(".menubar-top")].map((b) => b.textContent);
    // (at the window's top, then the ribbon, the page, the status bar at the foot, none over another)
    const boxes = [bar, app.el.ribbon, document.getElementById("main"), app.el.status].map((e) => e.getBoundingClientRect());
    r.places = boxes[0].top < 1 && boxes.every((b, i) => !i || b.top >= boxes[i - 1].bottom - 1) && Math.abs(boxes[3].bottom - document.getElementById("app").getBoundingClientRect().bottom) < 1;
    r.tops = tops.includes("File") && tops.includes("Edit") && tops.includes("Review") && tops.includes("View");
    bar.querySelector(".menubar-top").click();
    await wait(50);
    const labels = [...document.querySelectorAll(".context-menu .cm-item")].map((b) => b.textContent);
    r.file = labels.some((l) => l.startsWith("Save")) && labels.some((l) => /Export/.test(l)) && labels.some((l) => /^History…/.test(l)) && !labels.some((l) => /Browse Versions/.test(l));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await wait(30);
    // (View's ticks: the layout as it is)
    const view = [...bar.querySelectorAll(".menubar-top")].find((b) => b.textContent === "View");
    view.click();
    await wait(50);
    const printLayout = [...document.querySelectorAll(".context-menu .cm-item")].find((b) => /Print Layout/.test(b.textContent));
    r.ticks = !!printLayout && (printLayout.querySelector(".cm-tick").textContent === "✓") === (app.prefs.view.layout === "print");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    await wait(30);
    // (the Window menu: Minimize and the open windows, this one ticked)
    [...bar.querySelectorAll(".menubar-top")].find((b) => b.textContent === "Window").click();
    await wait(150);
    const winItems = [...document.querySelectorAll(".context-menu .cm-item")];
    r.windowMenu = winItems.some((b) => b.textContent.startsWith("Minimize")) && winItems.some((b) => b.querySelector(".cm-tick")?.textContent === "✓");
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    if (!had) { bar.remove(); document.body.classList.remove("has-menubar"); }
    return Object.values(r).every(Boolean) || JSON.stringify(r);
  });

  await check("A dissertation's chapter from a paper: the paper's title its chapter, its figure numbered by chapter, its references brought in; read-only; saving the paper makes it again; Unlink", async () => {
    app.dirty = false;
    app.prefs.last_journal = "nature";
    await app.newDocument(true);
    const t = (x) => schema.text(x);
    const info = await call("selftest_figure", app.docId);
    app.references = [{ id: "smith2020", type: "article-journal", title: "Leaves of sunflower trees", author: [{ family: "Smith", given: "A" }], issued: { "date-parts": [[2020]] }, "container-title": "J" }];
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Leaf area in sunflower")),
      N.abstract.create(null, N.paragraph.create(null, t("Trees lose apical dominance."))), N.heading.create({ level: 1 }, t("Results")),
      N.paragraph.create(null, [t("Shoots grow tall "), N.citation.create({ keys: ["smith2020"] }), t(" (see "), N.xref.create({ target: "fig-chap01" }), t(").")]),
      N.figure.create({ id: "fig-chap01", asset: info.asset, width: info.width, height: info.height }, N.figcaption.create(null, t("Affected trees.")))]));
    app.path = `${dir}/chapter-paper.prose`;
    await app.save(false);
    const paperPath = app.path;
    // The dissertation: the paper after the chapter the cursor is in
    app.dirty = false;
    app.prefs.last_journal = "ucdavis_dissertation";
    await app.newDocument(true);
    let at = null;
    v.state.doc.forEach((n, pos) => { if (at === null && n.type === N.heading && n.textContent === "Title of the First Study") at = pos; });
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(at + 1))));
    await app.insertPaperChapter(paperPath, { parts: { note: true, abstract: true, appendix: true, statements: true }, note: "Published as: Dawes M. Leaf area in sunflower. Nature." });
    const r = {};
    let ch = paperChapters(v.state.doc)[0];
    const heads = [];
    v.state.doc.forEach((n) => { if (n.type === N.heading && n.attrs.level === 1) heads.push(n.textContent); else if (n.type === N.paper_chapter) heads.push(`[${n.firstChild.textContent}]`); });
    r.placed = heads.join("|") === "Dedication|Acknowledgments|Introduction|Title of the First Study|[Leaf area in sunflower]|Conclusions";
    await wait(250);
    const figId = `fig-chap01-${ch.node.attrs.key}`;
    r.numbered = labels.nums && labels.nums.fig.get(figId) === "3.1";
    r.refs = app.references.some((x) => x.id === "smith2020");
    r.band = !!document.querySelector(".paper-chapter .chapter-band") && /chapter-paper\.prose/.test(document.querySelector(".paper-chapter .chapter-note").textContent);
    // Read-only
    const before = v.state.doc;
    v.dispatch(v.state.tr.insertText("x", ch.pos + 3));
    r.readOnly = v.state.doc.eq(before);
    // The paper saved again: the chapter follows
    app.path = `${dir}/chapter-thesis.prose`;
    await app.save(false);
    await app.openPath(paperPath);
    let w = null;
    v.state.doc.descendants((n, pos) => { if (w === null && n.isText && n.text.startsWith("Shoots grow tall")) w = pos + "Shoots grow ".length; return w === null; });
    v.dispatch(v.state.tr.insertText("very ", w));
    await wait(1100);   // (a file's time to the second, on some disks)
    await app.save(false);
    await app.openPath(`${dir}/chapter-thesis.prose`);
    await app.checkLinkedData(true);
    r.followed = v.state.doc.textContent.includes("Shoots grow very tall");
    // Unlinked: the chapter's text editable
    ch = paperChapters(v.state.doc)[0];
    app.unlinkChapterAt(ch.pos);
    let s2 = null;
    v.state.doc.descendants((n, pos) => { if (s2 === null && n.isText && n.text.startsWith("Shoots grow")) s2 = pos; return s2 === null; });
    v.dispatch(v.state.tr.insertText("Tall ", s2));
    r.unlinked = paperChapters(v.state.doc).length === 0 && v.state.doc.textContent.includes("Tall Shoots grow");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, heads, num: labels.nums && labels.nums.fig.get(figId) });
  });

  // (a check naming a step there isn't: renamed or gone, so it would run alone without it)
  if (unknown.length) results.push({ name: "Every step a check builds on is a check (after: STEP's names)", ok: false, detail: unknown.join("; ") });
  const failed = results.filter((r) => !r.ok);
  app.singleWindow = false;
  return { passed: results.length - failed.length, total: results.length, failed, skipped, errors: window.__proseErrors };
}
