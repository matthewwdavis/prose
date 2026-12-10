# Science LaTeX template: where these files come from

Science's page "Preparing submissions using LaTeX"
(https://www.science.org/content/page/preparing-manuscripts-using-latex) offers one template for
all Science-family journals. In July 2024 it replaced the older scifile.tex / Science.bst
template with science_template.tex and the sciencemag.bst reference style (scicite.sty stayed).

- Files used: science_template.zip, "Version 1.0, last update July 2024":
  https://www.science.org/cms/asset/a0859e2c-a863-4034-bc03-9c4bdc239dfc/science_template.zip
  science.org refuses automated downloads (HTTP 403 from its bot check), so the zip was taken
  from the Internet Archive's copy of that exact link (archived 2026-07-02).
  SHA-256 of the zip: 39dab3753bcf02a63d342d27c5788fe56894715bdd41372da982bbbdace4e895
- Contents: readme.txt, science_template.tex (2024-07-29), science_template.pdf,
  science_template.bib, sciencemag.bst (2021), scicite.sty (2024-07-26), example figures.
- Copied here: scicite.sty and sciencemag.bst, unmodified.

**Version 1.1 (April 2026), checked 2026-11-16.** The page (read in a browser) links
"science_template_v1.1.zip – Version 1.1, updated April 2026"
(https://www.science.org/cms/asset/b7828fbf-d59a-4277-b199-753782283f9e/science_template_v1.1.zip),
which downloaded directly on 2026-11-16 (SHA-256
f537dfd890a0df91be3ccf43002ae82f5585c1328e02ac09965c71be64566726; readme "v1.1 ... Copyright (c) 2026",
change log: "minor updates to reflect current Science style and policy; clarified some instructions
and documentation"). Its scicite.sty (2024-07-26) and sciencemag.bst (2021) are byte for byte the
files here (the v1.0 ones), so nothing was replaced. Its science_template.tex differs from v1.0 only
in the instructions: affiliations without street addresses or postal codes, long tables (better as a
Data S1 file, else "Table 1 continued"), the software-in-small-capitals line removed, and the data
paragraph headed "Data, code and materials availability" (prose's heading follows Science's
instructions page, "Data, code, and materials availability"), with "No physical materials were
generated in this work." for papers without materials; and one added preamble comment (journal-name
shortcuts for BibTeX). The preamble's packages and settings are unchanged, so journal.latex carries
them as before.

Science has no class file: its template is LaTeX's article class with Science's preamble, which
journal.latex carries as Science wrote it, with the title block, abstract and reference section
laid out as in science_template.tex.

## Licence and terms

readme.txt: "Copyright (c) 2024 by the American Association for the Advancement of Science,
except as noted below. ... If you make any modifications to these files - including using the
template to write a manuscript - you must rename the file. Do not distribute modified versions
with the same file name." scicite.sty and sciencemag.bst are copied unchanged under their own
names; the exported manuscript is manuscript.tex.

- scicite.sty: contributed by Benny Siegert (2008), based on Donald Arseneau's cite.sty ("These
  macros may be freely transmitted, reproduced, or modified provided that this notice is left
  intact").
- sciencemag.bst: generated with custom-bib (Patrick W. Daly); LaTeX Project Public License.

## Changes

The two files are unmodified. In journal.latex, compared with science_template.tex:

- Science asks authors not to load packages beyond its template's, because its production
  converts the .tex file. pandoc's output can't do without a few: longtable, booktabs, array,
  multirow, calc (tables), etoolbox, pdflscape (landscape pages) and hyperref (links; loaded with
  hidelinks so the page looks the same). amssymb is not loaded: newtxmath already provides its
  symbols and clashes with it. Plus pandoc's \tightlist, \pandocbounded and \newcounter{none}.
- Citations: Science says to use \cite only. pandoc writes natbib commands (\citep, \citet...),
  so they are defined in terms of scicite's \cite and \citen; numbers print in italics in
  parentheses as Science sets them. \citet prints the number too (sciencemag.bst gives no author
  names). \@safe@activesfalse is defined (empty) because scicite.sty needs it for a citation with
  a note, \cite[p.~3]{key}, and only babel defines it otherwise; without it such a citation stops
  with "Undefined control sequence".
- Headings are unnumbered, as in the template; pandoc's top-level headings print as \section
  rather than the template's \subsection*.
- Figures and tables stay where the text places them (Science's template collects them at the
  end of the main text); \clearpage before the references, as in the template.
- Title block: authors with affiliation numbers, then each affiliation and "Corresponding
  author." (prose has no e-mail field), separated with \and as in the template.
- Submission: line numbers (lineno). The template is already 1.5-spaced, which Science calls
  double spacing, in both versions.
- Supplementary documents number figures, tables and equations S1, S2..., as in the
  template's supplement.
- Under XeTeX (prose's compile check) newtxtext loads its OpenType Times; under pdfLaTeX, which
  publishers use, it loads the Type 1 fonts as usual. No change was needed.

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How Science names supplementary figures and tables, from its author guidelines (confirmed):
- the Internet Archive's copy (2025-08-10) of https://www.science.org/content/page/instructions-preparing-initial-manuscript

The live page refuses automated reading. "numbered starting at 1, with the prefix "S"—e.g., fig. S1 (note the lowercase "f")", "table S1". The legend's own label in the Supplementary Materials file (Fig. S1, Table S1) isn't stated: inferred.

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "Fig. S1" over its legend, "fig. S1" in the text
- a table: "Table S1" over its legend, "table S1" in the text
- Extended Data (another journal's): numbered with its supplementary figures and tables

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: †, ‡, §, ¶ (in the order the groups first appear in the author list), after the affiliation numbers and the corresponding author's *.
- Note: “These authors contributed equally to this work.”, after the correspondence line.
- Where the journal prints it: Author notes at the end of the affiliations, after the corresponding author's.
- LaTeX: the mark in the author's superscript (`$^{1\ast\dagger}$`), the note after the corresponding author's in `\author{…}`, as the AAAS template sets them.
- Status: Stated.
- Words read: First~Author$^{1\ast\dagger}$ ... $^\dagger$These authors contributed equally to this work.
- Source: https://www.overleaf.com/latex/templates/latex-template-for-science-family-journals/kjytmmfyxthd
- Read: 2026-12-09 (science.org refuses automated reading; its instructions' snippet: no co-first or co-senior labels, the standard "These authors contributed equally to this work" instead; further notes take ‡, §, ¶, #)
