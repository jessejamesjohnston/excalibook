#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
"""The license gate: lists what the build actually bundles and fails on anything without a
permissive license or without its license text.

  notices.py --modules web/dist/.modules.json --node-modules web/node_modules --version 0.2.0 \
      --webkit-aar-version 1.18.0 --fonts-dir build/assets/web/fonts --page-assets web/dist/assets \
      --markdown THIRD_PARTY_NOTICES.md --json build/assets/web/licenses.json

What counts as bundled: every npm package with a module in the page build (Vite writes the list,
web/vite.config.ts), the packages Excalidraw's bundle carries inside its own files
(INSIDE_EXCALIDRAW) and the libraries compiled into their WebAssembly modules (INSIDE_WASM), every
font folder in the app's assets and every font file Vite emitted, and AndroidX WebKit, the one
library in the dex. Each needs an allowed license (an SPDX expression
whose every AND part, and at least one OR part, is allowed) and a license text: the package's own
LICENSE file, else licenses/texts/. The outputs are THIRD_PARTY_NOTICES.md and the in-app notices
(licenses.json, which Settings shows with Excalibook's own license first).
"""
import argparse
import base64
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TEXTS = ROOT / "licenses" / "texts"
ALLOWED = {"MIT", "MIT-0", "MIT-Modern-Variant", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "0BSD",
           "CC0-1.0", "Zlib", "OFL-1.1", "Unlicense", "NCSA"}
# Exceptions a license may carry (SPDX WITH): each only adds permissions to it.
ALLOWED_EXCEPTIONS = {"LLVM-exception"}
LICENSE_FILES = re.compile(r"^(licen[cs]e|copying)(-mit)?(\.(md|txt|markdown))?$", re.I)
# Packages whose npm release carries no license file, and the file in licenses/texts/ that holds
# their project's license (the repository they are published from).
TEXT_FOR = {
    "@excalidraw/excalidraw": "excalidraw--excalidraw.txt",
    "fastdom": "fastdom.txt",
    "react-remove-scroll-bar": "react-remove-scroll-bar.txt",
}
SCOPE_TEXT_FOR = {"@radix-ui": "radix-ui--primitives.txt"}  # one monorepo, one license
# Code Excalidraw's published bundle carries inside its own files, which a list made from the page's
# npm modules can't see: the WebAssembly modules of its font subsetting (used when an export embeds
# fonts), each copied from another package's release. Excalidraw's build writes a banner before each
# one that names the package and its version, and the banner ships in the page's scripts. The gate
# reads those banners: a package named there and not here, or here and not there, or at another
# version than the one here, fails the build, so an Excalidraw update that changes what it carries
# means checking the entry again. Each entry is the version the banner names, the license the
# package declares, and the file in licenses/texts/ holding that release's LICENSE.
INSIDE_EXCALIDRAW = {
    "fonteditor-core": ("2.4.0", "MIT", "fonteditor-core.txt"),
    "harfbuzzjs": ("0.3.6", "MIT", "harfbuzzjs.txt"),
}
BANNER = re.compile(r'taken from the package "([^"]+)"')
# The libraries compiled into those WebAssembly modules, which neither wrapper package names or
# carries a license text for. Each entry is the library's version, its license, the file in
# licenses/texts/ holding that release's license, and the wrapper releases it was checked for, as
# traced from the wrapper's build: harfbuzzjs 0.3.6 builds hb-subset.wasm from its HarfBuzz
# submodule (commit e079dd2, eight commits after 9.0.0); fonteditor-core 2.4.0 ships the woff2.wasm
# it built in 2019 from a checkout of alimilhim/woff2-wasm, whose woff2 submodule is pinned at a0d0ed7
# (after 1.0.2), which compiles in its Brotli submodule (1.0.3).
#
# Emscripten, the compiler behind both, links in its own runtime and system libraries. harfbuzzjs's
# module is Emscripten 3.1.60's: building its v0.3.6 sources with that release gives the shipped
# file byte for byte, and the linker's map names what went in: musl 1.2.5, LLVM's compiler-rt
# 17.0.4, Emscripten's own code and dlmalloc (in the public domain, so not listed). It holds no
# libc++. fonteditor-core's module is Emscripten 1.38.48's: its woff2src/Readme.md says to build
# with that release, and the module asks its host for exactly the functions a build with it does,
# where the releases before it differ. It carries musl 1.1.15 and libc++ and libc++abi 8.0.0, from
# before LLVM changed its license (as 1.39.0 and 1.39.1, the next two, also do). A library in
# both modules has one entry, and its text file holds both versions' licenses where they differ.
#
# An update of a wrapper fails the gate until its libraries are traced again.
INSIDE_WASM = {
    "HarfBuzz": ("9.0.0 (git e079dd2)", "MIT-Modern-Variant AND MIT AND ISC", "harfbuzz.txt",
                 (("harfbuzzjs", "0.3.6"),)),
    "woff2": ("1.0.2 (git a0d0ed7)", "MIT", "woff2.txt", (("fonteditor-core", "2.4.0"),)),
    "Brotli": ("1.0.3", "MIT", "brotli.txt", (("fonteditor-core", "2.4.0"),)),
    "Emscripten": ("1.38.48 and 3.1.60", "MIT OR NCSA", "emscripten.txt",
                   (("fonteditor-core", "2.4.0"), ("harfbuzzjs", "0.3.6"))),
    "musl": ("1.1.15 and 1.2.5", "MIT", "musl.txt", (("fonteditor-core", "2.4.0"), ("harfbuzzjs", "0.3.6"))),
    "libc++": ("8.0.0", "MIT OR NCSA", "libcxx.txt", (("fonteditor-core", "2.4.0"),)),
    "libc++abi": ("8.0.0", "MIT OR NCSA", "libcxxabi.txt", (("fonteditor-core", "2.4.0"),)),
    "LLVM compiler-rt": ("17.0.4", "Apache-2.0 WITH LLVM-exception", "compiler-rt.txt", (("harfbuzzjs", "0.3.6"),)),
}
# Bytes that show a library is compiled into a WebAssembly module: an exported function, a C++
# namespace, a built-in table. Any of these found in a module the page ships must be in INSIDE_WASM,
# and each entry there must be found, so a module that starts or stops carrying one of them fails
# the gate. The list is wider than what ships today, for the libraries such modules most often hold.
RECOGNIZE = {
    "HarfBuzz": b"hb_blob_create",
    "woff2": b"N5woff2",
    "Brotli": b"timedownlifeleftback",  # the start of Brotli's built-in dictionary
    "Emscripten": b"emscripten_",  # the prefix of its runtime's own functions
    "musl": b"-+   0X0x",  # a table in its printf
    "libc++": b"NSt3__2",  # its namespace as Emscripten builds it, in a type's mangled name
    "libc++abi": b"N10__cxxabiv1",  # its namespace, the same way
    "LLVM compiler-rt": b"_emscripten_stack_restore",  # Emscripten keeps this function in compiler-rt
    "FreeType": b"FreeType",
    "zlib": b" inflate 1.",
    "libpng": b"libpng",
}
# "\0asm", the start of every module, in base64 of either alphabet (URL-safe uses - and _).
WASM_BASE64 = re.compile(r"AGFzbQ[A-Za-z0-9+/_-]*={0,2}")
URL_SAFE = str.maketrans("-_", "+/")
MIT_TEMPLATE = """MIT License

{copyright}

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT
NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES
OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN
CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
"""


def allowed(expr):
    """Whether an SPDX expression is permissive: OR needs one allowed side, AND needs both."""
    tokens = re.findall(r"\(|\)|[A-Za-z0-9.+-]+", expr or "")
    pos = 0

    def parse_or():
        nonlocal pos
        ok = parse_and()
        while pos < len(tokens) and tokens[pos].upper() == "OR":
            pos += 1
            ok = parse_and() or ok
        return ok

    def parse_and():
        nonlocal pos
        ok = parse_atom()
        while pos < len(tokens) and tokens[pos].upper() == "AND":
            pos += 1
            ok = parse_atom() and ok
        return ok

    def parse_atom():
        nonlocal pos
        if pos >= len(tokens):
            raise ValueError("expression ends early")
        t = tokens[pos]
        pos += 1
        if t != "(" and pos + 1 < len(tokens) and tokens[pos].upper() == "WITH":
            pos += 2
            return t.removesuffix("+") in ALLOWED and tokens[pos - 1] in ALLOWED_EXCEPTIONS
        if t == "(":
            ok = parse_or()
            if pos >= len(tokens) or tokens[pos] != ")":
                raise ValueError("unbalanced parentheses")
            pos += 1
            return ok
        return t.removesuffix("+") in ALLOWED

    try:
        ok = parse_or()
        return ok and pos == len(tokens)
    except ValueError:
        return False


def self_test():
    """The expression rules, on cases that have tripped license checks before."""
    cases = {"MIT": True, "(MIT)": True, "(MPL-2.0 OR Apache-2.0)": True, "(MIT AND Zlib)": True,
             "MIT AND GPL-2.0": False, "GPL-3.0 OR (MIT AND LGPL-2.1)": False, "LGPL-2.1 OR (MIT AND ISC)": True,
             "GPL-2.0": False, "": False, "(MIT": False, "SEE LICENSE IN LICENSE": False, "MIT OR": False,
             "Apache-2.0 WITH LLVM-exception": True, "(MIT AND Apache-2.0 WITH LLVM-exception)": True,
             "GPL-2.0 WITH LLVM-exception": False, "GPL-2.0 WITH Classpath-exception-2.0": False,
             "Apache-2.0 WITH": False, "WITH LLVM-exception": False}
    wrong = [c for c, want in cases.items() if allowed(c) != want]
    if wrong:
        sys.exit(f"notices.py: the license expression self-test failed on {wrong}")


def package_dir(module_id, node_modules):
    """The package folder holding a module, from the innermost node_modules in its path."""
    path = module_id.lstrip("\0").split("?")[0]
    marker = "/node_modules/"
    at = path.rfind(marker)
    if at < 0:
        return None
    rest = path[at + len(marker):].split("/")
    name = "/".join(rest[:2]) if rest[0].startswith("@") else rest[0]
    return Path(path[:at + len(marker)]) / name


def license_text(pkg_dir, name):
    for f in sorted(pkg_dir.iterdir()):
        if f.is_file() and LICENSE_FILES.match(f.name):
            return f.read_text(errors="replace")
    file = TEXT_FOR.get(name) or SCOPE_TEXT_FOR.get(name.split("/")[0])
    if file and (TEXTS / file).is_file():
        return (TEXTS / file).read_text()
    return None


def libraries(modules_file, node_modules, problems):
    ids = json.loads(Path(modules_file).read_text())
    dirs = {d for d in (package_dir(i, node_modules) for i in ids) if d is not None}
    found = {}
    for d in sorted(dirs):
        meta_file = d / "package.json"
        if not meta_file.is_file():
            problems.append(f"{d}: no package.json")
            continue
        meta = json.loads(meta_file.read_text())
        name, version = meta.get("name", d.name), meta.get("version", "?")
        lic = meta.get("license")
        if isinstance(lic, dict):
            lic = lic.get("type")
        if not lic and isinstance(meta.get("licenses"), list):
            lic = " OR ".join(x.get("type", "") for x in meta["licenses"])
        text = license_text(d, name)
        if not lic and text and re.match(r"\s*(The )?MIT License", text):
            lic = "MIT"  # package.json names no license; the license file it ships is MIT's
        if not allowed(lic or ""):
            problems.append(f"{name} {version}: license {lic!r} isn't on the allowed list")
            continue
        if not text:
            problems.append(f"{name} {version}: no license text (add one to licenses/texts/ and TEXT_FOR)")
            continue
        found[(name, version)] = (lic, text)
    return found


def inside_excalidraw(page_assets, problems):
    """The packages the page's scripts say they carry (INSIDE_EXCALIDRAW), keyed and valued like
    libraries(). A banner must name a listed package at the listed version."""
    found, named = {}, set()
    for script in sorted(Path(page_assets).glob("*.js")):
        text = script.read_text(errors="replace")
        for m in BANNER.finditer(text):
            name = m.group(1)
            named.add(name)
            # The version is looked for in the banner's own comment, never in the next one.
            version = re.search(r"@version (\S+)", text[m.end():max(text.find("*/", m.end()), m.end())])
            if name not in INSIDE_EXCALIDRAW or not version:
                problems.append(f"{script.name} carries {name}: it isn't in INSIDE_EXCALIDRAW, or its banner "
                                "names no version")
                continue
            listed, lic, file = INSIDE_EXCALIDRAW[name]
            if version.group(1) != listed:
                problems.append(f"{script.name} carries {name} {version.group(1)}, but INSIDE_EXCALIDRAW lists "
                                f"{listed}: check its license text for that release")
                continue
            if not allowed(lic):
                problems.append(f"{name}: license {lic!r} isn't on the allowed list")
                continue
            found[(name, listed)] = (lic, (TEXTS / file).read_text())
    for name in sorted(set(INSIDE_EXCALIDRAW) - named):
        problems.append(f"{name}: listed in INSIDE_EXCALIDRAW, but no script of the page names it")
    return found


def whole_module(wasm):
    """Whether bytes are one whole WebAssembly module: after the 8-byte header, its sections (an id
    byte, a LEB128 size, then that many bytes) end exactly where the bytes do. A module cut short,
    as one split across a string concatenation is, fails this."""
    pos = 8
    while pos < len(wasm):
        pos, size, shift = pos + 1, 0, 0
        while True:
            if pos >= len(wasm):
                return False
            byte, pos = wasm[pos], pos + 1
            size, shift = size | (byte & 0x7F) << shift, shift + 7
            if byte < 0x80:
                break
        pos += size
    return pos == len(wasm) and len(wasm) >= 8


def inside_wasm(page_root, problems):
    """The libraries compiled into the WebAssembly modules the page ships (INSIDE_WASM), keyed and
    valued like libraries(). `page_root` is the folder the app ships whole (web/dist). The gate reads
    modules carried as base64 in its scripts; one it can't read whole, or a .wasm file, fails it,
    since what such a module holds would go unlisted."""
    seen = set()
    for f in sorted(Path(page_root).rglob("*.wasm")):
        problems.append(f"{f.relative_to(page_root)}: a WebAssembly file, which the gate doesn't read (it reads "
                        "modules carried in scripts): list what it holds and teach inside_wasm() to read it")
    for script in sorted(Path(page_root).rglob("*.js")):
        for m in WASM_BASE64.finditer(script.read_text(errors="replace")):
            try:
                text = m.group(0).translate(URL_SAFE)
                wasm = base64.b64decode(text + "=" * (-len(text) % 4))
            except ValueError:
                wasm = b""
            if not whole_module(wasm):
                problems.append(f"{script.relative_to(page_root)}: a WebAssembly module in it could not be decoded "
                                "whole, so the gate can't see what it holds")
                continue
            seen.update(name for name, marker in RECOGNIZE.items() if marker in wasm)
    found = {}
    for name in sorted(seen - set(INSIDE_WASM)):
        problems.append(f"{name}: compiled into a WebAssembly module the page ships, but not in INSIDE_WASM")
    for name, (version, lic, file, carriers) in sorted(INSIDE_WASM.items()):
        moved = [f"{c} {v}" for c, v in carriers if INSIDE_EXCALIDRAW.get(c, ("",))[0] != v]
        if name not in seen:
            problems.append(f"{name}: listed in INSIDE_WASM, but no WebAssembly module the page ships holds it")
        elif moved:
            problems.append(f"{name}: its entry was traced for {' and '.join(moved)}, which the page no longer "
                            "carries: trace its version and license again")
        elif not allowed(lic):
            problems.append(f"{name}: license {lic!r} isn't on the allowed list")
        else:
            found[(name, version)] = (lic, (TEXTS / file).read_text())
    return found


def fonts(fonts_dir, page_assets, problems):
    inventory = {k: v for k, v in json.loads((ROOT / "licenses" / "fonts.json").read_text()).items()
                 if not k.startswith("_")}
    used = set()
    for folder in sorted(p for p in Path(fonts_dir).iterdir() if p.is_dir()):
        if folder.name not in inventory:
            problems.append(f"font folder {folder.name} isn't in licenses/fonts.json")
        used.add(folder.name)
    # Fonts Vite emitted next to the scripts (Excalidraw's stylesheet names them): each file's name
    # starts with a listed family.
    for f in sorted(Path(page_assets).glob("*")):
        if f.suffix.lower() not in (".woff", ".woff2", ".ttf", ".otf"):
            continue
        key = next((k for k, v in inventory.items() if f.name.startswith(v["family"].replace(" ", ""))
                    or f.name.startswith(k)), None)
        if key is None:
            problems.append(f"bundled font {f.name} matches no family in licenses/fonts.json")
        else:
            used.add(key)
    out = []
    for key in sorted(used):
        e = inventory.get(key)
        if not e:
            continue
        if e["license"] not in ALLOWED:
            problems.append(f"font {key}: license {e['license']} isn't allowed")
            continue
        if e.get("text"):
            text = (TEXTS / e["text"]).read_text()
        elif e["license"] == "OFL-1.1":
            text = e["copyright"] + "\n\n" + (TEXTS / "OFL-1.1.txt").read_text()
        elif e["license"] == "MIT":
            text = MIT_TEMPLATE.format(copyright=e["copyright"])
        else:
            problems.append(f"font {key}: no license text")
            continue
        out.append((e, text))
    return out


def markdown(version, font_list, libs, webkit_version):
    lines = ["# Third-party notices", "", "<!-- Written by tools/notices.py (build.sh runs it). Don't edit by hand. -->", "",
             f"Excalibook {version} is Excalidraw's editor (@excalidraw/excalidraw) in an Android app. Excalibook's own "
             "code is under the MIT License (LICENSE). Every part it contains keeps its own license, all of them "
             "permissive (MIT, ISC, BSD, Apache 2.0, CC0, OFL for fonts), listed below with their copyright holders "
             "and sources. The app shows the same list under Settings, Open-source notices.", ""]
    lines += ["## Fonts", ""]
    for e, _ in font_list:
        note = f" ({e['note']})" if e.get("note") else ""
        lines.append(f"- **{e['name']}**, {e['license']}, {e['source']}{note}")
    lines += ["", "## Libraries", "", "| Package | Version | License |", "|---|---|---|"]
    rows = sorted(list(libs.keys()) + [("androidx.webkit", webkit_version)], key=lambda k: (k[0].lower(), k[1]))
    for name, ver in rows:
        lic = "Apache-2.0" if name == "androidx.webkit" else libs[(name, ver)][0]
        lines.append(f"| {name} | {ver} | {lic} |")
    lines += ["", "The full license texts are in the app (Settings, Open-source notices), generated from the same list.", ""]
    return "\n".join(lines)


def notices(version, font_list, libs, webkit_version):
    """The in-app Open-source notices (web/src/Settings.tsx reads licenses.json): Excalibook's own
    entry first (its NOTICE, then its license), then every bundled part with its license text."""
    own = {"name": "Excalibook", "version": version, "license": "MIT License",
           "text": (ROOT / "NOTICE").read_text().strip() + "\n\n" + (ROOT / "LICENSE").read_text().strip()}
    parts = [{"name": e["name"], "version": "", "license": e["license"], "text": t.strip()} for e, t in font_list]
    parts.append({"name": "AndroidX WebKit", "version": webkit_version, "license": "Apache-2.0",
                  "text": (TEXTS / "Apache-2.0.txt").read_text().strip()})
    for (name, ver), (lic, text) in libs.items():
        parts.append({"name": name, "version": ver, "license": lic, "text": text.strip()})
    parts.sort(key=lambda p: (p["name"].lower(), p["version"]))
    return json.dumps({"own": own, "parts": parts}, ensure_ascii=False, indent=1) + "\n"


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--modules", required=True)
    a.add_argument("--node-modules", required=True)
    a.add_argument("--version", required=True)
    a.add_argument("--webkit-aar-version", required=True)
    a.add_argument("--fonts-dir", required=True)
    a.add_argument("--page-assets", required=True)
    a.add_argument("--markdown", required=True)
    a.add_argument("--json", required=True)
    args = a.parse_args()
    self_test()
    if not (TEXTS / "Apache-2.0.txt").is_file():
        sys.exit("notices.py: licenses/texts/Apache-2.0.txt (AndroidX WebKit's license) is missing")
    problems = []
    libs = libraries(args.modules, args.node_modules, problems)
    packages = len(libs)
    inside = inside_excalidraw(args.page_assets, problems)
    # build.sh copies all of web/dist, the parent of its assets folder, into the app.
    inside.update(inside_wasm(Path(args.page_assets).parent, problems))
    libs.update(inside)
    font_list = fonts(args.fonts_dir, args.page_assets, problems)
    if problems:
        sys.exit("notices.py: the license gate failed:\n  " + "\n  ".join(problems))
    Path(args.markdown).write_text(markdown(args.version, font_list, libs, args.webkit_aar_version))
    Path(args.json).write_text(notices(args.version, font_list, libs, args.webkit_aar_version))
    print(f"licenses: {packages} npm packages, {len(inside)} more inside Excalidraw's bundle, "
          f"{len(font_list)} font families, AndroidX WebKit")


if __name__ == "__main__":
    main()
