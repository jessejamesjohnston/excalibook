// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.net.Uri;
import android.webkit.WebView;
import androidx.webkit.JavaScriptReplyProxy;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * One loaded page: its web view, the reply channel it opened, and everything that lives exactly
 * as long as it does (whether it said {@code ready}, its save-back tokens and the save in
 * progress). Back's state is the activity's, and is reset whenever a page says {@code ready}. When the renderer ends, the whole object is dropped and a new
 * one takes its place, so nothing of the old page can carry over (spec section 9).
 */
final class Page {
  final WebView view;
  /** Tokens for files this page may save back to. */
  final TokenTable<Uri> tokens = new TokenTable<>();
  private JavaScriptReplyProxy reply;
  private boolean ready;
  /** The save back whose bytes are arriving, or null. */
  Upload upload;

  Page(WebView view) {
    this.view = view;
  }

  /** Records the page's reply channel and that it can take files. */
  void markReady(JavaScriptReplyProxy reply) {
    this.reply = reply;
    this.ready = true;
  }

  boolean isReady() {
    return ready;
  }

  /** Sends a message of {@code type} with string fields given as name, value pairs. */
  void send(String type, String... fields) {
    if (reply == null) return;
    try {
      JSONObject m = new JSONObject().put("type", type);
      for (int i = 0; i + 1 < fields.length; i += 2) m.put(fields[i], fields[i + 1]);
      reply.postMessage(m.toString());
    } catch (JSONException e) {
      AppLog.warn("couldn't build a message", LogText.error(e));
    }
  }

  /** Sends bytes as one binary message (at most {@link Protocol#CHUNK_BYTES}). */
  void sendBytes(byte[] chunk) {
    if (reply != null) reply.postMessage(chunk);
  }

  /**
   * Calls {@code window.excalibookApp.<name>()} if the page has defined it; a page that hasn't
   * loaded yet is skipped.
   */
  void call(String name) {
    view.evaluateJavascript("window.excalibookApp && window.excalibookApp." + name + " && window.excalibookApp."
        + name + "()", null);
  }
}
