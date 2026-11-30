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
// - "Saved" is the drawing's fingerprint at its last completed Open or Save, kept in the record.
// - Any doubt (the shell can't give write access back, a save back fails) unlinks: Ctrl+S asks.

/** Where a linked file is: its address for the shell, and its name and folder for people. */
export type Link = { uri: string; name: string; place: string };

/** What the drawing's record keeps about its file. */
export type FileRecord = { link: Link | null; savedHash: string | null };

/** A file as it arrives: with a token and address only when Excalibook may write to it. */
export type ArrivingFile = { name: string; token: string; uri?: string; place?: string };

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
  private savedHash: string | null = null;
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
    this.token = null;
    return this.link?.uri ?? null;
  }

  /** Starts a request to get write access back for the linked file; returns its id. */
  beginResume(): string {
    this.resume = newRequestId();
    return this.resume;
  }

  /** The shell's answer to a resume: a token, or "" when the file can't be written any more. */
  resumed(id: string, token: string) {
    if (id !== this.resume) return;
    this.resume = null;
    if (token) {
      this.token = token;
      return;
    }
    this.unlink();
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
    if (file && file.token && file.uri) {
      this.link = { uri: file.uri, name: file.name, place: file.place ?? "" };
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
    this.link = { uri: file.uri, name: file.name, place: file.place };
    this.token = file.token;
    this.savedHash = fingerprint;
    this.changed();
    return true;
  }

  /**
   * A save back to the linked file completed with the drawing as it was at `fingerprint` under
   * `generation` (any change of drawing changes the generation, and drops or replaces the token).
   */
  savedBack(fingerprint: string, generation: number) {
    if (generation !== this.gen) return;
    this.savedHash = fingerprint;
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

  /** A save back started under `generation` failed: the link goes, if the canvas is still that drawing. */
  saveBackFailed(generation: number) {
    if (generation === this.gen) this.unlink();
  }

  /** Forgets the link (a save back failed, the file is gone): the next Ctrl+S asks. */
  unlink() {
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

  /** Whether replacing the canvas would lose work that isn't saved to a file. */
  unsaved(fingerprint: string, empty: boolean): boolean {
    return !empty && fingerprint !== this.savedHash;
  }

  /** Whether an arriving file is the one the drawing is linked to (same address). */
  isLinkedFile(file: ArrivingFile): boolean {
    return !!file.uri && file.uri === this.link?.uri;
  }
}
