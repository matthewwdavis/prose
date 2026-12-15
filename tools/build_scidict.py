"""Build prose's scientific dictionary (prose/scidict.py) from its open sources, as prose does the
first time it's wanted, and check it.

    python tools/build_scidict.py --sources DIR --out scidict.sqlite   # files already downloaded
    python tools/build_scidict.py --download DIR --out scidict.sqlite  # downloaded into DIR first

DIR holds each source under its published file name (see scidict.SOURCES); with --download each
is fetched from its publisher and checked against its SHA-256. The build then checks the sanity
words (unflagged) and the plain typos (never taken), and prints each part's count and the file's
SHA-256. With --mine, your own words (part 4) are gathered from the prose documents (.pwf, .prose) and .bib/
.json libraries given."""
from __future__ import annotations

import argparse
import hashlib
import os
import sys
import urllib.request

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))

from prose import scidict  # noqa: E402

SANITY = [("aneuploidy", ""), ("heterozygosity", ""), ("chromoanagenesis", ""), ("chromothripsis", ""), ("trisomy", ""),
          ("Betula", ""), ("haplotype", ""), ("kinetochore", ""), ("µmol", ""), ("pendula", "Betula"), ("pendula", "B.")]


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def fetch(folder: str) -> None:
    os.makedirs(folder, exist_ok=True)
    for key, s in scidict.SOURCES.items():
        dest = os.path.join(folder, os.path.basename(s["url"]))
        if not os.path.isfile(dest):
            print(f"downloading {key}: {s['url']}")
            req = urllib.request.Request(s["url"], headers={"User-Agent": "prose (dictionary build)"})
            with urllib.request.urlopen(req, timeout=120) as resp, open(dest + ".part", "wb") as out:
                while block := resp.read(1 << 20):
                    out.write(block)
            os.replace(dest + ".part", dest)
        got = sha256(dest)
        if got != s["sha256"]:
            sys.exit(f"{key}: checksum {got} isn't the published {s['sha256']}")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    src = ap.add_mutually_exclusive_group(required=True)
    src.add_argument("--sources", help="a folder holding the sources' files")
    src.add_argument("--download", help="a folder to download the sources into first")
    ap.add_argument("--out", required=True, help="the dictionary file to write")
    ap.add_argument("--mine", nargs="*", default=None, help="prose documents, .pwf or .prose (and .bib or CSL .json libraries) for part 4")
    args = ap.parse_args(argv)
    folder = args.sources or args.download
    if args.download:
        fetch(folder)
    paths = {k: os.path.join(folder, os.path.basename(s["url"])) for k, s in scidict.SOURCES.items()}
    missing = [k for k, p in paths.items() if not os.path.isfile(p)]
    if missing:
        sys.exit(f"missing sources: {', '.join(missing)} (in {folder})")
    counts = scidict.build(paths, args.out)
    # Checks: as prose would look words up in this file
    scidict.db_path = lambda: os.path.abspath(args.out)   # noqa: E731 (this run's file)
    if args.mine is not None:
        from prose import constants, docfile, pandoc_io
        texts, refs = [], []
        for p in args.mine:
            if constants.is_document(p):
                texts.append(docfile.load(p, None)["markdown"])
            elif p.endswith(".bib"):
                refs += scidict.reference_texts(pandoc_io.bibtex_to_csljson(open(p, encoding="utf-8").read()))
            elif p.endswith(".json"):
                import json
                refs += scidict.reference_texts(json.load(open(p, encoding="utf-8")))
        words = scidict.gather(texts, refs, scidict.english_words())
        print(f"part 4 (from {len(texts)} documents, {len(refs)} references): {len(words)} words")
    bad = [w for w, ok in zip(SANITY, scidict.known([list(x) for x in SANITY])) if not ok]
    typos = [w for w, ok in zip(sorted(scidict.TYPOS), scidict.known(sorted(scidict.TYPOS))) if ok]
    for part, n in counts.items():
        print(f"part {part} ({scidict.PARTS.get(part, 'common English')}): {n} words")
    print(f"{args.out}: {os.path.getsize(args.out) / 1e6:.1f} MB, sha256 {sha256(args.out)}")
    if bad or typos:
        print(f"FAILED: sanity words flagged {bad}; typos taken {typos}")
        return 1
    print("sanity words known, plain typos not")
    return 0


if __name__ == "__main__":
    sys.exit(main())
