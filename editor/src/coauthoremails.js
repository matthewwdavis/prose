// File ▸ Copy Co-author Emails… (and Document Info's Copy Emails… button): every author in Document
// Info's order, each ticked, with their address. Copy puts "Jane Doe <jane@x.edu>, John Roe
// <john@y.org>" on the clipboard for a mail app's To; New Email opens a new email in the person's own
// mail app (a mailto: address, opened by Python: api.py open_mail, labapp's platform.open_url) with
// the ticked addresses in To and the manuscript's title as its subject. prose attaches nothing: the
// person attaches the manuscript there.
//
// An author with no address shows greyed, unticked, with Add in Document Info (opened at that
// author's email box); an address that appears twice (any case) is listed once. The person
// themselves (File ▸ Your Details: the letterhead's email, else its name or the name on comments)
// starts unticked. Authors typed under the title, with nothing in Document Info, have no addresses:
// the dialog says so and offers Document Info, the typed authors read into it to start from.
//
// The rows, the address line and the mailto: address are browser-free: the tests import them
// (tests/coauthoremails.test.mjs); the dialog is checked in selftest.js.

import { fullName } from "./authorblock.js";
import { typedAuthors, parseAuthors } from "./switching.js";
import { openDialog, message, esc } from "./dialogs.js";
import { call } from "./rpc.js";
import { copyCitation as copyPlain } from "./citeprose.js";
import { cardAuthors, focusEmail } from "./docinfo.js";

const list = (v) => (Array.isArray(v) ? v : []);
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const fold = (s) => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const plural = (n, one, many) => (n === 1 ? one : many);

// An address a mail app takes: something@somewhere, without spaces, brackets or separators
export const isAddress = (s) => /^[^\s@<>()[\],;:"\\]+@[^\s@<>()[\],;:"\\]+\.[^\s@<>()[\],;:"\\]+$/.test(String(s || ""));

// The address as typed, without what's sometimes pasted round it ("mailto:", "<…>")
const bare = (s) => clean(s).replace(/^mailto:/i, "").replace(/^<(.*)>$/, "$1").trim();

// Which author is the person themselves ({email, name}: File ▸ Your Details, the name on comments):
// the author with that email, else the one author with that name (the first given name and the
// family name are enough: "Malcolm Dawes" is "Malcolm W. Dawes"); -1 for none, or more than one
export function youAmong(authors, you = {}) {
  const people = list(authors);
  const mail = bare(you.email).toLowerCase();
  if (mail) {
    const i = people.findIndex((a) => a && bare(a.email).toLowerCase() === mail);
    if (i >= 0) return i;
  }
  const name = fold(you.name);
  if (!name) return -1;
  const first = name.split(" ")[0];
  const same = (a) => {
    const whole = fold(fullName(a)), family = fold(a.family);
    return whole === name || (!!family && fold(a.given).split(" ")[0] === first && (name === `${first} ${family}` || name.endsWith(` ${family}`)));
  };
  const hits = people.map((a, i) => (a && same(a) ? i : -1)).filter((i) => i >= 0);
  return hits.length === 1 ? hits[0] : -1;
}

// One row per author with a name or an email, in order: {index (in Document Info's list), name, email,
// state: "ok" | "none" (no email) | "bad" (not an address) | "same" (an earlier author's, sameAs: their
// name), you, ticked}. Ticked: every "ok" row but the person's own.
export function emailRows(authors, you = {}) {
  const me = youAmong(authors, you);
  const seen = new Map(), rows = [];
  list(authors).forEach((a, index) => {
    if (!a) return;
    const name = fullName(a), email = bare(a.email);
    if (!name && !email) return;
    const row = { index, name, email, you: index === me };
    const key = email.toLowerCase();
    if (!email) row.state = "none";
    else if (!isAddress(email)) row.state = "bad";
    else if (seen.has(key)) { row.state = "same"; row.sameAs = seen.get(key).name || seen.get(key).email; }
    else { row.state = "ok"; seen.set(key, row); }
    row.ticked = row.state === "ok" && !row.you;
    rows.push(row);
  });
  return rows;
}

// A name and address as a mail app's To takes them: Jane Doe <jane@x.edu>; a name with a comma,
// quote or other separator in quotes ("Doe, Jane" <…>); no name, the address alone
export function mailbox(name, email) {
  const n = clean(name);
  if (!n) return email;
  return /[",;:<>()[\]@\\]/.test(n) ? `"${n.replace(/["\\]/g, "\\$&")}" <${email}>` : `${n} <${email}>`;
}

// The ticked rows' addresses, each once (any case): [{name, email}]
export function chosen(rows) {
  const seen = new Set();
  return list(rows).filter((r) => r.ticked && r.state === "ok" && isAddress(r.email)).filter((r) => {
    const k = r.email.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// What Copy puts on the clipboard: "Jane Doe <jane@x.edu>, John Roe <john@y.org>"
export const addressLine = (rows) => chosen(rows).map((r) => mailbox(r.name, r.email)).join(", ");

// New Email's address: the addresses (each percent-encoded, @ kept) apart with commas, and the
// subject (the manuscript's title) if there is one
export function mailtoURL(emails, subject = "") {
  const seen = new Set();
  const to = list(emails).map((e) => bare(e)).filter((e) => e && !seen.has(e.toLowerCase()) && seen.add(e.toLowerCase()))
    .map((e) => encodeURIComponent(e).replace(/%40/g, "@")).join(",");
  const s = clean(subject);
  return `mailto:${to}${s ? `?subject=${encodeURIComponent(s)}` : ""}`;
}

// ---------------------------------------------------------------------------------------------
// The dialog

const rowHTML = (r, k) => {
  const you = r.you ? ' <span class="ce-you" title="You, from your email or name in File ▸ Your Details: tick to include yourself">(you)</span>' : "";
  const name = `<span class="ce-name">${esc(r.name || r.email)}${you}</span>`;
  if (r.state === "ok") return `<label class="ce-row"><input type="checkbox" data-k="${k}" ${r.ticked ? "checked" : ""}>${name}<span class="ce-email">${esc(r.email)}</span></label>`;
  const what = r.state === "none" ? "No email" : r.state === "bad" ? `“${esc(r.email)}” isn’t an email address` : `Same address as ${esc(r.sameAs)}`;
  const fix = r.state === "same" ? "" : `<button type="button" class="ce-add" data-k="${k}">${r.state === "none" ? "Add" : "Fix"} in Document Info</button>`;
  return `<div class="ce-row ce-off"><input type="checkbox" disabled>${name}<span class="ce-email">${what}</span>${fix}</div>`;
};

// No authors to list: said, with Document Info offered (the typed authors read into it to start
// from; they stay under the title). The list again once there are some.
async function noAuthors(app) {
  const typed = typedAuthors(app.view.state.doc);
  const go = await openDialog({ title: "Co-author emails", width: 460,
    body: `<p>${typed ? "The authors are typed under the title, so prose has no email addresses for them. Document Info keeps each author’s name and email: it opens with the typed authors filled in, to add their emails."
      : "There are no authors in Document Info yet. It keeps each author’s name and email."}</p>`,
    buttons: [{ label: "Cancel", value: null }, { label: "Open Document Info", value: true, primary: true }] });
  if (!go) return null;
  let ok;
  if (typed && !app.journal().thesis) {
    const read = parseAuthors(typed);
    app.meta.authors = read.authors;
    app.meta.affiliations = read.affiliations;
    ok = await app.documentInfo();
    if (!ok) { delete app.meta.authors; delete app.meta.affiliations; }
  } else ok = await app.documentInfo();
  return ok && emailRows(app.meta.authors).length ? coauthorEmails(app) : null;
}

// opts.authors: the authors as typed in Document Info's dialog (its Copy Emails… button), with
// opts.onAdd(index) showing that author's email box there; else the document's, and Add in Document
// Info opens it at that author's email box, then this list again. opts.ticks: {address: ticked}
// from the list before. What it did, as said in the status bar (or null).
export async function coauthorEmails(app, opts = {}) {
  const authors = opts.authors || list(app.meta.authors);
  const lh = app.prefs.letterhead || {};
  const rows = emailRows(authors, { email: lh.email, name: lh.name || app.prefs.user_name });
  if (!rows.length) return opts.authors ? null : noAuthors(app);
  for (const r of rows) if (r.state === "ok" && opts.ticks && r.email.toLowerCase() in opts.ticks) r.ticked = opts.ticks[r.email.toLowerCase()];
  const body = document.createElement("div");
  body.className = "coauthor-emails";
  const me = rows.find((r) => r.you);
  body.innerHTML = `<p class="note">Copy puts the ticked authors’ names and addresses on the clipboard, to paste into To in your mail app. New Email starts an email to them in your mail app, with the manuscript’s title as the subject: attach the manuscript there.</p>
    <div class="ce-list">${rows.map(rowHTML).join("")}</div>
    <p class="note ce-count" role="status"></p>${me && me.state === "ok" ? `<p class="note">You (${esc(me.name || me.email)}) start unticked.</p>` : ""}`;
  const count = () => chosen(rows).length;
  const onOpen = (dlg, finish) => {
    const buttons = [...dlg.querySelectorAll(".dialog-buttons button")].filter((b) => b.textContent !== "Cancel");
    const update = () => {
      const n = count();
      body.querySelector(".ce-count").textContent = n ? `${n} ${plural(n, "address", "addresses")} ticked` : "No one is ticked.";
      for (const b of buttons) b.disabled = !n;
    };
    body.addEventListener("change", (e) => {
      const box = e.target.closest("input[data-k]");
      if (box) { rows[Number(box.dataset.k)].ticked = box.checked; update(); }
    });
    body.addEventListener("click", (e) => {
      const b = e.target.closest(".ce-add");
      if (b) finish({ add: rows[Number(b.dataset.k)].index });
    });
    update();
    (dlg.querySelector(".ce-list input:checked") || buttons.at(-1))?.focus();
  };
  const choice = await openDialog({ title: "Co-author emails", body, width: 600, onOpen,
    buttons: [{ label: "Cancel", value: null }, { label: "New Email", value: "mail" }, { label: "Copy", value: "copy", primary: true }],
    validate: () => (count() ? null : "Tick at least one author with an email.") });
  if (!choice) return null;
  if (choice.add !== undefined) {
    if (opts.onAdd) { opts.onAdd(choice.add); return null; }
    const ticks = Object.fromEntries(rows.filter((r) => r.state === "ok").map((r) => [r.email.toLowerCase(), r.ticked]));
    await app.documentInfo({ focus: { author: choice.add, field: "email" } });
    return coauthorEmails(app, { ticks });
  }
  const people = chosen(rows), n = people.length;
  if (choice === "mail") {
    const url = mailtoURL(people.map((r) => r.email), app.titleText());
    let opened = false;
    try { opened = await call("open_mail", url); } catch { opened = false; }
    if (opened) {
      const said = `New email to ${n} ${plural(n, "address", "addresses")} opening in your mail app (attach the manuscript there)`;
      app.flash(said, 6000);
      return said;
    }
    const copied = await copyPlain(addressLine(rows));
    await message("Couldn’t open your mail app", copied ? "This computer has no mail app set up to start new emails. The ticked addresses are on the clipboard instead: paste them into To in your mail app."
      : "This computer has no mail app set up to start new emails. Use Copy, then paste the addresses into To in your mail app.");
    return null;
  }
  const text = addressLine(rows);
  if (await copyPlain(text)) {
    const said = `Copied ${n} ${plural(n, "address", "addresses")} (paste ${plural(n, "it", "them")} into To in your mail app)`;
    app.flash(said, 6000);
    return said;
  }
  // (the clipboard refused: the line to select and copy by hand)
  await openDialog({ title: "Couldn’t copy", width: 560, buttons: [{ label: "OK", value: true, primary: true }],
    body: `<p>Select the addresses and copy them (⌘C or Ctrl+C):</p><textarea class="ce-text" rows="4" readonly>${esc(text)}</textarea>`,
    onOpen: (dlg) => { const t = dlg.querySelector("textarea"); t.focus(); t.select(); } });
  return null;
}

// Document Info's Copy Emails… button: the list made from the authors as typed in the dialog now;
// Add in Document Info shows that author's email box there. What it did is said beside the button.
export function emailsButton(app, body) {
  const b = body.querySelector(".copy-emails"), said = body.querySelector(".copy-emails-said");
  if (!b) return;
  b.onclick = async () => {
    if (said) said.textContent = "";
    const authors = cardAuthors(body);
    if (!emailRows(authors).length) { if (said) said.textContent = "Add the authors first."; return; }
    const done = await coauthorEmails(app, { authors, onAdd: (i) => focusEmail(authors[i].card) });
    if (done && said) said.textContent = done;
  };
}
