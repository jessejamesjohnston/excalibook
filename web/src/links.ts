// SPDX-License-Identifier: MIT
// Where the app's links go: the family's addresses for a Merriment Labs app (app-standard
// consistency checklist, table 12.0). The repository's address is written here for the page and
// twice more in the shell, which never takes an address from the page: the one the update check
// asks (UpdateCheck.LATEST) and the one "View release" opens (UpdateCheck.RELEASES_PAGE). A JVM
// test (OfflineTest) fails if the three name different repositories, so a move changes all three.

/** The app's source repository. */
export const REPO = "https://github.com/jessejamesjohnston/excalibook";
/** Problems with Excalibook, from Excalidraw's Help dialog ("Found an issue?"; web/vite.config.ts). */
export const ISSUES = `${REPO}/issues`;
/** What the app does with data, on the publisher's site. */
export const PRIVACY = "https://merrimentlabs.com/privacy/excalibook";
/** Answers to common questions, on the publisher's site. */
export const SUPPORT = "https://merrimentlabs.com/support/excalibook";
/** The publisher's site. */
export const MAKER = "https://merrimentlabs.com";
/** The publisher's address, for the Contact row. */
export const CONTACT = "hello@merrimentlabs.com";
/** The Contact row's link: a new email to the publisher, its subject the app and version. */
export const contactLink = (version: string) => `mailto:${CONTACT}?subject=${encodeURIComponent(`Excalibook ${version}`)}`;
