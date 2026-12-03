// The colours of comments and of Find's matches in the text (View ▸ Comment Colour, View ▸ Search
// Colour; the View tab's Highlights). Matthew, 18 Nov 2026: "It is a bit hard to determine what is
// highlighted as a comment and what is highlighted using the search function": both were pale
// yellow (#fff1b8 and #fff2a8). Comments stay yellow, as in Google Docs; Find's matches are green,
// each with a thin outline so a match inside a comment still shows as one; either can be changed.
//
// Each colour, for a light page and a dark one: fill (a comment's words, a match), strong (the comment
// you're in, the match Find is on) and line (a comment's underline and its card's edge, a match's
// outline). The light ones keep black text easy to read (editor/tests/markcolours.test.mjs), and the
// dark ones Dark's light text on its dark page, 4.5:1 at least (tests/test_themes.py: 2 Dec 2026 the
// yellow, green and teal comment you're in and match Find is on were 3.6-4.4:1, now a little paler).

export const MARK_COLOURS = {
  yellow: { name: "Yellow", light: { fill: "#fff1b8", strong: "#ffd75e", line: "#f0c94d" },
    dark: { fill: "rgba(255, 214, 80, .28)", strong: "rgba(255, 200, 40, .42)", line: "#c9a227" } },
  green: { name: "Green", light: { fill: "#d6f5d2", strong: "#8ddc86", line: "#3b9d45" },
    dark: { fill: "rgba(96, 205, 110, .26)", strong: "rgba(80, 200, 100, .5)", line: "#57b863" } },
  blue: { name: "Blue", light: { fill: "#dceafe", strong: "#9cc8fd", line: "#3b7ff0" },
    dark: { fill: "rgba(96, 165, 250, .26)", strong: "rgba(96, 165, 250, .52)", line: "#6aa5ff" } },
  purple: { name: "Purple", light: { fill: "#ece3ff", strong: "#c8adff", line: "#8657e8" },
    dark: { fill: "rgba(167, 139, 250, .28)", strong: "rgba(167, 139, 250, .55)", line: "#a78bfa" } },
  pink: { name: "Pink", light: { fill: "#ffe1ec", strong: "#ffb0cb", line: "#e0588a" },
    dark: { fill: "rgba(244, 114, 182, .26)", strong: "rgba(244, 114, 182, .52)", line: "#f472b6" } },
  orange: { name: "Orange", light: { fill: "#ffe7cf", strong: "#ffbc77", line: "#e8842a" },
    dark: { fill: "rgba(251, 146, 60, .26)", strong: "rgba(251, 146, 60, .52)", line: "#fb923c" } },
  teal: { name: "Teal", light: { fill: "#d2f4f0", strong: "#84dfd5", line: "#119b90" },
    dark: { fill: "rgba(45, 212, 191, .24)", strong: "rgba(45, 212, 191, .46)", line: "#2dd4bf" } },
};

export const COMMENT_DEFAULT = "yellow";
export const FIND_DEFAULT = "green";

// A colour's key, or the default if it isn't one
export const markKey = (key, fallback) => (Object.hasOwn(MARK_COLOURS, key || "") ? key : fallback);

// The CSS variables for a comment colour and a search colour on a light or dark page
export function markVars(comment, find, dark = false) {
  const c = MARK_COLOURS[markKey(comment, COMMENT_DEFAULT)][dark ? "dark" : "light"];
  const f = MARK_COLOURS[markKey(find, FIND_DEFAULT)][dark ? "dark" : "light"];
  return { "--comment": c.fill, "--comment-active": c.strong, "--comment-line": c.line,
    "--find": f.fill, "--find-current": f.strong, "--find-line": f.line };
}

// The style sheet that puts them on: a light theme, a dark one (the comment boxes beside the page,
// and prose's own Dark's dark page), and the white page, which every theme but that one has (the
// paper's own colours there: app.css)
export function markCSS(comment, find) {
  const block = (sel, dark) => `${sel} {${Object.entries(markVars(comment, find, dark)).map(([k, v]) => ` ${k}: ${v};`).join("")} }`;
  return [block(":root", false), block(':root[data-theme="dark"]', true), block(':root[data-page="white"] .ProseMirror', false)].join("\n");
}
