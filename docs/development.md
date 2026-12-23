# Developing prose

How prose is built, run from source and tested. How the parts fit together is in
[design.md](design.md); the journal file format in [journal-format.md](journal-format.md).

## Running from source

Run everything from this folder, with the `prose` conda environment: `conda env create -f
environment.yml` makes it on macOS, Windows or Linux (the file says what Linux needs besides).
`bin/prose` and `bin\prose.cmd` find it wherever conda keeps it, or set `PROSE_PYTHON` to its Python.

- **Build the editor** (Node, only for building): `cd editor && node build.mjs` (with the
  environment's `bin` on the PATH) writes `prose/ui/js/editor.js`, which is committed, so running
  prose needs no Node, and `prose/ui/js/editor-selftest.js`, the same with the self-test beside it,
  which isn't.
- **Tests:**
  - `node --test editor/tests`: document conversions and editing commands.
  - `python -m pytest tests`: typesetting, exports, files and citations.
  - `PROSE_SMOKE=1 PROSE_HOME=<scratch> PROSE_CACHE=<scratch> bin/prose`: the self-test, in a hidden
    window (70 checks, then 8 for the title bar: its name, and a double-click beside it zooming the
    window; and 9 for windows). Add `PROSE_SNAPSHOT=1` for pictures of the window
    (`PROSE_SNAPSHOT_ONLY=linked-table,supplement-nature` for just those; the panes over the glass:
    `panes-<light|dark>-<off|subtle|standard|clear>` with `-print`, `-zoom`, `-hidden`, `-combo` or
    `-css` (the imitated glass of Windows and Linux),
    editor/src/selftest-panes.js). The whole self-test takes
    longer than its default limit of 120 s: add `PROSE_SMOKE_LIMIT=900`. `PROSE_SMOKE_SHOW=1`
    shows the window (a hidden one's timers are slowed off the Mac), and `PROSE_SMOKE_PROGRESS=1`
    prints each check as it starts. `PROSE_SELFTEST_SLOW=render=1500,figure_place=400` answers those
    calls into Python that many milliseconds later, as a slow machine does: for a check that fails now
    and then on GitHub and never here. `PROSE_SELFTEST_KEYS=page` has the check with two windows
    writing together press its keys on a Mac as it does on Windows and Linux.
  - **Self-tests wait their turn.** Self-tests of prose, mosaic and archive started on one computer don't
    run together (each takes most of it, and all then fail checks that pass on their own): a whole
    run waits until no other is going, runs limited with `PROSE_SELFTEST_ONLY` go two together. A run
    that waits says so in one line (`SELFTEST QUEUE waiting since …`), and `PROSE_SMOKE_LIMIT` starts
    only after the wait (a `timeout` around the whole command doesn't know of it). `SELFTEST_QUEUE=0`
    runs at once; `SELFTEST_QUEUE_WAIT=<minutes>` (120) is the longest wait, after which it runs anyway;
    `SELFTEST_QUEUE_SHARE=<n>` (2) how many limited runs go together. No queue on GitHub (`CI=true`),
    nor for a normal start (`prose/_labapp/selftestqueue.py`).
  - On Windows and Linux, GitHub Actions runs all three
    ([`.github/workflows/tests.yml`](../.github/workflows/tests.yml)): on Linux in Qt on a virtual
    screen, on Windows in WebView2.
- **Where prose keeps things:** settings, History and recovery copies in `~/Library/Application
  Support/prose` (Windows: `%APPDATA%\prose`; Linux: `~/.config/prose`), its cache in
  `~/Library/Caches/prose` (Windows: `%LOCALAPPDATA%\prose\Cache`; Linux: `~/.cache/prose`).
- **How it fits together:** [design.md](design.md). Typst was chosen as the typesetting engine
  after timing it against LaTeX: an edit reaches the pages in about a quarter of a second, a
  150-page thesis in about a third.

## Test branches

Work that has only run on a Mac is tried on Windows and Linux before it reaches `main`: a push to a
branch named `test/<name>` runs `tests.yml` whole, as a push to `main` does (about half an hour). A
newer push to the same test branch stops the run before it. `installers.yml` doesn't run for test
branches (start it by hand where the installers changed). The branch's own copy of `tests.yml`
decides, so a branch from before this was added needs `main` merged into it first.

```sh
git push --force-with-lease origin <branch>:refs/heads/test/<name>
gh run list --workflow tests.yml --branch test/<name>      # then: gh run watch <id>
git push origin :refs/heads/test/<name>                    # when it has passed
```

A test branch is public, like the rest of the repository: run `python -m pytest
tests/test_public_words.py` before pushing one.

The maintainer's `tools/test_branch.py`, in the shared library's own repository, does all of it for a
branch or commit: it checks the public words first, pushes, waits, names each failed job and step,
saves their logs, and deletes the test branch once the tests have passed.

## Updates and releases

An installed prose updates itself ([`prose/updates.py`](../prose/updates.py), with the shared
updater in `prose/_labapp/updates.py`): it lists the repository's GitHub releases (no sign-in: the
repository is public), takes the newest on its channel (`update_channel` "test" includes
pre-releases), downloads its `release.json` and checks its Ed25519 signature against the keys in
[`prose/data/updates.json`](../prose/data/updates.json), downloads the ZIP and checks its size and
SHA-256 against the signed description, unpacks it into the settings folder's `updates/`, and when
prose quits (`run_app`'s `leaving()`: ⌘Q through the Mac's quit hook, the last window closing,
Restart Now) starts that version's own installer in update mode (`PROSE_UPDATE=1`,
`PROSE_PREFIX`, `PROSE_WAIT_PID`, `PROSE_RESULT`, `PROSE_LOCK`). The installer waits for prose to
close, runs conda only if `environment.yml` changed, installs, and writes its result, which the
next prose reads for What's new or the reason it failed. Going back never goes below
`self_updating_since` in `updates.json`, the first version with the updater.

- Only a copy made by an installer updates itself (`etc/prose/installer` in its environment); a
  checkout or an editable install is "source" and says so. `PROSE_NO_UPDATES=1` stops the looking.
- For testing: `PROSE_UPDATE_API` and `PROSE_UPDATE_WEB` point it at
  [`tools/fake_github.py`](../tools/fake_github.py), `PROSE_UPDATE_TEST_KEY` adds a trusted key,
  `PROSE_UPDATE_KIND=installed` treats a checkout as installed. `tests/test_updates.py` covers the
  updater against the stand-in; [`tools/update_e2e.py`](../tools/update_e2e.py) has an installed copy
  update itself through the real installers, go back and take a test version, and runs on macOS,
  Windows and Linux in [`installers.yml`](../.github/workflows/installers.yml) (never run it against
  an environment you use: it installs into it). The editor's side is `editor/src/updates.js`, with
  self-test checks for each state.
- Releases are made with [`tools/release.py`](../tools/release.py) (`publish`, `promote`, `list`):
  it sets the version, tags it, uploads the ZIP and `release.json` signed with the release key, and
  a `--test` release is a GitHub pre-release that only the test channel takes until it's promoted.

## The starter set of journals

prose's download holds the journal files of the starter set: `"core": true` in
`prose/_labapp/builtin_journals/index.json`. The other built-in journals' files stay in this repository,
so a prose run from its folder has them all, and `export-ignore` lines in `.gitattributes` leave them
out of a release's ZIP. Which journals a copy has is read from the files in it, so there's no switch
to set; `LABAPP_CORE_ONLY=1` makes a checkout behave as the download does.

- **Fetching** (`prose/journallibrary.py`, `prose/_labapp/journallibrary.py`): the public library's list, then the
  journal's file over HTTPS with no sign-in, its SHA-256 compared with the list's, its contents checked
  against the format, then kept in the cache prose and mosaic share. An update never touches the
  cache. A journal file is data: its LaTeX template and reference style ship with every copy, and
  what LaTeX runs is read from `prose/templates/<key>/template.json`, not from the fetched file.
- **In documents** (`docfile.py`): a document holds the files of its journals outside the starter set
  under `journals/`. One that came in a document is kept in the settings folder's
  `document-journals`, apart from the shared cache, until the library's own copy replaces it.
- **Updating**: the installers run `packaging/keep_journals.py` before they replace the installed
  copy, which puts the journals it had into the cache.
- After copying labapp again, run `python tools/small_core.py`: it writes the `.gitattributes` lines and
  the `template.json` files. Before a release, the public library has to hold the journals outside the
  starter set as they are here, each change under a higher version.
- `tests/test_small_core.py` makes the download, unpacks it and runs it with no network, against a
  stand-in library.

## The README's pictures

`python tools/readme_shots.py` (the `prose` environment's Python, on a Mac) takes every picture in
both themes into `docs/images/`: `window` (the sample document), `cite` (Insert Citation over a
made-up manuscript, searching a made-up archive library) and `history` (File ▸ History… on that
manuscript, with made-up checkpoints). `python tools/readme_shots.py dark cite` takes one. Each runs
prose in a window of its own with scratch settings, cache and archive folders, and never asks
Zotero, so nothing of yours is in a picture. The screen must be on and unlocked, and at least
1500 x 950 points; a picture that comes back blank is named at the end: take that one again.

## The app running this folder's code

The app in Applications can run this folder's code live, as mosaic's does.
Link the folder into the `prose` environment once (`python -m pip install -e . --no-deps
--no-build-isolation`), then make the app with `python packaging/macos/make_app.py --dest /Applications`
(both with the `prose` environment's Python); changes here then take effect the next time prose opens.
(`tools/make_app.py` still makes the older `dist/prose.app`, which runs `bin/prose`.) On Windows, run `bin\prose.cmd`; on Linux, `bin/prose`.
