"""prose's interface themes: the suite's 22 (the shared library's _labapp/themes.py: the same ids,
names and groups as mosaic and archive), each turned into prose's own colours.

A theme colours the interface: the ribbon, the panes, dialogs, menus, Settings, comment boxes and
the area round the pages. The page you type on stays white paper in every theme, with the text in
its printed colours, and so do the typeset pages: what you see is what prints. (prose's own Dark
alone can make the page dark too, as it always has; View ▸ Keep the Page White keeps it white.)

prose's own Light and Dark are its colours as they have always been (app.css has Light's as its
fallback), and View ▸ Accent Colour picks their accent. Every other theme colours the same window
from its own base colours (derive) and brings its own accent. Each theme sets the interface's
colour variables (VARS); the server writes the chosen theme into the page as it loads (no flash of
another theme), and Settings and View ▸ Theme swap it live. "Match the system" uses a day theme and
a night theme. Every theme keeps text readable: tests/test_themes.py checks each against the WCAG
contrast ratios (RULES), and tests/test_glass.py over Liquid Glass at every level. The RStudio
favourites take their colours from the editor themes of the same names (THIRD_PARTY_NOTICES.md).
"""
from __future__ import annotations

from ._labapp import themes as shared

# Slot -> CSS custom property (app.css's names)
VARS = {k: "--" + k.replace("_", "-") for k in (
    "chrome", "chrome_2", "line_color", "line_soft", "ink", "ink_2", "ink_3", "ink_faint",
    "accent", "accent_soft", "accent_line", "accent_ink", "accent_strong", "accent_veil", "accent_faint", "accent_half",
    "desk", "preview_desk", "surface", "surface_2", "hover", "menu", "menu_border", "overlay_hover", "preview_num_bg",
    "on_accent", "print", "figure_bg", "page", "rule_strong", "rule_soft", "link",
    "comment", "comment_active", "comment_line", "find", "find_current", "find_line",
    "ins", "del", "bad", "bad_soft", "warn", "warn_soft", "warn_line", "good", "good_soft", "good_strong",
    "gr_spelling", "gr_grammar", "gr_style", "sheet_shadow", "code_bg")}

# The accent's variables (View ▸ Accent Colour sets them in prose's own Light and Dark: app.js accentVars)
ACCENT_VARS = ("accent", "accent_soft", "accent_line", "accent_ink", "accent_strong", "accent_veil", "accent_faint", "accent_half")

# The page as printed: white, with Light's text colours (app.css's white-page block)
PAPER = "#ffffff"
PAPER_INK = "#1d1d22"

# prose's own Light and Dark (as app.css has had them; Dark's comment you're in and match Find is on
# a little paler since 2 Dec 2026, so its light text reads on them at 4.5:1: markcolours.js)
OWN = {
    "light": {
        "chrome": "#f3f3f5", "chrome_2": "#e9e9ec", "line_color": "#d4d4d9", "line_soft": "#ececf0",
        "ink": "#1d1d22", "ink_2": "#5c5c66", "ink_3": "#6f7480", "ink_faint": "rgba(60, 60, 66, .5)",
        "accent": "#2b5fc7", "accent_soft": "#dfe8fb", "accent_line": "#b8cbf3", "accent_ink": "#163f8f",
        "accent_strong": "#2f6fd6", "accent_veil": "rgba(43, 95, 199, .15)",
        "accent_faint": "rgba(43, 95, 199, .07)", "accent_half": "rgba(43, 95, 199, .55)", "desk": "#e6e6ea",
        "preview_desk": "#d9d9de", "surface": "#fff", "surface_2": "#fbfbfc", "hover": "#f6f7fb", "menu": "#f6f6f8",
        "menu_border": "rgba(0, 0, 0, .22)", "overlay_hover": "rgba(0, 0, 0, .07)",
        "preview_num_bg": "rgba(255, 255, 255, .8)", "on_accent": "#fff", "print": "#fff", "figure_bg": "#fff",
        "page": "#fff", "rule_strong": "#222", "rule_soft": "#ddd", "link": "#1a4fa8", "comment": "#fff1b8",
        "comment_active": "#ffd75e", "comment_line": "#f0c94d", "find": "#d6f5d2", "find_current": "#8ddc86",
        "find_line": "#3b9d45", "ins": "#1f6fd1", "del": "#c8352c", "bad": "#b8322a", "bad_soft": "#fdf1ef",
        "warn": "#96620a", "warn_soft": "#fdf8ec", "warn_line": "#d09a1d", "good": "#1d6b34", "good_soft": "#eff8f1",
        "good_strong": "#2e9a53", "gr_spelling": "#d33", "gr_grammar": "#2563eb", "gr_style": "#c58a00",
        "sheet_shadow": "0 1px 3px rgba(0, 0, 0, .18), 0 0 0 .5px rgba(0, 0, 0, .06)", "code_bg": "#f3f3f6",
    },
    "dark": {
        "chrome": "#2b2b30", "chrome_2": "#36363c", "line_color": "#45454d", "line_soft": "#34343a",
        "ink": "#e6e6ea", "ink_2": "#a6a6b0", "ink_3": "#8c8f99", "ink_faint": "rgba(220, 220, 230, .45)",
        "accent": "#6e9cff", "accent_soft": "#263552", "accent_line": "#3f5a8e", "accent_ink": "#a9c4ff",
        "accent_strong": "#4f86f7", "accent_veil": "rgba(110, 156, 255, .22)",
        "accent_faint": "rgba(110, 156, 255, .1)", "accent_half": "rgba(110, 156, 255, .6)", "desk": "#19191c",
        "preview_desk": "#141416", "surface": "#242428", "surface_2": "#202024", "hover": "#2f3038",
        "menu": "#2a2a2f", "menu_border": "rgba(255, 255, 255, .14)", "overlay_hover": "rgba(255, 255, 255, .08)",
        "preview_num_bg": "rgba(30, 30, 34, .8)", "on_accent": "#fff", "print": "#fff", "figure_bg": "#fff",
        "page": "#1e1e21", "rule_strong": "#d6d6dc", "rule_soft": "#45454d", "link": "#8fb3ff",
        "comment": "rgba(255, 214, 80, .28)", "comment_active": "rgba(255, 200, 40, .42)", "comment_line": "#c9a227",
        "find": "rgba(96, 205, 110, .26)", "find_current": "rgba(80, 200, 100, .5)", "find_line": "#57b863",
        "ins": "#6aa5ff", "del": "#ff6b5e", "bad": "#ff7a6e", "bad_soft": "#3b2522", "warn": "#e3ac4c",
        "warn_soft": "#3a3020", "warn_line": "#b8862a", "good": "#6fcf8a", "good_soft": "#1f3326",
        "good_strong": "#3fae65", "gr_spelling": "#ff6b6b", "gr_grammar": "#6aa5ff", "gr_style": "#e3ac4c",
        "sheet_shadow": "0 1px 3px rgba(0, 0, 0, .6), 0 0 0 .5px rgba(255, 255, 255, .07)", "code_bg": "#2a2a30",
    },
}


def _rgba(colour: str, alpha: float) -> str:
    r, g, b = shared._rgb(colour)
    return f"rgba({r}, {g}, {b}, {alpha:g})"


def paper_accent(accent: str) -> dict:
    """A theme's accent as it is on the white page (links, a selected figure's outline, the
    Landscape pages note): taken toward black until it reads at 4.5:1 on white and on its pale wash."""
    a = shared.readable(accent, [PAPER], toward="#000000")
    soft = shared.mix(PAPER, a, 0.12)
    a = shared.readable(a, [PAPER, soft], toward="#000000")
    soft = shared.mix(PAPER, a, 0.12)
    return {"accent": a, "accent_soft": soft, "accent_line": shared.mix(PAPER, a, 0.35),
            "accent_ink": shared.readable(shared.mix(a, "#000000", 0.25), [soft, PAPER], toward="#000000"),
            "accent_strong": a, "accent_veil": _rgba(a, 0.15), "accent_faint": _rgba(a, 0.07), "accent_half": _rgba(a, 0.55)}


def derive(t: dict) -> dict:
    """prose's colours for a shared theme: its panels, text and accent as they are, every colour
    that carries words nudged until it reads (shared.readable). The area round the pages is the
    theme's; the page and the typeset pages stay white."""
    b, dark = t["colors"], t["dark"]
    mix, readable = shared.mix, shared.readable
    hc = t["id"] == "contrast"
    own = OWN["dark" if dark else "light"]
    P, P2, T, M, A = b["panel"], b["panel2"], b["text"], b["muted"], b["accent"]
    c = {"surface": P, "chrome": P2, "hover": b["hover"], "line_color": b["line"]}
    c["chrome_2"] = b["hover"] if hc else mix(P2, T, 0.08 if dark else 0.06)
    c["line_soft"] = b["line"] if hc else mix(b["line"], P, 0.45)
    c["surface_2"] = mix(P, P2, 0.5)
    c["menu"] = mix(P, P2, 0.6)
    c["desk"] = b["bg"] if dark or hc else mix(b["bg"], T, 0.06)
    c["preview_desk"] = mix(c["desk"], "#000000", 0.2) if dark else mix(c["desk"], T, 0.05)
    c["code_bg"] = mix(P, T, 0.07)
    c["page"] = P   # (round the page you type on, in Pages Beside: the page itself stays white)
    c["print"] = c["figure_bg"] = PAPER
    # Words: on everything they sit on
    words = [P, P2, c["chrome_2"], c["hover"], c["menu"], c["surface_2"], c["code_bg"]]
    c["ink"] = readable(T, words + [c["desk"]])
    c["ink_2"] = readable(M, words, toward=c["ink"])
    c["ink_3"] = readable(mix(M, P, 0.15), [P, P2, c["surface_2"], c["menu"]], toward=c["ink"])
    c["ink_faint"] = mix(M, P, 0.4)
    # The accent: a pale wash and a line of it, the words on the wash, the accent's own words
    soft = b["pressed"] if hc else mix(P, A, 0.22 if dark else 0.14)
    c["accent_soft"] = soft
    c["accent_line"] = mix(P, A, 0.45 if dark else 0.4)
    c["accent"] = readable(A, [P, P2, soft], toward=c["ink"])
    c["accent_strong"] = c["accent"]
    c["accent_ink"] = readable(mix(A, T, 0.35), [soft, P, P2, c["hover"]], toward=c["ink"])
    c["accent_veil"] = _rgba(A, 0.22 if dark else 0.15)
    c["accent_faint"] = _rgba(A, 0.1 if dark else 0.07)
    c["accent_half"] = _rgba(A, 0.6 if dark else 0.55)
    on = b["accent_text"]
    c["on_accent"] = on if shared.contrast(on, c["accent"]) >= 4.5 else shared.ink(c["accent"])
    c["link"] = readable(A, [P, P2, c["surface_2"], c["hover"]], toward=c["ink"])
    # Marks and states
    c["rule_strong"], c["rule_soft"] = c["ink"], b["line"]
    c["ins"] = readable(own["ins"], [P, P2, c["hover"]], toward=c["ink"])
    c["del"] = readable(b["danger"], [P, P2, c["hover"]], toward=c["ink"])
    c["bad_soft"] = b["pressed"] if hc else mix(P, b["danger"], 0.18 if dark else 0.08)
    c["bad"] = readable(b["danger"], [P, P2, c["bad_soft"]], toward=c["ink"])
    c["warn_soft"] = b["pressed"] if hc else mix(P, b["warn"], 0.16 if dark else 0.1)
    c["warn"] = readable(b["warn"], [P, P2, c["warn_soft"]], toward=c["ink"])
    c["warn_line"] = mix(P, b["warn"], 0.7)
    c["good_soft"] = b["pressed"] if hc else mix(P, b["ok"], 0.16 if dark else 0.1)
    c["good"] = readable(b["ok"], [P, P2, c["good_soft"]], toward=c["ink"])
    c["good_strong"] = readable(b["ok"], [P], need=3, toward=c["ink"])
    c["gr_spelling"] = readable(b["danger"], [P], need=3, toward=c["ink"])
    c["gr_grammar"] = readable(b["focus"] if hc else A, [P], need=3, toward=c["ink"])
    c["gr_style"] = readable(b["warn"], [P], need=3, toward=c["ink"])
    # (comments' and Find's colours: the defaults, light or dark, until markcolours.js puts the chosen ones on)
    for k in ("comment", "comment_active", "comment_line", "find", "find_current", "find_line"):
        c[k] = own[k]
    c["menu_border"] = b["line"] if hc else own["menu_border"]
    c["overlay_hover"] = own["overlay_hover"]
    c["preview_num_bg"] = _rgba(P, 0.8)
    c["sheet_shadow"] = own["sheet_shadow"]
    return {k: c[k] for k in VARS}


def colours(t: dict) -> dict:
    """prose's colours for a shared theme: its own Light and Dark, or derived."""
    return dict(OWN[t["id"]]) if t["id"] in OWN else derive(t)


THEMES = shared.themes("prose", colors=colours)
BY_ID = {t["id"]: t for t in THEMES}
IDS = [t["id"] for t in THEMES]
GROUPS = shared.groups("prose")
GROUP_TITLES = {"prose": "prose", "RStudio": "RStudio favourites", "Crops": "Crops", "Science": "Science"}


def own(theme_id: str) -> bool:
    """prose's own Light or Dark: the accent is View ▸ Accent Colour's, and Dark may darken the page."""
    return theme_id in OWN


# Liquid Glass (View ▸ Glass; ui/css/glass.css): how much of each theme's colour is painted over
# the glass at each level, and over pop-ups ("pop-"): prose's own amounts (as glass.css has had
# them), or more where a theme's words need it to read over anything behind the window. High
# contrast stays solid.
GLASS_LEVELS = {False: {"subtle": 0.85, "standard": 0.60, "clear": 0.35, "pop-subtle": 0.92, "pop-standard": 0.88, "pop-clear": 0.84},
                True: {"subtle": 0.88, "standard": 0.72, "clear": 0.58, "pop-subtle": 0.92, "pop-standard": 0.88, "pop-clear": 0.84}}
# The grey words on glass are taken this much of the way to the text colour (glass.css)
GLASS_INK_2, GLASS_INK_3 = 0.45, 0.35


def glass_inks(c: dict) -> list:
    from ._labapp import glass
    return [c["ink"], glass.mix(c["ink_2"], c["ink"], GLASS_INK_2), glass.mix(c["ink_3"], c["ink"], GLASS_INK_3)]


def glass_amounts(theme: dict) -> dict:
    c = theme["colors"]
    chrome = shared.glass_panels([c[k] for k in ("chrome", "chrome_2", "surface", "surface_2")], theme["dark"])
    return shared.glass_amounts(theme["dark"], glass_inks(c), chrome, [c["menu"], c["surface"], c["chrome"]],
                                solid=theme["id"] == "contrast", levels=GLASS_LEVELS[theme["dark"]])


def _rules(theme_id: str) -> str:
    """One theme's style: its colours (and glass amounts) on the window, and the accent on the
    page: the theme's, made to read on white, or (prose's own Light and Dark) the Accent Colour's."""
    t = BY_ID[theme_id]
    out = f":root {{ {shared.block(t['colors'], VARS, t['dark'], glass_amounts(t))} }}"
    if own(theme_id):
        page = "; ".join(f"{VARS[k]}: inherit" for k in ACCENT_VARS)
    else:
        page = "; ".join(f"{VARS[k]}: {v}" for k, v in paper_accent(t["colors"]["accent"]).items())
    return f"{out}\n:root .ProseMirror {{ {page} }}"


def css(theme: str = "system", day: str = "light", night: str = "dark") -> str:
    """The interface's colours for a theme id, or "system" (day and night themes by the system's mode)."""
    if theme == "system":
        d, n = (day if day in BY_ID else "light"), (night if night in BY_ID else "dark")
        return f"{_rules(d)}\n@media (prefers-color-scheme: dark) {{\n{_rules(n)}\n}}"
    return _rules(theme if theme in BY_ID else "light")


def resolved(theme: str, day: str = "light", night: str = "dark", system_dark: bool = False) -> str:
    return shared.resolved(theme, day, night, system_dark)


def is_dark(theme: str, day: str = "light", night: str = "dark", system_dark: bool = False) -> bool:
    return BY_ID[resolved(theme, day, night, system_dark)]["dark"]


def setting(value) -> str:
    """The theme setting as saved, carried over: a theme's id or "system" (prose's Light, Dark and
    Use System Setting are the themes light and dark and Match the system); anything else, "system"."""
    return value if value == "system" or value in BY_ID else "system"


# What the gallery's pictures and View ▸ Theme need
PREVIEW = ("chrome", "chrome_2", "surface", "desk", "page", "ink", "ink_2", "line_color", "accent", "accent_soft")


def catalog() -> list[dict]:
    """The themes for the Settings gallery and View ▸ Theme: id, name, group, dark, own, preview
    colours (and the page's: white paper, or prose's Dark's own dark page)."""
    out = shared.catalog(THEMES, keys=PREVIEW)
    for t in out:
        t["own"] = own(t["id"])
        dark_page = t["id"] == "dark"
        t["colors"]["paper"] = OWN["dark"]["page"] if dark_page else PAPER
        t["colors"]["paper_ink"] = OWN["dark"]["ink"] if dark_page else PAPER_INK
    return out


# Contrast (WCAG 2) ------------------------------------------------------------------------------
# (foreground, background, minimum ratio): words 4.5:1 on everything they sit on; the accent as a
# mark, grammar underlines and the good mark 3:1. Colours with see-through parts (rgba) aren't here.
_PANELS = ("surface", "surface_2", "chrome", "chrome_2", "hover", "menu")
RULES = ([(f, b, 4.5) for f in ("ink", "ink_2") for b in _PANELS]
         + [("ink", "desk", 4.5), ("ink", "code_bg", 4.5), ("ink", "accent_soft", 4.5)]
         + [("ink_3", b, 4.5) for b in ("surface", "surface_2", "chrome", "menu")]
         + [("accent_ink", b, 4.5) for b in ("accent_soft", "surface", "chrome")]
         + [("accent", b, 4.5) for b in ("surface", "chrome", "accent_soft")]
         + [("on_accent", "accent", 4.5), ("on_accent", "accent_strong", 4.5)]
         + [("link", b, 4.5) for b in ("surface", "chrome", "hover")]
         + [("bad", "bad_soft", 4.5), ("bad", "surface", 4.5), ("warn", "warn_soft", 4.5), ("warn", "surface", 4.5),
            ("good", "good_soft", 4.5), ("good", "surface", 4.5), ("ins", "surface", 4.5), ("del", "surface", 4.5)]
         + [(k, "surface", 3) for k in ("gr_spelling", "gr_grammar", "gr_style", "good_strong", "accent_strong")])

# The page: its text and the accent there on white (prose's own Dark with its dark page aside)
PAPER_RULES = [("accent", PAPER, 4.5), ("accent_ink", "accent_soft", 4.5), ("accent_ink", PAPER, 4.5), ("#ffffff", "accent", 4.5)]

# Where prose's own Light and Dark, as they have always been, fall short of RULES with the default
# blue accent. They're kept as they are (his colours); View ▸ Accent Colour's own shades apply there.
# (Light and Dark's faintest grey words on the tab bar and menus are 4.2-4.4:1; Light's style underline
# is 3.0:1 to two places; Dark's white words on its light blue are 2.7-3.5:1.)
OWN_EXCEPTIONS = {
    "light": {("ink_3", "chrome"), ("ink_3", "menu"), ("gr_style", "surface")},
    "dark": {("ink_3", "chrome"), ("ink_3", "menu"), ("on_accent", "accent"), ("on_accent", "accent_strong")},
}


def check(theme: dict) -> list[str]:
    """The contrast rules a theme breaks, as readable lines (empty if none)."""
    skip = OWN_EXCEPTIONS.get(theme["id"], set())
    bad = shared.check(theme, [r for r in RULES if (r[0], r[1]) not in skip])
    if not own(theme["id"]):
        bad += shared.check({"id": f"{theme['id']} (page)", "colors": paper_accent(theme["colors"]["accent"])}, PAPER_RULES)
    return bad
