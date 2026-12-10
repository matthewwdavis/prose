# PNAS LaTeX template: where these files come from

PNAS's author guidelines (https://www.pnas.org/author-center/submitting-your-manuscript, section
"LaTeX") link the class, style and bibliography files directly, and point to PNAS's Overleaf
template for the main .tex file. pnas.org refuses automated downloads (HTTP 403 from its bot
check), so the files were taken from the Internet Archive's copies of those exact links. The file
names carry PNAS's upload stamp (1764608846380 = 1 December 2025), so the archived copies are the
files PNAS links.

| File | Source | Version |
|---|---|---|
| pnas-new.cls | https://www.pnas.org/pb-assets/authors/pnas-new-1764608846380.cls (archived 2026-07-03) | v1.47, 2025/11/01 |
| pnasresearcharticle.sty | https://www.pnas.org/pb-assets/authors/pnasresearcharticle-1764608846380.sty (archived 2026-07-03) | v1.3, 2018/05/06 |
| pnas-new.bst | https://www.pnas.org/pb-assets/authors/pnas-new-1764608845930.bst (archived 2026-07-03) | 2021 revision |
| jabbrv.sty, jabbrv-ltwa-all.ldf, jabbrv-ltwa-en.ldf | https://github.com/compholio/jabbrv, commit d3635bf (2024-03-08) | jabbrv 2024 |

The page layout in journal.latex (front matter commands, \abscontent, \Firstpage, keywords
separated by pipes) follows PNAS's Overleaf template "Template for preparing your research
report submission to PNAS using Overleaf (2025)",
https://www.overleaf.com/latex/templates/template-for-preparing-your-research-report-submission-to-pnas-using-overleaf-2025/whbdryzwztnd
(main file Research_report.tex, read from the gallery page's source view).

Not included: widetext.sty (also linked by PNAS; the class defines its own widetext and the
template doesn't load it), and PNAS_Logo.pdf, which the class draws in the page-1 header but which
ships only inside the Overleaf project (not downloadable without an Overleaf account). Without the
file, journal.latex puts the word "PNAS" in the logo's place; drop PNAS_Logo.pdf beside
manuscript.tex and the real logo is used.

jabbrv (journal-title abbreviations) is required by pnas-new.cls and called by pnas-new.bst
(\JournalTitle); PNAS's guidelines ask authors to use "the Automatic Journal Title Abbreviation
package provided in Overleaf" and to upload its .ldf files. It is not in TeX Live or CTAN, so it
comes from its author's repository (Erich Hoover), the source of the copy in PNAS's Overleaf
template.

## Licences

- pnas-new.cls: LaTeX Project Public License 1.3 or later (stated in the file). PNAS's Overleaf
  template, which bundles the style files, is listed under LPPL 1.3c.
- pnas-new.bst: derived from BibTeX's unsrt.bst under a different name, as unsrt.bst's copying
  terms require.
- jabbrv: LaTeX Project Public License 1.3c (stated in jabbrv.sty and the .ldf files).

## Changes

None of the files above is modified. Adjustments live in journal.latex:

- Under XeTeX (prose's compile check) the T1 font encoding is selected, so the class's Helvetica
  and Latin Modern fonts load as they do under pdfLaTeX (PNAS compiles with pdfLaTeX, where this
  line does nothing).
- The PNAS logo fallback described above (\patchcmd on \@maketitle, only when PNAS_Logo.pdf is
  missing).
- Page 1: the class expects the author to type \Endparasplit where page 1's wide column ends.
  journal.latex finds that point automatically (it measures the room left in the column at each
  paragraph and ends the column there) and also ends the column before a \clearpage, because the
  class's significance-statement column fails ("Not in outer par mode") when page 1 ends with a
  \clearpage.
- Floats met on page 1 wait until page 2; figures wider than a column use figure*, others figure;
  pandoc's longtables (which can't run in two-column mode) are set as page-wide table* floats in
  the class's table font.
- Headings unnumbered (as in PNAS articles); \citet prints the number, like \citep, because
  pnas-new.bst gives no author names.
- Submission: double spacing with setspace. The class prints PNAS's guide line numbers, so no
  line-number package is added.
- Standard version (added by prose's maintainer when checking the template): no DRAFT watermark
  (`\setboolean{displaywatermark}{false}`) and no margin line-number ruler (the class's
  `\PNAS@linecount…` head macros emptied, and page 1's header cleared after its `firststyle` runs), so it is a clean copy; the submission version keeps both,
  as PNAS's template prints them.

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How PNAS names supplementary figures and tables, from its author guidelines (partly confirmed):
- the Internet Archive's copy (2026-06-17) of https://www.pnas.org/author-center/submitting-your-manuscript

"Number supporting figures and tables starting with S1, S2, etc.", in one SI Appendix PDF. The text's "SI Appendix, Fig. S1" is from articles typeset in 2026; the legend's "Fig. S1" from the PNAS Overleaf SI template.

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "Fig. S1" over its legend, "SI Appendix, Fig. S1" in the text
- a table: "Table S1" over its legend, "SI Appendix, Table S1" in the text
- Extended Data (another journal's): numbered with its supplementary figures and tables

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: †, ‡, §, ¶ (in the order the groups first appear in the author list), after the affiliation numbers and the corresponding author's *.
- Note: “{initials} contributed equally to this work.”, before the correspondence line.
- Where the journal prints it: First-page notes, before the correspondence note (the class's \equalauthors).
- LaTeX: `\author[1,*,\ensuremath{\dagger}]` and the class's `\equalauthors`, which prints before the correspondence note.
- Status: Stated.
- Words read: \equalauthors{\textsuperscript{1}A.O.(Author One) contributed equally to this work with A.T. (Author Two) (remove if not applicable).}
- Source: https://www.overleaf.com/latex/templates/template-for-preparing-your-research-report-submission-to-pnas-using-overleaf-2025/whbdryzwztnd
- Read: 2026-12-09 (pnas.org refuses automated reading; its "How to Submit" snippet: "Use asterisks (*) to designate co-corresponding authors and numbered footnotes to indicate equal contributions.")
- Note: PNAS letters its affiliations and numbers these notes ("1K.S. and D.C.N. contributed equally to this work.", 10.1073/pnas.2409978122). prose's PNAS template numbers the affiliations and marks the corresponding author *, so the equal-contribution note takes a dagger, which can't be read as either.
