"""tools/ci_selftest.py: the CI's verdict on the self-test's output, and the parts of checks a test
machine can't try said in its log (never left out silently)."""
import importlib.util
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location("ci_selftest", os.path.join(ROOT, "tools", "ci_selftest.py"))
ci = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ci)


def out(result, errors=()):
    return "SELFTEST 1 s: a check\nSELFTEST " + json.dumps(result) + "\nERRORS " + json.dumps(list(errors)) + "\n"


def test_all_passed():
    ok, why = ci.verdict(out({"passed": 3, "total": 3, "failed": []}))
    assert ok and why == []


def test_a_failure_and_a_page_error_fail_it():
    ok, why = ci.verdict(out({"passed": 2, "total": 3, "failed": [{"name": "Find", "detail": "{}"}]}, ["boom"]))
    assert not ok
    assert why == ["failed: Find: {}", "error in the page: boom"]


def test_no_result_fails_it():
    ok, why = ci.verdict("SELFTEST still running after 1500 s\nSELFTEST null\nERRORS []\n")
    assert not ok and "didn't finish" in why[0]


def test_skipped_parts_are_said_and_pass(capsys):
    skipped = [{"name": "The zoom box", "what": "a click elsewhere sets the zoom typed", "why": "no keyboard focus"}]
    ok, why = ci.verdict(out({"passed": 3, "total": 3, "failed": [], "skipped": skipped}))
    assert ok and why == []
    said = capsys.readouterr().out
    assert "skipped here: The zoom box: a click elsewhere sets the zoom typed (no keyboard focus)" in said
    assert "1 part skipped on this machine" in said
