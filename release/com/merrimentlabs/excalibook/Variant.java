// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.net.Uri;
import java.util.function.Predicate;

/**
 * The release build's variant: no test hooks. The debug build compiles debug/'s Variant in its
 * place, with the same members; a release APK holds nothing of it (tools/apk_check.py proves it).
 */
final class Variant {
  private Variant() {}

  /** Files are opened the plain way. */
  static FileInbox.Opener opener(ContentResolver resolver) {
    return resolver::openInputStream;
  }

  /** A file is writable when Android granted the app write access to it. */
  static Predicate<Uri> mayWrite(Predicate<Uri> granted) {
    return granted;
  }

  /** Nothing to attach; returns what undoes it. */
  static Runnable attach(Activity activity, PageHost host, FileInbox inbox) {
    return () -> {};
  }

  /** The page's console never reaches a release log. */
  static boolean consoleToLog(Context context) {
    return false;
  }

  /** Never called in a release build (consoleToLog is false). */
  static void logConsole(String message) {}
}
