// What the Contents, the List of Figures and the List of Tables show in the text (nodeviews.js TocView
// draws them). (Browser-free: the tests import it.)

import { labelStyle, numberingStyle } from "./numbering.js";
import { headingNumbers } from "./headings.js";
import { entryUses } from "./indexentries.js";
import { leftOut, allLeftOut, printedText } from "./leaveout.js";
import { viewOf } from "./versionmarks.js";

export const TOC_TITLES = { contents: "Contents", figures: "List of Figures", tables: "List of Tables", abbreviations: "List of Abbreviations", index: "Index" };

// Which lists have something in them: {figures, tables, index}
function listsWithEntries(doc) {
  const has = { figures: false, tables: false };
  doc.descendants((n) => {
    if (leftOut(n)) return false;
    if (n.type.name === "figure") has.figures = true;
    else if (n.type.name === "table_figure") has.tables = true;
    return !(has.figures && has.tables) && !n.isTextblock;
  });
  has.index = entryUses(doc).length > 0;   // (a dissertation's index, as its contents list it: index.lua)
  return has;
}

// A Contents' or a list's entries: [{pos, level, num, text}]; numbered: headings are numbered; nums:
// computeNumbers'. As the pages have them: what's left out, or not in the version shown, isn't listed
export function tocEntries(source, kind, { numbered = false, nums = null } = {}) {
  const doc = viewOf(source);
  const gone = (n) => leftOut(n) || allLeftOut(n);
  const out = [];
  if (kind === "contents") {
    const hn = numbered ? headingNumbers(doc) : null;
    // (a dissertation's lists are in its contents, as the class has them, when they have
    // something in them)
    const has = numberingStyle.byChapter ? listsWithEntries(doc) : null;
    doc.descendants((n, pos) => {
      if (gone(n)) return false;
      if (has && n.type.name === "toc" && has[n.attrs.kind]) {
        out.push({ pos, level: 1, num: "", text: TOC_TITLES[n.attrs.kind] });
        return false;
      }
      if (n.type.name !== "heading") return !n.isTextblock;
      out.push({ pos, level: n.attrs.level, num: (hn && hn.get(pos)) || "", text: printedText(n) || "(empty heading)" });
      return false;
    });
  } else {
    const type = kind === "figures" ? "figure" : "table_figure";
    const label = kind === "figures" ? labelStyle.fig : "Table";
    doc.descendants((n, pos) => {
      if (gone(n)) return false;
      if (n.type.name !== type) return !n.isTextblock;
      const caption = printedText(n.firstChild).trim();
      const k = type === "figure" ? "fig" : "tbl";
      out.push({ pos, level: 1, num: `${label} ${(nums && nums[k] && nums[k].get(n.attrs.id)) || "?"}`, text: caption || "(no caption)" });
      return false;
    });
  }
  return out;
}
