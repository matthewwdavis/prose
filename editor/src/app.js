// prose's editor: the document, the ribbon and menus, the panes, the typeset pages, saving,
// opening, importing and exporting. Python (prose/app/api.py) does the files and typesetting.

import { EditorState, NodeSelection, TextSelection, AllSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { history, undo, redo, closeHistory, undoDepth } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { baseKeymap, chainCommands, exitCode } from "prosemirror-commands";
import { splitListItem, liftListItem, sinkListItem } from "prosemirror-schema-list";
import { dropCursor } from "prosemirror-dropcursor";
import { gapCursor } from "prosemirror-gapcursor";
import { inputRules, smartQuotes, emDash, ellipsis, undoInputRule, textblockTypeInputRule } from "prosemirror-inputrules";
import { SYMBOLS, SHORTCUTS, autocorrectRules } from "./symbols.js";
import { markdownTypingPlugins } from "./mdtyping.js";
import { latexTypingPlugin, tellOnce as latexTold } from "./latextyping.js";   // (-- –, ~ a tie, \name a defined term …)
import { termsPlugin, termNode } from "./terms.js";   // (defined terms, as \newcommand: termspane.js)
import { termDefs, termsArrived, termsLoaded, insertTerm, setTerms } from "./termspane.js";
import { installHoldMenu, holdMap, codeMap, symbolShortcutsDialog } from "./symbolkeys.js";
import { openInlineEquationBox } from "./inlinemath.js";
import { symbolPicks } from "./symbolbox.js";
import { galleryLooks, GALLERY_STYLES } from "./stylegallery.js";
import { CASES, changeCase, cycleCase, captureFormat, applyFormat } from "./formatting.js";
import {
  goToNextCell, addRowAfter, addColumnAfter, addRowBefore, addColumnBefore, deleteRow, deleteColumn, mergeCells,
  splitCell, toggleHeaderRow, isInTable,
} from "prosemirror-tables";
import { suggestChanges, toggleSuggestChanges, isSuggestChangesEnabled, suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema, newId } from "./schema.js";
import { docToPandoc, pandocToDoc } from "./pandoc.js";
import { call, assetUrl } from "./rpc.js";
import { computeNumbers, xrefLabel, citeLabel, labelStyle, numberingStyle, numberTable, idKind, rememberNumbers, resetXrefMemory } from "./numbering.js";
import { supplementPlugin, supplementKey, supplementOf, inSupplement, insertSupplement, removeSupplement, moveToSupplement, moveToMain, insertDataFile,
  suppForms, supplementItems, supplementIssues, orderSupplement, supplementFigureCount, extendedParts, withoutExtended, dataFiles, citeLists,
  withListing, supplementForExport, itemFiles, legendsDoc, itemIndex, partChoices, setPart, legendParts } from "./supplement.js";
import { nodeViews, labels, mathMarkup, cropping, tocs, objectLabel } from "./nodeviews.js";
import { equationDialog } from "./mathdialog.js";
import * as cmd from "./commands.js";
import * as track from "./track.js";
import { Comments } from "./comments.js";
import { commentAnchorsPlugin, undoMove, noteWas } from "./anchors.js";
import { CommentStep } from "./commentsteps.js";
import { sameThreads } from "./threads.js";
import { newCommentId } from "./commentedit.js";
import { placeOf, withPlace, placeText, placeLimits, hereWhy, hereTr, whereChoices, columnChoices, positionDialog } from "./figureplace.js";
import { SheetFigureDrag } from "./figuredrag.js";
import { pagesPlugin, pagesKey, pageAt, equalizeSheets, awayNow, bandPageAt, startPos } from "./pages.js";
import { holdPlace, changedAbove } from "./holdplace.js";
import { keepPlace, paneWidth, PANE_GAP_PX } from "./awayfigs.js";
import { jumpFlashPlugin, jumpKey, pageMap, addChange, placeNow, spotTarget, targetAt, nearTopDelta } from "./pagejump.js";
import { ZOOM_PRESETS, ZOOM_MIN, ZOOM_MAX, SLIDER_MAX, clampZoom, stepZoom, anchorShift, liveStep, fitWidthZoom, wholePageZoom, sliderToZoom, zoomToSlider, watchZoomGestures, stopWindowZoom } from "./zoom.js";
import { Navigation, Preview } from "./panes.js";
import { PagesBeside, paced } from "./beside.js";
import { Ribbon } from "./ribbon.js";
import { openDialog, message, askSave, ask, esc, partToRead, showOnly, showingOnly } from "./dialogs.js";
import { comboField, fontChoices, sameFont } from "./combofield.js";   // (a field to type in with ▾ for every choice: labapp's combo box)
import { fontStack, setFallbacks } from "./fonts.js";
import { altRequests, withAlts } from "./figalt.js";
import { citationPicker } from "./cite.js";
import { describe as citeDescribe, formOf as citeFormOf, textKey as citeTextKey, citeContext, shownWords as citeWords, ownStep, eachRenamed, namedPeople } from "./citeforms.js";
import { searchEntries } from "./citesearch.js";
import { copiedForWord } from "./copyword.js";
import { searchPlugin, searchKey, setSearch, findNext, findFirst, replaceCurrent, replaceAll, revealRange, replaceToggle } from "./search.js";
import { ContextMenu } from "./contextmenu.js";
import { headingNumbersPlugin, numbersKey } from "./headings.js";
import { PARTS, countParts, countRangeFull, limitsFor, methodsInMain, overLimits } from "./wordcount.js";
import { sectionAt, sectionLabel, charsText } from "./sectioncount.js";
import { compareDocs } from "./compare.js";
import { SideBySide } from "./sidebyside.js";
import { outdatedQuestion, keepDoneTodos, clearComments } from "./commentclear.js";
import { parseLetter, commentSections, buildResponse } from "./response.js";
import { ThesaurusPane } from "./thesauruspane.js";
// (AI agents: the ribbon's AI Agents tab, the chat pane and Settings ▸ AI agents, only while that's on:
// agentspane.js, on labapp's shared chat)
import { AgentsPane, agentsOn, agentSettings, menuItems as agentsMenuItems, ribbonTab as agentsRibbonTab, ACTION as AGENTS_ACTION, ACTIONS as AGENTS_ACTIONS, TAB as AGENTS_TAB } from "./agentspane.js";
import { CheckPane } from "./checkpane.js";
// (to-dos on comments and the To-do List; the index and its entries: todos.js, indexentries.js)
import { TodoPane } from "./todopane.js";
import { todoList } from "./todos.js";
import { indexEntryDialog } from "./indexdialog.js";
import { checkDocument } from "./check.js";
import { onRunningHead, runningTitle, shortLength, shortParts } from "./shorttitle.js";
import { partsHTML, titleCountKey, titleCountPlugin } from "./titlecount.js";
import { clean as cleanCopy, withoutComments, hasChanges, blinded as blindedCopy, titlePage, blindedMeta } from "./submission.js";
import { tidyPastedHTML, textWithMath, EQ_RE } from "./paste.js";
import { houseStylePlugin, undoHouse, planHouse, fixHouse, describeHouse, houseNow } from "./housestyle.js";
import { keepTypedAt, phrasesDialog } from "./housekeep.js";
import { capitalsPlugin, undoCapital } from "./capitals.js";
import { legendsPlugin, undoLegend, planLegends, fixLegends, describeLegends, setLegendStyle, panelExample, legendsKey } from "./legends.js";
import { combineOne } from "./combine.js";
import { recordChanges } from "./trackrecord.js";
import { newChangeId } from "./changeids.js";
import { tablesPlugin, tableShort, theirs, touches, passingOver } from "./turns.js";
import { Together } from "./writetogether.js";   // (two writing at the same time, behind Settings ▸ Write together)
import { inSession, waits, commandReads, commandWaits, doesByItself, movesObject, breaksTable } from "./insession.js";   // (people writing together in this window: what waits meanwhile)
import { ArchiveLink, freeKey, sameArchive } from "./archivelink.js";
import { RefAudit, who as refWho, printedParts, duplicateRecords, dupesText, doiCandidateText, DOI_ACCEPT, publishedHeldText, offersPublished } from "./refaudit.js";
import { refsOf, withRefs, refsChange } from "./refsstep.js";
import { joinNeighbours, joinAround, joinNotice } from "./citejoin.js";
import { Sharing } from "./sharing.js";   // (a document co-authors save too)
import { becomes } from "./sharedmerge.js";
import { restOfCopy, describeRest, editedReferences, describeEdited, versionsFor, describeVersions } from "./combinerest.js";
import { sharedRest, like } from "./sharedrest.js";
import * as settingChoices from "./settingchoice.js";   // (Use Theirs, Back to Mine)
import { isSupplementCopy, authorNews, describeLost, describeYours } from "./combineparts.js";
import { tableNotesPlugin, notesKey, insertTableNote, tableNoteBackspace, setNoteStyle, tableNotes } from "./tablenotes.js";
import { dataLinksPlugin, tableFromRows, updatedTable, updateValues, linksOf, linkAuthor, fileName, unlinkTable, unlinkValue } from "./datalinks.js";
import { chaptersPlugin, chapterKey, chapterNode, paperChapters, chapterAt, unlinkChapter, defaultNote, DEFAULT_PARTS } from "./chapters.js";
import { italicsPlugin, undoItalics, makeLists, planItalics, applyItalics, learnFrom, SPECIES } from "./italics.js";
import { chooseHowToAdd, findJournalStyle, readGuidelines, measureLayout, draftNote } from "./journalcreate.js";
import { letterDoc, fieldValues, withReviewers, placeholdersLeft, reviewersInLetter, MANUSCRIPT } from "./letter.js";
import { applyNotes } from "./pdfnotes.js";
import { IS_MAC, keyLabel, SHOW_IN, FILES_APP } from "./keys.js";
import { installTips } from "../../prose/_labapp/web/tips.js";   // (labapp's, shared with mosaic)
import { makeZoomBox } from "../../prose/_labapp/web/zoombox.js";   // (the zoom percentage to type into: labapp's, shared with mosaic)
import { historyPanel, historySettings, historyAccount, historyNotice, restoreNotice } from "../../prose/_labapp/web/history.js";   // (History's panel and settings: labapp's, shared with mosaic)
import { inTurn } from "./inturn.js";
import { themeGallery, themeInUse, svg as themeSvg } from "../../prose/_labapp/web/themes.js";   // (the theme gallery: labapp's, shared with mosaic and archive)
import { abbrevPlugin, abbrevKey, undoAbbrev, definitions as abbrevDefinitions, expansions as abbrevExpansions, expansionMap,
  abbreviationList, undefinedAbbreviations, takeInDefinitions, definitionsIn, typedDefinitions } from "./abbrev.js";
import { AbbrevPane, offerTyped, offerFollows, takeInTyped } from "./abbrevpane.js";
import { OpenClock } from "./openclock.js";
import { figrefsPlugin, undoFigref, contextFor, convert as convertFigrefs, plan as planFigrefs, formsOf, describe as describeFigrefs, supplementaryFigures, linkPass, absorbChanged, absorbRange, panelsText } from "./figrefs.js";
import { refEditPlugin, editRef } from "./refedit.js";
import { refGroup, TITLE as REF_TITLE } from "./refwords.js";
import { plainTypingPlugin } from "./plaintyping.js";
import { flashPlugin, followRef, peelPanels, setPanels, centreDelta, FLASH_MS } from "./panelrefs.js";
import { setItemLabel, removeSelectedLabel, itemLabelText } from "./legendlabels.js";
import { figureGuardPlugin, guardKey, ALLOW, lostReferences, repointChoices, repoint, tidyReferences, describeTidy, unlinkRefs } from "./lostrefs.js";
import { drawnFigure, autosaveHint, updatedText, refreshBeside, linkable, labelsBeforeExport, replaceFigureFile, linkToMosaic } from "./mosaicfigs.js";
import { insertFigureFiles, readOneFigure, figureDone, figureDropped, slowWork } from "./addfigs.js";   // (figure files added with progress past a second)
import { addAnchorPlugin } from "./addplace.js";
import { linkableFigures } from "./replacemap.js";
import { followRenamed } from "./supplement.js";
import { typedAuthors, parseAuthors, authorParagraphs, abstractSection, abstractBox, abstractIntoBox, abstractIntoSection } from "./switching.js";
import { parIndentPlugin } from "./parindent.js";
import { longWordsPlugin } from "./longwords.js";
import { sectionUse, sectionMarks, sectionKinds, planSections, renameSections, orderSections, addSections, structurePlugin, structureLimits } from "./structure.js";
import { typedAuthorsPlugin } from "./typedauthors.js";
import { authorBlockPlugin, authorBlocks, authorsInText, authorBlockShown, findBlock, blockStyle, rowsOfMeta, COAUTHOR_LABEL, INFO_KEYS, equalPolicy } from "./authorblock.js";
import * as creditApp from "./creditblock.js";
import { setNativeCopy } from "./copymenu.js";
import { withAuthorIds, followAuthors, creditByDefault } from "./credit.js";
import * as authorApp from "./authorapp.js";
import { authorsHTML, attachAuthors, readAuthors, focusAuthors } from "./docinfo.js";
import { coauthorEmails, emailsButton } from "./coauthoremails.js";
import { commandSearch, installSearchKey, MENU_ITEM as SEARCH_MENU_ITEM } from "./commandsearch.js";   // (⇧⌘P: labapp's web/cmdsearch.js, shared with mosaic)
import { patch as patchStatusParts } from "./statusparts.js";
import { isLatexPath, latexFolders, openLatex, copyAsLatex, pastedLatex, latexPasteSetting, latexPasteFromSettings } from "./latexio.js";
import { leaveOutPlugin, leaveOutCommand, leaveOutState, withoutLeftOut, sourceOf, hasLeftOut } from "./leaveout.js";
// (versions of the document, each in its own journal: versions.js; the pages from the version shown)
import * as googleDocs from "./googledocs.js";
import * as versions from "./versions.js";
import { currentKey, currentSettings } from "./journalids.js";
import { printedDoc } from "./leaveout.js";
import { shownVersion, setShownVersion, resolveVersion, hasVersionMarks, namesUsed, outOfShown } from "./versionmarks.js";
import { everywhere } from "./combineplaces.js";
import { installCardCopy } from "./cardcopy.js";
import { Slice, Fragment } from "prosemirror-model";
import { MiniBar } from "./minibar.js";
import { STYLE_NAMES, styleKey, styleDefault, styleChange, settingsChange, settingsOf, documentStyles, documentFont, fontInUse, fontWords } from "./docstyles.js";
import { refsPlugin, refsKey, RefPane, citedInOrder } from "./refs.js";
import { CitePeek, sameDoi } from "./citepeek.js";
import { MARK_COLOURS, markCSS, markKey, COMMENT_DEFAULT, FIND_DEFAULT } from "./markcolours.js";
import { Glass, GLASS_LEVELS, glassLevel } from "./glass.js";
import { FIT_CHOICES, fitPercent, setFitLeast } from "../../prose/_labapp/web/fittext.js";   // (Settings ▸ Smallest pane text)
import { selectionContext, blankClick, OBJECT_TABS } from "./ribbonctx.js";
import { installChord } from "./cmdchord.js";
import { PrintPreview } from "./printpreview.js";
import { blankHintPlugin } from "./blankhint.js";
import { Grammar, GrammarPane, grammarPlugin, DIALECTS } from "./grammar.js";
import * as resubmit from "./resubmit.js";
import { citeProse } from "./citeprose.js";
import { findJournal, documentJournal, badgeHtml, awayJournals, isAway, journalHere, downloadAll, tookJournals, hereText, NOT_HERE } from "./journalsearch.js";
import { moveItem, canMove, movableAt } from "./movefigure.js";
import { planStatements } from "./statements.js";
import { planAbstract, addAbstractHeadings } from "./frontmatter.js";
import { exchangeRule } from "./grammarcore.js";
import { Completion } from "./completion.js";
import * as macHelp from "./machelp.js";
import { Updates } from "./updates.js";
import { HIGHLIGHTS, FONT_COLORS, HIGHLIGHT_HEX } from "./colors.js";
import { darkInkCSS, coloursSeen, watchColours } from "./darkink.js";
import { baseName, dirName, isAbsolute, joinPath, splitExt } from "./paths.js";
import { CloseTimer, exportNotes, closesByItself } from "./exportdone.js";
import { choicesFor, anyChoice, askChoices } from "./exportchoices.js";
import { figureList } from "./replacemap.js";
import { submissionPackage } from "./packagedialog.js";
import { panelsPlugin, panelsKey, undoPanels, insertPanelLabel, legendAt, fillLegend, addMissingPanels, livenLabels, styleAndLiven, tidyLegend, panelsAttr, figurePanels, compareLegend, labelledPanels } from "./panels.js";

const N = schema.nodes;
const MM_PX = 96 / 25.4;

// A version kept when the document was sent (Sent as Word, Sent to Google Docs) as the co-authors
// got it, for Review ▸ Combine's base: what's left out taken away (leaveout.js), as it is from what
// was sent, and the text of Layout versions other than the one sent (sentVersion, kept with it: null
// for all; a copy kept before 7 Dec 2026 doesn't say, and the version shown now is taken). The
// version itself is kept whole, so restoring it or opening it as a copy loses nothing
const sentAs = (got) => asSent("sentVersion" in got ? resolveVersion(pandocToDoc(got.pandoc).doc, got.sentVersion) : pandocToDoc(got.pandoc).doc);
// (a document as a Word file of it reads: what's left out gone, the rest in no version in particular)
const asSent = (doc) => everywhere(withoutLeftOut(doc).doc);
// (a co-author's prose copy has all of it, what's left out and every version: so has its base)
const baseFor = (got, whole) => (whole ? pandocToDoc(got.pandoc).doc : sentAs(got));

// A restore of a copy kept when sending (“Sent as Word”, “Sent to Google Docs”) between Leave Out
// (2 Dec 2026) and 7 Dec 2026: those were kept without the text left out or in other Layout versions
// only. Said when the document restored over had such text (else nothing would be missing)
function sentWithoutLeftOut(entry, got, before) {
  return sentCopyIncomplete(entry.note, entry.restored_from, !!(got.settings && "sentVersion" in got.settings), before);
}

// The same for any such copy: its note, its checkpoint's id (it starts with the day it was kept),
// whether it was kept whole (with the version sent), and a document to compare with (the one
// restored over, or for Open as Copy the one it's opened from)
function sentCopyIncomplete(note, cid, whole, before) {
  if (!/“(Sent as Word|Sent to Google Docs)”/.test(note || "")) return false;
  if (whole) return false;   // (kept whole, with the version sent)
  const day = String(cid || "").slice(0, 8);
  if (!(day >= "20261202" && day <= "20261207")) return false;
  return !!before && (hasLeftOut(before) || hasVersionMarks(before));
}

function emptyDoc() {
  return N.doc.create(null, [N.title.create(), N.paragraph.create()]);
}

// The BibTeX link's state, for References ▸ Sources: "249 references, last updated today at 3:42 PM"
function libraryStatus(st) {
  if (!st || st.paperpileCount == null) return "Not set up.";
  let line = `${st.paperpileCount.toLocaleString()} reference${st.paperpileCount === 1 ? "" : "s"}`;
  if (st.paperpileChanged) line += `, last updated ${when(st.paperpileChanged)}`;
  if (st.paperpileChecked && st.paperpileChecked - (st.paperpileChanged || 0) > 30) line += ` (checked ${clock(st.paperpileChecked)})`;
  if (st.paperpileError) line += `. Couldn't update: ${st.paperpileError}`;
  return line;
}

// What a Word import tidied: "2 replies put back in their threads, 8 empty headings removed"
function tidiedNote(t) {
  const parts = [];
  if (t.replies) parts.push(`${t.replies} comment repl${t.replies === 1 ? "y" : "ies"} put back in ${t.replies === 1 ? "its thread" : "their threads"}`);
  if (t.emptyHeadings) parts.push(`${t.emptyHeadings} empty heading${t.emptyHeadings === 1 ? "" : "s"} removed`);
  const a = t.authors;
  if (a) {
    const with_ = [a.orcids && `${a.orcids} ORCID iD${a.orcids === 1 ? "" : "s"}`, a.emails && `${a.emails} email${a.emails === 1 ? "" : "s"}`].filter(Boolean);
    parts.push(`${a.authors} author${a.authors === 1 ? "" : "s"}${with_.length ? ` (${with_.join(", ")})` : ""} read into Document Info from the lines under the title`);
    if (a.unmatched.length) parts.push(`no author found for the ORCID iD${a.unmatched.length === 1 ? "" : "s"} of ${a.unmatched.map((n) => `“${n}”`).join(", ")}`);
  }
  if (t.coauthors) parts.push(t.coauthors);   // ("2 ORCIDs added from the co-author table": authorblock.js takenNote)
  return parts.join(", ").replace(/^./, (c) => c.toUpperCase());
}

// Times for people: "today at 13:42", "yesterday at 9:05", "on 12 November at 16:20"
const clock = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function dayLabel(t) {
  const d = new Date(t * 1000), now = new Date();
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
}
function when(t) {
  if (!t) return "";
  const day = dayLabel(t);
  return `${day === "Today" || day === "Yesterday" ? day.toLowerCase() : `on ${day}`} at ${clock(t)}`;
}
// The Compare dialogs' choice: the differences as tracked changes or the two versions side by side
const compareViewChoice = (beside) => `<p class="cmp-view-label">Show the differences</p>
      <label class="radio"><input type="radio" name="cmp-view" value="tracked" ${beside ? "" : "checked"}> As tracked changes: accept or reject them as usual</label>
      <label class="radio"><input type="radio" name="cmp-view" value="beside" ${beside ? "checked" : ""}> Side by side: the older version on the left, the newer on the right, what differs lit up</label>`;
const stamp = (t) => { const d = new Date(t * 1000), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}`; };
// A yes-or-no question (History's panel and settings ask them): true for yes
const confirmBox = (title, text, yes = "OK") => openDialog({ title, body: `<p>${esc(text)}</p>`,
  buttons: [{ label: "Cancel", value: false }, { label: yes, value: true, primary: true }] }).then((v) => v === true);

// The Equation tab's structures ([label, icon, LaTeX, title]; #? is a box to fill in; ^ and _ put a
// superscript or subscript on the end) and symbols ([glyph, LaTeX, name], two rows)
// App colour themes (View ▸ Accent Colour): each accent's hue and saturation, its light and dark
// shades made from them (app.css's --accent tokens)
export const ACCENTS = { blue: ["Blue", 221, 64], graphite: ["Graphite", 220, 9], green: ["Green", 148, 48], purple: ["Purple", 266, 48],
  red: ["Red", 356, 60], orange: ["Orange", 26, 80], teal: ["Teal", 182, 60] };
// The themes' groups, as the gallery and the View tab's list name them (prose/themes.py GROUP_TITLES)
export const THEME_GROUPS = { prose: "prose", RStudio: "RStudio favourites", Crops: "Crops", Science: "Science" };
export function accentVars(key, dark) {
  const [, h, s] = ACCENTS[key] || ACCENTS.blue;
  const c = (l, a = 1, sat = s) => (a === 1 ? `hsl(${h} ${sat}% ${l}%)` : `hsl(${h} ${sat}% ${l}% / ${a})`);
  return dark
    ? { "--accent": c(70), "--accent-soft": c(24, 1, s * 0.5), "--accent-line": c(40, 1, s * 0.55), "--accent-ink": c(84), "--accent-strong": c(62),
      "--accent-veil": c(70, 0.22), "--accent-faint": c(70, 0.1), "--accent-half": c(70, 0.6) }
    : { "--accent": c(47), "--accent-soft": c(93, 1, Math.min(90, s + 20)), "--accent-line": c(84, 1, Math.min(90, s + 10)), "--accent-ink": c(32), "--accent-strong": c(51),
      "--accent-veil": c(47, 0.15), "--accent-faint": c(47, 0.07), "--accent-half": c(47, 0.55) };
}

// Document themes for the General template (Layout ▸ Theme): its fonts (the first this computer has)
// and look; a journal's template keeps its own
export const DOC_THEMES = {
  classic: { name: "Classic", fonts: {}, look: {} },
  modern: { name: "Modern", fonts: { all: ["Helvetica Neue", "Helvetica", "Arial", "Verdana"] }, look: { "h1-color": "#1f4e8c", "title-align": "left" } },
  report: { name: "Report", fonts: { normal: ["Georgia", "Cambria", "Charter", "Times New Roman"], heads: ["Helvetica Neue", "Helvetica", "Arial"] },
    look: { "h1-color": "#0b6e6e", "title-align": "left", "caption-font": "Helvetica Neue" } },
  elegant: { name: "Elegant", fonts: { all: ["Palatino", "Book Antiqua", "Garamond", "Baskerville", "Georgia"] }, look: { "title-bold": false, "h3-italic": false } },
  minimal: { name: "Minimal", fonts: { all: ["Charter", "Georgia", "Cambria", "Times New Roman"] }, look: { "title-align": "left", "title-bold": false } },
};

// A colour lightened to read on a dark page (a heading colour)
function lighten(hex, by = 0.5) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const ch = (shift) => Math.round(((n >> shift) & 255) + (255 - ((n >> shift) & 255)) * by);
  return `rgb(${ch(16)}, ${ch(8)}, ${ch(0)})`;
}

// Find's formatting: [value, label]; "!bold" is "not bold" (search.js formatOf)
// References ▸ Export References: the files it can write (refexport.py), what reads each, and how
const REF_FORMATS = [
  { key: "bib", ext: "bib", label: "BibTeX", for: "Zotero, Paperpile, Mendeley, JabRef and LaTeX",
    how: "In Zotero: File ▸ Import…. In Paperpile: Add Papers ▸ Upload. In Mendeley: File ▸ Import Library ▸ BibTeX." },
  { key: "ris", ext: "ris", label: "RIS", for: "EndNote, Zotero, Mendeley, Paperpile and most others",
    how: "In EndNote: File ▸ Import ▸ File…, Import Option “Reference Manager (RIS)”. In Zotero: File ▸ Import…. In Mendeley: File ▸ Import Library ▸ RIS." },
  { key: "json", ext: "json", label: "CSL JSON", for: "Zotero, and tools that format citations with CSL: every detail, as prose keeps them",
    how: "In Zotero: File ▸ Import…." },
];
const FIND_FORMATS = [["", "Any formatting"], ["bold", "Bold"], ["italic", "Italic"], ["underline", "Underline"], ["superscript", "Superscript"],
  ["subscript", "Subscript"], ["highlight", "Highlighted"], ["smallcaps", "Small caps"], ["strikethrough", "Strikethrough"],
  ["!bold", "Not bold"], ["!italic", "Not italic"], ["!highlight", "Not highlighted"]];
const REPLACE_FORMATS = [["", "Formatting as found"], ["bold", "Bold"], ["italic", "Italic"], ["underline", "Underline"], ["superscript", "Superscript"],
  ["subscript", "Subscript"], ["highlight", "Highlighted"], ["!bold", "Not bold"], ["!italic", "Not italic"], ["!highlight", "No highlight"],
  ["plain", "No formatting"]];
const formatOf = (v) => {
  if (!v) return null;
  if (v === "plain") return { bold: false, italic: false, underline: false, superscript: false, subscript: false, highlight: false, smallcaps: false, strikethrough: false };
  return v.startsWith("!") ? { [v.slice(1)]: false } : { [v]: true };
};
const WILDCARD_HELP = "Use wildcards:\n?  one character\n*  any run of characters\n@  one or more of the one before\n{3}  {2,}  {1,3}  so many of the one before\n[abc]  [a-z]  one of these\n[!a-z]  one not of these\n<  >  the start and end of a word\n( )  a group: \\1 in Replace puts it back\n\\?  a ? itself\n^&  in Replace: what was found";

// Value from File: how R writes a values file (data.table, one name and number per row)
const VALUES_SNIPPET = `# The numbers the manuscript quotes, one per row
values.table <- data.table(NAME = c("n_trees", "p_chr1"),
                           VALUE = c(48, signif(3.2e-5, 2)))
fwrite(values.table, "./Results/values.csv")

# A table for the manuscript: written as it should print
fwrite(summary.table, "./Results/table_1.csv")`;

const MATH_STRUCTURES = [
  ["Fraction", "fraction", "\\frac{#?}{#?}", "A fraction (or type / in the equation)"],
  ["Superscript", "superscript", "^", "A superscript (or type ^)"],
  ["Subscript", "subscript", "_", "A subscript (or type _)"],
  ["Root", "root", "\\sqrt{#?}", "A square root"],
  ["Sum", "sum", "\\sum_{#?}^{#?}", "A sum with its limits"],
  ["Integral", "integral", "\\int_{#?}^{#?}", "An integral with its limits"],
  ["Brackets", "brackets", "\\left(#?\\right)", "Brackets that grow with what's inside"],
];
const MATH_SYMBOLS = [
  [["α", "\\alpha", "alpha"], ["β", "\\beta", "beta"], ["γ", "\\gamma", "gamma"], ["δ", "\\delta", "delta"], ["ε", "\\varepsilon", "epsilon"], ["θ", "\\theta", "theta"],
    ["λ", "\\lambda", "lambda"], ["μ", "\\mu", "mu"], ["π", "\\pi", "pi"], ["σ", "\\sigma", "sigma"], ["φ", "\\varphi", "phi"], ["ω", "\\omega", "omega"]],
  [["Δ", "\\Delta", "Delta"], ["Σ", "\\Sigma", "Sigma"], ["±", "\\pm", "plus or minus"], ["×", "\\times", "times"], ["≤", "\\le", "less than or equal to"],
    ["≥", "\\ge", "greater than or equal to"], ["≠", "\\ne", "not equal to"], ["≈", "\\approx", "approximately"], ["∞", "\\infty", "infinity"], ["→", "\\to", "arrow"],
    ["∂", "\\partial", "partial"], ["°", "^{\\circ}", "degree"]],
];

// A figure clicked is selected as a whole, but a moment later WebKit reports the browser's selection
// again (just around the figure), and ProseMirror would read that back as the legend's text selected
// (a range around a node that isn't atomic): Delete and typing would go to the legend, and the ribbon
// would leave the Picture tab. Still the figure: a range around it, or around all of its legend.
function figureStillSelected(state, $anchor, $head) {
  const sel = state.selection;
  if (!(sel instanceof NodeSelection) || sel.node.type !== N.figure) return null;
  const start = sel.from + 2, end = start + sel.node.firstChild.content.size;   // (the legend's text)
  const from = Math.min($anchor.pos, $head.pos), to = Math.max($anchor.pos, $head.pos);
  return from >= sel.from && to <= sel.to && from <= start && (to >= end || start === end) ? sel : null;
}

// The figure that is selected, or whose caption has the cursor: its position, or null
function selectedFigure(state) {
  const sel = state.selection;
  if (sel.node && sel.node.type === N.figure) return sel.from;
  const $f = sel.$from;
  for (let d = $f.depth; d > 0; d--) if ($f.node(d).type === N.figure) return $f.before(d);
  return null;
}

export class App {
  constructor() {
    this.docId = null;
    this.path = null;
    this.name = "Untitled";
    this.dirty = false;
    this.meta = {};
    this.settings = { journal: "nature", submission: false, styles: {} };
    this.references = [];
    this.pageCount = 0;
    this.rendering = false;
    this.renderAgain = false;
    this.inflight = null;
    this.lastRender = null;
  }

  // ---------------------------------------------------------------------------------------
  // 1. Starting up
  async start() {
    const started = Date.now();
    // (documents from the Finder sent while this is under way wait for it: openFromSystem)
    this.startingUp = new Promise((resolve) => { this.startedUp = resolve; });
    // (how long each document takes to open, in steps, for the log: openclock.js)
    this.openClock = new OpenClock((line) => call("log_error", line).catch(() => {}));
    this.info = await call("hello");
    // (updates: the status bar's note when one is ready, What's new after one: updates.js)
    this.updates = new Updates(this);
    this.together = new Together(this);
    this.sharing = new Sharing(this);   // (who else has it open, and their saves combined: sharing.js)
    this.updates.init();
    this.launchClock = this.info.launch ? { ...this.info.launch, started } : null;
    setFallbacks(this.info.fontFallbacks);
    this.prefs = this.info.prefs;
    macHelp.applyToPage(this.prefs);   // (the Mac's own predictions: off unless Settings turns them on)
    this.el = {
      ribbon: document.getElementById("ribbon"), nav: document.getElementById("nav"),
      scroller: document.getElementById("scroller"), page: document.getElementById("page"),
      editor: document.getElementById("editor"), comments: document.getElementById("comments"),
      preview: document.getElementById("preview"), status: document.getElementById("status"),
    };
    this.scroller = this.el.scroller;
    this.comments = new Comments(this, this.el.comments);
    installCardCopy(this.el.comments);   // (⌘C and Edit ▸ Copy: words selected in a comment's card, cardcopy.js)
    this.navigation = new Navigation(this.el.nav, this);
    this.preview = new Preview(this.el.preview, this);
    this.thesaurus = new ThesaurusPane(this, document.getElementById("thesaurus"));
    this.checkPane = new CheckPane(this, document.getElementById("check"));
    this.todoPane = new TodoPane(this);
    this.abbrevPane = new AbbrevPane(this, document.getElementById("abbrevpane"));
    this.refPane = new RefPane(this, document.getElementById("refpane"));
    this.archive = new ArchiveLink(this);   // (archive's libraries: citing, a document's references beside them: archivelink.js)
    this.refAudit = new RefAudit(this);   // (the citation audit: marks, the count, the export check: refaudit.js)
    // (AI agents, on by default: its ribbon tab, and the chat in a pane once opened; switched off in
    // Settings, nothing of it in the page and no call made)
    this.agentsPane = new AgentsPane(this, { call, confirm: confirmBox, choose: (q) => openDialog(q) });
    this.agentsShown = agentsOn(this.prefs);
    // (a citation's references in full on pointing at it, their DOIs to click: citepeek.js)
    this.citePeek = new CitePeek(this, this.scroller);
    this.printPreview = new PrintPreview(this);
    this.grammar = new Grammar(this);
    this.grammarPane = new GrammarPane(this, document.getElementById("grammar"));
    // (hold a key for its symbols; \mu typed in comments and dialogs' boxes: symbolkeys.js)
    installHoldMenu({ views: () => [this.view], on: () => this.prefs.holdMenu !== false, map: () => holdMap(this.prefs),
      codesOn: () => this.prefs.autocorrect !== false, codes: () => codeMap(this.prefs) });
    // Files dragged in from the Finder: a hint while they're over the window; dropped, they're
    // opened or placed (window.py gives dropFiles their paths)
    const files = (e) => !!e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files");
    document.addEventListener("dragover", (e) => {
      if (!files(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      this.dragAt = { x: e.clientX, y: e.clientY };
      document.body.classList.add("dropping");
    });
    document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
    document.addEventListener("drop", (e) => {
      if (files(e)) { e.preventDefault(); this.dragAt = { x: e.clientX, y: e.clientY }; }
      document.body.classList.remove("dropping");
    });
    this.ctx = {
      docId: () => this.docId,
      figureWidths: () => (this.info.journals[this.settings.journal] || {}).figure_widths_mm || {},
      figureJournal: () => this.info.journals[this.settings.journal] || {},
      selectNodeAt: (pos) => this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, pos))),
      replaceFigure: (pos) => this.replaceFigure(pos),
      toggleCrop: (pos) => this.toggleCrop(pos),
      setCrop: (pos, mode, values) => this.setCrop(pos, mode, values),
      measureCrop: (asset, page) => call("figure_crop", this.docId, asset, page || 1),
      refreshUI: () => this.refreshUI(),
      editMath: (pos) => this.editMath(pos),
      editCitation: (pos) => this.editCitation(pos),
      editXref: (pos) => this.editXref(pos),
      referenceTitle: (key) => this.referenceTitle(key),
      citeFallback: (keys) => this.citeFallback(keys),
      citeRef: (key) => this.references.find((r) => r.id === key),
      goTo: (pos) => this.goTo(pos),
      editAlt: (pos) => this.editAlt(pos),
      setPin: (pos, on) => this.setKeepHere(pos, on),
      setPosition: (pos, change) => this.setPosition(pos, change), editPosition: (pos) => this.editPosition(pos),   // (figureplace.js)
      numberedHeadings: () => this.numberedHeadings(),
      pageOf: (state, pos) => pageAt(state, pos),
      abbreviationList: () => abbreviationList(this.view.state.doc, this.abbrevDefs()),
      showLineCite: (pos) => this.showLineCite(pos),
      // (the Supplementary Information and its data files: supplement.js)
      supplementOwnFile: () => this.supplementToOwnFile(),
      removeSupplement: () => this.removeSupplementPart(),
      openSupplementFile: () => this.openSupplementFile(),
      openPaper: (pos) => this.openPaperAt(pos), chapterSettings: (pos) => this.chapterSettingsAt(pos), unlinkChapter: (pos) => this.unlinkChapterAt(pos),
      supplementBringIn: () => this.supplementBringIn(),
      openDataFile: (pos) => this.dataFileAction("open", pos),
      replaceDataFile: (pos) => this.dataFileAction("replace", pos),
      showDataFile: (pos) => this.dataFileAction("finder", pos),
      // (the author block under the title, made from Document Info: authorblock.js)
      authorInfo: () => authorApp.authorInfo(this), openAuthorInfo: (focus) => this.documentInfo({ focus }), layoutSoon: () => this.layoutSoon(),
      flash: (text, ms) => this.flash(text, ms),
      // (the CRediT block in the Author contributions, made from the ticked roles: creditblock.js)
      creditInfo: () => creditApp.creditInfo(this), setCredit: (next) => creditApp.commitCredit(this, next),
      creditToText: (pos) => creditApp.creditToText(this, pos),
    };
    // (the blocks' Copy menus put HTML and text on the clipboard by prose itself where it can: copymenu.js)
    setNativeCopy((text, html) => call("copy_text", text, html));
    // (⌘ pressed for a click, or still down from ⌘C: cmdchord.js)
    this.chord = installChord(IS_MAC);
    this.view = new EditorView(this.el.editor, {
      state: this.createState(emptyDoc()),
      nodeViews: nodeViews(this.ctx),
      dispatchTransaction: this.whileTogether(recordChanges((tr) => this.baseDispatch(tr), () => this.author(),
        () => this.flash("That change couldn't be tracked, so it was made without Track Changes", 9000))),
      // (the Mac's spelling underlines; Windows and Linux use Harper's instead: grammar.js)
      // (writingsuggestions off: macOS's inline predictions ask its spelling service for
      // candidates at every key, and wait for it when it's slow; a manuscript has no use for them.
      // Settings ▸ the Mac's writing help turns them back on: machelp.js)
      attributes: () => ({ spellcheck: !IS_MAC || this.prefs?.spelling === false ? "false" : "true", lang: this.spellingLanguage(), writingsuggestions: macHelp.suggestionsValue(this.prefs) }),
      handleDOMEvents: { focus: () => { this.refreshUI(); return false; }, mousedown: (view, event) => this.pressOnXref(view, event),
        paste: (view) => this.pasteWhereClicked(view),
        // (a copy or cut: the HTML other apps read made ready for Word, colour and all: copyword.js)
        copy: (view, event) => copiedForWord(view, event, IS_MAC), cut: (view, event) => copiedForWord(view, event, IS_MAC) },
      handleClick: (view, pos, event) => this.clickSentence(view, pos, event),
      // (a click on a cross-reference: to what it refers to, a figure's panel flashed: clickXref, panelrefs.js)
      handleClickOn: (view, pos, node, nodePos, event) => node.type === N.xref && this.clickXref(nodePos, event),
      // (plain text with LaTeX in it, $x^2$ or $$…$$: equations; otherwise the editor's own way)
      clipboardTextParser: (text, $context) => ($context.parent.type.spec.code ? null : textWithMath(text, schema)),
      // (a figure clicked: WebKit moves the browser's selection into its legend a moment later)
      createSelectionBetween: (view, $anchor, $head) => figureStillSelected(view.state, $anchor, $head),
      // (and not in the moment between the last save and leaving what's written together: writetogether.js hold)
      editable: () => (this.prefs?.view?.markup || "all") !== "original" && !this.live?.still,
      // Pasting: Word's, Google Docs' and web pages' HTML made prose's (paste.js), pictures as figures
      transformPastedHTML: (html) => this.tidyPaste(html),
      transformPasted: (slice) => this.freshIds(slice),
      handlePaste: (view, event) => this.handlePaste(event),
      // (files from the Finder: dropFiles places them; text from another app: as a paste)
      handleDrop: (view, event) => {
        if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length) { event.preventDefault(); return true; }
        setTimeout(() => this.afterDrop(), 0);
        return false;
      },
    });
    this.sheetDrag = new SheetFigureDrag(this, (a) => this.figurePicture(a));   // (Print Layout: a figure dragged to another place: figuredrag.js)
    // (a button's name, shortcut and what it does when the pointer rests on it: labapp's web/tips.js,
    // its look in tips.css; Settings ▸ Buttons)
    this.tips = installTips(document, { enabled: () => !this.prefs || this.prefs.buttonTips !== false, keys: keyLabel });
    installSearchKey(this);   // (command search, ⇧⌘P: commandsearch.js)
    this.ribbon = new Ribbon(this.el.ribbon, this.ribbonTabs(), {
      waits: (action) => commandWaits(this, action),
      tells: (action) => (action === "trackToggle" ? this.together.trackSays(isSuggestChangesEnabled(this.view.state)) : ""),
      compact: () => this.prefs.ribbonCompact !== false,   // (View ▸ Compact Ribbon, the default)
      menu: (items, x, y) => this.contextMenu.show(items, x, y),
      state: () => this.view.state,
    });
    // (on: the agent programs looked for at once, in the background in Python: the window never waits)
    if (this.agentsShown) this.agentsPane.start();
    this.watchInput();
    this.beside = new PagesBeside(this);   // (Pages Beside: the divider, the pane's width, the pages kept in step: beside.js)
    this.minibar = new MiniBar(this);
    this.applyTheme();
    try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if ((this.prefs.theme || "system") === "system") this.applyTheme(); }); } catch { /* an old web view */ }
    this.applyView();
    this.buildMenus();
    this.contextMenu = new ContextMenu(this);
    window.addEventListener("resize", () => this.windowResized());
    this.scroller.addEventListener("scroll", () => this.onScroll(), { passive: true });
    // (a pinch or ⌘-scroll over the page zooms it, about the spot under the fingers: zoom.js)
    stopWindowZoom();
    watchZoomGestures(this.scroller, { zoom: () => this.zoomNow() * (this.liveZoom ? this.liveZoom.k : 1), by: (f, x, y) => this.zoomBy(f, x, y), end: () => this.endZoom() });
    setInterval(() => this.checkFigures(), 4000);
    const params = new URLSearchParams(location.search);
    if (!params.get("selftest")) this.scheduleRecoveryChecks();   // (set first: they run even if what follows fails)
    // The self-test runs with a fresh settings folder each time: it signs its changes without asking
    if (!this.prefs.user_name && params.get("selftest")) this.prefs = { ...this.prefs, user_name: "Self-test" };
    if (!this.prefs.user_name) await this.askName();
    // (an id of this prose's own on what you write: your comments stay yours to edit if you change your name)
    if (!this.prefs.user_id) { const user_id = `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`; this.prefs = { ...this.prefs, user_id }; call("prefs_set", { user_id }).catch(() => {}); }
    // Documents double-clicked in the Finder that started prose: asked for first, so the first opens
    // straight away, with no blank document made and typeset before it (a window opened for
    // something of its own asks after, as before)
    const own = ["open", "import", "latex", "job", "compare", "sample", "new"].some((k) => params.get(k));
    let launched = [];
    if (this.info.windows && !own) { try { launched = await call("launch_documents"); } catch { launched = []; } }
    if (params.get("open")) {
      await this.openPath(params.get("open"));
    } else if (params.get("import")) {
      await this.newDocument(true);
      await this.importWord(params.get("import"));
    } else if (params.get("latex")) {   // (a LaTeX manuscript opened in a window of its own: latexio.js)
      await this.newDocument(true);
      await openLatex(this, params.get("latex"));
    } else if (params.get("job")) {   // (a document made for this window: the Response to Reviewers)
      await this.newDocument(true);
      let job = null;
      try { job = await call("window_job_take", params.get("job")); } catch { job = null; }
      if (job) { const old = this.docId; this.loadResult(job, true); if (old && old !== job.docId) call("close_document", old).catch(() => {}); }
    } else if (params.get("compare")) {
      await this.newDocument(true);
      let job = null;
      try { job = await call("compare_take", params.get("compare")); } catch { job = null; }
      if (job) this.showComparison(job);
    } else if (params.get("sample")) {   // (Help ▸ Sample Document in another window)
      await this.newDocument(true);
      await this.sampleDocument();
    } else if (launched.length) {
      await this.openFromSystem(launched, true);
      if (!this.docId) await this.newDocument(true);   // (none of them could be opened: a blank one)
    } else {
      await this.newDocument(true);
      if (params.get("new")) await this.newDocument();   // (File ▸ New in another window: which journal)
    }
    // Ready for documents from the Finder: those that started prose come to the first window to
    // ask (here if it's blank, the rest in windows of their own)
    if (this.info.windows && own) {
      try { const docs = await call("launch_documents"); if (docs.length) await this.openFromSystem(docs, true); } catch { /* none */ }
    }
    this.startedUp();
    this.besideHint();   // (the first time Pages Beside is shown: how it works, where the other views are)
    // The first time prose opens: the sample document, to look around in (Help ▸ Sample Document
    // brings it back)
    if (!this.prefs.sample_shown && !params.get("selftest") && this.isBlank() && (this.info.firstWindow ?? true)) {
      try { this.prefs = await call("prefs_set", { sample_shown: true }); } catch { /* shown all the same */ }
      await this.sampleDocument();
    }
    document.body.classList.add("ready");
    setInterval(() => this.recoveryTick(), 1000);
    this.sharing.start();
    setInterval(() => this.together.tick(), 1000);
    if (!params.get("selftest")) this.recoveryRecheck();
    // (History's news kept for this window: its one notice that it's on now, given at prose's start
    // in the background, api.history_start; a long import's progress. Asked now and once more a
    // little later: the windows are told when there's more, but one still opening may miss it)
    if (!params.get("selftest")) { this.takeHistoryNotices(); setTimeout(() => this.takeHistoryNotices(), 6000); }
    this.backupFollow();   // (File ▸ Restore from Backup… once signed in to GitHub for backups)
  }

  createState(doc) {
    return EditorState.create({
      schema, doc,
      plugins: [
        searchPlugin(),
        addAnchorPlugin(),   // (where figures being added go, held while they're read in: addplace.js)
        // (the author block made from Document Info: typing or Backspace over it offers Document Info, before the keys: authorblock.js)
        authorBlockPlugin(() => authorApp.offerInfo(this)),
        // (`code` and $x^2$ as you type, before the other typing rules: mdtyping.js)
        ...markdownTypingPlugins({ on: () => this.prefs.mdTyping !== false, told: (kind) => this.mdTypingTold(kind) }),
        // (LaTeX's typing habits, before the other rules too: latextyping.js; a defined term's uses following its definition: terms.js)
        latexTypingPlugin({ on: () => this.prefs.latexTyping !== false, told: (kind) => latexTold(this, kind), terms: () => termDefs(this), termNode,
          code: (name) => this.prefs.autocorrect !== false && Object.prototype.hasOwnProperty.call(codeMap(this.prefs), name) }),
        termsPlugin({ definitions: () => termDefs(this), unknown: (defs) => termsArrived(this, defs) }),
        inputRules({ rules: [
          // (``` and a space, or ```bash: a code box, as in Markdown)
          textblockTypeInputRule(/^```([A-Za-z0-9+#.-]*)\s$/, N.code_block, (m) => ({ lang: m[1] || "" })),
          exchangeRule(() => (this.grammar ? this.grammar.exchanges() : [])), ...autocorrectRules(() => this.prefs.autocorrect !== false, () => codeMap(this.prefs)), ...smartQuotes, emDash, ellipsis] }),
        // Typed figure references in the template's form, as you type and paste (figrefs.js)
        figrefsPlugin({ on: () => this.prefs.figrefs !== false, context: (doc) => contextFor(doc, this.journal()),
          notify: (res) => this.flash(`Pasted: ${describeFigrefs(res, formsOf(this.journal()))}`, 6000) }),
        // A linked reference (a figure's, table's, equation's…) edited where it stands, linked again by its new number (refedit.js)
        refEditPlugin({ context: (doc) => contextFor(doc, this.journal()), notify: (text) => this.flash(text, 7000) }),
        // Words typed after a bold panel letter or reference aren't bold (plaintyping.js)
        plainTypingPlugin(),
        // Deleting a figure or table the text refers to: asked first (lostrefs.js)
        figureGuardPlugin({ confirm: (tr, gone) => this.confirmItemDelete(tr, gone) }),
        // The journal's house style (P values, units, ranges…) as you type and paste (housestyle.js)
        houseStylePlugin({ on: () => this.prefs.houseStyle !== false || this.prefs.ordinals !== false, style: () => this.houseStyleNow(undefined, true) }),
        // A capital where a sentence really starts, as Word's AutoCorrect (capitals.js); the Mac's elsewhere turned away
        capitalsPlugin({ on: () => this.prefs.capitals !== false }),
        // Legends in the journal's way: panel letters as you type and paste, titles shown (legends.js)
        legendsPlugin({ on: () => this.prefs.houseStyle !== false, spec: () => this.journal().legends || null,
          tidy: (state, from, to) => this.tidyPastedLegend(state, from, to) }),
        // Live panel labels, a legend's prompts, labels the figure doesn't have marked (panels.js)
        panelsPlugin(),
        // Each section's later paragraphs marked, indented where the template indents them (parindent.js)
        parIndentPlugin(),
        // Words too long for a line (URLs, sequences, IDs) allowed to break, as on the pages (longwords.js)
        longWordsPlugin(),
        // (a panel's label flashed: a figure reference with letters just followed, panelrefs.js)
        flashPlugin(),
        // Species and gene names in italics as you type and paste (italics.js)
        italicsPlugin({ on: () => this.prefs.italicAuto !== false, lists: () => this.italicLists() }),
        // Abbreviations spelled out where they're first used; a definition typed offered to add (abbrev.js, abbrevpane.js)
        abbrevPlugin({ on: () => this.prefs.abbrevAuto !== false, definitions: () => this.abbrevDefs(), rules: () => this.journal().abbreviations || {},
          byChapter: () => numberingStyle.byChapter, offer: (d) => offerTyped(this, d) }),
        // Tab completes the word shown in grey (completion.js): before the keys, so its Tab comes first
        (this.completion ||= new Completion(this, { call })).plugin(),
        keymap(this.keys()),
        keymap(baseKeymap),
        history(),
        dropCursor({ color: "#2f6fd6" }),
        gapCursor(),
        tablesPlugin(() => doesByItself(this)),
        suggestChanges(),
        track.authorPlugin(() => this.author()),
        // (a comment typed over moves onto the new words; its words deleted, it's detached: anchors.js)
        commentAnchorsPlugin(),
        // (Print Layout: a figure printed on another page shown beside that page's sheet: awayfigs.js)
        pagesPlugin(() => this.layoutSoon(), {
          label: (id) => objectLabel(id, labels.nums || computeNumbers(this.view.state.doc), "fig").replace(/[\s|.:]+$/, ""),
          thumb: (a) => this.figurePicture(a),
          pick: (id) => this.sheetDrag.clicked(() => this.pickAway(id)), marks: () => this.breakMarks() }),
        jumpFlashPlugin(),   // (a click on Typeset Pages: what it went to, lit up for a moment: pagejump.js)
        headingNumbersPlugin(() => this.numberedHeadings()),
        structurePlugin(),
        // (the authors typed under the title greyed where the journal prints Document Info's: typedauthors.js)
        typedAuthorsPlugin(() => this.typedAuthorsOut()),
        supplementPlugin(),
        // (table notes' letters: tablenotes.js; tables linked to R's files locked: datalinks.js)
        tableNotesPlugin(),
        dataLinksPlugin(() => this.flash("This table follows its file: when R writes it again, it updates. Right-click ▸ Unlink from File to edit it by hand", 6000)),
        // (a dissertation's chapters from papers, read-only: chapters.js)
        chaptersPlugin(() => this.flash("This chapter follows its paper: Open Paper to edit it there (the chapter follows when you save it), or Unlink to edit it here", 7000)),
        // (the reference list under References: refs.js; a blank prose's way in: blankhint.js)
        refsPlugin((id) => this.refPane.goTo(id)),
        grammarPlugin(),
        blankHintPlugin(() => !this.path && !this.touched, { open: () => this.openPath(null) }),
        // (the title's words and characters under it while the cursor is in it: titlecount.js)
        titleCountPlugin(() => this.countLimits()),
        // (text left out, Format ▸ Leave Out: a % in the margin beside it: leaveout.js)
        leaveOutPlugin(),
        // (text in some versions only: the versions' names in the margin, greyed outside the one shown: versions.js)
        versions.versionsPlugin(),
      ],
    });
  }

  // Every change: update the panes, numbers and typeset pages
  baseDispatch(tr) {
    this.sharing?.join(tr);   // (part of a co-author's save going in place: its undo step)
    // (figure references' panel letters taken into them wherever the change touched: figrefs.js)
    if (tr.docChanged && !this.view.composing) absorbChanged(tr);
    const lean = pagesKey.getState(this.view.state).lean, marks = tr.getMeta(pagesKey);
    // (the marks moved: the line being worked on kept still; text changed by something other than typing: the
    // text at the window's top, as the change may be in the cursor's own line. Text put in the cursor's own
    // paragraph or after it moves nothing above: not measured, so typing costs nothing more)
    const hold = !tr.scrolledIntoView && (changedAbove(tr, this.view.state.selection) || (marks && (marks.starts || marks.mode || "marks" in marks))) ? this.holdStill(!tr.docChanged) : null;
    const state = this.view.state.apply(tr);
    this.view.updateState(state);
    if (tr.docChanged) authorApp.syncInfo(this, state);   // (Document Info as the history has it: an undo or redo of a change to it)
    if (tr.docChanged) this.comments?.follow(tr);   // (a change to a comment taken back or made again, by ⌘Z or ⇧⌘Z)
    if (tr.docChanged && !theirs(tr)) this.sharing?.follow(tr);   // (a combine taken back or done again: sharing.js)
    if (tr.docChanged) creditApp.syncCredit(this, state);   // (the CRediT ticks likewise: creditblock.js)
    keepPlace(this.view, this.scroller, tr.scrolledIntoView);   // (a moved figure opened or closed above the cursor: the text kept still, awayfigs.js)
    if (hold) hold(tr.mapping);
    // (a style changed, a theme chosen or the journal's fonts taken, or the change undone or redone:
    // the document's settings follow: docstyles.js)
    const changed = settingsOf(tr, this.settings);
    if (changed) {
      Object.assign(this.settings, changed);
      this.applyGeometry();
      this.scheduleRender(0);
      if (!tr.getMeta("noDirty")) this.markDirty();
      if ("journalNames" in changed) this.refreshBibliography(true);
    }
    // (references given new records: a repair, a mark, Use Mine, a co-author's details, or the Undo of
    // one: refsstep.js, refaudit.js)
    const refs = refsOf(tr);
    if (refs) {
      this.references = inSession(this) ? this.live.references(tr) : withRefs(this.references, refs);
      // (noDirty: a note that never prints, as your library keeps it: how a found DOI came, archivelink.js)
      if (!tr.getMeta("noDirty")) this.markDirty();
      this.scheduleRender(0);
      this.refreshBibliography(true);
      this.refreshCitationTexts?.(true);
    }
    if (tr.docChanged && !theirs(tr)) settingChoices.follow(this, tr);   // (a co-author's setting used, or yours again: settingchoice.js)
    if (this.ownMove(tr)) {   // (the ribbon follows these: ribbonctx.js; a comment's highlight goes with them: comments.js)
      this.movedSince = true;
      if (this.comments) this.comments.movedByYou = true;
    }
    if (tr.docChanged) {
      if (inSession(this) && !theirs(tr) && touches(tr, N.figure)) this.movedFigures = true;
      if (this.abbrevOffer) offerFollows(this, tr);   // ("Add as abbreviation?" stays with its definition, or goes: abbrevpane.js)
      if (this.inflight) this.inflight.push({ mapping: tr.mapping, lean });
      addChange(this.pageMap, tr.mapping);   // (the pages on screen: their places carried through the change)
      if (!tr.getMeta("noDirty")) { this.markDirty(); this.touched = true; }
      // (a reply, a comment resolved: no word or mark of the text is any different, so nor are the pages)
      if (!tr.steps.every((step) => step instanceof CommentStep) || tr.before.content !== tr.doc.content) this.scheduleRender();
      this.docChangedSoon();
      this.bibliographySoon();
      this.grammar?.soon();
      if (this.sideBySide) this.sideBySideSoon();   // (a change accepted from the menus while Side by Side shows)
      this.live?.soon();   // (to the others: livesession.js)
    }
    this.refreshUI();
  }

  rawDispatch(tr) { this.baseDispatch(tr); }

  // The text's place on screen now, to put it back after a change (holdplace.js); null inside
  // keepStill, whose own hold covers it. byCursor: by the cursor's line when it's in the window
  holdStill(byCursor = true) {
    return this.stillHeld ? null : holdPlace(this.view, this.scroller, () => pagesKey.getState(this.view.state).lean, byCursor);
  }

  // Something that lays the text out again (the pages back from Typst, sheets padded out), the line
  // being worked on kept where it is on screen
  keepStill(run) {
    const hold = this.holdStill(), was = this.stillHeld;
    this.stillHeld = true;
    try { return run(); } finally { this.stillHeld = was; if (hold) hold(); }
  }

  // (the Mac's menu bar asks for this when a window comes to the front: _labapp/mac/menu.py)
  syncMenus() { this.syncMenuChecks(); this.historyMenusFollow(); }

  docChangedSoon() {
    clearTimeout(this.docTimer);
    if (this.settings.response) { clearTimeout(this.snapTimer); this.snapTimer = setTimeout(() => this.pushManuscriptSnapshot(), 1500); }
    this.docTimer = setTimeout(() => {
      this.docTimer = null;   // (none waiting: the self-test's sign that the lists and numbers are current)
      // (each item's number remembered: a reference whose item is then deleted keeps it, numbering.js)
      const nums = computeNumbers(this.view.state.doc);
      rememberNumbers(nums);
      // (figures came or went: their mentions linked, figrefs.js)
      if (this.figureSet(nums) !== this.figuresSeen) { this.figuresSeen = this.figureSet(nums); this.linkFigureRefs("figures"); }
      this.keepStill(() => { labels.refresh(nums); tocs.refresh(); });
      this.navigation.update(this.view.state.doc);
      this.updateStatus();
      if (this.checkPane) this.checkPane.soon();
      this.abbrevPane?.soon();
    }, 60);
  }

  // The placed figures' ids, as one string: what tells the link pass that figures came or went
  figureSet(nums) { return [...nums.fig.keys(), "|", ...nums.sfig.keys(), "|", ...nums.efig.keys()].join(" "); }

  // Figure references link themselves (figrefs.js linkPass; lostrefs.js tidyReferences): every
  // mention of a placed figure linked; on open, also the references to deleted figures prose can
  // settle pointed. One undo step, said briefly. Not with Format ▸ Figure References Follow the
  // Template off. when: "open", "figures" (figures came or went), "pictures" (a paste's arrived)
  linkFigureRefs(when) {
    if (this.prefs.figrefs === false || this.view.composing) return null;
    // (writing together: whoever brought the figure or took it out links its mentions)
    if (when === "figures" && inSession(this) && !this.movedFigures) return null;
    this.movedFigures = false;
    const ctx = contextFor(this.view.state.doc, this.journal());
    const res = when === "open" ? tidyReferences(this.view.state, ctx) : linkPass(this.view.state, ctx);
    if (!res) return null;
    // (opening changes nothing to save: the same is done each time it opens)
    if (when === "open") res.tr.setMeta("noDirty", true);
    this.view.dispatch(res.tr.setMeta("onlyIfThere", true));
    const said = when === "open" ? describeTidy(res, computeNumbers(this.view.state.doc)) : `${res.linked} figure mention${res.linked === 1 ? "" : "s"} linked to ${res.linked === 1 ? "its figure" : "their figures"}`;
    if (said) this.flash(`${said.charAt(0).toUpperCase()}${said.slice(1)} (⌘Z puts ${res.linked + (res.bare || 0) + (res.settled || []).length === 1 ? "it" : "them"} back)`, 6000);
    return res;
  }

  refreshUI() {
    if (searchKey.getState(this.view.state)?.query) this.updateFindInfo();
    if (this.uiFrame) return;
    this.uiFrame = setTimeout(() => {   // (a timer, not an animation frame: hidden windows skip those)
      this.uiFrame = null;
      this.followSelection();
      this.ribbon.refresh(this.view.state);
      if (this.minibar && this.minibar.shown) {
        if (this.view.state.selection.empty) this.minibar.hide("empty"); else this.minibar.refresh(this.view.state);
      }
      this.comments.render();
      this.updateStatus();
      this.syncMenuChecks();
    }, 16);
  }

  // The ribbon following the selection (ribbonctx.js). Only your own moves count: a click in the
  // text (not a right-click: the menu opens there) or the arrow keys, not typing, Go To or Find.
  watchInput() {
    const NAV = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Tab"]);
    const note = (kind) => { this.inputAt = { kind, t: performance.now() }; };
    document.addEventListener("mousedown", (e) => {
      const inside = !!this.view && this.view.dom.contains(e.target);
      note(!inside ? "other" : e.button === 0 && !e.ctrlKey ? "click" : "menu");
      this.cancelXrefFollow();   // (a reference clicked a moment ago isn't followed: a double-click, or another click)
      if (e.button === 0 && !e.ctrlKey && this.view && blankClick(e.target, this.view.dom)) this.clickedBlank();
    }, true);
    document.addEventListener("keydown", (e) => {
      if (!["Shift", "Meta", "Control", "Alt", "CapsLock"].includes(e.key)) this.cancelXrefFollow();
      const inside = !!this.view && this.view.dom.contains(e.target);
      const nav = NAV.has(e.key) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a");
      note(!inside ? "other" : nav ? "key" : "type");
    }, true);
  }

  ownMove(tr) {
    if (!tr.selectionSet || tr.docChanged) return false;
    const a = this.inputAt;
    if (!a || (a.kind !== "click" && a.kind !== "key")) return false;
    return !!tr.getMeta("pointer") || performance.now() - a.t < 700;
  }

  followSelection() {
    this.ribbon.auto = this.prefs?.ribbonAuto !== false;
    const moved = !!this.movedSince;
    this.movedSince = false;
    this.ribbon.follow(selectionContext(this.view.state, this.author()), moved);
  }

  // After inserting a figure, table or equation: its tab, as in Word (Home when you click away);
  // after a comment's card is clicked: Review (comments.js goTo)
  showObjectTab(id) {
    this.movedSince = false;
    this.ribbon.auto = this.prefs?.ribbonAuto !== false;
    const ctx = selectionContext(this.view.state, this.author());
    if (ctx.show.includes(id) || !OBJECT_TABS.includes(id)) this.ribbon.follow({ ...ctx, want: id }, true);
  }

  // A click on the empty page or round it (ribbonctx.js blankClick): Home, and no comment's
  // highlight left on (comments.js)
  clickedBlank() {
    this.ribbon.auto = this.prefs?.ribbonAuto !== false;
    this.ribbon.blank();
    this.comments.movedByYou = true;
    this.refreshUI();
  }

  // View ▸ Switch Ribbon Tabs Automatically
  // View ▸ Compact Ribbon (the default): buttons with their names beside them, in two rows; off,
  // the full ribbon (big buttons, names under them)
  async toggleRibbonCompact() {
    const on = this.prefs.ribbonCompact === false;
    try { this.prefs = await call("prefs_set", { ribbonCompact: on }); } catch { this.prefs = { ...this.prefs, ribbonCompact: on }; }
    this.ribbon.select(this.ribbon.current, "auto");
    this.refreshUI();
  }

  async toggleRibbonAuto() {
    const on = this.prefs.ribbonAuto === false;
    try { this.prefs = await call("prefs_set", { ribbonAuto: on }); } catch { this.prefs = { ...this.prefs, ribbonAuto: on }; }
    this.ribbon.auto = on;
    this.refreshUI();
    this.flash(on ? "The ribbon switches to the tab for what you select, and back when you click away"
      : "The ribbon stays on the tab you choose; tabs for figures, tables and equations still appear (View ▸ Switch Ribbon Tabs Automatically turns switching back on)", 7000);
  }

  // The objects' tabs act on the selected figure (or the one whose legend has the cursor), the
  // selected equation, the comment the cursor is in
  onFigure(fn) {
    const pos = selectedFigure(this.view.state);
    return pos == null ? this.flash("Click a figure first") : fn(pos);
  }

  onEquation(fn) {
    const node = this.view.state.selection.node;
    return node && (node.type === N.math_inline || node.type === N.math_display) ? fn(this.view.state.selection.from) : this.flash("Click an equation first");
  }

  onComment(fn) {
    const id = this.comments.activeAt(this.view.state);
    return id ? fn(id) : this.flash("Click in the commented text first");
  }

  // Review ▸ Delete Outdated (commentclear.js): the comments whose text was deleted and the resolved
  // ones, asked first with how many of each; one ⌘Z puts them back. With to-dos marked done among
  // them, a tick box keeps those (remembered: prefs.keepDoneTodos), the question following it
  async deleteOutdated() {
    const found = this.comments.outdated(), keeping = keepDoneTodos(found, this.comments.threads);
    if (!found.deleted.length && !found.resolved.length) return this.flash("No outdated comments: none is resolved, and none has had its text deleted");
    const asks = keeping.kept.length > 0, idsOf = (f) => [...f.deleted, ...f.resolved];
    const say = (f) => `${outdatedQuestion(f)}${idsOf(f).length ? ` Their replies go with them. ${keyLabel("⌘Z")} puts them back.` : ""}`;
    const keep = asks && this.prefs.keepDoneTodos !== false;
    const got = await openDialog({ title: "Delete Outdated Comments",
      body: `<p class="outdated-ask">${esc(say(keep ? keeping : found))}</p>${asks ? `<label class="check"><input type="checkbox" class="outdated-keep" ${keep ? "checked" : ""}> Keep to-dos marked done</label>` : ""}`,
      buttons: [{ label: "Cancel", value: null }, { label: "Delete", primary: true, value: (dlg) => ({ keep: !!dlg.querySelector(".outdated-keep")?.checked }) }],
      validate: (v) => (v.keep && !idsOf(keeping).length ? "Untick the box to delete the to-dos marked done." : null),
      onOpen: (dlg) => {
        const box = dlg.querySelector(".outdated-keep"), yes = dlg.querySelector(".dialog-buttons .primary");
        if (!box) return;
        const follow = () => {
          dlg.querySelector(".outdated-ask").textContent = say(box.checked ? keeping : found);
          yes.disabled = box.checked && !idsOf(keeping).length;
          dlg.querySelector(".dialog-error").hidden = true;
        };
        box.onchange = follow;
        follow();
        box.focus();
      } });
    if (!got) return null;
    if (asks && got.keep !== keep) {
      this.prefs = { ...this.prefs, keepDoneTodos: got.keep };
      call("prefs_set", { keepDoneTodos: got.keep }).then((p) => { this.prefs = p; }).catch(() => {});
    }
    const ids = idsOf(got.keep ? keeping : found);
    this.comments.clear(ids, true);
    this.view.focus();
    return this.flash(`${ids.length} comment${ids.length === 1 ? "" : "s"} deleted (${keyLabel("⌘Z")} puts ${ids.length === 1 ? "it" : "them"} back)`);
  }

  // Review ▸ Reply: the comment's reply box (comments shown if they were hidden)
  async replyToComment() {
    const id = this.comments.activeAt(this.view.state);
    if (!id) return this.flash("Click in the commented text first");
    if (!this.prefs.view.comments) await this.setView({ comments: true });
    this.comments.active = id;
    this.comments.render();
    setTimeout(() => this.comments.el.querySelector(`.comment-card[data-id="${CSS.escape(id)}"] textarea`)?.focus(), 30);
    return null;
  }

  // References ▸ Go to Reference: the selected citation's entry in the list under References (or in
  // the References pane), each of its references in turn on clicking again
  goToReference() {
    const sel = this.view.state.selection;
    if (!sel.node || sel.node.type !== N.citation) return this.flash("Click a citation first");
    const keys = sel.node.attrs.keys || [];
    if (!keys.length) return null;
    const i = this.refTurn && this.refTurn.pos === sel.from ? (this.refTurn.i + 1) % keys.length : 0;
    this.refTurn = { pos: sel.from, i };
    const key = CSS.escape(keys[i]);
    let el = this.view.dom.querySelector(`.ref-list .ref-entry[data-id="${key}"]`);
    if (!el) {
      if (!this.refPane.visible) this.run("refsPane");
      el = this.refPane.el.querySelector(`li[data-id="${key}"]`);
    }
    if (!el) return this.flash(`${keys[i]} isn't in your libraries (References ▸ Sources)`);
    el.scrollIntoView({ block: "center" });
    el.classList.add("ref-flash");
    setTimeout(() => el.classList.remove("ref-flash"), 1600);
    return null;
  }

  // The Equation tab's Inline and Numbered (commands.equationKind). A numbered equation that was
  // cross-referenced says so: in the text it has no number for them to show.
  equationKind(pos, display) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || (display ? node.type === N.math_display : node.type === N.math_inline)) return;
    let refs = 0;
    if (!display && node.attrs.id) this.view.state.doc.descendants((n) => { if (n.type === N.xref && n.attrs.target === node.attrs.id) refs++; return true; });
    if (!cmd.equationKind(pos, display)(this.view.state, this.view.dispatch)) {
      this.flash(display ? "An equation here can't have a line of its own" : "Couldn't put the equation in the text");
      return;
    }
    if (refs) this.flash(`The equation was cross-referenced ${refs === 1 ? "once" : `${refs} times`}: in the text it has no number for them to show (⌘Z puts it back)`, 7000);
  }

  // The Equation tab's structures and symbols: added at the end of the selected equation, in its
  // editor (to fill in, or move)
  addToEquation(latex) {
    return this.onEquation((pos) => this.editMath(pos, latex));
  }

  author() { return this.prefs.user_name || "Unknown author"; }
  // (whose comments are yours to edit: comments.js, commentedit.js isMine)
  me() { return { name: this.prefs.user_name || "", id: this.prefs.user_id || "" }; }

  async askName() {
    const name = await ask("Your name", "Shown on your comments and tracked changes", "", "e.g. Sam Rivera");
    if (name && name.trim()) this.prefs = await call("prefs_set", { user_name: name.trim() });
  }

  markDirty() {
    this.editRev = (this.editRev || 0) + 1;   // (the next recovery copy is due)
    if (!this.dirty) { this.dirty = true; this.updateTitle(); }
  }

  updateTitle() {
    document.title = `${this.name}${this.dirty ? " (edited)" : ""} — prose`;
    // (writing together: closing asks, saved or not, as leaving saves and hands on)
    call("set_window", this.name, this.dirty || !!inSession(this), this.path || null, this.docId || null).catch(() => {});
    this.agentsPane?.follow();   // (the AI agents pane, if it's open: the document's folder, or "save it first")
  }

  // ---------------------------------------------------------------------------------------
  // 2. Keyboard: Word's shortcuts
  keys() {
    const run = (name) => () => { this.run(name); return true; };
    const listEnter = splitListItem(N.list_item);
    return {
      "Mod-b": cmd.format.bold, "Mod-i": cmd.format.italic, "Mod-u": cmd.format.underline,
      "Mod-Shift-x": cmd.format.strike,
      // (Word's: bigger and smaller text, Small Caps, All Caps, character formatting off)
      "Mod->": run("growFont"), "Mod-Shift-.": run("growFont"), "Mod-<": run("shrinkFont"), "Mod-Shift-,": run("shrinkFont"),
      "Mod-Shift-k": cmd.format.smallcaps, "Mod-Shift-a": cmd.format.caps, "Ctrl-Space": cmd.clearFormatting,
      "Mod-Alt-p": run("printPreview"),
      "Mod-;": run("nextIssue"), "Mod-:": run("prevIssue"), "Mod-Shift-;": run("prevIssue"),
      "Mod-Shift-=": cmd.format.superscript, "Mod-+": cmd.format.superscript, "Mod-=": cmd.format.subscript,
      "Mod-Alt-1": cmd.styles[2].run, "Mod-Alt-2": cmd.styles[3].run, "Mod-Alt-3": cmd.styles[4].run,
      "Mod-Shift-n": cmd.styles[0].run, "Mod-Shift-l": cmd.lists.bullets,
      "Mod-Shift-e": run("trackToggle"), "Mod-Alt-a": run("newComment"), "Mod-Alt-f": run("insertFootnote"),
      // (the equation: ⌃= on a Mac; Alt+= elsewhere, as in Word, since Ctrl+= is subscript there)
      "Mod-Enter": run("insertPageBreak"), [IS_MAC ? "Ctrl-=" : "Alt-="]: run("inlineEquationBox"), "Mod-k": run("insertLink"),
      // (a selected figure, table or numbered equation moved up or down the page: movefigure.js;
      // in text these keys stay the cursor's)
      "Alt-ArrowUp": (state, dispatch) => state.selection instanceof NodeSelection && moveItem(-1)(state, dispatch),
      "Alt-ArrowDown": (state, dispatch) => state.selection instanceof NodeSelection && moveItem(1)(state, dispatch),
      "Mod-z": this.takeBack(undo), "Mod-Shift-z": this.takeBack(redo), "Mod-y": this.takeBack(redo),
      "Shift-Enter": chainCommands(exitCode, (state, dispatch) => {
        if (dispatch) dispatch(state.tr.replaceSelectionWith(N.hard_break.create()).scrollIntoView());
        return true;
      }),
      "Enter": listEnter,
      "Shift-F3": run("cycleCase"), "Mod-Shift-c": run("copyFormat"), "Mod-Shift-v": run("pasteFormat"),
      "Mod-l": chainCommands(insertPanelLabel(false), run("alignLeft")), "Mod-Alt-l": (state, dispatch) => insertPanelLabel(true)(state, dispatch) || this.panelKeyHint(state), "Mod-e": run("alignCenter"), "Mod-r": run("alignRight"), "Mod-j": run("alignJustify"),
      "Shift-F7": run("thesaurus"),
      // (the AI agents pane, only while Settings ▸ AI agents is on; off, the keys are as they were)
      "Mod-Alt-i": () => (agentsOn(this.prefs) ? run(AGENTS_ACTION)() : false),
      // Straight after AutoCorrect, a smart quote or a figure reference, Backspace puts back what was typed
      // (a selected panel label: taken out, shown faintly, Use Automatic to put it back: legendlabels.js)
      "Backspace": chainCommands(undoPanels, removeSelectedLabel, undoFigref, undoHouse, undoCapital, undoLegend, undoAbbrev, undoItalics, undoInputRule, undoMove, tableNoteBackspace, peelPanels, editRef),
      "Delete": removeSelectedLabel,
      "Tab": (state, dispatch) => (isInTable(state) ? goToNextCell(1)(state, dispatch) : sinkListItem(N.list_item)(state, dispatch) || true),
      "Shift-Tab": (state, dispatch) => (isInTable(state) ? goToNextCell(-1)(state, dispatch) : liftListItem(N.list_item)(state, dispatch) || true),
      "Mod-s": run("save"), "Mod-Shift-s": run("saveAs"), "Mod-o": run("open"), "Mod-n": run("new"),
      // (History: ⌥⌘S Save Checkpoint…, ⇧⌘H History…; ⌥⌘H is the Mac's Hide Others)
      "Mod-Alt-s": run("saveCheckpoint"), "Mod-Shift-h": run("history"),
      "Mod-f": run("find"), "Mod-g": run("findNext"), "Mod-Shift-g": run("findPrevious"), "Ctrl-h": run("replace"),
      // (Leave Out, and again to put it back: leaveout.js)
      "Mod-/": run("leaveOut"),
    };
  }

  // ---------------------------------------------------------------------------------------
  // 3. Commands, by name (ribbon, menus and keys all come here)
  run(name) {
    const why = commandWaits(this, name);
    if (why) { this.flash(why, 8000); return null; }
    const reads = !showingOnly() && commandReads(this, name);   // (the document's settings, for whoever didn't start writing together: to read)
    if (reads) return showOnly(reads, () => this.run(name));
    const v = this.view, st = () => v.state, d = (c) => { c(st(), v.dispatch); v.focus(); };
    const styleBy = (id) => cmd.styles.find((s) => s.id === id).run;
    const actions = {
      new: () => this.newDocument(), open: () => this.openPath(null), save: () => this.save(false), saveAs: () => this.save(true),
      rename: () => this.rename(), recover: () => this.offerRecovery(null, true),
      history: () => this.openHistory(), saveCheckpoint: () => this.saveCheckpoint(),
      combineCopy: () => this.historyCombineCopy(), exportWithHistory: () => this.exportWithHistory(), restoreBackup: () => this.restoreFromBackup(),
      historySettings: () => this.openHistorySettings(),
      importWord: () => this.importWord(), exportPdf: () => this.exportAs("pdf"), exportWord: () => this.exportAs("docx"),
      exportLatex: () => this.exportAs("latex"), exportReferenceFile: () => this.exportReferenceFile(), undo: () => d(this.takeBack(undo)), redo: () => d(this.takeBack(redo)),
      bold: () => d(cmd.format.bold), italic: () => d(cmd.format.italic), underline: () => d(cmd.format.underline),
      strike: () => d(cmd.format.strike), superscript: () => d(cmd.format.superscript), subscript: () => d(cmd.format.subscript),
      clearFormatting: () => d(cmd.clearFormatting),
      // (Format ▸ Leave Out, ⌘/ again puts it back; Put Back In: leaveout.js)
      leaveOut: () => this.leaveOutNow("toggle"), putBackIn: () => this.leaveOutNow("putBack"),
      styleNormal: () => d(styleBy("normal")), styleTitle: () => d(styleBy("title")), styleH1: () => d(styleBy("h1")),
      styleH2: () => d(styleBy("h2")), styleH3: () => d(styleBy("h3")), styleQuote: () => d(styleBy("quote")),
      bullets: () => d(cmd.lists.bullets), numbers: () => d(cmd.lists.numbers), indent: () => d(cmd.lists.indent), outdent: () => d(cmd.lists.outdent),
      insertPicture: () => this.insertPicture(), insertTable: () => { d(cmd.insertTable(3, 3)); this.showObjectTab("table"); }, cropPicture: () => this.cropPicture(),
      insertEquation: async () => { d(cmd.insertMathInline("x")); await this.editMath(v.state.selection.from); this.showObjectTab("equation"); },
      // (⌃=: a small box at the cursor, inlinemath.js; where an equation can't go in a line, the dialog)
      inlineEquationBox: () => openInlineEquationBox(this) || actions.insertEquation(),
      insertEquationBlock: async () => { d(cmd.insertMathDisplay("x = y")); await this.editMath(v.state.selection.from); this.showObjectTab("equation"); },
      insertFootnote: () => d(cmd.insertFootnote), insertPageBreak: () => d(cmd.insertPageBreak),
      insertLandscape: () => d(cmd.insertLandscape), insertAbstract: () => d(cmd.insertAbstract),
      insertSupplement: () => this.insertSupplementPart(), insertDataFile: () => this.insertDataFiles(),
      removeSupplement: () => this.removeSupplementPart(), supplementOwnFile: () => this.supplementToOwnFile(), supplementBringIn: () => this.supplementBringIn(),
      insertLink: () => this.insertLink(), insertCitation: () => this.insertCitation(), insertXref: () => this.insertXref(),
      linkPaperpile: () => this.linkPaperpile(), syncLibraries: () => this.syncLibraries(), insertSymbol: () => this.insertSymbol(),
      archiveFolder: () => this.archive.tieDialog(), sharedLibrary: () => this.archive.sharedLibrary(), publishedVersions: () => this.archive.publishedDialog(),
      cycleCase: () => d(cycleCase), formatPainter: () => this.formatPainter(false), copyFormat: () => this.copyFormat(),
      pasteFormat: () => this.pasteFormat(),
      ...Object.fromEntries(CASES.map(([k]) => [`case_${k}`, () => d(changeCase(k))])),
      tableRow: () => d(addRowAfter), tableColumn: () => d(addColumnAfter), tableDeleteRow: () => d(deleteRow),
      tableDeleteColumn: () => d(deleteColumn), tableMerge: () => d(mergeCells), tableSplit: () => d(splitCell),
      tableHeader: () => d(toggleHeaderRow),
      tableRowAbove: () => d(addRowBefore), tableColumnLeft: () => d(addColumnBefore), tableDelete: () => d(cmd.deleteTableFigure),
      tableNote: () => d(insertTableNote), insertLinkedTable: () => this.insertLinkedTable(), insertLinkedValue: () => this.insertLinkedValue(),
      insertPaperChapter: () => this.insertPaperChapter(), addByDoi: () => this.addByDoi(), checkReferences: () => this.checkReferences(),
      insertCodeBox: () => d(cmd.insertCodeBox), codeLanguage: () => this.codeLanguage(), removeCodeBox: () => d(cmd.removeCodeBox),
      coverLetter: () => this.coverLetter(), yourDetails: () => this.yourDetails(), letterReviewers: () => this.letterReviewers(),
      annotatedPdf: () => this.importAnnotatedPdf(),
      speciesGenes: () => this.speciesGenesDialog(), toggleItalics: () => this.toggleItalics(),
      themeLight: () => this.setTheme({ theme: "light" }), themeDark: () => this.setTheme({ theme: "dark" }), themeSystem: () => this.setTheme({ theme: "system" }),
      togglePageWhite: () => this.setTheme({ pageWhite: !this.prefs.pageWhite }),
      ...Object.fromEntries(GLASS_LEVELS.map(([k]) => [`glass_${k}`, () => this.setTheme({ glass: k })])),   // (View ▸ Glass: glass.js)
      wholeFont: () => this.wholeFontDialog(), journalFont: () => this.useJournalFont(),
      ...Object.fromEntries(Object.keys(ACCENTS).map((k) => [`accent_${k}`, () => this.setTheme({ accent: k })])),
      ...Object.fromEntries(Object.keys(MARK_COLOURS).map((k) => [`commentColour_${k}`, () => this.setMarkColour("comment", k)])),
      ...Object.fromEntries(Object.keys(MARK_COLOURS).map((k) => [`findColour_${k}`, () => this.setMarkColour("find", k)])),
      ...Object.fromEntries(Object.keys(DOC_THEMES).map((k) => [`docTheme_${k}`, () => this.setDocTheme(k)])),
      tableUnlink: () => { const t = cmd.tableAt(st()); if (t) this.unlinkTableAt(t.pos); }, linkedUpdateNow: () => this.checkLinkedData(true),
      pictureToDrawing: () => this.onFigure((p) => this.setCrop(p, "auto")), pictureWhole: () => this.onFigure((p) => this.setCrop(p, "whole")),
      pictureReplace: () => this.onFigure((p) => this.replaceFigure(p)), picturePage: () => this.onFigure((p) => this.chooseFigurePage(p)),
      pictureAlt: () => this.onFigure((p) => this.editAlt(p)),
      moveItemUp: () => this.moveItem(-1), moveItemDown: () => this.moveItem(1),
      keepHere: () => { const at = movableAt(this.view.state); if (at) this.setKeepHere(at.pos, !at.node.attrs.pin); },
      ...Object.fromEntries(Object.entries({ Auto: { where: "auto" }, Top: { where: "top" }, Bottom: { where: "bottom" }, Here: { where: "here" },
        AnyColumn: { col: "" }, Left: { col: "left" }, Right: { col: "right" }, AnyPage: { page: null } })
        .map(([k, change]) => [`figure${k}`, () => this.onFigure((p) => this.setPosition(p, change))])),
      figurePage: () => this.onFigure((p) => this.editPosition(p)),
      editEquation: () => this.onEquation((p) => this.editMath(p)),
      equationInline: () => this.onEquation((p) => this.equationKind(p, false)), equationNumbered: () => this.onEquation((p) => this.equationKind(p, true)),
      editCitationSel: () => { const s = v.state.selection; return s.node?.type === N.citation ? this.editCitation(s.from) : this.flash("Click a citation first"); },
      goToReference: () => this.goToReference(),
      commentReply: () => this.replyToComment(), commentResolve: () => this.onComment((id) => this.comments.resolveFromMenu(id)),
      commentDelete: () => this.onComment((id) => this.comments.remove(id)), commentsOutdated: () => this.deleteOutdated(),
      // (the comment whose card is chosen, onto the words selected: anchors.js)
      commentAttach: () => (this.comments.active ? this.comments.attach(this.comments.active) : this.flash("Click the comment's card first, then select the words to attach it to")),
      toggleRibbonAuto: () => this.toggleRibbonAuto(),
      toggleRibbonCompact: () => this.toggleRibbonCompact(),
      // (writing together: one switch for both)
      trackToggle: () => (inSession(this)?.toggleTrack ? this.live.toggleTrack() : d(toggleSuggestChanges)), accept: () => d(track.acceptAt), reject: () => d(track.rejectAt),
      acceptAll: () => d(track.acceptAll), rejectAll: () => d(track.rejectAll),
      prevChange: () => d(track.goToSuggestion(-1)), nextChange: () => d(track.goToSuggestion(1)),
      newComment: () => this.comments.add(),
      newTodo: () => this.comments.addTodo(), todoList: () => this.todoPane.toggle(),
      insertIndexEntry: () => indexEntryDialog(this), insertIndex: () => d(cmd.toggleToc("index")),
      // (each a toggle: lit while the document has one, clicked again to take it out)
      insertToc: () => d(cmd.toggleToc("contents")), insertListFigures: () => d(cmd.toggleToc("figures")),
      insertListTables: () => d(cmd.toggleToc("tables")), insertListAbbreviations: () => d(cmd.toggleToc("abbreviations")),
      abbreviations: () => { for (const p of [this.checkPane, this.refPane, this.grammarPane]) if (p.visible) p.close(); this.abbrevPane.toggle(); },
      abbreviationsList: () => this.abbreviationsDialog(),
      // (defined terms: the pane's other tab, and Insert ▸ Defined Term…, termspane.js)
      definedTerms: () => { for (const p of [this.checkPane, this.refPane, this.grammarPane]) if (p.visible) p.close(); this.abbrevPane.toggle("terms"); },
      insertTerm: () => insertTerm(this),
      lineRefToResponse: () => this.lineRefToResponse("lines"), quoteInResponse: () => this.lineRefToResponse("quote"),
      combine: () => this.combineFiles(), googleCopy: () => this.copyForGoogleDocs(), googleSend: () => this.sendToGoogle(),
      googleFetch: () => this.fetchFromGoogle(), googleSetup: () => this.googleSetup(),
      updateLineNumbers: () => this.refreshLineNumbers(true), toggleLineCopy: () => this.toggleLineCopy(),
      refsPane: () => { if (this.checkPane.visible) this.checkPane.close(); if (this.grammarPane.visible) this.grammarPane.close(); this.refPane.toggle(); },
      citeViewJournal: () => this.setCiteView("journal"), citeViewAuthorYear: () => this.setCiteView("author-year"),
      toggleGrammarLive: () => this.grammar.setLive(!this.grammar.prefs().live), grammarThorough: () => this.grammar.thorough(),
      grammarPane: () => this.grammarPane.toggle(), nextIssue: () => this.grammar.step(1), prevIssue: () => this.grammar.step(-1),
      grammarRules: () => this.grammar.rulesDialog(), grammarDictionary: () => this.grammar.dictionaryDialog(),
      grammarLanguageTool: () => this.grammar.ltDialog(), toggleSpelling: () => this.toggleSpelling(), toggleCompletion: () => this.completion.toggle(),
      spellingExchanges: () => this.grammar.exchangesDialog(),
      toggleCiteView: () => this.setCiteView(this.prefs.citeView === "author-year" ? "journal" : "author-year"),
      printPreview: () => this.printPreview.show(),
      toggleNumbering: () => this.toggleNumbering(), toggleFigrefs: () => this.toggleFigrefs(), toggleHouseStyle: () => this.toggleHouseStyle(), toggleOrdinals: () => this.toggleOrdinals(), keepPhrases: () => phrasesDialog(this),
      relabelFigures: () => this.relabelFigures(),
      replaceFigureFile: () => replaceFigureFile(this, selectedFigure(this.view.state)), linkMosaic: () => this.onFigure((p) => linkToMosaic(this, p)),
      reportProblem: () => this.reportProblem(),
      checkForUpdates: () => this.updates.checkNow(),
      citeProse: () => citeProse(),
      sampleDocument: () => this.sampleDocument(),
      highlight: () => this.applyHighlight(this.lastHighlight || "yellow"), noHighlight: () => this.applyHighlight(null),
      fontColor: () => this.applyFontColor(this.lastFontColor || "C00000"), autoColor: () => this.applyFontColor(null),
      ...Object.fromEntries(HIGHLIGHTS.map(([k]) => [`highlight_${k}`, () => this.applyHighlight(k)])),
      ...Object.fromEntries(FONT_COLORS.map(([hex]) => [`color_${hex}`, () => this.applyFontColor(hex)])),
      caps: () => d(cmd.format.caps), smallcaps: () => d(cmd.format.smallcaps),
      growFont: () => this.stepSize(1), shrinkFont: () => this.stepSize(-1), toggleMiniToolbar: () => this.toggleMiniToolbar(),
      panelLabel: () => d((s, dsp) => insertPanelLabel(false)(s, dsp) || this.panelKeyHint(s)), subPanelLabel: () => d((s, dsp) => insertPanelLabel(true)(s, dsp) || this.panelKeyHint(s)),
      alignLeft: () => this.align("left"), alignCenter: () => this.align("center"), alignRight: () => this.align("right"),
      alignJustify: () => this.align("justify"), toggleJustify: () => this.toggleJustify(), toggleHyphenate: () => this.toggleHyphenate(),
      wordCount: () => this.wordCountDialog(),
      markupAll: () => this.setView({ markup: "all" }), markupSimple: () => this.setView({ markup: "simple" }),
      markupNone: () => this.setView({ markup: "none" }), markupOriginal: () => this.setView({ markup: "original" }),
      reviewers: () => this.reviewersDialog(), compare: () => this.compareWith(), sideBySide: () => this.toggleSideBySide(), responseToReviewers: () => this.responseToReviewers(),
      thesaurus: () => this.thesaurus.toggle(),
      [AGENTS_ACTION]: () => this.agentsPane.toggle(),   // (these four do nothing while Settings ▸ AI agents is off)
      [AGENTS_ACTIONS.newConversation]: () => this.agentsPane.newConversation(),
      [AGENTS_ACTIONS.stop]: () => this.agentsPane.stop(),
      [AGENTS_ACTIONS.settings]: () => this.agentsPane.openSettings(),
      checkSubmission: () => { if (this.refPane.visible) this.refPane.close(); if (this.grammarPane.visible) this.grammarPane.close(); this.checkPane.toggle(); }, submissionPackage: () => this.submissionPackage(),
      viewPrint: () => this.setView({ layout: "print" }), viewBeside: () => this.setView({ layout: "beside" }),
      togglePages: () => this.togglePages(), toggleNav: () => this.setView({ navigation: !this.prefs.view.navigation }),
      toggleBreakMarks: () => this.setView({ breakMarks: !this.breakMarks() }),
      toggleComments: () => this.setView({ comments: !this.prefs.view.comments }),
      toggleOtherCursors: () => this.setView({ otherCursors: this.prefs.view.otherCursors === false }),   // (writing together: livecursors.js)
      zoomIn: () => this.zoomTo(stepZoom(this.zoomNow(), 1)), zoomOut: () => this.zoomTo(stepZoom(this.zoomNow(), -1)),
      zoomReset: () => this.zoomTo(1), zoomPageWidth: () => this.zoomFit("width"), zoomWholePage: () => this.zoomFit("page"),
      zoomDialog: () => this.zoomDialog(),
      find: () => this.openFind(), replace: () => this.openFind(true), findNext: () => this.findAgain(false), findPrevious: () => this.findAgain(true),
      statements: () => resubmit.statementsDialog(this), writeStatements: () => resubmit.writeStatementsNow(this),
      insertCredit: () => creditApp.insertCredit(this),
      submissionForm: () => resubmit.submissionForm(this), compareJournals: () => resubmit.compareJournalsDialog(this),
      coauthorEmails: () => coauthorEmails(this), copyLatex: () => copyAsLatex(this),
      commandSearch: () => commandSearch(this, (p) => call("prefs_set", p)),
      moveItems: () => resubmit.moveItems(this), figureFit: () => resubmit.figureFit(this),
      docInfo: () => this.documentInfo(), toggleSubmission: () => this.toggleSubmission(), journal: () => this.switchJournal(),
      findJournal: () => findJournal(this).then((k) => k && this.changeJournal(k)), downloadJournals: () => downloadAll(this),
      citationSources: () => this.citationSources(), preferences: () => this.citationSources(),
      themeSettings: () => this.citationSources({ focus: "theme" }),
    };
    if (/^live[A-Z]/.test(name)) return this.together.run(name);   // (Review ▸ Start Writing Together…: writetogether.js)
    if (name.startsWith("open:")) return this.openPath(name.slice(5));
    if (name.startsWith("theme_")) return this.setTheme({ theme: name.slice(6) });   // (View ▸ Theme: a theme by its id)
    if (name.startsWith("version:")) return versions.runVersion(this, name.slice(8));   // (View ▸ Version, Format ▸ Version: versions.js)
    const fn = actions[name];
    if (fn) return fn();
    console.warn("unknown command", name);
    return null;
  }

  // ⌘Z and ⇧⌘Z: while people write together, past what someone else has settled since (turns.js)
  takeBack(command) {
    const together = passingOver(command, () => this.view);
    return (state, dispatch) => {
      if (!inSession(this)) return command(state, dispatch);
      const did = together(state, dispatch);
      // (a table it leaves a cell short, with someone else's row or column in it: filled up now, as after their
      // change, by the starter: turns.js)
      if (did && dispatch && doesByItself(this) && tableShort(this.view.state)) this.view.dispatch(this.view.state.tr.setMeta("addToHistory", false));
      return did;
    };
  }

  // While people write together: a figure, a table or an equation put somewhere else waits, whichever way it's done
  // (keys, dragging, to the supplement), and so does a row or a column put into a table that's still a cell short
  // from what the other person did to it. An undo or a redo, and the others' own changes, aren't stopped
  whileTogether(dispatch) {
    const app = this;
    return function together(tr) {
      if (inSession(app) && !tr.getMeta("history$") && !tr.getMeta("collab$")) {
        if (movesObject(tr) && app.offNow("moving")) return;
        if (breaksTable(tr)) { app.flash("The table is being put right after what the other person did to it: try again in a moment"); return; }
      }
      dispatch.call(this, tr);
    };
  }

  // Something that waits while people write together (insession.js): said, and true
  offNow(kind) {
    const why = waits(this, kind);
    if (why) this.flash(why, 8000);
    return !!why;
  }

  // Whether a question or a menu is open, which has the place it was opened for in mind: someone else's
  // changes wait for it (livesession.js)
  asking() { return this.confirmingDelete || !!document.querySelector("dialog[open], .context-menu"); }

  // Leave Out (⌘/: the paragraph the cursor is in, or the selection; again, it's put back) and Put
  // Back In: leaveout.js. The first time, what it does, in a line
  leaveOutNow(how = "toggle") {
    const v = this.view;
    const was = leaveOutState(v.state);
    const done = leaveOutCommand(how)(v.state, v.dispatch);
    v.focus();
    if (!done) {
      this.flash(how === "putBack" || was === "out" ? "Nothing left out here to put back" : "Nothing here to leave out");
      return false;
    }
    if (was === "in" && how !== "putBack" && !this.prefs.leaveOutTold) {
      this.prefs.leaveOutTold = true;
      call("prefs_set", { leaveOutTold: true }).catch(() => {});
      this.flash(`Left out: it stays in your document but won't print or count. ${keyLabel("⌘/")} puts it back`, 7000);
    }
    return true;
  }

  // ---------------------------------------------------------------------------------------
  // 4. Documents: new, open, import, save
  async confirmDiscard() {
    if (inSession(this) && this.together.session) {
      if (!(await this.together.question("another", {}, "Leave"))) return false;
      if (!(await this.together.leave())) return false;
    }
    if (!this.dirty) return true;
    const choice = await askSave(this.name);
    if (choice === "save") return !!(await this.save(false));
    return choice === "discard";
  }

  // Windows: each document has its own. A window is blank while it has a new document nothing
  // has been typed in: New and Open use it, else open another window
  isBlank() {
    return !this.path && !this.dirty && !this.touched;
  }

  // Open somewhere else? A document open already comes to the front; otherwise a window of its
  // own, unless this one is blank. True when it's been opened elsewhere
  async elsewhere(path, kind) {
    if (!this.info.windows || this.singleWindow) return false;   // (singleWindow: the self-test's)
    if (kind === "open" && path) {
      try { if (await call("show_document", path)) return true; } catch { /* open it */ }
    }
    if (this.isBlank()) return false;
    try { const r = await call("open_window", path, kind); return !!(r && (r.opened || r.shown)); } catch { return false; }
  }

  // Documents from the Finder while prose runs: the first here if this window is blank, the rest
  // in windows of their own
  async openFromSystem(paths, starting = false) {
    // (sent while this window is still starting: after it, so the document it starts with isn't
    // opened over; a start that failed is waited for 30 seconds at most)
    if (!starting && this.startingUp) await Promise.race([this.startingUp, new Promise((r) => setTimeout(r, 30000))]);
    for (const p of paths) {
      if (/\.docx$/i.test(p)) await this.importWord(p);
      else if (isLatexPath(p)) await openLatex(this, p);
      else await this.openPath(p);
    }
  }

  async newDocument(force = false, here = false) {
    // File ▸ New: a window of its own, unless this one is blank
    if (!force && !here && this.info.windows && !this.singleWindow && !this.isBlank()) {
      try { const r = await call("open_window", null, "new"); if (r && r.opened) return; } catch { /* here, then */ }
    }
    if (!force && !(await this.confirmDiscard())) return;
    let journalKey = currentKey(this.prefs.last_journal, this.info.renamedJournals) || "nature";
    if (!force) {
      journalKey = await this.chooseJournal(journalKey, "New Document", "Create");
      if (!journalKey) return;
    }
    const old = this.docId;
    const { docId } = await call("new_document");
    if (old) call("close_document", old).catch(() => {});
    // A template with a starter (a house template) begins with its sections, as ordinary text
    let start = { doc: emptyDoc(), meta: {} };
    if (this.info.journals[journalKey] && this.info.journals[journalKey].starter) {
      try {
        const pd = await call("journal_starter", journalKey);
        if (pd) { const got = pandocToDoc(pd); start = { doc: got.doc, meta: got.meta || {} }; }
      } catch (e) { console.warn("starter:", e.message); }
    }
    this.load({ docId, path: null, name: "Untitled", doc: start.doc, meta: start.meta, settings: { journal: journalKey, submission: false, styles: {} },
      references: [], review: { comments: {} }, imported: {} });
    this.ensureBlocks();
    this.dirty = false;
    this.updateTitle();
  }

  // File ▸ Open (and the blank page's Open a Document…): a prose document, or a Word file, which
  // opens as a new prose document (the Word file left as it is; the first Save asks where)
  async openPath(path) {
    if (!path) {
      try { path = await call("choose_file", "document"); } catch (e) { return message("Couldn't open the document", e.message); }
      if (!path) return;
    }
    if (/\.docx$/i.test(path)) return this.importWord(path);
    if (isLatexPath(path)) return openLatex(this, path);   // (a .tex or an Overleaf zip: latexio.js)
    if (await this.elsewhere(path, "open")) return;
    if (!(await this.confirmDiscard())) return;
    const launch = this.launchClock;
    this.launchClock = null;   // (the document prose started with: timed from the launch)
    this.openClock.begin(String(path).split(/[\\/]/).pop().replace(/\.[^.]+$/, ""), launch, launch && launch.started);
    let res;
    try { res = await call("open_document", path); } catch (e) { return message("Couldn't open the document", e.message); }
    if (!res) return;
    this.openClock.mark("read");
    this.loadResult(res, false);
    // (an Export with History: the history it carries, taken in or offered)
    if (res.history) await this.historyOpened(res);
  }

  // The open document's file read again from disk into this window, as File ▸ Open reads it
  // (open_document, loadResult): the AI agents pane's Reopen from Disk, after an agent changed the
  // file. Unsaved changes here are the caller's to ask about first (agentspane.js reopen()): this
  // replaces what the window shows. True once the file's version is in
  async reopenFromDisk(path = this.path) {
    if (!path || this.offNow("reopen")) return false;
    this.openClock.begin(String(path).split(/[\\/]/).pop().replace(/\.[^.]+$/, ""));
    let res;
    try { res = await call("open_document", path); } catch (e) { await message("Couldn't open the document", e.message); return false; }
    if (!res) return false;
    this.openClock.mark("read");
    this.loadResult(res, false);
    return true;
  }

  async importWord(path = null) {
    if (!path) {
      try { path = await call("choose_file", "word"); } catch (e) { return message("Couldn't open the Word file", e.message); }
      if (!path) return null;
    }
    if (await this.elsewhere(path, "import")) return null;
    if (!(await this.confirmDiscard())) return null;
    let res, work = null;
    // (its text and pictures read in with progress past a second; Cancel leaves this window as it was: addfigs.js)
    try {
      const got = await slowWork(this, { label: "Opening", name: baseName(path), step: "Reading the text and pictures" }, () => call("import_word", path),
        (late) => { if (late && late.docId) call("close_document", late.docId).catch(() => {}); });
      if (got.cancelled) return null;
      ({ value: res, work } = got);
    } catch (e) { return message("Couldn't open the Word file", e.message); }
    if (!res) { if (work) work.close(); return null; }
    // (no open-time link pass: the conversion below links them and says how many it rewrote)
    this.importing = true;
    try { this.loadResult(res, true); } finally { this.importing = false; }
    work.finish(`Opened ${baseName(path)}`);
    // The authors typed under the title, read into Document Info (affiliations, ORCID iDs, emails);
    // the typed lines stay (Check and switching journals offer to take them out)
    // (a template with the author block made from Document Info: the typed lines read in once and the
    // block in their place, said with Undo; Document Info's from the Word file's own Author lines,
    // under the title as the block. The co-authors' filled-in details into Document Info: authorapp.js)
    const rows = this.meta["prose-coauthor-details"];
    delete this.meta["prose-coauthor-details"];
    const inText = authorsInText(this.journal());
    const authors = inText ? null : this.readImportedAuthors();
    if (authors) res.tidied = { ...(res.tidied || {}), authors };
    if (inText && (typedAuthors(this.view.state.doc) || (Array.isArray(this.meta.authors) && this.meta.authors.length))) authorApp.liveAuthors(this);
    this.ensureBlocks();
    if (Array.isArray(rows) && rows.length) {
      const note = authorApp.takeRows(this, rows, "the co-author table");
      if (note) res.tidied = { ...(res.tidied || {}), coauthors: note };
    }
    // Its figures and tables whose legends say they're supplementary ("Figure S1", "Extended Data
    // Fig. 1", "Supplementary Table 2") numbered as such, where no heading makes them so already
    const parts = legendParts(this.view.state);
    if (parts) this.view.dispatch(parts.setMeta("addToHistory", false));
    // Its typed figure references in the template's form, linked to the figures that came with it
    if (this.prefs.figrefs !== false) {
      const refs = convertFigrefs(this.view.state, contextFor(this.view.state.doc, this.journal()));
      if (refs) { this.view.dispatch(refs.tr); this.flash(`Imported: ${describeFigrefs(refs, formsOf(this.journal()))}`, 7000); }
    }
    // Its abbreviations defined in the text: listed in the Abbreviations pane to add (nothing taken in unasked)
    if (this.prefs.abbrevAuto !== false) {
      const n = typedDefinitions(this.view.state.doc, (short) => (this.abbrevDefs().get(short) || {}).long || null).length;
      if (n) {
        this.abbrevPane.open();
        setTimeout(() => this.flash(`Imported: ${n} abbreviation${n === 1 ? "" : "s"} typed out in the text. The Abbreviations pane lists ${n === 1 ? "it" : "them"}: Add spells ${n === 1 ? "it" : "each"} out wherever it's first used`, 9000), 7500);
      }
    }
    const bold = this.boldHeadings();
    if (bold.length) await this.offerHeadings(bold);
    if (res.paperpile && res.paperpile.links) await this.paperpileReport(res.paperpile, res.tidied);
    else if (res.tidied && (res.tidied.replies || res.tidied.emptyHeadings || res.tidied.authors || res.tidied.coauthors)) this.flash(tidiedNote(res.tidied), 9000);
    return res;
  }

  // A Word file's authors typed under the title, into Document Info when it has none: {authors,
  // orcids, emails, unmatched} or null
  readImportedAuthors() {
    if (this.journal().thesis || (Array.isArray(this.meta.authors) && this.meta.authors.length)) return null;
    const typed = typedAuthors(this.view.state.doc);
    if (!typed) return null;
    const read = parseAuthors(typed);
    if (!read.authors.length) return null;
    this.meta.authors = read.authors;
    if (read.affiliations.length) this.meta.affiliations = read.affiliations;
    this.scheduleRender(0);
    return { authors: read.authors.length, orcids: read.orcids, emails: read.emails, unmatched: read.unmatched };
  }

  // Paperpile's citations from Google Docs (paperpile.py): what became of them, the papers that
  // matched several library entries to choose between, and the ones not in the library
  async paperpileReport(report, tidied = null, again = false) {
    const body = document.createElement("div");
    body.className = "paperpile-report";
    const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
    const tidy = tidied && (tidied.replies || tidied.emptyHeadings || tidied.authors || tidied.coauthors) ? `<p class="note">${esc(tidiedNote(tidied))}.</p>` : "";
    if (!report.library) {
      body.innerHTML = `<p>This document has ${plural(report.links, "Paperpile citation")}, still as plain text: prose has no library to look the papers up in yet.</p>`
        + "<p>Paste your Paperpile BibTeX link in References ▸ Sources (Paperpile: Workflows and Integrations ▸ BibTeX export). prose then turns them into citations.</p>" + tidy;
      const go = await openDialog({ title: "Paperpile Citations", body, width: 520,
        buttons: [{ label: "Later", value: false }, { label: "Sources…", value: true, primary: true }] });
      if (!go) return null;
      await this.citationSources();
      return this.prefs.paperpile_url || (this.prefs.bib_files || []).length ? this.linkPaperpile() : null;
    }
    const left = report.links - report.converted;
    let html = `<p>${again ? `${plural(report.converted, "more citation")} ${report.converted === 1 ? "is" : "are"}` : `${report.converted} of ${plural(report.links, "Paperpile citation")} ${report.converted === 1 ? "is" : "are"}`} now prose citations: they renumber, follow the journal's style and make the reference list.`
      + `${left ? ` ${plural(left, "citation")} ${left === 1 ? "stays" : "stay"} as text for now.` : ""}</p>`;
    if (report.ambiguous.length) {
      html += "<h3>Which paper is it?</h3><p class=\"note\">These match more than one paper in your library. Each is shown in the sentence where it's cited.</p>";
      for (const g of report.ambiguous) {
        html += `<div class="pp-group"><div class="pp-label">${esc(g.label)} <span class="note">· ${plural(g.candidates.length, "paper")} in your library</span></div>`;
        g.codes.forEach((c, i) => {
          const options = g.candidates.map((x, j) => `<option value="${esc(x.id)}" ${j === i % g.candidates.length ? "selected" : ""}>${esc(x.title)}${x.journal ? ` — ${esc(x.journal)}` : ""}</option>`).join("");
          html += `<label class="pp-choice"><span class="pp-context">“…${esc(c.context.slice(-110))}”</span><select data-code="${esc(c.code)}">${options}<option value="">Leave as text</option></select></label>`;
        });
        html += "</div>";
      }
    }
    if (report.missing.length) {
      html += `<h3>Not in your library</h3><ul class="pp-missing">${report.missing.map((m) => `<li><b>${esc(m.label)}</b> <span class="note">“…${esc(m.context.slice(-80))}”</span></li>`).join("")}</ul>`
        + "<p class=\"note\">These stay as text. Add them in Paperpile, then choose References ▸ Link Paperpile Citations.</p>";
    }
    body.innerHTML = html + tidy;
    const buttons = report.ambiguous.length
      ? [{ label: "Later", value: null }, { label: "Link These", primary: true, value: (dlg) => Object.fromEntries([...dlg.querySelectorAll("select[data-code]")].map((s) => [s.dataset.code, s.value])) }]
      : [{ label: "OK", value: null, primary: true }];
    const choices = await openDialog({ title: "Paperpile Citations", body, width: 640, buttons });
    if (!choices) return null;
    let r;
    try { r = await call("paperpile_link", docToPandoc(this.view.state.doc, this.meta), choices); } catch (e) { return message("Couldn't link the citations", e.message); }
    const n = this.applyPaperpile(r);
    this.flash(`Linked ${n} more citation${n === 1 ? "" : "s"}`);
    return r;
  }

  // The Format Painter: click (once) or double-click (until Esc), then select text or click a
  // paragraph to give it the formatting where the selection was. ⇧⌘C / ⇧⌘V: the same by keys
  formatPainter(sticky) {
    if (this.painter && !sticky) return this.stopPainter();
    this.painter = { fmt: captureFormat(this.view.state), sticky };
    this.view.dom.classList.add("painting");
    if (!this.onPaintUp) {
      this.onPaintUp = () => setTimeout(() => {
        if (!this.painter) return;
        applyFormat(this.painter.fmt, this.view.state, this.view.dispatch);
        if (!this.painter.sticky) this.stopPainter();
      }, 10);
      this.onPaintKey = (e) => { if (e.key === "Escape" && this.painter) { e.preventDefault(); this.stopPainter(); } };
      this.view.dom.addEventListener("mouseup", this.onPaintUp);
      window.addEventListener("keydown", this.onPaintKey, true);
    }
    this.flash(sticky ? "Format Painter: select text or click paragraphs to paint them; Esc stops" : "Format Painter: select text, or click a paragraph");
    this.refreshUI();
    return null;
  }

  stopPainter() {
    this.painter = null;
    this.view.dom.classList.remove("painting");
    this.refreshUI();
    return null;
  }

  copyFormat() {
    this.copiedFormat = captureFormat(this.view.state);
    this.flash("Formatting copied: ⇧⌘V pastes it onto a selection or paragraph");
  }

  pasteFormat() {
    if (!this.copiedFormat) return this.flash("Copy some formatting first (⇧⌘C)");
    applyFormat(this.copiedFormat, this.view.state, this.view.dispatch);
    this.view.focus();
    return null;
  }

  // Insert ▸ Symbol: click one to put it at the cursor and the box closes, as Word's Symbol menu
  // does; the ones used lately come first, and the box searches by name
  async insertSymbol() {
    const named = new Map(SYMBOLS.flatMap(([, list]) => list));
    const recent = (this.prefs.recent_symbols || []).filter((c) => named.has(c)).slice(0, 14);
    const shown = (c) => (c === " " ? "nbsp" : c === " " ? "thin" : c);
    const groups = (recent.length ? [["Recently used", recent.map((c) => [c, named.get(c)])]] : []).concat(SYMBOLS);
    const body = document.createElement("div");
    body.className = "symbols";
    body.innerHTML = `<input type="search" class="sym-search" placeholder="Search: alpha, degree, plus minus…">`
      + groups.map(([g, list]) => `<div class="sym-group"><h3>${esc(g)}</h3><div class="sym-grid">${list.map(([c, n]) =>
        `<button class="sym" data-c="${esc(c)}" data-n="${esc(n.toLowerCase())}" title="${esc(n)}">${esc(shown(c))}</button>`).join("")}</div></div>`).join("")
      + `<p class="note">Typing shortcuts${this.prefs.autocorrect === false ? " (turned off in Settings)" : ""}: ${SHORTCUTS.map(([a, b]) => `${esc(a.trim())} ${esc(b.trim())}`).join(" · ")} · \\alpha, \\mu, \\pm, \\deg and other names. Backspace straight after one puts back what you typed.${this.prefs.holdMenu === false ? "" : " Or hold a key for its symbols: m µ, d °, a α, x ×, - – —, &lt; ≤ (Settings ▸ Symbol Shortcuts…)."}</p>`;
    const search = body.querySelector(".sym-search");
    search.addEventListener("input", () => {
      const q = search.value.trim().toLowerCase();
      for (const b of body.querySelectorAll(".sym")) b.hidden = !!q && !b.dataset.n.includes(q) && b.dataset.c !== q;
      for (const g of body.querySelectorAll(".sym-group")) g.hidden = ![...g.querySelectorAll(".sym")].some((b) => !b.hidden);
    });
    const onOpen = symbolPicks(body, (c) => {
      const { from, to } = this.view.state.selection;
      this.view.dispatch(this.view.state.tr.insertText(c, from, to).scrollIntoView());
      const list = [c, ...(this.prefs.recent_symbols || []).filter((x) => x !== c)].slice(0, 14);
      this.prefs.recent_symbols = list;
      call("prefs_set", { recent_symbols: list }).catch(() => {});
    }, () => search.focus());
    await openDialog({ title: "Symbol", body, width: 560, buttons: [{ label: "Close", value: null, primary: true }], onOpen });
    this.view.focus();
  }

  // References ▸ Sync Zotero and Paperpile (libsync.py): each library gets the papers it lacks;
  // nothing is removed. Papers for Zotero go straight in; those for Paperpile go into a file to
  // upload there (Paperpile takes papers only from a file)
  async syncLibraries() {
    let plan;
    try { plan = await call("library_compare"); } catch (e) { return message("Couldn't compare the libraries", e.message); }
    if (plan.zotero !== "connected") return message("Zotero isn't connected", "Open Zotero 7 or later, with Zotero ▸ Settings ▸ Advanced ▸ “Allow other applications on this computer to communicate with Zotero” turned on, then try again.");
    if (!plan.paperpile) return message("No Paperpile link yet", "Paste your Paperpile BibTeX link in References ▸ Sources first.");
    if (plan.paperpileError) return message("Couldn't read Paperpile", plan.paperpileError);
    const n = (k, one = "paper") => `${k} ${one}${k === 1 ? "" : "s"}`;
    const some = (list) => list.length ? `<ul class="sync-some">${list.map((x) => `<li>${esc(x.replace(/<[^>]+>/g, ""))}</li>`).join("")}</ul>` : "";
    const skipped = plan.skipped.length ? `<p class="note">Not copied: ${esc(plan.skipped.join(", "))} in Paperpile ${plan.skipped.length === 1 ? "has" : "have"} no title or DOI to match by. Add the details there and ${plan.skipped.length === 1 ? "it" : "they"}'ll sync next time.</p>` : "";
    if (!plan.toZotero && !plan.toPaperpile) return message("Already in step", `All ${n(plan.both)} are in both Zotero and Paperpile.`);
    const body = document.createElement("div");
    body.className = "sync-plan";
    body.innerHTML = `<p>${n(plan.both)} ${plan.both === 1 ? "is" : "are"} in both libraries.</p>`
      + (plan.toZotero ? `<h3>${n(plan.toZotero)} only in Paperpile: added to Zotero</h3><p class="note">Into <b>${esc(plan.target || "My Library")}</b> in Zotero. To keep them together, select a collection in Zotero before syncing.</p>${some(plan.someToZotero)}` : "")
      + (plan.toPaperpile ? `<h3>${n(plan.toPaperpile)} only in Zotero: a file for Paperpile</h3><p class="note">You'll choose where to save it. Then in Paperpile, choose Add Papers ▸ Upload and pick the file.</p>${some(plan.someToPaperpile)}` : "")
      + `<p class="note">Nothing is removed from either library. PDFs and notes aren't copied.</p>${skipped}`;
    const go = await openDialog({ title: "Sync Zotero and Paperpile", body, width: 620, buttons: [{ label: "Cancel", value: false }, { label: "Sync", value: true, primary: true }] });
    if (!go) return null;
    let job;
    try { job = await call("library_sync_start", null); } catch (e) { return message("Couldn't sync", e.message); }
    return job ? this.syncPanel(job) : null;
  }

  syncPanel(job) {
    return new Promise((resolve) => {
      const dlg = document.createElement("dialog");
      dlg.className = `prose-dialog export-panel${document.visibilityState === "visible" ? " animate" : ""}`;
      dlg.style.width = "520px";
      dlg.innerHTML = `<h2>Syncing Zotero and Paperpile…</h2><div class="export-bar"><div class="export-fill"></div></div>
        <p class="export-step">Starting…</p><div class="export-notes"></div><div class="dialog-buttons"><button class="export-cancel">Cancel</button></div>`;
      document.body.appendChild(dlg);
      dlg.showModal();
      const fill = dlg.querySelector(".export-fill"), step = dlg.querySelector(".export-step"), buttons = dlg.querySelector(".dialog-buttons");
      let finished = false;
      const close = (v) => { dlg.close(); dlg.remove(); resolve(v); };
      const cancel = async () => { if (finished) return; step.textContent = "Stopping after this batch…"; await call("export_cancel", job.job).catch(() => {}); };
      buttons.querySelector(".export-cancel").onclick = cancel;
      dlg.addEventListener("cancel", (e) => { e.preventDefault(); if (finished) close(null); else cancel(); });
      const tick = async () => {
        let st;
        try { st = await call("export_status", job.job); } catch (e) { st = { done: true, error: e.message }; }
        if (!st.done) {
          fill.style.width = `${Math.round((st.fraction || 0) * 100)}%`;
          step.textContent = st.step || "Working…";
          setTimeout(tick, 200);
          return;
        }
        finished = true;
        const r = st.result;
        dlg.classList.add(r ? "done" : "failed");
        fill.style.width = "100%";
        dlg.querySelector("h2").textContent = r ? "Zotero and Paperpile synced" : st.cancelled ? "Sync stopped" : "Couldn't sync";
        step.textContent = r ? "Done" : st.cancelled ? "Papers already added stay in Zotero." : (st.error || "");
        const notes = [];
        if (r) {
          if (job.toZotero) notes.push(`Added ${r.addedToZotero} of ${job.toZotero} papers to Zotero, in ${r.target || "My Library"}.`);
          if (r.failed.length) notes.push(`Zotero couldn't take ${r.failed.length}: ${r.failed.join(", ")}`);
          if (r.file) notes.push(`Saved ${r.toPaperpile} papers for Paperpile in ${r.file}. In Paperpile, choose Add Papers ▸ Upload and pick this file.`);
          notes.push("Nothing was removed from either library.");
        }
        dlg.querySelector(".export-notes").innerHTML = notes.map((t) => `<p>${esc(t)}</p>`).join("");
        buttons.innerHTML = (r && r.file ? `<button class="sync-reveal">${SHOW_IN}</button>` : "") + '<button class="primary sync-ok">OK</button>';
        if (r && r.file) buttons.querySelector(".sync-reveal").onclick = () => { call("reveal", r.file); close(r); };
        buttons.querySelector(".sync-ok").onclick = () => close(r);
        buttons.querySelector(".sync-ok").focus();
      };
      setTimeout(tick, 100);
    });
  }

  // References ▸ Link Paperpile Citations: again, after adding papers to the library
  async linkPaperpile() {
    let r;
    try { r = await call("paperpile_link", docToPandoc(this.view.state.doc, this.meta), {}); } catch (e) { return message("Couldn't link the citations", e.message); }
    if (!r.paperpile.links) return message("No Paperpile citations", "This document has no citations from Paperpile in Google Docs left to link.");
    this.applyPaperpile(r);
    return this.paperpileReport(r.paperpile, null, true);
  }

  // The document with Paperpile's citations made citations: one change (undoable), and the
  // references they cite added to the document's
  applyPaperpile(r) {
    if (!r || !r.pandoc || !r.paperpile.converted || this.offNow("whole")) return 0;
    const { doc } = pandocToDoc(r.pandoc);
    // (moved comments' "was:" notes kept: the document read back has its comments without them)
    const notes = Object.entries(this.comments.data().comments).filter(([, t]) => t.was);
    const tr = this.view.state.tr.replaceWith(0, this.view.state.doc.content.size, doc.content);
    for (const [id, t] of notes) noteWas(tr, id, t.was);
    this.rawDispatch(tr);
    this.addReferenceRecords(r.references || [], true);   // (the references they cite: the same Undo)
    return r.paperpile.converted;
  }

  loadResult(res, dirty) {
    if (res.journals) tookJournals(this, res.journals);   // (the document brought its journal to this computer)
    const old = this.docId;
    const { doc, meta, comments } = pandocToDoc(res.pandoc);
    this.openClock.mark("convert");
    this.load({ docId: res.docId, path: res.path, name: res.name, doc, meta, settings: res.settings || {},
      references: res.references || [], review: res.review, imported: comments });
    // (the file as opened: a save checks it hasn't changed since, from another computer or window)
    this.fileStamp = res.stamp || null;
    this.sharing.opened(res, old === res.docId);
    if (old && old !== res.docId) call("close_document", old).catch(() => {});
    this.dirty = dirty;
    // (author lines typed under the title, in a template that has them made from Document Info: read
    // in once, the block in their place, said with Undo: authorapp.js)
    // (a journal that prints them from Document Info in its own title block: ensureBlocks, once)
    if (!this.importing && authorsInText(this.journal())) authorApp.liveAuthors(this, "open");
    if (!this.importing) this.ensureBlocks();
    this.updateTitle();
    this.historyDraft = null;
    this.historyDraftFollow();   // (the draft that's open, when it isn't the first: the status bar)
  }

  // On opening: the author block under the title where the journal shows one (every journal but a
  // thesis or letter: authorblock.js), and the CRediT block in an empty Author contributions section
  // where the journal has it by default (creditblock.js). Out of the history; nothing to save. Once
  // for a document (settings.blocksPlaced, saved with it): a block taken out stays out when the
  // document is opened again (a switch of journal, Check and Insert put one back)
  ensureBlocks() {
    if (this.settings.role === "supplement" || this.comparison) return;
    if (this.settings.blocksPlaced) return;
    this.settings.blocksPlaced = true;
    const j = this.journal();
    if (authorBlockShown(j) && !authorsInText(j) && !findBlock(this.view.state.doc)) authorApp.liveAuthors(this, "open");
    creditApp.ensureCredit(this, "open");
  }

  // shared: the document as the person who started writing together has it open (livesession.js): nothing in
  // it put right here, which would be a change of this copy's own
  load({ docId, path, name, doc, meta, settings, references, review, imported, shared = false }) {
    this.live?.leave();   // (another document: no longer the one others are writing in)
    // (a journal id it was saved with that has changed since: its new one, journalids.js)
    settings = currentSettings(settings || {}, this.info.renamedJournals);
    this.closeSideBySide();   // (the side-by-side view of the document before this one)
    this.comparison = null;
    this.touched = false;
    if (docId !== this.docId) { this.fileStamp = null; this.sharing.base = null; this.sharing.reset(); this.sharing.draw(); }
    this.docId = docId;
    this.path = path;
    this.name = name || "Untitled";
    this.meta = meta || {};
    // (a journal of its author's own that isn't on this computer: said, since the pages then follow Nature's)
    if (settings.journal && String(settings.journal).startsWith("my_") && !this.info.journals[settings.journal]) {
      const missing = settings.journalName || "a journal its author added";
      setTimeout(() => message("This document's journal isn't on this computer",
        `It was written for ${missing}, a journal added by hand. Until it's here the pages follow Nature's layout. Ask its author for the journal's file (Layout ▸ Journal ▸ My Journals ▸ Export), then add it with My Journals ▸ Import.`), 400);
    }
    // (a journal from the library not on this computer yet: General's pages until it's fetched, the id kept: journalsearch.js)
    const wanted = settings.journal && !this.info.journals[settings.journal] && !String(settings.journal).startsWith("my_") ? String(settings.journal) : null;
    this.settings = { journal: this.info.journals[settings.journal] ? settings.journal : (wanted || settings.journalWanted ? "general" : "nature"), submission: !!settings.submission,
      styles: settings.styles || {}, font: documentFont(settings) || null, id: settings.id || null, numberedHeadings: settings.numberedHeadings ?? null,
      limits: settings.limits || null, raggedRight: !!settings.raggedRight, hyphenate: !!settings.hyphenate,
      // (whether Methods count in the main text, where Word Count's switch set it for this document: countRules)
      countMethods: typeof settings.countMethods === "boolean" ? settings.countMethods : null,
      // (journals' names in the reference list, full or abbreviated: null, the style's own way: refprep.py)
      journalNames: settings.journalNames === "full" || settings.journalNames === "abbreviated" ? settings.journalNames : null,
      // (citations side by side joined into one: false, kept separate in this document: citejoin.js)
      joinCitations: settings.joinCitations === false ? false : undefined,
      journalName: (this.info.journals[settings.journal] || {}).user || (this.info.journals[settings.journal] || {}).library ? this.info.journals[settings.journal].name : (wanted ? settings.journalName : undefined),
      journalVersion: settings.journalVersion || undefined, journalWanted: wanted || settings.journalWanted || undefined,
      // (a supplement in a file of its own: its manuscript, and that manuscript's items for its cross-references)
      role: settings.role || null, main: settings.main || null, mainItems: settings.mainItems || null, mainCites: settings.mainCites || null,
      abbreviations: settings.abbreviations || [],
      // (defined terms, as LaTeX's \newcommand: terms.js)
      terms: Array.isArray(settings.terms) ? settings.terms : [],
      // (house style kept as typed in one place: housekeep.js)
      houseKeep: settings.houseKeep || [],
      // (a manuscript's Response to Reviewers, and a response's manuscript and which copy its line numbers are in)
      response: settings.response || null, manuscript: settings.manuscript || null, lineCopy: settings.lineCopy || null,
      // (the Google Docs sent from it, newest first, and the newest as an earlier prose reads it: googledocs.js)
      googleDoc: settings.googleDoc || null, googleDocs: googleDocs.googleDocsOf(settings),
      // (the values file Value from File last used; linked files' paths from the document's folder)
      valuesFile: settings.valuesFile || null, linkedRel: settings.linkedRel || {},
      // (a manuscript's cover letter, and a letter's manuscript, journal and reviewers: letter.js)
      letter: settings.letter || null, forJournal: settings.forJournal || null, reviewers: settings.reviewers || null,
      // (the Submission Package's choices that differ from each journal's rules: package.js)
      package: settings.package || null,
      // (a General document's theme: its look, and the fonts it chose, in styles)
      docTheme: settings.docTheme || null, look: settings.look || null,
      // (Word copies with the author details for co-authors to fill in: Export as Word's choice)
      coauthorDetails: settings.coauthorDetails === true,
      // (the author and CRediT blocks put in on its first opening: a block taken out stays out, ensureBlocks)
      blocksPlaced: settings.blocksPlaced === true,
      // (its versions, each with its journal, and the one shown: versions.js)
      versions: settings.versions || null,
      // (a copy saved while writing together: of which document, and when: writetogether.js)
      copyOf: settings.copyOf || undefined };
    versions.loadVersions(this);
    if (this.settings.journalWanted) {   // (fetched from the library now, else a bar says it will be)
      const want = this.settings.journalWanted, forDoc = this.docId;
      setTimeout(() => { if (this.docId === forDoc && this.settings.journalWanted === want) documentJournal(this, want, this.settings.journalVersion); }, 0);
    }
    this.valueStamps = {};
    this.missingLinks = new Set();
    this.refHealth = null;
    // (species and genes you've put in italics yourself, learned once the document is open)
    clearTimeout(this.learnTimer);
    this.learnTimer = setTimeout(() => this.learnItalics(false), 3000);
    this.lineRev = null;
    numberingStyle.linked = this.settings.role === "supplement" ? (this.settings.mainItems || []) : [];
    this.linkStamp = null;
    this.recoveredRev = this.editRev;
    this.applyJournalStyle();
    this.applyThesis();
    // (two records under one key, from a file edited outside prose: copies alike kept once; copies that
    // differ kept as they are and asked about once it's open, exports stopping till then: merge check S2)
    const dupes = duplicateRecords(references || []);
    const twice = new Set(dupes.map((d) => d.id));
    const seenKeys = new Set();
    this.references = (references || []).filter((r) => !(r && r.id && !twice.has(r.id) && seenKeys.has(r.id)) && (!r || !r.id || seenKeys.add(r.id) || true));
    this.infoSeen = null;
    this.creditSeen = null;
    // (every author with an id of their own, which their ticked CRediT roles follow: credit.js; ticks
    // kept by place only, from before, read against the list as it is)
    if (Array.isArray(this.meta.authors)) {
      this.meta.authors = withAuthorIds(this.meta.authors);
      const roles = followAuthors(this.meta, []);
      if (roles) this.meta.statements = { ...(this.meta.statements || {}), contributions: roles };
    }
    this.view.updateState(this.createState(doc));
    if (shared) this.comments.fresh(); else this.comments.load(review, imported);
    // (an older document's panel letters after its figure references taken into them: nothing to save)
    const own = absorbRange(this.view.state.tr, 0, doc.content.size, null, { settled: true });
    if (own.docChanged && !shared) this.rawDispatch(own.setMeta("addToHistory", false).setMeta("noDirty", true).setMeta(suggestChangesKey, { skip: true }));
    if (!shared) termsLoaded(this);   // (each defined term's uses as its definition has them: termspane.js)
    this.openClock.mark("editor");
    this.lastRender = null;
    // (the numbers its references' items last had, as saved; kept apart from Document Info)
    resetXrefMemory(this.meta["prose-xref-numbers"], this.meta["prose-xref-gone"]);
    delete this.meta["prose-xref-numbers"];
    delete this.meta["prose-xref-gone"];
    const nums = computeNumbers(doc);
    rememberNumbers(nums);
    labels.refresh(nums);
    // (its figure mentions linked, and the references to deleted figures prose can settle pointed)
    this.figuresSeen = this.figureSet(nums);
    if (!this.importing && !shared) this.linkFigureRefs("open");
    this.openClock.mark("links");
    if (!shared) this.livenPanels();
    this.openClock.mark("panels");
    this.navigation.update(doc);
    this.applyGeometry();
    this.pageMap = null;
    this.view.dispatch(this.view.state.tr.setMeta(pagesKey, { starts: [], mode: this.pagesMode(), marks: this.breakMarks() }).setMeta("addToHistory", false));
    this.scheduleRender(0);
    this.refreshUI();
    this.scroller.scrollTop = 0;
    this.refAudit.reset(path);   // (what an import brings is audited as it arrives; an opened file's are not arrivals)
    this.refreshBibliography(true);
    this.refreshCitationTexts(true);
    if (!shared) this.joinNeighbourCitations("open");   // (citations side by side: one each, citejoin.js)
    if (path) this.archive.opened();   // (its references beside your archive libraries: archivelink.js)
    else this.archive.closed();
    this.grammar?.setDoc();
    this.openClock.shown();
    if (dupes.length) setTimeout(() => this.chooseDuplicateRecords(dupes), 600);
  }

  // Two different records under one key (a file edited outside prose: merge check S2): the record to keep
  // for each, chosen; the other copy taken out of this document (the file as it was until saved). why:
  // the words an export stopped with. True when chosen
  async chooseDuplicateRecords(dupes, why = "") {
    dupes = (dupes || []).filter((d) => !d.where);
    if (!dupes.length || typeof document === "undefined") return false;
    const yearOf = (r) => ((r.issued || {})["date-parts"] || [[]])[0][0] || "";
    const line = (r) => [refWho(r, r.id), yearOf(r), r.title, r["container-title"], r.volume, r.page, r.DOI].filter((x) => x !== undefined && x !== null && x !== "").join(" · ");
    const body = document.createElement("div");
    body.className = "dup-records";
    body.innerHTML = `<p>${esc(why || "This document holds two different records under one key, from a file edited outside prose: prose can't tell which one its citations mean, so exports stop until you choose.")}</p>
      ${dupes.map((d, i) => `<fieldset><legend>“${esc(d.id)}”</legend>${d.copies.map((c, j) => `<label class="radio"><input type="radio" name="dup-${i}" value="${j}"> ${esc(line(c))}</label>`).join("")}</fieldset>`).join("")}
      <p class="note">The other record is taken out of this document; Edit ▸ Undo doesn't bring it back, but the file stays as it was until you save.</p>`;
    const picked = await openDialog({ title: "Two Records Under One Key", body, width: 640,
      buttons: [{ label: "Decide Later", value: null }, { label: "Keep These", primary: true, value: (dlg) => dupes.map((_d, i) => Number(dlg.querySelector(`input[name="dup-${i}"]:checked`)?.value ?? -1)) }],
      validate: (v) => (v && v.some((x) => x < 0) ? "Choose the record to keep for each key" : null) });
    if (!picked) return false;
    const keep = new Map(dupes.map((d, i) => [d.id, d.copies[picked[i]]]));
    const done = new Set(), out = [];
    for (const r of this.references) {
      if (r && keep.has(r.id)) { if (!done.has(r.id)) { done.add(r.id); out.push(keep.get(r.id)); } } else out.push(r);
    }
    this.references = out;
    this.markDirty();
    this.refreshBibliography(true);
    this.refreshCitationTexts?.(true);
    this.refAudit.refreshSoon();
    this.refPane?.render?.();
    this.flash(`One record kept under ${[...keep.keys()].map((k) => `“${k}”`).join(", ")}: exports go ahead again`, 6000);
    return true;
  }

  // An export that can't go ahead (printedParts' error), said; two records under one key in this
  // document: the one to keep asked for. null, as Cancel
  exportStopped(parts, title = "Couldn't export") {
    if ((parts.dupes || []).some((d) => !d.where)) this.chooseDuplicateRecords(parts.dupes, parts.error);
    else message(title, parts.error);
    return null;
  }

  bibliographySoon() {
    clearTimeout(this.bibTimer);
    this.bibTimer = setTimeout(() => { this.refreshBibliography(false); this.refreshCitationTexts(false); }, 700);
  }

  // Citations in the text: author and year where the journal gives them so, or while the writing
  // view is on (View ▸ Citations While Writing ▸ Author–Year: APA's for a journal that numbers them);
  // numbers otherwise. The pages and exports always follow the journal
  citeMode() {
    return this.prefs.citeView === "author-year" || this.journal().citation_format === "author-date" ? "author-date" : "numbers";
  }

  async refreshCitationTexts(force = false) {
    const mode = this.citeMode(), doc = this.view.state.doc;
    const list = [], ids = [];
    // (each with its form: citeforms.js; the version shown's only, so "2020a" and "2020b" are its pages')
    const skip = outOfShown(doc);
    doc.descendants((n, pos) => { if (skip && skip(n, pos)) return false; if (n.type === N.citation) { list.push(citeDescribe(n.attrs)); ids.push(citeTextKey(n.attrs)); } return true; });
    const key = JSON.stringify([mode, list, this.settings.journal, this.references.length]);
    if (!force && key === this.citeKey) return;
    this.citeKey = key;
    if (labels.citeMode !== mode) { labels.citeMode = mode; labels.refresh(computeNumbers(doc)); }
    if (mode === "numbers" || !list.length) { labels.citeText = null; return; }
    let texts;
    try { texts = await call("citation_texts", list, this.citedReferences(doc), this.settings.journal); } catch (e) { console.warn("citations:", e.message); return; }
    if (key !== this.citeKey) return;   // (asked again since)
    const map = new Map();
    ids.forEach((k, i) => { if (!map.has(k)) map.set(k, texts[i]); });
    labels.citeText = map;
    labels.refresh(computeNumbers(this.view.state.doc));
  }

  // Author and year from the library, while the style's own text is on its way
  citeFallback(keys) {
    const one = (k) => {
      const r = this.references.find((x) => x.id === k);
      if (!r) return k;
      const { named: a, cut } = namedPeople(r.author), y = ((r.issued || {})["date-parts"] || [[""]])[0][0] || "n.d.";
      const fam = (p) => p.family || p.literal || "";
      const who = !a.length ? (r.title || k).split(" ").slice(0, 2).join(" ") : cut || a.length > 2 ? `${fam(a[0])} et al.` : a.length === 1 ? fam(a[0]) : `${fam(a[0])} & ${fam(a[1])}`;
      return `${who}, ${y}`;
    };
    return `(${keys.map(one).join("; ")})`;
  }

  async setCiteView(view) {
    try { this.prefs = await call("prefs_set", { citeView: view }); } catch { this.prefs = { ...this.prefs, citeView: view }; }
    await Promise.all([this.refreshCitationTexts(true), this.refreshBibliography(true)]);
    this.refreshUI();
    this.flash(view === "author-year"
      ? `Citations read as author and year while you write${this.journal().citation_format === "author-date" ? "" : " (APA’s)"}; ${this.journal().name}’s pages and exports keep its own style`
      : `Citations as ${this.journal().name} prints them`, 8000);
  }

  async refreshBibliography(force = false) {
    const doc = this.view.state.doc;
    // (the version shown's references only, as its pages have them: versionmarks.js)
    const { keys } = citedInOrder(doc, outOfShown(doc));
    const refs = this.references.filter((r) => keys.includes(r.id));
    const key = JSON.stringify([keys, this.settings.journal, refs.length, this.prefs.citeView || "", this.settings.journalNames || ""]);
    if (!force && key === this.bibKey) return;
    this.bibKey = key;
    let entries = [];
    if (keys.length) {
      try { entries = await call("bibliography", keys, refs, this.settings.journal, this.prefs.citeView === "author-year", this.settings.journalNames || null); } catch (e) { console.warn("bibliography:", e.message); return; }
    }
    if (key !== this.bibKey) return;   // (asked again since)
    this.rawDispatch(this.view.state.tr.setMeta(refsKey, entries).setMeta("addToHistory", false));
    this.refPane.set(entries);
    this.refAudit?.refreshSoon();   // (the marks and the count, and references that came in: refaudit.js)
  }

  usedAssets(doc) {
    const out = [];
    doc.descendants((n) => { if ((n.type === N.figure || n.type === N.data_file) && n.attrs.asset) out.push(n.attrs.asset); return true; });
    // (the pictures in comments: handwriting and drawings from an annotated PDF)
    for (const t of Object.values((this.comments && this.comments.threads) || {})) for (const m of t.thread || []) if (m.image) out.push(m.image);
    return out;
  }

  citedKeys(doc) {
    const keys = new Set();
    doc.descendants((n) => { if (n.type === N.citation) for (const k of n.attrs.keys) keys.add(k); return true; });
    return keys;
  }

  citedReferences(doc) {
    const keys = this.citedKeys(doc);
    return this.references.filter((r) => keys.has(r.id));
  }

  // What a save writes (and a recovery copy keeps)
  payload(doc) {
    // (the numbers caught up first: a save straight after a deletion keeps what went, numbering.js)
    if (doc === this.view.state.doc) rememberNumbers(computeNumbers(doc));
    return {
      pandoc: docToPandoc(doc, this.meta, { creditForms: this.journal().statements || {} }),
      review: this.comments.data(doc),
      references: this.citedReferences(doc),
      settings: this.settings,
      assets: this.usedAssets(doc),
      words: this.wordCount(doc),
      // (which version of the file it was made from, for a recovery copy: sharing.js)
      shared: { stamp: this.fileStamp || null, base: this.sharing.base, undone: this.sharing.toAsk() },
    };
  }

  // (one at a time: two at once would each find the other's file)
  async save(...args) {
    if (inSession(this) && this.together.session) return this.together.save(args[0]);   // (one of the two saves it: writetogether.js)
    while (this.saveBusy) await this.saveBusy.catch(() => {});
    const saving = this.saveBusy = this.saveNow(...args);
    try { return await saving; } finally { this.saveBusy = null; }
  }

  async saveNow(saveAs, suggested = null, force = false, historyChoice = null, round = 0) {
    // (a co-author's changes you took back out after a save that had them in: whether the file loses them too)
    if (!saveAs && !force && !round && !(await this.sharing.beforeSave())) return null;
    // (writing together: the text as both have it, not a word that's still on its way)
    let live = !saveAs && this.path && inSession(this) && this.together.session ? this.together : null;
    const session = live?.session, another = () => live && live.session && live.session !== session;
    if (live && this.live.unsent) await live.combined();   // (what beforeSave has just put back in)
    if (another()) return null;   // (left meanwhile, and going back in: this save was the one before's)
    if (live && !live.session) live = null;   // (over meanwhile: an ordinary save)
    const doc = live ? live.content() : this.view.state.doc;
    const title = doc.firstChild.type === N.title ? doc.firstChild.textContent.trim() : "";
    const payload = { ...this.payload(doc), ...(this.together.with && inSession(this) ? { together: this.together.who } : {}),
      both: saveAs ? null : this.together.both, suggestedName: suggested || (this.path ? this.name : (title || this.name).slice(0, 80).replace(/[/:]/g, "-")) };
    const rev = this.editRev;
    let res;
    try { res = await call("save_document", this.docId, payload, this.path, saveAs, saveAs ? null : this.fileStamp, force, historyChoice, this.sharing.base); } catch (e) {
      await message("Couldn't save the document", e.message);
      return null;
    }
    if (!res) return null;
    if (res.conflict) {
      // (the file changed since it was opened or saved here: another computer, a sync, another window. The
      // two combined and saved again, or asked: sharing.js)
      const choice = await this.sharing.conflict(res, round);
      if (live && choice) await live.combined();
      if (another()) return null;
      if (choice === "again") return this.saveNow(false, suggested, false, historyChoice, round + 1);
      if (choice === "force") return this.saveNow(false, suggested, true);
      if (choice === "copy") return this.saveNow(true, suggested);
      return null;
    }
    if (res.ask === "duplicate") {
      // (a copy made in the Finder, saved the first time, with Settings ▸ History set to ask whose history it takes)
      const how = await this.askCopyHistory(res.name);
      return how ? this.saveNow(saveAs, suggested, force, how, round) : null;
    }
    this.fileStamp = res.stamp || null;
    this.path = res.path;
    this.name = res.name;
    this.settings.id = res.id;
    this.sharing.saved(res);
    this.recoveredRev = rev;   // (saved, so the recovery copy went)
    this.dirty = this.editRev !== rev;   // (unless it changed while saving)
    live?.wrote(res);
    this.updateTitle();
    // (saved; a checkpoint that couldn't be kept is said, so a full disk or a locked folder isn't a surprise later)
    if (res.historyError) this.flash(`Saved ${res.name}, but prose couldn't keep a checkpoint of it in History: ${res.historyError}`, 8000);
    else if (res.outside) this.flash(`Saved ${res.name}; the version it replaced was kept first (File ▸ History…)`, 7000);
    else this.flash(`Saved ${res.name}`);
    if (this.historyOn()) { this.historyDraftFollow(); setTimeout(() => this.takeHistoryNotices(), 1500); }   // (History's size notice, if this save passed it)
    return res;
  }

  // Closing the window with unsaved changes asks Save, Don't Save or Cancel (prose/app/closing.py).
  // Save: this, which answers true once the document is saved (it asks where, for one never
  // saved), so the window closes only then
  async saveToClose() {
    if (inSession(this) && this.together.session) {   // (left, with what's written saved and the saving handed on, or ended)
      if (!(await this.together.leave())) return false;
      if (!this.dirty) return true;
    }
    const res = await this.save(false);
    return !!res && !this.dirty;
  }

  // Recovery copies, like Word's AutoRecover: while there are unsaved changes, prose keeps a copy
  // of them (recovery.py) to offer back if it doesn't close properly: the first 2 seconds after
  // the first change (a crash soon after an edit loses nothing), then every 30 seconds; one that
  // couldn't be kept is tried again 5 seconds later
  recoveryTick(now = Date.now()) {
    const r = this.recoveryClock || (this.recoveryClock = { docId: null, since: 0, at: 0, failed: 0 });
    if (r.docId !== this.docId || !this.dirty) {   // (saved, closed or another document: no copy now)
      r.docId = this.docId; r.since = 0; r.at = 0; r.failed = 0;
      if (!this.dirty) return false;
    }
    if (this.editRev === this.recoveredRev || this.recovering) return false;
    if (!r.since) r.since = now;
    const due = r.failed ? now - r.failed >= 5000 : r.at ? now - r.at >= (this.together.state === "away" || this.together.state === "apart" ? 5000 : 30000) : now - r.since >= 2000;
    if (!due) return false;
    return this.writeRecovery().then((ok) => {
      if (r.docId !== this.docId) return ok;
      if (ok) { r.at = Date.now(); r.failed = 0; } else r.failed = Date.now();
      return ok;
    });
  }

  // A copy of the document as it is now: true once one is kept (or already was)
  async writeRecovery() {
    while (this.recovering) await this.recovering;   // (one on its way: then this one)
    if (!this.docId || !this.dirty) return false;
    if (this.editRev === this.recoveredRev) return true;
    const rev = this.editRev, docId = this.docId;
    this.recovering = (async () => {
      try {
        // (False: Python couldn't keep it, its working folder gone; a failure, tried again)
        const live = inSession(this) && this.together.keep();   // (how to come back to a session: livesession.js)
        const ok = await call("recovery_save", docId, { ...this.payload(this.view.state.doc), ...(live ? { live, together: this.together.who } : {}) }, this.path || null, this.name);
        if (ok === false) throw new Error("the document's working folder isn't open");
        if (docId === this.docId) this.recoveredRev = rev;
        return true;
      } catch (e) {
        console.warn("recovery copy:", e.message);
        call("log_error", `recovery copy not kept: ${e.message}`).catch(() => {});
        return false;
      }
    })();
    try { return await this.recovering; } finally { this.recovering = null; }
  }

  // Copies left by a prose that stopped without closing them, looked for again 5 and 30 seconds
  // after start-up: a prose that crashed can hold its copy for a moment when prose is opened
  // again at once. Each copy is offered once (recovery_left's new_only); File ▸ Recover Unsaved
  // Changes… lists them all
  scheduleRecoveryChecks() {
    for (const ms of [5000, 30000]) setTimeout(() => this.recoveryRecheck(), ms);
  }

  async recoveryRecheck(tries = 0) {
    if (this.offeringRecovery || document.querySelector("dialog[open]")) {   // (a dialog up: a moment later)
      if (tries < 12) setTimeout(() => this.recoveryRecheck(tries + 1), 5000);
      return false;
    }
    let left = [];
    try { left = await call("recovery_left", true); } catch { left = []; }
    return left.length ? this.offerRecovery(left) : false;
  }

  // After a crash: the unsaved changes prose kept, offered back (and File ▸ Recover Unsaved Changes…)
  async offerRecovery(list = null, asked = false) {
    this.offeringRecovery = true;
    try { return await this.offerRecoveryNow(list, asked); } finally { this.offeringRecovery = false; }
  }

  async offerRecoveryNow(list, asked) {
    let left = list;
    if (!left) { try { left = await call("recovery_left"); } catch { left = []; } }
    if (!left.length) {
      if (asked) await message("Nothing to recover", "prose has no unsaved changes kept from a document it didn't close properly.");
      return false;
    }
    const body = document.createElement("div");
    body.className = "recovery-list";
    body.innerHTML = `<p>prose didn't close properly${asked ? " at some point" : " last time"}. It kept the unsaved changes to ${left.length === 1 ? "this document" : "these documents"}:</p>`
      + left.map((e, i) => `<div class="recovery-row"><div class="recovery-what"><b>${esc(e.name)}</b>
          <span class="note" title="${esc(e.path || "")}">kept ${esc(when(e.updated))}${e.words != null ? ` · ${Number(e.words).toLocaleString()} words` : ""} · ${e.path ? esc(e.path) : "never saved"}</span></div>
          <div class="recovery-actions"><button data-act="open" data-i="${i}" class="primary">Open</button><button data-act="delete" data-i="${i}">Delete</button></div></div>`).join("")
      + `<p class="note">Open one to see its changes, then save to keep them. Ones you don't open or delete stay for later (File ▸ Recover Unsaved Changes…).</p>`;
    const chosen = await openDialog({
      title: "Recover Unsaved Changes", body, width: 600, buttons: [{ label: "Later", value: null }],
      onOpen: (dlg, finish) => {
        for (const b of body.querySelectorAll("button[data-act]")) {
          b.onclick = async () => {
            const e = left[Number(b.dataset.i)];
            if (b.dataset.act === "open") return finish(e);
            await call("recovery_delete", e.session).catch(() => {});
            b.closest(".recovery-row").remove();
            if (!body.querySelector(".recovery-row")) finish(null);
          };
        }
      },
    });
    return chosen ? this.restoreRecovery(chosen) : false;
  }

  async restoreRecovery(entry) {
    if (!(await this.confirmDiscard())) return false;
    let res;
    try { res = await call("recovery_restore", entry.session); } catch (e) { await message("Couldn't recover the changes", e.message); return false; }
    this.loadResult(res, true);
    if (res.live && (await this.together.recovered(res.live))) return true;
    await message("Unsaved changes recovered", `These are the changes to “${res.name}” that prose kept ${when(res.updated)}. `
      + (res.path ? "Save to keep them, or close without saving to go back to the version you last saved." : "Save to keep them."));
    return true;
  }

  // ---------------------------------------------------------------------------------------
  // History (prose/history.py): checkpoints of each document, kept on this computer unless it's
  // switched off (Settings ▸ History; on by default since prose 0.3.0, and it has the versions an
  // earlier prose kept too). The panel and its settings are labapp's (web/history.js), shared with
  // mosaic; prose gives its dialog and says how to put a checkpoint in the editor, keep unsaved work
  // first and save a copy. (The settings come whole from prefs_get, on unless turned off)
  historyOn() { return !(this.prefs && this.prefs.history && this.prefs.history.enabled === false); }

  // History switched on or off (Settings, the panel, Save Checkpoint): the File menu follows (its
  // "History Is Off" line, Combine with a Copy greyed), and Home ▸ File's Checkpoint button (only
  // while it's on)
  async historyChanged() {
    let got;
    try { got = await call("prefs_get"); } catch { return; }
    const was = this.historyOn();
    this.prefs = { ...this.prefs, history: got.history };
    if (was !== this.historyOn()) { this.buildMenus(); this.ribbon.refresh(this.view.state); }
    this.agentsFollow(got);   // (and Settings ▸ AI agents, switched in another window)
  }

  // ---------------------------------------------------------------------------------------
  // AI agents (View ▸ AI Agents, ⌥⌘I: agentspane.js), only while Settings ▸ AI agents is on. Switched
  // on: the View menu and ribbon have it; off: they're as they were, the pane and its chat are gone,
  // and Python has stopped any agent at work
  async agentsChanged() {
    let got;
    try { got = await call("prefs_get"); } catch { return; }
    this.agentsFollow(got);
  }

  // archive found or gone (archivelink.js, look): its menu items and buttons come or go
  archiveChanged() {
    if (!this.ribbon) return;
    this.ribbon.tabs = this.ribbonTabs();
    this.ribbon.render();
    this.buildMenus();
    this.ribbon.refresh(this.view.state);
  }

  agentsFollow(prefs) {
    if (!prefs) return;
    this.prefs = { ...this.prefs, agents: prefs.agents };
    const on = agentsOn(this.prefs);
    if (on === this.agentsShown) return;
    this.agentsShown = on;
    if (on) this.agentsPane.start();
    else this.agentsPane.destroy();
    // (the AI Agents tab comes or goes; showing when it went, the ribbon goes back to Home)
    if (!on && this.ribbon.current === AGENTS_TAB) { this.ribbon.current = "home"; if (this.ribbon.own === AGENTS_TAB) this.ribbon.own = "home"; }
    this.ribbon.tabs = this.ribbonTabs();
    this.ribbon.render();
    this.buildMenus();
    this.refreshUI();
  }

  // The AI agents' controller changed (agentspane.js): the ribbon's New Conversation and Stop follow;
  // the menus when what they grey changed
  agentsControlsChanged() { this.refreshUI(); }

  agentsMenusChanged() { if (this.agentsShown) this.buildMenus(); }

  // (a window coming to the front: History may have been switched in another)
  historyMenusFollow() {
    clearTimeout(this.historyFollowTimer);
    this.historyFollowTimer = setTimeout(() => this.historyChanged(), 50);
  }

  async turnOnHistory() {
    try { await call("history", "set_settings", { changes: { enabled: true } }); } catch (e) { await message("Couldn't turn History on", e.message); return false; }
    await this.historyChanged();
    return this.historyOn();
  }

  // File ▸ History… (⇧⌘H): the document's checkpoints and drafts. With History off (and the
  // document has a history) the panel itself lets you look, Restore and Open as Copy only
  async openHistory() {
    if (this.historyOn() && !this.settings.id) return message("History", "History keeps checkpoints of saved documents: save this one, and each save is one.");
    // (a copy made in the Finder, never saved: until it is, it has the original's id, so Restore or a
    // switch of draft here would change the original's history. Saved first, it has its own)
    if (await this.historyCopyUnsaved()) {
      if (!this.historyOn()) return message("History", `“${this.name}” is a copy of another document, made outside prose, so the history it would show is the original's. Open History from the original, or turn History on and save this copy to give it a history of its own.`);
      if (!(await confirmBox("History", `“${this.name}” is a copy of another document, made outside prose. Save it first, so it has a history of its own? (Settings ▸ History says how a copy's history starts.)`, "Save"))) return false;
      const res = await this.save(false);
      if (!res || !res.path) return false;
    }
    const body = document.createElement("div");
    body.className = "history-dialog";
    this.historyRestored = null;
    const uid = this.settings.id || null;
    let open = true;
    await openDialog({
      title: `History of “${this.name}”`, body, width: 760, buttons: [{ label: "Close", value: null, primary: true }],
      onOpen: (dlg, finish) => {
        this.historyPanel = historyPanel(document, {
          // (a document never saved has no History yet: its buttons say so)
          call: (action, p) => (p && "doc" in p && !p.doc && action !== "list" ? Promise.reject(new Error("Save the document first: History keeps checkpoints of saved documents."))
            : call("history", action, p)), docId: this.settings.id || null, docName: this.name, appName: "prose",
          beforeChange: () => this.historyBeforeChange(), load: (entry) => this.historyLoad(entry),
          openCopy: (entry) => this.historyOpenCopy(entry, () => finish(null)),
          compare: (entry) => this.historyCompare(entry, () => finish(null)),
          combine: (entry) => this.historyCombine({ theirs: entry.id, version: entry.version, panel: this.historyPanel }),
          openSettings: () => { finish(null); return this.openHistorySettings(); },
          // (each checkpoint's first page, small: drawn in Python as its row comes into view, then kept)
          thumbnail: inTurn((entry) => call("history_thumbnail", uid, entry.id), () => open && !!uid),
          confirm: confirmBox, ask, message, close: () => finish(null) });
        body.appendChild(this.historyPanel.el);
        dlg.querySelector(".dialog-buttons button")?.focus();
      },
    });
    open = false;
    this.historyPanel = null;
    await this.historyChanged();   // (turned on from the panel: the File menu follows)
    this.historyDraftFollow();
    // (a restore just made, nothing changed since: its Undo Restore stays in the status bar)
    const r = this.historyRestored;
    this.historyRestored = null;
    if (r && r.rev === this.editRev && r.doc === this.settings.id) this.showHistoryNotice(restoreNotice(r.entry, r.doc), 30000);
    return true;
  }

  // Settings ▸ History (the panel's line while History is off, the size notice's button)
  async openHistorySettings() {
    const p = this.citationSources();
    for (let i = 0; i < 40 && !document.querySelector(".history-slot"); i++) await new Promise((ok) => setTimeout(ok, 50));
    document.querySelector(".history-slot")?.scrollIntoView({ block: "start" });
    return p;
  }

  // Whether prose is signed in to GitHub for backups (backup.py): the File menu has Restore from
  // Backup… only then
  async backupFollow() {
    let st;
    try { st = await call("history_backup", "status", {}); } catch { return; }
    if (!!st.signed_in !== !!this.backupSignedIn) { this.backupSignedIn = !!st.signed_in; this.buildMenus(); }
  }

  // Settings ▸ History's GitHub backup: labapp's sign-in line (historyAccount, shared with mosaic),
  // signing in to GitHub with a code entered there; signed in, History's own switches for backing up
  // show above (labapp's historySettings). Until the suite's GitHub App is set up, the line says that
  // backups aren't set up in this copy of prose and what to do meanwhile
  backupSettings(el, historyBox) {
    const app = this;
    const row = historyAccount(document, {
      call: (action, p) => call("history_backup", action, p || {}), openUrl: (u) => call("open_url", u).catch(() => {}),
      confirm: confirmBox, message,
      changed: (st) => { historyBox.refresh(); app.backupSignedIn = !!(st && st.signed_in); app.buildMenus(); },
      showNotSetUp: true,
      // (GitHub's page opened for the code; not by the self-test, which stands in for GitHub)
      get noBrowser() { return !!app.selftestNoBrowser; },
    });
    el.replaceChildren(row.el);
  }

  // A quiet notice from History in the status bar, one at a time: a restore's or a combine's, with
  // Undo Restore, once the panel has closed; or History's own news: History now on by default (or
  // kept off), once; how far bringing in the earlier versions is; all history past the size set in
  // Settings ▸ History. labapp's historyNotice, its buttons doing their work here. News waits its
  // turn behind news showing and comes back after a restore's notice or the import's, so none is
  // lost; the import's progress and a restore's show at once (as mosaic's status bar does)
  showHistoryNotice(notice, timeout = 0) {
    const slot = this.el.historyNotices;
    if (!slot) return;
    const news = (n) => !!n && !["restored", "combined"].includes(n.kind);
    const shown = this.historyShown && this.historyShown.el.isConnected ? this.historyShown.notice : null;
    this.historyWaiting = this.historyWaiting || [];
    if (news(notice) && notice.kind !== "import" && shown) {
      if (shown.kind !== notice.kind && !this.historyWaiting.some((n) => n.kind === notice.kind)) this.historyWaiting.push(notice);
      return null;
    }
    if (news(shown) && shown.kind !== "import" && shown.kind !== (notice && notice.kind)) this.historyWaiting.unshift(shown);
    this.historyShown = null;
    slot.replaceChildren();
    if (!notice) { this.historyNext(); return null; }
    const el = historyNotice(document, notice, { timeout, call: (action, p) => call("history", action, p),
      load: (entry) => this.historyLoad(entry), beforeChange: () => this.historyBeforeChange(), message,
      openSettings: () => this.openHistorySettings() });
    this.historyShown = { notice, el };
    slot.append(el);
    if (!this.historyWatch && typeof MutationObserver === "function") {   // (closed: the next one waiting)
      this.historyWatch = new MutationObserver(() => { if (!slot.childElementCount) this.historyNext(); });
      this.historyWatch.observe(slot, { childList: true });
    }
    return el;
  }

  historyNext() {
    const next = this.historyWaiting && this.historyWaiting.shift();
    if (next && this.el.historyNotices && !this.el.historyNotices.childElementCount) this.showHistoryNotice(next);
  }

  // History's notices not shown yet (the one that it's on now, the import's, the size notice): asked
  // for when prose says there's one (api.py _history_notify), at the start and after each save
  async takeHistoryNotices() {
    if (!this.el.historyNotices) return 0;   // (no status bar yet: left for the next ask, not lost)
    let got = [];
    try { got = await call("history", "notices", {}); } catch { got = []; }
    for (const n of got || []) this.showHistoryNotice(n);
    return (got || []).length;
  }

  // The draft that's open, in the status bar when it isn't the document's first (Main): asked for
  // on opening, after a save and when the History panel closes
  historyDraftFollow() {
    const uid = this.settings && this.settings.id;
    if (!uid) { if (this.historyDraft) { this.historyDraft = null; this.lastStatus = null; this.updateStatus(); } return; }
    call("history_draft", uid).then((d) => {
      if (uid !== (this.settings && this.settings.id)) return;
      const name = d ? d.name : null;
      if (name !== (this.historyDraft ? this.historyDraft.name : null)) { this.historyDraft = d || null; this.lastStatus = null; this.updateStatus(); }
    }).catch(() => {});
  }

  // Whether this document is a copy made in the Finder and not saved yet, whose first save gives it a
  // history of its own (prose/app/api.py history_copy_unsaved); asked with History on or off
  async historyCopyUnsaved() {
    if (!this.settings.id || !this.path) return false;
    try { return !!(await call("history_copy_unsaved", this.settings.id, this.path)); } catch { return false; }
  }

  // Before keeping a copy of the document by name when sending it (Sent as Word, Sent to Google Docs),
  // with History on: a Finder copy never saved is saved first, so that copy goes into its own
  // history, not the original's. False: not saved (cancelled), so nothing is sent
  async historyCopySavedFirst() {
    if (!this.historyOn() || !(await this.historyCopyUnsaved())) return true;
    const res = await this.save(false);
    return !!(res && res.path);
  }

  // The document as it's kept when sending it (keep_version): whole (left-out text and every Layout
  // version's text too), with the Layout version that's sent (the one shown; null: all), so Review ▸
  // Combine compares a co-author's copy with exactly what they got
  sentPayload() {
    const p = this.payload(this.view.state.doc);
    return { ...p, settings: { ...p.settings, sentVersion: shownVersion() ?? null } };
  }

  // Before the panel changes what's open (Restore, Undo Restore, switching or starting a draft): the
  // document as it is in the editor kept first, unsaved changes or not, History on or off (so the
  // restore can be undone: HistoryService.keep_current); false stops the change
  async historyBeforeChange() {
    if (!this.settings.id) return true;
    try {
      await call("history_keep_unsaved", this.docId, this.payload(this.view.state.doc), this.path || null, this.name);
      return true;
    } catch (e) {
      return confirmBox("History", `prose couldn't keep the document as it is as a checkpoint first (${e.message}). Go on and replace it?`, "Replace It");
    }
  }

  // A checkpoint into the editor (after Restore, Undo Restore, or a switch of draft), then saved so
  // the file is the same (its figures come back into the working copy; the document keeps its id)
  async historyLoad(entry) {
    if (this.offNow("restore")) return;
    const got = await call("history_load", this.docId, this.settings.id, entry.id);
    const tracking = isSuggestChangesEnabled(this.view.state);   // (the editor's state is new: Track Changes, on, stays on)
    const before = this.view.state.doc;
    this.loadResult({ docId: this.docId, path: this.path, name: this.name, pandoc: got.pandoc, review: got.review,
      references: got.references, settings: got.settings, stamp: this.fileStamp }, true);
    if (tracking && !isSuggestChangesEnabled(this.view.state)) toggleSuggestChanges(this.view.state, (tr) => this.view.dispatch(tr));
    if (this.path) await this.save(false);
    this.scheduleRender(0);
    this.historyDraftFollow();
    this.historyRestored = null;
    if (entry && entry.kind === "restore") {
      this.historyRestored = { entry, doc: this.settings.id, rev: this.editRev };
      if (sentWithoutLeftOut(entry, got, before)) {
        await message("This copy may be missing some text", "It was kept when the document was sent, between 2 and 7 December 2026, when prose kept only what was sent: text you had left out, or had in other Layout versions only, isn't in it. Undo Restore (in History, or the status bar) brings back the document as it was before.");
      }
    }
    return true;
  }

  // Open as Copy…: the checkpoint as a document of its own (asked where), with its history up to
  // then; in a window of its own, else here (the panel closed first)
  async historyOpenCopy(entry, closePanel) {
    const from = this.view.state.doc;
    const res = await call("history_open_copy", this.settings.id, entry.id, `${this.name} (${stamp(entry.t)})`, this.historyCopyPathForTest || null);
    if (!res) return null;
    if (this.info.windows && !this.singleWindow) {
      await call("open_window", res.path);
      this.flash(`Opened “${res.name}” in a window of its own`, 5000);
    } else {
      closePanel();
      await this.openPath(res.path);
    }
    // (a copy kept when sending, 2 to 7 Dec 2026, without what was left out: said as for a Restore)
    if (sentCopyIncomplete(entry.note, entry.id, res.whole, from)) {
      this.historyCopyWarned = true;
      await message("This copy may be missing some text", `“${res.name}” was kept when the document was sent, between 2 and 7 December 2026, when prose kept only what was sent: text you had left out, or had in other Layout versions only, isn't in it. The document it was opened from has all of it.`);
    }
    return res;
  }

  // Combine (File ▸ History… ▸ Combine… on another draft; File ▸ Combine with a Copy… for a Save As,
  // Open as Copy or Finder copy back into its original): three ways from the checkpoint both came from
  // (History finds it), with combine.js as Review ▸ Combine does it: the other side's changes come in
  // tracked under its name, and where you both changed the same words both are tracked side by side
  // with a note. The rest (Document Info, settings, references): combinerest.js. Kept as a "combine"
  // checkpoint before the save, so Undo Combine (in the panel, then the status bar) brings back the
  // document as it was. History must be on. panel: the History panel it came from (it shows Undo Combine)
  async historyCombine({ theirs = null, other = null, version = null, panel = null, what = "" } = {}) {
    if (!this.historyOn()) return message("Combine", "Combining is kept by History, which is off. Turn it on in Settings ▸ History.");
    if (!this.settings.id || !this.path) return message("Combine", "Save the document first: History keeps checkpoints of saved documents.");
    if (await this.historyCopyUnsaved()) return message("Combine", `“${this.name}” is a copy of another document, made outside prose: save it first, so it has a history of its own.`);
    if (!(await this.historyBeforeChange())) return null;
    let got;
    try { got = await call("history_combine", this.docId, this.settings.id, theirs, other, version); } catch (e) { await message("Couldn't combine", e.message); return null; }
    const who = got.name;
    const ours = this.view.state.doc;
    const them = pandocToDoc(got.theirs.pandoc);
    let base = null, baseMeta = null;
    if (got.base) ({ doc: base, meta: baseMeta } = pandocToDoc(got.base.pandoc));
    else {
      // (nothing in common: every difference comes in, as Compare shows them)
      if (!(await confirmBox("Combine", `“${who}” and this draft share no checkpoint, so prose can't tell which of the differences are new there. Bring in every difference, tracked under “${who}”?`, "Combine"))) return null;
      base = ours;
      baseMeta = this.meta;
    }
    const oursThreads = structuredClone(this.comments.threads);
    const res = combineOne(base, ours, them.doc, { author: who, firstId: newChangeId(), threads: (got.theirs.review && got.theirs.review.comments) || {}, ours: this.comments.threads, me: this.author() });
    this.applyCombined(res, who);
    // (its settings stay as they are here, and the report offers each: sharedrest.js, settingchoice.js)
    const { rest, kept } = sharedRest({ offer: true, base: got.base ? { meta: baseMeta, settings: like(got.base.settings, this.settings) } : { meta: this.meta, settings: like(this.settings, this.settings) },
      ours: { meta: this.meta, settings: like(this.settings, this.settings), references: this.references },
      theirs: { meta: them.meta, settings: like(got.theirs.settings, this.settings), references: got.theirs.references } });
    this.applyCombinedRest(rest);
    await this.joinHeld(got.theirs.references);   // (the draft's holds from the PDF or the page, joined into this one's)
    const added = this.addVersionsUsed(got.theirs.settings && got.theirs.settings.versions);
    let entry;
    try {
      entry = await call("history_combined", this.docId, this.payload(this.view.state.doc), got.theirs.entry.id, other, this.path, this.name);
    } catch (e) {
      await message("Combined, but not kept in History", `${e.message} The combined document is open: ⌘Z takes the combining back.`);
      return null;
    }
    await this.save(false);
    this.historyRestored = { entry, doc: this.settings.id, rev: this.editRev };
    if (panel) await panel.combined(entry);
    else this.showHistoryNotice(restoreNotice(entry, this.settings.id), 30000);
    await this.combineReport([{ name: what || `the draft “${who}”`, author: who, changes: res.changes, comments: res.comments.length, conflicts: res.conflicts.length,
      clashes: res.clashes.length, leftOut: res.leftOut.filter((x) => x.id).length, gone: res.gone, base: got.base ? "the checkpoint both came from" : "this draft as it was",
      details: [...res.said, ...describeRest(rest, `“${who}”`), got.base ? describeEdited(editedReferences(got.base.references, this.references, got.theirs.references), `“${who}”`) : "",
        describeLost(res.lost, `“${who}”`), ...describeYours(res.yours, oursThreads, (got.base && got.base.review && got.base.review.comments) || null, `“${who}”`),
        describeVersions(added)].filter(Boolean).join(" ") || null }], { history: true, offers: [{ author: who, there: `“${who}”`, settings: kept }] });
    // (a setting chosen in the report is part of the combining: Undo Combine is still there)
    if (this.historyRestored && this.historyRestored.entry === entry) this.historyRestored.rev = this.editRev;
    return entry;
  }

  // The settings to offer, once the versions the combined text needs are in: not the versions, when that's all
  settingsKept(kept) {
    const names = (v) => JSON.stringify((v && v.list) || []);
    return kept.filter((x) => x.key !== "versions" || names(x.theirs.versions) !== names(this.settings.versions));
  }

  // Layout versions the text is in now that the document doesn't have (theirs: the other side's), added
  // to its own: their names
  addVersionsUsed(theirs) {
    const got = versionsFor(namesUsed(this.view.state.doc), this.settings.versions, theirs);
    if (!got) return [];
    this.settings.versions = got.versions;
    versions.loadVersions(this);
    this.markDirty();
    this.refreshUI();
    return got.added;
  }

  // Another copy's holds from the PDF or the page (labapp evidencehold) joined into this document's
  // references of the same key (theirs: their references, named by this document's keys): Combine, a
  // co-author's save, History's Combine. A hold only holds, so it is joined outside Undo (an Undo of the
  // combining never drops one) and saved with the document; how many references gained one
  async joinHeld(theirs) {
    const held = (theirs || []).filter((r) => r && r.id && r._archive_evidence_held);
    if (!held.length || !(this.references || []).length) return 0;
    const docId = this.docId;
    let got = null;
    try { got = await call("refs_held_joined", this.references, held); } catch { got = null; }
    if (this.docId !== docId || !got || !Object.keys(got).length) return 0;
    const tr = refsChange(this.view.state, this.references, got);
    if (!tr) return 0;
    this.rawDispatch(tr.setMeta("addToHistory", false).setMeta(suggestChangesKey, { skip: true }));
    this.markDirty();
    this.refAudit?.refreshSoon?.();
    return Object.keys(got).length;
  }

  // Document Info, settings and references from the other side (combinerest.js), into the document
  applyCombinedRest(rest) {
    this.addReferenceRecords(rest.references, true);   // (the same Undo as the combined text: refsstep.js)
    const info = Object.keys(rest.meta).filter((k) => INFO_KEYS.includes(k));
    for (const k of Object.keys(rest.meta)) {
      if (INFO_KEYS.includes(k)) continue;
      if (rest.meta[k] === undefined) delete this.meta[k]; else this.meta[k] = rest.meta[k];
    }
    if (info.length) {
      const next = { ...this.meta };
      for (const k of info) { if (rest.meta[k] === undefined) delete next[k]; else next[k] = rest.meta[k]; }
      authorApp.commitInfo(this, next);
    }
    if (Object.keys(rest.settings).length) {
      const next = { ...this.settings };
      for (const [k, v] of Object.entries(rest.settings)) { if (v === undefined) delete next[k]; else next[k] = v; }
      this.settings = next;
      if ("versions" in rest.settings) setShownVersion(this.settings.versions ? this.settings.versions.shown : null);
      this.refreshUI();
    }
    if (rest.references.length || info.length || Object.keys(rest.settings).length) { this.dirty = true; this.scheduleRender(0); }
  }

  // File ▸ Combine with a Copy…: a copy of this document (Save As, Open as Copy, a Finder copy saved
  // since) chosen, and combined into the draft that's open
  async historyCombineCopy() {
    if (!this.historyOn()) {
      const on = await confirmBox("Combine with a Copy", "Combining is kept by History, which is off. Turn it on? prose then keeps a checkpoint of your documents each time you save (Settings ▸ History has every option).", "Turn On History");
      if (!on || !(await this.turnOnHistory())) return null;
    }
    if (!this.settings.id || !this.path) return message("Combine with a Copy", "Save the document first: History keeps checkpoints of saved documents.");
    let pick;
    try { pick = await call("history_combine_copy", this.settings.id, this.historyCopyPathForTest || null); } catch (e) { return message("Combine with a Copy", e.message); }
    if (!pick) return null;
    return this.historyCombine({ theirs: pick.theirs, other: pick.other, what: `“${pick.name}”` });
  }

  // File ▸ Export with History…: the document saved, then a copy of its file with its whole history
  // inside (every draft, named checkpoints, deleted drafts still kept), for another computer or person.
  // Opened there, the history comes in (historyOpened); saved there, the file is an ordinary one again
  async exportWithHistory() {
    if (!this.path || !this.settings.id || this.dirty || await this.historyCopyUnsaved()) {
      const res = await this.save(false);
      if (!res || !res.path || this.dirty) return null;
    }
    this.flash("Exporting with its history…", 60000);
    let got;
    try { got = await call("history_export", this.settings.id, this.path, this.name, this.historyExportPathForTest || null); }
    catch (e) { this.flash("", 1); return message("Export with History", e.message); }
    if (!got) { this.flash("", 1); return null; }
    this.flash(`Exported “${got.name}” with its history${got.bytes ? ` (${(got.bytes / 1048576).toFixed(got.bytes < 10485760 ? 1 : 0)} MB)` : ""}`, 6000);
    return got;
  }

  // A document opened that carries its history (an Export with History): taken in already with
  // History on (open_document); with it off, offered (nothing is kept until it's on); said once in
  // either case, and the open draft brought up to date when the history moved it ahead
  async historyOpened(res) {
    const h = res && res.history;
    if (!h) return null;
    if (h.status === "error") {
      await message("Its history couldn't be brought in", `“${res.name}” carries its history, but prose couldn't take it in (${h.error}). The document itself is open as it was saved.`);
      return h;
    }
    let got = h;
    if (h.status === "off") {
      const on = await openDialog({ title: "This document carries its history",
        body: `<p>“${esc(res.name)}” was exported with its history: its checkpoints and drafts. Turn on History to bring them in?</p>
          <p class="note">History keeps checkpoints of your documents on this computer (Settings ▸ History has every option). Not now, the document opens as it was saved; saving it here keeps the document, not the history it carries.</p>`,
        width: 520, buttons: [{ label: "Not Now", value: false }, { label: "Turn On History", value: true, primary: true }] });
      if (on !== true || !(await this.turnOnHistory())) return h;
      try { got = await call("history_import", res.path); } catch (e) { await message("Its history couldn't be brought in", e.message); return h; }
      if (!got) return h;
    }
    if (got.reload && got.latest && this.settings.id === got.doc) {
      await this.historyLoad({ id: got.latest });
      this.flash(`Its history came in: “${this.name}” is now its newest checkpoint`, 6000);
    } else if (got.status === "new") {
      this.flash(`Its history came in: File ▸ History… has it${got.drafts && got.drafts.length ? `, with ${got.drafts.length === 1 ? "the draft" : "the drafts"} ${got.drafts.map((n) => `“${n}”`).join(", ")}` : ""}`, 7000);
    } else if (got.status === "joined") {
      this.flash(got.drafts && got.drafts.length ? `Its other line of work came in as ${got.drafts.length === 1 ? "the draft" : "the drafts"} ${got.drafts.map((n) => `“${n}”`).join(", ")} (File ▸ History…)` : "The checkpoints it carried that this computer didn't have came in (File ▸ History…)", 7000);
    }
    this.historyDraftFollow();
    return got;
  }

  // File ▸ Restore from Backup…: one of your documents' backups on GitHub brought in (a new computer,
  // or another computer's checkpoints before backing up again), then opened. History must be on, and
  // prose signed in to GitHub (Settings ▸ History)
  async restoreFromBackup() {
    if (!this.historyOn()) {
      const on = await confirmBox("Restore from Backup", "Bringing a backup in keeps it in History, which is off. Turn it on?", "Turn On History");
      if (!on || !(await this.turnOnHistory())) return null;
    }
    let list;
    try { list = await call("backup_list"); } catch (e) { return message("Restore from Backup", e.message); }
    if (!list.length) return message("Restore from Backup", "There are no backups made by prose on your GitHub account yet.");
    const when = (t) => (t ? new Date(t).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
    const body = document.createElement("div");
    body.innerHTML = `<p>Which document's backup? Its checkpoints and drafts come into History on this computer, and the document opens.</p>
      <div class="xref-list">${list.map((b, i) => `<label class="xref-row"><input type="radio" name="backup" value="${i}" ${i === 0 ? "checked" : ""}> <b>${esc(b.title)}</b>${b.pushed ? ` <span class="note">backed up ${esc(when(b.pushed))}</span>` : ""}</label>`).join("")}</div>`;
    const i = await openDialog({ title: "Restore from Backup", body, width: 520,
      buttons: [{ label: "Cancel", value: null }, { label: "Restore", value: (dlg) => (dlg.querySelector("input:checked") || {}).value ?? null, primary: true }] });
    if (i === null || i === undefined) return null;
    const b = list[Number(i)];
    this.flash(`Bringing in the backup of “${b.title}”…`, 120000);
    let got;
    try { got = await call("backup_restore", b.owner, b.name, b.id, this.historyRestorePathForTest || null); }
    catch (e) { this.flash("", 1); return message("Restore from Backup", e.message); }
    this.flash("", 1);
    if (!got || !got.path) return null;
    if (this.settings.id === got.doc && this.path === got.path) {
      if (got.reload && got.latest) await this.historyLoad({ id: got.latest });
    } else {
      await this.openPath(got.path);
      if (got.existing && got.reload && got.latest && this.settings.id === got.doc) await this.historyLoad({ id: got.latest });
    }
    const drafts = got.drafts && got.drafts.length ? ` Its other line of work came in as ${got.drafts.length === 1 ? "the draft" : "the drafts"} ${got.drafts.map((n) => `“${n}”`).join(", ")}.` : "";
    this.flash(got.status === "unchanged" ? "This computer had all of that backup already" : `The backup of “${b.title}” came in: File ▸ History… has it.${drafts}`, 7000);
    return got;
  }

  // File ▸ Save Checkpoint… (⌥⌘S): the document saved, and kept in History with a note (named ones
  // stay until you delete them). History off: offered to be turned on first
  async saveCheckpoint() {
    if (!this.historyOn()) {
      const on = await confirmBox("Save Checkpoint", "Checkpoints are kept by History, which is off. Turn it on? prose then keeps a checkpoint of your documents each time you save and every few minutes while you edit, on this computer (Settings ▸ History has every option).", "Turn On History");
      if (!on || !(await this.turnOnHistory())) return null;
    }
    const note = await ask("Save Checkpoint", "A note for the document as it is now: a named checkpoint stays in File ▸ History… until you delete it (empty: no note)", "", "Sent to Sam for comments");
    if (note === null) return null;
    // (a Finder copy never saved: saved first, so the checkpoint is its own, not the original's)
    if (this.dirty || !this.path || await this.historyCopyUnsaved()) {
      const res = await this.save(false);
      if (!res || this.dirty) return null;
    }
    let entry;
    try { entry = await call("history_checkpoint", this.docId, this.payload(this.view.state.doc), note.trim(), this.path, this.name); }
    catch (e) { return message("Couldn't keep the checkpoint", e.message); }
    this.flash(note.trim() ? `Kept as “${note.trim()}”: File ▸ History… has it` : "Checkpoint kept: File ▸ History… has it", 5000);
    return entry;
  }

  // A copy made in the Finder, saved the first time, when Settings ▸ History says to ask: whose
  // history it keeps. "own", "share", "empty", or null (not saved)
  askCopyHistory(name) {
    return openDialog({
      title: `“${name}” is a copy of another document`,
      body: `<p>It was copied outside prose, so it has the same history as the document it was copied from. Which should it keep?</p>
        <ul class="history-copy-choices"><li><b>Its own</b>: what came before the copy, then only its own checkpoints.</li>
        <li><b>Share</b>: one history for both documents.</li><li><b>Start empty</b>: a history of its own from now on.</li></ul>
        <p class="note">Settings ▸ History can choose this for every copy.</p>`,
      width: 520, buttons: [{ label: "Cancel", value: null }, { label: "Start Empty", value: "empty" }, { label: "Share", value: "share" }, { label: "Its Own", value: "own", primary: true }],
    });
  }


  // A code box's language (bash, R, python…): shown on it, and kept for the reader
  async codeLanguage() {
    const { $from } = this.view.state.selection;
    if ($from.parent.type !== N.code_block) return this.flash("Click in a code box first");
    const pos = $from.before();
    const lang = await ask("Code Language", "What the code box holds (bash, R, python…; empty: nothing said)", $from.parent.attrs.lang || "", "bash");
    if (lang === null) return null;
    this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, null, { ...$from.parent.attrs, lang: lang.trim() }));
    return true;
  }

  // Review ▸ Annotated PDF… (pdfnotes.py reads it, pdfnotes.js places it): a co-author's notes on a
  // PDF of the document brought in, as comments, tracked changes and pictures, all theirs; Undo
  // takes them all back
  async importAnnotatedPdf(path = null) {
    if (!path) {
      try { path = await call("choose_file", "pdf"); } catch (e) { return message("Couldn't open it", e.message); }
    }
    if (!path) return null;
    this.flash(this.info.platform === "darwin" ? "Reading the PDF's notes (the first time, macOS's handwriting reader is made ready: about 20 seconds)…" : "Reading the PDF's notes…", 30000);
    let got;
    try { got = await call("read_pdf_notes", this.docId, path); } catch (e) { this.setStatus("flash", ""); return message("Couldn't read its notes", e.message); }
    this.setStatus("flash", "");
    if (got.error) return message("Couldn't read its notes", got.error);
    if (!got.notes.length) { this.flash("That PDF has no notes on it", 5000); return null; }
    const res = applyNotes(this.view.state, got.notes, { firstId: newChangeId() });
    // (one it couldn't place: a comment on the title, saying where it was)
    const unplacedThreads = {};
    if (res.unplaced.length) {
      const doc = res.tr.doc;
      let from = 1, to = 1;
      doc.descendants((n, pos) => { if (to === 1 && n.isTextblock && n.content.size) { from = pos + 1; to = pos + 1 + n.content.size; } return to === 1; });
      for (const n of res.unplaced) {
        const cid = newCommentId();
        const where = `(On page ${n.page}${n.marked ? `, at “${n.marked.slice(0, 60)}”` : ""}: prose couldn't find the place.) `;
        unplacedThreads[cid] = { thread: [{ author: n.author || "Reviewer", date: n.date || new Date().toISOString(), text: where + (n.text || n.words || n.replaces_with || ""), ...(n.image ? { image: n.image } : {}) }], resolved: false };
        if (to > from) res.tr.addMark(from, to, schema.marks.comment.create({ id: cid }));
      }
    }
    for (const [id, thread] of Object.entries({ ...res.threads, ...unplacedThreads })) this.comments.addStep(res.tr, id, thread);
    this.view.dispatch(res.tr.setMeta(suggestChangesKey, { skip: true }).scrollIntoView());
    this.markDirty();
    this.comments.render();
    if (!this.prefs.view.comments) await this.setView({ comments: true });
    const c = res.counts, plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
    const parts = [c.comment && plural(c.comment, "comment"), c.reply && plural(c.reply, "reply", "replies"), c.delete && plural(c.delete, "deletion"),
      c.insert && plural(c.insert, "insertion"), c.replace && plural(c.replace, "replacement"), c.handwriting && `${c.handwriting} handwritten`, c.drawing && plural(c.drawing, "drawing")].filter(Boolean);
    const who = [...new Set(got.notes.map((n) => n.author).filter(Boolean))].join(", ");
    const body = `<p>From <b>${esc(path.split(/[\\/]/).pop())}</b>${who ? ` (${esc(who)})` : ""}: ${esc(parts.join(", ") || "nothing to bring in")}. The deletions, insertions and replacements are tracked changes, theirs: accept or reject them as usual. ⌘Z takes it all back.</p>`
      + (res.unplaced.length ? `<p class="note">${plural(res.unplaced.length, "note")} prose couldn't place ${res.unplaced.length === 1 ? "is" : "are"} comments on the first paragraph, saying the page.</p>` : "")
      + (c.handwriting ? "" : got.notes.some((n) => n.image) && !got.reader ? `<p class="note">Handwriting comes in as pictures: this computer can't read the words.</p>` : "");
    await openDialog({ title: "Annotated PDF", body, width: 520, buttons: [{ label: "OK", value: true, primary: true }] });
    return res;
  }

  // A manuscript's cover letter (File ▸ Cover Letter…; letter.js): a document of its own beside the
  // manuscript, in the Cover Letter template, its letterhead your details (File ▸ Your Details…)
  letterMeta(forJournal = null) {
    if (!forJournal && !this.journal().letter) return null;
    const lh = this.prefs.letterhead || {};
    const j = this.info.journals[forJournal || this.settings.forJournal] || null;
    const lines = (s) => String(s || "").split(/\n/).map((x) => x.trim()).filter(Boolean);
    return {
      letterhead: { name: lh.name || this.prefs.user_name || "", position: lh.position || "", department: lh.department || "", institution: lh.institution || "",
        address: lines(lh.address), email: lh.email || "", phone: lh.phone || "" },
      date: new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }),
      recipient: j ? ["The Editors", j.name] : [],
      closing: "Sincerely,",
    };
  }

  // File ▸ Your Details…: the letterhead for letters (your name, position, where you are, how to reach you)
  async yourDetails(first = false) {
    const lh = this.prefs.letterhead || {};
    const row = (key, label, value, ph = "") => `<label class="field">${label}<input type="text" data-k="${key}" value="${esc(value || "")}" placeholder="${esc(ph)}"></label>`;
    const body = `<div class="details-ask">${first ? "<p class=\"dialog-note\">A cover letter's letterhead comes from these. They're kept for every letter, and File ▸ Your Details… changes them.</p>" : ""}
      ${row("name", "Name", lh.name || this.prefs.user_name, "Sam Rivera")}${row("position", "Position", lh.position, "PhD Candidate")}
      ${row("department", "Department", lh.department, "Department of Plant Biology")}${row("institution", "Institution", lh.institution, "Example University")}
      <label class="field">Address<textarea data-k="address" rows="2" placeholder="1 Example Road&#10;Ashby, CA 90000">${esc(lh.address || "")}</textarea></label>
      ${row("email", "Email", lh.email)}${row("phone", "Phone", lh.phone)}</div>`;
    const got = await openDialog({ title: "Your Details", body, width: 480, buttons: [{ label: "Cancel", value: null }, { label: "Save", primary: true,
      value: (dlg) => Object.fromEntries([...dlg.querySelectorAll("[data-k]")].map((el) => [el.dataset.k, el.value.trim()])) }] });
    if (!got) return null;
    try { this.prefs = await call("prefs_set", { letterhead: got }); } catch { this.prefs = { ...this.prefs, letterhead: got }; }
    if (this.journal().letter) { this.applyGeometry(); this.scheduleRender(0); }
    return got;
  }

  async coverLetter() {
    if (this.journal().letter) return this.flash("This is a letter: File ▸ Cover Letter… is the manuscript's");
    // (one already: opened)
    if (this.settings.letter && this.settings.letter.file) {
      const path = this.linkedPath(this.settings.letter.file);
      const stamp = await call("file_stamp", path).catch(() => null);
      if (stamp != null) {
        if (this.info.windows && !this.singleWindow) return call("open_window", path);
        return this.openPath(path);
      }
    }
    if (!(this.prefs.letterhead || {}).name && !(await this.yourDetails(true))) return null;
    const doc = letterDoc({ title: this.titleText(), journal: this.journal(), reviewers: {} });
    const settings = { journal: "cover_letter", role: "letter", forJournal: this.settings.journal, reviewers: { suggested: [], excluded: [] } };
    if (this.path && this.settings.id) {
      let res;
      try {
        res = await call("write_linked_document", this.docId, this.path.replace(/[\\/][^\\/]*$/, ""), `${this.name} – Cover Letter`, {
          pandoc: docToPandoc(doc, {}), review: { comments: {} }, references: [], assets: [],
          settings: { ...settings, manuscript: { file: this.path.split(/[\\/]/).pop(), docId: this.settings.id } } }, this.letterPathForTest || null);
      } catch (e) { return message("Couldn't make the letter", e.message); }
      if (!res) return null;
      const sameFolder = res.path.replace(/[\\/][^\\/]*$/, "") === this.path.replace(/[\\/][^\\/]*$/, "");
      const wasSaved = !this.dirty;
      this.settings.letter = { file: sameFolder ? res.path.split(/[\\/]/).pop() : res.path, docId: res.id };
      this.markDirty();
      if (wasSaved) await this.save(false);
      if (this.info.windows && !this.singleWindow) { await call("open_window", res.path); this.flash("The cover letter opened in a window of its own, beside this manuscript", 6000); }
      else await this.openPath(res.path);
      return res;
    }
    let res;
    try { res = await call("window_with", docToPandoc(doc, {}), settings, `Cover Letter – ${this.name}`, !this.info.windows || !!this.singleWindow); }
    catch (e) { return message("Couldn't make the letter", e.message); }
    if (res && res.opened) { this.flash("The cover letter opened in a window of its own (save the manuscript first for its fields to follow it)", 7000); return res; }
    if (res) { const old = this.docId; this.loadResult(res, true); if (old && old !== res.docId) call("close_document", old).catch(() => {}); }
    return res;
  }

  titleText(doc = this.view.state.doc) {
    return doc.firstChild && doc.firstChild.type === N.title ? doc.firstChild.textContent.trim() : "";
  }

  // A letter's fields follow its manuscript (saved): its title, journal and the article type there
  async syncLetterFields(force = false) {
    if (!this.journal().letter || !this.settings.manuscript || !this.settings.manuscript.file) return false;
    const path = this.linkedPath(this.settings.manuscript.file);
    const stamp = await call("file_stamp", path).catch(() => null);
    if (stamp == null || (!force && stamp === this.manuscriptStamp)) return false;
    let got;
    try { got = await call("read_linked_document", this.docId, path, false); } catch { return false; }
    if (!got || got.error) return false;
    this.manuscriptStamp = stamp;
    const { doc } = pandocToDoc(got.pandoc);
    const key = (got.settings || {}).journal || this.settings.forJournal;
    const changedJournal = key !== this.settings.forJournal;
    this.settings.forJournal = key;
    const values = fieldValues({ title: this.titleText(doc), journal: this.info.journals[key] || null });
    const res = updateValues(this.view.state, { [MANUSCRIPT]: { values } }, { track: false });
    if (res) this.rawDispatch(res.tr.setMeta("linkedUpdate", true).setMeta("addToHistory", false).setMeta(suggestChangesKey, { skip: true }));
    if (changedJournal) {
      this.applyGeometry();
      this.scheduleRender(0);
      const j = this.info.journals[key];
      if (j) this.flash(`The manuscript is for ${j.name} now: the letter says so (Check for Submission lists what ${j.name} asks a letter to cover)`, 8000);
    }
    return !!res || changedJournal;
  }

  // Insert ▸ Suggested Reviewers… (a letter): who to suggest and who to exclude, into the letter
  // where its journal takes them there (the submission form otherwise, unless asked)
  async letterReviewers() {
    if (!this.journal().letter) return this.flash("Suggested reviewers go in a cover letter: File ▸ Cover Letter…");
    const j = this.info.journals[this.settings.forJournal] || null;
    const mode = j && j.cover_letter ? j.cover_letter.reviewers : null;
    const r = this.settings.reviewers || { suggested: [], excluded: [] };
    const take = reviewersInLetter(mode);
    const sRow = (x = {}) => `<div class="rv-edit"><input data-f="name" placeholder="Name" value="${esc(x.name || "")}"><input data-f="institution" placeholder="Institution" value="${esc(x.institution || "")}"><input data-f="email" placeholder="Email" value="${esc(x.email || "")}"><input data-f="expertise" placeholder="Expertise" value="${esc(x.expertise || "")}"></div>`;
    const eRow = (x = {}) => `<div class="rv-edit"><input data-f="name" placeholder="Name" value="${esc(x.name || "")}"><input data-f="institution" placeholder="Institution" value="${esc(x.institution || "")}"><input data-f="reason" placeholder="Why (a conflict, a competing group)" value="${esc(x.reason || "")}" class="wide"></div>`;
    const where = !j ? "" : mode === "form" ? `${j.name} takes suggested and excluded reviewers in its submission form: kept here for that.`
      : mode === "excluded" ? `${j.name} takes suggestions in its submission form; the exclusions and why go in the letter.` : `${j.name} takes them in the letter.`;
    const body = document.createElement("div");
    body.className = "reviewers-ask";
    body.innerHTML = `<p class="dialog-note">${esc(where)}</p>
      <h3>Suggested</h3><div class="rv-list sug">${[...(r.suggested || []), {}, {}].slice(0, Math.max(3, (r.suggested || []).length + 1)).map(sRow).join("")}</div><button type="button" class="rv-more" data-k="sug">Another</button>
      <h3>To exclude</h3><div class="rv-list exc">${[...(r.excluded || []), {}].slice(0, Math.max(1, (r.excluded || []).length + 1)).map(eRow).join("")}</div><button type="button" class="rv-more" data-k="exc">Another</button>
      ${mode === "form" || mode === "excluded" ? `<label class="check"><input type="checkbox" class="rv-force"> Put ${mode === "form" ? "them all" : "the suggestions too"} in the letter as well</label>` : ""}`;
    body.querySelectorAll(".rv-more").forEach((b) => { b.onclick = () => body.querySelector(b.dataset.k === "sug" ? ".rv-list.sug" : ".rv-list.exc").insertAdjacentHTML("beforeend", b.dataset.k === "sug" ? sRow() : eRow()); });
    const read = (sel) => [...body.querySelectorAll(`${sel} .rv-edit`)].map((row) => Object.fromEntries([...row.querySelectorAll("input")].map((i) => [i.dataset.f, i.value.trim()]))).filter((x) => x.name);
    const ok = await openDialog({ title: "Suggested Reviewers", body, width: 640, buttons: [{ label: "Cancel", value: null }, { label: "Save", primary: true,
      value: () => ({ suggested: read(".rv-list.sug"), excluded: read(".rv-list.exc"), force: !!body.querySelector(".rv-force")?.checked }) }] });
    if (!ok) return null;
    this.settings.reviewers = { suggested: ok.suggested, excluded: ok.excluded };
    this.markDirty();
    const tr = withReviewers(this.view.state, this.settings.reviewers, mode, ok.force);
    if (tr) this.view.dispatch(tr.scrollIntoView());
    const inLetter = ok.force || take.suggested || take.excluded;
    this.flash(inLetter ? "The reviewers are in the letter" : `Kept for ${j ? j.name : "the journal"}'s submission form`, 5000);
    return true;
  }

  // Rename the document's file (File ▸ Rename…, or double-click the name in the title bar)
  async rename() {
    const body = document.createElement("div");
    body.innerHTML = `<label class="field">Name<span class="rename-row"><input id="rename-input" type="text" autocomplete="off" spellcheck="false"><span class="note">${esc(splitExt(this.path, this.info.docExts)[1] || this.info.docExt)}</span></span></label>`
      + `<p class="note">${this.path ? `In ${esc(dirName(this.path))}` : "Not saved yet: you'll choose where to save it next."}</p>`;
    const input = body.querySelector("input");
    input.value = this.name;
    let chosen = null;
    const ok = await openDialog({
      title: "Rename", body, width: 460,
      buttons: [{ label: "Cancel", value: null }, { label: this.path ? "Rename" : "Save…", value: () => input.value.trim(), primary: true }],
      onOpen: () => { input.focus(); input.select(); },
      validate: async (name) => {
        if (!name) return "Type a name for the file.";
        if (!this.path) {
          if (/[\\/:]/.test(name) || name.startsWith(".")) return "A file name can't start with a full stop or contain / \\ or :.";
          chosen = name;
          return null;
        }
        let res;
        try { res = await call("rename_document", this.path, name); } catch (e) { return e.message; }
        if (res.error) return res.error;
        chosen = res;
        return null;
      },
    });
    if (!ok) return null;
    if (!this.path) return this.save(true, chosen);
    this.path = chosen.path;
    this.name = chosen.name;
    this.updateTitle();
    this.sharing.present();
    this.flash(`Renamed to ${chosen.name}`);
    return chosen;
  }

  // Word drafts often use bold lines instead of heading styles: offer to make them headings
  boldHeadings() {
    const found = [];
    this.view.state.doc.forEach((node, pos) => {
      if (node.type !== N.paragraph || !node.textContent.trim() || node.textContent.length > 80) return;
      let allBold = true;
      node.forEach((child) => { if (child.isText && !child.marks.some((m) => m.type === schema.marks.strong)) allBold = false; });
      if (allBold) found.push(pos);
    });
    return found;
  }

  async offerHeadings(positions) {
    const ok = await openDialog({
      title: "Make bold lines into headings?",
      body: `<p>This Word file has ${positions.length} short paragraphs that are all bold, which usually means they're headings typed as bold text. Making them real headings puts them in the Navigation pane and gives them the template's heading style.</p>`,
      buttons: [{ label: "Leave Them", value: false }, { label: "Make Headings", value: true, primary: true }],
    });
    if (!ok) return;
    const tr = this.view.state.tr;
    for (const pos of positions) {
      const node = tr.doc.nodeAt(pos);
      if (!node) continue;
      tr.removeMark(pos + 1, pos + node.nodeSize - 1, schema.marks.strong);
      tr.setNodeMarkup(pos, N.heading, { level: 1, id: "" });
    }
    this.rawDispatch(tr);
  }

  // ---------------------------------------------------------------------------------------
  // 5. The typeset pages: render after edits, place the page breaks
  renderSettings(doc) {
    return { journal: this.settings.journal, submission: this.settings.submission, styles: this.settings.styles || {}, font: this.settings.font || null,
      numberedHeadings: this.settings.numberedHeadings ?? null, raggedRight: !!this.settings.raggedRight, hyphenate: !!this.settings.hyphenate,
      look: this.settings.look || null, cites: this.citedKeys(doc).size > 0, journalNames: this.settings.journalNames ?? null };
  }

  // (the pages are set again once the typing has paused: getting them ready takes the editor a
  // moment each time, which between keystrokes is felt as the typing sticking)
  scheduleRender(delay = 400) {
    clearTimeout(this.renderTimer);
    this.renderTimer = setTimeout(() => this.render(), delay);
    // (the typed author lines greyed or not, as a change of journal or Document Info says: typedauthors.js)
    const out = this.typedAuthorsOut();
    if (out !== this.typedAuthorsWas) {
      this.typedAuthorsWas = out;
      queueMicrotask(() => this.view && this.view.setProps({}));
    }
  }

  // Resolves once the pages show the document as it is now (a render already running is
  // followed by another, and both callers wait for that one)
  render() {
    clearTimeout(this.renderTimer);
    return new Promise((resolve) => {
      (this.renderWaiters = this.renderWaiters || []).push(resolve);
      if (this.rendering) { this.renderAgain = true; return; }
      this.renderNow();
    });
  }

  async renderNow() {
    if (!this.docId) { this.finishWaiters(); return; }
    this.rendering = true;
    this.setStatus("render", "Updating pages…");
    const state = this.view.state;
    // (the version shown: what's in the others only left off, its positions the document's: versionmarks.js)
    const printed = printedDoc(state.doc);
    const { pandoc, blocks } = docToPandoc(printed, this.meta, this.pandocOpts(printed, { markers: true }));
    const positions = new Map(blocks.map((b) => [b.id, b.positions]));
    const steps = [];   // (the changes made while it's typeset: pages.js carryStart)
    this.inflight = steps;
    const docId = this.docId;
    try {
      const res = await call("render", docId, pandoc, blocks.map((b) => ({ id: b.id, text: b.text })),
        this.renderSettings(state.doc), this.citedReferences(state.doc));
      // (a render of a document closed or switched away from meanwhile: nothing to show; the one
      // open now renders next)
      if (docId !== this.docId || res.closed) { if (docId !== this.docId) this.renderAgain = true; return; }
      if (res.error) {
        this.setStatus("render", `Pages not updated: ${res.error.split("\n")[0]}`, true);
        this.openClock.pages(false);
      } else {
        // (the pages' places, kept with the changes made since, for a click on them: pagejump.js)
        const map = pageMap(res.rev, positions, steps.map((x) => x.mapping));
        this.pageMap = map;
        const starts = res.starts.map((s) => ({ page: s.page, pos: this.mapStart(s, positions, steps, state.doc),
          ...(s.float != null ? { float: placeNow(map, s.float) } : {}) }));
        const floats = (res.floats || []).map((f) => ({ page: f.page, pos: placeNow(map, f.id), where: f.where, top: f.top, bottom: f.bottom, wide: f.wide,
          under: f.under ? this.mapStart(f.under, positions, steps, state.doc) : null }));
        const cols = (res.columns || []).map((c) => ({ page: c.page, pos: this.mapStart(c, positions, steps, state.doc) }));
        this.lastRender = res;
        this.pageCount = res.pages.length;
        // (the figures that printed away from where they sit, having gone to a page's top or bottom so
        // the text fills the page: each says so under it)
        const places = new Map();
        for (const f of res.floats || []) {
          const node = f.id < state.doc.content.size ? state.doc.nodeAt(f.id) : null;
          if (node && node.type === N.figure && node.attrs.id) places.set(node.attrs.id, { page: f.page, where: f.where });
        }
        // (only when one changed: drawing the notes again makes the browser lay the figures out again)
        const placed = new Map((res.placed || []).map((p) => [p.id, p]));   // (those given a position: figureplace.js)
        const placeKey = JSON.stringify([[...places], [...placed]]);
        // (all of it at once, the sheets padded out too, with the line being typed kept where it is)
        this.keepStill(() => {
          if (placeKey !== this.placeKey) { this.placeKey = placeKey; labels.refreshPlaces(places, placed); }
          this.rawDispatch(this.view.state.tr.setMeta(pagesKey, { starts, floats, cols }).setMeta("addToHistory", false));
          tocs.refresh();   // (the pages each entry is on)
          this.padSheets();
        });
        this.preview.update(res, this.docId);
        this.sheetDrag.relay();
        this.openClock.pages(true);
        this.setStatus("render", `Pages up to date (${((res.ms.pandoc + res.ms.typst + res.ms.map) / 1000).toFixed(2)} s)`);
        this.layoutSoon();
      }
    } catch (e) {
      // (a failed call for a document no longer open isn't this one's: no error shown for it)
      if (docId !== this.docId) this.renderAgain = true;
      else this.setStatus("render", `Pages not updated: ${e.message}`, true);
    } finally {
      this.rendering = false;
      this.inflight = null;
      if (this.renderAgain) { this.renderAgain = false; this.renderNow(); } else this.finishWaiters();
    }
  }

  finishWaiters() {
    const waiting = this.renderWaiters || [];
    this.renderWaiters = [];
    for (const w of waiting) w();
  }

  // A page's (or column's) start where it is now (pages.js startPos)
  mapStart(s, positions, steps, doc = null) { return startPos(s, positions, steps, doc); }

  // The window being resized: Pages Beside's pane kept to its share each frame (beside.js), the rest
  // (the text column, sheets, comments, figures) at most every 150 ms meanwhile and once at the end
  windowResized() {
    this.beside?.resizing();
    (this.resizePace ||= paced(() => this.layoutSoon())).poke();
  }

  layoutSoon() {
    cancelAnimationFrame(this.layoutFrame);
    this.layoutFrame = requestAnimationFrame(() => {
      if (this.liveZoom) return;   // (a pinch under way: laid out when the fingers lift, endZoom)
      this.keepStill(() => this.equalize());
      this.comments.render();
    });
  }

  equalize() {
    this.beside?.fit();   // (Pages Beside: the pane's width, the typing column's for the window and the zoom)
    this.fitAwayPane();
    this.padSheets();
  }

  // Print Layout's sheets padded out to whole pages
  padSheets() {
    if (this.prefs.view.layout !== "print" || this.liveZoom) return;
    const j = this.journal();
    const content = (j.page.height_mm - j.page.margin_mm.top - j.page.margin_mm.bottom) * MM_PX;
    equalizeSheets(this.view, content, this.zoomNow());
  }

  // Print Layout's moved figures: room in the desk left of the sheets for their pictures, the same
  // width on screen at any zoom (awayfigs.js); none when no figure is away
  fitAwayPane() {
    const any = this.prefs.view.layout === "print" && awayNow(this.view.state).length > 0;
    document.body.classList.toggle("has-away", any);
    const holder = this.el.page.parentElement, z = this.zoomNow();
    if (!any) { holder.style.paddingLeft = ""; return; }
    const w = paneWidth(this.scroller.clientWidth);
    this.el.page.style.setProperty("--away-w", `${(w / z).toFixed(2)}px`);
    this.el.page.style.setProperty("--away-gap", `${(PANE_GAP_PX / z).toFixed(2)}px`);
    this.el.page.style.setProperty("--away-z", String(z));
    holder.style.paddingLeft = `${w + PANE_GAP_PX + 16}px`;
  }

  // The address of a figure's picture
  figurePicture(a) { return a.asset && this.docId ? assetUrl(this.docId, a.asset, a.page || 1, 2) : ""; }

  // A click on a moved figure's band on its printed page's sheet, or its picture beside it: the figure
  // selected where it's typed (it opens there) and scrolled to
  pickAway(id) {
    const f = awayNow(this.view.state).find((x) => x.id === id);
    if (!f) return;
    this.jumpTo({ from: f.pos, to: f.pos + f.size, whole: true }, f.typed);
  }

  // Zoom (zoom.js): the zoom shown, set at once and saved a moment later (zoomShown until then)
  zoomNow() { return this.zoomShown ?? (this.prefs.view.zoom || 1); }

  // The page's corner on screen, without a pinch's stretch
  pageCorner() {
    const r = this.el.page.getBoundingClientRect(), l = this.liveZoom;
    return l ? { x: r.left - l.tx, y: r.top - l.ty } : { x: r.left, y: r.top };
  }

  // The zoom set on the page and the room kept for its comments right of it at that zoom (--zoom).
  // The comments hang inside the page (app.css #comments) and are scaled by --zoom as a picture: the
  // page's CSS zoom is taken off them, as WebKit would keep their small text at 9 px at least
  setZoomStyle(z) {
    this.el.page.style.zoom = String(z);
    this.el.comments.style.zoom = String(1 / z);
    this.el.page.parentElement.style.setProperty("--zoom", String(z));
  }

  // The room for the page in the window at zoom z: w for the page and its comments' column together;
  // aside: that column's width (the gap and the cards) at 100%, zoomed as the page is (app.css
  // --comments-room; 0 when the comments aren't shown)
  pageRoom() {
    const cs = getComputedStyle(this.el.page.parentElement);
    const aside = parseFloat(cs.getPropertyValue("--comments-room")) || 0, edge = parseFloat(cs.getPropertyValue("--comments-edge")) || 0;
    return { w: this.scroller.clientWidth - parseFloat(cs.paddingLeft) - edge, aside,
      h: this.scroller.clientHeight - parseFloat(cs.paddingTop) - 18 };
  }

  // Whether the page (and its comments) fits across the window at zoom z (then it sits in the middle)
  pageFits(z) {
    const room = this.pageRoom();
    return (this.el.page.offsetWidth + room.aside) * z <= room.w + 0.5;
  }

  // What stays put as the zoom changes by key or button: the cursor if it's in view, else the window's middle
  zoomAnchor() {
    const r = this.scroller.getBoundingClientRect();
    try {
      const c = this.view.coordsAtPos(this.view.state.selection.head);
      if (c.top >= r.top && c.bottom <= r.bottom && c.left >= r.left && c.right <= r.right) return { x: c.left, y: (c.top + c.bottom) / 2 };
    } catch { /* (not laid out yet) */ }
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  // A zoom set at once (keys, buttons, the Zoom box, a slider's drag let go), `at` kept where it is on screen
  zoomTo(z, at = null) {
    if (this.liveZoom) this.endZoom();
    z = clampZoom(z);
    const p = at || this.zoomAnchor(), z0 = this.zoomNow(), before = this.pageCorner(), spot = this.zoomSpot(p.x, p.y, z0);
    this.zoomShown = z;
    this.setZoomStyle(z);
    const after = this.pageCorner();
    this.scroller.scrollLeft += anchorShift(p.x, before.x, z0, after.x, z);
    this.scroller.scrollTop += anchorShift(p.y, before.y, z0, after.y, z);
    this.zoomSet(spot);
  }

  // The text at a spot (x, y) on screen at zoom z, to put it back there after the zoom: the lines
  // break a hair differently at another size, and the sheets are filled out again
  zoomSpot(x, y, z) {
    try {
      const hit = this.view.posAtCoords({ left: x, top: y });
      if (!hit) return null;
      const c = this.view.coordsAtPos(hit.pos);
      return { pos: hit.pos, x, y, dx: x - c.left, dy: y - c.top, z };
    } catch { return null; }
  }

  // A pinch, a ⌘-wheel turn or the slider being dragged: the page stretched as a picture, (x, y) kept
  // still (or the page's middle, once it'll fit across the window and sit there)
  zoomBy(f, x, y) {
    const z = this.zoomNow(), l = this.liveZoom || { tx: 0, ty: 0, k: 1 };
    f = clampZoom(z * l.k * f, true) / (z * l.k);
    // (fitting: about the middle of the page and its comments, which sit in the middle once it's set)
    const c = this.pageCorner(), w = this.el.page.offsetWidth + this.pageRoom().aside;
    const qx = this.pageFits(clampZoom(z * l.k * f)) ? l.tx + (l.k * w * z) / 2 : x - c.x;
    this.liveZoom = { ...liveStep(l, qx, y - c.y, f), x: c.x + qx, y };
    const s = this.el.page.style;
    s.transformOrigin = "0 0";
    s.transform = `translate(${this.liveZoom.tx / z}px, ${this.liveZoom.ty / z}px) scale(${this.liveZoom.k})`;
    this.showZoom(z * this.liveZoom.k);
  }

  // The fingers lifted (or the wheel still, the slider let go): the zoom set for real, the same spot in place
  endZoom() {
    const l = this.liveZoom;
    if (!l) return;
    const z0 = this.zoomNow(), c = this.pageCorner(), z = clampZoom(z0 * l.k), spot = this.zoomSpot(l.x, l.y, z0 * l.k);
    this.liveZoom = null;
    const s = this.el.page.style;
    s.transform = "";
    s.transformOrigin = "";
    this.zoomShown = z;
    this.setZoomStyle(z);
    const after = this.pageCorner();
    this.scroller.scrollLeft += anchorShift(l.x, c.x + l.tx, z0 * l.k, after.x, z);
    this.scroller.scrollTop += anchorShift(l.y, c.y + l.ty, z0 * l.k, after.y, z);
    this.zoomSet(spot);
  }

  // After a zoom: the sheets filled out, the text that was at the spot put back there (across only
  // while the page is wider than the window), comments and status bar; remembered (prefs) a moment later
  zoomSet(spot = null) {
    this.equalize();
    if (spot) {
      try {
        const c = this.view.coordsAtPos(spot.pos), k = this.zoomNow() / spot.z;
        if (!this.pageFits(this.zoomNow())) this.scroller.scrollLeft += c.left + spot.dx * k - spot.x;
        this.scroller.scrollTop += c.top + spot.dy * k - spot.y;
      } catch { /* (not laid out yet) */ }
    }
    this.showZoom();
    this.layoutSoon();
    clearTimeout(this.zoomSaveTimer);
    this.zoomSaveTimer = setTimeout(() => { if (!this.liveZoom) this.setView({ zoom: this.zoomNow() }).catch(() => {}); }, 300);
  }

  // Page Width (the page's width filling the window) or Whole Page (one page, the one in view, all of it)
  zoomFit(kind) {
    // (the page and its comments' column, when shown, both in the window: Word's Page Width with its markup)
    const room = this.pageRoom(), w = this.el.page.offsetWidth;
    if (kind !== "page") return this.zoomTo(fitWidthZoom(room.w, w, room.aside));
    const j = this.journal(), r = this.scroller.getBoundingClientRect();
    let page = this.viewPage || 1;
    try {
      const x = this.view.dom.getBoundingClientRect().left + 40, y = r.top + r.height / 2;
      const hit = this.view.posAtCoords({ left: x, top: y });
      const mid = this.view.dom.getBoundingClientRect();
      if (hit) page = bandPageAt(mid.left + mid.width / 2, y) ?? pageAt(this.view.state, hit.pos);
    } catch { /* (the middle of the window off the text) */ }
    this.zoomTo(wholePageZoom(room.w, room.h, w, j.page.height_mm * MM_PX, room.aside));
    // (that page's top at the top of the window: its sheet's in Print Layout, its first line in Pages Beside)
    let top = this.el.page.getBoundingClientRect().top;
    if (page > 1) {
      const sheet = this.el.page.querySelectorAll(".pb-print .pb-top")[page - 2];
      const s = pagesKey.getState(this.view.state).starts.find((x) => x.page === page);
      try { top = sheet ? sheet.getBoundingClientRect().top : s && s.pos != null ? this.view.coordsAtPos(s.pos).top - 8 : top; } catch { /* (as it was) */ }
    }
    this.scroller.scrollTop += top - r.top - parseFloat(getComputedStyle(this.el.page.parentElement).paddingTop);
  }

  // View ▸ Zoom… (or the percentage in the status bar): Word's Zoom box
  async zoomDialog() {
    const now = Math.round(this.zoomNow() * 100);
    const radio = (value, label, on) => `<label><input type="radio" name="zoom-to" value="${value}"${on ? " checked" : ""}> ${label}</label>`;
    const body = `<div class="zoom-box"><div class="zoom-choices">${ZOOM_PRESETS.map((p) => radio(p, `${Math.round(p * 100)}%`, Math.round(p * 100) === now)).join("")}`
      + `${radio("width", "Page Width")}${radio("page", "Whole Page")}</div>`
      + `<label class="zoom-percent">Percent: <input type="number" min="10" max="500" step="1" value="${now}"> %</label></div>`;
    const got = await openDialog({ title: "Zoom", body, width: 300,
      buttons: [{ label: "Cancel", value: null }, { label: "OK", primary: true, value: (dlg) => ({
        to: dlg.querySelector('[name="zoom-to"]:checked')?.value, pct: Number(dlg.querySelector(".zoom-percent input").value) }) }],
      validate: (v) => (v.to === "width" || v.to === "page" || (v.pct >= 10 && v.pct <= 500) ? null : "Type a zoom from 10% to 500%"),
      onOpen: (dlg) => {
        const pct = dlg.querySelector(".zoom-percent input");
        for (const r of dlg.querySelectorAll('[name="zoom-to"]')) r.onchange = () => { if (!Number.isNaN(Number(r.value))) pct.value = Math.round(Number(r.value) * 100); };
        pct.oninput = () => { for (const r of dlg.querySelectorAll('[name="zoom-to"]')) r.checked = false; };
        pct.focus();
        pct.select();
      } });
    this.view.focus();
    if (!got) return;
    if (got.to === "width" || got.to === "page") this.zoomFit(got.to);
    else this.zoomTo(got.pct / 100);
  }

  // The status bar's zoom: − slider + and the percentage, made once and kept, so a drag of the
  // slider isn't cut short as the rest of the status bar is drawn again. The percentage is labapp's
  // zoom box (27 Nov 2026, the same in mosaic): a click selects it to type over,
  // Enter, Tab or a click elsewhere sets the zoom typed (past 10%–500%: the limit), Escape puts it
  // back; its ▾ lists 50%–200%, Page Width and Whole Page. (The Zoom box itself: View ▸ Zoom… and
  // the View tab's Zoom.)
  zoomBar() {
    if (this.el.zoomBar) return this.el.zoomBar;
    const bar = document.createElement("span");
    bar.className = "zoom";
    bar.innerHTML = `<button data-z="-" title="Zoom Out (${keyLabel("⌘−")})" aria-label="Zoom Out">−</button>`
      + `<span class="zoom-track"><input type="range" min="0" max="${SLIDER_MAX}" step="1" aria-label="Zoom" title="Zoom (double-click: 100%)"><span class="zoom-mark" title="100%"></span></span>`
      + `<button data-z="+" title="Zoom In (${keyLabel("⌘+")})" aria-label="Zoom In">+</button>`;
    for (const b of bar.querySelectorAll("[data-z]")) b.onclick = () => this.run(b.dataset.z === "+" ? "zoomIn" : "zoomOut");
    this.el.zoomBox = makeZoomBox(document, {
      zoom: () => this.zoomNow(), set: (z) => this.zoomTo(z), min: ZOOM_MIN, max: ZOOM_MAX,
      entries: [...ZOOM_PRESETS.map((z) => ({ zoom: z })), "-",
        { label: "Page Width", run: () => this.zoomFit("width") }, { label: "Whole Page", run: () => this.zoomFit("page") }],
      done: () => this.view.focus(),
      title: "Zoom: click to type a zoom (10% to 500%); ▾ for 50%–200%, Page Width and Whole Page",
    });
    this.el.zoomBox.el.classList.add("zoom-pct");
    this.el.zoomBox.el.dataset.noSymbols = "";   // (typed codes and held keys' symbols: the document's and text boxes', not a zoom's)
    bar.append(this.el.zoomBox.el);
    const slider = bar.querySelector("input");
    slider.oninput = () => {
      if (!this.liveZoom) this.sliderAt = this.zoomAnchor();
      const z = this.zoomNow() * (this.liveZoom ? this.liveZoom.k : 1);
      this.zoomBy(sliderToZoom(slider.value) / z, this.sliderAt.x, this.sliderAt.y);
    };
    slider.onchange = () => { this.endZoom(); this.view.focus(); };
    slider.ondblclick = () => { this.zoomTo(1); this.view.focus(); };
    bar.querySelector(".zoom-mark").onclick = () => { this.zoomTo(1); this.view.focus(); };
    this.el.zoomBar = bar;
    this.showZoom();
    return bar;
  }

  // The status bar's zoom showing z (a pinch's as it goes)
  showZoom(z = this.zoomNow()) {
    const bar = this.el.zoomBar;
    if (!bar) return;
    this.el.zoomBox.show(z);
    const slider = bar.querySelector("input");
    if (document.activeElement !== slider || !this.liveZoom) slider.value = String(zoomToSlider(z));
  }

  onScroll() {
    clearTimeout(this.scrollTimer);
    this.scrollTimer = setTimeout(() => this.updateStatus(), 60);
  }

  goTo(pos) {
    const v = this.view;
    const $pos = v.state.doc.resolve(Math.min(pos + 1, v.state.doc.content.size));
    v.dispatch(v.state.tr.setSelection(TextSelection.near($pos)).scrollIntoView());
    v.focus();
    const coords = v.coordsAtPos(v.state.selection.from);
    const r = this.scroller.getBoundingClientRect();
    this.scroller.scrollTop += coords.top - r.top - 80;
  }

  // A page's top in the text: what's printed first on it (a figure moved to its top, or where its
  // text starts, partway through a paragraph begun on the page before)
  goToPage(page) {
    const { starts } = pagesKey.getState(this.view.state);
    const s = starts.find((x) => x.page === page);
    const doc = this.view.state.doc;
    if (!s || (page === 1 && s.float == null)) return this.jumpTo(null, page);
    if (s.float != null) return this.jumpTo(targetAt(doc, s.float), page);
    return s.pos == null ? null : this.jumpTo(targetAt(doc, s.pos), page);
  }

  // A click on a page in Typeset Pages, at (fx, fy) as a share of the page's width and height: what's
  // under the pointer (render.py page_spot), by the map of the pages on screen; that page's top when
  // the map isn't known (yet)
  async pageClick(page, fx, fy) {
    const map = this.pageMap, docId = this.docId;
    let spot = null;
    if (map && docId) {
      try { spot = await call("page_spot", docId, map.rev, page - 1, fx, fy); } catch { spot = null; }
    }
    if (docId !== this.docId || !this.view) return null;
    if (!spot || spot.rev !== map.rev) return this.goToPage(page);
    if (spot.kind === "top" && spot.id == null) return this.jumpTo(null, page);
    return this.jumpTo(spotTarget(this.view.state.doc, map, spot) || null, page);
  }

  // Jumped to (Typeset Pages): the cursor there (a figure or table selected whole), scrolled near the
  // top of the window (below the Find bar when that's open), lit up for a moment; null: the document's
  // top. The pages pane keeps that page marked until the text is scrolled.
  jumpTo(t, page) {
    const v = this.view;
    const doc = v.state.doc;
    let tr = v.state.tr;
    if (!t) {
      tr = tr.setSelection(TextSelection.atStart(doc));
    } else if (t.whole) {
      try { tr = tr.setSelection(NodeSelection.create(doc, t.from)); } catch { tr = tr.setSelection(TextSelection.near(doc.resolve(t.from))); }
    } else {
      tr = tr.setSelection(TextSelection.near(doc.resolve(t.from)));
    }
    v.dispatch(tr.setMeta("addToHistory", false));
    v.focus();
    if (!t) this.scroller.scrollTop = 0;
    else {
      try {
        const dom = t.whole ? v.nodeDOM(t.from) : null;
        const top = dom && dom.getBoundingClientRect ? dom.getBoundingClientRect().top : v.coordsAtPos(v.state.selection.from).top;
        const bar = document.getElementById("find-bar");
        const cover = bar && !bar.hidden ? bar.getBoundingClientRect() : null;
        this.scroller.scrollTop += nearTopDelta(top, this.scroller.getBoundingClientRect(), cover);
      } catch { /* (not laid out yet) */ }
      v.dispatch(v.state.tr.setMeta(jumpKey, t).setMeta("addToHistory", false));
      clearTimeout(this.jumpFlashTimer);
      this.jumpFlashTimer = setTimeout(() => { if (this.view) this.view.dispatch(this.view.state.tr.setMeta(jumpKey, { clear: true }).setMeta("addToHistory", false)); }, 1600);
    }
    // (the page clicked stays marked in the pane, and in the status bar, until the text is scrolled)
    this.jumpedTo = { page, top: this.scroller.scrollTop };
    this.viewPage = page;
    this.updateStatus();
    return t;
  }

  // ---------------------------------------------------------------------------------------
  // 6. View: Pages Beside or Print Layout, panes, zoom, the journal's page
  journal() { return this.info.journals[this.settings.journal] || this.info.journals.nature; }

  async setView(changes) {
    this.prefs = await call("prefs_set", { view: changes });
    this.applyView();
    if ("markup" in changes) {
      this.view.setProps({});   // (Original is read only)
      if (changes.markup === "original") this.flash("Original: the text before the changes, read only (All Markup to edit)", 5000);
    }
    if ("breakMarks" in changes) this.rawDispatch(this.view.state.tr.setMeta(pagesKey, { marks: this.breakMarks() }).setMeta("addToHistory", false));
    if ("otherCursors" in changes) this.together.cursorsTurned();
    if ("layout" in changes) {
      this.rawDispatch(this.view.state.tr.setMeta(pagesKey, { mode: this.pagesMode() }).setMeta("addToHistory", false));
      this.fitAwayPane();   // (the room for moved figures' pictures: Print Layout only)
      this.besideHint();
    }
    this.layoutSoon();
    this.refreshUI();
  }

  // The view: Pages Beside (the default: a clean column to type in, the typeset pages large beside
  // it, or hidden, beside.js) or Print Layout (sheets of paper). Draft is no more: a view saved as
  // Draft is Pages Beside with the pages hidden (api.py moves the prefs; beside.js hiddenPref).
  layoutNow() {
    return this.prefs.view.layout === "print" ? "print" : "beside";
  }

  // The text's page breaks: sheets in Print Layout, dotted lines in Pages Beside (pages.js names
  // that mode "draft", after the view that had it first)
  pagesMode() { return this.layoutNow() === "print" ? "print" : "draft"; }

  // View ▸ Break Markers: the dotted "Page 4" and dashed "Column 2" lines in the text (Print Layout's
  // sheets stay as they are). Off, the text runs on across them; the pages are typeset as before
  breakMarks() { return this.prefs?.view?.breakMarks !== false; }

  // View ▸ Typeset Pages ticked: in Pages Beside, the pages not hidden; in Print Layout, its pane shown
  typesetPagesShown() {
    return this.layoutNow() === "beside" ? !(this.beside && this.beside.hiddenNow()) : !!this.prefs.view.pages;
  }

  // The page the cursor is on (pages.js pageAt: a look through the pages' starts)
  cursorPage() { return pageAt(this.view.state, this.view.state.selection.from); }

  // View ▸ Typeset Pages: shows or hides the pane; in Pages Beside, hides or shows the pages there
  // (the text then has the window to itself), staying in Pages Beside (beside.js toggle)
  togglePages() {
    if (this.layoutNow() === "beside" && this.beside) return this.beside.toggle();
    return this.setView({ pages: !this.prefs.view.pages });
  }

  // The first time Pages Beside is shown: one line on how it works and where the other views are;
  // and once for a view saved as Draft (draftMoved, api.py): it's here now, with the pages hidden
  besideHint() {
    const moved = !!this.prefs.view.draftMoved;
    if (this.layoutNow() !== "beside" || (this.prefs.besideHint && !moved) || this.besideHinted) return;
    this.besideHinted = true;
    const before = this.prefs.view.layoutBefore;
    const back = before === "print" ? " View ▸ Print Layout brings back the sheets." : " Print Layout is in View.";
    const lead = moved || before === "draft"
      ? "Draft is now Pages Beside with the pages hidden: the same clean column. The arrow on the bar at the right (or View ▸ Typeset Pages) shows the pages beside it."
      : `Pages Beside: type on the left, the typeset pages on the right; drag the bar between them to resize, or click its arrow to hide them.${back}`;
    setTimeout(() => this.flash(lead, 10000), 600);
    this.prefs.view.draftMoved = false;
    call("prefs_set", { besideHint: true, view: { draftMoved: false } }).then((p) => { this.prefs.besideHint = p.besideHint; }).catch(() => {});
  }

  applyView() {
    const v = this.prefs.view;
    const layout = this.layoutNow();
    document.body.classList.toggle("layout-print", layout === "print");
    document.body.classList.toggle("layout-beside", layout === "beside");
    if (this.el.page) requestAnimationFrame(() => versions.fitVersionTags(this.el.page));   // (the versions' tags, in their margin now)
    document.body.classList.toggle("show-pages", !!v.pages || layout === "beside");
    document.body.classList.toggle("show-nav", !!v.navigation);
    document.body.classList.toggle("show-comments", !!v.comments);
    // Markup, as Word shows it: All Markup, Simple Markup (the text as if accepted, a bar by each
    // changed paragraph), No Markup, Original (as if rejected; read only)
    const markup = this.sideBySide ? "all" : v.markup || "all";   // (Side by Side draws the changes its own way: sidebyside.js)
    for (const m of ["all", "simple", "none", "original"]) document.body.classList.toggle(`markup-${m}`, markup === m);
    this.setZoomStyle(this.zoomNow());
    this.applyGeometry();
    this.beside?.fit();   // (Pages Beside: the pane's width and the typing column's, at once)
  }

  applyGeometry() {
    const j = this.journal();
    const p = j.page, t = j.text, s = this.el.page.style;
    s.setProperty("--page-w", `${p.width_mm}mm`);
    s.setProperty("--mt", `${p.margin_mm.top}mm`); s.setProperty("--mb", `${p.margin_mm.bottom}mm`);
    s.setProperty("--ml", `${p.margin_mm.left}mm`); s.setProperty("--mr", `${p.margin_mm.right}mm`);
    // (the main text's: the journal's, or the document's own font for all its text)
    const normal = this.styleDefault("normal");
    s.setProperty("--font", fontStack(normal.font || t.font)); s.setProperty("--size", `${normal.size || t.size_pt}pt`);
    const leading = this.settings.submission ? t.submission_leading_em : t.leading_em;
    s.setProperty("--line", String(1 + leading));
    s.setProperty("--body-align", this.settings.raggedRight ? "left" : "justify");
    s.setProperty("--body-hyphens", this.settings.hyphenate ? "auto" : "manual");   // (Layout ▸ Hyphenate)
    s.setProperty("--para", `${t.spacing_em}em`);
    for (const key of Object.keys(j.styles)) {
      const st = this.styleDefault(key);
      s.setProperty(`--${key}-font`, fontStack(st.font));
      s.setProperty(`--${key}-size`, `${st.size}pt`);
    }
    // A template's own look (a house template), or a General document's theme: heading colour,
    // title, captions, bold references
    const look = this.docLook();
    const set = (name, value) => (value ? s.setProperty(name, value) : s.removeProperty(name));
    set("--h1-color", look["h1-color"]);
    set("--h1-color-dark", lighten(look["h1-color"], 0.55));
    set("--h3-style", look["h3-italic"] === false ? "normal" : "");
    set("--title-align", look["title-align"]);
    set("--title-weight", look["title-bold"] === false ? "normal" : "");
    set("--par-indent", look["paragraph-indent-mm"] ? `${look["paragraph-indent-mm"]}mm` : "");   // (parindent.js)
    // (legends: the Legend style, set above: a template's own look for them over the journal's, the
    // document's own Legend font or size over both: styleDefault)
    this.el.page.classList.toggle("xref-bold", !!look["xref-bold"]);
    // (a cover letter: its letterhead, date, addressee and signature on the page too, as the template
    // adds them, in grey: File ▸ Your Details… changes them)
    const letter = this.letterMeta();
    this.el.page.classList.toggle("letter-page", !!letter);
    // (CSS content: its own quotes and backslashes escaped, \A a new line; blank lines between the parts)
    const q = (lines) => `"${lines.filter((x) => x != null).map((x) => String(x).replace(/["\\]/g, "\\$&")).join("\\A ").replace(/(\\A ){3,}/g, "\\A \\A ")}"`;
    if (letter) {
      const lh = letter.letterhead;
      const opt = (x) => x || null;   // (a detail left empty: no line; "" is a blank line between the parts)
      set("--letter-head", q([lh.name || "Your name (File ▸ Your Details…)", opt(lh.position), opt([lh.department, lh.institution].filter(Boolean).join(", ")),
        ...(lh.address || []), opt([lh.email, lh.phone].filter(Boolean).join(" · ")), "", letter.date, "", ...letter.recipient]));
      set("--letter-sign", q([letter.closing, "", "", lh.name || "Your name", opt(lh.position), opt(lh.institution)]));
    } else { s.removeProperty("--letter-head"); s.removeProperty("--letter-sign"); }
  }

  // ---------------------------------------------------------------------------------------
  // Fonts: the Font and Size menus change the selected text (as in Word); their last item
  // changes the whole style the cursor is in (all Normal text, all Heading 1s...)
  // (in a figure's legend, a table's caption or a data file's legend: the Legend style, docstyles.js)
  styleKey(state) { return styleKey(state); }

  styleName(key) { return STYLE_NAMES[key]; }

  // (the document's own: its Font for Whole Document, then each style's own font or size: docstyles.js)
  styleDefault(key) { return styleDefault(this.journal(), documentStyles(this.journal(), this.settings), key, this.docLook()); }

  // Home ▸ Styles drawn as the journal or layout prints each style (stylegallery.js)
  galleryLooks() {
    const styles = Object.fromEntries(GALLERY_STYLES.map((k) => [k, this.styleDefault(k)]));
    return galleryLooks({ styles, look: this.docLook(), numbered: this.numberedHeadings(), thesis: !!this.journal().thesis, dark: (c) => lighten(c, 0.55) });
  }

  // The template's own look, with a General document's theme over it
  docLook() {
    const j = this.journal();
    return { ...(j.look || {}), ...(j.key === "general" ? this.settings.look || {} : {}) };
  }

  // The font (or size) of the selection: "" when it's mixed
  currentText(state, name) {
    const type = schema.marks[name];
    const prop = name === "font" ? "family" : "pt";
    const def = this.styleDefault(this.styleKey(state))[name === "font" ? "font" : "size"];
    const { from, to, empty, $from } = state.selection;
    if (empty) {
      const m = type.isInSet(state.storedMarks || $from.marks());
      return m ? m.attrs[prop] : def;
    }
    const seen = new Set();
    state.doc.nodesBetween(from, to, (node) => {
      if (node.isText) { const m = type.isInSet(node.marks); seen.add(m ? m.attrs[prop] : def); }
      return true;
    });
    return seen.size === 1 ? [...seen][0] : "";
  }

  applyTextMark(name, value) {
    const v = this.view, st = v.state, type = schema.marks[name];
    const prop = name === "font" ? "family" : "pt";
    const def = this.styleDefault(this.styleKey(st))[name === "font" ? "font" : "size"];
    const same = value === def || (name === "size" && Number(value) === Number(def));
    const { from, to, empty } = st.selection;
    let tr = st.tr;
    if (empty) {
      tr = same ? tr.removeStoredMark(type) : tr.addStoredMark(type.create({ [prop]: value }));
    } else {
      tr = tr.removeMark(from, to, type);
      if (!same) tr = tr.addMark(from, to, type.create({ [prop]: value }));
    }
    v.dispatch(tr);
    v.focus();
  }

  useForStyle(name, value) {
    if (this.offNow("settings")) return;
    // (one step ⌘Z takes back; baseDispatch puts it into the settings)
    const key = this.styleKey(this.view.state);
    const own = (this.settings.styles || {})[key] || {};
    this.rawDispatch(styleChange(this.view.state, this.settings.styles, key, { ...own, [name === "font" ? "font" : "size"]: value })
      .setMeta(suggestChangesKey, { skip: true }));
    this.flash(`${this.styleName(key)} text is now ${name === "font" ? value : value + " pt"}`);
    this.view.focus();
  }

  fontOptions(state) {
    const current = this.currentText(state, "font");
    const fonts = [...this.info.fonts];
    if (current && !fonts.includes(current)) fonts.unshift(current);
    const opts = [];
    if (!current) opts.push({ value: "", label: "" });
    for (const f of fonts) opts.push({ value: f, label: f, style: `font-family: ${fontStack(f)}` });
    const key = this.styleKey(state);
    opts.push({ value: "__sep", label: "──────────", disabled: true });
    opts.push({ value: "__style", label: `Use ${current || "this font"} for all ${this.styleName(key)} text` });
    return opts;
  }

  sizeOptions(state) {
    const current = this.currentText(state, "size");
    const sizes = [...this.info.sizes];
    if (current !== "" && !sizes.includes(Number(current))) sizes.push(Number(current));
    sizes.sort((a, b) => a - b);
    const opts = [];
    if (current === "") opts.push({ value: "", label: "" });
    for (const n of sizes) opts.push({ value: String(n), label: String(n) });
    opts.push({ value: "__other", label: "Other…" });
    opts.push({ value: "__sep", label: "──────", disabled: true });
    opts.push({ value: "__style", label: `Use ${current === "" ? "this size" : current + " pt"} for all ${this.styleName(this.styleKey(state))} text` });
    return opts;
  }

  chooseFont(value) {
    const st = this.view.state;
    if (value === "__style") {
      const f = this.currentText(st, "font");
      if (f) this.useForStyle("font", f);
    } else if (value && !value.startsWith("__")) {
      this.applyTextMark("font", value);
    }
    this.refreshUI();
  }

  async chooseSize(value) {
    const st = this.view.state;
    if (value === "__style") {
      const n = this.currentText(st, "size");
      if (n !== "") this.useForStyle("size", Number(n));
    } else if (value === "__other") {
      const typed = await ask("Font Size", "Size in points", String(this.currentText(st, "size") || 12));
      const n = Number(typed);
      if (typed != null && n >= 4 && n <= 200) this.applyTextMark("size", Math.round(n * 2) / 2);
    } else if (value && !value.startsWith("__")) {
      this.applyTextMark("size", Number(value));
    }
    this.refreshUI();
  }

  // ---------------------------------------------------------------------------------------
  // Journals: every journal in mosaic, grouped by publisher
  journalHere(key) { return journalHere(this, key); }   // (fetched if it isn't on this computer)

  // (away: with those prose knows of that aren't on this computer, marked; journalHere fetches one chosen)
  journalOptions({ away = false } = {}) {
    const missing = away ? awayJournals(this) : [];
    const all = [...Object.values(this.info.journals), ...missing];
    const order = (j) => (j.key === "general" ? "zzz" : `${j.publisher} ${j.name}`);
    return all.sort((a, b) => order(a).localeCompare(order(b))).map((j) => ({
      value: j.key, label: missing.includes(j) ? `${j.name} (${NOT_HERE})` : j.name, group: j.key === "general" ? "Other" : j.publisher,
    }));
  }

  // The pages, numbers, blocks and references as the document's settings have them now
  settingsTaken() {
    this.applyJournalStyle();
    this.applyThesis();
    this.applyGeometry();
    labels.refresh(computeNumbers(this.view.state.doc));
    this.refreshNumbers();
    this.scheduleRender(0);
    this.refreshUI();
    authorBlocks.refresh();
    this.refreshBibliography(true);
    this.refreshCitationTexts(true);
  }

  // (a co-author's setting used, or yours again: what's drawn from it too. settingchoice.js)
  settingChosen(key) {
    if (key === "versions") { versions.loadVersions(this); versions.redrawVersions(this); }
    if (key === "terms") setTerms(this, this.settings.terms || []);
    if (key === "abbreviations") this.redrawAbbreviations();
    if (key === "exchanges") this.grammar?.run();
    this.wcDoc = null;
    this.settingsTaken();
  }

  // Writing together: the settings as whoever started has them now (livesession.js)
  liveSettings(settings) {
    const here = this.settings, away = settings.journal && !this.info.journals[settings.journal], waited = here.journalWanted;
    for (const k of Object.keys(here)) if (!(k in settings)) delete here[k];
    Object.assign(here, settings, away ? { journalWanted: settings.journal, journal: this.info.journals[here.journal] ? here.journal : "general" } : {});
    versions.loadVersions(this);
    versions.redrawVersions(this);
    this.applyThesis();
    this.redrawAbbreviations();
    this.settingsTaken();
    if (here.journalWanted && here.journalWanted !== waited) documentJournal(this, here.journalWanted, here.journalVersion).catch(() => {});   // (got from the library, as for a document that opens)
  }

  // (view: a version shown in its journal, versions.js: not a change to the document, nor the journal new ones start in)
  setJournal(key, { view = false } = {}) {
    if (!this.info.journals[key] || key === this.settings.journal) return;
    this.settings.journal = key;
    this.settings.journalName = this.info.journals[key].user || this.info.journals[key].library ? this.info.journals[key].name : undefined;   // (said where it's missing)
    this.settings.journalVersion = this.info.journals[key].library_version || undefined;   // (a library journal: the version it was set with)
    delete this.settings.journalWanted;
    this.settingsTaken();
    if (!view) this.markDirty();
    if (view) return;
    call("prefs_set", { last_journal: key }).then((p) => { this.prefs = p; }).catch(() => {});
    this.flash(`Journal: ${this.journal().name}`);
  }

  // Which journal? (a searchable list, grouped by publisher; My Journals… adds one of your own and
  // comes back to the list)
  async chooseJournal(current, title, label) {
    for (;;) {
      const key = await this.chooseJournalOnce(current, title, label);
      if (key && key.startsWith("__find")) { const found = await findJournal(this, key.slice(7)); if (found) return found; continue; }
      if (key === "__all") { await downloadAll(this); continue; }
      if (key !== "__mine") {   // (one not on this computer: fetched, or the list again)
        const here = await journalHere(this, key);
        if (here || !key) return here;
        current = key;
        continue;
      }
      const added = await this.myJournals();
      if (added) current = added;
    }
  }

  chooseJournalOnce(current, title, label) {
    const body = document.createElement("div");
    body.className = "journal-picker";
    const groups = new Map();
    const missing = new Map(awayJournals(this).map((j) => [j.key, j]));
    for (const o of this.journalOptions({ away: true })) {
      if (!groups.has(o.group)) groups.set(o.group, []);
      groups.get(o.group).push(missing.get(o.value) || this.info.journals[o.value]);
    }
    body.innerHTML = `<input type="search" placeholder="Search journals" autocomplete="off"><div class="journal-list">${[...groups.entries()].map(([g, js]) =>
      `<div class="journal-group">${esc(g)}</div>${js.map((j) => `<label class="journal-row" data-name="${esc((j.name + " " + j.publisher).toLowerCase())}"><input type="radio" name="journal" value="${esc(j.key)}" ${j.key === current ? "checked" : ""}> <span>${esc(j.name)}${j.library || missing.has(j.key) ? badgeHtml(j.verified) : ""}${missing.has(j.key) ? ` <span class="note journal-away">${NOT_HERE}</span>` : ""}</span><span class="note">${missing.has(j.key) ? esc(String(j.summary || "").split("; ").slice(0, 2).join(" · ")) : `${j.paper === "letter" ? "US Letter" : "A4"}${Object.keys(j.figure_widths_mm).length ? (j.figure_any_width ? ` · figures any size up to ${j.figure_max_width_mm || Math.max(...Object.values(j.figure_widths_mm))} × ${j.figure_depth_mm} mm` : " · figures " + Object.values(j.figure_widths_mm).join(" / ") + " mm") : ""}${!j.latex ? " · no LaTeX template" : j.latex_provisional ? " · LaTeX template provisional" : ""}`}</span></label>`).join("")}`).join("")}</div>`;
    const search = body.querySelector("input[type=search]");
    body.insertAdjacentHTML("beforeend", `<p class="note journal-here">${esc(hereText(this))}</p>`);
    search.addEventListener("input", () => {
      const q = search.value.toLowerCase().trim();
      for (const row of body.querySelectorAll(".journal-row")) row.style.display = !q || row.dataset.name.includes(q) ? "" : "none";
    });
    return openDialog({
      title, body, width: 520,
      buttons: [{ label: "My Journals…", value: "__mine" }, ...(missing.size ? [{ label: "Download All", value: "__all" }] : []), { label: "Find a Journal…", value: (dlg) => `__find:${dlg.querySelector("input[type=search]").value}` }, { label: "Cancel", value: null },
        { label, value: (dlg) => (dlg.querySelector("input[name=journal]:checked") || {}).value || null, primary: true }],
      onOpen: () => { search.focus(); const c = body.querySelector("input:checked"); if (c) c.closest(".journal-row").scrollIntoView({ block: "center" }); },
    });
  }

  // Journals of your own (myjournals.py): one prose doesn't list, built from a form or added with
  // its publisher's LaTeX files; kept on this computer in the list mosaic reads too, and passed on
  // as a file. Resolves to the key of the journal last added or edited, if any.
  async myJournals() {
    let state, last = null;
    try { state = await call("my_journals"); } catch (e) { await message("Couldn't read your journals", e.message); return null; }
    const took = (got) => {   // (the journals every part of the editor reads, changed in place)
      for (const k of Object.keys(this.info.journals)) delete this.info.journals[k];
      Object.assign(this.info.journals, got.journals);
      state = got;
      if (!this.info.journals[this.settings.journal]) { this.settings.journal = "nature"; this.applyJournalStyle(); this.applyGeometry(); this.scheduleRender(0); }
      this.refreshUI();
    };
    for (;;) {
      const rows = state.mine.length ? state.mine.map((j, i) => `<div class="journal-row my-journal"><span><b>${esc(j.name)}</b>
          <span class="note">${esc(j.types.map((t) => `${t.name} ${t.width_mm} mm`).join(", "))}${j.manuscript.latex ? `; ${esc(j.manuscript.latex.class)}` : ""}${j.layout ? `; Word layout measured: ${esc(j.layout)}` : ""}</span></span>
          <span class="my-journal-buttons"><button type="button" data-do="edit" data-i="${i}">Edit…</button>
          <button type="button" data-do="guidelines" data-i="${i}" title="Read the journal's author guidelines into it">Guidelines…</button>
          ${j.manuscript.latex ? `<button type="button" data-do="measure" data-i="${i}" title="Measure the publisher class's printed page, for Word export">Measure Word Layout…</button>` : ""}
          <button type="button" data-do="export" data-i="${i}">Export…</button><button type="button" data-do="share" data-i="${i}" title="Put it in the library, for others to add">Share…</button>
          <button type="button" data-do="delete" data-i="${i}">Delete</button></span></div>`).join("")
        : `<p class="note">None yet.</p>`;
      const body = document.createElement("div");
      body.innerHTML = `<p>Journals prose doesn't list, with their page, figure sizes, reference style and sections. They're also listed in mosaic, with their figure sizes.</p>
        <div class="journal-list my-journals">${rows}</div>
        <p class="note">Kept on this computer. Export makes a file to pass a journal on; a publisher's LaTeX files don't go in it.</p>`;
      let pressed = null;
      const choice = await openDialog({ title: "My journals", body, width: 600,
        buttons: [{ label: "Browse the Library…", value: "library" }, { label: "Import…", value: "import" }, { label: "Add a Journal…", value: "add" }, { label: "Done", value: null, primary: true }],
        onOpen: (dlg) => body.addEventListener("click", (ev) => {
          const b = ev.target.closest("button[data-do]");
          if (!b) return;
          pressed = { what: b.dataset.do, journal: state.mine[Number(b.dataset.i)] };
          [...dlg.querySelectorAll(".dialog-buttons button")].at(-1).click();   // (closes the list; it comes back)
        }) });
      const act = pressed ? pressed.what : choice;
      if (!act) return last;
      try {
        if (act === "add") {
          // (from the journal's reference style, from its author guidelines, or the form: journalcreate.js)
          const how = await chooseHowToAdd();
          let draft = null;
          if (how === "style") {
            draft = await findJournalStyle();
            if (draft && await openDialog({ title: `${draft.name}: started from its reference style`, width: 520,
              body: `<p>prose has its name, ISSNs and reference style. It can also read the journal’s author guidelines for its word limits, sections, statements and figure sizes, showing you each sentence it read.</p>`,
              buttons: [{ label: "Fill In the Rest Myself", value: false }, { label: "Read the Author Guidelines…", value: true, primary: true }] })) {
              draft = (await readGuidelines(draft)) || draft;
            }
          } else if (how === "guidelines") draft = await readGuidelines(null);
          if (how && (how === "form" || draft)) {
            const got = await this.myJournalForm(null, draft);
            if (got) { took(got); last = got.key; }
          }
        } else if (act === "edit") {
          const got = await this.myJournalForm(pressed.journal);
          if (got) { took(got); last = got.key; }
        } else if (act === "guidelines") {
          const draft = await readGuidelines(await call("journal_draft", pressed.journal.id));
          const got = draft ? await this.myJournalForm(pressed.journal, draft) : null;
          if (got) { took(got); last = got.key; }
        } else if (act === "measure") {
          const done = await measureLayout(pressed.journal);
          if (done) { took(await call("my_journals")); this.flash(`${done.name}'s Word layout is measured from ${done.class}: ${done.summary}`, 8000); }
        } else if (act === "import") {
          const got = await call("my_journal_import");
          if (got) { took(got); last = got.key; if (got.notes.length) await message("About this journal", got.notes.join("\n\n")); }
        } else if (act === "library") {
          const got = await this.journalLibrary();
          if (got) { took(got); last = got.key; }
        } else if (act === "share") {
          const j = pressed.journal;
          const lib = await call("journal_library");
          const sure = await openDialog({ title: `Share ${j.name}?`, width: 520,
            body: `<p>It goes into ${esc(lib.where)}, where others using prose can add it: its page, figure sizes, reference style, sections and LaTeX wrapper.${j.manuscript.latex ? " The publisher’s LaTeX files stay out; their names go along." : ""}</p>
              <p class="note">Check its numbers against the journal’s own author instructions first: others will rely on them.</p>`,
            buttons: [{ label: "Cancel", value: false }, { label: "Share", value: true, primary: true }] });
          if (sure) {
            const done = await call("journal_library_share", j.id);
            if (done.pull_request) {
              const open = await openDialog({ title: `${done.name}: shared for review`, width: 520,
                body: `<p>Shared for review: <a href="#" data-pr>${esc(done.pull_request)}</a>.</p><p>It joins the library when a maintainer accepts it${done.updated ? " (your earlier request for it was updated)" : ""}. Until then it shows as <b>Community</b> in others’ lists once it’s added; a maintainer’s check makes it <b>Verified</b>.</p>`,
                buttons: [{ label: "Open the Request", value: true }, { label: "OK", value: false, primary: true }] });
              if (open) call("open_url", done.pull_request).catch(() => {});
            } else this.flash(`${done.name} is in ${done.where}`, 5000);
          }
        } else if (act === "export") {
          const path = await call("my_journal_export", pressed.journal.id, pressed.journal.name);
          if (path) this.flash(`Saved ${pressed.journal.name}'s journal file`);
        } else if (act === "delete") {
          const sure = await openDialog({ title: `Delete ${pressed.journal.name}?`,
            body: `<p>It goes from your list here and in mosaic, with its folder (its LaTeX wrapper and files). Documents using it open in Nature's layout until they're given another journal.</p>`,
            buttons: [{ label: "Cancel", value: false }, { label: "Delete", value: true, primary: true }] });
          if (sure) took(await call("my_journal_delete", pressed.journal.id));
        }
      } catch (e) { await message("That didn't work", e.message); }
    }
  }

  // The library of shared journals (journallibrary.py): what's in it, each with Add; where it is,
  // and changing that. Resolves to what adding one answered (as my_journals does), or null.
  async journalLibrary() {
    let added = null;
    for (;;) {
      let lib;
      try { lib = await call("journal_library"); } catch (e) { await message("The library couldn't be read", e.message); return added; }
      const rows = lib.error ? `<p class="dialog-error">${esc(lib.error)}</p>`
        : (lib.journals.length ? lib.journals.map((j) => `<div class="journal-row my-journal"><span><b>${esc(j.name)}</b>${badgeHtml(j.verified)} <span class="note">${esc(j.summary)}${j.needs.length ? `; needs its publisher’s LaTeX files (${esc(j.needs.slice(0, 3).join(", "))}${j.needs.length > 3 ? "…" : ""})` : ""}</span></span>
            <span class="my-journal-buttons">${j.have ? `<span class="note">in your list</span>` : `<button type="button" data-id="${esc(j.id)}">Add</button>`}</span></div>`).join("")
          : `<p class="note">Nothing has been shared here yet. My Journals ▸ Share… puts one of yours in.</p>`);
      const body = document.createElement("div");
      body.innerHTML = `<p>Journals others have set up and shared, from ${esc(lib.where)}.</p><div class="journal-list my-journals">${rows}</div>`;
      let pick = null;
      const choice = await openDialog({ title: "The library of journals", body, width: 640,
        buttons: [{ label: "Change the Library…", value: "change" }, { label: "Done", value: null, primary: true }],
        onOpen: (dlg, finish) => body.addEventListener("click", (ev) => { const b = ev.target.closest("button[data-id]"); if (b) { pick = b.dataset.id; finish("add"); } }) });
      if (choice === "add" && pick) {
        try {
          const got = await call("journal_library_add", pick);
          added = got;
          if (got.notes && got.notes.length) await message("About this journal", got.notes.join("\n\n"));
          this.flash("Added to your journals");
        } catch (e) { await message("That journal couldn't be added", e.message); }
      } else if (choice === "change") {
        const form = document.createElement("div");
        form.innerHTML = `<p>Where prose looks for shared journals:</p>
          <label>The library <input type="text" name="source" value="${esc(lib.source)}" style="width:100%"></label>
          <p class="note">A GitHub repository (<code>github:owner/repository</code>, read with GitHub’s tool gh, signed in as you), a folder everyone in the lab can reach, or a web address (https://…). Empty: prose’s own library.</p>`;
        const how = await openDialog({ title: "The library", body: form, width: 520,
          buttons: [{ label: "Cancel", value: null }, { label: "Choose a Folder…", value: "folder" }, { label: "Use This", value: (dlg) => ({ source: dlg.querySelector("[name=source]").value }), primary: true }] });
        try {
          if (how === "folder") await call("journal_library_set", null, true);
          else if (how) await call("journal_library_set", how.source, false);
        } catch (e) { await message("That can't be the library", e.message); }
      } else return added;
    }
  }

  // The form for one journal of your own. Resolves to what my_journal_save answered, or null. draft:
  // values to start from (journalcreate.js: a reference style's, the author guidelines'), with the
  // journal file they go into ({..., journal}); the form's fields are then saved into that file.
  myJournalForm(journal, draft = null) {
    const from = draft || journal;
    const m = (from && from.manuscript) || {};
    const v = (x, d = "") => esc(String(x ?? d));
    const types = (from && from.types && from.types.length) ? from.types : [{ name: "Single column", width_mm: "" }, { name: "Double column", width_mm: "" }];
    const sel = (name, options, cur) => `<select name="${name}">${options.map(([val, text]) => `<option value="${val}" ${String(cur) === String(val) ? "selected" : ""}>${text}</option>`).join("")}</select>`;
    const limit = (k, text) => `<label>${text} <input type="number" min="1" name="limit-${k}" value="${v((m.limits || {})[k])}" style="width:6em"></label>`;
    const body = document.createElement("div");
    body.className = "my-journal-form";
    body.innerHTML = `
      <label>Journal's name <input type="text" name="name" maxlength="80" value="${v(from && from.name)}" style="width:100%"></label>
      ${draft && draft.journal ? `<p class="note">${esc(draftNote(draft.journal))}</p>` : ""}
      <fieldset><legend>LaTeX</legend>
        <label><input type="radio" name="kind" value="built" ${m.latex ? "" : "checked"}> A standard article, laid out by the settings below</label><br>
        <label><input type="radio" name="kind" value="class" ${m.latex ? "checked" : ""}> The publisher's LaTeX files</label>
        <button type="button" data-do="latex">Choose the Package or Class…</button> <span class="note" data-show="latex">${m.latex ? esc(m.latex.class) : ""}</span>
        <p class="note">With the publisher's files, prose puts the manuscript into their class with its standard wrapper and sets a sample straight away, so you know whether it works. The settings below still lay out the pages you write on.</p>
      </fieldset>
      <fieldset><legend>Page and text</legend>
        <label>Paper ${sel("paper", [["a4", "A4"], ["letter", "US Letter"]], m.paper || "a4")}</label>
        <label>Margins <input type="number" name="margin_mm" min="5" max="60" step="any" value="${v(m.margin_mm, 25)}" style="width:5em"> mm</label>
        <label>Font <span class="mj-font"></span></label>
        <label>Size <input type="number" name="size_pt" min="6" max="24" step="any" value="${v(m.size_pt, 12)}" style="width:5em"> pt</label>
        <label>Line spacing ${sel("line_spacing", [[1, "Single"], [1.15, "1.15"], [1.5, "1.5"], [2, "Double"]], m.line_spacing || 1)}</label>
        <label>Columns ${sel("columns", [[1, "One"], [2, "Two (the LaTeX export)"]], m.columns || 1)}</label>
      </fieldset>
      <fieldset><legend>Figures and captions</legend>
        <label>Figures are called ${sel("label", [["Figure", "Figure 1"], ["Fig.", "Fig. 1"], ["Fig", "Fig 1"]], m.label || "Figure")}</label>
        <label><input type="checkbox" name="bar" ${m.bar ? "checked" : ""}> A bar after the number (Fig. 1 |)</label>
        <div class="my-journal-widths">${types.map((t) => `<div class="my-journal-width"><input type="text" maxlength="60" value="${v(t.name)}" aria-label="Name of this width"> <input type="number" min="1" step="any" value="${v(t.width_mm)}" style="width:6em" aria-label="Width in millimetres"> mm <button type="button" data-do="less" title="Take this width out">×</button></div>`).join("")}</div>
        <button type="button" data-do="more">Add a Width</button>
        <label>Deepest a figure may be <input type="number" name="depth_mm" min="1" step="any" value="${v(from && from.depth_mm)}" style="width:6em"> mm</label>
      </fieldset>
      <fieldset><legend>References</legend>
        <label>Reference style <input type="text" name="csl" value="${v(m.csl && m.csl.name)}" placeholder="the-plant-journal" style="width:16em"></label>
        <button type="button" data-do="csl">Choose a .csl File…</button> <span class="note" data-show="csl">${m.csl && m.csl.file ? "a file you chose" : ""}</span>
        <p class="note">The style's name in the Citation Style Language list, which has thousands of journals: look yours up at zotero.org/styles, where the name is the end of the style's address. It also decides whether citations are numbers or author and year.</p>
      </fieldset>
      <fieldset><legend>Sections and limits</legend>
        <label>Section headings, one on each line, in order<br><textarea name="sections" rows="6" style="width:100%" placeholder="Introduction&#10;Materials and Methods&#10;Results&#10;Discussion&#10;References">${v((m.sections || []).join("\n"))}</textarea></label>
        <label><input type="checkbox" name="numbered_headings" ${m.numbered_headings ? "checked" : ""}> Numbered headings (1, 1.1)</label>
        <div class="my-journal-limits">${limit("abstract_words", "Abstract words")} ${limit("main_text_words", "Main text words")} ${limit("title_chars", "Title characters")}
          ${limit("references", "References")} ${limit("figures", "Figures")} ${limit("tables", "Tables")}</div>
      </fieldset>`;
    // (the font: type one, or ▾ for every font, typing narrowing the list; a <datalist> listed only
    // the fonts matching what the field held. Every font: this computer's, the form's default, the
    // font now and the fonts this document uses, so one not on this computer is still there, ticked)
    const usedFonts = [this.settings.font?.font, ...Object.values(this.settings.styles || {}).map((st) => st && st.font)];
    const font = comboField({ value: m.font || "Times New Roman", filter: true, same: sameFont, name: "font",
      choices: () => fontChoices(this.info.fonts, ["Times New Roman", m.font, font?.value(), ...usedFonts]),
      label: "Font", title: "Font: type a font's name, or ▾ for every font", choicesTip: "Every font to choose from" });
    font.el.style.width = "12em";
    body.querySelector(".mj-font").replaceWith(font.el);
    let cslFile = null, latexSource = null, answer = null;
    const widths = body.querySelector(".my-journal-widths");
    body.addEventListener("click", async (ev) => {
      const b = ev.target.closest("button[data-do]");
      if (!b) return;
      if (b.dataset.do === "more") {
        widths.insertAdjacentHTML("beforeend", `<div class="my-journal-width"><input type="text" maxlength="60" aria-label="Name of this width"> <input type="number" min="1" step="any" style="width:6em" aria-label="Width in millimetres"> mm <button type="button" data-do="less" title="Take this width out">×</button></div>`);
        widths.lastElementChild.querySelector("input").focus();
      } else if (b.dataset.do === "less") {
        if (widths.children.length > 1) b.closest(".my-journal-width").remove();
      } else {
        const path = await call("my_journal_choose", b.dataset.do).catch(() => null);
        if (!path) return;
        if (b.dataset.do === "csl") { cslFile = path; body.querySelector("[name=csl]").value = ""; }
        else { latexSource = path; body.querySelector("[name=kind][value=class]").checked = true; }
        body.querySelector(`[data-show=${b.dataset.do}]`).textContent = path.split(/[\\/]/).pop();
      }
    });
    const read = () => {
      const f = (n) => body.querySelector(`[name=${n}]`);
      const name = f("name").value.trim();
      const limits = {};
      for (const el of body.querySelectorAll("[name^=limit-]")) if (el.value.trim()) limits[el.name.slice(6)] = el.value;
      const asClass = f("kind").checked === false;   // (the first radio is "built")
      const manuscript = { paper: f("paper").value, margin_mm: f("margin_mm").value, font: f("font").value, size_pt: f("size_pt").value,
        line_spacing: f("line_spacing").value, columns: f("columns").value, label: f("label").value, bar: f("bar").checked,
        numbered_headings: f("numbered_headings").checked, sections: f("sections").value.split("\n").map((s) => s.trim()).filter(Boolean), limits,
        csl: cslFile ? { file: true } : (f("csl").value.trim() ? { name: f("csl").value.trim() } : (m.csl && m.csl.file ? { file: true } : { name: this.cslGuess(name) })),
        latex: asClass ? (m.latex || null) : null };
      return { ...(journal ? { id: journal.id, labels: journal.labels, text: journal.text, lines: journal.lines, pictures: journal.pictures, export: journal.export, note: journal.note, source: journal.source } : {}),
        ...(draft && draft.journal ? { journal: draft.journal } : {}),
        name, depth_mm: f("depth_mm").value, manuscript,
        types: [...widths.children].map((r) => { const [n, w] = r.querySelectorAll("input"); return { name: n.value, width_mm: w.value }; }).filter((t) => t.name.trim() || String(t.width_mm).trim()) };
    };
    return openDialog({ title: journal ? `Edit ${journal.name}` : "Add a journal", body, width: 640,
      buttons: [{ label: "Cancel", value: null }, { label: "Save", value: () => read(), primary: true }],
      validate: async (entry) => {
        if (!entry) return null;
        if (entry.manuscript.latex === null && body.querySelector("[name=kind][value=class]").checked && !latexSource) return "Choose the publisher's LaTeX package or class, or pick a standard article.";
        try { answer = await call("my_journal_save", entry, cslFile, body.querySelector("[name=kind][value=class]").checked ? latexSource : null, false); } catch (e) { return e.message; }
        return null;
      } }).then(async (entry) => {
      if (!entry || !answer) return null;
      const notes = [...(answer.notes || [])];
      if (answer.tried && answer.tried.ok === true) notes.unshift("prose set a sample in the publisher's class, and it worked. Export LaTeX for Journal uses it. My Journals ▸ Measure Word Layout… makes Word export imitate the class's printed page too.");
      else if (answer.tried && answer.tried.ok === false) {
        const show = await openDialog({ title: "The publisher's class didn't set prose's sample", width: 560,
          body: `<p>The journal is saved, and writing, the pages, PDF and Word work as usual. LaTeX stopped at:</p><pre class="latex-why">${esc(answer.tried.why)}</pre>
            <p>Some classes need their own commands for the title, authors or abstract, or files that aren't in the package. The wrapper prose wrote (journal.latex, in the journal's folder) is a text file that can be adjusted for the class.</p>`,
          buttons: [{ label: "Show the Wrapper", value: true }, { label: "OK", value: false, primary: true }] });
        if (show) call("my_journal_folder", entry.id || answer.key.slice(3)).catch(() => {});
      } else if (answer.tried) notes.unshift(answer.tried.why);
      if (notes.length) await message("About this journal", notes.join("\n\n"));
      return answer;
    });
  }

  cslGuess(name) { return name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

  async switchJournal() {
    const key = await this.chooseJournal(this.settings.journal, "Journal", "Use This Journal");
    if (key) await this.changeJournal(key);
  }

  // Format ▸ Journal… or Layout's list: the template, then what it asks of the document, so that a
  // resubmission elsewhere needs no reformatting by hand. Typed figure references go into its form
  // (figrefs.js). The authors, the abstract and the document's own style changes are listed, each
  // ticked, and one Apply does them all; untick any to leave it, ⌘Z puts back what's done
  async changeJournal(key) {
    if (this.offNow("settings")) { this.refreshUI(); return; }
    if (isAway(this, key)) {   // (chosen in the ribbon's list: fetched first; without it, the document stays in its journal)
      const doc = this.docId;
      key = await journalHere(this, key);
      if (!key || this.docId !== doc) { this.refreshUI(); return; }
    }
    if (!this.info.journals[key] || key === this.settings.journal) return;
    const before = this.journal();
    this.setJournal(key);
    const after = this.journal();
    const doc = this.view.state.doc;
    const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
    // Nature's Extended Data: its supplementary information has no figures, so supplementary
    // figures become Extended Data figures (10 at most)
    const toEd = !!(formsOf(after).extended && !formsOf(before).extended);
    const edCount = toEd ? supplementaryFigures(doc).size : 0;
    const refsCtx = (toExtended) => contextFor(this.view.state.doc, after, { boldFrom: formsOf(before).bold, toExtended });
    const refs = planFigrefs(doc, refsCtx(edCount > 0 && edCount <= 10));
    const nRefs = refs.linked + refs.rewritten;
    const follow = this.prefs.figrefs !== false;
    const items = this.switchItems(before, after);
    const notes = this.switchNotes(before, after, edCount);
    // (figures from mosaic: in the new journal's look, or their own files again for one mosaic doesn't know)
    const fromMosaic = (await this.mosaicFigures()).filter((f) => after.mosaic_name || f.journalCopy);
    const applyRefs = (toExtended) => {
      const res = convertFigrefs(this.view.state, refsCtx(toExtended));
      if (res) this.view.dispatch(res.tr);
      return res;
    };
    // The house style: P values, units, ranges, small numbers… in the new journal's way
    const afterHouse = this.houseStyleNow(after.house_style);
    const houseFixes = afterHouse ? planHouse(doc, afterHouse) : [];
    // Legends: panel letters in the new journal's way (Nature's "a," / Cell's "(A)")
    const legendFixes = after.legends ? planLegends(doc, after.legends) : [];
    if (!items.length && !notes.length && !edCount && !fromMosaic.length && !houseFixes.length && !legendFixes.length) {
      const res = nRefs && follow ? applyRefs(false) : null;
      if (res) this.flash(`Journal: ${after.name}. ${describeFigrefs(res, formsOf(after))} (⌘Z puts them back).`, 8000);
      return;
    }
    // The list: what Apply will do, each ticked; then what it can't do, for you to see to
    const body = document.createElement("div");
    body.className = "switch-list";
    const row = (cls, text, checked) => body.insertAdjacentHTML("beforeend",
      `<label class="switch-item"><input type="checkbox" class="${cls}" ${checked ? "checked" : ""}><span>${text}</span></label>`);
    items.forEach((item, i) => row(`switch-${i}`, item.text, item.checked !== false));
    if (edCount && edCount <= 10) {
      row("switch-ed", `Make the ${plural(edCount, "supplementary figure")} Extended Data figures (“Extended Data Fig. 1”): ${esc(after.name)}’s Supplementary Information has no figures.`, true);
    }
    if (nRefs) {
      row("switch-refs", `Put the ${plural(nRefs, "typed figure reference")} in ${esc(after.name)}’s form (“${esc(formsOf(after).fig)} 2”, its panels and lists)`
        + `${refs.linked ? `; ${refs.linked} become${refs.linked === 1 ? "s" : ""} live, renumbering when figures move` : ""}.`, follow);
    }
    if (houseFixes.length) row("switch-house", `House style in ${esc(after.name)}’s way: ${esc(describeHouse(houseFixes))}.`, true);
    if (legendFixes.length) row("switch-legends", `Panel letters in ${esc(after.name)}’s way (“${esc(panelExample(after.legends))}”): ${esc(describeLegends(legendFixes))}.`, true);
    if (fromMosaic.length) {
      const docs = [...new Set(fromMosaic.map((f) => f.source))];
      const [stem, ext] = splitExt(baseName(docs[0]), this.info.mosaicExts);   // (the copy is named like its document: .mff, or an older .mosaic)
      const where = docs.length === 1 ? `${esc(stem)}_${after.key}${esc(ext)} and .pdf, beside ${esc(stem)}${esc(ext)}` : `each beside its document, “_${after.key}” added to its name`;
      const which = fromMosaic.length === 1 ? "the figure" : `the ${fromMosaic.length} figures`;
      row("switch-labels", after.mosaic_name
        ? `Panel labels in ${esc(after.name)}’s style for ${which} from mosaic: where yours have another journal’s, mosaic makes a copy, ${where}. Your own files stay as they are.`
        : `${which[0].toUpperCase()}${which.slice(1)} showing another journal’s copy back to your own files (${esc(after.name)} has no panel label style of its own).`, true);
    }
    for (const n of notes) body.insertAdjacentHTML("beforeend", `<div class="switch-item switch-note"><span class="switch-mark">!</span><span>${n}</span></div>`);
    body.insertAdjacentHTML("beforeend", "<p class=\"note\">Untick anything to leave it as it is. ⌘Z afterwards puts back what was done.</p>");
    const ok = await openDialog({ title: `Switched to ${after.name}`, body, width: 600,
      buttons: [{ label: "Leave the Document", value: false }, { label: "Apply", value: true, primary: true }] });
    if (!ok) return;
    const done = [];
    for (const [i, item] of items.entries()) {
      if (!body.querySelector(`.switch-${i}`).checked) continue;
      const what = await item.run();
      if (what) done.push(what);
    }
    const ed = body.querySelector(".switch-ed");
    const box = body.querySelector(".switch-refs");
    if ((box && box.checked) || (ed && ed.checked)) {
      const res = applyRefs(!!(ed && ed.checked));
      if (res) done.push(describeFigrefs(res, formsOf(after)));
    }
    const house = body.querySelector(".switch-house");
    if (house && house.checked) {
      const tr = fixHouse(this.view.state, afterHouse);
      if (tr) { this.view.dispatch(tr); done.push(`house style: ${describeHouse(houseFixes)}`); }
    }
    const leg = body.querySelector(".switch-legends");
    if (leg && leg.checked) {
      const tr = fixLegends(this.view.state, after.legends);
      if (tr) { this.view.dispatch(tr); done.push(`legends: ${describeLegends(legendFixes)}`); }
    }
    if (done.length) this.flash(`${after.name}: ${done.join("; ")} (⌘Z puts back what was done)`, 9000);
    const lab = body.querySelector(".switch-labels");
    if (lab && lab.checked) this.relabelFigures();
  }

  // The authors typed under the title: taken out; read into Document Info (checked there, then taken
  // out); typed in from Document Info, under the title (and the abstract box, if it's there)
  removeTypedAuthors() {
    const now = typedAuthors(this.view.state.doc);
    if (now) this.view.dispatch(this.view.state.tr.delete(now.from, now.to).scrollIntoView());
    return !!now;
  }

  async readTypedAuthors() {
    const typed = typedAuthors(this.view.state.doc);
    if (!typed) return false;
    const read = parseAuthors(typed);
    this.meta.authors = read.authors;
    this.meta.affiliations = read.affiliations;
    if (!(await this.documentInfo())) { delete this.meta.authors; delete this.meta.affiliations; return false; }
    this.removeTypedAuthors();
    return true;
  }

  typeInAuthors() {
    const paras = authorParagraphs(this.meta, equalPolicy(this.journal()));
    if (!paras.length) return false;
    const st = this.view.state, first = st.doc.firstChild;
    const box = abstractBox(st.doc);
    const titleEnd = first && first.type === N.title ? first.nodeSize : 0;
    const at = titleEnd + (box && box.pos === titleEnd ? box.node.nodeSize : 0);
    this.view.dispatch(st.tr.insert(at, paras).scrollIntoView());
    return true;
  }

  // The to-dos still open (todos.js), in the document's order: Check for Submission, the package
  openTodos() {
    let places;
    try { places = this.comments.places(); } catch { places = new Map(); }
    return todoList(this.comments.threads, places, this.view.state.doc, "open");
  }

  // Check for Submission (check.js): the issues, and their fixes
  checkIssues() {
    // (what's left out isn't checked: leaveout.js; where each issue is, in the document itself)
    const lo = withoutLeftOut(this.view.state.doc);
    const issues = this.checkIssuesOf(lo);
    if (lo.same) return issues;
    for (const it of issues) {
      if (typeof it.pos === "number") it.pos = lo.back(it.pos);
      if (it.fix && typeof it.fix.pos === "number") it.fix = { ...it.fix, pos: lo.back(it.fix.pos) };
    }
    return issues;
  }

  checkIssuesOf(lo) {
    const doc = lo.doc;
    let comments = 0;
    try { comments = this.comments.places().size; } catch { comments = 0; }
    // (what mosaic says comes later, and draws the pane again; what's known at once is used now)
    if (!this.labelStates || this.labelStates.key !== this.journal().key) this.refreshLabelStates();
    const ls = this.labelStates;
    return checkDocument({ doc, journal: { ...this.journal(), house_style: this.houseStyleNow() }, meta: this.meta, references: this.references, abbreviations: this.abbrevDefs(),
      placeholders: new Set(this.info.placeholders || []), limits: this.limitCheck(doc), commentCount: comments,
      detachedComments: lo.same ? this.comments.detachedList() : this.comments.detachedList().map((d) => ({ ...d, pos: lo.map(d.pos) })).filter((d) => d.pos !== null),
      openTodos: this.openTodos().map((t) => ({ ...t, pos: lo.same || t.pos === null ? t.pos : lo.map(t.pos) })),
      labels: ls && ls.key === this.journal().key ? ls : null, linkable: lo.same ? linkable(this) : linkableFigures(doc, this.mffBeside), refHealth: this.refHealth || null, italics: this.italicLists(),
      refStatus: this.refAudit && this.refAudit.state.summary && !this.refAudit.quiet ? (k) => this.refAudit.status(k) : null,
      refMark: this.refAudit && this.refAudit.state.summary && !this.refAudit.quiet ? (k) => this.refAudit.state.by_key[k] : null,
      letter: this.journal().letter ? { journal: this.info.journals[this.settings.forJournal] || null, letterhead: !!(this.prefs.letterhead || {}).name } : null });
  }

  async checkFix(fix) {
    const why = commandWaits(this, fix.key);   // (a fix that's a command by another way in)
    if (why) return this.flash(why, 8000);
    const spec = this.journal().structure;
    const run = (tr) => { if (tr) this.view.dispatch(tr.scrollIntoView()); };
    switch (fix.key) {
      case "addSections": run(addSections(this.view.state, spec, { credit: creditByDefault(this.journal()) })); break;
      case "renameSections": run(renameSections(this.view.state, spec)); break;
      case "orderSections": run(orderSections(this.view.state, spec)); break;
      case "docInfo": await this.documentInfo(); break;
      case "shortTitle": await this.documentInfo({ focus: "short-title" }); break;
      case "statements": resubmit.writeStatementsNow(this); break;
      case "abstractHeadings": run(addAbstractHeadings(this.view.state, ((spec || {}).abstract || {}).headings || [])); break;
      case "moveItems": await resubmit.moveItems(this); break;
      case "figureFit": await resubmit.figureFit(this); break;
      case "readAuthors": await this.readTypedAuthors(); break;
      case "repointRefs": await this.repointReferences(); break;
      case "removeTypedAuthors": this.removeTypedAuthors(); break;
      case "typeInAuthors": this.typeInAuthors(); break;
      case "liveAuthors": authorApp.liveAuthors(this); break;
      case "removeAuthorBlock": authorApp.removeBlock(this); break;
      case "insertCredit": creditApp.insertCredit(this); break;
      case "creditFromTyped": creditApp.creditFromTyped(this); break;
      case "todoDone": this.comments.resolve(fix.id, true); break;   // (a to-do ticked Done: todos.js)
      case "placeAuthorBlock": authorApp.placeBlock(this); break;
      case "insertAbstract": cmd.insertAbstract(this.view.state, this.view.dispatch); break;
      case "abstractIntoBox": run(abstractIntoBox(this.view.state)); break;
      case "abstractIntoSection": run(abstractIntoSection(this.view.state)); break;
      case "convertRefs": { const res = convertFigrefs(this.view.state, contextFor(this.view.state.doc, this.journal())); if (res) this.view.dispatch(res.tr); break; }
      case "alt": await this.editAlt(fix.pos); break;
      case "citationSources": await this.citationSources(); break;
      case "wordCount": await this.wordCountDialog(); break;
      case "relabelFigures": await this.relabelFigures(); break;
      case "linkMosaic": await linkToMosaic(this); break;
      case "removeHighlights": this.view.dispatch(this.view.state.tr.removeMark(0, this.view.state.doc.content.size, schema.marks.highlight)); break;
      case "removeColors": this.view.dispatch(this.view.state.tr.removeMark(0, this.view.state.doc.content.size, schema.marks.color)); break;
      case "orderSupplement": orderSupplement(fix.kind)(this.view.state, (tr) => this.view.dispatch(tr.scrollIntoView())); break;
      case "houseStyle": { const tr = fixHouse(this.view.state, this.houseStyleNow()); if (tr) this.view.dispatch(tr); break; }
      case "legends": { const tr = styleAndLiven(this.view.state, this.journal().legends); if (tr) this.view.dispatch(tr); break; }
      case "checkReferences": await this.checkReferences(true); break;
      case "yourDetails": await this.yourDetails(); break;
      case "italicize": { const tr = applyItalics(this.view.state, planItalics(this.view.state.doc, this.italicLists())); if (tr) this.view.dispatch(tr); break; }
      case "abbreviations": await this.abbreviationsDialog(); break;
      case "takeInAbbreviations": { const n = this.takeInAbbreviations(); if (n) this.flash(`${n} abbreviation${n === 1 ? "" : "s"} taken in: each spelled out where it's first used (⌘Z puts the text back)`, 8000); break; }
      default: break;
    }
  }

  // What a switch can't do for you, to see to: figures wider than the new journal's widest (prose
  // never scales a figure: re-export it from mosaic), and more supplementary figures than Nature's
  // 10 Extended Data figures
  switchNotes(before, after, edCount) {
    const notes = [];
    const widths = Object.entries(after.figure_widths_mm || {});
    if (widths.length) {
      const [widestName, widestType] = widths.sort((a, b) => b[1] - a[1])[0];
      const widest = after.figure_max_width_mm || widestType;   // (bioRxiv: 180 mm, more than its presets)
      const nums = computeNumbers(this.view.state.doc).fig;
      this.view.state.doc.descendants((node) => {
        if (node.type !== N.figure) return true;
        const a = node.attrs;
        const shown = (a.width || 0) - (a.cropLeft || 0) - (a.cropRight || 0);
        if (shown > widest + 0.5) {
          const file = a.original ? ` Re-export it from mosaic: <span class="path">${esc(a.original)}</span>` : " Re-export it from mosaic at that width.";
          notes.push(`${esc(this.journal().label)} ${esc(String(nums.get(a.id) || "?"))} is ${Math.round(shown)} mm wide; ${esc(after.name)}’s widest is ${widest} mm${after.figure_max_width_mm ? "" : ` (${esc(widestName)})`}.${file}`);
        }
        return false;
      });
    }
    // The parts it doesn't use (kept, left out of its pages) and the headings it doesn't print
    const spec = after.structure;
    if (spec && !after.thesis) {
      const plan = planSections(this.view.state.doc, spec);
      if (plan.unused.length) notes.push(`Kept, but left out of ${esc(after.name)}’s pages and exports: ${plan.unused.map((u) => esc(u.trim())).join(", ")}. Switch back and they’re used again.`);
      if (plan.headless.length) {
        const names = plan.headless.map((u) => esc(u));
        const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
        notes.push(`${esc(after.name)} prints no heading over ${list}; the text under ${names.length > 1 ? "them" : "it"} is printed as usual.`);
      }
      // (keywords and the running title: Document Info's Short title, else its whole running head)
      if (spec.keywords) {
        const n = Array.isArray(this.meta.keywords) ? this.meta.keywords.length : 0;
        const { min, max } = spec.keywords;
        if ((min && n < min) || (max && n > max)) {
          notes.push(`${esc(after.name)} asks for ${min && max ? `${min}–${max}` : max ? `up to ${max}` : `at least ${min}`} keywords; Document Info has ${n}.`);
        }
      }
      if (spec.running_title) {
        const rt = runningTitle(this.meta), most = spec.running_title.chars;
        if (!rt.text) notes.push(`${esc(after.name)} asks for a short title of ${most} characters at most: Document Info ▸ Short title.`);
        else if (shortLength(rt.text) > most) notes.push(`${esc(after.name)}’s short title is ${most} characters at most; Document Info’s has ${shortLength(rt.text)}.`);
      }
    }
    if (edCount > 10) notes.push(`${esc(after.name)} allows 10 Extended Data figures, and its Supplementary Information has no figures; this document names ${edCount} supplementary figures. They stay as they are, for you to choose which become Extended Data.`);
    // (the supplement's own figures: Nature's Extended Data figures, numbered so already)
    const placed = supplementFigureCount(this.view.state.doc);
    if (placed && formsOf(after).extended && !formsOf(before).extended) {
      notes.push(placed > 10
        ? `${esc(after.name)}’s Supplementary Information holds no figures, so the supplement’s ${placed} figures are its Extended Data figures, but it takes 10 at most: move some into the main text (right-click ▸ Move to Main Text) or leave them out.`
        : `The supplement’s ${placed === 1 ? "figure is an Extended Data figure" : `${placed} figures are Extended Data figures`} in ${esc(after.name)} (its Supplementary Information holds none): ${placed === 1 ? "its legend goes" : "their legends go"} in the manuscript, after the references, and ${placed === 1 ? "its file" : "their files"} in the Submission Package. Switch back and ${placed === 1 ? "it’s" : "they’re"} supplementary figures again.`);
    }
    return notes;
  }

  // What a switch from one template to another asks of the document: [{text (HTML, what Apply will
  // do), run (does it; says what it did, or null)}]
  switchItems(before, after) {
    const items = [];
    const doc = this.view.state.doc;
    const typedIn = (j) => !!(j.look || {})["authors-in-text"];
    const name = esc(after.name);
    const authors = Array.isArray(this.meta.authors) ? this.meta.authors : [];
    const typed = typedAuthors(doc);
    const lines = (n) => `${n} line${n === 1 ? "" : "s"}`;
    const removeTyped = () => this.removeTypedAuthors();
    // The authors: typed under the title in some templates, from Document Info in others
    if (!after.thesis && typedIn(before) && !typedIn(after) && typed) {
      if (authors.length) {
        items.push({ text: `Remove the ${lines(typed.paragraphs.length)} of authors typed under the title: ${name} prints the authors from Document Info${after.latex ? ", and its LaTeX takes them from there" : ""}, so they’d show twice.`,
          run: () => (removeTyped() ? "the typed author lines removed" : null) });
      } else {
        items.push({ text: `Read the authors from the ${lines(typed.paragraphs.length)} typed under the title into Document Info, where ${name} prints them from (you check them there), then remove the typed lines.`,
          run: async () => ((await this.readTypedAuthors()) ? "the authors in Document Info" : null) });
      }
    }
    // (the author block made from Document Info: out for a journal that prints them itself; in, or
    // made from the typed lines, for one that has them in the text: authorapp.js)
    const block = findBlock(doc);
    // (every journal shows the block, since 6 Dec 2026, printing it in the text or in its own title
    // block: only a thesis or letter has none)
    if (block && !authorBlockShown(after)) {
      items.push({ text: `Take out the author block under the title: ${name} has no place for it.`,
        run: () => (authorApp.removeBlock(this) ? "the author block taken out" : null) });
    }
    // (offered only coming from a journal without it: one taken out by hand stays out)
    if (!block && authorBlockShown(after) && !authorsInText(after) && !authorBlockShown(before)) {
      items.push({ text: `Show the authors under the title, made from Document Info, as ${name}’s title block prints them.`,
        run: () => (authorApp.liveAuthors(this) ? "the authors under the title" : null) });
    }
    // (the CRediT block where the journal has it by default: in an Author contributions section with
    // nothing typed in it; typed contributions are kept, Check offers the block beside them)
    if (creditByDefault(after) && !creditByDefault(before) && creditApp.creditPlan(doc, new Set(this.info.placeholders || [])).how === "insert") {
      items.push({ text: `Put a CRediT block in the Author contributions, to tick each author’s roles: ${name} prints the statement they make.`,
        run: () => (creditApp.ensureCredit(this, "switch") ? "a CRediT block in the Author contributions" : null) });
    }
    if (!block && authorsInText(after) && !authorsInText(before) && (authors.length || typed)) {
      items.push({ text: typed ? `Make the ${lines(typed.paragraphs.length)} of authors under the title from Document Info: ${name} prints them there. The typed lines are read in once (order, affiliations, e-mails, ORCID iDs).`
        : `Put the authors under the title, made from Document Info: ${name} prints them there.`,
      run: () => (authorApp.liveAuthors(this) ? "the authors under the title made from Document Info" : null) });
    }
    // The statements entered once (Layout ▸ Statements): under this journal's headings, in its form
    if (!after.thesis && this.meta.statements) {
      const todo = planStatements(doc, this.meta, after.structure, after.statements || {});
      const write = todo.filter((t) => ["add", "replace", "append"].includes(t.how)), left = todo.filter((t) => t.how === "left out");
      if (write.length) {
        items.push({ text: `Put the statements under ${name}’s headings, in its form: ${esc(write.map((t) => t.name).join(", "))}.${left.length ? ` ${name} has no place in the manuscript for ${esc(left.map((t) => t.name).join(", "))}: kept with the document’s information.` : ""}`,
          run: () => (resubmit.writeStatementsNow(this, true).length ? "the statements under its headings" : null) });
      }
    }
    // A structured abstract: this journal's headings added; or, for a journal with a plain one, left out and kept
    if (!after.thesis) {
      const want = ((after.structure || {}).abstract || {}).headings || [];
      const ab = planAbstract(doc, want);
      if (want.length && ab.missing.length) {
        items.push({ text: `Give the abstract ${name}’s headings (${esc(want.join(", "))}): each paragraph takes the next one, for you to check.`,
          run: () => { const tr = addAbstractHeadings(this.view.state, want); if (tr) this.view.dispatch(tr); return tr ? "the abstract’s headings" : null; } });
      }
    }
    // The abstract: a section in some templates, the box in others
    const section = abstractSection(doc), box = abstractBox(doc);
    const wantsSection = !!(after.look || {})["abstract-section"];
    if (!wantsSection && section && section.paragraphs.length && (!box || box.empty)) {
      items.push({ text: `Move the “Abstract” section into the abstract box under the title, where ${name} takes it from${after.latex ? " (its LaTeX only from there)" : ""}.`,
        run: () => { const tr = abstractIntoBox(this.view.state); if (tr) this.view.dispatch(tr.scrollIntoView()); return tr ? "the abstract in its box" : null; } });
    }
    if (wantsSection && box && !box.empty && !section) {
      items.push({ text: `Make the abstract box an “Abstract” section, as ${name} has it.`,
        run: () => { const tr = abstractIntoSection(this.view.state); if (tr) this.view.dispatch(tr.scrollIntoView()); return tr ? "the abstract a section" : null; } });
    }
    // Its sections: named and ordered as the journal has them, and the ones it requires added
    const spec = after.structure;
    if (spec && !after.thesis) {
      const plan = planSections(doc, spec);
      const run = (step, said) => () => { const tr = step(this.view.state, spec); if (tr) this.view.dispatch(tr.scrollIntoView()); return tr ? said : null; };
      if (plan.renames.length) {
        const list = plan.renames.map((r) => `${esc(r.from.trim())} → ${esc(r.to)}`).join("; ");
        items.push({ text: `Rename ${plan.renames.length === 1 ? "a section" : `${plan.renames.length} sections`} as ${name} has ${plan.renames.length === 1 ? "it" : "them"}: ${list}.`, run: run(renameSections, "sections renamed") });
      }
      if (plan.order) {
        items.push({ text: `Put the sections in ${name}’s order (${plan.moved.map((m) => esc(m.trim())).join(", ")} ${plan.moved.length === 1 ? "moves" : "move"}; what’s under a section moves with it).`, run: run(orderSections, "sections in order") });
      }
      if (plan.missing.length) {
        items.push({ text: `Add what ${name} requires: ${plan.missing.map((m) => esc(m.name)).join(", ")} (each with a placeholder to fill in).`, run: run((st, sp) => addSections(st, sp, { credit: creditByDefault(after) }), "required sections added") });
      }
    }
    // The document's own fonts (Format ▸ Font for Whole Document…, and each style's own from Home ▸
    // Font): they win over every journal's, so a switch keeps them. Listed, unticked, to give them up
    // for the new journal's (the font its guidelines ask for, or its template's)
    const styles = this.settings.styles || {};
    const changed = Object.entries(styles).filter(([, v]) => v && (v.font || v.size));
    const whole = documentFont(this.settings);
    if (changed.length || whole) {
      const list = [...(whole ? [`whole document: ${fontWords(whole)}`] : []),
        ...changed.map(([k, v]) => `${this.styleName(k) || k}: ${[v.font, v.size ? `${v.size} pt` : null].filter(Boolean).join(", ")}`)].join("; ");
      const theirs = fontInUse(after, {});
      items.push({ text: `Use ${name}’s fonts (${esc(fontWords(theirs))}${theirs.stated ? ", as its author guidelines ask" : ""}) in place of your own (${esc(list)}). Left unticked, your own fonts stay: they win over any journal’s.`,
        checked: false,
        run: () => {
          // (one step ⌘Z takes back: your own fonts again)
          this.dispatchSettings({ styles: {}, font: null });
          return `${after.name}’s fonts`;
        } });
    }
    return items;
  }

  // Whose font the text is in, in words (the Font for Whole Document window and the status bar's tip)
  fontStory(j = this.journal(), settings = this.settings) {
    const use = fontInUse(j, settings);
    const r = j.manuscript_font || {};
    const name = esc(j.name);
    const cls = j.class_font ? `the font of ${name}’s LaTeX template (${esc(fontWords(j.class_font))})` : "the template’s own";
    let journalSays;
    if (use.stated) {
      const said = r.quote ? `: “${esc(r.quote)}”` : "";
      const when = { revision: " in a revised manuscript", final: " in the final files", first: " in a first submission" }[r.stage] || " in a submitted manuscript";
      journalSays = `${name}’s author guidelines ask for ${esc(fontWords(use.stated))}${when}${said}${r.url ? ` (<a href="#" class="font-src" data-url="${esc(r.url)}">its guidelines</a>)` : ""}.`;
    } else if (r.status === "to confirm") {
      journalSays = `Whether ${name}’s author guidelines ask for a font is still to confirm (their pages couldn’t be read${r.url ? `: <a href="#" class="font-src" data-url="${esc(r.url)}">check them</a>` : ""}), so the pages use prose’s Times New Roman 12 pt and the Word file ${cls}.`;
    } else if (r.status === "none") {
      journalSays = `${name}’s author guidelines don’t ask for a font, so the pages use ${esc(fontWords(j.styles.normal))} and the Word file ${j.class_font ? cls : "the same"}.`;
    } else journalSays = `${name} sets ${esc(fontWords(j.styles.normal))}.`;
    const inUse = use.who === "document"
      ? `<b>Your own font is in use</b>: ${esc(fontWords(use))}${use.whole ? " for all the text" : " for the main text"}, in the pages, the PDF and the Word file.`
      : use.who === "journal" ? `<b>${name}’s font is in use</b>: ${esc(fontWords(use))}, in the pages, the PDF and the Word file.`
        : `<b>${name}’s template’s font is in use</b>.`;
    return { use, html: `${inUse} ${journalSays}` };
  }

  // Format ▸ Font for Whole Document… (Layout ▸ Fonts): one font and size for all the text, body,
  // headings, title and legends (their sizes kept in proportion), in the pages, PDF and Word file,
  // over the journal's; or back to the journal's. A style given its own font (Home ▸ Font ▸ "Use …
  // for all … text") keeps it until "Use the Journal’s Font", which clears those too
  async wholeFontDialog() {
    const j = this.journal();
    const story = this.fontStory();
    const current = story.use;
    const fonts = [...(this.info.fonts || [])];
    if (current.font && !fonts.includes(current.font)) fonts.unshift(current.font);
    const sizes = [...new Set([...(this.info.sizes || [9, 10, 10.5, 11, 12, 14]), Number(current.size) || 12])].sort((a, b) => a - b);
    const own = Object.entries(this.settings.styles || {}).filter(([, v]) => v && (v.font || v.size));
    const body = document.createElement("div");
    body.className = "whole-font";
    body.innerHTML = `<p>${story.html}</p>
      <div class="whole-font-row"><label>Font <select class="wf-font">${fonts.map((f) => `<option value="${esc(f)}" style="font-family: ${esc(fontStack(f))}" ${f === current.font ? "selected" : ""}>${esc(f)}</option>`).join("")}</select></label>
      <label>Size <select class="wf-size">${sizes.map((n) => `<option value="${n}" ${Number(n) === Number(current.size) ? "selected" : ""}>${n}</option>`).join("")}</select> pt</label></div>
      <p class="note">For the body text; headings, the title and legends keep their sizes in proportion. It stays when you change the journal.${own.length ? ` Styles you gave a font of their own keep it (${esc(own.map(([k, v]) => `${this.styleName(k) || k}: ${[v.font, v.size ? `${v.size} pt` : null].filter(Boolean).join(", ")}`).join("; "))}).` : ""}
      The LaTeX package keeps ${j.key === "general" ? "these fonts too" : "its class’s own font"}.</p>`;
    for (const a of body.querySelectorAll(".font-src")) a.onclick = (e) => { e.preventDefault(); call("open_url", a.dataset.url).catch(() => {}); };
    const hasOwn = current.who === "document";
    const choice = await openDialog({ title: "Font for Whole Document", body, width: 520,
      buttons: [...(hasOwn ? [{ label: `Use ${j.name}’s Font`, value: "journal" }] : []), { label: "Cancel", value: null },
        { label: "Use for Whole Document", primary: true, value: (dlg) => ({ font: dlg.querySelector(".wf-font").value, size: Number(dlg.querySelector(".wf-size").value) }) }] });
    if (!choice) return null;
    if (choice === "journal") this.useJournalFont();
    else this.setWholeFont(choice);
    return choice;
  }

  // The document's font for all its text ({font, size}; null: the journal's again)
  setWholeFont(font) {
    this.settings.font = font && (font.font || font.size) ? { font: font.font || null, size: font.size ? Number(font.size) : null } : null;
    this.applyGeometry();
    this.markDirty();
    this.scheduleRender(0);
    this.refreshUI();
    this.flash(this.settings.font ? `All the text is now ${fontWords(this.settings.font)} (Format ▸ Font for Whole Document… goes back to ${this.journal().name}’s)` : `${this.journal().name}’s font again`, 5000);
  }

  // Back to the journal's font: the whole document's and each style's own taken off
  useJournalFont() {
    this.settings.styles = {};
    this.setWholeFont(null);
  }

  // The highlighter and font colour (Home ▸ Font, the mini toolbar, Format ▸ Highlight / Font Color;
  // colors.js): the colour chosen is the one the button gives next time; null takes it off
  applyHighlight(color) {
    if (color) this.lastHighlight = color;
    cmd.setHighlight(color)(this.view.state, this.view.dispatch);
    this.view.focus();
    this.ribbon.refresh(this.view.state);
  }

  applyFontColor(color) {
    if (color) this.lastFontColor = color;
    cmd.setFontColor(color)(this.view.state, this.view.dispatch);
    this.view.focus();
    this.ribbon.refresh(this.view.state);
  }

  // ⇧⌘> and ⇧⌘<: the selection's text a size bigger or smaller, through Word's sizes
  stepSize(dir) {
    const st = this.view.state;
    let now = Number(this.currentText(st, "size"));
    if (!now) {
      const m = schema.marks.size.isInSet(st.selection.$from.marks());
      now = m ? Number(m.attrs.pt) : Number(this.styleDefault(this.styleKey(st)).size) || 12;
    }
    const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];
    let next = dir > 0 ? SIZES.find((x) => x > now + 1e-6) : [...SIZES].reverse().find((x) => x < now - 1e-6);
    if (next === undefined) next = dir > 0 ? Math.floor(now / 10) * 10 + 10 : Math.max(1, Math.ceil(now) - 1);
    this.applyTextMark("size", next);
    return true;
  }

  // ⌘-click: the sentence clicked in selected (a link is followed as before)
  clickSentence(view, pos, event) {
    // (⌘ still down from ⌘C or ⌘X, not pressed for this click: a plain click, the cursor placed
    // where it was clicked, not ProseMirror's ⌘-click, which selects the whole paragraph: cmdchord.js)
    // (or pressed early for the ⌘V to come, after a copy)
    const link = view.state.doc.resolve(pos).marks().some((m) => m.type === schema.marks.link);
    const plain = !event.shiftKey && !event.altKey, now = view.state.selection;
    const early = plain && !link && this.chord.commandClick(event) && !this.chord.sentenceClick(event, pos, now.empty ? now.head : null);
    if ((early || this.chord.staleCommand(event)) && plain && view.state.doc.resolve(pos).parent.inlineContent) {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)).setMeta("pointer", true));
      return true;
    }
    // (⌘-click on a Mac, Ctrl-click elsewhere: the sentence)
    const mod = this.chord.commandClick(event);
    if (!mod || event.shiftKey || event.altKey) return false;
    if (link) return false;
    const sel = cmd.sentenceAt(view.state, pos);
    if (!sel) return false;
    view.dispatch(view.state.tr.setSelection(sel));
    this.chord.picked(pos, sel.from, sel.to);
    return true;
  }

  // ⌘V typed before the ⌘ of a ⌘-click is let go: pasted where the click was, not over the sentence
  // it selected (cmdchord.js)
  pasteWhereClicked(view) {
    const { from, to } = view.state.selection, pos = this.chord.pasteAt(from, to);
    if (pos != null) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)).setMeta("pointer", true));
    return false;
  }

  // A range selected and shown (Go To in the panes, the next grammar issue): scrolled to by hand,
  // as the focus may be in a pane, where ProseMirror's own scrolling does nothing (revealMatch)
  selectRange(from, to) {
    const v = this.view, size = v.state.doc.content.size;
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, Math.min(from, size), Math.min(to, size))).scrollIntoView());
    v.focus();
    this.revealMatch(Math.min(from, size), Math.min(to, size));
  }

  // A stretch of text brought into view: in the middle of the window when it's out of sight, clear
  // of the Find bar when that's open (search.js revealRange). Pages Beside and Print Layout alike.
  revealMatch(from, to = from) {
    const bar = document.getElementById("find-bar");
    const cover = bar && !bar.hidden ? bar.getBoundingClientRect() : null;
    revealRange(this.view, this.scroller, from, to, cover);
  }

  // A background job (a thorough check, a download) followed in the status bar; its result, or null
  async watchJob(job, label) {
    for (;;) {
      let st;
      try { st = await call("export_status", job.job); } catch (e) { st = { done: true, error: e.message }; }
      if (st.done) {
        this.setStatus("flash", "");
        if (st.error) { this.flash(`${label}: ${st.error}`, 12000); return null; }
        return st.cancelled ? null : st.result;
      }
      this.setStatus("flash", `${label}: ${st.step || "working"}… ${Math.round((st.fraction || 0) * 100)}%`);
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  spellingLanguage() {
    const d = (this.prefs?.grammar && this.prefs.grammar.dialect) || "American";
    return (DIALECTS.find((x) => x[0] === d) || DIALECTS[0])[2];
  }

  applySpellingLanguage() { this.view.setProps({}); }

  async toggleSpelling() {
    const on = this.prefs.spelling === false;
    try { this.prefs = await call("prefs_set", { spelling: on }); } catch { this.prefs = { ...this.prefs, spelling: on }; }
    this.view.setProps({});
    if (!IS_MAC && this.grammar) await this.grammar.applyRules(await this.grammar.linter());   // (Harper's spelling there)
    this.grammar?.run();   // (the Mac's spelling, prose's own check: grammar.js)
    this.grammar?.boxesAgain();   // (and the comment and other text boxes': boxspell.js)
    this.refreshUI();
    this.flash(on ? `Checking spelling as you type${IS_MAC ? " (the Mac's)" : ""}` : "No spelling underlines (Grammar & Spelling ▸ Check Spelling turns them back on)", 6000);
  }

  // View ▸ Mini Toolbar
  async toggleMiniToolbar() {
    const on = this.prefs.miniToolbar === false;
    try { this.prefs = await call("prefs_set", { miniToolbar: on }); } catch { this.prefs = { ...this.prefs, miniToolbar: on }; }
    if (!on && this.minibar) this.minibar.hide();
    this.refreshUI();
    this.flash(on ? "The mini toolbar shows over text you select with the mouse" : "No mini toolbar over selected text (View ▸ Mini Toolbar brings it back)", 6000);
  }

  // The house style in effect (housestyle.js houseNow): the journal's (as you type only with Format ▸
  // House Style Follows the Journal on; switching journals and Check offer it either way), its
  // ordinals (Format ▸ Ordinals Follow the Journal), and what's kept as typed (housekeep.js)
  houseStyleNow(style = this.journal().house_style, typing = false) {
    return houseNow(style || null, { house: !typing || this.prefs.houseStyle !== false, ordinals: this.prefs.ordinals !== false,
      keep: { instances: this.settings.houseKeep || [], phrases: this.prefs.houseKeepPhrases || [] } });
  }

  keepTypedAt(pos) { return keepTypedAt(this, pos); }

  // Format ▸ Ordinals Follow the Journal: 1st, 2nd raised or on the line as the journal prints them
  async toggleOrdinals() {
    const on = this.prefs.ordinals === false;
    try { this.prefs = await call("prefs_set", { ordinals: on }); } catch { this.prefs = { ...this.prefs, ordinals: on }; }
    this.refreshUI();
    const raised = (this.houseStyleNow() || {}).ordinal !== "line";
    this.flash(on ? `Ordinals follow ${this.journal().name}: 1st, 2nd and 3rd ${raised ? "with their letters raised" : "on the line"} as you type, on switching journals and from Check (Backspace straight after keeps what you typed)`
      : "Ordinals stay as you type them", 8000);
  }

  // Format ▸ House Style Follows the Journal: P values, units, ranges and the rest as you type and
  // paste (switching journals and Check for Submission still offer them)
  async toggleHouseStyle() {
    const on = this.prefs.houseStyle === false;
    try { this.prefs = await call("prefs_set", { houseStyle: on }); } catch { this.prefs = { ...this.prefs, houseStyle: on }; }
    this.refreshUI();
    this.flash(on ? `House style follows ${this.journal().name}: P values, units, ranges and the like are written its way as you type (Backspace straight after keeps what you typed)`
      : "House style stays as you type it (switching journals and Check for Submission still offer the journal's)", 8000);
  }

  // Format ▸ Figure References Follow the Template
  async toggleFigrefs() {
    const on = this.prefs.figrefs === false;
    try { this.prefs = await call("prefs_set", { figrefs: on }); } catch { this.prefs = { ...this.prefs, figrefs: on }; }
    this.refreshUI();
    this.flash(on ? `Typed figure references follow the template: “Figure 2” becomes “${formsOf(this.journal()).fig} 2” as you type, linked to the figure when it's placed (⌘Z straight after keeps what you typed)`
      : "Typed figure references stay as you type them (switching templates still offers to update them)", 8000);
  }

  // Review ▸ Compare: this document and another version of it (a Word file back from a co-author,
  // or another prose document), in a window of its own: the differences tracked, or (view "beside",
  // else as last chosen) the two versions side by side (sidebyside.js)
  async compareWith(path = null, view = null) {
    if (!path) {
      try { path = await call("choose_file", "compare"); } catch (e) { return message("Couldn't compare", e.message); }
      if (!path) return null;
    }
    const otherName = baseName(path).replace(/\.(docx|prose)$/i, "");
    let author = otherName;
    try { author = await call("compare_author", path); } catch { /* the file's name */ }
    const body = document.createElement("div");
    body.className = "compare-ask";
    const beside = (view ?? this.prefs.compareView) === "beside";
    body.innerHTML = `<p>Compare <b>${esc(this.name)}</b> with <b>${esc(otherName)}</b>. The comparison opens in a window of its own.</p>
      <label class="radio"><input type="radio" name="which" value="revised" checked> ${esc(otherName)} is the newer version: its differences show as changes</label>
      <label class="radio"><input type="radio" name="which" value="original"> ${esc(otherName)} is the older version: this document's differences show as changes</label>
      ${compareViewChoice(beside)}
      <label class="field">Changes by<input class="cmp-author" type="text" value="${esc(author)}"></label>`;
    const ok = await openDialog({ title: "Compare Documents", body, width: 520, buttons: [{ label: "Cancel", value: false }, { label: "Compare", value: true, primary: true }] });
    if (!ok) return null;
    const revised = body.querySelector('input[name="which"]:checked').value === "revised";
    const by = body.querySelector(".cmp-author").value.trim() || author;
    const shown = this.keepCompareView(body);
    this.flash("Comparing…", 20000);
    let res;
    try {
      res = await call("compare_start", this.docId, docToPandoc(this.view.state.doc, this.meta), this.references, this.renderSettings(this.view.state.doc),
        this.name, path, revised, revised ? by : (this.author() || by), !this.info.windows || !!this.singleWindow, shown);
    } catch (e) { this.flash(""); return message("Couldn't compare", e.message); }
    if (res && res.opened) { this.flash("The comparison opened in a window of its own"); return res; }
    if (res) this.showComparison(res);   // (one window: here)
    return res;
  }

  // Review ▸ Response to Reviewers: a document answering the decision letter (pasted) point by
  // point, with the comments in this manuscript too; in a window of its own
  // ---------------------------------------------------------------------------------------
  // Google Docs, through files (File ▸ Copy for Google Docs…): a Word file to upload, its version kept
  // as "Sent to Google Docs"; what comes back (downloaded as Word) goes in with Review ▸ Combine
  async copyForGoogleDocs() {
    const done = await this.exportAs("docx", null, { label: "Sent to Google Docs", google: true });
    if (!done) return null;
    const body = document.createElement("div");
    body.innerHTML = `<ol class="steps"><li>In Google Drive: <b>New ▸ File upload</b>, the Word file you just made; open it with Google Docs and <b>File ▸ Save as Google Docs</b>.</li>
      <li><b>Share</b> it with your co-authors. As Commenters, their edits come as suggestions; as Editors, prose still finds what they changed.</li>
      <li>When they're done: <b>File ▸ Download ▸ Microsoft Word (.docx)</b>, then here <b>Review ▸ Combine…</b> with that file. When prose asks which version it was made from, choose “Sent to Google Docs”: only what they changed comes in, under their names, with their comments.</li></ol>
      <p class="note">File ▸ Google Docs Setup… can do the uploading and downloading for you, with your Google account.</p>`;
    await openDialog({ title: "Copy for Google Docs", body, width: 560, buttons: [{ label: "OK", value: true, primary: true }] });
    return done;
  }

  // Google Docs, automatically (googledocs.js; gdrive.py, your own Google key): sent to your Drive as a
  // Google Doc (its version kept, "Sent to Google Docs"), and brought back as a Word file into Combine
  googleSetup() { return googleDocs.setup(this); }

  async sendToGoogle() {
    // (the references first, whether or not Google is set up: refaudit.js. The Google Doc is this
    // document's text alone, a linked supplement's file not sent: its references are this document's)
    const parts = await this.printedParts({ supplement: false });
    if (parts.error) return this.exportStopped(parts, "Couldn't send it");
    if (!(await this.refAudit.gate("the Google Doc", { parts }))) return null;
    if (!(await googleDocs.ready(this))) return null;
    const to = await googleDocs.whereTo(this);   // (a new Google Doc, or one sent before with its text replaced)
    if (!to) return null;
    if (to.fetch) return googleDocs.bringBack(this, to.fetch);
    const doc = withoutLeftOut(this.view.state.doc).doc;   // (what's left out isn't sent: leaveout.js)
    const supp = supplementOf(doc);
    const pandoc = docToPandoc(this.withSupplementList(doc), this.meta, this.pandocOpts(doc, { commentThread: (id) => this.comments.threadFor(id), detachedComments: this.comments.detachedAt(doc), part: supp ? "main" : null,
      coauthorDetails: this.settings.coauthorDetails === true }));   // (the author details for co-authors, as Export as Word last chose)
    let vid = null;
    if (!(await this.historyCopySavedFirst())) return null;
    if (this.settings.id) { try { vid = await call("keep_version", this.docId, this.settings.id, this.sentPayload(), "Sent to Google Docs", this.path || null, this.name); } catch { vid = null; } }
    return googleDocs.send(this, [this.docId, pandoc, this.renderSettings(doc), parts.references, this.name, vid ? `${this.settings.id}/${vid}` : null], { update: to.update, version: vid });
  }

  fetchFromGoogle() { return googleDocs.bringBack(this); }

  // ---------------------------------------------------------------------------------------
  // Review ▸ Combine… (combine.js): co-authors' copies (Word files, or prose documents) folded into
  // this one, each compared with the version it was made from, so only what they changed comes in,
  // tracked under their name; what you've changed since stays
  async combineFiles(paths = null, { baseVid = null, author = null } = {}) {
    paths = paths || await call("choose_combine_files").catch(() => []);
    if (!paths || !paths.length) return null;
    const report = [], offers = [];   // (offers: the settings each has otherwise)
    for (const path of paths) {
      let got;
      // (the file's name: this loop's own baseName, below, is the version's)
      const fileName = String(path).split(/[\\/]/).pop();
      try {
        const r = await slowWork(this, { label: "Combining", name: fileName, step: "Reading the text and pictures" }, () => call("combine_read", this.docId, path, this.references));
        if (r.cancelled) continue;
        got = r.value;
        r.work.close();
      } catch (e) { report.push({ name: fileName, error: e.message }); continue; }
      if (got.journals) tookJournals(this, got.journals);   // (their copy brought its versions' journals to this computer)
      const { doc: theirs, meta: theirMeta } = pandocToDoc(got.pandoc);
      // (the version they were sent: the Word file's stamp, else the one you choose)
      let base = null, baseName = "", kept = null;
      const [uid, vid] = String(got.stamp || "").split("/");
      if (uid && vid && uid === this.settings.id) {
        try { kept = await call("version_pandoc", this.docId, uid, vid); base = baseFor(kept, got.prose); baseName = "the version it was made from"; } catch { base = null; }
      }
      if (!base && baseVid && this.settings.id) {
        try { kept = await call("version_pandoc", this.docId, this.settings.id, baseVid); base = baseFor(kept, got.prose); baseName = "the version sent to Google Docs"; } catch { base = null; }
      }
      if (!base) {
        const chosen = await this.chooseSentVersion(got.name, got.prose);
        if (!chosen) continue;
        ({ doc: base, name: baseName, kept = null } = chosen);
      }
      const who = this.combineAuthor(theirs, author || got.author);
      // (the Supplementary Information's own file: that part only; it's in a file of its own here too: there)
      const part = got.part || (isSupplementCopy(base, theirs) ? "supplement" : null);
      const linked = supplementOf(this.view.state.doc);
      if (part === "supplement" && linked && linked.linked) {
        report.push({ name: got.name, skipped: `it's the Supplementary Information, which is in a file of its own here: open “${linked.node.attrs.file}” and combine it there.` });
        continue;
      }
      // (a Word file: prose's citations and cross-references spelled as Word has them, as Compare does)
      let word = false;
      if (!got.prose) {
        const nums = computeNumbers(base);
        word = { spell: (n) => (n.type.name === "xref" ? xrefLabel(n.attrs.target, nums) : n.type.name === "citation" ? citeLabel(n.attrs.keys, nums) : null),
          refTitles: this.references.map((r) => ({ title: r.title, family: ((r.author || [])[0] || {}).family })) };
      }
      const threads = (got.review && got.review.comments) || {}, ours = structuredClone(this.comments.threads);
      const res = combineOne(base, this.view.state.doc, theirs, { author: who, firstId: newChangeId(), threads, ours: this.comments.threads, me: this.author(), word, part });
      this.applyCombined(res, who);
      // (their references merged with these by paper, not by key: archivelink.py, 4.7 rule 7)
      this.addReferenceRecords(got.references || [], true);   // (the same Undo as the combined text: refsstep.js)
      await this.joinHeld(got.allReferences);   // (their copy's holds from the PDF or the page, joined into ours)
      this.archive.saidRenamed(got.renamed, `${who}’s copy`);
      // (the same paper with other details in their copy: each field shown, theirs taken only if ticked,
      // never dropped unseen: refaudit.js; one Undo)
      let refsDiffer = 0, refsTaken = 0;
      if ((got.differs || []).length) {
        refsDiffer = got.differs.length;
        const keys = await this.refAudit.preview(`${who}’s details for references`, `${who}’s copy has other details for ${refsDiffer === 1 ? "a reference" : `${refsDiffer} references`} this document cites. Tick the ones to take; the rest keep this document’s details.`,
          got.differs.map((d) => ({ key: d.key, after: d.theirs, why: `differs in: ${d.fields.join(", ")}` })), { apply: "Take Theirs" });
        refsTaken = keys.length;
        if (keys.length) this.refAudit.commit(Object.fromEntries(got.differs.filter((d) => keys.includes(d.key)).map((d) => [d.key, d.theirs])));
      }
      // (the ORCID iDs and e-mails they filled in: their Word copy's table, or their copy's Document Info)
      const metaBefore = this.meta;
      const rows = authorApp.takeRows(this, theirMeta["prose-coauthor-details"] || rowsOfMeta(theirMeta), `${who}’s copy`);
      const rest = this.restOfCopy({ got, kept, theirMeta, metaBefore, who, part });
      offers.push({ author: who, there: `${who}’s copy`, away: true, settings: rest.kept });
      const details = [part ? "Only the Supplementary Information was compared: the file is that part." : "", rows, ...res.said,
        ...rest.said,
        describeLost(res.lost, who), ...describeYours(res.yours, ours, got.prose && kept && kept.review ? kept.review.comments : null, who),
        describeVersions(this.addVersionsUsed(got.versions))].filter(Boolean).map((x) => x.replace(/\.?$/, ".")).join(" ") || null;
      report.push({ name: got.name, author: who, changes: res.changes, comments: res.comments.length, conflicts: res.conflicts.length, clashes: res.clashes.length,
        leftOut: res.leftOut.filter((x) => x.id).length, gone: res.gone, base: baseName, details, refsDiffer, refsTaken });
    }
    return this.combineReport(report, { offers });
  }

  // The rest of a co-author's copy: a prose copy's Document Info, three ways, into this one's, what it has
  // in its references otherwise, said (against these as they are now: the details just taken from it are
  // these ones' too), and the settings it has otherwise, offered (kept: sharedrest.js); a Word copy's
  // author lines, and what prose doesn't read back from Word, said. {said: the report's sentences, kept}
  restOfCopy({ got, kept, theirMeta, metaBefore, who, part }) {
    const baseMeta = kept ? pandocToDoc(kept.pandoc).meta : null;
    if (!got.prose) {
      return { said: [part ? "" : authorNews(theirMeta, baseMeta || metaBefore, who),
        "From a Word file prose brings in the words, tables and comments: a picture, an equation, or bold and other formatting changed in Word isn't."], kept: [] };
    }
    const rest = restOfCopy({ base: { meta: baseMeta || {} }, ours: { meta: metaBefore }, theirs: { meta: theirMeta }, known: !!kept });
    // (against yours as they are, where the version it was made from isn't known; what it's linked to is its own)
    const has = (s) => ({ meta: {}, settings: like(s, this.settings), references: [] });
    const settings = sharedRest({ offer: true, base: has(kept ? kept.settings : this.settings), ours: has(this.settings), theirs: has(got.settings) });
    // (what filled in rows made the same already)
    for (const k of Object.keys(rest.meta)) if (JSON.stringify(this.meta[k]) === JSON.stringify(rest.meta[k])) { delete rest.meta[k]; rest.taken.meta = rest.taken.meta.filter((x) => x !== k); }
    this.applyCombinedRest(rest);
    return { said: [...describeRest(rest, `${who}’s copy`), kept ? describeEdited(editedReferences(kept.references, this.references, got.allReferences), who) : ""],
      kept: settings.kept.filter((x) => !["response", "manuscript", "package"].includes(x.key)) };
  }

  // Who made a co-author's copy: the name on most of its own tracked changes (yours left out), else
  // the Word file's last author
  combineAuthor(doc, fallback) {
    const counts = new Map();
    doc.descendants((n) => {
      for (const m of n.marks) if ((m.type.name === "insertion" || m.type.name === "deletion") && m.attrs.author && m.attrs.author !== this.author()) counts.set(m.attrs.author, (counts.get(m.attrs.author) || 0) + 1);
      return true;
    });
    const best = [...counts].sort((a, b) => b[1] - a[1])[0];
    return best ? best[0] : (fallback || "Co-author");
  }

  // The version a copy was made from, when its Word file doesn't say (Google Docs' doesn't): the
  // versions named when they were sent first, newest first; or the document as it is now (a plain
  // comparison, as Compare)
  // (whole: the copy is a prose document, with what's left out and every version in it)
  async chooseSentVersion(name, whole = false) {
    let list = [];
    try { list = this.settings.id ? (await call("versions_list", this.settings.id)).versions || [] : []; } catch { list = []; }
    const named = list.filter((v) => v.label), rest = list.filter((v) => !v.label).slice(0, 12);
    const when = (t) => new Date(t * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    const body = document.createElement("div");
    body.innerHTML = `<p>Which version was “${esc(name)}” made from? Only what's changed since then comes in, so what you've changed since isn't undone.</p>
      <div class="xref-list">${[...named, ...rest].map((v, i) => `<label class="xref-row"><input type="radio" name="base" value="${esc(v.id)}" ${i === 0 ? "checked" : ""}> <b>${esc(v.label || "Saved")}</b> ${esc(when(v.t))}${v.words ? ` · ${v.words} words` : ""}</label>`).join("")}
      <label class="xref-row"><input type="radio" name="base" value="" ${list.length ? "" : "checked"}> <b>The document as it is now</b> (every difference comes in, as Compare shows them)</label></div>`;
    const vid = await openDialog({ title: "Combine", body, width: 560,
      buttons: [{ label: "Cancel", value: null }, { label: "Combine", value: (dlg) => (dlg.querySelector("input:checked") || {}).value ?? "", primary: true }] });
    if (vid === null || vid === undefined) return null;
    // (saved and read again, as their copy was, so nothing but their changes is different)
    if (!vid) return { doc: whole ? pandocToDoc(docToPandoc(this.view.state.doc, this.meta)).doc : asSent(this.view.state.doc), name: "the document as it is now" };
    try {
      const got = await call("version_pandoc", this.docId, this.settings.id, vid);
      const v = list.find((x) => x.id === vid);
      return { kept: got, doc: baseFor(got, whole), name: v && v.label ? `“${v.label}”, ${when(v.t)}` : `the version saved ${when(v ? v.t : 0)}` };
    } catch (e) { await message("Couldn't read that version", e.message); return null; }
  }

  // The combined document in place (one step, ⌘Z takes it back), their comments on the same words,
  // and prose's notes (on the words already: combine.js): where you both changed the same words,
  // whose is whose; where a block couldn't be merged, theirs
  // (step, sent: a co-author's save combined by itself, sharing.js: only what differs is touched and
  // nothing scrolls, as you may be in the middle of a sentence)
  applyCombined(res, author, { step = null, sent = null } = {}) {
    // (one that a save brings goes in while others write, in the smallest steps: the file would lose it otherwise)
    if (!step && this.offNow("combine")) return;
    const tr = step ? becomes(closeHistory(this.view.state.tr), res.doc).step(step) : this.view.state.tr.replaceWith(0, this.view.state.doc.content.size, res.doc.content);
    const now = new Date().toISOString();
    const add = (from, to, thread) => this.comments.addStep(tr, newCommentId(), thread, { on: [[from, to, null]], pos: from, text: tr.doc.textBetween(from, to, " ", " "), was: null });
    for (const c of res.comments) add(c.from, c.to, { thread: (c.thread.thread || []).map((m) => ({ ...m })), resolved: !!c.thread.resolved, ...(c.thread.todo ? { todo: true } : {}) });
    // (their replies to your comments, in your threads: combine.js)
    for (const r of res.replies || []) this.comments.mergeReplies(r, tr);
    for (const k of res.notes || []) this.comments.addStep(tr, k.id, { thread: [{ author: "prose", date: now, text: k.text }], resolved: false });
    tr.setMeta(suggestChangesKey, { skip: true });
    if (sent) sent(tr);
    this.view.dispatch(step ? tr : tr.scrollIntoView());
    this.comments.render?.();
  }

  async combineReport(report, { history = false, offers = [] } = {}) {
    if (!report.length) return report;
    const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
    const body = document.createElement("div");
    body.innerHTML = report.map((r) => r.skipped ? `<p><b>${esc(r.name)}</b>: ${esc(r.skipped)}</p>` : r.error ? `<p><b>${esc(r.name)}</b>: couldn't be read (${esc(r.error)}).</p>`
      : `<p><b>${esc(r.author)}</b> (${esc(r.name)}, compared with ${esc(r.base)}): ${plural(r.changes, "change")}, ${plural(r.comments, "comment")}${r.clashes ? `; ${plural(r.clashes, "place")} where ${esc(r.author)} and someone else changed the same words, or where they appear (both side by side, with a note: keep one)` : ""}${r.conflicts ? `; ${plural(r.conflicts, "paragraph")} that couldn't be merged (yours kept, theirs in a note on it)` : ""}${r.leftOut ? `; ${plural(r.leftOut, "change")} of theirs to paragraphs you've deleted or rewritten since (in a note where each was)` : ""}.${r.gone.length ? ` Couldn't be placed in the text: “${esc(r.gone[0].slice(0, 120))}”${r.gone.length > 1 ? ` and ${r.gone.length - 1} more` : ""}.` : ""}</p>`).join("")
      + report.filter((r) => r.details).map((r) => `<p>${esc(r.details.replace(/^./, (c) => c.toUpperCase()).replace(/\.?$/, "."))}</p>`).join("")
      + report.filter((r) => r.refsDiffer).map((r) => `<p>${esc(r.author)}’s copy had other details for ${plural(r.refsDiffer, "reference")}: ${r.refsTaken ? `${r.refsTaken} taken (⌘Z puts them back)` : "this document’s kept"}.</p>`).join("")
      + (history
        // (History's drafts and copies: kept as a checkpoint, undone with Undo Combine; what combine.js leaves as yours)
        ? "<p class=\"note\">Their changes are tracked under the draft's or copy's name: Review ▸ Accept or Reject, one by one or all of them (Review ▸ Reviewers). Undo Combine (File ▸ History…, or the status bar) brings back the document as it was. Text only left out, put back or put in some Layout versions there, its words the same, is tracked too: the words as they were, deleted, and the same words as they are there.</p>"
        : "<p class=\"note\">Their changes are tracked under their names: Review ▸ Accept or Reject, one by one or all of one person's (Review ▸ Reviewers). ⌘Z takes the combining back.</p>");
    // (the settings that stay as yours, each to use or not: settingchoice.js)
    const offered = offers.map((r) => ({ ...r, settings: this.settingsKept(r.settings) })).filter((r) => r.settings.length), all = offered.flatMap((r) => r.settings);
    for (const r of offered) {
      const p = document.createElement("p"), b = document.createElement("b");
      b.textContent = `Settings kept as yours${offered.length > 1 ? ` (${r.author})` : ""}`;
      p.append(b);
      body.querySelector(".note").before(p, settingChoices.settingsList(this, r.settings, { whose: `${r.author}’s`, there: r.there, away: r.away, all }));
    }
    await openDialog({ title: "Combined", body, width: 560, buttons: [{ label: "OK", value: true, primary: true }] });
    return report;
  }

  // ---------------------------------------------------------------------------------------
  // Line references (a manuscript and its Response to Reviewers, linked both ways): a passage in the
  // manuscript, right-clicked, gets an anchor that moves with the text, and the response gets
  // "(lines 212–230)" (or the passage quoted with them), worked out from the manuscript's line-
  // numbered copy as it stands: the clean copy, or the one with its changes shown

  // The manuscript's copies, sent while its window is open, so its response numbers from them
  pushManuscriptSnapshot(now = false) {
    if (!this.settings.response || !this.settings.id) return null;
    const doc = withoutLeftOut(this.view.state.doc).doc;   // (as submitted: what's left out isn't there, leaveout.js)
    const supp = supplementOf(doc);
    const cleanDoc = cleanCopy(doc);
    const markedDoc = withoutComments(doc);
    const marked = docToPandoc(this.withSupplementList(markedDoc), this.meta, this.pandocOpts(markedDoc, supp ? { part: "main" } : {}));
    marked.meta["prose-markup"] = { t: "MetaString", c: "show" };
    const variants = { clean: docToPandoc(this.withSupplementList(cleanDoc), this.meta, this.pandocOpts(cleanDoc, supp ? { part: "main" } : {})), marked };
    const p = call("manuscript_snapshot", this.settings.id, this.docId, variants, this.renderSettings(doc), this.citedReferences(doc)).catch(() => null);
    return now ? p : null;
  }

  // Right-click ▸ Line Reference in Response / Quote in Response: the selected passage anchored here,
  // the reference (or the quote with it) sent to the response, at its cursor
  async lineRefToResponse(kind = "lines") {
    const st = this.view.state, { from, to, empty } = st.selection;
    if (empty || !this.settings.response) return null;
    const id = newId("lr");
    const tr = st.tr.addMark(from, to, schema.marks.lineref.create({ id }));
    tr.setMeta(suggestChangesKey, { skip: true });
    this.view.dispatch(tr);
    const quote = st.doc.textBetween(from, to, " ", " ").trim();
    await this.pushManuscriptSnapshot(true);
    try { await call("send_to_document", this.linkedPath(this.settings.response.file), { kind, anchor: id, quote }); }
    catch (e) { return message("Couldn't reach the response", e.message); }
    this.flash(kind === "quote" ? "Quoted in the response, with its line numbers" : "Its line numbers are in the response (they follow the passage as you edit)");
    return id;
  }

  // Messages from the other window: a line reference to put in (a response), a passage to show (a manuscript)
  async takeMessages() {
    if (!this.path) return;
    let list = [];
    try { list = await call("take_messages", this.path); } catch { list = []; }
    for (const m of list) {
      if (m.kind === "goto") this.goToAnchor(m.anchor);
      else if (m.kind === "lines" || m.kind === "quote") this.insertLineCite(m);
    }
    if (list.some((m) => m.kind !== "goto")) { this.lineRev = null; this.refreshLineNumbers(); }
  }

  insertLineCite(m) {
    const st = this.view.state;
    const cite = N.linecite.create({ anchor: m.anchor, lines: "" });
    if (m.kind === "quote") {
      // (the passage quoted, in quotation marks, then its lines)
      const para = N.paragraph.create(null, [schema.text(`“${m.quote}” (`), cite, schema.text(")")]);
      const $f = st.selection.$from;
      const at = $f.depth >= 1 ? $f.after(1) : st.doc.content.size;
      this.view.dispatch(st.tr.insert(Math.min(at, st.doc.content.size), N.blockquote.create(null, para)).scrollIntoView());
    } else {
      this.view.dispatch(st.tr.replaceSelectionWith(schema.text("(")).scrollIntoView());
      this.view.dispatch(this.view.state.tr.replaceSelectionWith(cite));
      this.view.dispatch(this.view.state.tr.insertText(")"));
    }
    this.view.focus();
  }

  // The manuscript's passage an anchor marks: selected and shown
  goToAnchor(anchor) {
    let a = null, b = null;
    this.view.state.doc.descendants((n, pos) => {
      if (n.isText && n.marks.some((m) => m.type === schema.marks.lineref && m.attrs.id === anchor)) { if (a === null) a = pos; b = pos + n.nodeSize; }
      return true;
    });
    if (a === null) return this.flash("That passage isn't in the manuscript any more");
    this.view.dispatch(this.view.state.tr.setSelection(TextSelection.create(this.view.state.doc, a, b)).scrollIntoView());
    this.view.focus();
  }

  // In a response: its line references worked out again whenever its manuscript changes
  async refreshLineNumbers(force = false) {
    const m = this.settings.manuscript;
    if (this.settings.role !== "response" || !m) return null;
    const path = this.linkedPath(m.file);
    let rev;
    try { rev = await call("manuscript_rev", m.docId || "", path); } catch { return null; }
    if (!force && rev === this.lineRev) return null;
    const anchors = new Set();
    this.view.state.doc.descendants((n) => { if (n.type === N.linecite) anchors.add(n.attrs.anchor); return true; });
    if (!anchors.size) { this.lineRev = rev; return null; }
    let res;
    try { res = await call("line_numbers", m.docId || "", path, this.settings.lineCopy || "clean"); } catch (e) { this.setStatus("lines", `Line numbers not updated: ${e.message}`, true); return null; }
    if (res.error) { this.setStatus("lines", `Line numbers not updated: ${res.error}`, true); return null; }
    this.lineRev = rev;
    const tr = this.view.state.tr;
    this.view.state.doc.descendants((n, pos) => {
      if (n.type !== N.linecite) return true;
      const a = res.anchors[n.attrs.anchor];
      const lines = !a ? "lines ?" : a.from === a.to ? `line ${a.from}` : `lines ${a.from}–${a.to}`;
      if (lines !== n.attrs.lines) tr.setNodeMarkup(pos, null, { ...n.attrs, lines });
      return false;
    });
    if (tr.docChanged) this.rawDispatch(tr.setMeta("addToHistory", false).setMeta(suggestChangesKey, { skip: true }));
    this.setStatus("lines", `Line numbers: the manuscript's ${this.settings.lineCopy === "marked" ? "copy with its changes shown" : "clean copy"}`);
    return res;
  }

  // In a response: which copy of the manuscript its line numbers are in
  toggleLineCopy() {
    this.settings.lineCopy = this.settings.lineCopy === "marked" ? "clean" : "marked";
    this.markDirty();
    this.refreshLineNumbers(true);
    this.flash(this.settings.lineCopy === "marked" ? "Line numbers in the manuscript's copy with its changes shown (the Submission Package makes it as a PDF)" : "Line numbers in the manuscript's clean copy");
  }

  // A line reference double-clicked: its passage, in the manuscript
  async showLineCite(pos) {
    const n = this.view.state.doc.nodeAt(pos);
    const m = this.settings.manuscript;
    if (!n || !m) return;
    try { await call("send_to_document", this.linkedPath(m.file), { kind: "goto", anchor: n.attrs.anchor }); } catch (e) { message("Couldn't open the manuscript", e.message); }
  }

  async responseToReviewers() {
    const anchors = this.comments.anchors(this.view.state.doc);
    const threads = this.comments.data().comments;
    // (comments whose words were deleted too: anchors.js)
    const detached = this.comments.detached();
    const open = [...new Set([...anchors.keys(), ...detached.keys()])].filter((id) => threads[id] && !threads[id].resolved).length;
    const body = document.createElement("div");
    body.className = "response-ask";
    body.innerHTML = `<p>Paste the decision letter: prose splits it into the reviewers and their points (numbered, bulleted, or one per paragraph), each quoted with a Response to write beneath it.</p>
      <textarea class="rsp-letter" rows="12" placeholder="Reviewer #1 (Remarks to the Author):&#10;1. …"></textarea>
      <p class="rsp-found note">Nothing pasted yet.</p>
      <label class="check"><input type="checkbox" class="rsp-comments" ${open ? "checked" : "disabled"}> Include the comments in this manuscript (${open} open)</label>`;
    const ta = body.querySelector(".rsp-letter"), found = body.querySelector(".rsp-found");
    this.completion?.box(ta);   // (Tab completion, as in the text: completion.js)
    this.grammar?.box(ta);   // (spelling, as in the text: boxspell.js)
    const update = () => {
      const s = parseLetter(ta.value);
      const n = (x) => x.groups.reduce((a, g) => a + g.points.length, 0);
      found.textContent = s.length ? `Found: ${s.map((x) => `${x.name} (${n(x)} point${n(x) === 1 ? "" : "s"})`).join(", ")}` : ta.value.trim() ? "No reviewers' points found: each paragraph will be one" : "Nothing pasted yet.";
    };
    ta.addEventListener("input", update);
    const ok = await openDialog({ title: "Response to Reviewers", body, width: 620,
      buttons: [{ label: "Cancel", value: false }, { label: "Create", value: true, primary: true }],
      onOpen: () => ta.focus(),
      validate: () => (!ta.value.trim() && !body.querySelector(".rsp-comments").checked ? "Paste the decision letter, or include the comments." : null) });
    if (!ok) return null;
    let sections = parseLetter(ta.value);
    if (!sections.length && ta.value.trim()) sections = [{ name: "Reviewers", short: "R", groups: [{ title: null, points: ta.value.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean) }] }];
    if (body.querySelector(".rsp-comments").checked) {
      const state = this.view.state;
      const whereOf = (pos) => {
        let heading = "";
        state.doc.nodesBetween(0, pos, (n) => { if (n.type === N.heading) heading = n.textContent; return !n.isTextblock; });
        return `page ${pageAt(state, pos)}${heading ? `, ${heading}` : ""}`;
      };
      sections = sections.concat(commentSections(threads, anchors, state.doc, whereOf, detached));
    }
    const doc = buildResponse({ manuscript: this.name, sections });
    const name = `Response to Reviewers – ${this.name}`;
    let res;
    // (a saved manuscript: the response is a file of its own beside it, linked both ways, so its line
    // references follow the manuscript; an unsaved one: a document to save, without them)
    if (this.path && this.settings.id) {
      const copy = (this.journal().revision || {}).line_numbers || "clean";
      try {
        res = await call("write_linked_document", this.docId, dirName(this.path), `${this.name} – Response to Reviewers`, {
          pandoc: docToPandoc(doc, {}), review: { comments: {} }, references: [], assets: [],
          settings: { journal: this.settings.journal, styles: this.settings.styles || {}, font: this.settings.font || null, role: "response", lineCopy: copy,
            manuscript: { file: baseName(this.path), docId: this.settings.id } } }, this.responsePathForTest || null);
      } catch (e) { return message("Couldn't make the response", e.message); }
      if (!res) return null;
      const sameFolder = dirName(res.path) === dirName(this.path);
      const wasSaved = !this.dirty;
      this.settings.response = { file: sameFolder ? baseName(res.path) : res.path, docId: res.id };
      this.markDirty();
      // (the link is all that changed in a manuscript that was saved: saved again, so it's kept)
      if (wasSaved) await this.save(false);
      this.pushManuscriptSnapshot(true);
      if (this.info.windows && !this.singleWindow) { await call("open_window", res.path); this.flash("The response opened in a window of its own, beside this manuscript: right-click a passage here ▸ Line Reference in Response", 9000); }
      else await this.openPath(res.path);
      return res;
    }
    try { res = await call("window_with", docToPandoc(doc, {}), { journal: this.settings.journal, submission: false, styles: this.settings.styles || {}, font: this.settings.font || null }, name, !this.info.windows || !!this.singleWindow); }
    catch (e) { return message("Couldn't make the response", e.message); }
    if (res && res.opened) { this.flash("The response opened in a window of its own"); return res; }
    if (res) { const old = this.docId; this.loadResult(res, true); if (old && old !== res.docId) call("close_document", old).catch(() => {}); }
    return res;
  }

  // The two versions compared, as this window's document (unsaved)
  showComparison(job) {
    if (this.offNow("compare")) return;
    const original = pandocToDoc(job.original), revised = pandocToDoc(job.revised);
    // A Word file: prose's citations and cross-references spelled as Word has them, its reference list set aside
    const nums = computeNumbers(job.wordSide === "original" ? revised.doc : original.doc);
    const spell = (n) => (n.type.name === "xref" ? xrefLabel(n.attrs.target, nums) : n.type.name === "citation" ? citeLabel(n.attrs.keys, nums) : null);
    const refTitles = (job.references || []).map((r) => ({ title: r.title, family: ((r.author || [])[0] || {}).family }));
    const { doc, changes } = compareDocs(original.doc, revised.doc, { author: job.author, firstId: newChangeId(),
      wordSide: job.wordSide || null, spell, refTitles });
    const old = this.docId;
    this.load({ docId: job.docId, path: null, name: job.name, doc, meta: revised.meta || {}, settings: job.settings || {},
      references: job.references || [], review: { comments: {} }, imported: {} });
    if (old && old !== job.docId) call("close_document", old).catch(() => {});
    this.dirty = true;
    this.touched = true;
    this.updateTitle();
    // (what each side is called in Side by Side: sidebyside.js)
    this.comparison = { old: job.oldName || "", new: job.newName || "" };
    if (job.view === "beside") {
      this.openSideBySide();
      this.flash(changes ? "The older version is on the left, the newer on the right. Tracked Changes shows the same differences to accept or reject" : "No differences: the two versions are the same", 9000);
      return;
    }
    this.flash(changes ? `${changes} change${changes === 1 ? "" : "s"} by ${job.author}: Review ▸ Accept or Reject (or Reviewers for all of them)` : "No differences: the two versions are the same", 9000);
  }

  // Side by Side (Review ▸ Side by Side; sidebyside.js): this document's tracked changes read as two
  // versions next to each other, over the window; read only. A comparison names its two sides
  toggleSideBySide() {
    if (this.sideBySide) return this.closeSideBySide();
    let any = !!this.comparison;
    if (!any) this.view.state.doc.descendants((n) => { if (!any && n.marks.some((m) => m.type === schema.marks.insertion || m.type === schema.marks.deletion)) any = true; return !any; });
    if (!any) return this.sideBySideNothing();
    return this.openSideBySide();
  }

  // Side by Side on a document with no tracked changes: there is nothing to put next to it yet, so
  // it's said (a dialog, not a line in the status bar), with the ways to get a second version
  async sideBySideNothing() {
    const history = this.historyOn() && !!this.settings.id;
    const choice = await openDialog({ title: "Side by Side",
      body: `<p>Side by Side puts two versions of a document next to each other. <b>${esc(this.name)}</b> has no tracked changes, so there is no second version to show yet.</p>
        <p class="note">Compare it with another file${history ? ", or with one of its own checkpoints," : ""} and the two open side by side.</p>`,
      width: 480, buttons: [{ label: "Cancel", value: null }, ...(history ? [{ label: "Compare with a Checkpoint…", value: "history" }] : []), { label: "Compare with a File…", value: "file", primary: true }] });
    if (choice === "file") return this.compareWith(null, "beside");
    if (choice === "history") {
      if (this.prefs.compareView !== "beside") { this.prefs = { ...this.prefs, compareView: "beside" }; call("prefs_set", { compareView: "beside" }).catch(() => {}); }
      return this.openHistory();
    }
    return null;
  }

  openSideBySide() {
    if (this.sideBySide) return this.sideBySide;
    const names = this.comparison && (this.comparison.old || this.comparison.new) ? this.comparison : { old: "without the changes", new: "with the changes" };
    // (the editor's own views, for reading: what they'd open or change does nothing here)
    const read = new Set(["docId", "figureWidths", "figureJournal", "citeFallback", "referenceTitle", "numberedHeadings", "abbreviationList", "authorInfo"]);
    const ctx = new Proxy({}, { get: (_t, name) => (read.has(name) ? this.ctx[name] : name === "measureCrop" ? () => Promise.reject(new Error("read only")) : name === "pageOf" ? () => "" : () => {}) });
    this.view.dom.blur();
    this.sideBySide = new SideBySide(this.el.app || document.getElementById("app"), {
      doc: () => this.view.state.doc, names, nodeViews: nodeViews(ctx), keyLabel,
      plugins: () => [headingNumbersPlugin(() => this.numberedHeadings()), parIndentPlugin(), longWordsPlugin(), supplementPlugin(), tableNotesPlugin(), refsPlugin(() => {})],
      ready: (view) => { const refs = refsKey.getState(this.view.state); if (refs && refs.entries) view.dispatch(view.state.tr.setMeta(refsKey, refs.entries)); },
      // (the page's fonts, sizes and look, as app.css reads them from the page)
      dress: (el) => { el.style.cssText = this.el.page.style.cssText; for (const c of ["xref-bold"]) el.classList.toggle(c, this.el.page.classList.contains(c)); },
      tracked: () => this.closeSideBySide(),
    });
    document.body.classList.add("side-by-side");
    this.applyView();
    this.refreshUI();
    return this.sideBySide;
  }

  closeSideBySide() {
    if (!this.sideBySide) return false;
    clearTimeout(this.sideBySideTimer);
    this.sideBySide.destroy();
    this.sideBySide = null;
    document.body.classList.remove("side-by-side");
    this.applyView();
    this.refreshUI();
    if (this.view) this.view.focus();
    return true;
  }

  sideBySideSoon() {
    clearTimeout(this.sideBySideTimer);
    this.sideBySideTimer = setTimeout(() => { if (this.sideBySide) this.sideBySide.refresh(); }, 120);
  }

  // Review ▸ Compare, one button for the two ways to compare (ribbon.js, choices): it runs, and is
  // named for, the one last chosen in its ▾ menu (the setting compareButton; Compare until then).
  // Compare here starts its dialog on tracked changes, as the menu says; Review ▸ Compare Documents…
  // on the way of showing them last chosen
  compareButton() {
    const ways = {
      compare: { label: "Compare", icon: "compare", item: "Compare (Tracked Changes)…", run: () => this.compareWith(null, "tracked"),
        title: "This document and another version of it (a Word file back from a co-author), in a window of its own, the differences as tracked changes. The arrow has Side by Side" },
      sideBySide: { label: "Side by Side", icon: "sideBySide", item: "Side by Side", run: () => this.run("sideBySide"),
        title: "This document's tracked changes as two versions next to each other: the older on the left, the newer on the right, what differs lit up (read only). The arrow has Compare" },
    };
    const now = () => (this.prefs?.compareButton === "sideBySide" ? "sideBySide" : "compare");
    const choose = (way) => {
      if (way !== now()) {
        this.prefs = { ...this.prefs, compareButton: way };
        call("prefs_set", { compareButton: way }).catch(() => {});
        this.ribbon.drawBody();
      }
      return ways[way].run();
    };
    return { id: "compareButton", get label() { return ways[now()].label; }, get icon() { return ways[now()].icon; }, get title() { return ways[now()].title; },
      run: () => ways[now()].run(), choicesTitle: "Compare or Side by Side",
      choices: () => Object.keys(ways).map((way) => ({ label: ways[way].item, checked: way === now(), run: () => choose(way) })) };
  }

  // The Compare dialogs' choice of how the differences show, kept for the next time
  keepCompareView(body) {
    const shown = body.querySelector('input[name="cmp-view"]:checked').value;
    if (shown !== (this.prefs.compareView || "tracked")) {
      this.prefs = { ...this.prefs, compareView: shown };
      call("prefs_set", { compareView: shown }).catch(() => {});
    }
    return shown;
  }

  // File ▸ History… ▸ Compare…: the selected checkpoint with the document as it is, or with any
  // other checkpoint, the older one's differences from the newer; in a window of its own
  async historyCompare(entry, closePanel) {
    let list = [];
    try { list = (await call("history", "list", { doc: this.settings.id })).entries || []; } catch { list = []; }
    const label = (e) => `${stamp(e.t).replace(".", ":")}${e.note ? ` (${e.note})` : ""}`;
    const body = document.createElement("div");
    body.className = "compare-ask";
    body.innerHTML = `<p>Compare the checkpoint from <b>${esc(label(entry))}</b> with:</p>
      <select class="cmp-other" aria-label="Compare with"><option value="">The document as it is now</option>${list.filter((e) => e.id !== entry.id).map((e) => `<option value="${esc(e.id)}">The checkpoint from ${esc(label(e))}</option>`).join("")}</select>
      ${compareViewChoice(this.prefs.compareView === "beside")}`;
    const ok = await openDialog({ title: "Compare Checkpoints", body, width: 520, buttons: [{ label: "Cancel", value: false }, { label: "Compare", value: true, primary: true }] });
    if (!ok) return null;
    const other = list.find((e) => e.id === body.querySelector(".cmp-other").value) || null;
    const shown = this.keepCompareView(body);
    // (the older of the two on the left; the document as it is now is the newest)
    const [older, newer] = other && other.t < entry.t ? [other, entry] : [entry, other];
    const names = { old: `${this.name}, ${label(older)}`, new: newer ? `${this.name}, ${label(newer)}` : `${this.name}, as it is now` };
    const here = !this.info.windows || !!this.singleWindow;
    let res;
    try {
      res = await call("history_compare", this.docId, this.settings.id, older.id, newer ? newer.id : null, docToPandoc(this.view.state.doc, this.meta), this.references,
        this.renderSettings(this.view.state.doc), names, this.author(), here, shown);
    } catch (e) { await message("Couldn't compare", e.message); return null; }
    if (res && res.opened) { this.flash("The comparison opened in a window of its own"); return res; }
    if (res) { closePanel(); this.showComparison(res); }
    return res;
  }

  // Review ▸ Reviewers: each person's changes, shown or hidden (hidden: as if accepted, as in
  // Word), and all of one person's accepted or rejected
  applyReviewerFilter() {
    let style = document.getElementById("reviewer-filter");
    if (!style) { style = document.createElement("style"); style.id = "reviewer-filter"; document.head.appendChild(style); }
    const q = (name) => `"${String(name).replace(/["\\]/g, "\\$&")}"`;
    style.textContent = [...(this.hiddenReviewers || [])].map((name) =>
      `.ProseMirror ins[data-author=${q(name)}] { color: inherit !important; text-decoration: none !important; }
       .ProseMirror del[data-author=${q(name)}] { display: none !important; }`).join("\n");
  }

  async reviewersDialog() {
    const list = track.reviewers(this.view.state.doc);
    this.hiddenReviewers = this.hiddenReviewers || new Set();
    const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
    const body = document.createElement("div");
    body.className = "reviewers";
    const render = () => {
      const now = track.reviewers(this.view.state.doc);
      body.innerHTML = now.length ? `<p class="hint">Whose changes show. A person's hidden changes show as if accepted; comments stay shown.</p>`
        + now.map((r) => `<div class="rv-row" data-name="${esc(r.name)}"><label><input type="checkbox" ${this.hiddenReviewers.has(r.name) ? "" : "checked"}> <b>${this.together.panes.dot(r.name)}${esc(r.name)}</b></label>
          <span class="note">${plural(r.insertions, "insertion")}, ${plural(r.deletions, "deletion")}</span>
          <span class="rv-acts"><button data-act="accept">Accept All</button><button data-act="reject">Reject All</button></span></div>`).join("")
        : `<p class="hint">No tracked changes in this document.</p>`;
      for (const row of body.querySelectorAll(".rv-row")) {
        const name = row.dataset.name;
        row.querySelector("input").onchange = (e) => { if (e.target.checked) this.hiddenReviewers.delete(name); else this.hiddenReviewers.add(name); this.applyReviewerFilter(); };
        for (const b of row.querySelectorAll("button")) b.onclick = () => {
          const c = b.dataset.act === "accept" ? track.acceptAllBy(name) : track.rejectAllBy(name);
          if (c(this.view.state, this.view.dispatch)) this.flash(`${b.dataset.act === "accept" ? "Accepted" : "Rejected"} all of ${name}'s changes: ⌘Z takes it back`);
          this.hiddenReviewers.delete(name);
          this.applyReviewerFilter();
          render();
        };
      }
    };
    render();
    await openDialog({ title: "Reviewers", body, width: 560, buttons: [{ label: "Done", value: true, primary: true }] });
  }

  toggleSubmission() {
    this.settings.submission = !this.settings.submission;
    this.applyGeometry();
    this.markDirty();
    this.scheduleRender(0);
    this.refreshUI();
  }

  // A figure's alt text: what it shows, in a sentence or two, for screen readers (an accessible PDF,
  // which UC Davis asks dissertations to be, needs it for every figure)
  async editAlt(pos) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || node.type !== N.figure) return;
    const body = document.createElement("div");
    body.className = "alt-edit";
    body.innerHTML = `<p class="hint">What the figure shows, in a sentence or two, for someone who can't see it: the kind of plot and its main finding, not the whole caption.</p>
      <textarea class="alt-text" rows="4" placeholder="e.g. Bar chart: shoot number is three times higher in shaded trees than in trees in full sun.">${esc(node.attrs.alt || "")}</textarea>`;
    const ta = body.querySelector("textarea");
    this.completion?.box(ta);   // (Tab completion, as in the text: completion.js)
    this.grammar?.box(ta);   // (spelling, as in the text: boxspell.js)
    const ok = await openDialog({ title: "Alt Text", body, width: 520, onOpen: () => ta.focus(),
      buttons: [{ label: "Cancel", value: false }, { label: "OK", value: true, primary: true }] });
    if (!ok) return;
    const now = this.view.state.doc.nodeAt(pos);
    if (!now || now.type !== N.figure) return;
    this.rawDispatch(this.view.state.tr.setNodeMarkup(pos, null, { ...now.attrs, alt: ta.value.trim() }));
  }

  // The journal's ways for the labels and numbers shown in the editor: its legends' label, how its
  // text names figures, its sections, its names for supplementary items, Extended Data (Nature)
  applyJournalStyle() {
    const j = this.journal();
    labelStyle.fig = j.label;
    labelStyle.bar = j.bar;
    [labelStyle.ref, labelStyle.refs] = (j.figure_refs || {}).main || [null, null];
    labelStyle.start = (j.figure_refs || {}).start || null;
    labelStyle.outside = (j.figure_refs || {}).outside || null;
    labelStyle.supp = suppForms(j);
    labelStyle.pageOf = (id) => this.pageOfId(id);
    numberingStyle.extended = !!labelStyle.supp.extended;
    numberingStyle.extendedTables = !!labelStyle.supp.extended_tbl;
    numberingStyle.siExtended = !!labelStyle.supp.si_extended;
    numberingStyle.suppRefs = (j.supplement && j.supplement.refs) || "own";
    numberingStyle.dataAfterFile = !!(j.supplement && j.supplement.data_after_file);
    numberingStyle.headings = this.numberedHeadings();
    sectionUse.spec = j.structure || null;
    sectionUse.name = j.name;
    // (legends: what follows the number, and the titles shown in the journal's way, redrawn)
    const legends = JSON.stringify(j.legends || null);
    if (legends !== this.legendStyleWas) {
      this.legendStyleWas = legends;
      setLegendStyle(j.legends);
      if (this.view) queueMicrotask(() => this.view.dispatch(this.view.state.tr.setMeta(legendsKey, "style")));
    }
    // (table notes lettered, or marked as the journal marks them: the letters on screen redrawn)
    const notes = JSON.stringify(j.table_notes || null);
    if (notes !== this.noteStyleWas) {
      this.noteStyleWas = notes;
      setNoteStyle(j.table_notes);
      if (this.view) queueMicrotask(() => this.view.dispatch(this.view.state.tr.setMeta(notesKey, "style")));
    }
  }

  // The page an item with this id is on (a heading, for a cross-reference to its page)
  pageOfId(id) {
    let at = null;
    this.view.state.doc.descendants((n, pos) => { if (at === null && n.attrs && n.attrs.id === id) at = pos; return at === null; });
    return at === null ? null : pageAt(this.view.state, at);
  }

  // The journal's name while the authors typed under the title are left out of the pages and
  // exports, as it prints Document Info's and there are some (pandoc.js), else null. The editor
  // greys those lines then (typedauthors.js), and Check for Submission says so (check.js).
  typedAuthorsOut() {
    if (!this.info) return null;   // (starting up)
    const j = this.journal();
    return !j.thesis && !j.letter && !(j.look || {})["authors-in-text"] && Array.isArray(this.meta.authors) && this.meta.authors.length ? j.name : null;
  }

  // What every part of an export needs: all the numbers (a part refers to the other's) and the
  // journal's names for supplementary items
  pandocOpts(doc, extra = {}) {
    const numbers = numberTable(computeNumbers(doc));
    // (a heading's page on prose's own pages, for a page reference in Word; a copy without what's left
    // out, leaveout.js, has the document's)
    if (sourceOf(doc) === this.view.state.doc) {
      this.view.state.doc.descendants((n, pos) => {
        if (n.type === N.heading && n.attrs.id && numbers[n.attrs.id] !== undefined) numbers[n.attrs.id] += `|${pageAt(this.view.state, pos) ?? ""}`;
        return n.type !== N.paragraph;
      });
    }
    // (a supplement's own file: the references its manuscript cites, as its manuscript last said)
    let cites = citeLists(doc);
    if (this.settings.role === "supplement") cites = { main: this.settings.mainCites || [], supp: cites.supp.filter((k) => !(this.settings.mainCites || []).includes(k)) };
    // (abbreviations spelled out where they're first used, and the list of them)
    const defs = this.abbrevDefs();
    const abbrev = this.prefs.abbrevAuto !== false && defs.size ? abbrevExpansions(doc, defs, this.journal().abbreviations || {}, numberingStyle.byChapter) : [];
    const letter = this.letterMeta();
    // (a structured abstract's headings are left out for a journal that prints a plain one: frontmatter.js)
    const plain = !this.journal().thesis && !(((this.journal().structure || {}).abstract || {}).headings || []).length;
    // (the authors typed under the title left out where the journal prints Document Info's, so they don't print twice)
    const typedAuthorsOut = this.typedAuthorsOut() !== null;
    // (legendTitles: each legend's title marked, for the filter to print in the journal's way: legends.js)
    // (the author block made from Document Info: in the template's punctuation; left out where the journal prints the authors itself)
    const authorBlock = { authorStyle: blockStyle(this.journal()), authorBlockOut: !authorsInText(this.journal()),
      // (the CRediT block's statement in the journal's wording, unless the block's switch says otherwise: credit.js)
      creditForms: this.journal().statements || {} };
    // (leaveOut: what's left out isn't on the pages or in an export: leaveout.js)
    return { plainAbstract: plain, sections: sectionMarks, kinds: sectionKinds, numbers, supp: labelStyle.supp, cites, abbrevAt: expansionMap(doc, abbrev), abbrevList: abbreviationList(doc, defs), typedAuthorsOut, legendTitles: true, leaveOut: true, ...authorBlock,
      ...(this.settings.role === "supplement" ? { part: "supplement" } : {}), ...(letter ? { meta: letter } : {}), ...extra };
  }

  // ---------------------------------------------------------------------------------------
  // Abbreviations (abbrev.js): the document's own and your own for every document
  abbrevDefs() { return abbrevDefinitions(this.settings.abbreviations || [], this.prefs.abbreviations || []); }

  redrawAbbreviations() {
    this.rawDispatch(this.view.state.tr.setMeta(abbrevKey, { redraw: true }).setMeta("addToHistory", false).setMeta("noDirty", true));
    tocs.refresh();
  }

  // A definition typed in the text ("single-nucleotide polymorphism (SNP)"): the document's, unless
  // it's already defined the same way; a different long form for one already defined is left as typed
  addAbbreviation(d) {
    if (this.offNow("settings")) return false;
    const have = this.abbrevDefs().get(d.short);
    if (have) return have.long.toLowerCase() === d.long.toLowerCase() ? "same" : false;
    this.settings.abbreviations = [...(this.settings.abbreviations || []), { short: d.short, long: d.long }];
    this.markDirty();
    return "added";
  }

  // "Add as abbreviation?" answered Add (or Add in the Abbreviations pane): defined, and the typed
  // definition made the short form (Backspace straight after puts both back)
  addTypedAbbreviation(def) {
    if (!def) return false;
    const ok = this.addAbbreviation({ short: def.short, long: def.long });
    if (!ok) { this.flash(`${def.short} is already defined another way (References ▸ Abbreviations ▸ Edit List…)`, 7000); return false; }
    const undefine = ok === "added" ? () => this.removeAbbreviation(def.short) : null;
    if (!takeInTyped(this.view, def, undefine)) { this.redrawAbbreviations(); return false; }
    this.flash(`${def.short} added: printed “${def.long} (${def.short})” wherever it's first used, shown with a faint tint. Backspace straight after keeps what you typed; References ▸ Abbreviations lists it`, 9000);
    this.abbrevPane.soon();
    this.view.focus();
    return true;
  }

  removeAbbreviation(short) {
    if (this.offNow("settings")) return;
    this.settings.abbreviations = (this.settings.abbreviations || []).filter((d) => d.short !== short);
    this.markDirty();
    setTimeout(() => this.redrawAbbreviations(), 0);
  }

  // References ▸ Abbreviations: the document's and your own, to add to, change or take out; and the
  // abbreviations used but not defined, to define
  async abbreviationsDialog() {
    const own = (this.settings.abbreviations || []).map((d) => ({ ...d, mine: false }));
    const personal = (this.prefs.abbreviations || []).filter((p) => !own.some((d) => d.short === p.short)).map((d) => ({ ...d, mine: true }));
    const missing = undefinedAbbreviations(this.view.state.doc, this.abbrevDefs());
    const body = document.createElement("div");
    body.className = "abbr-dialog";
    const rowHtml = (d) => `<tr><td><input class="ab-short" value="${esc(d.short || "")}" placeholder="SNP"></td><td><input class="ab-long" value="${esc(d.long || "")}" placeholder="single-nucleotide polymorphism"></td>
      <td class="ab-mine-cell"><input type="checkbox" class="ab-mine" ${d.mine ? "checked" : ""} title="For all your documents"></td><td><button type="button" class="ab-del" title="Take it out">✕</button></td></tr>`;
    body.innerHTML = `<p class="note">Type the short form everywhere: prose spells it out where it's first used (in the abstract, the main text${numberingStyle.byChapter ? ", each chapter" : ""}${(this.journal().abbreviations || {}).legends ? " and each legend" : ""}), and one used too few times as its long form alone. Typing “long form (SHORT)” in the text offers to add one. The Abbreviations pane (References ▸ Abbreviations) shows where each is used.</p>
      <table class="ab-table"><thead><tr><th>Short</th><th>Long form</th><th title="For all your documents">All</th><th></th></tr></thead><tbody>${[...own, ...personal].map(rowHtml).join("")}</tbody></table>
      <button type="button" class="ab-add">Add</button>
      ${missing.length ? `<h3>Used here with no definition</h3><p class="note">${missing.slice(0, 30).map((m) => `<button type="button" class="ab-missing" data-short="${esc(m.short)}">${esc(m.short)}</button>`).join(" ")}</p>` : ""}`;
    const tbody = body.querySelector("tbody");
    body.querySelector(".ab-add").onclick = () => { tbody.insertAdjacentHTML("beforeend", rowHtml({})); tbody.lastElementChild.querySelector(".ab-short").focus(); };
    body.addEventListener("click", (e) => {
      if (e.target.classList.contains("ab-del")) e.target.closest("tr").remove();
      if (e.target.classList.contains("ab-missing")) {
        tbody.insertAdjacentHTML("beforeend", rowHtml({ short: e.target.dataset.short }));
        tbody.lastElementChild.querySelector(".ab-long").focus();
        e.target.remove();
      }
    });
    const ok = await openDialog({ title: "Abbreviations", body, width: 640,
      buttons: [{ label: "Cancel", value: false }, { label: "Save", value: true, primary: true }] });
    if (!ok) return null;
    const rows = [...tbody.querySelectorAll("tr")].map((tr) => ({ short: tr.querySelector(".ab-short").value.trim(), long: tr.querySelector(".ab-long").value.trim(), mine: tr.querySelector(".ab-mine").checked }))
      .filter((r) => r.short && r.long);
    this.settings.abbreviations = rows.filter((r) => !r.mine).map(({ short, long }) => ({ short, long }));
    const mine = rows.filter((r) => r.mine).map(({ short, long }) => ({ short, long }));
    try { this.prefs = await call("prefs_set", { abbreviations: mine }); } catch { this.prefs = { ...this.prefs, abbreviations: mine }; }
    this.markDirty();
    this.redrawAbbreviations();
    this.scheduleRender(0);
    return rows;
  }

  // Definitions typed out in the text (a Word file's): taken in, the text left with the short forms
  takeInAbbreviations() {
    const res = takeInDefinitions(this.view.state, (short) => (this.abbrevDefs().get(short) || {}).long || null);
    if (!res) return 0;
    for (const d of res.defined) if (!this.abbrevDefs().has(d.short)) this.settings.abbreviations = [...(this.settings.abbreviations || []), d];
    this.view.dispatch(res.tr);
    this.markDirty();
    this.redrawAbbreviations();
    return res.defined.length;
  }

  // The main text as exported: listing its supplement where the journal asks (supplement.js)
  withSupplementList(doc) {
    const spec = this.journal().supplement || {};
    const s = supplementOf(doc);
    if (!spec.list || !s || s.linked) return doc;
    const kind = (this.journal().structure ? [...(this.journal().structure.back || []), ...(this.journal().structure.body || [])] : []).find((e) => e[0] === "supplementary");
    return withListing(doc, computeNumbers(doc), spec, (kind && kind[1]) || spec.list_heading, this.figureRange());
  }

  // How the journal joins a range of figures ("–", Science's " to ")
  figureRange() { return (this.journal().figure_refs || {}).range || "–"; }

  // ---------------------------------------------------------------------------------------
  // The Supplementary Information (supplement.js): Insert ▸ Supplementary Information makes it (or
  // goes there); Data File… adds a file to it; it can live in a file of its own
  insertSupplementPart() {
    const s = supplementOf(this.view.state.doc);
    if (s && s.linked) return this.openSupplementFile();
    insertSupplement(this.view.state, this.view.dispatch);
    this.view.focus();
    if (!s) this.flash(`${labelStyle.supp.title}: what you write, place or insert here is numbered S1, S2… and exported as a file of its own`, 7000);
    return true;
  }

  removeSupplementPart() {
    const s = supplementOf(this.view.state.doc);
    if (!s) return;
    removeSupplement(this.view.state, this.view.dispatch);
    this.flash(s.linked ? "The link to the supplement's own file is taken out (the file stays; ⌘Z puts the link back)" : `${labelStyle.supp.title} taken out (⌘Z puts it back)`, 7000);
  }

  // The supplement in a file of its own (its band's Own File…): saved beside this document, linked
  // both ways; a card here says where it is. Cross-references still number from it.
  linkedPath(file) {
    if (!file) return null;
    if (isAbsolute(file)) return file;   // (/…, C:\\…, \\\\server\\…)
    const dir = dirName(this.path || "");
    return dir ? joinPath(dir, file) : file;
  }

  // The main text's items, for the supplement's own file to number its references to them by
  mainIndex(doc) {
    const t = numberTable(computeNumbers(doc));
    return Object.entries(t).filter(([, v]) => /^(fig|tbl|eq|sec):/.test(v)).map(([id, v]) => {
      const [kind, rest] = v.split(":");
      const number = (rest || "").split("|")[0];
      return { id, kind, number: /^\d+$/.test(number) ? Number(number) : number };
    }).filter((x) => x.number !== "");
  }

  async supplementToOwnFile(path = null) {
    const doc = this.view.state.doc;
    const s = supplementOf(doc);
    if (!s || s.linked) return null;
    if (!this.path) return message("Save the document first", "The supplement's own file goes beside it, linked to it: save this document, then choose Own File… again.");
    const title = doc.firstChild.type === N.title ? doc.firstChild : null;
    const siDoc = N.doc.create(null, [...(title ? [title] : []), s.node]);
    const anchors = this.comments.anchors(doc);
    const all = this.comments.data().comments || {};
    const comments = {};
    for (const [id, a] of anchors) if (a.from > s.pos && all[id]) comments[id] = all[id];
    const mainName = baseName(this.path);
    const payload = {
      pandoc: docToPandoc(siDoc, this.meta), review: { comments }, references: this.citedReferences(siDoc), assets: this.usedAssets(siDoc),
      settings: { journal: this.settings.journal, styles: this.settings.styles || {}, font: this.settings.font || null, role: "supplement", main: { file: mainName, docId: this.settings.id || "" },
        mainItems: this.mainIndex(doc), mainCites: citeLists(doc).main, numberedHeadings: this.settings.numberedHeadings, raggedRight: this.settings.raggedRight, hyphenate: this.settings.hyphenate },
    };
    let res;
    try { res = await call("write_linked_document", this.docId, dirName(this.path), `${this.name} – ${labelStyle.supp.title}`, payload, path); }
    catch (e) { return message("Couldn't save the supplement's own file", e.message); }
    if (!res) return null;
    const sameFolder = dirName(res.path) === dirName(this.path);
    const file = sameFolder ? baseName(res.path) : res.path;
    const items = itemIndex(siDoc);
    // (its comments went with it: they aren't here any more, until ⌘Z)
    this.view.dispatch(clearComments(this.view.state, Object.keys(comments)).setMeta(suggestChangesKey, undefined).replaceWith(s.pos, s.pos + s.node.nodeSize, N.supplement_link.create({ file, docId: res.id, items })));
    this.linkStamp = null;
    this.flash(`${labelStyle.supp.title} saved as “${res.name}”, linked to this document: cross-references still number from it, and exports and the Submission Package include it`, 9000);
    return res;
  }

  async openSupplementFile() {
    const s = supplementOf(this.view.state.doc);
    if (!s || !s.linked) return;
    const path = this.linkedPath(s.node.attrs.file);
    const stamp = await call("file_stamp", path).catch(() => null);
    if (stamp == null) return message("The supplement's file isn't there", `prose looked for “${s.node.attrs.file}” beside this document. If it was moved, Bring It Back In won't work either: move it back beside this document.`);
    return this.openPath(path);
  }

  // The supplement's own file read back (for an export, Bring It Back In, or its numbers): {doc,
  // references, review, stamp} or null, with its figures copied into this document's assets
  async readLinkedSupplement(withAssets = true) {
    const s = supplementOf(this.view.state.doc);
    if (!s || !s.linked) return null;
    let got;
    try { got = await call("read_linked_document", this.docId, this.linkedPath(s.node.attrs.file), withAssets); } catch { return null; }
    if (!got || got.error) return null;
    const { doc } = pandocToDoc(got.pandoc);
    return { doc, references: got.references || [], review: got.review || {}, stamp: got.stamp, file: s.node.attrs.file };
  }

  async supplementBringIn() {
    const s = supplementOf(this.view.state.doc);
    if (!s || !s.linked) return null;
    const got = await this.readLinkedSupplement(true);
    const inner = got && supplementOf(got.doc);
    if (!inner || inner.linked) return message("Couldn't bring it back in", `prose couldn't read “${s.node.attrs.file}” beside this document: it may have been moved or renamed.`);
    const now = supplementOf(this.view.state.doc);
    const tr = this.view.state.tr.replaceWith(now.pos, now.pos + now.node.nodeSize, inner.node);
    this.view.dispatch(this.comments.merge((got.review && got.review.comments) || {}, tr));
    this.addReferenceRecords(got.references, true);   // (the same Undo as bringing it in)
    this.refreshBibliography(true);
    this.flash(`${labelStyle.supp.title} is back at the end of this document. Its own file is still where it was: delete it in ${FILES_APP} when you no longer need it.`, 9000);
    return true;
  }

  // An export's supplement from its own file, numbered with this document's items: `got`, the file as
  // the export read it once (printedParts: the export check checked its references from that same read)
  linkedSupplementPandoc(got, docx = false, submission = false) {
    // (neither file's left-out text: leaveout.js)
    const mainDoc = withoutLeftOut(this.view.state.doc).doc, suppDoc = withoutLeftOut(got.doc).doc;
    const saved = numberingStyle.linked;
    numberingStyle.linked = this.mainIndex(mainDoc);
    try {
      const nums = computeNumbers(suppDoc);
      const spec = this.journal().supplement || {};
      const doc = submission ? withoutExtended(suppDoc, nums) : suppDoc;
      const exp = supplementForExport(doc, nums, spec, { submission, range: this.figureRange() });
      this.linkedDataFiles = dataFiles(suppDoc, nums, spec);
      const mainCites = citeLists(mainDoc).main;
      const own = citeLists(suppDoc).supp;
      this.linkedSupplementCites = own.filter((k) => !mainCites.includes(k));
      const opts = { ...this.pandocOpts(suppDoc), part: "supplement", cites: { main: mainCites, supp: own.filter((k) => !mainCites.includes(k)) } };
      if (docx) opts.commentText = () => "";
      return docToPandoc(exp.doc, this.meta, opts);
    } finally { numberingStyle.linked = saved; }
  }

  // What an export prints, read once: the export check checks these very references and the export
  // is handed them (refaudit.js printedParts: this document's cited ones and a linked supplement's own,
  // fresh from its file)
  printedParts(opts = {}) {
    return printedParts(this, opts);
  }

  // The other file of a manuscript and its supplement, read again when it changes: the link's
  // index here (cross-references number from it), or the manuscript's items in a supplement's file
  async checkSupplementLink() {
    const doc = this.view.state.doc;
    const s = supplementOf(doc);
    if (s && s.linked) {
      const path = this.linkedPath(s.node.attrs.file);
      const stamp = await call("file_stamp", path).catch(() => null);
      if (stamp == null || stamp === this.linkStamp) return;
      const got = await this.readLinkedSupplement(false);
      if (!got) return;
      this.linkStamp = stamp;
      const items = itemIndex(got.doc);
      const now = supplementOf(this.view.state.doc);
      if (now && now.linked && JSON.stringify(items) !== JSON.stringify(now.node.attrs.items)) {
        this.rawDispatch(this.view.state.tr.setNodeMarkup(now.pos, null, { ...now.node.attrs, items }).setMeta("addToHistory", false));
        labels.refresh(computeNumbers(this.view.state.doc));
      }
      return;
    }
    if (this.settings.role === "supplement" && this.settings.main && this.path) {
      const path = this.linkedPath(this.settings.main.file);
      const stamp = await call("file_stamp", path).catch(() => null);
      if (stamp == null || stamp === this.linkStamp) return;
      let got;
      try { got = await call("read_linked_document", this.docId, path, false); } catch { return; }
      if (!got || got.error) return;
      this.linkStamp = stamp;
      const main = pandocToDoc(got.pandoc).doc;
      const items = this.mainIndex(main);
      const cites = citeLists(main).main;
      if (JSON.stringify(items) !== JSON.stringify(this.settings.mainItems) || JSON.stringify(cites) !== JSON.stringify(this.settings.mainCites)) {
        this.settings.mainItems = items;
        this.settings.mainCites = cites;
        numberingStyle.linked = items;
        labels.refresh(computeNumbers(this.view.state.doc));
        this.markDirty();
      }
    }
  }

  async insertDataFiles() {
    const s = supplementOf(this.view.state.doc);
    if (s && s.linked) return message("The supplement is in its own file", "Open it (Insert ▸ Supplementary Information) to add a data file there.");
    let files;
    try { files = await call("add_data_files", this.docId); } catch (e) { return message("Couldn't add the file", e.message); }
    if (!files || !files.length) return null;
    for (const f of files) insertDataFile(f)(this.view.state, this.view.dispatch);
    this.view.focus();
    this.flash(files.length === 1 ? `${files[0].name}: a supplementary data file, with its title and legend to write` : `${files.length} supplementary data files added`);
    return files;
  }

  // Keep Here (Picture ▸ Keep Here, or under the figure): a figure or table printed exactly where
  // it's placed. Without it, one that doesn't fit where it is goes with its legend to the top or
  // bottom of a page, so the text fills the page (prose.lua's placement, pages and PDF; LaTeX's floats)
  setKeepHere(pos, on) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || ![N.figure, N.table_figure].includes(node.type)) return false;
    this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, null, node.type === N.figure ? withPlace(node.attrs, { where: on ? "here" : "auto" }) : { ...node.attrs, pin: !!on }));
    this.scheduleRender(0);
    this.flash(on ? "Kept here: it prints exactly where it's placed" : "It fills the page: it prints at the top or bottom of a page when it doesn't fit here");
    return true;
  }

  // Where a figure goes on the page (right-click ▸ Position on Page, the Picture tab, a drag on the
  // pages): change, as figureplace.js withPlace takes it. The figure selected, as it was
  setPosition(pos, change) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || node.type !== N.figure) return false;
    const limits = placeLimits(this.view.state.doc, pos, this.journal());
    const why = change.where === "auto" ? "" : limits.off || (change.where === "here" ? limits.noHere : change.col ? limits.noColumns : "");
    if (why) { this.flash(why); return false; }
    const attrs = withPlace(node.attrs, change);
    const selected = this.view.state.selection.node === node;
    const tr = this.view.state.tr.setNodeMarkup(pos, null, attrs);
    if (selected) tr.setSelection(NodeSelection.create(tr.doc, pos));
    this.view.dispatch(tr);
    this.scheduleRender(0);
    const label = objectLabel(node.attrs.id, labels.nums, "fig").replace(/[\s|.:]+$/, "") || "The figure";
    const now = placeOf(attrs);
    this.flash(now.where === "auto" ? `${label} fills the page again (Automatic)` : `${label}: ${placeText(now)}`);
    return true;
  }

  // A figure let go between two blocks (figuredrag.js; to: figureplace.js gapsOf): Here, typed there now. The
  // window stays where it is: that's where the pointer is
  placeHere(pos, to) {
    const { state } = this.view, node = state.doc.nodeAt(pos);
    if (!node || node.type !== N.figure) return false;
    const why = placeLimits(state.doc, pos, this.journal()).off || hereWhy(state.doc, pos, to, this.journal());
    if (why) { this.flash(why); return false; }
    this.view.dispatch(hereTr(state, pos, to));
    // (selected still where it is now; with Track Changes on, what's selected is lost with the move)
    if (state.selection.node === node && !(this.view.state.selection instanceof NodeSelection)) {
      let at = null;
      this.view.state.doc.descendants((n, p) => { if (n.type === N.figure && n.attrs.id === node.attrs.id && !n.marks.some((m) => m.type.name === "deletion")) at = p; return at === null; });
      if (at !== null) this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, at)));
    }
    this.scheduleRender(0);
    // (its number as it is now: moved past another figure, it has changed)
    this.flash(`${objectLabel(node.attrs.id, computeNumbers(this.view.state.doc), "fig").replace(/[\s|.:]+$/, "") || "The figure"}: Here`);
    return true;
  }

  // Position on Page ▸ On a Page…: the page by its number
  async editPosition(pos) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || node.type !== N.figure) return null;
    const limits = placeLimits(this.view.state.doc, pos, this.journal());
    if (limits.off) return this.flash(limits.off);
    const name = objectLabel(node.attrs.id, labels.nums, "fig").replace(/[\s|.:]+$/, "") || "The figure";
    const at = labels.placed.get(node.attrs.id) || labels.places.get(node.attrs.id);
    const change = await positionDialog(node.attrs, limits, { name, pages: this.pageCount || 0, now: (at && at.page) || pageAt(this.view.state, pos) });
    return change && this.setPosition(pos, change);
  }

  // A figure, table or equation moved between the main text and the supplement (right-click)
  // A figure, table or numbered equation moved up or down the page (movefigure.js): past the block
  // beside it, its legend with it; everything renumbers and one ⌘Z puts it back
  moveItem(dir) {
    if (cropping.view) return false;
    const ok = moveItem(dir)(this.view.state, this.view.dispatch);
    if (!ok) this.flash(dir < 0 ? "It's at the top of this part of the document" : "It's at the end of this part of the document");
    return ok;
  }

  moveObjectToSupplement(pos) {
    if (moveToSupplement(pos)(this.view.state, this.view.dispatch)) this.flash(`Moved to the ${labelStyle.supp.title}: numbered with its items now (⌘Z puts it back)`);
  }

  moveObjectToMain(pos) {
    if (moveToMain(pos)(this.view.state, this.view.dispatch)) this.flash("Moved into the main text: numbered with its figures now (⌘Z puts it back)");
  }

  // Numbered As (the Picture and Table tabs, the right-click menu): a figure or table numbered with
  // the main text's, the supplementary ones or Extended Data, whatever heading it's under; Automatic
  // puts it back to what its heading or place says (supplement.js partChoices)
  setItemPart(pos, value) {
    if (!setPart(pos, value)(this.view.state, this.view.dispatch)) return false;
    const now = (partChoices(this.view.state.doc, pos) || []).find((c) => c.checked);
    if (now) this.flash(`Numbered as ${now.label.replace(/^[^:]+: /, "")} now (⌘Z puts it back)`);
    this.scheduleRender(0);
    return true;
  }

  // A line typed in a small dialog (legendlabels.js: Edit Legend Label…); null: cancelled
  askText(title, label, value = "") { return ask(title, label, value); }

  // Legend Label (the Picture and Table tabs; the right-click menu's, legendlabels.js): the selected
  // figure's or table's label the journal's (Automatic), words of its own, or none
  labelOptions(state) {
    const at = movableAt(state);
    if (!at || at.node.type === N.math_display) return [{ value: "auto", label: "Automatic" }];
    const t = itemLabelText(at.node, labels.nums, objectLabel);
    const own = at.node.attrs.label;
    return [{ value: "auto", label: t.auto ? `Automatic: ${t.auto}` : "Automatic" }, { value: "own", label: own ? `Own Words: ${own}` : "Own Words…" }, { value: "none", label: "None" }];
  }
  labelValue(state) {
    const at = movableAt(state);
    const own = at && at.node.type !== N.math_display ? at.node.attrs.label : null;
    return own == null ? "auto" : own === "" ? "none" : "own";
  }
  async changeItemLabel(value) {
    const at = movableAt(this.view.state);
    if (!at || at.node.type === N.math_display) return;
    let v = value === "auto" ? null : value === "none" ? "" : undefined;
    if (v === undefined) {
      const t = itemLabelText(at.node, labels.nums, objectLabel);
      v = await this.askText("Edit Legend Label", "Printed in place of the journal's label and what follows it:", t.now);
      if (v == null) { this.refreshUI?.(); return; }
    }
    const pos = movableAt(this.view.state)?.pos ?? at.pos;
    if (setItemLabel(pos, v)(this.view.state, this.view.dispatch)) {
      this.flash(v == null ? "The journal's label again (⌘Z puts it back)" : v === "" ? "Label taken out: not printed (⌘Z puts it back)" : "Label set by hand: printed as you wrote it (⌘Z puts it back)");
      this.scheduleRender(0);
    }
    this.view.focus();
  }

  // (the ribbon's Numbered As list for the selected figure or table)
  // (the Picture tab's Position on Page, and Format ▸ Figure Position)
  positionLimits(state) {
    const pos = selectedFigure(state);
    return pos == null ? { off: "Click a figure first", columns: false, noColumns: "", noHere: "" } : placeLimits(state.doc, pos, this.journal());
  }
  positionOptions(state, what) {
    const pos = selectedFigure(state), a = pos == null ? {} : state.doc.nodeAt(pos).attrs, limits = this.positionLimits(state);
    return (what === "col" ? columnChoices(a, limits) : whereChoices(a, limits).filter((c) => !(c.change.where === "here" && limits.noHere && !c.checked)))
      .map((c) => ({ value: c.change[what], label: c.label }));
  }
  positionMenu() {
    const pos = selectedFigure(this.view.state), a = pos == null ? null : this.view.state.doc.nodeAt(pos).attrs;
    const p = a ? placeOf(a) : null, tick = (k, v) => !!p && p.where !== "auto" && p[k] === v;
    return { title: "Figure Position", items: [
      { title: "Automatic", action: "figureAuto", check: !!p && p.where === "auto" }, { title: "Top of Page", action: "figureTop", check: tick("where", "top") },
      { title: "Bottom of Page", action: "figureBottom", check: tick("where", "bottom") }, { title: "Here", action: "figureHere", check: tick("where", "here") }, "-",
      { title: "Either Column", action: "figureAnyColumn", check: tick("col", "") }, { title: "Left Column", action: "figureLeft", check: tick("col", "left") },
      { title: "Right Column", action: "figureRight", check: tick("col", "right") }, "-",
      { title: "On a Page…", action: "figurePage", check: !!p && !!p.page }, { title: "On Any Page", action: "figureAnyPage" }] };
  }

  partOptions(state) {
    const at = movableAt(state);
    const list = at && at.node.type !== N.math_display ? partChoices(state.doc, at.pos) : null;
    return list ? list.map((c) => ({ value: c.value, label: c.label })) : [{ value: "", label: "Automatic" }];
  }
  partValue(state) {
    const at = movableAt(state);
    const c = at && at.node.type !== N.math_display ? (partChoices(state.doc, at.pos) || []).find((x) => x.checked) : null;
    return c ? c.value : "";
  }

  // A data file's Open (in its own app), Replace… (another file, its legend kept) and Show in Finder
  // (the file it came from, else the document's copy)
  async dataFileAction(what, pos) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || node.type !== N.data_file) return null;
    try {
      if (what === "replace") {
        const files = await call("add_data_files", this.docId, false);
        if (!files || !files.length) return null;
        const f = files[0];
        const now = this.view.state.doc.nodeAt(pos);
        if (now && now.type === N.data_file) this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, null, { ...now.attrs, asset: f.asset, name: f.name, bytes: f.bytes, original: f.original }));
        this.flash(`${f.name} is the data file now (its legend kept)`);
        return f;
      }
      return await call(what === "open" ? "open_data_file" : "show_data_file", this.docId, node.attrs.asset, node.attrs.original || "");
    } catch (e) {
      return message("Couldn't do that", e.message);
    }
  }

  // A dissertation (the template says so): figures, tables, equations and references numbered by
  // chapter, chapters under "Chapter N", the dissertation's details in Document Info
  applyThesis() {
    const on = !!this.journal().thesis;
    numberingStyle.byChapter = on;
    document.body.classList.toggle("thesis", on);
  }

  // Alignment: each paragraph's own (Home ▸ Paragraph, ⌘L ⌘E ⌘R ⌘J), else the document's:
  // justified, or left-aligned with Layout ▸ Justify Text off. (Not a tracked change, as in Word
  // with formatting changes not tracked; Undo takes it back.)
  documentAlign() { return this.settings.raggedRight ? "left" : "justify"; }

  align(value) {
    cmd.setAlign(value, this.documentAlign())(this.view.state, (tr) => this.rawDispatch(tr.scrollIntoView()));
    this.view.focus();
    this.refreshUI();
  }

  toggleJustify() {
    this.settings.raggedRight = !this.settings.raggedRight;
    this.applyGeometry();
    this.markDirty();
    this.scheduleRender(0);
    this.refreshUI();
    this.flash(this.settings.raggedRight ? "Text left-aligned (ragged right), except paragraphs aligned by hand" : "Text justified, except paragraphs aligned by hand");
  }

  // Layout ▸ Hyphenate: off (no word broken with a hyphen at a line's end) unless it's turned on,
  // each document its own; the editor, the pages, Word and LaTeX follow it. The title, the authors
  // and the headings are never hyphenated.
  toggleHyphenate() {
    this.settings.hyphenate = !this.settings.hyphenate;
    this.applyGeometry();
    this.markDirty();
    this.scheduleRender(0);
    this.refreshUI();
    this.flash(this.settings.hyphenate ? "Words broken with a hyphen at the end of a line where it helps (never in the title or headings)" : "No word broken with a hyphen at the end of a line");
  }

  // Numbered headings (1, 1.1, 1.1.1): the journal's way unless the document says otherwise;
  // turned back to the journal's way, the document follows the journal again
  numberedHeadings() {
    return this.settings.numberedHeadings ?? !!(this.journal() || {}).numbered_headings;
  }

  refreshNumbers() {
    numberingStyle.headings = this.numberedHeadings();
    this.rawDispatch(this.view.state.tr.setMeta(numbersKey, true).setMeta(supplementKey, true).setMeta(abbrevKey, { redraw: true }).setMeta("addToHistory", false).setMeta("noDirty", true));
    labels.refresh(computeNumbers(this.view.state.doc));
    tocs.refresh();
    this.navigation.update(this.view.state.doc);
  }

  toggleNumbering() {
    const next = !this.numberedHeadings();
    this.settings.numberedHeadings = next === !!this.journal().numbered_headings ? null : next;
    this.refreshNumbers();
    this.markDirty();
    this.scheduleRender(0);
    this.refreshUI();
    this.flash(next ? "Headings numbered 1, 1.1, 1.1.1 (not References, Acknowledgements and the like; right-click a heading to leave it out)"
      : "Headings not numbered", next ? 6000 : 3000);
  }

  // Right-click a heading: number it or leave it out
  toggleHeadingNumber(pos) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || node.type !== N.heading) return;
    this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, null, { ...node.attrs, unnumbered: !node.attrs.unnumbered }));
  }

  // ---------------------------------------------------------------------------------------
  // 7. Figures, equations, citations, cross-references, links
  // (read in with progress past a second, placed where the cursor was when it began: addfigs.js; a
  // mosaic document drawn by mosaic first, mosaicfigs.js)
  async insertPicture(path = null) {
    if (this.offNow("figures")) return null;
    return insertFigureFiles(this, path ? [path] : null);
  }

  // A figure file just placed: a mosaic document's AutoSave hint (mosaicfigs.js)
  async afterAdded(info) {
    await autosaveHint(this, info);
  }

  // Where the progress of work that takes a while shows: a part of the status bar of its own (addfigs.js)
  workHost() {
    if (!this.el.workHost) this.updateStatus();
    return this.el.workHost || this.el.status;
  }

  // A figure placed (Insert ▸ Picture, dropped): from a PDF of several pages, the pages chosen, each
  // a figure of its own, in order (a PDF of all the main figures: each of them)
  async placeFigure(info) {
    let pages = [1];
    if ((info.pages || 1) > 1) {
      pages = await this.choosePages(info, { multiple: true });
      if (!pages) return null;
    }
    let each = [{ page: 1, width: info.width, height: info.height, crop_top: info.crop_top, crop_bottom: info.crop_bottom }];
    if (pages.length > 1 || pages[0] !== 1) {
      try { each = (await call("figure_pages", this.docId, info.asset, pages)).pages; } catch (e) { return message("Couldn't read the PDF's pages", e.message); }
    }
    for (const p of each) { cmd.insertFigure({ ...info, ...p, pageId: (info.pageIds || [])[p.page - 1] || "" })(this.view.state, this.view.dispatch); this.legendFromFigure(this.view.state.selection.from); }
    this.view.focus();
    this.showObjectTab("picture");
    if (each.length > 1) this.flash(`Placed ${each.length} figures: pages ${pages.join(", ")} of ${baseName((info.original || ""))}`, 6000);
    return each;
  }

  // The pages of a PDF to choose from, each as a picture: one (Choose Page…), or several
  async choosePages(info, { multiple = true, current = null } = {}) {
    const n = info.pages, file = baseName((info.original || "the PDF"));
    const body = document.createElement("div");
    body.className = "page-picker";
    body.innerHTML = `<p class="pk-hint">${multiple ? "Click a page to place it. ⌘-click or Shift-click to choose several: each is placed as a figure of its own, in order. Double-click to place one at once."
      : "Click the page this figure should show."}</p>
      <div class="pk-grid">${Array.from({ length: n }, (_, i) => `<button class="pk-thumb" data-page="${i + 1}" aria-label="Page ${i + 1}"><img src="${assetUrl(this.docId, info.asset, i + 1, 0.5)}" alt=""><span>${i + 1}</span></button>`).join("")}</div>
      ${multiple ? '<p class="pk-row"><button class="pk-all">Choose All</button></p>' : ""}`;
    let chosen = new Set(current ? [current] : []), last = null;
    const paint = () => body.querySelectorAll(".pk-thumb").forEach((b) => b.classList.toggle("chosen", chosen.has(Number(b.dataset.page))));
    paint();
    body.addEventListener("click", (e) => {
      const b = e.target.closest(".pk-thumb");
      if (b) {
        const p = Number(b.dataset.page);
        if (multiple && e.shiftKey && last) for (let i = Math.min(last, p); i <= Math.max(last, p); i++) chosen.add(i);
        else if (multiple && (e.metaKey || e.ctrlKey)) { if (chosen.has(p)) chosen.delete(p); else chosen.add(p); }
        else chosen = new Set([p]);
        last = p;
        paint();
      } else if (e.target.closest(".pk-all")) {
        chosen = new Set(Array.from({ length: n }, (_, i) => i + 1));
        paint();
      }
    });
    body.addEventListener("dblclick", (e) => {
      const b = e.target.closest(".pk-thumb");
      if (!b) return;
      chosen = new Set([Number(b.dataset.page)]);
      paint();
      body.closest("dialog")?.querySelector(".dialog-buttons button.primary")?.click();
    });
    const ok = await openDialog({ title: multiple ? `Pages of ${file}` : `Choose a Page of ${file}`, body, width: 760,
      buttons: [{ label: "Cancel", value: false }, { label: multiple ? "Place" : "Show This Page", value: true, primary: true }],
      validate: () => (chosen.size ? null : "Click a page first.") });
    return ok ? [...chosen].sort((a, b) => a - b) : null;
  }

  // Right-click a figure ▸ Choose Page…: another page of its PDF
  async chooseFigurePage(pos) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || node.type !== N.figure) return;
    const a = node.attrs;
    let r;
    try { r = await call("figure_pages", this.docId, a.asset, []); } catch (e) { return message("Couldn't read the PDF's pages", e.message); }
    if (r.count < 2) { this.flash("This figure's PDF has only one page"); return; }
    const pages = await this.choosePages({ asset: a.asset, pages: r.count, original: a.journalCopy || a.original }, { multiple: false, current: a.page });
    if (!pages) return;
    const p = (await call("figure_pages", this.docId, a.asset, pages)).pages[0];
    // (a page of a mosaic document: its id there, so the figure follows that page: mosaicfigs.js)
    let pageId = "";
    if (a.sourceSig) { try { pageId = await call("mosaic_page_id", this.docId, a.journalCopy || a.original, a.sourceSig, p.page); } catch { pageId = ""; } }
    const now = this.view.state.doc.nodeAt(pos);
    if (!now || now.type !== N.figure) return;
    this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, null, { ...now.attrs, page: p.page, width: p.width, height: p.height,
      cropTop: p.crop_top || 0, cropBottom: p.crop_bottom || 0, cropLeft: 0, cropRight: 0, autocrop: true, ...(a.sourceSig ? { pageId } : {}) }));
  }

  // Files dropped on the window (window.py gives their paths): Word and prose documents opened (here
  // if this one is blank, else in windows of their own), figures placed where they were dropped
  async dropFiles(paths) {
    document.body.classList.remove("dropping");
    const docs = paths.filter((p) => /\.docx$/i.test(p) || isLatexPath(p) || !!splitExt(p, this.info.docExts)[1]);   // (.pwf, an older .prose, Word, LaTeX)
    const figs = paths.filter((p) => /\.(pdf|svg|png|jpe?g|tiff?|gif|webp|bmp|heic|heif|mff|mosaic|figasm)$/i.test(p));   // (a mosaic document too: mosaicfigs.js)
    const latex = await latexFolders(paths.filter((p) => !docs.includes(p) && !figs.includes(p)));   // (a LaTeX project's folder: latexio.js)
    const other = paths.filter((p) => !docs.includes(p) && !figs.includes(p) && !latex.includes(p));
    if (figs.length) {
      // (every file in one add: k of n, one ⌘Z; placed where they were dropped)
      const at = this.dragAt && this.view.posAtCoords({ left: this.dragAt.x, top: this.dragAt.y });
      await insertFigureFiles(this, figs, { at: at ? at.pos : null });
    }
    if (docs.length) await this.openFromSystem(docs);
    for (const p of latex) await openLatex(this, p);
    if (other.length) this.flash(`prose opens Word, LaTeX and prose documents, and places PDF, SVG, PNG, JPEG, TIFF, GIF, WebP and HEIC pictures and mosaic documents: ${other.map((p) => baseName(p)).join(", ")} left alone`
      + (other.some((p) => /\.e?ps$/i.test(p)) ? " (save an EPS as a PDF or SVG first)" : ""), 9000);
  }

  // Replace Picture: another file in the figure's place, keeping its legend and references. A PDF
  // of several pages (main figures printed together) shows the figure's own page of it, measured and
  // cropped as that page, not page 1 (which add_figure measures); page 1 when it has fewer pages.
  // path: the file (the self-test's), else chosen
  async replaceFigure(pos, path = null) {
    if (this.offNow("figures")) return;
    const node = this.view.state.doc.nodeAt(pos);
    if (!node) return;
    const got = await readOneFigure(this, path, "Replacing the picture");   // (with progress past a second: addfigs.js)
    if (!got) return;
    const { info, ctl } = got;
    const want = Number(node.attrs.page) || 1;
    let page = 1, size = info;
    if (want > 1 && (info.pages || 1) >= want) {
      try {
        const got = await call("figure_pages", this.docId, info.asset, [want]);
        if (got && got.pages && got.pages[0]) { page = want; size = got.pages[0]; }
      } catch { /* (page 1's, then) */ }
    }
    // (where the figure is now: the text may have changed while the file was chosen)
    let at = null;
    this.view.state.doc.descendants((n, p) => { if (at === null && n.type === N.figure && n.attrs.id === node.attrs.id) at = p; return at === null; });
    if (at === null || ctl.cancelled) { figureDropped(this, ctl, info); return; }
    const now = this.view.state.doc.nodeAt(at);
    this.view.dispatch(this.view.state.tr.setNodeMarkup(at, null, { ...now.attrs, asset: info.asset, page, width: size.width, height: size.height,
      original: info.original, cropTop: size.crop_top || 0, cropBottom: size.crop_bottom || 0, cropLeft: 0, cropRight: 0, autocrop: true,
      pageId: (info.pageIds || [])[page - 1] || "", sourceSig: info.sourceSig || "", journalCopy: "" }));
    figureDone(ctl, info);
    // (the new picture's panels: prompts for new ones, labels for ones it no longer has marked)
    await this.figurePanelsChanged(node.attrs.id, true);
  }

  // Check ▸ Point Them…: the references to each figure, table or equation that's gone, pointed at
  // the one chosen. Each starts on the item it stands for now (the number it had), else the next of
  // its kind nothing refers to (lostrefs.js). One change, so one Undo
  async repointReferences() {
    const doc = this.view.state.doc, nums = computeNumbers(doc);
    const groups = repointChoices(doc, nums, lostReferences(doc, nums));
    if (!groups.length) return this.flash("Every cross-reference has something to point to");
    const what = (k) => (k.endsWith("tbl") ? "table" : k.endsWith("eq") ? "equation" : "figure");
    const body = document.createElement("div");
    body.className = "repoint-refs";
    body.innerHTML = "<p class=\"note\">These cross-references point to something that’s no longer in the document. Choose what each group should point to.</p>"
      + groups.map((g, i) => `<label class="field"><span>${g.count} reference${g.count === 1 ? "" : "s"} to a ${what(g.kind)} that’s gone, showing ${esc(g.shows)}`
        + ` <span class="note">“${esc(g.context)}”</span></span><select data-i="${i}">`
        + g.options.map((o) => `<option value="${esc(o.id)}"${o.id === g.pick ? " selected" : ""}>${esc(o.label)}${o.legend ? ` — ${esc(o.legend)}` : ""}</option>`).join("")
        + `<option value=""${g.pick ? "" : " selected"}>Leave them as they are</option></select></label>`).join("");
    const ok = await openDialog({ title: "Point Cross-References", body, width: 640,
      buttons: [{ label: "Cancel", value: false }, { label: "Point Them", value: true, primary: true }] });
    if (!ok) return null;
    const choices = {};
    body.querySelectorAll("select[data-i]").forEach((sel) => { if (sel.value) choices[groups[Number(sel.dataset.i)].target] = sel.value; });
    const tr = repoint(this.view.state, choices);
    if (!tr) return null;
    const n = groups.filter((g) => choices[g.target]).reduce((a, g) => a + g.count, 0);
    this.view.dispatch(tr);
    this.flash(`${n} cross-reference${n === 1 ? "" : "s"} pointed again (⌘Z puts them back)`, 6000);
    return choices;
  }

  // (the change held back, made if the document is still the one it was asked in, comments and all: eq doesn't
  // look at those, threads.js, and a reply that came meanwhile would be gone)
  deleteAsked(tr) {
    const { doc } = this.view.state, same = doc.eq(tr.before) && sameThreads(doc, tr.before);
    if (same) this.view.dispatch(tr.setMeta(guardKey, ALLOW)); else this.flash("The document changed meanwhile, so nothing was deleted");
    return same;
  }

  // Deleting a figure or table the text refers to (lostrefs.js figureGuardPlugin): asked first. Its
  // references would show ?? till one is put in its place; Replace Picture keeps the figure, and them with it
  async confirmItemDelete(tr, gone) {
    if (this.confirmingDelete) return;
    this.confirmingDelete = true;
    try {
      const nums = computeNumbers(tr.before);
      const names = gone.map((g) => xrefLabel(g.id, nums, "label"));
      const count = gone.reduce((a, g) => a + g.count, 0);
      const fig = gone.length === 1 && gone[0].kind.endsWith("fig") && gone[0].pos !== null ? gone[0] : null;
      const one = count === 1;
      const what = gone.every((g) => g.kind.endsWith("tbl")) ? "table" : gone.every((g) => g.kind.endsWith("fig")) ? "figure" : "item";
      const body = document.createElement("div");
      body.innerHTML = `<p>${esc(names.join(", "))} ${gone.length === 1 ? "is" : "are"} cross-referenced ${one ? "once" : `${count} times`} in the text.</p>`
        + `<p>Deleted, ${one ? "that reference shows" : "those references show"} ?? until ${gone.length === 1 ? `a ${what} is` : `${what}s are`} put in ${gone.length === 1 ? "its" : "their"} place: one you insert where ${gone.length === 1 ? "it was" : "they were"} takes ${one ? "it" : "them"}. Check for Submission lists them, to point them elsewhere.</p>`
        + (fig ? "<p>To put another file in its place and keep its references, use Replace Picture.</p>" : "");
      const choice = await openDialog({ title: `Delete ${names.join(", ")}?`, body, width: 520,
        buttons: [{ label: "Cancel", value: null }, ...(fig ? [{ label: "Replace Picture…", value: "replace", primary: true }] : []), { label: "Delete", value: "delete", primary: !fig }] });
      if (choice === "delete") {
        this.deleteAsked(tr);
      } else if (choice === "replace") {
        await this.replaceFigure(fig.pos);
      }
      return choice;
    } finally {
      this.confirmingDelete = false;
    }
  }

  // A figure's crop. "auto": cut the empty space above and below its drawing, again whenever its
  // file changes; "whole": the whole page; "hand": the millimetres given for each edge
  async setCrop(pos, mode, values = null) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || node.type !== N.figure) return;
    const a = node.attrs;
    let crop = { cropTop: 0, cropBottom: 0, cropLeft: 0, cropRight: 0, autocrop: false };
    if (mode === "auto") {
      let m = values;
      if (!m) {
        try {
          const r = await call("figure_crop", this.docId, a.asset, a.page || 1);
          m = { top: r.crop_top, bottom: r.crop_bottom };
        } catch (e) { return message("Couldn't crop the figure", e.message); }
      }
      crop = { ...crop, cropTop: m.top || 0, cropBottom: m.bottom || 0, autocrop: true };
    } else if (mode === "hand" && values) {
      const mm = (v) => Math.max(0, Math.round((Number(v) || 0) * 100) / 100);
      crop = { ...crop, cropTop: mm(values.top), cropBottom: mm(values.bottom), cropLeft: mm(values.left), cropRight: mm(values.right) };
    }
    const now = this.view.state.doc.nodeAt(pos);   // unless it changed while measuring
    if (!now || now.type !== N.figure || now.attrs.asset !== a.asset) return;
    this.rawDispatch(this.view.state.tr.setNodeMarkup(pos, null, { ...now.attrs, ...crop }));
  }

  toggleCrop(pos) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || node.type !== N.figure) return null;
    const a = node.attrs;
    return this.setCrop(pos, a.autocrop || a.cropTop || a.cropBottom || a.cropLeft || a.cropRight ? "whole" : "auto");
  }

  // Picture ▸ Crop and Format ▸ Crop Picture: the selected figure's crop handles, or done with them
  cropPicture() {
    if (cropping.view) return cropping.view.endCrop(true);
    const pos = selectedFigure(this.view.state);
    if (pos == null) return this.flash("Click a figure first, then Crop");
    const dom = this.view.nodeDOM(pos);
    const fv = [...labels.views].find((x) => x.dom === dom && x.startCrop);
    if (fv) fv.startCrop();
    return null;
  }

  // Figures placed from a file follow it: re-export from R or mosaic, and the figure updates
  async checkFigures(force = false) {
    if (!this.docId || (document.hidden && !force)) return;
    // (writing together: the starter's prose looks after what's made from files, for both)
    if (!doesByItself(this)) return;
    this.checkDataFiles();
    this.checkLinkedData();
    this.syncLetterFields();
    this.checkSupplementLink();
    this.takeMessages();
    if (this.settings.role === "response") this.refreshLineNumbers();
    const figs = [];
    this.view.state.doc.descendants((n) => { if (n.type === N.figure && n.attrs.original) figs.push({ id: n.attrs.id, asset: n.attrs.asset, original: n.attrs.original, journalCopy: n.attrs.journalCopy || "", page: n.attrs.page, autocrop: n.attrs.autocrop, pageId: n.attrs.pageId || "", sourceSig: n.attrs.sourceSig || "" }); return true; });
    refreshBeside(this, figs);   // (exported PDFs with their mosaic document beside them: Link to the mosaic document)
    if (!figs.length) return;
    this.fillFigureAlts();
    this.learnFigurePanels();
    let updates = [];
    try { updates = await call("check_figures", this.docId, figs); } catch { return; }
    // (a figure showing a journal's copy whose own file was exported again: the copy made again)
    if (updates.some((u) => u.relabel)) this.relabelFigures({ quiet: true });
    for (const u of updates.filter((x) => x.note)) this.flash(u.note, 12000);
    updates = updates.filter((u) => !u.relabel && !u.note);
    if (!updates.length) return;
    this.labelStates = null;
    // (each updated figure's panels read again once its new picture is in: panels.js)
    const updatedIds = [];
    this.view.state.doc.descendants((n) => { if (n.type === N.figure && updates.some((u) => u.old === n.attrs.asset && (u.page || 1) === (n.attrs.page || 1))) updatedIds.push(n.attrs.id); return n.type !== N.figure; });
    setTimeout(() => updatedIds.forEach((id) => this.figurePanelsChanged(id, false)), 0);
    // Cropped to the drawing, or by hand: cropped to the new drawing. The whole page stays whole.
    const tr = this.view.state.tr;
    let byHand = 0;
    this.view.state.doc.descendants((n, pos) => {
      if (n.type !== N.figure) return true;
      // (each from its own page: figures can be pages of one PDF)
      // (one from a mosaic document by its id: its page may have moved in the document, mosaicfigs.js)
      const u = updates.find((x) => (x.mosaic ? x.id === n.attrs.id : x.old === n.attrs.asset && (x.page || 1) === (n.attrs.page || 1)));
      if (!u) return true;
      const a = n.attrs;
      const hand = !a.autocrop && (a.cropTop || a.cropBottom || a.cropLeft || a.cropRight);
      if (hand) byHand++;
      tr.setNodeMarkup(pos, null, { ...a, asset: u.asset, width: u.width, height: u.height,
        ...(u.mosaic ? { page: u.newPage, pageId: u.pageId || "", sourceSig: u.sourceSig } : {}),
        ...(a.autocrop || hand ? { cropTop: u.crop_top || 0, cropBottom: u.crop_bottom || 0, cropLeft: 0, cropRight: 0, autocrop: true } : {}) });
      return true;
    });
    this.rawDispatch(tr);
    this.flash((updates.every((u) => u.mosaic) ? updatedText(this.view.state.doc, updates) : `Updated ${updates.length} figure${updates.length > 1 ? "s" : ""} from ${updates.length > 1 ? "their files" : "its file"}`)
      + (byHand ? ` (${byHand > 1 ? `${byHand} crops` : "a crop"} by hand went back to cropping to the drawing)` : ""));
  }

  // Alt text from mosaic (figalt.js): each figure from a file asked about once per version of its
  // picture; an empty alt text (or the one taken before) takes its page's description in mosaic
  async fillFigureAlts() {
    this.altAsked = this.altAsked || new Set();
    const asks = altRequests(this.view.state.doc, this.altAsked);
    if (!asks.length || this.altBusy) return;
    this.altBusy = true;
    let found = [];
    try { found = await call("figure_alts", asks.map(({ id, original, page }) => ({ id, original, page }))); } catch { found = []; }
    for (const a of asks) this.altAsked.add(a.key);
    this.altBusy = false;
    const tr = withAlts(this.view.state, found);
    if (tr) this.rawDispatch(tr.setMeta("addToHistory", false));
  }

  // ---------------------------------------------------------------------------------------
  // Panel labels in legends (panels.js): ⌘L outside a legend is Align Left; ⌥⌘L says where it works
  panelKeyHint(state) {
    const at = legendAt(state.doc, state.selection.from);
    this.flash(at ? `Put in a panel label first (${keyLabel("⌘L")}), then ${keyLabel("⌥⌘L")} for its sub-panels`
      : `${keyLabel("⌘L")} and ${keyLabel("⌥⌘L")} put in panel labels in a figure legend`);
    return true;
  }

  // A pasted legend tidied (Preferences: Tidy legends pasted into a legend); null leaves the paste
  // to house style
  tidyPastedLegend(state, from, to) {
    if (this.prefs.tidyLegends === false) return null;
    const at = legendAt(state.doc, from);
    return at ? tidyLegend(state, at.figPos, { from, to }) : null;
  }

  // A document's labels written in the journal's way made live as it opens (nothing looks different;
  // nothing to save)
  livenPanels() {
    const tr = livenLabels(this.view.state, { inStyle: true, spec: this.journal().legends || undefined });
    if (tr) this.rawDispatch(tr.setMeta("addToHistory", false).setMeta("noDirty", true));
  }

  // The figure at pos's file read for its panels, its legend filled if it's still empty: the title's
  // prompt, then each panel's label and prompt (Preferences: Fill a new figure's legend). The figure
  // is already in: nothing waits on this. A picture this computer can't read: asked how many panels
  async legendFromFigure(pos) {
    if (this.prefs.fillLegends === false) return;
    const start = legendAt(this.view.state.doc, pos);
    if (!start) return;
    const a = start.fig.attrs, id = a.id;
    let got = null;
    try { [got] = await call("figure_panels", this.docId, [{ id, original: a.journalCopy || a.original, page: a.page, asset: a.asset }]); } catch { got = null; }
    let keys = got && got.panels ? got.panels.map((p) => `${p.panel}${p.sub || ""}`) : null;
    if (!keys && got && got.ask && this.figurePos(id) !== null) {
      keys = await this.askPanels(id);
      if (!keys) return;   // (closed with Esc: the legend left as it is)
    }
    if (!keys) keys = [];
    const figPos = this.figurePos(id);
    if (figPos === null) return;
    const before = this.view.state.selection;
    const tr = fillLegend(this.view.state, figPos, keys);
    if (!tr) return;
    // (the cursor stays where it is if it has moved out of this legend meanwhile)
    const inside = before.from >= figPos && before.to <= figPos + this.view.state.doc.nodeAt(figPos).nodeSize;
    if (!inside) tr.setSelection(before.map(tr.doc, tr.mapping)).setMeta(panelsKey, {});
    this.view.dispatch(tr);
    if (inside) this.view.focus();
    const n = labelledPanels(keys).length;
    this.flash(n ? `Legend filled from the figure’s ${n} panel label${n === 1 ? "" : "s"}: type over each grey prompt (⌘Z takes it out)`
      : "Legend ready for its title: type over the grey prompt (⌘Z takes it out)", 7000);
  }

  // The panels of figures placed before prose read them (an older document), each file asked about
  // once: kept on the figure so Check can compare its legend; nothing in the legend changes, and
  // nothing to save for it alone
  async learnFigurePanels() {
    this.panelsAsked = this.panelsAsked || new Set();
    const asks = [];
    this.view.state.doc.descendants((n) => {
      if (n.type !== N.figure) return !n.isTextblock;
      const a = n.attrs, key = `${a.journalCopy || a.original}#${a.page}#${a.asset}`;
      // (and those an older prose read as one panel's label, a lone "v": read again, to be forgotten)
      const lone = !!a.panels && !labelledPanels(figurePanels(n)).length;
      if ((!a.panels || lone) && a.original && !this.panelsAsked.has(key)) { asks.push({ id: a.id, original: a.journalCopy || a.original, page: a.page, asset: a.asset }); this.panelsAsked.add(key); }
      return false;
    });
    if (!asks.length) return;
    let got = [];
    try { got = await call("figure_panels", this.docId, asks); } catch { return; }
    const tr = this.view.state.tr;
    this.view.state.doc.descendants((n, pos) => {
      if (n.type !== N.figure) return !n.isTextblock;
      const g = got.find((x) => x.id === n.attrs.id);
      if (!g || !g.panels) return false;
      const now = labelledPanels(g.panels.map((p) => `${String(p.panel).toLowerCase()}${p.sub || ""}`)).join(",");
      const lone = !!n.attrs.panels && !labelledPanels(figurePanels(n)).length;
      if ((now && !n.attrs.panels) || (lone && n.attrs.panels !== now)) tr.setNodeMarkup(pos, null, { ...n.attrs, panels: now });
      return false;
    });
    if (tr.docChanged) this.rawDispatch(tr.setMeta("addToHistory", false).setMeta("noDirty", true));
  }

  figurePos(id) {
    let at = null;
    this.view.state.doc.descendants((n, p) => { if (at === null && n.type === N.figure && n.attrs.id === id) at = p; return at === null; });
    return at;
  }

  // How many panels a picture has, where prose can't read its labels: the panels as keys, or null
  async askPanels(id) {
    const up = ((this.journal().legends || {}).panels || {}).case === "upper";
    const body = document.createElement("div");
    body.innerHTML = `<p class="note">prose can't read this picture's panel labels. How many panels has it? The legend gets a line for each.</p>
      <label class="field">Panels <input class="pn-count" type="number" min="0" max="26" value="2" style="width:5em"></label>
      <label class="field">Sub-panels (if any) <input class="pn-subs" placeholder="${up ? "e.g. B 3, D 2" : "e.g. b 3, d 2"}: three in b, two in d"></label>`;
    const ok = await openDialog({ title: "Panels in This Figure", body, width: 440,
      buttons: [{ label: "No Panels", value: "none" }, { label: "Fill Legend", value: true, primary: true }] });
    if (!ok) return null;
    if (ok === "none") return [];
    const n = Math.max(0, Math.min(26, Number(body.querySelector(".pn-count").value) || 0));
    const subs = new Map();
    for (const m of body.querySelector(".pn-subs").value.matchAll(/([A-Za-z])\s*[:=]?\s*(\d+)/g)) subs.set(m[1].toLowerCase(), Math.min(12, Number(m[2])));
    const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"];
    const keys = [];
    for (let i = 0; i < n; i++) {
      const L = String.fromCharCode(97 + i);
      keys.push(L);
      for (let k = 0; k < (subs.get(L) || 0); k++) keys.push(`${L}(${ROMAN[k]})`);
    }
    return keys;
  }

  // A figure's picture changed (Replace Picture: replaced; its file re-exported): its panels read
  // again; prompts for panels its legend doesn't describe, in their places, and labels for panels
  // it no longer has marked (the text is never taken out). An empty legend is filled instead
  async figurePanelsChanged(id, replaced) {
    const figPos = this.figurePos(id);
    if (figPos === null) return;
    const a = this.view.state.doc.nodeAt(figPos).attrs;
    let got = null;
    try { [got] = await call("figure_panels", this.docId, [{ id, original: a.journalCopy || a.original, page: a.page, asset: a.asset }]); } catch { got = null; }
    if (!got || !got.panels) return;
    const at = this.figurePos(id);
    if (at === null) return;
    const fig = this.view.state.doc.nodeAt(at);
    const keys = labelledPanels(got.panels.map((p) => `${p.panel}${p.sub || ""}`));
    // (a figure whose panels weren't known before, its file just read again: only learnt, nothing added)
    if (!replaced && !figurePanels(fig)) {
      if (keys.length) this.rawDispatch(this.view.state.tr.setNodeMarkup(at, null, { ...fig.attrs, panels: keys.join(",") }).setMeta("addToHistory", false));
      return;
    }
    const tr = addMissingPanels(this.view.state, at, keys);
    if (!tr) return;
    const added = (tr.getMeta(panelsKey) || {}).added || 0;
    this.view.dispatch(tr);
    const now = this.view.state.doc.nodeAt(at);
    const gone = now ? (compareLegend(now) || { extra: [] }).extra.length : 0;
    const said = [added ? `${added} new panel${added === 1 ? " has a prompt" : "s have prompts"} in its legend (⌘Z takes ${added === 1 ? "it" : "them"} out)` : "",
      gone ? `${gone} panel${gone === 1 ? "" : "s"} the legend describes ${gone === 1 ? "isn’t" : "aren’t"} in it any more (underlined in red; the text is kept)` : ""].filter(Boolean);
    if (said.length) this.flash(`The figure’s panels changed: ${said.join("; ")}`, 8000);
  }

  // Supplementary data files whose file R (or anything) wrote again: the document's copy follows
  async checkDataFiles() {
    const files = [];
    this.view.state.doc.descendants((n) => { if (n.type === N.data_file && n.attrs.original) files.push({ id: n.attrs.id, asset: n.attrs.asset, original: n.attrs.original }); return n.type !== N.paragraph; });
    if (!files.length) return;
    let updates = [];
    try { updates = await call("check_data_files", this.docId, files); } catch { return; }
    if (!updates.length) return;
    const tr = this.view.state.tr;
    this.view.state.doc.descendants((n, pos) => {
      if (n.type !== N.data_file) return n.type !== N.paragraph;
      const u = updates.find((x) => x.old === n.attrs.asset);
      if (u) tr.setNodeMarkup(pos, null, { ...n.attrs, asset: u.asset, bytes: u.bytes });
      return false;
    });
    if (tr.docChanged) { this.rawDispatch(tr); this.flash(`Updated ${updates.length} data file${updates.length > 1 ? "s" : ""} from ${updates.length > 1 ? "their files" : "its file"}`); }
  }

  // Tables and numbers linked to the files R writes (datalinks.js; Insert ▸ Table from File, Value
  // from File): each follows its file, and with Track Changes on what changed shows as tracked
  // changes by "R: <file>"
  async insertLinkedTable() {
    let path;
    try { path = await call("choose_linked_file", "table"); } catch (e) { return this.flash(String(e.message || e)); }
    return path ? this.linkTable(path) : null;
  }

  async linkTable(path, sheet = null) {
    let got;
    try { got = await call("read_linked_table", path, sheet, this.path || null); } catch (e) { return message("prose couldn't read that table", String(e.message || e)); }
    if (sheet === null && got.sheets && got.sheets.length > 1) {
      const opts = got.sheets.map((s, i) => `<option value="${i}">${esc(s)}</option>`).join("");
      const pick = await openDialog({ title: `Which sheet of ${got.name}?`, body: `<label class="field">Sheet<select>${opts}</select></label>`,
        buttons: [{ label: "Cancel", value: null }, { label: "Link", primary: true, value: (dlg) => got.sheets[Number(dlg.querySelector("select").value)] }] });
      return pick == null ? null : this.linkTable(path, pick);
    }
    if (!got.rows.length) return this.flash(`${got.name} has no rows to make a table of`);
    const source = { path, rel: got.rel || null, sheet, stamp: got.stamp };
    cmd.insertMadeTable(tableFromRows(got.rows, { header: true, source }))(this.view.state, this.view.dispatch);
    this.view.focus();
    this.flash(`Linked to ${got.name}: when R writes it again, the table follows${isSuggestChangesEnabled(this.view.state) ? `, its changes tracked as “${linkAuthor(path)}”` : ""}. Type its caption`, 7000);
    return true;
  }

  async insertLinkedValue(path = null) {
    path = path || this.settings.valuesFile;
    let got = null;
    if (path) { try { got = await call("read_linked_values", path, this.path || null); } catch { got = null; } }
    if (!got) {
      try { path = await call("choose_linked_file", "values"); } catch (e) { return this.flash(String(e.message || e)); }
      if (!path) return null;
      try { got = await call("read_linked_values", path, this.path || null); } catch (e) { return message("prose couldn't read that values file", String(e.message || e)); }
    }
    const names = Object.keys(got.values);
    const body = document.createElement("div");
    body.className = "values-pick";
    body.innerHTML = `<p class="dialog-note">From <b>${esc(got.name)}</b>. The number goes in the text and follows the file: when R writes it again, the text updates.</p>
      <input type="search" placeholder="Find a name">
      <div class="values-list">${names.map((n) => `<div class="values-row" data-name="${esc(n)}"><span>${esc(n)}</span><span>${esc(got.values[n])}</span></div>`).join("")
        || "<p class='dialog-note'>No names and numbers in it: a values file has one per row, a name and its number.</p>"}</div>
      <details><summary>Writing a values file from R</summary><pre>${esc(VALUES_SNIPPET)}</pre></details>`;
    const choice = await openDialog({ title: "Value from File", body, width: 520,
      buttons: [{ label: "Another File…", value: "other" }, { label: "Cancel", value: null },
        { label: "Insert", primary: true, value: (dlg) => (dlg.querySelector(".values-row.selected") || {}).dataset?.name || null }],
      onOpen: (dlg, finish) => {
        const rows = [...dlg.querySelectorAll(".values-row")];
        const pick = (r) => { rows.forEach((x) => x.classList.toggle("selected", x === r)); };
        rows.forEach((r) => { r.onclick = () => pick(r); r.ondblclick = () => finish(r.dataset.name); });
        const find = dlg.querySelector("input[type=search]");
        find.oninput = () => {
          const q = find.value.trim().toLowerCase();
          rows.forEach((r) => { r.hidden = !!q && !r.dataset.name.toLowerCase().includes(q); });
          const first = rows.find((r) => !r.hidden);
          if (first) pick(first);
        };
        if (rows.length) pick(rows[0]);
        find.focus();
      } });
    if (choice === "other") {
      let other;
      try { other = await call("choose_linked_file", "values"); } catch { other = null; }
      return other ? this.insertLinkedValue(other) : null;
    }
    if (!choice) return null;
    this.settings.valuesFile = path;
    if (got.rel) this.settings.linkedRel = { ...this.settings.linkedRel, [path]: got.rel };
    this.valueStamps[path] = got.stamp;
    cmd.insertInline(N.value.create({ source: path, name: choice, text: got.values[choice] }))(this.view.state, this.view.dispatch);
    this.view.focus();
    return true;
  }

  // The theme (View ▸ Theme, Settings ▸ Theme: the suite's 22, prose/themes.py), or Match the
  // System's day and night themes. Its colours are written into the page by the server as it loads,
  // and asked for again here when the theme (or its day or night theme) changes. prose's own Light
  // and Dark take View ▸ Accent Colour's shades, and Dark makes the page dark too unless kept white;
  // every other theme brings its own accent and keeps the page white paper. The window's own parts
  // follow (macOS)
  themeNow() {
    let systemDark = false;
    try { systemDark = matchMedia("(prefers-color-scheme: dark)").matches; } catch { systemDark = false; }
    const list = this.info?.themes || [], pref = this.prefs?.theme || "system";
    const id = themeInUse(this.prefs, systemDark);
    const fallback = pref === "system" && systemDark ? "dark" : "light";
    return list.find((t) => t.id === id) || list.find((t) => t.id === fallback)
      || { id: fallback, name: fallback === "dark" ? "Dark" : "Light", dark: fallback === "dark", own: true };
  }

  ownTheme() { const t = this.themeNow(); return t.id === "light" || t.id === "dark"; }

  applyTheme() {
    setFitLeast(this.prefs.paneTextLeast);   // (Smallest pane text: the ribbon and the pages' bar at once)
    const pref = this.prefs.theme || "system";
    const t = this.themeNow(), dark = !!t.dark, own = t.id === "light" || t.id === "dark";
    const root = document.documentElement;
    root.dataset.theme = dark ? "dark" : "light";
    root.dataset.uiTheme = t.id;
    root.dataset.page = t.id === "dark" && !this.prefs.pageWhite ? "dark" : "white";
    // (the accent: View ▸ Accent Colour's in prose's own Light and Dark; the theme's own elsewhere)
    const accent = this.prefs.accent || "blue";
    for (const [k, v] of Object.entries(accentVars(accent, dark))) {
      if (own) root.style.setProperty(k, v);
      else root.style.removeProperty(k);
    }
    // (comments' and Find's colours, light, dark and on the white page: markcolours.js)
    if (!this.markStyle) this.markStyle = document.head.appendChild(document.createElement("style"));
    const marks = markCSS(this.prefs.commentColour, this.prefs.findColour);
    if (this.markStyle.textContent !== marks) this.markStyle.textContent = marks;
    this.applyDarkInk();
    // (a white page in prose's Dark: the light accent on it)
    if (this.el.page) for (const [k, v] of Object.entries(accentVars(accent, false))) {
      if (t.id === "dark" && this.prefs.pageWhite) this.el.page.style.setProperty(k, v);
      else this.el.page.style.removeProperty(k);
    }
    // (the theme's colours: as the server wrote them, or asked for now that the theme changed)
    const key = [pref, this.prefs.theme_day || "light", this.prefs.theme_night || "dark"];
    let ready = Promise.resolve();
    if (key.join("|") !== this.themeKey) {
      const first = this.themeKey === undefined, style = document.getElementById("theme-vars");
      this.themeKey = key.join("|");
      if (!first || (style && !style.textContent)) {
        ready = call("theme_css", ...key).then((css) => {
          if (key.join("|") !== this.themeKey) return;
          const el = document.getElementById("theme-vars") || document.head.appendChild(Object.assign(document.createElement("style"), { id: "theme-vars" }));
          el.textContent = css;
        }).catch(() => {});
      }
    }
    this.themeReady = ready;
    // (the Mac's title bar, menus and scroll bars: the system's own when a light day theme and a
    // dark night theme follow it, else the theme's light or dark)
    const byId = Object.fromEntries((this.info?.themes || []).map((x) => [x.id, x]));
    const follows = pref === "system" && byId[key[1]]?.dark === false && byId[key[2]]?.dark !== false;
    const look = follows ? "system" : dark ? "dark" : "light";
    if (this.appearanceSent !== look) { this.appearanceSent = look; call("set_appearance", look).catch(() => {}); }
    // (the window's glass, and the title bar in the theme's colour: glass.js, once the colours are in)
    // Over the glass the panes stand apart (and without it together), so the room in the row changes
    // with no change to the window's size: Pages Beside's pane and the typing column are fitted again
    // once it's painted (beside.js fixedWidth). At the start the glass comes after the first fit, which
    // left the pages 17 px too wide for the text beside them until the window was resized
    this.glassReady = ready.then(() => (this.glass ||= new Glass(this)).apply()).then((st) => { this.beside?.fit(); return st; });
  }

  // The dark page's text colours, each readable on what's behind it (darkink.js); written again when a
  // font colour not seen before is drawn
  applyDarkInk() {
    if (!this.darkInkStyle) {
      this.darkInkStyle = document.head.appendChild(document.createElement("style"));
      let waiting = false;
      watchColours(() => { if (waiting) return; waiting = true; queueMicrotask(() => { waiting = false; this.applyDarkInk(); }); });
    }
    const css = darkInkCSS(this.prefs.commentColour, this.prefs.findColour, coloursSeen());
    if (this.darkInkStyle.textContent !== css) this.darkInkStyle.textContent = css;
  }

  // Settings ▸ Smallest pane text: percent of the usual size, 100 never smaller (labapp's fittext.js)
  async setPaneTextLeast(percent) {
    const paneTextLeast = fitPercent(percent);
    try { this.prefs = await call("prefs_set", { paneTextLeast }); } catch { this.prefs = { ...this.prefs, paneTextLeast }; }
    setFitLeast(paneTextLeast);
  }

  async setTheme(changes) {
    try { this.prefs = await call("prefs_set", changes); } catch { this.prefs = { ...this.prefs, ...changes }; }
    const sent = this.appearanceSent;
    this.applyTheme();
    await this.glassReady;
    // (Match the System after a theme that set the window light or dark: the window's own light or dark
    // comes back a moment later, and the day or night theme is read from it, so it's read again then;
    // until then the theme in use, its menu tick and data-ui-theme were the forced one's)
    if (sent !== this.appearanceSent && (this.prefs.theme || "system") === "system") {
      await new Promise((done) => {
        let mq = null;
        const end = () => { clearTimeout(timer); try { mq?.removeEventListener("change", end); } catch { /* an old web view */ } done(); };
        const timer = setTimeout(end, 600);
        try { mq = matchMedia("(prefers-color-scheme: dark)"); mq.addEventListener("change", end); } catch { end(); }
      });
      this.applyTheme();
      await this.glassReady;
    }
    this.refreshUI();
    this.buildMenus?.();
    if (this.themeGalleryBox?.isConnected) this.themeGalleryBox.refresh();   // (Settings' gallery, open while the menu chose)
  }

  // View ▸ Comment Colour and Search Colour (markcolours.js): said so if both are now the same
  async setMarkColour(which, key) {
    await this.setTheme({ [which === "comment" ? "commentColour" : "findColour"]: key });
    const c = markKey(this.prefs.commentColour, COMMENT_DEFAULT), f = markKey(this.prefs.findColour, FIND_DEFAULT);
    this.flash(c === f ? `Comments and search matches are both ${MARK_COLOURS[c].name.toLowerCase()} now: choose another for one of them (View ▸ Comment Colour, View ▸ Search Colour)`
      : `${which === "comment" ? "Comments" : "Search matches"} highlighted in ${MARK_COLOURS[key].name.toLowerCase()}`, 5000);
  }

  // A General document's theme (Layout ▸ Theme): its fonts, the first of each list this computer has
  setDocTheme(key) {
    const theme = DOC_THEMES[key];
    if (!theme || this.journal().key !== "general") return this.flash("Themes are for the General template: a journal's template has its own look");
    const have = new Set(this.info.fonts || []);
    const pick = (list) => (list || []).find((f) => have.has(f)) || null;
    const styles = {};
    for (const style of ["normal", "title", "h1", "h2", "h3", "quote"]) {
      const list = theme.fonts[style] || (style === "normal" || style === "quote" ? theme.fonts.normal : theme.fonts.heads) || theme.fonts.all;
      const font = pick(list);
      const old = (this.settings.styles || {})[style] || {};
      const { font: _f, ...rest } = old;
      styles[style] = font ? { ...rest, font } : rest;
    }
    // (the styles' fonts, the theme and its look: one step ⌘Z takes back)
    this.dispatchSettings({
      styles: Object.fromEntries(Object.entries(styles).filter(([, v]) => Object.keys(v).length)),
      docTheme: key === "classic" ? null : key,
      look: key === "classic" ? null : { ...theme.look, ...(theme.look["caption-font"] ? { "caption-font": pick([theme.look["caption-font"], "Helvetica", "Arial"]) } : {}) },
    });
    this.flash(`Theme: ${theme.name}`, 3000);
    return true;
  }

  // Some of the document's settings changed as one undoable step (docstyles.js SettingsStep;
  // baseDispatch puts them into the settings)
  dispatchSettings(changes) {
    if (this.offNow("settings")) { this.refreshUI(); return false; }
    const tr = settingsChange(this.view.state, this.settings, changes);
    // (a step of its own, not run together with a change made just before it)
    if (tr) this.rawDispatch(closeHistory(tr).setMeta(suggestChangesKey, { skip: true }));
    else this.refreshUI();
    return !!tr;
  }

  // Species and gene names in italics (italics.js): the built-in species, the ones learned from your
  // italics and your references' titles, and your genes (Format ▸ Species and Genes…)
  italicLists() {
    const learned = this.prefs.italicLearned || [], genes = this.prefs.italicGenes || [];
    const sig = JSON.stringify([learned, genes]);
    if (!this.italicCache || this.italicCache.sig !== sig) this.italicCache = { sig, lists: makeLists({ learned, genes }) };
    return this.italicCache.lists;
  }

  // What you've put in italics yourself (and your references' titles), learned for every document
  async learnItalics(quiet = false) {
    if (!this.view) return [];
    const found = learnFrom(this.view.state.doc, this.italicLists(), this.references || []);
    const known = new Set(this.prefs.italicLearned || []);
    const added = found.filter((x) => !known.has(x));
    if (!added.length) return [];
    try { this.prefs = await call("prefs_set", { italicLearned: [...known, ...added].sort() }); } catch { this.prefs = { ...this.prefs, italicLearned: [...known, ...added].sort() }; }
    if (!quiet) this.flash(`Learned from your italics: ${added.slice(0, 4).join(", ")}${added.length > 4 ? ` and ${added.length - 4} more` : ""} (Format ▸ Species and Genes)`, 6000);
    return added;
  }

  async toggleItalics() {
    const on = this.prefs.italicAuto === false;
    try { this.prefs = await call("prefs_set", { italicAuto: on }); } catch { this.prefs = { ...this.prefs, italicAuto: on }; }
    this.flash(on ? "Species and gene names go into italics as you type" : "Species and gene names stay as you type them", 4000);
    this.refreshUI();
  }

  async speciesGenesDialog() {
    await this.learnItalics(true);
    const learned = [...(this.prefs.italicLearned || [])];
    const body = document.createElement("div");
    body.className = "species-ask";
    const draw = () => `<label class="check"><input type="checkbox" class="sg-auto" ${this.prefs.italicAuto !== false ? "checked" : ""}> Put species and gene names in italics as I type and paste</label>
      <label class="field">Genes to put in italics (yours; one per line, or separated by commas)<textarea class="sg-genes" rows="3" placeholder="BRC1, TB1, MAX2">${esc((this.prefs.italicGenes || []).join("\n"))}</textarea></label>
      <p class="dialog-note">Species learned from your italics and your references' titles (take out any that aren't):</p>
      <div class="sg-learned">${learned.map((x, i) => `<span class="sg-chip"><i>${esc(x)}</i><button type="button" data-i="${i}" title="Take it out">✕</button></span>`).join("") || "<span class='dialog-note'>None yet</span>"}</div>
      <p class="dialog-note">Built in: ${SPECIES.length} species (model organisms, crops and trees, and their pathogens), and their short forms (<i>A. thaliana</i>).</p>`;
    body.innerHTML = draw();
    const wire = () => body.querySelectorAll(".sg-chip button").forEach((b) => { b.onclick = () => { learned.splice(Number(b.dataset.i), 1); const keep = { auto: body.querySelector(".sg-auto").checked, genes: body.querySelector(".sg-genes").value }; body.innerHTML = draw(); body.querySelector(".sg-auto").checked = keep.auto; body.querySelector(".sg-genes").value = keep.genes; wire(); }; });
    wire();
    const ok = await openDialog({ title: "Species and Genes", body, width: 540, buttons: [{ label: "Cancel", value: null }, { label: "Save", primary: true, value: (dlg) => ({
      auto: dlg.querySelector(".sg-auto").checked, genes: dlg.querySelector(".sg-genes").value.split(/[\n,;]+/).map((g) => g.trim()).filter(Boolean) }) }] });
    if (!ok) return null;
    try { this.prefs = await call("prefs_set", { italicAuto: ok.auto, italicGenes: ok.genes, italicLearned: learned }); } catch { this.prefs = { ...this.prefs, italicAuto: ok.auto, italicGenes: ok.genes, italicLearned: learned }; }
    const left = planItalics(this.view.state.doc, this.italicLists()).length;
    if (left) this.flash(`${left} species or gene name${left > 1 ? "s aren't" : " isn't"} in italics yet: Check for Submission puts ${left > 1 ? "them" : "it"} in`, 6000);
    return true;
  }

  // References ▸ Add by DOI: the paper's details from doi.org or PubMed, cited at the cursor, kept in
  // the document's references and (ticked, when Zotero is open) added to Zotero
  async addByDoi() {
    const zot = await call("zotero_open").catch(() => null);
    const body = `<label class="field">A DOI, PMID or PMCID (or its doi.org or PubMed link)<input type="text" class="doi-in" placeholder="10.1093/plcell/koab999, or 34567890"></label>
      <label class="check"><input type="checkbox" class="doi-zotero" ${zot ? "checked" : "disabled"}> Add it to Zotero too${zot ? ` (${esc(zot)})` : " (Zotero isn't open)"}</label>`;
    const got = await openDialog({ title: "Add by DOI or PMID", body, width: 500,
      buttons: [{ label: "Cancel", value: null }, { label: "Cite", primary: true, value: (dlg) => ({ text: dlg.querySelector(".doi-in").value, zotero: dlg.querySelector(".doi-zotero").checked }) }],
      validate: async (v) => {
        if (!v.text.trim()) return "Type or paste a DOI or PMID";
        const item = await call("lookup_reference", v.text, this.references.map((r) => r.id)).catch((e) => ({ error: String(e.message || e) }));
        if (item.error) return item.error;
        v.item = item;
        return null;
      } });
    if (!got || !got.item) return null;
    let item = got.item;
    // (the same paper among the references already: cited by its key)
    // (however either stores its DOI: "https://doi.org/10.…", "doi:10.…")
    // (its ASCII letters in any case only: a lookalike character is another DOI: citesearch sameDoi)
    const same = this.references.find((r) => sameDoi(r.DOI, item.DOI));
    if (same) item = same; else if (this.offNow("references")) return null;
    this.refsAdded = same ? null : this.addReferenceRecords([item]);   // (with the citation: one Undo)
    cmd.insertInline(N.citation.create({ keys: [item.id] }))(this.view.state, (tr) => this.view.dispatch(this.withAddedRefs(tr)));
    this.refsAdded = null;   // (an insert that didn't happen never joins them to a later change)
    this.view.focus();
    this.markDirty();
    this.refreshBibliography(true);
    const who = `${((item.author || [])[0] || {}).family || item.title || item.id}`;
    if (got.zotero && !same) {
      const z = await call("add_references_to_zotero", [item]).catch((e) => ({ error: String(e.message || e) }));
      this.flash(z.error ? `Cited ${who}; Zotero: ${z.error}` : `Cited ${who}, and added to Zotero`, 6000);
    } else this.flash(same ? `Cited ${who} (already among the references)` : `Cited ${who}`, 5000);
    return true;
  }

  // References ▸ Check References (refcheck.py): the papers cited, retracted (the Retraction Watch
  // list) or with an expression of concern, preprints since published, missing DOIs, the same paper
  // twice; each with its fix. Check for Submission shows the last results.
  // References ▸ Export References (File ▸ Export References…): the references this document cites,
  // its own copies of them (references.json: every one, whether or not it's in the reader's Zotero or
  // Paperpile), as a file anyone's reference manager imports: BibTeX, RIS or CSL JSON (refexport.py).
  // Citations the document has no details for are named and left out.
  async exportReferenceFile() {
    // (a found DOI's record as your library keeps it, first: what the check judges and the file carries)
    if (this.archive && this.archive.syncFound) await this.archive.syncFound();
    const doc = this.view.state.doc;
    const { keys } = citedInOrder(doc);
    const refs = keys.map((k) => this.references.find((r) => r.id === k)).filter(Boolean);
    const missing = keys.filter((k) => !this.references.some((r) => r.id === k));
    if (!refs.length) {
      return message("No references to export", missing.length
        ? `None of this document’s citations has its reference’s details (${missing.join(", ")}). Double-click a citation to choose its reference again from your libraries.`
        : "This document doesn’t cite anything yet.");
    }
    // (a cited reference not verified: said first, with Check References and Export Anyway: refaudit.js)
    // (two different records under one of its keys: which to write, asked first (merge check S2))
    const twice = duplicateRecords(this.references.filter((r) => r && keys.includes(r.id)));
    if (twice.length) return this.exportStopped({ dupes: twice, error: dupesText(twice) }, "Couldn't export the references");
    // (exactly the references it writes: this document's own, as exported here)
    if (!(await this.refAudit.gate("the exported reference file", { parts: { main: refs, linked: null, references: refs } }))) return null;
    const n = refs.length, last = REF_FORMATS.some((f) => f.key === this.prefs.refExportFormat) ? this.prefs.refExportFormat : "bib";
    const body = document.createElement("div");
    body.className = "ref-export";
    body.innerHTML = `<p>The ${n === 1 ? "reference" : `${n} references`} this document cites, as a file anyone can import into their own reference manager, whether or not the papers are in their library.</p>
      ${REF_FORMATS.map((f) => `<label class="radio"><input type="radio" name="ref-format" value="${f.key}"${f.key === last ? " checked" : ""}><span><b>${f.label}</b> (.${f.ext})<span class="hint">${f.for}</span></span></label>`).join("")}
      ${missing.length ? `<p class="re-missing">${missing.length === 1 ? "One citation has" : `${missing.length} citations have`} no details in this document and ${missing.length === 1 ? "is" : "are"} left out: ${missing.map(esc).join(", ")}.</p>` : ""}`;
    const fmt = await openDialog({ title: "Export References", body, width: 500,
      buttons: [{ label: "Cancel", value: null }, { label: "Export…", value: (dlg) => dlg.querySelector('input[name="ref-format"]:checked')?.value || "bib", primary: true }] });
    if (!fmt) return null;
    if (fmt !== this.prefs.refExportFormat) {
      try { this.prefs = await call("prefs_set", { refExportFormat: fmt }); } catch { this.prefs = { ...this.prefs, refExportFormat: fmt }; }
    }
    const title = doc.firstChild && doc.firstChild.type === N.title ? doc.firstChild.textContent.trim() : "";
    const stem = (this.path ? this.name : (title || this.name || "Document")).slice(0, 80);
    let res;
    try { res = await call("export_references", refs, fmt, `${stem} references`, this.settings); } catch (e) {
      return message("Couldn't export the references", e.message);
    }
    if (!res) return null;
    const f = REF_FORMATS.find((x) => x.key === fmt);
    const done = await openDialog({ title: "References exported",
      body: `<p>Saved ${res.count === 1 ? "1 reference" : `${res.count} references`} in ${esc(baseName(res.path))}.</p>${this.refAudit?.offLine ? `<p class="warning">${esc(this.refAudit.offLine)}</p>` : ""}<p class="hint">${f.how}</p>`,
      buttons: [{ label: SHOW_IN, value: "show" }, { label: "OK", value: true, primary: true }] });
    if (done === "show") call("reveal", res.path).catch(() => {});
    return res;
  }

  async checkReferences(online = true) {
    if (this.offNow("checking")) return;   // (also from an export's question, the References pane, the checks)
    // (a found DOI's record as your library keeps it, first, as before an export: a preprint whose DOI
    // nobody confirmed is offered no published version (refcheck.py "published-held"; re-check N1))
    if (this.archive && this.archive.syncFound) await this.archive.syncFound();
    const cited = this.citedKeys(this.view.state.doc);
    const items = this.references.filter((r) => cited.has(r.id));
    if (!items.length) return this.flash("Nothing is cited yet");
    await call("check_references_start", items, online !== false);
    const body = document.createElement("div");
    body.className = "refcheck refaudit";
    // (each reference's details against its registry's record: refaudit.js; then retractions,
    // preprints since published, missing DOIs and the same paper twice: refcheck.py)
    body.innerHTML = `<h3 class="ra-h">Details</h3><div class="ra-details"></div><h3 class="ra-h">Retractions, published preprints, DOIs, duplicates</h3><p class="refcheck-progress dialog-note">Checking ${items.length} reference${items.length > 1 ? "s" : ""}…</p><div class="refcheck-list"></div>`;
    let stop = false;
    await openDialog({ title: "Check References", body, width: 780, buttons: [{ label: "Done", value: true, primary: true }],
      onOpen: async (dlg) => {
        this.refAudit.run(body, online !== false);
        let state = null;
        while (!stop && dlg.isConnected) {
          state = await call("check_references_poll").catch(() => ({ done: true, error: "The check stopped" }));
          if (state.done) break;
          body.querySelector(".refcheck-progress").textContent = `${state.progress || "Checking"}…`;
          await new Promise((r) => setTimeout(r, 400));
        }
        if (!dlg.isConnected) return;
        if (state.error || !state.result) { body.querySelector(".refcheck-progress").textContent = `The check didn't finish: ${state.error || "no result"}`; return; }
        this.refHealth = { ...state.result, at: Date.now() };
        this.renderRefHealth(body);
      } });
    stop = true;
    if (this.refAudit.job) call("refaudit_stop", this.refAudit.job).catch(() => {});   // (closed while checking)
    return true;
  }

  renderRefHealth(body) {
    const res = this.refHealth;
    const byKey = (k) => this.references.find((r) => r.id === k);
    const who = (k) => { const r = byKey(k); const a = ((r && r.author) || [])[0] || {}; const y = r && r.issued && r.issued["date-parts"] ? r.issued["date-parts"][0][0] : ""; return `${a.family || a.literal || k} ${y}`.trim(); };
    const title = (k) => { const r = byKey(k); return r && r.title ? `“${String(r.title).replace(/<[^>]+>/g, "")}”` : ""; };
    const rows = [];
    for (const [i, is] of res.issues.entries()) {
      let text = "", buttons = [];
      if (is.kind === "retracted" || is.kind === "concern") {
        text = `<b class="${is.kind === "retracted" ? "bad" : "warn"}">${is.kind === "retracted" ? "Retracted" : "Expression of concern"}${is.date ? ` (${esc(is.date)})` : ""}:</b> ${esc(who(is.key))} ${esc(title(is.key))}`;
        if (is.notice) buttons.push(["Notice", "notice"]);
        buttons.push(["Go To", "goto"]);
      } else if (is.kind === "published") {
        text = `<b>Published:</b> the preprint ${esc(who(is.key))} ${esc(title(is.key))} came out${is.journal ? ` in ${esc(is.journal)}` : ""}${is.date ? ` (${esc(is.date)})` : ""}`;
        buttons.push(["Use the Published Version", "published"], ["Go To", "goto"]);
      } else if (is.kind === "published-held") {
        // (its own DOI found by an app, nobody confirmed: no published version offered, and why: N1)
        text = publishedHeldText(is, who(is.key), title(is.key));
        buttons.push(["Go To", "goto"]);
      } else if (is.kind === "doi") {
        // (the record Crossref has for its title shown beside it, and asked about: refaudit.js doiCandidateText)
        text = doiCandidateText(is, who(is.key), title(is.key));
        buttons.push([DOI_ACCEPT, "doi"]);
      } else if (is.kind === "duplicate") {
        text = `<b>The same paper twice</b> (${esc(is.why)}): ${is.keys.map((k) => esc(`${k} (${who(k)})`)).join(" and ")}`;
        buttons.push([`Merge into ${is.keys[0]}`, "merge"]);
      }
      rows.push(`<div class="refcheck-row" data-i="${i}"><div class="refcheck-text">${text}</div><div class="refcheck-buttons">${buttons.map(([l, a]) => `<button type="button" data-act="${a}">${esc(l)}</button>`).join("")}</div></div>`);
    }
    const old = res.retractions === "unavailable" ? " The Retraction Watch list couldn't be downloaded, so retractions weren't checked." : "";
    body.querySelector(".refcheck-progress").textContent = res.issues.length
      ? `${res.checked} reference${res.checked > 1 ? "s" : ""} checked: ${res.issues.length} to look at.${old}` : `${res.checked} reference${res.checked > 1 ? "s" : ""} checked: all well.${old}`;
    const list = body.querySelector(".refcheck-list");
    // (several preprints since published: all updated in one go; each can be put back)
    const preprints = res.issues.filter(offersPublished).length;
    list.innerHTML = (preprints > 1 ? `<div class="refcheck-row refcheck-all"><div class="refcheck-text">${preprints} cited preprints have since been published.</div><div class="refcheck-buttons"><button type="button" data-all="published">Update All ${preprints}</button></div></div>` : "") + rows.join("");
    // (the published paper's record, or null, said)
    const fetchPublished = async (is, b) => {
      b.disabled = true;
      const item = await call("reference_by_doi", is.doi, is.key).catch((e) => ({ error: String(e.message || e) }));
      if (item.error) { b.disabled = false; this.flash(`Couldn't fetch the published paper: ${item.error}`); return null; }
      const old = this.references.find((r) => r.id === is.key);
      if (!old) { b.disabled = false; this.flash("That reference isn't in this document any more"); return null; }
      return { old, item: { ...item, id: is.key } };
    };
    const usePublished = async (is, b, got = null, committed = false) => {
      got = got || await fetchPublished(is, b);
      if (!got) return false;
      const { old } = got;
      // (a step of the editor's history, as every change to the references: Undo puts the preprint
      // back, and an Undo of an earlier change can't bring it back unsaid: refsstep.js)
      if (!committed) this.refAudit.commit({ [is.key]: got.item }, `${is.key}: now the published paper (Undo puts the preprint back)`);
      const row = b.closest(".refcheck-row"), box = b.closest(".refcheck-buttons");
      row.classList.add("fixed");
      is.fixed = true;   // (Check for Submission no longer lists it)
      box.innerHTML = `Now the published paper <button type="button" data-back="1">Put Back</button>`;
      box.querySelector("button").onclick = () => {   // (the preprint again, as it was cited: one Undo too)
        this.refAudit.commit({ [is.key]: old });
        row.classList.remove("fixed");
        is.fixed = false;
        box.textContent = "The preprint again";
      };
      return true;
    };
    const all = list.querySelector("button[data-all]");
    if (all) {
      all.onclick = async () => {
        all.disabled = true;
        // (every published paper fetched first, then one change of the references: one Undo puts
        // every preprint back; each row's Put Back still puts back its own)
        const got = [];
        for (const b of [...list.querySelectorAll('button[data-act="published"]')]) {
          const is = res.issues[Number(b.closest(".refcheck-row").dataset.i)];
          const one = await fetchPublished(is, b);
          if (one) got.push({ is, b, one });
        }
        if (got.length) this.refAudit.commit(Object.fromEntries(got.map((g) => [g.is.key, g.one.item])),
          `${got.length === 1 ? "1 reference" : `${got.length} references`}: now the published ${got.length === 1 ? "paper" : "papers"} (one Undo puts the preprints back)`);
        for (const g of got) await usePublished(g.is, g.b, g.one, true);
        all.closest(".refcheck-buttons").textContent = `${got.length} updated`;
      };
    }
    list.querySelectorAll("button[data-act]").forEach((b) => {
      b.onclick = async () => {
        const is = res.issues[Number(b.closest(".refcheck-row").dataset.i)];
        const done = (msg) => { b.closest(".refcheck-row").classList.add("fixed"); b.closest(".refcheck-buttons").textContent = msg; };
        if (b.dataset.act === "goto") this.goToCitation(is.key);
        else if (b.dataset.act === "notice") call("open_url", `https://doi.org/${is.notice}`);
        else if (b.dataset.act === "published") await usePublished(is, b);
        else if (b.dataset.act === "doi") {
          // (the person, shown the record Crossref has for this reference's title (title, authors, journal,
          // year) and asked whether it is this paper, said it is: their confirmation for this one
          // reference, so the DOI is theirs and no record of a found DOI goes with it (labapp doifound;
          // cross-app check S5). Nothing adds such a DOI in bulk or by itself.)
          // (one Undo; the style prints a DOI once, as an address where it prints one: refsstep.js)
          const r = this.references.find((x) => x.id === is.key);
          if (r) this.refAudit.commit({ [is.key]: { ...r, DOI: is.doi } });
          done("DOI added");
        } else if (b.dataset.act === "merge") {
          this.mergeDuplicateReferences(is.keys);
          done(`Merged into ${is.keys[0]}`);
        }
      };
    });
  }

  goToCitation(key) {
    let at = null;
    this.view.state.doc.descendants((n, pos) => { if (at === null && n.type === N.citation && n.attrs.keys.includes(key)) at = pos; return at === null; });
    if (at === null) return;
    this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, at)).scrollIntoView());
  }

  // The same paper twice: its citations all by the first key, the others' references gone; one Undo
  // puts both back (the citations' change, tracked when Track Changes is on, and the references' step
  // joined to it in the editor's history: refsstep.js). A hold a check of the PDF or the page found that a
  // dropped copy carries is joined into the one kept (labapp evidencehold: never lost in a merge)
  async mergeDuplicateReferences(keys) {
    const [keep, ...drop] = keys;
    if (this.offNow("references")) return;
    const kept = (this.references || []).find((r) => r.id === keep);
    const others = (this.references || []).filter((r) => drop.includes(r.id) && r._archive_evidence_held).map((r) => ({ ...r, id: keep }));
    let joined = null;
    if (kept && others.length) {
      try { joined = (await call("refs_held_joined", [kept], others))[keep] || null; } catch { joined = null; }
      // (no answer: each dropped copy's hold kept on the one kept as it was written, never lost)
      if (!joined) joined = { ...kept, _archive_evidence_held: others[0]._archive_evidence_held };
    }
    this.rawDispatch(closeHistory(this.view.state.tr));
    const tr = this.view.state.tr;
    this.view.state.doc.descendants((n, pos) => {
      if (n.type === N.citation && n.attrs.keys.some((k) => drop.includes(k))) {
        const next = [...new Set(n.attrs.keys.map((k) => (drop.includes(k) ? keep : k)))];
        tr.setNodeMarkup(pos, null, { ...n.attrs, keys: next, each: eachRenamed(n.attrs.each, (k) => (drop.includes(k) ? keep : k)) });
      }
      return true;
    });
    if (tr.docChanged) this.view.dispatch(tr);
    const gone = refsChange(this.view.state, this.references, { ...Object.fromEntries(drop.map((k) => [k, null])), ...(joined ? { [keep]: joined } : {}) });
    if (gone) {
      if (tr.docChanged) gone.setMeta("appendedTransaction", tr);   // (the same Undo as the citations')
      else closeHistory(gone);
      this.rawDispatch(gone.setMeta(suggestChangesKey, { skip: true }));
    }
  }

  // A dissertation's chapters from papers (chapters.js): Insert ▸ Chapter from Paper makes a chapter
  // of a paper's prose file (.pwf), read-only here, made again whenever the paper is saved
  async insertPaperChapter(path = null, preset = null) {
    if (!path) {
      try { path = await call("choose_paper"); } catch (e) { return this.flash(String(e.message || e)); }
    }
    if (!path) return null;
    if (this.path && path === this.path) return message("That's this document", "Choose the paper's own file to make a chapter of it.");
    const got = await call("read_paper", this.docId, path, this.path || null);
    if (got.error) return message("prose couldn't read that paper", got.error);
    const { doc: paper, meta } = pandocToDoc(got.pandoc);
    const title = paper.firstChild && paper.firstChild.type === N.title ? paper.firstChild.textContent : "";
    const j = this.info.journals[(got.settings || {}).journal];
    const opts = preset || await this.chapterDialog(got.name, { parts: DEFAULT_PARTS, note: defaultNote({ ...meta, title }, j && !j.house && j.key !== "general" ? j.name : "") }, true);
    if (!opts) return null;
    const attrs = { path, rel: got.rel || null, docId: (got.settings || {}).id || null, stamp: got.stamp, key: newId("k").slice(2), parts: opts.parts, note: opts.note };
    const node = chapterNode(got.pandoc, attrs);
    // (after the chapter the cursor is in, before the next Heading 1, chapter or supplement, so no
    // chapter is split; an empty paragraph there goes; after the title and abstract)
    const st = this.view.state, doc = st.doc;
    const here = st.selection.$from.depth ? st.selection.$from.index(0) : 0;
    let first = 0;
    while (first < doc.childCount && (doc.child(first).type === N.title || doc.child(first).type === N.abstract)) first++;
    let i = Math.max(here + 1, first);
    const ends = (n) => (n.type === N.heading && n.attrs.level === 1) || n.type === N.paper_chapter || n.type === N.supplement || n.type === N.supplement_link;
    while (i < doc.childCount && !ends(doc.child(i))) i++;
    let pos = 0;
    for (let k = 0; k < i; k++) pos += doc.child(k).nodeSize;
    const before = i > first ? doc.child(i - 1) : null;
    const replace = !!before && before.type === N.paragraph && !before.content.size;
    const tr = replace ? st.tr.replaceWith(pos - before.nodeSize, pos, node) : st.tr.insert(pos, node);
    this.view.dispatch(tr.scrollIntoView());
    this.mergeReferences(got.references || []);
    this.flash(`${got.name} is a chapter now: it follows the paper whenever you save it${numberingStyle.byChapter ? "" : " (in a dissertation, its figures are numbered by chapter: Layout ▸ UC Davis Dissertation)"}`, 8000);
    return true;
  }

  chapterDialog(name, { parts, note }, isNew) {
    const p = { ...DEFAULT_PARTS, ...(parts || {}) };
    const box = (part, text) => `<label class="check"><input type="checkbox" data-part="${part}" ${p[part] ? "checked" : ""}> ${text}</label>`;
    const body = `<div class="chapter-ask"><p class="dialog-note"><b>${esc(name)}</b> becomes a chapter as it stands: read-only here, and made again whenever the paper is saved. Its title is the chapter's heading, its headings go down a level, its figures and tables are numbered by chapter and its references are listed at the chapter's end. Its tracked changes are taken as accepted and its comments left out.</p>
      ${box("note", "A note on where it was published (rewrite it: the citation, a DOI)")}
      <textarea class="chapter-note-text" rows="3">${esc(note || "")}</textarea>
      ${box("abstract", "Its abstract")}
      ${box("statements", "Its statements (acknowledgements, author contributions, data availability…)")}
      ${box("appendix", "Its supplement, as the chapter's appendix (its figures and tables numbered on from the chapter's)")}</div>`;
    return openDialog({ title: isNew ? "Chapter from Paper" : "Chapter Settings", body, width: 540,
      buttons: [{ label: "Cancel", value: null }, { label: isNew ? "Insert" : "Apply", primary: true,
        value: (dlg) => ({ parts: Object.fromEntries([...dlg.querySelectorAll("[data-part]")].map((c) => [c.dataset.part, c.checked])), note: dlg.querySelector(".chapter-note-text").value }) }] });
  }

  async chapterSettingsAt(pos) {
    const n = this.view.state.doc.nodeAt(pos);
    if (!n || n.type !== N.paper_chapter) return null;
    const opts = await this.chapterDialog(fileName(n.attrs.path), n.attrs, false);
    if (!opts) return null;
    return this.refreshChapters([{ path: n.attrs.path, key: n.attrs.key, settings: opts }], true);
  }

  async openPaperAt(pos) {
    const n = this.view.state.doc.nodeAt(pos);
    if (!n || n.type !== N.paper_chapter) return null;
    const stamp = await call("file_stamp", n.attrs.path).catch(() => null);
    if (stamp == null) return message("The paper isn't there", `prose looked for “${n.attrs.path}”. If it was moved, move it back, or Unlink the chapter to keep it as it is.`);
    return this.openPath(n.attrs.path);
  }

  unlinkChapterAt(pos) {
    const tr = unlinkChapter(this.view.state, pos);
    if (!tr) return;
    this.view.dispatch(tr);
    this.flash("Unlinked: the chapter is yours to edit here, and no longer follows the paper");
  }

  // Papers saved again (or a chapter's settings changed): their chapters made again from them
  async refreshChapters(changes, quietIfSame = false) {
    const said = [];
    for (const ch of changes) {
      const spots = paperChapters(this.view.state.doc).filter(({ node }) => node.attrs.path === (ch.old_path || ch.path) && (!ch.key || node.attrs.key === ch.key));
      if (!spots.length) continue;
      const got = await call("read_paper", this.docId, ch.path, this.path || null);
      if (got.error) { this.flash(got.error, 7000); continue; }
      const tr = this.view.state.tr;
      for (const { pos, node } of paperChapters(this.view.state.doc).filter(({ node: n }) => spots.some((s) => s.node.attrs.key === n.attrs.key)).reverse()) {
        const attrs = { ...node.attrs, path: ch.path, rel: got.rel || node.attrs.rel, stamp: got.stamp, ...(ch.settings || {}) };
        tr.replaceWith(pos, pos + node.nodeSize, chapterNode(got.pandoc, attrs));
      }
      if (!tr.docChanged) continue;
      this.rawDispatch(tr.setMeta("linkedUpdate", true).setMeta("addToHistory", !!ch.settings).setMeta(suggestChangesKey, { skip: true }));
      this.mergeReferences(got.references || []);
      said.push(got.name);
    }
    if (said.length && !quietIfSame) this.flash(`Chapter${said.length > 1 ? "s" : ""} made again from ${said.join(", ")}`, 6000);
    return said.length > 0;
  }

  // A paper's references, for its chapter's citations: the ones this document doesn't have yet
  mergeReferences(refs) {
    let added = 0;
    for (const r of refs) if (r && r.id && !this.references.some((x) => x.id === r.id)) { this.references.push(r); added++; }
    if (added) { this.markDirty(); this.refreshBibliography(true); }
    return added;
  }

  unlinkTableAt(pos) {
    const tr = unlinkTable(this.view.state, pos);
    if (!tr) return;
    this.view.dispatch(tr);
    this.flash("Unlinked: the table is yours to edit, and no longer follows its file");
  }

  unlinkValueAt(pos) {
    const tr = unlinkValue(this.view.state, pos);
    if (tr) this.view.dispatch(tr);
  }

  // A linked file R wrote again: what's in the document follows it (with Track Changes on, as R's
  // tracked changes); a file moved with the project folder is found from the document's folder; a
  // file gone keeps its last values, said once
  async checkLinkedData(now = false) {
    // (asked for while the look prose takes by itself is going: looked again after it, as the file may be newer)
    while (now && this.checkingLinks) await this.checkingLinks;
    if (this.checkingLinks || !this.view) return;
    const rel = this.settings.linkedRel || {};
    const links = linksOf(this.view.state.doc, this.valueStamps).map((l) => ({ ...l, rel: l.rel || rel[l.path] || null }));
    // (a dissertation's chapters from papers: each paper's file)
    for (const { node } of paperChapters(this.view.state.doc)) if (node.attrs.path) links.push({ kind: "paper", path: node.attrs.path, rel: node.attrs.rel, stamp: node.attrs.stamp });
    if (!links.length) { if (now) this.flash("Nothing in this document is linked to a file"); return; }
    let got = [], looked;
    this.checkingLinks = new Promise((done) => { looked = done; });
    try { got = await call("check_linked_data", links, this.path || null); } catch { got = []; } finally { this.checkingLinks = null; looked(); }
    for (const u of got.filter((x) => x.missing || x.error)) {
      const key = `${u.path}|${u.error || ""}`;
      if (!this.missingLinks.has(key) || now) this.flash(u.error ? `${fileName(u.path)}: ${u.error}` : `${fileName(u.path)} wasn't found: what came from it keeps its last values`, 7000);
      this.missingLinks.add(key);
    }
    const papers = got.filter((x) => x.kind === "paper" && !x.missing && !x.error);
    if (papers.length) await this.refreshChapters(papers);
    const ups = got.filter((x) => !x.missing && !x.error && x.kind !== "paper");
    if (!ups.length) { if (now && !got.length) this.flash("The linked tables and numbers are up to date"); return; }
    const track = isSuggestChangesEnabled(this.view.state);
    const date = new Date().toISOString();
    const linked = (tr) => tr.setMeta("linkedUpdate", true).setMeta("addToHistory", false).setMeta(suggestChangesKey, { skip: true });
    const said = [];
    // 1. Tables (the last first, so the positions before stay put)
    {
      const state = this.view.state;
      let id = newChangeId();
      const spots = [];
      state.doc.descendants((n, pos) => {
        if (n.type !== N.table_figure) return true;
        const s = n.attrs.source;
        const u = s && ups.find((x) => x.kind === "table" && (x.old_path || x.path) === s.path && (x.sheet ?? null) === (s.sheet ?? null));
        if (u) spots.push({ n, pos, u });
        return false;
      });
      const tr = state.tr;
      for (const { n, pos, u } of spots.reverse()) {
        const source = { ...n.attrs.source, path: u.path, stamp: u.stamp };
        const res = updatedTable(n, u.rows, { track, author: linkAuthor(u.path), date, firstId: id, source });
        if (res) {
          id = res.next;
          tr.replaceWith(pos, pos + n.nodeSize, res.node);
          said.push(res.reshaped ? `${u.name}: its table took a new shape (rows or columns changed)${track ? ", not shown as tracked changes" : ""}`
            : `${u.name}: ${res.changed} cell${res.changed > 1 ? "s" : ""} of its table changed${track ? ` (tracked as “${linkAuthor(u.path)}”)` : ""}`);
        } else tr.setNodeMarkup(pos, null, { ...n.attrs, source });
      }
      if (tr.docChanged) this.rawDispatch(linked(tr));
    }
    // 2. Numbers (a values file moved: its numbers' file pointed at the new place first)
    const values = ups.filter((x) => x.kind === "values");
    if (values.length) {
      const moved = values.filter((u) => u.moved);
      if (moved.length) {
        const tr = this.view.state.tr;
        this.view.state.doc.descendants((n, pos) => {
          const u = n.type === N.value && moved.find((x) => x.old_path === n.attrs.source);
          if (u) tr.setNodeMarkup(pos, null, { ...n.attrs, source: u.path }, n.marks);
          return true;
        });
        if (tr.docChanged) this.rawDispatch(linked(tr));
      }
      const byPath = Object.fromEntries(values.map((u) => [u.path, u]));
      for (const u of values) this.valueStamps[u.path] = u.stamp;
      const res = updateValues(this.view.state, byPath, { track, date, firstId: newChangeId() });
      if (res) {
        this.rawDispatch(linked(res.tr));
        said.push(`${res.changed} number${res.changed > 1 ? "s" : ""} from ${values.map((u) => u.name).join(", ")} changed${track ? " (tracked)" : ""}`);
      }
    }
    if (said.length) this.flash(`Updated from R: ${said.join("; ")}`, 8000);
    else if (now) this.flash("The linked tables and numbers are up to date");
  }

  // Figures from mosaic in the journal's look (journalfigs.py): the journal's copy of each figure's
  // mosaic document, its panel labels as the journal draws them, saved beside it (main_figures_v1_
  // cell.pdf); the author's own files never written over. On a switch (a ticked item), from Check for
  // Submission's Fix, Format ▸ Relabel Figures from mosaic, and when the author exports a figure again
  figuresWithFiles() {
    const figs = [];
    this.view.state.doc.descendants((n) => {
      if (n.type === N.figure && n.attrs.original) figs.push({ id: n.attrs.id, asset: n.attrs.asset, original: n.attrs.original, page: n.attrs.page, journalCopy: n.attrs.journalCopy || "" });
      return true;
    });
    return figs;
  }

  async mosaicFigures() {
    const figs = this.figuresWithFiles();
    if (!figs.length) return [];
    let sources = [];
    try { sources = await call("figure_sources", figs.map((f) => f.original)); } catch { return []; }
    return figs.map((f, i) => ({ ...f, source: sources[i] })).filter((f) => f.source);
  }

  async relabelFigures({ quiet = false } = {}) {
    const j = this.journal();
    const figs = this.figuresWithFiles().filter((f) => j.mosaic_name || f.journalCopy);
    if (!figs.length) { if (!quiet) this.flash("No figures placed from mosaic exports (a .pdf beside its mosaic document)", 6000); return null; }
    if (this.relabelling) return null;
    this.relabelling = true;
    let job;
    try { job = await call("relabel_figures_start", this.docId, figs, j.key); } catch (e) { this.relabelling = false; await message("Couldn't relabel the figures", e.message); return { error: e.message }; }
    // (settles when the figures have their new labels, with how it went: the Submission Package waits for it)
    return new Promise((resolve) => {
      const tick = async () => {
        let st;
        try { st = await call("export_status", job.job); } catch (e) { st = { done: true, error: e.message }; }
        if (!st.done) {
          this.setStatus("flash", `Panel labels in ${j.name}’s style: ${st.step || "starting"}… ${Math.round((st.fraction || 0) * 100)}%`);
          setTimeout(tick, 250);
          return;
        }
        this.relabelling = false;
        if (st.error) this.flash(`Couldn't relabel the figures: ${st.error}`, 10000);
        else if (!st.cancelled) this.applyRelabel(st.result || {}, j, quiet);
        resolve(st);
      };
      setTimeout(tick, 80);
    });
  }

  applyRelabel(res, j, quiet) {
    const ups = new Map((res.updates || []).map((u) => [u.id, u]));
    const tr = this.view.state.tr;
    this.view.state.doc.descendants((n, pos) => {
      if (n.type !== N.figure) return true;
      const u = ups.get(n.attrs.id);
      if (!u) return true;
      const a = n.attrs;
      // (a crop to the drawing follows the new labels; a crop by hand stays: the drawing is the same)
      tr.setNodeMarkup(pos, null, { ...a, asset: u.asset, width: u.width, height: u.height, journalCopy: u.journalCopy || "",
        ...(u.sourceSig ? { page: u.page || a.page, pageId: u.pageId || a.pageId, sourceSig: u.sourceSig } : {}),   // (a mosaic document's copy: mosaicfigs.js)
        ...(a.autocrop ? { cropTop: u.crop_top || 0, cropBottom: u.crop_bottom || 0 } : {}) });
      return true;
    });
    if (ups.size) this.rawDispatch(tr);
    this.labelStates = null;
    if (this.checkPane.visible) this.checkPane.soon();
    const n = ups.size, made = res.made || [], notes = res.notes || [];
    const style = j.mosaic_name ? `panel labels in ${j.name}’s style` : "their own files again";
    const text = n ? `${n} figure${n === 1 ? "" : "s"} with ${style}${made.length ? ` (${made.join(", ")}, made beside your own files)` : ""}. ⌘Z puts them back.`
      : notes.length ? "" : quiet ? "" : `The figures from mosaic already have ${j.name}’s panel labels.`;
    if (!n && notes.length && !quiet) message("Panel labels", notes.join("\n\n"));
    else if (text) this.flash(notes.length ? `${text} ${notes[0]}` : text, 12000);
  }

  // For Check for Submission: whether each figure from mosaic shows the journal's labels (asked of
  // mosaic in the background; the pane is drawn again when the answer comes)
  async refreshLabelStates() {
    const j = this.journal();
    const figs = this.figuresWithFiles();
    if (this.labelStatesBusy) return;
    if (!j.mosaic_name) {   // (a journal mosaic doesn't know: a figure showing another's copy should show its own file)
      this.labelStates = { key: j.key, mosaic: true, figures: figs.filter((f) => f.journalCopy).map((f) => ({ id: f.id, needs: false, copy: "", state: "" })) };
      return;
    }
    if (!figs.length) { this.labelStates = { key: j.key, mosaic: true, figures: [] }; return; }
    this.labelStatesBusy = true;
    try { this.labelStates = { key: j.key, ...(await call("journal_label_states", figs, j.key)) }; } catch { this.labelStates = { key: j.key, mosaic: true, figures: [], failed: true }; }
    this.labelStatesBusy = false;
    if (this.checkPane.visible) this.checkPane.refresh();
  }

  // The first `code` or $x^2$ made as you type (mdtyping.js), each once a session: how to undo it
  mdTypingTold(kind) {
    this.mdTypingNoted ||= new Set();
    if (this.mdTypingNoted.has(kind)) return;
    this.mdTypingNoted.add(kind);
    setTimeout(() => this.flash(kind === "code" ? "Inline code, from the text in backticks (Backspace straight after puts the backticks back; Settings turns Markdown-style typing off)"
      : "An inline equation, from the text between the $ signs (Backspace straight after puts the text back; Settings turns Markdown-style typing off)", 7000), 0);
  }

  async editMath(pos, add = null) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || (node.type !== N.math_inline && node.type !== N.math_display)) return;
    // (mathdialog.js: the gallery of symbols, Text, the on-screen keyboard; standard LaTeX back)
    const tex = await equationDialog({ title: node.type === N.math_display ? "Equation" : "Inline Equation", tex: node.attrs.tex, add });
    if (tex == null) return;
    const now = this.view.state.doc.nodeAt(pos);
    if (now && now.type === node.type) {
      const tr = this.view.state.tr.setNodeMarkup(pos, null, { ...now.attrs, tex });
      this.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));   // (still selected: its tab stays)
    }
    this.view.focus();
  }

  // The document's references that match a search, the best first (citesearch.js: as the libraries are searched)
  localReferences(q) {
    return searchEntries(q, this.references, (q || "").trim() ? 50 : 30).map((r) => this.summary(r, "This document"));
  }

  summary(r, source) {
    const { named, cut } = namedPeople(r.author);
    const authors = named.map((a) => a.family || a.literal || "");
    const who = authors.length > 2 || (cut && authors.length) ? `${authors[0]} et al.` : authors.join(" & ");
    const year = r.issued && r.issued["date-parts"] && r.issued["date-parts"][0] ? String(r.issued["date-parts"][0][0]) : "";
    return { key: r.id, title: r.title || "", authors: who, year, journal: r["container-title"] || "", source, csl: r };
  }

  referenceTitle(key) {
    const r = this.references.find((x) => x.id === key);
    if (!r) return `${key} (not in this document's references)`;
    const s = this.summary(r, "");
    return `${s.authors} ${s.year}. ${s.title}`;
  }

  // Entries chosen in the picker join the document's references; returns their keys. The new records
  // are one step of the editor's history (refsstep.js); the change that cites them joins it
  // (withAddedRefs), so one Undo takes both back
  addReferences(items) {
    const keys = [], fresh = [];
    const taken = new Set(this.references.map((r) => r.id));
    for (const it of items) {
      const csl = { ...it.csl };
      // (the same title with two different DOIs is a preprint and its published paper: two papers)
      const same = [...this.references, ...fresh].find((r) => sameArchive(r, csl) || sameDoi(r.DOI, csl.DOI)
        || (r.title && csl.title && r.title.toLowerCase() === csl.title.toLowerCase() && !(csl.DOI && r.DOI)));
      if (same) {
        keys.push(same.id);
        // (cited again from a library whose details now differ: offered, never reused unsaid: refaudit.js)
        if (!fresh.includes(same) && it.csl && (it.csl.title || it.csl.DOI)) this.refAudit?.offerNewer(same.id, { ...csl, id: same.id }, csl._archive ? "your archive library" : "the library you cited it from");
        continue;
      }
      let key = it.key || csl.id || "ref", n = 0;
      const base = key;
      if (csl._archive) {   // (an archive key already citing another paper here: key-2, and said: archivelink.js)
        key = freeKey(base, [...taken]);
        if (key !== base) this.flash(`“${base}” already cites another paper in this document: this one is cited as “${key}”`, 8000);
      } else while (taken.has(key)) key = `${base}${String.fromCharCode(97 + n++)}`;
      csl.id = key;
      taken.add(key);
      keys.push(key);
      fresh.push(csl);
    }
    if (fresh.length && this.offNow("references")) { this.refsAdded = null; return []; }
    this.refsAdded = this.addReferenceRecords(fresh);
    if (fresh.length) this.archive?.afterCite(fresh);   // (a document tied to an archive folder: put there)
    return keys;
  }

  // New records for the document's references as one step of the editor's history (a group of its
  // own, or joined to the change just made: join); the transaction, or null when none was new
  addReferenceRecords(records, join = false) {
    const fresh = (records || []).filter((r, i, all) => r && r.id && !this.references.some((x) => x.id === r.id) && all.findIndex((x) => x && x.id === r.id) === i);
    const tr = fresh.length ? refsChange(this.view.state, this.references, Object.fromEntries(fresh.map((r) => [r.id, r]))) : null;
    if (!tr) return null;
    // (join: the same Undo as the change just made; an empty stand-in, so the history joins it to that)
    this.rawDispatch((join ? tr.setMeta("appendedTransaction", this.view.state.tr) : closeHistory(tr)).setMeta(suggestChangesKey, { skip: true }));
    return tr;
  }

  // The change that cites references just added (addReferences): joined to their step, one Undo; close:
  // a group of its own otherwise
  withAddedRefs(tr, close = false) {
    const refs = this.refsAdded;
    this.refsAdded = null;
    return refs ? tr.setMeta("appendedTransaction", refs) : (close ? closeHistory(tr) : tr);
  }

  // archive's Cite in prose (api_archive.py): its references cited at the cursor (replaces: the keys of
  // the citation archive sent just before that this one stands in for: archivelink.js)
  archiveCite(items, replaces = null) {
    return this.archive.cite(items, replaces);
  }

  async insertCitation() {
    const picked = await citationPicker(this);
    if (!picked || !picked.length) return this.view.focus();
    // (a preprint whose published paper is known: the paper, with a notice and Cite the Preprint Instead)
    const { items, swaps } = await this.archive.citeRule(picked);
    const keys = this.addReferences(items);
    if (!keys.length) return this.view.focus();
    const at = this.view.state.selection.from;
    // (right next to another citation: joined into it, one citation of all their papers: citejoin.js)
    cmd.insertInline(N.citation.create({ keys }))(this.view.state, (tr) => { this.joinCitationsAround(tr, tr.mapping.map(at, -1)); this.view.dispatch(this.withAddedRefs(tr)); });
    this.archive.saidSwapped(swaps, keys, at);
    this.view.focus();
  }

  // Citations side by side joined into one (citejoin.js), unless this document's switch is off
  // (settings.joinCitations false: the citation's right-click menu, or the notice's Keep Separate).
  // In tr, around pos (a position in tr's document); the count joined
  joinCitationsAround(tr, pos) {
    if (this.settings.joinCitations === false) return 0;
    return joinAround(tr, pos);
  }

  // On opening (and the switch turned on): the document's citations already side by side joined, as
  // an edit of its own (⌘Z takes it back), with a notice: Keep Separate takes it back and turns the
  // switch off for this document
  joinNeighbourCitations(why = "open") {
    if (this.settings.joinCitations === false) return 0;
    const tr = closeHistory(this.view.state.tr);
    const n = joinNeighbours(tr);
    if (!n) return 0;
    this.view.dispatch(tr.setMeta("onlyIfThere", true));
    const after = this.view.state.doc;
    this.markDirty?.();
    const text = joinNotice(n, why);
    this.archive.notice(text,[{ label: "Keep Separate", run: () => this.keepCitationsSeparate(after) }], 20000);
    return n;
  }

  // Keep Separate: the join taken back (while it's still the last change) and the switch turned off
  keepCitationsSeparate(after = null) {
    if (after && this.view.state.doc === after) undo(this.view.state, this.view.dispatch);
    this.setJoinCitations(false);
  }

  // Journals' names in the reference list (Layout's style): the document's choice, else the style's own
  // way, full for prose's own styles (house, thesis, letter, General) and abbreviated for a journal's
  // (refprep.py journal_names). One Undo.
  journalNames() {
    if (this.settings.journalNames === "full" || this.settings.journalNames === "abbreviated") return this.settings.journalNames;
    const j = this.journal();
    return j.house || j.thesis || j.letter || this.settings.journal === "general" ? "full" : "abbreviated";
  }

  setJournalNames(v) {
    if (v !== "full" && v !== "abbreviated") return false;
    const changed = this.dispatchSettings({ journalNames: v });
    if (changed) this.flash(`Journal names ${v === "full" ? "in full" : "abbreviated"} in this document's reference list`, 4000);
    return changed;
  }

  setJoinCitations(on) {
    if (this.offNow("settings")) return;
    const was = this.settings.joinCitations !== false;
    this.settings.joinCitations = on ? undefined : false;
    if (was !== on) this.markDirty?.();
    if (on && !was) this.joinNeighbourCitations("switch");
    else if (!on) this.flash("Citations side by side stay separate in this document (the citation's right-click menu turns joining back on)", 6000);
  }

  // (opts.focus "prefix": straight to its text before: the right-click's Text Before and After…)
  async editCitation(pos, opts = {}) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node || node.type !== N.citation) return;
    const pre = node.attrs.keys.map((k) => this.references.find((r) => r.id === k)).filter(Boolean).map((r) => this.summary(r, "This document"));
    // (with how it reads, and its text before and after: citeforms.js)
    const picked = await citationPicker(this, pre, { form: citeFormOf(node.attrs), ctx: citeContext(this, labels.nums, pos), focus: opts.focus || null });
    if (!picked) return this.view.focus();
    // (only the references added to it now go by the citing rule: those it cited already stay)
    const had = new Set(pre.map((p) => p.key));
    const fresh = picked.map((it, i) => [it, i]).filter(([it]) => !had.has(it.key));
    const ruled = await this.archive.citeRule(fresh.map(([it]) => it));
    const items = picked.slice();
    fresh.forEach(([, i], j) => { items[i] = ruled.items[j]; });
    const swaps = ruled.swaps.map((s) => ({ ...s, index: fresh[s.index][1] }));
    const keys = this.addReferences(items);
    if (items.length && !keys.length) return this.view.focus();
    this.archive.saidSwapped(swaps, keys, pos);
    const tr = ownStep(this.view.state.tr);
    if (keys.length) tr.setNodeMarkup(pos, null, { ...node.attrs, ...(picked.form || {}), keys });
    else tr.delete(pos, pos + node.nodeSize);
    this.view.dispatch(this.withAddedRefs(tr));
    this.view.focus();
  }

  // What a cross-reference can point to, grouped: the main text's figures, tables and numbered
  // equations; the Supplementary Information's items (its own file's too); headings and notes (an id
  // is given to one when it's first referred to: {pos} until then)
  targets() {
    const doc = this.view.state.doc;
    const nums = computeNumbers(doc);
    const out = [];
    const s = supplementOf(doc);
    // (one numbered as supplementary or Extended Data, under such a heading or set so, with those)
    const title = labelStyle.supp.title;
    const groupOf = (id, main) => ({ efig: "Extended Data", etbl: "Extended Data", sfig: title, stbl: title }[nums.kindOf.get(id)] || main);
    doc.descendants((n, pos) => {
      if (s && !s.linked && pos > s.pos) return false;
      if (n.type === N.figure && n.attrs.id) out.push({ group: groupOf(n.attrs.id, "Figures"), id: n.attrs.id, label: xrefLabel(n.attrs.id, nums), text: n.textContent });
      if (n.type === N.table_figure && n.attrs.id) out.push({ group: groupOf(n.attrs.id, "Tables"), id: n.attrs.id, label: xrefLabel(n.attrs.id, nums), text: n.firstChild.textContent });
      if (n.type === N.math_display && n.attrs.id) out.push({ group: "Equations", id: n.attrs.id, label: xrefLabel(n.attrs.id, nums), text: n.attrs.tex });
      return true;
    });
    for (const it of supplementItems(doc, nums)) {
      if (it.kind === "snote") continue;
      out.push({ group: title, id: it.id, label: xrefLabel(it.id, nums), text: it.title });
    }
    // (headings: the main text's, then the supplement's notes)
    doc.descendants((n, pos) => {
      if (n.type !== N.heading) return n.type === N.supplement || n.type === N.landscape || n.type === N.blockquote;
      const inSupp = s && !s.linked && pos > s.pos;
      const text = n.textContent.trim();
      if (!text) return false;
      const label = n.attrs.id ? xrefLabel(n.attrs.id, nums) : text;
      out.push({ group: inSupp ? `${title}: headings` : "Headings", id: n.attrs.id || null, pos, heading: true, label, text: label === text ? "" : text, level: n.attrs.level });
      return false;
    });
    return out;
  }

  // (only: just the document's figures, tables, equations, data files or headings, "figure"…: right-click
  // ▸ Change Figure…, Change Table…: refwords.js)
  async pickTarget(current, currentForm = "label", currentPanels = null, { only = null } = {}) {
    const targets = this.targets().filter((t) => !only || (t.heading ? "heading" : refGroup(t.id)) === only);
    if (!targets.length) {
      await message("Nothing to refer to yet", "Insert a figure, table, numbered equation or heading first; cross-references to it then renumber themselves.");
      return null;
    }
    const body = document.createElement("div");
    body.className = "xref-picker";
    let group = null, html = "";
    targets.forEach((t, i) => {
      if (t.group !== group) { group = t.group; html += `<div class="xref-group">${esc(group)}</div>`; }
      const value = t.id || `pos:${t.pos}`;
      html += `<label class="xref-row${t.heading ? ` xref-h${Math.min(3, t.level || 1)}` : ""}"><input type="radio" name="xref" value="${esc(value)}" data-i="${i}" ${t.id && t.id === current ? "checked" : ""}> <b>${esc(t.label)}</b> ${esc((t.text || "").slice(0, 90))}</label>`;
    });
    body.innerHTML = `<div class="xref-list">${html}</div>
      <label class="xref-form" hidden>Insert as <select class="xref-as"><option value="label">its number (Section 2.3, Chapter 3), else its text</option>
        <option value="text">the heading's text</option><option value="number">the number alone</option><option value="page">its page number</option></select></label>
      <label class="xref-form xref-panels-row" hidden>Panels <input class="xref-panels" placeholder="e.g. b, or b,c, or b–d" style="width:12em"> <span class="note">part of the reference: “Fig. 2b”</span></label>`;
    const formRow = body.querySelector(".xref-form"), as = body.querySelector(".xref-as");
    // (a figure's panel letters: part of the reference, panelrefs.js)
    const panelsRow = body.querySelector(".xref-panels-row"), panelsBox = body.querySelector(".xref-panels");
    panelsBox.value = currentPanels || "";
    as.value = ["label", "text", "number", "page"].includes(currentForm) ? currentForm : "label";
    const sync = () => {
      const checked = body.querySelector("input:checked");
      const t = checked ? targets[Number(checked.dataset.i)] : null;
      formRow.hidden = !(t && t.heading);
      panelsRow.hidden = !(t && /^(?:fig|sfig|efig)-/.test(t.id || ""));
    };
    body.addEventListener("change", sync);
    sync();
    const picked = await openDialog({
      title: only ? `Change ${REF_TITLE[only]}` : "Insert Cross-reference", body, width: 600,
      buttons: [{ label: "Cancel", value: null }, { label: only ? "Change" : "Insert", value: (dlg) => {
        const c = dlg.querySelector("input:checked");
        return c ? { t: targets[Number(c.dataset.i)], form: as.value, panels: panelsBox.value.trim() } : null;
      }, primary: true }],
    });
    if (!picked) return null;
    const { t, form } = picked;
    if (!t.heading) return { id: t.id, form: "label", ...(/^(?:fig|sfig|efig)-/.test(t.id || "") ? { panels: picked.panels } : {}) };
    // (a heading referred to for the first time gets its id: sec-, or snote- in the supplement)
    let id = t.id;
    if (!id) {
      const node = this.view.state.doc.nodeAt(t.pos);
      if (!node || node.type !== N.heading) return null;
      id = newId(inSupplement(this.view.state.doc, t.pos) ? "snote" : "sec");
      this.view.dispatch(this.view.state.tr.setNodeMarkup(t.pos, null, { ...node.attrs, id }, node.marks).setMeta("addToHistory", false));
    }
    return { id, form };
  }

  async insertXref() {
    const p = await this.pickTarget(null);
    if (p) {
      const at = this.view.state.selection.from;
      cmd.insertInline(N.xref.create({ target: p.id, form: p.form || "label" }))(this.view.state, this.view.dispatch);
      // (with panel letters: part of it, in the journal's way)
      const node = this.view.state.doc.nodeAt(at);
      if (p.panels && node && node.type === N.xref) {
        const tr = setPanels(this.view.state, at, p.panels, contextFor(this.view.state.doc, this.journal()));
        if (tr) this.view.dispatch(tr);
      }
    }
    this.view.focus();
  }

  async editXref(pos, opts = {}) {
    const node = this.view.state.doc.nodeAt(pos);
    if (!node) return;
    const p = await this.pickTarget(node.attrs.target, node.attrs.form, panelsText(node, ""), opts);
    const now = this.view.state.doc.nodeAt(pos);
    if (p && now) {
      const figure = /^(?:fig|sfig|efig)-/.test(p.id);
      this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, null, { ...now.attrs, target: p.id,
        form: idKind(p.id) === "sec" || idKind(p.id) === "snote" ? p.form : (now.attrs.form === "text" || now.attrs.form === "page" ? "label" : now.attrs.form),
        ...(figure ? {} : { panels: "", panelBold: false }) }));
      // (a figure's panel letters changed: written in the journal's way, part of the reference: panelrefs.js)
      if (figure && p.panels !== undefined && p.panels !== panelsText(now, "")) {
        const tr = setPanels(this.view.state, pos, p.panels, contextFor(this.view.state.doc, this.journal()));
        if (tr) this.view.dispatch(tr);
        else this.flash(`“${p.panels}” isn’t panel letters (type them as b, b,c or b–d)`, 6000);
      }
    }
    this.view.focus();
  }

  // A click on a cross-reference (a plain one from pressOnXref; ⌘-click from ProseMirror's handleClickOn:
  // a click, not a drag). 17 Nov 2026: a plain click follows it, as a link does.
  // - A plain click: the reference selected at once, then followed once a double-click can no longer
  //   come (the system's double-click time): a double-click still opens the cross-reference dialog
  //   (nodeviews.js RefView), and any other click or key in that moment means it isn't followed.
  // - ⌘-click (Ctrl-click off the Mac): followed at once, as before.
  // - Anything else (⌥-click): selected, ProseMirror's own way. (Shift-click and drags: pressOnXref.)
  // The cursor goes beside a reference by clicking just outside it, or with the arrow keys.
  clickXref(pos, event) {
    this.cancelXrefFollow();
    const mod = this.chord.commandClick(event);
    if (mod && !event.shiftKey && !event.altKey) return this.followXref(pos, event);
    const v = this.view, node = v.state.doc.nodeAt(pos);
    // (⌘ still down from ⌘C: a plain click)
    const held = (event.metaKey || event.ctrlKey) && !this.chord.staleCommand(event);
    if (!node || node.type !== N.xref || event.shiftKey || event.altKey || held) return false;
    // (a double-click's second click: its dblclick opens the dialog)
    if (event.detail > 1) return true;
    v.dispatch(v.state.tr.setSelection(NodeSelection.create(v.state.doc, pos)));
    const wait = Math.round(Math.min(Math.max(Number(this.info?.doubleClick) || 0.5, 0.2), 1) * 1000);
    const target = node.attrs.target;
    this.xrefPending = setTimeout(() => {
      this.xrefPending = null;
      // (still the reference clicked, wherever the text around it has moved meanwhile)
      const sel = this.view.state.selection;
      if (sel instanceof NodeSelection && sel.node.type === N.xref && sel.node.attrs.target === target) this.goToXref(sel.from);
    }, wait);
    return true;
  }

  // A press on a cross-reference, before ProseMirror's own handling:
  // - a plain press: a click follows it (clickXref); a drag from it selects from the reference to where
  //   the mouse goes, the reference included, as a drag through text selects. (WebKit's own drag
  //   would start inside the reference's label, which can't be edited, and stay there: nothing
  //   selected in the text.)
  // - Shift: the selection stretched to it, the reference included (WebKit's own stops at its near
  //   side), and on to where the mouse goes if it's dragged.
  // - A double-click's second press is left to its dblclick (nodeviews.js RefView: the dialog).
  // ⌘-, ⌥- and Control-presses (ProseMirror's handleClickOn: clickXref), a triple-click, and a press
  // inside a selection that takes in the reference (to drag that selection elsewhere) are
  // ProseMirror's own.
  pressOnXref(view, event) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey) return false;
    if (!event.target || !event.target.closest || !event.target.closest(".xref")) return false;
    const hit = view.posAtCoords({ left: event.clientX, top: event.clientY });
    const node = hit && hit.inside >= 0 ? view.state.doc.nodeAt(hit.inside) : null;
    if (!node || node.type !== N.xref) return false;
    const pos = hit.inside, size = node.nodeSize, sel = view.state.selection, shift = event.shiftKey;
    if (event.detail === 2 && !shift) { event.preventDefault(); return true; }
    if (event.detail > 2 || (!shift && !sel.empty && sel.from <= pos && sel.to >= pos + size)) return false;
    event.preventDefault();
    view.focus();
    const x0 = event.clientX, y0 = event.clientY, doc0 = view.state.doc, from = sel.anchor;
    // (head: where the selection goes to; its anchor the reference's far side, or with Shift where it was)
    const select = (head) => {
      const anchor = shift ? from : head > pos ? pos : pos + size;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head)).setMeta("pointer", true));
    };
    if (shift) select(from <= pos ? pos + size : pos);
    let dragging = false;
    const move = (e) => {
      if (!dragging && Math.abs(e.clientX - x0) <= 4 && Math.abs(e.clientY - y0) <= 4) return;
      dragging = true;
      e.preventDefault();
      const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
      if (at && view.state.doc === doc0) select(at.pos);
    };
    const up = (e) => {
      document.removeEventListener("mousemove", move, true);
      document.removeEventListener("mouseup", up, true);
      if (!dragging && !shift && view.state.doc.nodeAt(pos)?.type === N.xref) this.clickXref(pos, e);
    };
    document.addEventListener("mousemove", move, true);
    document.addEventListener("mouseup", up, true);
    return true;
  }

  // A plain click's follow, waiting for a double-click, called off (a mousedown or a key meanwhile)
  cancelXrefFollow() {
    if (this.xrefPending) clearTimeout(this.xrefPending);
    this.xrefPending = null;
  }

  // ⌘-click (Ctrl-click off the Mac) on a cross-reference: followed (goToXref); false otherwise
  followXref(pos, event, { ms = FLASH_MS } = {}) {
    const mod = IS_MAC ? event.metaKey && !event.ctrlKey : event.ctrlKey;
    if (!mod || event.shiftKey || event.altKey) return false;
    return this.goToXref(pos, { ms });
  }

  // A cross-reference followed: to what it refers to; a figure reference's panel's part of the legend
  // lit up, its label ringed (and on the picture, where its labels' places are known), and the item
  // shown in the typeset pages, the figure's part marked there too (ms: how long the marks stay; the
  // snapshot scene keeps them longer). The item goes to the middle of the window and of the pages,
  // even when it's in view already (revealTarget, Preview.markSpot). true when it went
  goToXref(pos, { ms = FLASH_MS } = {}) {
    return followRef(this.view, pos, { ms, reveal: (from, to, t) => this.revealTarget(t, from, to), spot: (figPos, panel) => this.flashFigureSpot(figPos, panel, ms),
      pages: (t) => { this.followedOnPages = this.showOnPages(t, ms); } });
  }

  // A followed reference's item in the middle of the window (17 Nov 2026), Pages Beside
  // and Print Layout alike: a figure with its legend, a table with its caption and notes, an
  // equation; a heading near the top, as a jump from the pages puts it (pagejump.js nearTopDelta).
  // Taller than the window: its top near the window's top, unless that leaves the panel's lit part
  // out of view; then that part in the middle (panelrefs.js centreDelta). Scrolled at once, as Go To
  // and Find scroll the text; after ProseMirror's own scroll to the cursor, so that doesn't undo it.
  // Sideways too, when the text is zoomed wider than the window. from, to: the lit part (or the
  // item's start), shown as before when the item can't be measured
  revealTarget(t, from, to) {
    const v = this.view, sc = this.scroller;
    try {
      const dom = t && v.nodeDOM(t.figPos);
      const r = dom && dom.getBoundingClientRect ? dom.getBoundingClientRect() : null;
      if (!sc || !r || !(r.height > 0)) throw new Error("not laid out");
      let focus = null;
      if (t.part) {
        const a = v.coordsAtPos(t.part.from, 1), b = v.coordsAtPos(t.part.to, -1);
        focus = { top: Math.min(a.top, b.top), bottom: Math.max(a.bottom, b.bottom), left: Math.min(a.left, b.left), right: Math.max(a.right, b.right) };
      }
      const sr = sc.getBoundingClientRect(), bar = document.getElementById("find-bar");
      const cover = bar && !bar.hidden ? bar.getBoundingClientRect() : null;
      const clear = cover && cover.bottom > sr.top && cover.top < sr.bottom ? Math.max(sr.top, cover.bottom) : sr.top;
      const heading = t.fig.type === N.heading;
      const dy = centreDelta(r, { top: clear, bottom: sr.top + sc.clientHeight }, { focus, top: heading, gap: heading ? 40 : 24,
        scroll: { now: sc.scrollTop, max: sc.scrollHeight - sc.clientHeight } });
      if (dy) sc.scrollTop += dy;
      // (sideways, only when it's out of view: the lit part, or the item's left edge)
      const across = focus || { left: r.left, right: Math.min(r.right, r.left + sc.clientWidth - 48) };
      if (across.left < sr.left + 24 || across.right > sr.left + sc.clientWidth - 24) sc.scrollLeft += Math.round((across.left + across.right) / 2 - (sr.left + sc.clientWidth / 2));
    } catch {
      // (not laid out: brought into view as Find does)
      this.revealPart(from, to);
    }
  }

  // A part of the text brought into view: all of it when it fits, else its start
  revealPart(from, to) {
    try {
      const a = this.view.coordsAtPos(from, 1), b = this.view.coordsAtPos(to, -1);
      if (b.bottom - a.top > this.scroller.clientHeight * 0.6) to = from;
    } catch { to = from; }
    this.revealMatch(from, to);
  }

  // A followed reference's item in the typeset pages, where they're shown (Pages Beside's pane, or
  // Typeset Pages beside Print Layout): the pages scrolled to put it in the pane's middle and it
  // marked there. A figure: its picture and legend in the middle, its panel's part of the legend
  // marked (t.parts, t.which: panelrefs.js targetOf), the figure itself when that part isn't found;
  // a table: it and its caption; an equation; a heading near the pane's top. The pages' map gives
  // where it printed (render.py figure_place); its place now is carried back through the changes
  // made since those pages were sent. What was marked, or null
  async showOnPages(t, ms = FLASH_MS) {
    const figPos = t.figPos, figure = t.fig.type === N.figure;
    const parts = figure ? t.parts : null, which = figure ? t.which : null;
    for (let tries = 0; tries < 2; tries++) {
      if (!this.typesetPagesShown() || !this.preview || !this.preview.pages.length) return null;
      const map = this.pageMap, docId = this.docId;
      if (!map || !docId) return null;
      const back = map.mapping.invert();
      const ids = [...new Set([back.map(figPos, 1), back.map(figPos, -1), figPos])];
      let got = null;
      try { got = await call("figure_place", docId, map.rev, ids, parts, which || 0); } catch { got = null; }
      if (docId !== this.docId || !got) return null;
      if (got.rev !== this.preview.rev) continue;   // (new pages arrived meanwhile: asked again of theirs)
      if (this.beside) this.beside.held = false;   // (gone to on purpose: the pages follow again)
      const shown = this.preview.markSpot(got.page, got.rects.length ? got.rects : [got.box], got.w, got.h, ms,
        { box: got.box, top: t.fig.type === N.heading, sel: this.view.state.selection });
      if (shown && this.beside) this.beside.placed(got.page, this.view.state.selection);
      return shown && { ...shown, part: got.rects.length > 0 };
    }
    return null;
  }

  // A panel's label on the figure's picture flashed, where its file says where its labels are
  // (mosaic, a PDF's text: panels.py spots, fractions of the page; the figure's crop allowed for)
  async flashFigureSpot(figPos, panel, ms = FLASH_MS) {
    const fig = this.view.state.doc.nodeAt(figPos);
    if (!fig || fig.type !== N.figure) return;
    const a = fig.attrs;
    let got = null;
    try { [got] = await call("figure_panels", this.docId, [{ id: a.id, original: a.journalCopy || a.original, page: a.page, asset: a.asset }]); } catch { got = null; }
    const at = got && got.spots && (got.spots[panel] || got.spots[panel.charAt(0)]);
    const dom = this.view.nodeDOM(this.figurePos(a.id) ?? figPos);
    const clip = dom && dom.querySelector && dom.querySelector(".figure-clip");
    if (!at || !clip || !a.width || !a.height) return;
    const w = a.width - a.cropLeft - a.cropRight, h = a.height - a.cropTop - a.cropBottom;
    const fx = (at[0] * a.width - a.cropLeft) / w, fy = (at[1] * a.height - a.cropTop) / h;
    if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) return;
    const ring = document.createElement("div");
    ring.className = "panel-spot";
    if (getComputedStyle(clip).position === "static") clip.style.position = "relative";
    ring.style.left = `${fx * 100}%`;
    ring.style.top = `${fy * 100}%`;
    clip.appendChild(ring);
    setTimeout(() => ring.remove(), ms + 100);
  }

  // ---------------------------------------------------------------------------------------
  // Pasting (paste.js tidies the HTML): from Word and Google Docs with headings, lists, tables,
  // footnotes and pictures; a picture alone (a PDF from mosaic or PowerPoint, a screenshot, a
  // figure file copied in Finder) as a figure at its true size; prose's own copies as they are
  tidyPaste(html) {
    const r = tidyPastedHTML(html);
    this.lastPaste = r.foreign ? r : null;
    return r.html;
  }

  handlePaste(event) {
    const dt = event.clipboardData;
    if (!dt || this.view.input?.shiftKey) return false;   // (prose's own pasteHTML, or ⇧ for plain text)
    if (pastedLatex(this, dt)) return true;   // (text that is clearly LaTeX source: latexio.js)
    const html = dt.getData("text/html");
    if (html && html.includes("data-pm-slice")) return false;
    const files = [...dt.types].includes("Files");
    // (a citation copied as text, "[@key]": cited, as a dropped one is: archivelink.js)
    if (!html && !files && !this.view.state.selection.$from.parent.type.spec.code && this.archive.pasteCite(dt.getData("text/plain"))) return true;
    if (!html && !files) return false;
    this.pasteForeign(html, dt.getData("text/plain"), files ? [...dt.files] : []);
    return true;
  }

  // Pictures the page was handed by a paste (files: File objects), placed through Python: where
  // prose reads no clipboard of its own (Windows, Linux), or the Mac's had none. {pictures, error?}
  async pasteFiles(files) {
    const read = (file) => new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve({ name: file.name || "", type: file.type || "", data: String(r.result) });
      r.onerror = () => reject(r.error);
      r.readAsDataURL(file);
    });
    // (with progress past a second: addfigs.js; Cancel places nothing)
    const r = await slowWork(this, { label: "Pasting", name: files.length === 1 ? files[0].name || "1 picture" : `${files.length} pictures`, step: "Reading the pictures" },
      async () => call("paste_files", this.docId, await Promise.all(files.map(read))));
    if (r.cancelled) return { pictures: [] };
    r.work.close();
    return r.value;
  }

  // The Mac's clipboard as Word or the browser left it (WebKit's copy of it drops Word's picture
  // files), else the pictures the page was handed (files: Windows and Linux), then the paste itself
  async pasteForeign(html, text, files = []) {
    let clip = null;
    try { clip = await call("paste_data", this.docId, !html); } catch { clip = null; }
    if (!html && files.length && !(clip && clip.pictures && clip.pictures.length)) {
      try { clip = await this.pasteFiles(files); } catch (e) { clip = { pictures: [], error: e.message }; }
    }
    if (!html && clip && clip.files && clip.files.length) {   // (figure files and mosaic documents copied in the Finder: added as a drop is, addfigs.js)
      await insertFigureFiles(this, clip.files);
      if (!clip.pictures || !clip.pictures.length) return;
    }
    if (!html && clip && clip.pictures && clip.pictures.length) {
      if (this.offNow("figures")) return;
      for (const info of clip.pictures) { cmd.insertFigure(info)(this.view.state, this.view.dispatch); this.legendFromFigure(this.view.state.selection.from); }
      this.flash(clip.pictures.length === 1 ? "Pasted as a figure at its true size" : `Pasted as ${clip.pictures.length} figures`);
      return;
    }
    if (!html && clip && clip.error) this.flash(clip.error, 8000);
    const source = (clip && clip.html) || html;
    if (!source) { if (text) this.view.pasteText(text); return; }
    this.lastPaste = null;
    this.view.pasteHTML(source);
    const info = this.lastPaste;
    this.lastPaste = null;
    if (info) await this.afterPaste(info);
  }

  afterDrop() {
    const info = this.lastPaste;
    this.lastPaste = null;
    if (info) this.afterPaste(info);
  }

  async afterPaste(info) {
    const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
    const notes = [];
    if (info.pictures.length && (await this.fillPastedPictures(info.pictures, notes)) === "cancelled") return notes;
    if (info.equations && info.equations.length) await this.fillPastedEquations(info.equations, notes);
    const s = info.skipped;
    if (s.inline) notes.push(`${plural(s.inline, "picture")} inside a line of text left out`);
    if (s.equations) notes.push(`${plural(s.equations, "equation")} from Word left out (Insert ▸ Equation)`);
    if (s.other) notes.push(`${plural(s.other, "picture")} in a table, list or heading left out`);
    if (info.paperpile) await this.linkPastedPaperpile(notes);
    const figs = info.pictures.length;   // (with no notes, every picture arrived)
    if (notes.length) this.flash(`Pasted. ${notes.join("; ")}.`.replace(/^Pasted\. (\d)/, "Pasted: $1"), 9000);
    else if (figs > 0) this.flash(figs === 1 ? "Pasted, with its picture as a figure" : `Pasted, with its ${figs} pictures as figures`);
    else this.setStatus("flash", "");
    return notes;
  }

  // The pasted equations (Word's OMML, a web page's MathML), their LaTeX from pandoc: each placeholder
  // gets its own; one alone in its paragraph that was a displayed equation becomes a numbered one's
  // kind (an equation on its own line); one pandoc couldn't read goes, said so
  async fillPastedEquations(eqs, notes) {
    const omml = eqs.filter((e) => e.omml), mml = eqs.filter((e) => e.mathml);
    const get = async (kind, list) => (list.length ? call("math_to_tex", kind, list).catch(() => list.map(() => null)) : []);
    const [a, b] = await Promise.all([get("omml", omml.map((e) => e.omml)), get("mathml", mml.map((e) => e.mathml))]);
    const tex = new Map([...omml.map((e, i) => [e.id, a[i]]), ...mml.map((e, i) => [e.id, b[i]])]);
    const display = new Map(eqs.map((e) => [e.id, e.display]));
    const tr = this.view.state.tr;
    const spots = [];
    this.view.state.doc.descendants((n, pos) => {
      if (n.type === N.math_inline) { const m = EQ_RE.exec(n.attrs.tex); if (m) spots.push({ n, pos, id: Number(m[1]) }); }
      return true;
    });
    let lost = 0, done = 0;
    for (const s of spots.reverse()) {
      const t = tex.get(s.id);
      if (!t) { tr.delete(s.pos, s.pos + 1); lost++; continue; }
      const $p = tr.doc.resolve(s.pos);
      if (display.get(s.id) && $p.parent.type === N.paragraph && $p.parent.childCount === 1 && $p.depth >= 1) {
        tr.replaceWith($p.before(), $p.after(), N.math_display.create({ tex: t }));
      } else tr.setNodeMarkup(s.pos, null, { ...s.n.attrs, tex: t });
      done++;
    }
    if (tr.docChanged) this.rawDispatch(tr.setMeta("addToHistory", false));
    if (lost) notes.push(`${lost} equation${lost > 1 ? "s" : ""} prose couldn't read left out (Insert ▸ Equation)`);
    return done;
  }

  // The pasted pictures, fetched: each placeholder figure gets its picture, or goes (its caption
  // kept as a paragraph) when it can't be had
  async fillPastedPictures(pics, notes) {
    const isPlaceholder = (n) => n.type === N.figure && n.attrs.id.startsWith("paste-");
    const present = new Set();
    this.view.state.doc.descendants((n) => { if (isPlaceholder(n)) present.add(n.attrs.id); return !n.isTextblock && n.type !== N.figure; });
    const todo = pics.filter((p) => present.has(p.id));
    if (!todo.length) return;
    const toData = async (src) => {
      const blob = await (await fetch(src)).blob();
      return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(blob); });
    };
    const items = await Promise.all(todo.map(async (p) => ({ ...p, src: p.src.startsWith("blob:") ? await toData(p.src).catch(() => "") : p.src })));
    let res;
    // (fetched with progress past a second: addfigs.js. Cancel takes the paste back out while it's still
    // the last thing done; after other edits, the pictures not yet in are left out, their legends kept)
    const depth = undoDepth(this.view.state);
    try {
      if (waits(this, "figures")) throw new Error(waits(this, "figures"));
      const r = await slowWork(this, { label: "Pasting", name: todo.length === 1 ? "1 picture" : `${todo.length} pictures`, step: "Fetching the pictures" },
        () => call("paste_pictures", this.docId, items));
      if (r.cancelled) {
        if (undoDepth(this.view.state) === depth && depth > 0) undo(this.view.state, this.view.dispatch);
        else res = items.map(() => ({ ok: false, error: "cancelled" }));
        if (!res) { this.flash("Paste cancelled: the document is as it was"); return "cancelled"; }
      } else {
        res = r.value;
        r.work.close();
      }
    } catch (e) { res = items.map(() => ({ ok: false, error: e.message })); }
    const byId = new Map(items.map((it, i) => [it.id, res[i] || { ok: false, error: "no answer" }]));
    const spots = [];
    this.view.state.doc.descendants((n, pos) => { if (isPlaceholder(n) && byId.has(n.attrs.id)) spots.push({ n, pos }); return !n.isTextblock && n.type !== N.figure; });
    const tr = this.view.state.tr;
    const why = [], renamed = new Map(), failed = [];
    const before = computeNumbers(this.view.state.doc);
    for (const { n, pos } of spots.reverse()) {
      const r = byId.get(n.attrs.id);
      if (r.ok) {
        const id = newId("fig");
        renamed.set(n.attrs.id, id);
        tr.setNodeMarkup(pos, null, { ...n.attrs, id, asset: r.asset, page: 1, width: r.width, height: r.height,
          original: "", autocrop: false, cropTop: 0, cropBottom: 0, cropLeft: 0, cropRight: 0 });
      } else {
        why.push(r.error);
        failed.push(n.attrs.id);
        const cap = n.firstChild;
        if (cap && cap.content.size) tr.replaceWith(pos, pos + n.nodeSize, N.paragraph.create(null, cap.content));
        else tr.delete(pos, pos + n.nodeSize);
      }
    }
    // (references made to a placeholder while its picture was on its way follow it to its figure's
    // id; one to a picture that couldn't be had is written as the text it showed)
    followRenamed(tr, renamed);
    if (failed.length) unlinkRefs(tr, failed, before);
    if (tr.docChanged) this.rawDispatch(tr.setMeta("addToHistory", false));
    // (and mentions of the pasted figures linked, if the paste's own pass ran before they were here)
    this.figuresSeen = this.figureSet(computeNumbers(this.view.state.doc));
    this.linkFigureRefs("pictures");
    if (why.length) notes.push(`${why.length === 1 ? "1 picture" : `${why.length} pictures`} couldn't be pasted (${why[0]})`);
  }

  // Paperpile's citations in what was pasted (from Google Docs): made citations, as on import;
  // look-alikes and papers not in the library are shown to choose from
  async linkPastedPaperpile(notes) {
    let r;
    try { r = await call("paperpile_link", docToPandoc(this.view.state.doc, this.meta), {}); } catch { return; }
    if (!r.paperpile.links) return;
    const { from } = this.view.state.selection;
    const fromEnd = this.view.state.doc.content.size - from;
    const n = this.applyPaperpile(r);
    const size = this.view.state.doc.content.size;
    this.view.dispatch(this.view.state.tr.setSelection(TextSelection.near(this.view.state.doc.resolve(Math.max(0, Math.min(size, size - fromEnd))))).setMeta("addToHistory", false));
    const p = r.paperpile;
    if ((p.ambiguous || []).length || (p.missing || []).length) this.paperpileReport(p, null, true);
    else if (n) notes.unshift(`${n === 1 ? "1 Paperpile citation is" : `${n} Paperpile citations are`} now citations`);
  }

  // Pasted figures, tables and equations keep their ids (cross-references) unless the document
  // has them already (a copy, not a move): then each gets its own
  freshIds(slice) {
    if (this.view.dragging && this.view.dragging.move) return slice;   // (dragged within the document: moved, not copied)
    const used = new Set();
    this.view.state.doc.descendants((n) => { if (n.attrs.id) used.add(n.attrs.id); return !n.isTextblock; });
    const PREFIX = { figure: "fig", table_figure: "tbl", math_display: "eq" };
    let changed = false;
    const fix = (frag) => {
      const out = [];
      frag.forEach((n) => {
        let node = n.content.size ? n.copy(fix(n.content)) : n;
        const prefix = PREFIX[n.type.name];
        const id = n.attrs.id || "";
        if (prefix && !id.startsWith("paste-") && (used.has(id) || (!id && n.type !== N.math_display))) {
          node = n.type.create({ ...n.attrs, id: newId(prefix) }, node.content, n.marks);
          changed = true;
        }
        if (id) used.add(id);
        out.push(node);
      });
      return Fragment.from(out);
    };
    const content = fix(slice.content);
    // Figures from another window's document: their pictures copied into this one's, then shown
    const assets = [];
    content.descendants((n) => { if (n.type === N.figure && n.attrs.asset) assets.push(n.attrs.asset); return true; });
    if (assets.length && this.docId) {
      call("share_assets", this.docId, assets).then((copied) => {
        if (copied.length) for (const fv of labels.views) if (copied.includes(fv.node.attrs.asset)) { fv.img.removeAttribute("src"); fv.render(); }
      }).catch(() => {});
    }
    return changed ? new Slice(content, slice.openStart, slice.openEnd) : slice;
  }

  // ⌘K: a new link, or (in a link, or from the right-click menu) the link that's there, as in Word;
  // an empty address removes it
  async insertLink(range = null) {
    const st = this.view.state;
    const { from, to, empty } = st.selection;
    let link = range || cmd.linkRange(st, from);
    if (link && !range && !empty && (from < link.from || to > link.to)) link = null;   // (a selection beyond it: link the selection)
    const href = await ask(link ? "Edit Link" : "Link", "Web address", link ? link.href : "https://");
    if (href != null) {
      if (link) {
        const tr = this.view.state.tr.removeMark(link.from, link.to, schema.marks.link);
        if (href.trim()) tr.addMark(link.from, link.to, schema.marks.link.create({ href: href.trim() }));
        this.view.dispatch(tr);
      } else if (href.trim()) cmd.setLink(href.trim())(this.view.state, this.view.dispatch);
    }
    this.view.focus();
  }

  // Find: the web view's own search, in the text
  // Find and Replace (search.js): ⌘F finds, ⌃H opens the Replace row too
  openFind(replace = false) {
    let bar = document.getElementById("find-bar");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "find-bar";
      bar.innerHTML = `<div class="find-row"><input type="search" class="find-q" placeholder="Find in document" aria-label="Find">
          <span class="find-info"></span><button data-dir="prev" title="Previous (⇧⌘G)">↑</button><button data-dir="next" title="Next (⌘G)">↓</button>
          <label class="find-opt" title="Match case"><input type="checkbox" class="find-case">Aa</label>
          <label class="find-opt" title="Whole words only"><input type="checkbox" class="find-word">Whole words</label>
          <button class="find-more" title="Wildcards, regular expressions, formatting">More</button>
          <button class="find-toggle" title="${replaceToggle(false).title}">${replaceToggle(false).label}</button><button data-close title="Close (Esc)">✕</button></div>
        <div class="find-options" hidden>
          <select class="find-mode" title="What the search is"><option value="plain">Plain text</option><option value="wildcards">Use wildcards</option><option value="regex">Regular expression</option></select>
          <span class="find-help" title="${esc(WILDCARD_HELP)}">?</span>
          <select class="find-format" title="Only text with this formatting (with nothing typed: all of it)">${FIND_FORMATS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select></div>
        <div class="replace-row" hidden><input type="text" class="find-r" placeholder="Replace with" aria-label="Replace with">
          <select class="find-rformat" title="The replacement's formatting">${REPLACE_FORMATS.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>
          <label class="find-opt" title="Keep capitals: the replacement takes the found word's capitals (Gene → Locus, gene → locus, GENE → LOCUS). Words like DNA or mRNA stay as you typed them. Untick to put the replacement in exactly as typed."><input type="checkbox" class="find-keepcase">Keep capitals</label>
          <button class="find-replace">Replace</button><button class="find-replace-all">Replace All</button></div>`;
      document.getElementById("main").appendChild(bar);
      const q = bar.querySelector(".find-q"), r = bar.querySelector(".find-r");
      let timer = null;
      const search = () => { clearTimeout(timer); timer = setTimeout(() => this.runSearch(), 120); };
      q.addEventListener("input", search);
      bar.querySelector(".find-case").onchange = () => this.runSearch();
      bar.querySelector(".find-word").onchange = () => this.runSearch();
      bar.querySelector(".find-mode").onchange = () => this.runSearch();
      bar.querySelector(".find-format").onchange = () => this.runSearch();
      // Keep capitals (keepcase.js): on unless switched off; remembered for next time
      const keep = bar.querySelector(".find-keepcase");
      keep.checked = !this.prefs || this.prefs.findKeepCase !== false;
      keep.onchange = () => {
        const on = keep.checked;
        this.prefs = { ...this.prefs, findKeepCase: on };
        call("prefs_set", { findKeepCase: on }).then((p) => { this.prefs = p; }).catch(() => {});
      };
      bar.querySelector(".find-more").onclick = () => { const row = bar.querySelector(".find-options"); row.hidden = !row.hidden; bar.querySelector(".find-more").classList.toggle("on", !row.hidden); };
      const keys = (e) => {
        if (e.key === "Escape") { e.preventDefault(); this.closeFind(); }
        else if (e.key === "Enter" && e.target === q) { e.preventDefault(); this.findAgain(e.shiftKey); }
        else if (e.key === "Enter" && e.target === r) { e.preventDefault(); this.replaceOne(); }
      };
      q.addEventListener("keydown", keys);
      r.addEventListener("keydown", keys);
      bar.querySelector('[data-dir="prev"]').onclick = () => this.findAgain(true);
      bar.querySelector('[data-dir="next"]').onclick = () => this.findAgain(false);
      bar.querySelector(".find-toggle").onclick = () => { const row = bar.querySelector(".replace-row"); this.showReplaceRow(row.hidden); if (!row.hidden) r.focus(); };
      bar.querySelector(".find-replace").onclick = () => this.replaceOne();
      bar.querySelector(".find-replace-all").onclick = () => this.replaceEvery();
      bar.querySelector("[data-close]").onclick = () => this.closeFind();
    }
    bar.hidden = false;
    if (replace) this.showReplaceRow(true);
    const q = bar.querySelector(".find-q");
    const { from, to } = this.view.state.selection;
    const sel = this.view.state.doc.textBetween(from, to, " ");
    if (sel && sel.length < 80 && !sel.includes("\n")) q.value = sel;
    q.focus();
    q.select();
    this.runSearch();
  }

  // The Find bar's Replace fields shown or hidden, and its Find & Replace ▾/▴ button saying which
  showReplaceRow(on) {
    const bar = document.getElementById("find-bar");
    if (!bar) return;
    bar.querySelector(".replace-row").hidden = !on;
    const t = replaceToggle(on), btn = bar.querySelector(".find-toggle");
    btn.textContent = t.label;
    btn.title = t.title;
    btn.classList.toggle("on", on);
  }

  // The bar's search, highlighted in the text (now: no wait for the pause in typing), and the first
  // match at or after the cursor selected and shown, as Word does while you type. True when it
  // searched afresh and selected a match.
  runSearch(now = false) {
    const bar = document.getElementById("find-bar");
    if (!bar || bar.hidden) return false;
    const q = bar.querySelector(".find-q").value;
    const opts = { caseSensitive: bar.querySelector(".find-case").checked, wholeWord: bar.querySelector(".find-word").checked,
      mode: bar.querySelector(".find-mode").value, format: formatOf(bar.querySelector(".find-format").value) };
    const cur = searchKey.getState(this.view.state);
    if (now && cur.query === q && JSON.stringify(cur.opts) === JSON.stringify(opts)) return false;
    setSearch(this.view, q, opts);
    const first = findFirst(this.view, this.findReveal);
    this.updateFindInfo();
    return !!first;
  }

  // (Find's matches shown: revealMatch)
  get findReveal() { return (from, to) => this.revealMatch(from, to); }

  updateFindInfo(note = "") {
    const bar = document.getElementById("find-bar");
    if (!bar || bar.hidden) return;
    const s = searchKey.getState(this.view.state);
    const info = bar.querySelector(".find-info");
    const looking = !!s.query || !!(s.opts && s.opts.format);
    info.classList.toggle("none", looking && !s.matches.length);
    info.title = s.matches.error || "";
    info.textContent = note || (s.matches.error ? s.matches.error : !looking ? "" : !s.matches.length ? "Not found"
      : s.current >= 0 ? `${s.current + 1} of ${s.matches.length}` : `${s.matches.length} match${s.matches.length === 1 ? "" : "es"}`);
  }

  findAgain(backwards) {
    const bar = document.getElementById("find-bar");
    if (!bar || bar.hidden || (!bar.querySelector(".find-q").value && !formatOf(bar.querySelector(".find-format").value))) return this.openFind();
    // (a search typed a moment ago, not yet run: its first match after the cursor is the next one)
    const fresh = this.runSearch(true);
    if (!fresh || backwards) findNext(this.view, backwards, this.findReveal);
    this.updateFindInfo();
    return null;
  }

  replaceOne() {
    const bar = document.getElementById("find-bar");
    // (a search typed a moment ago: its first match shown first, as Word does, and replaced on the next click)
    if (!this.runSearch(true)) replaceCurrent(this.view, bar.querySelector(".find-r").value, { mode: bar.querySelector(".find-mode").value, format: formatOf(bar.querySelector(".find-rformat").value), reveal: this.findReveal, keepCase: bar.querySelector(".find-keepcase").checked });
    this.updateFindInfo();
  }

  replaceEvery() {
    const bar = document.getElementById("find-bar");
    this.runSearch(true);
    const n = replaceAll(this.view, bar.querySelector(".find-r").value, { mode: bar.querySelector(".find-mode").value, format: formatOf(bar.querySelector(".find-rformat").value), reveal: this.findReveal, keepCase: bar.querySelector(".find-keepcase").checked });
    this.updateFindInfo(n ? `Replaced ${n}` : "Not found");
    if (n) this.flash(`Replaced ${n} match${n === 1 ? "" : "es"}${isSuggestChangesEnabled(this.view.state) ? " as tracked changes" : ""}`);
  }

  closeFind() {
    const bar = document.getElementById("find-bar");
    if (bar) bar.hidden = true;
    setSearch(this.view, "", {});
    this.view.focus();
  }

  // ---------------------------------------------------------------------------------------
  // 8. Dialogs: document information, citation sources
  // A dissertation's details for its title page (Document Info, with a dissertation template)
  async thesisInfo() {
    const t = this.meta.thesis && typeof this.meta.thesis === "object" ? this.meta.thesis : {};
    const committee = Array.isArray(t.committee) ? t.committee.map((c) => (typeof c === "string" ? c : c.name || "")) : [];
    const months = ["March", "June", "September", "December"];
    const body = document.createElement("div");
    body.className = "docinfo thesis-info";
    const member = (v = "", i = 0) => `<input class="member" placeholder="${i === 0 ? "Committee chair" : "Committee member"}" value="${esc(v)}">`;
    body.innerHTML = `<p class="hint">For the title page, as the University's records have them (UC Davis Graduate Studies).</p>
      <label class="field">Full name<input class="name" placeholder="As on University records, no initials" value="${esc(t.name || "")}"></label>
      <label class="field">Previous degrees<textarea class="degrees" rows="2" placeholder="One per line, e.g. B.S. (University of California, Davis) 2019">${esc((Array.isArray(t.degrees) ? t.degrees : []).join("\n"))}</textarea></label>
      <label class="field">Official major<input class="major" placeholder="e.g. Plant Biology" value="${esc(t.major || "")}"></label>
      <label class="field">Graduate program<input class="program" placeholder="If its name differs from the major" value="${esc(t.program || "")}"></label>
      <label class="field">Degree<input class="degree" value="${esc(t.degree || "Doctor of Philosophy")}"></label>
      <div class="row"><label class="field">Conferred in<select class="month">${months.map((mo) => `<option ${mo === (t.month || "June") ? "selected" : ""}>${mo}</option>`).join("")}</select></label>
        <label class="field">Year<input class="year" inputmode="numeric" placeholder="${new Date().getFullYear()}" value="${esc(t.year || "")}"></label></div>
      <h3>Committee</h3><div class="members">${(committee.length ? committee : ["", "", ""]).map(member).join("")}</div>
      <button class="add-member">Add Member</button>
      <label class="check"><input type="checkbox" class="copyright" ${t.nocopyright ? "" : "checked"}> A copyright page after the title page</label>
      <h3>Keywords</h3><input class="keywords" placeholder="Separated by commas" value="${esc((Array.isArray(this.meta.keywords) ? this.meta.keywords : []).join(", "))}">
      <p class="hint">The title and abstract are typed in the document itself (Home ▸ Title, the abstract at the top).</p>`;
    body.querySelector(".add-member").onclick = () => {
      const box = body.querySelector(".members");
      if (box.children.length < 5) box.insertAdjacentHTML("beforeend", member("", box.children.length));
    };
    const ok = await openDialog({ title: "Dissertation Information", body, width: 560, buttons: [{ label: "Cancel", value: false }, { label: "OK", value: true, primary: true }] });
    if (!ok) return;
    const val = (sel) => body.querySelector(sel).value.trim();
    const names = [...body.querySelectorAll(".member")].map((x) => x.value.trim()).filter(Boolean);
    const thesis = { name: val(".name"), degrees: val(".degrees").split("\n").map((x) => x.trim()).filter(Boolean), major: val(".major"),
      program: val(".program"), degree: val(".degree") || "Doctor of Philosophy", month: val(".month"), year: val(".year"),
      committee: names.map((name, i) => (i === 0 ? { name, chair: true } : { name })) };
    if (!body.querySelector(".copyright").checked) thesis.nocopyright = true;
    for (const k of Object.keys(thesis)) if (thesis[k] === "" || (Array.isArray(thesis[k]) && !thesis[k].length)) delete thesis[k];
    this.meta.thesis = thesis;
    this.meta.keywords = val(".keywords").split(",").map((x) => x.trim()).filter(Boolean);
    if (!this.meta.keywords.length) delete this.meta.keywords;
    this.markDirty();
    this.scheduleRender(0);
  }

  // A double-click on a typeset page (fy: how far down it, a fraction of its height): on a running
  // head, Document Info opens at the Short title, as Word opens a header on a double-click
  pageDoubleClick(page, fy) {
    if (!this.onRunningHead(fy)) return false;
    this.documentInfo({ focus: "short-title" });
    return true;
  }

  // A spot on a page (fy, its height's fraction from the top) on the running head the journal prints
  // (shorttitle.js): the pages beside the text's, Print Preview's (printpreview.js)
  onRunningHead(fy) { return onRunningHead(this.journal(), fy); }

  // opts.focus "short-title": opened at the Short title (a double-click on a running head, Check's
  // fix); {author: i, field} or {affiliation: i}: at that author or affiliation (a click on the block
  // under the title). OK is one step of the history: ⌘Z takes it back (authorapp.js commitInfo)
  async documentInfo(opts = {}) {
    if (this.journal().thesis) return this.thesisInfo();
    const m = this.meta;
    const body = document.createElement("div");
    body.className = "docinfo";
    const limit = ((this.journal().structure || {}).running_title || {}).chars || 0;
    body.innerHTML = `<h3>Short title</h3><input class="short-title" placeholder="A few words for the top of each page" value="${esc(m["short-title"] || "")}">
      <p class="hint">For the running head at the top of each page, after the authors (e.g. Dawes et al. Short title), and for journals that ask for a running title. <span class="short-count"></span></p>
      ${authorsHTML(m)}
      <h3>Keywords</h3><input class="keywords" placeholder="Separated by commas" value="${esc((Array.isArray(m.keywords) ? m.keywords : []).join(", "))}">
      <h3>Whole running head (optional)</h3><input class="running-head" placeholder="Replaces the authors and short title at the top of each page" value="${esc(m["running-head"] || "")}">
      ${authorsInText(this.journal()) ? `<p class="hint">${esc(this.journal().name)} prints the authors under the title, made from these: the block there follows every change here.</p>` : ""}
      <p class="hint">The title and abstract are typed in the document itself (Home ▸ Title, Insert ▸ Abstract).</p>`;
    attachAuthors(body, { equal: equalPolicy(this.journal()) });
    emailsButton(this, body);   // (Copy Emails…, beside Add Author: coauthoremails.js)
    // (the Short title's words and characters as it's typed, counted as the title is, against the
    // journal's limit: "6 words · 37 of 50 characters", the part over it red: shorttitle.js)
    const shortIn = body.querySelector(".short-title"), count = body.querySelector(".short-count");
    const recount = () => { const p = shortParts(shortIn.value, limit); count.innerHTML = partsHTML(p); count.classList.toggle("over", p.some((x) => x.over)); };
    shortIn.addEventListener("input", recount);
    recount();
    const focus = opts.focus;
    const onOpen = focus === "short-title" ? () => { shortIn.focus(); shortIn.select(); } : focus && typeof focus === "object" ? () => focusAuthors(body, focus) : undefined;
    const ok = await openDialog({ title: "Document Information", body, width: 680, onOpen, buttons: [{ label: "Cancel", value: false }, { label: "OK", value: true, primary: true }] });
    if (!ok) return false;
    const next = { ...readAuthors(body, m) };
    next.keywords = body.querySelector(".keywords").value.split(",").map((x) => x.trim()).filter(Boolean);
    next["short-title"] = shortIn.value.trim().replace(/\s+/g, " ");
    next["running-head"] = body.querySelector(".running-head").value.trim();
    authorApp.commitInfo(this, next);
    return true;
  }

  async citationSources(opts = {}) {
    // (the libraries' state asked for, not waited for: Settings opens at once and the lines fill in when
    // it comes. Asking Zotero, which isn't there, took Windows a second or two, and a BibTeX link due
    // again is downloaded first: the dialog came late, 9 Dec 2026)
    const asked = call("citations_status").catch(() => ({ zotero: "unknown", paperpile: "", bib_files: [] }));
    const zoteroLine = (status) => status.zotero === "connected" ? "Connected: prose searches your Zotero library while Zotero is open." : `Not connected (${esc(status.zotero)}). Use Zotero 7 or later, and turn on Zotero ▸ Settings ▸ Advanced ▸ “Allow other applications on this computer to communicate with Zotero”.`;
    const bibsHTML = (files) => files.map((b) => `<div class="muted">${esc(b)}</div>`).join("") || '<div class="muted">None</div>';
    const body = document.createElement("div");
    body.className = "sources";
    body.innerHTML = `<label class="field">Your name (on comments and tracked changes)<input class="name" value="${esc(this.prefs.user_name || "")}"></label>
      <h3 class="theme-head">Theme</h3><div class="theme-slot"></div>
      <h3>Smallest pane text</h3><label class="pane-text-row">In a narrow window or pane, words get smaller to stay on one line, down to <select class="pane-text-least">${FIT_CHOICES.map((v) => `<option value="${v}"${v === fitPercent(this.prefs.paneTextLeast) ? " selected" : ""}>${v}%${v === 100 ? " (never smaller)" : v === 75 ? " (usual)" : ""}</option>`).join("")}</select> of their full size</label>
      <p class="muted">Where that isn't enough, the ribbon's last groups show icons alone. Under 75%, some words are smaller than 9 pixels. It applies at once, as a theme does.</p>
      <div class="archive-slot"></div>
      <h3>Zotero</h3><p class="zotero-line muted">Looking for Zotero…</p>
      <h3>Paperpile</h3><p>In Paperpile, open Workflows and Integrations, set up a BibTeX export as a private web link, and paste the link here. A BibTeX file on GitHub works too: paste the file's page or its Raw link (the repository has to be public). prose checks for new references every minute.</p>
      <input class="paperpile" placeholder="https://paperpile.com/eb/…" value="${esc(this.prefs.paperpile_url || "")}">
      <div class="pp-row"><p class="muted pp-status">${this.prefs.paperpile_url ? "Looking…" : esc(libraryStatus(null))}</p><button class="pp-update">Update Now</button></div>
      <h3>AutoCorrect</h3><label class="check"><input type="checkbox" class="autocorrect" ${this.prefs.autocorrect === false ? "" : "checked"}> Replace typing shortcuts with symbols as you type (+- → ±, --> → →, \\alpha → α). Backspace straight after one puts back what you typed.</label>
      <label class="check"><input type="checkbox" class="hold-menu-pref" ${this.prefs.holdMenu === false ? "" : "checked"}> Hold a key for its symbols, as the Mac holds a letter for its accents: m for µ, d for °, a for α and Å, - for – and —. A number picks one.${IS_MAC ? " (Off, the Mac's own accent menu comes back the next time prose starts.)" : ""}</label>
      <p class="sk-open-row"><button type="button" class="sk-open">Symbol Shortcuts…</button> <span class="muted">The keys to hold and the codes to type, yours to change</span></p>
      <label class="check"><input type="checkbox" class="md-typing" ${this.prefs.mdTyping === false ? "" : "checked"}> Markdown-style typing: \`text\` in backticks becomes inline code, $x^2$ an inline equation (a price like $5 stays as typed). Backspace straight after puts back what you typed.</label>
      <label class="check"><input type="checkbox" class="latex-typing" ${this.prefs.latexTyping === false ? "" : "checked"}> LaTeX-style typing: -- becomes an en dash (–), --- an em dash (—), \\- a hyphenation point, \`\` and '' curly quotes (“ ”), ~ between two characters a non-breaking space (Fig.~2; “~5 cm” keeps its ~), and \\name a defined term. Backspace straight after puts back what you typed.</label>
      <label class="check"><input type="checkbox" class="capitals" ${this.prefs.capitals === false ? "" : "checked"}> Capitalize the first letter of sentences: only where a sentence really starts (not after “Fig.”, “e.g.”, “et al.” or a closing bracket). Backspace straight after keeps what you typed.</label>
      <label class="check"><input type="checkbox" class="figrefs" ${this.prefs.figrefs === false ? "" : "checked"}> Figure references follow the template as you type and paste: “Figure 2” becomes the journal's form (“Fig. 2”), linked to Figure 2 when it's placed so it renumbers. ⌘Z or Backspace straight after keeps what you typed.</label>
      <label class="check"><input type="checkbox" class="house" ${this.prefs.houseStyle === false ? "" : "checked"}> House style follows the journal as you type and paste: P values, spaces before units, ranges, thousands, % and °C, Latin phrases, unit spellings and legends’ panel letters in its way. Backspace straight after keeps what you typed.</label>
      <label class="check"><input type="checkbox" class="fill-legends" ${this.prefs.fillLegends === false ? "" : "checked"}> Fill a new figure’s legend from its panel labels: its title and a line for each panel, as grey prompts that typing replaces (they never print). ⌘Z or Backspace straight after takes it out.</label>
      ${latexPasteSetting(this.prefs)}
      <label class="check"><input type="checkbox" class="tidy-legends" ${this.prefs.tidyLegends === false ? "" : "checked"}> Tidy legends pasted into a legend: “Figure 1.” taken out, the title in the journal’s style, panel labels made live (${keyLabel("⌘L")} puts in the next one). Backspace straight after keeps what you pasted.</label>
      <h3>Buttons</h3><label class="check"><input type="checkbox" class="button-tips" ${this.prefs.buttonTips === false ? "" : "checked"}> When the pointer rests on a button for ¾ second, show what it is, its keyboard shortcut and what it does.</label>
      <h3>References</h3><label class="check"><input type="checkbox" class="reference-gate" ${this.prefs.referenceGate === false ? "" : "checked"}> Before an export or a send (PDF, Word, LaTeX, the submission package, Google Docs, Export References), list the references it would print that aren't verified against their source (a linked supplement's too), with Check References and Export Anyway. Saving never waits for it. Off, exports go ahead without the list, and each says how many references aren't verified.</label>
      <label class="check"><input type="checkbox" class="second-index" ${this.prefs.secondIndex === false ? "" : "checked"}> Check references against a second index. Before Check References marks a reference verified from the indexes alone, it asks a second, independent index (a PubMed or PubMed Central record NLM has reviewed, through Europe PMC or PubMed) and marks it only when that index and the DOI's registry both agree with it. A copy of the registry's own record doesn't count: a preprint server's, a preprint's own PubMed record, a citation as the publisher supplied it, Europe PMC's other sources. It sends the DOI with the work's title (to find a correction or retraction under that title), or the title alone when the DOI finds nothing, and nothing about you. Off, nothing is marked verified from the indexes alone: you confirm each reference against its source.</label>
      <h3>Exports</h3><label class="check"><input type="checkbox" class="export-close" ${this.prefs.exportAutoClose === false ? "" : "checked"}> Close the export bar when an export finishes: “Saved” shows for a few seconds, then it goes (pointing at it keeps it). It stays when the export failed, has a warning to read, or lists several files (Submission Package).</label>
      ${this.sharing.settingsHTML()}
      ${this.together.settingsHTML()}
      <h3>History</h3><div class="history-slot"></div><div class="backup-slot"></div>
      <h3>AI agents</h3><div class="agents-slot"></div>
      ${macHelp.settingsHTML(this.prefs, IS_MAC)}
      ${this.updates.settingsHTML(this.prefs)}
      <h3>BibTeX files</h3><div class="bibs">${bibsHTML(this.prefs.bib_files || [])}</div><button class="add-bib">Add a .bib File…</button>`;
    // (filled in as the state comes; a line Update Now or Add a .bib File… changed meanwhile is theirs)
    let ppTouched = false, bibsTouched = false;
    asked.then((status) => {
      // (archive's part as its libraries are: nothing there before, so Save before it comes keeps them as they were)
      body.querySelector(".archive-slot").innerHTML = this.archive.settingsHTML(this.prefs, status.archive);
      body.querySelector(".zotero-line").classList.remove("muted");
      body.querySelector(".zotero-line").innerHTML = zoteroLine(status);
      if (!ppTouched) body.querySelector(".pp-status").textContent = libraryStatus(status);
      if (!bibsTouched) body.querySelector(".bibs").innerHTML = bibsHTML(status.bib_files || []);
    });
    // Update Now: the link as typed here, downloaded again straight away
    body.querySelector(".pp-update").onclick = async () => {
      const btn = body.querySelector(".pp-update"), line = body.querySelector(".pp-status");
      ppTouched = true;
      btn.disabled = true;
      line.textContent = "Updating…";
      try {
        this.prefs = await call("prefs_set", { paperpile_url: body.querySelector(".paperpile").value.trim() });
        line.textContent = libraryStatus(await call("citations_refresh"));
      } catch (e) {
        line.textContent = `Couldn't update: ${e.message}`;
      }
      btn.disabled = false;
    };
    // (the lists of symbols: symbolkeys.js; saved straight away, as the libraries above are)
    body.querySelector(".sk-open").onclick = async () => {
      const got = await symbolShortcutsDialog(this.prefs);
      if (got) this.prefs = await call("prefs_set", got);
    };
    body.querySelector(".add-bib").onclick = async () => {
      const s = await call("add_bib_file");
      bibsTouched = true;
      body.querySelector(".bibs").innerHTML = bibsHTML(s.bib_files);
      this.prefs = await call("prefs_get");
    };
    // (Settings ▸ Updates: how it's going, with buttons that act straight away: updates.js)
    this.updates.wireSettings(body);
    this.together.wireSettings(body);
    // (Settings ▸ History: labapp's settings, web/history.js, shared with mosaic; kept as they're
    // changed, as the libraries above are)
    const historyBox = historySettings(document, { call: (action, p) => call("history", action, p), appName: "prose", confirm: confirmBox, message,
      // (History off: what's kept all the same, api.py keep_version and _keep_outside)
      offKeeps: "A copy sent to Google Docs or as Word, and a document's file changed by something else before prose saves over it, are still kept." });
    body.querySelector(".history-slot").appendChild(historyBox.el);
    // (and its GitHub backup: signing in, after which History's switches for it show: backupSettings)
    this.backupSettings(body.querySelector(".backup-slot"), historyBox);
    // (Settings ▸ AI agents: the switch, on by default, kept at once as History's; while it's on, the
    // agent programs and the custom command, labapp's: agentspane.js)
    const agentsBox = agentSettings(document, { call, on: agentsOn(this.prefs), switched: () => this.agentsChanged(), changed: () => this.agentsPane.ctl?.reload() });
    body.querySelector(".agents-slot").appendChild(agentsBox.el);
    // (Settings ▸ Theme: labapp's gallery, web/themes.js, shared with mosaic and archive; a theme
    // chosen applies at once, as View ▸ Theme does)
    body.querySelector(".theme-slot").appendChild(this.themeGallery());
    const least = body.querySelector(".pane-text-least");
    least.addEventListener("change", () => this.setPaneTextLeast(Number(least.value)));
    const onOpen = opts.focus === "theme" ? () => {
      body.querySelector(".theme-head")?.scrollIntoView({ block: "start" });
      body.querySelector('.theme-tile[aria-checked="true"]')?.focus();
    } : undefined;
    const ok = await openDialog({ title: "Settings", body, width: 560, onOpen, buttons: [{ label: "Cancel", value: false }, { label: "Save", value: true, primary: true }] });
    await this.historyChanged();   // (switched on or off there: the File menu follows)
    if (!ok) { this.updates.view = null; return; }
    const before = this.prefs;
    this.prefs = await call("prefs_set", { ...this.updates.fromSettings(body), user_name: body.querySelector(".name").value.trim(), paperpile_url: body.querySelector(".paperpile").value.trim(),
      autocorrect: body.querySelector(".autocorrect").checked, capitals: body.querySelector(".capitals").checked, holdMenu: body.querySelector(".hold-menu-pref").checked, mdTyping: body.querySelector(".md-typing").checked, latexTyping: body.querySelector(".latex-typing").checked, figrefs: body.querySelector(".figrefs").checked, houseStyle: body.querySelector(".house").checked,
      fillLegends: body.querySelector(".fill-legends").checked, tidyLegends: body.querySelector(".tidy-legends").checked,
      exportAutoClose: body.querySelector(".export-close").checked, referenceGate: body.querySelector(".reference-gate").checked, secondIndex: body.querySelector(".second-index").checked, buttonTips: body.querySelector(".button-tips").checked, ...macHelp.fromSettings(body), ...latexPasteFromSettings(body),
      ...this.archive.fromSettings(body), ...this.sharing.fromSettings(body), ...this.together.fromSettings(body) });
    this.sharing.settingsSaved();
    await this.together.settingsSaved(before);
    macHelp.applyToPage(this.prefs);
    this.updates.settingsSaved(before, this.prefs);
    this.view.setProps({});
    this.refreshUI();
  }

  // ---------------------------------------------------------------------------------------
  // 9. Exports
  // Where to first (the save box), then a panel in the window: a progress bar that fills as each
  // step finishes, the step named under it, and Cancel. At the end it becomes the "Exported"
  // message. (path: given by the self-test, so there's no save box)
  // A journal's LaTeX template may need files its publisher keeps the rights to, which prose doesn't
  // include (templatefiles.py). The first time, prose gets them from the publisher, or you download
  // the publisher's package and choose it; they're kept on this computer and used from then on.
  // True once they're here; false if you cancel.
  async templateFilesReady() {
    const key = this.settings.journal, name = this.journal().name;
    let st;
    try { st = await call("template_files", key); } catch { return true; }
    while (st && st.missing && st.missing.length) {
      const buttons = [{ label: "Cancel", value: null }, { label: "Open the Publisher’s Page", value: "page" },
        { label: "Choose a File…", value: "choose", primary: !st.can_download }];
      if (st.can_download) buttons.push({ label: `Download from ${st.publisher}`, value: "download", primary: true });
      const how = st.can_download
        ? `<p>prose can download ${esc(st.what)} from ${esc(st.publisher)} now${st.size_mb ? ` (about ${esc(String(st.size_mb))} MB)` : ""}, or you can download it yourself from the publisher’s page and choose the file.</p>`
        : `<p>${esc(st.publisher)}’s site doesn’t let programs download it. Open the publisher’s page, download ${esc(st.what)} in your browser, then choose the file you downloaded.</p>`;
      const more = (st.optional_missing || []).map((o) => `<p class="note">${esc(o.note)}</p>`).join("");
      const choice = await openDialog({ title: `${name}’s LaTeX template needs files from ${st.publisher}`,
        body: `<p>${esc(st.publisher)} keeps the rights to ${st.missing.length === 1 ? "a file" : "files"} its template uses (${esc(st.missing.join(", "))}), so prose doesn’t include ${st.missing.length === 1 ? "it" : "them"}. This is needed once: prose keeps ${st.missing.length === 1 ? "it" : "them"} on this computer.</p>${how}${more}`,
        width: 560, buttons });
      if (!choice) return false;
      if (choice === "page") { call("open_url", st.page).catch(() => {}); continue; }
      try {
        if (choice === "download") this.flash(`Downloading ${st.what} from ${st.publisher}…`, 60000);
        const got = await call(choice === "download" ? "template_files_download" : "template_files_choose", key);
        if (!got) continue;   // (no file chosen)
        st = got;
        if (!st.missing.length) this.flash(`${st.publisher}’s files are on this computer now`);
        if (st.notes && st.notes.length) await message("About these files", st.notes.join("\n\n"));
      } catch (e) {
        this.flash("");
        await message("Couldn’t get the files", e.message);
        st = await call("template_files", key).catch(() => st);
      }
    }
    return true;
  }

  // What an export asks first (exportchoices.js): what to leave out of its figures (every format), and
  // for Word whether it's for Google Docs and, when Document Info has authors, the author details for
  // co-authors to fill in (a table after the authors: Author | ORCID | E-mail), which alone is
  // remembered for the document. A copy made without asking (a path given) takes that and opts' own.
  // {leavePictures, leaveLegends, google, details}, or null: cancelled
  async exportChoices(kind, doc, path = null, opts = {}) {
    const authors = Array.isArray(this.meta.authors) ? this.meta.authors : [];
    const main = this.settings.role !== "supplement";
    const given = { leavePictures: !!opts.leavePictures, leaveLegends: !!opts.leaveLegends, google: !!opts.google,
      details: opts.coauthorDetails ?? (main && !!authors.length && this.settings.coauthorDetails === true) };
    if (path) return given;
    const plain = this.journal().thesis || this.journal().letter;
    const supp = supplementOf(doc);
    const c = choicesFor(kind, { figures: figureList(doc).length > 0 || !!(supp && supp.linked), google: given.google,
      authors: main && !plain && opts.coauthorDetails === undefined ? authors.length : 0 });
    if (!anyChoice(c)) return given;
    const got = await askChoices(kind, c, { authors: authors.length, blanks: authors.filter((a) => !a.orcid || !a.email).length, details: !!this.settings.coauthorDetails },
      given.google ? "Copy for Google Docs" : null);
    if (!got) return null;
    if (c.details && got.details !== !!this.settings.coauthorDetails && !waits(this, "settings")) { this.settings.coauthorDetails = got.details; this.markDirty(); }
    return { ...got, google: got.google || given.google, details: c.details ? got.details : given.details };
  }

  async exportAs(kind, path = null, opts = {}) {
    // (a document with versions: which one, made in its journal: versions.js)
    if (opts.version === undefined && versions.hasVersions(this)) return versions.exportInVersion(this, kind, path, opts);
    // (what it prints, read once: a linked supplement fresh from its file, with only the references it
    // cites; the check below checks exactly these and the export is handed exactly these)
    const parts = await this.printedParts({ withAssets: true });
    if (parts.error) return this.exportStopped(parts);   // (nothing made: null, as Cancel)
    // (a cited reference not verified: said first, with Check References and Export Anyway: refaudit.js)
    if (!(await this.refAudit.gate({ pdf: "the PDF", docx: "the Word file", latex: "the LaTeX package" }[kind] || "this export", { parts }))) return null;
    // (what's left out isn't exported, nor numbered, cited or counted there: leaveout.js)
    const doc = withoutLeftOut(this.view.state.doc).doc;
    if (kind === "latex" && !this.journal().latex) {
      return message("No LaTeX template yet", `prose doesn't have ${this.journal().name}'s LaTeX template yet. Export a Word document or a PDF instead, or choose another journal in Layout.`);
    }
    // (what to leave out of the figures; a Word copy: for Google Docs, the author details for co-authors)
    const choices = await this.exportChoices(kind, doc, path, opts);
    if (!choices) return null;
    const coauthorDetails = kind === "docx" && this.settings.role !== "supplement" && choices.details;
    const partial = choices.leavePictures || choices.leaveLegends;
    if (kind === "latex" && !(await this.templateFilesReady())) return null;
    // (figures from mosaic without the journal's panel labels: relabelled first, if wanted: mosaicfigs.js)
    if (!opts.labelsAsked && !choices.leavePictures && !(await labelsBeforeExport(this))) return null;
    // (the Supplementary Information goes as a file of its own beside it, the manuscript listing it as
    // the journal asks: its own file's, when it has one)
    const supp = supplementOf(doc);
    const extra = kind === "docx" ? { commentThread: (id) => this.comments.threadFor(id), detachedComments: this.comments.detachedAt(doc), coauthorDetails } : {};
    let pandoc, suppPandoc = null;
    if (this.settings.role === "supplement") {
      // (a supplement's own file: it's the export)
      pandoc = docToPandoc(supplementForExport(doc, computeNumbers(doc), this.journal().supplement, { range: this.figureRange() }).doc, this.meta, this.pandocOpts(doc, extra));
    } else {
      if (supp && !supp.linked) {
        const nums = computeNumbers(doc);
        suppPandoc = docToPandoc(supplementForExport(doc, nums, this.journal().supplement, { range: this.figureRange() }).doc, this.meta,
          // (its pages counted from its own first: a figure's page chosen there)
          this.pandocOpts(doc, { ...extra, part: "supplement", pageShift: Math.max(0, pageAt(this.view.state, supp.pos + 1) - 1) }));
      } else if (supp && parts.linked) suppPandoc = this.linkedSupplementPandoc(parts.linked.got, kind === "docx");
      const opts = this.pandocOpts(doc, { ...extra, part: supp ? "main" : null });
      if (supp && supp.linked && this.linkedSupplementCites) opts.cites = { main: opts.cites.main, supp: this.linkedSupplementCites };
      pandoc = docToPandoc(this.withSupplementList(doc), this.meta, opts);
    }
    let job;
    try {
      // (a Word file: the version it's made from kept by name, its id stamped in the file, so what comes
      // back from a co-author is compared with what they were sent: Review ▸ Combine; not one without its
      // figures' pictures or legends, which isn't what the version has)
      let stamp = null;
      if (kind === "docx" && this.settings.id && !partial) {
        try {
          if (!(await this.historyCopySavedFirst())) return null;
          const vid = await call("keep_version", this.docId, this.settings.id, this.sentPayload(), opts.label || "Sent as Word", this.path || null, this.name);
          if (vid) stamp = `${this.settings.id}/${vid}`;
        } catch { stamp = null; }
      }
      const settings = { ...this.renderSettings(doc), leavePictures: choices.leavePictures, leaveLegends: choices.leaveLegends, forGoogle: choices.google };
      job = await call("export_start", this.docId, kind, pandoc, settings, parts.references, this.name, path, suppPandoc, stamp);
    } catch (e) {
      return message("Couldn't export", e.message);
    }
    return job ? this.exportPanel(kind, job) : null;
  }

  // File ▸ Submission Package (or Review ▸ Package): the files the journal's submission system asks
  // for, at first submission or revision (asked each time, with the formats), in a folder beside the
  // document; Check for Submission first, with what's left to fix
  // Help ▸ Sample Document, and the first time prose opens: a short made-up paper showing what prose
  // does (prose/samples/welcome.md), as a new document that isn't saved anywhere; in a window of its
  // own when this one has a document in it
  async sampleDocument() {
    if (!this.isBlank() && this.info.windows && !this.singleWindow) {
      try { const r = await call("open_window", null, "sample"); if (r && r.opened) return null; } catch { /* here, then */ }
    }
    if (!(await this.confirmDiscard())) return null;
    let res;
    try { res = await call("sample_document"); } catch (e) { return message("Couldn't open the sample document", e.message); }
    this.loadResult(res, false);
    return res;
  }

  // Help ▸ Report a Problem: a report file (prose's version, the system, its switches and choices,
  // the log's end; nothing of the documents) saved on the Desktop, to send to whoever gave you prose
  // (diagnostics.py; laid out as mosaic's)
  async reportProblem() {
    const body = document.createElement("div");
    body.className = "problem-report";
    body.innerHTML = `<p>prose saves a small report file on your Desktop to send along. It holds prose’s version, your operating system, prose’s switches and choices (View, Grammar…) and the last messages prose logged.</p>
      <p class="note">None of your documents go in it (no text, figures, comments or references), and no names of your files or folders; not your name or letterhead either. It’s a ZIP you can open to check.</p>
      <label class="field">What happened? (optional)<textarea class="pr-notes" rows="5" placeholder="What you did, what you expected, and what happened instead"></textarea></label>`;
    const notes = await openDialog({ title: "Report a Problem", body, width: 520,
      buttons: [{ label: "Cancel", value: null }, { label: "Save Report", value: (dlg) => dlg.querySelector(".pr-notes").value, primary: true }] });
    if (notes === null || notes === undefined) return null;
    let got;
    try { got = await call("problem_report", notes); } catch (e) { return message("Couldn't save the report", e.message); }
    await openDialog({ title: "Report Saved", body: `<p>${esc(got.name)} is in your ${esc(got.folder)}.</p><p>Send it to whoever gave you prose, by email or with your message; a screenshot helps too.</p>`,
      buttons: [{ label: "Done", value: true, primary: true }] });
    return got;
  }

  // (File ▸ Submission Package…: its dialog, the versions of the document and the plan, packagedialog.js)
  submissionPackage() { return versions.packageInVersion(this, () => submissionPackage(this)); }   // (which version first: versions.js)

  exportPanel(kind, job) {
    const what = { pdf: "PDF", docx: "Word document", latex: "LaTeX package", package: "submission package", languagetool: "LanguageTool", wordnet: "thesaurus" }[kind];
    const file = baseName(job.path);
    return new Promise((resolve) => {
      const dlg = document.createElement("dialog");
      dlg.className = `prose-dialog export-panel${document.visibilityState === "visible" ? " animate" : ""}`;
      dlg.style.width = "500px";
      dlg.innerHTML = `<h2>${kind === "languagetool" ? "Downloading LanguageTool…" : kind === "wordnet" ? "Downloading the thesaurus…" : `Exporting the ${esc(what)}…`}</h2><p class="export-file">${esc(file)}</p>
        <div class="export-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="export-fill"></div></div>
        <p class="export-step">Starting…</p><div class="export-notes"></div>
        <div class="dialog-buttons"><button class="export-cancel">Cancel</button></div>`;
      document.body.appendChild(dlg);
      dlg.showModal();
      const fill = dlg.querySelector(".export-fill"), bar = dlg.querySelector(".export-bar");
      const step = dlg.querySelector(".export-step"), buttons = dlg.querySelector(".dialog-buttons");
      let finished = false, cancelling = false, result = null;
      // (a plain success closes by itself after a few seconds; the pointer over it or the keyboard in it holds it: exportdone.js)
      // (it can't close by itself before the export has finished: the file in place, nothing temporary left)
      const closer = new CloseTimer({ reduced: matchMedia("(prefers-reduced-motion: reduce)").matches,
        onFade: () => dlg.classList.add("fading"), onUnfade: () => dlg.classList.remove("fading"), onClose: () => { if (finished) close(result); } }).bind(dlg);
      const close = (value) => { closer.stop(); if (!dlg.isConnected) return; dlg.close(); dlg.remove(); this.view.focus(); resolve(value); };
      const cancel = async () => {
        if (finished) return close(result);
        if (cancelling) return;
        cancelling = true;
        step.textContent = "Cancelling…";
        buttons.querySelector(".export-cancel").disabled = true;
        await call("export_cancel", job.job).catch(() => {});
      };
      buttons.querySelector(".export-cancel").onclick = cancel;
      dlg.addEventListener("cancel", (e) => { e.preventDefault(); cancel(); });   // (Escape)
      const show = (f) => {
        const pct = Math.max(0, Math.min(100, Math.round(f * 100)));
        fill.style.width = `${pct}%`;
        bar.setAttribute("aria-valuenow", String(pct));
        return pct;
      };
      const tick = async () => {
        let st;
        try { st = await call("export_status", job.job); } catch (e) { st = { done: true, error: e.message }; }
        if (!st.done) {
          const pct = show(Math.min(0.99, st.fraction || 0));   // (100% only when it's finished)
          if (!cancelling) step.textContent = `${st.step || "Working"}… ${pct}%`;
          setTimeout(tick, 150);
          return;
        }
        finished = true;
        if (st.cancelled) {
          close(null);
          this.flash(`Export cancelled: ${file} wasn't written`);
          return;
        }
        if (st.error) {
          dlg.classList.add("failed");
          dlg.querySelector("h2").textContent = `Couldn't export the ${what}`;
          step.textContent = st.error;
          buttons.innerHTML = '<button class="primary">OK</button>';
          buttons.querySelector("button").onclick = () => close(null);
          buttons.querySelector("button").focus();
          return;
        }
        // Done: the panel becomes the "Exported" message. Closes by itself unless it has something to
        // read (exportdone.js: a warning, a fallback, the package's summary) or Settings says not to
        result = st.result;
        show(1);
        dlg.classList.add("done");
        dlg.querySelector("h2").textContent = kind === "package" ? "Made the submission package" : kind === "languagetool" ? "LanguageTool is ready" : kind === "wordnet" ? "The thesaurus is ready" : `Exported the ${what}`;
        dlg.querySelector(".export-file").textContent = result.path;
        const notes = exportNotes(kind, result, this.journal());
        // (the export check switched off: how many references it printed unverified, said: refaudit.js gate)
        if (this.refAudit?.offLine && kind !== "languagetool" && kind !== "wordnet") notes.unshift({ level: "warning", text: this.refAudit.offLine });
        const auto = closesByItself({ notes, prefs: this.prefs });
        const saved = auto && result.path && kind !== "languagetool" && kind !== "wordnet";
        dlg.classList.toggle("closes", auto);
        step.textContent = "Done";
        if (saved) step.innerHTML = `Saved ${esc(baseName(result.path))} · <a href="#" class="export-reveal">${SHOW_IN}</a>`;
        dlg.querySelector(".export-notes").innerHTML = notes.map((n) => `<p class="${n.level}">${esc(n.text)}</p>`).join("");
        buttons.innerHTML = kind === "languagetool" ? '<button class="primary export-ok">Check Now</button>' : kind === "wordnet" || saved ? '<button class="primary export-ok">OK</button>'
          : `<button class="export-reveal">${SHOW_IN}</button>` + '<button class="primary export-ok">OK</button>';
        const reveal = dlg.querySelector(".export-reveal");
        if (reveal) reveal.onclick = (e) => { e.preventDefault(); call("reveal", result.path); close(result); };
        buttons.querySelector(".export-ok").onclick = () => close(result);
        if (!auto) { buttons.querySelector(".export-ok").focus(); return; }
        // (focus on the panel itself, so Return or Escape still closes it, and the countdown starts)
        dlg.tabIndex = -1;
        dlg.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target === dlg) { e.preventDefault(); close(result); } });
        dlg.focus();
        closer.begin();
      };
      setTimeout(tick, 80);
    });
  }

  // ---------------------------------------------------------------------------------------
  // 10. Status bar, ribbon and menus
  setStatus(key, text, error = false) {
    this.statusParts = this.statusParts || {};
    this.statusParts[key] = { text, error };
    this.updateStatus();
  }

  flash(text, ms = 3000) {
    this.setStatus("flash", text);
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => this.setStatus("flash", ""), ms);
  }

  // How citations count (Review ▸ Word Count's switch, Count Citations as Words): without, as
  // journals mostly count (prose's citations count as nothing, typed ones are left out too), or with,
  // each as the words it shows (wordcount.js countParts)
  // (nums: the document's numbers, for what its figure and table references print: "Fig. 2b")
  countHow() {
    return { citations: this.prefs.wordCountCitations === true, citeText: (node) => this.citeShown(node), nums: labels.nums };
  }

  // How the main text is counted: the journal's rules (whether its abstract, Methods and figure
  // legends count in it), with Methods as this document's switch in Word Count says, where it's been
  // set (settings.countMethods); a journal that doesn't say leaves Methods out (wordcount.js methodsInMain)
  countRules(data = this.journal().word_limits) {
    const rules = { ...((data && data.count) || {}) };
    if (typeof this.settings.countMethods === "boolean") rules.methods = this.settings.countMethods;
    return rules;
  }

  // The words a citation shows: a number's one ("[1–3]"); an author-year citation's own words
  citeShown(node) {
    const keys = node.attrs.keys || [];
    // (a numbered citation in a form: the names it shows too, citeforms.js)
    if (labels.citeMode !== "author-date") return citeWords(node.attrs, (k) => this.references.find((r) => r.id === k));
    const html = labels.citeText && labels.citeText.get(citeTextKey(node.attrs));
    return html ? html.replace(/<[^>]+>/g, " ") : this.citeFallback(keys);
  }

  // Every part's count, citations counted as the switch says (and the journal's rules for its main text)
  countsNow(doc, how = this.countHow()) {
    return countParts(doc, this.meta, this.countRules(), how);
  }

  // The parts' counts against the journal's limits (or the document's own): {counts, limits, over}
  limitCheck(doc, counts = null) {
    const data = this.journal().word_limits;
    const own = this.settings.limits || {};
    const extra = structureLimits(this.journal().structure);
    if (!data && !Object.keys(own).length && !Object.keys(extra).length) return { counts: counts || null, limits: {}, over: [] };
    counts = counts || this.countsNow(doc);
    const limits = limitsFor(data, own, extra);
    return { counts, limits, over: overLimits(counts, limits) };
  }

  // The limits as they stand for this journal and document (limitsFor's), without counting: the
  // title's badge and the status bar's title and heading counts (titlecount.js)
  countLimits() {
    const data = this.journal().word_limits;
    const own = this.settings.limits || {};
    const key = `${this.settings.journal}|${JSON.stringify(own)}`;
    if (!this.countLimitsMemo || this.countLimitsMemo.key !== key || this.countLimitsMemo.data !== data) {
      this.countLimitsMemo = { key, data, limits: limitsFor(data, own, structureLimits(this.journal().structure)) };
    }
    return this.countLimitsMemo.limits;
  }

  // Review ▸ Word Count (or the count in the status bar): each part beside its limit, the limits
  // editable for this document, how the journal counts, and where its limits come from
  async wordCountDialog() {
    const j = this.journal();
    const data = j.word_limits || null;
    const own = { ...(this.settings.limits || {}) };
    let rules = this.countRules(data);
    // (Methods in the main text: the journal's way, or this document's own, its switch below)
    const journalMethods = methodsInMain((data && data.count) || {});
    let withMethods = methodsInMain(rules);
    // (both counts: without citations, as journals mostly count, and with them, each as the words
    // it shows; the switch says which counts against the limits, here and in the status bar; counted
    // again when the Methods switch changes)
    const doc = this.view.state.doc;
    let both;
    const recount = () => { both = { off: countParts(doc, this.meta, rules, { ...this.countHow(), citations: false }), on: countParts(doc, this.meta, rules, { ...this.countHow(), citations: true }) }; };
    recount();
    let withCites = this.prefs.wordCountCitations === true;
    const c = both.off;
    const journalLimits = limitsFor(data, {}, structureLimits(j.structure));
    const fmt = (n) => Number(n).toLocaleString();
    const summaryName = (data && data.summary_name) || c.summaryName || "Short summary";
    const label = { title: "Title", title_words: "Title", summary: summaryName, legend: c.legendName ? `Longest figure legend (${c.legendName})` : "Longest figure legend",
      methods: c.methodsName || "Methods" };
    const unit = { title: "characters", title_words: "words", display: "items", figures: "", tables: "", references: "", keywords: "" };
    const rows = PARTS.filter(([part, , key]) => journalLimits[key] || own[key] != null
      || ["abstract", "main", "references"].includes(part) || (part === "summary" && c.summary) || (part === "methods" && c.methods)
      || (part === "legend" && c.legends.length) || (part === "display" && c.display));
    const row = ([part, name, key]) => {
      const jl = journalLimits[key];
      const mine = key in own;
      const value = mine ? own[key] : (jl ? jl.value : "");
      const tag = mine ? `<span class="wc-tag mine" title="Set for this document">yours</span>`
        : jl && jl.from === "unconfirmed" ? `<span class="wc-tag unconfirmed" title="From search excerpts of the journal's page, which couldn't be read: check it there">≈ not confirmed</span>` : "";
      const u = unit[part] ?? "words";
      // (words: without citations and with them; characters and items: the same either way)
      const counts = u === "words"
        ? `<td class="wc-n wc-off">${fmt(both.off[part])}</td><td class="wc-n wc-on">${fmt(both.on[part])}</td>`
        : `<td class="wc-n wc-both" colspan="2">${fmt(both.off[part])}${u ? ` <span class="wc-unit">${u}</span>` : ""}</td>`;
      // (characters, with spaces and without, for the count the switch chooses: paint)
      const ch = part !== "title_words" && both.off.chars[part];
      const chars = ch ? `<td class="wc-n wc-ch" data-kind="spaces"></td><td class="wc-n wc-ch" data-kind="nospaces"></td>` : '<td class="wc-ch"></td><td class="wc-ch"></td>';
      return `<tr data-key="${key}" data-part="${part}" data-unit="${u}" data-journal="${jl ? jl.value : ""}"><td>${esc(label[part] || name)}</td>${counts}${chars}`
        + `<td><input class="wc-limit" type="number" min="0" step="1" value="${esc(String(value))}" placeholder="none"> ${tag}</td><td class="wc-status"></td></tr>`;
    };
    const howText = () => {
      const parts = [];
      if (!rules.abstract) parts.push("without the abstract"); else parts.push("with the abstract");
      parts.push(withMethods ? "with Methods" : "without Methods");
      parts.push(rules.legends ? "with figure legends and table captions" : "without figure legends or tables");
      return `Main text here: from the first heading to the end, ${parts.join(", ")}, and without the references or back matter (Acknowledgements, Data availability and the like). `
        + "Without citations, neither the citations prose put in nor those typed as text (“(Smith et al., 2020)”, “[1–3]”) count; with them, each counts as the words it shows. "
        + "A word is a run of characters between spaces: “25°C” and “A–Ci” are one word each, and a figure reference counts as it prints (“Fig. 1a,b” is two).";
    };
    const says = data && data.count && typeof data.count.methods === "boolean" ? (data.count.methods ? "counts them" : "doesn't count them") : "doesn't say: left out unless this is ticked";
    const unconfirmedSrc = data && data.unverified && data.unverified.source;
    const body = document.createElement("div");
    body.className = "wordcount";
    body.innerHTML = `<p class="wc-total">${fmt(both.off.total)} words in the whole document without citations, ${fmt(both.on.total)} with them; <span class="wc-total-ch"></span>${data ? ` · ${esc(j.name)}, ${esc(data.article_type || "research article")}` : ""}</p>
      <label class="check wc-switch"><input type="checkbox" class="wc-cites" ${withCites ? "checked" : ""}> Count citations as words <span class="note">(as some journals do: the limits and the status bar use that count)</span></label>
      ${c.methodsName ? `<label class="check wc-switch"><input type="checkbox" class="wc-methods" ${withMethods ? "checked" : ""}> Count ${esc(c.methodsName)} in the main text <span class="note">(this document only; ${esc(j.name)} ${esc(says)})</span></label>` : ""}
      <table class="wc-table"><thead><tr><th>Part</th><th class="wc-off">Without citations</th><th class="wc-on">With citations</th><th class="wc-ch">Characters</th><th class="wc-ch">Without spaces</th><th>Limit</th><th></th></tr></thead><tbody>${rows.map(row).join("")}</tbody></table>
      <p class="hint wc-how">${esc(howText())}</p>
      ${data && data.counts ? `<p class="hint"><b>How ${esc(j.name)} counts:</b> ${esc(data.counts)}</p>` : ""}
      ${data ? `<p class="hint">${data.source ? `Limits from <a href="#" class="wc-src" data-url="${esc(data.source)}">the journal's guide</a>` : "The journal's guide couldn't be read"}, checked ${esc(data.checked || "")}.
        ${unconfirmedSrc ? `≈ not confirmed: from search excerpts of <a href="#" class="wc-src" data-url="${esc(unconfirmedSrc)}">this page</a>, which couldn't be read: check it there.` : ""} Change any limit for this document (an editor's instruction, another article type).</p>`
        : `<p class="hint">${esc(j.name)} has no limits in prose. Type any you have to keep to: they're kept with this document.</p>`}`;
    // Each row against its limit, with the count the switch chooses (again as the switch or a limit changes)
    const paint = () => {
      body.querySelector(".wc-table").classList.toggle("with-cites", withCites);
      const now = withCites ? both.on : both.off;
      // (the counts themselves: the main text's changes with the Methods switch)
      for (const tr of body.querySelectorAll("tr[data-part]")) {
        const part = tr.dataset.part, u = tr.dataset.unit;
        const off = tr.querySelector(".wc-off"), on = tr.querySelector(".wc-on"), one = tr.querySelector(".wc-both");
        if (off) off.textContent = fmt(both.off[part]);
        if (on) on.textContent = fmt(both.on[part]);
        if (one) one.innerHTML = `${fmt(both.off[part])}${u ? ` <span class="wc-unit">${esc(u)}</span>` : ""}`;
      }
      body.querySelector(".wc-how").textContent = howText();
      for (const td of body.querySelectorAll("td.wc-ch[data-kind]")) td.textContent = fmt(now.chars[td.closest("tr").dataset.part][td.dataset.kind]);
      body.querySelector(".wc-total-ch").textContent = `${fmt(now.chars.total.spaces)} characters with spaces, ${fmt(now.chars.total.nospaces)} without (${withCites ? "with" : "without"} citations)`;
      for (const tr of body.querySelectorAll("tr[data-key]")) {
        const n = (withCites ? both.on : both.off)[tr.dataset.part];
        const v = tr.querySelector(".wc-limit").value.trim();
        const lim = v === "" ? null : Number(v);
        tr.querySelector(".wc-status").innerHTML = lim == null ? "" : n > lim ? `<span class="wc-over">${fmt(n - lim)} over</span>`
          : n >= lim * 0.9 ? `<span class="wc-near">${fmt(lim - n)} left</span>` : '<span class="wc-ok">✓</span>';
      }
    };
    paint();
    body.querySelector(".wc-cites").onchange = (e) => { withCites = e.target.checked; paint(); };
    // (shown where the document has a Methods section: without one it would change nothing)
    if (body.querySelector(".wc-methods")) body.querySelector(".wc-methods").onchange = (e) => { withMethods = e.target.checked; rules = { ...rules, methods: withMethods }; recount(); paint(); };
    for (const input of body.querySelectorAll(".wc-limit")) input.oninput = paint;
    const reads = waits(this, "settings");   // (writing together: the limits are the document's, whoever started's to set)
    partToRead(body, ".wc-limit, .wc-methods", reads);
    for (const a of body.querySelectorAll(".wc-src")) a.onclick = (e) => { e.preventDefault(); call("open_url", a.dataset.url); };
    const choice = await openDialog({ title: "Word Count", body, width: 820,
      buttons: [...(reads ? [] : [{ label: "Use the Journal's Limits", value: "reset" }]), { label: "Cancel", value: false }, { label: "OK", value: true, primary: true }] });
    if (!choice) return;
    // (the switch: kept for every document, as Word keeps its own)
    if (withCites !== (this.prefs.wordCountCitations === true)) {
      try { this.prefs = await call("prefs_set", { wordCountCitations: withCites }); } catch { this.prefs = { ...this.prefs, wordCountCitations: withCites }; }
    }
    if (reads) { this.wcDoc = null; this.updateStatus(); return; }
    const next = {};
    if (choice !== "reset") {
      for (const tr of body.querySelectorAll("tr[data-key]")) {
        const v = tr.querySelector(".wc-limit").value.trim();
        const journal = tr.dataset.journal;
        if (v !== "" && v !== journal) next[tr.dataset.key] = Number(v);
        else if (v === "" && journal !== "") next[tr.dataset.key] = "";   // (no limit, for this document)
      }
    }
    const before = JSON.stringify([this.settings.limits || {}, this.settings.countMethods ?? null]);
    this.settings.limits = Object.keys(next).length ? next : null;
    // (the Methods switch: kept with this document where it differs from the journal's way; Use the
    // Journal's Limits puts the journal's way back too)
    this.settings.countMethods = choice === "reset" || withMethods === journalMethods ? null : withMethods;
    if (JSON.stringify([this.settings.limits || {}, this.settings.countMethods ?? null]) !== before) this.markDirty();
    this.wcDoc = null;
    this.updateStatus();
    if (this.checkPane && this.checkPane.visible) this.checkPane.soon();
  }

  // (what the status bar's count was made for: counted again when it changes)
  countKey() { return `${this.prefs.wordCountCitations}|${this.settings.journal}|${this.settings.countMethods ?? ""}|${shownVersion() ?? ""}`; }

  wordCount(doc) {
    let words = 0;
    doc.descendants((n) => {
      if (n.marks.some((m) => m.type.name === "leftout")) return false;   // (left out: leaveout.js)
      if (n.isText && !n.marks.some((m) => m.type.name === "deletion")) words += (n.text.match(/\S+/g) || []).length;
      return true;
    });
    return words;
  }

  updateStatus() {
    if (!this.view) return;
    const st = this.view.state;
    // The page in view (as Word shows it): the text at the top of the window. Finding it means
    // asking the browser where the text is, which makes it lay the page out there and then: far too
    // slow to do after every keystroke. So it's found a moment after the typing or scrolling stops
    // (pageSoon), and until then the status bar shows the page it last found.
    const page = this.viewPage || pageAt(st, st.selection.from);
    this.pageSoon();
    const parts = [];
    parts.push(`<span>Page ${page} of ${this.pageCount || "…"}</span>`);
    // The word count: the part the cursor is in (a Heading 1's section, the abstract, a legend…), as
    // Word Count counts it (citations counted as its switch says), a button for the count by part
    // against the journal's limits, and how many parts are over
    // (counted once the typing has paused, not while it goes on: counting reads the whole document)
    // (the wait starts again only when the text changes: the status bar is also redrawn for the cursor,
    // the pages and the window, and those mustn't keep putting the count off)
    // (and when the journal changes: its limits and its way of counting the main text)
    const how = this.countKey();
    if ((st.doc !== this.wcDoc || this.wcHow !== how) && !(this.wcTimer && this.wcFor === st.doc && this.wcForHow === how)) {
      clearTimeout(this.wcTimer);
      this.wcFor = st.doc;
      this.wcForHow = how;
      this.wcTimer = setTimeout(() => {
        this.wcTimer = null;
        const doc = this.view.state.doc;
        // (each block read again only when it changed: the one typed in; sectioncount.js)
        const how = this.countHow();
        // (and what references print: how many figures and tables there are, and the journal's label for them)
        const refs = `${this.settings.journal}|${["fig", "tbl", "eq", "sfig", "stbl", "efig", "etbl"].map((k) => (labels.nums && labels.nums[k] ? labels.nums[k].size : "")).join(",")}`;
        if (!this.wcCache || this.wcCache.key !== how.citations || this.wcCache.cites !== labels.citeText || this.wcCache.refs !== refs) this.wcCache = { key: how.citations, cites: labels.citeText, refs, map: new WeakMap() };
        const counts = this.countsNow(doc, { ...how, cache: this.wcCache.map });
        this.wc = counts.main;
        this.wcTotal = counts.total;
        this.wcCounts = counts;
        const check = this.limitCheck(doc, counts);
        this.wcOver = check.over;
        this.wcLimits = check.limits;
        this.wcDoc = doc;
        this.wcHow = this.countKey();
        this.updateStatus();
      }, this.wc == null ? 0 : 700);
    }
    const over = this.wcOver || [];
    const withCites = this.prefs.wordCountCitations === true;
    // (with text selected: its words of the whole document's, as Word's status bar shows them)
    const footnote = st.selection.node && st.selection.node.type === N.footnote;   // (its own small editor open)
    const picked = st.selection.empty || footnote ? null : this.selectionWords(st);
    const overTitle = over.length ? `Over ${esc(this.journal().name)}'s limit: ${esc(over.map((o) => o.label.toLowerCase()).join(", "))}. ` : "";
    const citesNote = withCites ? "citations counted as words" : "without citations";
    if (picked != null) {
      parts.push(`<button class="status-words selection${over.length ? " over" : ""}" data-tip-name="Word Count" title="${overTitle}The selected words, of the whole document's, and their characters with spaces, ${citesNote} (Review ▸ Word Count: each part against the journal's limits, characters with and without spaces)">`
        + `${picked.words.toLocaleString()} of ${this.wcTotal == null ? "…" : this.wcTotal.toLocaleString()} words${charsText(picked.chars)}${over.length ? ` · ${over.length} over limit` : ""}</button>`);
    } else {
      // (with nothing selected: the part the cursor is in, against its limit, from the last count: sectioncount.js)
      const data = this.journal().word_limits;
      const limits = this.countLimits();
      // (the title's badge redrawn when its limits change without an edit: another journal, Word Count's own limits)
      if (limits !== this.badgeLimits) {
        this.badgeLimits = limits;
        queueMicrotask(() => { if (this.view && this.view.state.selection.$head.parent.type === N.title) this.view.dispatch(this.view.state.tr.setMeta(titleCountKey, true).setMeta("addToHistory", false)); });
      }
      const label = sectionLabel(sectionAt(st.doc, st.selection), this.wcCounts || null, limits,
        { doc: st.doc, rules: this.countRules(data), journal: this.journal().name, nums: labels.nums, how: this.countHow(), over });
      parts.push(`<button class="status-words${over.length || label.over ? " over" : ""}" data-tip-name="Word Count" title="${overTitle}`
        + `The words and characters (with spaces) in the part of the document the cursor is in, ${citesNote} (Review ▸ Word Count: each part against the journal's limits, characters with and without spaces)">`
        + `${esc(label.text)}</button>`);
    }
    const on = isSuggestChangesEnabled(st);
    parts.push(`<button class="status-track ${on ? "on" : ""}" title="Track Changes (${keyLabel("⇧⌘E")})" data-tip-name="Track Changes" data-tip-desc="${esc(this.together.trackSays(on) || `Turn it ${on ? "off" : "on"}`)}">Track Changes: ${on ? "On" : "Off"}${inSession(this) ? '<span class="track-both">, for both</span>' : ""}</button>`);
    parts.push(versions.statusButton(this));   // (the version shown, for a document with versions: versions.js)
    // (History: the draft that's open, when it isn't the document's first; a click opens History)
    if (this.historyDraft) parts.push(`<button class="status-draft" data-tip-name="History" title="The draft of this document that's open, from History (File ▸ History…)">Draft: ${esc(this.historyDraft.name)}</button>`);
    parts.push(`<button class="status-journal" title="Change the journal (Format ▸ Journal…)" data-tip-name="Journal">${esc(this.journal().name)}</button>`);
    // (whose font the text is in: the journal's or his own; a click opens Font for Whole Document)
    const fu = fontInUse(this.journal(), this.settings);
    parts.push(`<button class="status-font${fu.who === "document" ? " own" : ""}" data-tip-name="Font for Whole Document" title="${esc(this.fontStory().html.replace(/<[^>]+>/g, ""))} Click to change it (Format ▸ Font for Whole Document…)">`
      + `${esc(fontWords(fu))} · ${fu.who === "document" ? "your font" : `${esc(this.journal().name)}’s`}</button>`);
    if (this.settings.submission) parts.push("<span>Submission version</span>");
    // (a note gives way to the zoom on a narrow bar: cut short with "…", the whole of it on hover)
    for (const v of Object.values(this.statusParts || {})) if (v.text) parts.push(`<span class="status-note${v.error ? " error" : ""}" title="${esc(v.text)}">${esc(v.text)}</span>`);
    const html = parts.join("");
    if (html !== this.lastStatus) {
      // (the zoom's own part, made once: zoomBar)
      if (!this.el.statusText) {
        this.el.statusText = document.createElement("span");
        this.el.statusText.className = "status-parts";
        this.el.historyNotices = document.createElement("span");   // (History's notices: showHistoryNotice)
        this.el.historyNotices.className = "status-history";
        this.el.workHost = document.createElement("span");   // (progress of work that takes a while: addfigs.js)
        this.el.workHost.className = "status-work";
        this.el.sharedHost = document.createElement("span");   // (who else has it open, and their saves: sharing.js)
        this.el.sharedHost.className = "status-shared";
        this.el.sharedHost.setAttribute("aria-live", "polite");
        this.el.status.replaceChildren(...[this.el.statusText, this.el.sharedHost, this.el.workHost, this.el.historyNotices, this.updates && this.updates.chip, this.zoomBar()].filter(Boolean));
      }
      // (drawn again in place: the button under the pointer stays the same one, so its callout goes as
      // any button's does; one made out of date taken away: statusparts.js)
      const { stale } = patchStatusParts(this.el.statusText, html);
      if (stale) this.tips?.hide();
      this.lastStatus = html;
      this.el.status.querySelector(".status-track").onclick = () => this.run("trackToggle");
      this.el.status.querySelector(".status-journal").onclick = () => this.run("journal");
      this.el.status.querySelector(".status-font").onclick = () => this.run("wholeFont");
      this.el.status.querySelector(".status-words").onclick = () => this.run("wordCount");
      versions.bindStatus(this, this.el.status);
      const draft = this.el.status.querySelector(".status-draft");
      if (draft) draft.onclick = () => this.run("history");
    }
    // (the pane's page: in Pages Beside the cursor's, or the text's top after scrolling, beside.js; a
    // followed reference's page kept while its place is marked there and the cursor stays: panes.js holding)
    if (this.beside) this.beside.follow(page); else if (!this.preview.holding(st.selection)) this.preview.highlight(page);
  }

  // The words in the selection (the status bar's "X of Y words"), counted as Word Count counts
  // (wordcount.js countRange), kept for the same text and selection. The status bar is redrawn on
  // every move of the cursor, so a long selection (dragged or ⇧-arrowed down a long document) is
  // counted a moment after it stops growing; until then the last count is shown
  selectionWords(st) {
    const ranges = st.selection.ranges.map((r) => ({ from: r.$from.pos, to: r.$to.pos }));
    const how = this.prefs.wordCountCitations === true;
    const key = `${how}|${ranges.map((r) => `${r.from}-${r.to}`).join(",")}`;
    if (this.selWc && this.selWc.doc === st.doc && this.selWc.key === key) return this.selWc.n;
    const count = () => ({ doc: st.doc, key, n: countRangeFull(st.doc, ranges, this.countHow()) });
    const size = ranges.reduce((a, r) => a + r.to - r.from, 0);
    clearTimeout(this.selWcTimer);
    if (size < 20000) { this.selWc = count(); return this.selWc.n; }
    this.selWcTimer = setTimeout(() => {
      if (!this.view || this.view.state.doc !== st.doc || this.view.state.selection.empty) return;
      this.selWc = count();
      this.updateStatus();
    }, 150);
    return this.selWc && this.selWc.n != null ? this.selWc.n : null;
  }

  // The page at the top of the window, found once things have been still for a moment (see updateStatus)
  pageSoon() {
    clearTimeout(this.pageTimer);
    this.pageTimer = setTimeout(() => {
      if (!this.view) return;
      const st = this.view.state;
      let page;
      const j = this.jumpedTo;
      if (j && Math.abs(this.scroller.scrollTop - j.top) < 2) {
        page = j.page;   // (just jumped there from the pages: jumpTo)
      } else {
        this.jumpedTo = null;
        try {
          const r = this.scroller.getBoundingClientRect();
          const x = this.view.dom.getBoundingClientRect().left + 120, y = r.top + Math.min(160, r.height / 3);
          const hit = this.view.posAtCoords({ left: x, top: y });
          const mid = this.view.dom.getBoundingClientRect(), bx = mid.left + mid.width / 2;
          page = bandPageAt(bx, y) ?? pageAt(st, hit ? hit.pos : st.selection.from);   // (on a moved figure's band: the page it prints on)
        } catch { page = pageAt(st, st.selection.from); }
      }
      if (page !== this.viewPage) {
        this.viewPage = page;
        this.updateStatus();
      }
    }, 250);
  }

  ribbonTabs() {
    const st = () => this.view.state;
    const R = (label, icon, action, extra = {}) => ({ label, icon, action, run: () => this.run(action), ...extra });
    // (a figure's or table's part: numbered with the main text's, the supplementary ones or Extended
    // Data, else as its heading says; not in a dissertation, numbered by chapter)
    const numberedAs = (what) => ({ name: "Numbered As", rows: [[{ type: "select", width: "220px",
      title: `Which ${what}s this ${what} is numbered with: the main text's, the supplementary ones, or Extended Data where the journal has them. Automatic: as the heading it's under says (“Supplementary Figures”, “Extended Data”…)`,
      options: (s) => this.partOptions(s), value: (s) => this.partValue(s), change: (v) => { const at = movableAt(this.view.state); if (at) this.setItemPart(at.pos, v); },
      shown: () => !this.journal().thesis }]] });
    // (its legend's label: the journal's, words of its own, or none: legendlabels.js)
    const legendLabel = (what) => ({ name: "Legend Label", rows: [[{ type: "select", width: "200px",
      title: `The label at the start of this ${what}'s legend (“Fig. 1 |”): the journal's (Automatic), words of your own, or none. Printed as set; references to it still say the journal's`,
      options: (s) => this.labelOptions(s), value: (s) => this.labelValue(s), change: (v) => this.changeItemLabel(v) }]] });
    // (a table linked to R's file keeps its rows and columns: datalinks.js)
    const unlocked = (s) => !cmd.tableAt(s)?.node.attrs.source;
    const mark = (name) => (state) => cmd.markActive(state, schema.marks[name]);
    // (the figure the Picture tab acts on; a crop of nothing at all)
    const fig = (s) => { const p = selectedFigure(s); return p == null ? null : s.doc.nodeAt(p); };
    const uncropped = (n) => !!n && !n.attrs.autocrop && !(n.attrs.cropTop || n.attrs.cropBottom || n.attrs.cropLeft || n.attrs.cropRight);
    return this.withMenuKeys([
      { id: "home", name: "Home", groups: [
        // (File ▸ Save, Save As… and Save Checkpoint…, the last only while History is on: historyChanged
        // shows or hides it as Settings ▸ History is switched)
        { name: "File", items: [R("Save", "save", "save", { id: "save", title: "Save the document to its file (the first time, choose where)" }),
          R("Save As", "saveAs", "saveAs", { id: "saveAs", title: "Save a copy under another name or in another folder, and go on in that copy" }),
          R("Checkpoint", "checkpoint", "saveCheckpoint", { id: "saveCheckpoint", shown: () => this.historyOn(),
            title: "Save Checkpoint: save, and keep the document as it is now in its History, with a note (File ▸ History…)" })] },
        { name: "Font", small: true, rows: [
          [{ type: "select", title: "Font", width: "150px", options: (s) => this.fontOptions(s), value: (s) => this.currentText(s, "font"), change: (v) => this.chooseFont(v) },
           { type: "select", title: "Font size", width: "58px", options: (s) => this.sizeOptions(s), value: (s) => String(this.currentText(s, "size")), change: (v) => this.chooseSize(v) },
           { type: "select", title: "Change Case", keys: "⇧F3", width: "52px", options: () => [{ value: "", label: "Aa" }, ...CASES.map(([k, label]) => ({ value: k, label }))],
             value: () => "", change: (v) => { if (v) this.run(`case_${v}`); } }],
          [R("Bold", "bold", "bold", { keys: "⌘B", active: mark("strong") }), R("Italic", "italic", "italic", { keys: "⌘I", active: mark("em") }),
           R("Underline", "underline", "underline", { keys: "⌘U", active: mark("underline") }), R("Strikethrough", "strike", "strike", { keys: "⇧⌘X", active: mark("strikeout") }),
           R("Superscript", "superscript", "superscript", { keys: "⇧⌘+", active: mark("superscript") }), R("Subscript", "subscript", "subscript", { keys: "⌘=", active: mark("subscript") }),
           { type: "color", icon: "highlight", title: "Text Highlight Color", palette: "highlight", run: () => this.run("highlight"),
             pick: (v) => this.applyHighlight(v), bar: () => `#${HIGHLIGHT_HEX[this.lastHighlight || "yellow"]}` },
           { type: "color", icon: "fontColor", title: "Font Color", palette: "color", run: () => this.run("fontColor"),
             pick: (v) => this.applyFontColor(v), bar: () => `#${this.lastFontColor || "C00000"}` },
           R("Clear Formatting", "clear", "clearFormatting", { keys: "⌃Space", title: "Back to the paragraph’s own look; highlights stay" }),
           R("Format Painter", "brush", "formatPainter", { id: "painter", title: "Format Painter: click, then select text (or click a paragraph) to give it this formatting. Double-click to paint several; Esc stops. ⇧⌘C / ⇧⌘V copy and paste formatting",
             active: () => !!this.painter, dblclick: () => { this.stopPainter(); this.formatPainter(true); } })]] },
        { name: "Paragraph", small: true, items: [
          R("Bullets", "bullets", "bullets", { keys: "⇧⌘L" }), R("Numbering", "numbers", "numbers"),
          R("Decrease Indent", "outdent", "outdent"), R("Increase Indent", "indent", "indent"),
          R("Align Left", "alignLeft", "alignLeft", { keys: "⌘L", title: `Align Left (${keyLabel("⌘L")}; in a figure legend, ${keyLabel("⌘L")} puts in the next panel label)`, active: (s) => cmd.currentAlign(s, this.documentAlign()) === "left" }),
          R("Center", "alignCenter", "alignCenter", { keys: "⌘E", active: (s) => cmd.currentAlign(s, this.documentAlign()) === "center" }),
          R("Align Right", "alignRight", "alignRight", { keys: "⌘R", active: (s) => cmd.currentAlign(s, this.documentAlign()) === "right" }),
          R("Justify", "alignJustify", "alignJustify", { keys: "⌘J", active: (s) => cmd.currentAlign(s, this.documentAlign()) === "justify" }),
          // (Leave Out: leaveout.js; lit on text that's left out, where it puts it back)
          R("Leave Out", "leaveOut", "leaveOut", { keys: "⌘/", title: "Leave out the paragraph (or the selection): it stays in your document, in grey, but doesn't print, export or count. Again to put it back",
            active: (s) => leaveOutState(s) === "out" })] },
        { name: "Styles", items: [{ type: "gallery", styles: cmd.styles.map((s) => ({ ...s, keys: { normal: "⇧⌘N", h1: "⌥⌘1", h2: "⌥⌘2", h3: "⌥⌘3" }[s.id] })),
          run: (s) => { s.run(st(), this.view.dispatch); this.view.focus(); }, current: (state) => cmd.currentStyle(state), look: () => this.galleryLooks() }] },
      ] },
      { id: "insert", name: "Insert", groups: [
        { name: "Figures", items: [R("Picture", "picture", "insertPicture"), R("Table", "table", "insertTable")] },
        { name: "Maths", items: [R("Equation", "equation", "insertEquation", { keys: "⌃=" }), R("Numbered Equation", "equationBlock", "insertEquationBlock")] },
        { name: "Text", items: [R("Footnote", "footnote", "insertFootnote", { keys: "⌥⌘F" }), R("Link", "link", "insertLink", { keys: "⌘K" }), R("Abstract", "abstract", "insertAbstract"),
          R("Code Box", "codeBox", "insertCodeBox", { title: "Command-line text as typed, in a monospaced box (or type ``` and a space). The paragraphs selected become one" }),
          R("Symbol", "symbol", "insertSymbol", { title: "µ ° ± × → and Greek letters" })] },
        { name: "Pages", items: [R("Page Break", "pagebreak", "insertPageBreak", { keys: "⌘↩" }), R("Landscape Pages", "landscape", "insertLandscape")] },
        { name: "Letter", items: [R("Suggested Reviewers", "reviewers", "letterReviewers", { title: "Who to suggest as reviewers and who to exclude: in the letter where the journal takes them there", shown: () => !!this.journal().letter })] },
        { name: "Thesis", items: [R("Chapter from Paper", "chapter", "insertPaperChapter", { title: "A chapter that is one of your papers (its prose document): read-only here, made again whenever the paper is saved, with a note on where it was published, its abstract, statements and supplement as an appendix", shown: () => !!this.journal().thesis })] },
        { name: "Linked to R", items: [R("Table from File", "linkedTable", "insertLinkedTable", { title: "A table from a CSV, TSV or Excel file R writes: when R writes it again, the table follows (tracked, with Track Changes on)" }),
          R("Value from File", "linkedValue", "insertLinkedValue", { title: "A number from a values file R writes (a name and a number per row): it follows the file" })] },
        { name: "Supplement", items: [R("Supplementary Information", "supplement", "insertSupplement", { title: "The supplement at the end: its figures, tables and notes numbered S1, S2… as the journal names them, exported as a file of its own", active: (s) => !!supplementOf(s.doc) }),
          R("Data File", "dataFile", "insertDataFile", { title: "A supplementary data file (a spreadsheet, a zip) with its title and legend" })] },
      ] },
      { id: "layout", name: "Layout", groups: [
        { name: "Theme", rows: [[{ type: "select", title: "The General template's look: its fonts and heading colour", width: "130px",
          options: () => Object.entries(DOC_THEMES).map(([k, t]) => [k, t.name]), value: () => this.settings.docTheme || "classic", change: (v) => this.setDocTheme(v),
          enabled: () => !waits(this, "settings"), disabledTitle: () => waits(this, "settings"), shown: () => this.journal().key === "general" }]] },
        { name: "Journal", rows: [
          [{ type: "select", title: "Journal template", width: "230px", options: () => this.journalOptions({ away: true }), value: () => this.settings.journal, change: (v) => this.changeJournal(v),
            enabled: () => !waits(this, "settings"), disabledTitle: () => waits(this, "settings") }],
          [R("Submission Version", "submission", "toggleSubmission", { title: "Line numbers and double spacing, for submission", active: () => this.settings.submission })]] },
        { name: "Fonts", items: [R("Fonts", null, "wholeFont", { glyph: "Aa",
          title: "Font for Whole Document: one font and size for all the text (body, headings, title, legends) in the pages, PDF and Word file, or the journal’s again. Lit when your own font is in use",
          active: () => fontInUse(this.journal(), this.settings).who === "document" })] },
        { name: "Text", items: [R("Justify Text", "alignJustify", "toggleJustify", {
          title: "The document's text justified (as journals print it), or off: left-aligned (ragged right). Paragraphs aligned by hand keep their alignment",
          active: () => !this.settings.raggedRight }),
          R("Hyphenate", "hyphenate", "toggleHyphenate", {
            title: "Break a long word with a hyphen at the end of a line, where it helps (off: no word is broken). Never in the title, the authors or the headings",
            active: () => !!this.settings.hyphenate })] },
        { name: "Headings", items: [R("Numbered Headings", "headnum", "toggleNumbering", {
          title: "Number headings 1, 1.1, 1.1.1 (the journal's way unless you change it here). References, Acknowledgements and the like aren't numbered; right-click a heading to leave it out",
          active: () => this.numberedHeadings() })] },
        { name: "Document", items: [R("Document Info", "info", "docInfo", { title: "The short title (for the running head), authors, their emails and ORCID iDs, affiliations and keywords" }),
          R("Statements", "quote", "statements", { title: "Author contributions, funding, competing interests, data and code availability, ethics and AI use: entered once, worded and placed as each journal has them" }),
          R("CRediT Roles", "quote", "insertCredit", { compactHidden: true, title: "A CRediT block in the Author contributions: each author's roles ticked in a grid, printed as the journal words them (by author or by role). The block is selected if the document has one" })] },
        { name: "Resubmission", items: [
          R("Compare Journals", "compare", "compareJournals", { title: "The manuscript against several journals at once: limits passed, sections to write, figures to make again; the least to do first" }),
          R("Main or Supplement", "supplement", "moveItems", { title: "Move figures and tables between the main text and the supplement in one go, for a journal with a different limit; everything is renumbered" }),
          R("Figure Sizes", "picture", "figureFit", { title: "Each figure against the journal's widths and depth, and its mosaic document opened to make it again" }),
          R("Submission Form", "info", "submissionForm", { title: "What the journal's submission system asks you to type in again (title, abstract, authors, counts, statements), each with a Copy button" })] },
      ] },
      { id: "references", name: "References", groups: [
        { name: "Contents", items: [R("Table of Contents", "toc", "insertToc", { title: "The headings, with their pages, kept up to date (Typst, LaTeX and Word write their own). Click again to take it out", active: (s) => cmd.hasToc(s, "contents") }),
          R("List of Figures", "toc", "insertListFigures", { title: "The figures and their captions, with their pages. Click again to take it out", active: (s) => cmd.hasToc(s, "figures") }),
          R("List of Tables", "toc", "insertListTables", { title: "The tables and their captions, with their pages. Click again to take it out", active: (s) => cmd.hasToc(s, "tables") }),
          // (the index: Mark Entry in the compact ribbon's free place, Index behind its arrow; both in the full one)
          R("Mark Entry", "indexEntry", "insertIndexEntry", { title: "The words selected in the index, this use or every use, with a sub-entry if you like (as \\index in LaTeX)",
            more: [{ label: "Index", run: () => this.run("insertIndex") }] }),
          R("Index", "toc", "insertIndex", { compactHidden: true, title: "The index, where the cursor is: the words marked, in order, with their pages. Click again to take it out", active: (s) => cmd.hasToc(s, "index") })] },
        { name: "Abbreviations", items: [R("Abbreviations", "abbr", "abbreviations", { title: "The Abbreviations pane: each abbreviation, its uses and where it's spelled out, with Previous and Next", active: () => !!this.abbrevPane && this.abbrevPane.visible && this.abbrevPane.tab !== "terms" }),
          R("List of Abbreviations", "toc", "insertListAbbreviations", { title: "The abbreviations used, spelled out (a dissertation's front matter). Click again to take it out", active: (s) => cmd.hasToc(s, "abbreviations") })] },
        { name: "Citations", items: [R("Insert Citation", "citation", "insertCitation"), R("Reference List", "reflist", "refsPane", { title: "The references cited, as the journal lists them, with Go To", active: () => this.refPane.visible }),
          R("Export References", "refExport", "exportReferenceFile", { title: "The references cited, as a file anyone can import into their reference manager (BibTeX, RIS or CSL JSON), whether or not the papers are in their library" }),
          R("Author–Year", "citeAY", "toggleCiteView", { title: "Citations While Writing: author and year in the text (APA’s for a journal that numbers them). The pages and exports keep the journal’s style", active: () => this.prefs.citeView === "author-year" }),
          R("Sources", "sources", "citationSources", { title: `${this.archive?.present ? "archive, " : ""}Zotero, Paperpile and .bib files` }),
          // (archive's buttons, only while it has a library on this computer: archivelink.js)
          R("Archive Folder", "sources", "archiveFolder", { shown: () => !!this.archive?.present, title: "The archive folder this document's references go in: what you cite here is put there too" }),
          R("Link Paperpile", "citation", "linkPaperpile", { title: "Turn Paperpile's citations from Google Docs into prose citations" }),
          R("Sync Libraries", "sources", "syncLibraries", { title: "Copy papers between Zotero and Paperpile so each has them all (nothing is removed)" })] },
        { name: "Journal Names", rows: [
          [{ type: "select", title: "Journals' names in this document's reference list: in full, as each journal writes it (prose's own styles do so unless you choose otherwise), or abbreviated, as the journal's style abbreviates them",
            width: "130px", options: () => [["full", "Full Names"], ["abbreviated", "Abbreviated"]], value: () => this.journalNames(), change: (v) => this.setJournalNames(v) }]] },
        { name: "Papers", items: [R("Add by DOI", "doi", "addByDoi", { title: "A paper by its DOI, PMID or PMCID: cited at the cursor, and added to Zotero too" }),
          // (Published Versions: behind Check References' arrow in the compact ribbon, where its column made
          // the tab wider than the window; its own button in the full one)
          R("Check References", "refcheck", "checkReferences", { title: "The papers cited: retracted ones, preprints since published, missing DOIs, the same paper twice",
            ...(this.archive?.present ? { more: [{ label: "Published Versions", run: () => this.run("publishedVersions") }] } : {}) }),
          R("Published Versions", "refcheck", "publishedVersions", { compactHidden: true, shown: () => !!this.archive?.present, title: "The preprints this document cites that your archive libraries know have been published, with Replace" })] },
        { name: "Citation", items: [R("Edit Citation", "editCite", "editCitationSel", { title: "Change the selected citation's references, how it reads and its text before and after (or double-click it)", enabled: (s) => s.selection.node?.type === N.citation }),
          R("Go to Reference", "goToRef", "goToReference", { title: "The selected citation's entry in the reference list (click again for its next reference)", enabled: (s) => s.selection.node?.type === N.citation })] },
        { name: "Captions", items: [R("Cross-reference", "xref", "insertXref")] },
      ] },
      { id: "review", name: "Review", groups: [
        { name: "Tracking", items: [R("Track Changes", "track", "trackToggle", { keys: "⇧⌘E", active: (s) => isSuggestChangesEnabled(s) })] },
        { name: "Markup", rows: [
          [{ type: "select", title: "What changes look like: All Markup, Simple Markup (as if accepted, a bar by each changed paragraph), No Markup, or the Original",
            width: "150px", options: () => [["all", "All Markup"], ["simple", "Simple Markup"], ["none", "No Markup"], ["original", "Original"]],
            value: () => this.prefs.view.markup || "all", change: (v) => this.setView({ markup: v }) }],
          [R("Reviewers", "comment", "reviewers", { title: "Whose changes show; accept or reject all of one person's" })]] },
        { name: "Together", items: [R("Write Together", "writeTogether", "liveTogether", { shown: () => this.together.on, active: () => !!this.together.session, title: "Write in this document at the same time as a co-author: start, join, or see who’s here" })] },
        { name: "Compare", items: [this.compareButton(),
          R("Combine", "combine", "combine", { title: "Co-authors' copies (Word files back, Google Docs downloaded as Word) folded into this document: only what each changed since it was sent, tracked under their name" }),
          R("Annotated PDF", "pdfNotes", "annotatedPdf", { title: "A co-author's notes on a PDF of this document (Preview, Acrobat, an iPad): comments, strike-throughs and insertions as their tracked changes, handwriting and drawings as pictures" })] },
        { name: "Revision", items: [R("Response to Reviewers", "response", "responseToReviewers", { title: "A document answering the decision letter point by point (paste it), with this manuscript's comments too", shown: () => this.settings.role !== "response" }),
          R("Update Line Numbers", "lines", "updateLineNumbers", { title: "Work out the line references again from the manuscript as it stands", shown: () => this.settings.role === "response" }),
          R("Changes Shown", "lines", "toggleLineCopy", { title: "Line numbers in the manuscript's copy with its changes shown (else its clean copy)", active: () => this.settings.lineCopy === "marked", shown: () => this.settings.role === "response" }),
          R("Line Reference", "lines", "lineRefToResponse", { title: "The selected passage's line numbers, in the response (they follow it as you edit)", shown: () => !!this.settings.response, enabled: (s) => !s.selection.empty }),
          R("Quote in Response", "quote", "quoteInResponse", { title: "The selected passage quoted in the response, with its line numbers", shown: () => !!this.settings.response, enabled: (s) => !s.selection.empty })] },
        { name: "Changes", items: [R("Accept", "accept", "accept", { more: [{ label: "Accept All", run: () => this.run("acceptAll") }] }),
          R("Reject", "reject", "reject", { more: [{ label: "Reject All", run: () => this.run("rejectAll") }] }), R("Previous", "prev", "prevChange"), R("Next", "next", "nextChange"),
          // (in the compact ribbon, behind Accept's and Reject's arrows)
          R("Accept All", "acceptAll", "acceptAll", { compactHidden: true }), R("Reject All", "rejectAll", "rejectAll", { compactHidden: true })] },
        { name: "Comments", items: [R("New Comment", "comment", "newComment", { keys: "⌥⌘A" }),
          // (not on a card with no reply box: a comment whose text was deleted)
          R("Reply", "reply", "commentReply", { title: "Reply to the comment the cursor is in", enabled: (s) => !!this.comments.activeAt(s) && !this.comments.pickedAt(s) }),
          R("Resolve", "resolve", "commentResolve", { title: "Mark the comment the cursor is in as resolved", enabled: (s) => { const id = this.comments.activeAt(s); return !!id && !!this.comments.threads[id]?.thread.length; } }),
          R("Delete", "deleteComment", "commentDelete", { title: "Delete the comment the cursor is in", enabled: (s) => !!this.comments.activeAt(s) }),
          R("Delete Outdated", "deleteOutdated", "commentsOutdated", { title: "Delete every comment whose text was deleted and every resolved one, with their replies (asks first)",
            enabled: (s) => { const o = this.comments.outdated(s); return o.deleted.length + o.resolved.length > 0; },
            disabledTitle: "Nothing to delete: no comment is resolved, and none has had its text deleted" }),
          R("To-dos", "todo", "todoList", { title: "The To-do List: comments ticked as To-do and not done yet, with Done to tick", active: () => !!this.todoPane && this.todoPane.visible }),
          R("Show Comments", "comment", "toggleComments", { active: () => this.prefs.view.comments })] },
        { name: "Proofing", items: [R("Thesaurus", "thesaurus", "thesaurus", { keys: "⇧F7", title: "Synonyms for the word at the cursor, how often each is used in papers, and scientific vocabularies' names for a term",
          active: () => !!this.thesaurus && this.thesaurus.visible }),
          R("Word Count", "wordcount", "wordCount", { title: "Each part's words against the journal's limits" })] },
        { name: "Submission", items: [R("Check", "check", "checkSubmission", { title: "What the journal would send back: limits, required sections, placeholders left, citations, figures, Document Info",
          active: () => !!this.checkPane && this.checkPane.visible }),
          R("Package", "package", "submissionPackage", { title: "The files the journal's submission system asks for, at first submission or revision, in a folder" })] },
      ] },
      { id: "grammar", name: "Grammar & Spelling", groups: [
        { name: "Checking", items: [R("As You Type", "grammarLive", "toggleGrammarLive", { title: "Grammar and style checked as you write (Harper, on this computer)", active: () => this.grammar.prefs().live }),
          R("Check Thoroughly", "grammarDeep", "grammarThorough", { title: "LanguageTool's many more rules, on this computer (downloaded the first time)" }),
          R("Issues", "grammarPane", "grammarPane", { title: "The issues found, with Go To, fixes, Ignore and Turn Off Rule", active: () => this.grammarPane.visible }),
          R("Previous", "prevIssue", "prevIssue", { keys: "⇧⌘;" }), R("Next", "nextIssue", "nextIssue", { keys: "⌘;" })] },
        { name: "Rules", items: [R("Rules…", "rules", "grammarRules", { title: "Every grammar and style rule of both checkers, on or off" }),
          R("Dictionary…", "dictionary", "grammarDictionary", { title: "Words the checkers take as written: names, species, genes" }),
          R("Spelling Exchanges…", "exchanges", "spellingExchanges", { title: "Your own replacements (Col0 → Col-0): as you type, and the ones already there underlined with Fix All" }),
          R("LanguageTool…", "languagetool", "grammarLanguageTool", { title: "LanguageTool: installed, running, its n-gram data" })] },
        { name: "Spelling", rows: [[R("Check Spelling", "spelling", "toggleSpelling", { title: IS_MAC ? "Misspelled words underlined (the Mac's spelling)" : "Misspelled words underlined, with suggestions", active: () => this.prefs.spelling !== false })],
          [R("Complete Words", "completion", "toggleCompletion", { title: "The rest of a word you're typing shown in grey: Tab takes it, any other key carries on", active: () => this.prefs.completion !== false })],
          [{ type: "select", title: "English: US, UK, Canada, Australia", width: "150px", options: () => DIALECTS.map(([v, label]) => ({ value: v, label })),
            value: () => this.grammar.prefs().dialect, change: (v) => this.grammar.setDialect(v) }]] },
        { name: "Words", items: [R("Thesaurus", "thesaurus", "thesaurus", { keys: "⇧F7" }), R("Word Count", "wordcount", "wordCount")] },
      ] },
      { id: "view", name: "View", groups: [
        { name: "Views", items: [R("Pages Beside", "beside", "viewBeside", { active: () => this.layoutNow() === "beside", title: "Type in one clean column, with the typeset pages large beside it (drag the bar between them to resize)" }),
          R("Print Layout", "print", "viewPrint", { active: () => this.layoutNow() === "print", title: "Pages as sheets of paper" })] },
        { name: "Show", items: [R("Typeset Pages", "pages", "togglePages", { active: () => this.typesetPagesShown(), title: "Show or hide the typeset pages (in Pages Beside: hidden, the text has the window to itself)" }), R("Navigation Pane", "nav", "toggleNav", { active: () => this.prefs.view.navigation }),
          R("Break Markers", "breakMarks", "toggleBreakMarks", { active: () => this.breakMarks(), title: "The dotted lines in the text where a page starts (“Page 4”) and the dashed ones where a second column does. Off: the text runs on without them, the pages as before" }),
          R("Other People’s Cursors", "otherCursors", "toggleOtherCursors", { shown: () => this.together.on, active: () => this.prefs.view.otherCursors !== false, title: "While you write together: where the other person’s cursor is, and what they’ve selected" }),
          R("References", "reflist", "refsPane", { title: "The references cited, as the journal lists them", active: () => this.refPane.visible }),
          R("Print Preview", "printPreview", "printPreview", { keys: "⌥⌘P", title: "The pages as they'll print, filling the window" })] },
        { name: "Ribbon", items: [R("Compact Ribbon", "compactRibbon", "toggleRibbonCompact", { active: () => this.prefs.ribbonCompact !== false,
          title: "Buttons with their names beside them, in two rows (off: the full ribbon, big buttons with their names under them)" }),
          R("Auto-Switch Tabs", "autoTabs", "toggleRibbonAuto", { active: () => this.prefs.ribbonAuto !== false,
          title: "Switch ribbon tabs to what you select: a figure's, table's or equation's own tab, References on a citation, Review in a comment or a co-author's change, Home for selected text or a heading; back to your tab when you click away" })] },
        { name: "Zoom", items: [R("Zoom Out", "zoomOut", "zoomOut"), R("Zoom In", "zoomIn", "zoomIn"), R("Zoom", "zoomBox", "zoomDialog", { title: "Type a zoom (10% to 500%), or choose one" }),
          R("100%", "zoom100", "zoomReset"), R("Page Width", "zoomWidth", "zoomPageWidth", { title: "The page's width filling the window" }),
          R("Whole Page", "zoomPage", "zoomWholePage", { title: "One whole page in the window" })] },
        { name: "Appearance", rows: [
          [{ type: "select", title: "The theme: the window's colours (the page stays white paper). Match the System uses a day theme and a night theme (Settings ▸ Theme)", width: "150px",
            options: () => [{ value: "system", label: "Match the System" }, ...(this.info?.themes || []).map((t) => ({ value: t.id, label: t.name, group: THEME_GROUPS[t.group] || t.group }))],
            value: () => this.prefs.theme || "system", change: (v) => this.setTheme({ theme: v }) }],
          [{ type: "select", title: "The accent colour, in prose's Light and Dark", width: "150px", options: () => Object.entries(ACCENTS).map(([k, [name]]) => [k, `${name} accent`]),
            enabled: () => this.ownTheme(), disabledTitle: () => `The accent colour is for prose's Light and Dark: ${this.themeNow().name} has its own`,
            value: () => this.prefs.accent || "blue", change: (v) => this.setTheme({ accent: v }) }],
          [R("White Page", "page", "togglePageWhite", { title: "In prose's Dark, keep the page white, as printed (in every other theme it is white)",
            active: () => !!this.prefs.pageWhite || this.themeNow().id !== "dark", enabled: () => this.ownTheme() })],
          [{ type: "select", title: "Liquid Glass: how much of what's behind the window shows through the ribbon, panes and status bar (the page stays solid)", width: "150px",
            options: () => GLASS_LEVELS.map(([k, name]) => [k, k === "off" ? "Glass off" : `${name} glass`]), value: () => glassLevel(this.prefs.glass), change: (v) => this.setTheme({ glass: v }) }]] },
        { name: "Highlights", rows: [
          [{ type: "select", title: "The colour of comments in the text, and of their cards' edges", width: "150px", options: () => Object.entries(MARK_COLOURS).map(([k, c]) => [k, `${c.name} comments`]),
            value: () => markKey(this.prefs.commentColour, COMMENT_DEFAULT), change: (v) => this.setMarkColour("comment", v) }],
          [{ type: "select", title: "The colour of Find's matches in the text (the one it's on is stronger)", width: "150px", options: () => Object.entries(MARK_COLOURS).map(([k, c]) => [k, `${c.name} search`]),
            value: () => markKey(this.prefs.findColour, FIND_DEFAULT), change: (v) => this.setMarkColour("find", v) }]] },
      ] },
      // AI Agents: only while Settings ▸ AI agents is on (agentspane.js)
      ...[agentsRibbonTab(agentsOn(this.prefs), R, this.agentsPane)].filter(Boolean),
      // The objects' tabs: shown while one is selected (ribbonctx.js), at the end in colour
      { id: "picture", name: "Picture", object: true, title: "The selected figure's tools", groups: [
        { name: "Crop", items: [
          R("Crop", "crop", "cropPicture", { id: "crop", title: "Crop by hand: drag the picture's edges or type millimetres (Enter keeps it, Escape puts it back)", active: () => !!cropping.view }),
          R("To the Drawing", "cropDrawing", "pictureToDrawing", { title: "Cut the empty space above and below the drawing, again whenever its file changes", active: (s) => !!fig(s)?.attrs.autocrop }),
          R("Whole Page", "wholePage", "pictureWhole", { title: "Cut nothing off", active: (s) => uncropped(fig(s)) })] },
        { name: "Picture", items: [
          R("Replace Picture", "replacePicture", "pictureReplace", { title: "Another file in its place, keeping the legend" }),
          R("Choose Page", "choosePage", "picturePage", { title: "Which page of the PDF it shows", enabled: (s) => /\.pdf$/i.test(fig(s)?.attrs.asset || "") }),
          R("Alt Text", "altText", "pictureAlt", { title: "What the figure shows, for screen readers (an accessible PDF needs it)", active: (s) => !!fig(s)?.attrs.alt })] },
        { name: "Move", items: [
          R("Move Up", "moveUp", "moveItemUp", { keys: "⌥↑", title: "Above the paragraph, heading or figure before it, its legend with it (the keys work while it's selected)", enabled: (s) => canMove(s, -1) }),
          R("Move Down", "moveDown", "moveItemDown", { keys: "⌥↓", title: "Below the paragraph, heading or figure after it, its legend with it (the keys work while it's selected)", enabled: (s) => canMove(s, 1) }),
          R("Keep Here", "keepHere", "keepHere", { title: "Print it exactly where it's placed. Off: when it doesn't fit here it goes, with its legend, to the top or bottom of a page, so the text fills the page",
            active: (s) => !!(movableAt(s) && movableAt(s).node.attrs.pin), enabled: (s) => { const at = movableAt(s); return !!at && at.node.type !== N.math_display; } })] },
        // (where on a page it prints: figureplace.js)
        { name: "Position on Page", rows: [
          [{ type: "select", width: "130px", title: "Where on a page the figure prints: Automatic (where it's typed if it fits there, else the top or bottom of a page), the top or bottom of a page, or Here, exactly where it's typed. Or drag it on the typeset pages",
            options: (s) => this.positionOptions(s, "where"), value: (s) => (fig(s) ? placeOf(fig(s).attrs).where : "auto"),
            enabled: (s) => !this.positionLimits(s).off, disabledTitle: () => this.positionLimits(this.view.state).off,
            change: (v) => this.onFigure((p) => this.setPosition(p, { where: v })) },
          R("On a Page…", "page", "figurePage", { small: true, title: "On the page you choose, by its number", active: (s) => !!(fig(s) && placeOf(fig(s).attrs).page), enabled: (s) => !this.positionLimits(s).off })],
          [{ type: "select", width: "130px", title: "Which of the page's two columns it prints in",
            options: (s) => this.positionOptions(s, "col"), value: (s) => (fig(s) ? placeOf(fig(s).attrs).col : ""),
            enabled: (s) => this.positionLimits(s).columns, disabledTitle: () => this.positionLimits(this.view.state).off || this.positionLimits(this.view.state).noColumns,
            change: (v) => this.onFigure((p) => this.setPosition(p, { col: v })) }]] },
        numberedAs("figure"),
        legendLabel("figure"),
        { name: "mosaic", items: [R("Relabel", "relabel", "relabelFigures", { title: "The panel labels in the journal’s style, in a copy mosaic makes beside the figure (Format ▸ Relabel Figures from mosaic)" })] },
      ] },
      { id: "table", name: "Table", object: true, title: "The table's tools", groups: [
        { name: "Rows & Columns", items: [
          R("Insert Above", "rowAbove", "tableRowAbove", { title: "A row above the cursor's", enabled: (s) => unlocked(s) && addRowBefore(s) }),
          R("Insert Below", "rowBelow", "tableRow", { title: "A row below the cursor's", enabled: (s) => unlocked(s) && addRowAfter(s) }),
          R("Insert Left", "colLeft", "tableColumnLeft", { title: "A column left of the cursor's", enabled: (s) => unlocked(s) && addColumnBefore(s) }),
          R("Insert Right", "colRight", "tableColumn", { title: "A column right of the cursor's", enabled: (s) => unlocked(s) && addColumnAfter(s) })] },
        { name: "Delete", items: [
          R("Delete Row", "deleteRow", "tableDeleteRow", { enabled: (s) => unlocked(s) && deleteRow(s) }),
          R("Delete Column", "deleteColumn", "tableDeleteColumn", { enabled: (s) => unlocked(s) && deleteColumn(s) }),
          R("Delete Table", "deleteTable", "tableDelete", { title: "The table and its caption" })] },
        { name: "Move", items: [
          R("Move Up", "moveUp", "moveItemUp", { keys: "⌥↑", title: "Above the paragraph, heading or figure before it, its caption with it (the keys work while it's selected)", enabled: (s) => canMove(s, -1) }),
          R("Move Down", "moveDown", "moveItemDown", { keys: "⌥↓", title: "Below the paragraph, heading or figure after it, its caption with it (the keys work while it's selected)", enabled: (s) => canMove(s, 1) }),
          R("Keep Here", "keepHere", "keepHere", { title: "Print it exactly where it's placed. Off: a table that takes less than about half a page and has no notes goes, with its caption, to the top or bottom of a page, so the text fills the page",
            active: (s) => !!(movableAt(s) && movableAt(s).node.attrs.pin) })] },
        numberedAs("table"),
        legendLabel("table"),
        { name: "Merge", items: [
          R("Merge Cells", "mergeCells", "tableMerge", { title: "Drag across cells to select them, then Merge", enabled: (s) => unlocked(s) && mergeCells(s) }),
          R("Split Cell", "splitCell", "tableSplit", { title: "A merged cell back into its cells", enabled: (s) => unlocked(s) && splitCell(s) })] },
        { name: "Style", items: [R("Header Row", "headerRow", "tableHeader", { title: "The first row as the table's header", active: (s) => cmd.headerRowOn(s) })] },
        { name: "Notes", items: [R("Note", "tableNote", "tableNote", { title: "A note under the table. In a cell or the caption, its marker goes there too, lettered a, b, c (or the journal's *, †, ‡) by where it first comes; in the notes, a general note" })] },
        { name: "Linked File", items: [
          R("Update Now", "linkedUpdate", "linkedUpdateNow", { title: "Read the table's file again now (prose checks every few seconds anyway)", enabled: (s) => !!cmd.tableAt(s)?.node.attrs.source }),
          R("Unlink", "unlink", "tableUnlink", { title: "The table no longer follows its file: its cells are yours to edit", enabled: (s) => !!cmd.tableAt(s)?.node.attrs.source })] },
      ] },
      { id: "equation", name: "Equation", object: true, title: "The selected equation's tools", groups: [
        { name: "Equation", items: [
          R("Edit", "editEquation", "editEquation", { title: "Edit the equation (or double-click it)" }),
          R("Inline", "inlineEq", "equationInline", { title: "In the line of text, unnumbered", active: (s) => s.selection.node?.type === N.math_inline }),
          R("Numbered", "numberedEq", "equationNumbered", { title: "On a line of its own, numbered", active: (s) => s.selection.node?.type === N.math_display })] },
        { name: "Structures", items: MATH_STRUCTURES.map(([label, icon, latex, title]) => ({ label, icon, title, run: () => this.addToEquation(latex) })) },
        { name: "Symbols", small: true, rows: MATH_SYMBOLS.map((row) => row.map(([glyph, latex, name]) => ({ label: name, glyph, title: `${name}: added to the equation`, run: () => this.addToEquation(latex) }))) },
      ] },
      // (the cursor in a code box: ribbonctx.js)
      { id: "code", name: "Code", object: true, title: "The code box's tools", groups: [
        { name: "Code Box", items: [
          R("Language", "codeBox", "codeLanguage", { title: "What the code box holds (bash, R, python…), shown on it for the reader" }),
          R("Remove Box", "clear", "removeCodeBox", { title: "The code box back into normal paragraphs, one a line" })] },
      ] },
    ]);
  }

  // The ribbon's buttons with the shortcuts their commands have in the menus (menuSpec), where the
  // button doesn't give its own: for the button's callout (tips.js) and its tooltip
  withMenuKeys(tabs) {
    const keys = new Map();
    const walk = (items) => { for (const it of items || []) if (it && typeof it === "object") { if (it.action && it.keys && !keys.has(it.action)) keys.set(it.action, it.keys); walk(it.items); } };
    for (const m of this.menuSpec()) walk(m.items);
    for (const t of tabs) for (const g of t.groups || []) for (const it of [...(g.items || []), ...(g.rows || []).flat()]) {
      if (it && it.action && !it.keys && keys.has(it.action)) it.keys = keys.get(it.action);
    }
    return tabs;
  }

  // (greyed: what waits while people write together, insession.js)
  menuSpec() {
    const grey = (it) => (it === "-" ? it : it.items ? { ...it, items: it.items.map(grey) } : commandWaits(this, it.action) ? { ...it, enabled: false, why: commandWaits(this, it.action) } : it);
    return inSession(this) ? this.menuItems().map(grey) : this.menuItems();
  }

  menuItems() {
    const v = this.prefs.view;
    return [
      { title: "File", items: [
        { title: "New…", action: "new", keys: "⌘N" }, { title: "Open…", action: "open", keys: "⌘O" }, { title: "Open Recent", recent: true }, "-",
        { title: "Save", action: "save", keys: "⌘S" }, { title: "Save As…", action: "saveAs", keys: "⇧⌘S" },
        { title: "Save Checkpoint…", action: "saveCheckpoint", keys: "⌥⌘S" }, { title: "Rename…", action: "rename" }, { title: "History…", action: "history", keys: "⇧⌘H" },
        // (History's own: greyed while it's off, the line after them saying why and opening Settings ▸ History;
        // Export with History… works either way)
        { title: "Combine with a Copy…", action: "combineCopy", enabled: this.historyOn() }, { title: "Export with History…", action: "exportWithHistory" },
        // (only once prose is signed in to GitHub for backups: Settings ▸ History)
        ...(this.backupSignedIn ? [{ title: "Restore from Backup…", action: "restoreBackup", enabled: this.historyOn() }] : []),
        ...(this.historyOn() ? [] : [{ title: "History Is Off: Settings ▸ History…", action: "historySettings" }]),
        "-",
        { title: "Cover Letter…", action: "coverLetter" }, { title: "Your Details…", action: "yourDetails" },
        { title: "Copy Co-author Emails…", action: "coauthorEmails" },
        { title: "Recover Unsaved Changes…", action: "recover" }, "-",
        { title: "Print Preview", action: "printPreview", keys: "⌥⌘P" }, { title: "Export as PDF…", action: "exportPdf", keys: "⌘P" }, { title: "Export as Word…", action: "exportWord" },
        { title: "Export LaTeX for Journal…", action: "exportLatex" }, { title: "Export References…", action: "exportReferenceFile" }, "-",
        { title: "Copy for Google Docs…", action: "googleCopy" }, { title: "Send to Google Docs", action: "googleSend" },
        { title: "Bring Back from Google Docs", action: "googleFetch" }, { title: "Google Docs Setup…", action: "googleSetup" }, "-",
        { title: "Submission Package…", action: "submissionPackage" }] },
      { title: "Edit", items: [
        { title: "Undo", action: "undo", keys: "⌘Z" }, { title: "Redo", action: "redo", keys: "⇧⌘Z" }, "-",
        { title: "Cut", action: "cut", keys: "⌘X" }, { title: "Copy", action: "copy", keys: "⌘C" }, { title: "Paste", action: "paste", keys: "⌘V" },
        { title: "Copy as LaTeX", action: "copyLatex" },
        { title: "Select All", action: "selectAll", keys: "⌘A" }, "-",
        { title: "Find…", action: "find", keys: "⌘F" }, { title: "Find & Replace…", action: "replace", keys: "⌃H" }, { title: "Find Next", action: "findNext", keys: "⌘G" },
        { title: "Find Previous", action: "findPrevious", keys: "⇧⌘G" }] },
      { title: "View", items: [
        { title: "Pages Beside", action: "viewBeside", check: this.layoutNow() === "beside" },
        { title: "Print Layout", action: "viewPrint", check: this.layoutNow() === "print" }, "-",
        { title: "Typeset Pages", action: "togglePages", check: this.typesetPagesShown() }, { title: "Navigation Pane", action: "toggleNav", check: !!v.navigation },
        { title: "Page and Column Break Markers", action: "toggleBreakMarks", check: this.breakMarks() },
        { title: "Comments", action: "toggleComments", check: !!v.comments }, ...(this.together.on ? [{ title: "Other People’s Cursors", action: "toggleOtherCursors", check: v.otherCursors !== false }] : []), { title: "References Pane", action: "refsPane", check: !!this.refPane && this.refPane.visible },
        // (View ▸ AI Agents: the chat pane, New Conversation, Stop, Settings; only while Settings ▸ AI agents is on)
        ...agentsMenuItems(agentsOn(this.prefs), { visible: !!this.agentsPane && this.agentsPane.visible, ...(this.agentsPane ? this.agentsPane.snapshot() : {}) }),
        versions.viewMenu(this),   // (Version: all, or one: versions.js)
        { title: "Citations While Writing", items: [{ title: "As the Journal Prints Them", action: "citeViewJournal", check: this.prefs.citeView !== "author-year" },
          { title: "Author–Year", action: "citeViewAuthorYear", check: this.prefs.citeView === "author-year" }] },
        { title: "Theme", items: this.themeMenu() },
        { title: "Glass", items: GLASS_LEVELS.map(([k, name]) => ({ title: name, action: `glass_${k}`, check: glassLevel(this.prefs.glass) === k })) },
        { title: "Accent Colour", items: this.accentMenu() },
        { title: "Comment Colour", items: Object.entries(MARK_COLOURS).map(([k, c]) => ({ title: c.name, action: `commentColour_${k}`, check: markKey(this.prefs.commentColour, COMMENT_DEFAULT) === k })) },
        { title: "Search Colour", items: Object.entries(MARK_COLOURS).map(([k, c]) => ({ title: c.name, action: `findColour_${k}`, check: markKey(this.prefs.findColour, FIND_DEFAULT) === k })) },
        { title: "Mini Toolbar", action: "toggleMiniToolbar", check: this.prefs.miniToolbar !== false },
        { title: "Compact Ribbon", action: "toggleRibbonCompact", check: this.prefs.ribbonCompact !== false },
        { title: "Switch Ribbon Tabs Automatically", action: "toggleRibbonAuto", check: this.prefs.ribbonAuto !== false }, "-",
        { title: "Print Preview", action: "printPreview", keys: "⌥⌘P" }, "-",
        { title: "Zoom In", action: "zoomIn", keys: "⌘+" }, { title: "Zoom Out", action: "zoomOut", keys: "⌘−" }, { title: "Actual Size", action: "zoomReset", keys: "⌘0" },
        { title: "Page Width", action: "zoomPageWidth" }, { title: "Whole Page", action: "zoomWholePage" }, { title: "Zoom…", action: "zoomDialog" }] },
      { title: "Insert", items: [
        { title: "Picture…", action: "insertPicture" }, { title: "Replace Figure File…", action: "replaceFigureFile" }, { title: "Table", action: "insertTable" },
        { title: "Table from File…", action: "insertLinkedTable" }, { title: "Value from File…", action: "insertLinkedValue" },
        { title: "Defined Term…", action: "insertTerm" }, { title: "Defined Terms", action: "definedTerms" },
        { title: "Chapter from Paper…", action: "insertPaperChapter" }, "-",
        { title: "Equation", action: "insertEquation" }, { title: "Numbered Equation", action: "insertEquationBlock" }, "-",
        { title: "Citation…", action: "insertCitation" }, { title: "Citation by DOI or PMID…", action: "addByDoi" }, { title: "Check References…", action: "checkReferences" }, { title: "Link Paperpile Citations…", action: "linkPaperpile" }, { title: "Sync Zotero and Paperpile…", action: "syncLibraries" },
        // (archive's, only while it has a library on this computer; Shared Library once archive can make one: archivelink.js)
        ...(this.archive?.present ? [{ title: "Archive Folder for This Document…", action: "archiveFolder" }, ...(this.archive.shared ? [{ title: "Shared Library for This Paper…", action: "sharedLibrary" }] : []), { title: "Published Versions…", action: "publishedVersions" }] : []),
        { title: "Cross-reference…", action: "insertXref" }, { title: "Footnote", action: "insertFootnote", keys: "⌥⌘F" },
        { title: "Link…", action: "insertLink", keys: "⌘K" }, { title: `Next Panel Label (${keyLabel("⌘L")} in a Legend)`, action: "panelLabel" }, { title: "Next Sub-panel Label", action: "subPanelLabel", keys: "⌥⌘L" },
        { title: "Abstract", action: "insertAbstract" }, { title: "Symbol…", action: "insertSymbol" }, { title: "Code Box", action: "insertCodeBox" }, "-",
        { title: "Table of Contents", action: "insertToc", check: cmd.hasToc(this.view.state, "contents") }, { title: "List of Figures", action: "insertListFigures", check: cmd.hasToc(this.view.state, "figures") },
        { title: "List of Tables", action: "insertListTables", check: cmd.hasToc(this.view.state, "tables") },
        { title: "List of Abbreviations", action: "insertListAbbreviations", check: cmd.hasToc(this.view.state, "abbreviations") }, { title: "Abbreviations", action: "abbreviations", check: !!this.abbrevPane && this.abbrevPane.visible }, { title: "Edit Abbreviations…", action: "abbreviationsList" },
        { title: "Index Entry…", action: "insertIndexEntry" }, { title: "Index", action: "insertIndex", check: cmd.hasToc(this.view.state, "index") }, "-",
        { title: "Page Break", action: "insertPageBreak" }, { title: "Landscape Pages", action: "insertLandscape" }, "-",
        { title: "Supplementary Information", action: "insertSupplement", check: !!supplementOf(this.view.state.doc) }, { title: "Data File…", action: "insertDataFile" }] },
      { title: "Format", items: [
        { title: "Bold", action: "bold", keys: "⌘B" }, { title: "Italic", action: "italic", keys: "⌘I" }, { title: "Underline", action: "underline", keys: "⌘U" },
        { title: "Superscript", action: "superscript", keys: "⇧⌘+" }, { title: "Subscript", action: "subscript", keys: "⌘=" },
        { title: "Small Caps", action: "smallcaps", keys: "⇧⌘K" }, { title: "All Caps", action: "caps", keys: "⇧⌘A" },
        { title: "Grow Font", action: "growFont", keys: "⇧⌘>" }, { title: "Shrink Font", action: "shrinkFont", keys: "⇧⌘<" },
        { title: "Highlight", items: [{ title: "No Color", action: "noHighlight" }, "-", ...HIGHLIGHTS.map(([k, label]) => ({ title: label, action: `highlight_${k}` }))] },
        { title: "Font Color", items: [{ title: "Automatic", action: "autoColor" }, "-", ...FONT_COLORS.map(([hex, label]) => ({ title: label, action: `color_${hex}` }))] },
        { title: "Clear Formatting", action: "clearFormatting" }, { title: "Font for Whole Document…", action: "wholeFont" }, "-",
        // (text kept but not printed or counted: leaveout.js)
        { title: "Leave Out", action: "leaveOut", keys: "⌘/" }, { title: "Put Back In", action: "putBackIn" },
        versions.formatMenu(this), "-",   // (in which versions: versions.js)
        { title: "Normal", action: "styleNormal", keys: "⇧⌘N" }, { title: "Title", action: "styleTitle" },
        { title: "Heading 1", action: "styleH1", keys: "⌥⌘1" }, { title: "Heading 2", action: "styleH2", keys: "⌥⌘2" }, { title: "Heading 3", action: "styleH3", keys: "⌥⌘3" },
        { title: "Quote", action: "styleQuote" }, "-",
        { title: "Align Left", action: "alignLeft", keys: "⌘L" }, { title: "Center", action: "alignCenter", keys: "⌘E" },
        { title: "Align Right", action: "alignRight", keys: "⌘R" }, { title: "Justify", action: "alignJustify", keys: "⌘J" },
        { title: "Justify Text Throughout", action: "toggleJustify", check: !this.settings.raggedRight },
        { title: "Hyphenate", action: "toggleHyphenate", check: !!this.settings.hyphenate }, "-",
        { title: "Change Case", items: CASES.map(([k, label]) => ({ title: label, action: `case_${k}` })) },
        { title: "Copy Formatting", action: "copyFormat", keys: "⇧⌘C" }, { title: "Paste Formatting", action: "pasteFormat", keys: "⇧⌘V" }, "-",
        { title: "Crop Picture", action: "cropPicture" }, this.positionMenu(), "-",
        { title: "Journal…", action: "journal" }, { title: "Find a Journal…", action: "findJournal" }, { title: "Download All Journals", action: "downloadJournals" }, { title: "Document Information…", action: "docInfo" }, { title: "Statements…", action: "statements" }, { title: "CRediT Roles", action: "insertCredit" },
        { title: "Submission Version", action: "toggleSubmission", check: !!this.settings.submission },
        { title: "Numbered Headings", action: "toggleNumbering", check: this.numberedHeadings() },
        { title: "Figure References Follow the Template", action: "toggleFigrefs", check: this.prefs.figrefs !== false },
        { title: "House Style Follows the Journal", action: "toggleHouseStyle", check: this.prefs.houseStyle !== false },
        { title: "Ordinals Follow the Journal", action: "toggleOrdinals", check: this.prefs.ordinals !== false }, { title: "Phrases Kept as Typed…", action: "keepPhrases" },
        { title: "Italicize Species and Genes", action: "toggleItalics", check: this.prefs.italicAuto !== false }, { title: "Species and Genes…", action: "speciesGenes" },
        { title: "Relabel Figures from mosaic", action: "relabelFigures" }] },
      { title: "Review", items: [
        { title: "Track Changes", action: "trackToggle", keys: "⇧⌘E", check: isSuggestChangesEnabled(this.view.state) }, "-",
        { title: "Accept Change", action: "accept" }, { title: "Reject Change", action: "reject" },
        { title: "Next Change", action: "nextChange" }, { title: "Previous Change", action: "prevChange" },
        { title: "Accept All Changes", action: "acceptAll" }, { title: "Reject All Changes", action: "rejectAll" }, "-",
        { title: "New Comment", action: "newComment", keys: "⌥⌘A" }, { title: "Attach Comment to Selection", action: "commentAttach" }, { title: "Delete Outdated Comments…", action: "commentsOutdated" }, { title: "Bring In an Annotated PDF…", action: "annotatedPdf" },
        { title: "New To-do", action: "newTodo" }, { title: "To-do List", action: "todoList", check: !!this.todoPane && this.todoPane.visible }, "-",
        { title: "All Markup", action: "markupAll", check: (this.prefs.view.markup || "all") === "all" },
        { title: "Simple Markup", action: "markupSimple", check: this.prefs.view.markup === "simple" },
        { title: "No Markup", action: "markupNone", check: this.prefs.view.markup === "none" },
        { title: "Original", action: "markupOriginal", check: this.prefs.view.markup === "original" },
        { title: "Reviewers…", action: "reviewers" }, { title: "Compare Documents…", action: "compare" }, { title: "Side by Side", action: "sideBySide" }, { title: "Combine Co-authors' Copies…", action: "combine" }, ...this.together.menu(),
        { title: "Response to Reviewers…", action: "responseToReviewers" }, "-",
        { title: "Thesaurus", action: "thesaurus", keys: "⇧F7" },
        { title: "Word Count…", action: "wordCount" }, "-",
        { title: "Grammar", items: [{ title: "Check as You Type", action: "toggleGrammarLive", check: !!this.grammar && this.grammar.prefs().live },
          { title: "Check Thoroughly", action: "grammarThorough" }, { title: "Issues Pane", action: "grammarPane", check: !!this.grammarPane && this.grammarPane.visible }, "-",
          { title: "Next Issue", action: "nextIssue", keys: "⌘;" }, { title: "Previous Issue", action: "prevIssue", keys: "⇧⌘;" }, "-",
          { title: "Rules…", action: "grammarRules" }, { title: "Dictionary…", action: "grammarDictionary" }, { title: "Spelling Exchanges…", action: "spellingExchanges" },
          { title: "LanguageTool…", action: "grammarLanguageTool" },
          { title: "Check Spelling", action: "toggleSpelling", check: this.prefs.spelling !== false },
          { title: "Complete Words", action: "toggleCompletion", check: this.prefs.completion !== false }] }, "-",
        { title: "Check for Submission", action: "checkSubmission", check: !!this.checkPane && this.checkPane.visible },
        { title: "Submission Package…", action: "submissionPackage" }, { title: "Submission Form…", action: "submissionForm" }, "-",
        { title: "Compare Journals…", action: "compareJournals" }, { title: "Main Text or Supplement…", action: "moveItems" }, { title: "Figure Sizes…", action: "figureFit" }] },
      { title: "Window", window: true, items: [] },
      { title: "Help", help: true, items: [SEARCH_MENU_ITEM, "-", { title: "Sample Document", action: "sampleDocument" }, { title: "Citation Sources…", action: "citationSources" }, "-", { title: "Cite prose…", action: "citeProse" }, { title: "Report a Problem…", action: "reportProblem" },
        // (on a Mac it's in the prose menu, after About: prose/app/macmenu.py)
        ...(IS_MAC ? [] : ["-", { title: "Check for Updates…", action: "checkForUpdates" }])] },
    ];
  }

  // Settings ▸ Theme: a picture of each theme (the ribbon with its button, the navigation pane, the
  // area round the page in the theme's colours; the white page with its text, and a comment box,
  // over them), Match the System first with its day and night themes
  themeGallery() {
    const preview = (c, x = 0, w = 72) => [
      themeSvg("rect", { x, width: w, height: 44, fill: c.desk }),
      themeSvg("rect", { x, width: w, height: 10, fill: c.chrome }),
      themeSvg("rect", { x: x + 3, y: 3, width: Math.min(9, w - 6), height: 4, rx: 1, fill: c.accent }),
      themeSvg("rect", { x: x + 15, y: 4, width: Math.min(12, w - 18), height: 2, fill: c.ink_2 }),
      themeSvg("rect", { x, y: 10, width: Math.min(13, w), height: 34, fill: c.chrome }),
      themeSvg("rect", { x: x + 2, y: 14, width: Math.min(8, w - 2), height: 2, fill: c.ink }),
      themeSvg("rect", { x: x + 2, y: 19, width: Math.min(6, w - 2), height: 2, fill: c.ink_2 }),
      themeSvg("rect", { x: x + 2, y: 24, width: Math.min(8, w - 2), height: 2, fill: c.ink_2 }),
    ];
    const page = (c) => [themeSvg("rect", { x: 19, y: 14, width: 31, height: 30, fill: c.paper || "#ffffff" }),
      ...[18, 22, 26, 30, 34].map((y, i) => themeSvg("rect", { x: 23, y, width: i === 4 ? 14 : 23, height: 1.6, fill: c.paper_ink || "#1d1d22" })),
      themeSvg("rect", { x: 53, y: 16, width: 16, height: 11, rx: 1.5, fill: c.surface, stroke: c.line_color, "stroke-width": 0.6 }),
      themeSvg("rect", { x: 53, y: 16, width: 1.6, height: 11, fill: c.accent }),
      themeSvg("rect", { x: 56, y: 19, width: 10, height: 1.5, fill: c.ink }),
      themeSvg("rect", { x: 56, y: 22.5, width: 7, height: 1.5, fill: c.ink_2 })];
    const box = themeGallery({
      themes: this.info?.themes || [], groups: THEME_GROUPS,
      prefs: () => this.prefs, save: (changes) => this.setTheme(changes),
      preview, overlay: page,
      hint: "Themes colour the window: the ribbon, panes, menus, dialogs and comment boxes. The page stays white paper, as printed (in prose's Dark it can be dark too: View ▸ Theme ▸ Keep the Page White). View ▸ Accent Colour is for prose's Light and Dark; every other theme has its own accent.",
    });
    this.themeGalleryBox = box;
    return box;
  }

  // View ▸ Theme: Match the System (its day and night themes: Settings ▸ Theme), then every theme by
  // group; Keep the Page White (prose's Dark: every other theme's page is white)
  themeMenu() {
    const cur = this.prefs.theme || "system", now = this.themeNow();
    const out = [{ title: "Match the System", action: "themeSystem", check: cur === "system" }];
    let group = null;
    for (const t of this.info?.themes || []) {
      if (t.group !== group) { out.push("-"); group = t.group; }
      out.push({ title: t.name, action: `theme_${t.id}`, check: cur === t.id });
    }
    const own = now.id === "light" || now.id === "dark";
    out.push("-", { title: "Keep the Page White", action: "togglePageWhite", check: !!this.prefs.pageWhite || !own, enabled: own });
    if (!own) out.push({ title: `The page is always white in ${now.name}`, enabled: false });
    out.push("-", { title: "Theme Settings…", action: "themeSettings" });
    return out;
  }

  // View ▸ Accent Colour: prose's Light and Dark; another theme has its own (greyed, saying so)
  accentMenu() {
    const own = this.ownTheme(), cur = this.prefs.accent || "blue";
    const list = Object.entries(ACCENTS).map(([k, [name]]) => ({ title: name, action: `accent_${k}`, check: cur === k, ...(own ? {} : { enabled: false }) }));
    return own ? list : [{ title: `For Light and Dark: ${this.themeNow().name} has its own`, enabled: false }, "-", ...list];
  }

  // The menus: the Mac's own menu bar; on Windows and Linux, the same menus in a bar in the window
  buildMenus() {
    if (!(this.info && this.info.html_menus)) { call("build_menus", this.menuSpec()).catch(() => {}); return; }
    this.drawMenuBar();
  }

  drawMenuBar() {
    let bar = document.getElementById("menubar");
    if (!bar) {
      bar = document.createElement("nav");
      bar.id = "menubar";
      bar.setAttribute("role", "menubar");
      this.el.ribbon.before(bar);
      document.body.classList.add("has-menubar");
    }
    const spec = this.menuSpec();
    bar.innerHTML = spec.map((m, i) => `<button type="button" class="menubar-top" data-i="${i}">${esc(m.title)}</button>`).join("");
    const items = (list) => list.map((it) => (it === "-" ? "-" : it.items ? { label: it.title, submenu: () => items(it.items) }
      : { label: it.title, keys: it.keys, ...(it.check !== undefined ? { checked: !!it.check } : {}), disabled: it.enabled === false, why: it.why, run: () => this.run(it.action) }));
    for (const b of bar.querySelectorAll(".menubar-top")) {
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = async () => {
        const r = b.getBoundingClientRect();
        this.contextMenu.close?.();
        // (made again each time: its ticks as they are now)
        const m = this.menuSpec()[Number(b.dataset.i)];
        let list = items(m.items);
        if (m.window) {   // (the Window menu: the Mac's lists the windows itself; here, prose does)
          let wins = [];
          try { wins = await call("windows_list"); } catch { wins = []; }
          list = [{ label: "Minimize", run: () => call("window_minimize").catch(() => {}) }, "-",
            ...wins.map((w) => ({ label: w.title, checked: !!w.front, run: () => call("window_show", w.win).catch(() => {}) })), ...list];
        }
        this.contextMenu.show(list, r.left, r.bottom);
      };
    }
  }

  syncMenuChecks() {
    const v = this.prefs.view;
    const checks = {
      viewBeside: this.layoutNow() === "beside", viewPrint: this.layoutNow() === "print", togglePages: this.typesetPagesShown(), toggleNav: !!v.navigation, toggleBreakMarks: this.breakMarks(),
      markupAll: (v.markup || "all") === "all", markupSimple: v.markup === "simple", markupNone: v.markup === "none", markupOriginal: v.markup === "original",
      toggleComments: !!v.comments, ...(this.together.on ? { toggleOtherCursors: v.otherCursors !== false } : {}), toggleSubmission: !!this.settings.submission, toggleNumbering: this.numberedHeadings(), toggleJustify: !this.settings.raggedRight, toggleHyphenate: !!this.settings.hyphenate, toggleFigrefs: this.prefs.figrefs !== false, toggleHouseStyle: this.prefs.houseStyle !== false, toggleOrdinals: this.prefs.ordinals !== false, abbreviations: !!this.abbrevPane && this.abbrevPane.visible, toggleItalics: this.prefs.italicAuto !== false, trackToggle: isSuggestChangesEnabled(this.view.state),
      toggleMiniToolbar: this.prefs.miniToolbar !== false, toggleRibbonAuto: this.prefs.ribbonAuto !== false, toggleRibbonCompact: this.prefs.ribbonCompact !== false,
      refsPane: !!this.refPane && this.refPane.visible,
      themeLight: this.prefs.theme === "light", themeDark: this.prefs.theme === "dark", themeSystem: (this.prefs.theme || "system") === "system",
      togglePageWhite: !!this.prefs.pageWhite || !this.ownTheme(),
      ...Object.fromEntries((this.info?.themes || []).map((t) => [`theme_${t.id}`, (this.prefs.theme || "system") === t.id])),
      ...Object.fromEntries(Object.keys(ACCENTS).map((k) => [`accent_${k}`, (this.prefs.accent || "blue") === k])),
      ...Object.fromEntries(GLASS_LEVELS.map(([k]) => [`glass_${k}`, glassLevel(this.prefs.glass) === k])),
      ...Object.fromEntries(Object.keys(MARK_COLOURS).map((k) => [`commentColour_${k}`, markKey(this.prefs.commentColour, COMMENT_DEFAULT) === k])),
      ...Object.fromEntries(Object.keys(MARK_COLOURS).map((k) => [`findColour_${k}`, markKey(this.prefs.findColour, FIND_DEFAULT) === k])),
      citeViewJournal: this.prefs.citeView !== "author-year", citeViewAuthorYear: this.prefs.citeView === "author-year",
      ...versions.menuChecks(this),   // (View ▸ Version: versions.js)
      toggleGrammarLive: !!this.grammar && this.grammar.prefs().live, grammarPane: !!this.grammarPane && this.grammarPane.visible, toggleSpelling: this.prefs.spelling !== false, toggleCompletion: this.prefs.completion !== false,
      insertToc: cmd.hasToc(this.view.state, "contents"), insertListFigures: cmd.hasToc(this.view.state, "figures"), insertListTables: cmd.hasToc(this.view.state, "tables"),
      insertIndex: cmd.hasToc(this.view.state, "index"), todoList: !!this.todoPane && this.todoPane.visible,
      ...(agentsOn(this.prefs) ? { [AGENTS_ACTION]: !!this.agentsPane && this.agentsPane.visible } : {}),
    };
    const key = JSON.stringify(checks);
    if (key !== this.lastChecks) { this.lastChecks = key; call("set_menu_checks", checks).catch(() => {}); }
  }

  // The menu bar's Edit items: a text field or the editor does cut, copy, paste itself
  menuEdit(action) {
    const el = document.activeElement;
    const inField = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "MATH-FIELD");
    if (["cut", "copy", "paste", "selectAll", "delete"].includes(action)) {
      if (inField) return true;
      if (action === "selectAll") { this.view.dispatch(this.view.state.tr.setSelection(new AllSelection(this.view.state.doc))); return false; }
      return true;   // the web view's own: ProseMirror handles the clipboard events
    }
    if (inField && !(["undo", "redo"].includes(action) && this.comments.undoIsTexts(el))) return true;
    this.run(action);
    return false;
  }
}
