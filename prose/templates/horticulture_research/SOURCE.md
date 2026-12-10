# Horticulture Research: LaTeX template source

**Template:** Oxford University Press's general LaTeX template, `oup-authoring-template`, version 1.5
(`\ProvidesClass` date 2026/07/14). Downloaded 2026-11-13.

## Where it comes from

- Horticulture Research's author guidelines (<https://academic.oup.com/hr/pages/general-instructions>,
  section "LaTeX") link to OUP's Overleaf template "OUP General Template":
  <https://www.overleaf.com/latex/templates/oup-general-template/ybpypwncdxyb>.
- OUP's "Preparing and submitting your manuscript" page
  (<https://academic.oup.com/journals/pages/authors/preparing_your_manuscript>, section "OUP LaTeX
  Template") offers the same template on Overleaf, on CTAN and as a direct download, and links a
  spreadsheet of supported journals with each journal's `\documentclass` options:
  <https://static.primary.prod.gcms.the-infra.com/static/site/journals/document/OUP_LaTeX_supported_jnls.xlsx?node=bc6b6c99a53a8b765b76>.
  For Horticulture Research it gives "numbered" citations and
  `\documentclass[unnumsec,webpdf,modern,large,numbered]{oup-authoring-template}`.
- Files taken from the CTAN copy, maintained by OUP (Peter Jones, OUP):
  <https://mirrors.ctan.org/macros/latex/contrib/oup-authoring-template.zip>
  (package page <https://ctan.org/pkg/oup-authoring-template>). OUP's direct download
  (<http://static.primary.prod.gcms.the-infra.com/static/site/journals/document/oup-authoring-template.zip?node=4c3c87f7779f35b71ae8>)
  was still version 1.2 (2025/11/17); 1.3 to 1.5 are bug fixes. The .bst files are identical in both.

## Files

| File | SHA-256 |
|---|---|
| `oup-authoring-template.cls` (v1.5) | `d821dccff84d040d68c4c3d0edb97a866f0778d51b5ab265a83d589b7ea7096a` |
| `oup-plain.bst` (OUP's numbered style) | `c32b0fff1ae22c72afc2357db634fa3a4366e8f2eef84b1bb90e6423aac18f51` |
| `oup-plain-unsorted.bst` (prose's copy without sorting; this one is used) | `d5bbad019eedaf4b6c24379fa05d0d0a3eb9bbc5b6c2dbe64ade2b4006451a99` |

## Licence

- `oup-authoring-template.cls`: © Oxford University Press, LaTeX Project Public License 1.3 or later.
- `oup-plain.bst`: OUP's renamed copy of BibTeX's `plain.bst` (© Howard Trickey and Oren Patashnik;
  copying and redistribution permitted, modified versions only under a new name).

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
- A fix for numbered citations: with the `numbered` option, the class's own `\NAT@force@numbers`
  switches natbib out of numbered mode when the bibliography comes from a numbered style
  (oup-plain), so every citation printed as "[, ]". natbib's original definition is restored.
- Under XeTeX only (prose's Tectonic check): the class's PostScript pdfmark page-box specials are
  skipped. pdflatex ignores them anyway.
- Packages pandoc's output needs that the class doesn't load (longtable, booktabs, calc, etoolbox,
  pdflscape), pandoc's `\pandocbounded`, `\tightlist` and `none` counter, and pandoc's table captions
  set in the class's table-caption style (bold "Table 1.").
- Submission version: line numbers (`lineno`) and double spacing (`setspace`), which the class has no
  options for.
- Production fields (DOI, volume, issue, dates) are OUP's placeholders, as in OUP's sample.

## Known limits

- `oup-plain.bst` sorts the reference list alphabetically and numbers it in that order, so
  citations can read "[2, 1]". Horticulture Research accepts references in any readable style at
  submission.
- OUP's typesetters re-set accepted papers in the journal's two-column layout.

## Changed by prose (references in citation order)

`oup-plain.bst` sorts the reference list alphabetically, so a paper's first citation could read
"[2, 1]". Horticulture Research numbers references in the order they are cited, as prose's
pages and Word files do, so the package uses `oup-plain-unsorted.bst`: the same style with
its `ITERATE {presort}` and `SORT` lines removed (how `unsrt.bst` is made from `plain.bst`).

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How Horticulture Research names supplementary figures and tables, from its author guidelines (unconfirmed):
- the Internet Archive's copy (2026-02-20) of https://academic.oup.com/hr/pages/general-instructions

No labels given ("Supplementary material must be cited in the text of the main manuscript"); its articles typeset in 2026 cite "Fig. S1", "Table S1", as prose does.

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "Figure S1" over its legend, "Fig. S1" in the text
- a table: "Table S1" over its legend, "Table S1" in the text
- Extended Data (another journal's): numbered with its supplementary figures and tables

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: ‡, §, ¶ (in the order the groups first appear in the author list), after the affiliation numbers and the corresponding author's *.
- Note: “These authors contributed equally to this work.”, after the correspondence line.
- Where the journal prints it: Under the affiliations, after "*Corresponding authors. E-mail".
- LaTeX: `\author[1,\ensuremath{\dagger}]` and the class's `\corresp[\ensuremath{\dagger}]{…}`, each note on a line of its own after the corresponding author's.
- Status: Not stated in the guidelines; taken from the journal's typeset articles.
- Words read: ‡These authors contributed equally to this work.
- Source: https://doi.org/10.1093/hr/uhag243; https://doi.org/10.1093/hr/uhag186
- Read: 2026-12-09 (the general instructions, https://academic.oup.com/hr/pages/general-instructions, read in full: nothing on it)
- Note: Two papers, both ‡; a second group's mark isn't confirmed.
