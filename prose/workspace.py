"""A working folder for each open document (in prose's cache): its figures, the Typst source of
its pages, and pictures of them. Figures are named by their content (sha256), so one used twice
is stored once, and a figure re-exported from R or mosaic is noticed by its new content.
"""
from __future__ import annotations

import hashlib
import math
import os
import shutil
import subprocess
import threading
import time
import uuid

from .constants import CACHE_DIR, MOSAIC_EXTS

FIGURE_TYPES = {".pdf": "pdf", ".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg"}
# Pictures made one of those as they come in (convert_figure): an SVG a vector PDF of its size (its
# lines and text still drawn, not pixels); the rest a PNG at their own resolution
CONVERTED = {".svg": ".pdf", ".tif": ".png", ".tiff": ".png", ".gif": ".png", ".webp": ".png", ".bmp": ".png", ".heic": ".png", ".heif": ".png"}
PICTURE_TYPES = tuple(FIGURE_TYPES) + tuple(CONVERTED)


def asset_name(path: str) -> str:
    """A figure file's name among the document's assets: its content's sha256, and the type it's kept as."""
    ext = os.path.splitext(path)[1].lower()
    return sha256_of(path) + CONVERTED.get(ext, ".jpg" if ext == ".jpeg" else ext)


def convert_figure(src: str, dst: str) -> None:
    """A picture prose doesn't place as it is, made one it does: an SVG drawn by Typst onto a page its
    own size (a vector PDF); TIFF, GIF, WebP and BMP pictures (the first frame) a PNG with their
    resolution kept, so they keep their printed size; HEIC photos through macOS's sips (elsewhere,
    through pillow-heif where it's installed)."""
    ext = os.path.splitext(src)[1].lower()
    if ext == ".svg":
        import tempfile

        import typst
        with tempfile.TemporaryDirectory(prefix="prose-svg-") as tmp:
            shutil.copyfile(src, os.path.join(tmp, "figure.svg"))
            main = os.path.join(tmp, "main.typ")
            with open(main, "w", encoding="utf-8") as fh:
                fh.write('#set page(width: auto, height: auto, margin: 0pt)\n#image("figure.svg")\n')
            data = typst.compile(main, root=tmp, format="pdf")
        with open(dst + ".tmp", "wb") as fh:
            fh.write(data)
        os.replace(dst + ".tmp", dst)
        return
    if ext in (".heic", ".heif") and not shutil.which("sips"):
        try:
            import pillow_heif
            pillow_heif.register_heif_opener()
        except ImportError:
            raise ValueError(f"“{os.path.basename(src)}” is a HEIC photo, which prose can read on a Mac only; "
                             "save it as a JPEG or PNG and add that") from None
    elif ext in (".heic", ".heif"):
        out = subprocess.run(["sips", "-s", "format", "png", src, "--out", dst + ".tmp.png"], capture_output=True, text=True)
        if out.returncode != 0:
            raise ValueError(f"“{os.path.basename(src)}” couldn't be read: {out.stderr.strip() or 'sips failed'}")
        os.replace(dst + ".tmp.png", dst)
        return
    from PIL import Image
    with Image.open(src) as im:
        dpi = im.info.get("dpi", (300, 300))
        im.seek(0)
        frame = im.convert("RGBA") if im.mode in ("P", "LA", "RGBA", "PA") or "transparency" in im.info else im.convert("RGB")
        frame.save(dst + ".tmp.png", "PNG", dpi=(float(dpi[0] or 300), float(dpi[1] or dpi[0] or 300)))
    os.replace(dst + ".tmp.png", dst)
MM_PER_PT = 25.4 / 72
# Room kept around a figure cropped to its drawing (0.5 pt, 0.18 mm: the margin R figures
# cropped with care keep themselves), so a crop never shaves the drawing's edge
CROP_PAD_PT = 0.5


def __getattr__(name):
    if name == "PDFIUM_LOCK":   # (the PDFium lock, now prose.pdfengine's: use prose.pdf's functions instead)
        from .pdfengine import LOCK
        return LOCK
    raise AttributeError(name)


_SUMS: dict[tuple, str] = {}
_SUMS_LOCK = threading.Lock()


def sha256_of(path: str) -> str:
    """A file's sha256: worked out again only when the file's size or modified time has changed (the
    linked figures are looked at every few seconds, and reading each one each time adds up)."""
    st = os.stat(path)
    key = (os.path.abspath(path), st.st_size, st.st_mtime_ns, st.st_ino)
    with _SUMS_LOCK:
        if key in _SUMS:
            return _SUMS[key]
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    with _SUMS_LOCK:
        if len(_SUMS) > 4000:
            _SUMS.clear()
        _SUMS[key] = h.hexdigest()
    return _SUMS[key]


def measure(path: str, page: int = 1) -> dict:
    """A figure's true size in millimetres, and how many pages a PDF has."""
    ext = os.path.splitext(path)[1].lower()
    if ext == ".pdf":
        from . import pdf
        all_sizes = pdf.sizes(path)
        n = len(all_sizes)
        if not n:
            raise pdf.PdfError(f"“{os.path.basename(path)}” has no pages")
        w, h = all_sizes[min(max(page, 1), n) - 1]
        return {"width": round(w * MM_PER_PT, 2), "height": round(h * MM_PER_PT, 2), "pages": n}
    from PIL import Image
    with Image.open(path) as im:
        dpi = im.info.get("dpi", (300, 300))[0] or 300
        w, h = im.size
    return {"width": round(w / dpi * 25.4, 2), "height": round(h / dpi * 25.4, 2), "pages": 1}


def content_rows(path: str, page: int = 1) -> dict | None:
    """Where a figure's drawing starts and ends vertically: {"top", "bottom"} (millimetres of empty
    space above and below) and "height" (the whole page's). Tight to the ink: a quick look at
    150 dpi finds each edge, then a thin band around it at 2400 dpi pins it to 0.01 mm. None for a
    blank page."""
    ext = os.path.splitext(path)[1].lower()
    if ext != ".pdf":
        from PIL import Image
        with Image.open(path) as im:
            dpi = im.info.get("dpi", (300, 300))[0] or 300
            gray = im.convert("L") if im.mode not in ("RGBA", "LA") else _flatten(im)
            w, h = gray.size
            rows = _ink_rows(gray, 254)
        if rows is None:
            return None
        mm = 25.4 / dpi
        return {"top": round(rows[0] * mm, 2), "bottom": round((h - 1 - rows[1]) * mm, 2), "height": round(h * mm, 2)}
    from . import pdf
    page = max(page, 1)
    w_pt, h_pt = pdf.page_size(path, page)
    coarse = pdf.render_pil(path, page, scale=150 / 72).convert("L")
    rows = _ink_rows(coarse, 254)   # (254: a pale band, luma 251, is drawing too)
    if rows is None:
        return None
    px = 72 / 150   # points per coarse pixel
    edges = []
    for row, side in ((rows[0], "top"), (rows[1], "bottom")):
        # A band 3 coarse pixels either side of the edge, drawn at 2400 dpi
        scale = 2400 / 72
        # (the band starts on a whole fine pixel: PDFium crops whole pixels, rounding up, so the
        # band's first row is at ceil(a·scale)/scale, not a)
        a = math.ceil(max(0.0, (row - 3) * px) * scale) / scale
        b = min(h_pt, (row + 4) * px)
        band = pdf.render_pil(path, page, scale=scale, crop=(0, h_pt - b, 0, a)).convert("L")
        fine = _ink_rows(band, 254)
        if fine is None:
            edges.append(a if side == "top" else b)
        elif side == "top":
            edges.append(a + fine[0] / scale)
        else:
            edges.append(a + (fine[1] + 1) / scale)
    top, bottom = edges
    return {"top": round(top * MM_PER_PT, 2), "bottom": round((h_pt - bottom) * MM_PER_PT, 2), "height": round(h_pt * MM_PER_PT, 2)}


def crop_rows(path: str, page: int = 1) -> dict | None:
    """content_rows with CROP_PAD_PT of room kept above and below the drawing (none past the page's
    edge): the crop a figure cropped to its drawing gets."""
    rows = content_rows(path, page)
    if rows is None:
        return None
    pad = CROP_PAD_PT * MM_PER_PT
    return {"top": round(max(0.0, rows["top"] - pad), 2), "bottom": round(max(0.0, rows["bottom"] - pad), 2),
            "height": rows["height"]}


def _flatten(im):
    """A picture with transparency, on white."""
    from PIL import Image
    bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
    return Image.alpha_composite(bg, im.convert("RGBA")).convert("L")


def _ink_rows(gray, threshold: int):
    """The first and last rows with any pixel darker than threshold, or None."""
    box = gray.point(lambda v: 255 if v < threshold else 0).getbbox()
    return (box[1], box[3] - 1) if box else None


def _hold(d: str) -> int | None:
    """This prose's hold on a working folder: the operating system's lock on its owner.lock, kept
    while the document is open (so another prose's sweep leaves it alone). None if it can't be had."""
    from .oslock import try_lock
    try:
        fd = os.open(os.path.join(d, "owner.lock"), os.O_RDWR | os.O_CREAT, 0o600)
    except OSError:
        return None
    if try_lock(fd):
        return fd
    os.close(fd)
    return None


def sweep(older_than: float = 86400) -> int:
    """Working folders a prose left when it stopped without closing its documents (a crash) removed:
    those whose lock no running prose holds (and, made before the folders had locks, those older
    than a day). Their unsaved work is safe in the recovery copies, which keep figures of their own.
    How many went."""
    from .oslock import try_lock
    root = os.path.join(CACHE_DIR, "work")
    gone = 0
    for name in os.listdir(root) if os.path.isdir(root) else []:
        d = os.path.join(root, name)
        lock = os.path.join(d, "owner.lock")
        try:
            if os.path.isfile(lock):
                fd = os.open(lock, os.O_RDWR)
                free = try_lock(fd)
                os.close(fd)   # (closed before the folder goes: Windows won't remove an open file)
                if not free:
                    continue
            elif not os.path.isdir(d) or time.time() - os.path.getmtime(d) < older_than:
                continue
        except OSError:
            continue
        shutil.rmtree(d, ignore_errors=True)
        gone += not os.path.exists(d)
    return gone


class PreviewCache:
    """Pictures of PDF figures for the editor, kept in prose's cache (previews/) for every document
    and session: opening a document with big figures (a 59 MB PDF of five figure pages takes the
    PDF helper seconds a page) then draws nothing again. Each is named by the figure's content
    (its sha256, the asset's own name), its size, the page and the scale, so a changed figure is a
    new picture. The least recently used go once there are more than MAX_MB of them."""
    MAX_MB = 300
    KEEP_MB = 200

    def __init__(self, folder: str | None = None):
        self.folder = folder
        self.trimmed = 0.0

    def path_for(self, src: str, name: str, page: int, scale: float) -> str:
        folder = self.folder or os.path.join(CACHE_DIR, "previews")
        return os.path.join(folder, f"{name}.{os.path.getsize(src)}.p{page}.s{scale:g}.png")

    def get(self, src: str, name: str, page: int, scale: float) -> str:
        out = self.path_for(src, name, page, scale)
        try:
            os.utime(out)   # (used now: kept longest)
            return out
        except OSError:
            pass
        from . import pdf
        data = pdf.render_png(src, page, scale=scale)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        tmp = f"{out}.{os.getpid()}.{threading.get_ident()}.tmp"   # (two requests for one preview at once each write their own)
        with open(tmp, "wb") as fh:
            fh.write(data)
        os.replace(tmp, out)
        if time.time() - self.trimmed > 60:
            self.trimmed = time.time()
            self.trim(os.path.dirname(out))
        return out

    def trim(self, folder: str) -> int:
        """The least recently used pictures removed while there are more than MAX_MB (down to
        KEEP_MB); how many went."""
        files = []
        try:
            with os.scandir(folder) as it:
                for e in it:
                    if e.is_file() and e.name.endswith(".png"):
                        st = e.stat()
                        files.append((st.st_mtime, st.st_size, e.path))
        except OSError:
            return 0
        total = sum(f[1] for f in files)
        if total <= self.MAX_MB * 1e6:
            return 0
        gone = 0
        for _, size, path in sorted(files):
            if total <= self.KEEP_MB * 1e6:
                break
            try:
                os.remove(path)
                total -= size
                gone += 1
            except OSError:
                pass
        return gone


preview_cache = PreviewCache()

# Each version of a mosaic document drawn this session (by its sha256): (the PDF among a document's
# assets, Workspace.drawn's record), so placing it in another document copies the PDF, not drawing it
# again. Kept for the session only: a mosaic updated since is used for the next session's drawings
_DRAWN_ANY: dict[str, tuple[str, dict]] = {}
_DRAWN_LOCK = threading.Lock()


class Workspace:
    def __init__(self, doc_id: str | None = None):
        self.id = doc_id or uuid.uuid4().hex[:12]
        self.dir = os.path.join(CACHE_DIR, "work", self.id)
        self.assets = os.path.join(self.dir, "assets")
        self.previews = os.path.join(self.dir, "previews")
        os.makedirs(self.assets, exist_ok=True)
        os.makedirs(self.previews, exist_ok=True)
        self._lock = _hold(self.dir)
        self.renderer = None
        # mosaic documents drawn this session (mosaicdocs.py): each by its sha256, as drawn
        self._drawn: dict[str, dict] = {}
        self._drawing: set = set()
        self._draw_retry: dict[str, float] = {}
        self._draw_lock = threading.Lock()
        # Assets an add (adding.py) wrote that may yet be taken out again (its Cancel, a page picker
        # closed): each with how many adds hold it. One an add found already there isn't counted, so
        # a figure placed before is never taken out; one held by an add that placed it stays held
        self._fresh: dict[str, int] = {}
        self._fresh_lock = threading.Lock()

    # 1. Figures
    def add_figure(self, path: str, page: int = 1, progress=None, made: list | None = None) -> dict:
        """Copy a figure into the document (an SVG, TIFF, GIF, WebP, BMP or HEIC made a PDF or PNG on
        the way: convert_figure; a mosaic document drawn: add_mosaic); {"asset", "width", "height",
        "pages", "original"}. progress: its stages said and Cancel heard (adding.py); made: the
        assets this add wrote (or holds), for its Cancel."""
        ext = os.path.splitext(path)[1].lower()
        if ext in MOSAIC_EXTS:
            return self.add_mosaic(path, page, progress, made=made)
        if ext not in PICTURE_TYPES:
            raise ValueError(f"prose places PDF, SVG, PNG, JPEG, TIFF, GIF, WebP, BMP and HEIC pictures and mosaic documents, not “{os.path.basename(path)}”"
                             + (" (an EPS file: save it as a PDF or SVG first)." if ext in (".eps", ".ps") else "."))
        if progress is not None:
            progress.begin("Reading figure", 0.0, 0.6)
            progress.part(0.0, drift_to=0.9)
        name = asset_name(path)
        dst = os.path.join(self.assets, name)
        created = False
        if not os.path.exists(dst):
            if ext in CONVERTED:
                convert_figure(path, dst)
            else:
                shutil.copyfile(path, dst + ".tmp")
                os.replace(dst + ".tmp", dst)
            created = True
        self._hold(name, made, created)
        if progress is not None:
            progress.begin("Preparing preview", 0.6, 1.0)
        info = measure(dst, page)
        crop = crop_rows(dst, page) or {"top": 0.0, "bottom": 0.0}
        if progress is not None:
            self._first_previews(dst, name, info["pages"], progress)
        return {"asset": name, "original": os.path.abspath(path), **info,
                "crop_top": crop["top"], "crop_bottom": crop["bottom"]}

    def _first_previews(self, dst: str, name: str, pages: int, progress) -> None:
        """The pictures the editor asks for first, drawn while the add's progress shows (kept in
        preview_cache, so the editor's ask is answered at once): a PDF of several pages' page
        picker thumbnails, else the figure's own picture."""
        if not dst.endswith(".pdf"):
            return
        want = [(p, 0.5) for p in range(1, pages + 1)] if pages > 1 else [(1, 2.0)]
        for i, (p, scale) in enumerate(want):
            progress.check()
            try:
                preview_cache.get(dst, name, p, scale)
            except Exception:   # noqa: BLE001 (the editor asks again, and says so then)
                return
            progress.part((i + 1) / len(want))

    def _hold(self, name: str, made: list | None, created: bool) -> None:
        """An asset this add wrote (created) or found written by another add still running: held, so
        either's Cancel leaves it while the other has it."""
        if made is None:
            return
        with self._fresh_lock:
            if created or name in self._fresh:
                self._fresh[name] = self._fresh.get(name, 0) + 1
                made.append(name)

    def discard_fresh(self, names: list) -> int:
        """Assets an add wrote, taken out again (its Cancel, its page picker closed): each once no other
        add holds it. Only assets an add wrote are ever taken out. How many went."""
        gone = 0
        for name in names or []:
            with self._fresh_lock:
                n = self._fresh.get(name, 0)
                if not n:
                    continue
                if n > 1:
                    self._fresh[name] = n - 1
                    continue
                del self._fresh[name]
            try:
                os.remove(os.path.join(self.assets, os.path.basename(name)))
                gone += 1
            except OSError:
                pass
            with self._draw_lock:
                for sig in [s for s, r in self._drawn.items() if r.get("asset") == name]:
                    self._drawn.pop(sig, None)
            with _DRAWN_LOCK:
                for sig in [s for s, (p, _) in _DRAWN_ANY.items() if p == os.path.join(self.assets, name)]:
                    _DRAWN_ANY.pop(sig, None)
        return gone

    # A mosaic document (mosaicdocs.py): drawn by mosaic into a PDF among the assets, once for each
    # version of it (by its sha256)
    def drawn(self, path: str, progress=None, pdf: str | None = None, made: list | None = None) -> dict:
        """A mosaic document drawn: {"asset" (the PDF of its pages), "sig", "pageIds", "autosave"}.
        pdf: a PDF of it mosaic has just made (a journal's copy): taken as its drawing. A version
        drawn this session for another document is copied, not drawn again (_DRAWN_ANY)."""
        from . import mosaicdocs
        if progress is not None:
            progress.begin("Reading figure", 0.0, 0.05)
        try:
            sig = sha256_of(path)
        except OSError:
            raise ValueError(f"“{os.path.basename(path)}” isn't there any more") from None
        with self._draw_lock:
            hit = self._drawn.get(sig)
        if hit and not hit.get("error") and os.path.isfile(os.path.join(self.assets, hit["asset"])):
            self._hold(hit["asset"], made, False)
            return hit
        with _DRAWN_LOCK:
            other = _DRAWN_ANY.get(sig)
        if not pdf and other and os.path.isfile(other[0]):
            pdf = other[0]
            got = {"pdf": pdf, "sig": sig, "pages": [{"id": i} for i in other[1]["pageIds"]], "autosave": other[1]["autosave"],
                   "warnings": list(other[1].get("warnings") or [])}
        elif pdf:
            got = {"pdf": pdf, "sig": sig, **mosaicdocs.read(path), "warnings": []}
        if pdf:
            name = asset_name(pdf)
            created = not os.path.exists(os.path.join(self.assets, name))
            if created:
                shutil.copyfile(pdf, os.path.join(self.assets, name + ".tmp"))
                os.replace(os.path.join(self.assets, name + ".tmp"), os.path.join(self.assets, name))
        else:
            if progress is not None:
                progress.begin("Drawing with mosaic", 0.05, 0.85)
                progress.part(0.0, drift_to=0.9)
            got = mosaicdocs.render(path, os.path.join(self.dir, "mosaic"), progress)
            name = asset_name(got["pdf"])
            created = not os.path.exists(os.path.join(self.assets, name))
            os.replace(got["pdf"], os.path.join(self.assets, name))
        self._hold(name, made, created)
        rec = {"asset": name, "sig": got["sig"], "pageIds": [p["id"] for p in got["pages"]], "autosave": got["autosave"],
               "warnings": got["warnings"]}
        with self._draw_lock:
            self._drawn[got["sig"]] = rec
        with _DRAWN_LOCK:
            _DRAWN_ANY[got["sig"]] = (os.path.join(self.assets, name), rec)
        return rec

    def add_mosaic(self, path: str, page: int = 1, progress=None, pdf: str | None = None, made: list | None = None) -> dict:
        """A mosaic document placed: drawn (drawn()), then as add_figure, with "sourceSig" (the
        document's sha256 when it was drawn: a figure follows its later saves), "pageIds" (its
        pages' ids, in order), "pageId" (the page's) and "autosave" (whether its AutoSave is on)."""
        rec = self.drawn(path, progress, pdf, made=made)
        dst = os.path.join(self.assets, rec["asset"])
        if progress is not None:
            progress.begin("Preparing preview", 0.85, 1.0)
        info = measure(dst, page)
        crop = crop_rows(dst, page) or {"top": 0.0, "bottom": 0.0}
        if progress is not None:
            self._first_previews(dst, rec["asset"], info["pages"], progress)
        n = max(min(int(page or 1), info["pages"]), 1)
        return {"asset": rec["asset"], "original": os.path.abspath(path), **info, "crop_top": crop["top"], "crop_bottom": crop["bottom"],
                "sourceSig": rec["sig"], "pageIds": rec["pageIds"], "pageId": (rec["pageIds"] + [""] * n)[n - 1],
                "autosave": rec["autosave"], "warnings": rec["warnings"]}

    def _draw_later(self, path: str, sig: str) -> None:
        """A mosaic document that has changed, drawn in the background (once for each version; a
        file still being written tried again a moment later); the next look at the figures finds it."""
        from . import mosaicdocs
        with self._draw_lock:
            if sig in self._drawing or sig in self._drawn or time.time() < self._draw_retry.get(path, 0.0):
                return
            self._drawing.add(sig)

        def run():
            try:
                self.drawn(path)
            except mosaicdocs.NotReady:
                self._draw_retry[path] = time.time() + 1.5
            except Exception as exc:   # noqa: BLE001 (no mosaic, or it couldn't draw it: the figure stays as it is)
                with self._draw_lock:
                    self._drawn[sig] = {"error": str(exc) or exc.__class__.__name__}
            finally:
                with self._draw_lock:
                    self._drawing.discard(sig)
        threading.Thread(target=run, daemon=True).start()

    def _mosaic_update(self, f: dict, path: str) -> dict | None:
        """A figure from a mosaic document whose document has been saved since it was drawn: its update
        once the new version is drawn (None till then, or when its page has gone)."""
        from . import mosaicdocs
        try:
            sig = sha256_of(path)
        except OSError:
            return None
        if sig == f.get("sourceSig"):
            return None
        with self._draw_lock:
            rec = self._drawn.get(sig)
        if rec is None:
            self._draw_later(path, sig)
            return None
        if rec.get("error"):
            return None
        page = mosaicdocs.page_for(rec["pageIds"], f.get("pageId"), f.get("page"))
        if page is None:
            return None
        dst = os.path.join(self.assets, rec["asset"])
        info = measure(dst, page)
        crop = crop_rows(dst, page) or {"top": 0.0, "bottom": 0.0}
        return {"old": f.get("asset"), "page": int(f.get("page") or 1), "id": f.get("id"), "autocrop": bool(f.get("autocrop")),
                "mosaic": os.path.basename(path), "asset": rec["asset"], "newPage": page, "pageId": rec["pageIds"][page - 1],
                "sourceSig": rec["sig"], **info, "crop_top": crop["top"], "crop_bottom": crop["bottom"]}

    def add_picture_bytes(self, data: bytes, width: float | None = None, height: float | None = None,
                          size_pt: tuple[float, float] | None = None, crop: bool = False) -> dict:
        """A pasted picture into the document (pictures.placeable: PDF, PNG, JPEG, others as PNG),
        at the size it was shown at (width and height, millimetres: Word's and Google Docs' own)
        when that's known, else its own; crop: find the empty space above and below the drawing,
        as for a figure placed from a file. Returns what add_figure does, with no original."""
        from . import pictures
        data, ext = pictures.placeable(data, size_pt)
        name = hashlib.sha256(data).hexdigest() + ext
        dst = os.path.join(self.assets, name)
        if not os.path.exists(dst):
            with open(dst + ".tmp", "wb") as fh:
                fh.write(data)
            os.replace(dst + ".tmp", dst)
        info = measure(dst)
        if width:
            if not height:   # (the picture's own shape, from its pixels or page, not its rounded size)
                if ext == ".pdf":
                    height = width * info["height"] / info["width"] if info["width"] else width
                else:
                    from PIL import Image
                    with Image.open(dst) as im:
                        height = width * im.size[1] / im.size[0]
            info["height"] = round(height, 2)
            info["width"] = round(width, 2)
        rows = (crop_rows(dst) if crop and not width else None) or {"top": 0.0, "bottom": 0.0}
        return {"asset": name, "original": "", **info, "crop_top": rows["top"], "crop_bottom": rows["bottom"]}

    # 2. The Supplementary Information's data files: kept by content, with the name they had
    def add_data_file(self, path: str) -> dict:
        """A data file (a spreadsheet, a zip…) copied into the document: {"asset", "name", "bytes",
        "original"}."""
        if not os.path.isfile(path):
            raise FileNotFoundError(path)
        ext = os.path.splitext(path)[1].lower()[:12]
        name = sha256_of(path) + ext
        dst = os.path.join(self.assets, name)
        if not os.path.exists(dst):
            shutil.copyfile(path, dst + ".tmp")
            os.replace(dst + ".tmp", dst)
        return {"asset": name, "name": os.path.basename(path), "bytes": os.path.getsize(dst), "original": os.path.abspath(path)}

    def check_data_links(self, files: list[dict]) -> list[dict]:
        """Data files whose original has changed since it was added (R wrote it again): each with
        its new asset and size."""
        updates = []
        seen = self.__dict__.setdefault("_data_seen", {})   # (an original's time and size when last read: read again only when they change)
        for f in files:
            orig, asset = f.get("original"), f.get("asset")
            if not orig or not asset or not os.path.isfile(orig):
                continue
            st = os.stat(orig)
            stamp = (st.st_mtime, st.st_size, asset)
            if seen.get(orig) == stamp:
                continue
            if asset.startswith(sha256_of(orig)):
                seen[orig] = stamp
                continue
            info = self.add_data_file(orig)
            seen[orig] = (st.st_mtime, st.st_size, info["asset"])
            updates.append({"old": asset, "id": f.get("id"), **info})
        return updates

    def crop_of(self, name: str, page: int = 1) -> dict:
        """The empty space above and below a placed figure's drawing (millimetres)."""
        crop = crop_rows(self.asset_path(name), page) or {"top": 0.0, "bottom": 0.0}
        return {"crop_top": crop["top"], "crop_bottom": crop["bottom"]}

    def asset_path(self, name: str) -> str:
        root = os.path.normpath(self.assets)   # (compared as normalised as the path is: Windows' "/" and "\\")
        path = os.path.normpath(os.path.join(root, name))
        if not path.startswith(root + os.sep) or not os.path.isfile(path):
            raise FileNotFoundError(name)
        return path

    def preview(self, name: str, page: int = 1, scale: float = 2.0) -> tuple[str, str]:
        """A picture of a figure for the editor: (path, content type). A PDF figure's pictures are
        kept between documents and sessions (preview_cache): a figure is named by its content, so
        opening a document again draws none of its figures again."""
        src = self.asset_path(name)
        if not src.endswith(".pdf"):
            return src, "image/png" if src.endswith(".png") else "image/jpeg"
        return preview_cache.get(src, name, max(page, 1), scale), "image/png"

    def png_copy(self, name: str, page: int = 1, dpi: int = 300, crop_top: float = 0.0, crop_bottom: float = 0.0,
                 crop_left: float = 0.0, crop_right: float = 0.0) -> str:
        """A PNG of a figure, for Word (which can't hold PDFs) and for cropped pictures in the
        journal LaTeX: beside it in the assets, named for its page, resolution and crop
        (millimetres off each edge), so each page and size has its own. Returns the file name."""
        src = self.asset_path(name)
        cropped = any(c > 0 for c in (crop_top, crop_bottom, crop_left, crop_right))
        if not src.endswith(".pdf") and not cropped:
            return name
        stem = os.path.splitext(name)[0]
        crop_part = f"-t{crop_top:.2f}-b{crop_bottom:.2f}-l{crop_left:.2f}-r{crop_right:.2f}" if cropped else ""
        # (a PNG's resolution is its own: only a PDF's page and dpi are in the name)
        out_name = f"{stem}-p{max(page, 1)}-{int(dpi)}dpi{crop_part}.png" if src.endswith(".pdf") else f"{stem}{crop_part}.png"
        out = os.path.join(self.assets, out_name)
        if not os.path.exists(out):
            if src.endswith(".pdf"):
                from . import pdf
                # (each crop rounded outward to a whole pixel: PDFium would round it inward, cutting
                # the drawing's partly covered edge row)
                scale = dpi / 72
                crop = tuple(max(0.0, (math.floor(c / MM_PER_PT * scale + 1e-6) - 1e-6) / scale)
                             for c in (crop_left, crop_bottom, crop_right, crop_top))
                im = pdf.render_pil(src, max(page, 1), scale=scale, crop=crop)
            else:
                from PIL import Image
                with Image.open(src) as im0:
                    d = im0.info.get("dpi", (300, 300))[0] or 300
                    px = d / 25.4
                    im = im0.crop((round(crop_left * px), round(crop_top * px),
                                   im0.width - round(crop_right * px), im0.height - round(crop_bottom * px)))
                    if im.mode not in ("1", "L", "LA", "P", "RGB", "RGBA", "I", "I;16"):
                        im = im.convert("RGB")   # CMYK photos: PNG can't hold CMYK
                    dpi = d
            im.save(out + ".tmp.png", "PNG", dpi=(dpi, dpi))
            os.replace(out + ".tmp.png", out)
        return out_name

    def check_links(self, figures: list[dict]) -> list[dict]:
        """Figures whose original file has changed since it was placed: each comes back with its
        new asset and size, so the editor can update it (R or mosaic re-exported it)."""
        updates = []
        for f in figures:
            orig, asset = f.get("original"), f.get("asset")
            if not orig or not asset or not os.path.isfile(orig):
                continue
            ext = os.path.splitext(orig)[1].lower()
            if ext in MOSAIC_EXTS:   # (a mosaic document: drawn again when it's saved)
                up = self._mosaic_update(f, orig)
                if up:
                    updates.append(up)
                continue
            if ext not in PICTURE_TYPES:
                continue
            name = asset_name(orig)
            if name != asset:
                info = self.add_figure(orig, int(f.get("page") or 1))
                updates.append({"old": asset, "page": int(f.get("page") or 1), "id": f.get("id"),
                                "autocrop": bool(f.get("autocrop")), **info})
        return updates

    # 2. The end of a document's session
    def close(self) -> None:
        # (a render of this document under way finishes before its folder goes; none after: render.py)
        renderer = getattr(self, "renderer", None)
        if renderer is not None:
            renderer.close()
        if self._lock is not None:
            os.close(self._lock)
            self._lock = None
        shutil.rmtree(self.dir, ignore_errors=True)
