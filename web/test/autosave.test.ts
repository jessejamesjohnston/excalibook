// SPDX-License-Identifier: MIT
// When the drawing is kept on the device, and what a failed save does.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createAutosave, RETRY_DELAY, SAVE_DELAY, type Snapshot } from "../src/autosave";

/** A snapshot told apart from others by its scroll position. */
const snap = (n: number) => [[], { scrollX: n }, {}] as unknown as Snapshot;
const scrollOf = (s: Snapshot) => (s[1] as { scrollX: number }).scrollX;

/** A save that records what it got and fails while `failing` is set. */
function fakeSave() {
  const saved: number[] = [];
  const state = { failing: false };
  const save = vi.fn(async (...s: Snapshot) => {
    if (state.failing) throw new Error("storage full");
    saved.push(scrollOf(s));
  });
  return { saved, state, save };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("autosave", () => {
  test("nothing is saved before it is enabled, and the held change is saved after", async () => {
    const { saved, save } = fakeSave();
    const a = createAutosave(save, () => {});
    a.schedule(snap(1));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY * 10);
    expect(saved).toEqual([]);
    a.enable();
    await a.flush();
    expect(saved).toEqual([1]);
  });

  test("a burst of changes is saved once, as the last change, after the delay", async () => {
    const { saved, save } = fakeSave();
    const a = createAutosave(save, () => {});
    a.enable();
    a.schedule(snap(1));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY - 1);
    a.schedule(snap(2));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY - 1);
    expect(saved).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(saved).toEqual([2]);
  });

  test("a change given as a function is read at the moment of the save, not when it was scheduled", async () => {
    const { saved, save } = fakeSave();
    const a = createAutosave(save, () => {});
    a.enable();
    let now = 1;
    a.schedule(() => snap(now));
    now = 2;
    await a.flush();
    expect(saved).toEqual([2]);
  });

  test("a failed save of a function's snapshot reads it again on the next try", async () => {
    const { saved, state, save } = fakeSave();
    const a = createAutosave(save, () => {});
    a.enable();
    let now = 1;
    a.schedule(() => snap(now));
    state.failing = true;
    await a.flush();
    now = 2;
    state.failing = false;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY);
    expect(saved).toEqual([2]);
  });

  test("a function with nothing to give yet saves nothing and keeps nothing", async () => {
    const { saved, save } = fakeSave();
    const a = createAutosave(save, () => {});
    a.enable();
    a.schedule(() => {
      throw new Error("no scene yet");
    });
    await a.flush();
    expect(saved).toEqual([]);
  });

  test("flush with nothing pending waits for the save in progress", async () => {
    const { saved, save } = fakeSave();
    const a = createAutosave(save, () => {});
    a.enable();
    a.schedule(snap(1));
    const first = a.flush();
    await a.flush();
    await first;
    expect(saved).toEqual([1]);
    expect(save).toHaveBeenCalledTimes(1);
  });

  test("a failed save is told once, kept, and tried again until it works", async () => {
    const { saved, state, save } = fakeSave();
    const onFailure = vi.fn();
    const a = createAutosave(save, onFailure);
    a.enable();
    state.failing = true;
    a.schedule(snap(1));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY);
    await vi.advanceTimersByTimeAsync(RETRY_DELAY);
    expect(save).toHaveBeenCalledTimes(2);
    expect(onFailure).toHaveBeenCalledTimes(1);
    state.failing = false;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY);
    expect(saved).toEqual([1]);
  });

  test("a change made while a save is failing is what gets saved, not the failed snapshot", async () => {
    const saved: number[] = [];
    let fail: (e: Error) => void = () => {};
    let calls = 0;
    const a = createAutosave(async (...s) => {
      calls++;
      if (calls === 1) return new Promise<void>((_, reject) => (fail = reject));
      saved.push(scrollOf(s));
    }, () => {});
    a.enable();
    a.schedule(snap(1));
    await vi.advanceTimersByTimeAsync(SAVE_DELAY);
    a.schedule(snap(2));
    fail(new Error("storage full"));
    await vi.advanceTimersByTimeAsync(RETRY_DELAY);
    expect(saved).toEqual([2]);
  });

  test("after a save works again, the next failure is told again", async () => {
    const { state, save } = fakeSave();
    const onFailure = vi.fn();
    const a = createAutosave(save, onFailure);
    a.enable();
    state.failing = true;
    a.schedule(snap(1));
    await a.flush();
    state.failing = false;
    await vi.advanceTimersByTimeAsync(RETRY_DELAY);
    state.failing = true;
    a.schedule(snap(2));
    await a.flush();
    expect(onFailure).toHaveBeenCalledTimes(2);
  });
});
