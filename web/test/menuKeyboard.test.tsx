// SPDX-License-Identifier: MIT
// Excalidraw's menu button gets a name for TalkBack whenever it appears.
import { afterEach, expect, test } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useMenuKeyboard } from "../src/windowHooks";
import { strings } from "../src/strings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function Hooked() {
  useMenuKeyboard();
  return null;
}

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

test("a menu button there at the start, and one added later inside another element, both get a name", async () => {
  const first = document.createElement("button");
  first.className = "main-menu-trigger";
  document.body.append(first);
  const slot = document.createElement("div");
  document.body.append(slot);
  root = createRoot(slot);
  act(() => root!.render(<Hooked />));
  expect(first.getAttribute("aria-label")).toBe(strings.mainMenuLabel);

  const layout = document.createElement("div");
  const later = document.createElement("button");
  later.className = "main-menu-trigger";
  layout.append(later);
  document.body.append(layout);
  await new Promise((r) => setTimeout(r, 0));
  expect(later.getAttribute("aria-label")).toBe(strings.mainMenuLabel);
});
