// SPDX-License-Identifier: MIT
package android.util;

/** A stand-in for Android's Log, so the JVM tests can run code that logs through AppLog; it keeps nothing. */
public final class Log {
  private Log() {}

  public static int i(String tag, String message) {
    return 0;
  }

  public static int w(String tag, String message) {
    return 0;
  }
}
