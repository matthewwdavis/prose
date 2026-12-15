// Document Info's authors and affiliations (app.js documentInfo): each author a card (given and
// family name, the affiliations ticked from the list, corresponding, e-mail, ORCID iD), moved by
// dragging its grip or with ↑ and ↓; the affiliations likewise. The numbers shown are the printed
// ones (by first appearance, authorblock.js numbering), and follow every change in the dialog.
// Copy Emails… beside Add Author lists the authors' addresses as typed here, to copy or start an
// email with (coauthoremails.js).

import { numbering, affIds, moved, equalOf, EQUAL } from "./authorblock.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const list = (v) => (Array.isArray(v) ? v : []);

// "Contributed equally": the author's group (authorblock.js EQUAL): none, or Group 1, 2, 3 (a value
// from elsewhere, an imported "4", kept as its own choice)
export const EQUAL_GROUPS = ["1", "2", "3"];
const equalSelect = (a) => {
  const v = equalOf(a);
  const groups = v && !EQUAL_GROUPS.includes(v) ? [...EQUAL_GROUPS, v] : EQUAL_GROUPS;
  return `<label class="equal-pick" title="Authors who contributed equally: give them the same group (two co-first authors one group, two co-senior authors another). Each group gets the journal's mark and note."><span>Contributed equally</span> <select class="equal"><option value="">No</option>${groups.map((g) =>
    `<option value="${esc(g)}"${g === v ? " selected" : ""}>Group ${esc(g)}</option>`).join("")}</select><span class="equal-mark" title="Its mark on the page"></span></label>`;
};

let fresh = 0;
const card = (a = {}, orig = "", keys = []) => `<div class="author-card" data-orig="${orig}" data-affs="${esc(keys.join(" "))}">
  <div class="row author"><span class="grip" title="Drag to move this author">⠿</span><input placeholder="Given name" class="given" value="${esc(a.given || "")}"><input placeholder="Family name" class="family" value="${esc(a.family || "")}"><button type="button" class="aff-btn" title="Which affiliations">Affiliations</button><label><input type="checkbox" class="corr" ${a.corresponding === true || a.corresponding === "true" ? "checked" : ""}> Corresponding</label><span class="moves"><button type="button" class="up" title="Move up">↑</button><button type="button" class="down" title="Move down">↓</button><button type="button" class="remove" title="Remove this author">×</button></span></div>
  <div class="row author-more"><input placeholder="Email" class="email" type="email" value="${esc(a.email || "")}"><input placeholder="ORCID iD (0000-0000-0000-0000)" class="orcid" value="${esc(a.orcid || "")}">${equalSelect(a)}</div>
  <div class="aff-pick" hidden></div></div>`;
const affRow = (f = {}, key = `n${fresh++}`) => `<div class="row affil" data-key="${esc(key)}"><span class="grip" title="Drag to move this affiliation">⠿</span><span class="aff-num" title="Its number on the page"></span><input placeholder="Department, institution, city, country" class="name" value="${esc(f.name || "")}"><span class="moves"><button type="button" class="up" title="Move up">↑</button><button type="button" class="down" title="Move down">↓</button><button type="button" class="remove" title="Remove this affiliation">×</button></span></div>`;

// The section's HTML: the authors, Add Author, the affiliations, Add Affiliation
export function authorsHTML(meta) {
  const authors = list(meta.authors), affs = list(meta.affiliations);
  const keyOf = new Map();
  affs.forEach((f, k) => { const id = String(f.id ?? k + 1).trim(); if (!keyOf.has(id)) keyOf.set(id, `a${k}`); });
  const cards = (authors.length ? authors : [{}]).map((a, i) => card(a, authors.length ? String(i) : "", affIds(a).map((id) => keyOf.get(id)).filter(Boolean)));
  return `<h3>Authors</h3><p class="hint">In the order they’re printed: drag ⠿ or use ↑ ↓ to move one. Affiliation numbers follow the order the affiliations first appear. Authors who contributed equally share a group under Contributed equally (co-first authors one group, co-senior authors another).</p>
    <div class="authors">${cards.join("")}</div><button type="button" class="add-author">Add Author</button>
    <button type="button" class="copy-emails" title="The authors' email addresses, to copy into your mail app or start a new email with">Copy Emails…</button> <span class="hint copy-emails-said" role="status"></span>
    <h3>Affiliations</h3><div class="affils">${(affs.length ? affs : [{}]).map((f, k) => affRow(f, affs.length ? `a${k}` : undefined)).join("")}</div><button type="button" class="add-affil">Add Affiliation</button>`;
}

// What the dialog says now: {authors, affiliations}, the affiliations numbered 1, 2… in the list's
// order (Document Info's own numbers; the printed ones follow first appearance)
export function readAuthors(body, meta) {
  const old = list(meta.authors);
  const rows = [...body.querySelectorAll(".affils .affil")].filter((r) => r.querySelector(".name").value.trim());
  const idOf = new Map(rows.map((r, i) => [r.dataset.key, String(i + 1)]));
  const affiliations = rows.map((r, i) => ({ id: String(i + 1), name: r.querySelector(".name").value.trim() }));
  const authors = [...body.querySelectorAll(".authors .author-card")].map((c) => {
    const was = c.dataset.orig !== "" && old[Number(c.dataset.orig)] ? { ...old[Number(c.dataset.orig)] } : {};
    delete was.email; delete was.orcid; delete was.equal;
    const email = c.querySelector(".email").value.trim(), orcid = c.querySelector(".orcid").value.trim().replace(/^https?:\/\/(?:www\.)?orcid\.org\//, "");
    const equal = (c.querySelector(".equal") || {}).value || "";
    const ids = (c.dataset.affs || "").split(" ").map((k) => idOf.get(k)).filter(Boolean);
    return { ...was, given: c.querySelector(".given").value.trim(), family: c.querySelector(".family").value.trim(),
      affiliation: ids.join(","), corresponding: c.querySelector(".corr").checked, ...(email ? { email } : {}), ...(orcid ? { orcid } : {}), ...(equal ? { equal } : {}) };
  }).filter((a) => a.given || a.family);
  return { authors, affiliations };
}

// The printed numbers, shown: each author's button ("Affiliations 1, 3"), each affiliation's badge
// ("–": no author has it, so it isn't printed), each equal-contribution group's mark in the journal
// ("–": alone in the group, so not marked)
function renumber(body, policy = EQUAL) {
  const rows = [...body.querySelectorAll(".affils .affil")];
  const cards = [...body.querySelectorAll(".authors .author-card")];
  const meta = { affiliations: rows.map((r) => ({ id: r.dataset.key, name: r.querySelector(".name").value })),
    authors: cards.map((c) => ({ given: c.querySelector(".given").value || "?", family: "", affiliation: (c.dataset.affs || "").split(" ").join(","),
      equal: (c.querySelector(".equal") || {}).value || "" })) };
  const nb = numbering(meta, policy);
  cards.forEach((c, i) => {
    const out = c.querySelector(".equal-mark"), group = meta.authors[i].equal;
    if (!out) return;
    const mark = (nb.authors[i] || {}).equal || "";
    out.textContent = !group ? "" : mark || "–";
    out.title = !group ? "" : mark ? `Marked ${mark} on the page, with the group’s note` : "Alone in this group, so not marked: give another author the same group";
  });
  const num = new Map(nb.affiliations.map((f) => [rows[f.index].dataset.key, f.n]));
  rows.forEach((r) => {
    const n = num.get(r.dataset.key);
    const b = r.querySelector(".aff-num");
    b.textContent = n ? String(n) : r.querySelector(".name").value.trim() ? "–" : "";
    b.title = n ? `Number ${n} on the page` : "No author has this affiliation, so it isn’t printed";
  });
  for (const c of body.querySelectorAll(".authors .author-card")) {
    const ns = [...new Set((c.dataset.affs || "").split(" ").map((k) => num.get(k)).filter(Boolean))].sort((x, y) => x - y);
    c.querySelector(".aff-btn").textContent = ns.length ? `Affiliations ${ns.join(", ")} ▾` : "Affiliations ▾";
  }
}

// The affiliations to tick, under an author's card
function openPick(c, body) {
  const pick = c.querySelector(".aff-pick");
  if (!pick.hidden) { pick.hidden = true; return; }
  for (const p of body.querySelectorAll(".aff-pick")) p.hidden = true;
  const chosen = new Set((c.dataset.affs || "").split(" ").filter(Boolean));
  const rows = [...body.querySelectorAll(".affils .affil")].filter((r) => r.querySelector(".name").value.trim());
  pick.innerHTML = rows.length ? rows.map((r) => `<label class="check"><input type="checkbox" data-key="${esc(r.dataset.key)}" ${chosen.has(r.dataset.key) ? "checked" : ""}> ${esc(r.querySelector(".name").value.trim())}</label>`).join("")
    : '<p class="hint">Add the affiliations below first.</p>';
  pick.hidden = false;
}

// A list's item moved from one place to another (cards or affiliation rows)
function place(box, item, to) {
  const items = [...box.children];
  const order = moved(items, items.indexOf(item), to);
  for (const x of order) box.appendChild(x);
}

// Dragging by the grip: the item follows the pointer's place among the others (pointer events, so the
// dialog's scrolling and inputs aren't upset)
function dragging(body, onMove) {
  body.addEventListener("mousedown", (e) => {
    const grip = e.target.closest(".grip");
    if (!grip) return;
    const item = grip.closest(".author-card, .affil");
    const box = item.parentElement;
    e.preventDefault();
    item.classList.add("dragging");
    const move = (ev) => {
      const others = [...box.children].filter((x) => x !== item);
      let to = others.length;
      for (let i = 0; i < others.length; i++) {
        const r = others[i].getBoundingClientRect();
        if (ev.clientY < r.top + r.height / 2) { to = i; break; }
      }
      if ([...box.children].indexOf(item) !== to) { place(box, item, to); onMove(); }
    };
    const up = () => { item.classList.remove("dragging"); window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  });
}

// The section made live in the dialog's body (opts.equal: the journal's equal-contribution marks,
// authorblock.js equalPolicy)
export function attachAuthors(body, opts = {}) {
  const authors = body.querySelector(".authors"), affils = body.querySelector(".affils");
  const again = () => renumber(body, opts.equal || EQUAL);
  body.querySelector(".add-author").onclick = () => { authors.insertAdjacentHTML("beforeend", card()); again(); authors.lastElementChild.querySelector(".given").focus(); };
  body.querySelector(".add-affil").onclick = () => { affils.insertAdjacentHTML("beforeend", affRow()); again(); affils.lastElementChild.querySelector(".name").focus(); };
  body.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) {
      const tick = e.target.closest(".aff-pick input[type=checkbox]");
      if (tick) {
        const c = tick.closest(".author-card");
        c.dataset.affs = [...c.querySelectorAll(".aff-pick input:checked")].map((x) => x.dataset.key).join(" ");
        again();
      }
      return;
    }
    const item = b.closest(".author-card, .affil");
    if (!item) return;
    const box = item.parentElement, at = [...box.children].indexOf(item);
    if (b.classList.contains("up")) place(box, item, at - 1);
    else if (b.classList.contains("down")) place(box, item, at + 1);
    else if (b.classList.contains("remove")) {
      if (item.classList.contains("affil")) for (const c of body.querySelectorAll(".author-card")) c.dataset.affs = (c.dataset.affs || "").split(" ").filter((k) => k && k !== item.dataset.key).join(" ");
      item.remove();
      if (!box.children.length) box.insertAdjacentHTML("beforeend", box === authors ? card() : affRow());
    } else if (b.classList.contains("aff-btn")) { openPick(item, body); return; }
    else return;
    again();
  });
  body.addEventListener("input", (e) => { if (e.target.closest(".affil")) again(); });
  body.addEventListener("change", (e) => { if (e.target.closest(".equal")) again(); });
  dragging(body, again);
  again();
}

// The dialog opened at an author ({author: index, field: "given"|"orcid"|"email"|"equal"}) or an
// affiliation ({affiliation: index}): its field focused and shown
export function focusAuthors(body, focus = {}) {
  let el = null;
  if (Number.isInteger(focus.author)) {
    const c = body.querySelector(`.author-card[data-orig="${focus.author}"]`);
    if (c) el = c.querySelector(`.${["given", "family", "email", "orcid", "equal"].includes(focus.field) ? focus.field : "given"}`);
  } else if (Number.isInteger(focus.affiliation)) {
    const r = body.querySelector(`.affil[data-key="a${focus.affiliation}"]`);
    if (r) el = r.querySelector(".name");
  }
  if (!el) return false;
  show(el);
  return true;
}

// A field shown: its card or row flashed, scrolled to, the field focused
function show(el) {
  const item = el.closest(".author-card, .affil");
  item.classList.add("flash");
  setTimeout(() => item.classList.remove("flash"), 1600);
  el.scrollIntoView({ block: "center" });
  el.focus();
  el.select?.();
}

// The authors as typed in the dialog now, each with its card: [{given, family, email, card}]
// (Copy Emails…: coauthoremails.js)
export const cardAuthors = (body) => [...body.querySelectorAll(".authors .author-card")].map((card) => ({
  given: card.querySelector(".given").value.trim(), family: card.querySelector(".family").value.trim(), email: card.querySelector(".email").value.trim(), card }));

// An author's email box shown (Copy Emails… ▸ Add in Document Info, with the dialog open already)
export const focusEmail = (card) => { if (card && card.isConnected) show(card.querySelector(".email")); };
