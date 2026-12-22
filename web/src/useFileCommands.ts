// SPDX-License-Identifier: MIT
// The page's file commands (fileCommands.ts) connected to Excalidraw's component and the shell:
// files arriving from the shell, Ctrl+O, Ctrl+S and Ctrl+Shift+S, dropped files, and the menu's
// Open, Save and Save as. Excalidraw's own loaders and savers are kept out of these paths: they
// replace the canvas without asking and keep their own idea of the drawing's file.
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { CaptureUpdateAction, MIME_TYPES, serializeAsJSON } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import * as android from "./android";
import { fingerprint } from "./clean";
import type { DrawingFile } from "./drawingFile";
import { createFileCommands, type Canvas } from "./fileCommands";
import { insertImage } from "./images";
import { loadFile } from "./loadFile";
import { createCommandQueue } from "./commandQueue";
import { droppedFileToIncoming, fileShortcut, isTextField, pageTakesFiles, pickFileToOpen } from "./openCommands";
import { saveAs as browserSaveAs } from "./saveAs";

/** Excalidraw's component as the commands' canvas. */
function excalidrawCanvas(apiRef: RefObject<ExcalidrawImperativeAPI | null>, toast: (m: string) => void): Canvas {
  const api = () => {
    if (!apiRef.current) throw new Error("the editor isn't up yet");
    return apiRef.current;
  };
  return {
    fingerprint: () => fingerprint(api().getSceneElements()),
    empty: () => api().getSceneElements().length === 0,
    shapes: () => api().getSceneElements().map((e) => e.id),
    name: () => api().getAppState().name ?? "",
    serialize: () => {
      const a = api();
      return new Blob([serializeAsJSON(a.getSceneElements(), a.getAppState(), a.getFiles(), "local")],
        { type: MIME_TYPES.excalidraw });
    },
    setName: (name) => api().updateScene({ appState: { name } }),
    load: (file) => loadFile(file, api().getAppState(), api().getSceneElements()),
    replace: (scene, name) => {
      const a = api();
      const { elements, appState, files } = scene as ExcalidrawInitialDataState & { elements: [] };
      if (files) a.addFiles(Object.values(files));
      // Excalidraw's own file handle stays empty: the drawing's file is drawingFile.ts's alone.
      a.updateScene({ elements, appState: { ...appState, name, fileHandle: null } as never, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      // The undo history starts with this drawing, so an undo can't bring back the one before
      // while the new file's link stays.
      a.history.clear();
      a.scrollToContent(elements, { fitToContent: true, animate: false });
    },
    addLibrary: async (items) => {
      await api().updateLibrary({ libraryItems: items as never, merge: true, openLibraryMenu: true });
    },
    insertImage: (file) => insertImage(api(), file),
    toast,
  };
}

/**
 * Connects the commands once the stored drawing is on the canvas (`ready`): files from the
 * shell, the keyboard shortcuts and drops. Returns the commands for the menu.
 */
export function useFileCommands(
  api: ExcalidrawImperativeAPI | null,
  apiRef: RefObject<ExcalidrawImperativeAPI | null>,
  file: DrawingFile,
  ready: boolean,
  toast: (message: string) => void,
  keep: () => Promise<void>,
) {
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const commands = useMemo(() => createFileCommands({
    canvas: excalidrawCanvas(apiRef, (m) => toastRef.current(m)),
    file,
    shell: android.inApp ? android : null,
    browser: { pickToOpen: pickFileToOpen, saveAs: () => browserSaveAs(apiRef.current) },
    ask: android.ask,
    keep,
  }), [apiRef, file, keep]);

  // One batch at a time, after any batch or command still under way.
  const queue = useMemo(() => createCommandQueue(), []);
  const queued = useMemo(() => {
    const run = queue;
    return {
      receive: (files: android.Incoming[]) => run(() => commands.receive(files)),
      paste: (files: android.Incoming[]) => run(() => commands.receive(files, "paste")),
      open: () => void run(() => commands.open()),
      save: () => void run(() => commands.save()),
      saveAs: () => void run(() => commands.saveAs()),
    };
  }, [commands, queue]);

  useEffect(() => {
    if (!api || !ready) return;
    android.receiveFiles(queued.receive);
    // Listening before Excalidraw does (capture), so its own Open and Save never run.
    const onKey = (e: KeyboardEvent) => {
      const command = fileShortcut(e);
      if (!command) return;
      e.preventDefault();
      e.stopPropagation();
      queued[command]();
    };
    // Every dropped or pasted file is the page's: its bytes decide what it is (fileCommands.ts).
    // Excalidraw keeps drops and pastes that carry no file (text, shapes, library items).
    const take = (e: Event, list: FileList | undefined, how: "receive" | "paste") => {
      const files = [...(list ?? [])];
      if (!pageTakesFiles(files)) return;
      e.preventDefault();
      e.stopPropagation();
      void queued[how](files.map(droppedFileToIncoming));
    };
    const onDrop = (e: DragEvent) => take(e, e.dataTransfer?.files, "receive");
    // A paste into a text field (a link, a text being edited, Mermaid's box) stays in that field.
    const onPaste = (e: ClipboardEvent) => {
      if (!isTextField(e.target)) take(e, e.clipboardData?.files, "paste");
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("drop", onDrop, true);
    window.addEventListener("paste", onPaste, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("drop", onDrop, true);
      window.removeEventListener("paste", onPaste, true);
    };
  }, [api, ready, queued]);

  return { commands, open: queued.open, save: queued.save, saveAs: queued.saveAs };
}
