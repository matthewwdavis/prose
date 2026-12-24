// Writing together: the other person's cursor and selection in the text. Where they are is livepeople.js's to work out
// and livesession.js's to know (places); here they're drawn, as decorations: never part of the document, so not saved,
// copied, printed or exported, and nothing in them to select. View ▸ Other People's Cursors shows and hides them.
//
// The caret is an empty element kept from one drawing to the next (one for each person); its name is put there by
// together.css, so there's no text of it in the page. The name shows when they arrive and when they go somewhere else,
// for a moment, and under the pointer; not beside your own cursor, where you're reading.

import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { CellSelection } from "prosemirror-tables";

export const cursorsKey = new PluginKey("cursors");
const NAMED = 1800;   // how long the name stays, ms

export const cursorsOn = (app) => app.prefs?.view?.otherCursors !== false;

/** Drawn again: someone's cursor has moved, come or gone. Not while a letter is being composed: soon after it, then. */
export function drawCursors(session) {
  const { app } = session, { view } = app;
  if (session.over || app.live !== session || !cursorsKey.getState(view.state)) return;
  if (view.composing) { session.drawSoon ||= setTimeout(() => { session.drawSoon = null; drawCursors(session); }, 200); return; }
  const next = placesIn(session, view.state);
  if (JSON.stringify(next) === JSON.stringify(cursorsKey.getState(view.state).places)) return;
  redrawCursors(session);
}
export const redrawCursors = (session) => session.app.rawDispatch(session.app.view.state.tr.setMeta(cursorsKey, true).setMeta("addToHistory", false).setMeta("noDirty", true));

const placesIn = (session, state, unconfirmed = state["collab$"]?.unconfirmed || []) => (cursorsOn(session.app) ? session.places(unconfirmed.map((x) => x.step)) : []);

export function cursorsPlugin(session) {
  const carets = new Map();   // sender -> the element
  const caret = (p) => {
    let el = carets.get(p.id);
    if (!el) { el = document.createElement("span"); el.setAttribute("aria-hidden", "true"); carets.set(p.id, el); }
    if (el.dataset.name !== p.name || el.dataset.who !== String(p.colour)) { el.className = `their-caret who-${p.colour}`; el.dataset.name = p.name || "?"; el.dataset.who = String(p.colour); }
    return el;
  };
  const draw = (doc, places) => {
    const size = doc.content.size, out = [], who = (p, what) => ({ class: `${what} who-${p.colour}` });
    for (const p of places) {
      const a = Math.min(p.a, size), h = Math.min(p.h, size), from = Math.min(a, h), to = Math.max(a, h);
      try {
        if (p.kind === "c") {
          CellSelection.create(doc, a, h).forEachCell((cell, pos) => out.push(Decoration.node(pos, pos + cell.nodeSize, who(p, "their-cell"))));
          continue;
        }
        const node = p.kind === "n" ? doc.nodeAt(from) : null;
        if (node && !node.isText && from + node.nodeSize === to) out.push(Decoration.node(from, to, { ...who(p, "their-node"), "data-their-name": p.name || "?" }));
        else {
          if (to > from) out.push(Decoration.inline(from, to, who(p, "their-selection")));
          if (doc.resolve(h).parent.inlineContent) out.push(Decoration.widget(h, () => caret(p), { key: `caret ${p.id}`, side: 10, marks: [], ignoreSelection: true }));
        }
      } catch { /* (a table that's no longer one, at this moment: drawn with their next move) */ }
    }
    return DecorationSet.create(doc, out);
  };
  return new Plugin({
    key: cursorsKey,
    state: {
      init: () => ({ places: [], set: DecorationSet.empty }),
      apply(tr, prev, old, now) {
        const come = tr.getMeta("collab$");
        if (!come && !tr.getMeta(cursorsKey) && !tr.docChanged) return prev;
        const places = come || tr.getMeta(cursorsKey) ? placesIn(session, now, come?.unconfirmed)
          : prev.places.map((p) => ({ ...p, a: tr.mapping.map(p.a, -1), h: tr.mapping.map(p.h, -1) }));
        return places.length || prev.places.length ? { places, set: draw(tr.doc, places) } : prev;
      },
    },
    props: { decorations(state) { return this.getState(state).set; } },
    view: (view) => {
      const timers = new Map(), seen = new Map();
      const name = (id, ms = NAMED) => {
        const el = carets.get(id);
        if (!el) return;
        el.classList.add("named");
        clearTimeout(timers.get(id));
        timers.set(id, setTimeout(() => el.classList.remove("named"), ms));
      };
      session.nameCursor = name;
      const over = (e) => {
        for (const el of carets.values()) {
          if (!el.isConnected) continue;
          const r = el.getBoundingClientRect();
          el.classList.toggle("pointed", e.clientX > r.left - 6 && e.clientX < r.right + 6 && e.clientY > r.top - 2 && e.clientY < r.bottom + 2);
        }
      };
      const out = () => { for (const el of carets.values()) el.classList.remove("pointed"); };
      view.dom.addEventListener?.("mousemove", over);
      view.dom.addEventListener?.("mouseleave", out);
      return {
        update(v, before) {
          const { selection, doc } = v.state, now = cursorsKey.getState(v.state);
          if (selection !== before.selection || doc !== before.doc) session.pace.ask();
          if (!now || now === cursorsKey.getState(before)) return;
          for (const p of now.places) {
            const $h = doc.resolve(Math.min(p.h, doc.content.size)), block = $h.depth ? $h.before() : 0, was = seen.get(p.id), mapped = was;
            // (somewhere else than the paragraph they were in, and not beside your own cursor)
            if (mapped === undefined || (mapped.node !== $h.parent && mapped.block !== block)) if (!selection.$head.sameParent($h)) name(p.id);
            seen.set(p.id, { block, node: $h.parent });
          }
          for (const id of seen.keys()) if (!now.places.some((p) => p.id === id)) seen.delete(id);
        },
        destroy() {
          for (const t of timers.values()) clearTimeout(t);
          clearTimeout(session.drawSoon);
          view.dom.removeEventListener?.("mousemove", over);
          view.dom.removeEventListener?.("mouseleave", out);
        },
      };
    },
  });
}

/** Their cursor brought into view, with its name: yours stays where it is. Whether there is one. */
export function goToCursor(session, id) {
  const { app } = session, state = cursorsKey.getState(app.view.state);
  const p = state?.places.find((x) => x.id === id) || session.places((app.view.state["collab$"]?.unconfirmed || []).map((x) => x.step)).find((x) => x.id === id);
  if (!p) return false;
  app.comments.centre(Math.min(p.h, app.view.state.doc.content.size));
  session.nameCursor?.(id, 4000);
  return true;
}
