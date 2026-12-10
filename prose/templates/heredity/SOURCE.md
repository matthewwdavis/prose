# Heredity (Springer Nature): LaTeX template source

## Which template

Heredity's Guide to Authors (https://www.nature.com/hdy/authors-and-referees/gta) says only that
"Article files should be submitted in either Word or LaTex format"; it names no LaTeX template.
Heredity is a Springer Nature journal, so this uses Springer Nature's own LaTeX template (the
`sn-jnl` class prose already ships for Nature, `templates/nature/sn-jnl.cls`), with the reference
style the Guide to Authors asks for.

## Reference style, from the Guide to Authors

- In the text: "indicated chronologically in the text by the surnames of the authors with the year
  of publication", e.g. "(Thompson 1990)", "Becker and Seligman (1996)", "(Abbott 1991; Barakat et
  al. 1995a, b; Kelso and Smith 1998)". No comma between author and year.
- The list: "alphabetized by the last name/s of the first author of each work"; "All authors should
  be listed for papers with up to six authors; for papers with more than six authors, the first six
  only should be listed, followed by et al."
- Examples: "Gamelin FX, Baquet G, Berthoin S, Thevenet D, Nourry C, Nottin S et al. (2009) Effect
  of high intensity intermittent training on heart rate variability in prepubescent children. Eur J
  Appl Physiol 105:731-738"; "South J, Blass B (2001) The future of modern genomics. Blackwell,
  London"; "Brown B, Aaron M (2001) The politics of nature. In: Smith J (ed) The rise of modern
  genomics, 3rd edn. Wiley, New York, pp 230- 257".

That is Springer Nature's basic author-year style, `sn-basic.bst`, except that `sn-basic.bst` lists
three authors before "et al" and writes "p" before a chapter's page range. So the package uses
`sn-basic-heredity.bst`, a renamed copy with only those points changed (below).

## Download

- Springer Nature LaTeX template, journal article, "December 2024 version" (the package's own
  header: Version 3.1 December 2024), from
  https://www.springernature.com/gp/authors/campaigns/latex-author-support
- https://cms-resources.apps.public.k8s.springernature.io/springer-cms/rest/v1/content/18782940/data/v12
- Downloaded 2026-11-13; zip SHA-256 `812e76dcaa9c28dc1bff1fb6065d51729b67d4ea140552a05088317414a3ecae`

## Files

| File | Source | SHA-256 |
|---|---|---|
| `sn-jnl.cls` | `sn-article-template/sn-jnl.cls`, unchanged (identical to `templates/nature/sn-jnl.cls`) | `36d0c3273a59d48dc6a9c7b080dfa1ec50dc10229d8751568d1f2e490ffa5ecc` |
| `sn-basic-heredity.bst` | `sn-article-template/bst/sn-basic.bst` [2024/07/19 v1.1], changed as below | |
| `sn-basic.bst` | the unchanged original, kept here for reference only (not in `template.json`, so not copied into packages) | `4b368414cc5593169907933b417aacfdb0ce905866a39bdf55d21aad65e9d46c` |

Changes in `sn-basic-heredity.bst` (also listed in its header):

1. `format.names` lists up to six authors (was three), then "et al." with no comma before it
   (was ", et al").
2. `refbbl.etal` is "et~al." (was "et~al").
3. `bbl.incoll.pages` is "pp" (was "p"), so a chapter's page range reads "pp 230–257".
4. The file's name and its `identify.basic.version` string, so it doesn't pass for the original.

Everything else, including the sort order (first author, then year for works with three or more
authors), is `sn-basic.bst` unchanged.

## Licence

- `sn-jnl.cls`: LaTeX Project Public License 1.3c (its header; generated with docstrip).
- `sn-basic.bst`: LaTeX Project Public License, version 1 or any later version (its header). The
  modified copy carries a new file name and a notice of the changes, as the LPPL asks.
- The Springer Nature download page states no other licence terms.

## prose's own file

`journal.latex` is prose's pandoc template (modelled on `templates/nature/journal.latex`):

- `\documentclass[pdflatex]{sn-jnl}` with no reference-style class option. The template sets up
  natbib the way sn-jnl's `sn-basic` option does (`authoryear`, `\setcitestyle{aysep={}}`,
  `\bibsep` 1em, the same `\bibfont`), so that it can name `\bibliographystyle{sn-basic-heredity}`
  at the end (the class option would name `sn-basic`, and two `\bibliographystyle`s stop BibTeX).
  sn-jnl loads hyperref and geometry itself.
- Submission, following the Guide to Authors: `referee` (double spacing) and `lineno` (line
  numbers, continuous across pages; sn-jnl also numbers the pages), `\geometry{margin=4cm}` ("all
  margins at least 4 cm"; geometry notes in the log that the class's text width and height are
  ignored), and the abstract on a page of its own ("provided on a separate page in the file"),
  printed with sn-jnl's own `\printabstract`/`\printkeywords` after the title page. The first page of
  the main text holds no floats (`\suppressfloats`), as sn-jnl's `\maketitle` does for page 1.
- No fontspec; nothing needed adapting for Tectonic (XeTeX).

## Still not as the Guide asks

These come from prose's export rather than the template:

- The Guide wants figures and tables uploaded as separate files (tables editable, e.g. Excel), and
  figure legends on a page after the references; prose's package places them in the text.
- The title page should give the corresponding author's e-mail and the main-text word count; prose's
  document info has no e-mail or word count to print. Heredity uses subject terms on the submission
  form, not keywords; any keywords in the document are printed under the abstract.
- natbib keeps citations in the order they are written; Heredity lists them chronologically within
  the brackets.

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How Heredity names supplementary figures and tables, from its author guidelines (unconfirmed):
- https://www.nature.com/hdy/authors-and-referees/gta

Read 2026-12-09: no labels given ("submit supplementary figures, small tables and text as a single combined PDF document"). Its articles mix "Supplementary Fig. 1", "Fig. S1" and "Table S1"; prose uses the Nature family's "Supplementary Fig. 1".

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "Supplementary Figure 1" over its legend, "Supplementary Fig. 1" in the text
- a table: "Supplementary Table 1" over its legend, "Supplementary Table 1" in the text
- Extended Data (another journal's): numbered with its supplementary figures and tables

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: †, ‡, §, ¶ (in the order the groups first appear in the author list), after the affiliation numbers and the corresponding author's *.
- Note: “These authors contributed equally to this work.”, after the correspondence line.
- Where the journal prints it: Springer Nature LaTeX template (sn-jnl): a dagger after the affiliation numbers and the corresponding author's *, the note under the correspondence lines.
- Limit: Nature Portfolio journals mark one set of co-authors who contributed equally, and one set who jointly supervised the work (Check for Submission warns past it).
- LaTeX: the class's `\equalcont` after each author of the first group (its dagger, its note under the correspondence lines); a second group's mark and note added after it (`\proseequal`, `\proseequalnote`).
- Status: Stated.
- Words read: Nature Portfolio journals allow one set of co-authors to be specified as having contributed equally to the work and one set of co-authors to be specified as having jointly supervised the work.
- Source: https://www.nature.com/documents/Author_FAQs.pdf; https://www.overleaf.com/latex/templates/springer-nature-latex-template/myxmhdsbzkyd
- Read: 2026-12-09 (Heredity's own guide refuses automated reading; its snippet, an older Nature-family wording, says an asterisk "immediately under the address list", which isn't what the journal prints)
- Note: Typeset, Heredity numbers the note on from the affiliations and names the authors ("These authors contributed equally: A, B.", 10.1038/s41437-025-00793-7).
