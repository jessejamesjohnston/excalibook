// SPDX-License-Identifier: MIT
// How the canvas is shown, kept beside the drawing so a cold start opens
// where you left off: the theme, the zoom, the scroll position, and the
// drawing's name (the window title, and the name Save suggests).
//
// The format Excalidraw keeps a drawing in leaves these out (the name too:
// a saved file carries it in its file name), so storage.ts keeps them
// separately.
//
// The theme follows the system while it matches the system: a canvas you
// switched to the other theme yourself stays as you set it, also after a
// restart. So what is kept is whether the theme was following the system,
// and a following theme takes the system's theme at the next launch.
import type { AppState, NormalizedZoomValue } from "@excalidraw/excalidraw/types";

type Theme = AppState["theme"];

export type View = {
  theme: Theme;
  /** The theme was the system's when the view was kept. */
  followsSystem: boolean;
  zoom: number;
  scrollX: number;
  scrollY: number;
  /** The drawing's name: its file's name without the extension, or Excalidraw's dated default. */
  name?: string | null;
};

/** The theme the system asks for (prefers-color-scheme). */
export function systemTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

/** The view to keep for this app state. */
export function viewOf(appState: AppState): View {
  return {
    theme: appState.theme,
    followsSystem: appState.theme === systemTheme(),
    zoom: appState.zoom.value,
    scrollX: appState.scrollX,
    scrollY: appState.scrollY,
    name: appState.name,
  };
}

// Excalidraw's own zoom limits.
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 30;

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/**
 * The app state to start with, from a kept view (or none: the first launch,
 * or a drawing kept by a version that didn't keep views). Values that aren't
 * usable numbers are left to Excalidraw's defaults.
 */
export function restoredView(view: Partial<View> | undefined): Partial<AppState> {
  const out: Partial<AppState> = {
    theme: !view?.followsSystem && (view?.theme === "dark" || view?.theme === "light") ? view.theme : systemTheme(),
  };
  if (finite(view?.zoom)) {
    out.zoom = { value: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom)) as NormalizedZoomValue };
  }
  if (finite(view?.scrollX) && finite(view?.scrollY)) {
    out.scrollX = view.scrollX;
    out.scrollY = view.scrollY;
  }
  if (typeof view?.name === "string" && view.name) out.name = view.name;
  return out;
}

/**
 * The theme after the system's theme changed to `now`: it follows only if
 * it was showing the system's previous theme.
 */
export function themeAfterSystemChange(current: Theme, now: Theme): Theme {
  const was = now === "dark" ? "light" : "dark";
  return current === was ? now : current;
}
