// LaTeX in and out (Matthew, 2 Dec 2026), for writers who come from LaTeX:
// 1. File ▸ Open (and a drop on the window) takes a .tex, its project folder or an Overleaf
//    "Download Source" zip: a new document, the LaTeX files only read (prose/latexin.py), then a list
//    of what came in and what couldn't.

import { call } from "./rpc.js";
import { openDialog, message, esc } from "./dialogs.js";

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
  let res;
  try { res = await call("import_latex", path); } catch (e) { app.flash("", 1); return message("Couldn't open the LaTeX", e.message); }
  app.flash("", 1);
  if (!res) return null;
  app.loadResult(res, true);
  app.lastLatex = res.latex;   // (for the self-test)
  await latexReport(app, res.latex);
  return res;
}
