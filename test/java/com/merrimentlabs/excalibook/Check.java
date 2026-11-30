// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import java.util.Objects;

/** A small assertion helper for the JVM tests, which run without a test framework. */
final class Check {
  private Check() {}

  /** Counts every assertion, so a run reports how many cases it checked. */
  static long cases;

  static void that(boolean condition, String what) {
    cases++;
    if (!condition) throw new AssertionError(what);
  }

  static void equal(Object expected, Object actual, String what) {
    cases++;
    if (!Objects.equals(expected, actual)) {
      throw new AssertionError(what + ": expected <" + expected + "> but was <" + actual + ">");
    }
  }
}
