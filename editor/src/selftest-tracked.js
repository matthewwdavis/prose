// The self-test's checks of what Track Changes records (trackrecord.js), in the real window: keys pressed one
// after another, a co-author's words not accepted yet, a change that can't be recorded, and how quick typing is
// in a long document. Each makes its own document. (On a Mac the keys are real ones, handed to WebKit as AppKit
// hands them: api selftest_keys. Elsewhere each is the page's key event, and where nothing took that, the
// browser's own edit, as a real key makes it. Cut and paste are the browser's events with a clipboard of their
// own: the computer's is left alone.)

import { TextSelection } from "prosemirror-state";
import { closeHistory } from "prosemirror-history";
import { isSuggestChangesEnabled } from "@handlewithcare/prosemirror-suggest-changes";
import { call } from "./rpc.js";
import { IS_MAC } from "./keys.js";
import { schema } from "./schema.js";
import { listSuggestions } from "./track.js";
import { dialogOf } from "./selftest-wait.js";

const N = schema.nodes, M = schema.marks;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 8000) => { const t0 = Date.now(); while (!ok() && Date.now() - t0 < ms) await wait(20); return !!ok(); };
const para = (...c) => N.paragraph.create(null, c.map((x) => (typeof x === "string" ? schema.text(x) : x)));

// What a document says: [words](+Ann) put in, (-Ben) crossed out; "/" between paragraphs, "°" a break's marker
export function saysTracked(doc) {
  const out = [];
  const signs = (n) => [["insertion", "+"], ["deletion", "-"]].flatMap(([k, s]) => n.marks.filter((m) => m.type.name === k).map((m) => s + m.attrs.author)).join("");
  doc.descendants((n) => {
    if (!n.isTextblock) return true;
    let line = "", run = "", by = "";
    const put = () => { line += by ? `[${run}](${by})` : run; run = ""; };
    n.forEach((c) => { const on = signs(c); if (on !== by) { put(); by = on; } run += c.isText ? c.text.replaceAll("\u200b", "°") : "#"; });
    put();
    out.push(line + (signs(n) ? `{${signs(n)}}` : ""));
    return false;
  });
  return out.join(" / ");
}

export async function trackedChecks({ check, app }) {
  const v = app.view, KEYS = { Backspace: ["backspace", 8, "delete"], Delete: ["delete", 46, "forwardDelete"], Enter: ["return", 13, "insertParagraph"] };
  const says = () => saysTracked(v.state.doc);
  const plain = () => { const out = []; v.state.doc.descendants((n) => { if (n.isTextblock) out.push(n.textContent); return !n.isTextblock; }); return out.join(" / "); };
  const track = (on) => { if (isSuggestChangesEnabled(v.state) !== on) app.run("trackToggle"); };
  const real = async () => { if (!IS_MAC) return false; try { await call("selftest_keys", []); return true; } catch { return false; } };

  // One key, and what it does to the document waited for ("b" with ⌘ or Ctrl: bold)
  const key = async (name, { command = false, changes = true } = {}) => {
    const before = v.state, [mac, code, edit] = KEYS[name] || [name, name.toUpperCase().charCodeAt(0), null];
    if (!v.hasFocus()) v.focus();
    if (await real()) await call("selftest_keys", command ? [["cmd", true], ["key", mac], ["cmd", false]] : [["key", mac]]);
    else {
      const e = new KeyboardEvent("keydown", { key: name, keyCode: code, which: code, metaKey: command && IS_MAC, ctrlKey: command && !IS_MAC, bubbles: true, cancelable: true });
      if (v.dom.dispatchEvent(e) && !command) { if (edit) document.execCommand(edit); else document.execCommand("insertText", false, name); }
    }
    if (changes && !await until(() => !v.state.doc.eq(before.doc))) throw new Error(`the key ${name} changed nothing: ${says()}`);
    await wait(5);
  };
  const type = async (text) => { for (const ch of text) await key(ch); };
  // (words: where they are in the text as it stands, whatever's crossed out)
  const at = (words) => {
    let got = null;
    v.state.doc.descendants((n, pos) => { if (n.isTextblock && !got) { const i = n.textBetween(0, n.content.size, "", "#").indexOf(words); if (i >= 0) got = [pos + 1 + i, pos + 1 + i + words.length]; } return !got; });
    if (!got) throw new Error(`“${words}” isn't in ${says()}`);
    return got;
  };
  // (selected, and still a moment later: the browser's own selection event for text just drawn comes after)
  const select = async (from, to = from) => {
    const there = () => v.state.selection.from === from && v.state.selection.to === to;
    v.focus();
    for (let i = 0; i < 20; i++) {
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, from, to)));
      await wait(40);
      if (there()) return;
    }
    throw new Error(`couldn't select ${from} to ${to}`);
  };
  const clip = async (kind, text = null) => {
    const before = v.state.doc, dt = new DataTransfer();
    if (text !== null) dt.setData("text/plain", text);
    v.dom.dispatchEvent(new ClipboardEvent(kind, { clipboardData: dt, bubbles: true, cancelable: true }));
    if (!await until(() => !v.state.doc.eq(before))) throw new Error(`${kind} changed nothing`);
    return dt.getData("text/plain");
  };
  const write = async (...blocks) => {
    track(false);
    app.dirty = false;
    await app.newDocument(true);
    track(false);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, blocks));
    v.dispatch(closeHistory(v.state.tr));   // (⌘Z after a key takes back the key alone)
  };
  const leave = async () => { track(false); app.dirty = false; await app.newDocument(true); };
  const entries = () => listSuggestions(v.state.doc).map((s) => `${s.kind} ${s.author}: ${String(s.text || "").replaceAll("\u200b", "")}`);
  // Review ▸ Reviewers, a button on someone's row ("accept", "reject"), or what the rows say
  const reviewers = async (name = null, act = null) => {
    const box = () => [...document.querySelectorAll(".reviewers")].at(-1) || null, done = app.reviewersDialog();
    if (!await dialogOf(box, done)) throw new Error("Reviewers didn't open");
    const body = box(), rows = [...body.querySelectorAll(".rv-row")].map((r) => `${r.dataset.name}: ${r.querySelector(".note").textContent}`);
    if (name) [...body.querySelectorAll(".rv-row")].find((r) => r.dataset.name === name)?.querySelector(`button[data-act="${act}"]`)?.click();
    const dialog = body.closest("dialog, [role=dialog], .modal, .dialog") || document;
    [...dialog.querySelectorAll("button")].find((b) => b.textContent.trim() === "Done")?.click();
    await done;
    return rows;
  };

  await check("Track Changes, everyday typing with the keys: typed, Backspace, Delete, typed over, Return in a paragraph, two paragraphs joined, pasted, made bold and cut; the changes listed under your name, Accept All gives the text as edited, and Reject All (the same again) the text as it was", async () => {
    const BASE = "Leaves fell early in the autumn. / Roots grew deep in wet soil. / Shoots were counted twice. / Trees stood alone.";
    const EDITED = "Leaves fell in the autumn aga. / Roo ew deep in dry soil. / Shoots were  / counted twice.Trees stood alone and watered.";
    const r = {}, me = app.author();
    const SAYS = "Leaves fell [early ](-)in the autumn[ aga](+). / Roo[ts](-) [gr](-)ew deep in [wet](-)[dry](+) soil. / Shoots were [°](+) / [°](+)counted twice.[°](-) / [°](-)Trees [stood](-)[stood](+) alone[ and watered](+).";
    // (one change with words crossed out and put in is listed with both)
    const LISTED = ["deletion: early ", "insertion:  aga", "deletion: ts", "deletion: gr", "deletion: wetdry", "insertion: ", "deletion: ", "deletion: stoodstood", "insertion:  and watered"];
    const edit = async () => {
      await write(...BASE.split(" / ").map((x) => para(x)));
      track(true);
      await select(at("autumn")[1]);
      await type(" again");
      await key("Backspace");
      await key("Backspace");   // (your own, just typed: gone)
      await select(at("Roots")[1]);
      await key("Backspace");
      await key("Backspace");   // (one letter after the other crossed out)
      await select(at("grew")[0]);
      await key("Delete");
      await key("Delete");
      await select(...at("wet"));
      await type("dry");
      await select(at("Shoots were")[1] + 1);
      await key("Enter");
      await select(at("Trees")[0]);
      await key("Backspace");
      await select(at("alone")[1]);
      await clip("paste", " and watered");
      await select(...at("stood"));
      await key("b", { command: true });
      await select(...at("early "));
      r.cut = await clip("cut") === "early ";
    };
    try {
      await edit();
      r.says = says() === SAYS.replace(/\(([+-])\)/g, `($1${me})`) || says();
      r.entries = entries().join("|") === LISTED.map((x) => x.replace(":", ` ${me}:`)).join("|") || entries();
      const rows = await reviewers();
      r.reviewers = (rows.length === 1 && rows[0].startsWith(`${me}: `)) || rows;
      app.run("acceptAll");
      r.accept = plain() === EDITED || plain();
      r.bold = v.state.doc.rangeHasMark(...at("stood"), M.strong);
      r.none = !entries().length;
      await edit();
      app.run("rejectAll");
      r.reject = plain() === BASE || plain();
      r.plain = !v.state.doc.rangeHasMark(0, v.state.doc.content.size, M.strong) && !entries().length;
      return Object.values(r).every((x) => x === true) || JSON.stringify(r);
    } finally { await leave(); }
  }, { limit: 300000 });

  // A paragraph with Ann's "brown " not accepted yet
  const annas = () => write(para("The ", schema.text("brown ", [M.insertion.create({ id: 7e12, author: "Ann", date: "2026-12-01T10:00:00Z" })]), "leaves fell."));

  await check("A co-author's words not accepted yet, deleted with the keys: they stay, crossed out under your name, with Track Changes off too; accepted or rejected in any order each gives what the guide says; your own simply go", async () => {
    const me = app.author(), r = {}, struck = `The [b](+Ann)[row](+Ann-${me})[n ](+Ann)leaves fell.`;
    const cross = async (on = true) => { await annas(); track(on); await select(at("brow")[1]); for (let i = 0; i < 3; i++) await key("Backspace"); };
    const on = async (what) => { await select(at("row")[0] + 1); app.run(what); };
    try {
      await cross();
      r.kept = says() === struck || says();
      r.listed = entries().sort().join("|") === [`deletion ${me}: row`, "insertion Ann: brown "].sort().join("|") || entries();
      const rows = await reviewers();
      r.reviewers = rows.join("|") === `Ann: 1 insertion, 0 deletions|${me}: 0 insertions, 1 deletion` || rows;
      const shown = v.dom.querySelector(`ins[data-author="Ann"] del, del ins[data-author="Ann"]`);
      r.shown = (!!shown && [...v.dom.querySelectorAll("del")].some((d) => /line-through/.test(getComputedStyle(d).textDecorationLine || getComputedStyle(d).textDecoration))) || v.dom.innerHTML.slice(0, 600);
      // (Accept and Reject with the cursor in the words: your deletion first, then hers; hers first: Reviewers)
      const ORDERS = {
        "deletion accepted": [() => on("accept"), "The [bn ](+Ann)leaves fell."],
        "deletion rejected": [() => on("reject"), "The [brown ](+Ann)leaves fell."],
        "hers accepted first": [() => reviewers("Ann", "accept"), `The b[row](-${me})n leaves fell.`],
        "hers rejected first": [() => reviewers("Ann", "reject"), "The leaves fell."],
        "deletion rejected, then hers accepted": [async () => { await on("reject"); await on("accept"); }, "The brown leaves fell."],
        "Accept All": [() => app.run("acceptAll"), "The bn leaves fell."],
        "Reject All": [() => app.run("rejectAll"), "The leaves fell."],
      };
      for (const [name, [run, want]] of Object.entries(ORDERS)) { await cross(); await run(); r[name] = says() === want || says(); }
      await cross(false);
      r.off = says() === struck || says();
      // (your own waiting: typed, then taken out again)
      await write(para("The leaves fell."));
      track(true);
      await select(at("The ")[1]);
      await type("old ");
      r.mine = says() === `The [old ](+${me})leaves fell.` || says();
      for (let i = 0; i < 4; i++) await key("Backspace");
      r.gone = says() === "The leaves fell." || says();
      return Object.values(r).every((x) => x === true) || JSON.stringify(r);
    } finally { await leave(); }
  }, { limit: 300000 });

  await check("A change Track Changes can't record is made as asked for, untracked, and the window says so; what was tracked stays, and the next change is tracked again", async () => {
    const r = {}, me = app.author(), warn = console.warn, had = Object.getOwnPropertyDescriptor(crypto, "getRandomValues");
    let failed = 0;
    try {
      await annas();
      track(true);
      await select(at("fell")[1]);
      console.warn = () => {};
      // (its number couldn't be made)
      Object.defineProperty(crypto, "getRandomValues", { configurable: true, value: () => { failed++; throw new Error("the self-test's"); } });
      try { await key("x"); } finally { if (had) Object.defineProperty(crypto, "getRandomValues", had); else delete crypto.getRandomValues; console.warn = warn; }
      r.failed = failed > 0;
      r.made = says() === "The [brown ](+Ann)leaves fellx." || says();
      r.said = await until(() => /couldn't be tracked/.test(app.el.status.textContent)) || app.el.status.textContent;
      v.state.doc.check();
      await select(at("leaves")[1]);
      await key("y");
      r.next = says() === `The [brown ](+Ann)leaves[y](+${me}) fellx.` || says();
      app.run("undo");
      app.run("undo");
      r.undone = says() === "The [brown ](+Ann)leaves fell." || says();
      return Object.values(r).every((x) => x === true) || JSON.stringify(r);
    } finally { console.warn = warn; await leave(); }
  });

  // Each key: from the browser's edit to the text drawn and laid out again
  const BUDGET = IS_MAC ? 50 : 200;   // (ms; this Mac's middle key: 5, and 10 before prose recorded the changes itself. GitHub's machines are slower)
  await check("Typing with Track Changes on in a document of 3,000 paragraphs: 300 keys, the middle one done in 50 ms (200 on Windows and Linux) at most, and in no more than half as long again as with it off", async () => {
    const line = "The trees grew through the season and were measured each week by the same two people. ";
    try {
      await write(...Array.from({ length: 3000 }, (_, k) => (k % 10 ? para(`Paragraph ${k}. ${line.repeat(3)}`) : para(`Paragraph ${k}. ${line}`, schema.text("Ann added this. ", [M.insertion.create({ id: 7e12 + k, author: "Ann", date: "2026-12-01T10:00:00Z" })]), line))));
      const per = async (on, k) => {
        track(on);
        await select(at(`Paragraph ${k}. `)[1]);
        await wait(300);
        const times = [];
        for (let i = 0; i < 100; i++) {
          const before = v.state.doc, t0 = performance.now();
          document.execCommand("insertText", false, i % 6 === 5 ? " " : "abcde"[i % 6]);
          for (let j = 0; j < 50 && v.state.doc === before; j++) await Promise.resolve();
          v.coordsAtPos(v.state.selection.head);   // (laid out, as the next frame would)
          if (v.state.doc === before) throw new Error("a key changed nothing");
          times.push(performance.now() - t0);
          await wait(4);
        }
        return times;
      };
      const middle = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)], round = (x) => Math.round(x * 10) / 10;
      const on = [], off = [];
      for (const k of [1501, 1511, 1521]) { off.push(...await per(false, k)); on.push(...await per(true, k + 2)); }
      const got = { on: round(middle(on)), off: round(middle(off)), slowest: round(Math.max(...on)), mean: round(on.reduce((a, b) => a + b, 0) / on.length), meanOff: round(off.reduce((a, b) => a + b, 0) / off.length) };
      app.trackedTyping = got;
      console.info("TYPING", JSON.stringify(got));
      return (got.on < BUDGET && got.on <= got.off * 1.5 + 5) || JSON.stringify(got);
    } finally { await leave(); }
  }, { limit: 600000 });
}
