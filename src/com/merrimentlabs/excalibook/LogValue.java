// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

/**
 * A value that may appear in a log line: a number, a boolean, or the output of a redaction rule
 * in {@link LogText}. AppLog accepts nothing else after its fixed message, so the type system
 * keeps file names, paths and exception messages out of the log (spec section 10).
 */
final class LogValue {
  private final String text;

  private LogValue(String text) {
    this.text = text;
  }

  /** A count, size or other number. */
  static LogValue of(long number) {
    return new LogValue(Long.toString(number));
  }

  /** A yes or no. */
  static LogValue of(boolean flag) {
    return new LogValue(Boolean.toString(flag));
  }

  /** Text already reduced by a rule in LogText; only LogText calls this (a JVM test checks). */
  static LogValue redacted(String text) {
    return new LogValue(text);
  }

  @Override
  public String toString() {
    return text;
  }
}
