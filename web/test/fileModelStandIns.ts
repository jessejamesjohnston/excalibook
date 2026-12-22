// SPDX-License-Identifier: MIT
// The stand-ins the model test (fileModel.test.ts) runs the page against: files whose bytes carry
// real magic numbers, a canvas that behaves as Excalidraw does where the page meets it (reports
// changes after the fact, keeps deleted shapes, handles what the page leaves to it), and a shell
// that speaks the real messages and holds its answers until the sequence lets them through.
import { FILES, keepsAccess, outsideContent, startContent, type Content, type FileId, type Name } from "./fileModel";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A file's bytes for what it holds: real magic numbers, so whoever reads them decides by content. */
export function bytesOf(content: Content): Uint8Array {
  const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const join = (a: number[], s: string) => Uint8Array.from([...a, ...text(s)]);
  switch (content) {
    case "scene": return text('{"type":"excalidraw","version":2,"source":"test","elements":[]}');
    case "library": return text('{"type":"excalidrawlib","version":2,"libraryItems":[]}');
    case "png": return join(PNG, "IHDR plain picture IEND");
    case "pngScene": return join(PNG, "IHDR tEXtapplication/vnd.excalidraw+json {scene} IEND");
    case "jpeg": return join([0xff, 0xd8, 0xff, 0xe0], "JFIF photo");
    case "junk": return text("just some notes");
  }
}

export const MIME: Record<Name, string> = { "drawing.excalidraw": "", "photo.png": "image/png", "photo.jpg": "image/jpeg", "notes.txt": "text/plain" };

/** What a stand-in for Excalidraw's own readers makes of some bytes (Excalidraw sniffs too). */
export async function sniff(blob: Blob): Promise<Content> {
  const b = new Uint8Array(await blob.arrayBuffer());
  const s = String.fromCharCode(...b);
  if (PNG.every((x, i) => b[i] === x)) return s.includes("tEXtapplication/vnd.excalidraw+json") ? "pngScene" : "png";
  if (b[0] === 0xff && b[1] === 0xd8) return "jpeg";
  if (s.startsWith('{"type":"excalidrawlib"')) return "library";
  if (s.startsWith('{"type":"excalidraw"')) return "scene";
  return "junk";
}

export type Element = { id: string; type: "rectangle"; isDeleted: boolean; [k: string]: unknown };
const element = (id: string): Element => ({
  id, type: "rectangle", x: 0, y: 0, width: 10, height: 10, angle: 0, strokeColor: "#1e1e1e", backgroundColor: "transparent",
  fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null,
  roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, updated: 1, link: null, locked: false,
});

type State = { version: number; elements: Element[] };

/** Excalidraw, as far as the page meets it. */
export class FakeCanvas {
  state: State = { version: 0, elements: [] };
  history: State[] = [this.state];
  at = 0;
  name = "";
  /** A change Excalidraw hasn't reported yet: it reports after it renders, before the next input. */
  dirty = false;
  onScene: (elements: Element[]) => void = () => {};
  private ids = 0;
  /** The version each set of shapes was given, to recognize a drawing that comes back from storage. */
  private versions = new Map<string, number>([["", 0]]);
  constructor(private next: { n: number }) {}

  /** The shapes not deleted (storage doesn't bring deleted ones back). */
  private key(els: Element[]) {
    return els.filter((e) => !e.isDeleted).map((e) => e.id).sort().join(",");
  }
  live() {
    return this.state.elements.filter((e) => !e.isDeleted);
  }
  private set(elements: Element[], version: number, record = true) {
    this.state = { version, elements };
    this.versions.set(this.key(elements), version);
    if (record) {
      this.history = [...this.history.slice(0, this.at + 1), this.state];
      this.at = this.history.length - 1;
    }
    this.dirty = true;
  }
  private fresh() {
    return element(`el-${++this.ids}-${Math.random().toString(36).slice(2, 8)}`);
  }
  draw() { this.set([...this.state.elements, this.fresh()], this.next.n++); }
  deleteOne() {
    const live = this.live();
    if (live.length < 2) return;
    // The oldest shape goes, so no set of shapes left behind repeats an earlier drawing's.
    const first = live[0].id;
    this.set(this.state.elements.map((e) => (e.id === first ? { ...e, isDeleted: true } : e)), this.next.n++);
  }
  deleteAll() {
    if (!this.live().length) return;
    this.set(this.state.elements.map((e) => ({ ...e, isDeleted: true })), 0);
  }
  clear() { if (this.live().length) this.set([], 0); }
  undo() { if (this.at > 0) { this.state = this.history[--this.at]; this.dirty = true; } }
  redo() { if (this.at < this.history.length - 1) { this.state = this.history[++this.at]; this.dirty = true; } }
  /** Excalidraw loads a drawing by itself (its own drop handler, a pasted scene, a future route). */
  foreignReplace() { this.set([this.fresh()], this.next.n++); }
  insertImage() { this.draw(); }
  /** The page's replacement: a new drawing, and a new undo history (useFileCommands.ts clears it). */
  replace(name: string) {
    this.name = name;
    this.set([this.fresh()], this.next.n++, false);
    this.history = [this.state];
    this.at = 0;
  }
  /** The drawing put back from storage at startup. */
  load(elements: Element[], name: string) {
    this.name = name;
    this.state = { version: this.versions.get(this.key(elements)) ?? -1, elements };
    this.history = [this.state];
    this.at = 0;
    this.dirty = true;
  }
  deliver() {
    if (!this.dirty) return;
    this.dirty = false;
    this.onScene(this.state.elements);
  }
}

type Pending =
  | { kind: "batch"; id: string; file: FileId; yes: boolean }
  | { kind: "write"; token: string; file: FileId | undefined; works: boolean; expect: string; text: string; yes: boolean }
  | { kind: "resume"; id: string; uri: string };

/** The shell: dialogs answered as the sequence says, tokens, write access, and answers held until `complete`. */
export class FakeShell {
  listeners: ((e: MessageEvent) => void)[] = [];
  tokens = new Map<string, FileId>();
  persisted = new Set<FileId>();
  usable: Record<FileId, boolean> = { A: true, B: true, R: true, P: true, S: true };
  gone: Record<FileId, boolean> = { A: false, B: false, R: false, P: false, S: false };
  /** The page is starting: the write access it asks for is held; a command's is answered at once. */
  starting = false;
  pending: Pending[] = [];
  dialog: { file: FileId | null; yes?: boolean } = { file: null };
  /** During one action: whether the Save dialog showed, and which files a write was started on. */
  saveDialogShown = false;
  writes: FileId[] = [];
  /** What each file holds (a file's version is its content), and what a write replaced during one action. */
  contents: Record<FileId, string> = { A: startContent("A"), B: startContent("B"), R: startContent("R"), P: startContent("P"), S: startContent("S") };
  overwrote: { file: FileId; content: string } | null = null;
  private outsideWrites = 0;
  private upload: { token: string; expect: string; bytes: number[] } | null = null;
  private n = 0;

  install() {
    this.listeners = [];
    this.pending = [];
    (window as unknown as { excalibook: unknown }).excalibook = {
      postMessage: (m: string | ArrayBuffer) => this.fromPage(m),
      addEventListener: (_: string, l: (e: MessageEvent) => void) => this.listeners.push(l),
    };
  }
  say(m: object | ArrayBuffer) {
    const data = m instanceof ArrayBuffer ? m : JSON.stringify(m);
    for (const l of [...this.listeners]) l({ data } as MessageEvent);
  }
  /** The app ends in the middle of the write under way: the file holds neither drawing. */
  tear() {
    for (const p of this.pending) {
      if (p.kind !== "write" || !p.works || !p.file || this.contents[p.file] === p.text) continue;
      if (p.expect === "any" || p.expect === this.contents[p.file]) this.changeOutside(p.file);
    }
  }
  /** Something else writes the file. */
  changeOutside(f: FileId) {
    this.contents[f] = outsideContent(++this.outsideWrites);
  }
  private mint(f: FileId) {
    const token = `tok-${++this.n}`;
    this.tokens.set(token, f);
    return token;
  }
  private writable(f: FileId) {
    return FILES[f].writable && this.usable[f];
  }
  uri(f: FileId) {
    return `content://docs/${FILES[f].place}/${FILES[f].name}`;
  }
  private later(m: object) {
    setTimeout(() => this.say(m));
  }
  private fromPage(m: string | ArrayBuffer) {
    if (m instanceof ArrayBuffer) {
      this.upload?.bytes.push(...new Uint8Array(m));
      return;
    }
    const msg = JSON.parse(m);
    switch (msg.type) {
      case "pick.open":
        if (this.dialog.file === null) this.later({ type: "pick.done", id: msg.id, outcome: "canceled" });
        else this.pending.push({ kind: "batch", id: msg.id, file: this.dialog.file, yes: this.dialog.yes ?? true });
        break;
      case "pick.save": {
        this.saveDialogShown = true;
        const f = this.dialog.file;
        if (f === null) {
          this.later({ type: "pick.done", id: msg.id, outcome: "canceled" });
          break;
        }
        const token = this.writable(f) ? this.mint(f) : "";
        if (token) this.persisted.add(f);
        this.later({ type: "pick.done", id: msg.id, outcome: "picked", token, uri: token ? this.uri(f) : "", name: FILES[f].name, place: FILES[f].place, kept: String(!!token) });
        break;
      }
      case "file.resume":
        if (this.starting) this.pending.push({ kind: "resume", id: msg.id, uri: msg.uri });
        else setTimeout(() => this.resume(msg.id, msg.uri));
        break;
      case "file.check": {
        const f = this.tokens.get(msg.token);
        const there = f !== undefined && this.writable(f);
        this.later({ type: "file.checked", id: msg.id, state: there ? "found" : "lost", version: there ? this.contents[f] : "" });
        break;
      }
      case "writeback":
        this.upload = { token: msg.token, expect: msg.expect, bytes: [] };
        break;
      case "writeback.end": {
        const f = this.tokens.get(msg.token);
        const whole = this.upload?.token === msg.token;
        if (whole && f) this.writes.push(f);
        this.pending.push({
          kind: "write", token: msg.token, file: f, works: whole && f !== undefined && this.writable(f),
          expect: this.upload?.expect ?? "", text: String.fromCharCode(...(this.upload?.bytes ?? [])), yes: this.dialog.yes ?? true,
        });
        this.upload = null;
        break;
      }
      default:
        break;
    }
  }
  /** Lets one held answer through. Returns the person's answer to the question it may bring up. */
  complete(pick: number, ok: boolean): boolean | undefined {
    if (!this.pending.length) return undefined;
    const [p] = this.pending.splice(pick % this.pending.length, 1);
    if (p.kind === "write") {
      this.finishWrite(p, ok);
      return p.yes;
    }
    if (p.kind === "resume") {
      this.resume(p.id, p.uri);
      return undefined;
    }
    const token = this.writable(p.file) ? this.mint(p.file) : "";
    if (token && keepsAccess(p.file)) this.persisted.add(p.file);
    this.say({ type: "open.begin", pick: p.id });
    this.say({ type: "open.file", name: FILES[p.file].name, mime: "", token, uri: token ? this.uri(p.file) : "", place: FILES[p.file].place, version: token ? this.contents[p.file] : "",
      kept: String(!!token && keepsAccess(p.file)) });
    this.say(bytesOf(FILES[p.file].imageExport ? "pngScene" : "scene").slice().buffer);
    this.say({ type: "open.end" });
    return p.yes;
  }
  private resume(id: string, uri: string) {
    const f = (Object.keys(FILES) as FileId[]).find((k) => this.uri(k) === uri);
    const token = f && this.persisted.has(f) && this.writable(f) ? this.mint(f) : "";
    this.say({ type: "file.resumed", id, token, gone: String(!!f && this.gone[f]), name: f ? FILES[f].name : "", place: "" });
  }
  /** The shell's own rule (SaveWrite.java): written only over the version the page expects. */
  private finishWrite(p: Extract<Pending, { kind: "write" }>, ok: boolean) {
    const done = (m: object) => this.say({ type: "writeback.done", token: p.token, ...m });
    if (!p.works || !p.file) return done({ ok: "false", damaged: "false", why: "lost" });
    if (!ok) return done({ ok: "false", damaged: "false", why: "" });
    const before = this.contents[p.file];
    if (before !== p.text) {
      if (p.expect !== "any" && p.expect !== before) return done({ ok: "false", damaged: "false", why: "changed", version: before });
      this.overwrote = { file: p.file, content: before };
      this.contents[p.file] = p.text;
    }
    done({ ok: "true", version: p.text });
  }
}

export const settle = async (rounds = 4) => {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setTimeout(r, 0));
};
