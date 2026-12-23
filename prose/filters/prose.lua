--[[
prose.lua: prose's one pandoc filter, for Typst (the pages on screen, and PDF), LaTeX (journals)
and Word (.docx).

  1. Numbers figures, tables and equations in document order, and resolves @fig-x, @tbl-x and
     @eq-x references: native references in Typst and LaTeX, fixed text in Word.
  2. Places figures at their true size, centred, allowed to run into the margins.
  3. Tracked changes: Typst and LaTeX show the text as if every change were accepted; Word keeps
     them as tracked changes. Comment markers are kept only for Word.
  4. Page breaks and landscape pages.
]]

local is_word = FORMAT:match("docx") ~= nil
local is_typst = FORMAT:match("typst") ~= nil
local is_latex = FORMAT:match("latex") ~= nil

-- Caption and reference labels (Nature style). sfig, stbl, seq, sdata, snote: the Supplementary
-- Information's figures, tables, equations, data files and notes (named as the journal names them:
-- prose-supp); sec: a heading
local LABEL = {
  fig = "Fig.", tbl = "Table", eq = "equation",
  sfig = "Supplementary Fig.", stbl = "Supplementary Table", seq = "equation", sdata = "Supplementary Data",
  snote = "Supplementary Note", sec = "Section",
}

local numbers = {}
local present = {}   -- the items in this document (a part exported alone refers to the other's by number)
local kinds = {}     -- an item's kind as the editor numbered it ("efig": one of Nature's Extended Data figures; a
                     -- figure or table under a supplementary heading, or set so, "sfig", "stbl", "efig", "etbl"
                     -- whatever its id: editor/src/numbering.js PARTS)
local headings = {}  -- a heading's text and whether it's a dissertation's chapter, by id
local pages = {}     -- a heading's page on prose's pages (prose-numbers' "sec:2.3|5"), for Word
local last_numbers = {}   -- the number each referenced item last had ("fig:2", prose-xref-numbers): for one that's gone
local there_then = {}     -- for one deleted in prose, the items there then (prose-xref-gone): never what it stands for
local part = nil     -- "main" or "supplement": a part of the document exported alone (prose-part)
local linerefs = false   -- markers where each passage a response refers to starts and ends (prose-linerefs)
local markup = false     -- tracked changes shown, not accepted: a copy with the changes shown (prose-markup)

-- How the journal names supplementary items (prose-supp, from the editor: editor/src/supplement.js),
-- Nature's until it says: {one = {before, after}, many = {...}, s = numbers written S3, legend = {...}}
local SUPP = {
  fig = { one = { "Supplementary Fig. ", "" }, many = { "Supplementary Figs. ", "" }, s = false, legend = { "Supplementary Figure ", "" } },
  tbl = { one = { "Supplementary Table ", "" }, many = { "Supplementary Tables ", "" }, s = false, legend = { "Supplementary Table ", "" } },
  eq = { one = { "equation (", ")" }, many = { "equations (", ")" }, s = true, legend = { "", "" } },
  data = { one = { "Supplementary Data ", "" }, many = { "Supplementary Data ", "" }, s = false, legend = { "Supplementary Data ", "" } },
  note = { one = { "Supplementary Note ", "" }, many = { "Supplementary Notes ", "" }, s = false, legend = { "Supplementary Note ", "" } },
  extended = { one = { "Extended Data Fig. ", "" }, many = { "Extended Data Figs. ", "" }, s = false, legend = { "Extended Data Fig. ", "" } },
  extended_tbl = { one = { "Extended Data Table ", "" }, many = { "Extended Data Tables ", "" }, s = false, legend = { "Extended Data Table ", "" } },
}
local SUPP_TITLE = "Supplementary Information"
local SUPP_COVER = nil   -- (a journal's own words before the title on the supplement's cover: PNAS's "Supporting Information for")
local SUPP_KEY = { sfig = "fig", efig = "extended", stbl = "tbl", etbl = "extended_tbl", seq = "eq", sdata = "data", snote = "note" }
local doc_title, doc_authors = nil, nil   -- (for the supplement's own title)
-- Word's highlight colours (editor/src/colors.js), and whether LaTeX's output used a colour
local HIGHLIGHT_HEX = { yellow = "FFFF00", green = "00FF00", cyan = "00FFFF", magenta = "FF00FF", blue = "0000FF", red = "FF0000",
  darkBlue = "000080", darkCyan = "008080", darkGreen = "008000", darkMagenta = "800080", darkRed = "800000",
  darkYellow = "808000", darkGray = "808080", lightGray = "C0C0C0", black = "000000" }
local uses_color = false
local uses_etbl = false   -- (an Extended Data table was written: Typst's rule for it, so it runs on to the next page)
local thesis = false        -- a dissertation (prose-thesis): numbered by chapter, its front matter arranged
local is_back_matter        -- (defined below, with numbered headings)

-- A chapter starts at each numbered level-1 heading (not front or back matter)
local function is_chapter(b)
  return b.t == "Header" and b.level == 1 and not b.classes:includes("unnumbered") and not is_back_matter(b)
end
local caption_bar = false   -- Nature's "Fig. 1 |"; other journals end the number with a full stop
-- A legend in the journal's way (prose/journals.py LEGENDS, from journal_meta): what follows its
-- number (" |", "." or nothing), and its title (its first sentence, marked by the editor with a
-- Span.prose-legend-title) bold or not, run in or on a line of its own
local legend_sep = "."
local legend_title_bold = true
local legend_title_line = false
-- A table's caption, measured apart in the journal's typeset articles (LEGENDS "table"): its own
-- separator and its title's weight and line
local table_sep, table_title_bold, table_title_line = ".", true, false
-- Each panel's description on a line of its own within the legend (Cell, Molecular Plant, The Plant
-- Journal): the editor marks where each panel starts (an empty Span.prose-panel, export only)
local panel_newline = false
local legend_titles = {}   -- a figure's or table's title, by id: LaTeX's short caption (\caption[title]{…})
-- A figure's or table's legend label set by hand (own-label, editor/src/legendlabels.js), by id: printed
-- in place of the journal's label and what follows it ("Fig. 1 |"), "" none. Its number is counted all
-- the same, so the others' stay as they are, and references to it say the journal's
local own_labels = {}
local xref_bold = false     -- references to figures in bold (a house template's habit)
local repeat_figures = false   -- figures again together under "Figures" at the end (PDF and LaTeX)
-- Two columns (prose-columns, from pandoc_io.columns_spec: the in-house bioRxiv template): the
-- layout, and which figures and tables are in the two-column part (section 9 below)
local COLS = nil
-- Figures no bigger than the page's text area (prose-fig-fit, "width height" in mm: bioRxiv's 177.8 x
-- 241.3): one bigger, such as a 180 mm figure, is printed scaled down to fit, in every format
local FIG_FIT = nil

-- The kind of an id ("fig", "tbl", ...), or nil when it isn't a cross-reference id
local function kind(id)
  local k = id and id:match("^(%a+)%-")
  if k and LABEL[k] then return k end
  return nil
end

-- 1. Number every labelled item in document order: as the editor numbered them (prose-numbers, the
-- whole document's), else counted here
local function collect(doc)
  for id, v in pairs(doc.meta["prose-xref-numbers"] or {}) do last_numbers[id] = pandoc.utils.stringify(v) end
  for id, list in pairs(doc.meta["prose-xref-gone"] or {}) do
    local set = {}
    if type(list) == "table" then for _, x in ipairs(list) do set[pandoc.utils.stringify(x)] = true end end
    there_then[id] = set
  end
  local given = doc.meta["prose-numbers"]
  if given then
    for id, v in pairs(given) do
      local k, n = pandoc.utils.stringify(v):match("^(%a+):(.*)$")
      if k then
        kinds[id] = k
        local num, pg = n:match("^(.-)|(.*)$")
        if num then n = num; if pg ~= "" then pages[id] = pg end end
        if n ~= "" then numbers[id] = n end
      end
    end
  end
  local counters = {}
  local chapter = 0
  local function bump(id)
    local k = kind(id)
    if not k then return end
    present[id] = true
    if not numbers[id] and k ~= "sec" and not given then
      counters[k] = (counters[k] or 0) + 1
      numbers[id] = (thesis and (k == "fig" or k == "tbl" or k == "eq")) and (chapter .. "." .. counters[k]) or counters[k]
    end
  end
  doc:walk({
    traverse = "topdown",
    Header = function(h)
      if thesis and is_chapter(h) then chapter = chapter + 1; counters = {} end
      if h.identifier ~= "" then
        present[h.identifier] = true
        headings[h.identifier] = { text = pandoc.utils.stringify(h.content), chapter = thesis and is_chapter(h) }
      end
    end,
    Figure = function(f)
      bump(f.identifier)
      f:walk({ Image = function(i) if i.attributes["own-label"] and f.identifier ~= "" then own_labels[f.identifier] = i.attributes["own-label"] end end })
    end,
    Div = function(d)
      bump(d.identifier)
      if d.attributes["own-label"] and d.identifier ~= "" then own_labels[d.identifier] = d.attributes["own-label"] end
    end,
    Table = function(t)
      bump(t.identifier)
      if t.attributes["own-label"] and t.identifier ~= "" then own_labels[t.identifier] = t.attributes["own-label"] end
    end,
    Span = function(s) bump(s.identifier) end,
  })
end

-- An item's kind as numbered: the editor's (prose-numbers), else its id's
local function item_kind(id)
  return kinds[id] or kind(id)
end

-- A supplementary item's words: its key (fig, extended, tbl, extended_tbl, eq, data, note) or nil
local function supp_key(id)
  return SUPP_KEY[item_kind(id) or ""]
end

-- Whether an item is a table, whatever part it's numbered in
local function is_table_kind(k)
  return k == "tbl" or k == "stbl" or k == "etbl"
end

-- Its number as the journal writes it (S3 or 3)
local NO_SPEC = { one = { "", "" }, many = { "", "" }, s = false, legend = { "", "" } }
local function supp_num(key, n)
  return ((SUPP[key] and SUPP[key].s) and "S" or "") .. tostring(n)
end

-- As the text names it: form "label" (Supplementary Fig. 3, fig. S3, S3 Fig), "plural" (the first of
-- several) or "number" (S3); non-breaking spaces between the words and the number
local function supp_text(key, n, form)
  local spec = SUPP[key] or NO_SPEC
  local num = supp_num(key, n)
  if key == "eq" then
    if form == "number" then return "(" .. num .. ")" end
    return (form == "plural" and "equations" or "equation") .. "\u{00A0}(" .. num .. ")"
  end
  if form == "number" then return num end
  local pair = form == "plural" and spec.many or spec.one
  if form == "plural" and pair[2] ~= "" then return num end
  return (pair[1]:gsub(" $", "\u{00A0}")) .. num .. (pair[2]:gsub("^ ", "\u{00A0}"))
end

-- Its legend's label (Supplementary Figure 3, Fig. S3, S3 Fig): {before (the figure's supplement in
-- Typst), the number and after}
local function supp_legend(key, n)
  local spec = SUPP[key] or NO_SPEC
  local l = spec.legend or spec.one
  return (l[1]:gsub("%s+$", "")), supp_num(key, n) .. l[2]
end

-- A figure's or table's label as its legend names it, in its part's words ("Extended Data Fig. 1",
-- "Supplementary Figure 2", "Fig. S3", "S1 Table"), else the main text's (main: "Figure", "Table"),
-- without the separator after it; space: between the words and the number
local function part_label(id, main, space)
  local sk = supp_key(id)
  if sk and numbers[id] then
    local before, num = supp_legend(sk, numbers[id])
    return (before ~= "" and (before .. space) or "") .. num
  end
  return main .. space .. (numbers[id] and tostring(numbers[id]) or "")
end

local function write_inner(blocks, fmt)
  local s = pandoc.write(pandoc.Pandoc(blocks), fmt)
  return (s:gsub("%s+$", ""))
end

-- Citations in what this filter writes as Typst or LaTeX of its own (a figure's legend, a floating
-- or supplementary table, a data file's legend). Pandoc's citeproc (or LaTeX's natbib) formats the
-- citations after this filter, and never sees inside such text: each citation is held back while the
-- text is written, a stand-in word in its place (hold_cites), and put back as itself once everything
-- is set (release_cites), the written text round it. So citeproc numbers a legend's citations where
-- the legend stands in the document, in reading order with the text's, as it does a Word legend's
-- (Word's are the document's own captions), and LaTeX's \cite in a caption counts there too.
local held_cites = {}
local HELD = "PROSECITE%dZ"
local function citation_el(el)
  if el.t == "Cite" then return true end
  if el.t == "Span" and el.classes:includes("cite-author") then   -- (author only: citeforms.lua)
    for _, x in ipairs(el.content) do if x.t == "Cite" then return true end end
  end
  return false
end
local function hold_cites(blocks)
  return pandoc.Blocks(blocks):walk({ traverse = "topdown", Inlines = function(list)
    local out, changed = pandoc.Inlines({}), false
    for _, el in ipairs(list) do
      if citation_el(el) then
        -- (with the space before it: citeproc takes that away before a superscript number)
        local group = pandoc.Inlines({ el })
        if #out > 0 and (out[#out].t == "Space" or out[#out].t == "SoftBreak") then group:insert(1, out:remove(#out)) end
        held_cites[#held_cites + 1] = group
        out:insert(pandoc.Str(HELD:format(#held_cites)))
        changed = true
      else
        out:insert(el)
      end
    end
    if changed then return out end
  end })
end
local function with_cites(text, fmt)
  if not text:find("PROSECITE%d+Z") then return nil end
  local out, at = pandoc.Inlines({}), 1
  for s, n, e in text:gmatch("()PROSECITE(%d+)Z()") do
    if s > at then out:insert(pandoc.RawInline(fmt, text:sub(at, s - 1))) end
    out:extend(held_cites[tonumber(n)])
    at = e
  end
  if at <= #text then out:insert(pandoc.RawInline(fmt, text:sub(at))) end
  return out
end
-- A table written as Typst of its own, its citations held: its caption's first, as a Word or LaTeX
-- table reads (its caption above its rows); the text written and the first held citation's number
local function held_table(b)
  local from = #held_cites + 1
  local t = b:clone()
  t.caption = { long = hold_cites(t.caption.long), short = t.caption.short }
  return write_inner(hold_cites({ t }), "typst"), from
end
-- Where the written text has them in another order (Typst's table has its caption after its rows,
-- and a floating one is written twice), the citations held since from, cited first unseen
-- (citeforms.lua's prose-cf-hide, taken out after citeproc), so they're numbered in reading order
local function unseen_cites(text, from)
  if from > #held_cites then return nil end
  local want = from
  for n in text:gmatch("PROSECITE(%d+)Z") do
    if tonumber(n) ~= want then want = -1; break end
    want = want + 1
  end
  if want == #held_cites + 1 then return nil end
  local inl = pandoc.Inlines({})
  for i = from, #held_cites do
    for _, el in ipairs(held_cites[i]) do if citation_el(el) then inl:insert(el) end end
  end
  return pandoc.Plain({ pandoc.Span(inl, pandoc.Attr("", { "prose-cf-hide" })) })
end
local function release_cites(doc)
  if #held_cites == 0 then return doc end
  return doc:walk({
    RawBlock = function(b) local inl = with_cites(b.text, b.format); return inl and pandoc.Plain(inl) or nil end,
    RawInline = function(r) return with_cites(r.text, r.format) end,
  })
end

-- A label's plural: Fig. → Figs., Fig → Figs, Figure → Figures
local function plural_of(label)
  if label:sub(-1) == "." then return label:sub(1, -2) .. "s." end
  return label .. "s"
end

-- How the text names a figure: the journal's own forms (prose-ref-label, prose-ref-plural), which
-- can differ from its legends' label (MBE's legends say Figure, its text Fig.)
-- start, outside: spelled out at a sentence's start (Nature's "Figure 4c illustrates") or outside
-- parentheses (Genome Research's "Figure 2", against "(Fig. 2C)"); place: where a reference stands
local REF = { fig = nil, figs = nil, start = nil, starts = nil, outside = nil, outsides = nil }
local function ref_label(k, form, place)
  local plural = form == "plural"
  if k == "fig" and REF.fig then
    if place and place.start and REF.start then return plural and REF.starts or REF.start end
    if place and place.depth == 0 and REF.outside then return plural and REF.outsides or REF.outside end
    return plural and (REF.figs or plural_of(REF.fig)) or REF.fig
  end
  return plural and plural_of(LABEL[k]) or LABEL[k]
end

-- A reference's form (editor/src/figrefs.js makes them from what's typed): "label" (Fig. 2), "plural"
-- (Figs. 2, the first of several) or "number" (3, a later one: "Figs. 2 and 3")
local function text_ref(id, form, place)
  local k, n = kind(id), numbers[id]
  -- A heading: a dissertation's chapter, a numbered section, else its text
  if k == "sec" then
    local h = headings[id] or {}
    if form == "text" then return h.text or "??" end
    if form == "number" then return n or h.text or "??" end
    if n and h.chapter then return "Chapter\u{00A0}" .. n end
    if n then return "Section\u{00A0}" .. n end
    return h.text or "??"
  end
  local sk = supp_key(id)
  -- (a note the journal doesn't number, or a heading in the supplement that isn't a note: named by its heading)
  if sk == "note" and (not SUPP.note or not n) then return (headings[id] or {}).text or "??" end
  if not n then return "??" end
  if sk then return supp_text(sk, n, form) end
  if k == "eq" then
    if form == "number" then return "(" .. n .. ")" end
    return (form == "plural" and "equations" or "equation") .. " (" .. n .. ")"
  end
  if form == "number" then return tostring(n) end
  return ref_label(k, form, place) .. "\u{00A0}" .. n
end

-- The item a reference stands for: its own; its item gone (a placeholder figure deleted and the real
-- one put in as a new figure), the one that has the number it had, never one that was there when it
-- was deleted (renumbered into its number: ??) (editor/src/numbering.js standingTarget)
-- (what an item is, whatever part it's numbered in; and its kind as remembered: an Extended Data
-- figure in the Supplementary Information as its id says, sfig, as the editor's numbering.js memKind)
local BASE = { fig = "fig", sfig = "fig", efig = "fig", tbl = "tbl", stbl = "tbl", etbl = "tbl", eq = "eq", seq = "eq", sdata = "sdata" }
local function mem_kind(id)
  local k = item_kind(id)
  if k == "efig" and kind(id) == "sfig" then return "sfig" end
  return k
end
local function standing(id)
  if numbers[id] or not last_numbers[id] then return id end
  local k, n = last_numbers[id]:match("^(%a+):(.*)$")
  if not k or not BASE[k] or BASE[k] ~= BASE[kind(id) or ""] then return id end
  for other, m in pairs(numbers) do
    if BASE[kind(other) or ""] == BASE[k] and mem_kind(other) == k and tostring(m) == n then
      if there_then[id] and there_then[id][other] then return id end
      return other
    end
  end
  return id
end

local function render_ref(id, form, place)
  id = standing(id)
  local k = item_kind(id)
  local bold = xref_bold and (k == "fig" or k == "sfig" or k == "efig")
  -- (native references only to the main text's figures, tables and equations in this document;
  -- supplementary items (a figure numbered as one, wherever it is), headings and what's in the other
  -- part: their text)
  local native = present[id] and (k == "fig" or k == "tbl" or k == "eq")
  -- (a heading's page: the typeset page it's on; in Word, the page prose's own pages put it on)
  if form == "page" then
    if is_typst and present[id] then return pandoc.RawInline("typst", "#context counter(page).at(<" .. id .. ">).first()") end
    if is_latex and present[id] then return pandoc.RawInline("latex", "\\pageref{" .. id .. "}") end
    return pandoc.Str((headings[id] or {}).page or (pages[id] or "?"))
  end
  if is_latex and numbers[id] and native then
    local ref = "\\ref{" .. id .. "}"
    if k == "eq" then
      if form == "number" then return pandoc.RawInline("latex", "(" .. ref .. ")") end
      return pandoc.RawInline("latex", (form == "plural" and "equations" or "equation") .. "~(" .. ref .. ")")
    end
    local label = form == "number" and ref or (ref_label(k, form, place):gsub(" ", "~") .. "~" .. ref)
    return pandoc.RawInline("latex", bold and ("\\textbf{" .. label .. "}") or label)
  elseif is_typst and numbers[id] and native then
    -- (#ref(<id>); not @id: the semicolon ends it, so "Fig. 2a" or "Fig. 2(a)" can follow. The
    -- text's own name for it, which can differ from the legend's.)
    local sup = ""
    if form == "number" then sup = ", supplement: none"
    elseif k == "eq" then sup = form == "plural" and ", supplement: [equations]" or ""
    else sup = ", supplement: [" .. ref_label(k, form, place) .. "]" end
    return pandoc.RawInline("typst", "#ref(<" .. id .. ">" .. sup .. ");")
  end
  if bold then return pandoc.Strong({ pandoc.Str(text_ref(id, form, place)) }) end
  return pandoc.Str(text_ref(id, form, place))
end

-- A legend in the journal's way, for the pages, PDF, LaTeX and Word alike: its title (the first
-- sentence, which the editor marks with a Span.prose-legend-title) in bold where the journal prints
-- it bold, and on a line of its own where it does (Cell Press); the label and its " |" or full stop
-- before it come from each output's own caption (the Typst template, LaTeX's class, number_caption).
-- Returns the legend's blocks and its title's inlines (nil: none), for LaTeX's short caption.
-- A panel's start (Span.prose-panel): a line break where the journal starts each panel on a line of
-- its own (not straight after another break, nor at the legend's start), else nothing
local function panel_breaks(inl)
  local out = pandoc.Inlines({})
  for _, el in ipairs(inl) do
    if el.t == "Span" and el.classes:includes("prose-panel") and #el.content == 0 then
      if panel_newline then
        while #out > 0 and (out[#out].t == "Space" or out[#out].t == "SoftBreak") do out:remove(#out) end
        if #out > 0 and out[#out].t ~= "LineBreak" then out:insert(pandoc.LineBreak()) end
      end
    else
      out:insert(el)
    end
  end
  if panel_newline then   -- (the space after a break is the line's start)
    local clean = pandoc.Inlines({})
    for i, el in ipairs(out) do
      if not ((el.t == "Space" or el.t == "SoftBreak") and i > 1 and out[i - 1].t == "LineBreak") then clean:insert(el) end
    end
    out = clean
  end
  return out
end

local function style_legend(long, as_table)
  if not long or #long == 0 then return long, nil end
  local first = long[1]
  if first.t ~= "Plain" and first.t ~= "Para" then return long, nil end
  local title_bold = (as_table and table_title_bold) or (not as_table and legend_title_bold)
  local title_line = (as_table and table_title_line) or (not as_table and legend_title_line)
  local inl, out, title = first.content, pandoc.Inlines({}), nil
  for i, el in ipairs(inl) do
    if not title and el.t == "Span" and el.classes:includes("prose-legend-title") then
      title = el.content
      local all_bold = #title == 1 and title[1].t == "Strong"
      if title_bold and not all_bold then out:insert(pandoc.Strong(title)) else out:extend(title) end
      if title_line and i < #inl then
        out:insert(pandoc.LineBreak())
        -- (the space after the title is the line's end)
        local rest = pandoc.Inlines({ table.unpack(inl, i + 1) })
        while #rest > 0 and (rest[1].t == "Space" or rest[1].t == "SoftBreak") do rest:remove(1) end
        out:extend(rest)
        break
      end
    else
      out:insert(el)
    end
  end
  out = panel_breaks(out)
  long[1] = first.t == "Plain" and pandoc.Plain(out) or pandoc.Para(out)
  return long, title
end

-- A legend's prompts (Span.prose-prompt, panels.js) never print, and its live panel labels
-- (Span.prose-panel-label) print as their text, which the editor wrote in the journal's way; the
-- spaces either side of a prompt left out become one
local function legend_prompts(inl)
  local has = false
  for _, el in ipairs(inl) do
    if el.t == "Span" and (el.classes:includes("prose-prompt") or el.classes:includes("prose-panel-label")) then has = true break end
  end
  if not has then return nil end
  local out = pandoc.Inlines({})
  for _, el in ipairs(inl) do
    local blank = el.t == "Space" or el.t == "SoftBreak"
    if el.t == "Span" and (el.classes:includes("prose-prompt") or (el.classes:includes("prose-panel-label") and el.attributes.off == "true")) then
      -- (left out: a prompt, or a panel's label taken out by hand)
    elseif el.t == "Span" and el.classes:includes("prose-panel-label") then
      out:extend(el.content)
    elseif blank and (#out == 0 or out[#out].t == "Space" or out[#out].t == "SoftBreak") then
      -- (a space doubled where a prompt was)
    else
      out:insert(el)
    end
  end
  while #out > 0 and (out[#out].t == "Space" or out[#out].t == "SoftBreak") do out:remove(#out) end
  return out
end

-- Every figure's and table's legend in the journal's way, before anything else reads them
local function style_legends(doc)
  doc = doc:walk({ Inlines = legend_prompts })
  local function fig(f)
    local long, title = style_legend(f.caption.long)
    f.caption = { long = long, short = f.caption.short }
    if title and f.identifier ~= "" then legend_titles[f.identifier] = title end
    return f
  end
  local function tbl(t)
    local long, title = style_legend(t.caption.long, true)
    -- (LaTeX: its title is the List of Tables' entry)
    local short = t.caption.short
    if is_latex and title and (not short or #short == 0) then short = pandoc.Inlines(title) end
    t.caption = { long = long, short = short }
    if title and t.identifier ~= "" then legend_titles[t.identifier] = title end
    return t
  end
  return doc:walk({ Figure = fig, Table = tbl })
end

-- Word: a caption starts with its number in bold, "Fig. 1 |" (the legends' label)
local function caption_label(id)
  local sk = supp_key(id)
  if sk then
    local before, num = supp_legend(sk, numbers[id])
    return before == "" and num or (before .. "\u{00A0}" .. num)
  end
  return LABEL[kind(id)] .. "\u{00A0}" .. numbers[id]
end

local function number_caption(long, id)
  local own = own_labels[id]
  if (not numbers[id] and not own) or #long == 0 then return long end
  local first = long[1]
  if first.t ~= "Plain" and first.t ~= "Para" then return long end
  if own == "" then return long end
  local inl = pandoc.Inlines({ pandoc.Strong({ pandoc.Str(own or (caption_label(id) .. (is_table_kind(item_kind(id)) and table_sep or legend_sep))) }), pandoc.Space() })
  inl:extend(first.content)
  long[1] = pandoc.Plain(inl)
  return long
end

local citeproc = false   -- set from the document's metadata when pandoc formats citations

-- 2. References: citations whose keys are all cross-reference ids. Other citations are left for
-- pandoc's citeproc or LaTeX's BibTeX; with neither (no reference list yet), they show their keys.
local function Cite(c, place)
  for _, cit in ipairs(c.citations) do
    if not kind(cit.id) then
      if is_latex or citeproc then return nil end
      local keys = {}
      for _, x in ipairs(c.citations) do keys[#keys + 1] = x.id end
      return pandoc.Str("[" .. table.concat(keys, "; ") .. "]")
    end
  end
  local out = pandoc.Inlines({})
  for i, cit in ipairs(c.citations) do
    if i > 1 then out:insert(pandoc.Str(",")); out:insert(pandoc.Space()) end
    -- (-@fig-x, pandoc's suppressed author: the number alone, a later one of several. No place: a
    -- reference outside a paragraph's text, as in a figure picture's description, which repeats its
    -- legend)
    local at = place
    if i > 1 and place then at = { start = false, depth = place.depth } end
    out:insert(render_ref(cit.id, cit.mode == "SuppressAuthor" and "number" or nil, at))
  end
  return out
end

-- The first of several references to figures ("Figs. 2 and 3"): Span.xref-plural round its Cite
local function plural_refs(span, place)
  if not span.classes:includes("xref-plural") then return nil end
  local out = pandoc.Inlines({})
  for _, el in ipairs(span.content) do
    if el.t == "Cite" and #el.citations == 1 and kind(el.citations[1].id) then
      out:insert(render_ref(el.citations[1].id, "plural", place))
    else
      out:insert(el)
    end
  end
  return out
end

-- The references in a paragraph's text, each with where it stands: at a sentence's start, inside
-- parentheses (the place carried on through bold, italic, links and the like)
local CONTAINERS = { Emph = true, Strong = true, Underline = true, Strikeout = true, Superscript = true,
  Subscript = true, SmallCaps = true, Span = true, Link = true, Quoted = true }
local ABBREVS = { ["al."] = true, ["e.g."] = true, ["i.e."] = true, ["cf."] = true, ["vs."] = true, ["ca."] = true,
  ["approx."] = true, ["Fig."] = true, ["Figs."] = true, ["fig."] = true, ["figs."] = true, ["ref."] = true,
  ["refs."] = true, ["Eq."] = true, ["Eqs."] = true, ["No."] = true, ["Suppl."] = true }

local function refs_in(inlines, place)
  local out = pandoc.Inlines({})
  for _, el in ipairs(inlines) do
    if el.t == "Cite" then
      local r = Cite(el, place)
      if r == nil then out:insert(el) elseif r.t then out:insert(r) else out:extend(r) end
      place.start = false
    elseif el.t == "Span" and el.classes:includes("xref-plural") then
      out:extend(plural_refs(el, place))
      place.start = false
    elseif el.t == "Span" and (el.classes:includes("xref-text") or el.classes:includes("xref-page")) then
      -- (a heading's text or page)
      local form = el.classes:includes("xref-text") and "text" or "page"
      for _, x in ipairs(el.content) do
        if x.t == "Cite" and #x.citations == 1 and kind(x.citations[1].id) then out:insert(render_ref(x.citations[1].id, form, place)) else out:insert(x) end
      end
      place.start = false
    elseif CONTAINERS[el.t] and el.content then
      el.content = refs_in(el.content, place)
      out:insert(el)
    else
      if el.t == "Str" then
        for c in el.text:gmatch("[()]") do place.depth = math.max(0, place.depth + (c == "(" and 1 or -1)) end
        local last = el.text:match("%S+$") or ""
        place.start = last:match("[.!?][\"”’)]*$") ~= nil and not ABBREVS[last:gsub("[\"”’)]+$", "")]
      elseif el.t ~= "Space" and el.t ~= "SoftBreak" and el.t ~= "LineBreak" then
        place.start = false
      end
      out:insert(el)
    end
  end
  return out
end

local function block_refs(b)
  b.content = refs_in(b.content, { start = true, depth = 0 })
  return b
end

-- 3. Tracked changes, comments and numbered equations
local eq_n = 0
-- Someone's inserted words that someone else deleted, waiting under both names (Span.insertion in a
-- Span.deletion): for Word, the deletion inside the insertion, which is how Word has them
local function struck_insertions(span)
  local out, run, found = pandoc.Inlines({}), pandoc.Inlines({}), false
  local function flush()
    if #run > 0 then out:insert(pandoc.Span(run, span.attr)) end
    run = pandoc.Inlines({})
  end
  for _, el in ipairs(span.content) do
    if el.t == "Span" and el.classes:includes("insertion") then
      found = true
      flush()
      out:insert(pandoc.Span(pandoc.Inlines({ pandoc.Span(el.content, span.attr) }), el.attr))
    else
      run:insert(el)
    end
  end
  flush()
  if found then return out end
end

local function Span(span)
  -- A passage a response refers to by its line numbers: markers Typst fills with where they landed
  if span.classes:includes("lineref-start") or span.classes:includes("lineref-end") then
    if is_typst and linerefs then
      local at = span.classes:includes("lineref-start") and "start" or "end"
      return pandoc.RawInline("typst", '#context [#metadata((id: "' .. (span.attributes["lr-id"] or "") .. '", at: "' .. at
        .. '", page: here().page(), x: here().position().x.pt(), y: here().position().y.pt())) <lr>]')
    end
    return {}
  end
  if span.classes:includes("prose-first-ref") then   -- (section 9b)
    return is_typst and pandoc.RawInline("typst", '#metadata("' .. (span.attributes.fig or "") .. '")<prose-ref-mark>') or {}
  end
  if span.classes:includes("linecite") then return span.content end
  if span.classes:includes("insertion") then
    if is_word then return nil end
    -- (a copy with the changes shown: insertions underlined in blue, deletions struck in red)
    if markup and is_typst then
      local out = pandoc.Inlines({ pandoc.RawInline("typst", '#text(fill: rgb("#1f6fd1"))[#underline[') })
      out:extend(span.content)
      out:insert(pandoc.RawInline("typst", "]]"))
      return out
    end
    return span.content
  end
  if span.classes:includes("deletion") then
    if is_word then return struck_insertions(span) end
    if markup and is_typst then
      local out = pandoc.Inlines({ pandoc.RawInline("typst", '#text(fill: rgb("#c8352c"))[#strike[') })
      out:extend(span.content)
      out:insert(pandoc.RawInline("typst", "]]"))
      return out
    end
    return {}
  end
  if span.classes:includes("comment-start") or span.classes:includes("comment-end") then
    if is_word then return nil end
    return {}
  end
  -- Highlighted, coloured and all-caps text (Home ▸ Font): Typst and LaTeX draw it here (capitals as
  -- capitals); Word gets it through the styles made in word_fonts, made Word's own (exporting.py)
  local hl, fc, caps = span.attributes.highlight, span.attributes.color, span.attributes.caps == "true"
  if (hl or fc or caps) and not span.attributes["custom-style"] and (is_typst or is_latex) then
    local content = span.content
    if caps then
      content = content:walk({ Str = function(el) return pandoc.Str(pandoc.text.upper(el.text)) end })
    end
    if fc and not fc:match("^%x%x%x%x%x%x$") then fc = nil end
    local hex = hl and (HIGHLIGHT_HEX[hl] or "FFFF00")
    local out = pandoc.Inlines({})
    if is_typst then
      local open, close = "", ""
      if hex then open, close = open .. '#highlight(fill: rgb("#' .. hex .. '"))[', "]" .. close end
      if fc then open, close = open .. '#text(fill: rgb("#' .. fc .. '"))[', "]" .. close end
      if open ~= "" then out:insert(pandoc.RawInline("typst", open)) end
      out:extend(content)
      if close ~= "" then out:insert(pandoc.RawInline("typst", close)) end
      return out
    end
    -- LaTeX (xcolor, loaded by the template when used): a highlight box round each word, so the
    -- line can still break between them
    if hex or fc then uses_color = true end
    if fc then out:insert(pandoc.RawInline("latex", "\\textcolor[HTML]{" .. fc .. "}{")) end
    if hex then
      local word = pandoc.Inlines({})
      local function box()
        if #word == 0 then return end
        out:insert(pandoc.RawInline("latex", "{\\setlength{\\fboxsep}{0.5pt}\\colorbox[HTML]{" .. hex .. "}{\\strut{}"))
        out:extend(word)
        out:insert(pandoc.RawInline("latex", "}}"))
        word = pandoc.Inlines({})
      end
      for _, el in ipairs(content) do
        if el.t == "Space" or el.t == "SoftBreak" or el.t == "LineBreak" then box(); out:insert(el) else word:insert(el) end
      end
      box()
    else
      out:extend(content)
    end
    if fc then out:insert(pandoc.RawInline("latex", "}")) end
    return out
  end
  -- Text given another font or size (Home ▸ Font): Typst sets it; LaTeX keeps the journal's fonts;
  -- Word gets it through the styles made in word_fonts
  local fam, size = span.attributes.font, span.attributes.size
  if (fam or size) and not span.attributes["custom-style"] then
    if is_typst then
      local args = {}
      if fam then args[#args + 1] = 'font: "' .. (fam:gsub('"', "")) .. '"' end
      if size then args[#args + 1] = "size: " .. size .. "pt" end
      local out = pandoc.Inlines({ pandoc.RawInline("typst", "#text(" .. table.concat(args, ", ") .. ")[") })
      out:extend(span.content)
      out:insert(pandoc.RawInline("typst", "]"))
      return out
    end
    return span.content
  end
  local id = span.identifier
  if kind(id) ~= "eq" and kind(id) ~= "seq" then return nil end
  local math
  for _, el in ipairs(span.content) do if el.t == "Math" then math = el end end
  if not math then return nil end
  -- (a supplementary equation: numbered (S1), as the editor numbered it)
  local snum = kind(id) == "seq" and supp_num("eq", numbers[id] or "?") or nil
  if is_latex then
    if snum then return pandoc.RawInline("latex", "\\begin{equation}" .. math.text .. "\\tag{" .. snum .. "}\\end{equation}") end
    return pandoc.RawInline("latex", "\\begin{equation}" .. math.text .. "\\label{" .. id .. "}\\end{equation}")
  elseif is_typst then
    local m = write_inner({ pandoc.Plain({ math }) }, "typst")
    if snum then return pandoc.RawInline("typst", '#[#set math.equation(numbering: _ => "(' .. snum .. ')"); ' .. m .. " <" .. id .. ">]") end
    return pandoc.RawInline("typst", m .. " <" .. id .. ">")
  end
  -- Word: the equation and its number on one line, the equation centred and the number at the right
  -- margin: a tab before each (exporting.word_equations gives the paragraph, found by its bookmark
  -- proseeq_<n>, its centre and right tab stops)
  eq_n = eq_n + 1
  local tab = pandoc.RawInline("openxml", "<w:r><w:tab/></w:r>")
  return pandoc.Inlines({ pandoc.Span({}, pandoc.Attr("proseeq_" .. eq_n)), tab, pandoc.Math("InlineMath", math.text), tab,
    pandoc.Str("(" .. (snum or numbers[id] or "?") .. ")") })
end

-- Filling the page (Figure, and tables in Div): Typst lines, inside a #context, for what's left of
-- the page below a point (free), the text's width and the top and bottom margins together (ends). The
-- point is a mark of no size put just before (it stays where the text had reached, whereas the figure,
-- when it can't fit, is pushed to the next page and would find room there). room_mark(): the mark
-- and the lines, a new label each time
local room_n = 0

-- Where a figure or table landed on the pages (float-pos: its place in the document): a marker of no
-- size that Typst fills in, asked for by its label (render.py: <flt> at its top, <fle> at its end)
local function place_mark(label, fpos, extra)
  return "#context [#metadata((id: " .. fpos .. ", page: here().page(), x: here().position().x.pt(), y: here().position().y.pt()"
    .. (extra or "") .. ")) <" .. label .. ">]"
end

local function room_mark()
  room_n = room_n + 1
  local lab = "prose-room-" .. room_n
  return "#place([]) <" .. lab .. ">\n#context {\n"
    .. "  let len(x) = if type(x) == relative { x.length } else if type(x) == length { x } else { 2.5 / 21 * calc.min(page.width, page.height) }\n"
    .. "  let m = page.margin\n"
    .. "  let side(k) = len(if type(m) == dictionary { m.at(k) } else { m })\n"
    .. "  let free = page.height - side(\"bottom\") - locate(<" .. lab .. ">).position().y\n"
    .. "  let width = page.width - side(\"left\") - side(\"right\")\n"
    .. "  let ends = side(\"top\") + side(\"bottom\")\n"
end

-- LaTeX: a supplementary or Extended Data figure or table in the main text (under a supplementary
-- heading, or set so: the editor's numbering.js PARTS), named and numbered as the journal names it
-- with the class's own caption: its label's words and its number set for it alone (\figurename and
-- \thefigure, or the table's), counted on a counter of its own (prosesupp), so the main text's
-- numbers go on. Set inside the figure (a group: a class that places its figures later, PNAS's,
-- carries them with it) or, for a table, globally around its caption and back after (longtable's
-- caption is a row of its own). (A whole document of them, a supplement exported alone, is the
-- Supplementary Information's own file: its PDF.) nil for one of the main text's.
local function latex_part(id, env)
  local sk = supp_key(id)
  if not sk or sk == "eq" or not numbers[id] then return nil end
  local before, num = supp_legend(sk, numbers[id])
  local function esc(t) return (t:gsub("\\", "\\textbackslash{}"):gsub("([#$%%&_{}])", "\\%1"):gsub("\u{00A0}", "~")) end
  -- (no words before the number, PLOS's "S1 Fig": its first word as the label's name, the rest as
  -- its number, which the class sets with a space between)
  local name, the = before, num
  if before == "" then
    local a, b = num:gsub("\u{00A0}", " "):match("^(%S+) +(.+)$")
    if a then name, the = a, b end
  end
  name, the = esc(name), esc(the)
  local plain = name == "" and ("\\expandafter\\def\\csname fnum@" .. env .. "\\endcsname{\\the" .. env .. "}") or ""
  local count = "\\ifcsname c@prosesupp\\endcsname\\else\\newcounter{prosesupp}\\fi"
  if env == "figure" then
    return "\\def\\figurename{" .. name .. "}\\def\\thefigure{" .. the .. "}\\ifdefined\\theHfigure\\def\\theHfigure{" .. id .. "}\\fi" .. plain .. "%\n"
      .. count .. "\\expandafter\\let\\csname c@figure\\expandafter\\endcsname\\csname c@prosesupp\\endcsname%"
  end
  return "\\noalign{\\global\\let\\prosesuppthe\\thetable\\global\\let\\prosesuppname\\tablename"
      .. "\\expandafter\\global\\expandafter\\let\\expandafter\\prosesuppfnum\\csname fnum@table\\endcsname%\n"
      .. count .. "\\expandafter\\global\\expandafter\\let\\expandafter\\prosesuppc\\csname c@table\\endcsname%\n"
      .. "\\expandafter\\global\\expandafter\\let\\csname c@table\\expandafter\\endcsname\\csname c@prosesupp\\endcsname%\n"
      .. "\\gdef\\tablename{" .. name .. "}\\gdef\\thetable{" .. the .. "}\\ifdefined\\theHtable\\global\\let\\prosesuppH\\theHtable\\gdef\\theHtable{" .. id .. "}\\fi"
      .. (plain ~= "" and ("\\expandafter\\gdef\\csname fnum@table\\endcsname{\\thetable}") or "") .. "}",
    "\\noalign{\\global\\let\\thetable\\prosesuppthe\\global\\let\\tablename\\prosesuppname"
      .. "\\expandafter\\global\\expandafter\\let\\csname fnum@table\\endcsname\\prosesuppfnum%\n"
      .. "\\expandafter\\global\\expandafter\\let\\csname c@table\\endcsname\\prosesuppc\\ifdefined\\prosesuppH\\global\\let\\theHtable\\prosesuppH\\fi}"
end

local LATEX_ESC = { ["\\"] = "\\textbackslash{}", ["~"] = "\\textasciitilde{}", ["^"] = "\\textasciicircum{}" }
local function latex_text(t) return (t:gsub("[\\#$%%&_{}~^]", function(c) return LATEX_ESC[c] or ("\\" .. c) end)) end
local function typst_string(t) return '"' .. t:gsub("\\", "\\\\"):gsub('"', '\\"') .. '"' end
-- A legend label set by hand (own_labels), as each format prints it in the label's place: Typst, a
-- mark at the legend's start that the templates' caption rule prints instead (screen.typ
-- prose-own-label); LaTeX, the caption's label and separator left out (the caption package's
-- labelformat, else the class's \@makecaption, longtable's \LT@makecaption) and the words in bold
-- at its start, its counter stepped all the same
local function own_mark(long, id)
  local own = own_labels[id]
  if own == nil or #long == 0 or (long[1].t ~= "Plain" and long[1].t ~= "Para") then return long end
  local first = long[1]
  local inl = pandoc.Inlines({})
  if is_typst then
    inl:insert(pandoc.RawInline("typst", "#metadata((prose-label: " .. typst_string(own) .. "))"))
  elseif own ~= "" then
    inl:insert(pandoc.Strong({ pandoc.Str(own) }))
    inl:insert(pandoc.Space())
  end
  inl:extend(first.content)
  long = pandoc.Blocks(long)
  long[1] = first.t == "Plain" and pandoc.Plain(inl) or pandoc.Para(inl)
  return long
end
local function own_latex_setup(id, env)
  local own = own_labels[id]
  if own == nil then return "" end
  -- (the class's caption made without its label: defined under a name of prose's and let in, so that
  -- prose's LaTeX import, which reads this, doesn't run it: prose/latexin.py own_labels)
  local name, plain = "prosecaption", "#1#2{\\vskip\\abovecaptionskip\\noindent #2\\par\\vskip\\belowcaptionskip}"
  local target = "@makecaption"
  if env == "table" then
    name, target = "proseltcaption", "LT@makecaption"
    plain = "#1#2#3{\\csname LT@mcol\\endcsname{\\csname LT@cols\\endcsname}{c}{\\hbox to 0pt{\\hss\\parbox[t]\\LTcapwidth{#3\\endgraf\\vskip\\baselineskip}\\hss}}}"
  end
  return "\\def\\proseown" .. (env == "table" and "table" or "") .. "label{" .. latex_text(own) .. "}"
    .. "\\ifdefined\\captionsetup\\captionsetup{labelformat=empty,labelsep=none}\\else"
    .. "\\long\\def\\" .. name .. plain
    .. "\\expandafter\\let\\csname " .. target .. "\\expandafter\\endcsname\\csname " .. name .. "\\endcsname\\fi%"
end

-- LaTeX: a legend's title as its short caption, the List of Figures' entry ("" with none)
local function short_caption(id)
  local t = legend_titles[id]
  if not t or #t == 0 then return "" end
  -- (its references to figures as in the legend; a citation left out: in the list, \cite would
  -- number its reference where the list is printed, before the text's)
  t = pandoc.Inlines(t):walk({ Cite = function(c) return Cite(c) end }):walk({ Inlines = function(list)
    local out = pandoc.Inlines({})
    for _, el in ipairs(list) do
      if citation_el(el) then
        if #out > 0 and (out[#out].t == "Space" or out[#out].t == "SoftBreak") then out:remove(#out) end
      else
        out:insert(el)
      end
    end
    return out
  end })
  local s = write_inner({ pandoc.Plain(t) }, "latex"):gsub("%.%s*$", "")
  return s ~= "" and ("[{" .. s .. "}]") or ""
end

-- 4. Figures at their true size

-- How much a figure is scaled to fit FIG_FIT (1: it fits, at its true size): its shown width and
-- height (less crops) against the text area's
local function mm_num(v) return tonumber((tostring(v or "0"):gsub("mm$", ""))) or 0 end
local function fit_scale(a)
  if not FIG_FIT or not a.width then return 1 end
  local w = mm_num(a.width) - mm_num(a["crop-left"]) - mm_num(a["crop-right"])
  local h = a.height and (mm_num(a.height) - mm_num(a["crop-top"]) - mm_num(a["crop-bottom"])) or 0
  local s = 1
  if w > FIG_FIT.w + 0.01 then s = FIG_FIT.w / w end
  if h > 0 and h * s > FIG_FIT.h + 0.01 then s = FIG_FIT.h / h end
  return s
end
local function scaled_mm(v, s) return v and string.format("%.3fmm", mm_num(v) * s) or v end

-- A Word picture's description when it has no alt text of its own: its legend's words as they read,
-- without a comment's own words, deleted words or footnotes (pandoc's Word writer takes every word
-- under the picture's caption as its description, a comment's text too)
local function legend_description(inlines)
  return pandoc.Inlines(inlines):walk({
    Span = function(sp)
      if sp.classes:includes("comment-start") or sp.classes:includes("comment-end") or sp.classes:includes("deletion") then return {} end
    end,
    Note = function() return {} end,
  })
end

-- A figure given a place on the page of its own (the editor's figureplace.js: right-click ▸ Position on
-- Page): place "top" or "bottom", place-page a page, place-col "left" or "right" (two columns, a figure no
-- wider than one); pin, Here. Any of them, or nil: Automatic, or Here alone (Keep Here, as before)
local function place_of(a)
  local page, col = tonumber(a["place-page"] or ""), a["place-col"]
  if col ~= "left" and col ~= "right" then col = nil end
  if a.pin == "true" then return col and { where = "here", col = col } or nil end
  local where = a.place
  if where ~= "top" and where ~= "bottom" then where = (page or col) and "top" or nil end
  return where and { where = where, col = col, page = page } or nil
end

-- The pages (section 9b): the figure between two marks, with where it goes beside it, in a call
-- placing.py defines: it finds the page and column, and the text there that the figure is put in with
-- (Typst floats a figure in the column its place in the text is in). As it is here, unread by
-- placing.py, it floats from where it's typed. Its number is the editor's, on a kind of its own, and
-- the figures' own count steps where it's typed: printed earlier or later, it doesn't renumber them
local function placed_typst(id, a, body, cap, extra, label)
  local p = place_of(a)
  local wide = a["prose-col"] == "wide"
  local main = not (supp_key(id) and numbers[id])
  if main then
    extra = ',\n  kind: "pfig", supplement: [' .. LABEL.fig .. '], numbering: _ => "' .. tostring(numbers[id] or ""):gsub('"', "") .. '"'
  end
  local info = '{"id": "' .. id .. '", "where": "' .. p.where .. '", "page": ' .. (p.page or "null") .. ', "col": '
    .. (p.col and ('"' .. p.col .. '"') or "null") .. ', "wide": ' .. tostring(wide) .. ', "region": ' .. (a["prose-placed"] or "1") .. ', "pos": '
    .. ((a["float-pos"] or ""):match("^%d+$") or "null") .. "}"
  return pandoc.RawBlock("typst", '#prose-home("' .. id .. '", ' .. (p.where == "bottom" and "bottom" or "top") .. ", " .. tostring(wide)
    .. ", /*prose-figure " .. info .. "*/[#figure(\n  " .. body .. ",\n  caption: [" .. cap .. "]" .. extra .. ",\n)" .. label
    -- (a stand-in for its references, on the layouts it isn't in yet)
    .. "]/*prose-figure-end*/, stand: [#figure([]" .. extra .. ")" .. label .. "])"
    .. (main and "\n#counter(figure.where(kind: image)).step()" or ""))
end

-- LaTeX's own words for it: the top or bottom of the page it comes to (the page itself and the column
-- are LaTeX's choice). A figure across two columns can only go at a page's top; p for a tall one,
-- which [!t] alone would hold back, with every figure after it, to the end
local function latex_place(a, env)
  local p = place_of(a)
  if not p or p.where == "here" then return a.pin == "true" and "!htbp" or "tbp" end
  local h = a.height and (mm_num(a.height) - mm_num(a["crop-top"]) - mm_num(a["crop-bottom"])) or 0
  return "!" .. ((p.where == "bottom" and env ~= "figure*") and "b" or "t") .. ((h == 0 or h > 120) and "p" or "")
end

local function Figure(fig)
  local img
  fig:walk({ Image = function(i) img = img or i end })
  if not img then return nil end
  local id = fig.identifier
  local src = img.src
  local width = img.attributes.width
  local page = img.attributes.page or "1"
  local is_pdf = src:lower():match("%.pdf$") ~= nil
  -- Millimetres cut off each edge (cropped to the drawing, or by hand)
  local ctop, cbottom = img.attributes["crop-top"], img.attributes["crop-bottom"]
  local cleft, cright = img.attributes["crop-left"], img.attributes["crop-right"]
  -- Bigger than the text area where the journal fits figures to it (FIG_FIT): the picture and its
  -- crops scaled alike (LaTeX scales a PDF page itself, its trim in the page's own units)
  local scale = fit_scale(img.attributes)
  local latex_scale = ""
  if scale < 1 then
    if is_latex and is_pdf then
      latex_scale = string.format(",scale=%.5f", scale)
    else
      width = scaled_mm(width, scale)
      ctop, cbottom, cleft, cright = scaled_mm(ctop, scale), scaled_mm(cbottom, scale), scaled_mm(cleft, scale), scaled_mm(cright, scale)
    end
  end
  -- A copy shown again at the end: its original's number, not counted again (no Word copy)
  local again = fig.classes:includes("prose-again")
  -- (named as its original is: a supplementary or Extended Data figure's copy in the journal's words
  -- for that part, "Extended Data Fig. 1", not the main text's "Figure 1")
  local of = fig.attributes["again-of"] or ""
  local again_label = again and ((supp_key(of) and numbers[of]) and (part_label(of, LABEL.fig, " ") .. legend_sep)
    or (LABEL.fig .. " " .. (fig.attributes["number"] or "") .. legend_sep)) or nil
  -- (its label set by hand, the copy's too: own_labels)
  local own = own_labels[again and (fig.attributes["again-of"] or "") or id]
  if again and own ~= nil then again_label = is_typst and ("#" .. typst_string(own)) or latex_text(own) end
  if again and is_word then return {} end
  if is_typst then
    local cap = write_inner(hold_cites(own_mark(fig.caption.long, id)), "typst")
    -- (its alt text, for a tagged, accessible PDF)
    local alt = img.attributes.alt
    local alt_arg = (alt and alt ~= "") and (', alt: "' .. alt:gsub("\\", "\\\\"):gsub('"', '\\"') .. '"') or ""
    local args = '"' .. src .. '"' .. (width and (", width: " .. width) or "") .. (is_pdf and (", page: " .. page) or "") .. alt_arg
      .. (ctop and (", crop-top: " .. ctop) or "") .. (cbottom and (", crop-bottom: " .. cbottom) or "")
      .. (cleft and (", crop-left: " .. cleft) or "") .. (cright and (", crop-right: " .. cright) or "")
    if again then
      -- (for the pages: where the copy is, so a click on it goes to the figure: again, render.py)
      local apos = img.attributes["float-pos"]
      local art, tail = "truesize(" .. args .. ")", ""
      if apos and apos:match("^%d+$") then
        art = "[" .. place_mark("flt", apos, ", again: true") .. "#" .. art .. "]"
        tail = place_mark("fle", apos, ", again: true, pad: 1.2em.to-absolute().pt()")
      end
      return pandoc.RawBlock("typst", "#repeated-figure(" .. art .. ", [" .. again_label .. "], [" .. cap .. tail .. "])")
    end
    -- A supplementary figure (or one of Nature's Extended Data figures): a kind of its own, with the
    -- journal's words and the editor's number
    local sk = supp_key(id)
    local extra = ""
    if sk and numbers[id] then
      local before, num = supp_legend(sk, numbers[id])
      extra = ',\n  kind: "' .. (sk == "extended" and "efig" or "sfig") .. '", supplement: ' .. (before == "" and "none" or ("[" .. before .. "]"))
        .. ', numbering: _ => "' .. num:gsub('"', '\\"') .. '"'
    end
    -- Filling the page: unless it's kept where it is (Keep Here: pin), a figure that doesn't fit in
    -- what's left of the page goes with its legend to the top or bottom of a page (the next, as a
    -- rule), and the text carries on around it, so it leaves no empty space behind it. One that fits
    -- stays where it's placed: never above the text before it, its heading or the title. For the
    -- pages, a marker inside it says where it landed (float-pos: its place in the document;
    -- render.py asks for <flt>)
    local fpos = img.attributes["float-pos"]
    local body = "truesize(" .. args .. ")"
    -- Two columns (section 9): one wider than a column goes across both, at the top or bottom of a
    -- page, as journals print wide figures (Keep Here too: it can't sit across both in the text); one
    -- in the front matter stays where it is; one in a column fills its column as above
    local col = img.attributes["prose-col"]
    if fpos and fpos:match("^%d+$") then
      -- (and one at its legend's end, <fle>, so a click on the page finds what's under it: render.py)
      body = "[" .. place_mark("flt", fpos, col == "wide" and ", wide: true" or "") .. "#" .. body .. "]"
      cap = cap .. place_mark("fle", fpos, ", pad: 1.2em.to-absolute().pt()")
      if extra == "" then extra = ",\n  kind: image" end   -- (its kind said, since its body is no longer the picture alone)
    end
    local label = id ~= "" and (" <" .. id .. ">") or ""
    -- (given a place on the page of its own: section 9b, put there by placing.py)
    if img.attributes["prose-placed"] then return placed_typst(id, img.attributes, body, cap, extra, label) end
    if col == "wide" then
      return pandoc.RawBlock("typst", "#prose-wide(always: true)[#figure(\n  " .. body .. ",\n  caption: [" .. cap .. "]" .. extra .. ",\n)" .. label .. "]")
    end
    if img.attributes.pin == "true" or col == "front" then
      return pandoc.RawBlock("typst", "#figure(\n  " .. body .. ",\n  caption: [" .. cap .. "]" .. extra .. ",\n)" .. label)
    end
    return pandoc.RawBlock("typst", room_mark()
      .. (col == "body" and ("  let width = " .. COLS.width .. "mm\n") or "")
      .. "  let f(p) = figure(placement: p,\n  " .. body .. ",\n  caption: [" .. cap .. "]" .. extra .. ",\n)\n"
      .. "  if measure(width: width, f(none)).height + 1.2em.to-absolute() <= free [#f(none)" .. label .. "] else [#f(auto)" .. label .. "]\n}")
  elseif is_latex then
    local cap = write_inner(hold_cites(own_mark(fig.caption.long, id)), "latex")
    local opts = (is_pdf and ("page=" .. page) or (width and ("width=" .. width) or "")) .. latex_scale
    if ctop or cbottom or cleft or cright then
      -- trim takes left, bottom, right, top
      opts = opts .. ",trim=" .. (cleft or "0") .. " " .. (cbottom or "0mm") .. " " .. (cright or "0") .. " "
        .. (ctop or "0mm") .. ",clip"
    end
    -- (Word export placing its figures as the journal's pages do: where this one landed, written to
    -- the .aux at shipout, exporting.figure_positions)
    local mark = img.attributes["word-mark"]
    local where = mark and ("\\pdfsavepos\\write\\csname @auxout\\endcsname{\\expandafter\\noexpand\\csname @gobblefour\\endcsname{"
      .. mark .. "}{\\the\\pdflastxpos}{\\the\\pdflastypos}{\\the\\count0}}%") or nil
    -- (two columns, section 9: one wider than a column across both, figure*; one in a column as wide
    -- as its column; one in the front matter, above the columns, where it is)
    local col = img.attributes["prose-col"]
    local env = col == "wide" and "figure*" or "figure"
    local box = col == "body" and "\\linewidth" or "\\textwidth"
    -- (a supplementary figure's own label and number, after the line that opens it: latex_part)
    local own = not again and latex_part(id, "figure")
    own = (own and ("\n" .. own) or "") .. ((not again and own_labels[id] ~= nil) and ("\n" .. own_latex_setup(id, "figure")) or "")
    if col == "front" then
      return pandoc.RawBlock("latex", table.concat({
        "\\par\\noindent\\begin{minipage}{\\linewidth}\\centering" .. (where and ("\n" .. where) or "") .. own,
        "\\makebox[\\linewidth][c]{\\includegraphics[" .. opts .. "]{" .. src .. "}}",
        "\\captionof{figure}" .. short_caption(id) .. "{" .. cap .. "}" .. (id ~= "" and ("\\label{" .. id .. "}") or ""),
        "\\end{minipage}\\par\\medskip" }, "\n"))
    end
    return pandoc.RawBlock("latex", table.concat({
      -- (a copy stays under its heading: [H] needs the float package, which such templates load)
      -- (Keep Here: here if it possibly fits, before the top or bottom of a page;
      -- given a place, section 9b: [!t] or [!b], as far as the class allows)
      again and "\\begin{figure}[H]" or ("\\begin{" .. env .. "}[" .. latex_place(img.attributes, env) .. "]"),
      "\\centering" .. (where and ("\n" .. where) or "") .. own,
      "\\makebox[" .. box .. "][c]{\\includegraphics[" .. opts .. "]{" .. src .. "}}",
      again and ("\\caption*{" .. (again_label ~= "" and ("\\textbf{" .. again_label .. "} ") or "") .. cap .. "}")
        or ("\\caption" .. short_caption(id) .. "{" .. cap .. "}" .. (id ~= "" and ("\\label{" .. id .. "}") or "")),
      again and "\\end{figure}" or ("\\end{" .. env .. "}") }, "\n"))
  end
  -- Word: the PNG copy beside the PDF, at its true width, with its number in the caption
  fig = fig:walk({ Image = function(i)
    if i.src:lower():match("%.pdf$") then i.src = i.src:gsub("%.[pP][dD][fF]$", ".png") end
    -- (bigger than the text area where the journal fits figures to it: Word's picture scaled too)
    local ws = fit_scale(i.attributes)
    if ws < 1 then i.attributes.width, i.attributes.height = scaled_mm(i.attributes.width, ws), scaled_mm(i.attributes.height, ws) end
    i.attributes.pin = nil
    i.attributes.part = nil
    i.attributes["own-label"] = nil
    i.attributes["float-pos"] = nil
    i.attributes.page = nil
    i.attributes.original = nil
    i.attributes["journal-copy"] = nil
    i.attributes["page-id"] = nil
    i.attributes["source-sig"] = nil
    i.attributes["word-mark"] = nil
    i.attributes["prose-col"] = nil
    for _, k in ipairs({ "place", "place-col", "place-page", "prose-placed" }) do i.attributes[k] = nil end
    -- (its alt text: Word's picture description)
    if i.attributes.alt and i.attributes.alt ~= "" then i.caption = pandoc.Inlines({ pandoc.Str(i.attributes.alt) })
    else i.caption = legend_description(i.caption) end
    i.attributes.alt = nil
    return i
  end })
  fig.caption = { long = number_caption(fig.caption.long, id), short = fig.caption.short }
  return fig
end

-- 5. Tables (ids on wrapping divs), page breaks and landscape pages

-- A table's notes, under it in smaller type: in Word the "Table Note" paragraph style (exporting.py
-- sizes it), in Typst and LaTeX a smaller size; each note's letter (Span.tnote-label) is its own
-- superscript, from the editor
-- A code box with tracked changes in it (Div.code-box: its text kept with the marks in the .prose
-- file): a code block for the exports
local function code_box(div)
  -- (its text exactly: lines kept, deleted words left out, a comment's own words not text)
  local out = {}
  local function walk(list)
    for _, el in ipairs(list) do
      if el.t == "Code" or el.t == "Str" then out[#out + 1] = el.text
      elseif el.t == "Space" then out[#out + 1] = " "
      elseif el.t == "LineBreak" or el.t == "SoftBreak" then out[#out + 1] = "\n"
      elseif el.t == "Span" then
        if not (el.classes:includes("deletion") or el.classes:includes("comment-start") or el.classes:includes("comment-end")) then walk(el.content) end
      elseif el.content then walk(el.content) end
    end
  end
  for _, blk in ipairs(div.content) do if blk.content then walk(blk.content) end end
  local text = table.concat(out)
  local lang = div.attributes.lang
  return pandoc.CodeBlock(text, pandoc.Attr("", (lang and lang ~= "" and not is_latex) and { lang } or {}))
end

local function table_notes(div)
  local paras = pandoc.Blocks({})
  for _, n in ipairs(div.content) do
    if n.t == "Div" then paras:extend(n.content) else paras:insert(n) end
  end
  if is_word then
    return pandoc.Blocks({ pandoc.Div(paras, pandoc.Attr("", {}, { ["custom-style"] = "Table Note" })) })
  end
  local open, close
  if is_typst then
    open = pandoc.RawBlock("typst", "#block(width: 100%, above: 0.5em, below: 1.2em)[\n#set text(size: 0.85em)\n#set par(first-line-indent: 0pt, spacing: 0.45em, justify: false)")
    close = pandoc.RawBlock("typst", "]")
  elseif is_latex then
    open = pandoc.RawBlock("latex", "{\\footnotesize\\raggedright")
    close = pandoc.RawBlock("latex", "\\par}")
  end
  if not open then return paras end
  local out = pandoc.Blocks({ open })
  out:extend(paras)
  out:insert(close)
  return out
end

-- Word's page (prose-word-page, from pandoc_io: the journal's paper and margins, in twips): a
-- landscape section's turned page and the portrait one after it (exporting.word_layout sets every
-- section's as the journal's class prints them, where it has them)
local WORD_PAGE = { w = 11906, h = 16838, top = 1134, right = 851, bottom = 1134, left = 851 }
local function word_margins()
  return '<w:pgMar w:top="' .. WORD_PAGE.top .. '" w:right="' .. WORD_PAGE.right .. '" w:bottom="' .. WORD_PAGE.bottom
    .. '" w:left="' .. WORD_PAGE.left .. '" w:header="567" w:footer="567" w:gutter="0"/>'
end

-- Numbered headings (prose-numbering): "on" numbers them (in LaTeX whatever the journal's class
-- would do, so it matches prose's pages), "off" numbers none. Back matter (References,
-- Acknowledgements...) is never numbered, nor a heading marked unnumbered. (The editor's list is
-- in editor/src/headings.js: keep them alike.)
local numbering = "off"
local BACK_MATTER = {
  "references", "bibliography", "literature cited", "works cited", "acknowledgements", "acknowledgments",
  "acknowledgement", "acknowledgment", "author contributions", "author contribution", "contributions",
  "data availability", "data availability statement", "data and code availability", "code availability",
  "funding", "funding information", "competing interests", "competing interest", "conflict of interest",
  "conflicts of interest", "declarations", "declaration of interests", "ethics statement", "ethics declarations",
  "supplementary information", "supplementary material", "supplementary materials", "supplementary data",
  "supporting information", "abbreviations", "additional information",
  "abstract", "dedication", "preface", "acknowledgements and dedication", "contents",
}
local back_set = {}
for _, k in ipairs(BACK_MATTER) do back_set[k] = true end

is_back_matter = function(h)
  local t = pandoc.utils.stringify(h.content):lower():gsub("^%s+", ""):gsub("%s+$", ""):gsub("[%.:]$", "")
  return back_set[t] == true
end

local function Header(h)
  -- (with numbering off, only LaTeX needs telling: the pages number nothing, nor does Word)
  local changed = false
  if (numbering == "off" and is_latex) or (numbering == "on" and is_back_matter(h)) then
    if not h.classes:includes("unnumbered") then h.classes:insert("unnumbered") end
    changed = true
  end
  -- (LaTeX: the figures still floating placed before each heading, as prose's pages place them, so
  -- each stays in the section it's placed in; placeins, loaded by the journal templates)
  if is_latex then return { pandoc.RawBlock("latex", "\\ifdefined\\FloatBarrier\\FloatBarrier\\fi"), h } end
  if changed then return h end
end

-- Table of Contents, List of Figures, List of Tables: each format's own, which fills itself in
-- (Word's TOC field, shown filled in already and updated by Word with its page numbers)
local toc_entries = { contents = {}, figures = {}, tables = {} }

local function xml_escape(s)
  return (s:gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;"))
end

local function word_toc(kind)
  local title = kind == "figures" and "List of Figures" or kind == "tables" and "List of Tables" or "Contents"
  local instr = kind == "figures" and 'TOC \\h \\z \\t "Image Caption,1"'
    or kind == "tables" and 'TOC \\h \\z \\t "Table Caption,1"' or 'TOC \\o "1-3" \\h \\z \\u'
  -- (a dissertation's lists are in its contents, as the class has them: an outline level for the
  -- TOC field's \u to find)
  local level = (thesis and kind ~= "contents") and '<w:outlineLvl w:val="0"/>' or ""
  local parts = { '<w:p><w:pPr><w:pStyle w:val="TOCHeading"/>' .. level .. '</w:pPr><w:r><w:t>' .. title .. '</w:t></w:r></w:p>' }
  local entries = toc_entries[kind] or {}
  local begin = '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> '
    .. instr .. ' </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'
  if #entries == 0 then
    parts[#parts + 1] = '<w:p>' .. begin .. '<w:r><w:t>Update this field (right-click it) to fill it in.</w:t></w:r></w:p>'
  else
    for i, e in ipairs(entries) do
      local style = kind == "contents" and ("TOC" .. e.level) or "TableofFigures"
      parts[#parts + 1] = '<w:p><w:pPr><w:pStyle w:val="' .. style .. '"/></w:pPr>' .. (i == 1 and begin or "")
        .. '<w:r><w:t xml:space="preserve">' .. xml_escape(e.text) .. '</w:t></w:r></w:p>'
    end
  end
  parts[#parts + 1] = '<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
  return pandoc.RawBlock("openxml", table.concat(parts))
end

local any_placed = false   -- (a figure with a place of its own: a kind of its own on the pages, section 9b)

local function contents_list(div)
  local kind = div.attributes.kind or "contents"
  if kind == "index" then return {} end   -- (the index: index.lua, run first)
  if is_typst then
    local images = any_placed and 'figure.where(kind: image).or(figure.where(kind: "pfig"))' or "figure.where(kind: image)"
    if thesis and (kind == "figures" or kind == "tables") then
      -- (a dissertation's lists are in its contents: a heading of their own, which an outline's
      -- title isn't)
      local title = kind == "figures" and "List of Figures" or "List of Tables"
      local target = kind == "figures" and images or "figure.where(kind: table)"
      return pandoc.RawBlock("typst", "#heading(numbering: none)[" .. title .. "]\n#outline(title: none, target: " .. target .. ")")
    end
    if kind == "figures" then return pandoc.RawBlock("typst", "#outline(title: [List of Figures], target: " .. images .. ")") end
    if kind == "tables" then return pandoc.RawBlock("typst", "#outline(title: [List of Tables], target: figure.where(kind: table))") end
    return pandoc.RawBlock("typst", "#outline(title: [Contents], depth: 3)")
  elseif is_latex then
    return pandoc.RawBlock("latex", kind == "figures" and "\\listoffigures" or kind == "tables" and "\\listoftables" or "\\tableofcontents")
  elseif is_word then
    return word_toc(kind)
  end
  return {}
end

-- What Word's lists show before Word updates them: the headings (numbered as Word will show them)
-- and the captions with their numbers
local function collect_toc(doc)
  local counts = { 0, 0, 0 }
  -- (the captions first: a dissertation's lists are in its contents when they have something in
  -- them, and its abstract, which comes from Document Info, before the acknowledgments or Chapter 1)
  do
    doc:walk({
      Figure = function(f)
        if f.classes:includes("prose-again") then return nil end
        local own = own_labels[f.identifier]
        local label = own ~= nil and (own ~= "" and (own .. " ") or "") or (part_label(f.identifier, LABEL.fig, " ") .. legend_sep .. " ")
        toc_entries.figures[#toc_entries.figures + 1] = { level = 1, text = label .. pandoc.utils.stringify(f.caption.long) }
      end,
      Div = function(d)
        if kind(d.identifier) == "tbl" then
          local cap = ""
          d:walk({ Table = function(t) cap = pandoc.utils.stringify(t.caption.long) end })
          local own = own_labels[d.identifier]
          toc_entries.tables[#toc_entries.tables + 1] = { level = 1, text = (own ~= nil and (own ~= "" and (own .. " ") or "") or (part_label(d.identifier, "Table", " ") .. table_sep .. " ")) .. cap }
        end
      end,
    })
  end
  local abstract_due = thesis and doc.meta.abstract ~= nil
  local in_front = true
  for _, b in ipairs(doc.blocks) do
    local dedication = false   -- (a page of its own, without its heading)
    if thesis and b.t == "Header" and b.level == 1 and in_front then
      local t = pandoc.utils.stringify(b.content):lower()
      if is_chapter(b) then in_front = false end
      dedication = t:match("^%s*dedication%s*$") ~= nil
      if abstract_due and (is_chapter(b) or t:match("^%s*acknowledge?ments%s*$")) then
        toc_entries.contents[#toc_entries.contents + 1] = { level = 1, text = "Abstract" }
        abstract_due = false
      end
    end
    if thesis and b.t == "Div" and b.classes:includes("toc") then
      local k = b.attributes.kind
      if k == "figures" and #toc_entries.figures > 0 then
        toc_entries.contents[#toc_entries.contents + 1] = { level = 1, text = "List of Figures" }
      elseif k == "tables" and #toc_entries.tables > 0 then
        toc_entries.contents[#toc_entries.contents + 1] = { level = 1, text = "List of Tables" }
      end
    elseif b.t == "Header" and b.level <= 3 and not dedication then
      local text = pandoc.utils.stringify(b.content)
      local num = ""
      if numbering == "on" and not b.classes:includes("unnumbered") and not is_back_matter(b) then
        counts[b.level] = counts[b.level] + 1
        for i = b.level + 1, 3 do counts[i] = 0 end
        local shown = {}
        for i = 1, b.level do shown[i] = tostring(counts[i]) end
        num = table.concat(shown, ".") .. " "
      end
      toc_entries.contents[#toc_entries.contents + 1] = { level = b.level, text = num .. text }
    end
  end
  if abstract_due then toc_entries.contents[#toc_entries.contents + 1] = { level = 1, text = "Abstract" } end
end

-- A whole block inserted or deleted with Track Changes on (Div.insertion / Div.deletion, from
-- editor/src/pandoc.js): in Word, its text as tracked runs; on the pages and in LaTeX, the text as
-- if accepted (an insertion stays, a deletion goes), as inline changes are
local function tracked_block(div, name)
  if not is_word then
    if markup and is_typst then
      -- (shown: a block inserted in blue, one deleted struck in red)
      local open = name == "insertion" and '#text(fill: rgb("#1f6fd1"))[#underline[' or '#text(fill: rgb("#c8352c"))[#strike['
      return pandoc.Blocks(div.content):walk({
        Para = function(p) p.content:insert(1, pandoc.RawInline("typst", open)); p.content:insert(pandoc.RawInline("typst", "]]")); return p end,
        Plain = function(p) p.content:insert(1, pandoc.RawInline("typst", open)); p.content:insert(pandoc.RawInline("typst", "]]")); return p end,
        Header = function(h) h.content:insert(1, pandoc.RawInline("typst", open)); h.content:insert(pandoc.RawInline("typst", "]]")); return h end,
      })
    end
    return name == "insertion" and div.content or {}
  end
  local attrs = { author = div.attributes.author or "", date = div.attributes.date or "" }
  local wrap = function(inl)
    if #inl == 0 then return inl end
    return pandoc.Inlines({ pandoc.Span(inl, pandoc.Attr("", { name }, attrs)) })
  end
  return pandoc.Blocks(div.content):walk({
    Para = function(p) p.content = wrap(p.content); return p end,
    Plain = function(p) p.content = wrap(p.content); return p end,
    Header = function(h) h.content = wrap(h.content); return h end,
  })
end

-- A list item deleted whole: gone from the pages and LaTeX (not an empty bullet)
local function drop_deleted_items(list)
  if is_word then return nil end
  local kept = {}
  for _, item in ipairs(list.content) do
    local only = #item == 1 and item[1]
    if only and only.t == "Div" and only.classes:includes("insertion") and only.classes:includes("prose-item") and #only.content == 1
      and only.content[1].t == "Div" then only = only.content[1] end   -- (someone's new item, deleted by someone else)
    if not (only and only.t == "Div" and only.classes:includes("deletion") and only.classes:includes("prose-item")) then
      kept[#kept + 1] = item
    end
  end
  if #kept == 0 then return {} end
  list.content = kept
  return list
end

-- Alignment: a paragraph or heading aligned by hand (Div.prose-align, align=left|center|right|
-- justify), in a document justified, or left-aligned throughout (prose-ragged). Typst: a scoped
-- set rule; LaTeX: center, flushright, flushleft, or justified again in a ragged document; Word:
-- a bookmark (prosealign_<how>_<n>) at the paragraph's start, which exporting.py turns into its alignment
local ragged = false
local aligned_n = 0
local function aligned(div)
  local a = div.attributes.align
  if not a then return nil end
  if is_typst then
    -- (a heading justified by hand: the templates set headings ragged, which this show rule, nearer, overrides)
    local set = "#[#set par(justify: " .. (a == "justify" and "true" or "false") .. ")"
      .. (a == "justify" and "\n#show heading: set par(justify: true)" or "")
      .. ((a == "center" or a == "right") and ("\n#set align(" .. a .. ")") or "") .. "\n"
    local out = pandoc.Blocks({ pandoc.RawBlock("typst", set) })
    out:extend(div.content)
    out:insert(pandoc.RawBlock("typst", "]"))
    return out
  elseif is_latex then
    local open, close
    if a == "center" then open, close = "\\begin{center}", "\\end{center}"
    elseif a == "right" then open, close = "\\begin{flushright}", "\\end{flushright}"
    elseif a == "left" and not ragged then open, close = "\\begin{flushleft}", "\\end{flushleft}"
    elseif a == "justify" and ragged then open, close = "\\begingroup\\rightskip=0pt\\parfillskip=0pt plus 1fil\\relax", "\\par\\endgroup"
    end
    if not open then return div.content end
    local out = pandoc.Blocks({ pandoc.RawBlock("latex", open) })
    out:extend(div.content)
    out:insert(pandoc.RawBlock("latex", close))
    return out
  elseif is_word then
    local mark = function(inl)
      aligned_n = aligned_n + 1
      -- (Word's bookmark names: letters, digits and underscores only, or pandoc renames them)
      local out = pandoc.Inlines({ pandoc.Span({}, pandoc.Attr("prosealign_" .. a .. "_" .. aligned_n)) })
      out:extend(inl)
      return out
    end
    return pandoc.Blocks(div.content):walk({
      Para = function(p) p.content = mark(p.content); return p end,
      Plain = function(p) p.content = mark(p.content); return p end,
      Header = function(h) h.content = mark(h.content); return h end,
    })
  end
  return div.content
end

-- Layout ▸ Hyphenate on (prose-hyphenate): words broken with a hyphen where it helps, never in the
-- title, the authors or a heading. LaTeX: those get \hyphenpenalty=10000 of their own, inside
-- \texorpdfstring so none of it reaches the PDF's bookmarks or title (the templates provide it where
-- hyperref doesn't). Off, the whole document forbids it (the templates), and the LaTeX stays as it was.
local hyphenate = false
local NOHYPH_LATEX = "\\texorpdfstring{\\hyphenpenalty=10000\\relax}{}"

-- The author lines typed under the title, where they're printed (a Div.prose-authors: pandoc.js): no
-- word in them broken with a hyphen. Typst: a scoped rule; LaTeX (hyphenation on): a group that
-- forbids it; Word (on): a bookmark (prosenohyph_<n>) at each line's start, which
-- exporting.word_hyphenation turns into the paragraph's "Don't hyphenate"
local nohyph_n = 0
-- (text as words and spaces)
local function words_of(s)
  local out = pandoc.Inlines({})
  for w in s:gmatch("%S+") do
    if #out > 0 then out:insert(pandoc.Space()) end
    out:insert(pandoc.Str(w))
  end
  return out
end

-- (the author block made from Document Info, live: each line's role in "roles", so Word gets its
-- Author, Affiliation and Correspondence styles, which prose reads back into Document Info)
-- (an equal-contribution note, "†These authors contributed equally to this work.", takes the
-- Correspondence style, as Word's front matter has it: word_front)
local ROLE_STYLE = { author = "Author", affiliation = "Affiliation", correspondence = "Correspondence", equal = "Correspondence" }
local function styled_lines(div, blocks)
  local roles = {}
  for r in (div.attributes.roles or ""):gmatch("%S+") do roles[#roles + 1] = r end
  if not is_word or #roles == 0 then return blocks end
  local out = pandoc.Blocks({})
  for i, b in ipairs(blocks) do
    local style = ROLE_STYLE[roles[i] or ""]
    out:insert(style and pandoc.Div({ b }, pandoc.Attr("", {}, { ["custom-style"] = style })) or b)
  end
  return out
end

local function authors_block(div)
  if is_word and div.attributes.live == "true" and not hyphenate then return styled_lines(div, div.content) end
  if is_typst then
    -- (and not justified, as the title block isn't: a long author line keeps even spaces)
    local out = pandoc.Blocks({ pandoc.RawBlock("typst", "#[#set text(hyphenate: false)\n#set par(justify: false)\n") })
    out:extend(div.content)
    out:insert(pandoc.RawBlock("typst", "]"))
    return out
  elseif is_latex and hyphenate then
    local out = pandoc.Blocks({ pandoc.RawBlock("latex", "\\begingroup\\hyphenpenalty=10000\\relax") })
    out:extend(div.content)
    out:insert(pandoc.RawBlock("latex", "\\par\\endgroup"))
    return out
  elseif is_word and hyphenate then
    local mark = function(inl)
      nohyph_n = nohyph_n + 1
      local out = pandoc.Inlines({ pandoc.Span({}, pandoc.Attr("prosenohyph_" .. nohyph_n)) })
      out:extend(inl)
      return out
    end
    return styled_lines(div, pandoc.Blocks(div.content):walk({
      Para = function(p) p.content = mark(p.content); return p end,
      Plain = function(p) p.content = mark(p.content); return p end,
    }))
  end
  return div.content
end

-- The author details for co-authors to fill in (Div.prose-coauthor-details, a Word copy that asks for
-- it: pandoc.js): in Word, its label and a table, Author | ORCID | E-mail, blank where Document Info
-- has none (pandoc_io.py reads it back and takes it out); nothing elsewhere
local function coauthor_details(div)
  if not is_word then return {} end
  local ok, rows = pcall(pandoc.json.decode, div.attributes.rows or "[]")
  if not ok or type(rows) ~= "table" then return {} end
  local cell = function(s) return { pandoc.Plain(words_of(s or "")) } end
  local body = {}
  for _, r in ipairs(rows) do body[#body + 1] = { cell(r.name), cell(r.orcid), cell(r.email) } end
  local simple = pandoc.SimpleTable({}, { pandoc.AlignLeft, pandoc.AlignLeft, pandoc.AlignLeft }, { 0, 0, 0 },
    { cell("Author"), cell("ORCID"), cell("E-mail") }, body)
  local label = pandoc.Div({ pandoc.Para(words_of(div.attributes.label or "For co-authors")) }, pandoc.Attr("", {}, { ["custom-style"] = "Coauthor Details" }))
  return { label, pandoc.utils.from_simple_table(simple) }
end

-- The Supplementary Information: on the pages, after the main text from a new page under its own
-- title (exported alone, prose-part "supplement", the template's title is its title); its notes
-- labelled as the journal labels them (Supplementary Note 1: …); its headings unnumbered. (LaTeX: a
-- journal's file leaves it out: it goes as a PDF of its own.)
local GROUP_HEADING = { ["supplementary figures"] = true, ["supplementary tables"] = true, ["supplementary methods"] = true,
  ["supplementary notes"] = true, ["supplementary text"] = true, ["supplementary references"] = true, ["supplementary data"] = true,
  ["supplemental figures"] = true, ["supplemental tables"] = true, ["supplemental methods"] = true, ["supplemental references"] = true,
  ["supplementary information"] = true, ["supplemental information"] = true, ["supporting information"] = true,
  ["materials and methods"] = true, ["methods"] = true, ["figures"] = true, ["tables"] = true, ["references"] = true, ["contents"] = true }

local function supplement(div)
  if is_latex then return {} end
  local blocks = pandoc.Blocks({})
  -- (the pages: its own marker, from the editor, goes first, after the page break, so a page is
  -- known to start with it)
  local mark = nil
  local first = div.content[1]
  if first and first.t == "RawBlock" and first.format == "typst" and first.text:find("<blk>", 1, true) then
    mark = first
    div.content:remove(1)
  end
  -- (its notes: its top headings, except one set unnumbered or naming a group)
  local top = 9
  for _, b in ipairs(div.content) do if b.t == "Header" then top = math.min(top, b.level) end end
  local n = 0
  for _, b in ipairs(div.content) do
    if b.t == "Header" then
      local own = b.classes:includes("unnumbered")   -- (set unnumbered: not a note)
      if not own then b.classes:insert("unnumbered") end
      local name = pandoc.utils.stringify(b.content):lower():gsub("^%s+", ""):gsub("[%s.:]+$", "")
      if SUPP.note and b.level == top and not own and not GROUP_HEADING[name] then
        n = n + 1
        local num = (b.identifier ~= "" and numbers[b.identifier]) or tostring(n)
        local before, label = supp_legend("note", num)
        local text = (before == "" and label or (before .. "\u{00A0}" .. label)) .. ":"
        local content = pandoc.Inlines({ pandoc.Str(text), pandoc.Space() })
        content:extend(b.content)
        b.content = content
      end
    end
  end
  if part ~= "supplement" then
    if is_typst then
      local who = doc_authors and ("#v(0.3em)\n#align(center)[" .. doc_authors .. "]\n") or ""
      blocks:insert(pandoc.RawBlock("typst", "#pagebreak()"))
      if mark then blocks:insert(mark); mark = nil end
      blocks:insert(pandoc.RawBlock("typst", "#align(center)[#text(size: 1.35em, weight: \"bold\")[" .. SUPP_TITLE .. "]]\n"
        .. (doc_title and ("#v(0.2em)\n#align(center)[#text(size: 1.1em)[" .. write_inner({ pandoc.Plain(doc_title) }, "typst") .. "]]\n") or "")
        .. who .. "#v(1.2em)"))
    elseif is_word then
      blocks:insert(pandoc.RawBlock("openxml", '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'))
      blocks:insert(pandoc.Header(1, { pandoc.Str(SUPP_TITLE) }, pandoc.Attr("", { "unnumbered" })))
    end
  end
  if mark then blocks:insert(mark) end
  blocks:extend(div.content)
  return blocks
end

-- A supplementary data file: its label, title and legend, and the file's name
local function data_file(div)
  local id = div.identifier
  local before, num = supp_legend("data", numbers[id] or "?")
  local label = (before == "" and num or (before .. "\u{00A0}" .. num)) .. legend_sep
  local cap = pandoc.Inlines({})
  for _, b in ipairs(div.content) do if b.t == "Plain" or b.t == "Para" then cap:extend(b.content) end end
  local name = div.attributes.name or ""
  if is_typst then
    -- (in the Legend style, as the figures' and tables' legends: the template's caption-size and
    -- caption-fonts, from journals.py typst_variables)
    local vars = PANDOC_WRITER_OPTIONS.variables or {}
    local size, fonts = vars["caption-size"], vars["caption-fonts"]
    local set = (size and ("#set text(size: " .. tostring(size) .. "pt);") or "")
      .. (fonts and ("#set text(font: (" .. tostring(fonts) .. ", \"Arial\", \"Liberation Sans\"));") or "")
    return pandoc.RawBlock("typst", "#block(above: 1.4em, below: 1.4em, breakable: false)[" .. set .. "*" .. label .. "* "
      .. write_inner(hold_cites({ pandoc.Plain(cap) }), "typst") .. (name ~= "" and (" #text(fill: luma(90))[(" .. name:gsub("([%[%]#*_\\$<>@`])", "\\%1") .. ")]") or "") .. "]"
      .. (id ~= "" and (" <" .. id .. ">") or ""))
  end
  local inl = pandoc.Inlines({ pandoc.Strong({ pandoc.Str(label) }), pandoc.Space() })
  inl:extend(cap)
  if name ~= "" then inl:extend({ pandoc.Space(), pandoc.Str("(" .. name .. ")") }) end
  -- (Word: in Image Caption, the Legend style, as the figures' legends)
  if is_word then return pandoc.Div({ pandoc.Para(inl) }, pandoc.Attr("", {}, { ["custom-style"] = "Image Caption" })) end
  return pandoc.Para(inl)
end

-- The CRediT statement (Div.prose-credit, live: the editor's CRediT block, editor/src/credit.js):
-- ordinary paragraphs in the Author contributions section. In Word each paragraph starts with a
-- bookmark, prosecredit_<n>_<hash of the paragraph's text>, so a copy that comes back unchanged is
-- read as the block again (pandoc_io.credit_from_word); one a co-author edited stays their text.
local credit_n = 0
local function credit_hash(text)
  local h = 5381
  for i = 1, #text do h = (h * 33 + text:byte(i)) % 4294967296 end
  return string.format("%08x", h)
end
local function credit_block(div)
  if not is_word then return div.content end
  local out = pandoc.Blocks({})
  for _, b in ipairs(div.content) do
    if b.t == "Para" or b.t == "Plain" then
      credit_n = credit_n + 1
      local text = pandoc.utils.stringify(b):gsub("%s+", " "):gsub("^ ", ""):gsub(" $", "")
      local inl = pandoc.Inlines({ pandoc.Span({}, pandoc.Attr("prosecredit_" .. credit_n .. "_" .. credit_hash(text))) })
      inl:extend(b.content)
      out:insert(pandoc.Para(inl))
    else
      out:insert(b)
    end
  end
  return out
end

local function Div(div)
  if div.classes:includes("prose-align") then return aligned(div) end
  if div.classes:includes("prose-credit") then return credit_block(div) end
  if div.classes:includes("prose-authors") then return authors_block(div) end
  if div.classes:includes("prose-coauthor-details") then return coauthor_details(div) end
  if div.classes:includes("insertion") then return tracked_block(div, "insertion") end
  if div.classes:includes("deletion") then return tracked_block(div, "deletion") end
  if div.classes:includes("toc") then return contents_list(div) end
  if div.classes:includes("pagebreak") then
    if is_typst then return pandoc.RawBlock("typst", "#pagebreak()") end
    if is_latex then return pandoc.RawBlock("latex", "\\clearpage") end
    if is_word then return pandoc.RawBlock("openxml", '<w:p><w:r><w:br w:type="page"/></w:r></w:p>') end
    return {}
  end
  if div.classes:includes("landscape") then
    local open, close
    if is_typst then
      -- (one column, in a two-column template too: a landscape page is for a wide table or figure)
      open, close = pandoc.RawBlock("typst", "#page(flipped: true, columns: 1)["), pandoc.RawBlock("typst", "]")
    elseif is_latex then
      open, close = pandoc.RawBlock("latex", "\\begin{landscape}"), pandoc.RawBlock("latex", "\\end{landscape}")
    elseif is_word then
      open = pandoc.RawBlock("openxml", '<w:p><w:pPr><w:sectPr><w:pgSz w:w="' .. WORD_PAGE.w .. '" w:h="' .. WORD_PAGE.h .. '"/>' .. word_margins() .. '</w:sectPr></w:pPr></w:p>')
      close = pandoc.RawBlock("openxml", '<w:p><w:pPr><w:sectPr><w:pgSz w:w="' .. WORD_PAGE.h .. '" w:h="' .. WORD_PAGE.w .. '" w:orient="landscape"/>' .. word_margins() .. '</w:sectPr></w:pPr></w:p>')
    end
    local blocks = pandoc.Blocks({})
    if open then blocks:insert(open) end
    blocks:extend(div.content)
    if close then blocks:insert(close) end
    return blocks
  end
  if div.classes:includes("code-box") then return code_box(div) end
  if div.classes:includes("supplement") then return supplement(div) end
  if div.classes:includes("supplement-link") then return {} end   -- (its own file: exported on its own)
  if div.classes:includes("data-file") then return data_file(div) end
  local k = kind(div.identifier)
  if k == "tbl" or k == "stbl" or div.classes:includes("prose-table") then
    local out = pandoc.Blocks({})
    for _, b in ipairs(div.content) do
      if b.t == "Div" and b.classes:includes("table-notes") then
        out:extend(table_notes(b))
      else
        -- (a table without a number, prose-table: as it is)
        local from = nil
        if b.t == "Table" and k then
          b.identifier = div.identifier
          -- (its label set by hand: own_mark)
          if (is_typst or is_latex) and own_labels[div.identifier] ~= nil then
            b.caption = { long = own_mark(b.caption.long, div.identifier), short = b.caption.short }
          end
          if is_word then
            b.caption = { long = number_caption(b.caption.long, div.identifier), short = b.caption.short }
          elseif is_typst and supp_key(div.identifier) and numbers[div.identifier] then
            -- (a supplementary table, or one of Nature's Extended Data tables: a kind of its own, with the
            -- journal's words and the editor's number)
            local sk = supp_key(div.identifier)
            if sk == "extended_tbl" then uses_etbl = true end
            local before, num = supp_legend(sk, numbers[div.identifier])
            local src
            src, from = held_table(b)
            src = src:gsub(",%s*kind: table", ', kind: "' .. (sk == "extended_tbl" and "etbl" or "stbl") .. '", supplement: ' .. (before == "" and "none" or ("[" .. before .. "]"))
              .. ', numbering: _ => "' .. num:gsub('"', '\\"') .. '"', 1)
            b = pandoc.RawBlock("typst", src)
          elseif is_latex then
            -- (a supplementary or Extended Data table: its label and number set around its caption, latex_part)
            local open, close = latex_part(div.identifier, "table")
            if open then
              local tex = pandoc.write(pandoc.Pandoc({ b }), "latex")
              local at = tex:find("\\caption", 1, true)
              local after = at and tex:find("\\tabularnewline", at, true)
              if after then
                after = after + #"\\tabularnewline"
                b = pandoc.RawBlock("latex", tex:sub(1, at - 1) .. open .. "\n" .. tex:sub(at, after - 1) .. "\n" .. close .. tex:sub(after))
              end
            end
          end
          -- Filling the page, as a figure does: a table with no notes under it, not kept where it is
          -- (pin), that doesn't fit in what's left of the page and takes less than 0.6 of a page goes
          -- to the top or bottom of a page with its caption. One that fits stays where it is; a
          -- longer one stays in the text, where it can run on to the next page.
          local col = div.attributes["prose-col"]
          if is_typst and div.attributes.pin ~= "true" and #div.content == 1 and col ~= "wide" and col ~= "front" then
            local src = b.t == "RawBlock" and b.text or nil
            if not src then src, from = held_table(b) end
            -- (for the pages: where it landed, its caption's top and its table's end, as a figure's)
            local fpos = div.attributes["float-pos"]
            if fpos and fpos:match("^%d+$") then
              local marked, m = src:gsub("\n  , caption: %[", function()
                return " + [" .. place_mark("fle", fpos, ", pad: 0") .. "]\n  , caption: [" .. place_mark("flt", fpos)
              end, 1)
              if m == 1 then src = marked end
            end
            local floating, n = src:gsub("#figure%(", "#figure(\n  placement: auto,", 1)
            if n == 1 then
              b = pandoc.RawBlock("typst", room_mark()
                .. (col == "body" and ("  let width = " .. COLS.width .. "mm\n") or "")
                .. "  let fixed = [" .. src .. "]\n"
                .. "  let h = measure(width: width, fixed).height\n"
                .. "  if h + 1.2em.to-absolute() > free and h < 0.6 * (page.height - ends) [" .. floating .. "] else { fixed }\n"
                .. "}")
            end
          end
        end
        local unseen = from and b.t == "RawBlock" and unseen_cites(b.text, from)
        if unseen then out:insert(unseen) end
        out:insert(b)
      end
    end
    -- Two columns (section 9): a table wider than a column across both, at the top or bottom of a
    -- page with its notes (a long one, in Typst, stays in the text and runs on); one in a column as a
    -- float of its column. (LaTeX's longtable can't run in two columns: it's set in a box the
    -- column's or the page's width, prosecoltable and prosewidetable in the template.)
    if is_latex and k and own_labels[div.identifier] ~= nil then
      out:insert(1, pandoc.RawBlock("latex", "\\begingroup" .. own_latex_setup(div.identifier, "table")))
      out:insert(pandoc.RawBlock("latex", "\\endgroup"))
    end
    local col = div.attributes["prose-col"]
    if col == "wide" and is_typst then
      out:insert(1, pandoc.RawBlock("typst", "#prose-wide["))
      out:insert(pandoc.RawBlock("typst", "]"))
    elseif (col == "wide" or col == "body") and is_latex then
      local env = col == "wide" and "prosewidetable" or "prosecoltable"
      out:insert(1, pandoc.RawBlock("latex", "\\begin{" .. env .. "}[" .. (div.attributes.pin == "true" and "!htbp" or "tbp") .. "]"))
      out:insert(pandoc.RawBlock("latex", "\\end{" .. env .. "}"))
    end
    return out
  end
end

-- Word: text in another font or size becomes a run style named for both ("Prose font: Arial;
-- size: 14pt"), with an inner size change keeping the outer font; prose gives those styles their
-- fonts after pandoc writes the file (exporting.word_fonts)
local CONTAINERS = { Emph = true, Strong = true, Underline = true, Strikeout = true, Superscript = true,
  Subscript = true, SmallCaps = true, Link = true, Quoted = true, Span = true }

local function style_name(look)
  local parts = {}
  if look.font then parts[#parts + 1] = "font: " .. look.font end
  if look.size then parts[#parts + 1] = "size: " .. look.size .. "pt" end
  if look.highlight then parts[#parts + 1] = "highlight: " .. look.highlight end
  if look.color then parts[#parts + 1] = "color: " .. look.color end
  if look.caps then parts[#parts + 1] = "caps" end
  return "Prose " .. table.concat(parts, "; ")
end

-- (a highlight, colour or capitals inside text given a font or size, or the other way round, takes
-- both: a run has one style)
local function word_fonts(inlines, look)
  look = look or {}
  local out = pandoc.Inlines({})
  for _, el in ipairs(inlines) do
    local a = el.t == "Span" and el.attributes or nil
    if a and not a["custom-style"] and (a.font or a.size or a.highlight or a.color or a.caps == "true") then
      local inner = { font = a.font or look.font, size = a.size or look.size, highlight = a.highlight or look.highlight,
        color = a.color or look.color, caps = (a.caps == "true") or look.caps }
      out:insert(pandoc.Span(word_fonts(el.content, inner), { ["custom-style"] = style_name(inner) }))
    else
      if CONTAINERS[el.t] then el.content = word_fonts(el.content, look) end
      out:insert(el)
    end
  end
  return out
end

-- 6. Figures again together under "Figures" at the end (a house template's habit, PDF and LaTeX):
-- each figure placed in the text gets a copy at the end of the section headed "Figures" (made at
-- the end of the document if there's none). A figure already under that heading isn't repeated.
local function add_repeats(doc)
  local at, level
  for i, b in ipairs(doc.blocks) do
    if b.t == "Header" and pandoc.utils.stringify(b.content):lower():match("^%s*figures%s*$") then at, level = i, b.level end
  end
  local stop = #doc.blocks
  if at then
    for i = at + 1, #doc.blocks do
      local b = doc.blocks[i]
      if b.t == "Header" and b.level <= level then stop = i - 1; break end
    end
  end
  local copies = pandoc.Blocks({})
  local function copy(f)
    if f.identifier ~= "" and numbers[f.identifier] then
      local c = f:clone()
      c.identifier = ""
      c.classes:insert("prose-again")
      c.attributes["number"] = tostring(numbers[f.identifier])
      c.attributes["again-of"] = f.identifier
      copies:insert(c)
    end
  end
  for i, b in ipairs(doc.blocks) do
    if not at or i < at or i > stop then
      -- (walk_block looks only inside a block: a figure that is the block itself is taken here)
      if b.t == "Figure" then copy(b) else pandoc.walk_block(b, { Figure = copy }) end
    end
  end
  if #copies == 0 then return doc end
  if at then
    for j = #copies, 1, -1 do table.insert(doc.blocks, stop + 1, copies[j]) end
  else
    doc.blocks:insert(pandoc.Header(1, { pandoc.Str("Figures") }))
    doc.blocks:extend(copies)
  end
  return doc
end

-- 7. A dissertation (prose-thesis)
-- Each chapter's citations formatted on their own (prose-chapter-refs: pandoc's citeproc run per
-- chapter, here, after cross-references are made), its own reference list at its end under an
-- unnumbered "References", its ids kept apart from other chapters'
local chapter_refs = false

local function chapter_citations(doc)
  local groups, cur = {}, {}
  for _, b in ipairs(doc.blocks) do
    if is_chapter(b) and #cur > 0 then groups[#groups + 1] = cur; cur = {} end
    cur[#cur + 1] = b
  end
  if #cur > 0 then groups[#groups + 1] = cur end
  local out = pandoc.Blocks({})
  for gi, g in ipairs(groups) do
    local blocks = pandoc.Blocks(g)
    local cites = false
    blocks:walk({ Cite = function() cites = true end })
    if not cites then
      out:extend(blocks)
    else
      local meta = {}
      for k, v in pairs(doc.meta) do meta[k] = v end
      meta["reference-section-title"] = pandoc.MetaInlines({ pandoc.Str("References") })
      -- (each citation's form: citeforms.lua, either side of citeproc)
      local cf = dofile(pandoc.path.join({ pandoc.path.directory(PANDOC_SCRIPT_FILE), "citeforms.lua" }))
      local done = cf.after(pandoc.utils.citeproc(cf.before(pandoc.Pandoc(blocks, meta))))
      local sfx = "-c" .. gi
      done = done:walk({
        Header = function(h)
          if h.identifier == "bibliography" then
            h.level = 2
            h.identifier = "bibliography" .. sfx
            if not h.classes:includes("unnumbered") then h.classes:insert("unnumbered") end
            -- (a chapter's reference list starts a new page, as every reference list does:
            -- after_citeproc.lua. Typst's weak break and LaTeX's \clearpage add none at a page's top;
            -- Word: "page break before" on the heading, from the bookmark: exporting.word_page_breaks)
            if is_typst then return { pandoc.RawBlock("typst", "#pagebreak(weak: true)"), h } end
            if is_latex then return { pandoc.RawBlock("latex", "\\clearpage"), h } end
            if is_word then
              local c = h.content
              c:insert(1, pandoc.Span({}, pandoc.Attr("prosepagebreak_c" .. gi)))
              h.content = c
            end
            return h
          end
        end,
        Div = function(d)
          if d.identifier == "refs" or d.identifier:match("^ref%-") then
            d.identifier = d.identifier .. sfx
            -- (a reference list single-spaced, as UC Davis has it)
            if d.identifier == "refs" .. sfx and is_typst then
              return { pandoc.RawBlock("typst", "#single["), d, pandoc.RawBlock("typst", "]") }
            end
            return d
          end
        end,
        Link = function(l) if l.target:match("^#ref%-") then l.target = l.target .. sfx; return l end end,
        -- (each citation as its formatted text: writers would otherwise write it as their own citation)
        Cite = function(c) return c.content end,
      })
      out:extend(done.blocks)
    end
  end
  doc.blocks = out
  doc.meta.bibliography = nil
  doc.meta.csl = nil
  return doc
end

-- The front matter as a dissertation has it: the dedication on a page of its own (Typst), the
-- abstract after the contents and lists (the title above it, as UC Davis abstracts have), the text
-- numbered 1, 2… from Chapter 1 (Typst); for LaTeX, the class makes these pages from the title,
-- abstract, dedication and acknowledgments, so they go to it and leave the text
local function section_at(blocks, i)
  local j = i + 1
  -- (a front-matter section ends at the next Heading 1, or at a contents list)
  while j <= #blocks and not (blocks[j].t == "Header" and blocks[j].level == 1)
    and not (blocks[j].t == "Div" and blocks[j].classes:includes("toc")) do j = j + 1 end
  return j - 1
end

local function heading_is(b, names)
  if b.t ~= "Header" or b.level ~= 1 then return false end
  local t = pandoc.utils.stringify(b.content):lower():gsub("^%s+", ""):gsub("%s+$", "")
  for _, n in ipairs(names) do if t == n then return true end end
  return false
end

-- The dissertation's own details (Document Info): text, with a stand-in where not filled in
local function thesis_field(meta, key, default)
  local th = meta.thesis
  local v = th and th[key]
  if v == nil then return default end
  local s = pandoc.utils.stringify(v)
  return s ~= "" and s or default
end

local function thesis_committee(meta)
  local out = {}
  local th = meta.thesis
  for _, m in ipairs((th and th.committee) or {}) do
    local name = pandoc.utils.stringify(type(m) == "table" and m.name or m)
    if name ~= "" then out[#out + 1] = { name = name, chair = type(m) == "table" and m.chair == true } end
  end
  if #out == 0 then out = { { name = "Committee Chair", chair = true }, { name = "Committee Member" }, { name = "Committee Member" } } end
  return out
end

-- Word: the title page as the class has it (committee names under blank signature lines) and the
-- copyright page, before the text
local function word_title_pages(meta)
  local function para(text, o)
    o = o or {}
    local rpr = o.sc and "<w:rPr><w:smallCaps/></w:rPr>" or ""
    local border = o.line and '<w:pBdr><w:top w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr>' or ""
    local ind = o.line and '<w:ind w:left="1800" w:right="1800"/>' or ""
    return '<w:p><w:pPr>' .. border .. '<w:spacing w:before="' .. (o.before or 0) .. '" w:after="' .. (o.after or 200) .. '" w:line="240" w:lineRule="auto"/>'
      .. ind .. '<w:jc w:val="center"/></w:pPr><w:r>' .. rpr .. '<w:t xml:space="preserve">' .. xml_escape(text) .. '</w:t></w:r></w:p>'
  end
  local year = thesis_field(meta, "year", os.date("%Y"))
  local name = thesis_field(meta, "name", "Your Full Name")
  local parts = { para(meta.title and pandoc.utils.stringify(meta.title) or "Title of the Dissertation", { before = 1200 }),
    -- (Graduate Studies' Sample Title Page, 2026-11-16: the name and DISSERTATION in capitals and single
    -- spaced, no earlier degrees, one text size, nothing bold)
    para("By"), para(name:upper(), { after = 0 }) }
  for _, t in ipairs({ { "DISSERTATION" }, { "Submitted in partial satisfaction of the requirements for the degree of" },
      { thesis_field(meta, "degree", "Doctor of Philosophy"):upper() }, { "in" }, { thesis_field(meta, "major", "Official Name of Major") },
      { "in the" }, { "OFFICE OF GRADUATE STUDIES" }, { "of the" }, { "UNIVERSITY OF CALIFORNIA" }, { "DAVIS" }, { "Approved:" } }) do
    parts[#parts + 1] = para(t[1], { sc = t[2] })
  end
  for _, m in ipairs(thesis_committee(meta)) do parts[#parts + 1] = para(m.name .. (m.chair and ", Chair" or ""), { line = true, before = 480 }) end
  parts[#parts + 1] = para("Committee in Charge", { before = 240 })
  parts[#parts + 1] = para(year)
  parts[#parts + 1] = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
  if not (meta.thesis and meta.thesis.nocopyright == true) then
    parts[#parts + 1] = para("Copyright © " .. year .. " by", { before = 4800 })
    parts[#parts + 1] = para(name)
    parts[#parts + 1] = para("All rights reserved.")
    parts[#parts + 1] = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>'
  end
  return pandoc.RawBlock("openxml", table.concat(parts))
end

local function thesis_front(doc)
  local blocks = doc.blocks
  local first = nil
  for i, b in ipairs(blocks) do if is_chapter(b) then first = i; break end end
  local front_end = (first or (#blocks + 1)) - 1
  -- A list with nothing in it is left out, as the class leaves it out (no empty pages)
  local figs, tabs = 0, 0
  doc:walk({
    Figure = function(f) if not f.classes:includes("prose-again") then figs = figs + 1 end end,
    Div = function(d) if kind(d.identifier) == "tbl" then tabs = tabs + 1 end end,
  })
  local function empty_list(b)
    if b.t ~= "Div" or not b.classes:includes("toc") then return false end
    local k = b.attributes.kind
    return (k == "figures" and figs == 0) or (k == "tables" and tabs == 0)
  end
  if is_latex then
    -- To the class: the dedication and acknowledgments (out of the text), not the contents lists
    -- (the class makes them: the lists only where the front matter has them, with something in them)
    local out = pandoc.Blocks({})
    local lists = {}
    local i = 1
    while i <= #blocks do
      local b = blocks[i]
      if empty_list(b) then
        i = i + 1
      elseif i <= front_end and heading_is(b, { "dedication" }) then
        local j = section_at(blocks, i)
        doc.meta.dedication = pandoc.MetaBlocks(pandoc.Blocks({ table.unpack(blocks, i + 1, j) }))
        i = j + 1
      elseif i <= front_end and heading_is(b, { "acknowledgments", "acknowledgements" }) then
        local j = section_at(blocks, i)
        doc.meta.acknowledgments = pandoc.MetaBlocks(pandoc.Blocks({ table.unpack(blocks, i + 1, j) }))
        i = j + 1
      elseif i <= front_end and b.t == "Div" and b.classes:includes("toc") then
        lists[b.attributes.kind or "contents"] = true
        i = i + 1
      else
        out:insert(b)
        i = i + 1
      end
    end
    doc.blocks = out
    if not lists.figures then doc.meta["thesis-nofigureslist"] = true end
    if not lists.tables then doc.meta["thesis-notableslist"] = true end
    -- (the committee as the class takes it: five names, the chair first, empty ones at the end)
    local names = {}
    for _, m in ipairs(thesis_committee(doc.meta)) do names[#names + 1] = "{" .. write_inner({ pandoc.Plain({ pandoc.Str(m.name) }) }, "latex") .. "}" end
    while #names < 5 do names[#names + 1] = "{}" end
    doc.meta["thesis-committee"] = pandoc.MetaInlines({ pandoc.RawInline("latex", table.concat(names, "", 1, 5)) })
    return doc
  end
  local out = pandoc.Blocks({})
  if is_word then out:insert(word_title_pages(doc.meta)) end
  -- The abstract: before the acknowledgments (else before Chapter 1), after the contents and lists
  local abstract = doc.meta.abstract
  local abs_blocks = nil
  if abstract then
    abs_blocks = pandoc.Blocks({ pandoc.Header(1, { pandoc.Str("Abstract") }, pandoc.Attr("abstract", { "unnumbered" })) })
    if doc.meta.title then
      local t = pandoc.Inlines(doc.meta.title)
      if is_typst then
        abs_blocks:insert(pandoc.RawBlock("typst", "#align(center)[" .. write_inner({ pandoc.Plain(t) }, "typst") .. "]"))
      else
        abs_blocks:insert(pandoc.Para(t))
      end
    end
    local ty = pandoc.utils.type(abstract)
    if ty == "Blocks" then
      abs_blocks:extend(abstract)
    elseif ty == "Inlines" then
      abs_blocks:insert(pandoc.Para(abstract))
    else
      abs_blocks:insert(pandoc.Para({ pandoc.Str(pandoc.utils.stringify(abstract)) }))
    end
    doc.meta.abstract = nil
  end
  local placed = false
  local i = 1
  while i <= #blocks do
    local b = blocks[i]
    if not placed and abs_blocks and (i == first or (i <= front_end and heading_is(b, { "acknowledgments", "acknowledgements" }))) then
      out:extend(abs_blocks)
      placed = true
    end
    if i == first and is_typst then
      out:insert(pandoc.RawBlock("typst", "#pagebreak(weak: true)\n#set page(numbering: \"1\")\n#counter(page).update(1)"))
    end
    if i <= front_end and is_typst and heading_is(b, { "dedication" }) then
      -- (a page of its own, centred, without the heading)
      local j = section_at(blocks, i)
      out:insert(pandoc.RawBlock("typst", "#page(numbering: \"i\")[#set align(center + horizon)\n#set par(first-line-indent: 0pt)"))
      out:extend(pandoc.Blocks({ table.unpack(blocks, i + 1, j) }))
      out:insert(pandoc.RawBlock("typst", "]"))
      i = j + 1
    elseif i <= front_end and is_word and heading_is(b, { "dedication" }) then
      -- (Word: the same, after the title pages' page break and before the contents' own; the
      -- reference document's Dedication style centres it)
      local j = section_at(blocks, i)
      out:insert(pandoc.RawBlock("openxml", '<w:p><w:pPr><w:spacing w:before="4320"/></w:pPr></w:p>'))
      out:insert(pandoc.Div(pandoc.Blocks({ table.unpack(blocks, i + 1, j) }), pandoc.Attr("", {}, { ["custom-style"] = "Dedication" })))
      i = j + 1
    elseif empty_list(b) then
      i = i + 1
    else
      out:insert(b)
      i = i + 1
    end
  end
  if abs_blocks and not placed then out:extend(abs_blocks) end
  doc.blocks = out
  return doc
end

local function meta_text(doc, key)
  local v = doc.meta[key]
  return v and pandoc.utils.stringify(v) or nil
end

-- The parts the journal doesn't use, left out (a heading marked prose-unused and everything under
-- it, to the next heading of its level or above), and the headings it doesn't print (prose-headless:
-- Nature's opening), marked by the editor (editor/src/structure.js) for the pages and the exports
local function journal_sections(blocks)
  local out = pandoc.Blocks({})
  local skipping = nil
  for _, b in ipairs(blocks) do
    if skipping and b.t == "Header" and b.level <= skipping then skipping = nil end
    if not skipping then
      if b.t == "Header" and b.classes:includes("prose-unused") then
        skipping = b.level
      elseif not (b.t == "Header" and b.classes:includes("prose-headless")) then
        out:insert(b)
      end
    end
  end
  return out
end

-- The reference list under the document's References heading, wherever the journal's order puts it
-- (citeproc, which runs after this filter, fills a #refs Div; without one it adds the list at the end)
local REF_HEADINGS = { ["references"] = true, ["literature cited"] = true, ["references and notes"] = true, ["bibliography"] = true }
local function refs_under_heading(blocks)
  for _, b in ipairs(blocks) do if b.t == "Div" and b.identifier == "refs" then return blocks end end
  for i, b in ipairs(blocks) do
    if b.t == "Header" and b.level == 1 then
      local t = pandoc.utils.stringify(b.content):lower():gsub("^%s+", ""):gsub("%s+$", "")
      if REF_HEADINGS[t] then
        blocks:insert(i + 1, pandoc.Div({}, pandoc.Attr("refs")))
        return blocks
      end
    end
  end
  return blocks
end

-- (LaTeX with BibTeX, above: the References heading among the top-level blocks, when anything is cited)
local function mark_refs_heading(blocks)
  local cited = false
  pandoc.Blocks(blocks):walk({ Cite = function() cited = true end })
  if not cited then return blocks end
  for i, b in ipairs(blocks) do
    if b.t == "Header" and b.level == 1 then
      local t = pandoc.utils.stringify(b.content):lower():gsub("^%s+", ""):gsub("%s+$", "")
      if REF_HEADINGS[t] then
        blocks:insert(i + 1, pandoc.RawBlock("latex", "%prose-references-end"))
        blocks:insert(i, pandoc.RawBlock("latex", "%prose-references-begin"))
        return blocks
      end
    end
  end
  return blocks
end

-- A submission's manuscript whose figures go as files of their own (prose-figures=separate): the
-- figures taken out, their legends together under "Figure legends" after the references, as the
-- journal numbers them; tables after them where the journal wants them at the end (prose-tables=end)
local function legends_at_end(doc, figures_too, tables_too)
  local legends, tables = pandoc.Blocks({}), pandoc.Blocks({})
  doc = doc:walk({
    Figure = function(f)
      if not figures_too then return nil end
      if f.classes:includes("prose-again") then return {} end
      local label = own_labels[f.identifier] or (part_label(f.identifier, LABEL.fig, "\u{00A0}") .. legend_sep)
      local inl = pandoc.Inlines(label ~= "" and { pandoc.Strong({ pandoc.Str(label) }), pandoc.Space() } or {})
      inl:extend(pandoc.utils.blocks_to_inlines(f.caption.long))
      legends:insert(pandoc.Para(inl))
      return {}
    end,
    Div = function(d)
      if tables_too and kind(d.identifier) == "tbl" then tables:insert(d); return {} end
      return nil
    end,
  })
  if #legends == 0 and #tables == 0 then return doc end
  -- (after the reference list: citeproc fills a #refs Div, else it would put the list after these)
  local has_refs = false
  doc.blocks:walk({ Div = function(d) if d.identifier == "refs" then has_refs = true end end })
  if citeproc and not has_refs then
    doc.blocks:insert(pandoc.Header(1, { pandoc.Str("References") }, pandoc.Attr("", { "unnumbered" })))
    doc.blocks:insert(pandoc.Div({}, pandoc.Attr("refs")))
  end
  if #legends > 0 then
    doc.blocks:insert(pandoc.Header(1, { pandoc.Str("Figure"), pandoc.Space(), pandoc.Str("legends") }, pandoc.Attr("", { "unnumbered" })))
    doc.blocks:extend(legends)
  end
  if #tables > 0 then
    doc.blocks:insert(pandoc.Header(1, { pandoc.Str("Tables") }, pandoc.Attr("", { "unnumbered" })))
    doc.blocks:extend(tables)
  end
  return doc
end

-- A supplement whose figures go as files of their own with only their legends left in it
-- (prose-figures=legends: the Submission Package's choice): each figure's picture taken out, its
-- legend left where the figure was, numbered as the journal numbers it
local function legends_in_place(doc)
  return doc:walk({
    Figure = function(f)
      if f.classes:includes("prose-again") then return {} end
      local out = pandoc.Blocks({})
      for _, b in ipairs(number_caption(pandoc.Blocks(f.caption.long), f.identifier)) do
        out:insert(b.t == "Plain" and pandoc.Para(b.content) or b)
      end
      return out
    end,
  })
end

-- An export with its figures' pictures or legends left out (prose-leave-pictures, prose-leave-legends:
-- the two choices an export asks, exporting.with_figure_choices), every part's figures alike:
--   pictures out: each legend where its figure was, in the Legend style, or (prose-legends-end: a
--     journal whose manuscripts list them at the end, never in a supplement) under "Figure legends"
--     (legends_at_end), and no gap: a heading with only such figures under it goes too, and a page
--     break left beside another
--   legends out: each picture with its label alone ("Figure 2"), so the text's references still find it
--   both out: nothing of the figures; the text's references stay, as text, with their numbers
-- Returns the document, and whether its legends are to be listed at the end.
local function legend_block(f)
  local long = f.caption.long
  if #long == 0 or pandoc.utils.stringify(long) == "" then return {} end
  local out = pandoc.Blocks({})
  for _, b in ipairs(number_caption(pandoc.Blocks(long), f.identifier)) do
    out:insert(b.t == "Plain" and pandoc.Para(b.content) or b)
  end
  if is_word then return { pandoc.Div(out, pandoc.Attr("", {}, { ["custom-style"] = "Image Caption" })) } end
  if is_typst then
    -- (the template's caption-size and caption-fonts, as data_file has them)
    local vars = PANDOC_WRITER_OPTIONS.variables or {}
    local size, fonts = vars["caption-size"], vars["caption-fonts"]
    out:insert(1, pandoc.RawBlock("typst", "#block(width: 100%, above: 1.4em, below: 1.4em)["
      .. (size and ("#set text(size: " .. tostring(size) .. "pt);") or "")
      .. (fonts and ("#set text(font: (" .. tostring(fonts) .. ", \"Arial\", \"Liberation Sans\"));") or "")))
    out:insert(pandoc.RawBlock("typst", "]"))
  elseif is_latex then
    out:insert(1, pandoc.RawBlock("latex", "\\par\\medskip\\begingroup\\small\\setlength{\\parindent}{0pt}"))
    out:insert(pandoc.RawBlock("latex", "\\par\\endgroup\\medskip"))
  end
  return out
end

-- The references to figures that have gone from the pages: their text, no link to follow (\ref would
-- print ??, and Typst stop)
local function unlink_figures(doc)
  doc:walk({ Figure = function(f) if f.identifier ~= "" then present[f.identifier] = nil end end })
end

local function is_pagebreak(b) return b.t == "Div" and b.classes:includes("pagebreak") end

-- The headings that had only figures under them, and page breaks left side by side, taken out (all: a
-- house template's empty "Figures" heading too, which its repeated figures would have filled)
local function close_gaps(blocks, repeats)
  local function nothing(b)
    return b.t == "Figure" or is_pagebreak(b) or ((b.t == "Para" or b.t == "Plain") and #b.content == 0)
  end
  local drop = {}
  for i = #blocks, 1, -1 do
    local h = blocks[i]
    if h.t == "Header" then
      local figs, only = 0, true
      for j = i + 1, #blocks do
        local b = blocks[j]
        if b.t == "Header" and b.level <= h.level then break end
        if b.t == "Figure" then figs = figs + 1
        elseif not nothing(b) and not drop[j] then only = false; break end
      end
      if only and (figs > 0 or (repeats and pandoc.utils.stringify(h.content):lower():match("^%s*figures%s*$"))) then
        drop[i] = true
        if h.identifier ~= "" then present[h.identifier] = nil end
      end
    end
  end
  local out = pandoc.Blocks({})
  for i, b in ipairs(blocks) do
    if not drop[i] then out:insert(b) end
  end
  return out
end

local function leave_out_figures(doc, pictures, legends)
  if not pictures then
    if not legends then return doc, false end
    return doc:walk({ Figure = function(f)
      local id = f.identifier
      local own = own_labels[id]
      if own == nil and numbers[id] then own = part_label(id, LABEL.fig, "\u{00A0}"); own_labels[id] = own end
      legend_titles[id] = nil
      f.caption = { long = pandoc.Blocks({ pandoc.Plain({}) }) }
      -- (Word's picture description is the legend's words when it has no alt text of its own: not here)
      return f:walk({ Image = function(i) i.caption = own and pandoc.Inlines({ pandoc.Str(own) }) or pandoc.Inlines({}); return i end })
    end }), false
  end
  unlink_figures(doc)
  local at_end = not legends and part ~= "supplement" and meta_text(doc, "prose-legends-end") == "true"
  if legends or at_end then
    doc.blocks = close_gaps(doc.blocks, repeat_figures)
    doc = doc:walk({ Div = function(d)
      if d.classes:includes("supplement") then d.content = close_gaps(d.content, false); return d end
    end })
  end
  if at_end then return doc, true end
  -- (a legend whose figure was typed straight after a heading: after the paragraph under it, or it
  -- would stand between the heading and its text)
  if not legends then
    local b = doc.blocks
    local function is_text(x)   -- (Word: a paragraph in a style of its own, paragraph_indents)
      if x and x.t == "Div" and x.attributes["custom-style"] and #x.content == 1 then x = x.content[1] end
      return x and x.t == "Para" and #x.content > 0
    end
    for i = 1, #b do
      local j = i + 1
      while b[i].t == "Header" and b[j] and b[j].t == "Figure" do j = j + 1 end
      if j > i + 1 and is_text(b[j]) then
        local text = b[j]
        b:remove(j)
        b:insert(i + 1, text)
      end
    end
  end
  doc = doc:walk({ Figure = function(f) if legends then return {} end return legend_block(f) end })
  local out = pandoc.Blocks({})
  for _, b in ipairs(doc.blocks) do
    if not (is_pagebreak(b) and #out > 0 and is_pagebreak(out[#out])) then out:insert(b) end
  end
  while legends and #out > 0 and is_pagebreak(out[#out]) do out:remove(#out) end
  doc.blocks = out
  return doc, false
end

-- A journal that asks for each figure's alt text under its legend (Horticulture Research:
-- prose-alt-caption): "Alt text: …" ends the legend, on a line of its own (in LaTeX's \caption, which
-- can't hold a line break safely, after a space)
local function alt_under_caption(f)
  local alt
  f:walk({ Image = function(i) alt = alt or i.attributes.alt end })
  if not alt or alt == "" or #f.caption.long == 0 then return nil end
  local last = f.caption.long[#f.caption.long]
  if last.content == nil then return nil end
  local add = pandoc.Inlines({ is_latex and pandoc.Space() or pandoc.LineBreak(),
    pandoc.Emph({ pandoc.Str("Alt"), pandoc.Space(), pandoc.Str("text:") }), pandoc.Space() })
  add:extend(pandoc.Inlines(alt))
  last.content:extend(add)
  return f
end

-- A passage's end marker goes before its last word: after a paragraph's last word it would sit at
-- the start of the next line
local function end_markers_back(inl)
  local at = {}
  for i = 2, #inl do
    if inl[i].t == "Span" and inl[i].classes:includes("lineref-end") then at[#at + 1] = i end
  end
  for n = #at, 1, -1 do   -- (each moved once, the last first, so the others' places hold)
    local i = at[n]
    local el = inl[i]
    local k = i - 1
    if inl[k].t == "Space" and k > 1 then k = k - 1 end
    if inl[k].t == "Str" then
      table.remove(inl, i)
      table.insert(inl, k, el)
    end
  end
  return inl
end

-- Word: the front matter as the journal's PDF prints it, in the order title, authors, affiliations,
-- abstract. pandoc's Word writer prints only "author", which prose doesn't send (it sends authors and
-- affiliations, as the LaTeX templates take them), so Word would lose them: here they become an
-- "Author" paragraph (each name with its affiliation numbers in superscript, * for a corresponding
-- author), an "Affiliation" paragraph for each affiliation and a "Correspondence" line with the
-- corresponding authors' e-mails. The abstract moves from the document's information into the text
-- after them, under the journal's own name for it (prose-abstract-label: "Abstract", "Summary").
-- Authors typed under the title (Div.prose-authors) are printed as typed, and the abstract follows them.

local function meta_true(v)
  if v == true then return true end
  if v == nil or v == false then return false end
  return pandoc.utils.stringify(v) == "true"
end

local function word_front(doc)
  local front = pandoc.Blocks({})
  local typed_at = nil
  -- (the table for co-authors, if this copy has one: after the authors, before the abstract)
  local details = nil
  for i, b in ipairs(doc.blocks) do
    if b.t == "Div" and b.classes:includes("prose-coauthor-details") then details = b; doc.blocks:remove(i); break end
  end
  for i, b in ipairs(doc.blocks) do
    if b.t == "Div" and b.classes:includes("prose-authors") then typed_at = i; break end
  end
  local authors = doc.meta.authors
  if not typed_at and type(authors) == "table" and #authors > 0 then
    local names, emails = pandoc.Inlines({}), {}
    for _, a in ipairs(authors) do
      local name = (pandoc.utils.stringify(a.given or "") .. " " .. pandoc.utils.stringify(a.family or "")):gsub("^%s+", ""):gsub("%s+$", "")
      if name ~= "" then
        if #names > 0 then names:insert(pandoc.Str(",")); names:insert(pandoc.Space()) end
        names:extend(words_of(name))
        local sup = pandoc.utils.stringify(a.affiliation or ""):gsub("%s+", "")
        -- (an equal-contribution number goes with the affiliations' (Cell Press), a mark after the *:
        -- pandoc_io.equal_meta)
        local eqn = pandoc.utils.stringify(a["equal-number"] or "")
        if eqn ~= "" then sup = sup ~= "" and (sup .. "," .. eqn) or eqn end
        if meta_true(a.corresponding) then
          sup = sup .. "*"
          local email = a.email and pandoc.utils.stringify(a.email) or ""
          if email ~= "" then emails[#emails + 1] = email end
        end
        sup = sup .. pandoc.utils.stringify(a["equal-mark"] or "")
        if sup ~= "" then names:insert(pandoc.Superscript({ pandoc.Str(sup) })) end
      end
    end
    if #names > 0 then
      front:insert(pandoc.Div({ pandoc.Para(names) }, pandoc.Attr("", {}, { ["custom-style"] = "Author" })))
      for _, f in ipairs(type(doc.meta.affiliations) == "table" and doc.meta.affiliations or {}) do
        local id = pandoc.utils.stringify(f.id or "")
        local name = pandoc.utils.stringify(f.name or "")
        if name ~= "" then
          local inl = pandoc.Inlines({})
          if id ~= "" then inl:insert(pandoc.Superscript({ pandoc.Str(id) })) end
          inl:extend(words_of(name))
          front:insert(pandoc.Div({ pandoc.Para(inl) }, pandoc.Attr("", {}, { ["custom-style"] = "Affiliation" })))
        end
      end
      -- (the equal-contribution notes, "†These authors contributed equally to this work.", in the
      -- Correspondence style: after the correspondence line, or before it where the journal has
      -- them there, as numbered ones: pandoc_io.equal_meta)
      local notes = pandoc.Blocks({})
      for _, n in ipairs(type(doc.meta["prose-equal-notes"]) == "table" and doc.meta["prose-equal-notes"] or {}) do
        local inl = pandoc.Inlines({ pandoc.Superscript({ pandoc.Str(pandoc.utils.stringify(n.mark or "")) }) })
        inl:extend(words_of(pandoc.utils.stringify(n.text or "")))
        notes:insert(pandoc.Div({ pandoc.Para(inl) }, pandoc.Attr("", {}, { ["custom-style"] = "Correspondence" })))
      end
      local before = meta_true(doc.meta["prose-equal-before"])
      if before then front:extend(notes) end
      if #emails > 0 then
        local line = words_of("*Corresponding author" .. (#emails > 1 and "s" or "") .. ". E-mail: ")
        line:insert(pandoc.Space())
        for i, e in ipairs(emails) do
          if i > 1 then line:insert(pandoc.Str(",")); line:insert(pandoc.Space()) end
          line:insert(pandoc.Str(e))
        end
        front:insert(pandoc.Div({ pandoc.Para(line) }, pandoc.Attr("", {}, { ["custom-style"] = "Correspondence" })))
      end
      if not before then front:extend(notes) end
    end
  end
  if details then front:insert(details) end
  local abstract = doc.meta.abstract
  if abstract then
    local label = meta_text(doc, "prose-abstract-label")
    if not label or label == "" then label = "Abstract" end
    front:insert(pandoc.Div({ pandoc.Para(words_of(label)) }, pandoc.Attr("", {}, { ["custom-style"] = "Abstract Title" })))
    local ty = pandoc.utils.type(abstract)
    local body
    if ty == "Blocks" then body = pandoc.Blocks(abstract)
    elseif ty == "Inlines" then body = pandoc.Blocks({ pandoc.Para(abstract) })
    else body = pandoc.Blocks({ pandoc.Para(words_of(pandoc.utils.stringify(abstract))) }) end
    front:insert(pandoc.Div(body, pandoc.Attr("", {}, { ["custom-style"] = "Abstract" })))
    doc.meta.abstract = nil
  end
  if #front == 0 then return doc end
  local at = typed_at and (typed_at + 1) or 1
  for j = #front, 1, -1 do doc.blocks:insert(at, front[j]) end
  return doc
end

-- Affiliations numbered by first appearance, as journals number them (and as the author block in the
-- text has them: editor/src/authorblock.js numbering): in the authors' order, each author's own in
-- order; an affiliation no author has is left out. Document Info keeps its own order and numbers;
-- this is what Word's Author lines, LaTeX's \author and the pages' title block print. (No author with
-- an affiliation: as they are.)
local function number_affiliations(meta)
  local authors, affs = meta.authors, meta.affiliations
  if type(authors) ~= "table" or type(affs) ~= "table" or #affs == 0 then return end
  local by_id = {}
  for k, f in ipairs(affs) do
    local id = pandoc.utils.stringify(f.id or ""):gsub("%s+", "")
    if id == "" then id = tostring(k) end
    if not by_id[id] and pandoc.utils.stringify(f.name or ""):match("%S") then by_id[id] = k end
  end
  local num, order, sups = {}, {}, {}
  for i, a in ipairs(authors) do
    local ns, seen = {}, {}
    for id in pandoc.utils.stringify(a.affiliation or ""):gmatch("[^,;%s]+") do
      local k = by_id[id]
      if k then
        if not num[k] then order[#order + 1] = k; num[k] = #order end
        if not seen[num[k]] then seen[num[k]] = true; ns[#ns + 1] = num[k] end
      end
    end
    table.sort(ns)
    sups[i] = ns
  end
  if #order == 0 then return end
  local new_authors = {}
  for i, a in ipairs(authors) do
    local parts = {}
    for _, n in ipairs(sups[i]) do parts[#parts + 1] = tostring(n) end
    a.affiliation = #parts > 0 and pandoc.MetaString(table.concat(parts, ",")) or nil
    new_authors[i] = a
  end
  local new_affs = {}
  for n, k in ipairs(order) do
    local f = affs[k]
    f.id = pandoc.MetaString(tostring(n))
    new_affs[n] = f
  end
  meta.authors = pandoc.MetaList(new_authors)
  meta.affiliations = pandoc.MetaList(new_affs)
end

-- A dissertation's chapters from papers (Div.paper-chapter): their blocks, as if typed in (a chapter
-- starts at its Heading 1, which the reference lists, numbering and contents go by)
local function unwrap_chapters(blocks)
  local out = pandoc.Blocks({})
  for _, b in ipairs(blocks) do
    if b.t == "Div" and b.classes:includes("paper-chapter") then out:extend(b.content) else out:insert(b) end
  end
  return out
end

-- 9. Two columns (prose-columns: the in-house bioRxiv template, as its Word file has them). The
-- front matter (the title block and everything before the first main section) is one column, across
-- the page; from the first section that isn't front matter (Introduction) to the end of the
-- statements after the main sections (Author contributions) the text is in two columns, on the same
-- page as the front matter when it fits there; the end (Figures, Tables, Supplemental Materials,
-- the References heading and list) is one column again, from a new page. A section is known by its
-- kind (the editor's class prose-kind-<kind>), else by its name, against the template's own lists
-- (pandoc_io.columns_spec). In the two-column part a figure or table at most a column wide (with
-- 0.5 mm for rounding) sits in its column; a wider one spans both.
local function col_set(v)
  local out = {}
  if type(v) == "table" then for _, x in ipairs(v) do out[pandoc.utils.stringify(x)] = true end end
  return out
end

local function read_columns(meta)
  local c = meta["prose-columns"]
  if type(c) ~= "table" then return nil end
  local n = tonumber(pandoc.utils.stringify(c.count or "1")) or 1
  if n < 2 then return nil end
  return { count = n, width = tonumber(pandoc.utils.stringify(c.width_mm)), gap = tonumber(pandoc.utils.stringify(c.gap_mm)),
    size = tonumber(pandoc.utils.stringify(c.size or "11")) or 11,
    front = col_set(c.front), ending = col_set(c["end"]), front_names = col_set(c.front_names), end_names = col_set(c.end_names) }
end

local function name_key(inl)
  return (pandoc.utils.stringify(inl):lower():gsub("%b()", " "):gsub("%s+", " "):gsub("^%s+", ""):gsub("[%s:.]+$", ""))
end

-- (a heading is of one of the kinds, or, sent without a kind, has one of the names)
local function heading_in(h, kinds, names)
  for _, c in ipairs(h.classes) do
    local k = c:match("^prose%-kind%-(.+)$")
    if k then return kinds[k] == true end
  end
  return names[name_key(h.content)] == true
end

local function mm_of(v)
  if not v then return 0 end
  local n = tonumber((tostring(v):gsub("mm$", "")))
  return n or 0
end

-- A figure's width as printed (mm; its picture's width less any crop), or nil when it isn't said
local function figure_width(fig)
  local img
  fig:walk({ Image = function(i) img = img or i end })
  if not img or not img.attributes.width then return nil, img end
  return mm_of(img.attributes.width) - mm_of(img.attributes["crop-left"]) - mm_of(img.attributes["crop-right"]), img
end

-- A table's width at its natural size (mm), as near as can be told before it's typeset: each column
-- as wide as its longest entry (about half the text's size per character) and the space either side
-- of it; one whose column widths were set by hand (relative ones, from Word) as wide as they say
local function table_width(tbl)
  local rel = 0
  for _, cs in ipairs(tbl.colspecs) do
    local w = cs[2]
    if type(w) == "number" then rel = rel + w end
  end
  local text_mm = 2 * COLS.width + COLS.gap
  if rel > 0 then return rel * text_mm end
  local widest = {}
  local function rows_of(rows)
    for _, row in ipairs(rows) do
      local c = 1
      for _, cell in ipairs(row.cells) do
        if cell.col_span == 1 then
          local n = utf8.len(pandoc.utils.stringify(cell.contents)) or 0
          if n > (widest[c] or 0) then widest[c] = n end
        end
        c = c + cell.col_span
      end
    end
  end
  rows_of(tbl.head.rows)
  for _, body in ipairs(tbl.bodies) do rows_of(body.head); rows_of(body.body) end
  rows_of(tbl.foot.rows)
  local pt = 0
  for i = 1, #tbl.colspecs do pt = pt + (widest[i] or 0) * 0.5 * COLS.size + 12 end
  return pt * 25.4 / 72
end

local function is_wide(b)
  local limit = COLS.width + 0.5
  if b.t == "Figure" then
    local w = figure_width(b)
    return w ~= nil and w > limit
  end
  if b.t == "Div" then
    for _, x in ipairs(b.content) do
      if x.t == "Table" then return table_width(x) > limit end
    end
  end
  return false
end

local function is_table_div(b)
  return b.t == "Div" and (kind(b.identifier) == "tbl" or kind(b.identifier) == "stbl" or b.classes:includes("prose-table"))
end

-- Each figure and table marked with where it is (prose-col: "front", "body" or "wide", for Figure and
-- Div above), and the parts' bounds marked (RawBlock "prose-cols": "body" or "body-newpage" where the
-- columns start, "end" where they stop, "wide-start" and "wide-end" around a wide figure or table at
-- the top level, for Word's sections). False when there's no two-column part.
local function mark_columns(doc)
  local blocks = doc.blocks
  local top = 9
  for _, b in ipairs(blocks) do if b.t == "Header" and b.level < top then top = b.level end end
  local start, stop
  for i, b in ipairs(blocks) do
    if not start then
      -- (the first main section; the end reached first: no two-column part)
      if (b.t == "Header" and b.level == top and heading_in(b, COLS.ending, COLS.end_names))
          or (b.t == "Div" and (b.identifier == "refs" or b.classes:includes("supplement"))) then return false end
      if b.t == "Header" and b.level == top and not heading_in(b, COLS.front, COLS.front_names) then start = i end
    elseif (b.t == "Header" and b.level == top and heading_in(b, COLS.ending, COLS.end_names))
        or (b.t == "Div" and (b.identifier == "refs" or b.classes:includes("supplement"))) then
      stop = i
      break
    end
  end
  if not start then return false end
  stop = stop or (#blocks + 1)
  -- (the pages' marks of where each block lands go with their block: prose's pages and Word's
  -- figure placing put one before each)
  local function mark_before(i)
    local b = blocks[i - 1]
    return i > 1 and b.t == "RawBlock" and b.format == "typst" and (b.text:find("<blk>", 1, true) or b.text:find("<wblk>", 1, true))
  end
  while mark_before(start) do start = start - 1 end
  if stop <= #blocks then while stop > start + 1 and mark_before(stop) do stop = stop - 1 end end
  -- (the front matter ending with a page break: the columns start on a new page anyway)
  local newpage = false
  if start > 1 and blocks[start - 1].t == "Div" and blocks[start - 1].classes:includes("pagebreak") then newpage = true end
  local function mark(b, where)
    local function set(x)
      if x.t == "Figure" then
        local _, img = figure_width(x)
        if img then
          x = x:walk({ Image = function(i)
            if i == img or not img then i.attributes["prose-col"] = where == "body" and (is_wide(x) and "wide" or "body") or where end
            return i
          end })
        end
        return x
      end
      if is_table_div(x) then
        x.attributes["prose-col"] = where == "body" and (is_wide(x) and "wide" or "body") or where
        return x
      end
      return nil
    end
    local done = set(b)
    if done then return done end
    return pandoc.walk_block(b, { Figure = set, Div = function(d) return set(d) end })
  end
  local out = pandoc.Blocks({})
  for i, b in ipairs(blocks) do
    if i == start then out:insert(pandoc.RawBlock("prose-cols", newpage and "body-newpage" or "body")) end
    if i == stop then out:insert(pandoc.RawBlock("prose-cols", "end")) end
    if i == start - 1 and newpage then
      -- (dropped: the columns' own new page takes its place)
    elseif i < start then
      out:insert(mark(b, "front"))
    elseif i < stop then
      local m = mark(b, "body")
      local wide = (m.t == "Figure" or is_table_div(m)) and is_wide(m)
      if wide then out:insert(pandoc.RawBlock("prose-cols", "wide-start")) end
      out:insert(m)
      if wide then out:insert(pandoc.RawBlock("prose-cols", "wide-end")) end
    else
      out:insert(b)
    end
  end
  if stop > #blocks then out:insert(pandoc.RawBlock("prose-cols", "end")) end
  doc.blocks = out
  return true
end

-- 9b. Figures given a place on the page (place_of), for the pages: each in the main text's flow or the
-- supplement's marked (prose-placed: the part it's in), and places marked in the text of those parts
-- for it to be put in with: before each block and after each word (#prose-at(n, part, kind)).
-- placing.py asks where they landed and says which has the figure. One elsewhere (in the front matter
-- above two columns, on a landscape page) stays Automatic. Nothing is marked in a document with none
local function first_image(b)
  local img
  b:walk({ Image = function(i) img = img or i end })
  return img
end

-- (before the references are made: the first reference to each figure given a page, marked for
-- placing.py: a figure isn't printed on a page before the one that first refers to it)
local function mark_first_refs(doc)
  local want, any = {}, false
  doc:walk({ Figure = function(f)
    local img = first_image(f)
    local p = img and place_of(img.attributes)
    if p and p.page and f.identifier ~= "" then want[f.identifier] = true; any = true end
  end })
  if not any then return doc end
  local function mark(b)
    local out, changed = pandoc.Inlines({}), false
    for _, el in ipairs(b.content) do
      out:insert(el)
      local function see(c)
        for _, x in ipairs(c.citations) do
          if want[x.id] then
            want[x.id] = nil
            changed = true
            out:insert(pandoc.Span({}, pandoc.Attr("", { "prose-first-ref" }, { fig = x.id })))
          end
        end
      end
      if el.t == "Cite" then see(el) elseif el.content then pandoc.Inlines({ el }):walk({ Cite = see }) end
    end
    if changed then b.content = out; return b end
  end
  return doc:walk({ traverse = "topdown", Figure = function(f) return f, false end, Para = mark, Plain = mark })
end

-- (what a mark is: before a block; after a word of a paragraph, where it can be parted at a line's
-- end; after one in bold, a link and the like, where it can't)
local BLOCK, WORD, INNER = 0, 1, 2
local function mark_places(doc, two)
  local flows, region = {}, 1
  local function gather(blocks)
    local any = {}
    for i, b in ipairs(blocks) do
      if b.t == "RawBlock" and b.format == "prose-cols" then
        if b.text == "body" or b.text == "body-newpage" then region = 2 elseif b.text == "end" then region = 3 end
      elseif b.t == "Figure" and not b.classes:includes("prose-again") then
        local img = first_image(b)
        if img and b.identifier ~= "" and img.attributes["prose-col"] ~= "front" and place_of(img.attributes) then
          -- (Here, and a column that isn't its choice: across both columns, or one-column pages)
          local a = img.attributes
          local columns = two and region == 2 and a["prose-col"] ~= "wide"
          if not (a.pin == "true" and not columns) then
            any[region] = true
            blocks[i] = b:walk({ Image = function(im)
              im.attributes["prose-placed"] = tostring(region)
              if not columns then im.attributes["place-col"] = nil end
              return im
            end })
          end
        end
      end
    end
    flows[#flows + 1] = any
    return any
  end
  local top = gather(doc.blocks)
  local supp_at, supp_any
  for i, b in ipairs(doc.blocks) do
    if b.t == "Div" and b.classes:includes("supplement") then
      region = 4
      local content = b.content
      supp_any = gather(content)
      if next(supp_any) then supp_at = i; b.content = content; doc.blocks[i] = b end
      break
    end
  end
  if not next(top) and not supp_at then return doc end
  any_placed = true
  local n = 0
  local function at(r, kind) n = n + 1; return "#prose-at(" .. n .. ", " .. r .. ", " .. kind .. ");" end
  local function words(list, r, kind)
    local out = pandoc.Inlines({})
    for _, el in ipairs(list) do
      if el.t == "Space" or el.t == "SoftBreak" then
        out:insert(pandoc.RawInline("typst", at(r, kind)))
      elseif CONTAINERS[el.t] and el.content then
        el.content = words(el.content, r, INNER)
      end
      out:insert(el)
    end
    return out
  end
  local function mark(blocks, any, r)
    local out, after_heading = pandoc.Blocks({}), false
    for _, b in ipairs(blocks) do
      if b.t == "RawBlock" and b.format == "prose-cols" then
        if b.text == "body" or b.text == "body-newpage" then r = 2 elseif b.text == "end" then r = 3 end
        out:insert(b)
      elseif not any[r] or b.t == "RawBlock" or b.t == "Null" then
        out:insert(b)
      else
        -- (not between a heading and what follows it: they're kept together)
        if not after_heading then out:insert(pandoc.RawBlock("typst", at(r, BLOCK))) end
        after_heading = b.t == "Header"
        if b.t == "Para" then b.content = words(b.content, r, WORD) end
        out:insert(b)
      end
    end
    -- (after the last block too: a figure for the part's end)
    if any[r] then out:insert(pandoc.RawBlock("typst", at(r, BLOCK))) end
    return out
  end
  if supp_at then doc.blocks[supp_at].content = mark(doc.blocks[supp_at].content, supp_any, 4) end
  if next(top) then doc.blocks = mark(doc.blocks, top, 1) end
  doc.meta["prose-placing"] = pandoc.MetaString('{"two": ' .. tostring(two and true or false) .. ', "thesis": ' .. tostring(thesis)
    .. ', "title": ' .. tostring(doc_title ~= nil and not two) .. "}")
  return doc
end

-- Word: an empty paragraph (as small as Word allows) ending a section, with that section's columns
-- and how it starts (exporting.word_columns adds the page and margins and the running heads)
local function word_section_break(cols, start)
  local c = cols > 1 and ('<w:cols w:num="' .. cols .. '" w:space="' .. math.floor(COLS.gap * 1440 / 25.4 + 0.5) .. '"/>') or '<w:cols w:space="720"/>'
  return pandoc.RawBlock("openxml", '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>'
    .. '<w:sectPr>' .. (start and ('<w:type w:val="' .. start .. '"/>') or "") .. c .. '</w:sectPr></w:pPr></w:p>')
end

-- The parts as each format sets them, in place of the marks (after the filter's other work)
local function set_columns(doc)
  local front, body, ending = pandoc.Blocks({}), pandoc.Blocks({}), pandoc.Blocks({})
  local where, newpage = "front", false
  for _, b in ipairs(doc.blocks) do
    if b.t == "RawBlock" and b.format == "prose-cols" and (b.text == "body" or b.text == "body-newpage") then
      where, newpage = "body", b.text == "body-newpage"
    elseif b.t == "RawBlock" and b.format == "prose-cols" and b.text == "end" then
      where = "end"
    elseif where == "front" then front:insert(b)
    elseif where == "body" then body:insert(b)
    else ending:insert(b) end
  end
  local out = pandoc.Blocks({})
  if is_typst then
    -- (templates/screen.typ: the title block and the front matter across the page above the columns,
    -- where they fit, the columns, then the end in one column)
    out:insert(pandoc.RawBlock("typst", "#prose-columns(float: " .. tostring(not newpage) .. ", count: " .. COLS.count
      .. ", gutter: " .. COLS.gap .. "mm, ["))
    out:extend(front)
    out:insert(pandoc.RawBlock("typst", "], ["))
    -- (for prose's pages, which have marks of where each block lands: where the columns start and
    -- end, <pcol>, so the editor knows where each page's second column starts: render.py)
    local marked = false
    for _, b in ipairs(body) do
      if b.t == "RawBlock" and b.format == "typst" and b.text:find("<blk>", 1, true) then marked = true; break end
    end
    local colmark = function(at)
      return pandoc.RawBlock("typst", '#context [#metadata((at: "' .. at .. '", page: here().page(), y: here().position().y.pt())) <pcol>]')
    end
    if marked then out:insert(colmark("start")) end
    out:extend(body)
    if marked then out:insert(colmark("end")) end
    out:insert(pandoc.RawBlock("typst", "], ["))
    out:extend(ending)
    out:insert(pandoc.RawBlock("typst", "])"))
  elseif is_latex then
    -- (the template's \prosefront: \twocolumn with the title block and the front matter above the
    -- columns where they fit; \proseend: \onecolumn)
    out:insert(pandoc.RawBlock("latex", "\\prosefront{" .. (newpage and "0" or "1") .. "}{%"))
    out:extend(front)
    out:insert(pandoc.RawBlock("latex", "}"))
    out:extend(body)
    out:insert(pandoc.RawBlock("latex", "\\proseend"))
    out:extend(ending)
  elseif is_word then
    -- (Word's sections: the front matter, the columns (a wide figure or table a one-column section of
    -- its own, with its legend), then the end, whose section is the document's last: word_columns)
    -- (the first main section's heading ends the front matter's section, as in the template's Word
    -- file: across the page above the columns, so the two columns start level)
    out:extend(front)
    local from = 1
    if not newpage and body[1] and body[1].t == "Header" then
      out:insert(body[1])
      from = 2
    end
    out:insert(word_section_break(1, nil))
    local cur = { cols = COLS.count, start = newpage and "nextPage" or "continuous" }
    for k, b in ipairs(body) do
      if k < from then goto continue end
      if b.t == "RawBlock" and b.format == "prose-cols" then
        out:insert(word_section_break(cur.cols, cur.start))
        cur = { cols = b.text == "wide-start" and 1 or COLS.count, start = "continuous" }
      elseif b.t == "RawBlock" and b.format == "openxml" and b.text:find("<w:sectPr>", 1, true) then
        -- (a landscape page: the section before it keeps the columns; the one after it starts a page)
        if b.text:find('w:orient="landscape"', 1, true) then
          out:insert(b)
          cur = { cols = COLS.count, start = "nextPage" }
        else
          local c = cur.cols > 1 and ('<w:cols w:num="' .. cur.cols .. '" w:space="' .. math.floor(COLS.gap * 1440 / 25.4 + 0.5) .. '"/>') or ""
          out:insert(pandoc.RawBlock("openxml", (b.text:gsub("<w:sectPr>", '<w:sectPr><w:type w:val="' .. cur.start .. '"/>', 1)
            :gsub("</w:sectPr>", c .. "</w:sectPr>", 1))))
        end
      else
        out:insert(b)
      end
      ::continue::
    end
    out:insert(word_section_break(cur.cols, cur.start))
    -- (the end from a new page: the last section runs on (continuous, so Word balances the columns
    -- above it), its first paragraph a small empty one starting the page, as the template's page break)
    if #ending > 0 then
      out:insert(pandoc.RawBlock("openxml", '<w:p><w:pPr><w:pageBreakBefore/><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/>'
        .. '<w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>'))
    end
    out:extend(ending)
  else
    out:extend(front); out:extend(body); out:extend(ending)
  end
  doc.blocks = out
  return doc
end

-- Paragraph indents (a template's look "paragraph-indent-mm": bioRxiv (house style), one tab, 0.5 in):
-- under each heading the first paragraph flush and every later one with its first line indented,
-- whatever comes between (a figure, a table, a list, an equation). Paragraphs before the first
-- heading (the front matter), in lists, quotes, tables, legends, notes and the reference list,
-- and a paragraph centred or right-aligned by hand, aren't indented. The editor follows the same
-- rule (editor/src/parindent.js). Typst: a space the indent's width before the first word; LaTeX:
-- \noindent and the same space; Word: each paragraph in First Paragraph or Body Text, which
-- exporting.word_paragraph_indent gives the indent.
local function paragraph_indents(blocks, indent)
  local state = { n = nil }
  local walk
  local function mark(p, later, align)
    if align == "center" or align == "right" then return p end
    if is_typst then
      if later then p.content:insert(1, pandoc.RawInline("typst", "#h(" .. indent .. ")")) end
    elseif is_latex then
      p.content:insert(1, pandoc.RawInline("latex", later and ("\\noindent\\hspace*{" .. indent .. "}") or "\\noindent "))
    elseif is_word then
      return pandoc.Div({ p }, pandoc.Attr("", {}, { ["custom-style"] = later and "Body Text" or "First Paragraph" }))
    end
    return p
  end
  local function display_only(p)
    local kids = p.content
    if #kids == 1 and kids[1].t == "Span" and #kids[1].content == 1 then kids = kids[1].content end
    return #kids == 1 and kids[1].t == "Math" and kids[1].mathtype == "DisplayMath"
  end
  walk = function(bs, align)
    local out = pandoc.Blocks({})
    for _, b in ipairs(bs) do
      if b.t == "Header" then
        state.n = 0
        out:insert(b)
      elseif b.t == "Para" and state.n ~= nil and #b.content > 0 and not display_only(b) then
        state.n = state.n + 1
        out:insert(mark(b, state.n > 1, align))
      elseif b.t == "Div" and b.classes:includes("deletion") then
        out:insert(b)   -- (a paragraph deleted with Track Changes on: not printed, so not counted)
      elseif b.t == "Div" and (b.classes:includes("prose-align") or b.classes:includes("insertion") or b.classes:includes("landscape")
          or b.classes:includes("supplement") or b.classes:includes("paper-chapter")) then
        b.content = walk(b.content, b.classes:includes("prose-align") and b.attributes.align or align)
        out:insert(b)
      else
        out:insert(b)
      end
    end
    return out
  end
  return walk(blocks, nil)
end

-- (long words: longwords.lua, beside this file)
local longwords = (function()
  local dir = (PANDOC_SCRIPT_FILE or ""):match("^(.*[/\\])") or ""
  local ok, f = pcall(dofile, dir .. "longwords.lua")
  return ok and type(f) == "table" and f[1] and f[1].Pandoc or nil
end)()

-- Left out (Format ▸ Leave Out: Span.leftout, Div.leftout, as the .pwf keeps it): kept in the
-- document, never printed. The editor leaves it out before anything is exported (editor/src/
-- leaveout.js); this drops any that reaches here, with the space it leaves, and a paragraph, list
-- item or list it leaves empty, before anything is numbered or cited.
local EMPTIED = "prose-leftout-emptied"
local function is_left_out(el) return (el.t == "Span" or el.t == "Div") and el.classes:includes("leftout") end
local function starts_with_punct(el) return el and el.t == "Str" and el.text:match("^[%.,;:!%?%)%]]") ~= nil end
local function drop_left_out(doc)
  local found = false
  doc:walk({ Span = function(s) if is_left_out(s) then found = true end end,
             Div = function(d) if is_left_out(d) then found = true end end })
  if not found then return doc end
  local function spaced(el) return el and (el.t == "Space" or el.t == "SoftBreak") end
  local function emptied(b)
    return #b.content == 1 and b.content[1].t == "Span" and b.content[1].classes:includes(EMPTIED)
  end
  local function items(list)
    local kept = {}
    for _, item in ipairs(list.content) do
      local only = #item == 1 and item[1]
      local empty = #item == 0 or (only and only.t == "Div" and only.classes:includes("prose-item") and #only.content == 0)
      if not empty then kept[#kept + 1] = item end
    end
    if #kept == 0 then return {} end
    list.content = kept
    return list
  end
  doc = doc:walk({
    Inlines = function(inl)
      local out, cut = pandoc.Inlines({}), false
      for i, el in ipairs(inl) do
        if is_left_out(el) then
          cut = true
          local prev, nxt = out[#out], inl[i + 1]
          -- (one of the two spaces either side; none at the start or end, or before punctuation)
          if spaced(prev) and (nxt == nil or spaced(nxt) or starts_with_punct(nxt)) then out:remove(#out) end
        elseif not (spaced(el) and cut and (#out == 0 or spaced(out[#out]))) then
          out:insert(el)
        end
      end
      if not cut then return nil end
      while spaced(out[#out]) do out:remove(#out) end
      if #out == 0 then return pandoc.Inlines({ pandoc.Span({}, pandoc.Attr("", { EMPTIED })) }) end
      return out
    end,
  })
  doc = doc:walk({
    Para = function(p) if emptied(p) then return {} end end,
    Plain = function(p) if emptied(p) then return {} end end,
    Header = function(h) if emptied(h) then return {} end end,
    Div = function(d) if is_left_out(d) then return {} end end,
  })
  doc = doc:walk({
    BulletList = items,
    OrderedList = items,
    Span = function(s) if s.classes:includes(EMPTIED) then return {} end end,
  })
  return doc
end

function Pandoc(doc)
  doc = drop_left_out(doc)
  number_affiliations(doc.meta)
  doc.blocks = unwrap_chapters(doc.blocks)
  if meta_text(doc, "prose-linerefs") == "true" then doc = doc:walk({ Inlines = end_markers_back }) end
  doc.blocks = journal_sections(doc.blocks)
  if meta_text(doc, "prose-alt-caption") == "true" then doc = doc:walk({ Figure = alt_under_caption }) end
  if doc.meta["prose-citeproc"] ~= nil and meta_text(doc, "prose-chapter-refs") ~= "true" then
    doc.blocks = refs_under_heading(doc.blocks)
  end
  citeproc = doc.meta["prose-citeproc"] ~= nil
  local wp = meta_text(doc, "prose-word-page")
  if wp then
    local v = {}
    for n in wp:gmatch("%d+") do v[#v + 1] = n end
    if #v == 6 then WORD_PAGE = { w = v[1], h = v[2], top = v[3], right = v[4], bottom = v[5], left = v[6] } end
  end
  local fit = meta_text(doc, "prose-fig-fit")
  if fit then
    local w, h = fit:match("^([%d%.]+)%s+([%d%.]+)$")
    if w then FIG_FIT = { w = tonumber(w), h = tonumber(h) } end
  end
  local label = meta_text(doc, "prose-fig-label")
  if label and label ~= "" then LABEL.fig = label end
  local ref = meta_text(doc, "prose-ref-label")
  if ref and ref ~= "" then REF.fig = ref; REF.figs = meta_text(doc, "prose-ref-plural") end
  REF.start, REF.starts = meta_text(doc, "prose-ref-start"), meta_text(doc, "prose-ref-start-plural")
  REF.outside, REF.outsides = meta_text(doc, "prose-ref-outside"), meta_text(doc, "prose-ref-outside-plural")
  caption_bar = meta_text(doc, "prose-caption-bar") == "true"
  local sep = meta_text(doc, "prose-legend-sep")
  legend_sep = sep == "bar" and " |" or sep == "none" and "" or sep == "period" and "." or (caption_bar and " |" or ".")
  local tb = doc.meta["prose-legend-title-bold"]   -- (-M …=false arrives as a MetaBool)
  legend_title_bold = not (tb == false or meta_text(doc, "prose-legend-title-bold") == "false")
  legend_title_line = meta_text(doc, "prose-legend-title-line") == "true"
  local tsep = meta_text(doc, "prose-table-sep")
  table_sep = tsep == "bar" and " |" or tsep == "none" and "" or tsep == "period" and "." or legend_sep
  local ttb = doc.meta["prose-table-title-bold"]
  if ttb == nil then table_title_bold = legend_title_bold
  else table_title_bold = not (ttb == false or meta_text(doc, "prose-table-title-bold") == "false") end
  local ttl = meta_text(doc, "prose-table-title-line")
  table_title_line = (ttl == nil or ttl == "") and legend_title_line or ttl == "true"
  panel_newline = meta_text(doc, "prose-panel-newline") == "true"
  xref_bold = meta_text(doc, "prose-xref-bold") == "true"
  repeat_figures = meta_text(doc, "prose-repeat-figures") == "true"
  numbering = meta_text(doc, "prose-numbering") or "off"
  ragged = meta_text(doc, "prose-ragged") == "true"
  hyphenate = meta_text(doc, "prose-hyphenate") == "true"
  thesis = meta_text(doc, "prose-thesis") == "true"
  chapter_refs = meta_text(doc, "prose-chapter-refs") == "true"
  -- The Supplementary Information: the journal's names for its items, which part this is, and the
  -- article's title and authors for its own title
  part = meta_text(doc, "prose-part")
  linerefs = meta_text(doc, "prose-linerefs") == "true"
  markup = meta_text(doc, "prose-markup") == "show"
  local supp = doc.meta["prose-supp"]
  if type(supp) == "table" then
    local function pair(v) if v and #v >= 2 then return { pandoc.utils.stringify(v[1]), pandoc.utils.stringify(v[2]) } end end
    for key, spec in pairs(supp) do
      if key == "title" then SUPP_TITLE = pandoc.utils.stringify(spec)
      elseif key == "cover" then SUPP_COVER = pandoc.utils.stringify(spec)
      elseif spec == false then SUPP[key] = nil   -- (the journal has none: notes it doesn't number)
      elseif SUPP[key] and type(spec) == "table" then
        local s = SUPP[key]
        s.one = pair(spec.one) or s.one
        s.many = pair(spec.many) or s.many
        s.legend = pair(spec.legend) or s.legend
        if spec.s ~= nil then s.s = spec.s == true or pandoc.utils.stringify(spec.s) == "true" end
      end
    end
  end
  if doc.meta.title then doc_title = pandoc.Inlines(doc.meta.title) end
  if type(doc.meta.authors) == "table" then
    local names = {}
    for _, a in ipairs(doc.meta.authors) do
      local nm = pandoc.utils.stringify(a.given or "") .. " " .. pandoc.utils.stringify(a.family or "")
      if nm:match("%S") then names[#names + 1] = (nm:gsub("^%s+", ""):gsub("%s+$", "")) end
    end
    if #names > 0 then doc_authors = (table.concat(names, ", "):gsub("([%[%]#*_\\$<>@`])", "\\%1")) end
  end
  -- The supplement's references, as the journal numbers them (prose-supp's refs): "continue" (on
  -- from the main text's, Nature) and "main" (in the main text's list, Science) cite the main text's
  -- first, hidden (after_citeproc.lua takes them out again), so the supplement's own come after;
  -- "main" lists the supplement's own at the end of the manuscript's list, and gives it none
  local refs_mode = (type(supp) == "table" and supp.refs) and pandoc.utils.stringify(supp.refs) or "own"
  local function key_list(v)
    local out = {}
    if type(v) == "table" then for _, x in ipairs(v) do out[#out + 1] = pandoc.utils.stringify(x) end end
    return out
  end
  local main_cites, supp_cites = key_list(doc.meta["prose-cites-main"]), key_list(doc.meta["prose-cites-supp"])
  if part == "supplement" and (refs_mode == "continue" or refs_mode == "main") and #main_cites > 0 then
    local cits = {}
    for _, k in ipairs(main_cites) do cits[#cits + 1] = pandoc.Citation(k, "NormalCitation") end
    doc.blocks:insert(1, pandoc.Div({ pandoc.Para({ pandoc.Cite({ pandoc.Str("[main]") }, cits) }) }, pandoc.Attr("prose-hidden-cites")))
    if refs_mode == "main" then doc.meta["suppress-bibliography"] = true end
  end
  if refs_mode ~= "continue" or part ~= "supplement" then doc.meta["prose-cites-main"] = nil end
  if part == "main" and refs_mode == "main" and #supp_cites > 0 then
    if is_latex then
      doc.blocks:insert(pandoc.RawBlock("latex", "\\nocite{" .. table.concat(supp_cites, ",") .. "}"))
    else
      local cits = {}
      for _, k in ipairs(supp_cites) do cits[#cits + 1] = pandoc.Citation(k, "NormalCitation") end
      doc.meta.nocite = pandoc.MetaInlines({ pandoc.Cite({ pandoc.Str("[supp]") }, cits) })
    end
  end
  -- (exported alone, the supplement's title is the template's: "Supplementary Information for …")
  if part == "supplement" and doc_title then
    local t = pandoc.Inlines(pandoc.read(SUPP_COVER or (SUPP_TITLE .. " for"), "markdown").blocks[1].content)
    t:insert(pandoc.Space())
    t:extend(doc_title)
    doc.meta.title = pandoc.MetaInlines(t)
  end
  -- (Word: the authors, affiliations and abstract after the title, as the journal prints them; a
  -- dissertation arranges its own front matter, and a supplement exported alone has none)
  local par_indent = meta_text(doc, "prose-par-indent")
  if par_indent and par_indent ~= "" then doc.blocks = paragraph_indents(doc.blocks, par_indent) end
  if is_word and not thesis and part ~= "supplement" then doc = word_front(doc) end
  if is_word then
    doc = doc:walk({ traverse = "topdown", Inlines = function(inl) return word_fonts(inl, {}), false end })
  end
  collect(doc)
  doc = style_legends(doc)
  -- (its figures' pictures or legends left out of this export: before the contents and the references
  -- are made, so a list of figures and a link never name one that isn't there)
  local no_pictures = meta_text(doc, "prose-leave-pictures") == "true"
  local legends_last
  doc, legends_last = leave_out_figures(doc, no_pictures, meta_text(doc, "prose-leave-legends") == "true")
  local figures_apart = meta_text(doc, "prose-figures")
  if figures_apart == "separate" or figures_apart == "legends" then unlink_figures(doc) end
  if is_word then collect_toc(doc) end
  if repeat_figures and not is_word and not no_pictures and not figures_apart then doc = add_repeats(doc) end
  doc = doc:walk({ BulletList = drop_deleted_items, OrderedList = drop_deleted_items })
  -- (cross-references first: each chapter's citations are then formatted on their own)
  if is_typst then doc = mark_first_refs(doc) end
  doc = doc:walk({ Para = block_refs, Plain = block_refs, Header = block_refs })
  doc = doc:walk({ Span = plural_refs })
  doc = doc:walk({ Cite = Cite })
  if chapter_refs then doc = chapter_citations(doc) end
  if thesis then doc = thesis_front(doc) end
  local separate = figures_apart == "separate" or legends_last
  if separate or meta_text(doc, "prose-tables") == "end" then doc = legends_at_end(doc, separate, meta_text(doc, "prose-tables") == "end") end
  if figures_apart == "legends" then doc = legends_in_place(doc) end
  -- (two columns, section 9: each figure and table marked with where it is, then each part set)
  COLS = (part ~= "supplement" and not thesis) and read_columns(doc.meta) or nil
  local two = COLS ~= nil and mark_columns(doc)
  if two then doc.meta["prose-two-columns"] = true end
  -- (long words given places to break before figures and tables are set as Typst or LaTeX of their own:
  -- longwords.lua, which runs again after the references are made)
  if longwords then doc = longwords(doc) end
  if is_typst then doc = mark_places(doc, two) end
  doc = doc:walk({ Span = Span, Figure = Figure, Div = Div, Header = Header })
  if two then doc = set_columns(doc) end
  -- (the citations held back from the figures and tables written above, back in the document)
  doc = release_cites(doc)
  -- (LaTeX with hyphenation on: none in a heading or the title either)
  if is_latex and hyphenate then
    doc = doc:walk({ Header = function(h) h.content:insert(1, pandoc.RawInline("latex", NOHYPH_LATEX)); return h end })
    local title = doc.meta.title
    if title and pandoc.utils.type(title) == "Inlines" then
      title:insert(1, pandoc.RawInline("latex", NOHYPH_LATEX))
      doc.meta.title = title
    end
  end
  -- (LaTeX: a code block as verbatim, which every journal's class takes; a language would want the
  -- highlighting macros pandoc's own template has)
  if is_latex then doc = doc:walk({ CodeBlock = function(cb) cb.classes = {}; return cb end }) end
  if is_latex and uses_color then doc.meta["prose-color"] = true end
  -- LaTeX citing with BibTeX: the document's References heading marked (%prose-references-begin/
  -- -end around it), where the class's own list, with its own heading, takes its place
  -- (pandoc_io.bibliography_in_place), so the PDF has one References heading, the list under it
  if is_latex and not citeproc and not chapter_refs then doc.blocks = mark_refs_heading(doc.blocks) end
  -- Numbered in LaTeX whatever the journal's class does: its sections counted to three levels
  if numbering == "on" and is_latex then doc.blocks:insert(1, pandoc.RawBlock("latex", "\\setcounter{secnumdepth}{3}")) end
  -- Left-aligned throughout (Layout ▸ Justify Text off)
  if ragged and is_latex then doc.blocks:insert(1, pandoc.RawBlock("latex", "\\raggedright")) end
  -- A table runs on to the next page (a figure is otherwise kept whole: a long table would leave the
  -- rest of its page empty, start on a new one, and run off its end)
  if is_typst then
    -- (section 9b: what placing.py reads and defines again; as it is here, each floats from where it's typed)
    local placing = doc.meta["prose-placing"]
    if placing then
      doc.meta["prose-placing"] = nil
      doc.blocks:insert(1, pandoc.RawBlock("typst", "/*prose-placing " .. pandoc.utils.stringify(placing) .. "*/\n"
        .. "#let prose-at(n, part, kind) = none\n#let prose-home(id, where, wide, body, stand: none) = place(center + where, float: true, "
        .. 'scope: if wide { "parent" } else { "column" }, block(width: 100%, body))\n/*prose-placing-end*/'))
    end
    doc.blocks:insert(1, pandoc.RawBlock("typst", '#show figure.where(kind: table): set block(breakable: true)\n'
      .. '#show figure.where(kind: "stbl"): set block(breakable: true)'
      .. (uses_etbl and '\n#show figure.where(kind: "etbl"): set block(breakable: true)' or "")))
  end
  return doc
end

return { { Pandoc = Pandoc } }
