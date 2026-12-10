"""A document closed (or switched away from: File ▸ New and Open replace the document in a window)
while its pages are being typeset, or just after the editor asked for them: the render finishes
before the document's folder goes, a render asked for after it answers {"closed": True}, and
nothing fails (the self-test showed "render failed: … main.typ: No such file or directory" when it
switched documents quickly, and the editor then showed "Pages not updated" over the next
document)."""
import os
import threading
import time

import pytest

from test_refs_new_page import document, editor_json


@pytest.fixture()
def api(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    monkeypatch.setenv("PROSE_CACHE", str(tmp_path / "cache"))
    import importlib

    import prose.app.api
    import prose.constants
    import prose.recovery
    import prose.versions
    import prose.workspace
    for m in (prose.constants, prose.workspace, prose.recovery, prose.versions, prose.app.api):
        importlib.reload(m)
    a = prose.app.api.Api()
    yield a
    for w in list(a.workspaces.values()):
        w.close()


def test_closed_while_typesetting(api, monkeypatch):
    doc_id = api.new_document()["docId"]
    ws = api.workspace(doc_id)
    folder = ws.dir
    ej = editor_json(document("Short."))
    r = ws.renderer
    real = r.typst_source
    started = threading.Event()

    def slow(*a, **k):   # (the source made slowly: the close comes while the render is under way)
        started.set()
        time.sleep(0.6)
        return real(*a, **k)
    monkeypatch.setattr(r, "typst_source", slow)
    got: dict = {}

    def run():
        try:
            got["res"] = api.render(doc_id, ej["pandoc"], ej["blocks"], {"journal": "general"}, [])
        except Exception as exc:   # noqa: BLE001 (what the test is for)
            got["exc"] = exc
    t = threading.Thread(target=run)
    t.start()
    assert started.wait(10)
    api.close_document(doc_id)   # (waits for the render under way, then the folder goes)
    t.join(30)
    assert "exc" not in got, got.get("exc")
    assert "error" not in got["res"] and got["res"].get("pages"), got["res"]
    assert not os.path.exists(folder)
    # A render asked for after the close: nothing to do, no error
    assert api.render(doc_id, ej["pandoc"], ej["blocks"], {"journal": "general"}, []) == {"closed": True}
    assert r.render(ej["pandoc"], ej["blocks"], {"journal": "general"}, []) == {"closed": True}
