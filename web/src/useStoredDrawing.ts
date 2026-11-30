// SPDX-License-Identifier: MIT
// The drawing kept on the device, put back on the canvas at startup
// (restore.ts decides what comes back).
import { useMemo, useState } from "react";
import { restoreStored, type Startup } from "./restore";
import type { FileRecord } from "./drawingFile";

/** "loading" until the stored drawing is on the canvas, then "ready". */
export type Restored = "loading" | "ready";

/**
 * The initial data for Excalidraw (a promise), whether it is on the canvas
 * yet, and what startup has to tell the person: drawings set aside because
 * they couldn't be read, and whether changes are kept at all. Autosave is
 * enabled only when startup allows it.
 */
export function useStoredDrawing(enableAutosave: () => void, restoreFile: (record: FileRecord | null) => void) {
  const [restored, setRestored] = useState<Restored>("loading");
  const [notice, setNotice] = useState<Pick<Startup, "kept" | "problem">>({ kept: [], problem: null });

  const initialData = useMemo(
    () =>
      restoreStored().then((s) => {
        restoreFile(s.file);
        if (s.autosave) enableAutosave();
        setNotice({ kept: s.kept, problem: s.problem });
        setRestored("ready");
        return s.data;
      }),
    [enableAutosave, restoreFile],
  );

  return { initialData, restored, notice };
}
