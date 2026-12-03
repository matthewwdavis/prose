"""Liquid Glass (View ▸ Glass): text over the glass stays readable, in every theme. Each theme's
see-through amounts (prose/themes.py glass_amounts, written into the page with its colours; read
by prose/ui/css/glass.css) over the worst the Mac's glass shows behind a window (_labapp/glass.py
WORST: the light glass over black, the dark glass over white) keep 4.5:1 for every text colour
on the ribbon, panes and status bar, at every level; pop-ups too, over the glass and over the
page. And the app's side of it: set_glass hands the level to labapp."""
import re
from pathlib import Path

import pytest

from prose import themes
from prose._labapp import glass

UI = Path(__file__).resolve().parents[1] / "prose" / "ui" / "css"
GLASS_CSS = (UI / "glass.css").read_text(encoding="utf-8")
LEVELS = ("subtle", "standard", "clear")


def written(theme_id: str) -> dict:
    """The --glass-* amounts (0-1) as the page gets them for a theme."""
    css = themes.css(theme_id)
    return {k: int(v) / 100 for k, v in re.findall(r"--glass-([a-z-]+): (\d+)%", css)}


def colours(theme_id: str) -> dict:
    """A theme's solid colours as the page gets them (--name: #hex)."""
    css = themes.css(theme_id).split(":root .ProseMirror")[0]
    return {k: v for k, v in re.findall(r"--([\w-]+): (#[0-9a-fA-F]{3,6})[;\s]", css)}


def contrast_amounts() -> tuple[float, float]:
    m = re.search(r':root\[data-glass-contrast="more"\]:not\(\[data-glass="off"\]\) \{ --glass-a: (\d+)%; --glass-pop-a: (\d+)%; \}', GLASS_CSS)
    return int(m.group(1)) / 100, int(m.group(2)) / 100


def css_amount(pattern: str) -> float:
    return int(re.search(pattern, GLASS_CSS).group(1)) / 100


def inks(t: dict) -> dict:
    """The text colours on glass: ink, and the greys taken part of the way to it (glass.css)."""
    two = css_amount(r"--ink-2: color-mix\(in srgb, var\(--glass-ink-2\) (\d+)%")
    three = css_amount(r"--ink-3: color-mix\(in srgb, var\(--glass-ink-3\) (\d+)%")
    assert (two, three) == (themes.GLASS_INK_2, themes.GLASS_INK_3)
    return {"ink": t["ink"], "ink-2": glass.mix(t["ink-2"], t["ink"], two), "ink-3": glass.mix(t["ink-3"], t["ink"], three)}


CASES = [(t["id"], level) for t in themes.THEMES for level in LEVELS + ("contrast",)]


@pytest.mark.parametrize("theme_id,level", CASES)
def test_chrome_text_over_glass(theme_id, level):
    t, got, dark = colours(theme_id), written(theme_id), themes.BY_ID[theme_id]["dark"]
    a = contrast_amounts()[0] if level == "contrast" else got[level]
    for panel in ("chrome", "chrome-2", "surface", "surface-2"):
        for name, ink in inks(t).items():
            r = glass.worst_contrast(ink, glass.mix(t[panel], "#000000", got["shade"]), a, dark)
            assert r >= 4.5, f"{theme_id}: {name} on {panel} at {level}: {r:.2f}"


@pytest.mark.parametrize("theme_id,level", CASES)
def test_popup_text_over_glass_and_page(theme_id, level):
    t, got, dark = colours(theme_id), written(theme_id), themes.BY_ID[theme_id]["dark"]
    a = contrast_amounts()[1] if level == "contrast" else got[f"pop-{level}"]
    worst = [glass.WORST[(m, "dark" if dark else "light")] for m in ("glass", "vibrancy")] + [0, 255]
    for panel in ("menu", "surface", "chrome"):
        for name, ink in inks(t).items():
            for back in worst:
                r = glass.contrast(ink, glass.mix(t[panel], (back,) * 3, a))
                assert r >= 4.5, f"{theme_id}: {name} on a {panel} pop-up at {level} over {back}: {r:.2f}"


def test_levels_go_from_most_to_least_colour():
    for t in themes.THEMES:
        got = written(t["id"])
        a = [got[level] for level in LEVELS]
        assert a == sorted(a, reverse=True), (t["id"], a)
    assert written("light")["clear"] < 0.75 and written("dark")["clear"] < 0.75


def test_the_stylesheet_takes_each_theme_s_amounts():
    # (glass.css's own numbers are Light's, for a page without the theme's style)
    light = written("light")
    for level in LEVELS:
        m = re.search(rf':root\[data-glass="{level}"\] \{{ --glass-a: var\(--glass-{level}, (\d+)%\); --glass-pop-a: var\(--glass-pop-{level}, (\d+)%\); \}}', GLASS_CSS)
        assert m and (int(m.group(1)) / 100, int(m.group(2)) / 100) == (light[level], light[f"pop-{level}"]), level
    assert 'data-theme="dark"' not in GLASS_CSS   # (a dark theme's amounts and shade come with it)
    assert written("dark")["shade"] == 0.7 and written("light")["shade"] == 1.0


def test_set_glass_hands_the_level_to_labapp(monkeypatch):
    from prose.app.api import Api
    got = {}

    def fake_apply(window, level, titlebar=None):
        got.update(window=window, level=level, titlebar=titlebar)
        return glass.state(level, {"reduceTransparency": False, "increaseContrast": False}, "glass")
    monkeypatch.setattr(glass, "apply", fake_apply)
    monkeypatch.setattr(glass, "watch", lambda cb: got.setdefault("watched", cb))
    api = Api.__new__(Api)
    api._windows, api._caller = {"1": "window one"}, type("C", (), {"win": "1"})()
    st = api.set_glass("clear", [243, 243, 245, 0.4])
    assert got["window"] == "window one" and got["level"] == "clear" and got["titlebar"] == [243, 243, 245, 0.4]
    assert st["effective"] == "clear" and st["material"] == "glass" and callable(got["watched"])


def test_set_glass_falls_back_to_the_page_imitation(monkeypatch):
    from prose.app.api import Api

    def broken(*a, **k):
        raise RuntimeError("no glass here")
    monkeypatch.setattr(glass, "apply", broken)
    monkeypatch.setattr(glass, "watch", lambda cb: None)
    api = Api.__new__(Api)
    api._windows, api._caller = {"1": object()}, type("C", (), {"win": "1"})()
    assert api.set_glass("standard")["material"] == "css"
