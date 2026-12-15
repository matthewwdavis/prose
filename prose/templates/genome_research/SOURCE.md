# Genome Research: LaTeX template source (provisional)

**Status: provisional.** Made 2026-11-13 without Genome Research's author guidelines.
genome.cshlp.org turns automated readers away with a sign-in check, so the guidelines couldn't be
read, and no publisher LaTeX class or bibliography style could be downloaded or confirmed to exist.
prose marks the template provisional (`"provisional": true` in `template.json`). The journal
chooser and the export message say so.

## What it is

- A plain manuscript on the standard `article` class: US Letter, 1 inch margins, 12 pt Times
  (`newtxtext`/`newtxmath`), unnumbered headings and bold "Figure 1." / "Table 1." captions. The
  Submission Version adds line numbers and double spacing, as in prose's other templates.
- The page, font and figure label come from prose's own data for the journal: mosaic's Genome
  Research entry (the shared journal table, `prose/_labapp/journals.py`: 84.5 mm column, 175 mm full width, 238 mm text
  depth) and `prose/journals.py`.
- **References** are written out by pandoc in the journal's style, not by BibTeX
  (`"citations": "csl"` in `template.json`). The style is `templates/csl/genome_research.csl`:
  the CSL project's "Cold Spring Harbor Laboratory Press" style, fetched by `tools/fetch_csl.py`.
  It gives citations as "(Smith 2020; Jones 2019)" and an alphabetical list ("Smith A. 2020. A
  made-up paper. Journal of Examples 12: 34–56."), the same as prose's pages and Word export.
  The zip still includes `references.bib`, in case the journal's production wants BibTeX.
- No files from the publisher: `template.json` lists none.

## Changes from a plain article

- `newtxtext` loads with `defaultsups`, so superscripts (affiliation numbers, footnote marks) are
  LaTeX's own. The font's superior figures don't come through under XeTeX, which prose's compile
  check uses.
- pandoc's own definitions for a written-out reference list (`CSLReferences`, `\citeproc`) are
  copied from pandoc 3.14's default LaTeX template.

## To check against the guidelines

Once the guidelines can be read (save
<https://genome.cshlp.org/site/misc/ifora.xhtml> and
<https://genome.cshlp.org/site/misc/ifora_mspreparation.xhtml> as PDFs):

- whether Genome Research offers a LaTeX class or BibTeX style of its own
- the title page: running title, keywords, corresponding author's details
- abstract length and form, section order and headings
- line numbering, spacing and font size for submission
- where figure legends and tables go (in the text or at the end)
- the reference format, against the CSL style used here

Then set `"provisional"` to false or remove it.

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How Genome Research names supplementary figures and tables, from its author guidelines (partly confirmed):
- the Internet Archive's copy (2025-11-04) of https://genome.cshlp.org/site/misc/ifora_mspreparation.xhtml

"citations and supplemental files themselves must be named as follows … Supplemental_Fig_S1.pdf, … Supplemental_Table_S1.xls"; the text's "Supplemental Fig. S1" from articles typeset in 2026. The legend's label isn't stated.

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "Supplemental Figure S1" over its legend, "Supplemental Fig. S1" in the text
- a table: "Supplemental Table S1" over its legend, "Supplemental Table S1" in the text
- Extended Data (another journal's): numbered with its supplementary figures and tables

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: a number continuing the affiliation numbers, with them (before the corresponding author's *).
- Note: “These authors contributed equally to this work.”, with the affiliations, before the correspondence line.
- Where the journal prints it: Numbered on from the affiliations, a note at the foot of the first column, before the corresponding authors' e-mails.
- LaTeX: the number among the author's affiliation numbers (authblk's `\author[1,3]`) and the note as `\affil[3]{…}` after the affiliations, before the correspondence lines.
- Status: Not stated in the guidelines; taken from the journal's typeset articles.
- Words read: 7These authors contributed equally to this work.
- Source: https://doi.org/10.1101/gr.281473.125; https://doi.org/10.1101/gr.281732.125
- Read: 2026-12-09 (the instructions, https://genome.cshlp.org/site/misc/ifora.xhtml, need a login: no stated rule found)
- Note: A second group takes the next number (10.1101/gr.281888.126).
