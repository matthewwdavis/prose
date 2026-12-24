// Small dialogs in the window (the web view's own alert/confirm can't be styled or named).

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// A dialog with a body and buttons; resolves with the chosen button's value (null if dismissed).
// validate(value, dlg): for the primary button, a message to show instead of closing (or null)
export function openDialog({ title, body, buttons = [{ label: "OK", value: true, primary: true }], width = 460, onOpen, validate }) {
  const why = only;
  if (why) buttons = [{ label: "Close", value: null, primary: true }];
  return new Promise((resolve) => {
    const dlg = document.createElement("dialog");
    dlg.className = "prose-dialog";
    dlg.style.width = `${width}px`;
    dlg.innerHTML = `<h2>${esc(title)}</h2><div class="dialog-body"></div><p class="dialog-error" hidden></p><div class="dialog-buttons"></div>`;
    const bodyEl = dlg.querySelector(".dialog-body");
    if (typeof body === "string") bodyEl.innerHTML = body;
    else if (body) bodyEl.appendChild(body);
    const btns = dlg.querySelector(".dialog-buttons");
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      dlg.close();
      dlg.remove();
      resolve(value);
    };
    let checking = false;
    const choose = async (b) => {
      const value = typeof b.value === "function" ? b.value(dlg) : b.value;
      if (validate && b.primary) {
        if (checking) return;
        checking = true;
        let problem = null;
        try { problem = await validate(value, dlg); } finally { checking = false; }
        if (problem) {
          const err = dlg.querySelector(".dialog-error");
          err.textContent = problem;
          err.hidden = false;
          return;
        }
      }
      finish(value);
    };
    for (const b of buttons) {
      const el = document.createElement("button");
      el.textContent = b.label;
      if (b.primary) el.className = "primary";
      el.onclick = () => choose(b);
      btns.appendChild(el);
    }
    dlg.addEventListener("cancel", (e) => { e.preventDefault(); finish(null); });
    dlg.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey && e.target.tagName !== "TEXTAREA" && !e.target.closest("math-field")) {
        const primary = buttons.find((b) => b.primary);
        if (primary) { e.preventDefault(); choose(primary); }
      }
    });
    document.body.appendChild(dlg);
    dlg.showModal();
    if (why) toRead(dlg, bodyEl, why);
    if (onOpen) onOpen(dlg, finish);
    else {
      const first = dlg.querySelector("input, textarea, select, math-field");
      if (first) first.focus();
    }
  });
}

// The dialogs `run` opens are to read only, with why in a line at their top (while writing together, the document's
// settings, for whoever didn't start it: insession.js): nothing in them can be changed, and Close is their one button
let only = null;
export async function showOnly(why, run) {
  if (only) return run();
  only = why;
  try { return await run(); } finally { only = null; }
}
export const showingOnly = () => only !== null;
function toRead(dlg, body, why) {
  const p = document.createElement("p");
  p.className = "dialog-reads";
  p.textContent = why;
  body.before(p);
  const lock = () => {
    // (its tabs and folded parts still open)
    for (const el of body.querySelectorAll("input, select, textarea, button:not([role=tab]):not([data-tab])")) if (!el.disabled) el.disabled = true;
    for (const el of body.querySelectorAll("[contenteditable=true]")) el.setAttribute("contenteditable", "false");
    for (const el of body.querySelectorAll("math-field")) el.readOnly = true;
  };
  lock();
  setTimeout(lock, 0);
  new MutationObserver(lock).observe(body, { childList: true, subtree: true });
  dlg.querySelector(".dialog-buttons button")?.focus();
}

/** Part of a dialog's body to read only, with why under it (why null: nothing done). */
export function partToRead(body, what, why) {
  if (!why) return;
  const els = [...body.querySelectorAll(what)];
  for (const el of els) el.disabled = true;
  if (els.length) els[els.length - 1].closest("label, table, .ex-list, p, div").insertAdjacentHTML("afterend", `<p class="dialog-reads">${esc(why)}</p>`);
}

export function message(title, text, label = "OK") {
  return openDialog({ title, body: `<p>${esc(text)}</p>`, buttons: [{ label, value: true, primary: true }] });
}

// Save changes first? "save" | "discard" | null (cancel)
export function askSave(name) {
  return openDialog({
    title: `Save the changes to “${name}”?`,
    body: "<p>Your changes will be lost if you don't save them.</p>",
    buttons: [{ label: "Don't Save", value: "discard" }, { label: "Cancel", value: null }, { label: "Save", value: "save", primary: true }],
  });
}

export function ask(title, label, value = "", placeholder = "") {
  return openDialog({
    title,
    body: `<label class="field">${esc(label)}<input type="text" value="${esc(value)}" placeholder="${esc(placeholder)}"></label>`,
    buttons: [{ label: "Cancel", value: null }, { label: "OK", value: (d) => d.querySelector("input").value, primary: true }],
  });
}

export { esc };
