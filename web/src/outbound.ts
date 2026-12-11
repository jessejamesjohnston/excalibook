// SPDX-License-Identifier: MIT
// Every link that leaves the editor, in one place: a link on a shape (Excalidraw's onLinkOpen),
// Help's and About's links, and anything else that would follow an anchor or open a window. A
// web or mail link opens outside (inside the app, the shell opens a new tab of the default
// browser; in a plain browser, a new tab); a link to a shape in this drawing scrolls to it; and
// anything else is refused, so the editor never navigates away. The shell applies the same rule
// again (Routes.outbound) and refuses every other navigation (Routes.navigation).

/** Where a link goes. */
export type LinkRoute = "outside" | "drawing" | "refuse";

/** Excalidraw's query key for a link to a shape (its element links). */
const ELEMENT_LINK_KEY = "element";

/** The decision for a link, read with the URL parser against the page's origin. */
export function routeOf(link: string, origin: string): LinkRoute {
  let url: URL;
  try {
    url = new URL(link.trim(), origin);
  } catch {
    return "refuse";
  }
  if (url.origin === origin) return url.searchParams.has(ELEMENT_LINK_KEY) ? "drawing" : "refuse";
  // User info ("https://google.com@evil.example/") makes the address read as another site.
  if (url.username || url.password || /^[a-z]+:\/\/[^/?#]*@/i.test(link.trim())) return "refuse";
  if (url.protocol === "https:" || url.protocol === "http:") return url.hostname ? "outside" : "refuse";
  return url.protocol === "mailto:" ? "outside" : "refuse";
}

export type LinkDeps = {
  origin: string;
  /** The shell's link.open, or null outside the app. */
  shell: ((url: string) => void) | null;
  /** A new browser tab, outside the app. */
  browserTab: (url: string) => void;
  /** Scrolls the canvas to the shape a link names. */
  scrollTo: (link: string) => void;
  /** Says a link wasn't opened. */
  refused: () => void;
};

/** Opens a link by its route. */
export function createLinkOpener(deps: LinkDeps) {
  return (link: string) => {
    const route = routeOf(link, deps.origin);
    if (route === "drawing") deps.scrollTo(link);
    else if (route === "refuse") deps.refused();
    else {
      const url = new URL(link.trim(), deps.origin).href;
      if (deps.shell) deps.shell(url);
      else deps.browserTab(url);
    }
  };
}

/** Whether an anchor leads somewhere this module decides: not a download, not page data. */
function leads(a: HTMLAnchorElement): boolean {
  if (a.hasAttribute("download")) return false;
  const href = a.getAttribute("href") ?? "";
  if (href === "" || href.startsWith("#")) return false;
  return !/^\s*(blob|data):/i.test(a.href);
}

/**
 * Takes over anchors and window.open in a document: a click (or middle click) on a link, by mouse
 * or keyboard, opens it by its route instead of navigating; window.open opens its URL the same
 * way and returns no window. Returns the clicks it handled (so onLinkOpen doesn't open them
 * twice) and a function that puts things back.
 */
export function guardLinks(win: Window, open: (link: string) => void) {
  const handled = new WeakSet<Event>();
  const onClick = (e: MouseEvent) => {
    if (e.type === "click" ? e.button !== 0 : e.button !== 1) return;
    const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!a || !leads(a)) return;
    e.preventDefault();
    handled.add(e);
    open(a.href);
  };
  const doc = win.document;
  doc.addEventListener("click", onClick, true);
  doc.addEventListener("auxclick", onClick, true);
  const original = win.open;
  win.open = ((url?: string | URL) => {
    if (url !== undefined && String(url) !== "") open(String(url));
    return null;
  }) as typeof win.open;
  const restore = () => {
    doc.removeEventListener("click", onClick, true);
    doc.removeEventListener("auxclick", onClick, true);
    win.open = original;
  };
  return { handled, restore, browserTab: (url: string) => void original.call(win, url, "_blank", "noopener") };
}

/**
 * Excalidraw's onLinkOpen: a link on a shape (its canvas icon, or the link in its popup) opens by
 * its route, and Excalidraw's own window.open never runs.
 */
export function onLinkOpenWith(open: (link: string) => void, handled: WeakSet<Event>) {
  return (element: { link: string | null }, event: CustomEvent<{ nativeEvent?: unknown }>) => {
    event.preventDefault();
    const native = event.detail?.nativeEvent;
    // The popup's link hands its native click, which the guard may have opened already; the
    // canvas icon hands a React event, never in the set.
    if (native instanceof Event && handled.has(native)) return;
    open(element.link ?? "");
  };
}
