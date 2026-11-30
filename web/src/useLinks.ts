// SPDX-License-Identifier: MIT
// The page's links (outbound.ts) connected to Excalidraw and the shell: the guard over anchors
// and window.open for the page's lifetime, and the handler for Excalidraw's onLinkOpen.
import { useEffect, useMemo, useRef, type RefObject } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { inApp, openLink } from "./android";
import { createLinkOpener, guardLinks, onLinkOpenWith } from "./outbound";
import { strings } from "./strings";

export function useLinks(apiRef: RefObject<ExcalidrawImperativeAPI | null>, toast: (m: string) => void) {
  const open = useRef<(link: string) => void>(() => {});
  const handled = useMemo(() => ({ events: new WeakSet<Event>() }), []);
  useEffect(() => {
    const guard = guardLinks(window, (link) => open.current(link));
    handled.events = guard.handled;
    open.current = createLinkOpener({
      origin: window.location.origin,
      shell: inApp ? openLink : null,
      browserTab: guard.browserTab,
      scrollTo: (link) => apiRef.current?.scrollToContent(link, { fitToContent: true, animate: true }),
      refused: () => toast(strings.linkRefused),
    });
    return guard.restore;
  }, [apiRef, toast, handled]);
  return useMemo(
    () => (element: { link: string | null }, event: CustomEvent<{ nativeEvent?: unknown }>) =>
      onLinkOpenWith((link) => open.current(link), handled.events)(element, event),
    [handled],
  );
}
