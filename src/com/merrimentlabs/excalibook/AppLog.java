// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.util.Log;

/**
 * The shell's only way to the log (tag {@code Excalibook}). A line is a fixed message followed by
 * {@link LogValue}s, so nothing unredacted can reach it; a JVM test fails the build on a log call
 * anywhere else, or on one whose message isn't a plain string literal.
 */
final class AppLog {
  private AppLog() {}

  static final String TAG = "Excalibook";

  /** Logs a line at info level. */
  static void info(String message, LogValue... values) {
    Log.i(TAG, line(message, values));
  }

  /** Logs a line at warning level. */
  static void warn(String message, LogValue... values) {
    Log.w(TAG, line(message, values));
  }

  private static String line(String message, LogValue[] values) {
    StringBuilder b = new StringBuilder(message);
    for (LogValue v : values) b.append(' ').append(v);
    return b.toString();
  }
}
