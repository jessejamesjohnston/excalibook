// SPDX-License-Identifier: MIT
// The shell's document-start script (web/public/page-guards.js), run here in jsdom before the
// "page" does anything. A stand-in gives every window the network entry points the first time its
// frame element hands it out, as a real WebView's frame would have them; the script must leave
// none, in the editor's window and in a frame window reached by every path the page has: each DOM
// insertion method, the HTML setters, ranges, document.write, a frame made inside a frame, and the
// contentWindow and contentDocument getters. srcdoc and javascript: addresses are taken off.
import { beforeAll, describe, expect, test } from "vitest";
import script from "../public/page-guards.js?raw";

const removed = [...script.match(/const REMOVED = (?:freeze\(\[)([\s\S]*?)\]/)![1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
const given = new WeakSet<object>();
/** The frame getter as the page had it before the script: reading it doesn't scrub anything. */
let rawGet: (this: Element) => Window | null;
/** appendChild as it was before the guards: a stand-in for an insertion path they don't wrap. */
let unwatchedAppend: typeof Node.prototype.appendChild;

/** Gives `win` every entry point, as a WebView window has them. */
function equip(win: Window) {
  const w = win as unknown as Record<string, unknown> & { Navigator: typeof Navigator };
  for (const n of removed) Object.defineProperty(w, n, { value: function Stub() {}, configurable: true, writable: true });
  Object.defineProperty(w.Navigator.prototype, "sendBeacon", { value: () => true, configurable: true, writable: true });
}

/** What a window still has, of the entry points. */
function left(win: Window | null): string[] {
  expect(win).toBeTruthy();
  const w = win as unknown as Record<string, unknown>;
  return [...removed.filter((n) => n in w), ...("sendBeacon" in win!.navigator ? ["sendBeacon"] : [])];
}

beforeAll(() => {
  // Every frame window gets the entry points the first time anything reads it.
  for (const proto of [HTMLIFrameElement.prototype, HTMLFrameElement.prototype]) {
    const get = Object.getOwnPropertyDescriptor(proto, "contentWindow")!.get!;
    Object.defineProperty(proto, "contentWindow", {
      configurable: true,
      get() {
        const win = get.call(this) as Window | null;
        if (win && !given.has(win)) {
          given.add(win);
          equip(win);
        }
        return win;
      },
    });
    if (proto === HTMLIFrameElement.prototype) rawGet = Object.getOwnPropertyDescriptor(proto, "contentWindow")!.get!;
  }
  equip(window);
  unwatchedAppend = Node.prototype.appendChild;
  new Function(script)();
});

const frame = () => document.createElement("iframe");
const host = () => document.body.appendChild(document.createElement("div"));
/**
 * The frame's window right after the call that made it returned, read past the script's own
 * getter, so only the insertion path can have scrubbed it.
 */
const win = (f: Element) => rawGet.call(f);

describe("the editor's own window", () => {
  test("has none of the entry points", () => {
    expect(removed).toEqual(expect.arrayContaining(["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel",
      "WebSocket", "EventSource", "WebTransport"]));
    expect(left(window)).toEqual([]);
  });

  test("running the script again throws nothing", () => {
    expect(() => new Function(script)()).not.toThrow();
  });
});

describe("a frame the page creates", () => {
  const paths: [string, () => Element][] = [
    ["appendChild", () => host().appendChild(frame())],
    ["insertBefore", () => { const h = host(); const f = frame(); h.insertBefore(f, null); return f; }],
    ["replaceChild", () => { const h = host(); const old = h.appendChild(document.createElement("span")); const f = frame(); h.replaceChild(f, old); return f; }],
    ["append", () => { const f = frame(); host().append(f); return f; }],
    ["prepend", () => { const f = frame(); host().prepend(f); return f; }],
    ["before", () => { const s = host().appendChild(document.createElement("span")); const f = frame(); s.before(f); return f; }],
    ["after", () => { const s = host().appendChild(document.createElement("span")); const f = frame(); s.after(f); return f; }],
    ["replaceWith", () => { const s = host().appendChild(document.createElement("span")); const f = frame(); s.replaceWith(f); return f; }],
    ["replaceChildren", () => { const f = frame(); host().replaceChildren(f); return f; }],
    ["insertAdjacentElement", () => { const f = frame(); host().insertAdjacentElement("beforeend", f); return f; }],
    ["insertAdjacentHTML", () => { const h = host(); h.insertAdjacentHTML("beforeend", "<iframe></iframe>"); return h.lastElementChild!; }],
    ["innerHTML", () => { const h = host(); h.innerHTML = "<p><iframe></iframe></p>"; return h.querySelector("iframe")!; }],
    ["outerHTML", () => { const h = host(); const s = h.appendChild(document.createElement("span")); s.outerHTML = "<iframe></iframe>"; return h.querySelector("iframe")!; }],
    ["a fragment from createContextualFragment, appended", () => {
      const h = host();
      const range = document.createRange();
      range.selectNodeContents(h);
      h.appendChild(range.createContextualFragment("<div><iframe></iframe></div>"));
      return h.querySelector("iframe")!;
    }],
    ["Range.insertNode", () => {
      const h = host();
      const range = document.createRange();
      range.selectNodeContents(h);
      const f = frame();
      range.insertNode(f);
      return f;
    }],
    ["a frame inside a frame", () => {
      const outer = host().appendChild(frame()) as HTMLIFrameElement;
      const doc = outer.contentWindow!.document;
      return doc.body.appendChild(doc.createElement("iframe"));
    }],
    ["a frame made by innerHTML inside a frame", () => {
      const outer = host().appendChild(frame()) as HTMLIFrameElement;
      const body = outer.contentDocument!.body;
      body.innerHTML = "<iframe></iframe>";
      return body.querySelector("iframe")!;
    }],
  ];

  test.each(paths)("made by %s: its window has none of the entry points", (_, make) => {
    const f = make();
    expect(f.isConnected).toBe(true);
    expect(left(win(f))).toEqual([]);
  });

  test("document.write: the frame it writes has none of the entry points", () => {
    const outer = host().appendChild(frame()) as HTMLIFrameElement;
    const doc = outer.contentDocument!;
    doc.open();
    doc.write("<iframe id=w></iframe>");
    doc.close();
    const f = doc.getElementById("w");
    if (f) expect(left(win(f))).toEqual([]);
    expect(left(outer.contentWindow)).toEqual([]);
  });

  test("the contentWindow getter scrubs the frame's window each time it is read", () => {
    const f = host().appendChild(frame()) as HTMLIFrameElement;
    // As if the window had gained them by a path nobody foresaw.
    equip(f.contentWindow!);
    expect(left(f.contentWindow)).toEqual([]);
  });

  test("the contentDocument getter scrubs the frame's window first", () => {
    const f = host().appendChild(frame()) as HTMLIFrameElement;
    const doc = f.contentDocument!;
    expect(left(doc.defaultView)).toEqual([]);
  });
});

describe("addresses that would run script in a frame before its load", () => {
  test("srcdoc is taken off, set by property, by attribute or in markup", () => {
    const a = frame();
    a.srcdoc = "<script>1</script>";
    expect(a.hasAttribute("srcdoc")).toBe(false);
    const b = frame();
    b.setAttribute("srcdoc", "<script>1</script>");
    expect(b.hasAttribute("srcdoc")).toBe(false);
    const h = host();
    h.innerHTML = '<iframe srcdoc="<script>1</script>"></iframe>';
    expect(h.querySelector("iframe")!.hasAttribute("srcdoc")).toBe(false);
  });

  test("a javascript: src is refused; an ordinary one is kept", () => {
    const f = frame();
    f.src = " JavaScript:alert(1)";
    expect(f.getAttribute("src")).toBeNull();
    f.setAttribute("src", "javascript:alert(1)");
    expect(f.getAttribute("src")).toBeNull();
    f.src = "about:blank";
    expect(f.getAttribute("src")).toBe("about:blank");
  });
});

describe("page script that tampers with built-ins after the guards installed", () => {
  test("an emptied array iterator doesn't stop the removal", () => {
    const f = host().appendChild(frame()) as HTMLIFrameElement;
    equip(win(f)!); // the entry points back, as if by a path nobody foresaw
    const iterator = Array.prototype[Symbol.iterator];
    try {
      // jsdom itself iterates in its insertion code, so the scrub is reached through the getter.
      Array.prototype[Symbol.iterator] = function* () {} as unknown as typeof iterator;
      void f.contentWindow;
    } finally {
      Array.prototype[Symbol.iterator] = iterator;
    }
    expect(left(win(f))).toEqual([]);
  });

  test("a matches that always says no doesn't hide a frame", () => {
    const original = Element.prototype.matches;
    let f: Element;
    try {
      Element.prototype.matches = () => false;
      f = host().appendChild(frame());
    } finally {
      Element.prototype.matches = original;
    }
    expect(left(win(f!))).toEqual([]);
  });

  test("querySelectorAll replaced with an empty answer doesn't hide a frame in markup", () => {
    const original = Element.prototype.querySelectorAll;
    let f: Element | null;
    try {
      Element.prototype.querySelectorAll = (() => document.createDocumentFragment().childNodes) as typeof original;
      const h = host();
      h.innerHTML = "<p><iframe></iframe></p>";
      f = h.getElementsByTagName("iframe")[0];
    } finally {
      Element.prototype.querySelectorAll = original;
    }
    expect(left(win(f!))).toEqual([]);
  });

  test("the wrappers can't be replaced or deleted", () => {
    const wrapped = Node.prototype.appendChild;
    expect(() => { (Node.prototype as { appendChild: unknown }).appendChild = () => null; }).toThrow();
    expect(() => delete (Node.prototype as { appendChild?: unknown }).appendChild).toThrow();
    expect(Node.prototype.appendChild).toBe(wrapped);
    expect(Object.getOwnPropertyDescriptor(Node.prototype, "appendChild")).toMatchObject({ configurable: false, writable: false });
  });
});

describe("a frame inserted by a path nobody wraps", () => {
  // On a WebView: a table's caption, tHead or tFoot, document.body =, a declarative shadow root.
  // jsdom routes those through the wrapped methods, so an appendChild saved before the guards
  // installed stands in for them. vitest's global isn't a real window (window[i] doesn't reach
  // frames there), so these run in a fresh jsdom window of their own.
  async function freshWindow() {
    const { JSDOM } = await import("jsdom");
    const w = new JSDOM("<!doctype html><body></body>", { runScripts: "outside-only" }).window as unknown as Window &
      typeof globalThis & { eval: (s: string) => unknown };
    const seen = new WeakSet<object>();
    const proto = w.HTMLIFrameElement.prototype;
    const get = Object.getOwnPropertyDescriptor(proto, "contentWindow")!.get!;
    Object.defineProperty(proto, "contentWindow", {
      configurable: true,
      get() {
        const cw = get.call(this) as Window | null;
        if (cw && !seen.has(cw)) {
          seen.add(cw);
          equip(cw);
        }
        return cw;
      },
    });
    const raw = Object.getOwnPropertyDescriptor(proto, "contentWindow")!.get!;
    const append = w.Node.prototype.appendChild;
    equip(w);
    w.eval(script);
    return { w, raw: (f: Element) => raw.call(f) as Window | null, append };
  }

  test("is cleaned at the next wrapped call", async () => {
    const { w, raw, append } = await freshWindow();
    const f = w.document.createElement("iframe");
    append.call(w.document.body, f);
    expect(left(raw(f)).length).toBeGreaterThan(0); // alive, and not yet cleaned
    w.document.body.appendChild(w.document.createElement("div")); // any wrapped call
    expect(left(raw(f))).toEqual([]);
  });

  test("so is a frame inside it, reached only as window[i][j]", async () => {
    const { w, raw, append } = await freshWindow();
    const outer = w.document.body.appendChild(w.document.createElement("iframe"));
    const doc = raw(outer)!.document;
    const inner = doc.createElement("iframe");
    append.call(doc.body, inner);
    expect(left(raw(inner)).length).toBeGreaterThan(0);
    w.document.body.appendChild(w.document.createElement("div"));
    expect(left(raw(inner))).toEqual([]);
  });
});
