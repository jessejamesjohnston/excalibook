# SPDX-License-Identifier: MIT
"""The license gate's list of code inside Excalidraw's own bundle (tools/notices.py), checked on
made-up page scripts. ./build.sh test runs these with the other tests."""
import base64
import tempfile
import unittest
from unittest import mock
from pathlib import Path

import notices


def banner(package, version):
    """A banner as Excalidraw's build writes one before a module it took from another package."""
    return ('/**\n* The source of this content is taken from the package "%s", which contains the following '
            "metadata:\n* @license MIT\n* @version %s\n*/" % (package, version))


# Each listed package's banner at its listed version, and the first of them for the cases that change one.
LISTED = {name: banner(name, entry[0]) for name, entry in notices.INSIDE_EXCALIDRAW.items()}
FIRST = sorted(LISTED)[0]


class InsideExcalidraw(unittest.TestCase):
    def found(self, *banners):
        """What the gate lists, and what it objects to, for a page whose one script holds `banners`."""
        with tempfile.TemporaryDirectory() as d:
            Path(d, "subset.js").write_text("let a=1;" + "let b=2;".join(banners))
            problems = []
            return notices.inside_excalidraw(d, problems), problems

    def test_every_listed_package_is_found_at_its_listed_version(self):
        rows, problems = self.found(*LISTED.values())
        self.assertEqual(problems, [])
        self.assertEqual(sorted(rows), sorted((name, entry[0]) for name, entry in notices.INSIDE_EXCALIDRAW.items()))
        for (name, _), (license_id, text) in rows.items():
            self.assertTrue(notices.allowed(license_id), name)
            self.assertIn("Permission is hereby granted", text, name)

    def test_a_package_the_list_does_not_know_fails_the_gate(self):
        _, problems = self.found(*LISTED.values(), banner("made-up-codec", "9.9.9"))
        self.assertEqual(len(problems), 1)
        self.assertIn("made-up-codec", problems[0])

    def test_a_listed_package_the_page_no_longer_carries_fails_the_gate(self):
        _, problems = self.found(*(b for name, b in LISTED.items() if name != FIRST))
        self.assertEqual(len(problems), 1)
        self.assertIn(FIRST, problems[0])

    def test_a_listed_package_at_another_version_fails_the_gate(self):
        others = [b for name, b in LISTED.items() if name != FIRST]
        rows, problems = self.found(banner(FIRST, "99.0.0"), *others)
        self.assertEqual(len(problems), 1)
        self.assertIn(FIRST + " 99.0.0", problems[0])
        self.assertNotIn(FIRST, [name for name, _ in rows])

    def test_fonteditor_cores_text_carries_the_notice_of_the_binding_it_was_modified_from(self):
        rows, _ = self.found(*LISTED.values())
        text = rows[("fonteditor-core", notices.INSIDE_EXCALIDRAW["fonteditor-core"][0])][1]
        self.assertIn("Copyright (c) 2014 ecomfe", text)
        self.assertIn("alimilhim/woff2-wasm", text)
        self.assertIn("Copyright (c) 2019 Ali Milhim", text)

    def test_a_banner_without_a_version_fails_the_gate(self):
        others = [b for name, b in LISTED.items() if name != FIRST]
        _, problems = self.found(LISTED[FIRST].replace("* @version %s\n" % notices.INSIDE_EXCALIDRAW[FIRST][0], ""), *others)
        self.assertEqual(len(problems), 1)
        self.assertIn(FIRST, problems[0])



# Bytes each library's compiled code holds, written out here rather than read from the gate's own
# list, so a wrong marker in the gate fails these tests instead of agreeing with itself.
MARKERS = {
    "HarfBuzz": b"hb_blob_create",
    "woff2": b"N5woff2",
    "Brotli": b"timedownlifeleftback",
    "Emscripten": b"_emscripten_memcpy_big",
    "musl": b"-+   0X0x",
    "libc++": b"NSt3__220__shared_ptr_emplace",
    "libc++abi": b"N10__cxxabiv117__class_type_infoE",
    "LLVM compiler-rt": b"_emscripten_stack_restore",
    "FreeType": b"FreeType",
    "zlib": b" inflate 1.",
    "libpng": b"libpng",
}


def wasm(*libraries, pad=b""):
    """A whole WebAssembly module holding the bytes of each of `libraries`: the header, then one
    custom section (id 0, a LEB128 size, a name) whose contents are those bytes after `pad`."""
    body = b"\x04note" + pad + b"".join(b"..." + MARKERS[name] + b"..." for name in libraries)
    size, leb = len(body), b""
    while True:
        leb += bytes([size & 0x7F | (0x80 if size > 0x7F else 0)])
        size >>= 7
        if not size:
            break
    return b"\0asm\x01\0\0\0" + b"\0" + leb + body


def module(*libraries):
    """A WebAssembly module as a script carries it (base64), holding the bytes of each of
    `libraries`."""
    return '"' + base64.b64encode(wasm(*libraries)).decode() + '"'


# The shipped page's two modules, each with the parts of Emscripten's runtime it holds: woff2 with
# Brotli inside it (fonteditor-core), and HarfBuzz (harfbuzzjs).
WOFF2 = ("woff2", "Brotli", "Emscripten", "musl", "libc++", "libc++abi")
HARFBUZZ = ("HarfBuzz", "Emscripten", "musl", "LLVM compiler-rt")
SHIPPED = [module(*WOFF2), module(*HARFBUZZ)]
LISTED_LIBRARIES = sorted(set(WOFF2 + HARFBUZZ))


class InsideWebAssembly(unittest.TestCase):
    def found(self, *modules, files=None):
        """What the gate lists, and what it objects to, for a page whose one script holds `modules`
        next to every listed banner, and which ships `files` (path: bytes) beside it."""
        with tempfile.TemporaryDirectory() as d:
            Path(d, "subset.js").write_text("let a=1;" + ";".join(list(LISTED.values()) + ["x=" + m for m in modules]))
            for path, data in (files or {}).items():
                Path(d, path).parent.mkdir(parents=True, exist_ok=True)
                Path(d, path).write_bytes(data)
            problems = []
            return notices.inside_wasm(d, problems), problems

    def test_the_libraries_compiled_into_the_shipped_modules_are_listed_with_their_texts(self):
        rows, problems = self.found(*SHIPPED)
        self.assertEqual(problems, [])
        self.assertEqual(sorted(name for name, _ in rows), LISTED_LIBRARIES)
        for (name, _), (license_id, text) in rows.items():
            self.assertTrue(notices.allowed(license_id), name)
            self.assertIn("Permission is hereby granted", text, name)

    def test_emscriptens_runtime_is_listed_with_the_license_of_the_release_that_built_each_module(self):
        rows, _ = self.found(*SHIPPED)
        texts = {name: text for (name, _), (_, text) in rows.items()}
        # Two musl releases, one in each module: both notices.
        self.assertIn("Copyright \u00a9 2005-2014 Rich Felker, et al.", texts["musl"])
        self.assertIn("Copyright \u00a9 2005-2020 Rich Felker, et al.", texts["musl"])
        # libc++ and libc++abi from before LLVM changed its license, compiler-rt from after.
        for name in ("libc++", "libc++abi"):
            self.assertIn(f"The {name} library is dual licensed under both the University of Illinois", texts[name])
            self.assertIn("contributors listed in CREDITS.TXT", texts[name])
            self.assertNotIn("Apache", texts[name])
        self.assertIn("LLVM Exceptions to the Apache 2.0 License", texts["LLVM compiler-rt"])
        self.assertIn("Emscripten authors, see AUTHORS file", texts["Emscripten"])

    def test_harfbuzzs_text_carries_the_notice_of_its_one_isc_licensed_file(self):
        rows, _ = self.found(*SHIPPED)
        license_id, text = rows[("HarfBuzz", notices.INSIDE_WASM["HarfBuzz"][0])]
        self.assertEqual(license_id, "MIT-Modern-Variant AND MIT AND ISC")
        self.assertIn("src/hb-ucd.cc", text)
        self.assertIn("Copyright (C) 2012 Grigori Goronzy", text)
        self.assertIn("copyright notice and this permission notice appear in all copies.", text)

    def test_with_no_entries_the_shipped_modules_fail_the_gate(self):
        with mock.patch.dict(notices.INSIDE_WASM, clear=True):
            _, problems = self.found(*SHIPPED)
        self.assertEqual(sorted(p.split(":")[0] for p in problems), LISTED_LIBRARIES)

    def test_a_recognized_library_the_list_does_not_have_fails_the_gate(self):
        _, problems = self.found(*SHIPPED, module("FreeType"))
        self.assertEqual(len(problems), 1)
        self.assertIn("FreeType", problems[0])

    def test_a_listed_library_no_module_carries_fails_the_gate(self):
        _, problems = self.found(module(*(n for n in WOFF2 if n != "Brotli")), module(*HARFBUZZ))
        self.assertEqual(len(problems), 1)
        self.assertIn("Brotli", problems[0])

    def test_each_library_is_recognized_by_the_bytes_its_code_holds(self):
        self.assertEqual(sorted(notices.RECOGNIZE), sorted(MARKERS))
        for name in MARKERS:
            with self.subTest(name), mock.patch.dict(notices.INSIDE_WASM, clear=True):
                _, problems = self.found(module(name))
                # compiler-rt is known by a function with Emscripten's prefix, so it names both.
                found = {name, "Emscripten"} if name == "LLVM compiler-rt" else {name}
                self.assertEqual({p.split(":")[0] for p in problems}, found)

    # A module the gate can't read is one whose libraries would go unlisted, so each of these fails
    # it, here with FreeType inside, which INSIDE_WASM doesn't list.
    def test_a_module_whose_base64_cannot_be_decoded_fails_the_gate_naming_its_script(self):
        data = wasm("FreeType")
        data += b"." * (-len(data) % 3)  # base64 with no padding, then one character too many
        _, problems = self.found(*SHIPPED, '"' + base64.b64encode(data).decode() + 'A"')
        self.assertEqual(len(problems), 1)
        self.assertIn("subset.js", problems[0])
        self.assertIn("could not be decoded", problems[0])

    def test_a_module_cut_short_fails_the_gate(self):
        text = base64.b64encode(wasm("FreeType")).decode().rstrip("=")
        _, problems = self.found(*SHIPPED, '"' + text[:len(text) // 8 * 4] + '"')
        self.assertEqual(len(problems), 1)
        self.assertIn("could not be decoded", problems[0])

    def test_a_module_split_across_a_string_concatenation_fails_the_gate(self):
        text = base64.b64encode(wasm("FreeType")).decode()
        _, problems = self.found(*SHIPPED, '"' + text[:12] + '"+"' + text[12:] + '"')
        self.assertEqual(len(problems), 1)
        self.assertIn("could not be decoded", problems[0])

    def test_a_module_in_url_safe_base64_is_read(self):
        data = wasm("FreeType", pad=b"\xfb\xef\xbe")
        text = base64.urlsafe_b64encode(data).decode()
        # The alphabets differ (a "-") before FreeType's bytes start.
        self.assertLess(text.index("-") * 3 // 4, data.index(MARKERS["FreeType"]))
        _, problems = self.found(*SHIPPED, '"' + text + '"')
        self.assertEqual(len(problems), 1)
        self.assertIn("FreeType", problems[0])

    def test_a_webassembly_file_the_page_ships_fails_the_gate_naming_it(self):
        _, problems = self.found(*SHIPPED, files={"assets/rasterizer.wasm": wasm("FreeType")})
        self.assertEqual(len(problems), 1)
        self.assertIn("assets/rasterizer.wasm", problems[0])

    def test_an_entry_checked_for_another_release_of_its_package_fails_the_gate(self):
        carrier = "harfbuzzjs"
        moved = {**notices.INSIDE_EXCALIDRAW, carrier: ("99.0.0",) + notices.INSIDE_EXCALIDRAW[carrier][1:]}
        with mock.patch.dict(notices.INSIDE_EXCALIDRAW, moved):
            _, problems = self.found(*SHIPPED)
        # Every library traced for that package, the ones in both modules included.
        self.assertEqual(sorted(p.split(":")[0] for p in problems), sorted(HARFBUZZ))
        for problem in problems:
            self.assertIn(f"{carrier} 0.3.6", problem)
            self.assertNotIn("fonteditor-core", problem)

if __name__ == "__main__":
    unittest.main()
