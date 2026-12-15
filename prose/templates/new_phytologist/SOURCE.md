# New Phytologist: LaTeX template source

**Not in prose since 2026-11-14:** `USG.cls` and `WileyNJD-Harvard.bst`. Their publisher keeps the rights to them, so prose
fetches them on each computer the first time a LaTeX export needs them (`template.json` "fetch";
`prose/templatefiles.py`) and keeps them in its settings folder. The notes below say where they
come from and which copies prose was made with (their SHA-256 is in `template.json`).

**Wiley revised its package on 18 Nov 2026.** prose takes either version (the journal file's
`latex.fetch`: `files` holds the 18 Nov copies, `earlier` the 13 Nov ones), so a computer that
got the earlier package keeps using it and a new download works too. prose corrects Wiley's
Chicago reference style, in either version, as it installs it (below: prose's correction to
wileyNJD-Chicago.bst).

New Phytologist (Wiley, for the New Phytologist Foundation) has no LaTeX template of its own. These
files are Wiley's official LaTeX authoring template for its journals, "Wiley's PDF design", the
successor of the NJD (New Journal Design) template: Wiley's NJD page
(https://authors.wiley.com/author-resources/Journal-Authors/Prepare/new-journal-design.html)
now redirects to the page below, and the old NJD download (WileyNJDv5_Template.zip) now serves
the same package. The files are the same as in templates/plant_journal/.

## Downloads

1. **Wiley's PDF design LaTeX template** (USG.cls, NJDnatbib.sty, lettersp.sty)
   - Page: https://authors.wiley.com/author-resources/Journal-Authors/Prepare/latex-template.html
   - File: https://authors.wiley.com/asset/WileyDesign.zip, downloaded 2026-11-13
     (Last-Modified 13 Nov 2026, 7,515,850 bytes, SHA-256
     afda236027a0d02837e720014f4fee60e58e25c0595927842beb53c1df75fd98)
   - USG.cls: `\ProvidesClass{USG}[2024/05/07 v6.0 ...]`, file dated 2025-06-04
   - The package's guide, "Author-guidelines for LaTex Template_Wiley (2026).pdf", says to
     compile with XeLaTeX (for its STIX fonts) or, failing that, the default compiler with Times.
     The class itself loads the Type 1 STIX Two fonts (`stix2`, T1), which pdfLaTeX can use.
2. **Wiley's PDF design LaTeX template, revised** (USG.cls, wileyNJD-Chicago.bst; NJDnatbib.sty
   and LETTERSP.STY unchanged)
   - File: the same address, downloaded 2026-11-18 (Last-Modified 18 Nov 2026 16:53 GMT,
     8,470,446 bytes, SHA-256 23c66ffb5491b0a228e47b7cf2f5247d878c71cdf7bcfb27913ebc376c765935;
     its folder is "OD-TwoColumn (Nov 2026)/Wiley Standard PDF Layout/"). Earlier the same day
     (13:23 GMT) Wiley's site gave a package with the same USG.cls.
   - USG.cls still says `[2024/05/07 v6.0 ...]`. What changed: the first page's footer is raised
     12 pt and grows upward with new `\abbr`, `\contributed` and `\dedicated` notes, the first page's
     text is shortened by as much (`\enlargethispage`), and the footer now prints the article's DOI
     (`\thearticledoi`), which stops LaTeX when there is none; journal.latex supplies an empty one.
   - wileyNJD-Chicago.bst: Wiley declared the names its author-and-year code uses (it didn't run
     before) and fixed a few reference-list details (a space before the volume, an edited book's
     title). Its citations still have no year: prose's correction below.
3. **WileyNJD-Harvard.bst**, Wiley's Harvard reference style
   - The current package ships only a Chicago style, but its class's `HARVARD` option calls
     `\bibliographystyle{WileyNJD-Harvard}`. The file comes from Wiley's previous official
     package, https://authorservices.wiley.com/asset/WileyNJDv5_Template.zip (Last-Modified
     4 Aug 2025), through the Internet Archive's copy of 5 Aug 2025:
     https://web.archive.org/web/20250805190040/https://authorservices.wiley.com/asset/WileyNJDv5_Template.zip
     (SHA-256 of the zip e9f13125ebdaee974d2362ab83198f0d286d571231ab13d2a2803bd334dece9b)
   - File `wileyNJD-Harvard.bst`, dated 2022-05-19

## Files (SHA-256)

| File | From | SHA-256 |
|---|---|---|
| USG.cls | WileyDesign.zip of 13 Nov 2026, Optimal-Design-layout/USG.cls | b9aa4b5d43c6c444f2876000952fa03439972c8e573d67212123647cbbfa4e08 |
| USG.cls | WileyDesign.zip of 18 Nov 2026 | 06e6d2c41235149b9de475dd283a844f04c7e4aa272e9f109663054f7ecb07a9 |
| wileyNJD-Chicago.bst | WileyDesign.zip of 13 Nov 2026 | f67a18cea10d2cea2638dad908bac342c7d718bf4dbfa9d08f1e702f61023e51 |
| wileyNJD-Chicago.bst | the 13 Nov copy with prose's correction | 5b6315d8dce681a22d1f454dd7a6266d24679a5a8f51c8c7074e362feb822a7b |
| wileyNJD-Chicago.bst | WileyDesign.zip of 18 Nov 2026 | cb16d5063cd779de0cd6e582ea64fa5dccfe5797621f5424176deba0863723f3 |
| wileyNJD-Chicago.bst | the 18 Nov copy with prose's correction | 82029b77ede77152943edab938b10ba3adb217cce11d8a174c1f8666f70cd8bc |
| NJDnatbib.sty | WileyDesign.zip, Optimal-Design-layout/NJDnatbib.sty | 9e0864b9f0536111ead3c7766ef8921ac58dfc9c7d3c6afcf3e23f6cdf53671a |
| lettersp.sty | WileyDesign.zip, Optimal-Design-layout/LETTERSP.STY | 3db37a74418493a74cb4d50a90c72b9402a3d29f3625fc82a5a3f114fd4c9145 |
| WileyNJD-Harvard.bst | WileyNJDv5_Template.zip, wileyNJD-Harvard.bst | 011fa77306816e3779f356a328f73d3952aba3c0919e11bb815836ac15287968 |

Not copied: the sample article and its images, the STIX OpenType fonts (only for XeLaTeX with
fontspec), copies of standard TeX Live packages (algorithm, algorithmicx, amssymb, appendix,
natbib), and NJDapacite.sty and mla.sty (for the APA and MLA options). wileyNJD-Chicago.bst (the
`CHICAGO` option) is fetched like USG.cls and used when Wiley's Harvard style isn't on the computer.

## prose's correction to wileyNJD-Chicago.bst

**In short:** with Wiley's Chicago style, citations in the LaTeX PDF printed "(Smith, Smith; Jones,
Jones)" instead of "(Smith, 2020; Jones, 2019)", and the reference list came out in the order the
references are cited, not by author. prose corrects its own copy of the file so both are right. The
Typeset Pages PDF and Word export never used this file and were never affected.

**Why:** Wiley's file serves two of the class's options: `ASNA` (numbered citations, the option
Wiley's own sample article uses) and `CHICAGO` (author and year, the one prose uses when Wiley's
Harvard style isn't there). Its author-and-year part was put together from two older styles and
lost a step: it writes each reference's label for natbib as
`\citeauthoryear{full names}{short names}{year}` but never fills in the year (`sort.year`, which
the older Chicago style set in its `reverse.pass`, is set nowhere), so the label is
`\citeauthoryear{Smith}{Smith}{}` and natbib prints the name where the year goes. Its last sort
re-orders the list by a running number (citation order), which suits the numbered option only.
This is the same in both of Wiley's 2026 packages (Wiley's own sample's .bbl, made with the 18
Nov copy, has `\citeauthoryear{Hoch}{Hoch}{}` too): it isn't a changed option or a different
`\bibliographystyle`, and no setting in the class or journal.latex brings the year back, so the
file itself is corrected. (Until now prose looked right on a computer that had Wiley's Harvard
style, which prose prefers and which labels its references correctly.)

**What prose changes** (the journal file's `latex.fetch.corrections`: each change, the checksum it
is made on and the one it gives; every line prose adds says "% prose:"):

- `reverse.pass`: one line, `year field.or.null purify$ #-1 #4 substring$ extra.label * 'sort.year :=`,
  the year with its "a", "b" when one author has two papers in a year.
- `bib.sort.order`: Wiley's `sort.label 'sort.key$ :=` replaced by `skip$`, so the list stays in
  the author-and-year order the first sort gave.
- The 13 Nov copy only: its author-and-year code didn't run at all (BibTeX: "label is an unknown
  function", "short.list is an unknown function", "calc.label is already a ... function name").
  prose declares `label` and `short.list` and renames the second `calc.label` to `calc.sort.label`,
  as Wiley's 18 Nov copy does. Its other reference-list slips (no space before the volume) are
  left as Wiley's 13 Nov file has them.

prose makes the change when it installs the files (and again to the copy a LaTeX export takes
along, for files installed before), only to a copy whose checksum is one of the two above; any other
copy is used as Wiley gave it, and prose says so. Checked with Tectonic on prose's sample against
both versions: "(Smith, 2020; Jones, 2019)", "(Lee, 2020a,b)", "(Brown et al., 2018)", "Black and Gray
(2017)", references by author.

## Licence

- USG.cls and WileyNJD-Harvard.bst: "This file is copyright by Wiley. All rights reserved."
  Wiley provides them for authors preparing manuscripts for its journals.
- NJDnatbib.sty: Wiley's renamed copy of natbib 8.31b (Patrick W. Daly), LaTeX Project Public
  License.
- lettersp.sty: Philip Taylor's letterspacing macros, "may be freely distributed provided that no
  changes whatsoever are made to its contents".

## Changes

The files prose keeps here are unchanged (prose's correction to Wiley's fetched Chicago style is
above). Two are renamed so they are found on case-sensitive file
systems: LETTERSP.STY to lettersp.sty (the class loads `lettersp`) and wileyNJD-Harvard.bst to
WileyNJD-Harvard.bst (the class calls `WileyNJD-Harvard`).

journal.latex uses the class with the `HARVARD` option (New Phytologist's guidelines: "New
Phytologist follows the Harvard reference system, i.e. Author (date)"), in one column, with
`doublespace` and lineno line numbers for the submission version, and adapts it for a
manuscript and for XeTeX (prose's check compiles with Tectonic):

- `\normalem`: ulem, loaded by the class without `[normalem]`, would underline `\emph`.
- The title block's Wiley logo, the sample journal's banner (Allergy) and an open-access badge,
  EPS pictures that XeTeX can't place and that belong to published articles, are patched out.
- The first page's footer (published volume, pages and DOI) shows the page number instead, as the
  other pages do; history dates ("Received: Added at production") are left out.
- The class puts a bar after every affiliation but the fourth (its sample has four); patched to
  after all but the last.
- The class's quote environment ends with `\end list`, a typo for `\endlist` that stops LaTeX.
- `\@abstract` starts empty: the title block fails without an abstract.
- Citations as the journal gives them, "(Smith, 2020; Jones et al., 2019)" (`\bibpunct`), not
  Wiley's Harvard "(Smith 2020, Jones et al. 2019)".
- Abstract headed "Summary", the journal's name for it; corresponding authors are on the
  class's Correspondence line, each name with its e-mail address, "Name (\email{...}) | Name
  (\email{...})" as Wiley's sample gives `\corres`.

## Known differences

- Where Wiley's Chicago style is used (no Harvard style on the computer), its reference list
  keeps slips of Wiley's own that prose leaves as they are: a full stop on its own after an
  article's title (18 Nov copy), a doubled comma before "and" with three or more authors, and no
  space before the volume (13 Nov copy). Wiley's typesetters restyle references after acceptance.
- New Phytologist's reference list reads "Smith A, Jones B. 2020. Title. Journal 12: 34–56.";
  Wiley's Harvard style gives "Smith, A. & Jones, B. (2020) Title. Journal, 12, 34–56.", and a book
  with no place prints ": Publisher". Wiley's typesetters restyle references after acceptance.
- Captions read "FIGURE 1 |" (the journal writes "Fig. 1"), the page is 210 x 276 mm and sections
  are numbered: Wiley's PDF design, as the template gives it.
- The class's "page x of N" counts the pages before LaTeX puts out figures held to the end,
  so N can be short.

The journal's guidelines (https://nph.onlinelibrary.wiley.com/hub/journal/14698137/about/author-guidelines,
read through the Internet Archive's copy of 18 Apr 2025 because Wiley Online Library refuses
automated requests) say LaTeX files can be uploaded but ScholarOne won't convert them: staff and
reviewers can open them only if they have the software.

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How New Phytologist names supplementary figures and tables, from its author guidelines (confirmed):
- the Internet Archive's copy (2025-04-18) of https://nph.onlinelibrary.wiley.com/hub/journal/14698137/about/author-guidelines

"SI must be referred to in the main text in the following format: Supporting Information Fig. S1, Table S1 … and cited in order numerically by type (Fig. S1, Fig. S2, etc.)"; a one-sentence legend for each after the References. The legend's "Fig. S1" is inferred.

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "Fig. S1" over its legend, "Fig. S1" in the text
- a table: "Table S1" over its legend, "Table S1" in the text
- Extended Data (another journal's): numbered with its supplementary figures and tables

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: †, ‡, §, ¶ (in the order the groups first appear in the author list), after the affiliation numbers and the corresponding author's *.
- Note: “These authors contributed equally to this work.”, after the correspondence line.
- Where the journal prints it: A footnote on the first page; the mark straight after the affiliation numbers.
- LaTeX: the mark added to the class's author line after the affiliation numbers; the notes under the Correspondence line (Wiley's `\contributed` first-page note if the class no longer has that line).
- Status: Not stated in the guidelines; taken from the journal's typeset articles.
- Words read: *These authors contributed equally to this work.
- Source: https://nph.onlinelibrary.wiley.com/pb-assets/hub-assets/nph/SubmissionGuideForAuthors-1507893053137.pdf; https://doi.org/10.1111/nph.71238
- Read: 2026-12-09 (the 2013 guide read in full; the current guidelines refuse automated reading and say nothing on it in their snippets)
- Note: New Phytologist marks the first group * and a second † (10.1111/nph.71238), as its corresponding authors have no mark (an "Author for correspondence" box). prose marks the corresponding author *, so the groups take † and ‡.
