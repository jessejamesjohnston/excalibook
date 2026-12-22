// SPDX-License-Identifier: MIT
// The page's side of the channel to the app, against a fake app: the
// messages the shell (EditorActivity) sends, in the order it sends them.
import { beforeEach, describe, expect, test, vi } from "vitest";
import css from "../src/app.css?raw";

type Android = typeof import("../src/android");

/** A stand-in for the app's WebMessageListener. */
class FakeApp {
  sent: (string | ArrayBuffer)[] = [];
  private listeners: ((e: MessageEvent) => void)[] = [];
  postMessage(m: string | ArrayBuffer) {
    this.sent.push(m);
  }
  addEventListener(_: "message", l: (e: MessageEvent) => void) {
    this.listeners.push(l);
  }
  /** A message from the app to the page. */
  say(message: Record<string, unknown> | ArrayBuffer) {
    const data = message instanceof ArrayBuffer ? message : JSON.stringify(message);
    for (const l of this.listeners) l({ data } as MessageEvent);
  }
  messages() {
    return this.sent.filter((m): m is string => typeof m === "string").map((m) => JSON.parse(m));
  }
}

let app: FakeApp;
let android: Android;

beforeEach(async () => {
  vi.resetModules();
  app = new FakeApp();
  window.excalibook = app;
  // jsdom has no service workers; the page's refusal needs one to replace.
  Object.defineProperty(navigator, "serviceWorker", {
    value: { register: () => Promise.resolve() },
    configurable: true,
  });
  android = await import("../src/android");
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("saving back to the file behind a token", () => {
  test("the bytes go with the token, then the end marker, and the answer comes back", async () => {
    const result = android.saveBack("tok-1", new Blob(["new drawing"]), "v1");
    await flush();
    expect(app.messages()).toEqual([{ type: "writeback", token: "tok-1", size: 11, expect: "v1" }, { type: "writeback.end", token: "tok-1" }]);
    app.say({ type: "writeback.done", token: "tok-1", ok: "true", version: "v2" });
    expect(await result).toEqual({ end: "saved", version: "v2" });
  });

  test("a save the app couldn't write says so, and whether the file may be damaged", async () => {
    const plain = android.saveBack("tok-1", new Blob(["x"]), "v1");
    await flush();
    app.say({ type: "writeback.done", token: "tok-1", ok: "false" });
    expect(await plain).toEqual({ end: "failed", damaged: false });
    const damaged = android.saveBack("tok-1", new Blob(["x"]), "v1");
    await flush();
    app.say({ type: "writeback.done", token: "tok-1", ok: "false", damaged: "true" });
    expect(await damaged).toEqual({ end: "failed", damaged: true });
  });

  test("a file that changed comes back with the version it is, a file gone as lost, and an answer that says neither as failed", async () => {
    const answers = [
      [{ why: "changed", version: "v9" }, { end: "changed", version: "v9" }],
      [{ why: "changed" }, { end: "failed", damaged: false }],
      [{ why: "lost" }, { end: "lost" }],
      [{ why: "something new" }, { end: "failed", damaged: false }],
    ] as const;
    for (const [answer, want] of answers) {
      const result = android.saveBack("tok-1", new Blob(["x"]), "v1");
      await flush();
      app.say({ type: "writeback.done", token: "tok-1", ok: "false", damaged: "false", ...answer });
      expect(await result).toEqual(want);
    }
  });

  test("two saves are sent one after the other, never interleaved", async () => {
    const a = android.saveBack("ta", new Blob(["A"]), "v1");
    const b = android.saveBack("tb", new Blob(["B"]), "v1");
    await flush();
    expect(app.messages().map((m) => `${m.type} ${m.token}`)).toEqual(["writeback ta", "writeback.end ta"]);
    app.say({ type: "writeback.done", token: "ta", ok: "true" });
    await a;
    await flush();
    app.say({ type: "writeback.done", token: "tb", ok: "true" });
    await b;
    expect(app.messages().map((m) => `${m.type} ${m.token}`)).toEqual([
      "writeback ta", "writeback.end ta", "writeback tb", "writeback.end tb",
    ]);
  });
});

describe("files the app hands to the page", () => {
  // (Built with the page's own ArrayBuffer: jsdom's TextEncoder returns another realm's.)
  const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0)).buffer;

  test("the page tells the app it is ready once it can take files", () => {
    android.receiveFiles(() => {});
    expect(app.messages()).toEqual([{ type: "ready" }]);
  });

  test("a batch arrives as one call, each file whole, in order, and is acknowledged", async () => {
    const got: { name: string; mime: string; token: string; text: string }[][] = [];
    const texts: Promise<void>[] = [];
    android.receiveFiles((files) => {
      const batch: (typeof got)[number] = [];
      got.push(batch);
      for (const f of files) texts.push(f.blob.text().then((text) => void batch.push({ name: f.name, mime: f.mime, token: f.token, text })));
    });
    app.say({ type: "open.begin" });
    app.say({ type: "open.file", name: "a.excalidraw", mime: "application/json", token: "t-a" });
    app.say(bytes("first "));
    app.say(bytes("half"));
    app.say({ type: "open.file", name: "b.png", mime: "image/png" });
    app.say(bytes("png"));
    app.say({ type: "open.end" });
    await Promise.all(texts);
    expect(got).toEqual([[
      { name: "a.excalidraw", mime: "application/json", token: "t-a", text: "first half" },
      { name: "b.png", mime: "image/png", token: "", text: "png" },
    ]]);
    expect(app.messages().at(-1)).toEqual({ type: "open.taken", count: 2 });
  });

  test("a batch that starts again drops what came before", async () => {
    const names: string[][] = [];
    android.receiveFiles((files) => void names.push(files.map((f) => f.name)));
    app.say({ type: "open.begin" });
    app.say({ type: "open.file", name: "stale.excalidraw" });
    app.say({ type: "open.begin" });
    app.say({ type: "open.file", name: "fresh.excalidraw" });
    app.say({ type: "open.end" });
    expect(names).toEqual([["fresh.excalidraw"]]);
  });

  test("an empty batch is acknowledged without calling the page", () => {
    const handler = vi.fn();
    android.receiveFiles(handler);
    app.say({ type: "open.begin" });
    app.say({ type: "open.end" });
    expect(handler).not.toHaveBeenCalled();
    expect(app.messages().at(-1)).toEqual({ type: "open.taken", count: 0 });
  });

  test("a file with no name or type gets a placeholder name", async () => {
    let file: { name: string; mime: string } | undefined;
    android.receiveFiles((files) => void (file = files[0]));
    app.say({ type: "open.begin" });
    app.say({ type: "open.file" });
    app.say({ type: "open.end" });
    expect(file).toMatchObject({ name: "file", mime: "" });
  });

  test("messages that aren't JSON, or of an unknown type, are ignored", () => {
    const handler = vi.fn();
    android.receiveFiles(handler);
    for (const l of (app as unknown as { listeners: ((e: MessageEvent) => void)[] }).listeners) {
      l({ data: "not json" } as MessageEvent);
    }
    app.say({ type: "something.else" });
    expect(handler).not.toHaveBeenCalled();
  });

  test("a file the app may write to arrives with its token, address and folder; one it may not, with none", async () => {
    const got: import("../src/android").Incoming[] = [];
    android.receiveFiles((files) => void got.push(...files));
    app.say({ type: "open.begin" });
    app.say({ type: "open.file", name: "a.excalidraw", mime: "", token: "t", uri: "content://docs/a", place: "Download" });
    app.say({ type: "open.file", name: "b.excalidraw", mime: "", token: "", uri: "content://docs/b", place: "Shared" });
    app.say({ type: "open.end" });
    expect(got.map(({ name, token, uri, place }) => ({ name, token, uri, place }))).toEqual([
      { name: "a.excalidraw", token: "t", uri: "content://docs/a", place: "Download" },
      { name: "b.excalidraw", token: "", uri: undefined, place: undefined },
    ]);
  });
});

describe("window state the app follows", () => {
  test("the system font scale sizes the app's own text, kept between 0.5 and 3; nonsense is ignored", () => {
    const scale = () => document.documentElement.style.getPropertyValue("--xb-font-scale");
    app.say({ type: "text.scale", scale: "1.3" });
    expect(scale()).toBe("1.3");
    app.say({ type: "text.scale", scale: "2.0" });
    expect(scale()).toBe("2");
    app.say({ type: "text.scale", scale: "9" });
    expect(scale()).toBe("3");
    app.say({ type: "text.scale", scale: "big" });
    expect(scale()).toBe("3");
    app.say({ type: "text.scale", scale: "1" });
    expect(scale()).toBe("1");
  });

  test("the system's layout direction reaches the app's own UI; anything but rtl is ltr", () => {
    app.say({ type: "layout.dir", dir: "rtl" });
    expect(document.documentElement.dataset.xbDir).toBe("rtl");
    app.say({ type: "layout.dir", dir: "sideways" });
    expect(document.documentElement.dataset.xbDir).toBe("ltr");
    app.say({ type: "layout.dir", dir: "rtl" });
    app.say({ type: "layout.dir", dir: "ltr" });
    expect(document.documentElement.dataset.xbDir).toBe("ltr");
  });

  test("app.css mirrors for right to left: logical spacing only, with the arrows and the thumb flipped", () => {
    // Physical sides only where they are symmetric (left and right together) or Excalidraw's own.
    const physical = css.match(/(padding|margin)-(left|right):[^;]*;|text-align: (left|right);/g) ?? [];
    expect(physical).toEqual([]);
    expect(css).toMatch(/:root\[data-xb-dir="rtl"\] :is\(\.xb-page, \.xb-notice\) \{\s*direction: rtl;\s*--xb-flip: -1;/);
    for (const icon of ["arrow_back", "chevron_right", "open_in_new"]) expect(css).toContain(`[data-icon="${icon}"]`);
    expect(css.match(/translateX\(calc\(-?10px \* var\(--xb-flip, 1\)\)\)/g)).toHaveLength(2);
  });

  test("every text size in app.css follows the font scale (only the app's own UI is styled there)", () => {
    const sizes = css.match(/(font-size|line-height|font):[^;]*;/g) ?? [];
    const fixed = sizes.filter((d) => /\d(px|rem)/.test(d) && !/var\(--xb-font-scale, 1\)/.test(d));
    expect(sizes.length).toBeGreaterThan(20);
    expect(fixed).toEqual([]);
  });

  test("Back is told when something opens or closes, once per change", () => {
    android.reportOverlay(true);
    android.reportOverlay(true);
    android.reportOverlay(false);
    expect(app.messages()).toEqual([{ type: "overlay", open: true }, { type: "overlay", open: false }]);
  });

  test("something open before ready (the startup notice) is reported again after it, since ready starts Back afresh", () => {
    android.reportOverlay(true);
    android.receiveFiles(() => {});
    expect(app.messages()).toEqual([{ type: "overlay", open: true }, { type: "ready" }, { type: "overlay", open: true }]);
  });

  test("write access asked back while the page starts goes out right after ready, so its answer reaches the page", () => {
    void android.requestResume("r-early", "content://docs/plan");
    expect(app.messages()).toEqual([]);
    android.receiveFiles(() => {});
    expect(app.messages()).toEqual([{ type: "ready" }, { type: "file.resume", id: "r-early", uri: "content://docs/plan" }]);
  });

  test("nothing open before ready sends only ready", () => {
    android.receiveFiles(() => {});
    expect(app.messages()).toEqual([{ type: "ready" }]);
  });

  test("the caption bar color is sent once per change", () => {
    android.reportColor("#121212");
    android.reportColor("#121212");
    android.reportColor("#ffffff");
    expect(app.messages()).toEqual([{ type: "theme", color: "#121212" }, { type: "theme", color: "#ffffff" }]);
  });

  test("service workers are refused: everything is local already", async () => {
    await expect(navigator.serviceWorker.register("/sw.js")).rejects.toMatchObject({ name: "NotSupportedError" });
  });
});

describe("questions in the app's own dialog", () => {
  test("the app gets the question with its verbs, and its answer comes back", async () => {
    const answer = android.ask({ title: 'Open "a.excalidraw"?', body: "Changes will be lost", yes: "Open", no: "Cancel" });
    const sent = app.messages().at(-1);
    expect(sent).toMatchObject({ type: "ask", title: 'Open "a.excalidraw"?', body: "Changes will be lost", yes: "Open", no: "Cancel" });
    app.say({ type: "ask.done", id: sent.id, yes: "true" });
    expect(await answer).toBe(true);
  });

  test("two questions get their own answers", async () => {
    const first = android.ask({ title: "A?", body: "", yes: "Yes", no: "No" });
    const second = android.ask({ title: "B?", body: "", yes: "Yes", no: "No" });
    const [a, b] = app.messages().slice(-2);
    app.say({ type: "ask.done", id: b.id, yes: "false" });
    app.say({ type: "ask.done", id: a.id, yes: "true" });
    expect([await first, await second]).toEqual([true, false]);
  });
});

describe("a file the app couldn't read to the end", () => {
  const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0)).buffer;

  test("is dropped, and the rest of the batch still arrives", async () => {
    const got: string[][] = [];
    android.receiveFiles((files) => void got.push(files.map((f) => f.name)));
    app.say({ type: "open.begin" });
    app.say({ type: "open.file", name: "broken.excalidraw", mime: "", token: "t-1" });
    app.say(bytes("half of it"));
    app.say({ type: "open.failed" });
    app.say({ type: "open.file", name: "whole.png", mime: "image/png", token: "" });
    app.say(bytes("png"));
    app.say({ type: "open.end" });
    expect(got).toEqual([["whole.png"]]);
    expect(app.messages().at(-1)).toEqual({ type: "open.taken", count: 1 });
  });

  test("alone in its batch, never reaches the page", () => {
    const handler = vi.fn();
    android.receiveFiles(handler);
    app.say({ type: "open.begin" });
    app.say({ type: "open.file", name: "broken.excalidraw" });
    app.say(bytes("part"));
    app.say({ type: "open.failed" });
    app.say({ type: "open.end" });
    expect(handler).not.toHaveBeenCalled();
    expect(app.messages().at(-1)).toEqual({ type: "open.taken", count: 0 });
  });
});

describe("the drawing's file dialogs", () => {
  const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0)).buffer;

  test("Open's answer is the batch carrying the pick's id; it never goes to the files handler", async () => {
    const handler = vi.fn();
    android.receiveFiles(handler);
    const answer = android.requestOpen("pick-1");
    expect(app.messages().at(-1)).toEqual({ type: "pick.open", id: "pick-1" });
    app.say({ type: "open.begin", pick: "pick-1" });
    app.say({ type: "open.file", name: "plan.excalidraw", mime: "", token: "t1", uri: "content://docs/plan", place: "Download" });
    app.say(bytes("{}"));
    app.say({ type: "open.end" });
    const a = await answer;
    expect(a.outcome).toBe("picked");
    expect(a.outcome === "picked" && a.files.map((f) => [f.name, f.token, f.uri])).toEqual([["plan.excalidraw", "t1", "content://docs/plan"]]);
    expect(handler).not.toHaveBeenCalled();
  });

  test("a picked file the app couldn't read answers with no file (the app already said why)", async () => {
    const answer = android.requestOpen("pick-3");
    app.say({ type: "open.begin", pick: "pick-3" });
    app.say({ type: "open.file", name: "plan.excalidraw", mime: "", token: "", uri: "", place: "" });
    app.say({ type: "open.failed" });
    app.say({ type: "open.end" });
    expect(await answer).toEqual({ outcome: "picked", files: [] });
  });

  test("an answer with another id is dropped, whatever the file's name", async () => {
    const handler = vi.fn();
    android.receiveFiles(handler);
    let settled = false;
    void android.requestOpen("pick-2").then(() => (settled = true));
    app.say({ type: "open.begin", pick: "pick-old" });
    app.say({ type: "open.file", name: "plan.excalidraw", mime: "", token: "t-old", uri: "content://docs/other", place: "Documents" });
    app.say({ type: "open.end" });
    app.say({ type: "pick.done", id: "pick-old", outcome: "canceled" });
    await flush();
    expect(settled).toBe(false);
    expect(handler).not.toHaveBeenCalled();
    expect(app.messages().at(-1)).toEqual({ type: "open.taken", count: 0 });
  });

  test("a canceled or failed dialog says so, and its id is used up", async () => {
    const canceled = android.requestOpen("p-c");
    app.say({ type: "pick.done", id: "p-c", outcome: "canceled" });
    expect(await canceled).toEqual({ outcome: "canceled" });
    const failed = android.requestSaveTarget("p-f", "plan.excalidraw");
    app.say({ type: "pick.done", id: "p-f", outcome: "failed" });
    expect(await failed).toEqual({ outcome: "failed" });
  });

  test("Save as's answer carries the file to write, with a token only when the app may", async () => {
    const answer = android.requestSaveTarget("p-s", "plan.excalidraw");
    expect(app.messages().at(-1)).toEqual({ type: "pick.save", id: "p-s", name: "plan.excalidraw" });
    app.say({ type: "pick.done", id: "p-s", outcome: "picked", token: "t", uri: "content://docs/plan", name: "plan.excalidraw", place: "Download", kept: "true" });
    expect(await answer).toEqual({ outcome: "picked", token: "t", uri: "content://docs/plan", name: "plan.excalidraw", place: "Download", kept: true });
  });

  test("an answer for an id no request waits for is dropped; the waiting request still gets its own", async () => {
    let got: unknown = null;
    void android.requestSaveTarget("p-x", "a.excalidraw").then((a) => (got = a));
    app.say({ type: "pick.done", id: "p-other", outcome: "picked", token: "t", uri: "content://x", name: "a", place: "" });
    await flush();
    expect(got).toBeNull();
    app.say({ type: "pick.done", id: "p-x", outcome: "canceled" });
    await flush();
    expect(got).toEqual({ outcome: "canceled" });
  });

  test("after a restart, write access is asked back by address and answered by id", async () => {
    android.receiveFiles(() => {});
    const answer = android.requestResume("r-1", "content://docs/plan");
    expect(app.messages().at(-1)).toEqual({ type: "file.resume", id: "r-1", uri: "content://docs/plan" });
    app.say({ type: "file.resumed", id: "r-other", token: "wrong", name: "x", place: "" });
    app.say({ type: "file.resumed", id: "r-1", token: "t", name: "plan.excalidraw", place: "Download" });
    expect(await answer).toEqual({ token: "t", gone: false, name: "plan.excalidraw", place: "Download" });
    const checked = android.checkFile("tok-1");
    const { id } = app.messages().at(-1) as { id: string };
    expect(app.messages().at(-1)).toEqual({ type: "file.check", id, token: "tok-1" });
    app.say({ type: "file.checked", id: "another", state: "lost" });
    app.say({ type: "file.checked", id, state: "found", version: "v3" });
    expect(await checked).toEqual({ state: "found", version: "v3" });
    for (const [answer, want] of [[{ state: "lost" }, { state: "lost" }], [{ state: "found" }, { state: "failed" }], [{}, { state: "failed" }]] as const) {
      const again = android.checkFile("tok-1");
      app.say({ type: "file.checked", id: (app.messages().at(-1) as { id: string }).id, ...answer });
      expect(await again).toEqual(want);
    }
    const missing = android.requestResume("r-2", "content://docs/plan");
    app.say({ type: "file.resumed", id: "r-2", token: "", gone: "true" });
    expect(await missing).toEqual({ token: "", gone: true, name: "", place: "" });
  });
});

describe("the channel's names and limits", () => {
  test("match the shared list the shell's tests also read", async () => {
    const shared = (await import("../../test/protocol.json")).default as {
      messages: Record<string, string>; chunkBytes: number; maxFileBytes: number;
    };
    const { chunkBytes, maxFileBytes, ...messages } = android.PROTOCOL;
    expect(messages).toEqual(shared.messages);
    expect([chunkBytes, maxFileBytes]).toEqual([shared.chunkBytes, shared.maxFileBytes]);
  });

  test("a save is sent in chunks no larger than the limit", async () => {
    const result = android.saveBack("tb", new Blob([new Uint8Array(android.PROTOCOL.chunkBytes * 2 + 5)]), "v1");
    await flush();
    await flush();
    const chunks = app.sent.filter((m): m is ArrayBuffer => m instanceof ArrayBuffer).map((b) => b.byteLength);
    expect(chunks).toEqual([android.PROTOCOL.chunkBytes, android.PROTOCOL.chunkBytes, 5]);
    app.say({ type: "writeback.done", token: "tb", ok: "true" });
    await result;
  });
});

describe("outside the app", () => {
  test("without the channel every function does nothing harmful", async () => {
    vi.resetModules();
    delete (window as { excalibook?: unknown }).excalibook;
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const bare = await import("../src/android");
    bare.receiveFiles(() => {});
    bare.reportOverlay(true);
    bare.reportColor("#ffffff");
    expect(bare.inApp).toBe(false);
    expect(await bare.ask({ title: "A?", body: "B", yes: "Yes", no: "No" })).toBe(true);
    expect(confirm).toHaveBeenCalledOnce();
    expect(app.sent).toEqual([]);
  });
});

describe("the update check's messages", () => {
  test("each request is one message naming no address; answers are read strictly", async () => {
    const answers: unknown[] = [];
    const states: unknown[] = [];
    const stop = android.updates.listen((a) => answers.push(a), (s) => states.push(s));
    android.updates.query();
    android.updates.check();
    android.updates.setWeekly(true);
    android.updates.askNotifications();
    android.updates.notNow();
    android.updates.openNotificationSettings();
    android.updates.openRelease();
    expect(app.messages()).toEqual([{ type: "update.query" }, { type: "update.check" }, { type: "update.weekly", on: true },
      { type: "notify.ask" }, { type: "notify.notnow" }, { type: "notify.settings" }, { type: "release.open" }]);
    expect(app.sent.join("")).not.toMatch(/https?:|github/i);
    app.say({ type: "update.result", outcome: "available", version: "0.3.0" });
    app.say({ type: "update.result", outcome: "latest", version: "" });
    app.say({ type: "update.result", outcome: "available", version: "0.3.0 <b>now</b>" });
    app.say({ type: "update.result", outcome: "available", version: "" });
    app.say({ type: "update.result", outcome: "something else" });
    expect(answers).toEqual([{ outcome: "available", version: "0.3.0" }, { outcome: "latest", version: "" },
      { outcome: "failed", version: "" }, { outcome: "failed", version: "" }, { outcome: "failed", version: "" }]);
    app.say({ type: "update.state", weekly: "true", notifications: "ask", askOwed: "true" });
    app.say({ type: "update.state", weekly: "false", notifications: "odd", askOwed: "yes" });
    expect(states).toEqual([{ weekly: true, notifications: "ask", askOwed: true }, { weekly: false, notifications: "off", askOwed: false }]);
    answers.length = 0;
    app.say({ type: "update.result", outcome: "latest", version: "", shortMs: "7000", longMs: "30000" });
    app.say({ type: "update.result", outcome: "offline", version: "", shortMs: "5", longMs: "nope" });
    expect(answers).toEqual([{ outcome: "latest", version: "", shortMs: 7000, longMs: 30000 }, { outcome: "offline", version: "", shortMs: 1000 }]);
    answers.length = 5;
    stop();
    app.say({ type: "update.result", outcome: "latest" });
    expect(answers).toHaveLength(5);
  });
});
