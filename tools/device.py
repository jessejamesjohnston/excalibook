#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""The device side of the end-to-end checks (tools/e2e.py): the app's log, the debug build's test
hooks, the test files in Download, and the system's file dialog seen through uiautomator."""
import base64
import re
import time
import xml.etree.ElementTree as ElementTree

from devtools import PACKAGE, adb

PREFIX = "xb-smoke"

def log_lines():
    return adb("logcat", "-d", "-s", "Excalibook").splitlines()


# The log is cleared once, when the run starts, so the offline check sees every line of the run.
# A check waits only for lines written after its mark.
_mark = 0


def mark():
    """Starts a check's window on the log: wait_log looks only at lines written after this."""
    global _mark
    _mark = len(log_lines())


def wait_log(words, timeout=20):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if any(words in line for line in log_lines()[_mark:]):
            return True
        time.sleep(0.5)
    return False


def hook(command, **extras):
    args = ["shell", "am", "broadcast", "-a", f"{PACKAGE}.TEST_HOOK", "-p", PACKAGE, "--es", "command", command]
    for k, v in extras.items():
        args += ["--ez", k, "true" if v else "false"] if isinstance(v, bool) else ["--es", k, v]
    adb(*args)


def incoming(name, data, readonly=False):
    hook("open-test-file", name=name, content=base64.b64encode(data).decode(), readonly=readonly)


def delete_test_files():
    """Removes this harness's files from Download: by name and by owner, never anything else."""
    adb("shell", "content", "delete", "--uri", "content://media/external/downloads", "--where",
        f"\"_display_name LIKE '{PREFIX}%' AND owner_package_name='{PACKAGE}'\"", check=False)
    # The files the Save dialog made (the system's storage owns those).
    for name in ("saveas", "gate"):
        adb("shell", "rm", "-f", f"/sdcard/Download/{PREFIX}-{name}.excalidraw", check=False)


def download_file(name):
    return adb("shell", "cat", f"/sdcard/Download/{name}", check=False)


def dialog_in_front():
    """Whether the system's file dialog (DocumentsUI) has the focus."""
    focus = re.search(r"mCurrentFocus=.*", adb("shell", "dumpsys", "window", check=False))
    return bool(focus) and "documentsui" in focus.group(0)


def screen_nodes():
    """The views on screen, from uiautomator: (text, resource id, centre) for each."""
    adb("shell", "uiautomator", "dump", "/sdcard/xb-ui.xml", check=False)
    xml = adb("shell", "cat", "/sdcard/xb-ui.xml", check=False)
    adb("shell", "rm", "-f", "/sdcard/xb-ui.xml", check=False)
    try:
        root = ElementTree.fromstring(xml)
    except ElementTree.ParseError:
        return []  # uiautomator gives nothing while the screen is changing
    nodes = []
    for node in root.iter("node"):
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds", "[0,0][0,0]")))
        nodes.append((node.get("text", ""), node.get("resource-id", ""), ((x1 + x2) // 2, (y1 + y2) // 2)))
    return nodes


def tap(text=None, resource=None):
    """Taps the first view on screen with this text (case ignored) or resource id; False if there is none."""
    for t, r, (x, y) in screen_nodes():
        if (text is not None and t.lower() == text.lower()) or (resource is not None and r == resource):
            adb("shell", "input", "tap", str(x), str(y))
            return True
    return False


def wait_for(condition, timeout):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if condition():
            return True
        time.sleep(0.5)
    return False
