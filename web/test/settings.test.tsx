// SPDX-License-Identifier: MIT
// Settings holds only the About block, built like every Merriment Labs app's:
// its rows, their order, icons and trailing marks, where each goes, what a
// screen reader says, the copyright line below the card, and the Open-source notices page with
// Excalibook's own entry first. The update row's behavior is updates.test.tsx's.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Settings, type Notices } from "../src/Settings";
import { aboutRows } from "../src/settingsRows";
import { strings } from "../src/strings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOTICES: Notices = {
  own: { name: "Excalibook", version: "0.2.0", license: "MIT License", text: "Excalibook\nMIT License text" },
  parts: [
    { name: "Figtree", version: "", license: "OFL-1.1", text: "OFL text" },
    { name: "react", version: "19.2.0", license: "MIT", text: "MIT text" },
  ],
};

let slot: HTMLDivElement;
let root: Root;
beforeEach(() => {
  slot = document.createElement("div");
  document.body.append(slot);
  root = createRoot(slot);
});
afterEach(() => {
  act(() => root.unmount());
  slot.remove();
});

async function open(onClose = vi.fn()) {
  await act(async () => root.render(<Settings onClose={onClose} dark={false} load={async () => NOTICES} />));
  return onClose;
}
const rows = () => [...slot.querySelectorAll<HTMLElement>(".xb-row")];
const titles = () => rows().map((r) => r.querySelector(".xb-title")!.textContent);
const press = async (key: string) => {
  await act(async () => void window.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
};

describe("the About block", () => {
  test("the rows, in the order every Merriment Labs app lists them", async () => {
    await open();
    expect(slot.querySelector("h1")!.textContent).toBe("Settings");
    expect(slot.querySelector(".xb-label")!.textContent).toBe("About");
    expect(titles()).toEqual(["Merriment Labs", "Source code", "Privacy", "Open-source notices", "License",
      "Check for updates", "Help", "Contact"]);
    expect(rows().map((r) => r.querySelector(".xb-supporting")!.textContent)).toEqual(["Made by Jesse Johnston",
      "github.com/jessejamesjohnston/excalibook", strings.privacySub, "The open-source software Excalibook is built with",
      "MIT License", "Select to check now. The switch checks weekly.", "Answers to common questions", "hello@merrimentlabs.com"]);
  });

  test("leading icons are Material Symbols; rows that leave the app end in open_in_new, the others in a chevron, the update row in its switch", async () => {
    await open();
    const icons = rows().map((r) => r.querySelector(".xb-icon")!.getAttribute("data-icon"));
    expect(icons).toEqual(["person", "code", "shield", "description", "gavel", "system_update", "help", "mail"]);
    const trailing = rows().map((r) => r.querySelector(".xb-trailing")?.getAttribute("data-icon") ?? null);
    expect(trailing).toEqual(["open_in_new", "open_in_new", "open_in_new", "chevron_right", "chevron_right", null, "open_in_new",
      "open_in_new"]);
    expect(rows()[5].parentElement!.querySelector("[role=switch]")).not.toBeNull();
    expect(slot.textContent).not.toMatch(/[›↗]/);
  });

  test("rows that leave the app are links to their pages and say so; the others are buttons", async () => {
    await open();
    const [maker, source, privacy, notices, license, updates, help, contact] = rows();
    expect(maker.getAttribute("href")).toBe("https://merrimentlabs.com");
    expect(source.getAttribute("href")).toBe("https://github.com/jessejamesjohnston/excalibook");
    expect(privacy.getAttribute("href")).toBe("https://merrimentlabs.com/privacy/excalibook");
    expect(help.getAttribute("href")).toBe("https://merrimentlabs.com/support/excalibook");
    expect(contact.getAttribute("href")).toBe(`mailto:hello@merrimentlabs.com?subject=Excalibook%20${__APP_VERSION__}`);
    expect(maker.getAttribute("aria-label")).toBe("Merriment Labs, Made by Jesse Johnston, opens in browser");
    expect(contact.getAttribute("aria-label")).toBe("Contact, hello@merrimentlabs.com, opens email");
    expect(notices.tagName).toBe("BUTTON");
    expect(license.getAttribute("aria-label")).toBe("License, MIT License");
    expect(updates.getAttribute("aria-label")).toBe("Check for updates, Select to check now. The switch checks weekly.");
    expect(slot.textContent).not.toContain("jessejohnston.ai");
  });

  test("Space activates a row that opens the browser, as Enter does", async () => {
    await open();
    const source = rows()[1];
    const clicks: string[] = [];
    source.addEventListener("click", (e) => {
      e.preventDefault(); // jsdom would navigate; in the app the link guard takes the click
      clicks.push((e.currentTarget as HTMLAnchorElement).href);
    });
    const space = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
    await act(async () => void source.dispatchEvent(space));
    expect(space.defaultPrevented).toBe(true); // the page doesn't scroll
    expect(clicks).toEqual(["https://github.com/jessejamesjohnston/excalibook"]);
  });

  test("the header shows the icon, the version and the tagline; the copyright line, with the publisher, sits below the card", async () => {
    await open();
    const header = slot.querySelector(".xb-header")!;
    expect(header.querySelector("img")!.getAttribute("src")).toBe("/icon.svg");
    expect(header.textContent).toContain(`Excalibook ${__APP_VERSION__}`);
    expect(header.textContent).toContain(strings.tagline);
    const copyright = slot.querySelector(".xb-copyright")!;
    expect(copyright.textContent).toBe("Copyright © 2026 Jesse Johnston. Published by Merriment Labs.");
    expect(copyright.closest(".xb-card")).toBeNull();
    expect(slot.querySelector(".xb-card")!.compareDocumentPosition(copyright) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(slot.querySelector(".xb-note")!.textContent).toBe(strings.backupNote);
  });

  test("the row list matches the data it's built from", () => {
    expect(aboutRows().map((r) => r.id)).toEqual(["maker", "source", "privacy", "notices", "license", "updates", "help", "contact"]);
  });
});

describe("the pages inside", () => {
  test("Open-source notices: Excalibook's own entry first, the intro, then each part; a part opens its text", async () => {
    await open();
    await act(async () => rows()[3].click());
    expect(slot.querySelector("h1")!.textContent).toBe("Open-source notices");
    expect(titles()).toEqual(["Excalibook", "Figtree", "react"]);
    expect(slot.querySelector(".xb-intro")!.textContent).toBe(strings.noticesIntro);
    expect(rows()[2].getAttribute("aria-label")).toBe("react, 19.2.0 · MIT");
    expect(rows()[1].getAttribute("aria-label")).toBe("Figtree, OFL-1.1");
    await act(async () => rows()[2].click());
    expect(slot.querySelector("h1")!.textContent).toBe("react");
    expect(slot.querySelector(".xb-text")!.textContent).toBe("MIT text");
  });

  test("License opens Excalibook's own notice and license", async () => {
    await open();
    await act(async () => rows()[4].click());
    expect(slot.querySelector("h1")!.textContent).toBe("Excalibook");
    expect(slot.querySelector(".xb-text")!.textContent).toContain("MIT License text");
  });

  test("Escape goes back one level, and closes Settings from the first", async () => {
    const onClose = await open();
    await act(async () => rows()[3].click());
    await act(async () => rows()[1].click());
    await press("Escape");
    expect(slot.querySelector("h1")!.textContent).toBe("Open-source notices");
    await press("Escape");
    expect(slot.querySelector("h1")!.textContent).toBe("Settings");
    expect(onClose).not.toHaveBeenCalled();
    await press("Escape");
    expect(onClose).toHaveBeenCalledOnce();
  });

  test("the back button has the focus on every page", async () => {
    await open();
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Back");
    await act(async () => rows()[3].click());
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Back");
  });

  test("notices that can't be loaded say so", async () => {
    await act(async () => root.render(<Settings onClose={() => {}} dark={false} load={() => Promise.reject(new Error("x"))} />));
    await act(async () => rows()[3].click());
    expect(slot.textContent).toContain(strings.noticesLoadFailed);
  });
});

describe("a message from the rest of the app while Settings is open", () => {
  test("shows in the page's own bar, on every page of it, and goes back to Excalidraw's toast when Settings closes", async () => {
    const say: { current: ((message: string) => void) | null } = { current: null };
    await act(async () => root.render(<Settings onClose={() => {}} dark={false} say={say} load={async () => NOTICES} />));
    const bar = () => slot.querySelector(".xb-bar__text")?.textContent;
    act(() => say.current!(strings.saveFailed));
    expect(bar()).toBe(strings.saveFailed);
    await act(async () => rows().find((r) => r.dataset.row === "notices")!.click());
    expect(slot.querySelector("h1")!.textContent).toBe("Open-source notices");
    act(() => say.current!(strings.savedTo("plan.excalidraw")));
    expect(bar()).toBe('Saved to "plan.excalidraw"');
    await act(async () => root.render(<></>));
    expect(say.current).toBeNull();
  });
});
