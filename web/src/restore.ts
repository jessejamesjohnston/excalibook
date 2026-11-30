// SPDX-License-Identifier: MIT
// Startup: the drawing kept on the device, read back for the canvas.
// useStoredDrawing.ts connects this to the page.
//
// The rule: nothing is saved over a stored drawing the app couldn't read.
// A drawing that was read and isn't one is set aside under its own key; a
// read that fails is retried, and if it keeps failing, autosave stays off
// for the session so the drawing stays where it is.
import type { ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import * as storage from "./storage";
import { restoredView } from "./view";
import { announceRemoved, neutralizeElements } from "./embedded";
import type { FileRecord } from "./drawingFile";

/** What startup needs from storage.ts (tests pass one that fails on cue). */
export type StoredDrawing = Pick<
  typeof storage,
  "loadScene" | "keepUnreadable" | "keptKeys" | "dropUnusedImages"
>;

/** What startup found. */
export type Startup = {
  /** The canvas to start with. */
  data: ExcalidrawInitialDataState;
  /** What the drawing's own record says about its file (drawingFile.ts); null with no drawing. */
  file: FileRecord | null;
  /** Whether autosave may start. */
  autosave: boolean;
  /** The keys of drawings set aside because they couldn't be read, oldest first. */
  kept: string[];
  /** "notKept": storage can't be used, so changes this session aren't kept. */
  problem: "notKept" | null;
};

/** Milliseconds to wait before each new try of a failed read: about 1.5 s in all. */
export const RETRY_DELAYS = [100, 400, 1000];

const blank = (): ExcalidrawInitialDataState => ({ appState: restoredView(undefined) });

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isUnreadable = (e: unknown) => (e as Error)?.name === "UnreadableDrawing";

/** loadScene, tried again after each delay while storage fails; an unreadable drawing is not retried. */
async function loadWithRetries(store: StoredDrawing, delays: number[]) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await store.loadScene();
    } catch (e) {
      if (isUnreadable(e) || attempt >= delays.length) throw e;
      console.error("couldn't read the stored drawing, trying again", e);
      await wait(delays[attempt]);
    }
  }
}

const notKept = (): Startup => ({ data: blank(), file: null, autosave: false, kept: [], problem: "notKept" });

/** Reads the stored drawing for the canvas; see the rule at the top. */
export async function restoreStored(store: StoredDrawing = storage, delays = RETRY_DELAYS): Promise<Startup> {
  let scene: storage.StoredScene | null = null;
  try {
    scene = await loadWithRetries(store, delays);
  } catch (e) {
    console.error("couldn't restore the drawing", e);
    if (!isUnreadable(e)) return notKept();
    try {
      await store.keepUnreadable();
    } catch (e2) {
      console.error("couldn't set the unreadable drawing aside", e2);
      return notKept();
    }
  }
  const kept = await store.keptKeys().catch(() => null);
  if (kept && !kept.length) void store.dropUnusedImages().catch(() => {});
  if (scene) {
    // Embedded web content never reaches the canvas, whenever it was stored (embedded.ts).
    const { elements, removed } = neutralizeElements(scene.elements as never);
    if (removed) scene = { ...scene, elements: elements as never };
    announceRemoved(removed);
  }
  return { data: scene ?? blank(), file: scene?.file ?? null, autosave: true, kept: kept ?? [], problem: null };
}
