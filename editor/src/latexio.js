// LaTeX in and out (Matthew, 2 Dec 2026), for writers who come from LaTeX:
// 1. File ▸ Open (and a drop on the window) takes a .tex, its project folder or an Overleaf
//    "Download Source" zip: a new document, the LaTeX files only read (prose/latexin.py), then a list
//    of what came in and what couldn't.
// 2. Edit ▸ Copy as LaTeX (and right-click): the selection's LaTeX source on the clipboard, citations
//    as natbib's \citep and \citet, tables as booktabs, figures as \includegraphics of their files
//    (prose/latexout.py).
// 3. Pasting text that is clearly LaTeX source converts it: headings, citations (matched to your
//    libraries by key), tables, equations, cross-references. ⌘Z straight after gives back the text as
//    pasted; ⇧ with the paste, or the switch in Settings, pastes it as text. A stray backslash or %
//    is never taken for LaTeX.

import { Slice, Fragment } from "prosemirror-model";
import { Transform } from "prosemirror-transform";
import { closeHistory } from "prosemirror-history";
import { schema } from "./schema.js";
import { slowWork } from "./addfigs.js";
import { call } from "./rpc.js";
import { openDialog, message, esc } from "./dialogs.js";
import { pandocToDoc, docToPandoc } from "./pandoc.js";
import { copyCitation } from "./citeprose.js";
import { withoutLeftOut } from "./leaveout.js";
import { keyLabel, IS_MAC } from "./keys.js";

const N = schema.nodes;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const base = (p) => String(p || "").replace(/[\\/]+$/, "").split(/[\\/]/).pop();

// ---------------------------------------------------------------------------------------------
// 1. Opening a LaTeX manuscript

// A file File ▸ Open hands to LaTeX: a .tex, or a zip (an Overleaf project; prose says so when it
// has no .tex in it). A folder is asked about (latexFolders), its name says nothing
export const isLatexPath = (p) => /\.(tex|ltx|latex|zip)$/i.test(String(p || ""));

// Of files dropped on the window that prose opens no other way, the LaTeX projects (folders, zips)
export async function latexFolders(paths) {
  if (!paths.length) return [];
  try { return await call("latex_sources", paths); } catch { return []; }
}

// What came in, as one sentence ("3 headings, 2 figures, 1 table…"); "" for nothing
export function tookLine(took) {
  const t = took || {};
  const parts = [["headings", "heading"], ["figures", "figure"], ["tables", "table"], ["equations", "equation"],
    ["citations", "citation"], ["crossrefs", "cross-reference"], ["references", "reference"]]
    .filter(([k]) => t[k]).map(([k, one]) => plural(t[k], one));
  if (!parts.length) return "";
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

// What couldn't come in, in plain words: a list of HTML lines (each escaped here)
export function leftOutLines(r) {
  const out = [];
  const code = (s) => `<code>${esc(s)}</code>`;
  for (const it of r.leftOut || []) {
    const env = !/^[A-Za-z@]+\*?$/.test(it.name) || /^(begin|end)\{/.test(it.name) ? it.name : null;
    const what = /^tikzpicture|^pgfpicture|^picture$/.test(it.name) ? `${plural(it.count, "drawing")} (${code(it.name)}): draw ${it.count === 1 ? "it" : "them"} as a figure file and use Insert ▸ Picture`
      : env ? `${code(it.name)} (${it.count}): not taken in`
        : `${code(`\\${it.name}`)} (${it.count}): not taken in`;
    out.push(`${what}${it.example ? `, e.g. ${code(it.example)}` : ""}${it.where ? ` (${esc(it.where)})` : ""}`);
  }
  if ((r.kept || []).length) out.push(`Commands prose doesn't know, kept as their words without what they did: ${r.kept.map((k) => code(`\\${k}`)).join(", ")}`);
  for (const f of r.missingFiles || []) out.push(`${code(f)} isn't in the project: its text is missing`);
  if (r.outside) out.push(`${plural(r.outside, "file")} named from outside the zip ${r.outside === 1 ? "wasn't" : "weren't"} read`);
  for (const p of r.pictures || []) {
    const file = typeof p === "string" ? p : p.file;
    const why = typeof p === "string" ? "the picture isn't on the clipboard" : p.why === "not in the project" ? "the picture file isn't in the project" : p.why;
    out.push(`Figure ${code(file)}: ${esc(why)}. Its legend is kept as a paragraph: place the picture with Insert ▸ Picture`);
  }
  if (r.subfigures) out.push(`${plural(r.subfigures, "figure")} with several pictures (subfigures): the first is placed. Put them together in one figure file (mosaic, Illustrator) and use Replace Picture`);
  for (const b of r.missingBibs || []) out.push(`${code(b)}, named for the references, isn't in the project`);
  for (const b of r.badBibs || []) out.push(`${code(b)} couldn't be read (check it in your LaTeX editor)`);
  if (r.thebibliography && !(r.bibs || []).length) out.push("The reference list is typed out (thebibliography), not a .bib file: its entries aren't references prose can format. Add a .bib with References ▸ Sources");
  const nr = r.noReference || [];
  if (nr.length) out.push(`${plural(nr.length, "citation key")} with no reference in the .bib or your libraries (${nr.slice(0, 8).map(code).join(", ")}${nr.length > 8 ? "…" : ""}): add ${nr.length === 1 ? "it" : "them"} with References ▸ Sources or Insert ▸ Citation`);
  const ur = r.unknownRefs || [];
  if (ur.length) out.push(`${plural(ur.length, "cross-reference")} to a label that isn't in the document (${ur.slice(0, 8).map(code).join(", ")}): ${ur.length === 1 ? "it shows" : "they show"} as ??`);
  if ((r.math || []).length) out.push(`${plural(r.math.length, "equation")} prose may not draw as LaTeX does: ${r.math.slice(0, 3).map(code).join(", ")}`);
  return out;
}

// After opening: what came in and what couldn't, in a dialog (only a line, when everything came in)
export async function latexReport(app, r) {
  if (!r) return;
  const took = tookLine({ ...r.took, references: r.took?.references });
  const lines = leftOutLines(r);
  const from = r.kind === "tex" ? r.main : `${r.main} in ${r.from}`;
  if (!lines.length) {
    app.flash(`Opened ${from} as a new document${took ? `: ${took}` : ""}. Your LaTeX files are left as they were`, 8000);
    return;
  }
  const bibs = (r.bibs || []).length ? ` (from ${(r.bibs || []).map(base).join(", ")}${r.fromLibrary ? `, ${r.fromLibrary} from your libraries` : ""})` : "";
  const body = `<p>prose made a new document from <b>${esc(from)}</b>. Your LaTeX files are left as they were; Save keeps this as a prose document.</p>
    ${took ? `<p>Brought in: ${esc(took)}${esc(bibs)}.</p>` : ""}
    <h3>What prose couldn’t take in</h3><ul class="latex-left">${lines.map((l) => `<li>${l}</li>`).join("")}</ul>`;
  await openDialog({ title: "Opened from LaTeX", body, width: 620 });
}

// File ▸ Open with a LaTeX manuscript: a new document (here if this window is blank, else a window of
// its own), then what came in. res, or null
export async function openLatex(app, path) {
  if (!path) return null;
  if (await app.elsewhere(path, "latex")) return null;
  if (!(await app.confirmDiscard())) return null;
  app.flash(`Opening ${base(path)}…`, 30000);
  let res, work = null;
  // (its text and figures read in with progress past a second; Cancel leaves this window as it was: addfigs.js)
  try {
    const got = await slowWork(app, { label: "Opening", name: base(path), step: "Reading the text and figures" }, () => call("import_latex", path),
      (late) => { if (late && late.docId) call("close_document", late.docId).catch(() => {}); });
    app.flash("", 1);
    if (got.cancelled) return null;
    ({ value: res, work } = got);
  } catch (e) { app.flash("", 1); return message("Couldn't open the LaTeX", e.message); }
  if (!res) { if (work) work.close(); return null; }
  app.loadResult(res, true);
  work.finish(`Opened ${base(path)}`);
  app.lastLatex = res.latex;   // (for the self-test)
  await latexReport(app, res.latex);
  return res;
}

// ---------------------------------------------------------------------------------------------
// 2. Copy as LaTeX

// What's selected as a document of its own (a figure, a table, words from inside a paragraph, a
// title), for pandoc; null with nothing selected
export function selectionDoc(state) {
  const sel = state.selection;
  if (sel.empty) return null;
  const slice = sel.content();
  const start = N.doc.createAndFill();
  try {
    const tr = new Transform(start).replace(0, start.content.size, slice);
    if (tr.docChanged) return tr.doc;
  } catch { /* (the words alone, below) */ }
  const text = state.doc.textBetween(sel.from, sel.to, "\n\n", " ");
  return N.doc.create(null, text.split(/\n\n/).map((p) => N.paragraph.create(null, p ? schema.text(p) : null)));
}

// The selection as pandoc JSON, as an export has it (what's left out out; each item's number in the
// whole document, for references to what isn't selected)
export function selectionPandoc(app, state = app.view.state) {
  const doc = selectionDoc(state);
  if (!doc) return null;
  const opts = app.pandocOpts(withoutLeftOut(state.doc).doc);
  return docToPandoc(withoutLeftOut(doc).doc, {}, { leaveOut: true, numbers: opts.numbers, supp: opts.supp, legendTitles: true });
}

export async function copyAsLatex(app) {
  const pd = selectionPandoc(app);
  if (!pd) { app.flash("Select what to copy as LaTeX first"); return null; }
  let tex;
  try { tex = await call("copy_latex", pd); } catch (e) { return message("Couldn't copy as LaTeX", e.message); }
  if (await copyCitation(tex)) {
    const n = tex.trim().split("\n").length;
    app.flash(`Copied as LaTeX (${plural(n, "line")}): paste it into your .tex`, 5000);
    return tex;
  }
  await openDialog({ title: "Copy as LaTeX", width: 620, buttons: [{ label: "OK", value: true, primary: true }],
    body: `<p>Select the LaTeX and copy it (⌘C or Ctrl+C):</p><textarea class="ce-text" rows="12" readonly>${esc(tex)}</textarea>`,
    onOpen: (dlg) => { const t = dlg.querySelector("textarea"); t.focus(); t.select(); } });
  return tex;
}

// ---------------------------------------------------------------------------------------------
// 3. Pasting LaTeX

// Is pasted text clearly LaTeX source? A sectioning command, a citation, \documentclass or
// \usepackage, \includegraphics, an environment begun and ended, or at least three commands with
// arguments ({…} or […]; \item counts). What's inside $…$, \(…\) and \[…\] doesn't count (pasted
// equations are prose's own way: paste.js textWithMath). A stray backslash, a Windows path or a %
// is never enough.
const MATH = /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$(?:[^$\\\n]|\\.)+\$/g;
const STRONG = /\\(?:documentclass|usepackage|(?:sub){0,2}section\*?\s*[{[]|chapter\*?\s*[{[]|paragraph\*?\s*\{|(?:cite[pt]?|citeauthor|citeyear(?:par)?|parencite|textcite|autocite|nocite)\*?\s*[{[]|bibliography\s*\{|maketitle\b|includegraphics\s*[{[])/;
const ENV = /\\begin\s*\{([A-Za-z]+\*?)\}/g;
const COMMAND = /\\[A-Za-z]+\*?\s*[{[]|\\item\b/g;
export function looksLikeLatex(text) {
  const t = String(text || "");
  if (t.length < 5 || !t.includes("\\")) return false;
  const words = t.replace(MATH, " ");
  if (STRONG.test(words)) return true;
  for (const m of t.matchAll(ENV)) if (t.includes(`\\end{${m[1]}}`)) return true;
  return (words.match(COMMAND) || []).length >= 3;
}

// The text as pasted: a paragraph a line, as the editor pastes plain text
export function rawSlice(text) {
  const lines = String(text).replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  const paras = lines.map((l) => N.paragraph.create(null, l ? schema.text(l) : null));
  return new Slice(Fragment.from(paras), 1, 1);
}

// The ids in what's pasted kept apart from the document's (each kind's own prefix), references in it
// following them
export function uniqueIds(fragment, used) {
  const renamed = new Map();
  const taken = new Set(used);
  const fix = (frag) => {
    const out = [];
    frag.forEach((n) => {
      let node = n.content.size ? n.copy(fix(n.content)) : n;
      const id = n.attrs && n.attrs.id;
      if (id && ["figure", "table_figure", "math_display", "heading"].includes(n.type.name)) {
        let want = id, k = 2;
        while (taken.has(want)) want = `${id}-${k++}`;
        taken.add(want);
        if (want !== id) { renamed.set(id, want); node = n.type.create({ ...n.attrs, id: want }, node.content, n.marks); }
      }
      out.push(node);
    });
    return Fragment.from(out);
  };
  const first = fix(fragment);
  if (!renamed.size) return first;
  const point = (frag) => {
    const out = [];
    frag.forEach((n) => {
      if (n.type === N.xref && renamed.has(n.attrs.target)) out.push(n.type.create({ ...n.attrs, target: renamed.get(n.attrs.target) }, null, n.marks));
      else out.push(n.content.size ? n.copy(point(n.content)) : n);
    });
    return Fragment.from(out);
  };
  return point(first);
}

// What pandoc made of it, as a slice to put in its place: open at both ends where it starts or ends
// with a paragraph, so words pasted inside a sentence stay in it
export function convertedSlice(pd, used = []) {
  const { doc } = pandocToDoc(pd);
  let nodes = [];
  doc.forEach((n) => { if (n.type !== N.title && n.type !== N.abstract) nodes.push(n); });
  if (!nodes.length) nodes = [N.paragraph.create()];
  const frag = uniqueIds(Fragment.from(nodes), used);
  const isPara = (n) => n && n.type === N.paragraph;
  return new Slice(frag, isPara(frag.firstChild) ? 1 : 0, isPara(frag.lastChild) ? 1 : 0);
}

// What the paste note says ("" when all of it came in)
export function pasteNote(r) {
  const notes = [];
  const t = r.took || {};
  if (r.matched) notes.push(`${plural(r.matched, "reference")} added from your libraries`);
  if ((r.noReference || []).length) notes.push(`${plural(r.noReference.length, "citation key")} not in your libraries (${r.noReference.slice(0, 3).join(", ")})`);
  const np = (r.pictures || []).length;
  if (np) notes.push(`${np === 1 ? "a figure's picture isn't" : `${np} figures' pictures aren't`} on the clipboard: ${np === 1 ? "its legend is" : "their legends are"} pasted, Insert ▸ Picture places ${np === 1 ? "it" : "them"}`);
  if ((r.leftOut || []).length) notes.push(`left out: ${r.leftOut.map((x) => (/^[A-Za-z@]+\*?$/.test(x.name) ? `\\${x.name}` : x.name)).join(", ")}`);
  if ((r.unknownRefs || []).length) notes.push(`${plural(r.unknownRefs.length, "cross-reference")} to labels not in the document (shown as ??)`);
  const what = [t.headings && plural(t.headings, "heading"), t.citations && plural(t.citations, "citation"), t.tables && plural(t.tables, "table"),
    t.equations && plural(t.equations, "equation")].filter(Boolean).join(", ");
  return { what, notes };
}

// Settings ▸ the switch for it (on unless turned off)
// (mac: whether to name the keys as a Mac does; this system, unless said: keys.js keyLabel)
export const latexPasteSetting = (prefs, mac = IS_MAC) => `<label class="check"><input type="checkbox" class="latex-paste" ${prefs.latexPaste === false ? "" : "checked"}> Paste LaTeX source as prose's own: headings, citations (matched to your libraries by key), tables, equations and cross-references. Only text that is clearly LaTeX (\\section, \\cite, \\begin{…}, several commands). ${keyLabel("⌘Z", mac)} straight after gives back the text as pasted.</label>`;
export const latexPasteFromSettings = (body) => ({ latexPaste: !!body.querySelector(".latex-paste")?.checked });

// The paste itself (app.js handlePaste): true when it's taken as LaTeX. The text goes in as pasted
// (one change), then what pandoc made of it in its place (another), so ⌘Z gives back the text
export function pastedLatex(app, dt) {
  if (!dt || app.prefs.latexPaste === false) return false;
  const html = dt.getData("text/html");
  if (html && html.includes("data-pm-slice")) return false;   // (prose's own copy)
  const text = dt.getData("text/plain");
  if (!looksLikeLatex(text)) return false;
  const st = app.view.state;
  if (st.selection.$from.parent.type.spec.code || st.selection.$to.parent.type.spec.code) return false;
  pasteLatex(app, text);
  return true;
}

// (ask: the conversion, Python's; a test's own)
export async function pasteLatex(app, text, ask = (...a) => call("paste_latex", ...a)) {
  const v = app.view;
  const before = v.state.doc;
  const used = [];
  before.descendants((n) => { if (n.attrs && n.attrs.id) used.push(n.attrs.id); return !n.isTextblock; });
  const known = (app.references || []).map((r) => r.id);
  let got = null;
  try { got = await ask(text, used, known); } catch (e) { got = { error: e.message }; }
  // 1. The text as pasted
  const tr1 = v.state.tr;
  const from = tr1.selection.from;
  tr1.replaceSelection(rawSlice(text)).scrollIntoView().setMeta("uiEvent", "paste");
  const start = tr1.mapping.map(from, -1), end = tr1.selection.from;
  v.dispatch(tr1);
  if (!got || got.error || !got.pandoc) {
    if (got && got.error) app.flash(`Pasted as text: prose couldn't read it as LaTeX (${got.error})`, 8000);
    return null;
  }
  // 2. In its place, prose's own (a change of its own: ⌘Z straight after gives back the text)
  const slice = convertedSlice(got.pandoc, used);
  const tr2 = v.state.tr;
  tr2.replaceRange(start, Math.min(end, tr2.doc.content.size), slice).scrollIntoView();
  v.dispatch(closeHistory(tr2));
  if ((got.references || []).length) app.mergeReferences(got.references);
  const { what, notes } = pasteNote(got.report || {});
  app.flash(`Pasted LaTeX${what ? ` (${what})` : ""}. ${keyLabel("⌘Z")} gives back the text as pasted${notes.length ? `. ${notes.join("; ")}` : ""}`, notes.length ? 9000 : 6000);
  app.lastLatexPaste = got;   // (for the self-test)
  return got;
}

