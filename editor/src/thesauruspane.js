// The Thesaurus pane (Review ▸ Thesaurus, ⇧F7, right-click ▸ Synonyms ▸ Thesaurus…), beside the
// page as Word's is. For the word at the cursor (or a selected term):
// - Meanings: the Mac's own thesaurus, each sense with its example and its synonyms, put into the
//   word's own form ("increased" → "elevated"); click one to use it, ⌥-click to look it up
// - In published papers: how often the word and its closest synonyms appear between the same
//   neighbours in Europe PMC's abstracts, optionally only in papers mentioning field words, with
//   example sentences from the most cited
// - Scientific vocabularies: MeSH, Gene Ontology, Plant Ontology… entries for the term, with their
//   synonyms
// Using a word replaces the one looked up, as an ordinary edit (Track Changes records it).

import { call } from "./rpc.js";
import { lookupTarget } from "./words.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (n) => Number(n).toLocaleString();

export class ThesaurusPane {
  constructor(app, el) {
    this.app = app;
    this.el = el;
    this.target = null;   // {from, to, text, left, right}: the word in the document a choice replaces
    this.result = null;
    this.field = "";
    this.seq = 0;
    el.innerHTML = `<div class="th-head labapp-pane-head"><input class="th-word" type="search" placeholder="Look up a word" aria-label="Word">
        <button class="th-close" title="Close (⇧F7)">✕</button></div>
      <div class="th-body"><p class="th-hint">Put the cursor in a word (or select a term) and press ⇧F7.</p></div>`;
    this.input = el.querySelector(".th-word");
    this.body = el.querySelector(".th-body");
    el.querySelector(".th-close").onclick = () => this.close();
    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); this.lookup(this.input.value.trim()); }
      if (e.key === "Escape") { e.preventDefault(); this.close(); }
    });
  }

  get visible() { return document.body.classList.contains("show-thesaurus"); }

  toggle() {
    if (this.visible) this.close();
    else this.open();
  }

  // Open it for this word (else the one at the cursor)
  open(target = null) {
    document.body.classList.add("show-thesaurus");
    this.app.layoutSoon?.();
    this.app.refreshUI?.();
    const t = target || lookupTarget(this.app.view.state);
    if (t) { this.target = t; this.lookup(t.text); } else this.input.focus();
  }

  close() {
    document.body.classList.remove("show-thesaurus");
    this.app.layoutSoon?.();
    this.app.refreshUI?.();
    this.app.view.focus();
  }

  // Use a word: it replaces the one looked up (if that's still there), else goes in at the cursor
  use(text) {
    const v = this.app.view, t = this.target;
    if (t && v.state.doc.textBetween(t.from, t.to, " ", "") === t.text) {
      v.dispatch(v.state.tr.insertText(text, t.from, t.to).scrollIntoView());
      this.target = { ...t, to: t.from + text.length, text };
    } else {
      v.dispatch(v.state.tr.insertText(text).scrollIntoView());
    }
    v.focus();
    this.app.flash(`Replaced with “${text}”: ⌘Z puts it back`);
  }

  // Open English WordNet downloaded (Windows, Linux), then the word looked up again
  async downloadWordnet(t) {
    let job;
    try { job = await call("thesaurus_install_start"); } catch (e) { this.app.flash(`Couldn't download the thesaurus: ${e.message}`, 8000); return; }
    const done = await this.app.exportPanel("wordnet", job);
    if (done && this.input.value) this.lookup(this.input.value);
  }

  async lookup(text) {
    if (!text) return;
    const seq = ++this.seq;
    this.input.value = text;
    const t = this.target && this.target.text === text ? this.target : null;
    this.body.innerHTML = '<p class="th-hint">Looking up…</p>';
    let r;
    try { r = await call("thesaurus", text, t ? t.left : null, t ? t.right : null); } catch (e) { r = { found: false, error: e.message, senses: [] }; }
    if (seq !== this.seq) return;
    this.result = r;
    this.render(r, t);
  }

  render(r, t) {
    const synButton = (syn) => `<button class="th-syn${syn.core ? " core" : ""}" data-text="${esc(syn.text)}" data-base="${esc(syn.base || syn.text)}"
      title="Use “${esc(syn.text)}” (⌥-click: look up “${esc(syn.base || syn.text)}”)">${esc(syn.text)}</button>`;
    let html = `<section class="th-usage"><h3>In published papers</h3>
      <div class="th-fieldrow"><label>Only in papers mentioning <input class="th-field" type="text" placeholder="e.g. Arabidopsis, drought" value="${esc(this.field)}"></label>
        <button class="th-keywords" title="This document's keywords (Document Info)">Keywords</button></div>
      <div class="th-usage-out"><p class="th-hint">Counting…</p></div>
      <p class="th-note">Counts the phrases in Europe PMC's abstracts: only the word, the words beside it and these field words are sent.</p></section>`;
    html += '<section class="th-meanings"><h3>Meanings</h3>';
    if (r.found) {
      if (r.form && r.form !== "base") html += `<p class="th-note">As “${esc(r.lemma)}”, in the form of “${esc(r.word)}”.</p>`;
      for (const s of r.senses) {
        html += `<div class="th-sense"><div class="th-pos">${esc(s.pos)}${r.senses.length > 1 ? ` · ${s.n}` : ""}</div>`;
        if (s.definition) html += `<div class="th-def">${esc(s.definition)}</div>`;   // (WordNet's meanings)
        if (s.example) html += `<div class="th-ex">${esc(s.example)}</div>`;
        s.groups.forEach((g, gi) => {
          let reg = null;
          html += `<div class="th-group${gi >= 2 ? " th-more" : ""}">`;
          for (const syn of g) {
            if (syn.register && syn.register !== reg) { reg = syn.register; html += `<span class="th-reg">${esc(reg)}</span>`; }
            html += synButton(syn);
          }
          html += "</div>";
        });
        if (s.groups.length > 2) {
          const more = s.groups.slice(2).reduce((a, g) => a + g.length, 0);
          html += `<button class="th-showmore">${more} more</button>`;
        }
        if (s.antonyms && s.antonyms.length) html += `<div class="th-ant">Opposite: ${s.antonyms.map((a) => synButton(a)).join("")}</div>`;
        html += "</div>";
      }
      html += `<p class="th-src">${esc(r.source || "")}</p>`;
    } else if (!r.source && r.wordnet && !r.wordnet.installed) {
      // (Windows, Linux: the thesaurus is Open English WordNet, downloaded once: wordnet.py)
      html += `<p class="th-hint">On this computer, the thesaurus is <b>Open English WordNet</b>: free, a ${esc(String(r.wordnet.mb))} MB download, once. It stays on this computer; nothing you write is sent.</p>
        <button class="th-wordnet primary">Download the Thesaurus</button>`;
    } else {
      html += `<p class="th-hint">${r.source ? `No entry for “${esc(r.word)}” in the ${esc(r.source)}.` : "The thesaurus isn't available."}</p>`;
    }
    html += "</section>";
    html += '<section class="th-terms"><h3>Scientific vocabularies</h3><div class="th-terms-out"><p class="th-hint">Looking up…</p></div></section>';
    this.body.innerHTML = html;
    for (const b of this.body.querySelectorAll(".th-showmore")) b.onclick = () => { b.parentElement.classList.add("open"); b.remove(); };
    const dl = this.body.querySelector(".th-wordnet");
    if (dl) dl.onclick = () => this.downloadWordnet(t);
    for (const b of this.body.querySelectorAll(".th-meanings .th-syn")) {
      b.onclick = (e) => { if (e.altKey) { this.lookup(b.dataset.base); } else this.use(b.dataset.text); };
    }
    const field = this.body.querySelector(".th-field");
    field.addEventListener("change", () => { this.field = field.value.trim(); this.usage(r, t); });
    this.body.querySelector(".th-keywords").onclick = () => {
      field.value = (Array.isArray(this.app.meta.keywords) ? this.app.meta.keywords : []).join(", ");
      this.field = field.value.trim();
      this.usage(r, t);
    };
    this.usage(r, t);
    this.terms(r);
  }

  // The word and its closest synonyms, counted between the same neighbours in papers
  async usage(r, t) {
    const seq = this.seq;
    const out = this.body.querySelector(".th-usage-out");
    // The word and its one-word synonyms (papers rarely use "got bigger"; informal and literary
    // ones left out) from the first three meanings, all counted, the ones used shown, most used first
    const cands = [r.word];
    if (r.found) {
      for (const s of r.senses.slice(0, 3)) for (const g of s.groups) for (const syn of g) {
        if (syn.register || syn.text.includes(" ")) continue;
        if (!cands.some((c) => c.toLowerCase() === syn.text.toLowerCase())) cands.push(syn.text);
      }
    }
    const list = cands.slice(0, 16);
    const field = this.field ? this.field.split(",").map((x) => x.trim()).filter(Boolean) : [];
    let u;
    try { u = await call("thesaurus_usage", t ? t.left : null, list, t ? t.right : null, field); } catch (e) { u = { error: e.message }; }
    if (seq !== this.seq || !out.isConnected) return;
    if (u.error) { out.innerHTML = `<p class="th-hint">${esc(u.error)}</p>`; return; }
    const mine = (x) => x.word.toLowerCase() === r.word.toLowerCase();
    const sorted = [...u.counts].sort((a, b) => b.count - a.count);
    const rows = sorted.filter((x, i) => mine(x) || (x.count > 0 && i < 10));
    const unused = sorted.filter((x) => !mine(x) && x.count === 0).map((x) => x.word);
    const max = Math.max(1, ...rows.map((x) => x.count));
    out.innerHTML = `<div class="th-context">${esc(u.context).replace("___", "<b>___</b>")}</div>`
      + rows.map((x) => `<div class="th-row${x.word.toLowerCase() === r.word.toLowerCase() ? " mine" : ""}" data-phrase="${esc(x.phrase)}" data-word="${esc(x.word)}">
          <button class="th-syn" data-text="${esc(x.word)}" title="Use “${esc(x.word)}”">${esc(x.word)}</button>
          <span class="th-bar"><i style="width:${(100 * x.count / max).toFixed(1)}%"></i></span><span class="th-count">${fmt(x.count)}</span>
          ${x.count ? '<button class="th-eg" title="Example sentences from the most cited abstracts">e.g.</button>' : ""}</div>`).join("")
      + (unused.length ? `<p class="th-note">Not in any abstract there: ${esc(unused.join(", "))}.</p>` : "");
    for (const row of out.querySelectorAll(".th-row")) {
      const b = row.querySelector(".th-syn");
      b.onclick = () => { if (b.dataset.text.toLowerCase() !== r.word.toLowerCase()) this.use(b.dataset.text); };
      const eg = row.querySelector(".th-eg");
      if (eg) eg.onclick = () => this.examples(row, field);
    }
  }

  async examples(row, field) {
    let box = row.nextElementSibling;
    if (box && box.classList.contains("th-examples")) { box.remove(); return; }
    box = document.createElement("div");
    box.className = "th-examples";
    box.innerHTML = '<p class="th-hint">Finding examples…</p>';
    row.after(box);
    let x;
    try { x = await call("thesaurus_examples", row.dataset.phrase, field, row.dataset.word); } catch (e) { x = { error: e.message }; }
    if (x.error) { box.innerHTML = `<p class="th-hint">${esc(x.error)}</p>`; return; }
    const mark = (s, phrase) => esc(s).replace(new RegExp(esc(phrase).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), (m) => `<b>${m}</b>`);
    box.innerHTML = x.examples.length ? x.examples.map((e) => `<p class="th-example">“${mark(e.sentence, e.match || row.dataset.phrase)}”
        <a href="#" data-url="${esc(e.url)}">${esc(e.who)} ${esc(e.year)}${e.journal ? `, <i>${esc(e.journal)}</i>` : ""}</a></p>`).join("")
      : '<p class="th-hint">No sentence with the phrase in the top abstracts.</p>';
    for (const a of box.querySelectorAll("a[data-url]")) a.onclick = (e) => { e.preventDefault(); call("open_url", a.dataset.url); };
  }

  // Curated vocabularies' entries for the term
  async terms(r) {
    const seq = this.seq;
    const out = this.body.querySelector(".th-terms-out");
    let x;
    try { x = await call("thesaurus_terms", r.found && r.form === "s" ? r.lemma : r.word); } catch (e) { x = { error: e.message }; }
    if (seq !== this.seq || !out.isConnected) return;
    if (x.error) { out.innerHTML = `<p class="th-hint">${esc(x.error)}</p>`; return; }
    if (!x.terms.length) { out.innerHTML = '<p class="th-hint">No entries with other names.</p>'; return; }
    out.innerHTML = x.terms.map((t) => `<div class="th-term"><div class="th-term-head"><b>${esc(t.label)}</b> <span class="th-vocab">${esc(t.vocabulary)}${t.id ? ` · ${esc(t.id)}` : ""}</span></div>
        ${t.definition ? `<div class="th-def">${esc(t.definition)}</div>` : ""}
        <div class="th-group">${t.synonyms.map((s) => `<button class="th-syn" data-text="${esc(s)}" title="Use “${esc(s)}”">${esc(s)}</button>`).join("")}</div></div>`).join("");
    for (const b of out.querySelectorAll(".th-syn")) b.onclick = () => this.use(b.dataset.text);
  }
}
