// SPDX-License-Identifier: MIT
// The Help dialog's links, as the app ships them: the build's patches (patches.ts) applied to
// Excalidraw's published code, then every Help button's address read back. Documentation stays
// upstream's; the issue link goes to this app's own repository; the blog and YouTube go. Each
// stays a new-tab anchor, so the page's link guard (outbound.ts) sends it through the shell's one
// link function.
import { expect, test } from "vitest";
import { applyPatches, PATCHES } from "../patches";
import { ISSUES } from "../src/links";
// Excalidraw's published code, as text, before the patches.
import published from "../node_modules/@excalidraw/excalidraw/dist/prod/index.js?raw";

const hits = new Map<string, number>();
const code = applyPatches(published, hits);
const buttons = [...code.matchAll(/className:"HelpDialog__btn",href:("[^"]*"),target:"_blank"/g)].map((m) => JSON.parse(m[1]));

test("Help links to Excalidraw's documentation and this app's issues, and nothing else", () => {
  expect(buttons).toEqual(["https://docs.excalidraw.com", ISSUES]);
  expect(ISSUES).toBe("https://github.com/jessejamesjohnston/excalibook/issues");
});

test("every Help patch matched once in Excalidraw's code", () => {
  for (const p of PATCHES.filter((p) => p.name.startsWith("help:"))) expect(hits.get(p.name), p.name).toBe(1);
});
