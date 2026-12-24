"""A window's page kept awake while people write together in it (editor/src/livesession.js). macOS slows the page of a
window that's behind others, minimised or in another space, and after a while the app too (App Nap), sometimes to one
step in many seconds: the connection then seems gone. The other person would read "away" of someone who only looked something up in a
browser, and the saving would move to them. So for as long as a session lasts, and no longer, that one page isn't
slowed, nor the app. The Mac still sleeps as it would.

Only macOS does this to a page with a connection open; elsewhere nothing is done here."""
from __future__ import annotations

import sys

# NSActivityUserInitiatedAllowingIdleSystemSleep
_AWAKE = 0x00FFFFFF & ~(1 << 20)
# WebKit's own switches, by key: a WebKit without them leaves the page as it was
_SLOWING = ("pageVisibilityBasedProcessSuppressionEnabled", "hiddenPageDOMTimerThrottlingEnabled")

# Those switches let the page's timers run at their time, and no more: macOS still puts the process of a page out of sight
# in its background class a few seconds on, where a busy Mac hardly runs it (24 December 2026: a clock of half a second
# stood still for a minute). A script the app has asked for and waits on keeps it out of there, so one is asked for that
# ends with the session. In a world of its own: the page's own scripts don't see it.
_WAIT = "globalThis.proseRest?.(); await new Promise((done) => { globalThis.proseRest = done; });"
_REST = "globalThis.proseRest?.();"

_held: dict[str, object] = {}   # window -> the activity (it lasts as long as it's kept)


def slowed(webview, on: bool) -> None:
    """Whether a page may be slowed while its window is hidden (on the main thread)."""
    prefs = webview.configuration().preferences()
    for key in _SLOWING:
        prefs.setValue_forKey_(on, key)


def waited_on(webview, on: bool) -> None:
    """The page's script the app waits on, begun or ended (on the main thread)."""
    from WebKit import WKContentWorld
    webview.callAsyncJavaScript_arguments_inFrame_inContentWorld_completionHandler_(
        _WAIT if on else _REST, {}, None, WKContentWorld.worldWithName_("prose awake"), lambda _got, _error: None)


def awake(win: str, on: bool, webview=None) -> bool:
    """The page of window `win` kept awake, or not any more. webview: gives its WKWebView (None: the window has
    closed). Whether it's awake now; never raises."""
    if sys.platform != "darwin":
        return False
    try:
        from Foundation import NSProcessInfo
        if on and win not in _held:
            _held[win] = NSProcessInfo.processInfo().beginActivityWithOptions_reason_(_AWAKE, "writing together")
        elif not on and win in _held:
            NSProcessInfo.processInfo().endActivity_(_held.pop(win))
        if webview is not None:
            from .._labapp.mac import on_main

            def tell():
                view = webview()
                slowed(view, not on)
                waited_on(view, on)
            on_main(tell)
    except Exception:   # noqa: BLE001 (they write together all the same, and may be away for the other at times)
        pass
    return win in _held
