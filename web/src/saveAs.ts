// SPDX-License-Identifier: MIT
import { MIME_TYPES, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { duringSaveAs, wasReported } from "./clean";
import { baseName } from "./names";
import { strings } from "./strings";

/**
 * Save as: the save picker (starting in Download, the name filled in), then
 * the drawing linked to the new file so Ctrl+S saves there. Excalidraw has
 * this action, but in 0.18.1 neither its menu (a dialog with one button left)
 * nor its Ctrl+Shift+S (the key test misses the shifted "S") reaches it.
 * Called from a click or key press: the picker needs that user activation,
 * so it is opened before anything is awaited.
 */
export async function saveAs(api: ExcalidrawImperativeAPI | null) {
  if (!api) return;
  const appState = api.getAppState();
  const name = appState.name || strings.untitled;
  const json = serializeAsJSON(api.getSceneElements(), appState, api.getFiles(), "local");
  const blob = new Blob([json], { type: MIME_TYPES.excalidraw });
  try {
    const handle = await (window as unknown as {
      showSaveFilePicker(o: object): Promise<FileSystemFileHandle>;
    }).showSaveFilePicker({
      suggestedName: `${name}.excalidraw`,
      types: [{ description: strings.excalidrawFileType, accept: { [MIME_TYPES.excalidraw]: [".excalidraw"] } }],
    });
    await duringSaveAs(async () => {
      const writable = await handle.createWritable();
      await blob.stream().pipeTo(writable as unknown as WritableStream);
    });
    api.updateScene({ appState: { fileHandle: handle, name: baseName(handle.name) } });
    api.setToast({ message: strings.savedTo(handle.name), duration: 3000 });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return; // the picker was canceled
    console.error("save as failed", e);
    if (!wasReported(e)) api.setToast({ message: strings.saveFailed, closable: true, duration: 8000 });
  }
}
