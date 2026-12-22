// SPDX-License-Identifier: MIT
// The drawing's file link rules (drawingFile.ts), one rule per test; fileModel.test.ts runs them
// in random sequences.
import { describe, expect, test } from "vitest";
import { DrawingFile, newRequestId } from "../src/drawingFile";

const writable = { name: "plan.excalidraw", token: "t", uri: "content://docs/plan", place: "Download", version: "v1", kept: true };

describe("a link", () => {
  test("is made by an opened file Excalibook may write, and Ctrl+S goes there", () => {
    const f = new DrawingFile();
    f.opened(writable, "fp", ["s1"]);
    expect(f.saveTarget()).toEqual({ uri: "content://docs/plan", name: "plan.excalidraw", place: "Download", version: "v1", kept: true, token: "t" });
  });

  test("is never made by a file without write access or an address", () => {
    for (const file of [{ ...writable, token: "" }, { ...writable, uri: undefined }, null]) {
      const f = new DrawingFile();
      f.opened(file, "fp", ["s1"]);
      expect(f.saveTarget()).toBeNull();
      expect(f.record().link).toBeNull();
    }
  });

  test("goes when the canvas becomes empty, not on any other change", () => {
    const f = new DrawingFile();
    f.opened(writable, "fp", ["s1"]);
    f.sceneChanged(["s1", "s2"]);
    expect(f.saveTarget()).not.toBeNull();
    f.sceneChanged([]);
    expect(f.saveTarget()).toBeNull();
  });

  test("stays when an empty drawing just saved changes while still empty (its new name)", () => {
    const f = new DrawingFile();
    f.sceneChanged([]);
    f.savedAs({ ...writable, place: "Download" }, "empty", f.generation());
    f.sceneChanged([]);
    expect(f.saveTarget()?.uri).toBe("content://docs/plan");
  });

  test("goes when another drawing replaces it, even one without a link", () => {
    const f = new DrawingFile();
    f.opened(writable, "fp", ["s1"]);
    f.opened({ name: "plan.excalidraw", token: "" }, "other", ["s1"]);
    expect(f.saveTarget()).toBeNull();
  });

  test("a save back marks the drawing saved as it was written, only under its own generation", () => {
    const f = new DrawingFile();
    f.opened(writable, "fp", ["s1"]);
    f.savedBack("new", f.generation() - 1, "v2");
    expect(f.unsaved("new", false)).toBe(true);
    expect(f.record().link?.version).toBe("v1");
    f.savedBack("new", f.generation(), "v2");
    expect(f.unsaved("new", false)).toBe(false);
    expect(f.record().link?.version).toBe("v2"); // what the next save may replace
  });
});

describe("the backstop: a drawing replaced by a route the page doesn't see", () => {
  const linked = () => {
    const f = new DrawingFile();
    f.opened(writable, "fp", ["a", "b", "c"]);
    return f;
  };

  test("a drawing followed by one sharing no shape with it loses the link and its generation", () => {
    const f = linked();
    const before = f.generation();
    f.sceneChanged(["x"]);
    expect(f.saveTarget()).toBeNull();
    expect(f.generation()).not.toBe(before);
  });

  test("ordinary editing never trips it: add, delete some, undo, redo, select all and move, duplicate", () => {
    const f = linked();
    const steps: string[][] = [
      ["a", "b", "c", "d"], // a shape added
      ["a", "d"], // some deleted
      ["a", "b", "c", "d"], // undo
      ["a", "d"], // redo
      ["a", "d"], // select all and move: the same shapes
      ["a", "d", "a2", "d2"], // duplicated
      ["d2"], // the originals deleted, one copy kept
    ];
    const gen = f.generation();
    for (const shapes of steps) f.sceneChanged(shapes);
    expect(f.saveTarget()).not.toBeNull();
    expect(f.generation()).toBe(gen);
  });

  test("the page's own replacement isn't counted again when Excalidraw reports it", () => {
    const f = linked();
    f.opened({ ...writable, uri: "content://docs/other", token: "t2" }, "fp2", ["n1"]);
    f.sceneChanged(["n1"]);
    expect(f.saveTarget()?.uri).toBe("content://docs/other");
  });

  test("shapes on an empty canvas start a drawing; they replace nothing", () => {
    const f = new DrawingFile();
    f.sceneChanged([]);
    f.savedAs({ ...writable }, "fp", f.generation());
    f.sceneChanged(["x"]);
    expect(f.saveTarget()).not.toBeNull();
  });
});

describe("work that finishes later", () => {
  test("a Save as that finishes after the canvas became another drawing links nothing", () => {
    const f = new DrawingFile();
    f.sceneChanged(["a"]);
    const gen = f.generation();
    f.sceneChanged([]);
    f.sceneChanged(["b"]);
    expect(f.savedAs({ ...writable }, "fp", gen)).toBe(false);
    expect(f.linked()).toBeNull();
  });

  test("a save back that finishes after a replacement changes neither the new link nor its saved state", () => {
    const f = new DrawingFile();
    f.opened(writable, "old", ["a"]);
    const gen = f.generation();
    f.opened({ ...writable, uri: "content://docs/other", token: "t2" }, "new", ["n"]);
    f.savedBack("stale", gen, "v-stale");
    expect(f.record().link?.version).toBe("v1");
    expect(f.unsaved("new", false)).toBe(false);
    f.saveBackFailed(gen);
    expect(f.saveTarget()?.uri).toBe("content://docs/other");
  });

  test("a save back that fails while the canvas is still that drawing unlinks it", () => {
    const f = new DrawingFile();
    f.opened(writable, "fp", ["a"]);
    f.saveBackFailed(f.generation());
    expect(f.saveTarget()).toBeNull();
  });
});

describe("picks by id", () => {
  test("only the pick awaited is taken, once; a new pick retires the one before", () => {
    const f = new DrawingFile();
    const first = f.beginPick();
    const second = f.beginPick();
    expect(f.takePick(first)).toBe(false);
    expect(f.takePick("")).toBe(false);
    expect(f.takePick(second)).toBe(true);
    expect(f.takePick(second)).toBe(false);
  });

  test("a canceled pick's id is used up too: a second answer for it is dropped", () => {
    const f = new DrawingFile();
    const id = f.beginPick();
    expect(f.takePick(id)).toBe(true);
    expect(f.takePick(id)).toBe(false);
  });

  test("ids are fresh and unguessable enough", () => {
    const ids = new Set(Array.from({ length: 500 }, newRequestId));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id).toMatch(/^[0-9a-f]{24}$/);
  });
});

describe("after a restart", () => {
  const record = { link: { uri: "content://docs/plan", name: "plan.excalidraw", place: "Download", version: "v1", kept: false }, savedHash: "fp" };

  test("the record's link waits for write access; Ctrl+S asks until the shell gives a token", () => {
    const f = new DrawingFile();
    expect(f.restore(record)).toBe("content://docs/plan");
    expect(f.saveTarget()).toBeNull();
    const id = f.beginResume();
    f.resumed(id, "t2", false);
    expect(f.saveTarget()?.token).toBe("t2");
  });

  test("no token back means the file is lost: still the drawing's, never written, and the record keeps it for the next start", () => {
    const f = new DrawingFile();
    f.restore(record);
    expect(f.lostLink()).toBeNull(); // not known yet
    const id = f.beginResume();
    f.resumed(id, "", false);
    expect(f.saveTarget()).toBeNull();
    expect(f.lostLink()?.name).toBe("plan.excalidraw");
    expect(f.record()).toEqual(record);
  });

  test("a file that is gone leaves the drawing unsaved; one only closed to Excalibook still holds it", () => {
    for (const gone of [true, false]) {
      const f = new DrawingFile();
      f.restore(record);
      f.resumed(f.beginResume(), "", gone);
      expect(f.unsaved("fp", false)).toBe(gone);
      expect(f.savedNowhere()).toBe(gone);
      expect(f.record().link).toEqual(record.link);
    }
  });

  test("kept write access that Android took back is a file deleted in Files: the drawing isn't saved", () => {
    const f = new DrawingFile();
    f.restore({ ...record, link: { ...record.link, kept: true } });
    f.resumed(f.beginResume(), "", false);
    expect(f.unsaved("fp", false)).toBe(true);
    expect(f.lostLink()?.uri).toBe("content://docs/plan");
  });

  test("write access that comes back after a restart is access Android keeps, noted for a link kept before that was", () => {
    const f = new DrawingFile();
    f.restore(record); // kept: false, as every link from before is read
    let heard = 0;
    f.onChange(() => heard++);
    f.resumed(f.beginResume(), "t2", false);
    expect(f.record().link?.kept).toBe(true);
    expect(heard).toBe(1); // stored with the drawing
    f.resumed(f.beginResume(), "t3", false);
    expect(heard).toBe(1);
    // So a delete in Files, at a later start, is known for what it is.
    f.restore(f.record());
    f.resumed(f.beginResume(), "", false);
    expect(f.unsaved("fp", false)).toBe(true);
  });

  test("a lost file is forgotten with the drawing: by an Open, a Save as, or an emptied canvas", () => {
    const lost = () => {
      const f = new DrawingFile();
      f.restore(record);
      f.sceneChanged(["s1"]);
      f.resumed(f.beginResume(), "", false);
      return f;
    };
    const opened = lost();
    opened.opened({ name: "other.excalidraw", token: "" }, "x", ["n1"]);
    const saved = lost();
    saved.savedAs(writable, "x", saved.generation());
    const emptied = lost();
    emptied.sceneChanged([]);
    for (const f of [opened, saved, emptied]) expect(f.lostLink()).toBeNull();
    expect(emptied.record().link).toBeNull();
    expect(saved.saveTarget()?.token).toBe("t");
  });

  test("a file found gone by a save back is lost only for the drawing that save was of", () => {
    const f = new DrawingFile();
    f.opened(writable, "fp", ["s1"]);
    f.targetLost(f.generation() - 1);
    expect(f.lostLink()).toBeNull();
    f.targetLost(f.generation());
    expect(f.lostLink()?.uri).toBe("content://docs/plan");
    expect(f.saveTarget()).toBeNull();
  });

  test("a file opened without a known version is linked, with none", () => {
    const f = new DrawingFile();
    f.opened({ ...writable, version: undefined }, "fp", ["s1"]);
    expect(f.saveTarget()?.version).toBe("");
  });

  test("an answer for another id, or after the drawing was replaced, is dropped", () => {
    const f = new DrawingFile();
    f.restore(record);
    const id = f.beginResume();
    f.resumed("someone-else", "t2", false);
    expect(f.saveTarget()).toBeNull();
    f.opened({ name: "other.excalidraw", token: "" }, "x", ["s1"]);
    f.resumed(id, "t2", false);
    expect(f.saveTarget()).toBeNull();
  });

  test("a late answer for the old file never hands its token to a file opened since", () => {
    const f = new DrawingFile();
    f.restore(record);
    const id = f.beginResume();
    f.opened({ name: "other.excalidraw", token: "t-other", uri: "content://docs/other", place: "Documents", version: "v9", kept: true }, "x", ["s1"]);
    f.resumed(id, "t-old", false);
    expect(f.saveTarget()).toEqual({ uri: "content://docs/other", name: "other.excalidraw", place: "Documents", version: "v9", kept: true, token: "t-other" });
  });

  test("nor to a file the drawing was saved to with Save as since", () => {
    const f = new DrawingFile();
    f.restore(record);
    const id = f.beginResume();
    f.savedAs({ uri: "content://docs/new", name: "new.excalidraw", place: "Documents", version: "v9", kept: true, token: "t-new" }, "x", f.generation());
    f.resumed(id, "t-old", false);
    expect(f.saveTarget()?.token).toBe("t-new");
  });

  test("a restore starts without write access, whatever came before: Ctrl+S asks until the shell answers", () => {
    const f = new DrawingFile();
    f.opened(writable, "fp", ["s1"]);
    f.restore(record);
    expect(f.saveTarget()).toBeNull();
    expect(f.linked()?.uri).toBe("content://docs/plan");
  });

  test("with no record there is nothing to ask for", () => {
    expect(new DrawingFile().restore(null)).toBeNull();
  });
});

describe("saved or not", () => {
  test("an empty canvas never counts as unsaved; any other canvas unless it matches its last Open or Save", () => {
    const f = new DrawingFile();
    expect(f.unsaved("", true)).toBe(false);
    expect(f.unsaved("a", false)).toBe(true);
    f.opened(null, "a", ["s1"]);
    expect(f.unsaved("a", false)).toBe(false);
    expect(f.unsaved("b", false)).toBe(true);
  });

  test("Reopen is for the linked file only, matched by address, never by name", () => {
    const f = new DrawingFile();
    f.opened(writable, "fp", ["s1"]);
    expect(f.isLinkedFile({ name: "plan.excalidraw", token: "", uri: "content://docs/plan" })).toBe(true);
    expect(f.isLinkedFile({ name: "plan.excalidraw", token: "", uri: "content://docs/Documents/plan" })).toBe(false);
    expect(f.isLinkedFile({ name: "plan.excalidraw", token: "" })).toBe(false);
  });

  test("what the record keeps changes are announced, so they're saved with the drawing", () => {
    const f = new DrawingFile();
    let heard = 0;
    const stop = f.onChange(() => heard++);
    f.opened(writable, "fp", ["s1"]);
    f.unlink();
    stop();
    f.opened(writable, "fp", ["s1"]);
    expect(heard).toBe(2);
  });
});
