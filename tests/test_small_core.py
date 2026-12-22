"""prose's download holds the starter set of journals (Nature, Science, Cell, PNAS, bioRxiv, with General, the
cover letter and the dissertation); the other built-in ones are fetched from the public library the
first time they're chosen (prose/journallibrary.py, labapp's journallibrary.py). Nobody loses one:
an update keeps those the installed prose had (packaging/keep_journals.py), and a document takes its
own along (docfile.py).

Each test runs a real download: this folder made into a release's ZIP and unpacked, in a Python of
its own that can reach nothing but this computer. The library is a stand-in at 127.0.0.1."""
import http.server
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILT = os.path.join(ROOT, "prose", "_labapp", "builtin_journals")
STARTER = ["nature", "cell", "science", "pnas", "biorxiv_house"]
ALWAYS = [*STARTER, "cover_letter", "ucdavis_dissertation", "general"]
sys.path.insert(0, ROOT)

from prose._labapp import fakelibrary, release  # noqa: E402

with open(os.path.join(BUILT, "index.json"), encoding="utf-8") as _fh:
    LEFT_OUT = [j["id"] for j in json.load(_fh)["journals"] if not j.get("core")]

# (nothing but 127.0.0.1: any other address is an error that a test sees, not a request)
OFFLINE = """
import socket, sys
_connect = socket.socket.connect
def _only_here(self, address):
    if isinstance(address, tuple) and address[0] not in ("127.0.0.1", "::1"):
        raise OSError(f"no connection ({address[0]})")
    return _connect(self, address)
socket.socket.connect = _only_here
_look = socket.getaddrinfo
socket.getaddrinfo = lambda host, *a, **k: _look(host, *a, **k) if host in ("127.0.0.1", "localhost", None) else (_ for _ in ()).throw(socket.gaierror(f"no connection ({host})"))
import json, os
"""


def _journal(ident):
    with open(os.path.join(BUILT, ident + ".json"), encoding="utf-8") as fh:
        return json.load(fh)


@pytest.fixture(scope="module")
def download(tmp_path_factory):
    """The folder a release's ZIP unpacks to."""
    tmp = tmp_path_factory.mktemp("download")
    release.setup("prose", ROOT, updater=None)
    with pytest.MonkeyPatch.context() as m:   # (the editor's packages, thousands of files git hasn't got: not in a real one)
        m.setattr(release, "SKIP", {*release.SKIP, "node_modules"})
        release.zip_tree(ROOT, "9.9.9", str(tmp / "prose.zip"))
    with zipfile.ZipFile(tmp / "prose.zip") as z:
        z.extractall(tmp)
    return str(tmp / "prose-9.9.9")


class Computer:
    """One computer: a home of its own (settings, cache, documents), and what runs on it."""

    def __init__(self, tree, home):
        self.tree, self.home = str(tree), str(home)
        os.makedirs(self.home, exist_ok=True)
        self.library = None

    def env(self, **more):
        env = {k: v for k, v in os.environ.items() if not k.startswith(("PROSE_", "LABAPP_")) and k != "PYTHONPATH"}
        env.update({"PROSE_HOME": os.path.join(self.home, "settings"), "PROSE_CACHE": os.path.join(self.home, "cache"), "PYTHONPATH": self.tree,
                    "PYTHONIOENCODING": "utf-8", "PYTHONDONTWRITEBYTECODE": "1", "LABAPP_GH": os.path.join(self.home, "no-gh"),
                    "LABAPP_JOURNALS": os.path.join(self.home, "settings", "journals.json"),
                    "PROSE_WORD_FIGURES": "pages", "PROSE_KEYSTORE": "file", **({"LABAPP_GITHUB_RAW": self.library} if self.library else {}), **more})
        return env

    def run(self, code, **values):
        """The code's `out`, run by this computer's prose."""
        head = OFFLINE + "".join(f"{k} = json.loads({json.dumps(json.dumps(v))})\n" for k, v in values.items())
        done = subprocess.run([sys.executable, "-c", head + code + "\nprint('\\n=OUT=' + json.dumps(out))"], env=self.env(),
                              capture_output=True, text=True, encoding="utf-8", cwd=self.home)
        assert done.returncode == 0, done.stderr[-3000:] + done.stdout[-500:]
        return json.loads(done.stdout.split("=OUT=")[-1])

    def cached(self):
        folder = os.path.join(self.home, "settings", "library", "journals")
        return sorted(os.listdir(folder)) if os.path.isdir(folder) else []


@pytest.fixture
def computer(download, tmp_path):
    return lambda name="computer", tree=download: Computer(tree, tmp_path / name)


@pytest.fixture
def github(tmp_path):
    """A stand-in for raw.githubusercontent.com with the public library, and the requests it got."""
    root = tmp_path / "raw"
    fakelibrary.make(root / "matthewwdavis" / "prose-journals" / "main", [_journal(i) for i in LEFT_OUT] + [fakelibrary.TREE_GENETICS])
    seen = []

    class Handler(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=str(root), **k)

        def do_GET(self):
            seen.append((self.path, dict(self.headers)))
            super().do_GET()

        def log_message(self, *a):
            pass
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    server.address = f"http://127.0.0.1:{server.server_address[1]}"
    server.seen = seen
    server.folder = str(root / "matthewwdavis" / "prose-journals" / "main")
    yield server
    server.shutdown()
    server.server_close()


SAVE = """
from prose import docfile, pandoc_io, journals
text = "---\\ntitle: A short paper\\n---\\n\\n# Introduction\\n\\nThe plants were grown in pots.\\n"
docfile.save(path, text, {}, [], {"journal": journal, "submission": False, **more}, os.path.dirname(path), [], pandoc_io.md_to_json(text))
import zipfile
with zipfile.ZipFile(path) as z:
    out = [n for n in z.namelist() if n.startswith("journals/")]
"""

OPEN_TYPESET_EXPORT = """
import prose.workspace
from prose import exporting, journals
from prose.app import api
from prose.render import Renderer
a = api.Api()
away = [j["key"] for j in journals.away()]
got = a.open_document(path)
key = got["settings"]["journal"]
ws = a._ws(got["docId"]) if hasattr(a, "_ws") else prose.workspace.Workspace()
ws.renderer = getattr(ws, "renderer", None) or Renderer(ws)
j = journals.journal(key)
settings = {"journal": key, "cites": True}
folder = os.path.dirname(path)
pdf = exporting.export_pdf(ws, json.loads(json.dumps(got["pandoc"])), settings, got["references"], os.path.join(folder, "m.pdf"))
exporting.export_docx(ws, json.loads(json.dumps(got["pandoc"])), settings, got["references"], os.path.join(folder, "m.docx"))
from prose.templatefiles import TemplateFilesNeeded
try:
    exporting.export_latex(ws, json.loads(json.dumps(got["pandoc"])), settings, got["references"], os.path.join(folder, "m.zip"), build_pdf=False)
    latex = True
except TemplateFilesNeeded:   # (Wiley's own class, which no copy of prose has had: publisher's files, got on their own)
    latex = False
out = {"away": away, "key": key, "journal": j["key"], "name": j["name"], "listed": key in (got.get("journals") or {}), "opened with": sorted(got.get("journals") or {}),
       "made": {n: os.path.getsize(os.path.join(folder, n)) for n in ("m.pdf", "m.docx", *(["m.zip"] if latex else []))}}
"""


def test_the_download_holds_the_starter_set(download):
    files = sorted(f[:-5] for f in os.listdir(os.path.join(download, "prose", "_labapp", "builtin_journals")) if f.endswith(".json") and f not in ("index.json", "library_index.json"))
    assert files == sorted(ALWAYS) and len(LEFT_OUT) == 12
    # The others' LaTeX and reference styles stay in it: only their facts are fetched
    for ident in LEFT_OUT:
        assert os.path.isfile(os.path.join(download, "prose", "templates", ident, "template.json")), ident
        assert os.path.isfile(os.path.join(download, "prose", "templates", "csl", ident + ".csl")), ident


def test_git_archive_leaves_out_the_same(tmp_path):
    """What tools/release.py publishes is git archive's ZIP (test_the_download… is zip_tree's)."""
    if not shutil.which("git") or not os.path.exists(os.path.join(ROOT, ".git")):
        pytest.skip("not in a git checkout")
    out = subprocess.run(["git", "archive", "--worktree-attributes", "--format=zip", "-o", str(tmp_path / "a.zip"), "HEAD"], cwd=ROOT, capture_output=True, text=True)
    if out.returncode:
        pytest.skip(out.stderr)
    with zipfile.ZipFile(tmp_path / "a.zip") as z:
        names = {os.path.basename(n)[:-5] for n in z.namelist() if n.startswith("prose/_labapp/builtin_journals/")}
    assert not names & set(LEFT_OUT) and set(ALWAYS) <= names


def test_the_lines_and_the_templates_are_as_small_core_writes_them():
    done = subprocess.run([sys.executable, os.path.join(ROOT, "tools", "small_core.py"), "--check"], capture_output=True, text=True)
    assert done.returncode == 0, f"run tools/small_core.py: {done.stdout}"


def test_a_new_computer_lists_every_journal_and_marks_those_not_here(computer):
    got = computer().run("""
from prose import journals
a = journals.away()
out = {"here": list(journals.JOURNALS), "away": a, "public": len(journals.public())}
""")
    assert sorted(got["here"]) == sorted(ALWAYS)
    away = {j["key"]: j for j in got["away"]}
    assert set(LEFT_OUT) <= set(away) and away["new_phytologist"]["name"] == "New Phytologist"
    assert all(j["name"] and j["publisher"] for j in got["away"])


@pytest.mark.parametrize("journal", ["new_phytologist", "genetics", "ucdavis_dissertation", "pnas"])
def test_a_document_opens_typesets_and_exports_on_a_computer_that_never_fetched_its_journal_offline(computer, tmp_path, journal):
    """Written with every journal (a checkout), carried to a new computer with no connection."""
    path = str(tmp_path / "paper.prose")
    carried = computer("writer", ROOT).run(SAVE, path=path, journal=journal, more={})
    assert [re.sub(r"@.*", "", n) for n in carried] == ([f"journals/{journal}"] if journal in LEFT_OUT else [])
    reader = computer("reader")
    got = reader.run(OPEN_TYPESET_EXPORT, path=path)
    assert (journal in got["away"]) == (journal in LEFT_OUT)   # (it wasn't there before)
    assert got["key"] == got["journal"] == journal
    assert got["listed"] == (journal in LEFT_OUT)   # (the editor is given the lists with it in)
    assert all(size > 1000 for size in got["made"].values())
    # Kept apart from the journals fetched from the library, and passed on when it's saved again
    assert reader.cached() == []
    again = reader.run(SAVE, path=str(tmp_path / "reader" / "again.prose"), journal=journal, more={})
    assert again == carried


def test_a_document_takes_the_journals_of_its_versions_too(computer, tmp_path):
    more = {"versions": {"all": "nature", "shown": None, "list": [{"name": "Paper", "journal": "plant_cell"}, {"name": "Thesis", "journal": "ucdavis_dissertation"}]},
            "forJournal": "g3"}
    path = str(tmp_path / "v.prose")
    assert [re.sub(r"@.*", "", n) for n in computer("writer", ROOT).run(SAVE, path=path, journal="nature", more=more)] == ["journals/g3", "journals/plant_cell"]
    assert computer("reader").run("""
from prose import docfile, journals
got = docfile.load(path, os.path.dirname(path))
out = [sorted(got["journals"]), [k in journals.JOURNALS for k in ("g3", "plant_cell", "genetics")]]
""", path=path) == [["g3", "plant_cell"], [True, True, False]]


def test_a_co_authors_copy_brings_its_versions_journals_to_combine(computer, tmp_path):
    """Review ▸ Combine adds a co-author's Layout version, with its journal, to this document: a journal
    this computer didn't have is listed for the editor at once, not after prose is started again."""
    more = {"versions": {"all": "nature", "shown": None, "list": [{"name": "Paper", "journal": "plant_cell"}]}}
    path = str(tmp_path / "nora.prose")
    computer("writer", ROOT).run(SAVE, path=path, journal="nature", more=more)
    read = """
from prose.app import api
a = api.Api()
got = a.combine_read(a.new_document()["docId"], path, [])
out = [got["versions"]["list"][0]["journal"], "plant_cell" in (got.get("journals") or {}), "journals" in got]
"""
    assert computer("reader").run(read, path=path) == ["plant_cell", True, True]
    assert computer("other", ROOT).run(read, path=path) == ["plant_cell", False, False]   # (there already: nothing to say)


def test_a_document_without_its_journal_keeps_it_and_gets_it_later(computer, tmp_path, github):
    """One an older prose saved (nothing in it but the journal's name), opened offline for the first
    time on a new computer: it stays that journal's, whatever is saved meanwhile, and is set in it
    once there's a connection."""
    path = str(tmp_path / "old.prose")
    computer("writer", ROOT).run(SAVE, path=path, journal="genetics", more={})
    bare = str(tmp_path / "bare.prose")
    with zipfile.ZipFile(path) as z, zipfile.ZipFile(bare, "w") as w:
        for n in z.namelist():
            if not n.startswith("journals/"):
                w.writestr(n, z.read(n))
    reader = computer("reader")
    got = reader.run("""
from prose.app import api
a = api.Api()
d = a.open_document(path)
wait = a.document_journal("genetics", None)
# saved as the editor has it meanwhile (General's pages, the journal it waits for)
from prose import docfile
docfile.save(path, "The plants.", {}, [], {**d["settings"], "journal": "general", "journalWanted": "genetics"}, os.path.dirname(path), [], d["pandoc"])
out = [d["settings"]["journal"], wait["key"], wait["missing"], docfile.load(path, os.path.dirname(path))["settings"]["journal"]]
""", path=bare)
    assert got[0] == "genetics" and got[1] is None and "Genetics isn't on this computer yet" in got[2] and got[3] == "genetics"
    reader.library = github.address
    now = reader.run("""
from prose.app import api
w = api.Api().document_journal("genetics", None)
out = [w["key"], "genetics" in w["journals"], w["missing"]]
""")
    assert now == ["genetics", True, None]


def test_a_document_saved_over_keeps_a_journal_this_computer_cannot_use(computer, tmp_path):
    path = str(tmp_path / "newer.prose")
    computer("writer", ROOT).run(SAVE, path=path, journal="genetics", more={})
    with zipfile.ZipFile(path) as z:
        parts = {n: z.read(n) for n in z.namelist()}
    name = next(n for n in parts if n.startswith("journals/"))
    newer = json.dumps({**json.loads(parts.pop(name)), "format": 99}).encode()
    with zipfile.ZipFile(path, "w") as w:
        for n, data in {**parts, "journals/genetics@3.0.0.json": newer}.items():
            w.writestr(n, data)
    kept = computer("reader").run("""
from prose import docfile
import zipfile
d = docfile.load(path, os.path.dirname(path))
docfile.save(path, "The plants.", {}, [], {**d["settings"], "journal": "general", "journalWanted": "genetics"}, os.path.dirname(path), [], d["pandoc"])
with zipfile.ZipFile(path) as z:
    out = [d["journals"], {n: z.read(n).decode() for n in z.namelist() if n.startswith("journals/")}]
""", path=path)
    assert kept == [[], {"journals/genetics@3.0.0.json": newer.decode()}]


def _installed(tmp_path, tree):
    """A Python environment's site-packages with a prose in it, as pip leaves one."""
    site = tmp_path / "env" / "site-packages"
    shutil.copytree(os.path.join(tree, "prose"), site / "prose", ignore=shutil.ignore_patterns("__pycache__", "harper"))
    return str(site)


def _keep(download, site, env):
    """packaging/keep_journals.py as the installers run it (-I), with that environment's packages."""
    code = f"import sys, runpy; sys.path.append({site!r}); sys.argv = ['keep_journals.py']; runpy.run_path({os.path.join(download, 'packaging', 'keep_journals.py')!r}, run_name='__main__')"
    return subprocess.run([sys.executable, "-I", "-c", code], env=env, capture_output=True, text=True, encoding="utf-8", cwd=download)


def test_an_update_keeps_every_journal_and_an_older_document_works_offline(computer, download, tmp_path):
    """The prose installed before had them all: updated to the smaller download, with no connection, every
    journal is still listed, and a document saved without its journal in it opens in it."""
    user = computer("user")
    # (this environment may have prose installed in place, from its folder: the one in `site` stands for
    # what an update replaces, so the check is of the script with that one found)
    site = _installed(tmp_path, ROOT)
    code = """
import importlib.util
where = os.path.join(site, "prose")
real = importlib.util.find_spec
importlib.util.find_spec = lambda name, *a: type("Spec", (), {"submodule_search_locations": [where]}) if name == "prose" else real(name, *a)
import runpy
try:
    runpy.run_path(os.path.join(tree, "packaging", "keep_journals.py"), run_name="__main__")
except SystemExit as done:
    out = done.code
"""
    assert user.run(code, site=site, tree=download) == 0
    assert [re.sub(r"@.*", "", n) for n in user.cached()] == sorted(LEFT_OUT)
    shutil.rmtree(site)   # (replaced)
    got = user.run("from prose import journals\nout = [sorted(journals.JOURNALS), [j['key'] for j in journals.away() if j['key'] in " + repr(LEFT_OUT) + "]]")
    assert got == [sorted([*ALWAYS, *LEFT_OUT]), []]
    path = str(tmp_path / "np.prose")
    computer("writer", ROOT).run(SAVE, path=path, journal="new_phytologist", more={})
    bare = str(tmp_path / "bare.prose")
    with zipfile.ZipFile(path) as z, zipfile.ZipFile(bare, "w") as w:
        for n in z.namelist():
            if not n.startswith("journals/"):
                w.writestr(n, z.read(n))
    made = user.run(OPEN_TYPESET_EXPORT, path=bare)
    assert made["away"] == ["tree_genetics_genomes"] or not set(made["away"]) & set(LEFT_OUT)
    assert made["key"] == "new_phytologist" and all(size > 1000 for size in made["made"].values())


def test_a_first_installation_has_nothing_to_keep_and_a_problem_never_stops_one(computer, download, tmp_path):
    env = computer("user").env()
    env.pop("PYTHONPATH")
    (tmp_path / "empty").mkdir()
    # -I and -S: a Python with no packages at all, as a new environment's without prose
    done = subprocess.run([sys.executable, "-I", "-S", os.path.join(download, "packaging", "keep_journals.py")], env=env, capture_output=True, text=True, cwd=download)
    assert (done.returncode, done.stdout) == (0, "")


def test_choosing_a_journal_fetches_it_once_and_asks_for_nothing_but_it(computer, github):
    user = computer("someone with a name")
    user.library = github.address
    code = """
import time
from prose.app import api
a = api.Api()
job = a.journals_get_start(idents)["job"]
seen = []
while True:
    st = a.export_status(job)
    seen.append(st["step"])
    if st["done"]:
        break
    time.sleep(0.02)
from prose import journals
from prose.exporting import export_pdf
r = st["result"]
out = {"error": st["error"], "used": r["used"], "failed": r["failed"], "listed": [u["key"] in r["journals"] for u in r["used"]],
       "away": [j["key"] for j in r["away"]], "steps": [s for s in seen if s]}
"""
    got = user.run(code, idents=["genetics"])
    assert got["error"] is None and got["used"] == [{"ident": "genetics", "key": "genetics", "name": "Genetics"}] and got["listed"] == [True]
    assert "genetics" not in got["away"] and "Getting Genetics" in got["steps"]
    assert user.cached() == [f"genetics@{_journal('genetics')['version']}.json"]
    base = "/matthewwdavis/prose-journals/main/"
    # (the file; the list too, and the file again, when the library has changed since this prose was made)
    asked = [p for p, _ in github.seen]
    assert base + "journals/genetics.json" in asked and set(asked) <= {base + "index.json", base + "journals/genetics.json"} and len(asked) <= 3
    for _path, headers in github.seen:   # (no name, address, document or sign-in goes with it)
        assert set(k.lower() for k in headers) <= {"accept-encoding", "host", "user-agent", "connection"}
        assert headers["User-Agent"] == "labapp-journal-library"
    # Chosen again, another day with no connection: the copy kept
    github.seen.clear()
    user.library = None
    assert user.run(code, idents=["genetics"])["listed"] == [True] and github.seen == []


def test_every_journal_can_be_downloaded_and_a_stopped_download_keeps_what_came(computer, github):
    user = computer()
    user.library = github.address
    got = user.run("""
from prose import exporting, journallibrary as lib, journals
class Stop(exporting.Progress):
    def begin(self, step, lo, hi):
        if len([1 for _ in lib._lib.cached_versions_all(lib.cache())]) >= 3:
            self.cancel()
        super().begin(step, lo, hi)
try:
    lib.get(lib.DEFAULT, None, Stop())
    stopped = False
except exporting.Cancelled:
    stopped = True
some = len(lib._lib.cached_versions_all(lib.cache()))
rest = lib.get(lib.DEFAULT, None, exporting.Progress())
out = [stopped, some, len(rest["used"]), rest["failed"], journals.away(), "tree_genetics_genomes" in journals.JOURNALS, len(journals.JOURNALS)]
""")
    assert got == [True, 3, 10, [], [], True, 21]


def test_with_no_connection_choosing_one_says_so_and_changes_nothing(computer):
    user = computer()
    user.library = "http://127.0.0.1:1"   # (nothing answers there)
    got = user.run("""
from prose import exporting, journallibrary as lib, journals
r = lib.get(lib.DEFAULT, ["genetics", "g3"], exporting.Progress())
out = [r["used"], r["offline"], [f["name"] for f in r["failed"]], "genetics" in journals.JOURNALS]
""")
    assert got == [[], True, ["Genetics"], False] and user.cached() == []


def test_a_file_that_is_not_the_one_listed_is_refused(computer, github):
    path = os.path.join(github.folder, "journals", "genetics.json")
    with open(path, "ab") as fh:
        fh.write(b"\n ")
    user = computer()
    user.library = github.address
    got = user.run("""
from prose import exporting, journallibrary as lib, journals
r = lib.get(lib.DEFAULT, ["genetics", "g3"], exporting.Progress())
out = [[u["key"] for u in r["used"]], [f["why"] for f in r["failed"]], "genetics" in journals.JOURNALS]
""")
    assert got[0] == ["g3"] and "checksum" in got[1][0] and got[2] is False


def test_latex_is_never_taken_from_a_fetched_file(computer, github):
    """A fetched journal's file may say what it likes about LaTeX: prose uses what it ships."""
    j = _journal("genetics")
    latex = {**j["latex"], "wrapper": "elsewhere.latex", "class": "evil"}
    fakelibrary.add(github.folder, {**j, "version": "1.9.0", "latex": latex})
    user = computer()
    user.library = github.address
    got = user.run("""
from prose import exporting, journallibrary as lib, journals
lib.get(lib.DEFAULT, ["genetics"], exporting.Progress())
out = [journals.FILES["genetics"]["version"], journals.template_spec("genetics"), journals.JOURNALS["genetics"]["csl"]]
""")
    ours = computer("checkout", ROOT).run("from prose import journals\nout = [0, journals.template_spec('genetics')]")
    assert got[0] == "1.9.0" and "elsewhere" not in json.dumps(got) and "evil" not in json.dumps(got)
    assert json.dumps(got[1]).replace(json.dumps(user.tree)[1:-1], "") == json.dumps(ours[1]).replace(json.dumps(ROOT)[1:-1], "")
    assert os.path.isfile(got[2])


def test_a_labs_own_library_need_not_hold_the_built_in_ones(computer, github, tmp_path):
    lab = fakelibrary.make(tmp_path / "lab")   # (Tree Genetics & Genomes only)
    user = computer()
    user.library = github.address
    got = user.run("""
from prose import exporting, journallibrary as lib, journals
r = lib.get(lab, ["genetics", "tree_genetics_genomes"], exporting.Progress())
out = [[u["key"] for u in r["used"]], r["failed"]]
""", lab=lab)
    assert got == [["genetics", "tree_genetics_genomes"], []]


def test_fetched_journals_do_exactly_what_the_built_in_ones_did(computer, github, tmp_path):
    """Every table, setting and rule of a journal once fetched, against the same journal in a checkout."""
    code = """
from prose import cslpatch, exporting, journallibrary as lib, journals
if fetch:
    lib.get(lib.DEFAULT, None, exporting.Progress())
def each(k):
    j = journals.JOURNALS[k]
    return {"public": journals.public()[k], "journal": j, "cover": journals.cover_letter(k), "house": journals.house_style(k), "supplement": journals.supplement_spec(k),
            "submission": journals.submission_rules(k), "statements": journals.statement_forms(k), "latex": journals.template_spec(k), "layout": exporting.layout_for(k),
            "typst": {str(s): dict(sorted(journals.typst_variables(k, s, None, running_head="S", look={}).items())) for s in (False, True)}, "csl": cslpatch.overrides().get(k)}
out = {k: each(k) for k in journals.JOURNALS if k != "tree_genetics_genomes"}
out["order"] = [k for k in journals.public() if k != "tree_genetics_genomes"]
"""
    user = computer()
    user.library = github.address
    new, old = user.run(code, fetch=True), computer("checkout", ROOT).run(code, fetch=False)
    plain = lambda got, c: json.dumps(got, sort_keys=True).replace(json.dumps(c.tree)[1:-1], "<TREE>").replace(json.dumps(c.home)[1:-1], "<HOME>")
    checkout = Computer(ROOT, tmp_path / "checkout")
    assert set(new) == set(old) and sorted(new.pop("order")) == sorted(old.pop("order"))
    for k in old:
        assert plain(new[k], user) == plain(old[k], checkout), k
