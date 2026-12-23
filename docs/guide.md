# prose user guide

Everything prose does, by topic. New to it? Open **Help ▸ Sample Document** and look around a short
made-up paper with a figure, a table, an equation, citations, comments and a co-author's changes.
Shortcuts are written for a Mac; on Windows and Linux use **Ctrl** for **⌘**.

- [Opening prose](#opening-prose)
- [Between submissions](#between-submissions)
- [A journal prose doesn't list](#a-journal-prose-doesnt-list)
- [Writing](#writing)
- [Files](#files)
- [AI agents](#ai-agents)
- [Updates](#updates)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Known limitations](#known-limitations)

## Opening prose

Double-click **prose** in your Applications folder (drag it to the Dock to keep it there); on
Windows it's in the Start menu, on Linux in the applications menu. The first time, prose asks your name, which goes on your comments and tracked changes,
and opens the **sample document**: a short made-up paper with a feature in each section (a figure,
a table, an equation, citations, a co-author's changes and comments) to look around in. Help ▸
Sample Document brings back a fresh copy; it isn't saved anywhere unless you save it.

## Between submissions

What's in the document is kept whatever the journal, and each journal takes what it uses, so a
resubmission elsewhere isn't a rewrite. The tools are on the **Layout** tab (and under Review in
the menus).

- **Compare Journals.** Tick a few journals and prose checks the manuscript as it is against each:
  the limits it passes (counted the way that journal counts), the sections to write, the figures
  wider or deeper than the journal takes. The least to do comes first, with **Use This Journal**
  beside each.
- **Statements** (Layout ▸ Statements). Author contributions, funding, competing interests, data
  and code availability, ethics, the use of AI tools and acknowledgements are entered once.
  Contributions are CRediT roles ticked for each author, or your own words, as the document
  chooses. **Save and Put in the Document** writes them under the journal's own headings, in its
  place and in its form (a CRediT list for journals that ask for one, sentences with initials
  otherwise; an AI declaration in its own section, in the methods or with the acknowledgements,
  as the journal has it). A journal that takes one elsewhere leaves it out of the manuscript and it
  stays with the document. Switching journals offers to put them under the new headings, and
  Check says when the document and the statements differ.
- **CRediT roles** (a block in the Author contributions; Layout ▸ CRediT Roles puts one in). A grid
  of the authors (Document Info's, in order) by the 14 CRediT roles, with a tick box for each.
  Under the grid is the statement as it prints, ordinary text in the section on the pages, in the
  PDF, LaTeX, Word and Markdown.
  - **Wording:** as the journal asks where it says (Science and bioRxiv by role, "Conceptualization:
    M.W.D., A.B."; Nature by author, "M.W.D.: Conceptualization, Formal analysis."), otherwise by
    author with initials. The block's two menus change it for this document: by author or by role,
    initials or full names. Two authors with the same initials get more letters of their names
    ("M.Da.", "M.Do.").
  - **It follows the authors:** moving, renaming, adding or removing an author in Document Info keeps
    everyone's ticks (an author removed and put back, or a ⌘Z, gets theirs back). ⌘Z takes back a
    tick. The ticks are the same ones as in Layout ▸ Statements.
  - **Which journals have it:** journals that use CRediT, journals with no contribution system of
    their own, and the bioRxiv template, wherever the Author contributions section has nothing typed
    in it. A journal with a system of its own (PNAS's categories) doesn't get one, and contributions
    you've typed are never replaced: Check for Submission offers a block beside them, or makes one
    from roles typed one a line ("Conceptualization: M.W.D., A.B.").
  - **Copy ▾** puts the statement on the clipboard, formatted and as plain text. **Make Text** turns
    the block into ordinary text to edit; Delete takes it out, and it stays out when you open the
    document again.
  - **Word copies:** a copy that comes back with the statement as sent has the block again; one a
    co-author changed keeps their words, as text. A Word file opened as a new document keeps the
    statement as text.
- **Submission Form.** Everything a submission system asks you to type in again, each with a
  **Copy** button: title, short title, the abstract as plain text, keywords, each author's name,
  email, ORCID iD and affiliation, the counts, and the statements. Emails and ORCID iDs are in
  Document Information.
- **A structured abstract** (Background, Results, Conclusions) keeps its headings at the start of
  its paragraphs. A journal that wants them gets them added (Check ▸ Add the Headings, or the
  switch); one that prints a plain abstract leaves the headings out of its pages and exports, as
  one paragraph, and they stay in the document. Significance statements, highlights, eTOC blurbs
  and summaries are sections a journal uses or leaves out the same way; Check counts their words,
  and the number and length of highlights.
- **Main or Supplement.** When the new journal takes fewer figures or tables (or more), tick the
  ones to move to the supplement, or back. Everything is renumbered and every reference follows.
- **Figure Sizes.** Each figure against the journal's widths and depth. One made in mosaic opens
  there with **Open in mosaic**, to set its page to the journal's width and export it again.
- **Preprints since published.** References ▸ Check References lists cited preprints that have
  come out in a journal, each with **Use the Published Version** and **Put Back**, and **Update
  All** when there are several.
- **Journals on this computer.** prose comes with Nature, Science, Cell, PNAS and the bioRxiv house
  style, and with General, the cover letter and the dissertation. The other journals it knows are in
  the Journal lists too, in their usual places, marked **not downloaded**. Choose one and prose gets
  it from the public library of journals, once, with a progress bar and **Cancel**; from then on it
  works without a connection. With no connection prose says so, and your document stays in the
  journal it has. The Journal dialog says how many are on this computer, and **Download All** there
  (or Format ▸ Download All Journals) gets every one, for working offline. An update keeps every
  journal you had. prose asks the library only for its list and the journal's file: nothing about
  you or your document goes with it.
- **Find a Journal…** (Format ▸ Find a Journal…, or the button of that name in the Journal list). Type a journal's
  name, its ISSN (with or without the hyphen) or its usual abbreviation ("PNAS", "Mol Biol Evol"):
  prose looks through its own journals, yours, and the library of journals others have shared,
  best match first. Each says where it is (on this computer, or from the library) and carries a
  badge: **Verified** (green: a maintainer checked it against the journal's own author pages) or
  **Community** (grey: shared by someone and passed every automatic check, but not yet checked by
  a maintainer). Choosing one from the library brings it onto this computer the first time (prose
  checks the file is exactly the one the library lists) and lists it under **From the library**;
  from then on it works without a connection, and mosaic has it too. The library's list is read
  again at most once a day; offline, Find searches the last list it read (prose ships one, so it
  works from the first start), and a journal not yet on this computer says it needs a connection
  the first time.
- **Documents and library journals.** A document remembers which journal it was set for and which
  version. Corrections to that journal (a fixed width, a new limit) arrive by themselves; a change
  big enough to alter documents already written (a new major version) waits: the document keeps
  the version it was written with until you choose the journal again. The document's file carries its
  journal with it, so it opens, lays out and exports the same on a computer that has never had that
  journal, with no connection. A document saved by an older prose doesn't carry it: opened where
  the journal isn't, prose fetches it; offline, the pages follow General's layout and a
  bar says "This document is set for …, which isn't on this computer yet. prose will get it when
  you're online." Nothing in the document changes, and it switches back by itself.
- **The library of journals** (My Journals ▸ Browse the Library…). Journals others have set up
  and shared, each with its badge: **Add** puts one in your list, and **Share…** offers one of
  yours to others. For prose's public library, Share… sends it for review: prose makes your own
  copy of the library on GitHub, adds the journal there and asks for it to be taken in (a "pull
  request"), then shows the link; a maintainer looks it over and it joins the library as
  Community. A lab's own library (a shared folder, or a GitHub repository you can change) takes
  it straight in. The library is a GitHub repository (a private one is read with GitHub's tool `gh`,
  signed in as you; prose's public one never is), a folder a lab shares, or a web address; **Change the Library…** sets which. A publisher's
  LaTeX files are never in it.

What each journal asks for here was read from its own author pages on 14 November 2026
(each journal's file, with the sources). Eight of the sixteen sites refuse
automated reading; their entries come from search excerpts of those pages and are marked
unconfirmed there.

**Journal files.** Every journal prose and mosaic know is one journal file: a plain-text file
(JSON) holding everything about it, from its page and sections to its legends, reference style,
LaTeX template, Word layout and figure rules, with where each fact comes from. A journal of your own
is one too: **My Journals ▸ Export…** saves it as a `.prosejournal` file you can open in TextEdit,
add to (its legends, house style, statements, anything a built-in journal has) and **Import…**
again, or pass to a colleague. [journal-format.md](journal-format.md) explains every field, how to check a file
(`python -m prose._labapp.journalfile validate FILE`) and how to measure its Word layout.

## A journal prose doesn't list

**Layout ▸ Journal ▸ My Journals… ▸ Add a Journal…** adds one of your own. It offers three ways
to start:

- **Start from a Journal's Reference Style…** Type the journal's name or ISSN; prose looks it up in
  the list of reference styles it carries (about 10,900 journals, from the Citation Style Language
  list behind Zotero; no connection needed). Choosing one fills in the journal's name, its ISSNs,
  its reference style, whether citations are numbered or author and year, and the link to its
  author guidelines when the list has one. You then add the rest in the form (figure sizes at least).
- **Set Up from Author Guidelines…** Paste the guidelines' web address, or choose a page or PDF you
  saved from your browser (File ▸ Save As, or File ▸ Export as PDF: many publishers turn away
  anything that isn't a browser). prose reads it with its own rules, on your computer, sending
  nothing to an AI service or anywhere else, and lists what it found: word limits for the abstract,
  main text and title, how many figures, tables, references and keywords, the sections and their
  order, the statements asked for (data availability, competing interests, use of AI…), figure
  widths and depth, resolution, file types and fonts. Each value is shown with the sentence it came
  from, in quotes, so you can judge it. Untick what's wrong or change it; only what's ticked goes
  into the form, and the sentences are kept with the journal. The rules can misread a sentence
  written about another kind of article (a review's word limit, say), so check each one: tried on
  the 16 journals prose comes with, about 7 in 8 of the values they proposed were right, and they
  found about two thirds of what the pages state. After starting from a reference style, prose
  offers this next, with the guidelines' address filled in.
- **Fill In the Form…** as below.

The form, however you start:

- **Page and text:** paper, margins, font, size, line spacing; one or two columns (the columns
  apply to the LaTeX export; the pages you write on are always one column).
- **Figures and captions:** "Figure 1", "Fig. 1" or "Fig 1", the figure widths the journal takes
  and the deepest a figure may be.
- **References:** the journal's reference style, by its name in the Citation Style Language list
  (thousands of journals: look yours up at zotero.org/styles, where the name is the end of the
  style's address), or a `.csl` file you have. It also decides whether citations are numbers or
  author and year.
- **Sections and limits:** the headings the journal expects, numbered headings or not, and word
  and item limits that Check reports against.
- **LaTeX:** a standard article laid out by those settings, or **the publisher's LaTeX files** (the
  template package as a .zip, or its .cls). With the publisher's files prose puts the manuscript
  into their template and tries a short sample straight away, then says whether that worked. Many
  templates work as they are. One that wants the title, authors or abstract written its own way,
  or that needs files missing from its package, doesn't: the journal is kept all the same (writing,
  PDF and Word are unaffected), and the file that fits the manuscript to the template
  (`journal.latex` in the journal's folder, which prose shows you) is a text file that can be
  adjusted for it.

A journal of your own can also be set up from its guidelines later (**Guidelines…** beside it in
My Journals), and one with the publisher's LaTeX files can have its **Word layout measured**
(**Measure Word Layout…** beside it). prose typesets its sample manuscript with the publisher's
template, measures the printed page (paper, margins, columns, each style's font, size and spacing) and
keeps it with the journal, so **File ▸ Export ▸ Word** looks like the journal's printed page. It
takes a minute or two, with a progress bar and Cancel, and doesn't touch your documents. It needs
Tectonic, the LaTeX program prose's LaTeX export uses (the installer puts it in), and the
publisher's files; when either is missing prose says so instead. My Journals then shows "Word layout
measured" beside the journal.

Your journals are kept on this computer, in one list with mosaic's **Size ▸ My Journals**: a
journal added in either app is in both, with its figure sizes. **Export…** makes a file to pass a
journal on to co-authors, who add it with **Import…**; a publisher's LaTeX files don't go in it
(each person adds those). A document written for a journal that isn't on the computer says so
when it opens.

**More than the form shows.** The exported `.prosejournal` is a journal file, the same kind as
prose's own journals, so it can hold everything they do: how legends and figure references are
written, the house style, the supplement's names, statements, the cover letter, word limits with
their sources, the Word layout. To add those, open the file in TextEdit (Format ▸ Make Plain Text),
add the fields as [journal-format.md](journal-format.md) describes (copying a built-in journal's is the easiest
start), save, then in My Journals delete your copy and **Import…** the edited file. Changing the
journal in the form afterwards keeps what you added. A `.prosejournal` from an older prose (before
November 2026) imports as before and is upgraded.

## Writing

The ribbon has the tabs below. It's **compact** to start with: each button has its name beside its
icon, in two rows, and a group's name shows when you hover over it. View ▸ Compact Ribbon turns
that off for the full ribbon (big buttons, their names under them, the groups named). In the
compact ribbon, Accept All and Reject All are under the arrows beside Accept and Reject.
Review's Compare is one button for two commands, in both ribbons: its arrow lists **Compare (Tracked
Changes)…** and **Side by Side**, and the button takes the name of the one you chose last and does it again.
In a narrow window a tab's names get smaller together, each still on its line, before its last
groups show icons alone; with room again they go back to their usual size. Settings ▸ **Smallest pane
text** says how small they may get, as a percentage of their usual size (75% unless you change it; at
100% they never get smaller). It applies at once, to the bar over the typeset pages too.

Rest the pointer on any button (the ribbon's, the status bar's, a comment card's, a pane's) for ¾
second and a callout shows its name, its keyboard shortcut and what it does;
move straight on to the next button and its callout shows at once. A click, a key or scrolling
takes it away. Settings ▸ Buttons turns the callouts off (the buttons' plain tooltips come back).

**Command search (⇧⌘P; Ctrl+Shift+P on Windows and Linux; or Help ▸ Search Commands…)** finds any
command in the menus by a few letters of its name. Type "word count", "dark" or "export pdf" and
press Return to run the first one, or choose another with ↑ and ↓ (a click runs one too). The
letters don't have to be whole words: "tc" finds Track Changes and "expdf" Export as PDF…, and the
menu's name counts, so "theme dark" finds View ▸ Theme ▸ Dark. British and American
spellings find each other (colour and color). Each command shows its keyboard shortcut and the menu
it's in, a tick when it's on now, so it's also a way to learn the shortcuts. With nothing typed,
the commands you used last are at the top, under **Recently used**, then every command, menu by
menu. Escape closes it and puts you back where you were typing. Every command added to a menu is in
it too. mosaic has the same command search on the same keys.

| Tab | What's on it |
|---|---|
| Home | **File**: Save (⌘S), Save As (⇧⌘S) and, while History is on, Checkpoint (⌥⌘S, Save Checkpoint…); bold, italic, underline, superscript, subscript; bullets and numbering; alignment and Leave Out; the styles gallery (Normal, Title, Heading 1–3, Quote), each shown as your journal or layout prints it: its font, size, bold or italic, heading colour and numbering, changing when you switch journal |
| Insert | Picture, Table, Equation, Numbered Equation, Footnote, Link, Abstract, Page Break, Landscape Pages, Chapter from Paper (in a dissertation), Table from File, Value from File, Supplementary Information, Data File |
| Layout | The journal (any of the 16 in mosaic, the in-house bioRxiv template, or General), **Submission Version** (line numbers and double spacing), Justify Text, Hyphenate, Document Info (short title, authors, affiliations, keywords, running head), Theme (General documents) |
| References | Insert Citation, citation Sources, Export References, Edit Citation and Go to Reference (for the selected citation), Journal Names (full or abbreviated), Add by DOI, Check References, Published Versions (cited preprints since published, from archive), Cross-reference, Abbreviations (the pane), List of Abbreviations |
| Review | Track Changes, Accept, Reject, Previous/Next change, Accept All, Reject All, New Comment, Reply, Resolve, Delete, Delete Outdated, Compare (its ▾: Compare or Side by Side), Combine, Annotated PDF, Response to Reviewers (and in a response: Update Line Numbers, Changes Shown; in its manuscript: Line Reference, Quote in Response) |
| View | **Pages Beside** (the usual view: a clean column to type in, the real pages beside it, which you can hide) or **Print Layout** (pages as sheets), Typeset Pages, Navigation Pane, Break Markers, Compact Ribbon, Auto-Switch Tabs, Zoom (Zoom…, 100%, Page Width, Whole Page), Appearance (the theme, 22 of them or Match the System; the accent colour; White Page; Glass), Highlights (comments' and search matches' colours) |
| Picture | (while a figure is selected) Crop, To the Drawing, Whole Page, Replace Picture, Choose Page, Alt Text, Move Up, Move Down, Keep Here, Position on Page, Relabel |
| Table | (while the cursor is in a table) Insert Above/Below/Left/Right, Delete Row/Column/Table, Merge Cells, Split Cell, Header Row, Note; for a table linked to a file, Update Now and Unlink |
| Equation | (while an equation is selected) Edit, Inline or Numbered, fractions and other structures, Greek letters and symbols |
| Code | (while the cursor is in a code box) Language (bash, R, python…, shown on the box), Remove Box (back to normal paragraphs, one a line) |
| AI Agents | (unless you turn AI agents off in Settings) Chat Pane and which agent program, its Model (and effort), What It May Do, New Conversation, Stop, Settings: see [AI agents](#ai-agents) |

**Moving a figure or table.** Select it and choose **Picture ▸ Move Up** or **Move Down** (or
press ⌥↑ / ⌥↓, or right-click it): it goes above or below the paragraph, heading or figure beside
it, with its legend. Figures renumber in their new order and every reference follows. It stays
within the main text (or within the supplement; Layout ▸ Main or Supplement moves it across).

**Pages fill with text.** In every template, a figure that doesn't fit where you placed it no longer
leaves a gap: it moves, with its legend, to the top or bottom of a page, and the text carries on
around it so the page is full, in the pages and the PDF (and in LaTeX). One that fits stays exactly
where you placed it. A short table does the same;
a long one stays where it is and runs on to the next page. Under the figure, a grey note says where
it prints ("prints at the top of page 2, so the text fills the page"), with a link to keep it here.
**Picture ▸ Keep Here** (or **Table ▸ Keep Here**) prints it exactly where it's placed, as before;
click it again to let it fill the page. A figure always stays in the section you placed it in: it
never moves past the next heading, of any level, in the pages, the PDF or LaTeX (if it can't go on
the page where the section ends, it prints before the heading, at the top of the next page).

**Choosing where a figure goes on the page.** Right-click a figure ▸ **Position on Page** (or select
it and use **Picture ▸ Position on Page**, or Format ▸ Figure Position):
- **Automatic** is where every figure starts: the rules above.
- **Top of Page** or **Bottom of Page**: that end of the page the figure is typed on. As you edit and
  its place in the text moves to another page, the figure goes with it.
- **Here**: exactly where it's typed (the same as Keep Here).
- **Left Column** or **Right Column**, in a template with two-column pages, for a figure no wider than
  a column: with Top, Bottom or Here. A wider figure goes across both columns, at the top or bottom;
  Here is grey for it.
- **On a Page…**: a page by its number, counted from the document's first page as the bottom of the
  window counts them, with its top or bottom (and column). **On Any Page** takes the number away.

**Dragging a figure.** Press on a figure and drag it, in Print Layout or on the typeset pages (Pages Beside, or
View ▸ Typeset Pages). It can go to:
- **A page's top or bottom.** These places show as dashed outlines on every page, one in each column for a figure
  no wider than a column. The one under the pointer is filled and named ("Page 4, top right"); let go to put the figure
  there, the same as choosing it in the menu. A page whose top and bottom can't have the figure is grey, with the
  reason by the pointer. A page's top or bottom margin always means that end of the page.
- **Between two paragraphs.** Point at the space between them and a line shows there, with "Here, on page 4". Let go
  and the figure moves to that place in the text and stays exactly there, as **Here** does; the figures renumber if
  their order changed. Just above or below where the figure is typed now, it's kept there. The line is grey,
  with the reason, where Here can't be: for a figure wider than a column in two-column pages, or from the main text
  to the supplement and back (right-click moves it there first).

The pages scroll when you hold the figure near the top or bottom of the window. Press Escape, or let go off the pages
or back on the figure, and nothing changes. Undo takes a drop back, and Automatic returns the figure to filling the page.

In Print Layout, take hold of the picture itself: a drag that starts in the legend works on its text, as before, and
while you crop a figure its picture belongs to the crop. A figure that prints on another page can be dragged by its place on that
page, or by the picture beside the sheet. A click without a drag does what it did: it selects the figure, or goes to
it in the text.

The line under the figure says what you chose ("position: Page 4, top right"), with **back to
automatic** beside it. A figure given a position can print before or after the headings round its
place in the text, and keeps its number whatever page it's on.

If a page can't have the figure, it goes to the nearest place that can, and a note under it says why:
"Not on page 2: the text first mentions it on page 5, so it's at the top of page 5." A figure isn't put
on a page before its first mention in the text, past the last page of its part (the main text or the
supplement), at the top of a page that starts with a title or a chapter, or where there's no room. The
page you asked for is kept, so the figure goes there as soon as an edit makes it possible.

The choices are grey, with the reason, for a figure that has no page position of its own: on a landscape page,
above the two columns with the abstract, inside a list or a quote, or in a dissertation's chapter that
comes from a paper.

The PDF is laid out exactly as the pages are. In **Word**, the figure's frame is set to the top or bottom of
its page, on the page prose's pages have it where Word has room for it; a figure set to Here stays in the text.
In the **LaTeX** package, Top is `[!t]`, Bottom `[!b]` (Top for one across two columns, which LaTeX can't put at the bottom) and Here
`[!htbp]`: LaTeX decides the page and the column. When the supplement is exported as a file of its own, its figures' pages are
counted from its own first page.

**Pages Beside, the usual view.** prose opens with your text on the left and the real typeset pages
(exactly what Export as PDF gives) large on the right. View ▸ Pages Beside (or the View tab's first button) chooses it; Print Layout is still
there, as before, with its own limits (the typing view can't draw a two-column page). There is no
Draft view any more: hiding the pages in Pages Beside (below) gives the same clean column.
- **The text you type in** is one clean column, with no sheet of paper drawn round it, at a
  comfortable reading width (the journal's text width, narrower if the window is). A light dotted
  line marks where each printed page starts ("Page 4"). A figure wider than the
  column is shown smaller so it fits; its real size on the page is unchanged. The column sits in
  the middle of the window whenever the pages leave room for it (always, with the pages hidden or
  narrow); as you make the pages wider it stays there until it would come close to them, then
  moves left with them, smoothly. Comments, when shown, sit just to the right of it.
- **Resize the pages** by dragging the bar between the text and the pages (it has a small grip in
  its middle). Double-click the bar to go back to the usual size (the pages take about 45% of the
  window). You can also click the bar and use ← and → (with Shift for bigger steps), or Return for
  the usual size. The text always keeps at least about 420 pixels and the pages at least 240; the
  size is remembered as a share of the window, so it stays in proportion when you resize the window.
  Dragging is quick however long the document: while you drag, only the pages and the bar move
  (the pages slide over the edge of your text, or a strip of blank page shows where they were),
  and your text is fitted to its new width once, when you let go. Resizing the window works the
  same way: the pages keep up as you go, and the text catches up a few times a second and at the end.
- **Zoom the pages on their own.** The pages start as wide as their pane. A pinch or ⌘-scroll over
  the pages zooms the pages, not your text; the − and + at the top of the pane do the same, and
  Fit Width puts them back. The percentage there is the pages' size against their printed size.
- **The two stay in step.** Click in the text or type, and the page you're on is outlined in the
  pages and scrolled into view; scroll the text, and it follows the page at the top of the window.
  Click a page to go to that spot in the text. If you scroll the pages yourself, they stay where
  you put them until you type or click in the text again.
- **With comments shown**, the comments sit between the text and the pages (text, comments, pages).
  In a window too narrow for all three, the pages become a strip of small pages, and the text
  narrows a little rather than run off the side.
- **Hide the pages** when you just want to write. Your text then has the whole window: the same
  clean column, with the light dotted "Page 4" lines still marking where pages start, and a thin
  strip left at the right edge of the window. Three ways, whichever is handy:
  - **drag the bar all the way to the right edge** of the window (past the pages' smallest size);
  - **click the small arrow at the top of the bar** (› hides the pages, ‹ brings them back), level
    with the pages' own − Fit Width + buttons, where a pane's collapse button usually sits; with the
    pages hidden it's at the top of the thin strip, in the same place; from the keyboard, Tab to the
    arrow and press Return or Space;
  - **View ▸ Typeset Pages** (or the View tab's Typeset Pages button). You stay in Pages Beside:
    it only hides or shows the pages.
  To bring them back, drag the strip out to the left (the pages come back as wide as you drag),
  double-click it, click its arrow (‹), or use View ▸ Typeset Pages again. With the bar clicked, ←
  or Return brings them back too. They come back at the size you last gave them, and prose
  remembers whether they were hidden, as it remembers their size.
- **In a very small window** (for example with the Navigation pane, comments and a side pane such as
  the Thesaurus all open), where even the strip of small pages wouldn't leave room to type, the
  pages are hidden for you; this isn't remembered, and they come back when the window is wide
  enough. Click the arrow if you want them anyway.
- If you used Draft before, prose now opens in Pages Beside with the pages hidden, which looks and
  works as Draft did, and the status bar says so once.
- Documents don't store a view; the view is yours, for every document. The first time you see Pages
  Beside, a line in the status bar says how it works and where the other views are.

**The cursor at the dotted lines.** The dotted "Page 4" lines, the dashed "Column 2" lines and, in
Print Layout, the gaps between sheets don't get in the cursor's way:
- **Click on a line, on its label or in the small gap round it** and the cursor goes to the nearer
  line of text, at the spot you clicked; drag from there to select, or Shift-click to stretch a
  selection to it. (Before, such a click could put the cursor at the start of the line below, or not
  move it at all, so that typing or a drag then happened wherever the cursor last was.)
- **Click to the right of the end of the line above a dotted line** (or press → or ⌘→ along it) and
  the cursor sits at the end of that line, as it would at the end of any line; what you type there
  carries on along it. Click at the start of the line below to type there.
- **↑ and ↓** go to the very next line of text, over the dotted line, at the same distance along.
- **The text stays still as you type.** On macOS 27 the text could jump up the window by a few lines
  when you typed near a dotted line, while your typing still went in the right place; it no longer
  moves, and it stays put too when the pages catch up with what you typed.
- **Spaces at the end of a line** each take room at the end of that line (or wrap to the next),
  so → steps between two spaces there one at a time and a click can reach
  either side of them. (Before, they sat out in the margin, and the cursor seemed to jump past them
  into the next line.)
- **To type without the lines,** turn off View ▸ Break Markers (View ▸ Page and Column Break Markers
  in the menu bar): the text runs on with no dotted or dashed lines in it, and the pages are laid out
  as before. Print Layout keeps its sheets and drops only the "Column 2" lines. Your choice is kept.

**Moved figures in Print Layout.** When a figure prints on a different page from the one it's
typed on, Print Layout shows it where it prints, so each sheet is as long as its printed page:
- **On the sheet of the page it prints on:** a light outlined box, the height of the figure and its
  legend as printed, says "Figure 2 prints here · typed on page 6". It sits at the figure's place on
  that page: the top, the bottom, or under the text that starts the page.
- **Beside that sheet, on the left:** a picture of the figure with its number ("Figure 2 · top of
  page 5"), level with the box. It stays in view while you scroll past the box, and stays the same
  size on screen at any zoom (a little smaller in a narrow window).
- **Where it's typed:** a slim bar ("Figure 2 prints at the top of page 5", the start of its legend,
  Keep Here). Click the bar to open the figure there in full: legend, Replace Picture, width, crop,
  Keep Here and the Picture tab work as before. It closes again when you click elsewhere in the
  text, and the text you clicked stays where it is on screen.
- **Click the box or the picture** to go to the figure where it's typed, selected and open. **Drag** either one to
  give the figure another place (Choosing where a figure goes on the page, above).
- **Stays in the text as before:** a figure set to Keep Here, and one that prints on the page it's
  typed on. Pages Beside (no sheets) keeps every figure in the text, with the grey note under it.
- The boxes and pictures follow your typing, and update each time the pages are typeset again.

**The ribbon follows what you select.** Select something and its tab opens; click the empty page
(or the grey round it) and you're back on Home. Objects with tools of their own get a tab that
appears at the end, in colour, while they're selected.

| What you select or click in | Tab |
|---|---|
| A figure, or a panel label in its legend | Picture (it stays while you type in the legend) |
| A table, its cells, or a table note's marker | Table (it stays in the table's caption and notes) |
| An equation | Equation |
| A code box | Code (Language, Remove Box) |
| A citation, a cross-reference, a Table of Contents or List of Figures/Tables | References |
| A comment's words or its card, someone else's tracked change, a Response to Reviewers' line reference | Review |
| A value linked to R, a footnote, a page break, a data file, the linked Supplementary Information | Insert |
| The authors' block under the title | Layout (Document Info) |
| Selected text, a heading or the title | Home |
| The empty page, or the grey round it | Home |

Click back into plain text and an object's tab (or References or Review, opened by the
selection) goes back to Home. A tab you open yourself stays when you click in plain text, until you
select something else. Inserting a picture, table or equation opens its tab too. View ▸ Switch
Ribbon Tabs Automatically (or View ▸ Auto-Switch Tabs) turns the switching off; the Picture, Table,
Equation and Code tabs still appear. Only your own clicks and arrow keys switch tabs: typing, Find,
Go To and the panes' Next buttons don't. Your own tracked changes don't open Review, so writing with
Track Changes on doesn't flip tabs.

- **Dialogs.** Any dialog can be dragged by its title, to see the document under it; double-click
  the title to centre it again.
- **Pages.** The page breaks in the text are where the typeset pages break. They catch up a fraction
  of a second after you stop typing. The Typeset Pages pane on the right shows the real pages,
  exactly as File ▸ Export as PDF gives them (large, beside the text, in Pages Beside).
  - **Clicking a page** takes you to what you clicked on it: a figure or table is selected, a line
    of text puts the cursor at the start of that line. Clicking a page's margin takes you to the
    top of that page: to the figure printed there first, or to the middle of the paragraph that
    carries on from the page before. What you went to sits near the top of the window (below the
    Find bar, if it's open) and is lit up for a moment. This works at any zoom, in two columns, and
    straight after typing, before the pages have caught up.
  - **A figure that prints on another page** (moved to the top of the next page so the text fills
    the page) counts as on the page it prints on: the status bar and the Typeset Pages pane say
    that page while it's at the top of the window.
- **Figures.** Insert ▸ Picture, or dragging the file onto the page, places PDF, SVG, PNG, JPEG,
  TIFF, GIF, WebP, BMP and HEIC pictures at their true size, so 5 pt text stays 5 pt. An SVG is
  kept as a vector PDF of the same size (its lines and text stay sharp); the others become PNGs
  at their own resolution. Save an EPS as a PDF or SVG first. Each figure shows its size and whether it fits the journal's columns. A
  figure stays linked to its file: re-export it from R or mosaic and it updates in the document.
  A PDF of several pages (all the main figures printed into one) opens a picture of each page:
  click one, or ⌘-click or Shift-click several to place each as a figure of its own, in order.
  Right-click a figure ▸ Choose Page… shows another page of its PDF.
- **Adding a big figure.** When adding a figure takes more than a second (a large picture, a mosaic
  document, several files dropped at once), the status bar shows the file's name, what prose is
  doing with it and how far it has got ("2 of 3" for several files), with a **Cancel** button; once
  it's in, "Added main_figures.mff" shows for a moment. Keep typing meanwhile: the figure goes where
  you were when you added it, and one ⌘Z takes out everything that add placed. Cancel leaves the
  document exactly as it was. Opening a Word or LaTeX file with many pictures, and Bring Back from
  Google Docs, show the same bar.
- **mosaic documents as figures.** Insert ▸ Picture, dragging, or pasting a file copied in Finder
  also places a mosaic document (main_figures.mff) itself. prose has mosaic draw it (a few seconds
  for several pages; the status bar shows how far it has got), then shows its pages to choose from,
  as for a PDF of several pages. Each figure stays linked to the .mff:
  - **It follows the file.** Each time the .mff is saved, by you or by mosaic's AutoSave after an
    R plot in it changed, prose draws it again and the figure updates by itself, keeping its place
    and crop ("Fig. 2 updated from main_figures.mff"; ⌘Z puts it back). A file still being saved is
    read once it's complete. prose never writes to your .mff and doesn't read the R plots itself:
    what mosaic saved is what's shown.
  - **Pages that move.** Each figure follows its own page in mosaic, so adding, removing or
    reordering pages there doesn't swap figures. A figure whose page was removed is left as it is.
  - **AutoSave.** If the document's AutoSave is off in mosaic, prose says so once when you place it:
    R plot changes then reach prose when you save the document in mosaic.
  - **Alt text and panel letters** come from the document, as for a figure exported from it.
  - **Without mosaic** (a co-author, say), the figures still show and export as they are; prose
    asks for mosaic only to place a mosaic document or to draw one again.
  - **Figures placed the older way**, an exported PDF with its .mff beside it, keep working as they
    are. Right-click one ▸ **Link to the mosaic document** to have it follow the .mff instead (same
    page; ⌘Z undoes it); Check for Submission lists them too, with a Fix that links them all.
- **Replace Figure File.** Right-click a figure ▸ Replace File…, or Insert ▸ Replace Figure File…,
  puts several figures onto a new file at once: a PDF of several pages or a mosaic document, as when
  you've made all your figures again. Choose the file, then which figures:
  - **Every figure from the same file as this one** (where it starts): each keeps its page number
    (a mosaic document's page is followed even if it moved).
  - **Every figure in the document, in order**: the first takes page 1, the second page 2, and so
    on, for figures placed from files of their own. That's the main figures, or the supplementary
    ones when the figure you clicked is in the Supplementary Information.
  - **The list** shows each figure as it is now and the page it will take, both as pictures; each
    row's menu picks another page, or "Leave as it is". Pages no figure takes can be placed as new
    figures after the last one (unticked to start). When everything lines up, Replace does it at
    once.
  - Each figure takes its new page's own size and automatic crop, as if just placed; its legend,
    its place and any alt text you wrote yourself stay. One ⌘Z puts every figure back.
- **Cropping figures:**
  - **Automatic:** placing a figure cuts off the empty space above and below its drawing, and
    keeps its width. A sliver of white, 0.5 pt (0.18 mm, the margin your R figures keep), is left
    above and below the drawing so its edge is never shaved (none where the drawing touches the
    page's edge); a pale background band counts as drawing. Figures cropped before this change
    get the same sliver once, when their document is next opened; a crop made by hand is left as
    it is. The note under the figure says how much went; click "show the whole page" to undo it.
  - **By hand:** select a figure and click Picture ▸ Crop (or "crop by hand" under it). Drag the
    handles on its edges, or type the millimetres to cut off each side. Enter or Done keeps the
    crop; Escape or Cancel puts it back.
  - **After a re-export:** a figure re-exported from R or mosaic is cropped to its new drawing,
    replacing a crop made by hand.
  - **In every output:** the crop shows in the pages, the PDF, the journal LaTeX and Word.
- **Citations.** References ▸ Insert Citation searches your libraries:
  - **archive:** your archive libraries are searched first, whether archive is open or not, and each
    paper says which library it's from. A paper cited from archive keeps where it came from, so
    archive's **Cite in prose** and papers dragged from archive's list become citations too.
    Without archive on this computer, prose shows nothing of it: no archive menu items, buttons,
    settings or notices.
    - **Preprints since published:** when a preprint in your library has a published paper archive
      knows of, Insert Citation lists the paper in the preprint's place, with the preprint under it
      (marked "preprint"). Citing a preprint like that, by clicking it, dragging it or pasting its key
      (`[@key]`), cites the published paper; a notice says so, with **Cite the Preprint Instead**. A
      paper archive found but hadn't added yet is added to your library first, linked to its preprint.
      To always cite what you pick, turn off References ▸ Sources ▸ "Cite the published paper when a
      preprint has one". A preprint whose own DOI an app found and nobody has confirmed is cited as
      itself, and its published paper is never added, linked or swapped in for it, here or in the two
      places below, until you confirm that DOI in archive (Review DOIs Found by Title): the link to its
      paper may have come from that very DOI's record. Published Versions says so for each.
    - **Already cited:** citations in a document never change by themselves. When you open one that
      cites preprints since published, a notice lists them (each with its journal and year, ticked):
      **Replace** cites the published paper wherever each ticked preprint is cited, in one step that
      Undo takes back (as tracked changes when Track Changes is on); in archive the preprint is folded
      into its paper first, if it isn't yet. **Not Now** stops the notice for those preprints in that
      document; References ▸ Published Versions lists them whenever you want them, and the References
      pane marks each one with Replace. Until it's replaced, a preprint keeps its own details in the
      reference list. References ▸ Sources ▸ "When I open a document, tell me which preprints it cites
      have since been published" turns the notice off.
    - **A document's papers you don't have:** when a document you open cites papers that aren't in
      your library, a notice says how many, with **Add Them**; nothing is written to your library
      until you choose it, neither those papers nor the keys the document cites papers you have by
      (Add Them adds both; a document with only such keys asks with **Add Their Keys**). Settings ▸
      Citation Sources has "add them without asking". A paper that is in your library's Trash is said
      to be there and is never added again unasked: **Restore from Trash** puts the same reference
      back, **Add as New** adds a fresh one. A paper your library may already have (cited by a key
      one of your references has, or with nearly the same title) is never added as a second copy:
      the References pane asks **Same Paper** or **Different Paper**, and only Different Paper adds it.
    - **Details that differ from your library:** the References pane marks a reference whose details
      in the document differ from your library's, italics and capitals included, with **Use Mine**,
      **Use Theirs** and **Update My Library**. Use Mine (and **Use Mine for All** on the notice)
      first shows each detail that would change, the document's beside your library's, and takes
      only what you tick, as one step Undo takes back. Update My Library shows what your library's
      reference would become and asks first; the document's verified mark goes with its details.
      Where a verified reference would give way to details no one has verified, it is said and left
      unticked. Use Mine for All also lists the papers your library may have under another key or
      title, never ticked; ticking one says it is the same paper, and its key is added to your
      library's reference. Citing a paper the document already has, from
      a library whose details have changed since, offers the new details with **Compare…**; Combine
      lists the references a co-author's copy gives other details for, and takes theirs only where
      you tick.
  - **Zotero:** Zotero 7 or later, with Zotero ▸ Settings ▸ Advanced ▸ "Allow other applications on
    this computer to communicate with Zotero" turned on, and Zotero open. prose searches My Library
    as you type. A paper entered twice is listed once, and Zotero papers get keys like
    `hallett2019leaf-46a4`, the same however often the paper is cited.
  - **Paperpile:** in Paperpile, Workflows and Integrations ▸ BibTeX export as a private web link.
    Paste the link in References ▸ Sources. prose checks it for new references every minute,
    downloading only when it has changed. **Update Now** in References ▸ Sources downloads it
    straight away, and the dialog shows how many references prose has and when they were last
    updated.
  - **A BibTeX file on GitHub** (Paperpile can keep one there) works the same way: paste the file's
    GitHub page or its Raw link. The repository has to be public; prose can't sign in to GitHub.
  - **Sync Zotero and Paperpile** (References ▸ Sync Libraries) copies papers between the two, so
    each has every paper; nothing is removed from either:
    - **The same paper:** the same DOI, else the same title and year.
    - **Into Zotero:** papers Zotero lacks go straight in, as Paperpile's own entries, through
      Zotero's importer and into the collection selected in Zotero.
    - **Into Paperpile:** Paperpile only takes papers from a file, so the ones it lacks are saved,
      from Zotero's own export, to a file you upload there (Add Papers ▸ Upload).
    - **Not copied:** PDFs and notes stay where they are.
  - **.bib files:** add them in References ▸ Sources.
  - **Searching:** type any word from the title or any author's surname (the first author's or
    not), in any order. Part of a word is enough ("polyp" finds polyploidy), accents don't matter
    ("Muller" finds Müller, "Bradai" Bradaï), and so do a given name, the year, the journal, the DOI
    and the citation key. A citation typed as it prints works too: "Smith et al., 2020". The best
    matches come first (a paper by Li before those with "li" inside a word), and Zotero's whole
    library is searched this way, not only its titles and names.
  - **Choosing:** click a paper to add it to the papers chosen, listed at the top of the window.
    The window stays open, so you can search again and add more; click a paper again, or its chip at
    the top, to take it out. **Insert** (or Return) cites the chosen papers as one citation, in the
    order you chose them. A double-click cites a paper straight away (with any already chosen). With
    none chosen, Return cites the paper marked in the list (↑ and ↓ move the mark), and ⌘↩ (or ⇧↩)
    adds the marked paper to the chosen or takes it out. Escape closes the window without citing.
    The list stays the same size while you search, so nothing moves as you aim.
  - **Citations side by side become one:** a paper cited right next to a citation (nothing but a
    space between them: archive's Cite in prose, a paper dropped there, or Insert Citation used once
    per paper) joins it, so the journal's style prints them together ("1–3", "(Smith, 2020; Jones,
    2021)"). Citations already side by side in a document are joined when it opens, and a notice
    says how many, with **Keep Separate**. ⌘Z takes a join back, and Track Changes tracks it like any
    edit. Only citations in brackets join, and never one that's part of a tracked change.
    Right-click a citation ▸ **Join Citations Side by Side** turns this off (or on again) for the
    document.
  - **How a citation reads:** right-click a citation and choose one of four forms; the menu shows how
    each would read:
    - **Author in the Sentence:** "Smith et al. (2020) showed…". In a journal that numbers its
      citations: "Smith et al. [3]".
    - **In Brackets** (the usual one): "(Smith et al., 2020)", or the journal's number.
    - **Year Only:** "(2020)", after a name you've typed yourself.
    - **Author Only:** "Smith et al." The paper is still cited: it stays in the reference list and
      keeps its number.

    **Text Before and After…** (also in **Edit Citation**, or double-click the citation) adds words
    inside the brackets: "see" before and "Fig. 3" or "p. 12" after gives "(see Smith et al., 2020,
    Fig. 3)". The words after print exactly as you type them, in every journal. Several papers in one
    citation in the sentence read "Smith et al. (2020) and Jones (2019)". ⌘Z undoes a change of form.
    Each citation keeps its form when you switch journal, and the pages, PDF, Word and LaTeX all
    print it (LaTeX as natbib's `\citet`, `\citep`, `\citeyearpar` and `\citeauthor`).
  - **Add by DOI** (References ▸ Add by DOI, Insert ▸ Citation by DOI or PMID): paste a DOI, PMID or
    PMCID (or its doi.org or PubMed link). The paper's details come from its registry (Crossref,
    DataCite or bioRxiv, read the way Check References and archive read them, with the year of the
    print issue) or NCBI, it's cited at the cursor, and, ticked when Zotero is open, it goes into
    Zotero too.

  Cited references are copied into the document, cited in the journal's style, and listed at the end.
- **Journal names** (References ▸ Journal Names, or at the top of the References pane): the reference
  list prints each journal's full name, exactly as the reference stores it, or its abbreviation.
  prose's own styles (bioRxiv house style, the thesis and letter templates, General) start with
  full names; a journal's style starts the way that journal prints them. The choice is the
  document's own, one step Undo takes back. A reference that stores only an abbreviation keeps it
  unless the list itself gives that journal's full name; Check References says which ones need
  their full name added. Abbreviated, every journal prints one way, in the style's form ("Proc. Natl
  Acad. Sci. USA", "J. Exp. Bot."): the reference's own short name, else the NLM Catalog's for its
  ISSN or name; a journal with none known prints its full name, and Check References says so. The
  choice goes into every export: the PDF, Word, Google Docs, the LaTeX package's BibTeX file (the
  chosen name as `journal`, the other beside it) and Export References' BibTeX and RIS.
- **Authors and pages as stored:** a list of authors cut short ("and others", in any capitals, or
  "et al.") prints "et al.", and Check References asks for the missing names; Export References
  keeps it cut short (BibTeX's "and others", RIS's names and a note saying so). An article number
  with a hyphen ("e00123-16", "e12-3") prints exactly as stored, wherever it is kept; a page range
  ("1201-1209", "12.7.1-12.7.20", "201-209.e5", "0123-0130") prints with an en dash, without a
  "pp." stored before it (the style adds its own). A DOI stored as a link or with a label
  ("https://doi.org/10.…", "doi:10.…") or a full stop after it prints once, as the DOI itself, in the
  list and every export.
- **Export References** (References ▸ Export References, File ▸ Export References…): the references
  the document cites, as a file anyone can import into their own reference manager, whether or not
  the papers are in their library: BibTeX (.bib: Zotero, Paperpile, Mendeley, JabRef, LaTeX), RIS
  (.ris: EndNote and most others) or CSL JSON (.json: every detail, as prose keeps them). Titles are
  kept exactly as they are (no "Helianthus Annuus"), with DOIs and PubMed IDs. A citation the document
  has no details for is named and left out. The format you chose last is chosen next time. An
  article number with a hyphen keeps a plain hyphen in the exported .bib, so reference managers read
  it as stored; run through BibTeX directly, that file prints it with an en dash, which the LaTeX
  package's own .bib avoids.
- **Check References** (References ▸ Check References; Check for Submission shows the last results):
  the papers cited, each with its fix:
  - **Retracted** (or with an expression of concern), from the Retraction Watch database that
    Crossref publishes. prose downloads it once a week and keeps only a small index of retracted DOIs
    (about 0.9 MB for 64,000 papers), never the 68 MB file. A paper it lists is never marked verified:
    the details check says so for that reference too, as it does for a registry's own retraction
    notice. When the list can't be downloaded or read, the check says so and goes on with each
    registry's own notices.
  - **Published since:** a preprint that has come out in a journal (bioRxiv's and medRxiv's own
    record, else Crossref's): Use the Published Version swaps in the paper's details, its key and
    citations kept, as one step Undo takes back. For a preprint whose own DOI an app found and nobody
    has confirmed, no published version is offered (no Use the Published Version, and Update All
    leaves it): the row says to confirm the DOI in archive (Review DOIs Found by Title) first.
  - **No DOI:** Crossref's record for a paper with the reference's title (its title, authors,
    journal and year), shown beside the reference with the question whether it is this paper. Only
    **It's This Paper: Add the DOI**, clicked for that one reference, puts the DOI in, and then it is
    yours, as one you typed. Nothing adds such a DOI by itself or to many references at once.
  - **The same paper twice** (the same DOI, or the same title and year): Merge, its citations all
    by the first key (one step Undo takes back).
  - **Details:** each reference's details against its registry's record (Crossref, DataCite,
    bioRxiv) and a second, independent index (a PubMed or PubMed Central record NLM has reviewed,
    through Europe PMC, else PubMed itself; a copy of the registry's own record, such as a preprint
    server's, a preprint's own PubMed record, a citation still as the publisher supplied it, or Europe
    PMC's from its other sources, is shown with its source but never counts; an index's author list
    cut short, "et al.", never confirms the authors), with progress and **Stop**: every detail that prints (authors with their given names,
    editors, title, journal and its short name, year, volume, issue, pages, article number,
    publisher, place, edition, version, type, DOI, and the address where the reference prints it).
    Offline, the checks that need no connection still run (a journal
    name that is an abbreviation, a preprint without its server, a protocols.io DOI typed as a
    preprint, the same journal written two ways in the list). Each finding is said in words.
    A reference changed while the check runs (a DOI added, the published paper used, an Undo) is
    checked again as it is now, never marked from what it was.
    An author list that doesn't line up with the registry's, place by place (another person, another
    order, a different count), is one finding: Check References shows both whole lists, the names
    that differ marked, and nothing in it starts ticked; **Dismiss** then keeps your whole list.
    **Replace with the Registry's Record** shows this document's value beside the proposed one,
    detail by detail (authors name by name, the names that differ marked); only the ticked ones are
    taken, as one step Undo takes back. Only a repair that keeps every detail right starts ticked: an
    initial the registry gives, a missing detail both indexes give, a DOI written with its address or
    a full stop taken back to the DOI alone; another DOI, another year, or a change to who an author
    is, never does. A change only a house style asks for (the full stops or spaces of initials, a
    preprint's number taken out of the pages) and one the paper's PDF or the publisher's page bears on
    are yours to tick: each says why under it. A second proposal beside one (every name as the
    registry gives it) is never ticked for you.
    Some findings are notes, never errors: pages the registry gives doubled ("101-101"), and words of
    a title that one source sets in italics and another doesn't (the finding names which source set
    which words; you decide).
    **Dismiss** keeps a detail as it is (an author's name: that one name). A few findings can't be
    set aside (an author entry that isn't a name, a reference or a registry record the check
    couldn't read): correct the reference where it comes from, or take the registry's details; until
    then it prints as it is held. A detail that prints but
    that the registry can't confirm (a short journal name it has none of, pages a chapter's record
    leaves out, a program's address, a given name it gives only as initials) can't be confirmed by
    it: **Confirm These Details** lists each one with the value the reference holds (authors: only
    the names no one has confirmed), none ticked;
    tick each after checking it against the source itself, say what you checked it against, and it
    is recorded with your name (one step Undo takes back). A source no registry knows (a report, a
    newsletter, a web page) can be **Approved by Hand** once you have read it, saying what you
    checked it against. A registry's answer more than a day old marks nothing: the check says so
    and offers **Check Again**.
  - **A DOI an app found:** a DOI archive found for a reference (by its title, or from its PubMed
    record) rather than one that came with the paper or that you typed is not verified until a person
    confirms it is that paper's. Its registry agreeing proves nothing, since the details filled in
    from that record came with it. Check References says how it was found and which details came with
    it. It offers no Dismiss, no Approve by Hand and none of that record's values. Confirm the DOI in
    archive (Review DOIs Found by Title, where its record is shown beside the registry's; **Show in
    archive** opens it there), or take the DOI off the reference. When your library doesn't list it
    there (the reference isn't in your library, or your library holds that DOI without saying how it
    came), **Add to My Library** puts it there first: on this reference in your library, or added to
    it, linked to this document's copy (one step Undo takes back). prose doesn't confirm one itself: a
    confirmation counts only where your own library keeps it, on this same reference, and prose reads
    it from there before each check and each export. Another reference holding the same DOI (in
    another library, a duplicate, another paper) never confirms it, and a DOI your library holds
    without saying how it came doesn't either. A confirmation a file carries, yours or a co-author's,
    never counts.
    How the DOI came goes with the reference everywhere (a saved document, Add to Library, Update My
    Library, Combine, a .bib file, the LaTeX package's references.bib, Export References, a Word
    file), never who confirmed it or when,
    and it never prints. No verified mark goes into your library for such a reference.
    A published paper that came into your library only through such a preprint (linked to it, or with
    it folded in) is held the same way: Check References names the preprint, and the paper is verified
    only once you confirm that preprint's DOI, or the paper's own, in archive (Review DOIs Found by
    Title). archive notes the hold on the paper itself, so a document's copy of the paper keeps it
    wherever it goes, nothing done to the preprint (the Trash, another DOI typed on it) clears it, and
    citing the preprint never puts the paper in its place while it holds. Only your confirmation in
    your library clears it.
  - **Held by archive's check of the PDF or the publisher's page:** archive can read a paper's PDF
    and its publisher's page and compare them with the reference. When one prints a detail otherwise
    (another volume, other pages, a title in other capitals), archive holds the reference, and the
    hold goes with it everywhere a reference goes: cited from your library, a saved document and
    History, Use Mine, Update My Library, Add to Library, Combine and a co-author's save, Merge,
    Export References, a .bib or RIS file, a Word file. prose has no PDFs and doesn't read the page,
    so it never clears a hold itself: the reference is not verified, counts as needing checking in
    the References pane, Check References, Check for Submission and before an export, and the finding
    names the detail and which source printed what. Settle it in archive, where the PDF is (correct
    the reference, or set the finding aside there); prose reads your library's holds before each
    check and each export. You can also set it aside in Check References, once you have checked the
    source yourself.
  - **Two indexes:** a registry is sometimes wrong or short (an author left out, the first page
    only), so a detail counts as confirmed by the indexes only when the DOI's registry and the second
    index both agree with the reference. Where they disagree, the finding names the detail and both
    values, and nothing is ticked for you. Where the second index doesn't have the work, couldn't be
    reached, or is switched off (Settings ▸ References ▸ **Check references against a second
    index**, on to start with), nothing is marked from the indexes alone: you confirm those details
    against the source. The DOI is sent with the work's title (to find a correction or retraction
    notice under that title), or the title alone when the DOI finds nothing; nothing about you. Books,
    chapters, reports, theses, data and software, a preprint that doesn't name its own server ("openRxiv",
    the company that runs bioRxiv and medRxiv, isn't a server's name), a preprint no independent index
    has, a title in
    capitals, a first page alone, and a year where the registry's own dates disagree always need your
    own confirmation, and a repair the app isn't sure of never starts ticked: it says why under it.
  - **Verified:** a reference whose every printed detail is confirmed, with nothing left open, is
    marked verified, and the mark says how: by the two indexes alone, by the two indexes and a person
    for the details they can't confirm (named), or by hand. A journal article's date is confirmed by
    its year (it prints only the year): when the month held isn't the registry's, the mark says the
    year only. The mark stays with the reference, in the
    file and in archive. Any later change to what prints (a volume, a page, an italic) undoes it,
    and the reference needs checking again; so does a mark made before every printed detail had to
    be confirmed (before December 2026: it no longer counts, and the pane says why), and one made
    under earlier checking rules (it reads "Verified under earlier rules" until Check References
    checks it again under today's; the count at the top opens Check References). The
    References pane shows each reference's mark (point at it for the details each confirmed) and
    the count at the top ("127 of 127 verified", or "3 need checking", which opens Check
    References); Check References and Check for Submission also say how many rest on a person.
  - **Before a reader sees them:** an export or a send (PDF, Word, LaTeX, the submission package,
    Google Docs, Export References) first lists the references it would print that aren't verified,
    with **Check References** (Return) and **Export Anyway** (a click, for that export only; Esc
    cancels). A supplement kept in a file of its own prints its own references in every export but
    Send to Google Docs, so the ones its text cites are listed too, under its name, read from its file
    as the export reads it. If that file can't be read (moved or renamed), the export stops and says
    so. A reference whose DOI an app found and nobody has confirmed is listed with where to confirm it,
    and one held by archive's check of the PDF or the page with where it is settled.
    Settings ▸ References turns this off; each export then says
    how many references aren't verified ("Reference check is off: 2 references are not verified"),
    without stopping. Check for Submission counts them too. Saving never waits for it. References that arrive in an import, a paste or a
    BibTeX file are checked at once without a connection, and what's found is said.
  - **A check a service refused part-way:** a registry or index sometimes asks to be left alone for
    a while in the middle of a check (too many requests in a short time). prose then leaves that
    service alone for 30 minutes and says how many references couldn't be asked and which service
    refused; none of them is shown as checked or marked verified. **Check These Again** asks for
    just those, once the pause is over. archive keeps its own pause: a check run in both at once may
    be refused sooner.
  Only DOIs, PMIDs and titles leave your computer: to Crossref, DataCite, bioRxiv and NCBI.
  prose's own words for these checks are in English (prose is in English throughout).
- **In-house templates.** *bioRxiv (house style)* is a preprint layout of prose's own, for papers
  posted to bioRxiv:
  - **Look:** US Letter, Arial 11 pt, blue Heading 1s, a running head, page numbers at the bottom
    left, bold "Figure 1." legends and bold references
    to figures ("**Fig. 2b**"), and Nature's citation style.
  - **New documents:** File ▸ New with it starts from the template's sections (title block,
    Abstract and Short summary through References). They're ordinary text, to edit or delete.
  - **Paragraph indents:** under each heading the first paragraph starts flush and
    every later paragraph has its first line indented by one tab (0.5 in), whatever sits between
    them (a figure, a table, a list, an equation). It's the same in the typing view, Typeset Pages,
    the PDF, LaTeX and Word. In Word the first paragraphs are in the **First Paragraph** style and
    the later ones in **Body Text**, which carries the indent (Format ▸ Paragraph shows it), so
    changing it there changes them all. The front matter (the authors and anything above the first
    heading), list items, quotes, tables, legends, footnotes and the references aren't indented,
    nor is a paragraph you've centred or right-aligned.
  - **Figures:** in the PDF and LaTeX, figures placed in the text appear again together under
    Figures.
  - **Figure sizes: any size that fits a US Letter page.** A
    figure can be any width up to the text width (7 in, 177.8 mm) and any height up to the text
    height (9.5 in, 241.3 mm), legend aside. There are no fixed widths: "one column" (3.375 in) and
    "full width" (7 in) are just handy sizes to make figures at in mosaic, and a figure's size line
    under it says which it fits.
    - **Up to 180 mm wide** (a Nature double-column figure) is fine too. Such a
      figure, or one taller than 9.5 in, is printed slightly smaller to fit the text area (180 mm:
      at 98.8%), in Typeset Pages, the PDF, the LaTeX package and Word. The size line says so. The
      typing view shows it at its true size.
    - **Check for Submission** only warns (not an error: it's a preprint) about a figure wider than
      180 mm or taller than 9.5 in. Figure Sizes (Layout ▸ Resubmission) and Layout ▸ Journal say
      the same.
    - **Panel letters are lower case:** legends start each panel's description with "(**a**)",
      references in the text read "Fig. 2b" ("Figure 2b" at the start of a sentence). mosaic's
      bioRxiv labels are bold lower-case a, b, c in 8 pt Helvetica, so Check and Relabel compare
      the figures from mosaic with those.
  - **Two columns:** the title, authors, Abstract, Short summary and
    Graphical abstract run across the page. From Introduction through Author contributions the
    text is in two columns, 3.375 in wide with 0.25 in between, starting on the same page. Figures,
    Tables, Supplemental Materials and References are one column again, from a new page.
    - **Which sections:** prose goes by the kind of section, not its exact name, so "Background"
      starts the columns too and "Literature Cited" ends them. With headings it doesn't know, the
      columns start at the first heading after the front matter.
    - **Figures and tables:** one at most one column wide (85.7 mm, Layout's "one column" width)
      sits in its column. A wider one spans both columns at the top or bottom of a page, with its
      legend, as journals print wide figures. That includes any width in between: a 120 mm figure
      spans both columns, centred, with white space either side. Keep Here can't hold a wide figure in the middle of
      two columns, so it still goes to a page's top or bottom. Position on Page chooses which, and
      the column of a narrower one.
    - **Where you see it:** Typeset Pages, the PDF, the LaTeX package and Word. The typing view
      stays one column.
    - **Print Layout and Pages Beside:** one sheet (or dotted page break) per printed page, as with any
      journal, so the page count matches. A light dashed line marked "Column 2" shows where each
      printed page's second column starts. The pages at the end that hold only what isn't typed in
      the text (the reference list, the figures repeated under Figures) are empty sheets at the end.
    - **In Word:** the file has the template's sections: a one-column section for the front matter
      (its last line is the Introduction heading, as in the template), a two-column section for
      the main text, a one-column section of its own for each wide table (and a wide figure set to
      Keep Here), and a one-column section for the end, after a page break. The References follow
      in it. Other wide figures float across both columns at a page's top or bottom (see Export as
      Word, Figures float).
    - **Line numbers** (Submission Version): each column's lines are numbered in its own margin,
      the left column's on the left and the right column's on the right. Word numbers them per
      column as usual. In the PDF and LaTeX, the front matter above the columns isn't numbered
      (the numbering starts at Introduction). A Response to Reviewers reads the numbers from both
      margins.
    - **Long front matter:** if the front matter doesn't fit on the first page with room for
      the columns, it gets pages of its own and the columns start on the next page. A page break
      typed after the front matter does the same.
  - **The authors under the title** are made from Document Info, so the order, the affiliation
    numbers and the correspondence line can't drift apart. You don't type them: they're one block
    that follows Document Info. (Every journal shows the block, not only this template: where the
    journal prints the authors in its own title block, the block shows what that title block
    prints, says so under it, and is printed once.)
    - **Copy ▾** (top right of the block, when the pointer is on it): **Names Only** ("Ana López,
      Li Wei and Sam Kerr"), **Names with Affiliation Numbers** (raised in the formatted copy,
      superscript characters in the plain text: "Ana López¹,²*"), or **Full Author Information**
      (the author line, the affiliations and the correspondence line). Each goes on the clipboard
      formatted and as plain text, and the button says Copied.
    - **What it prints:** the names (in bold) in Document Info's order with their affiliation
      numbers raised (an asterisk for each corresponding author; an author can have several
      affiliations, "1,3"), the affiliations, and "\*Correspondence to:" with the corresponding authors'
      e-mails. The affiliations are numbered in the order they first appear in the author line,
      as journals number them, so moving an author renumbers them. An affiliation no author has
      isn't printed (Check for Submission says so).
    - **Changing it:** click the block, and Document Info opens at the author or affiliation you
      clicked. Typing over the block doesn't change it; prose offers Document Info instead. ⌘Z
      takes back a change made in Document Info, the block's with it.
    - **In Document Info:** each author is a card. Move one by dragging its ⠿ handle, or with ↑ and
      ↓; × removes it. **Affiliations ▾** ticks the author's affiliations from the list below. The
      affiliations move the same way, and each shows the number it prints with (– for one no
      author has).
    - **Authors who contributed equally:** in Document Info, set **Contributed equally** on each
      of them to the same group: two co-first authors Group 1, two co-senior authors Group 2. Each
      group of two or more gets the journal's mark after the affiliation numbers (and after the
      corresponding author's asterisk), "Ana López¹†, Li Wei²†", and a note in the journal's words,
      "†These authors contributed equally to this work." The card shows the mark the group prints
      with (– for an author alone in a group, who isn't marked: Check for Submission says so).
      - **The journal's way:** most use †, then ‡; Cell Press, Molecular Plant and Genome Research
        number the note on from the affiliations ("³These authors contributed equally"); PNAS
        names the authors by their initials ("A.L. and L.W. contributed equally to this work.");
        PLOS Genetics marks the first group ☯ and the second ‡. Switching journals changes the
        marks and the note with it. Nature and Heredity allow one group: Check for Submission
        warns when there are more.
      - **Everywhere it prints:** the block, the typeset pages and PDF, Word, the LaTeX package
        (through the journal's own class), Copy ▾, the Submission Package's title page, Copy for
        Google Docs and the Submission Form (a "Contributed equally" field, and each author's
        co-contributors).
      - **Coming back in:** a Word file from prose, author lines typed with a † and its note (or a
        note naming the authors), and a LaTeX manuscript's `\equalcont`, `\equalauthors` or a shared
        `\thanks` all give Document Info the same groups.
    - **ORCIDs (not printed):** under the block, a grey list of every author's ORCID iD, "—" where
      it's blank. It's for you: it isn't on the pages, in the PDF, LaTeX or Word.
    - **Documents from before:** a document with the authors typed under the title has them read
      into Document Info once when it opens (the order as typed, the affiliations, the asterisks,
      the e-mails and the ORCID list), and the block takes their place. A note says how many
      authors and affiliations, lists anything that differed from Document Info (the typed version
      wins on order; Document Info fills what the typed lines lacked), and has **Undo**, which
      puts the typed lines back.
    - **Always straight under the title, above the abstract**, in the typing view,
      Typeset Pages, the PDF, LaTeX and Word. A document whose block ended up under the
      Abstract section (a switch to bioRxiv used to put the abstract first) has it moved back up
      when it opens, with a note and **Undo**; Check for Submission notes it too ("Move Them Up").
      An abstract kept in the abstract box prints after the authors as well.
  - **Running head** (the line at the top of each page, "Smith et al. Short title"): the first
    author in Document Info, "et al." when there are more, and Document Info's **Short title**.
    - **Setting it:** Layout ▸ Document Info ▸ Short title (the first box), or double-click the
      running head on the typeset pages. The box counts the
      words and characters as you type, the way the title is counted: "6 words · 37 of 50
      characters" against the journal's running-title limit, red past it.
    - **Without a Short title** it's the title's first six words, and Check for Submission
      suggests one. Without authors in Document Info (the template has them typed under the
      title) it has no author, and Check says so too.
    - **Whole running head (optional):** a box lower in Document Info that replaces the authors
      and short title with exactly what you type. Documents from before the Short title keep the
      running head they had there.
    - It's the same in Typeset Pages, the PDF, the LaTeX package and Word (the header).
  - **Adding another:** an in-house template is a folder in `prose/templates/` with a `house.json`
    (see `prose/templates/biorxiv_house/SOURCE.md`).
- **UC Davis dissertation.** *UC Davis Dissertation (PhD)*, listed under Theses:
  - **New documents:** File ▸ New with it starts with the front matter (dedication, Contents, List
    of Figures, List of Tables, acknowledgments, and the abstract under the title) and three
    chapters to rename.
  - **Pages:** US Letter, one-inch margins, Times New Roman 12 pt, double-spaced (single in
    footnotes, block quotes, tables, captions and reference lists). The title page and copyright
    page come first. The preliminary pages are numbered i, ii, iii and the chapters 1, 2, 3,
    centred at the bottom.
  - **Chapters** start a new page under "Chapter N". Figures, tables and equations are numbered by
    chapter (Figure 2.3), and each chapter ends with its own references.
  - **Chapters from your papers** (Insert ▸ Chapter from Paper): a paper's prose document as a chapter,
    read-only here and made again whenever the paper is saved (Open Paper to edit it there, Unlink
    to edit it here). Its title is the chapter's heading and its headings go down a level; its
    tracked changes are taken as accepted and its comments left out; its references join the
    dissertation's. Chapter Settings chooses what it has: a note on where it was published (from the
    paper's authors, title and journal, to rewrite with the citation), its abstract, its statements
    (acknowledgements, author contributions, data availability…) and its supplement as the
    chapter's appendix, where the supplementary figures and tables are numbered on from the
    chapter's (Figure 2.7). A moved project folder is found from the dissertation's folder.
  - **The title page** comes from Document Info, which asks for the dissertation's details: name,
    earlier degrees, major, degree, month and year, and the committee with its chair.
  - **Lists:** the List of Figures and List of Tables are in the Contents. A list with nothing in
    it is left out of the exports, since a page with only a heading would count as a blank page.
  - **The PDF to file** is accessible (tagged, PDF/UA-1) when every figure has alt text: click
    "add alt text" under a figure. A figure from mosaic takes its page's Description in mosaic
    as its alt text (and a new one when it's exported again), unless you've written your own. Figures that are PDFs go in as 600 dpi pictures, because an
    accessible PDF can't hold PDF figures yet.
  - **LaTeX** uses UC Davis's own `ucdavisthesis` class. **Word** has the same pages, for drafts.
  - **Rules:** they come from the class (2016). Graduate Studies' current pages still need
    checking (`prose/templates/ucdavis_dissertation/SOURCE.md` lists what to check).
- **Cross-references.** References ▸ Cross-reference inserts "Fig. 2", "Table 1" or "equation (3)",
  which renumber themselves when things move. It also lists the supplement's items ("Supplementary
  Table 3", "S1 Fig") and the headings: a heading goes in as its number ("Section 2.3", a
  dissertation's "Chapter 3"; its text when headings aren't numbered), its text, the number alone, or
  the page it's on. Click a cross-reference to go to what it refers to; double-click it to change that.
  - **Edit it where it stands,** as you'd edit text. Backspace straight after it takes off one
    character. Type another number and it links to that one: "Table 2" to "Table 3", "Supplementary
    Table 4" to "5", "equation (3)" to "(4)" (you can leave the bracket open, or type "Eq. 4"),
    "Section 2" to "Section 3". It links when you go on typing or move the cursor away. A
    reference that reads as a heading's words links to the heading whose words you type.
  - **A number that isn't there** ("Table 9") stays as you typed it, underlined, with a note saying
    so. It's never linked to something else. If you add that table while the document is open, the
    reference links itself.
  - **To put it back,** press Escape while you're editing it, or ⌘Z. With Track Changes on, the old
    reference is struck out and the new one put in.
  - **Right-click it** for Change Table… (or Change Equation…, Change Data File…, Change Heading…),
    which lists the document's own, and Remove Link, which leaves ordinary text. That text isn't
    linked again until you right-click it and choose Link to Its Table (or Equation, and so on).
  - **To take out the whole reference,** press ← to select it, then Backspace.
  Figure references work the same way, with their panel letters: see "Figure references follow the
  journal", below.
- **Abbreviations** (References ▸ Abbreviations): type the short form everywhere, and prose spells
  it out where it's first used ("single-nucleotide polymorphism (SNP)"), on screen and in every
  export. Nothing is written into the text, so moving a paragraph moves the definition.
  - **The page shows what prints.** Where an abbreviation is first used, the page reads
    "single-nucleotide polymorphism (SNP)" as ordinary text. The words prose adds have a faint
    tint so you can tell them from what you typed; nothing is struck through, greyed or made
    smaller. Point at the tinted words to see why they're there.
  - **Where first use restarts:** in the abstract (where the journal wants abbreviations defined
    again there; Science, Genetics, G3, Cell, The Plant Cell and Horticulture Research want none in it,
    so they're spelled out each time), in the main text, in each chapter of a dissertation, and in each
    figure legend and table where the journal asks (New Phytologist, The Plant Cell, Cell, Molecular
    Plant, The Plant Journal).
  - **Too few uses:** one used only once (in PLOS, fewer than three times) is printed as its long
    form alone, and that's all the page shows there too: "single-nucleotide polymorphism", tinted,
    without the "SNP" you typed. Use it a second time and the first use reads "single-nucleotide
    polymorphism (SNP)" again.
  - **The Abbreviations pane** (References ▸ Abbreviations, again to close it) lists every
    abbreviation: its long form, how many times it's used, and where it's spelled out in each part
    ("spelled out in the main text", "long form in the abstract", "typed out in Fig. 2's legend").
    Click a place to go there; ◀ and ▶ step to the previous and next use. Below that come
    definitions typed out in the text that prose hasn't taken in, each with Add (or Add All), and
    abbreviations used with no definition, each with Define… to type its long form. Edit List…
    opens the list to change or take one out, or to tick "All" and keep it for every document.
  - **Defining one:** type "single-nucleotide polymorphism (SNP)" and prose asks, just under it,
    "Add SNP as an abbreviation?". Nothing changes unless you click **Add**: then the text becomes
    "SNP" and the page still reads "single-nucleotide polymorphism (SNP)" where it's first used.
    Backspace straight after puts back what you typed. Click No, press Esc or keep typing and it's
    left exactly as you typed it. A Word file's typed definitions are listed in the pane when it's
    imported, for you to add; Check for Submission offers to take in any left in the text and lists
    abbreviations used with no definition (DNA, RNA, PCR and the like need none).
  - **List of Abbreviations** (References ▸ List of Abbreviations): the ones used, spelled out, for a
    dissertation's front matter.
- **Defined terms** (Insert ▸ Defined Term…), as LaTeX's `\newcommand`: a name for a piece of text,
  formatting and all, such as `\ecoli` for "*Escherichia coli* K-12". Type `\ecoli` then a space or
  punctuation and the text goes in (Settings ▸ LaTeX-style typing). Change the term once and every
  use follows, italics included; the pages, PDF, Word and LaTeX print its text.
  - **Making one:** select the text (with its italics) and choose Insert ▸ Defined Term… (or
    right-click ▸ Make a Defined Term…). prose suggests a name, and offers to make the other places
    the same text is typed into uses too. ⌘Z puts the text back. With nothing selected, Insert ▸
    Defined Term… lists the document's terms to put one in at the cursor, or New Term….
  - **The Defined Terms pane** (Insert ▸ Defined Terms, or the Abbreviations pane's second tab) lists each term: its name, its
    text, how many uses, ◀ and ▶ through them, Insert, Edit…, Save to My Terms and Delete… (its uses
    become ordinary text, reading as they did). On the page a use has a faint tint; right-click it to
    edit the term or make that one use ordinary text.
  - **My Terms:** terms you keep for other documents. Save to My Terms (or tick "Keep it in My Terms
    too" when you make one), then From My Terms… in another document copies them in. Each document
    has its own copy, so changing a term in one never changes another. A use copied into another
    document brings its term with it.
- **House style follows the journal** (Format ▸ House Style Follows the Journal): the small things
  each journal prints its own way, put in its way as you type, on paste, when you switch journals (a
  ticked item in the list) and from Check for Submission's Fix: P values (P or p, italic or not, spaces,
  a leading zero; R's 3.2e-05 as 3.2 × 10⁻⁵), "et al." and Latin phrases in italics or not, a space
  between a number and its unit, ranges with an en dash or "to", numbers under ten as words or
  numerals, thousands separators, % and °C spacing, and unit
  spellings (h, s, min, mL or ml, μL). Backspace straight after keeps what you typed. Identifiers
  (SFL-1), coordinates (chr1:100-200), years, figure panels, "from 10 to 20", and text in code and
  links are left alone.
  - **Each journal's way** comes from its author pages where they say, else from how it prints its
    recent open-access articles (14 each from Europe PMC, 2023–2026), taken only where print is
    clear: Cell, Molecular Plant and PLOS Genetics print *p*, Genetics, G3, PNAS, Genome Research,
    New Phytologist, The Plant Journal and The Plant Cell *P*; Cell, Molecular Plant, Genome Research,
    New Phytologist, The Plant Journal and Horticulture Research close up 37°C, Nature, The Plant Cell
    and most others space it; New Phytologist, The Plant
    Journal, Molecular Plant and Horticulture Research group thousands with a thin space (10 000),
    the rest with commas; Genetics, G3 and The Plant Cell use numerals under ten, Genome Biology,
    Genome Research, MBE and the two Wiley plant journals words; Nature prints ml and µl. Science
    (too few articles to tell) is left as typed, as is anything a journal doesn't settle.
  - **Numbers under ten** change as you type once the next word shows the number isn't a
    measurement: "3 trees" becomes "three trees" when you type the space after "trees", while "5 mm",
    "3 days" and "2-fold" stay. Also left alone: statistics (n = 5, P < 3), labels (Fig. 3, Table 2,
    chromosome 5, Replicate 2), lists and ranges ("2 or 3 trees", 3–5) and a sentence with a number
    of ten or more in it ("3 of 12 trees"). At a sentence's start it becomes a word with a capital
    ("Three trees"). Backspace straight after puts back what you typed. They also change when you
    switch journals (if they didn't for you before: only journals that settle it change them, and a
    nearby decimal such as P = 0.05 used to stop the change; it no longer does).
  - **Ordinals** (1st, 2nd, 3rd, 21st) follow the journal too: their letters on the line for Nature,
    PNAS, Genetics, G3, Genome Biology, Genome Research, MBE, Molecular Plant, The Plant Cell, The
    Plant Journal and Horticulture Research, which all print them that way; raised (superscript)
    for the rest and for General documents, since Cell, PLOS Genetics, Heredity and New
    Phytologist print both and none of the journals' author pages say. As you type (once a space or
    punctuation follows), when you switch journals and from Check; Backspace straight after puts
    it back. Format ▸ Ordinals Follow the Journal turns it off.
  - **Keep as Typed:** right-click a number or ordinal that house style changed (or would change)
    and choose Keep as Typed: it goes back to what you typed and stays so there, on switching
    journals and in Check too. Format ▸ Phrases Kept as Typed… keeps phrases of yours ("Replicate
    3", "1st generation") as typed in every document.
- **Legends in the journal's style**: a figure legend looks the way the journal prints it, on the
  page you type on, on prose's pages, in the PDF, in LaTeX and in Word. Its number ends the
  journal's way ("Fig. 1 |" for Nature, "Figure 1." for most, "Fig. 1" with nothing after it for
  Heredity, Genome Biology, New Phytologist, The Plant Cell, MBE and Horticulture Research); its first
  sentence is its title, bold where the journal prints it bold and on a line of its own for Cell,
  Molecular Plant and The Plant Journal, which also start each panel's description, "(a) …", on a
  line of its own (a line break inside the one legend, as Shift+Return makes; the document
  itself keeps the legend as you typed it, so another journal runs the panels on again); and the legend is
  set a little smaller than the text, at the journal's own proportion (a Legend style, which
  Word's file calls Image Caption). The panel letters are written the journal's way as you type and
  paste, when you switch journals (a ticked item in the list) and from Check for Submission's Fix:
  Nature's **a**, Cell's **(A)**, Science's (**A**), PNAS's (*A*), the Oxford journals' a), the Wiley
  plant journals' (a). Backspace straight after keeps what you typed. Only letters that start a
  panel's description (at the legend's start or after a full stop or semicolon), run in order from
  a or A, and are at least two, or are bold already, are taken as panel letters, so "A total of",
  "a priori" and "B cells" stay as they are. Words you add after a letter later aren't bold. Each journal's way is from two of its 2025–26
  open-access articles and its author pages; it follows House Style Follows the Journal (off: as
  typed). Legends have a style of their own: with the cursor in a figure
  legend, a table caption or a data file's legend, the mini toolbar's style says Legend and the last
  item of Home ▸ Font and Size reads "Use 8 pt for all Legend text", which changes every legend and
  table caption (not the text) on the page you type on, on prose's pages, in the PDF and in Word's
  Image Caption and Table Caption styles. ⌘Z takes it back in one step. The number, title and panel
  letters still follow the journal. A journal's LaTeX package keeps the journal's own legend size,
  as it keeps the journal's fonts for every style; a General document's LaTeX takes yours (below).
- **Font for Whole Document** (Format ▸ Font for Whole Document…, Layout ▸ Fonts, or click the font
  in the status bar): one font and size for all the text, body, headings, title and legends (their
  sizes kept in proportion), on the page you type on, prose's pages, the PDF and the Word file. It
  wins over the journal's font, and over the font a journal's author guidelines ask for (Nature's
  Times New Roman 12 pt). The status bar says whose font is in use ("Times New Roman 12 pt ·
  Nature's", or "Arial 11 pt · your font"), and the window says what the journal's guidelines ask
  for, with a link to them; Use Nature's Font goes back (and clears the fonts you gave single
  styles). Changing the journal keeps your font: the switch window lists "Use Cell's fonts in place
  of your own", unticked. A journal's LaTeX package keeps its template's font and says so.
- **Panel labels in legends** are live labels: each one is a single piece that knows which
  panel it is, and is printed the journal's way wherever the legend appears (the page you type
  on, prose's pages, the PDF, LaTeX and Word). Switch journals and they change with it: Nature's
  **a**, becomes Cell's **(A)** and Science's (**A**), with no checking needed.
  - **⌘L in a legend** puts in the next panel's label: the letter after the last label before the
    cursor, or **a** if there's none. It never changes the other labels, because they have to match
    the figure. **⌥⌘L** puts in the next sub-panel of the panel you're in, in the figure's own way:
    **a**(i), **a**(ii), or a1, a2, or A′ (Science's primes), whichever the figure prints. Outside a
    legend ⌘L is still Align Left (also on the ribbon and in Format). Insert ▸ Next Panel Label does
    the same. On Windows and Linux: Ctrl+L and Ctrl+Alt+L.
  - Labels typed by hand in the journal's way become these labels the next time the document
    opens, so nothing looks different. The saved file keeps each label as plain text ("**a**,"),
    so it reads normally anywhere. Figure references with a sub-panel, such as "Fig. 2a(ii)",
    follow the journal too ("Figure 2A(ii)" in Cell).
  - **A new figure's legend fills itself in** from the panel labels in the figure: a grey *Title*
    prompt, then each panel's label with a prompt ("**a** *Describe panel a*"), sub-panels too.
    Click a prompt (or put the cursor next to it) and type, and your words replace it. Prompts never print in any export, and Check
    for Submission lists any still left. ⌘Z or Backspace straight after takes the whole fill out.
    prose finds the labels in a figure made in mosaic (it asks mosaic), in a PDF's own text (bold
    letters standing on their own, as R and mosaic print them), and in a picture (PNG, JPEG,
    TIFF) through the Mac's text recognition where it can read them; where it can't, it asks how
    many panels there are. The figure goes in straight away either way. A figure of one panel gets
    no panel label: a figure's labels are taken only when there are two or more, starting at a. Turn it
    off in Settings ("Fill a new figure's legend from its panel labels").
  - **Pasting a legend into a legend tidies it**: a "Figure 1." at its start is taken out (prose
    writes the number), the title's own bold is taken off so it shows the journal's way, and the
    panel labels, however they were written ("a,", "(a)", "A.", "a |", bold or not, with
    sub-panels), become live labels. Backspace straight after puts back exactly what you pasted.
    Turn it off in Settings ("Tidy legends pasted into a legend").
  - **When a figure changes** (Replace Picture, or its file saved again from R or mosaic), prose
    reads its labels again: a new panel gets its label and prompt in its place in the legend, and
    the label of a panel the figure no longer has is underlined in red. Nothing you wrote is taken
    out; Check for Submission also says which panels the legend describes that the figure doesn't
    have, or misses, with Go To.
  - **Labels set by hand** (Picture or Table tab ▸ Legend Label, or right-click in the legend ▸
    Legend Label / Panel Label): a legend's "Fig. 1 |" can be words of your own or none, and a
    panel label can be words of your own ("(i)") or taken out (or select it and press Backspace).
    They print exactly as set on the pages, in Word and in LaTeX, and stay through a journal
    switch; the other figures are numbered as before, and references to the figure still say the
    journal's label. In the editor they're underlined with dots (taken out: faint and struck
    through, never printed). **Use Automatic** puts the journal's back; ⌘Z takes a change back;
    Check for Submission lists each one.
- **Species and genes in italics** (Format ▸ Italicize Species and Genes; Format ▸ Species and
  Genes…): a species name goes into italics as you finish typing it (Backspace straight after puts
  it back), and on paste; Check for Submission lists any left and its Fix puts them in. The species
  are a built-in list (model organisms, crops and trees, and their
  pathogens), the ones you've put in italics yourself (learned when a document opens), and the ones
  your references' titles italicize; *A. thaliana* follows once *Arabidopsis thaliana* is known. A
  genus alone only when you've italicized it alone. Genes only from your own list, since gene and
  protein conventions differ by organism.
- **Supplementary Information** (Insert ▸ Supplementary Information): the last part of the
  document, under a band with the journal's name for it.
  - **Numbered on its own:** figures, tables, numbered equations, data files and notes in it are
    numbered S1, S2… and named as each journal names them: "Supplementary Fig. 3", Science's
    "fig. S3", PLOS's "S3 Fig", Cell's "Figure S3", PNAS's "SI Appendix, Fig. S3", Genome Biology's
    "Additional file 1: Fig. S3". In Nature, whose Supplementary Information holds no figures, its
    figures are Extended Data figures (10 at most): their legends go in the manuscript after the
    references and their files in the Submission Package. Switch journals and every name follows.
  - **Notes:** a heading at the supplement's top level is a numbered note where the journal numbers
    them ("Supplementary Note 1:", PLOS's "S1 Text:"), unless it names a group ("Supplementary
    Figures") or is set unnumbered.
  - **Moving things:** right-click a figure, table or numbered equation ▸ Move to Supplementary
    Information, or ▸ Move to Main Text (it goes after the paragraph that first refers to it).
    Everything renumbers and cross-references follow. Typed references ("Supplementary Fig. 2")
    become live ones when that figure is in the supplement.
  - **Data files** (Insert ▸ Data File…): spreadsheets, zips, anything, with a title and legend to
    type, numbered as the journal numbers them ("Supplementary Data 1", "S1 Data"). Open, Replace…
    and Show in Finder are on each. A data file R writes again updates in the document.
  - **Its references** are numbered the journal's way: its own list from 1 (most journals), on from
    the main text's numbers (Nature), or at the end of the main text's list (Science).
  - **In a file of its own** (the band's Own File…): saved beside the manuscript, linked both ways, a
    card in its place. Cross-references still number from it, the exports and the Submission
    Package include it, and Bring It Back In puts it back at the end of the document.
  - **Exports:** File ▸ Export makes it a file of its own beside the manuscript ("Paper –
    Supplementary Information.pdf"; a Word file beside a Word file; its PDF in a LaTeX zip). The
    manuscript lists it where the journal asks: PLOS's legends under "Supporting information", New
    Phytologist's one-sentence legends, The Plant Cell's titles at the end of Methods, Genome
    Biology's Additional files, Cell's Document S1, GSA's files in the Data Availability statement.
    PNAS, Science and Genome Research get a cover with "This PDF file includes:" and its items.
  - **Check for Submission** flags items the main text never refers to, figures and tables out of the
    order the text first refers to them (Fix: Put in Order), more than 10 figures in Nature, and
    supplementary figure legends that don't say which main figure they support (Cell, The Plant
    Cell).
  - **Each journal's rules** come from its author pages (looked up 2026-11-14; `prose/journals.py`,
    SUPPLEMENT). Science, Cell, Molecular Plant, PNAS, Genome Research, New Phytologist and The
    Plant Journal refused automated reading, so theirs come from summaries of those pages. Checked
    again 2026-12-09: each journal's `prose/templates/<journal>/SOURCE.md` gives the page, its date,
    and which rules are unconfirmed or conflict with the journal's published articles.
- **Supplementary figures and tables in the text.** A figure or table doesn't have to be in the
  Supplementary Information block to be supplementary:
  - **Under a supplementary heading:** figures and tables under a heading such as "Supplementary
    Figures", "Supplementary Information", "Supporting Information", "Supplemental Tables" or
    "Extended Data" are numbered on their own from 1 and named as the journal names them: Nature's
    "Supplementary Figure 1" (and "Extended Data Fig. 1" under an Extended Data heading), Science's
    "Fig. S1", PLOS's "S1 Fig", Cell's "Figure S1", General's "Supplementary Figure S1". The main
    text's figures after them go on from the main text's own: a figure in the Discussion after
    three supplementary ones is still Fig. 2. Tables work the same way, each kind with its own count.
  - **Numbered As** (Picture or Table tab, or right-click ▸ Numbered As): sets one figure or table
    whatever heading it's under: Main Text, Supplementary, or Extended Data where the journal has it
    (Nature, figures and tables). Each choice shows the label it would get. Automatic puts it back to
    what its heading says. ⌘Z takes a choice back; with Track Changes on it's a tracked change. In a
    dissertation, numbered by chapter, there's no choice to make.
  - **Journals with one kind:** where a journal has no Extended Data, figures set or headed so are
    numbered with its supplementary figures (Nature's Extended Data Fig. 1 becomes Science's Fig. S2
    after Fig. S1). Switch back and they're Extended Data again: the setting is kept.
  - **Cross-references and typed references** follow: "Supplementary Fig. 1", "Fig. S1" and
    "Extended Data Fig. 1" typed in the text become live references to that kind of figure, and a
    journal switch puts them in the new journal's form, both ways.
  - **Everywhere the same:** the pages, the PDF, Word and LaTeX print the same labels and numbers;
    the Submission Package names their files as the journal names supplementary files ("Fig S1",
    "Extended Data Fig1"); Check for Submission counts Extended Data figures and tables together
    against Nature's 10; the word count leaves supplementary sections out.
  - **Opening files:** a Word file's legends "Figure S1", "Extended Data Fig. 1" or "Supplementary
    Table 2" come in as that kind, and so do a LaTeX file's figures and tables after
    `\renewcommand{\thefigure}{S\arabic{figure}}` or a supplementary `\figurename`.
- **Figure references follow the journal, typed or inserted.** Type "Figure 2" and it becomes the
  journal's form ("Fig. 2" in Nature):
  - **Placed figures:** a reference to a figure that's placed becomes a live cross-reference, so it
    relabels and renumbers. "Figs. 2 and 3" and "Figures 2–4" work too.
  - **Panels in the journal's way:** the letters' case (Nature's "Fig. 2a", Science's "Fig. 2A",
    matching mosaic's re-exported figures), and how they attach and join: Nature's "Fig. 1b,c",
    Science's "Fig. 1, B and C", PNAS's "Fig. 1 C and D", Cell's "Figures 1B–1D" (the repeated
    number live too), New Phytologist's "Fig. 2(b)" in running text. Lists of figures as the
    journal joins them (Cell's serial comma, Genome Research's "Figs. 3, 4").
  - **The panel letters are part of the link:** "Fig. 2b" is one cross-reference,
    not "Fig. 2" with a "b" typed after it. Cell's "Figures 2B–2D" is one too. It
    changes with the journal as a whole ("Fig. 2b" in Nature, "Figure 2B" in Cell) and prints the
    same in the pages, PDF, Word and LaTeX. To change the letters:
    - type straight after it (",c" makes "Fig. 2b,c");
    - Backspace straight after it takes off the last letter, then the comma, then the number's last
      digit. Type another number and it links to that figure ("Extended Data Fig. 4" to "5") when
      you go on typing or move the cursor away; Escape puts the reference back. A number with no
      such figure stays as you typed it, underlined, with a note saying so. To
      take out the whole reference, press ← to select it, then Backspace;
    - right-click it: Change Figure…, Change Panels… or Remove Link. Remove Link leaves ordinary
      text that isn't linked again until you right-click it and choose Link to Its Figure;
    - or double-click it and type them in the Panels box ("b", "b,c" or "b–d"), as for which
      figure it points to.
    **Click** a reference to go to its figure, as you'd click a link (⌘-click, or Ctrl-click in
    Windows, does the same). The pointer turns into a hand over it. The cursor goes to the label of
    the panel it names, and that panel's part of the legend (its label to the next one) lights up,
    its label ringed. It stays lit for about 4 seconds and fades only at the end. The figure and its
    legend come to the middle of the window, even when they're on screen already. A figure taller
    than the window comes with its top near the window's top, or, when that would leave the lit
    panel out of sight, with that panel in the middle. The typeset pages go there too (Pages
    Beside's pages, or Typeset Pages beside Print Layout): the figure and its legend come to the
    middle of the pages, with the same part of the legend marked there, for as long. If prose knows
    where the labels are on the picture (figures from mosaic, or a PDF with real text), the label
    flashes there too. The same goes for references to tables (the table with its caption) and
    equations, which come to the middle, and headings, which go near the top, as clicking a line
    on the typeset pages puts it; each is marked on the typeset pages too.
    - **To put the cursor beside a reference,** click just before or just after it, or use the
      arrow keys (→ past a reference selects it, → again goes past it).
    - **Dragging** from a reference selects text, the reference included, as dragging through words
      does.
    - **Double-click** a reference to choose what it refers to or change its panels, as before. (A
      click waits as long as a double-click takes, half a second as the Mac comes, before it goes.)
    - **Shift-click** a reference to stretch the selection to it.
    **What counts as a panel letter:** a letter after a space joins the reference only when the
    figure has that panel, it's in the same case as the letters before it, and a word isn't being
    typed ("Fig. 2a, see", "Fig. 2a, n = 5" and "Fig. 2A, B cells" keep their words). The last
    letter typed joins once you type past it or move the cursor away.
    Older documents' letters join their references when you open them, which doesn't count as a
    change. The file still stores them as text after the reference, so it reads the same anywhere.
    Letters that are commented on or tracked as a change on their own stay ordinary text after the
    reference.
  - **The rest stay text:** a figure not placed yet, a supplementary figure, or another paper's
    figure ("Smith et al., Fig. 2") is rewritten in the journal's form but not linked.
  - **Undo:** ⌘Z or Backspace straight after puts back what you typed. Format ▸ Figure References
    Follow the Template (or Settings) turns it off.
  - **When:** as you type (a space, a full stop, Enter, or clicking somewhere else finishes the
    reference), on paste and Word import, and when you switch journals.
  - **Links catch up by themselves.** A mention such
    as "Fig. 3a" that is plain text while its figure exists gets linked when you open the document
    and whenever a figure is added or removed (Insert ▸ Figure, a paste, Undo). The same happens
    when a pasted figure's picture arrives a moment after its text. Only links are made: wording is
    left alone until Put in Form. Mentions of figures the document doesn't have, and Extended Data
    or Supplementary mentions it doesn't hold, stay plain text. A note at the bottom says how many
    were linked; one ⌘Z puts them all back. Supplementary references with panel letters
    ("Supplementary Fig. 3b,c") link too, and their letters follow the journal when you switch,
    as a main figure's do: "Supplementary Fig. 3b–d" in Nature becomes "Figures S3B–S3D" in Cell.
    PLOS writes the word after the number, so the letters go before it, as its articles have them:
    "S3B Fig", "S3A and S3B Fig", "S3A–S3C Fig", "S2A, S4B and S4C Figs". Where a journal writes
    the number before each panel (PLOS, Cell), panels of several figures make one list in its way:
    Cell's "Figures 2A, 3B, and 3C", PLOS's "Figs 2A, 3B and 3C". Typing these in PLOS links
    them too, and switching back to Nature or Cell writes them their way again. A number written
    after a supplementary reference ("Supplementary Fig. 3b and 4") stays as typed, never taken
    for a main figure.
  - **References to a deleted figure** (a Word file's placeholder figure deleted and the real one
    inserted as a new figure) are mended when you open the document. If prose remembers the number
    the deleted figure had, they point at the figure with that number now, for good. If not (older
    documents), prose looks at where they sit among the references that work and at the panel
    letters they use, and points them at the figure that clearly fits, such as Fig. 1 when they
    sit among Fig. 1's references and Fig. 1's legend has their letters. If no figure clearly
    fits, they keep showing ?? and Check for Submission ▸ Point Them… starts on the best guess. A
    mention written without its number ("Fig. c, g") is linked when the references either side of
    it in its paragraph are to the same figure.
  - **A figure you delete and haven't replaced yet**: its references show ?? until a figure is put
    in its place, straight away and after you save, close and open the document again. They never
    show the figure that moved up into its number when the others renumbered (delete Fig. 2 and
    the old Fig. 3 becomes Fig. 2, but the references stay ??). Check for Submission lists them and
    Point Them… points them where you choose. A figure you insert where the deleted one was takes
    them at once, and they're pointed at it for good the next time you open the document.
    Documents saved before this keep the old behaviour.
  - **Each journal's own forms** come from its author instructions, else from its typeset articles
    (checked 2026-11-13; `prose/journals.py`, FIGURE_REFS). Examples:
    - Nature spells "Figure" out at the start of a sentence.
    - Genome Research writes "Figure 2" outside parentheses and "(Fig. 2C)" inside.
    - MBE's text says "Fig." although its legends say "Figure".
    - Science writes ranges with "to".
    - Supplementary forms differ by journal: "Supplementary Fig. 3", "fig. S3", "S3 Fig", "SI
      Appendix, Fig. S3", New Phytologist's first "Supporting Information". Where a journal prints
      several forms, they're left as typed.
- **Switching journals** (Format ▸ Journal…, or Layout's list) relabels everything live at once. The
  pages, styles, citations and labels follow the new journal. Then a list, each item ticked, shows
  what one **Apply** does to the document:
  - **Figure references:** typed ones put in the new journal's form, panels and lists included.
  - **Nature's Extended Data:** Nature's Supplementary Information has no figures, so supplementary
    figures become Extended Data figures (10 at most; with more, a note says so). Leaving Nature,
    they go back.
  - **Sections:** renamed and put in the journal's order (Nature's Methods after the main text;
    PLOS's Materials and Methods before Results), and the sections it requires added with a
    placeholder (Data availability, Competing interests...). Parts it needs, like PNAS's
    Significance Statement or Cell's Highlights, are added the same way, with their limits in the
    word count. Each journal's structure is in `prose/journals.py` (STRUCTURE), from its author
    instructions, else its template and published articles (checked 2026-11-13).
  - **Authors:** the lines typed under the title removed when the new journal prints Document
    Info's. When Document Info is empty, they're read into it first for you to check. The other way
    round (to bioRxiv), the author block made from Document Info goes under the title (typed lines
    are read into Document Info first); going from bioRxiv, the block comes out. Typed lines you keep (from a Word file,
    say) stay in the document but are left out of the pages and exports wherever the journal prints
    Document Info's authors, so the authors print once. The editor shows them greyed, with a note
    under them, and Check for Submission notes them.
  - **Abstract:** an "Abstract" section moved into the abstract box, or back into a section.
  - **Styles:** your own style changes replaced by the journal's.

  Untick anything to leave it, and ⌘Z puts back what was done. The list also notes what it can't do
  for you:
  - **Wide figures:** a figure wider than the new journal's widest, with its file to re-export from
    mosaic (prose never scales a figure).
  - **Document Info:** a keyword count or short title (running title) the journal wants (Document Info's).
- **Figures from mosaic follow the journal too.** A figure placed from a mosaic export
  (main_figures_v1.pdf beside main_figures_v1.mff, or an older main_figures_v1.mosaic) gets its panel labels in the new journal's
  style when you switch: a ticked item in the switch's list. mosaic makes a copy beside your files,
  main_figures_v1_cell.mff and .pdf (`mosaic export --journal`; `_cell.mosaic` beside a `.mosaic`), and the figure shows that
  copy's page. Your own files are never written over.
  - A copy is made only where the labels differ. Switching back to your figures' own journal
    shows your own files again.
  - When you export your own figure again, prose makes the copy again, unless you've changed the
    copy in mosaic since: then it's left as it is, and Check for Submission says so.
  - Each changed label's box grows to hold its text on one line ("(a)" for New Phytologist),
    about its centre if the letter is centred, and stays on the page.
  - Check for Submission flags figures whose labels aren't in the journal's style (Fix: Relabel),
    and Format ▸ Relabel Figures from mosaic does it at any time. ⌘Z puts back your own file.
  - A figure placed from a mosaic document itself gets the same: main_figures_cell.mff and .pdf
    beside main_figures.mff, and the figure shows the copy, following it as you change it in mosaic.
    When your own .mff changes and the copy hasn't been touched, the copy is made again; when both
    have changed, the copy is left as it is and prose tells you.
  - **Before an export** (PDF, Word or LaTeX), if figures from mosaic don't have the journal's panel
    labels, prose asks first: Export as They Are, or Relabel, then Export. Tick "Don't ask again
    for this document" to stop the question; Check for Submission still lists the labels.
  - It needs mosaic's command line with its `--journal` option (found on the PATH or in a conda
    environment; `PROSE_MOSAIC` names it).
- **Parts a journal doesn't use** (bioRxiv's Short summary in Nature, Cell's Highlights in PNAS)
  stay in the document, greyed, and are left out of that journal's pages, exports, numbering and
  word count:
  - **Switching back:** they're used again, so nothing is lost between resubmissions.
  - **Submission forms:** PLOS Genetics takes funding, competing interests, data availability and
    author contributions in its form, so those sections are kept the same way.
  - **Headings not printed:** Nature and Science print none over the opening or "Results", only
    subheadings; those headings are marked, and their text stays.
- **Track Changes and comments** (⇧⌘E, ⌥⌘A): every change records who made it and
  when, and a Word file's comments and tracked changes come in and go out as Word's own: a comment
  thread goes to Word with each reply as a reply (not run together into one comment), and a
  resolved thread goes as resolved, so co-authors in Word (or Google Docs) see the conversation as
  it was, and it comes back the same way.
  - **Copying from a comment:** select words in a comment's card and press ⌘C (or Edit ▸ Copy), or
    right-click the card for Copy and Copy Comment (the whole message).
  - **Replying:** type in the card's box and click Reply (or press ⌘↩). The reply joins the thread
    and the box is empty again for the next one. The box grows with what you type,
    so a long reply never scrolls inside it (a box that scrolled used to blur the
    comments at any zoom but 100%).
  - **One card open at a time:** only the comment you're in shows its reply box
    and its Reply, Resolve and Delete buttons (Attach to Selection and Delete, for a comment whose
    words were deleted). The other cards show just the conversation: who wrote what and when, and
    any "was: …" or "Text deleted: '…'" note, so they're about half as tall and only one Resolve
    is on screen. Click a card, or click in its words, to open it. Point at a closed card and a
    small **Reply** shows in its corner: click it to open that card with the cursor in its reply box.
    A reply you've started but not posted isn't lost when you click another card: the closed card
    says "Reply not posted yet", and your words are back in the box when you open it again. A new
    comment you haven't posted yet keeps its box open. A click anywhere on a card opens it, on its
    words too, including the card of a comment whose own words were deleted (that one can also be
    reached with Tab: it opens, Tab goes on to its buttons, and Escape goes back to the text).
  - **Review ▸ Delete Outdated:** deletes every comment that's done with, in one go: those whose
    text was deleted, and the resolved ones, each with its
    replies. It asks first, with how many there are ("Delete 7 comments? 5 whose text was deleted,
    2 resolved."), and one ⌘Z puts them all back where they were, even after you've typed since.
    When some are to-dos marked done, the question has a tick box, **Keep to-dos marked done**, ticked
    to start with: they stay, those whose text was deleted too, and the question says how many ("4
    to-dos marked done are kept."). Untick it to delete them as well; prose remembers your choice. The
    button is grey when there are none. Cards marked "Not on any words", which a Word file's comment
    on a spot has, stay.
  - **Editing your own comments:** on the open card, each comment and reply you wrote has a small
    **Edit** under its words. Click it and its words open in a box: change them and click **Save**
    (or press ⌘↩), or **Cancel** (or Escape) to leave them as they were. The box completes words
    with Tab and underlines misspellings, as the reply box does. Afterwards it says "edited" under
    its words (point at it to see when: "Edited 16 Nov 20:41"); the date stays the one it was
    written on. Your replies also have **Delete** beside Edit, to delete just that reply; to delete a
    whole comment, use the card's Delete, as before. Other people's comments
    and replies have neither: you can't change what someone else wrote. Yours are the ones under
    your name (Preferences ▸ Your name; capitals don't matter, so a Word file's comments under your
    name count), and the ones you typed in prose under an earlier name. A comment with no name on
    it (some PDF notes) is nobody's. An edit you haven't saved isn't lost when you click another
    card: the closed card says "Edit not saved yet", and your words are back when you open it.
    In a Word file, a Google Doc and Response to Reviewers, the comment has its new words (Word has
    no "edited" mark). Combine with a co-author's copy from before your edit doesn't bring the old
    words, or a reply you deleted, back, and doesn't add the comment twice; if they edited one of
    their own replies since, theirs comes in.
  - **Undo in comments:** ⌘Z takes back what you did last, in the text or in a comment, one thing at a
    time: a new comment (with its first words, if you posted them straight away), a reply, an edit, Resolve and
    Reopen, a to-do ticked or unticked, a comment or reply deleted, Delete Outdated, Attach to
    Selection. Type, resolve a comment, then type again, and three ⌘Z take back the typing, the
    Resolve and the first typing. A deleted comment comes back with its replies, on its words (or
    where they were), resolved if it was. ⇧⌘Z does it all again. The status bar says what was
    taken back in a comment. While you're writing in a comment's box, ⌘Z is that box's own; in a
    reply box with nothing typed in it, it's the document's. Track Changes doesn't record any of these:
    they're not changes to the text.
  - **The comment you're in:** click in a comment's words and its card comes level with them,
    with a thick yellow edge, even far down a long document with more comments than fit beside the
    text (the cards that don't fit above it are stacked at the top). Resolve on a card resolves
    that card's comment; Review ▸ Resolve resolves the comment the cursor is in (where comments
    overlap, the one on the fewest words) and says which in the status bar. A resolved comment stays
    resolved, its words unhighlighted and its card hidden, when its words are typed over, moved,
    deleted or attached elsewhere, after ⌘Z and ⌘⇧Z, and when the document is saved and opened
    again; "N resolved comments: show" at the bottom of the comments shows it, with its "was: …"
    note, and Reopen there opens it again.
  - **When a comment's words change, the comment stays.** Select a comment's words (with a few words
    either side, or none) and type over them, or paste over them: the comment moves onto the new
    words, and its card says what it was first about, "was: *very tall*", so readers know. Press
    Backspace straight after to keep your typing but put the comment back; ⌘Z takes back both the
    typing and the move. With Track Changes on, the old words stay as a tracked deletion and the
    comment goes onto the new words with the same "was:" note: Accept keeps it there, Reject puts
    it back on the old words and the note goes. Delete a comment's words any other way (a whole
    sentence, say) and the comment isn't lost: its card stays where the words were, marked "Text
    deleted: '…'", with **Attach to Selection** and **Delete**. Cut and paste the words and the
    comment goes with them. To move any comment onto other words, select them, then
    right-click its card ▸ Attach to Selection (or click its card, select the words, and Review ▸
    Attach Comment to Selection); its replies and Resolved go with it, and ⌘Z puts it back.
    Comments whose words were deleted are saved with the document and listed by Check for
    Submission, each with Go To. In a Word file, a moved comment is on its new words with "(was:
    …)" at the start of its first comment, and one whose words were deleted is a comment on the
    spot where they were. A Word file's own comment on a spot rather than on words comes in the same
    way: its card where it was, marked "Not on any words", with Attach to Selection and Delete.
    Response to Reviewers takes in comments whose words were deleted too, quoting the deleted words.
    Combine knows a comment of yours that comes back in a co-author's copy,
    even moved, so it isn't added twice; their replies to it join its thread.
  - **To-dos:** tick **To-do** on a comment's card (it's under the reply box on the open card) for
    something still to do, or select words and click Review ▸ New To-do (or right-click ▸ New To-do).
    The card says "To-do" at the top, and its Resolve button reads **Done**. **Review ▸ To-do List**
    (Review ▸ Comments ▸ To-dos) opens a pane beside the page with the open ones, in the order they
    come in the document, each with the words it's on: click one to go to it, tick **Done** when it's
    done. Done is the same as Resolve, so a done to-do's card is hidden with the resolved comments;
    **Show done** in the pane lists them, and unticking one opens it again. **Check for Submission**
    lists each open to-do as an error, with Go To and Done. The **Submission Package** says "N to-dos
    still open" with **Show them** (which opens the To-do List), but still makes the package if you
    go ahead. To-dos are kept with the document's comments; in a Word file they're ordinary comments.
  - **Deleting a co-author's new words:** words someone else added, that nobody has accepted yet, aren't
    removed when you delete them. They stay, crossed out under your name, so she can see what you'd
    take out. There are then two changes on the same words, hers and yours, and each is accepted or
    rejected for itself:
    - Accept your deletion, and the words go.
    - Reject your deletion, and they're her added words again, still to be accepted or rejected.
    - Accept her words first, and they're part of the text, with your deletion still to be decided.
    - Reject her words, and they go, and your deletion with them.
    - With the cursor in the words, Accept and Reject take your deletion first, then her words.

    Words of your own that nobody has accepted yet simply go when you delete them. With Track Changes
    off, what you delete is gone as always, but a co-author's waiting words are still kept, crossed
    out. To remove them at once, reject them.
  - **Review ▸ Markup:** All Markup; Simple Markup (the text as if accepted, a red bar by each
    changed paragraph); No Markup; or Original (as if rejected, read only).
  - **Review ▸ Reviewers:** hide one person's changes, or accept or reject all of them at once.
  - **Review ▸ Compare:** compares this document with another version of it (a Word file back
    from a co-author, or another prose document), in a window of its own. The dialog asks how to
    show the differences: **as tracked changes**, to accept or reject as usual, or **side by side**.
    From the ribbon it starts on tracked changes; from the Review menu or command search (Compare
    Documents…), on the way you chose last. With a Word file, what Word has for prose's own (citations and
    cross-references as text, caption labels, the reference list) doesn't count as a change.
  - **Side by side:** the older version on the left as it was, the newer on the right as it is.
    Words that were removed are lit on the left and words that were added on the right; a changed
    paragraph is tinted on both sides. Every paragraph sits level with its counterpart, with hatched
    blank space where one side has nothing; a paragraph that was rewritten sits beside the one it
    replaced. A paragraph, figure or table that **moved** has its own colour, and the blank space
    across from each of its places holds a note ("Moved down ↓", "Moved here from above ↑") that
    takes you to the other; its edited words are lit too. **Previous** and **Next** (⌥↑, ⌥↓) step
    through the differences with a count ("4 of 31 differences"), and the strip beside the
    scrollbar marks where they all are: click it to go there. The view is read only.
    **Tracked Changes** (or Esc) shows the same differences in the document to accept or reject,
    and **Review ▸ Side by Side** (in the menu, or under the ▾ beside Compare) brings the two versions back, without what you've accepted or
    rejected since. Side by Side works on any document with tracked changes, not only a
    comparison: the left is the text without them, the right with them.
  - **Review ▸ Combine:** co-authors' copies folded into this document, several at once (Word files
    back from them, Google Docs downloaded as Word, or prose documents). Each is compared with the
    version that was sent to them, so only what they changed comes in, as tracked changes under
    their name, with their comments on the same words; what you've changed since isn't undone. A
    paragraph more than one of you changed (you since sending it, or a co-author combined before) is
    merged word by word: edits to different words all come in, each tracked under
    its author's name; where two of you changed the same words (or added text at the same spot),
    both are kept, tracked side by side, with a note from prose on those words saying whose is
    whose: accept one and reject the other. Lists, quotes, tables with the same rows and columns, and
    figure legends merge the same way; what can't be merged so (a table one of you reshaped) keeps
    yours, with theirs in a note on it. The **Supplementary Information** is combined the same way: its
    text, notes, figures, tables, equations and data files, numbered where they end up. Its own Word file
    (Export as Word makes one beside the manuscript's) can be combined too: only that part is compared.
    What isn't words is a change as well: another picture or crop in a figure, an equation, a citation or
    cross-reference changed for another, a heading's level, a paragraph's alignment, words made bold or
    italic; the old one is tracked as deleted and the new one as inserted. A figure you've moved
    between the text and the Supplementary Information gets their changes where it is now. From a prose
    copy, **Document Info** (authors, affiliations, keywords) comes in where only they changed it.
    Settings they changed (the journal, styles, abbreviations, Layout versions) stay as you have them, and
    the report lists each: **Use Theirs** takes it, **Back to Mine** puts yours back, and ⌘Z takes back
    either. What prose can't bring in, the report says: details
    they corrected in a reference you both have, comments of theirs on words that aren't here, comments
    of yours they resolved or deleted, author lines typed over in Word, and a Supplementary Information
    that is in a file of its own here. (A Word file brings its words, tables and comments; a picture, an
    equation or formatting changed in Word isn't brought in.) Text a co-author left out in their prose copy (Format ▸ Leave
    Out), put back, or put in some Layout versions only, its words the same, is a change like any other:
    the words as they were are tracked as deleted and the same words, as they are in theirs, as inserted
    (a figure, table or equation whole). Accept it, and it's left out here too; reject it, and it stays as
    it was. Where you had both changed it, differently, both are there side by side with a note saying
    whose is whose. Words you've added inside a passage they left out go with it, and theirs inside one
    you left out are left out with it. A version of theirs that this document doesn't have is added to its
    versions. (A Word file carries none of this: what you've left out stays out.) However much you've changed the document since: a paragraph
    you moved gets their changes where it is now; paragraphs you joined get each one's changes; a
    paragraph you split gets them in the part that has those words. Their changes to a paragraph you
    rewrote completely, or deleted, don't come into the text: a note quotes theirs, on your rewrite or
    on the words where the deleted one was. Their new paragraphs and sections go after the paragraph
    they followed (wherever you've moved it); where you both added something at the same place,
    yours comes first, and a new section after the new paragraphs, so nothing lands under someone
    else's new heading. prose knows the version a
    Word file was made from: every Export as Word keeps it (a named checkpoint, "Sent as Word", kept
    for good, with History on or off) and stamps its id in the file. A file without the stamp (Google Docs drops it) asks which version it
    came from, the ones named when they were sent first.
  - **Google Docs, by hand:** File ▸ Copy for Google Docs… makes the Word file to upload and says how
    to bring it back (download it as Word, then Combine). It needs no key and no sign-in.
  - **Google Docs, in one step:** File ▸ **Send to Google Docs** puts the manuscript in your Google
    Drive as a Google Doc and opens it in your browser to share; File ▸ **Bring Back from Google Docs**
    fetches it and combines what your co-authors changed. Both need a key of your own from Google,
    made once, free, in about five minutes. File ▸ **Google Docs Setup…** has these steps, with buttons
    that open Google's pages:
    1. **Open Google's Page** opens Google Cloud's *Personal mode* page
       (<https://console.cloud.google.com/auth/overview/personal>). Sign in with the Google account
       whose Drive should hold your documents. The first time, Google asks you to agree to its terms.
    2. If it lists projects, choose **Create a new project**. For **Application type**, choose
       **Desktop app**, and leave "Use this client for an AI-powered agent" unticked. Tick the box
       that accepts the terms, and click **Continue**.
    3. A box says **OAuth client created**. Click **Download JSON** before closing it: Google shows
       this once. The file, whose name starts with "client_secret", goes to your Downloads folder.
    4. In prose, **Choose the Key File…** and pick that file. You can then delete it: prose keeps its
       own copy.
    5. **Turn On Google Drive** opens Google's page for your key. Click **Enable** there.
    6. **Sign In…** opens Google's sign-in in your browser. Choose the account that made the key and
       allow what it asks. prose goes on by itself.

    A Personal mode key works only for the account that made it, shows no warning, needs no review by
    Google, and its sign-in lasts. (A key left in Google's "Testing" also works, but Google ends its
    sign-in every 7 days.) If you also cite with archive's Google Docs add-on, turn on the Google Docs
    API for the same project too: Bring Back then leaves out the reference list the add-on made.
    - **Your key and sign-in** are kept in the Mac's Keychain, in Windows' Credential Manager, or on
      Linux in files in prose's settings folder that only you can read. They never go into a document,
      History, a backup, the log or a problem report, and prose sends them only to Google. prose can use
      only the files it puts in your Drive itself, and your address, to show who's signed in. Google
      Docs Setup… also signs out and removes the key.
    - **Sending again** asks: **a new Google Doc** (chosen unless you change it), or **replace the text
      of one you sent before**, which keeps its link and the people it's shared with. Replacing takes
      out everything in it: your co-authors' edits and suggestions go (Google keeps the earlier text in
      the Google Doc's File ▸ Version history), and their comments can lose the words they're on. So
      prose first looks at what's there, says who changed it and how many comments it has, and offers
      to bring it back first or to send a new one instead.
    - **Bringing back** asks which Google Doc when you've sent several, with when each was sent and last
      brought back. Each is compared with the version it was made from. **Open** shows one in the
      browser; **Take Off the List** makes prose forget one and leaves it in your Drive. The list (names,
      links and times) is kept in the document.
    - **Size:** Google makes Google Docs of Word files up to 50 MB. A big file is sent in pieces, with
      how far it is in the status bar, and Cancel; a dropped connection is picked up where it
      stopped. On the way back, Google hands over up to 10 MB in the usual way. For a bigger one prose
      asks Google in a longer way, and if that fails too it says how to download the Word file in your
      browser, then takes it from your Downloads folder.
    - **When Google says no:** a sign-in that ended (you took prose's access away, or it wasn't used
      for six months) gets **Sign In Again…**, and the sending goes on. A university or company account
      whose administrator doesn't allow it can't be used: use a personal Google account, or Copy for
      Google Docs….
    - Nothing goes to Google but when you choose these commands, and no AI has a part in it.
  - **File ▸ Copy Co-author Emails…:** every author in Document Info, in order, each ticked, with
    their email. **Copy** puts the ticked ones on the clipboard as
    `Jane Doe <jane@uni.edu>, John Roe <john@uni.edu>` (a name with a comma in quotes), ready to
    paste into To in your mail app.
    **New Email** opens a new email in your own mail app (Mail, Outlook or whichever your computer
    uses) to them, with the manuscript's title as the subject: attach the manuscript there and
    write. Untick anyone to leave them out. You start unticked (prose knows you by the email or name
    in File ▸ Your Details); an author with no email is greyed, with **Add in Document Info**, which
    opens Document Info at their email box and then the list again; an address two authors share is
    listed once. Document Info has the same list under **Copy Emails…**, beside Add Author, made
    from the authors as typed there. Authors typed under the title, with none in Document Info,
    have no emails to copy: prose says so and offers Document Info, the typed authors filled in.
  - **Review ▸ Annotated PDF…:** a co-author's notes on a PDF of the document (made in Preview,
    Acrobat or on an iPad) brought in, all theirs (their name and date): sticky notes, highlights
    with a note and text boxes as comments (replies in the thread); strike-throughs as deletions,
    insertion marks as insertions and Acrobat's Replace Text as both, all tracked changes;
    handwriting as its picture in a comment with its words underneath (read by macOS's Vision; on
    Windows and Linux, the picture alone); drawings as their picture, with the page around them.
    Each is found by its words and the words around them, so any PDF of the document will do, and a
    note prose can't place becomes a comment on the first paragraph saying its page. ⌘Z takes it
    all back.
  - **File ▸ Cover Letter…:** the manuscript's cover letter, a file of its own beside it, in the
    Cover Letter template: your letterhead (File ▸ Your Details…: name, position, department,
    address, email; no logo), the date, and "The Editors" of the journal. It opens "Please consider
    our manuscript, “…”, for publication as an article in Nature", the title, article type and
    journal in fields that follow the manuscript when it's saved for another journal. Its paragraphs
    start from what that journal asks a letter to cover (New Phytologist's three questions, PLOS
    Genetics' two, Genome Research's data statement…), highlighted to rewrite; Check for Submission
    lists any left. Insert ▸ Suggested Reviewers puts suggested and excluded reviewers in the letter
    when the journal takes them there (and keeps them for the form when it doesn't). Its PDF has
    a design of its own (TeX Gyre Pagella, the name in small capitals over a thin rule);
    the Submission Package adds it as Cover letter.pdf.
  - **Review ▸ Response to Reviewers:** paste the decision letter. Each reviewer's points come
    out quoted (R1.1, R1.2…) with a Response to write under each, along with the manuscript's
    open comments. For a saved manuscript the response is a file of its own beside it, linked both
    ways.
  - **Line references:** in the manuscript, select a passage and right-click ▸ Line Reference in
    Response (or Quote in Response, or Review ▸ Line Reference). The response gets "(lines 212–230)",
    or the passage quoted with them. The passage keeps an invisible anchor as you edit, and the
    numbers are worked out from the manuscript's line-numbered copy (as the Submission Package makes
    it), from the manuscript as it stands while its window is open, else as last saved. In the
    response, Review ▸ Changes Shown numbers from the copy with the changes shown instead, and Update
    Line Numbers works them out again; double-click a reference to see its passage.
- **Theme** (View ▸ Theme, the View tab's Appearance, or Settings ▸ Theme): the colours of the
  window, its ribbon, side panes, menus, dialogs, Settings, comment boxes and the area round the
  pages. There are 22, in four groups: prose's own (Light, Dark and High contrast), RStudio
  favourites (twelve, light and dark), Crops (Pistachio, Walnut, Alfalfa) and Science (Lab notebook,
  Blueprint, Chalkboard, Terminal). Settings ▸ Theme shows each as a small picture of the window;
  click one to use it straight away. Every theme keeps its text easy to read.
  - **The page stays white.** In every theme the page you type on is white paper with the text in
    its printed colours, and the typeset pages stay white too, so what you see is what prints. Only
    prose's Dark can make the page dark as well (as it always has); View ▸ Theme ▸ Keep the Page
    White keeps it white there.
  - **Match the System** (the first choice) switches with the computer between a day theme and a
    night theme: Light and Dark unless you choose others under By day and At night in Settings ▸
    Theme.
  - **Accent Colour** (View ▸ Accent Colour) picks the colour of buttons, the selection and the
    active tab (blue, graphite, green, purple, red, orange or teal) in Light and Dark. Every other
    theme brings its own, so the menu is greyed there and says so.
  - If you had chosen Light, Dark or Use System Setting before themes came, prose carries it over
    (Use System Setting is Match the System, with Light by day and Dark at night). On a Mac the title
    bar and menus follow the theme.
- **Glass** (View ▸ Glass; the View tab's Appearance): the ribbon, the side panes, the status bar
  and the title bar are see-through, like frosted glass, so whatever is behind the window shows
  through them, blurred, as in the Mac's own apps. The page you type on and the typeset pages stay
  solid. Each pane (Navigation, the page, the typeset pages, Check for Submission and the other tool
  panes) stands apart as a rounded panel with a little glass between them, lit along its top and left
  edges and shadowed along its bottom and right; a pane's heading stays solid as its list scrolls
  under it, and the divider beside the typeset pages sits in the gap. Menus, pop-ups and dialogs
  are frosted over the page under them. **Standard** is the usual;
  **Subtle** shows less of what's behind, **Clear** the most, and **Off** makes everything solid as
  before. However much shows through, prose keeps enough of its own colour that the ribbon's words
  stay easy to read over anything, light or dark. If you've turned on Reduce Transparency in System
  Settings ▸ Accessibility ▸ Display, prose is solid whatever you choose; with Increase Contrast it
  is nearly solid. On a Mac this is the system's own glass (Liquid Glass on macOS 26 and later, the
  frosted look of Finder's sidebar before that); on Windows and Linux prose imitates it, and Windows'
  Transparency effects switch (Settings ▸ Personalization ▸ Colors) turns it off.
- **Highlights** (View ▸ Comment Colour and View ▸ Search Colour; the View tab's Highlights): comments
  are yellow and Find's matches green, each outlined, with the one Find is on
  stronger, so a match inside a comment still shows as a match. Either can be yellow, green, blue,
  purple, pink, orange or teal, each with its own light and dark shades; prose says so if you pick
  the same colour for both.
- **Document themes** (Layout ▸ Theme, for General documents; a journal's template has its own
  look): Classic (Times New Roman), Modern (Helvetica, a blue heading, the title on the left),
  Report (Georgia text, Helvetica headings in teal), Elegant (Palatino, a light title) and Minimal
  (Charter). Each takes the first of its fonts this computer has, and reaches the typeset pages and
  the PDF; Word gets its fonts. Choosing a theme is one step ⌘Z takes back (the theme, its fonts and
  look together), as is ticking "Use the journal's fonts in place of your own" when you change the
  journal. A General document's LaTeX package looks like its pages too once it
  has a theme or style changes of its own (Home ▸ Font's "Use … for all Normal / Heading 1 / Legend
  text"): the same fonts and sizes for Normal, Title, Heading 1–3, Quote and Legend, the theme's
  heading colour and title. A font this computer doesn't have is replaced by its look-alike, or by
  a free font of the same kind that comes with LaTeX (TeX Gyre Termes for a serif, Heros for a sans
  serif), and the export says which. A General document without either, and every journal, keep
  LaTeX's or the publisher's own look.
- **Find and Replace** (⌘F, ⌃H): counts the matches, with match case and whole words. As you type
  in the box, the first match after the cursor is selected and the document scrolls to it; Next,
  Previous, Return, Replace and Replace All scroll to theirs too, clear of the Find box, in Pages
  Beside and Print Layout alike (as does Go To in the Grammar pane). Edit ▸ Find & Replace… (⌃H), or the
  **Find & Replace ▾** button in the Find box, shows the Replace fields (▴ hides them again);
  **Replace** and **Replace All** there do the replacing. Replacing is an ordinary edit, so
  Track Changes records it. **Keep capitals** (beside Replace, on unless you untick it; prose
  remembers your choice) gives the replacement the capitals of the word it replaces: replacing
  "gene" with "locus" turns "Gene" into "Locus", "gene" into "locus" and a heading's "GENE" into
  "LOCUS". Words with capitals of their own, such as DNA, SNPs, mRNA or Hi-C, stay as you typed
  them, and so does everything when you searched in capitals (an acronym). Only capital letters
  change, never the spelling or formatting. **More** has:
  - **Use wildcards:** `?` one character, `*` any run, `@` one or more, `{1,3}`,
    `[a-z]`, `[!a-z]`, `<` and `>` for the start and end of a word, `( )` groups put back with `\1`
    in Replace, and `^&` for what was found. Hover over the `?` for the list.
  - **Regular expression**, with `$1` or `\1` in Replace.
  - **Formatting:** find only bold, italic, highlighted… text (or not), or with nothing typed, all
    of it; Replace can set the replacement's formatting (Bold, Not italic, No formatting…).
- **Code boxes** (Insert ▸ Code Box, or type ``` and a space; ```bash for its language):
  command-line text as typed, in a monospaced box, its spaces and lines kept. The paragraphs
  selected become one box. Spelling, grammar, house style, italics and abbreviations leave it
  alone. On the pages and in the PDF it's a light box; in Word, Word's Source Code style; in LaTeX,
  verbatim. Right-click ▸ Code Language… names its language.
- **Code in a line of text:** type a word or command between backticks, `` `samtools sort` ``, and it
  becomes inline code as you type the closing backtick: a monospaced font with a light tint, never
  underlined for spelling or grammar, and left alone by house style and AutoCorrect. Typing after it
  is ordinary text again, and Backspace straight after puts the backticks back. It prints in a
  monospaced font on the pages and in the PDF, as Word's "Verbatim Char" character style in Word,
  and as `\texttt` in LaTeX.
- **Writing an equation** (Insert ▸ Equation, or double-click one): the Equation box has a
  gallery above the equation, in tabs: Operators (× Multiply, ÷, ±, ≈, ≤, ∈ …), Arrows (→, ⇒, ⇌
  Equilibrium …), Large Operators (∑, ∏, ∫), Greek (both cases), Accents (hat, bar, vector, dot) and
  Structures (fraction, root, superscript, subscript, brackets, matrix). Click one to add it; the
  search box finds them by name ("multiply", "times", "divide", "arrow", "alpha"). Letters stay
  letters as you type: only real function names (sin, cos, log, ln, exp, max, min …) and Greek
  letters spelled out (alpha, theta …) change, and Backspace straight after one puts the letters
  back. A space is a space. **Text** (beside the search box) types ordinary words with their spaces
  inside the equation; click it again for maths. The keyboard button at the
  right of the equation opens an on-screen maths keyboard along the bottom of the window, and the
  box moves up out of its way. Everything the box makes (d for a differential, e, degrees, primes)
  prints the same on the pages, in the PDF, in Word (as Word equations) and in LaTeX.
- **An equation in a line of text, typed:** type `$x^2$` and it becomes an equation as you type the
  closing `$`, written in LaTeX as in the Equation box's LaTeX field (`$\frac{a}{b}$`, `$\alpha$`).
  Prices are left alone: a `$` with a space after it can't start an equation, one with a space
  before it can't end one, and one followed by a digit isn't an end either, so "$5 and $10" and
  "$5–$10" stay as typed. Backspace straight after puts the text back. **⌃=**
  opens a small equation box right at the cursor instead: type the equation
  as in the Equation box (/ for a fraction, ^ for a superscript, alpha for α), Return puts it in the
  line and you keep typing after it, Esc leaves things as they were, and More… opens the whole
  Equation box. Text you select first becomes the start of the equation. In Word these are Word
  equations in the line. Settings ▸ Markdown-style typing turns the backticks and dollar signs off.
- **Equations pasted in:** Word's equations come in as prose's own, editable, and so do a
  web page's (MathML). Plain text with LaTeX in it pastes as equations too:
  `$x^2$` or `\(x^2\)` in a line, `$$…$$` or `\[…\]` on a line of its own (`$5` stays a price).
- **Tables and numbers from R** (Insert ▸ Table from File, Value from File): a table made from a
  CSV, TSV or Excel file R writes (`fwrite(summary.table, "./Results/table_1.csv")`), and numbers in
  the text from a values file (one name and number per row, or JSON; the dialog shows the R lines).
  When R writes the file again, the table and numbers follow within a few seconds, also on opening
  the document. With Track Changes on, what changed shows as tracked changes by "R: table_1.csv",
  so co-authors see what the new analysis changed; a change of R's that nobody accepted yet is
  replaced by the newer one. A linked table is locked: its caption and notes, formatting, and note
  markers are yours, its cells follow the file (right-click ▸ Unlink from File to edit them by hand).
  A file moved with its project folder (or opened on another computer) is found from the document's
  folder; one that's gone keeps its last values, said once.
- **Table notes** (Table ▸ Note, or right-click): in a cell or the caption, a marker there and its
  note under the table; elsewhere in the table, a general note ("Values are means ± SD"). Notes are
  lettered a, b, c by where their markers first come (caption first, then row by row), general ones
  first, unmarked, and follow the journal: Science's and PNAS's *, †, ‡, The Plant Journal's †, ‡, §,
  Genetics' and G3's italic letters. In Word they're the "Table Note" style, 9 pt.
- **The right-click menu:** spelling suggestions (the Mac's own) and Learn Spelling; Cut, Copy and
  Paste; New Comment and Link. It also has what fits the spot clicked: a figure's crop, a table's
  rows and columns and notes, a linked table's or number's file, a link, a citation, or whether a
  heading is numbered. Leave Out (or Put Back In) is there too, for the paragraph, figure or
  selection clicked.
- **Pasting from Word and Google Docs** keeps headings, lists, tables, footnotes, super- and
  subscripts, bold, italic and links. Text colours and highlights stay behind: what you paste takes
  the Automatic colour, so text from a dark window shows on a white page. (Copied within prose, or
  from one prose window to another, it keeps the colours you gave it.) Pictures become figures, with a "Figure 1." line below as the caption.
  Paperpile citations become citations. A PDF or picture on its own (copied from mosaic,
  PowerPoint, or as a file in the Finder) pastes as a figure at its true size.
- **Copying into Word** (and other apps): text you haven't coloured pastes in Word's Automatic
  colour, so it shows on Word's dark page in dark mode and prints black. A font colour you chose
  stays, a highlight comes in as Word's own highlight, a citation as the text it shows ("1",
  "(Smith et al., 2020)") and a cross-reference as its label ("Fig. 2"). Pasting back into prose
  gives the same text, citations and all.
- **LaTeX-style typing** (Settings, beside the symbol codes): `--` becomes an en dash (–) and `---` an
  em dash (—); ``` `` ``` and `''` become curly quotes (“ ”); `\-` marks a hyphenation point (the word
  may break there at the end of a line, with nothing shown otherwise); and `~` typed between two
  characters with no space either side becomes a non-breaking space ("Fig.~2", "et~al."), so the two
  stay on one line. With a space or an opening bracket before it (" ~5 cm", "(~5 cm)") the `~` stays,
  meaning "about". `\name` then a space puts in a defined term. Backspace straight after any of them
  puts back what you typed, and AutoCorrect's own (`-->` →, `<--` ←, `~=` ≈, `\mu` µ) keep working.
- **Edit ▸ Copy as LaTeX** (also on the right-click menu) copies the selection as LaTeX to paste
  into a .tex file: citations as natbib's \citep, \citet, \citeyearpar or \citeauthor (as each
  reads) with their keys, cross-references as \ref, tables as booktabs tabulars in a table float,
  figures as \includegraphics of their files' names (with the page and crop), and equations,
  numbered ones with their \label. Put the figure
  files in the LaTeX project's folder too.
- **Pasting LaTeX:** text that is clearly LaTeX (a \section, a \cite, a \begin{…} with its
  \end, or several commands) becomes prose's own as it's pasted: headings, emphasis, lists,
  footnotes, tables, equations and cross-references, and citations matched by key to the document's
  references and your libraries (a key found nowhere stays a citation, and Check for Submission
  lists it). ⌘Z straight after gives back the text exactly as you pasted it. Text with a stray
  backslash or % (a Windows path, "5% of trees") pastes as it is. A figure comes as its legend,
  since its picture isn't on the clipboard: Insert ▸ Picture places it. Settings has a switch to
  paste LaTeX as plain text.
- **Symbols and AutoCorrect:** Insert ▸ Symbol has the symbols science writing uses, with names to
  search. Click one and it goes in at the cursor and the box closes
  (the ones you used lately are at the top next time). AutoCorrect turns `-->` into →, `+-` into ±, `<= ` into ≤ and `\alpha` into α. Backspace
  undoes it, and Settings turns it off. The codes (`\mu`, `\deg`, `\pm`, `\times`, `\alpha` …,
  then a space or punctuation) work in comments and in dialogs' text boxes too.
- **Hold a key for its symbols,** as the Mac holds a letter for its accents: hold m for µ, d for °,
  a for α and Å, x for ×, - for – and —, < for ≤, > for ≥, = for ≠ and ≈, + for ±, t for θ, and so on
  through the Greek letters (Shift for capitals: D for Δ). A small menu opens above the cursor after
  a moment; type its number (1, 2, 3 …; 0 for the tenth), click one, or use ← → and Return. Esc, or
  any other key, closes it. Letters with accents keep the Mac's accents, in the Mac's order, first
  in the same menu (hold e, then 2, for é, as before), so the Mac's own accent menu is turned off in
  prose while this one is on. It works in the document, comments and dialogs' text boxes. Settings ▸
  Symbol Shortcuts… lists the keys and their symbols, and the codes, for you to change, add to or
  take out (Restore Defaults puts prose's back); Settings turns the menu off, which gives the Mac's
  accent menu back from the next time prose starts.
- **A capital at a sentence's start:** a word you type in lower case where a
  sentence starts gets its capital when you finish it. Only where a sentence really starts: after
  "(Fig. 1A).", "SFL-1." or "37 °C.", but not after a closing bracket, "Fig.", "e.g.", "et al.",
  "U.S." or a symbol, and not words like mRNA or p53. Backspace straight after keeps it in lower
  case (and prose leaves that word alone). Settings ▸ AutoCorrect turns it off. The Mac's own
  automatic capitals took a word after ")" for a sentence's start; prose now turns those away.
- **Format Painter** (Home ▸ brush, ⇧⌘C / ⇧⌘V) copies the formatting where the cursor is onto the
  text you select next, or a paragraph you click (double-click the brush to keep going until Esc).
  **Change Case** (⇧F3) steps the selection, or the word at the cursor, through UPPERCASE,
  lowercase and Capitalize Each Word.
- **Highlighter and font colour** (Home ▸ Font, Format ▸ Highlight / Font Color): click to give the
  colour shown in the button's bar, or the arrow for the others. There are 15 highlight colours
  (the ones a Word file can hold) and ten standard font colours, plus More Colors…. They go to Word
  as Word's own highlights and colours, and come back from Word files you open (pasted text leaves
  its colours behind). On Dark's dark page a colour shows in a lighter or darker shade where it needs
  one to be read on the page, a comment or a highlight; the document keeps the colour you chose. They also show in the PDF and the LaTeX export.
  Clear Formatting and ⌃Space leave highlights alone.
- **The mini toolbar:** select text with the mouse (drag, double- or triple-click) and a small bar
  appears above it. It has Bold, Italic, Underline, superscript and subscript, the highlighter,
  font colour, the style (Normal, Heading 1–3), Link, New Comment and Remove Formatting. It starts
  faint, comes up as the mouse nears it, and goes when you type or move away. Selecting with the
  keys doesn't bring it up. View ▸ Mini Toolbar turns it off.
- **Leave Out** (Format ▸ Leave Out, ⌘/; Home ▸ Paragraph; or right-click): keeps text in the
  document without printing or counting it, such as a draft paragraph you aren't ready to cut, or a
  figure you may bring back.
  - With the cursor in a paragraph, ⌘/ leaves out the whole paragraph; with text selected, exactly
    what's selected. A figure, table, equation or data file is left out whole: select it, or put the
    cursor in its legend or caption. In an empty paragraph, what you type next is left out.
  - What's left out shows light grey with a % in the margin. ⌘/ again with the cursor in it, or
    Format ▸ Put Back In, puts it back. The first time, the status bar says what it does.
  - It's saved in the document, and Find and spelling still see it. It's not on the typeset pages,
    in print, or in any export: PDF, Word, LaTeX, the Submission Package and the Submission Form's
    copies.
  - Word, character and section counts skip it, and Check for Submission ignores it. A figure,
    table or equation in it has no number, and the ones after it renumber. A cross-reference to a
    left-out figure shows ?? (as one to a deleted figure does) until it's put back. A reference
    cited only in left-out text isn't in the reference list.
  - With Track Changes on, words you leave out are tracked as other formatting is: shown deleted
    and inserted again, for a co-author to accept or reject. A whole figure, table or equation is
    left out directly (Undo puts it back).
- **Versions** (Format ▸ Version, View ▸ Version, the status bar's Version button): one document
  that prints as several, such as a paper and a thesis chapter, each in its own journal or
  template.
  - **Format ▸ Version ▸ Versions…** names them and gives each its journal (Paper in New
    Phytologist, Thesis in a dissertation template); the first time it offers Paper and Thesis.
    Text you don't put in a version is in every version.
  - **Format ▸ Version ▸ Only in Thesis** (or right-click ▸ Version) puts the paragraph the cursor
    is in, or exactly what's selected, or a whole figure, table or equation, in that version only.
    **In Every Version** takes it back out of the version; **In No Version** is Leave Out. With
    three versions or more, **In Some Versions…** ticks several.
  - Text in some versions only has a faint tint, with the versions' names in the margin beside it
    (shortened to their first letters, "P · T", where the margin is too narrow for them).
  - **Show a version** with the status bar's Version button or **View ▸ Version**: the text that
    isn't in it turns light grey (as left-out text does), takes no number and isn't counted. What's
    left counts as that version's pages count it: headings, figures, tables, equations, footnotes,
    numbered lists, citations and Supplementary Notes. The reference list under References and the
    References pane have only the version's references, the Contents and the other lists only what's
    in it, and an abbreviation is spelled out at its first use there. The pages beside switch to that
    version's journal. This is only a view: nothing in your text changes, the document isn't marked as
    changed, and a save keeps the same text (and remembers which version is shown). **All Versions**
    shows everything again.
  - With a version shown, **Format ▸ Journal…** changes that version's journal, with the usual list
    of changes to apply (house style, legends, panel labels). Just showing a version never makes
    those changes.
  - **Export as PDF, Word or LaTeX** and the **Submission Package** ask which version to make,
    starting with the one shown, and make it from that version's text in its journal. Print
    Preview, Check for Submission, the Submission Form and Send to Google Docs follow the version
    shown.
  - Renaming a version in Versions… renames it on its text too; deleting one leaves out the text
    that was only in it (kept, in grey, so nothing is lost). Copy and paste within prose keeps
    which versions text is in.
- **Alignment** (Home ▸ Paragraph, ⌘L ⌘E ⌘R ⌘J): a paragraph left, centred, right or justified
  (in a figure legend ⌘L puts in the next panel label instead: see Panel labels in legends).
  Text is justified throughout unless Layout ▸ Justify Text is off (then left-aligned). The pages,
  Word and LaTeX all follow it. The title, the authors and the headings are left unjustified (a
  heading you justify by hand stays justified).
- **Hyphenation** (Layout ▸ Hyphenate): off unless you turn it on, so no word is broken with a
  hyphen at the end of a line. Turned on, long words are broken where it helps. Each document keeps
  its own choice, and the editor, the pages, Word and LaTeX all follow it. With it off, LaTeX gets a
  little more stretch between words so lines stay inside the margins. The title, the authors and
  the headings are never hyphenated.
- **Long words stay on the page**: a word too long for its line (a web address, a DNA
  sequence, an accession or file name: anything of 22 characters or more) breaks at the margin
  instead of running off the page, with no hyphen added. It's the same in the typing view, Typeset
  Pages, Pages Beside, the PDF, LaTeX (every journal's own class, and its reference list) and Word,
  in the body, two columns, headings, the title, table cells, legends, footnotes and references.
  Nothing is added to the text: a sequence copied from the PDF is the sequence. Ordinary words still
  break only between words. In Word, a table with such a word gets fixed column widths (Table
  Properties ▸ Column), so Word breaks the word in its cell rather than widening the table past the
  margin; in LaTeX, a table too wide for the page gets columns that wrap.
- **Grammar & Spelling** (its own ribbon tab): both checkers run on this Mac, so your text stays here.
  - **As you type:** Harper checks each paragraph in the editor (about 20 MB of WebAssembly, no
    install). Grammar issues get a wavy blue underline, style a dotted amber one. Right-click for
    the fix, Ignore, or Turn Off this rule. ⌘; and ⇧⌘; step to the next and previous issue.
  - **Spelling:** on a Mac, prose checks every paragraph with the Mac's own dictionary, including
    text opened or pasted in, and the words you've taught your Mac. A misspelled word gets a wavy red
    underline and is listed in the Issues pane. Right-click it for the Mac's suggestions, Learn
    Spelling (into your Mac's dictionary, for every app) and Ignore. It checks in the English chosen
    on the tab (US English unless you change it), so "Teh" is caught even though the Mac's own guess
    at a sentence's language would let it pass. Words prose knows are never flagged: species and gene
    names, the abbreviations you've defined, words in the Dictionary, and the scientific dictionary's.
    Words in capitals (GATK), words with numbers (SFL-1) and web and email addresses
    aren't flagged either. On Windows and Linux, Harper's spelling does the same. If one checker
    can't start, the others still underline, and the reason goes into prose's log (Help ▸ Report a
    Problem takes it along).
  - **Check Thoroughly:** LanguageTool's many more rules, at its "picky" level, so every style rule
    is on. The first time, prose asks, then downloads LanguageTool (252 MB) and the Java it runs on
    (43 MB) into its own folder, about 550 MB on disk. LanguageTool's n-gram data, which helps it catch confused words, is
    offered next as an optional 9 GB download (LanguageTool… offers it again later). LanguageTool
    uses about 1 GB of memory while it runs and stops 10 minutes after the last check.
  - **Long sentences** (more than 40 words) are marked where sentences really end: a full stop
    after a bracket, a symbol or capitals ("(Fig. 1A).", "… in SFL-1.", "… 37 °C.") ends one, and
    "Fig.", "e.g.", "et al." and "U.S." in the middle of one don't. A single capital ends one when
    it names something or a new sentence clearly follows ("… chromosome A. The next"), not as an
    initial ("J. Smith", "E. coli"). The check for a capital at a
    sentence's start goes by the same sentence ends.
  - **Issues** opens the pane: every issue in order, with Go To, the fixes, Ignore and Turn Off Rule.
  - **Rules…** lists every rule of both checkers, on or off: Harper's 971 in its 16 groups, with
    search, and LanguageTool's kinds of issue. On a Mac, Harper's spelling rule and LanguageTool's
    spelling checker start off, since the Mac's dictionary already checks spelling; on Windows and
    Linux, Harper's spelling is Check Spelling (underlines with suggestions). Harper's "split words"
    rule starts off too, as it takes scientific compounds for two words ("rootstocks" as "root
    stocks"). LanguageTool's confused words (affect/effect, from the n-gram data) stay on.
  - **Dictionary…** holds words the checkers take as written (names, species, genes); a word typed
    in lowercase there counts at the start of a sentence too. It also has the **scientific
    dictionary**: scientific words spelling leaves alone (aneuploidy, kinetochore, chromothripsis,
    *Helianthus*, µmol), offers as corrections on the right-click menu and in the Issues pane
    ("kinetocore" → kinetochore), and Complete Words offers as you type. The first time, Download
    (about 140 MB, from each source's publisher, each file checked) builds it into about 40 MB in
    prose's folder; nothing is sent anywhere. It has four parts, each ticked on or off in the dialog:
    - **Life sciences and medicine:** MeSH (the National Library of Medicine's headings) and the Gene
      Ontology, plus genomics words neither has yet (chromoanagenesis, chromoplexy).
    - **Species and genes:** NCBI Taxonomy's genera, families and orders as written (*Helianthus*,
      Asteraceae), and a species' second word only after its genus (*Helianthus annuus*, *H. annuus*),
      so a Latin word on its own never hides a typo. The species and genes in Format ▸ Species and
      Genes… are known whether this part is on or not.
    - **Chemistry and units:** ChEBI's names, and every unit with every prefix (µmol, kDa, nM,
      nanomolar, kilobases).
    - **Your own words:** terms that recur in your recent documents (in three paragraphs or more) and
      in your reference library's titles, abstracts and keywords (in two references or more),
      gathered on this computer; Gather Again reads them again. Placeholder text ("Lorem ipsum…") and
      one-letter slips of a word you use far more often are left out.

    A word in lowercase matches in any case; one with capitals only as written (DNase). A rare word
    one letter away from a common English word is left out of every part, so the dictionary never
    hides a typo such as "teh" or "recieve". The tab also has the English used (US, UK, Canada,
    Australia), spelling on or off, Complete Words, Thesaurus and Word Count.
  - **Complete Words** (on the tab, and Review ▸ Grammar): once you've typed three letters of a word
    and one word clearly fits, the rest of it shows in grey after the cursor. Press Tab to take it;
    keep typing to ignore it (typing its next letter keeps it showing); Escape puts it away. The
    words come from this document first, then your Dictionary and the species and genes prose
    italicizes, then the scientific dictionary, then common English; when two of them fit about
    equally, nothing shows. With nothing showing, Tab does what it always did (the next table cell,
    a list item in a level). It works from word lists already in memory, so typing stays as fast. It
    works the same way in a comment's reply box, a figure's Alt Text, the boxes in Layout ▸
    Statements and the decision-letter box of Response to Reviewers: the grey shows when you're
    typing at the end of a line, Tab takes it and you stay in the box, Escape puts it away. The
    Mac's own predictions stay off in prose, in comments, Find and dialogs too.
  - **The Mac's own writing help is off** in your document, comments, Find and dialogs: the
    suggestions macOS 27 underlines under words, spelling corrected as you type, predicted words,
    and the Mac's own text replacements and smart quotes. prose's own AutoCorrect, smart quotes,
    Tab completion and grammar check do these jobs, and Backspace undoes them. To have the Mac's
    back, tick "Use the Mac's own writing help" in Settings (prose ▸ Settings). The red spelling
    underlines and Writing Tools on the right-click menu work either way.
  - **Spelling in comments and other boxes** is prose's own, the same as in your text: a comment's
    reply box, a figure's Alt Text, the boxes in Layout ▸ Statements and the decision-letter box
    of Response to Reviewers underline a misspelled word with the same wavy red line, but leave
    alone the words prose knows: your Dictionary, species and genes, your abbreviations and the
    scientific dictionary. So "teh" is underlined in a comment and "chromothripsis" and
    *Helianthus* aren't. The word you're still typing is underlined once you move on from it.
    Right-click an underlined word for prose's suggestions and Learn Spelling. Grammar & Spelling ▸
    Check Spelling turns these underlines off and on too. Typing in the boxes is as fast as before.
  - **Spelling Exchanges…** holds your own replacements, such as SFL1 → SFL-1: one list for every
    document, plus a document's own entries (its entry wins). Whole words, any case: "sfl1" becomes
    "SFL-1", but "SFL10" doesn't.
    - Typing one gives the replacement when you finish the word; Backspace straight after puts back
      what you typed.
    - Ones already in the text (imported, pasted, a co-author's) are underlined, with Fix and Fix
      All in the right-click menu and the Issues pane.
    - Save and Replace All replaces them all at once. Right-click selected words ▸ Add Spelling
      Exchange… starts an entry from them.
  - Citations, cross-references and equations are read as stand-ins, so the sentence around them
    still reads right. Ignored issues are kept with the document.
- **Thesaurus** (right-click ▸ Synonyms, or Review ▸ Thesaurus ⇧F7 for the pane):
  - Synonyms come from the Mac's own Oxford thesaurus (offline), put into the word's form:
    "increased" → "elevated", "has risen". On Windows and Linux they come from Open English
    WordNet (free, CC BY 4.0), downloaded once (11 MB, about 30 MB on disk) the first time the
    thesaurus is used, with its meanings shown; its synonyms are plainer than Oxford's.
  - The pane's **In published papers** counts how often each alternative appears between the same
    neighbours in Europe PMC's abstracts, with example sentences from the most cited. It can be
    limited to papers that mention your field words.
  - **Scientific vocabularies** gives MeSH, Gene Ontology and Plant Ontology names for a term.
  - Only the word, its neighbours and the field words are sent to those two services.
- **Navigation:** drag a heading to move its whole section. Right-click a heading to move it up or
  down, promote or demote it (with its subheadings), or select or delete it with its content.
- **Numbered headings** (Layout ▸ Numbered Headings): 1, 1.1, 1.1.1, on the pages and in Word and
  LaTeX alike. Each journal has its own default (MBE numbers its sections). Back matter
  (References, Acknowledgements…) is never numbered.
- **Table of Contents, List of Figures, List of Tables** (References tab) keep themselves up to date
  with page numbers. Each export writes its own version: in the PDF, in LaTeX, and as
  Word's TOC fields. Each button stays lit while the document has one; click it again to take it
  out (⌘Z puts it back).
- **An index** (Insert ▸ Index Entry, Insert ▸ Index; on the References tab, Mark Entry, with Index
  behind its arrow):
  - **Index Entry** (or right-click ▸ Index Entry… on selected words) puts the word you're in, or the
    words you've selected, in the index. Type the **main entry** it's listed under (it starts as the
    words themselves) and, if you like, a **sub-entry** listed under it ("hormones", then "abscisic
    acid"). Choose **This use** or **Every use** of the words in the document (whole words, capitals
    or not). The words get a faint dotted underline. Opened on words already in the index, the
    dialog lists their entries, each with **Remove** (just here) and **Remove Every Use**. Marking
    isn't a tracked change; ⌘Z takes it back.
  - **Insert ▸ Index** puts the index where the cursor is (at the end, usually; a dissertation's
    goes in its contents): each main entry in alphabetical order under its letter, with the pages
    its words are on (three or more pages in a row as a range, 4–6), and its sub-entries under it.
    Click an entry to go to its words. Click the button again to take the index out (⌘Z puts it back).
  - On the pages and in the PDF it's in two columns, with the page numbers as printed. The LaTeX
    export marks each entry with \index and puts \printindex where the index goes (the package's
    PDF has it already sorted). The Word file marks each entry with Word's XE field and puts an INDEX
    field where the index goes, filled in with the entries: Word adds the page numbers when it
    updates the fields (it asks when the file opens; say Yes).
  - Words you've left out (⌘/) make no entries, and a heading's entry is listed for the page the
    heading is on.
- **The references you cite** show as the journal lists them, in its style and numbering:
  - under the References heading (read-only there; the exports make their own list);
  - in the References pane (References ▸ Reference List, View ▸ References), where each entry shows
    how often it's cited, with Go To stepping through its citations;
  - at the citation itself: point at it and a card shows each of its references in full, as the
    list has them, with its DOI and PubMed to click (they open in your browser). A citation whose
    reference the document has no details for says so. Anyone who opens the document sees these,
    whether or not the papers are in their own Zotero or Paperpile, because every cited reference
    is kept in the document itself.
  All of these update as you cite and when you switch journal. On the typeset pages, in the PDF,
  in Word (as "page break before" on the References heading) and in LaTeX, the reference list
  always starts on a new page, its References heading at the top (in a dissertation, each
  chapter's list), without a blank page when it would start a page anyway.
- **Citations in the text** read as the journal prints them: numbers for a journal that numbers
  them, "(Smith and Lee 2020)" for an author–year journal (Genetics, G3, The Plant Cell, New
  Phytologist, MBE…). View ▸ Citations While Writing ▸ Author–Year (or References ▸ Author–Year)
  shows author and year whatever the journal, APA's for one that numbers them, as does the list
  under References. The pages and every export keep the journal's own style, so a Nature draft
  can read "(Smith & Lee, 2020)" while its PDF has superscript numbers. One click turns it back.
- **Zoom**, from 10% to 500%. Pinch the trackpad over the page, or hold ⌘ (Ctrl on
  Windows and Linux) and turn the mouse wheel: the spot under your fingers or the pointer stays
  where it is, and a mouse wheel goes 10% a click. The status bar has a zoom slider between
  − and +: drag it, double-click it (or click the little mark in its middle) for 100%. To type a
  zoom, click the percentage beside it, type a number and press Enter (**150** or **150%**); Tab
  or clicking elsewhere sets it too, Escape puts the zoom back, and a number past 10% or 500% goes
  to that limit. The **▾** beside the percentage lists 50%–200%, **Page Width** (the page as wide
  as the window) and **Whole Page** (one page all in view). The View tab's Zoom group and the
  View menu have Zoom In, Zoom Out, 100% (Actual Size, ⌘0), Page Width, Whole Page and Zoom…
  (the **Zoom** box, where you type a zoom or choose one). prose remembers the zoom for next time. Only the page zooms: the ribbon, the panes and
  the status bar stay the same size. **Comments zoom with the page**: their cards get
  smaller or bigger with it, stay just to the right of the page and level with their words, and
  never cover the text; Page Width and Whole Page leave room for them when they're shown.
- **Print Preview** (View ▸ Print Preview, File ▸ Print Preview, ⌥⌘P) shows the typeset pages as
  the PDF will print them. It opens at 100% (actual size) every time, and has the page you're on,
  Fit Width, 100%, bigger and smaller, and Export PDF…. A pinch or ⌘ + scroll zooms it too
  (10%–500%), separately from the document's own zoom. Esc closes it.
- **Word Count** (Review ▸ Word Count, or click the count in the status bar) shows each part (title,
  abstract, main text, Methods, legends, figures, references) against the journal's limits. Each
  journal's own way of counting is used, and the status bar says when a part is over. The limits
  come from the journals' pages (looked up 2026-11-13). Those marked ≈ come only from search
  excerpts of pages that couldn't be read, so check them. Any limit can be changed for one
  document.
  - **Citations:** each word count is given two ways. Without citations, neither the citations
    prose puts in nor ones typed as text (“(Smith et al., 2020)”, “[1–3]”, the year in “Smith et al.
    (2020)”) count. With citations, each counts as the words it shows.
    **Count Citations as Words** chooses which one is checked against the limits (and by Check for
    Submission, Compare Journals and the Submission Form); it's off to start with.
  - **Characters:** every part also has its characters, with spaces and without, and the top line gives the whole document's. They're counted from what
    prints: several spaces in a row count once, the end of a paragraph isn't a character, and a
    citation that isn't counted takes the space before it with it.
  - **The status bar** gives the count of the part your cursor is in, counted as Word Count counts
    it and following that switch: the section under the nearest Heading 1 above the cursor, or the
    title, the abstract, a figure legend, a table caption, a footnote or the reference list. Where
    the journal sets a limit for that part it shows it, ≈ and all: "Abstract: 210 of 200 words · 10
    over · 1,312 characters", "Figure 2 legend: 143 of 250 words · 902 characters", "References: 48 of
    50 references". Characters are with spaces. In a section of the main text it adds the main
    text's total: "Results: 1,240 words · 7,512 characters · main text 4,031 of 4,300". Before the
    first heading (or with no headings) it reads "Main text: 4,031 words · 24,600 characters". Under
    a heading that is itself called "Main text", it gives the main text's count once, the same as
    Word Count's Main text row (with Methods, where the journal counts them), then that heading's
    own words: "Main text: 6,212 words · 38,950 characters · 4,108 words under this heading". When
    other parts are over their limits it ends "· 1 other part over limit". Clicking it opens Word
    Count. With text selected it shows "120 of 5,400 words · 734 characters": the selected words,
    of the whole document's, counted the same way. The status bar, Word Count, the title's count
    and a selection always count alike: a line break is a space, an equation counts the characters
    it shows, and a number linked from R counts as its number.
  - **The title's count:** with the cursor in the title, a small grey count sits under its right
    end, like the counter under a box with a limit: "14 words · 96 of 150 characters", against
    the journal's title limit. Past the limit that part turns red and says how far over ("156 of
    150 characters · 6 over"); ≈ marks a limit not confirmed from the journal's page. It's never
    printed and goes when the cursor leaves the title. Characters include spaces, as journals
    count them; words are counted as Word Count counts them. Italics, subscripts and superscripts
    don't change the count, and citations or footnote marks in the title aren't counted. The status
    bar says the same ("Title: 14 words · 96 of 150 characters"), and Check for Submission uses
    the same count.
  - **A heading's count:** with the cursor in a heading, the status bar starts with the heading's
    own words and characters: "Heading: 9 words · 64 characters · Results: 1,240 words · …". (None
    of the journals sets a limit for headings, so there's no count under them.)
- **Check for Submission** (Review ▸ Submission ▸ Check) opens a pane that lists what the journal would send back:
  - errors first, then warnings, then notes;
  - each with **Go To**, and **Fix** where prose can do it.
  It covers placeholder text, limits, required and misnamed sections, Document Info (authors,
  keywords, the short title against a journal's running-title limit), the abstract, figures too wide, missing alt text where the journal asks
  for it, citations with no reference, mentions of placed figures that aren't linked to them,
  typed figure references not in the journal's form, references to a panel their figure doesn't
  have ("Fig. 2k" when Figure 2 has panels a–h, where prose could read the figure's labels; each
  with Go To), legend prompts still to fill in, legends that
  describe panels their figure doesn't have or miss ones it does (where prose could read the
  figure's labels), and highlighted or coloured text left in (Fix: Remove Highlights, Remove
  Colours).
- **Submission Package** (Review ▸ Submission ▸ Package, or File ▸ Submission Package…) runs the
  check, asks whether it's a first submission or a revision, and makes a folder beside the
  document with the files that journal's submission system asks for. Figures from mosaic without
  the journal's panel labels get them first (ticked; mosaic makes the copies beside your files). Its formats and settings come
  from each journal's submission rules (looked up 2026-11-13).
  - The dialog opens on a summary: what the journal asks for at that stage, in a few sentences
    (with a link to its author pages), and **Will make**, the names of the files the package will
    write, in order.
  - **Customise…** shows every choice: the manuscript's formats, line numbers and double spacing,
    figures in it or as files of their own (PDF or TIFF, resolution, file names such as Fig1 or
    Smith_Fig1: type a pattern, or ▾ beside it for the usual ones), tables in the text or at the end, the Supplementary Information (one file or each
    item its own, PDF or Word, long tables as spreadsheets), Extended Data figures, the marked-up
    copies, the blinded manuscript, the cover letter and the data files. Each starts as the journal
    asks, with what it asks written beside it. A choice that differs is marked **(changed)**, here
    and beside the files it affects in Will make; **Back to <journal>'s rules** puts every choice
    back.
  - **Supplementary figures as files of their own**, for any journal, from the supplement at the
    end of the document or from its own linked file: tick it in Customise, then keep them in the
    Supplementary Information file too, or leave only their legends there, each where its figure
    was. Journals that take each supplementary item as a file of its own (PLOS, GSA, The Plant
    Journal) already do this.
  - Your choices are kept with the document, for each journal and stage; another journal starts
    from its own rules. The Read me lists what was chosen in place of the journal's rules.

  The folder has:
  - the manuscript in the formats chosen (pre-ticked from the journal's preference): changes
    accepted, comments left out, lines numbered and double-spaced;
  - its figures in it, as files of their own (vector PDFs, or TIFFs for PLOS Genetics, The Plant
    Cell, MBE and New Phytologist), or both (Horticulture Research), named as the journal asks
    (Genome Research's Smith_Fig1);
  - at revision, a copy with the changes shown (not for Genome Biology, which asks for none);
  - the Supplementary Information as the journal takes it: one file (New Phytologist's in Word), or
    each item a file of its own named the journal's way (PLOS's S1_Fig, S1_Table, S1_Text; GSA's
    Figure S1), tables too long for its pages as spreadsheets (Heredity, Cell, The Plant Cell), its
    data files named as the journal numbers them, Nature's Extended Data figures as files of their
    own with an SIGuide, and The Plant Journal's full legends in a Word file;
  - a blinded manuscript and its title page where the review is double-anonymised (Heredity; an
    option at Nature);
  - a Read me listing each file, what else the journal asks for that prose doesn't make (Nature's
    Reporting Summary, The Plant Cell's revisions checklist), anything to look at (a figure file
    over the journal's size limit), and what Check for Submission still finds.
  Rules for journals whose pages couldn't be read (Science, PNAS, Genetics, G3, Genome Research,
  New Phytologist, The Plant Journal, Molecular Plant, MBE) are marked as unconfirmed, in the
  dialog and the Read me.
- **Help ▸ Report a Problem** saves a small report file on your Desktop to send to whoever gave you
  prose: its version, your system, its switches and choices, and the last messages it logged
  (its log is in prose's settings folder, under logs). None of your documents go in it, and no
  names of your files or folders; it's a ZIP you can open to check. It's laid out as mosaic's.
- **Help ▸ Cite prose** copies the reference to cite prose in a paper or thesis (APA, with the
  version you have) and shows it, with **Copy BibTeX** and **Copy RIS** for a reference manager
  (in Zotero: File ▸ Import from Clipboard). See [How to cite](../README.md#how-to-cite).
- **Opening from the Finder:** a document double-clicked in the Finder opens straight into prose's
  first window: no blank document is set up and typeset first, so its pages come sooner.
- **Figures kept between openings:** the pictures of a document's figures are kept from one
  opening to the next (and for every document that uses the same figure), so a document with big
  figures opens again without drawing them again. The least recently used go once they take more
  than 300 MB.
- **How long opening took:** each time a document opens, prose writes one line in its log saying
  how long it took and which steps took the time (reading the file, setting up the text, the
  typeset pages, any moment the window didn't answer), so a slow opening can be looked into from a
  problem report. The document's name in that line is left out of the report, as all names are.
- **Several windows:** each document has a window of its own. New and Open use the window in front
  if it's blank. A document that's already open comes to the front, and documents double-clicked
  in the Finder open in prose.

## Files

- **Dragging files onto the window:**
  - a Word file (.docx) or prose document opens: in that window if it's blank, otherwise in a
    window of its own;
  - a LaTeX project's folder, its main .tex or an Overleaf zip opens as a new document (From
    LaTeX, below);
  - a picture (PDF, SVG, PNG, JPEG, TIFF, GIF, WebP, BMP, HEIC) is placed as a figure where it's
    dropped (for a PDF of several pages, choose which).
  A blank prose says so, with Open a Document…, until you type.
- **Your documents are `.pwf` files** ("prose writing file"). Documents saved before 16 November
  2026 are `.prose` files: they open in every way a `.pwf` does (double-click, File ▸ Open, Open
  Recent, dropped on the window, a recovered copy), and **Save keeps them as they are, under their
  own names**. **Save As** offers the `.pwf` name, and the
  old file stays beside it, unchanged. File ▸ Rename keeps a document's own ending.
- **A `.pwf` file** (or an older `.prose`) is one file that holds:
  - the text, as readable Markdown (`document.md`) and exactly (`document.json`)
  - the comments
  - the cited references
  - the figures
- **File ▸ Open** takes a Word file (.docx) as well as a prose document: it opens as a new prose
  document, with its comments (replies in their threads), tracked changes and pictures, and the
  Word file is left as it is (the first Save asks where to keep the prose document). It drops empty headings and offers to turn bold one-line
  "headings" into real headings.
- **From Google Docs with Paperpile:** download the Google Doc as Word and open it (File ▸ Open). Paperpile's
  citations, which are only linked text in Google Docs, become prose citations of the matching
  papers in your library (Paperpile's BibTeX link or .bib files in References ▸ Sources), found by
  their authors and year. A citation that could be either of two papers (say two Smith et al.
  2015) is shown in its sentence for you to choose; one not in your library stays as text.
  References ▸ Link Paperpile runs it again after you add papers to Paperpile. Paperpile's old
  reference list goes, since prose makes the list.
- **Citations that travel:** in a Word file prose exports, each citation is linked to its papers
  (and the file keeps their details), so archive's Word add-in can keep the citations up to date in
  Word, and a co-author without prose still has them, through Google Docs too. When the file comes
  back (File ▸ Open, Import, Compare or Combine), they are citations again, with their pages, of the
  papers in your libraries or as the file describes them; the reference list written into the file
  goes, since prose makes the list.
- **A highlight dragged from archive** goes in as a quotation, in quotation marks, followed by its
  citation with the page ("“…” (Okafor et al., 2019, p. 4)").
- **From LaTeX:** File ▸ Open takes a .tex file or the zip Overleaf downloads (Menu ▸ Download ▸
  Source). Choose the project's main .tex and prose reads the whole folder; dragging the folder onto
  the window works too. It opens as a new prose document, and your LaTeX files are never changed (a
  zip is only read). It brings in:
  - the title, authors and abstract, headings, lists, footnotes and emphasis, with the files that
    \input and \include bring in;
  - citations (\cite, \citep, \citet and the rest, with their "see" and page notes) and every
    reference in the project's .bib files, so the ones not cited yet are there to cite. A key the
    .bib doesn't have is looked up in your libraries (References ▸ Sources);
  - figures from the project's files at their true size, cropped to their drawing as Insert ▸ Picture
    does (\includegraphics' page= is kept), with their legends; tables with their captions; and
    equations, numbered ones with their numbers;
  - \ref, \eqref, \autoref and \cref to figures, tables, equations and sections, as cross-references
    ("Fig. 1").
  A box then says what came in and lists what prose couldn't take in, each with an example and the
  file and line it's on: drawings (TikZ), commands of your own it doesn't know (their words are
  kept), a figure or .bib file that isn't in the project, a reference to a label that isn't there
  (shown as ??), a reference list typed out with thebibliography. Layout commands (\vspace,
  \newpage, \clearpage …) are dropped without a mention, since the journal sets the layout. A
  figure from a folder remembers its file, as one placed with Insert ▸ Picture does; one from a zip
  doesn't, since the zip isn't kept. The first Save asks where to keep the prose document.
- **Renaming:** double-click the document's name at the top of the window (or File ▸ Rename…)
  to rename its file. Right-click the name for Rename…, Show in Finder, Copy File Path and the
  folders the file is in, as in mosaic.
- **If prose crashes:**
  - **Recovery copies:** while you have unsaved changes, prose keeps a hidden copy of them:
    the first 2 seconds after your first change, then about every 30 seconds
    (a copy that couldn't be written is tried again 5 seconds later). Your file itself only
    changes when you save. If prose doesn't close properly, it offers the changes back the next
    time it opens, and looks again 5 and 30 seconds later, in case you reopened it the moment it
    stopped (each copy is offered once; File ▸ Recover Unsaved Changes… lists them all). Click
    **Open** (on the left) to see the changes, then save to keep them; **Delete** (on the right)
    throws them away.
  - **Earlier versions:** History, below, keeps them: a checkpoint each time you save,
    on unless you turn it off. The versions prose kept before History was on for everyone (until
    December 2026, File ▸ Browse Versions) are brought into History, and File ▸ History… shows them.
  - **Replace It:** if a document's file was changed since you opened it, saving combines the two, or
    asks (see [A document you share](#a-document-you-share)); if you choose
    **Replace It** when it asks, the file's version is kept in History before prose saves over it, with
    History on or off, and the status bar says so.
  - Saving itself is crash-safe: prose writes the whole new file before replacing the old one.
- **History** (on unless you turn it off in Settings ▸ History): prose keeps checkpoints of each
  document on this computer, outside the file, so a file you send has none of them in it. If you
  used prose before History was on for everyone (December 2026), a notice in the status bar says
  once that it's on now, with **Settings ▸ History…** to turn it off; if you had turned it off, it
  stays off, and the notice says so.
  - **Checkpoints:** one each time you save, and one every 10 minutes while you have unsaved
    changes (every 5, 10 or 30 minutes, or never: Settings ▸ History). **File ▸ Save Checkpoint…**
    (⌥⌘S, or Checkpoint on the Home tab, there while History is on; with History off it offers to
    turn it on) saves the document and keeps
    it with a note ("Sent to Sam for comments"); a checkpoint with a note stays until you delete it. Older ones are thinned out: every one from the last
    hour, then one an hour for a day, one a day for a month, one a week for a year, and one a month
    after that (each step is a setting). If a checkpoint can't be kept (a full disk), the save still
    happens and prose says so.
  - **File ▸ History…** (⇧⌘H) lists the document's checkpoints by day, newest first, with their
    notes and word counts (**While editing** and **Named only** choose which show), and beside each a
    small picture of its first page. The pictures are drawn as you look at the
    list, not when you save, and kept, so each is drawn once; one that can't be drawn leaves its
    space empty. A checkpoint you delete, or that's cleaned up, takes its picture with it. Settings ▸
    History ▸ **Show a picture of each checkpoint** turns the pictures off: none is drawn or kept, and
    those there are removed. **Restore**
    makes the one you choose the document as it is, and saves it: it's kept as a new checkpoint
    ("Restored from …"), so nothing after it is lost and a restore can be undone by restoring the
    one before. **Open as Copy…** saves a checkpoint as a document of its own and opens it; its
    History starts with this document's, up to that checkpoint. **Compare…** compares the
    checkpoint you choose with the document as it is now, or with any other checkpoint, in a
    window of its own: side by side (the older on the left, see Review ▸ Compare) or as tracked
    changes. **Name…** names a checkpoint;
    **Delete…** removes one (asked first; the newest, which is the document as it is, stays).
  - **Undo Restore:** after a restore, **Undo Restore** (in the panel, and in the status bar once the
    panel is closed) brings back the document as it was just before, as a new checkpoint again.
    Restoring clears ⌘Z's steps: Undo Restore is how a restore is taken back. Restoring a “Sent as
    Word” or “Sent to Google Docs” copy kept between 2 and 7 December 2026, or opening one with Open
    as Copy…, says so when it may be missing text you had left out (prose kept only what was sent
    then).
  - **Drafts:** **New Draft…** starts another line of the document from the checkpoint you choose (a
    shorter abstract, a draft for another journal) and opens it; the draft open before stays as it
    was. Choose a draft in the History panel to see its checkpoints, and **Switch to This Draft** to
    open it. **Rename Draft…** renames one; **Delete Draft…** removes one you aren't in (**Bring Back
    a Draft…** brings it back for 30 days). The status bar says which draft is open when it isn't
    the first (Main); click it for History. Before Restore or a switch, the document as it is
    (unsaved changes too) is kept as a checkpoint. (Drafts are History's; Layout's Versions, text
    in some versions of a document only, are something else.)
  - **Combine:** **Combine…** in the History panel, with another draft chosen, brings that draft's
    changes into the draft that's open; **File ▸ Combine with a Copy…** does the same for a copy of
    this document (made with Save As, Open as Copy, or in the Finder and saved since): choose its
    file. prose finds the checkpoint both came from, so only what changed on the other side since
    comes in, tracked under the draft's or copy's name (Review ▸ Accept or Reject), as Review ▸
    Combine does with a co-author's copy: where both changed the same words, both are tracked side by
    side with a note to keep one. Comments, figures, tables and references come in with their text;
    Document Info (authors, affiliations, keywords) comes
    from the other side where only it changed it, and stays as yours where both did (the report says
    which, and names the references whose details differ). Settings (the journal, styles, abbreviations,
    Layout versions) stay as yours, and the report lists each that differs, with **Use Theirs** and then
    **Back to Mine**. The Supplementary Information, pictures, equations and
    formatting come in tracked as in Review ▸ Combine. Text the other side only left out, put back, or put in some Layout versions, its words
    the same, comes in tracked too (see Review ▸ Combine). **Undo Combine** (in the panel, then the status bar) brings back
    the document as it was. Combining needs History on: while it's off, Combine with a Copy… (and
    Restore from Backup…) are greyed in the File menu, and the line after them, **History Is Off:
    Settings ▸ History…**, opens the setting.
  - **Export with History…** (File menu) saves the document, then a copy of its file with its whole
    history inside: every draft, the named checkpoints, deleted drafts still kept. It opens like any
    document. Opened on another computer, its history comes into History there (if History is off
    there, prose offers to turn it on first): a draft that went another way here comes in as a draft of its
    own (“… (imported)”), and opening it twice adds nothing. Saved there, it's an ordinary file again.
  - **Backing up to GitHub** (Settings ▸ History, once prose's GitHub sign-in is ready there; off,
    and nothing is sent, until you sign in and turn it on). While it isn't ready, Settings ▸ History
    says that backing up isn't set up in your copy of prose yet: there's nothing for you to do, and
    **Export with History…** (above) makes a copy to keep somewhere else. Once it's ready: sign in to GitHub with a code, and each document's history is kept in a private
    backup of its own on your GitHub account, after each named checkpoint, once a day, or only when
    you ask (**Back Up Now** in the History panel, whose foot says when it was last backed up, or
    why not). The backup is named after the document when it's first made (prose-leaf-paper-…) and
    stays that if you rename the document or the backup; one deleted on GitHub is made again. Figures
    over 99 MB go to GitHub's large-file storage (1 GB free, then GitHub charges). **File ▸ Restore
    from Backup…** (once signed in) brings a document's backup in, on a new computer, or another
    computer's checkpoints before this one backs up again, and opens it. Sign Out of GitHub stops it;
    the backups stay on GitHub.
  - **History off:** nothing new is kept: no checkpoint when you save or edit, and no earlier
    version of any other kind (Settings ▸ History says so beside its switch, and asks the first time
    you turn it off). Two things are still kept, so nothing is lost: the copy sent to Google Docs or
    as Word (so Bring Back and Combine find what was sent), and a document's file changed by
    something else, before prose saves over it (Replace It, above). What History already has stays:
    File ▸ History… still shows it, and you can Restore (and Undo Restore) and Open as Copy; naming,
    deleting and drafts wait until it's on again.
  - **Renamed, moved or copied:** a renamed or moved file (File ▸ Rename… too) keeps its History. **Save As** gives the
    new document a History that starts with the original's. A copy made in the Finder, the first
    time it's saved, gets a History of its own that starts with the original's, or shares the
    original's, or starts empty, or prose asks (Settings ▸ History).
  - **Versions from before History:** the versions prose kept before History was on for everyone
    (until December 2026: one each time you saved, with File ▸ Browse Versions and File ▸ Name This
    Version, which are gone now) are brought into History when prose starts, History on or off, with
    their dates, names and word counts. It happens in the background: you can open and save
    documents meanwhile, and quitting part way is fine (it goes on at the next start). If it takes
    more than a few seconds, the status bar shows how far it is ("Bringing earlier versions into
    History: 40 of 250…"). The old versions stay where they were, untouched (the `versions` folder
    in prose's settings folder); prose never changes or removes them, and keeps no more of them.
    Named versions are named checkpoints now; Save Checkpoint… (⌥⌘S) names one. A document an
    earlier prose saved keeps its file as it was first, the first time it's saved with History.
  - **Google Docs and Word:** the copy that a Word file or Google Doc is made from ("Sent as Word",
    "Sent to Google Docs") is a named checkpoint of the whole document (left-out text too), kept
    with the Layout version sent, and Combine finds it again by the id stamped in the file,
    including copies sent before History was on (and copies sent with History off, kept all the
    same). A copy made in the Finder and never saved
    is saved first, so the checkpoint is its own.
  - **Room:** the History panel and Settings ▸ History say how much space History takes. A figure
    used by many checkpoints, or by several documents, is stored once. When all of it passes 2 GB
    (a setting), the status bar says so once, with a button for Settings ▸ History; **Keep history
    compact** (on) packs it tighter once a day, and **Clean Up Now** thins out
    every document's checkpoints by the rules and frees the room nothing uses any more.
  - **Pages and figures drawn one at a time:** prose draws the pages and the pictures of your
    figures one after another inside, never two at once, however fast you scroll through a long
    document full of figures. (Drawing two at once is what made prose quit unexpectedly before
    16 November 2026.) A figure file prose can't read shows as missing instead.
  - **PDFs read in a helper of their own:** the drawing is done by a small helper program that
    prose starts in the background (Activity Monitor lists it as a second "python" next to
    prose's own). If a damaged or unusual PDF
    makes it crash or freeze, prose itself keeps going with your document open: it starts a new
    helper and draws the page again; a figure that stops the helper twice (or takes more than a
    minute) shows as missing until you replace the file or reopen prose. Nothing to do on your part.
  - **A file changed elsewhere:** if the file was saved by something else since you opened it here
    (Dropbox, iCloud or Google Drive bringing a change from another computer, or the same file open
    in another window), Save brings those changes into yours as tracked changes, or asks first: see
    [A document you share](#a-document-you-share).
- **File ▸ Export:** after you choose where, a panel shows a progress bar that fills as each step
  finishes, with the step named under it (each figure, writing the files, the LaTeX check's passes,
  zipping). **Cancel** stops it and leaves no half-written file. At the end the panel becomes the
  "Exported" message, with Show in Finder.
  - **It closes by itself:** when an export simply worked, the panel says "Saved
    sunflower_draft_v5.docx · Show in Finder" for about 4 seconds, then fades away on its own (or just
    goes, if the Mac's "Reduce motion" is on). Point at it with the mouse, or Tab into it, and it
    waits until you move away. Return or Escape closes it straight away. It stays until you click
    OK when the export failed, when there's a warning to read (a LaTeX copy that couldn't be made into a PDF, a
    provisional journal template, figures made into pictures, a cover letter typeset without its
    own design), and after a Submission Package, which lists the files it made. Turn it off in
    Settings ("Close the export bar when an export finishes").
  - **Leaving out the figures:** with figures in the document, an export (PDF, Word or LaTeX) first
    asks two things, both off each time: **Leave out figure pictures** and **Leave out figure
    legends**. They go for the main text's, Extended Data and supplementary figures alike, and the
    text's references to figures stay as they are, with their numbers.
    - **Pictures out:** a journal whose manuscripts list the legends at the end (Nature, Genetics,
      Cell, Molecular Plant, The Plant Cell, Heredity, Horticulture Research) has them there, under
      "Figure legends"; otherwise each legend is where its figure was (one typed straight after a
      heading comes after the first paragraph under it), with no gap. Supplementary Information in
      a file of its own keeps each legend in its place.
    - **Legends out:** each picture keeps its label alone ("Figure 2"), so references to it can be
      followed.
    - **Both out:** a heading with nothing but figures under it goes too.
    - A Word file made this way isn't kept as "Sent as Word" or stamped: it's for reading or
      submitting. Review ▸ Combine would take what's missing as deleted, so send co-authors a whole
      copy.
  - **as PDF:** the typeset pages.
  - **as Word:** for co-authors and journals that take Word. Comments and tracked changes stay
    Word's own. The Word file has Typeset Pages' page, and its text looks as much as Word allows
    like the journal's own typeset PDF (what its LaTeX template prints):
    - **Page:** the same page as Typeset Pages: the same paper (A4 or US Letter) and the same
      margins, so the text sits in the same place, centred (Layout ▸ Margins in Word shows 25 mm
      all round on A4, 1 inch on US Letter, bioRxiv's 0.75 inch). Some journals' LaTeX templates
      print a smaller trimmed journal page on the paper (Nature's leaves 77 mm under the text, off
      to one side); Word doesn't copy that.
    - **Columns:** as in Typeset Pages: bioRxiv's two (the title and abstract across the page),
      one for the other journals. (PNAS prints two columns, but they don't fit Typeset Pages' US
      Letter page with 1 inch margins: its 87 mm one-column figures would be wider than a column.)
    - **Fonts and styles:** each style's font, size, bold or italic, alignment, spacing and indents,
      as the journal prints them: Normal, Title, Author, Affiliation, Abstract, Heading 1-3, figure
      legends, table captions and the references.
      Headings are black, as printed. Legends (Word's Image Caption style) and table captions
      (Table Caption) are upright, not Word's usual italic, at the size the journal prints them;
      the number and the title are bold on their own. If you set the Legend style yourself, Word
      uses yours. A font Word doesn't have (the LaTeX fonts, Computer Modern
      and its kin) becomes the Word font closest to it in width (Century Schoolbook for those).
      Where the journal's author guidelines ask for a font in a manuscript (Nature, Molecular Plant,
      New Phytologist and The Plant Cell: Times New Roman 12 pt), the Word file uses it instead,
      every style in that font and the headings, title and legends in proportion. Your own choices
      still win over the journal's: Format ▸ Font for Whole Document… and Home ▸ Styles.
    - **Page number and line numbers:** the page number where the journal prints it (Word's PAGE
      field in the footer or header); line numbers where the journal always prints them. With
      Layout ▸ Submission Version on, lines are numbered and spaced as the journal's review copy
      spaces them, in every Word export (not only in the Submission Package).
    - **Figures:** sharp 600 dpi pictures at the size they print in Typeset Pages, centred (a
      figure wider than the text, such as Nature's 180 mm double-column figure on its 160 mm text,
      is centred over both margins, reaching equally into each, as in Typeset Pages).
    - **Figures float, and pages fill:** each figure and its legend is one block that floats at the
      top or bottom of a page, as in a typeset paper, and the text runs on above and below it, so a
      figure never leaves a half-empty page behind it. In Word it's a **frame** (Word's own floating
      box for text and pictures: click the figure and you see its hatched border; double-click the
      border for its Frame settings: where it sits, top or bottom, and the distance from the text).
      The legend is ordinary text in Word's Image Caption style inside the same frame, not a
      text box, so it reads, counts, tracks changes and converts like any paragraph, and journals'
      systems keep it. In two columns (bioRxiv) a figure up to a column wide floats in its
      column and a wider one across both columns, without a section break of its own.
      - **Which page:** the page the journal's own typeset pages put it on (prose typesets the paper
        once in the journal's LaTeX template, a few seconds, shown in the export panel as "Placing
        the figures as the journal's pages do"; without the LaTeX tools or the publisher's files,
        prose's own pages decide), at the top or the bottom as there.
      - **Where Word has room:** Word puts a frame on the page where the paragraph after it starts
        (its anchor; the anchor symbol shows by that paragraph with ¶ on), and if that page can't
        hold the frame with the text before it, Word ends the page early. So prose works out Word's
        own pages (its fonts, line breaks, columns, Keep with next, Widow/Orphan control) and
        anchors each figure to the paragraph that puts it on the right page with the page before
        it full. A figure as tall as the page can only fill a page of its own, so the page before
        it may end a few lines short (as in the journal's PDF). A figure is never anchored to a
        displayed equation (Word would show it on the next page, over the figure there), and two
        figures at the top (or bottom) of pages are kept far enough apart that a few lines more or
        less in Word can't bring them onto one page, one over the other.
      - **Editing in Word:** a co-author can type, delete and move text freely; each figure stays
        at the top (or bottom) of the page its anchor paragraph is on, and moves with that paragraph.
        Dragging the figure moves its anchor. Deleting its anchor paragraph keeps the figure with the
        next one.
      - **Google Docs has no frames:** opened there, this file's figures land in the middle of a
        column, over the text beside them, with their legends centred down one column. Tick **For
        Google Docs** when Export as Word asks (or use File ▸ Copy for Google Docs… or Send to Google
        Docs, which do it themselves): each figure is then in the text where you typed it, its legend
        under it as an ordinary paragraph kept on its page, one wider than a column in a one-column
        section of its own, and none wider than the text. A figure typed straight after a heading
        comes after the first paragraph under it (and goes back when the copy does). The file opens
        in Word too; its figures don't float there, so a page may end early above one.
      - **Keep Here:** a figure with Keep Here stays in the text where you placed it, as before (in
        two columns, across both in a one-column section of its own).
      - **A position you chose** (Position on Page): the frame is set to that end of the page (Top or
        Bottom), and prose's own pages decide which page every figure goes on. If Word has no room there, the
        nearest place it has. Word's own pages can differ a little from prose's, so check a page
        chosen by its number.
      - **Opened again in prose** (Open, Review ▸ Combine, a Google Docs round trip): each figure
        comes back as a figure with its legend, where you had typed it (the Word file remembers that
        in File ▸ Properties ▸ Custom; if that's lost, as through Google Docs, it comes back where
        it was anchored).
    - **Equations:** a numbered equation is centred with its number at the right margin, on one line.
      A displayed equation has the space above and below it that the journal's pages leave (Word's
      Spacing Before and After on its paragraph, measured from each journal's LaTeX template).
    - **Headings run into their paragraph:** where the journal prints a heading level on the same
      line as its text (PNAS's "**Growth of the trees.** The trees were…"), Word does too, with the
      journal's full stop and space after the heading. The heading is still a Heading 2 (or 3), so
      the Navigation pane and a Table of Contents list it: its paragraph mark is Word's **Style
      Separator** (Word's own hidden paragraph mark for this: ⌘⌥Return on a Mac, Ctrl+Alt+Enter on Windows), and
      the full stop and space are in a character style of their own, "Run-in Heading 2 End". A
      heading runs in only before a paragraph of text (before a figure, a list or another heading it
      stands on its own line). Opened again in prose (or back from Google Docs), it is a heading
      followed by its paragraph, without the added full stop. Its Keep lines together is off, so a
      long paragraph with a heading run into it can break across pages like any other, instead of
      leaving the page before it short.
    - **Running heads and feet:** what the journal prints at the top or foot of its pages, in Word's
      header and footer, in the same fonts and places: Genetics, G3 and The Plant Cell's
      "2 | GENETICS, 2026" (page number outside, so it alternates: Word's
      Different Odd & Even Pages), MBE and Horticulture Research's journal line with its grey rule
      under it, New Phytologist and The Plant Journal's "2 of 12" and journal name with the rule
      above, PNAS's "PNAS  November 16, 2026" footer and "2 of 12", PLOS's "2/12". The templates'
      placeholders for what the publisher fills in later ("Volume XX, Issue x", PNAS's
      "Vol. XXX No. XX", "DOI added during production", the copyright line "to be updated by the
      publisher") are left out, in Word and in the LaTeX package alike. Page 1 is printed as the
      journal prints its first page (Different First Page), without the publisher's masthead or
      copyright lines. Each keeps the journal's distance from the text (the Word page has the typeset
      pages' margins, so the head or foot moves with the margin) and never comes nearer the paper's
      edge than 4 mm. The page numbers are Word's PAGE and NUMPAGES fields; the year and date are
      the day you export. The
      journals' templates print their journal's name there, never your short title or authors, so
      neither does Word. Journals whose pages carry only a page number (Springer Nature's, Cell
      Press's, Science, Genome Research) keep just that. In Submission Version you get what the
      journal's review copy prints.
    - **Tables:** ruled as the journal prints them: a rule above the table, a thinner one under the
      header row and one at the bottom, at the journal's own weights (Nature 0.8 and 0.5 pt, OUP's
      thinner ones, PNAS 0.5 pt with no bottom rule), no upright lines, the text in the journal's
      table font and size, the rows spaced as printed, the table centred where the journal centres
      it and as wide as its contents. The caption stays above and the table's notes under it, in
      the journal's note size (Word's Table Note style). Word's Table style takes the same rules,
      so a table you add in Word matches. The table's number reads the same on prose's pages, in
      the PDF, in the LaTeX package and in Word, as the journal's own printed articles have it:
      "Table 1." for most, Nature's "Table 1 |", and "Table 1" with nothing after it for Genome
      Biology, New Phytologist, The Plant Journal, MBE and Horticulture Research; the number in bold,
      and the caption's first sentence bold where the journal prints it so (Nature, Genome Research,
      PNAS, PLOS Genetics).
    - How each journal prints was measured from its LaTeX template by a tool
      (`tools/measure_journal_layout.py`) and kept in `prose/templates/word/layouts.json`. bioRxiv
      (house style) and the UC Davis dissertation keep their own Word templates.
    - **Authors and affiliations:** under the title, as the journal's PDF prints them: the authors
      (each name with its affiliation numbers raised, and an asterisk for the corresponding
      author), then the affiliations, the corresponding author's e-mail, and the abstract under
      the journal's name for it ("Abstract", or New Phytologist's "Summary"). They use Word's
      Author and Affiliation styles. The Submission Package's Word manuscript and Copy for Google
      Docs have them too; a blinded manuscript doesn't. A Word file prose made, opened again in
      prose (or brought back from Google Docs), puts them back in Document Info instead of the text.
      Affiliations are numbered by first appearance here, in LaTeX and on the pages, whatever
      their order in Document Info.
    - **Author details for co-authors:** Export as Word (and Copy for Google Docs) also asks
      whether to **Include the author details for co-authors to fill in**; prose remembers the
      answer for the document, and Send to Google Docs uses it. Ticked, the Word file has a small
      table after the authors (Author, ORCID, E-mail, blank where Document Info has none), headed
      as for co-authors to complete. When their copy comes back (File ▸ Import Word, or Review ▸
      Combine), what they filled in goes into Document Info where yours was blank, and the table
      isn't taken in as text. The note says what came in ("2 ORCIDs added from Kevin Morimoto's
      copy"); a detail that differs from yours is listed and yours is kept. A co-author's prose
      copy brings in what they filled in its Document Info the same way.
  - **LaTeX for Journal:** a zip in the journal's own LaTeX template (the publisher's files and
    reference style), with the figures and the references as BibTeX. Each figure is a file of its
    own (fig1.pdf, fig2.pdf…); one that is a page of a PDF of several pages has that page alone in
    its file. It is made into a PDF once as a check, and the PDF is included. A few publishers keep the rights to their files (Wiley: New
    Phytologist, The Plant Journal; Cell Press: Cell, Molecular Plant), so prose doesn't include
    them. The first time you export LaTeX for one of those journals, prose offers to download
    Wiley's package for you, or asks for Cell Press's package, which you download in your browser
    from the page it opens and then choose. That happens once: prose keeps the files on your
    computer. Wiley no longer offers its Harvard reference style, so without Wiley's earlier
    package the references are set in Wiley's Chicago style (author and year too).
  - **The Supplementary Information** goes beside each export as a file of its own (in the LaTeX
    zip, as a PDF).

### A document you share

You and your co-authors can work on one document in a shared folder (Dropbox, iCloud Drive, OneDrive,
Google Drive, or a server), each in prose on your own computer. You take turns by saving: nobody has to
wait, and nobody's changes are written over.

- **Who has it open:** the status bar says "Dana has this open, since 14:02". You work as usual. Click
  it for everyone who has the document open. "May still have this open" means her prose hasn't said so
  for ten minutes: it may have stopped, or her computer be asleep or offline.
- **A co-author saves while you write:** a line above the status bar says "Dana saved changes at
  14:32". Her changes come in when you save. **Bring In Now** brings them in straight away, with
  nothing saved yet; × closes the line. (A save of hers with nothing changed isn't mentioned.)
- **You save after she did:** prose combines the two and saves. Her changes are in your document as
  tracked changes under her name, yours are as you wrote them, and the line says "Combined with Dana's
  changes from 14:32: 6 changes to review". **Review** goes to the first; accept or reject them as any
  others. Where you both changed the same words, both are there side by side with a note.
  Something another co-author added that you haven't accepted yet, and she took out, stays there,
  crossed out under her name (see Track Changes above).
  - Figures, tables, formatting and the Supplementary Information come in as tracked changes too.
    What's written about the paper and only she changed comes in too, without tracking: Document Info
    (authors, affiliations, keywords, short title, statements), and the document's abbreviations,
    terms, suggested reviewers and spelling exchanges.
  - Settings stay as you have them: the journal, styles, font, Layout versions, limits and the other
    choices about how the document is set. So does a list you both changed (the abbreviations, say).
  - **Details…** in the line lists what came in without tracking, anything that couldn't come in (a
    comment on words you've since deleted, say), and each setting that differs, with what it is in
    her version. **Use Theirs** beside a setting takes hers; **Back to Mine** puts yours back. Each is a step ⌘Z
    takes back.
  - **Undo** in the line takes the whole combine back in one step. Your next save then asks: if the
    combine wasn't saved yet, what to do with her changes; if it was, whether to leave them out of the
    file too or bring them in again.
  - If the file doesn't say who saved it (a co-author with no name in Settings, or another program), the
    changes are tracked as "Changed outside prose". **Name Them…** in the line gives them a name, if you
    know it or would like to. prose keeps it on this computer and uses it for the next such changes in
    this document; Details… ▸ Change Name… changes it or takes it off.
  - Your version and hers, as they were before, are both in File ▸ History….
- **When prose asks instead:** if it doesn't have the version you both started from, if part of her
  changes can't be combined, or if the file changed again three times while it was saving. Combine,
  Compare, Save a Copy and Replace It are all there, and nothing has been changed yet.
- **A file that isn't all there yet:** if only part of a new version has arrived from the shared folder,
  or it hasn't been downloaded, your save waits a few seconds for the rest. After that prose asks:
  Try Again or Save a Copy. It never saves over a half-arrived file.
- **Conflicted copies:** when two saves meet while a computer is offline, the folder's service may set
  one aside as a second file ("Leaf paper (Dana's conflicted copy).pwf"). prose finds it and offers
  **Combine It In**. The file stays where it is until you delete it.
- **Settings ▸ Shared documents** has the switches, all on to begin with:
  - **Combine by itself when a co-author also saved.** Off: prose asks at each such save.
  - **Show co-authors when I have a document open.** While a document is open, prose keeps a small
    hidden file beside it (its name starts with a dot and ends in `.prose-open`) with your name, since when, and prose's
    version, nothing else. It goes when you close the document, and one left by a crash goes the next
    time prose starts. Files you save also say who saved them and when. Off: prose writes neither. With
    no name in Settings, co-authors see "Someone else".
  - **The same for this document alone.** Kept on this computer.

prose must be running on both computers for the names to show, and the shared folder has to bring the
small files across; if it doesn't, combining works all the same.

## AI agents

The **AI Agents** tab lets you ask an AI agent to work on your manuscript's files: tidy the
reference list's .bib, rename a folder of figure files, re-make a plot with the R script that
draws it, explain what a script does. It doesn't bring an AI of its own. It talks to an agent
program you already have on your computer, signed in with your own account: **Claude Code**,
**Codex**, **Gemini CLI**, or a command of your own. prose runs it in the background, in the
folder your document is saved in.

**It's optional.** The tab is there from the start, but nothing is sent anywhere and no agent runs
until you send a message. To turn it off, untick **AI agents** in **Settings ▸ AI agents** (⌘,):
the AI Agents tab, the chat, its menu items and its commands all go, any agent that's working
stops, and prose doesn't look for agent programs any more. Tick it again to bring it all back.

The tab:

- **Agent:** **Chat Pane** (⌥⌘I, or View ▸ AI Agents ▸ Chat Pane) shows the chat beside the page,
  as the Thesaurus is; an agent at work carries on while it's hidden. Beside it, choose which agent
  program to use, from those prose found on this computer. With none found, the chat says so, with
  a link to each one's install page.
- **Model:** the model the agent uses, and under it the effort where the program has such a
  setting. **Default** leaves it to the program's own setting.
- **What It May Do:** a slider with four steps, from the most careful to the least. Rest the
  pointer on a step for what it means.
  - **Look only:** it reads files and answers. It changes nothing and runs no commands.
  - **Ask me first** (where it starts): it asks you before it changes a file or runs a command.
    Each question shows in the chat with **Allow** and **Deny**.
  - **Edit files, ask before commands:** it changes files in the document's folder by itself, and
    asks before it runs a command.
  - **Work on its own:** it changes files and runs commands without asking you. prose asks you
    once before allowing this, since the agent then works with your account's access. Use it only
    for work you'd let it do unwatched.

  Some programs can't ask questions inside prose: with Codex and Gemini CLI, **Ask me first** only
  looks, and **Edit files, ask before commands** is greyed out (the slider skips it and says why).
  The step applies from your next message.
- **Conversation:** **New Conversation** starts again, clearing the conversation so far; **Stop**
  stops what the agent is doing now (Escape in the chat does too). Each is greyed while it would do
  nothing.
- **Settings** opens Settings ▸ AI agents.

**Chatting:** type in the box at the foot of the chat and press **Return** to send (Shift-Return
for a new line). The agent is told which document is open, its folder, and the text you have
selected (up to 4,000 characters), and works in that folder. Save a new document before chatting
about it: it has no folder yet, so the chat says so and **Send** waits until it's saved. The
agent's answers, the files it reads and changes, and the commands it runs show in the chat as it
works. The next message carries on the same conversation.

**When the agent changes your document's file:** prose never reads it back by itself. The window
keeps showing your version, and a note in the chat says the agent changed the file, with
**Compare…** (what the agent changed) and **Reopen from Disk** (its version in this window). With
unsaved changes here, Reopen from Disk asks first: **Save My Version as a Copy…** keeps your
changes in a file of their own, **Discard My Changes** drops them. If you save instead, the agent's
changes come into yours as tracked changes, as a co-author's do ([A document you
share](#a-document-you-share)); with that switched off, prose asks first, and with Replace It the
agent's version is kept in [History](#files).

**Settings ▸ AI agents**, while it's on, lists each agent program prose found and where (with a
box for its place, if prose can't find it) and **Look Again**; a **custom command** (its name and
command line, with what prose expects of the program); and the **Activity** list: what was sent
to an agent, what you allowed or refused, and what it changed, never what was said.

Closing a window stops the agents it started; quitting prose stops them all.

## Updates

prose looks for a new version a few seconds after it opens and every 6 hours after that, and
checks that each new version is signed with prose's release key before using it. Settings ▸
Updates says where things stand and when it last looked.

- **When a new version is out** (Settings ▸ Updates):
  - **Install it when prose quits** (the usual choice): it downloads in the background, the status
    bar says **prose 0.2.1 is ready**, and it installs as prose quits, by ⌘Q or by closing the last
    window. Click the note for what's new and **Restart Now**.
  - **Ask me first**: the status bar says **prose 0.2.1 is out**; click it for what's new, then
    **Update Now** or **Skip This Version** (a newer version still comes).
  - **Don't look for updates**: prose looks only when you ask.
- **Check for Updates…** (the prose menu on a Mac; Help on Windows and Linux) looks straight away.
- **Restart Now** asks about the document in front first: **Save and Restart**, or **Restart
  Without Saving**, which keeps a recovery copy. Every other window's unsaved changes are kept as
  recovery copies too, and prose offers them all back when it opens again (File ▸ Recover Unsaved
  Changes… lists them).
- **Test versions**: Settings ▸ Updates ▸ **Get test versions too** takes versions that are
  newer but less tried, before everyone else has them.
- **Go Back** (Settings ▸ Updates) installs the version before this one and skips this one from
  then on; the next version after it installs as usual. It never goes back further than 0.2.0, the
  first version that updates itself.
- **If an update doesn't install**, the status bar says so; click it for why, **Try Again Now**
  and **Show the Log** (the installer's own log). prose tries once more by itself at the next
  quit. If it keeps failing, Help ▸ Report a Problem… with the log helps find out why.
- Updates install into the same place as the first installation (its conda environment, and on a
  Mac the app in Applications). One that needs new versions of the tools prose uses takes a few
  minutes; the others about a minute. Opened while an update is installing, prose waits for it
  first.
- In a terminal, `prose update` says what there is; `prose update --install` installs it,
  `--go-back` goes back a version, `--test` takes test versions.
- prose run from its source folder doesn't update itself (use git pull), nor does 0.1.0, which
  came before prose updated itself: install the newest version once, and it updates itself from
  then on.

## Keyboard shortcuts

| Keys | Does |
|---|---|
| ⇧⌘P | Command search: find any command by a few letters, Return runs it |
| ⌘B ⌘I ⌘U | Bold, italic, underline |
| ⇧⌘X | Strikethrough |
| ⇧⌘+ / ⌘= | Superscript / subscript |
| ⇧⌘K / ⇧⌘A | Small caps / all caps |
| ⇧⌘> / ⇧⌘< | Bigger / smaller text (in steps: 8, 9, 10, 10.5, 11, 12, 14 … 72 pt) |
| ⌃Space | Remove character formatting (highlights stay) |
| ⌘-click | Select the sentence (after a copy, cut or paste, until you type, a click with ⌘ down only places the cursor, ready for ⌘V; ⌘-click the same spot again for the sentence) |
| ⌥⌘P | Print Preview |
| ⌘+ / ⌘− / ⌘0 | Zoom in / zoom out (10% steps) / 100% |
| ⌘ + scroll, pinch | Zoom about the pointer |
| ⌘; / ⇧⌘; | Next / previous grammar issue |
| ⌥⌘1, ⌥⌘2, ⌥⌘3 / ⇧⌘N | Heading 1–3 / Normal |
| ⇧⌘L | Bullets |
| ⇧⌘E | Track Changes on/off |
| ⌥⌘A | New comment |
| ⌥⌘F | Footnote |
| ⌃= | Equation in the line, in a small box at the cursor |
| ⌘K | Link |
| ⌘F, ⌘G, ⇧⌘G | Find, find next, find previous |
| ⌃H | Find & Replace |
| ⇧F3 | Change case |
| ⇧⌘C / ⇧⌘V | Copy / paste formatting |
| ⌘L ⌘E ⌘R ⌘J | Align left, centre, align right, justify |
| ⌘/ | Leave Out the paragraph, the selection or the figure; again, Put Back In |
| ⌘L in a figure legend | The next panel label (**a**, **b**…; in the journal's way) |
| ⌥⌘L in a figure legend | The next sub-panel label (**a**(i), **a**(ii)…) |
| ⇧F7 | Thesaurus |
| ⌘↩ | Page break |
| ⇧↩ | Line break |
| Tab / ⇧Tab | Indent or outdent a list item; next or previous table cell |
| ⌘S, ⇧⌘S, ⌘O, ⌘N, ⌘P | Save, Save As, Open, New, Export as PDF |
| ⌥⌘S / ⇧⌘H | Save Checkpoint (with a note) / History |
| ⌥⌘I | The AI agents' chat pane (while AI agents are on) |

## Known limitations

- **Co-authors in prose itself.** You can take turns in one shared document ([A document you
  share](#a-document-you-share)); seeing each other type isn't there yet. Co-authors in Word or Google
  Docs send their copies back, and Review ▸ Combine brings them in.
- **Windows and Linux.** prose is written to run on them (menus in the window, its folders where
  each system keeps them, Ctrl for ⌘, Windows' Java for LanguageTool, free fonts with the same
  measurements as Times New Roman and Arial, installers), and its automatic tests, prose's own
  self-test in its window included, pass on both. But it's used day to day on a Mac, so please
  [report](../README.md#feedback) anything that looks wrong there. A few things are the Mac's own:
  the Oxford thesaurus (Open English WordNet on the others), the Mac's spelling (Harper's on the
  others), handwriting in annotated PDFs (macOS's Vision), and HEIC photos.
- **Pages:** in Print Layout, the lines within a page can wrap a little differently from the typeset
  page; the page breaks themselves match.
- **Templates and content:**
  - The UC Davis dissertation follows the `ucdavisthesis` class's rules (2016), still to check
    against Graduate Studies' current pages. Its Word version numbers pages 1, 2, 3 from the title
    page.
  - Genome Research's LaTeX template is provisional: its website couldn't be read, so it is a plain
    manuscript with the journal's reference style, to check against the author guidelines
    (`prose/templates/genome_research/SOURCE.md` lists what to check).
  - Word's equations pasted from Word are left out (prose says how many): retype them with Insert ▸
    Equation.
  - **Columns end unevenly on the typeset pages and in the PDF.** Typst, which sets them, fills the
    left column before the right and has no way to even them out. So the Index's two columns, and
    the last page of a two-column template's main text (bioRxiv's), can have a shorter right
    column, or an empty one. The Word file evens them (Word does), and the LaTeX package as LaTeX
    does (it doesn't even out the main text either).
