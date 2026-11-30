#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""What every end-to-end check shares (tools/e2e.py, tools/file_checks.py): the connection to the
app's page, putting the canvas back as it was, and the small drawings and images the checks use."""
import json
import struct
import time
import zlib

from devtools import PACKAGE, Page, adb

API = "excalibookApp.api"


def drawing(element_ids, name=None, x=0):
    """A small .excalidraw file with a rectangle per id."""
    els = [{"type": "rectangle", "id": i, "x": x + 140 * n, "y": 40, "width": 100, "height": 60, "angle": 0,
            "strokeColor": "#1e1e1e", "backgroundColor": "transparent", "fillStyle": "solid", "strokeWidth": 2,
            "strokeStyle": "solid", "roughness": 1, "opacity": 100, "groupIds": [], "frameId": None, "roundness": None,
            "seed": n + 1, "version": 1, "versionNonce": n + 1, "isDeleted": False, "boundElements": None,
            "updated": 1, "link": None, "locked": False, "index": f"a{n}"} for n, i in enumerate(element_ids)]
    return json.dumps({"type": "excalidraw", "version": 2, "source": "e2e", "elements": els,
                       "appState": {"viewBackgroundColor": "#ffffff", **({"name": name} if name else {})},
                       "files": {}}).encode()


def png(width=24, height=16):
    """A solid purple PNG."""
    rows = b"".join(b"\0" + bytes([0x69, 0x65, 0xDB]) * width for _ in range(height))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))


class Run:
    def __init__(self):
        self.results = []
        self.page = None

    def connect(self):
        if self.page:
            self.page.close()
        self.page = Page()
        self.page.wait(f"!!(window.{API} && document.querySelector('.excalidraw'))", what="the editor")

    def ok(self, name, passed, detail=""):
        self.results.append((name, passed))
        print(f"{'PASS' if passed else 'FAIL'} {name}{': ' + detail if detail else ''}", flush=True)

    def blank_canvas(self):
        """An empty canvas, so opening a file replaces it without asking."""
        self.page.eval(f"{API}.resetScene()")

    def restart(self):
        self.page.eval("excalibookApp.flush()")
        time.sleep(1)
        adb("shell", "am", "force-stop", PACKAGE)
        adb("shell", "am", "start", "-n", f"{PACKAGE}/.EditorActivity")
        time.sleep(2)
        self.connect()

    def keep_state(self):
        return self.page.eval(f"""(() => {{ const s = {API}.getAppState();
          return {{ elements: {API}.getSceneElementsIncludingDeleted(), files: {API}.getFiles(),
            appState: {{ theme: s.theme, viewBackgroundColor: s.viewBackgroundColor, zoom: s.zoom,
              scrollX: s.scrollX, scrollY: s.scrollY, name: s.name }} }}; }})()""")

    def put_back(self, state):
        self.page.eval(f"""(() => {{ const s = {json.dumps(state)};
          {API}.addFiles(Object.values(s.files)); {API}.updateScene({{ elements: s.elements, appState: s.appState }});
          return excalibookApp.flush(); }})()""")
