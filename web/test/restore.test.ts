// SPDX-License-Identifier: MIT
// Startup: what comes back on the canvas, whether autosave may start, and
// what happens to a stored drawing that can't be read. Each test reloads
// the modules, as a relaunch does, over the same database.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { restore } from "@excalidraw/excalidraw";
import type { AppState } from "@excalidraw/excalidraw/types";
import { setSystemDark } from "./system";

type Storage = typeof import("../src/storage");
type Restore = typeof import("../src/restore");

/** Fresh copies of storage.ts and restore.ts, as after the app's process was killed. */
async function relaunch(): Promise<{ storage: Storage; restore: Restore }> {
  vi.resetModules();
  return { storage: await import("../src/storage"), restore: await import("../src/restore") };
}

const appState = (over: Record<string, unknown> = {}) =>
  ({ ...restore({ appState: over }, null, null).appState, width: 1280, height: 800 }) as AppState;

const rect = (id: string) =>
  restore({ elements: [{ type: "rectangle", id, x: 0, y: 0, width: 5, height: 5 }] as never }, null, null).elements;

/** Writes one raw value into the app's database. */
async function putRaw(store: "kv" | "files", key: string, value: unknown) {
  const db = await new Promise<IDBDatabase>((resolve) => {
    const req = indexedDB.open("excalibook", 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("kv");
      req.result.createObjectStore("files");
    };
    req.onsuccess = () => resolve(req.result);
  });
  await new Promise((resolve) => {
    const tx = db.transaction(store, "readwrite");
    tx.objectStore(store).put(value, key);
    tx.oncomplete = resolve;
  });
  db.close();
}

/** Reads one raw value, or every key of a store, from the app's database. */
async function raw(store: "kv" | "files", key?: string): Promise<unknown> {
  const db = await new Promise<IDBDatabase>((resolve) => {
    const req = indexedDB.open("excalibook", 1);
    req.onsuccess = () => resolve(req.result);
  });
  const value = await new Promise((resolve) => {
    const tx = db.transaction(store, "readonly");
    const req = key === undefined ? tx.objectStore(store).getAllKeys() : tx.objectStore(store).get(key);
    tx.oncomplete = () => resolve(req.result);
  });
  db.close();
  return value;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  setSystemDark(false);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("startup", () => {
  test("the first launch starts blank, in the system's theme, with autosave on", async () => {
    setSystemDark(true);
    const { restore: r } = await relaunch();
    const s = await r.restoreStored();
    expect(s.data.elements).toBeUndefined();
    expect(s.data.appState?.theme).toBe("dark");
    expect(s.autosave).toBe(true);
  });

  test("the stored drawing and what its own record says about its file come back, with autosave on", async () => {
    const before = await relaunch();
    const file = { link: { uri: "content://docs/plan", name: "plan.excalidraw", place: "Download", version: "v1", kept: true }, savedHash: "1:abc" };
    await before.storage.saveScene(rect("r1"), appState(), {}, file);
    const { restore: r } = await relaunch();
    const s = await r.restoreStored();
    expect(s.data.elements?.map((e) => e.id)).toEqual(["r1"]);
    expect(s.file).toEqual(file);
    expect(s.autosave).toBe(true);
  });

  test("a drawing set aside because it couldn't be read takes its file link with it", async () => {
    await putRaw("kv", "scene", '{"excalibookFile":{"link":{"uri":"content://docs/plan","name":"plan.excalidraw","place":"Download"}},"elements":7');
    const { restore: r } = await relaunch();
    const s = await r.restoreStored();
    expect(s.kept).toHaveLength(1);
    expect(s.file).toBeNull();
  });

  test("a drawing that isn't one is set aside under its own key before autosave starts", async () => {
    await putRaw("kv", "scene", "{not json");
    const { restore: r } = await relaunch();
    const s = await r.restoreStored();
    expect(s.autosave).toBe(true);
    expect(s.data.elements).toBeUndefined();
    expect(await raw("kv", "scene")).toBeUndefined();
    expect(s.kept).toHaveLength(1);
    expect(await raw("kv", s.kept[0])).toBe("{not json");
  });
});

/** storage.ts with its loadScene failing `times` times (forever when Infinity) as IndexedDB fails. */
function failingReads(storage: Storage, times: number) {
  let left = times;
  return {
    ...storage,
    loadScene: () => (left-- > 0 ? Promise.reject(new DOMException("read failed", "UnknownError")) : storage.loadScene()),
  };
}

const noWait = [0, 0, 0];

describe("a drawing set aside because it couldn't be read", () => {
  test("is offered on every launch while it is kept, not only the first", async () => {
    await putRaw("kv", "scene", "{not json");
    const first = await (await relaunch()).restore.restoreStored();
    const second = await relaunch();
    await second.storage.saveScene(rect("new"), appState(), {});
    const s = await (await relaunch()).restore.restoreStored();
    expect(s.data.elements?.map((e) => e.id)).toEqual(["new"]);
    expect(s.kept).toEqual(first.kept);
    expect(s.kept).toHaveLength(1);
  });
});

describe("a storage error at startup", () => {
  test("that passes on a retry restores the drawing and sets nothing aside", async () => {
    const before = await relaunch();
    await before.storage.saveScene(rect("r1"), appState(), {});
    const { storage, restore: r } = await relaunch();
    const s = await r.restoreStored(failingReads(storage, 1), noWait);
    expect(s.data.elements?.map((e) => e.id)).toEqual(["r1"]);
    expect(s.autosave).toBe(true);
    expect(s.kept).toEqual([]);
    expect(await raw("kv", "scene")).toBeTypeOf("string");
  });

  test("that lasts leaves the drawing where it is and keeps autosave off", async () => {
    const before = await relaunch();
    await before.storage.saveScene(rect("r1"), appState(), {});
    const { storage, restore: r } = await relaunch();
    const s = await r.restoreStored(failingReads(storage, Infinity), noWait);
    expect(s.autosave).toBe(false);
    expect(s.problem).toBe("notKept");
    expect(await raw("kv")).toEqual(["scene", "view"]);
  });
});

describe("a drawing that can't be read or set aside", () => {
  test("keeps autosave off and says changes aren't kept, instead of going quiet", async () => {
    await putRaw("kv", "scene", "{not json");
    const { storage, restore: r } = await relaunch();
    const s = await r.restoreStored({ ...storage, keepUnreadable: () => Promise.reject(new DOMException("full", "QuotaExceededError")) }, noWait);
    expect(s.autosave).toBe(false);
    expect(s.problem).toBe("notKept");
    expect(await raw("kv", "scene")).toBe("{not json");
  });
});
