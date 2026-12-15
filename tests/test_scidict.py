"""The scientific dictionary (prose/scidict.py): built from its sources' files (here, small samples in
each source's own format), it knows scientific words (a lowercase word in any case, one with capitals
as written, an epithet only after its genus), never a plain typo, offers its nearest words as
corrections, gives Tab completion its words, and gathers your own words from your documents and
library. Downloaded with each file's checksum checked; four parts, each switchable."""
import gzip
import hashlib
import json
import zipfile

import pytest

SCOWL = """35 [12dicts]: the <det>

35 [12dicts]: receive <v>: received, receiving, receives

35 [12dicts]: separate <aj>

35 [12dicts]: approach <n>: approaches

35 [12dicts]: criterion <n>: (criteria | ~: criterions)

35 [12dicts]: allege <v>: alleged, alleging, alleges

60 [12dicts]: allele <n>: alleles

35 [12dicts]: tree <n>: trees

35 [12dicts]: chromosome <n>: chromosomes

35 [12dicts]: genome <n>: genomes

80 [enable]: heterozygosity <n>
"""

MESH = """*NEWRECORD
RECTYPE = D
MH = Aneuploidy
ENTRY = Aneuploid|T045|NON|NRW|NLM (1995)|940101|abbcdef
ENTRY = Aneuploidies
UI = D000782

*NEWRECORD
RECTYPE = D
MH = Kinetochores
ENTRY = Kinetochore
ENTRY = Approachs, Kinetochore
UI = D018385

*NEWRECORD
RECTYPE = D
MH = Loss of Heterozygosity
ENTRY = Heterozygosity, Loss of
ENTRY = Abate|T109|T131|TRD|NRW|NLM (1996)|941114|abbcdef
MS = An ocuring rare note that has teh typo.
UI = D019656

*NEWRECORD
RECTYPE = D
MH = Haplotypes
ENTRY = Haplotype
UI = D006239

*NEWRECORD
RECTYPE = D
MH = Trisomy
UI = D014314

*NEWRECORD
RECTYPE = D
MH = Deoxyribonucleases
ENTRY = DNase
ENTRY = Teh Thing
UI = D003851
"""

GO = {"graphs": [{"nodes": [
    {"id": "GO:1", "lbl": "kinetochore assembly", "type": "CLASS", "meta": {"synonyms": [{"pred": "hasExactSynonym", "val": "kinetochore formation"}]}},
    {"id": "GO:2", "lbl": "resolution of Holliday junction", "type": "CLASS", "meta": {}},
    {"id": "GO:3", "lbl": "obsolete flubbery process", "type": "CLASS", "meta": {"deprecated": True}},
]}]}

CHEBI = ("id\tname\tstatus_id\tsource\tparent_id\tmerge_type\tchebi_accession\tdefinition\tascii_name\tstars\tmodified_on\trelease_date\n"
         "1\tglucosinolate\t1\tx\t\t\tCHEBI:1\t\"\"\tglucosinolate\t3\t\t\n"
         "2\t(+)-car-3-ene\t1\tx\t\t\tCHEBI:2\t\"\"\tcar\t3\t\t\n"
         "3\tmadeupium\t1\tx\t\t\tCHEBI:3\t\"\"\tmadeupium\t2\t\t\n")

NODES = "1\t|\t1\t|\tno rank\t|\n10\t|\t1\t|\tfamily\t|\n11\t|\t10\t|\tgenus\t|\n12\t|\t11\t|\tspecies\t|\n13\t|\t11\t|\tspecies\t|\n14\t|\t11\t|\tspecies\t|\n15\t|\t1\t|\tgenus\t|\n16\t|\t15\t|\tspecies\t|\n17\t|\t16\t|\tvarietas\t|\n"
NAMES = ("1\t|\troot\t|\t\t|\tscientific name\t|\n10\t|\tBetulaceae\t|\t\t|\tscientific name\t|\n11\t|\tBetula\t|\t\t|\tscientific name\t|\n"
         "11\t|\tbirches\t|\t\t|\tgenbank common name\t|\n12\t|\tBetula pendula\t|\t\t|\tscientific name\t|\n13\t|\tBetula nana\t|\t\t|\tscientific name\t|\n"
         "14\t|\tBetula sp. SFL1\t|\t\t|\tscientific name\t|\n15\t|\tCapsella\t|\t\t|\tscientific name\t|\n16\t|\tCapsella bursa-pastoris\t|\t\t|\tscientific name\t|\n"
         "17\t|\tCapsella bursa-pastoris var. minor\t|\t\t|\tscientific name\t|\n")


@pytest.fixture()
def sd(tmp_path, monkeypatch):
    monkeypatch.setenv("PROSE_HOME", str(tmp_path / "home"))
    import importlib

    import prose.constants
    importlib.reload(prose.constants)
    import prose.scidict
    importlib.reload(prose.scidict)
    src = tmp_path / "src"
    src.mkdir()
    (src / "scowl-pre.txt").write_text(SCOWL)
    (src / "d2025.bin").write_text(MESH)
    with gzip.open(src / "go-basic.json.gz", "wt") as fh:
        json.dump(GO, fh)
    with gzip.open(src / "compounds.tsv.gz", "wt") as fh:
        fh.write(CHEBI)
    with zipfile.ZipFile(src / "taxdmp_2026-11-01.zip", "w") as z:
        z.writestr("nodes.dmp", NODES)
        z.writestr("names.dmp", NAMES)
    paths = {"scowl": src / "scowl-pre.txt", "mesh": src / "d2025.bin", "go": src / "go-basic.json.gz",
             "chebi": src / "compounds.tsv.gz", "taxonomy": src / "taxdmp_2026-11-01.zip"}
    return prose.scidict, {k: str(v) for k, v in paths.items()}


def test_the_sanity_words_are_known_and_plain_typos_are_not(sd):
    s, paths = sd
    counts = s.build(paths, s.db_path(), keep_floor=1)
    assert counts[1] > 0 and counts[2] > 0 and counts[3] > 0
    sanity = ["aneuploidy", "heterozygosity", "chromoanagenesis", "chromothripsis", "trisomy", "Betula", "haplotype", "kinetochore", "µmol"]
    assert s.known(sanity) == [True] * len(sanity)
    assert s.known([["pendula", "Betula"], ["pendula", "B."], ["pendula", ""], ["pendula", "Q."], ["pastoris", "Capsella"], ["minor", "Capsella"]]) == \
        [True, True, False, False, True, True], "an epithet only after its genus (or its initial)"
    assert s.known(["Aneuploidy", "KINETOCHORE", "Kinetochores", "haplotypes"]) == [True, True, True, True], "lowercase: any case; the other number"
    assert s.known(["DNase", "dnase", "betula", "Betulaceae", "Holliday", "holliday"]) == [True, False, False, True, True, False], "capitals as written"
    assert s.known(["teh", "Teh", "approachs", "recieve", "ocuring", "abate", "madeupium", "flubbery", "car", "birches"]) == [False] * 10, \
        "typos, made-up plurals, scope notes, trade names, 2-star ChEBI, obsolete GO terms, name fragments, common names: none"


def test_parts_switch_off(sd):
    s, paths = sd
    s.build(paths, s.db_path(), keep_floor=1)
    assert s.known(["aneuploidy", "Betula", "glucosinolate", "µmol"], [2, 3]) == [False, True, True, True]
    assert s.known(["aneuploidy", "Betula", "glucosinolate"], [1]) == [True, False, False]
    assert s.known([["pendula", "Betula"]], [1, 3]) == [False]
    assert s.known(["aneuploidy"], []) == [False]
    st = s.status()
    assert st["installed"] and [p["id"] for p in st["parts"]] == [1, 2, 3, 4] and st["parts"][0]["words"] > 0


def test_a_rare_word_one_letter_from_a_common_one_is_left_out(sd):
    s, _ = sd
    guard = s.TypoGuard({"the": 10, "receive": 35, "approach": 35, "approaches": 35, "allege": 35, "allele": 60, "alleles": 60})
    assert guard.risky("teh") and guard.risky("recieve") and guard.risky("alege")
    assert guard.never("approachs") and guard.never("teh") and not guard.never("alleles")
    assert not guard.risky("allele"), "an English word itself is never risky"
    assert not guard.risky("kinetochore")


def test_nearest_words_as_corrections(sd):
    s, paths = sd
    s.build(paths, s.db_path(), keep_floor=1)
    assert s.suggest("kinetocore")[0] == {"text": "kinetochore", "distance": 1}
    assert s.suggest("Aneuplody")[0]["text"] == "Aneuploidy", "the typed capital kept"
    assert s.suggest("Betla")[0]["text"] == "Betula"
    assert s.suggest("kinetocore", parts=[2, 3]) == [], "a part switched off offers nothing"
    assert s.distance("teh", "the") == 1 and s.distance("abc", "xyz") == 3


def test_completions(sd):
    s, paths = sd
    s.build(paths, s.db_path(), keep_floor=1)
    got = s.completions()
    words = [w for w, _ in got["sci"]]
    assert "kinetochore" in words and "chromoanagenesis" in words
    assert all(len(w) >= 6 for w in words)
    common = [w for w, _ in got["common"]]
    assert "chromosome" in common and "receive" in common and all(len(w) >= 6 for w in common), "common English, six letters or more"
    assert all(w[0].isupper() for w, _ in s.completions([2])["sci"]), "species and genes only: names"


def test_your_own_words(sd):
    s, paths = sd
    s.build(paths, s.db_path(), keep_floor=1)
    doc = "\n\n".join(["Chromoanagenesis in HaTCP lines.", "We saw chromoanagenesis and HaTCP again.", "More chromoanagenesis, HaTCP and Zelora.",
                       "One chromoanagensis typo.", "Zelora trees.", "Zelora again.",
                       "Lorem ipsum dolor sit amet, consectetur adipiscing elit, viverra viverra.",
                       "Lorem ipsum viverra.", "Lorem ipsum viverra again."] + ["chromoanagenesis"] * 3)
    refs = s.reference_texts([{"title": "Somaclonal variation in Betula", "abstract": "Somaclonal changes", "keyword": ["rootstock"]},
                              {"title": "Somaclonal rootstock breeding"}])
    got = s.gather([doc], refs, s.english_words())
    assert got.get("somaclonal") == 2, "twice in your references"
    assert got.get("chromoanagenesis", 0) >= 3 and got.get("HaTCP") == 3 and got.get("Zelora") == 3
    assert "chromoanagensis" not in got, "seen once: not recurring"
    assert "viverra" not in got and "ipsum" not in got, "placeholder text isn't yours"
    s.build_mine([doc], refs, 1)
    assert s.known(["HaTCP", "Zelora", "zelora", "somaclonal"], [4]) == [True, True, False, True]
    assert s.known(["HaTCP"], [1, 2, 3]) == [False], "part 4 off"
    assert s.status()["mine"]["documents"] == 1
    assert any(w == "HaTCP" for w, _ in s.completions([4])["sci"]) is False, "(five letters: too short for a Tab)"
    # A typo of one of your words used five times as often is left out
    many = "\n\n".join(["chromoanagenesis"] * 20 + ["chromoanagensis"] * 3)
    assert "chromoanagensis" not in s.gather([many], [], s.english_words())


def test_install_downloads_checks_and_cleans_up(sd, monkeypatch, tmp_path):
    s, paths = sd
    import os

    import prose.languagetool as lt
    for k, p in paths.items():
        s.SOURCES[k] = {**s.SOURCES[k], "url": "file://" + p, "sha256": hashlib.sha256(open(p, "rb").read()).hexdigest()}

    def fake_download(url, dest, progress, label, lo, hi, sha256=None):
        data = open(url[len("file://"):], "rb").read()
        if sha256 and hashlib.sha256(data).hexdigest() != sha256:
            raise RuntimeError("checksum")
        open(dest, "wb").write(data)
    monkeypatch.setattr(lt, "_download", fake_download)
    from prose.exporting import Progress
    st = s.install(Progress())
    assert st["installed"] and s.known(["kinetochore"]) == [True]
    assert not os.path.exists(os.path.join(s.folder(), "downloads")), "the downloads deleted"
    # A source that doesn't match its checksum: nothing installed from it
    with s._lock:   # (the index closed first, as install closes it: Windows can't remove an open file)
        if s._local.con is not None:
            s._local.con.close()
            s._local.con = None
    os.remove(s.db_path())
    s.SOURCES["mesh"]["sha256"] = "0" * 64
    with pytest.raises(RuntimeError):
        s.install(Progress())
    assert not s.available()


def test_api_spelling_merges_the_dictionary(sd, monkeypatch):
    s, paths = sd
    s.build(paths, s.db_path(), keep_floor=1)
    from prose.app import api, macspell
    monkeypatch.setattr(api.sys, "platform", "darwin")
    monkeypatch.setattr(macspell, "spelling", lambda word, language=None: {"misspelled": True, "guesses": ["kinetosome", "kineticore"]})
    a = api.Api.__new__(api.Api)
    got = a.spelling("kinetocore", "en-US", [1, 2, 3, 4])
    assert got["misspelled"] is True
    assert got["guesses"][:3] == ["kinetochore", "kinetosome", "kineticore"], "one letter off before the Mac's own, two after them"
    assert a.spelling("kinetochore", "en-US", [1]) == {"misspelled": False, "guesses": []}, "a word it has isn't misspelled"
    assert a.spelling("pendula", "en-US", [2], "Betula")["misspelled"] is False
    assert a.spelling("kinetocore", "en-US", None)["guesses"] == ["kinetosome", "kineticore"], "no parts: the Mac's alone"
    assert a.scidict_known([["kinetochore", ""], ["teh", ""]], [1]) == [True, False]
