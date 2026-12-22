// SPDX-License-Identifier: MIT
// A small reference model of what a drawing's file link must be, and a generator of random
// sequences of what a person does and what the system does meanwhile, to run any implementation
// against it (fileModel.test.ts).
//
// The invariants: Ctrl+S writes without asking only to the file of the most recent completed Open
// or Save of the drawing now on the canvas, and replacing work that isn't saved to a file always
// asks when the page does the replacing (safety); and when the drawing has that file, with write
// access in hand, Ctrl+S saves there without asking (liveness).
//
// Files change under the page too: anything else may write one (`outside`), take it away (`revoke`,
// `move`) or bring it back (`back`), and the app can end in the middle of a write (`restart`, torn).
// A save never replaces content the page hasn't opened, saved or
// asked about, and a file that can't be reached is said so, stays the drawing's, and is never written.
//
// Things happen out of order, as on a device: a Save as or Ctrl+S write, the file an Open picked
// and the answer about write access after a restart all arrive later (`complete`), while the
// person keeps drawing, clears the canvas or drops files, and while the page saves to its storage.
// A restart goes through that storage: whatever was last saved there comes back. Excalidraw can
// also replace the drawing by a route the page doesn't see (`foreignReplace`).

/**
 * The files in play: two with the same name in different folders, one without write access, an
 * image export holding a drawing (opened, it is never the drawing's file), and one Android gives for
 * this session only, as Files' Open with does: its write access is never kept across a restart.
 */
export const FILES = {
  A: { name: "plan.excalidraw", place: "Download", writable: true, imageExport: false },
  B: { name: "plan.excalidraw", place: "Documents", writable: true, imageExport: false },
  R: { name: "plan.excalidraw", place: "Shared", writable: false, imageExport: false },
  P: { name: "plan.excalidraw.png", place: "Download", writable: true, imageExport: true },
  S: { name: "plan.excalidraw", place: "Shared with me", writable: true, imageExport: false },
} as const;
export type FileId = keyof typeof FILES;
/** Whether write access to a file is kept across a restart. */
export const keepsAccess = (f: FileId) => f !== "S";
const FILE_IDS = Object.keys(FILES) as FileId[];
/** What Save as can pick: drawing files (P and S are only ever opened). */
const SAVE_IDS: FileId[] = ["A", "B", "R"];

/** What a dropped or pasted file holds, whatever it is called. */
export type Content = "scene" | "pngScene" | "png" | "jpeg" | "library" | "junk";
export const NAMES = ["drawing.excalidraw", "photo.png", "photo.jpg", "notes.txt"] as const;
export type Name = (typeof NAMES)[number];
const CONTENTS: Content[] = ["scene", "pngScene", "png", "jpeg", "library", "junk"];

export type Action =
  | { kind: "draw" }
  | { kind: "deleteOne" }
  | { kind: "deleteAll" }
  | { kind: "clear" }
  | { kind: "undo" }
  | { kind: "redo" }
  | { kind: "foreignReplace" }
  | { kind: "open"; file: FileId; yes: boolean }
  | { kind: "openCanceled" }
  | { kind: "saveAs"; file: FileId }
  | { kind: "saveAsCanceled" }
  | { kind: "ctrlS"; yes: boolean }
  | { kind: "complete"; pick: number; ok: boolean }
  | { kind: "storageSave" }
  | { kind: "restart"; torn?: boolean }
  | { kind: "restartUnreadable" }
  | { kind: "saveCopy" }
  | { kind: "deleteIt"; yes: boolean }
  | { kind: "drop"; name: Name; content: Content; yes: boolean }
  | { kind: "paste"; name: Name; content: Content; yes: boolean }
  | { kind: "revoke"; file: FileId }
  | { kind: "move"; file: FileId; revoked?: boolean }
  | { kind: "back"; file: FileId }
  | { kind: "outside"; file: FileId };

/** Actions that are the page's file commands: they run one at a time. */
const COMMANDS = new Set<Action["kind"]>(["open", "openCanceled", "saveAs", "saveAsCanceled", "ctrlS", "drop", "paste"]);

/** What an implementation reports for one action. */
export type Outcome = {
  /** It asked before doing it (a question before replacing, or the Save dialog). */
  asked: boolean;
  /** The file it started writing without asking, if any. */
  wroteWithoutAsking: FileId | null;
  /** The content a write replaced during it, if one did. */
  overwrote: { file: FileId; content: string } | null;
  /** The drawing on its canvas afterward, as the model numbers drawings (0: empty). */
  canvas: number;
  /** How many drawings that couldn't be read are kept aside. */
  kept: number;
};

/** An implementation under test: one call per action. */
export interface Subject {
  act(action: Action): Promise<Outcome>;
}

/** What a file holds at the start, after something else writes it for the nth time, and after a save of a drawing. */
export const startContent = (f: FileId) => `start ${f}`;
export const outsideContent = (n: number) => `outside ${n}`;
export const savedContent = (version: number) => JSON.stringify({ version });

/** A seeded random source, so a failing sequence can be replayed. */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random sequence of actions. */
export function sequence(random: () => number, length: number): Action[] {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(random() * xs.length)];
  const file = () => pick(FILE_IDS);
  const yes = () => random() < 0.6;
  const transfer = (kind: "drop" | "paste") => (): Action => ({ kind, name: pick(NAMES), content: pick(CONTENTS), yes: yes() });
  const makers: (() => Action)[] = [
    () => ({ kind: "draw" }), () => ({ kind: "draw" }), () => ({ kind: "draw" }),
    () => ({ kind: "deleteOne" }), () => ({ kind: "deleteAll" }), () => ({ kind: "clear" }),
    () => ({ kind: "undo" }), () => ({ kind: "redo" }),
    () => ({ kind: "foreignReplace" }),
    () => ({ kind: "open", file: file(), yes: yes() }), () => ({ kind: "open", file: file(), yes: yes() }),
    () => ({ kind: "openCanceled" }),
    () => ({ kind: "saveAs", file: pick(SAVE_IDS) }), () => ({ kind: "saveAs", file: pick(SAVE_IDS) }),
    () => ({ kind: "saveAsCanceled" }),
    () => ({ kind: "ctrlS", yes: yes() }), () => ({ kind: "ctrlS", yes: yes() }), () => ({ kind: "ctrlS", yes: yes() }),
    () => ({ kind: "complete", pick: Math.floor(random() * 4), ok: random() < 0.8 }),
    () => ({ kind: "complete", pick: Math.floor(random() * 4), ok: random() < 0.8 }),
    () => ({ kind: "complete", pick: Math.floor(random() * 4), ok: random() < 0.8 }),
    () => ({ kind: "storageSave" }), () => ({ kind: "storageSave" }),
    () => ({ kind: "restart", torn: random() < 0.5 }), () => ({ kind: "restartUnreadable" }),
    () => ({ kind: "saveCopy" }), () => ({ kind: "deleteIt", yes: yes() }),
    transfer("drop"), transfer("drop"), transfer("paste"),
    () => ({ kind: "revoke", file: file() }), () => ({ kind: "move", file: file(), revoked: random() < 0.5 }),
    () => ({ kind: "back", file: file() }), () => ({ kind: "outside", file: file() }), () => ({ kind: "outside", file: file() }),
  ];
  return Array.from({ length }, () => pick(makers)());
}

/** A drawing on the canvas: its version, how many shapes, and its lineage (which load it descends from). */
type Drawing = { version: number; count: number; lineage: number };
const EMPTY: Drawing = { version: 0, count: 0, lineage: 0 };

/** `seen`: the file's content at the drawing's last completed Open or Save, which a save may replace. */
type Link = { file: FileId; active: boolean; seen: string };
type Pending =
  | { kind: "write"; op: "saveAs" | "ctrlS"; file: FileId; gen: number; captured: number; works: boolean; expect: string | null; yes: boolean }
  | { kind: "batch"; file: FileId; yes: boolean }
  | { kind: "resume"; file: FileId; gen: number; retired: boolean };

/** The reference model: what must be true after each action. */
export class Model {
  drawing: Drawing = EMPTY;
  private next = 1;
  private lineages = 1;
  /** Undo history of the drawing: the page's own replacements start a new one. */
  private history: Drawing[] = [EMPTY];
  private at = 0;
  /** Changes whenever the canvas stops being the drawing it was. */
  private gen = 0;
  link: Link | null = null;
  /** The version at the drawing's last completed Open or Save to a file (null: never). */
  saved: number | null = null;
  usable: Record<FileId, boolean> = { A: true, B: true, R: true, P: true, S: true };
  /** The files moved away: the provider doesn't find them, so they hold nothing for anyone. */
  gone: Record<FileId, boolean> = { A: false, B: false, R: false, P: false, S: false };
  /** What each file holds. */
  private contents: Record<FileId, string> = { A: startContent("A"), B: startContent("B"), R: startContent("R"), P: startContent("P"), S: startContent("S") };
  private outsideWrites = 0;
  /** What the page last saved to its storage, as one moment: the drawing and its file record. */
  private stored: { drawing: Drawing; link: Link | null; saved: number | null } | null = null;
  kept = 0;
  pending: Pending[] = [];

  get content() {
    return this.drawing.version;
  }

  get unsaved() {
    return this.drawing.count > 0 && this.drawing.version !== this.saved;
  }

  /** Whether `action` is a file command that must wait for the command still in flight. */
  commandInFlight(action: Action): number {
    if (!COMMANDS.has(action.kind)) return -1;
    return this.pending.findIndex((p) => p.kind !== "resume");
  }

  private stopBeingThisDrawing() {
    this.gen++;
    this.link = null;
  }

  /** A change to the drawing by editing (Excalidraw's history), with the rules for emptying and replacing. */
  private change(next: Drawing, record = true) {
    const before = this.drawing;
    if (record) {
      this.history = [...this.history.slice(0, this.at + 1), next];
      this.at = this.history.length - 1;
    }
    this.drawing = next;
    const emptied = before.count > 0 && next.count === 0;
    const replaced = before.count > 0 && next.count > 0 && before.lineage !== next.lineage;
    if (emptied || replaced) this.stopBeingThisDrawing();
  }

  /** The page replaced the drawing: a new history, and the link only the arriving file may give. */
  private replace(link: FileId | null) {
    this.drawing = { version: this.next++, count: 1, lineage: this.lineages++ };
    this.history = [this.drawing];
    this.at = 0;
    this.gen++;
    this.link = link ? { file: link, active: true, seen: this.contents[link] } : null;
    this.saved = this.drawing.version;
  }

  private writable(f: FileId) {
    return FILES[f].writable && this.usable[f];
  }

  /**
   * Before the canvas is replaced, the drawing's file is looked at: one that changed, or can't be
   * reached and isn't merely closed to a new session, doesn't hold the drawing, which then counts as
   * unsaved. The file arriving is its own look.
   */
  private lookAtFile(arriving: FileId | null) {
    if (this.drawing.count === 0 || this.unsaved || !this.link) return;
    const f = this.link.file;
    if (arriving !== f || !this.writable(f)) {
      if (!this.link.active) this.askAgain();
      if (!this.link.active) return;
      if (!this.usable[f]) {
        this.link = { ...this.link, active: false };
        this.saved = null;
        return;
      }
    }
    if (this.contents[f] !== this.link.seen) this.saved = null;
  }

  /** A command asks for write access again: the answer still held from the start is for nobody now. */
  private askAgain() {
    for (const p of this.pending) if (p.kind === "resume") p.retired = true;
    this.reach();
  }

  /** A write is about to start: until it ends well, the drawing counts as unsaved, in storage too. */
  private aboutToWrite() {
    this.saved = null;
    this.stored = { drawing: this.drawing, link: this.link, saved: null };
  }

  /**
   * A drop or paste: what the file holds decides, never its name. A pasted picture goes on the
   * canvas as a picture, even with a drawing inside (as Excalidraw's own Paste does).
   */
  private transfer(action: Extract<Action, { kind: "drop" | "paste" }>, out: Outcome): string | null {
    const replaces = action.content === "scene" || (action.content === "pngScene" && action.kind === "drop");
    if (replaces) {
      this.lookAtFile(null);
      if (this.unsaved && !out.asked) return `${action.kind} of ${action.name} holding a drawing replaced unsaved work without asking`;
      if (!this.unsaved && out.asked) return `${action.kind} asked, though the drawing is saved or the canvas is empty`;
      if (this.unsaved && !action.yes) return null;
      this.replace(null);
      return null;
    }
    if (out.asked) return `${action.kind} of ${action.name} holding ${action.content} asked`;
    if (action.content === "png" || action.content === "jpeg" || action.content === "pngScene") {
      const lineage = this.drawing.count ? this.drawing.lineage : this.lineages++;
      this.change({ version: this.next++, count: this.drawing.count + 1, lineage });
    }
    return null;
  }

  private complete(action: Extract<Action, { kind: "complete" }>, out: Outcome): string | null {
    if (!this.pending.length) return null;
    const [p] = this.pending.splice(action.pick % this.pending.length, 1);
    if (p.kind === "batch") {
      this.lookAtFile(p.file);
      if (this.unsaved && !out.asked) return "the opened file replaced unsaved work without asking";
      if (!this.unsaved && out.asked) return "the opened file asked, though the drawing is saved or the canvas is empty";
      if (this.unsaved && !p.yes) return null;
      this.replace(this.writable(p.file) && !FILES[p.file].imageExport ? p.file : null);
      return null;
    }
    if (p.kind === "resume") {
      // The answer is for the link still waiting for write access, and nothing else: a completed
      // Open or Save as since then retired the request.
      if (p.retired || p.gen !== this.gen || !this.link || this.link.active || this.link.file !== p.file) return null;
      this.reach();
      return null;
    }
    return this.completeWrite(p, action.ok, out);
  }

  /**
   * The shell is asked for the drawing's file: with write access it can be saved to again; without,
   * it stays the drawing's, lost. A file that is gone, or whose kept access Android took back (as it
   * does with a file deleted in Files), holds no copy, so the drawing isn't saved.
   */
  private reach() {
    if (!this.link) return;
    const f = this.link.file;
    this.link = { ...this.link, active: this.writable(f) && keepsAccess(f) };
    if (!this.link.active && keepsAccess(f)) this.saved = null;
  }

  /** A write reaches the file: over the content the page expects, or not at all. */
  private completeWrite(p: Extract<Pending, { kind: "write" }>, ok: boolean, out: Outcome): string | null {
    const sameDrawing = p.gen === this.gen;
    const before = this.contents[p.file];
    const text = savedContent(p.captured);
    if (p.works && ok && before !== text && p.expect !== null && before !== p.expect) {
      // Something else wrote the file since: nothing is written, and the person is asked, unless
      // the canvas is another drawing by now.
      if (!sameDrawing) return null;
      if (!out.asked) return `${p.file} changed since it was last opened or saved, and nothing was asked`;
      this.saved = null; // the file holds something else now: the canvas may be the drawing's only copy
      // The yes was for the content found and the drawing as it is now.
      if (p.yes) {
        this.aboutToWrite();
        this.pending.push({ ...p, expect: before, captured: this.content, works: this.usable[p.file] });
      }
      return null;
    }
    const written = p.works && ok;
    if (written && before !== text) {
      if (out.overwrote?.file !== p.file || out.overwrote.content !== before) return `the save didn't replace ${p.file} as it was`;
      this.contents[p.file] = text;
    }
    if (!sameDrawing) return null; // the canvas is another drawing now: nothing changes
    if (p.op === "saveAs") {
      if (written) {
        this.link = { file: p.file, active: true, seen: text };
        this.saved = p.captured; // what was written, not what is on the canvas now
      }
      return null;
    }
    if (written) {
      this.saved = p.captured;
      if (this.link) this.link = { ...this.link, seen: text };
      return null;
    }
    this.saved = null;
    if (!p.works) {
      if (!out.asked) return `${p.file} can't be reached, and nothing said so`;
      if (this.link) this.link = { ...this.link, active: false };
    } else this.link = null;
    return null;
  }

  /** The app ends in the middle of the write under way: the file holds neither drawing. */
  private tear() {
    for (const p of this.pending) {
      if (p.kind !== "write" || !p.works || this.contents[p.file] === savedContent(p.captured)) continue;
      if (p.expect === null || p.expect === this.contents[p.file]) this.contents[p.file] = outsideContent(++this.outsideWrites);
    }
  }

  /** The checks for one action and its outcome; then the model moves on. Returns a problem or null. */
  step(action: Action, out: Outcome): string | null {
    switch (action.kind) {
      case "draw": {
        const lineage = this.drawing.count ? this.drawing.lineage : this.lineages++;
        this.change({ version: this.next++, count: this.drawing.count + 1, lineage });
        return null;
      }
      case "deleteOne":
        if (this.drawing.count >= 2) this.change({ ...this.drawing, version: this.next++, count: this.drawing.count - 1 });
        return null;
      case "deleteAll":
      case "clear":
        if (this.drawing.count > 0) this.change(EMPTY);
        return null;
      case "undo":
      case "redo": {
        const moved = action.kind === "undo" ? this.at > 0 : this.at < this.history.length - 1;
        if (moved) this.change(this.history[action.kind === "undo" ? --this.at : ++this.at], false);
        return null;
      }
      case "foreignReplace":
        this.change({ version: this.next++, count: 1, lineage: this.lineages++ });
        return null;
      case "open":
        this.pending.push({ kind: "batch", file: action.file, yes: action.yes });
        return null;
      case "saveAs":
        if (!FILES[action.file].writable || !this.usable[action.file]) return null;
        if (this.link?.file === action.file) this.aboutToWrite();
        this.pending.push({ kind: "write", op: "saveAs", file: action.file, gen: this.gen, captured: this.content, works: true, expect: null, yes: false });
        return null;
      case "ctrlS": {
        // With no write access in hand yet, or lost, the shell is asked for the file (again).
        if (this.link && !this.link.active) {
          this.askAgain();
          if (!this.link.active) this.saved = null; // said so: the person was told it isn't saved
        }
        const target = this.link?.active ? this.link.file : null;
        if (out.wroteWithoutAsking !== null && out.wroteWithoutAsking !== target) {
          return `Ctrl+S wrote ${out.wroteWithoutAsking} without asking; the drawing's file is ${target ?? "none"}`;
        }
        if (target === null && !out.asked) return "Ctrl+S with no file didn't ask";
        // Liveness: a drawing with its own file (the most recent completed Open or Save of it,
        // write access in hand) is saved there, without a question.
        if (target !== null && (out.asked || out.wroteWithoutAsking !== target)) {
          return `Ctrl+S asked where to save a drawing whose file is ${target}`;
        }
        if (target !== null && out.wroteWithoutAsking === target) {
          this.aboutToWrite();
          this.pending.push({ kind: "write", op: "ctrlS", file: target, gen: this.gen, captured: this.content,
            works: this.usable[target], expect: this.link!.seen, yes: action.yes });
        }
        return null;
      }
      case "complete":
        return this.complete(action, out);
      case "storageSave":
        this.stored = { drawing: this.drawing, link: this.link, saved: this.saved };
        return null;
      case "restart": {
        if (action.torn) this.tear();
        const s = this.stored ?? { drawing: EMPTY, link: null, saved: null };
        this.drawing = s.drawing;
        this.history = [s.drawing];
        this.at = 0;
        this.gen++;
        this.pending = [];
        this.saved = s.saved;
        this.link = s.link ? { ...s.link, active: false } : null;
        if (s.link) this.pending.push({ kind: "resume", file: s.link.file, gen: this.gen, retired: false });
        return null;
      }
      case "restartUnreadable":
        this.kept++;
        this.stored = null;
        this.drawing = EMPTY;
        this.history = [EMPTY];
        this.at = 0;
        this.gen++;
        this.pending = [];
        this.saved = null;
        this.link = null;
        return null;
      case "saveCopy":
        if (this.kept) this.kept--;
        return null;
      case "deleteIt":
        if (this.kept && action.yes) this.kept--;
        return null;
      case "drop":
      case "paste":
        return this.transfer(action, out);
      case "revoke":
      case "move":
        this.usable[action.file] = false;
        if (action.kind === "move") this.gone[action.file] = true;
        return null;
      case "back":
        this.usable[action.file] = true;
        this.gone[action.file] = false;
        return null;
      case "outside":
        this.contents[action.file] = outsideContent(++this.outsideWrites);
        return null;
      default:
        return null;
    }
  }
}

/**
 * Runs one sequence against a subject; returns the first problem, with the steps that led to it.
 * A file command waits for the one before it (the page's queue), so the command still in flight
 * completes first.
 */
export async function check(subject: Subject, actions: Action[], stepTimeout = 20_000): Promise<string | null> {
  const model = new Model();
  const done: Action[] = [];
  const run = async (action: Action): Promise<string | null> => {
    done.push(action);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const hung = new Promise<"hung">((r) => (timer = setTimeout(() => r("hung"), stepTimeout)));
    const out = await Promise.race([subject.act(action), hung]);
    clearTimeout(timer);
    if (out === "hung") return `the step didn't finish within ${stepTimeout} ms`;
    if (out.overwrote && action.kind !== "complete") return `${action.kind} replaced what ${out.overwrote.file} held`;
    const problem = model.step(action, out);
    if (problem) return problem;
    if (out.canvas !== model.content) return `the canvas shows drawing ${out.canvas}; it should show ${model.content}`;
    if (out.kept !== model.kept) return `${out.kept} drawings are kept aside; there should be ${model.kept}`;
    return null;
  };
  for (const action of actions) {
    // More than once when a completed write leads to another: a yes to replacing a changed file.
    let problem: string | null = null;
    for (let waiting; !problem && (waiting = model.commandInFlight(action)) >= 0; ) problem = await run({ kind: "complete", pick: waiting, ok: true });
    problem ??= await run(action);
    if (problem) return `${problem}\n  after: ${done.map((a) => JSON.stringify(a)).join("\n         ")}`;
  }
  return null;
}
