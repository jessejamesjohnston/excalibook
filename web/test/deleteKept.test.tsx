// SPDX-License-Identifier: MIT
// The startup notice's Delete it: it asks once, with the verbs as buttons, and only a yes
// deletes the drawing set aside (with its images) and keeps the notice from coming back.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { restore } from "@excalidraw/excalidraw";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { IDBFactory } from "fake-indexeddb";
import { startupNotice } from "../src/messages";
import { strings } from "../src/strings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let slot: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.resetModules();
  globalThis.indexedDB = new IDBFactory();
  delete (window as { excalibook?: unknown }).excalibook;
  slot = document.createElement("div");
  document.body.append(slot);
  root = createRoot(slot);
});
afterEach(() => {
  act(() => root.unmount());
  slot.remove();
  vi.restoreAllMocks();
});

/** A drawing set aside, the notice for it, and what the notice told the app. */
async function noticeForKeptDrawing() {
  const storage = await import("../src/storage");
  const { UnreadableNotice } = await import("../src/UnreadableNotice");
  await storage.saveScene([], restore({ appState: {} }, null, null).appState as AppState, {});
  const key = (await storage.keepUnreadable())!;
  const onGone = vi.fn();
  const setToast = vi.fn();
  act(() => root.render(
    <UnreadableNotice notice={startupNotice({ kept: [key], problem: null })!} keptKey={key}
      api={{ setToast } as unknown as ExcalidrawImperativeAPI} onClose={() => {}} onSaved={onGone} dark={false} />,
  ));
  const button = [...slot.querySelectorAll("button")].find((b) => b.textContent === strings.unreadableDelete)!;
  const press = async () => {
    await act(async () => {
      button.click();
      await new Promise((r) => setTimeout(r, 20));
    });
  };
  return { storage, key, onGone, setToast, press };
}

describe("the delete question's words", () => {
  // Images another kept drawing or the canvas uses stay (storage.test.ts), so the question can't
  // promise that its images go with it.
  test("are true when the drawing's images are shared and stay", () => {
    expect(strings.deleteKeptBody).not.toMatch(/with its images/);
    expect(strings.deleteKeptBody).toMatch(/images no other drawing uses/);
  });
});

describe("Delete it on the notice for a drawing that couldn't be reopened", () => {
  test("asks first, and a yes deletes the drawing so the notice doesn't return", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const { storage, key, onGone, press } = await noticeForKeptDrawing();
    await press();
    // The delete runs in IndexedDB after the click: waited for, not timed.
    await vi.waitFor(() => expect(onGone).toHaveBeenCalledExactlyOnceWith(key));
    expect(confirm).toHaveBeenCalledExactlyOnceWith(`${strings.deleteKeptTitle}\n\n${strings.deleteKeptBody}`);
    expect(await storage.keptKeys()).toEqual([]);
  });

  test("Cancel keeps the drawing and the notice", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const { storage, key, onGone, press } = await noticeForKeptDrawing();
    await press();
    expect(await storage.keptKeys()).toEqual([key]);
    expect(onGone).not.toHaveBeenCalled();
  });

  test("in the app the question is the app's own dialog, with Delete and Cancel", async () => {
    const sent: string[] = [];
    let listener: ((e: MessageEvent) => void) | undefined;
    (window as { excalibook?: unknown }).excalibook = {
      postMessage: (m: string) => sent.push(m),
      addEventListener: (_: string, l: (e: MessageEvent) => void) => void (listener = l),
    };
    const { storage, key, press } = await noticeForKeptDrawing();
    const pressed = press();
    await new Promise((r) => setTimeout(r, 0));
    const question = sent.map((m) => JSON.parse(m)).find((m) => m.type === "ask");
    expect(question).toMatchObject({ title: strings.deleteKeptTitle, body: strings.deleteKeptBody, yes: strings.delete, no: strings.cancel });
    // Cancel in the app's dialog: nothing is deleted.
    listener!({ data: JSON.stringify({ type: "ask.done", id: question.id, yes: "false" }) } as MessageEvent);
    await pressed;
    expect(await storage.keptKeys()).toEqual([key]);
  });

  test("a delete that fails says so and keeps the notice", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { onGone, setToast, press } = await noticeForKeptDrawing();
    const real = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function (this: IDBDatabase, ...args: Parameters<IDBDatabase["transaction"]>) {
      if (args[1] === "readwrite") throw new DOMException("full", "QuotaExceededError");
      return real.apply(this, args);
    };
    try {
      await press();
      // Kept failing until the delete has run and said so, however long that takes.
      await vi.waitFor(() => expect(setToast).toHaveBeenCalledWith(expect.objectContaining({ message: strings.unreadableNotDeleted })));
    } finally {
      IDBDatabase.prototype.transaction = real;
    }
    expect(onGone).not.toHaveBeenCalled();
  });
});
