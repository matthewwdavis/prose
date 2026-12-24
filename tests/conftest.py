import os
import sys

# Tests use their own cache and settings folders, never the real ones
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))

import tempfile  # noqa: E402

import pytest  # noqa: E402

# (a test that makes no folders of its own gets these: prose's real settings and cache are never read or
# written by a test)
for _name in ("PROSE_HOME", "PROSE_CACHE"):
    if not os.environ.get(_name):
        os.environ[_name] = tempfile.mkdtemp(prefix=f"prose-tests-{_name[6:].lower()}-")

# Sign-ins and keys (GitHub, Google): in files of the tests' own settings folder, never the
# person's Keychain or Windows' Credential Manager
os.environ.setdefault("PROSE_KEYSTORE", "file")

# Word export places its figures where prose's pages put them (not by compiling the journal's LaTeX
# each time: slow); tests of the LaTeX way ask for it (exporting.WORD_FIGURES)
os.environ.setdefault("PROSE_WORD_FIGURES", "pages")

# The journal library: never GitHub or the network in tests (a folder library where one is wanted),
# and a cache of fetched journals of the tests' own, not the one prose and mosaic share
os.environ.setdefault("PROSE_LIBRARY_OFF", "1")
if not os.environ.get("LABAPP_LIBRARY_CACHE"):
    os.environ["LABAPP_LIBRARY_CACHE"] = tempfile.mkdtemp(prefix="prose-tests-library-")

# archive's libraries (prose's first citation source): never the person's own in tests, an empty
# settings folder of the tests' own (a test that wants libraries makes them there: test_archivelink.py)
os.environ["ARCHIVE_HOME"] = tempfile.mkdtemp(prefix="prose-tests-archive-")

# prose's cache (the corrected reference styles citeproc reads, cslpatch.for_pandoc; Paperpile's copy):
# a folder of the tests' own unless the run names one
os.environ.setdefault("PROSE_CACHE", tempfile.mkdtemp(prefix="prose-tests-cache-"))

# PDFium's guard (prose/pdfengine.py) in place before any test opens a PDF with pypdfium2 itself, so
# what those tests leave for the garbage collector is closed under PDFium's lock, as it was when
# prose loaded PDFium itself (since Stage 3 the PDF helper does: test_pdfium_threads.py's lock checks
# would otherwise see earlier tests' strays closed without it)
import prose.pdfengine  # noqa: E402,F401


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_call(item):
    """A test whose LaTeX export needs a publisher's files (prose/templatefiles.py: Wiley's class,
    Cell Press's style) is skipped on a computer that doesn't have them; they aren't in prose."""
    outcome = yield
    if outcome.excinfo is not None:
        from prose.templatefiles import TemplateFilesNeeded
        if isinstance(outcome.excinfo[1], TemplateFilesNeeded):
            outcome.force_exception(pytest.skip.Exception(f"needs a publisher's files: {outcome.excinfo[1]}"))


@pytest.fixture
def windows_hidden(monkeypatch):
    """Windows' rule for a hidden file (the note beside an open document, prose/presence.py; the invitation to write
    together, prose/live.py), on a Mac and Linux too: it can be read and written into, but not made anew over
    itself ("w": Permission denied)."""
    if os.name == "nt":
        return
    import builtins
    import errno
    import io
    really_open = io.open

    def opened(file, mode="r", *args, **kwargs):
        if "w" in mode and isinstance(file, (str, os.PathLike)) and os.fspath(file).endswith((".prose-open", ".prose-live")) and os.path.exists(file):
            raise PermissionError(errno.EACCES, "Permission denied", os.fspath(file))
        return really_open(file, mode, *args, **kwargs)
    monkeypatch.setattr(builtins, "open", opened)
    monkeypatch.setattr(io, "open", opened)


@pytest.fixture
def windows_locks(monkeypatch):
    """Windows' rule for a lock file somebody holds (prose/_labapp/oslock.py), on a Mac and Linux too:
    nobody else can read it, not even the program that holds it ("Permission denied"), and the folder
    it's in can't be renamed or moved ("Access is denied"). For tests that read whole folders or take
    one over, so one that reads a held lock, or moves its folder, fails here as it does on Windows."""
    if os.name == "nt":
        return
    import builtins
    import errno
    import fcntl
    really_open = builtins.open

    def opened(file, mode="r", *args, **kwargs):
        fh = really_open(file, mode, *args, **kwargs)
        if isinstance(file, (str, os.PathLike)) and os.fspath(file).endswith("lock") and fh.readable():
            try:
                fcntl.flock(fh, fcntl.LOCK_SH | fcntl.LOCK_NB)
            except OSError:
                fh.close()
                raise PermissionError(errno.EACCES, "Permission denied") from None
            fcntl.flock(fh, fcntl.LOCK_UN)
        return fh
    monkeypatch.setattr(builtins, "open", opened)

    def held(path):
        fd = os.open(path, os.O_RDWR)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return False
        except OSError:
            return True
        finally:
            os.close(fd)   # (which frees it, if it was had)

    def moving(really):
        def moved(src, dst, **kwargs):
            if os.path.isdir(src) and any(held(os.path.join(d, f)) for d, _, files in os.walk(src) for f in files if f.endswith("lock")):
                raise PermissionError(errno.EACCES, "Access is denied", os.fspath(src), None, os.fspath(dst))
            return really(src, dst, **kwargs)
        return moved
    for name in ("rename", "replace"):
        monkeypatch.setattr(os, name, moving(getattr(os, name)))


def pytest_configure(config):
    config.addinivalue_line("markers", "real_second: the test reads the second index as it is (no agreeing one attached)")
    # (the nightly runs them all; -m "not slow" leaves these out of a quick run)
    config.addinivalue_line("markers", "slow: a long run (the CSL processor suite: some 1,700 pandoc runs, about half a minute in parallel)")


# The citation audit's second index (labapp audit rules 8, 22 Dec 2026): nothing is confirmed by the
# indexes alone unless the DOI's registry and a second, independent index (labapp secondindex: Europe
# PMC, PubMed, bioRxiv's API) both agree. The tests written before hand the audit a registry's record
# alone, or fetch one through a stand-in that answers the registry only: here a second index that agrees
# with that record is attached (secondindex.agreeing), so they test the same rules as before, now as
# "both indexes agree", as labapp's own tests do. A test about the second index says so,
# @pytest.mark.real_second, and gets the real secondindex.fetch (through its own stand-in).
@pytest.fixture(autouse=True)
def _second_index_agrees(request, monkeypatch):
    if request.node.get_closest_marker("real_second"):
        yield
        return
    from prose._labapp.references import lookup, secondindex, verify

    def agree(reg):
        try:
            return secondindex.agreeing(reg)
        except Exception:   # noqa: BLE001 (a malformed record: the audit says so itself)
            return {"status": "found", "source": "europepmc", "record": {}, "fetched": None, "asked": ""}

    def fetch(http, doi, *, registry=None, title="", on=True):
        if not on:
            return {"status": "off", "source": "", "record": None, "fetched": None, "asked": doi}
        return agree(registry)
    monkeypatch.setattr(secondindex, "fetch", fetch)
    real = verify.audit

    def audit(record, registry=None, **kw):
        if registry is not None and not isinstance(registry, str) and not (isinstance(registry, dict) and "second" in registry):
            try:
                reg = verify.normalise(registry)
            except Exception:   # noqa: BLE001
                reg = None
            if reg is not None:
                raw = not (isinstance(registry, dict) and "date_print" in registry)
                if raw and not reg.get("fetched") and not isinstance(registry, lookup.RegistryRecord):
                    reg["fetched"] = verify._iso(kw.get("now") or verify._utc_now())
                reg["second"] = agree(reg)
                registry = reg
        return real(record, registry, **kw)
    monkeypatch.setattr(verify, "audit", audit)
    yield
