#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""Fails if the built page's index.html loads anything from the internet, or if the built page's
scripts use a network entry point the shell removes at document start (web/public/page-guards.js).

  offline_check.py web/dist/index.html [web/dist/assets]

Every src and href, and every url() and @import in the page's own markup, must stay on the app's
origin: a relative path, or a data: or blob: URL. The shell blocks network requests anyway; this
stops a build that would show a broken page before it reaches a device.
"""
import re
import sys
from pathlib import Path

text = Path(sys.argv[1]).read_text()
refs = re.findall(r"""\b(?:src|href)\s*=\s*["']([^"']*)["']""", text, re.I)
refs += re.findall(r"""url\(\s*["']?([^"')]+)""", text, re.I)
refs += re.findall(r"""@import\s+["']([^"']+)""", text, re.I)
outside = [r for r in refs if re.match(r"^\s*([a-z][a-z0-9+.-]*:|//)", r, re.I) and not re.match(r"^\s*(data|blob):", r, re.I)]
if outside:
    sys.exit("offline check: index.html loads from outside the app:\n  " + "\n  ".join(outside))
print(f"offline check: {len(refs)} references in index.html, all inside the app")

# The globals PageGuards removes, read from its source so the two lists can't drift.
if len(sys.argv) > 2:
    guards = Path(__file__).resolve().parent.parent / "web/public/page-guards.js"
    block = re.search(r"const REMOVED = freeze\(\[(.*?)\]", guards.read_text(), re.S).group(1)
    names = re.findall(r'"(\w+)"', block) + ["sendBeacon"]
    if len(names) < 2:
        sys.exit("offline check: no removed entry point could be read from web/public/page-guards.js")
    used = sorted({f"{p.name}: {n}" for p in Path(sys.argv[2]).rglob("*.js") for n in names
                   if re.search(r"\b" + n + r"\b", p.read_text(errors="replace"))})
    if used:
        sys.exit("offline check: the page uses an entry point the shell removes:\n  " + "\n  ".join(used))
    print(f"offline check: the page's scripts use none of the {len(names)} removed entry points")
