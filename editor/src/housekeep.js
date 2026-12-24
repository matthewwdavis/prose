// Keep as Typed: house style (numbers under ten, ordinals, P values, units…) left as you typed it in
// one place (right-click ▸ Keep as Typed: a change it made put back, or one it would make left
// alone, by switching journals and Check for Submission too), or wherever a phrase of yours is
// (Format ▸ Phrases Kept as Typed…, for every document). The places are the document's
// (settings.houseKeep), the phrases yours (prefs.houseKeepPhrases).

import { houseChanges, planHouse, keepKey, blockText } from "./housestyle.js";
import { openDialog, esc, partToRead } from "./dialogs.js";
import { waits } from "./insession.js";
import { call } from "./rpc.js";

// What right-click offers at a position: {label, run}, or null
export function keepTypedAt(app, pos) {
  const state = app.view.state;
  // (a change house style made, still as it left it)
  const change = houseChanges(state).filter((c) => c.from <= pos && pos <= c.to).pop();
  if (change) return { label: `Keep as Typed (“${change.was.trim() || change.was}”)`, run: () => putBack(app, change) };
  // (one it would make there, on switching journals or from Check)
  const style = app.houseStyleNow();
  if (!style) return null;
  const $p = state.doc.resolve(pos);
  if (!$p.parent.inlineContent) return null;
  const start = $p.start();
  const fix = planHouse(state.doc, style, { from: start, to: $p.end() }).find((f) => f.from <= pos && pos <= Math.max(f.to, f.from + 1));
  if (!fix) return null;
  return { label: "Keep as Typed", run: () => remember(app, $p.parent, start, fix.from, fix.to) };
}

// A change put back as typed, and that place kept so
function putBack(app, change) {
  const state = app.view.state;
  const tr = state.tr.replace(change.from, change.to, change.slice);
  tr.setMeta("addToHistory", true);
  app.view.dispatch(tr);
  const st = app.view.state;
  const $p = st.doc.resolve(change.from);
  remember(app, $p.parent, $p.start(), change.from, change.from + change.slice.size);
}

function remember(app, block, start, from, to) {
  const { s } = blockText(block);
  const key = keepKey(s, from - start, to - start);
  const list = app.settings.houseKeep || [];
  if (app.offNow?.("settings")) return;   // (writing together: the document's settings are whoever started's)
  if (!list.includes(key)) app.settings.houseKeep = [...list, key];
  app.markDirty();
  app.flash("Kept as typed here: switching journals and Check for Submission leave it too (Format ▸ Phrases Kept as Typed… keeps a phrase everywhere)", 7000);
  app.view.focus();
}

// Format ▸ Phrases Kept as Typed…: one a line, for every document
export async function phrasesDialog(app) {
  const body = document.createElement("div");
  body.className = "keep-phrases";
  body.innerHTML = `<p class="note">House style leaves these as you typed them wherever they are, in every document: “Replicate 3”, “2 h”, “1st generation”. One a line.</p>
    <textarea rows="10" spellcheck="false">${esc((app.prefs.houseKeepPhrases || []).join("\n"))}</textarea>
    ${(app.settings.houseKeep || []).length ? `<label class="check"><input type="checkbox" class="keep-clear"> Forget the ${app.settings.houseKeep.length} place${app.settings.houseKeep.length === 1 ? "" : "s"} kept as typed in this document</label>` : ""}`;
  partToRead(body, ".keep-clear", waits(app, "settings"));
  const ok = await openDialog({ title: "Phrases Kept as Typed", body, width: 480, buttons: [{ label: "Cancel", value: false }, { label: "Save", value: true, primary: true }] });
  if (!ok) return null;
  const phrases = [...new Set(body.querySelector("textarea").value.split("\n").map((l) => l.trim()).filter(Boolean))];
  try { app.prefs = await call("prefs_set", { houseKeepPhrases: phrases }); } catch { app.prefs = { ...app.prefs, houseKeepPhrases: phrases }; }
  if (body.querySelector(".keep-clear")?.checked) { app.settings.houseKeep = []; app.markDirty(); }
  return phrases;
}
