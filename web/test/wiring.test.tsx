// SPDX-License-Identifier: MIT
// The page's real hooks wired to a stand-in editor and shell: the keys and drops that reach the
// file commands, the asking before a drawing is replaced, the undo history cleared with it, and
// Back with the startup notice or one of Excalidraw's own dialogs open.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";

// A PNG holding a drawing reads as one whatever its name; Excalidraw's reader is stood in for so
// the test needn't build a real export.
vi.mock("@excalidraw/excalidraw", async (original) => {
  const real = await original<typeof import("@excalidraw/excalidraw")>();
  return {
    ...real,
    loadSceneOrLibraryFromBlob: async (file: File) => {
      const text = await file.text();
      if (text.includes("scene")) return { type: real.MIME_TYPES.excalidraw, data: { elements: [], appState: {}, files: {} } };
      throw new Error("not a drawing");
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** A PNG's signature followed by the stand-in reader's marker for a drawing inside. */
const PNG_SCENE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...[..."tEXt scene"].map((c) => c.charCodeAt(0))]);

type Sent = Record<string, unknown>;
let sent: Sent[];
let listeners: ((e: MessageEvent) => void)[];
let slot: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.resetModules();
  sent = [];
  listeners = [];
  (window as { excalibook?: unknown }).excalibook = {
    postMessage: (m: string | ArrayBuffer) => typeof m === "string" && sent.push(JSON.parse(m)),
    addEventListener: (_: string, l: (e: MessageEvent) => void) => listeners.push(l),
  };
  slot = document.createElement("div");
  document.body.append(slot);
  root = createRoot(slot);
});
afterEach(() => {
  act(() => root.unmount());
  slot.remove();
  document.body.innerHTML = "";
});

const say = (m: object) => listeners.forEach((l) => l({ data: JSON.stringify(m) } as MessageEvent));
const flush = () => act(() => new Promise((r) => setTimeout(r, 10)));

/** A stand-in for Excalidraw's imperative API, with one shape on the canvas. */
function fakeEditor() {
  return {
    elements: [{ id: "shape", type: "rectangle", isDeleted: false, x: 0, y: 0, width: 1, height: 1 }],
    updateScene: vi.fn(),
    addFiles: vi.fn(),
    history: { clear: vi.fn() },
    scrollToContent: vi.fn(),
    updateLibrary: vi.fn(),
    getSceneElements() {
      return this.elements;
    },
    getAppState: () => ({ name: "Untitled", theme: "light", viewBackgroundColor: "#ffffff" }),
    getFiles: () => ({}),
  };
}

async function mountCommands() {
  const { useFileCommands } = await import("../src/useFileCommands");
  const { DrawingFile } = await import("../src/drawingFile");
  const file = new DrawingFile();
  const editor = fakeEditor();
  const ref = { current: editor as never };
  const keep = async () => {};
  function Harness() {
    useFileCommands(editor as never, ref, file, true, () => {}, keep);
    return null;
  }
  act(() => root.render(<Harness />));
  return { file, editor };
}

function key(init: KeyboardEventInit) {
  const e = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
  act(() => void window.dispatchEvent(e));
  return e;
}

function drop(files: File[]) {
  const e = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(e, "dataTransfer", { value: { files } });
  act(() => void window.dispatchEvent(e));
  return e;
}

describe("keys reach the page's file commands, never Excalidraw's", () => {
  test("Ctrl+O asks the shell for Open with an id", async () => {
    await mountCommands();
    const e = key({ ctrlKey: true, key: "o", code: "KeyO" });
    await flush();
    expect(e.defaultPrevented).toBe(true);
    expect(sent.find((m) => m.type === "pick.open")).toMatchObject({ id: expect.stringMatching(/^[0-9a-f]{24}$/) });
  });

  test("Ctrl+O reaches the page first even when the editor stops the key where it lands", async () => {
    await mountCommands();
    const editorBox = document.createElement("div");
    editorBox.addEventListener("keydown", (e) => e.stopPropagation());
    document.body.append(editorBox);
    act(() => void editorBox.dispatchEvent(new KeyboardEvent("keydown", { ctrlKey: true, key: "o", code: "KeyO", bubbles: true, cancelable: true })));
    await flush();
    expect(sent.map((m) => m.type)).toContain("pick.open");
  });

  test("Ctrl+S with no link asks where to save and writes nothing", async () => {
    await mountCommands();
    key({ ctrlKey: true, key: "s", code: "KeyS" });
    await flush();
    expect(sent.map((m) => m.type)).toContain("pick.save");
    expect(sent.map((m) => m.type)).not.toContain("writeback");
  });

  test("Ctrl+S with a link saves back with its token, without asking", async () => {
    const { file } = await mountCommands();
    file.opened({ name: "plan.excalidraw", token: "tok-plan", uri: "content://docs/plan", place: "Download", version: "v1" }, "fp", ["shape"]);
    key({ ctrlKey: true, key: "s", code: "KeyS" });
    await flush();
    expect(sent.find((m) => m.type === "writeback")).toMatchObject({ token: "tok-plan", expect: "v1" });
    expect(sent.map((m) => m.type)).not.toContain("pick.save");
  });

  test("commands run one at a time: Ctrl+O waits until the Save dialog before it is answered", async () => {
    await mountCommands();
    key({ ctrlKey: true, key: "s", code: "KeyS" });
    await flush();
    key({ ctrlKey: true, key: "o", code: "KeyO" });
    await flush();
    const save = sent.find((m) => m.type === "pick.save");
    expect(save).toBeDefined();
    expect(sent.map((m) => m.type)).not.toContain("pick.open");
    say({ type: "pick.done", id: save!.id, outcome: "canceled" });
    await flush();
    expect(sent.map((m) => m.type)).toContain("pick.open");
  });

  test("Ctrl+Shift+S always asks", async () => {
    const { file } = await mountCommands();
    file.opened({ name: "plan.excalidraw", token: "tok-plan", uri: "content://docs/plan", place: "Download", version: "v1" }, "fp", ["shape"]);
    key({ ctrlKey: true, shiftKey: true, key: "S", code: "KeyS" });
    await flush();
    expect(sent.map((m) => m.type)).toContain("pick.save");
  });
});

describe("drops", () => {
  test("a drawing dropped over unsaved work asks first; Cancel keeps the canvas", async () => {
    const { editor } = await mountCommands();
    const e = drop([new File(["scene"], "other.excalidraw")]);
    await flush();
    expect(e.defaultPrevented).toBe(true);
    const question = sent.find((m) => m.type === "ask");
    expect(question).toMatchObject({ title: 'Open "other.excalidraw"?' });
    say({ type: "ask.done", id: question!.id, yes: "false" });
    await flush();
    expect(editor.updateScene).not.toHaveBeenCalled();
  });

  test("a PNG holding a drawing asks too, whatever its name, and its yes starts a new undo history", async () => {
    const { editor } = await mountCommands();
    drop([new File(["scene"], "photo.png", { type: "image/png" })]);
    await flush();
    const question = sent.find((m) => m.type === "ask");
    expect(question).toBeDefined();
    say({ type: "ask.done", id: question!.id, yes: "true" });
    await flush();
    expect(editor.updateScene).toHaveBeenCalledWith(expect.objectContaining({ appState: expect.objectContaining({ fileHandle: null }) }));
    expect(editor.history.clear).toHaveBeenCalledOnce();
  });

  test("every dropped file is the page's, a JPEG too: Excalidraw's own drop handler never sees a file", async () => {
    await mountCommands();
    const e = drop([new File(["x"], "pic.jpg", { type: "image/jpeg" })]);
    expect(e.defaultPrevented).toBe(true);
  });

  test("a PNG holding a drawing but named .jpg asks before replacing unsaved work", async () => {
    const { editor } = await mountCommands();
    drop([new File([PNG_SCENE], "photo.jpg", { type: "image/jpeg" })]);
    await flush();
    expect(sent.find((m) => m.type === "ask")).toBeDefined();
    expect(editor.updateScene).not.toHaveBeenCalled();
  });

  test("a pasted file is the page's too, and a pasted drawing asks", async () => {
    await mountCommands();
    const e = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "clipboardData", { value: { files: [new File(["scene"], "notes.txt", { type: "text/plain" })] } });
    act(() => void window.dispatchEvent(e));
    await flush();
    expect(e.defaultPrevented).toBe(true);
    expect(sent.find((m) => m.type === "ask")).toBeDefined();
  });

  test("a paste into a text field (the link field, a text being edited, Mermaid's box) stays in that field", async () => {
    await mountCommands();
    const fields = [document.createElement("input"), document.createElement("textarea"), document.createElement("div")];
    fields[2].setAttribute("contenteditable", "true");
    for (const field of fields) {
      document.body.append(field);
      const e = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(e, "clipboardData", { value: { files: [new File(["scene"], "notes.txt")] } });
      act(() => void field.dispatchEvent(e));
      expect(e.defaultPrevented).toBe(false);
    }
    await flush();
    expect(sent.find((m) => m.type === "ask")).toBeUndefined();
  });

  test("Ctrl+V of a PNG holding a drawing places it as an image, as Excalidraw's own Paste does: no question", async () => {
    const { editor } = await mountCommands();
    const e = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "clipboardData", { value: { files: [new File([PNG_SCENE], "image.png", { type: "image/png" })] } });
    act(() => void window.dispatchEvent(e));
    await flush();
    expect(e.defaultPrevented).toBe(true);
    expect(sent.find((m) => m.type === "ask")).toBeUndefined();
    expect(editor.updateScene).not.toHaveBeenCalledWith(expect.objectContaining({ appState: expect.anything() }));
  });

  test("a paste with no file stays with Excalidraw", async () => {
    await mountCommands();
    const e = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "clipboardData", { value: { files: [] } });
    act(() => void window.dispatchEvent(e));
    expect(e.defaultPrevented).toBe(false);
  });
});

describe("Back", () => {
  async function mountBridge(appOverlay: boolean) {
    const { useBridge } = await import("../src/useBridge");
    const { DrawingFile } = await import("../src/drawingFile");
    const close = vi.fn();
    function Harness() {
      useBridge(null, async () => {}, appOverlay, close, new DrawingFile());
      return null;
    }
    act(() => root.render(<Harness />));
    return close;
  }

  test("with the startup notice open, Back closes the notice, not the window", async () => {
    const close = await mountBridge(true);
    expect(sent.at(-1)).toEqual({ type: "overlay", open: true });
    act(() => window.excalibookApp!.back());
    expect(close).toHaveBeenCalledOnce();
  });

  test("one of Excalidraw's own dialogs counts as open, and Back closes it with Escape", async () => {
    const close = await mountBridge(false);
    expect(sent.at(-1)).toEqual({ type: "overlay", open: false });
    const modal = document.createElement("div");
    modal.className = "Modal";
    const escape = vi.fn();
    modal.addEventListener("keydown", (e) => e.key === "Escape" && escape());
    act(() => void document.body.append(modal));
    await flush();
    expect(sent.at(-1)).toEqual({ type: "overlay", open: true });
    act(() => window.excalibookApp!.back());
    expect(escape).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();
  });
});
