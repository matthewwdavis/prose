// prose: the pages on screen and in PDF, for every journal. The journal sets the paper, the
// figure label and the caption style (prose/journals.py, typst_variables); the document can
// change each style's font and size (Home ▸ Font). The editor's page sheets copy these settings.

// A figure at its true size, with any crop (millimetres off each edge), centred over the text
// block even when it is wider; its alt text for screen readers
#let truesize(path, width: auto, page: none, alt: none, crop-top: 0mm, crop-bottom: 0mm, crop-left: 0mm, crop-right: 0mm) = layout(size => {
  let img = if page == none { image(path, width: width, alt: alt) } else { image(path, width: width, page: page, alt: alt) }
  let cropped = crop-top > 0mm or crop-bottom > 0mm or crop-left > 0mm or crop-right > 0mm
  let shown = if cropped {
    let full = measure(img)
    // (the picture at its full height as well as its width: given only a width, Typst fits it to
    // the shorter box by centring it, and the crop lands (top + bottom) / 2 too far down it)
    let whole = if page == none { image(path, width: full.width, height: full.height, alt: alt) } else { image(path, width: full.width, height: full.height, page: page, alt: alt) }
    box(width: full.width - crop-left - crop-right, height: full.height - crop-top - crop-bottom, clip: true,
      move(dx: -crop-left, dy: -crop-top, whole))
  } else { img }
  let w = if type(width) == length { width - crop-left - crop-right } else { none }
  // (wider than the text: centred on it, over both margins alike. Typst centres it itself in a figure,
  // so it's moved from the left of a box the text's width, not from where Typst put it, which moved
  // it 10 mm too far left for a 180 mm figure on A4)
  if w != none and w > size.width {
    box(width: size.width, align(left, move(dx: -(w - size.width) / 2, box(width: w, shown))))
  } else { shown }
})

// A figure shown again at the end (a template that keeps figures together there too): the same
// picture and caption, under its number, without counting it twice
#let repeated-figure(art, label, caption) = block(width: 100%, breakable: false, above: 1.4em, below: 1.4em)[
  #align(center, art)
  #v(0.5em)
  #set align(left)
  $if(caption-size)$#set text(size: $caption-size$pt)$endif$
  $if(caption-font)$#set text(font: ($caption-fonts$, "Arial", "Liberation Sans"))$endif$
  #strong(label) #caption
]

#let horizontalRule = line(start: (25%, 0%), end: (75%, 0%))
#let divider = horizontalRule

#set document(title: [$if(title)$$title$$endif$])
#set page(paper: "$if(paper)$$paper$$else$a4$endif$", margin: $if(margin)$$margin$$else$25mm$endif$, numbering: "1"$if(page-number-left)$, number-align: left + bottom$endif$$if(running-head)$,
  header: context grid(columns: (1fr, auto), align: (left + horizon, right + horizon),
    text(size: 9pt)[$running-head$],
    $if(header-logo)$if counter(page).get().first() == 1 { image("$header-logo$", height: 0.28in) }$else$[]$endif$)$endif$)
#set text(font: ($if(normal-fonts)$$normal-fonts$, $endif$"Times New Roman", "Times", "Liberation Serif", "Tinos", "TeX Gyre Termes"), size: $if(normal-size)$$normal-size$pt$else$12pt$endif$, lang: "en")
#set par(justify: $if(ragged)$false$else$true$endif$, leading: $if(submission)$1.25em$else$0.65em$endif$, spacing: 1.1em)
#set text(hyphenate: $if(hyphenate)$true$else$false$endif$)   // (a word broken with a hyphen at a line's end only with Layout ▸ Hyphenate on: never in the title, the authors or a heading)
$if(submission)$
#set par.line(numbering: "1", number-clearance: 6mm)
$endif$
#set heading(numbering: $if(numbered-headings)$"1.1.1"$else$none$endif$)
// Code boxes (command-line text): a light box, the monospaced font Typst carries, single-spaced
#show raw.where(block: true): it => block(fill: luma(245), inset: (x: 8pt, y: 6pt), radius: 3pt, width: 100%, breakable: true,
  par(leading: 0.5em, justify: false, text(size: 0.85em, it)))
#show heading.where(level: 1): set text(size: $if(h1-size)$$h1-size$pt$else$14pt$endif$, weight: "bold"$if(h1-font)$, font: ($h1-fonts$)$endif$$if(h1-color)$, fill: rgb("$h1-color$")$endif$)
#show heading.where(level: 2): set text(size: $if(h2-size)$$h2-size$pt$else$12pt$endif$, weight: "bold"$if(h2-font)$, font: ($h2-fonts$)$endif$)
#show heading.where(level: 3): set text(size: $if(h3-size)$$h3-size$pt$else$12pt$endif$, weight: "bold"$if(h3-upright)$$else$, style: "italic"$endif$$if(h3-font)$, font: ($h3-fonts$)$endif$)
#show heading: set block(above: 1.4em, below: 0.8em)
#show heading: set text(hyphenate: false)   // (a heading isn't broken with a hyphen,
#show heading: set par(justify: false)      // nor stretched to the margin: ragged, as the title is; one justified by hand stays so, prose.lua)
// (a figure floated to a page's top or bottom stays in the section it's placed in: those still to be
// placed go before the next heading, of any level)
#show heading: it => { place.flush(); it }
$if(quote-font)$
#show quote: set text(font: ($quote-fonts$))
$endif$
$if(quote-size)$
#show quote: set text(size: $quote-size$pt)
$endif$
#set math.equation(numbering: "(1)", supplement: [equation])
#show figure.where(kind: image): set figure(supplement: [$if(fig-label)$$fig-label$$else$Fig.$endif$])
#show figure.where(kind: table): set figure(supplement: [Table])
#show figure.where(kind: table): set figure.caption(position: top)
// (a supplementary or Extended Data table: its caption above it and the tables' separator, as a table's)
#show figure.where(kind: "stbl"): set figure.caption(position: top)
#show figure.where(kind: "etbl"): set figure.caption(position: top)
#show figure.caption: set align(left)
$if(caption-size)$
#show figure.caption: set text(size: $caption-size$pt)
$endif$
$if(caption-font)$
#show figure.caption: set text(font: ($caption-fonts$, "Arial", "Liberation Sans"))
$endif$
$if(xref-bold)$
#show ref: it => if it.element != none and it.element.func() == figure { strong(it) } else { it }
$endif$
// (the legend as wide as the text, so it starts at the text's left edge however long its lines;
// its number in bold, then the journal's " |", full stop or nothing: prose/journals.py LEGENDS)
// (a label set by hand, own-label: the mark at the legend's start, printed instead; "" none)
#let prose-own-label(body) = {
  let first = if body.func() == metadata { body } else if body.has("children") and body.children.len() > 0 { body.children.first() } else { none }
  if first != none and first.func() == metadata and type(first.value) == dictionary and "prose-label" in first.value { first.value.at("prose-label") } else { none }
}
#show figure.caption: it => context { let own = prose-own-label(it.body); block(width: 100%)[#if own == none [*#if it.supplement != none [#it.supplement ]#it.counter.display(it.numbering)#if it.kind in (table, "stbl", "etbl") [$if(table-bar)$ |$elseif(table-nosep)$$else$.$endif$] else [$if(caption-bar)$ |$elseif(caption-nosep)$$else$.$endif$]* #it.body] else if own == "" [#it.body] else [*#own* #it.body]] }
#set table(inset: 6pt, stroke: none)
#set list(indent: 1em)
#set enum(indent: 1em)

// The title block: the title, the authors and their addresses (not justified, and no word broken
// with a hyphen), the abstract and the keywords. Typeset here, or (a two-column template) above the
// columns by prose-columns
#let prose-titleblock = [
#[
#set par(justify: false)
#set text(hyphenate: false)
$if(title)$
#align($if(title-left)$left$else$center$endif$)[#text(size: $if(title-size)$$title-size$pt$else$17pt$endif$, weight: $if(title-regular)$"regular"$else$"bold"$endif$$if(title-font)$, font: ($title-fonts$)$endif$)[$title$]]
$endif$
$if(prose-author-block)$
// (a template with the authors in the text, and an abstract from the abstract box: the author block
// here, between the title and the abstract: pandoc_io.authors_first)
$prose-author-block$
$endif$
$if(authors-in-text)$
$else$
$if(authors)$
#align(center)[$for(authors)$$it.given$ $it.family$$if(it.affiliation)$#super[$it.affiliation$]$endif$$if(it.equal-number)$#super[$if(it.affiliation)$,$endif$$it.equal-number$]$endif$$if(it.corresponding)$#super[\*]$endif$$if(it.equal-mark)$#super[$it.equal-mark$]$endif$$sep$, $endfor$]
$endif$
$if(affiliations)$
#align(center)[#text(10pt)[$for(affiliations)$#super[$it.id$]$it.name$$sep$ \ $endfor$]]
$endif$
$if(prose-equal-before)$
// (who contributed equally, where the journal has it before the correspondence line, as numbered
// on from the affiliations: pandoc_io.equal_meta)
#align(center)[#text(10pt)[$for(prose-equal-notes)$#super[$it.mark$]$it.text$$sep$ \ $endfor$]]
$endif$
$if(prose-correspondence)$
#align(center)[#text(10pt)[$prose-correspondence$]]
$endif$
$if(prose-equal-before)$
$else$
$if(prose-equal-notes)$
// (who contributed equally: "†These authors contributed equally to this work.", pandoc_io.equal_meta)
#align(center)[#text(10pt)[$for(prose-equal-notes)$#super[$it.mark$]$it.text$$sep$ \ $endfor$]]
$endif$
$endif$
$endif$
]
$if(abstract)$
#v(0.6em)
#block(inset: (x: 1.5em))[*$if(abstract-label)$$abstract-label$$else$Abstract$endif$.* $abstract$]
$endif$
$if(keywords)$
#block(inset: (x: 1.5em))[*Keywords:* $for(keywords)$$keywords$$sep$, $endfor$]
$endif$
#v(0.8em)
]
$if(prose-two-columns)$
// Two columns (prose.lua, section 9: the in-house bioRxiv template). The title block and the
// front matter across the page, above the columns, where they fit on the page with room for the
// columns' first lines (float: the front matter doesn't end with a page break); else on pages of
// their own, the columns starting on the next. Then the main text in two columns, and the end
// (figures, tables, supplementary material, references) in one again, from a new page.
#let prose-columns(float: true, count: 2, gutter: 6.35mm, front, body, end) = context {
  let len(x) = if type(x) == relative { x.length } else if type(x) == length { x } else { 2.5 / 21 * calc.min(page.width, page.height) }
  let m = page.margin
  let side(k) = len(if type(m) == dictionary { m.at(k) } else { m })
  let width = page.width - side("left") - side("right")
  let height = page.height - side("top") - side("bottom")
  let all = [#prose-titleblock#front]
  set columns(gutter: gutter)
  if float and measure(width: width, all).height <= 0.85 * height {
    set page(columns: count)
    place(top, scope: "parent", float: true, clearance: 1.2em, all)
    body
  } else {
    all
    set page(columns: count)
    body
  }
  if end != [] {
    set page(columns: 1)
    end
  }
}
// A figure or table wider than a column: across both columns, at the top or bottom of a page (a
// table longer than 0.6 of a page, unless always, stays in the text and runs on)
#let prose-wide(always: false, body) = context {
  let len(x) = if type(x) == relative { x.length } else if type(x) == length { x } else { 2.5 / 21 * calc.min(page.width, page.height) }
  let m = page.margin
  let side(k) = len(if type(m) == dictionary { m.at(k) } else { m })
  let width = page.width - side("left") - side("right")
  let height = page.height - side("top") - side("bottom")
  if always or measure(width: width, body).height < 0.6 * height {
    place(auto, scope: "parent", float: true, clearance: 1.2em, block(width: 100%, body))
  } else { body }
}
$else$
#prose-titleblock
$endif$

$body$
