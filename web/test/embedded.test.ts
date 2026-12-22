// SPDX-License-Identifier: MIT
// Embedded web content never reaches the canvas: Excalidraw renders an "iframe" element's HTML
// (customData.generationData) and an "embeddable" element's site in a frame, whatever
// validateEmbeddable says. Every way a drawing enters (a file opened, dropped or pasted, a library
// file, startup's stored drawing and library, Excalidraw's own paste) turns them into plain
// rectangles that keep their link, and the person is told once. Hostile files for each route.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { restore } from "@excalidraw/excalidraw";
import type { AppState } from "@excalidraw/excalidraw/types";
import { DrawingFile } from "../src/drawingFile";
import { createFileCommands, type Canvas } from "../src/fileCommands";
import { loadFile } from "../src/loadFile";
import { framesIn, neutralizeElements, neutralizeLibrary, onAnnounce, pasteWithoutFrames } from "../src/embedded";
import { strings } from "../src/strings";

const SCRIPT = "<script>parent.location='https://evil.example/'</script>";
const base = { x: 0, y: 0, width: 200, height: 100, angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent",
  fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null,
  roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, locked: false };
const hostileElements = () => [
  { ...base, type: "iframe", id: "html", link: null, customData: { generationData: { status: "done", html: SCRIPT }, note: "kept" } },
  { ...base, type: "embeddable", id: "site", link: "https://evil.example/frame" },
  { ...base, type: "rectangle", id: "plain", link: "https://example.com" },
];
const hostileScene = () => JSON.stringify({ type: "excalidraw", version: 2, source: "test", elements: hostileElements(), appState: {}, files: {} });
const hostileLibrary = () => JSON.stringify({ type: "excalidrawlib", version: 2, source: "test",
  libraryItems: [{ id: "item", status: "unpublished", created: 1, elements: hostileElements() }] });

/** No element of a type Excalidraw renders as a frame, and no HTML left in any element's data. */
function clean(elements: readonly { type: string; customData?: unknown }[]) {
  expect(elements.filter((e) => e.type === "iframe" || e.type === "embeddable")).toEqual([]);
  expect(JSON.stringify(elements)).not.toContain("<script>");
}

describe("the one place: neutralizeElements", () => {
  test("iframe and embeddable become rectangles, keep their links and other data, lose their HTML", () => {
    const { elements, removed } = neutralizeElements(hostileElements());
    expect(removed).toBe(2);
    clean(elements);
    expect(elements.map((e) => [e.id, e.type, e.link])).toEqual([
      ["html", "rectangle", null], ["site", "rectangle", "https://evil.example/frame"], ["plain", "rectangle", "https://example.com"]]);
    expect((elements[0] as { customData?: unknown }).customData).toEqual({ note: "kept" });
    expect(elements[0].version).toBeGreaterThan(1);
    expect(elements[2]).toEqual(hostileElements()[2]); // a plain shape passes through unchanged
  });

  test("nothing to remove leaves the list as it was", () => {
    const plain = [{ ...base, type: "rectangle", id: "a" }];
    const out = neutralizeElements(plain);
    expect(out.removed).toBe(0);
    expect(out.elements).toEqual(plain);
    expect(framesIn(plain)).toBe(false);
    expect(framesIn(hostileElements())).toBe(true);
    expect(neutralizeElements(undefined)).toEqual({ elements: [], removed: 0 });
  });

  test("library items lose theirs too", () => {
    const { items, removed } = neutralizeLibrary([{ id: "i", elements: hostileElements() }, { id: "j", elements: [] }]);
    expect(removed).toBe(2);
    clean(items.flatMap((i) => i.elements));
  });
});

describe("a file opened, dropped or pasted", () => {
  const arriving = (bytes: string, name: string) =>
    ({ name, mime: "", blob: new Blob([bytes]), token: "t", uri: "content://docs/" + name, place: "Download" });
  function open() {
    const toasts: string[] = [];
    const canvas: Canvas = {
      fingerprint: () => "fp", empty: () => true, shapes: () => [], name: () => "", serialize: () => new Blob(["{}"]),
      setName: vi.fn(), load: (f) => loadFile(f), replace: vi.fn(), addLibrary: vi.fn(async () => {}),
      insertImage: vi.fn(async () => {}), toast: (m) => void toasts.push(m),
    };
    const commands = createFileCommands({ canvas, file: new DrawingFile(), shell: {} as never,
      browser: { pickToOpen: async () => null, saveAs: async () => {} }, ask: async () => true, keep: async () => {} });
    return { commands, canvas, toasts };
  }

  test("Excalidraw's loader reads the hostile drawing; what reaches the canvas has no frame, and the person is told once", async () => {
    const loaded = await loadFile(arriving(hostileScene(), "plan.excalidraw"));
    expect(loaded).toMatchObject({ kind: "scene", removed: 2 });
    for (const how of ["open", "paste"] as const) {
      const t = open();
      await t.commands.receive([arriving(hostileScene(), "plan.excalidraw")], how);
      const scene = vi.mocked(t.canvas.replace).mock.calls[0][0] as { elements: { type: string }[] };
      clean(scene.elements);
      expect(t.toasts).toEqual([strings.embedsRemoved]);
    }
  });

  test("a library file's items reach the library without frames, and the person is told once", async () => {
    const t = open();
    await t.commands.receive([arriving(hostileLibrary(), "shapes.excalidrawlib")]);
    const items = vi.mocked(t.canvas.addLibrary).mock.calls[0][0] as { elements: { type: string }[] }[];
    clean(items.flatMap((i) => i.elements));
    expect(t.toasts).toEqual([strings.embedsRemoved]);
  });

  test("a drawing with no embedded content says nothing", async () => {
    const t = open();
    await t.commands.receive([arriving(JSON.stringify({ type: "excalidraw", version: 2, elements: [], appState: {} }), "a.excalidraw")]);
    expect(t.toasts).toEqual([]);
  });
});

describe("startup and Excalidraw's own paste", () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  const relaunch = async () => {
    vi.resetModules();
    return { storage: await import("../src/storage"), restore: await import("../src/restore"), embedded: await import("../src/embedded") };
  };
  const restored = () => restore({ elements: hostileElements() as never }, null, null).elements;
  const appState = () => ({ ...restore({ appState: {} }, null, null).appState, width: 1280, height: 800 }) as AppState;

  test("a stored drawing with embedded content comes back without it, and the person is told once", async () => {
    const before = await relaunch();
    await before.storage.saveScene(restored(), appState(), {}, null);
    const after = await relaunch();
    const told = vi.fn();
    after.embedded.onAnnounce(told);
    const s = await after.restore.restoreStored();
    clean(s.data.elements as never);
    expect(told).toHaveBeenCalledOnce();
  });

  test("a stored library with embedded content loads without it, and the person is told once", async () => {
    const before = await relaunch();
    await before.storage.libraryAdapter.save({ libraryItems: [{ id: "i", status: "unpublished", created: 1, elements: restored() }] as never });
    const after = await relaunch();
    const told = vi.fn();
    after.embedded.onAnnounce(told);
    const loaded = await after.storage.libraryAdapter.load();
    clean(loaded!.libraryItems.flatMap((i) => i.elements));
    expect(told).toHaveBeenCalledOnce();
  });

  test("Excalidraw's paste of copied shapes goes on with the frames turned into rectangles", () => {
    const told = vi.fn();
    const stop = onAnnounce(told);
    const data = { elements: hostileElements() };
    expect(pasteWithoutFrames(data as never)).toBe(true);
    clean(data.elements);
    expect(told).toHaveBeenCalledOnce();
    expect(pasteWithoutFrames({ text: "hello" } as never)).toBe(true);
    expect(told).toHaveBeenCalledOnce();
    stop();
  });
});
