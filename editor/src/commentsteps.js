// Every change to a comment as a step of the document's history (comments.js makes them), so ⌘Z and
// ⇧⌘Z take it back and make it again in order with the typing, and it can be sent, mapped through other
// people's changes and applied in another copy of the document, as a change to the text is. The threads are
// on the document (threads.js). (Browser-free: the tests import it.)
//
// One kind of step, each saying only what changed ({do, id, …}):
//   add      a new comment: thread, rank, place
//   remove   a comment deleted, its replies with it: only (the messages whoever did it had seen), still
//            (Delete Outdated: only while it's resolved); restore: put back
//   say      a message: msg. unsay: taken away, how "deleted" (its Delete) or "undone" (⌘Z after
//            posting); resay: put back where it was
//   edit     a message's words: from, text, edited. put: an edit taken back (or made again), from → to
//   set      resolved or todo: key, to
//   anchor   the words it's on: off them ("all", or places) and on others; place: on none now
//   open     the threads a document opens with
//   none     nothing (the reverse of a step that found nothing to do)
// left: words the comment was on though it was deleted (a cut taken back brought them): they stay marked.
// place: {on: [[from, to, was]], pos, text, was}: the words the comment is on, and where that is and what
// they say, for its card if they've gone by the time it arrives (anchors.js).
//
// Two people at once, whichever comes first: nobody's words go unseen.
// - Replies to one comment are all kept, in the order they got to the document's list of changes.
// - A reply, or an edit, to a comment (or message) deleted meanwhile brings it back, on its words.
//   Deleting a comment that's had a reply or an edit meanwhile leaves it, and so does taking back a new
//   comment someone has answered.
// - One message edited in two places: the later words, with the others after them (both).
// - Resolved, reopened, a to-do or not: the later one counts; on a deleted comment it's kept for if
//   it's put back. Delete Outdated leaves a comment reopened meanwhile.
// - Two deletions are one. Attached to other words in two places: the later.
// - Undo takes back only what you did, and only if it's still as you left it.

import { Fragment, Mark } from "prosemirror-model";
import { Step, StepResult, StepMap } from "prosemirror-transform";
import { schema } from "./schema.js";
import { Threads, threadsOf, fresh } from "./threads.js";
import { editedMessage } from "./commentedit.js";

const NONE = { do: "none" };
const comment = () => schema.marks.comment;
const isOf = (m, id) => m.type === comment() && m.attrs.id === id;

// 1. The marks. Where a comment's words are: [[from, to, was]], touching pieces as one
export function piecesOf(doc, id) {
  const out = [];
  doc.descendants((node, pos) => {
    const m = node.isInline && node.marks.find((x) => isOf(x, id));
    if (!m) return true;
    const last = out[out.length - 1], was = m.attrs.was || null;
    if (last && last[1] === pos && last[2] === was) last[1] = pos + node.nodeSize; else out.push([pos, pos + node.nodeSize, was]);
    return true;
  });
  return out;
}

// The marks on the text from..to changed (change: marks => marks)
function remark(node, from, to, change, start = 0) {
  const out = [];
  let same = true;
  node.forEach((child, offset) => {
    const a = start + offset, b = a + child.nodeSize, f = Math.max(a, from), t = Math.min(b, to);
    if (f >= t) { out.push(child); return; }
    const can = child.isInline && child.isAtom && node.type.allowsMarkType(comment());
    const marks = can ? change(child.marks) : child.marks, kept = Mark.sameSet(marks, child.marks);
    if (child.isText) {
      if (kept) { out.push(child); return; }
      same = false;
      if (f > a) out.push(child.cut(0, f - a));
      out.push(child.cut(f - a, t - a).mark(marks));
      if (t < b) out.push(child.cut(t - a));
      return;
    }
    const inner = child.content.size ? remark(child, from, to, change, a + 1) : child;
    if (inner === child && kept) { out.push(child); return; }
    same = false;
    out.push(kept ? inner : inner.mark(marks));
  });
  return same ? node : node.copy(Fragment.fromArray(out));
}

// Comments on the same words are kept in one order, by id: a mark taken off and put back leaves the
// document as it was
const inOrder = (a, b) => (a.type !== comment() || b.type !== comment() ? 0 : a.attrs.id < b.attrs.id ? -1 : a.attrs.id > b.attrs.id ? 1 : 0);
function withMark(marks, mark) {
  const rest = marks.filter((m) => !isOf(m, mark.attrs.id));
  let at = rest.findIndex((m) => m.type.rank > mark.type.rank || inOrder(mark, m) < 0);
  if (at < 0) at = rest.length;
  return [...rest.slice(0, at), mark, ...rest.slice(at)];
}
const strip = (doc, id, on) => on.reduce((d, [f, t]) => remark(d, f, t, (marks) => (marks.some((m) => isOf(m, id)) ? marks.filter((m) => !isOf(m, id)) : marks)), doc);
const put = (doc, id, on) => on.reduce((d, [f, t, was]) => { const mark = comment().create({ id, was: was || null }); return remark(d, f, t, (marks) => withMark(marks, mark)); }, doc);

// (every document read from a file comes through here, so two copies of one are alike: pandoc.js)
export function sorted(doc) {
  let ok = true;
  const many = (marks) => marks.filter((m) => m.type === comment());
  doc.descendants((n) => { const c = n.marks.length > 1 ? many(n.marks) : []; for (let i = 1; i < c.length; i++) if (inOrder(c[i - 1], c[i]) > 0) ok = false; return ok; });
  if (ok) return doc;
  return remark(doc, 0, doc.content.size, (marks) => { const c = many(marks).sort(inOrder); return marks.map((m) => (m.type === comment() ? c.shift() : m)); });
}

// The parts of the pieces that are within these places
const within = (pieces, places) => places.flatMap(([f, t]) => pieces.map(([a, b, was]) => [Math.max(a, f), Math.min(b, t), was]).filter(([a, b]) => a < b));

// A comment off all its words, but for the ones that were marked before what's taken back; and that it's
// back on its words, saying which were marked already
const asleep = (doc, op, on) => put(strip(doc, op.id, on), op.id, within(op.left || [], on));
const already = (doc, id) => { const left = piecesOf(doc, id); return left.length ? { left } : {}; };

const holding = (doc, threads) => doc.type.create({ ...doc.attrs, comments: threads }, doc.content, doc.marks);

// 2. What a step does: {doc, back (the change that takes it back exactly)}
const nothing = (doc) => ({ doc, back: NONE });
const messages = (e) => e.list.filter((x) => !x.off);
// (a message as whoever deletes it has seen it: its id and when it was last edited)
export const seen = (m) => [m.id, m.edited || null];
const unseen = (e, only) => messages(e).some(({ m }) => !only.some(([id, edited]) => id === m.id && edited === (m.edited || null)));
const fieldsOf = (m) => ({ text: m.text ?? null, edited: m.edited ?? null, earlier: m.earlier ?? null });
const withFields = (m, f) => { const out = { ...m }; for (const [k, v] of Object.entries(f)) if (v === null) delete out[k]; else out[k] = v; return out; };

const acts = {
  none: (doc) => nothing(doc),

  open(doc, op) {
    const was = threadsOf(doc);
    return { doc: holding(sorted(doc), Threads.fromJSON(op.state)), back: { do: "open", state: was.toJSON() } };
  },

  add(doc, op) {
    const T = threadsOf(doc), had = T.get(op.id);
    if (had && !had.gone) return nothing(doc);
    const on = op.place ? op.place.on : piecesOf(doc, op.id);
    const { fields, list } = fresh(op.thread, op.rank);
    return { doc: holding(put(strip(doc, op.id, on), op.id, on), T.with(op.id, { rank: op.rank, gone: false, fields, list })),
      back: { do: "remove", id: op.id, only: list.map((x) => seen(x.m)), place: op.place || null } };
  },

  remove(doc, op) {
    const T = threadsOf(doc), e = T.get(op.id), on = piecesOf(doc, op.id);
    if (!e) return on.length ? { doc: strip(doc, op.id, on), back: { do: "anchor", id: op.id, off: "all", on } } : nothing(doc);
    if (e.gone || (op.only && unseen(e, op.only)) || (op.still && !e.fields.resolved)) return nothing(doc);
    const { left, ...rest } = op;
    return { doc: holding(asleep(doc, op, on), T.with(op.id, { gone: true })),
      back: { ...rest, do: "restore", place: { pos: 0, text: "", was: null, ...(op.place || {}), on } } };
  },

  restore(doc, op) {
    const T = threadsOf(doc), e = T.get(op.id);
    if (!e || !e.gone) return nothing(doc);
    const { still, ...rest } = op;
    return { doc: holding(put(doc, op.id, op.place.on), T.with(op.id, { gone: false })),
      back: { ...rest, do: "remove", only: messages(e).map((x) => seen(x.m)), ...(still && e.fields.resolved ? { still } : {}), ...already(doc, op.id) } };
  },

  say(doc, op) {
    const e = threadsOf(doc).get(op.id);
    if (!e || e.list.some((x) => x.m.id === op.msg.id && !x.off)) return nothing(doc);
    return spoken(doc, op, op.msg.id, "undone", [...e.list.filter((x) => x.m.id !== op.msg.id), { m: op.msg, off: null }]);
  },

  unsay(doc, op) {
    const T = threadsOf(doc), e = T.get(op.id), at = e ? e.list.findIndex((x) => x.m.id === op.msgId && !x.off) : -1;
    if (at < 0) return nothing(doc);
    const { m } = e.list[at], live = messages(e);
    // (the comment itself, answered since; a message edited since it was deleted: they stay)
    if (live.length > 1 && live[0].m === m && op.how === "undone" && unseen(e, op.only || [])) return nothing(doc);
    if (op.edited !== undefined && op.edited !== (m.edited || null)) return nothing(doc);
    return unspoken(doc, op, e, e.list.map((x, i) => (i === at ? { m, off: op.how } : x)), { do: "resay", id: op.id, msgId: op.msgId, how: op.how, ...(op.edited !== undefined ? { edited: op.edited } : {}) });
  },

  resay(doc, op) {
    const e = threadsOf(doc).get(op.id), at = e ? e.list.findIndex((x) => x.m.id === op.msgId && x.off) : -1;
    if (at < 0) return nothing(doc);
    return spoken(doc, op, op.msgId, e.list[at].off, e.list.map((x, i) => (i === at ? { m: x.m, off: null } : x)));
  },

  edit(doc, op) {
    const e = threadsOf(doc).get(op.id), at = e ? e.list.findIndex((x) => x.m.id === op.msgId) : -1;
    if (at < 0) return nothing(doc);
    const { m, off } = e.list[at];
    if (!off && !e.gone && (m.text ?? "") === op.text) return nothing(doc);
    const next = editedMessage(m, bothWords(m.text ?? "", op.from, op.text), op.edited, op.earlier);
    return changed(doc, op, e, at, next, null, { do: "put", id: op.id, msgId: op.msgId, from: fieldsOf(next), to: fieldsOf(m), off: off || null });
  },

  put(doc, op) {
    const e = threadsOf(doc).get(op.id), at = e ? e.list.findIndex((x) => x.m.id === op.msgId) : -1;
    if (at < 0) return nothing(doc);
    const { m, off } = e.list[at], now = fieldsOf(m);
    if (now.text !== op.from.text || now.edited !== op.from.edited) return nothing(doc);
    return changed(doc, op, e, at, withFields(m, op.to), op.off !== undefined ? op.off : off, { do: "put", id: op.id, msgId: op.msgId, from: op.to, to: now, off: off || null });
  },

  set(doc, op) {
    const T = threadsOf(doc), e = T.get(op.id), is = e ? e.fields[op.key] ?? null : null;
    if (!e || is === op.to || (op.if !== undefined && is !== op.if)) return nothing(doc);
    return { doc: holding(doc, T.with(op.id, { fields: { ...e.fields, [op.key]: op.to } })), back: { do: "set", id: op.id, key: op.key, to: is, if: op.to } };
  },

  anchor(doc, op) {
    const e = threadsOf(doc).get(op.id), cur = piecesOf(doc, op.id);
    // (deleted meanwhile; or the words chosen for it were: it stays where it is)
    if ((e && e.gone) || (op.off === "all" && !op.on.length && !op.place && !op.back)) return nothing(doc);
    const off = op.off === "all" ? cur : op.off;
    const back = { do: "anchor", id: op.id, back: true, ...(op.off === "all" ? { off: "all", on: cur } : { off: [...off, ...op.on].map(([f, t]) => [f, t]), on: within(cur, [...off, ...op.on]) }),
      ...(op.prev ? { place: op.prev } : {}), ...(op.place ? { prev: op.place } : {}) };
    return { doc: put(strip(doc, op.id, off), op.id, op.on), back };
  },
};

// (what takes these back needs to know what had been said by then: `only`, as remove has it)
const saidBy = (list) => list.filter((x) => !x.off).map((x) => seen(x.m));

// A message in (say, resay): its comment back too, if it was deleted (regone: to be deleted again with it)
function spoken(doc, op, msgId, how, list) {
  const T = threadsOf(doc), e = T.get(op.id), gone = e.gone && !!op.asleep, wake = e.gone && !gone, on = wake && op.place ? op.place.on : [];
  const first = list.find((x) => !x.off).m.id === msgId;
  return { doc: holding(put(doc, op.id, on), T.with(op.id, { gone, list })),
    back: { do: "unsay", id: op.id, msgId, how, ...(op.edited !== undefined ? { edited: op.edited } : {}), ...(wake ? { regone: true, ...already(doc, op.id) } : {}),
      ...(wake || first ? { only: saidBy(list) } : {}), ...(op.place ? { place: op.place } : {}) } };
}

// …and out again
function unspoken(doc, op, e, list, back) {
  const gone = !!op.regone && !e.gone && !unseen(e, op.only || []), on = gone ? piecesOf(doc, op.id) : [];
  return { doc: holding(gone ? asleep(doc, op, on) : doc, threadsOf(doc).with(op.id, { list, gone: gone || e.gone })), back: { ...back, ...(e.gone ? { asleep: true } : {}), ...placed(op.place, gone && on) } };
}

const placed = (place, on) => (on ? { place: { pos: 0, text: "", was: null, ...(place || {}), on } } : place ? { place } : {});

// A message's words changed: by an edit, which brings back the message and its comment if they were deleted
// meanwhile, or an edit taken back (regone: what it brought back goes again) or made again (wake)
function changed(doc, op, e, at, m, off, back) {
  const T = threadsOf(doc), list = e.list.map((x, i) => (i === at ? { m, off } : x));
  const wake = e.gone && (op.do === "edit" || !!op.wake), sleep = !e.gone && !!op.regone && !unseen(e, op.only || []);
  const on = sleep ? piecesOf(doc, op.id) : wake && op.place ? op.place.on : [];
  return { doc: holding(sleep ? asleep(doc, op, on) : put(doc, op.id, on), T.with(op.id, { list, gone: sleep || (e.gone && !wake) })),
    back: { ...back, ...(wake ? { regone: true, only: saidBy(list), ...already(doc, op.id) } : sleep ? { wake: true } : {}), ...placed(op.place, sleep && on) } };
}

// The words an edit leaves: its own; and where someone had changed the ones it was made from, theirs too
const ALSO = "\n(edited at the same time to: “";
export function bothWords(now, from, text) {
  if (now === from || now === text || from === undefined) return text;
  if (now.startsWith(from + ALSO)) return text + now.slice(from.length);
  return `${text}${ALSO}${now}”)`;
}

// 3. The step
export class CommentStep extends Step {
  constructor(op) { super(); this.op = op; }
  apply(doc) { return StepResult.ok(acts[this.op.do](doc, this.op).doc); }
  getMap() { return StepMap.empty; }
  invert(doc) { return new CommentStep(acts[this.op.do](doc, this.op).back); }
  // (never dropped, whatever has become of the words: a comment on words deleted meanwhile is one
  // whose words were deleted)
  map(mapping) {
    const op = { ...this.op }, places = (on) => on.map(([f, t, ...was]) => [mapping.map(f, 1), mapping.map(t, -1), ...was]).filter(([f, t]) => f < t);
    for (const k of ["place", "prev"]) if (op[k]) op[k] = { ...op[k], pos: mapping.map(op[k].pos, -1), on: places(op[k].on) };
    for (const k of ["on", "off", "left"]) if (Array.isArray(op[k])) op[k] = places(op[k]);
    return new CommentStep(op);
  }
  toJSON() { return { stepType: "proseComment", ...this.op }; }
  static fromJSON(_, { stepType, ...op }) {
    if (!Object.hasOwn(acts, op.do)) throw new RangeError(`prose doesn't know this change to a comment: ${op.do}`);
    return new CommentStep(op);
  }
}
Step.jsonID("proseComment", CommentStep);
