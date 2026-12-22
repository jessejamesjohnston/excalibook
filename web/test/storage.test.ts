// SPDX-License-Identifier: MIT
// The drawing kept in IndexedDB across a cold start. Each test reloads the
// storage module, as a relaunch does, over the same database.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { restore } from "@excalidraw/excalidraw";
import type { AppState } from "@excalidraw/excalidraw/types";
import { setSystemDark } from "./system";

type Storage = typeof import("../src/storage");

/** A fresh copy of storage.ts, as after the app's process was killed. */
async function relaunch(): Promise<Storage> {
  vi.resetModules();
  return import("../src/storage");
}

function appState(over: Record<string, unknown>): AppState {
  return { ...restore({ appState: over }, null, null).appState, width: 1280, height: 800 } as AppState;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  setSystemDark(false);
});

describe("view after a cold start", () => {
  test("a dark canvas under a dark system reopens dark, at the same zoom and scroll", async () => {
    setSystemDark(true);
    const before = await relaunch();
    await before.saveScene([], appState({ theme: "dark", zoom: { value: 2 }, scrollX: 120, scrollY: -45 }), {});
    const after = await relaunch();
    const scene = await after.loadScene();
    expect(scene?.appState).toMatchObject({ theme: "dark", zoom: { value: 2 }, scrollX: 120, scrollY: -45 });
  });
});

describe("the drawing's name after a cold start", () => {
  test("comes back, so the window title and Save's suggested name stay the file's", async () => {
    const before = await relaunch();
    await before.saveScene([], appState({ name: "plan" }), {});
    const scene = await (await relaunch()).loadScene();
    expect(scene?.appState?.name).toBe("plan");
  });
});

describe("theme after a cold start", () => {
  test("a canvas following a light system reopens dark when the system turned dark meanwhile", async () => {
    const before = await relaunch();
    await before.saveScene([], appState({ theme: "light" }), {});
    setSystemDark(true);
    const scene = await (await relaunch()).loadScene();
    expect(scene?.appState?.theme).toBe("dark");
  });

  test("a canvas switched to dark under a light system stays dark", async () => {
    const before = await relaunch();
    await before.saveScene([], appState({ theme: "dark" }), {});
    const scene = await (await relaunch()).loadScene();
    expect(scene?.appState?.theme).toBe("dark");
  });

  test("a drawing kept without a view (older versions) opens in the system's theme", async () => {
    const before = await relaunch();
    await before.saveScene([], appState({ theme: "light" }), {});
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("excalibook", 1);
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").delete("view");
      tx.oncomplete = resolve;
    });
    db.close();
    setSystemDark(true);
    const scene = await (await relaunch()).loadScene();
    expect(scene?.appState?.theme).toBe("dark");
  });
});

describe("saving the view", () => {
  test("scrolling alone, with the drawing unchanged, is kept", async () => {
    const before = await relaunch();
    await before.saveScene([], appState({ scrollX: 0, scrollY: 0 }), {});
    await before.saveScene([], appState({ scrollX: 300, scrollY: 200 }), {});
    const scene = await (await relaunch()).loadScene();
    expect(scene?.appState).toMatchObject({ scrollX: 300, scrollY: 200 });
  });
});

/** Reads one value straight from the app's database. */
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

const imageFile = (id: string, dataURL = `data:image/png;base64,${id}`) =>
  ({ id, dataURL, mimeType: "image/png", created: 1 }) as never;

function imageElement(id: string, fileId: string, isDeleted = false) {
  return { ...restore({ elements: [{ type: "image", id, x: 0, y: 0, width: 10, height: 10, fileId }] as never }, null, null).elements[0], isDeleted };
}

describe("the drawing and its images", () => {
  test("the first launch has no drawing", async () => {
    expect(await (await relaunch()).loadScene()).toBeNull();
  });

  test("an image the drawing uses comes back with it", async () => {
    const s = await relaunch();
    await s.saveScene([imageElement("img", "f1")] as never, appState({}), { f1: imageFile("f1") });
    const scene = await (await relaunch()).loadScene();
    expect(scene?.elements?.map((e) => e.id)).toEqual(["img"]);
    expect(Object.keys(scene?.files ?? {})).toEqual(["f1"]);
  });

  test("an image is dropped once nothing uses it, and kept while a deleted element might be undone", async () => {
    const s = await relaunch();
    await s.saveScene([imageElement("img", "f1")] as never, appState({}), { f1: imageFile("f1") });
    await s.saveScene([imageElement("img", "f1", true)] as never, appState({}), { f1: imageFile("f1") });
    expect(await raw("files")).toEqual(["f1"]);
    await s.saveScene([], appState({}), { f1: imageFile("f1") });
    expect(await raw("files")).toEqual([]);
  });

  test("an image whose bytes changed is written again", async () => {
    const s = await relaunch();
    await s.saveScene([imageElement("img", "f1")] as never, appState({}), { f1: imageFile("f1", "data:image/png;base64,AAAA") });
    await s.saveScene([imageElement("img", "f1")] as never, appState({}), { f1: imageFile("f1", "data:image/png;base64,BBBB") });
    expect(await raw("files", "f1")).toMatchObject({ dataURL: "data:image/png;base64,BBBB" });
  });

  test("images left behind by older versions are dropped at startup", async () => {
    const s = await relaunch();
    await s.saveScene([imageElement("img", "f1")] as never, appState({}), { f1: imageFile("f1") });
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("excalibook", 1);
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction("files", "readwrite");
      tx.objectStore("files").put(imageFile("orphan"), "orphan");
      tx.oncomplete = resolve;
    });
    db.close();
    const after = await relaunch();
    await after.loadScene();
    await after.dropUnusedImages();
    expect(await raw("files")).toEqual(["f1"]);
  });

  test("saves run in order: the last one wins", async () => {
    const s = await relaunch();
    await Promise.all([1, 2, 3].map((x) => s.saveScene([], appState({ scrollX: x, scrollY: 0 }), {})));
    const scene = await (await relaunch()).loadScene();
    expect(scene?.appState?.scrollX).toBe(3);
  });
});

describe("a drawing that can't be read", () => {
  test("throws instead of opening empty, and is moved aside, not overwritten", async () => {
    const s = await relaunch();
    await s.saveScene([], appState({}), {});
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("excalibook", 1);
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put("{not json", "scene");
      tx.oncomplete = resolve;
    });
    db.close();
    const after = await relaunch();
    await expect(after.loadScene()).rejects.toThrow();
    const key = await after.keepUnreadable();
    expect(key).toMatch(/^scene-unreadable-\d{4}-/);
    expect(await raw("kv", key!)).toBe("{not json");
    expect(await after.loadKept(key!)).toBe("{not json");
    expect(await raw("kv", "scene")).toBeUndefined();
    expect(await after.keepUnreadable()).toBeNull();
  });

  test("is listed until it is saved and forgotten; only kept drawings can be forgotten", async () => {
    const s = await relaunch();
    await s.saveScene([], appState({}), {});
    expect(await s.keptKeys()).toEqual([]);
    const key = (await s.keepUnreadable())!;
    expect(await s.keptKeys()).toEqual([key]);
    await expect(s.forgetKept("scene")).rejects.toThrow();
    await s.forgetKept(key);
    expect(await s.keptKeys()).toEqual([]);
  });

  test("a view that can't be read leaves the drawing readable, in the default view", async () => {
    const s = await relaunch();
    await s.saveScene([], appState({ scrollX: 50, scrollY: 0 }), {});
    const after = await relaunch();
    const real = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = function (this: IDBObjectStore, key: IDBValidKey | IDBKeyRange) {
      if (key === "view") throw new DOMException("read failed", "UnknownError");
      return real.call(this, key);
    };
    try {
      const scene = await after.loadScene();
      expect(scene?.appState?.scrollX).toBe(0);
    } finally {
      IDBObjectStore.prototype.get = real;
    }
  });
});

describe("the images of a drawing set aside", () => {
  test("Save a copy's text carries them, so the file opens with its images", async () => {
    const s = await relaunch();
    await s.saveScene([imageElement("img", "f1")] as never, appState({}), { f1: imageFile("f1") });
    const key = (await s.keepUnreadable())!;
    const copy = JSON.parse((await s.loadKept(key))!);
    expect(copy.elements.map((e: { id: string }) => e.id)).toEqual(["img"]);
    expect(copy.files).toEqual({ f1: imageFile("f1") });
  });

  test("text that isn't JSON comes back as it was stored", async () => {
    const s = await relaunch();
    await s.saveScene([], appState({}), {});
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("excalibook", 1);
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put("{not json", "scene");
      tx.oncomplete = resolve;
    });
    db.close();
    const key = (await s.keepUnreadable())!;
    expect(await s.loadKept(key)).toBe("{not json");
  });

  test("stay while it is kept, even when the new drawing used the same image and let go of it", async () => {
    const s = await relaunch();
    await s.saveScene([imageElement("img", "f1")] as never, appState({}), { f1: imageFile("f1") });
    await s.keepUnreadable();
    const after = await relaunch();
    await after.keptKeys();
    await after.saveScene([imageElement("again", "f1")] as never, appState({}), { f1: imageFile("f1") });
    await after.saveScene([], appState({}), { f1: imageFile("f1") });
    expect(await raw("files")).toEqual(["f1"]);
  });
});

describe("deleting a drawing set aside", () => {
  const tick = () => new Promise((r) => setTimeout(r, 5));

  /** Kept drawing A uses f1 and f2, kept drawing B uses f4, and the canvas uses f1 and f3. */
  async function threeDrawings() {
    const s = await relaunch();
    await s.saveScene([imageElement("a1", "f1"), imageElement("a2", "f2")] as never, appState({}), { f1: imageFile("f1"), f2: imageFile("f2") });
    const a = (await s.keepUnreadable())!;
    await tick();
    await s.saveScene([imageElement("b4", "f4")] as never, appState({}), { f4: imageFile("f4") });
    const b = (await s.keepUnreadable())!;
    await s.saveScene([imageElement("c1", "f1"), imageElement("c3", "f3")] as never, appState({}), { f1: imageFile("f1"), f3: imageFile("f3") });
    return { s, a, b };
  }

  test("removes it and the images only it used; the canvas's and another kept drawing's images stay", async () => {
    const { s, a, b } = await threeDrawings();
    expect(await raw("files")).toEqual(["f1", "f2", "f3", "f4"]);
    await s.deleteKept(a);
    expect(await s.keptKeys()).toEqual([b]);
    expect(await raw("files")).toEqual(["f1", "f3", "f4"]);
    expect(await raw("kv", a)).toBeUndefined();
  });

  test("one that isn't a drawing can't say which images are its own, so none goes while another is kept", async () => {
    const { s, a, b } = await threeDrawings();
    const db = await new Promise<IDBDatabase>((resolve) => {
      const req = indexedDB.open("excalibook", 1);
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise((resolve) => {
      const tx = db.transaction("kv", "readwrite");
      tx.objectStore("kv").put("{not json", b);
      tx.oncomplete = resolve;
    });
    db.close();
    await s.deleteKept(a);
    expect(await raw("files")).toEqual(["f1", "f2", "f3", "f4"]);
    await s.deleteKept(b);
    expect(await s.keptKeys()).toEqual([]);
    expect(await raw("files")).toEqual(["f1", "f3"]);
  });

  test("only drawings set aside can be deleted", async () => {
    const s = await relaunch();
    await s.saveScene([], appState({}), {});
    await expect(s.deleteKept("scene")).rejects.toThrow();
    expect(await raw("kv", "scene")).toBeDefined();
  });
});

describe("the drawing's file record and the library", () => {
  test("the file link lives in the drawing's own record, written in the same save", async () => {
    const s = await relaunch();
    const file = { link: { uri: "content://docs/plan", name: "plan.excalidraw", place: "Download", version: "v1", kept: true }, savedHash: "3:abc" };
    await s.saveScene([], appState({}), {}, file);
    const stored = JSON.parse((await raw("kv", "scene")) as string);
    expect(stored.excalibookFile).toEqual(file);
    expect((await (await relaunch()).loadScene())?.file).toEqual(file);
  });

  test("a record without a well-formed link has none (fail safe)", async () => {
    for (const bad of [{ link: { uri: "file:///sdcard/plan", name: "p", place: "" } }, { link: { uri: 7 } }, "junk"]) {
      const s = await relaunch();
      await s.saveScene([], appState({}), {});
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open("excalibook", 1);
        req.onsuccess = () => resolve(req.result);
      });
      const stored = JSON.parse((await raw("kv", "scene")) as string);
      await new Promise((resolve) => {
        const tx = db.transaction("kv", "readwrite");
        tx.objectStore("kv").put(JSON.stringify({ ...stored, excalibookFile: bad }), "scene");
        tx.oncomplete = resolve;
      });
      db.close();
      expect((await (await relaunch()).loadScene())?.file?.link ?? null).toBeNull();
    }
  });

  test("a record kept before versions were noted keeps its file, with no version", async () => {
    const s = await relaunch();
    const link = { uri: "content://docs/plan", name: "plan.excalidraw", place: "Download" };
    await s.saveScene([], appState({}), {}, { link, savedHash: "3:abc" } as never);
    expect((await (await relaunch()).loadScene())?.file).toEqual({ link: { ...link, version: "", kept: false }, savedHash: "3:abc" });
  });

  test("a copy saved from a drawing set aside carries no link", async () => {
    const s = await relaunch();
    await s.saveScene([imageElement("img", "f1")] as never, appState({}), { f1: imageFile("f1") },
      { link: { uri: "content://docs/plan", name: "plan.excalidraw", place: "Download", version: "v1", kept: true }, savedHash: null });
    const key = (await s.keepUnreadable())!;
    expect(JSON.parse((await s.loadKept(key))!).excalibookFile).toBeUndefined();
  });

  test("library items are kept; one without a status counts as unpublished", async () => {
    const s = await relaunch();
    expect(await s.libraryAdapter.load()).toBeNull();
    const elements = restore({ elements: [{ type: "rectangle", id: "r", x: 0, y: 0, width: 5, height: 5 }] as never }, null, null).elements;
    await s.libraryAdapter.save({
      libraryItems: [{ id: "item", status: "published", created: 1, elements }, { id: "bare", created: 2, elements }] as never,
    });
    const loaded = await (await relaunch()).libraryAdapter.load();
    expect(loaded?.libraryItems.map((i) => [i.id, i.status])).toEqual([["item", "published"], ["bare", "unpublished"]]);
  });
});
