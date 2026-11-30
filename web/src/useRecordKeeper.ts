// SPDX-License-Identifier: MIT
// The record keeper (recordKeeper.ts) for the page: reads Excalidraw's live scene when autosave
// writes, and hears every change Excalidraw reports. App.tsx calls the returned function from
// Excalidraw's onChange.
import { useCallback, useEffect, useMemo, type RefObject } from "react";
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { Snapshot } from "./autosave";
import type { DrawingFile } from "./drawingFile";
import { createRecordKeeper } from "./recordKeeper";

/** Returns what Excalidraw's onChange calls with each change. */
export function useRecordKeeper(
  file: DrawingFile,
  schedule: (snapshot: () => Snapshot) => void,
  apiRef: RefObject<ExcalidrawImperativeAPI | null>,
) {
  const keeper = useMemo(() => createRecordKeeper(file, schedule, () => {
    const a = apiRef.current;
    return a ? [a.getSceneElementsIncludingDeleted(), a.getAppState(), a.getFiles()] : null;
  }), [file, schedule, apiRef]);
  useEffect(() => () => keeper.stop(), [keeper]);
  return useCallback(
    (elements: readonly OrderedExcalidrawElement[], appState: AppState, files: BinaryFiles) =>
      keeper.sceneChanged(elements, appState, files),
    [keeper],
  );
}
