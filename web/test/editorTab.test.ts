// SPDX-License-Identifier: MIT
// Tab in the editor goes round its controls: past the last one, focus would leave the page, and
// the WebView would hold it with nothing drawn (then the container would, with nothing drawn).
import { afterEach, beforeEach, expect, test } from "vitest";
import { wrapTab } from "../src/modal";

let stop: () => void;
let editor: HTMLDivElement;
beforeEach(() => {
  document.body.innerHTML = `
    <div class="excalidraw excalidraw-container" tabindex="0">
      <button id="menu">Menu</button>
      <input id="lock" type="checkbox">
      <input id="selection" type="radio" name="tool" checked>
      <input id="rectangle" type="radio" name="tool">
      <button id="undo" disabled>Undo</button>
      <button id="help">Help</button>
      <input id="file" type="file" style="display: none">
    </div>
    <div id="settings"><button id="back">Back</button></div>`;
  editor = document.querySelector(".excalidraw-container")!;
  stop = wrapTab(() => editor);
});
afterEach(() => {
  stop();
  document.body.replaceChildren();
});

const el = (id: string) => document.getElementById(id)!;
/** Presses Tab where focus is; true when the page took the key (the browser didn't move focus). */
function tab(shift = false): boolean {
  const e = new KeyboardEvent("keydown", { key: "Tab", shiftKey: shift, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e.defaultPrevented;
}

test("Tab from the editor's last control goes to its first, not out of the page", () => {
  el("help").focus();
  expect(tab()).toBe(true);
  expect(document.activeElement).toBe(el("menu"));
});

test("Shift+Tab from the first control, or from the container after a tap, goes to the last", () => {
  el("menu").focus();
  expect(tab(true)).toBe(true);
  expect(document.activeElement).toBe(el("help"));
  editor.focus();
  expect(tab(true)).toBe(true);
  expect(document.activeElement).toBe(el("help"));
});

test("everywhere else the browser moves focus as usual", () => {
  el("lock").focus();
  expect(tab()).toBe(false);
  expect(tab(true)).toBe(false);
  editor.focus();
  expect(tab()).toBe(false); // into the editor: the browser's first stop is the first control
  el("back").focus();
  expect(tab()).toBe(false); // outside the editor (Settings keeps its own Tab)
});

test("an Excalidraw dialog or menu keeps its own Tab, and a key the page already took is left alone", () => {
  const dialog = editor.appendChild(document.createElement("div"));
  dialog.setAttribute("aria-modal", "true");
  const link = dialog.appendChild(document.createElement("a"));
  link.href = "https://example.com";
  link.focus();
  expect(tab()).toBe(false);
  dialog.remove();
  el("help").focus();
  const taken = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
  taken.preventDefault();
  el("help").dispatchEvent(taken);
  expect(document.activeElement).toBe(el("help"));
});

test("stopping it gives Tab back to the browser", () => {
  stop();
  el("help").focus();
  expect(tab()).toBe(false);
  stop = () => {};
});
