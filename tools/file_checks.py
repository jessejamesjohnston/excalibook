#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""The end-to-end checks of the drawing's file (spec 8.10 to 8.14), run by tools/e2e.py: opening,
saving back and its failures, files without write access, restarts, launches from Recents, an
emptied canvas, the record kept as one moment, the system's file dialogs, and Back with the
startup notice."""
import json
import re
import subprocess
import time

from devtools import PACKAGE, adb
from device import (PREFIX, delete_test_files, dialog_in_front, download_file, hook, incoming, mark, screen_nodes,
                    tap, wait_for, wait_log)
from session import API, drawing

def check_incoming(run):
    run.blank_canvas()
    mark()
    incoming(f"{PREFIX}.excalidraw", drawing(["xb-in-1", "xb-in-2"]))
    got = run.page.wait(f"(() => {{ const ids = {API}.getSceneElements().map(e => e.id); return ids.includes('xb-in-1') && ids; }})()",
                        what="the opened drawing")
    name = run.page.eval(f"[{API}.getAppState().name, excalibookApp.file()?.name]")
    run.ok("incoming", sorted(got) == ["xb-in-1", "xb-in-2"] and name == [PREFIX, f"{PREFIX}.excalidraw"], f"name {name}")


def press_save(run):
    run.page.key("s", "KeyS", 83, modifiers=2)


def check_saveback(run):
    mark()
    run.page.eval(f"""(() => {{ const els = excalibookApp.lib.convertToExcalidrawElements([
        {{ type: "ellipse", id: "xb-saved", x: 0, y: 200, width: 60, height: 60 }}], {{ regenerateIds: false }});
      {API}.updateScene({{ elements: [...{API}.getSceneElements(), ...els] }}); }})()""")
    press_save(run)
    saved = wait_log("save back ok")
    content = download_file(f"{PREFIX}.excalidraw")
    run.ok("saveback", saved and '"xb-saved"' in content, f"log {saved}, file holds the new shape: {'xb-saved' in content}")


def nudge(run):
    """Changes the drawing, so a save has something new to write."""
    run.page.eval(f"{API}.updateScene({{ elements: {API}.getSceneElements().map(e => ({{ ...e, x: e.x + 5, version: e.version + 1 }})) }})")


def asking(title):
    """Whether the app's own question with `title` is on screen."""
    return any(t == title for t, _, _ in screen_nodes())


def question(title, answer):
    """Waits for the app's own question with `title` and taps `answer`; whether it showed and was answered."""
    return wait_for(lambda: asking(title), 15) and tap(answer)


def check_savefail(run):
    """The drawing's file deleted while the drawing is open: Ctrl+S says so and writes nothing;
    Cancel leaves the drawing on the canvas, with no file to write to."""
    adb("shell", "rm", f"/sdcard/Download/{PREFIX}.excalidraw")
    delete_test_files()
    mark()
    nudge(run)
    shapes = run.page.eval(f"{API}.getSceneElements().length")
    press_save(run)
    told = question(f'Can\'t save to "{PREFIX}.excalidraw"', "Cancel")
    time.sleep(1)
    after = run.page.eval(f"[{API}.getSceneElements().length, excalibookApp.file()]")
    made = download_file(f"{PREFIX}.excalidraw")
    run.ok("savefail", told and after == [shapes, None] and not made and not dialog_in_front(),
           f"said so {told}, shapes and file after {after} (before {shapes}), file made again {bool(made)}")


def check_trashed(run):
    """The drawing's file moved to the system's trash while the drawing is open: the media store would
    still take the write, and delete it later, so Ctrl+S says the file can't be reached instead."""
    name = f"{PREFIX}-trashed.excalidraw"
    run.blank_canvas()
    incoming(name, drawing(["xb-trashed"]))
    run.page.wait(f"{API}.getSceneElements().some(e => e.id === 'xb-trashed')", what="the drawing")
    uri = run.page.eval("excalibookApp.file()?.uri")
    adb("shell", "content", "update", "--uri", uri, "--bind", "is_trashed:i:1")
    trashed = "is_trashed=1" in adb("shell", "content", "query", "--uri", uri, "--projection", "is_trashed")
    mark()
    nudge(run)
    press_save(run)
    told = question(f'Can\'t save to "{name}"', "Cancel")
    wrote = wait_log("save back ok", timeout=2)
    adb("shell", "content", "delete", "--uri", uri, check=False)
    run.ok("trashed", trashed and told and not wrote, f"in the trash {trashed}, said so {told}, wrote {wrote}")


def check_readonly(run):
    """A file opened without write access is never the drawing's file: Ctrl+S asks where to save."""
    run.blank_canvas()
    mark()
    incoming(f"{PREFIX}-readonly.excalidraw", drawing(["xb-ro"]), readonly=True)
    run.page.wait(f"{API}.getSceneElements().some(e => e.id === 'xb-ro')", what="the read-only drawing")
    linked = run.page.eval("excalibookApp.file()")
    press_save(run)
    asked = wait_for(dialog_in_front, 10)
    # Back closes the keyboard over the file name first, then the dialog.
    for _ in range(3):
        if not dialog_in_front():
            break
        adb("shell", "input", "keyevent", "KEYCODE_BACK")
        time.sleep(1)
    wrote = wait_log("save back ok", timeout=2)
    closed = not dialog_in_front()
    run.ok("readonly", linked is None and asked and closed and not wrote,
           f"linked {linked}, the Save dialog opened {asked} and closed {closed}, wrote {wrote}")


def draw_named(run, name, shape_id):
    run.page.eval(f"""(() => {{ const els = excalibookApp.lib.convertToExcalidrawElements([
        {{ type: "rectangle", id: "{shape_id}", x: 0, y: 0, width: 50, height: 50 }}], {{ regenerateIds: false }});
      {API}.updateScene({{ elements: els, appState: {{ name: "{name}" }} }}); }})()""")


def save_in_dialog(run):
    """Ctrl+S on a drawing with no file: the Save dialog opens in Download; its Save is tapped."""
    run.page.eval(f"{API}.setToast(null)")
    press_save(run)
    shown = wait_for(dialog_in_front, 10)
    time.sleep(1.5)
    return shown and tap("save")


def toast_text(run, starts):
    return run.page.wait(f"(() => {{ const t = document.querySelector('.Toast__message');"
                         f" return t && t.textContent.startsWith({json.dumps(starts)}) && t.textContent; }})()", what="the toast")


def check_saveas(run):
    """Save as through the system's dialog links the file; the next Ctrl+S writes there without asking."""
    run.blank_canvas()
    name = f"{PREFIX}-saveas"
    draw_named(run, name, "xb-saveas")
    saved = save_in_dialog(run)
    toast = toast_text(run, "Saved")
    linked = run.page.eval("excalibookApp.file()")
    mark()
    run.page.eval(f"{API}.updateScene({{ elements: {API}.getSceneElements().map(e => ({{ ...e, x: e.x + 5, version: e.version + 1 }})) }})")
    press_save(run)
    again = wait_log("save back ok")
    asked = dialog_in_front()
    run.ok("saveas", saved and toast == f'Saved to "{name}.excalidraw" in Download' and bool(linked) and again and not asked,
           f"toast {toast!r}, linked {bool(linked)}, second Ctrl+S wrote {again} without the dialog {not asked}")


def check_resume(run):
    """After a restart, the file saved through the dialog (whose write access Android kept) is the
    drawing's file again: Ctrl+S writes there without asking. Runs after saveas."""
    before = run.page.eval("excalibookApp.file()?.uri ?? null")
    run.restart()
    after = run.page.wait("excalibookApp.file()?.uri ?? false", what="the drawing's file")
    mark()
    run.page.eval(f"{API}.updateScene({{ elements: {API}.getSceneElements().map(e => ({{ ...e, x: e.x + 5, version: e.version + 1 }})) }})")
    press_save(run)
    wrote = wait_log("save back ok")
    asked = dialog_in_front()
    run.ok("resume", bool(before) and after == before and wrote and not asked,
           f"file before {before!r}, after {after!r}, Ctrl+S wrote {wrote} without the dialog {not asked}")


def check_changed(run):
    """The drawing's file changed by something else while Excalibook was closed: the first Ctrl+S
    asks. Escape (the same as Cancel) leaves the file byte for byte as it was; Replace writes the drawing, and the next
    Ctrl+S asks nothing. Runs after resume."""
    name = f"{PREFIX}-saveas.excalidraw"
    theirs = "changed by something else"
    run.page.eval("excalibookApp.flush()")
    time.sleep(1)
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", f"echo -n '{theirs}' > /sdcard/Download/{name}")
    adb("shell", "am", "start", "-n", f"{PACKAGE}/.EditorActivity")
    time.sleep(2)
    run.connect()
    run.page.wait("excalibookApp.file()?.uri ?? false", what="the drawing's file")
    nudge(run)
    press_save(run)
    title = f'Replace "{name}"?'
    asked = wait_for(lambda: asking(title), 15)
    adb("shell", "input", "keyevent", "KEYCODE_ESCAPE")
    time.sleep(1)
    escaped = not asking(title)
    kept = download_file(name)
    mark()
    press_save(run)
    again = question(title, "Replace")
    wrote = wait_log("save back ok")
    replaced = download_file(name)
    nudge(run)
    mark()
    press_save(run)
    quiet = wait_log("save back ok")
    run.ok("changed", asked and escaped and kept == theirs and again and wrote and '"xb-saveas"' in replaced and quiet,
           f"asked {asked}, Escape closed it {escaped}, untouched after it {kept == theirs}, asked again {again}, "
           f"replaced {'xb-saveas' in replaced}, the next save asked nothing {quiet}")


def check_gone(run):
    """The drawing's file deleted while Excalibook was closed: the drawing is back, and the first
    Ctrl+S says the file can't be reached; Save as then makes one, which is the drawing's file.
    Runs after changed."""
    name = f"{PREFIX}-saveas.excalidraw"
    adb("shell", "rm", f"/sdcard/Download/{name}")
    run.restart()
    time.sleep(1)
    back = run.page.eval(f"[{API}.getSceneElements().some(e => e.id === 'xb-saveas'), excalibookApp.file()]")
    press_save(run)
    told = question(f'Can\'t save to "{name}"', "Save as")
    shown = wait_for(dialog_in_front, 10)
    time.sleep(1.5)
    saved = shown and tap("save")
    linked = run.page.wait("excalibookApp.file()?.name ?? false", what="the new file")
    time.sleep(1)
    run.ok("gone", back == [True, None] and told and saved and linked == name and '"xb-saveas"' in download_file(name),
           f"drawing and file after the restart {back}, said so {told}, saved through the dialog {saved}, file now {linked!r}")


def check_unfiled(run):
    """The drawing's file changed, or was taken away with its write access (as a delete in Files
    does), and Ctrl+S not pressed since: another drawing arriving asks before it replaces the
    canvas, in the same session and after a restart. A file that still holds the drawing doesn't."""
    name, media = f"{PREFIX}-saveas.excalidraw", "content://media/external/downloads"
    results = {}

    def saved():
        adb("shell", f"rm -f /sdcard/Download/{name}")
        run.blank_canvas()
        draw_named(run, f"{PREFIX}-saveas", "xb-unfiled")
        if not save_in_dialog(run):  # the dialog's first showing can be slow to draw its button
            tap("save")
        run.page.wait("excalibookApp.file()?.uri ?? false", what="the saved file")

    def trash():
        # Only an item's own address takes this change; the media store may need a moment to know the file.
        def item():
            row = adb("shell", "content", "query", "--uri", media, "--projection", "_id", "--where", f"\"_display_name='{name}'\"")
            return re.search(r"_id=(\d+)", row)
        wait_for(item, 10)
        adb("shell", "content", "update", "--uri", f"{media}/{item()[1]}", "--bind", "is_trashed:i:1")
        results["in the trash"] = results.get("in the trash", True) and not download_file(name)

    def arrives(what):
        # A name of its own each time: Download gives a second file of one name another.
        other = f"{PREFIX}-other-{len(results)}.excalidraw"
        incoming(other, drawing(["xb-other"]))
        asked = question(f'Open "{other}"?', "Cancel")
        time.sleep(1)
        results[what] = asked and run.page.eval(f"{API}.getSceneElements().map(e => e.id)") == ["xb-unfiled"]

    saved()
    adb("shell", f"echo -n other > /sdcard/Download/{name}")
    arrives("changed")
    saved()
    trash()
    arrives("taken away")
    saved()
    run.page.eval("excalibookApp.flush()")
    time.sleep(1)
    adb("shell", "am", "force-stop", PACKAGE)
    trash()
    adb("shell", "am", "start", "-n", f"{PACKAGE}/.EditorActivity")
    time.sleep(3)
    run.connect()
    run.page.wait(f"{API}.getSceneElements().length", what="the drawing")
    arrives("taken away, restarted")
    saved()
    incoming(f"{PREFIX}-other.excalidraw", drawing(["xb-other"]))
    results["still there"] = bool(run.page.wait(f"{API}.getSceneElements().some(e => e.id === 'xb-other')", what="the other drawing"))
    adb("shell", f"rm -f /sdcard/Download/.trashed-*-{name}", check=False)
    run.ok("unfiled", all(results.values()), f"{results}")


def on_top(run, selector):
    """Whether the element is what is drawn at its own center, over anything else on the page."""
    return run.page.eval(f"""(() => {{ const e = document.querySelector({json.dumps(selector)}); if (!e) return false;
      const b = e.getBoundingClientRect(); const at = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      return !!at && e.contains(at); }})()""")


def check_toasts(run):
    """What a save says is seen whatever is open: the toast over Excalidraw's Help, and in Settings,
    which covers the toast, the message bar."""
    run.blank_canvas()
    draw_named(run, f"{PREFIX}-gate", "xb-toasts")
    hook("deny-write", on=True)
    try:
        run.page.eval(f"{API}.updateScene({{ appState: {{ openDialog: {{ name: 'help' }} }} }})")
        run.page.wait("!!document.querySelector('.HelpDialog__btn')", what="Help")
        save_in_dialog(run)
        toast_text(run, "Couldn't")
        time.sleep(0.7)
        over_help = on_top(run, ".Toast") and run.page.eval("!!document.querySelector('.HelpDialog__btn')")
        run.page.eval(f"{API}.updateScene({{ appState: {{ openDialog: null }} }})")
        time.sleep(0.5)
        run.page.key(",", "Comma", 188, modifiers=2)
        run.page.wait("!!document.querySelector('.xb-page')", what="Settings")
        covered = not on_top(run, ".Toast")
        save_in_dialog(run)
        said = run.page.wait("document.querySelector('.xb-bar__text')?.textContent ?? false", what="the message bar")
        in_bar = on_top(run, ".xb-bar") and not on_top(run, ".Toast")
        run.page.key("Escape", "Escape", 27)
    finally:
        hook("deny-write", on=False)
    run.ok("toasts", over_help and covered and in_bar and said.startswith("Couldn't"),
           f"over Help {over_help}, under Settings {covered}, in Settings' bar {in_bar}: {said!r}")


def check_savegate(run):
    """A Save dialog answer Excalibook may not write to writes nothing and links nothing."""
    run.blank_canvas()
    draw_named(run, f"{PREFIX}-gate", "xb-gate")
    hook("deny-write", on=True)
    try:
        saved = save_in_dialog(run)
        toast = toast_text(run, "Couldn't")
        linked = run.page.eval("excalibookApp.file()")
    finally:
        hook("deny-write", on=False)
    run.ok("savegate", saved and linked is None, f"toast {toast!r}, linked {linked}")


def check_restart(run):
    """After a restart Ctrl+S writes to the drawing's file only if Android kept Excalibook's write
    access to it. A test file never has kept access (the system's dialogs grant that; Files' Open
    with doesn't), so the drawing comes back and Ctrl+S says the file can't be reached."""
    run.blank_canvas()
    incoming(f"{PREFIX}-restart.excalidraw", drawing(["xb-restart"]))
    run.page.wait(f"{API}.getSceneElements().some(e => e.id === 'xb-restart')", what="the drawing")
    before = run.page.eval("excalibookApp.file()?.name ?? null")
    run.restart()
    time.sleep(2)
    after = run.page.eval(f"[{API}.getSceneElements().some(e => e.id === 'xb-restart'), excalibookApp.file()]")
    mark()
    press_save(run)
    told = question(f'Can\'t save to "{PREFIX}-restart.excalidraw"', "Cancel")
    wrote = wait_log("save back ok", timeout=2)
    run.ok("restart", before == f"{PREFIX}-restart.excalidraw" and after == [True, None] and told and not wrote,
           f"file before {before!r}; after (drawing kept, file) {after}; Ctrl+S said so {told}, wrote {wrote}")


def check_history(run):
    """A file the app was started with counts once: started again from Recents (the same intent,
    marked as launched from history), it isn't opened again. Started fresh, it is."""
    run.blank_canvas()
    incoming(f"{PREFIX}-history.excalidraw", drawing(["xb-history"]))
    run.page.wait(f"{API}.getSceneElements().some(e => e.id === 'xb-history')", what="the drawing")
    uri = run.page.eval("excalibookApp.file()?.uri")
    run.blank_canvas()
    run.page.eval("excalibookApp.flush()")
    time.sleep(1)

    def start(*flags):
        adb("shell", "am", "force-stop", PACKAGE)
        adb("shell", "am", "start", "-n", f"{PACKAGE}/.EditorActivity", "-a", "android.intent.action.VIEW",
            "-d", uri, "-t", "application/json", *flags)
        time.sleep(4)
        run.connect()
        time.sleep(2)
        return run.page.eval(f"{API}.getSceneElements().some(e => e.id === 'xb-history')")

    from_history = start("-f", str(0x00100000))
    fresh = start()
    run.blank_canvas()
    run.ok("history", bool(uri) and not from_history and fresh,
           f"opened again from Recents {from_history}, opened when started fresh {fresh}")


KV = """(async () => { const db = await new Promise(r => { const q = indexedDB.open("excalibook", 1); q.onsuccess = () => r(q.result); });
  const tx = db.transaction("kv", "readwrite"); const kv = tx.objectStore("kv"); %s
  await new Promise(r => tx.oncomplete = r); return true; })()"""


def check_emptied(run):
    """The real page reports an empty canvas: with an opened file's drawing on it, select all and
    Delete with the keyboard leave no shape, the drawing is no file's any more, and Ctrl+S would ask."""
    run.blank_canvas()
    incoming(f"{PREFIX}-emptied.excalidraw", drawing(["xb-empty-1", "xb-empty-2"]))
    run.page.wait(f"{API}.getSceneElements().some(e => e.id === 'xb-empty-1')", what="the drawing")
    linked = run.page.eval("excalibookApp.file()?.name ?? null")
    run.page.eval("document.querySelector('canvas.interactive')?.focus(); document.activeElement?.blur?.()")
    run.page.key("a", "KeyA", 65, modifiers=2)
    time.sleep(0.5)
    run.page.key("Delete", "Delete", 46)
    time.sleep(1.5)
    left = run.page.eval(f"{API}.getSceneElements().length")
    after = run.page.eval("excalibookApp.file()")
    run.ok("emptied", linked == f"{PREFIX}-emptied.excalidraw" and left == 0 and after is None,
           f"linked before {linked!r}, shapes left {left}, link after {after}")


def check_onemoment(run):
    """The record kept on the device is one moment. A save forced in the instant after the page
    replaces the drawing (before Excalidraw reports the change) stores the new drawing with the new
    file, never the old drawing with the new file. Read back from IndexedDB."""
    run.blank_canvas()
    incoming(f"{PREFIX}-before.excalidraw", drawing(["xb-before-1"]))
    run.page.wait(f"{API}.getSceneElements().some(e => e.id === 'xb-before-1')", what="the first drawing")
    run.page.eval("excalibookApp.flush()")
    run.page.eval(f"""(() => {{ window.xbMoment = null; const api = {API}; const real = api.updateScene;
      api.updateScene = function (scene) {{
        real.call(api, scene);
        if (window.xbMoment === null && scene?.elements?.some?.(e => e.id === "xb-moment-1")) {{
          window.xbMoment = "pending";
          queueMicrotask(() => excalibookApp.flush().then(() => new Promise(resolve => {{
            const q = indexedDB.open("excalibook", 1);
            q.onsuccess = () => {{ const g = q.result.transaction("kv").objectStore("kv").get("scene");
              g.onsuccess = () => {{ const s = JSON.parse(g.result); resolve([s.elements.map(e => e.id), s.excalibookFile?.link?.name ?? null]); }}; }};
          }})).then(r => {{ window.xbMoment = r; api.updateScene = real; }}));
        }}
      }}; }})()""")
    incoming(f"{PREFIX}-moment.excalidraw", drawing(["xb-moment-1"]))
    stored = run.page.wait("Array.isArray(window.xbMoment) && window.xbMoment", what="the forced save")
    run.ok("onemoment", stored == [["xb-moment-1"], f"{PREFIX}-moment.excalidraw"],
           f"stored shapes and file {stored}")


def find_in_dialog(name):
    """The centre of a file in the system's dialog, going to the device's Download folder if needed."""
    for attempt in range(2):
        spots = [c for t, _, c in screen_nodes() if t == name]
        if spots:
            return spots[0]
        tap("sdk_gphone16k_x86_64")
        time.sleep(2)
        downloads = [c for t, _, c in screen_nodes() if t == "Download"]
        if downloads:
            adb("shell", "input", "tap", str(downloads[-1][0]), str(downloads[-1][1]))
            time.sleep(2)
    return None


def pick_after(run, name, end_page, expect):
    """Ctrl+O, then `end_page()` ends the page that asked while the dialog is up, then a file is
    picked; returns (dialog shown, file picked, toasts with `expect`), toasts read from the
    accessibility events (text toasts are drawn by the system, so no window of the app shows it)."""
    incoming(name, drawing(["xb-pick"]))
    run.page.wait(f"{API}.getSceneElements().some(e => e.id === 'xb-pick')", what="the drawing")
    run.page.eval("excalibookApp.flush()")
    run.page.key("o", "KeyO", 79, modifiers=2)
    shown = wait_for(dialog_in_front, 10)
    time.sleep(1.5)
    spot = find_in_dialog(name)
    events = subprocess.Popen(["adb", "shell", "uiautomator", "events"], stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT, text=True)
    time.sleep(2)
    ended = end_page()
    if spot:
        adb("shell", "input", "tap", str(spot[0]), str(spot[1]))
    time.sleep(5)
    events.terminate()
    toasts = [l for l in events.stdout.read().splitlines()
              if "android.widget.Toast" in l and f"PackageName: {PACKAGE}" in l]
    run.connect()
    return shown and ended, spot is not None, sum(expect in l for l in toasts)


def check_killedpick(run):
    """A file picked after Android closed Excalibook behind the Open dialog: the page that asked is
    gone, so Excalibook tells the person once to open it again, and that it restarted."""
    def kill():
        adb("shell", "am", "kill", PACKAGE)
        time.sleep(1)
        return not adb("shell", "pidof", PACKAGE, check=False).strip()
    ok, picked, told = pick_after(run, f"{PREFIX}-pick.excalidraw", kill, "Excalibook restarted while the Open dialog was up. Open the file again.")
    run.ok("killedpick", ok and picked and told == 1, f"dialog up and app killed {ok}, file picked {picked}, told {told} time(s)")


def check_crashedpick(run):
    """The same after the page's renderer crashed behind the Open dialog (the debug hook): the
    toast says what is known, that the drawing reloaded."""
    def crash():
        hook("crash-renderer")
        time.sleep(3)
        return bool(adb("shell", "pidof", PACKAGE, check=False).strip())
    ok, picked, told = pick_after(run, f"{PREFIX}-crash.excalidraw", crash,
                                  "Excalibook reloaded the drawing while the Open dialog was up. Open the file again.")
    run.ok("crashedpick", ok and picked and told == 1, f"dialog up and page crashed {ok}, file picked {picked}, told {told} time(s)")


def check_noticeback(run):
    """With the startup notice open (a stored drawing that can't be read), Back closes the notice,
    not the window. The drawing is put back unreadable through IndexedDB, and the set-aside copy
    is removed afterward."""
    state = run.keep_state()
    run.page.eval("excalibookApp.flush()")  # no autosave left to write over what is planted next
    run.page.eval(KV % 'kv.put("{not a drawing", "scene");')
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-n", f"{PACKAGE}/.EditorActivity")
    time.sleep(5)
    run.connect()
    shown = run.page.wait("!!document.querySelector('.xb-notice')", what="the startup notice")
    adb("shell", "input", "keyevent", "KEYCODE_BACK")
    time.sleep(1.5)
    focus = re.search(r"mCurrentFocus=.*", adb("shell", "dumpsys", "window", check=False))
    stayed = bool(focus) and f"{PACKAGE}/" in focus.group(0)
    closed = stayed and run.page.eval("!document.querySelector('.xb-notice')")
    if stayed:
        run.page.eval(KV % 'const keys = await new Promise(r => { const q = kv.getAllKeys(); q.onsuccess = () => r(q.result); });'
                      ' for (const k of keys) if (String(k).startsWith("scene-unreadable-")) kv.delete(k);')
        run.put_back(state)
    run.ok("noticeback", shown and stayed and closed, f"notice shown {shown}, window stayed {stayed}, notice closed {closed}")
