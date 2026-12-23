"""prose's own corrections to the reference styles (CSL) fetched from the CSL repository. Two kinds:

- Each journal file's references.overrides: how many authors a journal's reference list shows before
  "et al.", as its typeset articles print it. tools/fetch_csl.py applies them after each download, so a
  new download keeps them; tests check the files prose ships have them.
- Style patches (templates/csl/patches/*.xml, one per style, found by the style's CSL id): macros that
  take the place of the style's own and edits to its other passages, for what the style prints wrongly
  or leaves out (the Nature style's software, reports, web items, duplicate DOI: patches/nature.xml).
  These are applied each time a reference list is formatted (for_pandoc), to whichever copy of the
  style is used, and the style file itself is left as the CSL repository has it, so a re-download
  can't lose them; tests check each patch still fits the style prose ships (fits)."""
import hashlib
import json
import os
import re
import tempfile
import threading

HERE = os.path.dirname(os.path.abspath(__file__))
PATCHES = os.path.join(HERE, "templates", "csl", "patches")
def overrides() -> dict:
    """{journal key: {"citation"/"bibliography": attributes, "evidence"}} from the built-in journal files."""
    from .journals import FILES
    return {k: json.loads(json.dumps(j["references"]["overrides"])) for k, j in FILES.items()
            if (j.get("references") or {}).get("overrides")}


def apply(text: str, spec: dict) -> str:
    """The style with spec's attributes set on its <citation> and <bibliography> elements (added where
    missing); a style that has them already is returned unchanged."""
    for element in ("citation", "bibliography"):
        attrs = spec.get(element) or {}
        if not attrs:
            continue
        m = re.search(rf"<{element}\b([^>]*)>", text)
        if not m:
            raise ValueError(f"the style has no <{element}>")
        tag = m.group(0)
        for name, value in attrs.items():
            if re.search(rf'\s{name}="[^"]*"', tag):
                tag = re.sub(rf'(\s{name}=")[^"]*(")', rf"\g<1>{value}\g<2>", tag)
            else:
                tag = tag[:-1].rstrip() + f' {name}="{value}">'
        text = text[:m.start()] + tag + text[m.end():]
    return text


def apply_all(folder: str) -> list[str]:
    """Each override applied to its journal's file in folder; the keys changed."""
    changed = []
    for key, spec in overrides().items():
        path = os.path.join(folder, f"{key}.csl")
        if not os.path.exists(path):
            continue
        with open(path, encoding="utf-8") as fh:
            text = fh.read()
        new = apply(text, spec)
        if new != text:
            with open(path, "w", encoding="utf-8") as fh:
                fh.write(new)
            changed.append(key)
    return changed


# Style patches --------------------------------------------------------------------------------------

_MACRO = re.compile(r'<macro name="([^"]+)"(?:\s+replaces="([^"]*)")?\s*>(.*?)</macro>', re.S)
_EDIT = re.compile(r'<edit name="([^"]+)"\s*>\s*<old>(.*?)</old>\s*<new>(.*?)</new>\s*</edit>', re.S)
_ID = re.compile(r"<id>\s*([^<\s]+)\s*</id>")
_lock = threading.Lock()
_patches: dict | None = None
_made: dict = {}


def style_patches() -> dict:
    """{CSL style id: {"file", "macros": [(name, digest it replaces, body)], "edits": [(name, old, new)]}}."""
    global _patches
    with _lock:
        if _patches is None:
            got = {}
            for name in sorted(os.listdir(PATCHES)) if os.path.isdir(PATCHES) else []:
                if not name.endswith(".xml"):
                    continue
                with open(os.path.join(PATCHES, name), encoding="utf-8") as fh:
                    text = re.sub(r"<!--.*?-->", "", fh.read(), flags=re.S)
                m = re.search(r'<style-patch\b[^>]*\bstyle="([^"]+)"', text)
                if m:
                    got[m.group(1)] = {"file": name, "macros": _MACRO.findall(text), "edits": _EDIT.findall(text)}
            _patches = got
        return _patches


def _squash(xml: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r">\s+<", "><", xml)).strip()


def macro_digest(text: str, name: str) -> str | None:
    """A digest of the style's macro `name` (its spacing aside), or None if it has none."""
    m = re.search(rf'<macro name="{re.escape(name)}"\s*>(.*?)</macro>', text, re.S)
    return hashlib.sha256(_squash(m.group(1)).encode("utf-8")).hexdigest()[:12] if m else None


def _loose(xml: str) -> re.Pattern:
    """A passage of XML found whatever its spacing between tags."""
    parts = [re.escape(p) for p in re.split(r"\s+", re.sub(r">\s*<", "> <", xml.strip())) if p]
    return re.compile(r"\s*".join(parts), re.S)


def fits(text: str) -> list[str]:
    """What of the style's patch doesn't fit the style text: a macro it doesn't have or that has changed
    since the patch was written, a passage to edit that isn't there. Empty when it all fits (or the
    style has no patch)."""
    patch = style_patches().get((_ID.search(text) or [None, ""])[1])
    if not patch:
        return []
    out = []
    for name, digest, _ in patch["macros"]:
        now = macro_digest(text, name)
        if now is None:
            out.append(f"the style has no macro {name!r}")
        elif digest and now != digest:
            out.append(f"the style's macro {name!r} has changed (now {now}, the patch replaces {digest})")
    for name, old, _ in patch["edits"]:
        if not _loose(old).search(text):
            out.append(f"the passage to edit ({name}) isn't in the style")
    return out


def patched(text: str) -> str:
    """The style text with its patch applied (unchanged if it has none). A macro or passage the style
    doesn't have is left out of the patch; the rest still applies. A macro the style's own copy has
    changed since the patch was written (its digest isn't the one the patch replaces: a re-download, a
    journal of your own edited by hand) keeps the style's own body: the patch's might call a macro
    the new copy renamed, and citeproc would fail the whole list (first review's minor)."""
    patch = style_patches().get((_ID.search(text) or [None, ""])[1])
    if not patch:
        return text
    for name, digest, body in patch["macros"]:
        now = macro_digest(text, name)
        if digest and now and now != digest:
            continue
        text = re.sub(rf'<macro name="{re.escape(name)}"\s*>.*?</macro>', lambda m: f'<macro name="{name}">{body}</macro>',
                      text, count=1, flags=re.S)
    for _, old, new in patch["edits"]:
        text = _loose(old).sub(lambda m: new.strip("\n"), text, count=1)
    return text.replace("</info>", f"</info>\n  <!-- with prose's corrections: templates/csl/patches/{patch['file']} -->", 1)


def for_pandoc(csl: str | None) -> str | None:
    """The style file pandoc should read for csl: a corrected copy (in prose's cache) when the style has
    a patch, else csl itself."""
    if not csl or not os.path.isfile(csl):
        return csl
    try:
        stamp = (os.path.getmtime(csl), os.path.getsize(csl))
    except OSError:
        return csl
    hit = _made.get(csl)
    if hit and hit[0] == stamp and os.path.isfile(hit[1]):
        return hit[1]
    with open(csl, encoding="utf-8") as fh:
        text = fh.read()
    new = patched(text)
    if new == text:
        _made[csl] = (stamp, csl)
        return csl
    from .constants import CACHE_DIR
    stem = os.path.splitext(os.path.basename(csl))[0]
    name = f"{stem}-{hashlib.sha256(new.encode('utf-8')).hexdigest()[:16]}.csl"
    for folder in (os.path.join(CACHE_DIR, "styles"), None):
        try:
            folder = folder or tempfile.mkdtemp(prefix="prose-styles-")   # (the cache can't be written)
            path = os.path.join(folder, name)
            if not os.path.isfile(path):
                os.makedirs(folder, exist_ok=True)
                tmp = f"{path}.{os.getpid()}.{threading.get_ident()}.tmp"
                with open(tmp, "w", encoding="utf-8") as fh:
                    fh.write(new)
                os.replace(tmp, path)
        except OSError:
            continue
        _made[csl] = (stamp, path)
        return path
    return csl
