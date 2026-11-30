// SPDX-License-Identifier: MIT
// Every way a drawing arrives goes through the page's own open path, which asks before
// replacing a canvas with changes not saved to a file: Ctrl+O, and every dropped or pasted file,
// are taken from Excalidraw (whose own handlers replace the canvas without asking).
import { describe, expect, test } from "vitest";
import { droppedFileToIncoming, pageTakesFiles, fileShortcut, isOpenShortcut } from "../src/openCommands";

const key = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);
const file = (name: string, type = "") => new File(["x"], name, { type });

describe("Ctrl+O", () => {
  test.each([
    [{ ctrlKey: true, key: "o", code: "KeyO" }, true],
    [{ ctrlKey: true, key: "O", code: "" }, true],
    [{ metaKey: true, key: "o", code: "KeyO" }, true],
    [{ ctrlKey: true, shiftKey: true, key: "O", code: "KeyO" }, false],
    [{ ctrlKey: true, altKey: true, key: "o", code: "KeyO" }, false],
    [{ key: "o", code: "KeyO" }, false],
    [{ ctrlKey: true, key: "s", code: "KeyS" }, false],
  ])("%j opens through the page: %s", (init, opens) => {
    expect(isOpenShortcut(key(init))).toBe(opens);
  });
});

describe("Ctrl+S and Ctrl+Shift+S", () => {
  test.each([
    [{ ctrlKey: true, key: "s", code: "KeyS" }, "save"],
    [{ ctrlKey: true, shiftKey: true, key: "S", code: "KeyS" }, "saveAs"],
    [{ ctrlKey: true, key: "s", code: "" }, "save"],
    [{ ctrlKey: true, altKey: true, key: "s", code: "KeyS" }, null],
    [{ key: "s", code: "KeyS" }, null],
  ])("%j is %s", (init, command) => {
    expect(fileShortcut(key(init))).toBe(command);
  });
});

describe("dropping or pasting files", () => {
  test("the page takes every file, whatever its name or type: what it is, its bytes decide", () => {
    for (const f of [file("plan.excalidraw"), file("pic.jpg", "image/jpeg"), file("photo.png", "image/png"),
      file("anim.gif", "image/gif"), file("notes.txt", "text/plain"), file("noname")]) {
      expect(pageTakesFiles([f])).toBe(true);
    }
  });

  test("a drop or paste with no file (text, shapes, library items) stays with Excalidraw", () => {
    expect(pageTakesFiles([])).toBe(false);
  });
});

describe("a dropped file", () => {
  test("arrives with no token, so it is never linked", () => {
    const f = file("plan.excalidraw", "application/json");
    expect(droppedFileToIncoming(f)).toEqual({ name: "plan.excalidraw", mime: "application/json", blob: f, token: "" });
  });
});
