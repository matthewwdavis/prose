# Molecular Plant: LaTeX template source

**Not in prose since 2026-11-14:** `numbered.bst` (and `molecular_plant.bst`, made from it). Their publisher keeps the rights to them, so prose
fetches them on each computer the first time a LaTeX export needs them (`template.json` "fetch";
`prose/templatefiles.py`) and keeps them in its settings folder. The notes below say where they
come from and which copies prose was made with (their SHA-256 is in `template.json`).

Molecular Plant (Cell Press, with CEMPS/SIPPE) has no LaTeX template, and Cell Press has no LaTeX
class. Its guidelines (https://www.cell.com/molecular-plant/authors, read through the Internet
Archive's copy of 28 May 2025 because cell.com refuses automated requests) ask for a Word file,
1.5 line-spaced with continuous line numbers. For LaTeX, Cell Press's guidelines point to the
**Cell Press LaTeX template** (https://www.cell.com/article-templates), which journal.latex
follows, with Molecular Plant's own author-year references.

## Download

- File: https://www.cell.com/pb-assets/journals/platform/authour-resources/cell-press-latex-template-1747231785383.zip
  (from the Internet Archive's copy of 5 Aug 2025:
  https://web.archive.org/web/20250805093132/https://www.cell.com/pb-assets/journals/platform/authour-resources/cell-press-latex-template-1747231785383.zip;
  original Last-Modified 14 May 2025; SHA-256 of the zip
  d5fea9a7718bd857ae5e71753eed4a7dfc62303992656775ee15d5b2068b5dfe)
- Version 1.10; changelog's latest entry 2025-May-13

## Files (SHA-256)

| File | From | SHA-256 |
|---|---|---|
| molecular_plant.bst | cell-press-latex-template/numbered.bst (SHA-256 37c1228a7cbede2f2b0827f1fc2ee826ae17ce9192b23b6b55d3675de8e349e6), changed as below | f2f174bb20f93c4931b95eb2fec2321327b267ffc343f39032ee08d1718e038b |

## Licence

The package carries no licence statement. numbered.bst says it is "based on
`model6-num-names.bst` (Version 2.0), Copyright 2009-2012 Elsevier Ltd, part of the Elsarticle
Bundle"; elsarticle is distributed under the LaTeX Project Public License, which allows changed
copies under a new name.

## Changes

The Cell Press template's numbered.bst sets Cell's numbered references. Molecular Plant cites
by author and year, "(Morris et al., 2018)" (a 2025 Molecular Plant article, PMC13448761), with
an alphabetical list; the guidelines' example reference reads "Author, A.B., and Author, B.B.
(2008). Title of article. Molecular Plant https://doi.org/...", and the journal's CSL style
gives "Journal 12:34–56". So molecular_plant.bst is numbered.bst with three changes, each marked
"prose:" in the file:

1. References in alphabetical order (authors, year, title) instead of citation order.
2. "volume:pages" ("12:34–56") instead of "12, 34–56".
3. No numbers before the references (the .bbl no longer redefines `\@biblabel`).

journal.latex is templates/cell/journal.latex (the template's preamble; see cell/SOURCE.md for
its departures from the template) with natbib `[round]` for "(Smith, 2020; Jones et al., 2019)",
`\bibliographystyle{molecular_plant}`, an ABSTRACT heading (the journal's word), and 1.5 line
spacing with line numbers for the submission version, as Molecular Plant asks.

## Known differences

- The journal's CSL style sets abbreviated journal names in italics and volumes in bold;
  molecular_plant.bst keeps Cell Press's setting: the journal name as the reference gives it,
  upright, and the volume in italics.
- The guidelines want a running title (50 characters at most) on the title page, which prose
  doesn't record. The corresponding authors' e-mail addresses are on Correspondence lines, as in
  the Cell Press template (cell/SOURCE.md).

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How Molecular Plant names supplementary figures and tables, from its author guidelines (conflicting):
- the Internet Archive's copy (2025-05-28) of https://www.cell.com/molecular-plant/authors

"Each legend should refer to any supporting items in the supplemental information (e.g., "See also Figure S1.")"; articles typeset in 2025-2026 print "Supplemental Figure 1", "Supplemental Table 1". prose keeps the page's "Figure S1".

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "Figure S1" over its legend, "Figure S1" in the text
- a table: "Table S1" over its legend, "Table S1" in the text
- Extended Data (another journal's): numbered with its supplementary figures and tables

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: a number continuing the affiliation numbers, with them (before the corresponding author's *).
- Note: “These authors contributed equally to this article.”, with the affiliations, before the correspondence line.
- Where the journal prints it: Numbered on from the affiliations, the note with them, before the correspondence lines.
- LaTeX: the number among the author's affiliation numbers (authblk's `\author[1,3]`) and the note as `\affil[3]{…}` after the affiliations, before the correspondence lines.
- Status: Not stated in the guidelines; taken from the journal's typeset articles.
- Words read: 16These authors contributed equally to this article.
- Source: https://doi.org/10.1016/j.molp.2023.08.013; https://doi.org/10.1016/j.molp.2025.05.015
- Read: 2026-12-09 (the guide for authors, https://www.cell.com/molecular-plant/authors, refuses automated reading)
- Note: Search summaries of the guide (not its words) say each co-first author's part must be in the Author contributions and up to two co-senior authors may be marked: not confirmed, so Check doesn't hold to them.
