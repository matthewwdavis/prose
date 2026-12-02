--[[
after_citeproc.lua: run after pandoc's citation processing, for a part of a document exported alone
(prose.lua's prose-part). The Supplementary Information, where the journal numbers its references
on from the main text's (Nature) or lists them with the main text's (Science), was cited with the
main text's references first, in a hidden block, so its own come after them: the block goes now, and
the main text's references leave its list (they're in the manuscript's).

It also finishes each citation's form (citeforms.lua's after half: author only, the text after).
]]

local citeforms = dofile(pandoc.path.join({ pandoc.path.directory(PANDOC_SCRIPT_FILE), "citeforms.lua" }))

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
  return citeforms.after(doc)
end
