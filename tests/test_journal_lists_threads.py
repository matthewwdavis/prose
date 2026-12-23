"""The journal lists read while a journal comes: a download that was stopped goes on a little in its own
thread, and Download All Journals, a render or another window reads the lists meanwhile. It said
"Couldn't get the journals: dictionary changed size during iteration", and a journal of your own was
missing for a moment (its document would have been laid out in Nature's). Each test runs prose with
only the starter set, in a Python and folders of its own; the library is a folder."""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROUNDS = int(os.environ.get("PROSE_TEST_ROUNDS", "40"))

SETUP = """
import json, os, sys, threading, traceback
from prose import exporting, journallibrary, journals, myjournals
from prose._labapp import fakelibrary, journalfile
FOLDER = sys.argv[1]
def built(ident):
    with open(os.path.join(journalfile.BUILTIN_DIR, ident + ".json"), encoding="utf-8") as fh:
        return json.load(fh)
LIBRARY = os.path.join(FOLDER, "library")
fakelibrary.make(LIBRARY, [built("genetics"), fakelibrary.TREE_GENETICS])
myjournals.save({"name": "Lab Notes Journal", "depth_mm": 200, "types": [{"name": "single", "width_mm": 80}], "note": "", "source": ""})
journals.refresh_user()
OWN = "my_lab_notes_journal"
assert journals.journal(OWN)["key"] == OWN and "genetics" not in journals.JOURNALS
def forget():
    kept = os.path.join(journallibrary.cache(), "journals")
    for name in os.listdir(kept) if os.path.isdir(kept) else []:
        os.remove(os.path.join(kept, name))
    journals.refresh_user()
"""


def _run(tmp_path, code, *args):
    env = {**{k: v for k, v in os.environ.items() if not k.startswith(("PROSE_", "LABAPP_"))}, "PYTHONPATH": ROOT, "PYTHONUTF8": "1",
           "PROSE_HOME": str(tmp_path / "home"), "PROSE_CACHE": str(tmp_path / "cache"), "PROSE_KEYSTORE": "file", "LABAPP_CORE_ONLY": "1",
           "LABAPP_JOURNALS": str(tmp_path / "journals.json")}
    done = subprocess.run([sys.executable, "-c", SETUP + code, str(tmp_path), *args], env=env, cwd=str(tmp_path), capture_output=True, text=True, encoding="utf-8", timeout=900)
    assert done.returncode == 0, done.stderr[-3000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_a_list_being_read_does_not_change_when_a_journal_comes(tmp_path):
    got = _run(tmp_path, """
names = ("JOURNALS", "HOUSE", "SETUP", "LIMITS", "FILES", "STRUCTURE", "MANUSCRIPT_FONT", "MOSAIC", "STATEMENTS")
reading = {n: iter(getattr(journals, n).items()) for n in names}
first = {n: [next(i)[0]] for n, i in reading.items()}
before = {n: list(getattr(journals, n)) for n in names}
assert "heading" not in exporting.word_layouts().get("genetics", {})
journallibrary.use(LIBRARY, "genetics")
journallibrary.use(LIBRARY, "tree_genetics_genomes")
same = [n for n in names if first[n] + [k for k, _ in reading[n]] == before[n]]
now = [n for n in names if "genetics" in getattr(journals, n)]
print(json.dumps([sorted(same), now, "tree_genetics_genomes" in journals.JOURNALS and "tree_genetics_genomes" in journals.HOUSE,
                  "genetics" in exporting.word_layouts(), list(journals.JOURNALS)]))
""")
    same, now, library, layout, order = got
    assert len(same) == 9 and {"JOURNALS", "SETUP", "FILES"} <= set(now) and library and layout
    # (in the lists' order, as they'd be had prose just started: a journal that comes isn't put at the end)
    assert order.index("genetics") < order.index("biorxiv_house") < order.index("my_lab_notes_journal") < order.index("general")


def test_a_journal_that_stays_is_never_missing_while_the_lists_are_read_again(tmp_path):
    seen = _run(tmp_path, """
seen = []
def watched(fn):
    def look(*args, **kw):
        seen.append([journals.journal(OWN)["key"], OWN in journals.HOUSE, "nature" in journals.SETUP])
        out = fn(*args, **kw)
        seen.append([journals.journal(OWN)["key"], OWN in journals.HOUSE, "nature" in journals.SETUP])
        return out
    return look
for name in ("_user_house", "_build_house", "_build", "_own_limits", "_tables"):
    setattr(journals, name, watched(getattr(journals, name)))
journallibrary.use(LIBRARY, "genetics")
journals.refresh_user()
print(json.dumps(seen))
""")
    assert len(seen) > 20 and all(s == ["my_lab_notes_journal", True, True] for s in seen)


def test_download_all_right_after_a_stopped_download(tmp_path):
    """The stopped one still taking Genetics in, the lists read as the window reads them, and Download
    All: many times over."""
    wrong = _run(tmp_path, """
wrong = []
def guarded(fn):
    def run():
        try:
            fn()
        except Exception:
            wrong.append(traceback.format_exc()[-600:])
    return run
def stopped():
    journallibrary.get(LIBRARY, ["genetics"])
    journals.lists()
def everything():
    journallibrary.get(LIBRARY, None)
    journals.lists()
def window():
    got = journals.lists(refresh=True)
    if ("genetics" in got["journals"]) == any(j["key"] == "genetics" for j in got["away"]):
        wrong.append("Genetics in both lists or in neither")
    journals.placeholders()
    exporting.word_layouts()
    journallibrary.find(LIBRARY, "genetics")
for _ in range(int(sys.argv[2])):
    forget()
    # (the order it went wrong in: Cancel, which reads the lists as the download goes on; then Download All)
    first = threading.Thread(target=guarded(stopped))
    first.start()
    guarded(lambda: journals.lists(refresh=True))()
    second = threading.Thread(target=guarded(everything))
    second.start()
    first.join()
    second.join()
    window()
    if "genetics" not in journals.JOURNALS:
        wrong.append("Genetics didn't come")
print(json.dumps(wrong))
""", str(ROUNDS))
    assert not wrong, f"{len(wrong)} in {ROUNDS} rounds: {wrong[0]}"
