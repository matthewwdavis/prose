# How prose fits together

```
 editor (ProseMirror, editor/src)          Python (prose/)                      outputs
 ───────────────────────────────           ──────────────────────────           ─────────────
 the document as you type it   ──pandoc JSON──►  pandoc + filters/prose.lua ──►  Typst  → pages on screen, PDF
   (schema.js: one node or mark                   + templates/<journal>/    ──►  LaTeX  → journal package (zip)
    per pandoc element)                                                     ──►  Word   → .docx
                               ◄──page map──  render.py: Typst in-process
                                              (markers say where each block landed)
```

## 1. One document, three outputs

- **The editor's document (`editor/src/schema.js`) maps one to one onto pandoc's.** `pandoc.js` converts
  both ways, following pandoc's own Word conventions:
  - comments are `Span.comment-start/end`
  - tracked changes are `Span.insertion/deletion` with author and date
  - cross-references are citations with keys `fig-`, `tbl-` and `eq-`
- **Comments' threads are on the document while it's open** (`threads.js`: the document node's
  `comments` attribute; the words a comment is on are its marks), and every change to one is a step of
  the document's history (`commentsteps.js`: a reply, an edit, Resolve, Delete…, each saying only what
  changed), so Undo takes them back in order with the typing. A deleted comment's place is worked
  out from the steps alone (`anchors.js`). They're saved apart, in `review.json` (Files, below), as
  they always were: opening puts them on the document in one step with nothing to undo. Nothing
  changes a thread in place (`app.comments.threads` is frozen): `comments.change({do: …})`, or
  `addStep` on a transaction of your own.
- **One pandoc filter (`prose/filters/prose.lua`) does what differs per output:**
  - numbering and references
  - figures at true size, with their crop
  - tracked changes accepted for Typst and LaTeX, kept for Word
  - page breaks and landscape pages
- **Figures carry their crop** as millimetres off each edge (`crop-top`, `crop-bottom`, `crop-left`,
  `crop-right`), plus `autocrop` when the crop follows the drawing. That crop is top and bottom
  only, measured to the ink by `workspace.content_rows` (150 dpi, then 2400 dpi at each edge).
  Without `autocrop`, a crop is one made by hand. Each output applies it its own way:
  - Typst clips the figure (`truesize` in `screen.typ`).
  - LaTeX trims PDFs (`trim=…,clip`). PNG and JPEG figures go into the package already cropped,
    because LaTeX trims a picture in its own units and assumes 72 dpi when the file doesn't say.
  - Word gets a PNG of what shows (`workspace.png_copy`).
- **Journals** (`prose/journals.py`) are the 16 journals mosaic knows, plus General. Each is one
  **journal file** in the shared library (`prose/_labapp/builtin_journals/<key>.json`, vendored from
  labapp; the format: `docs/journal-format.md`), which both apps read: mosaic its figure sizes and
  rules, prose everything; `journals.py` makes its tables from them as prose starts. Each journal has:
  - its settings for the one Typst template, `templates/screen.typ` (paper, figure label, caption
    style, fonts), which the editor's page sheets copy
  - `templates/<key>/`: `journal.latex` plus the publisher's class and bibliography style, listed
    with their checksums in its journal file's `latex`, with where each came from in `SOURCE.md`. Check one with
    `tools/check_latex_template.py <key>`.
  - `templates/csl/<key>.csl`, its citation style (`tools/fetch_csl.py`, from the journal file's
    `references.csl`)
  - the Word reference document for its paper size (`templates/word/`)
- **In-house templates** (a lab's own, such as `templates/biorxiv_house/`) are journal files of
  kind `"house"` (`thesis`, `letter`), with their own files in `templates/<key>/`. Each sets:
  - page, margins and styles, and its CSL by name
  - a `look` the Typst template, the filter and the editor follow: heading colour, title
    alignment, caption font and size, bold references to figures, running head and logo,
    page-number position, authors typed in the text, figures repeated under "Figures"
  - a starter document for File ▸ New
  - a Word reference document (the template's own styles, page and headers, whose running-head
    placeholder is replaced on export)

## 2. Pages and page breaks

- **Each render** (`render.py`):
  1. The editor sends its document with an invisible Typst marker before every block.
  2. pandoc writes Typst.
  3. Typst compiles it in the app's process. It keeps its caches, so after an edit a paper
     recompiles in about 0.05 s and a 150-page thesis in about 0.2 s.
  4. The markers report each block's page and height.
- **Where each page starts.** A page whose first block starts at its top margin starts with that
  block. Otherwise the page starts inside the last block that began earlier: its first words, read
  from the PDF, are found in that block's text.
- **In the editor**, those positions become decorations (`pages.js`): dotted lines in Draft, sheet
  gaps padded to a full page in Print Layout. They move with the text until the next render.

## 3. Files

- **Extensions (16 Nov 2026):** documents are `.pwf` ("prose writing file");
  `.prose` ones from before open everywhere a document opens and Save keeps them under their own
  names until Save As. `constants.py` has `DOC_EXT` and `LEGACY_DOC_EXTS` (and
  mosaic's `.mff`, `.mosaic`, `.figasm` for figures from mosaic); the editor gets them through
  `app_info` (`docExts`, `mosaicExts`). The Mac app declares a type for each (one kind, one
  document icon). A journal's copy of a mosaic figure is named like its document
  (`_cell.mff`, or `_cell.mosaic` beside a `.mosaic`). The settings folder and conda env keep their names.
- **A `.pwf` file** (or an older `.prose`) is a zip (`docfile.py`):
  - `document.md` (readable) and `document.json` (exact, what prose opens unless the Markdown was
    edited since)
  - `review.json` (comment threads)
  - `references.json` (CSL JSON)
  - `settings.json`
  - `assets/` (figures named by sha256)
- **While a document is open**, its figures, Typst source and page pictures live in a working
  folder in `~/Library/Caches/prose/work/`.
- **Recovery copies** (`recovery.py`): about every 30 seconds while there are unsaved changes, the
  editor sends what a save would write. It goes to `~/Library/Application Support/prose/recovery/<working
  folder id>/`, with figures hard-linked from the working folder. Each folder is locked with
  `flock` by the prose that has the document open. A folder whose lock is free was left by a crash,
  and prose offers it back at start-up. Saving, closing without saving, or quitting removes it.
- **Versions from before History** (`versions.py`, read only since 0.3.0): up to prose 0.2.0, while
  History was off, every save was also kept in `~/Library/Application Support/prose/versions/<document
  id>/` as gzipped JSON, with each figure stored once by its sha256 name, and listed by File ▸ Browse
  Versions (with File ▸ Name This Version). Both are gone; prose writes nothing there any more, and
  never changes, thins or removes what's there: History brings it in (below), and `versions.py`
  only reads it (`listing`, `load`, `last_path`) for what isn't brought in yet: an id stamped in a
  Word file sent before History, and a Finder copy told by the file its versions were last saved as.
  An earlier prose opening the same settings folder finds the folder as it left it.
- **History** (`history.py`, on the shared `_labapp/historyservice.py`, `history.py` and
  `historyimport.py`; the panel and its settings `_labapp/web/history.js`): on unless the person
  turns it off (since 0.3.0, 9 Dec 2026; prefs `history`, read whole by `prefs_get` through
  `history.rules`: `chosen` says the switch is theirs, `told_default` that the one notice was given,
  `told_off` that turning it off was explained; settings an earlier prose wrote with `enabled` count
  as chosen, none at all as not). One git repository (dulwich) for all documents in `~/Library/Application
  Support/prose/history/`, each document's record in `documents/<id>.json`. A checkpoint is the
  document unpacked: `document.json`, `review.json`, `references.json`, `settings.json` and
  `assets/<sha256 name>`, each figure stored once across checkpoints and documents. Before a save
  writes the file, `prepare_save` gives the id it carries (a Finder duplicate's first save: a new
  one by the `duplicates` setting, or `{"ask": "duplicate"}` back to the editor); a file History
  doesn't have as it is (an id it doesn't know, or one given now) is kept first (`keep_first`); after,
  `saved` makes the checkpoint. Save As starts the new id's history at the original's newest (`fork`). The
  recovery copy's call asks `editing_due` and makes an editing checkpoint when it's due (not for a
  Finder duplicate not saved yet, so nothing of it lands in the original's history). The editor's
  named copies (`keep_version`: Sent as Word, Sent to Google Docs) are named checkpoints, with
  History off too (`keep_outside`), and so is a file changed outside prose before a save goes over it
  (the conflict's Replace It, `force`); `version_pandoc` finds an id in History or in `versions/`.
  At each start (`api.history_start`, a background thread) the import
  (`historyimport.import_prose`, counted by `prose_waiting`) brings in whatever of `versions/` isn't
  in yet, History on or off, keeping the versions' ids; then `welcome` gives one notice to someone
  who used prose before (their settings file or versions were there): History is on now, or stays
  off as they set it. With History off and nothing to bring in, nothing of History is written.
  Each row's picture in the panel (`historythumbs.py`, `api.history_thumbnail`) is the checkpoint's
  first page: the first 12,000 characters typeset on their own as its row comes into view, one at a
  time (`editor/src/inturn.js`, and the panel asks only for rows in view), never on a save, and kept
  in the cache's `history-thumbs/` under a hash of what the page is made from, so checkpoints with the
  same first page share one (30 MB at most, the least recently used going first; all of it can go). It
  shows a page of a paper that may not be published, so it goes with its checkpoints
  (`_labapp/historypictures.py`, the History service's `pictures`, with a list of which checkpoint has
  used each): one deleted or cleaned up takes its picture at once, unless one that's left has it too,
  and prose's start removes any left over. Settings ▸ History ▸ Show a picture of each checkpoint, off,
  removes them all and draws none.
  Without git on the computer (Windows, a Mac without the developer tools) everything works with
  dulwich alone: git is only used, when it's there, to pack the store tighter and to send backups.
- **A document co-authors save too** (`shared.py`, `presence.py`, `app/api_shared.py`; the editor's
  `sharing.js`, `sharedmerge.js`, `sharedtext.js`): turns, taken at each save; nothing here knows what
  kind of folder the file is in.
  - *Which version:* every save writes `saved` in `settings.json`: an id, the ids before it (`line`), the
    time and, with the notes on, who. `docfile.load` takes it out, so neither the editor nor History
    has it among the settings. The versions of the file seen here (opened, saved, combined) are kept,
    each with a checksum, in the document's working folder (`shared/`) and with its recovery copy; the
    version two sides started from is the newest id in both lines, from there or from History
    (`history-saved.json` says which checkpoint is which save). Not found: asked, never guessed. A text that two people
    wrote together in a session (below) also says how far it has that session: `both`, the start of the session's public
    id and a number in its log, never its key.
  - *A save:* `save_document` compares the file's time and size (`stamp`), then its contents
    (`mark`: the ZIP directory's names, sizes and checksums, so a file only touched is no change). A
    changed file is a conflict; one that isn't a whole ZIP, is held by another program or isn't
    downloaded is "arriving" and never written over. The new file is written beside the old one and
    put in its place only if the stamp is still the one looked at (`docfile._put`, `Changed`), under a
    lock that other prose windows on this computer take too (`shared.saving`). Between that look and
    the replacing there is a moment, microseconds long, no file system lets a program close for a
    writer on another computer.
  - *Combining:* `combineShared` puts around `combineOne` what it doesn't do: tracked changes still
    waiting stay waiting, comments deleted here stay deleted, and what's new in theirs is looked for
    in the result (`missing`). What `combineOne` says it left out (`said`, `lost`) is in the line's
    Details…. What isn't text is sorted in `sharedrest.js`: words about the paper come in, settings stay
    and are listed, prose's own notes come in unsaid. The list, with Use Theirs and Back to Mine, is
    `settingchoice.js`, shared with Review ▸ Combine's report and History's: each choice is a `ChoiceStep`
    in the editor's history. `becomes` changes only what differs, so the cursor
    stays. It is one undo step, with a `SharedStep` in it that takes
    the settings and the file's version back and forth too (the comments are steps already).
  - *Who has it open:* a file per person beside the document, `.<name>.<8 hex>.prose-open`, written
    again every 2 minutes and removed on closing. One file per person, so no two computers ever write the same
    one. It counts as quiet 10 minutes after it was last *seen to change* by this computer's own
    steady clock, so clocks that differ don't matter, and isn't mentioned after a day. Only its owner
    removes it (after a crash, at the next start: `open-notes/` in the settings folder lists them).
  - *Looking:* the editor asks every 5 seconds (30 with the window hidden) and when the window
    comes back; no system's file watching is relied on.
- **What Track Changes records** (the editor's `trackrecord.js`, `settle.js`): `recordChanges`, around the
  editor's dispatch, reads what each edit replaced and records it itself, with the author and the time on
  every mark in the step that makes it; the suggest-changes library keeps the switch and shows the marks.
  An edit that can't be recorded is made as asked for, not tracked, and the window says so. Words of
  someone else's still waiting that are deleted get the deletion's mark beside the insertion's, with Track
  Changes off too (`KEEP_WAITING_WHEN_OFF`). In the file the deletion is outside the insertion on words,
  and inside it on a paragraph or a list's item, so a prose that knows only one of the two shows the words
  as still waiting. Accept and Reject (`settle.js`) read everything from
  the marks: a paragraph break goes when the words on both sides of it are one change's (one id, one
  person), or its marker, a character of no width, is there. A command that records itself uses `recorded`.
- **A change's number** (`changeids.js`) is a random whole number between 2³³ and 2⁵², so two computers
  don't give two changes one (10,000 changes: about 1 chance in 90 million). It stays a number because an earlier prose reads numbers only. Opening a
  document keeps each number; a change without one gets one worked out from what is in the file, the same
  on every computer. Whatever settles or lists changes goes by the number and the author.
- **What's put right after a change** (ids, table notes, defined terms, a table's short rows: `turns.js`) is put
  right by whoever made it: nothing is added to a change that came from another copy, or after ⌘Z.
- **Writing together** (`writetogether.js`, `livesession.js`; `prose/live.py`, `app/api_live.py`; off unless Settings ▸
  Write together is on, and then nothing of it runs until someone starts or joins):
  - *States* (`livestates.js`): alone → starting or joining → live → away (no connection; tried again by itself) → live, or
    after a long time returning → live; each can end, and an ended session is an ordinary document taking turns again.
    An end is one's own (left), the other's (closed), or a fault the protocol names (`altered`, `forked`, `lost`,
    `withheld`, `protocol`, `differs`). In every state you can write, and what you write is kept.
  - *A long time away* is more than 10 minutes with something written, or more than 2,000 changes (`LONG`). What was written in
    a shorter one is laid on what came meanwhile, as if sent late. After a long one the others' text is taken first,
    and what you wrote comes in as tracked changes under your name, as one step with one Undo: as it is where Track
    Changes was on all along, else combined word by word as a co-author's save is. What has no place any more (words
    in a paragraph that has gone) becomes a tracked paragraph of its own; nothing is left out silently. The limits aren't
    for want of speed (after 10,000 letters away the text is one again in under a second): past them, what you wrote is a
    stretch of work your co-author hasn't seen, to be read and accepted like any other.
  - *The duties* (saving the file, the invitation, the document whole for whoever joins, settings, repairs) are one person's: whoever the
    last `keeper` note in the log names. The relay puts the log in one order, so both sides see the same
    one at each place in it. Someone away who had them may not know they've moved, so while away nothing saves the file
    for both: ⌘S says so, and after a long time it's an ordinary save that ends it there. Whoever has them gives them away on
    leaving, and back to whoever started once they return with the file. They're taken from someone who has been gone
    35 seconds (20 until the relay's silence means gone, 15 more), and that person learns so from the log before
    anything else of theirs goes out. Someone who came by a link has no file to save: they have the duties only while
    nobody with the file is there, and a save or an end asked of them then is handed to whoever has it.
  - *Joining* starts from a whole document in the log, not from its beginning: whoever has the duties puts one there at the
    start, on taking the duties, when someone is let in by a link, and after 400 messages with nobody else there. The
    invitation says where it is and the log's running hash there, so the relay can't put another in its place. It
    has the text with its marks, comments and where the detached ones stood, references, settings, Document Info and the
    journal's name. A journal this computer lacks is fetched as for any document, or General shown with the usual bar.
  - *From the shared file*: anyone who can open it sees a line with Join. What they hadn't saved, or had saved and the session
    doesn't have, comes in tracked from the newest version both know; with none in common they aren't joined, and
    nothing changes. *By a link*: once let in they have the text, tracked changes and comments. Figures' files don't go
    through the relay; each figure is a frame of its size that says so, on the page and in print (`render.py`).
  - *Saving*: one prose writes the shared file, with the text at one version of the log. The other's ⌘S asks it, and both then
    know the version on disk (`saved`), so the file's coming later to the other's folder is no change. Someone outside
    who saves the file is combined at the next save, as always, and what that brings goes into the session in small
    steps. Whoever joined by a link saves a copy of their own, which says of what and when (settings, `copyOf`).
    History has a checkpoint of each save, and while editing as usual, by both names; Restore waits, looking doesn't.
  - *Who's here* (`livepeople.js`, `livepanel.js`): each person has a colour, one of four, given out in the log's order as
    their `here` notes come, so every window works out the same ones without asking. Someone who comes back has the one
    they had. The four are readable as text (4.5:1) and apart for colour-blind eyes, in a light and a dark window
    (`tests/livepeople.test.mjs` measures the ones in `together.css`); initials and names are always there too. During a session
    tracked changes, a comment's dot and the list in Review ▸ Reviewers have the same colours; insertions stay underlined
    and deletions crossed out. The styles are a sheet of their own, on the page only while the switch in Settings is on.
  - *Cursors* (`livecursors.js`): decorations, so never part of the document. A cursor is sent sealed with the presence
    message, as `[version, anchor, head, kind]` in the text everyone has at that version, and each window takes it along through
    the changes since: past what that person typed there, before what anyone else did. So typing sends none. Sent at once
    on a move, then at most every 400 ms, and only from the window in front; a cursor held still or moved now and then
    goes with the message sent every 5 seconds anyway. Measured with two editors and the real relay, both directions, all
    of it: 15 KB a minute with both reading, 100 with an arrow key held down all the time, 200 with one typing 5 letters a
    second (16 of it presence), 490 with both. Not shown beside the pages: a page is typeset after the text, and
    a mark on it would be behind or beside the place it means.
  - *Switched off* (`writetogether.js` switched), in this window's Settings or another's: a session is left first (saved, and the saving
    handed on), then the styles, the menu items, the buttons and the status bar's part go. A window looks every 5 seconds, while it's
    on, whether another has switched it off.
  - *A hidden window* (`prose/app/awake.py`): macOS slows the page of a window behind others and rests the app, and whoever is in such a
    window would seem away. For as long as its session lasts, that one page and the app aren't slowed; the Mac still sleeps as it would.
    WebKit's switches alone don't do it (the page's process still goes to the background class): a script the app waits on for as long does.
  - *Whose settings* (`livesettings.js`, the one list): what makes the document what it is on the page is everyone's, and
    whoever started changes it; each person's own are which version is shown and in which journal's pages, the
    spelling and grammar notes ignored, the Google Docs it was sent to, that it's a copy, and a journal this computer hasn't got yet. A
    setting on neither list fails `tests/livesettings.test.mjs`.
  - *What waits* (`insession.js`): each command that does has one sentence saying why, shown where the command is (callout, menu,
    help tag in the Mac's menu bar, the panel's list). A dialog that has only shared settings opens to be read for whoever didn't start.
  - *What's said* is all in `livesays.js`, and a test holds a sentence to every state, reason and thing that waits. A
    connection gone for less than 3 seconds isn't mentioned. Their changes are held back while a dialog or menu of yours
    is open or a letter is being composed (20 seconds at most); after 1 second the status bar says how many wait.
  - *A comment whose words are all gone* has its card at the place the log's changes leave it (`detachedAfter`), so it's the
    same in every window.
  - *By turns again*, with the relay gone or someone cut off: both may have changes the last common version of the file lacks, and
    read against that all of it would be news of both, and come in twice. So a window that has had a session keeps its
    text at each of the last 400 versions of the log until it's closed, and Combine starts from the last one both sides
    have (`both`, above; `Together.common`). Without it (the window was closed since, or prose stopped) it's the
    common version of the file, as ever: then words may be there twice, tracked, and none are lost.
  - *After a crash* the recovery copy has the text as the relay had it, the changes not sent, and the place in the log. prose asks,
    then goes back into the session from the invitation: a short gap goes on, a long one comes in tracked. What had been sent as
    prose stopped is found in the log and not sent twice.
  - *Leaving* saves first (or asks for a save) and hands the duties on. From the moment it starts nothing more can be typed in that
    window, and the other's changes wait in line: what this window has sent is waited for, that text is saved, and the
    note that hands the duties on says which version of the log the file has. Whoever takes them compares that with the text at
    that place in the log, and saves a second later if there's more; so does someone who takes them from a person who is gone.
    *Ending* has everyone send what's left and stop, saves, then has the relay forget the session. The key is gone with it: it was in the invitation alone.
  - *What may be connected to*: the editor's page can reach no relay at all. A worker script of a few lines
    (`relaysocket.js`) carries the sealed messages, and `server.py` serves it with a Content-Security-Policy that names
    the relay in Settings and those of sessions you said yes to, and nothing else; with the switch off, nothing.
    An invitation that names another relay is asked about first: it's a file in a folder others can write to.
- **Word import tidying** (`wordimport.py`): comment replies, which Word ties to their first
  comment in `commentsExtended.xml` and pandoc reads as separate comments, go back into threads.
  Each reply's own start marker would otherwise run to the end of the document. Empty headings
  are dropped.
- **Send to and Bring Back from Google Docs** (`gdrive.py`; its windows, `editor/src/googledocs.js`):
  Google's Drive API with the person's own OAuth client ("Desktop app") and only `drive.file`. The
  client and the refresh token are in the system's credential store (labapp's `Keystore`); requests
  go to Google's addresses only, redirects followed by hand. Uploads are Drive's resumable ones for
  every size. A sent document's Google Docs are in its settings (`googleDocs`: `googledocslist.js`).
  `tools/fake_google.py` stands in for Google in the tests and the self-test: it follows Google's
  documentation and is no proof of what Google does.
- **Paperpile's citations from Google Docs** (`paperpile.py`): text linked to
  `paperpile.com/c/<document>/<paper>+<paper>`, with one code per paper in the order the text
  names them. A code belongs to the Google document the citation was made in, so a paper can have
  several codes. Each paper is matched in the library (Paperpile's BibTeX link and .bib files) by
  its first authors and year, or by title. A link becomes a pandoc `Cite` only when all its papers
  are found and the text is only names and years. Papers that match several entries are left
  for the user to choose, and old reference-list entries (`paperpile.com/b/...`) for papers now
  cited go.
- **The title bar's name** (`app/mactitle.py`, adapted from mosaic): a local AppKit event monitor
  takes double-clicks (Rename) and right-clicks (its menu) on the title's text only. A double-click
  elsewhere on the title bar is AppKit's own (zoom, fill or minimise, as System Settings says), with
  glass too: the glass goes in the window's content view, never its frame view, which would cost
  the title bar its double-click (`_labapp/mac/glass.py`).

## 4. The app

- **`prose/app/`** is the Mac shell, adapted from mosaic:
  - a pywebview window
  - a local server on 127.0.0.1 with a random token (`server.py`)
  - the methods the editor calls (`api.py`)
  - the menu bar (`macmenu.py`, built from the editor's own menu description)
- **The editor (`editor/src/app.js`)** owns the ribbon, panes, status bar, dialogs and commands.
  `selftest.js` checks them inside the real window.

## 5. Next

- **Sharing with co-authors who use prose:**
  - turns are there (section 3); next a private GitHub backup as the shared place
  - typing at the same time is there (section 3, "Writing together"), and off until it has been tried: the protocol
    ([live-protocol.md](live-protocol.md)), the relay that orders sealed messages it can't read
    ([`relay/`](../relay/README.md)), prose's side of it (`livecrypt.js`, `liverelay.js`, `livedoor.js`), the session
    that joins two editors (`livesession.js`) and this window's part in it (`writetogether.js`). Next, the figures' files
    - a change says no more than what's different (`smallsteps.js`), and comes apart where someone else wrote
      in the middle of it (`gentlesteps.js`)
    - what prose does by itself is done by one of the two (`turns.js`, `insession.js`), and what would replace
      the document waits until the session is over (`insession.js`)
- **More templates:** supplementary information, the thesis, more journals, reusing mosaic's journal
  rules for figure checks.
- **Packaging** for other people: a signed, self-contained app.
