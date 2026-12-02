"""The same paper twice in a library, found with match.py's matcher (the same id rules prose uses
for a document's references: DOI, PubMed / PubMed Central / arXiv id, title + year + first author,
then a close title). The list is for the person to look over; merging is never automatic
(archive's import agent builds the merge with its review list on this).

Grew from prose's refcheck.duplicates (the same DOI, or the same title and year).
"""
from __future__ import annotations

from .match import Matcher

WHY = {"doi": "the same DOI", "pmid": "the same PubMed id", "pmcid": "the same PubMed Central id",
       "arxiv": "the same arXiv id", "title": "the same title, year and first author",
       "close": "nearly the same title, year and first author"}


def find(refs: list[dict]) -> list[dict]:
    """Groups of references that look like the same paper: [{"ids": [...], "why", "how"}], each
    reference in one group at most; the Trash left out. A group's "how" is the weakest match in it
    ("close" groups want a careful look)."""
    live = [r for r in refs if not r.get("deleted")]
    matcher = Matcher()
    parent = {r["id"]: r["id"] for r in live}
    how: dict[str, str] = {}
    order = list(WHY)

    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for r in live:
        other, h = matcher.find(r.get("csl") or {}, exclude=r["id"])
        if other is not None and other["id"] in parent:
            a, b = root(other["id"]), root(r["id"])
            if a != b:
                parent[b] = a
                hs = [x for x in (how.pop(b, None), how.get(a), h) if x]
                how[a] = max(hs, key=order.index)
        matcher.add(r)
    groups: dict[str, list] = {}
    for r in live:
        groups.setdefault(root(r["id"]), []).append(r["id"])
    return [{"ids": ids, "how": how.get(k, "title"), "why": WHY.get(how.get(k, "title"), "the same paper")}
            for k, ids in groups.items() if len(ids) > 1]
