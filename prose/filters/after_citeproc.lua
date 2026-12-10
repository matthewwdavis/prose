--[[
after_citeproc.lua: run after pandoc's citation processing, for a part of a document exported alone
(prose.lua's prose-part). The Supplementary Information, where the journal numbers its references
on from the main text's (Nature) or lists them with the main text's (Science), was cited with the
main text's references first, in a hidden block, so its own come after them: the block goes now, and
the main text's references leave its list (they're in the manuscript's).

It also finishes each citation's form (citeforms.lua's after half: author only, the text after),
and starts the reference list on a new page (refs_new_page).
]]

local citeforms = dofile(pandoc.path.join({ pandoc.path.directory(PANDOC_SCRIPT_FILE), "citeforms.lua" }))

-- (the editor's mark of where the next block lands on the pages: editor/src/pandoc.js marker)
local function is_marker(b)
  return b.t == "RawBlock" and b.format == "typst" and b.text:find("<blk>", 1, true) ~= nil
end

-- The reference list (the #refs Div citeproc filled) starts a new page, its heading with it, in
-- every format but HTML: Typst (the pages, the PDF), a weak page break before the heading (and the
-- marks of where it lands, which go with it), so a list already at a page's top gets none; LaTeX, a
-- \clearpage (which adds no page at a page's top; in two columns a new page, not a new column);
-- Word, "page break before" on the heading's paragraph (a bookmark prosepagebreak at its start here,
-- made into the paragraph's property by exporting.word_page_breaks). A list with no entries
-- (nothing cited, or all of it left out) gets none. What follows the list keeps its place.
local function heading_of(blocks, i)
  local j = i - 1
  while j >= 1 and is_marker(blocks[j]) do j = j - 1 end
  if j >= 1 and blocks[j].t == "Header" then return j end
  return nil
end

local function break_before(blocks, i, h)
  if FORMAT:match("typst") then
    local at = h or i
    while at > 1 and is_marker(blocks[at - 1]) do at = at - 1 end
    blocks:insert(at, pandoc.RawBlock("typst", "#pagebreak(weak: true)"))
  elseif FORMAT:match("latex") then
    blocks:insert(h or i, pandoc.RawBlock("latex", "\\clearpage"))
  elseif FORMAT:match("docx") then
    -- (the heading's paragraph; with no heading, the list's first)
    local target = h and blocks[h] or nil
    if target then
      local c = target.content
      c:insert(1, pandoc.Span({}, pandoc.Attr("prosepagebreak")))
      target.content = c
      blocks[h] = target
    else
      local d = blocks[i]
      local first = d.content[1]
      if first and first.t == "Div" and first.content[1] and (first.content[1].t == "Para" or first.content[1].t == "Plain") then
        local para = first.content[1]
        local c = para.content
        c:insert(1, pandoc.Span({}, pandoc.Attr("prosepagebreak")))
        para.content = c
        local fc = first.content
        fc[1] = para
        first.content = fc
        local dc = d.content
        dc[1] = first
        d.content = dc
        blocks[i] = d
      end
    end
  end
end

local function refs_new_page(blocks)
  for i, b in ipairs(blocks) do
    if b.t == "Div" and b.identifier == "refs" then
      local entries = false
      for _, x in ipairs(b.content) do
        if x.t == "Div" and x.identifier:match("^ref%-") then entries = true; break end
      end
      if entries then break_before(blocks, i, heading_of(blocks, i)) end
      return true
    elseif b.t == "Div" then
      local inner = b.content
      if refs_new_page(inner) then
        b.content = inner
        blocks[i] = b
        return true
      end
    end
  end
  return false
end

local function keys_of(v)
  local out = {}
  if type(v) == "table" then
    for _, x in ipairs(v) do out[pandoc.utils.stringify(x)] = true end
  end
  return out
end

function Pandoc(doc)
  local mains = keys_of(doc.meta["prose-cites-main"])
  local blocks = pandoc.Blocks({})
  for _, b in ipairs(doc.blocks) do
    if not (b.t == "Div" and b.identifier == "prose-hidden-cites") then blocks:insert(b) end
  end
  doc.blocks = blocks
  if next(mains) ~= nil then
    doc = doc:walk({
      Div = function(d)
        if d.identifier:match("^ref%-") and mains[d.identifier:sub(5)] then return {} end
      end,
    })
  end
  if FORMAT:match("typst") or FORMAT:match("latex") or FORMAT:match("docx") then refs_new_page(doc.blocks) end
  return citeforms.after(doc)
end
