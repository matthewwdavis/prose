// The references a document cites, where you can read them: the reference list under the
// References heading, as the journal formats and numbers it (read-only there: the exports make
// their own), and the References pane (References ▸ Reference List, View ▸ References Pane), each
// entry with how often it's cited and Go To (and, from archivelink.js, whether it's in your archive
// library, differs from it, or may be a paper you have), its verified mark and, at the top, the count
// ("127 of 127 verified", "3 need checking": Check References) and the journal names' choice
// (refaudit.js; Layout's Full Names / Abbreviated). The list comes from pandoc (api.bibliography), asked
// for again when the citations or the journal change.
import { Plugin, PluginKey } from "prosemirror-state";
import { Decoration, DecorationSet } from "prosemirror-view";
import { schema } from "./schema.js";
import { sectionsOf } from "./structure.js";
import { outOfShown } from "./versionmarks.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const refsKey = new PluginKey("reference-list");

// The citations' keys in the order they're cited, and where each one is
export function citedInOrder(doc, skip = null) {
  const keys = [], at = new Map();
  doc.descendants((n, pos) => {
    if (skip && skip(n, pos)) return false;
    if (n.type !== schema.nodes.citation) return true;
    for (const k of n.attrs.keys || []) {
      if (!at.has(k)) { at.set(k, []); keys.push(k); }
      at.get(k).push(pos);
    }
    return false;
  });
  return { keys, at };
}

// Where the list goes: the end of the References section (its heading, if nothing is under it)
function listPos(doc) {
  const s = sectionsOf(doc).find((x) => x.kind === "references");
  return s ? s.end : null;
}

function listDOM(entries, onPick) {
  const box = document.createElement("div");
  box.className = "ref-list";
  box.contentEditable = "false";
  box.setAttribute("aria-label", "Reference list");
  box.innerHTML = entries.length
    ? entries.map((e) => `<div class="ref-entry" data-id="${esc(e.id)}" title="Click to go to where it's cited">${e.html}</div>`).join("")
    : '<p class="ref-empty">The references you cite appear here, as the journal lists them.</p>';
  box.addEventListener("mousedown", (ev) => {
    const entry = ev.target.closest(".ref-entry");
    if (!entry) return;
    ev.preventDefault();
    onPick(entry.dataset.id);
  });
  return box;
}

// The plugin: state {entries}, set by the app (setMeta(refsKey, entries)); the list drawn as a widget
export function refsPlugin(onPick) {
  return new Plugin({
    key: refsKey,
    state: {
      init: () => ({ entries: null }),
      apply: (tr, value) => {
        const meta = tr.getMeta(refsKey);
        return meta !== undefined ? { entries: meta } : value;
      },
    },
    props: {
      decorations(state) {
        const { entries } = refsKey.getState(state);
        const pos = entries ? listPos(state.doc) : null;
        if (pos == null) return null;
        const key = `refs-${entries.map((e) => e.id + e.html.length).join("|")}`;
        return DecorationSet.create(state.doc, [Decoration.widget(pos, () => listDOM(entries, onPick), { side: -1, key, ignoreSelection: true, stopEvent: () => true })]);
      },
    },
  });
}

// The References pane
export class RefPane {
  constructor(app, el) {
    this.app = app;
    this.el = el;
    this.entries = [];
    this.next = new Map();   // (each entry's Go To: its citations in turn)
  }

  get visible() { return document.body.classList.contains("show-refs"); }

  toggle() { if (this.visible) this.close(); else this.open(); }

  open() {
    document.body.classList.add("show-refs");
    this.render();
    this.app.refreshBibliography(true);
    this.app.layoutSoon?.();
  }

  close() {
    document.body.classList.remove("show-refs");
    this.app.layoutSoon?.();
    this.app.view.focus();
  }

  set(entries) {
    this.entries = entries || [];
    if (this.visible) this.render();
  }

  // Each reference's citations, in the version shown (versionmarks.js: as the entries are)
  cited() {
    const doc = this.app.view.state.doc;
    return citedInOrder(doc, outOfShown(doc)).at;
  }

  render() {
    const at = this.cited();
    const n = this.entries.length;
    const missing = [...at.keys()].filter((k) => !this.entries.some((e) => e.id === k));
    this.el.innerHTML = `<header class="labapp-pane-head"><h2>References</h2><button class="rp-close" title="Close" aria-label="Close">×</button></header>
      <p class="rp-summary">${n ? `${n} reference${n === 1 ? "" : "s"} cited, in ${this.app.prefs.citeView === "author-year" && this.app.journal().citation_format !== "author-date" ? "APA’s order (author–year while writing)" : `${esc(this.app.journal().name)}’s order`}` : "No references cited yet."}</p>
      ${n && this.app.refAudit ? this.app.refAudit.countHTML() : ""}
      ${n && this.app.journalNames ? `<label class="rp-names">Journal names <select class="rp-names-sel"><option value="full"${this.app.journalNames() === "full" ? " selected" : ""}>Full</option><option value="abbreviated"${this.app.journalNames() === "abbreviated" ? " selected" : ""}>Abbreviated</option></select></label>` : ""}
      <ol class="rp-list">${this.entries.map((e) => {
        const times = (at.get(e.id) || []).length;
        return `<li data-id="${esc(e.id)}"><div class="rp-text">${e.html}</div>${this.app.refAudit ? this.app.refAudit.markHTML(e.id) : ""}<div class="rp-meta">cited ${times === 1 ? "once" : `${times} times`} <button class="rp-go" data-id="${esc(e.id)}">Go To</button></div>${this.app.archive ? this.app.archive.paneExtras(e.id) : ""}</li>`;
      }).join("")}</ol>
      ${missing.length ? `<p class="rp-missing">Cited but not in your libraries: ${missing.map(esc).join(", ")} (References ▸ Sources).</p>` : ""}`;
    this.el.querySelector(".rp-close").onclick = () => this.close();
    for (const b of this.el.querySelectorAll(".rp-go")) b.onclick = () => this.goTo(b.dataset.id);
    const count = this.el.querySelector(".rp-count");
    if (count) count.onclick = () => this.app.checkReferences(true);
    const names = this.el.querySelector(".rp-names-sel");
    if (names) names.onchange = () => this.app.setJournalNames(names.value);
    this.app.archive?.wirePane(this.el);   // (what archive says of each: archivelink.js)
  }

  // Go To: the reference's citations one after another
  goTo(id) {
    const list = this.cited().get(id) || [];
    if (!list.length) return;
    const i = (this.next.get(id) || 0) % list.length;
    this.next.set(id, i + 1);
    this.app.goTo(list[i]);
  }
}
