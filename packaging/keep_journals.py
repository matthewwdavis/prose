"""Run by the installers just before an update replaces the installed prose (packaging/installers.json's
"before_install"): the journals the installed copy has and the new one's download leaves out are kept
in the folder of fetched journals, so every journal someone had goes on working, with nothing to
fetch and no connection. A first install has nothing to keep. It changes nothing else, and a
problem here never stops an update.

    python -I packaging/keep_journals.py     (with the Python of the environment prose is installed in)
"""
from __future__ import annotations

import importlib.util
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def installed() -> str | None:
    """The installed prose's folder of journal files. (This folder isn't on the path, so it isn't found.)"""
    spec = importlib.util.find_spec("prose")
    for where in (spec.submodule_search_locations or []) if spec else []:
        folder = os.path.join(where, "_labapp", "builtin_journals")
        if os.path.isdir(folder) and os.path.realpath(where) != os.path.realpath(os.path.join(ROOT, "prose")):
            return folder
    return None


def main() -> int:
    folder = installed()
    if not folder:
        return 0
    sys.modules.pop("prose", None)
    sys.path.insert(0, ROOT)
    from prose import journalplaces   # noqa: F401 (the new prose's, for its folders)
    from prose._labapp import journallibrary
    kept = journallibrary.keep_shipped(folder)
    if kept:
        print(f"{len(kept)} journals kept from the prose installed before, so they go on working offline")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as exc:   # noqa: BLE001 (the update goes ahead)
        print(f"The installed journals couldn't be kept ({exc!r}); prose fetches each when it's next used")
        sys.exit(0)
