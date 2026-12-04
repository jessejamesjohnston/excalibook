#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Checks an APK before it is signed: no native code, exactly the update check's three permissions,
and for a release, none of the debug build's test hooks.

  apk_check.py APP.apk --variant release|debug

The test hooks are looked for by name in the dex (the debug Variant's broadcast action, commands
and classes, and the call that turns on WebView debugging) and by marker in the page's scripts
(the line the page logs when it installs its own hooks). `--expect-hooks` turns the check around,
to prove on a debug APK that every marker is found.
"""
import argparse
import re
import subprocess
import sys
import zipfile

DEX_MARKERS = [b"TEST_HOOK", b"break-next-read", b"FailsPartway", b"test-hooks", b"chrome://crash", b"open-test-file", b"crash-renderer",
               b"setWebContentsDebuggingEnabled", b"android.permission.DUMP"]
PAGE_MARKER = b"xb-debug-hooks"
# The update check's permissions (AndroidManifest.xml says why), and no others.
PERMISSIONS = {"android.permission.INTERNET", "android.permission.POST_NOTIFICATIONS",
               "android.permission.RECEIVE_BOOT_COMPLETED", "android.permission.ACCESS_NETWORK_STATE"}


def hooks(apk):
    hits = []
    for name in apk.namelist():
        if name.endswith(".dex"):
            data = apk.read(name)
            hits += [f"{name}: {m.decode()}" for m in DEX_MARKERS if m in data]
        elif name.startswith("assets/web/") and name.endswith((".js", ".html")):
            if PAGE_MARKER in apk.read(name):
                hits.append(f"{name}: {PAGE_MARKER.decode()}")
    return hits


def main():
    a = argparse.ArgumentParser()
    a.add_argument("apk")
    a.add_argument("--variant", choices=["release", "debug"], required=True)
    a.add_argument("--expect-hooks", action="store_true")
    args = a.parse_args()
    problems = []
    with zipfile.ZipFile(args.apk) as apk:
        names = apk.namelist()
        native = [n for n in names if n.startswith("lib/") or n.endswith(".so")]
        if native:
            problems.append("native code: " + ", ".join(native))
        found = hooks(apk)
    badging = subprocess.run(["aapt2", "dump", "badging", args.apk], capture_output=True, text=True, check=True).stdout
    perms = re.findall(r"^uses-permission(?:-sdk-23)?: name='([^']+)'", badging, re.M)
    if "assets/web/page-guards.js" not in names:
        problems.append("assets/web/page-guards.js is missing: the page would keep its WebRTC entry points")
    if set(perms) != PERMISSIONS or len(perms) != len(PERMISSIONS):
        problems.append("permissions: " + ", ".join(perms) + "; expected exactly " + ", ".join(sorted(PERMISSIONS)))
    if args.expect_hooks:
        missing = [m.decode() for m in DEX_MARKERS + [PAGE_MARKER] if not any(m.decode() in h for h in found)]
        if missing:
            problems.append("a debug APK should hold every hook marker; missing: " + ", ".join(missing))
    elif args.variant == "release" and found:
        problems.append("debug hooks in a release APK:\n    " + "\n    ".join(found))
    if problems:
        sys.exit("APK check failed:\n  " + "\n  ".join(problems))
    print(f"APK check ({args.variant}): no native code, only the update check's permissions"
          + (", no test hooks" if args.variant == "release" else ""))


if __name__ == "__main__":
    main()
