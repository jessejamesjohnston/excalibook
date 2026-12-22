// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

/**
 * The names and limits of the channel between the page and the shell. The page's bridge
 * (web/src/android.ts) uses the same values; test/protocol.json lists them once, and the JVM
 * tests and the page's unit tests both check their side against it.
 */
final class Protocol {
  private Protocol() {}

  /** The name the page sees the channel under: {@code window.excalibook}. */
  static final String CHANNEL = "excalibook";

  // From the page.
  static final String READY = "ready";
  static final String OVERLAY = "overlay";
  static final String THEME = "theme";
  static final String ASK = "ask";
  static final String WRITEBACK = "writeback";
  static final String WRITEBACK_END = "writeback.end";
  static final String OPEN_TAKEN = "open.taken";
  /** The drawing's Open: the system's Open dialog, answered with the picked file's batch. */
  static final String PICK_OPEN = "pick.open";
  /** The drawing's Save as: the system's Save dialog, answered with pick.done. */
  static final String PICK_SAVE = "pick.save";
  /** After a restart: write access to the drawing's file asked back, by its address. */
  static final String FILE_RESUME = "file.resume";
  /** What the drawing's file holds now, asked by its token before the canvas is replaced; answered with file.checked. */
  static final String FILE_CHECK = "file.check";
  /** A link to open outside (a link on a shape, Help, About), by the rule of Routes.outbound. */
  static final String LINK_OPEN = "link.open";
  /** Settings' "Check for updates": the shell asks GitHub once and answers update.result. */
  static final String UPDATE_CHECK = "update.check";
  /** Settings' "Check weekly" switch, with on; answered with update.state. */
  static final String UPDATE_WEEKLY = "update.weekly";
  /** Settings asks how the switch and notifications stand; answered with update.state. */
  static final String UPDATE_QUERY = "update.query";
  /** "Continue" after the sentence before Android's notification question: Android asks. */
  static final String NOTIFY_ASK = "notify.ask";
  /** "Not now" on that sentence: the shell remembers it until the switch is turned on again. */
  static final String NOTIFY_NOT_NOW = "notify.notnow";
  /** "Open Settings" once notifications are off: Android's notification settings for the app. */
  static final String NOTIFY_SETTINGS = "notify.settings";
  /** "View release": the release page, a fixed address the page never sends. */
  static final String RELEASE_OPEN = "release.open";

  // To the page.
  static final String OPEN_BEGIN = "open.begin";
  static final String OPEN_FILE = "open.file";
  static final String OPEN_FAILED = "open.failed";
  static final String OPEN_END = "open.end";
  static final String WRITEBACK_DONE = "writeback.done";
  static final String ASK_DONE = "ask.done";
  /** How a dialog the page asked for ended, with its id; for Save as, the file to write. */
  static final String PICK_DONE = "pick.done";
  /** The answer to file.resume, with its id: a token, or "" when the file can't be written. */
  static final String FILE_RESUMED = "file.resumed";
  /** The answer to file.check, with its id: found (with the version), lost or failed. */
  static final String FILE_CHECKED = "file.checked";
  /** A check's answer: outcome (available, latest, none, offline or failed) and, when available, version. */
  static final String UPDATE_RESULT = "update.result";
  /** The weekly switch ("true" or "false"), notifications (on, ask or off) and askOwed ("true" or "false"). */
  static final String UPDATE_STATE = "update.state";
  /** The system font scale ("1.3"), for the app's own text; Excalidraw's keeps its size. */
  static final String TEXT_SCALE = "text.scale";
  /** The system's layout direction ("rtl" or "ltr"), for the app's own UI; Excalidraw's keeps its own. */
  static final String LAYOUT_DIR = "layout.dir";

  /** The largest binary message either side sends: 4 MiB. */
  static final int CHUNK_BYTES = 4 << 20;
  /** The largest file the page is handed or saves back: 100 MiB, held in memory whole. */
  static final long MAX_FILE_BYTES = 100L << 20;
}
