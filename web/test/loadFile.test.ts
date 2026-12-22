// SPDX-License-Identifier: MIT
// Excalidraw's own loader (loadFile.ts) on real files, and what the file commands make of what it
// did: a drawing it took out of an image opens with no link, so Ctrl+S never writes drawing data
// over a picture, however the picture slipped past the byte check (sniff.ts).
import { describe, expect, test, vi } from "vitest";
import { DrawingFile } from "../src/drawingFile";
import { createFileCommands, type Canvas } from "../src/fileCommands";
import { loadFile, tookFromImage } from "../src/loadFile";
import { sniffImageType } from "../src/sniff";
import { strings } from "../src/strings";

const DRAWING = JSON.stringify({ type: "excalidraw", version: 2, source: "test", elements: [], appState: {}, files: {} });

/** An SVG export with the drawing embedded, as Excalidraw writes one (payload version 2). */
function svgExport(lead = "") {
  return `${lead}<svg version="1.1" xmlns="http://www.w3.org/2000/svg"><!-- svg-source:excalidraw -->` +
    "<metadata><!-- payload-type:application/vnd.excalidraw+json --><!-- payload-version:2 -->" +
    `<!-- payload-start -->${btoa(DRAWING)}<!-- payload-end --></metadata></svg>`;
}
/** The same export behind a comment longer than the byte check reads: it doesn't look like an SVG. */
const MISSED_SVG = svgExport(`<!-- ${"x".repeat(1100)} -->\n`);

const arriving = (mime: string, bytes: string, name = "plan.svg") =>
  ({ name, mime, blob: new Blob([bytes]), token: "t", uri: "content://docs/" + name, place: "Download" });

function open() {
  const toasts: string[] = [];
  const canvas: Canvas = {
    fingerprint: () => "fp", empty: () => true, shapes: () => [], name: () => "", serialize: () => new Blob(["{}"]),
    setName: vi.fn(), load: (f) => loadFile(f), replace: vi.fn(), addLibrary: vi.fn(async () => {}),
    insertImage: vi.fn(async () => {}), toast: (m) => void toasts.push(m),
  };
  const file = new DrawingFile();
  const commands = createFileCommands({
    canvas, file, shell: {} as never, browser: { pickToOpen: async () => null, saveAs: async () => {} }, ask: async () => true, keep: async () => {},
  });
  return { commands, file, canvas, toasts };
}

describe("Excalidraw's loader says where the drawing came from", () => {
  test("the byte check misses the long-comment SVG, which still holds a drawing", async () => {
    expect(await sniffImageType(new Blob([MISSED_SVG]))).toBe("");
    expect(await sniffImageType(new Blob([svgExport()]))).toBe("image/svg+xml");
  });

  test("each of the two signs alone says image: the type the loader decodes by, and text that isn't the drawing", async () => {
    const typed = (bytes: string, type: string) => new File([bytes], "f", { type });
    expect(await tookFromImage(typed(DRAWING, "IMAGE/SVG+XML"))).toBe(true); // the type, though the text is JSON
    expect(await tookFromImage(typed(DRAWING, "image/png"))).toBe(true);
    expect(await tookFromImage(typed(MISSED_SVG, ""))).toBe(true); // no image type, but not JSON
    expect(await tookFromImage(typed(DRAWING, ""))).toBe(false);
    expect(await tookFromImage(typed(DRAWING, "application/json"))).toBe(false);
  });

  test("a drawing file is read from its own text", async () => {
    const loaded = await loadFile(arriving("application/json", DRAWING, "plan.excalidraw"));
    expect(loaded).toMatchObject({ kind: "scene", fromImage: false });
  });

  test("a drawing taken out of an SVG is marked as from an image, whatever the byte check saw", async () => {
    for (const bytes of [svgExport(), MISSED_SVG]) {
      for (const mime of ["image/svg+xml", "IMAGE/SVG+XML", "Image/Svg+Xml"]) {
        expect(await loadFile(arriving(mime, bytes))).toMatchObject({ kind: "scene", fromImage: true });
      }
    }
  });
});

describe("opening what the loader read", () => {
  test("an SVG export the byte check misses, declared IMAGE/SVG+XML, never becomes the drawing's file", async () => {
    // An image type the bytes don't bear out is dropped in any case, so the mixed-case type fares
    // as the lower-case one always has: the file isn't read as an image, and can't be opened.
    for (const mime of ["IMAGE/SVG+XML", "Image/Svg+Xml", "image/svg+xml"]) {
      const t = open();
      await t.commands.receive([arriving(mime, MISSED_SVG)]);
      expect(t.file.saveTarget()).toBeNull();
      expect(t.canvas.replace).not.toHaveBeenCalled();
      expect(t.toasts).toEqual([strings.cantOpen("plan.svg")]);
    }
  });

  test("an SVG export the byte check finds opens with no link, under any declared type", async () => {
    for (const mime of ["", "IMAGE/SVG+XML", "text/plain"]) {
      const t = open();
      await t.commands.receive([arriving(mime, svgExport())]);
      expect(t.canvas.replace).toHaveBeenCalledOnce();
      expect(t.file.saveTarget()).toBeNull();
    }
  });

  test("a drawing file opens linked, whatever case its declared type is in, image types too", async () => {
    // An image type the bytes don't bear out is dropped in any case, so the loader reads the
    // drawing's own text, as it always did under image/png.
    for (const mime of ["application/json", "APPLICATION/JSON", "", "image/png", "IMAGE/PNG", "IMAGE/SVG+XML"]) {
      const t = open();
      await t.commands.receive([arriving(mime, DRAWING, "plan.excalidraw")]);
      expect(t.file.saveTarget()?.uri).toBe("content://docs/plan.excalidraw");
      expect(t.toasts).toEqual([]);
    }
  });

  test("a library file declared with a capitalized image type joins the library", async () => {
    const t = open();
    const library = JSON.stringify({ type: "excalidrawlib", version: 2, source: "test", libraryItems: [] });
    await t.commands.receive([arriving("IMAGE/PNG", library, "shapes.excalidrawlib")]);
    expect(t.canvas.addLibrary).toHaveBeenCalledOnce();
    expect(t.toasts).toEqual([]);
  });

  test("a drawing the loader says came out of an image opens with no link, even when no check here saw an image", async () => {
    const t = open();
    t.canvas.load = async () => ({ kind: "scene", scene: {}, fromImage: true });
    await t.commands.receive([arriving("", "bytes no check here reads as an image", "plan.excalidraw")]);
    expect(t.canvas.replace).toHaveBeenCalledOnce();
    expect(t.file.saveTarget()).toBeNull();
    expect(t.toasts).toEqual([]);
  });

  test("the same, said not to come from an image, opens linked", async () => {
    const t = open();
    t.canvas.load = async () => ({ kind: "scene", scene: {}, fromImage: false });
    await t.commands.receive([arriving("", "a drawing", "plan.excalidraw")]);
    expect(t.file.saveTarget()?.uri).toBe("content://docs/plan.excalidraw");
  });

  test("nothing is linked when the missed SVG can't be read at all", async () => {
    const t = open();
    t.canvas.load = async () => { throw new Error("unreadable"); };
    await t.commands.receive([arriving("IMAGE/SVG+XML", MISSED_SVG)]);
    expect(t.file.saveTarget()).toBeNull();
    expect(t.toasts).toEqual([strings.cantOpen("plan.svg")]);
  });
});
