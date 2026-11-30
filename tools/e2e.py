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
from file_checks import (check_emptied, check_history, check_incoming, check_crashedpick, check_killedpick, check_noticeback,
                         check_onemoment, check_readonly, check_restart, check_resume, check_saveas, check_saveback,
                         check_savefail, check_savegate)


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
    els = run.page.eval(f"{API}.getSceneElements().map(e => e.id).sort()")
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
          "saveback": check_saveback, "savefail": check_savefail, "readonly": check_readonly, "restart": check_restart,
          "history": check_history, "emptied": check_emptied, "onemoment": check_onemoment, "killedpick": check_killedpick, "crashedpick": check_crashedpick, "noticeback": check_noticeback,
          "saveas": check_saveas, "resume": check_resume, "savegate": check_savegate,
          "narrow": check_narrow, "keys": check_keys, "links": check_links,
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
