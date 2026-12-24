// Writing together: your changes as steps that leave other people's words and settings alone when they
// meet them. The editor's own steps say "all from here to there": taken back an hour later (⌘Z), or made at
// the same moment as someone types inside, that takes what they put there too. These do what the
// editor's do, and when they're carried through someone else's change, they keep to what was there when you
// made them:
//
//   - Words taken out (yours by ⌘Z, or a stretch deleted): what someone else has put in among them stays, and
//     so does the paragraph it's in.
//   - A mark put on or taken off (bold, crossed out, accepted): not on words that have come in since.
//   - A block's or a citation's settings: only the ones you changed; taken back, only where they're still as
//     you left them. (The editor's says all of them, so a figure's alt text would go back with its width.)
//
// livesession.js makes the steps of every change into these while people write together (gentle), and of what's
// in the history when they start (gentleHistory). What's sent is what they've come to by then: ordinary
// steps, or one of the kinds here. (Browser-free: the tests import it.)

import { Fragment, Slice } from "prosemirror-model";
import { Step, StepMap, StepResult, ReplaceStep, ReplaceAroundStep, AddMarkStep, AddNodeMarkStep, RemoveNodeMarkStep, RemoveMarkStep, AttrStep, DocAttrStep } from "prosemirror-transform";
import { Plugin, PluginKey } from "prosemirror-state";
import { schema as ours } from "./schema.js";

const json = (v) => JSON.stringify(v ?? null);

// 1. What's left of a stretch after other changes, as places after them: [[from, to]]. What was put in
// inside it isn't part of it; what was taken out and put back (your own changes made again after someone
// else's: the mapping knows them) is
export function whatsLeft(from, to, mapping) {
  const maps = mapping.maps || [mapping], first = mapping.maps ? mapping.from : 0, end = mapping.maps ? mapping.to : 1;
  let on = to > from ? [[from, to]] : [];
  const back = new Map();   // (a map → what comes back with it)
  for (let i = first; i < end; i++) {
    const map = maps[i], next = [];
    // (looked for only where something of it goes: it's a search through all of them)
    let twin;
    const returns = () => { if (twin === undefined) twin = mapping.maps ? mapping.getMirror(i) ?? null : null; return twin !== null && twin > i && twin < end; };
    for (const piece of on) {
      let parts = [piece], k = -1;
      map.forEach((s, e) => {
        k++;
        parts = parts.flatMap(([a, b]) => {
          if (e < a || s > b || (s === e && (s === a || s === b))) return [[a, b]];
          const x = Math.max(a, s), y = Math.min(b, e);
          if (y > x && returns()) back.set(twin, [...(back.get(twin) || []), [x, y].map((p) => k + (p - s) * 65536)]);   // (as StepMap.recover reads it)
          return [[a, Math.min(b, s)], [Math.max(a, e), b]].filter(([p, q]) => q > p);
        });
      });
      for (const [a, b] of parts) { const f = map.map(a, 1), t = map.map(b, -1); if (t > f) next.push([f, t]); }
    }
    for (const [a, b] of back.get(i) || []) next.push([map.recover(a), map.recover(b)]);
    on = next.sort((a, b) => a[0] - b[0]);
    for (let j = on.length - 1; j > 0; j--) if (on[j - 1][1] >= on[j][0]) on.splice(j - 1, 2, [on[j - 1][0], Math.max(on[j - 1][1], on[j][1])]);
  }
  return on;
}

// 2. The pieces a stretch is made of, for when it comes apart: [{from, to, in, ends}]. in: a whole block's own
// pieces. ends: where one paragraph ends and the next begins, which goes only as it was (the words either side
// are then one paragraph's); in what's between, whole blocks. Where blocks only begin, or only end, in the
// stretch isn't a piece: those stay when it comes apart
function piecesOf(slice, start) {
  // (at: where a node's or slice's content starts)
  const whole = (frag, at, list) => {
    frag.forEach((n, off) => {
      const pos = at + off, last = list[list.length - 1], kids = [];
      if (n.isInline) { if (last && !last.in && !last.ends && last.to === pos) last.to = pos + n.nodeSize; else list.push({ from: pos, to: pos + n.nodeSize, in: null }); return; }
      if (!n.isLeaf) whole(n.content, pos + 1, kids);
      list.push({ from: pos, to: pos + n.nodeSize, in: kids });
    });
    return list;
  };
  const open = (frag, at, left, right) => {
    if (!frag.childCount) return [];
    const first = frag.firstChild, last = frag.lastChild, end = at + frag.size - last.nodeSize;
    if (first === last && left && right) return open(first.content, at + 1, left - 1, right - 1);
    if (!left && !right) return whole(frag, at, []);
    const a = left ? open(first.content, at + 1, left - 1, 0) : [], b = right ? open(last.content, end + 1, 0, right - 1) : [];
    const mid = whole(Fragment.fromArray(frag.content.slice(left ? 1 : 0, frag.childCount - (right ? 1 : 0))), left ? at + first.nodeSize : at, []);
    // (only one paragraph's end and one's beginning: not a list's other items)
    const plain = (n, depth) => { for (; depth > 1 && n.childCount === 1; depth--) n = n.firstChild; return depth === 1 && n.isTextblock; };
    if (left !== right || !plain(first, left) || !plain(last, right)) return [...a, ...mid, ...b];
    return [...a, { from: at + first.nodeSize - left, to: end + right, in: mid, ends: end + right - (at + first.nodeSize - left) }, ...b];
  };
  return slice.size ? open(slice.content, start - slice.openStart, slice.openStart, slice.openEnd) : [];
}
function carried(pieces, mapping) {
  return pieces.flatMap((p) => {
    const left = whatsLeft(p.from, p.to, mapping), one = left.length === 1, [f, t] = left[0] || [];
    if (p.ends) return one && t - f === p.ends ? [{ ...p, from: f, to: t, in: carried(p.in, mapping) }] : carried(p.in, mapping);
    // (a block whose beginning or end someone has joined to the next one isn't a whole one any more)
    const whole = !p.in || (whatsLeft(p.from, p.from + 1, mapping).length && whatsLeft(p.to - 1, p.to, mapping).length);
    if (one && whole) return [{ from: f, to: t, in: p.in && carried(p.in, mapping) }];
    return p.in ? carried(p.in, mapping) : left.map(([from, to]) => ({ from, to, in: null }));
  });
}
// (side by side as one, knowing what it's made of: it may come apart again)
// (in order, as they are now: words taken out and put back bit by bit may have changed places)
const joined = (pieces) => [...pieces].sort((a, b) => a.from - b.from || a.to - b.to).reduce((out, p) => { const last = out[out.length - 1]; if (last && p.from < last.to) return out; if (last && last.to === p.from) { last.to = p.to; last.pieces.push(p); } else out.push({ from: p.from, to: p.to, pieces: [p] }); return out; }, []);

// A step's map, whose places are found again too where the step it takes back has come to be in other pieces
// since (StepMap takes it that both have the same ones). twin: how much each piece of that one took out
class PartsMap extends StepMap {
  constructor(ranges, inverted, twin = null) { super(ranges, inverted); this.twin = twin; }
  recover(value) {
    const { ranges, inverted, twin } = this, last = ranges.length / 3 - 1, puts = (k) => ranges[k * 3 + (inverted ? 1 : 2)];
    if (last < 0) return 0;
    let k = Math.min(value % 65536, last), off = Math.floor(value / 65536);
    if (twin) for (k = 0, off += twin.slice(0, value % 65536).reduce((n, x) => n + x, 0); k < last && off > puts(k); k++) off -= puts(k);
    return super.recover(k + Math.min(off, puts(k)) * 65536);
  }
  invert() { return new PartsMap(this.ranges, !this.inverted); }
}

// 3. A stretch replaced. back: it takes a change back (one whose words are all gone since has nothing to do)
export class GentleReplace extends ReplaceStep {
  constructor(from, to, slice, structure = false, pieces = null, back = false, next = false) {
    super(from, to, slice, structure);
    this.next = next && from === to && slice.size > 0;
    this.pieces = pieces || (to > from ? [{ from, to, in: null }] : []);
    this.back = back;
  }

  getMap() { return new PartsMap([this.from, this.to - this.from, this.slice.size]); }

  invert(doc) { return new GentleReplace(this.from, this.from + this.slice.size, doc.slice(this.from, this.to), false, piecesOf(this.slice, this.from), true); }

  map(mapping) {
    // (typed straight after your own last letter: it stays by that one, whatever someone else puts in there)
    if (this.next) { const at = mapping.map(this.from, -1); return new GentleReplace(at, at, this.slice, this.structure, null, false, true); }
    const left = whatsLeft(this.from, this.to, mapping);
    if (left.length < 2) {
      const to = mapping.mapResult(this.to, -1), from = mapping.mapResult(this.from, 1);
      // (words typed in a stretch someone else took out at that moment stay, where it was: whoever came first)
      if (from.deletedAcross && to.deletedAcross && (this.back || !this.slice.size)) return null;
      // (all of it gone, and other words put in its place, perhaps: those stay, and these go in after them)
      if (!left.length && this.to > this.from) {
        if (this.back || !this.slice.size) return null;
        const at = mapping.map(this.to, 1);
        return new GentleReplace(at, at, this.slice, false, null, this.back);
      }
      const [f, t] = left[0] || [from.pos, Math.max(from.pos, to.pos)];
      return new GentleReplace(f, t, this.slice, this.structure, carried(this.pieces, mapping), this.back);
    }
    if (this.structure) return null;
    const parts = joined(carried(this.pieces, mapping)).map((p) => ({ ...p, slice: Slice.empty }));
    // (a paragraph left open at one end only, with no words in it: only the taking out is done)
    const uneven = this.slice.openStart !== this.slice.openEnd;
    if (uneven && (this.back || this.slice.content.textBetween(0, this.slice.content.size, "", "\ufffc"))) return null;
    if (this.slice.size && !uneven) {
      if (parts.length && parts[0].from === left[0][0]) parts[0].slice = this.slice;
      else parts.unshift({ from: left[0][0], to: left[0][0], slice: this.slice });
    }
    return parts.length ? new PartsStep(parts, this.back) : null;
  }

  merge(other) {
    const got = super.merge(other);
    if (!got) return null;
    // (the two one after the other: the pieces of both, in the document as it was before the first)
    const theirs = other.from >= this.from ? other.pieces || [] : [], shift = this.to - this.from - this.slice.size;
    const move = (list, by) => list.map((p) => ({ from: p.from + by, to: p.to + by, in: p.in && move(p.in, by) }));
    const all = other.to === this.from && other.from < this.from ? [...(other.pieces || [{ from: other.from, to: other.to, in: null }]), ...this.pieces] : [...this.pieces, ...move(theirs, shift)];
    return new GentleReplace(got.from, got.to, got.slice, got.structure, all, this.back && !!other.back, this.next && other.from >= this.from);
  }
}

// Several stretches replaced, as one step
export class PartsStep extends Step {
  constructor(parts, back = false) {
    super();
    this.parts = parts;   // ([{from, to, slice}], in order, none over another)
    this.back = back;
  }

  apply(doc) {
    for (const { from, to, slice } of [...this.parts].reverse()) {
      const got = StepResult.fromReplace(doc, from, to, slice);
      if (!got.doc) return got;
      doc = got.doc;
    }
    return StepResult.ok(doc);
  }

  getMap() { return new PartsMap(this.parts.flatMap(({ from, to, slice }) => [from, to - from, slice.size])); }

  invert(doc) {
    let more = 0;
    return new PartsStep(this.parts.map(({ from, to, slice }) => {
      const at = from + more;
      more += slice.size - (to - from);
      return { from: at, to: at + slice.size, slice: doc.slice(from, to), pieces: piecesOf(slice, at) };
    }), true);
  }

  map(mapping) {
    // (one with nothing left to do is kept, as nothing: which piece is which stays the same)
    const parts = this.parts.flatMap((p) => {
      const s = new GentleReplace(p.from, p.to, p.slice, false, p.pieces || null, this.back).map(mapping);
      if (s instanceof PartsStep) return s.parts;
      const at = s ? null : mapping.map(p.from, 1);
      return [s ? { from: s.from, to: s.to, slice: s.slice, pieces: s.pieces } : { from: at, to: at, slice: Slice.empty, pieces: [] }];
    });
    if (parts.some((p, i) => i && p.from < parts[i - 1].to) || !parts.some((p) => p.to > p.from || p.slice.size)) return null;
    return new PartsStep(parts, this.back);
  }

  toJSON() { return { stepType: "proseParts", parts: this.parts.map(({ from, to, slice }) => ({ from, to, ...(slice.size ? { slice: slice.toJSON() } : {}) })) }; }
  static fromJSON(schema, { parts }) {
    const ok = Array.isArray(parts) && parts.length > 0 && parts.every((p, i) => Number.isSafeInteger(p?.from) && Number.isSafeInteger(p.to) && p.from >= (i ? parts[i - 1].to : 0) && p.to >= p.from);
    if (!ok) throw new RangeError("Invalid input for PartsStep.fromJSON");
    return new PartsStep(parts.map((p) => ({ from: p.from, to: p.to, slice: Slice.fromJSON(schema, p.slice) })));
  }
}
Step.jsonID("proseParts", PartsStep);

// What's around something replaced (a list put round paragraphs, a table's part pasted, a heading's end deleted
// with the start of the paragraph after it). It can't come apart, so where someone else has put words in what it
// would take away, it isn't done: only the words and whole blocks it takes out go (pieces), theirs staying, and
// words typed over it all go in at its start
// (wordsAtStart: the words of a slice that are all in the paragraph it begins in the middle of; null where it's more)
function wordsAtStart({ content, openStart }) {
  let node = null, inside = content;
  for (let i = 0; i < openStart; i++) { node = inside.firstChild; if (!node) return null; inside = node.content; }
  const length = (c) => c.textBetween(0, c.size, "", "").length;
  return node?.isTextblock && inside.size && length(inside) === length(content) ? new Slice(inside, 0, 0) : null;
}
class GentleAround extends ReplaceAroundStep {
  constructor(from, to, gapFrom, gapTo, slice, insert, structure, back = false, pieces = []) { super(from, to, gapFrom, gapTo, slice, insert, structure); this.back = back; this.pieces = pieces; }
  invert(doc) { const s = super.invert(doc); return new GentleAround(s.from, s.to, s.gapFrom, s.gapTo, s.slice, s.insert, s.structure, true); }
  map(mapping) {
    const s = super.map(mapping);
    if (!s) return null;
    const words = this.slice.content.textBetween(0, this.slice.content.size, "", "").length > 0;
    // (either side of what stays: in one piece still, or not. Its ends as whatsLeft has them: the library's miss your
    // own words, taken out here, that have come back in with your changes made again after someone else's)
    const sides = [[this.from, this.gapFrom, s.from, s.gapFrom], [this.gapTo, this.to, s.gapTo, s.to]].map(([f, t, from, to]) => {
      const left = whatsLeft(f, t, mapping);
      return left.length > 1 || (!left.length && to > from) ? null : left[0] || [from, to];
    });
    const typed = words && !this.back ? wordsAtStart(this.slice) : null;
    if ((this.back || !words || typed) && !(sides[0] && sides[1])) {
      const parts = this.back ? [] : joined(carried(this.pieces, mapping));
      const all = parts.map((p) => ({ from: p.from, to: p.to, slice: Slice.empty }));
      if (typed) { const at = mapping.map(this.from, -1); if (all[0]?.from === at) all[0].slice = typed; else all.unshift({ from: at, to: at, slice: typed }); }
      return all.length ? new PartsStep(all) : null;
    }
    const [[from, gapFrom], [gapTo, to]] = sides[0] && sides[1] && sides[0][1] <= sides[1][0] ? sides : [[s.from, s.gapFrom], [s.gapTo, s.to]];
    return new GentleAround(from, to, gapFrom, gapTo, s.slice, s.insert, s.structure, this.back, carried(this.pieces, mapping));
  }
}

// 4. A mark put on, or taken off
const MarkSet = Step.fromJSON(ours, { stepType: "markSet", steps: [] }).constructor;   // (the library's own set of them: it keeps the class to itself)
const marked = (step, mapping, Kind) => {
  const all = whatsLeft(step.from, step.to, mapping).map(([f, t]) => new Kind(f, t, step.mark));
  return all.length > 1 ? new MarkSet(all) : all[0] || null;
};
class GentleAdd extends AddMarkStep {
  map(mapping) { return marked(this, mapping, GentleAdd); }
  invert(doc) { return gentleStep(super.invert(doc)); }
  merge(other) { const got = super.merge(other); return got && new GentleAdd(got.from, got.to, got.mark); }
}
class GentleRemove extends RemoveMarkStep {
  map(mapping) { return marked(this, mapping, GentleRemove); }
  invert(doc) { return gentleStep(super.invert(doc)); }
  merge(other) { const got = super.merge(other); return got && new GentleRemove(got.from, got.to, got.mark); }
}

// 5. A node's kind, settings and marks: those that were changed. set: {type, attrs, on, off} (type only
// when it's another; the marks as they are). was: the kind and settings it's to have for this to be done
// (taking a change back: each only where it's still as it was left)
export class SettingStep extends Step {
  constructor(pos, set, was = null) { super(); this.pos = pos; this.set = set; this.was = was; }

  // The node as it comes out (in what holds it: a table's notes take no marks on a whole one)
  next(node, { parent }) {
    const { set, was } = this;
    let { type } = node, attrs = node.attrs, marks = node.marks;
    if (!set.type || !was || was.type === type.name) {
      if (set.type) { type = type.schema.nodes[set.type] || type; if (type !== node.type) attrs = {}; }
      const mine = Object.entries(set.attrs || {}).filter(([k]) => k in (type.spec.attrs || {}) && (set.type || !was || json(node.attrs[k]) === json(was.attrs[k])));
      attrs = { ...attrs, ...Object.fromEntries(mine) };
      if (type !== node.type && !type.validContent(node.content)) ({ type, attrs } = node);
    }
    for (const m of set.off || []) marks = m.removeFromSet(marks);
    for (const m of set.on || []) if (parent.type.allowsMarkType(m.type)) marks = m.addToSet(marks);
    return type.create(attrs, node.content, marks);
  }

  apply(doc) {
    const node = doc.nodeAt(this.pos);
    if (!node || node.isText) return StepResult.fail("No node there to change the settings of");
    const now = this.next(node, doc.resolve(this.pos));
    if (now.sameMarkup(node)) return StepResult.ok(doc);
    return StepResult.fromReplace(doc, this.pos, this.pos + 1, new Slice(Fragment.from(now.isLeaf ? now : now.copy(Fragment.empty)), 0, now.isLeaf ? 0 : 1));
  }

  getMap() { return StepMap.empty; }

  invert(doc) {
    const node = doc.nodeAt(this.pos);
    if (!node) return this;
    return settingsBetween(this.pos, this.next(node, doc.resolve(this.pos)), node, true) || new SettingStep(this.pos, {});
  }

  map(mapping) { const at = mapping.mapResult(this.pos, 1); return at.deletedAfter ? null : new SettingStep(at.pos, this.set, this.was); }

  toJSON() {
    const list = (marks) => (marks && marks.length ? marks.map((m) => m.toJSON()) : undefined), { type, attrs, on, off } = this.set;
    return { stepType: "proseSetting", pos: this.pos, set: { type, attrs, on: list(on), off: list(off) }, ...(this.was ? { was: this.was } : {}) };
  }
  static fromJSON(schema, { pos, set, was }) {
    if (!Number.isSafeInteger(pos) || !set) throw new RangeError("Invalid input for SettingStep.fromJSON");
    const list = (marks) => (marks || []).map((m) => schema.markFromJSON(m));
    return new SettingStep(pos, { type: set.type, attrs: set.attrs, on: list(set.on), off: list(set.off) }, was || null);
  }
}
Step.jsonID("proseSetting", SettingStep);

// The step from one node's markup to another's (null: the same). back: only where it's as `a` still
function settingsBetween(pos, a, b, back = false) {
  const attrs = {}, was = {}, other = a.type !== b.type;
  for (const [k, v] of Object.entries(b.attrs)) if (other || json(a.attrs[k]) !== json(v)) { attrs[k] = v; if (!other) was[k] = a.attrs[k] ?? null; }
  const on = b.marks.filter((m) => !m.isInSet(a.marks)), off = a.marks.filter((m) => !m.isInSet(b.marks));
  if (!other && !Object.keys(attrs).length && !on.length && !off.length) return null;
  return new SettingStep(pos, { ...(other ? { type: b.type.name } : {}), attrs, on, off }, back ? { ...(other ? { type: a.type.name } : {}), attrs: was } : null);
}

// The document's own (Document Info, the CRediT ticks): taken back only where it's as you left it
export class DocSettingStep extends Step {
  constructor(attr, value, was) { super(); Object.assign(this, { attr, value, was }); }
  apply(doc) { return json(doc.attrs[this.attr]) === json(this.was) ? new DocAttrStep(this.attr, this.value).apply(doc) : StepResult.ok(doc); }
  getMap() { return StepMap.empty; }
  invert(doc) { return json(doc.attrs[this.attr]) === json(this.was) ? new DocSettingStep(this.attr, this.was, this.value) : new DocSettingStep(this.attr, doc.attrs[this.attr], doc.attrs[this.attr]); }
  map() { return this; }
  toJSON() { return { stepType: "proseDocSetting", attr: this.attr, value: this.value ?? null, was: this.was ?? null }; }
  static fromJSON(_, { attr, value, was }) { if (typeof attr !== "string") throw new RangeError("Invalid input for DocSettingStep.fromJSON"); return new DocSettingStep(attr, value, was); }
}
Step.jsonID("proseDocSetting", DocSettingStep);
class GentleDocAttr extends DocAttrStep { invert(doc) { return new DocSettingStep(this.attr, doc.attrs[this.attr], this.value); } }

// 6. The editor's steps, made into these. doc: the document before the step, where it's known
const isMarkup = (s) => s.insert === 1 && s.slice.size === 2 && s.gapTo === s.to - 1 && s.gapFrom === s.from + 1 && s.structure;
export function gentleStep(step, doc = null) {
  if (step instanceof GentleReplace || step instanceof GentleAdd || step instanceof GentleRemove || step instanceof GentleAround || step instanceof GentleDocAttr) return step;
  if (step instanceof ReplaceStep) {
    // (one inline thing in place of another of its kind: a citation's papers, a reference's letters)
    const was = doc && step.to === step.from + 1 && step.slice.size === 1 ? doc.nodeAt(step.from) : null, now = was && step.slice.content.firstChild;
    if (was && !was.isText && was.isLeaf && now.type === was.type) return settingsBetween(step.from, was, now) || step;
    return new GentleReplace(step.from, step.to, step.slice, step.structure, doc && step.to > step.from ? piecesOf(doc.slice(step.from, step.to), step.from) : null);
  }
  if (step instanceof ReplaceAroundStep && doc && isMarkup(step)) {
    const was = doc.nodeAt(step.from);
    const set = was && settingsBetween(step.from, was, step.slice.content.firstChild);
    if (set) return set;
  }
  if (step instanceof ReplaceAroundStep) {
    const pieces = doc ? [[step.from, step.gapFrom], [step.gapTo, step.to]].flatMap(([from, to]) => piecesOf(doc.slice(from, to), from)) : [];
    return new GentleAround(step.from, step.to, step.gapFrom, step.gapTo, step.slice, step.insert, step.structure, false, pieces);
  }
  if (step instanceof AddNodeMarkStep) return new SettingStep(step.pos, { on: [step.mark] });
  if (step instanceof RemoveNodeMarkStep) return new SettingStep(step.pos, { off: [step.mark] });
  if (step instanceof AddMarkStep) return new GentleAdd(step.from, step.to, step.mark);
  if (step instanceof RemoveMarkStep) return new GentleRemove(step.from, step.to, step.mark);
  if (step instanceof MarkSet) return new MarkSet(step.steps.map((s) => gentleStep(s)));
  if (step instanceof AttrStep && doc) {
    const node = doc.nodeAt(step.pos);
    return node ? new SettingStep(step.pos, { attrs: { [step.attr]: step.value } }) : step;
  }
  if (step instanceof DocAttrStep) return new GentleDocAttr(step.attr, step.value);
  return step;
}

// A change about to be made: its steps made into these, in place, each doing to this document what the one it
// stands for did (one that doesn't is left as it is)
export function gentle(tr, end = null) {
  // (a replacement made by the thousand, or by prose itself: where someone else has just replaced the same
  // words, theirs stands and this one's isn't put in beside it)
  const once = !!tr.getMeta("onlyIfThere");
  tr.steps.forEach((step, i) => {
    const doc = tr.docs[i], next = gentleStep(step, doc);
    if (next === step) return;
    // (a setting's step has an empty map: nothing moved. Checked: it says less than what it stands for)
    if (next instanceof SettingStep && !next.apply(doc).doc?.eq(tr.docs[i + 1] || tr.doc)) return;
    if (once && next instanceof GentleReplace && next.to > next.from) next.back = true;
    if (!i && end !== null && next instanceof GentleReplace && next.from === end && next.to === end && next.slice.size) next.next = true;
    tr.steps[i] = next;
    if (next instanceof SettingStep) tr.mapping.maps[i] = next.getMap();
  });
  return tr;
}

// The plugin that does it to every change made here, those other plugins add too. (A filter: it's asked about
// each before it's made, and lets all through.) What comes from others, and what's undone, is as it should be
export const gentlePlugin = () => new Plugin({
  key: gentleKey,
  filterTransaction: (tr, state) => { if (tr.docChanged && !tr.getMeta("collab$") && !tr.getMeta("history$")) gentle(tr, gentleKey.getState(state)); return true; },
  // (its state: where the words you're typing end)
  // (after the history's own, which has the new one by then)
  state: { init: () => null, apply(tr, _, old, state) { const count = tr.getMeta("rebased"); if (count) for (const b of ["done", "undone"]) keepTwins(old["history$"]?.[b], state["history$"]?.[b], tr, count); return typed(tr, _); } },
});
export const gentleKey = new PluginKey("gentle");
function typed(tr, end) {
  if (!tr.docChanged) return end;
  if (tr.getMeta("collab$")) return end === null ? null : tr.mapping.map(end, -1);
  const i = tr.getMeta("history$") ? -1 : tr.steps.findLastIndex((s) => s instanceof ReplaceStep), step = tr.steps[i];
  return step && step.slice.size && !step.slice.openStart ? tr.mapping.slice(i + 1).map(step.from + step.slice.size, -1) : null;
}

// The history (prosemirror-history 1.5.1) knows which of its maps take each other back, but forgets it for those
// not sent yet when someone else's change comes in under them: words you'd deleted and got back with ⌘Z would no
// longer be yours to take back. Put into the new one (`after`) as the old one had them
const sizes = (map, puts) => { const out = []; map.forEach((a, b, c, d) => out.push(puts ? d - c : b - a)); return out; };
const sum = (list) => list.reduce((n, x) => n + x, 0);
function keepTwins(before, after, tr, count) {
  if (!before || !after || after === before) return;
  count = Math.min(before.items.length, count);
  const start = before.items.length - count, { mapping } = tr, place = new Map();
  let until = tr.steps.length, n = 0;
  for (let k = 0; k < count; k++) { const at = mapping.getMirror(count - 1 - k); if (at != null) { until = Math.min(until, at); place.set(start + k, n++); } }
  const first = start + Math.max(0, until - count);
  if (after.items.length !== first + n) return;   // (it was tidied up as well: its older part is made anew)
  for (const [i, k] of place) {
    const off = before.items.get(i).mirrorOffset, j = i - off;
    if (off == null || (j >= start && !place.has(j))) continue;
    const mine = after.items.get(first + k), to = j < start ? j : first + place.get(j);
    const took = sizes(after.items.get(to).map, false);
    if (sum(took) !== sum(sizes(mine.map, true))) continue;   // (not all of it is back)
    mine.mirrorOffset = first + k - to;
    mine.map = new PartsMap(mine.map.ranges, mine.map.inverted, took);
  }
}

// What's in the history from before people wrote together: how it takes those changes back
export function gentleHistory(state) {
  const h = state["history$"];
  if (h) for (const branch of [h.done, h.undone]) branch.items.forEach((item) => { if (item.step) item.step = gentleStep(item.step); });
}
