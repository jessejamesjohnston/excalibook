// SPDX-License-Identifier: MIT
import { expect, test } from "vitest";
import { baseName } from "../src/names";

test.each([
  ["plan.excalidraw", "plan"],
  ["plan.EXCALIDRAW", "plan"],
  ["plan.json", "plan"],
  ["plan.excalidraw.png", "plan"],
  ["plan.excalidraw.svg", "plan"],
  ["photo.png", "photo"],
  ["plan.v2.excalidraw", "plan.v2"],
  ["notes.txt", "notes"],
  ["photo.jpg", "photo"],
  ["plan.excalidraw.jpg", "plan"],
  ["Version 1.5", "Version 1.5"],
  ["plan", "plan"],
  ["", ""],
  ["excalidraw", "excalidraw"],
])("the drawing in %j is called %j", (file, name) => {
  expect(baseName(file)).toBe(name);
});
