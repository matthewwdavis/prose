--[[
citeforms.lua: how a citation reads in the sentence (natbib's set), on the pages and in every export.

  the usual bracket      (Smith et al., 2020)   [3]               \citep          NormalCitation
  author in the sentence  Smith et al. (2020)    Smith et al. [3]  \citet          AuthorInText
  year only              (2020)                 (2020)            \citeyearpar    SuppressAuthor
  author only             Smith et al.           Smith et al.      \citeauthor     Span.cite-author round it

with text before and after inside it, "(see Smith et al., 2020, Fig. 3)": the prefix on the first
reference, the suffix on the last (the editor's citeforms.js writes them so); a paper of several may
have its own between them ("(Smith et al., 2020, p. 3; Jones, 2019, p. 5)": citeforms.js each).

Run as a filter just before pandoc's citeproc (pandoc_io.citation_args), and before LaTeX's own
natbib citations (json_to_latex). It returns the filter and, for after_citeproc.lua and prose.lua (a
dissertation's chapters, formatted one by one), its two halves: before (this filter) and after
(once citeproc has written the citations).

  - The text after is printed as typed: citeproc would read "Fig. 3" as a locator, which a numbered
    style leaves out and some author-year styles shorten ("2020: 3"). It goes to citeproc as a
    stand-in word and comes back after.
  - Several references in the sentence are each their own: "Smith et al. (2020) and Jones (2019)".
  - A numbered style: the names written before each number (citeproc gives none), year only in
    brackets of its own (natbib's); the reference still cited, unseen, so it keeps its number.
  - Author only: citeproc's author-in-text text, the bracket it ends with taken off (the reference's
    names, "Smith et al.", where that can't be done).
]]

local M = {}

local XREF = { fig = true, tbl = true, eq = true, sfig = true, stbl = true, seq = true, sdata = true, snote = true, sec = true }
local DONE = "@prose-cf"           -- a Cite this filter has made or seen (its text: citeproc writes it)
local SFX = "PROSECITESFX"         -- the stand-in for a text after: PROSECITESFX<n in letters>X (Y: see DELIM)
-- A numbered style's papers with their own text, in a citation of several: the style's comma between
-- numbers ("1,2") can't tell "1, p. 3" from the next paper ("see 1, p. 3,2, p. 5"; citeproc itself
-- writes a text after so, the style having no rule for one: its locators it leaves out). Between such
-- a paper and the papers either side, "; ", as a citation of several reads in an author-year style
-- ("see 1, p. 3; 2, p. 5", "1; also 2"), the papers without one still the style's ("1–3; 4, p. 5"); a
-- text after only the last is the whole citation's ("1,2, and references therein"), left as it was.
-- DELIM goes before such a paper (in its text before, citeproc keeping it with the paper wherever it
-- puts it), and its text after's stand-in ends in Y: the after half puts "; " in place of the comma
-- before the one and after the other.
local DELIM = "PROSECITEDELIMX"

-- (in letters: citeproc takes a word with a digit in it for a page number)
local function letters(n)
  local s = ""
  repeat
    s = string.char(97 + (n - 1) % 26) .. s
    n = (n - 1) // 26
  until n == 0
  return s
end

local function number(s)
  local n = 0
  for c in s:gmatch(".") do n = n * 26 + (c:byte() - 96) end
  return n
end

local function is_xref(id) local p = id:match("^(%a+)%-"); return p ~= nil and XREF[p] == true end

local function done(c) return #c.content == 1 and c.content[1].t == "Str" and c.content[1].text == DONE end

-- A Cite's form from its references' modes: "intext", "year" or "normal"; nil for cross-references
local function form_of(c)
  local modes = {}
  for _, cit in ipairs(c.citations) do
    if is_xref(cit.id) then return nil end
    modes[cit.mode] = true
  end
  if modes.AuthorInText and not modes.NormalCitation and not modes.SuppressAuthor then return "intext" end
  if modes.SuppressAuthor and not modes.NormalCitation and not modes.AuthorInText then return "year" end
  return "normal"
end

local function meta_path(v)
  if v == nil then return nil end
  if pandoc.utils.type(v) == "List" then v = v[1] end
  if v == nil then return nil end
  local s = pandoc.utils.stringify(v)
  return s ~= "" and s or nil
end

local function read_file(path, n)
  local fh = path and io.open(path, "r")
  if not fh then return nil end
  local text = fh:read(n or "a")
  fh:close()
  return text
end

-- The references (CSL JSON, as prose writes them for citeproc), by id
local function read_refs(meta)
  local refs = {}
  local text = read_file(meta_path(meta.bibliography))
  if not text then return refs end
  local ok, data = pcall(pandoc.json.decode, text, false)
  if ok and type(data) == "table" then
    for _, r in ipairs(data) do if type(r) == "table" and r.id then refs[tostring(r.id)] = r end end
  end
  return refs
end

-- Whether a style (CSL, its text) numbers its citations: never a note style; else its category's
-- citation-format ("numeric", or "label": [Smi20] stands as a number does); with none, whether its
-- citation prints a citation number or label, itself or through its macros (a sort key is no number
-- printed). (journals.citation_format, for the editor, reads the category alone)
local function numbers(text)
  text = text:gsub("<!%-%-.-%-%->", "")
  if (text:match("<style%s[^>]*>") or ""):match('class="note"') then return false end
  local format = text:match('citation%-format="([%a%-]+)"')
  if format then return format == "numeric" or format == "label" end
  local citation = text:match("<citation[%s>].-</citation>")
  if not citation then return false end
  local parts, seen, i = { (citation:gsub("<sort[%s>].-</sort>", "")) }, {}, 0
  while i < #parts do
    i = i + 1
    for name in parts[i]:gmatch('macro="([^"]+)"') do
      if not seen[name] then
        seen[name] = true
        local body = text:match('<macro%s+name="' .. name:gsub("%p", "%%%0") .. '"%s*>(.-)</macro>')
        if body then parts[#parts + 1] = body end
      end
    end
  end
  for _, part in ipairs(parts) do
    if part:match('variable="citation%-number"') or part:match('variable="citation%-label"') then return true end
  end
  return false
end

local function numbered_style(meta)
  local text = read_file(meta_path(meta.csl))
  return text ~= nil and numbers(text)
end

-- "Smith", "Smith and Lee", "Smith et al." (natbib's short list); a reference with no authors, its title's first words
local function family(p)
  local f = p.family or p.literal or ""
  local particle = p["non-dropping-particle"]
  return particle and (particle .. " " .. f) or f
end

-- A name that only says the list is cut short: labapp's format.ET_AL_PATTERN ("others", "and others",
-- "et al.", "et al", "et. al.", "et al. Others", "u. a.", "et coll.", "y col."), any capitals, whole in
-- one part or split across given and family with the given part in lower case; "Other" or {"given":
-- "Ann", "family": "Others"} are people (labapp format.is_et_al; citeforms.js isOthers)
local NAME_PARTS = { "literal", "given", "dropping-particle", "non-dropping-particle", "family", "suffix" }
-- Python's spaces (labapp's \s and strip()), which Lua's %s doesn't know: the no-break, thin and
-- narrow no-break spaces and the rest, each made a plain space first; and "ſ" (long s), which
-- Python's re.IGNORECASE reads as "s"
local SPACES = { "\194\133", "\194\160", "\225\154\128", "\226\128\168", "\226\128\169", "\226\128\175",
  "\226\129\159", "\227\128\128", "\28", "\29", "\30", "\31" }
for c = 128, 138 do SPACES[#SPACES + 1] = "\226\128" .. string.char(c) end   -- (U+2000 to U+200A)
local function plain(x)
  for _, sp in ipairs(SPACES) do x = x:gsub(sp, " ") end
  return x
end
local function trim(x) x = plain(x); return (x:gsub("^%s+", ""):gsub("%s+$", "")) end
local function et_al_words(s)
  s = plain(s):gsub("\197\191", "s"):lower()
  if s:match("^others$") or s:match("^et%s+al%.?%s+others$") or s:match("^and%s+others$")
    or s:match("^u%.%s?a%.$") or s:match("^et%s+coll%.$") or s:match("^y%s+cols?%.$") then
    return true
  end
  local rest = s:match("^et%.%s*al(.*)$") or s:match("^et%s+al(.*)$")
  return rest == "" or rest == "." or rest == "\226\128\166" or rest == "," or rest == ".," or rest == "\226\128\166,"
end
local function is_others(p)
  if type(p) ~= "table" then return false end
  local parts = {}
  for _, k in ipairs(NAME_PARTS) do
    local v = p[k] and trim(pandoc.utils.stringify(p[k])) or ""
    if v ~= "" then parts[#parts + 1] = v end
  end
  if #parts == 0 then return false end
  local given = p.given and trim(pandoc.utils.stringify(p.given)) or ""
  if #parts > 1 and given ~= given:lower() then return false end
  return et_al_words(table.concat(parts, " "))
end

-- "Smith et al." for a list cut short, however many names it keeps
function M.names(ref, key)
  if not ref then return key end
  local a, cut = {}, false
  for _, p in ipairs(ref.author or ref.editor or {}) do
    if is_others(p) then cut = true else a[#a + 1] = p end
  end
  if #a == 0 then
    local t = tostring(ref.title or key)
    return t:match("^(%S+%s+%S+)") or t
  end
  if cut or #a > 2 then return family(a[1]) .. " et al." end
  if #a == 1 then return family(a[1]) end
  return family(a[1]) .. " and " .. family(a[2])
end

local function year(ref)
  local issued = ref and ref.issued
  local parts = type(issued) == "table" and issued["date-parts"]
  local y = type(parts) == "table" and type(parts[1]) == "table" and parts[1][1]
  if type(y) == "number" then return string.format("%d", y) end
  return y and tostring(y) or "n.d."
end

-- "A", "A and B", "A, B and C"; commas only (commas: author only, whose names may have "and" in them)
local function joined(parts, commas)
  local out = pandoc.Inlines({})
  for i, p in ipairs(parts) do
    if i > 1 and i == #parts and not commas then out:extend({ pandoc.Space(), pandoc.Str("and"), pandoc.Space() })
    elseif i > 1 then out:extend({ pandoc.Str(","), pandoc.Space() }) end
    out:extend(p)
  end
  return out
end

local function cite(cit, mode, prefix, suffix)
  return pandoc.Cite({ pandoc.Str(DONE) }, { pandoc.Citation(cit.id, mode, prefix or {}, suffix or {}) })
end

-- The before half. ctx: {natbib, numbered, refs, held}
local function convert(el, form, ctx)
  local cits = el.citations
  local first, last = cits[1], cits[#cits]
  local prefix, suffix = first.prefix, last.suffix
  -- (the text after, held back from citeproc: a stand-in word it can't read as a locator; delim: its
  -- paper set apart from the others with "; ", DELIM)
  local function hold(sfx, delim)
    if ctx.natbib or #sfx == 0 then return sfx end
    ctx.held:insert(pandoc.MetaInlines(sfx))
    return pandoc.Inlines({ pandoc.Str(","), pandoc.Space(), pandoc.Str(SFX .. letters(#ctx.held) .. (delim and "Y" or "X")) })
  end
  local function before_text(out)
    if #prefix > 0 then out:extend(prefix); out:insert(pandoc.Space()) end
    return out
  end
  if form == "author" then
    local parts = {}
    for _, cit in ipairs(cits) do
      local ref = ctx.refs[cit.id]
      if ctx.natbib then
        parts[#parts + 1] = pandoc.Inlines({ pandoc.RawInline("latex", "\\citeauthor{" .. cit.id .. "}") })
      elseif ctx.numbered then
        -- (cited, unseen: it keeps its number and its place in the reference list)
        local p = pandoc.Inlines({ pandoc.Span({ cite(cit, "NormalCitation") }, pandoc.Attr("", { "prose-cf-hide" })) })
        p:extend(pandoc.Inlines(M.names(ref, cit.id)))
        parts[#parts + 1] = p
      else
        parts[#parts + 1] = pandoc.Inlines({ pandoc.Span({ cite(cit, "AuthorInText"),
          pandoc.Span({ cite(cit, "SuppressAuthor") }, pandoc.Attr("", { "prose-cf-strip" })) },
          pandoc.Attr("", { "prose-cf-author" }, { names = M.names(ref, cit.id) })) })
      end
    end
    return joined(parts, true)
  end
  if form == "intext" then
    local parts = {}
    for i, cit in ipairs(cits) do
      local sfx = hold(cit.suffix)
      -- (a paper's own text before it, after the first)
      local p = pandoc.Inlines({})
      if i > 1 and #cit.prefix > 0 then p:extend(cit.prefix); p:insert(pandoc.Space()) end
      if ctx.numbered and not ctx.natbib then
        p:extend(pandoc.Inlines(M.names(ctx.refs[cit.id], cit.id)))
        p:insert(pandoc.Space())
        p:insert(cite(cit, "NormalCitation", {}, sfx))
      else
        p:insert(cite(cit, "AuthorInText", {}, sfx))
      end
      parts[#parts + 1] = p
    end
    local out = before_text(pandoc.Inlines({}))
    out:extend(joined(parts))
    return out
  end
  if form == "year" and ctx.numbered and not ctx.natbib then
    -- (natbib's year in brackets: no number; the references cited unseen, for their numbers)
    local out = pandoc.Inlines({})
    for _, cit in ipairs(cits) do out:insert(pandoc.Span({ cite(cit, "NormalCitation") }, pandoc.Attr("", { "prose-cf-hide" }))) end
    out:insert(pandoc.Str("("))
    before_text(out)
    for i, cit in ipairs(cits) do
      if i > 1 then out:extend({ pandoc.Str(";"), pandoc.Space() }) end
      if i > 1 and #cit.prefix > 0 then out:extend(cit.prefix); out:insert(pandoc.Space()) end
      out:insert(pandoc.Str(year(ctx.refs[cit.id])))
      if i < #cits then out:extend(cit.suffix) end
    end
    out:extend(suffix)
    out:insert(pandoc.Str(")"))
    return out
  end
  -- The usual bracket, and year only in an author-year style: citeproc's, the text after held back
  el.content = { pandoc.Str(DONE) }
  -- (only where a paper has its own text: after it, before the last, or before it, after the first. The
  -- last's text after alone is the citation's, "1,2, and references therein", as the style writes it)
  local delim = false
  if ctx.numbered and not ctx.natbib then
    for i, cit in ipairs(cits) do
      if (i < #cits and #cit.suffix > 0) or (i > 1 and #cit.prefix > 0) then delim = true end
    end
  end
  for i, cit in ipairs(cits) do
    local own = delim and (#cit.suffix > 0 or (i > 1 and #cit.prefix > 0))
    if #cit.suffix > 0 then cit.suffix = hold(cit.suffix, delim) end
    if own then
      local pre = pandoc.Inlines({ pandoc.Str(DELIM) })
      if #cit.prefix > 0 then pre:insert(pandoc.Space()); pre:extend(cit.prefix) end
      cit.prefix = pre
    end
  end
  el.citations = cits
  return pandoc.Inlines({ el })
end

function M.before(doc)
  local ctx = {
    natbib = FORMAT:match("latex") ~= nil and doc.meta["prose-citeproc"] == nil,
    numbered = numbered_style(doc.meta),
    refs = read_refs(doc.meta),
    held = pandoc.List({}),
  }
  local function inlines(list)
    local out, changed = pandoc.Inlines({}), false
    for _, el in ipairs(list) do
      local form, target = nil, el
      if el.t == "Span" and el.classes:includes("cite-author") then
        local c = nil
        for _, x in ipairs(el.content) do if x.t == "Cite" then c = x end end
        if c and form_of(c) and not done(c) then form, target = "author", c end
      elseif el.t == "Cite" and not done(el) then
        form = form_of(el)
      end
      if form then
        out:extend(convert(target, form, ctx))
        changed = true
      else
        out:insert(el)
      end
    end
    if changed then return out end
  end
  doc = doc:walk({ traverse = "topdown", Inlines = inlines })
  if #ctx.held > 0 then doc.meta["prose-cite-suffixes"] = pandoc.MetaList(ctx.held) end
  return doc
end

-- The after half: the names of an author-only citation, the unseen citations gone, each text after
-- put back in place of its stand-in

local function strip_author(span)
  local fallback = pandoc.Inlines(span.attributes.names or "")
  local a, s = span.content[1], span.content[2]
  if not (a and s and a.t == "Cite") then return fallback end
  local atext, stext = pandoc.utils.stringify(a.content), pandoc.utils.stringify(s)
  if stext == "" or #atext <= #stext or atext:sub(-#stext) ~= stext then return fallback end
  local want, have = #atext - #stext, 0
  local out = pandoc.Inlines({})
  for _, el in ipairs(a.content) do
    local n = #pandoc.utils.stringify(el)
    if have + n > want then break end
    out:insert(el)
    have = have + n
  end
  if have ~= want then return fallback end
  while #out > 0 and (out[#out].t == "Space" or out[#out].t == "SoftBreak") do out:remove(#out) end
  return #out > 0 and out or fallback
end

local function starts_with_comma(sfx)
  return #sfx > 0 and sfx[1].t == "Str" and sfx[1].text:sub(1, 1) == ","
end

-- The text before `out`'s end, the style's comma between two papers made "; " (DELIM): true when
-- there was one (or a "; " already), false at the citation's start
local function semicolon_before(out)
  local n = #out
  if n > 0 and out[n].t == "Space" then n = n - 1 end
  local prev = out[n]
  if not (prev and prev.t == "Str") then return false end
  local t = prev.text
  if t:sub(-1) == "," then out[n] = pandoc.Str(t:sub(1, -2) .. ";")
  elseif t:sub(-1) ~= ";" then return false end
  if n == #out then out:insert(pandoc.Space()) end
  return true
end

-- The comma citeproc wrote before a stand-in, put inside a closing quote by the locale's punctuation in
-- quote ("“Leaf curl,”", the quote as text or a Quoted, in a Span or not), at `list`'s end: replaced by
-- `with` ("" none). True when there was one
local CLOSING = { "\u{201D}", "\u{2019}", "\u{00BB}", '"', "'" }
local function comma_in_quote(list, with)
  local last = list[#list]
  if not last then return false end
  if last.t == "Span" then
    local content = last.content
    local found = comma_in_quote(content, with)
    if found then last.content = content end
    return found
  end
  if last.t == "Quoted" then
    local content, inner = last.content, last.content[#last.content]
    if not (inner and inner.t == "Str" and inner.text:sub(-1) == ",") then return false end
    if #inner.text > 1 or with ~= "" then content[#content] = pandoc.Str(inner.text:sub(1, -2) .. with) else content:remove(#content) end
    last.content = content
    return true
  end
  if last.t ~= "Str" then return false end
  for _, q in ipairs(CLOSING) do
    if #last.text >= #q and last.text:sub(-#q) == q then
      local rest = last.text:sub(1, -#q - 1)
      if rest:sub(-1) == "," then
        list[#list] = pandoc.Str(rest:sub(1, -2) .. with .. q)
        return true
      end
      local before = list[#list - 1]
      if rest == "" and before and before.t == "Str" and before.text:sub(-1) == "," then
        if #before.text > 1 or with ~= "" then list[#list - 1] = pandoc.Str(before.text:sub(1, -2) .. with) else list:remove(#list - 1) end
        return true
      end
      return false
    end
  end
  return false
end

local function put_back(list, held)
  local out, changed = pandoc.Inlines({}), false
  local queue = pandoc.List({})
  for _, el in ipairs(list) do queue:insert(el) end
  local i = 0
  while i < #queue do
    i = i + 1
    local el = queue[i]
    local s, e, n, kind = nil, nil, nil, nil
    if el.t == "Str" then s, e, n, kind = el.text:find(SFX .. "(%l+)([XY])") end
    local ds, de = nil, nil
    if el.t == "Str" then ds, de = el.text:find(DELIM, 1, true) end
    if ds and (not s or ds < s) then
      -- (DELIM: the comma before it made "; ", or nothing at the citation's start; it goes, with the space after it)
      changed = true
      if ds > 1 then out:insert(pandoc.Str(el.text:sub(1, ds - 1))) end
      semicolon_before(out)
      if de < #el.text then queue:insert(i + 1, pandoc.Str(el.text:sub(de + 1)))
      elseif queue[i + 1] and queue[i + 1].t == "Space" then queue:remove(i + 1) end
      goto continue
    end
    do
      local sfx = n and held[number(n)]
      if sfx then
        changed = true
        sfx = pandoc.Inlines(sfx)
        if starts_with_comma(sfx) then
          -- ("Fig. 3" after the comma citeproc put before the stand-in)
          sfx = sfx:clone()
          if #sfx[1].text > 1 then sfx[1] = pandoc.Str(sfx[1].text:sub(2)) else sfx:remove(1) end
          while #sfx > 0 and sfx[1].t == "Space" do sfx:remove(1) end
        else
          -- ("; also": the comma and space citeproc put before it taken away)
          if #out > 0 and out[#out].t == "Space" then out:remove(#out) end
          local prev = out[#out]
          if prev and prev.t == "Str" and prev.text:sub(-1) == "," then
            if #prev.text > 1 then out[#out] = pandoc.Str(prev.text:sub(1, -2)) else out:remove(#out) end
          elseif prev then
            -- (the comma inside a closing quote, "“Leaf curl,”": out of it, and the text after's own full
            -- stop in its place, where citeproc puts a full stop after a quote in such a locale)
            local stop = sfx[1] and sfx[1].t == "Str" and sfx[1].text:sub(1, 1) == "."
            if comma_in_quote(out, stop and "." or "") and stop then
              sfx = sfx:clone()
              if #sfx[1].text > 1 then sfx[1] = pandoc.Str(sfx[1].text:sub(2)) else sfx:remove(1) end
            end
          end
        end
        if s > 1 then out:insert(pandoc.Str(el.text:sub(1, s - 1))) end
        out:extend(sfx)
        local rest = el.text:sub(e + 1)
        -- (Y: the style's comma to the next paper made "; ", DELIM)
        if kind == "Y" and rest:sub(1, 1) == "," then
          out:insert(pandoc.Str(";"))
          rest = rest:sub(2)
          if rest ~= "" then out:insert(pandoc.Space()) end
        end
        -- (the rest of the word looked at again: a second paper's text may be in it)
        if rest ~= "" then queue:insert(i + 1, pandoc.Str(rest)) end
      else
        out:insert(el)
      end
    end
    ::continue::
  end
  if changed then return out end
end

function M.after(doc)
  local held = doc.meta["prose-cite-suffixes"]
  doc.meta["prose-cite-suffixes"] = nil
  doc = doc:walk({
    Span = function(s)
      if s.classes:includes("prose-cf-hide") then return {} end
      if s.classes:includes("prose-cf-author") then return strip_author(s) end
    end,
  })
  -- (always: a paper set apart by its own text before it, DELIM, may come with no text after anywhere
  -- in the document, nothing held)
  held = held or pandoc.List({})
  doc = doc:walk({ Inlines = function(list) return put_back(list, held) end })
  -- (citation_texts, for the editor: each citation as the words it shows)
  if doc.meta["prose-cite-texts"] ~= nil then doc = doc:walk({ Cite = function(c) return c.content end }) end
  return doc
end

return { { Pandoc = M.before }, before = M.before, after = M.after, names = M.names, is_others = is_others }
