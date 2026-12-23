// The document's own styles (Home ▸ Font / Size ▸ "Use … for all Normal / Legend … text"): which
// style the cursor is in, what it's called, its font and size, and a change to one as a step in the
// editor's history
import { Step, StepResult, StepMap } from "prosemirror-transform";
import { currentStyle } from "./commands.js";

// 1. The style the cursor is in, as the Font and Size menus' last item changes it: a figure's
//    legend, a table's caption and a data file's legend share the Legend style ("caption", as Word
//    has one Caption style for both and the Word file's Image Caption / Table Caption take it); the
//    abstract and anything else is Normal
export const STYLE_NAMES = { normal: "Normal", title: "Title", h1: "Heading 1", h2: "Heading 2", h3: "Heading 3", quote: "Quote", caption: "Legend" };

export function styleKey(state) {
  const s = currentStyle(state);
  return s in STYLE_NAMES ? s : "normal";
}

// 2. A style's font and size: the journal's, then (legends) a template's own look for them
//    (bioRxiv's Helvetica 10 pt; a General document's theme), then the document's own
//    (look: the template's look with a General document's theme over it)
export function styleDefault(journal, own, key, look = {}) {
  const base = { ...(journal.styles[key] || journal.styles.normal) };
  if (key === "caption") {
    if (look["caption-font"]) base.font = look["caption-font"];
    if (look["caption-size"]) base.size = look["caption-size"];
  }
  return { ...base, ...((own || {})[key] || {}) };
}

// 3. A style changed as one step in the editor's history, so ⌘Z takes it back in one go and ⇧⌘Z
//    puts it back, as Word's Undo does. The text is untouched: the step carries the style's own
//    settings before and after, and the app puts a transaction's styles into the document's
//    settings (app.js baseDispatch, with stylesOf)

export class StyleStep extends Step {
  // (style: "normal", "h1"…, "caption" (the Legend style); before/after: its own settings, {font,
  // size}, or null for none. Not from/to: other code reads those as positions in the document)
  constructor(style, before, after) {
    super();
    this.style = style;
    this.before = before || null;
    this.after = after || null;
  }
  apply(doc) { return StepResult.ok(doc); }
  getMap() { return StepMap.empty; }
  invert() { return new StyleStep(this.style, this.after, this.before); }
  map() { return this; }
  toJSON() { return { stepType: "proseStyle", style: this.style, before: this.before, after: this.after }; }
  static fromJSON(schema, json) { return new StyleStep(json.style, json.before, json.after); }
}
Step.jsonID("proseStyle", StyleStep);

// Several of the document's settings changed together, as one step in the history: Layout ▸ Theme
// (the styles' fonts, the theme and its look) and a journal switch's "Use the journal's fonts in place
// of your own" (the styles and the whole document's font). before/after: the settings' values,
// {styles, font, docTheme, look} (only those changed); the app puts a transaction's into the
// document's settings (settingsOf)
export const UNDOABLE_SETTINGS = ["styles", "font", "docTheme", "look", "journalNames"];
const copy = (v) => (v == null ? null : JSON.parse(JSON.stringify(v)));

export class SettingsStep extends Step {
  constructor(before, after) {
    super();
    this.before = copy(before) || {};
    this.after = copy(after) || {};
  }
  apply(doc) { return StepResult.ok(doc); }
  getMap() { return StepMap.empty; }
  invert() { return new SettingsStep(this.after, this.before); }
  map() { return this; }
  toJSON() { return { stepType: "proseSettings", before: this.before, after: this.after }; }
  static fromJSON(schema, json) { return new SettingsStep(json.before, json.after); }
}
Step.jsonID("proseSettings", SettingsStep);

// The transaction that changes some of the settings (changes: {styles?, font?, docTheme?, look?}) as one
// undoable step; null when nothing would change
export function settingsChange(state, settings, changes) {
  const before = {}, after = {};
  for (const k of UNDOABLE_SETTINGS) {
    if (!(k in changes)) continue;
    const was = copy((settings || {})[k] ?? null), now = copy(changes[k] ?? null);
    if (JSON.stringify(was) === JSON.stringify(now)) continue;
    before[k] = was;
    after[k] = now;
  }
  return Object.keys(after).length ? state.tr.step(new SettingsStep(before, after)) : null;
}

// The settings a transaction changes ({key: value}, the style steps' styles included), in order, or
// null when it changes none
export function settingsOf(tr, settings) {
  let out = null;
  for (const step of tr.steps) {
    if (step instanceof StyleStep) {
      out = out || {};
      out.styles = withStyle("styles" in out ? out.styles : (settings || {}).styles, step.style, step.after);
    } else if (step instanceof SettingsStep) {
      out = { ...(out || {}), ...copy(step.after) };
    }
  }
  return out;
}

// The document's styles with one style's settings replaced (null or {}: the style back to the
// journal's)
export function withStyle(styles, style, value) {
  const out = { ...(styles || {}) };
  if (value && Object.keys(value).length) out[style] = value;
  else delete out[style];
  return out;
}

// The transaction that changes a style: one undoable step
export function styleChange(state, styles, style, value) {
  const before = (styles || {})[style] || null;
  return state.tr.step(new StyleStep(style, before ? { ...before } : null, value && Object.keys(value).length ? { ...value } : null));
}

// The document's styles after a transaction (its style steps applied to them, in order), or null
// when it changes none
export function stylesOf(tr, styles) {
  let out = null;
  for (const step of tr.steps) {
    if (step instanceof StyleStep) out = withStyle(out || styles, step.style, step.after);
  }
  return out;
}

// 4. The document's font for all its text (Format ▸ Font for Whole Document…, settings.font: {font,
//    size}, either may be missing): every style in that font, the main text (Normal) at that size and
//    the other styles in proportion to it, to the nearest half point. Each style's own font or size
//    (above) wins over it. The journal's own styles already carry the font its author guidelines ask
//    for (journal.manuscript_font, "stated": Nature's Times New Roman 12 pt). As prose/journals.py's
//    with_font, document_font and document_styles, which the pages, PDF and Word take.
export function withFont(styles, font, size) {
  const normal = Number((styles.normal || {}).size) || 12;
  const ratio = size ? Number(size) / normal : 1;
  const out = {};
  for (const [k, st] of Object.entries(styles || {})) {
    const s = { ...st };
    if (font) s.font = font;
    if (size && s.size) s.size = k === "normal" ? Number(size) : Math.round(Number(s.size) * ratio * 2) / 2;
    out[k] = s;
  }
  return out;
}

export function documentFont(settings) {
  const own = (settings || {}).font || {};
  if (!own.font && !own.size) return null;
  return { font: own.font || null, size: own.size ? Number(own.size) : null };
}

// The document's own styles over the journal's (what styleDefault takes as "own")
export function documentStyles(journal, settings) {
  const whole = documentFont(settings);
  let out = {};
  if (whole) {
    const all = withFont(journal.styles, whole.font, whole.size);
    for (const [k, v] of Object.entries(all)) {
      out[k] = whole.font && whole.size ? v : whole.font ? { font: v.font } : { size: v.size };
    }
  }
  for (const [k, v] of Object.entries((settings || {}).styles || {})) if (v) out[k] = { ...(out[k] || {}), ...v };
  return out;
}

// The font the journal's author guidelines ask for ({font, size}), or null
export function statedFont(journal) {
  const r = (journal || {}).manuscript_font;
  if (!r || r.status !== "stated" || !(r.font || r.size)) return null;
  return { font: r.font || null, size: r.size ? Number(r.size) : null };
}

// Whose font the text is in: "document" (his own: Font for Whole Document, or a style's own),
// "journal" (the font its guidelines ask for) or "template" (prose's own, where they state none)
export function fontInUse(journal, settings) {
  const normal = styleDefault(journal, documentStyles(journal, settings), "normal");
  const own = !!documentFont(settings) || Object.values((settings || {}).styles || {}).some((v) => v && (v.font || v.size));
  const stated = statedFont(journal);
  return { who: own ? "document" : stated ? "journal" : "template", font: normal.font, size: normal.size, stated, whole: documentFont(settings) };
}

export const fontWords = (f) => [f.font, f.size ? `${f.size} pt` : null].filter(Boolean).join(" ");
