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
    """Windows' rule for a hidden file (the note beside an open document, prose/presence.py), on a Mac and
    Linux too: it can be read and written into, but not made anew over itself ("w": Permission denied)."""
    if os.name == "nt":
        return
    import builtins
    import errno
    import io
    really_open = io.open

    def opened(file, mode="r", *args, **kwargs):
        if "w" in mode and isinstance(file, (str, os.PathLike)) and os.fspath(file).endswith(".prose-open") and os.path.exists(file):
            raise PermissionError(errno.EACCES, "Permission denied", os.fspath(file))
        return really_open(file, mode, *args, **kwargs)
    monkeypatch.setattr(builtins, "open", opened)
    monkeypatch.setattr(io, "open", opened)


@pytest.fixture
def windows_locks(monkeypatch):
    """Windows' rule for a lock file somebody holds (prose/_labapp/oslock.py), on a Mac and Linux too:
    nobody else can read it, not even the program that holds it ("Permission denied"). For tests that
    read whole folders, so one that reads a held lock fails here as it does on Windows."""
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
