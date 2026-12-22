# Journal files: how to describe a journal for prose and mosaic

A **journal file** is everything prose and mosaic know about one journal, in one plain-text file:
who publishes it, the page, the sections a manuscript has, how figures are named and captioned,
the house style, the supplement, statements, word limits, the reference style, the LaTeX template,
the Word layout, and the rules for figures (sizes, panel letters, text, lines, resolution, files),
each with where the fact comes from.

Every journal prose and mosaic come with is a journal file (in the shared library, labapp:
`labapp/builtin_journals/`, one file per journal, listed in order by `index.json`). prose's download
holds the files of its starter set, `"core": true` in that list; the others come from the public
library the first time each is chosen (their `latex` section always comes from prose itself, never
from a fetched file). A journal you
add yourself (Layout ▸ Journal ▸ My Journals… in prose, Size ▸ My Journals in mosaic) is one too, and
so is a `.prosejournal` file you pass to a colleague or share to a library. They are all the same
format, so a journal you write can hold everything a built-in one has.

You don't need to write code to make one: a journal file is a list of labelled settings, saved as
text.

## Contents
1. [Why JSON](#why-json)
2. [The smallest journal file](#the-smallest-journal-file)
3. [Writing and editing one](#writing-and-editing-one)
4. [Checking it](#checking-it)
5. [Every field](#every-field)
6. [Starting from a reference style (CSL)](#starting-from-a-reference-style-csl)
7. [Measuring the Word layout](#measuring-the-word-layout)
8. [Older journal files](#older-journal-files)
9. [A full example](#a-full-example)

## Why JSON

A journal file is **JSON**: text with `"name": value` pairs inside `{ }`, lists inside `[ ]`.
JSON was chosen over YAML because:

- both apps read it with nothing extra installed (Python's own `json`), and so does every other
  program, so the library's checks and other tools can read it too;
- the same file is checked by a published **schema** (`labapp/journal.schema.json`), which text
  editors such as VS Code use to underline mistakes and suggest field names as you type;
- it has no hidden surprises: in YAML, `case: no` becomes "false" and `version: 1.10` becomes the
  number 1.1; in JSON text is always in quotes;
- the data the apps already kept (limits, Word layouts, templates) was JSON.

JSON has no comments, so where a fact comes from is written in the file as a field: each section
may have an `"evidence"` (a sentence, or a list of them), and the file has `"sources"` (the pages
read) and `"evidence"` (the record of reading the author guidelines). The apps ignore these; they
are for the next person.

## The smallest journal file

Only three fields are needed: `format`, `id` and `name`. For a journal mosaic can size figures
for, add its figure sizes:

```json
{
 "format": 1,
 "id": "tree_genetics_genomes",
 "name": "Tree Genetics & Genomes",
 "figures": {
  "depth_mm": 234,
  "types": [
   {"name": "Single column", "width_mm": 84},
   {"name": "Double column", "width_mm": 174}
  ]
 }
}
```

Everything left out takes a sensible default: an A4 page with 25 mm margins, Times New Roman 12 pt,
figures called "Figure", captions "Figure 1.", prose's general reference style, a standard LaTeX
article, and mosaic's own figure rules (0.25 pt lines, 300 dpi pictures). Each section below says
its default.

## Writing and editing one

**To start a file:** in prose, add the journal with **My Journals ▸ Add…** (or pick it in a library),
then **My Journals ▸ Export…**. That writes a `.prosejournal` file, which is a journal file. Or copy
one of the built-in files (`labapp/builtin_journals/nature.json` is the most complete) and change
it.

**To edit it:** open the `.prosejournal` in a plain-text editor: TextEdit (choose **Format ▸ Make
Plain Text** first), BBEdit or VS Code. Not Word: Word would save it as a document, not text.
Change or add fields, keeping the quotes, commas and brackets as they are (each field but the last
in a `{ }` group ends with a comma).

**To use your edits:** in prose, **My Journals ▸ Delete** the old copy, then **My Journals ▸
Import…** the edited file. The Add a Journal form shows only the common settings (page, font,
sections, reference style, LaTeX class); what you added by hand (legends, figure references, house
style and the rest) is kept when you change the form's settings later, and goes along when you
export or share the journal.

Your own journals are kept in one list both apps read (`journals.json` in the shared settings
folder, `~/Library/Application Support/mosaic-prose/` on a Mac). Each entry there is the whole
journal file (its `"journal"` field), with the figure sizes and the form's settings beside it so that
older versions of the apps still read it. You can edit that file too, while both apps are closed;
change the `"journal"` part.

## Checking it

Before using or sharing a file, check it:

```
python -m labapp.journalfile validate my-journal.prosejournal
```

From a copy of prose or mosaic, use the copy inside it:

```
cd prose   # (your copy of prose, with its conda environment active)
python -m prose._labapp.journalfile validate my-journal.prosejournal
```

It says what's wrong in plain words, naming the field, for example:

```
my-journal.prosejournal: error: legends.sep is the text ":"; it has to be " |", "." or ""
my-journal.prosejournal: error: figures.types[2] needs "width_mm"
my-journal.prosejournal: note: legends.scael isn't a field this version knows (did you mean "scale"?)
```

**Errors** must be fixed: prose won't import the file. **Notes** are fields this version doesn't
know: a spelling slip, or a field from a newer version; the file still works. `--strict` counts
notes as errors (the library does). `--beside FOLDER` also checks the files the journal names (its
LaTeX wrapper and class files) are in that folder, with the checksums it gives.

`upgrade OLD NEW` writes an older `.prosejournal` (from before November 2026) as a journal file.

## Every field

Fields are grouped in **sections** (a `{ }` group under a name). Sections you leave out take the
defaults; so do fields left out of a section. "Text" means a value in quotes; "yes/no" means `true`
or `false` (no quotes); `null` means "none" or "not said".

### Identity

| Field | What it is | Example |
|---|---|---|
| `format` | The format's version: always `1` for now. A newer number means the file is from a newer app. | `1` |
| `id` | A short name: lower-case letters, digits and `_`, up to 40. It stays the same when the name changes, and names the file. A built-in journal whose id has to change keeps its old id in labapp's `journallibrary.py` (`RENAMED_IDS`), so documents saved with it open in the same journal and are saved with the new id. | `"plant_cell"` |
| `name` | The journal's name, as menus show it. | `"The Plant Cell"` |
| `version` | This file's own version, `"1.0.0"`. Raise the last number for corrections, the middle for additions, the first when a change would alter documents already written for it. | `"1.2.0"` |
| `kind` | `"journal"` (the default), `"house"` (a lab's own template), `"thesis"`, `"letter"`, `"general"`. | `"journal"` |
| `publisher` | Who publishes it. | `"Oxford University Press"` |
| `group` | The group the menus list it under, when not the publisher (mosaic's journal menus). | `"Springer Nature"` |
| `issn` | `{"print": "…", "online": "…"}`, each `"1234-567X"`. | |
| `aliases` | Other names people search for. | `["Plant Cell", "Plant Cell (Rockville)"]` |
| `homepage`, `guidelines` | The journal's page and its author guidelines' page (web addresses). | |
| `verified` | `{"status", "by", "date", "note"}`: `"verified"` (a maintainer checked it against the guidelines), `"community"` (contributed, checked by the library's tests only), `"unverified"` (the default). | |
| `maintainers` | Who looks after the file: `[{"name": "…", "github": "…"}]`. | |
| `sources` | The pages read: `[{"url": "…", "what": "what it gave, when read"}]`. | |
| `evidence` | The record of reading the guidelines (anything: the apps don't read it). | |

### `page`: the submission page
| Field | What it is | Default |
|---|---|---|
| `paper` | `"a4"` or `"letter"`. | `"a4"` |
| `margin_mm` | The margins, in mm. | 25 (A4), 25.4 (Letter) |

### `captions`: what figures are called
| Field | What it is | Default |
|---|---|---|
| `label` | The word for a figure: `"Figure"`, `"Fig."`, `"Fig"`. | `"Figure"` |
| `bar` | `true` for Nature's "Fig. 1 \|" captions. | `false` |

### `manuscript_font`: the font the journal asks for in a manuscript
Where the journal's own author guidelines name a font or size for a submitted manuscript (Nature:
"a ‘standard’ font, preferably 12-point Times New Roman"), prose's Typeset Pages, PDF, Submission
Version and Word file use it in place of the template's: every style in that font, the main text at
that size and the other styles (title, headings, legends, tables, references, running heads) in
proportion. The LaTeX package keeps the publisher's class font, and says so when it exports. A
document's own font always wins (Format ▸ Font for Whole Document…, and Home ▸ Font's "Use … for
all … text" for one style). Optional: left out, nothing changes.

| Field | What it is |
|---|---|
| `status` | `"stated"` (used), `"none"` (the guidelines name no font: the pages keep Times New Roman 12 pt, Word the font measured from the LaTeX class) or `"to confirm"` (the pages couldn't be read; treated as none). Required. |
| `font`, `size` | The font and the main text's size in points; `null` when not stated. |
| `fonts` | Every font the guidelines accept, where they name several (The Plant Cell: Arial, Times New Roman); `font` is the one prose uses. |
| `preferred` | `true` where the guidelines prefer it rather than require it. |
| `stage` | `"any"`, `"first"`, `"revision"` or `"final"`: the submission it is stated for. |
| `quote`, `url`, `read` | The guidelines' own words, the page, and how and when it was read (`read`, `browser`, `wayback` or `excerpt`, with the date). |
| `note` | Anything else worth knowing. |

```json
"manuscript_font": {"status": "stated", "font": "Times New Roman", "size": 12, "preferred": true, "stage": "any",
                    "quote": "a ‘standard’ font, preferably 12-point Times New Roman",
                    "url": "https://www.nature.com/nature/for-authors/final-submission", "read": "excerpt 2026-11-18"}
```

### `text`: the manuscript's look
| Field | What it is |
|---|---|
| `styles` | Each Word style's font and size: `{"normal": {"font": "Arial", "size": 11}, "title": …, "h1", "h2", "h3", "quote", "caption"}` (`h1` is Heading 1). Default: Times New Roman 12 pt, title 17, Heading 1 14. |
| `leading_em` | Line spacing as prose measures it (0.65 is single; 0.95 is 1.5 lines; the form's line spacing sets it). |
| `numbered_headings` | `true` when the journal numbers its sections (1, 1.1, 1.1.1). |
| `look` | An in-house template's own touches (heading colour, title alignment, a logo, two columns, `paragraph-indent-mm`: each section's later paragraphs indented): see `biorxiv_house.json`. |

### `structure`: the parts of a manuscript, in order
Layout ▸ Journal puts a document's sections in this order and Check for Submission says what's missing.

| Field | What it is |
|---|---|
| `abstract` | `{"name": "Summary", "words": 150, "headings": ["Background", "Results", "Conclusions"]}` (headings: a structured abstract). |
| `keywords` | `{"min": 3, "max": 5}`. |
| `running_title` | `{"chars": 50}`. |
| `front` | Parts after the abstract (a significance statement, highlights…). |
| `body` | The main sections. |
| `back` | What follows them (statements, references, legends…). |
| `omit` | Kinds the journal takes elsewhere (its submission form): kept in the document, left out of its pages. |

Each part is `{"kind": "methods", "name": "Materials and Methods"}` plus, where needed,
`"required": true`, `"hint"` (the placeholder text of a part prose adds; never a claim for the
author), `"limit": {"words": 120, "min": 50, "chars": 85, "items": 4}`, `"headed": false` (no
heading printed over it, as Nature's introduction). A `kind` is a short name (`introduction`,
`results`, `discussion`, `methods`, `data_availability`, `code_availability`, `acknowledgements`,
`funding`, `author_contributions`, `competing_interests`, `references`, `figure_legends`, `tables`,
`supplementary`, `significance`, `highlights`, `ai_declaration`…): the built-in files use the ones
prose knows; a new one is kept as a section of that name.

### `statements`: how statements entered once are written
| Field | What it is |
|---|---|
| `contributions` | `"credit_list"` (Role: A.B., C.D.) or `"sentence"` (A.B. conceived the study.) |
| `ai` | Where a declaration of AI use goes when the journal has no section for it: `"methods"` or `"acknowledgements"`. |

### `limits`: word and item limits (Review ▸ Word Count, Check for Submission)
| Field | What it is |
|---|---|
| `article_type` | The article type the limits are for. |
| `source`, `checked` | The page they come from and the date read (`"2026-11-16"`). |
| `limits` | Each a whole number or `null`: `title_chars`, `title_words`, `abstract_words`, `summary_words`, `main_text_words`, `methods_words`, `legend_words`, `display_items`, `figures`, `tables`, `references`, `keywords`. |
| `count` | What the main-text count takes in: `{"abstract": false, "methods": true, "legends": false}`. |
| `unverified` | `null` when every limit was read on the journal's own page; otherwise which were not (prose then shows them with ≈ and says to check). |
| `counts`, `notes`, `summary_name`, `limit_notes` | The journal's own words about counting, notes for people, what it calls a summary, a note per limit. |

### `legends`: how a figure's legend is printed
| Field | What it is | Default |
|---|---|---|
| `sep` | What follows the number: `" \|"` (Nature), `"."` (Figure 1.), `""` (Fig. 1 Title). | `"."` |
| `title` | `{"bold": true, "line": false}`: the first sentence bold; on a line of its own. | bold, run in |
| `panels` | How a panel letter starts its description: `{"open": "(", "close": ")", "bold": "letter" \| "all" \| null, "italic": false, "newline": false}`. | `(A)` |
| `scale` | The legend's size as a fraction of the text's (0.8 = 9.5 pt beside 12 pt). | 1.0 |
| `table` | A table's caption: `{"sep": ".", "title": {"bold": false}}`. | as the figures |

### `figure_refs`: how the text names figures (Fig. 1b,c / Figures 1B–1D)
| Field | What it is |
|---|---|
| `main` | Singular and plural: `["Fig.", "Figs."]`. Default: the caption label and its plural. |
| `start` | Spelled out at a sentence's start: `["Figure", "Figures"]`. |
| `outside` | Spelled out outside brackets (Genome Research). |
| `range`, `list` | What joins a range (`"–"`, `" to "`) and a list (`"and"`, `"serial"`, `"commas"`). |
| `panels` | `{"case": "lower" \| "upper", "style": {...}}`: the panel letters' case and how they join (see the built-in files; `null` leaves them as typed). |
| `supp`, `extended` | Supplementary and Extended Data figures: `{"one": ["Supplementary Fig. ", ""], "many": [...], "s": true}` (`s`: numbered S1, S2); `null`: left as typed. |

### `house_style`: the journal's typography (Check ▸ house style)
Each left out is left as typed. `p` ({"letter": "P", "italic": true, "space": true, "zero": true}),
`etal` ({"italic": false}), `unit_space` ("nbsp"), `range` ("–" or " to "), `small` ("words" or
"numerals" for numbers under ten), `thousands` ({"sep": ",", "from": 4}), `percent` and `celsius`
({"space": false}), `latin` ({"italic": true}), `units` ({"h": "h", "s": "s", "mL": "ml", "uL":
"µl", "L": "L"}), `ordinal` ("line" for 1st on the line, "super" for its letters raised; left out:
raised). `house_style_from` says for each whether the journal states it (`"stated"`) or it
was read from its printed articles (`"print"`).

### `supplement`: the Supplementary Information
`title` (what it's called), `fig`, `tbl`, `data`, `note`, `extended`, `extended_tbl` (each `{"one",
"many", "s", "legend"}` or `null`: `one` and `many` the text's words before and after the number, `s`
an S before it, `legend` the words over its legend; `extended` and `extended_tbl` Extended Data
figures and tables, numbered on their own: left out, a journal numbers what's set as Extended Data
with its supplementary figures and tables). The same names serve figures and tables placed in the
document under a supplementary heading or set so (Numbered As), not only those in the Supplementary
Information block. `refs` (`"own"`, `"continue"`, `"main"`), `list` / `list_where` /
`list_heading` (what the main text lists of it, and where), `files` (`"one"` or `"each"`),
`file_names`, `formats`, `large_tables` / `large_rows`, `contents` / `cover_title`,
`data_after_file`, `guide`, `legends_file`. Nature's words are the default for what's left out.

### `table_notes`, `cover_letter`, `abbreviations`, `submission`
- `table_notes`: `{"marks": "letters"}` or a list of symbols (`["*", "†", "‡"]`), and `"italic"`.
- `cover_letter`: `{"type": "Research Article", "reviewers": "letter" | "excluded" | "form" | null, "points": [what the letter should cover]}`.
- `abbreviations`: `{"abstract": "own" | "none", "legends": true, "min": 2}`.
- `submission`: the Submission Package: `first` and `revision` (each: `formats`, `accepts`, `figures`
  embedded/separate/both, `figure_format`, `dpi`, `naming` like `"{surname}_Fig{n}"`, `max_mb`,
  `tables`, `review_copy`, `marked_up`, `also`), `anonymised`, `alt_text`, `from: "unconfirmed"`.

### `references`: the reference style
| Field | What it is |
|---|---|
| `csl` | The style's name in the Citation Style Language repository: the end of its address on zotero.org/styles (`"the-plant-cell"`). prose downloads it when the journal is added. |
| `citations` | How the style cites in the text: `"numeric"`, `"author-date"`, `"note"`, `"label"`, `"author"` (a record, read from the style; the style itself decides). |
| `file` | A `.csl` file beside the journal (a built-in journal: prose's own copy in `templates/csl/`). |
| `csl_text` | The style itself, written into a file passed on (so it works offline, or for a style not in the repository). |
| `overrides` | prose's corrections to the style: `{"bibliography": {"et-al-min": "6", "et-al-use-first": "1"}, "evidence": "…"}`. |

### `latex`: the LaTeX template (File ▸ Export ▸ LaTeX)
| Field | What it is |
|---|---|
| `template` | `"standard"` (prose's own article, laid out by the settings above: the default), `"publisher"` (the publisher's class), `"house"`. |
| `class`, `options`, `columns` | The publisher's class (`"sn-jnl"`), its options, 1 or 2 columns. Its `.cls` is among `files`, or, where the publisher's terms keep it out of prose and the library (Wiley's `USG.cls`), among `fetch.files`. |
| `wrapper` | The LaTeX wrapper file beside the journal (`journal.latex`): prose's text placed in the class. |
| `wrapper_text` | The wrapper itself, in a file passed on. |
| `files` | The publisher's files it needs, each with its checksum (SHA-256), or `null` where not recorded: `{"sn-jnl.cls": "36d0…"}`. **Never put the files themselves in a journal file.** |
| `fetch` | Where prose downloads them on first use, pinned by checksum: `{"store", "publisher", "what", "page", "url", "size_mb", "date", "files": {name: sha256}, "optional", "derived", "earlier", "corrections"}` (`prose/templatefiles.py`). `files` holds the current package's checksums; `earlier` lists the publisher's earlier packages prose also takes (`[{"date", "note", "files": {name: sha256}}]`), so a computer that has an earlier copy keeps using it. `corrections` are prose's own changes to a publisher's file, one for each copy they're made on: `[{"file", "from": sha256, "to": sha256, "edits": [[first line, line after the last, [lines]]], "why"}]`; the edits hold only prose's lines (`templatefiles.make_edits`), are made when the files are installed and again to the copy a LaTeX export takes along, and are said in the journal's notes (`source_notes`). A copy that is neither `from` nor `to` is used as it is, without the change, and said so. |
| `citations` | `"csl"` (references written out in the reference style) or `"bibtex"`. |
| `provisional`, `note`, `publisher`, `source_notes` | Made without the journal's guidelines; a note; the template's publisher; a file of notes on where the files came from. |

### `word`: Word export
| Field | What it is |
|---|---|
| `layout` | The journal's printed layout, measured by the tool below: page, columns, the body and each style's font, size, spacing; line numbers; page numbers. |
| `reference_docx`, `header_placeholder` | An in-house template's own Word file and running-head placeholder. |

### `figures`: figure sizes and rules (mosaic's Size menu, Check and Export; prose's figures)
| Field | What it is |
|---|---|
| `depth_mm` | The deepest a figure may be. |
| `types` | The widths: `[{"name": "Single column", "width_mm": 85}]` (1 to 12). |
| `any_width`, `max_width_mm` | Any width up to the widest (the types are presets); the widest if more than the widest type. |
| `note`, `source` | The sizes in a sentence; where they come from. |
| `name`, `listed` | The name mosaic lists it under, if not the journal's; `false` to keep it out of mosaic's list. |
| `labels` | Panel letters: `{"font", "size", "bold", "case": "lower" \| "upper", "form": "a" \| "(a)", "source", "measured"}`. |
| `text` | Other text: `{"min_pt", "max_pt", "fonts": [...], "fonts_only", "about", "source"}`. |
| `lines` | `{"min_pt", "max_pt", "about", "source"}`. |
| `pictures` | Resolution by kind: `{"photo", "combination", "line_art", "vector": [kinds wanted as vectors], "source"}`. |
| `export` | Files it takes: `{"formats": ["pdf", "tiff"…], "colour": "rgb" \| "rgb_preferred" \| "either" \| "cmyk_preferred" \| "cmyk", "max_mb", "firm", "max_dpi", "embed_fonts", "no_alpha", "source"}`. |

Every rule says where it comes from in its `source`; where a journal's guidelines don't say, the
built-in files measured a published article and say so (`"measured": true`).

## Starting from a reference style (CSL)

The Citation Style Language repository (zotero.org/styles) has a style for almost every journal,
with its name, ISSNs and homepage. To start a journal file from one:

1. Find the journal at **zotero.org/styles** and note the end of the style's address
   (`https://www.zotero.org/styles/tree-genetics-and-genomes` → `tree-genetics-and-genomes`).
2. Open the style's file (the **Source** link) and copy into the journal file: its `<title>` as
   `name`, `<issn>` and `<eissn>` as `issn.print` and `issn.online`, the `<link rel="documentation">`
   address as `homepage`, and the style's name as `references.csl`.
3. Add the figure sizes from the journal's author guidelines (`figures`), and anything else you
   know. Check it, then import it into prose.

prose does steps 1 and 2 for you: **My Journals ▸ Add a Journal… ▸ Start from a Journal's Reference
Style…** finds the journal by name or ISSN in the list of styles prose carries
(`labapp/csl_index.json.gz`, about 10,900 styles from one pinned snapshot of the CSL repository,
checked by its SHA-256; `python -m labapp.cslindex build` makes it) and starts the file from it
(`journalfile.starter` / `from_csl`): `name`, `issn`, `aliases` (the style's short title),
`publisher` where the style names it, `guidelines` or `homepage` from its documentation links,
`references.csl`, `references.citations` (`"numeric"`, `"author-date"`, `"note"`…) and a source.
Then **Set Up from Author Guidelines…** (step 3) reads the journal's guidelines by rules
(`labapp/guidelines.py`), each value with the sentence it came from, for you to keep, change or
skip; what you keep goes into the file with its sentence as `evidence`, and the reading is recorded
in the file's `evidence.guidelines_read`.

## Measuring the Word layout

prose's Word export can imitate the journal's printed page: its `word.layout` is measured from the
journal's own LaTeX class by compiling a fixed sample and reading the PDF. (Its `page` is the class's
own paper and text block, used to read the class's pages; the Word file itself is on the Typeset
Pages' page, the journal's `page.paper` with prose's margins, so it matches what prose shows.) With Tectonic installed
(prose's environment has it):

```
cd prose   # (your copy of prose, with its conda environment active)
python tools/measure_journal_layout.py --file my-journal.prosejournal
```

The tool sets the journal up in a scratch copy of prose (your settings are never touched), compiles
the sample in its LaTeX, and writes `word.layout` back into the file. Re-import the file to use it.

For a journal already in your list, prose does the same in the app: **My Journals ▸ Measure Word
Layout…** beside a journal with its publisher's class (the measuring code is `prose/layoutmeasure.py`;
the tool is a thin wrapper around it).
For the built-in journals, `tools/measure_journal_layout.py [key ...] --into <labapp>/labapp/builtin_journals`
writes into labapp's files; re-vendor labapp afterwards (`python tools/vendor.py <prose>/prose <mosaic>/mosaic` in labapp).

## Older journal files

Before November 2026 a `.prosejournal` was a zip of three files (the journal's sizes and form,
its LaTeX wrapper and its reference style). prose still imports those: it reads them as a journal
file (`labapp.journalfile.read_any`), the wrapper becoming `latex.wrapper_text` and the style
`references.csl_text`. Your own journals kept by an older version are upgraded the same way when
either app reads the list.

## A full example

The built-in files are full examples; `nature.json`, `plant_cell.json` and `biorxiv_house.json`
(an in-house template) show every section. A shortened one:

```json
{
 "format": 1,
 "id": "plant_cell",
 "name": "Plant Cell",
 "version": "1.0.0",
 "kind": "journal",
 "publisher": "Oxford University Press",
 "verified": {"status": "verified", "by": "prose (built in)", "date": "2026-11-16"},
 "page": {"paper": "letter"},
 "captions": {"label": "Figure", "bar": false},
 "figure_refs": {"main": ["Figure", "Figures"],
                 "panels": {"case": "lower", "style": {"one": "closed", "many": "closed", "list": "and", "range": "–"}},
                 "supp": {"one": ["Supplementary Figure ", ""], "many": ["Supplementary Figures ", ""], "s": false}},
 "legends": {"sep": "", "title": {"bold": false, "line": false}, "panels": {"open": "", "close": ")", "bold": null}, "scale": 0.8,
             "evidence": ["Figure 1 Title. a) …", "measured 2026-11-16: bold \"Figure 1\" with no full stop, regular title: PMC13291814 p. 3"]},
 "structure": {"abstract": {"name": "Abstract", "words": 250},
               "body": [{"kind": "introduction", "name": "Introduction"}, {"kind": "methods", "name": "Materials and methods"},
                        {"kind": "results", "name": "Results"}, {"kind": "discussion", "name": "Discussion"}],
               "back": [{"kind": "author_contributions", "name": "Author contributions", "required": true,
                         "hint": "Each author's CRediT roles (The Plant Cell uses CRediT), by initials."},
                        {"kind": "references", "name": "References"}]},
 "statements": {"contributions": "credit_list", "ai": "acknowledgements"},
 "limits": {"article_type": "Research Article", "source": "https://academic.oup.com/plcell/pages/general-instructions",
            "checked": "2026-11-16", "limits": {"abstract_words": 250}, "unverified": null},
 "references": {"csl": "the-plant-cell", "file": "plant_cell.csl",
                "overrides": {"bibliography": {"et-al-min": "6", "et-al-use-first": "1"}}},
 "latex": {"template": "publisher", "class": "oup-authoring-template", "wrapper": "journal.latex",
           "files": {"oup-authoring-template.cls": "…", "oup-abbrvnat.bst": "…"}},
 "figures": {"depth_mm": 200.0,
             "types": [{"name": "One column", "width_mm": 82.5}, {"name": "Two columns", "width_mm": 165.0}],
             "source": "The Plant Cell author guidelines (academic.oup.com/plcell)",
             "labels": {"font": "Arial", "size": 12.0, "bold": true, "case": "lower", "form": "a", "measured": true}},
 "sources": [{"url": "https://academic.oup.com/plcell/pages/general-instructions", "what": "General instructions. Read 2026-11-14."}]
}
```
