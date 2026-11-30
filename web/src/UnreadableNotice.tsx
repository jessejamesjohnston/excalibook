// SPDX-License-Identifier: MIT
// What startup has to tell the person (messages.ts startupNotice): that
// changes aren't being kept, or that a drawing which couldn't be read is
// set aside and can be saved to a file. The second shows on every launch
// until each kept drawing is saved.
import { useEffect, useRef } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { MIME_TYPES } from "@excalidraw/excalidraw";
import type { StartupNotice } from "./messages";
import { holdFocus } from "./modal";
import { ask } from "./android";
import { deleteKeptDrawing, saveKeptCopy } from "./keptCopies";
import { strings } from "./strings";

/** The copy's file name, with today's date on this device. */
function copyName() {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `unreadable-drawing-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.excalidraw`;
}

/**
 * Save a copy opens the Save dialog (in Download) for the oldest kept
 * drawing; the click is what lets the page open the dialog. Once it is
 * saved it is deleted from the app. Delete it asks once, then deletes it
 * and the images only it used. Either way `onSaved` hears its key (the
 * drawing is out of the app's keeping), so the notice doesn't come back for it.
 */
export function UnreadableNotice({ notice, keptKey, api, onClose, onSaved, dark }: {
  notice: StartupNotice;
  keptKey: string | undefined;
  api: ExcalidrawImperativeAPI;
  onClose: () => void;
  onSaved: (key: string) => void;
  dark: boolean;
}) {
  const primary = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const release = holdFocus(dialog.current!);
    primary.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      release();
    };
  }, [onClose]);

  const saveCopy = async (key: string) => {
    try {
      const picked = (window as unknown as {
        showSaveFilePicker(o: object): Promise<FileSystemFileHandle>;
      }).showSaveFilePicker({
        suggestedName: copyName(),
        types: [{ description: strings.excalidrawFileType, accept: { [MIME_TYPES.excalidraw]: [".excalidraw"] } }],
      });
      const name = await saveKeptCopy(key, () => picked);
      api.setToast({ message: strings.unreadableSaved(name), duration: 4000 });
      onSaved(key);
    } catch (e) {
      if ((e as Error)?.name === "AbortError") return; // the dialog was canceled: the notice stays
      console.error("couldn't save the unreadable drawing", e);
      api.setToast({ message: strings.unreadableNotSaved, closable: true, duration: 8000 });
    }
  };

  const deleteIt = async (key: string) => {
    try {
      if (!(await deleteKeptDrawing(key, ask))) return;
      onSaved(key);
    } catch (e) {
      console.error("couldn't delete the unreadable drawing", e);
      api.setToast({ message: strings.unreadableNotDeleted, closable: true, duration: 8000 });
    }
  };

  // Keys typed in the notice stay in it: Excalidraw's shortcuts listen on the document.
  const keep = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape") e.stopPropagation();
  };
  const offerCopy = notice.kind === "kept" && keptKey;
  return (
    <div className={dark ? "xb-panel xb-scrim xb-dark" : "xb-panel xb-scrim"} onKeyDown={keep}>
      <div ref={dialog} className="xb-notice" role="alertdialog" aria-modal="true" aria-labelledby="xb-notice-title"
        aria-describedby="xb-notice-body">
        <h2 id="xb-notice-title">{notice.title}</h2>
        <p id="xb-notice-body">{notice.body}</p>
        <div className="xb-notice__buttons">
          {offerCopy ? (
            <>
              <button onClick={onClose}>{strings.notNow}</button>
              <button onClick={() => void deleteIt(keptKey)}>{strings.unreadableDelete}</button>
              <button ref={primary} className="xb-primary" onClick={() => void saveCopy(keptKey)}>
                {strings.unreadableSave}
              </button>
            </>
          ) : (
            <button ref={primary} className="xb-primary" onClick={onClose}>{strings.ok}</button>
          )}
        </div>
      </div>
    </div>
  );
}
