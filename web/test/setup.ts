// SPDX-License-Identifier: MIT
// What jsdom lacks and the page needs: IndexedDB, matchMedia, a 2D
// canvas context (Excalidraw probes one when it loads), and Blob.stream()
// (saves pipe a blob into the file's writable stream).
import "fake-indexeddb/auto";
import { setSystemDark } from "./system";

// Text is measured at a fixed 8 px per character: tests compare drawings,
// they don't look at them.
const noop2d = new Proxy({ filter: "none", measureText: (t: string) => ({ width: t.length * 8 }) } as Record<string | symbol, unknown>, {
  get: (target, key) => (key in target ? target[key] : () => undefined),
});
HTMLCanvasElement.prototype.getContext = (() => noop2d) as unknown as HTMLCanvasElement["getContext"];

setSystemDark(false);

// Excalidraw registers its fonts as FontFaces when it first measures text.
class FakeFontFace {
  status = "loaded";
  constructor(
    readonly family: string,
    readonly source: string,
    readonly descriptors: Record<string, string> = {},
  ) {}
  async load() {
    return this;
  }
}
(globalThis as unknown as { FontFace: unknown }).FontFace = FakeFontFace;

if (!Blob.prototype.stream) {
  Blob.prototype.stream = function (this: Blob) {
    return new ReadableStream<Uint8Array>({
      start: async (c) => {
        c.enqueue(new Uint8Array(await this.arrayBuffer()));
        c.close();
      },
    });
  } as Blob["stream"];
}
