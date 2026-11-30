// SPDX-License-Identifier: MIT
// Save as: the Save dialog, the drawing written, and the canvas linked to
// the new file; a canceled dialog or a failed write.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { saveAs } from "../src/saveAs";
import { notifySaveFailed } from "../src/clean";
import { strings } from "../src/strings";

/** A stand-in for Excalidraw's API: a drawing with a name, and what the page told it. */
function fakeApi(name = "plan") {
  const updates: unknown[] = [];
  const toasts: string[] = [];
  const api = {
    getAppState: () => ({ name, viewBackgroundColor: "#ffffff" }),
    getSceneElements: () => [],
    getFiles: () => ({}),
    updateScene: (u: unknown) => updates.push(u),
    setToast: (t: { message: string }) => toasts.push(t.message),
  } as unknown as ExcalidrawImperativeAPI;
  return { api, updates, toasts };
}

/** The Save dialog: answers with a handle named `name` whose writes land in `written`, or throws. */
function picker(answer: { name: string; failWith?: Error } | { cancel: true } | { throwOnWrite: Error }) {
  const written: string[] = [];
  const asked: { suggestedName: string }[] = [];
  (window as unknown as { showSaveFilePicker: unknown }).showSaveFilePicker = async (o: { suggestedName: string }) => {
    asked.push(o);
    if ("cancel" in answer) throw new DOMException("canceled", "AbortError");
    const name = "name" in answer ? answer.name : "plan.excalidraw";
    return {
      name,
      async createWritable() {
        if ("throwOnWrite" in answer) throw answer.throwOnWrite;
        return new WritableStream<Uint8Array>({
          write(chunk) {
            written.push(new TextDecoder().decode(chunk));
          },
        });
      },
    };
  };
  return { written, asked };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  delete (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker;
});

describe("Save as", () => {
  test("suggests the drawing's name, writes the drawing, links the canvas to the file and says where", async () => {
    const { api, updates, toasts } = fakeApi("plan");
    const { written, asked } = picker({ name: "plan-2.excalidraw" });
    await saveAs(api);
    expect(asked[0].suggestedName).toBe("plan.excalidraw");
    expect(JSON.parse(written.join(""))).toMatchObject({ type: "excalidraw", elements: [] });
    expect(updates).toEqual([{ appState: { fileHandle: expect.anything(), name: "plan-2" } }]);
    expect(toasts).toEqual([strings.savedTo("plan-2.excalidraw")]);
  });

  test("a drawing with no name is suggested as Untitled", async () => {
    const { api } = fakeApi("");
    const { asked } = picker({ name: "x.excalidraw" });
    await saveAs(api);
    expect(asked[0].suggestedName).toBe(`${strings.untitled}.excalidraw`);
  });

  test("a canceled dialog changes nothing and says nothing", async () => {
    const { api, updates, toasts } = fakeApi();
    picker({ cancel: true });
    await saveAs(api);
    expect(updates).toEqual([]);
    expect(toasts).toEqual([]);
  });

  test("a failed write says so and leaves the canvas unlinked", async () => {
    const { api, updates, toasts } = fakeApi();
    picker({ throwOnWrite: new DOMException("no space", "QuotaExceededError") });
    await saveAs(api);
    expect(updates).toEqual([]);
    expect(toasts).toEqual([strings.saveFailed]);
  });

  test("a failure already reported is not reported twice", async () => {
    const { api, toasts } = fakeApi();
    const error = new DOMException("gone", "NotFoundError");
    notifySaveFailed({ name: "plan.excalidraw", damaged: false }, error);
    picker({ throwOnWrite: error });
    await saveAs(api);
    expect(toasts).toEqual([]);
  });

  test("before Excalidraw is up there is nothing to save", async () => {
    const { asked } = picker({ name: "x.excalidraw" });
    await saveAs(null);
    expect(asked).toEqual([]);
  });
});
