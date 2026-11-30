// SPDX-License-Identifier: MIT
// The system theme as the page sees it (prefers-color-scheme), for tests.

/** Makes matchMedia("(prefers-color-scheme: dark)") match, or not. */
export function setSystemDark(dark: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: dark && query.includes("prefers-color-scheme: dark"),
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}
