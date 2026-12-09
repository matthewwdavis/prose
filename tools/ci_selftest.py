"""Reads what `PROSE_SMOKE=1 python -m prose` printed (the editor's self-test in prose's window) and
says whether it passed: every check passed and no errors in the page. For the tests workflow
(.github/workflows/tests.yml); also usable by hand:  python tools/ci_selftest.py selftest.txt"""
from __future__ import annotations

import json
import sys


def verdict(text: str) -> tuple[bool, list[str]]:
    """Whether the self-test's output is a pass, and the lines that say why not."""
    result = errors = None
    for line in text.splitlines():
        if line.startswith("SELFTEST {") or line == "SELFTEST null":
            result = json.loads(line[len("SELFTEST "):])
        elif line.startswith("ERRORS ["):
            errors = json.loads(line[len("ERRORS "):])
    if result is None:
        return False, ["the self-test didn't finish (no SELFTEST result: see the output above)"]
    why = []
    for f in result.get("failed") or []:
        if isinstance(f, dict):
            detail = f.get("detail") or f.get("error") or ""
            why.append(f"failed: {f.get('name')}" + (f": {detail}" if detail else ""))
        else:
            why.append(f"failed: {f}")
    for e in errors or []:
        why.append(f"error in the page: {e}")
    # (parts of checks this machine can't try, each with why: said, never left out silently; not failures)
    for sk in result.get("skipped") or []:
        print(f"skipped here: {sk.get('name')}: {sk.get('what')} ({sk.get('why')})")
    print(f"self-test: {result.get('passed')} of {result.get('total')} passed; {len(errors or [])} errors in the page"
          + (f"; {len(result['skipped'])} part{'' if len(result['skipped']) == 1 else 's'} skipped on this machine (above)" if result.get("skipped") else ""))
    return not why and result.get("total", 0) > 0 and result.get("passed") == result.get("total"), why


def main(argv: list[str]) -> int:
    with open(argv[1], encoding="utf-8", errors="replace") as fh:
        ok, why = verdict(fh.read())
    for line in why:
        print(line)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
