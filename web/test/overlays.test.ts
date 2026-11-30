// SPDX-License-Identifier: MIT
// Back closes what Excalidraw has open first, including its own dialogs that live outside the
// scene's state (Clear canvas asks in one): Back tells the shell they're open, and closes them as
// Escape does.
import { afterEach, describe, expect, test, vi } from "vitest";
import { closeExcalidrawDialog, excalidrawDialogOpen } from "../src/overlays";

afterEach(() => {
  document.body.innerHTML = "";
});

/** A dialog shaped like Excalidraw's (its Modal closes on Escape pressed inside it). */
function excalidrawModal() {
  const modal = document.createElement("div");
  modal.className = "Modal";
  modal.setAttribute("role", "dialog");
  const button = document.createElement("button");
  button.textContent = "Cancel";
  modal.append(button);
  const escape = vi.fn();
  modal.addEventListener("keydown", (e) => {
    if (e.key === "Escape") escape();
  });
  document.body.append(modal);
  return { modal, button, escape };
}

describe("Excalidraw's own dialogs and Back", () => {
  test("an open dialog counts as something Back closes first", () => {
    expect(excalidrawDialogOpen()).toBe(false);
    excalidrawModal();
    expect(excalidrawDialogOpen()).toBe(true);
  });

  test("Back closes it with Escape, sent to where the keyboard is inside it", () => {
    const { button, escape } = excalidrawModal();
    button.focus();
    const keys: EventTarget[] = [];
    document.addEventListener("keydown", (e) => keys.push(e.target!));
    expect(closeExcalidrawDialog()).toBe(true);
    expect(escape).toHaveBeenCalledOnce();
    expect(keys).toEqual([button]);
  });

  test("with focus outside it, Escape goes to the dialog itself", () => {
    const { modal, escape } = excalidrawModal();
    const keys: EventTarget[] = [];
    document.addEventListener("keydown", (e) => keys.push(e.target!));
    closeExcalidrawDialog();
    expect(escape).toHaveBeenCalledOnce();
    expect(keys).toEqual([modal]);
  });

  test("with no dialog open, nothing happens", () => {
    expect(closeExcalidrawDialog()).toBe(false);
  });
});
