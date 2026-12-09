// Copying to Word (Matthew, 22 Nov 2026: text pasted from prose into Word came out black, invisible
// on Word's dark page). prose's copy puts the selection on the clipboard as HTML; WebKit then
// "cleans" that HTML for other apps by writing every style it computes into it, the text's colour
// too (black: rgb(0, 0, 0)), and Word takes that as a colour chosen. So after each copy (and cut)
// prose hands its own HTML to the Mac's clipboard for other apps (app/maccopy.py), with no colour
// on text that has none, so it pastes as Word's Automatic colour; a colour chosen in prose (Home ▸
// Font Colour) stays. prose's own paste is untouched: WebKit keeps prose's copy for prose apart.
//
// The HTML for Word also shows what prose shows: a citation its text ("1", "(Smith et al., 2020)"),
// a cross-reference its label ("Fig. 2"), which the document's own HTML leaves to prose to fill in;
// a highlight as Word's own highlight (mso-highlight), which Word takes from no other HTML.
// Windows (WebView2) puts prose's HTML on the clipboard as it is, so there's nothing to do there.

import { call } from "./rpc.js";
import { HIGHLIGHT_HEX } from "./colors.js";

// Word's names for its highlight colours in HTML, by prose's (colors.js HIGHLIGHTS)
export const MSO_HIGHLIGHT = { yellow: "yellow", green: "lime", cyan: "aqua", magenta: "fuchsia", blue: "blue", red: "red",
  darkBlue: "navy", darkCyan: "teal", darkGreen: "green", darkMagenta: "purple", darkRed: "maroon", darkYellow: "olive",
  darkGray: "gray", lightGray: "silver", black: "black" };

// prose's clipboard HTML (a <div> of it: the serializer's) made ready for Word, in place: shown[i]
// is the i-th citation's or cross-reference's text as the page shows it ({text, sup}). Returns the
// HTML document for the clipboard
export function wordHTML(wrap, shown = []) {
  const doc = wrap.ownerDocument;
  let i = 0;
  for (const el of wrap.querySelectorAll(".citation, .xref")) {
    const s = shown[i++];
    if (!s || !s.text || el.textContent) continue;
    // (a citation in a form: its names on the line, its number raised, citeforms.js)
    if (s.html) el.innerHTML = s.html;
    else if (s.sup) {
      const sup = doc.createElement("sup");
      sup.textContent = s.text;
      el.replaceChildren(sup);
    } else el.textContent = s.text;
  }
  for (const mark of wrap.querySelectorAll("mark[data-hl]")) {
    const span = doc.createElement("span");
    const name = MSO_HIGHLIGHT[mark.dataset.hl] ? mark.dataset.hl : "yellow";
    span.setAttribute("style", `background:#${HIGHLIGHT_HEX[name] || "FFFF00"};mso-highlight:${MSO_HIGHLIGHT[name]}`);
    while (mark.firstChild) span.appendChild(mark.firstChild);
    mark.removeAttribute("style");
    mark.appendChild(span);
  }
  return `<html><head><meta charset="utf-8"></head><body><!--StartFragment-->${wrap.innerHTML}<!--EndFragment--></body></html>`;
}

// What the page shows for each citation and cross-reference in the selection, in order
export function shownAtoms(view, from, to) {
  const out = [];
  view.state.doc.nodesBetween(from, to, (n, pos) => {
    const t = n.type.name;
    if (t !== "citation" && t !== "xref") return true;
    const dom = view.nodeDOM(pos);
    const text = dom ? dom.textContent.trim() : "";
    // (a citation read as words, author and year or a form's names: on the line, as the page shows it)
    const words = !!dom && dom.classList && (dom.classList.contains("cite-ay") || dom.classList.contains("cite-words"));
    if (words) { out.push({ text, sup: false, html: dom.classList.contains("cite-words") ? dom.innerHTML : null }); return false; }
    out.push({ text, sup: !!dom && (dom.nodeName === "SUP" || (dom.querySelector && !!dom.querySelector("sup")) || getComputedStyle(dom).verticalAlign === "super") });
    return false;
  });
  return out;
}

// The editor's copy and cut (handleDOMEvents: ProseMirror's own copy goes ahead, untouched): once
// it has put the selection on the clipboard, the HTML for other apps is replaced by Word's
export function copiedForWord(view, event, isMac) {
  const sel = view.state.selection;
  if (!isMac || sel.empty || !event.clipboardData) return false;
  try {
    const { dom, text } = view.serializeForClipboard(sel.content());
    const html = wordHTML(dom, shownAtoms(view, sel.from, sel.to));
    // (after the event: WebKit writes the clipboard when the copy's handlers are done)
    setTimeout(() => call("copied_for_word", html, text).catch(() => {}), 0);
  } catch { /* the copy goes ahead as WebKit makes it */ }
  return false;
}
