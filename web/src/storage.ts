// SPDX-License-Identifier: MIT
// The drawing on the canvas, its images and the library, kept in the app's
// IndexedDB so closing Excalibook (or Android stopping it) never loses work.
// Saving to a file is separate: that's the Save and Export commands. How
// the canvas was shown (theme, zoom, scroll: view.ts) is kept with it.
//
// Every save of the drawing is one transaction over the scene and its images,
// so a restart sees the old drawing or the new one, never a scene whose images
// didn't make it. Saves run one at a time, in order.
import { announceRemoved, neutralizeLibrary } from "./embedded";
import {
  restore,
  restoreLibraryItems,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import type {
  AppState,
  BinaryFileData,
  BinaryFiles,
  ExcalidrawInitialDataState,
  LibraryItems,
} from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { restoredView, viewOf, type View } from "./view";
import type { FileRecord } from "./drawingFile";

/**
 * The stored drawing's record holds its file link too (drawingFile.ts): the same JSON text, under
 * this one extra field, written in the same transaction, so a drawing and its link can never
 * part. Excalidraw ignores the field; copies saved to files leave it out.
 */
const FILE_FIELD = "excalibookFile";

/** The drawing as startup puts it back, with what its record says about its file. */
export type StoredScene = ExcalidrawInitialDataState & { file: FileRecord | null };

/** A record's file part, when it is well formed; anything else is no link (fail safe). */
function fileRecordOf(value: unknown): FileRecord | null {
  if (!value || typeof value !== "object") return null;
  const { link, savedHash } = value as { link?: unknown; savedHash?: unknown };
  const hash = typeof savedHash === "string" ? savedHash : null;
  const l = link as { uri?: unknown; name?: unknown; place?: unknown; version?: unknown; kept?: unknown } | null | undefined;
  const wellFormed = l && typeof l.uri === "string" && l.uri.startsWith("content:") && typeof l.name === "string"
    && typeof l.place === "string";
  // A record without a version is one an earlier version of Excalibook kept: the link stands, and
  // the first save back asks, since nobody knows whether the file changed (fileCommands.ts).
  const version = typeof l?.version === "string" ? l.version : "";
  return {
    link: wellFormed ? { uri: l.uri as string, name: l.name as string, place: l.place as string, version, kept: l.kept === true } : null,
    savedHash: hash,
  };
}

const DB_NAME = "excalibook";
const KV = "kv";
const FILES = "files";

let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(KV);
        req.result.createObjectStore(FILES);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((e) => {
      dbPromise = null; // the next save tries to open it again
      throw e;
    });
  }
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = tx.onerror = () => reject(tx.error ?? new DOMException("transaction aborted", "AbortError"));
  });
}

async function get<T>(store: string, key: string): Promise<T | undefined> {
  const tx = (await db()).transaction(store, "readonly");
  const req = tx.objectStore(store).get(key);
  await done(tx);
  return req.result as T | undefined;
}

async function put(store: string, key: string, value: unknown): Promise<void> {
  const tx = (await db()).transaction(store, "readwrite");
  tx.objectStore(store).put(value, key);
  await done(tx);
}

const imageIds = (elements: readonly { type: string; isDeleted?: boolean; fileId?: string | null }[]) =>
  new Set(elements.filter((e) => e.type === "image" && e.fileId).map((e) => e.fileId as string));

/** The stored drawing was read, and it is not a drawing. */
export class UnreadableDrawing extends Error {
  override name = "UnreadableDrawing";
}

/** The prefix of the keys drawings that couldn't be read are kept under. */
const KEPT_PREFIX = "scene-unreadable-";

/**
 * The drawing as it was when the app last saved it, or null the first time.
 * Throws UnreadableDrawing if the stored text isn't a drawing: the caller
 * must then keep it (see keepUnreadable) rather than save over it. Any other
 * error means storage couldn't be read, and says nothing about the drawing.
 */
export async function loadScene(): Promise<StoredScene | null> {
  const json = await get<string>(KV, "scene");
  if (!json) return null;
  let data;
  let restored;
  try {
    data = JSON.parse(json);
    restored = restore(data, null, null, { repairBindings: true });
  } catch (e) {
    throw new UnreadableDrawing(`the stored drawing isn't one (${(e as Error)?.name})`);
  }
  // The view is the viewer's, not the drawing's: without it, the defaults.
  const view = await get<View>(KV, "view").catch(() => undefined);
  // Only the images the drawing uses (deleted elements included, for undo).
  const files: BinaryFiles = {};
  const tx = (await db()).transaction(FILES, "readonly");
  const store = tx.objectStore(FILES);
  const reqs = [...imageIds(data.elements ?? [])].map((id) => store.get(id));
  await done(tx);
  for (const r of reqs) {
    const f = r.result as BinaryFileData | undefined;
    if (f) files[f.id] = f;
  }
  lastJson = json;
  lastView = view ? JSON.stringify(view) : "";
  for (const f of Object.values(files)) saved.set(f.id, f.dataURL);
  return { ...restored, appState: { ...restored.appState, ...restoredView(view) }, files, file: fileRecordOf(data[FILE_FIELD]) };
}

/**
 * Moves a saved drawing that couldn't be restored out of the way, under a
 * dated key, so the new drawing's saves don't overwrite it. Returns the key.
 */
export async function keepUnreadable(): Promise<string | null> {
  const json = await get<string>(KV, "scene");
  if (!json) return null;
  const key = `${KEPT_PREFIX}${new Date().toISOString()}`;
  const tx = (await db()).transaction(KV, "readwrite");
  tx.objectStore(KV).put(json, key);
  tx.objectStore(KV).delete("scene");
  await done(tx);
  imagesHeld = true;
  return key;
}

/**
 * While a drawing is set aside, no image is deleted: it may be one of its
 * images, and a drawing that can't be parsed can't say which.
 */
let imagesHeld = false;

/** The keys of the drawings keepUnreadable set aside, oldest first. */
export async function keptKeys(): Promise<string[]> {
  const tx = (await db()).transaction(KV, "readonly");
  const req = tx.objectStore(KV).getAllKeys();
  await done(tx);
  const keys = req.result.map(String).filter((k) => k.startsWith(KEPT_PREFIX)).sort();
  imagesHeld = keys.length > 0;
  return keys;
}

/**
 * A drawing kept as it was stored (an unreadable one set aside by
 * keepUnreadable, or the scene itself), as the text of a .excalidraw file:
 * with the images it uses when its text is JSON, else exactly as stored.
 */
export async function loadKept(key: string): Promise<string | undefined> {
  const text = await get<string>(KV, key);
  if (text === undefined) return undefined;
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return text;
  }
  if (!data || typeof data !== "object" || !Array.isArray(data.elements)) return text;
  delete data[FILE_FIELD]; // a copy is a file of its own, linked to nothing
  const tx = (await db()).transaction(FILES, "readonly");
  const store = tx.objectStore(FILES);
  const reqs = [...imageIds(data.elements)].map((id) => store.get(id));
  await done(tx);
  const files: BinaryFiles = {};
  for (const r of reqs) {
    const f = r.result as BinaryFileData | undefined;
    if (f) files[f.id] = f;
  }
  return JSON.stringify({ ...data, files: { ...data.files, ...files } });
}

/** Deletes a drawing keepUnreadable set aside (once it is saved to a file). */
export async function forgetKept(key: string): Promise<void> {
  if (!key.startsWith(KEPT_PREFIX)) throw new Error("not a kept drawing");
  const tx = (await db()).transaction(KV, "readwrite");
  tx.objectStore(KV).delete(key);
  await done(tx);
}

/** The images a stored drawing's text names, or null when the text isn't a drawing (it can't say). */
function imagesNamed(text: string | undefined): Set<string> | null {
  if (text === undefined) return new Set();
  try {
    const data = JSON.parse(text);
    return data && Array.isArray(data.elements) ? imageIds(data.elements) : null;
  } catch {
    return null;
  }
}

/**
 * Deletes a drawing keepUnreadable set aside, and the images only it used, in one transaction.
 * An image the canvas's drawing or another kept drawing uses stays. When a drawing involved
 * can't be read, it can't say which images are its own: then the images stay while any kept
 * drawing does, and once none is left only the canvas's images stay.
 */
export async function deleteKept(key: string): Promise<void> {
  if (!key.startsWith(KEPT_PREFIX)) throw new Error("not a kept drawing");
  const others = (await keptKeys()).filter((k) => k !== key);
  const texts = new Map<string, string | undefined>();
  for (const k of [key, "scene", ...others]) texts.set(k, await get<string>(KV, k));
  const own = imagesNamed(texts.get(key));
  const inUse = new Set<string>();
  let unknown = false;
  for (const k of ["scene", ...others]) {
    const named = imagesNamed(texts.get(k));
    if (named) for (const id of named) inUse.add(id);
    else unknown = true;
  }
  const tx = (await db()).transaction([KV, FILES], "readwrite");
  tx.objectStore(KV).delete(key);
  if (!unknown) {
    const store = tx.objectStore(FILES);
    if (own) {
      for (const id of own) if (!inUse.has(id)) store.delete(id);
    } else if (!others.length) {
      const req = store.getAllKeys();
      req.onsuccess = () => {
        for (const id of req.result) if (!inUse.has(String(id))) store.delete(id);
      };
    }
  }
  await done(tx);
  imagesHeld = others.length > 0;
}

/** The last committed scene JSON and view and, per image, the bytes committed for it. */
let lastJson = "";
let lastView = "";
const saved = new Map<string, string>();
let chain: Promise<void> = Promise.resolve();

/**
 * Saves the drawing and the images it uses in one transaction, and drops
 * images nothing uses any more. Queued behind any save still running.
 */
export function saveScene(
  elements: readonly OrderedExcalidrawElement[],
  appState: AppState,
  files: BinaryFiles,
  file: FileRecord | null = null,
): Promise<void> {
  const run = chain.then(() => commit(elements, appState, files, file));
  chain = run.catch(() => {});
  return run;
}

async function commit(elements: readonly OrderedExcalidrawElement[], appState: AppState, files: BinaryFiles,
  file: FileRecord | null) {
  const scene = JSON.parse(serializeAsJSON(elements, appState, {}, "local"));
  if (file && (file.link || file.savedHash)) scene[FILE_FIELD] = file;
  const json = JSON.stringify(scene);
  const view = viewOf(appState);
  const viewJson = JSON.stringify(view);
  const used = imageIds(elements);
  const toPut = [...used].filter((id) => files[id] && saved.get(id) !== files[id].dataURL);
  const toDrop = imagesHeld ? [] : [...saved.keys()].filter((id) => !used.has(id));
  if (json === lastJson && viewJson === lastView && !toPut.length && !toDrop.length) return;
  const tx = (await db()).transaction([KV, FILES], "readwrite");
  if (json !== lastJson) tx.objectStore(KV).put(json, "scene");
  if (viewJson !== lastView) tx.objectStore(KV).put(view, "view");
  for (const id of toPut) tx.objectStore(FILES).put(files[id], id);
  for (const id of toDrop) tx.objectStore(FILES).delete(id);
  await done(tx);
  lastJson = json;
  lastView = viewJson;
  for (const id of toPut) saved.set(id, files[id].dataURL);
  for (const id of toDrop) saved.delete(id);
}

/**
 * Images nothing uses (left by app versions that didn't clean up, or by a
 * drawing set aside and since saved): dropped once at startup.
 */
export async function dropUnusedImages(): Promise<void> {
  if (imagesHeld) return;
  const keep = new Set(saved.keys());
  const tx = (await db()).transaction(FILES, "readwrite");
  const req = tx.objectStore(FILES).getAllKeys();
  req.onsuccess = () => {
    for (const k of req.result) if (!keep.has(String(k))) tx.objectStore(FILES).delete(k);
  };
  await done(tx);
}

/** Excalidraw's library (the sidebar of reusable shapes). */
export const libraryAdapter = {
  async load(): Promise<{ libraryItems: LibraryItems } | null> {
    const items = await get<LibraryItems>(KV, "library");
    if (!items) return null;
    // Embedded web content never reaches the library, whenever it was stored (embedded.ts).
    const { items: safe, removed } = neutralizeLibrary(restoreLibraryItems(items, "unpublished") as never);
    announceRemoved(removed);
    return { libraryItems: safe as unknown as LibraryItems };
  },
  async save({ libraryItems }: { libraryItems: LibraryItems }): Promise<void> {
    await put(KV, "library", libraryItems);
  },
};
