// SPDX-License-Identifier: MIT
// The file commands' failure paths and their browser fallbacks (the main paths run in
// fileModel.test.ts and wiring.test.tsx).
import { describe, expect, test, vi } from "vitest";
import { DrawingFile } from "../src/drawingFile";
import { createFileCommands, type Canvas, type Shell } from "../src/fileCommands";
import type { SaveAnswer } from "../src/android";
import { pickFileToOpen } from "../src/openCommands";
import { strings } from "../src/strings";

const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const SVG_EXPORT = '<?xml version="1.0" standalone="no"?>\n<svg version="1.1" xmlns="http://www.w3.org/2000/svg"><!-- svg-source:excalidraw --></svg>';

function setup(shell: Partial<Shell> | null, canvasOver: Partial<Canvas> = {}) {
  const toasts: string[] = [];
  const canvas: Canvas = {
    fingerprint: () => "fp", empty: () => false, shapes: () => ["s1"], name: () => "plan", serialize: () => new Blob(["x"]),
    setName: vi.fn(), load: async () => ({ kind: "none" }), replace: vi.fn(), addLibrary: vi.fn(async () => {}),
    insertImage: vi.fn(async () => {}), toast: (m) => void toasts.push(m), ...canvasOver,
  };
  const browser = { pickToOpen: vi.fn(async () => null), saveAs: vi.fn(async () => {}) };
  const file = new DrawingFile();
  const commands = createFileCommands({ canvas, file, shell: shell as Shell | null, browser, ask: async () => true });
  return { commands, file, canvas, browser, toasts };
}

describe("outside the app", () => {
  test("Open and Save as use the browser's dialogs, and nothing is ever linked", async () => {
    const { commands, browser, file } = setup(null);
    await commands.open();
    await commands.save();
    expect(browser.pickToOpen).toHaveBeenCalledOnce();
    expect(browser.saveAs).toHaveBeenCalledOnce();
    await commands.restore({ link: { uri: "content://x", name: "a", place: "" }, savedHash: null });
    expect(file.linked()).toBeNull();
  });

  test("the browser's Open dialog hands its file over with no token", async () => {
    const f = new File(["{}"], "plan.excalidraw", { type: "application/json" });
    (window as unknown as { showOpenFilePicker: unknown }).showOpenFilePicker = async () => [{ getFile: async () => f }];
    expect(await pickFileToOpen()).toEqual({ name: "plan.excalidraw", mime: "application/json", blob: f, token: "" });
    (window as unknown as { showOpenFilePicker: unknown }).showOpenFilePicker = async () => {
      throw new DOMException("canceled", "AbortError");
    };
    expect(await pickFileToOpen()).toBeNull();
  });
});

describe("when things fail", () => {
  test("a failed Open dialog says so", async () => {
    const { commands, toasts } = setup({ requestOpen: async () => ({ outcome: "failed" }) });
    await commands.open();
    expect(toasts).toEqual([strings.openFailed]);
  });

  test("a Save as to a file Excalibook may not write writes nothing and links nothing", async () => {
    const saveBack = vi.fn();
    const { commands, file, toasts } = setup({
      requestSaveTarget: async () => ({ outcome: "picked", token: "", uri: "", name: "plan.excalidraw", place: "Shared" }),
      saveBack,
    });
    await commands.saveAs();
    expect(saveBack).not.toHaveBeenCalled();
    expect(file.linked()).toBeNull();
    expect(toasts).toEqual([strings.saveFailed]);
  });

  test("a Save as whose write fails links nothing", async () => {
    const { commands, file, toasts } = setup({
      requestSaveTarget: async () => ({ outcome: "picked", token: "t", uri: "content://x", name: "plan.excalidraw", place: "" }),
      saveBack: async () => ({ ok: false, damaged: false }),
    });
    await commands.saveAs();
    expect(file.linked()).toBeNull();
    expect(toasts).toEqual([strings.saveFailed]);
  });

  test("a failed Save as dialog says so; a canceled one says nothing", async () => {
    const failed = setup({ requestSaveTarget: async () => ({ outcome: "failed" }) });
    await failed.commands.saveAs();
    expect(failed.toasts).toEqual([strings.saveFailed]);
    const canceled = setup({ requestSaveTarget: async () => ({ outcome: "canceled" }) });
    await canceled.commands.saveAs();
    expect(canceled.toasts).toEqual([]);
  });

  test("a save back that fails unlinks, names the file and says whether it may be damaged", async () => {
    const { commands, file, toasts } = setup({ saveBack: async () => ({ ok: false, damaged: true }) });
    file.opened({ name: "plan.excalidraw", token: "t", uri: "content://x", place: "" }, "fp", ["s1"]);
    await commands.save();
    expect(file.linked()).toBeNull();
    expect(toasts).toEqual([strings.saveBackDamaged("plan.excalidraw")]);
  });

  test("a file that isn't a drawing, library or image says it can't be opened", async () => {
    const { commands, toasts } = setup({}, { load: async () => { throw new Error("junk"); } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await commands.receive([{ name: "notes.txt", mime: "text/plain", blob: new Blob(["x"]), token: "" }]);
    expect(toasts).toEqual([strings.cantOpen("notes.txt")]);
  });

  test("a library joins the library; a plain image and a PNG without a drawing go on the canvas", async () => {
    const lib = setup({}, { load: async () => ({ kind: "library", items: [] }) });
    await lib.commands.receive([{ name: "shapes.excalidrawlib", mime: "", blob: new Blob(["x"]), token: "" }]);
    expect(lib.canvas.addLibrary).toHaveBeenCalledOnce();
    const load = vi.fn(async () => { throw new Error("no scene"); });
    const img = setup({}, { load });
    await img.commands.receive([
      { name: "pic.jpg", mime: "image/jpeg", blob: new Blob([JPEG]), token: "" },
      { name: "photo.png", mime: "image/png", blob: new Blob([PNG_BYTES]), token: "" },
    ]);
    expect(img.canvas.insertImage).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenCalledOnce(); // only the PNG can hold a drawing
    expect(img.canvas.replace).not.toHaveBeenCalled();
  });

  test("names and declared types are ignored: a PNG called photo.jpg is read as a PNG, a JPEG called .png isn't read for a drawing", async () => {
    const seen: string[] = [];
    const t = setup({}, { load: async (f) => { seen.push(f.mime); return { kind: "scene", scene: {}, fromImage: false }; } });
    await t.commands.receive([
      { name: "photo.jpg", mime: "image/jpeg", blob: new Blob([PNG_BYTES]), token: "" },
      { name: "photo.png", mime: "image/png", blob: new Blob([JPEG]), token: "" },
      { name: "notes.txt", mime: "text/plain", blob: new Blob(['{"type":"excalidraw"}']), token: "" },
    ]);
    expect(seen).toEqual(["image/png", "text/plain"]);
    expect(t.canvas.insertImage).toHaveBeenCalledOnce();
  });
});

describe("pasted files", () => {
  test("an image is placed as an image even when a drawing is inside; a drawing file still replaces, asking", async () => {
    const load = vi.fn(async () => ({ kind: "scene" as const, scene: {}, fromImage: false }));
    const t = setup({}, { load });
    await t.commands.receive([{ name: "image.png", mime: "image/png", blob: new Blob([PNG_BYTES]), token: "" }], "paste");
    expect(load).not.toHaveBeenCalled();
    expect(t.canvas.insertImage).toHaveBeenCalledOnce();
    await t.commands.receive([{ name: "plan.excalidraw", mime: "", blob: new Blob(['{"type":"excalidraw"}']), token: "" }], "paste");
    expect(t.canvas.replace).toHaveBeenCalledOnce();
  });
});

describe("a drop with a file that can't be read", () => {
  test("says so once, for that file, and the rest of the drop still arrives", async () => {
    const broken = new Blob(["x"]);
    broken.slice = () => ({ arrayBuffer: () => Promise.reject(new Error("the file went away")) }) as unknown as Blob;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const t = setup({}, { load: async () => ({ kind: "library", items: [] }) });
    await t.commands.receive([
      { name: "gone.png", mime: "image/png", blob: broken, token: "" },
      { name: "shapes.excalidrawlib", mime: "", blob: new Blob(['{"type":"excalidrawlib"}']), token: "" },
    ]);
    expect(t.toasts).toEqual([strings.cantOpen("gone.png")]);
    expect(t.canvas.addLibrary).toHaveBeenCalledOnce();
  });
});

describe("a drawing opened from an image export", () => {
  const scene = setupLoad();
  function setupLoad() {
    // As Excalidraw's loader does: a drawing comes out of an image when it's handed the PNG or SVG
    // type (loadFile.test.ts runs the real one).
    return {
      load: async (f: { mime: string }) =>
        ({ kind: "scene" as const, scene: {}, fromImage: f.mime === "image/png" || f.mime === "image/svg+xml" }),
    };
  }
  const arriving = (name: string, bytes: BlobPart) =>
    ({ name, mime: "", blob: new Blob([bytes]), token: "t", uri: "content://docs/" + name, place: "Download" });

  test("a PNG export opened with write access is not the drawing's file: Ctrl+S asks, suggesting .excalidraw", async () => {
    const t = setup({}, scene);
    await t.commands.receive([arriving("plan.excalidraw.png", PNG_BYTES)]);
    expect(t.file.saveTarget()).toBeNull();
    expect(t.canvas.replace).toHaveBeenCalledWith({}, "plan");
  });

  test("the same bytes under any name (scene.jpg) open unlinked too; an SVG export as well", async () => {
    for (const [name, bytes] of [["scene.jpg", PNG_BYTES], ["drawing.svg", SVG_EXPORT], ["notes.txt", SVG_EXPORT]] as const) {
      const t = setup({}, scene);
      await t.commands.receive([arriving(name, bytes)]);
      expect(t.file.saveTarget()).toBeNull();
    }
  });

  test("a drawing file (JSON) opened with write access is the drawing's file, whatever its name", async () => {
    for (const name of ["plan.excalidraw", "plan.png", "notes.txt"]) {
      const t = setup({}, scene);
      await t.commands.receive([arriving(name, '{"type":"excalidraw","elements":[]}')]);
      expect(t.file.saveTarget()?.uri).toBe("content://docs/" + name);
    }
  });
});

describe("asking before replacing", () => {
  test("a drawing that changed while the question was up is asked about again; the yes was for the old one", async () => {
    let content = "mine";
    const questions: string[] = [];
    const t = setup({}, {
      fingerprint: () => content,
      load: async () => ({ kind: "scene", scene: {}, fromImage: false }),
    });
    const commands = createFileCommands({
      canvas: t.canvas, file: t.file, shell: null, browser: { pickToOpen: async () => null, saveAs: async () => {} },
      ask: async (q) => {
        questions.push(q.title);
        if (questions.length === 1) content = "changed meanwhile";
        return true;
      },
    });
    await commands.receive([{ name: "plan.excalidraw", mime: "", blob: new Blob(["{}"]), token: "" }]);
    expect(questions.length).toBe(2);
    expect(t.canvas.replace).toHaveBeenCalledOnce();
  });
});

describe("Save as takes the drawing before the write", () => {
  test("what is written is the drawing when the write began, and that is what counts as saved", async () => {
    let content = "v1";
    let written = "";
    let finish!: (r: { ok: boolean; damaged: boolean }) => void;
    const t = setup({
      requestSaveTarget: async () => ({ outcome: "picked", token: "t", uri: "content://x", name: "plan.excalidraw", place: "" }),
      saveBack: async (_token, blob) => {
        written = await blob.text();
        return new Promise((r) => (finish = r));
      },
    }, { fingerprint: () => content, serialize: () => new Blob([content]) });
    const run = t.commands.saveAs();
    await new Promise((r) => setTimeout(r, 0));
    content = "v2"; // drawn on while the file is being written
    finish({ ok: true, damaged: false });
    await run;
    expect(written).toBe("v1");
    expect(t.file.unsaved("v1", false)).toBe(false);
    expect(t.file.unsaved("v2", false)).toBe(true);
  });
});

describe("a save back that finishes after the drawing changed", () => {
  // The command queue keeps other commands out while a write runs; these check the link's own
  // guard, for a link changed by any other route meanwhile.
  function writing(ok: boolean) {
    let finish!: () => void;
    const t = setup({ saveBack: () => new Promise((r) => (finish = () => r({ ok, damaged: false }))) });
    t.file.opened({ name: "old.excalidraw", token: "t-old", uri: "content://docs/old", place: "" }, "fp", ["s1"]);
    const run = t.commands.save();
    return { ...t, run, finish: () => finish() };
  }
  const other = { name: "new.excalidraw", token: "t-new", uri: "content://docs/new", place: "" };

  test("a failure leaves the new drawing's link alone", async () => {
    const t = writing(false);
    await new Promise((r) => setTimeout(r, 0));
    t.file.opened(other, "fp2", ["s1"]);
    t.finish();
    await t.run;
    expect(t.file.saveTarget()?.uri).toBe("content://docs/new");
  });

  test("a success doesn't mark the new drawing saved", async () => {
    const t = writing(true);
    await new Promise((r) => setTimeout(r, 0));
    t.file.opened(other, "opened-as", ["s1"]);
    t.finish();
    await t.run;
    expect(t.file.unsaved("fp", false)).toBe(true);
    expect(t.file.unsaved("opened-as", false)).toBe(false);
  });
});

describe("answers that come too late", () => {
  test("a Save as answer that arrives after a newer Save as began is dropped: nothing written, nothing linked", async () => {
    const answers: ((a: SaveAnswer) => void)[] = [];
    const saveBack = vi.fn(async () => ({ ok: true, damaged: false }));
    const { commands, file } = setup({ requestSaveTarget: () => new Promise<SaveAnswer>((r) => void answers.push(r)), saveBack });
    const first = commands.saveAs();
    const second = commands.saveAs();
    answers[0]({ outcome: "picked", token: "t-old", uri: "content://docs/old", name: "old.excalidraw", place: "" });
    await first;
    expect(saveBack).not.toHaveBeenCalled();
    expect(file.linked()).toBeNull();
    answers[1]({ outcome: "canceled" });
    await second;
  });
});

describe("after a save", () => {
  test("the toast names the file and its folder, or only the file when the folder is unknown", async () => {
    const { commands, file, toasts } = setup({ saveBack: async () => ({ ok: true, damaged: false }) });
    file.opened({ name: "plan.excalidraw", token: "t", uri: "content://x", place: "Download" }, "old", ["s1"]);
    await commands.save();
    file.opened({ name: "plan.excalidraw", token: "t", uri: "content://x", place: "" }, "old", ["s1"]);
    await commands.save();
    expect(toasts).toEqual(['Saved to "plan.excalidraw" in Download', 'Saved to "plan.excalidraw"']);
  });
});
