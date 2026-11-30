// SPDX-License-Identifier: MIT
package com.merrimentlabs.excalibook;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * Everything the web view loads passes here: the app's files are served from the assets, every
 * other http(s) request is answered 403, and navigations follow {@link Routes} (spec section 2).
 */
final class Gatekeeper extends WebViewClient {
  /** What the gatekeeper hands back to the activity. */
  interface Outside {
    /** Opens a link in another app if the shell's check of its raw text allows it, else refuses it. */
    void openLink(String raw);

    /** Says a link was refused (and logs it). */
    void refusedLink(String raw);

    /** The renderer of {@code view} ended; replace the page. */
    void rendererGone(WebView view, boolean crashed);
  }

  private final AssetManager assets;
  private final Outside outside;

  Gatekeeper(AssetManager assets, Outside outside) {
    this.assets = assets;
    this.outside = outside;
  }

  @Override
  public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
    Uri url = request.getUrl();
    switch (Routes.fetch(url.getScheme(), url.getHost())) {
      case APP_FILE:
        return appFile(url);
      case PAGE_LOCAL:
        return null;
      case BLOCK:
      default:
        AppLog.warn("blocked network request", LogText.target(url.getScheme(), url.getHost()));
        return plain(403, "Forbidden", "The drawing page doesn't go online.");
    }
  }

  private WebResourceResponse appFile(Uri url) {
    String asset = Routes.assetFor(url.getPath());
    if (asset != null) {
      try {
        InputStream in = assets.open(asset);
        String type = Routes.contentType(asset);
        return new WebResourceResponse(type, Routes.charsetFor(type), 200, "OK", headers(), in);
      } catch (IOException e) {
        // Not in the assets: answered below.
      }
    }
    AppLog.warn("no such file in the app", LogText.fileName(url.getLastPathSegment()));
    return plain(404, "Not Found", "Not found.");
  }

  @Override
  public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
    Uri url = request.getUrl();
    switch (Routes.navigation(url.getScheme(), url.getHost(), url.getPath(), request.isForMainFrame(),
        request.hasGesture())) {
      case LOAD:
        return false;
      case DROP:
        AppLog.info("dropped a navigation away from the editor", LogText.target(url.getScheme(), url.getHost()));
        return true;
      case OPEN_OUTSIDE:
        outside.openLink(url.toString());
        return true;
      case REFUSE:
      default:
        // Said to the person only when they started it (a tap or key, or the editor's own window);
        // a frame in a drawing that navigates by itself is only logged.
        if (request.isForMainFrame() || request.hasGesture()) {
          outside.refusedLink(url.toString());
        } else {
          AppLog.warn("refused a navigation", LogText.target(url.getScheme(), url.getHost()));
        }
        return true;
    }
  }

  @Override
  public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
    outside.rendererGone(view, detail.didCrash());
    return true;
  }

  private static Map<String, String> headers() {
    Map<String, String> h = new HashMap<>();
    h.put("X-Content-Type-Options", "nosniff");
    h.put("Cache-Control", "no-cache");
    h.put("Access-Control-Allow-Origin", Routes.ORIGIN);
    h.put("Content-Security-Policy", PageGuards.POLICY);
    return h;
  }

  private static WebResourceResponse plain(int status, String reason, String body) {
    return new WebResourceResponse("text/plain", "utf-8", status, reason, headers(),
        new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)));
  }
}
