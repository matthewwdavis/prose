// Whole editors (fullapp.mjs) writing together through livesession.js, at random: what the tests of it share.
//
//   wrong = await fullSession(seed, { people, track, kind })      // "" if nothing went wrong
//
// Without `relay` a session is the same each time for the same seed: the log is a list here, and every timer the
// test's own. With it ({ relay, carrier }) it goes through the real relay, over a network that loses, doubles and
// cuts (fulllive.test.mjs), in the time that takes: the seed then gives what people do, not when it arrives.
// `node tests/fulllive.mjs <seed> ['{"track":true}']` tells one, step by step.
import { fullApp, ownClock, within, schema, N } from "./fullapp.mjs";
import { random, coin, namesOn, settled, lines, setClock, sampleThreads } from "./together.mjs";
import { sleep, until, wire, through } from "./liverelays.mjs";
import { startSession, joinSession } from "../src/livesession.js";
import { threadsOf } from "../src/threads.js";
import { detachedOf } from "../src/anchors.js";
import { acceptAll, rejectAll, MARKER } from "../src/settle.js";
import { acceptAt, rejectAt } from "../src/track.js";
import { moveItem } from "../src/movefigure.js";
import { setVersions } from "../src/versions.js";
import { setSearch, replaceAll } from "../src/search.js";
import { insertTableNote } from "../src/tablenotes.js";
import { refsChange } from "../src/refsstep.js";
import { undoDepth } from "prosemirror-history";
import { isSuggestChangesEnabled } from "@handlewithcare/prosemirror-suggest-changes";
import { addRowAfter, addColumnAfter, deleteColumn, deleteRow, TableMap } from "prosemirror-tables";
import { sendableSteps } from "prosemirror-collab";

// 1. A log that's a list. Each hears of it when they're told to (hear), some of it at a time
export class ListLog {
  constructor() { this.list = []; this.version = 0; }
  member(me) {
    const log = this, calls = { steps: [], note: [], status: [] };
    return {
      onPresence() {}, setPresence() {}, place() { return { n: this.seen, version: this.version, chain: "" }; },
      me, version: 0, seen: 0, away: false, status: { state: "live" },
      onSteps: (f) => calls.steps.push(f), onNote: (f) => calls.note.push(f), onStatus: (f) => calls.status.push(f),
      send(steps, clientID, version) {
        if (this.away) return Promise.resolve({ accepted: false, reason: "away" });
        if (version !== log.version || version !== this.version) return Promise.resolve({ accepted: false, reason: "behind" });
        log.list.push({ from: me, steps: JSON.stringify(steps), clientID });
        log.version += steps.length;
        return Promise.resolve({ accepted: true, n: log.list.length });
      },
      note(name, data) { log.list.push({ from: me, note: name, data: JSON.stringify(data) }); return Promise.resolve({ accepted: true }); },
      hear(most = Infinity) {
        for (; most > 0 && this.seen < log.list.length && !this.away; most--) {
          const x = log.list[this.seen++], mine = x.from === me;
          if (x.note) for (const f of calls.note) f({ name: x.note, data: JSON.parse(x.data), mine });
          else { const steps = JSON.parse(x.steps), version = this.version; this.version += steps.length; for (const f of calls.steps) f({ steps, clientID: x.clientID, version, mine }); }
        }
      },
      stop() {}, close: async () => {},
    };
  }
}

// 2. The document they write in: each kind of thing prose's own code keeps in order
const t = (s, ...marks) => schema.text(s, marks), p = (...c) => N.paragraph.create(null, c.map((x) => (typeof x === "string" ? t(x) : x)));
const on = (id) => schema.marks.comment.create({ id });
export function fullDoc() {
  const cell = (s) => N.table_cell.create(null, p(s)), row = (...c) => N.table_row.create(null, c.map(cell));
  const table = (id, note) => N.table_figure.create({ id }, [N.table_caption.create(null, t("Leaf sizes.")), N.table.create(null, [row("Leaf", "4"), row("Root", "9")]), N.table_notes.create(null, N.table_note.create({ id: note }, t("Means.")))]);
  const figure = (id, said) => N.figure.create({ id, asset: `${id}.pdf`, width: 200, height: 100, panels: "a,b" }, N.figcaption.create(null, t(said)));
  return N.doc.create(null, [N.title.create(null, t("Leaf area in birch")), N.author_block.create(), N.heading.create({ level: 1, id: "h-results" }, t("Results")),
    p("The ", t("oldest leaves", on("c1")), " grow wide in ", t("wet", on("c2"), on("c3")), t(" summers", on("c3")), " and stay small in dry ones ", N.citation.create({ keys: ["birch2020"] }), "."),
    figure("fig-a", "Leaves by year. a, Wet years. b, Dry years."),
    p("Copper as ", N.term.create({ name: "cop", runs: [{ text: "Cu", marks: [] }] }), " is in ", N.xref.create({ target: "fig-a" }), " and ", N.xref.create({ target: "tbl-a" }), ". Roots reach ", t("deeper", on("c4")), " than the crown is wide."),
    table("tbl-a", "tn-a"), N.math_display.create({ id: "eq-a", tex: "x" }), figure("fig-b", "Roots."), p("The colour of each leaf was read by eye, and the colour chart kept dry."),
    N.heading.create({ level: 1, id: "" }, t("Methods")), p("We measured each tree twice."),
    N.supplement.create(null, [N.heading.create({ level: 1, id: "" }, t("Supplementary Methods")), p("Leaves were dried for a week."), table("stbl-b", "tn-b")])]);
}
export function textDoc() {
  return N.doc.create(null, [N.title.create(null, t("Leaf area in birch")), p("The ", t("oldest leaves", on("c1")), " grow wide in ", t("wet", on("c2"), on("c3")), t(" summers", on("c3")), " and stay small in dry ones."),
    p("Roots reach ", t("deeper", on("c4")), " than the crown is wide."), p("The colour of each leaf was read by eye.")]);
}
const REFERENCES = ["birch2020", "alder2019", "elm2011"].map((id, i) => ({ id, type: "article-journal", title: `On ${id}`, DOI: `10.1/${id}`, issued: { "date-parts": [[2011 + i]] } }));
const SETTINGS = { terms: [{ name: "cop", runs: [{ text: "Cu", marks: [] }] }], abbreviations: [{ short: "SLA", long: "specific leaf area" }], versions: { list: [{ name: "Paper", journal: null }, { name: "Thesis", journal: null }], shown: null, all: null } };

// 3. What people do: name → [how often, (person, random, word) => …]
const blocks = (a) => { const out = []; a.state.doc.descendants((n, pos) => { if (n.isTextblock) out.push([pos + 1, n.content.size]); return !n.isTextblock; }); return out; };
function stretch(a, r, most = 12) { const [start, size] = r.pick(blocks(a)), from = r.below(size + 1); return { from: start + from, to: start + Math.min(size, from + r.below(most + 1)) }; }
const near = (a, r) => { try { a.select(stretch(a, r).from); return true; } catch { return false; } };   // (inside what's one thing: no cursor goes there)
const find = (a, r, type) => { const at = []; a.state.doc.descendants((n, pos) => { if (n.type === type) at.push(pos); return true; }); return at.length ? r.pick(at) : null; };
const d = (a, command) => command(a.state, a.view.dispatch);
const cut = (a) => { const slice = a.state.selection.content(); d(a, (s, go) => go(s.tr.deleteSelection())); return slice; };
const FOUND = ["colour", "leaf", "wide"];
export const plain = {
  type: [14, async (a, r, w) => { if (near(a, r)) await a.type(`${w()} `); }],
  "type on": [10, async (a, r, w) => a.type(`${w()} `)],
  delete: [5, (a, r) => { const { from, to } = stretch(a, r); if (to > from) { a.select(from, to); if (!a.press("Backspace")) cut(a); } }],
  backspace: [4, (a, r) => { if (near(a, r)) for (let i = r.below(4); i >= 0; i--) a.press("Backspace"); }],
  replace: [3, async (a, r, w) => { const { from, to } = stretch(a, r); a.select(from, to); await a.type(w()); }],
  "delete far": [1, (a, r) => { const x = stretch(a, r).from, y = stretch(a, r).to; a.select(Math.min(x, y), Math.max(x, y)); if (!a.state.selection.empty) cut(a); }],
  enter: [3, (a, r) => { if (near(a, r)) a.press("Enter"); }],
  "a new comment": [2, (a, r, w) => { const { from, to } = stretch(a, r); if (to > from) { a.select(from, to); if (a.comments.add()) a.comments.post(a.comments.active, w()); } }],
  reply: [3, (a, r, w) => { const ids = Object.keys(a.comments.threads); if (ids.length) a.comments.post(r.pick(ids), w()); }],
  "resolve or delete a comment": [1, (a, r) => { const ids = Object.keys(a.comments.threads); if (ids.length) { const id = r.pick(ids); if (r.chance(0.7)) a.comments.resolve(id, r.chance(0.6)); else a.comments.remove(id); } }],
  undo: [6, (a) => a.run("undo")], redo: [3, (a) => a.run("redo")],
};
const settling = {
  accept: [2, (a, r) => { near(a, r); d(a, acceptAt); }], reject: [2, (a, r) => { near(a, r); d(a, rejectAt); }],
  "accept all": [0.4, (a) => a.run("acceptAll")], "reject all": [0.4, (a) => a.run("rejectAll")],
};
const whole = {
  "type what prose sees to": [8, async (a, r, w) => { if (!near(a, r)) return; await a.type(r.pick(["see Fig. 2 ", "see Fig. 1a, b ", "10mm ", "P<0.05 ", `"${w()}" `, "\\cop ", "it was. then ", "specific leaf area ", "Table 1 ", "`x` "])); if (r.chance(0.3)) a.press("Backspace"); }],
  format: [3, (a, r) => { const { from, to } = stretch(a, r); a.select(from, to); a.run(r.pick(["bold", "italic", "superscript", "clearFormatting", "highlight_yellow"])); }],
  style: [2, (a, r) => { if (near(a, r)) a.run(r.pick(["styleH1", "styleNormal", "styleQuote", "bullets", "numbers", "indent", "outdent"])); }],
  "leave out": [2, (a, r) => { const { from, to } = stretch(a, r); a.select(from, r.chance(0.5) ? from : to); a.leaveOutNow("toggle"); }],
  versions: [2, (a, r) => { const { from, to } = stretch(a, r); a.select(from, to); d(a, setVersions(r.pick([["Paper"], ["Thesis"], null]), ["Paper", "Thesis"])); }],
  cite: [3, (a, r) => { if (!near(a, r)) return; const at = a.state.selection.from; if (!a.state.selection.$from.parent.type.contentMatch.matchType(N.citation)) return; const tr = a.state.tr.insert(at, N.citation.create({ keys: [r.pick(REFERENCES).id] })); a.joinCitationsAround(tr, at); a.view.dispatch(tr); }],
  "a reference's details": [1, (a, r, w) => { const ref = r.pick(a.references), tr = refsChange(a.state, a.references, { [ref.id]: r.chance(0.8) ? { ...ref, [r.pick(["title", "volume"])]: w() } : null }); if (tr) a.rawDispatch(tr); }],
  table: [3, (a, r) => { const at = find(a, r, N.table_cell); if (at !== null) { a.select(at + 2); d(a, r.pick([addRowAfter, addColumnAfter, deleteRow, insertTableNote])); } }],
  "move a figure or table": [2, (a, r) => { const at = find(a, r, r.pick([N.figure, N.table_figure, N.math_display])); if (at !== null) { a.view.dispatch(a.state.tr.setSelection(NodeSelection.create(a.state.doc, at))); d(a, moveItem(r.pick([-1, 1]))); } }],
  "a figure's settings": [2, (a, r, w) => { const at = find(a, r, N.figure); if (at !== null) a.view.dispatch(a.state.tr.setNodeMarkup(at, null, { ...a.state.doc.nodeAt(at).attrs, [r.pick(["alt", "where"])]: w() })); }],
  "replace all": [1, (a, r) => { setSearch(a.view, r.pick(FOUND), {}); replaceAll(a.view, r.pick(["hue", "blade", "broad"])); }],
  "a spelling exchange": [1, (a) => { const all = a.spelling("colour", "color"); if (!all.length) return; const tr = a.state.tr; for (const i of [...all].reverse()) tr.insertText("color", i.from, i.to); a.view.dispatch(tr.setMeta("onlyIfThere", true)); }],
  paste: [2, (a, r, w) => { if (near(a, r)) a.paste([w(), `${w()} in Fig. 1 was 5mm wide.`, ...(r.chance(0.5) ? ["", w()] : [])]); }],
  move: [2, (a, r) => { const { from, to } = stretch(a, r, 40); if (to === from) return; a.select(from, to); const slice = cut(a); if (near(a, r)) within(() => a.view.dispatch(a.state.tr.replaceSelection(a.freshIds(slice)).setMeta("paste", true))); }],
};
export const KINDS = { text: plain, "text, settled": { ...plain, ...settling }, whole: { ...plain, ...settling, ...whole } };
const { NodeSelection } = await import("prosemirror-state");
// (every letter another one: what's become of each can be told)
const letter = (n) => String.fromCodePoint(0x4e00 + n), letters = (n, many) => Array.from({ length: many }, (_, i) => letter(n + i)).join("");
KINDS.letters = Object.fromEntries(Object.entries(plain).filter(([name]) => !name.includes("comment") && name !== "reply"));
// The same with a table and a figure in it, and rows, columns and whole tables taken out while someone writes in them
KINDS["letters, tables"] = { ...KINDS.letters,
  table: [10, (a, r) => { const at = find(a, r, N.table_cell); if (at !== null) { a.select(at + 2); d(a, r.pick([addRowAfter, addColumnAfter, deleteRow, deleteRow, deleteColumn])); } }],
  "type in a cell": [14, async (a, r, w) => { const at = find(a, r, r.pick([N.table_cell, N.table_cell, N.table_caption, N.table_note, N.figcaption])); if (at !== null) { try { a.select(at + (a.state.doc.nodeAt(at).type === N.table_cell ? 2 : 1)); } catch { return; } await a.type(w()); } }],
  "a table or figure deleted": [1, (a, r) => { const at = find(a, r, r.pick([N.figure, N.table_figure])); if (at !== null) { a.view.dispatch(a.state.tr.setSelection(NodeSelection.create(a.state.doc, at))); a.press("Backspace"); } }],
  "move a figure or table": whole["move a figure or table"] };
const lettersTables = () => { let k = 200; const w = () => letters(k += 5, 4), cell = () => N.table_cell.create(null, p(w())), rows = [0, 1, 2].map(() => N.table_row.create(null, [cell(), cell(), cell()]));
  return N.doc.create(null, [...lettersDoc().content.content.slice(0, 4), N.table_figure.create({ id: "tbl-a" }, [N.table_caption.create(null, t(w())), N.table.create(null, rows), N.table_notes.create(null, [N.table_note.create({ id: "tn-a" }, t(w()))])]), N.figure.create({ id: "fig-a", asset: "a.pdf" }, N.figcaption.create(null, t(w()))), p(w())]); };
const lettersDoc = () => N.doc.create(null, [N.title.create(null, t(letters(0, 8))), ...[0, 1, 2, 3, 4, 5].map((i) => p(letters(10 + i * 30, 24)))]);
const lettersIn = (doc) => { const seen = new Map(); doc.descendants((n) => { if (n.isText) for (const c of n.text) if (c >= letter(0)) seen.set(c, (seen.get(c) || 0) + 1); }); return seen; };

// 4. How the copies differ, once everyone has everything
// (places: false leaves out where the card of a comment whose words are all gone stands: each editor takes it along by
// itself, and after a long time away it can stand a few words off)
export function differences(people, { places = true } = {}) {
  const of = (a) => {
    const { attrs, ...text } = a.state.doc.toJSON();
    return { text, "document's own": { ...attrs, comments: null }, comments: threadsOf(a.state.doc), detached: [...detachedOf(a.state)].sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([id, d]) => [id, places ? d : { ...d, pos: 0 }]),
      saved: Object.fromEntries(Object.entries(a.comments.data().comments).map(([id, c]) => [id, places || !c.detached ? c : { ...c, detached: { ...c.detached, at: 0 } }]).map(([id, c]) => [id, Object.fromEntries(Object.entries(c).sort(([x], [y]) => (x < y ? -1 : 1)))])), references: a.references, settings: Object.fromEntries(Object.entries(a.settings).filter(([k]) => k !== "id" && k !== "copyOf").sort(([x], [y]) => (x < y ? -1 : 1))) };
  };
  const [first, ...rest] = people.map(of), out = [];
  rest.forEach((b, i) => { for (const k of Object.keys(first)) { const x = JSON.stringify(first[k]), y = JSON.stringify(b[k]); if (x !== y) { let at = 0; while (x[at] === y[at]) at++; out.push(`${k} of ${people[0].author()} and ${people[i + 1].author()}, from letter ${at}:\n  ${x.slice(Math.max(0, at - 120), at + 160)}\n  ${y.slice(Math.max(0, at - 120), at + 160)}`); } } });
  // (a row with no cells at all is what one person's deleting from the text into a table leaves too)
  people[0].state.doc.descendants((n) => { if (n.type === N.table && !n.toString().includes("table_row,") && !n.toString().includes("table_row)") && TableMap.get(n).problems) out.push(`a table that's short of cells: ${n}`); return !n.isTextblock; });
  for (const a of people) { try { a.state.doc.check(); } catch (e) { out.push(`${a.author()}'s document: ${e.message}`); } for (const s of a.said) if (s.startsWith("not tracked")) out.push(`${a.author()}: ${s}`); }
  return out;
}
const threads = () => { const all = sampleThreads(); return all; };

// 5. One session: everyone does what they like, hears of others' changes when they come; then all of it's sent and
// heard, everyone takes back all they can, and again
export async function fullSession(seed, { people = ["Ann", "Ben"], turns = 24, track = false, kind = "whole", relay = null, carrier, timing, stats = {}, log = null, takeBack = true, without = [] } = {}) {
  const r = random(seed), wrong = [], count = (k, by = 1) => { stats[k] = (stats[k] || 0) + by; };
  const clock = relay ? null : ownClock(), restore = relay ? () => {} : setClock(r), list = relay ? null : new ListLog();
  const lot = Object.entries(KINDS[kind]).filter(([name]) => !without.includes(name)).flatMap(([name, [often, run]]) => Array(Math.ceil(often * 5)).fill([name, run]));
  const byLetter = kind.startsWith("letters");
  let n = 0, apps = [];
  // (letters: those anyone has seen, and those someone took out themselves and nobody put back)
  const every = new Set(), out = new Set(), again = new Set();   // (again: put back by an undo or a redo)
  const flush = async () => { for (let i = 0; i < 12; i++) await null; };
  const errors = [], error = console.error;
  console.error = (...x) => errors.push(x.map((y) => y?.stack || String(y)).join(" "));
  try {
    apps = people.map((name, i) => (i ? fullApp(name) : fullApp(name, { doc: kind === "whole" ? fullDoc() : kind === "letters" ? lettersDoc() : kind === "letters, tables" ? lettersTables() : textDoc(), comments: threads(), references: REFERENCES, settings: kind === "whole" ? SETTINGS : {}, meta: { title: "Leaf area in birch" } })));
    clock?.tick(2000);
    // (each letter, as it's put in or taken out by someone's own doing: others' changes come in at any moment)
    if (byLetter) for (const a of apps) {
      const goes = a.baseDispatch.bind(a);
      a.baseDispatch = (tr) => {
        const had = tr.docChanged && !tr.getMeta("collab$") ? lettersIn(a.state.doc) : null, done = goes(tr);
        if (!had) return done;
        const now = lettersIn(a.state.doc);
        for (const c of had.keys()) if (!now.has(c)) out.add(c);
        for (const c of now.keys()) if (!had.has(c)) { out.delete(c); every.add(c); if (tr.getMeta("history$")) again.add(c); }
        return done;
      };
    }
    const base = apps[0].state.doc;
    for (const c of lettersIn(base).keys()) every.add(c);
    if (track) apps[0].run("trackToggle");
    const first = startSession(apps[0], relay ? { relay, carrier, timing } : { live: list.member("m0") });
    const lives = [first], sessions = [first];
    for (let i = 1; i < apps.length; i++) sessions.push(null);
    const joinAll = async () => {
      for (let i = 1; i < apps.length; i++) {
        for (;;) {
          const s = joinSession(apps[i], relay ? { relay, carrier, timing, key: first.key } : { live: list.member(`m${i}`) });
          sessions[i] = s;
          if (!relay) { s.live.hear(); break; }
          // (before the session is there: again)
          if (await Promise.race([s.ready, sleep(20000)])) break;
          await sleep(20);
        }
        if (track && !isSuggestChangesEnabled(apps[i].state)) apps[i].run("trackToggle");
      }
    };
    if (relay) await until(() => first.live.status.state === "live", () => `the session's start: ${JSON.stringify([first.over, first.why, first.live.status])}`, 30000);
    await joinAll();
    const names = apps.map((a) => a.author());
    const act = async (i, name, run) => {
      const a = apps[i], before = track ? namesOn(a.state.doc).waiting : null;
      await run(a, r, () => { if (!byLetter) return coin(++n); n += 4; return letters(300 + n, 4); });
      await flush();
      if (before && name === "undo") for (const [who, had] of before) if (who !== names[i]) { const lost = had - (namesOn(a.state.doc).waiting.get(who) || 0); if (lost > 0) count("others' letters gone by undo", lost); }
      count("things done");
      log?.(`${names[i]}: ${name}`, a);
    };
    const settle = async () => {
      if (relay) { await until(() => sessions.every((s) => s.over || (!s.waiting && s.live.version === Math.max(...sessions.map((x) => x.live.version)))), () => `everyone has everything (${seed}): ${JSON.stringify(sessions.map((s) => [s.over, s.why, s.live.status, s.live.version, s.version, s.inbox.length, s.held, !!s.sending, !!s.timer]))}`, 30000); return; }
      for (let i = 0; i < 400; i++) {
        for (const s of sessions) { s.live.away = false; s.live.hear(); }
        clock.tick(100);
        await flush();
        if (i > 8 && sessions.every((s) => s.over || (!s.waiting && s.live.seen === list.list.length))) return;
      }
      wrong.push(`never settled: ${sessions.map((s) => `${s.over} ${s.why} ${s.inbox.length} ${!!sendableSteps(s.app.view.state)} ${s.version}/${s.live.version}`)}`);
    };
    const check = async (when) => {
      await settle();
      wrong.push(...differences(apps).map((x) => `${when}: ${x}`));
      for (const s of sessions) if (s.over) wrong.push(`${when}: ${s.app.author()}'s session ended: ${s.why}`);
      if (byLetter) {
        const now = lettersIn(apps[0].state.doc);
        for (const c of every) { const many = now.get(c) || 0; const by = again.has(c) ? "put back" : "typed"; if (many > 1) count(`a letter ${by}, there twice`); if (!many && !out.has(c)) { count(`a letter ${by}, gone`); log?.(`${when}: ${c}, ${by}, is gone`); } if (many && out.has(c)) count("letters back that someone took out"); }
        count("letters", every.size);
        if ([...every].some((c) => !now.has(c) && !out.has(c) && !again.has(c))) stats[`typed letters gone, seed ${seed}`] = 1;
      }
      if (!track) return;
      const doc = apps[0].state.doc;
      wrong.push(...namesOn(doc).wrong.map((x) => `${when}: ${x}`));
      for (const [what, how] of [["accepted", acceptAll], ["rejected", rejectAll]]) {
        const out = settled(doc, how);
        try { out.check(); } catch (e) { wrong.push(`${when}, ${what}: ${e.message}`); }
        if (lines(out).includes(MARKER)) { count("an invisible mark left"); log?.(`${when}, ${what}: something of the changes is left`); }
        if (what === "rejected" && kind === "text") { count("ends"); if (lines(out) !== lines(base)) { count("not as it was"); log?.(`${when}: rejected, not as it was: ${lines(out)}`); } }
      }
    };
    for (let i = 0; i < turns; i++) {
      await act(r.below(apps.length), ...r.pick(lot));
      if (relay) { if (r.chance(0.3)) await sleep(r.below(6)); else await sleep(0); } else {
        if (r.chance(0.6)) clock.tick(r.pick([1, 20, 80, 500]));
        if (r.chance(0.5)) { const s = r.pick(sessions); if (r.chance(0.1)) s.live.away = !s.live.away; s.live.hear(1 + r.below(4)); log?.(`${s.app.author()} hears`, s.app); }
      }
      await flush();
    }
    await check("at the end");
    if (takeBack) {
      for (let i = 0; i < apps.length; i++) for (let k = 0; k < 100 && undoDepth(apps[i].state); k++) { await act(i, "undo", (a) => a.run("undo")); if (relay) { if (r.chance(0.2)) await sleep(1); } else if (r.chance(0.2)) { clock.tick(20); r.pick(sessions).live.hear(); } }
      await check("all taken back");
    }
    count("sessions");
    count("steps", first.live.version);
  } catch (e) { wrong.push(e.stack); } finally {
    wrong.push(...errors);
    console.error = error;
    // (through a relay: ended there too, or it keeps them all)
    if (relay && apps[0]?.live) await Promise.race([apps[0].live.leave({ end: true }).catch(() => {}), sleep(1000)]);
    for (const a of apps) a.live?.end("test over");
    clock?.off();
    restore();
  }
  return wrong.join("\n");
}

// Two of them to do things in turn with, by the test's own clock: run({ ann, ben, together, clock, sessions }).
// together(): everything sent, heard and done. At the end the copies are alike
export async function pair({ doc = fullDoc(), track = false, comments = threads(), settings = SETTINGS, people = ["Ann", "Ben"], alike = true, before = () => {}, ...more } = {}, run) {
  const clock = ownClock(), restore = setClock(random(7)), log = new ListLog();
  const flush = async () => { for (let i = 0; i < 12; i++) await null; };
  const apps = people.map((name, i) => fullApp(name, i ? {} : { doc, comments, references: REFERENCES, settings, meta: { title: "Leaf area in birch" }, ...more }));
  try {
    clock.tick(2000);
    await before(apps[0]);
    if (track) apps[0].run("trackToggle");
    const sessions = [startSession(apps[0], { live: log.member("m0") })];
    for (let i = 1; i < apps.length; i++) { sessions.push(joinSession(apps[i], { live: log.member(`m${i}`) })); sessions[i].live.hear(); if (track && !isSuggestChangesEnabled(apps[i].state)) apps[i].run("trackToggle"); }
    const together = async () => { for (let i = 0; i < 12; i++) { for (const s of sessions) s.live.hear(); clock.tick(100); await flush(); } };
    await together();
    const out = await run({ ann: apps[0], ben: apps[1], apps, sessions, together, clock, log, flush });
    await together();
    if (alike) { const d = differences(apps); if (d.length) throw new Error(d.join("\n")); }
    return out;
  } finally {
    for (const a of apps) a.live?.end("test over");
    clock.off();
    restore();
  }
}
// (where some words are in someone's document: {from, to})
export function at(app, words, nth = 1) {
  let got = null;
  app.state.doc.descendants((n, pos) => {
    if (!n.isTextblock) return true;
    let text = "";
    const place = [];
    n.forEach((c, off) => { for (let i = 0; i < (c.isText ? c.text.length : 1); i++) place.push(pos + 1 + off + i); text += c.isText ? c.text : "\ufffc"; });
    for (let i = text.indexOf(words); i >= 0; i = text.indexOf(words, i + 1)) if (!--nth) { got = { from: place[i], to: place[i + words.length - 1] + 1 }; return false; }
    return false;
  });
  if (!got) throw new Error(`“${words}” isn't there: ${app.state.doc}`);
  return got;
}
export { REFERENCES, t, p };

// (a process of its own ends with the test that started it)
if (process.argv[2] === "list" || process.argv[2] === "through") process.stdin.on("end", () => process.exit(1)).on("error", () => process.exit(1)).resume();

// 6. Many through a relay, over a network that delays, doubles and loses messages and cuts connections, some in
// the middle of a message. `node tests/fulllive.mjs through <port> <first seed> <how many> <options>`, a process
// of its own (fulllive.test.mjs starts several), a few sessions at a time: {wrong: [[seed, what]], stats}
const QUICK = { tick: 15, answer: 700, beat: 300, presence: 15, gone: 2000, turn: 3, gap: 100, quiet: 1000, retry: 5, retryMost: 60, closing: 200 };
export async function throughRelay(port, from, many, { good = false, atOnce = 6, ...options } = {}) {
  const w = await wire(port), r = random(from), stats = {}, wrong = [];
  // (each message its own fate; and a cut in the middle of one for some connections)
  const fate = (m) => (r.chance(0.02) ? [] : r.chance(0.04) ? [[m, 0], [m, r.below(12)]] : [[m, r.chance(0.3) ? r.below(15) : 0]]);
  if (!good) w.cutAfter = () => (r.chance(0.3) ? 1500 + r.below(60000) : Infinity);
  let next = from, going = true;
  const cuts = (async () => { while (going && !good) { await sleep(60 + r.below(300)); w.cut(); } })();
  const one = async () => { while (next < from + many) { const seed = next++, bad = await fullSession(seed, { ...options, relay: w.address, timing: QUICK, stats, ...(good ? {} : { carrier: through(fate) }) }); if (bad) { wrong.push([seed, bad.slice(0, 3000)]); if (process.env.PROSE_SAY) console.error(`${seed}: ${bad.slice(0, 1500)}`); } } };
  try { await Promise.all(Array.from({ length: atOnce }, one)); } finally { going = false; await cuts; await w.close(); }
  return { wrong, stats };
}

if (process.argv[2] === "list") {
  const [from, many, options] = process.argv.slice(3), stats = {}, wrong = [];
  for (let seed = Number(from); seed < Number(from) + Number(many); seed++) { const bad = await fullSession(seed, { ...JSON.parse(options || "{}"), stats }); if (bad) { wrong.push([seed, bad.slice(0, 3000)]); if (process.env.PROSE_SAY) console.error(`${seed}: ${bad.slice(0, 1500)}`); } }
  process.stdout.write(`\n${JSON.stringify({ wrong, stats })}\n`, () => process.exit(0));
} else if (process.argv[2] === "through") {
  const [port, from, many, options] = process.argv.slice(3);
  process.stdout.write(`\n${JSON.stringify(await throughRelay(Number(port), Number(from), Number(many), JSON.parse(options || "{}")))}\n`, () => process.exit(0));
} else if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop()) && process.argv[2]) {
  const tell = (what, a) => console.log(what.padEnd(28), a ? a.state.doc.toString() : "");
  console.log(await fullSession(Number(process.argv[2]), { log: tell, ...JSON.parse(process.argv[3] || "{}") }) || "nothing wrong");
}
