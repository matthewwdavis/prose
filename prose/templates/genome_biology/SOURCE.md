# Genome Biology (BMC): LaTeX template source

## Which template

Genome Biology is a BMC journal. BMC's journal pages have moved to Springer Nature Link, and the
journal's submission guidelines now say:

> You are encouraged to use the Springer Nature LaTeX template when preparing a submission.
> A PDF of your manuscript files will be compiled during submission using pdfLaTeX and TexLive 2021.

- Submission guidelines: https://link.springer.com/journal/13059/submission-guidelines
  (formerly genomebiology.biomedcentral.com/submission-guidelines, which now redirects there)
- The link they give for the template: https://www.springernature.com/gp/authors/campaigns/latex-author-support
  (the page says the template covers "Springer, Nature Portfolio, and BMC" journals)

BMC's older template (`bmcart.cls`, `bmc_article.tex`) is no longer offered by the guidelines;
copies of it survive only on third-party sites, so it is not used here.

The reference style comes from the Research article page,
https://link.springer.com/journal/13059/submission-guidelines/research: "Examples of the Vancouver
reference style are shown below", for example "Smith JJ. The world of science. Am J Sci.
1999;36:234-5." That is the template's Vancouver numbered style, `sn-vancouver-num`.

The same guidelines ask manuscripts to "Use double-line spacing" and "Include line and page
numbering": prose's submission option turns on the class's `referee` (double spacing) and
`lineno` (line numbers) options; sn-jnl numbers the pages in both modes.

## Download

- Springer Nature LaTeX template, journal article, "December 2024 version" (the package's own
  header: Version 3.1 December 2024)
- https://cms-resources.apps.public.k8s.springernature.io/springer-cms/rest/v1/content/18782940/data/v12
  (linked from https://www.springernature.com/gp/authors/campaigns/latex-author-support/see-where-our-services-will-take-you/18782940)
- Downloaded 2026-11-13; zip SHA-256 `812e76dcaa9c28dc1bff1fb6065d51729b67d4ea140552a05088317414a3ecae`

## Files copied

| File | From the zip | Version | SHA-256 |
|---|---|---|---|
| `sn-jnl.cls` | `sn-article-template/sn-jnl.cls` (identical to `templates/nature/sn-jnl.cls`) | Dec 2024 package | `36d0c3273a59d48dc6a9c7b080dfa1ec50dc10229d8751568d1f2e490ffa5ecc` |
| `sn-vancouver-num.bst` | `sn-article-template/bst/sn-vancouver-num.bst` | 2024/07/19 v1.1 | `7fa6df12ec8e8945c86958a50fb703d181522745adcf72bf95a86f3633540e8a` |

Both files are unchanged.

## Licence

- `sn-jnl.cls`: LaTeX Project Public License 1.3c (its header; generated with docstrip).
- `sn-vancouver-num.bst`: LaTeX Project Public License 1.3 or later (its header).
- The Springer Nature download page states no other licence terms.

## prose's own file

`journal.latex` is prose's pandoc template (modelled on `templates/nature/journal.latex`):
`\documentclass[pdflatex,sn-vancouver-num]{sn-jnl}`, plus `referee,lineno` for submission.
The `sn-vancouver-num` class option loads natbib (`numbers,sort&compress`, square brackets) and
sets `\bibliographystyle{sn-vancouver-num}` itself, so the template only writes
`\bibliography{...}`; a second `\bibliographystyle` would stop BibTeX. sn-jnl also loads hyperref
and geometry. No fontspec; nothing needed adapting for Tectonic (XeTeX).

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How Genome Biology names supplementary figures and tables, from its author guidelines (partly confirmed):
- https://link.springer.com/journal/13059/submission-guidelines/preparing-your-manuscript

Read 2026-12-09. Additional files "should be named "Additional file 1" and so on and should be referenced explicitly by file name". Labels inside a file aren't stated: articles typeset in 2026 cite "Additional file 1: Fig. S1".

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "Figure S1" over its legend, "Additional file 1: Fig. S1" in the text
- a table: "Table S1" over its legend, "Additional file 1: Table S1" in the text
- Extended Data (another journal's): numbered with its supplementary figures and tables

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: †, ‡, §, ¶ (in the order the groups first appear in the author list), after the affiliation numbers and the corresponding author's *.
- Note: “{names} contributed equally to this work.”, after the correspondence line.
- Where the journal prints it: A dagger after the affiliation numbers and the corresponding author's *; the note with the correspondence (Springer Nature LaTeX template: under the correspondence lines).
- LaTeX: the class's `\equalcont` after each author of the first group (its dagger, its note under the correspondence lines); a second group's mark and note added after it (`\proseequal`, `\proseequalnote`).
- Status: Not stated in the guidelines; taken from the journal's typeset articles.
- Words read: †Pinglu Zhang and Tong Zhou contributed equally to this work.
- Source: https://doi.org/10.1186/s13059-025-03881-3; https://doi.org/10.1186/s13059-025-03847-5
- Read: 2026-12-09 (the submission guidelines now redirect to link.springer.com, which refuses automated reading: no stated rule found)
- Note: Genome Biology prints the names in the note; a second group in print is marked with a dagger too, in a note of its own (prose gives it a double dagger, so the two are told apart).
