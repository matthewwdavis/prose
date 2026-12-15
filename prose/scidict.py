"""The scientific dictionary (Grammar & Spelling ▸ Dictionary…): scientific words the spelling
checker leaves alone, offers as corrections, and Tab completion offers as you type.

Four parts, each switched on or off in the Dictionary dialog:
  1. life sciences and medicine: MeSH's headings and entry terms (NLM) and the Gene Ontology's
     terms, plus a short list of genomics words neither has yet (chromoanagenesis);
  2. species and genes: NCBI Taxonomy's names. A genus, family or order as written (capitals
     exact); a species' epithet only after its genus ("Betula pendula", "B. pendula"), so a Latin
     epithet never hides a typo elsewhere. The species and genes in Format ▸ Species and Genes…
     are known whether or not this part is on, as they always were;
  3. chemistry and units: ChEBI's curated (3-star) names, and every SI prefix with every unit
     (µmol, kDa, nanomolar, kilobases);
  4. your own words: terms that recur in your prose documents and your reference library's
     titles, abstracts and keywords, built on this computer (never downloaded) and rebuilt when
     you ask.
SCOWL's English word list comes too, never as words the checker takes (the Mac knows English):
it keeps a scientific list from hiding a plain typo of a common word (a rare source word one
letter from a common word is left out), and gives Tab completion its common words.

Nothing is shipped with prose: the first time it's wanted, with the person's go-ahead, each source
is downloaded from its publisher (each file checked against its SHA-256), read into one SQLite
file in prose's settings folder, and the downloads deleted. tools/build_scidict.py runs the same
build from files already on disk.

Matching: a lowercase entry matches any case ("aneuploidy", "Aneuploidy"); an entry with capitals
only as written (Betula, DNase)."""
from __future__ import annotations

import gzip
import json
import os
import re
import shutil
import sqlite3
import threading
import time
import zipfile
from collections import Counter, defaultdict

from . import constants

VERSION = "2026.11"
# Each source: where it's published (a dated release, so its checksum holds), its SHA-256 and size
SOURCES = {
    "scowl": {"url": "https://raw.githubusercontent.com/en-wl/wordlist/rel-2026.02.25/data/scowl-pre.txt",
              "sha256": "c4f5cfaabce46bc6fe151c2aa29b121425aa045a14166ed6daaffe2cc872f0f3", "mb": 15.6,
              "name": "SCOWL 2026.02.25 (Kevin Atkinson; permissive licence)"},
    "mesh": {"url": "https://nlmpubs.nlm.nih.gov/projects/mesh/2025/asciimesh/d2025.bin",
             "sha256": "82a6d0f14f86afc5a4cdb14bf3732e4420637090dfa3f1916b1a6c1415a06291", "mb": 31.4,
             "name": "MeSH 2025 (U.S. National Library of Medicine)"},
    "go": {"url": "https://release.geneontology.org/2026-08-05/ontology/go-basic.json.gz",
           "sha256": "86c2e58bd639053cabfafd831afc4049e3da8457cb900879262d164a13ba0273", "mb": 5.2,
           "name": "Gene Ontology release 2026-08-05 (CC BY 4.0)"},
    "chebi": {"url": "https://ftp.ebi.ac.uk/pub/databases/chebi/archive/rel256/flat_files/compounds.tsv.gz",
              "sha256": "e192fa302ae2107b7cb3007be7d8c7d3b95b72ded3d9e5335c9fd5e79cec9e9a", "mb": 7.0,
              "name": "ChEBI release 256 (EMBL-EBI; CC BY 4.0)"},
    "taxonomy": {"url": "https://ftp.ncbi.nlm.nih.gov/pub/taxonomy/taxdump_archive/taxdmp_2026-11-01.zip",
                 "sha256": "bca3df962e06e9d27bb94aa93d56ed2f0e2190dc32dbb03f4be6ad13153ecc02", "mb": 80.0,
                 "name": "NCBI Taxonomy, 1 November 2026 (NCBI; no restrictions)"},
}
PARTS = {1: "Life sciences and medicine", 2: "Species and genes", 3: "Chemistry and units", 4: "Your own words"}
ALL_PARTS = [1, 2, 3, 4]
DOWNLOAD_MB = round(sum(s["mb"] for s in SOURCES.values()))
DISK_MB = 40           # (the dictionary, once built; the downloads, about 140 MB, only while it's built)
NEED_MB = 300
COMMON = 0             # (SCOWL's words: the part no switch shows)

# Genomics and cytogenetics words MeSH and the Gene Ontology don't have yet (part 1)
EXTRA = """
chromoanagenesis chromoanasynthesis chromoplexy chromothripsis chromothriptic aneuploid aneuploids aneuploidy aneuploidies
euploid euploidy polyploid polyploidy autopolyploid allopolyploid autotetraploid allotetraploid haploid diploid triploid tetraploid
trisomy trisomic trisomics monosomy monosomic nullisomic tetrasomic disomic haplotype haplotypes haplotyping haplotig haplotigs
haplogroup haplogroups heterozygosity homozygosity hemizygous heterozygous homozygous kinetochore kinetochores centromeric
pericentromeric telomeric subtelomeric holocentric acrocentric metacentric submetacentric neocentromere neocentromeres
rootstock rootstocks introgression introgressed introgressions resequencing resequenced genotyping genotyped transcriptome
transcriptomes transcriptomic transcriptomics epigenome epigenomes epigenomic epigenomics metagenome metagenomes metagenomic
metagenomics pangenome pangenomes pangenomic phylogenomic phylogenomics phylogenetic phylogenetics syntenic synteny collinearity
contig contigs scaffolded indel indels kmer kmers multiallelic biallelic triallelic somaclonal somaclones chimeric chimerism
sectorial periclinal mericlinal germline germlines dosage dioecious monoecious gynoecium androecium inflorescence inflorescences
""".split()
# Plain typos a list must never take (a check on each build: tests/test_scidict.py has the rest)
TYPOS = set("""teh hte adn taht wich becuase recieve seperate definately occured untill thier wierd beleive acheive accross
alot arguement begining calender cemetary concious embarass enviroment existance foriegn goverment grammer harrass independant
liason millenium neccessary noticable occassion persistant posession publically reccomend refered relevent succesful tommorow
truely wether withold""".split())

_lock = threading.Lock()
# (one connection for every thread, as the local server answers each request on a thread of its own:
# sqlite here is built thread-safe, "serialized"; and your own words as last read)
_local = type("Cache", (), {"con": None, "path": None, "mine": None})()


# ---------------------------------------------------------------------------------------------
# 1. Where it is, and what's there

def folder() -> str:
    return os.path.join(constants.SETTINGS_DIR, "scidict")


def db_path() -> str:
    return os.path.join(folder(), f"scidict-{VERSION}.sqlite")


def mine_path() -> str:
    return os.path.join(folder(), "mine.json")


def available() -> bool:
    return os.path.isfile(db_path())


def _db():
    """The dictionary, read only, one connection shared by every thread."""
    with _lock:
        if _local.con is None or _local.path != db_path():
            if _local.con is not None:
                _local.con.close()
            _local.con = sqlite3.connect(f"file:{db_path()}?mode=ro", uri=True, check_same_thread=False)
            _local.path = db_path()
        return _local.con


def _mine() -> dict:
    """Your own words (part 4): {"built", "documents", "references", "words": {word: count}}."""
    try:
        mtime = os.path.getmtime(mine_path())
    except OSError:
        return {"words": {}}
    cached = getattr(_local, "mine", None)
    if cached and cached[0] == (mine_path(), mtime):
        return cached[1]
    try:
        with open(mine_path(), encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        data = {"words": {}}
    _local.mine = ((mine_path(), mtime), data)
    return data


def status() -> dict:
    free = shutil.disk_usage(constants.SETTINGS_DIR if os.path.isdir(constants.SETTINGS_DIR) else os.path.expanduser("~")).free / 1e9
    out = {"installed": available(), "download_mb": DOWNLOAD_MB, "disk_mb": DISK_MB, "need_mb": NEED_MB, "free_gb": round(free, 1),
           "parts": [{"id": k, "name": v, "words": 0} for k, v in PARTS.items()],
           "sources": [s["name"] for s in SOURCES.values()], "mine": None}
    if out["installed"]:
        try:
            counts = dict(_db().execute("SELECT part, n FROM counts").fetchall())
        except sqlite3.Error:
            counts = {}
        for p in out["parts"]:
            p["words"] = int(counts.get(p["id"], 0))
    m = _mine()
    if m.get("built"):
        out["parts"][3]["words"] = len(m.get("words") or {})
        out["mine"] = {k: m.get(k) for k in ("built", "documents", "references")}
    return out


# ---------------------------------------------------------------------------------------------
# 2. Looking words up

def _parts(parts) -> set[int]:
    return {int(p) for p in (parts if parts is not None else ALL_PARTS) if int(p) in PARTS}


def _matches(word: str, entry: str) -> bool:
    """A lowercase entry in any case; one with capitals only as written."""
    return entry == word or (entry == word.lower() and entry.islower())


def _genus_ok(prev: str, genus: str) -> bool:
    prev = (prev or "").strip()
    if not prev:
        return False
    if prev.endswith(".") and len(prev) == 2:          # (B. pendula)
        return genus[:1] == prev[0]
    return prev == genus


def known(items: list, parts=None) -> list[bool]:
    """For each [word, previous word] (or a plain word), whether the dictionary's parts that are on
    have it; an epithet only after its genus."""
    on = _parts(parts)
    out = []
    mine = (_mine().get("words") or {}) if 4 in on else {}
    con = _db() if available() else None
    for it in items or []:
        word, prev = (it, "") if isinstance(it, str) else ((list(it) + ["", ""])[:2])
        word = re.sub(r"['’]s$", "", str(word or ""))
        prev = str(prev or "")
        ok = False
        if word:
            if mine and (word in mine or (word.lower() in mine and word.lower().islower())):
                ok = True
            if not ok and con is not None:
                rows = con.execute("SELECT word, part FROM words WHERE low = ?", (word.lower(),)).fetchall()
                ok = any(p in on and _matches(word, w) for w, p in rows)
                if not ok and 2 in on and word.islower() and prev:
                    genera = [g for (g,) in con.execute("SELECT genus FROM binomials WHERE epithet = ?", (word,)).fetchall()]
                    ok = any(_genus_ok(prev, g) for g in genera)
        out.append(ok)
    return out


def distance(a: str, b: str, cap: int = 3) -> int:
    """Damerau-Levenshtein distance (a swap of neighbours is one), stopped at cap."""
    if abs(len(a) - len(b)) >= cap:
        return cap
    prev2, prev = None, list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i] + [0] * len(b)
        for j in range(1, len(b) + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            cur[j] = min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
            if prev2 is not None and i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                cur[j] = min(cur[j], prev2[j - 2] + 1)
        if min(cur) >= cap:
            return cap
        prev2, prev = prev, cur
    return min(prev[-1], cap)


def _edits1(w: str) -> set[str]:
    letters = "abcdefghijklmnopqrstuvwxyz"
    splits = [(w[:i], w[i:]) for i in range(len(w) + 1)]
    return ({a + b[1:] for a, b in splits if b} | {a + b[1] + b[0] + b[2:] for a, b in splits if len(b) > 1}
            | {a + c + b[1:] for a, b in splits if b for c in letters} | {a + c + b for a, b in splits for c in letters})


def suggest(word: str, parts=None, limit: int = 4) -> list[dict]:
    """The dictionary's nearest words to a misspelled one: [{"text", "distance"}], nearest first
    (then the more used). Words that start the same (three letters), and any one edit away."""
    word = str(word or "").strip()
    if len(word) < 3:
        return []
    on = _parts(parts)
    low = word.lower()
    found: dict[str, tuple[int, int]] = {}

    def consider(entry: str, weight: int):
        shown = entry if not entry.islower() else (word[0] + entry[1:] if word[:1].isupper() and not word.isupper() else entry)
        if entry.lower() == low:
            return
        d = distance(low, entry.lower())
        if d <= 2 and (shown not in found or found[shown][0] > d):
            found[shown] = (d, weight)
    if available():
        con = _db()
        ph = ",".join("?" * len(on)) or "NULL"
        rows = con.execute(f"SELECT word, weight FROM words WHERE low >= ? AND low < ? AND part IN ({ph}) AND length(low) BETWEEN ? AND ?",
                           (low[:3], low[:3] + "￿", *on, len(low) - 2, len(low) + 2)).fetchall()
        for w, weight in rows:
            consider(w, weight)
        near = [e for e in _edits1(low) if e[:3] != low[:3]]
        for i in range(0, len(near), 500):
            chunk = near[i:i + 500]
            for w, weight in con.execute(f"SELECT word, weight FROM words WHERE low IN ({','.join('?' * len(chunk))}) AND part IN ({ph})",
                                         (*chunk, *on)).fetchall():
                consider(w, weight)
    if 4 in on:
        for w, n in (_mine().get("words") or {}).items():
            if abs(len(w) - len(low)) <= 2 and (w[:3].lower() == low[:3] or distance(low, w.lower()) <= 1):
                consider(w, int(n))
    ranked = sorted(found.items(), key=lambda kv: (kv[1][0], -kv[1][1], kv[0]))
    return [{"text": w, "distance": d} for w, (d, _) in ranked[:limit]]


def completions(parts=None, limit: int = 60000, common: int = 40000) -> dict:
    """For Tab completion's index (completion.js), read once: {"sci": [[word, weight]...], "common":
    [[word, weight]...]}, longer words only (a short one isn't worth a Tab)."""
    on = _parts(parts)
    out = {"sci": [], "common": []}
    if 4 in on:
        out["sci"] += [[w, 100 + int(n)] for w, n in (_mine().get("words") or {}).items() if len(w) >= 6]
    if available():
        con = _db()
        # (a genus's weight is how many species it has: capped, so terms aren't crowded out, and only
        # genera with ten or more)
        sci_on = [p for p in on if p in (1, 3)]
        rows = []
        if sci_on:
            ph = ",".join("?" * len(sci_on))
            rows += con.execute(f"SELECT word, max(weight) FROM words WHERE part IN ({ph}) AND length(word) >= 6 AND weight >= 2 GROUP BY word",
                                sci_on).fetchall()
        if 2 in on:
            rows += [(w, min(20, n // 10)) for w, n in con.execute("SELECT word, weight FROM words WHERE part = 2 AND length(word) >= 6 AND weight >= 10")]
        rows.sort(key=lambda r: -r[1])
        out["sci"] += [list(r) for r in rows[:limit]]
        out["common"] = [list(r) for r in con.execute(
            "SELECT word, weight FROM words WHERE part = 0 AND length(word) >= 6 AND word NOT LIKE '%''%' ORDER BY weight DESC, word LIMIT ?",
            (common,)).fetchall()]
    return out


# ---------------------------------------------------------------------------------------------
# 3. Reading the sources

LETTERS = re.compile(r"[^\W\d_]+")
TAGS = re.compile(r"<[^>]+>")


def _kind(tok: str) -> str:
    if tok.islower():
        return "lower"
    if tok.isupper():
        return "upper"
    if tok[0].isupper() and tok[1:].islower():
        return "title"
    return "mixed"


class Words:
    """Words gathered from a source's records (a MeSH descriptor with its entry terms, a GO term
    with its synonyms…): in how many records each word is, and the form it's kept in. A word seen in
    lowercase, or only with a capital first letter, is kept lowercase; one with capitals inside
    (DNase, mRNA) as written; one in capitals throughout is left out (the checker leaves those alone
    anyway). titles: the source capitalises every word ("Loss of Heterozygosity"), so a capital
    says nothing; else (the Gene Ontology's "Holliday junction") a capital after a term's first
    word marks a name, kept as written."""

    def __init__(self, min_len: int = 3, titles: bool = True):
        self.count: Counter = Counter()
        self.forms: dict[str, Counter] = defaultdict(Counter)
        self.min_len = min_len
        self.titles = titles

    def add_record(self, terms: list[str]):
        seen = {}
        for term in terms:
            text = TAGS.sub(" ", term or "")
            for m in LETTERS.finditer(text):
                tok = m.group()
                if len(tok) < self.min_len:
                    continue
                k = _kind(tok)
                if k == "upper":
                    continue
                # (a capital that starts a term or a sentence says nothing either)
                before = text[:m.start()].rstrip()
                start = not before or before[-1] in ".!?:;\"“(["
                form = "lower" if k == "lower" else "start" if k == "title" and (self.titles or start) else tok
                seen.setdefault(tok.lower(), set()).add(form)
        for low, forms in seen.items():
            self.count[low] += 1
            for f in forms:
                self.forms[low][f] += 1

    def add_term(self, term: str):
        self.add_record([term])

    def entries(self, floor: int = 1) -> dict[str, int]:
        out = {}
        for low, n in self.count.items():
            if n < floor:
                continue
            forms = self.forms[low]
            # (lowercase unless it's mostly written otherwise: a title some library lowercased, or a
            # "rhodococcus" typed, doesn't make Rhodococcus a common noun)
            written = [(f, c) for f, c in forms.most_common() if f not in ("lower", "start")]
            form = written[0][0] if written and sum(c for _, c in written) > forms.get("lower", 0) else low
            out[form] = max(out.get(form, 0), n)
        return out


def read_scowl(path: str, max_size: int = 80) -> dict[str, int]:
    """SCOWL's words up to a size (10: the commonest … 60: a speller's, 80: a big dictionary's), each with its
    smallest size. American, British and Canadian spellings; single words only."""
    out: dict[str, int] = {}
    with open(path, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            if not line[:1].isdigit():
                continue
            parts = line.rstrip("\n").split(": ")
            m = re.match(r"\d+", parts[0])
            size = int(m.group()) if m else 99
            if size > max_size or len(parts) < 2:
                continue
            k = 1
            if re.fullmatch(r"[A-Z][A-Za-z ]*", parts[1]) and len(parts) > 2:
                codes = parts[1].split()
                if not any(c[0] in "ABZC" for c in codes):
                    continue
                k = 2
            head = parts[k].split(" <")[0]
            # (inflections: "abacuses", "(criteria | ~: criterions)", "harassments~" a variant, "abomasuses!"
            # questionable, "# …" a note)
            rest = ": ".join(parts[k + 1:]).split("#")[0]
            words = [head] + [w for w, mark in re.findall(r"([A-Za-z][A-Za-z']*)([~!]?)", rest) if mark != "!"]
            for w in words:
                w = w.strip()
                if w and w != "-" and " " not in w and not w.startswith("!") and LETTERS.fullmatch(w.replace("'", "")):
                    if w not in out or out[w] > size:
                        out[w] = size
    return out


def read_mesh(path: str) -> Words:
    """MeSH's descriptors: each one's heading and entry terms (not trade names, lab codes or
    abbreviations). Not their scope notes: free text, with abbreviations ("ther") and the odd typo."""
    words, record = Words(titles=True), []
    with open(path, encoding="utf-8", errors="replace") as fh:
        for line in fh:
            key, _, val = line.rstrip("\n").partition(" = ")
            if key == "*NEWRECORD":
                words.add_record(record)
                record = []
            elif key == "MH":
                record.append(val)
            elif key in ("ENTRY", "PRINT ENTRY"):
                fields = val.split("|")
                if len(fields) > 3 and fields[3] in ("TRD", "LAB", "ABB", "ACR"):
                    continue
                record.append(fields[0])
    words.add_record(record)
    return words


def read_go(path: str) -> Words:
    """The Gene Ontology's terms: each one's name and exact synonyms (not obsolete terms)."""
    words = Words(titles=False)
    with gzip.open(path, "rt", encoding="utf-8") as fh:
        data = json.load(fh)
    for g in data.get("graphs", []):
        for n in g.get("nodes", []):
            meta = n.get("meta") or {}
            if n.get("type") != "CLASS" or meta.get("deprecated") or (n.get("lbl") or "").startswith("obsolete "):
                continue
            words.add_record([n.get("lbl") or ""] + [s.get("val") or "" for s in meta.get("synonyms") or [] if s.get("pred") == "hasExactSynonym"])
    return words


def read_chebi(path: str) -> Words:
    """ChEBI's curated (3-star) compound names: their words of five letters or more (a name's
    fragments, "ene", "oxo", are no words)."""
    words = Words(min_len=5)
    with gzip.open(path, "rt", encoding="utf-8", errors="replace") as fh:
        head = fh.readline().rstrip("\n").split("\t")
        col = {k: i for i, k in enumerate(head)}
        for line in fh:
            f = line.rstrip("\n").split("\t")
            if len(f) < len(head) or f[col["stars"]] != "3":
                continue
            words.add_term(f[col["name"]])
    return words


SPECIES_RANKS = {"species", "subspecies", "varietas", "forma", "subvariety", "forma specialis"}


def read_taxonomy(path: str) -> tuple[dict[str, int], set[tuple[str, str]]]:
    """NCBI Taxonomy's scientific names: the one-word names (genera, families, orders… as written,
    each with how many species it has) and every species' and variety's (epithet, genus)."""
    rank: dict[str, str] = {}
    with zipfile.ZipFile(path) as z:
        with z.open("nodes.dmp") as fh:
            for raw in fh:
                f = raw.decode("utf-8", "replace").split("\t|\t", 3)
                if len(f) > 2:
                    rank[f[0]] = f[2].split("\t|")[0]
        taxa: dict[str, int] = {}
        binomials: set[tuple[str, str]] = set()
        per_genus: Counter = Counter()
        with z.open("names.dmp") as fh:
            for raw in fh:
                line = raw.decode("utf-8", "replace")
                if not line.endswith("scientific name\t|\n"):
                    continue
                f = line.split("\t|\t", 2)
                name, r = f[1], rank.get(f[0], "")
                if r in SPECIES_RANKS:
                    m = re.fullmatch(r"([A-Z][a-z]+) ([a-z]+(?:-[a-z]+)?)(?: (?:subsp|var|f|subvar)\. ([a-z]+(?:-[a-z]+)?))?", name)
                    if not m:
                        continue
                    genus = m.group(1)
                    for ep in (m.group(2), m.group(3)):
                        if ep:
                            for piece in ep.split("-"):
                                if len(piece) >= 3:
                                    binomials.add((piece, genus))
                    if r == "species":
                        per_genus[genus] += 1
                elif re.fullmatch(r"[A-Z][a-z]{2,}", name):
                    taxa[name] = 0
    for g, n in per_genus.items():
        if g in taxa:
            taxa[g] = n
    return taxa, binomials


def units() -> dict[str, int]:
    """Every SI prefix with every unit: symbols as written (µmol, kDa, nM), names any case
    (micromole, nanomolar, kilobases)."""
    prefixes = {"Y": "yotta", "Z": "zetta", "E": "exa", "P": "peta", "T": "tera", "G": "giga", "M": "mega", "k": "kilo", "h": "hecto",
                "da": "deca", "d": "deci", "c": "centi", "m": "milli", "µ": "micro", "μ": "micro", "u": "micro", "n": "nano", "p": "pico",
                "f": "femto", "a": "atto", "z": "zepto", "y": "yocto"}
    symbols = ["m", "g", "L", "l", "mol", "M", "s", "Hz", "Da", "bp", "b", "Pa", "J", "W", "V", "A", "K", "N", "Bq", "Gy", "Sv", "lx", "lm",
               "cd", "eV", "cal", "S", "F", "C", "T", "Wb", "H", "Ω", "ohm", "kat", "t", "rad", "sr", "bar", "Torr"]
    names = ["meter", "metre", "gram", "gramme", "liter", "litre", "mole", "molar", "molarity", "second", "hertz", "dalton", "base",
             "basepair", "pascal", "joule", "watt", "volt", "ampere", "amp", "kelvin", "newton", "becquerel", "gray", "sievert", "lux",
             "lumen", "candela", "electronvolt", "calorie", "siemens", "farad", "coulomb", "tesla", "weber", "henry", "ohm", "katal",
             "tonne", "radian", "steradian", "bar"]
    out: dict[str, int] = {}
    for sym, name in prefixes.items():
        for u in symbols:
            out[sym + u] = 5
        for u in names:
            w = name + u
            out[w] = 5
            out[w + ("es" if w.endswith(("s", "x", "z", "ch", "sh")) else "s")] = 3
    for w in ["rpm", "ppm", "ppb", "ppt", "mmHg", "kcal", "kJ", "kWh", "mAh", "dpi", "pH", "pKa", "Kd", "Ki", "IC", "EC",
              "molality", "molal", "osmolar", "osmolarity", "osmolality", "normality", "centimorgan", "centimorgans", "cM", "Mbp", "Gbp", "kbp"]:
        out[w] = 5
    return out


def inflect(word: str) -> list[str]:
    """A noun's other number, by the regular rules (a guess: a wrong one is a word nobody types)."""
    if len(word) < 5 or not word.islower():
        return []
    if word.endswith("ies"):
        return [word[:-3] + "y"]
    if word.endswith(("ses", "xes", "ches", "shes", "zes")):
        return [word[:-2]]
    if word.endswith("s") and not word.endswith(("ss", "us", "is", "os", "as")):
        return [word[:-1]]
    if word.endswith("y") and word[-2] not in "aeiou":
        return [word[:-1] + "ies"]
    if word.endswith(("s", "x", "z", "ch", "sh")):
        return [word + "es"]
    return [word + "s"]


def _deletes(w: str) -> set[str]:
    return {w[:i] + w[i + 1:] for i in range(len(w))}


class TypoGuard:
    """A list's rare word one letter from a common English word (left out, inserted, changed, or two
    swapped) and not itself English: likely a typo the list mustn't hide."""

    def __init__(self, english: dict[str, int], common_size: int = 60):
        self.english = {w.lower() for w in english}
        common = {w.lower() for w, s in english.items() if s <= common_size and len(w) >= 3}
        self.common = common
        self.common_deletes = set()
        for w in common:
            self.common_deletes |= _deletes(w)

    def never(self, word: str) -> bool:
        """A plain typo, or an English word with an "s" English hasn't (MeSH's made-up plurals,
        "approachs", "criterias"): never taken, however often a list has it."""
        w = word.lower()
        return w in TYPOS or (w not in self.english and w.endswith("s") and w[:-1] in self.english)

    def risky(self, word: str) -> bool:
        w = word.lower()
        if self.never(w):
            return True
        if w in self.english or len(w) < 3:
            return False
        dels = _deletes(w)
        return w in self.common_deletes or any(d in self.common for d in dels) or bool(dels & self.common_deletes)


def build(paths: dict[str, str], dest: str, progress=None, keep_floor: int = 3) -> dict[int, int]:
    """The dictionary from its sources' files (paths: SOURCES' keys -> files), written beside dest
    and moved into place when whole. How many words in each part."""
    step = (lambda f, s: progress.part(f, step=s)) if progress else (lambda f, s: None)
    step(0.0, "Reading SCOWL")
    english = read_scowl(paths["scowl"]) if paths.get("scowl") else {}
    guard = TypoGuard(english)
    everyday = {w.lower() for w, size in english.items() if size <= 50}
    rows: dict[tuple[str, int], int] = {}

    def put(word: str, part: int, weight: int):
        key = (word, part)
        if rows.get(key, -1) < weight:
            rows[key] = weight

    # (a list's words: not common English, which the checker knows and completion has already; a rare
    # word, in fewer than keep_floor records, not when it's one letter from a common word)
    def take(entries: dict[str, int], part: int):
        for w, n in entries.items():
            if len(w) < 3 or w.lower() in everyday or guard.never(w) or (n < keep_floor and guard.risky(w)):
                continue
            put(w, part, n)
            for other in inflect(w):
                if other not in entries and not guard.risky(other):
                    put(other, part, 0)
    # Part 1: MeSH and the Gene Ontology
    for key, label, reader, at in (("mesh", "MeSH", read_mesh, 0.1), ("go", "the Gene Ontology", read_go, 0.25)):
        if paths.get(key):
            step(at, f"Reading {label}")
            take(reader(paths[key]).entries(), 1)
    take({w: 50 for w in EXTRA}, 1)
    # Part 3: ChEBI and the units
    if paths.get("chebi"):
        step(0.35, "Reading ChEBI")
        take(read_chebi(paths["chebi"]).entries(), 3)
    for w, n in units().items():
        put(w, 3, n)
    # Part 2: NCBI Taxonomy
    binomials: set = set()
    if paths.get("taxonomy"):
        step(0.45, "Reading NCBI Taxonomy")
        taxa, binomials = read_taxonomy(paths["taxonomy"])
        for w, n in taxa.items():
            if n < keep_floor and guard.risky(w):
                continue
            put(w, 2, n)
    # Common English (completions; never a word the checker is told about)
    for w, size in english.items():
        if size <= 50 and w.islower():
            put(w, COMMON, {10: 7, 20: 6, 35: 5, 40: 4, 50: 3}.get(size, 2))
    step(0.8, "Writing the dictionary")
    os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
    tmp = dest + ".part"
    if os.path.exists(tmp):
        os.remove(tmp)
    con = sqlite3.connect(tmp)
    con.execute("PRAGMA journal_mode = OFF")
    con.execute("CREATE TABLE words (low TEXT, word TEXT, part INTEGER, weight INTEGER, PRIMARY KEY (low, word, part)) WITHOUT ROWID")
    con.execute("CREATE TABLE binomials (epithet TEXT, genus TEXT, PRIMARY KEY (epithet, genus)) WITHOUT ROWID")
    con.execute("CREATE TABLE counts (part INTEGER PRIMARY KEY, n INTEGER)")
    con.execute("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)")
    con.executemany("INSERT INTO words VALUES (?, ?, ?, ?)", ((w.lower(), w, p, n) for (w, p), n in rows.items()))
    con.executemany("INSERT INTO binomials VALUES (?, ?)", sorted(binomials))
    counts = Counter(p for (_, p) in rows)
    counts[2] += len({e for e, _ in binomials})
    con.executemany("INSERT INTO counts VALUES (?, ?)", sorted(counts.items()))
    con.executemany("INSERT INTO meta VALUES (?, ?)", [("version", VERSION), ("built", time.strftime("%Y-%m-%d %H:%M")),
                                                       ("sources", json.dumps([SOURCES[k]["name"] for k in paths if k in SOURCES]))])
    con.commit()
    con.close()
    with _lock:
        if _local.con is not None and _local.path == dest:
            _local.con.close()
            _local.con = None
    os.replace(tmp, dest)
    return {p: counts.get(p, 0) for p in (COMMON, 1, 2, 3)}


def install(progress) -> dict:
    """Each source downloaded (checked against its SHA-256), the dictionary built, the downloads
    deleted; then your own words (part 4) built, as you'd ask Rebuild for."""
    from .languagetool import _download
    os.makedirs(folder(), exist_ok=True)
    free_mb = shutil.disk_usage(folder()).free / 1e6
    if free_mb < NEED_MB:
        raise RuntimeError(f"There isn't room: the scientific dictionary needs {NEED_MB} MB free while it's built, and {free_mb:.0f} MB is")
    work = os.path.join(folder(), "downloads")
    os.makedirs(work, exist_ok=True)
    paths, lo = {}, 0.0
    total = sum(s["mb"] for s in SOURCES.values())
    try:
        for key, s in SOURCES.items():
            hi = lo + 0.6 * s["mb"] / total
            dest = os.path.join(work, os.path.basename(s["url"]))
            if not os.path.isfile(dest):
                _download(s["url"], dest, progress, f"Downloading {s['name'].split(' (')[0]}", lo, hi, sha256=s["sha256"])
            paths[key] = dest
            lo = hi
        progress.begin("Building the dictionary", 0.6, 1.0)
        build(paths, db_path(), progress)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    return status()


# ---------------------------------------------------------------------------------------------
# 4. Your own words (part 4)

_MD_JUNK = re.compile(r"\$\$.*?\$\$|\$[^$\n]*\$|\[@[^\]]*\]|@\w[\w:.-]*|\{[^{}\n]*\}|https?://\S+|www\.\S+|\S+@\S+\.\w+|<[^>]+>|`[^`]*`", re.S)


def gather(texts: list[str], references: list[str], english: dict[str, int] | None = None) -> dict[str, int]:
    """Terms that recur in your writing (texts: your documents' Markdown) and your library
    (references: titles, abstracts, keywords), each with how often: twice in your references
    (published, proofread text) or three times in your documents. Not kept: common English (the
    checker knows it), a word one letter from a common English word, a word your documents use
    that's one letter from a word used five times as often (a typo of it: "chromoanagensis" beside
    "chromoanagenesis"), or one in capitals throughout."""
    english = english or {}
    guard = TypoGuard(english)
    doc, ref = Words(min_len=4, titles=False), Words(min_len=4, titles=False)
    # (counted by paragraphs: a word in three paragraphs recurs; by references: in two. Placeholder
    # text, "Lorem ipsum…", isn't anyone's words)
    for t in texts:
        for para in re.split(r"\n\s*\n", _MD_JUNK.sub(" ", t or "")):
            if not re.search(r"lorem ipsum|consectetur adipiscing", para, re.I):
                doc.add_term(para)
    for t in references:
        ref.add_term(t or "")
    found = {form: n for form, n in ref.entries(2).items() if form.lower() not in guard.english}
    # (each word under itself and each of its one-letter-short forms: its neighbours share one)
    counts: Counter = Counter()
    for w, n in list(doc.count.items()) + list(ref.count.items()):
        counts[w] += n
    near: dict[str, list[str]] = defaultdict(list)
    for w in counts:
        for d in _deletes(w) | {w}:
            near[d].append(w)
    for form, n in doc.entries(3).items():
        low = form.lower()
        if form in found or low in guard.english or guard.risky(low):
            continue
        others = {o for d in _deletes(low) | {low} for o in near.get(d, ())} - {low}
        if any(counts[o] >= 5 * n for o in others):
            continue
        found[form] = n
    return found


def english_words() -> dict[str, int]:
    """SCOWL's common words (lowercase) and their sizes, from the installed dictionary; empty
    before it's installed."""
    if not available():
        return {}
    size = {7: 10, 6: 20, 5: 35, 4: 40, 3: 50}
    return {w: size.get(n, 50) for w, n in _db().execute("SELECT low, weight FROM words WHERE part = 0")}


def build_mine(texts: list[str], references: list[str], documents: int = 0) -> dict:
    """Your own words gathered and saved (part 4)."""
    words = gather(texts, references, english_words())
    os.makedirs(folder(), exist_ok=True)
    data = {"built": time.strftime("%Y-%m-%d %H:%M"), "documents": documents, "references": len(references),
            "words": dict(sorted(words.items(), key=lambda kv: -kv[1]))}
    tmp = mine_path() + ".part"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False)
    os.replace(tmp, mine_path())
    _local.mine = None
    return {"words": len(words), "documents": documents, "references": len(references)}


def reference_texts(items: list[dict]) -> list[str]:
    """A library's references (CSL JSON) as text: each title, abstract and keywords."""
    out = []
    for it in items or []:
        kw = it.get("keyword") or ""
        if isinstance(kw, list):
            kw = " ".join(map(str, kw))
        out.append(". ".join(str(it.get(k) or "") for k in ("title", "abstract")) + ". " + str(kw))   # (each starts a sentence)
    return out


# ---------------------------------------------------------------------------------------------
# 5. A small sample of each source, in its own format (the in-app self-test's dictionary)

def sample_sources(dest: str) -> dict[str, str]:
    os.makedirs(dest, exist_ok=True)
    paths = {k: os.path.join(dest, os.path.basename(s["url"])) for k, s in SOURCES.items()}
    with open(paths["scowl"], "w", encoding="utf-8") as fh:
        fh.write("35 [12dicts]: the <det>\n\n35 [12dicts]: receive <v>: received, receives\n\n35 [12dicts]: tree <n>: trees\n")
    with open(paths["mesh"], "w", encoding="utf-8") as fh:
        fh.write("*NEWRECORD\nMH = Kinetochores\nENTRY = Kinetochore\n\n*NEWRECORD\nMH = Aneuploidy\n\n*NEWRECORD\nMH = Haplotypes\nENTRY = Haplotype\n")
    with gzip.open(paths["go"], "wt", encoding="utf-8") as fh:
        json.dump({"graphs": [{"nodes": [{"lbl": "kinetochore assembly", "type": "CLASS", "meta": {}}]}]}, fh)
    with gzip.open(paths["chebi"], "wt", encoding="utf-8") as fh:
        fh.write("id\tname\tstars\n1\tglucosinolate\t3\n")
    with zipfile.ZipFile(paths["taxonomy"], "w") as z:
        z.writestr("nodes.dmp", "11\t|\t1\t|\tgenus\t|\n12\t|\t11\t|\tspecies\t|\n")
        z.writestr("names.dmp", "11\t|\tBetula\t|\t\t|\tscientific name\t|\n12\t|\tBetula pendula\t|\t\t|\tscientific name\t|\n")
    return paths
