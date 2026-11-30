// SPDX-License-Identifier: MIT
// Keeping the drawing on the device as it changes: when to save, and what
// happens when a save fails. storage.ts does the writing; useAutosave.ts
// connects this to the page.
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { FileRecord } from "./drawingFile";

/** Milliseconds from the last change to its save. */
export const SAVE_DELAY = 300;
/** Milliseconds from a failed save to the next try. */
export const RETRY_DELAY = 5000;

/** The drawing as Excalidraw reports it on a change, with its file record (drawingFile.ts). */
export type Snapshot = [readonly OrderedExcalidrawElement[], AppState, BinaryFiles, (FileRecord | null)?];

export type Autosave = {
  /**
   * A change: saved SAVE_DELAY ms later unless another change comes first. A function is called
   * at the moment of the write, so what is written is the state then, taken in one piece.
   */
  schedule: (snapshot: Snapshot | (() => Snapshot)) => void;
  /** Saves the latest change now; resolves when the save in progress ends. */
  flush: () => Promise<void>;
  /** Starts saving. Until then changes are held, never written. */
  enable: () => void;
};

/**
 * Saves the drawing SAVE_DELAY ms after each change. Nothing is saved until
 * `enable()` (called once the stored drawing is back, so it can't be saved
 * over). A failed save keeps its snapshot, unless a newer one came meanwhile,
 * and tries again every RETRY_DELAY ms; `onFailure` hears only the first
 * failure of a run of them.
 */
export function createAutosave(save: (...snapshot: Snapshot) => Promise<void>, onFailure: (e: unknown) => void): Autosave {
  let pending: Snapshot | (() => Snapshot) | null = null;
  let timer: number | undefined;
  let inflight: Promise<void> = Promise.resolve();
  let enabled = false;
  let failing = false;

  const flush = (): Promise<void> => {
    window.clearTimeout(timer);
    const p = pending;
    if (!enabled || !p) return inflight;
    let snapshot: Snapshot;
    try {
      snapshot = typeof p === "function" ? p() : p;
    } catch (e) {
      console.error("autosave had nothing to save", e);
      return inflight;
    }
    pending = null;
    const run = save(...snapshot).then(
      () => {
        failing = false;
      },
      (e) => {
        console.error("autosave failed", e);
        if (!pending) pending = p;
        if (!failing) onFailure(e);
        failing = true;
        timer = window.setTimeout(() => void flush(), RETRY_DELAY);
      },
    );
    inflight = run;
    return run;
  };
  const schedule = (snapshot: Snapshot | (() => Snapshot)) => {
    pending = snapshot;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void flush(), SAVE_DELAY);
  };
  const enable = () => {
    enabled = true;
  };
  return { schedule, flush, enable };
}
