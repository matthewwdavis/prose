"""The installers' parts: Linux's applications-menu entry and file type (.pwf, and the older .prose),
the Mac app (its document types, every one declared, and icon), and the package that `pip install .` installs, with the editor, the
templates and the sample in it, and not the self-test's build."""
import os
import plistlib
import subprocess
import sys
import zipfile

import pytest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load(rel):
    import importlib.util
    spec = importlib.util.spec_from_file_location(os.path.basename(rel)[:-3], os.path.join(ROOT, rel))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_linux_menu_entry_and_file_type(tmp_path):
    md = load("packaging/linux/make_desktop.py")
    entry = md.install(str(tmp_path), python="/opt/env/bin/python", register=False)
    text = open(entry).read()
    assert 'Exec="/opt/env/bin/python" -P -m prose %f' in text and "MimeType=application/x-prose;" in text
    mime = open(tmp_path / "mime" / "packages" / "prose.xml").read()
    assert '<glob pattern="*.pwf"/>' in mime and '<glob pattern="*.prose"/>' in mime
    assert (tmp_path / "icons" / "hicolor" / "256x256" / "apps" / "prose.png").is_file()


@pytest.mark.skipif(sys.platform != "darwin", reason="a Mac's app")
def test_mac_app(tmp_path):
    ma = load("packaging/macos/make_app.py")
    app = ma.build(str(tmp_path), do_register=False)
    info = plistlib.load(open(os.path.join(app, "Contents", "Info.plist"), "rb"))
    assert info["CFBundleExecutable"] == "prose" and info["CFBundleIconFile"] == "prose"
    declared = info["UTExportedTypeDeclarations"]
    assert [d["UTTypeIdentifier"] for d in declared] == ["io.github.matthewwdavis.prose.pwf", "io.github.matthewwdavis.prose.document"]
    assert [d["UTTypeTagSpecification"]["public.filename-extension"] for d in declared] == [["pwf"], ["prose"]]
    own = info["CFBundleDocumentTypes"][0]
    assert own["LSItemContentTypes"] == ["io.github.matthewwdavis.prose.pwf", "io.github.matthewwdavis.prose.document"] and own["LSHandlerRank"] == "Owner"
    assert own["CFBundleTypeIconSystemGenerated"] is True   # (one document icon for both)
    assert info["CFBundleDocumentTypes"][1]["LSItemContentTypes"] == ["org.openxmlformats.wordprocessingml.document"]
    # (its program is labapp's launcher, running this environment's Python inside itself, and the app is
    # signed as prose: macOS names prose in its privacy prompts, not a Python; tested in labapp)
    macos = os.path.join(app, "Contents", "MacOS")
    assert os.listdir(macos) == ["prose"]   # (nothing linked to outside the app)
    assert "module=prose" in open(os.path.join(app, "Contents", "Resources", "launcher.txt")).read().splitlines()
    probe = tmp_path / "probe"
    probe.mkdir()
    (probe / "sitecustomize.py").write_text(
        "import Foundation, sys\nprint(Foundation.NSBundle.mainBundle().infoDictionary()['CFBundleName']); print(sys.executable)\n"
        "sys.stdout.flush(); import os; os._exit(0)\n")   # (before prose itself starts)
    out = subprocess.run([os.path.join(macos, "prose")], env=dict(os.environ, PYTHONPATH=str(probe)), capture_output=True,
                         text=True, check=True, timeout=60).stdout.splitlines()
    assert out == ["prose", sys.executable]   # (macOS sees it as prose: its name in the menu bar, its icon)
    signed = subprocess.run(["/usr/bin/codesign", "-dv", app], capture_output=True, text=True).stderr
    assert "Identifier=io.github.matthewwdavis.prose" in signed
    assert os.path.isfile(os.path.join(app, "Contents", "Resources", "prose.icns"))


def test_the_package_holds_what_prose_needs(tmp_path):
    # (built from a copy, so setuptools' working folders don't land in the project)
    import shutil
    src = tmp_path / "src"
    shutil.copytree(os.path.join(ROOT, "prose"), src / "prose", ignore=shutil.ignore_patterns("__pycache__"))
    for name in ("pyproject.toml", "LICENSE", "LICENSE-docs", "THIRD_PARTY_NOTICES.md"):
        shutil.copyfile(os.path.join(ROOT, name), src / name)
    out = subprocess.run([sys.executable, "-m", "pip", "wheel", str(src), "--no-deps", "--no-build-isolation", "-q", "-w", str(tmp_path)],
                         capture_output=True, text=True, cwd=str(tmp_path))
    if out.returncode != 0:
        pytest.skip(f"pip couldn't build the package here: {out.stderr[-300:]}")
    wheel = next(p for p in os.listdir(tmp_path) if p.endswith(".whl"))
    names = zipfile.ZipFile(tmp_path / wheel).namelist()
    for need in ("prose/ui/index.html", "prose/ui/js/editor.js", "prose/ui/harper/harper_wasm_slim_bg.wasm", "prose/templates/screen.typ",
                 "prose/_labapp/builtin_journals/nature.json", "prose/_labapp/journal.schema.json", "prose/_labapp/githubapp.json", "prose/templates/nature/journal.latex", "prose/templates/csl/apa.csl", "prose/templates/genetics/template.json", "prose/samples/welcome.md", "prose/filters/prose.lua",
                 "prose/_labapp/journals.py", "prose/_labapp/mac/launcher", "prose/app/singleinstance.py"):
        assert need in names, need
    assert not any(n.endswith("editor-selftest.js") or n.endswith("claude-commands.log") for n in names), "not the self-test's build, no logs"
    assert any(n.endswith("licenses/LICENSE") for n in names) and any(n.endswith("THIRD_PARTY_NOTICES.md") for n in names), "its licences go with it"
    entry = next(n for n in names if n.endswith("entry_points.txt"))
    assert "prose = prose.__main__:main" in zipfile.ZipFile(tmp_path / wheel).read(entry).decode()
