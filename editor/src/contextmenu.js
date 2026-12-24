// The right-click menu, as Word's: for a misspelled word the spelling checker's suggestions and Learn
// Spelling (the Mac's own checker, the one behind the red underlines), then Cut, Copy, Paste, New
// Comment and Link, and what fits where you clicked: a figure's Crop and Replace Picture, a table's
// rows and columns, a link, a citation.

import { TextSelection, NodeSelection } from "prosemirror-state";
import { canMove } from "./movefigure.js";
import { call } from "./rpc.js";
import { IS_MAC } from "./keys.js";
import { schema } from "./schema.js";
import { cropping, labels, objectLabel } from "./nodeviews.js";
import { linkRange } from "./commands.js";
import { isBackMatter } from "./headings.js";
import { supplementOf, inSupplement, partChoices } from "./supplement.js";
import { chapterAt } from "./chapters.js";
import { labelStyle } from "./numbering.js";
import { wordAt, neighbours, quickSynonyms } from "./words.js";
import { keyLabel } from "./keys.js";
import { cardSelection, messageText } from "./cardcopy.js";
import { copyText } from "./resubmit.js";
import { replaceFigureFile, linkToMosaic, linkable } from "./mosaicfigs.js";
import { prevWord } from "./grammarcore.js";
import { leaveOutLabel } from "./leaveout.js";
import { formMenuItems } from "./citeforms.js";
import { termMenuItems } from "./termspane.js";
import { contextItem as versionItem } from "./versions.js";
import { entriesAt } from "./indexentries.js";
import { labelMenuItems } from "./legendlabels.js";
import { refMenuItems, plainRefMenuItems } from "./refedit.js";
import { placeMenuItems, placeLimits } from "./figureplace.js";

export { wordAt };

const N = schema.nodes;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// The table (with its caption) or numbered equation the selection is in or on: its position, or null
function objectAt(state, sel) {
  if (sel.node && (sel.node.type === N.table_figure || sel.node.type === N.math_display || sel.node.type === N.figure)) return sel.from;
  for (let d = sel.$from.depth; d > 0; d--) if (sel.$from.node(d).type === N.table_figure) return sel.$from.before(d);
  return null;
}

// The figure a DOM element belongs to: its document position, or null
function figurePos(view, el) {
  let found = null;
  view.state.doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (node.type === N.figure) { if (view.nodeDOM(pos) === el) found = pos; return false; }
    return !node.isTextblock;
  });
  return found;
}

export class ContextMenu {
  constructor(app) {
    this.app = app;
    this.el = null;
    app.view.dom.addEventListener("contextmenu", (e) => this.open(e));
    // Text boxes elsewhere (a comment, the Find bar, a dialog's fields): Cut, Copy, Paste; a comment's
    // card: Copy and Copy Comment
    document.addEventListener("contextmenu", (e) => {
      const card = e.target.closest && e.target.closest(".comment-card");
      if (card && !e.target.closest("textarea, input, button")) { this.openCard(e, card); return; }
      const f = e.target.closest && e.target.closest("textarea, input");
      if (!f || app.view.dom.contains(f) || !(f.tagName === "TEXTAREA" || /^(text|search|url|email|number|tel)$/.test(f.type))) return;
      this.openField(e, f);
    });
    this.onAway = (e) => { if (this.el && !this.el.contains(e.target) && !(this.subEl && this.subEl.contains(e.target))) this.close(); };
    this.onKey = (e) => this.key(e);
  }

  closeSub() {
    if (this.subEl) { this.subEl.remove(); this.subEl = null; this.subFor = null; }
  }

  async openSub(button, it) {
    if (this.subFor === button) return;
    this.closeSub();
    const sub = document.createElement("div");
    sub.className = "context-menu cm-child";
    sub.setAttribute("role", "menu");
    sub.innerHTML = '<div class="cm-item" aria-disabled="true"><span>Looking up…</span></div>';
    document.body.appendChild(sub);
    this.subEl = sub;
    this.subFor = button;
    const place = () => {
      const b = button.getBoundingClientRect(), m = this.el.getBoundingClientRect(), r = sub.getBoundingClientRect();
      const left = m.right + r.width - 4 < window.innerWidth ? m.right - 4 : m.left - r.width + 4;
      sub.style.left = `${Math.max(4, left)}px`;
      sub.style.top = `${Math.max(4, Math.min(b.top - 5, window.innerHeight - r.height - 4))}px`;
    };
    place();
    let items;
    try { items = await it.submenu(); } catch { items = [{ label: "Couldn't look it up", disabled: true }]; }
    if (this.subEl !== sub) return;
    sub.innerHTML = "";
    while (items[items.length - 1] === "-") items.pop();
    for (const x of items) sub.appendChild(this.item(x));
    place();
  }

  close() {
    if (!this.el) return;
    this.closeSub();
    this.el.remove();
    this.el = null;
    document.removeEventListener("mousedown", this.onAway, true);
    window.removeEventListener("keydown", this.onKey, true);
    window.removeEventListener("blur", this.closer);
  }

  async open(e) {
    e.preventDefault();
    this.close();
    const { app } = this, view = app.view;
    const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
    // (a selection made before the click and clicked inside: Leave Out acts on it, else on the paragraph)
    const was = view.state.selection;
    const inSelection = !was.empty && !!at && at.pos >= was.from && at.pos <= was.to;
    // A figure: select it (its picture or its size note, not its caption)
    const figEl = e.target.closest && e.target.closest(".prose-figure");
    let figPos = null;
    // (a cross-reference: selected, so what the menu acts on shows)
    const refEl = e.target.closest && e.target.closest("span.xref");
    let refPos = null;
    if (refEl && view.dom.contains(refEl)) {
      for (const p of [at ? at.inside : -1, view.posAtDOM(refEl, 0), view.posAtDOM(refEl, 0) - 1]) if (refPos === null && p >= 0 && view.state.doc.nodeAt(p)?.type === N.xref) refPos = p;
    }
    if (refPos !== null) view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, refPos)));
    else if (figEl && !e.target.closest(".figure-caption")) {
      figPos = figurePos(view, figEl);
      if (figPos !== null) view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, figPos)));
    } else if (at) {
      // A click outside the selection selects the word there (as Mac apps do; the web view already
      // has), or puts the cursor there; a click inside it keeps it
      const { from, to, empty } = view.state.selection;
      if (empty || at.pos < from || at.pos > to) {
        const w = linkRange(view.state, at.pos) ? null : wordAt(view.state, at.pos);
        view.dispatch(view.state.tr.setSelection(w ? TextSelection.create(view.state.doc, w.from, w.to)
          : TextSelection.near(view.state.doc.resolve(at.pos))));
      }
    }
    view.focus();
    const state = view.state;
    const sel = state.selection;
    const word = figPos === null && refPos === null && at ? wordAt(state, at.pos) : null;
    const link = figPos === null && at ? linkRange(state, at.pos) : null;
    const node = at && at.inside >= 0 ? state.doc.nodeAt(at.inside) : null;
    const citation = node && node.type === N.citation ? at.inside : null;
    let inTable = false;
    for (let d = sel.$from.depth; d > 0; d--) if (sel.$from.node(d).type.name === "table") inTable = true;
    const items = [];
    const sep = () => { if (items.length && items[items.length - 1] !== "-") items.push("-"); };
    // A grammar or style issue clicked (grammar.js): what's wrong, the fixes, Ignore, Turn Off This Rule.
    // (A word the Mac's spelling flagged: its suggestions, Learn Spelling and Ignore come with the
    // spelling checker's answer below, as in any Mac app.)
    const found = figPos === null && at && app.grammar ? app.grammar.at(at.pos) : null;
    const macWord = found && found.mac ? found : null;
    const issue = macWord ? null : found;
    if (issue) {
      items.push({ label: issue.message.length > 90 ? `${issue.message.slice(0, 88)}…` : issue.message, disabled: true });
      for (const sg of issue.suggestions.slice(0, 5)) {
        items.push({ label: sg.kind === "remove" || !sg.text ? "Remove" : sg.kind === "insert" ? `Add “${sg.text}”` : sg.text, run: () => app.grammar.fix(issue, sg) });
      }
      if (issue.exchange) {
        const n = app.grammar.count(issue);
        if (n > 1) items.push({ label: `Replace All (${n})`, run: () => app.grammar.fixAll(issue) });
        items.push({ label: "Ignore", run: () => app.grammar.ignore(issue) });
        items.push({ label: "Spelling Exchanges…", run: () => app.grammar.exchangesDialog() });
      } else {
        items.push({ label: "Ignore", run: () => app.grammar.ignore(issue) });
        items.push({ label: `Turn Off “${issue.ruleName || issue.rule.replace(/([a-z])([A-Z])/g, "$1 $2")}”`, run: () => app.grammar.ruleOff(issue) });
        if (issue.category === "spelling") items.push({ label: "Add to Dictionary", run: () => app.grammar.addWord(issue.problem) });
      }
      sep();
    } else if (figPos === null && !sel.empty && sel.to - sel.from <= 60) {
      // Selected words: a spelling exchange for them, ready to fill in
      const words = state.doc.textBetween(sel.from, sel.to, " ", " ").trim();
      if (words && !/\n/.test(words)) items.push({ label: "Add Spelling Exchange…", run: () => app.grammar.exchangesDialog(words) });
    }
    // A cross-reference: Change Figure… (Table…, Equation…), Change Panels…, Remove Link; one whose link was removed: linked again (refedit.js)
    const refItems = refPos !== null ? refMenuItems(app, refPos) : figPos === null && at ? plainRefMenuItems(app, at.pos) : [];
    if (refItems.length) { sep(); items.push(...refItems); sep(); }
    // House style changed (or would change) here: Keep as Typed (housekeep.js)
    const keep = figPos === null && at && app.keepTypedAt ? app.keepTypedAt(at.pos) : null;
    if (keep) { items.push({ label: keep.label, run: keep.run }); sep(); }
    if (word) items.push({ id: "spelling", label: "Checking spelling…", disabled: true });
    sep();
    // Synonyms (the Mac's thesaurus, in the word's own form), and the Thesaurus pane
    if (word) {
      const near = neighbours(state, word.from, word.to);
      items.push({ label: "Synonyms", submenu: async () => {
        let r = null;
        try { r = await call("thesaurus", word.text, near.left, near.right); } catch { r = null; }
        const list = quickSynonyms(r);
        const replace = (t) => () => {
          if (view.state.doc.textBetween(word.from, word.to, "", "") === word.text) view.dispatch(view.state.tr.insertText(t, word.from, word.to).scrollIntoView());
          view.focus();
        };
        return [...(list.length ? list.map((syn) => ({ label: syn.text, run: replace(syn.text) })) : [{ label: "No Synonyms", disabled: true }]), "-",
          { label: "Thesaurus…", keys: "⇧F7", run: () => app.thesaurus.open({ ...word, ...near }) }];
      } });
      sep();
    }
    items.push({ label: "Cut", keys: "⌘X", disabled: sel.empty, run: () => this.edit("cut") });
    items.push({ label: "Copy", keys: "⌘C", disabled: sel.empty, run: () => this.edit("copy") });
    items.push({ label: "Copy as LaTeX", disabled: sel.empty, run: () => app.run("copyLatex") });   // (latexio.js)
    items.push({ label: "Paste", keys: "⌘V", run: () => this.edit("paste") });
    sep();
    if (figPos !== null) {
      items.push({ label: cropping.view ? "Finish Cropping" : "Crop…", run: () => app.run("cropPicture") });
      items.push({ label: "Replace Picture…", run: () => app.replaceFigure(figPos) });
      // (several figures onto a new PDF or mosaic document at once; one placed as an exported PDF, onto its .mff: mosaicfigs.js)
      items.push({ label: "Replace File…", run: () => replaceFigureFile(app, figPos) });
      if (linkable(app).some((f) => f.pos === figPos)) items.push({ label: "Link to the mosaic document", run: () => linkToMosaic(app, figPos) });
      const fig = app.view.state.doc.nodeAt(figPos);
      if (fig && /\.pdf$/i.test(fig.attrs.asset || "")) items.push({ label: "Choose Page…", run: () => app.chooseFigurePage(figPos) });
      items.push({ label: "Move Up", keys: "⌥↑", disabled: !canMove(state, -1), run: () => app.run("moveItemUp") });
      items.push({ label: "Move Down", keys: "⌥↓", disabled: !canMove(state, 1), run: () => app.run("moveItemDown") });
      // (where on a page it prints: figureplace.js)
      if (fig) items.push({ label: "Position on Page", submenu: async () => placeMenuItems(fig.attrs, placeLimits(state.doc, figPos, app.journal()),
        (change) => app.setPosition(figPos, change), () => app.editPosition(figPos)) });
      sep();
    }
    // A code box: its language
    if (sel.$from.parent.type === N.code_block) {
      items.push({ label: "Code Language…", run: () => app.codeLanguage() });
      sep();
    }
    // A dissertation's chapter from a paper: read-only here
    const chapter = chapterAt(state);
    if (chapter) {
      items.push({ label: "Open Paper", run: () => app.openPaperAt(chapter.pos) });
      items.push({ label: "Chapter Settings…", run: () => app.chapterSettingsAt(chapter.pos) });
      items.push({ label: "Update from Paper Now", run: () => app.refreshChapters([{ path: chapter.node.attrs.path, key: chapter.node.attrs.key }]) });
      items.push({ label: "Unlink from Paper", run: () => app.unlinkChapterAt(chapter.pos) });
      sep();
    }
    // A number from R's values file; a table linked to R's file; a table's notes
    if (node && node.type === N.value && String(node.attrs.source).startsWith("@")) {
      items.push({ label: "From the manuscript: it follows it", disabled: true });
      sep();
    } else if (node && node.type === N.value) {
      const vpos = at.inside, src = node.attrs.source;
      items.push({ label: `${node.attrs.name}, from ${String(src).split(/[\\/]/).pop()}`, disabled: true });
      items.push({ label: "Show File", run: () => call("show_linked_file", src) });
      items.push({ label: "Unlink Value", run: () => app.unlinkValueAt(vpos) });
      sep();
    }
    // A defined term's use: edit the term, or make this one ordinary text (termspane.js)
    if (node && node.type === N.term) {
      items.push(...termMenuItems(app, node, at.inside));
      sep();
    }
    const tablePos = figPos === null ? objectAt(state, sel) : null;
    const tableNode = tablePos !== null ? state.doc.nodeAt(tablePos) : null;
    const linkedTable = tableNode && tableNode.type === N.table_figure && tableNode.attrs.source;
    if (tableNode && tableNode.type === N.table_figure) {
      items.push({ label: "Table Note", run: () => app.run("tableNote") });
      items.push({ label: "Move Up", disabled: !canMove(state, -1), run: () => app.run("moveItemUp") });
      items.push({ label: "Move Down", disabled: !canMove(state, 1), run: () => app.run("moveItemDown") });
      if (linkedTable) {
        items.push({ label: "Show File", run: () => call("show_linked_file", linkedTable.path) });
        items.push({ label: "Update from File Now", run: () => app.checkLinkedData(true) });
        items.push({ label: "Unlink from File", run: () => app.unlinkTableAt(tablePos) });
      }
      sep();
    }
    // A figure, table or numbered equation: into the Supplementary Information, or back into the main text
    const object = figPos !== null ? figPos : objectAt(state, sel);
    if (object !== null && !chapter && !(supplementOf(state.doc) || {}).linked) {
      const name = (labelStyle.supp && labelStyle.supp.title) || "Supplementary Information";
      if (inSupplement(state.doc, object)) items.push({ label: "Move to Main Text", run: () => app.moveObjectToMain(object) });
      else items.push({ label: `Move to ${name}`, run: () => app.moveObjectToSupplement(object) });
    }
    // (a figure or table numbered with the main text's, the supplementary ones or Extended Data: supplement.js partChoices)
    const parts = object !== null && !chapter ? partChoices(state.doc, object) : null;
    if (parts) items.push({ label: "Numbered As", submenu: async () => parts.map((c) => ({ label: c.label, checked: c.checked, run: () => app.setItemPart(object, c.value) })) });
    // (its legend's label, and a panel label clicked: Edit…, Remove, Use Automatic: legendlabels.js)
    let legendOwner = object;
    for (let d = sel.$from.depth; legendOwner === null && d > 0; d--) if (sel.$from.node(d).type === N.figure || sel.$from.node(d).type === N.table_figure) legendOwner = sel.$from.before(d);
    const panelAt = node && node.type === N.panel_label ? at.inside : null;
    const labelItems = legendOwner !== null && !chapter ? labelMenuItems(app, legendOwner, panelAt, labels.nums, objectLabel) : [];
    if (labelItems.length) { items.push(...labelItems); if (!parts) sep(); }
    if (object !== null && !chapter && (parts || !(supplementOf(state.doc) || {}).linked)) sep();
    if (citation !== null) {
      items.push({ label: "Edit Citation…", run: () => app.editCitation(citation) });
      // (how it reads: author in the sentence, in brackets, year only, author only; text before and after: citeforms.js)
      sep();
      items.push(...formMenuItems(app, citation, labels.nums));
      sep();
    }
    // A heading, when headings are numbered: number it or leave it out (back matter never is)
    if (figPos === null && app.numberedHeadings()) {
      for (let d = sel.$from.depth; d > 0; d--) {
        const h = sel.$from.node(d);
        if (h.type !== N.heading) continue;
        const hpos = sel.$from.before(d);
        if (isBackMatter(h.textContent)) items.push({ label: "Back Matter Isn't Numbered", disabled: true });
        else items.push({ label: h.attrs.unnumbered ? "Number This Heading" : "Leave This Heading Unnumbered", run: () => app.toggleHeadingNumber(hpos) });
        sep();
        break;
      }
    }
    // A manuscript with its Response to Reviewers: the selected passage's line numbers, or the passage quoted, in the response
    if (app.settings.response && !sel.empty && figPos === null) {
      items.push({ label: "Line Reference in Response", run: () => app.lineRefToResponse("lines") });
      items.push({ label: "Quote in Response", run: () => app.lineRefToResponse("quote") });
      sep();
    }
    // (text selected in a paragraph: a defined term made of it, termspane.js)
    if (!sel.empty && !sel.node && figPos === null && sel.$from.sameParent(sel.$to) && sel.$from.parent.inlineContent && !sel.$from.parent.type.spec.code) {
      items.push({ label: "Make a Defined Term…", run: () => app.run("insertTerm") });
    }
    items.push({ label: "New Comment", keys: "⌥⌘A", run: () => app.run("newComment") });
    // (a to-do: a comment ticked To-do, todos.js; the index: words already in it, or words selected, indexentries.js)
    items.push({ label: "New To-do", run: () => app.run("newTodo") });
    if (figPos === null && (inSelection || entriesAt(view.state, view.state.selection.from, view.state.selection.to).length)) {
      items.push({ label: "Index Entry…", run: () => app.run("insertIndexEntry") });
    }
    if (link) {
      items.push({ label: "Open Link", run: () => call("open_url", link.href) });
      items.push({ label: "Edit Link…", keys: "⌘K", run: () => app.insertLink(link) });
      items.push({ label: "Remove Link", run: () => view.dispatch(view.state.tr.removeMark(link.from, link.to, schema.marks.link)) });
    } else if (figPos === null && refPos === null) {
      items.push({ label: "Link…", keys: "⌘K", run: () => app.run("insertLink") });
    }
    // Leave Out / Put Back In (leaveout.js): the selection, the figure clicked, else the paragraph
    const loAt = !inSelection && figPos === null && at ? TextSelection.near(state.doc.resolve(at.pos)) : null;
    const lo = leaveOutLabel(loAt ? state.apply(state.tr.setSelection(loAt)) : state);
    if (lo) {
      sep();
      items.push({ label: lo.label, keys: "⌘/", run: () => {
        if (loAt) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(Math.min(loAt.from, view.state.doc.content.size)))));
        app.leaveOutNow(lo.out ? "putBack" : "toggle");
      } });
    }
    // Version ▸ (versions.js): which versions it's in, for a document with versions
    const vItem = versionItem(app, loAt);
    if (vItem) { if (!lo) sep(); items.push(vItem); }
    if (inTable && !linkedTable) {
      sep();
      items.push({ label: "Insert Row Below", run: () => app.run("tableRow") });
      items.push({ label: "Insert Column Right", run: () => app.run("tableColumn") });
      items.push({ label: "Delete Row", run: () => app.run("tableDeleteRow") });
      items.push({ label: "Delete Column", run: () => app.run("tableDeleteColumn") });
      items.push({ label: "Merge Cells", run: () => app.run("tableMerge") });
      items.push({ label: "Split Cell", run: () => app.run("tableSplit") });
    }
    this.show(items, e.clientX, e.clientY);
    if (!word) return;
    // The spelling checker's answer, at the top (none for a word prose knows: a species, an
    // abbreviation, a word in the Dictionary or the scientific dictionary; the Mac's, with the
    // scientific dictionary's nearest words, for the rest)
    const menu = this.el;
    const para = state.doc.resolve(word.from);
    const before = state.doc.textBetween(para.start(), word.from, " ", " ");
    const prev = prevWord(before + word.text, before.length);
    let sp;
    if (!macWord && app.grammar && app.grammar.knownWords().has(word.text, prev)) sp = { misspelled: false, guesses: [] };
    else if (app.grammar) sp = await app.grammar.spellingOf(word.text, prev);
    else { try { sp = await call("spelling", word.text); } catch { sp = { misspelled: false }; } }
    if (this.el !== menu) return;
    // (a suggestion replaces the word as an ordinary edit: Track Changes records it, Undo takes it back)
    const replace = (g) => () => {
      const now = view.state.doc.textBetween(word.from, word.to, "", "");
      if (now === word.text) view.dispatch(view.state.tr.insertText(g, word.from, word.to).scrollIntoView());
      view.focus();
    };
    this.fill(menu, sp, replace, word.text, macWord);
  }

  edit(action, field = null) {
    (field || this.app.view).focus();
    call("edit_action", action).catch(() => {});
  }

  // A text box's menu: spelling for the word the web view selected there (it does, on a right-click),
  // then Cut, Copy, Paste and Select All
  async openField(e, f) {
    e.preventDefault();
    this.close();
    f.focus();
    // (an underlined word right-clicked that the web view didn't select: selected, for its suggestions)
    const hit = f.selectionStart === f.selectionEnd && f.__spelling?.wordAt(e.clientX, e.clientY);
    if (hit) f.setSelectionRange(hit.start, hit.end);
    const a = f.selectionStart ?? 0, b = f.selectionEnd ?? 0;
    const picked = (f.value || "").slice(a, b);
    const word = f.tagName === "TEXTAREA" && /^[\p{L}'’]{2,}$/u.test(picked) ? picked : null;
    const items = [];
    if (word) items.push({ id: "spelling", label: "Checking spelling…", disabled: true }, "-");
    items.push({ label: "Cut", keys: "⌘X", disabled: a === b, run: () => this.edit("cut", f) },
      { label: "Copy", keys: "⌘C", disabled: a === b, run: () => this.edit("copy", f) },
      { label: "Paste", keys: "⌘V", run: () => this.edit("paste", f) }, "-",
      { label: "Select All", keys: "⌘A", run: () => { f.focus(); f.select(); } });
    this.show(items, e.clientX, e.clientY);
    if (!word) return;
    const menu = this.el;
    let sp;
    if (this.app.grammar) sp = await this.app.grammar.spellingOf(word);
    else { try { sp = await call("spelling", word); } catch { sp = { misspelled: false }; } }
    // (Windows, Linux: the box's underlines are Harper's, so its suggestions too; the Mac's checker isn't there)
    if (!sp.misspelled && this.app.grammar) {
      const h = await this.app.grammar.harperSpellingOf(word);
      if (h && h.misspelled) sp = { misspelled: true, guesses: [...new Set([...h.guesses, ...(sp.guesses || [])])].slice(0, 6) };
    }
    if (this.el !== menu) return;
    const replace = (g) => () => {
      if (f.value.slice(a, b) !== word) return;
      f.focus();
      f.setRangeText(g, a, b, "end");
      f.dispatchEvent(new Event("input", { bubbles: true }));
    };
    this.fill(menu, sp, replace, word);
  }

  // A comment's card (cardcopy.js): Copy, for the words selected in it, and Copy Comment, for the
  // whole of the message under the mouse
  openCard(e, card) {
    e.preventDefault();
    this.close();
    const picked = cardSelection(card.parentElement);
    const text = messageText(e.target.closest(".comment-msg") || card.querySelector(".comment-msg"));
    // (Attach to Selection: the comment onto the words selected in the text, anchors.js)
    const id = card.dataset.id;
    this.show([{ label: "Copy", keys: "⌘C", disabled: !picked, run: () => copyText(picked) },
      { label: "Copy Comment", disabled: !text.trim(), run: () => copyText(text) }, "-",
      { label: "Attach to Selection", disabled: this.app.view.state.selection.empty, run: () => this.app.comments.attach(id) },
      // (a to-do or not: todos.js)
      { label: "To-do", checked: !!this.app.comments.threads[id]?.todo, run: () => this.app.comments.setTodo(id, !this.app.comments.threads[id]?.todo) }], e.clientX, e.clientY);
  }

  // The spelling checker's answer, in place of "Checking spelling…" (and Ignore, for a word the Mac's
  // spelling underlined: grammar.js)
  fill(menu, sp, replace, word, flagged = null) {
    const spot = menu.querySelector('[data-id="spelling"]');
    if (!spot) return;
    if (!sp.misspelled && !flagged) {
      if (spot.nextElementSibling?.classList.contains("cm-sep")) spot.nextElementSibling.remove();
      spot.remove();
      return;
    }
    const g = this.app.grammar;
    const extra = (sp.guesses.length ? sp.guesses.map((x) => ({ label: x, bold: true, run: replace(x) })) : [{ label: "No Guesses Found", disabled: true }])
      // (the Mac's dictionary learns a word; elsewhere, prose's own Dictionary, as Harper's issues have it)
      .concat([IS_MAC || !g ? { label: "Learn Spelling", run: () => this.learn(word) } : { label: "Add to Dictionary", run: () => g.addWord(word) }])
      .concat(flagged ? [{ label: "Ignore", run: () => g.ignore(flagged) }] : [])
      // (no scientific dictionary yet: where to get one, as a scientific word is the likeliest one flagged)
      .concat(g && g.sci && !g.sci.installed ? [{ label: "Scientific Dictionary…", run: () => g.dictionaryDialog() }] : []);
    for (const it of extra) spot.before(this.item(it));
    spot.remove();
  }

  async learn(word) {
    await call("learn_spelling", word).catch(() => {});
    this.app.grammar?.learned(word);   // (the Mac's spelling underlines: checked again)
    // (WebKit checks the text again when spelling is switched off and on)
    const dom = this.app.view.dom;
    dom.spellcheck = false;
    setTimeout(() => { dom.spellcheck = true; }, 30);
  }

  item(it) {
    if (it === "-") {
      const s = document.createElement("div");
      s.className = "cm-sep";
      return s;
    }
    const b = document.createElement("button");
    b.className = `cm-item${it.bold ? " cm-bold" : ""}${it.submenu ? " cm-sub" : ""}`;
    b.disabled = !!it.disabled;
    if (it.id) b.dataset.id = it.id;
    if (it.why) { b.dataset.tipName = it.label; b.dataset.tipDesc = it.why; b.title = it.why; }   // (greyed: its callout says why)
    // (a menu bar's item, off the Mac: its tick when it's on)
    b.innerHTML = `${it.checked !== undefined ? `<span class="cm-tick">${it.checked ? "✓" : ""}</span>` : ""}<span>${esc(it.label)}</span>${it.keys ? `<span class="cm-keys">${esc(keyLabel(it.keys))}</span>` : ""}${it.submenu ? '<span class="cm-arrow">▸</span>' : ""}`;
    b.onmousedown = (e) => e.preventDefault();   // (the editor keeps its selection)
    if (it.submenu) {
      let timer = null;
      b.onmouseenter = () => { timer = setTimeout(() => this.openSub(b, it), 120); };
      b.onmouseleave = () => clearTimeout(timer);
      b.onclick = () => this.openSub(b, it);
      b._submenu = it;
    } else {
      b.onmouseenter = () => { if (this.subEl && !this.subEl.contains(b)) this.closeSub(); };
      b.onclick = () => { this.close(); it.run?.(); };
    }
    return b;
  }

  show(items, x, y) {
    const el = document.createElement("div");
    el.className = "context-menu";
    el.setAttribute("role", "menu");
    while (items[items.length - 1] === "-") items.pop();
    for (const it of items) el.appendChild(this.item(it));
    document.body.appendChild(el);
    const r = el.getBoundingClientRect();
    el.style.left = `${Math.max(4, Math.min(x, window.innerWidth - r.width - 4))}px`;
    el.style.top = `${Math.max(4, Math.min(y, window.innerHeight - r.height - 4))}px`;
    this.el = el;
    this.closer = () => this.close();
    document.addEventListener("mousedown", this.onAway, true);
    window.addEventListener("keydown", this.onKey, true);
    window.addEventListener("blur", this.closer);
  }

  key(e) {
    if (!this.el) return;
    const inSub = this.subEl && this.subEl.contains(document.activeElement);
    const items = [...(inSub ? this.subEl : this.el).querySelectorAll(".cm-item:not([disabled])")];
    const i = items.indexOf(document.activeElement);
    if (e.key === "ArrowRight" && i >= 0 && items[i]._submenu) {
      e.preventDefault(); e.stopPropagation();
      const b = items[i];
      this.openSub(b, b._submenu).then(() => this.subEl?.querySelector(".cm-item:not([disabled])")?.focus());
      return;
    }
    if (e.key === "ArrowLeft" && inSub) { e.preventDefault(); e.stopPropagation(); const b = this.subFor; this.closeSub(); b?.focus(); return; }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); this.close(); this.app.view.focus(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault(); e.stopPropagation();
      const n = e.key === "ArrowDown" ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[n]?.focus();
    } else if (e.key === "Enter" && i >= 0) { e.preventDefault(); e.stopPropagation(); items[i].click(); }
  }
}
