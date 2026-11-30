// SPDX-License-Identifier: MIT
// Autosave (autosave.ts) for the page: one per page, writing through
// storage.ts, with one more save when the page is hidden.
import { useEffect, useMemo, useRef } from "react";
import { createAutosave, type Autosave } from "./autosave";
import { saveScene } from "./storage";

/** The page's autosave; `onFailure` hears the first failure of each run of them. */
export function useAutosave(onFailure: (e: unknown) => void): Autosave {
  const failure = useRef(onFailure);
  failure.current = onFailure;
  const autosave = useMemo(() => createAutosave(saveScene, (e) => failure.current(e)), []);
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void autosave.flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
    };
  }, [autosave]);
  return autosave;
}
