"""The journals moved from hand-kept Python tables into journal files (_labapp/builtin_journals,
2026-11-17) without changing anything they make prose do: tests/journal_snapshot.py takes the same
snapshot it took before the move (tests/data/journal_snapshot.json: at dcd28e8, then again at
main a1fef76 with journal-groups' publishers) and they must match
byte for byte: journal_meta/public() for every journal, its Typst variables, the sample's LaTeX
package and Word export, Check for Submission's findings, the CSL corrections, the Word layouts.

Only the order of the keys of the module's lookup tables (FIGURE_REFS, LEGENDS ...: the files' order
now) may differ: nothing reads them in order. A deliberate change to a journal takes the snapshot
again: python tests/journal_snapshot.py --write."""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORDER_FREE = ("csl_overrides", "layouts", "FIGURE_REFS", "LEGENDS", "SUPPLEMENT", "ABBREVIATIONS", "TABLE_NOTES", "COVER_LETTER",
              "STRUCTURE", "SUBMISSION", "STATEMENTS", "LIMITS", "HOUSE_STYLE", "HOUSE_FROM", "STATEMENT_SOURCES")


def deliberate(before: dict) -> dict:
    """The one change made on purpose since the snapshot: Cell's and The Plant Cell's rule that each
    supplementary figure's legend names its main figure moved from editor/src/check.js (where it was
    keyed by the journals' keys) into their files, supplement.legend_link. Check's findings are the
    same; the journals' data gains the field."""
    t = before["tables"]
    for key, link in (("cell", "related"), ("plant_cell", "supports")):
        for where in (t["public"][key]["supplement"], t["journals"][key]["supplement"], t["SUPPLEMENT"][key], t["each"][key]["supplement"]):
            where["legend_link"] = link
    # Every journal's statement forms gain its CRediT policy ("credit": prose/data/contributions.json,
    # 2026-12, for the CRediT block); nothing else in its data, pages or exports changes
    from prose import journals
    for key in t["public"]:
        policy = journals.credit_policy(key, t["public"][key]["statements"])
        t["public"][key]["statements"]["credit"] = policy
        t["each"][key]["statements"]["credit"] = dict(policy)
    # Every journal's supplement says how it names Extended Data tables ("extended_tbl", 2026-12-09:
    # supplementary figures and tables placed in the text, numbered on their own: Nature's Extended
    # Data Table 1, the others none) and whether its Supplementary Information's figures are Extended
    # Data figures ("si_extended": Nature's alone); bioRxiv and General gain Extended Data of their
    # own, for a heading naming it. General's supplementary figures and tables are named as its main
    # ones are ("Figure S1" in the text, "Supplementary Figure S1" over the legend; before, Nature's
    # "Supplementary Fig. 1"). The journals' data only: the sample has no supplementary figure or
    # table, so its pages and exports don't change
    changed = {"extended_tbl", "si_extended"}
    for key in t["public"]:
        own = changed | ({"extended", "fig", "tbl"} if key in ("general", "biorxiv_monroe") else set())
        for where, now in ((t["public"][key]["supplement"], journals.public()[key]["supplement"]),
                           (t["journals"][key]["supplement"], journals.JOURNALS[key]["supplement"]),
                           (t["each"][key]["supplement"], journals.supplement_spec(key))):
            # (in its place among the others, as the journal's data has it)
            kept = {k: (json.loads(json.dumps(now[k])) if k in own else where[k]) for k in now if k in where or k in own}
            kept.update({k: v for k, v in where.items() if k not in kept})
            where.clear()
            where.update(kept)
    for key in ("nature", "general", "biorxiv_monroe"):
        t["SUPPLEMENT"][key] = json.loads(json.dumps(journals.SUPPLEMENT[key]))
    # Every journal's public data gains how it marks authors who contributed equally ("equal":
    # prose/data/equal_contribution.json, 2026-12-09, for Document Info's "Contributed equally");
    # nothing else in its data, pages, exports or Check changes for a document without such authors
    for key in t["public"]:
        t["public"][key]["equal"] = journals.equal_policy(key)
    return before


def without_missing_fonts(snap: dict) -> dict:
    """The Word export places figures by measuring the text in the journal's fonts (wordpages.py),
    so a journal whose font this computer doesn't have (Palatino, the cover letter's, on Windows
    and Linux: measured in a look-alike there) can't make the Mac's document.xml byte for byte:
    that one hash isn't compared there."""
    from prose import journals, wordpages
    have = {fam for fam, _bold, _italic in wordpages.font_index()}
    for key, j in journals.JOURNALS.items():
        fonts = {st["font"].lower() for st in (j.get("styles") or {}).values() if st.get("font")}
        if fonts - have and key in snap["word"]:
            snap["word"][key].pop("document.xml", None)
    return snap


def canonical(snap: dict) -> str:
    for name in ORDER_FREE:
        if name in snap["tables"]:
            snap["tables"][name] = dict(sorted(snap["tables"][name].items()))
    return json.dumps(snap, ensure_ascii=False, indent=1)


def test_every_journal_does_exactly_what_it_did_before_the_journal_files(tmp_path):
    out = tmp_path / "now.json"
    script = (f"import sys, json; sys.path.insert(0, {os.path.join(ROOT, 'tests')!r}); import journal_snapshot as s; "
              f"open({str(out)!r}, 'w', encoding='utf-8').write(json.dumps(s.snapshot(), ensure_ascii=False))")
    env = {**os.environ, "PYTHONPATH": ROOT}
    subprocess.run([sys.executable, "-c", script], check=True, env=env, cwd=ROOT, timeout=900)
    now = without_missing_fonts(json.loads(out.read_text(encoding="utf-8")))
    before = without_missing_fonts(deliberate(json.load(open(os.path.join(ROOT, "tests", "data", "journal_snapshot.json"), encoding="utf-8"))))
    if canonical(before) != canonical(now):
        sys.path.insert(0, os.path.join(ROOT, "tests"))
        from journal_snapshot import differences
        raise AssertionError("\n".join(differences(before, now)))
