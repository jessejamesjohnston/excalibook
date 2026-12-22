// SPDX-License-Identifier: MIT
// The page's one way to the Android shell: the message channel the shell injects as
// window.excalibook (docs/SHELL-SPEC.md, sections 4 and 5). This module only carries messages:
// files arriving in batches, the drawing's file dialogs and save backs, questions, and what Back
// and the window's color need. Which file a drawing belongs to is decided in drawingFile.ts and
// fileCommands.ts, never here. In an ordinary browser (Vite's dev server) the channel is absent
// and every function here does nothing harmful.

/**
 * A file on its way to the canvas: its name, type and bytes. The shell adds a token and the
 * file's address, folder and version (of its content), and whether Android keeps the write access
 * across restarts, only when Excalibook may write to it.
 */
export type Incoming = {
  name: string; mime: string; blob: Blob; token: string; uri?: string; place?: string; version?: string;
  kept?: boolean;
};

/** A yes-or-no question in the shell's own dialog, with the words for its two buttons. */
export type Question = { title: string; body: string; yes: string; no: string };

/** How a dialog the page asked for ended. */
export type Outcome = "picked" | "canceled" | "failed";

/** The message names and limits; test/protocol.json holds them for both sides' tests. */
export const PROTOCOL = {
  ready: "ready",
  overlay: "overlay",
  theme: "theme",
  ask: "ask",
  askDone: "ask.done",
  writeback: "writeback",
  writebackEnd: "writeback.end",
  writebackDone: "writeback.done",
  openBegin: "open.begin",
  openFile: "open.file",
  openFailed: "open.failed",
  openEnd: "open.end",
  openTaken: "open.taken",
  pickOpen: "pick.open",
  pickSave: "pick.save",
  pickDone: "pick.done",
  fileResume: "file.resume",
  fileResumed: "file.resumed",
  fileCheck: "file.check",
  fileChecked: "file.checked",
  linkOpen: "link.open",
  updateCheck: "update.check",
  updateWeekly: "update.weekly",
  updateQuery: "update.query",
  updateResult: "update.result",
  updateState: "update.state",
  textScale: "text.scale",
  layoutDir: "layout.dir",
  notifyAsk: "notify.ask",
  notifyNotNow: "notify.notnow",
  notifySettings: "notify.settings",
  releaseOpen: "release.open",
  chunkBytes: 4 * 1024 * 1024,
  maxFileBytes: 100 * 1024 * 1024,
} as const;

type Channel = {
  postMessage(message: string | ArrayBuffer): void;
  addEventListener(type: "message", listener: (e: MessageEvent) => void): void;
};

declare global {
  interface Window {
    /** The shell's channel; absent outside the app. */
    excalibook?: Channel;
  }
}

const channel: Channel | undefined = typeof window === "undefined" ? undefined : window.excalibook;

/** Whether the page runs inside the app (the shell's channel is there). */
export const inApp = channel !== undefined;

function send(message: Record<string, unknown>) {
  channel?.postMessage(JSON.stringify(message));
}

// Inside the app the page refuses service workers: everything it needs is in the APK already.
if (channel && typeof navigator !== "undefined" && navigator.serviceWorker) {
  Object.defineProperty(navigator.serviceWorker, "register", {
    configurable: true,
    value: () => Promise.reject(new DOMException("Excalibook needs no service worker", "NotSupportedError")),
  });
}

// ---- Messages from the shell ---------------------------------------------------------------

type Message = { type?: unknown; [key: string]: unknown };
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** The batch being received (with the pick it answers, if any), and the file whose bytes are arriving. */
let batch: { pick: string; files: Incoming[] } | null = null;
let receiving: (Omit<Incoming, "blob"> & { parts: ArrayBuffer[] }) | null = null;
let filesHandler: ((files: Incoming[]) => unknown) | null = null;

function finishFile() {
  if (batch && receiving) {
    const { parts, ...file } = receiving;
    batch.files.push({ ...file, blob: new Blob(parts, { type: file.mime }) });
  }
  receiving = null;
}

function endBatch() {
  finishFile();
  const { pick, files } = batch ?? { pick: "", files: [] };
  batch = null;
  if (pick) {
    // A file the person picked in Open. Taken only by the pick that asked for it. A batch with no
    // file in it is a file the shell couldn't read: it already said so, so the page adds nothing.
    const waiting = openAnswers.get(pick);
    openAnswers.delete(pick);
    waiting?.({ outcome: "picked", files });
    send({ type: PROTOCOL.openTaken, count: waiting ? files.length : 0 });
    return;
  }
  if (files.length) filesHandler?.(files);
  send({ type: PROTOCOL.openTaken, count: files.length });
}

function onMessage(e: MessageEvent) {
  if (e.data instanceof ArrayBuffer) {
    if (receiving) receiving.parts.push(e.data);
    return;
  }
  let m: Message;
  try {
    m = JSON.parse(e.data);
  } catch {
    return;
  }
  if (!m || typeof m !== "object") return;
  switch (m.type) {
    case PROTOCOL.openBegin:
      batch = { pick: str(m.pick), files: [] };
      receiving = null;
      break;
    case PROTOCOL.openFile:
      finishFile();
      receiving = {
        name: str(m.name) || "file", mime: str(m.mime), token: str(m.token),
        ...(str(m.token) && str(m.uri) ? { uri: str(m.uri), place: str(m.place), version: str(m.version), kept: m.kept === "true" } : {}), parts: [],
      };
      break;
    case PROTOCOL.openFailed:
      // The shell couldn't read this file to the end: what arrived of it is dropped.
      receiving = null;
      break;
    case PROTOCOL.openEnd:
      endBatch();
      break;
    case PROTOCOL.pickDone:
      pickDone(m);
      break;
    case PROTOCOL.fileResumed: {
      const waiting = resumeAnswers.get(str(m.id));
      resumeAnswers.delete(str(m.id));
      waiting?.({ token: str(m.token), gone: m.gone === "true", name: str(m.name), place: str(m.place) });
      break;
    }
    case PROTOCOL.fileChecked: {
      const waiting = checkAnswers.get(str(m.id));
      checkAnswers.delete(str(m.id));
      waiting?.(fileCheck(m));
      break;
    }
    case PROTOCOL.writebackDone:
      saveDone.get(str(m.token))?.(saveResult(m));
      break;
    case PROTOCOL.updateResult:
      updateListeners.answer?.(updateAnswer(m));
      break;
    case PROTOCOL.textScale:
      applyTextScale(m.scale);
      break;
    case PROTOCOL.layoutDir:
      applyLayoutDir(m.dir);
      break;
    case PROTOCOL.updateState:
      updateListeners.state?.({
        weekly: m.weekly === "true",
        notifications: m.notifications === "on" || m.notifications === "ask" ? m.notifications : "off",
        askOwed: m.askOwed === "true",
      });
      break;
    case PROTOCOL.askDone:
      answers.get(str(m.id))?.(m.yes === "true");
      answers.delete(str(m.id));
      break;
    default:
      break;
  }
}

channel?.addEventListener("message", onMessage);

/**
 * Registers the handler for files opened with or shared to the app, and tells the shell the
 * page is ready for them. Each batch arrives as one call with every file whole, in order; a file
 * the shell couldn't read to the end never arrives. The shell starts Back afresh at ready, so
 * something already open (the startup notice) is reported again after it.
 */
export function receiveFiles(handler: (files: Incoming[]) => unknown) {
  filesHandler = handler;
  send({ type: PROTOCOL.ready });
  readySent = true;
  for (const m of afterReady.splice(0)) send(m);
  if (lastOverlay) send({ type: PROTOCOL.overlay, open: true });
}

/** Whether the page has said ready: the shell answers only a page that has. */
let readySent = false;
/** Requests made while the page starts, sent right after ready so their answers reach it. */
const afterReady: Record<string, unknown>[] = [];

// ---- The drawing's file dialogs ---------------------------------------------------------------

/** What Open's dialog gave: the picked file, or how it ended without one. */
export type OpenAnswer = { outcome: "picked"; files: Incoming[] } | { outcome: "canceled" | "failed" };
/** What Save as's dialog gave: a file to write (a token only when Excalibook may), or how it ended. */
export type SaveAnswer =
  | { outcome: "picked"; token: string; uri: string; name: string; place: string; kept: boolean }
  | { outcome: "canceled" | "failed" };

const openAnswers = new Map<string, (a: OpenAnswer) => void>();
const saveAnswers = new Map<string, (a: SaveAnswer) => void>();

function pickDone(m: Message) {
  const id = str(m.id);
  const outcome = str(m.outcome) as Outcome;
  const open = openAnswers.get(id);
  const save = saveAnswers.get(id);
  openAnswers.delete(id);
  saveAnswers.delete(id);
  if (outcome !== "picked") {
    const ended = outcome === "canceled" ? "canceled" : "failed";
    open?.({ outcome: ended });
    save?.({ outcome: ended });
    return;
  }
  // An Open that picked a file answers with the file's batch instead.
  open?.({ outcome: "failed" });
  save?.({ outcome: "picked", token: str(m.token), uri: str(m.uri), name: str(m.name), place: str(m.place),
    kept: m.kept === "true" });
}

/** Asks the shell for the system's Open dialog; the answer carries `id` back, and only it is taken. */
export function requestOpen(id: string): Promise<OpenAnswer> {
  return new Promise((resolve) => {
    openAnswers.set(id, resolve);
    send({ type: PROTOCOL.pickOpen, id });
  });
}

/** Asks the shell for the system's Save dialog with a suggested name; the answer carries `id` back. */
export function requestSaveTarget(id: string, name: string): Promise<SaveAnswer> {
  return new Promise((resolve) => {
    saveAnswers.set(id, resolve);
    send({ type: PROTOCOL.pickSave, id, name });
  });
}

// ---- After a restart: write access to the drawing's file ------------------------------------

/** The shell's answer: a token ("" when the file can't be reached), whether the provider says it is gone, its name and folder. */
export type ResumeAnswer = { token: string; gone: boolean; name: string; place: string };
const resumeAnswers = new Map<string, (a: ResumeAnswer) => void>();

/** Asks the shell for write access to the file at `uri` again (it kept the grant, if it could). */
export function requestResume(id: string, uri: string): Promise<ResumeAnswer> {
  return new Promise((resolve) => {
    resumeAnswers.set(id, resolve);
    const request = { type: PROTOCOL.fileResume, id, uri };
    if (readySent) send(request);
    else afterReady.push(request);
  });
}

/** What the shell finds at a file it gave a token for: its version now, nothing it can reach, or an error. */
export type FileCheck = { state: "found"; version: string } | { state: "lost" } | { state: "failed" };
const checkAnswers = new Map<string, (c: FileCheck) => void>();
let checks = 0;

/** The shell's answer, read strictly: anything it doesn't say plainly is an error. */
function fileCheck(m: Message): FileCheck {
  if (m.state === "found" && str(m.version)) return { state: "found", version: str(m.version) };
  return m.state === "lost" ? { state: "lost" } : { state: "failed" };
}

/** Asks what the file behind `token` holds now. Writes nothing. */
export function checkFile(token: string): Promise<FileCheck> {
  const id = `c${++checks}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve) => {
    checkAnswers.set(id, resolve);
    send({ type: PROTOCOL.fileCheck, id, token });
  });
}

// ---- Saving back ----------------------------------------------------------------------------

/**
 * How a save back ended. "saved": written, and the file's version now. "changed": nothing was
 * written, because the file isn't the version the save expected; the version it is. "lost": nothing
 * was written, because the file is gone or closed to Excalibook. "failed": not written, and
 * whether the file may be damaged.
 */
export type SaveResult =
  | { end: "saved" | "changed"; version: string }
  | { end: "lost" }
  | { end: "failed"; damaged: boolean };

/** What a save back expects of a file the person just chose in the Save dialog: anything. */
export const ANY_VERSION = "any";

/** The shell's answer, read strictly: anything it doesn't say plainly is a failed save. */
function saveResult(m: Message): SaveResult {
  if (m.ok === "true") return { end: "saved", version: str(m.version) };
  if (m.why === "changed" && str(m.version)) return { end: "changed", version: str(m.version) };
  if (m.why === "lost") return { end: "lost" };
  return { end: "failed", damaged: m.damaged === "true" };
}

const saveDone = new Map<string, (r: SaveResult) => void>();
/** Saves go one at a time: a transfer starts only after the one before has its answer. */
let saveQueue: Promise<unknown> = Promise.resolve();

/**
 * Sends one save to the file behind `token` and resolves with the shell's answer. The shell writes
 * only when the file's content is still the version `expect`, or whatever it is with ANY_VERSION.
 */
export function saveBack(token: string, blob: Blob, expect: string): Promise<SaveResult> {
  const run = saveQueue.then(async () => {
    const bytes = await blob.arrayBuffer();
    const answer = new Promise<SaveResult>((resolve) => saveDone.set(token, resolve));
    send({ type: PROTOCOL.writeback, token, size: bytes.byteLength, expect });
    for (let at = 0; at < bytes.byteLength; at += PROTOCOL.chunkBytes) {
      channel?.postMessage(bytes.slice(at, at + PROTOCOL.chunkBytes));
    }
    send({ type: PROTOCOL.writebackEnd, token });
    try {
      return await answer;
    } finally {
      saveDone.delete(token);
    }
  });
  saveQueue = run.catch(() => {});
  return run;
}

// ---- Questions, Back and the window's color ---------------------------------------------------

const answers = new Map<string, (yes: boolean) => void>();
let questions = 0;

/** Asks in the shell's dialog and resolves with the answer; the browser's confirm outside the app. */
export function ask(question: Question): Promise<boolean> {
  if (!channel) return Promise.resolve(window.confirm(`${question.title}\n\n${question.body}`));
  const id = `q${++questions}-${Math.random().toString(36).slice(2)}`;
  return new Promise((resolve) => {
    answers.set(id, resolve);
    send({ type: PROTOCOL.ask, id, ...question });
  });
}

let lastOverlay: boolean | null = null;

/** Tells the shell whether something is open that Back should close first, once per change. */
export function reportOverlay(open: boolean) {
  if (open === lastOverlay) return;
  lastOverlay = open;
  send({ type: PROTOCOL.overlay, open });
}

let lastColor: string | null = null;

/** Tells the shell the canvas's color, for the window and its bars, once per change. */
export function reportColor(color: string) {
  if (color === lastColor) return;
  lastColor = color;
  send({ type: PROTOCOL.theme, color });
}

/** Hands the shell a link to open outside (outbound.ts decided it may); the shell checks again. */
export function openLink(url: string) {
  send({ type: PROTOCOL.linkOpen, url });
}

/**
 * The system font scale, for the app's own text (Settings, its notices, the startup notice, the
 * message bar): app.css multiplies each of their sizes by --xb-font-scale. Excalidraw's editor keeps its
 * size, since its toolbar and hints are fixed-size and overlap when scaled (the shell pins the
 * WebView's own text zoom). Kept between 0.5 and 3; anything else is ignored.
 */
export function applyTextScale(v: unknown): void {
  const n = Number(str(v));
  if (str(v) === "" || !Number.isFinite(n)) return;
  document.documentElement.style.setProperty("--xb-font-scale", String(Math.min(3, Math.max(0.5, n))));
}

/**
 * The system's layout direction for the app's own UI: app.css lays out Settings and the startup
 * notice right to left under data-xb-dir="rtl". Excalidraw's editor keeps its own direction.
 */
export function applyLayoutDir(v: unknown): void {
  document.documentElement.dataset.xbDir = str(v) === "rtl" ? "rtl" : "ltr";
}

// ---- Updates (Settings, About) -----------------------------------------------------------------
// The shell makes the one request, keeps the weekly switch and opens the release page; the page
// only asks and shows the answer. Nothing here carries an address.

/** What a check found: a newer version, the latest already, no release yet, no connection, or a failure. */
export type UpdateOutcome = "available" | "latest" | "none" | "offline" | "failed";
/** With the bar's times the shell reads from Android's accessibility settings, when it sends them. */
export type UpdateAnswer = { outcome: UpdateOutcome; version: string; shortMs?: number; longMs?: number };
/**
 * Notifications: on, Android would ask, or off (refused for good, or off in Android's Settings).
 * askOwed: the sentence before Android's question is owed (switch on, Android would ask, and
 * neither Not now nor Continue chosen since the switch was turned on); the shell keeps it.
 */
export type UpdateState = { weekly: boolean; notifications: "on" | "ask" | "off"; askOwed?: boolean };

const OUTCOMES: readonly string[] = ["available", "latest", "none", "offline", "failed"];

/** The shell's answer, read strictly: only a plain version number is ever shown. */
function updateAnswer(m: Message): UpdateAnswer {
  const times = { ...ms("shortMs", m.shortMs), ...ms("longMs", m.longMs) };
  const outcome = OUTCOMES.includes(str(m.outcome)) ? (str(m.outcome) as UpdateOutcome) : "failed";
  if (outcome !== "available") return { outcome, version: "", ...times };
  const version = str(m.version);
  return /^\d{1,9}(\.\d{1,9}){0,3}$/.test(version) ? { outcome, version, ...times } : { outcome: "failed", version: "", ...times };
}

/** A time in milliseconds the shell sent, kept between 1 s and 10 min; nothing when it sent none. */
function ms(key: "shortMs" | "longMs", v: unknown): Partial<Record<"shortMs" | "longMs", number>> {
  const n = Number(str(v));
  return str(v) !== "" && Number.isFinite(n) ? { [key]: Math.min(600000, Math.max(1000, Math.round(n))) } : {};
}

const updateListeners: { answer?: (a: UpdateAnswer) => void; state?: (s: UpdateState) => void } = {};

/** What Settings' update row asks of the shell; tests pass their own. */
export type UpdatesChannel = {
  /** Registers for answers and the switch's state; returns the function that stops listening. */
  listen(answer: (a: UpdateAnswer) => void, state: (s: UpdateState) => void): () => void;
  check(): void;
  setWeekly(on: boolean): void;
  query(): void;
  askNotifications(): void;
  /** Not now on the sentence; the shell remembers it until the switch is turned on again. */
  notNow(): void;
  openNotificationSettings(): void;
  openRelease(): void;
};

export const updates: UpdatesChannel = {
  listen(answer, state) {
    updateListeners.answer = answer;
    updateListeners.state = state;
    return () => {
      if (updateListeners.answer === answer) updateListeners.answer = undefined;
      if (updateListeners.state === state) updateListeners.state = undefined;
    };
  },
  check: () => send({ type: PROTOCOL.updateCheck }),
  setWeekly: (on) => send({ type: PROTOCOL.updateWeekly, on }),
  query: () => send({ type: PROTOCOL.updateQuery }),
  askNotifications: () => send({ type: PROTOCOL.notifyAsk }),
  notNow: () => send({ type: PROTOCOL.notifyNotNow }),
  openNotificationSettings: () => send({ type: PROTOCOL.notifySettings }),
  openRelease: () => send({ type: PROTOCOL.releaseOpen }),
};
