"""TEMPORARY diagnostics for the Windows-only stand-in agent failure (removed before the fix's commit)."""
import os
import sys

from test_agents_tab import FAKE, home, make_api, wait  # noqa: F401 (the fixture)


def _run(api, tmp_path, command, label):
    st = api.agentchat("settings", {"agent": "custom", "custom": {"name": "Stand-in", "command": command}})
    print(f"\n=== {label}: command={command!r}")
    print("custom found:", [(a["id"], a["found"], a.get("path")) for a in st["agents"] if a["id"] == "custom"], "chosen:", st["agent"])
    doc = tmp_path / f"Paper-{label}" / "paper.pwf"
    doc.parent.mkdir()
    doc.write_bytes(b"PK")
    got = api.agentchat("send", {"text": "hello there", "context": {"app": "prose", "path": str(doc), "folder": str(doc.parent), "selection": "Methods"}})
    print("send:", {k: got.get(k) for k in ("error", "conversation", "state")})
    if "conversation" not in got:
        return
    _, events = wait(api, got["conversation"])
    for e in events:
        print("  event:", e)


def test_diag(home, monkeypatch, tmp_path):
    api = make_api(monkeypatch)
    api.prefs_set({"agents": True})
    print("os.name", os.name, "exe", sys.executable)
    # 1. as the test does: a #! script with no extension
    plain = os.path.join(str(tmp_path), "myagent")
    with open(FAKE, encoding="utf-8") as src, open(plain, "w", encoding="utf-8") as dst:
        dst.write(f"#!{sys.executable}\n" + src.read())
    _run(api, tmp_path, plain, "shebang")
    # 2. a .cmd launcher (as npm's), the stand-in as a .py beside it
    py = os.path.join(str(tmp_path), "myagent.py")
    with open(FAKE, encoding="utf-8") as src, open(py, "w", encoding="utf-8") as dst:
        dst.write(src.read())
    cmd = os.path.join(str(tmp_path), "myagent.cmd")
    with open(cmd, "w", encoding="utf-8") as fh:
        fh.write(f'@"{sys.executable}" "{py}" %*\r\n')
    _run(api, tmp_path, cmd, "cmd")
    # 3. python and the script
    _run(api, tmp_path, f"{sys.executable} {py}", "python")
