// SPDX-License-Identifier: MIT
// Every way a drawing reaches or leaves a file, in one place: files arriving (Open with, Share,
// a drop), Open, Ctrl+S, Save as, and getting write access back after a restart. Which file the
// drawing belongs to is drawingFile.ts's; this module only follows its rules, and is what the page
// (useFileCommands.ts) and the model test (test/fileModel.test.ts) both drive.
import type { ArrivingFile, DrawingFile, FileRecord } from "./drawingFile";
import { ANY_VERSION, type FileCheck, type Incoming, type OpenAnswer, type Question, type ResumeAnswer, type SaveAnswer, type SaveResult } from "./android";
import { saveFailedMessage } from "./messages";
import { baseName } from "./names";
import { strings } from "./strings";
import { mayHoldDrawing, sniffImageType } from "./sniff";

/**
 * What a file holds once read: a drawing, a library, or neither (a plain image or something else).
 * fromImage: the loader took the drawing out of an image (an export with the scene embedded).
 * removed: how many elements of embedded web content the loader turned into rectangles (embedded.ts).
 */
export type Loaded =
  | { kind: "scene"; scene: unknown; fromImage: boolean; removed?: number }
  | { kind: "library"; items: unknown; removed?: number }
  | { kind: "none" };

/** The canvas as the commands need it (Excalidraw's, or a stand-in in tests). */
export interface Canvas {
  /** The drawing's fingerprint (clean.ts) and whether it has nothing on it. */
  fingerprint(): string;
  empty(): boolean;
  /** The ids of its shapes now (deleted ones left out), read live. */
  shapes(): string[];
  /** The drawing's name, and the drawing as a .excalidraw file. */
  name(): string;
  serialize(): Blob;
  setName(name: string): void;
  /** Reads a file: a drawing, a library or neither. Throws when it can't be read at all. */
  load(file: Incoming): Promise<Loaded>;
  /** Replaces the canvas with a drawing; the undo history starts again (an undo never crosses it). */
  replace(scene: unknown, name: string): void;
  addLibrary(items: unknown): Promise<void>;
  insertImage(file: Incoming): Promise<void>;
  toast(message: string): void;
}

/** The shell, as the commands need it (android.ts in the app). */
export interface Shell {
  requestOpen(id: string): Promise<OpenAnswer>;
  requestSaveTarget(id: string, name: string): Promise<SaveAnswer>;
  requestResume(id: string, uri: string): Promise<ResumeAnswer>;
  checkFile(token: string): Promise<FileCheck>;
  saveBack(token: string, blob: Blob, expect: string): Promise<SaveResult>;
}

/** Without the app (a browser): the browser's own dialogs, which never make a link. */
export interface BrowserFiles {
  pickToOpen(): Promise<Incoming | null>;
  saveAs(): Promise<void>;
}

/** An arriving file as one Excalibook may read but never link: no token, no address. */
const unlinked = (f: Incoming): Incoming => ({ name: f.name, mime: f.mime, blob: f.blob, token: "" });

/** What a save back expects of a file whose version isn't known: no file has it, so the shell always answers "changed". */
const UNKNOWN_VERSION = "unknown";

/** How long a look at the drawing's file may keep another drawing waiting; after that, nobody can tell. */
export const CHECK_LIMIT_MS = 5000;

/** `answer`, or null once CHECK_LIMIT_MS have passed without it (a provider that hangs). */
function inTime<T>(answer: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), CHECK_LIMIT_MS)));
  return Promise.race([answer, limit]).finally(() => clearTimeout(timer));
}

/** How many times a replacement asks again when the drawing changed while the question was up. */
const ASK_AGAIN = 3;

export function createFileCommands(deps: {
  canvas: Canvas;
  file: DrawingFile;
  shell: Shell | null;
  browser: BrowserFiles;
  ask: (q: Question) => Promise<boolean>;
  /** Stores the drawing with its file record now, on the device; resolves when that is done or has failed. */
  keep: () => Promise<void>;
}) {
  const { canvas, file, shell, browser, ask, keep } = deps;

  /**
   * Reads the canvas's shapes into the link's rules before work that finished later touches the
   * link: a replacement Excalidraw hasn't reported yet counts now. (A key or a click always comes
   * after Excalidraw's last report, so commands starting from one need no such read.)
   */
  const sync = () => file.sceneChanged(canvas.shapes());

  /**
   * Before a drawing that counts as saved is replaced: whether its file still holds it. The file
   * may have changed, moved or gone since, with no save to find it out; then the drawing counts as
   * unsaved. Returns true when nobody can tell: the file can't be read now, or in time, or its
   * version was never noted. That asks too, and the next replacement looks again. A file arriving
   * that is the drawing's own brings its version along.
   */
  async function lookAtFile(arriving: Incoming): Promise<boolean> {
    const link = file.linked();
    if (!shell || !link || canvas.empty() || file.unsaved(canvas.fingerprint(), false)) return false;
    const generation = file.generation();
    const compare = (version: string | undefined) => {
      if (!link.version || !version) return true;
      if (version !== link.version) file.notInFile(generation);
      return false;
    };
    if (file.isLinkedFile(arriving as ArrivingFile)) return compare(arriving.version);
    if (file.unreachedLink()) await inTime(reach(shell, link.uri));
    // Lost: resumed() has decided whether it is gone. Access that was for one session asks nothing.
    if (file.lostLink()) return false;
    const target = file.saveTarget();
    const found = target && (await inTime(shell.checkFile(target.token)));
    if (found?.state === "lost") {
      file.targetLost(generation);
      file.notInFile(generation);
      return false;
    }
    return found?.state === "found" ? compare(found.version) : true;
  }

  /** From here until the write ends well, the drawing counts as unsaved, on the device too: the app may die in it. */
  async function beforeWriting(generation: number) {
    file.notSaved(generation);
    await keep();
  }

  /**
   * The one way the page replaces the drawing: asks first when that would lose work (and asks
   * again if the drawing changed while the question was up), drops the old drawing's link, and
   * starts a new undo history (canvas.replace).
   */
  async function replaceWith(scene: unknown, arriving: Incoming): Promise<boolean> {
    for (let tries = 0; ; tries++) {
      const cantTell = await lookAtFile(arriving);
      if (!cantTell && !file.unsaved(canvas.fingerprint(), canvas.empty())) break;
      if (tries === ASK_AGAIN) return false;
      const askedAbout = canvas.fingerprint();
      // "Reopen" only for the very file the drawing is linked to; any other file is "Open".
      const same = file.isLinkedFile(arriving as ArrivingFile);
      // A drawing whose file isn't known to hold it may have no changes of its own to speak of.
      const doubtful = cantTell || (file.savedNowhere() && !!file.linked());
      const body = (changes: string, unfiled: string) =>
        !doubtful ? changes : file.isUnfiled() ? unfiled : strings.openUnknownBody;
      const question = same
        ? { title: strings.reopenTitle(arriving.name), body: body(strings.reopenBody, strings.reopenUnsavedBody), yes: strings.reopen, no: strings.cancel }
        : { title: strings.openTitle(arriving.name), body: body(strings.openBody, strings.openUnfiledBody), yes: strings.open, no: strings.cancel };
      if (!(await ask(question))) return false;
      if (canvas.fingerprint() === askedAbout) break; // the yes was for this very drawing
    }
    canvas.replace(scene, baseName(arriving.name));
    file.opened(arriving, canvas.fingerprint(), canvas.shapes());
    return true;
  }

  /**
   * Files arriving, however they came (Open, Open with, Share, a drop, a paste): what the bytes
   * are decides, never the name or the declared type. Drawings replace the canvas through
   * replaceWith, libraries join the library, images go on the canvas. A pasted image goes on the
   * canvas as an image even with a drawing inside, as Excalidraw's own Paste (its context menu)
   * places it: pasting never swaps the drawing for one hidden in a picture.
   */
  async function receive(files: Incoming[], how: "open" | "paste" = "open") {
    for (const arriving of files) {
      try {
        const imageType = await sniffImageType(arriving.blob);
        // Readers get the type the bytes show: a PNG called photo.jpg is read as a PNG, and an image
        // type the bytes don't bear out (in any case: IMAGE/SVG+XML too) is dropped.
        const f = { ...arriving, mime: imageType || (/^image\//i.test(arriving.mime) ? "" : arriving.mime) };
        if (imageType && (how === "paste" || !mayHoldDrawing(imageType))) {
          await canvas.insertImage(f);
          continue;
        }
        let loaded: Loaded;
        try {
          loaded = await canvas.load(f);
        } catch (e) {
          if (!imageType) throw e;
          loaded = { kind: "none" };
        }
        if (loaded.kind === "library") {
          await canvas.addLibrary(loaded.items);
          if (loaded.removed) canvas.toast(strings.embedsRemoved);
        }
        // A drawing the loader took out of an image export opens unlinked: Ctrl+S would write the
        // drawing's JSON over the image, so it asks where to save instead.
        else if (loaded.kind === "scene") {
          const replaced = await replaceWith(loaded.scene, loaded.fromImage ? unlinked(f) : f);
          if (replaced && loaded.removed) canvas.toast(strings.embedsRemoved);
        }
        else if (imageType) await canvas.insertImage(f); // a PNG or SVG without a drawing in it
        else throw new Error("not a drawing, library or image");
      } catch (e) {
        console.error("couldn't open a file", e);
        canvas.toast(strings.cantOpen(arriving.name));
      }
    }
  }

  /** Open: the system's Open dialog; only the answer to this very pick is taken. */
  async function open() {
    if (!shell) {
      const picked = await browser.pickToOpen();
      if (picked) await receive([picked]);
      return;
    }
    const id = file.beginPick();
    const answer = await shell.requestOpen(id);
    if (!file.takePick(id)) return; // a newer pick is waiting: this answer is stale
    if (answer.outcome === "picked") await receive(answer.files);
    else if (answer.outcome === "failed") canvas.toast(strings.openFailed);
  }

  /** Save as: the system's Save dialog, then the drawing written there; that file becomes its link. */
  async function saveAs() {
    if (!shell) return browser.saveAs();
    const id = file.beginPick();
    const answer = await shell.requestSaveTarget(id, `${canvas.name() || strings.untitled}.excalidraw`);
    if (!file.takePick(id)) return;
    if (answer.outcome !== "picked") {
      if (answer.outcome === "failed") canvas.toast(strings.saveFailed);
      return;
    }
    if (!answer.token || !answer.uri) {
      canvas.toast(strings.saveFailed); // a file Excalibook may not write to: no write, no link
      return;
    }
    // The drawing is taken before the write: what gets linked is what was written.
    const generation = file.generation();
    const fingerprint = canvas.fingerprint();
    const bytes = canvas.serialize();
    if (answer.uri === file.linked()?.uri) await beforeWriting(generation);
    // The person just chose this file, and the Save dialog asks before taking one that exists.
    const result = await shell.saveBack(answer.token, bytes, ANY_VERSION);
    if (result.end !== "saved") {
      const damaged = result.end === "failed" && result.damaged;
      canvas.toast(damaged ? strings.saveBackDamaged(answer.name) : strings.saveFailed);
      return;
    }
    sync();
    const target = { token: answer.token, uri: answer.uri, name: answer.name, place: answer.place, version: result.version, kept: answer.kept };
    // A canvas that became another drawing meanwhile isn't linked to the file the old one went to.
    if (file.savedAs(target, fingerprint, generation)) canvas.setName(baseName(answer.name));
    canvas.toast(savedMessage(answer.name, answer.place));
  }

  /**
   * Ctrl+S: back to the drawing's own file without asking, or Save as when it has none. The file
   * is written only while it still holds what Excalibook last opened from it or saved to it: one
   * changed since by anything else is asked about, and one that can't be reached is tried again,
   * then said so before the Save dialog.
   */
  async function save() {
    // Not asked for yet (just after a start), or lost when last tried: it may be back.
    const unreached = file.unreachedLink();
    if (shell && unreached) {
      await reach(shell, unreached.uri);
      sync();
      if (file.lostLink()) {
        // Whatever closed it, the person is about to hear it isn't saved: replacing the canvas asks.
        file.notSaved(file.generation());
        return saveElsewhere(unreached.name);
      }
    }
    const target = file.saveTarget();
    if (!shell || !target) return saveAs();
    let expect = target.version || UNKNOWN_VERSION;
    for (;;) {
      const generation = file.generation();
      const fingerprint = canvas.fingerprint();
      const bytes = canvas.serialize();
      await beforeWriting(generation);
      const result = await shell.saveBack(target.token, bytes, expect);
      sync();
      if (result.end === "saved") {
        file.savedBack(fingerprint, generation, result.version);
        canvas.toast(savedMessage(target.name, target.place));
        return;
      }
      const sameDrawing = generation === file.generation();
      if (result.end === "changed" && sameDrawing) {
        if (expect !== UNKNOWN_VERSION) file.notInFile(generation);
        const body = expect === UNKNOWN_VERSION ? strings.replaceUnknownBody : strings.replaceChangedBody;
        const yes = await ask({ title: strings.replaceTitle(target.name), body, yes: strings.replace, no: strings.cancel });
        sync();
        // The yes was for this drawing over the content just found: a file that changes again
        // before the write is asked about again.
        if (!yes || generation !== file.generation()) return;
        expect = result.version;
        continue;
      }
      if (result.end === "lost" && sameDrawing) {
        file.targetLost(generation);
        file.notInFile(generation);
        return saveElsewhere(target.name);
      }
      file.saveBackFailed(generation);
      canvas.toast(saveFailedMessage({ name: target.name, damaged: result.end === "failed" && result.damaged }));
      return;
    }
  }

  /** The drawing's file can't be reached: says so, then Save as. The drawing stays on the canvas. */
  async function saveElsewhere(name: string) {
    const question = { title: strings.lostTitle(name), body: strings.lostBody, yes: strings.saveAs, no: strings.cancel };
    if (await ask(question)) await saveAs();
  }

  /** After a restart: the record kept with the drawing, and write access to its file asked back. */
  async function restore(record: FileRecord | null) {
    const uri = file.restore(record);
    if (!uri) return;
    if (!shell) {
      file.unlink();
      return;
    }
    await reach(shell, uri);
  }

  /** Asks the shell for write access to the drawing's file at `uri`; a newer request retires this one. */
  async function reach(from: Shell, uri: string) {
    const id = file.beginResume();
    const answer = await from.requestResume(id, uri);
    file.resumed(id, answer.token, answer.gone);
  }

  return { receive, open, save, saveAs, restore };
}

/** The toast after a save: the file's name and, when the system reports it, its folder. */
export function savedMessage(name: string, place: string): string {
  return strings.savedToIn(name, place);
}

export type FileCommands = ReturnType<typeof createFileCommands>;
