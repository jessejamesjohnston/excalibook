// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.webkit.WebView;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Predicate;

/**
 * The debug build's test hooks (spec section 11): commands over a broadcast from adb, WebView
 * debugging, and a way to make the next incoming file fail partway. The receiver is registered
 * with a signature-level permission (android.permission.DUMP) that adb's shell user has and no
 * installed app can be granted, so the commands come from a connected developer only.
 *
 * <pre>
 * adb shell am broadcast -a com.merrimentlabs.excalibook.TEST_HOOK -p com.merrimentlabs.excalibook \
 *     --es command report-state
 * </pre>
 */
final class Variant {
  private Variant() {}

  static final String ACTION = "com.merrimentlabs.excalibook.TEST_HOOK";
  private static final String PREFS = "test-hooks";

  /** Test files this build wrote to Download; the app owns them, so they may be saved back to. */
  private static final Set<Uri> testFiles = new HashSet<>();
  /** Test files written with readonly=true: handled as files the app was given no write access to. */
  private static final Set<Uri> readOnlyFiles = new HashSet<>();
  /** Set by the deny-write command: every file counts as one the app may not write. */
  private static boolean denyWrite;
  /** Set by the break-next-read command: the next file opened stops partway with an error. */
  private static boolean failNextRead;

  static FileInbox.Opener opener(ContentResolver resolver) {
    return uri -> {
      InputStream in = resolver.openInputStream(uri);
      if (!failNextRead || in == null) return in;
      failNextRead = false;
      return new FailsPartway(in);
    };
  }

  static Predicate<Uri> mayWrite(Predicate<Uri> granted) {
    return uri -> !denyWrite && !readOnlyFiles.contains(uri) && (testFiles.contains(uri) || granted.test(uri));
  }

  static Runnable attach(Activity activity, PageHost host, FileInbox inbox) {
    WebView.setWebContentsDebuggingEnabled(webDebugging(activity));
    BroadcastReceiver receiver = new BroadcastReceiver() {
      @Override
      public void onReceive(Context context, Intent intent) {
        String command = intent.getStringExtra("command");
        AppLog.info("test hook received");
        run(activity, host, inbox, command == null ? "" : command, intent);
      }
    };
    activity.registerReceiver(receiver, new IntentFilter(ACTION), "android.permission.DUMP", null,
        Context.RECEIVER_EXPORTED);
    return () -> activity.unregisterReceiver(receiver);
  }

  static boolean consoleToLog(Context context) {
    return webDebugging(context);
  }

  static void logConsole(String message) {
    Log.i(AppLog.TAG, "console: " + message); // debug only: page text, with DevTools on
  }

  private static boolean webDebugging(Context context) {
    return prefs(context).getBoolean("web-debugging", true);
  }

  private static SharedPreferences prefs(Context context) {
    return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
  }

  private static void run(Activity activity, PageHost host, FileInbox inbox, String command, Intent intent) {
    Page page = host.current();
    switch (command) {
      case "web-debugging":
        boolean on = intent.getBooleanExtra("on", true);
        prefs(activity).edit().putBoolean("web-debugging", on).apply();
        WebView.setWebContentsDebuggingEnabled(on);
        AppLog.info("test hook: web debugging", LogValue.of(on));
        break;
      case "open-test-file":
        openTestFile(activity, inbox, intent.getStringExtra("name"), intent.getStringExtra("content"),
            intent.getBooleanExtra("readonly", false));
        break;
      case "deny-write":
        denyWrite = intent.getBooleanExtra("on", true);
        AppLog.info("test hook: deny write access", LogValue.of(denyWrite));
        break;
      case "break-next-read":
        failNextRead = true;
        AppLog.info("test hook: the next file read fails partway");
        break;
      case "reload-page":
        if (page != null) page.view.reload();
        break;
      case "crash-renderer":
        if (page != null) page.view.loadUrl("chrome://crash");
        break;
      case "report-state":
        if (page != null) {
          Log.i(AppLog.TAG, "state url=" + page.view.getUrl() + " title=" + page.view.getTitle() // debug only: page text
              + " ready=" + page.isReady() + " waiting=" + inbox.waiting());
        }
        break;
      case "report-bounds":
        if (page != null) {
          int[] at = new int[2];
          page.view.getLocationOnScreen(at);
          AppLog.info("web view bounds", LogValue.of(at[0]), LogValue.of(at[1]), LogValue.of(page.view.getWidth()),
              LogValue.of(page.view.getHeight()));
        }
        break;
      default:
        AppLog.warn("test hook: unknown command");
    }
  }

  /** Writes a test file to Download (owned by the app) and hands it over as Open with would. */
  private static void openTestFile(Activity activity, FileInbox inbox, String name, String content, boolean readOnly) {
    if (name == null || content == null) {
      AppLog.warn("test hook open-test-file needs name and content");
      return;
    }
    ContentResolver resolver = activity.getContentResolver();
    ContentValues values = new ContentValues();
    values.put(MediaStore.Downloads.DISPLAY_NAME, name);
    values.put(MediaStore.Downloads.IS_PENDING, 1);
    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
    if (uri == null) {
      AppLog.warn("test hook open-test-file: couldn't create the file");
      return;
    }
    try (OutputStream out = resolver.openOutputStream(uri, "wt")) {
      if (out == null) throw new IOException("no stream");
      out.write(Base64.decode(content, Base64.DEFAULT));
    } catch (IOException | RuntimeException e) {
      AppLog.warn("test hook open-test-file: couldn't write the file", LogText.error(e));
      return;
    }
    values.clear();
    values.put(MediaStore.Downloads.IS_PENDING, 0);
    resolver.update(uri, values, null, null);
    testFiles.add(uri);
    if (readOnly) readOnlyFiles.add(uri);
    inbox.add(List.of(uri));
  }

  /** A stream that delivers its first read, then fails as a provider going away would. */
  private static final class FailsPartway extends FilterInputStream {
    private boolean served;

    FailsPartway(InputStream in) {
      super(in);
    }

    @Override
    public int read(byte[] b, int off, int len) throws IOException {
      if (served) throw new IOException("test hook: read failed partway");
      served = true;
      return super.read(b, off, Math.max(1, len / 2));
    }
  }
}
