// SPDX-License-Identifier: MIT
import { describe, expect, test, vi } from "vitest";
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { fingerprint } from "../src/clean";

type El = Record<string, unknown>;

const make = (skeletons: Parameters<typeof convertToExcalidrawElements>[0]) =>
  convertToExcalidrawElements(skeletons, { regenerateIds: false }) as unknown as El[];

const labelOf = (els: El[]) => els.find((e) => e.type === "text" && e.containerId === "box")!;

/** A rectangle with a label, a free-standing text, an arrow bound to the rectangle, and an image. */
function drawing(): El[] {
  const els = make([
    { type: "rectangle", id: "box", x: 10, y: 20, width: 100, height: 50, label: { text: "inside" } },
    { type: "text", id: "note", x: 0, y: 200, text: "note" },
    { type: "arrow", id: "link", x: 120, y: 45, width: 80, height: 0, start: { id: "box" } },
    { type: "image", id: "pic", x: 300, y: 0, width: 40, height: 40, fileId: "file-1" as never },
  ]);
  labelOf(els).id = "box-label"; // Excalidraw gives labels a random id
  return els;
}

const fp = (els: El[]) => fingerprint(els as unknown as OrderedExcalidrawElement[]);

/** The drawing with one element changed. */
function changed(id: string, change: (e: El) => void): El[] {
  const els = drawing();
  const e = els.find((x) => x.id === id);
  if (!e) throw new Error(`no element ${id}`);
  change(e);
  return els;
}


describe("fingerprint", () => {
  test("the same drawing has the same fingerprint", () => {
    expect(fp(drawing())).toBe(fp(drawing()));
  });

  // Each row is a change a person makes: the drawing is no longer the file's.
  test.each<[string, string, (e: El) => void]>([
    ["turning a rectangle into a diamond", "box", (e) => (e.type = "diamond")],
    ["replacing a shape with a copy of it", "pic", (e) => (e.id = "pic-copy")],
    ["moving a shape", "box", (e) => (e.x = 11)],
    ["moving a shape down", "box", (e) => (e.y = 21)],
    ["resizing a shape", "box", (e) => (e.width = 101)],
    ["resizing a shape's height", "box", (e) => (e.height = 51)],
    ["rotating a shape", "box", (e) => (e.angle = 1)],
    ["changing the stroke color", "box", (e) => (e.strokeColor = "#e03131")],
    ["changing the fill color", "box", (e) => (e.backgroundColor = "#ffc9c9")],
    ["changing the fill style", "box", (e) => (e.fillStyle = "cross-hatch")],
    ["changing the stroke width", "box", (e) => (e.strokeWidth = 4)],
    ["changing the stroke style", "box", (e) => (e.strokeStyle = "dashed")],
    ["changing the sloppiness", "box", (e) => (e.roughness = 0)],
    ["changing the opacity", "box", (e) => (e.opacity = 50)],
    ["rounding the corners", "box", (e) => (e.roundness = { type: 3 })],
    ["grouping", "box", (e) => (e.groupIds = ["g1"])],
    ["putting it in a frame", "box", (e) => (e.frameId = "frame-1")],
    ["adding a link", "box", (e) => (e.link = "https://example.com")],
    ["locking it", "box", (e) => (e.locked = true)],
    ["changing its order", "box", (e) => (e.index = "a9")],
    ["deleting it", "box", (e) => (e.isDeleted = true)],
    ["editing a text", "note", (e) => (e.originalText = e.text = "other")],
    ["changing a text's size", "note", (e) => (e.fontSize = 36)],
    ["changing a text's font", "note", (e) => (e.fontFamily = 3)],
    ["aligning a text", "note", (e) => (e.textAlign = "center")],
    ["moving a free text", "note", (e) => (e.x = 5)],
    ["bending an arrow", "link", (e) => (e.points = [[0, 0], [40, 30], [80, 0]])],
    ["unbinding an arrow's start", "link", (e) => (e.startBinding = null)],
    ["binding an arrow's end", "link", (e) => (e.endBinding = { elementId: "note", focus: 0, gap: 1 })],
    ["changing an arrowhead", "link", (e) => (e.endArrowhead = "triangle")],
    ["adding a start arrowhead", "link", (e) => (e.startArrowhead = "dot")],
    ["swapping an image", "pic", (e) => (e.fileId = "file-2")],
  ])("%s changes it", (_, id, change) => {
    expect(fp(changed(id, change))).not.toBe(fp(drawing()));
  });

  test("editing a label changes it", () => {
    const els = drawing();
    const label = labelOf(els);
    label.originalText = label.text = "other";
    expect(fp(els)).not.toBe(fp(drawing()));
  });

  test("moving a label to another shape changes it", () => {
    const els = drawing();
    labelOf(els).containerId = "pic";
    expect(fp(els)).not.toBe(fp(drawing()));
  });

  // Each row is something Excalidraw recomputes by itself, so a drawing
  // nobody touched stays the file's.
  test.each<[string, (els: El[]) => void]>([
    ["version counters", (els) => els.forEach((e) => ((e.version = 99), (e.versionNonce = 7), (e.updated = 1)))],
    ["a free text's measured size", (els) => Object.assign(els.find((e) => e.id === "note")!, { width: 999, height: 99 })],
    ["a label's position inside its shape", (els) => Object.assign(labelOf(els), { x: 12.5, y: 30.25 })],
    ["rounding below a hundredth", (els) => (els.find((e) => e.id === "box")!.x = 10.001)],
    ["a deleted element", (els) => els.push({ ...els[0], id: "gone", isDeleted: true })],
  ])("%s leaves it as it is", (_, change) => {
    const els = drawing();
    change(els);
    expect(fp(els)).toBe(fp(drawing()));
  });

  test("counts the elements that aren't deleted", () => {
    expect(fp(drawing())).toMatch(/^5:[0-9a-f]+$/);
    expect(fp([])).toMatch(/^0:/);
  });
});

describe("saves through Android's own file handles", () => {
  test("a drawing whose file couldn't be written is reported once", async () => {
    vi.resetModules();
    class FakeHandle {
      name = "plan.excalidraw";
      async createWritable() {
        return new WritableStream({
          close() {
            throw new DOMException("disk full", "QuotaExceededError");
          },
        });
      }
    }
    (globalThis as unknown as { FileSystemFileHandle: unknown }).FileSystemFileHandle = FakeHandle;
    try {
      const clean = await import("../src/clean");
      const onFailed = vi.fn();
      clean.watchSaves(() => {}, onFailed);
      const writer = (await new FakeHandle().createWritable()).getWriter();
      const error = await writer.close().catch((e: unknown) => e);
      expect(onFailed).toHaveBeenCalledExactlyOnceWith({ name: "plan.excalidraw", damaged: false });
      expect(clean.wasReported(error)).toBe(true);
      clean.notifySaveFailed({ name: "plan.excalidraw", damaged: false }, error);
      expect(onFailed).toHaveBeenCalledOnce();
    } finally {
      delete (globalThis as unknown as { FileSystemFileHandle?: unknown }).FileSystemFileHandle;
    }
  });

  test.each([
    ["opening the file for writing", "open"],
    ["a write", "write"],
  ] as const)("a drawing whose save fails at %s is reported once", async (_, step) => {
    vi.resetModules();
    const fail = () => {
      throw new DOMException("no", "NotAllowedError");
    };
    class FakeHandle {
      name = "plan.excalidraw";
      async createWritable() {
        if (step === "open") fail();
        // A FileSystemWritableFileStream's own write(), as the wrapper calls it.
        return { write: async () => fail(), close: async () => {}, abort: async () => {} } as unknown as WritableStream;
      }
    }
    (globalThis as unknown as { FileSystemFileHandle: unknown }).FileSystemFileHandle = FakeHandle;
    try {
      const clean = await import("../src/clean");
      const onFailed = vi.fn();
      clean.watchSaves(() => {}, onFailed);
      const save = async () => {
        const writer = (await new FakeHandle().createWritable()).getWriter();
        await writer.write("drawing");
        await writer.close();
      };
      const error = await save().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(DOMException);
      expect(onFailed).toHaveBeenCalledExactlyOnceWith({ name: "plan.excalidraw", damaged: false });
    } finally {
      delete (globalThis as unknown as { FileSystemFileHandle?: unknown }).FileSystemFileHandle;
    }
  });

  test("a canceled save is not reported", async () => {
    vi.resetModules();
    class FakeHandle {
      name = "plan.excalidraw";
      async createWritable(): Promise<WritableStream> {
        throw new DOMException("canceled", "AbortError");
      }
    }
    (globalThis as unknown as { FileSystemFileHandle: unknown }).FileSystemFileHandle = FakeHandle;
    try {
      const clean = await import("../src/clean");
      const onFailed = vi.fn();
      clean.watchSaves(() => {}, onFailed);
      await new FakeHandle().createWritable().catch(() => {});
      expect(onFailed).not.toHaveBeenCalled();
    } finally {
      delete (globalThis as unknown as { FileSystemFileHandle?: unknown }).FileSystemFileHandle;
    }
  });

  test("a drawing written to its file marks the canvas saved; another kind of file doesn't", async () => {
    vi.resetModules();
    class FakeHandle {
      constructor(readonly name: string) {}
      async createWritable() {
        return new WritableStream();
      }
    }
    (globalThis as unknown as { FileSystemFileHandle: unknown }).FileSystemFileHandle = FakeHandle;
    try {
      const clean = await import("../src/clean");
      const onSaved = vi.fn();
      clean.watchSaves(onSaved, () => {});
      await (await new FakeHandle("plan.png").createWritable()).getWriter().close();
      expect(onSaved).not.toHaveBeenCalled();
      await (await new FakeHandle("plan.excalidraw").createWritable()).getWriter().close();
      expect(onSaved).toHaveBeenCalledOnce();
    } finally {
      delete (globalThis as unknown as { FileSystemFileHandle?: unknown }).FileSystemFileHandle;
    }
  });

  test("a failure during Save as is reported as Save as's", async () => {
    vi.resetModules();
    class FakeHandle {
      name = "plan.excalidraw";
      async createWritable(): Promise<WritableStream> {
        throw new DOMException("no space", "QuotaExceededError");
      }
    }
    (globalThis as unknown as { FileSystemFileHandle: unknown }).FileSystemFileHandle = FakeHandle;
    try {
      const clean = await import("../src/clean");
      const onFailed = vi.fn();
      clean.watchSaves(() => {}, onFailed);
      await clean.duringSaveAs(() => new FakeHandle().createWritable()).catch(() => {});
      expect(onFailed).toHaveBeenCalledExactlyOnceWith({ name: "plan.excalidraw", damaged: false, saveAs: true });
    } finally {
      delete (globalThis as unknown as { FileSystemFileHandle?: unknown }).FileSystemFileHandle;
    }
  });
});
