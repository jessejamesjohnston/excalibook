// SPDX-License-Identifier: MIT
package android.os;

/** A stand-in for Android's Looper, so the JVM tests can run Jobs, which names it, without Android. */
public final class Looper {
  private static final Looper MAIN = new Looper();

  private Looper() {}

  public static Looper getMainLooper() {
    return MAIN;
  }
}
