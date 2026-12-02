--[[
copylatex.lua: Edit ▸ Copy as LaTeX (prose/latexout.py). Run after prose.lua, it tidies prose.lua's
LaTeX into what someone pastes into their own .tex: no export scaffolding (\FloatBarrier, the
heading-numbering counter, the \makebox round a figure), tables as booktabs tabulars in a table
float, numbered equations on lines of their own, and $…$ for math in the text. The title and
abstract, when they were copied, as \title{…} and an abstract environment.
]]

local function latex_of(blocks)
  local out = pandoc.write(pandoc.Pandoc(blocks), "latex", { wrap_text = "none" })
  return (out:gsub("^%s+", ""):gsub("%s+$", ""))
end

local function inline_latex(inlines)
  return latex_of({ pandoc.Plain(inlines) })
end

-- A cell's text: its paragraphs on one line
local function cell_text(blocks)
  local parts = {}
  for _, b in ipairs(blocks) do
    if b.t == "Para" or b.t == "Plain" then parts[#parts + 1] = inline_latex(b.content)
    else parts[#parts + 1] = latex_of({ b }) end
  end
  return (table.concat(parts, " "):gsub("\n+", " "))
end

local ALIGN = { AlignLeft = "l", AlignRight = "r", AlignCenter = "c" }

-- A column's alignment: its own, else the one most of its cells have, else left
local function column_aligns(tbl, n)
  local counts = {}
  for i = 1, n do counts[i] = {} end
  local function tally(rows)
    for _, row in ipairs(rows) do
      local col = 1
      for _, cell in ipairs(row.cells) do
        local a = ALIGN[cell.alignment]
        if a and col <= n then counts[col][a] = (counts[col][a] or 0) + 1 end
        col = col + (cell.col_span or 1)
      end
    end
  end
  for _, body in ipairs(tbl.bodies) do tally(body.body) end
  local out = {}
  for i = 1, n do
    local own = ALIGN[tbl.colspecs[i][1]]
    if own then out[i] = own else
      local best, most = "l", 0
      for a, k in pairs(counts[i]) do if k > most then best, most = a, k end end
      out[i] = best
    end
  end
  return out
end

-- A table as booktabs: \toprule, the header rows, \midrule, the body, \bottomrule
local function booktabs(tbl, label, notes)
  local n = #tbl.colspecs
  local aligns = column_aligns(tbl, n)
  local covered = {}   -- (columns still taken by a cell spanning rows above: their row count left)
  local function row_text(row)
    local cells, col, k = {}, 1, 1
    local list = row.cells
    while col <= n do
      if covered[col] and covered[col] > 0 then
        covered[col] = covered[col] - 1
        cells[#cells + 1] = ""
        col = col + 1
      else
        local cell = list[k]
        k = k + 1
        if not cell then cells[#cells + 1] = ""; col = col + 1
        else
          local span = cell.col_span or 1
          local text = cell_text(cell.contents)
          if (cell.row_span or 1) > 1 then
            for c = col, col + span - 1 do covered[c] = (cell.row_span or 1) - 1 end
          end
          if span > 1 then
            text = "\\multicolumn{" .. span .. "}{" .. (ALIGN[cell.alignment] or "c") .. "}{" .. text .. "}"
          end
          cells[#cells + 1] = text
          col = col + span
        end
      end
    end
    return table.concat(cells, " & ") .. " \\\\"
  end
  local lines = { "\\begin{table}[tbp]", "\\centering" }
  local cap = latex_of(tbl.caption.long or {})
  if cap ~= "" or label ~= "" then
    lines[#lines + 1] = "\\caption{" .. cap .. "}" .. (label ~= "" and ("\\label{" .. label .. "}") or "")
  end
  lines[#lines + 1] = "\\begin{tabular}{@{}" .. table.concat(aligns) .. "@{}}"
  lines[#lines + 1] = "\\toprule"
  local head = tbl.head.rows
  for _, row in ipairs(head) do lines[#lines + 1] = row_text(row) end
  if #head > 0 then lines[#lines + 1] = "\\midrule" end
  for _, body in ipairs(tbl.bodies) do
    for _, row in ipairs(body.head) do lines[#lines + 1] = row_text(row) end
    for _, row in ipairs(body.body) do lines[#lines + 1] = row_text(row) end
  end
  for _, row in ipairs(tbl.foot.rows) do lines[#lines + 1] = row_text(row) end
  lines[#lines + 1] = "\\bottomrule"
  lines[#lines + 1] = "\\end{tabular}"
  if notes and #notes > 0 then
    lines[#lines + 1] = "\\par\\medskip{\\footnotesize " .. (latex_of(notes):gsub("\n\n+", "\\par\n")) .. "\\par}"
  end
  lines[#lines + 1] = "\\end{table}"
  return pandoc.RawBlock("latex", table.concat(lines, "\n"))
end

function Div(div)
  local first = div.content[1]
  if first and first.t == "Table" then
    local label = div.identifier ~= "" and div.identifier or first.identifier
    local notes = {}
    for i = 2, #div.content do notes[#notes + 1] = div.content[i] end
    return booktabs(first, label or "", notes)
  end
end

function Table(tbl)
  return booktabs(tbl, tbl.identifier or "", nil)
end

function RawBlock(b)
  if b.format ~= "latex" then return nil end
  local t = b.text
  if t:match("^\\ifdefined\\FloatBarrier") or t:match("^\\setcounter{secnumdepth}") then return {} end
  -- (a figure: its picture without the box that lets prose's export run it into the margins)
  t = t:gsub("\\makebox%[\\[%a]+%]%[c%](%b{})", function(inner) return inner:sub(2, -2) end)
  -- (a figure's legend and label on lines of their own)
  t = t:gsub("}\\label{", "}\n\\label{")
  return pandoc.RawBlock("latex", t)
end

function RawInline(r)
  if r.format ~= "latex" then return nil end
  -- (a numbered equation: on lines of its own, its label after it)
  local body, label = r.text:match("^\\begin{equation}(.*)\\label{([^}]*)}\\end{equation}$")
  if body then
    return pandoc.RawInline("latex", "\\begin{equation}\n" .. body .. "\n\\label{" .. label .. "}\n\\end{equation}")
  end
end

function Math(m)
  if m.mathtype == "InlineMath" then return pandoc.RawInline("latex", "$" .. m.text .. "$") end
end

function Pandoc(doc)
  local front = {}
  if doc.meta.title then
    front[#front + 1] = pandoc.RawBlock("latex", "\\title{" .. inline_latex(pandoc.utils.type(doc.meta.title) == "Inlines" and doc.meta.title or pandoc.Inlines(pandoc.utils.stringify(doc.meta.title))) .. "}")
  end
  if doc.meta.abstract then
    local ab = doc.meta.abstract
    local blocks = pandoc.utils.type(ab) == "Blocks" and ab or { pandoc.Para(pandoc.Inlines(ab)) }
    front[#front + 1] = pandoc.RawBlock("latex", "\\begin{abstract}\n" .. latex_of(blocks) .. "\n\\end{abstract}")
  end
  if #front > 0 then
    local blocks = pandoc.Blocks(front)
    blocks:extend(doc.blocks)
    doc.blocks = blocks
  end
  return doc
end

-- (the text first, so a table's cells are done when its float is written; a table's Div, with its
-- label and notes, before a table on its own)
return { { Math = Math, RawInline = RawInline }, { Div = Div }, { Table = Table, RawBlock = RawBlock }, { Pandoc = Pandoc } }
