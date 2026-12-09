// A block's Copy button and its small menu (the author block's and the CRediT block's): each choice
// puts its text on the clipboard twice, as HTML (superscripts and paragraphs kept, for a word
// processor or a web form that takes formatting) and as plain text (for a plain box), then says
// so briefly beside the button.
//
// The clipboard: by prose itself on the Mac (api.copy_text, as Help ▸ Cite prose copies: WebKit's
// own copy would need a click it counts as the page's, and writes its colours into the HTML); else
// the page's copy event with both kinds set (Windows' WebView2, Linux's Qt), else plain text only.

// (prose's own copy, api.copy_text: set by the app, so this file stays browser-free for the tests)
let nativeCopy = null;
export const setNativeCopy = (fn) => { nativeCopy = fn; };

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// HTML and plain text onto the clipboard; true when done
export async function copyRich(text, html) {
  const doc = html ? `<html><head><meta charset="utf-8"></head><body><!--StartFragment-->${html}<!--EndFragment--></body></html>` : null;
  try {
    if (nativeCopy && (await nativeCopy(text, doc))) return true;
  } catch { /* the page's own way, below */ }
  // (the page's copy event, with both kinds: needs the click this runs in)
  let done = false;
  const onCopy = (e) => {
    if (!e.clipboardData) return;
    e.clipboardData.setData("text/plain", text);
    if (html) e.clipboardData.setData("text/html", doc);
    e.preventDefault();
    done = true;
  };
  document.addEventListener("copy", onCopy, true);
  try { document.execCommand("copy"); } catch { done = false; }
  document.removeEventListener("copy", onCopy, true);
  if (done) return true;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* nothing more to try */ }
  return false;
}

// The Copy button's HTML, for a block's view (data-tip-*: its callout, labapp tips.js)
export function copyButtonHTML(desc) {
  return `<button type="button" class="block-copy" data-tip-name="Copy" data-tip-desc="${esc(desc)}" aria-label="Copy" aria-haspopup="menu">Copy ▾</button>`;
}

// The menu under the button: items [{key, label, desc}], pick(key) -> {text, html} (or null: nothing to
// copy). Says "Copied: …" (or why not) beside the button for a moment.
export function openCopyMenu(button, items, pick, { flash = null } = {}) {
  document.querySelectorAll(".block-copy-menu").forEach((m) => m.remove());
  const menu = document.createElement("div");
  menu.className = "block-copy-menu";
  menu.setAttribute("role", "menu");
  menu.innerHTML = items.map((it) => `<button type="button" role="menuitem" data-key="${esc(it.key)}" data-tip-name="${esc(it.label)}" data-tip-desc="${esc(it.desc || "")}">${esc(it.label)}</button>`).join("");
  document.body.appendChild(menu);
  const r = button.getBoundingClientRect();
  menu.style.top = `${Math.round(r.bottom + 4)}px`;
  menu.style.left = `${Math.round(Math.max(8, Math.min(r.right - menu.offsetWidth, window.innerWidth - menu.offsetWidth - 8)))}px`;
  const close = () => { menu.remove(); document.removeEventListener("mousedown", away, true); document.removeEventListener("keydown", key, true); };
  const away = (e) => { if (!menu.contains(e.target) && e.target !== button) close(); };
  const key = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); button.focus(); } };
  document.addEventListener("mousedown", away, true);
  document.addEventListener("keydown", key, true);
  menu.addEventListener("mousedown", (e) => e.preventDefault());
  menu.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-key]");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    close();
    const it = items.find((x) => x.key === b.dataset.key);
    const got = pick(b.dataset.key);
    if (!got || !got.text) { said(button, "Nothing to copy yet"); return; }
    const ok = await copyRich(got.text, got.html);
    said(button, ok ? "Copied" : "Couldn’t copy");
    if (flash) flash(ok ? `Copied: ${it ? it.label.toLowerCase() : "the text"}` : "Couldn’t put it on the clipboard");
  });
  const first = menu.querySelector("button");
  if (first) first.focus({ preventScroll: true });
  return menu;
}

// "Copied" in place of the button's label for a moment
function said(button, text) {
  const was = button.dataset.label || button.textContent;
  button.dataset.label = was;
  button.textContent = text;
  button.classList.add("said");
  clearTimeout(button._said);
  button._said = setTimeout(() => { button.textContent = was; button.classList.remove("said"); }, 1600);
}
