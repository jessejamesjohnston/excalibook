// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.net.Uri;
import android.webkit.ConsoleMessage;
import android.webkit.JsResult;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebView;

/**
 * What the page asks of the window: its title, its alert and confirm dialogs, the system's file
 * dialogs, and camera or microphone access, which is always denied (spec sections 2 and 12).
 */
final class PageUi extends WebChromeClient {
  /** The activity's side. */
  interface Window {
    void showTitle(String title);

    boolean consoleToLog();
  }

  private final Window window;
  private final NativeDialogs dialogs;
  private final Pickers pickers;

  PageUi(Window window, NativeDialogs dialogs, Pickers pickers) {
    this.window = window;
    this.dialogs = dialogs;
    this.pickers = pickers;
  }

  @Override
  public void onReceivedTitle(WebView view, String title) {
    if (looksLikeTitle(title)) window.showTitle(title);
  }

  /** A title worth showing: not empty, and not an address (the web view's stand-in title). */
  static boolean looksLikeTitle(String title) {
    if (title == null || title.trim().isEmpty()) return false;
    String t = title.trim().toLowerCase(java.util.Locale.ROOT);
    return !(t.startsWith("http:") || t.startsWith("https:") || t.startsWith(Routes.HOST) || t.startsWith("about:")
        || t.startsWith("data:"));
  }

  @Override
  public boolean onJsAlert(WebView view, String url, String message, JsResult result) {
    dialogs.alert(message, result);
    return true;
  }

  @Override
  public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
    dialogs.confirm(message, result);
    return true;
  }

  @Override
  public void onPermissionRequest(PermissionRequest request) {
    request.deny();
  }

  @Override
  public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
    return pickers.show(view, callback, params);
  }

  @Override
  public boolean onConsoleMessage(ConsoleMessage message) {
    // Only a debug build with DevTools on lets the page's console through (spec section 2.9);
    // it can name files, which a release log never may.
    if (!window.consoleToLog()) return true;
    Variant.logConsole(message.message());
    return true;
  }
}
