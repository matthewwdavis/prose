--[[
index.lua: the index (Insert ▸ Index Entry, Insert ▸ Index: editor/src/indexentries.js), run just
before prose.lua.

  Each entry is Span.indexentry (term, sub) round the words it's for; the index is Div.toc
  (kind=index) where it goes. Each format gets its own:
  - Typst (the pages on screen, and PDF): #metadata((term, sub)) <prose-index> at the words, and
    at the index a list in two columns, by letter, with the page numbers the pages print.
  - LaTeX: \index{term!sub} after the words, and \printindex (imakeidx, which pandoc_io puts in
    the preamble when there's an index: makeindex sorts it, as Overleaf runs it).
  - Word: an XE field after the words, and an INDEX field Word fills in with the pages when it
    opens the file (shown filled in already, without pages, until then).
  A heading's or a caption's entries go just after it (Typst and LaTeX print headings and captions
  again in the contents and lists, which would index them twice): a heading's at the start of the
  paragraph after it. Left-out text makes no entries: an entry in Span.leftout stays in it, and
  prose.lua drops it whole.
]]

local is_word = FORMAT:match("docx") ~= nil
local is_typst = FORMAT:match("typst") ~= nil
local is_latex = FORMAT:match("latex") ~= nil
local thesis = false

local function attr_of(s)
  return s.attributes.term or pandoc.utils.stringify(s.content), s.attributes.sub or ""
end

local function left_out(el)
  return el.classes and el.classes:includes("leftout")
end

-- (how the index orders terms: lower case, accents left off, as the editor orders them)
local FOLD = {}
for plain, accented in pairs({ a = "àáâãäåāăą", c = "çćĉċč", d = "ďđ", e = "èéêëēĕėęě", g = "ĝğġģ", h = "ĥħ", i = "ìíîïĩīĭįı",
  j = "ĵ", k = "ķ", l = "ĺļľŀł", n = "ñńņňŉ", o = "òóôõöøōŏő", r = "ŕŗř", s = "śŝşšß", t = "ţťŧ", u = "ùúûüũūŭůűų",
  w = "ŵ", y = "ýÿŷ", z = "źżž", ae = "æ", oe = "œ" }) do
  for _, c in utf8.codes(accented) do FOLD[utf8.char(c)] = plain end
end
local function sort_key(s)
  return (pandoc.text.lower(s):gsub(utf8.charpattern, function(c) return FOLD[c] end))
end

-- 1. Each entry as its format writes it
local function typst_string(s)
  return '"' .. s:gsub("\\", "\\\\"):gsub('"', '\\"') .. '"'
end

-- (LaTeX: LaTeX's own characters escaped, makeindex's quoted with "; a term with any of LaTeX's
-- sorted by its plain letters, key@shown)
local LATEX_CHAR = { ["\\"] = "\\textbackslash{}", ["{"] = "\\{", ["}"] = "\\}", ["#"] = "\\#", ["$"] = "\\$", ["%"] = "\\%",
  ["&"] = "\\&", ["_"] = "\\_", ["^"] = "\\^{}", ["~"] = "\\~{}" }
local function latex_part(s)
  local quote = function(x) return (x:gsub('[!@|"]', '"%0')) end
  local shown = s:gsub("[\\{}#$%%&_^~]", LATEX_CHAR)
  local plain = s:gsub("[\\{}#$%%&_^~]", ""):gsub(utf8.charpattern, function(c) local f = FOLD[pandoc.text.lower(c)]; return f end)
  if (shown == s and plain == s) or plain == "" then return quote(shown) end
  return quote(plain) .. "@" .. quote(shown)
end

local function xml_escape(s)
  return (s:gsub("&", "&amp;"):gsub("<", "&lt;"):gsub(">", "&gt;"))
end

-- (Word's field text: a quotation mark or backslash escaped, a colon as \: since a colon starts a
-- sub-entry)
local function word_part(s)
  return (s:gsub("\\", "\\\\"):gsub('"', '\\"'):gsub(":", "\\:"))
end

local function entry_raw(term, sub)
  if is_typst then
    return pandoc.RawInline("typst", "#metadata((term: " .. typst_string(term) .. ", sub: " .. typst_string(sub) .. ", key: "
      .. typst_string(sort_key(term)) .. ", subkey: " .. typst_string(sort_key(sub)) .. "))<prose-index>")
  elseif is_latex then
    return pandoc.RawInline("latex", "\\index{" .. latex_part(term) .. (sub ~= "" and ("!" .. latex_part(sub)) or "") .. "}")
  elseif is_word then
    local code = 'XE "' .. word_part(term) .. (sub ~= "" and (":" .. word_part(sub)) or "") .. '"'
    return pandoc.RawInline("openxml", '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> '
      .. xml_escape(code) .. ' </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>')
  end
  return nil
end

-- 2. A heading's or caption's entries taken out of it (Typst and LaTeX), not those in left-out text
local function take_entries(block)
  local found = {}
  local filter
  filter = {
    traverse = "topdown",
    Span = function(s)
      if left_out(s) then return nil, false end
      if s.classes:includes("indexentry") then
        local term, sub = attr_of(s)
        found[#found + 1] = { term = term, sub = sub }
        return pandoc.Inlines(s.content):walk(filter), false
      end
    end,
  }
  return block:walk(filter), found
end

local function entries_block(found)
  local inl = pandoc.Inlines({})
  for _, e in ipairs(found) do inl:insert(entry_raw(e.term, e.sub)) end
  return pandoc.Plain(inl)
end

local function is_table_div(b)
  return b.t == "Div" and (b.identifier:match("^tbl%-") or b.identifier:match("^stbl%-")) ~= nil
end

local function move_out(blocks)
  local out = pandoc.Blocks({})
  local carry = nil   -- (a heading's entries, for the paragraph after it)
  for _, b in ipairs(blocks) do
    if carry and (b.t == "Para" or b.t == "Plain") then
      local c = pandoc.Inlines({})
      for _, e in ipairs(carry) do c:insert(entry_raw(e.term, e.sub)) end
      c:extend(b.content)
      b.content = c
      carry = nil
    elseif carry then
      out:insert(entries_block(carry))
      carry = nil
    end
    local head, float = b.t == "Header", b.t == "Figure" or is_table_div(b)
    if head or float then
      local found
      b, found = take_entries(b)
      out:insert(b)
      if #found > 0 then
        if head then carry = found else out:insert(entries_block(found)) end
      end
    else
      out:insert(b)
    end
  end
  if carry then out:insert(entries_block(carry)) end
  return out
end

-- 3. The index itself
-- (every entry, for Word's index before Word fills it in: not those in left-out text)
local function all_entries(doc)
  local terms, order = {}, {}
  doc:walk({
    traverse = "topdown",
    Div = function(d) if left_out(d) then return nil, false end end,
    Span = function(s)
      if left_out(s) then return nil, false end
      if s.classes:includes("indexentry") then
        local term, sub = attr_of(s)
        if not terms[term] then terms[term] = {}; order[#order + 1] = term end
        if sub ~= "" then terms[term][sub] = true end
      end
    end,
  })
  local key = sort_key
  table.sort(order, function(a, b) if key(a) == key(b) then return a < b end return key(a) < key(b) end)
  local out = {}
  for _, t in ipairs(order) do
    local subs = {}
    for s in pairs(terms[t]) do subs[#subs + 1] = s end
    table.sort(subs, function(a, b) return key(a) < key(b) end)
    out[#out + 1] = { term = t, subs = subs }
  end
  return out
end

local TYPST_INDEX = [=[
#context {
  let found = query(<prose-index>)
  let terms = (:)
  for m in found {
    let loc = m.location()
    let pat = loc.page-numbering()
    let p = (n: loc.page(), shown: if pat == none { str(loc.page()) } else { numbering(pat, ..counter(page).at(loc)) })
    let t = m.value.term
    if t not in terms { terms.insert(t, (key: m.value.key, pages: (), subs: (:))) }
    if m.value.sub == "" { terms.at(t).pages.push(p) } else {
      if m.value.sub not in terms.at(t).subs { terms.at(t).subs.insert(m.value.sub, (key: m.value.subkey, pages: ())) }
      terms.at(t).subs.at(m.value.sub).pages.push(p)
    }
  }
  let pages(ps) = {
    let seen = ()
    let one = ()
    for p in ps.sorted(key: p => p.n) { if p.n not in seen { seen.push(p.n); one.push(p) } }
    let out = ()
    let i = 0
    while i < one.len() {
      let j = i
      while j + 1 < one.len() and one.at(j + 1).n == one.at(j).n + 1 { j += 1 }
      if j - i >= 2 { out.push(one.at(i).shown + "–" + one.at(j).shown) } else { for k in range(i, j + 1) { out.push(one.at(k).shown) } }
      i = j + 1
    }
    out.join(", ")
  }
  let letter(k) = {
    let c = upper(k.clusters().first())
    if c.match(regex("^\\p{L}$")) != none { c } else { "#" }
  }
  let line(words, ps, indent) = pad(left: indent, par(hanging-indent: 1.2em, first-line-indent: 0pt, justify: false)[#words#if ps.len() > 0 [, #pages(ps)]])
  let rows = ()
  let last = none
  for t in terms.keys().sorted(key: k => (terms.at(k).key, k)) {
    let l = letter(terms.at(t).key)
    if l != last { rows.push(block(above: 0.9em, below: 0.4em, sticky: true, strong(l))); last = l }
    rows.push(line(t, terms.at(t).pages, 0pt))
    let subs = terms.at(t).subs
    for s in subs.keys().sorted(key: k => (subs.at(k).key, k)) { rows.push(line(s, subs.at(s).pages, 1em)) }
  }
  set par(spacing: 0.3em)
  if rows.len() > 0 { columns(2, gutter: 1.6em, rows.join()) }
}]=]

local function word_index(entries)
  local level = thesis and '<w:outlineLvl w:val="0"/>' or ""
  local parts = { '<w:p><w:pPr><w:pStyle w:val="TOCHeading"/>' .. level .. '</w:pPr><w:r><w:t>Index</w:t></w:r></w:p>' }
  local begin = '<w:r><w:fldChar w:fldCharType="begin" w:dirty="true"/></w:r><w:r><w:instrText xml:space="preserve"> INDEX \\h "A" \\c "2" </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>'
  local first = true
  local function para(style, text)
    parts[#parts + 1] = '<w:p><w:pPr><w:pStyle w:val="' .. style .. '"/></w:pPr>' .. (first and begin or "")
      .. '<w:r><w:t xml:space="preserve">' .. xml_escape(text) .. '</w:t></w:r></w:p>'
    first = false
  end
  if #entries == 0 then
    parts[#parts + 1] = '<w:p>' .. begin .. '<w:r><w:t>Update this field (right-click it) to fill it in.</w:t></w:r></w:p>'
  else
    for _, e in ipairs(entries) do
      para("Index1", e.term)
      for _, s in ipairs(e.subs) do para("Index2", s) end
    end
  end
  parts[#parts + 1] = '<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>'
  return pandoc.RawBlock("openxml", table.concat(parts))
end

local function index_block(entries)
  if is_typst then
    return pandoc.RawBlock("typst", "#heading(numbering: none, outlined: " .. (thesis and "true" or "false") .. ")[Index]\n" .. TYPST_INDEX)
  elseif is_latex then
    return pandoc.RawBlock("latex", "\\printindex")
  elseif is_word then
    return word_index(entries)
  end
  return nil
end

function Pandoc(doc)
  if not (is_typst or is_latex or is_word) then return nil end
  local th = doc.meta["prose-thesis"]
  thesis = th == true or (th ~= nil and pandoc.utils.stringify(th) == "true")
  local entries = is_word and all_entries(doc) or {}
  if is_typst or is_latex then doc = doc:walk({ Blocks = move_out }) end
  return doc:walk({
    Span = function(s)
      if not s.classes:includes("indexentry") then return nil end
      local term, sub = attr_of(s)
      local out = pandoc.Inlines({})
      -- (Typst: where the words start, so a page break inside them takes the page they start on)
      if is_typst then out:insert(entry_raw(term, sub)) end
      out:extend(s.content)
      if not is_typst then out:insert(entry_raw(term, sub)) end
      return out
    end,
    Div = function(d)
      if d.classes:includes("toc") and d.attributes.kind == "index" then return index_block(entries) end
    end,
  })
end

return { { Pandoc = Pandoc } }
