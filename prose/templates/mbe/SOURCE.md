# Molecular Biology and Evolution: LaTeX template source

**Template:** Oxford University Press's general LaTeX template, `oup-authoring-template`, version 1.5
(`\ProvidesClass` date 2026/07/14). Downloaded 2026-11-13.

## Where it comes from

- MBE's author guidelines (<https://academic.oup.com/mbe/pages/author-guidelines>) don't mention a
  LaTeX template. (Overleaf's older "Molecular Biology and Evolution (MBE)" template dates from 2009
  and isn't linked from the guidelines.)
- OUP's "Preparing and submitting your manuscript" page
  (<https://academic.oup.com/journals/pages/authors/preparing_your_manuscript>, section "OUP LaTeX
  Template") offers OUP's general template on Overleaf
  (<https://www.overleaf.com/latex/templates/oup-general-template/ybpypwncdxyb>), on CTAN and as a
  direct download, and links a spreadsheet of supported journals with each journal's
  `\documentclass` options:
  <https://static.primary.prod.gcms.the-infra.com/static/site/journals/document/OUP_LaTeX_supported_jnls.xlsx?node=bc6b6c99a53a8b765b76>.
  For Molecular Biology and Evolution it gives "author-date" citations and
  `\documentclass[numsec,webpdf,modern,large]{oup-authoring-template}`.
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
- Under XeTeX only (prose's Tectonic check): the class's PostScript pdfmark page-box specials are
  skipped. pdflatex ignores them anyway.
- Packages pandoc's output needs that the class doesn't load (longtable, booktabs, calc, etoolbox,
  pdflscape), pandoc's `\pandocbounded`, `\tightlist` and `none` counter, and pandoc's table captions
  set in the class's table-caption style (bold "Table 1.").
- Submission version: line numbers (`lineno`) and double spacing (`setspace`), which the class has no
  options for.
- Production fields (DOI, volume, issue, dates) are OUP's placeholders, as in OUP's sample.
- `numsec` isn't an option the class declares (it numbers sections unless given `unnumsec`), so
  LaTeX reports it as an unused option. It is kept because OUP's list gives it.

## Known limits

- OUP's typesetters re-set accepted papers in the journal's two-column layout.

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How Molecular Biology and Evolution names supplementary figures and tables, from its author guidelines (unconfirmed):
- the Internet Archive's copy (2026-03-09) of https://academic.oup.com/mbe/pages/author-guidelines

No labels given; articles typeset in 2026 cite "Fig. S1", "Table S1" (sometimes "Figure S1"). prose keeps "supplementary fig. S1" (unsettled).

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "Supplementary Figure S1" over its legend, "supplementary fig. S1" in the text
- a table: "Supplementary Table S1" over its legend, "supplementary table S1" in the text
- Extended Data (another journal's): numbered with its supplementary figures and tables

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: †, ‡, §, ¶ (in the order the groups first appear in the author list), after the affiliation numbers and the corresponding author's *.
- Note: “These authors contributed equally to this work.”, after the correspondence line.
- Where the journal prints it: After the corresponding authors' e-mails, under the affiliations.
- LaTeX: `\author[1,\ensuremath{\dagger}]` and the class's `\corresp[\ensuremath{\dagger}]{…}`, each note on a line of its own after the corresponding author's.
- Status: Not stated in the guidelines; taken from the journal's typeset articles.
- Words read: †These authors contributed equally to this work.
- Source: https://doi.org/10.1093/molbev/msag274; https://doi.org/10.1093/molbev/msag235
- Read: 2026-12-09 (the author guidelines, https://academic.oup.com/mbe/pages/author-guidelines, say nothing on it)
- Note: A second group's mark isn't confirmed in print.
