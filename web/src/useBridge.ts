// SPDX-License-Identifier: MIT
// What the Android shell needs from the page: Back closes what's open first,
// onPause gets one more save (window.excalibookApp), and the window follows
// what the page shows (overlays for Back, the canvas color, the title).
import { useCallback, useEffect, useRef } from "react";
import type { AppState, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import * as excalidrawLib from "@excalidraw/excalidraw";
import { reportColor, reportOverlay } from "./android";
import type { DrawingFile, SaveTarget } from "./drawingFile";
import { closeExcalidrawDialog, excalidrawDialogOpen } from "./overlays";
import { strings } from "./strings";

declare global {
  interface Window {
    /** For the shell (onPause, Back) and, in debug builds, tests over DevTools. */
    excalibookApp?: {
      flush: () => Promise<void>;
      /** Back: closes what's open (the shell calls it while reportOverlay says so). */
      back: () => void;
      /** Debug builds only: Excalidraw's API, its library, the version and the file Ctrl+S writes to, for tools/e2e.py. */
      api?: ExcalidrawImperativeAPI | null;
      file?: () => SaveTarget | null;
      lib?: typeof excalidrawLib;
      version?: string;
    };
  }
}

/** Connects the page to the shell; returns what to call on each scene change. */
export function useBridge(
  api: ExcalidrawImperativeAPI | null,
  flush: () => Promise<void>,
  appOverlay: boolean,
  closeAppOverlay: () => void,
  file: DrawingFile,
) {
  // Back closes a dialog, menu or sidebar before it closes the window. Some of Excalidraw's
  // dialogs live outside the scene's state, so the document is watched for them too.
  const appOpen = useRef(false);
  const sceneOverlay = useRef(false);
  const report = useCallback(() => reportOverlay(appOpen.current || sceneOverlay.current || excalidrawDialogOpen()), []);
  useEffect(() => {
    appOpen.current = appOverlay;
    report();
  }, [appOverlay, report]);
  useEffect(() => {
    const observer = new MutationObserver(report);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [report]);

  useEffect(() => {
    const back = () => {
      if (appOpen.current) {
        closeAppOverlay();
        return;
      }
      if (closeExcalidrawDialog()) return;
      api?.updateScene({
        appState: { openDialog: null, openMenu: null, openPopup: null, openSidebar: null, contextMenu: null, showHyperlinkPopup: false },
      });
    };
    window.excalibookApp = { flush, back };
    if (__XB_DEBUG__) {
      // build.sh refuses a release page that contains this marker.
      console.info("xb-debug-hooks");
      Object.assign(window.excalibookApp, { api, version: __APP_VERSION__, lib: excalidrawLib, file: () => file.saveTarget() });
    }
  }, [api, flush, closeAppOverlay, file]);

  return useCallback((appState: AppState) => {
    sceneOverlay.current = !!(appState.openDialog || appState.openMenu || appState.openPopup || appState.openSidebar
      || appState.contextMenu || appState.showHyperlinkPopup);
    report();
    reportColor(appState.theme === "dark" ? "#121212" : /^#[0-9a-f]{6}$/i.test(appState.viewBackgroundColor) ? appState.viewBackgroundColor : "#ffffff");
    const name = appState.name ?? "";
    const title = name ? strings.windowTitle(name) : strings.appName;
    if (document.title !== title) document.title = title;
  }, [report]);
}
