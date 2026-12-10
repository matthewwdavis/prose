# General: notes

prose's own template (LaTeX's `article` class with `authblk`), for no journal in particular.

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: †, ‡, §, ¶ (in the order the groups first appear in the author list), after the affiliation numbers and the corresponding author's *.
- Note: “These authors contributed equally to this work.”, after the correspondence line.
- Where the journal prints it: Under the affiliations, after the correspondence line.
- LaTeX: authblk's `\author[1,\ensuremath{\dagger}]`; each note a first-page footnote with its group's mark, after the corresponding author's (whose footnotes then all take *, as the author line marks them).
- Status: Not confirmed.
- Note: No journal: the common convention (the Springer Nature, Science and Oxford University Press templates' dagger, then the footnote symbols in their usual order), the note in the words most journals use.
