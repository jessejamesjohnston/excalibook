// SPDX-License-Identifier: MIT
// Reading an arriving file with Excalidraw's own loader: a drawing, a library, or an error. Whether a
// drawing came out of an image is read from what the loader did, never guessed beside it: Ctrl+S
// writes drawing data, so only a file whose own text is the drawing may become its file.
import { MIME_TYPES, loadSceneOrLibraryFromBlob } from "@excalidraw/excalidraw";
import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { AppState } from "@excalidraw/excalidraw/types";
import type { Incoming } from "./android";
import { neutralizeElements, neutralizeLibrary } from "./embedded";
import type { Loaded } from "./fileCommands";

/** Reads a file as Excalidraw does; the canvas's state places the drawing (its scroll and theme). */
export async function loadFile(file: Incoming, appState?: AppState, elements?: readonly ExcalidrawElement[]): Promise<Loaded> {
  const blob = new File([file.blob], file.name, { type: file.mime });
  const loaded = await loadSceneOrLibraryFromBlob(blob, appState ?? null, elements ?? null);
  // Embedded web content never reaches the canvas or the library (embedded.ts).
  if (loaded.type === MIME_TYPES.excalidrawlib) {
    const { items, removed } = neutralizeLibrary(loaded.data.libraryItems ?? []);
    return { kind: "library", items, removed };
  }
  const safe = neutralizeElements(loaded.data.elements);
  return { kind: "scene", scene: { ...loaded.data, elements: safe.elements }, fromImage: await tookFromImage(blob), removed: safe.removed };
}

/**
 * Whether the loader took the drawing out of an image rather than reading the file's own text.
 * Excalidraw decodes a PNG or an SVG container when the blob it reads carries that type (which the
 * File constructor has lower-cased, so IMAGE/SVG+XML counts); and whatever else a loader may detect,
 * a drawing found in a file whose text isn't JSON was taken out of something.
 */
export async function tookFromImage(blob: Blob): Promise<boolean> {
  if (blob.type === MIME_TYPES.png || blob.type === MIME_TYPES.svg) return true;
  try {
    JSON.parse(await blob.text());
    return false;
  } catch {
    return true;
  }
}
