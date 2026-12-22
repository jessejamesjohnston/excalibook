// SPDX-License-Identifier: MIT
// Excalibook: Excalidraw's editor, offline, as a Googlebook app. App puts
// Excalidraw on the page and connects the parts around it.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CaptureUpdateAction, Excalidraw, useHandleLibrary } from "@excalidraw/excalidraw";
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { libraryAdapter } from "./storage";
import { watchSaves, type SaveFailure } from "./clean";
import { saveFailedMessage, startupNotice } from "./messages";
import { useAutosave } from "./useAutosave";
import { useRecordKeeper } from "./useRecordKeeper";
import { DrawingFile, type FileRecord } from "./drawingFile";
import { useStoredDrawing } from "./useStoredDrawing";
import { useFileCommands } from "./useFileCommands";
import { useBridge } from "./useBridge";
import { useLinks } from "./useLinks";
import { announceRemoved, framesIn, neutralizeElements, onAnnounce, pasteWithoutFrames } from "./embedded";
import { useMenuKeyboard, useRelayoutOnResize, useSettingsShortcut, useSystemTheme } from "./windowHooks";
import { wrapTab } from "./modal";
import { AppMenu, AppWelcome, SettingsButton } from "./AppMenu";
import { Settings } from "./Settings";
import { UnreadableNotice } from "./UnreadableNotice";
import { strings } from "./strings";

export function App() {
  const [api, setApi] = useState<ExcalidrawImperativeAPI | null>(null);
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  apiRef.current = api;
  const [about, setAbout] = useState(false);
  // Back on Settings' inner pages goes back one level (Settings fills it in).
  const settingsBack = useRef<(() => void) | null>(null);
  // The canvas's theme, for Settings and the notice, which render outside Excalidraw.
  const [dark, setDark] = useState(false);
  const closeAbout = useCallback(() => setAbout(false), []);
  // While Settings is open, it covers Excalidraw's toast: it takes the message for its own bar.
  const settingsSay = useRef<((message: string) => void) | null>(null);
  const toast = useCallback((message: string) => {
    if (settingsSay.current) return settingsSay.current(message);
    apiRef.current?.setToast({ message, closable: true, duration: 10000 });
  }, []);

  const onAutosaveFailure = useCallback(
    () => toast(strings.autosaveFailed),
    [toast],
  );
  const { schedule, flush, enable } = useAutosave(onAutosaveFailure);
  // Which file the drawing belongs to (drawingFile.ts), saved in the drawing's own record.
  const [file] = useState(() => new DrawingFile());
  const keepScene = useRecordKeeper(file, schedule, apiRef);
  // Saves the browser's own file handles make (exports, Save a copy) are reported when they
  // fail; none of them is a save of the drawing to its file, so none marks it saved.
  const onSaveFailed = useCallback((f: SaveFailure) => toast(saveFailedMessage(f)), [toast]);
  useEffect(() => watchSaves(() => {}, onSaveFailed), [onSaveFailed]);
  const [ready, setReady] = useState(false);
  const { commands, open, save, saveAs } = useFileCommands(api, apiRef, file, ready, toast, flush);
  const restoreFile = useCallback((record: FileRecord | null) => void commands.restore(record), [commands]);
  const { initialData, restored, notice } = useStoredDrawing(enable, restoreFile);
  useEffect(() => setReady(restored !== "loading"), [restored]);
  // Kept drawings saved to a file or deleted this session, and whether the notice was closed.
  const [savedCopies, setSavedCopies] = useState<string[]>([]);
  const [noticeClosed, setNoticeClosed] = useState(false);
  const closeNotice = useCallback(() => setNoticeClosed(true), []);
  const onCopyGone = useCallback((key: string) => setSavedCopies((keys) => [...keys, key]), []);
  const kept = notice.kept.filter((k) => !savedCopies.includes(k));
  const shownNotice = noticeClosed ? null : startupNotice({ kept, problem: notice.problem });

  useHandleLibrary({ excalidrawAPI: api, adapter: libraryAdapter, validateLibraryUrl: () => false });
  // Back goes back a level in Settings, or closes the startup notice, before it reaches the canvas.
  const backInSettings = useCallback(() => (settingsBack.current ?? closeAbout)(), [closeAbout]);
  const onBridgeChange = useBridge(api, flush, about || !!shownNotice, about ? backInSettings : closeNotice, file);
  // Not while the startup notice is up: it keeps the keyboard until it's answered.
  useSettingsShortcut(useCallback(() => setAbout(true), []), !!shownNotice);
  useRelayoutOnResize(api);
  useSystemTheme(apiRef);
  useMenuKeyboard();
  // Tab goes round the editor's controls instead of out of the page (modal.ts).
  useEffect(() => wrapTab(() => document.querySelector<HTMLElement>(".excalidraw-container")), []);
  const onLinkOpen = useLinks(apiRef, toast);
  useEffect(() => onAnnounce(() => toast(strings.embedsRemoved)), [toast]);

  const onChange = useCallback(
    (elements: readonly OrderedExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
      // The backstop: embedded web content that came in some way embedded.ts isn't called on.
      if (framesIn(elements)) {
        const safe = neutralizeElements(elements);
        apiRef.current?.updateScene({ elements: safe.elements, captureUpdate: CaptureUpdateAction.NEVER });
        announceRemoved(safe.removed);
        return;
      }
      keepScene(elements, appState, files);
      onBridgeChange(appState);
      setDark(appState.theme === "dark");
    },
    [keepScene, onBridgeChange],
  );

  return (
    <>
      <Excalidraw
        excalidrawAPI={setApi}
        initialData={initialData}
        onChange={onChange}
        aiEnabled={false}
        validateEmbeddable={false}
        onLinkOpen={onLinkOpen}
        onPaste={(data) => pasteWithoutFrames(data as never)}
        renderTopRightUI={() => <SettingsButton onClick={() => setAbout(true)} />}
        handleKeyboardGlobally
        autoFocus
        // Saving the drawing to a file is the page's own Save and Save as (fileCommands.ts), so
        // the export dialog doesn't offer Excalidraw's.
        UIOptions={{ canvasActions: { export: { saveFileToDisk: false }, saveToActiveFile: false } }}
      >
        <AppMenu onOpen={open} onSave={save} onSaveAs={saveAs} onSettings={() => setAbout(true)} />
        <AppWelcome onOpen={open} />
      </Excalidraw>
      {about && <Settings onClose={closeAbout} dark={dark} back={settingsBack} say={settingsSay} />}
      {api && shownNotice && (
        <UnreadableNotice notice={shownNotice} keptKey={kept[0]} api={api} onClose={closeNotice}
          onSaved={onCopyGone} dark={dark} />
      )}
    </>
  );
}
