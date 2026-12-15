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
    "FreeType": b"FreeType",
    "zlib": b" inflate 1.",
    "libpng": b"libpng",
}


def module(*libraries):
    """A WebAssembly module as a script carries it (base64), holding the bytes of each of
    `libraries`."""
    body = b"".join(b"..." + MARKERS[name] + b"..." for name in libraries)
    return '"' + base64.b64encode(b"\0asm\x01\0\0\0" + body).decode() + '"'


# The shipped page's two modules: woff2 with Brotli inside it (fonteditor-core), and HarfBuzz (harfbuzzjs).
SHIPPED = [module("woff2", "Brotli"), module("HarfBuzz")]


class InsideWebAssembly(unittest.TestCase):
    def found(self, *modules):
        """What the gate lists, and what it objects to, for a page whose one script holds `modules`
        next to every listed banner."""
        with tempfile.TemporaryDirectory() as d:
            Path(d, "subset.js").write_text("let a=1;" + ";".join(list(LISTED.values()) + ["x=" + m for m in modules]))
            problems = []
            return notices.inside_wasm(d, problems), problems

    def test_the_libraries_compiled_into_the_shipped_modules_are_listed_with_their_texts(self):
        rows, problems = self.found(*SHIPPED)
        self.assertEqual(problems, [])
        self.assertEqual(sorted(name for name, _ in rows), ["Brotli", "HarfBuzz", "woff2"])
        for (name, _), (license_id, text) in rows.items():
            self.assertTrue(notices.allowed(license_id), name)
            self.assertIn("Permission is hereby granted", text, name)

    def test_with_no_entries_the_shipped_modules_fail_the_gate(self):
        with mock.patch.dict(notices.INSIDE_WASM, clear=True):
            _, problems = self.found(*SHIPPED)
        self.assertEqual(sorted(p.split(":")[0] for p in problems), ["Brotli", "HarfBuzz", "woff2"])

    def test_a_recognized_library_the_list_does_not_have_fails_the_gate(self):
        _, problems = self.found(*SHIPPED, module("FreeType"))
        self.assertEqual(len(problems), 1)
        self.assertIn("FreeType", problems[0])

    def test_a_listed_library_no_module_carries_fails_the_gate(self):
        _, problems = self.found(module("woff2"), module("HarfBuzz"))
        self.assertEqual(len(problems), 1)
        self.assertIn("Brotli", problems[0])

    def test_each_library_is_recognized_by_the_bytes_its_code_holds(self):
        self.assertEqual(sorted(notices.RECOGNIZE), sorted(MARKERS))
        for name in MARKERS:
            with self.subTest(name), mock.patch.dict(notices.INSIDE_WASM, clear=True):
                _, problems = self.found(module(name))
                self.assertEqual([p.split(":")[0] for p in problems], [name])

    def test_an_entry_checked_for_another_release_of_its_package_fails_the_gate(self):
        name, entry = "HarfBuzz", notices.INSIDE_WASM["HarfBuzz"]
        carrier = entry[3][0]
        moved = {**notices.INSIDE_EXCALIDRAW, carrier: ("99.0.0",) + notices.INSIDE_EXCALIDRAW[carrier][1:]}
        with mock.patch.dict(notices.INSIDE_EXCALIDRAW, moved):
            _, problems = self.found(*SHIPPED)
        self.assertEqual(len(problems), 1)
        self.assertIn(name, problems[0])
        self.assertIn(carrier, problems[0])

if __name__ == "__main__":
    unittest.main()
