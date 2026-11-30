// SPDX-License-Identifier: MIT
// The release certificate is pinned in two places that must agree: scripts/release.sh (which
// refuses any APK signed with another certificate), the README's install check (in the two
// forms people compare: keytool's colon pairs and apksigner's lowercase hex), and RELEASING.md.
import { expect, test } from "vitest";
import script from "../../scripts/release.sh?raw";
import readme from "../../README.md?raw";
import releasing from "../../docs/RELEASING.md?raw";

const pinned = /^OFFICIAL_CERT="([^"]*)"$/m.exec(script)?.[1] ?? "";

test("release.sh pins a real certificate digest", () => {
  expect(pinned).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  expect(script).not.toContain("SET-THE-RELEASE-CERTIFICATE-SHA-256");
});

test("the README prints the same digest, in colon pairs and as apksigner prints it", () => {
  expect(readme).toContain(`\`${pinned}\``);
  expect(readme).toContain(`\`${pinned.replaceAll(":", "").toLowerCase()}\``);
  expect(readme).not.toContain("RELEASE-CERTIFICATE-SHA-256");
});

test("docs/RELEASING.md prints the same pin", () => {
  expect(releasing).toContain(`\`${pinned}\``);
  const printed = [...releasing.matchAll(/`((?:[0-9A-F]{2}:){31}[0-9A-F]{2})`/g)].map((m) => m[1]);
  expect(printed.length).toBeGreaterThan(0);
  expect(new Set(printed)).toEqual(new Set([pinned]));
});
