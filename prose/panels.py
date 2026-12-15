"""The panel labels a figure prints (a, b, c…, and sub-panels such as a(i), b2 or c′), for a legend
filled from its figure (editor/src/panels.js): one line per panel, in order. Where they're read
from, best first:

- the mosaic document the figure was exported from (`mosaic info --json`: each page's labels, as
  mosaic made them with its Label tool);
- a PDF's own text (through prose's PDF helper, pdf.chars): bold single letters (or a letter with a
  sub-panel's numeral) standing on their own, in one font and size, running from a/A;
- a picture (PNG, JPEG, TIFF…): on a Mac, read by the Mac's text recognition (Vision), where it can
  find them; elsewhere, or when it finds none, the editor asks how many panels there are;
- an SVG's <text>: bold letters, as in a PDF.

A label is {"panel": "a", "sub": ""} (the panel's letter in lower case, the sub-panel's numeral as
the figure prints it: "(i)", "ii", "2", "′"). Each file is read again only when it changes."""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import threading

from . import journalfigs
from .constants import CACHE_DIR
from .tools import HIDDEN

_cache: dict = {}
_guard = threading.Lock()

PICTURES = (".png", ".jpg", ".jpeg", ".tif", ".tiff", ".gif", ".webp", ".bmp", ".heic", ".heif")

# A panel's label as printed: "a", "(B)", "c.", "d)", with a sub-panel's numeral after the letter
# ("a(i)", "b2", "c′"); or a sub-panel's own ("i", "(ii)", "3")
SUB = r"(?:\(?(?:[ivx]{1,4}|\d{1,2})\)?|[′″‴'])"
LABEL = re.compile(rf"^\(?([A-Za-z])({SUB})?\)?[.,)]?$")
SUB_ONLY = re.compile(r"^\(?([ivx]{1,4}|\d{1,2})\)?$")
ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"]


def _stat(path: str | None):
    try:
        st = os.stat(path)
        return (path, st.st_size, st.st_mtime_ns)
    except (OSError, TypeError):
        return None


# ---------------------------------------------------------------------------------------------
# 1. Labels found anywhere ({text, x, y, level}, read order) as panels, in order

def _label_of(text: str, level: int) -> dict | None:
    t = text.strip()
    # (a numeral alone, "ii" or "(iv)", or "i" given as a sub-panel's: no panel letter in it)
    if re.fullmatch(r"\(?(?:[ivx]{2,4}|\d{1,2})\)?", t) or (level == 2 and re.fullmatch(r"\(?[ivx]\)?", t)):
        return {"panel": None, "sub": t}
    m = LABEL.match(t)
    if m and level == 1:
        return {"panel": m.group(1).lower(), "sub": m.group(2) or "", "case": "upper" if m.group(1).isupper() else "lower"}
    if m and m.group(2):
        return {"panel": m.group(1).lower(), "sub": m.group(2), "case": "upper" if m.group(1).isupper() else "lower"}
    s = SUB_ONLY.match(t)
    if s:
        return {"panel": None, "sub": t}
    if m:
        return {"panel": m.group(1).lower(), "sub": "", "case": "upper" if m.group(1).isupper() else "lower"}
    return None


def _sub_key(sub: str):
    core = sub.strip("()")
    if core in ROMAN:
        return (0, ROMAN.index(core))
    if core.isdigit():
        return (1, int(core))
    return (2, "′″‴'".find(core) if core in "′″‴'" else 9)


def ordered(found: list[dict], fill_gaps: bool = False) -> list[dict]:
    """Labels found ({text, x, y, level}) as the panels a legend describes, in order: each panel's
    letter, then its sub-panels ({panel, sub}). A sub-panel's numeral on its own ("ii") belongs to
    the nearest panel label above or to the left of it. fill_gaps: letters missing between ones
    found count too (a reader that can miss some: a, c, d → a, b, c, d)."""
    letters, subs = [], []
    for d in found:
        lab = _label_of(str(d.get("text") or ""), int(d.get("level") or 1))
        if not lab:
            continue
        lab.update(x=float(d.get("x") or 0), y=float(d.get("y") or 0))
        (subs if lab["panel"] is None or lab["sub"] else letters).append(lab)
    # (an "i" or "v" with no letter before it among the letters is a sub-panel's numeral)
    have = {lab["panel"] for lab in letters}
    for lab in list(letters):
        if lab["panel"] in ("i", "v", "x") and lab.get("case") == "lower" and chr(ord(lab["panel"]) - 1) not in have:
            letters.remove(lab)
            subs.append({**lab, "panel": None, "sub": lab["panel"]})
    for s in subs:
        if s["panel"] is None:
            near = [lb for lb in letters if lb["y"] <= s["y"] + 2 and lb["x"] <= s["x"] + 2]
            if not near:
                continue
            s["panel"] = min(near, key=lambda lb: (lb["x"] - s["x"]) ** 2 + (lb["y"] - s["y"]) ** 2)["panel"]
    panels = sorted({lab["panel"] for lab in letters} | {s["panel"] for s in subs if s["panel"]})
    if fill_gaps and panels and panels[0] == "a":
        panels = [chr(c) for c in range(ord("a"), ord(panels[-1]) + 1)]
    out = []
    for p in panels:
        out.append({"panel": p, "sub": ""})
        seen = set()
        for s in sorted((s for s in subs if s["panel"] == p), key=lambda s: _sub_key(s["sub"])):
            if s["sub"] not in seen:
                seen.add(s["sub"])
                out.append({"panel": p, "sub": s["sub"]})
    return out


def plausible(panels: list[dict]) -> list[dict]:
    """Panels as a legend labels them: two or more running from a (or one with sub-panels); else
    none (a figure of one panel has no panel labels)."""
    letters = [p["panel"] for p in panels if not p.get("sub")]
    if _runs_from_a(letters) or (letters == ["a"] and any(p.get("sub") for p in panels)):
        return panels
    return []


def _runs_from_a(letters: list[str]) -> bool:
    """Letters that read as a figure's panels: a (or A) among them, and at least two, with no more
    missing between them than found (a reader that misses a few still counts)."""
    got = sorted(set(letters))
    if len(got) < 2 or got[0] != "a":
        return False
    span = ord(got[-1]) - ord("a") + 1
    return len(got) * 2 >= span


# ---------------------------------------------------------------------------------------------
# 2. From mosaic

def from_mosaic(source: str, page: int) -> list[dict] | None:
    """The panel labels of a page of a mosaic document (`mosaic info --json`): None when mosaic
    isn't here or doesn't give labels (a version before it did)."""
    pg = _mosaic_page(source, page)
    return None if pg is None else list(pg.get("labels") or [])


def _mosaic_page(source: str, page: int) -> dict | None:
    """A page of `mosaic info --json` (its labels, width_pt, height_pt), or None."""
    mosaic = journalfigs.find_mosaic()
    if not mosaic:
        return None
    try:
        out = subprocess.run([mosaic, "info", source, "--json"], capture_output=True, text=True, timeout=60,
                             env=journalfigs._env(), **HIDDEN)
        info = json.loads(out.stdout or "{}")
    except (OSError, subprocess.SubprocessError, ValueError):
        return None
    pages = info.get("pages") or []
    if not (1 <= page <= len(pages)) or "labels" not in pages[page - 1]:
        return None
    return pages[page - 1]


def spots(found: list[dict], width: float, height: float) -> dict:
    """Where each panel's label is on its page, as fractions of the page from its top left
    ({"b": [0.52, 0.01], "c(ii)": [...]}), for a figure reference followed to its panel (the editor
    flashes the label there). {} when the page's size isn't known."""
    out: dict = {}
    if not width or not height:
        return out
    for d in found:
        lab = _label_of(str(d.get("text") or ""), int(d.get("level") or 1))
        if not lab or not lab.get("panel"):
            continue
        at = [round(float(d.get("x") or 0) / width, 4), round(float(d.get("y") or 0) / height, 4)]
        out.setdefault(lab["panel"] + (lab.get("sub") or ""), at)
        out.setdefault(lab["panel"], at)
    return out


# ---------------------------------------------------------------------------------------------
# 3. From a PDF's text

BOLD = re.compile(r"bold|black|heavy|semibold|demi", re.I)


def words_of(chars: list) -> list[dict]:
    """A page's characters ((char, font, size, weight, x, y) from the top left) as words: runs of
    characters in the order they're drawn, in one font and size, on one line and close together."""
    words, cur = [], None
    for c in chars:
        ch, font, size, weight, x, y = c[:6]
        if not ch or not ch.strip() or size <= 1.01 and not font:
            cur = None
            continue
        if cur and cur["font"] == font and abs(cur["size"] - size) < 0.05 and abs(cur["y"] - y) < 0.3 * size \
                and 0 < x - cur["last"] < 1.0 * size:
            cur["text"] += ch
            cur["last"] = x
            continue
        cur = {"text": ch, "font": font or "", "size": float(size), "weight": weight, "x": float(x), "y": float(y), "last": float(x)}
        words.append(cur)
    return words


def labels_in_words(words: list[dict]) -> list[dict]:
    """The words that are panel labels ({text, x, y, level}), from a page's words: bold labels
    ("a", "(b)", "c(ii)") with nothing else on their line close by, in the one font and size whose
    letters run from a; sub-panel numerals in that font beside them. [] when none read as panels."""
    def bold(w):
        return bool(BOLD.search(w["font"])) or (isinstance(w["weight"], (int, float)) and w["weight"] >= 600)

    def alone(w):
        # (no word in its own font and size close by on its line: a label, not a bold heading's word;
        # a plot's text beside it, in another font or size, doesn't count)
        for o in words:
            if o is w or o["font"] != w["font"] or abs(o["size"] - w["size"]) > 0.05:
                continue
            if abs(o["y"] - w["y"]) < 0.6 * w["size"] and (o["x"] - w["last"]) < 1.4 * w["size"] and (w["x"] - o["last"]) < 1.4 * w["size"]:
                return False
        return True

    groups: dict = {}
    for w in words:
        t = w["text"]
        m = LABEL.match(t)
        bracketed = t.startswith("(") and t.endswith(")")
        if not (m or SUB_ONLY.match(t)) or not (bold(w) or bracketed) or not alone(w):
            continue
        groups.setdefault((w["font"], round(w["size"], 1)), []).append(w)
    best, best_key = None, None
    for key, ws in groups.items():
        letters = [LABEL.match(w["text"]).group(1).lower() for w in ws if LABEL.match(w["text"])
                   and not (SUB_ONLY.match(w["text"]) and not LABEL.match(w["text"]).group(1).isupper() and w["text"].strip("()") in ("i", "v", "x"))]
        if not _runs_from_a(letters):
            continue
        rank = (len(set(letters)), key[1])
        if best_key is None or rank > best_key:
            best, best_key = ws, rank
    if not best:
        return []
    found = [{"text": w["text"], "x": w["x"], "y": w["y"] - w["size"], "level": 1} for w in best]
    # (sub-panels' numerals in the labels' font, a size up to the labels' own)
    font, size = best[0]["font"], best[0]["size"]
    for w in words:
        if w in best or w["font"] != font or not (0.6 * size <= w["size"] <= size + 0.05) or not alone(w):
            continue
        if SUB_ONLY.match(w["text"]):
            found.append({"text": w["text"], "x": w["x"], "y": w["y"] - w["size"], "level": 2})
    return found


def from_pdf(path: str, page: int) -> list[dict]:
    """The panel labels printed on a page of a PDF ([] when none can be read)."""
    from . import pdf
    try:
        chars = pdf.chars(path, page)
    except Exception:   # noqa: BLE001 (a PDF that can't be read has no labels to give)
        return []
    return labels_in_words(words_of(chars))


# ---------------------------------------------------------------------------------------------
# 4. From an SVG's text

def from_svg(path: str) -> list[dict]:
    """Bold <text> that reads as panel labels, as in a PDF."""
    import xml.etree.ElementTree as ET
    try:
        root = ET.parse(path).getroot()
    except (ET.ParseError, OSError):
        return []
    words = []

    def num(v):
        try:
            return float(re.match(r"[-\d.]+", str(v)).group(0))
        except (AttributeError, ValueError, TypeError):
            return 0.0

    for el in root.iter():
        if not str(el.tag).endswith("text"):
            continue
        text = "".join(el.itertext()).strip()
        if not text:
            continue
        style = (el.get("style") or "") + ";" + "font-weight:" + (el.get("font-weight") or "")
        weight = 700 if re.search(r"font-weight:\s*(bold|[6-9]00)", style) else 400
        fam = re.search(r"font-family:\s*([^;]+)", style)
        size = re.search(r"font-size:\s*([\d.]+)", style)
        words.append({"text": text, "font": (fam.group(1) if fam else el.get("font-family") or "").strip("'\" "), "weight": weight,
                      "size": float(size.group(1)) if size else num(el.get("font-size") or 10), "x": num(el.get("x")), "y": num(el.get("y"))})
    for w in words:
        w["last"] = w["x"] + 0.6 * w["size"] * max(0, len(w["text"]) - 1)
    return labels_in_words(words)


# ---------------------------------------------------------------------------------------------
# 5. From a picture: the Mac's text recognition, with where each piece of text is

OCR_SWIFT = r"""
import Foundation
import Vision
import AppKit
let url = URL(fileURLWithPath: CommandLine.arguments[1])
guard let img = NSImage(contentsOf: url), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { exit(1) }
let req = VNRecognizeTextRequest()
req.recognitionLevel = .accurate
req.usesLanguageCorrection = false
try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([req])
for obs in (req.results ?? []) {
  if let top = obs.topCandidates(1).first {
    let b = obs.boundingBox
    print("\(top.confidence)\t\(b.minX)\t\(1 - b.maxY)\t\(b.height)\t\(top.string)")
  }
}
"""


def ocr_boxes_tool() -> str | None:
    """The Mac's text recognition with each piece's place (built the first time it's needed, beside
    pdfnotes' reader); None elsewhere or when it can't be built."""
    if sys.platform != "darwin":
        return None
    exe = os.path.join(CACHE_DIR, "ocr", "prose-ocr-boxes")
    if os.path.exists(exe):
        return exe
    import shutil
    swiftc = shutil.which("swiftc")
    if not swiftc:
        return None
    os.makedirs(os.path.dirname(exe), exist_ok=True)
    src = os.path.join(os.path.dirname(exe), "ocr-boxes.swift")
    with open(src, "w", encoding="utf-8") as fh:
        fh.write(OCR_SWIFT)
    try:
        subprocess.run([swiftc, "-O", src, "-o", exe], capture_output=True, timeout=180, check=True)
    except (subprocess.SubprocessError, OSError):
        return None
    return exe if os.path.exists(exe) else None


def labels_in_ocr(lines: list[tuple[float, float, float, float, str]]) -> list[dict]:
    """Panel labels among recognised text ((confidence, x, y, height, text), x and y as fractions of
    the picture from its top left): single letters (or a letter with a sub-panel's numeral) that run
    from a. The reader confuses c and C, so the case is the one most labels have."""
    found = []
    for conf, x, y, h, text in lines:
        t = text.strip()
        # (numbers alone are a plot's: only roman numerals count as sub-panels here)
        if conf < 0.3 or not (LABEL.match(t) or re.fullmatch(r"\(?[ivx]{1,4}\)?", t)) or len(t) > 6:
            continue
        found.append({"text": t, "x": x * 1000, "y": y * 1000, "level": 1, "h": h})
    letters = [LABEL.match(d["text"]).group(1).lower() for d in found if LABEL.match(d["text"])]
    if not _runs_from_a(letters):
        return []
    # (labels are about the same height: leave out a lone letter much bigger or smaller)
    hs = sorted(d["h"] for d in found)
    mid = hs[len(hs) // 2]
    return [{k: v for k, v in d.items() if k != "h"} for d in found if 0.5 * mid <= d["h"] <= 2 * mid]


def from_picture(path: str) -> list[dict] | None:
    """The panel labels a picture shows, where the Mac can read them; None: no reader here."""
    exe = ocr_boxes_tool()
    if not exe:
        return None
    try:
        out = subprocess.run([exe, path], capture_output=True, text=True, timeout=60).stdout
    except (subprocess.SubprocessError, OSError):
        return None
    lines = []
    for ln in out.splitlines():
        parts = ln.split("\t")
        if len(parts) != 5:
            continue
        try:
            lines.append((float(parts[0]), float(parts[1]), float(parts[2]), float(parts[3]), parts[4]))
        except ValueError:
            continue
    return labels_in_ocr(lines)


# ---------------------------------------------------------------------------------------------
# 6. A figure's panels

def figure_panels(original: str | None, asset: str | None, page: int = 1) -> dict:
    """A figure's panels: {"panels": [{panel, sub}] or None (unknown), "source": "mosaic", "pdf",
    "svg", "picture" or None, "ask": the editor should ask how many there are (a picture this
    computer can't read)}. original: the file it was placed from (a mosaic document beside it is
    read first); asset: the document's copy, read when the original is gone."""
    # (a mosaic document placed itself: mosaic's labels, else the text of the PDF prose drew of it)
    from .mosaicdocs import is_document
    path = original if original and os.path.isfile(original) and not is_document(original) else asset
    if not path or not os.path.isfile(path):
        return {"panels": None, "source": None, "ask": False}
    source = journalfigs.source_of(original) if original else None
    key = (_stat(path), _stat(source), int(page or 1))
    with _guard:
        if key in _cache:
            return _cache[key]
    ext = os.path.splitext(path)[1].lower()
    got: dict = {"panels": None, "source": None, "ask": False}
    pg = _mosaic_page(source, int(page or 1)) if source else None
    found = None if pg is None else list(pg.get("labels") or [])
    if found is not None:
        # (mosaic's labels are as exact as a PDF's text, and taken as panels the same way: two at
        # least, from a. A lone label is no panel's: a one-panel figure's legend gets none, and
        # mosaic's "V." on a micrograph, 2026-12-09, was a note, not panel v)
        got = {"panels": plausible(ordered(found)), "source": "mosaic", "ask": False}
        where = spots(found, float(pg.get("width_pt") or 0), float(pg.get("height_pt") or 0))
        if where:
            got["spots"] = where
    elif ext == ".pdf":
        # (a PDF's text is exact: a letter it doesn't print isn't a panel, so no gaps are filled)
        found = from_pdf(path, int(page or 1))
        got = {"panels": ordered(found), "source": "pdf", "ask": False}
        if found:
            try:
                from . import pdf
                w, h = pdf.page_size(path, int(page or 1))
            except Exception:   # noqa: BLE001 (no size: no places)
                w = h = 0
            where = spots(found, w, h)
            if where:
                got["spots"] = where
    elif ext == ".svg":
        got = {"panels": ordered(from_svg(path)), "source": "svg", "ask": False}
    elif ext in PICTURES:
        found = from_picture(path)
        panels = ordered(found, fill_gaps=True) if found else []
        got = {"panels": panels or None, "source": "picture" if panels else None, "ask": not panels}
    with _guard:
        if len(_cache) > 500:
            _cache.clear()
        _cache[key] = got
    return got
