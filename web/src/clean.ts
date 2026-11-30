// SPDX-License-Identifier: MIT
// Whether the canvas has changes that aren't in a file. "Clean" is recorded
// when a drawing is opened from a file or saved to one; opening another file
// only asks before replacing the canvas when it isn't clean.
//
// The fingerprint is the drawing's content: what you drew, where, and how it
// looks. It leaves out what Excalidraw recomputes by itself (version
// counters, and text sizes and the positions of labels inside shapes, which
// change when fonts finish loading), so a drawing nobody touched stays clean.
import type { OrderedExcalidrawElement } from "@excalidraw/excalidraw/element/types";

type El = OrderedExcalidrawElement & Record<string, unknown>;

const round = (n: unknown) => (typeof n === "number" ? Math.round(n * 100) / 100 : n);

export function fingerprint(elements: readonly OrderedExcalidrawElement[]): string {
  const parts = (elements as readonly El[])
    .filter((e) => !e.isDeleted)
    .map((e) => {
      const text = e.type === "text";
      const label = text && !!e.containerId;
      return [
        e.id, e.type, label ? null : round(e.x), label ? null : round(e.y),
        text ? null : round(e.width), text ? null : round(e.height), round(e.angle),
        e.strokeColor, e.backgroundColor, e.fillStyle, e.strokeWidth, e.strokeStyle, e.roughness, e.opacity,
        e.roundness ? (e.roundness as { type: number }).type : null, e.groupIds, e.frameId, e.link, e.locked,
        text ? e.originalText ?? e.text : null, text ? e.fontSize : null, text ? e.fontFamily : null,
        text ? e.textAlign : null, e.containerId ?? null, e.fileId ?? null,
        Array.isArray(e.points) ? (e.points as number[][]).map((p) => p.map(round)) : null,
        (e as { startBinding?: { elementId: string } }).startBinding?.elementId ?? null,
        (e as { endBinding?: { elementId: string } }).endBinding?.elementId ?? null,
        e.startArrowhead ?? null, e.endArrowhead ?? null, e.index,
      ];
    });
  // FNV-1a over the JSON: a short, stable value to store.
  let h = 0x811c9dc5;
  const s = JSON.stringify(parts);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${parts.length}:${h.toString(16)}`;
}

let saved: (() => void) | null = null;
let failed: ((failure: SaveFailure) => void) | null = null;

/** A save to a file that didn't happen. */
export type SaveFailure = {
  /** The file's name. */
  name: string;
  /** The file may now hold neither the old drawing nor the new one. */
  damaged: boolean;
  /** The failed save was a Save as, so the message mustn't point to Save as. */
  saveAs?: true;
};

/** Save as calls in progress (see duringSaveAs). */
let savingAs = 0;

/** Runs a Save as write: a failure in it is reported with `saveAs`. */
export async function duringSaveAs<T>(write: () => Promise<T>): Promise<T> {
  savingAs++;
  try {
    return await write();
  } finally {
    savingAs--;
  }
}

/**
 * Calls `onSaved` after a drawing (.excalidraw) has been written to a file,
 * and `onFailed` when writing one to a file failed. Excalidraw itself only
 * logs a failed save, so without `onFailed` nobody would be told.
 */
export function watchSaves(onSaved: () => void, onFailed: (failure: SaveFailure) => void) {
  saved = onSaved;
  failed = onFailed;
}

/** Reports a drawing or other file that was written to a file. */
export function notifySaved(name: string) {
  if (/\.excalidraw$/i.test(name)) saved?.();
}

/** Errors already reported through notifySaveFailed, so callers don't report them twice. */
const reported = new WeakSet<object>();

/** Reports a save that failed with `error`, once per error. */
export function notifySaveFailed(failure: SaveFailure, error: unknown) {
  if (error && typeof error === "object") {
    if (reported.has(error)) return;
    reported.add(error);
  }
  failed?.(failure);
}

/** Whether `error` was already reported through notifySaveFailed. */
export function wasReported(error: unknown): boolean {
  return !!error && typeof error === "object" && reported.has(error);
}

// Saves through File System Access: the library pipes the
// drawing into the handle's writable stream. Wrap that stream so its close,
// which only resolves once the file is written, marks the canvas clean, and
// a failure at any step (opening the stream, a write, the close) is
// reported once. (Writes go to the real stream unchanged.)
const proto = (globalThis as { FileSystemFileHandle?: { prototype: FileSystemFileHandle } }).FileSystemFileHandle?.prototype;
if (proto && typeof proto.createWritable === "function") {
  const createWritable = proto.createWritable;
  proto.createWritable = async function (this: FileSystemFileHandle, ...args: Parameters<FileSystemFileHandle["createWritable"]>) {
    if (!/\.excalidraw$/i.test(this.name)) return createWritable.apply(this, args);
    const name = this.name;
    const saveAs = savingAs > 0;
    let failed = false;
    const report = (e: unknown) => {
      if (!failed && (e as Error)?.name !== "AbortError") {
        notifySaveFailed({ name, damaged: false, ...(saveAs && { saveAs: true as const }) }, e);
      }
      failed = true;
      return e;
    };
    let real: FileSystemWritableFileStream;
    try {
      real = await createWritable.apply(this, args);
    } catch (e) {
      throw report(e);
    }
    const wrapped = new WritableStream({
      write: (chunk) =>
        real.write(chunk).catch((e: unknown) => {
          throw report(e);
        }),
      close: async () => {
        try {
          await real.close();
        } catch (e) {
          throw report(e);
        }
        notifySaved(name);
      },
      abort: (reason) => real.abort(reason),
    });
    return wrapped as unknown as FileSystemWritableFileStream;
  };
}
