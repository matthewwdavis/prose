// The self-test's checks for text colours: on the dark page every font colour and the automatic one
// read on the page, on comments, on Find's matches and on each highlight (darkink.js), as the window
// draws them; and text pasted from another program leaves its colours behind (paste.js), where a copy
// from prose keeps them. Run in the window by selftest.js; each makes its own document.

import { TextSelection } from "prosemirror-state";
import { schema } from "./schema.js";
import { HIGHLIGHTS, FONT_COLORS } from "./colors.js";
import { contrast } from "./darkink.js";

const N = schema.nodes, M = schema.marks;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const hex = (css) => `#${(css.match(/[\d.]+/g) || []).slice(0, 3).map((n) => Math.round(Number(n)).toString(16).padStart(2, "0")).join("")}`;

// Every font colour (and none) plain, in a comment, and on each highlight, a paragraph for each, the
// comment's words found by Find in the last
async function colourPage(app) {
  const v = app.view, id = "textcolours";
  app.dirty = false;
  await app.newDocument(true);
  const words = (marks) => [null, ...FONT_COLORS].map((c) => schema.text(c ? `${c[1]} ` : "Automatic ", c ? [...marks, M.color.create({ color: c[0] })] : marks));
  app.comments.threads[id] = { thread: [{ author: "Self-test", date: "", text: "Which shade?" }], resolved: false };
  const comment = M.comment.create({ id });
  const paras = [N.paragraph.create(null, [schema.text("Page: "), ...words([])]), N.paragraph.create(null, [schema.text("Comment: "), ...words([comment])]),
    ...HIGHLIGHTS.map(([name, label]) => N.paragraph.create(null, [schema.text(`${label}: `), ...words([M.highlight.create({ color: name })])]))];
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Leaf shades")), ...paras]));
  v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 1)));
  app.comments.render();
  await wait(100);
  return id;
}

export async function colourScene(app, dark) {
  await app.setTheme({ theme: dark ? "dark" : "light", pageWhite: false, accent: "blue", commentColour: null, findColour: null });
  await app.setView({ layout: "print", comments: true, markup: "all", navigation: false });
  await colourPage(app);
  await wait(500);
  app.scroller.scrollTop = 0;
}

// The colour behind an element's words: the nearest background that isn't see-through
function behind(el) {
  for (let e = el; e; e = e.parentElement) {
    const m = (getComputedStyle(e).backgroundColor.match(/[\d.]+/g) || []).map(Number);
    if (m.length === 3 || m[3] === 1) return hex(getComputedStyle(e).backgroundColor);
    if (m[3] > 0) return null;   // (part see-through: what's behind the words isn't one colour)
  }
  return "#ffffff";
}

export async function colourChecks(app, check) {
  const v = app.view;
  await check("Text colours on the dark page: every font colour and the automatic one read (4.5:1) on the page, in a comment, on all 15 highlights and on Find's matches, a colour picked now too; the light page shows them as chosen", async () => {
    const was = Object.fromEntries(["theme", "pageWhite", "accent", "commentColour", "findColour"].map((k) => [k, app.prefs[k] ?? null]));
    const r = {}, bad = [];
    let id = null;
    const measure = (where) => {
      let n = 0;
      const walk = document.createTreeWalker(v.dom, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const el = walk.currentNode.parentElement;
        if (!walk.currentNode.data.trim() || !el.closest("p") || el.closest("[contenteditable=false]")) continue;
        const ink = hex(getComputedStyle(el).color), back = behind(el);
        n++;
        if (!back || contrast(ink, back) < 4.45) bad.push(`${where}: ${walk.currentNode.data.trim()} ${ink} on ${back}`);   // (rounded to whole levels)
      }
      return n;
    };
    try {
      await app.setTheme({ theme: "dark", pageWhite: false, accent: "blue", commentColour: null, findColour: null });
      id = await colourPage(app);
      r.measured = measure("dark") > 180;
      // A colour from More Colors…, not in the page before: its shade is there at once
      const size = v.state.doc.lastChild.nodeSize, end = v.state.doc.content.size;
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, end - size + 1, end - 1)));
      app.applyFontColor("10204A");
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 1)));
      await wait(30);
      measure("picked");
      r.kept = !!v.dom.querySelector('.fc[data-fc="10204A"]') && v.state.doc.rangeHasMark(end - size + 1, end - 1, M.color);
      // Find's matches, over every background
      app.openFind(false);
      document.querySelector("#find-bar .find-q").value = "re";
      app.runSearch();
      await wait(200);
      r.found = v.dom.querySelectorAll(".find-match").length > 10;
      measure("find");
      app.closeFind();
      await app.setTheme({ theme: "light" });
      const red = v.dom.querySelector('mark.hl[data-hl="yellow"] .fc[data-fc="C00000"]');
      r.light = !!red && hex(getComputedStyle(red).color) === "#c00000";
    } finally {
      app.closeFind();
      if (id) delete app.comments.threads[id];
      await app.setTheme(was);
    }
    app.dirty = false;
    return (Object.values(r).every(Boolean) && !bad.length) || JSON.stringify({ ...r, count: bad.length, bad: bad.slice(0, 12) });
  });

  await check("Pasted from a dark window: the words take the Automatic colour and no highlight, wherever the source had them (runs, paragraphs, the page, <mark>); bold, italic, super- and subscripts and links stay; a copy from prose keeps its colours", async () => {
    app.dirty = false;
    await app.newDocument(true);
    const r = {};
    const paste = (html) => {
      v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Pasted")), N.paragraph.create()]));
      v.dispatch(v.state.tr.setSelection(TextSelection.atEnd(v.state.doc)));
      v.pasteHTML(html);
      const colours = [], of = {};
      v.state.doc.descendants((n) => {
        if (!n.isText) return true;
        for (const m of n.marks) { if (m.type === M.color || m.type === M.highlight) colours.push(`${n.text}: ${m.type.name} ${m.attrs.color}`); (of[m.type.name] ||= []).push(n.text); }
        return true;
      });
      return { colours, of, text: v.state.doc.textBetween(0, v.state.doc.content.size, "|") };
    };
    const plain = (name, html, more = () => true) => { const got = paste(html); r[name] = (got.text.includes("Leaves") && !got.colours.length && more(got.of)) || JSON.stringify(got); };
    // A dark web page, as WebKit and Chrome copy it: the page's colours on every run
    plain("web", '<meta charset="utf-8"><span style="caret-color: rgb(255, 255, 255); color: rgb(232, 230, 227); background-color: rgb(24, 26, 27); display: inline !important; float: none;">Leaves are <b style="color: rgb(255, 255, 255);">bold</b>, <i>italic</i>, CO<sub>2</sub>, m<sup>2</sup> and <a href="https://example.org" style="color: rgb(140, 180, 255);">linked</a></span>',
      (of) => of.strong?.[0] === "bold" && of.em?.[0] === "italic" && !!of.subscript && !!of.superscript && of.link?.[0] === "linked");
    // A code editor and a notes app: the colours on the wrapper, and on the page itself
    plain("wrapper", '<div style="color: #d4d4d4; background-color: #1e1e1e; font-family: Menlo;"><div><span style="color: #569cd6;">Leaves</span><span style="color: #d4d4d4;"> and shoots</span></div></div>');
    plain("page", '<html><body style="background: #202124; color: white"><p style="background:#202124;color:#fff">Leaves <font color="#ffffff">and</font> <mark>shoots</mark> <mark data-hl="green">grow</mark></p></body></html>');
    // Word and Google Docs in dark mode
    plain("word", '<html xmlns:o="urn:schemas-microsoft-com:office:office"><body><p class=MsoNormal><span style=\'color:white;mso-themecolor:background1;background:black;mso-highlight:black\'>Leaves </span><b><span style="color:#F2F2F2;background:yellow;mso-highlight:yellow">grow</span></b></p></body></html>',
      (of) => of.strong?.[0] === "grow");
    plain("docs", '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr"><span style="color:#ffffff;background-color:#1f1f1f;font-weight:700;">Leaves</span><span style="color:#ff0000;background-color:#ffff00;"> grow</span></p></b>',
      (of) => of.strong?.[0] === "Leaves");
    // prose's own copy: the colours as they were
    const own = schema.nodes.paragraph.create(null, [schema.text("Leaves "), schema.text("grow", [M.highlight.create({ color: "cyan" }), M.color.create({ color: "C00000" })])]);
    v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [N.title.create(null, schema.text("Own")), own]));
    const end = v.state.doc.content.size, { dom } = v.serializeForClipboard(TextSelection.create(v.state.doc, end - own.nodeSize + 1, end - 1).content());
    const back = paste(dom.innerHTML);
    r.own = JSON.stringify(back.colours) === JSON.stringify(["grow: highlight cyan", "grow: color C00000"]) || JSON.stringify(back);
    app.dirty = false;
    return Object.values(r).every((x) => x === true) || JSON.stringify(r);
  });
}
