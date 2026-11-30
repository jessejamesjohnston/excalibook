// SPDX-License-Identifier: MIT
// The page's record keeper hook (useRecordKeeper.ts): what autosave writes is read from
// Excalidraw at the moment of the write, and every change Excalidraw reports reaches the link's
// rules, deleted shapes left out.
import { afterEach, expect, test } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { DrawingFile } from "../src/drawingFile";
import { useRecordKeeper } from "../src/useRecordKeeper";
import type { Snapshot } from "../src/autosave";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
});

const shape = (id: string, isDeleted = false) => ({ id, isDeleted });

function mount() {
  const file = new DrawingFile();
  const live = { elements: [shape("a")] };
  const api = { getSceneElementsIncludingDeleted: () => live.elements, getAppState: () => ({ name: "now" }), getFiles: () => ({}) };
  const apiRef = { current: api as never };
  const scheduled: (() => Snapshot)[] = [];
  let keep!: ReturnType<typeof useRecordKeeper>;
  function Harness() {
    keep = useRecordKeeper(file, (s) => void scheduled.push(s), apiRef);
    return null;
  }
  root = createRoot(document.createElement("div"));
  act(() => root!.render(<Harness />));
  return { file, live, scheduled, keep: (els: { id: string; isDeleted: boolean }[]) => keep(els as never, { name: "reported" } as never, {}) };
}

test("what autosave writes is Excalidraw's scene at the moment of the write, with the record of that moment", () => {
  const t = mount();
  t.keep([shape("a")]);
  t.live.elements = [shape("b")]; // replaced by Excalidraw, not reported yet
  const [elements, appState, , record] = t.scheduled.at(-1)!();
  expect(elements.map((e) => e.id)).toEqual(["b"]);
  expect((appState as { name: string }).name).toBe("now");
  expect(record).toEqual(t.file.record());
});

test("changes reach the link's rules, and deleted shapes don't count: select all and Delete unlinks", () => {
  const t = mount();
  t.file.opened({ name: "plan.excalidraw", token: "t", uri: "content://docs/plan", place: "" }, "fp", ["a", "b"]);
  t.keep([shape("a"), shape("b")]);
  expect(t.file.saveTarget()).not.toBeNull();
  t.keep([shape("a", true), shape("b", true)]);
  expect(t.file.saveTarget()).toBeNull();
});

test("a change to the record alone schedules a save too", () => {
  const t = mount();
  const before = t.scheduled.length;
  t.file.opened(null, "fp", ["a"]);
  expect(t.scheduled.length).toBeGreaterThan(before);
});
