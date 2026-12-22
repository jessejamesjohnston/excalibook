// SPDX-License-Identifier: MIT
// The file commands' failure paths and their browser fallbacks (the main paths run in
// fileModel.test.ts and wiring.test.tsx).
import { describe, expect, test, vi } from "vitest";
import { DrawingFile } from "../src/drawingFile";
import { CHECK_LIMIT_MS, createFileCommands, type Canvas, type Shell } from "../src/fileCommands";
import type { FileCheck, Question, SaveAnswer, SaveResult } from "../src/android";
import { pickFileToOpen } from "../src/openCommands";
import { strings } from "../src/strings";

const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const SVG_EXPORT = '<?xml version="1.0" standalone="no"?>\n<svg version="1.1" xmlns="http://www.w3.org/2000/svg"><!-- svg-source:excalidraw --></svg>';

function setup(shell: Partial<Shell> | null, canvasOver: Partial<Canvas> = {}, answer: (q: Question) => boolean = () => true) {
  const toasts: string[] = [];
  const questions: Question[] = [];
  const canvas: Canvas = {
    fingerprint: () => "fp", empty: () => false, shapes: () => ["s1"], name: () => "plan", serialize: () => new Blob(["x"]),
    setName: vi.fn(), load: async () => ({ kind: "none" }), replace: vi.fn(), addLibrary: vi.fn(async () => {}),
    insertImage: vi.fn(async () => {}), toast: (m) => void toasts.push(m), ...canvasOver,
  };
  const browser = { pickToOpen: vi.fn(async () => null), saveAs: vi.fn(async () => {}) };
  const keep = vi.fn(async () => {});
  const file = new DrawingFile();
  const commands = createFileCommands({ canvas, file, shell: shell as Shell | null, browser, ask: async (q) => {
    questions.push(q);
    return answer(q);
  }, keep });
  return { questions, keep, commands, file, canvas, browser, toasts };
}

describe("outside the app", () => {
  test("Open and Save as use the browser's dialogs, and nothing is ever linked", async () => {
    const { commands, browser, file } = setup(null);
    await commands.open();
    await commands.save();
    expect(browser.pickToOpen).toHaveBeenCalledOnce();
    expect(browser.saveAs).toHaveBeenCalledOnce();
    await commands.restore({ link: { uri: "content://x", name: "a", place: "", version: "", kept: true }, savedHash: null });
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
      requestSaveTarget: async () => ({ outcome: "picked", token: "", uri: "", name: "plan.excalidraw", place: "Shared", kept: true }),
      saveBack,
    });
    await commands.saveAs();
    expect(saveBack).not.toHaveBeenCalled();
    expect(file.linked()).toBeNull();
    expect(toasts).toEqual([strings.saveFailed]);
  });

  test("a Save as whose write fails links nothing", async () => {
    const { commands, file, toasts } = setup({
      requestSaveTarget: async () => ({ outcome: "picked", token: "t", uri: "content://x", name: "plan.excalidraw", place: "", kept: true }),
      saveBack: async () => ({ end: "failed" as const, damaged: false }),
    });
    await commands.saveAs();
    expect(file.linked()).toBeNull();
    expect(toasts).toEqual([strings.saveFailed]);
  });

  test("a Save as over the drawing's own file that fails partway says the file may be damaged, and the drawing counts as unsaved", async () => {
    const plan = { token: "t", uri: "content://docs/plan", name: "plan.excalidraw", place: "" };
    const { commands, file, toasts } = setup({
      requestSaveTarget: async () => ({ outcome: "picked", ...plan, kept: true }),
      saveBack: async () => ({ end: "failed", damaged: true }),
    });
    file.opened({ ...plan, version: "v1" }, "fp", ["s1"]);
    await commands.saveAs();
    expect(toasts).toEqual([strings.saveBackDamaged("plan.excalidraw")]);
    expect(file.unsaved("fp", false)).toBe(true);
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
    const { commands, file, toasts } = setup({ saveBack: async () => ({ end: "failed" as const, damaged: true }) });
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
      keep: async () => {},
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
    let finish!: (r: SaveResult) => void;
    const t = setup({
      requestSaveTarget: async () => ({ outcome: "picked", token: "t", uri: "content://x", name: "plan.excalidraw", place: "", kept: true }),
      saveBack: async (_token, blob) => {
        written = await blob.text();
        return new Promise((r) => (finish = r));
      },
    }, { fingerprint: () => content, serialize: () => new Blob([content]) });
    const run = t.commands.saveAs();
    await new Promise((r) => setTimeout(r, 0));
    content = "v2"; // drawn on while the file is being written
    finish({ end: "saved" as const, version: "v2" });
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
    const t = setup({ saveBack: () => new Promise((r) => (finish = () => r(ok ? { end: "saved", version: "v2" } : { end: "failed", damaged: false }))) });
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
    const saveBack = vi.fn(async () => ({ end: "saved" as const, version: "v2" }));
    const { commands, file } = setup({ requestSaveTarget: () => new Promise<SaveAnswer>((r) => void answers.push(r)), saveBack });
    const first = commands.saveAs();
    const second = commands.saveAs();
    answers[0]({ outcome: "picked", token: "t-old", uri: "content://docs/old", name: "old.excalidraw", place: "", kept: true });
    await first;
    expect(saveBack).not.toHaveBeenCalled();
    expect(file.linked()).toBeNull();
    answers[1]({ outcome: "canceled" });
    await second;
  });
});

describe("after a save", () => {
  test("the toast names the file and its folder, or only the file when the folder is unknown", async () => {
    const { commands, file, toasts } = setup({ saveBack: async () => ({ end: "saved" as const, version: "v2" }) });
    file.opened({ name: "plan.excalidraw", token: "t", uri: "content://x", place: "Download" }, "old", ["s1"]);
    await commands.save();
    file.opened({ name: "plan.excalidraw", token: "t", uri: "content://x", place: "" }, "old", ["s1"]);
    await commands.save();
    expect(toasts).toEqual(['Saved to "plan.excalidraw" in Download', 'Saved to "plan.excalidraw"']);
  });
});

describe("before a write", () => {
  test("the drawing counts as unsaved in storage until the write ends well, so an app that dies in it is no loss", async () => {
    const order: string[] = [];
    const plan = { token: "t", uri: "content://docs/plan", name: "plan.excalidraw", place: "" };
    const t = setup({
      requestSaveTarget: async () => ({ outcome: "picked", ...plan, kept: true }),
      saveBack: async () => {
        order.push("write");
        return { end: "saved", version: "v2" };
      },
    });
    t.keep.mockImplementation(async () => void order.push(`kept with ${t.file.record().savedHash}`));
    t.file.opened({ ...plan, version: "v1", kept: true }, "fp", ["s1"]);
    await t.commands.save();
    expect(t.file.unsaved("fp", false)).toBe(false);
    await t.commands.saveAs(); // over the same file
    expect(order).toEqual(["kept with null", "write", "kept with null", "write"]);
  });

  test("a Save as to another file leaves the drawing saved in the one it has, whatever happens to the write", async () => {
    const t = setup({
      requestSaveTarget: async () => ({ outcome: "picked", token: "t2", uri: "content://docs/copy", name: "copy.excalidraw", place: "", kept: true }),
      saveBack: async () => ({ end: "failed", damaged: false }),
    });
    t.file.opened({ name: "plan.excalidraw", token: "t", uri: "content://docs/plan", version: "v1", kept: true }, "fp", ["s1"]);
    await t.commands.saveAs();
    expect(t.file.unsaved("fp", false)).toBe(false);
  });
});

/** Files as the shell keeps them: a save goes through only over the version it expects (SaveWrite.java). */
function sharedFiles(contents: Record<string, string>) {
  return async (token: string, blob: Blob, expect: string): Promise<SaveResult> => {
    const text = await blob.text();
    if (!(token in contents)) return { end: "lost" };
    if (contents[token] !== text) {
      if (expect !== "any" && expect !== contents[token]) return { end: "changed", version: contents[token] };
      contents[token] = text;
    }
    return { end: "saved", version: text };
  };
}

describe("a save never replaces what Excalibook hasn't seen", () => {
  const plan = { name: "plan.excalidraw", token: "t", uri: "content://docs/plan", place: "Download" };

  test("a file changed by something else is asked about; no keeps it, and the next Ctrl+S asks again", async () => {
    const files = { t: "theirs" };
    const t = setup({ saveBack: sharedFiles(files) }, { serialize: () => new Blob(["mine"]) }, () => false);
    t.file.opened({ ...plan, version: "as opened" }, "fp", ["s1"]);
    await t.commands.save();
    await t.commands.save();
    expect(files.t).toBe("theirs");
    expect(t.questions).toEqual(Array(2).fill(
      { title: 'Replace "plan.excalidraw"?', body: strings.replaceChangedBody, yes: "Replace", no: "Cancel" }));
    expect(t.toasts).toEqual([]);
    expect(t.file.saveTarget()?.version).toBe("as opened");
  });

  test("yes replaces it once, and the save after that asks nothing", async () => {
    const files = { t: "theirs" };
    let content = "mine";
    const t = setup({ saveBack: sharedFiles(files) }, { serialize: () => new Blob([content]) });
    t.file.opened({ ...plan, version: "as opened" }, "fp", ["s1"]);
    await t.commands.save();
    expect(files.t).toBe("mine");
    content = "mine, edited";
    await t.commands.save();
    expect(files.t).toBe("mine, edited");
    expect(t.questions).toHaveLength(1);
  });

  test("two windows with the same file: the second to save is asked about the first one's save", async () => {
    const files = { t: "as opened" };
    const window = (text: string) => {
      const t = setup({ saveBack: sharedFiles(files) }, { serialize: () => new Blob([text]) }, () => false);
      t.file.opened({ ...plan, version: "as opened" }, "fp", ["s1"]);
      return t;
    };
    const first = window("first window");
    const second = window("second window");
    await first.commands.save();
    await second.commands.save();
    expect(files.t).toBe("first window");
    expect([first.questions.length, second.questions.length]).toEqual([0, 1]);
  });

  test("two windows with their own files never touch each other's", async () => {
    const files = { a: "a0", b: "b0" };
    const window = (token: "a" | "b") => {
      const t = setup({ saveBack: sharedFiles(files) }, { serialize: () => new Blob([`${token}1`]) });
      t.file.opened({ ...plan, token, uri: `content://docs/${token}`, version: `${token}0` }, "fp", ["s1"]);
      return t;
    };
    await window("a").commands.save();
    expect(files).toEqual({ a: "a1", b: "b0" });
    await window("b").commands.save();
    expect(files).toEqual({ a: "a1", b: "b1" });
  });

  test("a drawing kept by an earlier version, with no version noted for its file, asks once and says why", async () => {
    const files = { t: "whatever it holds" };
    const t = setup({ saveBack: sharedFiles(files), requestResume: async () => ({ token: "t", gone: false, name: "", place: "" }) },
      { serialize: () => new Blob(["mine"]) });
    await t.commands.restore({ link: { uri: plan.uri, name: plan.name, place: plan.place, version: "", kept: true }, savedHash: "fp" });
    await t.commands.save();
    await t.commands.save();
    expect(t.questions.map((q) => q.body)).toEqual([strings.replaceUnknownBody]);
    expect(files.t).toBe("mine");
  });

  test("a yes for a drawing that is no longer on the canvas writes nothing", async () => {
    const files = { t: "theirs" };
    let shapes = ["s1"];
    const t = setup({ saveBack: sharedFiles(files) }, { shapes: () => shapes, serialize: () => new Blob(["mine"]) }, () => {
      shapes = ["another drawing"];
      return true;
    });
    t.file.opened({ ...plan, version: "as opened" }, "fp", ["s1"]);
    await t.commands.save();
    expect(files.t).toBe("theirs");
  });
});

describe("a drawing whose file no longer holds it", () => {
  const plan = { name: "plan.excalidraw", token: "t", uri: "content://docs/plan", place: "", version: "v1", kept: true };
  const other = { name: "other.excalidraw", mime: "", blob: new Blob(["{}"]), token: "" };
  const opening = async (found: FileCheck, answer = false) => {
    const checkFile = vi.fn(async () => found);
    const t = setup({ checkFile }, { load: async () => ({ kind: "scene", scene: {}, fromImage: false }) }, () => answer);
    t.file.opened(plan, "fp", ["s1"]);
    await t.commands.receive([other]);
    return { ...t, checkFile };
  };

  test("is asked about before another replaces it, though Ctrl+S was never pressed", async () => {
    for (const found of [{ state: "found", version: "theirs" }, { state: "lost" }] as const) {
      const t = await opening(found);
      expect(t.checkFile).toHaveBeenCalledExactlyOnceWith("t");
      expect(t.questions).toEqual([{ title: 'Open "other.excalidraw"?', body: strings.openUnfiledBody, yes: "Open", no: "Cancel" }]);
      expect(t.canvas.replace).not.toHaveBeenCalled();
    }
  });

  const cantTell = { title: 'Open "other.excalidraw"?', body: strings.openUnknownBody, yes: "Open", no: "Cancel" };

  test("when the file can't be read, the question says Excalibook can't tell, and the next Open looks again", async () => {
    let found: FileCheck = { state: "failed" };
    const t = setup({ checkFile: async () => found }, { load: async () => ({ kind: "scene", scene: {}, fromImage: false }) }, () => false);
    t.file.opened(plan, "fp", ["s1"]);
    await t.commands.receive([other]);
    expect(t.questions).toEqual([cantTell]);
    expect(t.file.unsaved("fp", false)).toBe(false);
    found = { state: "found", version: "v1" };
    await t.commands.receive([other]);
    expect(t.questions).toHaveLength(1);
    expect(t.canvas.replace).toHaveBeenCalledOnce();
  });

  test("a file whose version was never noted (saved with 0.2.2) is one Excalibook can't tell about, by another file or its own", async () => {
    const t = setup({ checkFile: async () => ({ state: "found", version: "v1" }), saveBack: sharedFiles({ t: "v1" }) },
      { load: async () => ({ kind: "scene", scene: {}, fromImage: false }), serialize: () => new Blob(["mine"]) }, () => false);
    t.file.opened({ ...plan, version: "" }, "fp", ["s1"]);
    await t.commands.receive([other]);
    await t.commands.receive([{ ...plan, mime: "", blob: new Blob(["{}"]) }]);
    await t.commands.save(); // "Replace?", answered Cancel: still nobody knows
    await t.commands.receive([other]);
    expect(t.questions.map((q) => q.body)).toEqual([strings.openUnknownBody, strings.openUnknownBody, strings.replaceUnknownBody, strings.openUnknownBody]);
    expect(t.canvas.replace).not.toHaveBeenCalled();
  });

  test("a check that doesn't answer in a few seconds is a file Excalibook can't tell about; the Open doesn't hang", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const never = () => new Promise<never>(() => {});
      for (const waiting of [false, true]) {
        const t = setup({ checkFile: never, requestResume: never }, {}, () => false);
        if (waiting) void t.commands.restore({ link: { uri: plan.uri, name: plan.name, place: "", version: "v1", kept: true }, savedHash: "fp" });
        else t.file.opened(plan, "fp", ["s1"]);
        const sceneCanvas = t.canvas as { load: Canvas["load"] };
        sceneCanvas.load = async () => ({ kind: "scene", scene: {}, fromImage: false });
        const opening = t.commands.receive([other]);
        await vi.waitFor(() => expect(vi.getTimerCount()).toBe(1));
        await vi.advanceTimersByTimeAsync(CHECK_LIMIT_MS);
        await opening;
        expect(t.questions).toEqual([cantTell]);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  test("a file only closed to Excalibook, once Ctrl+S said so: opening another drawing asks", async () => {
    const t = setup({ requestResume: async () => ({ token: "", gone: false, name: "", place: "" }) },
      { load: async () => ({ kind: "scene", scene: {}, fromImage: false }) }, () => false);
    await t.commands.restore({ link: { uri: plan.uri, name: plan.name, place: "", version: "v1", kept: false }, savedHash: "fp" });
    await t.commands.save();
    await t.commands.receive([other]);
    expect(t.questions.map((q) => q.body)).toEqual([strings.lostBody, strings.openUnknownBody]);
    expect(t.canvas.replace).not.toHaveBeenCalled();
  });

  test("a file that still holds it is replaced without a question", async () => {
    const t = await opening({ state: "found", version: "v1" });
    expect(t.questions).toEqual([]);
    expect(t.canvas.replace).toHaveBeenCalledOnce();
  });

  test("opening that file again says the drawing isn't in it, and Cancel keeps the drawing", async () => {
    const plan = { name: "plan.excalidraw", token: "t", uri: "content://docs/plan", place: "", version: "v1" };
    const t = setup({ saveBack: sharedFiles({ t: "theirs" }) },
      { serialize: () => new Blob(["mine"]), load: async () => ({ kind: "scene", scene: {}, fromImage: false }) }, () => false);
    t.file.opened(plan, "fp", ["s1"]);
    await t.commands.save();
    await t.commands.receive([{ ...plan, mime: "", blob: new Blob(["{}"]) }]);
    expect(t.questions[1]).toMatchObject({ title: 'Reopen "plan.excalidraw"?', body: strings.reopenUnsavedBody });
    expect(t.canvas.replace).not.toHaveBeenCalled();
  });
});

describe("a drawing's file that can't be reached", () => {
  const record = { link: { uri: "content://docs/plan", name: "plan.excalidraw", place: "Download", version: "v1", kept: true }, savedHash: "fp" };
  const elsewhere = { outcome: "picked" as const, token: "t-new", uri: "content://docs/new", name: "new.excalidraw", place: "Documents", kept: true };

  test("after a restart, Ctrl+S says so in one sentence, asks where to save, and that file is the drawing's from then on", async () => {
    const saveBack = vi.fn(async (): Promise<SaveResult> => ({ end: "saved", version: "v2" }));
    const requestSaveTarget = vi.fn(async () => elsewhere);
    const t = setup({ requestResume: async () => ({ token: "", gone: false, name: "", place: "" }), requestSaveTarget, saveBack });
    await t.commands.restore(record);
    expect(t.questions).toEqual([]); // nothing said until the person saves
    await t.commands.save();
    expect(t.questions).toEqual([{ title: 'Can\'t save to "plan.excalidraw"', body: strings.lostBody, yes: "Save as", no: "Cancel" }]);
    expect(requestSaveTarget).toHaveBeenCalledWith(expect.any(String), "plan.excalidraw");
    expect(saveBack).toHaveBeenCalledExactlyOnceWith("t-new", expect.any(Blob), "any");
    expect(t.file.saveTarget()?.uri).toBe("content://docs/new");
  });

  test("Cancel keeps the drawing, now unsaved, and its file, and the next Ctrl+S says it again", async () => {
    const requestSaveTarget = vi.fn(async () => elsewhere);
    const t = setup({ requestResume: async () => ({ token: "", gone: false, name: "", place: "" }), requestSaveTarget }, {}, () => false);
    await t.commands.restore(record);
    await t.commands.save();
    await t.commands.save();
    expect(t.questions).toHaveLength(2);
    expect(requestSaveTarget).not.toHaveBeenCalled();
    expect(t.file.record()).toEqual({ ...record, savedHash: null }); // its file stays; the drawing isn't in it
    expect(t.canvas.replace).not.toHaveBeenCalled();
  });

  test("back by the next Ctrl+S: saved to it, with nothing asked", async () => {
    let back = false;
    const files = { t: "v1" };
    const t = setup({ requestResume: async () => ({ token: back ? "t" : "", gone: !back, name: "", place: "" }), saveBack: sharedFiles(files) },
      { serialize: () => new Blob(["mine"]) }, () => false);
    await t.commands.restore(record);
    await t.commands.save();
    expect(t.questions).toHaveLength(1);
    back = true;
    await t.commands.save();
    expect(t.questions).toHaveLength(1);
    expect(files.t).toBe("mine");
  });

  test("deleted while Excalibook is open: the same, at the save that finds it gone", async () => {
    const t = setup({ saveBack: sharedFiles({}), requestSaveTarget: async () => ({ outcome: "canceled" }) });
    t.file.opened({ name: "plan.excalidraw", token: "t", uri: "content://docs/plan", place: "", version: "v1" }, "fp", ["s1"]);
    await t.commands.save();
    expect(t.questions.map((q) => q.title)).toEqual(['Can\'t save to "plan.excalidraw"']);
    expect(t.file.saveTarget()).toBeNull();
    expect(t.toasts).toEqual([]);
  });
});
