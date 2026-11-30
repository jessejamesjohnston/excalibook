// SPDX-License-Identifier: MIT
// The update row and its message bar (app-standard rules 17, 18 and 35), against a stand-in for
// the shell's channel: what each target does, the row's line, each answer in the bar, the bar's
// timing, the notification ask, and that nothing asks GitHub unless the person selects the row.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Settings, type Notices } from "../src/Settings";
import { LONG_MS, SHORT_MS } from "../src/MessageBar";
import { strings } from "../src/strings";
import { type UpdateAnswer, type UpdatesChannel, type UpdateState } from "../src/android";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOTICES: Notices = { own: { name: "Excalibook", version: "0.2.0", license: "MIT License", text: "x" }, parts: [] };

/** A stand-in shell: records each call and lets the test answer. */
function fakeShell(initial: UpdateState = { weekly: false, notifications: "ask" }) {
  const calls: string[] = [];
  let answer: (a: UpdateAnswer) => void = () => {};
  let state: (s: UpdateState) => void = () => {};
  let current = initial;
  const channel: UpdatesChannel = {
    listen(a, s) {
      answer = a;
      state = s;
      return () => calls.push("stop");
    },
    check: () => calls.push("check"),
    setWeekly: (on) => {
      calls.push(`weekly:${on}`);
      current = { ...current, weekly: on };
    },
    query: () => calls.push("query"),
    askNotifications: () => calls.push("ask"),
    openNotificationSettings: () => calls.push("settings"),
    openRelease: () => calls.push("release"),
  };
  return {
    channel,
    calls,
    answer: (a: UpdateAnswer) => act(async () => answer(a)),
    state: (s: Partial<UpdateState> = {}) => act(async () => state((current = { ...current, ...s }))),
  };
}

let slot: HTMLDivElement;
let root: Root;
beforeEach(() => {
  slot = document.createElement("div");
  document.body.append(slot);
  root = createRoot(slot);
});
afterEach(() => {
  act(() => root.unmount());
  slot.remove();
  vi.useRealTimers();
});

async function open(shell = fakeShell()) {
  await act(async () => root.render(<Settings onClose={() => {}} dark={false} load={async () => NOTICES} updates={shell.channel} />));
  return shell;
}
const row = () => slot.querySelector<HTMLButtonElement>('[data-row="updates"]')!;
const sw = () => slot.querySelector<HTMLButtonElement>("[role=switch]")!;
const line = () => row().querySelector(".xb-supporting")!.textContent;
const bar = () => slot.querySelector(".xb-bar");
const button = (text: string) => [...slot.querySelectorAll("button")].find((b) => b.textContent === text);

describe("the row and the switch", () => {
  test("opening Settings asks the shell how the switch stands, and asks GitHub nothing", async () => {
    const shell = await open();
    expect(shell.calls).toEqual(["query"]);
  });

  test("selecting the row checks now, once per press; the switch never checks", async () => {
    const shell = await open();
    await act(async () => row().click());
    await act(async () => row().click());
    expect(shell.calls.filter((c) => c === "check")).toHaveLength(1);
    expect(line()).toBe("Checking GitHub…");
    expect(row().getAttribute("aria-label")).toBe("Check for updates, Checking GitHub…");
    await act(async () => sw().click());
    expect(shell.calls.filter((c) => c === "check")).toHaveLength(1);
    expect(sw().getAttribute("aria-checked")).toBe("true");
  });

  test("the switch is off by default, its own stop, labeled Check weekly; the line explains the row in each state", async () => {
    const shell = await open();
    expect(sw().getAttribute("aria-checked")).toBe("false");
    expect(sw().getAttribute("aria-label")).toBe("Check weekly");
    expect(sw().tagName).toBe("BUTTON");
    expect(line()).toBe("Select to check now. The switch checks weekly.");
    await shell.state({ weekly: true, notifications: "on" });
    expect(line()).toBe("Checks weekly. Select to check now.");
    await act(async () => sw().click());
    expect(shell.calls).toContain("weekly:false");
    expect(line()).toBe("Select to check now. The switch checks weekly.");
  });

  test("the row, the divider and the switch sit in one line, the switch last", async () => {
    await open();
    const two = row().parentElement!;
    expect([...two.children].map((c) => c.className)).toEqual(["xb-row xb-row--main", "xb-divider", "xb-switch"]);
  });
});

describe("the answer, in the message bar", () => {
  const cases: [UpdateAnswer, string][] = [
    [{ outcome: "latest", version: "" }, "You have the latest version"],
    [{ outcome: "none", version: "" }, "No release is published yet"],
    [{ outcome: "offline", version: "" }, "Couldn't reach GitHub. Check your connection and try again."],
    [{ outcome: "failed", version: "" }, "GitHub didn't answer with a release. Try again later."],
  ];
  test.each(cases)("%o says %s, with no action, and the line goes back to explaining the row", async (answer, text) => {
    const shell = await open();
    await act(async () => row().click());
    await shell.answer(answer);
    expect(bar()!.querySelector(".xb-bar__text")!.textContent).toBe(text);
    expect(bar()!.querySelector(".xb-bar__action")).toBeNull();
    expect(line()).toBe("Select to check now. The switch checks weekly.");
  });

  test("a newer version offers View release, which asks the shell for the release page; nothing opens by itself", async () => {
    const shell = await open();
    await act(async () => row().click());
    await shell.answer({ outcome: "available", version: "0.3.0" });
    expect(bar()!.querySelector(".xb-bar__text")!.textContent).toBe("Version 0.3.0 is available");
    expect(shell.calls).not.toContain("release");
    await act(async () => button("View release")!.click());
    expect(shell.calls).toContain("release");
    expect(bar()).toBeNull();
  });

  test("the bar is announced, closes with Close, and shows for 4 s, or 10 s with an action", async () => {
    vi.useFakeTimers();
    const shell = await open();
    expect(slot.querySelector(".xb-barslot")!.getAttribute("aria-live")).toBe("polite");
    await shell.answer({ outcome: "latest", version: "" });
    await act(async () => void vi.advanceTimersByTime(SHORT_MS - 1));
    expect(bar()).not.toBeNull();
    await act(async () => void vi.advanceTimersByTime(1));
    expect(bar()).toBeNull();
    await shell.answer({ outcome: "available", version: "0.3.0" });
    await act(async () => void vi.advanceTimersByTime(LONG_MS - 1));
    expect(bar()).not.toBeNull();
    await act(async () => slot.querySelector<HTMLButtonElement>('.xb-bar [aria-label="Close"]')!.click());
    expect(bar()).toBeNull();
  });

  test("the bar shows for the time Android recommends, when the shell sends it", async () => {
    vi.useFakeTimers();
    const shell = await open();
    await shell.answer({ outcome: "latest", version: "", shortMs: 7000, longMs: 30000 });
    await act(async () => void vi.advanceTimersByTime(6999));
    expect(bar()).not.toBeNull();
    await act(async () => void vi.advanceTimersByTime(1));
    expect(bar()).toBeNull();
    await shell.answer({ outcome: "available", version: "0.3.0", shortMs: 7000, longMs: 30000 });
    await act(async () => void vi.advanceTimersByTime(29999));
    expect(bar()).not.toBeNull();
    await act(async () => void vi.advanceTimersByTime(1));
    expect(bar()).toBeNull();
  });

  test("the bar waits while a control in it has focus", async () => {
    vi.useFakeTimers();
    const shell = await open();
    await shell.answer({ outcome: "available", version: "0.3.0" });
    await act(async () => button("View release")!.focus());
    await act(async () => void vi.advanceTimersByTime(LONG_MS * 3));
    expect(bar()).not.toBeNull();
  });

  test("a new answer replaces the one showing", async () => {
    const shell = await open();
    await shell.answer({ outcome: "latest", version: "" });
    await shell.answer({ outcome: "offline", version: "" });
    expect(slot.querySelectorAll(".xb-bar")).toHaveLength(1);
    expect(bar()!.textContent).toContain("Couldn't reach GitHub");
  });
});

describe("turning the weekly check on asks for notifications the house's way", () => {
  test("the sentence shows first; Android's question comes only from Continue, which sits last", async () => {
    const shell = await open();
    await act(async () => sw().click());
    expect(shell.calls).toEqual(["query", "weekly:true"]);
    await shell.state(); // the shell answers: notifications would be asked
    expect(slot.textContent).toContain(strings.updateAsk);
    expect(shell.calls).not.toContain("ask");
    const actions = slot.querySelector(".xb-actions")!;
    expect([...actions.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Not now", "Continue"]);
    await act(async () => button("Continue")!.click());
    expect(shell.calls).toContain("ask");
    expect(slot.textContent).not.toContain(strings.updateAsk);
  });

  test("Not now leaves the switch on and asks nothing", async () => {
    const shell = await open();
    await act(async () => sw().click());
    await shell.state();
    await act(async () => button("Not now")!.click());
    expect(shell.calls).not.toContain("ask");
    expect(sw().getAttribute("aria-checked")).toBe("true");
  });

  test("with notifications already on, or the switch turned off, nothing is asked", async () => {
    const shell = await open(fakeShell({ weekly: false, notifications: "on" }));
    await act(async () => sw().click());
    await shell.state();
    expect(slot.textContent).not.toContain(strings.updateAsk);
  });

  test("refused for good: a tonal note says so, with Open Settings, and the check still works", async () => {
    const shell = await open(fakeShell({ weekly: true, notifications: "off" }));
    await shell.state();
    expect(slot.querySelector(".xb-tonal")!.textContent).toContain("Notifications are off, so a new version won't be announced");
    await act(async () => button("Open Settings")!.click());
    expect(shell.calls).toContain("settings");
    await act(async () => row().click());
    expect(shell.calls).toContain("check");
  });

  test("the switch off: no note, whatever notifications are", async () => {
    const shell = await open(fakeShell({ weekly: false, notifications: "off" }));
    await shell.state();
    expect(slot.querySelector(".xb-tonal")).toBeNull();
  });
});
