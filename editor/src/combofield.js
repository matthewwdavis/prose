// A field to type any value in, with ▾ for every choice: labapp's zoom box as a combo box (shared
// with mosaic's text size and font). It replaces the <input list> with a <datalist> the dialogs had:
// WebKit listed only the choices matching what the field held, so once one was set its list came up
// with that one or none. Typed values are set on Enter, Tab or a click elsewhere; Escape puts the
// one there was back; ▾ always lists every choice, the one there ticked. With filter, typing
// narrows the list to the choices with what's typed in them (the fonts).
//
// In a dialog it keeps the dialog's keys: Enter on a line lit in the list chooses it and the
// dialog stays open, else Enter sets what's typed and goes on to the dialog's own button; Escape
// with nothing changed and the list shut closes the dialog, as it did.
//
//   comboField({ value, choices, filter, same, name, className, label, title, choicesTip, onSet })
//     value: what it holds to start; choices: the values (or a function giving them as the list
//     opens); same(a, b): two values the same (sameFont for fonts: any case); name and className:
//     the field's (a form reads it by them); onSet(v): a value set (typed or chosen). Returns {el (to put in the page), field, box, value(), setValue(v)}

import { makeComboBox, fontChoices, sameFont } from "../../prose/_labapp/web/zoombox.js";

export { fontChoices, sameFont };

export function comboField({ value = "", choices = [], filter = false, same, name = "", className = "", label = "", title = "", choicesTip = "Choices", onSet = () => {} } = {}) {
  let now = value || null;
  const list = () => (typeof choices === "function" ? choices() : choices) || [];
  const box = makeComboBox(document, {
    get: () => now,
    set: (v) => { now = v; box.field.value = v; onSet(v); },
    parse: (text) => String(text ?? "").trim() || null,
    entries: () => list().map((v) => ({ value: v })),
    format: (v) => v ?? "", filter, label, title: title || label, choicesTip, ...(same ? { same } : {}),
  });
  const { el, field } = box;
  el.classList.add("combo-field");
  field.inputMode = "text";
  if (name) field.name = name;
  if (className) field.classList.add(...className.split(/\s+/).filter(Boolean));
  field.dataset.noSymbols = "";   // (typed codes and held keys' symbols: the document's, not a field's)
  // (the dialog's keys: looked at before the box takes them, and after)
  let chose = false;
  el.addEventListener("keydown", (e) => {
    chose = false;
    if (e.target !== field) return;
    if (e.key === "Enter") chose = !!box.listEl()?.querySelector(".labapp-zoombox-item.lit");
    // (nothing to put back and no list to close: the dialog's, which closes)
    else if (e.key === "Escape" && !box.listEl() && field.value === (now ?? "")) e.stopPropagation();
  }, true);
  el.addEventListener("keydown", (e) => { if (chose) { chose = false; e.stopPropagation(); } });
  return { el, field, box, value: () => now, setValue: (v) => { now = v || null; box.show(); } };
}
