"""prose's interface themes (prose/themes.py): the suite's 22, each readable in prose's colours,
the page white paper in every one of them (prose's own Dark with its dark page aside), the accent
on the page readable on white, comments' and Find's colours readable on the page, Light and Dark as
they have always been, the theme chosen written into the page from the first paint, and the old
Light / Dark / Use System Setting carried over."""
import json
import os
import re
import urllib.request
from pathlib import Path

import pytest

from prose import themes
from prose._labapp import themes as shared

ROOT = Path(__file__).resolve().parents[1]
APP_CSS = (ROOT / "prose" / "ui" / "css" / "app.css").read_text(encoding="utf-8")
MARKS_JS = (ROOT / "editor" / "src" / "markcolours.js").read_text(encoding="utf-8")


def css_block(selector: str) -> dict:
    """app.css's --name: value pairs in the block for a selector."""
    i = APP_CSS.index(selector + " {\n")
    body = APP_CSS[i:APP_CSS.index("\n}", i)]
    return dict(re.findall(r"--([\w-]+):\s*([^;]+);", body))


def test_the_suite_s_22_themes_with_mosaic_s_ids_names_and_groups():
    assert [t["id"] for t in themes.THEMES] == shared.IDS and len(themes.THEMES) == 22
    assert [(t["name"], t["dark"]) for t in themes.THEMES] == [(t["name"], t["dark"]) for t in shared.THEMES]
    assert [t["group"] for t in themes.THEMES[:3]] == ["prose"] * 3 and themes.GROUPS == ["prose", "RStudio", "Crops", "Science"]
    for t in themes.THEMES:
        assert set(t["colors"]) == set(themes.VARS), t["id"]
        # (dark themes have dark panels, light ones light: form controls follow color-scheme)
        assert (shared.luminance(t["colors"]["surface"]) < 0.2) == t["dark"], t["id"]


@pytest.mark.parametrize("theme", themes.THEMES, ids=lambda t: t["id"])
def test_every_theme_is_readable_in_prose(theme):
    # Words 4.5:1 on every surface they sit on (ribbon, panes, menus, dialogs, comment boxes, the
    # View tab's wash, the states' notes); marks 3:1; the theme's accent on the white page 4.5:1
    assert themes.check(theme) == []


def test_only_light_and_dark_keep_their_old_shortfalls():
    # (prose's own Light and Dark, unchanged: what they miss is listed, and nothing else may)
    assert set(themes.OWN_EXCEPTIONS) == {"light", "dark"}
    for tid, skipped in themes.OWN_EXCEPTIONS.items():
        missed = {(r.split(" ")[1], r.split(" on ")[1].split(" ")[0]) for r in shared.check(themes.BY_ID[tid], themes.RULES)}
        assert missed == skipped, tid


def test_light_and_dark_are_prose_s_colours_as_before():
    # app.css keeps Light's as the page's own (before the theme style is in), and the white page's
    root = css_block(":root")
    light = themes.OWN["light"]
    assert {k: v for k, v in root.items() if k != "ui"} == {themes.VARS[k][2:]: v for k, v in light.items()}
    paper = css_block(':root[data-page="white"] .ProseMirror')
    assert paper["page"] == "#fff" and paper["ink"] == "#1d1d22" and paper["print"] == "#fff"
    assert all(paper[k] == root[k] for k in paper), "the white page is Light's colours"
    # Dark as app.css had it (now here, written into the page with the rest)
    dark = themes.OWN["dark"]
    assert (dark["chrome"], dark["surface"], dark["ink"], dark["page"], dark["desk"]) == ("#2b2b30", "#242428", "#e6e6ea", "#1e1e21", "#19191c")
    assert ':root[data-theme="dark"] {' not in APP_CSS   # (one place for each theme's colours)


@pytest.mark.parametrize("theme", [t for t in themes.THEMES if not themes.own(t["id"])], ids=lambda t: t["id"])
def test_the_page_stays_white_paper(theme):
    c = theme["colors"]
    assert c["print"] == c["figure_bg"] == "#ffffff"   # (the typeset pages, and figures)
    # The page you type on takes app.css's paper colours (data-page="white", set in every theme but
    # prose's Dark), and the theme's accent made to read on white
    page = themes.css(theme["id"]).split(":root .ProseMirror {")[1]
    accent = re.search(r"--accent: (#[0-9a-f]{6})", page).group(1)
    assert shared.contrast(accent, "#ffffff") >= 4.5
    assert "inherit" not in page


def test_light_and_dark_put_the_accent_colour_on_the_page():
    # (View ▸ Accent Colour's shades, set by app.js: the theme style leaves them be)
    for tid in ("light", "dark"):
        page = themes.css(tid).split(":root .ProseMirror {")[1]
        assert "--accent: inherit" in page and "#" not in page


def _marks() -> dict:
    """markcolours.js's colours: {key: {"light": {...}, "dark": {...}}}."""
    out = {}
    for m in re.finditer(r'(\w+): \{ name: "\w+", light: \{ fill: "([^"]+)", strong: "([^"]+)", line: "([^"]+)" \},\s*dark: \{ fill: "([^"]+)", strong: "([^"]+)", line: "([^"]+)" \} \}', MARKS_JS):
        out[m.group(1)] = {"light": dict(zip(("fill", "strong", "line"), m.group(2, 3, 4))), "dark": dict(zip(("fill", "strong", "line"), m.group(5, 6, 7)))}
    assert len(out) == 7
    return out


def _over(colour: str, back: str) -> str:
    """A colour (#hex, or rgba(r, g, b, a)) as it shows over a background."""
    m = re.fullmatch(r"rgba\((\d+), (\d+), (\d+), ([\d.]+)\)", colour)
    if not m:
        return colour
    return shared.mix(back, shared.hex_of(tuple(int(m.group(i)) for i in (1, 2, 3))), float(m.group(4)))


@pytest.mark.parametrize("theme", themes.THEMES, ids=lambda t: t["id"])
def test_comments_and_search_matches_stay_readable_on_the_page(theme):
    # On the white page (every theme): the light shades under the paper's ink; on prose's Dark's dark
    # page: the dark shades under Dark's ink. Every comment and search colour, plain and strong.
    pages = [("#ffffff", themes.PAPER_INK, "light")]
    if theme["id"] == "dark":
        pages.append((themes.OWN["dark"]["page"], themes.OWN["dark"]["ink"], "dark"))
    for back, ink, shade in pages:
        for key, c in _marks().items():
            for part in ("fill", "strong"):
                r = shared.contrast(ink, _over(c[shade][part], back))
                assert r >= 4.5, f"{theme['id']}: {key} {part} on a {shade} page: {r:.2f}"
    # (the white page's marks: app.css and markcolours.js both put the light shades there)
    assert ':root[data-page="white"] .ProseMirror' in MARKS_JS


def test_css_for_a_theme_and_for_day_and_night():
    one = themes.css("dracula")
    assert "--surface: #282a36" in one and "color-scheme: dark" in one and "prefers-color-scheme" not in one
    both = themes.css("system", "pistachio", "monokai")
    day, night = both.split("@media (prefers-color-scheme: dark)")
    assert "--surface: #fbfaf2" in day and "--surface: #272822" in night
    assert both.count(":root .ProseMirror {") == 2
    assert "--surface: #fff;" in themes.css("no-such-theme")   # (an unknown theme: Light)
    sys_default = themes.css("system")
    assert "--surface: #fff;" in sys_default.split("@media")[0] and "--surface: #242428;" in sys_default.split("@media")[1]


def test_glass_amounts_light_and_dark_as_before_high_contrast_solid():
    before = {False: {"subtle": 0.85, "standard": 0.60, "clear": 0.35, "pop-subtle": 0.92, "pop-standard": 0.88, "pop-clear": 0.84},
              True: {"subtle": 0.88, "standard": 0.72, "clear": 0.58, "pop-subtle": 0.92, "pop-standard": 0.88, "pop-clear": 0.84}}
    assert themes.glass_amounts(themes.BY_ID["light"]) == before[False]
    assert themes.glass_amounts(themes.BY_ID["dark"]) == before[True]
    assert set(themes.glass_amounts(themes.BY_ID["contrast"]).values()) == {1.0}
    assert "--glass-standard: 60%" in themes.css("light") and "--glass-shade: 70%" in themes.css("dark")


def test_catalogue_for_the_gallery_and_the_menu():
    cat = themes.catalog()
    assert [t["id"] for t in cat] == shared.IDS
    assert [t["own"] for t in cat][:3] == [True, True, False] and not any(t["own"] for t in cat[3:])
    by = {t["id"]: t for t in cat}
    assert by["dark"]["colors"]["paper"] == "#1e1e21" and by["dracula"]["colors"]["paper"] == "#ffffff"
    assert set(themes.PREVIEW) <= set(by["walnut"]["colors"])
    assert themes.GROUP_TITLES == {"prose": "prose", "RStudio": "RStudio favourites", "Crops": "Crops", "Science": "Science"}


@pytest.fixture
def api(monkeypatch, tmp_path):
    from prose.app import api as api_module
    monkeypatch.setattr(api_module, "SETTINGS_DIR", str(tmp_path))
    monkeypatch.setattr(api_module, "PREFS_FILE", str(tmp_path / "prefs.json"))

    def make(saved=None):
        if saved is not None:
            (tmp_path / "prefs.json").write_text(json.dumps(saved), encoding="utf-8")
        return api_module.Api()
    return make


@pytest.mark.parametrize("saved,theme", [("light", "light"), ("dark", "dark"), ("system", "system"), ("sepia", "system"), ("walnut", "walnut")])
def test_the_old_appearance_carries_over(api, saved, theme):
    # (prose's Light, Dark and Use System Setting were saved as "theme": the same words are the
    # themes Light and Dark and Match the system, by day Light and at night Dark)
    prefs = api({"user_name": "M", "theme": saved, "accent": "green", "pageWhite": True}).prefs_get()
    assert prefs["theme"] == theme and prefs["accent"] == "green" and prefs["pageWhite"] is True
    assert prefs.get("theme_day", "light") == "light" and prefs.get("theme_night", "dark") == "dark"


def test_a_day_or_night_theme_no_longer_known_goes_back_to_light_or_dark(api):
    prefs = api({"theme": "system", "theme_day": "gone", "theme_night": "monokai"}).prefs_get()
    assert (prefs["theme_day"], prefs["theme_night"]) == ("light", "monokai")
    assert "theme" not in api({"user_name": "M"}).prefs_get()   # (never chosen: Match the system, app.js)


def test_the_server_writes_the_chosen_theme_into_the_page(api):
    from prose.app.server import start_server
    a = api({"theme": "walnut"})
    srv = start_server(a)
    try:
        html = urllib.request.urlopen(srv.url + "ui/index.html").read().decode("utf-8")
    finally:
        srv.shutdown()
    assert '<style id="theme-vars">:root { --chrome: ' in html and "--surface: #3a2a1e" in html
    assert html.index("css/app.css") < html.index('<style id="theme-vars">') < html.index("css/glass.css")
    assert '<link rel="stylesheet" href="../labapp/themes.css">' in html
    assert a.theme_css("system", "pistachio", "monokai") == themes.css("system", "pistachio", "monokai")


def test_the_menus_and_report_know_the_theme_settings():
    from prose import diagnostics
    assert {"theme", "theme_day", "theme_night", "accent"} <= set(diagnostics.SAFE_TEXT)


def test_the_credits_for_the_code_editor_themes():
    notices = (ROOT / "THIRD_PARTY_NOTICES.md").read_text(encoding="utf-8")
    assert "## Interface themes after code-editor themes" in notices
    for line in shared.CREDITS.splitlines():
        if line.startswith("- **"):
            assert line in notices, line


def test_the_first_paint_s_highlight_colours_are_the_defaults():
    # (before markcolours.js puts the chosen ones on: yellow comments, green search matches, in a
    # light or a dark theme's shades)
    m = _marks()
    for t in themes.THEMES:
        shade = "dark" if t["dark"] else "light"
        c = t["colors"]
        assert (c["comment"], c["comment_active"], c["comment_line"]) == tuple(m["yellow"][shade][k] for k in ("fill", "strong", "line")), t["id"]
        assert (c["find"], c["find_current"], c["find_line"]) == tuple(m["green"][shade][k] for k in ("fill", "strong", "line")), t["id"]
