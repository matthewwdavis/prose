// Prose's own editor, whole, without a window: the App of app.js with the plugins, the dispatch and the commands
// it has in the window (createState, baseDispatch, load, run), so that two or three of them can write together
// (livesession.js) in a test. Not here: anything drawn, and Python (every call to it fails, as one that's gone
// would).
//
//   const app = fullApp("Ann", { doc });
//   await app.type("Fig. 2 shows"); app.press("Backspace"); app.paste([…]); app.run("undo");
//
// Time: the app's timers (the figure mentions linked 60 ms after a change, a paste tidied after 400) run on a
// clock of the test's own when it takes one (ownClock), else ten times as fast.

const nothing = () => {};
const quiet = () => { const f = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => "" : k === Symbol.iterator ? [][Symbol.iterator].bind([]) : k === "then" ? undefined : k === "length" ? 0 : f), apply: () => f, construct: () => f, set: () => true, has: () => true }); return f; };
const element = () => ({ querySelectorAll: () => [], querySelector: () => element(), appendChild: nothing, append: nothing, remove: nothing, before: nothing, after: nothing, setAttribute: nothing, removeAttribute: nothing, getAttribute: () => null, hasAttribute: () => true, matches: () => false, closest: () => null, contains: () => false,
  addEventListener: nothing, removeEventListener: nothing, style: { setProperty: nothing }, dataset: {}, classList: { add: nothing, remove: nothing, toggle: nothing, contains: () => false }, childNodes: [], children: [], getBoundingClientRect: () => ({ top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 }) });
const set = (k, v) => { if (!(k in globalThis)) globalThis[k] = v; };
set("document", { createElement: element, createElementNS: element, createTextNode: element, createDocumentFragment: element, head: element(), body: element(), documentElement: element(), addEventListener: nothing, removeEventListener: nothing, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], hidden: false });
set("location", { pathname: "/ui/index.html", search: "" });
set("window", globalThis);
set("CSS", { escape: (s) => s });
set("getComputedStyle", () => ({ getPropertyValue: () => "" }));
globalThis.fetch = async () => { throw new Error("no Python here"); };

// The app's timers. Those of the relay's client, and of the tests, are left alone (they ask for ms as they need them)
const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
let clock = null, inApp = 0;
const FAST = 10;
globalThis.setTimeout = (run, ms = 0, ...args) => {
  if (!inApp && !clock) return real.setTimeout(run, ms, ...args);
  if (ms > 2000) return null;
  const go = () => within(() => run(...args));
  if (!clock) return real.setTimeout(go, ms / FAST);
  const t = { at: clock.now + ms, n: clock.n++, go };
  clock.due.push(t);
  return t;
};
globalThis.clearTimeout = (t) => { if (t && t.go) { if (clock) clock.due = clock.due.filter((x) => x !== t); } else real.clearTimeout(t); };
export function within(run) { inApp++; try { return run(); } finally { inApp--; } }
/** The test's own clock: nothing the app put off is done till tick(ms). off() goes back to the real one. */
export function ownClock() {
  clock = { now: 0, n: 0, due: [] };
  return {
    tick(ms) {
      for (const end = clock.now + ms;;) {
        clock.due.sort((a, b) => a.at - b.at || a.n - b.n);
        if (!clock.due.length || clock.due[0].at > end) { clock.now = end; return; }
        const t = clock.due.shift();
        clock.now = Math.max(clock.now, t.at);
        t.go();
      }
    },
    off() { clock = null; },
  };
}

const { App } = await import("../src/app.js");
const { Comments } = await import("../src/comments.js");
const { schema } = await import("../src/schema.js");
const { recordChanges } = await import("../src/trackrecord.js");
const { EditorState, TextSelection } = await import("prosemirror-state");
const { Fragment, Slice } = await import("prosemirror-model");
const { grammarKey } = await import("../src/grammarcore.js");
const { readFileSync } = await import("node:fs");
const { fileURLToPath } = await import("node:url");
const N = schema.nodes;
const journal = (id) => ({ ...JSON.parse(readFileSync(fileURLToPath(new URL(`../../prose/_labapp/builtin_journals/${id}.json`, import.meta.url)), "utf8")), key: id });
const JOURNALS = Object.fromEntries(["nature", "science"].map((id) => { try { return [id, journal(id)]; } catch { return [id, { key: id, name: id }]; } }));

// The parts of a view the editor's code uses. What's typed and pressed goes the way the web view's does:
// handleTextInput and handleKeyDown first, then the text
class View {
  constructor(app, state, props) {
    Object.assign(this, { app, state, props: { ...props }, composing: false, dragging: null, input: {}, dom: { ...element(), isConnected: false, ownerDocument: globalThis.document }, pluginViews: [], editable: true });
    this.dispatch = (tr) => { this.props.dispatchTransaction.call(this, tr); };
    this.mount();
  }
  setProps(props) { Object.assign(this.props, props); }
  mount() {
    for (const v of this.pluginViews) try { v.destroy?.(); } catch { /* nothing to take down */ }
    this.pluginViews = [];
    this.plugins = this.state.plugins;
    for (const p of this.state.plugins) if (p.spec.view) { try { this.pluginViews.push(p.spec.view.call(p, this) || {}); } catch { /* it draws */ } }
  }
  updateState(state) {
    const was = this.state;
    this.state = state;
    if (state.plugins !== this.plugins) return this.mount();
    // (one that draws can't here; one that changes the document, or sets a timer to, does)
    for (const v of this.pluginViews) if (v.update) { try { v.update(this, was); } catch (e) { if (!/is not a function|undefined|null|not defined/.test(e.message)) throw e; } }
  }
  someProp(name, run) {
    const mine = this.props[name], one = (v) => (v == null ? undefined : run ? run(v) : v);
    let got = one(mine);
    for (const p of this.state.plugins) { if (got) return got; got = p.props[name] && one(p.props[name].bind ? p.props[name].bind(p) : p.props[name]); }
    return got || undefined;
  }
  focus() {} hasFocus() { return true; } blur() {} endOfTextblock() { return false; }
  coordsAtPos() { return { top: 0, bottom: 0, left: 0, right: 0 }; } posAtCoords() { return null; } nodeDOM() { return null; } domAtPos() { return { node: this.dom, offset: 0 }; }
}

class TestApp extends App {
  constructor(name, prefs = {}) {
    super();
    Object.assign(this, { docId: `doc-${name}`, said: [], editRev: 0,
      info: { journals: JOURNALS, renamedJournals: {}, placeholders: [], html_menus: false, themes: [], os: "test" }, prefs: { user_name: name, user_id: `id-${name}`, view: {}, ...prefs } });
    for (const part of ["el", "scroller", "openClock", "navigation", "ribbon", "minibar", "contextMenu", "refAudit", "archive", "grammar", "refPane", "checkPane", "grammarPane", "abbrevPane", "beside", "updates", "sheetDrag", "agentsPane", "todoPane", "printPreview", "completionBox"]) this[part] = quiet();
    this.sharing = { join: nothing, follow: nothing, reset: nothing, draw: nothing, base: null, toAsk: () => null };
    this.ctx = quiet();
    this.archive = new Proxy({}, { get: (_, k) => (k === "notice" ? nothing : k === "citeRule" ? async (items) => ({ items, swaps: [] }) : quiet()) });
    this.grammar = null;
    this.view = new View(this, this.createState(N.doc.create(null, [N.title.create(), N.paragraph.create()])), {
      dispatchTransaction: this.whileTogether(recordChanges((tr) => this.baseDispatch(tr), () => this.author(), (e) => { this.said.push(`not tracked: ${e?.message || ""}`); })) });
    this.comments = new Comments(this, element());
    this.comments.render = nothing;
  }
  // (what's drawn, laid out or asked of Python)
  refreshUI() {} scheduleRender() {} applyGeometry() {} holdStill() { return null; } keepStill(run) { return run(); } bibliographySoon() {} refreshBibliography() {} async refreshCitationTexts() {} updateTitle() {} updateStatus() {} buildMenus() {}
  updateFindInfo() {} layoutSoon() {} refreshNumbers() {} zoomNow() { return 1; } layoutNow() { return "draft"; } showObjectTab() {} historyOn() { return false; } setStatus() {} async learnItalics() { return []; } besideHint() {} closeSideBySide() {} figurePicture() { return null; }
  flash(text) { this.said.push(text); }
  // (the question before a figure that's referred to is deleted, answered a moment later: Delete)
  asking() { return !!this.confirmingDelete; }
  confirmItemDelete(tr) {
    this.confirmingDelete = true;
    setTimeout(() => { this.confirmingDelete = false; this.asked = (this.asked || 0) + 1; this.deleteAsked(tr); }, 40);
  }
  markDirty() { this.dirty = true; this.editRev++; }
  baseDispatch(tr) { return within(() => super.baseDispatch(tr)); }

  // --- what a person does
  get state() { return this.view.state; }
  select(from, to = from) { this.view.dispatch(this.state.tr.setSelection(TextSelection.create(this.state.doc, from, to))); }
  letter(c) {
    const { view } = this, { $from, $to } = view.state.selection, make = () => view.state.tr.insertText(c, $from.pos, $to.pos).scrollIntoView();
    within(() => { if (!view.someProp("handleTextInput", (f) => f(view, $from.pos, $to.pos, c, make))) view.dispatch(make()); });
  }
  press(name, mods) {
    const { view } = this, event = { key: name, keyCode: 0, preventDefault: nothing, stopPropagation: nothing, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...mods };
    const done = within(() => view.someProp("handleKeyDown", (f) => f(view, event)));
    // (what the web view does itself, and the editor reads from the page: a letter less)
    if (!done && name === "Backspace") { const { empty, $from } = view.state.selection; if (empty && $from.parentOffset) view.dispatch(view.state.tr.delete($from.pos - ($from.nodeBefore.isText ? 1 : $from.nodeBefore.nodeSize), $from.pos).scrollIntoView()); }
    return !!done;
  }
  // (a key at a time, as events come: what a plugin puts off till after one is done before the next)
  async type(text) { for (const c of text) { this.letter(c); await null; await null; } }
  paste(blocks) {
    const { view } = this, content = Fragment.from(blocks.map((b) => (typeof b === "string" ? N.paragraph.create(null, b ? schema.text(b) : null) : b)));
    within(() => view.dispatch(view.state.tr.replaceSelection(this.freshIds(new Slice(content, 1, 1))).scrollIntoView().setMeta("paste", true).setMeta("uiEvent", "paste")));
  }
  // (as the checker marks words: grammar.js run)
  spelling(from, to) {
    const issues = [];
    this.state.doc.descendants((n, pos) => { if (!n.isTextblock) return true; n.forEach((c, off) => { if (c.isText) for (const m of c.text.matchAll(new RegExp(`\\b${from}\\b`, "g"))) issues.push({ id: issues.length + 1, from: pos + 1 + off + m.index, to: pos + 1 + off + m.index + from.length, exchange: true, rule: "x", source: "x", suggestions: [{ kind: "replace", text: to }] }); }); return false; });
    this.view.dispatch(this.state.tr.setMeta(grammarKey, { issues }));
    return issues;
  }
}

export function fullApp(name, { doc = null, comments = {}, references = [], settings = {}, meta = {}, prefs } = {}) {
  const app = new TestApp(name, prefs);
  if (doc) within(() => app.load({ docId: app.docId, path: null, name: "Birch", doc, meta, settings: { journal: "nature", ...settings }, references, review: { comments }, imported: {} }));
  app.dirty = false;
  app.said.length = 0;
  return app;
}
export { schema, N, EditorState };
