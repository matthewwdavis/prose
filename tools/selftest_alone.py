#!/usr/bin/env python3
"""Each of the editor's self-test checks run on its own, in a prose of its own (a fresh settings and
cache folder each time), to find the checks that pass only after others have run: a check that
needs a document, a dictionary or a render another check made has to make it itself (27 Nov 2026:
three such checks failed when run alone, and looked like breakages that weren't).

    python tools/selftest_alone.py                    # every check (about 190 launches, an hour or two)
    python tools/selftest_alone.py --only "spelling"  # the checks with these words in their names
    python tools/selftest_alone.py --out results.json # where the results go (and are taken up again from)
    python tools/selftest_alone.py --failed-from results.json --out again.json   # only those that failed there

Results go to a JSON file as each check finishes ({name: {ok, detail, seconds}}), so a run stopped
part-way goes on from where it was; --again runs every check again. A summary is printed at the end
and written beside the JSON (.md): the checks that failed alone, each with what it said.

On a Mac only (the checks' real clicks and keys are the Mac's); run from the project folder, with the
editor built (cd editor && node build.mjs)."""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from prose._labapp import selftestqueue   # noqa: E402
SELFTEST = os.path.join(ROOT, "editor", "src", "selftest.js")


def check_names(path: str = SELFTEST) -> list[str]:
    """Every check's name, in order (each is a plain string: await check("…", …)); then those kept in
    modules of their own beside it (selftest-terms.js)."""
    with open(path, encoding="utf-8") as fh:
        src = fh.read()
    if path == SELFTEST:
        folder = os.path.dirname(path)
        for name in sorted(os.listdir(folder)):
            if name.startswith("selftest-") and name.endswith(".js"):
                with open(os.path.join(folder, name), encoding="utf-8") as fh:
                    src += "\n" + fh.read()
    return [json.loads(f'"{m.group(1)}"') for m in re.finditer(r'await check\("((?:[^"\\]|\\.)*)"', src)]


def run_one(name: str, limit: int = 300) -> dict:
    """One check alone: {ok, detail, seconds}, once it's its turn among this computer's self-tests"""
    with selftestqueue.wait_turn("prose", only="=" + name):
        return _run_one(name, limit)


def _run_one(name: str, limit: int) -> dict:
    started = time.monotonic()
    scratch = tempfile.mkdtemp(prefix="prose-alone-")
    try:
        env = {**os.environ, "PYTHONPATH": ROOT, "PROSE_SMOKE": "1", "PROSE_SMOKE_LIMIT": str(limit),
               "PROSE_SMOKE_CHECKS_ONLY": "1", "PROSE_SELFTEST_ONLY": "=" + name,
               "PROSE_HOME": os.path.join(scratch, "home"), "PROSE_CACHE": os.path.join(scratch, "cache"),
               "PROSE_TEMPLATES": os.environ.get("PROSE_TEMPLATES", os.path.expanduser("~/Library/Application Support/prose/templates"))}
        try:
            out = subprocess.run([os.path.join(ROOT, "bin", "prose")], cwd=ROOT, env=env, capture_output=True, text=True,
                                 timeout=limit + 120).stdout
        except subprocess.TimeoutExpired as exc:
            out = (exc.stdout or b"").decode("utf-8", "replace") if isinstance(exc.stdout, bytes) else (exc.stdout or "")
        line = next((ln for ln in out.splitlines() if ln.startswith("SELFTEST {")), None)
        if not line:
            tail = next((ln for ln in reversed(out.splitlines()) if ln.startswith("SELFTEST")), "no SELFTEST line")
            return {"ok": False, "detail": f"didn't finish: {tail[:300]}", "seconds": round(time.monotonic() - started)}
        res = json.loads(line[len("SELFTEST "):])
        if res.get("total", 0) != 1:
            return {"ok": False, "detail": f"ran {res.get('total')} checks, not 1 (the name matched another's?)", "seconds": round(time.monotonic() - started)}
        failed = (res.get("failed") or []) + (res.get("errors") or [])
        first = failed[0] if failed else {}   # (a check, or an error's own words)
        detail = "" if not failed else str(first.get("detail") or first.get("error") or first if isinstance(first, dict) else first)[:1200]
        return {"ok": not failed, "detail": detail, "seconds": round(time.monotonic() - started)}
    finally:
        shutil.rmtree(scratch, ignore_errors=True)


def summary(results: dict, names: list[str]) -> str:
    bad = [n for n in names if n in results and not results[n]["ok"]]
    done = sum(1 for n in names if n in results)
    lines = [f"# Self-test checks run alone", "", f"{done} of {len(names)} checks run; {done - len(bad)} passed alone, {len(bad)} failed alone.", ""]
    for n in bad:
        lines += [f"- **{n}**", f"  {results[n]['detail']}"]
    return "\n".join(lines) + "\n"


def main() -> int:
    if sys.platform != "darwin":
        print("a Mac only: the checks' real clicks and keys are the Mac's")
        return 2
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="", help="only the checks with these words in their names")
    ap.add_argument("--out", default=os.path.join(ROOT, "selftest-alone.json"))
    ap.add_argument("--again", action="store_true", help="run every check again, not only those not run yet")
    ap.add_argument("--limit", type=int, default=300, help="seconds a check may take")
    ap.add_argument("--failed-from", default="", help="only the checks that failed alone in these results")
    args = ap.parse_args()
    names = [n for n in check_names() if args.only.lower() in n.lower()]
    if args.failed_from:
        with open(args.failed_from, encoding="utf-8") as fh:
            earlier = json.load(fh)
        names = [n for n in names if n in earlier and not earlier[n]["ok"]]
    results = {}
    if os.path.exists(args.out) and not args.again:
        with open(args.out, encoding="utf-8") as fh:
            results = json.load(fh)
    todo = [n for n in names if n not in results]
    print(f"{len(names)} checks, {len(todo)} to run", flush=True)
    for k, name in enumerate(todo, 1):
        r = run_one(name, args.limit)
        results[name] = r
        with open(args.out + ".tmp", "w", encoding="utf-8") as fh:
            json.dump(results, fh, indent=1, ensure_ascii=False)
        os.replace(args.out + ".tmp", args.out)
        print(f"[{k}/{len(todo)}] {'ok  ' if r['ok'] else 'FAIL'} {r['seconds']:4d} s  {name[:100]}", flush=True)
    text = summary(results, names)
    with open(os.path.splitext(args.out)[0] + ".md", "w", encoding="utf-8") as fh:
        fh.write(text)
    print(text)
    return 0 if all(results[n]["ok"] for n in names if n in results) else 1


if __name__ == "__main__":
    sys.exit(main())
