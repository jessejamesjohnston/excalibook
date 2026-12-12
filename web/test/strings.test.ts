// SPDX-License-Identifier: MIT
// The string-style test: the app's own text (web/src/strings.ts
// and res/values/strings.xml) against the house rules for UI text. The
// rules that a scan can check are here; sentence case, verb-first labels and
// plain errors are checked in review.
import { describe, expect, test } from "vitest";
import { strings } from "../src/strings";
// The real strings file, as the build compiles it.
import stringsXml from "../../res/values/strings.xml?raw";
import readme from "../../README.md?raw";

/** Allowed exceptions, each with its reason. */
const ALLOW_PERIOD = new Set([
  "tagline", // the tagline keeps its period and matches the site, character for character
]);

const UK = /\b(cancell(ed|ing)|colour|favourite|behaviour|centre|organis(e|ed|ing)|recognis(e|ed|ing)|licence)\b/i;
const UNCONTRACTED = /\b(do not|cannot|will not|you are|it is|does not|is not|are not|can not|could not)\b/i;

/** Sentences in a line: split after . ! or ? followed by a space and a capital or quote. */
const sentences = (s: string) => s.split(/(?<=[.!?…])\s+(?=["A-Z])/).filter(Boolean);

/** What's wrong with one line of UI text; empty when it follows the rules. */
export function violations(text: string, allowPeriod = false): string[] {
  const out: string[] = [];
  const s = text.trim();
  if (sentences(s).length === 1 && s.endsWith(".") && !s.endsWith("...") && !allowPeriod) {
    out.push("a single sentence ends with a period");
  }
  // A state in progress starts with its progress word ("Checking GitHub…") or is one ("Saving…").
  const progress = /^\w+ing\b/.test(sentences(s).at(-1) ?? "") || /ing(\.\.\.|…)$/.test(s);
  if (/(\.\.\.|…)$/.test(s) && !progress) out.push("an ellipsis on something that isn't in progress");
  if (/[—–]/.test(s)) out.push("an em or en dash");
  if (/;\s/.test(s)) out.push("a semicolon joining clauses");
  if (UK.test(s)) out.push("a UK spelling");
  if (UNCONTRACTED.test(s)) out.push("an uncontracted form");
  return out;
}

/** A list of three or more without a comma before "and"/"or" (a warning: appositives make it noisy). */
const missingSerialComma = (s: string) => /\b\w+, \w+ (and|or) \w+/.test(s) && !/, (and|or) /.test(s);

/** strings.xml's strings, with XML entities and Android escapes decoded. */
function androidStrings(): [string, string][] {
  return [...stringsXml.matchAll(/<string name="([^"]+)"[^>]*>([\s\S]*?)<\/string>/g)].map(([, name, raw]) => [
    name,
    raw.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&")
      .replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\n/g, "\n").replace(/%\d\$s/g, "plan.excalidraw"),
  ]);
}

/** strings.ts's lines, with a sample name filled into the ones that take one. */
function pageStrings(): [string, string][] {
  return Object.entries(strings).map(([key, value]) => [key, typeof value === "function" ? value("plan.excalidraw") : value]);
}

const all = () => [...androidStrings().map(([k, v]) => [`strings.xml ${k}`, v, k] as const),
  ...pageStrings().map(([k, v]) => [`strings.ts ${k}`, v, k] as const)];

describe("the app's own text", () => {
  test.each(all())("%s follows the rules", (_, text, key) => {
    expect(violations(text, ALLOW_PERIOD.has(key))).toEqual([]);
  });

  test("lists of three or more have a serial comma (warning only)", () => {
    for (const [where, text] of all()) {
      if (missingSerialComma(text)) console.warn(`serial comma? ${where}: ${text}`);
    }
  });

  test("the scan finds both files' strings", () => {
    expect(androidStrings().length).toBeGreaterThan(4);
    expect(pageStrings().length).toBeGreaterThan(20);
  });
});

describe("lines shown in more than one situation", () => {
  // The app hears only that the page's renderer is gone (a crash, running
  // out of memory, or Android stopping it), so the message names no cause.
  test("the reload message is true for every way the renderer can end", () => {
    const reloaded = new Map(androidStrings()).get("page_reloaded")!;
    expect(reloaded).toMatch(/reloaded/);
    expect(reloaded).not.toMatch(/memory|crash|too (much|large|big)/i);
  });
});

describe("the tagline", () => {
  test("is the same, character for character, in the app and at the top of the README", () => {
    expect(readme).toContain(`<b>${strings.tagline}</b>`);
  });

  test("promises what the app does: drawings stay where they're saved", () => {
    expect(strings.tagline).toBe("Sketch and diagram on your Googlebook, with drawings that stay where you save them.");
    expect(strings.tagline).not.toMatch(/everything stays/i);
  });
});

describe("the rules catch what they should", () => {
  test.each([
    ["Couldn't open the file.", "a single sentence ends with a period"],
    ["Save as...", "an ellipsis on something that isn't in progress"],
    ["Export image…", "an ellipsis on something that isn't in progress"],
    ["Check for updates…", "an ellipsis on something that isn't in progress"],
    ["Ringing… Choose a sound…", "an ellipsis on something that isn't in progress"],
    ["Plan – Excalibook", "an em or en dash"],
    ["Saved — nice", "an em or en dash"],
    ["It keeps trying; save it to a file", "a semicolon joining clauses"],
    ["Save cancelled", "a UK spelling"],
    ["Pick a colour", "a UK spelling"],
    ["You cannot open this", "an uncontracted form"],
    ["It is saved", "an uncontracted form"],
  ])("%j is refused (%s)", (text, why) => {
    expect(violations(text)).toContain(why);
  });

  test.each([
    "Couldn't open the file",
    "Couldn't open plan.excalidraw. Excalibook opens drawings.",
    "Saving…",
    "Checking GitHub…",
    "Open \"plan.excalidraw\"?",
    "Plan · Excalibook",
    "Save a copy",
    "Select an item, or open a .excalidrawlib file",
  ])("%j is accepted", (text) => {
    expect(violations(text)).toEqual([]);
  });

  test("the tagline's period is allowed only by name", () => {
    expect(violations(strings.tagline, true)).toEqual([]);
    expect(violations("One sentence.", false)).toContain("a single sentence ends with a period");
  });
});
