# Cell: LaTeX template source

**Not in prose since 2026-11-14:** `numbered.bst`. Their publisher keeps the rights to them, so prose
fetches them on each computer the first time a LaTeX export needs them (`template.json` "fetch";
`prose/templatefiles.py`) and keeps them in its settings folder. The notes below say where they
come from and which copies prose was made with (their SHA-256 is in `template.json`).

Cell Press has no LaTeX class. Cell's information for authors (https://www.cell.com/cell/authors)
says: "Optional article templates are available to help you with formatting. LaTeX users should
refer to this page for guidance", linking https://www.cell.com/article-templates, which offers
the **Cell Press LaTeX template**: a plain `article` document with a few packages and Cell Press's
own reference style. journal.latex follows that template.

## Download

- File: https://www.cell.com/pb-assets/journals/platform/authour-resources/cell-press-latex-template-1747231785383.zip
  (cell.com refuses automated downloads, HTTP 403, so it came from the Internet Archive's copy of
  5 Aug 2025: https://web.archive.org/web/20250805093132/https://www.cell.com/pb-assets/journals/platform/authour-resources/cell-press-latex-template-1747231785383.zip;
  original Last-Modified 14 May 2025; SHA-256 of the zip
  d5fea9a7718bd857ae5e71753eed4a7dfc62303992656775ee15d5b2068b5dfe)
- Version 1.10; changelog's latest entry 2025-May-13 (social-media handles removed)
- Contents: article-template.tex, numbered.bst, numcompress.sty, references.bib, Figure1.jpg,
  compiled.pdf, changelog.txt

## Files (SHA-256)

| File | From | SHA-256 |
|---|---|---|
| numbered.bst | cell-press-latex-template/numbered.bst | 37c1228a7cbede2f2b0827f1fc2ee826ae17ce9192b23b6b55d3675de8e349e6 |

Not copied: numcompress.sty (shipped, but neither the template nor numbered.bst loads it), the
sample .tex (followed in journal.latex), its references, figure and PDF.

## Licence

The package carries no licence statement. numbered.bst says it is "based on
`model6-num-names.bst` (Version 2.0), Copyright 2009-2012 Elsevier Ltd, part of the Elsarticle
Bundle"; elsarticle is distributed under the LaTeX Project Public License.

## Changes

numbered.bst is unchanged. journal.latex keeps the template's preamble: `article` at 12 pt,
geometry `a4paper` with a 7 x 10 in text block (the template also passes `letterpaper` to the
class; geometry's A4 wins), Helvetica as the main font, authblk, hyperref, amsmath, amssymb,
natbib `[super,comma,sort&compress]` with `\bibliographystyle{numbered}` (Cell: "References
should be sequentially numbered according to their first citation ... in numbered superscript
style"), `[right]lineno` and the template's own `\maketitle`. Departures:

- Line numbers only in the submission version (the template always numbers lines), with double
  spacing (setspace).
- `\usepackage[T1]{fontenc}` so XeTeX (prose's check compiles with Tectonic) also sets
  Helvetica; pdfLaTeX does with or without it.
- `\maketitle` also keeps figures from floating above the title, as article's own does
  (`\@topnum`): the template places its figures at the end, prose places them in the text.
- Unnumbered headings (`secnumdepth` 0), as the template's `\section*` ("we do not number
  sections or subsections").
- Captions in bold "Figure 1." (caption package), as Cell's figure titles.
- orcidlink is not loaded (prose has no ORCID iDs); packages pandoc's output needs are added
  (longtable, booktabs, array, multirow, calc, etoolbox, pdflscape, soul when the text has
  underline or strike-through, pandoc's highlighting macros for code).
- SUMMARY and KEYWORDS as `\section*` headings, as in the template. Corresponding authors are
  marked as the template marks them, the first *, the second **, and so on, each with a
  `\affil[*]{Correspondence: e-mail}` line of its own after the affiliations ("List only one
  email address per corresponding author"); an author without an e-mail in Document Info is
  named there instead. The template's lead contact footnote isn't made (prose doesn't record
  one).

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How Cell names supplementary figures and tables, from its author guidelines (unconfirmed):
- the Internet Archive's copy (2025-08-04) of https://www.cell.com/cell/information-for-authors

Headings only there; cell.com refuses automated reading. Cell's articles typeset in 2026 cite "Figure S1", "Table S1" and list "Table S1. … related to Figure 2".

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "Figure S1" over its legend, "Figure S1" in the text
- a table: "Table S1" over its legend, "Table S1" in the text
- Extended Data (another journal's): numbered with its supplementary figures and tables

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: a number continuing the affiliation numbers, with them (before the corresponding author's *).
- Note: “These authors contributed equally”, with the affiliations, before the correspondence line.
- Where the journal prints it: Numbered on from the affiliations, the note with them, before the correspondence lines.
- LaTeX: the number among the author's affiliation numbers (authblk's `\author[1,3]`) and the note as `\affil[3]{…}` after the affiliations, before the correspondence lines.
- Status: Stated.
- Words read: The following footnote should be used for authors who have made equal contributions: "6These authors contributed equally."
- Source: https://www.cell.com/cell/information-for-authors/journal-policies; https://www.cell.com/cell/information-for-authors/revise-manuscript
- Read: 2026-12-09 (snippet: cell.com refuses automated reading; printed so, without a full stop, in 10.1016/j.cell.2026.06.026 and 10.1016/j.cell.2026.03.004)
- Note: Cell Press numbers the footnotes on from the affiliations, the lead contact's last (not printed by prose); a senior-author footnote ("Senior author") is offered too. The rule is on the revision pages; whether it applies at first submission couldn't be read.
