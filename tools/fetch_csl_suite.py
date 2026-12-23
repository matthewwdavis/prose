"""Download the CSL processor test suite and the CSL schema, each at a pinned commit, into a cache
outside the repository, for tests/test_csl_suite.py and tests/test_style_schema.py.

The suite's fixtures name real people and works, so none of them is ever copied into prose's tree:
the tests read them from the cache, and the baseline they pin (tests/data/csl_suite_baseline.json)
holds fixture names and results only. Without the cache those tests are skipped.

The suite is the copy pandoc's citeproc library keeps (jgm/citeproc, test/csl), at the version the
pandoc prose ships was built with (pandoc 3.14's stack.yaml: citeproc-0.14.2): the fixtures the
formatter's own authors test against, with their list of the ones citeproc is known to fail
(test/csl/*.expected: the output citeproc gives instead) and their own corrected copies of some
(test/overrides). The CSL project's own test-suite repository has no licence file; this copy is
under the library's licence.

Where: the folder PROSE_CSL_SUITE names, else the system's cache folder ("prose-csl-suite": on a Mac
~/Library/Caches/prose-csl-suite; Windows %LOCALAPPDATA%; Linux ~/.cache, or XDG's). One folder per
pinned commit ("suite-<commit>", "schema-<commit>"), each with its licence file and fetched.json:
the repository, the commit, its licence as checked, and a SHA-256 of every file kept.

Licences (checked 23 Dec 2026, at the pinned commits):
  - suite (jgm/citeproc 0.14.2): BSD-2-Clause, its LICENSE (repository-wide, no notice of its own in
    test/; the package ships test/csl/*.txt and *.expected under it). Kept beside the fixtures.
  - schema (citation-style-language/schema v1.0.2): MIT, its LICENSE.txt. Kept beside the schema.

What is kept: the suite's fixtures (test/csl/*.txt), citeproc's known failures (test/csl/*.expected),
its corrected copies (test/overrides) and notes (test/NOTES.md); the schema's style schema
(schemas/styles/*.rnc), its Schematron rules (csl.sch: every macro called is defined, once), plus
csl.rng, the same schema in RELAX NG's XML syntax (converted here with rnc2rng; lxml's validator
reads that, not the compact syntax).

Network: GitHub only (each commit's archive), with a generic User-Agent.

Usage: python tools/fetch_csl_suite.py [--force]   (--force: fetch again over what is there)
"""
from __future__ import annotations

import argparse
import datetime
import fnmatch
import hashlib
import io
import json
import os
import shutil
import sys
import tarfile
import tempfile
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PINS = {
    "suite": {
        "repo": "jgm/citeproc",
        "commit": "ccc46ddaa84bb7e0b79f5689935df9dbdac4f3c9",   # (tag 0.14.2: pandoc 3.14's citeproc)
        "version": "0.14.2",
        "licence": "BSD-2-Clause (LICENSE, repository-wide, no notice of its own in test/; the package ships "
                   "test/csl/*.txt and *.expected under it; checked 23 Dec 2026)",
        "keep": ["test/csl/*.txt", "test/csl/*.expected", "test/overrides/*.txt", "test/overrides/*.expected",
                 "test/NOTES.md", "LICENSE"],
    },
    "schema": {
        "repo": "citation-style-language/schema",
        "commit": "506040022f6c37846343edd36658b23e85b5b8ff",   # (tag v1.0.2: CSL 1.0.2)
        "version": "1.0.2",
        "licence": "MIT (LICENSE.txt; checked 23 Dec 2026)",
        "keep": ["schemas/styles/*.rnc", "schemas/styles/csl.sch", "LICENSE.txt"],
    },
}
# The schema for a style's declared version: CSL 1.0.x styles all declare version="1.0", and 1.0.2 is
# the latest 1.0 schema (each 1.0.x reads the styles of the ones before)
SCHEMA_FOR = {"1.0": "schema"}
AGENT = "prose-tools (CSL test fetch)"


def cache_folder() -> str:
    named = os.environ.get("PROSE_CSL_SUITE")
    if named:
        return os.path.abspath(named)
    sys.path.insert(0, ROOT)
    from prose._labapp import platform as _platform
    return _platform.cache_dir("prose-csl-suite")


def folder(kind: str) -> str:
    """Where the pinned copy of kind ("suite", "schema") is kept (it may not be there)."""
    return os.path.join(cache_folder(), f"{kind}-{PINS[kind]['commit'][:12]}")


def fetched(kind: str) -> dict | None:
    """fetched.json of kind's pinned copy, None when it isn't in the cache."""
    try:
        with open(os.path.join(folder(kind), "fetched.json"), encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def _named(sub: str, ext: str) -> dict:
    if not fetched("suite"):
        return {}
    where = os.path.join(folder("suite"), *sub.split("/"))
    return {f[:-len(ext)]: os.path.join(where, f) for f in sorted(os.listdir(where)) if f.endswith(ext)} if os.path.isdir(where) else {}


def suite_fixtures() -> list[str]:
    """The suite's fixture files in the cache, by name ([] without it)."""
    return list(_named("test/csl", ".txt").values())


def known_failures() -> dict:
    """{fixture name: the output citeproc gives instead of its RESULT}: the fixtures pandoc's citeproc
    itself is known to fail (its .expected files)."""
    out = {}
    for name, path in _named("test/csl", ".expected").items():
        with open(path, encoding="utf-8") as fh:
            out[name] = fh.read().rstrip("\n")
    return out


def overridden() -> list[str]:
    """The fixtures citeproc's authors test in a corrected copy of their own (test/overrides)."""
    return sorted(_named("test/overrides", ".txt"))


def schema_files(version: str = "1.0") -> tuple[str, str] | None:
    """The style schema for a style's declared CSL version: (csl.rng, RELAX NG in XML syntax; csl.sch,
    its Schematron rules), None without it in the cache."""
    kind = SCHEMA_FOR.get(version)
    if not kind or not fetched(kind):
        return None
    styles = os.path.join(folder(kind), "schemas", "styles")
    paths = (os.path.join(styles, "csl.rng"), os.path.join(styles, "csl.sch"))
    return paths if all(os.path.isfile(p) for p in paths) else None


# Fetching -------------------------------------------------------------------------------------------

def _download(repo: str, commit: str) -> bytes:
    url = f"https://github.com/{repo}/archive/{commit}.tar.gz"
    req = urllib.request.Request(url, headers={"User-Agent": AGENT})
    with urllib.request.urlopen(req, timeout=120) as resp:
        return resp.read()


def _wanted(rel: str, patterns: list[str]) -> bool:
    return any(fnmatch.fnmatchcase(rel, p) and rel.count("/") == p.count("/") for p in patterns)


def _unpack(data: bytes, commit: str, patterns: list[str], into: str) -> dict:
    """The archive's files that match patterns written under into (regular files only, nothing outside
    it); {relative path: sha256}."""
    files = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as tar:
        for member in tar.getmembers():
            top, _, rel = member.name.partition("/")
            if not member.isfile() or not top.endswith(commit) or not rel or not _wanted(rel, patterns):
                continue
            parts = rel.split("/")
            if any(p in ("", ".", "..") for p in parts) or os.path.isabs(rel):
                continue
            raw = tar.extractfile(member).read()
            dest = os.path.join(into, *parts)
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as fh:
                fh.write(raw)
            files[rel] = hashlib.sha256(raw).hexdigest()
    return files


def _rng(styles: str) -> None:
    """csl.rng beside csl.rnc: the schema in RELAX NG's XML syntax, its includes resolved."""
    import rnc2rng   # (environment.yml; it reads the schema's includes from beside it)
    xml = rnc2rng.dumps(rnc2rng.load(os.path.join(styles, "csl.rnc")))
    with open(os.path.join(styles, "csl.rng"), "w", encoding="utf-8") as fh:
        fh.write(xml)


def fetch(kind: str, force: bool = False) -> str:
    pin = PINS[kind]
    dest = folder(kind)
    if fetched(kind) and not force:
        print(f"{kind}: already in {dest}")
        return dest
    print(f"{kind}: {pin['repo']} at {pin['commit'][:12]} (licence: {pin['licence']})")
    data = _download(pin["repo"], pin["commit"])
    os.makedirs(cache_folder(), exist_ok=True)
    tmp = tempfile.mkdtemp(prefix=f".{kind}-", dir=cache_folder())
    try:
        files = _unpack(data, pin["commit"], pin["keep"], tmp)
        if not files:
            raise SystemExit(f"{kind}: nothing to keep in the archive of {pin['commit']}")
        if kind == "schema":
            _rng(os.path.join(tmp, "schemas", "styles"))
        record = {"repo": pin["repo"], "commit": pin["commit"], "licence": pin["licence"],
                  "fetched": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                  "files": files}
        with open(os.path.join(tmp, "fetched.json"), "w", encoding="utf-8") as fh:
            json.dump(record, fh, indent=1, sort_keys=True)
        if os.path.isdir(dest):
            shutil.rmtree(dest)
        os.replace(tmp, dest)
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(dest) for f in fs)
    print(f"{kind}: {len(files)} files, {size / 1e6:.1f} MB in {dest}")
    return dest


def main(argv=None) -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--force", action="store_true", help="fetch again over the cached copy")
    args = ap.parse_args(argv)
    fetch("schema", args.force)
    fetch("suite", args.force)


if __name__ == "__main__":
    main()
