# Nature: LaTeX template notes

The class and bibliography files here (`sn-jnl.cls`, `sn-nature.bst`) are Springer Nature's LaTeX
template, the same files as in `templates/heredity/`; its SOURCE.md says where they come from.

## Equal contribution

How prose marks authors who contributed equally (Document Info's "Contributed equally"; the
rule is kept in `prose/data/equal_contribution.json`, where Check for Submission reads it).

- Marks: †, ‡, §, ¶ (in the order the groups first appear in the author list), after the affiliation numbers and the corresponding author's *.
- Note: “These authors contributed equally to this work.”, after the correspondence line.
- Where the journal prints it: Springer Nature LaTeX template (sn-jnl): a dagger after the affiliation numbers and the corresponding author's *, the note under the correspondence lines.
- Limit: Nature Portfolio journals mark one set of co-authors who contributed equally, and one set who jointly supervised the work (Check for Submission warns past it).
- LaTeX: the class's `\equalcont` after each author of the first group (its dagger, its note under the correspondence lines); a second group's mark and note added after it (`\proseequal`, `\proseequalnote`).
- Status: Stated.
- Words read: Nature Portfolio journals allow one set of co-authors to be specified as having contributed equally to the work and one set of co-authors to be specified as having jointly supervised the work. Equally contributing and jointly supervising authors can be in any position in the author list. We do not distinguish between multiple groups of equal contributions or other types of equal contributions.
- Source: https://www.nature.com/documents/Author_FAQs.pdf; https://www.overleaf.com/latex/templates/springer-nature-latex-template/myxmhdsbzkyd
- Read: 2026-12-09 (the FAQ read in full; nature.com's author pages refuse automated reading)
- Note: The submission template's \equalcont gives the dagger and "These authors contributed equally to this work.". The typeset journal numbers the note on from the affiliations and names the authors ("These authors contributed equally: A, B.", Nature 648, 2025), done by the journal at typesetting.
