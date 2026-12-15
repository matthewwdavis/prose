# bioRxiv (in house): source

An in-house template, not a publisher's: prose's own layout for preprints posted to bioRxiv (two
columns, its own legends and figure sizes). It started from a manuscript template saved as Word
("Manuscript template.docx", 2026-11-13) and was rebuilt for prose. `house.json` describes it; the
files here are made from it.

## The layout

- **Page and text:** US Letter, 0.75 in margins all round; Arial 11 pt, justified, 1.15 line
  spacing.
- **Headings:** Heading 1 bold, dark blue (#1C4587), 14 pt, 20 pt above and 6 pt below.
  Heading 2 bold, 14 pt. Heading 3 bold, 11 pt. Title 26 pt, regular, left-aligned. All
  unnumbered.
- **Running head and page numbers:** "Author et al. Short Title" at the top left on every page.
  Page numbers at the bottom left. In prose
  the running head is the first author in Document Info (with "et al." when there are more) and
  Document Info's Short title (Layout ▸ Document Info, or double-click the running head on the
  typeset pages); without a Short title, the title's first six words. Document Info's "Whole
  running head" replaces both. The starter document has a line saying so, to delete.
- **Figures:** legends begin "Figure 1." in bold, in 10 pt Helvetica (the template's own note).
  Figures sit in the text and again together under Figures at the end. References to figures
  in the text are bold, as in "(**Figure 1**)" (one of the template's comments).
- **Sections:** the starter document (`starter.md`, File ▸ New with this template) has the
  template's title block and headings, from Abstract, Short summary and Graphical abstract
  through References. It also has the template's boilerplate (acknowledgments, data and code
  availability). Short hints replace the lorem ipsum. All of it is ordinary text, to edit or
  delete. The Author contributions are a CRediT block (since 2026-12-06): the template's 14 roles
  as tick boxes for each author, printed as the template lists them, by role with initials
  ("Conceptualization: M.W.D., A.B."); until then they were the roles typed one a line. (Until 2026-11-16 it had a page break after the front matter;
  the template's Word file has none, its two columns start on the first page.)
- **Columns (Layout ▸ Columns in Word):** the Word file has four sections:
  1. One column: the title, authors, affiliations, Abstract, Short summary, Graphical abstract
     and the "Introduction" heading (its paragraph ends the section).
  2. Two columns, on the same page ("Continuous" section break): each 3.375 in wide, 0.25 in
     apart, from the Introduction's text through Author contributions.
  3. One column, after a page break: Figures, Tables, the supplemental figures and tables, and
     the References heading.
  4. One column: the reference list.

  prose does the same in Typeset Pages, the PDF, the LaTeX package and Word (`house.json`
  `look.columns`: from the `introduction` section to `author_contributions`). It goes by the kind
  of section, so differently named headings get columns too: from the first section after the
  front matter to the last statement before Figures (or Tables, Supplemental Materials,
  References). The References heading and list share one section, as they look the same.
  - **Figures and tables:** one at most a column wide (3.375 in, 85.7 mm, with 0.5 mm for
    rounding) sits in its column. A wider one, of any width, goes across both columns at the top
    or bottom of a page, with its legend, as the template's 7 in example figure does. Word gives
    it a one-column section of its own. The figure widths "one column" (85.7 mm) and "full width"
    (177.8 mm) come from the table mosaic shares (labapp `journals.py`, "bioRxiv"; `house.json`
    `"mosaic": "bioRxiv"`).
  - **The Introduction heading** sits at the top of the first column on prose's pages and in
    LaTeX. In Word it ends the one-column section, as in the template. Both look the same.
  - **The end starts a new page,** as the template's page break before Figures has it.

## Choices made with Matthew (2026-11-13)

- **Citations:** Nature's style (numbered, superscript), not the template's APA examples.
- **Figures:** in the text and again at the end. A figure placed under Figures appears only
  there.

## Choices made with Matthew (2026-11-16)

- **Two columns** exactly where the template has them (Introduction through Author contributions),
  on the same page as the front matter. Front matter and the end stay one column.
- **Figures and tables:** one column wide in a column, wider across both at a page's top or bottom.
  The figures repeated under Figures stay full width.
- **Line numbers** in Submission Version: per column.
- **Latin phrases** (in vitro, in vivo, in situ, de novo, in silico…) in italics: as you type, on a
  switch to this template and from Check for Submission (house.json `house_style`). The original
  template doesn't say; this is Matthew's choice. Other house-style rules are left as typed.

## Choices made with Matthew (2026-11-16, figure sizes)

- **Any figure size that fits a US Letter page** ("so that there is more flexibility since it is
  bioRxiv"): any width up to the text width, 7 in (177.8 mm), and any height up to the text
  height, 9.5 in (241.3 mm), legend aside. No fixed widths: one column (3.375 in) and full width
  (7 in) are presets. The original template doesn't say; bioRxiv itself sets no figure sizes.
- **Up to 180 mm wide**, a Nature double-column figure, which he has posted to bioRxiv before.
  A figure wider than the text width, or taller than the text height, is printed scaled down to
  fit the text area in the pages, PDF, LaTeX and Word (`house.json` `"figure_fit_text": true`;
  prose.lua `FIG_FIT`). Check for Submission warns only past 180 mm or 9.5 in.
- **Panel letters lower case**, as he has posted them: legends "(**a**)", the template's
  brackets and bold letter kept, as New Phytologist and The Plant Journal bracket theirs;
  references "Fig. 2b" in Nature's way (`journals.py` `FIGURE_REFS["biorxiv_monroe"]`), so
  references now read "Fig. 1" where the template's comment had "Figure 1"; mosaic's bioRxiv
  labels bold lower-case a, b, c in 8 pt Helvetica, the look his figures already have.

## Files

| File | What it is |
|---|---|
| `house.json` | the template's settings for prose: page, styles, look, starter, Word reference |
| `journal.latex` | the LaTeX version (article class; Helvetica stands in for Arial) |
| `template.json` | the files the LaTeX package carries; references written out in Nature's style (CSL) |
| `reference.docx` | the template's styles, page setup, running head and footer, and its sections (one column, two columns, one column), for Word export (body text, example pictures and comments removed; rebuilt by `tools/make_biorxiv_reference.py` from the template's Word file) |
| `starter.md` | the starter document |

No logo: the original template had bioRxiv's logo in its first page's running head, but the logo
belongs to Cold Spring Harbor Laboratory, so prose doesn't carry it (taken out of the pages, the
LaTeX and `reference.docx` on 2026-11-30; `tools/make_biorxiv_reference.py` leaves pictures out of
the running heads).

## Choices made with Matthew (2026-11-22)

- **Paragraph indents:** under each heading the first paragraph flush, every later one with a
  first-line indent of one tab (0.5 in, `look` `"paragraph-indent-mm": 12.7`), on screen, on the
  pages, in the PDF, LaTeX and Word (Word: First Paragraph and Body Text styles). Paragraphs are
  counted from the heading whatever comes between them, as a typed tab would be.
- **Authors before the abstract:** the author block always straight under the title, the abstract
  after it, whether the abstract is a section or in the abstract box.

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: †, ‡, §, ¶ (in the order the groups first appear in the author list), after the affiliation numbers and the corresponding author's *.
- Note: “These authors contributed equally to this work.”, after the correspondence line.
- Where the journal prints it: Under the affiliations, after the correspondence line (the General template's).
- LaTeX: the author lines are text (the author block made from Document Info); the marks are set as LaTeX's own symbols (`newunicodechar`).
- Status: The journal has no rule of its own.
- Source: https://www.biorxiv.org/submit-a-manuscript; https://www.biorxiv.org/about/FAQ
- Read: 2026-12-09 (snippet: the pages refuse automated reading; bioRxiv asks for no particular format, and its posting has no equal-contribution field)
- Note: No rule: preprints mark it as the authors choose (eight from 2026: * in six, † and # once each). prose's bioRxiv template marks the corresponding author *, so the General template's dagger.
