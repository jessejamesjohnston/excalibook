// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.util.Locale;

/**
 * The shell's rules for files, on plain strings so the JVM tests check them both ways: which
 * addresses it takes, when a file may become the drawing's link, and what a request id from the
 * page may look like.
 */
final class FileRules {
  private FileRules() {}

  /** The only scheme the shell takes a file from: a content provider's. */
  static boolean isContentScheme(String scheme) {
    return scheme != null && scheme.toLowerCase(Locale.ROOT).equals("content");
  }

  /**
   * Whether a file may be handed to the page with a token (and so become a drawing's link): only a
   * content file Android granted Excalibook write access to.
   */
  static boolean mayLink(String scheme, boolean writeGranted) {
    return isContentScheme(scheme) && writeGranted;
  }

  /**
   * Whether the files of the intent that started the window are taken: only on a fresh start.
   * Android hands the same intent back when it recreates the window after ending the process, or
   * when the person returns from Recents; those files were delivered before and may have changed.
   */
  static boolean takesLaunchFiles(boolean recreated, boolean fromHistory) {
    return !recreated && !fromHistory;
  }

  /**
   * Whether write access to a drawing's file is given back after a restart: only for a content
   * file whose write access was kept (a persisted grant) and which the provider still finds.
   */
  static boolean mayResume(String scheme, boolean keptWriteAccess, boolean providerFindsIt) {
    return isContentScheme(scheme) && keptWriteAccess && providerFindsIt;
  }

  /** Whether a request id from the page is one: 1 to 64 letters, digits or dashes. */
  static boolean isRequestId(String id) {
    if (id == null || id.isEmpty() || id.length() > 64) return false;
    for (int i = 0; i < id.length(); i++) {
      char c = id.charAt(i);
      boolean ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-';
      if (!ok) return false;
    }
    return true;
  }
}
