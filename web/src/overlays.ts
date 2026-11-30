// SPDX-License-Identifier: MIT
// Excalidraw's own dialogs (Help, Export, the library's and Clear canvas's questions...) render as
// its Modal component. Some of them, like Clear canvas's confirmation, live outside the scene's
// state, so the page finds them in the document. Back closes them first, the way Escape does.

/** What every dialog Excalidraw renders carries. */
const DIALOG = ".Modal";

/** Whether Excalidraw shows a dialog now. */
export function excalidrawDialogOpen(doc: Document = document): boolean {
  return doc.querySelector(DIALOG) !== null;
}

/**
 * Closes Excalidraw's open dialog as Escape would: the key goes to where the keyboard is inside
 * the dialog, or to the dialog itself. Returns whether there was a dialog.
 */
export function closeExcalidrawDialog(doc: Document = document): boolean {
  const dialog = doc.querySelector<HTMLElement>(DIALOG);
  if (!dialog) return false;
  const active = doc.activeElement;
  const target = active && dialog.contains(active) ? active : dialog;
  target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
  return true;
}
