// The status bar's parts drawn again in place (app.updateStatus): each part kept where the new one is
// the same kind of thing (its tag and its first class: "status-track", "status-words"…), its words and
// attributes brought up to date; only parts that are new or gone are added or taken away.
//
// The status bar is drawn again whenever any of its words change (the word count arriving, the page
// in view, a note). Drawn as new buttons, the one under the pointer left the window while its callout
// (labapp's button tips, tips.js) stayed shown: tips.js knew only the old button, so moving off it or
// clicking it no longer took the callout away (9 Dec 2026). Kept, the button under the pointer is the
// same one, and its callout goes as any other's does.
//
// tips.js holds a button's own tooltip back while its callout shows (its title emptied, the title kept
// in data-tip-title, data-tip-held set): a kept button's new title goes there, so it's given back when
// the pointer leaves. patch() answers whether the callout showing is now out of date: the button it
// was for gone, or what it says changed (its name, shortcut, description or title), so the app can
// take it away.

const TIP_ATTRS = ["title", "data-tip-name", "data-tip-keys", "data-tip-desc"];
const keyOf = (el) => `${el.tagName}.${el.classList[0] || ""}`;

// The attributes of `fresh` on `kept` (kept's tips.js holding left as it is)
function syncAttrs(kept, fresh) {
  const held = !!kept.dataset.tipHeld;
  let tipChanged = false;
  const tipOf = (el, name) => (held && el === kept && name === "title" ? (kept.dataset.tipTitle ?? "") : el.getAttribute(name));
  for (const name of TIP_ATTRS) if ((tipOf(kept, name) ?? null) !== (fresh.getAttribute(name) ?? null)) tipChanged = true;
  for (const a of [...kept.attributes]) {
    if (held && (a.name === "title" || a.name === "data-tip-held" || a.name === "data-tip-title")) continue;
    if (!fresh.hasAttribute(a.name)) kept.removeAttribute(a.name);
  }
  for (const a of [...fresh.attributes]) {
    if (held && a.name === "title") { kept.dataset.tipTitle = a.value; continue; }   // (given back when the pointer leaves)
    if (kept.getAttribute(a.name) !== a.value) kept.setAttribute(a.name, a.value);
  }
  return held && tipChanged;
}

// `parent`'s children made to be `html`'s, keeping each one of the same kind. {stale}: whether the
// callout showing (a button tips.js is holding) was for a part now gone or changed
export function patch(parent, html) {
  const doc = parent.ownerDocument;
  const tpl = doc.createElement("template");
  tpl.innerHTML = html;
  const pool = new Map();
  for (const el of parent.children) {
    const k = keyOf(el);
    if (!pool.has(k)) pool.set(k, []);
    pool.get(k).push(el);
  }
  let stale = false;
  const out = [...tpl.content.children].map((fresh) => {
    const kept = (pool.get(keyOf(fresh)) || []).shift();
    if (!kept) return fresh;
    if (syncAttrs(kept, fresh)) stale = true;
    if (kept.innerHTML !== fresh.innerHTML) kept.innerHTML = fresh.innerHTML;
    return kept;
  });
  // (in order: a kept part moved only when it isn't already where it goes)
  out.forEach((el, i) => { if (parent.children[i] !== el) parent.insertBefore(el, parent.children[i] || null); });
  const keep = new Set(out);
  for (const n of [...parent.childNodes]) {
    if (keep.has(n)) continue;
    if (n.nodeType === 1 && n.dataset.tipHeld) stale = true;   // (the callout's button gone)
    n.remove();
  }
  return { stale };
}
