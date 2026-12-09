// The To-do List (Review ▸ To-do List), beside the page as Check for Submission is: the to-dos still
// open (todos.js), in the order they come in the document, each with Done to tick and its words to
// click (to go there); the ones done below, unticked to open one again. Kept up to date as the
// comments change, while it's open.

import { todoList, openLine } from "./todos.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const cut = (t, n) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

export class TodoPane {
  constructor(app) {
    this.app = app;
    this.timer = null;
    // (its place beside the page, after Check for Submission's: made here, not in index.html)
    const el = document.createElement("aside");
    el.id = "todopane";
    el.className = "labapp-pane";   // (a bubble over the glass, as the other panes: labapp panes.css)
    el.setAttribute("aria-label", "To-do List");
    const main = document.getElementById("main"), before = document.getElementById("refpane");
    if (main) main.insertBefore(el, before && before.parentElement === main ? before : null);
    this.el = el;
    el.innerHTML = `<div class="td-head labapp-pane-head"><div class="td-title">To-do List</div>
        <button class="td-new" title="A comment on the words selected, ticked as a to-do">New To-do</button>
        <button class="td-close" title="Close">✕</button></div>
      <div class="td-summary"></div><div class="td-body"></div>`;
    this.summary = el.querySelector(".td-summary");
    this.body = el.querySelector(".td-body");
    el.querySelector(".td-close").onclick = () => this.close();
    el.querySelector(".td-new").onmousedown = (e) => e.preventDefault();   // (the selection in the text kept)
    el.querySelector(".td-new").onclick = () => this.app.run("newTodo");
    this.showDone = false;
  }

  get visible() { return document.body.classList.contains("show-todos"); }

  toggle() {
    if (this.visible) this.close();
    else this.open();
  }

  open() {
    const a = this.app;
    for (const p of [a.thesaurus, a.refPane, a.grammarPane, a.abbrevPane]) if (p && p.visible) p.close();
    document.body.classList.add("show-todos");
    this.refresh();
    a.layoutSoon?.();
    a.refreshUI?.();
  }

  close() {
    document.body.classList.remove("show-todos");
    this.app.layoutSoon?.();
    this.app.refreshUI?.();
    this.app.view.focus();
  }

  // (as the comments change: once they settle)
  soon() {
    if (!this.visible) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), 250);
  }

  lists() {
    const c = this.app.comments, doc = this.app.view.state.doc;
    let places;
    try { places = c.places(); } catch { places = new Map(); }
    return { open: todoList(c.threads, places, doc, "open"), done: todoList(c.threads, places, doc, "done") };
  }

  refresh() {
    if (!this.app.view) return null;
    const { open, done } = this.lists();
    this.summary.className = `td-summary ${open.length ? "meh" : "good"}`;
    this.summary.textContent = open.length ? openLine(open.length) : done.length ? "Nothing left to do" : "No to-dos yet";
    const row = (t, isDone) => `<div class="td-item${isDone ? " done" : ""}" data-id="${esc(t.id)}">
        <label class="td-done" title="${isDone ? "Untick to open it again" : "Done: it closes, as Resolve does"}"><input type="checkbox"${isDone ? " checked" : ""}> Done</label>
        <div class="td-words"><p class="td-text">${esc(t.text || "(nothing written)")}</p>
        <p class="td-on">${t.detached ? "Its words were deleted: " : "On "}“${esc(cut(t.words, 50))}”${t.author ? ` · ${esc(t.author)}` : ""}</p></div></div>`;
    const empty = !open.length && !done.length
      ? '<p class="td-clear">Tick To-do on a comment’s card, or select words and click New To-do: what’s still to do shows here, and Check for Submission lists it until it’s done.</p>' : "";
    this.body.innerHTML = `${open.map((t) => row(t, false)).join("")}${empty}
      ${done.length ? `<button class="td-show-done">${this.showDone ? "Hide" : "Show"} done (${done.length})</button>${this.showDone ? done.map((t) => row(t, true)).join("") : ""}` : ""}`;
    for (const item of this.body.querySelectorAll(".td-item")) {
      const id = item.dataset.id;
      const box = item.querySelector(".td-done input");
      box.onchange = () => this.done(id, box.checked);
      item.querySelector(".td-words").onclick = () => this.app.comments.goTo(id);
    }
    const more = this.body.querySelector(".td-show-done");
    if (more) more.onclick = () => { this.showDone = !this.showDone; this.refresh(); };
    return { open, done };
  }

  // Done ticked (or unticked): the comment resolved (or opened again)
  done(id, on) {
    const c = this.app.comments, t = c.threads[id];
    if (!t) return;
    c.resolve(id, on);
    const text = String(t.thread[0]?.text || "").replace(/\s+/g, " ").trim();
    this.app.flash(on ? `Done: “${cut(text, 40)}” (untick it under Show done to open it again)` : `Open again: “${cut(text, 40)}”`);
    this.refresh();
  }
}
