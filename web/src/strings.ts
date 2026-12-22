// SPDX-License-Identifier: MIT
// Every line of text Excalibook's page shows that Excalibook wrote (the
// rest is Excalidraw's own wording, left as upstream ships it). The
// string-style test (web/test/strings.test.ts) checks all of it, with
// res/values/strings.xml, against the house rules.

export const strings = {
  // Menu and welcome screen
  save: "Save",
  saveAs: "Save as",
  settingsMenu: "Settings",
  /** TalkBack's name for Excalidraw's menu button, which has none of its own. */
  mainMenuLabel: "Main menu",
  /** The tagline, matched character for character by the README and the site. */
  tagline: "Sketch and diagram on your Googlebook, with drawings that stay where you save them.",
  appName: "Excalibook",
  /** The window title for a drawing with a name. */
  windowTitle: (name: string) => `${name} · Excalibook`,

  // Settings (only the About block: Excalibook has no settings of its own)
  settingsTitle: "Settings",
  aboutLabel: "About",
  back: "Back",
  aboutHeader: (version: string) => `Excalibook ${version}`,
  makerRow: "Merriment Labs",
  makerSub: "Made by Jesse Johnston",
  sourceRow: "Source code",
  privacyRow: "Privacy",
  /** True because the update check is the app's only request (README, "Your data"). */
  privacySub: "Excalibook collects nothing and talks only to GitHub, when it checks for updates",
  noticesTitle: "Open-source notices",
  noticesSub: "The open-source software Excalibook is built with",
  noticesIntro: "Excalibook is built with the software below. Tap any to read its license.",
  licenseRow: "License",
  licenseName: "MIT License",
  helpRow: "Help",
  helpSub: "Answers to common questions",
  contactRow: "Contact",
  /** The update row, worded as in Merriment Labs' other apps: its line never becomes the answer. */
  updateCheck: "Check for updates",
  updateWeekly: "Check weekly",
  updateIdleOff: "Select to check now. The switch checks weekly.",
  updateIdleOn: "Checks weekly. Select to check now.",
  updateChecking: "Checking GitHub…",
  updateAvailable: (version: string) => `Version ${version} is available`,
  viewRelease: "View release",
  updateLatest: "You have the latest version",
  updateNoRelease: "No release is published yet",
  updateOffline: "Couldn't reach GitHub. Check your connection and try again.",
  updateFailed: "GitHub didn't answer with a release. Try again later.",
  /** The sentence before Android's notification question, when the switch is turned on. */
  updateAsk: "Excalibook tells you about a new version with a notification. Allow notifications so it can show.",
  updateNotificationsOff: "Notifications are off, so a new version won't be announced",
  continue: "Continue",
  openSettings: "Open Settings",
  allowNotifications: "Allow notifications",
  close: "Close",
  /** Android's backup is off for the app (allowBackup), and the drawing and library live in app storage. */
  backupNote: "Android's backup doesn't copy your drawing or library. Save the drawing to a file to keep a copy.",
  noticesLoadFailed: "Couldn't load the notices. Close Settings and try again.",
  copyright: "Copyright © 2026 Jesse Johnston. Published by Merriment Labs.",
  opensInBrowser: "opens in browser",
  opensEmail: "opens email",
  /** A link that isn't a web or mail link, clicked (outbound.ts). */
  linkRefused: "This link can't be opened",
  /** A drawing or library arrived with embedded web content, turned into plain shapes (embedded.ts). */
  embedsRemoved: "Embedded web content was removed from this drawing",

  // Keeping the drawing on the device
  autosaveFailed:
    "Couldn't keep your drawing on this device. Excalibook keeps trying. To be safe, save it to a file with Ctrl+S.",
  /** Shown on every launch while a drawing that couldn't be read is set aside. */
  keptTitle: "A drawing couldn't be reopened",
  keptBody:
    "Excalibook couldn't read a drawing it kept on this device, so it set it aside, unchanged. Save a copy to keep it as a file you can open or send.",
  /** Shown when the app can't use its storage, so nothing drawn this session is kept. */
  notKeptTitle: "Couldn't reopen your last drawing",
  notKeptBody:
    "Excalibook can't use its storage on this device right now, so changes aren't kept when it closes. Save your work to a file with Ctrl+S. Your last drawing is left as it was, and Excalibook tries again the next time it opens.",
  ok: "OK",
  unreadableSave: "Save a copy",
  unreadableSaved: (name: string) => `Saved the old drawing as "${name}"`,
  unreadableNotSaved: "Couldn't save a copy of the old drawing. Try again.",
  unreadableDelete: "Delete it",
  /** The question before deleting it: the buttons are the verbs, and Cancel has the focus. */
  deleteKeptTitle: "Delete the drawing that couldn't be reopened?",
  deleteKeptBody: "It's deleted from this device, with any images no other drawing uses. This can't be undone.",
  delete: "Delete",
  unreadableNotDeleted: "Couldn't delete the old drawing. Try again.",
  notNow: "Not now",

  // Opening files
  cantOpen: (name: string) => `Couldn't open ${name}. Excalibook opens Excalidraw drawings, libraries, and images.`,
  openTitle: (name: string) => `Open "${name}"?`,
  openBody: "The drawing on the canvas has changes that aren't saved. Save it first if you want to keep them.",
  /** The same, for a drawing whose own file changed or is gone. */
  openUnfiledBody: "The drawing on the canvas isn't in its file any more. Save it first if you want to keep it.",
  /** The same, for a drawing whose file can't be read now, or was saved before its content was noted. */
  openUnknownBody:
    "Excalibook can't tell whether the drawing on the canvas is still in its file. Save it first if you want to keep it.",
  open: "Open",
  /** The system's Open dialog failed (not canceled). */
  openFailed: "Couldn't open the file. Try again.",
  reopenTitle: (name: string) => `Reopen "${name}"?`,
  reopenBody: "The changes you made since you last saved it will be lost",
  /** The same, when the file changed or was gone, so the drawing on the canvas isn't in any file. */
  reopenUnsavedBody: "The drawing on the canvas isn't in that file. Save it to another file first if you want to keep it.",
  reopen: "Reopen",
  cancel: "Cancel",

  // Saving to a file
  /** A drawing's file name when it has no name of its own (Excalidraw names new drawings by date). */
  untitled: "Untitled",
  /** The Save dialog's description of .excalidraw files. */
  excalidrawFileType: "Excalidraw file",
  savedTo: (name: string) => `Saved to "${name}"`,
  /** After a save: the file and the folder the system reports, so the person sees where Ctrl+S went. */
  savedToIn: (name: string, place = "") => (place ? `Saved to "${name}" in ${place}` : `Saved to "${name}"`),
  saveFailed: "Couldn't save the drawing. Try again, or pick another place.",
  saveBackFailed: (name: string) => `Couldn't save to ${name}. Use Save as to save the drawing somewhere else.`,
  saveBackDamaged: (name: string) =>
    `Couldn't save to ${name}, and the file may be damaged. Your drawing is still here. Use Save as to keep it in another file.`,

  /** Ctrl+S when the drawing's file isn't what Excalibook last opened or saved: nothing is written before the answer. */
  replaceTitle: (name: string) => `Replace "${name}"?`,
  replaceChangedBody:
    "The file changed after Excalibook last opened or saved it. Replacing it loses those changes. To keep both, choose Cancel, then Save as.",
  /** The same, for a drawing an earlier version of Excalibook kept without noting its file's content. */
  replaceUnknownBody:
    "Excalibook can't tell whether the file changed since you last saved it. Replacing it loses what it holds now. To keep both, choose Cancel, then Save as.",
  replace: "Replace",
  /** Ctrl+S when the drawing's file can't be reached; Save as is the button. */
  lostTitle: (name: string) => `Can't save to "${name}"`,
  lostBody:
    "Excalibook can't reach the file. It may have been moved or deleted, or Android may have closed it to Excalibook. Your drawing is still here.",

  /** Replaces Excalidraw's empty-library hint, whose Browse link is gone (web/patches.ts). */
  emptyLibraryHint: "Select an item on the canvas to add it here, or open a .excalidrawlib file with the menu below",
};
