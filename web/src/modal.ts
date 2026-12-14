// SPDX-License-Identifier: MIT
// What makes About and the startup notice modal: while one is open, the rest
// of the page is inert (it can't take focus, clicks or keys), Tab and
// Shift+Tab go round the dialog's own controls, and focus that still lands
// outside it (the WebView itself, a frame that lets go) is brought back.
// And the editor's own wrap (wrapTab): Tab goes round Excalidraw's controls
// instead of out of the page.

const FOCUSABLE = "button:not([disabled]), a[href], iframe, input, select, textarea, [tabindex]:not([tabindex='-1'])";

/** The dialog's controls, in Tab order. */
function controls(dialog: HTMLElement): HTMLElement[] {
  return [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
}

/**
 * Makes everything outside `dialog` inert and keeps focus inside it, until
 * the returned function is called. Each element made inert is given back as
 * it was; one that was inert already stays so.
 */
export function holdFocus(dialog: HTMLElement): () => void {
  const madeInert: HTMLElement[] = [];
  for (let node: HTMLElement | null = dialog; node && node !== document.body; node = node.parentElement) {
    for (const sibling of node.parentElement?.children ?? []) {
      if (sibling !== node && sibling instanceof HTMLElement && !sibling.hasAttribute("inert")) {
        sibling.setAttribute("inert", "");
        madeInert.push(sibling);
      }
    }
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Tab") return;
    const all = controls(dialog);
    if (!all.length) return;
    const at = all.indexOf(document.activeElement as HTMLElement);
    const last = all.length - 1;
    const wrap = e.shiftKey ? at <= 0 : at === last || at < 0;
    if (!wrap) return;
    e.preventDefault();
    all[e.shiftKey ? last : 0].focus();
  };
  const onFocusIn = (e: FocusEvent) => {
    if (e.target instanceof Node && dialog.contains(e.target)) return;
    controls(dialog)[0]?.focus();
  };
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("focusin", onFocusIn, true);
  return () => {
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("focusin", onFocusIn, true);
    for (const el of madeInert) el.removeAttribute("inert");
  };
}

/** Excalidraw's own layers, which keep their own Tab: dialogs and open menus. */
const LAYERS = "[aria-modal='true'], .excalidraw-modal-container, .dropdown-menu";

/**
 * Keeps Tab inside the editor (`editor()`, Excalidraw's container) while no layer of its own is
 * open. Past the editor's last control, the WebView would take focus itself, with nothing in the
 * page focused and nothing drawn, and the next Tab would land on the container, which draws
 * nothing either: two stops with no ring. Instead, Tab from the last control goes to the first, and
 * Shift+Tab from the first (or from the container, where a tap on the canvas leaves focus) goes
 * to the last. Returns the function that stops it.
 */
export function wrapTab(editor: () => HTMLElement | null): () => void {
  // Bubbling, after the page's own handlers: a key one of them took (the text editor's indent,
  // a dialog's own wrap) is left alone.
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Tab" || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey) return;
    const root = editor();
    const at = document.activeElement;
    if (!root || !(at instanceof HTMLElement) || !root.contains(at) || at.closest(LAYERS)) return;
    const all = stops(root);
    if (!all.length) return;
    const i = all.indexOf(at);
    const wrap = e.shiftKey ? i === 0 || at === root : i === all.length - 1;
    if (!wrap) return;
    e.preventDefault();
    all[e.shiftKey ? all.length - 1 : 0].focus();
  };
  document.addEventListener("keydown", onKey);
  return () => document.removeEventListener("keydown", onKey);
}

/**
 * The controls Tab stops on inside `root`, in document order: enabled, not inert, shown, and of
 * a radio group only the chosen one (as the browser does).
 */
function stops(root: HTMLElement): HTMLElement[] {
  return controls(root).filter((el) =>
    !el.closest("[inert]") &&
    !(el instanceof HTMLInputElement && (el.type === "hidden" || (el.type === "radio" && !el.checked))) &&
    (typeof el.checkVisibility !== "function" || el.checkVisibility()) &&
    getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden");
}
