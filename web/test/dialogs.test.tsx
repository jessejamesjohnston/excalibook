// SPDX-License-Identifier: MIT
// Settings and the startup notice are modal: while one is open, nothing behind
// it can take focus or act, and Tab stays inside it.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Settings, type Notices } from "../src/Settings";
import { UnreadableNotice } from "../src/UnreadableNotice";
import { startupNotice } from "../src/messages";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let page: HTMLElement;
let behind: HTMLButtonElement;
let root: Root;

/** A page like the app's: the canvas's controls, and the dialog rendered beside them. */
beforeEach(() => {
  page = document.createElement("div");
  behind = document.createElement("button");
  behind.textContent = "a canvas control";
  const canvas = document.createElement("div");
  canvas.append(behind);
  const slot = document.createElement("div");
  page.append(canvas, slot);
  document.body.append(page);
  root = createRoot(slot);
});
afterEach(() => {
  act(() => root.unmount());
  page.remove();
});

const focusables = () => [...page.querySelectorAll<HTMLElement>("[role=dialog] button, [role=dialog] a, [role=alertdialog] button")];

/** Presses Tab (or Shift+Tab) where focus is; returns whether the page took the key. */
function tab(shift = false) {
  const e = new KeyboardEvent("keydown", { key: "Tab", shiftKey: shift, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e.defaultPrevented;
}

const dialogs = {
  Settings: () => <Settings onClose={() => {}} dark={false} load={() => new Promise<Notices>(() => {})} />,
  "the startup notice": () => (
    <UnreadableNotice notice={startupNotice({ kept: ["scene-unreadable-1"], problem: null })!} keptKey="scene-unreadable-1"
      api={{ setToast: vi.fn() } as unknown as ExcalidrawImperativeAPI} onClose={() => {}} onSaved={() => {}} dark={false} />
  ),
};

describe.each(Object.entries(dialogs))("%s", (_, Dialog) => {
  test("makes what is behind it inert while open, and gives it back when closed", () => {
    act(() => root.render(<Dialog />));
    expect(behind.closest("[inert]")).not.toBeNull();
    act(() => root.render(<></>));
    expect(behind.closest("[inert]")).toBeNull();
  });

  test("Tab from the last control goes to the first, and Shift+Tab from the first to the last", () => {
    act(() => root.render(<Dialog />));
    const all = focusables();
    all[all.length - 1].focus();
    expect(tab()).toBe(true);
    expect(document.activeElement).toBe(all[0]);
    expect(tab(true)).toBe(true);
    expect(document.activeElement).toBe(all[all.length - 1]);
  });

  test("focus that lands behind it is brought back inside", () => {
    act(() => root.render(<Dialog />));
    behind.focus();
    behind.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    expect(focusables()).toContain(document.activeElement);
  });
});
