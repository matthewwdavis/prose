// AI agents (the ribbon's AI Agents tab, and the chat in a pane beside the page as the Thesaurus is:
// View ▸ AI Agents ▸ Chat Pane, ⌥⌘I): a chat with an agent program on this computer (Claude Code,
// Codex, Gemini CLI, or a command named in Settings), run by prose in the background in the open
// document's folder. Optional, and on by default (8 Dec 2026; Settings ▸ AI agents turns it off):
// off, prose shows nothing of it (no ribbon tab, pane, menu items or command-search entries), makes
// no agentchat call and never makes the chat; nothing else in prose reads its settings. The chat
// itself is labapp's (web/agentchat.js and agentchat.css, Python _labapp/agentchat.py and
// agents/cli), shared with mosaic and archive; this is prose's part: the ribbon tab, the pane, what
// the agent is told is open (the document, its folder, the selected text), Settings ▸ AI agents,
// and a note when the agent changed the open document's file.
//
// One controller (labapp's createAgentChat), made at the start while it's on, is the one source of
// truth: the ribbon tab's agent picker, slider, New Conversation and Stop and the pane's chat are
// all drawn from it, so a change in one shows in the others at once. The pane is compact (its
// controls are on the ribbon): one line saying which agent and what it may do, with Change…
// (the ribbon's AI Agents tab), the conversation, and Send and Stop under the message box.
//
// An agent may change the open document's file on disk. prose never reads it back by itself: what
// the window shows stays as it was, and a save checks the file first (the editor's save, with the
// stamp the file had when it was opened or last saved here), so prose asks before replacing the
// agent's version (Save a Copy, Compare, Replace It, Cancel). This pane says so as soon as it sees
// the change, with Compare… to see what the agent changed.
//
// Browser-free apart from AgentsPane's drawing and agentSettings (both given a document, so the
// tests use a stand-in): tests/agentspane.test.mjs.

import { mountAgentChat, createAgentChat, agentPicker, levelControl, modelPicker, effortPicker } from "../../prose/_labapp/web/agentchat.js";

export const PREF = "agents";
export const KEYS = "⌥⌘I";
export const ACTION = "agentsPane";
export const TAB = "agents";   // (the ribbon tab's id)
export const ACTIONS = { pane: ACTION, newConversation: "agentsNew", stop: "agentsStop", settings: "agentsSettings" };
export const NAME = "AI Agents";
export const DESC = "Chat with an AI agent program on this computer: it works in this document’s folder, and you choose what it may do";
const CSS = "../labapp/agentchat.css";
const SELECTION_MAX = 4000;
const CHECK_EVERY_MS = 2000;   // (while the agent works: how often the open document's file is looked at)
// (a document never saved has no folder: prose doesn't send the agent to work anywhere else)
export const SAVE_FIRST = "Save the document first: the agent works in the document’s folder, and this one isn’t saved yet.";

// On unless the person turned it off (Python's prefs_get says which: _labapp/agentchat.py settle())
export const agentsOn = (prefs) => !!prefs && prefs[PREF] !== false;

// The menu's items (View ▸ AI Agents), only while on: the pane (ticked while it shows), New
// Conversation and Stop (greyed when there's nothing to do), Settings. Command search finds them there
export function menuItems(on, { visible = false, canNew = false, canStop = false } = {}) {
  return on ? [{ title: NAME, items: [
    { title: "Chat Pane", action: ACTION, keys: KEYS, check: !!visible },
    { title: "New Agent Conversation", action: ACTIONS.newConversation, enabled: !!canNew },
    { title: "Stop the Agent", action: ACTIONS.stop, enabled: !!canStop }, "-",
    { title: "AI Agents Settings…", action: ACTIONS.settings }] }] : [];
}

// The ribbon's AI Agents tab, only while on (null off). R: the ribbon's own maker (label, icon,
// action, extra); pane: the AgentsPane (its picker and slider, drawn from the controller, and what
// the buttons may do now)
export function ribbonTab(on, R, pane) {
  if (!on) return null;
  const snap = () => pane.snapshot();
  return { id: TAB, name: NAME, title: DESC, groups: [
    { name: "Agent", items: [
      R("Chat Pane", "agents", ACTION, { keys: KEYS, title: "Show or hide the chat beside the document (an agent at work carries on while it’s hidden)", active: () => pane.visible }),
      { type: "element", id: "agentPicker", title: "Agent", el: () => pane.picker() }] },
    // (the model, and under it the effort where the agent program has one: hidden, not greyed, where it hasn't)
    { name: "Model", items: [{ type: "element", id: "agentChoice", tall: true, title: "The agent's model and effort", el: () => pane.choice() }] },
    { name: "What It May Do", items: [{ type: "element", id: "agentLevel", tall: true, title: "What the agent may do", el: () => pane.slider() }] },
    { name: "Conversation", items: [
      R("New Conversation", "agentNew", ACTIONS.newConversation, { title: "Start afresh: the agent forgets this conversation", enabled: () => snap().canNew }),
      R("Stop", "agentStop", ACTIONS.stop, { title: "Stop the agent now (Esc in the chat)", enabled: () => snap().canStop })] },
    { name: "Settings", items: [
      R("Settings", "agentSettings", ACTIONS.settings, { title: "Settings ▸ AI agents: the agent programs found, a custom command, the activity list, and the switch that turns AI agents off" })] },
  ] };
}

function dirname(p = "") {
  const i = Math.max(String(p).lastIndexOf("/"), String(p).lastIndexOf("\\"));
  return i > 0 ? String(p).slice(0, i) : "";
}

// What the agent is told the person has open: the app, the document's file and folder (the agent's
// working folder; none for a document never saved), the selected text (up to 4,000 characters)
export function contextOf({ path = "", selection = "" } = {}) {
  const sel = String(selection || "");
  return { app: "prose", path: path || "", folder: path ? dirname(path) : "", selection: sel.length > SELECTION_MAX ? sel.slice(0, SELECTION_MAX) : sel };
}

// The open document's file against the stamp the editor has for it (when it was opened or last
// saved here): "changed", "gone", or null (as it was; or never saved, or no stamp to go by)
export function diskChange(known, now) {
  if (!known) return null;
  if (now == null) return "gone";
  return now !== known ? "changed" : null;
}

// Whether a message may go: only for a saved document (its folder is where the agent works)
export function canSend(path) { return !!path; }

// What the note says
export function noticeWords(kind, name) {
  if (kind === "gone") {
    return `“${name}” is no longer where it was opened from: the agent may have moved, renamed or deleted it. `
      + "prose still has the document as you see it here; save it to keep it.";
  }
  return `The agent changed “${name}” on disk. prose still shows the version you opened, and nothing has been replaced: `
    + "when you save, prose asks first (Save a Copy keeps both). Compare… shows what the agent changed; Reopen from Disk shows its version here.";
}

// Reopen from Disk with unsaved changes here: what prose asks first. Every way on keeps the changes
// or says plainly that they go: Cancel (nothing happens), Compare…, Save My Version as a Copy… (kept
// in a file of its own, then the agent's version opened), Discard My Changes (named so)
export function reopenQuestion(name) {
  return {
    title: `Reopen “${name}” from disk?`,
    body: `<p>“${escHTML(name)}” has changes here that aren't saved. Reopening shows the file as the agent left it, in place of what you see now.</p>
      <p class="note">Save My Version as a Copy keeps your changes in a file of their own first. Discard My Changes reopens without them: they are lost.</p>`,
    width: 540,
    buttons: [{ label: "Cancel", value: null }, { label: "Compare…", value: "compare" },
      { label: "Discard My Changes", value: "discard" }, { label: "Save My Version as a Copy…", value: "copy", primary: true }],
  };
}

function escHTML(t = "") {
  return String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// A response from the chat that may mean the agent changed files: a turn finished, or anything while it works
export function worthChecking(got) {
  if (!got || typeof got !== "object" || got.error) return false;
  const evs = Array.isArray(got.events) ? got.events : [];
  if (evs.some((e) => e && e.kind === "done")) return "now";
  return ["running", "asking", "stopping"].includes(got.state) ? "soon" : false;
}

export class AgentsPane {
  // app: prose's App (prefs, path, name, fileStamp, view, compareWith, flash, layoutSoon, refreshUI,
  // run, the panes to close); call: rpc's; confirm(title, text): prose's own question (a promise of
  // true or false); doc: the page (a stand-in in the tests)
  constructor(app, { call, confirm, choose = null, doc = typeof document !== "undefined" ? document : null, now = () => Date.now() } = {}) {
    this.app = app;
    this.call = call;
    this.confirm = confirm;
    this.choose = choose;   // (prose's dialog: openDialog({title, body, buttons}) -> the button's value; Reopen from Disk's question)
    this.doc = doc;
    this.now = now;
    this.el = null;
    this.chat = null;
    this.ctl = null;        // (the controller: labapp's createAgentChat, made by start() while it's on)
    this.pickerPart = null;
    this.sliderPart = null;
    this.choiceParts = null;
    this.told = null;       // (the file's stamp the note was last shown for)
    this.checkedAt = 0;
    this.lastMenus = "";
  }

  // Switched on (or on at the start): its style sheet, and the controller, which asks Python for the
  // agents at once (found in the background there: the window never waits for it). Nothing is sent
  // anywhere and no agent runs until a message is sent
  start() {
    if (!agentsOn(this.app.prefs) || this.ctl || !this.doc) return this.ctl;
    const d = this.doc;
    if (!d.getElementById("agentchat-css")) {
      const link = d.createElement("link");
      link.setAttribute("rel", "stylesheet");
      link.setAttribute("href", CSS);
      link.id = "agentchat-css";
      d.head.appendChild(link);
    }
    this.ctl = createAgentChat({
      doc: d,
      call: (action, payload) => this.ask(action, payload),
      context: () => this.context(),
      // (a document never saved: the chat's own note above the box, Send and Return off)
      blocked: () => (canSend(this.app.path) ? "" : SAVE_FIRST),
      confirm: this.confirm,
    });
    // (the ribbon's buttons and the menus follow: New Conversation and Stop greyed or not)
    this.unsub = this.ctl.subscribe((what) => { if (what === "state" || what === "settings" || what === "reset") this.changed(); });
    this.ctl.start();
    return this.ctl;
  }

  snapshot() {
    return this.ctl ? this.ctl.snapshot() : { canNew: false, canStop: false, running: false };
  }

  // The ribbon's agent picker and slider: made once, kept while it's on (the ribbon puts the same
  // ones back each time it draws the tab)
  picker() {
    if (!this.pickerPart) this.pickerPart = agentPicker(this.start(), { doc: this.doc, class: "ribbon-select" });
    return this.pickerPart.el;
  }

  slider() {
    if (!this.sliderPart) this.sliderPart = levelControl(this.start(), { doc: this.doc, variant: "ribbon" });
    return this.sliderPart.el;
  }

  // The model and effort menus, one over the other (labapp's; Other… swaps the model's menu for a box)
  choice() {
    if (!this.choiceParts) {
      const ctl = this.start();
      const model = modelPicker(ctl, { doc: this.doc, class: "ribbon-select" });
      const effort = effortPicker(ctl, { doc: this.doc, class: "ribbon-select" });
      const el = this.doc.createElement("div");
      el.className = "agents-ribbon-choice";
      el.append(model.el, effort.el);
      this.choiceParts = { el, model, effort };
    }
    return this.choiceParts.el;
  }

  // The controller changed: the ribbon's buttons now (New Conversation, Stop), the menus when what they grey changed
  changed() {
    this.app.agentsControlsChanged?.();
    const s = this.snapshot();
    const key = `${s.canNew}:${s.canStop}`;
    if (key !== this.lastMenus) { this.lastMenus = key; this.app.agentsMenusChanged?.(); }
  }

  newConversation() { return this.ctl ? this.ctl.newConversation({ focus: this.visible }) : null; }

  // Settings, at its AI agents section
  openSettings() {
    const p = this.app.run("preferences");
    setTimeout(() => this.doc.querySelector?.("dialog[open] .agents-slot")?.scrollIntoView({ block: "start" }), 300);
    return p;
  }

  stop() { return this.ctl ? this.ctl.stop() : null; }

  get visible() { return !!this.doc && this.doc.body.classList.contains("show-agents"); }

  toggle() {
    if (this.visible) this.close();
    else this.open();
  }

  // The pane, made the first time it opens (none of it is in the page while off)
  build() {
    if (this.el) return this.el;
    const d = this.doc;
    const el = d.createElement("aside");
    el.id = "agents";
    el.className = "labapp-pane";   // (a bubble over the glass, as the other panes: labapp panes.css)
    el.setAttribute("aria-label", "AI agents");
    const head = d.createElement("div");
    head.className = "ag-head labapp-pane-head";
    const title = d.createElement("span");
    title.className = "ag-title";
    title.textContent = "AI agents";
    const close = d.createElement("button");
    close.className = "ag-close";
    close.setAttribute("type", "button");
    close.setAttribute("aria-label", "Close");
    close.setAttribute("data-tip-name", "Close");
    close.setAttribute("data-tip-keys", KEYS);
    close.setAttribute("data-tip-desc", "Close the AI agents pane (an agent at work carries on)");
    close.textContent = "✕";
    close.addEventListener("click", () => this.close());
    head.append(title, close);
    const notice = d.createElement("div");
    notice.className = "ag-notice";
    notice.setAttribute("role", "status");
    notice.hidden = true;
    const body = d.createElement("div");
    body.className = "ag-body";
    el.append(head, notice, body);
    // (beside the page, before the typeset pages, as the other panes are)
    const main = d.getElementById("main"), preview = d.getElementById("preview");
    if (preview && preview.parentNode === main) main.insertBefore(el, preview);
    else (main || d.body).appendChild(el);
    this.el = el;
    this.notice = notice;
    this.body = body;
    return el;
  }

  open() {
    if (!agentsOn(this.app.prefs)) return false;
    // (the other tool panes close, as Check and the Abbreviations do for theirs)
    for (const p of [this.app.thesaurus, this.app.checkPane, this.app.refPane, this.app.grammarPane, this.app.abbrevPane, this.app.todoPane]) {
      if (p && p.visible) p.close();
    }
    this.start();
    this.build();
    this.doc.body.classList.add("show-agents");
    if (!this.chat) {
      // (the controls are on the ribbon's AI Agents tab: here one line, with Change… to go there)
      this.chat = mountAgentChat(this.body, {
        doc: this.doc,
        controller: this.ctl,
        controls: "summary",
        showControls: () => this.app.ribbon?.select(TAB),
        showControlsDesc: "Choose the agent, its model and what it may do: the ribbon’s AI Agents tab",
        openUrl: (url) => this.call("open_url", url).catch(() => {}),
        // (Settings, at its AI agents section)
        openSettings: () => this.openSettings(),
      });
    }
    this.follow();
    this.app.layoutSoon?.();
    this.app.refreshUI?.();
    this.chat.focus();
    return true;
  }

  // The document saved, renamed or another opened (app.updateTitle): the pane follows its folder,
  // or says to save it first (a document never saved has none: Send is then off)
  follow() {
    if (this.ctl) this.ctl.update();
  }

  close() {
    if (!this.el) return;
    this.doc.body.classList.remove("show-agents");
    this.app.layoutSoon?.();
    this.app.refreshUI?.();
    this.app.view?.focus();
  }

  // Settings ▸ AI agents turned off: the chat unmounted (its agents are stopped in Python), the
  // controller ended (no more calls, no polling), the ribbon's controls, the pane and the style
  // sheet gone, as if it had never been
  destroy() {
    const was = this.visible;
    if (this.chat) this.chat.destroy();
    this.chat = null;
    if (this.pickerPart) this.pickerPart.destroy();
    if (this.sliderPart) this.sliderPart.destroy();
    if (this.choiceParts) { this.choiceParts.model.destroy(); this.choiceParts.effort.destroy(); this.choiceParts.el.remove(); }
    this.pickerPart = this.sliderPart = this.choiceParts = null;
    if (this.unsub) this.unsub();
    this.unsub = null;
    if (this.ctl) this.ctl.destroy();
    this.ctl = null;
    this.lastMenus = "";
    if (this.el) this.el.remove();
    this.el = null;
    this.told = null;
    if (this.doc) {
      this.doc.body.classList.remove("show-agents");
      const link = this.doc.getElementById("agentchat-css");
      if (link) link.remove();
    }
    if (was) { this.app.layoutSoon?.(); this.app.refreshUI?.(); }
  }

  context() {
    const app = this.app;
    let selection = "";
    try {
      const s = app.view.state.selection;
      if (!s.empty) selection = app.view.state.doc.textBetween(s.from, Math.min(s.to, s.from + SELECTION_MAX * 2), "\n", " ");
    } catch { selection = ""; }
    return contextOf({ path: app.path || "", selection });
  }

  // Every call of the chat goes through here: its answers say when the agent may have changed files
  async ask(action, payload) {
    if (action === "send" && !canSend(this.app.path)) return { error: SAVE_FIRST };   // (Send is off then; and Python refuses too)
    const got = await this.call("agentchat", action, payload);
    const when = worthChecking(got);
    if (when === "now" || (when === "soon" && this.now() - this.checkedAt >= CHECK_EVERY_MS)) this.checkDisk();
    return got;
  }

  // The open document's file looked at: changed since prose opened or saved it, the note
  async checkDisk() {
    const app = this.app, path = app.path, known = app.fileStamp;
    this.checkedAt = this.now();
    if (!path || !known) return null;
    let now;
    try { now = await this.call("document_stamp", path); } catch { return null; }
    if (app.path !== path || app.fileStamp !== known) return null;   // (saved or another opened meanwhile)
    const kind = diskChange(known, now);
    if (!kind || this.told === `${kind}:${now}`) return kind;
    this.told = `${kind}:${now}`;
    this.showNotice(kind);
    return kind;
  }

  // Reopen from Disk (the notice's button): the file as the agent left it, in this window, through
  // prose's own open (app.reopenFromDisk). With unsaved changes it asks first (reopenQuestion): kept as
  // a copy, compared, discarded only when the person says so, or nothing. True once reopened
  async reopen() {
    const app = this.app, path = app.path;
    if (!path) return false;
    if (app.dirty) {
      const choice = this.choose ? await this.choose(reopenQuestion(app.name || "the document")) : null;
      if (choice === "compare") { await app.compareWith(path); return false; }
      if (choice === "copy") {
        const res = await app.save(true, `${app.name} (my version)`);   // (Save As: the changes in a file of their own)
        if (!res || !res.path || app.dirty) return false;
        if (res.path === path) return false;   // (saved over the agent's file itself: that is the version now)
      } else if (choice !== "discard") return false;
    }
    const done = await app.reopenFromDisk(path);
    if (done) {
      this.told = null;
      if (this.notice) this.notice.hidden = true;
      app.flash?.(`Reopened “${app.name}” from disk`);
    }
    return !!done;
  }

  showNotice(kind) {
    const app = this.app, d = this.doc;
    if (!this.el) return;
    const words = noticeWords(kind, app.name || "the document");
    const p = d.createElement("p");
    p.textContent = words;
    const buttons = d.createElement("div");
    buttons.className = "ag-notice-buttons";
    if (kind === "changed") {
      const cmp = d.createElement("button");
      cmp.setAttribute("type", "button");
      cmp.textContent = "Compare…";
      cmp.setAttribute("data-tip-name", "Compare");
      cmp.setAttribute("data-tip-desc", "This document as you have it and the file as the agent left it, the differences as tracked changes, in a window of their own");
      cmp.addEventListener("click", () => app.compareWith(app.path));
      buttons.appendChild(cmp);
      const again = d.createElement("button");
      again.setAttribute("type", "button");
      again.className = "ag-reopen";
      again.textContent = "Reopen from Disk";
      again.setAttribute("data-tip-name", "Reopen from Disk");
      again.setAttribute("data-tip-desc", "Open the file as the agent left it, here in place of this version (with unsaved changes, prose asks first)");
      again.addEventListener("click", () => this.reopen());
      buttons.appendChild(again);
    }
    const ok = d.createElement("button");
    ok.setAttribute("type", "button");
    ok.textContent = "OK";
    ok.addEventListener("click", () => { this.notice.hidden = true; });
    buttons.appendChild(ok);
    this.notice.replaceChildren(p, buttons);
    this.notice.hidden = false;
    app.flash?.(kind === "gone" ? `“${app.name}” was moved or deleted on disk: save to keep it` : `The agent changed “${app.name}” on disk: see the AI agents pane`, 8000);
  }
}

// The custom command's contract (labapp's words, wrapped as its source is): one point a line
export function contractPoints(text = "") {
  return String(text || "").split(/\n\s*-\s+/).map((p) => p.replace(/^\s*-\s+/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
}

// Settings ▸ AI agents: the switch (kept at once, as History's), and while it's on, each agent
// program found (its path and version, a path to give it where it isn't found), Look Again, the
// custom command, and the activity list. opts: call (rpc's), switched(on) (after the switch is
// saved: the menus, ribbon and pane follow), changed() (a path, the custom command or Look Again:
// the ribbon's picker reads them again), on (the switch as it is)
export function agentSettings(doc, { call, switched = () => {}, changed = () => {}, on = false } = {}) {
  const el = doc.createElement("div");
  el.className = "agents-settings";
  const label = doc.createElement("label");
  label.className = "check";
  const box = doc.createElement("input");
  box.setAttribute("type", "checkbox");
  box.className = "agents-switch";
  box.checked = !!on;
  label.append(box, " Let prose talk to an AI agent program on this computer (Claude Code, Codex, Gemini CLI, or one you name below), "
    + "signed in as you: the ribbon’s AI Agents tab, and a chat beside the document. Off: none of it shows and nothing runs.");
  const more = doc.createElement("div");
  more.className = "agents-more";
  el.append(label, more);
  const line = (cls, text) => { const p = doc.createElement("p"); p.className = cls; p.textContent = text; return p; };

  async function draw() {
    more.replaceChildren();
    if (!box.checked) return;
    let st;
    try { st = await call("agentchat", "state", {}); } catch (e) { more.replaceChildren(line("muted", `Couldn’t read the agents’ settings: ${e.message}`)); return; }
    if (!st || st.on === false || st.error) { more.replaceChildren(line("muted", (st && st.error) || "")); return; }
    const rows = doc.createElement("div");
    rows.className = "agents-list";
    for (const a of st.agents.filter((x) => x.id !== "custom")) {
      const row = doc.createElement("div");
      row.className = "agents-row";
      const name = doc.createElement("strong");
      name.textContent = a.name;
      const where = line("muted agents-where", a.found ? `${a.path}${a.version ? ` (${a.version})` : ""}` : "Not found on this computer");
      const path = doc.createElement("input");
      path.className = `agents-path agents-path-${a.id}`;
      path.setAttribute("placeholder", `Path to ${a.program || a.name}, if it’s somewhere prose doesn’t look`);
      path.setAttribute("aria-label", `Path to ${a.name}`);
      path.value = a.override || "";
      path.addEventListener("change", async () => { await call("agentchat", "settings", { paths: { [a.id]: path.value.trim() } }).catch(() => {}); changed(); draw(); });
      row.append(name, where, path);
      rows.appendChild(row);
    }
    const again = doc.createElement("button");
    again.setAttribute("type", "button");
    again.className = "agents-again";
    again.textContent = "Look Again";
    again.addEventListener("click", async () => { await call("agentchat", "detect", { refresh: true }).catch(() => {}); changed(); draw(); });
    // The custom command: its name and command line, with what prose does with it
    const custom = doc.createElement("div");
    custom.className = "agents-custom";
    const cname = doc.createElement("input");
    cname.className = "agents-custom-name";
    cname.setAttribute("placeholder", "Name (as the pane shows it)");
    cname.setAttribute("aria-label", "Custom agent's name");
    cname.value = (st.custom && st.custom.name) || "";
    const cline = doc.createElement("input");
    cline.className = "agents-custom-command";
    cline.setAttribute("placeholder", "Command line, e.g. /path/to/agent --flag {prompt}");
    cline.setAttribute("aria-label", "Custom agent's command line");
    cline.value = (st.custom && st.custom.command) || "";
    const saveCustom = async () => { await call("agentchat", "settings", { custom: { name: cname.value.trim(), command: cline.value.trim() } }).catch(() => {}); changed(); draw(); };
    cname.addEventListener("change", saveCustom);
    cline.addEventListener("change", saveCustom);
    const customFound = (st.agents.find((x) => x.id === "custom") || {});
    // (what prose does with the command, labapp's words: their "- " points as a list, each one line)
    const contract = doc.createElement("ul");
    contract.className = "muted agents-contract";
    for (const point of contractPoints(st.customContract)) { const li = doc.createElement("li"); li.textContent = point; contract.appendChild(li); }
    custom.append(line("agents-custom-title", "Custom command"), cname, cline,
      line("muted agents-found", customFound.configured ? (customFound.found ? `Found: ${customFound.path}` : "The program in that command line can’t be found") : ""),
      contract);
    // The activity list: what was sent, allowed, refused, changed (never what was said)
    const act = doc.createElement("details");
    act.className = "agents-activity";
    const sum = doc.createElement("summary");
    sum.textContent = "Activity";
    const list = doc.createElement("div");
    act.append(sum, list);
    act.addEventListener("toggle", async () => {
      if (!act.open) return;
      let got;
      try { got = await call("agentchat", "activity", { limit: 100 }); } catch { got = { entries: [] }; }
      const entries = (got && got.entries) || [];
      list.replaceChildren(...(entries.length ? entries.map((e) => line("agents-entry", `${String(e.time || "").replace("T", " ").replace("Z", "")}  ${e.words}`))
        : [line("muted", "Nothing yet.")]));
    });
    more.replaceChildren(rows, again, custom, act);
  }

  box.addEventListener("change", async () => {
    try { await call("prefs_set", { [PREF]: box.checked }); } catch { box.checked = !box.checked; return; }
    await switched(box.checked);
    await draw();
  });
  const ready = draw();
  return { el, ready, redraw: draw };
}
