// AI agents (agentspane.js, on labapp's web/agentchat.js): on by default since 8 Dec 2026, with the
// ribbon's AI Agents tab and its controls drawn from one controller shared with the pane; switched
// off there's nothing of it (no ribbon tab, menu items, command-search entries, pane or style sheet;
// no call); on, the pane mounts the chat with what's open, and says when the agent changed the open
// document's file on disk. On a small stand-in for the page (no browser); the real window: selftest.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { AgentsPane, agentSettings, agentsOn, menuItems, ribbonTab, contextOf, diskChange, noticeWords, worthChecking, contractPoints, reopenQuestion, KEYS, ACTION, ACTIONS, TAB } from "../src/agentspane.js";
import { searchItems } from "../src/commandsearch.js";

// A stand-in page: what the pane, its settings and labapp's chat use ------------------------------------------------
class FakeNode {
  constructor(doc, tag, text = null) {
    this.ownerDocument = doc; this.tagName = tag ? tag.toUpperCase() : "#text"; this.childNodes = []; this.parentNode = null;
    this.attrs = {}; this.listeners = {}; this.hidden = false; this.disabled = false; this.value = ""; this.checked = false; this._text = text;
    this.className = ""; this.id = ""; this.scrollTop = 0; this.scrollHeight = 100;
    const self = this;
    this.classList = {
      add: (c) => { if (!self.className.split(" ").includes(c)) self.className = `${self.className} ${c}`.trim(); },
      remove: (c) => { self.className = self.className.split(" ").filter((x) => x !== c).join(" "); },
      toggle: (c, on) => { (on ?? !self.classList.contains(c)) ? self.classList.add(c) : self.classList.remove(c); },
      contains: (c) => self.className.split(" ").includes(c),
    };
  }
  get textContent() { return this._text !== null ? this._text : this.childNodes.map((c) => c.textContent).join(""); }
  set textContent(t) { this.childNodes = []; this._text = String(t); }
  appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = this; this._text = null; this.childNodes.push(c); return c; }
  insertBefore(c, ref) {
    if (c.parentNode) c.remove();
    const i = ref ? this.childNodes.indexOf(ref) : -1;
    c.parentNode = this; this._text = null;
    if (i < 0) this.childNodes.push(c); else this.childNodes.splice(i, 0, c);
    return c;
  }
  append(...cs) { for (const c of cs) this.appendChild(typeof c === "string" ? this.ownerDocument.createTextNode(c) : c); }
  replaceChildren(...cs) { this.childNodes = []; this._text = null; this.append(...cs); }
  remove() { if (this.parentNode) { this.parentNode.childNodes = this.parentNode.childNodes.filter((c) => c !== this); this.parentNode = null; } }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(type, f) { (this.listeners[type] ||= []).push(f); }
  async fire(type, init = {}) {
    const ev = { type, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...init };
    const runs = [];
    for (let n = this; n; n = n.parentNode) for (const f of n.listeners[type] || []) runs.push(f(ev));
    await Promise.all(runs);
    return ev;
  }
  click() { return this.fire("click"); }
  focus() { this.ownerDocument.activeElement = this; }
  all(pred, out = []) { for (const c of this.childNodes) { if (pred(c)) out.push(c); c.all(pred, out); } return out; }
  byClass(c) { return this.all((n) => n.classList.contains(c)); }
  byTag(t) { return this.all((n) => n.tagName === t.toUpperCase()); }
}
class FakeDoc {
  constructor() {
    this.defaultView = null; this.activeElement = null;
    this.root = new FakeNode(this, "html");
    this.head = this.root.appendChild(new FakeNode(this, "head"));
    this.body = this.root.appendChild(new FakeNode(this, "body"));
    const main = new FakeNode(this, "main"); main.id = "main";
    for (const id of ["nav", "scroller", "thesaurus", "check", "refpane", "preview"]) { const a = new FakeNode(this, "aside"); a.id = id; main.appendChild(a); }
    this.body.appendChild(main);
  }
  createElement(t) { return new FakeNode(this, t); }
  createTextNode(t) { return new FakeNode(this, null, String(t)); }
  getElementById(id) { return this.root.all((n) => n.id === id)[0] || null; }
}
const settle = () => new Promise((r) => setTimeout(r, 0));

const STATE = {
  on: true, app: "prose", agent: "custom", level: "ask", note: "", confirmed: false,
  levels: [{ id: "look", name: "Look only", desc: "Reads." }, { id: "ask", name: "Ask me first", desc: "Asks." },
    { id: "edit", name: "Edit files", desc: "Edits." }, { id: "auto", name: "Work on its own", desc: "All." }],
  agents: [{ id: "claude", name: "Claude Code", program: "claude", found: false, url: "https://example.org", how: "Install it." },
    { id: "codex", name: "Codex", program: "codex", found: false, url: "https://example.org", how: "Install it." },
    { id: "gemini", name: "Gemini CLI", program: "gemini", found: false, url: "https://example.org", how: "Install it." },
    { id: "custom", name: "Stand-in", found: true, configured: true, path: "/tmp/myagent" }],
  custom: { name: "Stand-in", command: "/tmp/myagent" }, customContract: "Where an argument holds {prompt}…", paths: {},
};

function setup({ on = true, stamp = "100:5", path = "/Users/me/Papers/Draft/paper.pwf" } = {}) {
  const doc = new FakeDoc(), calls = [], flashed = [], compared = [];
  let disk = stamp;
  const call = async (method, ...args) => {
    calls.push([method, ...args]);
    if (method === "document_stamp") return disk;
    if (method === "agentchat") {
      const [action, p] = args;
      if (action === "state") return STATE;
      if (action === "send") return { conversation: "c1", state: "running", seq: 2, events: [{ seq: 1, kind: "start", agentName: "Stand-in", cwd: "/Users/me/Papers/Draft" }, { seq: 2, kind: "user", text: p.text }] };
      if (action === "progress") return { conversation: "c1", state: "idle", seq: 4, events: [{ seq: 3, kind: "text", text: "DONE" }, { seq: 4, kind: "done", outcome: "done" }] };
      return { ok: true };
    }
    return null;
  };
  const sel = { empty: false, from: 1, to: 8 };
  const app = {
    prefs: { agents: on }, path, name: "paper", fileStamp: stamp, selected: [], controlsChanged: 0, menusChanged: 0,
    view: { state: { selection: sel, doc: { textBetween: () => "Methods" } }, focus() {} },
    ribbon: { select(id) { app.selected.push(id); } },
    agentsControlsChanged() { app.controlsChanged++; }, agentsMenusChanged() { app.menusChanged++; },
    flash: (t) => flashed.push(t), compareWith: (p) => compared.push(p), run() {}, layoutSoon() {}, refreshUI() {},
    thesaurus: { visible: true, closed: 0, close() { this.visible = false; this.closed++; } },
  };
  const pane = new AgentsPane(app, { call, doc });
  return { doc, app, pane, calls, flashed, compared, setDisk: (s) => { disk = s; } };
}

// Off ---------------------------------------------------------------------------------------------------------------

test("on by default; switched off: no ribbon tab, menu item or command-search entry; the pane never opens and nothing is called", async () => {
  assert.equal(agentsOn({}), true, "on unless the person turned it off");
  assert.equal(agentsOn({ agents: true }), true);
  assert.equal(agentsOn({ agents: false }), false);
  assert.equal(agentsOn(null), false);
  assert.deepEqual(menuItems(false, { visible: true }), []);
  assert.equal(ribbonTab(false, () => ({}), {}), null);
  const spec = [{ title: "View", items: [{ title: "References Pane", action: "refsPane" }, ...menuItems(false)] }];
  assert.ok(!searchItems(spec).some((i) => i.id === ACTION));
  const { doc, pane, calls, app } = setup({ on: false });
  assert.equal(pane.start(), null);
  assert.equal(pane.open(), false);
  pane.toggle();
  await settle();
  assert.equal(doc.getElementById("agents"), null);
  assert.equal(doc.getElementById("agentchat-css"), null);
  assert.ok(!doc.body.classList.contains("show-agents"));
  assert.equal(pane.visible, false);
  assert.deepEqual(calls, []);
  assert.equal(app.thesaurus.closed, 0, "the other panes are left alone");
});

test("Settings ▸ AI agents off: just the switch, unticked, and no call until it's turned on", async () => {
  const doc = new FakeDoc(), calls = [];
  const box = agentSettings(doc, { call: async (...a) => { calls.push(a); return STATE; }, on: false });
  await box.ready;
  const sw = box.el.byClass("agents-switch")[0];
  assert.equal(sw.checked, false);
  assert.equal(box.el.byClass("agents-more")[0].childNodes.length, 0);
  assert.deepEqual(calls, []);
});

// On ----------------------------------------------------------------------------------------------------------------

test("on: the ribbon's AI Agents tab (Chat Pane ⌥⌘I, agent picker, model and effort, slider, New Conversation, Stop, Settings); View ▸ AI Agents; found by command search", () => {
  const [menu] = menuItems(true, { visible: true, canNew: false, canStop: true });
  assert.equal(menu.title, "AI Agents");
  assert.deepEqual(menu.items.map((i) => (i === "-" ? "-" : [i.title, i.action])), [["Chat Pane", ACTION], ["New Agent Conversation", ACTIONS.newConversation],
    ["Stop the Agent", ACTIONS.stop], "-", ["AI Agents Settings…", ACTIONS.settings]]);
  assert.equal(menu.items[0].keys, "⌥⌘I");
  assert.equal(menu.items[0].check, true);
  assert.equal(menu.items[1].enabled, false);
  assert.equal(menu.items[2].enabled, true);
  const pane = { visible: true, snapshot: () => ({ canNew: true, canStop: false }), picker: () => "PICKER", choice: () => "CHOICE", slider: () => "SLIDER" };
  const tab = ribbonTab(true, (label, icon, action, extra) => ({ label, icon, action, ...extra }), pane);
  assert.equal(tab.id, TAB);
  assert.equal(tab.name, "AI Agents");
  assert.ok(!tab.object, "an ordinary tab, beside the others");
  const items = tab.groups.flatMap((g) => g.items);
  assert.deepEqual(items.map((i) => i.action || i.id), [ACTION, "agentPicker", "agentChoice", "agentLevel", ACTIONS.newConversation, ACTIONS.stop, ACTIONS.settings]);
  assert.deepEqual(tab.groups.map((g) => g.name), ["Agent", "Model", "What It May Do", "Conversation", "Settings"]);
  assert.equal(items[0].keys, "⌥⌘I");
  assert.ok(items[0].active());
  assert.equal(items[1].el(), "PICKER");
  assert.equal(items[2].el(), "CHOICE");
  assert.ok(items[2].tall, "the model over the effort: both rows of the compact ribbon");
  assert.equal(items[3].el(), "SLIDER");
  assert.ok(items[3].tall);
  assert.equal(items[4].enabled(), true);
  assert.equal(items[5].enabled(), false);
  for (const it of items.filter((x) => x.action)) assert.ok(it.title && it.title.length > 15, it.label);
  const found = searchItems([{ title: "View", items: menuItems(true, { canNew: true, canStop: true }) }]);
  assert.equal(found.find((i) => i.id === ACTION).keys, "⌥⌘I");
  for (const a of Object.values(ACTIONS)) assert.ok(found.some((i) => i.id === a), a);
  // (greyed, New Conversation and Stop aren't offered: nothing to start afresh, nothing to stop)
  const idle = searchItems([{ title: "View", items: menuItems(true) }]);
  assert.ok(!idle.some((i) => i.id === ACTIONS.stop) && idle.some((i) => i.id === ACTIONS.settings));
});

test("one controller for the ribbon and the pane: made at the start, the agents asked for at once without waiting; the pane is compact; switched off, all of it goes", async () => {
  const { doc, pane, calls, app } = setup();
  const ctl = pane.start();
  assert.ok(ctl && pane.start() === ctl, "one controller");
  await settle();
  assert.deepEqual(calls[0], ["agentchat", "state", { wait: false, context: { folder: "/Users/me/Papers/Draft", path: "/Users/me/Papers/Draft/paper.pwf" } }]);   // (the folder the panel names: labapp reads its project settings for Default)
  assert.ok(doc.getElementById("agentchat-css"), "its style sheet, for the ribbon's slider");
  assert.equal(doc.getElementById("agents"), null, "no pane until it's opened");
  // The ribbon's picker and slider: the same elements each time the tab is drawn
  const picker = pane.picker(), slider = pane.slider();
  assert.equal(pane.picker(), picker);
  assert.ok(picker.classList.contains("agentchat-picker") && picker.classList.contains("ribbon-select"));
  assert.equal(picker.value, "custom");
  assert.ok(slider.classList.contains("agentchat-level-ribbon"));
  assert.equal(slider.byClass("agentchat-level-name")[0].textContent, "Ask me first");
  // The pane: the chat, no picker or slider of its own, one line saying which agent and what it may do
  pane.open();
  await settle();
  const el = doc.getElementById("agents");
  assert.equal(el.byClass("agentchat-picker").length, 0);
  assert.equal(el.byClass("agentchat-slider").length, 0);
  assert.equal(el.byClass("agentchat-summary-words")[0].textContent, "Stand-in · It may: Ask me first");
  await el.byClass("agentchat-change")[0].click();
  assert.deepEqual(app.selected, [TAB]);
  // A message, then New Conversation from the ribbon: the pane's conversation goes; the buttons followed
  el.byClass("agentchat-input")[0].value = "hello";
  await el.byClass("agentchat-send")[0].click();
  await settle();
  assert.ok(calls.some(([m, a]) => m === "agentchat" && a === "send"));
  assert.ok(app.controlsChanged > 0 && app.menusChanged > 0);
  assert.equal(pane.snapshot().canNew, true);
  await pane.newConversation();
  assert.equal(el.byClass("agentchat-log")[0].childNodes.length, 0);
  assert.equal(pane.snapshot().canNew, false);
  // Off: the controller ended, the ribbon's parts, the pane and the style sheet gone; no more calls
  pane.destroy();
  assert.equal(pane.ctl, null);
  assert.equal(picker.parentNode, null);
  assert.equal(doc.getElementById("agents"), null);
  assert.equal(doc.getElementById("agentchat-css"), null);
  const n = calls.length;
  await settle();
  assert.equal(calls.length, n);
  assert.deepEqual(pane.snapshot(), { canNew: false, canStop: false, running: false });
});

test("Settings ▸ AI agents: the switch saves at once and the menus follow; on, the agents and the custom command show", async () => {
  const doc = new FakeDoc(), calls = [], switched = [];
  const call = async (method, ...a) => { calls.push([method, ...a]); return method === "agentchat" ? STATE : {}; };
  const box = agentSettings(doc, { call, on: false, switched: (on) => switched.push(on) });
  await box.ready;
  const sw = box.el.byClass("agents-switch")[0];
  sw.checked = true;
  await sw.fire("change");
  await settle();
  assert.deepEqual(calls[0], ["prefs_set", { agents: true }]);
  assert.deepEqual(switched, [true]);
  assert.deepEqual(calls[1], ["agentchat", "state", {}]);
  assert.equal(box.el.byClass("agents-row").length, 3, "Claude Code, Codex and Gemini CLI, each with a path to give it");
  assert.equal(box.el.byClass("agents-custom-command")[0].value, "/tmp/myagent");
  assert.deepEqual(contractPoints("- The line is split\n  as a shell would.\n- Where {prompt}\n  goes."), ["The line is split as a shell would.", "Where {prompt} goes."]);
  // A custom command typed in: saved through the chat's settings
  const line = box.el.byClass("agents-custom-command")[0];
  line.value = "/opt/agent --x {prompt}";
  await line.fire("change");
  await settle();
  assert.ok(calls.some(([m, a, p]) => m === "agentchat" && a === "settings" && p.custom && p.custom.command === "/opt/agent --x {prompt}"));
  // Off again: saved, and the rest goes
  sw.checked = false;
  await sw.fire("change");
  await settle();
  assert.ok(calls.some(([m, p]) => m === "prefs_set" && p.agents === false));
  assert.deepEqual(switched, [true, false]);
  assert.equal(box.el.byClass("agents-more")[0].childNodes.length, 0);
});

test("on: the pane opens beside the page (before the typeset pages), mounts the chat and closes the other tool panes; destroyed, nothing is left", async () => {
  const { doc, pane, calls, app } = setup();
  assert.equal(pane.open(), true);
  await settle();
  const main = doc.getElementById("main"), el = doc.getElementById("agents");
  assert.ok(el && el.parentNode === main);
  assert.equal(main.childNodes.indexOf(el), main.childNodes.indexOf(doc.getElementById("preview")) - 1);
  assert.equal(el.getAttribute("aria-label"), "AI agents");
  assert.ok(doc.getElementById("agentchat-css"));
  assert.ok(doc.body.classList.contains("show-agents") && pane.visible);
  assert.equal(el.byClass("labapp-agentchat").length, 1);
  assert.deepEqual(calls[0], ["agentchat", "state", { wait: false, context: { folder: "/Users/me/Papers/Draft", path: "/Users/me/Papers/Draft/paper.pwf" } }]);   // (the folder the panel names: labapp reads its project settings for Default)
  assert.equal(app.thesaurus.closed, 1);
  pane.close();
  assert.ok(!pane.visible && doc.getElementById("agents"), "closed, it's kept (with its conversation)");
  pane.toggle();
  assert.ok(pane.visible);
  assert.equal(el.byClass("labapp-agentchat").length, 1, "the same chat, not a second");
  pane.destroy();
  assert.equal(doc.getElementById("agents"), null);
  assert.equal(doc.getElementById("agentchat-css"), null);
  assert.ok(!doc.body.classList.contains("show-agents"));
});

test("what the agent is told is open: prose, the document and its folder (its working folder), the selected text", () => {
  const { pane } = setup();
  assert.deepEqual(pane.context(), { app: "prose", path: "/Users/me/Papers/Draft/paper.pwf", folder: "/Users/me/Papers/Draft", selection: "Methods" });
  assert.deepEqual(contextOf({}), { app: "prose", path: "", folder: "", selection: "" });
  assert.equal(contextOf({ path: "C:\\Papers\\a.pwf" }).folder, "C:\\Papers");
  assert.equal(contextOf({ selection: "x".repeat(5000) }).selection.length, 4000);
});

// The open document changed on disk -----------------------------------------------------------------------------------

test("the file against the stamp prose has: changed, gone, or as it was", () => {
  assert.equal(diskChange("1:2", "1:2"), null);
  assert.equal(diskChange("1:2", "3:2"), "changed");
  assert.equal(diskChange("1:2", null), "gone");
  assert.equal(diskChange(null, "3:2"), null, "never saved: nothing to compare with");
  assert.match(noticeWords("changed", "paper"), /changed “paper” on disk.*nothing has been replaced.*asks first/s);
  assert.match(noticeWords("gone", "paper"), /no longer where it was/);
  assert.equal(worthChecking({ events: [{ kind: "done" }] }), "now");
  assert.equal(worthChecking({ state: "running", events: [] }), "soon");
  assert.equal(worthChecking({ state: "idle", events: [] }), false);
  assert.equal(worthChecking({ error: "x" }), false);
});

test("a turn ends and the agent changed the open document's file: the pane says so once, with Compare…; prose's copy is untouched", async () => {
  const { doc, pane, calls, app, flashed, compared, setDisk } = setup();
  pane.open();
  await settle();
  // A turn that changed nothing: no note
  await pane.ask("progress", { conversation: "c1", after: 2 });
  await settle();
  assert.ok(calls.some(([m]) => m === "document_stamp"));
  const notice = doc.getElementById("agents").byClass("ag-notice")[0];
  assert.equal(notice.hidden, true);
  // The agent wrote the file
  setDisk("200:9");
  await pane.ask("progress", { conversation: "c1", after: 2 });
  await settle();
  assert.equal(notice.hidden, false);
  assert.match(notice.textContent, /The agent changed “paper” on disk/);
  assert.equal(app.fileStamp, "100:5", "the editor's stamp stays, so a save asks before replacing the agent's version");
  assert.equal(flashed.length, 1);
  const cmp = notice.byTag("button").find((b) => b.textContent === "Compare…");
  await cmp.click();
  assert.deepEqual(compared, ["/Users/me/Papers/Draft/paper.pwf"]);
  // The same change again: not said twice; OK hides it
  await pane.ask("progress", { conversation: "c1", after: 2 });
  await settle();
  assert.equal(flashed.length, 1);
  await notice.byTag("button").find((b) => b.textContent === "OK").click();
  assert.equal(notice.hidden, true);
  // Saved here since (the editor has the new stamp): nothing to say
  app.fileStamp = "200:9";
  await pane.checkDisk();
  assert.equal(notice.hidden, true);
  // Moved or deleted
  setDisk(null);
  assert.equal(await pane.checkDisk(), "gone");
  assert.match(notice.textContent, /no longer where it was/);
});

test("a document never saved: the chat says to save it first, Send is off, no message goes (not to the home folder), and no file to look at", async () => {
  const { doc, pane, calls, app } = setup({ path: "", stamp: null });
  pane.open();
  await settle();
  const el = doc.getElementById("agents"), note = el.byClass("agentchat-blocked")[0], send = el.byClass("agentchat-send")[0];
  assert.ok(note && !note.hidden && send.disabled);
  assert.match(note.textContent, /Save the document first/);
  const sent = await pane.ask("send", { text: "hi", context: pane.context() });
  assert.match(sent.error, /Save the document first/);
  assert.ok(!calls.some(([m, a]) => m === "agentchat" && a === "send"), "nothing sent to Python");
  await pane.ask("progress", { conversation: "c1", after: 0 });
  assert.ok(!calls.some(([m]) => m === "document_stamp"));
  // Saved: the pane follows (app.updateTitle calls follow)
  app.path = "/Users/me/Papers/Draft/paper.pwf";
  pane.follow();
  assert.ok(note.hidden && !send.disabled);
  assert.match(el.byClass("agentchat-where")[0].textContent, /^In /);
  await pane.ask("send", { text: "hi", context: pane.context() });
  assert.ok(calls.some(([m, a]) => m === "agentchat" && a === "send"));
});

// Nothing else depends on it -------------------------------------------------------------------------------------------

test("only agentspane.js reaches the chat; the page itself has nothing of it; no other feature reads its settings", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const src = new URL("../src/", import.meta.url);
  for (const f of readdirSync(src).filter((n) => n.endsWith(".js") && n !== "agentspane.js" && !n.startsWith("selftest"))) {
    const text = readFileSync(new URL(f, src), "utf8");
    assert.ok(!/agentchat\.js|"agentchat"|agentChat[A-Z]/.test(text), `${f} reaches the chat or its settings itself`);
  }
  const html = readFileSync(new URL("../../prose/ui/index.html", import.meta.url), "utf8");
  assert.ok(!/agentchat|id="agents"/.test(html), "the page has no AI agents pane or style sheet of its own");
  // (app.js: the menu item, ribbon button, key and menu tick each only while it's on)
  const app = readFileSync(new URL("app.js", src), "utf8");
  for (const used of ["agentsMenuItems(agentsOn(this.prefs)", "agentsRibbonTab(agentsOn(this.prefs)", "\"Mod-Alt-i\": () => (agentsOn(this.prefs)",
    "...(agentsOn(this.prefs) ? { [AGENTS_ACTION]"]) assert.ok(app.includes(used), used);
});

// Reopen from Disk -------------------------------------------------------------------------------------------------

function reopenSetup({ dirty = false, answer = null, saved = { path: "/Users/me/Papers/Draft/paper (my version).pwf" } } = {}) {
  const t = setup();
  const asked = [], reopened = [], saves = [];
  t.app.dirty = dirty;
  t.app.text = "mine";
  t.app.save = async (saveAs, suggested) => { saves.push([saveAs, suggested]); if (!saved) return null; t.app.path = saved.path; t.app.dirty = false; return saved; };
  t.app.reopenFromDisk = async (path) => { reopened.push(path); t.app.path = path; t.app.dirty = false; t.app.text = "the agent's"; t.app.fileStamp = "200:9"; return true; };
  t.pane.choose = async (q) => { asked.push(q); return answer; };
  return { ...t, asked, reopened, saves };
}

async function showChanged(t) {
  t.pane.open();
  await settle();
  t.setDisk("200:9");
  await t.pane.ask("progress", { conversation: "c1", after: 2 });
  await settle();
  return t.doc.getElementById("agents").byClass("ag-notice")[0];
}

test("Reopen from Disk: offered beside Compare…; with nothing unsaved it opens the agent's version at once, through prose's open", async () => {
  const t = reopenSetup();
  const notice = await showChanged(t);
  const btn = notice.byTag("button").find((b) => b.textContent === "Reopen from Disk");
  assert.ok(btn && btn.getAttribute("data-tip-desc").includes("asks first"));
  assert.deepEqual(notice.byTag("button").map((b) => b.textContent), ["Compare…", "Reopen from Disk", "OK"]);
  await btn.click();
  await settle();
  assert.deepEqual(t.asked, [], "nothing unsaved: no question");
  assert.deepEqual(t.reopened, ["/Users/me/Papers/Draft/paper.pwf"]);
  assert.equal(t.app.text, "the agent's");
  assert.equal(notice.hidden, true);
  assert.match(noticeWords("changed", "paper"), /Reopen from Disk/);
  // (moved or deleted: nothing to reopen, no button)
  t.setDisk(null);
  await t.pane.checkDisk();
  assert.ok(!notice.byTag("button").some((b) => b.textContent === "Reopen from Disk"));
});

test("Reopen from Disk with unsaved changes asks first, and no answer loses them silently", async () => {
  // The question: Cancel, Compare…, Discard My Changes (named so), Save My Version as a Copy… (the default)
  const q = reopenQuestion("paper");
  assert.deepEqual(q.buttons.map((b) => b.value), [null, "compare", "discard", "copy"]);
  assert.equal(q.buttons.find((b) => b.primary).value, "copy");
  assert.match(q.body, /aren't saved/);
  assert.match(q.body, /Discard My Changes reopens without them: they are lost/);
  // Cancel (or the dialog closed): nothing happens
  for (const answer of [null, undefined, "nonsense"]) {
    const t = reopenSetup({ dirty: true, answer });
    assert.equal(await t.pane.reopen(), false);
    assert.equal(t.asked.length, 1);
    assert.deepEqual(t.reopened, []);
    assert.ok(t.app.dirty && t.app.text === "mine" && t.saves.length === 0);
  }
  // Compare…: the comparison, nothing reopened
  let t = reopenSetup({ dirty: true, answer: "compare" });
  assert.equal(await t.pane.reopen(), false);
  assert.deepEqual(t.compared, ["/Users/me/Papers/Draft/paper.pwf"]);
  assert.deepEqual(t.reopened, []);
  assert.ok(t.app.dirty && t.app.text === "mine");
  // Save My Version as a Copy…: saved in a file of its own first, then the agent's file reopened
  t = reopenSetup({ dirty: true, answer: "copy" });
  assert.equal(await t.pane.reopen(), true);
  assert.deepEqual(t.saves, [[true, "paper (my version)"]]);
  assert.deepEqual(t.reopened, ["/Users/me/Papers/Draft/paper.pwf"], "the original file, not the copy just saved");
  // ... the Save As cancelled: nothing reopened, the changes still here
  t = reopenSetup({ dirty: true, answer: "copy", saved: null });
  assert.equal(await t.pane.reopen(), false);
  assert.deepEqual(t.reopened, []);
  assert.ok(t.app.dirty && t.app.text === "mine");
  // ... saved over the agent's file itself: that's the version now, nothing reopened over it
  t = reopenSetup({ dirty: true, answer: "copy", saved: { path: "/Users/me/Papers/Draft/paper.pwf" } });
  assert.equal(await t.pane.reopen(), false);
  assert.deepEqual(t.reopened, []);
  // Discard My Changes: only when chosen
  t = reopenSetup({ dirty: true, answer: "discard" });
  assert.equal(await t.pane.reopen(), true);
  assert.deepEqual(t.saves, []);
  assert.deepEqual(t.reopened, ["/Users/me/Papers/Draft/paper.pwf"]);
  assert.equal(t.app.text, "the agent's");
  // No dialog to ask with (never wired): nothing reopened over unsaved changes
  t = reopenSetup({ dirty: true, answer: "discard" });
  t.pane.choose = null;
  assert.equal(await t.pane.reopen(), false);
  assert.deepEqual(t.reopened, []);
});
