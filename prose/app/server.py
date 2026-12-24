"""Local HTTP server for the editor: its files, figure previews, pictures of the typeset pages,
and its calls into Python (JSON over POST), on 127.0.0.1 only. Every URL carries a random token
so other programs on the machine can't read through it (as in mosaic).
"""
from __future__ import annotations

import os
import sys
import threading

from .._labapp import server as _shared
from .. import live
from ..pdf import PdfError

_UNREADABLE: set = set()   # (figures already said in the log as unreadable)
UI_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "ui")


class Handler(_shared.Handler):
    """The server itself (the token, the editor's files, the calls) is the shared library's
    (_labapp/server.py); this adds what is prose's: figure previews, pictures of the pages, and the
    theme's colours written into the page."""
    server_version = "prose"
    ui_dir = UI_DIR
    hidden = ("workspace",)

    def error_text(self, exc: Exception) -> str:
        return str(exc) or type(exc).__name__

    def ui_body(self, path: str, body: bytes) -> bytes:
        if path == os.path.join(UI_DIR, "index.html"):
            # The chosen theme's colours, there from the first paint (no flash of another theme: themes.py)
            body = body.replace(b'<style id="theme-vars"></style>',
                                f'<style id="theme-vars">{self.server.api.theme_css()}</style>'.encode("utf-8"))
        return body

    def ui_file(self, rel: str) -> str:
        if rel == "js/editor.js" and self.server.testing and os.path.isfile(os.path.join(UI_DIR, "js", "editor-selftest.js")):
            return "js/editor-selftest.js"   # (the editor with its self-test beside it: build.mjs)
        return rel

    def get(self, rest: str, query: dict) -> bool:
        if rest == "live/relaysocket.js":
            # (writing together: the one script that may reach the relay in Settings, and only it: live.py policy)
            with open(os.path.join(UI_DIR, "js", "relaysocket.js"), "rb") as fh:
                return self.send(200, fh.read(), "text/javascript; charset=utf-8", headers={"Content-Security-Policy": live.policy(self.server.api.prefs_get())})
        if rest.startswith("asset/"):
            # A figure's preview: asset/<document>/<sha.ext>?page=1&scale=2
            _, doc_id, name = rest.split("/", 2)
            ws = self.server.api.workspace(doc_id)
            page = int(query.get("page", ["1"])[0])
            scale = min(max(float(query.get("scale", ["2"])[0]), 0.25), 8.0)
            try:
                path, ctype = ws.preview(name, page, scale)
            except PdfError as exc:   # (a figure file PDFium can't read: said once in the log, shown as missing)
                if name not in _UNREADABLE:
                    _UNREADABLE.add(name)
                    print(f"figure preview: {exc}", file=sys.stderr, flush=True)
                return self.send(404, b"unreadable figure", "text/plain")
            with open(path, "rb") as fh:
                return self.send(200, fh.read(), ctype, cache=True)
        if rest.startswith("page/"):
            # A typeset page: page/<document>/<rev>/<index>.png?scale=1.5
            _, doc_id, rev, index = rest.split("/", 3)
            ws = self.server.api.workspace(doc_id)
            scale = min(max(float(query.get("scale", ["1"])[0]), 0.1), 8.0)
            data = ws.renderer.page_png(int(rev), int(index.split(".")[0]), scale) if ws.renderer else None
            if data is None:
                return self.send(404, b"no such page", "text/plain")
            return self.send(200, data, "image/png")
        return False


class AppServer(_shared.AppServer):
    def __init__(self, api, port: int = 0):
        # The self-test's helpers (selftest_*, which write files where they're told) answer only
        # during the self-test (PROSE_SMOKE=1)
        super().__init__(api, Handler, port, testing=bool(os.environ.get("PROSE_SMOKE")))


def start_server(api, port: int = 0) -> AppServer:
    srv = AppServer(api, port)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv
