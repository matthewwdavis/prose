// The self-test's checks for LaTeX-style typing and defined terms (plan 2 Dec, B2: latextyping.js,
// terms.js, termspane.js), run in the window's WebKit by selftest.js. Typing goes in key by key, as
// the window types (type), on a fresh line (line).

import { TextSelection } from "prosemirror-state";
import { Slice, Fragment } from "prosemirror-model";
import { schema } from "./schema.js";
import { call } from "./rpc.js";
import { insertTerm, editTerm } from "./termspane.js";
import { termUses, runsText } from "./terms.js";

const N = schema.nodes, M = schema.marks;

export async function termChecks({ check, app, wait, line, type }) {
  const v = app.view;
  const backspace = () => v.someProp("handleKeyDown", (f) => f(v, new KeyboardEvent("keydown", { key: "Backspace" })));
  const dialog = async (sel) => { let d = null; for (let i = 0; i < 80 && !(d = document.querySelector(`dialog[open] ${sel}`)?.closest("dialog")); i++) await wait(25); return d; };

  await check("LaTeX-style typing: -- and --- make – and —, \\- a hyphenation point, ``…'' curly quotes, ~ a non-breaking space only between two characters (Fig.~2, not ~5 cm); Backspace straight after puts back what was typed; Settings has the switch beside the symbol codes", async () => {
    await line();
    const r = {};
    type("Pages 4--7---and ``tall'' trees, hyphen\\-ation, Fig.~2 but ~5 cm.");
    const text = () => v.state.doc.lastChild.textContent;
    r.typed = text() === "Pages 4–7—and “tall” trees, hyphen­ation, Fig. 2 but ~5 cm.";
    type(" a--");
    backspace();
    r.undone = text().endsWith(" a--");
    // (AutoCorrect's own still theirs: --> an arrow, \mu µ)
    type(" b --> c \\mu ");
    r.autocorrect = text().endsWith(" b → c µ ");
    // Settings: the switch, just after the symbol codes and Markdown-style typing
    const p = app.citationSources();
    const dlg = await dialog(".latex-typing");
    const box = dlg && dlg.querySelector(".latex-typing");
    r.settings = !!box && box.checked && box.closest("label").previousElementSibling?.querySelector(".md-typing") !== null;
    if (dlg) [...dlg.querySelectorAll(".dialog-buttons button")].find((b) => b.textContent === "Cancel").click();
    await p;
    // Off: as typed (-- the em dash of before)
    app.prefs.latexTyping = false;
    type(" x--y Fig.~3");
    r.off = text().endsWith(" x—y Fig.~3");
    app.prefs.latexTyping = true;
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, text: text() });
  });

  await check("Defined terms: the selected text made a term (Insert ▸ Defined Term…) with its other places as uses; \\name and a space puts in another; Edit… in the Defined Terms pane changes every use, italics included; the PDF prints its text", async () => {
    await line();
    const r = {};
    type("Leaves of Escherichia K-12 grew. Roots of Escherichia K-12 too. ");
    const para = () => v.state.doc.lastChild;
    const start = v.state.doc.content.size - para().nodeSize + 1;
    const at = start + "Leaves of ".length;
    v.dispatch(v.state.tr.addMark(at, at + "Escherichia".length, M.em.create()));
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, at, at + "Escherichia K-12".length)));
    // 1. Insert ▸ Defined Term… with it selected
    const made = insertTerm(app);
    let dlg = await dialog(".term-dialog");
    if (!dlg) return "no dialog";
    r.prefilled = dlg.querySelector(".tm-text").innerHTML === "<em>Escherichia</em> K-12" && dlg.querySelector(".tm-name").value === "escherichia";
    r.others = !!dlg.querySelector(".tm-others")?.checked && /Also the 1 other place/.test(dlg.textContent);
    dlg.querySelector(".tm-name").value = "ecoli";
    dlg.querySelector(".dialog-buttons button.primary").click();
    await made;
    const runsOf = () => termUses(v.state.doc).map((u) => JSON.stringify(u.node.attrs.runs));
    r.made = runsOf().length === 2 && runsOf().every((x) => x === JSON.stringify([{ text: "Escherichia", marks: ["em"] }, { text: " K-12", marks: [] }]))
      && para().textContent === "Leaves of Escherichia K-12 grew. Roots of Escherichia K-12 too. ";
    r.saved = (app.settings.terms || []).some((d) => d.name === "ecoli");
    r.cursor = v.state.selection.empty && v.state.doc.resolve(v.state.selection.from).nodeBefore?.type === N.term;
    // 2. \ecoli typed (at the paragraph's end)
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(v.state.doc.content.size - 1))));
    type("And \\ecoli again.");
    r.typed = termUses(v.state.doc).length === 3 && para().textContent.endsWith("And Escherichia K-12 again.");
    // (on screen: tinted, its italics drawn)
    const el = v.dom.querySelector('span.term[data-name="ecoli"]');
    r.shown = !!el && el.querySelector("em")?.textContent === "Escherichia" && getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)";
    // 3. The pane, on its Defined Terms tab
    app.run("definedTerms");
    await wait(50);
    const pane = document.getElementById("abbrevpane");
    const row = pane.querySelector('.tm-row[data-name="ecoli"]');
    r.pane = app.abbrevPane.visible && app.abbrevPane.tab === "terms" && !!row && /3 uses/.test(row.textContent) && !pane.querySelector(".tm-page").hidden;
    // 4. Edit…: the text changed, every use follows
    const edited = editTerm(app, "ecoli");
    dlg = await dialog(".term-dialog");
    dlg.querySelector(".tm-text").innerHTML = "<i>Escherichia coli</i> K-12";
    dlg.querySelector(".dialog-buttons button.primary").click();
    await edited;
    await wait(50);
    r.followed = termUses(v.state.doc).length === 3 && termUses(v.state.doc).every((u) => runsText(u.node.attrs.runs) === "Escherichia coli K-12" && u.node.attrs.runs[0].marks[0] === "em")
      && v.dom.querySelectorAll('span.term[data-name="ecoli"] em').length === 3 && v.dom.querySelector('span.term[data-name="ecoli"] em').textContent === "Escherichia coli";
    r.paneFollowed = /3 uses/.test(pane.querySelector('.tm-row[data-name="ecoli"]')?.textContent || "") && /Escherichia coli K-12/.test(pane.querySelector(".tm-row .tm-text")?.textContent || "");
    // 5. The PDF: its text, three times
    const dir = await call("selftest_dir");
    const pdf = `${dir}/terms.pdf`;
    const exporting = app.exportAs("pdf", pdf);
    for (let i = 0; i < 900; i++) { const pnl = document.querySelector("dialog.export-panel"); if (pnl && (pnl.classList.contains("done") || pnl.classList.contains("failed"))) { pnl.querySelector(".export-ok")?.click(); break; } await wait(50); }
    await exporting;
    const text = (await call("selftest_pdf_text", pdf)).replace(/\s+/g, " ");
    r.pdf = (text.match(/Escherichia coli K-12/g) || []).length === 3 && !/ecoli/.test(text);
    app.abbrevPane.close();
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, terms: app.settings.terms, text: para().textContent });
  });

  await check("A defined term's use copied and pasted stays a use; pasted into another document it brings its term; saved and opened again, the same", async () => {
    const r = {};
    const uses = termUses(v.state.doc);
    if (!uses.length) return "no uses (the check before failed)";
    const u = uses[0];
    // 1. Copied and pasted in the same document (prose's own clipboard HTML)
    const { dom } = v.serializeForClipboard(new Slice(Fragment.from([schema.text("see "), u.node]), 0, 0));
    const html = dom.innerHTML;
    v.dispatch(v.state.tr.setSelection(TextSelection.near(v.state.doc.resolve(v.state.doc.content.size - 1))));
    v.pasteHTML(html);
    await wait(30);
    r.same = termUses(v.state.doc).length === 4;
    // 2. Into a new document: the term comes along
    await line();
    v.pasteHTML(html);
    await wait(50);
    r.brought = termUses(v.state.doc).length === 1 && (app.settings.terms || []).some((d) => d.name === "ecoli" && runsText(d.runs) === "Escherichia coli K-12");
    // 3. Saved and opened again
    const dir = await call("selftest_dir");
    const path = `${dir}/terms.prose`;
    app.path = path;
    await app.save(false);
    await app.openPath(path);
    await wait(100);
    const back = termUses(v.state.doc);
    r.reopened = back.length === 1 && runsText(back[0].node.attrs.runs) === "Escherichia coli K-12" && back[0].node.attrs.runs[0].marks[0] === "em"
      && (app.settings.terms || []).some((d) => d.name === "ecoli");
    app.dirty = false;
    return Object.values(r).every(Boolean) || JSON.stringify({ ...r, html, terms: app.settings.terms });
  }, { after: ["Defined terms: the selected text made a term (Insert ▸ Defined Term…) with its other places as uses; \\name and a space puts in another; Edit… in the Defined Terms pane changes every use, italics included; the PDF prints its text"] });
}

// Snapshot scenes: "terms" (a paragraph with uses, the pane on its Defined Terms tab, the References
// tab), "terms-dialog" (the box to change one)
export async function termScene(app, which) {
  const v = app.view, t = (x, m = []) => schema.text(x, m);
  const EM = [M.em.create()];
  app.settings.terms = [{ name: "ecoli", runs: [{ text: "Escherichia coli", marks: ["em"] }, { text: " K-12" }] },
    { name: "atha", runs: [{ text: "Arabidopsis thaliana", marks: ["em"] }, { text: " Col-0" }] }];
  const use = (name) => N.term.create({ name, runs: app.settings.terms.find((d) => d.name === name).runs });
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, t("Root colonisation by bacteria")), N.heading.create({ level: 1 }, t("Introduction")),
    N.paragraph.create(null, [t("Bushy top in "), use("ecoli"), t(" trees branches as "), use("atha"), t(" does without "), t("MAX2", EM), t(" (Fig. 2). In "), use("ecoli"), t(", the shoots grow 4–7 cm a week.")])]));
  app.abbrevPane.open("terms");
  app.ribbon?.select?.("references");
  if (which === "terms-dialog") { editTermDialogSoon(app); await new Promise((r) => setTimeout(r, 400)); }
}
function editTermDialogSoon(app) { setTimeout(() => editTerm(app, "ecoli"), 0); }
