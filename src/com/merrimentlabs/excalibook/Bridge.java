// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.net.Uri;
import android.webkit.WebView;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.WebViewCompat;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The page's messages to the shell (spec section 4), read and handed on. Only the editor itself
 * (the app's origin, main frame) of the current page is heard; text that isn't a JSON object and
 * types the shell doesn't know are ignored.
 */
final class Bridge implements WebViewCompat.WebMessageListener {
  /** What each message asks of the shell, called on the main thread. */
  interface Handler {
    void ready(Page page, JavaScriptReplyProxy reply);

    void overlay(Page page, boolean open);

    void theme(int argb);

    void ask(Page page, String id, String title, String body, String yes, String no);

    void writeback(Page page, String token, long size, String expect);

    void writebackBytes(Page page, byte[] bytes);

    void writebackEnd(Page page, String token);

    void pickOpen(Page page, String id);

    void pickSave(Page page, String id, String name);

    void resume(Page page, String id, String uri);

    void checkFile(Page page, String id, String token);

    void openLink(Page page, String url);

    void updateCheck(Page page);

    void updateWeekly(Page page, boolean on);

    void updateQuery(Page page);

    void notifyAsk(Page page);

    void notifyNotNow(Page page);

    void notifySettings(Page page);

    void releaseOpen(Page page);
  }

  private final Page page;
  private final Handler handler;

  Bridge(Page page, Handler handler) {
    this.page = page;
    this.handler = handler;
  }

  @Override
  public void onPostMessage(WebView view, WebMessageCompat message, Uri sourceOrigin, boolean isMainFrame,
      JavaScriptReplyProxy reply) {
    if (view != page.view || !isMainFrame || !Routes.ORIGIN.equals(stripSlash(sourceOrigin.toString()))) return;
    if (message.getType() == WebMessageCompat.TYPE_ARRAY_BUFFER) {
      handler.writebackBytes(page, message.getArrayBuffer());
      return;
    }
    JSONObject m;
    try {
      m = new JSONObject(message.getData());
    } catch (JSONException | NullPointerException e) {
      return;
    }
    dispatch(m, reply);
  }

  private void dispatch(JSONObject m, JavaScriptReplyProxy reply) {
    switch (m.optString("type")) {
      case Protocol.READY:
        handler.ready(page, reply);
        break;
      case Protocol.OVERLAY:
        handler.overlay(page, m.optBoolean("open"));
        break;
      case Protocol.THEME:
        Integer color = CanvasColor.parse(m.optString("color", null));
        if (color != null) handler.theme(color);
        break;
      case Protocol.ASK:
        handler.ask(page, m.optString("id"), m.optString("title"), m.optString("body"), m.optString("yes"),
            m.optString("no"));
        break;
      case Protocol.WRITEBACK:
        handler.writeback(page, m.optString("token"), m.optLong("size", -1), m.optString("expect"));
        break;
      case Protocol.WRITEBACK_END:
        handler.writebackEnd(page, m.optString("token"));
        break;
      case Protocol.OPEN_TAKEN: {
        long count = m.optLong("count");
        AppLog.info("page took files", LogValue.of(count));
        break;
      }
      case Protocol.PICK_OPEN:
        handler.pickOpen(page, m.optString("id"));
        break;
      case Protocol.PICK_SAVE:
        handler.pickSave(page, m.optString("id"), m.optString("name"));
        break;
      case Protocol.FILE_RESUME:
        handler.resume(page, m.optString("id"), m.optString("uri"));
        break;
      case Protocol.FILE_CHECK:
        handler.checkFile(page, m.optString("id"), m.optString("token"));
        break;
      case Protocol.LINK_OPEN:
        handler.openLink(page, m.optString("url"));
        break;
      case Protocol.UPDATE_CHECK:
        handler.updateCheck(page);
        break;
      case Protocol.UPDATE_WEEKLY:
        handler.updateWeekly(page, m.optBoolean("on"));
        break;
      case Protocol.UPDATE_QUERY:
        handler.updateQuery(page);
        break;
      case Protocol.NOTIFY_ASK:
        handler.notifyAsk(page);
        break;
      case Protocol.NOTIFY_NOT_NOW:
        handler.notifyNotNow(page);
        break;
      case Protocol.NOTIFY_SETTINGS:
        handler.notifySettings(page);
        break;
      case Protocol.RELEASE_OPEN:
        handler.releaseOpen(page);
        break;
      default:
        break;
    }
  }

  private static String stripSlash(String s) {
    return s.endsWith("/") ? s.substring(0, s.length() - 1) : s;
  }
}
