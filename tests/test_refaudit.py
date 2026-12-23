"""prose's citation audit (prose/refaudit.py on labapp's verify.py): the details pass with a stand-in
registry, the marks and the count, Replace with the Registry's Record, Dismiss, Approve by Hand, and the
comparison Use Mine and Combine show. Made-up papers and names only."""
import copy
import time

from prose import refaudit

REG = {"source": "crossref", "doi": "10.5555/quill.2021.1", "type": "article-journal", "registry_type": "journal-article",
       "title": "Branching in an imaginary orchard", "subtitle": [],
       "author": [{"family": "Quill", "given": "Amara"}, {"family": "Ferrow", "given": "Bastian"}],
       "container": ["Journal of Imaginary Botany"], "container_short": ["J. Imag. Bot."],
       "volume": "12", "issue": "3", "page": "101-109", "article_number": None,
       "date_print": [2021, 5, 1], "date_online": [2021, 4, 2], "date_issued": [2021, 5, 1], "date_posted": None,
       "date_created": [2021, 4, 1], "issn": [], "publisher": "Imaginary Press", "version": None,
       "relations": {}, "updates": []}


def record(**over):
    r = {"id": "Quill2021", "type": "article-journal", "title": "Branching in an imaginary orchard",
         "author": [{"family": "Quill", "given": "Amara"}, {"family": "Ferrow", "given": "Bastian"}],
         "container-title": "Journal of Imaginary Botany", "container-title-short": "J. Imag. Bot.",
         "volume": "12", "issue": "3", "page": "101-109", "issued": {"date-parts": [[2021]]},
         "DOI": "10.5555/quill.2021.1"}
    r.update(over)
    return r


def fetched_now() -> str:
    """The time a registry answered, as labapp's fetcher stamps it (an answer of unknown age can't mark)."""
    import datetime as dt
    return dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def fetch_of(reg):
    return lambda doi: {**copy.deepcopy(reg), "fetched": fetched_now()} if doi.lower() == reg["doi"] else "not-found"


def run(records, reg=REG):
    from prose._labapp.references import verify
    return refaudit._render_all(verify.audit_many(records, fetch_of(reg)))


def test_quick_is_the_rules_only_and_says_the_count():
    got = refaudit.quick([record(), record(id="Other", DOI=None, title="A note on nothing")])
    assert len(got["reports"]) == 2
    assert all(r["registry_status"] in ("not-asked", "no-doi") for r in got["reports"])
    assert got["summary"]["lineText"] == "0 of 2 verified"
    assert got["summary"]["attentionText"] == "2 need checking"
    assert all(isinstance(f["text"], str) and f["text"] for r in got["reports"] for f in r["findings"])


def test_a_clean_record_is_marked_and_its_mark_goes_when_what_prints_changes():
    rec = record()
    res = run([rec])
    rep = res["reports"][0]
    assert rep["registry_status"] == "agreed", rep["findings"]
    marks = refaudit.mark_clean([rec], [rep], "Tester")
    assert [m["key"] for m in marks] == ["Quill2021"]
    marked = marks[0]["record"]
    st = refaudit.state([marked])
    assert st["by_key"]["Quill2021"]["status"] == "verified"
    assert st["summary"]["lineText"] == "1 of 1 verified" and st["summary"]["need_checking"] == 0
    # (any change to what prints: the mark stays, but no longer valid)
    edited = {**marked, "volume": "13"}
    assert refaudit.state([edited])["by_key"]["Quill2021"]["status"] == "changed"
    assert refaudit.state([edited])["summary"]["attentionText"] == "1 needs checking"


def test_replace_with_the_registry_takes_only_the_ticked_fields_and_marks_when_nothing_is_left():
    rec = record(volume="21", page="110-119")
    rep = run([rec])["reports"][0]
    assert rep["registry_status"] == "differs"
    rows = refaudit.rows(rec, rep)
    fields = {r["field"]: r for r in rows}
    assert {"volume", "page"} <= set(fields)
    assert fields["volume"]["storedShown"] == "21" and fields["volume"]["proposedShown"] == "12"
    # (one field only: the other stays, and the record isn't marked)
    one = refaudit.apply(rec, rep, {"volume": fields["volume"]["proposed"]}, "Tester")
    assert one["record"]["volume"] == "12" and one["record"]["page"] == "110-119"
    assert refaudit.state([one["record"]])["by_key"]["Quill2021"]["status"] == "unverified"
    both = refaudit.apply(rec, rep, {f: fields[f]["proposed"] for f in ("volume", "page")}, "Tester")
    assert both["record"]["page"] == "101-109"
    assert refaudit.state([both["record"]])["by_key"]["Quill2021"]["status"] == "verified"


def test_dismiss_keeps_the_details_and_marks_when_nothing_else_is_open():
    rec = record(issue="4")
    rep = run([rec])["reports"][0]
    open_ = [f for f in rep["findings"] if not f["dismissed"]]
    assert [f["field"] for f in open_] == ["issue"], open_
    got = refaudit.dismiss(rec, rep, open_[0]["sig"], "Tester", "the printed issue says 4")
    assert got["record"]["issue"] == "4"
    assert refaudit.state([got["record"]])["by_key"]["Quill2021"]["status"] == "verified"
    assert refaudit.dismiss(rec, rep, "no-such-sig", "Tester")["error"]


def test_approve_by_hand_only_for_a_source_no_registry_knows():
    report = {"id": "Grower2018", "type": "report", "title": "Notes for growers on imaginary blight",
              "author": [{"literal": "Imaginary Growers Board"}], "issued": {"date-parts": [[2018]]},
              "publisher": "Imaginary Growers Board", "URL": "https://example.org/notes.pdf"}
    rep = run([report])["reports"][0]
    assert rep["registry_status"] == "no-doi"
    got = refaudit.approve(report, rep, "Tester", "read the PDF")
    assert "error" not in got, got
    st = refaudit.state([got["record"]])["by_key"]["Grower2018"]
    assert st["status"] == "verified" and st["how"] == "hand"
    # (a record its registry knows and disagrees with can't be approved by hand)
    wrong = record(volume="21")
    assert "error" in refaudit.approve(wrong, run([wrong])["reports"][0], "Tester", "")


def test_a_clean_record_says_its_registry_confirmed_every_printed_detail():
    """labapp's mark v2: the References pane and Check References say how a mark was earned and what it
    covered (mark_view), and the count how many rest on a person."""
    marked = refaudit.mark_clean([record()], [run([record()])["reports"][0]], "Tester")[0]["record"]
    v = refaudit.state([marked])["by_key"]["Quill2021"]
    assert v["how"] == "audit" and v["personFields"] == [] and not v["old"]
    assert {"Authors", "Title", "Journal", "Short journal name", "Volume", "Issue", "Pages", "Year"} <= set(v["registryFields"])
    assert v["registry"]["doi"] == "10.5555/quill.2021.1" and v["registry"]["fetched"]
    summary = refaudit.state([marked])["summary"]
    assert summary["ways"] == {"audit": 1, "audit+hand": 0, "hand": 0} and summary["waysText"] == "1 by the two indexes alone"


def test_details_the_registry_cant_confirm_are_each_ticked_by_a_person():
    """registry-cannot-confirm: the registry gives no short journal name, so the record can't be marked
    until a person confirms that detail, shown with the value the reference holds and never ticked for
    them (Confirm These Details: refaudit.js). Dismiss and Approve by Hand don't settle it unseen; the
    confirmation holds while the record prints as it was."""
    reg = {**REG, "container_short": []}
    rec = record()
    rep = run([rec], reg)["reports"][0]
    need = [f for f in rep["findings"] if f["id"] == "registry-cannot-confirm"]
    assert len(need) == 1 and need[0]["fields"] == ["container-title-short"] and not need[0]["dismissed"]
    assert need[0]["confirm"] == [{"field": "container-title-short", "label": "Short journal name", "storedShown": "J. Imag. Bot."}]
    assert "(Short journal name)" in need[0]["text"]
    assert rep["registry_status"] == "agreed" and not rep["can_mark"]
    assert "Short journal name" in rep["checkedShown"]["unconfirmed"] or "Short journal name" in rep["checkedShown"].get("open", [])
    assert refaudit.mark_clean([rec], [rep], "Tester") == []
    # (not set aside unseen)
    assert "error" in refaudit.dismiss(rec, rep, need[0]["sig"], "Tester")
    assert "error" in refaudit.approve(rec, rep, "Tester", "read it")
    # (every listed detail ticked, and what it was checked against)
    assert "error" in refaudit.confirm(rec, rep, [], "Tester", "the journal's cover")
    assert "error" in refaudit.confirm(rec, rep, ["container-title-short"], "Tester", "")
    got = refaudit.confirm(rec, rep, ["container-title-short"], "Tester", "the journal's cover")
    assert "error" not in got, got
    v = refaudit.state([got["record"]])["by_key"]["Quill2021"]
    assert v["status"] == "verified" and v["how"] == "audit+hand"
    assert v["personFields"] == ["Short journal name"] and "Short journal name" not in v["registryFields"] and "Title" in v["registryFields"]
    assert refaudit.state([got["record"]])["summary"]["waysText"] == "1 with details a person confirmed against the source"
    # (the confirmation holds for the record as it was: a new short name needs confirming again)
    edited = {**got["record"], "container-title-short": "J. Imag. Botany"}
    again = refaudit.reaudit(edited, got["report"])
    assert any(f["id"] == "registry-cannot-confirm" and not f["dismissed"] for f in again["findings"])


def test_a_registry_answer_more_than_a_day_old_marks_nothing():
    """A stale answer (labapp's REGISTRY_MAX_AGE, 24 h) can't mark: the report says so (registry_stale),
    and Check References asks for the check to be run again."""
    import datetime as dt
    old = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=2)).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    from prose._labapp.references import verify
    rec = record()
    rep = refaudit._render_all(verify.audit_many([rec], lambda doi: {**copy.deepcopy(REG), "fetched": old}))["reports"][0]
    assert rep["registry_stale"] is True and rep["can_mark"] is False
    assert refaudit.mark_clean([rec], [rep], "Tester") == []
    assert run([rec])["reports"][0]["registry_stale"] is False


def test_a_mark_of_the_first_format_no_longer_counts_and_is_said():
    """Marks made before every printed detail had to be confirmed (labapp MARK_FORMAT 1) read as not
    verified; the pane says why (mark_view "old"), and the count how many."""
    from prose._labapp.references import verify
    rec = record(_verify={"mark": {"v": 1, "how": "audit", "by": "Tester", "when": "2026-12-10",
                                   "fingerprint": verify.fingerprint(verify.csl_of(record()), 1)}})
    st = refaudit.state([rec])
    assert st["by_key"]["Quill2021"]["status"] == "earlier-rules" and st["by_key"]["Quill2021"]["old"] is True
    assert st["summary"]["verified"] == 0 and st["by_key"]["Quill2021"]["olderRules"] is False   # (said once, as "old")
    assert st["summary"]["old"] == 1 and st["summary"]["need_checking"] == 1


def test_compare_shows_every_printed_field_and_a_verified_record_giving_way():
    rec = record()
    marked = refaudit.mark_clean([rec], [run([rec])["reports"][0]], "Tester")[0]["record"]
    other = {**rec, "title": "Branching in an imaginary <i>Quercus</i> orchard", "page": "101-110"}
    cmp = refaudit.compare(marked, other)
    assert [f["field"] for f in cmp["fields"]] == ["title", "page"]
    assert cmp["fields"][0]["after"] == "Branching in an imaginary <i>Quercus</i> orchard"   # (italics shown, not lost)
    assert cmp["downgrade"] is True and cmp["before"] == "verified"
    # (markup alone is a difference: a co-author's italics)
    assert [f["field"] for f in refaudit.compare(rec, {**rec, "title": "<i>Branching</i> in an imaginary orchard"})["fields"]] == ["title"]
    assert refaudit.compare(rec, copy.deepcopy(rec))["fields"] == []


# labapp 67d9ad9 (second review N2-N7): authors one by one, the DOI on its own, the year only ------

def test_authors_are_shown_one_by_one_and_only_a_kept_person_starts_ticked():
    """A name's missing full stop is proposed for that name only, and (labapp audit rules 11, fix c) it
    is the person's own tick: only the stops of initials are a house style's ("house-style"), never
    ticked for them; another proposal (every name as the registry gives it) is a row of its own, never
    ticked; the names that differ are marked."""
    from prose._labapp.references import verify
    r = record(author=[{"family": "Quill", "given": "Amara J"}, {"family": "Ferrow", "given": "bastian"}])
    reg = {**REG, "author": [{"family": "Quill", "given": "Amara J."}, {"family": "Ferrow", "given": "Bastian"}]}
    rep = refaudit._render(verify.audit(r, {**reg, "fetched": fetched_now()}))
    texts = [f["text"] for f in rep["findings"] + rep["suggestions"] if f["id"].startswith("author")]
    assert any("Author 1" in t and "Quill, Amara J." in t for t in texts) and any("Author 2" in t for t in texts)
    rows = [x for x in refaudit.rows(r, rep) if x["field"] == "author"]
    assert [x["ticked"] for x in rows] == [False, False] and rows[1]["alt"]
    assert rows[0]["tick"] == "person" and rows[0]["why"] == "house-style" and "house style" in rows[0]["whyText"]
    assert rows[0]["proposed"] == [{"family": "Quill", "given": "Amara J."}, {"family": "Ferrow", "given": "bastian"}]
    assert rows[0]["proposedShown"] == '<b class="ra-diff">Quill, Amara J.</b>; Ferrow, bastian'
    assert rows[1]["proposedShown"].count("ra-diff") == 2 and "every name" in rows[1]["label"]


def test_an_author_list_that_doesnt_align_shows_both_lists_and_nothing_ticked():
    """labapp 865e7ee (third review T1): another person in a place, or another order, is one finding;
    Check References shows both whole lists, the names that differ marked, and who is missing from
    which, before anyone keeps theirs; Replace offers the registry's list, never ticked."""
    from prose._labapp.references import verify
    reg = {**REG, "author": [*REG["author"], {"family": "Patel", "given": "Ada"}], "fetched": fetched_now()}
    r = record(author=[*REG["author"], {"family": "Green", "given": "Ada"}])
    rep = refaudit._render(verify.audit(r, reg))
    f = next(x for x in rep["findings"] if x["id"] == "authors-differ")
    assert "the registry's list has Patel, Ada, this one doesn't" in f["text"] and "this one has Green, Ada, the registry's doesn't" in f["text"]
    assert f["listsShown"] == {"stored": 'Quill, Amara; Ferrow, Bastian; <b class="ra-diff">Green, Ada</b>',
                               "registry": 'Quill, Amara; Ferrow, Bastian; <b class="ra-diff">Patel, Ada</b>'}
    assert [x["ticked"] for x in refaudit.rows(r, rep) if x["field"] == "author"] == [False]
    assert not any(x["id"] == "author-given" for x in rep["findings"] + rep["suggestions"])
    swapped = record(author=list(reversed(REG["author"])))
    f = next(x for x in refaudit._render(verify.audit(swapped, {**REG, "fetched": fetched_now()}))["findings"] if x["id"] == "authors-differ")
    assert f["text"].endswith("; the same names, in another order")


def test_a_tick_never_changes_a_person_or_a_doi_whatever_the_engine_says(monkeypatch):
    """Pre-ticked only what keeps every person and the same DOI: an engine row marked safe that would
    put another family name in an author's place, or another DOI in the record's, starts unticked."""
    from prose._labapp.references import verify
    r = record()
    rows = [{"field": "author", "label": "Authors", "stored": r["author"], "safe": True, "suggestion": False, "registry_may_be_wrong": False,
             "proposed": [{"family": "Ferrow", "given": "Bastian"}, {"family": "Quill", "given": "Amara"}]},
            {"field": "DOI", "label": "DOI", "stored": r["DOI"], "safe": True, "suggestion": False, "registry_may_be_wrong": False,
             "proposed": "10.5555/quill.2021.2"},
            {"field": "editor", "label": "Editors", "stored": [{"family": "Quill", "given": "A"}, {"literal": "others"}], "safe": True,
             "suggestion": False, "registry_may_be_wrong": False, "proposed": [{"family": "Quill", "given": "A."}, {"family": "Ferrow", "given": "B."}]}]
    monkeypatch.setattr(verify, "repair_proposal", lambda record, report: copy.deepcopy(rows))
    got = {x["field"]: x["ticked"] for x in refaudit.rows(r, {})}
    assert got == {"author": False, "DOI": False, "editor": True}   # (a list cut short: names added after it)
    rows[1]["proposed"], rows[0]["proposed"] = "10.5555/QUILL.2021.1", [{"family": "Quill", "given": "Amara"}]
    got = {x["field"]: x["ticked"] for x in refaudit.rows(r, {})}
    assert got["DOI"] is False and got["author"] is False   # (other capitals: offered, never ticked (labapp 9499a55); a person dropped)
    rows[1]["stored"], rows[1]["proposed"] = "doi: 10.5555/QUILL.2021.1", "10.5555/QUILL.2021.1"
    assert {x["field"]: x["ticked"] for x in refaudit.rows(r, {})}["DOI"] is True   # (the same DOI written bare)
    # (a date: ticked only when it prints the same year; another year never)
    rows[:] = [{"field": "issued", "label": "Year", "stored": {"date-parts": [[2021]]}, "safe": True, "suggestion": False,
                "registry_may_be_wrong": False, "proposed": {"date-parts": [[2020, 11]]}}]
    assert [x["ticked"] for x in refaudit.rows(r, {})] == [False]
    rows[0]["proposed"] = {"date-parts": [[2021, 5]]}
    assert [x["ticked"] for x in refaudit.rows(r, {})] == [True]


def test_a_doi_held_with_its_address_is_offered_clean_and_ticked():
    from prose._labapp.references import verify
    r = record(DOI="https://doi.org/10.5555/QUILL.2021.1")
    rep = refaudit._render(verify.audit(r, {**REG, "fetched": fetched_now()}))
    row = next(x for x in refaudit.rows(r, rep) if x["field"] == "DOI")
    # (the DOI alone; labapp's finding says and proposes it in lower case, 9d42ac0: a DOI's letters are one in any case)
    assert row["ticked"] and row["proposed"].lower() == "10.5555/quill.2021.1"
    done = refaudit.apply(r, rep, {"DOI": row["proposed"]}, "Ana")
    assert done["record"]["DOI"] == row["proposed"] and not any(f["id"] == "doi-form" for f in done["report"]["findings"])


def test_confirm_these_details_lists_only_the_names_no_one_has_confirmed():
    from prose._labapp.references import verify
    r = record(author=[{"family": "Quill", "given": "Amara"}, {"family": "Ferrow", "given": "Bastian"}])
    reg = {**REG, "author": [{"family": "Quill", "given": "A."}, {"family": "Ferrow", "given": "Bastian"}], "fetched": fetched_now()}
    rep = refaudit._render(verify.audit(r, reg))
    f = next(x for x in rep["findings"] if x["id"] == verify.NEEDS_PERSON)
    assert f["text"].endswith("(Authors: 1. Quill, Amara)")
    assert f["confirm"] == [{"field": "author", "label": "Authors: name 1", "storedShown": "1. Quill, Amara", "names": [{"n": 1, "name": "Quill, Amara"}]}]
    done = refaudit.confirm(r, rep, ["author"], "Ana", "the PDF")
    assert verify.status(done["record"]) == "verified"


def test_a_mark_on_the_year_only_says_so():
    from prose._labapp.references import verify
    r = record(issued={"date-parts": [[2021, 11]]})
    rep = verify.audit(r, {**REG, "fetched": fetched_now()})
    assert rep["checked"]["parts"] == {"issued": ["year"]}
    view = refaudit.mark_view(verify.apply_audit(r, rep, "Ana"))
    assert view["status"] == "verified" and "Year (only the year: the month or day held isn't confirmed)" in view["registryFields"]


# The only details another copy may change and still start ticked (refaudit.copy_starts_ticked): the
# ones no style prints and that name nothing. Every other field, printed or an identifier, starts it
# unticked. Kept by hand, so a change to labapp's lists shows here.
QUIET = {"abstract", "keyword", "citation-key", "citation-label", "citation-number", "first-reference-note-number",
         "locator", "year-suffix", "x-made-up-field", "custom"}


def _a_value(field, held):
    """A value of the field's kind, different from `held`."""
    from prose._labapp.references import verify
    if field in verify._NAME_FIELDS:
        return [{"family": "Ferrow", "given": "Bastian"}]
    if field in ("issued", "original-date", "available-date", "accessed", "event-date", "submitted"):
        return {"date-parts": [[2017, 3]]}
    if field == "type":
        return "book"
    return f"other {field}" if held != f"other {field}" else f"another {field}"


def test_another_copy_starts_ticked_only_when_it_changes_nothing_printed_and_no_identifier():
    """Final review M2: Use Mine, Use Mine for All, Combine's Take Theirs and citing again compare two
    copies, with no registry behind either, so nothing a copy changes is "safe". One rule
    (copy_starts_ticked), over every field there is: only a change to a field no style prints and that
    names nothing leaves it ticked; any other change (added, taken out or another) starts it unticked."""
    from prose._labapp.references import verify
    fields = sorted(set(verify.CSL_VARIABLES) | set(verify._NAME_FIELDS) | {"DOI", "URL", "ISBN", "ISSN", "PMID", "PMCID",
                    "arxiv", "eprint", "x-made-up-field", "custom"})
    r = record()
    wrong = []
    for f in fields:
        held = verify.csl_of(r).get(f)
        for other in (record(**{f: _a_value(f, held)}), {k: v for k, v in r.items() if k != f} if held is not None else None):
            if other is None:
                continue
            got = refaudit.compare(r, other)["ticked"]
            if got != (f in QUIET):
                wrong.append((f, got))
    assert wrong == []
    assert refaudit.compare(r, copy.deepcopy(r))["ticked"] is True   # (nothing changes: nothing to fear)
    assert refaudit.quiet_field("abstract") and not refaudit.quiet_field("note") and not refaudit.quiet_field("accessed")


def test_the_reviewers_copies_all_start_unticked_and_say_what_they_replace():
    """The final review's probe (probe/cmp.py): each of these copies started ticked before."""
    base = {"id": "Smith2019-cd", "type": "article-journal", "title": "Leaf shape in coastal grasses",
            "author": [{"family": "Smith", "given": "Jane"}, {"family": "Jones", "given": "Tom"}],
            "container-title": "Journal of Coastal Botany", "volume": "12", "page": "101-110", "issued": {"date-parts": [[2019]]}}
    without = lambda f: {k: v for k, v in base.items() if k != f}   # noqa: E731
    cases = {
        "DOI added where none": (base, {**base, "DOI": "10.5555/other.paper"}, ["DOI"]),
        "year added where none": (without("issued"), base, ["Year"]),
        "authors added where none": (without("author"), base, ["Authors"]),
        "editor replaces author list": (base, {**without("author"), "editor": base["author"]}, ["Authors", "Editors"]),
        "given name changed": (base, {**base, "author": [{"family": "Smith", "given": "Joan"}, {"family": "Jones", "given": "Tom"}]}, ["Authors"]),
        "et al completed by a co-author": ({**base, "author": [{"family": "Smith", "given": "Jane"}, {"literal": "others"}]},
                                           {**base, "author": [{"family": "Smith", "given": "Jane"}, {"family": "Lee", "given": "Kim"}]}, ["Authors"]),
        "a full stop added": (base, {**base, "author": [{"family": "Smith", "given": "Jane"}, {"family": "Jones", "given": "Tom."}]}, ["Authors"]),
        "title changed": (base, {**base, "title": "Root growth"}, []),
        "type changed to book": (base, {**base, "type": "book"}, []),
        "the same DOI written otherwise": ({**base, "DOI": "10.5555/JCB.1"}, {**base, "DOI": "https://doi.org/10.5555/jcb.1"}, []),
        "another DOI": ({**base, "DOI": "10.5555/jcb.1"}, {**base, "DOI": "10.5555/jcb.2"}, ["DOI"]),
        "a lookalike DOI": ({**base, "DOI": "10.5555/kcb.1"}, {**base, "DOI": "10.5555/\u212acb.1"}, ["DOI"]),
        "DOI taken out": ({**base, "DOI": "10.5555/jcb.1"}, base, ["DOI"]),
        "the same year, a month added": (base, {**base, "issued": {"date-parts": [[2019, 5]]}}, []),
    }
    for name, (a, b, replaces) in cases.items():
        got = refaudit.compare(a, b)
        assert got["ticked"] is False, name
        assert got["replaces"] == replaces, (name, got["replaces"])
    assert refaudit.compare(base, {**base, "abstract": "Leaves were measured."})["ticked"] is True


def test_a_difference_kept_by_hand_never_reads_as_agreed():
    """labapp 2bce158: the registry's status in labapp's words; a difference a person set aside is
    "Differs from the registry: kept by hand", never "agrees", and never "verified by the two indexes alone"
    (labapp audit rules 8: indexes_agree)."""
    from prose._labapp.references import verify
    reg = {**REG, "fetched": fetched_now()}
    clean = refaudit._render(verify.audit(record(), reg))
    assert clean["registry_label"] == "The registry agrees" and clean["registry_asked"] and clean["indexes_agree"]
    r = record(volume="13")
    rep = refaudit._render(verify.audit(r, reg))
    assert rep["registry_status"] == "differs" and rep["registry_label"] == "Differs from the registry"
    f = next(x for x in rep["findings"] if x["field"] == "volume" or "volume" in (x.get("change") or {}))
    kept = refaudit.dismiss(r, rep, f["sig"], "Ana")
    assert kept["report"]["registry_status"] == "differs-kept" and kept["report"]["registry_label"] == "Differs from the registry: kept by hand"
    assert kept["report"]["registry_asked"] and not kept["report"]["indexes_agree"]
    assert refaudit.mark_view(kept["record"])["how"] == "audit+hand"   # (the volume is the person's, not the registry's)
    assert refaudit._render(verify.audit(record(DOI=None), None))["registry_label"] == "No DOI"


def test_a_finding_that_cant_be_set_aside_says_fix_the_record(capsys):
    """labapp 9d42ac0 (fourth review F4/F7): a name entry that isn't a name (or a check that failed) is
    never settled by setting it aside: no Dismiss, and refaudit.dismiss refuses it; a failed check's
    trace goes to the log, not the person; "agreed-noted" is shown in labapp's words."""
    from prose._labapp.references import verify
    r = record(author=[{"family": "Quill", "given": "Amara"}, "Ferrow, Bastian"])
    rep = refaudit._render(verify.audit(r, {**REG, "fetched": fetched_now()}))
    f = next(x for x in rep["findings"] if x["id"] == "name-unreadable")
    assert f["fixFirst"] and not rep["can_mark"]
    assert "can't be set aside" in refaudit.dismiss(r, rep, f["sig"], "Ana")["error"]
    assert not any(x["fixFirst"] for x in rep["findings"] if x["id"] != "name-unreadable")
    rep = refaudit._render({"key": "Quill2021", "registry": {"status": "unreachable", "error": {"error": "TypeError", "where": "_compare:1"}}})
    assert "Quill2021: a check failed" in capsys.readouterr().err and rep["registry_label"] == "The registry couldn't be asked"
    noted = refaudit._render({"key": "Q", "registry": {"status": "agreed-noted"}})
    assert noted["registry_label"].startswith("The registry agrees on what it confirms") and noted["registry_asked"]


def test_a_mark_goes_when_a_newer_check_finds_a_blocking_difference():
    """A verified reference whose details haven't changed, checked again when the registry (or newer
    rules) finds a blocking difference: the next pass takes the mark off, and the pane, the count and
    the export check say it needs checking; a pass that finds nothing new keeps it."""
    from prose._labapp.references import verify
    r = record()
    marked = refaudit.settle([r], [r], run([r])["reports"], "Ana")["marks"][0]["record"]
    assert verify.status(marked) == "verified"
    again = refaudit.settle([marked], [marked], run([marked])["reports"], "Ana")
    assert all(verify.status(m["record"]) == "verified" for m in again["marks"])   # (nothing new: marked again)
    newer = {**REG, "volume": "13"}
    got = refaudit.settle([marked], [marked], run([marked], newer)["reports"], "Ana")
    cleared = got["marks"][0]["record"]
    assert verify.status(cleared) == "unverified" and refaudit.state([cleared])["by_key"]["Quill2021"]["status"] == "unverified"
    assert refaudit.state([cleared])["summary"]["need_checking"] == 1


def test_a_mark_made_under_older_rules_never_reads_as_verified(monkeypatch):
    """A mark made under older checking rules (its "tool", labapp verify N, below verify.RULES; or a mark
    that doesn't say) counts as none everywhere prose says verified: the pane, the count, the export
    check's words, a preview's "giving way"; the next pass marks it again under today's rules."""
    from prose._labapp.references import verify
    r = record()
    marked = refaudit.settle([r], [r], run([r])["reports"], "Ana")["marks"][0]["record"]
    st = verify.state_of(marked)
    assert st["mark"]["tool"] == f"labapp verify {verify.RULES}" and refaudit.status(marked) == "verified"
    for tool in (f"labapp verify {verify.RULES - 1}", None):
        older = verify.with_state(marked, {**st, "mark": {**st["mark"], "tool": tool}})
        assert verify.status(older) == "earlier-rules"   # (labapp's own word since 417bf1b)
        got = refaudit.state([older])
        assert got["by_key"]["Quill2021"]["status"] == "earlier-rules" and got["by_key"]["Quill2021"]["olderRules"] is True
        assert got["summary"]["need_checking"] == 1 and got["summary"]["verified"] == 0 and got["summary"]["olderRules"] == 1
        assert refaudit.compare(older, {**older, "page": "1-2"})["before"] != "verified"
        again = refaudit.settle([older], [older], run([older])["reports"], "Ana")["marks"][0]["record"]
        assert refaudit.status(again) == "verified" and verify.state_of(again)["mark"]["tool"] == f"labapp verify {verify.RULES}"
    # (rules moved on: every mark made before counts as none)
    monkeypatch.setattr(verify, "RULES", verify.RULES + 1)
    assert refaudit.status(marked) == "earlier-rules" and refaudit.state([marked])["summary"]["need_checking"] == 1


def test_a_mark_made_under_earlier_rules_reads_earlier_rules_and_is_said():
    """labapp RULES 11 (more sources of evidence, 23 Dec 2026: a hold from the PDF or the publisher's page,
    Retraction Watch, the pre-ticked rows' fixes); 10 (the final re-check, 23 Dec 2026: an index's author list cut short never confirms
    the authors; a preprint's own PubMed record or a PubMed citation NLM hasn't reviewed is no second index;
    9, the same day: the second index must be independent of the registry;
    8, 22 Dec 2026: a second index; 7 the same day: what the indexes alone settle; 6, cross-app re-check
    2: a paper reached through a held preprint; 5 at 8833510, 4 at f5ad94a, 3 at 9499a55): a mark prose
    made under any earlier rules (2 to 10 here) reads "earlier-rules" in the pane's words, never
    "verified", and Check References marks it again under today's rules or takes it off. A mark of
    format 2 (made before the second index) or 3 (when a copy of the registry's record could count as
    one) reads the same, never as the first format's."""
    from prose._labapp.references import verify
    assert verify.RULES == 11 and verify.TOOL == "labapp verify 11" and verify.MARK_FORMAT == 4
    r = record()
    marked = refaudit.settle([r], [r], run([r])["reports"], "Ana")["marks"][0]["record"]
    st = verify.state_of(marked)
    for n in (2, 3, 4, 5, 6, 7, 8, 9, 10, "v2", "v3"):
        mark = {**st["mark"], "v": int(n[1])} if str(n).startswith("v") else {**st["mark"], "tool": f"labapp verify {n}"}
        older = verify.with_state(marked, {**st, "mark": mark})
        view = refaudit.mark_view(older)
        assert (view["status"], view["olderRules"], view["old"]) == ("earlier-rules", True, False), n
        again = refaudit.settle([older], [older], run([older])["reports"], "Ana")["marks"][0]["record"]
        assert refaudit.status(again) == "verified" and verify.state_of(again)["mark"]["tool"] == "labapp verify 11"
        gone = refaudit.settle([older], [older], run([older], {**REG, "volume": "13"})["reports"], "Ana")["marks"][0]["record"]
        assert refaudit.status(gone) == "unverified" and verify.state_of(gone)["mark"] is None


def test_a_mark_with_a_first_version_fingerprint_is_never_verified_and_goes_when_a_check_finds_a_difference():
    """Final review S1: a format-2 mark holding a fingerprint of the first version reads "earlier-rules"
    (labapp 417bf1b), so it is not verified as it is, nor after an edit to any printed field (every field
    of labapp's FINGERPRINT_FIELDS, changed and taken out); a check that finds a difference takes it
    off (labapp's apply_audit alone, as prose applies it)."""
    from prose._labapp.references import verify
    r = record()
    marked = refaudit.settle([r], [r], run([r])["reports"], "Ana")["marks"][0]["record"]
    st = verify.state_of(marked)
    v1 = verify.with_state(marked, {**st, "mark": {**st["mark"], "fingerprint": verify.fingerprint(verify.csl_of(marked), 1)}})
    assert refaudit.status(v1) == "earlier-rules" and refaudit.mark_view(v1)["olderRules"] is True
    still = []
    for field in sorted(verify.FINGERPRINT_FIELDS[verify.FINGERPRINT_VERSION]):
        for edited in ({**v1, field: _a_value(field, v1.get(field))}, {k: v for k, v in v1.items() if k != field}):
            if refaudit.status(edited) == "verified" or refaudit.state([edited])["summary"]["verified"]:
                still.append(field)
    assert still == []
    rep = run([v1], {**REG, "volume": "13"})["reports"][0]
    assert verify.state_of(verify.apply_audit(v1, rep, "Ana"))["mark"] is None   # (labapp's alone takes it off now)
    got = refaudit.settle([v1], [v1], [rep], "Ana")["marks"][0]["record"]
    assert refaudit.status(got) == "unverified" and verify.state_of(got)["mark"] is None
    assert refaudit.status(refaudit.mark_clean([v1], [rep], "Ana")[0]["record"]) == "unverified"


def test_the_pass_runs_in_the_background_and_stops():
    recs = [record(id=f"Q{i}") for i in range(3)]
    job = refaudit.start(recs, online=False)
    for _ in range(200):
        st = refaudit.poll(job)
        if st["finished"]:
            break
        time.sleep(0.02)
    assert st["finished"] and st["result"]["complete"] and len(st["result"]["reports"]) == 3
    assert refaudit.poll(job)["error"]   # (a finished job is gone)
    assert refaudit.stop("nothing") is False


def test_stop_ends_a_running_pass_before_the_rest_are_asked():
    """(First review's minor: the stop was never tried on a running job.) The registry's first answer
    held back; Stop pressed meanwhile; the pass ends there, incomplete, the others never asked."""
    import threading
    from prose._labapp.references import lookup
    asked, held = [], threading.Event()

    def answer(url):
        asked.append(url)
        held.wait(5)
        return None   # (no record: a 404)
    recs = [record(id=f"Q{i}", DOI=f"10.5555/stop.{i}") for i in range(4)]
    job = refaudit.start(recs, online=True, http=lookup.Http("prose-test (writing app)", standin=answer))
    for _ in range(250):
        if asked:
            break
        time.sleep(0.02)
    assert asked and refaudit.stop(job) is True
    held.set()
    for _ in range(250):
        st = refaudit.poll(job)
        if st["finished"]:
            break
        time.sleep(0.02)
    assert st["finished"] and not st["error"], st
    assert st["result"]["complete"] is False and len(st["result"]["reports"]) < 4
    assert not any("stop.3" in u for u in asked), "the last never asked"


def test_show_escapes_what_isnt_markup():
    assert refaudit.show("title", "A <script>x</script> and <i>B</i>") == "A &lt;script&gt;x&lt;/script&gt; and <i>B</i>"
    assert refaudit.show("author", [{"family": "Quill", "given": "A."}, {"literal": "Board"}]) == "Quill, A.; Board"
    assert refaudit.show("issued", {"date-parts": [[2021, 4, 2]]}) == "2021-04-02"


# A pass that finishes while the document changed (review M1): nothing stale written back -----------

def _pass(records, reg=REG):
    return run(copy.deepcopy(records), reg)["reports"]


def test_a_finished_pass_marks_only_references_still_as_it_read_them():
    quill, other = record(), record(id="Other", title="A note on nothing", DOI=None)
    started = [quill, other]
    reports = _pass(started)
    # (while it ran: Other's title fixed in the dialog)
    now = [quill, {**other, "title": "A note on something"}]
    got = refaudit.settle(started, now, reports, "Tester", online=True)
    marks = {m["key"]: m["record"] for m in got["marks"]}
    assert set(marks) == {"Quill2021"}
    # (only the mark written: every other part of the record as it is now)
    assert {k: v for k, v in marks["Quill2021"].items() if k != "_verify"} == quill
    assert refaudit.state([marks["Quill2021"]])["by_key"]["Quill2021"]["status"] == "verified"
    assert got["changed"] == ["Other"] and got["again"] == []
    assert got["reports"]["Other"]["fingerprint"] != next(r for r in reports if r["key"] == "Other")["fingerprint"]


def test_add_doi_during_a_pass_is_checked_again_never_marked_from_the_old_report():
    no_doi = record(DOI=None)
    reports = _pass([no_doi])
    # (Add DOI while the pass ran: a DOI the pass never asked its registry about)
    now = [record()]
    got = refaudit.settle([no_doi], now, reports, "Tester", online=True)
    assert got["marks"] == [] and got["again"] == ["Quill2021"] and got["reports"] == {"Quill2021": None}
    # (offline, it's audited again by the rules alone: still not verified, its report the new record's)
    got = refaudit.settle([no_doi], now, reports, "Tester", online=False)
    assert got["again"] == [] and got["marks"] == []
    assert got["reports"]["Quill2021"]["registry_status"] == "not-asked"


def test_use_the_published_paper_during_a_pass_writes_nothing_stale_back():
    preprint = record(type="article", title="Branching in an imaginary orchard (preprint)", DOI="10.5555/quill.2020.pre",
                      **{"container-title": "bioRxiv", "container-title-short": None, "volume": None, "issue": None, "page": None})
    pre_reg = {**REG, "doi": "10.5555/quill.2020.pre", "type": "article", "registry_type": "posted-content",
               "title": "Branching in an imaginary orchard (preprint)", "container": ["bioRxiv"], "container_short": [],
               "volume": None, "issue": None, "page": None, "source": "biorxiv"}
    reports = _pass([preprint], pre_reg)
    # (Use the Published Version: the published paper's record under the preprint's key)
    now = [record()]
    got = refaudit.settle([preprint], now, reports, "Tester", online=True)
    assert got["marks"] == [] and got["again"] == ["Quill2021"]
    # (the published paper's own pass then marks it, as it is now)
    reports2 = _pass(now)
    got2 = refaudit.settle(now, now, reports2, "Tester", online=True)
    assert [m["key"] for m in got2["marks"]] == ["Quill2021"]
    assert {k: v for k, v in got2["marks"][0]["record"].items() if k != "_verify"} == record()


def test_a_change_the_registry_already_answered_for_is_audited_again_from_that_answer():
    wrong = record(volume="21")
    reports = _pass([wrong])
    assert reports[0]["registry_status"] == "differs"
    # (the volume fixed by hand while it ran: audited again, against the same registry answer, no network)
    fixed = record()
    got = refaudit.settle([wrong], [fixed], reports, "Tester", online=True)
    assert got["again"] == [] and got["reports"]["Quill2021"]["registry_status"] == "agreed"
    assert [m["key"] for m in got["marks"]] == ["Quill2021"]
    assert refaudit.state([got["marks"][0]["record"]])["by_key"]["Quill2021"]["status"] == "verified"
    # (fixed wrongly instead: no mark)
    got = refaudit.settle([wrong], [record(volume="99")], reports, "Tester", online=True)
    assert got["marks"] == [] and got["reports"]["Quill2021"]["registry_status"] == "differs"


def test_a_reference_merged_away_during_a_pass_is_never_brought_back():
    a, b = record(), record(id="Quill2021b")
    reports = _pass([a, b])
    got = refaudit.settle([a, b], [a], reports, "Tester", online=True)
    assert [m["key"] for m in got["marks"]] == ["Quill2021"]
    assert "Quill2021b" not in got["reports"]


def _P(family, given=None):
    return {"family": family, **({"given": given} if given is not None else {})}


_O = {"literal": "others"}
_ET_AL_COMPLETIONS = [
    # labapp 9499a55's rule holds (test_the_registrys_full_list_replaces_et_al_ticked_only_under_the_alignment_rule): ticked
    ([_P("Quill", "Amara"), _O], [_P("Quill", "Amara"), _P("Ferrow", "Bastian")], True),
    ([_P("Quill", "Amara"), _P("Ferrow", "Bastian"), _O], [_P("Quill", "Amara"), _P("Ferrow", "Bastian"), {"literal": "Orchard Consortium"}], True),
    # the stored names aren't the registry's first names, as written
    ([_P("Quil", "Amara"), _O], [_P("Quill", "Amara"), _P("Ferrow", "Bastian")], False),
    ([_P("Ferrow", "Bastian"), _O], [_P("Quill", "Amara"), _P("Ferrow", "Bastian")], False),
    ([_P("Quill", "A."), _O], [_P("Quill", "Amara"), _P("Ferrow", "Bastian")], False),
    # a name in capitals or lower case, first names or added ones
    ([_P("Quill", "Amara"), _O], [_P("QUILL", "Amara"), _P("Ferrow", "Bastian")], False),
    ([_P("Quill", "Amara"), _O], [_P("Quill", "Amara"), _P("FERROW", "BASTIAN")], False),
    ([_P("Quill", "Amara"), _O], [_P("Quill", "Amara"), _P("FERROW", "Bastian")], False),
    ([_P("Quill", "Amara"), _O], [_P("Quill", "Amara"), _P("ferrow", "bastian")], False),
    ([_P("Quill", "Amara"), _O], [_P("Quill", "Amara"), {"literal": "ORCHARD CONSORTIUM"}], False),
    # the registry's own list cut short; the marker not last, alone, or twice
    ([_P("Quill", "Amara"), _O], [_P("Quill", "Amara"), _P("Ferrow", "Bastian"), {"literal": "et al."}], False),
    ([_P("Quill", "Amara"), _O, _P("Ferrow", "Bastian")], [_P("Quill", "Amara"), _P("Ferrow", "Bastian"), _P("Lune", "Cora")], False),
    ([_O], [_P("Quill", "Amara"), _P("Ferrow", "Bastian")], False),
    ([_P("Quill", "Amara"), _O, _O], [_P("Quill", "Amara"), _P("Ferrow", "Bastian"), _P("Lune", "Cora")], False),
]


def test_the_registrys_full_list_in_place_of_et_al_starts_ticked_only_under_labapps_rule():
    """Minor m2 of the final review: Replace with the Registry's Record ticks the registry's names in place
    of a stored "et al." exactly when labapp does (9499a55, labapp_fixes.md "RULES 3, DOI ticks, and the et
    al. rule"): the stored names the registry's first, as it writes them, its list whole and in a
    person's case. The stored names are kept as they are and the registry's added after them."""
    wrong = []
    for stored, registry, ticked in _ET_AL_COMPLETIONS:
        rec = record(author=stored)
        rep = run([rec], {**REG, "author": registry})["reports"][0]
        rows = [r for r in refaudit.rows(rec, rep) if r["field"] == "author" and not r.get("alt")]
        got = bool(rows) and rows[0]["ticked"]
        if got != ticked or (ticked and rows[0]["proposed"][: len(stored) - 1] != stored[:-1]):
            wrong.append((stored, registry, ticked, rows and rows[0]["ticked"]))
    assert wrong == []


def test_a_doi_row_starts_ticked_only_when_it_is_the_same_doi_tidied():
    """labapp 9499a55 (ids.tidy_only): a DOI row starts ticked only for the held DOI with a known prefix, the
    spaces round it or one trailing full stop or comma taken off, capitals kept; prose's own rule is the
    same, whatever a row says."""
    held = ["https://doi.org/10.5555/quill.2021.1", "doi:10.5555/quill.2021.1", "DOI: 10.5555/quill.2021.1", " 10.5555/quill.2021.1.",
            "10.5555/quill.2021.1,", "10.5555/quill.2021.1>", "10.5555/quill.2021.1)", "10.5555/quill.2021.1;", "10.5555/quill.2021.1..",
            "https://www.doi.org/10.5555/quill.2021.1", "10.5555%2Fquill.2021.1", "10.5555/QUILL.2021.1", "10.5555/quill.2021.9", None]
    got = {h: refaudit._tickable({"field": "DOI", "safe": True, "stored": h, "proposed": "10.5555/quill.2021.1"}) for h in held}
    assert [h for h, t in got.items() if t] == held[:5]



# A DOI an app found (labapp doifound, 8833510; merge check M2 of 22 Dec 2026) --------------------------

def found(doi="10.5555/quill.2021.1", confirmed=None, filled=None):
    """How the DOI came, as archive keeps it: found by the paper's title, the volume and pages filled in
    from that DOI's record."""
    rec = {"doi": doi, "by": "title", "when": "2026-12-01T09:00:00Z", "filled": filled if filled is not None else {"volume": "12", "page": "101-109"}}
    if confirmed is not None:
        rec["confirmed"] = confirmed
    return rec


def test_a_found_doi_blocks_the_mark_and_is_never_set_aside_or_kept():
    """A record whose DOI an app found and nobody confirmed: the registry agreeing proves nothing (its
    filled-in details came from that record), so Check References marks nothing, its finding can't be
    dismissed or kept, Approve by Hand refuses, no registry value is offered for it, and the pane, the
    count and the export check say why and where it is confirmed (the library app)."""
    from prose._labapp.references import verify
    rec = record(_archive_doi_found=found())
    rep = run([rec])["reports"][0]
    f = next(x for x in rep["findings"] if x["id"] == verify.FOUND_UNCONFIRMED)
    assert f["fixFirst"] and f["severity"] == "error" and not rep["can_mark"] and not rep["indexes_agree"]
    assert "found by the paper's title" in f["text"] and "Pages, Volume came with it" in f["text"]
    assert rep["checked"]["came_with"] == ["page", "volume"] and "DOI" in rep["checked"]["open"]
    assert refaudit.mark_clean([rec], [rep], "Ana") == []
    assert refaudit.settle([rec], [rec], [rep], "Ana")["marks"] == []
    assert "never set aside" in refaudit.dismiss(rec, rep, f["sig"], "Ana")["error"]
    assert "error" in refaudit.approve(rec, rep, "Ana", "read the PDF")
    view = refaudit.state([rec])
    assert view["by_key"]["Quill2021"]["foundUnconfirmed"] and view["by_key"]["Quill2021"]["foundBy"] == "by the paper's title"
    assert view["summary"]["foundUnconfirmed"] == 1 and view["summary"]["verified"] == 0 and view["summary"]["need_checking"] == 1
    # (its registry's values held back until the DOI is confirmed: it may be another paper's)
    wrong = record(volume="21", _archive_doi_found=found(filled={}))
    wrep = run([wrong])["reports"][0]
    assert not [r for r in refaudit.rows(wrong, wrep) if r.get("source") == "registry"]
    assert "confirm the DOI in your library app" in refaudit.apply(wrong, wrep, {"volume": "12"}, "Ana")["error"]
    # (a file's "confirmed" (true, or a dict from a file read as an import) confirms nothing)
    for said in (True, "yes"):
        other = record(_archive_doi_found=found(confirmed=said))
        assert not run([other])["reports"][0]["can_mark"] and refaudit.state([other])["by_key"]["Quill2021"]["foundUnconfirmed"]


def test_a_mark_it_already_holds_reads_doi_unconfirmed_and_goes():
    """A record marked verified before the rule (or a mark carried in with it) whose DOI an app found and
    nobody confirmed: "doi-unconfirmed", never verified, in the pane, the count and the export check; the
    next pass takes the mark off."""
    from prose._labapp.references import verify
    marked = refaudit.settle([record()], [record()], run([record()])["reports"], "Ana")["marks"][0]["record"]
    held = {**marked, "_archive_doi_found": found()}
    assert refaudit.status(held) == "doi-unconfirmed" and verify.state_of(held)["mark"]
    view = refaudit.state([held])
    assert view["by_key"]["Quill2021"]["status"] == "doi-unconfirmed" and view["summary"]["verified"] == 0
    assert view["summary"]["doi_unconfirmed"] == 1 and view["summary"]["need_checking"] == 1
    gone = refaudit.settle([held], [held], run([held])["reports"], "Ana")["marks"][0]["record"]
    assert verify.state_of(gone)["mark"] is None and gone["_archive_doi_found"] == found()   # (the record of how it came stays)


def test_a_found_doi_a_person_confirmed_in_the_library_is_theirs():
    """Confirmed by a person (labapp verify.confirm_found_doi, as archive's Review DOIs Found by Title
    writes it): the record can be marked, and the DOI is the person's, never the registry's alone."""
    from prose._labapp.references import verify
    rec = verify.confirm_found_doi(record(_archive_doi_found=found()), "Ana", "2026-12-02T10:00:00Z")
    assert rec["_archive_doi_found"]["confirmed"] == {"by": "Ana", "when": "2026-12-02T10:00:00Z"}
    rep = run([rec])["reports"][0]
    assert rep["can_mark"] and not rep["indexes_agree"] and "DOI" in rep["checked"]["person"]
    marked = refaudit.mark_clean([rec], [rep], "Ana")[0]["record"]
    assert refaudit.status(marked) == "verified" and verify.state_of(marked)["mark"]["how"] == "audit+hand"
    assert not refaudit.state([marked])["by_key"]["Quill2021"]["foundUnconfirmed"]
