// SPDX-License-Identifier: MIT
// What the page keeps on the device for the drawing: the scene and the drawing's file record
// (drawingFile.ts), always taken together at the moment of the write, never pieced together from
// different moments. App.tsx feeds it Excalidraw's changes; the model test
// (test/fileModel.test.ts) drives the same code.
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { Snapshot } from "./autosave";
import type { DrawingFile } from "./drawingFile";

type Elements = readonly OrderedExcalidrawElement[];
/** The scene as it is now: Excalidraw's live state, read at the moment of the write. */
export type ReadScene = () => [Elements, AppState, BinaryFiles] | null;

export type RecordKeeper = {
  /** Excalidraw reported a change to the scene. */
  sceneChanged(elements: Elements, appState: AppState, files: BinaryFiles): void;
  /** Stops following the file record. */
  stop(): void;
};

/** The ids of the shapes not deleted (Excalidraw reports deleted ones too). */
export function liveShapes(elements: Elements): string[] {
  return elements.filter((e) => !e.isDeleted).map((e) => e.id);
}

/**
 * Hands autosave a snapshot that reads the scene and the record together when it is written. The
 * scene is read live (`read`), and its shapes are reported to the record first, so a drawing
 * replaced since Excalidraw's last report is never stored with the file of the one before.
 */
export function createRecordKeeper(file: DrawingFile, schedule: (snapshot: () => Snapshot) => void, read: ReadScene): RecordKeeper {
  let last: [Elements, AppState, BinaryFiles] | null = null;
  const snapshot = (): Snapshot => {
    const scene = read() ?? last;
    if (!scene) throw new Error("no scene to keep yet");
    file.sceneChanged(liveShapes(scene[0]));
    return [scene[0], scene[1], scene[2], file.record()];
  };
  // A change to the record is kept even before Excalidraw's first report (a drawing whose
  // file is found gone at startup counts as unsaved): the snapshot reads the live scene.
  const stop = file.onChange(() => schedule(snapshot));
  return {
    sceneChanged(elements, appState, files) {
      last = [elements, appState, files];
      file.sceneChanged(liveShapes(elements));
      schedule(snapshot);
    },
    stop,
  };
}
