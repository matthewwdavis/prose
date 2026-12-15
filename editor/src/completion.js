// Tab completion (Grammar & Spelling ▸ Complete Words): once three letters of a word are typed and
// one word clearly leads, the rest of it shows in grey after the cursor; Tab takes it, any other key
// carries on typing, Escape puts it away. With nothing showing, Tab does what it always did (the
// next table cell, a list item in a level). The grey is a decoration, never the document's text.
//
// The words, in order: this document's own, your Dictionary's (and the species and genes prose
// italicizes), the scientific dictionary's (prose/scidict.py, its parts that are on), then common
// English. The first of these that has words starting so decides: its commonest, if it's used at
// least twice as much as the next; otherwise nothing shows (no guess between two of your words).
//
// Speed: the words are in sorted lists in memory, read once (the dictionaries) or a moment after
// the text changes (the document's). A keystroke only clears the grey; the lookup runs just after the
// keystroke's transaction, as a job of its own, and a new keystroke cancels it. Nothing goes to
// Python as you type. (Browser-free: the tests import it.)
//
// The same grey in plain text boxes (comments, alt text, statements): boxcomplete.js, through box().
//
// The Mac's own predictions (inline text suggestions) stay off everywhere in the window:
// writingsuggestions="false" on the page, so comment boxes, the Find box and dialogs too.
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { BoxCompletion } from "./boxcomplete.js";

export const completionKey = new PluginKey("completion");
export const MIN_TYPED = 3;      // letters typed before anything is offered
export const MIN_GAIN = 2;       // letters a completion must add
const WORD = /[\p{L}'’-]/u;

// A job for just after this one (the keystroke's transaction and its drawing): a message to itself,
// which a hidden window doesn't slow as it does timers; cancel() before it runs drops it
export function later(fn) {
  if (typeof MessageChannel === "undefined") { const t = setTimeout(fn, 0); return { cancel: () => clearTimeout(t) }; }
  const ch = new MessageChannel();
  let live = true;
  ch.port1.onmessage = () => { ch.port1.close(); if (live) fn(); };
  ch.port2.postMessage(0);
  return { cancel: () => { live = false; ch.port1.close(); } };
}
const LETTER = /\p{L}/u;

// One tier of words, sorted by their lowercase form for prefix search
export class Tier {
  constructor(entries = []) {
    const best = new Map();   // (a word once, at its highest weight)
    for (const [w, n] of entries) {
      if (!w || typeof w !== "string") continue;
      const prev = best.get(w);
      if (prev === undefined || prev < n) best.set(w, Number(n) || 0);
    }
    const rows = [...best].map(([w, n]) => [w.toLowerCase(), w, n]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    this.keys = rows.map((r) => r[0]);
    this.words = rows.map((r) => r[1]);
    this.weights = rows.map((r) => r[2]);
  }
  get size() { return this.keys.length; }
  // The first row whose key is >= key
  lower(key) {
    let lo = 0, hi = this.keys.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (this.keys[mid] < key) lo = mid + 1; else hi = mid; }
    return lo;
  }
  // The words that start with what was typed, as it was typed: a lowercase word in any case; one with
  // capitals ("Betula") only when the typed letters match them. At most `cap` looked at.
  candidates(typed, cap = 4000) {
    const key = typed.toLowerCase(), out = [];
    for (let i = this.lower(key), n = 0; i < this.keys.length && this.keys[i].startsWith(key) && n < cap; i++, n++) {
      const w = this.words[i];
      if (w.length < typed.length + MIN_GAIN) continue;
      if (w !== w.toLowerCase() && !w.startsWith(typed)) continue;
      out.push([w, this.weights[i]]);
    }
    return out;
  }
}

// The tiers, in order; the completion for typed letters, or null
export class CompletionIndex {
  constructor() { this.tiers = { doc: new Tier(), dictionary: new Tier(), sci: new Tier(), common: new Tier() }; }
  set(name, entries) { this.tiers[name] = entries instanceof Tier ? entries : new Tier(entries); }
  lookup(typed) {
    if (!typed || typed.length < MIN_TYPED || !LETTER.test(typed[0])) return null;
    // (a word in capitals throughout: an acronym being typed)
    if (typed.length > 1 && typed === typed.toUpperCase() && typed !== typed.toLowerCase()) return null;
    for (const name of ["doc", "dictionary", "sci", "common"]) {
      const c = this.tiers[name].candidates(typed);
      if (!c.length) continue;
      c.sort((a, b) => b[1] - a[1] || a[0].length - b[0].length);
      const [best, second] = c;
      // (one clearly leading: the only one, or used twice as much as the next)
      if (second && !(best[1] > 0 && best[1] >= 2 * second[1])) return null;
      const word = best[0];
      return { word, rest: word.slice(typed.length), tier: name };
    }
    return null;
  }
}

// This document's words of five letters or more, with how often each is used
export function documentWords(doc) {
  const counts = new Map();
  doc.descendants((n) => {
    if (n.isTextblock && n.type.spec.code) return false;
    if (!n.isText) return true;
    for (const m of n.text.matchAll(/[\p{L}][\p{L}'’-]*[\p{L}]/gu)) {
      const w = m[0].replace(/['’]s$/, "");
      if (w.length >= 5) counts.set(w, (counts.get(w) || 0) + 1);
    }
    return false;
  });
  return [...counts];
}

// The letters typed before the cursor, if it's at the end of a word being typed: { typed, pos }
export function typedWord(state) {
  const sel = state.selection;
  if (!sel.empty) return null;
  const $p = sel.$head;
  if (!$p.parent.isTextblock || $p.parent.type.spec.code || $p.parent.type.name === "code_block") return null;
  if ($p.marks().some((m) => m.type.name === "code" || m.type.name === "link")) return null;
  const after = $p.parent.textBetween($p.parentOffset, Math.min($p.parent.content.size, $p.parentOffset + 1), "￼", "￼");
  if (after && WORD.test(after)) return null;   // (in the middle of a word)
  const before = $p.parent.textBetween(Math.max(0, $p.parentOffset - 60), $p.parentOffset, "￼", "￼");
  const m = /[\p{L}][\p{L}'’-]*$/u.exec(before);
  if (!m || /['’-]$/.test(m[0])) return null;
  return { typed: m[0], pos: sel.head };
}

// The plugin: the grey rest of the word (state: {pos, rest, word} or null), Tab and Escape
export function completionPlugin({ on = () => true, lookup, docChanged = () => {}, stats = null } = {}) {
  return new Plugin({
    key: completionKey,
    state: {
      init: () => null,
      apply(tr, value) {
        const meta = tr.getMeta(completionKey);
        if (meta !== undefined) return meta;
        if (!value) return null;
        // (the next letter typed is the completion's own: it stays, a letter shorter, with no flicker)
        if (tr.docChanged && value.rest.length > 1) {
          const at = tr.mapping.map(value.pos, -1);
          const typed = tr.doc.textBetween(at, Math.min(tr.doc.content.size, at + 1), "", "");
          if (typed === value.rest[0] && tr.selection.empty && tr.selection.head === at + 1 && tr.steps.length === 1) {
            return { ...value, pos: at + 1, rest: value.rest.slice(1) };
          }
        }
        if (tr.docChanged || tr.selectionSet) return null;
        return value;
      },
    },
    props: {
      decorations(state) {
        const c = completionKey.getState(state);
        if (!c) return null;
        return DecorationSet.create(state.doc, [Decoration.widget(c.pos, () => {
          const el = document.createElement("span");
          el.className = "completion-ghost";
          el.textContent = c.rest;
          el.setAttribute("aria-hidden", "true");
          el.title = "Tab: complete the word";
          return el;
        }, { side: 1, key: `completion:${c.rest}`, ignoreSelection: true })]);
      },
      handleKeyDown(view, e) {
        const c = completionKey.getState(view.state);
        if (!c) return false;
        if (e.key === "Tab" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
          view.dispatch(view.state.tr.insertText(c.rest, c.pos).setMeta(completionKey, null).scrollIntoView());
          return true;
        }
        if (e.key === "Escape") {
          view.dispatch(view.state.tr.setMeta(completionKey, null));
          return true;
        }
        return false;
      },
    },
    view(view) {
      let job = null;
      return {
        update(v, prev) {
          if (v.state.doc === prev.doc) return;
          docChanged();
          job?.cancel();
          job = null;
          const now = completionKey.getState(v.state);
          if (now || !on() || v.composing) return;
          // (typing: the cursor moved on, at the end of a word)
          if (!v.state.selection.empty || v.state.selection.head <= prev.selection.head) return;
          job = later(() => {
            job = null;
            if (v.isDestroyed || completionKey.getState(v.state)) return;
            const t0 = stats ? performance.now() : 0;
            const t = typedWord(v.state);
            const found = t && lookup(t.typed);
            if (found) v.dispatch(v.state.tr.setMeta(completionKey, { pos: t.pos, rest: found.rest, word: found.word, tier: found.tier }).setMeta("addToHistory", false));
            // (what it cost, for the self-test: the lookup, and showing the grey when there was one)
            if (stats) { stats.jobs += 1; stats.ms += performance.now() - t0; stats.shown += found ? 1 : 0; }
          });
        },
        destroy() { job?.cancel(); },
      };
    },
  });
}

// The Mac's own predictions off in every text box of the window (the attribute is inherited; a box
// focused gets its own too, for a web view that doesn't inherit it). Settings can turn them back on:
// <html>'s value then says "true", and a box focused takes that (machelp.js)
export function noWritingSuggestions(doc = typeof document !== "undefined" ? document : null) {
  if (!doc || doc.__proseNoSuggestions) return;
  doc.__proseNoSuggestions = true;
  if (!doc.documentElement.hasAttribute("writingsuggestions")) doc.documentElement.setAttribute("writingsuggestions", "false");
  doc.addEventListener("focusin", (e) => {
    const el = e.target, v = doc.documentElement.getAttribute("writingsuggestions") === "true" ? "true" : "false";
    if (el && el.matches && el.matches("input, textarea, [contenteditable], math-field") && el.getAttribute("writingsuggestions") !== v) {
      el.setAttribute("writingsuggestions", v);
    }
  }, true);
}

// The app's side: the index's words, read when they change; the switch
export class Completion {
  constructor(app, { call = null } = {}) {
    this.app = app;
    this.call = call;
    this.index = new CompletionIndex();
    this.loaded = false;
    this.docTimer = null;
    noWritingSuggestions();
  }

  on() { return this.app.prefs?.completion !== false; }

  plugin() {
    this.stats = { jobs: 0, ms: 0, shown: 0 };
    return completionPlugin({ on: () => this.on(), lookup: (typed) => { this.ensure(); return this.index.lookup(typed); }, docChanged: () => this.docSoon(), stats: this.stats });
  }

  // A plain text box (a comment's reply box, alt text…): the same grey rest of the word, from the same
  // words, with the same switch (boxcomplete.js). Once per box
  box(ta) {
    if (!ta || ta.__completion) return ta && ta.__completion;
    this.boxStats ||= { jobs: 0, ms: 0, shown: 0 };
    return new BoxCompletion(ta, { on: () => this.on(), lookup: (typed) => { this.ensure(); return this.index.lookup(typed); }, stats: this.boxStats });
  }

  ensure() {
    if (this.loaded) return;
    this.loaded = true;
    this.docNow();
    this.reload();
  }

  // The document's words, a moment after it changes (not at each keystroke)
  docSoon() {
    if (!this.loaded) return;
    clearTimeout(this.docTimer);
    this.docTimer = setTimeout(() => this.docNow(), 1500);
  }

  docNow() {
    if (this.app.view) this.index.set("doc", documentWords(this.app.view.state.doc));
  }

  // Your Dictionary's words and the italicized species and genes; the scientific dictionary's and
  // common English, from Python once
  async reload() {
    if (!this.loaded) return;
    const g = this.app.grammar;
    const mine = [...((g && g.prefs().words) || [])].map((w) => [w, 2]);
    try {
      const lists = this.app.italicLists?.();
      for (const b of (lists && lists.binomials) || []) for (const w of b.split(" ")) mine.push([w, 1]);
      for (const set of [lists && lists.genera, lists && lists.genes]) for (const w of set || []) mine.push([w, 1]);
    } catch { /* (no lists yet) */ }
    this.index.set("dictionary", mine);
    if (!g || !this.call) return;
    try {
      if (g.sci === undefined) await g.loadSci();
      const got = g.sci && g.sci.installed || (g.sci && g.sci.mine) ? await this.call("scidict_completions", g.prefs().sciParts || []) : null;
      this.index.set("sci", (got && got.sci) || []);
      this.index.set("common", (got && got.common) || []);
    } catch (e) { g.log?.("Tab completion's words", e); }
  }

  async toggle() {
    const on = !this.on();
    try { this.app.prefs = await this.call("prefs_set", { completion: on }); } catch { this.app.prefs = { ...this.app.prefs, completion: on }; }
    if (!on) {
      this.app.view.dispatch(this.app.view.state.tr.setMeta(completionKey, null));
      if (typeof document !== "undefined") document.activeElement?.__completion?.hide();   // (a box's grey)
    }
    this.app.refreshUI?.();
    this.app.flash?.(on ? "Completing words: the rest of a word shows in grey, Tab takes it" : "No word completion (Grammar & Spelling ▸ Complete Words turns it back on)", 6000);
  }
}
