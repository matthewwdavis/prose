"""The menu bar on a Mac: prose, File, Edit, View, Insert, Format, Review, Window and Help, each
command with its keyboard shortcut, as Mac apps have them (prose's own menu has Check for
Updates… after About). The menu bar itself is the shared
library's (_labapp/mac/menu.py, the same in mosaic: building it from the editor's list, ticks,
Open Recent, the app's name); this says what is prose's: its name, its editor's object
(window.PR), and keeping the clipboard as Word or a browser left it before a paste (macpaste.py).

macOS names an app from its bundle: a packaged prose.app would run Python from inside itself.
Started some other way, name_app() tells macOS the name.
"""
from __future__ import annotations

from .. import __version__
from .._labapp.mac import menu as _shared
from .._labapp.mac.menu import (FIELD_ACTIONS, _fill, _item, _state, _submenu, _target, act, front_uid,   # noqa: F401
                                front_view, key_equivalent, name_app, note_front, set_checks, set_recent)
from ..constants import APP_NAME


def _before_edit(action: str) -> None:
    if action == "paste":   # (the clipboard as Word or a browser left it, kept for the editor: macpaste.py)
        from . import macpaste
        macpaste.capture()


# (prose ▸ Check for Updates…, after About: editor/src/updates.js)
_shared.configure(name=APP_NAME, version=__version__, js="PR", before_edit=_before_edit,
                  app_items=[("Check for Updates…", "checkForUpdates")])


def build(window, api, spec: list, recent: list[str]) -> None:
    """The menu bar from the editor's list, a greyed item with the reason the list gives as its help tag
    (`why`: what waits while people write together, editor/src/insession.js)."""
    import AppKit
    _shared.build(window, api, spec, recent)

    def tell(menu, items):   # (an item of the menu for each of the list's: menu.py _fill)
        for i, it in enumerate(items):
            if isinstance(it, dict) and "items" in it:
                tell(menu.itemAtIndex_(i).submenu(), it["items"])
            elif isinstance(it, dict) and it.get("why"):
                menu.itemAtIndex_(i).setToolTip_(it["why"])
    main = AppKit.NSApp.mainMenu()
    for i, m in enumerate(spec):   # (after prose's own menu)
        tell(main.itemAtIndex_(i + 1).submenu(), m.get("items", []))
