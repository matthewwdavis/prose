// prose: a UC Davis doctoral dissertation, on screen and as the PDF to file. Built to Graduate
// Studies' formatting rules as the ucdavisthesis LaTeX class (CTAN, 2016) sets them: US Letter,
// 1 inch margins, double spacing (single in footnotes, block quotes, tables, captions and
// reference lists), one font of 12 pt, the preliminary pages numbered i, ii… from the title page
// (the copyright page neither numbered nor counted), the text numbered 1, 2… from Chapter 1,
// numbers centred at the bottom, no blank pages. Chapters start on a new page under "Chapter N";
// figures, tables and equations are numbered by chapter. The title page is the class's, with
// blank signature lines (the PDF to file is unsigned). See SOURCE.md for what to check against
// Graduate Studies' current pages.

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

#let repeated-figure(art, label, caption) = block(width: 100%, breakable: false, above: 1.4em, below: 1.4em)[
  #align(center, art)
  #v(0.5em)
  #set align(left)
  #strong(label) #caption
]

#let horizontalRule = line(start: (25%, 0%), end: (75%, 0%))
#let divider = horizontalRule
#let single(body) = { set par(leading: 0.65em, spacing: 0.9em); body }

#set document(title: [$if(title)$$title$$else$Title of the Dissertation$endif$]$if(thesis.name)$, author: "$thesis.name$"$endif$)
#set page(paper: "us-letter", margin: 1in, numbering: "i", number-align: center + bottom)
#set text(font: ($if(normal-fonts)$$normal-fonts$, $endif$"Times New Roman", "Times", "Liberation Serif", "Tinos", "TeX Gyre Termes"), size: $if(normal-size)$$normal-size$pt$else$12pt$endif$, lang: "en")
#set par(justify: $if(ragged)$false$else$true$endif$, leading: 1.25em, spacing: 1.25em, first-line-indent: 0.5in)
#set text(hyphenate: $if(hyphenate)$true$else$false$endif$)   // (a word broken with a hyphen at a line's end only with Layout ▸ Hyphenate on: never in the title, the authors or a heading)
#set heading(numbering: "1.1.1")
#show heading: set block(above: 1.6em, below: 1em)
#show heading: set text(hyphenate: false)   // (a chapter's or a section's title isn't broken with a hyphen,
#show heading: set par(justify: false)      // nor stretched to the margin; one justified by hand stays so, prose.lua)
#show heading.where(level: 2): set text(size: $if(h2-size)$$h2-size$pt$else$12pt$endif$, weight: "bold")
#show heading.where(level: 3): set text(size: $if(h3-size)$$h3-size$pt$else$12pt$endif$, weight: "bold", style: "italic")
// A chapter (or a front-matter page: Acknowledgments, Abstract, the contents) starts a new page;
// a chapter under "Chapter N", its figures, tables and equations numbered from N.1
// Code boxes (command-line text): a light box, the monospaced font Typst carries, single-spaced
#show raw.where(block: true): it => block(fill: luma(245), inset: (x: 8pt, y: 6pt), radius: 3pt, width: 100%, breakable: true,
  par(leading: 0.5em, justify: false, text(size: 0.85em, it)))
// (a figure floated to a page's top or bottom stays in the section it's placed in: those still to be
// placed go before the next heading, of any level. Set before the chapter's rule below, so a chapter's
// new page comes first: the page break places them itself, and a flush ahead of it would leave a blank page)
#show heading: it => { place.flush(); it }
#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  counter(figure.where(kind: image)).update(0)
  counter(figure.where(kind: table)).update(0)
  counter(math.equation).update(0)
  set par(justify: false, first-line-indent: 0pt)
  if it.numbering != none {
    v(0.5in)
    block(below: 0.8em, text(size: 14pt, weight: "bold")[Chapter #counter(heading).display("1")])
    block(below: 1.6em, text(size: $if(h1-size)$$h1-size$pt$else$18pt$endif$, weight: "bold", it.body))
  } else {
    align(center, block(below: 1.6em, text(size: 14pt, weight: "bold", it.body)))
  }
}
#set figure(numbering: n => numbering("1.1", counter(heading).get().first(), n))
#set math.equation(numbering: n => numbering("(1.1)", counter(heading).get().first(), n), supplement: [equation])
#show figure.where(kind: image): set figure(supplement: [$if(fig-label)$$fig-label$$else$Figure$endif$])
#show figure.where(kind: table): set figure(supplement: [Table])
#show figure.where(kind: table): set figure.caption(position: top)
#show figure.caption: set align(left)
#show figure.caption: set par(leading: 0.65em, first-line-indent: 0pt)
// (the legend as wide as the text, so it starts at the text's left edge however long its lines)
// (a label set by hand, own-label: the mark at the legend's start, printed instead; "" none)
#let prose-own-label(body) = {
  let first = if body.func() == metadata { body } else if body.has("children") and body.children.len() > 0 { body.children.first() } else { none }
  if first != none and first.func() == metadata and type(first.value) == dictionary and "prose-label" in first.value { first.value.at("prose-label") } else { none }
}
#show figure.caption: it => context { let own = prose-own-label(it.body); block(width: 100%)[#if own == none [*#if it.supplement != none [#it.supplement ]#it.counter.display(it.numbering).* #it.body] else if own == "" [#it.body] else [*#own* #it.body]] }
#show footnote.entry: set par(leading: 0.65em, first-line-indent: 0pt)
#show quote.where(block: true): set par(leading: 0.65em)
#show table: set par(leading: 0.65em, first-line-indent: 0pt, justify: false)
#show outline: set par(leading: 0.65em, first-line-indent: 0pt)
#set table(inset: 6pt, stroke: none)
#set list(indent: 1em)
#set enum(indent: 1em)

// The title page (page i), as the class has it: the committee's names under blank signature lines
#page(numbering: "i", number-align: center + bottom)[
  #set align(center)
  #set par(leading: 0.7em, justify: false, first-line-indent: 0pt, spacing: 1.45em)
  #set text(hyphenate: false)   // (the title isn't broken with a hyphen)
  #v(0.7in)
  $if(title)$$title$$else$Title of the Dissertation$endif$

  By

  // (Graduate Studies' Sample Title Page, read 2026-11-16: the name and "DISSERTATION" in capitals and
  // single spaced, no earlier degrees, no bold and one text size throughout)
  #upper[$if(thesis.name)$$thesis.name$$else$Your Full Name$endif$] \ DISSERTATION

  Submitted in partial satisfaction of the requirements for the degree of

  #upper[$if(thesis.degree)$$thesis.degree$$else$Doctor of Philosophy$endif$]

  in

  $if(thesis.major)$$thesis.major$$else$Official Name of Major$endif$

  in the

  OFFICE OF GRADUATE STUDIES

  of the

  UNIVERSITY OF CALIFORNIA

  DAVIS

  Approved:
$if(thesis.committee)$$for(thesis.committee)$

  #v(1.2em)#line(length: 3.3in, stroke: 0.6pt)#v(-0.6em)
  $it.name$$if(it.chair)$, Chair$endif$
$endfor$$else$

  #v(1.2em)#line(length: 3.3in, stroke: 0.6pt)#v(-0.6em)
  Committee Chair, Chair

  #v(1.2em)#line(length: 3.3in, stroke: 0.6pt)#v(-0.6em)
  Committee Member

  #v(1.2em)#line(length: 3.3in, stroke: 0.6pt)#v(-0.6em)
  Committee Member
$endif$

  Committee in Charge

  $if(thesis.year)$$thesis.year$$else$#datetime.today().year()$endif$
]
$if(thesis.nocopyright)$
$else$
// The copyright page: neither numbered nor counted
#page(numbering: none)[
  #set align(center + horizon)
  #set par(leading: 0.7em, first-line-indent: 0pt, justify: false)
  Copyright © $if(thesis.year)$$thesis.year$$else$#datetime.today().year()$endif$ by \ $if(thesis.name)$$thesis.name$$else$Your Full Name$endif$ \ All rights reserved.
]
#counter(page).update(2)
$endif$

$body$
