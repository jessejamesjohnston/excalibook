// SPDX-License-Identifier: MIT
// What makes About and the startup notice modal: while one is open, the rest
// of the page is inert (it can't take focus, clicks or keys), Tab and
// Shift+Tab go round the dialog's own controls, and focus that still lands
// outside it (the WebView itself, a frame that lets go) is brought back.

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
