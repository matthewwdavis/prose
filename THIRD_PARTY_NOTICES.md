# Third-party notices

prose's code is under the MIT License ([LICENSE](LICENSE)) and its documentation under CC BY 4.0
([LICENSE-docs](LICENSE-docs)). These parts come from others, and are used under their notices
below.

- [The app icon](#the-app-icon) (in `prose/ui/icons`, `packaging/macos` and `docs/images/icon.png`)
- [The editor's libraries](#the-editors-libraries) (in `prose/ui/js/editor.js`)
- [Harper](#harper) (grammar as you write, in `prose/ui/harper`)
- [The math fonts](#the-math-fonts) (in `prose/ui/mathlive/fonts`)
- [Citation styles](#citation-styles) (in `prose/templates/csl`)
- [The journals' templates](#the-journals-templates) (in `prose/templates`)
- [Interface themes after code-editor themes](#interface-themes-after-code-editor-themes) (in `prose/themes.py`)
- [Downloaded when asked](#downloaded-when-asked) (not part of prose)
- [Software prose uses](#software-prose-uses) (installed separately)

## The app icon

App icon by Kehan Zhao, used with permission. All rights reserved by the artist.

The art (a stack of pages with a pencil, `prose/ui/icons/prose-art.png`) was made for prose, and so
are the pictures made from it: `prose/ui/icons/prose-light.png` and `prose-dark.png`,
`packaging/macos/prose.icon` and `Assets.car`, and `docs/images/icon.png`. They aren't covered by
prose's MIT or CC BY 4.0 licenses: to use the icon for anything other than prose, ask the artist.

## The editor's libraries

The editor (`prose/ui/js/editor.js`, built by `editor/build.mjs`) holds these libraries, each under
the MIT License, whose text follows:

- ProseMirror (prosemirror-model, -state, -view, -transform, -commands, -history, -keymap,
  -inputrules, -schema-list, -tables, -dropcursor, -gapcursor, -collab) and its parts orderedmap,
  rope-sequence and w3c-keyname: Copyright (C) 2015-2017 by Marijn Haverbeke and others.
- prosemirror-suggest-changes (@handlewithcare): Copyright (c) 2025 Handle with Care Collective.
- MathLive: Copyright (c) 2017 - present Arno Gourdol.

```
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## Harper

[Harper](https://writewithharper.com) (harper.js and its WebAssembly, `prose/ui/harper` and in the
editor) checks grammar and style as you write. It is under the Apache License, Version 2.0, whose
full text is beside it in `prose/ui/harper/LICENSE` (https://www.apache.org/licenses/LICENSE-2.0).

## The math fonts

The KaTeX fonts in `prose/ui/mathlive/fonts`, which MathLive draws equations with, are under the
MIT License (text above): Copyright (c) 2018 Khan Academy (https://github.com/KaTeX/katex-fonts).

## Citation styles

The citation styles in `prose/templates/csl` are from the Citation Style Language project's
repository (https://github.com/citation-style-language/styles), each with its authors named in
the file. They are licensed under a Creative Commons Attribution-ShareAlike 3.0 License
(https://creativecommons.org/licenses/by-sa/3.0/); a changed style stays under that license. Six of
them (GENETICS, G3, MBE, The Plant Cell, The Plant Journal, Horticulture Research) carry prose's own
corrections to how many authors their reference lists show (`prose/templates/csl/overrides.json`),
and stay under that license.

## The journals' templates

Each folder in `prose/templates` holds a journal's LaTeX template (its class and bibliography
style) as the journal or its publisher publishes it for authors, with a `SOURCE.md` saying where it
came from and under what terms. Most are under the LaTeX Project Public License
(https://www.latex-project.org/lppl/), among them Oxford University Press's
`oup-authoring-template.cls`, Springer Nature's `sn-jnl.cls`, PNAS's `pnas-new.cls`, PLOS's style
and UC Davis's `ucdavisthesis` class. A few publishers' files are **not** in prose, because their publisher keeps the rights to them:
Wiley's `USG.cls` and `WileyNJD-Harvard.bst` (New Phytologist, The Plant Journal: "This file is
copyright by Wiley. All rights reserved") and Cell Press's `numbered.bst` (Cell, Molecular Plant:
no licence statement). The first time a LaTeX export needs them, prose gets them from the
publisher for the person using it (Wiley), or asks for the package they downloaded themselves
(Cell Press, whose site doesn't let programs download), and keeps them in its settings folder on
that computer (`prose/templatefiles.py`; see "Downloaded when asked"). Molecular Plant's reference
style is Cell Press's with prose's own changes: prose holds only those changes
(`molecular_plant.edits.json`) and makes the style on the computer from the file fetched there.
The in-house bioRxiv template's logo belongs to bioRxiv (Cold Spring Harbor Laboratory).

## Interface themes after code-editor themes

Twelve of the interface themes (`prose/themes.py`, from the suite's shared list in
`prose/_labapp/themes.py`, "RStudio favourites") take their colours, and their names, from
code-editor themes of the same names, as RStudio ships them. Only colour values were taken,
applied to prose's own interface; no theme files are included. Thanks to their authors:

- **Textmate** and **Dawn:** themes of the TextMate editor
- **Tomorrow** and **Tomorrow Night:** Chris Kempson
- **Solarized Light** and **Solarized Dark:** Ethan Schoonover
- **Xcode:** Apple's Xcode editor
- **Monokai:** Wimer Hazenberg
- **Dracula:** Zeno Rocha and the Dracula Theme contributors
- **Cobalt:** Jacob Rus
- **Material:** Mattia Astorino
- **Twilight:** Michael Sheets

## Downloaded when asked

None of these is part of prose: each is downloaded into prose's settings folder only when the
person asks for it, from its own publisher, under its own license.

| What | License |
|---|---|
| LanguageTool (Check Thoroughly) | LGPL-2.1 or later |
| Eclipse Temurin, the Java LanguageTool runs on | GPL-2.0 with the Classpath Exception |
| LanguageTool's n-gram data | its own terms (languagetool.org) |
| Open English WordNet 2025 (the thesaurus on Windows and Linux) | CC BY 4.0 |
| The scientific dictionary (Grammar & Spelling ▸ Dictionary…), built on this computer from: | |
| · MeSH 2025, the U.S. National Library of Medicine's Medical Subject Headings | NLM's terms for MeSH: free to use; NLM acknowledged as the source (the Dictionary dialog names it and the version); no endorsement implied |
| · Gene Ontology, release 2026-08-05 (Gene Ontology Consortium) | CC BY 4.0 |
| · ChEBI, release 256 (EMBL-EBI) | CC BY 4.0 |
| · NCBI Taxonomy, 1 November 2026 archive (National Center for Biotechnology Information) | U.S. government work: NCBI places no restrictions on its use or distribution |
| · SCOWL 2026.02.25, Copyright 2000-2026 by Kevin Atkinson (its 12dicts and ENABLE2K sources are public domain; the Australian list's notice, Copyright 2016 by Benjamin Titze, goes with it) | its own permissive licence: use, copy, modify, distribute and sell, with the copyright notice kept |
| The Retraction Watch list (Check References), made open by Crossref | its own terms (Crossref) |

SCOWL's notice, kept with the word list the scientific dictionary takes from it:

> Copyright 2000-2026 by Kevin Atkinson
>
> Permission to use, copy, modify, distribute, and sell any part of SCOWLv2, or word lists created
> from it, is hereby granted without fee, provided that the above copyright notice appears in all
> copies and that both the above copyright notice and this notice appear in supporting
> documentation. Kevin Atkinson makes no representations about the suitability of this database for
> any purpose. It is provided "as is" without express or implied warranty.

## Software prose uses

None of these is part of prose or included in its repository: the installers install them from
conda-forge and PyPI (`environment.yml`), each under its own license. prose runs pandoc and Tectonic
as separate programs.

| Software | License |
|---|---|
| Python | PSF License |
| pandoc | GPL-2.0 or later |
| Tectonic (and the TeX packages it downloads) | MIT (the packages: their own free licenses) |
| Typst (typst-py) | Apache-2.0 |
| pywebview | BSD-3-Clause |
| pypdfium2 and PDFium | Apache-2.0 or BSD-3-Clause |
| pikepdf | MPL-2.0 |
| Pillow | MIT-CMU |
| PyObjC (on a Mac, with pywebview) | MIT |
| Dulwich | Apache-2.0 or GPL-2.0-or-later |
| Qt for Python (PySide6, on Linux) | LGPL-3.0 |
| Node.js and esbuild (only to build the editor) | MIT |
| pytest (tests only) | MIT |
