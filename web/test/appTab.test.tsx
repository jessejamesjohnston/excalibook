// SPDX-License-Identifier: MIT
// The editor's Tab wrap (modal.ts, wrapTab) as the app installs it, around Excalidraw's real
// markup: editorTab.test.ts checks the wrap on a hand-made page, this checks that App puts it on
// the element Excalidraw actually renders, so unplugging it or a renamed container fails here.
import { afterEach, beforeEach, expect, test } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { App } from "../src/App";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// What the whole editor needs from a browser and jsdom lacks; nothing here draws or measures.
const g = globalThis as unknown as Record<string, unknown>;
g.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
g.Path2D ??= class { addPath() {} };
if (!("fonts" in document)) {
  Object.defineProperty(document, "fonts", {
    value: { has: () => true, add() {}, delete() {}, check: () => true, load: async () => [], ready: Promise.resolve(),
      addEventListener() {}, removeEventListener() {} },
  });
}

let slot: HTMLElement;
let root: Root;

beforeEach(() => {
  (window as { excalibook?: unknown }).excalibook = { postMessage: () => {}, addEventListener: () => {} };
  slot = document.createElement("div");
  document.body.append(slot);
  root = createRoot(slot);
});
afterEach(() => {
  act(() => root.unmount());
  slot.remove();
  document.body.innerHTML = "";
});

function tab(from: HTMLElement, shift = false) {
  from.focus();
  const e = new KeyboardEvent("keydown", { key: "Tab", shiftKey: shift, bubbles: true, cancelable: true });
  from.dispatchEvent(e);
  return e;
}

test("in the app, Tab from the editor's last control goes to its first, and back with Shift+Tab", async () => {
  await act(async () => root.render(<App />));
  // Excalidraw renders once the stored drawing is read, which takes longer on a busy machine.
  const container = () => document.querySelector<HTMLElement>(".excalidraw-container");
  for (let i = 0; i < 100 && !container(); i++) await act(() => new Promise((r) => setTimeout(r, 50)));
  const editor = container();
  expect(editor, "Excalidraw's container, which the app wraps Tab in").not.toBeNull();
  const controls = [...editor!.querySelectorAll<HTMLElement>("button, input")].filter((e) => !e.hasAttribute("disabled"));
  expect(controls.length).toBeGreaterThan(2);
  const first = controls[0];
  const last = controls[controls.length - 1];
  expect(tab(last).defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(first);
  expect(tab(first, true).defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(last);
});
