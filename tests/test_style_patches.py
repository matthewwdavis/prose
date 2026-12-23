"""prose's corrections to reference styles (templates/csl/patches, prose/cslpatch.py): each still fits
the style it was written for, so a new download of the style can't quietly lose one, and the
corrected copy is what citeproc reads."""
import os
import xml.dom.minidom

import pytest

from prose import cslpatch, journals, pandoc_io

CSL = os.path.join(os.path.dirname(cslpatch.__file__), "templates", "csl")


def styles_with_patches():
    out = []
    for name in sorted(os.listdir(CSL)):
        if name.endswith(".csl"):
            with open(os.path.join(CSL, name), encoding="utf-8") as fh:
                text = fh.read()
            if cslpatch.patched(text) != text:
                out.append(name)
    return out


def test_every_patch_has_a_style_here():
    ids = set()
    for name in os.listdir(CSL):
        if name.endswith(".csl"):
            with open(os.path.join(CSL, name), encoding="utf-8") as fh:
                ids.add(cslpatch._ID.search(fh.read()).group(1))
    assert set(cslpatch.style_patches()) <= ids
    assert {"nature.csl", "general.csl"} <= set(styles_with_patches())


@pytest.mark.parametrize("name", styles_with_patches())
def test_the_patch_still_fits_the_style(name):
    """When this fails after a style was downloaded again: compare the style's new macro with the
    patch's, carry any change over into templates/csl/patches, then set "replaces" to the new digest."""
    with open(os.path.join(CSL, name), encoding="utf-8") as fh:
        text = fh.read()
    assert cslpatch.fits(text) == []
    new = cslpatch.patched(text)
    xml.dom.minidom.parseString(new.encode("utf-8"))   # (still a well-formed style)
    for _, _, body in cslpatch.style_patches()[cslpatch._ID.search(text).group(1)]["macros"]:
        assert body.strip()[:60] in new


def test_a_changed_style_is_reported_and_the_rest_still_applies():
    with open(os.path.join(CSL, "nature.csl"), encoding="utf-8") as fh:
        text = fh.read()
    changed = text.replace('<text variable="DOI" prefix="doi:"/>', '<text variable="DOI" prefix="DOI: "/>', 1)
    assert any("'access' has changed" in p for p in cslpatch.fits(changed))
    assert 'prefix="v."' in cslpatch.patched(changed)
    # (the changed macro keeps the style's own body: the patch's was written for another, and might
    # call a macro the new copy renamed; first review's minor)
    import re
    access = lambda t: re.search(r'<macro name="access"\s*>(.*?)</macro>', t, re.S).group(1)   # noqa: E731
    assert access(cslpatch.patched(changed)) == access(changed) and 'prefix="DOI: "' in access(cslpatch.patched(changed))
    assert access(cslpatch.patched(text)) != access(text)   # (the style as shipped: patched)


def test_citeproc_reads_the_corrected_copy(tmp_path, monkeypatch):
    import prose.constants
    monkeypatch.setattr(prose.constants, "CACHE_DIR", str(tmp_path))
    monkeypatch.setattr(cslpatch, "_made", {})
    csl = journals.journal("biorxiv_house")["csl"]
    got = pandoc_io.style_file(csl)
    assert got != csl and got.startswith(str(tmp_path)) and os.path.isfile(got)
    assert pandoc_io.style_file(csl) == got
    assert f"--csl={got}" in pandoc_io.citation_args("refs.json", csl)
    assert f"csl={got}" in pandoc_io.citation_args("refs.json", csl, per_chapter=True)
    with open(csl, encoding="utf-8") as fh:   # (the style file itself as it came)
        assert "prose's corrections" not in fh.read()
    # (a style with no patch is read as it is)
    other = os.path.join(CSL, "apa.csl")
    if os.path.isfile(other):
        assert pandoc_io.style_file(other) == other
