#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Excalibook's end-to-end checks, on a device or emulator with the debug build installed.

  e2e.py [CHECK ...]      every check, or only those named

The checks drive the app's own web view over DevTools (tools/devtools.py) and the debug build's
test hooks, read the app's log, and read files back with adb. They put the canvas and the
library back as they found them and delete their xb-smoke* files from Download. One line per
result; the exit status is the number of failures.
"""
import json
import subprocess
import sys
import time

from devtools import PACKAGE, DevToolsError, adb
from device import PREFIX, delete_test_files, hook, incoming, log_lines, mark, wait_log
from session import API, Run, drawing, png
from file_checks import (check_changed, check_crashedpick, check_emptied, check_gone, check_history, check_incoming, check_killedpick, check_noticeback,
                         check_onemoment, check_readonly, check_restart, check_resume, check_saveas, check_saveback,
                         check_savefail, check_savegate, check_toasts, check_trashed, check_unfiled)


def check_boot(run):
    info = run.page.eval(f"[!!window.excalibook, !!{API}, 'showSaveFilePicker' in window, excalibookApp.version]")
    run.ok("boot", info[0] and info[1], f"channel {info[0]}, File System Access {info[2]}, version {info[3]}")


def check_persist(run):
    ids = ["xb-persist-a", "xb-persist-b"]
    run.page.eval(f"""(() => {{ const els = excalibookApp.lib.convertToExcalidrawElements([
        {{ type: "rectangle", id: "{ids[0]}", x: 0, y: 0, width: 80, height: 50 }},
        {{ type: "arrow", id: "{ids[1]}", x: 100, y: 25, width: 120, height: 0 }},
        {{ type: "text", id: "xb-persist-t", x: 0, y: 90, text: "kept" }}], {{ regenerateIds: false }});
      {API}.updateScene({{ elements: els, appState: {{ theme: "dark", zoom: {{ value: 1.5 }}, scrollX: 123, scrollY: -45 }} }}); }})()""")
    time.sleep(1)
    run.restart()
    # The editor is up before the stored drawing is on it.
    els = run.page.wait(f"(() => {{ const ids = {API}.getSceneElements().map(e => e.id).sort(); return ids.length && ids; }})()",
                        what="the drawing")
    view = run.page.eval(f"(() => {{ const s = {API}.getAppState(); return [s.theme, s.zoom.value, Math.round(s.scrollX), Math.round(s.scrollY)]; }})()")
    run.ok("persist drawing", els == sorted(ids + ["xb-persist-t"]), f"elements {els}")
    run.ok("persist view", view == ["dark", 1.5, 123, -45], f"view {view}")


def check_export(run):
    r = run.page.eval(f"""(async () => {{ const lib = excalibookApp.lib;
      const elements = lib.convertToExcalidrawElements([{{ type: "text", x: 0, y: 0, text: "Export" }}]);
      const svg = await lib.exportToSvg({{ elements, appState: {{ exportBackground: true }}, files: null }});
      const blob = await lib.exportToBlob({{ elements, mimeType: "image/png", files: null }});
      const s = svg.outerHTML; return [blob.size, s.includes("@font-face"), /font\\/woff2;base64,/.test(s) || /base64,[A-Za-z0-9+/]{{200}}/.test(s)];
    }})()""")
    run.ok("export", r[0] > 500 and r[1] and r[2], f"PNG {r[0]} bytes, SVG embeds a font: {r[1] and r[2]}")


def check_narrow(run):
    layout = (f"(() => {{ const c = document.querySelector('.excalidraw'); const w = innerWidth;"
              " const off = [...document.querySelectorAll('.App-toolbar, .App-menu_top button, .App-bottom-bar')]"
              "   .some(e => e.getBoundingClientRect().right > w + 1);"
              " return [c.classList.contains('excalidraw--mobile'), !!document.querySelector('.zoom-in-button'), off]; })()")
    run.page.call("Emulation.setDeviceMetricsOverride", width=560, height=372, deviceScaleFactor=0, mobile=False)
    time.sleep(1.5)
    narrow = run.page.eval(layout)
    run.page.call("Emulation.clearDeviceMetricsOverride")
    time.sleep(1.5)
    wide = run.page.eval(layout)
    run.ok("narrow", narrow == [True, False, False] and wide[0] is False and wide[1],
           f"narrow (compact, zoom buttons, off the edge) {narrow}, wide {wide}")


# The top row's parts on the page, by name: each one's left, right, top and height, for those shown.
ROW = """(() => { const parts = { menu: '.App-menu_top .main-menu-trigger', toolbar: '.App-toolbar-container > .App-toolbar',
  gear: '.xb-gear', library: '.App-menu_top .default-sidebar-trigger', panel: '.sidebar__header__buttons' };
  return Object.fromEntries(Object.entries(parts).flatMap(([name, selector]) => {
    const e = document.querySelector(selector); if (!e) return [];
    const b = e.getBoundingClientRect(); return [[name, [b.left, b.right, b.top, b.height]]]; })); })()"""
# Window sizes: a phone, a tablet each way, Excalibook's smallest and its default window, half of a
# wide display, the desktop row's narrowest widths, and a 13-inch display.
ROW_SIZES = [(360, 740), (412, 915), (560, 420), (729, 600), (730, 600), (763, 600), (764, 600), (797, 700), (798, 700),
             (800, 1280), (837, 700), (838, 700), (1040, 700), (1280, 800), (1557, 973)]


def row_problems(parts, width):
    """What is wrong with a measured row: a height that isn't 48px, a center line of its own, a part
    past the window's edge, or two that overlap. (The panel, open, covers the row's end.)"""
    wrong = []
    centers = {name: top + height / 2 for name, (_, _, top, height) in parts.items()}
    if max(centers.values()) - min(centers.values()) > 0.6:
        wrong.append(f"center lines {centers}")
    row = {name: box for name, box in parts.items() if name != "panel"}
    wrong += [f"{name} is {box[3]}px tall" for name, box in row.items() if abs(box[3] - 48) > 0.6]
    wrong += [f"{name} crosses the edge ({box[0]} to {box[1]})" for name, box in row.items()
              if box[0] < -0.6 or box[1] > width + 0.6]
    spans = sorted((box[0], box[1], name) for name, box in row.items())
    wrong += [f"{b[2]} overlaps {a[2]}" for a, b in zip(spans, spans[1:]) if b[0] < a[1] - 0.6]
    return wrong


def check_toprow(run):
    """The menu button, the toolbar, the gear and Library share one height and one center line, inside
    the window, at every size; light and dark; with the editor laid out right to left; and with the
    Library panel open, whose buttons sit on the same line."""
    wrong, measured = [], 0
    set_dir = "document.querySelector('.excalidraw').setAttribute('dir', '%s')"
    try:
        for width, height in ROW_SIZES:
            run.page.call("Emulation.setDeviceMetricsOverride", width=width, height=height, deviceScaleFactor=0, mobile=False)
            time.sleep(0.8)
            for theme, direction, panel in (("light", "ltr", False), ("dark", "ltr", False), ("light", "rtl", False),
                                            ("light", "ltr", True), ("dark", "rtl", True)):
                sidebar = "{ name: 'default', tab: 'library' }" if panel else "null"
                run.page.eval(f"{API}.updateScene({{ appState: {{ theme: '{theme}', openSidebar: {sidebar} }} }})")
                run.page.eval(set_dir % direction)
                time.sleep(0.4)
                parts = run.page.eval(ROW)
                want = {"toolbar", "gear"} | ({"menu", "library"} if width >= 730 else set()) | ({"panel"} if panel else set())
                measured += 1
                problems = row_problems(parts, width) if set(parts) == want else [f"shows {sorted(parts)}, not {sorted(want)}"]
                wrong += [f"{width}x{height} {theme} {direction}{' panel' if panel else ''}: {p}" for p in problems]
    finally:
        run.page.eval(set_dir % "ltr")
        run.page.eval(f"{API}.updateScene({{ appState: {{ theme: 'light', openSidebar: null }} }})")
        run.page.call("Emulation.clearDeviceMetricsOverride")
        time.sleep(1.5)
    run.ok("toprow", not wrong, "; ".join(wrong[:4]) if wrong else f"{measured} layouts, one height and one center line")


def check_rtl(run):
    """With the app's own UI right to left, an English sentence in Settings still ends with its period,
    and stands against the right edge of its column."""
    run.page.key(",", "Comma", 188, modifiers=2)
    run.page.wait("!!document.querySelector('.xb-page .xb-note')", what="Settings")
    before = run.page.eval("document.documentElement.dataset.xbDir ?? ''")
    try:
        run.page.eval("document.documentElement.dataset.xbDir = 'rtl'")
        measured = run.page.eval("""[...document.querySelectorAll('.xb-page :is(.xb-supporting, .xb-note, .xb-copyright)')]
          .filter(e => e.textContent.endsWith('.')).map(e => { const t = e.firstChild, n = t.length, at = (from) => {
            const r = document.createRange(); r.setStart(t, from); r.setEnd(t, from + 1); return r.getBoundingClientRect(); };
            const box = e.getBoundingClientRect(), pad = parseFloat(getComputedStyle(e).paddingRight);
            return [at(n - 1).left > at(n - 2).left, Math.abs(box.right - pad - at(n - 1).right) < 1.5]; })""")
    finally:
        run.page.eval(f"document.documentElement.dataset.xbDir = {json.dumps(before)}")
        run.page.key("Escape", "Escape", 27)
    good = sum(1 for m in measured if m == [True, True])
    run.ok("rtl", len(measured) >= 4 and good == len(measured), f"{good} of {len(measured)} sentences end with their period, at the right edge")


def check_keys(run):
    named = run.page.eval("document.querySelector('.main-menu-trigger')?.getAttribute('aria-label')")
    run.page.eval("document.querySelector('.main-menu-trigger').focus()")
    run.page.key("Enter", "Enter", 13, text="\r")
    opened = run.page.wait("!!document.querySelector('.dropdown-menu')", what="the menu")
    run.page.key("ArrowDown", "ArrowDown", 40)
    moved = run.page.eval("!!document.activeElement?.closest('.dropdown-menu')")
    run.page.key("Escape", "Escape", 27)
    run.page.eval(f"{API}.updateScene({{ appState: {{ openDialog: {{ name: 'help' }} }} }})")
    href = run.page.wait("[...document.querySelectorAll('.HelpDialog__btn')].map(a => a.href)"
                         ".find(h => h.includes('/issues')) || ''", what="Help's issue link")
    run.page.eval(f"{API}.updateScene({{ appState: {{ openDialog: null }} }})")
    run.ok("keys", bool(named) and opened and moved and "jessejamesjohnston/excalibook/issues" in href,
           f"label {named!r}, Enter opens {opened}, Down moves {moved}, issues {href}")


def browser_starts():
    """The system's log lines for activities the app started for a web link: the intent, with the
    package it was sent to, and never the URL's path (the log shows dat=https://host/...)."""
    lines = adb("logcat", "-d", "-s", "ActivityTaskManager").splitlines()
    return [l for l in lines if " START " in l and f"({PACKAGE})" in l and "dat=http" in l]


def click(run, x, y):
    for kind in ("mouseMoved", "mousePressed", "mouseReleased"):
        run.page.call("Input.dispatchMouseEvent", type=kind, x=x, y=y, clickCount=1,
                      button="none" if kind == "mouseMoved" else "left")
        time.sleep(0.15)


def check_links(run):
    """A link on a shape (its canvas icon) and Help's links open in a new tab of the default browser;
    the editor stays."""
    results = []
    # The default browser, as the system holds it (the emulator's must be set: without one Android asks).
    browser = adb("shell", "cmd", "role", "get-role-holders", "--user", "0", "android.app.role.BROWSER").strip()
    for what in ("shape", "help"):
        mark()
        before = len(browser_starts())
        if what == "shape":
            run.blank_canvas()
            run.page.eval(f"""(() => {{ const e = {{ type: "rectangle", id: "xb-link", x: 300, y: 300, width: 200, height: 120,
                          angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2,
                          strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [], frameId: null, roundness: null, seed: 1,
                          version: 2, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1,
                          link: "https://example.com/xb-smoke", locked: false, index: "a0" }};
                          {API}.updateScene({{ elements: [e], appState: {{ scrollX: 0, scrollY: 0, zoom: {{ value: 1 }} }} }}); }})()""")
            time.sleep(0.5)
            o = run.page.eval(f"(() => {{ const s = {API}.getAppState(); return [s.offsetLeft, s.offsetTop]; }})()")
            # Excalidraw's link icon sits 8 px right of and above the shape's top-right corner at zoom 1.
            click(run, 500 + 8 + o[0], 300 - 8 + o[1])
        else:
            run.page.eval(f"{API}.updateScene({{ appState: {{ openDialog: {{ name: 'help' }} }} }})")
            time.sleep(1)  # the dialog animates in; measure the link where it comes to rest
            box = run.page.wait("(() => { const a = [...document.querySelectorAll('.HelpDialog__btn')]"
                                ".find(a => a.href.includes('/issues')); if (!a) return null;"
                                " const b = a.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()",
                                what="Help's issue link")
            click(run, box[0], box[1])
        deadline = time.time() + 10
        while len(browser_starts()) == before and time.time() < deadline:
            time.sleep(0.5)
        new = browser_starts()[before:]
        logged = wait_log("opened a link outside https to web", timeout=5)
        adb("shell", "am", "start", "-n", f"{PACKAGE}/.EditorActivity")
        time.sleep(1)
        stayed = run.page.eval("location.pathname === '/' && !!document.querySelector('.excalidraw')")
        if what == "help":
            run.page.eval(f"{API}.updateScene({{ appState: {{ openDialog: null }} }})")
        host = "example.com" if what == "shape" else "github.com"
        to_browser = (len(new) == 1 and f"dat=https://{host}/" in new[0] and bool(browser)
                      and f"pkg={browser} " in new[0] and "ResolverActivity" not in new[0])
        results.append(f"{what}: one browser start {to_browser}, logged {logged}, editor stayed {stayed}")
        run.ok(f"links-{what}", to_browser and logged and stayed, results[-1])


def check_library(run):
    item = {"id": "xb-lib-item", "status": "unpublished", "created": 1,
            "elements": json.loads(drawing(["xb-lib-shape"]))["elements"]}
    lib = json.dumps({"type": "excalidrawlib", "version": 2, "source": "e2e", "libraryItems": [item]}).encode()
    incoming(f"{PREFIX}.excalidrawlib", lib)
    has = f"{API}.updateLibrary({{ libraryItems: [], merge: true }}).then(items => items.some(i => i.id === 'xb-lib-item'))"
    deadline = time.time() + 20
    found = False
    while time.time() < deadline and not found:
        found = run.page.eval(has)
        time.sleep(0.5)
    run.page.eval(f"""{API}.updateLibrary({{ libraryItems: [], merge: true }}).then(items =>
      {API}.updateLibrary({{ libraryItems: items.filter(i => i.id !== 'xb-lib-item'), merge: false }}))""")
    run.page.eval(f"{API}.updateScene({{ appState: {{ openSidebar: null }} }})")
    run.ok("library", found, "the library item arrived" if found else "no library item")


def check_image(run):
    before = run.page.eval(f"{API}.getSceneElements().filter(e => e.type === 'image').length")
    incoming(f"{PREFIX}.png", png())
    try:
        after = run.page.wait(f"(() => {{ const n = {API}.getSceneElements().filter(e => e.type === 'image').length;"
                              f" return n > {before} && n; }})()", what="the image")
    except DevToolsError:
        after = before
    run.ok("image", after > before, f"images on the canvas {before} -> {after}")


def check_partway(run):
    """The debug hook makes the next file fail partway: one toast, nothing on the canvas."""
    run.blank_canvas()
    mark()
    hook("break-next-read")
    incoming(f"{PREFIX}-partway.excalidraw", drawing(["xb-partway"]))
    logged = wait_log("couldn't read a file")
    time.sleep(1.5)
    landed = run.page.eval(f"{API}.getSceneElements().some(e => e.id === 'xb-partway')")
    run.ok("partway", logged and not landed, f"logged {logged}, landed on the canvas {landed}")


def check_inplace(run):
    """Spec 1.8: changes to the window and the device's settings never reload the page."""
    stamp = run.page.eval("window.xbStamp = Math.random().toString(36)")
    changes = [("night", ["cmd", "uimode", "night", "yes"], ["cmd", "uimode", "night", "no"]),
               ("display size", ["wm", "density", "400"], ["wm", "density", "reset"]),
               ("font size", ["settings", "put", "system", "font_scale", "2.0"], ["settings", "put", "system", "font_scale", "1.0"]),
               ("screen size", ["wm", "size", "1600x1200"], ["wm", "size", "reset"]),
               ("rotation", ["settings", "put", "system", "user_rotation", "1"], ["settings", "put", "system", "user_rotation", "0"])]
    adb("shell", "settings", "put", "system", "accelerometer_rotation", "0", check=False)
    reloaded = []
    for name, change, undo in changes:
        try:
            adb("shell", *change)
            time.sleep(2.5)
            if run.page.eval("window.xbStamp") != stamp:
                reloaded.append(name)
        finally:
            adb("shell", *undo, check=False)
            time.sleep(2.5)
    if run.page.eval("window.xbStamp") != stamp:
        reloaded.append("undoing the changes")
    run.ok("inplace", not reloaded, f"reloaded by {reloaded}" if reloaded else "night, display size, font size, screen size, rotation")


def check_offline(run):
    lines = [l for l in log_lines() if "blocked network request" in l or "no such file in the app" in l]
    run.ok("offline", not lines, "; ".join(lines[:3]) if lines else "nothing reached out, nothing missing")


CHECKS = {"boot": check_boot, "persist": check_persist, "export": check_export, "incoming": check_incoming,
          "saveback": check_saveback, "savefail": check_savefail, "trashed": check_trashed, "readonly": check_readonly, "restart": check_restart,
          "history": check_history, "emptied": check_emptied, "onemoment": check_onemoment, "killedpick": check_killedpick, "crashedpick": check_crashedpick, "noticeback": check_noticeback,
          "saveas": check_saveas, "resume": check_resume, "changed": check_changed, "gone": check_gone, "unfiled": check_unfiled, "savegate": check_savegate, "toasts": check_toasts,
          "narrow": check_narrow, "toprow": check_toprow, "rtl": check_rtl, "keys": check_keys, "links": check_links,
          "library": check_library, "image": check_image, "partway": check_partway, "inplace": check_inplace, "offline": check_offline}


def main():
    names = sys.argv[1:] or list(CHECKS)
    unknown = [n for n in names if n not in CHECKS]
    if unknown:
        sys.exit(f"unknown checks {unknown}; there are {list(CHECKS)}")
    run = Run()
    adb("logcat", "-G", "16M", check=False)
    adb("logcat", "-c")
    hook("web-debugging", on=True)
    adb("shell", "am", "start", "-n", f"{PACKAGE}/.EditorActivity")
    run.connect()
    kept = run.keep_state()
    try:
        for n in names:
            try:
                CHECKS[n](run)
            except (DevToolsError, subprocess.CalledProcessError, OSError, TypeError, KeyError) as e:
                run.ok(n, False, f"{type(e).__name__}: {e}")
                run.connect()
    finally:
        try:
            run.put_back(kept)
        finally:
            delete_test_files()
            run.page.close()
    failed = sum(1 for _, passed in run.results if not passed)
    print(f"{len(run.results) - failed} of {len(run.results)} passed")
    sys.exit(failed)


if __name__ == "__main__":
    main()
