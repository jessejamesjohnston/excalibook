// SPDX-License-Identifier: MIT
// The update row and its message bar, against a stand-in for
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

/**
 * A stand-in shell: records each call and lets the test answer. Like the shell, it keeps whether
 * the sentence was answered (Not now or Continue) until the switch is turned on again, and sends
 * askOwed from it.
 */
function fakeShell(initial: UpdateState = { weekly: false, notifications: "ask" }, answeredAtStart = false) {
  const calls: string[] = [];
  let answer: (a: UpdateAnswer) => void = () => {};
  let state: (s: UpdateState) => void = () => {};
  let current = initial;
  let answered = answeredAtStart;
  const withOwed = (s: UpdateState): UpdateState => ({ ...s, askOwed: s.weekly && s.notifications === "ask" && !answered });
  const channel: UpdatesChannel = {
    listen(a, s) {
      answer = a;
      state = s;
      return () => calls.push("stop");
    },
    check: () => calls.push("check"),
    setWeekly: (on) => {
      calls.push(`weekly:${on}`);
      if (on) answered = false;
      current = { ...current, weekly: on };
    },
    query: () => calls.push("query"),
    askNotifications: () => {
      calls.push("ask");
      answered = true;
    },
    notNow: () => {
      calls.push("notnow");
      answered = true;
    },
    openNotificationSettings: () => calls.push("settings"),
    openRelease: () => calls.push("release"),
  };
  return {
    channel,
    calls,
    answer: (a: UpdateAnswer) => act(async () => answer(a)),
    state: (s: Partial<UpdateState> = {}) => act(async () => state(withOwed((current = { ...current, ...s })))),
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
const sw = () => slot.querySelector<HTMLInputElement>("[role=switch]")!;
/** A button pressed from the keyboard: Enter, which a browser turns into a click. */
function press(b: HTMLElement) {
  b.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  b.click();
}
/** A key pressed and nothing clicked, so the page's last input is the keyboard until a tap. */
function keyFirst() {
  document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
}
/** A button tapped: the pointer goes down on it (which focuses it), then the click. */
function tap(b: HTMLElement) {
  b.dispatchEvent(new Event("pointerdown", { bubbles: true }));
  b.focus();
  b.click();
}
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
    expect(sw().checked).toBe(true);
  });

  test("the switch is off by default, its own stop, labeled Check weekly; the line explains the row in each state", async () => {
    const shell = await open();
    expect(sw().checked).toBe(false);
    expect(sw().getAttribute("aria-label")).toBe("Check weekly");
    expect(sw().tagName).toBe("INPUT");
    expect(sw().type).toBe("checkbox");
    expect(line()).toBe("Select to check now. The switch checks weekly.");
    await shell.state({ weekly: true, notifications: "on" });
    expect(line()).toBe("Checks weekly. Select to check now.");
    await act(async () => sw().click());
    expect(shell.calls).toContain("weekly:false");
    expect(line()).toBe("Select to check now. The switch checks weekly.");
  });

  test("the switch is a checkbox with the switch role, so its state is read in both positions; Enter and clicks flip it", async () => {
    const shell = await open();
    expect(sw().getAttribute("role")).toBe("switch");
    expect(sw().checked).toBe(false);
    expect(sw().matches(":checked")).toBe(false);
    await act(async () => sw().click());
    expect(sw().checked).toBe(true);
    expect(sw().matches(":checked")).toBe(true);
    await act(async () => void sw().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    expect(sw().checked).toBe(false);
    expect(shell.calls).toEqual(["query", "weekly:true", "weekly:false"]);
  });

  test("the row, the divider and the switch sit in one line, the switch last", async () => {
    await open();
    const two = row().parentElement!;
    expect([...two.children].map((c) => c.className)).toEqual(["xb-row xb-row--main", "xb-barslot", "xb-divider", "xb-switch"]);
  });

  test("with the bar showing, its buttons are the next Tab stops after the row, before the switch and the rows below", async () => {
    const shell = await open();
    await act(async () => row().focus());
    await shell.answer({ outcome: "available", version: "0.3.0" });
    expect(document.activeElement).toBe(row()); // the bar never takes focus
    const stops = [...slot.querySelectorAll<HTMLElement>("button, a[href], input")];
    const at = stops.indexOf(row());
    expect(stops.slice(at, at + 4).map((e) => e.getAttribute("aria-label") ?? e.textContent)).toEqual(
      ["Check for updates, Select to check now. The switch checks weekly.", "View release", "Close", "Check weekly"]);
  });

  test("closing the bar from one of its buttons puts focus back on the row", async () => {
    const shell = await open();
    await shell.answer({ outcome: "latest", version: "" });
    const close = slot.querySelector<HTMLButtonElement>('.xb-bar [aria-label="Close"]')!;
    await act(async () => close.focus());
    await act(async () => close.click());
    expect(bar()).toBeNull();
    expect(document.activeElement).toBe(row());
    await shell.answer({ outcome: "available", version: "0.3.0" });
    await act(async () => button("View release")!.focus());
    await act(async () => button("View release")!.click());
    expect(document.activeElement).toBe(row());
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

  test("the bar is announced, closes with Close, and shows for 6 s, or 10 s with an action", async () => {
    vi.useFakeTimers();
    const shell = await open();
    expect(slot.querySelector(".xb-barslot")!.getAttribute("aria-live")).toBe("polite");
    expect([SHORT_MS, LONG_MS]).toEqual([6000, 10000]);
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

describe("turning the weekly check on asks for notifications with the reason first", () => {
  test("the sentence shows first; Android's question comes only from Continue, which sits last", async () => {
    const shell = await open();
    await act(async () => sw().click());
    expect(shell.calls).toEqual(["query", "weekly:true"]);
    await shell.state(); // the shell answers: notifications would be asked
    expect(slot.textContent).toContain(strings.updateAsk);
    expect(slot.querySelector(".xb-tonal")).toBeNull(); // the sentence speaks, not the note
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
    expect(sw().checked).toBe(true);
  });

  test("a sentence left unanswered shows again on the next visit, but not after Not now", async () => {
    const shell = await open();
    await act(async () => sw().click());
    await shell.state();
    expect(slot.textContent).toContain(strings.updateAsk);
    act(() => root.unmount()); // leave Settings without choosing
    root = createRoot(slot);
    await open(shell);
    await shell.state();
    expect(slot.textContent).toContain(strings.updateAsk);
    await act(async () => button("Not now")!.click());
    expect(shell.calls).toContain("notnow");
    act(() => root.unmount());
    root = createRoot(slot);
    await open(shell);
    await shell.state();
    expect(slot.textContent).not.toContain(strings.updateAsk);
    expect(sw().checked).toBe(true);
  });

  test("turning the switch off and on again brings the sentence back while Android would ask", async () => {
    const shell = await open(fakeShell({ weekly: true, notifications: "ask" }, true));
    await shell.state();
    expect(slot.textContent).not.toContain(strings.updateAsk);
    await act(async () => sw().click());
    await shell.state();
    await act(async () => sw().click());
    await shell.state();
    expect(slot.textContent).toContain(strings.updateAsk);
    await act(async () => button("Not now")!.click());
    await shell.state({ notifications: "on" }); // granted meanwhile: off and on asks nothing
    await act(async () => sw().click());
    await shell.state();
    await act(async () => sw().click());
    await shell.state();
    expect(slot.textContent).not.toContain(strings.updateAsk);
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
    expect(button("Allow notifications")).toBeUndefined();
    await act(async () => button("Open Settings")!.click());
    expect(shell.calls).toContain("settings");
    await act(async () => row().click());
    expect(shell.calls).toContain("check");
  });

  test("refused once: the note offers Allow notifications, which asks Android again; allowing clears it", async () => {
    const shell = await open();
    await act(async () => sw().click());
    await shell.state();
    await act(async () => button("Continue")!.click());
    await shell.state(); // Don't allow, once: Android would still ask
    expect(slot.querySelector(".xb-tonal")!.textContent).toContain(strings.updateNotificationsOff);
    expect(button("Open Settings")).toBeUndefined();
    expect(strings.allowNotifications).toBe("Allow notifications");
    await act(async () => button("Allow notifications")!.click());
    expect(shell.calls.filter((c) => c === "ask")).toHaveLength(2);
    await shell.state({ notifications: "on" });
    expect(slot.querySelector(".xb-tonal")).toBeNull();
  });

  test("after Not now the note offers Allow notifications", async () => {
    const shell = await open();
    await act(async () => sw().click());
    await shell.state();
    await act(async () => button("Not now")!.click());
    await shell.state();
    expect(slot.querySelector(".xb-tonal")!.textContent).toContain(strings.updateNotificationsOff);
    expect(button("Allow notifications")).toBeDefined();
  });

  // The button that was pressed goes away with the sentence, and focus would fall to the page's
  // root. A keyboard user lands on what replaced it instead; a tap moves nothing, as in the
  // Android apps, which read the window's input mode.
  test("after Not now, keyboard focus lands on the note's action", async () => {
    const shell = await open();
    await act(async () => sw().click());
    await shell.state();
    await act(async () => button("Not now")!.focus());
    await act(async () => press(button("Not now")!));
    await shell.state();
    expect(document.activeElement).toBe(button("Allow notifications"));
  });

  test("after Continue and Don't allow, keyboard focus is on the note's action, once and twice", async () => {
    const shell = await open();
    await act(async () => sw().click());
    await shell.state();
    await act(async () => button("Continue")!.focus());
    await act(async () => press(button("Continue")!));
    await shell.state(); // Don't allow, once: Android would still ask
    expect(document.activeElement).toBe(button("Allow notifications"));
    await act(async () => press(button("Allow notifications")!));
    await shell.state({ notifications: "off" }); // Don't allow, twice: refused for good
    expect(document.activeElement).toBe(button("Open Settings"));
  });

  test("after Continue and Allow, keyboard focus is on the switch: the note never stays", async () => {
    const shell = await open();
    await act(async () => sw().click());
    await shell.state();
    await act(async () => button("Continue")!.focus());
    await act(async () => press(button("Continue")!));
    await shell.state({ notifications: "on" });
    expect(slot.querySelector(".xb-tonal")).toBeNull();
    expect(document.activeElement).toBe(sw());
  });

  test("after a tap on Not now, focus moves nowhere", async () => {
    const shell = await open();
    await act(async () => sw().click());
    await shell.state();
    keyFirst(); // so the tap itself must leave keyboard mode
    await act(async () => tap(button("Not now")!));
    await shell.state();
    expect(button("Allow notifications")).toBeDefined();
    expect(document.activeElement).not.toBe(button("Allow notifications"));
  });

  test("after a tap on Continue and Android's Don't allow, focus moves nowhere", async () => {
    const shell = await open();
    await act(async () => sw().click());
    await shell.state();
    keyFirst(); // so the tap itself must leave keyboard mode
    await act(async () => tap(button("Continue")!));
    await shell.state(); // Don't allow, once: Android would still ask
    expect(button("Allow notifications")).toBeDefined();
    expect(document.activeElement).not.toBe(button("Allow notifications"));
  });

  test("notifications turned off later: the note shows, with the action that can bring them back", async () => {
    const shell = await open(fakeShell({ weekly: true, notifications: "on" }, true));
    await shell.state();
    expect(slot.querySelector(".xb-tonal")).toBeNull();
    await shell.state({ notifications: "off" }); // off in Android's Settings
    expect(button("Open Settings")).toBeDefined();
    expect(button("Allow notifications")).toBeUndefined();
    await shell.state({ notifications: "ask" }); // the permission taken back: Android would ask
    expect(button("Allow notifications")).toBeDefined();
    expect(slot.textContent).not.toContain(strings.updateAsk);
  });

  test("the switch off: no note, whatever notifications are", async () => {
    const shell = await open(fakeShell({ weekly: false, notifications: "off" }));
    await shell.state();
    expect(slot.querySelector(".xb-tonal")).toBeNull();
    await shell.state({ notifications: "ask" });
    expect(slot.querySelector(".xb-tonal")).toBeNull();
  });
});
