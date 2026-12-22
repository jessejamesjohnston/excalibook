// SPDX-License-Identifier: MIT
// The one place that knows which file the drawing on the canvas belongs to, and whether its
// changes are in that file. The rules, true by construction:
//
// - A link is a fact about one drawing. It is made only by a completed Open or Save of that
//   drawing (link and saved*), it is stored in the same record as the drawing (record()), and it
//   is never inferred from a name, from the canvas having no file, or from anything kept apart
//   from the drawing.
// - When the canvas stops being that drawing, the link goes with it (replaced, cleared), and the
//   drawing's generation changes. Whatever finishes later (a Save as or save back still writing,
//   the answer about write access after a restart) carries the generation it started under and
//   changes nothing when the canvas has moved on.
// - A backstop for routes the page doesn't see (Excalidraw loading a drawing by itself): when a
//   drawing with shapes is followed by one that shares no shape with it, it counts as replaced.
//   This errs toward asking: Ctrl+S asks where to save.
// - Every pick (Open, Save as) carries a one-use id; an answer for any other id is dropped, and
//   a cancel or failure retires the id. Nothing is matched by file name.
// - A file without write access never becomes a link.
// - "Saved" is the drawing's fingerprint at its last completed Open or Save, kept in the record. It
//   goes when the file is found not to hold that drawing any more (changed, gone, or a save that
//   failed), and before every write over that file, until the write ends well: the canvas may be
//   the drawing's only copy, so replacing it asks. Before the canvas is replaced, the file is
//   looked at (fileCommands.ts).
// - A link carries the version of the file's content at that Open or Save (the shell's hash of its
//   bytes). Every save back names it, and the shell writes only over that very content: a file
//   changed since by anything else is asked about first (fileCommands.ts).
// - A linked file that can't be reached (gone, or its write access not kept across a restart) stays
//   the drawing's file but is lost: nothing is written there, and Ctrl+S says so and asks where to
//   save. Each Ctrl+S and each start tries it again. A save back that fails in any other way unlinks.

/**
 * Where a linked file is: its address for the shell, its name and folder for people, and the
 * version of its content at the drawing's last completed Open or Save ("" when that isn't known: a
 * record kept by a version of Excalibook that didn't note it). `kept`: Android keeps the write access
 * across restarts, so losing it means the file was deleted or trashed (Android takes it back then).
 */
export type Link = { uri: string; name: string; place: string; version: string; kept: boolean };

/** What the drawing's record keeps about its file. */
export type FileRecord = { link: Link | null; savedHash: string | null };

/** A file as it arrives: with a token and address only when Excalibook may write to it. */
export type ArrivingFile = {
  name: string; token: string; uri?: string; place?: string; version?: string; kept?: boolean;
};

/** What Ctrl+S may write to without asking: the linked file and the token that writes it. */
export type SaveTarget = Link & { token: string };

/** A fresh id for a request to the shell; unguessable enough that a stale answer can't collide. */
export function newRequestId(): string {
  const bits = new Uint8Array(12);
  crypto.getRandomValues(bits);
  return [...bits].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export class DrawingFile {
  private link: Link | null = null;
  /** The token that writes the linked file this session; null until the shell gives one. */
  private token: string | null = null;
  /** Whether the linked file couldn't be reached when it was last tried this session. */
  private lost = false;
  private savedHash: string | null = null;
  /** Whether the linked file is known not to hold the drawing (it changed or is gone), rather than only not known to. */
  private unfiled = false;
  /** The one pick (Open or Save as) whose answer is awaited, by id. */
  private pick: string | null = null;
  /** The one request to get write access back after a restart, by id. */
  private resume: string | null = null;
  private listeners: (() => void)[] = [];
  /** Changes whenever the canvas stops being the drawing it was. */
  private gen = 0;
  /** The shapes (ids, deleted ones left out) at the canvas's last reported change. */
  private shapes: ReadonlySet<string> = new Set();

  /** Calls `listener` whenever what the record keeps changes (so it is saved with the drawing); returns what stops it. */
  onChange(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private changed() {
    for (const l of this.listeners) l();
  }

  /** What the drawing's record keeps. */
  record(): FileRecord {
    return { link: this.link, savedHash: this.savedHash };
  }

  /** Which drawing the canvas is: completions started under another generation change nothing. */
  generation(): number {
    return this.gen;
  }

  /** The record kept with the drawing put back at startup; returns the address to get write access back for, if any. */
  restore(record: FileRecord | null): string | null {
    this.shapes = new Set();
    this.link = record?.link ?? null;
    this.savedHash = record?.savedHash ?? null;
    this.unfiled = false;
    this.token = null;
    this.lost = false;
    return this.link?.uri ?? null;
  }

  /** Starts a request to get write access back for the linked file; returns its id. */
  beginResume(): string {
    this.resume = newRequestId();
    return this.resume;
  }

  /**
   * The shell's answer to a resume: a token, or "" when the file can't be reached: then it is lost.
   * `gone`: the provider doesn't find it. Then, or when access that was kept has been taken back,
   * the drawing isn't saved anywhere. (A file whose access was only ever for one session, as one
   * opened from Files is, may well still hold it.)
   */
  resumed(id: string, token: string, gone: boolean) {
    if (id !== this.resume) return;
    this.resume = null;
    this.lost = !token;
    if (!token) {
      if (gone || this.link?.kept) this.notInFile(this.gen);
      return;
    }
    this.token = token;
    // Only kept access comes back, so a link from before that was noted learns it here.
    if (this.link && !this.link.kept) {
      this.link = { ...this.link, kept: true };
      this.changed();
    }
  }

  /** The file is known not to hold the drawing `generation` was: it changed or is gone. */
  notInFile(generation: number) {
    if (generation !== this.gen) return;
    this.unfiled = true;
    this.notSaved(generation);
  }

  /** Whether the linked file is known not to hold the drawing. */
  isUnfiled(): boolean {
    return this.unfiled;
  }

  /** The drawing `generation` was counts as unsaved until it is saved again. */
  notSaved(generation: number) {
    if (generation !== this.gen || this.savedHash === null) return;
    this.savedHash = null;
    this.changed();
  }

  /** Starts a pick; the one before it, if any, is retired. Returns the new pick's id. */
  beginPick(): string {
    this.pick = newRequestId();
    return this.pick;
  }

  /** Whether an answer (a file, a cancel or a failure) belongs to the pick now awaited; if so, the id is used up. */
  takePick(id: string): boolean {
    if (!id || id !== this.pick) return false;
    this.pick = null;
    return true;
  }

  /**
   * The canvas now holds a drawing that came from a file: linked to it only when Excalibook may
   * write to it. Its fingerprint as opened counts as saved. Any request still out for the drawing
   * before is retired. `shapes` are the new drawing's shape ids, so the backstop doesn't count
   * this replacement again when Excalidraw reports it.
   */
  opened(file: ArrivingFile | null, fingerprint: string, shapes: readonly string[]) {
    this.gen++;
    this.shapes = new Set(shapes);
    this.resume = null;
    this.lost = false;
    this.unfiled = false;
    if (file && file.token && file.uri) {
      this.link = { uri: file.uri, name: file.name, place: file.place ?? "", version: file.version ?? "", kept: file.kept ?? false };
      this.token = file.token;
    } else {
      this.link = null;
      this.token = null;
    }
    this.savedHash = fingerprint;
    this.changed();
  }

  /**
   * A Save as completed to a file Excalibook may write, with the drawing as it was at
   * `fingerprint` when the write began under `generation`. That file becomes the link only if the
   * canvas is still that drawing; returns whether it did.
   */
  savedAs(file: SaveTarget, fingerprint: string, generation: number): boolean {
    if (generation !== this.gen) return false;
    this.resume = null;
    this.lost = false;
    this.unfiled = false;
    this.link = { uri: file.uri, name: file.name, place: file.place, version: file.version, kept: file.kept };
    this.token = file.token;
    this.savedHash = fingerprint;
    this.changed();
    return true;
  }

  /**
   * A save back to the linked file completed with the drawing as it was at `fingerprint` under
   * `generation` (any change of drawing changes the generation, and drops or replaces the token).
   * `version` is the file's content now.
   */
  savedBack(fingerprint: string, generation: number, version: string) {
    if (generation !== this.gen) return;
    this.savedHash = fingerprint;
    this.unfiled = false;
    if (this.link) this.link = { ...this.link, version };
    this.changed();
  }

  /** What Ctrl+S writes to without asking, or null: then it asks where to save. */
  saveTarget(): SaveTarget | null {
    return this.link && this.token ? { ...this.link, token: this.token } : null;
  }

  /** The linked file, if any (it may be waiting for write access after a restart). */
  linked(): Link | null {
    return this.link;
  }

  /** The linked file while Excalibook has no way to write it: not asked for yet, or lost when last tried. */
  unreachedLink(): Link | null {
    return this.token ? null : this.link;
  }

  /** The linked file when it couldn't be reached: Ctrl+S tries again, says so, and asks where to save. */
  lostLink(): Link | null {
    return this.lost ? this.link : null;
  }

  /** A save back started under `generation` found the file gone or closed to Excalibook: it is lost. */
  targetLost(generation: number) {
    if (generation !== this.gen || !this.link) return;
    this.token = null;
    this.lost = true;
  }

  /** A save back started under `generation` failed: the link goes, if the canvas is still that drawing. */
  saveBackFailed(generation: number) {
    if (generation === this.gen) this.unlink();
  }

  /** Forgets the link (a save back failed, the canvas became another drawing): the next Ctrl+S asks. */
  unlink() {
    this.lost = false;
    this.unfiled = false;
    if (!this.link && !this.token) return;
    this.link = null;
    this.token = null;
    this.changed();
  }

  /**
   * The canvas's shapes now (ids of the shapes not deleted), reported after any change, and read
   * again before anything that finishes later touches the link. A canvas that becomes empty is no
   * file's drawing any more (one that was empty already, an empty drawing just saved and renamed,
   * stays the drawing it was). A drawing with shapes followed by one sharing none of them was
   * replaced by a route the page didn't see. Either way: a new generation, and no link.
   */
  sceneChanged(shapes: readonly string[]) {
    const before = this.shapes;
    this.shapes = new Set(shapes);
    const emptied = before.size > 0 && shapes.length === 0;
    const replaced = before.size > 0 && shapes.length > 0 && !shapes.some((id) => before.has(id));
    if (!emptied && !replaced) return;
    this.gen++;
    this.resume = null;
    this.unlink();
  }

  /** Whether the drawing was saved before and its file is known not to hold it any more, or was never saved at all. */
  savedNowhere(): boolean {
    return this.savedHash === null;
  }

  /** Whether replacing the canvas would lose work that isn't saved to a file. */
  unsaved(fingerprint: string, empty: boolean): boolean {
    return !empty && fingerprint !== this.savedHash;
  }

  /** Whether an arriving file is the one the drawing is linked to (same address). */
  isLinkedFile(file: ArrivingFile): boolean {
    return !!file.uri && file.uri === this.link?.uri;
  }
}
