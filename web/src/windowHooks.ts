// SPDX-License-Identifier: MIT
// The page in step with the window and the system: the Settings shortcut,
// the layout after a resize, and the system's dark mode.
import { useEffect, type RefObject } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { isTextField } from "./openCommands";
import { excalidrawDialogOpen } from "./overlays";
import { strings } from "./strings";
import { systemTheme, themeAfterSystemChange } from "./view";

/**
 * Ctrl+comma: Settings, as in every family app (rule 21); typing in a text field keeps the key, and
 * while `blocked` (a modal of the app's own, the startup notice, is up) or one of Excalidraw's
 * dialogs is open (checked at the key press) the key does nothing.
 */
export function useSettingsShortcut(open: () => void, blocked: boolean) {
  useEffect(() => {
    if (blocked) return;
    const onKey = (e: KeyboardEvent) => {
      // `code` can be empty in WebView, so the key too.
      if (!e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || (e.code !== "Comma" && e.key !== ",")) return;
      if (isTextField(e.target) || excalidrawDialogOpen()) return;
      e.preventDefault();
      e.stopPropagation();
      open();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, blocked]);
}

/**
 * Excalidraw picks its compact or full layout as the window is resized,
 * but in 0.18.1 shows the choice only at its next render, so a window made
 * narrow kept the full toolbar running off its edge (and a widened one the
 * compact layout). Render once more after each resize.
 */
export function useRelayoutOnResize(api: ExcalidrawImperativeAPI | null) {
  useEffect(() => {
    const container = document.querySelector(".excalidraw-container");
    if (!api || !container) return;
    let timer: number | undefined;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => api.updateScene({ appState: {} }));
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [api]);
}

/** Dark mode follows the system while the canvas's theme matches it (view.ts). */
export function useSystemTheme(apiRef: RefObject<ExcalidrawImperativeAPI | null>) {
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      const a = apiRef.current;
      if (!a) return;
      const theme = themeAfterSystemChange(a.getAppState().theme, systemTheme());
      if (theme !== a.getAppState().theme) a.updateScene({ appState: { theme } });
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [apiRef]);
}

/**
 * Excalidraw's menu, by keyboard: its button gets a name for TalkBack (it
 * has none), and while the menu is open, Down and Up move through its items
 * (Excalidraw moves focus only with Tab). The button is re-created when the
 * layout changes, so it is named whenever it appears.
 */
export function useMenuKeyboard() {
  useEffect(() => {
    const label = (b: Element) => {
      if (!b.getAttribute("aria-label")) b.setAttribute("aria-label", strings.mainMenuLabel);
    };
    const name = (root: ParentNode) => {
      if (root instanceof Element && root.matches(".main-menu-trigger")) label(root);
      for (const b of root.querySelectorAll(".main-menu-trigger")) label(b);
    };
    name(document);
    // Only what was added is looked at: Excalidraw changes the DOM on every
    // pointer move, and nearly none of it is the menu button.
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const n of m.addedNodes) {
          if (n instanceof Element) name(n);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const menu = document.querySelector(".main-menu .dropdown-menu, .dropdown-menu");
      if (!menu) return;
      const items = [...menu.querySelectorAll<HTMLElement>(".dropdown-menu-item, .dropdown-menu-item-base button")]
        .filter((el) => !(el as HTMLButtonElement).disabled && el.offsetParent !== null);
      if (!items.length) return;
      const at = items.indexOf(document.activeElement as HTMLElement);
      const onTrigger = (document.activeElement as HTMLElement | null)?.classList.contains("main-menu-trigger");
      if (at < 0 && !onTrigger) return;
      e.preventDefault();
      e.stopPropagation();
      const next = at < 0 ? (e.key === "ArrowDown" ? 0 : items.length - 1)
        : (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next].focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);
}
