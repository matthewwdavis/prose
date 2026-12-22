// A linked reference edited where it stands (21 Dec 2026, figures; 22 Dec, tables, equations, data
// files and headings, whose words refwords.js reads):
//
// - Backspace straight after it takes off one character, as in text: "Extended Data Fig. 4" becomes
//   "Extended Data Fig. ", still marked as a reference while the cursor is in it, and the number typed
//   there links to that figure (as a typed reference does, figrefs.js, or here when the cursor leaves
//   it, its number in a list, "Figs. 2 and 4", too). Its panel letters come off first (panelrefs.js
//   peelPanels). Escape puts the reference back as it was; so does ⌘Z.
// - A number with no such figure stays as the text typed, underlined, its tooltip saying why, and said
//   once; it links itself when that figure is placed (the link pass; for a table, equation or data
//   file, the plugin here, while the document is open).
// - Right-click: Change Figure…, Change Panels…, Remove Link (contextmenu.js); Change Table… and so on.
//   A removed link's text is marked (schema plainref), so nothing links it again, till Link to Its
//   Figure (Table, Equation…) on the same menu.

import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { closeHistory } from "prosemirror-history";
import { suggestChangesKey } from "@handlewithcare/prosemirror-suggest-changes";
import { schema, newId } from "./schema.js";
import { computeNumbers, xrefLabel, textPlace, itemKind } from "./numbering.js";
import { planTyping, finishTyped, contextFor, convert, panelsText, lettersOfFigure } from "./figrefs.js";
import { refText, refPanels, setPanels, describeKeys, WRITTEN_META } from "./panelrefs.js";
import { refGroup, groupOfKind, readRef, goneOn, kindOfText, NOUN, TITLE } from "./refwords.js";
import { openDialog, esc } from "./dialogs.js";

const N = schema.nodes, M = schema.marks;
export const refEditKey = new PluginKey("refEdit");
const isFigure = (id) => refGroup(id) === "figure";
const tracked = (n) => n.marks.some((m) => m.type.name === "deletion");

// A reference as it reads where it stands, its letters left out: "Extended Data Fig. 4", "Figure 2"
function labelAt(doc, pos, node, nums = computeNumbers(doc)) {
  const $p = doc.resolve(pos);
  return xrefLabel(node.attrs.target, nums, node.attrs.form, textPlace($p.parent.textBetween(0, $p.parentOffset, null, "￼"), $p.parentOffset));
}

// ---------------------------------------------------------------------------------------------
// 1. Backspace straight after a reference (a figure's letters gone already): written out as text, its
// last character taken off, and edited there
export function editRef(state, dispatch) {
  const sel = state.selection;
  const before = sel.empty ? sel.$from.nodeBefore : null;
  if (!before || before.type !== N.xref || before.attrs.panels || !refGroup(before.attrs.target) || tracked(before)) return false;
  if (!dispatch) return true;
  const at = sel.from - 1, nums = computeNumbers(state.doc);
  const label = labelAt(state.doc, at, before, nums);
  const text = label.includes("??") ? label.slice(0, label.indexOf("??")) : label.slice(0, -1);
  const tr = state.tr;
  closeHistory(tr);
  if (text) tr.replaceWith(at, sel.from, schema.text(text, before.marks)); else tr.delete(at, sel.from);
  tr.setSelection(TextSelection.create(tr.doc, at + text.length));
  tr.setStoredMarks(before.marks);
  tr.setMeta(WRITTEN_META, { at, size: text.length }).setMeta(refEditKey, { start: { text, node: before, kind: itemKind(before.attrs.target, nums) } });
  dispatch(tr.scrollIntoView());
  return true;
}

// With Track Changes on, a reference written out by Backspace stays before its text, struck out, and the
// cursor is left between the two: where it belongs, after the text put in; null when it's there already
function trackedEnd(tr, old, doc) {
  const w = tr.getMeta(WRITTEN_META);
  return w && doc.content.size === old.content.size + w.size ? w.at + 1 + w.size : null;
}

const textIn = (doc, a, b) => doc.textBetween(a, b, "\n", "￼");
const NUMBER = /^(S?)(\d+(?:\.\d+)*)(?=[a-zA-Z](?![\p{L}\p{N}])|[^\p{L}\p{N}]|$)/u;
const NONE = "no number";
const marksIn = (doc, pos) => (doc.nodeAt(pos) ? doc.nodeAt(pos).marks : []);

// What's wrong with an edited reference left as text, in words
function trouble(why, text) {
  return why === NONE ? "This figure reference has no number, so it isn’t linked: type one after it"
    : `There’s no ${text} in this document, so this isn’t linked: change the number, or it links itself once that figure is placed`;
}

// The same for a reference that isn't a figure's (refwords.js readRef: r)
function troubleWith(r, text, kind) {
  const noun = NOUN[groupOfKind(r.kind || kind)];
  if (r.none === "empty") return `This ${noun} reference has no number, so it isn’t linked: type one after it`;
  if (r.none === "words") return `No heading here reads “${text}”, so this isn’t linked: type a heading’s words, or undo to put the reference back`;
  if (r.none === "page") return "A page number typed by hand isn’t linked, so it won’t follow its heading: undo to put the reference back";
  return `There’s no ${text} in this document, so this isn’t linked: change the number, or it links itself if you add that ${noun} while the document is open`;
}
// (an equation's bracket not closed yet: "equation (9")
const closed = (t) => (t.includes("(") && !t.includes(")") ? `${t})` : t);

// The text at `from` made the cross-reference it reads as (r: readRef), a step of its own and not a
// tracked change (the text it's made of is one already, with Track Changes on)
function linkRead(state, from, r) {
  const tr = state.tr, attrs = { ...r.attrs };
  if (r.heading) {   // (a heading referred to for the first time gets its id, as from the dialog)
    attrs.target = newId(r.heading.supp ? "snote" : "sec");
    tr.setNodeMarkup(r.heading.pos, null, { ...r.heading.node.attrs, id: attrs.target }, r.heading.node.marks);
  }
  tr.replaceWith(from, from + r.end, N.xref.create(attrs, null, M.plainref.removeFromSet(marksIn(state.doc, from))));
  return closeHistory(tr).setMeta(suggestChangesKey, { skip: true });
}

export function refEditPlugin(opts) {
  // Done with the edit: linked to the figure its number names now, or marked as naming none
  const finish = (view, edit) => {
    const st = view.state, now = refEditKey.getState(st);
    if (!now || now.edit !== edit || view.composing) return;
    const { from, to, node, kind } = edit;
    const end = (bad = null) => view.dispatch(view.state.tr.setMeta(refEditKey, { end: true, bad }).setMeta("addToHistory", false));
    let linked = false;
    st.doc.nodesBetween(from, to, (n) => { if (n.type === N.xref) linked = true; return true; });
    if (linked) return end();
    const t = textIn(st.doc, from, to);
    if (!/\S/.test(t)) return end();
    if (!isFigure(node.attrs.target)) {
      const r = readRef(st.doc, t, { node });
      if (!r) return end();   // (words now: ordinary text)
      if (r.attrs) return view.dispatch(linkRead(st, from, r).setMeta(refEditKey, { end: true }));
      const why = troubleWith(r, closed(t.slice(0, r.end).trim()), kind);
      end({ from, to: from + r.end, why, node, kind, waits: r.none === "number" });
      if (opts.notify) opts.notify(why);
      return;
    }
    const ctx = opts.context(st.doc);
    const caret = st.selection.empty && st.selection.from === to;
    let shown = null;   // (the reference as text, when its number names no figure)
    if (node.attrs.form === "number") {
      const m = NUMBER.exec(t);
      if (!m) return end();   // (words now: ordinary text)
      const nums = computeNumbers(st.doc);
      let id = null;
      for (const [x, n] of nums[kind] || []) if (String(n) === m[2]) id = x;
      if (id) {
        const tr = st.tr.replaceWith(from, from + m[0].length, N.xref.create({ target: id, form: "number" }, null, marksIn(st.doc, from)));
        closeHistory(tr);
        return view.dispatch(tr.setMeta(suggestChangesKey, { skip: true }).setMeta(refEditKey, { end: true }));
      }
      shown = { from, to: from + m[0].length, text: xrefWords(kind, m[2]) };
    } else {
      const start = st.doc.resolve(from).start();
      const s = st.doc.resolve(from).parent.textBetween(0, st.doc.resolve(from).parent.content.size, "\n", "￼");
      for (let k = to; k > from; k--) {
        const i = k - start;
        if (!/[\p{L}\p{N})′″‴]/u.test(s[i - 1] || "") || /[\p{L}\p{N}]/u.test(s[i] || "") || !/\d/.test(s.slice(from - start, i))) continue;
        const p = planTyping(st, k, " ", ctx);
        if (p && p.linked && p.from >= from) {
          finishTyped(view, p, caret && k === to);
          return view.dispatch(view.state.tr.setMeta(refEditKey, { end: true }).setMeta("addToHistory", false));
        }
        shown = { from, to: k, text: s.slice(from - start, i) };
        break;
      }
      // (no number typed: the reference's own words left are marked; anything else is ordinary text now)
      if (!shown && /(?:^|[ \u00A0])Figs?(?:ures?)?\.?[ \u00A0]*$/i.test(t)) shown = { from, to, text: t.trim(), none: true };
    }
    if (!shown) return end();
    const why = trouble(shown.none ? NONE : "", shown.text);
    end({ from: shown.from, to: shown.to, why, node, kind });
    if (opts.notify) opts.notify(why);
  };
  // A table, equation or data file put in that a number marked before names: linked now, as the link
  // pass does a figure's
  const linkWaiting = (view) => {
    if (view.composing) return;
    for (const b of refEditKey.getState(view.state).bad) {
      const r = b.waits ? readRef(view.state.doc, b.text, { node: b.node }) : null;
      if (r && r.attrs) return view.dispatch(linkRead(view.state, b.from, r));   // (the next one after this change)
    }
  };
  // (the words a number in a list stands for: "Extended Data Fig. 9")
  const xrefWords = (kind, n) => {
    const nums = { fig: new Map(), sfig: new Map(), efig: new Map(), tbl: new Map(), eq: new Map(), kindOf: new Map([["fig-none", kind]]) };
    nums[kind] = new Map([["fig-none", n]]);
    return xrefLabel("fig-none", nums, "label");
  };

  return new Plugin({
    key: refEditKey,
    state: {
      init: () => ({ edit: null, bad: [] }),
      apply(tr, prev, old, state) {
        const meta = tr.getMeta(refEditKey);
        if (!tr.docChanged && !meta) return prev;
        let { edit, bad } = prev;
        if (tr.docChanged) {
          const moved = (x) => ({ ...x, from: tr.mapping.map(x.from, -1), to: tr.mapping.map(x.to, 1) });
          const whole = (x) => x.to >= x.from && x.to <= state.doc.content.size && state.doc.resolve(x.from).sameParent(state.doc.resolve(x.to)) && state.doc.resolve(x.from).parent.inlineContent;
          // (its text changed somewhere else, or an undo put the reference back: no edit)
          if (edit) { edit = moved(edit); if (!whole(edit) || (edit.from === edit.to && !(state.selection.empty && state.selection.from === edit.from))) edit = null; }
          // (a heading's words all taken off: what's typed there next is words, not a heading looked for)
          if (edit && edit.from === edit.to && refGroup(edit.node.attrs.target) === "heading") edit = null;
          const kept = [];
          for (const b0 of bad) {
            const b = moved(b0);
            if (!whole(b) || b.from === b.to) continue;
            const t = textIn(state.doc, b.from, b.to);
            if (t === b.text) kept.push(b);
            // (changed: edited again, where the cursor is; else read again as it is now)
            else if (!edit && !t.includes("￼") && state.selection.empty && state.selection.from >= b.from && state.selection.from <= b.to) edit = { from: b.from, to: b.to, node: b.node, kind: b.kind };
          }
          bad = kept;
        }
        if (meta && meta.end) edit = null;
        if (meta && meta.start) {
          const to = trackedEnd(tr, old.doc, state.doc) ?? state.selection.from, from = to - meta.start.text.length;
          edit = from >= 0 && textIn(state.doc, from, to) === meta.start.text ? { from, to, node: meta.start.node, kind: meta.start.kind } : null;
        }
        if (meta && meta.bad) bad = [...bad.filter((b) => b.to <= meta.bad.from || b.from >= meta.bad.to), { ...meta.bad, text: textIn(state.doc, meta.bad.from, meta.bad.to) }];
        return { edit, bad };
      },
    },
    appendTransaction(trs, old, state) {
      const tr = trs.find((x) => x.getMeta(WRITTEN_META));
      const at = tr && trs[trs.length - 1] === tr ? trackedEnd(tr, old.doc, state.doc) : null;
      return at === null || (state.selection.empty && state.selection.from === at) ? null
        : state.tr.setSelection(TextSelection.create(state.doc, at));
    },
    props: {
      decorations(state) {
        const { edit, bad } = refEditKey.getState(state);
        const out = bad.map((b) => Decoration.inline(b.from, b.to, { class: "xref-none", title: b.why }));
        if (edit && edit.to > edit.from) out.push(Decoration.inline(edit.from, edit.to, { class: "xref-editing" }, { inclusiveEnd: true }));
        return out.length ? DecorationSet.create(state.doc, out) : null;
      },
      // Escape while editing one: the reference as it was
      handleKeyDown(view, event) {
        if (event.key !== "Escape") return false;
        const { edit } = refEditKey.getState(view.state);
        if (!edit) return false;
        const tr = view.state.tr.replaceWith(edit.from, edit.to, edit.node);
        tr.setSelection(TextSelection.create(tr.doc, edit.from + 1));
        view.dispatch(closeHistory(tr).setMeta(refEditKey, { end: true }));
        return true;
      },
      handleDOMEvents: {
        blur(view) {
          const { edit } = refEditKey.getState(view.state);
          if (edit) queueMicrotask(() => finish(view, edit));
          return false;
        },
      },
    },
    view: () => ({
      update(view, prev) {
        const { edit, bad } = refEditKey.getState(view.state);
        if (!edit) {
          if (prev && prev.doc !== view.state.doc && bad.some((b) => b.waits)) queueMicrotask(() => linkWaiting(view));
          return;
        }
        const sel = view.state.selection;
        const away = !sel.empty || sel.from < edit.from || sel.from > edit.to;
        // (something typed after its number: a space, a bracket, a comma)
        const text = textIn(view.state.doc, edit.from, edit.to);
        const done = !away && sel.from === edit.to && (text.includes("￼") || (!isFigure(edit.node.attrs.target) ? goneOn(view.state.doc, text, edit.node) : /\d[a-zA-Z]?[^\p{L}\p{N}.(–-]$/u.test(text)));
        if (away || done) queueMicrotask(() => finish(view, edit));
      },
    }),
  });
}

// ---------------------------------------------------------------------------------------------
// 2. The right-click menu

// The link of the reference at pos taken out: its text as it reads, never linked again by itself
export function unlinkRef(state, pos) {
  const node = state.doc.nodeAt(pos);
  if (!node || node.type !== N.xref) return null;
  const nums = computeNumbers(state.doc);
  const text = labelAt(state.doc, pos, node, nums) + panelsText(node, xrefLabel(node.attrs.target, nums, "number"));
  const marks = refGroup(node.attrs.target) && node.attrs.form !== "page" ? M.plainref.create().addToSet(node.marks) : node.marks;   // (a page's number: nothing to link it by)
  const tr = state.tr.replaceWith(pos, pos + 1, schema.text(text, marks));
  tr.setSelection(TextSelection.create(tr.doc, pos + text.length));
  return closeHistory(tr);
}

// Text whose link was removed, at pos: {from, to}, or null
export function plainRefAt(doc, pos) {
  const $p = doc.resolve(pos);
  if (!$p.parent.inlineContent) return null;
  let found = null;
  $p.parent.forEach((c, off) => {
    const a = $p.start() + off, b = a + c.nodeSize;
    if (!c.isText || !M.plainref.isInSet(c.marks)) return;
    if (found && found.to === a) found.to = b; else if (!found || found.to < pos) found = { from: a, to: b };
  });
  return found && found.from <= pos && pos <= found.to ? found : null;
}

// What that text is a reference to, by its words, or by the list a number alone is in: its kind (refwords.js)
function plainKind(doc, { from, to }) {
  const $a = doc.resolve(from), nums = computeNumbers(doc);
  let s = "", at = 0;
  $a.parent.forEach((c, off) => {
    if (off === $a.parentOffset) at = s.length;
    s += c.isText ? c.text : c.type === N.xref ? xrefLabel(c.attrs.target, nums, c.attrs.form) : "￼";
  });
  const text = textIn(doc, from, to);
  return kindOfText(text, s.slice(0, at), s.slice(at + text.length));
}

// Linked again: {tr, linked}
export function relinkRef(state, range, context) {
  const kind = plainKind(state.doc, range);
  if (kind !== "figure") {
    const text = textIn(state.doc, range.from, range.to);
    const r = readRef(state.doc, text, { kind: kind === "heading" ? null : kind });
    if (r && r.attrs && r.end === text.trimEnd().length) return { tr: linkRead(state, range.from, r), linked: true };
    return { tr: closeHistory(state.tr.removeMark(range.from, range.to, M.plainref)), linked: false };
  }
  const tr = state.tr.removeMark(range.from, range.to, M.plainref);
  const res = convert(state.apply(state.tr.removeMark(range.from, range.to, M.plainref)), { ...context(tr.doc), linkOnly: true }, range.from, range.to);
  if (res) for (const step of res.tr.steps) tr.step(step);
  return { tr: closeHistory(tr), linked: !!res };
}

// Right-click ▸ Change Panels…: the letters after the number, in the journal's way whatever's typed
async function changePanels(app, pos) {
  const context = (doc) => contextFor(doc, app.journal());
  const node = app.view.state.doc.nodeAt(pos);
  if (!node || node.type !== N.xref) return;
  const nums = computeNumbers(app.view.state.doc);
  const name = xrefLabel(node.attrs.target, nums, "label");
  const known = lettersOfFigure(app.view.state.doc, node.attrs.target);
  const body = `<label class="field">Panels of ${esc(name)}<input type="text" class="ref-panels" value="${esc(panelsText(node, ""))}" placeholder="b, or b,c, or b–d"></label>
    <p class="note">${known ? `${esc(name)} has panels ${esc(describeKeys([...known].sort()))}. ` : ""}Empty: the figure as a whole.</p>`;
  const typed = await openDialog({ title: "Change Panels", body, width: 400,
    buttons: [{ label: "Cancel", value: null }, { label: "Change", value: (d) => d.querySelector(".ref-panels").value.trim(), primary: true }],
    validate: (v) => (setPanels(app.view.state, pos, v, context(app.view.state.doc)) ? null : `“${v}” isn’t panel letters: type them as b, b,c or b–d`) });
  if (typed !== null && app.view.state.doc.nodeAt(pos)?.type === N.xref) {
    const tr = setPanels(app.view.state, pos, typed, context(app.view.state.doc));
    if (tr) app.view.dispatch(closeHistory(tr));
    const now = app.view.state.doc.nodeAt(pos);
    const gone = known && now ? refPanels(now).filter((p) => !known.has(p.charAt(0))) : [];
    if (gone.length) app.flash(`${name} has no panel ${gone.join(", ")} (its panels: ${describeKeys([...known].sort())})`, 6000);
  }
  app.view.focus();
}

// What right-click offers on a cross-reference
export function refMenuItems(app, pos) {
  const node = app.view.state.doc.nodeAt(pos);
  if (!node || node.type !== N.xref) return [];
  const group = refGroup(node.attrs.target), nums = computeNumbers(app.view.state.doc);
  const text = group === "figure" ? refText(node, nums) : xrefLabel(node.attrs.target, nums, node.attrs.form === "plural" ? "plural" : "label");
  const unlink = () => { const tr = unlinkRef(app.view.state, pos); if (tr) app.view.dispatch(tr); app.view.focus(); };
  return [
    ...(group ? [{ label: `Reference to ${text}`, disabled: true },
      { label: `Change ${TITLE[group]}…`, run: () => app.editXref(pos, { only: group }) },
      ...(group === "figure" ? [{ label: "Change Panels…", run: () => changePanels(app, pos) }] : [])]
      : [{ label: "Change Reference…", run: () => app.editXref(pos) }]),
    { label: "Remove Link", run: unlink },
  ];
}

// … and on text whose link was removed
export function plainRefMenuItems(app, pos) {
  const range = plainRefAt(app.view.state.doc, pos);
  if (!range) return [];
  const kind = plainKind(app.view.state.doc, range), group = groupOfKind(kind) || kind;
  return [{ label: `Link to Its ${TITLE[group]}`, run: () => {
    const res = relinkRef(app.view.state, range, (doc) => contextFor(doc, app.journal()));
    app.view.dispatch(res.tr);
    if (!res.linked) app.flash(group === "figure" ? "There’s no such figure in this document: the text links itself once it’s placed" : `There’s no such ${NOUN[group]} in this document, so the text isn’t linked`, 6000);
    app.view.focus();
  } }];
}
