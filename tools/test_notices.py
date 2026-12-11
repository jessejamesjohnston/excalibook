# SPDX-License-Identifier: MIT
"""The license gate's list of code inside Excalidraw's own bundle (tools/notices.py), checked on
made-up page scripts. ./build.sh test runs these with the other tests."""
import tempfile
import unittest
from pathlib import Path

import notices


def banner(package, version):
    """A banner as Excalidraw's build writes one before a module it took from another package."""
    return ('/**\n* The source of this content is taken from the package "%s", which contains the following '
            "metadata:\n* @license MIT\n* @version %s\n*/" % (package, version))


class InsideExcalidraw(unittest.TestCase):
    def found(self, *banners):
        """What the gate lists, and what it objects to, for a page whose one script holds `banners`."""
        with tempfile.TemporaryDirectory() as d:
            Path(d, "subset.js").write_text("let a=1;" + "let b=2;".join(banners))
            problems = []
            return notices.inside_excalidraw(d, problems), problems

    def test_every_listed_package_is_found_with_the_version_its_banner_names(self):
        rows, problems = self.found(*(banner(name, "1.2.3") for name in notices.INSIDE_EXCALIDRAW))
        self.assertEqual(problems, [])
        self.assertEqual(sorted(rows), sorted((name, "1.2.3") for name in notices.INSIDE_EXCALIDRAW))
        for (name, _), (license_id, text) in rows.items():
            self.assertTrue(notices.allowed(license_id), name)
            self.assertIn("Permission is hereby granted", text, name)

    def test_a_package_the_list_does_not_know_fails_the_gate(self):
        _, problems = self.found(*(banner(name, "1.2.3") for name in notices.INSIDE_EXCALIDRAW), banner("made-up-codec", "9.9.9"))
        self.assertEqual(len(problems), 1)
        self.assertIn("made-up-codec", problems[0])

    def test_a_listed_package_the_page_no_longer_carries_fails_the_gate(self):
        gone = sorted(notices.INSIDE_EXCALIDRAW)[0]
        _, problems = self.found(*(banner(name, "1.2.3") for name in notices.INSIDE_EXCALIDRAW if name != gone))
        self.assertEqual(len(problems), 1)
        self.assertIn(gone, problems[0])

    def test_a_banner_without_a_version_fails_the_gate(self):
        name = sorted(notices.INSIDE_EXCALIDRAW)[0]
        others = [banner(n, "1.2.3") for n in notices.INSIDE_EXCALIDRAW if n != name]
        _, problems = self.found(banner(name, "1.2.3").replace("* @version 1.2.3\n", ""), *others)
        self.assertEqual(len(problems), 1)
        self.assertIn(name, problems[0])


if __name__ == "__main__":
    unittest.main()
