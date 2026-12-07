// Check for Submission (Review ▸ Check for Submission), beside the page as the Thesaurus is: what the
// journal would send back (check.js), errors first, each with Go To and, where prose can do it, a
// fix. It checks again as you write, while it's open.

import { baseName } from "./paths.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export class CheckPane {
  constructor(app, el) {
    this.app = app;
    this.el = el;
    this.timer = null;
    el.innerHTML = `<div class="ck-head labapp-pane-head"><div class="ck-title">Check for Submission</div>
        <button class="ck-close" title="Close">✕</button></div>
      <div class="ck-summary"></div><div class="ck-body"></div>`;
    this.summary = el.querySelector(".ck-summary");
    this.body = el.querySelector(".ck-body");
    el.querySelector(".ck-close").onclick = () => this.close();
  }

  get visible() { return document.body.classList.contains("show-check"); }

  toggle() {
    if (this.visible) this.close();
    else this.open();
  }

  open() {
    if (this.app.thesaurus && this.app.thesaurus.visible) this.app.thesaurus.close();
    document.body.classList.add("show-check");
    this.refresh();
    this.app.layoutSoon?.();
    this.app.refreshUI?.();
  }

  close() {
    document.body.classList.remove("show-check");
    this.app.layoutSoon?.();
    this.app.refreshUI?.();
    this.app.view.focus();
  }

  // (as the document changes: once it settles)
  soon() {
    if (!this.visible) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.refresh(), 500);
  }

  refresh() {
    let issues;
    try { issues = this.app.checkIssues(); } catch (e) { issues = [{ severity: "warning", text: `The check couldn't finish: ${e.message}` }]; }
    this.render(issues);
    return issues;
  }

  render(issues) {
    const count = (sev) => issues.filter((i) => i.severity === sev).length;
    const errors = count("error"), warnings = count("warning");
    const name = esc(this.app.journal().name);
    const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
    this.summary.className = `ck-summary ${errors ? "bad" : warnings ? "meh" : "good"}`;
    this.summary.innerHTML = errors || warnings
      ? `${name}: ${[errors ? plural(errors, "error") : "", warnings ? plural(warnings, "warning") : ""].filter(Boolean).join(", ")}`
      : `${name}: nothing it would send back that prose can see`;
    const groups = [["error", "Errors"], ["warning", "Warnings"], ["note", "Notes"]];
    this.body.innerHTML = "";
    for (const [sev, title] of groups) {
      const list = issues.filter((i) => i.severity === sev);
      if (!list.length) continue;
      const sec = document.createElement("section");
      sec.innerHTML = `<h3>${title}</h3>`;
      for (const issue of list) {
        const item = document.createElement("div");
        item.className = `ck-item ck-${sev}`;
        item.innerHTML = `<p>${esc(issue.text)}</p>${issue.file ? `<p class="ck-file" title="${esc(issue.file)}">${esc(baseName(issue.file))}</p>` : ""}<div class="ck-actions"></div>`;
        const actions = item.querySelector(".ck-actions");
        if (issue.pos != null) {
          const go = document.createElement("button");
          go.textContent = "Go To";
          go.onclick = () => this.app.goTo(issue.pos);
          actions.appendChild(go);
        }
        if (issue.fix) {
          const fix = document.createElement("button");
          fix.textContent = issue.fix.label;
          fix.className = "primary";
          fix.onclick = async () => { await this.app.checkFix(issue.fix); this.refresh(); };
          actions.appendChild(fix);
        }
        sec.appendChild(item);
      }
      this.body.appendChild(sec);
    }
    if (!issues.length) this.body.innerHTML = '<p class="ck-clear">Limits, required sections, placeholders, citations, figures and Document Info all as the journal asks. The science is up to you.</p>';
  }
}
