// SPDX-License-Identifier: MIT
// Contrast of Excalibook's own panels (Settings and the startup notice), as numbers: the color
// tokens are read from the real stylesheet, light and dark, and every pair the dialogs draw text
// or a focus ring with is held to WCAG 2.2 (4.5:1 for text, 3:1 for the focus ring). Excalidraw's
// own colors are upstream's and aren't checked here.
import { describe, expect, test } from "vitest";
// The stylesheet as written (vitest.config.ts lets this one file through as text).
import css from "../src/app.css?raw";

type Tokens = Record<string, string>;

/** The --xb-* tokens of the first rule whose selector is exactly `selector`. */
function tokens(selector: string): Tokens {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const block = new RegExp(`(^|\\n)${escaped}\\s*\\{([^}]*)\\}`).exec(css);
  if (!block) throw new Error(`no rule for ${selector}`);
  return Object.fromEntries([...block[2].matchAll(/(--xb-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

/** Relative luminance of a #rgb or #rrggbb color (WCAG 2.2). */
function luminance(hex: string): number {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? [...h].map((c) => c + c).join("") : h;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const light = tokens(".xb-panel");
const dark = { ...light, ...tokens(".xb-panel.xb-dark") };

describe.each([["light", light], ["dark", dark]] as const)("the %s panels", (_, t) => {
  test("text, muted text and the accent (section labels, text buttons) reach 4.5:1 on the page and on a card", () => {
    for (const bg of [t["--xb-page"], t["--xb-card"]]) {
      expect(ratio(t["--xb-text"], bg)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t["--xb-muted"], bg)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(t["--xb-accent"], bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  test("the main button's label on its fill reaches 4.5:1", () => {
    expect(ratio(t["--xb-on-accent"], t["--xb-accent"])).toBeGreaterThanOrEqual(4.5);
  });

  test("the focus ring reaches 3:1 against the page and the card", () => {
    expect(ratio(t["--xb-accent"], t["--xb-page"])).toBeGreaterThanOrEqual(3);
    expect(ratio(t["--xb-accent"], t["--xb-card"])).toBeGreaterThanOrEqual(3);
  });

  test("the card and the page differ visibly (rule 29)", () => {
    expect(t["--xb-card"]).not.toBe(t["--xb-page"]);
  });
});

test("the ring is 3px in the accent on every control of the app's own", () => {
  expect(css).toMatch(/\.xb-panel button:focus-visible,\s*\.xb-panel a:focus-visible \{\s*outline: 3px solid var\(--xb-accent\);\s*outline-offset: -1px;/);
  expect(css).toMatch(/\.xb-gear:focus-visible \{\s*outline: 3px solid/);
  expect(css).not.toMatch(/outline:\s*2px/);
});

test("the ratio itself is WCAG's: black on white is 21:1, a color on itself 1:1", () => {
  expect(ratio("#000", "#fff")).toBeCloseTo(21, 5);
  expect(ratio("#6965db", "#6965db")).toBe(1);
});
