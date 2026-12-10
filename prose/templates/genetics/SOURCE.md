# GENETICS: LaTeX template source

**Template:** Oxford University Press's general LaTeX template, `oup-authoring-template`, version 1.5
(`\ProvidesClass` date 2026/07/14). Downloaded 2026-11-13.

## Where it comes from

- GENETICS's author guidelines (<https://academic.oup.com/genetics/pages/general-instructions>)
  offer two LaTeX templates. One is "GENETICS offers an Overleaf template": GSA's own template with
  class `gsajnl`, at
  <https://www.overleaf.com/latex/templates/template-for-preparing-your-submission-to-genetics-using-overleaf/stmpddtqcxtx>
  (now at …/pdhwwdfhrxqn, last updated 3 March 2023). The other is "OUP offers a generic template".
- GSA's class can only be downloaded from inside Overleaf with an account. There is no public
  download, and it is not on CTAN, so this package uses OUP's generic template.
- OUP's "Preparing and submitting your manuscript" page
  (<https://academic.oup.com/journals/pages/authors/preparing_your_manuscript>, section "OUP LaTeX
  Template") offers OUP's general template on Overleaf
  (<https://www.overleaf.com/latex/templates/oup-general-template/ybpypwncdxyb>), on CTAN and as a
  direct download, and links a spreadsheet of supported journals with each journal's
  `\documentclass` options:
  <https://static.primary.prod.gcms.the-infra.com/static/site/journals/document/OUP_LaTeX_supported_jnls.xlsx?node=bc6b6c99a53a8b765b76>.
  For Genetics it gives "author-date" citations and
  `\documentclass[unnumsec,webpdf,contemporary,large]{oup-authoring-template}`.
- Files taken from the CTAN copy, maintained by OUP (Peter Jones, OUP):
  <https://mirrors.ctan.org/macros/latex/contrib/oup-authoring-template.zip>
  (package page <https://ctan.org/pkg/oup-authoring-template>). OUP's direct download
  (<http://static.primary.prod.gcms.the-infra.com/static/site/journals/document/oup-authoring-template.zip?node=4c3c87f7779f35b71ae8>)
  was still version 1.2 (2025/11/17); 1.3 to 1.5 are bug fixes. The .bst files are identical in both.

## Files

| File | SHA-256 |
|---|---|
| `oup-authoring-template.cls` (v1.5) | `d821dccff84d040d68c4c3d0edb97a866f0778d51b5ab265a83d589b7ea7096a` |
| `oup-abbrvnat.bst` (OUP's author-year style) | `8004033e134786884125d7312a65f042d453c18f5970a54ecc193042904e00f9` |

## Licence

- `oup-authoring-template.cls`: © Oxford University Press, LaTeX Project Public License 1.3 or later.
- `oup-abbrvnat.bst`: OUP's renamed copy of natbib's `abbrvnat.bst` (© Patrick W. Daly), LaTeX
  Project Public License.

## Changes

The class and .bst are copied unchanged. `journal.latex` uses OUP's options for the journal and adds:

- `\onecolumn`, which OUP's template offers for one-column layouts: pandoc's tables are longtables,
  which LaTeX can't set in two columns, and prose places figures at their true size.
- `\providecommand{\societylogo}{}`: the class uses `\societylogo` in the first-page header but no
  longer defines it (OUP's sample defines it as empty).
- The abstract goes through a macro, because the class's `\abstract` can't take a paragraph
  break. It ends with `\par`, which keeps the class's rule below the abstract on its own line
  when there are no keywords. When a document has no abstract, `\abstract{}` is given, because
  otherwise the class stops on an undefined `\@abstract`.
- The contemporary design loads `arydshln` (dashed table rules), which only works inside a longtable
  when loaded after longtable. longtable can't be loaded before the class, because both define the
  table counter. Instead, `arydshln` is switched off inside each longtable with its own
  `\adl@inactivate`. Without this, every pandoc table stops with "Undefined control sequence".
- Under XeTeX only (prose's Tectonic check): the class's PostScript pdfmark page-box specials are
  skipped. pdflatex ignores them anyway.
- Packages pandoc's output needs that the class doesn't load (longtable, booktabs, calc, etoolbox,
  pdflscape), pandoc's `\pandocbounded`, `\tightlist` and `none` counter, and pandoc's table captions
  set in the class's table-caption style (bold "Table 1", sans serif).
- Submission version: line numbers (`lineno`) and double spacing (`setspace`), which the class has no
  options for.
- Journal title "GENETICS", as the journal prints it. Production fields (DOI, volume, issue, dates)
  are OUP's placeholders, as in OUP's sample. The article type is "Investigation".

## Known limits

- The layout is OUP's contemporary design, not GSA's Overleaf design. GENETICS accepts any readable
  format at initial submission (one PDF is allowed); final references must follow CSE author-date
  style.
- OUP's typesetters re-set accepted papers in the journal's two-column layout.

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How Genetics names supplementary figures and tables, from its author guidelines (conflicting):
- the Internet Archive's copy (2026-02-07) of https://academic.oup.com/genetics/pages/author-guidelines (and the live page, the same)

Files named "Supplementary Figure 1", "Supplementary Table 1", yet "the citation must match the file name. Example: See Figure S1." Articles typeset in 2026 cite "Supplementary Fig. 1". prose keeps "Figure S1" (the page's example) (unsettled).

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "Figure S1" over its legend, "Figure S1" in the text
- a table: "Table S1" over its legend, "Table S1" in the text
- Extended Data (another journal's): numbered with its supplementary figures and tables

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: †, ‡, §, ¶ (in the order the groups first appear in the author list), after the affiliation numbers and the corresponding author's *.
- Note: “These authors contributed equally to this work.”, after the correspondence line.
- Where the journal prints it: The title page's notes under the affiliations, after the corresponding author's.
- LaTeX: `\author[1,\ensuremath{\dagger}]` and the class's `\corresp[\ensuremath{\dagger}]{…}`, each note on a line of its own after the corresponding author's.
- Status: Stated.
- Words read: \author[1,$\dagger$]{Author One} ... \affil[$\dagger$]{These authors contributed equally to this work.}
- Source: https://www.overleaf.com/latex/templates/stmpddtqcxtx (GSA's GENETICS template, updated 3 March 2023)
- Read: 2026-12-09 (the author guidelines, https://academic.oup.com/genetics/pages/author-guidelines, say nothing on it; printed so in 10.1093/genetics/iyag209)
