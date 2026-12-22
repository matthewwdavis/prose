"""History's GitHub backup (Settings ▸ History): each document's history kept in a private backup of
its own on the person's GitHub account. Everything about it is labapp's, shared with mosaic: the
sign-in through the suite's one GitHub App (_labapp/githubaccount.py, its Client ID in
_labapp/githubapp.json), where each document goes (_labapp/historybackup.py), and the sending
(_labapp/historyservice.py, historysync.py). This only makes prose's two objects.

Until the suite's GitHub App is set up (an empty client ID), a line in Settings ▸ History says backups
aren't set up in this copy, nothing else about GitHub shows and nothing is ever sent. The sign-in is prose's own: kept in the Mac's Keychain as "prose GitHub
sign-in (backups)" (Windows' Credential Manager; elsewhere, and with PROSE_KEYSTORE=file as the
tests set, a private file in the settings folder). Which document goes where stays in prose's
settings under "historyBackup", as before.

PROSE_GITHUB_API / PROSE_GITHUB_WEB point at a stand-in and PROSE_BACKUP_CLIENT_ID gives it a client
ID (the tests and the self-test: _labapp/fakegithub.py's FakeGitHubSync).
"""
from __future__ import annotations

import os

from . import __version__
from . import updates as _updates   # (configures _labapp.updates: Keystore, the settings folder)
from ._labapp import githubaccount, historybackup
from ._labapp.updates import Keystore

PREF = "historyBackup"   # (prose's settings: document id -> its backup on GitHub)


def _store(service: str):
    store = Keystore(service, "prose")
    if store.backend == "file":   # (the settings folder made if prose hasn't yet)
        os.makedirs(_updates._settings_dir(), exist_ok=True)
    return store


def account() -> githubaccount.Account:
    """prose's GitHub sign-in for backups."""
    return githubaccount.Account("prose", env="PROSE", version=__version__, make_store=_store,
                                 lock_dir=_updates._settings_dir())


def backups(prefs_get, prefs_set, doc_name, last_ok) -> historybackup.Backups:
    """Where each document's history is backed up (HistoryService's backup_target and backup_ready)."""
    return historybackup.Backups(account(), "prose", prefs_get, prefs_set, pref=PREF,
                                 doc_name=doc_name, last_ok=last_ok)
