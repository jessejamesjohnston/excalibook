// SPDX-License-Identifier: MIT
// Which key presses and drops are the page's file commands (fileCommands.ts) rather than
// Excalidraw's, whose loaders replace the canvas without asking; and the browser's Open dialog
// for the page outside the app.
import { MIME_TYPES } from "@excalidraw/excalidraw";
import type { Incoming } from "./android";
import { strings } from "./strings";

/** Whether a key press is Open (Ctrl+O, or Cmd+O on a Mac keyboard). `code` can be empty in WebView. */
export function isOpenShortcut(e: KeyboardEvent): boolean {
  return fileShortcut(e) === "open";
}

/** The file command a key press is: Ctrl+O Open, Ctrl+S Save, Ctrl+Shift+S Save as (Cmd on a Mac keyboard). */
export function fileShortcut(e: KeyboardEvent): "open" | "save" | "saveAs" | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  const is = (letter: string) => e.code === `Key${letter.toUpperCase()}` || e.key.toLowerCase() === letter;
  if (is("o")) return e.shiftKey ? null : "open";
  if (is("s")) return e.shiftKey ? "saveAs" : "save";
  return null;
}

/**
 * Whether the page takes a drop or paste: whenever it carries a file. What each file is, its bytes
 * decide (fileCommands.ts), never its name: a PNG with a drawing inside can be called photo.jpg.
 */
export function pageTakesFiles(files: readonly File[]): boolean {
  return files.length > 0;
}

/** Whether a paste lands in a field that takes text: an input, a text area, or an editable element. */
export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
    || target.isContentEditable || target.closest('[contenteditable]:not([contenteditable="false"])') !== null;
}

/** A dropped (or browser-opened) file, as the commands take it: no token, so never linked. */
export function droppedFileToIncoming(file: File): Incoming {
  return { name: file.name, mime: file.type, blob: file, token: "" };
}

/**
 * Outside the app (a browser): the browser's Open dialog for drawings, libraries and exports that
 * may hold a drawing. Called from a click or key press, which the dialog needs. Resolves with
 * nothing when it is canceled. A file opened this way is never linked: Ctrl+S asks.
 */
export async function pickFileToOpen(): Promise<Incoming | null> {
  try {
    const [handle] = await (window as unknown as {
      showOpenFilePicker(o: object): Promise<FileSystemFileHandle[]>;
    }).showOpenFilePicker({
      multiple: false,
      types: [{
        description: strings.excalidrawFileType,
        accept: {
          [MIME_TYPES.excalidraw]: [".excalidraw"],
          [MIME_TYPES.excalidrawlib]: [".excalidrawlib"],
          "application/json": [".json"],
          "image/png": [".png"],
          "image/svg+xml": [".svg"],
        },
      }],
    });
    return droppedFileToIncoming(await handle.getFile());
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return null;
    throw e;
  }
}
