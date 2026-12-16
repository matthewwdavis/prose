"""Rebuild prose/templates/biorxiv_house/reference.docx (the Word file prose takes the bioRxiv (house
style) template's styles, page, running heads and sections from) from the manuscript template it was
made from, saved as Word ("Manuscript template.docx").

Kept from it as they are: the styles, the numbering, the fonts, the theme, the settings, the running
heads and the page-number footer. Left out: the body's text, its example pictures, its comments and
any picture in a running head (a logo). The body keeps the template's sections, each an empty
paragraph ending one:

  1. the front matter: one column, its first page with a running head of its own;
  2. the main text: two columns of 3.375 in, 0.25 in apart, on the same page (continuous);
  3. the end (figures, tables, supplementary material, references): one column, after a page break
     (as the template has it), the document's last
     section, whose page, margins and running heads pandoc copies into every Word export.

prose's Word export makes its own section breaks where the document's sections are (prose.lua,
section 9, and exporting.word_columns); this file's body is for anyone opening it in Word.

    python tools/make_biorxiv_reference.py "Manuscript template.docx" [out.docx]
"""
from __future__ import annotations

import os
import re
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "prose", "templates", "biorxiv_house", "reference.docx")

# The relationships the body keeps: the parts a Word file needs, and the running heads and footer
KEEP_TYPES = ("styles", "settings", "fontTable", "numbering", "theme", "webSettings", "header", "footer")


def drop_header_pictures(items: dict) -> None:
    """Pictures out of the running heads and feet (a logo is no one's to hand on): each run with a
    drawing goes, and so does its picture's relationship, so the picture itself is left unused."""
    for name in [n for n in items if re.fullmatch(r"word/(header|footer)\d*\.xml", n)]:
        xml = items[name].decode("utf-8")
        runs = re.sub(r"<w:r\b(?:(?!</w:r>).)*?<w:drawing>.*?</w:drawing>\s*</w:r>", "", xml, flags=re.S)
        items[name] = runs.encode("utf-8")
        own = f"word/_rels/{os.path.basename(name)}.rels"
        if own in items:
            rel = items[own].decode("utf-8")
            items[own] = re.sub(r'<Relationship\b[^>]*/image"[^>]*/>', "", rel).encode("utf-8")


def build(src: str, out: str) -> None:
    with zipfile.ZipFile(src) as z:
        items = {i.filename: z.read(i.filename) for i in z.infolist()}
    doc = items["word/document.xml"].decode("utf-8")
    sects = re.findall(r"<w:sectPr\b[^>]*>.*?</w:sectPr>", doc, re.S)
    if len(sects) < 2:
        raise SystemExit("the template has no sections to copy")
    first, body = sects[0], sects[1]
    pg_sz = re.search(r"<w:pgSz\b[^>]*/>", first).group(0)
    pg_mar = re.search(r"<w:pgMar\b[^>]*/>", first).group(0)
    rels = items["word/_rels/document.xml.rels"].decode("utf-8")
    drop_header_pictures(items)
    # (the first section's running head and the main text's: in prose's Word files the first page's
    # head and the others', as Word's "Different first page" has them)
    logo = re.search(r'<w:headerReference r:id="([^"]+)"', first).group(1)
    plain = re.search(r'<w:headerReference r:id="([^"]+)"', body).group(1)
    foot = re.search(r'<w:footerReference r:id="([^"]+)"', first).group(1)
    heads = (f'<w:headerReference w:type="default" r:id="{plain}"/><w:headerReference w:type="first" r:id="{logo}"/>'
             f'<w:footerReference w:type="default" r:id="{foot}"/><w:footerReference w:type="first" r:id="{foot}"/>')
    cols = re.search(r"<w:cols\b.*?(?:</w:cols>|/>)", body, re.S).group(0)
    space = re.search(r'<w:col w:space="(\d+)"', cols).group(1)
    num = re.search(r'w:num="(\d+)"', cols).group(1)

    def section_end(sect: str) -> str:
        return f'<w:p><w:pPr><w:spacing w:before="0" w:after="0"/>{sect}</w:pPr></w:p>'
    front = f'<w:sectPr>{heads}{pg_sz}{pg_mar}<w:cols w:space="720"/><w:titlePg/></w:sectPr>'
    two = f'<w:sectPr><w:type w:val="continuous"/>{pg_sz}{pg_mar}<w:cols w:num="{num}" w:space="{space}"/></w:sectPr>'
    last = f'<w:sectPr>{heads}<w:type w:val="continuous"/>{pg_sz}{pg_mar}<w:cols w:space="720"/><w:titlePg/></w:sectPr>'
    head = re.match(r"(.*?<w:body>)", doc, re.S).group(1)
    items["word/document.xml"] = (head + section_end(front) + section_end(two) + "<w:p><w:pPr><w:pageBreakBefore/></w:pPr></w:p>" + last + "</w:body></w:document>").encode("utf-8")
    # The relationships the new body uses, and the parts they name; nothing else
    kept = []
    for m in re.finditer(r"<Relationship\b[^>]*/>", rels):
        kind = re.search(r'Type="[^"]*/([A-Za-z]+)"', m.group(0)).group(1)
        if kind in KEEP_TYPES:
            kept.append(m.group(0))
    items["word/_rels/document.xml.rels"] = (re.match(r"(.*?<Relationships\b[^>]*>)", rels, re.S).group(1) + "".join(kept)
                                             + "</Relationships>").encode("utf-8")
    used = {"word/document.xml", "word/_rels/document.xml.rels", "[Content_Types].xml", "_rels/.rels"}
    for r in kept:
        t = re.search(r'Target="([^"]+)"', r).group(1)
        part = "word/" + t
        used.add(part)
        own = f"word/_rels/{os.path.basename(t)}.rels"
        if own in items:
            used.add(own)
            for t2 in re.findall(r'Target="([^"]+)"', items[own].decode("utf-8")):
                used.add(os.path.normpath(os.path.join("word", os.path.dirname(t), t2)))
    for name in list(items):
        if name not in used and name.startswith("word/"):
            del items[name]
    types = items["[Content_Types].xml"].decode("utf-8")
    types = re.sub(r'<Override\b[^>]*PartName="/([^"]+)"[^>]*/>', lambda m: m.group(0) if m.group(1) in items else "", types)
    items["[Content_Types].xml"] = types.encode("utf-8")
    tmp = out + ".tmp"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as z:
        for name in ("[Content_Types].xml", "_rels/.rels", *sorted(n for n in items if n not in ("[Content_Types].xml", "_rels/.rels"))):
            z.writestr(name, items[name])
    os.replace(tmp, out)


if __name__ == "__main__":
    build(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else OUT)
