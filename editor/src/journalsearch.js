// Find a Journal… (Layout ▸ Journal ▸ Find a Journal…, and the journal list's own button): every
// journal prose knows, your own, and the library's (journallibrary.py), found by name, ISSN or
// alias. A journal from the library is fetched the first time it's chosen (its checksum checked)
// and kept on this computer for prose and mosaic, so it works offline from then on.
//
// prose's download holds a few journals (Nature, Science, Cell, PNAS, bioRxiv); the others it knows of
// are listed in their places all the same, marked NOT_HERE, and fetched when they're chosen
// (getJournals: one, or Download All Journals), with a progress bar and Cancel. Without a
// connection it says so, and the document keeps the journal it has.
//
// Badges: Verified (a maintainer checked it against the journal's guidelines), Community (shared
// by someone, passed every automatic check, not yet checked by a maintainer).

import { call } from "./rpc.js";
import { openDialog, message, esc } from "./dialogs.js";

export const BADGES = {
  verified: { label: "Verified", title: "A maintainer checked it against the journal's own guidelines" },
  community: { label: "Community", title: "Shared by someone; passed every automatic check, not yet checked by a maintainer" },
  unverified: { label: "Not checked", title: "Not checked against the journal's guidelines" },
};

export function badgeHtml(verified) {
  const b = BADGES[verified];
  return b ? `<span class="journal-badge journal-badge-${esc(verified)}" title="${esc(b.title)}" style="display:inline-block;font-size:10px;line-height:14px;padding:0 5px;margin-left:6px;border-radius:7px;vertical-align:1px;color:#fff;background:${verified === "verified" ? "#2e7d32" : "#8a8a8a"}">${esc(b.label)}</span>` : "";
}

export const NOT_HERE = "not downloaded";

// The journals prose knows of that aren't on this computer (journals.py's away), as the last answer had them
export function awayJournals(app) {
  return (app.info.journalsAway || []).filter((j) => !app.info.journals[j.key]);
}

export const isAway = (app, key) => !app.info.journals[key] && awayJournals(app).some((j) => j.key === key);

// "20 of 32 journals are on this computer" (your own aside: they're always here)
export function hereText(app) {
  const here = Object.values(app.info.journals).filter((j) => !j.user && !j.letter && j.key !== "general" && j.key !== "cover_letter").length;
  const all = here + awayJournals(app).length;
  return here === all ? `All ${all} journals prose knows of are on this computer.`
    : `${here} of ${all} journals are on this computer. The others are downloaded when you choose them, then work offline.`;
}

const WHERE = { built_in: "on this computer", fetched: "on this computer (from the library)", mine: "one of your own", library: "from the library, not downloaded yet" };

export function resultRow(r) {
  const issn = r.issn && r.issn.length ? ` · ISSN ${r.issn.join(", ")}` : "";
  return `<label class="journal-row journal-find-row" data-id="${esc(r.id)}"><input type="radio" name="found" value="${esc(r.id)}">
    <span><b>${esc(r.name)}</b>${badgeHtml(r.verified)}<br><span class="note">${esc(r.publisher || r.group || "")}${esc(issn)} · ${esc(WHERE[r.where] || "")}${r.where === "library" && r.needs && r.needs.length ? ` · LaTeX needs its publisher’s files` : ""}</span></span></label>`;
}

// The journals every part of the editor reads, changed in place (as My Journals does)
export function tookJournals(app, journals) {
  if (!journals) return;
  for (const k of Object.keys(app.info.journals)) delete app.info.journals[k];
  Object.assign(app.info.journals, journals);
}

// Journals fetched (keys; null: every one that isn't on this computer), with a progress bar and
// Cancel. What went wrong is said here. Resolves to {used: [{ident, key, name}...], offline, failed}
// or null (cancelled; what had come by then stays). The document isn't touched: choosing the
// journal is the caller's, once it's here.
export async function getJournals(app, keys) {
  const all = keys === null;
  const names = Object.fromEntries(awayJournals(app).map((j) => [j.key, j.name]));
  const one = !all && keys.length === 1 ? names[keys[0]] || "" : "";
  let job;
  try { job = await call("journals_get_start", keys); } catch (e) { await message("Couldn't get the journals", e.message); return null; }
  const body = document.createElement("div");
  body.className = "journal-get";
  body.innerHTML = `<p class="journal-get-step">Starting…</p><progress max="1" value="0" style="width:100%"></progress>`;
  let result = null, error = null, cancelled = false, open = true;
  const how = await openDialog({ title: one ? `Getting ${one}` : "Getting Journals", body, width: 440, buttons: [{ label: "Cancel", value: "cancel" }],
    onOpen: (dlg, finish) => {
      (async () => {
        while (open) {
          let st;
          try { st = await call("export_status", job.job); } catch (e) { st = { done: true, error: e.message }; }
          if (!open) return;
          if (st.done) { result = st.result; error = st.error; cancelled = !!st.cancelled; finish("done"); return; }
          body.querySelector(".journal-get-step").textContent = `${st.step || "Starting"}…`;
          body.querySelector("progress").value = st.fraction || 0;
          await new Promise((r) => setTimeout(r, 150));
        }
      })();
    } });
  open = false;
  if (how !== "done") { cancelled = true; call("export_cancel", job.job).catch(() => {}); }   // (Cancel, or Esc)
  if (cancelled) {   // (what had come by then stays, and is listed)
    try { const now = await call("journals_now"); tookJournals(app, now.journals); app.info.journalsAway = now.away; } catch { /* the lists stay as they were */ }
    app.refreshUI();
    return null;
  }
  if (error || !result) { await message("Couldn't get the journals", error || "The download stopped."); return null; }
  tookJournals(app, result.journals);
  app.info.journalsAway = result.away;
  app.refreshUI();
  if (result.failed.length) {
    const [title, text] = failedText(result, one, all);
    await message(title, text);
  }
  const notes = [...new Set(result.notes || [])];
  if (notes.length && result.used.length === 1) await message(`About ${result.used[0].name}`, notes.join("\n\n"));
  return result;
}

// What's said when some couldn't be had: [title, text]
export function failedText(result, one, all) {
  const got = result.used.length;
  const came = got ? ` ${got} ${got === 1 ? "journal" : "journals"} came before that and ${got === 1 ? "stays" : "stay"} on this computer.` : "";
  if (result.offline) {
    return [one ? `${one} needs a connection the first time` : "The library can't be reached",
      `${one ? `${one} isn't on this computer yet, and the` : "The"} journal library can't be reached just now.${came} ${all ? "Try again when you're online" : "Your document is as it was. Choose it again when you're online"}; after that ${one ? "it works" : "they work"} offline.`];
  }
  return [one ? `${one} couldn't be used` : `${result.failed.length} ${result.failed.length === 1 ? "journal" : "journals"} couldn't be fetched`,
    `${result.failed.map((f) => (one ? f.why : `${f.name}: ${f.why}`)).join(" ")}${all ? "" : " Your document is as it was."}`];
}

// Download All Journals (Format's menu, and the journal list's button): every journal on this computer, for working offline
export async function downloadAll(app) {
  const got = await getJournals(app, null);
  if (got && !got.failed.length) app.flash(got.used.length ? `${got.used.length} ${got.used.length === 1 ? "journal" : "journals"} downloaded: every journal works offline now` : "Every journal is on this computer already", 6000);
  return got;
}

// A journal from the lists ready to use: its key once it's on this computer (fetched if it isn't), or null
export async function journalHere(app, key) {
  if (!key || !isAway(app, key)) return key;
  const got = await getJournals(app, [key]);
  const used = got && got.used.find((u) => u.ident === key);
  return used && app.info.journals[used.key] ? used.key : null;
}

// A journal from Find's list made ready: its key, or null (said why)
export async function ready(app, r) {
  if (r.key && app.info.journals[r.key]) return r.key;
  if (!awayJournals(app).some((j) => j.key === r.id)) app.info.journalsAway = [...(app.info.journalsAway || []), { key: r.id, name: r.name }];   // (in the library since the list was read)
  const got = await getJournals(app, [r.id]);
  const used = got && got.used.find((u) => u.ident === r.id);
  if (!used) return null;
  app.flash(`${used.name} is on this computer now`, 4000);
  return used.key;
}

// The dialog. Resolves to the chosen journal's key (fetched if it had to be), or null.
export async function findJournal(app, query = "") {
  const body = document.createElement("div");
  body.className = "journal-picker journal-find";
  body.innerHTML = `<input type="search" placeholder="Journal name, ISSN or abbreviation" autocomplete="off" value="${esc(query)}">
    <p class="note journal-find-where"></p><div class="journal-list journal-find-list"></div>`;
  const input = body.querySelector("input");
  const list = body.querySelector(".journal-find-list");
  const where = body.querySelector(".journal-find-where");
  let results = [];
  let seq = 0;
  const show = async (refresh) => {
    const mine = ++seq;
    let got;
    try { got = await call("find_journals", input.value, !!refresh); } catch (e) { where.textContent = e.message; return; }
    if (mine !== seq) return;
    results = got.results;
    where.textContent = got.offline ? `The library (${got.where}) can't be reached just now: searching what's known from its last list. A journal not on this computer yet needs a connection the first time.` : `Searching prose's journals, your own, and the library (${got.where}).`;
    list.innerHTML = results.length ? results.map(resultRow).join("") : (input.value.trim() ? `<p class="note">No journal matches “${esc(input.value.trim())}”. My Journals ▸ Add a Journal… sets one up.</p>` : "");
    const first = list.querySelector("input");
    if (first) first.checked = true;
  };
  input.addEventListener("input", () => show(false));
  const chosen = await openDialog({
    title: "Find a Journal", body, width: 560,
    buttons: [{ label: "Cancel", value: null }, { label: "Use This Journal", value: (dlg) => (dlg.querySelector("input[name=found]:checked") || {}).value || null, primary: true }],
    onOpen: () => { input.focus(); show(true); },
  });
  if (!chosen) return null;
  const r = results.find((x) => x.id === chosen);
  return r ? ready(app, r) : null;
}

// A document set for a journal this computer doesn't list yet (one from the library): fetched as it
// opens; offline, a bar says so and the document keeps the journal's id, so it switches back by
// itself once the journal is here.
export async function documentJournal(app, wanted, version) {
  let got;
  try { got = await call("document_journal", wanted, version || null); } catch (e) { got = { key: null, missing: e.message }; }
  if (got.key) {
    tookJournals(app, got.journals);
    if (got.away) app.info.journalsAway = got.away;
    delete app.settings.journalWanted;
    app.setJournal(got.key);
    app.settings.journalVersion = got.version;
    if (got.update) app.flash(`${app.journal().name} ${got.update} is in the library: Layout ▸ Journal ▸ Find a Journal… updates this document to it`, 6000);
    return got.key;
  }
  const known = awayJournals(app).find((j) => j.key === wanted);
  journalBar(`This document is set for ${app.settings.journalName || (known && known.name) || wanted}, which isn't on this computer yet. prose will get it when you're online. ${got.missing || ""}`);
  return null;
}

export function journalBar(text) {
  let bar = document.querySelector(".journal-bar");
  if (!bar) {
    bar = document.createElement("div");
    bar.className = "journal-bar";
    bar.setAttribute("role", "status");
    bar.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);top:96px;z-index:40;max-width:640px;padding:6px 30px 6px 12px;border-radius:6px;background:#fff6d6;color:#3d3300;border:1px solid #e3cf7a;font-size:12px;box-shadow:0 1px 4px rgba(0,0,0,.15)";
    document.body.appendChild(bar);
  }
  bar.innerHTML = `${esc(text)}<button type="button" aria-label="Close" style="position:absolute;right:6px;top:4px;border:0;background:none;cursor:pointer">×</button>`;
  bar.querySelector("button").onclick = () => bar.remove();
  return bar;
}
