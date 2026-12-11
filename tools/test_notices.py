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


if __name__ == "__main__":
    unittest.main()
