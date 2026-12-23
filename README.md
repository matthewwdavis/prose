<p align="center">
  <img src="docs/images/icon.png" width="88" alt="">
</p>

<h1 align="center">prose</h1>

<p align="center">
  <b>A word processor for papers and theses that typesets as you write.</b><br>
  Write with styles, comments and Track Changes, see your journal's typeset pages beside the text,
  switch journals without reformatting, and export the journal's own LaTeX template, a Word file or a PDF when you submit.
</p>

<p align="center">
  <a href="https://github.com/matthewwdavis/prose/releases/latest"><img src="https://img.shields.io/github/v/release/matthewwdavis/prose?label=version&color=2b5fc7" alt="Latest version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2b5fc7" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-555" alt="macOS, Windows and Linux">
  <a href="https://doi.org/10.5281/zenodo.24720189"><img src="https://zenodo.org/badge/DOI/10.5281/zenodo.24720189.svg" alt="DOI 10.5281/zenodo.24720189"></a>
</p>

<p align="center">
  <a href="https://github.com/matthewwdavis/prose/releases/latest/download/prose.zip">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/images/download-dark.svg">
      <img src="docs/images/download-light.svg" width="250" alt="Download prose">
    </picture>
  </a>
  &nbsp;
  <a href="#how-to-cite">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/images/cite-dark.svg">
      <img src="docs/images/cite-light.svg" width="250" alt="How to cite prose">
    </picture>
  </a>
</p>

<p align="center">
  Free and open source · <a href="#install">How to install</a> ·
  <a href="docs/guide.md">User guide</a> · <a href="https://github.com/matthewwdavis/mosaic">mosaic, for figures</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme-window-dark.png">
  <img src="docs/images/readme-window-light.png" alt="prose with a short paper open: the ribbon at the top, the text being written on the left and the journal's typeset pages beside it">
</picture>

> [!NOTE]
> prose is an early version, made and used mostly on a Mac. On Windows and Linux it's tested
> automatically on every change. [Feedback](#feedback) is very welcome.

## What it does

### Write with the journal's pages beside you

- **Your journal's pages as you write.** Choose a journal and its typeset pages sit beside your
  text, in its fonts, columns, headings, legends and reference style, and stay in step as you type.
- **Change journals without reformatting.** Moving to another journal re-sets the headings, figure
  legends and figure references, reference style, statements and word limits in one go. Nothing
  you wrote is lost, so a resubmission elsewhere isn't a rewrite. Supplementary and Extended Data
  figures and tables are named and numbered the way each journal does it, in the pages and every
  export.
- **Everything a writer expects.** A ribbon that follows what you select, Track Changes and
  comments, Find and Replace, styles, tables, equations, a thesaurus, and grammar and spelling
  checks. Paste from Word and Google Docs, and copy back into Word.
- **Every command a few letters away.** ⇧⌘P (Ctrl+Shift+P on Windows and Linux, or Help ▸ Search
  Commands…) opens command search: type a few letters, such as "track" or just "tc" for Track
  Changes, and Return runs the command. Each one shows its keyboard shortcut and the menu it's in,
  and the ones you used last are at the top.
- **LaTeX in and out.** **File ▸ Open** a .tex file or the zip Overleaf downloads (or drag the
  project's folder onto the window): it opens as a new document with its headings, citations,
  figures, tables, equations and the .bib's references, and prose lists what it couldn't take in.
  Your LaTeX files are never changed. **Edit ▸ Copy as LaTeX** copies a selection for your .tex,
  and LaTeX you paste becomes prose's own text.
- **Habits from LaTeX.** Name a piece of text once, "*Escherichia coli* K-12" as `\ecoli`, and
  type `\ecoli` for it: change it once and every use follows, italics and all (Insert ▸ Defined
  Term…). Type `--` for an en dash, `---` for an em dash and `~` for a non-breaking space
  ("Fig.~2"). Backspace straight after puts back what you typed.
- **Leave Out without deleting.** ⌘/ (Format ▸ Leave Out) leaves out the paragraph you're in, or
  exactly what you've selected, a whole figure or table included. It stays in your document, light
  grey with a % in the margin, but it isn't printed, exported, counted or numbered. ⌘/ again puts
  it back.
- **One document, several versions.** Keep a Paper and a Thesis (any names) in one document, each
  with its own journal or template. **Format ▸ Version** puts a sentence, a paragraph or a figure in
  one version only, and **View ▸ Version** shows one version, with the pages beside in that
  version's journal.

### Cite from your library

- **Your references as you type.** **References ▸ Insert Citation** searches archive, the
  reference manager made to go with prose (first, and even with archive closed), Zotero, Paperpile
  or a BibTeX file, by any word of the title or any author. Click papers to gather them, from as
  many searches as you like, then Insert cites them together.
- **Preprints that have since been published.** With archive, when a preprint you cite has come
  out in a journal, prose says so as the document opens, and **Replace** cites the published paper
  everywhere in one step (Undo takes it back). **Check References** also finds retracted papers,
  missing DOIs and the same paper cited twice, from Crossref and PubMed.
- **References checked before a reader sees them.** Check References compares each reference's
  details with its registry's record (Crossref, DataCite, bioRxiv) and shows each difference beside
  the proposed fix; only the details you tick are taken, as one Undo. The References pane counts
  the verified ones ("127 of 127 verified"), and an export or a send lists any that aren't, with
  Export Anyway for that once.
- **Citations that read the way your sentence needs.** Right-click a citation to put the author in
  the sentence ("Smith et al. (2020) showed"), keep it in brackets, or show the year or the author
  alone; Edit Citation adds words before and after it, such as "see" or "Fig. 3". Each citation
  keeps its form in every journal, on the pages and in the PDF, Word and LaTeX.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme-cite-dark.png">
  <img src="docs/images/readme-cite-light.png" alt="prose's Insert Citation window over a manuscript: a search for shade, two papers gathered at the top to be cited together, the papers found listed under In this document and Your libraries, one marked archive · My Library">
</picture>

### Figures as they are

- **Figures placed exactly as they are.** PDFs from R or [mosaic](https://github.com/matthewwdavis/mosaic)
  go in as they are, cropped to their drawing, with legends lettered the journal's way. Place a mosaic
  document (.mff) itself and its figures follow it: when mosaic saves a changed R plot, the manuscript
  shows it too. A big figure, or several dropped at once, goes in while you keep typing, with its
  progress in the status bar and a Cancel button. Replace Figure File puts every figure onto a new
  PDF or mosaic document at once, and one ⌘Z puts them back.

### Work with co-authors

- **Co-authors in Word or Google Docs.** Export a Word file or send the manuscript to Google Docs,
  with its citations kept as citations. When their copy comes back, **Review ▸ Combine** brings in
  only what they changed, as tracked changes and comments under their names, even after you've
  kept writing: a paragraph you've moved, joined or split since still gets their edits, and where
  two of you changed the same words, both are kept side by side for you to choose.
- **History.** A checkpoint of your document each time you save, kept on this computer and not in
  the file you send. Go back to any of them, name the ones that matter, start a draft from any
  point, and compare two side by side with what changed marked. It's on unless you turn it off in
  Settings.
- **Authors and CRediT roles from one list.** Every journal shows the author block under the title,
  made from Document Info as that journal prints it, with authors who contributed equally marked
  its way. Tick each author's roles in a **CRediT** grid, and the Author contributions print in the
  journal's wording and follow the author list as it changes.
- **To-dos and emails.** Tick **To-do** on a comment for something still to do; **Review ▸ To-do
  List** shows the open ones in order. **File ▸ Copy Co-author Emails** copies every author's
  address, or starts an email to them with the manuscript's title as the subject.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/readme-history-dark.png">
  <img src="docs/images/readme-history-light.png" alt="prose's History window over a manuscript: checkpoints listed by day, newest first, each with its word count, two named (Sent to co-authors, chosen, and Sam's changes combined), with Restore, Open as Copy, Compare and New Draft">
</picture>

### Ready to submit

- **Check, then export.** **Check for Submission** lists what the journal would send back (word
  limits, missing statements, figures never cited); then export the journal's own LaTeX template,
  a Word file laid out like its pages, a PDF, or a whole submission package: the files the journal
  asks for, named as it asks, or your own choices beside its rules. A UC Davis dissertation
  template is built in too, and **Insert ▸ Index** makes an index with page numbers.

### Make it yours

- **22 themes, and glass.** **View ▸ Theme** has prose's own Light, Dark and High contrast and
  nineteen more, or follows your computer between a day and a night theme. Themes colour the
  window around the page, which stays white, as it prints. With **Glass**, the ribbon and panes are
  see-through, like frosted glass.
- **AI agents, if you want them.** The **AI Agents** tab asks an agent program you already have
  (Claude Code, Codex or Gemini CLI) to work in the document's folder, with a slider for what it may
  do on its own and a Stop button. It's optional: nothing is sent until you send a message, and one
  switch in **Settings ▸ AI agents** turns it off.

## Install

You'll need about 2 GB of free disk space (2.5 GB on Linux) and an internet connection. The installer sets up
everything prose needs, including conda (Miniforge) if you don't have it, and changes nothing else
on your computer. The first install takes 5–15 minutes.

### With one line (easiest)

Paste the line for your computer and press Return. It downloads the newest version and runs the
installer, without the security warnings a downloaded file gets. Run it again any time to
reinstall or update.

**Mac or Linux:** in **Terminal** (on a Mac, Applications ▸ Utilities ▸ Terminal):

```bash
curl -fsSL https://raw.githubusercontent.com/matthewwdavis/prose/main/install.sh | bash
```

**Windows:** in **PowerShell** (type *PowerShell* in the Start menu):

```powershell
irm https://raw.githubusercontent.com/matthewwdavis/prose/main/install.ps1 | iex
```

### Or download and double-click

**[Download prose](https://github.com/matthewwdavis/prose/releases/latest/download/prose.zip)**
(always the newest version; one ZIP for every computer; all versions are on the
[releases page](https://github.com/matthewwdavis/prose/releases)), then:

<details>
<summary><b>Mac</b></summary>

1. Open the downloaded ZIP. You get a folder named after the version, such as `prose-0.1.0`.
2. In that folder, double-click **`install-mac.command`**.
   - If macOS says it can't open it (*"Apple could not verify…"*), click **Done**, open
     **System Settings ▸ Privacy & Security**, scroll down and click **Open Anyway** next to
     `install-mac.command`. (On macOS 14 and older: Control-click the file, choose **Open**, then
     **Open** again.)
   - Or open **Terminal**, type `bash ` (with a space after it), drag `install-mac.command` into
     the window and press Return.
3. A Terminal window shows the progress. When it finishes, prose opens. From then on it's in your
   **Applications** folder like any other app, and `.pwf` documents open in it.

</details>

<details>
<summary><b>Windows</b></summary>

1. Right-click the downloaded ZIP, choose **Extract All**, and open the extracted folder (named
   after the version, such as `prose-0.1.0`). Run the installer from there, not from inside the
   ZIP.
2. Double-click **`install-windows.bat`**. If Windows says it *protected your PC*, click
   **More info**, then **Run anyway**.
3. A window shows the progress. When it finishes, prose starts. From then on, start it from the
   **Start menu** or the **desktop** shortcut.

</details>

<details>
<summary><b>Linux</b></summary>

1. Extract the downloaded ZIP and open a terminal in the extracted folder (named after the
   version, such as `prose-0.1.0`).
2. Run **`bash install-linux.sh`**. Nothing is installed system-wide and no password is asked for.
3. When it finishes, prose starts. From then on it's in your applications menu, and `prose`
   starts it from a terminal.

</details>

**Updates:** from version 0.2.0, prose updates itself. It looks for a new version shortly after it
opens and every 6 hours, downloads it in the background, checks that it's signed with prose's
release key, and installs it when you quit (or click **Restart Now**). **Settings ▸ Updates**
chooses: install when prose quits, ask first, or don't look. Your settings and documents are kept,
and unsaved changes come back as recovery copies. If you have **0.1.0**, run the one line once
more (or download the newest release and run its installer): 0.1.0 can't update itself, and every
version after it does.

## Get started

The first time prose opens it asks your name (for your comments and tracked changes) and shows a
sample document, a short made-up paper to look around in (**Help ▸ Sample Document** brings it
back).

1. **Choose a journal.** **Layout ▸ Journal**: the pages beside your text take its style. Not
   listed? Add one from its author guidelines in a few minutes.
2. **Write.** Styles, tables, equations, Track Changes and comments, all on the ribbon.
3. **Cite.** **References ▸ Insert Citation** searches your archive, Zotero or Paperpile library,
   or a BibTeX file.
4. **Add figures.** Drag in the PDFs your R code or mosaic saved, or the mosaic document itself; legends follow the journal.
5. **Check and export.** **Review ▸ Submission ▸ Check**, then **File ▸ Export** the journal's
   LaTeX template, Word or PDF. Save your work with ⌘S as a `.pwf` file.

Everything else is in the **[user guide](docs/guide.md)**, including
[every keyboard shortcut](docs/guide.md#keyboard-shortcuts).

## Feedback

- **[Report a problem](https://github.com/matthewwdavis/prose/issues/new?template=problem.yml)**:
  something didn't work, typeset wrongly, or was confusing.
- **[Suggest an idea](https://github.com/matthewwdavis/prose/issues/new?template=idea.yml)**:
  something prose should do, or do differently; a journal it should know.

**Help ▸ Report a Problem** in prose saves a small report to attach: prose's version, your
operating system, your settings and its recent log, with none of your documents. Screenshots help
a lot.

## Papers using prose

None listed yet. Published a paper, preprint or thesis written in prose?
**[Add it here](https://github.com/matthewwdavis/prose/issues/new?template=paper.yml)** and it
will be listed in this section.

## How to cite

If prose helped you write your paper or thesis, please cite the version you used:

> Davis, M. (2026). *prose* (Version 0.2.0) [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.24720189

<details>
<summary>BibTeX</summary>

```bibtex
@software{Davis_prose_2026,
  author = {Davis, Matthew},
  title = {prose},
  version = {0.2.0},
  year = {2026},
  month = {12},
  publisher = {Zenodo},
  doi = {10.5281/zenodo.24720189},
  url = {https://github.com/matthewwdavis/prose}
}
```

</details>

In prose, **Help ▸ Cite prose** copies the reference for the version you have, with BibTeX and RIS
for a reference manager; GitHub's **Cite this repository** button (top right of this page) gives
the same. The DOI, [10.5281/zenodo.24720189](https://doi.org/10.5281/zenodo.24720189), covers every version and always leads to
the newest; version 0.2.0 on its own is [10.5281/zenodo.24725177](https://doi.org/10.5281/zenodo.24725177)
(0.1.0: [10.5281/zenodo.24720190](https://doi.org/10.5281/zenodo.24720190)).

## Credits

prose's icon, the stack of pages with a pencil, is by **Kehan Zhao**, made for prose and used
with permission.

## License

The code is under the [MIT License](LICENSE); the documentation and pictures are under
[CC BY 4.0](LICENSE-docs), except the app icon, which stays Kehan Zhao's (see Credits). The
libraries, fonts, citation styles and journal templates prose carries from others are listed with
their own licenses in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## For developers

Running from source, building the editor and the tests: [docs/development.md](docs/development.md).
How it fits together: [docs/design.md](docs/design.md). Journal files:
[docs/journal-format.md](docs/journal-format.md).
