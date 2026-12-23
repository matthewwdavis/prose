"""Every reference style prose ships (prose/templates/csl/*.csl), and the corrected copy citeproc reads
(cslpatch.patched: prose's patches), is a valid style by the CSL schema of the version it declares: the
schema's RELAX NG grammar (elements, attributes and their values, variables, terms) and its
Schematron rules (every macro called is defined, and only once). test_style_patches.py checks the
corrected copy is well-formed XML; a patch that calls a macro the style doesn't have, or gives an
attribute a value CSL doesn't know, is only caught here (citeproc would fail the whole list).

The schema is the CSL project's (MIT), read from the cache tools/fetch_csl_suite.py fills, outside
this repository; without it these tests are skipped."""
import glob
import importlib.util
import os
import re

import pytest

from prose import cslpatch

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CSL = os.path.join(ROOT, "prose", "templates", "csl")


def _fetcher():
    spec = importlib.util.spec_from_file_location("fetch_csl_suite", os.path.join(ROOT, "tools", "fetch_csl_suite.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


FETCH = _fetcher()
_validators: dict = {}


def validator(version: str):
    """validate(xml text) -> [problems] for a style declaring CSL version; None without its schema."""
    if version in _validators:
        return _validators[version]
    files = FETCH.schema_files(version)
    if not files:
        _validators[version] = None
        return None
    from lxml import etree, isoschematron
    rng = etree.RelaxNG(etree.parse(files[0]))
    sch = isoschematron.Schematron(etree.parse(files[1]))

    def validate(text: str) -> list[str]:
        doc = etree.fromstring(text.encode("utf-8"))
        out = []
        if not rng.validate(doc):
            out += [f"line {e.line}: {e.message}" for e in rng.error_log]
        if not sch.validate(doc):
            out += [f"line {e.line}: {e.message}" for e in sch.error_log]
        return out
    _validators[version] = validate
    return validate


def declared_version(text: str) -> str:
    m = re.search(r"<style\b[^>]*\bversion=\"([^\"]+)\"", text)
    return m.group(1) if m else ""


def styles():
    return sorted(os.path.basename(p) for p in glob.glob(os.path.join(CSL, "*.csl")))


def need(version: str):
    v = validator(version)
    if v is None:
        if version not in FETCH.SCHEMA_FOR:
            pytest.fail(f"no CSL schema known for version {version!r} (tools/fetch_csl_suite.py SCHEMA_FOR)")
        pytest.skip("the CSL schema isn't in the cache (python tools/fetch_csl_suite.py)")
    return v


def test_there_are_styles_to_check():
    assert len(styles()) >= 18


@pytest.mark.parametrize("name", styles())
def test_the_style_is_valid(name):
    with open(os.path.join(CSL, name), encoding="utf-8") as fh:
        text = fh.read()
    problems = need(declared_version(text))(text)
    assert not problems, f"{name} isn't a valid CSL {declared_version(text)} style:\n" + "\n".join(problems)


def patched_styles():
    out = []
    for name in styles():
        with open(os.path.join(CSL, name), encoding="utf-8") as fh:
            text = fh.read()
        if cslpatch.patched(text) != text:
            out.append(name)
    return out


def test_there_are_corrected_copies_to_check():
    assert {"nature.csl", "general.csl"} <= set(patched_styles())


@pytest.mark.parametrize("name", patched_styles())
def test_the_corrected_copy_is_valid(name):
    with open(os.path.join(CSL, name), encoding="utf-8") as fh:
        new = cslpatch.patched(fh.read())
    problems = need(declared_version(new))(new)
    assert not problems, f"{name} with prose's patch isn't a valid CSL style:\n" + "\n".join(problems)


def test_the_check_catches_what_it_is_for():
    v = need("1.0")
    head = ('<style xmlns="http://purl.org/net/xbiblio/csl" class="in-text" version="1.0"><info><title>Leaf curl</title>'
            '<id>leaf-curl</id>%s</info>%s<citation><layout>%s</layout></citation></style>')
    updated = "<updated>2026-01-01T00:00:00+00:00</updated>"
    assert v(head % (updated, "", '<text variable="title"/>')) == []
    assert v(head % (updated, "", '<text variable="title" font-style="bold"/>'))   # (a value CSL doesn't have)
    assert v(head % (updated, "", '<text variable="titel"/>'))                     # (a variable it doesn't have)
    assert v(head % ("", "", '<text variable="title"/>'))                          # (<updated> is required)
    assert v(head % (updated, "", '<text macro="nowhere"/>'))                      # (a macro not defined)
    twice = '<macro name="m"><text variable="title"/></macro>' * 2
    assert v(head % (updated, twice, '<text macro="m"/>'))                         # (a macro defined twice)
    assert v((head % (updated, "", '<text variable="title"/>')).replace('version="1.0"', 'version="1.1"'))
