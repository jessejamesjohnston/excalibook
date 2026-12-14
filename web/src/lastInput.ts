// SPDX-License-Identifier: MIT
// Whether the person's last input was a key or a pointer (touch, mouse or pen): the page's version
// of the input mode Android keeps for a window. Focus that moves on its own after an answer (the
// updates row) moves only for keyboard use, as in the Android apps; after a tap it stays put.
// Keys pressed in Android's own dialogs never reach the page, so an answer given there counts as
// the input that opened the dialog.
let keyboard = false;
document.addEventListener("keydown", () => { keyboard = true; }, true);
document.addEventListener("pointerdown", () => { keyboard = false; }, true);

/** Whether the last key or pointer press the page saw was a key. */
export function lastInputWasKeyboard(): boolean {
  return keyboard;
}
