// What the status bar says of a document others save too (sharing.js): who has it open, that they saved,
// what a combine did. (Browser-free: tests/sharedtext.test.mjs.)

const pad = (n) => String(n).padStart(2, "0");
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const list = (xs) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// "14:32" today, "yesterday at 14:32", "3 Dec at 14:32"
export function timeOf(t, now = Date.now() / 1000, format = null) {
  const d = new Date(t * 1000), n = new Date(now * 1000);
  const clock = (format || ((x) => x.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })))(d);
  const day = (x) => `${x.getFullYear()}-${pad(x.getMonth())}-${pad(x.getDate())}`;
  if (day(d) === day(n)) return clock;
  if (day(d) === day(new Date(n.getFullYear(), n.getMonth(), n.getDate() - 1))) return `yesterday at ${clock}`;
  return `${d.toLocaleDateString([], { day: "numeric", month: "short", ...(d.getFullYear() === n.getFullYear() ? {} : { year: "numeric" }) })} at ${clock}`;
}
// ("from 14:32", "from yesterday at 14:32"; "at 14:32", but "yesterday at 14:32")
export const atTime = (t, now, format) => { const s = timeOf(t, now, format); return s.includes(" at ") ? s : `at ${s}`; };

const who = (o, me) => (o.name ? (me && o.name === me ? "You" : o.name) : "Someone else");

// Who else has it open: "Dana has this open, since 14:02"; one whose note has gone quiet "may still
// have this open"; "" with no one. me: your own name, on another computer of yours
export function openLine(others, me = "", now, format) {
  if (!others || !others.length) return "";
  const sure = others.filter((o) => !o.maybe), some = sure.length ? sure : others;
  if (some.length === 1) {
    const o = some[0], name = who(o, me), here = name === "You" ? "have this open on another computer" : sure.length ? "has this open" : "may still have this open";
    return `${name} ${name === "You" && !sure.length ? "may still have this open on another computer" : here}, since ${timeOf(o.since, now, format)}`;
  }
  const names = some.map((o) => who(o, me)).sort((a, b) => (a === "Someone else") - (b === "Someone else"));
  const said = names.length <= 3 ? list(names.map((n, i) => (n === "Someone else" && i ? "someone else" : n))) : `${names[0]}, ${names[1]} and ${names.length - 2} others`;
  return `${said} ${sure.length ? "have" : "may still have"} this open`;
}

// They saved while it's open here
export const savedLine = (by, t, me = "", now, format) => (by ? `${by === me ? "You" : by} saved changes ${atTime(t, now, format)}${by === me ? " elsewhere" : ""}` : `This file was changed ${atTime(t, now, format)}`);
export const copyLine = (c, me = "", now, format) => `There’s a conflicted copy beside this file${c.by ? `, ${c.by === me ? "yours" : `${c.by}’s`} from ${timeOf(c.t, now, format)}` : ""}`;

// Someone who isn't named: what their tracked changes are under, and how a sentence says it
export const UNKNOWN = "Changed outside prose";
export const NOBODY = "someone else";
export const tidy = (text) => String(text).replace(/(^|[.!?][”’"]? )someone else/g, "$1Someone else");

// What a combine did: "Combined with Dana’s changes from 14:32: 6 changes to review, 1 comment"
export function combinedLine({ who: name, t, changes = 0, comments = 0, notes = 0, apart = 0, settings = 0 }, now, format) {
  const parts = [];
  if (changes) parts.push(`${plural(changes, "change")} to review`);
  if (comments) parts.push(plural(comments, "comment"));
  if (notes) parts.push(`${plural(notes, "note")} where you both changed the same`);
  if (apart) parts.push(`${plural(apart, "thing")} not brought in`);
  if (settings) parts.push(`${plural(settings, "setting")} kept as yours`);
  return `Combined with ${name ? `${name}’s changes from ${timeOf(t, now, format)}` : `the changes saved elsewhere ${atTime(t, now, format)}`}: ${parts.length ? parts.join(", ") : "nothing to review"}`;
}
