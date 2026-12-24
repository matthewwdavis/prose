// Writing together, what's drawn of it round the text: who's here in the status bar (a disc for each, and a line), the
// panel behind it, the dialogs' own look, and tracked changes and comments in each person's colour. What it says is
// livesays.js's; who and when, writetogether.js's. The styles (together.css) are on the page only while Settings ▸
// Write together is on, and the colours for changes only during a session.

import { esc, openDialog } from "./dialogs.js";
import { initials } from "./livepeople.js";
import { goToCursor, cursorsOn } from "./livecursors.js";
import { timeOf } from "./sharedtext.js";
import * as says from "./livesays.js";

const make = (tag, cls, text = "") => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
const tip = (el, name, desc) => { el.dataset.tipName = name; el.dataset.tipDesc = desc; };
const put = (el, text) => { if (el.textContent !== text) el.textContent = text; };
export const clock = (ms) => timeOf(ms / 1000);

/** A question or a notice from livesays.js ASK, as prose's dialogs are. */
export const askWith = ({ title, text, note }, { buttons, extra = "", width = 480, onOpen } = {}) =>
  openDialog({ title, width, onOpen, body: `${text.map((t) => `<p>${esc(t)}</p>`).join("")}${extra}${note ? `<p class="muted">${esc(note)}</p>` : ""}`, ...(buttons ? { buttons } : {}) });
export const wordsHTML = (words) => `<p class="live-words" aria-label="${esc(words.join(", "))}">${words.map((w) => `<b>${esc(w)}</b>`).join(" ")}</p>`;

export class LivePanel {
  constructor(together) { Object.assign(this, { together, app: together.app, faces: new Map(), el: null }); }

  // 1. The styles: there while it's switched on
  wear(on) {
    const link = document.getElementById("together-css");
    if (on && !link) { const l = document.createElement("link"); Object.assign(l, { id: "together-css", rel: "stylesheet", href: "css/together.css" }); document.head.appendChild(l); }
    if (!on && link) link.remove();
    this.colours();
  }

  /** Each person's tracked changes in their colour, during a session: a co-author's name on a mark says whose it is. */
  colours() {
    const { session, on } = this.together, was = document.getElementById("who-changes"), people = on && session && this.app.live === session ? this.together.everyone() : [];
    const q = (name) => `"${String(name).replace(/["\\]/g, "\\$&").replace(/\n/g, " ")}"`, seen = new Set();
    this.of = new Map();
    for (const p of people) { const name = p.name || "Unknown author"; if (seen.has(name)) this.of.set(name, null); else this.of.set(name, p.colour); seen.add(name); }
    const css = [...this.of].filter(([, c]) => c !== null).map(([name, c]) => `body.markup-all .ProseMirror :is(ins, del)[data-author=${q(name)}] { --ins: var(--who-${c}); --del: var(--who-${c}); }`).join("\n");
    if (!css) { was?.remove(); return; }
    const style = was || Object.assign(document.createElement("style"), { id: "who-changes" });
    if (style.textContent !== css) style.textContent = css;
    if (!was) document.head.appendChild(style);
  }
  /** A dot in someone's colour, as HTML, before their name (a comment's card, Review ▸ Reviewers); "" outside a session. */
  dot(name) { const c = this.of?.get(name); return c === undefined || c === null ? "" : `<i class="who-dot who-${c}" aria-hidden="true"></i>`; }

  // 2. The status bar's part. Kept from one drawing to the next and only what's different changed, so a button being
  // pressed or read stays where it is
  strip(m) {
    if (!this.el) {
      this.el = make("span", "live-people");
      this.el.setAttribute("role", "group");
      this.el.setAttribute("aria-label", says.PANEL.title);
      this.el.setAttribute("aria-live", "off");   // (the bar round it reads out its changes; what's worth hearing is said below)
      this.list = make("span", "live-faces");
      this.chip = make("button", "shared-who");
      this.chip.onclick = () => this.together.panel();
      this.waits = make("span", "live-note live-waits");
      this.saved = make("span", "live-note live-saved");
      this.heard = make("span", "live-heard");
      this.heard.setAttribute("role", "status");
      this.heard.setAttribute("aria-live", "polite");
      this.el.append(this.list, this.chip, this.waits, this.saved, this.heard);
    }
    this.face(m.people);
    put(this.chip, m.text);
    if (this.chip.dataset.tipDesc !== m.desc) tip(this.chip, says.CHIP_NAME, m.desc);
    put(this.waits, m.waiting ? says.waitingLine(m.waiting) : "");
    if (m.waiting) tip(this.waits, says.waitingLine(m.waiting), m.waitingDesc);
    put(this.saved, m.saved || "");
    return this.el;
  }
  face(people) {
    const here = new Set(people.map((p) => p.sender));
    for (const [id, b] of this.faces) if (!here.has(id)) { b.remove(); this.faces.delete(id); }
    for (const p of people) {
      let b = this.faces.get(p.sender);
      if (!b) { b = make("button", "live-face"); this.faces.set(p.sender, b); this.list.append(b); }
      const cls = `live-face who-${p.colour ?? 0}${p.here ? "" : " away"}`, name = p.me ? says.PANEL.you(p.name) : p.name || says.SOMEONE, when = this.when(p);
      if (b.className !== cls) b.className = cls;
      put(b, initials(p.name));
      if (b.dataset.tipDesc !== when || b.dataset.tipName !== name) { tip(b, name, when); b.setAttribute("aria-label", `${name}. ${when}`); }
      b.setAttribute("aria-haspopup", "menu");
      b.onclick = () => this.menu(b, p.sender);
    }
  }
  when(p) { return p.left ? says.PANEL.left(clock(p.left)) : p.here ? says.PANEL.here(timeOf(p.since || Date.now() / 1000)) : says.PANEL.away(clock(p.away || Date.now())); }

  menu(b, id) {
    const p = this.together.everyone().find((x) => x.sender === id), { app } = this;
    if (!p) return;
    const at = b.getBoundingClientRect(), items = [{ label: p.me ? says.PANEL.you(p.name) : p.name || says.SOMEONE, disabled: true }, { label: this.when(p), disabled: true }];
    if (!p.me) items.push("-", { label: says.PANEL.go[0], disabled: !p.here, run: () => this.goTo(id) }, { label: says.PANEL.cursors, checked: cursorsOn(app), run: () => app.run("toggleOtherCursors") });
    app.contextMenu.close?.();
    app.contextMenu.show(items, at.left, at.top);
    const menu = app.contextMenu.el;
    if (!menu) return;
    menu.style.top = `${Math.max(4, at.top - menu.offsetHeight - 6)}px`;
    menu.querySelector(".cm-item:not([disabled])")?.focus();
  }
  goTo(id) {
    const { session } = this.together;
    if (!session) return false;
    if (!cursorsOn(this.app)) this.app.setView({ otherCursors: true });
    if (goToCursor(session, id)) return true;
    this.app.flash(says.SAY.noCursor({ who: session.people.get(id)?.name || says.SOMEONE }), 5000);
    return false;
  }

  /** Said to a screen reader, politely; seen nowhere. */
  hear(text) { if (this.heard) this.heard.textContent = text; }

  // 3. The panel
  async open() {
    const { together, app } = this, { session } = together;
    if (!session) return this.begin();
    const mine = session.starter, who = together.who, body = make("div", "live-panel");
    const list = () => together.everyone().map((p) => `<li><span class="live-face who-${p.colour ?? 0}${p.here ? "" : " away"}" aria-hidden="true">${esc(initials(p.name))}</span>
      <span class="live-who">${esc(p.me ? says.PANEL.you(p.name) : p.name || says.SOMEONE)}<small>${esc(this.when(p))}</small></span>${!p.me && p.here ? `<button type="button" data-go="${esc(p.sender)}">${esc(says.PANEL.goShort)}</button>` : ""}</li>`).join("");
    const waits = says.WAITING, names = Object.keys(waits).filter((k) => mine ? !["settings", "details"].includes(k) : true);
    body.innerHTML = `<ul class="live-list">${list()}</ul>${together.everyone().length < 2 ? `<p>${esc(says.PANEL.waiting)}.</p>` : ""}
      <p>${esc(says.PANEL.saves({ mine, who, file: session.file }))}. ${esc(together.savedLine() || says.PANEL.notYet)}.</p>
      <label class="check"><input type="checkbox" class="live-cursors" ${cursorsOn(app) ? "checked" : ""}> ${esc(says.PANEL.cursorsDesc)}</label>
      <details class="live-during"><summary>${esc(says.PANEL.during)}</summary><p class="muted">${esc(says.PANEL.duringNote({ mine, who }))}</p><ul>${names.map((k) => `<li>${esc(waits[k])}</li>`).join("")}</ul></details>`;
    body.querySelector(".live-cursors").onchange = () => app.run("toggleOtherCursors");
    const v = await openDialog({ title: says.PANEL.title, width: 500, body, onOpen: (d, finish) => { body.querySelectorAll("[data-go]").forEach((b) => { b.onclick = () => finish(`go ${b.dataset.go}`); }); d.querySelector(".dialog-buttons .primary")?.focus(); },
      buttons: [{ label: "End for Everyone…", value: "end" }, { label: "Leave…", value: "leave" }, ...(together.state === "live" && session.others.every((p) => !p.here) ? [{ label: "Invite by Link…", value: "link" }] : []), { label: "Close", value: null, primary: true }] });
    if (v?.startsWith?.("go ")) return this.goTo(v.slice(3));
    return v === "end" ? together.run("liveEnd") : v === "leave" ? together.run("liveLeave") : v === "link" ? together.link() : null;
  }
  // (not in one yet: the ways into it, each with when it's the one)
  async begin() {
    const { together } = this, first = together.found ? "liveJoin" : "liveStart";
    const extra = `<div class="live-pick">${Object.entries(says.BEGIN).map(([k, [label, desc]]) => `<button type="button" data-go="${k}"${k === first ? ' class="first"' : ""}><b>${esc(label)}</b><span>${esc(desc)}</span></button>`).join("")}</div>`;
    const v = await askWith(says.ASK.begin(), { extra, width: 460, buttons: [{ label: "Cancel", value: null }],
      onOpen: (d, finish) => { d.querySelectorAll("[data-go]").forEach((b) => { b.onclick = () => finish(b.dataset.go); }); d.querySelector(".first").focus(); } });
    return v ? together.run(v) : null;
  }
}
