"""The journals' manuscript structure, limits and statements as their own author guidelines give
them (checked 2026-11-16; the sources are in each journal's file, _labapp/builtin_journals: its
"sources", each section's "evidence", and the record of reading the guidelines, its "evidence"),
and the record of what's still unsettled kept in step with it."""
import json
import os

from prose import journals

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def parts(key):
    spec = journals.STRUCTURE[key]
    return {kind: (name, opts[0] if opts else {}) for kind, name, *opts in [*spec["front"], *spec["body"], *spec["back"]]}


def order(key):
    spec = journals.STRUCTURE[key]
    return [kind for kind, *_ in [*spec["front"], *spec["body"], *spec["back"]]]


def test_heredity_keeps_its_ethics_statement_and_has_no_running_title():
    p = parts("heredity")
    assert p["ethics"][0] == "Research Ethics Statement" and p["ethics"][1]["required"]
    assert p["data_availability"][0] == "Data Archiving" and p["author_contributions"][0] == "Author Contributions"
    assert "running_title" not in journals.STRUCTURE["heredity"]
    assert journals.statement_forms("heredity")["ai"] == "methods"


def test_genome_research_software_availability_ends_the_methods():
    o = order("genome_research")
    assert parts("genome_research")["code_availability"][0] == "Software availability"
    assert o.index("code_availability") == o.index("methods") + 1 < o.index("data_availability")


def test_genetics_article_summary_and_its_end_sections():
    p = parts("genetics")
    assert p["plain_summary"][0] == "Article summary" and p["plain_summary"][1]["limit"] == {"words": 100}
    assert "graphical_abstract" in p and "author_contributions" not in p
    assert p["competing_interests"][0] == "Conflicts of interest" and not p["competing_interests"][1].get("required")
    assert p["funding"][0] == "Funding" and journals.STRUCTURE["genetics"]["keywords"] == {"min": 1}


def test_g3_follows_gsas_template():
    p = parts("g3")
    assert journals.STRUCTURE["g3"]["abstract"]["words"] == 250 and "author_contributions" not in p
    assert [k for k in order("g3") if k in ("data_availability", "acknowledgements", "funding", "competing_interests")] == \
        ["data_availability", "acknowledgements", "funding", "competing_interests"]


def test_summary_limits_in_the_hints():
    assert parts("pnas")["significance"][1]["limit"] == {"words": 120, "min": 50}
    assert "50 to 120 words" in parts("pnas")["significance"][1]["hint"]
    assert parts("plos_genetics")["author_summary"][1]["limit"] == {"words": 200, "min": 150}
    assert "150–200 words" in parts("plos_genetics")["author_summary"][1]["hint"]


def test_science_abstract_is_125_words():
    assert journals.STRUCTURE["science"]["abstract"]["words"] == 125


def test_molecular_plant_has_keywords_and_data_availability_and_no_short_summary():
    p = parts("molecular_plant")
    assert "short_summary" not in p and journals.STRUCTURE["molecular_plant"]["keywords"] == {"min": 1}
    assert p["data_availability"][0] == "Data availability" and p["data_availability"][1]["required"]
    assert not p["funding"][1].get("required") and not p["acknowledgements"][1].get("required")
    o = order("molecular_plant")
    assert o.index("ai_declaration") == o.index("competing_interests") + 1


def test_plant_cell_accession_numbers_end_its_methods():
    p, o = parts("plant_cell"), order("plant_cell")
    assert p["accession_numbers"][0] == "Accession Numbers" and o.index("accession_numbers") == o.index("methods") + 1
    assert "CRediT" in p["author_contributions"][1]["hint"]


def test_cell_as_its_revise_manuscript_page_lists_it():
    p, o = parts("cell"), order("cell")
    assert p["ai_declaration"][0] == "Declaration of generative AI and AI-assisted technologies in the manuscript preparation process"
    assert not p["ai_declaration"][1].get("required") and journals.STRUCTURE["cell"]["keywords"] == {"max": 10}
    assert p["resource_availability"][1]["required"] and not p["data_availability"][1].get("required")
    assert o.index("methods") < o.index("references") == len(o) - 1
    assert [k for k in o if k in ("resource_availability", "acknowledgements", "author_contributions", "competing_interests", "ai_declaration")] == \
        ["resource_availability", "acknowledgements", "author_contributions", "competing_interests", "ai_declaration"]
    lim = journals.LIMITS["cell"]["limits"]
    assert (lim["title_chars"], lim["abstract_words"], lim["keywords"]) == (145, 150, 10)


def test_science_statements_and_limits():
    p = parts("science")
    assert p["data_availability"][0] == "Data, code, and materials availability"
    assert not p["one_sentence_summary"][1].get("required")
    lim = journals.LIMITS["science"]["limits"]
    assert (lim["title_chars"], lim["abstract_words"], lim["legend_words"]) == (96, 125, 200)


def test_plant_journal_as_its_june_2026_guidelines_list_it():
    p, o = parts("plant_journal"), order("plant_journal")
    assert "accession_numbers" not in p and p["data_availability"][0] == "Data Statement" and p["data_availability"][1]["required"]
    assert not p["competing_interests"][1].get("required") and not p["author_contributions"][1].get("required")
    assert o.index("methods") + 1 == o.index("data_availability") < o.index("competing_interests") < o.index("acknowledgements")
    assert journals.statement_forms("plant_journal")["ai"] == "methods"
    lim = journals.LIMITS["plant_journal"]
    assert (lim["limits"]["abstract_words"], lim["limits"]["summary_words"], lim["limits"]["keywords"]) == (250, 75, 10)
    assert lim["unverified"] is None


def test_the_record_of_disagreements_is_kept_in_step():
    # (the record of reading each journal's guidelines: its journal file's "evidence")
    index = json.load(open(os.path.join(ROOT, "prose", "_labapp", "builtin_journals", "index.json"), encoding="utf-8"))
    data = {"checked": index["about"]["guidelines_checked"], "journals": {k: j["evidence"] for k, j in journals.FILES.items() if j.get("evidence")}}
    assert data["checked"] >= "2026-11-16"
    for key in ("heredity", "genome_research", "pnas", "plos_genetics", "molecular_plant", "plant_cell",
                "cell", "science", "plant_journal", "mbe", "genome_biology"):
        assert data["journals"][key]["differs_from_prose"] == [], key
    # (2026-11-16 template audit: where a journal's own pages disagree with each other, the record says which
    # value prose keeps, for the maintainer to decide)
    for key, words in (("nature", "250"), ("new_phytologist", "6,500"), ("genetics", "Figure S1"), ("g3", "required")):
        assert len(data["journals"][key]["differs_from_prose"]) == 1 and words in data["journals"][key]["differs_from_prose"][0], key
