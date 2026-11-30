// SPDX-License-Identifier: MIT
import { describe, expect, test } from "vitest";
import { restoredView, themeAfterSystemChange } from "../src/view";
import { setSystemDark } from "./system";

describe("restoredView", () => {
  test("the first launch takes the system's theme and Excalidraw's own zoom and scroll", () => {
    setSystemDark(true);
    expect(restoredView(undefined)).toEqual({ theme: "dark" });
  });

  test("a zoom outside Excalidraw's limits is brought inside them", () => {
    expect(restoredView({ zoom: 400 }).zoom).toEqual({ value: 30 });
    expect(restoredView({ zoom: 0 }).zoom).toEqual({ value: 0.1 });
  });

  test("numbers that aren't usable are left out", () => {
    const view = restoredView({ zoom: NaN, scrollX: Infinity, scrollY: 3 });
    expect(view).not.toHaveProperty("zoom");
    expect(view).not.toHaveProperty("scrollX");
    expect(view).not.toHaveProperty("scrollY");
  });

  test("a theme that isn't light or dark falls back to the system's", () => {
    setSystemDark(false);
    expect(restoredView({ theme: "sepia" as "dark", followsSystem: false }).theme).toBe("light");
  });
});

describe("themeAfterSystemChange", () => {
  test.each([
    ["light", "dark", "dark"],
    ["dark", "light", "light"],
    ["dark", "dark", "dark"],
    ["light", "light", "light"],
  ] as const)("showing %s, system now %s: shows %s", (current, now, expected) => {
    expect(themeAfterSystemChange(current, now)).toBe(expected);
  });
});
