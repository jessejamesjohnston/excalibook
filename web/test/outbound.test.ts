// SPDX-License-Identifier: MIT
// Links leaving the editor (outbound.ts): the route decision on the shapes Excalidraw and the
// URL parser really produce, the opener, and the guard over anchors and window.open.
import { describe, expect, test, vi } from "vitest";
import { createLinkOpener, guardLinks, onLinkOpenWith, routeOf } from "../src/outbound";

const ORIGIN = "https://appassets.androidplatform.net";

describe("where a link goes", () => {
  test("web and mail links open outside", () => {
    for (const link of ["https://example.com", "HTTPS://EXAMPLE.COM/a?b=1#c", "http://example.org/page",
      "  https://example.com  ", "https://github.com/jessejamesjohnston/excalibook/issues", "mailto:?subject=hi",
      "MAILTO:?subject=hi"]) {
      expect(routeOf(link, ORIGIN), link).toBe("outside");
    }
  });

  test("a link to a shape in this drawing stays in the drawing", () => {
    expect(routeOf(`${ORIGIN}/?element=abc123`, ORIGIN)).toBe("drawing");
    expect(routeOf("/?element=abc123", ORIGIN)).toBe("drawing");
  });

  test("everything else is refused: script, data, other schemes, the app's own pages, no scheme", () => {
    for (const link of ["about:blank", "javascript:alert(1)", "JavaScript:alert(1)", "data:text/html,x",
      "blob:https://appassets.androidplatform.net/1", "intent://x#Intent;scheme=https;end", "file:///sdcard/x",
      "content://media/external/1", "tel:123", "market://details?id=x", `${ORIGIN}/licenses.html`, `${ORIGIN}/`,
      "/relative", "example.com", "", "http://", "https://[::1", "https://google.com@evil.example/",
      "https://user:pw@example.com/", "https://@example.com/"]) {
      expect(routeOf(link, ORIGIN), link).toBe("refuse");
    }
  });
});

function deps(inApp: boolean) {
  return {
    origin: ORIGIN, shell: inApp ? vi.fn() : null, browserTab: vi.fn(), scrollTo: vi.fn(), refused: vi.fn(),
  };
}

describe("opening a link", () => {
  test("inside the app the shell gets the parsed URL; outside it, a browser tab", () => {
    const app = deps(true);
    createLinkOpener(app)(" https://example.com ");
    expect(app.shell).toHaveBeenCalledWith("https://example.com/");
    expect(app.browserTab).not.toHaveBeenCalled();
    const web = deps(false);
    createLinkOpener(web)("https://example.com");
    expect(web.browserTab).toHaveBeenCalledWith("https://example.com/");
  });

  test("a shape link scrolls; a refused link says so and opens nothing", () => {
    const d = deps(true);
    const open = createLinkOpener(d);
    open(`${ORIGIN}/?element=abc`);
    expect(d.scrollTo).toHaveBeenCalledWith(`${ORIGIN}/?element=abc`);
    open("javascript:alert(1)");
    expect(d.refused).toHaveBeenCalledOnce();
    expect(d.shell).not.toHaveBeenCalled();
  });
});

describe("the guard over anchors and window.open", () => {
  function setup() {
    const open = vi.fn();
    const g = guardLinks(window, open);
    return { open, g };
  }
  const anchor = (attrs: Record<string, string>) => {
    const a = document.createElement("a");
    for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v);
    a.textContent = "link";
    document.body.append(a);
    return a;
  };

  test("a click on a link (Help, About) opens it by its route and never navigates", () => {
    const { open, g } = setup();
    const a = anchor({ href: "https://example.com/help", target: "_blank" });
    const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    a.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledWith("https://example.com/help");
    const middle = new MouseEvent("auxclick", { bubbles: true, cancelable: true, button: 1 });
    a.firstChild!.parentElement!.dispatchEvent(middle);
    expect(open).toHaveBeenCalledTimes(2);
    g.restore();
    a.remove();
  });

  test("downloads and page data keep working: they are not links out", () => {
    const { open, g } = setup();
    const cases: Record<string, string>[] = [{ href: "blob:https://appassets.androidplatform.net/1", download: "x.png" },
      { href: "https://example.com/x.png", download: "" }, { href: "data:image/png;base64,AA" }, { href: "#top" }];
    for (const attrs of cases) {
      const a = anchor(attrs);
      const click = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
      a.addEventListener("click", (e) => e.preventDefault()); // jsdom would try to navigate
      a.dispatchEvent(click);
      a.remove();
    }
    expect(open).not.toHaveBeenCalled();
    g.restore();
  });

  test("window.open opens its URL by the route and hands back no window; with no URL it does nothing", () => {
    const { open, g } = setup();
    expect(window.open("https://example.com", "_blank", "noopener")).toBeNull();
    expect(open).toHaveBeenCalledWith("https://example.com");
    expect(window.open(undefined, "_blank")).toBeNull();
    expect(open).toHaveBeenCalledOnce();
    g.restore();
  });

  test("restore puts window.open back", () => {
    const before = window.open;
    const { g } = setup();
    expect(window.open).not.toBe(before);
    g.restore();
    expect(window.open).toBe(before);
  });
});

describe("Excalidraw's onLinkOpen", () => {
  const linkEvent = (nativeEvent?: Event) =>
    new CustomEvent("excalidraw-link", { detail: { nativeEvent }, cancelable: true });

  test("a shape's link icon opens the link and stops Excalidraw's own window.open", () => {
    const open = vi.fn();
    const e = linkEvent(new MouseEvent("pointerup"));
    onLinkOpenWith(open, new WeakSet())({ link: "https://example.com" }, e);
    expect(e.defaultPrevented).toBe(true);
    expect(open).toHaveBeenCalledWith("https://example.com");
  });

  test("the popup's link, already opened by the guard, isn't opened twice", () => {
    const open = vi.fn();
    const native = new MouseEvent("click");
    const e = linkEvent(native);
    onLinkOpenWith(open, new WeakSet([native]))({ link: "https://example.com" }, e);
    expect(e.defaultPrevented).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  test("a shape with no link opens nothing harmful", () => {
    const open = vi.fn();
    onLinkOpenWith(open, new WeakSet())({ link: null }, linkEvent());
    expect(open).toHaveBeenCalledWith("");
  });
});
