// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

/**
 * The one dialog the page is waiting on: the id the page made for it, and the request code the
 * dialog was opened with. A new request retires the one before (the page hears it was canceled);
 * an answer is taken only when it comes from the dialog opened for the request still awaited, and
 * only once. Pure, so the JVM tests check it with generated sequences.
 */
final class PickLedger {
  /** The web view's own file chooser (exports, the library, Save a copy): never the drawing's. */
  static final int CHOOSER_REQUEST = 0x5E1;
  /** The drawing's Open dialogs use request codes from here, its Save as dialogs from SAVE_CODES. */
  static final int OPEN_CODES = 0x1000;
  static final int SAVE_CODES = 0x1800;
  private static final int CODES_END = 0x2000;

  /** The request code for the `n`th dialog of a kind. */
  static int code(boolean save, int n) {
    return (save ? SAVE_CODES : OPEN_CODES) + (n & (SAVE_CODES - OPEN_CODES - 1));
  }

  /** Which of the drawing's dialogs a request code belongs to: "open", "save", or null for any other code. */
  static String kindOf(int code) {
    if (code >= OPEN_CODES && code < SAVE_CODES) return "open";
    if (code >= SAVE_CODES && code < CODES_END) return "save";
    return null;
  }

  private String awaited;
  private int requestCode = -1;

  /**
   * Starts waiting on `id`, whose dialog opens with `code`. Returns the id it replaces (which the
   * page must hear was canceled), or null. An id that isn't one (FileRules.isRequestId) is refused:
   * returns `id` itself, and nothing is awaited for it.
   */
  String begin(String id, int code) {
    if (!FileRules.isRequestId(id)) return id;
    String before = awaited;
    awaited = id;
    requestCode = code;
    return before;
  }

  /** The id a dialog's answer goes to, used up; null when it comes from any other dialog than the awaited one. */
  String take(int code) {
    if (awaited == null || code != requestCode) return null;
    String id = awaited;
    clear();
    return id;
  }

  /** Whether `id` is the one awaited. */
  /** The request code of the dialog awaited, or -1. */
  int code() {
    return requestCode;
  }

  boolean awaits(String id) {
    return id != null && id.equals(awaited);
  }

  /** Stops waiting on the awaited request, whatever its dialog, and returns its id (or null). */
  String retire() {
    String id = awaited;
    clear();
    return id;
  }

  /** Stops waiting (canceled, failed, or the page that asked is gone). */
  void clear() {
    awaited = null;
    requestCode = -1;
  }
}
