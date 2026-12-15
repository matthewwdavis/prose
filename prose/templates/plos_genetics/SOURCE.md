# PLOS Genetics LaTeX template: where these files come from

PLOS Genetics' LaTeX page (https://journals.plos.org/plosgenetics/s/latex) links one download,
"PLOS_latex_template.zip":

- URL: https://journals.plos.org/plosgenetics/s/file?id=1457/PLOS_latex_template.zip
  (downloaded 2026-11-13; it redirects to PLOS's file storage)
- Contents: plos_latex_template.tex ("Template for PLoS, Version 3.8 Apr 2026", dated
  2026-04-10), plos2025.bst (2025-08-18), plos_bibtex_sample.bib and plos_latex_template.pdf.
- SHA-256 of the zip: ea3a8a0fdbac77f95de47639541b09ef1583e059ace6783367490af9fa0b9a60

PLOS has no class or style file of its own: the template is LaTeX's article class with PLOS's
preamble. So the only file copied here is plos2025.bst (the PLOS reference style: the Vancouver
style from https://ctan.org/pkg/vancouver with DOIs, e-prints and hyperref links turned on).
journal.latex carries the template's preamble, title block and page layout as PLOS wrote them.

## Licence

plos2025.bst: LaTeX Project Public License 1.3 or later (stated in the file; author Folkert van
der Beek). The template .tex states no licence; PLOS publishes it for authors' use, and it asks
that none of its packages be removed.

## Changes

plos2025.bst is unmodified. In journal.latex, compared with plos_latex_template.tex:

- \DisableLigatures runs only under pdfLaTeX (PLOS's engine). microtype stops with an error when
  asked to do this under XeTeX, which prose's compile check uses.
- The packages pandoc's output needs are added in the template's "user-defined macros" section:
  longtable, booktabs, multirow, calc, etoolbox, pdflscape, and pandoc's \tightlist,
  \pandocbounded and \newcounter{none}.
- Citations: pandoc writes natbib commands (\citep, \citet...); they are mapped onto the
  template's cite package (\cite), so the template keeps its own citation package. \citet prints
  the number, like \citep, because plos2025.bst gives no author names.
- Figures: PLOS says "DO NOT INCLUDE GRAPHICS IN YOUR MANUSCRIPT"; figures are uploaded as
  separate files (the export keeps them in figures/). So each figure keeps only its caption, placed
  [!ht] after the paragraph where it appears, as the template's example does.
- Headings are unnumbered, as in the template (\section*).
- Title block: authors and affiliation numbers come from the document's details, and the
  corresponding author's e-mail address under the affiliations as the template's example gives it,
  "* correspondingauthor@institute.edu" (PLOS: "Include an email address for each corresponding
  author listed on the title page"). Several corresponding authors share the asterisk, so each
  e-mail is followed by its author's name: "* a@x.edu (Ana Lopez); s@x.edu (Sam Kerr)". Without
  an e-mail in Document Info the author is named, or a lone one gives "* Corresponding author".
  Keywords, which PLOS takes in its submission system rather than in the manuscript, are kept in
  an unprinted macro (\prosekeywords). An "Author summary" section is added when the document's metadata has an
  `author-summary` field.
- Submission: the template's own double-spacing switch (setspace). Line numbers are on in both
  versions, as in the template (from the main text to the references).
- References: \bibliographystyle{plos2025} sits with \bibliography (not in the preamble), so a
  document without references doesn't ask BibTeX for one.

As in PLOS's own template, the main text starts on a new page with 1-inch margins
(\newgeometry). The template keeps its footer offset for the 2.75-inch title-page margin, so on
later pages the footer rule starts at the page edge and the date falls off the page; PLOS's own
compiled template does the same, and it is left as PLOS has it.

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How PLOS Genetics names supplementary figures and tables, from its author guidelines (confirmed):
- https://journals.plos.org/plosgenetics/s/supporting-information

Read 2026-12-09. Each item "S1 Fig", "S1 Table" ("an "S" and number"), cited so; captions at the end of the manuscript. Its files: "a PDF file for "S2 Fig." must be named "S2_fig.pdf"" (prose names it S2_Fig: not changed).

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "S1 Fig" over its legend, "S1 Fig" in the text
- a table: "S1 Table" over its legend, "S1 Table" in the text
- Extended Data (another journal's): numbered with its supplementary figures and tables

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: ☯, ‡ (in the order the groups first appear in the author list), after the affiliation numbers and the corresponding author's *.
- Note: “These authors contributed equally to this work.” / “These authors also contributed equally to this work.”, before the correspondence line.
- Where the journal prints it: Under the affiliations, before the corresponding author's e-mail.
- LaTeX: the mark in `\textsuperscript{1\Yinyang}` (marvosym, which the template loads) and the notes as the template sets them, between the affiliations and the e-mail.
- Status: Stated.
- Words read: \Yinyang These authors contributed equally to this work. ... \ddag These authors also contributed equally to this work.
- Source: https://journals.plos.org/plosgenetics/s/file?id=1457/PLOS_latex_template.zip
- Read: 2026-12-09 (PLOS LaTeX template version 3.8, April 2026; printed so in 10.1371/journal.pgen.1011562)
- Note: PLOS's older sample title page (April 2021) gives ¶ and & instead; the template and the journal's print use ☯ and ‡.
