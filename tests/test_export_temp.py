"""Exports never show their work beside the file they make (17 Nov 2026: "the export window
disappears, but prose is still working through temp files and removing them. one ends in .prop").
Each export is made in a private folder and put in place in one step: the destination folder only
ever shows the finished file, once; a file already there stays whole until the new one replaces it;
Cancel, a failure or a crash leave nothing behind (a crash's hidden copy is swept by the next export
to that folder, and nothing else is). The panel hears "done" only once the file is in place."""
import errno
import os
import sys
import threading
import time
import zipfile

import pytest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_export_progress import REFS, api  # noqa: E402,F401 (the fixture)
from test_journals import editor_json  # noqa: E402

KINDS = {"docx": ".docx", "pdf": ".pdf", "latex": ".zip"}
OLD = b"the export before: still whole"


class Watch:
    """Everything that shows in a folder while an export runs: polled from a thread, and looked at
    again each time a file is renamed or removed anywhere (so a temporary file that lives for a
    moment between two of prose's steps is seen too). Also what the destination file holds each
    time, if one was already there."""

    def __init__(self, folder, out, monkeypatch):
        self.folder, self.out = folder, out
        self.seen = []            # [(names visible in the folder)]
        self.held = []            # (what out held, at each look, while it was there)
        self.appeared = 0         # (how many times out went from missing to there)
        self._there = os.path.exists(out)
        self._stop = False
        self._lock = threading.Lock()
        real_replace, real_remove = os.replace, os.remove

        # (the polling thread kept from looking inside the file while it's renamed or removed: on
        # Windows a file open there can't be replaced, so its look would fail the export)
        def replace(src, dst, *a, **k):
            self.look()
            with self._lock:
                r = real_replace(src, dst, *a, **k)
            self.look()
            return r

        def remove(path, *a, **k):
            self.look()
            with self._lock:
                return real_remove(path, *a, **k)
        monkeypatch.setattr(os, "replace", replace)
        monkeypatch.setattr(os, "remove", remove)
        self.thread = threading.Thread(target=self._poll, daemon=True)

    def look(self):
        with self._lock:
            try:
                names = tuple(sorted(os.listdir(self.folder)))
            except OSError:
                return
            self.seen.append(names)
            there = os.path.basename(self.out) in names
            if there and not self._there:
                self.appeared += 1
            self._there = there
            if there and os.path.isfile(self.out):
                try:
                    with open(self.out, "rb") as fh:
                        self.held.append(fh.read(len(OLD)))
                except OSError:
                    pass

    def _poll(self):
        while not self._stop:
            self.look()
            time.sleep(0.001)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self._stop = True
        self.thread.join()
        self.look()

    def visible(self):
        """Every name that showed (hidden ones, starting with ".", aside)."""
        return {n for names in self.seen for n in names if not n.startswith(".")}

    def hidden(self):
        return {n for names in self.seen for n in names if n.startswith(".")}


def run(api, kind, out, cancel_at=None, fail_at=None, monkeypatch=None, supplement=None, stamp=None):
    """export_start → export_status until done, as the panel does; cancel_at / fail_at: a step
    function of exporting's that cancels the export, or fails, when it's reached."""
    from prose import exporting
    data = editor_json()
    holder = {}
    if cancel_at or fail_at:
        name = cancel_at or fail_at
        real = getattr(exporting, name)

        def step(*a, **k):
            if cancel_at:
                api.export_cancel(holder["job"])
                return real(*a, **k)
            raise RuntimeError("a step failed")
        monkeypatch.setattr(exporting, name, step)
    job = api.export_start(api.doc_id, kind, data["pandoc"], {"journal": "nature", "cites": True}, REFS, "paper", out,
                           supplement, stamp)
    holder["job"] = job["job"]
    shown = []
    for _ in range(2400):
        st = api.export_status(job["job"])
        shown.append((st["fraction"], os.path.exists(out)))
        if st["done"]:
            break
        time.sleep(0.05)
    return st, shown


def staging_left(api):
    """What's left in the document's private export folders."""
    root = os.path.join(api.workspace(api.doc_id).dir, "exports")
    return os.listdir(root) if os.path.isdir(root) else []


@pytest.mark.parametrize("kind", ["docx", "pdf", "latex"])
def test_only_the_finished_file_ever_shows(api, tmp_path, monkeypatch, kind):
    dest = tmp_path / "Drafts"
    dest.mkdir()
    (dest / "notes.txt").write_text("his own file")
    out = str(dest / f"paper{KINDS[kind]}")
    with Watch(str(dest), out, monkeypatch) as w:
        st, shown = run(api, kind, out, stamp="doc/ver" if kind == "docx" else None)
    assert st["done"] and st["result"] and not st["error"], st
    assert w.visible() == {"notes.txt", os.path.basename(out)}, w.visible()
    assert w.hidden() == set(), "on the same disk: renamed straight into place"
    assert w.appeared == 1, "the finished file appears once"
    assert sorted(os.listdir(dest)) == sorted(["notes.txt", os.path.basename(out)])
    assert staging_left(api) == [], "the private folder is gone"
    # The bar: never 100% before the end, and "done" only with the file in place
    assert all(f < 1.0 for f, _ in shown[:-1]) and shown[-1][0] == 1.0
    assert all(f < 1.0 for f, there in shown if not there)
    if kind == "docx":
        from prose import exporting
        assert exporting.word_stamp_of(out) == "doc/ver", "stamped before it was put in place"


def test_word_with_its_supplement_beside_it(api, tmp_path, monkeypatch):
    from prose import exporting
    dest = tmp_path / "out"
    dest.mkdir()
    out = str(dest / "paper.docx")
    supp = exporting.supplement_path(out, {"journal": "nature"}, ".docx")
    with Watch(str(dest), out, monkeypatch) as w:
        st, _ = run(api, "docx", out, supplement=editor_json()["pandoc"])
    assert st["result"]["supplement"] == supp
    assert w.visible() == {"paper.docx", os.path.basename(supp)}, w.visible()
    assert sorted(os.listdir(dest)) == sorted(["paper.docx", os.path.basename(supp)])
    assert staging_left(api) == []


def test_a_latex_package_with_its_supplement_in_the_zip(api, tmp_path, monkeypatch):
    dest = tmp_path / "out"
    dest.mkdir()
    out = str(dest / "paper (LaTeX).zip")
    with Watch(str(dest), out, monkeypatch) as w:
        st, _ = run(api, "latex", out, supplement=editor_json()["pandoc"])
    assert st["result"]["supplement"] == out
    assert w.visible() == {"paper (LaTeX).zip"} and w.appeared == 1
    assert any(n.endswith("Supplementary Information.pdf") for n in zipfile.ZipFile(out).namelist())


@pytest.mark.parametrize("how", ["cancel", "fail"])
def test_cancel_or_a_failure_leaves_nothing_and_the_old_file_whole(api, tmp_path, monkeypatch, how):
    dest = tmp_path / "out"
    dest.mkdir()
    out = str(dest / "paper.docx")
    with open(out, "wb") as fh:
        fh.write(OLD)
    kw = {"cancel_at": "word_equations"} if how == "cancel" else {"fail_at": "word_equations"}
    with Watch(str(dest), out, monkeypatch) as w:
        st, _ = run(api, "docx", out, monkeypatch=monkeypatch, **kw)
    if how == "cancel":
        assert st["cancelled"] and not st["result"], st
    else:
        assert st["error"] == "a step failed" and not st["result"], st
    assert w.visible() == {"paper.docx"} and not w.hidden(), w.visible() | w.hidden()
    assert set(w.held) == {OLD}, "the file already there was never touched"
    assert os.listdir(dest) == ["paper.docx"] and open(out, "rb").read() == OLD
    assert staging_left(api) == []


def test_an_existing_file_stays_whole_until_the_new_one_replaces_it(api, tmp_path, monkeypatch):
    dest = tmp_path / "out"
    dest.mkdir()
    out = str(dest / "paper.pdf")
    with open(out, "wb") as fh:
        fh.write(OLD)
    with Watch(str(dest), out, monkeypatch) as w:
        st, _ = run(api, "pdf", out)
    assert st["result"]
    # (each look: the old file whole, then the new PDF whole; never anything in between)
    assert set(w.held) <= {OLD, open(out, "rb").read(len(OLD))}
    assert w.held[0] == OLD and open(out, "rb").read(5) == b"%PDF-"
    assert os.listdir(dest) == ["paper.pdf"]


def test_on_another_disk_a_hidden_copy_then_one_rename(api, tmp_path, monkeypatch):
    """The private folder on another disk than the destination (a USB stick, a network folder): the
    finished file is copied beside it under a hidden name, then renamed over it."""
    from prose import exporting
    dest = tmp_path / "usb"
    dest.mkdir()
    out = str(dest / "paper.docx")
    with open(out, "wb") as fh:
        fh.write(OLD)
    real = os.replace

    def across(src, dst, *a, **k):
        # (out of the private folder into dest: "not the same disk")
        if os.path.dirname(os.path.abspath(dst)) == str(dest) and not os.path.basename(src).startswith(".prose-export-"):
            raise OSError(errno.EXDEV, "Cross-device link")
        return real(src, dst, *a, **k)
    monkeypatch.setattr(os, "replace", across)
    with Watch(str(dest), out, monkeypatch) as w:
        st, _ = run(api, "docx", out)
    assert st["result"], st
    assert w.visible() == {"paper.docx"}
    assert w.hidden() and all(exporting.EXPORT_LEFTOVER.fullmatch(n) for n in w.hidden()), w.hidden()
    assert set(w.held) <= {OLD, open(out, "rb").read(len(OLD))}, "the old file whole until replaced"
    assert os.listdir(dest) == ["paper.docx"] and zipfile.is_zipfile(out)


def test_on_another_disk_a_failure_removes_the_hidden_copy(api, tmp_path, monkeypatch):
    from prose import exporting
    dest = tmp_path / "usb"
    dest.mkdir()
    out = str(dest / "paper.pdf")
    real = os.replace

    def locked(src, dst, *a, **k):
        if os.path.dirname(os.path.abspath(dst)) == str(dest):
            if not os.path.basename(src).startswith(".prose-export-"):
                raise OSError(errno.EXDEV, "Cross-device link")
            raise PermissionError(errno.EPERM, "Operation not permitted", dst)
        return real(src, dst, *a, **k)
    monkeypatch.setattr(os, "replace", locked)
    st, _ = run(api, "pdf", out)
    assert "Operation not permitted" in st["error"], st
    assert os.listdir(dest) == [] and staging_left(api) == []
    assert not exporting._placing


def test_a_crashed_exports_hidden_copy_is_swept_and_nothing_else(tmp_path):
    from prose import exporting
    dead = 999999
    while exporting._pid_alive(dead):
        dead += 1
    names = {
        f".prose-export-{dead}-0123456789ab.tmp": True,                # a crash's: swept
        f".prose-export-{os.getpid()}-00112233aabb.tmp": True,         # this prose's, not being made: swept
        f".prose-export-{os.getppid()}-0123456789ab.tmp": False,       # another running prose's: kept
        f".prose-export-{dead}-0123456789ab.tmp.docx": False,          # not exactly the pattern
        f".prose-export-{dead}-ABCDEF012345.tmp": False,          # (upper case: not prose's)
        f"prose-export-{dead}-0123456789ab.tmp": False,
        f".prose-export-{dead}-0123456789a.tmp": False,
        ".prose-export-x-0123456789ab.tmp": False,
        "paper.docx": False, ".DS_Store": False, "~$paper.docx": False,
    }
    for n in names:
        (tmp_path / n).write_bytes(b"x")
    (tmp_path / f".prose-export-{dead}-aaaaaaaaaaaa.tmp").mkdir()   # (a folder's copy: a package)
    (tmp_path / f".prose-export-{dead}-aaaaaaaaaaaa.tmp" / "Manuscript.pdf").write_bytes(b"x")
    exporting._placing.add(f".prose-export-{os.getpid()}-bbbbbbbbbbbb.tmp")
    (tmp_path / f".prose-export-{os.getpid()}-bbbbbbbbbbbb.tmp").write_bytes(b"x")   # being made now: kept
    try:
        removed = exporting.sweep_export_leftovers(str(tmp_path))
    finally:
        exporting._placing.clear()
    assert sorted(removed) == sorted([n for n, gone in names.items() if gone] + [f".prose-export-{dead}-aaaaaaaaaaaa.tmp"])
    left = set(os.listdir(tmp_path))
    assert left == {n for n, gone in names.items() if not gone} | {f".prose-export-{os.getpid()}-bbbbbbbbbbbb.tmp"}


def test_the_next_export_to_the_folder_sweeps_a_crash(api, tmp_path, monkeypatch):
    from prose import exporting
    dest = tmp_path / "out"
    dest.mkdir()
    dead = 999999
    while exporting._pid_alive(dead):
        dead += 1
    stale = dest / f".prose-export-{dead}-0123456789ab.tmp"
    stale.write_bytes(b"half a file")
    st, _ = run(api, "pdf", str(dest / "paper.pdf"))
    assert st["result"] and os.listdir(dest) == ["paper.pdf"]


def test_the_submission_package_folder_appears_complete(api, tmp_path, monkeypatch):
    from prose import exporting
    ws = api.workspace(api.doc_id)
    parent = tmp_path / "Drafts"
    parent.mkdir()
    folder = str(parent / "paper – Nature submission (first submission)")
    plan = {"stage": "first", "formats": ["pdf", "docx"], "review_copy": True, "figures": "embedded", "figure_format": "pdf",
            "dpi": 600, "naming": "Fig{n}", "tables": "text", "journal": "Nature"}
    firsts = []
    first_lock = threading.Lock()

    class W(Watch):
        def look(self):
            super().look()
            # (look() runs from the watching thread and from the rename hook at once: one first sighting)
            with first_lock:
                if os.path.isdir(folder) and not firsts:
                    firsts.append(sorted(os.listdir(folder)))
    with W(str(parent), folder, monkeypatch) as w:
        res = exporting.submission_package(ws, {"clean": editor_json()["pandoc"]}, {"journal": "nature", "cites": True}, REFS,
                                           folder, plan)
    assert res["path"] == folder
    assert w.visible() == {os.path.basename(folder)} and w.appeared == 1
    assert firsts == [sorted(res["files"])], "complete the first time it shows"
    assert staging_left(api) == []


def test_a_cancelled_package_leaves_no_folder(api, tmp_path, monkeypatch):
    from prose import exporting
    ws = api.workspace(api.doc_id)
    folder = str(tmp_path / "pkg")
    progress = exporting.Progress()
    real = exporting.export_docx

    def cancel_then(*a, **k):
        progress.cancel()
        return real(*a, **k)
    monkeypatch.setattr(exporting, "export_docx", cancel_then)
    plan = {"stage": "first", "formats": ["pdf", "docx"], "review_copy": True, "figures": "embedded", "figure_format": "pdf",
            "dpi": 600, "naming": "Fig{n}", "tables": "text", "journal": "Nature"}
    with pytest.raises(exporting.Cancelled):
        exporting.submission_package(ws, {"clean": editor_json()["pandoc"]}, {"journal": "nature", "cites": True}, REFS,
                                     folder, plan, progress)
    assert not os.path.exists(folder)
    assert staging_left(api) == []


@pytest.mark.parametrize("windows", [True, False])
def test_a_file_another_program_holds_for_a_moment_is_replaced_on_windows(tmp_path, monkeypatch, windows):
    """Windows won't replace a file another program has open (antivirus scanning it, OneDrive
    syncing it): placing the export is tried again for about 2 s. Elsewhere a refusal is real, and
    fails at once."""
    from prose import exporting
    monkeypatch.setattr(exporting, "_RETRY_LOCKED", windows)
    monkeypatch.setattr(exporting.time, "sleep", lambda s: None)
    src, dst = tmp_path / "new.docx", tmp_path / "paper.docx"
    src.write_bytes(b"new")
    dst.write_bytes(OLD)
    real, refused = os.replace, []

    def held(a, b, *x, **k):
        if len(refused) < 3:   # (let go after the third try)
            refused.append(b)
            raise PermissionError(13, "The process cannot access the file because it is being used by another process")
        return real(a, b, *x, **k)
    monkeypatch.setattr(os, "replace", held)
    if windows:
        exporting.place(str(src), str(dst))
        assert dst.read_bytes() == b"new" and not src.exists() and len(refused) == 3
    else:
        with pytest.raises(PermissionError):
            exporting.place(str(src), str(dst))
        assert dst.read_bytes() == OLD and len(refused) == 1


def test_a_file_held_open_for_good_still_fails(tmp_path, monkeypatch):
    """Open in Word the whole time: after the tries, the same failure as before (the panel says so)."""
    from prose import exporting
    monkeypatch.setattr(exporting, "_RETRY_LOCKED", True)
    pauses = []
    monkeypatch.setattr(exporting.time, "sleep", pauses.append)
    src, dst = tmp_path / "new.docx", tmp_path / "paper.docx"
    src.write_bytes(b"new")
    dst.write_bytes(OLD)

    def never(a, b, *x, **k):
        raise PermissionError(13, "in use")
    monkeypatch.setattr(os, "replace", never)
    with pytest.raises(PermissionError):
        exporting.place(str(src), str(dst))
    assert dst.read_bytes() == OLD and src.exists() and abs(sum(pauses) - 2.0) < 1e-9
