// SPDX-License-Identifier: MIT
// Ctrl+comma opens Settings, except while a modal of the app's own (the startup notice) is up:
// then the key does nothing, so the notice keeps the keyboard and one Escape closes only it.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useSettingsShortcut } from "../src/windowHooks";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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
});

function Probe({ open, blocked }: { open: () => void; blocked: boolean }) {
  useSettingsShortcut(open, blocked);
  return null;
}
const ctrlComma = () => {
  const e = new KeyboardEvent("keydown", { key: ",", code: "Comma", ctrlKey: true, bubbles: true, cancelable: true });
  window.dispatchEvent(e);
  return e;
};

test("Ctrl+comma opens Settings", () => {
  const open = vi.fn();
  act(() => root.render(<Probe open={open} blocked={false} />));
  expect(ctrlComma().defaultPrevented).toBe(true);
  expect(open).toHaveBeenCalledOnce();
});

test("while the startup notice is up, Ctrl+comma does nothing", () => {
  const open = vi.fn();
  act(() => root.render(<Probe open={open} blocked />));
  expect(ctrlComma().defaultPrevented).toBe(false);
  expect(open).not.toHaveBeenCalled();
  act(() => root.render(<Probe open={open} blocked={false} />));
  ctrlComma();
  expect(open).toHaveBeenCalledOnce();
});

test("while one of Excalidraw's dialogs is open, Ctrl+comma does nothing", () => {
  const open = vi.fn();
  act(() => root.render(<Probe open={open} blocked={false} />));
  const modal = document.body.appendChild(document.createElement("div"));
  modal.className = "Modal";
  expect(ctrlComma().defaultPrevented).toBe(false);
  expect(open).not.toHaveBeenCalled();
  modal.remove();
  ctrlComma();
  expect(open).toHaveBeenCalledOnce();
});
