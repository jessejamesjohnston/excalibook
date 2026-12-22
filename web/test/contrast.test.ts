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

  test("the card and the page differ visibly", () => {
    expect(t["--xb-card"]).not.toBe(t["--xb-page"]);
  });
});

test("the ring is 3px in the accent on every control of the app's own", () => {
  expect(css).toMatch(/\.xb-panel button:focus-visible,\s*\.xb-panel a:focus-visible \{\s*outline: 3px solid var\(--xb-accent\);\s*outline-offset: -1px;/);
  // The gear sits inside Excalidraw, whose `.excalidraw button:focus-visible` (outline: transparent)
  // outranks a bare `.xb-gear` selector; the gear's rule needs the same weight to apply.
  expect(css).toMatch(/\.excalidraw \.xb-gear:focus-visible \{\s*outline: 3px solid/);
  expect(css).not.toMatch(/outline:\s*2px/);
});

// Excalidraw's lock, its tools and its Library button are inputs drawn at opacity 0 under the icon
// that shows, so Excalidraw's own ring (on the input) is never seen. jsdom can't draw, so this
// holds the stylesheet to the rule that moves the ring to what is drawn; the device walk sees it.
/** The stylesheet without its comments, so a rule's selector list is only selectors. */
const rules = css.replace(/\/\*[\s\S]*?\*\//g, "");

test("the hidden inputs of Excalidraw's lock, tools and Library ring the icon that is drawn", () => {
  const rule = /([^{}]+)\{\s*outline: 3px solid var\(--color-primary, #6965db\);\s*outline-offset: -1px;\s*\}/g;
  const selectors = [...rules.matchAll(rule)].flatMap((m) => m[1].split(",").map((s) => s.trim()));
  expect(selectors).toEqual(expect.arrayContaining([
    ".excalidraw .ToolIcon_type_checkbox:focus-visible + .ToolIcon__icon",
    ".excalidraw .ToolIcon_type_radio:focus-visible + .ToolIcon__icon",
    ".excalidraw .sidebar-trigger__label-element > input:focus-visible + .sidebar-trigger",
  ]));
});

test("Excalidraw's buttons, menu, welcome items, Help, zoom buttons and Help's links ring at 3px", () => {
  // Each class is named: Excalidraw's own thin ring (outline: transparent and a 1px shadow) sits in
  // a selector list whose welcome and menu-item selectors outweigh a bare `button:focus-visible`.
  const rule = /([^{}]+)\{\s*outline: 3px solid var\(--color-primary, #6965db\);\s*outline-offset: -1px;\s*\}/g;
  const selectors = [...rules.matchAll(rule)].flatMap((m) => m[1].split(",").map((s) => s.trim()));
  expect(selectors).toEqual(expect.arrayContaining([
    ".excalidraw button:focus-visible",
    ".excalidraw .dropdown-menu-button:focus-visible",
    ".excalidraw .dropdown-menu-item:focus-visible",
    ".excalidraw .welcome-screen-menu-item:focus-visible",
    ".excalidraw .help-icon:focus-visible",
    ".excalidraw .ToolIcon_type_button:focus-visible",
    ".excalidraw .HelpDialog__btn:focus-visible",
  ]));
});

test("the Library panel, a Tab stop, rings at 3px wholly inside the sidebar", () => {
  // Excalidraw sets the panel's outline to none at this selector's weight; the sidebar clips.
  expect(declarations('.excalidraw .sidebar-tabs-root [role="tabpanel"]:focus-visible'))
    .toMatch(/^\s*outline: 3px solid var\(--color-primary, #6965db\);\s*outline-offset: -3px;\s*$/);
});

test("a focused zoom or undo button is drawn above its neighbors, so they don't cover its ring", () => {
  // The buttons are position: relative, side by side: the next one paints over the ring's edge.
  const all = [...rules.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter((m) => m[1].split(",").map((s) => s.trim()).includes(".excalidraw .ToolIcon_type_button:focus-visible"))
    .map((m) => m[2]).join("");
  expect(all).toMatch(/z-index: 1;/);
});

/** The declarations of the first rule whose selector list contains `selector`. */
function declarations(selector: string): string {
  for (const m of rules.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
    if (m[1].split(",").map((s) => s.trim()).includes(selector)) return m[2];
  }
  throw new Error(`no rule for ${selector}`);
}

test("Help's link buttons are at least 48px tall as drawn", () => {
  expect(declarations(".excalidraw .HelpDialog__btn")).toMatch(/min-height: 48px;/);
});

// jsdom has no layout, so these hold the stylesheet to the row's numbers; tools/e2e.py's toprow
// check measures the row in the app at each width.
test("the menu button, the toolbar, the gear and Library take the top row's one height, 48px", () => {
  const row = [...rules.matchAll(/--xb-row: ([^;]+);/g)].map((m) => m[1]);
  expect(row).toEqual(["48px"]); // set once, never changed at a width
  for (const selector of [".excalidraw .App-menu_top .main-menu-trigger", ".excalidraw .sidebar-trigger.default-sidebar-trigger", ".xb-gear"]) {
    expect(declarations(selector), selector).toMatch(/\bheight: var\(--xb-row\);/);
    expect(declarations(selector), selector).toMatch(/\bwidth: var\(--xb-row-button\);/);
  }
  expect(declarations(".excalidraw .App-toolbar-container > .App-toolbar")).toMatch(/min-height: var\(--xb-row\);/);
  expect(declarations(".excalidraw .sidebar__header")).toMatch(/min-height: calc\(var\(--xb-row\) \+ 1rem\);/);
});

test("Excalidraw's toast stays over its own dialogs and under Settings", () => {
  // The toast's z-index is 999999 and its dialogs' 1000. An isolated editor would put the toast
  // under the dialogs, so "Couldn't save" wouldn't be seen with Help open (tools/e2e.py, toasts).
  expect(rules).not.toMatch(/isolation:/);
  expect(declarations(".xb-page")).toMatch(/z-index: 1000000;/);
});

test("right to left, the app's own words keep their own direction, so a sentence's period ends it", () => {
  const rtl = [...rules.matchAll(/([^{}]+)\{([^}]*)\}/g)].filter((m) => m[1].includes('[data-xb-dir="rtl"]') && m[2].includes("plaintext"));
  expect(rtl).toHaveLength(1);
  for (const part of ["h1", "h2", "p", ".xb-title", ".xb-supporting", ".xb-bar__text"]) expect(rtl[0][1]).toContain(part);
  expect(rtl[0][2]).toMatch(/text-align: -webkit-match-parent;/);
});

test("the ratio itself is WCAG's: black on white is 21:1, a color on itself 1:1", () => {
  expect(ratio("#000", "#fff")).toBeCloseTo(21, 5);
  expect(ratio("#6965db", "#6965db")).toBe(1);
});
