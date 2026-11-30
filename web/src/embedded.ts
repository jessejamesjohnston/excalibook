// SPDX-License-Identifier: MIT
// Embedded web content, kept off the canvas. Excalidraw renders two element types as a frame: an
// "iframe" shows the HTML in its customData.generationData (scripts included) and an "embeddable"
// shows a site, whatever validateEmbeddable says. A drawing from anywhere could carry them, so
// every way a drawing enters (loadFile.ts for files opened, dropped and pasted, restore.ts and
// storage.ts at startup, and Excalidraw's own paste through pasteWithoutFrames) passes its
// elements through neutralizeElements: each becomes a plain rectangle that keeps its link as an
// ordinary element link, and the person is told once.

/** The element types Excalidraw renders as a frame. */
const FRAME_TYPES = new Set(["iframe", "embeddable"]);

type Element = { type: string; version?: number; link?: unknown; customData?: unknown; [key: string]: unknown };

/** Whether any element would render as a frame. */
export function framesIn(elements: readonly { type: string }[] | null | undefined): boolean {
  return !!elements?.some((e) => FRAME_TYPES.has(e.type));
}

/** customData without the HTML Excalidraw would render (generationData); null when nothing else is left. */
function withoutHtml(data: unknown): unknown {
  if (!data || typeof data !== "object") return data ?? null;
  const { generationData: _html, ...rest } = data as Record<string, unknown>;
  return Object.keys(rest).length ? rest : null;
}

/** The elements, each frame turned into a plain rectangle; `removed` counts them. */
export function neutralizeElements<T extends Element>(elements: readonly T[] | null | undefined): { elements: T[]; removed: number } {
  let removed = 0;
  const out = (elements ?? []).map((e) => {
    if (!FRAME_TYPES.has(e.type)) return e;
    removed++;
    return {
      ...e,
      type: "rectangle",
      link: typeof e.link === "string" ? e.link : null,
      customData: withoutHtml(e.customData),
      version: (e.version ?? 1) + 1,
    } as T;
  });
  return { elements: out, removed };
}

/** Library items (each a group of elements), with their frames turned into rectangles. */
export function neutralizeLibrary<T extends { elements: readonly Element[] }>(items: readonly T[]): { items: T[]; removed: number } {
  let removed = 0;
  const out = items.map((item) => {
    const r = neutralizeElements(item.elements);
    removed += r.removed;
    return r.removed ? { ...item, elements: r.elements } : item;
  });
  return { items: out, removed };
}

// Telling the person: the page subscribes once (App.tsx shows a toast); each entry announces what
// it removed.
// An announcement made before anyone listens (startup can finish first) waits for the first listener.
const listeners = new Set<() => void>();
let waiting = false;

/** Calls `listener` each time an entry removed embedded content; returns the unsubscribe. */
export function onAnnounce(listener: () => void): () => void {
  listeners.add(listener);
  if (waiting) {
    waiting = false;
    listener();
  }
  return () => void listeners.delete(listener);
}

/** Tells the person embedded content was removed, when any was. */
export function announceRemoved(removed: number) {
  if (removed <= 0) return;
  if (!listeners.size) waiting = true;
  for (const l of listeners) l();
}

/**
 * Excalidraw's onPaste: shapes copied from another drawing go on with their frames turned into
 * rectangles (Excalidraw reads the same data object after this returns true).
 */
export function pasteWithoutFrames(data: { elements?: readonly Element[] }): boolean {
  if (!framesIn(data.elements)) return true;
  const r = neutralizeElements(data.elements);
  (data as { elements?: readonly Element[] }).elements = r.elements;
  announceRemoved(r.removed);
  return true;
}
