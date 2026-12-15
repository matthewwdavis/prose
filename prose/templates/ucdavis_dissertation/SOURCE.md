# UC Davis Dissertation (PhD): source

A doctoral dissertation for UC Davis, set to Graduate Studies' formatting rules as the
`ucdavisthesis` LaTeX class gives them. Graduate Studies has no official template of its own: the
format is the student's responsibility. Its "Preparing and Filing Your Thesis or Dissertation"
page links a sample title page and a title page template, but it blocks automated reading, so the
rules here come from the class and still need checking against the current pages (below).

## The class

- **`ucdavisthesis`**, version 1.3 (2016-04-23), by Ryan Scott, under the LaTeX Project Public
  License 1.2 or later. On CTAN (https://ctan.org/pkg/ucdavisthesis), and part of TeX Live,
  Overleaf and Tectonic, so the LaTeX export uses the class itself rather than a copy.
- **Rules basis:** the formatting rules quoted in the class's example dissertation (its Chapter 1),
  which match the class's own settings:
  - Margins of one inch on every side; the page number may sit outside them. This applies to
    figures, tables and appendices too. (Older versions of the example asked for 1.5 inches on
    the left, for binding. Filing is now electronic, and the 2016 text says one inch all round.)
  - Double spacing, except where single spacing is usual: footnotes, indented quotations,
    tables and the bibliography.
  - Preliminary pages numbered i, ii, iii… centred at the bottom, starting with the title page,
    which is always "i". The copyright page is neither numbered nor counted.
  - The text numbered 1, 2, 3… from Chapter 1 (or the Introduction), centred at the bottom, with
    no renumbering and no blank pages.
  - One font and size throughout the text, between 10 and 13 points, with every font embedded.
    The class sets headings larger than the text, so the rule is read as being about the text.
  - Two title pages: one signed by every committee member, and the unsigned one that starts
    the PDF you file, with typed names under blank signature lines.

## What prose makes from it

- **Front matter, in the class's order:** title page (i), copyright page (not counted),
  dedication, Contents, List of Figures, List of Tables, Abstract (with the title above it),
  Acknowledgments. The lists and the abstract are listed in the Contents, as the class lists
  them. A list with nothing in it is left out, as the class's `nofigureslist` and `notableslist`
  options would leave it out, because a page with only a heading would count as a blank page.
- **Chapters:** each starts a new page under "Chapter N". Figures, tables and equations are
  numbered by chapter (Figure 2.3), and each chapter ends with its own reference list.
- **Details:** Document Info asks for the dissertation's details (name, earlier degrees, major,
  degree, month and year, committee with its chair, copyright page on or off) and fills the title
  page from them.
- **The PDF to file:** prose's own PDF is tagged and meets PDF/UA-1 when every figure has alt
  text (click "add alt text" under a figure). Students must certify that the PDF they file meets
  the accessibility requirements. Typst can't yet put a PDF figure into a PDF/UA file, so figures
  that are PDFs go in as 600 dpi pictures. Without alt text the export is still a tagged PDF, and
  the export panel says which figures need it.
- **LaTeX:** the class with its own preliminary pages, made by `\makeintropages`. It compiles
  with Tectonic as a check.
- **Word:** the same title and copyright pages, dedication, contents and chapters, for drafts to
  share. Its page numbers run 1, 2, 3 from the title page, without the roman preliminary pages.

## Choices made (2026-11-13)

- One document with the chapters inside it, not one file per chapter.
- Numbering by chapter: Figure 2.3, Table 2.1, equation (2.4).
- References at the end of each chapter.
- The PDF to file is prose's own tagged PDF. The LaTeX version is still exported.

## Checked against Graduate Studies' current pages (2026-11-16, read in a browser)

Source: https://grad.ucdavis.edu/preparing-filing-your-thesis-or-dissertation (every formatting
section opened) and its Sample Title Page (https://ucdavis.box.com/v/TitlePageSample-TD).

- **Confirmed:** one-inch margins on every side, figures included, page numbers may sit outside them;
  double spacing except footnotes, indented quotations, tables and the bibliography; preliminary pages
  numbered i, ii… from the title page (always i), the text 1, 2… from the Introduction or Chapter 1,
  centred at the bottom, no renumbering, no blank or unnumbered pages except the optional copyright
  page (after the title page, unnumbered and skipped); the title page and the abstract are the only
  required preliminary pages, and their order is otherwise free; one legible font, 10 to 13 points,
  embedded; figures and tables numbered consecutively or by chapter ("Fig. 1.1"); a single PDF with
  no compression, encryption or password; title of 180 characters or less.
- **Corrected (the PDF and Word title pages):** the sample says "Do NOT include previous degrees",
  and the name and "DISSERTATION" are in capitals, single spaced, as are "DOCTOR OF PHILOSOPHY",
  "OFFICE OF GRADUATE STUDIES", "UNIVERSITY OF CALIFORNIA" and "DAVIS" ("Do NOT bold, underline, or
  vary the font size"). prose printed the earlier degrees and set these in small capitals. The LaTeX
  version replaces the 2016 class's title page with the same page in prose's own `journal.latex`
  (the class itself is unchanged): Graduate Studies says it has no official LaTeX template and
  older templates may not match.
- **Accessibility:** since April 2026 every thesis must meet WCAG 2.1 Level AA, and the student
  certifies it. prose's tagged PDF aims at PDF/UA-1, the PDF route to the same requirement.
- **Not modelled:** landscape pages' numbers (centred on the left edge, turned sideways); the
  separate abstract PDF with name and student ID for GradSphere.

## Files

| File | What it is |
|---|---|
| `house.json` | the template's settings for prose: page, styles, thesis, starter, Word reference |
| `screen.typ` | the pages (Typst): title and copyright pages, chapters, numbering by chapter, spacing |
| `starter.md` | File ▸ New: the front matter (dedication, contents and lists, acknowledgments, and the abstract, under the title in the editor and moved after the lists in the exports) and three chapters |
| `journal.latex` | the LaTeX version, with the `ucdavisthesis` class |
| `template.json` | the LaTeX package's files: references written out by pandoc (CSL), chapter by chapter |
| `reference.docx` | the Word styles, made by `tools/make_thesis_reference.py` from prose's US Letter reference |
