"""prose's tree is public: its examples, test data and self-test data use made-up or neutral subjects
(birch, alder, leaf curl, Escherichia coli K-12 …), and nothing of the computer that made them.

Two kinds of check:
- shapes that give nothing away, run everywhere: this computer's own home folder and name (read when
  the test runs, never written here) and the shapes of keys and tokens;
- the author's private word list (names, places and words that must not appear, with the few
  places each may), kept outside this repository so the list itself stays private. The test finds
  it through PUBLIC_WORDS_FILE, or beside the checkout as ../labapp/docs/private-words/prose.txt;
  without it those checks are skipped (as on GitHub)."""
import os
import re
import socket
import subprocess

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = "prose"
SKIP = {
    "prose/ui/js/editor.js",                 # (built from editor/src, which is checked)
}
# Keys and tokens, by shape
SECRETS = re.compile(r"ghp_[A-Za-z0-9]{30,}|gho_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|sk-ant-[A-Za-z0-9_-]{20,}"
                     r"|sk-[A-Za-z0-9]{40,}|AKIA[0-9A-Z]{16}|xox[baprs]-[0-9A-Za-z-]{10,}|AIza[0-9A-Za-z_-]{35}"
                     r"|-----BEGIN [A-Z ]*PRIVATE KEY-----")


def tracked():
    try:
        out = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True).stdout
    except (OSError, subprocess.CalledProcessError):
        pytest.skip("not a git checkout")
    return [p for p in out.decode().split("\0") if p and p not in SKIP]


def lines_of(rel):
    try:
        with open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
            return fh.read().splitlines()
    except (UnicodeDecodeError, OSError):   # (pictures, fonts, compressed lists)
        return []


# --- shapes that give nothing away ---------------------------------------------------------------

def this_computer():
    """This computer's home folder (as a path, and in its Windows form) and its name: whatever they
    are where the test runs."""
    out = []
    home = os.path.expanduser("~").rstrip("/\\")
    if len(os.path.basename(home)) >= 3:
        out.append(re.escape(home))
        out.append(re.escape("Users\\" + os.path.basename(home)).replace(r"\\", r"\\+"))
    host = socket.gethostname().split(".")[0]
    if len(host) >= 6 and host.lower() != "localhost":
        out.append(r"(?<![\w-])" + re.escape(host) + r"(?![\w-])")
    return re.compile("|".join(out), re.I) if out else None


def test_no_keys_or_tokens():
    found = [f"{rel}:{n}" for rel in tracked() for n, line in enumerate(lines_of(rel), 1) if SECRETS.search(line)]
    assert not found, "something shaped like a key or token in public files:\n" + "\n".join(found)


def test_nothing_of_this_computer():
    pattern = this_computer()
    if pattern is None:
        pytest.skip("this computer's home folder and name are too short to look for")
    found = [f"{rel}:{n}: {line.strip()[:120]}" for rel in tracked() for n, line in enumerate(lines_of(rel), 1)
             if pattern.search(line)]
    assert not found, "this computer's home folder or name in public files:\n" + "\n".join(found)


def test_the_shape_checks_catch_what_they_are_for():
    assert SECRETS.search("token = " + "ghp_" + "a1" * 18) and SECRETS.search("-----BEGIN " + "RSA PRIVATE KEY-----")
    assert not SECRETS.search('"key_shape": "sk-ant-",') and not SECRETS.search('keeper.set("sk-ant-...")')
    pattern = this_computer()
    if pattern is not None:
        assert pattern.search("open " + os.path.expanduser("~") + "/Documents/a.md")
        assert not pattern.search("/Users/someone/Documents/a.md")


# --- the private word list -----------------------------------------------------------------------

class Check:
    def __init__(self, name):
        self.name, self.match, self.excepts, self.under = name, [], [], []
        self.skip, self.allow, self.sample, self.fine = [], {}, [], []

    def compile(self):
        self.pattern = re.compile("|".join(f"(?:{p})" for p in self.match), re.I)
        self.excepts = [re.compile(e, re.I) for e in self.excepts]
        self.under = [(folder, re.compile(e, re.I)) for folder, e in self.under]
        return self

    def skips(self, rel):
        return any(rel == s or (s.endswith("/") and rel.startswith(s)) for s in self.skip)

    def hits(self, rel, line):
        return (bool(self.pattern.search(line)) and not any(e.search(line) for e in self.excepts)
                and not any(rel.startswith(folder) and e.search(line) for folder, e in self.under))


def parse_word_list(text):
    """The list's format is described at its top: "[section]" lines, then match:, except:,
    except-under:, skip:, allow:, sample: and fine: lines."""
    checks, cur = [], None
    for n, raw in enumerate(text.splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        head = re.fullmatch(r"\[(.+)\]", line)
        if head:
            cur = Check(head.group(1))
            checks.append(cur)
            continue
        key, sep, value = line.partition(":")
        key, value = key.strip(), value.strip()
        if not sep or cur is None or not value:
            raise ValueError(f"word list line {n}: not understood")
        if key == "match":
            cur.match.append(value)
        elif key == "except":
            cur.excepts.append(value)
        elif key == "except-under":
            folder, _, pattern = value.partition(" ")
            cur.under.append((folder, pattern.strip()))
        elif key == "skip":
            cur.skip.append(value)
        elif key == "allow":
            path, _, count = value.rpartition(" ")
            cur.allow[path.strip()] = int(count)
        elif key == "sample":
            cur.sample.append(value)
        elif key == "fine":
            cur.fine.append(value)
        else:
            raise ValueError(f"word list line {n}: unknown entry {key!r}")
    for c in checks:
        if not c.match:
            raise ValueError(f"word list section {c.name!r} has no match: line")
    return [c.compile() for c in checks]


def word_list_path():
    named = os.environ.get("PUBLIC_WORDS_FILE")
    if named:
        return named if os.path.isfile(named) else None
    places = [os.path.dirname(ROOT)]
    try:   # (a worktree: beside the main checkout)
        common = subprocess.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=ROOT,
                                capture_output=True, text=True, check=True).stdout.strip()
        places.append(os.path.dirname(os.path.dirname(common)))
    except (OSError, subprocess.CalledProcessError):
        pass
    for place in places:
        path = os.path.join(place, "labapp", "docs", "private-words", APP + ".txt")
        if os.path.isfile(path):
            return path
    return None


@pytest.fixture(scope="module")
def word_list():
    path = word_list_path()
    if path is None:
        pytest.skip("the private word list isn't here (set PUBLIC_WORDS_FILE, or keep labapp beside the checkout)")
    with open(path, encoding="utf-8") as fh:
        return parse_word_list(fh.read())


def test_no_private_words_in_the_public_tree(word_list):
    files = tracked()
    found = []
    for check in word_list:
        for rel in files:
            if check.skips(rel):
                continue
            hits = [f"{rel}:{n}: {line.strip()[:120]}" for n, line in enumerate(lines_of(rel), 1) if check.hits(rel, line)]
            if len(hits) > check.allow.get(rel, 0):
                found.append(f"{check.name} ({len(hits)} lines, {check.allow.get(rel, 0)} allowed):\n  " + "\n  ".join(hits))
    assert not found, "private words in public files:\n" + "\n".join(found)


def test_the_word_list_catches_what_it_is_for(word_list):
    for check in word_list:
        assert check.sample, f"{check.name}: give it a sample: line"
        for text in check.sample:
            assert check.hits("sample.txt", text), f"{check.name} misses its sample {text!r}"
        for text in check.fine:
            assert not check.hits("sample.txt", text), f"{check.name} catches {text!r}, which is fine"


def test_the_word_list_format():
    checks = parse_word_list("# a note\n[one]\nmatch: alpha|beta\nexcept: beta-blocker\nskip: docs/\n"
                             "allow: README.md 2\nexcept-under: lib/ ^keep\nsample: alpha\nfine: beta-blocker\n")
    one = checks[0]
    assert one.hits("a.py", "an Alpha") and not one.hits("a.py", "a beta-blocker")
    assert one.skips("docs/guide.md") and not one.skips("docsx.md") and one.allow == {"README.md": 2}
    assert one.hits("a.py", "keep alpha") and not one.hits("lib/a.py", "keep alpha")
    with pytest.raises(ValueError):
        parse_word_list("[one]\nmatches: alpha\n")
    with pytest.raises(ValueError):
        parse_word_list("match: alpha\n")


# --- references: test data made up (review S4) --------------------------------------------------
# The test data and the style patches' notes hold made-up references in the shapes of real ones. A
# DOI there is under 10.5555 (Crossref's prefix for examples), or says "example" where its prefix is
# what's tested (a repository's: 10.5281/zenodo.example…; a preprint server's: 10.1101/example.…).
# Real papers, and the identifiers of the author's own references (the private corpus, when it's
# beside the checkout), stay out of the public tree.
DOI = re.compile(r"\b10\.\d{4,9}/[^\s\"'<>),;}\]]+")
MADE_UP_DOI = re.compile(r"^10\.5555/|example", re.I)
REFERENCE_DATA = ("tests/data/", "prose/templates/csl/patches/")


def unreal_dois(rel, line):
    return [d.rstrip(".") for d in DOI.findall(line) if not MADE_UP_DOI.search(d.rstrip("."))]


def test_dois_in_test_data_are_made_up():
    found = [f"{rel}:{n}: {doi}" for rel in tracked() if rel.startswith(REFERENCE_DATA)
             for n, line in enumerate(lines_of(rel), 1) for doi in unreal_dois(rel, line)]
    assert not found, "a DOI that may be a real paper's in test data (use 10.5555/… or one saying example):\n" + "\n".join(found)


def test_the_doi_check_catches_what_it_is_for():
    # (DOIs in a real one's shape, made up and put together here, so this file holds none whole: it is
    # checked like any other)
    journal_doi, preprint_doi = "10." + "1000/jnl.qz" + "0000", "10." + "1101/2025.10.28." + "000001"
    assert unreal_dois("x", f'"DOI": "{journal_doi}"') == [journal_doi]
    assert unreal_dois("x", f"Preprint at bioRxiv https://doi.org/{preprint_doi} (2025).") == [preprint_doi]
    assert unreal_dois("x", '"DOI": "10.5555/gpb.qzex001", "other": "10.5281/zenodo.example7654321"') == []
    assert unreal_dois("x", "https://doi.org/10.1101/example.000001.") == []


def test_every_file_is_checked_this_one_too():
    # (the checks read this file as well: what it needs to show, it puts together from parts)
    here = os.path.relpath(os.path.abspath(__file__), ROOT).replace(os.sep, "/")
    assert here not in SKIP and SKIP <= {"prose/ui/js/editor.js"}
    assert here in tracked()


# (a reference's key as Paperpile makes it, "Quill2019-ab": the author's own, never a made-up one's)
PAPERPILE_KEY = re.compile(r"^[A-Z][\w'’-]+\d{4}-[a-z]{2}$")


def private_corpus_ids():
    """The DOIs and article numbers (and long page values) of the author's own references, from the
    private corpus beside the checkout; None without it (as on GitHub)."""
    import json
    beside = [os.path.dirname(ROOT)]
    try:
        common = subprocess.run(["git", "rev-parse", "--path-format=absolute", "--git-common-dir"], cwd=ROOT,
                                capture_output=True, text=True, check=True).stdout.strip()
        beside.append(os.path.dirname(os.path.dirname(common)))
    except (OSError, subprocess.CalledProcessError):
        pass
    named = os.environ.get("PROSE_REFERENCE_CORPUS")
    places = [p for p in (named or "").split(os.pathsep) if p] or [os.path.join(b, "labapp", "docs", "reference-corpus") for b in beside]
    paths = []
    for place in places:
        if os.path.isdir(place):
            paths += [os.path.join(place, f) for f in sorted(os.listdir(place)) if f.endswith(".json")]
        elif os.path.isfile(place):
            paths.append(place)
    if not paths:
        return None
    ids = set()

    def walk(x):
        if isinstance(x, dict):
            for k, v in x.items():
                if isinstance(v, str) and k in ("DOI", "doi") and v.startswith("10."):
                    ids.add(v.lower())
                elif isinstance(v, str) and k in ("id", "key", "citation-key") and PAPERPILE_KEY.match(v):
                    ids.add(v)
                elif isinstance(v, str) and k in ("page", "article-number", "number") and len(v) >= 7 and re.search(r"\d", v):
                    ids.add(v)
                else:
                    walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    for path in dict.fromkeys(paths):
        with open(path, encoding="utf-8") as fh:
            walk(json.load(fh))
    return ids


def own_dois():
    """prose's own DOIs (its citation file's): in the corpus as software cited, and fine anywhere."""
    return {d.lower().rstrip(".") for line in lines_of("CITATION.cff") for d in DOI.findall(line)}


def corpus_pattern(ids):
    ids = sorted(set(ids) - own_dois(), key=len, reverse=True)
    return re.compile("|".join(re.escape(i) for i in ids), re.I) if ids else None


def test_no_identifiers_of_the_authors_own_references():
    """Anywhere in the tree (this file too): the DOIs, long page values and Paperpile keys of the
    author's own references, read from the private corpus when it is beside the checkout."""
    ids = private_corpus_ids()
    if ids is None:
        pytest.skip("no private reference corpus beside the checkout")
    pattern = corpus_pattern(ids)
    found = [f"{rel}:{n}: {m.group(0)}" for rel in tracked()
             for n, line in enumerate(lines_of(rel), 1) for m in [pattern and pattern.search(line)] if m]
    assert not found, "an identifier of one of the author's own references in public files:\n" + "\n".join(found)


def test_the_corpus_check_catches_what_it_is_for(tmp_path, monkeypatch):
    # (a made-up corpus, put together here: the check reads whatever corpus it is given)
    doi, key = "10." + "5555/corpus.check.001", "Quill" + "2019-zz"
    (tmp_path / "corpus.json").write_text(
        '[{"id": "%s", "DOI": "%s", "page": "e0012345-16", "author": [{"family": "Quill"}]}, {"id": "quill2019"}]' % (key, doi))
    monkeypatch.setenv("PROSE_REFERENCE_CORPUS", str(tmp_path))
    ids = private_corpus_ids()
    assert ids == {doi, key, "e0012345-16"}, ids
    pattern = corpus_pattern(ids)
    assert pattern.search(f"https://doi.org/{doi.upper()}") and pattern.search(f'cite("{key}")') and pattern.search("pp. e0012345-16")
    assert not pattern.search("quill2019 and 10.5555/corpus.check.002")
    for mine in own_dois():
        assert not corpus_pattern(ids | {mine}).search(mine)
