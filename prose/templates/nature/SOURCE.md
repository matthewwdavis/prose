# Nature: sources

Where prose's rules for Nature come from, beside its LaTeX files (sn-jnl.cls, sn-nature.bst: Springer Nature's template).

## Supplementary and Extended Data figures and tables (checked 2026-12-09)

How Nature names supplementary figures and tables, from its author guidelines (confirmed):
- https://www.nature.com/nature/for-authors/formatting-guide
- https://www.nature.com/nature/for-authors/supp-info
- https://www.nature.com/nature/for-authors/final-submission

Read 2026-12-09. Supplementary Information holds no figures ("any figures additional to those appearing in print should be formatted as Extended Data figures"), except unprocessed gels and blots (image-integrity policy); its tables are "Supplementary Table 1" and so on, numbered apart from the print and Extended Data tables. Extended Data has figures and tables, cited "Extended Data Fig. 1" and "Extended Data Table 1", "a maximum of ten Extended Data display items (figures and tables)", their legends at the end of the manuscript. Its files: CorrespondingAuthorSurname_EDfig1.jpg, _EDtable1.jpg (prose names them Extended Data Fig1: not changed).

What prose writes for one placed in the document (under a supplementary heading, set so, or in the Supplementary Information):
- a figure: "Supplementary Figure 1" over its legend, "Supplementary Fig. 1" in the text
- a table: "Supplementary Table 1" over its legend, "Supplementary Table 1" in the text
- an Extended Data figure: "Extended Data Fig. 1" over its legend, "Extended Data Fig. 1" in the text
- an Extended Data table: "Extended Data Table 1" over its legend, "Extended Data Table 1" in the text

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
