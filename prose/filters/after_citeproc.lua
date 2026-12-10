--[[
after_citeproc.lua: run after pandoc's citation processing, for a part of a document exported alone
(prose.lua's prose-part). The Supplementary Information, where the journal numbers its references
on from the main text's (Nature) or lists them with the main text's (Science), was cited with the
main text's references first, in a hidden block, so its own come after them: the block goes now, and
the main text's references leave its list (they're in the manuscript's).

It also finishes each citation's form (citeforms.lua's after half: author only, the text after),
and on the typeset pages (Typst) starts the reference list on a new page (refs_new_page).
]]

local citeforms = dofile(pandoc.path.join({ pandoc.path.directory(PANDOC_SCRIPT_FILE), "citeforms.lua" }))

-- (the editor's mark of where the next block lands on the pages: editor/src/pandoc.js marker)
local function is_marker(b)
  return b.t == "RawBlock" and b.format == "typst" and b.text:find("<blk>", 1, true) ~= nil
end

-- The typeset pages' reference list (the #refs Div citeproc filled) starts a new page, its heading
-- with it: a weak page break before the heading (and the marks of where it lands, which go with it),
-- so a list already at a page's top gets none. A list with no entries (nothing cited, or all of it
-- left out) gets none either. On a two-column template's pages the break is to a new page, not a
-- new column; what follows the list keeps its place.
local function refs_new_page(blocks)
  for i, b in ipairs(blocks) do
    if b.t == "Div" and b.identifier == "refs" then
      local entries = false
      for _, x in ipairs(b.content) do
        if x.t == "Div" and x.identifier:match("^ref%-") then entries = true; break end
      end
      if not entries then return true end
      local at, j = i, i - 1
      while j >= 1 and is_marker(blocks[j]) do j = j - 1 end
      if j >= 1 and blocks[j].t == "Header" then at = j end
      while at > 1 and is_marker(blocks[at - 1]) do at = at - 1 end
      blocks:insert(at, pandoc.RawBlock("typst", "#pagebreak(weak: true)"))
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
  if FORMAT:match("typst") then refs_new_page(doc.blocks) end
  return citeforms.after(doc)
end
