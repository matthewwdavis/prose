// A citation's references in full, on pointing at it (18 Nov 2026: reviewers should see what
// a citation cites even when it's not in their own Zotero or Paperpile). Every reference cited is
// already kept in the document (references.json in the .pwf, citations.py), so anyone who opens it has
// them all; this shows them where they're cited: each as the journal's style lists it (the reference
// list's own entry, app.js refreshBibliography), with its DOI (and PubMed) as links to open, and a
// citation whose reference the document doesn't have said so. Replaces the plain tooltip it had,
// which was slow to come, one line, and couldn't be clicked.

import { call } from "./rpc.js";
import { namedPeople } from "./citeforms.js";
import { asciiLower, bareDoi, sameDoi } from "./citesearch.js";

export { asciiLower, bareDoi, sameDoi };   // (the DOI rules live in citesearch.js, which loads nothing)

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export const SHOW_AFTER = 350;    // ms the pointer rests on a citation before its card comes
export const SWITCH_AFTER = 120;  // ...when another citation's card is showing already
export const HIDE_AFTER = 250;    // ms after it leaves (time to move onto the card, to click a link)


// Author and year, title, journal: a reference before (or without) its style's own entry
export function plainEntry(r) {
  // (a list cut short, however its "others" is written: its names, then "et al.")
  const { named, cut } = namedPeople(r.author || r.editor);
  const names = named.map((a) => [a.family || a.literal || "", a.given || ""].filter(Boolean).join(", "));
  const who = names.length > 6 || (cut && names.length) ? `${names.slice(0, 6).join("; ")}; et al.` : names.join("; ");
  const year = r.issued?.["date-parts"]?.[0]?.[0] ?? r.issued?.literal ?? "";
  const where = [r["container-title"], r.volume && `${r.volume}${r.issue ? `(${r.issue})` : ""}`, r.page].filter(Boolean).join(", ");
  return [who && `${esc(who)}${year ? ` (${esc(year)})` : ""}.`, !who && year ? `${esc(year)}.` : "", r.title ? `${esc(r.title)}.` : "",
    where ? `<i>${esc(where)}</i>.` : "", r.publisher && !where ? `${esc(r.publisher)}.` : ""].filter(Boolean).join(" ");
}

// What a citation's card shows, one item per key, in the citation's order: the style's entry (html,
// as the reference list has it) or a plain one while that's on its way; its links; missing: true for
// a key the document has no reference for
export function peekItems(keys, references = [], entries = []) {
  return (keys || []).map((key) => {
    const r = references.find((x) => x.id === key);
    if (!r) return { key, missing: true, html: "", links: [] };
    const e = entries.find((x) => x.id === key);
    const html = e && e.html ? e.html : plainEntry(r);
    const links = [];
    const doi = bareDoi(r.DOI);
    // (its DOI to click, unless the style prints it in the entry already, as APA does)
    const printed = doi && asciiLower(html.replace(/<[^>]+>/g, "")).includes(asciiLower(doi));
    if (doi && !printed) links.push({ label: `doi.org/${doi}`, url: `https://doi.org/${doi}` });
    if (r.PMID) links.push({ label: "PubMed", url: `https://pubmed.ncbi.nlm.nih.gov/${encodeURIComponent(String(r.PMID).trim())}/` });
    if (!doi && r.URL && /^https?:\/\//i.test(r.URL)) links.push({ label: String(r.URL).replace(/^https?:\/\//i, "").slice(0, 60), url: r.URL });
    return { key, missing: false, html, links };
  });
}

// The card's insides
export function peekHTML(items) {
  return items.map((it) => it.missing
    ? `<div class="cp-ref cp-missing"><div class="cp-text"><b>${esc(it.key)}</b>: this document has no details for this reference.</div>
        <div class="cp-hint">Double-click the citation to choose it again from your libraries.</div></div>`
    : `<div class="cp-ref"><div class="cp-text">${it.html}</div>${it.links.length
      ? `<div class="cp-links">${it.links.map((l) => `<a href="${esc(l.url)}" data-url="${esc(l.url)}">${esc(l.label)}</a>`).join("")}</div>` : ""}</div>`).join("");
}

// Where the card goes (screen pixels): under the citation, its left edge with the citation's, kept in
// the window (gap from its edges); above the citation when there's no room under it
export function peekPlace(at, size, room, gap = 8) {
  const left = Math.max(gap, Math.min(at.left, room.width - size.width - gap));
  let top = at.bottom + 6;
  if (top + size.height > room.height - gap && at.top - 6 - size.height >= gap) top = at.top - 6 - size.height;
  return { left: Math.round(left), top: Math.round(Math.max(gap, top)) };
}

// The card itself, for the citations in `area` (the page column): app.js
export class CitePeek {
  constructor(app, area) {
    this.app = app;
    this.area = area;
    this.el = null;
    this.at = null;        // (the citation whose card is showing, or coming)
    this.timer = 0;
    area.addEventListener("mouseover", (e) => this.over(e));
    area.addEventListener("mouseout", (e) => this.out(e));
    // (anything else done: gone at once)
    const gone = (e) => { if (!this.el || !this.el.contains(e?.target)) this.hide(); };
    // (but ⌘C with words selected in the card: copied, the card kept)
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && this.el && this.el.contains(window.getSelection()?.anchorNode)) return;
      this.hide();
    }, true);
    document.addEventListener("mousedown", gone, true);
    area.addEventListener("scroll", () => this.hide(), { passive: true });
    area.addEventListener("wheel", () => this.hide(), { passive: true });
    window.addEventListener("blur", () => this.hide());
  }

  citationAt(target) {
    const c = target && target.closest ? target.closest(".citation") : null;
    return c && this.area.contains(c) && c.closest(".ProseMirror") ? c : null;
  }

  over(e) {
    const c = this.citationAt(e.target);
    if (!c) return;
    if (c === this.at) { clearTimeout(this.timer); return; }   // (back on it before it went)
    if (e.buttons || document.querySelector("dialog[open]")) return;   // (selecting by dragging; a dialog up)
    clearTimeout(this.timer);
    this.at = c;
    this.timer = setTimeout(() => this.show(c), this.el && this.el.style.display !== "none" ? SWITCH_AFTER : SHOW_AFTER);
  }

  out(e) {
    if (!this.at) return;
    const to = e.relatedTarget;
    if (to && (this.at.contains(to) || (this.el && this.el.contains(to)))) return;
    this.hideSoon();
  }

  hideSoon() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.hide(), HIDE_AFTER);
  }

  hide() {
    clearTimeout(this.timer);
    this.at = null;
    if (this.el && this.el.style.display !== "none") this.el.style.display = "none";
  }

  // The citation's keys (nodeviews.js RefView puts them on it)
  keysOf(c) {
    try { return JSON.parse(c.dataset.keys || "[]"); } catch { return []; }
  }

  show(c) {
    if (!c.isConnected || this.at !== c) return;
    const keys = this.keysOf(c);
    if (!keys.length) return;
    const el = this.card();
    el.innerHTML = peekHTML(peekItems(keys, this.app.references || [], this.app.refPane?.entries || []));
    el.style.display = "block";
    el.style.left = "0px";
    el.style.top = "0px";
    const size = el.getBoundingClientRect();
    const p = peekPlace(c.getBoundingClientRect(), { width: size.width, height: size.height }, { width: window.innerWidth, height: window.innerHeight });
    el.style.left = `${p.left}px`;
    el.style.top = `${p.top}px`;
  }

  card() {
    if (this.el) return this.el;
    const el = document.createElement("div");
    el.className = "cite-peek";
    el.setAttribute("role", "tooltip");
    el.style.display = "none";
    el.addEventListener("mouseenter", () => clearTimeout(this.timer));
    el.addEventListener("mouseleave", (e) => { if (!(this.at && e.relatedTarget && this.at.contains(e.relatedTarget))) this.hideSoon(); });
    // (a link, the card's own or one in the style's entry: opened in the browser, not in prose's window)
    el.addEventListener("click", (e) => {
      const a = e.target.closest ? e.target.closest("a[href]") : null;
      if (!a) return;
      e.preventDefault();
      const url = a.dataset.url || a.getAttribute("href");
      if (/^https?:\/\//i.test(url)) call("open_url", url).catch(() => {});
    });
    document.body.appendChild(el);
    this.el = el;
    return el;
  }
}
