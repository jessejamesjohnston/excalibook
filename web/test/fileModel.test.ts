// SPDX-License-Identifier: MIT
// The drawing's file link against a reference model (fileModel.ts), over seeded random sequences
// of what a person does and what the system does meanwhile. The page's real modules run: the file
// commands, the link's rules, the channel, the command queue, the record keeper (written to the
// real storage, on an in-memory IndexedDB, whenever the sequence saves), and the startup notice's
// Save a copy and Delete it. Around them: a stand-in shell that speaks the real messages and answers when the
// sequence says so, and a stand-in canvas that behaves as Excalidraw does where the page meets it
// (reports changes after the fact, keeps deleted shapes, and handles what the page leaves to it).
// The stand-ins are in fileModelStandIns.ts.
//
// MODEL_SEQUENCES and MODEL_SEED set how many sequences run, and from which seed.
import { describe, expect, test, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { check, seeded, sequence, type Action, type Outcome, type Subject } from "./fileModel";
import { FakeCanvas, FakeShell, MIME, bytesOf, settle, sniff, type Element } from "./fileModelStandIns";


type Page = Awaited<ReturnType<PageSubject["load"]>>;

/** The page: a fresh load of its modules over the same shell and storage, as a restart is. */
class PageSubject implements Subject {
  shell = new FakeShell();
  next = { n: 1 };
  canvas = new FakeCanvas(this.next);
  page!: Page;
  answerYes = true;
  asked = false;

  async load() {
    vi.resetModules();
    this.shell.install();
    this.shell.starting = true;
    const [{ DrawingFile }, fc, android, storage, restore, keeperM, queueM, kept, routes] = await Promise.all([
      import("../src/drawingFile"), import("../src/fileCommands"), import("../src/android"), import("../src/storage"),
      import("../src/restore"), import("../src/recordKeeper"), import("../src/commandQueue"),
      import("../src/keptCopies"), import("../src/openCommands"),
    ]);
    const file = new DrawingFile();
    const canvas = this.canvas;
    const appState = () => ({ name: canvas.name, theme: "light", zoom: { value: 1 }, scrollX: 0, scrollY: 0, viewBackgroundColor: "#ffffff" });
    // Storage is written when the sequence says (storageSave), any time, as autosave may: what is
    // written is the keeper's snapshot, read at that moment.
    let latest: (() => unknown[]) | null = null;
    const keeper = keeperM.createRecordKeeper(file, (s) => void (latest = s as () => unknown[]),
      () => [canvas.state.elements as never, appState() as never, {}]);
    canvas.onScene = (elements) => keeper.sceneChanged(elements as never, appState() as never, {});
    const commands = fc.createFileCommands({
      canvas: {
        fingerprint: () => String(canvas.state.version),
        empty: () => canvas.live().length === 0,
        shapes: () => canvas.live().map((e) => e.id),
        name: () => canvas.name,
        serialize: () => new Blob([JSON.stringify({ version: canvas.state.version })]),
        setName: (n: string) => void (canvas.name = n),
        load: async (f: { blob: Blob }) => {
          const c = await sniff(f.blob);
          if (c === "scene" || c === "pngScene") return { kind: "scene" as const, scene: {}, fromImage: c === "pngScene" };
          if (c === "library") return { kind: "library" as const, items: [] };
          throw new Error("not a drawing or library");
        },
        replace: (_: unknown, name: string) => canvas.replace(name),
        addLibrary: async () => {},
        insertImage: async () => canvas.insertImage(),
        toast: () => {},
      },
      file,
      shell: android,
      browser: { pickToOpen: async () => null, saveAs: async () => {} },
      ask: async () => {
        this.asked = true;
        return this.answerYes;
      },
      keep: () => storageSave(),
    });
    const queue = queueM.createCommandQueue();
    const startup = await restore.restoreStored(storage, [0]);
    const data = startup.data as { elements?: Element[]; appState?: { name?: string } };
    canvas.load(data.elements ?? [], data.appState?.name ?? "");
    android.receiveFiles((files) => queue(() => commands.receive(files)));
    void commands.restore(startup.file);
    const storageSave = async () => {
      if (startup.autosave && latest) await storage.saveScene(...(latest() as Parameters<typeof storage.saveScene>));
    };
    await settle();
    this.shell.starting = false;
    return { file, commands, queue, storage, kept, routes, storageSave };
  }

  async start() {
    globalThis.indexedDB = new IDBFactory();
    this.page = await this.load();
  }

  /** Runs a file command through the page's queue, as the keys and the menu do. */
  private command(job: () => Promise<unknown>) {
    void this.page.queue(job).catch(() => {});
  }

  private transfer(a: Extract<Action, { kind: "drop" | "paste" }>) {
    const file = new File([bytesOf(a.content).slice().buffer as ArrayBuffer], a.name, { type: MIME[a.name] });
    const { routes } = this.page;
    if (routes.pageTakesFiles([file])) {
      this.answerYes = a.yes;
      this.command(() => this.page.commands.receive([routes.droppedFileToIncoming(file)], a.kind === "paste" ? "paste" : "open"));
      return;
    }
    // Left to Excalidraw, which reads the bytes: on a drop it loads a drawing it finds (replacing
    // the canvas, without asking) and places images; on a paste it places images.
    void sniff(file).then((c) => {
      if (a.kind === "drop" && (c === "scene" || c === "pngScene")) this.canvas.foreignReplace();
      else if (c === "png" || c === "jpeg" || c === "pngScene") this.canvas.insertImage();
    });
  }

  async act(a: Action): Promise<Outcome> {
    this.asked = false;
    this.shell.writes = [];
    this.shell.overwrote = null;
    this.shell.saveDialogShown = false;
    const person = !["complete", "storageSave", "restart", "restartUnreadable", "revoke", "move", "back", "outside"].includes(a.kind);
    if (person) this.canvas.deliver();
    switch (a.kind) {
      case "draw": this.canvas.draw(); break;
      case "deleteOne": this.canvas.deleteOne(); break;
      case "deleteAll": this.canvas.deleteAll(); break;
      case "clear": this.canvas.clear(); break;
      case "undo": this.canvas.undo(); break;
      case "redo": this.canvas.redo(); break;
      case "foreignReplace": this.canvas.foreignReplace(); break;
      case "open": this.shell.dialog = { file: a.file, yes: a.yes }; this.command(() => this.page.commands.open()); break;
      case "openCanceled": this.shell.dialog = { file: null }; this.command(() => this.page.commands.open()); break;
      case "saveAs": this.shell.dialog = { file: a.file }; this.command(() => this.page.commands.saveAs()); break;
      case "saveAsCanceled": this.shell.dialog = { file: null }; this.command(() => this.page.commands.saveAs()); break;
      case "ctrlS": this.answerYes = a.yes; this.shell.dialog = { file: null, yes: a.yes }; this.command(() => this.page.commands.save()); break;
      case "complete": {
        const yes = this.shell.complete(a.pick, a.ok);
        if (yes !== undefined) this.answerYes = yes;
        break;
      }
      case "storageSave": await this.page.storageSave(); break;
      case "restart":
        if (a.torn) this.shell.tear();
        this.page = await this.load();
        break;
      case "restartUnreadable": {
        await this.page.storage.keptKeys(); // the database exists
        await new Promise<void>((resolve, reject) => {
          const req = indexedDB.open("excalibook", 1);
          req.onsuccess = () => {
            const tx = req.result.transaction("kv", "readwrite");
            tx.objectStore("kv").put("{not a drawing", "scene");
            tx.oncomplete = () => { req.result.close(); resolve(); };
            tx.onerror = () => reject(tx.error);
          };
        });
        this.page = await this.load();
        break;
      }
      case "saveCopy": {
        const [key] = await this.page.storage.keptKeys();
        if (key) await this.page.kept.saveKeptCopy(key, async () => ({ name: "copy.excalidraw", createWritable: async () => new WritableStream() }) as never);
        break;
      }
      case "deleteIt": {
        const [key] = await this.page.storage.keptKeys();
        if (key) await this.page.kept.deleteKeptDrawing(key, async () => a.yes);
        break;
      }
      case "drop": case "paste": this.transfer(a); break;
      case "move": this.shell.gone[a.file] = !a.revoked; this.shell.usable[a.file] = false; break;
      case "revoke": this.shell.usable[a.file] = false; break;
      case "back": this.shell.gone[a.file] = false; this.shell.usable[a.file] = true; break;
      case "outside": this.shell.changeOutside(a.file); break;
    }
    await settle(["ctrlS", "complete", "drop"].includes(a.kind) ? 12 : 4);
    const asked = this.asked || this.shell.saveDialogShown;
    const kept = (await this.page.storage.keptKeys()).length;
    return {
      asked, wroteWithoutAsking: !asked && this.shell.writes.length ? this.shell.writes[0] : null,
      overwrote: this.shell.overwrote, canvas: this.canvas.state.version, kept,
    };
  }
}

async function run(actions: Action[]) {
  const subject = new PageSubject();
  await subject.start();
  return check(subject, actions);
}

const S = (a: Action) => a;

describe("the drawing's file link", () => {
  test("a PNG holding a drawing, named .jpg, dropped over unsaved work asks, and its file is no longer the drawing's", async () => {
    expect(await run([
      S({ kind: "draw" }), S({ kind: "saveAs", file: "A" }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "draw" }),
      S({ kind: "drop", name: "photo.jpg", content: "pngScene", yes: true }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("a Save as still writing when the canvas is cleared and redrawn never links the new drawing", async () => {
    expect(await run([
      S({ kind: "draw" }), S({ kind: "saveAs", file: "A" }), S({ kind: "clear" }), S({ kind: "draw" }),
      S({ kind: "complete", pick: 0, ok: true }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("a storage save between an Open and Excalidraw's next report keeps one moment: drawing and link together", async () => {
    expect(await run([
      S({ kind: "draw" }), S({ kind: "saveAs", file: "A" }), S({ kind: "complete", pick: 0, ok: true }),
      S({ kind: "open", file: "B", yes: true }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "storageSave" }),
      S({ kind: "restart" }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("a storage save right after Excalidraw replaced the drawing, before it reported it, never keeps the old file", async () => {
    expect(await run([
      S({ kind: "draw" }), S({ kind: "saveAs", file: "A" }), S({ kind: "complete", pick: 0, ok: true }),
      S({ kind: "foreignReplace" }), S({ kind: "storageSave" }), S({ kind: "restart" }),
      S({ kind: "complete", pick: 0, ok: true }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("a save back finishing after Excalidraw replaced the drawing, before it reported it, marks nothing saved", async () => {
    expect(await run([
      S({ kind: "draw" }), S({ kind: "saveAs", file: "A" }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "draw" }),
      S({ kind: "ctrlS", yes: true }), S({ kind: "foreignReplace" }), S({ kind: "complete", pick: 0, ok: false }),
      S({ kind: "open", file: "B", yes: true }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("a file that can't be reached at startup stays the drawing's, and a later start that finds it saves there", async () => {
    expect(await run([
      S({ kind: "draw" }), S({ kind: "saveAs", file: "A" }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "storageSave" }),
      S({ kind: "revoke", file: "A" }), S({ kind: "restart" }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "storageSave" }),
      S({ kind: "ctrlS", yes: false }),
      S({ kind: "back", file: "A" }), S({ kind: "restart" }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "ctrlS", yes: true }),
      S({ kind: "complete", pick: 0, ok: true }),
    ])).toBeNull();
  });

  test("a save back finishing after Excalidraw replaced the drawing doesn't mark the drawing an undo brings back as saved", async () => {
    expect(await run([
      S({ kind: "draw" }), S({ kind: "saveAs", file: "A" }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "draw" }),
      S({ kind: "ctrlS", yes: true }), S({ kind: "foreignReplace" }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "undo" }),
      S({ kind: "drop", name: "photo.jpg", content: "scene", yes: false }),
    ])).toBeNull();
  });

  test("a drawing opened from an image export with write access is not its file: Ctrl+S asks", async () => {
    expect(await run([
      S({ kind: "open", file: "P", yes: true }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("a write-access answer that comes after a Save as finished changes nothing (the Save as retired it)", async () => {
    expect(await run([
      S({ kind: "draw" }), S({ kind: "saveAs", file: "A" }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "storageSave" }),
      S({ kind: "restart" }), S({ kind: "saveAs", file: "B" }), S({ kind: "complete", pick: 1, ok: true }),
      S({ kind: "complete", pick: 0, ok: true }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("deleting every shape by hand empties the canvas: the next drawing's Ctrl+S asks", async () => {
    expect(await run([
      S({ kind: "draw" }), S({ kind: "saveAs", file: "A" }), S({ kind: "complete", pick: 0, ok: true }),
      S({ kind: "deleteAll" }), S({ kind: "draw" }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("Excalidraw replacing the drawing by itself leaves Ctrl+S asking", async () => {
    expect(await run([
      S({ kind: "draw" }), S({ kind: "saveAs", file: "A" }), S({ kind: "complete", pick: 0, ok: true }),
      S({ kind: "foreignReplace" }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("after a restart with a drawing that couldn't be read, a new drawing's Ctrl+S asks", async () => {
    expect(await run([
      S({ kind: "draw" }), S({ kind: "saveAs", file: "A" }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "storageSave" }),
      S({ kind: "restartUnreadable" }), S({ kind: "draw" }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("Save a copy isn't a save of the drawing: the next Open still asks", async () => {
    expect(await run([
      S({ kind: "storageSave" }), S({ kind: "restartUnreadable" }), S({ kind: "draw" }), S({ kind: "saveCopy" }),
      S({ kind: "open", file: "A", yes: false }), S({ kind: "complete", pick: 0, ok: true }),
    ])).toBeNull();
  });

  const savedToA: Action[] = [S({ kind: "draw" }), S({ kind: "saveAs", file: "A" }), S({ kind: "complete", pick: 0, ok: true })];
  const restarted: Action[] = [S({ kind: "storageSave" }), S({ kind: "restart" }), S({ kind: "complete", pick: 0, ok: true })];

  test("a file changed by something else is asked about before the first save after a restart, and a no writes nothing", async () => {
    expect(await run([
      ...savedToA, ...restarted, S({ kind: "outside", file: "A" }), S({ kind: "draw" }),
      S({ kind: "ctrlS", yes: false }), S({ kind: "complete", pick: 0, ok: true }),
      S({ kind: "ctrlS", yes: false }), S({ kind: "complete", pick: 0, ok: true }), // asked again: a no settles nothing
    ])).toBeNull();
  });

  test("a file opened after the drawing's own was lost is its file: Ctrl+S saves there without a word", async () => {
    expect(await run([
      ...savedToA, S({ kind: "storageSave" }), S({ kind: "revoke", file: "A" }), S({ kind: "restart" }), S({ kind: "complete", pick: 0, ok: true }),
      S({ kind: "open", file: "B", yes: true }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("a lost file that is back is saved to by the next Ctrl+S, without a restart", async () => {
    expect(await run([
      ...savedToA, S({ kind: "storageSave" }), S({ kind: "move", file: "A" }), S({ kind: "restart" }), S({ kind: "complete", pick: 0, ok: true }),
      S({ kind: "draw" }), S({ kind: "ctrlS", yes: false }), S({ kind: "back", file: "A" }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("Ctrl+S right after a start, before the shell answered about the file, still saves there", async () => {
    expect(await run([
      ...savedToA, S({ kind: "storageSave" }), S({ kind: "restart" }), S({ kind: "draw" }), S({ kind: "ctrlS", yes: true }),
      S({ kind: "complete", pick: 0, ok: true }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "ctrlS", yes: true }),
    ])).toBeNull();
  });

  test("a drawing whose file changed, is gone or failed to save is asked about before it is replaced, even with no edit", async () => {
    const open: Action[] = [S({ kind: "open", file: "B", yes: false }), S({ kind: "complete", pick: 0, ok: true })];
    // Changed, and the person chose Cancel to go and look at the other version.
    expect(await run([...savedToA, S({ kind: "outside", file: "A" }), S({ kind: "ctrlS", yes: false }), S({ kind: "complete", pick: 0, ok: true }), ...open])).toBeNull();
    // Gone, found out by a save.
    expect(await run([...savedToA, S({ kind: "move", file: "A" }), S({ kind: "ctrlS", yes: false }), S({ kind: "complete", pick: 0, ok: true }), ...open])).toBeNull();
    // Gone, found out at a start, whether the provider says so or Android only took the access back (a delete in Files).
    for (const revoked of [false, true]) {
      expect(await run([...savedToA, S({ kind: "storageSave" }), S({ kind: "move", file: "A", revoked }), S({ kind: "restart" }), S({ kind: "complete", pick: 0, ok: true }), ...open])).toBeNull();
    }
    // A write that failed.
    expect(await run([...savedToA, S({ kind: "ctrlS", yes: false }), S({ kind: "complete", pick: 0, ok: false }), ...open])).toBeNull();
  });

  test("a drawing whose file changed or went away with no Ctrl+S since is asked about too: the file is looked at before the canvas is replaced", async () => {
    const drop = S({ kind: "drop", name: "drawing.excalidraw", content: "scene", yes: false });
    for (const lost of [S({ kind: "outside", file: "A" }), S({ kind: "move", file: "A" }), S({ kind: "move", file: "A", revoked: true })]) {
      expect(await run([...savedToA, lost, drop])).toBeNull();
      expect(await run([...savedToA, lost, S({ kind: "open", file: "B", yes: false }), S({ kind: "complete", pick: 0, ok: true })])).toBeNull();
    }
    // The file itself, opened again after something else changed it.
    expect(await run([...savedToA, S({ kind: "outside", file: "A" }), S({ kind: "open", file: "A", yes: false }), S({ kind: "complete", pick: 0, ok: true })])).toBeNull();
    // Still in its file: nothing is asked.
    expect(await run([...savedToA, drop])).toBeNull();
    // Opened from Files, whose access ends with the session: still in its file, so far as anyone can tell.
    expect(await run([S({ kind: "open", file: "S", yes: true }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "storageSave" }),
      S({ kind: "restart" }), S({ kind: "complete", pick: 0, ok: true }), drop])).toBeNull();
  });

  test("a write the app died in the middle of leaves the drawing unsaved, so replacing it asks", async () => {
    for (const again of [S({ kind: "ctrlS", yes: true }), S({ kind: "saveAs", file: "A" })]) {
      expect(await run([
        ...savedToA, S({ kind: "storageSave" }), S({ kind: "draw" }), again, S({ kind: "restart", torn: true }), S({ kind: "complete", pick: 0, ok: true }),
        S({ kind: "drop", name: "drawing.excalidraw", content: "scene", yes: false }),
      ])).toBeNull();
    }
  });

  test("a yes replaces the content found, and a change since the question is asked about again", async () => {
    expect(await run([
      ...savedToA, S({ kind: "outside", file: "A" }), S({ kind: "draw" }), S({ kind: "ctrlS", yes: true }),
      S({ kind: "complete", pick: 0, ok: true }), S({ kind: "outside", file: "A" }), S({ kind: "complete", pick: 0, ok: true }),
      S({ kind: "complete", pick: 0, ok: true }), S({ kind: "ctrlS", yes: false }), S({ kind: "complete", pick: 0, ok: true }),
    ])).toBeNull();
  });

  test("a save finished just before the app ended, not yet noted with the drawing, is asked about rather than guessed", async () => {
    expect(await run([
      ...savedToA, S({ kind: "storageSave" }), S({ kind: "draw" }), S({ kind: "ctrlS", yes: true }), S({ kind: "complete", pick: 0, ok: true }),
      S({ kind: "restart" }), S({ kind: "complete", pick: 0, ok: true }), S({ kind: "draw" }), S({ kind: "ctrlS", yes: true }),
      S({ kind: "complete", pick: 0, ok: true }), S({ kind: "complete", pick: 0, ok: true }),
    ])).toBeNull();
  });

  const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
  const count = Number(env.MODEL_SEQUENCES ?? 1500);
  const seed = Number(env.MODEL_SEED ?? 20261126);
  // A long run gets time in proportion (each sequence takes a few milliseconds, more on a busy machine).
  const timeout = Math.max(600_000, count * 1_000);
  test(`${count} seeded random sequences (seed ${seed}) keep the invariant`, async () => {
    // The sequences provoke many refusals the page logs, each with its stack trace; the invariant
    // is what this test asserts, so the log is kept quiet here and restored afterwards.
    const quiet = (["log", "info", "warn", "error"] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    try {
      const random = seeded(seed);
      for (let i = 0; i < count; i++) {
        const problem = await run(sequence(random, 24));
        if (problem) expect.fail(`sequence ${i}: ${problem}`);
      }
    } finally {
      for (const spy of quiet) spy.mockRestore();
    }
  }, timeout);
});
