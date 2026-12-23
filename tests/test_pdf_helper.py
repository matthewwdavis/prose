"""PDFium in a process of its own (prose/pdf.py, the PDF helper prose/pdfengine.py's main()): pages and
figures are drawn by the helper, never in prose; a helper killed while drawing is replaced and the
request answered; a PDF that stops the helper (as one that makes PDFium crash would) or hangs it is
answered with PdfError, set aside, and the next request is served; with no helper at all PDFium runs
in prose as before."""
import os
import signal
import subprocess
import sys
import threading
import time

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)


def figure(folder, name="fig", pages=2):
    """A small PDF of some pages, with words on them."""
    import typst
    src = folder / f"{name}.typ"
    src.write_text('#set page(width: 120mm, height: 90mm, margin: 15mm)\n'
                   + "\n#pagebreak()\n".join(f"Aneuploidy and trisomy, page {p + 1}." for p in range(pages)))
    out = folder / f"{name}.pdf"
    out.write_bytes(typst.compile(str(src), format="pdf"))
    return str(out)


@pytest.fixture()
def pdf(monkeypatch):
    """prose.pdf with a helper of its own (stopped afterwards) and nothing set aside."""
    from prose import pdf as mod
    monkeypatch.setattr(mod, "HELPER", mod.Helper())
    monkeypatch.setattr(mod, "_BAD", {})
    monkeypatch.setattr(mod, "_INPROCESS", False)
    monkeypatch.delenv("PROSE_PDF_TEST_DELAY", raising=False)
    monkeypatch.delenv("PROSE_PDF_TEST_CRASH", raising=False)
    yield mod
    mod.HELPER.close()
    mod.HELPER.stop()


def test_prose_itself_never_loads_pdfium(tmp_path):
    """A process that asks prose.pdf for page counts, sizes, pictures and words never loads
    pypdfium2 itself: the helper does it all, and the answers are the same as PDFium's own."""
    path = figure(tmp_path)
    code = (
        "import sys; sys.path.insert(0, sys.argv[1]); from prose import pdf\n"
        "data = open(sys.argv[2], 'rb').read()\n"
        "for src in (sys.argv[2], data):\n"
        "    assert pdf.page_count(src) == 2 and len(pdf.sizes(src)) == 2\n"
        "    assert pdf.render_png(src, 2, scale=0.5).startswith(b'\\x89PNG')\n"
        "    assert 'page 2' in pdf.text_bounded(src, {2: (0, 0, 400, 400)})[2]\n"
        "assert abs(pdf.render_pil(sys.argv[2], 1).size[0] - 340) <= 1\n"
        "import os; assert pdf.helper_pid() not in (None, os.getpid())\n"
        "print('PYPDFIUM2', 'pypdfium2' in sys.modules)\n")
    run = subprocess.run([sys.executable, "-c", code, ROOT, path], capture_output=True, text=True, timeout=120)
    assert run.returncode == 0, run.stderr[-2000:]
    assert "PYPDFIUM2 False" in run.stdout


def test_same_answers_as_pdfium_in_prose(tmp_path, pdf):
    """The helper's answers equal prose/pdfengine.py's run in this process (pictures to the pixel)."""
    from prose import pdfengine
    path = figure(tmp_path)
    with open(path, "rb") as fh:
        data = fh.read()
    for src in (path, data):
        assert pdf.sizes(src) == pdfengine.sizes(src)
        assert pdf.page_size(src, 2) == pdfengine.page_size(src, 2)
        assert pdf.metadata(src) == pdfengine.metadata(src)
        assert pdf.text_bounded(src, {1: (0, 0, 400, 400)}) == pdfengine.text_bounded(src, {1: (0, 0, 400, 400)})
        assert pdf.chars(src, 1) == [tuple(c) for c in pdfengine.chars(src, 1)]
        a = pdf.render_pil(src, 1, scale=1.5, crop=(5, 5, 5, 5))
        b = pdfengine.render_pil(src, 1, scale=1.5, crop=(5, 5, 5, 5))
        assert a.mode == b.mode == "RGB" and a.size == b.size and a.tobytes() == b.tobytes()


def test_the_pages_are_sent_once(tmp_path, pdf):
    """The typeset document (bytes) goes to the helper once and is kept there: the next pages of it
    send only its key; a helper that let it go asks for it again."""
    path = figure(tmp_path, pages=3)
    with open(path, "rb") as fh:
        data = fh.read()
    for p in (1, 2, 3):
        assert pdf.render_png(data, p, scale=0.5).startswith(b"\x89PNG")
    assert len(pdf.HELPER.sent) == 1
    pdf.HELPER.sent.clear()   # (as if it had been let go meanwhile: the helper asks, and gets it)
    others = [figure(tmp_path, f"other{k}") for k in range(5)]
    for o in others:
        with open(o, "rb") as fh:
            pdf.page_count(fh.read())
    pdf.HELPER.sent.add(pdf._doc_key(data))   # (prose thinks it's there; the helper has dropped it)
    assert pdf.page_count(data) == 3


def test_a_helper_killed_mid_request(tmp_path, pdf, monkeypatch, capfd):
    """SIGKILL to the helper while it draws: prose keeps running, a new helper answers that request,
    and the next request is served."""
    path = figure(tmp_path)
    assert pdf.page_count(path) == 2
    first = pdf.helper_pid()
    pdf.HELPER.stop()
    monkeypatch.setenv("PROSE_PDF_TEST_DELAY", "1.0")   # (each answer waits a second: time to kill it)
    got = {}

    def draw():
        got["png"] = pdf.render_png(path, 1, scale=1.0)
    t = threading.Thread(target=draw)
    t.start()
    deadline = time.time() + 20
    while pdf.helper_pid() is None and time.time() < deadline:
        time.sleep(0.02)
    victim = pdf.helper_pid()
    time.sleep(0.3)   # (the request is with it now)
    os.kill(victim, getattr(signal, "SIGKILL", signal.SIGTERM))   # (Windows: SIGTERM ends it as TerminateProcess)
    t.join(30)
    assert not t.is_alive() and got["png"].startswith(b"\x89PNG")
    assert pdf.helper_pid() not in (None, victim, first)
    monkeypatch.setenv("PROSE_PDF_TEST_DELAY", "0")
    pdf.HELPER.stop()
    assert pdf.page_count(path) == 2   # (the next request: served)
    assert "stopped while reading" in capfd.readouterr().err


def test_a_pdf_that_stops_the_helper(tmp_path, pdf, monkeypatch, capfd):
    """A PDF that stops the helper every time (as one that makes PDFium crash would): asked twice,
    then PdfError, and set aside (no third helper for it); other PDFs are served meanwhile; once the
    file changes it's tried again."""
    bad = figure(tmp_path, "crashes")
    good = figure(tmp_path, "fine")
    monkeypatch.setenv("PROSE_PDF_TEST_CRASH", "crashes")
    with pytest.raises(pdf.PdfError, match="stopped the PDF reader twice"):
        pdf.render_png(bad, 1)
    assert pdf.page_count(good) == 2
    starts = pdf.HELPER.starts
    with pytest.raises(pdf.PdfError, match="set aside"):
        pdf.page_count(bad)
    assert pdf.HELPER.starts == starts and pdf.page_count(good) == 2
    monkeypatch.setenv("PROSE_PDF_TEST_CRASH", "")
    pdf.HELPER.stop()
    os.utime(bad, (time.time() + 5, time.time() + 5))   # (a new copy of the file)
    assert pdf.page_count(bad) == 2
    assert "stopped while reading “crashes.pdf”" in capfd.readouterr().err


def test_a_hung_helper(tmp_path, pdf, monkeypatch):
    """A request with no answer in PROSE_PDF_TIMEOUT seconds: the helper is stopped, the request
    fails with PdfError, and the next request gets a new helper. (The helper here would answer only
    after an hour, so the answer comes from the timeout or not at all. No stopwatch: starting a helper
    alone took four seconds on a busy Mac, 22 Dec 2026.)"""
    path = figure(tmp_path, "slow")
    other = figure(tmp_path, "quick")
    monkeypatch.setattr(pdf, "TIMEOUT", 1.0)
    monkeypatch.setenv("PROSE_PDF_TEST_DELAY", "3600")
    got, helpers, start = {}, [], pdf.HELPER._start
    up = threading.Event()

    def started():
        start()
        helpers.append(pdf.HELPER.proc)
        up.set()
    monkeypatch.setattr(pdf.HELPER, "_start", started)

    def ask():
        try:
            got["answer"] = pdf.page_count(path)
        except Exception as exc:   # noqa: BLE001
            got["error"] = exc
    t = threading.Thread(target=ask, daemon=True)
    t.start()
    assert up.wait(60), got   # (however long it takes to start)
    t.join(45)   # (its second, and room for any machine; less than the 60 s it would be if the setting were ignored)
    assert not t.is_alive(), "the request still waits for a helper that hangs"
    assert isinstance(got.get("error"), pdf.PdfError) and "took too long" in str(got["error"]), got
    assert helpers[0].poll() is not None and pdf.helper_pid() is None   # (the helper stopped, not only given up on)
    assert len(helpers) == 1   # (nor asked again: it would hang again)
    monkeypatch.setenv("PROSE_PDF_TEST_DELAY", "0")
    assert pdf.page_count(other) == 2
    assert len(helpers) == 2 and pdf.helper_pid() == helpers[1].pid   # (a new one)


def test_errors_come_back_as_before(tmp_path, pdf):
    """What the helper can't do comes back as the same errors as before: PdfError for a damaged PDF
    or a page past the end, FileNotFoundError for a missing file; the helper keeps running."""
    bad = tmp_path / "bad.pdf"
    bad.write_bytes(b"%PDF-1.7\nnot really a PDF")
    path = figure(tmp_path)
    with pytest.raises(pdf.PdfError, match="couldn't be read as a PDF"):
        pdf.page_count(str(bad))
    pid = pdf.helper_pid()
    with pytest.raises(pdf.PdfError, match="no page 3"):
        pdf.render_pil(path, 3)
    with pytest.raises(FileNotFoundError):
        pdf.sizes(str(tmp_path / "missing.pdf"))
    assert pdf.helper_pid() == pid


def test_no_helper_means_pdfium_in_prose(tmp_path, pdf, monkeypatch):
    """When no helper can be started: the first request fails, after the second PDFium runs in
    prose as before Stage 3 (with W1's lock and guard)."""
    path = figure(tmp_path)
    monkeypatch.setattr(sys, "executable", str(tmp_path / "no-python-here"))
    with pytest.raises(pdf.PdfError, match="couldn't be started"):
        pdf.page_count(path)
    assert pdf.page_count(path) == 2 and pdf._INPROCESS and pdf.helper_pid() is None
    assert pdf.render_png(path, 1).startswith(b"\x89PNG")


def test_annotated_pdf_read_in_the_helper(tmp_path, pdf):
    """Review ▸ Annotated PDF… reads the notes in the helper (prose.pdfnotes.scan) and gets the same
    notes; the self-test's annotating runs there too."""
    from test_pdfnotes import annotated

    from prose import pdfnotes
    src = annotated(tmp_path)
    got = pdfnotes.read(src, str(tmp_path / "assets"), read_handwriting=False)
    assert pdf.helper_pid() is not None
    kinds = sorted(n["kind"] for n in got["notes"])
    assert "delete" in kinds and "comment" in kinds and "drawing" in kinds
