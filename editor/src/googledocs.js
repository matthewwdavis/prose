// Google Docs, automatically (File ▸ Send to Google Docs, Bring Back from Google Docs, Google Docs
// Setup…): their windows. What a document remembers of what was sent is googledocslist.js's; the asking of
// Google is Python's (prose/gdrive.py).
//
// Nothing is asked of Google but from these three commands, and nothing of the document goes there
// but from Send.

import { call } from "./rpc.js";
import { openDialog, message, esc } from "./dialogs.js";
import { startWork } from "./addfigs.js";
import { day, docLink, googleDocsOf, rememberSent, rememberFetched, forgetSent, atRisk } from "./googledocslist.js";

export { googleDocsOf };

const PERSONAL = "https://console.cloud.google.com/auth/overview/personal";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 1. A job of Python's followed in the status bar, with its bar and Cancel: its result ({problem,
// message, link} when Google said no), or null when cancelled
async function follow(app, start, { label, name, done = null }) {
  const ctl = startWork(app, label, (c) => { if (c.job) call("export_cancel", c.job).catch(() => {}); });
  ctl.work.update({ name, step: "Starting", fraction: 0 });
  try {
    ctl.job = (await start()).job;
    if (ctl.cancelled) call("export_cancel", ctl.job).catch(() => {});
    for (;;) {
      const st = await call("export_status", ctl.job);
      if (!st.done) { ctl.work.update({ step: st.step, fraction: st.fraction }); await wait(150); continue; }
      if (st.result && !st.result.problem && done) ctl.work.finish(done);
      if (st.cancelled) return null;
      return st.error ? { problem: "other", message: st.error } : st.result;
    }
  } catch (e) {
    return { problem: "other", message: e.message };
  } finally { ctl.work.close(); }
}

// (Enter on a button in a window's body presses that button, not the window's own)
const ownEnter = (body) => { body.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.closest("button")) e.stopPropagation(); }); return body; };

const openPage = (app, url) => { if (app.selftestNoBrowser) { (app.selftestOpened ||= []).push(url); return; } call("open_url", url).catch(() => {}); };

// What Google wouldn't do, said, with the way on when there is one. "again": it can be tried again
async function sayProblem(app, title, r) {
  if (r.problem === "signin") {
    const go = await openDialog({ title: "Sign in to Google again", body: `<p>${esc(r.message)}</p><p class="note">If this happens every week, the key is of Google’s “testing” kind: in File ▸ Google Docs Setup…, Remove the Key, and its steps make one that lasts.</p>`,
      buttons: [{ label: "Cancel", value: null }, { label: "Sign In Again…", value: true, primary: true }] });
    return go && (await signIn(app)) ? "again" : null;
  }
  if (r.problem === "setup") {
    await message(title, r.message);
    const st = await setup(app);
    return st && st.signed_in ? "again" : null;
  }
  if (r.problem === "api_off" && r.link) {
    if (await openDialog({ title, body: `<p>${esc(r.message)}</p>`, buttons: [{ label: "Cancel", value: null }, { label: "Open Google’s Page", value: true, primary: true }] })) openPage(app, r.link);
    return null;
  }
  await message(title, r.message);
  return null;
}

// 2. Signing in: Google's own page in the browser, prose waiting (with Cancel)
async function signIn(app) {
  let job, over = false, result = null;
  try { job = (await call("google_sign_in_start")).job; } catch (e) { await message("Couldn’t sign in to Google", e.message); return null; }
  await openDialog({ title: "Signing in to Google", width: 520,
    body: `<p>Your browser shows Google’s page. Choose the account that made the key, and allow what it asks (tick the box for Google Drive if there is one). prose goes on by itself when you have.</p>
      <p class="note">“An administrator hasn’t allowed it” (admin_policy_enforced): that university or company account can’t be used. Use a personal Google account, or File ▸ Copy for Google Docs….<br>“client_user_mismatch”: that isn’t the account that made the key.</p>`,
    buttons: [{ label: "Cancel", value: null }],
    onOpen: async (dlg, finish) => {
      while (!over) {
        let st;
        try { st = await call("export_status", job); } catch (e) { st = { done: true, error: e.message }; }
        if (over) return;
        if (st.done) { result = st.cancelled ? null : st.error ? { problem: "other", message: st.error } : st.result; finish(true); return; }
        await wait(300);
      }
    } });
  over = true;
  if (!result) { call("export_cancel", job).catch(() => {}); return null; }
  if (result.problem) { await message("Couldn’t sign in to Google", result.message); return null; }
  return result;
}

// 3. File ▸ Google Docs Setup…
export async function setup(app) {
  let st;
  try { st = await call("google_status"); } catch (e) { await message("Google Docs", e.message); return null; }
  const body = document.createElement("div");
  body.className = "google-setup";
  const button = (cls, label, primary = false) => `<button type="button" class="${cls}${primary ? " primary" : ""}">${label}</button>`;
  const ANOTHER = "File ▸ Copy for Google Docs… does the same by hand, with no key";
  const paint = () => {
    if (!st.client) {
      body.innerHTML = `<p>With a key from Google, File ▸ Send to Google Docs puts this manuscript in your Google Drive in one step, and Bring Back fetches your co-authors’ changes. You make the key once, free, in about five minutes. ${ANOTHER}.</p>
        <ol class="steps">
        <li>${button("g-personal", "Open Google’s Page")} It opens in your browser. Sign in with the Google account whose Drive should hold your documents (a personal one is simplest: a university may not allow this). The first time, Google asks you to agree to its terms.</li>
        <li>The page sets up <b>Personal mode</b>: a key that works for your account only. If it lists projects, choose <b>Create a new project</b>.</li>
        <li>For <b>Application type</b>, choose <b>Desktop app</b>. Leave “Use this client for an AI-powered agent” unticked.</li>
        <li>Tick the box that accepts the terms, and click <b>Continue</b>.</li>
        <li>A box says <b>OAuth client created</b>. Click <b>Download JSON</b> before you close it: Google shows this once. The file goes to your Downloads folder.</li>
        <li>${button("g-key", "Choose the Key File…", true)} Choose that file: its name starts with “client_secret”.</li></ol>
        <p class="note">Two short steps follow here: turning on Google Drive for the key, and signing in.</p>`;
    } else if (!st.signed_in) {
      body.innerHTML = `<p>${st.ended ? `The Google sign-in${st.email ? ` (${esc(st.email)})` : ""} has ended. Sign in again.` : "prose has your key. Two steps are left:"}</p>
        <ol class="steps">
        <li>${button("g-drive", "Turn On Google Drive")} Google’s page for your key opens in your browser. Click <b>Enable</b> there${st.ended ? ", if it isn’t on already" : ""}. (It says <b>Manage</b> when it’s on.)</li>
        <li>${button("g-in", "Sign In…", true)} Choose the account that made the key, and allow what Google asks.</li></ol>
        <p class="note">prose has kept its own copy of the key, so you can delete the downloaded file.</p>
        <div class="google-buttons">${button("g-key", "Replace the Key…")} ${button("g-forget", "Remove the Key")}</div>`;
    } else {
      body.innerHTML = `<p>Signed in to Google${st.email ? ` as <b>${esc(st.email)}</b>` : ""}. File ▸ Send to Google Docs and Bring Back from Google Docs are ready.</p>
        ${st.until ? `<p class="note">With this key, Google ends the sign-in on ${esc(day(st.until * 1000))}. A key made in Google’s Personal mode doesn’t run out this way: Remove the Key shows how to make one.</p>` : ""}
        <div class="google-buttons">${button("g-out", "Sign Out")} ${button("g-key", "Replace the Key…")} ${button("g-forget", "Remove the Key")}</div>`;
    }
    body.innerHTML += `<p class="note">prose can use only the files it puts in your Drive itself, and your address, to show who’s signed in. The key and the sign-in stay on this computer, outside your documents.</p>`;
    const on = (cls, fn) => { const b = body.querySelector(`.${cls}`); if (b) b.onclick = fn; };
    const ask = (method, ...args) => async () => { try { st = await call(method, ...args); } catch (e) { await message("Google Docs", e.message); } paint(); };
    on("g-personal", () => openPage(app, PERSONAL));
    on("g-drive", () => openPage(app, st.drive_page));
    on("g-key", ask("google_set_client", null));
    on("g-out", ask("google_sign_out"));
    on("g-forget", async () => {
      if (await openDialog({ title: "Remove the key?", body: "<p>prose forgets the key and signs out of Google on this computer. Google Docs already sent stay in your Drive, but prose can’t bring them back with another key: bring back anything you’re waiting for first.</p>",
        buttons: [{ label: "Cancel", value: null }, { label: "Remove the Key", value: true, primary: true }] })) await ask("google_forget_client")();
    });
    on("g-in", async () => { const got = await signIn(app); st = got || await call("google_status").catch(() => st); paint(); });
  };
  paint();
  await openDialog({ title: "Google Docs Setup", body: ownEnter(body), width: 620, buttons: [{ label: "Done", value: true, primary: true }], onOpen: () => {} });
  return st;
}

// Signed in, setting up first when it isn't: true, or false when it still isn't
export async function ready(app) {
  let st;
  try { st = await call("google_status"); } catch { st = {}; }
  if (st.signed_in) return true;
  if (st.client && st.ended) return (await sayProblem(app, "", { problem: "signin", message: `Your Google sign-in${st.email ? ` (${st.email})` : ""} has ended. Sign in again to go on.` })) === "again";
  st = await setup(app);
  return !!(st && st.signed_in);
}

// 4. Send: where to, asked when it has been sent before. {update: null} a new Google Doc; {update: id}
// that one's text replaced; null cancelled; {fetch: id} brought back first instead
export async function whereTo(app) {
  const list = googleDocsOf(app.settings);
  if (!list.length) return { update: null };
  const body = document.createElement("div");
  body.className = "google-where";
  body.innerHTML = `<label class="xref-row"><input type="radio" name="g-where" value="new" checked> <b>A new Google Doc</b></label>
    <p class="note g-under">A new link to share. The ones you sent before stay as they are, with your co-authors’ comments.</p>
    <label class="xref-row"><input type="radio" name="g-where" value="old"> <b>Replace the text of one you sent before</b></label>
    <p class="note g-under">The same link, for the same people. Everything in it is replaced: co-authors’ edits and suggestions go (Google keeps the earlier text in its File ▸ Version history), and their comments can lose the words they’re on.</p>
    <p class="g-under"><select class="g-which" aria-label="Which Google Doc">${list.map((d) => `<option value="${esc(d.id)}">${esc(d.name || "Google Doc")}, sent ${esc(day(d.sent))}</option>`).join("")}</select></p>`;
  body.querySelector(".g-which").onchange = () => { body.querySelector('[value="old"]').checked = true; };
  const pick = await openDialog({ title: "Send to Google Docs", body, width: 560,
    buttons: [{ label: "Cancel", value: null }, { label: "Send", value: (dlg) => (dlg.querySelector('[name="g-where"]:checked').value === "old" ? dlg.querySelector(".g-which").value : "new"), primary: true }] });
  if (!pick) return null;
  if (pick === "new") return { update: null };
  const doc = list.find((d) => d.id === pick);
  for (;;) {
    let look;
    app.flash("Asking Google what’s in it now…", 3000);
    try { look = await call("google_look", pick); } catch (e) { look = { problem: "other", message: e.message }; }
    if (look.problem === "gone" || look.trashed || look.can_change === false) {
      const why = look.problem === "gone" ? look.message : look.trashed ? "That Google Doc is in your Drive’s bin." : "Your Google account may not change that Google Doc.";
      return (await openDialog({ title: "Can’t replace that Google Doc", body: `<p>${esc(why)}</p>`, buttons: [{ label: "Cancel", value: null }, { label: "Send as a New Google Doc", value: true, primary: true }] })) ? { update: null } : null;
    }
    if (look.problem) {
      if (await sayProblem(app, "Couldn’t send it to Google Docs", look) === "again") continue;
      return null;
    }
    const risk = atRisk(doc, look);
    if (!risk.length) return { update: pick };
    const go = await openDialog({ title: `Replace “${look.name || doc.name || "Google Doc"}”?`, width: 600,
      body: `<ul>${risk.map((t) => `<li>${esc(t)}</li>`).join("")}</ul><p>Replacing its text can’t be undone from prose. Bring it back first to keep what your co-authors did, or send a new Google Doc and leave this one as it is.</p>`,
      buttons: [{ label: "Cancel", value: null }, { label: "Replace It", value: "replace" }, { label: "Bring It Back First", value: "fetch" }, { label: "Send as a New Google Doc", value: "new", primary: true }] });
    return go === "replace" ? { update: pick } : go === "new" ? { update: null } : go === "fetch" ? { fetch: pick } : null;
  }
}

// The document sent (args: google_send's, but for the Google Doc to replace) and remembered: its
// entry, or null
export async function send(app, args, { update = null, version = null } = {}) {
  const docId = app.docId;
  let res;
  do {
    res = await follow(app, () => call("google_send_start", ...args, update), { label: "Sending to Google Docs", name: app.name, done: "Sent to Google Docs" });
    if (!res) { app.flash(update ? "Stopped. If the text had already gone, the Google Doc has it." : "Stopped: no Google Doc was made", 6000); return null; }
  } while (res.problem && await sayProblem(app, "Couldn’t send it to Google Docs", res) === "again");
  if (res.problem) return null;
  if (app.docId !== docId) {   // (another document opened here meanwhile: that one's list isn't this one's)
    openPage(app, res.link);
    app.flash(`Sent “${res.name}” to Google Docs. Its document was closed before then, so bring it back by hand: download it as Word, then Review ▸ Combine….`, 15000);
    return null;
  }
  const entry = rememberSent(app.settings, res, version);
  app.markDirty();
  openPage(app, res.link);
  app.flash(update ? "The Google Doc has the new text (it’s open in your browser, at the same link as before)."
    : "Sent to Google Docs (it’s open in your browser: share it with your co-authors). File ▸ Bring Back from Google Docs brings their comments and suggestions in.", 10000);
  return entry;
}

// 5. Bring Back: which one, when several were sent
async function whichOne(app) {
  const shown = { id: null };
  for (;;) {
    const list = googleDocsOf(app.settings);
    if (!list.length) return null;
    if (list.length === 1 && !shown.id) return list[0];
    const body = document.createElement("div");
    body.innerHTML = `<p>Which Google Doc? Only what your co-authors changed since it was sent comes in, tracked under their names.</p>
      <div class="xref-list google-list">${list.map((d, i) => `<div class="google-row"><label class="xref-row"><input type="radio" name="g-doc" value="${esc(d.id)}" ${i === 0 ? "checked" : ""}> <b>${esc(d.name || "Google Doc")}</b> sent ${esc(day(d.sent))}${d.fetched ? ` · brought back ${esc(day(d.fetched))}` : ""}</label>
        <span><button type="button" class="g-open" data-id="${esc(d.id)}">Open</button> <button type="button" class="g-off" data-id="${esc(d.id)}" title="prose forgets it; the Google Doc stays in your Drive">Take Off the List</button></span></div>`).join("")}</div>`;
    const pick = await openDialog({ title: "Bring Back from Google Docs", body: ownEnter(body), width: 640,
      buttons: [{ label: "Cancel", value: null }, { label: "Bring Back", value: (dlg) => (dlg.querySelector('[name="g-doc"]:checked') || {}).value || null, primary: true }],
      onOpen: (dlg, finish) => {
        for (const b of dlg.querySelectorAll(".g-open")) b.onclick = () => openPage(app, docLink(list.find((d) => d.id === b.dataset.id)));
        for (const b of dlg.querySelectorAll(".g-off")) b.onclick = () => { forgetSent(app.settings, b.dataset.id); app.markDirty(); shown.id = b.dataset.id; finish("list"); };
      } });
    if (pick === "list") continue;
    return pick ? list.find((d) => d.id === pick) : null;
  }
}

// Too big for Google to hand over: the Word file downloaded in the browser, then given to Combine here
async function byHand(app, doc, r) {
  for (;;) {
    const go = await openDialog({ title: "This one has to be downloaded by hand", width: 580,
      body: `<p>${esc(r.message)} You can still download it in your browser and combine it here:</p>
        <ol class="steps"><li><b>Download in Browser</b>, below${r.link ? "" : ": the Google Doc opens; there, File ▸ Download ▸ Microsoft Word (.docx)"}. The Word file goes to your Downloads folder.</li>
        <li><b>Choose the Downloaded File…</b>. prose compares it with the version you sent, so only your co-authors’ changes come in.</li></ol>
        <p class="note">Later, Review ▸ Combine… takes the same file: choose “Sent to Google Docs” when it asks which version it was made from.</p>`,
      buttons: [{ label: "Close", value: null }, { label: "Download in Browser", value: "open" }, { label: "Choose the Downloaded File…", value: "file", primary: true }] });
    if (go === "open") { openPage(app, r.link || docLink(doc)); continue; }
    if (go !== "file") return null;
    return app.combineFiles(null, { baseVid: doc.version });
  }
}

export async function bringBack(app, id = null) {
  if (!googleDocsOf(app.settings).length) {
    return message("Not in Google Docs yet", "Send it first (File ▸ Send to Google Docs), or use File ▸ Copy for Google Docs… and Review ▸ Combine… with the Word file you download from it.");
  }
  const doc = id ? googleDocsOf(app.settings).find((d) => d.id === id) : await whichOne(app);
  if (!doc || !(await ready(app))) return null;
  const docId = app.docId;
  let got;
  do {
    got = await follow(app, () => call("google_fetch_start", app.docId, doc.id), { label: "Bringing back from Google Docs", name: doc.name || "Google Docs" });
    if (!got || app.docId !== docId) return null;
    if (got.problem === "too_big_out") return byHand(app, doc, got);
    if (got.problem === "gone") {
      if (await openDialog({ title: "Couldn’t bring it back from Google Docs", body: `<p>${esc(got.message)}</p><p class="note">Taking it off prose’s list leaves Google Drive as it is.</p>`,
        buttons: [{ label: "Take Off the List", value: true }, { label: "OK", value: null, primary: true }] })) { forgetSent(app.settings, doc.id); app.markDirty(); }
      return null;
    }
  } while (got.problem && await sayProblem(app, "Couldn’t bring it back from Google Docs", got) === "again");
  if (got.problem) return null;
  const res = await app.combineFiles([got.path], { baseVid: doc.version, author: got.by || null });
  if (res && res.some((x) => !x.error)) { rememberFetched(app.settings, doc.id, got.modified); app.markDirty(); }
  return res;
}
